// Verify objectives of the 8 moved nodes survived the restructuring intact.
import { SerpuloTechTree, ErekirTechTree } from '/home/z/my-project/src/game/mindustry/content/techtree.ts';
const MOVED = ['coastline','beam-tower','regen-projector','reinforced-conduit','cliff-crusher','slag-incinerator','disperse','peaks'];
function find(nodes, name) {
  for (const n of nodes) {
    if (n.content === name) return n;
    const hit = find(n.children ?? [], name);
    if (hit) return hit;
  }
  return null;
}
const java = JSON.parse(await Bun.file('/home/z/tmp-audit/java_tree.json').text());
for (const name of MOVED) {
  const t = find([...SerpuloTechTree, ...ErekirTechTree], name);
  const j = java.find((n) => n.content === name || (name === 'peaks' && n.content === 'peaks'));
  const tObj = (t?.objectives ?? []).map((o) => `${o.type}:${o.content}`).join(',');
  const jObj = (j?.objectives ?? []).map((o) => `${o.type}:${o.content}`).join(',');
  console.log(`${name.padEnd(20)} obj match=${tObj === jObj}  ts=[${tObj}]  java=[${jObj}]`);
}
