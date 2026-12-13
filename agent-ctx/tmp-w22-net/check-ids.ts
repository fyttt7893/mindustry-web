import { setMockProtocol } from '@/game/mindustry/net/protocol-map';
import { getId } from '@/game/mindustry/net/protocol-map';
setMockProtocol(146);
for (const n of ['ConnectPacket','WorldStream','StreamBegin','StreamChunk','ConnectConfirmCallPacket','KickCallPacket','KickCallPacket2','SendChatMessageCallPacket','SendMessageCallPacket','SendMessageCallPacket2','PingCallPacket','PingResponseCallPacket']) {
  console.log(n, getId(n));
}
