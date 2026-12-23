/**
 * Port of arc.util.Settings, adapted to localStorage.
 *
 * All values live in a single JSON object under the storage key 'arc-settings'
 * (sync API). Every put() flushes to storage immediately (autosave, like arc's
 * browser backend). When localStorage is unavailable (SSR/tests), the store is
 * kept in memory only.
 */
import { Log } from './util/struct';

const STORAGE_KEY = 'arc-settings';

/** Typed settings key, produced by Settings.name(). */
export interface SettingKey<T> {
  readonly settingName: string;
  readonly settingDefault: T | undefined;
}

export class Settings {
  private values: Record<string, unknown> = {};
  private defaultValues: Record<string, unknown> = {};
  private modified = false;
  private readonly storageKey: string;

  constructor(storageKey = STORAGE_KEY) {
    this.storageKey = storageKey;
    this.load();
  }

  /** Loads the stored JSON object (called from the constructor). */
  private load(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(this.storageKey);
        if (raw) this.values = JSON.parse(raw) as Record<string, unknown>;
      }
    } catch (e) {
      Log.err('settings', `Error loading settings: ${e}`);
      this.values = {};
    }
  }

  /** Flushes all values to localStorage. Called automatically on every put. */
  save(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(this.storageKey, JSON.stringify(this.values));
      }
      this.modified = false;
    } catch (e) {
      Log.err('settings', `Error writing settings: ${e}`);
    }
  }

  /** Whether any value changed since the last save. */
  isModified(): boolean {
    return this.modified;
  }

  /** Registers defaults: name1, default1, name2, default2, ... (arc Settings.defaults). */
  defaults(...pairs: unknown[]): void {
    for (let i = 0; i < pairs.length; i += 2) {
      this.defaultValues[pairs[i] as string] = pairs[i + 1];
    }
  }

  /** Hook for subclasses to install defaults; no-op by default. */
  loadDefaults(): void {
    // no-op
  }

  getDefault<T>(name: string): T | undefined {
    return this.defaultValues[name] as T | undefined;
  }

  /** Whether a value (not just a default) is stored for the name. */
  has(name: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.values, name);
  }

  /** Generic get with default. */
  get<T>(name: string, def: T): T {
    return this.has(name) ? (this.values[name] as T) : def;
  }

  /** Generic put; any JSON-compatible value is allowed on this backend. */
  put(name: string, value: unknown): void {
    this.values[name] = value;
    this.modified = true;
    this.save();
  }

  getBool(name: string, def = false): boolean {
    const val = this.has(name) ? this.values[name] : def;
    return typeof val === 'boolean' ? val : def;
  }

  putBool(name: string, value: boolean): void {
    this.put(name, value);
  }

  getInt(name: string, def = 0): number {
    const val = this.has(name) ? this.values[name] : def;
    if (typeof val === 'number') return Math.trunc(val);
    if (typeof val === 'string' && val.trim() !== '' && Number.isFinite(Number(val))) return Math.trunc(Number(val));
    return def;
  }

  putInt(name: string, value: number): void {
    this.put(name, Math.trunc(value));
  }

  getFloat(name: string, def = 0): number {
    const val = this.has(name) ? this.values[name] : def;
    if (typeof val === 'number') return val;
    if (typeof val === 'string' && val.trim() !== '' && Number.isFinite(Number(val))) return Number(val);
    return def;
  }

  putFloat(name: string, value: number): void {
    this.put(name, value);
  }

  getString(name: string, def = ''): string {
    const val = this.has(name) ? this.values[name] : def;
    return typeof val === 'string' ? val : def;
  }

  putString(name: string, value: string): void {
    this.put(name, value);
  }

  /** Stored object (JSON-encoded in storage, decoded transparently). */
  getObject<T>(name: string, def: T): T {
    const val = this.has(name) ? this.values[name] : def;
    return (val as T) ?? def;
  }

  putObject(name: string, value: unknown): void {
    this.put(name, JSON.parse(JSON.stringify(value)) as unknown);
  }

  /** JSON blob accessor (arc putJson/getJson equivalent). */
  getJson<T>(name: string, def: T): T {
    try {
      if (!this.has(name)) return def;
      return JSON.parse(this.getString(name, JSON.stringify(def))) as T;
    } catch (e) {
      Log.err('settings', `Error reading JSON with key '${name}': ${e}`);
      return def;
    }
  }

  putJson(name: string, value: unknown): void {
    this.putString(name, JSON.stringify(value));
  }

  /** Runs the code once, and never again. */
  getBoolOnce(name: string, run?: () => void): boolean {
    const val = this.getBool(name, false);
    if (!val) {
      run?.();
      this.put(name, true);
    }
    return !val;
  }

  /** Removes a value. */
  remove(name: string): void {
    delete this.values[name];
    this.modified = true;
    this.save();
  }

  /** Clears all preference values (not the registered defaults). */
  clearAll(): void {
    this.values = {};
    this.modified = true;
    this.save();
  }

  /** Toggles a boolean value. */
  toggle(name: string): void {
    this.put(name, !this.getBool(name));
  }

  keys(): string[] {
    return Object.keys(this.values);
  }

  keySize(): number {
    return Object.keys(this.values).length;
  }

  /** Creates a typed key and optionally registers its default. */
  name<T>(settingName: string, def?: T): SettingKey<T> {
    if (def !== undefined) this.defaultValues[settingName] = def;
    return { settingName, settingDefault: def };
  }
}

/** Default shared settings instance (mirrors Mindustry's Core.settings). */
export const settings = new Settings();
