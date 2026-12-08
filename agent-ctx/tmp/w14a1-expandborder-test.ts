/* W14-A1: verbatim-execution test of font.ts's expandBorder() — the arc
 * PixmapPacker duplicateBorder ring (PixmapPacker.java L274-286).
 * The function body is extracted from the LIVE font.ts source (not copied)
 * and executed with an ImageData stub (bun has no DOM ImageData). */
import { readFileSync } from 'fs';

const src = readFileSync('/home/z/my-project/src/game/arc/graphics/font.ts', 'utf8');
const m = /function expandBorder\(src: ImageData\): ImageData \{[\s\S]*?\n\}/.exec(src);
if (!m) throw new Error('expandBorder not found in font.ts');
// strip the TS type annotations the stub-free eval would choke on
const body = m[0]
  .replace(/: ImageData/g, '')
  .replace(/const (\w+): (number|string)/g, 'const $1');

// minimal ImageData stub: transparent RGBA buffer
class ImageData {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  constructor(w: number, h: number) {
    this.width = w; this.height = h;
    this.data = new Uint8ClampedArray(w * h * 4);
  }
}
const expandBorder = new Function('ImageData', body + '\nreturn expandBorder;')(ImageData) as (src: any) => any;

let fails = 0;
const check = (cond: boolean, msg: string): void => {
  if (!cond) { fails++; console.error('FAIL:', msg); }
};

// build a 4x3 image where every pixel is (r=16*x+1, g=16*y+1, b=7, a=x*y+3)
const w = 4, h = 3;
const img = new ImageData(w, h);
for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4;
    img.data[o] = 16 * x + 1;
    img.data[o + 1] = 16 * y + 1;
    img.data[o + 2] = 7;
    img.data[o + 3] = x * y + 3;
  }
}
const out = expandBorder(img);
check(out.width === w + 2 && out.height === h + 2, `size ${out.width}x${out.height}`);
const px = (x: number, y: number): number[] => {
  const o = (y * (w + 2) + x) * 4;
  return [out.data[o], out.data[o + 1], out.data[o + 2], out.data[o + 3]];
};
const srcpx = (x: number, y: number): number[] => {
  const o = (y * w + x) * 4;
  return [img.data[o], img.data[o + 1], img.data[o + 2], img.data[o + 3]];
};
// interior unchanged
for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    const a = JSON.stringify(px(x + 1, y + 1)), b = JSON.stringify(srcpx(x, y));
    check(a === b, `interior (${x},${y}): ${a} != ${b}`);
  }
}
// ring: each ring pixel equals its nearest edge pixel
for (let x = 0; x < w; x++) {
  check(JSON.stringify(px(x + 1, 0)) === JSON.stringify(srcpx(x, 0)), `top ring @${x}`);
  check(JSON.stringify(px(x + 1, h + 1)) === JSON.stringify(srcpx(x, h - 1)), `bottom ring @${x}`);
}
for (let y = 0; y < h; y++) {
  check(JSON.stringify(px(0, y + 1)) === JSON.stringify(srcpx(0, y)), `left ring @${y}`);
  check(JSON.stringify(px(w + 1, y + 1)) === JSON.stringify(srcpx(w - 1, y)), `right ring @${y}`);
}
// corners
check(JSON.stringify(px(0, 0)) === JSON.stringify(srcpx(0, 0)), 'corner 00');
check(JSON.stringify(px(w + 1, 0)) === JSON.stringify(srcpx(w - 1, 0)), 'corner 10');
check(JSON.stringify(px(0, h + 1)) === JSON.stringify(srcpx(0, h - 1)), 'corner 01');
check(JSON.stringify(px(w + 1, h + 1)) === JSON.stringify(srcpx(w - 1, h - 1)), 'corner 11');

// 1x1 degenerate glyph: ring all around = the single pixel
const one = new ImageData(1, 1);
one.data[0] = 9; one.data[1] = 8; one.data[2] = 7; one.data[3] = 6;
const o2 = expandBorder(one);
for (let y = 0; y < 3; y++) {
  for (let x = 0; x < 3; x++) {
    const o = (y * 3 + x) * 4;
    check(o2.data[o] === 9 && o2.data[o + 1] === 8 && o2.data[o + 2] === 7 && o2.data[o + 3] === 6,
      `1x1 ring (${x},${y})`);
  }
}
console.log(fails === 0 ? 'expandBorder: ALL OK (verbatim font.ts execution)' : `expandBorder: ${fails} FAILURES`);
