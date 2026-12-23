/**
 * index.ts — the mod loader entry point.
 *
 * Java reference: mindustry.core.Mods (v159.7)
 * - load() L541-567: every enabled mod file → loadMod(file, false, enabled).
 * - loadMod L1078-1192: zip root → meta → version check (L1150) → content.
 * - loadContent L865-928: content/ folders parsed (see content-parser.ts).
 * - Bundles (L635-660) + sprites (L381-423) + icons (L365-379) load BEFORE
 *   content in Java; the port loads all three inside initMods() which runs
 *   at the boot 'mods' stage (after base content creation — the port's
 *   contentcreate stage precedes 'mods', see boot/launcher.ts). Bundle keys
 *  /content names are read lazily by the UI, so the order is equivalent.
 * - Scripts L805-815: scripts/*.js — a single script runs alone, otherwise
 *   scripts/main.js. P1 subset (global API shim, no-op Call).
 *
 * `initMods()` is idempotent and headless-safe (bun smoke runs import it
 * after the content graph; IndexedDB falls back to memory).
 */

import { Log } from '@/game/arc/util/struct';
import { Time } from '@/game/arc/util/time';
import { Events } from '@/game/mindustry/core/events';
import { Items } from '@/game/mindustry/content/items';
import { Blocks } from '@/game/mindustry/content/blocks';
import { Liquids } from '@/game/mindustry/content/liquids';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import { Mathf } from '@/game/arc/util/math';
import { readZip, type ZipArchive } from './zip-reader';
import { parseManifest, parseModJson, isSupported, type ModManifest } from './manifest';
import {
  parseModContent, registerModSprites, registerModSounds, applyModBundles, findManifestEntry,
  type ContentParseResult,
} from './content-parser';
import {
  importZipBytes, listMods, removeMod, setModEnabled, toManifest,
  recordLoadState, getLoadStates, type StoredMod, type ModLoadState,
} from './mod-store';
import { analyzeJavaMod, classifyMod, javaShimSummaryLine, type JavaShimReport } from './java-shim/java-shim';
// W27-B2: reflection shim (Class/Method/Field + Mindustry builtins + mod-main
// lifecycle bridge). Import is side-effect-bearing only for the
// __javaReflect console probe (module-level defineBuiltinClasses on the
// default registry); content classes are only constructed on demand.
import './java-shim/mod-bridge';

export { importZipBytes, listMods, removeMod, setModEnabled, getLoadStates, persistenceAvailable } from './mod-store';
export { readZip, ZipArchive } from './zip-reader';
export { parseManifest, isSupported, shortDescription, stripColors, ModLoadException, type ModManifest } from './manifest';
export { parseModContent, modSpriteRegionName, registerModSprites, registerModSounds, type ContentParseResult } from './content-parser';
export type { StoredMod, ModLoadState } from './mod-store';
export { analyzeJavaMod, classifyMod, javaShimSummaryLine, resolveMainClass, JAVA_LOGIC_UNSUPPORTED_REASON, type JavaShimReport } from './java-shim/java-shim';
export { META_FIELD_MATRIX, parseFullModMeta, type FullModMeta, type FieldSupport } from './java-shim/mod-meta-matrix';
export { classFileJavaVersion, type ClassScan } from './java-shim/class-scanner';
export { instantiateModMain, defineBuiltinClasses, javaReflectDebug, type ModMainHandle, type JavaHookOutcome, type ModMainSource } from './java-shim/mod-bridge';
export { JavaClass, JavaClassRegistry, defaultJavaRegistry, JavaMethodBodyPendingError, internalToFqcn, descriptorParameterTypes, descriptorReturnType, descriptorTypeName, type JvmClassLike, type JavaClassMetaInput } from './java-shim/reflect';

// ---------------------------------------------------------------------------
// script runner (P1) — global API shim subset
// ---------------------------------------------------------------------------

/** A logging Proxy for unimplemented global APIs: any access logs once and
 *  no-ops instead of crashing the script (P1 requirement). */
function warnProxy(path: string, warned: Set<string>): unknown {
  const fn = (): void => {
    if (!warned.has(path)) {
      warned.add(path);
      console.warn(`[mods] script API '${path}' is not implemented on the web port (no-op)`);
    }
  };
  return new Proxy(fn, {
    apply: (target, _thisArg, args) => {
      (target as () => void)();
      return args.length === 0 ? undefined : warnProxy(`${path}()`, warned);
    },
    get: (target, prop, receiver) => {
      if (typeof prop === 'symbol') return Reflect.get(target, prop, receiver);
      if (prop === 'then') return undefined; // never look like a thenable
      return warnProxy(`${path}.${String(prop)}`, warned);
    },
    construct: () => {
      console.warn(`[mods] script API '${path}' cannot be constructed on the web port`);
      return {};
    },
  });
}

/** Flattened port event classes for `Events.on(ClientLoadEvent, ...)` scripts. */
const eventShim: Record<string, unknown> = {};
for (const [name, value] of Object.entries(Events)) {
  if (typeof value === 'function') eventShim[name] = value;
}

/** Events wrapper accepting port event classes OR plain names. */
const eventsShim = {
  on(type: unknown, handler: (event?: unknown) => void): void {
    const cls = typeof type === 'string' ? eventShim[type] : type;
    if (typeof cls !== 'function') {
      console.warn(`[mods] Events.on: unknown event '${String(type)}' (no-op)`);
      return;
    }
    Events.on(cls as new (...args: unknown[]) => unknown, handler as (e: unknown) => void);
  },
  run(type: unknown, listener: () => void): void {
    const cls = typeof type === 'string' ? eventShim[type] : type;
    if (typeof cls !== 'function') {
      console.warn(`[mods] Events.run: unknown event '${String(type)}' (no-op)`);
      return;
    }
    Events.run(cls as new (...args: unknown[]) => unknown, listener);
  },
  fire(type: unknown): void {
    const cls = typeof type === 'string' ? eventShim[type] : type;
    if (typeof cls !== 'function') return;
    try {
      Events.fire(new (cls as new () => object)());
    } catch {
      /* some events need payloads — no-op */
    }
  },
};

/** Runs one mod's scripts (Java Mods L805-815: single script / main.js). */
function runModScripts(mod: ModManifest, archive: ZipArchive, result: ContentParseResult): void {
  if (result.scripts.length === 0) return;
  const main = result.scripts.length === 1
    ? result.scripts[0]!
    : (result.scripts.find((s) => s.endsWith('main.js')) ?? null);
  if (main == null) {
    console.warn(`[mods] ${mod.name}: multiple scripts but no main.js — scripts skipped`);
    return;
  }
  const entry = archive.getRooted(main) ?? archive.get(main);
  if (entry == null) return;
  const code = new TextDecoder().decode(entry.data);
  const warned = new Set<string>();
  const print = (text: unknown): void => console.log(`[${mod.name}] ${String(text)}`);

  const scope = {
    Vars: warnProxy('Vars', warned) as Record<string, unknown>,
    Blocks, Items, Liquids, StatusEffects,
    Time, Events: eventsShim,
    Call: warnProxy('Call', warned),
    Sounds: warnProxy('Sounds', warned),
    Fx: warnProxy('Fx', warned),
    Mathf, Log: { info: print, warn: print, err: print, debug: print },
    EventType: eventShim,
    print,
    cons: <T,>(fn: (arg: T) => void): ((arg: T) => void) => fn,
    // Java-only bridging (rhino/nashorn) — warn + fail soft.
    extend: (): never => {
      throw new Error('extend() is a Java-rhino API and is not supported on the web port');
    },
  };
  scope['Vars'] = new Proxy({ mods: { scripts: { log: (_c: string, msg: string) => print(msg) }, list: () => [] } } as Record<string, unknown>, {
    get: (target, prop, receiver) => {
      if (prop in target) return Reflect.get(target, prop, receiver);
      return warnProxy(`Vars.${String(prop)}`, warned);
    },
  });

  try {
    const runner = new Function(
      ...Object.keys(scope), '"use strict";\n' + code,
    ) as (...args: unknown[]) => void;
    runner(...Object.values(scope));
    console.log(`[mods] ${mod.name}: script ${main} executed`);
  } catch (e) {
    // Java Scripts: a failed script shows 'scripts have errored' but never
    // crashes the game (Mods.java L667-670).
    console.warn(`[mods] ${mod.name}: script ${main} failed: ${e instanceof Error ? e.message : e}`);
    result.warnings.push(`script ${main} failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

// ---------------------------------------------------------------------------
// initMods — the boot hook
// ---------------------------------------------------------------------------

let initialized = false;
let initPromise: Promise<void> | null = null;

/** Loads + registers every enabled mod's content. Idempotent. */
export function initMods(): Promise<void> {
  if (initPromise != null) return initPromise;
  initPromise = doInitMods();
  return initPromise;
}

async function doInitMods(): Promise<void> {
  if (initialized) return;
  initialized = true;

  let mods: StoredMod[];
  try {
    mods = await listMods();
  } catch (e) {
    Log.err('mods', `mod store unavailable: ${e instanceof Error ? e.message : e}`);
    return;
  }
  if (mods.length === 0) return;

  // Java orderedMods(): enabled mods in dependency order; the port sorts by
  // internal name (dependency resolution is out of scope — documented).
  for (const stored of mods) {
    const manifest: ModManifest = toManifest(stored);

    if (!stored.enabled) {
      recordLoadState({ manifest, enabled: false, loaded: false, content: null, error: null, javaShim: null });
      continue;
    }

    try {
      const archive = readZip(new Uint8Array(stored.zip));
      // meta re-verification (Java loadMod L1085-1090) — full-field parse,
      // giving the java-shim meta.main/meta.java it needs.
      const metaEntry = findManifestEntry(archive);
      if (metaEntry == null) throw new Error('Invalid file: No mod.json found.');
      const fullMeta = parseManifest(parseModJson(metaEntry.text));

      // Java mod gate (Java L1175-1176: (mainFile.exists() || meta.java)):
      // static analysis + explicit degradation — resources still load below.
      const kind = classifyMod(fullMeta, archive, {
        metaFileName: metaEntry.name,
        hasScripts: archive.entriesUnder('scripts').some((e) => e.name.endsWith('.js')),
        hasContent: archive.entriesUnder('content').length > 0,
      });
      let javaShim: JavaShimReport | null = null;
      if (kind === 'java' || kind === 'java-resource' || kind === 'plugin') {
        javaShim = analyzeJavaMod(archive, fullMeta);
        // Java Mods.java style explicit refusal (iOS L1185-1187), degraded to
        // a notice — never a silent skip (W23-G honesty contract).
        Log.warn('mods', `java-shim: ${fullMeta.displayName}: ${javaShimSummaryLine(javaShim)}`);
        for (const line of javaShim.degradations) Log.warn('mods', `  → ${line}`);
      }

      if (!isSupported(fullMeta)) {
        recordLoadState({
          manifest: fullMeta, enabled: true, loaded: false, content: null, javaShim,
          error: `requires game version ${fullMeta.minGameVersion}+ (port base: 159.7)`,
        });
        Log.info('mods', `skipping '${fullMeta.displayName}': minGameVersion ${fullMeta.minGameVersion}`);
        continue;
      }

      // bundles first, then sprites, then content (see file header) — this
      // path is shared by resource AND Java-class mods: sprites/bundles/
      // sounds/content JSON are plain data both platforms read identically.
      const contentResult = parseModContent(stored.internalName, archive);
      applyModBundles(archive, contentResult);
      await registerModSprites(stored.internalName, archive, contentResult);
      await registerModSounds(archive, contentResult);
      runModScripts(fullMeta, archive, contentResult);

      recordLoadState({ manifest: fullMeta, enabled: true, loaded: true, content: contentResult, error: null, javaShim });
      Log.info(
        'mods',
        `loaded '${fullMeta.displayName}' ${fullMeta.version}: `
        + `${contentResult.items} items, ${contentResult.liquids} liquids, ${contentResult.blocks} blocks, `
        + `${contentResult.bullets} bullets, ${contentResult.sprites} sprites, ${contentResult.bundleKeys} bundle keys`
        + (contentResult.sounds > 0 ? `, ${contentResult.sounds} sounds` : '')
        + (contentResult.patched.length > 0 ? `, patched: ${contentResult.patched.join(', ')}` : '')
        + (contentResult.errors.length > 0 ? ` (${contentResult.errors.length} file errors)` : '')
        + (javaShim != null ? `, java logic NOT executed (${javaShim.classCount} classes analyzed)` : ''),
      );
      for (const err of contentResult.errors) {
        console.warn(`[mods] ${fullMeta.displayName}: ${err.file}: ${err.error}`);
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      recordLoadState({ manifest, enabled: true, loaded: false, content: null, error: message, javaShim: null });
      Log.err('mods', `failed to load '${stored.displayName}': ${message}`);
    }
  }
}

/** Debug access for the smoke harness / console.
 *  W23-HR: also mirrored onto `globalThis.__modsDebug` (browser only) so the
 *  compatibility-matrix harness (agent-browser evaluate) can drive the same
 *  load path the boot sequence uses — importZipBytes + resetInit + initMods.
 *  Pattern precedent: bundles.ts `globalThis.__mindustryBundle`. */
export const modsDebug = {
  importZipBytes,
  listMods,
  removeMod,
  getLoadStates,
  initMods,
  resetInit(): void {
    initialized = false;
    initPromise = null;
  },
};

if (typeof globalThis !== 'undefined') {
  (globalThis as unknown as { __modsDebug?: typeof modsDebug }).__modsDebug = modsDebug;
}
