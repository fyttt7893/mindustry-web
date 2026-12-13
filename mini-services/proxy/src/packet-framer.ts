/**
 * Binary frame channel tags for the WebSocket <-> TCP/UDP relay wire format.
 *
 * Every binary WebSocket frame carries a 1-byte channel tag as its first byte;
 * the remaining bytes are the raw payload:
 *
 *   client -> proxy : [tag:1][payload...]   tag 0x01 = TCP data (client to server stream bytes)
 *   proxy -> client : [tag:1][payload...]   tag 0x01 = TCP data (server to client stream bytes)
 *   both directions  : [tag:1][payload...]   tag 0x02 = UDP datagram (whole datagram)
 *
 * Tag 0x02 is relayed only for sessions opened with `options.udp` — the
 * datagram is forwarded to the target host:port unchanged, and every
 * datagram received on the session's UDP socket goes back to the client
 * unchanged (src/udp-relay.ts). No datagram contents are inspected.
 *
 * Mindustry's own TCP framing (u16 length prefix + packet structure) and the
 * arc framework messages inside it are passed through UNCHANGED - the proxy
 * never parses or re-frames the byte stream. All game protocol handling is
 * client-side (src/game/mindustry/net/).
 */
export const TCP_DATA = 0x01;
export const UDP_DATA = 0x02;

export interface WireFrame {
  /** Channel tag (TCP_DATA or UDP_DATA). */
  readonly tag: number;
  /** Raw payload (view into the incoming frame buffer; read-only contract). */
  readonly payload: Uint8Array;
}

/** Builds a framed binary message: [tag][payload...]. Copies the payload. */
export function encodeFrame(tag: number, payload: Uint8Array): Uint8Array {
  const frame = new Uint8Array(payload.length + 1);
  frame[0] = tag;
  frame.set(payload, 1);
  return frame;
}

/** Splits a binary message into {tag, payload}. Returns null for empty input. */
export function decodeFrame(data: Uint8Array): WireFrame | null {
  if (data.length === 0) return null;
  return { tag: data[0], payload: data.subarray(1) };
}
