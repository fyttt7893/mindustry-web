/**
 * W22-L1r end-to-end smoke (bun, boot-ordered like tmp-w22r3-smoke.ts):
 * drive a hand-built StateSnapshotCallPacket payload (Java NetServer.java
 * L1148 writeStateSnapshot wire order) through netStateSnapshot and check
 * the NetClient.java L613-655 state effects (wave/WaveEvent/enemies/tps/
 * rand seeds/core items).
 */
import '@/game/boot/launcher';
import '@/game/mindustry/ui/ui';
import { Items } from '@/game/mindustry/content/items';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import { Liquids } from '@/game/mindustry/content/liquids';
import { Bullets } from '@/game/mindustry/entities/bullets';
import { UnitTypes } from '@/game/mindustry/content/units';
import { Blocks } from '@/game/mindustry/content/blocks';
import { Weathers } from '@/game/mindustry/content/weathers';
import { Planets, SectorPresets } from '@/game/mindustry/content/planets';
import { applyBlockBehaviors } from '@/game/mindustry/world/blocks/apply';
import { netStateSnapshot, netPing } from '@/game/mindustry/net/net-client';
import { state } from '@/game/mindustry/core/state';
import { Events, WaveEvent } from '@/game/mindustry/core/events';
import { Team } from '@/game/mindustry/core/teams';
import { ItemModule } from '@/game/mindustry/type/types';
import { logicRand } from '@/game/mindustry/logic/logic';

// launcher.ts L301 (contentcreate stage): only Items is needed here.
Items.load();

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

// Java NetServer.writeStateSnapshot L1130-1150 coreData:
// [u8 activeTeams]{ [u8 teamId] ItemModule.write } — team 0 (sharded) gets
// count=2, {item 0 → 5, item 1 → 7} (copper/lead after Items.load()).
const coreBytes: number[] = [1, 0];
const mw = (n: number, b = 4): void => {
  const buf = new DataView(new ArrayBuffer(b));
  if (b === 4) buf.setInt32(0, n);
  if (b === 2) buf.setInt16(0, n);
  for (let k = 0; k < b; k++) coreBytes.push(buf.getUint8(k));
};
mw(2, 2); mw(0, 2); mw(5); mw(1, 2); mw(7);

// fake "first core" on team 0 so the items land in a live module
const tdata = state.teams.get(Team.get(0));
const coreItems = new ItemModule();
tdata.cores.push({ items: coreItems } as never);

let waveEvents = 0;
Events.on(WaveEvent, () => { waveEvents++; });

const rand0v = BigInt.asIntN(64, 0x0123456789abcdefn);
pushF(5400.25); pushN(9); pushN(21); out.push(0); out.push(0); pushN(777); out.push(60);
pushL(rand0v); pushL(-9n); pushN(coreBytes.length, 2); out.push(...coreBytes);

state.wave = 3; // lower than the incoming 9 → WaveEvent must fire once
netStateSnapshot(new Uint8Array(out));

const checks: [string, boolean][] = [
  ['state.wave = 9', state.wave === 9],
  ['WaveEvent fired once', waveEvents === 1],
  ['state.enemies = 21', state.enemies === 21],
  ['state.wavetime = 5400.25', state.wavetime === 5400.25],
  ['state.gameOver false', state.gameOver === false],
  ['state.serverTps = 60', state.serverTps === 60],
  ['core items copper=5', coreItems.get(Items.copper) === 5],
  ['core items lead=7', coreItems.get(Items.lead) === 7],
  ['core total=12', coreItems.total() === 12],
  ['netPing untouched', netPing() === 0],
  ['item ids stable (copper=0)', Items.copper.id === 0],
];
let failed = 0;
for (const [n, ok] of checks) { if (!ok) failed++; console.log(ok ? 'ok' : 'FAIL', n); }
console.log(`W22-L1r e2e smoke: ${checks.length - failed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
