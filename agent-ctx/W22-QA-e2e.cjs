/**
 * W22-QA — final quality-gate browser e2e (Playwright fallback because the
 * agent-browser Chrome instance dies ~at menu render start in this sandbox;
 * evidence of that instability collected in W22-QA-PROGRESS.md).
 * Mirrors the prescribed agent-browser steps:
 *   - open http://localhost:3000, wait for game boot (~15s)
 *   - screenshot agent-ctx/W22-QA-home.png (1280x720)
 *   - eval typeof __game  (expect "object")
 *   - eval __game.state ? __game.state.map : 'no-map'
 *   - collect page errors (fatal count) + console tail
 */
const { chromium } = require('/home/z/.npm-global/lib/node_modules/playwright');
const fs = require('fs');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const logs = [];
  const pageErrors = [];
  page.on('console', (m) => { logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => { pageErrors.push(`[PAGEERROR] ${e.message}`); });
  const bootDone = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('boot timeout 120s')), 120000);
    page.on('console', (m) => {
      if (m.text().includes('Total time to load')) { clearTimeout(t); resolve(m.text()); }
    });
  });
  await page.goto('http://localhost:3000', { waitUntil: 'load', timeout: 90000 });
  const bootLine = await bootDone;
  await page.waitForTimeout(4000); // menu slide-in settle

  const typeofGame = await page.evaluate(() => typeof __game);
  const mapInfo = await page.evaluate(() => {
    try { return __game && __game.state ? __game.state.map : 'no-map'; }
    catch (e) { return 'eval-error: ' + e.message; }
  });
  const menuState = await page.evaluate(() => {
    try {
      return {
        isMenu: __game.state.isMenu, isGame: __game.state.isGame,
        rendererOk: !!__game.renderer, uiOk: !!__game.UI, coreOk: !!__game.Core,
        canvasCount: document.querySelectorAll('canvas').length,
      };
    } catch (e) { return 'eval-error: ' + e.message; }
  });
  await page.screenshot({ path: 'agent-ctx/W22-QA-home.png' });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: 'agent-ctx/W22-QA-home-b.png' });

  fs.writeFileSync('agent-ctx/W22-QA-e2e-console.txt',
    `boot: ${bootLine}\n--- typeof __game: ${typeofGame}\n--- map: ${JSON.stringify(mapInfo)}\n` +
    `--- state: ${JSON.stringify(menuState)}\n--- pageErrors(${pageErrors.length}): ${pageErrors.join(' | ') || '(none)'}\n` +
    logs.slice(-60).join('\n') + '\n');

  console.log('BOOT:', bootLine);
  console.log('TYPEOF_GAME:', typeofGame);
  console.log('MAP:', JSON.stringify(mapInfo));
  console.log('STATE:', JSON.stringify(menuState));
  console.log('PAGE_ERRORS:', pageErrors.length, pageErrors.join(' | ') || '(none)');
  await ctx.close();
  await browser.close();
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
