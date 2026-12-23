/* W12-A1e: offline replication of our font.ts rasterizePixels (canvas 2D path)
 * via @napi-rs/canvas (Skia) — same rasterizer family as the browser.
 *
 * Replicates EXACTLY (font.ts L584-799, def font config: 18px 'mindustry-font',
 * shadowOffset 2, shadowColor #3f3f3f a=1, NO border):
 *   - box from ctx.measureText (actualBoundingBox*, floor/ceil like rasterize)
 *   - scratch canvas srcW x srcH, translate(-boxLeft,-boxTop), fillStyle #fff,
 *     textAlign left, baseline alphabetic, fillText(ch, 0, 0) -> alpha = coverage
 *   - integer pipeline: g = GAMMA_LUT[c]; dMain = blendAlpha(g,g);
 *     shadow: sSrc = g (aC1, no border) at -2 rows, aF = dMain + floor(sSrc*(255-dMain)/255)
 * Outputs agent-ctx/tmp/w12a1e-canvas-sim.json: per glyph {box, cov[][],
 * main_ink, main_rows[], def_ink, def_rows[], inks by correction power P}.
 */
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { readFileSync, writeFileSync } from 'fs';

const FONT = '/home/z/my-project/public/assets/fonts/font.woff';
const SIZE = 18;
const GLYPHS = [...'eoami08MW', 'P', 'l', 'S'];

if (!GlobalFonts.registerFromPath(FONT, 'mindustry-font')) {
  throw new Error('font registration failed');
}

const GAMMA = 1.8;
const GAMMA_LUT = new Float64Array(256);
for (let c = 0; c < 256; c++) GAMMA_LUT[c] = Math.floor(255 * Math.pow(c / 255, GAMMA));
const blendAlpha = (sa: number, da: number) => sa + Math.floor((da * (255 - sa)) / 255);

// correction LUT factory: c' = 255*(c/255)^P (P=1 -> identity)
function makePowerLUT(P: number): Float64Array {
  const lut = new Float64Array(256);
  for (let c = 0; c < 256; c++) lut[c] = Math.round(255 * Math.pow(c / 255, P));
  return lut;
}

function measureAndRasterize(ch: string) {
  // measure context == scratch context semantics (same font string, same rules)
  const probe = createCanvas(8, 8);
  const pctx = probe.getContext('2d');
  pctx.font = `${SIZE}px mindustry-font`;
  pctx.textAlign = 'left';
  pctx.textBaseline = 'alphabetic';
  const m = pctx.measureText(ch);
  const bbLeft = (m as any).actualBoundingBoxLeft ?? 0;
  const bbRight = (m as any).actualBoundingBoxRight ?? m.width;
  const bbAscent = (m as any).actualBoundingBoxAscent ?? 12;
  const bbDescent = (m as any).actualBoundingBoxDescent ?? 2;

  const outline = 0;
  const shadowExtra = 2; // shadowOffset 2 > 0
  const boxLeft = Math.floor(-bbLeft) - outline;
  const boxRight = Math.ceil(bbRight) + outline;
  const boxTop = Math.floor(-bbAscent) - outline;
  const boxBottom = Math.ceil(bbDescent) + outline + shadowExtra;
  const srcW = boxRight - boxLeft;
  const srcH = boxBottom - boxTop;

  const canvas = createCanvas(srcW, srcH);
  const sctx = canvas.getContext('2d');
  sctx.clearRect(0, 0, srcW, srcH);
  sctx.save();
  sctx.translate(-boxLeft, -boxTop);
  sctx.font = `${SIZE}px mindustry-font`;
  sctx.textAlign = 'left';
  sctx.textBaseline = 'alphabetic';
  sctx.fillStyle = '#ffffff';
  sctx.fillText(ch, 0, 0);
  const data = sctx.getImageData(0, 0, srcW, srcH).data;
  sctx.restore();

  const cov: number[][] = [];
  for (let y = 0; y < srcH; y++) {
    const row: number[] = [];
    for (let x = 0; x < srcW; x++) row.push(data[(y * srcW + x) * 4 + 3]);
    cov.push(row);
  }
  return { boxLeft, boxTop, srcW, srcH, cov };
}

// font.ts integer pipeline (closed form, exactly as rasterizePixels L722-793)
function pipeline(cov: number[][], correctLUT: Float64Array) {
  const h = cov.length, w = cov[0].length;
  const g: number[][] = [];
  for (let y = 0; y < h; y++) {
    const row: number[] = [];
    for (let x = 0; x < w; x++) row.push(GAMMA_LUT[correctLUT[cov[y][x]]]);
    g.push(row);
  }
  const dmain = g.map((r) => r.map((v) => blendAlpha(v, v)));
  const main_ink = dmain.reduce((s, r) => s + r.reduce((a, b) => a + b, 0), 0);
  const main_rows = dmain.map((r) => r.reduce((a, b) => a + b, 0));

  const out: number[][] = [];
  for (let y = 0; y < h; y++) {
    const row: number[] = [];
    for (let x = 0; x < w; x++) {
      const aL = dmain[y][x];
      if (aL <= 0 && y < 2) { row.push(0); continue; }
      let aF = aL;
      if (y >= 2) {
        const sSrc = g[y - 2][x]; // aC1 = g (no border)
        if (sSrc > 0) aF = aF + Math.floor((sSrc * (255 - aF)) / 255);
      }
      row.push(aF);
    }
    out.push(row);
  }
  const def_ink = out.reduce((s, r) => s + r.reduce((a, b) => a + b, 0), 0);
  const def_rows = out.map((r) => r.reduce((a, b) => a + b, 0));
  return { main_ink, main_rows, def_ink, def_rows };
}

const ident = makePowerLUT(1);
const result: Record<string, any> = {};
for (const ch of GLYPHS) {
  const { boxLeft, boxTop, srcW, srcH, cov } = measureAndRasterize(ch);
  const base = pipeline(cov, ident);
  // candidate correction powers
  const byP: Record<string, { main: number; def: number }> = {};
  for (const P of [1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2.0, 2.2, 2.4, 2.6, 2.8, 3.0]) {
    const r = pipeline(cov, makePowerLUT(P));
    byP[P.toFixed(1)] = { main: r.main_ink, def: r.def_ink };
  }
  result[ch] = {
    boxLeft, boxTop, srcW, srcH, cov,
    main_ink: base.main_ink, main_rows: base.main_rows,
    def_ink: base.def_ink, def_rows: base.def_rows,
    byP,
  };
  console.log(`${ch}: box=${srcW}x${srcH} raw_ink=${cov.flat().reduce((a, b) => a + b, 0)} main=${base.main_ink} def=${base.def_ink}`);
}
writeFileSync('/home/z/my-project/agent-ctx/tmp/w12a1e-canvas-sim.json', JSON.stringify(result));
console.log('wrote w12a1e-canvas-sim.json');
