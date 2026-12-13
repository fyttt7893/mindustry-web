import { getId } from '@/game/mindustry/net/protocol-map';
for (const n of ['SendMessageCallPacket','SendMessageCallPacket2','AnnounceCallPacket','InfoMessageCallPacket','KickCallPacket','KickCallPacket2','ConnectConfirmCallPacket']) {
  try { console.log(n, '=', getId(n)); } catch (e) { console.log(n, 'ERR', e instanceof Error ? e.message : String(e)); }
}
