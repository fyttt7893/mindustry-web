/**
 * modtest-runner.ts — W23-H mod compatibility matrix runner (bun, headless).
 *
 * Phase S (this file): static validation of the 15 community mods in
 * agent-ctx/modtests/ against the port loader, with a FIELD CENSUS:
 *   1. boot-order imports (same order as smoke.ts — the only bun import
 *      order that survives the module cycles)
 *   2. per-mod: readZip → findManifestEntry → parseManifest → isSupported
 *      (ModMeta.java field matrix: Mods.java L1411-1455)
 *   3. parseModContent + applyModBundles + sprite/script/sound/music
 *      inventory (ContentParser.java parse() L1023-1053 two-phase semantics)
 *   4. field census: every JSON key used per content type, the block "type"
 *      values, and the "consumes" keys — compared with
 *      (a) the port parser's handled fields (extracted from source)
 *      (b) Java's real public field matrix (javap → java-fields.json)
 *   5. matrix report → agent-ctx/modtests/static-matrix.json
 *
 * Usage: bun agent-ctx/modtest-runner.ts
 */

// ---- 1. boot-order imports (browser-real entry order) ----------------------
import '@/game/boot/launcher';
import '@/game/mindustry/ui/ui';
import { Items } from '@/game/mindustry/content/items';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import { Liquids } from '@/game/mindustry/content/liquids';
import { Bullets } from '@/game/mindustry/entities/bullets';
import { UnitTypes } from '@/game/mindustry/content/units';
import { Blocks } from '@/game/mindustry/content/blocks';
import { Weathers } from '@/game/mindustry/content/weathers';
import { Planets, SectorPresets } from '@/game/mindustry/content/planets';
import { applyBlockBehaviors } from '@/game/mindustry/world/blocks/apply';
import { content, ContentType } from '@/game/mindustry/core/content';

import { readZip } from '@/game/mods/loader/zip-reader';
import { parseManifest, parseModJson, isSupported } from '@/game/mods/loader/manifest';
import {
  parseModContent, findManifestEntry, applyModBundles,
  type ContentParseResult,
} from '@/game/mods/loader/content-parser';

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const MODS_DIR = '/home/z/my-project/agent-ctx/modtests';
const OUT = `${MODS_DIR}/static-matrix.json`;

// Java ModMeta public fields (Mods.java L1411-1434) — manifest matrix rows.
const JAVA_MODMETA_FIELDS = [
  'name', 'internalName(derived)', 'minGameVersion', 'displayName', 'author',
  'description', 'subtitle', 'version', 'main', 'repo', 'dependencies',
  'softDependencies', 'hidden', 'java', 'iosCompatible', 'texturescale',
  'pregenerated', 'contentOrder', 'legacyCompatible',
];

// Java ContentType folder names (ContentType.java L10-25) + the legacy alias
// scanned by Mods.loadContent (Mods.java L875-877 lower + ("s" ? "" : "s")).
const JAVA_FOLDERS: Record<string, string[]> = {
  item: ['items'], block: ['blocks'], bullet: ['bullets'], liquid: ['liquids'],
  status: ['statuses', 'status'], unit: ['units'], weather: ['weathers', 'weather'],
  sector: ['sectors'], planet: ['planets'], team: ['teams'],
};

interface ModReport {
  file: string; repo: string; displayName: string; internalName: string;
  version: string; minGameVersion: string; supported: boolean;
  manifestFields: string[];          // keys present in the parsed manifest
  metaFile: string;                  // mod.json / mod.hjson / mod.hmeta
  counts: Record<string, number>;    // items/blocks/liquids/bullets/sprites/...
  patched: string[];
  errors: { file: string; error: string }[];
  warnings: number;
  inventory: Record<string, number>; // sprites-override/sounds/music/bundles/scripts...
  skipped: Record<string, number>;
}

// ---------------------------------------------------------------------------
// port-parser coverage extraction (switch cases read from source — they are
// not runtime-introspectable)
// ---------------------------------------------------------------------------
function extractHandledFields(): {
  item: Set<string>; liquid: Set<string>; block: Set<string>; bullet: Set<string>;
  consumes: Set<string>; blockTypes: Set<string>;
} {
  const src = readFileSync('/home/z/my-project/src/game/mods/loader/content-parser.ts', 'utf8');
  const fn = (name: string): Set<string> => {
    // find `function name(` then brace-count the body (robust to nested braces)
    const start = src.indexOf(`function ${name}(`);
    const fields = new Set<string>();
    if (start === -1) return fields;
    const open = src.indexOf('{', start);
    if (open === -1) return fields;
    let depth = 0;
    let end = -1;
    for (let i = open; i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    if (end === -1) return fields;
    const body = src.slice(open, end);
    for (const f of body.matchAll(/case '([^']+)'/g)) fields.add(f[1]!);
    return fields;
  };
  const blockTypes = new Set<string>();
  for (const m of src.matchAll(/^\s{2}([A-Z][A-Za-z]+):/gm)) blockTypes.add(m[1]!);
  return {
    item: fn('readItemFields'),
    liquid: fn('readLiquidFields'),
    block: fn('readBlockFields'),
    bullet: fn('readBulletFields'),
    consumes: fn('readBlockConsumers'),
    blockTypes,
  };
}

// ---------------------------------------------------------------------------
// census accumulator
// ---------------------------------------------------------------------------
interface Census {
  fields: Record<'item' | 'block' | 'bullet' | 'liquid', Map<string, number>>;
  blockTypes: Map<string, number>;
  bulletTypes: Map<string, number>;
  consumesKeys: Map<string, number>;
  filesParsed: number;
  filesFailed: { file: string; error: string }[];
}

const KIND_FOLDERS: [Census['fields'] extends never ? never : 'item' | 'block' | 'bullet' | 'liquid', string][] = [
  ['item', 'items'], ['block', 'blocks'], ['bullet', 'bullets'], ['liquid', 'liquids'],
];

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
async function main(): Promise<void> {
  Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load(); UnitTypes.load();
  Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load(); applyBlockBehaviors();
  const baseCounts = {
    items: content.count(ContentType.item),
    blocks: content.count(ContentType.block),
    liquids: content.count(ContentType.liquid),
    bullets: content.count(ContentType.bullet),
  };
  console.log(`[runner] vanilla baseline: ${baseCounts.items} items, ${baseCounts.blocks} blocks, ${baseCounts.liquids} liquids, ${baseCounts.bullets} bullets`);

  const handled = extractHandledFields();
  const census: Census = {
    fields: { item: new Map(), block: new Map(), bullet: new Map(), liquid: new Map() },
    blockTypes: new Map(), bulletTypes: new Map(), consumesKeys: new Map(),
    filesParsed: 0, filesFailed: [],
  };

  const files = readdirSync(MODS_DIR).filter((f) => f.endsWith('.zip') && !f.startsWith('dl'));
  const reports: ModReport[] = [];

  for (const file of files.sort()) {
    const data = new Uint8Array(readFileSync(`${MODS_DIR}/${file}`));
    let report: ModReport;
    try {
      report = await analyzeMod(file, data, census);
    } catch (e) {
      report = {
        file, repo: file.replace(/\.zip$/, ''), displayName: '<<CRASH>>', internalName: '',
        version: '', minGameVersion: '', supported: false, manifestFields: [], metaFile: '',
        counts: {}, patched: [], errors: [{ file: '(archive)', error: String(e) }],
        warnings: 0, inventory: {}, skipped: {},
      };
    }
    reports.push(report);
    const c = report.counts;
    console.log(
      `${report.supported ? 'OK ' : 'SKIP'} ${report.displayName.padEnd(28).slice(0, 28)} `
      + `meta=${report.metaFile} mgv=${report.minGameVersion} `
      + `+${c['items'] ?? 0}i +${c['blocks'] ?? 0}b +${c['liquids'] ?? 0}l +${c['bullets'] ?? 0}bl `
      + `spr=${c['sprites'] ?? 0} ov=${report.inventory['sprites-override'] ?? 0} `
      + `snd=${report.inventory['sounds'] ?? 0} mus=${report.inventory['music'] ?? 0} `
      + `bun=${c['bundleKeys'] ?? 0} js=${report.inventory['scripts'] ?? 0} `
      + `patch=${report.patched.length} err=${report.errors.length} warn=${report.warnings}`,
    );
    for (const err of report.errors.slice(0, 6)) console.log(`    ERR ${err.file}: ${err.error.slice(0, 160)}`);
  }

  // ---- census vs port coverage ----
  const uncovered: Record<string, string[]> = {};
  for (const kind of ['item', 'liquid', 'block', 'bullet'] as const) {
    const handledSet = handled[kind];
    uncovered[kind] = [...census.fields[kind].entries()]
      .filter(([f]) => !handledSet.has(f))
      .sort((a, b) => b[1] - a[1])
      .map(([f, n]) => `${f}(${n})`);
  }
  const unknownTypes = [...census.blockTypes.entries()]
    .filter(([t]) => !handled.blockTypes.has(t))
    .sort((a, b) => b[1] - a[1])
    .map(([t, n]) => `${t}(${n})`);
  const unknownConsumes = [...census.consumesKeys.entries()]
    .filter(([t]) => !handled.consumes.has(t))
    .sort((a, b) => b[1] - a[1])
    .map(([t, n]) => `${t}(${n})`);

  console.log('\n===== FIELD CENSUS (port-unhandled) =====');
  for (const [kind, list] of Object.entries(uncovered)) {
    console.log(`${kind}: ${list.slice(0, 60).join(', ')}`);
  }
  console.log(`block types unknown to port: ${unknownTypes.join(', ')}`);
  console.log(`consumes keys unknown to port: ${unknownConsumes.join(', ')}`);

  // ---- java matrix (javap extraction) ----
  let javaFields: Record<string, string[]> = {};
  try { javaFields = JSON.parse(readFileSync(`${MODS_DIR}/java-fields.json`, 'utf8')); } catch { /* extracted later */ }

  // cross-check: census fields that exist on the Java class → TRUE compat gaps
  const compatGaps: Record<string, string[]> = {};
  for (const kind of ['item', 'liquid', 'block', 'bullet'] as const) {
    const handledSet = handled[kind];
    const gaps: string[] = [];
    const cls = kind === 'item' ? 'Item' : kind === 'liquid' ? 'Liquid'
      : kind === 'block' ? 'Block' : 'BulletType';
    for (const [f, n] of census.fields[kind].entries()) {
      if (handledSet.has(f)) continue;
      if ((javaFields[cls] ?? []).includes(f)) gaps.push(`${f}(${n})`);
    }
    compatGaps[kind] = gaps.sort((a, b) => count(b) - count(a));
  }
  console.log('\n===== TRUE COMPAT GAPS (Java-valid fields unhandled by port) =====');
  for (const [kind, gaps] of Object.entries(compatGaps)) {
    console.log(`${kind}: ${gaps.slice(0, 60).join(', ')}`);
  }

  writeFileSync(OUT, JSON.stringify({
    baseline: baseCounts,
    reports,
    census: {
      fields: Object.fromEntries(Object.entries(census.fields).map(([k, m]) =>
        [k, Object.fromEntries([...m.entries()].sort((a, b) => b[1] - a[1]))])),
      blockTypes: Object.fromEntries([...census.blockTypes.entries()].sort((a, b) => b[1] - a[1])),
      bulletTypes: Object.fromEntries([...census.bulletTypes.entries()].sort((a, b) => b[1] - a[1])),
      consumesKeys: Object.fromEntries([...census.consumesKeys.entries()].sort((a, b) => b[1] - a[1])),
      filesParsed: census.filesParsed,
      filesFailed: census.filesFailed,
    },
    uncovered, unknownTypes, unknownConsumes, compatGaps,
    javaModMetaFields: JAVA_MODMETA_FIELDS,
    javaFolders: JAVA_FOLDERS,
  }, null, 1));
  console.log(`\n[runner] wrote ${OUT}`);
}

function count(s: string): number {
  const m = s.match(/\((\d+)\)/);
  return m ? parseInt(m[1]!, 10) : 0;
}

async function analyzeMod(file: string, data: Uint8Array, census: Census): Promise<ModReport> {
  const archive = readZip(data);

  // -- manifest (ModMeta.java L1411-1455 / findMeta Mods.java L1026-1040)
  const metaEntry = findManifestEntry(archive);
  if (metaEntry == null) throw new Error('Invalid file: No mod.json found.');
  const raw = parseModJson(metaEntry.text);
  const manifest = parseManifest(raw);
  const supported = isSupported(manifest);
  const manifestFields = Object.keys(raw);

  // -- folder inventory
  const inventory: Record<string, number> = {};
  for (const dir of ['sprites', 'sprites-override', 'sounds', 'music', 'bundles', 'scripts']) {
    inventory[dir] = archive.entriesUnder(dir).length;
  }

  // -- content parse (registers into the live content registry)
  const result: ContentParseResult = parseModContent(manifest.internalName, archive);
  applyModBundles(archive, result);

  // -- census walk (same files, read-only)
  for (const [kind, folder] of KIND_FOLDERS) {
    const entries = archive.entriesUnder(`content/${folder}`)
      .filter((e) => /\.(json|hjson)$/i.test(e.name));
    for (const entry of entries) {
      try {
        const value = parseModJson(new TextDecoder().decode(entry.data));
        census.filesParsed++;
        for (const field of Object.keys(value)) {
          census.fields[kind].set(field, (census.fields[kind].get(field) ?? 0) + 1);
        }
        if (kind === 'block') {
          const t = typeof value['type'] === 'string' ? value['type'] as string : 'Block';
          census.blockTypes.set(t, (census.blockTypes.get(t) ?? 0) + 1);
          if (value['consumes'] !== null && typeof value['consumes'] === 'object') {
            for (const k of Object.keys(value['consumes'] as Record<string, unknown>)) {
              census.consumesKeys.set(k, (census.consumesKeys.get(k) ?? 0) + 1);
            }
          }
        }
        if (kind === 'bullet') {
          const t = typeof value['type'] === 'string' ? value['type'] as string : 'BasicBulletType';
          census.bulletTypes.set(t, (census.bulletTypes.get(t) ?? 0) + 1);
        }
      } catch (e) {
        census.filesFailed.push({ file: entry.name, error: String(e) });
      }
    }
  }

  return {
    file, repo: file.replace(/\.zip$/, ''), displayName: manifest.displayName,
    internalName: manifest.internalName, version: manifest.version,
    minGameVersion: manifest.minGameVersion, supported,
    manifestFields, metaFile: metaEntry.name,
    counts: {
      items: result.items, blocks: result.blocks, liquids: result.liquids, bullets: result.bullets,
      sprites: result.sprites, bundleKeys: result.bundleKeys,
    },
    patched: result.patched, errors: result.errors, warnings: result.warnings.length,
    inventory, skipped: result.skipped,
  };
}

void main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
