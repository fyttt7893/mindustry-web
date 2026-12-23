/**
 * java-shim.ts — Java mod metadata + resource loading + logic degradation
 * framework (W23-G, "more aggressive Java mod support, honestly bounded").
 *
 * What this IS:
 * - full mod.json field parsing (mod-meta-matrix.ts, ModMeta.java 1:1)
 * - static .class analysis (class-scanner.ts — magic/version/constant pool;
 *   strings + class references + declared methods only, never executed)
 * - a classification + degradation report that the Mods dialog surfaces so
 *   a Java mod is NEVER silently half-loaded.
 *
 * What this is NOT (platform fact, stated in every report):
 * - a JVM. Browsers cannot execute Java bytecode; running mod logic would
 *   need a full JVM implementation in WebAssembly plus a Java-side bridge
 *   to this TypeScript game — both out of scope for a 1:1 web port.
 * - Java's own precedent for this situation: iOS build, Mods.loadMod
 *   L1185-1187 → `throw new ModLoadException("Java class mods are not
 *   supported on iOS.")`. The web port mirrors the EXPLICIT refusal for
 *   the logic part, but — unlike iOS — still imports the mod and mounts
 *   its data resources (sprites/bundles/sounds/content JSON), which are
 *   plain data both platforms read identically.
 *
 * Java reference for classification: Mods.loadMod L1121-1122 (main class
 * convention), L1175-1176 (`(mainFile.exists() || meta.java)` = Java mod),
 * L1209-1212 (plugins implicitly hidden), metaFiles L34.
 */

import type { ZipArchive } from '../zip-reader';
import { classFileJavaVersion, tryScanClassFile, type ClassScan } from './class-scanner';

/** Mindustry mod archetypes the shim distinguishes (see W23-G-MATRIX.md). */
export type ModKind = 'resource' | 'java' | 'java-resource' | 'script' | 'script-resource' | 'plugin';

/** Static analysis report for one Java-class mod. */
export interface JavaShimReport {
  /** resolved main class FQCN (meta.main or Java L1122 convention). */
  mainClass: string;
  /** zip path of the main class file, when found. */
  mainClassEntry: string | null;
  /** total .class entries in the archive. */
  classCount: number;
  /** Android-packaged mod (classes.dex instead of .class files). */
  dexBased: boolean;
  /** highest class-file version seen, e.g. "Java 21". */
  maxJavaVersion: string;
  /** main-class inheritance chain reaches mindustry/mod/Mod or Plugin. */
  extendsMod: boolean;
  /** main class (or chain) is a mindustry.mod.Plugin subclass. */
  isPlugin: boolean;
  /** Mod lifecycle hooks overridden anywhere on the main-class chain. */
  lifecycleHooks: string[];
  /** distinct mindustry.* / arc.* packages referenced by the classes. */
  mindustryApi: string[];
  /** string literals from the main class (diagnostic hints). */
  stringHints: string[];
  /** structurally broken .class entries (bad magic / truncated). */
  invalidClasses: { path: string; error: string }[];
  /** user-facing degradation lines (the honest contract). */
  degradations: string[];
  /** the platform statement, always present. */
  reason: string;
}

/** Mod.java lifecycle hooks that carry mod logic (mindustry/mod/Mod.java). */
const LIFECYCLE_HOOKS = [
  'init', 'loadContent', 'packSprites', 'registerServerCommands', 'registerClientCommands',
] as const;

/** The one-line honest statement (mirrors the iOS exception message style). */
export const JAVA_LOGIC_UNSUPPORTED_REASON =
  'Java class mods cannot execute their logic on the web port: browsers have no JVM, ' +
  'and mod bytecode expects the Java mindustry.* class library this TypeScript port does not expose.';

/** Java L1121-1122: main class resolution — meta.main or the convention. */
export function resolveMainClass(metaName: string, metaMain: string | null): string {
  if (metaMain != null && metaMain.trim().length > 0) return metaMain.trim();
  const camelized = metaName.replaceAll(' ', '');
  return `${camelized.toLowerCase()}.${camelized}Mod`;
}

/** FQCN → zip entry path ("a.b.C" → "a/b/C.class"). */
function classEntryPath(mainClass: string): string {
  return `${mainClass.replaceAll('.', '/')}.class`;
}

/** Classifies a mod by its manifest + archive shape (matrix §detection). */
export function classifyMod(
  meta: { name: string; main: string | null; java: boolean },
  archive: ZipArchive,
  opts: { metaFileName?: string; hasScripts?: boolean; hasContent?: boolean } = {},
): ModKind {
  const mainEntry = classEntryPath(resolveMainClass(meta.name, meta.main));
  const names = archive.names();
  const hasClasses = names.some((n) => n.endsWith('.class') || n === 'classes.dex');
  const isJava = meta.java || archive.has(mainEntry) || hasClasses;
  const plugin = opts.metaFileName != null && opts.metaFileName.startsWith('plugin.');
  if (plugin) return 'plugin';
  if (isJava && (opts.hasContent || opts.hasScripts)) return 'java-resource';
  if (isJava) return 'java';
  if (opts.hasScripts && (opts.hasContent || names.some((n) => n.startsWith('sprites/')))) return 'script-resource';
  if (opts.hasScripts) return 'script';
  return 'resource';
}

/** Builds the package view of a class reference ("mindustry/world/Block" → "mindustry.world"). */
function topLevelPackage(internalName: string): string {
  const cut = internalName.indexOf('/', internalName.indexOf('/') + 1);
  return cut === -1 ? internalName : internalName.slice(0, cut);
}

/**
 * Runs the static analysis of one Java-class mod: resolves the main class
 * (Java L1121-1122), scans every .class entry, and builds the explicit
 * degradation report. Pure — no game state touched.
 */
export function analyzeJavaMod(
  archive: ZipArchive,
  meta: { name: string; main: string | null; java: boolean },
): JavaShimReport {
  const mainClass = resolveMainClass(meta.name, meta.main);
  const mainEntry = classEntryPath(mainClass);

  const classEntries = archive.names().filter((n) => n.endsWith('.class'));
  const dexBased = classEntries.length === 0 && archive.getRooted('classes.dex') != null;

  const scans: ClassScan[] = [];
  const invalidClasses: JavaShimReport['invalidClasses'] = [];
  for (const name of classEntries) {
    const entry = archive.get(name);
    if (entry == null) continue;
    const scan = tryScanClassFile(entry.data, name);
    if (scan.valid) scans.push(scan);
    else invalidClasses.push({ path: name, error: scan.error ?? 'unparseable' });
  }

  // ---- main class + inheritance chain ----
  const byName = new Map<string, ClassScan>();
  for (const scan of scans) if (scan.thisClass != null) byName.set(scan.thisClass, scan);
  const mainInternal = mainClass.replaceAll('.', '/');
  const mainScan = byName.get(mainInternal) ?? null;

  const chain: ClassScan[] = [];
  let cursor: ClassScan | null = mainScan;
  const seen = new Set<string>();
  while (cursor != null && !seen.has(cursor.thisClass ?? '')) {
    seen.add(cursor.thisClass ?? '');
    chain.push(cursor);
    cursor = cursor.superClass == null ? null : (byName.get(cursor.superClass) ?? null);
  }
  const extendsMod = chain.some(
    (c) => c.superClass === 'mindustry/mod/Mod' || c.superClass === 'mindustry/mod/Plugin',
  );
  const isPlugin = chain.some((c) => c.superClass === 'mindustry/mod/Plugin');

  // ---- lifecycle hooks declared on the chain ----
  const lifecycleHooks: string[] = [];
  for (const c of chain) {
    for (const hook of LIFECYCLE_HOOKS) {
      if (c.methodNames.includes(hook) && !lifecycleHooks.includes(hook)) lifecycleHooks.push(hook);
    }
  }

  // ---- referenced mindustry/arc API packages (dedup, sorted) ----
  const apiSet = new Set<string>();
  for (const scan of scans) {
    for (const ref of scan.gameReferences) apiSet.add(topLevelPackage(ref));
  }
  const mindustryApi = [...apiSet].sort();

  // ---- string hints from the main class (registration names etc.) ----
  const stringHints = (mainScan?.stringLiterals ?? [])
    .filter((s) => s.length > 0 && s.length < 80)
    .slice(0, 12);

  // ---- class version ceiling ----
  let maxMajor = 0;
  for (const scan of scans) if (scan.major > maxMajor) maxMajor = scan.major;
  const maxJavaVersion = scans.length === 0 ? '(none)' : classFileJavaVersion(maxMajor);

  // ---- degradation contract ----
  const degradations: string[] = [];
  if (dexBased) {
    degradations.push('Packaged for Android (classes.dex) — desktop-class JVM bytecode, not analyzable or executable here.');
  } else if (mainScan == null && classEntries.length === 0) {
    degradations.push(`Main class '${mainClass}' not found in the archive and no .class files present — treated as a resource mod with 'java' metadata.`);
  } else if (mainScan == null) {
    degradations.push(`Declared main class '${mainClass}' has no matching .class entry (${mainEntry}).`);
  } else {
    degradations.push(
      `Main class ${mainClass} (built with ${mainScan.javaVersion})${extendsMod ? ` extends ${isPlugin ? 'mindustry.mod.Plugin' : 'mindustry.mod.Mod'}` : ''}`
      + (lifecycleHooks.length > 0 ? `, overrides: ${lifecycleHooks.join(', ')}` : '')
      + ' — its JVM bytecode will NOT run on the web port.',
    );
  }
  if (extendsMod && lifecycleHooks.length === 0) {
    degradations.push('No lifecycle hooks overridden — the mod may be a pure Java marker/stub; data resources still apply.');
  }
  if (mindustryApi.length > 0) {
    degradations.push(`Referenced game API packages (not available in JS): ${mindustryApi.slice(0, 8).join(', ')}${mindustryApi.length > 8 ? ', …' : ''}`);
  }
  degradations.push('Resources (sprites / bundles / sounds / content JSON) ARE loaded normally; only JVM logic is skipped.');

  return {
    mainClass,
    mainClassEntry: mainScan != null ? mainScan.path : null,
    classCount: classEntries.length,
    dexBased,
    maxJavaVersion,
    extendsMod,
    isPlugin,
    lifecycleHooks,
    mindustryApi,
    stringHints,
    invalidClasses,
    degradations,
    reason: JAVA_LOGIC_UNSUPPORTED_REASON,
  };
}

/** One-line summary for the Mods list row (orange = degraded, not red = error). */
export function javaShimSummaryLine(report: JavaShimReport): string {
  const parts = [`Java logic: ${report.classCount} class${report.classCount === 1 ? '' : 'es'}`];
  if (report.extendsMod) parts.push(`main ${report.mainClass}`);
  if (report.lifecycleHooks.length > 0) parts.push(`hooks: ${report.lifecycleHooks.join('/')}`);
  parts.push('logic not executable (web)');
  return parts.join(', ');
}
