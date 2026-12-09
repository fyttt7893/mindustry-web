const fs = require('fs'), zlib = require('zlib');
function decodePNG(file) {
  const b = fs.readFileSync(file);
  let pos = 8, wid, hei, bitdepth, coltype, idat = [];
  while (pos < b.length) {
    const len = b.readUInt32BE(pos), type = b.toString('ascii', pos + 4, pos + 8);
    const data = b.slice(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { wid = data.readUInt32BE(0); hei = data.readUInt32BE(4); bitdepth = data[8]; coltype = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    pos += 12 + len;
    if (type === 'IEND') break;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const ch = coltype === 6 ? 4 : coltype === 2 ? 3 : coltype === 3 ? 1 : coltype === 0 ? 1 : 2;
  const stride = wid * ch;
  const out = Buffer.alloc(wid * hei * ch);
  let p = 0;
  for (let y = 0; y < hei; y++) {
    const filter = raw[p++];
    const row = raw.slice(p, p + stride); p += stride;
    const prev = out.slice((y - 1) * stride, y * stride);
    const cur = out.slice(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? cur[x - ch] : 0, bb = y > 0 ? prev[x] : 0, c = (x >= ch && y > 0) ? prev[x - ch] : 0;
      let v = row[x];
      if (filter === 1) v += a; else if (filter === 2) v += bb; else if (filter === 3) v += (a + bb) >> 1; else if (filter === 4) {
        const pp = a + bb - c, pa = Math.abs(pp - a), pb = Math.abs(pp - bb), pc = Math.abs(pp - c);
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? bb : c);
      }
      cur[x] = v & 255;
    }
  }
  return { wid, hei, ch, data: out };
}
const d = decodePNG('agent-ctx/W9-D3-glyphpage-outline.png');
const px = (x, y) => { const o = (y * d.wid + x) * d.ch; return [d.data[o], d.data[o+1], d.data[o+2], d.data[o+3] ?? 255]; };
const A = (x, y) => px(x, y)[3];

// connected components (8-conn) over alpha>0
const seen = new Uint8Array(d.wid * d.hei);
const comps = [];
for (let y = 0; y < d.hei; y++) for (let x = 0; x < d.wid; x++) {
  if (!A(x,y) || seen[y*d.wid+x]) continue;
  const stack = [[x,y]]; seen[y*d.wid+x] = 1;
  let minx=x,maxx=x,miny=y,maxy=y,n=0, solidDark=0, white=0, gray=0, darkPart=0;
  while (stack.length) {
    const [cx,cy] = stack.pop(); n++;
    if(cx<minx)minx=cx; if(cx>maxx)maxx=cx; if(cy<miny)miny=cy; if(cy>maxy)maxy=cy;
    const [r,g,b,a] = px(cx,cy);
    if (r===63&&g===63&&b===63&&a===255) solidDark++;
    else if (r>240) white++;
    else if (Math.abs(r-63)<15&&Math.abs(g-63)<15&&Math.abs(b-63)<15) darkPart++;
    else gray++;
    for (let dy=-1;dy<=1;dy++) for (let dx=-1;dx<=1;dx++) {
      const nx=cx+dx, ny=cy+dy;
      if (nx<0||ny<0||nx>=d.wid||ny>=d.hei) continue;
      if (!A(nx,ny) || seen[ny*d.wid+nx]) continue;
      seen[ny*d.wid+nx]=1; stack.push([nx,ny]);
    }
  }
  comps.push({minx,miny,maxx,maxy,n,solidDark,white,gray,darkPart});
}
comps.sort((a,b)=> (a.miny-b.miny) || (a.minx-b.minx));
console.log('components:', comps.length);
console.log('idx  bbox(x,y,w,h)      px   solidDark darkPart gray  white');
comps.slice(0, 60).forEach((c,i)=>{
  console.log(String(i).padStart(3), `${c.minx},${c.miny} ${c.maxx-c.minx+1}x${c.maxy-c.miny+1}`.padEnd(16), String(c.n).padStart(5), String(c.solidDark).padStart(6), String(c.darkPart).padStart(6), String(c.gray).padStart(5), String(c.white).padStart(6));
});
