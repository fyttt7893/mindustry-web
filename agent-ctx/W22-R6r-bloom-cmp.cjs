/**
 * W22-R6r — deterministic bloom ON/OFF visual comparison on the Glacier map
 * (bright ice terrain — 77% of world pixels above the 1.5 threshold).
 *
 * Flow (both runs, identical timing): boot → Play → Custom Game → Glacier →
 * Survival → Play → wait 18s → screenshot 1280x720.
 * The OFF run seeds localStorage 'arc-settings' {"bloom":false} via
 * addInitScript (Settings reads it at boot → Renderer.init skips setupBloom).
 */
const { chromium } = require('/home/z/.npm-global/lib/node_modules/playwright');

const SHOT = (p) => `agent-ctx/${p}`;
const CLICKS = [
  { x: 236, y: 185, name: 'menu-Play', wait: 1500 },
  { x: 493, y: 326, name: 'play-CustomGame', wait: 1500 },
  { x: 418, y: 496, name: 'maps-Glacier', wait: 1800 },
  { x: 760, y: 620, name: 'preview-Play', wait: 0 },
];

async function run(browser, bloomOn, tag) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  if (!bloomOn) {
    await ctx.addInitScript(() => {
      try { localStorage.setItem('arc-settings', JSON.stringify({ bloom: false })); } catch (e) { /* non-origin doc */ }
    });
  }
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', (m) => { logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => { logs.push(`[PAGEERROR] ${e.message}`); });

  const bootDone = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('boot timeout 120s')), 120000);
    page.on('console', (m) => {
      if (m.text().includes('Total time to load')) { clearTimeout(t); resolve(m.text()); }
    });
  });
  await page.goto('http://localhost:3000', { waitUntil: 'load', timeout: 90000 });
  const boot = await bootDone;
  const gl2 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('experimental-webgl2'));
  });
  await page.waitForTimeout(3500); // let the menu slide-in animation settle
  for (const c of CLICKS) {
    await page.mouse.move(c.x, c.y);
    await page.waitForTimeout(150);
    await page.mouse.down();
    await page.waitForTimeout(70);
    await page.mouse.up();
    await page.waitForTimeout(c.wait || 0);
    await page.screenshot({ path: SHOT(`W22-R6r-${tag}-st${c.name}.png`) });
  }
  await page.waitForTimeout(18000);
  await page.screenshot({ path: SHOT(`W22-R6r-glacier-${tag}.png`) });
  const errs = logs.filter((l) => /\[error\]|PAGEERROR|bloom|shader|WebGL/i.test(l));
  require('fs').writeFileSync(SHOT(`W22-R6r-${tag}-console.txt`), logs.slice(-120).join('\n'));
  await ctx.close();
  return { boot, gl2, errs };
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const on = await run(browser, true, 'on');
    console.log('ON :', JSON.stringify(on));
    const off = await run(browser, false, 'off');
    console.log('OFF:', JSON.stringify(off));
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
