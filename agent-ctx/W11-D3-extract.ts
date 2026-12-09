/**
 * W11-D3 — TechTree data extraction & diff (REPORT-ONLY tool; lives in agent-ctx/).
 *
 * 1. Parses Java SerpuloTechTree.java + ErekirTechTree.java (v159.7 ref) into a
 *    flat node table: content name, parent, sibling order, explicit objectives,
 *    explicit requirements, produce flag, root flags, cost multipliers.
 * 2. Imports the port's src/game/mindustry/content/techtree.ts (pure data) and
 *    dumps the same table.
 * 3. Diffs the tables (missing/extra nodes, parents, sibling order, objectives,
 *    requirements, flags) and ALSO runs the Java BranchTreeLayout algorithm
 *    (re-implemented 1:1 below from BranchTreeLayout.java + ResearchDialog
 *    treeLayout()) on both trees to diff FINAL x/y positions.
 * 4. Verifies every port data content name resolves to registered content.
 *
 * Run: bun agent-ctx/W11-D3-extract.ts   (no source edits; writes W11-D3-diff.txt)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import {
  SerpuloTechTree as PortSerpulo,
  ErekirTechTree as PortErekir,
  ErekirCostMultipliers,
} from '../src/game/mindustry/content/techtree';
import type { TechNode as PortNodeData } from '../src/game/mindustry/content/techtree';

const REF = '/home/z/mindustry-ref/mindustry/core/src/mindustry/content';
const PORT = '/home/z/my-project/src/game/mindustry/content';

// ---------------------------------------------------------------------------
// A. Java-identifier -> registered content name mapping (from port content files)
// ---------------------------------------------------------------------------
function buildNameMap(): Record<string, { name: string; kind: string }> {
  // NOTE: null prototype — plain objects inherit `constructor` etc. from
  // Object.prototype and would shadow real content ids like Java's `constructor` block.
  const map = Object.create(null) as Record<string, { name: string; kind: string }>;
  const add = (id: string, name: string, kind: string): void => {
    if (map[id] && map[id].name !== name) {
      // collision (e.g. block `water` vs liquid `water`) — keep both via kind
      map[`${kind}:${id}`] = { name, kind };
      return;
    }
    map[id] = { name, kind };
    map[`${kind}:${id}`] = { name, kind };
  };
  const scan = (file: string, kind: string): void => {
    const src = readFileSync(`${PORT}/${file}`, 'utf8');
    // matches `this.x = def(H(new Y('name'` and `this.x = content.handle(new Y('name'`
    const re = /this\.(\w+)\s*=\s*(?:[\w.]+\(\s*)*(?:H\(\s*)*new\s+\w+\('([^']+)'/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) add(m[1], m[2], kind);
  };
  scan('blocks.ts', 'block');
  scan('units.ts', 'unit');
  scan('items.ts', 'item');
  scan('liquids.ts', 'liquid');
  // planets.ts: SectorPreset + Planet
  const psrc = readFileSync(`${PORT}/planets.ts`, 'utf8');
  {
    const re = /this\.(\w+)\s*=\s*content\.handle\(new\s+(SectorPreset|Planet)\('([^']+)'/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(psrc)) !== null) add(m[1], m[3], m[2] === 'Planet' ? 'planet' : 'preset');
  }
  return map;
}
const NAME_MAP = buildNameMap();
const REGISTERED = new Set(Object.values(NAME_MAP).map((v) => v.name));

// ---------------------------------------------------------------------------
// B. Java source parsing
// ---------------------------------------------------------------------------
interface JNode {
  planet: 'serpulo' | 'erekir';
  name: string; // registered content name
  javaId: string; // Java identifier as written
  parent: string | null; // content name of parent (null = root)
  order: number; // index within parent's children
  produce: boolean;
  isRoot: boolean;
  rootName?: string;
  requireUnlock?: boolean;
  objectives: string[]; // normalized "type:contentName"
  requirements?: [string, number][];
  depth: number;
  line: number; // 1-based line in the source file
}

/** Strip // and /* *\/ comments, string-aware. Removed comments are replaced by
 *  their contained newlines so line numbers stay 1:1 with the raw source. */
function stripComments(src: string): string {
  let out = '';
  let i = 0;
  let str: string | null = null;
  while (i < src.length) {
    const c = src[i], d = src[i + 1];
    if (str !== null) {
      out += c;
      if (c === '\\') { out += d ?? ''; i += 2; continue; }
      if (c === str) str = null;
      i++;
      continue;
    }
    if (c === '"' || c === "'") { str = c; out += c; i++; continue; }
    if (c === '/' && d === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && d === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

interface RawCall {
  kind: 'node' | 'nodeRoot' | 'nodeProduce';
  start: number; // index of call start
  end: number; // index after closing paren
  lambdaBrace: number; // -1 if no lambda; index of '{' opening the lambda body
  lambdaEnd: number; // index after matching '}'
  args: string[]; // top-level args
  line: number;
}

/** Find matching close paren from the '(' at index `open` (string-aware). */
function matchParen(src: string, open: number): number {
  let depth = 0, str: string | null = null;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (str !== null) {
      if (c === '\\') { i++; continue; }
      if (c === str) str = null;
      continue;
    }
    if (c === '"' || c === "'") { str = c; continue; }
    if (c === '(') depth++;
    else if (c === ')') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

/** Find matching close brace from the '{' at index `open` (string-aware). */
function matchBrace(src: string, open: number): number {
  let depth = 0, str: string | null = null;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (str !== null) {
      if (c === '\\') { i++; continue; }
      if (c === str) str = null;
      continue;
    }
    if (c === '"' || c === "'") { str = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

function lineAt(src: string, idx: number): number {
  let n = 1;
  for (let i = 0; i < idx; i++) if (src[i] === '\n') n++;
  return n;
}

function splitTopLevel(s: string): string[] {
  const parts: string[] = [];
  let depth = 0, str: string | null = null, cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (str !== null) {
      cur += c;
      if (c === '\\') { cur += s[i + 1] ?? ''; i++; continue; }
      if (c === str) str = null;
      continue;
    }
    if (c === '"' || c === "'") { str = c; cur += c; continue; }
    if (c === '(' || c === '[') { depth++; cur += c; continue; }
    if (c === ')' || c === ']') { depth--; cur += c; continue; }
    if (c === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function normalizeObjective(expr: string): string | null {
  // port techtree.ts type names: research | sectorComplete | onSector | onPlanet
  let m = expr.match(/^new\s+SectorComplete\(\s*([\w.]+)\s*\)$/);
  if (m) return `sectorComplete:${resolveId(m[1])}`;
  m = expr.match(/^new\s+OnSector\(\s*([\w.]+)\s*\)$/);
  if (m) return `onSector:${resolveId(m[1])}`;
  m = expr.match(/^new\s+OnPlanet\(\s*([\w.]+)\s*\)$/);
  if (m) return `onPlanet:${resolveId(m[1])}`;
  m = expr.match(/^new\s+Research\(\s*([\w.]+)\s*\)$/);
  if (m) return `research:${resolveId(m[1])}`;
  return null;
}

function resolveId(id: string): string {
  // qualified: Items.x / Liquids.x / UnitTypes.x / SectorPresets.x / Planets.x
  if (id.includes('.')) {
    const [qual, field] = id.split('.');
    const kindByQual: Record<string, string> = {
      Items: 'item', Liquids: 'liquid', UnitTypes: 'unit',
      SectorPresets: 'preset', Planets: 'planet',
    };
    const k = kindByQual[qual];
    if (k) {
      const hit = NAME_MAP[`${k}:${field}`] ?? NAME_MAP[field];
      if (hit) return hit.name;
    }
  }
  const hit = NAME_MAP[id];
  if (hit) return hit.name;
  return `??${id}`;
}

function parseJavaFile(file: string, planet: 'serpulo' | 'erekir'): JNode[] {
  const raw = readFileSync(`${REF}/${file}`, 'utf8');
  const src = stripComments(raw);
  const varObjs: Record<string, string[]> = {};
  // pre-pass: Seq<Objective> <name> = Seq.with(...)
  {
    const re = /Seq<Objective>\s+(\w+)\s*=\s*Seq\.with\(([^;]*)\)\s*;/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
      varObjs[m[1]] = splitTopLevel(m[2]).map(normalizeObjective).filter((x): x is string => x !== null);
    }
  }

  const calls: RawCall[] = [];
  const re = /\b(nodeRoot|nodeProduce|node)\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    const kind = m[1] as RawCall['kind'];
    const open = m.index + m[0].length - 1;
    const close = matchParen(src, open);
    if (close === -1) continue;
    const inner = src.slice(open + 1, close);
    const args = splitTopLevel(inner);
    // find lambda arg ("() -> { ... }")
    const lambdaIdx = args.findIndex((a) => a.replace(/\s+/g, ' ').startsWith('() ->'));
    let lambdaBrace = -1, lambdaEnd = -1;
    if (lambdaIdx !== -1) {
      const argStart = open + 1 + inner.indexOf(args[lambdaIdx]);
      const b = src.indexOf('{', argStart);
      // the brace must belong to this arg (before close)
      if (b !== -1 && b < close) {
        lambdaBrace = b;
        lambdaEnd = matchBrace(src, b) + 1;
      }
    }
    calls.push({ kind, start: m.index, end: close + 1, lambdaBrace, lambdaEnd, args, line: lineAt(raw, m.index) });
    // NOTE: do NOT advance lastIndex past the call — nested node() calls live
    // inside this call's lambda and must still be matched.
  }

  // parent = innermost enclosing lambda body
  const nodes: JNode[] = [];
  const parentOf = (c: RawCall): RawCall | null => {
    let best: RawCall | null = null;
    for (const o of calls) {
      if (o.lambdaBrace === -1) continue;
      if (o.lambdaBrace < c.start && c.start < o.lambdaEnd) {
        if (best === null || o.lambdaBrace > best.lambdaBrace) best = o;
      }
    }
    return best;
  };

  // count per-parent order
  const orderCount = new Map<string, number>();
  for (const c of calls) {
    const p = parentOf(c);
    let contentArg: string;
    let produce = false, isRoot = false, requireUnlock: boolean | undefined;
    let rootName: string | undefined;
    const objectives: string[] = [];
    let requirements: [string, number][] | undefined;

    if (c.kind === 'nodeRoot') {
      isRoot = true;
      // nodeRoot("name", content, [requireUnlock], lambda)
      rootName = c.args[0].replace(/"/g, '');
      contentArg = c.args[1];
      if (c.args.length >= 4 && c.args[2] === 'true') requireUnlock = true;
    } else {
      contentArg = c.args[0];
      produce = c.kind === 'nodeProduce';
      for (const a of c.args.slice(1)) {
        const t = a.replace(/\s+/g, ' ').trim();
        if (t.startsWith('() ->')) continue;
        if (t.startsWith('Seq.with(')) {
          const inner = t.slice('Seq.with('.length, t.length - 1);
          for (const o of splitTopLevel(inner)) {
            const n = normalizeObjective(o);
            if (n) objectives.push(n);
          }
        } else if (t.startsWith('ItemStack.with(')) {
          const inner = t.slice('ItemStack.with('.length, t.length - 1);
          const parts = splitTopLevel(inner);
          requirements = [];
          for (let i = 0; i + 1 < parts.length; i += 2) {
            requirements.push([resolveId(parts[i]), parseInt(parts[i + 1], 10)]);
          }
        } else if (varObjs[t] !== undefined) {
          objectives.push(...varObjs[t]);
        }
      }
    }

    const name = resolveId(contentArg);
    const parentCall = p;
    const parentName = parentCall === null ? null : resolveId(parentCall.args[p.kind === 'nodeRoot' ? 1 : 0]);
    const orderKey = `${planet}|${parentName ?? '$root'}`;
    const order = orderCount.get(orderKey) ?? 0;
    orderCount.set(orderKey, order + 1);

    nodes.push({
      planet, name, javaId: contentArg, parent: parentName, order, produce, isRoot,
      rootName, requireUnlock, objectives, requirements,
      depth: 0, line: c.line,
    });
  }

  // depth pass
  const byName = new Map(nodes.map((n) => [n.name, n]));
  for (const n of nodes) {
    let d = 0, cur: JNode | undefined = n;
    while (cur && cur.parent !== null) { d++; cur = byName.get(cur.parent); }
    n.depth = d;
  }
  return nodes;
}

// ---------------------------------------------------------------------------
// C. Port data dump
// ---------------------------------------------------------------------------
interface PNode {
  planet: 'serpulo' | 'erekir';
  name: string;
  parent: string | null;
  order: number;
  produce: boolean;
  isRoot: boolean;
  rootName?: string;
  requireUnlock?: boolean;
  objectives: string[];
  requirements?: [string, number][];
  depth: number;
}

function dumpPort(roots: PortNodeData[], planet: 'serpulo' | 'erekir'): PNode[] {
  const out: PNode[] = [];
  const walk = (data: PortNodeData, parent: string | null, order: number, depth: number): void => {
    out.push({
      planet,
      name: data.content,
      parent, order, depth,
      produce: data.produce === true,
      isRoot: data.isRoot === true,
      rootName: data.rootName,
      requireUnlock: data.requireUnlock,
      objectives: (data.objectives ?? []).map((o) => `${o.type}:${o.content}`),
      requirements: data.requirements?.map((r) => [r.item, r.amount] as [string, number]),
    });
    let i = 0;
    for (const ch of data.children ?? []) walk(ch, data.content, i++, depth + 1);
  };
  let i = 0;
  for (const r of roots) walk(r, null, i++, 0);
  return out;
}

// ---------------------------------------------------------------------------
// D. Java BranchTreeLayout simulation (1:1 from BranchTreeLayout.java +
//    ResearchDialog.treeLayout) — run on a generic tree of names.
// ---------------------------------------------------------------------------
class SimNode {
  name: string;
  children: SimNode[];
  width = 60;
  height = 60;
  x = 0;
  y = 0;
  prelim = 0;
  mode = 0;
  change = 0;
  shift = 0;
  cachedWidth = -1;
  number = -1;
  thread: SimNode | null = null;
  ancestor: SimNode | null = null;
  constructor(name: string, children: SimNode[] = []) {
    this.name = name;
    this.children = children;
  }
  /** TreeNode.calcWidth — cached subtree width (cache survives both passes). */
  calcWidth(): number {
    if (this.children.length === 0) return this.width;
    if (this.cachedWidth > 0) return this.cachedWidth;
    let c = 0;
    for (const n of this.children) c += n.calcWidth();
    this.cachedWidth = Math.max(this.width, c);
    return this.cachedWidth;
  }
}
const newSim = (name: string): SimNode => new SimNode(name);

class SimLayout {
  sizeOfLevel: number[] = [];
  constructor(public rootLocation: 'top' | 'bottom', public gapBetweenLevels = 20, public gapBetweenNodes = 20) {}
  private isY(): boolean { return this.rootLocation === 'top' || this.rootLocation === 'bottom'; }
  private sign(): number { return this.rootLocation === 'bottom' ? -1 : 1; }
  private thickness(n: SimNode): number { return this.isY() ? n.height : n.calcWidth(); }
  private size(n: SimNode): number { return this.isY() ? n.calcWidth() : n.height; }
  calcSizeOfLevels(n: SimNode, level: number): void {
    let old = 0;
    if (this.sizeOfLevel.length <= level) this.sizeOfLevel.push(0);
    else old = this.sizeOfLevel[level];
    const size = this.thickness(n);
    if (old < size) this.sizeOfLevel[level] = size;
    if (n.children.length > 0) for (const c of n.children) this.calcSizeOfLevels(c, level + 1);
  }
  private distance(v: SimNode, w: SimNode): number { return (this.size(v) + this.size(w)) / 2 + this.gapBetweenNodes; }
  private nextLeft(v: SimNode): SimNode | null { return v.children.length === 0 ? v.thread : v.children[0]; }
  private nextRight(v: SimNode): SimNode | null { return v.children.length === 0 ? v.thread : v.children[v.children.length - 1]; }
  private getNumber(node: SimNode, parent: SimNode): number {
    if (node.number === -1) { let n = 1; for (const c of parent.children) c.number = n++; }
    return node.number;
  }
  private anc(n: SimNode): SimNode { return n.ancestor ?? n; }
  private moveSubtree(wMinus: SimNode, wPlus: SimNode, parent: SimNode, shift: number): void {
    const subtrees = this.getNumber(wPlus, parent) - this.getNumber(wMinus, parent);
    wPlus.change -= shift / subtrees;
    wPlus.shift += shift;
    wMinus.change += shift / subtrees;
    wPlus.prelim += shift;
    wPlus.mode += shift;
  }
  private apportion(v: SimNode, defaultAncestor: SimNode, leftSibling: SimNode | null, parent: SimNode): SimNode {
    if (leftSibling === null) return defaultAncestor;
    let vOPlus = v, vIPlus = v, vIMinus = leftSibling, vOMinus = parent.children[0];
    let sIPlus = vIPlus.mode, sOPlus = vOPlus.mode, sIMinus = vIMinus.mode, sOMinus = vOMinus.mode;
    let nrIM = this.nextRight(vIMinus), nlIP = this.nextLeft(vIPlus);
    while (nrIM !== null && nlIP !== null) {
      vIMinus = nrIM; vIPlus = nlIP;
      vOMinus = this.nextLeft(vOMinus)!; vOPlus = this.nextRight(vOPlus)!;
      vOPlus.ancestor = v;
      const shift = (vIMinus.prelim + sIMinus) - (vIPlus.prelim + sIPlus) + this.distance(vIMinus, vIPlus);
      if (shift > 0) {
        this.moveSubtree(this.anc(vIMinus).parent === parent ? this.anc(vIMinus) : defaultAncestor, v, parent, shift);
        sIPlus += shift; sOPlus += shift;
      }
      sIMinus += vIMinus.mode; sIPlus += vIPlus.mode;
      sOMinus += vOMinus.mode; sOPlus += vOPlus.mode;
      nrIM = this.nextRight(vIMinus); nlIP = this.nextLeft(vIPlus);
    }
    if (nrIM !== null && this.nextRight(vOPlus) === null) { vOPlus.thread = nrIM; vOPlus.mode += sIMinus - sOPlus; }
    if (nlIP !== null && this.nextLeft(vOMinus) === null) { vOMinus.thread = nlIP; vOMinus.mode += sIPlus - sOMinus; defaultAncestor = v; }
    return defaultAncestor;
  }
  private executeShifts(v: SimNode): void {
    let shift = 0, change = 0;
    for (let i = v.children.length - 1; i >= 0; i--) {
      const w = v.children[i];
      change += w.change;
      w.prelim += shift; w.mode += shift;
      shift += w.shift + change;
    }
  }
  private firstWalk(v: SimNode, leftSibling: SimNode | null): void {
    if (v.children.length === 0) {
      if (leftSibling !== null) v.prelim = leftSibling.prelim + this.distance(v, leftSibling);
    } else {
      let defaultAncestor = v.children[0];
      let prev: SimNode | null = null;
      for (const w of v.children) {
        this.firstWalk(w, prev);
        defaultAncestor = this.apportion(w, defaultAncestor, prev, v);
        prev = w;
      }
      this.executeShifts(v);
      const midpoint = (v.children[0].prelim + v.children[v.children.length - 1].prelim) / 2;
      if (leftSibling !== null) {
        v.prelim = leftSibling.prelim + this.distance(v, leftSibling);
        v.mode = v.prelim - midpoint;
      } else {
        v.prelim = midpoint;
      }
    }
  }
  private secondWalk(v: SimNode, m: number, level: number, levelStart: number): void {
    const sign = this.sign();
    const yAxis = this.isY();
    const levelSize = this.sizeOfLevel[level];
    let x = v.prelim + m;
    let y = levelStart + levelSize - sign * (this.thickness(v) / 2);
    if (!yAxis) { const t = x; x = y; y = t; }
    v.x = x; v.y = y;
    if (v.children.length > 0) {
      const next = levelStart + (levelSize + this.gapBetweenLevels) * sign;
      for (const w of v.children) this.secondWalk(w, m + v.mode, level + 1, next);
    }
  }
  layout(root: SimNode): void {
    this.firstWalk(root, null);
    this.calcSizeOfLevels(root, 0);
    this.secondWalk(root, -root.prelim, 0, 0);
  }
}

// (calcWidth is a method on SimNode above)

/** ResearchDialog.treeLayout() — halves + two BranchTreeLayout passes + shift. */
function simTreeLayout(root: SimNode): Map<string, { x: number; y: number; side: 'below' | 'above' | 'root' }> {
  const positions = new Map<string, { x: number; y: number; side: 'below' | 'above' | 'root' }>();
  const children = root.children;
  const half = Math.ceil(children.length / 2);
  const leftHalf = children.slice(0, half);
  const rightHalf = children.slice(half);
  root.children = leftHalf;
  new SimLayout('top').layout(root);
  const lastY = root.y;
  if (rightHalf.length > 0) {
    root.children = rightHalf;
    new SimLayout('bottom').layout(root);
    const shift = (ns: SimNode[], amount: number): void => {
      for (const n of ns) { n.y += amount; if (n.children.length > 0) shift(n.children, amount); }
    };
    shift(leftHalf, root.y - lastY);
  }
  root.children = children;
  // root + halves: leftHalf = 'top' layout (grows DOWN in scene coords → below
  // the root), rightHalf = 'bottom' layout (grows UP → above the root)
  const relabel = (n: SimNode, side: 'below' | 'above'): void => {
    positions.set(n.name, { x: Math.round(n.x * 100) / 100, y: Math.round(n.y * 100) / 100, side });
    for (const c of n.children) relabel(c, side);
  };
  positions.set(root.name, { x: Math.round(root.x * 100) / 100, y: Math.round(root.y * 100) / 100, side: 'root' });
  for (const c of leftHalf) relabel(c, 'below');
  for (const c of rightHalf) relabel(c, 'above');
  return positions;
}

// (tree building happens inline in the layout-sim loop below)

// ---------------------------------------------------------------------------
// E. Diff
// ---------------------------------------------------------------------------
const javaSerpulo = parseJavaFile('SerpuloTechTree.java', 'serpulo');
const javaErekir = parseJavaFile('ErekirTechTree.java', 'erekir');
const javaAll = [...javaSerpulo, ...javaErekir];
const portSerpulo = dumpPort(PortSerpulo, 'serpulo');
const portErekir = dumpPort(PortErekir, 'erekir');
const portAll = [...portSerpulo, ...portErekir];

const out: string[] = [];
const p = (s = ''): void => { out.push(s); console.log(s); };

p(`node counts: java serpulo=${javaSerpulo.length} erekir=${javaErekir.length} | port serpulo=${portSerpulo.length} erekir=${portErekir.length}`);

for (const planet of ['serpulo', 'erekir'] as const) {
  const jn = javaAll.filter((n) => n.planet === planet);
  const pn = portAll.filter((n) => n.planet === planet);
  const jByKey = new Map(jn.map((n) => [n.name, n]));
  const pByKey = new Map(pn.map((n) => [n.name, n]));
  const jMulti = new Map<string, number>();
  for (const n of jn) jMulti.set(n.name, (jMulti.get(n.name) ?? 0) + 1);
  const pMulti = new Map<string, number>();
  for (const n of pn) pMulti.set(n.name, (pMulti.get(n.name) ?? 0) + 1);

  p(`\n================ ${planet.toUpperCase()} — node-set diff ================`);
  for (const n of jn) if (!pByKey.has(n.name)) p(`MISSING-IN-PORT | ${n.name} | (java parent=${n.parent}, produce=${n.produce})`);
  for (const n of pn) if (!jByKey.has(n.name)) p(`EXTRA-IN-PORT   | ${n.name} | (port parent=${n.parent}, produce=${n.produce})`);

  p(`\n---- ${planet}: field mismatches ----`);
  for (const j of jn) {
    const t = pByKey.get(j.name);
    if (!t) continue;
    if (j.parent !== t.parent) p(`${j.name} | parent | java=${j.parent} | port=${t.parent}`);
    if (j.produce !== t.produce) p(`${j.name} | produce | java=${j.produce} | port=${t.produce}`);
    if (j.isRoot !== t.isRoot) p(`${j.name} | isRoot | java=${j.isRoot} | port=${t.isRoot}`);
    if ((j.rootName ?? null) !== (t.rootName ?? null)) p(`${j.name} | rootName | java=${j.rootName} | port=${t.rootName}`);
    if ((j.requireUnlock ?? false) !== (t.requireUnlock ?? false)) p(`${j.name} | requireUnlock | java=${j.requireUnlock} | port=${t.requireUnlock}`);
    // objectives (sorted set compare)
    const js = [...j.objectives].sort().join(';');
    const ts = [...t.objectives].sort().join(';');
    if (js !== ts) p(`${j.name} | objectives | java=[${js}] | port=[${ts}]`);
    // requirements
    const jr = j.requirements ? j.requirements.map(([i, a]) => `${i}x${a}`).sort().join(',') : null;
    const tr = t.requirements ? t.requirements.map(([i, a]) => `${i}x${a}`).sort().join(',') : null;
    if (jr !== tr) p(`${j.name} | requirements | java=${jr} | port=${tr}`);
  }

  // sibling ORDER: compare ordered children lists per parent
  p(`\n---- ${planet}: sibling-order / children-list mismatches ----`);
  const childList = (arr: { name: string; parent: string | null; order: number }[]): Map<string, string[]> => {
    const m = new Map<string, string[]>();
    for (const n of arr) {
      const k = n.parent ?? '$ROOT';
      if (!m.has(k)) m.set(k, []);
      m.get(k)![n.order] = n.name;
    }
    return m;
  };
  const jl = childList(jn);
  const pl = childList(pn);
  const allParents = new Set([...jl.keys(), ...pl.keys()]);
  for (const parent of allParents) {
    const a = (jl.get(parent) ?? []).filter(Boolean).join(' > ');
    const b = (pl.get(parent) ?? []).filter(Boolean).join(' > ');
    if (a !== b) {
      p(`children-of ${parent === '$ROOT' ? '(ROOT)' : parent}:`);
      p(`  java: ${a}`);
      p(`  port: ${b}`);
    }
  }
}

// ---- erekir root multipliers check ----
p(`\n---- erekir researchCostMultipliers ----`);
p(`java: every item 0.9; oxide 0.5, surge-alloy 0.7, carbide 0.3, phase-fabric 0.2 (root only, inherited by subtree)`);
p(`port: default 0.9 + ${JSON.stringify(ErekirCostMultipliers)} (from techtree.ts ErekirCostMultipliers + default key)`);

// ---- port content-name registration check ----
p(`\n---- port data names NOT found in registered content (runtime-skip candidates) ----`);
let bad = 0;
for (const n of portAll) {
  if (!REGISTERED.has(n.name)) { p(`UNREGISTERED | ${n.planet} | ${n.name} (parent=${n.parent}) — buildNode skips + re-attaches children`); bad++; }
  for (const o of n.objectives) {
    const [, target] = o.split(':');
    if (o.startsWith('onPlanet:')) continue; // planet names resolved separately
    if (!REGISTERED.has(target)) { p(`UNREGISTERED-OBJ | ${n.planet} | ${n.name} | ${o}`); bad++; }
  }
}
if (bad === 0) p('(none — every port data name resolves)');

// ---- layout simulation on both trees ----
p(`\n================ LAYOUT SIMULATION (Java BranchTreeLayout + treeLayout halves) ================`);
for (const planet of ['serpulo', 'erekir'] as const) {
  const jn = javaAll.filter((n) => n.planet === planet);
  const pn = portAll.filter((n) => n.planet === planet);
  // SimNode tree from flat tables (children pushed in order)
  const mkTree = (nodes: { name: string; parent: string | null }[]): SimNode | null => {
    const map = new Map<string, SimNode>();
    for (const n of nodes) map.set(n.name, newSim(n.name));
    let root: SimNode | null = null;
    for (const n of nodes) {
      const self = map.get(n.name)!;
      if (n.parent === null) { root = self; continue; }
      map.get(n.parent)!.children.push(self);
    }
    return root;
  };
  const jRoot = mkTree(jn);
  const pRoot = mkTree(pn);
  if (!jRoot || !pRoot) { p(`${planet}: tree build failed (missing root)`); continue; }
  const jpos = simTreeLayout(jRoot);
  const ppos = simTreeLayout(pRoot);
  p(`\n---- ${planet}: final x/y diff (center coords, spacing=20, node=60) ----`);
  let n = 0;
  for (const [name, jp] of jpos) {
    const tp = ppos.get(name);
    if (!tp) continue;
    if (Math.abs(jp.x - tp.x) > 0.01 || Math.abs(jp.y - tp.y) > 0.01 || jp.side !== tp.side) {
      p(`${name} | pos | java=(${jp.x},${jp.y},${jp.side}) | port=(${tp.x},${tp.y},${tp.side})`);
      n++;
    }
  }
  if (n === 0) p('(all shared nodes at identical positions)');
  const onlyJ = [...jpos.keys()].filter((k) => !ppos.has(k));
  const onlyP = [...ppos.keys()].filter((k) => !jpos.has(k));
  if (onlyJ.length) p(`sim-only-java: ${onlyJ.join(', ')}`);
  if (onlyP.length) p(`sim-only-port: ${onlyP.join(', ')}`);
}

// ---------------------------------------------------------------------------
// F. Sanity checks (hand-verified against the Java source)
// ---------------------------------------------------------------------------
p(`\n================ SANITY CHECKS ================`);
const serpRoot = javaSerpulo.find((n) => n.isRoot)!;
const jCopper = javaSerpulo.find((n) => n.name === 'copper')!;
const jBridge = javaSerpulo.find((n) => n.name === 'bridge-conveyor')!;
const jSurgeWall = javaSerpulo.find((n) => n.name === 'surge-wall')!;
const jCrawler = javaSerpulo.find((n) => n.name === 'crawler')!;
const jBeamNode = javaErekir.find((n) => n.name === 'beam-node')!;
const jOnset = javaErekir.find((n) => n.name === 'onset')!;
const ok = (cond: boolean, msg: string): void => p(`  ${cond ? 'PASS' : 'FAIL!!'} ${msg}`);
ok(serpRoot.name === 'core-shard' && serpRoot.parent === null && serpRoot.rootName === 'serpulo' && serpRoot.requireUnlock === undefined,
  `serpulo root = core-shard (nodeRoot("serpulo", coreShard), requireUnlock=false)`);
ok(jCopper.parent === 'core-shard' && jCopper.produce === true,
  `nodeProduce(copper) directly under serpulo root`);
ok(jBridge.parent === 'router', `itemBridge (bridge-conveyor) child of router (SerpuloTechTree L42)`);
ok(jSurgeWall.parent === 'thorium-wall' && jSurgeWall.order === 1,
  `surge-wall is 2nd child of thorium-wall (after thorium-wall-large, L286-289)`);
ok(JSON.stringify(jCrawler.requirements) === JSON.stringify([['silicon', 400], ['graphite', 400]]),
  `crawler explicit requirements = silicon 400 + graphite 400 (L374)`);
ok(jBeamNode.parent === 'turbine-condenser' && jBeamNode.order === 0,
  `erekir beam-node (beamNode) is 1st child of turbine-condenser (Erekir L151)`);
ok(jOnset.parent === 'core-bastion' && jOnset.objectives.length === 0,
  `erekir onset directly under root, no explicit objectives (L377)`);
const erekirRoot = javaErekir.find((n) => n.isRoot)!;
ok(erekirRoot.name === 'core-bastion' && erekirRoot.requireUnlock === true,
  `erekir root = core-bastion with requireUnlock=true (nodeRoot L65)`);

// root children order + half split (hand-derived)
p(`\njava serpulo root children (order): ${javaSerpulo.filter((n) => n.parent === 'core-shard').sort((a, b) => a.order - b.order).map((n) => n.name).join(' > ')}`);
p(`java erekir root children (order): ${javaErekir.filter((n) => n.parent === 'core-bastion').sort((a, b) => a.order - b.order).map((n) => n.name).join(' > ')}`);
p(`port serpulo root children (order): ${portSerpulo.filter((n) => n.parent === 'core-shard').sort((a, b) => a.order - b.order).map((n) => n.name).join(' > ')}`);
p(`port erekir root children (order): ${portErekir.filter((n) => n.parent === 'core-bastion').sort((a, b) => a.order - b.order).map((n) => n.name).join(' > ')}`);

// write outputs
writeFileSync('/home/z/my-project/agent-ctx/W11-D3-diff.txt', out.join('\n') + '\n');

// also dump full tables for cross-checking
const table = (rows: { planet: string; name: string; parent: string | null; order: number; produce: boolean; objectives: string[]; requirements?: [string, number][]; depth: number; line?: number }[]): string =>
  rows.map((n) => [n.planet, n.name, n.parent ?? '$ROOT', String(n.order), n.produce ? 'P' : '-', String(n.depth), String(n.line ?? ''), n.objectives.join(';'), n.requirements?.map(([i, a]) => `${i}x${a}`).join(',') ?? ''].join('\t')).join('\n');
writeFileSync('/home/z/my-project/agent-ctx/W11-D3-java-table.txt',
  `planet\tname\tparent\torder\tproduce\tdepth\tjavaLine\tobjectives\treqs\n` + table(javaAll));
writeFileSync('/home/z/my-project/agent-ctx/W11-D3-port-table.txt',
  `planet\tname\tparent\torder\tproduce\tdepth\tline\tobjectives\treqs\n` + table(portAll));
console.log('\nwritten: agent-ctx/W11-D3-diff.txt, W11-D3-java-table.txt, W11-D3-port-table.txt');
