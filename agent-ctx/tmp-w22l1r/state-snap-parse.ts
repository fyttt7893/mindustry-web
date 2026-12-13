// W22-L1r smoke: stateSnapshot wire-format parse (Java NetServer.java L1148
// writeStateSnapshot field order vs NetClient.java L613-655 read order).
// The payload is laid out by hand (PacketWriter has no s16/byte[] writers —
// the server side is Java's job on the wire).
import { PacketReader } from '@/game/mindustry/net/packet-io';

const coreData = [1, 0, 0, 2, 0, 0, 0, 5, 1, 0, 0, 0, 7]; // u8 teams=1; team0: s16 2 + {s16 0,i32 5} {s16 1,i32 7}
const out: number[] = [];
const pushN = (n: number, bytes = 4): void => {
  const buf = new DataView(new ArrayBuffer(bytes));
  if (bytes === 4) buf.setInt32(0, n);
  if (bytes === 2) buf.setInt16(0, n);
  for (let k = 0; k < bytes; k++) out.push(buf.getUint8(k));
};
const pushL = (n: bigint): void => {
  const buf = new DataView(new ArrayBuffer(8));
  buf.setBigInt64(0, n);
  for (let k = 0; k < 8; k++) out.push(buf.getUint8(k));
};
const pushF = (n: number): void => {
  const buf = new DataView(new ArrayBuffer(4));
  buf.setFloat32(0, n);
  for (let k = 0; k < 4; k++) out.push(buf.getUint8(k));
};
const rand0v = BigInt.asIntN(64, 0x0123456789abcdefn);
pushF(3600.5); pushN(12); pushN(34); out.push(1); out.push(0); pushN(123456); out.push(61);
pushL(rand0v); pushL(-2n); pushN(coreData.length, 2); out.push(...coreData);
const payload = new Uint8Array(out);

const read = new PacketReader(payload);
const waveTime = read.f();
const wave = read.i();
const enemies = read.i();
const paused = read.bool();
const gameOver = read.bool();
const timeData = read.i();
const tps = read.b();
const rand0 = read.l();
const rand1 = read.l();
const core = read.bytes(read.s());
const checks: [string, boolean][] = [
  ['waveTime', waveTime === 3600.5],
  ['wave', wave === 12],
  ['enemies', enemies === 34],
  ['paused', paused === true],
  ['gameOver', gameOver === false],
  ['timeData', timeData === 123456],
  ['tps', tps === 61],
  ['rand0', rand0 === rand0v],
  ['rand1', rand1 === -2n],
  ['coreLen', core.length === coreData.length],
  ['coreBytes', core.every((b, i) => b === coreData[i])],
  ['consumed', read.remaining === 0],
];
let failed = 0;
for (const [name, ok] of checks) { if (!ok) failed++; console.log(ok ? 'ok' : 'FAIL', name); }
console.log(`W22-L1r smoke: ${checks.length - failed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
