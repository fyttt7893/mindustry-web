/* W12-D5 pixel probe — human-check of VLM claims on PNG screenshots.
 * Subcommands:
 *   color <file> <x,y> [x,y ...]            — sample RGB (+hex) at points
 *   bbox  <file> <x0,y0,x1,y1> <hex> <tol>  — bbox+count of pixels near color in rect
 *   scanv <file> <x0,x1> [y0 y1]            — vertical ink profile (count non-dark px per row)
 *   scanh <file> <y0,y1> [x0 x1]            — horizontal ink profile
 *   stat  <file> <x0,y0,x1,y1>              — color stats of rect (dominant buckets, %dark)
 *   runs  <file> <x0,y0,x1,y1> <maxRun>     — horizontal bright-run length histogram in rect
 */
import { readFileSync } from 'fs';
import { inflateSync } from 'node:zlib';

function decodePng(file: string): { w: number; h: number; px: Uint8Array; bpp: number } {
  const buf = readFileSync(file);
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not png');
  let pos = 8, w = 0, h = 0, colorType = 0;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      if (data[8] !== 8 || (data[9] !== 6 && data[9] !== 2)) throw new Error(`unsupported png ${data[8]}/${data[9]}`);
      colorType = data[9];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = colorType === 6 ? 4 : 3;
  const stride = w * bpp;
  const px = new Uint8Array(h * stride);
  let rp = 0;
  const filterBuf = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[rp++];
    const row = raw.subarray(rp, rp + stride); rp += stride;
    const prev = y > 0 ? px.subarray((y - 1) * stride, y * stride) : filterBuf.subarray(0, 0);
    const out = px.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[x - bpp] : 0;
      const b = prev.length ? prev[x] : 0;
      const c = x >= bpp && prev.length ? prev[x - bpp] : 0;
      let v = row[x];
      switch (filter) {
        case 0: break;
        case 1: v = (v + a) & 0xff; break;
        case 2: v = (v + b) & 0xff; break;
        case 3: v = (v + ((a + b) >> 1)) & 0xff; break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          v = (v + pr) & 0xff; break;
        }
        default: throw new Error(`filter ${filter}`);
      }
      out[x] = v;
    }
  }
  return { w, h, px, bpp };
}

const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
const parseRect = (s: string) => s.split(',').map(Number) as [number, number, number, number];

const [cmd, file, ...args] = process.argv.slice(2);
const { w, h, px, bpp } = decodePng(file);
const at = (x: number, y: number) => {
  const i = (y * w + x) * bpp;
  return [px[i], px[i + 1], px[i + 2]] as [number, number, number];
};
console.log(`${file} ${w}x${h}`);

switch (cmd) {
  case 'color': {
    for (const p of args) {
      const [x, y] = p.split(',').map(Number);
      const [r, g, b] = at(x, y);
      console.log(`(${x},${y}) = ${hex(r, g, b)} rgb(${r},${g},${b})`);
    }
    break;
  }
  case 'bbox': {
    const rect = parseRect(args[0]);
    const [tr, tg, tb] = args[1].replace('#', '').match(/../g)!.map(v => parseInt(v, 16));
    const tol = Number(args[2] ?? 32);
    let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1, count = 0;
    for (let y = rect[1]; y <= rect[3]; y++) for (let x = rect[0]; x <= rect[2]; x++) {
      const [r, g, b] = at(x, y);
      if (Math.abs(r - tr) <= tol && Math.abs(g - tg) <= tol && Math.abs(b - tb) <= tol) {
        count++; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
    console.log(`color ${args[1]} tol=${tol} in [${rect}]: count=${count} bbox=(${minX},${minY})-(${maxX},${maxY}) size=${maxX - minX + 1}x${maxY - minY + 1}`);
    break;
  }
  case 'scanv': {
    const [x0, x1] = args[0].split(',').map(Number);
    const y0 = Number(args[1] ?? 0), y1 = Number(args[2] ?? h - 1);
    let run = -1;
    for (let y = y0; y <= y1; y++) {
      let count = 0;
      for (let x = x0; x <= x1; x++) { const [r, g, b] = at(x, y); if (r + g + b > 200) count++; }
      const active = count > 3;
      if (active && run < 0) run = y;
      if (!active && run >= 0) { console.log(`rows ${run}-${y - 1} h=${y - run}`); run = -1; }
    }
    if (run >= 0) console.log(`rows ${run}-${y1} h=${y1 - run + 1}`);
    break;
  }
  case 'scanh': {
    const [y0, y1] = args[0].split(',').map(Number);
    const x0 = Number(args[1] ?? 0), x1 = Number(args[2] ?? w - 1);
    let run = -1;
    for (let x = x0; x <= x1; x++) {
      let count = 0;
      for (let y = y0; y <= y1; y++) { const [r, g, b] = at(x, y); if (r + g + b > 200) count++; }
      const active = count > 2;
      if (active && run < 0) run = x;
      if (!active && run >= 0) { console.log(`cols ${run}-${x - 1} w=${x - run}`); run = -1; }
    }
    if (run >= 0) console.log(`cols ${run}-${x1} w=${x1 - run + 1}`);
    break;
  }
  case 'stat': {
    const [x0, y0, x1, y1] = parseRect(args[0]);
    const buckets = new Map<string, number>();
    let dark = 0, total = 0, sumR = 0, sumG = 0, sumB = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const [r, g, b] = at(x, y);
      total++; sumR += r; sumG += g; sumB += b;
      if (r + g + b < 90) dark++;
      const key = `${r >> 5},${g >> 5},${b >> 5}`;
      buckets.set(key, (buckets.get(key) ?? 0) + 1);
    }
    const top = [...buckets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
      .map(([k, c]) => `${k}(${Math.round(100 * c / total)}%)`).join(' ');
    console.log(`rect [${x0},${y0},${x1},${y1}] avg=${hex(Math.round(sumR / total), Math.round(sumG / total), Math.round(sumB / total))} dark%=${Math.round(100 * dark / total)} top-buckets(5bit): ${top}`);
    break;
  }
  case 'runs': {
    const [x0, y0, x1, y1] = parseRect(args[0]);
    const maxRun = Number(args[1] ?? 60);
    const hist = new Map<number, number>();
    let runsTotal = 0, runsSum = 0;
    for (let y = y0; y <= y1; y++) {
      let run = 0;
      for (let x = x0; x <= x1 + 1; x++) {
        const [r, g, b] = x <= x1 ? at(x, y) : [0, 0, 0];
        const bright = r + g + b > 380;
        if (bright) run++;
        else if (run > 0) {
          if (run <= maxRun) { hist.set(run, (hist.get(run) ?? 0) + 1); runsTotal++; runsSum += run; }
          run = 0;
        }
      }
    }
    const sorted = [...hist.entries()].sort((a, b) => a[0] - b[0]);
    console.log(`bright runs<=${maxRun}px in [${x0},${y0},${x1},${y1}]: n=${runsTotal} mean=${(runsSum / Math.max(1, runsTotal)).toFixed(1)} hist: ${sorted.map(([len, c]) => `${len}px:${c}`).join(' ')}`);
    break;
  }
  default: console.log('unknown cmd ' + cmd);
}
