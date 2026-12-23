/**
 * class-scanner.ts — JVM .class file static analysis (Java shim, W23-G).
 *
 * NEVER EXECUTES BYTECODE. This is a read-only structural parser of the
 * class file format (JVM spec §4) used for diagnostics:
 * - magic 0xCAFEBABE + class-file version (→ JDK the mod was built with)
 * - constant pool: UTF8 constants, string literals, class references
 * - this/super class + interfaces (is it a mindustry.mod.Mod subclass?)
 * - declared method names (→ which Mod lifecycle hooks are overridden)
 *
 * Java reference: the desktop game does the equivalent work with real
 * classloading (Mods.loadMod L1189-1204: platform.loadJar → Class.forName
 * → getDeclaredConstructor().newInstance()). The web port cannot (no JVM
 * in the browser): this scanner replaces the *observation* part of class
 * loading only, and the shim reports the missing *execution* part.
 */

/** Result of scanning one .class entry. */
export interface ClassScan {
  /** zip entry path, e.g. "shimtest/ShimTestMod.class" */
  path: string;
  /** magic was 0xCAFEBABE and the structure parsed fully */
  valid: boolean;
  /** parse error when valid=false */
  error: string | null;
  /** class file major version (e.g. 65) */
  major: number;
  /** class file minor version */
  minor: number;
  /** human JDK name for the class file version, e.g. "Java 21" */
  javaVersion: string;
  /** internal name, e.g. "shimtest/ShimTestMod" (slashes) */
  thisClass: string | null;
  /** internal name of the superclass, e.g. "mindustry/mod/Mod" */
  superClass: string | null;
  /** interfaces implemented (internal names) */
  interfaces: string[];
  /** names of methods declared BY THIS class (includes <init>) */
  methodNames: string[];
  /** CONSTANT_String literal values (what the code prints/registers) */
  stringLiterals: string[];
  /** mindustry/arc class references found in the constant pool */
  gameReferences: string[];
  /** all referenced classes (CONSTANT_Class), internal names */
  referencedClasses: string[];
}

/** class-file major version → JDK release (JVM spec, table 4.1-A). */
export function classFileJavaVersion(major: number): string {
  const named: Record<number, string> = {
    45: 'Java 1.1', 46: 'Java 1.2', 47: 'Java 1.3', 48: 'Java 1.4', 49: 'Java 5',
    50: 'Java 6', 51: 'Java 7', 52: 'Java 8', 53: 'Java 9', 54: 'Java 10',
    55: 'Java 11', 56: 'Java 12', 57: 'Java 13', 58: 'Java 14', 59: 'Java 15',
    60: 'Java 16', 61: 'Java 17', 62: 'Java 18', 63: 'Java 19', 64: 'Java 20',
    65: 'Java 21', 66: 'Java 22',
  };
  return named[major] ?? `unknown (major ${major})`;
}

/** Decodes JVM "modified UTF-8" (≈ plain UTF-8 for diagnostic strings). */
function decodeModifiedUtf8(bytes: Uint8Array): string {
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

/** Constant-pool fixed payload sizes in bytes (JVM spec §4.4). */
const TAG_SIZE: Record<number, number> = {
  3: 4, 4: 4, // Integer / Float
  5: 8, 6: 8, // Long / Double (occupy TWO slots)
  7: 2, 8: 2, // Class / String
  9: 4, 10: 4, 11: 4, // Field/Method/InterfaceMethodref
  12: 4, // NameAndType
  15: 3, // MethodHandle
  16: 2, // MethodType
  17: 4, 18: 4, // Dynamic / InvokeDynamic
  19: 2, 20: 2, // Module / Package
};

/**
 * Parses one .class file buffer in a single pass. Throws on structural
 * damage; callers turn exceptions into ClassScan { valid: false }.
 */
export function scanClassFile(bytes: Uint8Array, path: string): ClassScan {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 10) throw new Error('class: truncated header');
  if (view.getUint32(0, false) !== 0xcafebabe) {
    throw new Error('class: bad magic (expected 0xCAFEBABE)');
  }

  const minor = view.getUint16(4, false);
  const major = view.getUint16(6, false);

  // ---- constant pool ----
  // Two-phase resolution: javac emits Class/String entries that may point
  // FORWARD to Utf8 constants not yet parsed, so indices are collected
  // first (classIdx/stringIdx) and resolved after the whole pool is read.
  const cpCount = view.getUint16(8, false);
  const utf8s: (string | null)[] = new Array(cpCount).fill(null);
  const classIdx: (number | null)[] = new Array(cpCount).fill(null);
  const stringIdx: (number | null)[] = new Array(cpCount).fill(null);
  let p = 10;
  for (let i = 1; i < cpCount; i++) {
    const tag = bytes[p];
    if (tag === undefined) throw new Error(`class: constant pool #${i} out of bounds`);
    p++;
    if (tag === 1) {
      const len = view.getUint16(p, false);
      p += 2;
      if (p + len > bytes.length) throw new Error(`class: utf8 #${i} overruns buffer`);
      utf8s[i] = decodeModifiedUtf8(bytes.subarray(p, p + len));
      p += len;
    } else if (tag === 7) {
      classIdx[i] = view.getUint16(p, false);
      p += 2;
    } else if (tag === 8) {
      stringIdx[i] = view.getUint16(p, false);
      p += 2;
    } else {
      const size = TAG_SIZE[tag];
      if (size === undefined) throw new Error(`class: unknown constant tag ${tag}`);
      p += size;
      if (tag === 5 || tag === 6) i++; // long/double take the next slot too
    }
  }
  const classNames: (string | null)[] = classIdx.map((idx) => (idx == null ? null : utf8s[idx] ?? null));
  const stringConsts: (string | null)[] = stringIdx.map((idx) => (idx == null ? null : utf8s[idx] ?? null));

  // ---- access / this / super / interfaces ----
  p += 2; // access_flags (not surfaced)
  const thisClass = classNames[view.getUint16(p, false)] ?? null; p += 2;
  const superIdx = view.getUint16(p, false); p += 2;
  const superClass = superIdx === 0 ? null : (classNames[superIdx] ?? null);
  const interfaces: string[] = [];
  const ifCount = view.getUint16(p, false); p += 2;
  for (let i = 0; i < ifCount; i++) {
    const name = classNames[view.getUint16(p, false)];
    if (name != null) interfaces.push(name);
    p += 2;
  }

  // ---- fields (skipped structurally) ----
  p = skipMemberList(view, p);

  // ---- methods: collect declared names ----
  const methodNames: string[] = [];
  const mCount = view.getUint16(p, false); p += 2;
  for (let i = 0; i < mCount; i++) {
    p += 2; // access_flags
    const name = utf8s[view.getUint16(p, false)] ?? null; p += 2;
    p += 2; // descriptor_index
    if (name != null) methodNames.push(name);
    p = skipAttributes(view, p);
  }

  // ---- diagnostics extraction ----
  const stringLiterals: string[] = [];
  for (const s of stringConsts) if (s != null && s.length > 0) stringLiterals.push(s);
  const referencedClasses: string[] = [];
  for (const c of classNames) if (c != null && c.length > 0) referencedClasses.push(c);
  const gameReferences = referencedClasses.filter(
    (ref) => ref === 'mindustry/mod/Mod' || ref === 'mindustry/mod/Plugin'
      || ref.startsWith('mindustry/') || ref.startsWith('arc/'),
  );

  return {
    path, valid: true, error: null,
    major, minor, javaVersion: classFileJavaVersion(major),
    thisClass, superClass, interfaces, methodNames,
    stringLiterals, gameReferences, referencedClasses,
  };
}

/** Jumps one member_info list (fields OR methods) — returns position after it. */
function skipMemberList(view: DataView, p: number): number {
  const count = view.getUint16(p, false); p += 2;
  for (let i = 0; i < count; i++) {
    p += 6; // access_flags + name_index + descriptor_index
    p = skipAttributes(view, p);
  }
  return p;
}

/** Jumps one attributes table (u2 count, then 6-byte heads + payloads). */
function skipAttributes(view: DataView, p: number): number {
  const count = view.getUint16(p, false); p += 2;
  for (let i = 0; i < count; i++) {
    p += 2; // attribute_name_index
    const length = view.getUint32(p, false); // attribute_length (u4)
    p += 4 + length;
  }
  return p;
}

/**
 * Scans bytes that only MIGHT be a .class file (zip entry ending .class):
 * structural failures come back as { valid: false } instead of throwing.
 */
export function tryScanClassFile(bytes: Uint8Array, path: string): ClassScan {
  try {
    return scanClassFile(bytes, path);
  } catch (e) {
    return {
      path, valid: false, error: e instanceof Error ? e.message : String(e),
      major: 0, minor: 0, javaVersion: '(unparsed)',
      thisClass: null, superClass: null, interfaces: [], methodNames: [],
      stringLiterals: [], gameReferences: [], referencedClasses: [],
    };
  }
}
