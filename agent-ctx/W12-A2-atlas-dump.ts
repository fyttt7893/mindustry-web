/* W12-A2: dump atlas regions relevant to settings-row layout (sizes + splits). */
import { readFileSync } from 'fs';

const data = new Uint8Array(readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls'));
const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
let pos = 0;
let pages = 0;
const rdStr = (): string => {
  const len = view.getUint16(pos); pos += 2;
  const s = Buffer.from(data.buffer, data.byteOffset + pos, len).toString('utf8'); pos += len;
  return s;
};
const rdByte = (): number => view.getUint8(pos++);
const rdShort = (): number => { const v = view.getInt16(pos); pos += 2; return v; };
const rdInt = (): number => { const v = view.getInt32(pos); pos += 4; return v; };

if (String.fromCharCode(data[0], data[1], data[2], data[3], data[4]) !== 'AATLS') throw new Error('bad magic');
pos = 6;

const want = new Set(['slider-back', 'slider-knob', 'slider-knob-over', 'slider-knob-down', 'logo',
  'check-on', 'check-off', 'check-over', 'check-on-over', 'button', 'button-over', 'button-down',
  'wavepane', 'whiteui', 'flat-down-base', 'flat-over', 'black-0-0-0-0', 'black6', 'black-6']);

while (pos < data.length) {
  const marker = rdByte();
  if (marker !== 1) throw new Error(`bad page marker at ${pos}`);
  const image = rdStr();
  const width = rdShort(), height = rdShort();
  rdByte(); rdByte(); rdByte(); rdByte();
  const count = rdInt();
  const pageIdx = pages++;
  console.log(`PAGE ${image} ${width}x${height} regions=${count}`);
  for (let j = 0; j < count; j++) {
    const name = rdStr();
    const left = rdShort(), top = rdShort(), w = rdShort(), h = rdShort();
    let off: number[] | null = null, splits: number[] | null = null, pads: number[] | null = null;
    if (rdByte()) off = [rdShort(), rdShort(), rdShort(), rdShort()];
    if (rdByte()) splits = [rdShort(), rdShort(), rdShort(), rdShort()];
    if (rdByte()) pads = [rdShort(), rdShort(), rdShort(), rdShort()];
    if (want.has(name)) {
      console.log(`  [p${pageIdx}] ${name}: ${w}x${h} at(${left},${top})` + (splits ? ` splits(l,r,t,b)=${splits.join(',')}` : '') + (pads ? ` pads=${pads.join(',')}` : '') + (off ? ` off=${off.join(',')}` : ''));
    }
  }
}
