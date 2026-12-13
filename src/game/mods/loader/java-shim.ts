/**
 * java-shim.ts — experimental Java mod API shim (W22-J2, Issue 7 part).
 *
 * The web port has no JVM: .class bytecode is NEVER executed. A Java mod
 * loads through a three-stage downgrade ("垫片模式"):
 *
 *   1. detection  — mod.json `java`/`main` flags + .class/.dex presence in
 *                   the archive (Java LoadedMod.isJava + main-file existence).
 *   2. static metadata extraction — a JVM constant-pool scan pulls the UTF8
 *                   string literals out of every .class file (name/content
 *                   hints for the mod list) without running any code.
 *   3. resource passthrough — content/ JSON, sprites and bundles load via
 *                   the J1 loader unchanged; class logic is skipped with an
 *                   explicit log line ("Java code mod: resources loaded,
 *                   logic skipped (experimental)").
 *
 * Java references (v146, 1:1 查证):
 * - mindustry/mod/Mod.java L8-44 — the mod lifecycle surface:
 *     L11-13 getConfigFolder(), L16-18 getConfig(),
 *     L21-23 init() ("after all plugins have been created"),
 *     L26-28 loadContent() ("Called on clientside mods. Load content here."),
 *     L31-33 packSprites(MultiPacker), L36-38/L41-43 command registration.
 *   NOTE: Mod.java has no lastSec/module hooks — those belong to the game's
 *   mindustry.core.Module system, not to mods (correction of the task brief).
 * - mindustry/mod/Plugin.java L3 — `public abstract class Plugin extends Mod`
 *   ("always hidden").
 * - Mods.java L1165 — main-class file inside the zip root:
 *   `mainClass.replace('.', '/') + ".class"`; L1165-1173 android uses
 *   "classes.dex" instead. L1173-1181 — the main class is only *initialized*
 *   when `(mainFile.exists() || meta.java) && enabled && Version.isAtLeast(..)`
 *   (and more); on iOS it throws ("Java class mods are not supported on
 *   iOS", L1183-1185) — the web port is the same class of platform: no
 *   bytecode execution, but unlike iOS it still loads the zip resources.
 * - Mods.java L1280-1282 — LoadedMod.isJava():
 *   `meta.java || main != null || meta.main != null`.
 * - Mods.java L836-843 loadContent(): class mods' loadContent() runs BEFORE
 *   the JSON content folders (content.setCurrentMod(mod) L840-841); the shim
 *   mirrors the order by parsing resources and leaving the class stage empty.
 * - world/Block.java L43 `public class Block extends UnlockableContent
 *   implements Senseable`, ctor L447 `public Block(String name)`.
 * - type/Item.java L18 same class header, ctors L51
 *   `Item(String name, Color color)` / L56 `Item(String name)`.
 * - ctype/UnlockableContent.java L87 `public UnlockableContent(String name)`.
 * - mindustry.ctype.ContentList: NOT present in the v146 ref tree
 *   (mindustry/ctype/ holds Content/ContentType/MappableContent/
 *   UnlockableContent only). v146 class mods register content through
 *   `Vars.content.setCurrentMod(mod)` + UnlockableContent constructors
 *   (Mods.java L840-842). TODO(j2): verify ContentList against a v7 tree
 *   before wiring any class transpiler.
 *
 * The stub classes below (JavaModStub / ShimItem / ShimBlock) are the
 * documented empty API surface a future .class→TS transpiler targets; today
 * they only record calls and no-op so nothing can crash at load time.
 */

import type { ModManifest } from './manifest';
import type { ZipArchive } from './zip-reader';
import type { ContentParseResult } from './content-parser';

// ---------------------------------------------------------------------------
// 1. Java mod detection
// ---------------------------------------------------------------------------

/** Detection result (mirrors LoadedMod.isJava L1280 + loadMod L1165-1173). */
export interface JavaModDetection {
  /** Overall: is this a Java class mod? */
  java: boolean;
  /** mod.json `main` — the fully qualified main class, e.g. "com.foo.BarMod". */
  mainClass: string | null;
  /** Root-resolved zip entry of the main class (null when absent). */
  mainEntry: string | null;
  /** All root-resolved `.class` entry names. */
  classEntries: string[];
  /** classes.dex present (android packaging, loadMod L1163-1164). */
  hasDex: boolean;
}

/** Detects whether an archive is a Java class mod (Mods.java L1163-1173). */
export function detectJavaMod(manifest: ModManifest, archive: ZipArchive): JavaModDetection {
  const root = archive.rootPrefix();
  const classEntries: string[] = [];
  let hasDex = false;
  for (const name of archive.names()) {
    const rel = root.length > 0 && name.startsWith(root) ? name.slice(root.length) : name;
    if (rel.endsWith('.class')) classEntries.push(rel);
    else if (rel === 'classes.dex') hasDex = true;
  }

  const mainClass = manifest.main != null && manifest.main.length > 0 ? manifest.main : null;
  let mainEntry: string | null = null;
  if (mainClass != null) {
    // Mods.java L1165: mainClass.replace('.', '/') + ".class"
    const path = `${mainClass.replaceAll('.', '/')}.class`;
    mainEntry = archive.get(`${root}${path}`) != null || archive.get(path) != null ? path : null;
  }

  // LoadedMod.isJava() L1280-1282 (meta.java || main != null — the resolved
  // `main` is only non-null when the class loaded) + mainFile.exists()
  // (L1173). The port treats any .class/.dex payload as Java too: J1 stores
  // `java` from the manifest alone, which misses unflagged class mods.
  const java = manifest.java || mainClass != null || classEntries.length > 0 || hasDex;
  return { java, mainClass, mainEntry, classEntries, hasDex };
}

// ---------------------------------------------------------------------------
// 2. .class constant-pool scanner (JVM class file format, JVMS §4)
// ---------------------------------------------------------------------------

/** One .class file scan: this/super class names + printable UTF8 literals. */
export interface ClassFileScan {
  /** e.g. "com/foo/BarMod" (binary name, slashes). */
  thisClass: string | null;
  /** e.g. "mindustry/mod/Mod"; null for java/lang/Object itself. */
  superClass: string | null;
  /** Printtable constant-pool literals (descriptors/attribute names removed). */
  literals: string[];
}

/** JVM attribute + structural names — never mod metadata. */
const JVM_NOISE = new Set([
  'Code', 'LineNumberTable', 'LocalVariableTable', 'LocalVariableTypeTable',
  'SourceFile', 'InnerClasses', 'OuterClasses', 'EnclosingMethod', 'Signature',
  'StackMapTable', 'ConstantValue', 'Exceptions', 'MethodParameters',
  'BootstrapMethods', 'NestHost', 'NestMembers', 'PermittedSubclasses',
  'Deprecated', 'Record', 'Synthetic', 'RuntimeVisibleAnnotations',
  'RuntimeInvisibleAnnotations', 'RuntimeVisibleParameterAnnotations',
  'RuntimeInvisibleParameterAnnotations', 'RuntimeVisibleTypeAnnotations',
  'RuntimeInvisibleTypeAnnotations', 'AnnotationDefault', 'Module',
  'ModulePackages', 'ModuleMainClass', 'SourceDebugExtension', 'this',
  'Ljava/lang/Object;', 'Code_attribute', 'MethodParameters',
]);

const UTF8_BUDGET = 512;

/** Printable, non-descriptor UTF8 constant check. */
function isUsefulLiteral(s: string): boolean {
  if (s.length === 0 || s.length > 256) return false;
  // descriptors ("()V", "Lcom/foo;"), signatures and binary names carry
  // ( ) ; / [ — everything useful for display is plain text.
  if (/[();/[\]']/ .test(s)) return false;
  if (JVM_NOISE.has(s)) return false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x7f || c === 0xfffd) return false;
  }
  return true;
}

/**
 * Parses one .class file's constant pool (JVMS §4.4) and extracts metadata.
 * Returns null on any structural deviation — a malformed file must never
 * break the mod load (graceful skip, counted as unreadable).
 */
export function scanClassFile(data: Uint8Array): ClassFileScan | null {
  if (data.byteLength < 10) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (view.getUint32(0) !== 0xCAFEBABE) return null;

  let p = 8; // magic(4) + minor(2) + major(2)
  if (p + 2 > data.byteLength) return null;
  const count = view.getUint16(p);
  p += 2;

  const utf8Pool = new Map<number, string>(); // slot → text
  const classToUtf8 = new Map<number, number>(); // CONSTANT_Class slot → utf8 slot
  const decoder = new TextDecoder('utf-8', { fatal: false });

  for (let i = 1; i < count; i++) {
    if (p + 1 > data.byteLength) return null;
    const tag = view.getUint8(p);
    p += 1;
    switch (tag) {
      case 1: { // CONSTANT_Utf8: u2 length + bytes (modified UTF-8)
        if (p + 2 > data.byteLength) return null;
        const len = view.getUint16(p);
        p += 2;
        if (p + len > data.byteLength) return null;
        if (utf8Pool.size < UTF8_BUDGET) {
          utf8Pool.set(i, decoder.decode(data.subarray(p, p + len)));
        }
        p += len;
        break;
      }
      case 3: case 4: p += 4; break; // Integer / Float
      case 5: case 6: { // Long / Double — occupy TWO pool slots
        p += 8;
        i++;
        break;
      }
      case 7: { // CONSTANT_Class: u2 name_index → Utf8
        if (p + 2 > data.byteLength) return null;
        classToUtf8.set(i, view.getUint16(p));
        p += 2;
        break;
      }
      case 8: case 16: case 19: case 20: p += 2; break; // String/MethodType/Module/Package
      case 9: case 10: case 11: case 12: case 17: case 18: p += 4; break;
      case 15: p += 3; break; // MethodHandle: u1 kind + u2 index
      default:
        return null; // unknown tag → malformed/unsupported (records etc. are fine, they aren't pool tags)
    }
  }

  if (p + 6 > data.byteLength) return null;
  p += 2; // access_flags
  const thisIdx = view.getUint16(p);
  p += 2;
  const superIdx = view.getUint16(p);

  const resolveClass = (slot: number): string | null => {
    const utf8Idx = classToUtf8.get(slot);
    return utf8Idx == null ? null : (utf8Pool.get(utf8Idx) ?? null);
  };

  const literals = [...utf8Pool.values()].filter(isUsefulLiteral);
  return {
    thisClass: resolveClass(thisIdx),
    superClass: superIdx === 0 ? null : resolveClass(superIdx),
    literals,
  };
}

/** Aggregate scan of every .class file in the archive. */
export interface JavaClassScan {
  /** .class files successfully parsed. */
  classes: number;
  /** .class files present but unreadable (malformed/truncated). */
  unreadable: number;
  /** Binary name of the manifest main class when its file was found. */
  mainClassName: string | null;
  /** Superclass of the main class, e.g. "mindustry/mod/Mod" / Plugin. */
  mainSuperClass: string | null;
  /** Distinct superclasses across all scanned classes (mod API surface use). */
  superClasses: string[];
  /** Merged printable literals, deduped (capped — display metadata only). */
  constants: string[];
  /** Literals that look like Mindustry content names ("my-ore" style). */
  contentHints: string[];
}

const MAX_CONSTANTS = 256;
const MAX_HINTS = 128;

/** Scans every .class entry of the archive (never executes anything). */
export function scanJavaClasses(archive: ZipArchive, detection: JavaModDetection): JavaClassScan {
  const root = archive.rootPrefix();
  const result: JavaClassScan = {
    classes: 0, unreadable: 0, mainClassName: null, mainSuperClass: null,
    superClasses: [], constants: [], contentHints: [],
  };
  const seenConstants = new Set<string>();
  const seenSupers = new Set<string>();

  for (const rel of detection.classEntries) {
    const entry = archive.get(`${root}${rel}`) ?? archive.get(rel);
    if (entry == null) continue;
    const scan = scanClassFile(entry.data);
    if (scan == null) {
      result.unreadable++;
      continue;
    }
    result.classes++;
    if (scan.superClass != null && !seenSupers.has(scan.superClass)) {
      seenSupers.add(scan.superClass);
      result.superClasses.push(scan.superClass);
    }
    if (rel === detection.mainEntry) {
      result.mainClassName = scan.thisClass;
      result.mainSuperClass = scan.superClass;
    }
    for (const literal of scan.literals) {
      if (seenConstants.size >= MAX_CONSTANTS) break;
      if (!seenConstants.has(literal)) {
        seenConstants.add(literal);
        result.constants.push(literal);
      }
    }
  }

  // Content names registered via constructors (new Item("my-ore")) surface as
  // plain lowercase-hyphen literals in the pool — heuristic display hints.
  for (const literal of result.constants) {
    if (result.contentHints.length >= MAX_HINTS) break;
    if (/^[a-z][a-z0-9_-]{1,62}$/.test(literal)) result.contentHints.push(literal);
  }
  return result;
}

// ---------------------------------------------------------------------------
// 3. API shim surface — documented empty implementations
// ---------------------------------------------------------------------------

/** arc.util.CommandHandler subset used by Mod.register*Commands (L36-43). */
export interface CommandHandlerStub {
  register(name: string, params: string, runner: (args: string[]) => void): void;
}

/** mindustry.graphics.MultiPacker subset used by packSprites (L31-33). */
export interface MultiPackerStub {
  has(page: string, name: string): boolean;
  get(page: string, name: string): unknown;
}

/** Config-file stubs (Mod.java L11-18: getConfigFolder/getConfig). */
export interface FiStub {
  path: string;
  exists: false;
}

const nooped = new Set<string>();
function shimNoop(what: string): void {
  if (nooped.has(what)) return;
  nooped.add(what);
  console.warn(`[mods] java-shim: '${what}' no-op (class logic not executed on the web port)`);
}

/** Everything a future class transpiler registers for one Java mod. */
export const javaShimRegistry = {
  /** JavaModStub instances (one per loaded class mod). */
  mods: [] as JavaModStub[],
  /** ShimItem registrations (Item.java L51/L56 ctor signatures). */
  items: [] as ShimItem[],
  /** ShimBlock registrations (Block.java L447 ctor signature). */
  blocks: [] as ShimBlock[],
  /** FiStub config paths handed to getConfigFolder/getConfig. */
  configPaths: [] as FiStub[],
  reset(): void {
    this.mods.length = 0;
    this.items.length = 0;
    this.blocks.length = 0;
    this.configPaths.length = 0;
    nooped.clear();
  },
};

/**
 * mindustry.mod.Mod (Mod.java L8-44) — the full lifecycle surface as no-ops.
 * A class mod's logic degrades to this stub: nothing executes, nothing throws.
 */
export class JavaModStub {
  constructor(readonly mainClass: string) {
    javaShimRegistry.mods.push(this);
  }

  /** Mod.java L11-13. */
  getConfigFolder(): FiStub {
    const stub: FiStub = { path: `mods/${this.mainClass}/`, exists: false };
    javaShimRegistry.configPaths.push(stub);
    return stub;
  }

  /** Mod.java L16-18. */
  getConfig(): FiStub {
    const stub: FiStub = { path: `mods/${this.mainClass}/config.json`, exists: false };
    javaShimRegistry.configPaths.push(stub);
    return stub;
  }

  /** Mod.java L21-23 — "after all plugins have been created". */
  init(): void {
    shimNoop(`${this.mainClass}.init()`);
  }

  /** Mod.java L26-28 — "Called on clientside mods. Load content here." */
  loadContent(): void {
    shimNoop(`${this.mainClass}.loadContent()`);
  }

  /** Mod.java L31-33. */
  packSprites(_packer: MultiPackerStub): void {
    shimNoop(`${this.mainClass}.packSprites()`);
  }

  /** Mod.java L36-38. */
  registerServerCommands(handler: CommandHandlerStub): void {
    handler.register('noop', '', () => shimNoop(`${this.mainClass}.registerServerCommands()`));
  }

  /** Mod.java L41-43. */
  registerClientCommands(handler: CommandHandlerStub): void {
    handler.register('noop', '', () => shimNoop(`${this.mainClass}.registerClientCommands()`));
  }
}

/**
 * mindustry.type.Item (Item.java L18) — ctor signatures L51/L56. The shim
 * RECORDS the registration (name + color) for the mod list but never touches
 * the real ContentLoader: class-registered content is display-only.
 */
export class ShimItem {
  readonly localName: string;
  readonly color: string | null;

  constructor(name: string, color?: string) {
    this.localName = name;
    this.color = color ?? null;
    javaShimRegistry.items.push(this);
  }
}

/**
 * mindustry.world.Block (Block.java L43, ctor L447). Same deal as ShimItem:
 * recorded, never registered — content only materializes through the J1 JSON
 * path (ContentParser), never through class constructors on the port.
 */
export class ShimBlock {
  readonly localName: string;

  constructor(name: string) {
    this.localName = name;
    javaShimRegistry.blocks.push(this);
  }
}

// ---------------------------------------------------------------------------
// 4. Downgrade notes (load report for the mod list / logs)
// ---------------------------------------------------------------------------

/** The load log line required by the W22-J2 downgrade contract. */
export const JAVA_SHIM_NOTE = 'Java code mod: resources loaded, logic skipped (experimental)';

/**
 * Builds the human-readable notes for a shim-loaded Java mod (shown in the
 * mods dialog next to the content counts; the same first line is logged).
 */
export function javaShimNotes(
  manifest: ModManifest,
  scan: JavaClassScan,
  _content: ContentParseResult,
): string[] {
  const notes = [JAVA_SHIM_NOTE];
  const main = scan.mainClassName ?? manifest.main;
  const scanned = scan.classes + scan.unreadable;
  if (scanned === 0) {
    notes.push('no class files in archive (resource-only mod)');
  } else {
    notes.push(
      `${scanned} class file${scanned === 1 ? '' : 's'} scanned`
      + `, main: ${main ?? 'unknown'}`
      + (scan.mainSuperClass != null ? ` extends ${scan.mainSuperClass.replaceAll('/', '.')}` : ''),
    );
    if (scan.unreadable > 0) notes.push(`${scan.unreadable} class file(s) unreadable (skipped)`);
  }
  if (scan.contentHints.length > 0) {
    const shown = scan.contentHints.slice(0, 8).join(', ');
    const extra = scan.contentHints.length > 8 ? ` +${scan.contentHints.length - 8} more` : '';
    notes.push(`content name hints: ${shown}${extra}`);
  }
  return notes;
}
