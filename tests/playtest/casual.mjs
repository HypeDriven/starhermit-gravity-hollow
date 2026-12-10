import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
const dir = resolve('.');
const out = resolve('out/playtest/casual'); mkdirSync(out, { recursive: true });
function findPlaywright() {
  const roots = [dir, resolve(dir, '..'), ...readdirSync(resolve(dir, '..')).map((d) => resolve(dir, '..', d))];
  for (const r of roots) { const p = join(r, 'node_modules', 'playwright-core'); if (existsSync(p)) return createRequire(join(r, 'package.json'))('playwright-core'); }
  throw new Error('no playwright-core');
}
const { chromium } = findPlaywright();
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.ts': 'text/plain', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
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
const problems = [];
page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/No available adapters|GL Driver|\/api\//.test(m.text() + (m.location()?.url ?? ''))) problems.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
let n = 0;
const cdp = await ctx.newCDPSession(page);
import('node:fs').then(() => {});
const { writeFileSync } = await import('node:fs');
const shot = async (tag = '') => {
  n++; const nn = String(n).padStart(2, '0');
  await page.screenshot({ path: join(out, `${nn}.png`) });
  if (n <= 3 || n % 6 === 0) {
    try { const r = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: false }); writeFileSync(join(out, `${nn}-cdp.png`), Buffer.from(r.data, 'base64')); } catch (e) { console.log('cdp fail', e.message); }
    try { const d = await page.evaluate(() => { const c = document.querySelector('canvas'); return c ? c.toDataURL('image/png') : ''; }); if (d) writeFileSync(join(out, `${nn}-canvas.png`), Buffer.from(d.split(',')[1], 'base64')); } catch (e) { console.log('canvas fail', e.message); }
  }
  console.log('shot', n, tag, await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 200)));
};
const key = async (k, ms = 120) => { await page.keyboard.down(k); await page.waitForTimeout(ms); await page.keyboard.up(k); await page.waitForTimeout(400); };
const t0 = Date.now();
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => ['running', 'error'].includes(document.documentElement.dataset.starhermit), null, { timeout: 90000 }).catch(() => {});
await page.waitForTimeout(8000);
console.log('state', await page.evaluate(() => document.documentElement.dataset.starhermit), await page.evaluate(() => document.body.innerText.slice(0, 300)), await page.evaluate(() => [...document.querySelectorAll('canvas')].map((c) => c.width + 'x' + c.height)));
await shot('title');
await key('Enter'); await shot('modes');
await key('Enter'); await page.waitForTimeout(2500); await shot('after first Enter');
await key('Enter'); await page.waitForTimeout(2500); await shot('after second Enter');
// steer: wander with arrows, boost, screenshot every few actions
const dirs = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];
async function wander(secs) {
  const end = Date.now() + secs * 1000; let i = 0;
  while (Date.now() < end) {
    const d = dirs[i % 4]; await page.keyboard.down(d);
    if (i % 3 === 0) await page.keyboard.down('Space');
    await page.waitForTimeout(1500);
    await page.keyboard.up('Space'); await page.keyboard.up(d);
    if (i % 2 === 1) await shot('wander ' + i);
    i++;
  }
}
await wander(25);
await page.mouse.move(300, 300); await page.mouse.down(); await page.mouse.move(1100, 600, { steps: 20 }); await page.waitForTimeout(2000); await shot('drag'); await page.mouse.up();
await wander(20);
await key('Escape'); await shot('pause');
await key('Escape'); await page.waitForTimeout(500);
await wander(30);
await shot('late');
await key('Escape'); await key('Tab'); await key('Tab'); await key('Tab'); await key('Tab'); await key('Enter'); await page.waitForTimeout(1500); await shot('left');
// try other mode: Play -> Tab to Challenges
await key('Enter'); await shot('modes2');
await key('Tab'); await key('Tab'); await shot('tab2'); await key('Enter'); await shot('challenges');
await key('Enter'); await shot('setup'); await key('Enter'); await page.waitForTimeout(3000); await shot('challenge start');
await wander(25);
await shot('end');
console.log('elapsed', (Date.now() - t0) / 1000, 'problems', problems);
await close(); server.close();
