'use strict';
/**
 * block-commands - example middleware
 *
 * Drops client->server frames whose FIRST BYTE matches a configured value.
 *
 * Configuration (env, read at proxy startup):
 *   PROXY_BLOCK_FIRST_BYTES   comma-separated hex bytes, default "26"
 *
 * IMPORTANT CAVEAT (illustration only):
 * Mindustry frames its packets on the raw TCP stream itself
 * ([packet type byte][length-prefixed fields], see mindustry net/Packet
 * classes; InvokePacket - the Call.* "command" packet - registers as an early
 * id in Net.java's packet table). The proxy relays arbitrary TCP chunks, so a
 * WebSocket frame boundary does NOT reliably align with a Mindustry packet
 * boundary: a chunk's first byte equals a packet-type byte only when the chunk
 * happens to start exactly at a packet boundary (true for the first packet of
 * a connection and common for small client packets sent as single writes).
 * Use this middleware to understand the drop mechanism, not as a reliable
 * command filter - reliable filtering requires a stream-aware Mindustry packet
 * parser.
 */
const defaultBytes = '26'; // 0x26 = 38 (task-spec illustration default)
const configured = (typeof process !== 'undefined' && process.env && process.env.PROXY_BLOCK_FIRST_BYTES) || defaultBytes;
const dropSet = new Set();
for (const part of configured.split(',')) {
  const hex = part.trim();
  if (/^[0-9a-fA-F]{1,2}$/.test(hex)) dropSet.add(parseInt(hex, 16));
}

module.exports = {
  name: 'block-commands',
  priority: 100, // drop as early as possible
  transform(payload, ctx) {
    if (ctx.direction !== 'client-to-server' || payload.length === 0) return payload;
    if (dropSet.has(payload[0])) {
      ctx.log(
        'dropped client->server frame starting with 0x' +
          payload[0].toString(16).padStart(2, '0') +
          ' (len ' +
          payload.length +
          ')',
      );
      return null; // drop the packet
    }
    return payload;
  },
};
