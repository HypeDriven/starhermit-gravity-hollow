export default async ({ page, tap, drag, line, shot }) => {
  const W = 390, H = 844;
  const dump = async (l) => console.log('TEXT', l, JSON.stringify(await page.evaluate(() => document.body.innerText.replace(/\n+/g, ' | ').slice(0, 400))));
  // tap the center of a visible DOM element found by text (what a thumb would hit)
  const tapText = async (re, l) => {
    const box = await page.evaluate((src) => {
      const r = new RegExp(src, 'i');
      const els = [...document.querySelectorAll('button,[role=button],a,div,span')].filter((e) => e.children.length < 3 && r.test(e.innerText || e.getAttribute('aria-label') || ''));
      const e = els.sort((a, b) => a.getBoundingClientRect().width * a.getBoundingClientRect().height - b.getBoundingClientRect().width * b.getBoundingClientRect().height)[0];
      if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    }, re.source);
    console.log('find', re, JSON.stringify(box));
    if (box) await tap(box.x / W, box.y / H, l); return !!box;
  };
  await page.waitForTimeout(6000);
  await shot('title'); await dump('title');
  console.log('A11Y', (await page.accessibility?.snapshot?.().then((s) => JSON.stringify(s).slice(0, 800)).catch(() => 'n/a')));
  await tapText(/^\s*play/, 'Play'); await shot('modes'); await dump('modes');
  await tapText(/learn/, 'Learn'); await page.waitForTimeout(3000); await shot('learn'); await dump('learn');
  for (let i = 0; i < 4; i++) { await drag(line([0.5, 0.6], [0.8 - 0.4 * (i % 2), 0.4 + 0.2 * (i % 2)]), 800); await shot('learn drag ' + i); }
  await dump('learn after');
  await page.waitForTimeout(500);
};
