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
 * - Java class mods (W22-J2 shim): Java mods never execute bytecode — the
 *   archive's resources (content/ JSON, sprites, bundles) load through the
 *   normal J1 path while .class files are scanned statically for metadata
 *   (see java-shim.ts); logic is skipped with an explicit log line. Java
 *   Mods#loadMod L1165-1192 initializes a main class only on JVM platforms;
 *   the web port is in the iOS bucket ("Java class mods are not supported",
 *   L1183-1185) but still loads the zip resources.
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
import { parseManifest, parseModJson, isSupported, legacyVersionWarning, type ModManifest } from './manifest';
import {
  parseModContent, registerModSprites, registerModSounds, applyModBundles, findManifestEntry,
  detectJavaMod, type ContentParseResult, type JavaModInfo,
} from './content-parser';
import {
  importZipBytes, listMods, removeMod, setModEnabled,
  recordLoadState, getLoadStates, manifestFromStored,
  type StoredMod, type ModLoadState,
} from './mod-store';
import {
  scanJavaClasses, javaShimNotes, JAVA_SHIM_NOTE,
} from './java-shim';

export { importZipBytes, listMods, removeMod, setModEnabled, getLoadStates, persistenceAvailable, manifestFromStored } from './mod-store';
export { readZip, ZipArchive } from './zip-reader';
export { parseManifest, isSupported, shortDescription, stripColors, legacyVersionWarning, minMajorOf, LEGACY_VERSION_WARN, ModLoadException, type ModManifest } from './manifest';
export {
  parseModContent, modSpriteRegionName, detectJavaMod, registerModSounds, getModSounds,
  type ContentParseResult, type JavaModInfo,
} from './content-parser';
export type { StoredMod, ModLoadState } from './mod-store';
export {
  scanClassFile, scanJavaClasses, javaShimNotes,
  javaShimRegistry, JavaModStub, ShimItem, ShimBlock, JAVA_SHIM_NOTE,
  type JavaClassScan, type ClassFileScan,
} from './java-shim';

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
    const manifest = manifestFromStored(stored);

    if (!stored.enabled) {
      recordLoadState({ manifest, enabled: false, loaded: false, content: null, error: null });
      continue;
    }
    // The version gate applies to Java mods as well: Java loadMod L1177
    // initializes a main class only when Version.isAtLeast(minGameVersion).
    if (!isSupported(manifest)) {
      recordLoadState({ manifest, enabled: true, loaded: false, content: null, error: `requires game version ${stored.minGameVersion}+ (port base: 159.7)` });
      Log.info('mods', `skipping '${stored.displayName}': minGameVersion ${stored.minGameVersion}`);
      continue;
    }

    try {
      const archive = readZip(new Uint8Array(stored.zip));
      // meta re-verification (Java loadMod L1085-1090)
      const metaEntry = findManifestEntry(archive);
      if (metaEntry == null) throw new Error('Invalid file: No mod.json found.');
      const verified = parseManifest(parseModJson(metaEntry.text));

      // Java mod detection (W22-J2 reuses J1's detectJavaMod): manifest
      // java/main flags + the main-class file or any .class payload
      // (LoadedMod.isJava L1280 + loadMod L1175-1176).
      const detection: JavaModInfo = detectJavaMod(archive, verified);

      // bundles first, then sprites, then content (see file header) — the
      // resource stage runs identically for Java mods (resource passthrough).
      const contentResult = parseModContent(stored.internalName, archive);
      applyModBundles(archive, contentResult);
      await registerModSprites(stored.internalName, archive, contentResult);
      // W22-J1: sounds/*.ogg|.mp3 inventory + best-effort WebAudio decode
      // (Java: FileTree.getAudioPath via the mod file tree; playback stub).
      await registerModSounds(stored.internalName, archive, contentResult);

      // W22-J1: minGameVersion < 146 → warn, never reject (legacy mod note)
      const legacy = legacyVersionWarning(verified);

      if (detection.java) {
        // Java shim path (experimental): static class metadata extraction,
        // no bytecode execution. Scripts never run for class mods (Java runs
        // scripts only for non-class mods — Scripts vs ClassLoader split).
        const scan = scanJavaClasses(archive, detection);
        const notes = javaShimNotes(verified, detection, scan, contentResult);
        if (legacy != null) notes.unshift(legacy);
        contentResult.warnings.push(JAVA_SHIM_NOTE);
        recordLoadState({ manifest, enabled: true, loaded: true, content: contentResult, error: null, notes });
        Log.info('mods', `loaded '${stored.displayName}' ${stored.version}: ${notes.join('; ')}`);
      } else {
        runModScripts(manifest, archive, contentResult);

        recordLoadState({ manifest, enabled: true, loaded: true, content: contentResult, error: null, notes: legacy != null ? [legacy] : undefined });
        Log.info(
          'mods',
          `loaded '${stored.displayName}' ${stored.version}: `
          + `${contentResult.items} items, ${contentResult.liquids} liquids, ${contentResult.blocks} blocks, `
          + `${contentResult.bullets} bullets, ${contentResult.sprites} sprites, ${contentResult.bundleKeys} bundle keys`
          + (contentResult.sounds.length > 0 ? `, ${contentResult.sounds.length} sounds` : '')
          + (legacy != null ? ` [warning: ${legacy}]` : '')
          + (contentResult.patched.length > 0 ? `, patched: ${contentResult.patched.join(', ')}` : '')
          + (contentResult.errors.length > 0 ? ` (${contentResult.errors.length} file errors)` : ''),
        );
      }
      for (const err of contentResult.errors) {
        console.warn(`[mods] ${stored.displayName}: ${err.file}: ${err.error}`);
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      recordLoadState({ manifest, enabled: true, loaded: false, content: null, error: message });
      Log.err('mods', `failed to load '${stored.displayName}': ${message}`);
    }
  }
}

/** Debug access for the smoke harness / console. */
export const modsDebug = {
  getLoadStates,
  resetInit(): void {
    initialized = false;
    initPromise = null;
  },
};
