// W12-A6b: minimal PNG decoder (8-bit RGB(A), non-interlaced) + planet-disc analysis
import { inflateSync } from 'node:zlib';
import * as fs from 'fs';

function decodePNG(file: string): { w: number; h: number; rgb: Uint8Array } {
  const buf = fs.readFileSync(file);
  let pos = 8;
  let w = 0, h = 0, bitDepth = 0, colorType = 0;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      bitDepth = data[8]!; colorType = data[9]!;
    } else if (type === 'IDAT') idat.push(data);
    pos += 12 + len;
    if (type === 'IEND') break;
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) throw new Error(`unsupported PNG: depth=${bitDepth} color=${colorType}`);
  const channels = colorType === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * channels;
  const rgb = new Uint8Array(w * h * 3);
  let prev = new Uint8Array(stride);
  let cur = new Uint8Array(stride);
  let p = 0;
  for (let y = 0; y < h; y++) {
    const filter = raw[p++]!;
    for (let i = 0; i < stride; i++) cur[i] = raw[p++]!;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? cur[i - channels]! : 0;
      const b = prev[i]!;
      const c = i >= channels ? prev[i - channels]! : 0;
      let v = cur[i]!;
      switch (filter) {
        case 0: break;
        case 1: v = (v + a) & 0xff; break;
        case 2: v = (v + b) & 0xff; break;
        case 3: v = (v + ((a + b) >> 1)) & 0xff; break;
        case 4: {
          const pp = a + b - c;
          const pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
          const pr = (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
          v = (v + pr) & 0xff; break;
        }
      }
      cur[i] = v;
    }
    for (let x = 0; x < w; x++) {
      rgb[(y * w + x) * 3] = cur[x * channels]!;
      rgb[(y * w + x) * 3 + 1] = cur[x * channels + 1]!;
      rgb[(y * w + x) * 3 + 2] = cur[x * channels + 2]!;
    }
    const t = prev; prev = cur; cur = t;
  }
  return { w, h, rgb };
}

function analyze(file: string) {
  const { w, h, rgb } = decodePNG(file);
  const cx = w / 2, cy = h / 2;
  console.log(`\n== ${file} (${w}x${h}) ==`);
  // brightness along the horizontal center line
  const rowY = Math.floor(cy);
  let line = '';
  for (let x = 0; x < w; x += Math.floor(w / 64)) {
    const i = (rowY * w + x) * 3;
    const l = (rgb[i]! + rgb[i + 1]! + rgb[i + 2]!) / 3;
    line += l > 200 ? '#' : l > 100 ? '+' : l > 40 ? '.' : ' ';
  }
  console.log('center row brightness (>200 #, >100 +, >40 ., else space):');
  console.log('  ' + line);
  // disc detection: variance in concentric rings around center
  for (const r of [30, 60, 100, 150, 200]) {
    let sum = 0, sum2 = 0, n = 0, dark = 0;
    for (let a = 0; a < 360; a += 3) {
      const x = Math.round(cx + r * Math.cos(a * Math.PI / 180));
      const y = Math.round(cy + r * Math.sin(a * Math.PI / 180));
      if (x < 0 || x >= w || y < 0 || y >= h) continue;
      const i = (y * w + x) * 3;
      const l = (rgb[i]! + rgb[i + 1]! + rgb[i + 2]!) / 3;
      sum += l; sum2 += l * l; n++;
      if (l < 12) dark++;
    }
    const mean = sum / n, varr = sum2 / n - mean * mean;
    console.log(`  ring r=${String(r).padStart(3)}: mean=${mean.toFixed(1)} std=${Math.sqrt(Math.max(0, varr)).toFixed(1)} dark(<12)=${(100 * dark / n).toFixed(0)}%`);
  }
  // count bright pixels (stars) inside vs outside central 240px-radius area
  let starsIn = 0, starsOut = 0, inN = 0, outN = 0;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const i = (y * w + x) * 3;
    const l = (rgb[i]! + rgb[i + 1]! + rgb[i + 2]!) / 3;
    const d = Math.hypot(x - cx, y - cy);
    if (d < 240) { inN++; if (l > 60) starsIn++; } else { outN++; if (l > 60) starsOut++; }
  }
  console.log(`  bright(>60) inside r240: ${(100 * starsIn / inN).toFixed(2)}% of ${inN} — outside: ${(100 * starsOut / outN).toFixed(2)}% of ${outN}`);
}

analyze('/home/z/my-project/agent-ctx/W12-D1-06-planet-serpulo-initial.png');
analyze('/home/z/my-project/agent-ctx/W12-D1-07-planet-serpulo-zoomin.png');
analyze('/home/z/my-project/agent-ctx/W12-D1-07b-planet-serpulo-dragged.png');
analyze('/home/z/my-project/agent-ctx/W12-D1-08-planet-serpulo-zoom-extreme.png');
analyze('/home/z/my-project/agent-ctx/W12-D1-09-planet-erekir.png');
