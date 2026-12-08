// W15-F10 harness 2: zip + settings.bin round-trip (verbatim copies of the
// dialogs.ts helpers — verifies container math, CRC, inflateRaw method-8 path,
// and arc settings.bin write/read symmetry).
import { ByteBuf, CRC32, writeUTFBytes, readUTFBytes, base64Encode } from '../../src/game/arc/util/io';
import { inflateRaw } from '../../src/game/arc/util/inflate';
import { deflateRawSync } from 'node:zlib';

interface ZipEntry { name: string; data: Uint8Array }

// (verbatim copy of the dialogs.ts LeWriter — ZIP is little-endian)
class LeWriter {
  private buf = new Uint8Array(1024);
  private view = new DataView(this.buf.buffer);
  length = 0;

  private ensure(extra: number): void {
    if (this.length + extra <= this.buf.length) return;
    let cap = this.buf.length * 2;
    while (cap < this.length + extra) cap *= 2;
    const old = this.buf;
    this.buf = new Uint8Array(cap);
    this.buf.set(old);
    this.view = new DataView(this.buf.buffer);
  }

  u16(v: number): void { this.ensure(2); this.view.setUint16(this.length, v, true); this.length += 2; }
  u32(v: number): void { this.ensure(4); this.view.setUint32(this.length, v, true); this.length += 4; }
  bytes(b: Uint8Array): void { this.ensure(b.length); this.buf.set(b, this.length); this.length += b.length; }

  out(): Uint8Array { return this.buf.slice(0, this.length); }
}

function zipCreate(entries: ZipEntry[]): Uint8Array {
  const out = new LeWriter();
  const central = new LeWriter();
  const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
  for (const entry of entries) {
    const name = enc(entry.name);
    const crc = new CRC32();
    crc.update(entry.data);
    const crcVal = crc.getValue();
    const offset = out.length;
    out.u32(0x04034b50); out.u16(20); out.u16(0); out.u16(0);
    out.u16(0); out.u16(0);
    out.u32(crcVal); out.u32(entry.data.length); out.u32(entry.data.length);
    out.u16(name.length); out.u16(0); out.bytes(name); out.bytes(entry.data);
    central.u32(0x02014b50); central.u16(20); central.u16(20);
    central.u16(0); central.u16(0); central.u16(0); central.u16(0);
    central.u32(crcVal); central.u32(entry.data.length); central.u32(entry.data.length);
    central.u16(name.length); central.u16(0); central.u16(0);
    central.u16(0); central.u16(0); central.u32(0);
    central.u32(offset); central.bytes(name);
  }
  const cdOffset = out.length;
  const cdBytes = central.out();
  out.bytes(cdBytes);
  out.u32(0x06054b50); out.u16(0); out.u16(0);
  out.u16(entries.length); out.u16(entries.length);
  out.u32(cdBytes.length); out.u32(cdOffset); out.u16(0);
  return out.out();
}

function zipParse(data: Uint8Array): ZipEntry[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let eocd = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zip: end of central directory not found');
  const count = view.getUint16(eocd + 10, true);
  let ptr = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) throw new Error('zip: bad central record');
    const method = view.getUint16(ptr + 10, true);
    const csize = view.getUint32(ptr + 20, true);
    const nlen = view.getUint16(ptr + 28, true);
    const elen = view.getUint16(ptr + 30, true);
    const clen = view.getUint16(ptr + 32, true);
    const lho = view.getUint32(ptr + 42, true);
    const name = dec.decode(data.subarray(ptr + 46, ptr + 46 + nlen));
    ptr += 46 + nlen + elen + clen;
    if (name.endsWith('/')) continue;
    const lnlen = view.getUint16(lho + 26, true);
    const lelen = view.getUint16(lho + 28, true);
    const dataStart = lho + 30 + lnlen + lelen;
    let bytes: Uint8Array;
    if (method === 0) {
      bytes = data.slice(dataStart, dataStart + csize);
    } else if (method === 8) {
      bytes = inflateRaw(data, dataStart, csize)[0];
    } else {
      throw new Error(`zip: unsupported method ${method}`);
    }
    out.push({ name, data: bytes });
  }
  return out;
}

const SETTINGS_BIN_TYPES = { bool: 0, int: 1, long: 2, float: 3, string: 4, binary: 5 } as const;

function settingsBinWrite(values: Record<string, unknown>): Uint8Array {
  const out = new ByteBuf(1024);
  const keys = Object.keys(values);
  out.writeInt(keys.length);
  for (const key of keys) {
    writeUTFBytes(out, key);
    const value = values[key];
    if (typeof value === 'boolean') {
      out.writeByte(SETTINGS_BIN_TYPES.bool); out.writeBool(value);
    } else if (typeof value === 'number') {
      if (Number.isInteger(value)) { out.writeByte(SETTINGS_BIN_TYPES.int); out.writeInt(value); }
      else { out.writeByte(SETTINGS_BIN_TYPES.float); out.writeFloat(value); }
    } else if (typeof value === 'string') {
      out.writeByte(SETTINGS_BIN_TYPES.string); writeUTFBytes(out, value);
    } else {
      out.writeByte(SETTINGS_BIN_TYPES.string); writeUTFBytes(out, JSON.stringify(value));
    }
  }
  return out.bytes.slice();
}

function settingsBinRead(data: Uint8Array): Record<string, unknown> | null {
  const buf = new ByteBuf(data.length);
  buf.writeBytes(data);
  try {
    const count = buf.readInt();
    const out: Record<string, unknown> = {};
    for (let i = 0; i < count; i++) {
      const key = readUTFBytes(buf);
      const type = buf.readByte();
      switch (type) {
        case SETTINGS_BIN_TYPES.bool: out[key] = buf.readBool(); break;
        case SETTINGS_BIN_TYPES.int: out[key] = buf.readInt(); break;
        case SETTINGS_BIN_TYPES.long: out[key] = Number(buf.readLong()); break;
        case SETTINGS_BIN_TYPES.float: out[key] = buf.readFloat(); break;
        case SETTINGS_BIN_TYPES.string: out[key] = readUTFBytes(buf); break;
        case SETTINGS_BIN_TYPES.binary: { const len = buf.readInt(); out[key] = base64Encode(buf.readBytes(len)); break; }
        default: return null;
      }
    }
    return out;
  } catch { return null; }
}

// ---- tests ----
const entries: ZipEntry[] = [
  { name: 'settings.bin', data: settingsBinWrite({ name: 'Fork', wave: 12, vol: 0.5, ok: true, list: [1, 2, 3] }) },
  { name: 'maps/我的地图.msav', data: new Uint8Array([1, 2, 3, 4, 5]) },
  { name: 'saves/x.msav', data: new Uint8Array(1000).map((_, i) => i & 0xff) },
];
const zip = zipCreate(entries);
console.log('zip bytes:', zip.length);
const parsed = zipParse(zip);
console.log('parsed:', parsed.map((e) => `${e.name}(${e.data.length})`).join(', '));
if (parsed.length !== 3) throw new Error('entry count mismatch');
if (Buffer.compare(Buffer.from(parsed[1].data), Buffer.from(entries[1].data)) !== 0) throw new Error('cjk name data mismatch');
if (parsed[2].data.length !== 1000 || parsed[2].data[999] !== (999 & 0xff)) throw new Error('large entry mismatch');
const back = settingsBinRead(parsed[0].data)!;
console.log('settings roundtrip:', JSON.stringify(back));
if (back.name !== 'Fork' || back.wave !== 12 || back.ok !== true || back.list !== '[1,2,3]') throw new Error('settings mismatch');
if (Math.abs((back.vol as number) - 0.5) > 1e-6) throw new Error('float mismatch');

// method-8 (deflate) path: hand-build a zip with a deflateRaw entry (what a
// vanilla DESKTOP export would contain)
function buildDeflatedZip(name: string, raw: Uint8Array): Uint8Array {
  const comp = new Uint8Array(deflateRawSync(Buffer.from(raw)));
  const crc = new CRC32(); crc.update(raw);
  const n = new TextEncoder().encode(name);
  const out = new LeWriter();
  const offset = 0;
  out.u32(0x04034b50); out.u16(20); out.u16(0); out.u16(8);
  out.u16(0); out.u16(0);
  out.u32(crc.getValue()); out.u32(comp.length); out.u32(raw.length);
  out.u16(n.length); out.u16(0); out.bytes(n); out.bytes(comp);
  const central = new LeWriter();
  central.u32(0x02014b50); central.u16(20); central.u16(20);
  central.u16(0); central.u16(8); central.u16(0); central.u16(0);
  central.u32(crc.getValue()); central.u32(comp.length); central.u32(raw.length);
  central.u16(n.length); central.u16(0); central.u16(0);
  central.u16(0); central.u16(0); central.u32(0);
  central.u32(offset); central.bytes(n);
  const cdOffset = out.length;
  const cdBytes = central.out();
  out.bytes(cdBytes);
  out.u32(0x06054b50); out.u16(0); out.u16(0);
  out.u16(1); out.u16(1);
  out.u32(cdBytes.length); out.u32(cdOffset); out.u16(0);
  return out.out();
}
const rawSave = new Uint8Array(5000).map((_, i) => (i * 7) & 0xff);
const dz = zipParse(buildDeflatedZip('saves/deflated.msav', rawSave));
if (dz.length !== 1 || dz[0].name !== 'saves/deflated.msav' || dz[0].data.length !== 5000) throw new Error('deflate parse mismatch');
for (let i = 0; i < 5000; i++) if (dz[0].data[i] !== rawSave[i]) throw new Error('deflate data mismatch at ' + i);
console.log('deflate entry OK (desktop-export import path)');

console.log('HARNESS 2 PASS');
