/**
 * Bundle loader — port of the Mindustry bundle wiring (Vars.loadSettings +
 * arc.util.I18NBundle.createBundle semantics) for the web.
 *
 * Mindustry behavior being reproduced:
 * - the default bundle (`bundles/bundle.properties`, English) is always loaded;
 * - a locale-specific bundle (e.g. `bundle_zh_CN.properties`) is layered on top
 *   so missing keys fall back to the default bundle (I18NBundle parent chain);
 * - the active locale comes from the `locale` setting ('default' = browser
 *   language), normalizing BCP-47 tags ('zh-CN') to Java style ('zh_CN');
 * - `get` formats `{0}`,`{1}`... placeholders (arc TextFormatter.simpleFormat;
 *   `{{` is an escaped literal brace).
 *
 * Deviation from arc (per W1-G contract): a missing key returns the key itself
 * instead of arc's "???key???" marker. `getOrNull`/`getOr` are provided for
 * code that needs to detect missing keys.
 */
import { Core } from '@/game/core';
import type { BundleApi } from '@/game/core';
import { Fi } from '@/game/arc/files/fi';
import { parseProperties } from '@/game/arc/util/properties';
import { settings as sharedSettings } from '@/game/arc/settings';
import type { Settings } from '@/game/arc/settings';

/** IO surface used by loadBundles (injectable for tests / alternate asset roots). */
export interface BundleIo {
  /** Reads a UTF-8 text asset ('bundles/bundle.properties'); null when missing. */
  fetchText(path: string): Promise<string | null>;
  /** Lists available bundle locale suffixes ('zh_CN', 'de', ...) from the manifest. */
  listBundles(): Promise<string[]>;
}

/** Default browser IO: internal assets via Fi (fetch /assets/... with manifest caching). */
const defaultIo: BundleIo = {
  async fetchText(path: string): Promise<string | null> {
    try {
      return await new Fi(path, 'internal').readString();
    } catch {
      return null;
    }
  },
  async listBundles(): Promise<string[]> {
    const children = await new Fi('bundles', 'internal').list();
    const out: string[] = [];
    for (const c of children) {
      const name = c.name();
      if (name.startsWith('bundle_') && name.endsWith('.properties')) {
        out.push(name.substring('bundle_'.length, name.length - '.properties'.length));
      }
    }
    return out.sort();
  },
};

function appSettings(): Settings {
  return (Core.settings as Settings | null) ?? sharedSettings;
}

/**
 * arc TextFormatter.simpleFormat: replaces `{n}` placeholders with args and
 * `{{` with a literal `{`. Malformed patterns are passed through literally
 * instead of throwing (Java raises IllegalArgumentException; a web UI must not
 * crash over a bundle string).
 */
export function bundleFormat(pattern: string, args: (string | number)[]): string {
  let out = '';
  let placeholder = -1;
  let tokenStart = -1;
  const patternLength = pattern.length;
  for (let i = 0; i < patternLength; i++) {
    const ch = pattern[i];
    if (placeholder < 0) {
      // processing constant part
      if (ch === '{') {
        if (i + 1 < patternLength && pattern[i + 1] === '{') {
          out += '{'; // handle escaped '{'
          i++;
        } else {
          placeholder = 0; // switch to placeholder part
          tokenStart = i;
        }
      } else {
        out += ch;
      }
    } else {
      // processing placeholder part
      if (ch === '}') {
        if (pattern[i - 1] === '{') {
          out += '{}'; // missing argument index (lenient)
        } else if (placeholder >= args.length) {
          out += `{${placeholder}}`; // argument index out of bounds (lenient)
        } else {
          const arg = args[placeholder];
          out += arg === null || arg === undefined ? 'null' : String(arg);
        }
        placeholder = -1; // switch to constant part
      } else if (ch >= '0' && ch <= '9') {
        placeholder = placeholder * 10 + (ch.charCodeAt(0) - 48);
      } else {
        // unexpected char (Java throws); emit the token literally (lenient)
        out += pattern.substring(tokenStart, i + 1);
        placeholder = -1;
      }
    }
  }
  if (placeholder >= 0) {
    out += pattern.substring(tokenStart); // unmatched brace (lenient)
  }
  return out;
}

/** Layers `locale` entries over `defaults` (I18NBundle parent fallback): locale wins, defaults fill gaps. */
export function mergeBundle(defaults: Map<string, string>, locale: Map<string, string>): Map<string, string> {
  const out = new Map<string, string>(defaults);
  for (const [k, v] of locale) out.set(k, v);
  return out;
}

/**
 * Resolves a BCP-47/Java locale tag to an available bundle suffix.
 * Exact match first ('zh-CN' -> 'zh_CN'), then language prefix ('zh' ->
 * first of 'zh_CN'/'zh_TW'), else null (default bundle).
 */
export function resolveBundleLocale(tag: string, available: Set<string>): string | null {
  if (tag.length === 0) return null;
  const norm = tag.replace(/-/g, '_');
  if (available.has(norm)) return norm;
  // try the full tag without script/region subtags progressively (zh-Hans-CN -> zh-Hans -> zh)
  const parts = norm.split('_');
  for (let n = parts.length - 1; n >= 1; n--) {
    const candidate = parts.slice(0, n).join('_');
    if (available.has(candidate)) return candidate;
  }
  const lang = parts[0].toLowerCase();
  const matches: string[] = [];
  for (const a of available) {
    const lower = a.toLowerCase();
    if (lower === lang || lower.startsWith(`${lang}_`)) matches.push(a);
  }
  if (matches.length > 0) {
    matches.sort();
    return matches[0];
  }
  return null;
}

/** Active locale suffix ('en' for the default bundle). */
let activeLocale = 'en';

/** The active bundle (also reachable as Core.bundle). */
export const bundle: BundleApi & {
  format(key: string, args?: (string | number)[]): string;
  formatString(str: string, args?: (string | number)[]): string;
  getOrNull(key: string): string | null;
  getOr(key: string, def: string): string;
} = {
  get(key: string, args?: (string | number)[]): string {
    const value = bundle.properties.get(key);
    if (value === undefined) return key; // missing key -> the key itself (W1-G contract)
    return args !== undefined && args.length > 0 ? bundleFormat(value, args) : value;
  },
  has(key: string): boolean {
    return bundle.properties.has(key);
  },
  getLocale(): string {
    return activeLocale;
  },
  properties: new Map<string, string>(),
  format(key: string, args?: (string | number)[]): string {
    return bundleFormat(bundle.get(key), args ?? []);
  },
  formatString(str: string, args?: (string | number)[]): string {
    return bundleFormat(str, args ?? []);
  },
  getOrNull(key: string): string | null {
    return bundle.properties.get(key) ?? null;
  },
  getOr(key: string, def: string): string {
    return bundle.properties.get(key) ?? def;
  },
};

interface BundleGlobal {
  __mindustryBundle?: typeof bundle;
}

/** Current browser languages (BCP-47 tags, most preferred first). */
function browserLocales(): string[] {
  if (typeof navigator === 'undefined') return [];
  const langs = typeof navigator.languages !== 'undefined' ? Array.from(navigator.languages) : [];
  if (langs.length === 0 && typeof navigator.language === 'string' && navigator.language.length > 0) {
    langs.push(navigator.language);
  }
  return langs;
}

/**
 * Loads the default bundle and (if resolvable) the locale-specific bundle,
 * merging them, then wires `Core.bundle` and `globalThis.__mindustryBundle`
 * (used by the content framework for localized names).
 */
export async function loadBundles(localeOverride?: string, io: BundleIo = defaultIo): Promise<void> {
  // 1) available bundle locales from the asset manifest
  const availableList = await io.listBundles();
  const available = new Set(availableList);

  // 2) pick the target locale: explicit override > 'locale' setting > browser
  let tag = '';
  if (localeOverride !== undefined && localeOverride.length > 0) {
    tag = localeOverride;
  } else {
    const setting = appSettings().getString('locale', 'default');
    if (setting !== 'default' && setting.length > 0) {
      tag = setting;
    } else {
      for (const lang of browserLocales()) {
        if (resolveBundleLocale(lang, available) !== null) {
          tag = lang;
          break;
        }
      }
    }
  }

  // 3) always load the default bundle first
  const defaultText = await io.fetchText('bundles/bundle.properties');
  if (defaultText === null) {
    throw new Error('bundles: default bundle (bundles/bundle.properties) could not be loaded');
  }
  const defaultProps = parseProperties(defaultText);

  // 4) merge the locale bundle on top (missing keys fall back to default)
  const suffix = resolveBundleLocale(tag, available);
  let merged = defaultProps;
  if (suffix !== null) {
    const localeText = await io.fetchText(`bundles/bundle_${suffix}.properties`);
    if (localeText !== null) {
      merged = mergeBundle(defaultProps, parseProperties(localeText));
    }
  }

  // 4b) merge bundles/global.properties over the active bundle (global wins).
  // Java: Vars.java L565-567 — PropertiesUtils.load(globalBundle,
  // files.internal("bundles/global.properties").reader("UTF-8"));
  // bundle.getProperties().putAll(globalBundle);  (sector credits + glyph names)
  const globalText = await io.fetchText('bundles/global.properties');
  if (globalText !== null) {
    for (const [k, v] of parseProperties(globalText)) merged.set(k, v);
  }

  // 5) install the bundle
  bundle.properties = merged;
  activeLocale = suffix ?? 'en';
  Core.bundle = bundle;
  (globalThis as unknown as BundleGlobal).__mindustryBundle = bundle;
}
