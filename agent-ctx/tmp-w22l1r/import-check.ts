// W22-L1r smoke: net-client module graph still boots headless (new imports:
// saveio/teams/events/types/logic), exports intact.
import { netPing, netActive, netPingLocation, netSendChatMessage } from '@/game/mindustry/net/net-client';
import { state } from '@/game/mindustry/core/state';
import { logicRand } from '@/game/mindustry/logic/logic';
const checks: [string, boolean][] = [
  ['netPing fn', typeof netPing === 'function'],
  ['netActive fn', typeof netActive === 'function'],
  ['netPingLocation fn', typeof netPingLocation === 'function'],
  ['netSendChatMessage fn', typeof netSendChatMessage === 'function'],
  ['netPing()=0', netPing() === 0],
  ['state.wave=1', state.wave === 1],
  ['state.serverTps=-1', state.serverTps === -1],
  ['logicRand', typeof logicRand.setState === 'function'],
];
let failed = 0;
for (const [n, ok] of checks) { if (!ok) failed++; console.log(ok ? 'ok' : 'FAIL', n); }
console.log(`W22-L1r import smoke: ${checks.length - failed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
