/**
 * Binary frame channel tags for the WebSocket<->TCP relay wire format.
 *
 * Every binary WebSocket frame carries a 1-byte channel tag as its first byte;
 * the remaining bytes are the raw payload:
 *
 *   client -> proxy : [tag:1][payload...]   tag 0x01 = TCP data (client to server)
 *   proxy -> client : [tag:1][payload...]   tag 0x01 = TCP data (server to client)
 *
 * Tag 0x02 is reserved for UDP data. This transport does not implement UDP
 * (browsers get a TCP relay for Mindustry servers, which are TCP-only); frames
 * with tag 0x02 are answered with the control error
 * "udp not supported on this transport".
 *
 * Mindustry's own TCP framing (packet type byte + length-prefixed fields) is
 * passed through UNCHANGED - the proxy never re-frames the TCP byte stream.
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

/** Human readable channel tag name (used for logging). */
export function tagName(tag: number): string {
  switch (tag) {
    case TCP_DATA:
      return 'tcp-data';
    case UDP_DATA:
      return 'udp-data';
    default:
      return `unknown(0x${tag.toString(16).padStart(2, '0')})`;
  }
}
