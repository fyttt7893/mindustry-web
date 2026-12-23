/**
 * jvm-interpreter.ts — minimal JVM bytecode interpreter (W27-B4 PoC).
 *
 * Executes the "simple Java logic" instruction subset directly in TypeScript:
 * int/long arithmetic (with true 32/64-bit wrap semantics), locals + operand
 * stack per method frame, control flow, object creation with instance fields,
 * virtual/static/interface/special dispatch across the loaded class set, and
 * int/reference arrays. Java library calls (System.out.println, Math.*) are
 * bridged to registered JS stubs via `JvmHost`; `invokedynamic` is supported
 * for javac-9+ StringConcatFactory string concatenation (the code shape javac
 * emits for `"a" + x`).
 *
 * This module is a deliberately bounded PoC, NOT a JVM:
 * - no exception tables (try/catch/athrow), no floats/doubles, no wide,
 *   multianewarray, jsr/ret, no reflection — those opcodes fail loudly.
 * - a global step budget + call-depth budget stop runaway loops/recursion.
 * - it is a PURE module: no DOM, no game imports — W27-B5 wires it into the
 *   mod loading chain; W27-B2's Class simulation can plug in via JvmHost
 *   (instantiate/getStaticField/callNative) instead of the default stubs.
 *
 * Class bytes come from class-reader.ts (W23-G's class-scanner stays the
 * diagnostics-only pass; this module never touches it).
 */

import { readClassFile, type CpEntry, type JvmClass, type JvmMethod } from './class-reader';

// ---------------------------------------------------------------------------
// value model
// ---------------------------------------------------------------------------

/** Marker occupying the second operand-stack/local slot of a long. */
export const CAT2_TOP = Symbol('jvm/cat2-top');
export type Cat2Top = typeof CAT2_TOP;

/** A heap object. Host-native handles (e.g. System.out) are objects too. */
export interface JavaObjectRef {
  /** internal class name with slashes, e.g. "shimtest/Mod" */
  readonly jclass: string;
  /** instance fields, keyed `name:descriptor`. */
  fields: Map<string, JValue>;
  /** host-native identity, e.g. "stdout" — lets JvmHost recognize its own objects. */
  nativeHandle?: string;
  /** class-literal mirror target when produced by `ldc <Class>`. */
  mirror?: string;
  /** object identity, used for toString-ish output only. */
  readonly id: number;
}

/** A one-dimensional array. */
export interface JavaArrayRef {
  atype: 'boolean' | 'char' | 'float' | 'double' | 'byte' | 'short' | 'int' | 'long' | 'ref';
  length: number;
  elems: JValue[];
  /** object identity, used for toString-ish output only. */
  readonly id: number;
}

/** Any runtime value: int (number), long (bigint), String (JS string), ref, or a cat-2 filler slot. */
export type JValue = number | bigint | string | JavaObjectRef | JavaArrayRef | Cat2Top | null;

/** Type guard: object ref. */
export function isJavaObject(v: JValue): v is JavaObjectRef {
  return typeof v === 'object' && v !== null && 'jclass' in v && 'fields' in v;
}
/** Type guard: array ref. */
export function isJavaArray(v: JValue): v is JavaArrayRef {
  return typeof v === 'object' && v !== null && 'atype' in v && 'elems' in v;
}

let nextObjectId = 1;

/** Allocates a plain Java object shell (fields empty) — host/stub object factory. */
export function makeJavaObject(jclass: string, nativeHandle?: string): JavaObjectRef {
  return { jclass, fields: new Map(), nativeHandle, id: nextObjectId++ };
}

/** Java `toString`-ish rendering of a runtime value (for println stubs). */
export function jValueToString(v: JValue): string {
  if (v === null) return 'null';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'bigint') return String(v);
  if (isJavaObject(v)) return `${v.jclass.replaceAll('/', '.')}@${(v.id >>> 0).toString(16)}`;
  if (isJavaArray(v)) return `[${v.atype === 'ref' ? 'L' : v.atype[0]}@${(v.id >>> 0).toString(16)}`;
  return '(top)';
}

// ---------------------------------------------------------------------------
// host bridge (B2 interop seam)
// ---------------------------------------------------------------------------

/** Sentinel a JvmHost hook returns when it does not handle a call. */
export const NOT_HANDLED = Symbol('jvm/not-handled');

/** What natives get for I/O — wired to the interpreter's `out` line sink. */
export interface JvmNativeContext {
  print: (text: string) => void;
  println: (text?: string) => void;
}

/**
 * The extension seam for Java classes that have no bytecode loaded:
 * W27-B2's Class simulation (or B5's game bindings) implements this instead
 * of the default PrintStream/Math/Object stubs.
 */
export interface JvmHost {
  /** `new` on an unloaded class — return null to use the built-in stub object. */
  instantiate?(className: string): JavaObjectRef | null;
  /** Static field read on an unloaded class (e.g. java/lang/System.out). */
  getStaticField?(className: string, name: string, descriptor: string): JValue | typeof NOT_HANDLED;
  /** Method call on an unloaded class. Return NOT_HANDLED to decline. */
  callNative?(
    className: string, name: string, descriptor: string,
    args: JValue[], ctx: JvmNativeContext,
  ): JValue | typeof NOT_HANDLED;
}

/**
 * Default host: the "Java library mapped to JS console.log" level of stubbing
 * the PoC promises — System.out/err as PrintStream objects, println/print for
 * every primitive/String descriptor, Object.<init>, and Math max/min/abs.
 */
export function createDefaultHost(): JvmHost {
  return {
    getStaticField: (className, name) => {
      if (className === 'java/lang/System') {
        if (name === 'out') return makeJavaObject('java/io/PrintStream', 'stdout');
        if (name === 'err') return makeJavaObject('java/io/PrintStream', 'stderr');
      }
      return NOT_HANDLED;
    },
    callNative: (className, name, descriptor, args, ctx) => {
      if (className === 'java/io/PrintStream' && (name === 'println' || name === 'print')) {
        const desc = parseMethodDescriptor(descriptor);
        if (desc.retKind !== 'V') return NOT_HANDLED;
        const text = args.length > 1 ? formatByKind(args[1]!, desc.paramKinds[0] ?? 'L') : '';
        if (name === 'println') ctx.println(text);
        else ctx.print(text);
        return null; // void
      }
      if (className === 'java/lang/Object' && name === '<init>') return null; // void
      if (className === 'java/lang/Math') {
        const a = args[0];
        const b = args[1];
        if (name === 'max' || name === 'min') {
          if (typeof a === 'bigint' && typeof b === 'bigint') return name === 'max' ? (a > b ? a : b) : (a < b ? a : b);
          if (typeof a === 'number' && typeof b === 'number') return name === 'max' ? Math.max(a, b) : Math.min(a, b);
        } else if (name === 'abs') {
          if (typeof a === 'bigint') return a < 0n ? -a : a;
          if (typeof a === 'number') return Math.abs(a);
        }
        return NOT_HANDLED;
      }
      return NOT_HANDLED;
    },
  };
}

// ---------------------------------------------------------------------------
// descriptors
// ---------------------------------------------------------------------------

/** Parameter/return base kinds ('L' covers object + array references). */
export type ParamKind = 'B' | 'Z' | 'C' | 'S' | 'I' | 'J' | 'F' | 'D' | 'L';
export type RetKind = 'V' | ParamKind;

export interface MethodDesc {
  paramKinds: ParamKind[];
  retKind: RetKind;
}

const PARAM_CHARS = new Set(['B', 'Z', 'C', 'S', 'I', 'J', 'F', 'D']);

/** Parses `(...)Ret` method descriptors (JVM spec §4.3.3). */
export function parseMethodDescriptor(descriptor: string): MethodDesc {
  if (descriptor[0] !== '(') throw new Error(`bad method descriptor: ${descriptor}`);
  let i = 1;
  const paramKinds: ParamKind[] = [];
  while (descriptor[i] !== ')') {
    while (descriptor[i] === '[') i++;
    const c = descriptor[i];
    if (c === undefined) throw new Error(`bad method descriptor: ${descriptor}`);
    i++;
    if (c === 'L') {
      const semi = descriptor.indexOf(';', i);
      if (semi < 0) throw new Error(`bad method descriptor: ${descriptor}`);
      i = semi + 1;
      paramKinds.push('L');
    } else if (PARAM_CHARS.has(c)) {
      paramKinds.push(c as ParamKind);
    } else {
      throw new Error(`bad method descriptor: ${descriptor}`);
    }
  }
  i++;
  while (descriptor[i] === '[') i++;
  const rc = descriptor[i];
  if (rc === 'V') return { paramKinds, retKind: 'V' };
  if (rc === 'L') {
    const semi = descriptor.indexOf(';', i + 1);
    if (semi < 0) throw new Error(`bad method descriptor: ${descriptor}`);
    return { paramKinds, retKind: 'L' };
  }
  if (rc !== undefined && PARAM_CHARS.has(rc)) return { paramKinds, retKind: rc as ParamKind };
  throw new Error(`bad method descriptor: ${descriptor}`);
}

/** Java println-style formatting, aware of the declared parameter kind. */
export function formatByKind(v: JValue, kind: ParamKind): string {
  if (kind === 'Z') return v ? 'true' : 'false';
  if (kind === 'C' && typeof v === 'number') return String.fromCharCode(v);
  return jValueToString(v);
}

/** Default field/array element value for a field descriptor. */
function defaultFieldValue(descriptor: string): JValue {
  const c = descriptor[0];
  if (c === 'L' || c === '[') return null;
  if (c === 'J') return 0n;
  return 0;
}

/** Wraps a BigInt to signed 64-bit (Java long semantics). */
function w64(v: bigint): bigint {
  return BigInt.asIntN(64, v);
}

/** Static-field storage key. */
function staticKey(className: string, name: string, descriptor: string): string {
  return `${className}|${name}|${descriptor}`;
}

const STRING_SUPERTYPES = [
  'java/lang/String', 'java/lang/Object', 'java/lang/CharSequence',
  'java/lang/Comparable', 'java/io/Serializable',
];

const ATYPE_LETTER: Record<JavaArrayRef['atype'], string> = {
  boolean: 'Z', char: 'C', float: 'F', double: 'D', byte: 'B',
  short: 'S', int: 'I', long: 'J', ref: 'L',
};

// ---------------------------------------------------------------------------
// opcode table (the supported subset — doubles as the doc/coverage manifest)
// ---------------------------------------------------------------------------

export const OPCODE_NAMES: Record<number, string> = {
  0x00: 'nop',
  0x01: 'aconst_null',
  0x02: 'iconst_m1', 0x03: 'iconst_0', 0x04: 'iconst_1', 0x05: 'iconst_2',
  0x06: 'iconst_3', 0x07: 'iconst_4', 0x08: 'iconst_5',
  0x09: 'lconst_0', 0x0a: 'lconst_1',
  0x10: 'bipush', 0x11: 'sipush', 0x12: 'ldc', 0x13: 'ldc_w', 0x14: 'ldc2_w',
  0x15: 'iload', 0x16: 'lload', 0x19: 'aload',
  0x1a: 'iload_0', 0x1b: 'iload_1', 0x1c: 'iload_2', 0x1d: 'iload_3',
  0x1e: 'lload_0', 0x1f: 'lload_1', 0x20: 'lload_2', 0x21: 'lload_3',
  0x2a: 'aload_0', 0x2b: 'aload_1', 0x2c: 'aload_2', 0x2d: 'aload_3',
  0x2e: 'iaload', 0x2f: 'laload', 0x32: 'aaload',
  0x33: 'baload', 0x34: 'caload', 0x35: 'saload',
  0x36: 'istore', 0x37: 'lstore', 0x3a: 'astore',
  0x3b: 'istore_0', 0x3c: 'istore_1', 0x3d: 'istore_2', 0x3e: 'istore_3',
  0x3f: 'lstore_0', 0x40: 'lstore_1', 0x41: 'lstore_2', 0x42: 'lstore_3',
  0x4b: 'astore_0', 0x4c: 'astore_1', 0x4d: 'astore_2', 0x4e: 'astore_3',
  0x4f: 'iastore', 0x50: 'lastore', 0x53: 'aastore',
  0x54: 'bastore', 0x55: 'castore', 0x56: 'sastore',
  0x57: 'pop', 0x58: 'pop2', 0x59: 'dup', 0x5a: 'dup_x1', 0x5b: 'dup_x2',
  0x5c: 'dup2', 0x5d: 'dup2_x1', 0x5e: 'dup2_x2', 0x5f: 'swap',
  0x60: 'iadd', 0x61: 'ladd', 0x64: 'isub', 0x65: 'lsub', 0x68: 'imul', 0x69: 'lmul',
  0x6c: 'idiv', 0x6d: 'ldiv', 0x70: 'irem', 0x71: 'lrem', 0x74: 'ineg', 0x75: 'lneg',
  0x78: 'ishl', 0x79: 'lshl', 0x7a: 'ishr', 0x7b: 'lshr', 0x7c: 'iushr', 0x7d: 'lushr',
  0x7e: 'iand', 0x7f: 'land', 0x80: 'ior', 0x81: 'lor', 0x82: 'ixor', 0x83: 'lxor',
  0x84: 'iinc',
  0x85: 'i2l', 0x88: 'l2i', 0x91: 'i2b', 0x92: 'i2c', 0x93: 'i2s',
  0x94: 'lcmp',
  0x99: 'ifeq', 0x9a: 'ifne', 0x9b: 'iflt', 0x9c: 'ifge', 0x9d: 'ifgt', 0x9e: 'ifle',
  0x9f: 'if_icmpeq', 0xa0: 'if_icmpne', 0xa1: 'if_icmplt', 0xa2: 'if_icmpge',
  0xa3: 'if_icmpgt', 0xa4: 'if_icmple',
  0xa5: 'if_acmpeq', 0xa6: 'if_acmpne',
  0xa7: 'goto', 0xc8: 'goto_w',
  0xaa: 'tableswitch', 0xab: 'lookupswitch',
  0xac: 'ireturn', 0xad: 'lreturn', 0xb0: 'areturn', 0xb1: 'return',
  0xb2: 'getstatic', 0xb3: 'putstatic', 0xb4: 'getfield', 0xb5: 'putfield',
  0xb6: 'invokevirtual', 0xb7: 'invokespecial', 0xb8: 'invokestatic',
  0xb9: 'invokeinterface', 0xba: 'invokedynamic',
  0xbb: 'new', 0xbc: 'newarray', 0xbd: 'anewarray', 0xbe: 'arraylength',
  0xc0: 'checkcast', 0xc1: 'instanceof',
  0xc2: 'monitorenter', 0xc3: 'monitorexit',
  0xc6: 'ifnull', 0xc7: 'ifnonnull',
};

/** Sorted opcode numbers the interpreter implements. */
export const SUPPORTED_OPCODES: number[] = Object.keys(OPCODE_NAMES).map(Number).sort((a, b) => a - b);

// ---------------------------------------------------------------------------
// interpreter
// ---------------------------------------------------------------------------

/** Failure inside bytecode execution — message carries method+pc+opcode context. */
export class JvmExecutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'JvmExecutionError';
  }
}

/** Interpreter construction options. */
export interface JvmOptions {
  /** loaded classes keyed by internal name (slashes). */
  classes: Map<string, JvmClass>;
  /** native bridge; defaults to createDefaultHost(). */
  host?: JvmHost;
  /** stdout line sink for the println stubs; default console.log. */
  out?: (line: string) => void;
  /** optional per-opcode trace (debugging). */
  trace?: (line: string) => void;
  /** global opcode budget across all frames (default 2,000,000). */
  maxSteps?: number;
  /** max nested interpreted calls (default 512). */
  maxDepth?: number;
}

const ACC_STATIC = 0x0008;

/** One executing method: its code view, pc, operand stack, locals. */
interface Frame {
  mclass: JvmClass;
  method: JvmMethod;
  view: DataView;
  pc: number;
  stack: JValue[];
  locals: JValue[];
}

/**
 * The interpreter. Reusable across calls: statics, initialized-classes and
 * the step counter persist; build one per mod/batch of work.
 */
export class JvmInterpreter {
  private readonly classes: Map<string, JvmClass>;
  private readonly host: JvmHost;
  private readonly out: (line: string) => void;
  private readonly trace: ((line: string) => void) | undefined;
  readonly maxSteps: number;
  readonly maxDepth: number;
  private readonly statics = new Map<string, JValue>();
  private readonly initialized = new Set<string>();
  private stepCount = 0;
  private depth = 0;
  private lineBuf = '';

  constructor(opts: JvmOptions) {
    this.classes = opts.classes;
    this.host = opts.host ?? createDefaultHost();
    this.out = opts.out ?? ((line) => console.log(line));
    this.trace = opts.trace;
    this.maxSteps = opts.maxSteps ?? 2_000_000;
    this.maxDepth = opts.maxDepth ?? 512;
    // seed declared static fields (ConstantValue or type default); <clinit>
    // runs lazily on first active use — Java semantics, javac relies on it.
    for (const cls of this.classes.values()) {
      for (const f of cls.fields) {
        if ((f.access & ACC_STATIC) !== 0) {
          this.statics.set(staticKey(cls.name, f.name, f.descriptor), f.constantValue ?? defaultFieldValue(f.descriptor));
        }
      }
    }
  }

  /** Opcodes executed so far (the runaway-loop budget meter). */
  get steps(): number {
    return this.stepCount;
  }

  /** Parses and registers class files (convenience for hosts/B5). */
  loadClass(bytes: Uint8Array, path = '(memory)'): JvmClass {
    const cls = readClassFile(bytes, path);
    this.classes.set(cls.name, cls);
    for (const f of cls.fields) {
      if ((f.access & ACC_STATIC) !== 0) {
        this.statics.set(staticKey(cls.name, f.name, f.descriptor), f.constantValue ?? defaultFieldValue(f.descriptor));
      }
    }
    return cls;
  }

  /** Runs a static method by name — the programmatic entry point. */
  callStatic(className: string, name: string, descriptor: string, args: JValue[]): JValue | undefined {
    this.ensureInit(className);
    const found = this.findMethod(className, name, descriptor);
    if (found == null) throw new JvmExecutionError(`static ${className}.${name}${descriptor}: no bytecode found`);
    return this.runMethod(found.mclass, found.method, args);
  }

  /** Runs `public static void main(String[])`. */
  runMain(className: string, programArgs: string[] = []): void {
    const argv: JavaArrayRef = { atype: 'ref', length: programArgs.length, elems: [...programArgs], id: nextObjectId++ };
    this.callStatic(className, 'main', '([Ljava/lang/String;)V', [argv]);
  }

  /** Reads a static field (running <clinit> if needed) — test/diagnostic hook. */
  getStaticValue(className: string, name: string, descriptor: string): JValue {
    this.ensureInit(className);
    const v = this.statics.get(staticKey(className, name, descriptor));
    if (v === undefined) throw new JvmExecutionError(`static ${className}.${name} not present`);
    return v;
  }

  // ---- dispatch helpers ----

  private ensureInit(className: string): void {
    if (this.initialized.has(className)) return;
    this.initialized.add(className);
    const cls = this.classes.get(className);
    if (cls == null) return;
    const clinit = cls.methods.find((m) => m.name === '<clinit>');
    if (clinit?.code != null) this.runMethod(cls, clinit, []);
  }

  private findMethod(startClass: string, name: string, descriptor: string): { mclass: JvmClass; method: JvmMethod } | null {
    let cls: JvmClass | undefined = this.classes.get(startClass);
    const seen = new Set<string>();
    while (cls != null && !seen.has(cls.name)) {
      seen.add(cls.name);
      const m = cls.methods.find((mm) => mm.name === name && mm.descriptor === descriptor && mm.code != null);
      if (m != null) return { mclass: cls, method: m };
      cls = cls.superName != null ? this.classes.get(cls.superName) : undefined;
    }
    return null;
  }

  private nativeCtx(): JvmNativeContext {
    return {
      print: (text) => { this.lineBuf += text; },
      println: (text = '') => {
        this.out(this.lineBuf + text);
        this.lineBuf = '';
      },
    };
  }

  // ---- frame setup ----

  private runMethod(mclass: JvmClass, method: JvmMethod, args: JValue[]): JValue | undefined {
    const codeAttr = method.code;
    if (codeAttr == null) {
      throw new JvmExecutionError(
        `${mclass.name}.${method.name}${method.descriptor} has no Code (abstract/native — needs a JvmHost.callNative bridge)`,
      );
    }
    if (++this.depth > this.maxDepth) {
      this.depth--;
      throw new JvmExecutionError(`call depth exceeded ${this.maxDepth} at ${mclass.name}.${method.name}`);
    }
    try {
      const locals: JValue[] = new Array(codeAttr.maxLocals).fill(undefined);
      const desc = parseMethodDescriptor(method.descriptor);
      const isStatic = (method.access & ACC_STATIC) !== 0;
      let slot = 0;
      let ai = 0;
      if (!isStatic) {
        locals[0] = args[0]!;
        slot = 1;
        ai = 1;
      }
      for (const kind of desc.paramKinds) {
        const v = args[ai]!;
        if (kind === 'J') {
          locals[slot] = v;
          locals[slot + 1] = CAT2_TOP;
          slot += 2;
        } else {
          locals[slot] = v;
          slot += 1;
        }
        ai++;
      }
      const frame: Frame = {
        mclass,
        method,
        view: new DataView(codeAttr.code.buffer, codeAttr.code.byteOffset, codeAttr.code.byteLength),
        pc: 0,
        stack: [],
        locals,
      };
      return this.execFrame(frame);
    } finally {
      this.depth--;
    }
  }

  // ---- guards / typed stack+locals helpers (all throw with frame context) ----

  private fail(frame: Frame, msg: string): never {
    const lastOp = frame.pc > 0 ? frame.view.getUint8(frame.pc - 1) : -1;
    const opName = OPCODE_NAMES[lastOp] ?? `0x${(lastOp < 0 ? 0 : lastOp).toString(16)}`;
    throw new JvmExecutionError(
      `${frame.mclass.name}.${frame.method.name}${frame.method.descriptor} pc=${frame.pc - 1} ${opName}: ${msg}`,
    );
  }

  private describe(v: JValue | undefined): string {
    if (v === undefined) return 'undefined';
    if (v === null) return 'null';
    if (v === CAT2_TOP) return 'cat2-top';
    if (isJavaObject(v)) return `${v.jclass}#${v.id}`;
    if (isJavaArray(v)) return `${v.atype}[${v.length}]`;
    return `${typeof v} ${String(v)}`;
  }

  private stackPop(frame: Frame): JValue {
    const v = frame.stack.pop();
    if (v === undefined) this.fail(frame, 'operand stack underflow');
    return v;
  }

  private popInt(frame: Frame): number {
    const v = this.stackPop(frame);
    if (typeof v !== 'number') this.fail(frame, `expected int, got ${this.describe(v)}`);
    return v;
  }

  private popLong(frame: Frame): bigint {
    const top = frame.stack.pop();
    if (top !== CAT2_TOP) this.fail(frame, `expected long filler slot, got ${this.describe(top)}`);
    const v = frame.stack.pop();
    if (typeof v !== 'bigint') this.fail(frame, `expected long, got ${this.describe(v)}`);
    return v;
  }

  private popRef(frame: Frame): string | JavaObjectRef | JavaArrayRef | null {
    const v = this.stackPop(frame);
    if (v === null || typeof v === 'string' || isJavaObject(v) || isJavaArray(v)) return v;
    this.fail(frame, `expected ref, got ${this.describe(v)}`);
  }

  private popObject(frame: Frame): JavaObjectRef {
    const v = this.stackPop(frame);
    if (!isJavaObject(v)) this.fail(frame, `expected object, got ${this.describe(v)}`);
    return v;
  }

  private popArray(frame: Frame): JavaArrayRef {
    const v = this.stackPop(frame);
    if (!isJavaArray(v)) this.fail(frame, `expected array, got ${this.describe(v)}`);
    return v;
  }

  private pushLong(frame: Frame, v: bigint): void {
    frame.stack.push(v, CAT2_TOP);
  }

  private loadLocal(frame: Frame, idx: number): JValue {
    const v = frame.locals[idx];
    if (v === undefined) this.fail(frame, `read of unassigned local slot ${idx}`);
    return v;
  }

  private loadIntSlot(frame: Frame, idx: number): void {
    const v = this.loadLocal(frame, idx);
    if (typeof v !== 'number') this.fail(frame, `local ${idx} not an int (${this.describe(v)})`);
    frame.stack.push(v);
  }

  private loadLongSlot(frame: Frame, idx: number): void {
    const v = this.loadLocal(frame, idx);
    if (typeof v !== 'bigint') this.fail(frame, `local ${idx} not a long (${this.describe(v)})`);
    this.pushLong(frame, v);
  }

  private loadRefSlot(frame: Frame, idx: number): void {
    const v = this.loadLocal(frame, idx);
    if (v !== null && typeof v !== 'string' && !isJavaObject(v) && !isJavaArray(v)) {
      this.fail(frame, `local ${idx} not a ref (${this.describe(v)})`);
    }
    frame.stack.push(v);
  }

  private cpAt(frame: Frame, idx: number): CpEntry {
    const e = frame.mclass.cp[idx];
    if (e == null) this.fail(frame, `constant pool #${idx} unresolved`);
    return e;
  }

  private cpRef(frame: Frame, idx: number): { className: string; name: string; descriptor: string } {
    const e = this.cpAt(frame, idx);
    if (e.tag !== 9 && e.tag !== 10 && e.tag !== 11) this.fail(frame, `pool #${idx} is not a field/method ref`);
    return e;
  }

  private checkIndex(frame: Frame, arr: JavaArrayRef, idx: number): void {
    if (idx < 0 || idx >= arr.length) {
      this.fail(frame, `ArrayIndexOutOfBoundsException: ${idx} of ${arr.atype}[${arr.length}]`);
    }
  }

  // ---- invokes ----

  /**
   * Pops receiver+args (per descriptor), resolves the callee — bytecode in the
   * class table first (dynamic dispatch from the receiver's runtime class for
   * virtual/interface), then the JvmHost native bridge.
   */
  private invokeFromFrame(
    frame: Frame, kind: 'virtual' | 'special' | 'static' | 'interface',
    className: string, name: string, descriptor: string,
  ): JValue | undefined {
    const desc = parseMethodDescriptor(descriptor);
    const args: JValue[] = new Array(desc.paramKinds.length);
    for (let k = desc.paramKinds.length - 1; k >= 0; k--) {
      const kindOf = desc.paramKinds[k]!;
      args[k] = kindOf === 'J' ? this.popLong(frame) : this.stackPop(frame);
    }
    if (kind !== 'static') {
      const recv = this.popRef(frame);
      if (recv === null) this.fail(frame, `NullPointerException: receiver of ${className}.${name}${descriptor}`);
      args.unshift(recv);
    }
    let startClass = className;
    if (kind === 'virtual' || kind === 'interface') {
      const recv = args[0]!;
      if (typeof recv === 'string') startClass = 'java/lang/String';
      else if (isJavaObject(recv)) startClass = recv.jclass;
      else if (isJavaArray(recv)) this.fail(frame, 'method call on array receiver is not supported');
    }
    const found = this.findMethod(startClass, name, descriptor)
      ?? (startClass !== className ? this.findMethod(className, name, descriptor) : null);
    if (found != null) {
      if ((found.method.access & ACC_STATIC) !== 0 && kind !== 'static') {
        this.fail(frame, `static ${className}.${name}${descriptor} invoked with a receiver`);
      }
      return this.runMethod(found.mclass, found.method, args);
    }
    const native = this.host.callNative?.(className, name, descriptor, args, this.nativeCtx());
    if (native !== undefined && native !== NOT_HANDLED) {
      if (desc.retKind !== 'V' && (native === null || native === CAT2_TOP)) {
        this.fail(frame, `native ${className}.${name}${descriptor} returned null for non-void`);
      }
      return native as JValue;
    }
    this.fail(frame, `cannot invoke ${className}.${name}${descriptor}: no loaded bytecode and no JvmHost native`);
  }

  /** Pushes a call result per the call-site return descriptor. */
  private pushResult(frame: Frame, result: JValue | undefined, descriptor: string): void {
    const retKind = parseMethodDescriptor(descriptor).retKind;
    if (retKind === 'V') return;
    if (result === undefined) this.fail(frame, `call ${descriptor} produced no return value`);
    if (retKind === 'J') {
      if (typeof result !== 'bigint') this.fail(frame, `long-returning call gave ${this.describe(result)}`);
      this.pushLong(frame, result);
    } else if (retKind === 'D') {
      frame.stack.push(result, CAT2_TOP);
    } else {
      frame.stack.push(result);
    }
  }

  /** Field/static value push honoring cat-2 descriptors ('J'/'D'). */
  private pushByDescriptor(frame: Frame, v: JValue, descriptor: string): void {
    if (descriptor === 'J') {
      if (typeof v !== 'bigint') this.fail(frame, `long field holds ${this.describe(v)}`);
      this.pushLong(frame, v);
    } else if (descriptor === 'D') {
      frame.stack.push(v, CAT2_TOP);
    } else {
      frame.stack.push(v);
    }
  }

  /** Allocates: host hook first, else stub object with declared field defaults. */
  private instantiate(className: string): JavaObjectRef {
    const hostObj = this.host.instantiate?.(className);
    if (hostObj != null) return hostObj;
    const obj = makeJavaObject(className);
    const cls = this.classes.get(className);
    if (cls != null) {
      for (const f of cls.fields) {
        if ((f.access & ACC_STATIC) === 0) obj.fields.set(`${f.name}:${f.descriptor}`, defaultFieldValue(f.descriptor));
      }
    }
    return obj;
  }

  // ---- reference assignability (checkcast / instanceof) ----

  private isInstance(v: JValue, target: string): boolean {
    if (typeof v === 'string') return STRING_SUPERTYPES.includes(target);
    if (isJavaArray(v)) {
      if (!target.startsWith('[')) {
        return target === 'java/lang/Object' || target === 'java/lang/Cloneable' || target === 'java/io/Serializable';
      }
      if (target.length === 2) return `[${ATYPE_LETTER[v.atype]}` === target;
      return true; // ref-array casts: accepted at PoC fidelity
    }
    if (isJavaObject(v)) return this.isAssignable(v.jclass, target);
    return false;
  }

  private isAssignable(from: string, target: string): boolean {
    if (from === target || target === 'java/lang/Object') return true;
    const seen = new Set<string>();
    const work: string[] = [from];
    while (work.length > 0) {
      const cur = work.pop()!;
      if (cur === target) return true;
      if (seen.has(cur)) continue;
      seen.add(cur);
      const cls = this.classes.get(cur);
      if (cls == null) continue;
      if (cls.superName != null) work.push(cls.superName);
      work.push(...cls.interfaces);
    }
    return false;
  }

  // -----------------------------------------------------------------------
  // the interpreter loop
  // -----------------------------------------------------------------------

  private execFrame(frame: Frame): JValue | undefined {
    const { view, stack, locals } = frame;
    for (;;) {
      if (++this.stepCount > this.maxSteps) {
        this.fail(frame, `step budget exhausted (> ${this.maxSteps} opcodes) — runaway loop?`);
      }
      const opPc = frame.pc;
      const op = view.getUint8(opPc);
      frame.pc = opPc + 1;
      if (this.trace != null) {
        this.trace(`${frame.mclass.name}.${frame.method.name} pc=${opPc} ${OPCODE_NAMES[op] ?? `0x${op.toString(16)}`}`);
      }
      switch (op) {
        // ---- constants ----
        case 0x00: break; // nop
        case 0x01: stack.push(null); break; // aconst_null
        case 0x02: case 0x03: case 0x04: case 0x05: case 0x06: case 0x07: case 0x08:
          stack.push(op - 0x03); break; // iconst_m1 .. iconst_5
        case 0x09: this.pushLong(frame, 0n); break; // lconst_0
        case 0x0a: this.pushLong(frame, 1n); break; // lconst_1
        case 0x10: stack.push(view.getInt8(frame.pc)); frame.pc += 1; break; // bipush
        case 0x11: stack.push(view.getInt16(frame.pc)); frame.pc += 2; break; // sipush
        case 0x12: case 0x13: { // ldc / ldc_w
          const idx = op === 0x12 ? view.getUint8(frame.pc) : view.getUint16(frame.pc);
          frame.pc += op === 0x12 ? 1 : 2;
          const e = this.cpAt(frame, idx);
          if (e.tag === 3) stack.push(e.int);
          else if (e.tag === 8) stack.push(e.value);
          else if (e.tag === 4) stack.push(e.float);
          else if (e.tag === 7) {
            const mirror = makeJavaObject('java/lang/Class');
            mirror.mirror = e.className;
            stack.push(mirror);
          } else this.fail(frame, `ldc of constant tag ${e.tag} (only int/string/class supported)`);
          break;
        }
        case 0x14: { // ldc2_w (long/double)
          const e = this.cpAt(frame, view.getUint16(frame.pc));
          frame.pc += 2;
          if (e.tag === 5) this.pushLong(frame, e.long);
          else if (e.tag === 6) stack.push(e.double, CAT2_TOP);
          else this.fail(frame, `ldc2_w of tag ${e.tag}`);
          break;
        }

        // ---- loads ----
        case 0x15: this.loadIntSlot(frame, view.getUint8(frame.pc)); frame.pc += 1; break; // iload
        case 0x1a: case 0x1b: case 0x1c: case 0x1d: this.loadIntSlot(frame, op - 0x1a); break;
        case 0x16: this.loadLongSlot(frame, view.getUint8(frame.pc)); frame.pc += 1; break; // lload
        case 0x1e: case 0x1f: case 0x20: case 0x21: this.loadLongSlot(frame, op - 0x1e); break;
        case 0x19: this.loadRefSlot(frame, view.getUint8(frame.pc)); frame.pc += 1; break; // aload
        case 0x2a: case 0x2b: case 0x2c: case 0x2d: this.loadRefSlot(frame, op - 0x2a); break;
        case 0x2e: case 0x2f: case 0x32: case 0x33: case 0x34: case 0x35: { // xaload
          const idx = this.popInt(frame);
          const arr = this.popArray(frame);
          this.checkIndex(frame, arr, idx);
          const v = arr.elems[idx]!;
          if (op === 0x2f) { // laload
            if (typeof v !== 'bigint') this.fail(frame, `long array holds ${this.describe(v)}`);
            this.pushLong(frame, v);
          } else {
            let r: JValue = v;
            if (typeof v === 'number') {
              if (op === 0x33) r = (v << 24) >> 24; // baload (sign-extend)
              else if (op === 0x34) r = v & 0xffff; // caload
              else if (op === 0x35) r = (v << 16) >> 16; // saload
            }
            stack.push(r);
          }
          break;
        }

        // ---- stores ----
        case 0x36: locals[view.getUint8(frame.pc)] = this.popInt(frame); frame.pc += 1; break; // istore
        case 0x3b: case 0x3c: case 0x3d: case 0x3e: locals[op - 0x3b] = this.popInt(frame); break;
        case 0x37: { // lstore
          const idx = view.getUint8(frame.pc);
          frame.pc += 1;
          const v = this.popLong(frame);
          locals[idx] = v;
          locals[idx + 1] = CAT2_TOP;
          break;
        }
        case 0x3f: case 0x40: case 0x41: case 0x42: {
          const v = this.popLong(frame);
          const idx = op - 0x3f;
          locals[idx] = v;
          locals[idx + 1] = CAT2_TOP;
          break;
        }
        case 0x3a: locals[view.getUint8(frame.pc)] = this.popRef(frame); frame.pc += 1; break; // astore
        case 0x4b: case 0x4c: case 0x4d: case 0x4e: locals[op - 0x4b] = this.popRef(frame); break;
        case 0x4f: case 0x50: case 0x53: case 0x54: case 0x55: case 0x56: { // xastore
          const value = op === 0x50 ? this.popLong(frame) : (op === 0x53 ? this.popRef(frame) : this.popInt(frame));
          const idx = this.popInt(frame);
          const arr = this.popArray(frame);
          this.checkIndex(frame, arr, idx);
          if (op === 0x54) arr.elems[idx] = (value as number) & 0xff; // bastore
          else if (op === 0x55 || op === 0x56) arr.elems[idx] = (value as number) & 0xffff; // castore/sastore
          else arr.elems[idx] = value;
          break;
        }

        // ---- stack ops ----
        case 0x57: this.stackPop(frame); break; // pop
        case 0x58: { // pop2
          this.stackPop(frame);
          this.stackPop(frame);
          break;
        }
        case 0x59: { const a = this.stackPop(frame); stack.push(a, a); break; } // dup
        case 0x5a: { const a = this.stackPop(frame); const b = this.stackPop(frame); stack.push(a, b, a); break; } // dup_x1
        case 0x5b: { const a = this.stackPop(frame); const b = this.stackPop(frame); const c = this.stackPop(frame); stack.push(a, c, b, a); break; } // dup_x2
        case 0x5c: { const a = this.stackPop(frame); const b = this.stackPop(frame); stack.push(b, a, b, a); break; } // dup2
        case 0x5d: { const a = this.stackPop(frame); const b = this.stackPop(frame); const c = this.stackPop(frame); stack.push(b, a, c, b, a); break; } // dup2_x1
        case 0x5e: { // dup2_x2
          const a = this.stackPop(frame);
          const b = this.stackPop(frame);
          const c = this.stackPop(frame);
          const d = this.stackPop(frame);
          stack.push(b, a, d, c, b, a);
          break;
        }
        case 0x5f: { const a = this.stackPop(frame); const b = this.stackPop(frame); stack.push(a, b); break; } // swap

        // ---- int arithmetic (exact 32-bit semantics; BigInt where float64 would lie) ----
        case 0x60: { const b = this.popInt(frame); const a = this.popInt(frame); stack.push((a + b) | 0); break; } // iadd
        case 0x64: { const b = this.popInt(frame); const a = this.popInt(frame); stack.push((a - b) | 0); break; } // isub
        case 0x68: { // imul — BigInt to keep the 2^32 wrap exact
          const b = this.popInt(frame);
          const a = this.popInt(frame);
          stack.push(Number(BigInt.asIntN(32, BigInt(a) * BigInt(b))));
          break;
        }
        case 0x6c: { // idiv — trunc toward zero (BigInt division)
          const b = this.popInt(frame);
          const a = this.popInt(frame);
          if (b === 0) this.fail(frame, 'ArithmeticException: / by zero');
          stack.push(Number(BigInt(a) / BigInt(b)) | 0);
          break;
        }
        case 0x70: { // irem
          const b = this.popInt(frame);
          const a = this.popInt(frame);
          if (b === 0) this.fail(frame, 'ArithmeticException: / by zero');
          stack.push(Number(BigInt(a) % BigInt(b)) | 0);
          break;
        }
        case 0x74: { const a = this.popInt(frame); stack.push(-a | 0); break; } // ineg

        // ---- long arithmetic ----
        case 0x61: { const b = this.popLong(frame); const a = this.popLong(frame); this.pushLong(frame, w64(a + b)); break; } // ladd
        case 0x65: { const b = this.popLong(frame); const a = this.popLong(frame); this.pushLong(frame, w64(a - b)); break; } // lsub
        case 0x69: { const b = this.popLong(frame); const a = this.popLong(frame); this.pushLong(frame, w64(a * b)); break; } // lmul
        case 0x6d: { // ldiv
          const b = this.popLong(frame);
          const a = this.popLong(frame);
          if (b === 0n) this.fail(frame, 'ArithmeticException: / by zero');
          this.pushLong(frame, w64(a / b));
          break;
        }
        case 0x71: { // lrem
          const b = this.popLong(frame);
          const a = this.popLong(frame);
          if (b === 0n) this.fail(frame, 'ArithmeticException: / by zero');
          this.pushLong(frame, w64(a % b));
          break;
        }
        case 0x75: { const a = this.popLong(frame); this.pushLong(frame, w64(-a)); break; } // lneg

        // ---- shifts / bitwise ----
        case 0x78: { const b = this.popInt(frame); const a = this.popInt(frame); stack.push((a << (b & 31)) | 0); break; } // ishl
        case 0x7a: { const b = this.popInt(frame); const a = this.popInt(frame); stack.push(a >> (b & 31)); break; } // ishr
        case 0x7c: { const b = this.popInt(frame); const a = this.popInt(frame); stack.push((a >>> (b & 31)) | 0); break; } // iushr
        case 0x7e: { const b = this.popInt(frame); const a = this.popInt(frame); stack.push(a & b); break; } // iand
        case 0x80: { const b = this.popInt(frame); const a = this.popInt(frame); stack.push(a | b); break; } // ior
        case 0x82: { const b = this.popInt(frame); const a = this.popInt(frame); stack.push(a ^ b); break; } // ixor
        case 0x79: { const b = this.popInt(frame); const a = this.popLong(frame); this.pushLong(frame, w64(a << BigInt(b & 63))); break; } // lshl
        case 0x7b: { const b = this.popInt(frame); const a = this.popLong(frame); this.pushLong(frame, w64(a >> BigInt(b & 63))); break; } // lshr
        case 0x7d: { // lushr (as unsigned first)
          const b = this.popInt(frame);
          const a = this.popLong(frame);
          this.pushLong(frame, w64(BigInt.asUintN(64, a) >> BigInt(b & 63)));
          break;
        }
        case 0x7f: { const b = this.popLong(frame); const a = this.popLong(frame); this.pushLong(frame, w64(a & b)); break; } // land
        case 0x81: { const b = this.popLong(frame); const a = this.popLong(frame); this.pushLong(frame, w64(a | b)); break; } // lor
        case 0x83: { const b = this.popLong(frame); const a = this.popLong(frame); this.pushLong(frame, w64(a ^ b)); break; } // lxor

        case 0x84: { // iinc
          const idx = view.getUint8(frame.pc);
          const c = view.getInt8(frame.pc + 1);
          frame.pc += 2;
          const v = this.loadLocal(frame, idx);
          if (typeof v !== 'number') this.fail(frame, `iinc on non-int local ${idx}`);
          locals[idx] = (v + c) | 0;
          break;
        }

        // ---- conversions ----
        case 0x85: { const a = this.popInt(frame); this.pushLong(frame, BigInt(a)); break; } // i2l
        case 0x88: { const a = this.popLong(frame); stack.push(Number(BigInt.asIntN(32, a))); break; } // l2i
        case 0x91: { const a = this.popInt(frame); stack.push((a << 24) >> 24); break; } // i2b
        case 0x92: { const a = this.popInt(frame); stack.push(a & 0xffff); break; } // i2c
        case 0x93: { const a = this.popInt(frame); stack.push((a << 16) >> 16); break; } // i2s

        case 0x94: { // lcmp
          const b = this.popLong(frame);
          const a = this.popLong(frame);
          stack.push(a < b ? -1 : a > b ? 1 : 0);
          break;
        }

        // ---- branches: value compares ----
        case 0x99: case 0x9a: case 0x9b: case 0x9c: case 0x9d: case 0x9e: { // ifeq..ifle
          const off = view.getInt16(frame.pc);
          frame.pc += 2;
          const v = this.popInt(frame);
          const cond = op === 0x99 ? v === 0
            : op === 0x9a ? v !== 0
              : op === 0x9b ? v < 0
                : op === 0x9c ? v >= 0
                  : op === 0x9d ? v > 0
                    : v <= 0;
          if (cond) frame.pc = opPc + off;
          break;
        }
        case 0x9f: case 0xa0: case 0xa1: case 0xa2: case 0xa3: case 0xa4: { // if_icmpXX
          const off = view.getInt16(frame.pc);
          frame.pc += 2;
          const b = this.popInt(frame);
          const a = this.popInt(frame);
          const cond = op === 0x9f ? a === b
            : op === 0xa0 ? a !== b
              : op === 0xa1 ? a < b
                : op === 0xa2 ? a >= b
                  : op === 0xa3 ? a > b
                    : a <= b;
          if (cond) frame.pc = opPc + off;
          break;
        }
        case 0xa5: case 0xa6: { // if_acmpeq / if_acmpne
          const off = view.getInt16(frame.pc);
          frame.pc += 2;
          const b = this.popRef(frame);
          const a = this.popRef(frame);
          const same = a === b;
          if ((op === 0xa5) === same) frame.pc = opPc + off;
          break;
        }
        case 0xc6: case 0xc7: { // ifnull / ifnonnull
          const off = view.getInt16(frame.pc);
          frame.pc += 2;
          const v = this.popRef(frame);
          const isNull = v === null;
          if ((op === 0xc6) === isNull) frame.pc = opPc + off;
          break;
        }

        // ---- jumps ----
        case 0xa7: frame.pc = opPc + view.getInt16(frame.pc); break; // goto
        case 0xc8: frame.pc = opPc + view.getInt32(frame.pc); break; // goto_w
        case 0xaa: { // tableswitch (4-byte aligned operands)
          const base = (opPc + 4) & ~3;
          const def = view.getInt32(base, false);
          const low = view.getInt32(base + 4, false);
          const high = view.getInt32(base + 8, false);
          const v = this.popInt(frame);
          let target = def;
          if (v >= low && v <= high) target = view.getInt32(base + 12 + (v - low) * 4, false);
          frame.pc = opPc + target;
          break;
        }
        case 0xab: { // lookupswitch (linear scan — PoC)
          const base = (opPc + 4) & ~3;
          const def = view.getInt32(base, false);
          const npairs = view.getInt32(base + 4, false);
          const v = this.popInt(frame);
          let target = def;
          for (let k = 0; k < npairs; k++) {
            if (view.getInt32(base + 8 + k * 8, false) === v) {
              target = view.getInt32(base + 12 + k * 8, false);
              break;
            }
          }
          frame.pc = opPc + target;
          break;
        }

        // ---- returns ----
        case 0xac: return this.popInt(frame); // ireturn
        case 0xad: return this.popLong(frame); // lreturn
        case 0xb0: return this.popRef(frame); // areturn
        case 0xb1: return undefined; // return

        // ---- fields & statics ----
        case 0xb2: { // getstatic
          const ref = this.cpRef(frame, view.getUint16(frame.pc));
          frame.pc += 2;
          this.ensureInit(ref.className);
          const key = staticKey(ref.className, ref.name, ref.descriptor);
          if (!this.statics.has(key)) {
            const hv = this.host.getStaticField?.(ref.className, ref.name, ref.descriptor);
            if (hv === undefined || hv === NOT_HANDLED) {
              this.fail(frame, `getstatic ${ref.className}.${ref.name} ${ref.descriptor}: no host value`);
            }
            this.statics.set(key, hv as JValue);
          }
          this.pushByDescriptor(frame, this.statics.get(key)!, ref.descriptor);
          break;
        }
        case 0xb3: { // putstatic
          const ref = this.cpRef(frame, view.getUint16(frame.pc));
          frame.pc += 2;
          this.ensureInit(ref.className);
          const v = ref.descriptor === 'J' ? this.popLong(frame) : this.stackPop(frame);
          this.statics.set(staticKey(ref.className, ref.name, ref.descriptor), v);
          break;
        }
        case 0xb4: { // getfield
          const ref = this.cpRef(frame, view.getUint16(frame.pc));
          frame.pc += 2;
          const obj = this.popObject(frame);
          const v = obj.fields.get(`${ref.name}:${ref.descriptor}`) ?? defaultFieldValue(ref.descriptor);
          this.pushByDescriptor(frame, v, ref.descriptor);
          break;
        }
        case 0xb5: { // putfield
          const ref = this.cpRef(frame, view.getUint16(frame.pc));
          frame.pc += 2;
          const v = ref.descriptor === 'J' ? this.popLong(frame) : this.stackPop(frame);
          const obj = this.popObject(frame);
          obj.fields.set(`${ref.name}:${ref.descriptor}`, v);
          break;
        }

        // ---- invokes ----
        case 0xb6: case 0xb7: case 0xb8: case 0xb9: { // virtual/special/static/interface
          const cpIdx = view.getUint16(frame.pc);
          frame.pc += 2;
          if (op === 0xb9) frame.pc += 2; // count + zero byte
          const ref = this.cpRef(frame, cpIdx);
          const kind = op === 0xb6 ? 'virtual' : op === 0xb7 ? 'special' : op === 0xb8 ? 'static' : 'interface';
          const result = this.invokeFromFrame(frame, kind, ref.className, ref.name, ref.descriptor);
          this.pushResult(frame, result, ref.descriptor);
          break;
        }
        case 0xba: { // invokedynamic — javac-9+ string concat
          const cpIdx = view.getUint16(frame.pc);
          frame.pc += 4; // u2 index + two zero bytes
          const e = this.cpAt(frame, cpIdx);
          if (e.tag !== 18) this.fail(frame, `invokedynamic pool #${cpIdx} is not InvokeDynamic`);
          const bsm = frame.mclass.bootstrapMethods[e.bootstrapIndex];
          if (bsm == null) this.fail(frame, `bootstrap #${e.bootstrapIndex} missing`);
          const mh = this.cpAt(frame, bsm.methodRef);
          if (mh.tag !== 15) this.fail(frame, 'bootstrap method_ref is not a MethodHandle');
          if (mh.className !== 'java/lang/invoke/StringConcatFactory') {
            this.fail(frame, `invokedynamic bootstrap ${mh.className}.${mh.name} unsupported (string concat only)`);
          }
          const desc = parseMethodDescriptor(e.descriptor);
          const dynArgs: JValue[] = new Array(desc.paramKinds.length);
          for (let k = desc.paramKinds.length - 1; k >= 0; k--) {
            dynArgs[k] = desc.paramKinds[k] === 'J' ? this.popLong(frame) : this.stackPop(frame);
          }
          let recipe: string;
          if (mh.name === 'makeConcat') {
            recipe = '\u0001'.repeat(desc.paramKinds.length);
          } else if (mh.name === 'makeConcatWithConstants') {
            const re = this.cpAt(frame, bsm.args[0] ?? -1);
            if (re.tag !== 8) this.fail(frame, 'concat recipe is not a String constant');
            recipe = re.value;
          } else {
            this.fail(frame, `StringConcatFactory.${mh.name} unsupported`);
            recipe = ''; // unreachable
          }
          const extraConsts: JValue[] = bsm.args.slice(1).map((idx) => {
            const ce = this.cpAt(frame, idx);
            if (ce.tag === 3) return ce.int;
            if (ce.tag === 5) return ce.long;
            if (ce.tag === 8) return ce.value;
            if (ce.tag === 4) return ce.float;
            this.fail(frame, `concat constant tag ${ce.tag} unsupported`);
          });
          let out = '';
          let ai = 0;
          let ci = 0;
          for (const ch of recipe) {
            if (ch === '\u0001') {
              out += formatByKind(dynArgs[ai] ?? null, desc.paramKinds[ai] ?? 'L');
              ai++;
            } else if (ch === '\u0002') {
              out += jValueToString(extraConsts[ci] ?? null);
              ci++;
            } else {
              out += ch;
            }
          }
          stack.push(out);
          break;
        }

        // ---- objects & arrays ----
        case 0xbb: { // new
          const e = this.cpAt(frame, view.getUint16(frame.pc));
          frame.pc += 2;
          if (e.tag !== 7) this.fail(frame, 'new of non-Class constant');
          stack.push(this.instantiate(e.className));
          break;
        }
        case 0xbc: { // newarray (primitive arrays)
          const atype = view.getUint8(frame.pc);
          frame.pc += 1;
          const count = this.popInt(frame);
          if (count < 0) this.fail(frame, `NegativeArraySizeException: ${count}`);
          const kind: JavaArrayRef['atype'] | null =
            atype === 4 ? 'boolean' : atype === 5 ? 'char' : atype === 6 ? 'float' : atype === 7 ? 'double'
              : atype === 8 ? 'byte' : atype === 9 ? 'short' : atype === 10 ? 'int' : atype === 11 ? 'long' : null;
          if (kind == null) this.fail(frame, `newarray of atype ${atype}`);
          const elems: JValue[] = new Array(count).fill(kind === 'long' ? 0n : 0);
          stack.push({ atype: kind, length: count, elems, id: nextObjectId++ });
          break;
        }
        case 0xbd: { // anewarray (ref arrays)
          const e = this.cpAt(frame, view.getUint16(frame.pc));
          frame.pc += 2;
          if (e.tag !== 7) this.fail(frame, 'anewarray of non-Class constant');
          const count = this.popInt(frame);
          if (count < 0) this.fail(frame, `NegativeArraySizeException: ${count}`);
          const elems: JValue[] = new Array(count).fill(null);
          stack.push({ atype: 'ref', length: count, elems, id: nextObjectId++ });
          break;
        }
        case 0xbe: { const arr = this.popArray(frame); stack.push(arr.length); break; } // arraylength

        // ---- runtime checks ----
        case 0xc0: { // checkcast
          const e = this.cpAt(frame, view.getUint16(frame.pc));
          frame.pc += 2;
          if (e.tag !== 7) this.fail(frame, 'checkcast of non-Class constant');
          const v = this.stackPop(frame);
          if (v !== null && !this.isInstance(v, e.className)) {
            this.fail(frame, `ClassCastException: ${this.describe(v)} not castable to ${e.className}`);
          }
          stack.push(v);
          break;
        }
        case 0xc1: { // instanceof
          const e = this.cpAt(frame, view.getUint16(frame.pc));
          frame.pc += 2;
          if (e.tag !== 7) this.fail(frame, 'instanceof of non-Class constant');
          const v = this.stackPop(frame);
          stack.push(v !== null && this.isInstance(v, e.className) ? 1 : 0);
          break;
        }
        case 0xc2: case 0xc3: this.stackPop(frame); break; // monitorenter/exit (pop, no-op)

        default:
          this.fail(frame, `unsupported opcode 0x${op.toString(16)} (${OPCODE_NAMES[op] ?? 'unnamed'}) — outside the PoC subset`);
      }
    }
  }
}

/** Parses a list of class-file buffers into the name→JvmClass map. */
export function loadClassFiles(files: { bytes: Uint8Array; path?: string }[]): Map<string, JvmClass> {
  const map = new Map<string, JvmClass>();
  for (const f of files) {
    const cls = readClassFile(f.bytes, f.path);
    map.set(cls.name, cls);
  }
  return map;
}
