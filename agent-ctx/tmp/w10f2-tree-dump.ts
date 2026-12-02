// W10-F2: dump the TS tech tree (content/techtree.ts) as flat {tree, content,
// parent, produce} pairs and diff parents against R2's java_tree.json dump.
import { SerpuloTechTree, ErekirTechTree } from '/home/z/my-project/src/game/mindustry/content/techtree.ts';

function dump(nodes, tree, parent, out) {
  for (const n of nodes) {
    out.push({ tree, content: n.content, parent, produce: n.produce === true });
    dump(n.children ?? [], tree, n.content, out);
  }
}
const out = [];
dump(SerpuloTechTree, 'serpulo', null, out);
dump(ErekirTechTree, 'erekir', null, out);

const java = JSON.parse(await Bun.file('/home/z/tmp-audit/java_tree.json').text());
const tsMap = new Map(out.map((n) => [`${n.tree}/${n.content}`, n]));
const javaSet = new Set(java.map((n) => `${n.tree}/${n.content}`));

let parentMismatch = 0, missing = 0, extra = 0, produceMismatch = 0;
for (const j of java) {
  const key = `${j.tree}/${j.content}`;
  const t = tsMap.get(key);
  if (!t) { missing++; console.log('MISSING', key); continue; }
  if ((j.parent ?? null) !== (t.parent ?? null)) {
    parentMismatch++;
    console.log(`PARENT ${key}: java=${j.parent} ts=${t.parent}`);
  }
  if (j.produce !== t.produce) { produceMismatch++; console.log('PRODUCE', key, j.produce, t.produce); }
}
for (const t of out) {
  if (!javaSet.has(`${t.tree}/${t.content}`)) { extra++; console.log('EXTRA', t.tree, t.content); }
}
console.log(`TS nodes: ${out.length}, Java nodes: ${java.length}`);
console.log(`parent mismatches: ${parentMismatch}, missing: ${missing}, extra: ${extra}, produce mismatches: ${produceMismatch}`);
