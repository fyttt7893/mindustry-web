/**
 * Synchronous zlib inflate + stored-deflate (pure TS, no deps).
 * Used by save/map reading (LogicBlock code configs are zlib-compressed in
 * the original format) where the async CompressionStream API cannot run.
 * - inflateSync: full RFC1950 (zlib) + RFC1951 (DEFLATE) decoder
 * - deflateStoredSync: emits valid zlib streams with STORED blocks (correct
 *   format, readable by any inflater; larger than compressed output)
 */

class BitReader {
  private bitPos = 0;
  constructor(private readonly data: Uint8Array, private readonly base: number) {}
  bit(): number {
    const byte = this.data[this.base + (this.bitPos >>> 3)];
    const v = (byte >>> (this.bitPos & 7)) & 1;
    this.bitPos++;
    return v;
  }
  bits(count: number): number {
    let v = 0;
    for (let i = 0; i < count; i++) v |= this.bit() << i;
    return v;
  }
  alignByte(): void { this.bitPos = (this.bitPos + 7) & ~7; }
  get position(): number { return this.base + (this.bitPos >>> 3); }
  get bytesRemaining(): number { return this.data.length - this.position; }
}

interface HuffmanTable { counts: Uint16Array; symbols: Uint16Array; }
function buildHuffman(lengths: Uint8Array, maxSymbols: number): HuffmanTable {
  const counts = new Uint16Array(16);
  for (let i = 0; i < lengths.length; i++) counts[lengths[i]]++;
  counts[0] = 0;
  const offs = new Uint16Array(16);
  for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + counts[i - 1];
  const symbols = new Uint16Array(maxSymbols);
  for (let i = 0; i < lengths.length; i++) {
    if (lengths[i] !== 0) symbols[offs[lengths[i]]++] = i;
  }
  return { counts, symbols };
}
function decodeSymbol(r: BitReader, table: HuffmanTable): number {
  let code = 0, first = 0, index = 0;
  for (let len = 1; len < 16; len++) {
    code |= r.bit();
    const count = table.counts[len];
    if (code - count < first) return table.symbols[index + (code - first)];
    index += count;
    first += count;
    first <<= 1;
    code <<= 1;
  }
  throw new Error('inflate: invalid huffman code');
}

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CLEN_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** Inflate a raw DEFLATE stream starting at data[base]. Returns [output, bytesConsumed]. */
export function inflateRaw(data: Uint8Array, base: number, expected?: number): [Uint8Array, number] {
  const r = new BitReader(data, base);
  const out: number[] = expected !== undefined ? [] : [];
  const chunks: Uint8Array[] = [];
  let outLen = 0;
  const emit = (byte: number): void => { out.push(byte); if (out.length >= 65536) { chunks.push(new Uint8Array(out)); outLen += out.length; out.length = 0; } };

  for (;;) {
    const final = r.bit();
    const type = r.bits(2);
    if (type === 0) {
      // stored block
      r.alignByte();
      const pos = r.position;
      const len = data[pos] | (data[pos + 1] << 8);
      const nlen = data[pos + 2] | (data[pos + 3] << 8);
      if ((len ^ 0xffff) !== nlen) throw new Error('inflate: stored block length mismatch');
      for (let i = 0; i < len; i++) emit(data[pos + 4 + i]);
      r.bitPos = (pos + 4 + len - base) * 8;
    } else if (type === 1 || type === 2) {
      let lit: HuffmanTable, dist: HuffmanTable;
      if (type === 1) {
        // fixed tables
        const lengths = new Uint8Array(288);
        for (let i = 0; i < 144; i++) lengths[i] = 8;
        for (let i = 144; i < 256; i++) lengths[i] = 9;
        for (let i = 256; i < 280; i++) lengths[i] = 7;
        for (let i = 280; i < 288; i++) lengths[i] = 8;
        lit = buildHuffman(lengths, 288);
        dist = buildHuffman(new Uint8Array(30).fill(5), 30);
      } else {
        const hlit = r.bits(5) + 257;
        const hdist = r.bits(5) + 1;
        const hclen = r.bits(4) + 4;
        const clens = new Uint8Array(19);
        for (let i = 0; i < hclen; i++) clens[CLEN_ORDER[i]] = r.bits(3);
        const clTable = buildHuffman(clens, 19);
        const lengths = new Uint8Array(hlit + hdist);
        let i = 0;
        while (i < hlit + hdist) {
          const sym = decodeSymbol(r, clTable);
          if (sym < 16) {
            lengths[i++] = sym;
          } else if (sym === 16) {
            const prev = lengths[i - 1];
            const rep = 3 + r.bits(2);
            for (let j = 0; j < rep; j++) lengths[i++] = prev;
          } else if (sym === 17) {
            const rep = 3 + r.bits(3);
            i += rep;
          } else {
            const rep = 11 + r.bits(7);
            i += rep;
          }
        }
        lit = buildHuffman(lengths.subarray(0, hlit), hlit);
        dist = buildHuffman(lengths.subarray(hlit), hdist);
      }
      // decode block
      for (;;) {
        const sym = decodeSymbol(r, lit);
        if (sym === 256) break;
        if (sym < 256) {
          emit(sym);
        } else {
          const li = sym - 257;
          const length = LEN_BASE[li] + r.bits(LEN_EXTRA[li]);
          const dsym = decodeSymbol(r, dist);
          const distance = DIST_BASE[dsym] + r.bits(DIST_EXTRA[dsym]);
          const start = outLen + out.length - distance;
          const allLen = outLen + out.length;
          for (let i = 0; i < length; i++) {
            // LZ77 can reference bytes within the same output (overlapping)
            const srcPos = allLen - distance + i;
            // resolve byte (may be in an earlier chunk)
            let byte: number;
            if (srcPos >= outLen) {
              byte = out[srcPos - outLen];
            } else {
              let acc = 0;
              byte = 0;
              for (const ch of chunks) {
                if (srcPos < acc + ch.length) { byte = ch[srcPos - acc]; break; }
                acc += ch.length;
              }
            }
            emit(byte);
          }
          void start;
        }
      }
    } else {
      throw new Error('inflate: invalid block type');
    }
    if (final) break;
  }
  chunks.push(new Uint8Array(out));
  outLen += out.length;
  const result = new Uint8Array(outLen);
  let off = 0;
  for (const ch of chunks) { result.set(ch, off); off += ch.length; }
  return [result, r.position - base];
}

/** Inflate a zlib-wrapped stream (RFC1950). Throws on bad header/checksum. */
export function inflateSync(data: Uint8Array): Uint8Array {
  if (data.length < 6) throw new Error('inflateSync: stream too short');
  const cmf = data[0], flg = data[1];
  if ((cmf & 0x0f) !== 8) throw new Error('inflateSync: not deflate');
  if (((cmf << 8) | flg) % 31 !== 0) throw new Error('inflateSync: bad zlib header');
  const hasDict = (flg & 0x20) !== 0;
  let start = 2;
  if (hasDict) start += 4;
  const [out] = inflateRaw(data, start);
  // verify adler32 (big-endian, last 4 bytes of the stream)
  const adlerPos = data.length - 4;
  const expect = ((data[adlerPos] << 24) | (data[adlerPos + 1] << 16) | (data[adlerPos + 2] << 8) | data[adlerPos + 3]) >>> 0;
  const adler = adler32(out);
  if (adler !== expect) throw new Error(`inflateSync: adler32 mismatch (${adler} != ${expect})`);
  return out;
}

export function adler32(data: Uint8Array): number {
  let a = 1, b = 0;
  for (let i = 0; i < data.length; i++) {
    a = (a + data[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** Produce a valid zlib stream using STORED (uncompressed) DEFLATE blocks. */
export function deflateStoredSync(data: Uint8Array): Uint8Array {
  const maxBlock = 65535;
  const blocks = Math.max(1, Math.ceil(data.length / maxBlock) || 1);
  const out = new Uint8Array(2 + data.length + blocks * 5 + 4);
  let p = 0;
  out[p++] = 0x78; // CMF: deflate, 32K window
  out[p++] = 0x01; // FLG: check bits, no dict, fastest
  let off = 0;
  for (let i = 0; i < blocks; i++) {
    const len = Math.min(maxBlock, data.length - off);
    const final = off + len >= data.length;
    out[p++] = final ? 1 : 0;
    out[p++] = len & 0xff;
    out[p++] = (len >> 8) & 0xff;
    out[p++] = (~len) & 0xff;
    out[p++] = ((~len) >> 8) & 0xff;
    out.set(data.subarray(off, off + len), p);
    p += len;
    off += len;
    if (len === 0) break;
  }
  const adler = adler32(data);
  out[p++] = (adler >>> 24) & 0xff;
  out[p++] = (adler >>> 16) & 0xff;
  out[p++] = (adler >>> 8) & 0xff;
  out[p++] = adler & 0xff;
  return out.subarray(0, p);
}
