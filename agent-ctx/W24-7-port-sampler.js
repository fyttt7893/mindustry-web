// W24-7 port in-page rAF canvas sampler — Issue 3.2 evidence pipeline.
// Draws the game canvas onto a 64x36 2D canvas each rAF frame, records the
// mean brightness (0-255) per frame. Sequence: settle menu → UI.settings.show()
// → settle → UI.settings.hide() → settle. Returns JSON [t, mean] series.
(async () => {
  const src = document.querySelector('canvas');
  const s2 = document.createElement('canvas');
  s2.width = 64; s2.height = 36;
  const ctx = s2.getContext('2d', { willReadFrequently: true });
  const frames = [];
  let run = true;
  const loop = () => {
    if (!run) return;
    ctx.clearRect(0, 0, 64, 36);
    ctx.drawImage(src, 0, 0, 64, 36);
    const d = ctx.getImageData(0, 0, 64, 36).data;
    let s = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { s += d[i] + d[i + 1] + d[i + 2]; n++; }
    frames.push([Math.round(performance.now()), Math.round((s / n) * 100) / 100]);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const g = window.__game;
  await sleep(700);           // menu steady baseline
  g.UI.settings.show();      // open settings
  await sleep(1300);          // settings-open steady
  g.UI.settings.hide();      // back to menu (the "Back" action)
  await sleep(1300);          // menu steady again
  run = false;
  await sleep(80);
  let fps = null;
  try { fps = g.Core.graphics.framesPerSecond; } catch (e) { /* noop */ }
  return JSON.stringify({ fps, n: frames.length, frames });
})()
