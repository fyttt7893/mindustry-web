/**
 * W12-D2: ground-truth parser for Mindustry msav maps (standalone, node:zlib).
 * Adapted from agent-ctx/W10-A4a-parse-onset.ts; mirrors SaveVersion.readMap /
 * BuildingComp.readBase (Java v159.7) byte layout exactly:
 *   SaveVersion.java L291-391 (map region), BuildingComp.java L220-272 (readBase),
 *   ItemModule.java L308-323, PowerModule.java L28-36, LiquidModule.java L170-185,
 *   CoreBlock.java L877-882 (CoreBuild.read), SaveVersion.java L608-635 (content),
 *   SaveVersion.java L544-573 (data patches), SaveVersion.java L393-412 (team blocks).
 * The "rules"/"waves" meta tags use arc JsonWriter output (unquoted keys/barewords),
 * so they need the lenient parser included below.
 * Run: bun agent-ctx/W12-D2-parse.ts <path.msav> [--summary]
 */
import { inflateSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const summaryOnly = args.includes('--summary');
const outTag = args.find((a) => a.startsWith('--out='))?.slice(6);
const path = args.find((a) => !a.startsWith('--')) ?? '/home/z/my-project/public/assets/maps/serpulo/groundZero.msav';

const data = inflateSync(readFileSync(path));
let pos = 0;
const u8 = () => data[pos++];
const i16 = () => { const v = data.readInt16BE(pos); pos += 2; return v; };
const u16 = () => { const v = data.readUInt16BE(pos); pos += 2; return v; };
const i32 = () => { const v = data.readInt32BE(pos); pos += 4; return v; };
const f32 = () => { const v = data.readFloatBE(pos); pos += 4; return v; };
const utf = () => { const len = u16(); const s = data.toString('utf8', pos, pos + len); pos += len; return s; };
const bytesAt = (p: number, n: number) => Array.from(data.subarray(p, Math.min(p + n, data.length)));

/** Lenient JSON for arc JsonWriter output (unquoted keys, bareword values). */
function lenientJson(src: string): any {
  let i = 0;
  const isEnd = (c?: string) => c === undefined || c === ',' || c === '}' || c === ']' || c === ':' || /\s/.test(c!);
  function str(): string {
    const q = src[i]; i++;
    let out = '';
    while (src[i] !== q) {
      if (src[i] === '\\') { i++; const e = src[i]; out += e === 'n' ? '\n' : e === 't' ? '\t' : e; i++; }
      else out += src[i++] ?? '';
    }
    i++;
    return out;
  }
  function value(): any {
    while (i < src.length && /\s/.test(src[i])) i++;
    const c = src[i];
    if (c === '{') {
      i++;
      const o: Record<string, any> = {};
      while (i < src.length && /\s/.test(src[i])) i++;
      if (src[i] === '}') { i++; return o; }
      for (;;) {
        while (i < src.length && /\s/.test(src[i])) i++;
        let k: string;
        if (src[i] === '"' || src[i] === "'") k = str();
        else { const s = i; while (i < src.length && !isEnd(src[i])) i++; k = src.slice(s, i); }
        while (i < src.length && /\s/.test(src[i])) i++;
        if (src[i] === ':') i++;
        o[k] = value();
        while (i < src.length && /\s/.test(src[i])) i++;
        if (src[i] === ',') { i++; continue; }
        if (src[i] === '}') { i++; return o; }
        throw new Error(`lenientJson obj @${i}: …${src.slice(i, i + 30)}`);
      }
    }
    if (c === '[') {
      i++;
      const a: any[] = [];
      while (i < src.length && /\s/.test(src[i])) i++;
      if (src[i] === ']') { i++; return a; }
      for (;;) {
        a.push(value());
        while (i < src.length && /\s/.test(src[i])) i++;
        if (src[i] === ',') { i++; continue; }
        if (src[i] === ']') { i++; return a; }
        throw new Error(`lenientJson arr @${i}: …${src.slice(i, i + 30)}`);
      }
    }
    if (c === '"' || c === "'") return str();
    const s = i;
    while (i < src.length && !isEnd(src[i])) i++;
    const t = src.slice(s, i);
    if (t === 'true') return true;
    if (t === 'false') return false;
    if (t === 'null') return null;
    if (t === 'NaN') return NaN;
    if (t === 'Infinity') return Infinity;
    if (t !== '' && !Number.isNaN(Number(t))) return Number(t);
    return t;
  }
  const v = value();
  if (i < src.length) console.log(`  (lenientJson: ${src.length - i} trailing chars ignored)`);
  return v;
}

console.log(`### FILE ${path}`);
console.log(`inflated ${data.length} bytes`);
const magic = data.toString('ascii', 0, 4); pos = 4;
if (magic !== 'MSAV') throw new Error('bad magic ' + magic);
const version = i32();
console.log(`save version: ${version}`);

// ---------------- meta ----------------
let rulesJson = '', wavesTag = '';
const tags: Record<string, string> = {};
{
  const regionStart = pos - 8;
  const len = i32();
  const end = pos + len;
  const size = i16();
  for (let i = 0; i < size; i++) tags[utf()] = utf();
  console.log(`\n### META region @0x${regionStart.toString(16)} len=${len} (${size} tags)`);
  for (const [k, v] of Object.entries(tags)) {
    const oneLine = v.replace(/\s+/g, ' ');
    console.log(`  tag ${k} = ${oneLine.length > 160 ? oneLine.slice(0, 160) + `…(${v.length} ch)` : oneLine}`);
    if (k === 'rules') rulesJson = v;
    if (k === 'waves') wavesTag = v;
  }
  pos = end;
}

// ---------------- rules JSON summary ----------------
if (rulesJson) {
  if (outTag) writeFileSync(outTag, rulesJson);
  console.log('\n### RULES (lenient-parsed from tag "rules")');
  try {
    const r = lenientJson(rulesJson);
    const fields: [string, unknown][] = [
      ['name', r.name], ['planet', r.planet], ['sector', r.sector], ['modeName', r.modeName],
      ['waves', r.waves], ['waveTimer', r.waveTimer], ['waveSending', r.waveSending],
      ['waveSpacing(ticks)', r.waveSpacing], ['waveSpacing(sec)', r.waveSpacing != null ? (r.waveSpacing / 60).toFixed(1) : undefined],
      ['initialWaveSpacing', r.initialWaveSpacing], ['winWave', r.winWave],
      ['waveTeam', r.waveTeam], ['attackMode', r.attackMode], ['fog', r.fog], ['lighting', r.lighting],
      ['staticFog', r.staticFog], ['coreCapture', r.coreCapture], ['unitCap', r.unitCap],
      ['dropZoneRadius', r.dropZoneRadius], ['buildAreaScale', r.buildAreaScale],
      ['placeRangeCheck', r.placeRangeCheck], ['limitMapArea', r.limitMapArea],
      ['env', r.env], ['attributes', JSON.stringify(r.attributes)],
      ['showSpawns', r.showSpawns], ['enemyLights', r.enemyLights], ['lightColor', r.lightColor],
      ['campaignRuleDefaults?', JSON.stringify(r.teams?.[1])?.slice(0, 80)],
    ];
    for (const [k, v] of fields) if (v !== undefined) console.log(`  ${k}: ${String(v)}`);
    console.log(`  loadout: ${JSON.stringify(r.loadout)}`);
    console.log(`  weather: ${JSON.stringify(r.weather)}`);
    const spawns = r.spawns ?? [];
    console.log(`  rules.spawns: ${spawns.length} groups`);
    for (const s of spawns) console.log(`    ${JSON.stringify(s)}`);
    if (spawns.length) {
      console.log('  first-5-wave unit counts (SpawnGroup.getSpawned, Java SpawnGroup.java L67-73):');
      for (let w = 1; w <= 5; w++) {
        const parts = spawns.map((s: any) => {
          const begin = s.begin ?? 0, end = s.end ?? 2147483647, spacing = s.spacing ?? 1;
          const max = s.max ?? 40, amount = s.amount ?? 1, scaling = s.scaling ?? 2147483647;
          if (spacing === 0 || w < begin || w > end || (w - begin) % spacing !== 0) return null;
          const n = Math.min(amount + Math.trunc(((w - begin) / spacing) / scaling), max);
          return n > 0 ? `${n}x ${s.type}` : null;
        }).filter(Boolean);
        console.log(`    wave ${w}: ${parts.join(', ') || '(none)'}`);
      }
    }
    console.log('  rules top-level keys:', Object.keys(r).join(','));
  } catch (e) {
    console.log('  RULES PARSE FAILED:', (e as Error).message);
  }
}

// waves tag (editor copy of the wave list)
if (wavesTag) {
  console.log('\n### WAVES TAG (lenient-parsed — editor wave list)');
  try {
    const w = lenientJson(wavesTag);
    console.log(`  ${w.length} groups:`);
    w.forEach((s: any) => console.log(`    ${JSON.stringify(s)}`));
  } catch (e) {
    console.log('  WAVES PARSE FAILED:', (e as Error).message);
  }
}

// viewpos / start camera
if (tags.viewpos) {
  const m = tags.viewpos.match(/\((-?[\d.eE+]+),(-?[\d.eE+]+)\)/);
  if (m) console.log(`\n### START CAMERA (tag viewpos): world (${m[1]}, ${m[2]}) = tile (${(Number(m[1]) / 8).toFixed(1)}, ${(Number(m[2]) / 8).toFixed(1)}) [tilesize 8]`);
}

// ---------------- patches (v>=12) ----------------
if (version >= 12) {
  const regionStart = pos - 4;
  const len = i32();
  const end = pos + len;
  const fmt = i32();
  const total = i32();
  console.log(`\n### PATCHES region @0x${regionStart.toString(16)} len=${len} fmt=${fmt} assets=${total}`);
  for (let i = 0; i < total; i++) {
    const typeId = u8();
    const p = utf();
    const embedded = u8() !== 0;
    if (embedded) {
      const dlen = i32();
      console.log(`  asset[${i}] type=${typeId} path=${p} EMBEDDED dataLen=${dlen}`);
      pos += dlen;
    } else {
      const hash = data.subarray(pos, pos + 32).toString('hex'); pos += 32;
      console.log(`  asset[${i}] type=${typeId} path=${p} external hash=${hash.slice(0, 16)}…`);
    }
  }
  console.log(`  consumed=${pos}/${end}`);
  pos = end;
}

// ---------------- content ----------------
const contentTypeNames = ['item', 'block', 'mech_UNUSED', 'bullet', 'liquid', 'status', 'unit', 'weather', 'effect_UNUSED', 'sector', 'loadout_UNUSED', 'typeid_UNUSED', 'error', 'planet', 'ammo_UNUSED', 'team', 'unitCommand', 'unitStance'];
const blockNames: (string | null)[] = [];
{
  const regionStart = pos - 4;
  const len = i32();
  const end = pos + len;
  const mapped = u8();
  console.log(`\n### CONTENT region @0x${regionStart.toString(16)} len=${len} mappedTypes=${mapped}`);
  for (let i = 0; i < mapped; i++) {
    const type = u8();
    const total = u16();
    const names: string[] = [];
    for (let j = 0; j < total; j++) names.push(utf());
    const tname = contentTypeNames[type] ?? `?${type}`;
    console.log(`  type ${type} (${tname}): ${total} names; first5=${JSON.stringify(names.slice(0, 5))} last3=${JSON.stringify(names.slice(-3))}`);
    if (type === 1) names.forEach((n, j) => { blockNames[j] = n; });
  }
  pos = end;
}

// ---------------- patches v11 (Save11.java: AFTER content, BEFORE map) ----------------
if (version === 11) {
  const regionStart = pos - 4;
  const len = i32();
  const end = pos + len;
  const amount = u8();
  console.log(`\n### PATCHES(v11) region @0x${regionStart.toString(16)} len=${len} entries=${amount} (simplified string patches)`);
  for (let i = 0; i < amount; i++) {
    const plen = i32();
    console.log(`  patch[${i}] len=${plen}`);
    pos += plen;
  }
  console.log(`  consumed=${pos}/${end}`);
  pos = end;
}

// ---------------- map region ----------------
interface Building { name: string; x: number; y: number; team: number; rot: number; health: number; info: string; raw: string; rev: number; }
const buildings: Building[] = [];
const processorCode: { x: number; y: number; code: string; links: string[] }[] = [];
let W = 0, H = 0;
let floors = new Int16Array(0), ores = new Int16Array(0), blocks = new Int16Array(0);
{
  const regionStart = pos - 4;
  const len = i32();
  const end = pos + len;
  W = u16(); H = u16();
  const n = W * H;
  console.log(`\n### MAP region @0x${regionStart.toString(16)} len=${len} — ${W}x${H} = ${n} tiles`);
  floors = new Int16Array(n); ores = new Int16Array(n); blocks = new Int16Array(n);
  const floorCount = new Map<number, number>();
  const oreCount = new Map<number, number>();
  // floor pass (Java SaveVersion.java L303-318; air floor → stone per L308)
  const stoneIdx = blockNames.indexOf('stone');
  for (let i = 0; i < n; i++) {
    let floorid = i16();
    const oreid = i16();
    const consecutives = u8();
    const fname = blockNames[floorid];
    if (fname == null || fname === 'air') floorid = stoneIdx >= 0 ? stoneIdx : floorid;
    for (let j = i; j <= i + consecutives && j < n; j++) { floors[j] = floorid; ores[j] = oreid; }
    floorCount.set(floorid, (floorCount.get(floorid) ?? 0) + 1 + consecutives);
    oreCount.set(oreid, (oreCount.get(oreid) ?? 0) + 1 + consecutives);
    i += consecutives;
  }
  const pct = (c: number) => (100 * c / n).toFixed(2) + '%';
  console.log('  floor composition:');
  [...floorCount.entries()].sort((a, b) => b[1] - a[1]).forEach(([id, c]) =>
    console.log(`    ${String(blockNames[id] ?? `?${id}`).padEnd(24)} ${String(c).padStart(6)}  ${pct(c)}`));
  console.log('  overlay/ore composition:');
  [...oreCount.entries()].sort((a, b) => b[1] - a[1]).forEach(([id, c]) => {
    if (c > 0) console.log(`    ${String(blockNames[id] ?? `?${id}`).padEnd(24)} ${String(c).padStart(6)}  ${pct(c)}`);
  });

  // block pass (Java SaveVersion.java L321-387)
  const blockCount = new Map<number, number>();
  const dataTiles: { x: number; y: number; tileData: number; floorData: number; overlayData: number; extra: number; block: string }[] = [];
  let rleRuns = 0, dataTileCount = 0, entityNonCenter = 0;
  for (let i = 0; i < n; i++) {
    const bid = i16();
    const x = i % W, y = Math.trunc(i / W);
    const name = blockNames[bid] ?? `?${bid}`;
    const packed = u8();
    const hadEntity = (packed & 1) !== 0;
    const hadData = (packed & 4) !== 0;
    let tileData = 0, floorData = 0, overlayData = 0, extra = 0;
    if (hadData) { tileData = data.readInt8(pos); floorData = data.readInt8(pos + 1); overlayData = data.readInt8(pos + 2); pos += 3; extra = i32(); }
    let isCenter = true;
    if (hadEntity) { isCenter = u8() === 1; }
    const countOne = (id: number, k = 1) => blockCount.set(id, (blockCount.get(id) ?? 0) + k);
    if (isCenter) { blocks[i] = bid; countOne(bid); }
    if (hadData) {
      dataTileCount++;
      if (dataTiles.length < 40) dataTiles.push({ x, y, tileData, floorData, overlayData, extra, block: name });
    }
    if (hadEntity) {
      if (isCenter) {
        const clen = version >= 10 ? i32() : u16();
        const cstart = pos;
        pos += clen;
        // building chunk: byte 0 = revision (readChunkReads), then readAll → readBase + block read
        try {
          let p = cstart + 1;
          const rev = data[cstart];
          const cf = () => { const v = data.readFloatBE(p); p += 4; return v; };
          const cb = () => data[p++];
          const cub = () => data[p++];
          const cs = () => { const v = data.readInt16BE(p); p += 2; return v; };
          const ci = () => { const v = data.readInt32BE(p); p += 4; return v; };
          const health = cf();
          const rotByte = cb();
          const team = cb();
          const rot = rotByte & 0x7f;
          const isNew = (rotByte & 0x80) !== 0;
          let bver = 0, modules = 0, enabled = true;
          if (isNew) {
            bver = cb();
            if (bver >= 1) enabled = cb() === 1;
            if (bver >= 2) modules = cub();
          } else {
            // legacy: modules = block's own bitmask (BuildingComp.moduleBitmask L274);
            // core family → items + old consume = 9
            modules = name.startsWith('core') ? 9 : 0;
          }
          const info: string[] = [`bver=${bver}`, `modules=0b${modules.toString(2).padStart(6, '0')}`, `enabled=${enabled}`];
          if (modules & 1) { // items (ItemModule.java L308-323)
            const cnt = isNew ? cs() : cub();
            const items: string[] = [];
            for (let k = 0; k < cnt; k++) {
              const iid = isNew ? cs() : cub();
              const amt = ci();
              items.push(`${amt}x item#${iid}`);
            }
            info.push(`items=[${items.join(', ')}]`);
          }
          if (modules & 2) { // power (PowerModule.java L28-36)
            const cnt = cs();
            for (let k = 0; k < cnt; k++) ci();
            info.push(`power(links=${cnt},status=${cf().toFixed(3)})`);
          }
          if (modules & 4) { // liquids (LiquidModule.java L170-185)
            const cnt = isNew ? cs() : cub();
            const liq: string[] = [];
            for (let k = 0; k < cnt; k++) { const lid = isNew ? cs() : cub(); const amt = cf(); liq.push(`${amt.toFixed(1)}x liquid#${lid}`); }
            info.push(`liquids=[${liq.join(', ')}]`);
          }
          if (modules & 16) { info.push(`timeScale=${cf()},dur=${cf()}`); }
          if (modules & 32) { info.push(`lastDisabler=${ci()}`); }
          if (bver <= 2) cb(); // legacy consume bool (BuildingComp L260)
          if (bver >= 3) { info.push(`eff=${(cub() / 255).toFixed(2)}`); cub(); }
          if (bver === 4) p += 8;
          // block-specific read: CoreBuild (CoreBlock.java L877-882): rev>=1 → Vec2 nullable
          if (name.startsWith('core-') && rev >= 1) {
            const cx = cf(), cy = cf();
            info.push(`commandPos=${Number.isNaN(cx) || Number.isNaN(cy) ? 'null' : `(${cx},${cy})`}`);
          }
          // LogicBuild (LogicBlock.LogicBuild.read): rev>=1 → int32 len + zlib(version, code, links)
          if (name.includes('processor') && rev >= 1) {
            const blen = ci();
            const blob = inflateSync(data.subarray(p, p + blen));
            p += blen;
            let q = 0;
            const iver = blob[q++];
            const codeLen = blob.readInt32BE(q); q += 4;
            const code = blob.toString('utf8', q, q + codeLen); q += codeLen;
            const linkCount = blob.readInt32BE(q); q += 4;
            const links: string[] = [];
            for (let li = 0; li < linkCount; li++) {
              const l = blob.readUInt16BE(q); q += 2;
              const nm = blob.toString('utf8', q, q + l); q += l;
              const lx = blob.readInt16BE(q); q += 2;
              const ly = blob.readInt16BE(q); q += 2;
              links.push(`${nm}@(${lx},${ly})`);
            }
            processorCode.push({ x, y, code, links });
            info.push(`logic(codeLen=${codeLen}, links=[${links.join(', ')}])`);
          }
          buildings.push({
            name, x, y, team, rot, health: Math.round(health),
            info: info.join(' '), rev,
            raw: p < cstart + clen ? ` TAIL=${JSON.stringify(bytesAt(p, 16))}` : '',
          });
        } catch (e) {
          buildings.push({ name, x, y, team: -1, rot: -1, health: -1, info: `PARSE FAIL ${(e as Error).message}`, raw: JSON.stringify(bytesAt(cstart, 24)), rev: -1 });
        }
      } else entityNonCenter++;
    } else if (!hadData) {
      const consecutives = u8();
      for (let j = i + 1; j <= i + consecutives && j < n; j++) { blocks[j] = bid; }
      blockCount.set(bid, (blockCount.get(bid) ?? 0) + consecutives);
      rleRuns++;
      i += consecutives;
    }
  }
  console.log('  block/wall composition:');
  [...blockCount.entries()].sort((a, b) => b[1] - a[1]).forEach(([id, c]) =>
    console.log(`    ${String(blockNames[id] ?? `?${id}`).padEnd(24)} ${String(c).padStart(6)}  ${pct(c)}`));
  console.log(`  RLE runs (air+wall sequences): ${rleRuns}; tiles with per-tile data: ${dataTileCount}; non-center entity tiles: ${entityNonCenter}`);
  if (dataTiles.length) {
    console.log('  sample data tiles (x,y data floorData overlayData extraData block):');
    dataTiles.slice(0, 12).forEach((d) => console.log(`    (${d.x},${d.y}) d=${d.tileData} fd=${d.floorData} od=${d.overlayData} extra=${d.extra} blk=${d.block}`));
  }
  console.log(`  map region consumed=${pos} of ${end} (${pos === end ? 'EXACT' : pos < end ? `UNDERREAD by ${end - pos}` : `OVERREAD by ${pos - end}`})`);
  pos = end;
}

// ---------------- buildings ----------------
console.log(`\n### BUILDINGS (${buildings.length})`);
if (processorCode.length) {
  console.log(`### PROCESSOR LOGIC (${processorCode.length} processors):`);
  for (const pc of processorCode) {
    console.log(`  --- world-processor @ (${pc.x},${pc.y}) links=[${pc.links.join(', ')}] ---`);
    console.log(pc.code.split('\n').map((l) => '    ' + l).join('\n'));
  }
}
const teamNames = ['derelict(0)', 'sharded(1)', 'crux(2)', 'malis(3)', 'green(4)', 'blue(5)', 'neoplastic(6)'];
for (const b of buildings) {
  console.log(`  ${b.name} @ (${b.x},${b.y}) team=${teamNames[b.team] ?? b.team} rot=${b.rot} health=${b.health} rev=${b.rev} ${b.info}${b.raw}`);
}

// ---------------- entities ----------------
{
  const regionStart = pos - 4;
  const len = i32();
  const end = pos + len;
  console.log(`\n### ENTITIES region @0x${regionStart.toString(16)} len=${len}`);
  const custom = u16();
  console.log(`  custom id map: ${custom} entries`);
  for (let i = 0; i < custom; i++) { const id = u16(); const nm = utf(); console.log(`    id=${id} → ${nm}`); }
  const teamc = i32();
  for (let i = 0; i < teamc; i++) {
    const team = i32();
    const plans = i32();
    console.log(`  team ${teamNames[team] ?? team}: ${plans} build plans`);
    for (let j = 0; j < plans; j++) {
      const x = i16(), y = i16(), rot = i16(), bid = i16();
      const tag = u8();
      let cfg = '';
      if (tag === 0) cfg = 'null';
      else if (tag === 1) cfg = `int ${i32()}`;
      else if (tag === 3) cfg = `float ${f32()}`;
      else if (tag === 4) { const ex = u8(); cfg = ex ? `str "${utf()}"` : 'null-str'; }
      else if (tag === 5) { const t = u8(); cfg = `content ${contentTypeNames[t]}#${i16()}`; }
      else if (tag === 7) cfg = `point (${i32()},${i32()})`;
      else if (tag === 10) cfg = `bool ${u8()}`;
      else throw new Error(`unhandled TypeIO tag ${tag} in plan`);
      console.log(`    plan (${x},${y}) rot=${rot} block=${blockNames[bid]} cfg=${cfg}`);
    }
  }
  const entCount = i32();
  console.log(`  world entities: ${entCount}`);
  for (let j = 0; j < entCount; j++) {
    const clen = i32();
    const typeid = u8();
    console.log(`    entity[${j}] chunkLen=${clen} typeId=${typeid} firstBytes=${JSON.stringify(bytesAt(pos, Math.min(12, clen - 1)))}`);
    pos += clen - 1;
  }
  console.log(`  entities consumed=${pos}/${end}`);
  pos = end;
}

// ---------------- markers ----------------
if (version >= 8) {
  const regionStart = pos - 4;
  const len = i32();
  const end = pos + len;
  console.log(`\n### MARKERS region @0x${regionStart.toString(16)} len=${len} firstBytes=${JSON.stringify(bytesAt(pos, 16))}`);
  pos = end;
}

// ---------------- custom ----------------
{
  const regionStart = pos - 4;
  const len = i32();
  const end = pos + len;
  console.log(`\n### CUSTOM region @0x${regionStart.toString(16)} len=${len}`);
  const count = i32();
  console.log(`  custom chunks: ${count}`);
  for (let i = 0; i < count; i++) { const nm = utf(); const clen = i32(); console.log(`    ${nm} len=${clen}`); pos += clen; }
  console.log(`  trailing after custom: ${data.length - end} bytes (expect 0)`);
  pos = end;
}

if (summaryOnly) { console.log('\n(summary mode — spatial analysis skipped)'); process.exit(0); }

// ================= spatial analysis =================
const nameOf = (id: number) => blockNames[id] ?? `?${id}`;
const letterFor = (name: string): string => {
  const map: Record<string, string> = {
    'sand-floor': 's', 'darksand': 'd', 'stone': 't', 'shale': 'h', 'gravel': 'g',
    'crater-stone': 'c', 'dirt': 'D', 'mud': 'm', 'snow': 'n', 'ice': 'i', 'basalt': 'B',
    'hotrock': '!', 'magmarock': '^', 'metal-floor': 'M', 'metal-floor-damaged': 'm',
    'deep-water': 'W', 'shallow-water': 'w', 'tainted-water': 'T', 'sand-water': 'a', 'darksand-water': 'A',
    'dune-wall': 'N', 'space': ' ', 'stone-wall': '#', 'sand-wall': 'S', 'shale-wall': 'H',
    'boulder': 'o', 'sand-boulder': 'b', 'shale-boulder': 'q', 'snow-boulder': 'p', 'ice-boulder': 'j',
    'snow-wall': 'P', 'copper-ore': 'C', 'lead-ore': 'L', 'coal-ore': 'K', 'titanium-ore': 'I',
    'thorium-ore': 'O', 'scrap-ore': 'X', 'air': '.', 'spawn': '@',
  };
  return map[name] ?? (name[0] ?? '?');
};

console.log(`\n### TOP-LEFT 40x40 GRID (letter = overlay ore if present, else floor; '#' = non-air block; '@' = spawn overlay)`);
{
  const lines: string[] = [];
  for (let y = 0; y < Math.min(40, H); y++) {
    let row = '';
    for (let x = 0; x < Math.min(40, W); x++) {
      const i = y * W + x;
      const bname = nameOf(blocks[i]);
      const oname = nameOf(ores[i]);
      if (bname !== 'air') row += bname === 'core-shard' ? 'Ω' : '#';
      else if (oname !== 'air') row += letterFor(oname);
      else row += letterFor(nameOf(floors[i]));
    }
    lines.push(row);
  }
  console.log(lines.join('\n'));
  console.log('legend: n=snow i=ice B=basalt !=hotrock ^=magmarock M=metal-floor m=metal-floor-damaged W=deep-water A=darksand-water .=none #=wall/block; ores: C=copper L=lead X=scrap; Ω=core');
}

console.log(`\n### FULL-MAP 32x32 DOMINANT-FLOOR GRID (each cell ~${Math.ceil(W / 32)}x${Math.ceil(H / 32)} tiles, letter=most common floor)`);
{
  const cw = Math.ceil(W / 32), ch = Math.ceil(H / 32);
  for (let gy = 0; gy < 32; gy++) {
    let row = '';
    for (let gx = 0; gx < 32; gx++) {
      const counts = new Map<number, number>();
      for (let y = gy * ch; y < Math.min((gy + 1) * ch, H); y++)
        for (let x = gx * cw; x < Math.min((gx + 1) * cw, W); x++) {
          const f = floors[y * W + x];
          counts.set(f, (counts.get(f) ?? 0) + 1);
        }
      let best = 0, bestN = -1;
      counts.forEach((c, id) => { if (c > bestN) { bestN = c; best = id; } });
      row += letterFor(nameOf(best));
    }
    console.log(row);
  }
}

console.log(`\n### WALL/OBSTACLE DENSITY GRID 32x32 (digit = tenths of tiles with non-air block)`);
{
  const cw = Math.ceil(W / 32), ch = Math.ceil(H / 32);
  for (let gy = 0; gy < 32; gy++) {
    let row = '';
    for (let gx = 0; gx < 32; gx++) {
      let total = 0, walls = 0;
      for (let y = gy * ch; y < Math.min((gy + 1) * ch, H); y++)
        for (let x = gx * cw; x < Math.min((gx + 1) * cw, W); x++) {
          total++;
          if (nameOf(blocks[y * W + x]) !== 'air') walls++;
        }
      row += total ? String(Math.min(9, Math.round(10 * walls / total))) : ' ';
    }
    console.log(row);
  }
}

console.log(`\n### ORE DENSITY GRID 32x32 (dominant ore letter if ≥3 ore tiles in cell, else '.')`);
{
  const cw = Math.ceil(W / 32), ch = Math.ceil(H / 32);
  for (let gy = 0; gy < 32; gy++) {
    let row = '';
    for (let gx = 0; gx < 32; gx++) {
      const counts = new Map<number, number>();
      for (let y = gy * ch; y < Math.min((gy + 1) * ch, H); y++)
        for (let x = gx * cw; x < Math.min((gx + 1) * cw, W); x++) {
          const o = ores[y * W + x];
          if (nameOf(o) !== 'air') counts.set(o, (counts.get(o) ?? 0) + 1);
        }
      let best = 0, bestN = 0, tot = 0;
      counts.forEach((c, id) => { tot += c; if (c > bestN) { bestN = c; best = id; } });
      row += tot >= 3 ? letterFor(nameOf(best)) : '.';
    }
    console.log(row);
  }
}

// ore clusters (4-connectivity)
console.log(`\n### ORE CLUSTERS (4-connected, per type; sorted by size)`);
{
  const byOre = new Map<string, number[]>();
  for (let i = 0; i < W * H; i++) {
    const on = nameOf(ores[i]);
    if (on === 'air') continue;
    if (!byOre.has(on)) byOre.set(on, []);
    byOre.get(on)!.push(i);
  }
  for (const [on, tilesIdx] of byOre) {
    const set = new Set(tilesIdx);
    const comps: { size: number; minx: number; maxx: number; miny: number; maxy: number; cx: number; cy: number }[] = [];
    for (const start of tilesIdx) {
      if (!set.has(start)) continue;
      let size = 0, minx = 1e9, maxx = -1, miny = 1e9, maxy = -1, sx = 0, sy = 0;
      const stack = [start];
      set.delete(start);
      while (stack.length) {
        const i = stack.pop()!;
        const x = i % W, y = Math.trunc(i / W);
        size++; sx += x; sy += y;
        minx = Math.min(minx, x); maxx = Math.max(maxx, x);
        miny = Math.min(miny, y); maxy = Math.max(maxy, y);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = ny * W + nx;
          if (set.has(j)) { set.delete(j); stack.push(j); }
        }
      }
      comps.push({ size, minx, maxx, miny, maxy, cx: sx / size, cy: sy / size });
    }
    comps.sort((a, b) => b.size - a.size);
    console.log(`  ${on}: ${tilesIdx.length} tiles in ${comps.length} clusters; top 10:`);
    comps.slice(0, 10).forEach((c) =>
      console.log(`    size=${String(c.size).padStart(4)} bbox=(${c.minx},${c.miny})-(${c.maxx},${c.maxy}) centroid=(${c.cx.toFixed(1)},${c.cy.toFixed(1)})`));
  }
}

// water bodies
console.log(`\n### WATER/LIQUID BODIES (4-connected floor groups)`);
{
  const isLiquid = (id: number) => ['shallow-water', 'deep-water', 'sand-water', 'darksand-water', 'tainted-water', 'deep-tainted-water', 'tar', 'slag', 'cryofluid'].includes(nameOf(id));
  const seen = new Uint8Array(W * H);
  const comps: { name: string; size: number; minx: number; maxx: number; miny: number; maxy: number }[] = [];
  for (let i = 0; i < W * H; i++) {
    if (seen[i] || !isLiquid(floors[i])) continue;
    const name = nameOf(floors[i]);
    let size = 0, minx = 1e9, maxx = -1, miny = 1e9, maxy = -1;
    const stack = [i]; seen[i] = 1;
    while (stack.length) {
      const k = stack.pop()!;
      const x = k % W, y = Math.trunc(k / W);
      size++; minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (!seen[j] && isLiquid(floors[j])) { seen[j] = 1; stack.push(j); }
      }
    }
    comps.push({ name, size, minx, maxx, miny, maxy });
  }
  comps.sort((a, b) => b.size - a.size);
  const totalLiq = comps.reduce((s, c) => s + c.size, 0);
  console.log(`  total liquid tiles: ${totalLiq} (${(100 * totalLiq / (W * H)).toFixed(2)}%) in ${comps.length} bodies`);
  comps.slice(0, 12).forEach((c) => console.log(`    ${c.name} size=${c.size} bbox=(${c.minx},${c.miny})-(${c.maxx},${c.maxy})`));
}

// core-relative info
console.log(`\n### CORE-RELATIVE LAYOUT`);
{
  const core = buildings.find((b) => b.name.startsWith('core-'));
  if (core) {
    console.log(`  player core ${core.name} @ (${core.x},${core.y}); size=3 → occupies (${core.x - 1},${core.y - 1})..(${core.x + 1},${core.y + 1})`);
    for (const on of [...new Set([...Array(W * H).keys()].filter((i) => nameOf(ores[i]) !== 'air' && nameOf(ores[i]) !== 'spawn').map((i) => nameOf(ores[i])))]) {
      let nearest = 1e9, minx = 1e9, maxx = -1, miny = 1e9, maxy = -1, count = 0;
      for (let i = 0; i < W * H; i++) {
        if (nameOf(ores[i]) !== on) continue;
        count++;
        const x = i % W, y = Math.trunc(i / W);
        minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y);
        nearest = Math.min(nearest, Math.hypot(x - core.x, y - core.y));
      }
      console.log(`  ${on}: ${count} tiles, bbox (${minx},${miny})-(${maxx},${maxy}), nearest-to-core ${nearest.toFixed(1)} tiles`);
    }
    // spawn point position
    for (let i = 0; i < W * H; i++) {
      if (nameOf(ores[i]) === 'spawn') console.log(`  enemy spawn overlay @ (${i % W},${Math.trunc(i / W)}) — distance to core: ${Math.hypot(i % W - core.x, Math.trunc(i / W) - core.y).toFixed(1)} tiles`);
    }
  } else console.log('  NO CORE BUILDING FOUND');
}

// wall scatter pattern around core
console.log(`\n### WALL SCATTER (non-air block tiles within radius of core, per ring)`);
{
  const core = buildings.find((b) => b.name.startsWith('core-'));
  if (core) {
    const rings = [10, 20, 30, 40, 50, 60];
    const counts = new Map<string, number>();
    let prev = 0;
    for (const R of rings) {
      counts.clear();
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const d = Math.hypot(x - core.x, y - core.y);
        if (d <= R && d > prev) {
          const n = nameOf(blocks[y * W + x]);
          if (n !== 'air') counts.set(n, (counts.get(n) ?? 0) + 1);
        }
      }
      const tot = [...counts.values()].reduce((a, b) => a + b, 0);
      console.log(`  ring ${prev}-${R}: ${tot} block tiles; ${[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n}:${c}`).join(' ')}`);
      prev = R;
    }
  }
}

// distinct names used (for port-registry diff)
console.log(`\n### DISTINCT CONTENT NAMES USED BY MAP (floors/ores/blocks/buildings)`);
{
  const used = new Set<string>();
  for (let i = 0; i < W * H; i++) { used.add(nameOf(floors[i])); used.add(nameOf(ores[i])); used.add(nameOf(blocks[i])); }
  for (const b of buildings) used.add(b.name);
  used.delete('air');
  console.log([...used].sort().join(', '));
}

// hotrock/magmarock/metal-floor regions (visual spec)
{
  console.log(`\n### SPECIAL FLOOR REGIONS (hotrock/magmarock/metal-floor families)`);
  const families: Record<string, string[]> = {
    'hot rock': ['hotrock', 'magmarock'],
    'metal ruins': ['metal-floor', 'metal-floor-damaged'],
  };
  for (const [label, names] of Object.entries(families)) {
    let count = 0, minx = 1e9, maxx = -1, miny = 1e9, maxy = -1;
    const cells = new Set<string>();
    for (let i = 0; i < W * H; i++) {
      if (!names.includes(nameOf(floors[i]))) continue;
      count++;
      const x = i % W, y = Math.trunc(i / W);
      minx = Math.min(minx, x); maxx = Math.max(maxx, x);
      miny = Math.min(miny, y); maxy = Math.max(maxy, y);
      cells.add(`${Math.trunc(x / 8)},${Math.trunc(y / 8)}`);
    }
    console.log(`  ${label}: ${count} tiles, bbox (${minx},${miny})-(${maxx},${maxy}), 8x8 cells: ${[...cells].join(' ')}`);
  }
}

// floor under walls vs open ground (rendering blend context)
{
  console.log(`\n### FLOORS SPLIT: open ground (block==air) vs under walls`);
  const open = new Map<string, number>(), under = new Map<string, number>();
  for (let i = 0; i < W * H; i++) {
    const m = nameOf(blocks[i]) === 'air' ? open : under;
    const f = nameOf(floors[i]);
    m.set(f, (m.get(f) ?? 0) + 1);
  }
  const fmt = (label: string, m: Map<string, number>) =>
    console.log(`  ${label}: ${[...m.entries()].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n}:${c}`).join(' ')}`);
  fmt('open', open);
  fmt('under-walls', under);
  // wall type by region quadrants relative to core
  const core = buildings.find((b) => b.name.startsWith('core-'));
  if (core) {
    const dirs: [string, number, number][] = [['N', 0, -1], ['E', 1, 0], ['S', 0, 1], ['W', -1, 0]];
    for (const [label, dx, dy] of dirs) {
      const counts = new Map<string, number>();
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if ((x - core.x) * dx + (y - core.y) * dy <= 0) continue;
        const n = nameOf(blocks[y * W + x]);
        if (n !== 'air') counts.set(n, (counts.get(n) ?? 0) + 1);
      }
      const tot = [...counts.values()].reduce((a, b) => a + b, 0);
      console.log(`  walls ${label} of core: ${tot} — ${[...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n, c]) => `${n}:${c}`).join(' ')}`);
    }
  }
}
