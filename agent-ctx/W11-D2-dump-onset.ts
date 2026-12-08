/**
 * W11-D2 dump: full vanilla The Onset msav analysis (REPORT ONLY, agent-ctx script).
 * Dumps: all meta tags, full rules JSON (objectives!), every building (name/pos/team),
 * and the FULL logic source of every world processor. → W11-D2-onset-code.txt
 * Byte format mirrors SaveVersion.readMap (save v11), adapted from W10-A4a-parse-onset.ts.
 */
import { inflateSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';

const path = process.argv[2] ?? '/home/z/my-project/public/assets/maps/erekir/onset.msav';
const data = inflateSync(readFileSync(path));
let pos = 0;
const u8 = () => data[pos++];
const i16 = () => { const v = data.readInt16BE(pos); pos += 2; return v; };
const u16 = () => { const v = data.readUInt16BE(pos); pos += 2; return v; };
const i32 = () => { const v = data.readInt32BE(pos); pos += 4; return v; };
const utf = () => { const len = u16(); const s = data.toString('utf8', pos, pos + len); pos += len; return s; };

const out: string[] = [];
const log = (...a: unknown[]) => out.push(a.map(String).join(' '));

const magic = data.toString('ascii', 0, 4); pos = 4;
if (magic !== 'MSAV') throw new Error('bad magic ' + magic);
const version = i32();
log(`# The Onset msav dump — save version ${version}, ${data.length} bytes (inflated)`);
log(`# source: ${path}`);
log('');

// --- meta region ---
const tags: Record<string, string> = {};
{
  const len = i32();
  const end = pos + len;
  const size = i16();
  for (let i = 0; i < size; i++) tags[utf()] = utf();
  pos = end;
}
log('## META TAGS');
for (const [k, v] of Object.entries(tags)) {
  if (k === 'rules') continue;
  log(`  ${k} = ${JSON.stringify(v.length > 500 ? v.slice(0, 500) + `…(${v.length})` : v)}`);
}
log('');
log('## RULES TAG (raw JSON, as shipped in map meta)');
log(tags.rules ?? '(none)');
log('');

if (version >= 12) { const len = i32(); pos += len; }

// --- content region ---
const blockNames: (string | null)[] = [null];
{
  const len = i32();
  const end = pos + len;
  const mapped = u8();
  for (let i = 0; i < mapped; i++) {
    const type = u8();
    const total = u16();
    const names: string[] = [];
    for (let j = 0; j < total; j++) names.push(utf());
    if (type === 1) names.forEach((n, j) => { blockNames[j] = n; });
  }
  pos = end;
}
if (version === 11) {
  const len = i32();
  const end = pos + len;
  const amount = u8();
  for (let i = 0; i < amount; i++) { const plen = i32(); pos += plen; }
  pos = end;
}

// team ids (mindustry.game.Team.java L33-41)
const TEAMS = ['derelict(0)', 'sharded(1)', 'crux(2)', 'malis(3)', 'green(4)', 'blue(5)'];
const teamName = (t: number) => TEAMS[t] ?? `team#${t}`;

interface Proc { name: string; x: number; y: number; team: number; code: string; links: string[]; }
const procs: Proc[] = [];
const buildings: { name: string; x: number; y: number; team: number }[] = [];
let otherCounts = new Map<string, number>();

// --- map region ---
{
  const len = i32();
  const end = pos + len;
  const width = u16();
  const height = u16();
  const n = width * height;
  log(`## MAP ${width}x${height} — every building (entity center tile) below:`);
  for (let i = 0; i < n; i++) { i16(); i16(); const c = u8(); i += c; }
  for (let i = 0; i < n; i++) {
    const bid = i16();
    const tileX = i % width;
    const tileY = Math.trunc(i / width);
    const name = blockNames[bid] ?? `?${bid}`;
    const packed = u8();
    const hadEntity = (packed & 1) !== 0;
    const hadDataNew = (packed & 4) !== 0;
    if (hadDataNew) { u8(); u8(); u8(); i32(); }
    let isCenter = true;
    if (hadEntity) isCenter = data[pos++] === 1;
    if (hadEntity && isCenter) {
      const clen = i32();
      const chunk = data.subarray(pos, pos + clen);
      pos += clen;
      // chunk = [rev][readBase: health f32][rot|0x80][team][bver][enabled][modules]…[body]
      const team = chunk[6];
      buildings.push({ name, x: tileX, y: tileY, team });
      if (name.includes('processor')) {
        try {
          const rev = chunk[0];
          let p = 1;
          const rf = () => { const v = chunk.readFloatBE(p); p += 4; return v; };
          const rb = () => chunk[p++];
          const ri = () => { const v = chunk.readInt32BE(p); p += 4; return v; };
          const health = rf(); const rot = rb(); rb(); // team consumed above
          let vb = 0;
          if ((rot & 0b10000000) !== 0) {
            vb = rb();
            if (vb >= 1) rb();
            if (vb >= 2) rb(); // modules
            if (vb <= 2) rb();
            if (vb >= 3) { rb(); rb(); }
            if (vb >= 4) p += 8;
          } else { rb(); }
          void health;
          let code = '(rev<1, legacy string config)';
          let links: string[] = [];
          if (rev >= 1) {
            const len2 = ri();
            const blob = chunk.subarray(p, p + len2);
            p += len2;
            const inner = inflateSync(blob);
            let q = 0;
            q++; // config version byte (1)
            const codeLen = inner.readInt32BE(q); q += 4;
            code = inner.toString('utf8', q, q + codeLen); q += codeLen;
            const linkCount = inner.readInt32BE(q); q += 4;
            for (let li = 0; li < linkCount; li++) {
              const l = inner.readUInt16BE(q); q += 2;
              const nm = inner.toString('utf8', q, q + l); q += l;
              const x = inner.readInt16BE(q); q += 2;
              const y = inner.readInt16BE(q); q += 2;
              links.push(`${nm}@(${x},${y})`);
            }
          }
          procs.push({ name, x: tileX, y: tileY, team, code, links });
        } catch (e) {
          procs.push({ name, x: tileX, y: tileY, team, code: `PARSE FAIL: ${(e as Error).message}`, links: [] });
        }
      }
    } else if (!hadEntity && !hadDataNew) {
      const c = u8();
      i += c;
      const nm = blockNames[bid] ?? `?${bid}`;
      if (nm && nm !== 'air') otherCounts.set(nm, (otherCounts.get(nm) ?? 0) + 1 + c);
    }
  }
  log('');
  log('## ALL BUILDINGS (entity centers), sorted by y then x:');
  for (const b of buildings.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
    log(`  ${b.name} @ (${b.x},${b.y}) team=${teamName(b.team)}`);
  }
  const byName = new Map<string, number>();
  for (const b of buildings) byName.set(b.name, (byName.get(b.name) ?? 0) + 1);
  log('');
  log('## building totals: ' + [...byName.entries()].map(([k, v]) => `${k}x${v}`).join(', '));
  const mapOres = [...otherCounts.entries()].filter(([k]) => !k.startsWith('block-')).slice(0, 0);
  void mapOres;
  log('(non-entity block tiles counted: ' + [...otherCounts.entries()].map(([k, v]) => `${k}~${v}`).join(', ') + ')');
}

log('');
log('## WORLD PROCESSOR LOGIC (full source, statement per line)');
for (const [i, p] of procs.entries()) {
  log('');
  log(`### processor #${i + 1}: ${p.name} @ tile (${p.x},${p.y}) team=${teamName(p.team)} links=[${p.links.join(', ')}]`);
  log('```');
  out.push(p.code.trimEnd());
  log('```');
}

writeFileSync('/home/z/my-project/agent-ctx/W11-D2-onset-code.txt', out.join('\n') + '\n');
console.log(`written ${out.length} lines; processors=${procs.length}, buildings=${buildings.length}`);
