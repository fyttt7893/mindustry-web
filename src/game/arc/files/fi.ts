/**
 * Web file system — port of arc.files.Fi / arc.Files.
 *
 * - `internal` assets are fetched from the deployed asset root (`/assets/...`),
 *   with byte results cached in a module-level Map (hits and misses both cached).
 * - `local` / `absolute` / `external` files are backed by IndexedDB
 *   (database `mindustry-web`, object store `files`, key = full path string,
 *   value = Uint8Array). Directories are emulated by key prefixes.
 * - Internal directory listings come from the asset manifest (`/assets/manifest.json`).
 */
import { sha256 } from '../util/io';

export type FileType = 'internal' | 'local' | 'absolute' | 'external';

const ASSET_ROOT = '/assets';
const DB_NAME = 'mindustry-web';
const DB_STORE = 'files';
const DB_VERSION = 1;

/** Lazy single-connection IndexedDB wrapper for the 'files' object store. */
class IDBFiles {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
          reject(new Error('IndexedDB unavailable'));
          return;
        }
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
      });
    }
    return this.dbPromise;
  }

  private async store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
    const db = await this.open();
    return db.transaction(DB_STORE, mode).objectStore(DB_STORE);
  }

  /** Wraps an IDB request into a Promise. */
  private run<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return this.store(mode).then(
      (store) =>
        new Promise<T>((resolve, reject) => {
          const req = op(store);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
        })
    );
  }

  get(key: string): Promise<Uint8Array | undefined> {
    return this.run('readonly', (store) => store.get(key) as IDBRequest<Uint8Array | undefined>);
  }

  put(key: string, data: Uint8Array): Promise<void> {
    return this.run('readwrite', (store) => store.put(data, key)).then(() => undefined);
  }

  delete(key: string): Promise<void> {
    return this.run('readwrite', (store) => store.delete(key)).then(() => undefined);
  }

  getAllKeys(): Promise<string[]> {
    return this.run('readonly', (store) => store.getAllKeys() as IDBRequest<IDBValidKey[]>).then((keys) =>
      keys.map((k) => String(k))
    );
  }
}

const idb = new IDBFiles();

// ---------------------------------------------------------------------
// internal asset helpers (fetch + caches)
// ---------------------------------------------------------------------

/** Normalizes an internal path to the manifest/fetch space: no leading '/', no leading 'assets/'. */
function normalizeInternalPath(path: string): string {
  let p = path.replace(/\\/g, '/');
  if (p.startsWith('/')) p = p.slice(1);
  if (p.startsWith('assets/')) p = p.slice('assets/'.length);
  return p;
}

function internalUrl(path: string): string {
  const normalized = normalizeInternalPath(path);
  return normalized.length === 0 ? `${ASSET_ROOT}/` : `${ASSET_ROOT}/${normalized}`;
}

/** Module-level cache of fetched internal assets (manifest-relative path → promise of bytes). */
const internalBytes = new Map<string, Promise<Uint8Array>>();

function fetchInternalBytes(path: string): Promise<Uint8Array> {
  const key = normalizeInternalPath(path);
  let cached = internalBytes.get(key);
  if (!cached) {
    cached = fetch(internalUrl(key))
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to fetch internal file '${key}': ${res.status} ${res.statusText}`);
        return res.arrayBuffer();
      })
      .then((buf) => new Uint8Array(buf));
    internalBytes.set(key, cached);
  }
  return cached;
}

/** Internal exists() results, cached for hits and misses (manifest-relative path → promise). */
const internalExists = new Map<string, Promise<boolean>>();

interface AssetManifest {
  version?: string;
  files: Record<string, number>;
}

let manifestPromise: Promise<AssetManifest | null> | null = null;

function loadManifest(): Promise<AssetManifest | null> {
  if (!manifestPromise) {
    manifestPromise = fetch(`${ASSET_ROOT}/manifest.json`)
      .then((res) => (res.ok ? (res.json() as Promise<AssetManifest>) : null))
      .catch(() => null);
  }
  return manifestPromise;
}

/** Lists the direct children (files and implied directories) of a prefix among a set of keys. */
function childrenOfPrefix(keys: Iterable<string>, prefix: string, type: FileType): Fi[] {
  const fullPrefix = prefix.length === 0 ? '' : prefix.endsWith('/') ? prefix : `${prefix}/`;
  const names = new Set<string>();
  for (const key of keys) {
    if (key === fullPrefix || !key.startsWith(fullPrefix)) continue;
    const rest = key.slice(fullPrefix.length);
    const slash = rest.indexOf('/');
    names.add(slash === -1 ? rest : rest.slice(0, slash));
  }
  return Array.from(names).sort().map((name) => new Fi(fullPrefix + name, type));
}

function textDecode(bytes: Uint8Array): string {
  return new TextDecoder('utf-8').decode(bytes);
}

function textEncode(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

// ---------------------------------------------------------------------
// Fi
// ---------------------------------------------------------------------

/** Port of arc.files.Fi for the browser. `type` is exposed as a field; Java's path() stays a method. */
export class Fi {
  /** Stored (already slash-normalized) path. Use path() to read it, like the Java API. */
  private readonly filePath: string;

  constructor(path: string, public readonly type: FileType) {
    this.filePath = path.replace(/\\/g, '/');
  }

  /** The path of the file as specified on construction, with backward slashes replaced by forward slashes. */
  path(): string {
    return this.filePath;
  }

  /** The name of the file, without any parent paths. */
  name(): string {
    const idx = this.filePath.lastIndexOf('/');
    const name = idx === -1 ? this.filePath : this.filePath.slice(idx + 1);
    return name.length === 0 ? this.filePath : name;
  }

  /** The name without parent paths or extension. */
  nameWithoutExtension(): string {
    const name = this.name();
    const dotIndex = name.lastIndexOf('.');
    if (dotIndex === -1) return name;
    return name.substring(0, dotIndex);
  }

  /** The extension (without the dot), or empty if the name has no dot. */
  extension(): string {
    const name = this.name();
    const dotIndex = name.lastIndexOf('.');
    if (dotIndex === -1) return '';
    return name.substring(dotIndex + 1);
  }

  /** Whether the extension equals the given string (case-insensitive). */
  extEquals(ext: string): boolean {
    return this.extension().toLowerCase() === ext.toLowerCase();
  }

  /** The path and filename without the extension. */
  pathWithoutExtension(): string {
    const p = this.filePath;
    const dotIndex = p.lastIndexOf('.');
    if (dotIndex === -1) return p;
    return p.substring(0, dotIndex);
  }

  /** A handle to the child with the specified name. */
  child(name: string): Fi {
    if (this.filePath.length === 0) return new Fi(name, this.type);
    const trimmed = this.filePath.endsWith('/') ? this.filePath.slice(0, -1) : this.filePath;
    return new Fi(`${trimmed}/${name}`, this.type);
  }

  /** A handle to a file in the parent directory with the given name. */
  sibling(name: string): Fi {
    if (this.filePath.length === 0) throw new Error('Cannot get the sibling of the root.');
    return this.parent().child(name);
  }

  /** The parent directory handle ('' for the root of relative paths). */
  parent(): Fi {
    const idx = this.filePath.lastIndexOf('/');
    if (idx === -1) return new Fi('', this.type);
    if (idx === 0) return new Fi('/', this.type);
    return new Fi(this.filePath.substring(0, idx), this.type);
  }

  toString(): string {
    return this.filePath;
  }

  // ------------------------------------------------------------------
  // reads
  // ------------------------------------------------------------------

  /** Reads this file's bytes. Internal files are cached module-level. */
  readBytes(): Promise<Uint8Array> {
    if (this.type === 'internal') return fetchInternalBytes(this.filePath);
    return idb.get(this.filePath).then((bytes) => {
      if (bytes === undefined) throw new Error(`File not found: ${this.filePath}`);
      return bytes;
    });
  }

  /** Reads this file as a UTF-8 string. */
  readString(): Promise<string> {
    return this.readBytes().then(textDecode);
  }

  /** Reads and JSON.parses this file. */
  readJson<T>(): Promise<T> {
    return this.readString().then((text) => JSON.parse(text) as T);
  }

  // ------------------------------------------------------------------
  // writes (local-backed only)
  // ------------------------------------------------------------------

  private requireWritable(): void {
    if (this.type === 'internal') {
      throw new Error(`Cannot write an internal file: ${this.filePath}`);
    }
  }

  writeBytes(data: Uint8Array): Promise<void> {
    this.requireWritable();
    return idb.put(this.filePath, data);
  }

  writeString(s: string): Promise<void> {
    return this.writeBytes(textEncode(s));
  }

  appendBytes(data: Uint8Array): Promise<void> {
    this.requireWritable();
    return idb
      .get(this.filePath)
      .then((existing) => {
        if (existing === undefined) return data;
        const merged = new Uint8Array(existing.length + data.length);
        merged.set(existing, 0);
        merged.set(data, existing.length);
        return merged;
      })
      .then((merged) => idb.put(this.filePath, merged));
  }

  writeJson(value: unknown): Promise<void> {
    return this.writeString(JSON.stringify(value, null, 2));
  }

  // ------------------------------------------------------------------
  // metadata
  // ------------------------------------------------------------------

  /** Whether the file (or implied directory) exists. */
  exists(): Promise<boolean> {
    if (this.type === 'internal') {
      const key = normalizeInternalPath(this.filePath);
      let cached = internalExists.get(key);
      if (!cached) {
        cached = (async (): Promise<boolean> => {
          // exact file already fetched?
          if (internalBytes.has(key)) return true;
          // file or implied directory listed in the manifest?
          const manifest = await loadManifest();
          if (manifest) {
            const fullPrefix = key.length === 0 ? '' : key.endsWith('/') ? key : `${key}/`;
            for (const assetKey of Object.keys(manifest.files)) {
              if (assetKey === key || assetKey.startsWith(fullPrefix)) return true;
            }
            // not in the manifest — still try the network (e.g. dev-added assets)
          }
          try {
            const res = await fetch(internalUrl(key), { method: 'HEAD' });
            return res.ok;
          } catch {
            return false;
          }
        })();
        internalExists.set(key, cached);
      }
      return cached;
    }
    return idb
      .getAllKeys()
      .then((keys) => {
        if (keys.includes(this.filePath)) return true;
        const fullPrefix = this.dirPrefix();
        return keys.some((k) => k.startsWith(fullPrefix));
      })
      .catch(() => false);
  }

  /** The prefix all children of this directory share ('saves/' for 'saves', '' for the root). */
  private dirPrefix(): string {
    const p = this.filePath;
    if (p.length === 0) return '';
    return p.endsWith('/') ? p : `${p}/`;
  }

  /** Whether this handle refers to an emulated directory. */
  isDirectory(): Promise<boolean> {
    if (this.type === 'internal') {
      const key = normalizeInternalPath(this.filePath);
      return loadManifest().then((manifest) => {
        if (!manifest) return false;
        const fullPrefix = key.length === 0 ? '' : key.endsWith('/') ? key : `${key}/`;
        return Object.keys(manifest.files).some((assetKey) => assetKey !== key && assetKey.startsWith(fullPrefix));
      });
    }
    return idb
      .getAllKeys()
      .then((keys) => {
        if (keys.includes(this.filePath)) return false; // an exact key is a file
        return keys.some((k) => k.startsWith(this.dirPrefix()));
      })
      .catch(() => false);
  }

  /** Length in bytes (0 when missing or for directories). */
  length(): Promise<number> {
    if (this.type === 'internal') {
      const key = normalizeInternalPath(this.filePath);
      return fetch(internalUrl(key), { method: 'HEAD' })
        .then((res) => {
          const len = res.headers.get('content-length');
          if (len) return parseInt(len, 10);
          // fallback: manifest size (kilobytes), then full read
          return loadManifest().then((manifest) => {
            const listed = manifest?.files[key];
            if (listed !== undefined) return Math.round(listed * 1024);
            return this.readBytes().then((b) => b.length);
          });
        })
        .catch(() => 0);
    }
    return idb.get(this.filePath).then((bytes) => (bytes === undefined ? 0 : bytes.length));
  }

  /** Lists direct children. Local directories are emulated by key prefixes; internal from the manifest. */
  list(): Promise<Fi[]> {
    if (this.type === 'internal') {
      const key = normalizeInternalPath(this.filePath);
      return loadManifest().then((manifest) => {
        const keys = manifest ? Object.keys(manifest.files) : [];
        return childrenOfPrefix(keys, key, 'internal');
      });
    }
    return idb.getAllKeys().then((keys) => childrenOfPrefix(keys, this.filePath, this.type));
  }

  // ------------------------------------------------------------------
  // mutations
  // ------------------------------------------------------------------

  /** Deletes this file. Does not delete directories that have children (like Java File.delete). */
  async delete(): Promise<void> {
    if (this.type === 'internal') throw new Error(`Cannot delete an internal file: ${this.filePath}`);
    if (await this.isDirectory()) return; // non-empty (or emulated) directories are not deleted
    await idb.delete(this.filePath);
  }

  /** Deletes this directory and all children, recursively (also works on plain files). */
  async deleteDirectory(): Promise<void> {
    if (this.type === 'internal') throw new Error(`Cannot delete an internal file: ${this.filePath}`);
    const p = this.filePath;
    const fullPrefix = this.dirPrefix();
    const keys = await idb.getAllKeys();
    await Promise.all(keys.filter((k) => k === p || k.startsWith(fullPrefix)).map((k) => idb.delete(k)));
  }

  /** Copies this file or directory to dest (into dest when dest is a directory). */
  async copyTo(dest: Fi): Promise<void> {
    if (dest.type === 'internal') throw new Error(`Cannot copy to an internal file: ${dest.filePath}`);
    if (!(await this.isDirectory())) {
      let target = dest;
      if (await dest.isDirectory()) target = dest.child(this.name());
      const bytes = await this.readBytes();
      await target.writeBytes(bytes);
      return;
    }
    // directory copy: copy all children under dest (or dest/name() when dest is itself a directory)
    const targetDir = (await dest.isDirectory()) ? dest.child(this.name()) : dest;
    const children = await this.list();
    for (const child of children) {
      await child.copyTo(targetDir.child(child.name()));
    }
  }

  /** Moves this file to dest, overwriting the destination if it exists. */
  async moveTo(dest: Fi): Promise<void> {
    if (this.type === 'internal') throw new Error(`Cannot move an internal file: ${this.filePath}`);
    if (dest.type === 'internal') throw new Error(`Cannot move to an internal file: ${dest.filePath}`);
    await this.copyTo(dest);
    await this.deleteDirectory();
  }

  /** SHA-256 hex digest of this file's contents. */
  sha256(): Promise<string> {
    return this.readBytes().then(sha256);
  }
}

// ---------------------------------------------------------------------
// WebFiles (arc.Files)
// ---------------------------------------------------------------------

/** File handle factory — port of the arc.Files interface for the web. */
export class WebFiles {
  /** Root of user data (saves, settings, etc.), IndexedDB-backed. */
  dataDirectory: Fi;
  /** Cache directory (screenshots, previews, downloads). */
  cacheDirectory: Fi;

  constructor() {
    this.dataDirectory = new Fi('saves/', 'local');
    this.cacheDirectory = new Fi('cache/', 'local');
  }

  /** An asset bundled with the game (served under /assets/). */
  internal(path: string): Fi {
    return new Fi(normalizeInternalPath(path), 'internal');
  }

  /** A persistent browser-local file (IndexedDB). */
  local(path: string): Fi {
    return new Fi(path, 'local');
  }

  /** Web equivalent of an absolute path: local storage. */
  absolute(path: string): Fi {
    return new Fi(path, 'absolute');
  }

  /** Web equivalent of an external path: local storage. */
  external(path: string): Fi {
    return new Fi(path, 'external');
  }
}
