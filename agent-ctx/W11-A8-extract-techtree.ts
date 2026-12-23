/**
 * W11-A8 — Tech tree data extraction + diff (agent-ctx script, NOT src/).
 *
 * 1. Parses the Java reference (v159.7):
 *    - content/{Blocks,Items,Liquids,UnitTypes,SectorPresets}.java → field→registered-name maps
 *    - content/{SerpuloTechTree,ErekirTechTree}.java → full TechNode tree:
 *      (content, parent, child ORDER, explicit objectives, requirement overrides, produce, root flags)
 * 2. Imports the port data module (src/game/mindustry/content/techtree.ts).
 * 3. Diffs: missing/extra nodes, parent edges, child ORDER, objectives, requirements,
 *    produce flags, root metadata.
 * 4. Checks every port content name against the port registries (blocks/units/items/
 *    liquids/sectorpresets .ts) — unregistered content gets hoisted by research.ts
 *    buildNode(), which CHANGES THE TREE SHAPE (user-visible line layout defect).
 *
 * Usage: bun agent-ctx/W11-A8-extract-techtree.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';

const REF = '/home/z/mindustry-ref/mindustry/core/src/mindustry/content';
const PORT = '/home/z/my-project/src/game/mindustry/content';

// ---------------------------------------------------------------------------
// 1a. Java content-class field → registered-name maps
// ---------------------------------------------------------------------------

/** Extracts `field = new Type("registered-name"` pairs. */
function fieldMap(file: string): Record<string, string> {
  const src = readFileSync(`${REF}/${file}.java`, 'utf8');
  const map: Record<string, string> = Object.create(null); // no prototype (Blocks has a field literally named `constructor`)
  const re = /(\w+)\s*=\s*new\s+\w+\(\s*"([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    const field = m[1];
    const name = m[2];
    if (field === 'name' || field === 'localizedName') continue; // ctor-arg assignments
    if (map[field] === undefined) map[field] = name; // keep FIRST (ammo re-assignments don't appear in trees)
    else if (map[field] !== name) console.warn(`[warn] ${file}: field ${field} re-assigned (${map[field]} -> ${name}); keeping first`);
  }
  return map;
}

const blocksMap = fieldMap('Blocks');
const itemsMap = fieldMap('Items');
const liquidsMap = fieldMap('Liquids');
const unitsMap = fieldMap('UnitTypes');
const presetsMap = fieldMap('SectorPresets');

// combined resolution for bare identifiers. Tree files static-import Blocks.*,
// SectorPresets.* (and UnitTypes.* in SerpuloTechTree) — items/liquids are
// ALWAYS qualified (verified by grep), so bare resolution order is
// block > preset > unit; item/liquid never win a bare ref.
const combined: Record<string, { name: string; kind: string }> = Object.create(null);
for (const [kind, map] of [
  ['item', itemsMap], ['liquid', liquidsMap], // lowest priority
  ['unit', unitsMap], ['preset', presetsMap], ['block', blocksMap], // highest last
] as [string, Record<string, string>][]) {
  for (const [field, name] of Object.entries(map)) {
    combined[field] = { name, kind };
  }
}

/** Resolves a content reference expression to its registered name. */
function resolveContent(expr: string): string {
  const e = expr.trim();
  let m = /^(?:mindustry\.content\.)?(Blocks|Items|Liquids|UnitTypes|SectorPresets)\.(\w+)$/.exec(e);
  if (m !== null) {
    const map = { Blocks: blocksMap, Items: itemsMap, Liquids: liquidsMap, UnitTypes: unitsMap, SectorPresets: presetsMap }[m[1] as 'Blocks']!;
    if (map[m[2]] === undefined) throw new Error(`unknown ${m[1]}.${m[2]}`);
    return map[m[2]];
  }
  m = /^(?:mindustry\.content\.)?Planets\.(\w+)$/.exec(e);
  if (m !== null) return m[1]; // planet name = field name
  const c = combined[e];
  if (c === undefined) throw new Error(`unresolvable content ref: ${e}`);
  return c.name;
}

// ---------------------------------------------------------------------------
// 1b. Parse the TechTree java files
// ---------------------------------------------------------------------------

interface XNode {
  content: string;
  kind: string;
  parent: string | null;
  rootName?: string;
  requireUnlock?: boolean;
  produce: boolean;
  objectives: { type: string; content: string }[];
  requirements?: { item: string; amount: number }[];
  children: XNode[];
}

/** Splits a balanced-paren argument list at top-level commas. */
function splitArgs(s: string): string[] {
  const out: string[] = [];
  let depth = 0, start = 0, str = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (str) {
      if (ch === '\\') i++;
      else if (ch === '"') str = false;
      continue;
    }
    if (ch === '"') str = true;
    else if (ch === '(' || ch === '{' || ch === '[') depth++;
    else if (ch === ')' || ch === '}' || ch === ']') depth--;
    else if (ch === ',' && depth === 0) {
      out.push(s.slice(start, i));
      start = i + 1;
    }
  }
  out.push(s.slice(start));
  return out.map((a) => a.trim()).filter((a) => a.length > 0);
}

/** Finds the balanced closing index of the paren/brace open at `openIdx`. */
function matchDelim(s: string, openIdx: number): number {
  const open = s[openIdx];
  const close = open === '(' ? ')' : open === '{' ? '}' : ']';
  let depth = 0, str = false;
  for (let i = openIdx; i < s.length; i++) {
    const ch = s[i];
    if (str) {
      if (ch === '\\') i++;
      else if (ch === '"') str = false;
      continue;
    }
    if (ch === '"') str = true;
    else if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return i;
    }
  }
  throw new Error(`unbalanced ${open} at ${openIdx}`);
}

function parseObjectives(expr: string): { type: string; content: string }[] {
  if (expr in objectiveVars) return objectiveVars[expr];
  // expr like: Seq.with(new SectorComplete(a), new Research(Items.coal), ...)  |  varName
  const inner = expr.startsWith('Seq.with(') ? expr.slice('Seq.with('.length, matchDelim(expr, 'Seq.with('.length - 1)) : expr;
  const out: { type: string; content: string }[] = [];
  for (const arg of splitArgs(inner)) {
    const m = /^new\s+(Research|SectorComplete|OnSector|OnPlanet|Produce|LaunchLoadout)\(\s*(.+?)\s*\)$/.exec(arg);
    if (m === null) throw new Error(`unparsed objective: ${arg}`);
    const type = { Research: 'research', SectorComplete: 'sectorComplete', OnSector: 'onSector', OnPlanet: 'onPlanet', Produce: 'produce', LaunchLoadout: 'launchLoadout' }[m[1] as 'Research']!;
    out.push({ type, content: resolveContent(m[2]) });
  }
  return out;
}

function parseRequirements(expr: string): { item: string; amount: number }[] {
  // ItemStack.with(Items.silicon, 400, Items.graphite, 400)
  const inner = expr.slice('ItemStack.with('.length, matchDelim(expr, 'ItemStack.with('.length - 1));
  const parts = splitArgs(inner);
  const out: { item: string; amount: number }[] = [];
  if (parts.length % 2 !== 0) throw new Error(`odd ItemStack.with args: ${expr}`);
  for (let i = 0; i < parts.length; i += 2) {
    out.push({ item: resolveContent(parts[i]), amount: Number(parts[i + 1]) });
  }
  return out;
}

/** Scans `src` for node calls in order, recursing into lambda blocks. */
function scanNodeCalls(src: string, parent: XNode | null, produceCtx: boolean): XNode[] {
  const re = /\b(nodeRoot|nodeProduce|node)\s*\(/g;
  const found: XNode[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    const call = m[1];
    const openIdx = m.index + m[0].length - 1;
    const closeIdx = matchDelim(src, openIdx);
    const args = splitArgs(src.slice(openIdx + 1, closeIdx));
    const afterCall = closeIdx + 1;

    let content = '';
    let rootName: string | undefined;
    let requireUnlock: boolean | undefined;
    let objectives: { type: string; content: string }[] = [];
    let requirements: { item: string; amount: number }[] | undefined;
    let lambdaIdx = -1;

    for (const arg of args) {
      if (arg.startsWith('"')) {
        rootName = arg.slice(1, -1);
      } else if (arg === 'true' || arg === 'false') {
        requireUnlock = arg === 'true';
      } else if (arg.startsWith('() ->')) {
        lambdaIdx = src.indexOf(arg, openIdx); // locate the lambda literal
      } else if (arg.startsWith('Seq.with(') || /^(erekirSector|[a-zA-Z]\w*)$/.test(arg) && looksLikeObjectivesVar(arg)) {
        objectives = parseObjectives(arg);
      } else if (arg.startsWith('ItemStack.with(')) {
        requirements = parseRequirements(arg);
      } else {
        content = resolveContent(arg);
      }
    }

    const kindOf = (name: string): string => combined[name]?.kind ?? (name in presetsMap ? 'preset' : '?');
    const node: XNode = {
      content, kind: kindOf(content.replace(/^(.*?)$/, (f) => f)), parent: parent?.content ?? null,
      rootName, requireUnlock, produce: call === 'nodeProduce' || produceCtx && false,
      objectives, requirements, children: [],
    };
    node.kind = combinedReverseKind(content);
    found.push(node);

    // recurse into the lambda block if this call has one
    if (lambdaIdx >= 0) {
      const braceOpen = src.indexOf('{', lambdaIdx);
      const braceClose = matchDelim(src, braceOpen);
      node.children = scanNodeCalls(src.slice(braceOpen + 1, braceClose), node, node.produce);
      re.lastIndex = braceClose + 1;
    } else {
      re.lastIndex = afterCall;
    }
  }
  return found;
}

function combinedReverseKind(name: string): string {
  for (const [kind, map] of [
    ['block', blocksMap], ['item', itemsMap], ['liquid', liquidsMap],
    ['unit', unitsMap], ['preset', presetsMap],
  ] as [string, Record<string, string>][]) {
    if (Object.values(map).includes(name)) return kind;
  }
  return '?';
}

/** Known Seq<Objective> local variables in the tree files. */
const objectiveVars: Record<string, { type: string; content: string }[]> = Object.create(null);
// ErekirTechTree.java L54: Seq<Objective> erekirSector = Seq.with(new OnPlanet(Planets.erekir));
objectiveVars.erekirSector = [{ type: 'onPlanet', content: 'erekir' }];
function looksLikeObjectivesVar(arg: string): boolean {
  return arg in objectiveVars;
}

// Strips line + block comments (the tree files contain commented-out nodes
// that must NOT be parsed).
function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (m) => ' '.repeat(m.length));
}

function parseTreeFile(file: string): XNode[] {
  const src = stripComments(readFileSync(`${REF}/${file}.java`, 'utf8'));
  const produceFix = (nodes: XNode[]): void => {
    for (const n of nodes) produceFix(n.children);
  };
  const roots = scanNodeCalls(src, null, false);
  produceFix(roots);
  // nodeProduce objectives: Produce(content) is appended at runtime; mark via produce flag
  return roots;
}

const serpuloJava = parseTreeFile('SerpuloTechTree');
const erekirJava = parseTreeFile('ErekirTechTree');

// ---------------------------------------------------------------------------
// 2. Port data
// ---------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-var-requires
const port = require('../src/game/mindustry/content/techtree.ts') as {
  SerpuloTechTree: PortNode[];
  ErekirTechTree: PortNode[];
  ErekirCostMultipliers: Record<string, number>;
};
interface PortNode {
  content: string;
  children?: PortNode[];
  requirements?: { item: string; amount: number }[];
  objectives?: { type: string; content: string }[];
  produce?: boolean;
  isRoot?: boolean;
  rootName?: string;
  requireUnlock?: boolean;
  planet?: string;
  researchCostMultipliers?: Record<string, number>;
}

// ---------------------------------------------------------------------------
// 3. Diff
// ---------------------------------------------------------------------------

const problems: string[] = [];
const counts = { nodesJava: 0, nodesPort: 0, parent: 0, order: 0, missing: 0, extra: 0, objectives: 0, requirements: 0, produce: 0, root: 0 };

function diffTree(j: XNode, p: PortNode, path: string): void {
  counts.nodesJava++;
  const jc = j.children.map((c) => c.content);
  const pc = (p.children ?? []).map((c) => c.content);
  for (const c of j.children) {
    if (!pc.includes(c.content)) { problems.push(`MISSING node '${c.content}' (java child of '${j.content}' @ ${path})`); counts.missing++; }
  }
  for (const name of pc) {
    if (!jc.includes(name)) { problems.push(`EXTRA node '${name}' (port child of '${p.content}' @ ${path})`); counts.extra++; }
  }
  // order: compare the longest common subsequence? No — exact order matters for
  // BranchTreeLayout (halves split + sibling positions). Compare as sequences
  // of the intersection.
  const jSeq = jc.filter((c) => pc.includes(c));
  const pSeq = pc.filter((c) => jc.includes(c));
  if (jSeq.join('|') !== pSeq.join('|')) {
    problems.push(`ORDER mismatch under '${j.content}': java=[${jSeq.join(', ')}] port=[${pSeq.join(', ')}]`);
    counts.order++;
  }
  // parent edges of children
  for (const c of j.children) {
    const pcn = (p.children ?? []).find((x) => x.content === c.content);
    if (pcn === undefined) continue;
    // recursion checks c's own subtree; parent implied by position
    diffTree(c, pcn, `${path}/${c.content}`);
  }
  // objectives (explicit only — runtime adds sector-parent auto-inserts, produce,
  // dependency research objectives)
  const jo = j.objectives.map((o) => `${o.type}:${o.content}`);
  const po = (p.objectives ?? []).map((o) => `${o.type}:${o.content}`);
  if (jo.join('|') !== po.join('|')) {
    problems.push(`OBJECTIVES mismatch '${j.content}': java=[${jo.join(', ')}] port=[${po.join(', ')}]`);
    counts.objectives++;
  }
  // requirements override
  const jr = j.requirements ?? null;
  const pr = p.requirements ?? null;
  if ((jr === null) !== (pr === null) || (jr !== null && pr !== null && jr.map((r) => `${r.item}:${r.amount}`).join(',') !== pr.map((r) => `${r.item}:${r.amount}`).join(','))) {
    problems.push(`REQUIREMENTS mismatch '${j.content}': java=${jr === null ? '(derived)' : JSON.stringify(jr)} port=${pr === null ? '(derived)' : JSON.stringify(pr)}`);
    counts.requirements++;
  }
  // produce flag
  if (j.produce !== (p.produce === true)) {
    problems.push(`PRODUCE mismatch '${j.content}': java=${j.produce} port=${p.produce === true}`);
    counts.produce++;
  }
}

function diffRoot(jArr: XNode[], pArr: PortNode[], label: string): void {
  const j = jArr[0];
  const p = pArr[0];
  if (j.content !== p.content) problems.push(`ROOT content ${label}: java=${j.content} port=${p.content}`);
  if (j.rootName !== p.rootName) problems.push(`ROOT name ${label}: java=${j.rootName} port=${p.rootName}`);
  if ((j.requireUnlock === true) !== (p.requireUnlock === true)) problems.push(`ROOT requireUnlock ${label}: java=${j.requireUnlock === true} port=${p.requireUnlock === true}`);
  counts.root++;
  diffTree(j, p, label);
}

function countPort(p: PortNode): number {
  let n = 1;
  for (const c of p.children ?? []) n += countPort(c);
  return n;
}
counts.nodesPort += countPort(port.SerpuloTechTree[0]) + countPort(port.ErekirTechTree[0]);

diffRoot(serpuloJava, port.SerpuloTechTree, 'serpulo');
diffRoot(erekirJava, port.ErekirTechTree, 'erekir');

// ---------------------------------------------------------------------------
// 4. Port registry existence check (hoisting hazard)
// ---------------------------------------------------------------------------

function registeredNames(file: string): Set<string> {
  const src = readFileSync(`${PORT}/${file}.ts`, 'utf8');
  const set = new Set<string>();
  const re = /new\s+\w+(?:Block|Generator|Battery|Turret|Reconstructor|Fabricator|Assembler|Unit|Item|Liquid|Preset|Type|Press|Drill|Smelter|Router|Conduit|Wall|Door|Mend|Projector|Node|Tank|Container|Vault|Unloader|Sorter|Gate|Bridge|Conveyor|Duct|Loader|Pad|Accelerator|Condenser|Crusher|Furnace|Heater|Chamber|Synthesizer|Crucible|Incinerator|Centrifuge|Mixer|Melter|Separator|Disassembler|Cultivator|Extractor|Pump|Junction|Diode|Tower|Radar|Display|Processor|Cell|Bank|Switch|Message|Canvas|Repair|Turret|Mine|Illuminator|Bore|Driver|Module)\(\s*'([\w-]+)'/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) set.add(m[2]);
  // generic fallback: any new Xxx('name'
  const re2 = /new\s+\w+\(\s*'([\w-]+)'/g;
  while ((m = re2.exec(src)) !== null) set.add(m[1]);
  return set;
}

const portNames = new Set<string>([
  ...registeredNames('blocks'), ...registeredNames('units'),
  ...registeredNames('items'), ...registeredNames('liquids'), ...registeredNames('planets'),
]);

const unregistered: string[] = [];
function checkReg(p: PortNode): void {
  if (!portNames.has(p.content)) unregistered.push(p.content);
  for (const c of p.children ?? []) checkReg(c);
}
checkReg(port.SerpuloTechTree[0]);
checkReg(port.ErekirTechTree[0]);

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

writeFileSync('/home/z/my-project/agent-ctx/tmp/w11a8-java-tree.json', JSON.stringify({ serpulo: serpuloJava, erekir: erekirJava }, null, 1));

console.log(`Java nodes: serpulo=${countX(serpuloJava[0])} erekir=${countX(erekirJava[0])}`);
console.log(`Port nodes: ${counts.nodesPort}`);
console.log(`Counts: ${JSON.stringify(counts)}`);
console.log(`\n=== PROBLEMS (${problems.length}) ===`);
for (const p of problems) console.log(`  ${p}`);
console.log(`\n=== PORT CONTENT NOT REGISTERED (${unregistered.length}) — hoisted at runtime, changes layout ===`);
for (const u of [...new Set(unregistered)]) console.log(`  ${u}`);

function countX(n: XNode): number {
  let c = 1;
  for (const ch of n.children) c += countX(ch);
  return c;
}
