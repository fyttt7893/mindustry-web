/* W12-A1b: PIL (FreeType) ground-truth rasterization of the Mindustry def-font
 * pipeline vs our pipeline hypothesis. Produces per-glyph coverage so we can
 * (a) derive what FreeType coverage looks like after gamma 1.8 + renderCount 2
 *     + shadow (Java def font), and
 * (b) compare with the ink in OUR screenshots (W12-D1-*) and vanilla refs.
 */
import { readFileSync } from 'fs';

const FONT = '/home/z/my-project/public/assets/fonts/font.woff';
const SIZE = 18;

const py = Bun.spawnSync(['python3', '-'], {
  input: `
from PIL import Image, ImageFont, ImageDraw
import json, sys

FONT = "${FONT}"
SIZE = ${SIZE}

# FreeTypeFontGenerator: setPixelSizes(0, 18); loadChar flags = FORCE_AUTOHINT|TARGET_NORMAL (autoMedium)
# PIL: ImageFont.truetype(..., layout_engine=...) - hinting not directly exposed;
# render A8 coverage at size 18.
font = ImageFont.truetype(FONT, SIZE)
out = {}
for ch in "AMWmgberylliumQq0189:.":
    mask = font.getmask(ch, mode="L")
    w, h = mask.size
    rows = []
    for y in range(h):
        rows.append([mask.getpixel((x, y)) for x in range(w)])
    bbox = font.getbbox(ch)
    out[ch] = {"size": [w, h], "bbox": list(bbox), "rows": rows}
json.dump(out, sys.stdout)
`,
});
 const result = JSON.parse(py.stdout.toString());
if (py.exitCode !== 0 || !result || Object.keys(result).length === 0) {
  console.error('python failed:', py.stderr.toString().slice(0, 500));
  throw new Error('fail');
}
// Java pipeline per pixel: gamma 1.8 on coverage, then renderCount=2 self-over.
const gammaLut = new Array(256);
for (let c = 0; c < 256; c++) gammaLut[c] = Math.floor(255 * Math.pow(c / 255, 1.8));
const blend = (sa: number, da: number) => sa + Math.floor((da * (255 - sa)) / 255);

for (const [ch, g] of Object.entries(result) as [string, any][]) {
  const [w, h] = g.size;
  const rows = g.rows as number[][];
  // count coverage classes and pipeline alpha stats
  let raw50 = 0, raw1 = 0, raw255 = 0, pipe50 = 0, pipe1 = 0, pipe255 = 0;
  let rawSum = 0, pipeSum = 0, n = w * h;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = rows[y][x];
      const a = gammaLut[c];
      const d = blend(blend(a, 0), 0); // M over M over empty = blend(a, a) actually:
    }
  }
  // correct: renderCount 2 => a2 = blend(a, a)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = rows[y][x];
      const a = gammaLut[c];
      const a2 = blend(a, a);
      rawSum += c; pipeSum += a2;
      if (c > 0) raw1++; if (c >= 128) raw50++; if (c === 255) raw255++;
      if (a2 > 0) pipe1++; if (a2 >= 128) pipe50++; if (a2 === 255) pipe255++;
    }
  }
  console.log(
    `glyph '${ch}' ${w}x${h} bbox=${JSON.stringify(g.bbox)}: raw cov>0=${raw1} cov>=128=${raw50} cov=255=${raw255} avg=${(rawSum / n).toFixed(1)} | pipeline(gamma+rc2) a>0=${pipe1} a>=128=${pipe50} a=255=${pipe255} avg=${(pipeSum / n).toFixed(1)}`,
  );
}
