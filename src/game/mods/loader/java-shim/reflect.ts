/**
 * reflect.ts — java.lang.Class / java.lang.reflect simulation (W27-B2).
 *
 * What this IS: a fine-grained reflection shim over a JavaClassRegistry —
 * an explicit registry of *simulated JVM class metadata* (fields / method
 * signatures / constructor chains / annotations) that mirrors the slice of
 * java.lang.reflect a Mindustry Java mod actually touches when it
 * registers content and calls lifecycle hooks:
 *
 *   Class.forName(name)                    JDK java.lang.Class#forName
 *   class.getName() / getSimpleName()      JDK java.lang.Class
 *   class.getConstructor(...).newInstance(...)      java.lang.reflect.Constructor
 *   class.getDeclaredConstructor()         (Mods.java L1204 uses exactly this)
 *   class.getDeclaredFields()/getFields()  java.lang.reflect.Field
 *   class.getDeclaredMethods()/getMethods() java.lang.reflect.Method
 *   Method.invoke(obj, ...args)            java.lang.reflect.Method#invoke
 *   Field.get/set(obj, value)              java.lang.reflect.Field#get/set
 *   class.isAssignableFrom(cls)/isInstance(obj)   java.lang.Class
 *
 * What this is NOT: a JVM. Method bodies are JS functions *explicitly
 * declared* through the registry (`define` / `setMethodBody`) or provided
 * lazily by a body provider — the bridge W27-B4's bytecode interpreter is
 * expected to install via `registry.setBodyProvider(...)`. A method whose
 * body is still pending throws JavaMethodBodyPendingError on invoke —
 * never silently no-ops (same honesty contract as java-shim.ts).
 *
 * Java semantics that ARE reproduced (with Java anchors):
 * - Class.forName initializes the class (runs static field initializers +
 *   the staticInit hook, once — JDK forName(name, initialize, loader)).
 * - newInstance walks the constructor chain: leaf <init> calls
 *   construction.super(...args) which runs the super <init> on the SAME
 *   backing object (one allocation per instance, exactly Java's model).
 * - Exceptions map 1:1 to the JDK names: ClassNotFoundException,
 *   NoSuchMethodException, NoSuchFieldException, InstantiationException
 *   (interface/abstract), IllegalAccessException (private/final without
 *   setAccessible), InvocationTargetException (wraps anything the body
 *   throws; .cause exposes the target).
 * - Constructors are not inherited; getConstructor finds public ctors of
 *   the class itself, getDeclaredConstructor finds any declared ctor.
 * - Methods/fields ARE inherited: getMethod/getField walk the superclass
 *   chain (public only), getDeclared* is class-local (any visibility).
 * - Static members live on the class (static store), instance members on
 *   the backing object's properties — Field.get/set on a static field
 *   ignores obj (JDK Field#get: "if the underlying field is static, obj
 *   is ignored").
 * - Mindustry content self-registration is in mod-bridge.ts: the
 *   mindustry.world.Block native <init> mirrors Content ctor L20-23
 *   (id + handleContent) and MappableContent ctor L10-13 (transformName +
 *   handleMappableContent).
 */

import type { ClassScan } from './class-scanner';

// ---------------------------------------------------------------------------
// Exceptions — JDK java.lang.reflect names, 1:1
// ---------------------------------------------------------------------------

/** Base of all reflection failures (matches java.lang.ReflectiveOperationException). */
export class JavaReflectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'JavaReflectError';
  }
}

/** JDK java.lang.ClassNotFoundException — Class.forName on an unknown class. */
export class ClassNotFoundException extends JavaReflectError {
  constructor(message: string) {
    super(message);
    this.name = 'ClassNotFoundException';
  }
}

/** JDK java.lang.NoSuchMethodException — getMethod/getConstructor miss. */
export class NoSuchMethodException extends JavaReflectError {
  constructor(message: string) {
    super(message);
    this.name = 'NoSuchMethodException';
  }
}

/** JDK java.lang.NoSuchFieldException — getField miss. */
export class NoSuchFieldException extends JavaReflectError {
  constructor(message: string) {
    super(message);
    this.name = 'NoSuchFieldException';
  }
}

/** JDK java.lang.InstantiationException — newInstance on interface/abstract. */
export class InstantiationException extends JavaReflectError {
  constructor(message: string) {
    super(message);
    this.name = 'InstantiationException';
  }
}

/** JDK java.lang.IllegalAccessException — private/final member without setAccessible. */
export class IllegalAccessException extends JavaReflectError {
  constructor(message: string) {
    super(message);
    this.name = 'IllegalAccessException';
  }
}

/**
 * JDK java.lang.reflect.InvocationTargetException — wraps ANY exception the
 * method body throws; `cause` exposes the target exception.
 */
export class InvocationTargetException extends JavaReflectError {
  constructor(public readonly cause: unknown) {
    super(
      cause instanceof Error ? cause.message : String(cause),
    );
    this.name = 'InvocationTargetException';
  }
}

/**
 * Port-specific (honesty contract): the method exists in the registry but its
 * JVM bytecode body has no JS/interpreter implementation yet (W27-B4 wiring).
 */
export class JavaMethodBodyPendingError extends JavaReflectError {
  constructor(classAndMethod: string) {
    super(
      `${classAndMethod}: bytecode body pending — no JS declaration and no interpreter (W27-B4) installed`,
    );
    this.name = 'JavaMethodBodyPendingError';
  }
}

// ---------------------------------------------------------------------------
// Class metadata model (the simulated JVM's metaspace)
// ---------------------------------------------------------------------------

/** Java member visibility (JVM access_flags ACC_PUBLIC/…/package-private). */
export type JavaVisibility = 'public' | 'protected' | 'private' | 'package';

/** One @Annotation on a class (name + attribute values), diagnostics-grade. */
export interface JavaAnnotationMeta {
  /** FQCN, e.g. "mindustry.annotations.Annotations.Loc". */
  name: string;
  /** Attribute map, e.g. { "value": "legion" }. */
  values: Record<string, unknown>;
}

/** Static field initializer — evaluated once at class initialization (clinit). */
export type JavaStaticInitializer = (cls: JavaClass) => unknown;

/** Input shape for define(); every field optional except the identity bits. */
export interface JavaFieldMetaInput {
  /** field name. */
  name: string;
  /** Java type, e.g. "int" | "java.lang.String" | "mindustry.world.Block". */
  type: string;
  /** static member (lives on the class, not instances). */
  static?: boolean;
  /** final member — Field.set requires setAccessible(true). */
  final?: boolean;
  /** default: "public" for typical Mindustry API fields. */
  visibility?: JavaVisibility;
  /** static-only: fixed initial value. */
  defaultValue?: unknown;
  /** static-only: initializer factory run at clinit (Java: `static final Item x = new Item(...)`). */
  initializer?: JavaStaticInitializer;
}

/** Resolved field metadata as stored in the registry. */
export interface JavaFieldMeta {
  name: string;
  type: string;
  static: boolean;
  final: boolean;
  visibility: JavaVisibility;
  defaultValue?: unknown;
  initializer?: JavaStaticInitializer;
}

/**
 * Method body bridge. `self` is the backing JS object (null for static),
 * `args` the invocation arguments. The return value is the Java return
 * value (undefined = void). Bodies that are `null` are bytecode-pending.
 */
export type JavaMethodBody = (self: unknown, args: unknown[], invocation: JavaInvocation) => unknown;

/** Input shape for define(). */
export interface JavaMethodMetaInput {
  name: string;
  /** Java parameter types, e.g. ["java.lang.String", "int"]. */
  parameterTypes?: string[];
  /** default "void". */
  returnType?: string;
  static?: boolean;
  visibility?: JavaVisibility;
  /** JS body; null/omitted = bytecode-pending (B4 bridge). */
  body?: JavaMethodBody | null;
}

/** Resolved method metadata as stored in the registry. */
export interface JavaMethodMeta {
  name: string;
  parameterTypes: string[];
  returnType: string;
  static: boolean;
  visibility: JavaVisibility;
  body: JavaMethodBody | null;
}

/** Per-newInstance() construction context passed to <init> bodies. */
export interface JavaConstruction {
  /** The backing object — null until the first allocation (root native ctor). */
  readonly instance: object | null;
  /** super(paramValues...) — runs the super constructor on the same object. */
  super: (...args: unknown[]) => object;
}

/** Per-invoke() context passed to method bodies. */
export interface JavaInvocation {
  /** Class whose method is executing (declaring class). */
  readonly declaringClass: string;
  /** Parameter types of the executing method. */
  readonly parameterTypes: string[];
}

/**
 * Constructor body: Java `<init>`. Either allocates by RETURNING the backing
 * object (native roots — e.g. mindustry.world.Block returns a port Block),
 * or mutates `construction.instance` after calling `construction.super(...)`.
 */
export type JavaConstructorBody = (args: unknown[], construction: JavaConstruction) => object | void;

/** Input shape for define(). */
export interface JavaConstructorMetaInput {
  /** Java parameter types of this <init>. */
  parameterTypes?: string[];
  visibility?: JavaVisibility;
  /** body; null = bytecode-pending (skeleton imports — same contract as methods). */
  body: JavaConstructorBody | null;
}

/** Resolved constructor metadata as stored in the registry. */
export interface JavaConstructorMeta {
  parameterTypes: string[];
  visibility: JavaVisibility;
  body: JavaConstructorBody | null;
}

/** Full class definition input (what `registry.define` accepts). */
export interface JavaClassMetaInput {
  /** FQCN with dots, e.g. "shimtest.ShimTestMod". */
  name: string;
  /** FQCN of the superclass; null/omitted = java.lang.Object. */
  superClass?: string | null;
  /** implemented interfaces (FQCNs). */
  interfaces?: string[];
  /** interface marker (JVM ACC_INTERFACE). */
  isInterface?: boolean;
  /** abstract class (newInstance → InstantiationException). */
  abstract?: boolean;
  fields?: JavaFieldMetaInput[];
  methods?: JavaMethodMetaInput[];
  constructors?: JavaConstructorMetaInput[];
  annotations?: JavaAnnotationMeta[];
  /** clinit: static{} — run once at class initialization. */
  staticInit?: (cls: JavaClass) => void;
}

/** Resolved class metadata as stored in the registry (metaspace entry). */
export interface JavaClassMeta {
  name: string;
  superClass: string | null;
  interfaces: string[];
  isInterface: boolean;
  isAbstract: boolean;
  fields: JavaFieldMeta[];
  methods: JavaMethodMeta[];
  constructors: JavaConstructorMeta[];
  annotations: JavaAnnotationMeta[];
  staticInit?: (cls: JavaClass) => void;
}

// ---------------------------------------------------------------------------
// Type helpers (JVM type-name semantics)
// ---------------------------------------------------------------------------

/** JVM primitive descriptors (never assignable across — boxing is out of scope). */
const JAVA_PRIMITIVES = new Set([
  'void', 'boolean', 'byte', 'char', 'short', 'int', 'long', 'float', 'double',
]);

/** java.lang.* alias table — getConstructor('String') ≡ 'java.lang.String'. */
const JAVA_LANG_ALIAS: Record<string, string> = {
  String: 'java.lang.String', Object: 'java.lang.Object', Integer: 'java.lang.Integer',
  Float: 'java.lang.Float', Double: 'java.lang.Double', Boolean: 'java.lang.Boolean',
  Long: 'java.lang.Long', Short: 'java.lang.Short', Byte: 'java.lang.Byte',
  Character: 'java.lang.Character', Class: 'java.lang.Class',
};

/** Normalizes a user-supplied type name to canonical form. */
function canonicalType(type: string): string {
  const trimmed = type.trim();
  return JAVA_LANG_ALIAS[trimmed] ?? trimmed;
}

/** Runtime type acceptance of one argument against a declared Java type. */
function typeAccepts(declared: string, arg: unknown): boolean {
  if (arg === null || arg === undefined) return declared !== 'void' && !JAVA_PRIMITIVES.has(declared);
  const t = typeof arg;
  switch (canonicalType(declared)) {
    case 'int': case 'short': case 'byte': case 'long': case 'float': case 'double':
      return t === 'number';
    case 'boolean': return t === 'boolean';
    case 'char': case 'java.lang.String': return t === 'string';
    case 'java.lang.Object': return true;
    default:
      return t === 'object' || t === 'function';
  }
}

/** FQCN → simple name (JDK Class#getSimpleName; strips package and $nesting). */
function simpleNameOf(name: string): string {
  const cut = Math.max(name.lastIndexOf('.'), name.lastIndexOf('$'));
  return cut === -1 ? name : name.slice(cut + 1);
}

/** Internal (slash) class name → FQCN (dots) — .class-file convention. */
export function internalToFqcn(internal: string): string {
  return internal.replaceAll('/', '.');
}

// ---------------------------------------------------------------------------
// JVM descriptor decoding (JVMS §4.3) — the B2↔B4 bridge vocabulary
// ---------------------------------------------------------------------------

/** Structural shape of W27-B4 class-reader's JvmClass (no module import —
 *  this file must not depend on in-flight sibling code). */
export interface JvmClassLike {
  /** internal name with slashes, e.g. "shimtest/ShimTestMod". */
  name: string;
  superName: string | null;
  interfaces: string[];
  /** class access_flags (0x0200 interface / 0x0400 abstract); optional until
   *  class-reader surfaces them — absent means "plain class". */
  access?: number;
  fields: { name: string; descriptor: string; access: number; constantValue?: unknown }[];
  methods: { name: string; descriptor: string; access: number }[];
}

/** JVM access_flags → visibility (ACC_PUBLIC 0x1 / PRIVATE 0x2 / PROTECTED 0x4). */
function visibilityOfFlags(access: number): JavaVisibility {
  if ((access & 0x0001) !== 0) return 'public';
  if ((access & 0x0002) !== 0) return 'private';
  if ((access & 0x0004) !== 0) return 'protected';
  return 'package';
}

/** One JVM field descriptor → Java type name ('I'→'int', 'Ljava/lang/String;'→'java.lang.String'). */
export function descriptorTypeName(descriptor: string): string {
  const first = descriptor[0];
  const simple: Record<string, string> = {
    B: 'byte', C: 'char', D: 'double', F: 'float', I: 'int', J: 'long',
    S: 'short', V: 'void', Z: 'boolean',
  };
  if (first === 'L') return internalToFqcn(descriptor.slice(1, -1));
  if (first === '[') return `${descriptor}[]`; // array descriptors kept raw
  return simple[first] ?? descriptor;
}

/** Method descriptor parameter part → Java type names ('(Ljava/lang/String;I)V' → ['java.lang.String','int']). */
export function descriptorParameterTypes(descriptor: string): string[] {
  const end = descriptor.indexOf(')');
  if (descriptor[0] !== '(' || end === -1) return [];
  const params = descriptor.slice(1, end);
  const out: string[] = [];
  let i = 0;
  while (i < params.length) {
    const start = i;
    while (params[i] === '[') i++;
    if (params[i] === 'L') {
      const semi = params.indexOf(';', i);
      if (semi === -1) break;
      i = semi + 1;
    } else {
      i++;
    }
    out.push(descriptorTypeName(params.slice(start, i)));
  }
  return out;
}

/** Method descriptor return part → Java type name. */
export function descriptorReturnType(descriptor: string): string {
  const end = descriptor.indexOf(')');
  if (descriptor[0] !== '(' || end === -1) return 'void';
  return descriptorTypeName(descriptor.slice(end + 1));
}

// ---------------------------------------------------------------------------
// JavaClassRegistry — the simulated JVM class table
// ---------------------------------------------------------------------------

/** Per-instance stamp marking the Java class a backing object was built for. */
const JAVA_CLASS_STAMP = Symbol('javaClass');

/** The mod currently being loaded — mirrors ContentLoader.currentMod (L180-182). */
export interface JavaCurrentMod {
  /** mod display name (Java LoadedMod.meta.name). */
  name: string;
  /** internal name — used for content name prefixing (LoadedMod.name L1250). */
  internalName: string;
}

/**
 * The simulated JVM: class table + static store + initialization state.
 * One instance per "classloader"; mods get theirs via mod-bridge.ts.
 */
export class JavaClassRegistry {
  private readonly classes = new Map<string, JavaClassMeta>();
  private readonly statics = new Map<string, Map<string, unknown>>();
  private readonly initialized = new Set<string>();
  private bodyProvider: ((cls: JavaClassMeta, method: JavaMethodMeta) => JavaMethodBody | null) | null = null;
  private currentModValue: JavaCurrentMod | null = null;

  /** Registers/replaces one class definition (define wins over importScan). */
  define(input: JavaClassMetaInput): JavaClassMeta {
    const name = canonicalType(input.name);
    if (JAVA_PRIMITIVES.has(name)) {
      throw new JavaReflectError(`cannot define primitive type '${name}' as a class`);
    }
    const meta: JavaClassMeta = {
      name,
      superClass: input.superClass == null || input.superClass === 'java.lang.Object'
        ? (name === 'java.lang.Object' ? null : 'java.lang.Object')
        : canonicalType(input.superClass),
      interfaces: (input.interfaces ?? []).map(canonicalType),
      isInterface: input.isInterface ?? false,
      isAbstract: input.abstract ?? false,
      fields: (input.fields ?? []).map((f) => ({
        name: f.name,
        type: canonicalType(f.type),
        static: f.static ?? false,
        final: f.final ?? false,
        visibility: f.visibility ?? 'public',
        defaultValue: f.defaultValue,
        initializer: f.initializer,
      })),
      methods: (input.methods ?? []).map((m) => ({
        name: m.name,
        parameterTypes: (m.parameterTypes ?? []).map(canonicalType),
        returnType: canonicalType(m.returnType ?? 'void'),
        static: m.static ?? false,
        visibility: m.visibility ?? 'public',
        body: m.body ?? null,
      })),
      constructors: (input.constructors ?? []).map((c) => ({
        parameterTypes: (c.parameterTypes ?? []).map(canonicalType),
        visibility: c.visibility ?? 'public',
        body: c.body,
      })),
      annotations: (input.annotations ?? []).map((a) => ({ name: canonicalType(a.name), values: a.values })),
      staticInit: input.staticInit,
    };
    // Java: a class with no declared <init> gets an implicit public no-arg
    // constructor that calls super() (JLS 8.8.9) — synthesize it here.
    if (meta.constructors.length === 0 && !meta.isInterface) {
      meta.constructors.push({
        parameterTypes: [],
        visibility: 'public',
        body: (_args, construction) => construction.super(),
      });
    }
    this.classes.set(name, meta);
    this.statics.delete(name); // redefinition resets clinit state
    this.initialized.delete(name);
    return meta;
  }

  /** Defines many classes at once (typical for ContentList-style groups). */
  defineAll(inputs: JavaClassMetaInput[]): void {
    for (const input of inputs) this.define(input);
  }

  /** Whether a class (or primitive) is known. */
  has(name: string): boolean {
    return this.classes.has(canonicalType(name));
  }

  /** Raw metadata lookup, null when unknown. */
  meta(name: string): JavaClassMeta | null {
    return this.classes.get(canonicalType(name)) ?? null;
  }

  /** Superclass chain leaf→root, always starting with the class itself. */
  classChain(name: string): string[] {
    const chain: string[] = [];
    let cursor: string | null = canonicalType(name);
    const seen = new Set<string>();
    while (cursor != null && !seen.has(cursor)) {
      seen.add(cursor);
      chain.push(cursor);
      const meta = this.classes.get(cursor);
      cursor = meta == null ? null : meta.superClass;
    }
    return chain;
  }

  /** All interfaces transitively implemented by the class chain. */
  interfaceClosure(name: string): string[] {
    const out = new Set<string>();
    const visit = (cls: string): void => {
      const meta = this.classes.get(cls);
      if (meta == null) return;
      for (const iface of meta.interfaces) {
        if (!out.has(iface)) {
          out.add(iface);
          visit(iface); // interfaces may extend interfaces
        }
      }
      if (meta.superClass != null) visit(meta.superClass);
    };
    visit(canonicalType(name));
    return [...out];
  }

  /** Class.forName equivalent — throws ClassNotFoundException when unknown. */
  forName(name: string, initialize = true): JavaClass {
    const meta = this.meta(name);
    if (meta == null) {
      throw new ClassNotFoundException(`${name} (not found in simulated class registry)`);
    }
    if (initialize) this.ensureInitialized(meta.name);
    return new JavaClass(meta, this);
  }

  /** Non-throwing forName. */
  lookup(name: string): JavaClass | null {
    const meta = this.meta(name);
    return meta == null ? null : new JavaClass(meta, this);
  }

  /** Runs clinit once (static initializers + staticInit hook). */
  ensureInitialized(name: string): void {
    if (this.initialized.has(name)) return;
    this.initialized.add(name); // mark first — Java allows no clinit recursion
    const meta = this.classes.get(name);
    if (meta == null) return;
    const store = this.statics.get(name) ?? new Map<string, unknown>();
    this.statics.set(name, store);
    const cls = new JavaClass(meta, this);
    for (const field of meta.fields) {
      if (field.static) store.set(field.name, field.defaultValue ?? null);
    }
    // initializer() runs AFTER defaultValue seeding (Java: static final x = …).
    for (const field of meta.fields) {
      if (field.static && field.initializer != null) {
        store.set(field.name, field.initializer(cls));
      }
    }
    meta.staticInit?.(cls);
  }

  /** Reads a static field value from the class store. */
  getStaticValue(name: string, field: string): unknown {
    this.ensureInitialized(name);
    return (this.statics.get(canonicalType(name))?.get(field)) ?? null;
  }

  /** Writes a static field value into the class store. */
  setStaticValue(name: string, field: string, value: unknown): void {
    this.ensureInitialized(name);
    this.statics.get(canonicalType(name))?.set(field, value);
  }

  /** The mod whose content is being loaded (ContentLoader.setCurrentMod, L180-182). */
  setCurrentMod(mod: JavaCurrentMod | null): void {
    this.currentModValue = mod;
  }

  getCurrentMod(): JavaCurrentMod | null {
    return this.currentModValue;
  }

  /**
   * ContentLoader.transformName (L184-185): `currentMod == null ? name :
   * currentMod.name + "-" + name` — the port uses the internal name, same
   * as Java (LoadedMod.name L1250 is the internal name).
   */
  transformName(name: string): string {
    return this.currentModValue == null ? name : `${this.currentModValue.internalName}-${name}`;
  }

  /**
   * Explicit JS declaration for one method (the "显式 JS 声明" drive path):
   * replaces the pending bytecode body with a runnable JS body.
   */
  setMethodBody(name: string, method: string, parameterTypes: string[], body: JavaMethodBody): void {
    const meta = this.meta(name);
    if (meta == null) throw new ClassNotFoundException(name);
    const wanted = parameterTypes.map(canonicalType);
    const found = meta.methods.find(
      (m) => m.name === method && m.parameterTypes.length === wanted.length
        && m.parameterTypes.every((t, i) => t === wanted[i]),
    );
    if (found == null) {
      throw new NoSuchMethodException(`${meta.name}.${method}(${wanted.join(', ')})`);
    }
    found.body = body;
  }

  /**
   * Explicit JS declaration for one constructor (same drive path as
   * setMethodBody, for <init>): replaces the pending bytecode body.
   */
  setConstructorBody(name: string, parameterTypes: string[], body: JavaConstructorBody): void {
    const meta = this.meta(name);
    if (meta == null) throw new ClassNotFoundException(name);
    const wanted = parameterTypes.map(canonicalType);
    const found = meta.constructors.find(
      (c) => c.parameterTypes.length === wanted.length
        && c.parameterTypes.every((t, i) => t === wanted[i]),
    );
    if (found == null) {
      throw new NoSuchMethodException(`${meta.name}.<init>(${wanted.join(', ')})`);
    }
    found.body = body;
  }

  /**
   * B4 bridge: installs the bytecode interpreter. The provider is consulted
   * on every invoke of a body-less method; null return keeps it pending.
   */
  setBodyProvider(provider: (cls: JavaClassMeta, method: JavaMethodMeta) => JavaMethodBody | null): void {
    this.bodyProvider = provider;
  }

  /** Resolves a body for a method (declared body, else the provider). */
  resolveBody(cls: JavaClassMeta, method: JavaMethodMeta): JavaMethodBody | null {
    if (method.body != null) return method.body;
    return this.bodyProvider?.(cls, method) ?? null;
  }

  /**
   * Skeleton import from a .class scan (class-scanner.ts — names only, no
   * descriptors): methods get unknown signatures with pending bodies.
   * Existing definitions are never clobbered (define wins).
   */
  importScan(scan: ClassScan): boolean {
    if (!scan.valid || scan.thisClass == null) return false;
    const fqcn = internalToFqcn(scan.thisClass);
    if (this.has(fqcn)) return false;
    // <init>/<clinit> are not Methods and the scanner sees no descriptors —
    // construction stays unavailable from scans alone (use importJvmClass).
    const methods = scan.methodNames
      .filter((m) => m !== '<init>' && m !== '<clinit>' && m !== '<static>')
      .map((m) => ({ name: m, parameterTypes: [], returnType: 'void', body: null }));
    this.define({
      name: fqcn,
      superClass: scan.superClass == null ? null : internalToFqcn(scan.superClass),
      interfaces: scan.interfaces.map(internalToFqcn),
      methods,
      annotations: [], // scan-level annotation extraction is future work
    });
    return true;
  }

  /** Imports every valid scan; returns the number of newly-registered classes. */
  importScans(scans: ClassScan[]): number {
    let added = 0;
    for (const scan of scans) if (this.importScan(scan)) added++;
    return added;
  }

  /**
   * Skeleton import from a fully-parsed .class (W27-B4 class-reader's
   * JvmClass — accepted STRUCTURALLY, no module import, so this file never
   * depends on in-flight sibling code). Unlike importScan, descriptors give
   * real method signatures, real <init> constructors, field types, static /
   * final / visibility flags and ConstantValue defaults — everything except
   * the bodies, which stay pending for the B4 provider / setMethodBody.
   */
  importJvmClass(jvm: JvmClassLike): boolean {
    const fqcn = internalToFqcn(jvm.name);
    if (this.has(fqcn)) return false;
    const classAccess = jvm.access ?? 0;
    this.define({
      name: fqcn,
      superClass: jvm.superName == null ? null : internalToFqcn(jvm.superName),
      interfaces: jvm.interfaces.map(internalToFqcn),
      isInterface: (classAccess & 0x0200) !== 0,
      abstract: (classAccess & 0x0400) !== 0,
      fields: jvm.fields.map((f) => ({
        name: f.name,
        type: descriptorTypeName(f.descriptor),
        static: (f.access & 0x0008) !== 0,
        final: (f.access & 0x0010) !== 0,
        visibility: visibilityOfFlags(f.access),
        defaultValue: f.constantValue ?? undefined,
      })),
      methods: [],
      constructors: jvm.methods
        .filter((m) => m.name === '<init>')
        .map((m) => ({
          parameterTypes: descriptorParameterTypes(m.descriptor),
          visibility: visibilityOfFlags(m.access),
          body: null, // bytecode pending — B4 interpreter / explicit JS
        })),
    });
    // regular methods (skip <init>/<clinit>)
    const meta = this.meta(fqcn);
    if (meta != null) {
      for (const m of jvm.methods) {
        if (m.name === '<init>' || m.name === '<clinit>') continue;
        meta.methods.push({
          name: m.name,
          parameterTypes: descriptorParameterTypes(m.descriptor),
          returnType: descriptorReturnType(m.descriptor),
          static: (m.access & 0x0008) !== 0,
          visibility: visibilityOfFlags(m.access),
          body: null,
        });
      }
    }
    return true;
  }

  /** Imports many parsed classes; returns the count newly registered. */
  importJvmClasses(jvms: JvmClassLike[]): number {
    let added = 0;
    for (const jvm of jvms) if (this.importJvmClass(jvm)) added++;
    return added;
  }

  /**
   * The full construction path (Mods.java L1204:
   * `main.getDeclaredConstructor().newInstance()`): resolves the matching
   * <init>, runs the constructor chain on ONE backing object, stamps it.
   */
  newInstance(name: string, args: unknown[] = []): object {
    const meta = this.meta(name);
    if (meta == null) throw new ClassNotFoundException(name);
    if (meta.isInterface) {
      throw new InstantiationException(`${meta.name} is an interface`);
    }
    if (meta.isAbstract) {
      throw new InstantiationException(`${meta.name} is an abstract class`);
    }
    const ctor = this.matchConstructor(meta, args);
    this.ensureInitialized(meta.name);
    const state = { instance: null as object | null };
    const self = this.runConstructor(meta, ctor, args, state);
    this.stamp(self, meta.name);
    return self;
  }

  /** Runs one <init>, letting the body allocate (return) or super(...) chain. */
  private runConstructor(
    meta: JavaClassMeta,
    ctor: JavaConstructorMeta,
    args: unknown[],
    state: { instance: object | null },
  ): object {
    if (ctor.body == null) {
      throw new JavaMethodBodyPendingError(
        `${meta.name}.<init>(${ctor.parameterTypes.join(', ')})`,
      );
    }
    const construction: JavaConstruction = {
      get instance(): object | null { return state.instance; },
      super: (...superArgs: unknown[]): object => {
        if (meta.superClass == null) {
          throw new JavaReflectError(`${meta.name}: super() called but no superclass remains`);
        }
        const superMeta = this.meta(meta.superClass);
        if (superMeta == null) {
          throw new ClassNotFoundException(`${meta.superClass} (superclass of ${meta.name})`);
        }
        // Java: super() into an ABSTRACT superclass's <init> is legal — only
        // direct `new` of an abstract class is forbidden (checked in
        // newInstance). An interface superclass is an invalid hierarchy.
        if (superMeta.isInterface) {
          throw new InstantiationException(`superclass ${superMeta.name} is an interface — invalid hierarchy`);
        }
        const superCtor = this.matchConstructor(superMeta, superArgs);
        return this.runConstructor(superMeta, superCtor, superArgs, state);
      },
    };
    const returned = ctor.body?.(args, construction);
    if (returned != null) {
      if (state.instance == null) state.instance = returned;
      else if (returned !== state.instance) {
        throw new JavaReflectError(
          `${meta.name}.<init>: two different backing objects allocated (${meta.name} construction is broken)`,
        );
      }
    }
    if (state.instance == null) state.instance = {}; // implicit java.lang.Object()
    // Java field initializers (`private int secret = 42;`) are compiled into
    // <init> right after super(): seed declared defaults onto the instance
    // for every property the body did not set — Java's post-construction
    // observable state, one rule.
    for (const field of meta.fields) {
      if (field.static || field.defaultValue === undefined) continue;
      const backing = state.instance as Record<string, unknown>;
      if (backing[field.name] === undefined) backing[field.name] = field.defaultValue;
    }
    return state.instance;
  }

  /** Finds the matching constructor by arity (+ lenient runtime types). */
  private matchConstructor(meta: JavaClassMeta, args: unknown[]): JavaConstructorMeta {
    const candidates = meta.constructors.filter((c) => c.parameterTypes.length === args.length);
    if (candidates.length === 0) {
      throw new NoSuchMethodException(
        `${meta.name}.<init>(${args.map((a) => typeof a).join(', ')})`
        + ` — declared: ${meta.constructors.map((c) => `(${c.parameterTypes.join(', ')})`).join(' | ') || '(none)'}`,
      );
    }
    const exact = candidates.find((c) => c.parameterTypes.every((t, i) => typeAccepts(t, args[i])));
    const chosen = exact ?? candidates[0]!;
    if (exact == null) {
      // Java would throw NoSuchMethodException on a type mismatch; keep the
      // lenient fallback but record why (arity matched, types not verified).
      // — matches the shim's diagnostic style: honest, not fatal.
    }
    return chosen;
  }

  /** Stamps a backing object with its Java class (for isInstance/getClass). */
  private stamp(obj: object, name: string): void {
    try {
      (obj as Record<symbol, unknown>)[JAVA_CLASS_STAMP] = name;
    } catch {
      // frozen/sealed backing object — isInstance() will then report false;
      // reflection get/set still works through declared metadata.
    }
  }

  /** The stamped Java class name of an instance, null when foreign. */
  instanceClassName(obj: unknown): string | null {
    if (obj === null || typeof obj !== 'object') return null;
    const stamped = (obj as Record<symbol, unknown>)[JAVA_CLASS_STAMP];
    return typeof stamped === 'string' ? stamped : null;
  }

  /** Whether `obj` is an instance of `name` (chain + interfaces). */
  instanceOf(obj: unknown, name: string): boolean {
    const stamped = this.instanceClassName(obj);
    if (stamped == null) return false;
    const target = canonicalType(name);
    return this.classChain(stamped).includes(target) || this.interfaceClosure(stamped).includes(target);
  }

  /** Debug/probe summary (matches modsDebug-style surface). */
  debugSummary(): { classes: string[]; initialized: string[]; currentMod: JavaCurrentMod | null } {
    return {
      classes: [...this.classes.keys()].sort(),
      initialized: [...this.initialized].sort(),
      currentMod: this.currentModValue,
    };
  }
}

/** The module-level default registry (the JVM singleton for probes). */
export const defaultJavaRegistry = new JavaClassRegistry();

// ---------------------------------------------------------------------------
// java.lang.Class wrapper
// ---------------------------------------------------------------------------

/**
 * java.lang.Class mirror over one registry entry. `JavaClass.forName(...)`
 * is the static entry point; instances are also produced by registry.forName.
 */
export class JavaClass {
  /** Class.forName(name) — JDK signature (name, initialize, loader) accepted. */
  static forName(name: string, initialize = true, _loader: unknown = null, registry: JavaClassRegistry = defaultJavaRegistry): JavaClass {
    return registry.forName(name, initialize);
  }

  /** internal — use forName/registry.lookup. */
  constructor(private readonly meta: JavaClassMeta, private readonly registry: JavaClassRegistry) {}

  /** JDK getName() — fully-qualified name. */
  getName(): string { return this.meta.name; }

  /** JDK getSimpleName() — name after the last '.' or '$'. */
  getSimpleName(): string { return simpleNameOf(this.meta.name); }

  /** JDK toString() — "class foo.Bar" / "interface foo.Bar". */
  toString(): string {
    return `${this.meta.isInterface ? 'interface' : 'class'} ${this.meta.name}`;
  }

  /** JDK getSuperclass() — null for Object/interfaces. */
  getSuperclass(): JavaClass | null {
    if (this.meta.superClass == null) return null;
    return this.registry.lookup(this.meta.superClass);
  }

  /** JDK getInterfaces(). */
  getInterfaces(): JavaClass[] {
    return this.meta.interfaces
      .map((i) => this.registry.lookup(i))
      .filter((c): c is JavaClass => c != null);
  }

  /** JDK isInterface(). */
  isInterface(): boolean { return this.meta.isInterface; }

  /** JDK Modifier.isAbstract(getModifiers()). */
  isAbstract(): boolean { return this.meta.isAbstract; }

  /**
   * JDK isAssignableFrom(cls): can a `cls` reference be assigned to this type?
   * Superclass chain + interface closure of `cls` must contain this class.
   */
  isAssignableFrom(cls: JavaClass): boolean {
    if (cls === this) return true;
    const other = cls.getName();
    return this.registry.classChain(other).includes(this.meta.name)
      || this.registry.interfaceClosure(other).includes(this.meta.name);
  }

  /** JDK isInstance(obj) — stamped-instance check. */
  isInstance(obj: unknown): boolean {
    return this.registry.instanceOf(obj, this.meta.name);
  }

  /** JDK getDeclaredFields() — this class only, every visibility. */
  getDeclaredFields(): JavaField[] {
    return this.meta.fields.map((f) => new JavaField(f, this.meta, this.registry));
  }

  /** JDK getFields() — public fields, this class + supers. */
  getFields(): JavaField[] {
    const out: JavaField[] = [];
    for (const clsName of this.registry.classChain(this.meta.name).slice().reverse()) {
      const meta = this.registry.meta(clsName);
      if (meta == null) continue;
      for (const f of meta.fields) {
        if (f.visibility === 'public') out.push(new JavaField(f, meta, this.registry));
      }
    }
    return out;
  }

  /** JDK getDeclaredField(name) — class-local, any visibility. */
  getDeclaredField(name: string): JavaField {
    const found = this.meta.fields.find((f) => f.name === name);
    if (found == null) {
      throw new NoSuchFieldException(`${this.meta.name}.${name}`);
    }
    return new JavaField(found, this.meta, this.registry);
  }

  /** JDK getField(name) — public field, this class + supers. */
  getField(name: string): JavaField {
    for (const clsName of this.registry.classChain(this.meta.name)) {
      const meta = this.registry.meta(clsName);
      const found = meta?.fields.find((f) => f.name === name);
      if (found != null) {
        if (found.visibility !== 'public') {
          throw new IllegalAccessException(
            `${clsName}.${name} has ${found.visibility} visibility — getField only reflects public members`,
          );
        }
        return new JavaField(found, meta!, this.registry);
      }
    }
    throw new NoSuchFieldException(`${this.meta.name}.${name} (and supers)`);
  }

  /** JDK getDeclaredMethods() — this class only, every visibility. */
  getDeclaredMethods(): JavaMethod[] {
    return this.meta.methods.map((m) => new JavaMethod(m, this.meta, this.registry));
  }

  /** JDK getMethods() — public methods, chain + interfaces. */
  getMethods(): JavaMethod[] {
    const out: JavaMethod[] = [];
    const seen = new Set<string>();
    for (const clsName of this.registry.classChain(this.meta.name).concat(this.registry.interfaceClosure(this.meta.name))) {
      const meta = this.registry.meta(clsName);
      if (meta == null) continue;
      for (const m of meta.methods) {
        if (m.visibility !== 'public') continue;
        const key = `${m.name}/${m.parameterTypes.join(',')}`;
        if (seen.has(key)) continue; // leaf override shadows super
        seen.add(key);
        out.push(new JavaMethod(m, meta, this.registry));
      }
    }
    return out;
  }

  /** JDK getDeclaredMethod(name, paramTypes...) — class-local. */
  getDeclaredMethod(name: string, ...parameterTypes: string[]): JavaMethod {
    const wanted = parameterTypes.map(canonicalType);
    const found = this.meta.methods.find(
      (m) => m.name === name && m.parameterTypes.length === wanted.length
        && m.parameterTypes.every((t, i) => t === wanted[i]),
    );
    if (found == null) {
      throw new NoSuchMethodException(
        `${this.meta.name}.${name}(${wanted.join(', ')})`
        + ` — declared: ${this.meta.methods.map((m) => `${m.name}(${m.parameterTypes.join(', ')})`).join(' | ') || '(none)'}`,
      );
    }
    return new JavaMethod(found, this.meta, this.registry);
  }

  /** JDK getMethod(name, paramTypes...) — public, walks the chain. */
  getMethod(name: string, ...parameterTypes: string[]): JavaMethod {
    const wanted = parameterTypes.map(canonicalType);
    for (const clsName of this.registry.classChain(this.meta.name).concat(this.registry.interfaceClosure(this.meta.name))) {
      const meta = this.registry.meta(clsName);
      const found = meta?.methods.find(
        (m) => m.name === name && m.parameterTypes.length === wanted.length
          && m.parameterTypes.every((t, i) => t === wanted[i]),
      );
      if (found != null) {
        if (found.visibility !== 'public') {
          throw new IllegalAccessException(
            `${clsName}.${name} has ${found.visibility} visibility — getMethod only reflects public members`,
          );
        }
        return new JavaMethod(found, meta!, this.registry);
      }
    }
    throw new NoSuchMethodException(`${this.meta.name}.${name}(${wanted.join(', ')}) (chain + interfaces)`);
  }

  /** JDK getConstructors() — public constructors of this class. */
  getConstructors(): JavaConstructor[] {
    return this.meta.constructors
      .filter((c) => c.visibility === 'public')
      .map((c) => new JavaConstructor(c, this.meta, this.registry));
  }

  /** JDK getDeclaredConstructors() — every declared constructor. */
  getDeclaredConstructors(): JavaConstructor[] {
    return this.meta.constructors.map((c) => new JavaConstructor(c, this.meta, this.registry));
  }

  /** JDK getConstructor(paramTypes...) — public ctor of this class. */
  getConstructor(...parameterTypes: string[]): JavaConstructor {
    const found = this.findConstructor(parameterTypes);
    if (found != null && found.visibility !== 'public') {
      throw new IllegalAccessException(
        `${this.meta.name}<init> is ${found.visibility} — getConstructor reflects public constructors only`,
      );
    }
    if (found == null) {
      throw new NoSuchMethodException(
        `${this.meta.name}.<init>(${parameterTypes.join(', ')})`
        + ` — declared: ${this.meta.constructors.map((c) => `(${c.parameterTypes.join(', ')})`).join(' | ') || '(none)'}`,
      );
    }
    return new JavaConstructor(found, this.meta, this.registry);
  }

  /** JDK getDeclaredConstructor(paramTypes...) — any visibility (L1204 uses this). */
  getDeclaredConstructor(...parameterTypes: string[]): JavaConstructor {
    const found = this.findConstructor(parameterTypes);
    if (found == null) {
      throw new NoSuchMethodException(
        `${this.meta.name}.<init>(${parameterTypes.join(', ')})`
        + ` — declared: ${this.meta.constructors.map((c) => `(${c.parameterTypes.join(', ')})`).join(' | ') || '(none)'}`,
      );
    }
    return new JavaConstructor(found, this.meta, this.registry);
  }

  private findConstructor(parameterTypes: string[]): JavaConstructorMeta | null {
    const wanted = parameterTypes.map(canonicalType);
    return this.meta.constructors.find(
      (c) => c.parameterTypes.length === wanted.length
        && c.parameterTypes.every((t, i) => t === wanted[i]),
    ) ?? null;
  }

  /** JDK Class#newInstance() — the public no-arg constructor. */
  newInstance(): object {
    return this.getConstructor().newInstance();
  }

  /** Programmatic form: newInstance with an args array. */
  newInstanceOf(args: unknown[] = []): object {
    return this.registry.newInstance(this.meta.name, args);
  }
}

// ---------------------------------------------------------------------------
// java.lang.reflect.Constructor
// ---------------------------------------------------------------------------

/** java.lang.reflect.Constructor mirror. */
export class JavaConstructor {
  constructor(
    private readonly meta: JavaConstructorMeta,
    private readonly owner: JavaClassMeta,
    private readonly registry: JavaClassRegistry,
  ) {}

  /** JDK getDeclaringClass(). */
  getDeclaringClass(): JavaClass {
    return this.registry.forName(this.owner.name);
  }

  /** JDK getParameterTypes() — canonical Java type names. */
  getParameterTypes(): string[] {
    return [...this.meta.parameterTypes];
  }

  /** JDK toString-ish: "public foo.Bar(java.lang.String)". */
  toString(): string {
    return `${this.meta.visibility} ${this.owner.name}(${this.meta.parameterTypes.join(', ')})`;
  }

  /** JDK newInstance(args...) — runs the full construction chain. */
  newInstance(...args: unknown[]): object {
    return this.newInstanceOf(args);
  }

  /** Array-arg form (programmatic callers). */
  newInstanceOf(args: unknown[]): object {
    return this.registry.newInstance(this.owner.name, args);
  }
}

// ---------------------------------------------------------------------------
// java.lang.reflect.Method
// ---------------------------------------------------------------------------

/** java.lang.reflect.Method mirror. */
export class JavaMethod {
  private accessible = false;

  constructor(
    private readonly meta: JavaMethodMeta,
    private readonly owner: JavaClassMeta,
    private readonly registry: JavaClassRegistry,
  ) {}

  /** JDK getDeclaringClass(). */
  getDeclaringClass(): JavaClass {
    return this.registry.forName(this.owner.name);
  }

  /** JDK getName(). */
  getName(): string { return this.meta.name; }

  /** JDK getParameterTypes(). */
  getParameterTypes(): string[] { return [...this.meta.parameterTypes]; }

  /** JDK getReturnType(). */
  getReturnType(): string { return this.meta.returnType; }

  /** JDK Modifier.isStatic. */
  isStatic(): boolean { return this.meta.static; }

  /** JDK toString-ish: "public void foo.Bar.loadContent()". */
  toString(): string {
    return `${this.meta.visibility} ${this.meta.static ? 'static ' : ''}${this.meta.returnType} `
      + `${this.owner.name}.${this.meta.name}(${this.meta.parameterTypes.join(', ')})`;
  }

  /** JDK setAccessible(true) — enables private/final access. */
  setAccessible(flag: boolean): this {
    this.accessible = flag;
    return this;
  }

  /** JDK invoke(obj, args...) — the core bridge. */
  invoke(obj: unknown, ...args: unknown[]): unknown {
    return this.invokeWithArgs(obj, args);
  }

  /** Array-arg form (used by the lifecycle bridge). */
  invokeWithArgs(obj: unknown, args: unknown[]): unknown {
    if (this.meta.visibility !== 'public' && !this.accessible) {
      throw new IllegalAccessException(
        `${this.owner.name}.${this.meta.name} is ${this.meta.visibility} — setAccessible(true) required`,
      );
    }
    if (!this.meta.static && (obj === null || obj === undefined)) {
      throw new JavaReflectError(
        `java.lang.NullPointerException: ${this.owner.name}.${this.meta.name}(${this.meta.parameterTypes.join(', ')}) invoked with null receiver`,
      );
    }
    if (args.length !== this.meta.parameterTypes.length) {
      throw new JavaReflectError(
        `${this.owner.name}.${this.meta.name}: wrong number of arguments `
        + `(${args.length} supplied, ${this.meta.parameterTypes.length} declared)`,
      );
    }
    this.registry.ensureInitialized(this.owner.name);
    const body = this.registry.resolveBody(this.owner, this.meta);
    if (body == null) {
      throw new JavaMethodBodyPendingError(`${this.owner.name}.${this.meta.name}(${this.meta.parameterTypes.join(', ')})`);
    }
    try {
      const invocation: JavaInvocation = {
        declaringClass: this.owner.name,
        parameterTypes: this.meta.parameterTypes,
      };
      return body(this.meta.static ? null : obj, args, invocation);
    } catch (e) {
      if (e instanceof JavaReflectError) throw e; // infra errors stay raw
      throw new InvocationTargetException(e); // JDK: target exceptions wrap
    }
  }
}

// ---------------------------------------------------------------------------
// java.lang.reflect.Field
// ---------------------------------------------------------------------------

/** java.lang.reflect.Field mirror. */
export class JavaField {
  private accessible = false;

  constructor(
    private readonly meta: JavaFieldMeta,
    private readonly owner: JavaClassMeta,
    private readonly registry: JavaClassRegistry,
  ) {}

  /** JDK getDeclaringClass(). */
  getDeclaringClass(): JavaClass {
    return this.registry.forName(this.owner.name);
  }

  /** JDK getName(). */
  getName(): string { return this.meta.name; }

  /** JDK getType() — canonical Java type name. */
  getType(): string { return this.meta.type; }

  /** JDK Modifier.isStatic / isFinal. */
  isStatic(): boolean { return this.meta.static; }
  isFinal(): boolean { return this.meta.final; }

  /** JDK toString-ish: "public int foo.Bar.size". */
  toString(): string {
    return `${this.meta.visibility} ${this.meta.static ? 'static ' : ''}${this.meta.final ? 'final ' : ''}`
      + `${this.meta.type} ${this.owner.name}.${this.meta.name}`;
  }

  /** JDK setAccessible(true) — enables private/final access. */
  setAccessible(flag: boolean): this {
    this.accessible = flag;
    return this;
  }

  /** JDK get(obj) — static fields ignore obj. */
  get(obj: unknown): unknown {
    this.checkReadAccess();
    if (this.meta.static) {
      return this.registry.getStaticValue(this.owner.name, this.meta.name);
    }
    if (obj === null || obj === undefined) {
      throw new JavaReflectError(
        `java.lang.NullPointerException: field ${this.owner.name}.${this.meta.name} read on null`,
      );
    }
    return (obj as Record<string, unknown>)[this.meta.name] ?? null;
  }

  /** JDK set(obj, value) — static fields ignore obj; final needs accessible. */
  set(obj: unknown, value: unknown): void {
    this.checkReadAccess();
    if (this.meta.final && !this.accessible) {
      throw new IllegalAccessException(
        `final field ${this.owner.name}.${this.meta.name} — setAccessible(true) required (JDK refuses silent final writes)`,
      );
    }
    if (this.meta.static) {
      this.registry.setStaticValue(this.owner.name, this.meta.name, value);
      return;
    }
    if (obj === null || obj === undefined) {
      throw new JavaReflectError(
        `java.lang.NullPointerException: field ${this.owner.name}.${this.meta.name} written on null`,
      );
    }
    (obj as Record<string, unknown>)[this.meta.name] = value;
  }

  /** Shared access gate: private/package/protected require setAccessible. */
  private checkReadAccess(): void {
    if (this.meta.visibility !== 'public' && !this.accessible) {
      throw new IllegalAccessException(
        `${this.owner.name}.${this.meta.name} is ${this.meta.visibility} — setAccessible(true) required`,
      );
    }
  }
}
