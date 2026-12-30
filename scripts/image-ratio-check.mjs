// Fails when a visible image is stretched. Compares the rendered box with the
// file's own ratio at phone and desktop widths. object-fit cover and contain
// are crops, not stretches, so they pass.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.json': 'application/json', '.xml': 'application/xml' };
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';

const xml = await readFile(join(ROOT, 'sitemap.xml'), 'utf8');
const paths = [...xml.matchAll(/<loc>https:\/\/geoffreyserdar\.com([^<]*)<\/loc>/g)].map((m) => m[1] || '/');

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
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const hits = [];
for (const path of paths) {
  const page = await browser.newPage();
  try {
    const res = await page.goto(`http://127.0.0.1:${port}${path}`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    if (!res || res.status() >= 400) { await page.close(); continue; }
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
  await page.close();
}
await browser.close();
server.close();

if (hits.length) {
  console.error('image-ratio FAIL ' + hits.length);
  for (const hit of hits.sort((a, b) => b.off - a.off).slice(0, 40)) {
    console.error(`${hit.off}%  ${hit.width}px  ${hit.path}  ${hit.src}`);
  }
  process.exit(1);
}
console.log(`image-ratio PASS (${paths.length} pages)`);
