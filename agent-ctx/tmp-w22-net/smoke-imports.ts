import { setMockProtocol, getId } from '@/game/mindustry/net/protocol-map';
import { buildConnectPacket, getUsid } from '@/game/mindustry/net/net-client';
import { TcpFrameDecoder, buildGamePacketFrame, buildRegisterUdpDatagram, TCP_KEEPALIVE_FRAME, KICK_REASONS, readTypeIOString, readStreamBegin, readStreamChunk } from '@/game/mindustry/net/packet-io';
setMockProtocol(146);
const bytes = buildConnectPacket({
  version: 146,
  versionType: 'official',
  name: 'W22Probe',
  locale: 'en_US',
  usid: 'w22probe-usid',
  uuid: 'AAAAAAAAAAA=',
  mobile: false,
  color: 0xffffffff,
});
console.log('ConnectPacket bytes:', bytes.length, 'frame:', Array.from(bytes.slice(0, 8)).map(b => b.toString(16).padStart(2, '0')).join(' '));
console.log('chat id:', getId('SendChatMessageCallPacket'), 'confirm:', getId('ConnectConfirmCallPacket'), 'kickS:', getId('KickCallPacket'), 'kickR:', getId('KickCallPacket2'), 'sendMsg:', getId('SendMessageCallPacket'), 'sendMsg2:', getId('SendMessageCallPacket2'));
console.log('chat frame:', Array.from(buildGamePacketFrame(getId('SendChatMessageCallPacket'), (()=>{const e=new TextEncoder().encode('hello from W22 probe');const o=new Uint8Array(3+e.length);o[0]=1;o[1]=(e.length>>8)&0xff;o[2]=e.length&0xff;o.set(e,3);return o;})()).slice(0,10)).map(b=>b.toString(16).padStart(2,'0')).join(' '));
const d = new TcpFrameDecoder();
console.log('ok');
