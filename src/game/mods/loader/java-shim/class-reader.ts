/**
 * class-reader.ts — full .class parser feeding the JVM interpreter (W27-B4).
 *
 * Companion to class-scanner.ts (W23-G): the scanner is a diagnostics-only
 * structural pass — constant-pool skim + declared method names — and it
 * explicitly never executes anything. This reader goes one step further and
 * materializes everything the interpreter (jvm-interpreter.ts) needs to
 * EXECUTE a method:
 * - the whole constant pool as tagged entries (ints, longs, strings, refs)
 * - method descriptors + Code attributes (bytecode bytes, max_stack/max_locals)
 * - static field ConstantValue constants + the BootstrapMethods table
 *   (required by javac-9+ invokedynamic string concatenation)
 *
 * Conventions reused from class-scanner.ts: CAFEBABE magic check, modified-UTF-8
 * decoding, classFileJavaVersion naming, and the two-phase constant-pool
 * resolution (javac emits forward references to Utf8 constants).
 */

import { classFileJavaVersion } from './class-scanner';

/** One resolved constant-pool entry (JVM spec §4.4); strings already decoded. */
export type CpEntry =
  | { tag: 1; utf8: string }
  | { tag: 3; int: number }
  | { tag: 4; float: number }
  | { tag: 5; long: bigint }
  | { tag: 6; double: number }
  | { tag: 7; className: string }
  | { tag: 8; value: string }
  | { tag: 9 | 10 | 11; className: string; name: string; descriptor: string }
  | { tag: 12; name: string; descriptor: string }
  | { tag: 15; handleKind: number; className: string; name: string; descriptor: string }
  | { tag: 16; descriptor: string }
  | { tag: 17 | 18; bootstrapIndex: number; name: string; descriptor: string }
  | { tag: 19 | 20; className: string };

/** Code attribute of one method — the raw instruction stream to interpret. */
export interface JvmCode {
  maxStack: number;
  maxLocals: number;
  /** instruction bytes (shared view into the class-file buffer). */
  code: Uint8Array;
}

/** One declared method; `code === null` for abstract / native methods. */
export interface JvmMethod {
  name: string;
  descriptor: string;
  access: number;
  code: JvmCode | null;
}

/** One declared field; `constantValue` is the compile-time `static final` value. */
export interface JvmFieldInfo {
  name: string;
  descriptor: string;
  access: number;
  constantValue: number | bigint | string | null;
}

/** One BootstrapMethods entry (JVM spec §4.7.23): raw constant-pool indices. */
export interface JvmBootstrap {
  methodRef: number;
  args: number[];
}

/** Full parsed class, ready to hand to JvmInterpreter. */
export interface JvmClass {
  path: string;
  major: number;
  minor: number;
  javaVersion: string;
  /** internal name with slashes, e.g. "shimtest/ShimTestMod". */
  name: string;
  superName: string | null;
  interfaces: string[];
  fields: JvmFieldInfo[];
  methods: JvmMethod[];
  bootstrapMethods: JvmBootstrap[];
  /** constant pool, slots 1..count-1 (long/double leave a `null` hole). */
  cp: (CpEntry | null)[];
}

/** Constant-pool fixed payload sizes in bytes (JVM spec §4.4), scanner's table. */
const TAG_SIZE: Record<number, number> = {
  3: 4, 4: 4, 5: 8, 6: 8, 7: 2, 8: 2, 9: 4, 10: 4, 11: 4, 12: 4,
  15: 3, 16: 2, 17: 4, 18: 4, 19: 2, 20: 2,
};

/** Decodes JVM "modified UTF-8" (≈ plain UTF-8 for our PoC strings). */
function decodeUtf8(bytes: Uint8Array): string {
  let ascii = true;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i]! >= 0x80) { ascii = false; break; }
  }
  if (ascii) return String.fromCharCode(...bytes);
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return '';
  }
}

/** Builds a signed 64-bit BigInt from two big-endian u4 halves. */
function i64FromHalves(hi: number, lo: number): bigint {
  return BigInt.asIntN(64, (BigInt(hi) << 32n) | BigInt(lo));
}

/**
 * Parses one .class file completely (single pass + constant-pool resolution).
 * Throws a plain Error on any structural damage — callers decide severity.
 */
export function readClassFile(bytes: Uint8Array, path = '(memory)'): JvmClass {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 10) throw new Error(`class ${path}: truncated header`);
  if (view.getUint32(0, false) !== 0xcafebabe) {
    throw new Error(`class ${path}: bad magic (expected 0xCAFEBABE)`);
  }
  const minor = view.getUint16(4, false);
  const major = view.getUint16(6, false);

  // ---- constant pool (phase 1: read; phase 2: resolve forward refs) ----
  const cpCount = view.getUint16(8, false);
  const cp: (CpEntry | null)[] = new Array(cpCount).fill(null);
  interface Pending { slot: number; tag: number; a: number; b: number }
  const pending: Pending[] = [];
  let p = 10;
  for (let i = 1; i < cpCount; i++) {
    const tag = bytes[p];
    if (tag === undefined) throw new Error(`class ${path}: constant pool #${i} out of bounds`);
    p++;
    switch (tag) {
      case 1: {
        const len = view.getUint16(p, false);
        p += 2;
        if (p + len > bytes.length) throw new Error(`class ${path}: utf8 #${i} overruns buffer`);
        cp[i] = { tag: 1, utf8: decodeUtf8(bytes.subarray(p, p + len)) };
        p += len;
        break;
      }
      case 3: cp[i] = { tag: 3, int: view.getInt32(p, false) }; p += 4; break;
      case 4: cp[i] = { tag: 4, float: view.getFloat32(p, false) }; p += 4; break;
      case 5: cp[i] = { tag: 5, long: i64FromHalves(view.getUint32(p, false), view.getUint32(p + 4, false)) }; p += 8; break;
      case 6: cp[i] = { tag: 6, double: view.getFloat64(p, false) }; p += 8; break;
      case 7: case 8: case 16: case 19: case 20:
        pending.push({ slot: i, tag, a: view.getUint16(p, false), b: 0 });
        p += 2;
        break;
      case 9: case 10: case 11: case 12: case 17: case 18:
        pending.push({ slot: i, tag, a: view.getUint16(p, false), b: view.getUint16(p + 2, false) });
        p += 4;
        break;
      case 15:
        pending.push({ slot: i, tag, a: bytes[p]!, b: view.getUint16(p + 1, false) });
        p += 3;
        break;
      default: {
        const size = TAG_SIZE[tag];
        if (size === undefined) throw new Error(`class ${path}: unknown constant tag ${tag}`);
        throw new Error(`class ${path}: unhandled constant tag ${tag}`);
      }
    }
    if (tag === 5 || tag === 6) i++; // long/double occupy two slots (second stays null)
  }

  /** Reads pool slot `idx` as a Utf8 — throws anything else. */
  const utf8 = (idx: number): string => {
    const e = cp[idx];
    if (e == null || e.tag !== 1) throw new Error(`class ${path}: pool #${idx} is not Utf8`);
    return e.utf8;
  };
  /** Resolves a CONSTANT_Class slot to its class-name string. */
  const classNameOf = (idx: number): string => {
    const e = cp[idx];
    if (e == null || e.tag !== 7) throw new Error(`class ${path}: pool #${idx} is not Class`);
    return e.className;
  };
  // Three-pass resolve (W27-B5 integration fix): javac emits FORWARD refs —
  // e.g. `#1 Methodref -> #2 Class + #3 NameAndType` with #1 < #3 — so a
  // single in-order pass resolves #1 before #3 exists and throws
  // "pool #3 is not NameAndType". Pass 1 resolves Utf8-only entries
  // (Class/String/Nat/MethodType/Module/Package, any order); pass 2 resolves
  // composite refs (field/method/interface-method + dynamic) which point at
  // Class + NameAndType; pass 3 resolves MethodHandles which point at the
  // composite refs of pass 2.
  const PASS_TAGS: readonly number[][] = [[7, 8, 12, 16, 19, 20], [9, 10, 11, 17, 18], [15]];
  for (const wanted of PASS_TAGS) {
    for (const { slot, tag, a, b } of pending) {
      if (!wanted.includes(tag)) continue;
      switch (tag) {
        case 7: cp[slot] = { tag: 7, className: utf8(a) }; break;
        case 8: cp[slot] = { tag: 8, value: utf8(a) }; break;
        case 9: case 10: case 11: {
          const nat = cp[b];
          if (nat == null || nat.tag !== 12) throw new Error(`class ${path}: pool #${b} is not NameAndType`);
          cp[slot] = { tag, className: classNameOf(a), name: nat.name, descriptor: nat.descriptor };
          break;
        }
        case 12: cp[slot] = { tag: 12, name: utf8(a), descriptor: utf8(b) }; break;
        case 15: {
          const ref = cp[b];
          if (ref == null || ref.tag < 9 || ref.tag > 11) {
            throw new Error(`class ${path}: MethodHandle #${slot} points at a non-ref constant`);
          }
          // tag-checked above: Fieldref/Methodref/InterfaceMethodref (W27-B5:
          // typed Extract so tsc sees name/descriptor — 19/20 lack them).
          const r = ref as Extract<CpEntry, { tag: 9 | 10 | 11 }>;
          cp[slot] = { tag: 15, handleKind: a, className: r.className, name: r.name, descriptor: r.descriptor };
          break;
        }
        case 16: cp[slot] = { tag: 16, descriptor: utf8(a) }; break;
        case 17: case 18: {
          const nat = cp[b];
          if (nat == null || nat.tag !== 12) throw new Error(`class ${path}: pool #${b} is not NameAndType`);
          cp[slot] = { tag, bootstrapIndex: a, name: nat.name, descriptor: nat.descriptor };
          break;
        }
        case 19: case 20: cp[slot] = { tag: tag as 19 | 20, className: utf8(a) }; break;
      }
    }
  }

  // ---- access / this / super / interfaces ----
  p += 2; // access_flags
  const name = classNameOf(view.getUint16(p, false)); p += 2;
  const superIdx = view.getUint16(p, false); p += 2;
  const superName = superIdx === 0 ? null : classNameOf(superIdx);
  const interfaces: string[] = [];
  const ifCount = view.getUint16(p, false); p += 2;
  for (let i = 0; i < ifCount; i++) {
    interfaces.push(classNameOf(view.getUint16(p, false)));
    p += 2;
  }

  // ---- fields (keep ConstantValue) + methods (keep Code) + class attrs ----
  const readFields = (): JvmFieldInfo[] => {
    const count = view.getUint16(p, false); p += 2;
    const fields: JvmFieldInfo[] = [];
    for (let i = 0; i < count; i++) {
      const access = view.getUint16(p, false); p += 2;
      const fname = utf8(view.getUint16(p, false)); p += 2;
      const fdesc = utf8(view.getUint16(p, false)); p += 2;
      let constantValue: JvmFieldInfo['constantValue'] = null;
      p = walkAttributes(p, (attrName, payload, len) => {
        if (attrName === 'ConstantValue') {
          const e = cp[view.getUint16(payload, false)];
          if (e == null || len < 2) return;
          if (e.tag === 3) constantValue = e.int;
          else if (e.tag === 5) constantValue = e.long;
          else if (e.tag === 8) constantValue = e.value;
        }
      });
      fields.push({ name: fname, descriptor: fdesc, access, constantValue });
    }
    return fields;
  };
  const readMethods = (): JvmMethod[] => {
    const count = view.getUint16(p, false); p += 2;
    const methods: JvmMethod[] = [];
    for (let i = 0; i < count; i++) {
      const access = view.getUint16(p, false); p += 2;
      const mname = utf8(view.getUint16(p, false)); p += 2;
      const mdesc = utf8(view.getUint16(p, false)); p += 2;
      let code: JvmCode | null = null;
      p = walkAttributes(p, (attrName, payload, len) => {
        if (attrName !== 'Code' || code != null) return;
        const maxStack = view.getUint16(payload, false);
        const maxLocals = view.getUint16(payload + 2, false);
        const codeLen = view.getUint32(payload + 4, false);
        const start = payload + 8;
        if (start + codeLen > bytes.length) {
          throw new Error(`class ${path}: Code of ${mname} overruns buffer`);
        }
        code = { maxStack, maxLocals, code: bytes.subarray(start, start + codeLen) };
      });
      methods.push({ name: mname, descriptor: mdesc, access, code });
    }
    return methods;
  };
  /** Walks one attribute table; `visit(name, payloadPos, payloadLen)` per entry. */
  function walkAttributes(from: number, visit: (name: string, payload: number, len: number) => void): number {
    const count = view.getUint16(from, false);
    let q = from + 2;
    for (let i = 0; i < count; i++) {
      const attrName = utf8(view.getUint16(q, false));
      const len = view.getUint32(q + 2, false);
      if (q + 6 + len > bytes.length) throw new Error(`class ${path}: attribute ${attrName} overruns buffer`);
      visit(attrName, q + 6, len);
      q += 6 + len;
    }
    return q;
  }

  const fields = readFields();
  const methods = readMethods();
  const bootstrapMethods: JvmBootstrap[] = [];
  walkAttributes(p, (attrName, payload) => {
    if (attrName !== 'BootstrapMethods') return;
    const num = view.getUint16(payload, false);
    let q = payload + 2;
    for (let i = 0; i < num; i++) {
      const methodRef = view.getUint16(q, false);
      const argc = view.getUint16(q + 2, false);
      const args: number[] = [];
      for (let k = 0; k < argc; k++) args.push(view.getUint16(q + 4 + k * 2, false));
      q += 4 + argc * 2;
      bootstrapMethods.push({ methodRef, args });
    }
  });

  return {
    path, major, minor, javaVersion: classFileJavaVersion(major),
    name, superName, interfaces, fields, methods, bootstrapMethods, cp,
  };
}

/** Convenience: parses a class buffer, mapping it by its own internal name. */
export function readClassEntry(bytes: Uint8Array, path = '(memory)'): [string, JvmClass] {
  const cls = readClassFile(bytes, path);
  return [cls.name, cls];
}
