import { inflateSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
const data = inflateSync(readFileSync('/home/z/my-project/public/assets/maps/erekir/onset.msav'));
let pos = 4; const i32 = () => { const v = data.readInt32BE(pos); pos += 4; return v; };
const u8 = () => data[pos++];
const i16 = () => { const v = data.readInt16BE(pos); pos += 2; return v; };
const u16 = () => { const v = data.readUInt16BE(pos); pos += 2; return v; };
const utf = () => { const len = u16(); const s = data.toString('utf8', pos, pos + len); pos += len; return s; };
i32(); // version
const len = i32(); const end = pos + len;
const size = i16();
const tags: Record<string, string> = {};
for (let i = 0; i < size; i++) tags[utf()] = utf();
console.log('tags:', Object.keys(tags).join(', '));
if (tags.objectives) writeFileSync('/home/z/my-project/agent-ctx/tmp/w11a7-onset-objectives.json', tags.objectives);
if (tags.rules) writeFileSync('/home/z/my-project/agent-ctx/tmp/w11a7-onset-rules.json', tags.rules);
