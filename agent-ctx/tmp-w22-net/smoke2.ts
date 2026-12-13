import { setMockProtocol, getId } from '@/game/mindustry/net/protocol-map';
import { TcpFrameDecoder, buildGamePacketFrame, buildRegisterUdpDatagram, TCP_KEEPALIVE_FRAME, KICK_REASONS, readTypeIOString, readStreamBegin, readStreamChunk, lz4CompressLiterals } from '@/game/mindustry/net/packet-io';
import { CRC32 } from '@/game/arc/util/io';
setMockProtocol(146);
console.log('ids:', getId('ConnectPacket'), getId('WorldStream'), getId('StreamBegin'), getId('StreamChunk'), getId('ConnectConfirmCallPacket'), getId('KickCallPacket'), getId('KickCallPacket2'), getId('SendChatMessageCallPacket'), getId('SendMessageCallPacket'), getId('SendMessageCallPacket2'));
console.log('ok');
