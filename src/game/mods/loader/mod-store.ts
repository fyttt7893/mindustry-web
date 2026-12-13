/**
 * mod-store.ts — persistent mod storage (IndexedDB) + import/remove/enable.
 *
 * Java reference: mindustry.core.Mods (v159.7)
 * - Desktop keeps raw .zip files in the mod directory; the web port stores
 *   the zip bytes + parsed manifest in IndexedDB (the browser's persistent
 *   user-data store — same role as Core.files.local 'maps/' for the editor).
 * - importMod (Mods.java L104-135): copies the file in, then loadMod parses
 *   the manifest; same-name import REPLACES (loadMod L1096-1123 overwrite
 *   branch) instead of throwing.
 * - setEnabled (L944-953): persists "mod-<name>-enabled" + flags a reload.
 *   The port mirrors the enabled flag onto Core.settings with the same key
 *   so settings backups carry it, plus the record field as source of truth.
 * - removeMod: deletes the stored zip (no vanilla equivalent on the web —
 *   desktop deletes the file).
 *
 * Headless fallback: when IndexedDB is unavailable (bun smoke runs), the
 * store degrades to an in-memory map with persistenceAvailable() == false.
 */

import { parseManifest, parseModJson, ModLoadException, type ModManifest } from './manifest';
import { readZip } from './zip-reader';
import { findManifestEntry } from './content-parser';
import { detectJavaMod } from './java-shim';

/** A mod as persisted in the store (zip bytes + manifest + state). */
export interface StoredMod {
  internalName: string;
  displayName: string;
  author: string | null;
  version: string;
  description: string | null;
  subtitle: string | null;
  minGameVersion: string;
  fileName: string;
  enabled: boolean;
  java: boolean;
  importedAt: number;
  /** raw zip bytes */
  zip: ArrayBuffer;
}

const DB_NAME = 'mindustry-mods';
const DB_VERSION = 1;
const STORE = 'mods';

/** Lazy single-connection IndexedDB wrapper (fi.ts IDBFiles pattern). */
class ModsDatabase {
  private dbPromise: Promise<IDBDatabase> | null = null;
  /** in-memory fallback list (no IndexedDB / errors) */
  private readonly memory = new Map<string, StoredMod>();
  private useMemory = false;

  /** Whether writes persist across reloads. */
  get persistent(): boolean {
    return !this.useMemory;
  }

  private open(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
          this.useMemory = true;
          reject(new Error('IndexedDB unavailable'));
          return;
        }
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'internalName' });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => {
          this.useMemory = true;
          reject(request.error ?? new Error('Failed to open IndexedDB'));
        };
      });
      // a failed open must not poison later calls with a rejected cached promise
      this.dbPromise.catch(() => {
        this.dbPromise = null;
      });
    }
    return this.dbPromise;
  }

  private async run<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
    if (this.useMemory) return null;
    try {
      const db = await this.open();
      return await new Promise<T>((resolve, reject) => {
        const req = op(db.transaction(STORE, mode).objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
      });
    } catch {
      return null;
    }
  }

  async all(): Promise<StoredMod[]> {
    if (this.useMemory) return [...this.memory.values()];
    const out = await this.run<StoredMod[]>('readonly', (store) => store.getAll() as IDBRequest<StoredMod[]>);
    return out ?? [...this.memory.values()];
  }

  async put(mod: StoredMod): Promise<void> {
    this.memory.set(mod.internalName, mod);
    await this.run('readwrite', (store) => store.put(mod));
  }

  async delete(internalName: string): Promise<void> {
    this.memory.delete(internalName);
    await this.run('readwrite', (store) => store.delete(internalName));
  }
}

const db = new ModsDatabase();

/** Whether mods survive a page reload (false in headless runs). */
export function persistenceAvailable(): boolean {
  return db.persistent;
}

export interface ImportOutcome {
  mod: StoredMod;
  replaced: boolean;
  manifest: ModManifest;
}

/** Import result of a whole zip after content registration (index.ts). */
export interface ModLoadOutcome {
  manifest: ModManifest;
  ok: boolean;
  error: string | null;
}

/** ModManifest reconstructed from a stored record (advisory ModMeta fields
 * at their defaults — they are re-parsed from the zip at load time,
 * Java loadMod L1114 findMeta). Used by index.ts + mods-dialog.ts. */
export function manifestFromStored(stored: StoredMod): ModManifest {
  return {
    name: stored.displayName,
    internalName: stored.internalName,
    displayName: stored.displayName,
    author: stored.author,
    version: stored.version,
    description: stored.description,
    subtitle: stored.subtitle,
    minGameVersion: stored.minGameVersion,
    main: null,
    repo: null,
    hidden: false,
    java: stored.java,
    dependencies: [],
    softDependencies: [],
    texturescale: 1,
    pregenerated: false,
    legacyCompatible: false,
  };
}

/**
 * Mods.importMod + loadMod meta step: parse the manifest out of the zip
 * bytes and persist the archive. Same internalName replaces the old entry
 * (Java loadMod overwrite L1096-1123).
 */
export async function importZipBytes(bytes: Uint8Array, fileName: string): Promise<ImportOutcome> {
  const archive = readZip(bytes);
  const metaEntry = findManifestEntry(archive);
  if (metaEntry == null) {
    throw new ModLoadException('Invalid file: No mod.json found.');
  }
  const manifest = parseManifest(parseModJson(metaEntry.text));

  // W22-J1: .jar detection — manifest.java OR .class/.dex files in the
  // archive (Java loadMod L1175-1176 `(mainFile.exists() || meta.java)` +
  // LoadedMod.isJava L1280-1282; implemented in java-shim.ts W22-J2). The
  // store persists the flag so the mod list can badge Java mods.
  const javaInfo = detectJavaMod(manifest, archive);

  const existing = (await listMods()).find((m) => m.internalName === manifest.internalName);
  const mod: StoredMod = {
    internalName: manifest.internalName,
    displayName: manifest.displayName,
    author: manifest.author,
    version: manifest.version,
    description: manifest.description,
    subtitle: manifest.subtitle,
    minGameVersion: manifest.minGameVersion,
    fileName,
    enabled: existing?.enabled ?? true,
    java: manifest.java || javaInfo.java,
    importedAt: Date.now(),
    zip: bytes.slice().buffer as ArrayBuffer,
  };
  await db.put(mod);

  // mirror the Java settings key (Mods.setEnabled L947) for settings backups
  try {
    const { Core } = await import('@/game/core');
    Core.settings?.putBool(`mod-${manifest.internalName}-enabled`, mod.enabled);
  } catch {
    // settings unavailable (headless) — the record field is the source of truth
  }

  return { mod, replaced: existing != null, manifest };
}

/** All stored mods, ordered by internal name (Java sortMods L582-585). */
export async function listMods(): Promise<StoredMod[]> {
  const mods = await db.all();
  return mods.sort((a, b) => a.internalName.localeCompare(b.internalName));
}

/** Mods.setEnabled (L944-953) — persists the flag. */
export async function setModEnabled(internalName: string, enabled: boolean): Promise<void> {
  const mod = (await listMods()).find((m) => m.internalName === internalName);
  if (mod == null) return;
  mod.enabled = enabled;
  await db.put(mod);
  try {
    const { Core } = await import('@/game/core');
    Core.settings?.putBool(`mod-${internalName}-enabled`, enabled);
  } catch { /* headless */ }
}

/** removeMod — deletes the stored archive + record. */
export async function removeMod(internalName: string): Promise<void> {
  await db.delete(internalName);
}

// -- runtime load-state registry (filled by initMods, read by the dialog) --

/** Boot-time load result per mod (content counts / errors). */
export interface ModLoadState {
  manifest: ModManifest;
  enabled: boolean;
  loaded: boolean;
  /** content registration report (null when not loaded) */
  content: import('./content-parser').ContentParseResult | null;
  error: string | null;
  /** Non-fatal load notes, e.g. the Java-mod shim downgrade message (W22-J2). */
  notes?: string[];
}

const loadStates = new Map<string, ModLoadState>();

export function recordLoadState(state: ModLoadState): void {
  loadStates.set(state.manifest.internalName, state);
}

export function getLoadStates(): Map<string, ModLoadState> {
  return loadStates;
}
