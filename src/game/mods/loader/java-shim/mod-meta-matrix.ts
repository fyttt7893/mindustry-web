/**
 * mod-meta-matrix.ts — full mod.json/mod.hjson field matrix (Java shim, W23-G).
 *
 * Java reference: mindustry.mod.Mods.ModMeta (v160.8 source, Mods.java
 * L1411-1483) — every public field is listed below with its exact Java
 * semantics, so a mod author can diff mod.json behavior 1:1 against the
 * web port. The parser (`parseFullModMeta`) mirrors `ModMeta.fromJson`
 * (Mods.java L1038: `json.fromJson(ModMeta.class, ...)`) for ALL fields;
 * the web-port support status per field lives in META_FIELD_MATRIX.
 *
 * NOTE on "hiddenJava": there is no such field in ModMeta.java — the
 * complete field set is: name, internalName(derived), minGameVersion,
 * displayName, author, description, subtitle, version, main, repo,
 * dependencies, softDependencies, hidden, java, iosCompatible,
 * texturescale, pregenerated, contentOrder, legacyCompatible.
 */

import { stripColors } from '../manifest';

/** Support status of one mod.json field on the web port. */
export type FieldSupport =
  | 'supported' // parsed AND consumed by the port
  | 'parsed' // parsed + surfaced (display/diagnostics only)
  | 'ignored'; // parsed for completeness; port behavior does not depend on it

/** One row of the mod.json field matrix. */
export interface ModMetaFieldInfo {
  /** mod.json key (Java field name). */
  key: string;
  /** Java type (ModMeta.java). */
  javaType: string;
  /** Java default when the key is absent. */
  javaDefault: string;
  /** Web-port support status. */
  support: FieldSupport;
  /** Java behavior + web-port behavior / degradation note. */
  notes: string;
}

/**
 * The complete mod.json field matrix — 1 row per ModMeta.java field.
 * This is the single source of truth for W23-G-MATRIX.md §mod.json.
 */
export const META_FIELD_MATRIX: ModMetaFieldInfo[] = [
  {
    key: 'name',
    javaType: 'String',
    javaDefault: '(required; null name → loadMod throws ModLoadException)',
    support: 'supported',
    notes: 'Colors stripped (cleanup L1447); internalName = lower(name) with spaces→"-" (L1454). The port keys content/sprites as <internalName>-<name> exactly like Java.',
  },
  {
    key: 'internalName',
    javaType: 'String (derived)',
    javaDefault: 'lower(name).replace(" ","-")',
    support: 'supported',
    notes: 'Not written by mod authors — derived in both Java (L1454) and the port. Used for texture prefixes and settings keys mod-<name>-enabled.',
  },
  {
    key: 'displayName',
    javaType: 'String?',
    javaDefault: 'name',
    support: 'supported',
    notes: 'Colors stripped (L1448-1449); defaults to name. Shown in the ModsDialog title/rows on both platforms.',
  },
  {
    key: 'author',
    javaType: 'String?',
    javaDefault: 'null',
    support: 'supported',
    notes: 'Colors stripped (L1451). Shown in showMod details.',
  },
  {
    key: 'description',
    javaType: 'String?',
    javaDefault: 'null',
    support: 'supported',
    notes: 'Colors stripped (L1452). Shown in showMod details; also the fallback for shortDescription.',
  },
  {
    key: 'subtitle',
    javaType: 'String?',
    javaDefault: 'null',
    support: 'supported',
    notes: 'Colors stripped + newlines removed (L1453). Overrides description in the mods list subtitle (max 90 chars).',
  },
  {
    key: 'version',
    javaType: 'String?',
    javaDefault: '"0"',
    support: 'supported',
    notes: 'Text after the first \\n is discarded (loadMod L1215-1220). Numeric hjson (version: 146) coerced to string.',
  },
  {
    key: 'minGameVersion',
    javaType: 'String',
    javaDefault: '"0"',
    support: 'supported',
    notes: 'Java L1179: class init only when Version.isAtLeast(); the port gates mod loading on the 159.7 base (isSupported()). Above base → mod listed with a version error, never dropped silently.',
  },
  {
    key: 'main',
    javaType: 'String?',
    javaDefault: '<camelName>.<camelName>Mod convention (L1122)',
    support: 'parsed',
    notes: 'Java class FQCN. On the web port it CANNOT be instantiated (no JVM): java-shim resolves it, scans the .class bytes statically and reports "logic not executable".',
  },
  {
    key: 'java',
    javaType: 'boolean',
    javaDefault: 'false',
    support: 'parsed',
    notes: 'Marks a Java-class mod (L1124, L1176: "if the mod is explicitly marked as java, try loading it anyway"). On the port it routes the mod into the java-shim: resources still load, logic degrades with an explicit notice.',
  },
  {
    key: 'hidden',
    javaType: 'boolean',
    javaDefault: 'false',
    support: 'ignored',
    notes: 'Java L840-841: hidden mods skip loadContent(); plugins are force-hidden (L1210-1212). Port currently loads content folders for all mods; hidden is parsed for fidelity only.',
  },
  {
    key: 'repo',
    javaType: 'String?',
    javaDefault: 'null',
    support: 'parsed',
    notes: 'LoadedMod.getRepo (L1286) prefers settings mod-<name>-repo over meta.repo — used by the in-game browser for updates. Surfaced by the shim report; no update client on the port.',
  },
  {
    key: 'dependencies',
    javaType: 'Seq<String>',
    javaDefault: '[]',
    support: 'parsed',
    notes: 'resolveDependencies L1044-1097: load order + missing-dep UI states. Parsed; ordering falls back to internal-name sort (documented deviation).',
  },
  {
    key: 'softDependencies',
    javaType: 'Seq<String>',
    javaDefault: '[]',
    support: 'parsed',
    notes: 'Optional deps (L1052-1054). Parsed, same treatment as dependencies.',
  },
  {
    key: 'iosCompatible',
    javaType: 'boolean',
    javaDefault: 'false',
    support: 'parsed',
    notes: 'L1426: only meaningful for JS mods on iOS (extend()/JavaAdapter ban). The web port is the same class of platform restriction for Java logic — the shim reports it analogously.',
  },
  {
    key: 'texturescale',
    javaType: 'float',
    javaDefault: '1.0f',
    support: 'ignored',
    notes: 'L1427-1428: sprite rescaling (1x vs 2x assets). Port registers sprites at native size; field parsed for completeness.',
  },
  {
    key: 'pregenerated',
    javaType: 'boolean',
    javaDefault: 'false',
    support: 'ignored',
    notes: 'L1429-1430: skip bleeding/content icon generation. Port has no atlas packing step; parsed only.',
  },
  {
    key: 'contentOrder',
    javaType: 'String[]',
    javaDefault: '{}',
    support: 'ignored',
    notes: 'L1432: content load ordering by name. Port loads content sorted by file name (Java LoadRun.compareTo default); parsed only.',
  },
  {
    key: 'legacyCompatible',
    javaType: 'boolean',
    javaDefault: 'false',
    support: 'ignored',
    notes: 'L1434 + L1180: allows old major-version Java mods. No equivalent gate on the port (no class execution at all).',
  },
];

/** Every mod.json field, parsed (types coerced the way ModMeta.fromJson does). */
export interface FullModMeta {
  name: string;
  internalName: string;
  displayName: string;
  author: string | null;
  description: string | null;
  subtitle: string | null;
  version: string;
  minGameVersion: string;
  main: string | null;
  java: boolean;
  hidden: boolean;
  repo: string | null;
  dependencies: string[];
  softDependencies: string[];
  iosCompatible: boolean;
  texturesScale: number;
  pregenerated: boolean;
  contentOrder: string[];
  legacyCompatible: boolean;
}

function asString(value: unknown): string | null {
  // hjson unquoted numbers in string fields (version: 146, minGameVersion: 146)
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' ? value : null;
}

function asBool(value: unknown): boolean {
  return value === true || value === 'true';
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((d): d is string => typeof d === 'string');
}

function asNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

/**
 * Parses every ModMeta field out of a parsed mod.json object
 * (ModMeta.fromJson + cleanup, Mods.java L1038 + L1446-1455).
 */
export function parseFullModMeta(raw: Record<string, unknown>): FullModMeta {
  const name = stripColors(asString(raw['name'])?.trim() ?? '');
  const displayNameRaw = asString(raw['displayName']);
  const versionRaw = asString(raw['version']);
  // loadMod L1215-1220: discard everything after the first line break
  const version = versionRaw == null ? '0' : (versionRaw.split('\n', 1)[0] ?? '0');
  const subtitleRaw = asString(raw['subtitle']);
  const minGameVersion = asString(raw['minGameVersion']) ?? '0';
  const authorRaw = asString(raw['author']);

  return {
    name,
    internalName: name.toLowerCase().replaceAll(' ', '-'),
    displayName: displayNameRaw == null ? name : stripColors(displayNameRaw),
    author: authorRaw == null ? null : stripColors(authorRaw),
    description: asString(raw['description']),
    subtitle: subtitleRaw == null ? null : stripColors(subtitleRaw).replaceAll('\n', ''),
    version,
    minGameVersion: minGameVersion.length === 0 ? '0' : minGameVersion,
    main: asString(raw['main']),
    java: asBool(raw['java']),
    hidden: asBool(raw['hidden']),
    repo: asString(raw['repo']),
    dependencies: asStringArray(raw['dependencies']),
    softDependencies: asStringArray(raw['softDependencies']),
    iosCompatible: asBool(raw['iosCompatible']),
    texturesScale: asNumber(raw['texturescale'], 1.0),
    pregenerated: asBool(raw['pregenerated']),
    contentOrder: asStringArray(raw['contentOrder']),
    legacyCompatible: asBool(raw['legacyCompatible']),
  };
}
