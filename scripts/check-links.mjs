// Verifies that every internal href/src in dist HTML (excluding play/) resolves to a file.
import fs from 'node:fs';
import path from 'node:path';
import { DIST, getBase } from './lib.mjs';

const base = getBase();
const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!(dir === DIST && e.name === 'play')) walk(p); }
    else if (e.name.endsWith('.html')) files.push(p);
  }
})(DIST);

const problems = [];
const idCache = new Map();
const hasId = (file, id) => {
  if (!idCache.has(file)) idCache.set(file, fs.readFileSync(file, 'utf8'));
  return idCache.get(file).includes(`id="${id}"`);
};

// Resolves an internal URL (base-prefixed, optional #fragment) to a file in dist; records a problem when it does not resolve.
function checkUrl(from, raw) {
  const url0 = raw.replace(/&amp;/g, '&');
  const [pathPart, frag] = [url0.split('#')[0].split('?')[0], url0.includes('#') ? url0.split('#')[1] : ''];
  if (!pathPart.startsWith(base)) { problems.push(`${from}: "${raw}" is not under base ${base}`); return; }
  let target = path.join(DIST, decodeURIComponent(pathPart.slice(base.length)));
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) target = path.join(target, 'index.html');
  if (!fs.existsSync(target)) { problems.push(`${from}: "${raw}" -> missing file`); return; }
  if (frag && target.endsWith('.html') && !path.relative(DIST, target).startsWith('play') && !hasId(target, decodeURIComponent(frag))) problems.push(`${from}: "${raw}" -> no element with id "${frag}"`);
}
let count = 0;
for (const f of files) {
  const html = fs.readFileSync(f, 'utf8');
  const re = /\b(?:href|src|data-src)="([^"]*)"/g;
  let m;
  while ((m = re.exec(html))) {
    const url = m[1].replace(/&amp;/g, '&');
    if (!url || url.startsWith('#') || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url)) continue; // external, mailto:, data:
    count++;
    checkUrl(path.relative(DIST, f), m[1]);
  }
  // meta refresh redirects (the stubs for editions' old pages)
  const refresh = /<meta\s+http-equiv="refresh"\s+content="[^"]*?url=([^"]*)"/i.exec(html);
  if (refresh) { count++; checkUrl(path.relative(DIST, f), refresh[1]); }
  // CSP sanity: no inline scripts or styles
  if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(html)) problems.push(`${path.relative(DIST, f)}: inline <script>`);
  if (/\sstyle="/i.test(html) || /<style[\s>]/i.test(html)) problems.push(`${path.relative(DIST, f)}: inline style`);
}
if (problems.length) {
  console.error(`Link check FAILED (${problems.length}):\n` + problems.map((p) => '  - ' + p).join('\n'));
  process.exit(1);
}
console.log(`Link check OK: ${files.length} pages, ${count} internal references (base ${base})`);
