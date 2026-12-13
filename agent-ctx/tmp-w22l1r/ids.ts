import { getId } from '@/game/mindustry/net/protocol-map';
for (const n of ['StateSnapshotCallPacket','PingCallPacket','PingResponseCallPacket','SetPositionCallPacket','ClientSnapshotCallPacket','EntitySnapshotCallPacket','GameOverCallPacket','SetRulesCallPacket']) {
  try { console.log(n, '=', getId(n)); } catch (e) { console.log(n, 'ERR', e instanceof Error ? e.message : String(e)); }
}
