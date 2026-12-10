// Desktop playtest: real UI only. node tests/playtest/desktop.mjs [GAME_DIR]
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, writeFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
const dir = resolve(process.argv[2] ?? '.');
const OUT = resolve(dir, 'out/playtest/desktop'); mkdirSync(OUT, { recursive: true });
function findPW() { for (const r of [dir, resolve(dir, '..'), ...readdirSync(resolve(dir, '..')).map((d) => resolve(dir, '..', d))]) { const p = join(r, 'node_modules', 'playwright-core'); if (existsSync(p)) return createRequire(join(r, 'package.json'))('playwright-core'); } throw new Error('no playwright'); }
const { chromium } = findPW();
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '') || 'index.html';
  if (path === 'api/v1/time') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ serverTime: Date.now(), serverTimeIso: new Date().toISOString() })); return; }
  const parts = path.split('/');
  if (parts.some((p) => p.startsWith('.') || p === '..') || ['tests', 'tools', 'node_modules', 'out'].includes(parts[0])) { res.writeHead(404).end(); return; }
  const file = join(dir, path);
  if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const { launchChrome } = await import('/home/albert/games/tools/gpu-chrome.mjs');
const { browser, close } = await launchChrome(chromium);
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log('console', m.type(), m.text().slice(0, 200)); });
page.on('pageerror', (e) => console.log('pageerror', e.message));
let n = 0;
const cdp = await ctx.newCDPSession(page);
const shot = async (tag = '') => {
  n++; const f = join(OUT, `${String(n).padStart(2, '0')}.png`);
  await page.screenshot({ path: f });
  const txt = await page.evaluate(() => (document.getElementById('starhermit-copy')?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 300));
  console.log(`shot ${n} ${tag} | ${txt}`);
};
const W = 1440, H = 900;
async function names() { return page.evaluate(() => [...document.querySelectorAll('button,[role=button],[tabindex],a,input')].map((e) => (e.getAttribute('aria-label') || e.innerText || e.id || '').trim().slice(0, 50)).filter(Boolean)); }
// Click a real control by visible/accessible text; fall back to Tab-walking + Enter.
async function click(text, tag) {
  const re = typeof text === 'string' ? new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : text;
  for (let i = 0; i < 15; i++) {
    const loc = page.getByRole('button', { name: re }).first();
    if (await loc.count()) { await loc.click({ timeout: 3000 }).catch(() => {}); console.log('clicked', text); await page.waitForTimeout(1200); return true; }
    const t = page.getByText(re).first();
    if (await t.count()) { await t.click({ timeout: 3000 }).catch(() => {}); console.log('clicked(text)', text); await page.waitForTimeout(1200); return true; }
    await page.waitForTimeout(500);
  }
  console.log('NOT FOUND', text, JSON.stringify((await names()).slice(0, 40)));
  return false;
}
const hold = async (keys, ms) => { for (const k of keys) await page.keyboard.down(k); await page.waitForTimeout(ms); for (const k of keys) await page.keyboard.up(k); };
const tap = async (k) => { await page.keyboard.down(k); await page.waitForTimeout(80); await page.keyboard.up(k); };
// Chase play: sweep around, boost, spit, burst, mouse-steer; screenshot periodically.
async function play(seconds, label) {
  const end = Date.now() + seconds * 1000; let i = 0;
  const dirs = [['KeyD'], ['KeyD', 'KeyS'], ['KeyS'], ['KeyA', 'KeyS'], ['KeyA'], ['KeyA', 'KeyW'], ['KeyW'], ['KeyD', 'KeyW']];
  while (Date.now() < end) {
    const d = dirs[i % 8];
    if (i % 3 === 0) await page.mouse.move(W / 2 + Math.cos(i) * 350, H / 2 + Math.sin(i) * 250);
    for (const k of d) await page.keyboard.down(k);
    if (i % 2 === 0) await page.keyboard.down('Shift');
    await page.waitForTimeout(700);
    await page.keyboard.up('Shift');
    if (i % 4 === 1) await tap('KeyE');
    if (i % 5 === 2) await tap('KeyQ');
    for (const k of d) await page.keyboard.up(k);
    if (i % 3 === 2) await shot(`${label} play`);
    i++;
  }
}
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => ['running', 'error'].includes(document.documentElement.dataset.starhermit), null, { timeout: 90000 }).catch(() => {});
await page.waitForTimeout(6000);
await shot('title');
console.log('controls', JSON.stringify((await names()).slice(0, 40)));
await page.waitForTimeout(3000); await click('Play'); await page.waitForTimeout(1500);
if (!(await page.getByRole('button', { name: /Learn/i }).count())) await click('Play');
await shot('modes');
console.log('controls', JSON.stringify((await names()).slice(0, 40)));
async function startChallenge(name) {
  await click('Challenges'); await shot('challenges');
  if (!(await click(name))) return false;
  await shot('objectives ' + name);
  if (!(await click(/^start/i))) await tap('Enter');
  await page.waitForTimeout(5000); await shot('begun ' + name);
  return true;
}
async function leave() {
  await click(/^Pause$/); await page.waitForTimeout(800); await shot('paused');
  await click('Leave match'); await page.waitForTimeout(1500);
  await shot('left'); // may show results/title
}
async function backToModes() { for (const t of ['Back', 'Title', 'Home', 'Done', 'Close']) { if (await page.getByRole('button', { name: new RegExp(t, 'i') }).count()) { await click(t); } } }
// Learn
await click('Learn'); await shot('learn');
await click(/^start|begin|lesson/i); await page.waitForTimeout(3000);
await play(12, 'learn'); await leave();
// Challenges
for (const c of ['Last Hollow Standing', 'Pellet Pitch', 'Burst Bait', 'Closing Rim', 'Runaway Crumbs', 'Wake Race']) {
  console.log('=== ', c);
  if (!(await page.getByRole('button', { name: /Challenges/i }).count())) { await click('Play'); }
  if (await startChallenge(c)) { await play(25, c); await shot('end ' + c); await leave(); }
  await backToModes();
}
// Journey + Practice
for (const m of ['Journey', 'Practice']) {
  if (!(await page.getByRole('button', { name: new RegExp(m, 'i') }).count())) await click('Play');
  if (await click(m)) { await shot(m); await click(/stage-1|^1\b|Stage 1/i); await click(/^start/i); await page.waitForTimeout(4000); await play(20, m); await leave(); await backToModes(); }
}
await shot('final');
await close(); server.close();
