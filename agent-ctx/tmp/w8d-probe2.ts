/**
 * W8-D probe 2 — raw .msav map-region parse of wasteland.msav.
 * Dumps version, content header block list sample, raw floor/ore id counts.
 * run: cd /home/z/my-project && bun agent-ctx/tmp/w8d-probe2.ts
 */
process.on('unhandledRejection', (e) => { console.log('[unhandledRejection]', e); });
import { readFileSync } from 'node:fs';
import { inflate } from '/home/z/my-project/src/game/arc/util/deflate';
import { ByteBuf, readUTFBytes } from '/home/z/my-project/src/game/arc/util/io';
import { SaveIO, readRegion } from '/home/z/my-project/src/game/mindustry/io/saveio';

const bytes = new Uint8Array(readFileSync('/home/z/my-project/public/assets/maps/default/wasteland.msav'));
const data = await inflate(bytes);
const stream = new ByteBuf(data);
SaveIO.readHeader(stream);
const version = stream.readInt();
console.log('save version:', version);

// meta region
readRegion('meta', stream, (input) => { input.pos = input.length; });
if (version >= 12) {
  // patches region — skip
  readRegion('patches', stream, (input) => { input.pos = input.length; });
}

// content region — parse block names (same order as readContentHeader)
let blockNames: string[] = [];
const typeLists: string[][] = [];
readRegion('content', stream, (input) => {
  const mapped = input.readByte();
  for (let i = 0; i < mapped; i++) {
    const typeIdx = input.readByte();
    const total = input.readShort();
    const list: string[] = [];
    for (let j = 0; j < total; j++) {
      const name = readUTFBytes(input);
      list.push(name);
    }
    typeLists[typeIdx] = list;
    blockNames.push(...list.map((n) => `${typeIdx}:${n}`));
    console.log(`content type ${typeIdx}: ${total} entries`);
  }
});

// find ore entries
const blocks = typeLists[1] ?? [];
console.log('ore-copper header idx:', blocks.indexOf('ore-copper'));
console.log('ore-lead header idx:', blocks.indexOf('ore-lead'));
console.log('crater-stone header idx:', blocks.indexOf('crater-stone'));
console.log('tar header idx:', blocks.indexOf('tar'));
console.log('first 10 header blocks:', JSON.stringify(blocks.slice(0, 10)));
console.log('header block count:', blocks.length);

// map region — raw floor/ore ids
readRegion('map', stream, (input) => {
  const width = input.readUShort();
  const height = input.readUShort();
  const n = width * height;
  console.log('map region:', width, 'x', height);
  const oreCount = new Map<number, number>();
  const floorCount = new Map<number, number>();
  let consecTotal = 0;
  for (let i = 0; i < n; i++) {
    const floorid = input.readShort();
    const oreid = input.readShort();
    const consecutives = input.readByte();
    consecTotal += consecutives;
    floorCount.set(floorid, (floorCount.get(floorid) ?? 0) + 1 + consecutives);
    oreCount.set(oreid, (oreCount.get(oreid) ?? 0) + 1 + consecutives);
    i += consecutives;
  }
  console.log('floor id counts (top):', JSON.stringify([...floorCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)));
  console.log('ore id counts (top):', JSON.stringify([...oreCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)));
  console.log('total run entries:', consecTotal);

  // map the top ore ids through the content header
  for (const [id, count] of [...oreCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)) {
    if (id === 0) continue;
    console.log(`ore id ${id} (x${count}) -> header name: ${blocks[id] ?? '???'}`);
  }
  for (const [id, count] of [...floorCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)) {
    console.log(`floor id ${id} (x${count}) -> header name: ${blocks[id] ?? '???'}`);
  }
});
