/* Builds the Public docks & landings layer from data/excelsior-lake-access.geojson
   and splices it into assets/lake-map/lake-minnetonka.json.
   Source names and links stay in the geojson. The map panel does not receive them.
   Run: node scripts/build-docks-layer.mjs
*/
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const geo = JSON.parse(readFileSync(join(root, 'data/excelsior-lake-access.geojson'), 'utf8'));
const mapPath = join(root, 'assets/lake-map/lake-minnetonka.json');

const CATS = [
  { id: 'public_dock', label: 'Public dock', mini: 'Dock', color: '#1F6E84', types: ['public_transient_dock'] },
  { id: 'public_launch', label: 'Trailer launch', mini: 'Launch', color: '#B4472E', types: ['public_trailer_launch'] },
  { id: 'public_shore', label: 'Beach and shore', mini: 'Shore', color: '#2F7045', types: ['park_beach_shore_access', 'public_beach_carry_in'] },
  { id: 'city_only', label: 'City, residents', mini: 'City', color: '#6E5228', types: ['city_seasonal_slip_residents_only', 'city_paddle_rack_residents_only'] },
  { id: 'private', label: 'Private marina', mini: 'Private', color: '#8C3A2A', types: ['private_marina_short_term_docking', 'private_marina_launch_by_appointment'] }
];

function project(lon, lat) {
  const x = Math.round((120.4 + (lon + 93.6839047) * 3009.7) * 10) / 10;
  const y = Math.round((156.6 + (44.9748173 - lat) * 4328) * 10) / 10;
  return [x, y];
}

function esc(s) {
  return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

function catOf(type) {
  return CATS.find((c) => c.types.includes(type));
}

const features = geo.features.map((f) => {
  const p = f.properties;
  const cat = catOf(p.type);
  if (!cat) throw new Error('no category for ' + p.type);
  const [lon, lat] = f.geometry.coordinates;
  const [x, y] = project(lon, lat);
  const rows = [
    ['Bay', p.bay],
    ['Fees', p.fees],
    ['Hours', p.hours],
    ['Parking', p.parking],
    ['Rules', p.rules]
  ].filter((row) => row[1]);
  const meta = '<ul class="lm-meta">' + rows.map(([k, v]) => '<li><b>' + k + '</b>' + esc(v) + '</li>').join('') + '</ul>';
  const where = p.address ? '<p class="lm-panel-story">' + esc(p.address) + '</p>' : '';
  const panel = '<p class="lm-panel-kicker">' + esc(cat.label) + '</p><h3 class="lm-panel-name">' + esc(p.name) + '</h3>' + meta + where + '<p class="lm-panel-links"><a href="/excelsior-lake-access/">Excelsior lake access guide</a></p>';
  return {
    id: p.id,
    name: p.name,
    short: p.short,
    mini: p.mini,
    cat: cat.id,
    x, y,
    anchor: [x, y],
    bounds: [x - 6, y - 6, x + 6, y + 6],
    side: p.side,
    tier: p.tier,
    approximate: !!p.approximate,
    panel
  };
});

const categories = CATS.map((c) => ({
  id: c.id,
  label: c.label,
  mini: c.mini,
  color: c.color,
  count: features.filter((f) => f.cat === c.id).length
}));

const layer = {
  id: 'docks',
  tab: 'Docks',
  type: 'points',
  marker: 'pin',
  r: 7,
  filters: true,
  all_label: 'All ' + features.length,
  categories,
  views: ['excelsior', 'docks-lower', 'docks-west', 'docks-all'],
  start: { wide: 'excelsior', narrow: 'excelsior' },
  hint: 'Tap a pin for fees, hours and parking. Zoom in where the Commons pins sit close together.',
  labels: { tiers: { '2': 1.45 }, pill: 'light' },
  intro: '<p class="lm-panel-kicker">Public docks and landings</p><h3 class="lm-panel-name">Around Excelsior</h3><p class="lm-panel-story">Tap a pin for fees, hours and parking. The write-up, including city slips and the trailer launches, is the Excelsior lake access guide.</p><p class="lm-panel-links"><a href="/excelsior-lake-access/">Excelsior lake access guide</a></p>',
  features
};

const view = '{"label":"Excelsior","short":"Excelsior","box":[340,410,540,500]}';
const extraViews = [
  ['docks-lower', '{"label":"Lower Lake","short":"Lower","box":[350,210,685,520]}'],
  ['docks-west', '{"label":"West end","short":"West","box":[150,270,320,525]}'],
  ['docks-all', '{"label":"Whole lake","short":"Whole lake","box":[16,94,784,650]}']
];
let raw = readFileSync(mapPath, 'utf8');

function putView(rawText, key, json) {
  const token = '"' + key + '":' + json;
  const re = new RegExp('"' + key + '":\\{"label":"[^"]*","short":"[^"]*","box":\\[[^\\]]+\\]\\}');
  if (re.test(rawText)) return rawText.replace(re, token);
  const at = rawText.indexOf('"here":{"label":"This place"');
  if (at < 0) throw new Error('could not find the here view');
  return rawText.slice(0, at) + token + ',' + rawText.slice(at);
}
raw = putView(raw, 'excelsior', view);
for (const [key, json] of extraViews) raw = putView(raw, key, json);

const layerJson = JSON.stringify(layer);
const marker = '],"credit":';
const docksAt = raw.lastIndexOf('{"id":"docks"');
if (docksAt >= 0) {
  const end = raw.indexOf(marker, docksAt);
  if (end < 0) throw new Error('docks layer is not at the end of the layers list');
  raw = raw.slice(0, docksAt) + layerJson + raw.slice(end);
} else {
  const idx = raw.lastIndexOf(marker);
  if (idx < 0) throw new Error('could not find layers/credit join');
  raw = raw.slice(0, idx) + ',' + layerJson + raw.slice(idx);
}
JSON.parse(raw);
writeFileSync(mapPath, raw);
console.log('wrote docks layer,', features.length, 'pins');
