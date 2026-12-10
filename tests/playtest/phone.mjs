// Phone first-timer playtest: touch only, 390x844. node tests/playtest/phone.mjs
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
const dir = resolve('.');
const OUT = resolve('out/playtest/phone'); mkdirSync(OUT, { recursive: true });
const roots = [dir, resolve(dir, '..'), ...readdirSync(resolve(dir, '..')).map((d) => resolve(dir, '..', d))];
let chromium; for (const r of roots) { const p = join(r, 'node_modules', 'playwright-core'); if (existsSync(p)) { ({ chromium } = createRequire(join(r, 'package.json'))('playwright-core')); break; } }
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '') || 'index.html';
  if (path === 'api/v1/time') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ serverTime: Date.now(), serverTimeIso: new Date().toISOString() })); return; }
  const parts = path.split('/');
  if (parts.some((p) => p.startsWith('.') || p === '..') || ['tests', 'tools', 'node_modules'].includes(parts[0])) { res.writeHead(404).end(); return; }
  const file = join(dir, path);
  if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const { launchChrome } = await import('/home/albert/games/tools/gpu-chrome.mjs');
const { browser, close } = await launchChrome(chromium);
const W = 390, H = 844;
const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
page.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text()); });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => ['running', 'error'].includes(document.documentElement.dataset.starhermit), null, { timeout: 90000 }).catch(() => {});
await page.waitForTimeout(8000);
let n = 0;
const shot = async (label = '') => { n++; const f = `${String(n).padStart(2, '0')}.png`; await page.screenshot({ path: join(OUT, f) }); console.log('shot', f, label); };
const tp = (x, y) => ({ x: x * W, y: y * H });
const tap = async (x, y, label = '') => { const p = tp(x, y); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] }); await page.waitForTimeout(80); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(900); console.log('tap', x, y, label); };
const drag = async (pts, hold = 0) => { // pts: [[x,y],...] fractions; finger stays down
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [tp(...pts[0])] });
  for (const q of pts.slice(1)) { await page.waitForTimeout(90); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [tp(...q)] }); }
  await page.waitForTimeout(hold);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};
const line = (a, b, k = 12) => Array.from({ length: k }, (_, i) => [a[0] + (b[0] - a[0]) * i / (k - 1), a[1] + (b[1] - a[1]) * i / (k - 1)]);
const script = JSON.parse(process.env.PT_STEPS || 'null');
globalThis.H = { page, tap, drag, line, shot };
const steps = (await import('./phone-steps.mjs')).default;
await steps({ page, tap, drag, line, shot });
await close(); server.close();
