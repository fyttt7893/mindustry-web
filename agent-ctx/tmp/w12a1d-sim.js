// W12-A1d static verification: simulate font.ts rasterizePixels border pass on a
// synthetic 'i'-stem (box 7x18, boxLeft=-1, boxTop=-16 — the ground-truth 'i'
// geometry from W12-R1-ft-outline.txt: w=7 h=18 left=-1 top=16).
// Compare BUGGY mid-pass clearRect(0,0,srcW,srcH) (device-space under active
// translate(-boxLeft,-boxTop)) vs FIXED clearRect(boxLeft,boxTop,srcW,srcH).
const FONT_GAMMA = 1.8;
const GAMMA_LUT = new Uint8Array(256);
for (let c = 0; c < 256; c++) GAMMA_LUT[c] = Math.floor(255 * Math.pow(c / 255, FONT_GAMMA));
const blendAlpha = (srcA, dstA) => srcA + Math.floor(dstA * (255 - srcA) / 255);

const srcW = 7, srcH = 18, boxLeft = -1, boxTop = -16;
const x0 = -boxLeft, y0 = -boxTop; // translate(1,16)

// ink: stem glyph-space x in [1,3), y in [-15,1] -> device x in [2,4), y in [1,17]
// fill coverage: 255 interior; AA 128 on the 1px fringe columns/rows
const fill = [], stroke = [];
for (let y = 0; y < srcH; y++) { fill.push(new Array(srcW).fill(0)); stroke.push(new Array(srcW).fill(0)); }
for (let y = 1; y <= 17; y++) for (let x = 2; x <= 3; x++) fill[y][x] = 255;
fill[1][2] = fill[1][3] = 128; fill[17][2] = fill[17][3] = 128; // AA caps
// stroke: lineWidth=4 centered on the outline edges (x=2 and x=4):
// left band device x in [0,4), right band x in [2,6) -> union [0,6), AA at 0 and 5(6)
for (let y = 0; y <= 17; y++) {
  stroke[y][0] = 128;                       // outer AA of left band
  for (let x = 1; x <= 4; x++) stroke[y][x] = 255;
  stroke[y][5] = 128;                       // outer AA of right band
}
stroke[0].fill(0); stroke[0][0]=128; stroke[0][5]=128;   // round cap top AA
for (let x=1;x<=4;x++) stroke[0][x]=128;

function composite(main, border) {
  const out = [];
  for (let y = 0; y < srcH; y++) {
    const row = [];
    for (let x = 0; x < srcW; x++) {
      const g = GAMMA_LUT[main[y][x]];
      const b = Math.floor(GAMMA_LUT[border[y][x]] * 1); // outlineColor #3f3f3f alpha=1
      const dMain = blendAlpha(g, g);                    // renderCount=2
      const dstW = Math.floor(b * (255 - dMain) / 255);
      const aL = dMain + dstW;
      if (aL <= 0) { row.push(null); continue; }
      const rL = Math.floor((255 * dMain + 63 * dstW) / aL);
      row.push([rL, rL, rL, aL]);
    }
    out.push(row);
  }
  return out;
}
function show(label, img) {
  console.log('== ' + label + '   (legend: . transparent  #3f3f3f-ish D  white W  gray/blend G)');
  for (let y = 0; y < srcH; y++) {
    let s = '';
    for (let x = 0; x < srcW; x++) {
      const p = img[y][x];
      if (!p) { s += '.'; continue; }
      const [r, , , a] = p;
      if (r > 235 && a > 235) s += 'W';
      else if (Math.abs(r - 63) < 12 && a > 235) s += 'D';
      else if (r < 120) s += 'd';
      else s += 'G';
    }
    console.log(String(y).padStart(2), s);
  }
}

// --- BUGGY pipeline: mid-pass clearRect(0,0,srcW,srcH) under translate(x0,y0)
// clears device [x0,x0+srcW) x [y0,y0+srcH) = [1,7) x [16,18)
const clearedBuggy = (x, y) => x >= x0 && x < x0 + srcW && y >= y0 && y < y0 + srcH;
const mainBuggy = fill.map((row, y) => row.map((v, x) =>
  clearedBuggy(x, y) ? v : Math.max(v, stroke[y][x])));
show('BUGGY clearRect(0,0,7,18) under translate(1,16)', composite(mainBuggy, stroke));

// --- FIXED pipeline: clearRect(boxLeft,boxTop,srcW,srcH) under translate -> device [0,7)x[0,18)
const mainFixed = fill; // whole read region cleared -> mainCov = pure fill
show('FIXED clearRect(-1,-16,7,18) under translate(1,16)', composite(mainFixed, stroke));

// numeric ring check for the fixed pipeline: columns 1 (ring interior) and 5 (ring outer AA)
console.log('fixed col1 row8 =', JSON.stringify(composite(mainFixed, stroke)[8][1]), '(expect [63,63,63,255] solid border)');
console.log('fixed col2 row8 =', JSON.stringify(composite(mainFixed, stroke)[8][2]), '(stem over border -> white)');
console.log('fixed col0 row8 =', JSON.stringify(composite(mainFixed, stroke)[8][0]), '(outer AA: 63 @ GAMMA[128]=72)');
console.log('fixed col5 row8 =', JSON.stringify(composite(mainFixed, stroke)[8][5]), '(outer AA right)');
