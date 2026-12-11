/* W20-A9: #9 splash/load timing under throttled network — persistent CDP session.
 * Usage: bun agent-ctx/tmp-w20a9/cdp-timeline.ts <wsUrl>
 * - injects new-document timeline recorder (rAF frame counter + resource bytes)
 * - disables cache + emulates 768KB/s / 120ms
 * - Page.reload via CDP, polls __tl, captures screenshots at key points
 * - prints a timeline log; saves PNGs to agent-ctx/W20-A9-09-*.png
 */
import { writeFileSync } from 'fs';
import { setTimeout as delay } from 'timers/promises';

const R = '/home/z/my-project/agent-ctx';
const wsUrl = process.argv[2]!;
const THROTTLE_BPS = 786432;
const LATENCY = 120;

const ws = new WebSocket(wsUrl);
await new Promise<void>((res, rej) => {
  ws.addEventListener('open', () => res());
  ws.addEventListener('error', (e) => rej(new Error(String(e))));
});
let nextId = 1;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(String(ev.data));
  if (msg.id != null && pending.has(msg.id)) {
    const p = pending.get(msg.id)!;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message ?? JSON.stringify(msg.error)));
    else p.resolve(msg.result);
  }
});
const send = (method: string, params: any = {}) => {
  const id = nextId++;
  const p = new Promise<any>((resolve, reject) => pending.set(id, { resolve, reject }));
  ws.send(JSON.stringify({ id, method, params }));
  return p;
};
const evalJs = async (expr: string) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
  if (r.exceptionDetails) return { err: r.exceptionDetails.text };
  return { val: r.result?.value };
};

const RECORDER = `(() => {
  const rec = window.__tl = { t0: performance.now(), splashHidden: null, bootDone: null, frames: 0, resCount: 0, resBytes: 0, canvasFirst: null, log: [] };
  const note = (m) => rec.log.push([Math.round(performance.now() - rec.t0), m]);
  note('doc ' + document.readyState);
  document.addEventListener('DOMContentLoaded', () => note('DOMContentLoaded'));
  const loop = () => {
    rec.frames++;
    const s = document.getElementById('prejs-splash');
    const disp = s ? (s.style.display || 'block') : 'missing';
    const c = document.querySelector('canvas');
    if (c && rec.canvasFirst == null && s == null) { rec.canvasFirst = performance.now() - rec.t0; note('splash removed (canvas loader)'); }
    if (disp === 'none' && rec.splashHidden == null) { rec.splashHidden = performance.now() - rec.t0; note('splash display none'); }
    const res = performance.getEntriesByType('resource');
    rec.resCount = res.length; rec.resBytes = res.reduce((a, r) => a + (r.transferSize || 0), 0);
    if (window.__game && rec.bootDone == null) { rec.bootDone = performance.now() - rec.t0; note('__game ready'); }
    if (performance.now() - rec.t0 < 120000) requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
})();`;

async function shot(name: string) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${R}/W20-A9-${name}.png`, Buffer.from(r.data, 'base64'));
  console.log(`shot ${name} ${new Date().toISOString().slice(11, 19)}`);
}

async function main() {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: RECORDER, runImmediately: true });
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Network.emulateNetworkConditions', { offline: false, latency: LATENCY, downloadThroughput: THROTTLE_BPS, uploadThroughput: Math.floor(THROTTLE_BPS / 4) });
  console.log(`injected+throttled ${THROTTLE_BPS}B/s ${LATENCY}ms, cache disabled`);

  await send('Page.reload', { ignoreCache: true });
  const t0 = Date.now();
  let stage = 0;
  const prevFrames = { v: -1 };
  const samples: string[] = [];
  let menuAt: number | null = null;

  while (Date.now() - t0 < 150000) {
    await delay(1000);
    const { val } = await evalJs(`(() => {
      const tl = window.__tl;
      const st = window.__game ? (window.__game.state.isMenu ? 'MENU' : window.__game.state.isPlaying ? 'PLAY' : 'other') : (document.getElementById('prejs-splash') ? 'SPLASH' : 'loading');
      return JSON.stringify({ st, tl: tl ? { hidden: tl.splashHidden == null ? null : Math.round(tl.splashHidden), canvasFirst: tl.canvasFirst == null ? null : Math.round(tl.canvasFirst), frames: tl.frames, res: tl.resCount, mb: +(tl.resBytes / 1048576).toFixed(1), boot: tl.bootDone == null ? null : Math.round(tl.bootDone) } : null });
    })()`);
    const t = Math.round((Date.now() - t0) / 1000);
    const line = `t+${t}s ${val}`;
    samples.push(line);
    console.log(line);
    let d: any = null;
    try { d = JSON.parse(String(val)); } catch { d = null; }
    const tl = d?.tl;
    if (d?.st === 'MENU' && menuAt == null) {
      menuAt = t;
      await shot('09-throttle-menu');
      break;
    }
    // screenshots: right after splash->canvas transition; mid download (2MB, 8MB); anim-check pair
    if (stage === 0 && tl && (tl.hidden != null || tl.canvasFirst != null)) { await shot('09-throttle-canvas-start'); stage = 1; }
    else if (stage === 1 && tl && tl.mb >= 1.5) { await shot('09-throttle-mid-a'); stage = 2; }
    else if (stage === 2 && tl && tl.mb >= 5) { await shot('09-throttle-mid-b'); stage = 3; }
    else if (stage === 3 && tl && tl.mb >= 10) { await shot('09-throttle-mid-c'); stage = 4; }
    // frame advance check every sample
    if (tl) {
      if (prevFrames.v >= 0 && tl.frames <= prevFrames.v) console.log(`  !! FRAMES STALLED (${tl.frames})`);
      prevFrames.v = tl.frames;
    }
  }
  // final anim proof: two shots 1s apart while loading (if still loading) or use mid-a/mid-b
  const { val: fin } = await evalJs(`(() => JSON.stringify(window.__tl ? { hidden: window.__tl.splashHidden == null ? null : Math.round(window.__tl.splashHidden), canvasFirst: window.__tl.canvasFirst == null ? null : Math.round(window.__tl.canvasFirst), boot: window.__tl.bootDone == null ? null : Math.round(window.__tl.bootDone), frames: window.__tl.frames, resCount: window.__tl.resCount, mb: +(window.__tl.resBytes / 1048576).toFixed(1), log: window.__tl.log } : null))()`);
  console.log('FINAL ' + fin);
  writeFileSync(`${R}/tmp-w20a9/s1-timeline.json`, JSON.stringify({ samples, final: JSON.parse(String(fin)), menuAt }, null, 2));

  await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await send('Network.setCacheDisabled', { cacheDisabled: false });
  console.log('unthrottled, cache re-enabled; menuAt=' + menuAt);
  await delay(150);
  ws.close();
}
main().catch((e) => { console.error(String(e)); process.exit(1); });
