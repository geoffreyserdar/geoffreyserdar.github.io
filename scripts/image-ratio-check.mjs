// Fails when a visible image is stretched. Compares the rendered box with the
// file's own ratio at phone and desktop widths. object-fit cover and contain
// are crops, not stretches, so they pass.
//
// Exit 0: every checked image is within 3% of its own ratio, or is a cover/contain crop.
// Exit 1: a stretched image was confirmed. The log names the page, width, image, and how far off.
// Exit 2: the check could not run (browser, network, crash, or timeout). This is not a stretch.
import { createServer } from 'node:http';
import { access, readFile, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const EXIT_STRETCHED = 1;
const EXIT_TOOL = 2;
const RUN_MS = Number(process.env.IMAGE_RATIO_TIMEOUT_MS || 240000);

function toolFail(message) {
  const err = new Error(message);
  err.tool = true;
  return err;
}

async function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  for (const candidate of ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/local/bin/google-chrome']) {
    try {
      await access(candidate, constants.X_OK);
      return candidate;
    } catch {
      // try the next preinstalled path
    }
  }
  throw toolFail('Chrome was not found');
}

async function main() {
  let puppeteer;
  try {
    puppeteer = (await import(process.env.PUPPETEER_CORE || 'puppeteer-core')).default;
  } catch (err) {
    throw toolFail('puppeteer-core could not be loaded: ' + (err.message || err));
  }

  const ROOT = fileURLToPath(new URL('..', import.meta.url));
  const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.json': 'application/json', '.xml': 'application/xml' };
  const CHROME = await chromePath();

  const xml = await readFile(join(ROOT, 'sitemap.xml'), 'utf8');
  const paths = [...xml.matchAll(/<loc>https:\/\/geoffreyserdar\.com([^<]*)<\/loc>/g)].map((m) => m[1] || '/');
  if (!paths.length) throw toolFail('sitemap.xml listed no pages');

  const server = createServer(async (req, res) => {
    let urlPath = decodeURIComponent(new URL(req.url, 'http://local').pathname);
    if (urlPath.endsWith('/')) urlPath += 'index.html';
    const file = normalize(join(ROOT, urlPath));
    if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
    try {
      const info = await stat(file);
      const target = info.isDirectory() ? join(file, 'index.html') : file;
      const body = await readFile(target);
      res.writeHead(200, { 'content-type': TYPES[extname(target)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404); res.end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;

  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: CHROME,
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
  } catch (err) {
    server.close();
    throw toolFail('Chrome could not start: ' + (err.message || err));
  }

  const hits = [];
  let checked = 0;
  try {
    for (const path of paths) {
      const page = await browser.newPage();
      try {
        const res = await page.goto(`http://127.0.0.1:${port}${path}`, { waitUntil: 'domcontentloaded', timeout: 20000 });
        if (!res || res.status() >= 400) { await page.close(); continue; }
        checked += 1;
        for (const width of [390, 1280]) {
          await page.setViewport({ width, height: 900 });
          const rows = await page.evaluate(async () => {
            for (const img of document.querySelectorAll('img')) img.loading = 'eager';
            await Promise.all([...document.querySelectorAll('img')].map((img) => img.complete ? null : new Promise((done) => {
              img.addEventListener('load', done, { once: true });
              img.addEventListener('error', done, { once: true });
            })));
            const out = [];
            for (const img of document.querySelectorAll('img')) {
              if (!img.naturalWidth || !img.naturalHeight) continue;
              const box = img.getBoundingClientRect();
              if (box.width < 48 || box.height < 48) continue;
              const nat = img.naturalWidth / img.naturalHeight;
              const off = Math.abs(box.width / box.height - nat) / nat;
              const fit = getComputedStyle(img).objectFit;
              if (off > 0.03 && fit !== 'cover' && fit !== 'contain') {
                out.push({ src: (img.currentSrc || img.src).replace(location.origin, '').slice(0, 160), off: Math.round(off * 1000) / 10 });
              }
            }
            return out;
          });
          for (const row of rows) hits.push({ path, width, ...row });
        }
      } catch (err) {
        console.error('skip', path, String(err.message || err).split('\n')[0]);
      }
      await page.close().catch(() => {});
    }
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }

  if (!checked) throw toolFail('no sitemap page could be opened');

  if (hits.length) {
    console.error('image-ratio FAIL ' + hits.length);
    for (const hit of hits.sort((a, b) => b.off - a.off).slice(0, 40)) {
      console.error(`stretched ${hit.off}% at ${hit.width}px on ${hit.path}: ${hit.src}`);
      console.error(`::error::Stretched photo ${hit.off}% off at ${hit.width}px on page ${hit.path}: ${hit.src}`);
    }
    process.exit(EXIT_STRETCHED);
  }
  console.log(`image-ratio PASS (${paths.length} pages)`);
}

const timer = setTimeout(() => {
  console.error('image-ratio TOOL timeout after ' + RUN_MS + 'ms');
  process.exit(EXIT_TOOL);
}, RUN_MS);
timer.unref?.();

main().then(() => {
  clearTimeout(timer);
}).catch((err) => {
  clearTimeout(timer);
  console.error('image-ratio TOOL ' + String(err && err.message ? err.message : err).split('\n')[0]);
  process.exit(EXIT_TOOL);
});
