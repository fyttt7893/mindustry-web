/* W13-R1: sample rim + interior RGBA of regions to detect baked icon outlines. */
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
for (const want of process.argv.slice(2)) {
  const r = regions.find(x=>x.name===want); if(!r){ console.log('MISSING '+want); continue; }
  const pg=page(r.page);
  console.log(`\n=== ${r.name} (${r.w}x${r.h})`);
  // print middle row + a top-edge row of rgba hex
  const mid = Math.floor(r.h/2);
  for (const [y,label] of [[1,'row1'],[2,'row2'],[mid,'mid'],[r.h-2,'h-2']] as [number,string][]) {
    let line = `${label}: `;
    for(let x=0;x<r.w;x++){ const i=((r.top+y)*pg.w+(r.left+x))*4; const a=pg.px[i+3];
      line += a<10 ? '..........' : `${pg.px[i].toString(16).padStart(2,'0')}${pg.px[i+1].toString(16).padStart(2,'0')}${pg.px[i+2].toString(16).padStart(2,'0')}${pg.px[i+3].toString(16).padStart(2,'0')} `;
    }
    console.log(line);
  }
}
