/* W13-R1: composite regions (centered, body last on top) to compare vs -preview. */
import { readFileSync } from 'fs';
import { inflateSync } from 'zlib';
const adata = new Uint8Array(readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls'));
const av = new DataView(adata.buffer, adata.byteOffset, adata.byteLength);
let pos = 6;
const rdStr = () => { const len = av.getUint16(pos); pos += 2; const s = Buffer.from(adata.buffer, adata.byteOffset + pos, len).toString('utf8'); pos += len; return s; };
const rdB = () => av.getUint8(pos++);
const rdS = () => { const v = av.getInt16(pos); pos += 2; return v; };
const rdI = () => { const v = av.getInt32(pos); pos += 4; return v; };
const regions: any[] = []; const pageNames: string[] = [];
while (pos < adata.length) { rdB(); const image = rdStr(); const w=rdS(), h=rdS(); rdB();rdB();rdB();rdB(); const count=rdI(); const pi=pageNames.length; pageNames.push(image);
  for (let j=0;j<count;j++){ const name=rdStr(); const left=rdS(),top=rdS(),rw=rdS(),rh=rdS(); if(rdB()){rdS();rdS();rdS();rdS();} if(rdB()){rdS();rdS();rdS();rdS();} if(rdB()){rdS();rdS();rdS();rdS();} regions.push({name,page:pi,left,top,w:rw,h:rh}); } }
function decodePng(path: string){ const buf=readFileSync(path); let p=8,w=0,h=0; const idats:Buffer[]=[];
  while(p<buf.length){ const len=buf.readUInt32BE(p); p+=4; const type=buf.toString('ascii',p,p+4); p+=4; const data=buf.subarray(p,p+len); p+=len+4;
    if(type==='IHDR'){w=data.readUInt32BE(0);h=data.readUInt32BE(4);} else if(type==='IDAT')idats.push(data); else if(type==='IEND')break; }
  const raw=inflateSync(Buffer.concat(idats)); const stride=w*4; const px=new Uint8Array(w*h*4); let rp=0;
  const paeth=(a:number,b:number,c:number)=>{const q=a+b-c,pa=Math.abs(q-a),pb=Math.abs(q-b),pc=Math.abs(q-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;};
  for(let y=0;y<h;y++){ const f=raw[rp++]; const row=raw.subarray(rp,rp+stride); rp+=stride; const orow=y*stride;
    for(let x=0;x<stride;x++){ const l=x>=4?px[orow+x-4]:0,u=y>0?px[orow-stride+x]:0,ul=y>0&&x>=4?px[orow-stride+x-4]:0; let v=row[x];
      if(f===1)v+=l; else if(f===2)v+=u; else if(f===3)v+=(l+u)>>1; else if(f===4)v+=paeth(l,u,ul); px[orow+x]=v&0xff; } }
  return {w,h,px}; }
const cache=new Map<number,any>();
const page=(i:number)=>{ if(!cache.has(i))cache.set(i,decodePng('/home/z/my-project/public/assets/sprites/'+pageNames[i])); return cache.get(i)!; };
const get=(n:string)=>regions.find(x=>x.name===n);
// args: name1 name2 ... (drawn in order, centered); body LAST
const names = process.argv.slice(2);
const parts = names.map(get);
if (parts.some(p=>!p)) { console.log('MISSING region'); process.exit(1); }
const W = Math.max(...parts.map(p=>p.w)), H = Math.max(...parts.map(p=>p.h));
const ox = Math.round(W/2), oy = Math.round(H/2);
const lum = new Float32Array(W*H); const alpha = new Uint8Array(W*H);
for (const r of parts) { const pg=page(r.page);
  for(let y=0;y<r.h;y++) for(let x=0;x<r.w;x++){ const i=((r.top+y)*pg.w+(r.left+x))*4; const a=pg.px[i+3];
    const cx = ox - Math.round(r.w/2) + x, cy = oy - Math.round(r.h/2) + y;
    if(cx<0||cy<0||cx>=W||cy>=H) continue;
    if(a>10){ const l=0.3*pg.px[i]+0.59*pg.px[i+1]+0.11*pg.px[i+2]; lum[cy*W+cx]=l; alpha[cy*W+cx]=1; } } }
console.log(`composite of [${names.join(' + ')}] into ${W}x${H} (lum map)`);
for(let y=0;y<H;y++){ let line='';
  for(let x=0;x<W;x++){ if(!alpha[y*W+x]){line+=' ';continue;} const l=lum[y*W+x];
    line += l<=64?'.':l<=110?'o':l<=160?'+':l<=210?'#':'@'; }
  console.log(line); }
