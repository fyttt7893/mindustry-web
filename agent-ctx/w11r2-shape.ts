/**
 * W11-R2: extract tech-tree SHAPE from (a) Java ErekirTechTree/SerpuloTechTree
 * and (b) the port content/techtree.ts, then diff parent/child relations.
 * Imports nothing but node:fs. Usage: bun w11r2-shape.ts
 */
import { readFileSync } from 'node:fs';

const REF = '/home/z/mindustry-ref/mindustry/core/src/mindustry/content';
const TS = '/home/z/my-project/src/game/mindustry/content/techtree.ts';

const exceptions: Record<string, string> = {
  itemBridge: 'bridge-conveyor', switchBlock: 'switch',
  largeSolarPanel: 'solar-panel-large',
};
const kebab = (s: string): string => {
  if (typeof s !== 'string' || s.length === 0) {
    console.error('kebab got non-string:', String(s));
    return '?';
  }
  const ex = (exceptions as Record<string, unknown>)[s];
  if (typeof ex !== 'string' && ex !== undefined) {
    console.error('odd exception for', JSON.stringify(s), typeof ex);
    return s.toLowerCase();
  }
  return (exceptions[s] ?? s).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
};

// --- Java: linear token stream (nodeCall / '{' / '}' / ';') ------------------
type JNode = { name: string; children: JNode[] };
function parseJava(src: string): { root: JNode; edges: Map<string, string[]> } {
  const s = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const first = s.search(/\bnodeRoot\s*\(/);
  const body = s.slice(first);
  type Ev = { t: 'call'; name: string; pos: number } | { t: 'brace' | 'semi'; open?: boolean; pos: number };
  const evs: Ev[] = [];
  const callRe = /\b(nodeRoot|nodeProduce|node)\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = callRe.exec(body)) !== null) {
    const after = body.slice(m.index + m[0].length);
    const idm = after.match(/^\s*(?:"[^"]*"|'[^']*')\s*,\s*([A-Za-z_][A-Za-z0-9_.]*)/)
      ?? after.match(/^\s*([A-Za-z_][A-Za-z0-9_.]*)\s*[,)]/);
    if (idm && idm[1]) {
      const bare = idm[1].includes('.') ? idm[1].slice(idm[1].lastIndexOf('.') + 1) : idm[1];
      evs.push({ t: 'call', name: kebab(bare), pos: m.index });
    }
  }
  for (let j = 0; j < body.length; j++) {
    if (body[j] === '{') evs.push({ t: 'brace', open: true, pos: j });
    else if (body[j] === '}') evs.push({ t: 'brace', open: false, pos: j });
    else if (body[j] === ';') evs.push({ t: 'semi', pos: j });
  }
  evs.sort((a, b) => a.pos - b.pos);
  const stack: JNode[] = [];
  let root: JNode | null = null;
  let pending: JNode | null = null; // call awaiting '{' (body) or ';' (leaf)
  for (const ev of evs) {
    if (ev.t === 'call') {
      const node: JNode = { name: ev.name, children: [] };
      if (stack.length) stack[stack.length - 1].children.push(node);
      else if (root === null) root = node;
      pending = node;
    } else if (ev.t === 'semi') {
      pending = null; // leaf call terminated
    } else {
      if (ev.open) {
        if (pending) { stack.push(pending); pending = null; }
        // stray '{' not from a node call (shouldn't happen after nodeRoot slice)
      } else {
        stack.pop();
      }
    }
  }
  const edges = new Map<string, string[]>();
  const walk = (n: JNode): void => {
    edges.set(n.name, n.children.map((c) => c.name));
    for (const c of n.children) walk(c);
  };
  if (root) walk(root);
  return { root: root!, edges };
}

// --- TS: brace-scope object parser ------------------------------------------
function parseTS(src: string, startMarker: string, endMarker: string): Map<string, string[]> {
  const start = src.indexOf(startMarker);
  const end = src.indexOf(endMarker, start);
  const body = src.slice(start, end);
  const edges = new Map<string, string[]>();
  const scopes: ({ name: string | null })[] = [];
  let i = 0;
  const contentRe = /content:\s*'([^']+)'/g;
  let cm: RegExpExecArray | null;
  // pre-scan char stream for braces, and mark content positions
  const braceEvents: { pos: number; open: boolean }[] = [];
  for (let j = 0; j < body.length; j++) {
    if (body[j] === '{') braceEvents.push({ pos: j, open: true });
    else if (body[j] === '}') braceEvents.push({ pos: j, open: false });
  }
  const contentEvents: { pos: number; name: string }[] = [];
  while ((cm = contentRe.exec(body)) !== null) {
    contentEvents.push({ pos: cm.index, name: cm[1] });
  }
  // merge events by position
  const events = [
    ...braceEvents.map((e) => ({ ...e, kind: 'brace' as const })),
    ...contentEvents.map((e) => ({ ...e, kind: 'content' as const, open: false })),
  ].sort((a, b) => a.pos - b.pos);
  for (const ev of events) {
    if (ev.kind === 'brace') {
      if (ev.open) scopes.push({ name: null });
      else {
        const done = scopes.pop();
        if (done && done.name && scopes.length) {
          const parent = scopes[scopes.length - 1];
          if (parent.name) {
            if (!edges.has(parent.name)) edges.set(parent.name, []);
            edges.get(parent.name)!.push(done.name);
          }
        }
      }
    } else {
      // content: assign to innermost scope without a name
      for (let k = scopes.length - 1; k >= 0; k--) {
        if (scopes[k].name === null) { scopes[k].name = ev.name; break; }
      }
    }
  }
  return edges;
}

// --- run -------------------------------------------------------------------
const erekirJava = parseJava(readFileSync(`${REF}/ErekirTechTree.java`, 'utf8'));
const serpuloJava = parseJava(readFileSync(`${REF}/SerpuloTechTree.java`, 'utf8'));

const tsSrc = readFileSync(TS, 'utf8');
const erekirTS = parseTS(tsSrc, 'const erekirRoot: TechNode = {', 'export const ErekirTechTree');
const serpuloTS = parseTS(tsSrc, 'const serpuloRoot: TechNode = {', 'export const SerpuloTechTree');

console.log('erekir java root children:', erekirJava.root.children.map((c) => c.name).join(', '));
console.log('erekir java edge count:', [...erekirJava.edges.values()].reduce((a, b) => a + b.length, 0));
console.log('erekir ts edge count:', [...erekirTS.values()].reduce((a, b) => a + b.length, 0));
console.log('serpulo java root children:', serpuloJava.root.children.map((c) => c.name).join(', '));
console.log('serpulo java edge count:', [...serpuloJava.edges.values()].reduce((a, b) => a + b.length, 0));
console.log('serpulo ts edge count:', [...serpuloTS.values()].reduce((a, b) => a + b.length, 0));

function diff(javaMap: Map<string, string[]>, tsMap: Map<string, string[]>, label: string): void {
  const all = new Set<string>([...javaMap.keys(), ...tsMap.keys()]);
  const problems: string[] = [];
  for (const parent of all) {
    const jc = javaMap.get(parent) ?? [];
    const tc = tsMap.get(parent) ?? [];
    if (jc.join('|') === tc.join('|')) continue;
    const missing = jc.filter((c) => !tc.includes(c));
    const extra = tc.filter((c) => !jc.includes(c));
    const orderOk = missing.length === 0 && extra.length === 0;
    problems.push(
      `${parent}: java=[${jc.join(', ')}] ts=[${tc.join(', ')}]` +
      (orderOk ? ' (ORDER differs)' : ` missing=[${missing}] extra=[${extra}]`),
    );
  }
  console.log(`\n=== ${label}: ${problems.length} discrepancies ===`);
  for (const p of problems) console.log('  ' + p);
}

diff(erekirJava.edges, erekirTS, 'EREKIR');
diff(serpuloJava.edges, serpuloTS, 'SERPULO');
