/**
 * Reads/Writes — port of arc.util.io.Reads/Writes over DataView with Java DataInput
 * semantics (big-endian, modified-UTF8 strings). These wrap growable byte buffers.
 * Sources: arc/util/io/{Reads,Writes}.java, java.io.DataInput.
 */
export class ByteBuf {
  private buf: Uint8Array;
  private view: DataView;
  length = 0;

  constructor(initial = 256) {
    this.buf = new Uint8Array(initial);
    this.view = new DataView(this.buf.buffer);
  }
  ensure(extra: number): void {
    if (this.length + extra <= this.buf.length) return;
    let cap = this.buf.length * 2;
    while (cap < this.length + extra) cap *= 2;
    const old = this.buf;
    this.buf = new Uint8Array(cap);
    this.buf.set(old);
    this.view = new DataView(this.buf.buffer);
  }
  writeByte(v: number): void { this.ensure(1); this.view.setUint8(this.length++, v & 0xff); }
  writeBytes(bytes: Uint8Array, off = 0, len = bytes.length - off): void {
    this.ensure(len);
    this.buf.set(bytes.subarray(off, off + len), this.length);
    this.length += len;
  }
  writeShort(v: number): void { this.ensure(2); this.view.setInt16(this.length, v); this.length += 2; }
  writeInt(v: number): void { this.ensure(4); this.view.setInt32(this.length, v); this.length += 4; }
  writeLong(v: bigint): void { this.ensure(8); this.view.setBigInt64(this.length, v); this.length += 8; }
  writeFloat(v: number): void { this.ensure(4); this.view.setFloat32(this.length, v); this.length += 4; }
  writeDouble(v: number): void { this.ensure(8); this.view.setFloat64(this.length, v); this.length += 8; }
  writeBool(v: boolean): void { this.writeByte(v ? 1 : 0); }

  // W26 (Issue 6 leftover, save-IO): Java arc Reads.b() returns a SIGNED
  // byte (-128..127; ByteBuffer.get()). The port returned getUint8 (0..255),
  // so on-disk -1 markers (0xFF) read back as 255 — e.g. PayloadRouter.read
  // (payloads.ts L1733, Java PayloadRouter.java L212) compares ctype === -1
  // for the null "sorted" marker: 255 !== -1 → ContentTypeAll[255] undefined
  // → "Cannot read properties of undefined (reading '-1')" — sector maps
  // with payload-routers (e.g. hidden/94.msav) failed to load entirely.
  // 1:1 fix: signed read. Positive values (0..127) are unaffected; readers
  // needing unsigned already use `& 0xff` (payloads.ts L2361 — that pattern
  // was written assuming signed b(), and becomes correct with this fix).
  readByte(): number { return this.view.getInt8(this._pos++); }
  /** W26: Java arc Reads.ub() equivalent — unsigned byte read (0..255). */
  readUByte(): number { return this.view.getUint8(this._pos++); }
  readBytes(len: number): Uint8Array { const out = this.buf.slice(this._pos, this._pos + len); this._pos += len; return out; }
  readShort(): number { const v = this.view.getInt16(this._pos); this._pos += 2; return v; }
  readUShort(): number { const v = this.view.getUint16(this._pos); this._pos += 2; return v; }
  readInt(): number { const v = this.view.getInt32(this._pos); this._pos += 4; return v; }
  readLong(): bigint { const v = this.view.getBigInt64(this._pos); this._pos += 8; return v; }
  readFloat(): number { const v = this.view.getFloat32(this._pos); this._pos += 4; return v; }
  readDouble(): number { const v = this.view.getFloat64(this._pos); this._pos += 8; return v; }
  readBool(): boolean { return this.readByte() !== 0; }

  private _pos = 0;
  get pos(): number { return this._pos; }
  set pos(p: number) { this._pos = p; }
  get bytes(): Uint8Array { return this.buf.subarray(0, this.length); }
  get buffer(): Uint8Array { return this.buf; }
  get remaining(): number { return this.length - this._pos; }
  reset(): void { this.length = 0; this._pos = 0; }
}

/** Modified UTF-8 (Java DataInput.readUTF). */
export function writeUTFBytes(out: ByteBuf, s: string): void {
  // compute utf length (Java DataOutput.writeUTF: +1 for U+0001..U+007F, +2 for U+0000 & U+0080..U+07FF, +3 for >=U+0800)
  let utflen = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x1 && c <= 0x7f) utflen += 1;
    else if (c >= 0x800) utflen += 3;
    else utflen += 2; // U+0000 and U+0080..U+07FF
  }
  out.writeShort(utflen);
  out.ensure(utflen);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x80 || c === 0) {
      if (c >= 0x800) {
        out.writeByte(0xe0 | ((c >> 12) & 0x0f));
        out.writeByte(0x80 | ((c >> 6) & 0x3f));
        out.writeByte(0x80 | (c & 0x3f));
      } else {
        out.writeByte(0xc0 | ((c >> 6) & 0x1f));
        out.writeByte(0x80 | (c & 0x3f));
      }
    } else {
      out.writeByte(c);
    }
  }
}

export function readUTFBytes(input: ByteBuf): string {
  const utflen = input.readUShort();
  const bytes = input.readBytes(utflen);
  let out = '';
  let i = 0;
  while (i < utflen) {
    const b = bytes[i++];
    if (b < 0x80) {
      out += String.fromCharCode(b);
    } else if ((b >> 5) === 6 && i < utflen) {
      out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i++] & 0x3f));
    } else if ((b >> 4) === 14 && i + 1 < utflen) {
      out += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
    } else {
      out += '\ufffd';
    }
  }
  return out;
}

/** arc Reads — convenience wrapper. */
export class Reads {
  constructor(public input: ByteBuf) {}
  b(): number { return this.input.readByte(); }
  /** Java arc Reads.ub() — UNSIGNED byte (0..255). W26: b() is now signed
   * 1:1 (Java ByteBuffer.get()); sites where Java reads ub() must call this
   * (entity typeid, legacy module ids, Point2-array len, teamType, PayloadSeq
   * content types, ItemTurret ammo) — see the W26 fix notes at each site. */
  ub(): number { return this.input.readUByte(); }
  s(): number { return this.input.readShort(); }
  i(): number { return this.input.readInt(); }
  l(): bigint { return this.input.readLong(); }
  f(): number { return this.input.readFloat(); }
  d(): number { return this.input.readDouble(); }
  bool(): boolean { return this.input.readBool(); }
  str(): string { return readUTFBytes(this.input); }
  bytes(len: number): Uint8Array { return this.input.readBytes(len); }
  get pos(): number { return this.input.pos; }
  get remaining(): number { return this.input.remaining; }
  /** -1 if EOF */
  checkEOF(): number { return this.input.remaining > 0 ? this.input.buffer[this.input.pos] : -1; }
}

/** arc Writes — convenience wrapper. */
export class Writes {
  constructor(public output: ByteBuf) {}
  b(v: number): void { this.output.writeByte(v); }
  s(v: number): void { this.output.writeShort(v); }
  i(v: number): void { this.output.writeInt(v); }
  l(v: bigint): void { this.output.writeLong(v); }
  f(v: number): void { this.output.writeFloat(v); }
  d(v: number): void { this.output.writeDouble(v); }
  bool(v: boolean): void { this.output.writeBool(v); }
  str(v: string): void { writeUTFBytes(this.output, v); }
  bytes(v: Uint8Array): void { this.output.writeBytes(v); }
}

/** java.util.zip.CRC32 port. */
export class CRC32 {
  private static table: Uint32Array | null = null;
  private crc = 0xffffffff;
  private static makeTable(): Uint32Array {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  }
  update(data: Uint8Array, off = 0, len = data.length - off): void {
    if (!CRC32.table) CRC32.table = CRC32.makeTable();
    let c = this.crc;
    for (let i = 0; i < len; i++) c = CRC32.table[(c ^ data[off + i]) & 0xff] ^ (c >>> 8);
    this.crc = c;
  }
  getValue(): number { return (this.crc ^ 0xffffffff) >>> 0; }
  reset(): void { this.crc = 0xffffffff; }
}

/** SHA-256 via WebCrypto (async). */
export async function sha256(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data.buffer as ArrayBuffer);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Base64 (RFC 4648, standard alphabet) — port of arc.util.io.Base64Coder usage. */
export function base64Encode(bytes: Uint8Array): string {
  let out = '';
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2];
    out += chars[b0 >> 2];
    out += chars[((b0 & 3) << 4) | ((b1 ?? 0) >> 4)];
    out += b1 === undefined ? '=' : chars[((b1 & 15) << 2) | ((b2 ?? 0) >> 6)];
    out += b2 === undefined ? '=' : chars[b2 & 63];
  }
  return out;
}

export function base64Decode(s: string): Uint8Array {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor(clean.length * 3 / 4));
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = chars.indexOf(clean[i]), c1 = chars.indexOf(clean[i + 1]);
    const c2 = chars.indexOf(clean[i + 2]), c3 = chars.indexOf(clean[i + 3]);
    out[p++] = (c0 << 2) | (c1 >> 4);
    if (c2 >= 0) { out[p++] = ((c1 & 15) << 4) | (c2 >> 2); if (c3 >= 0) out[p++] = ((c2 & 3) << 6) | c3; }
  }
  return out.subarray(0, p);
}
