/**
 * W11-R2 layout numerics — re-implements the port's BranchTreeLayout +
 * ResearchDialog.treeLayout (dialogs-techtree.ts L195-392, L1007-1054) with NO
 * imports, runs it on the port's real Erekir tree data (parsed from
 * content/techtree.ts), and prints parent/child coordinates for 4 concrete
 * pairs + the segment-branch decision. Compares Java (y-up) vs port (y-down)
 * screen placement.
 */
import { readFileSync } from 'node:fs';

// --- tree data from techtree.ts (erekir section) ----------------------------
const TS = '/home/z/my-project/src/game/mindustry/content/techtree.ts';
const src = readFileSync(TS, 'utf8');
const start = src.indexOf('const erekirRoot: TechNode = {');
const end = src.indexOf('export const ErekirTechTree', start);
const body = src.slice(start, end);

type N = { name: string; children: N[] };
const scopes: ({ name: string | null; node: N | null })[] = [];
let root: N | null = null;
{
  const evs: { pos: number; kind: 'open' | 'close' | 'content'; name?: string }[] = [];
  for (let j = 0; j < body.length; j++) {
    if (body[j] === '{') evs.push({ pos: j, kind: 'open' });
    else if (body[j] === '}') evs.push({ pos: j, kind: 'close' });
  }
  const cRe = /content:\s*'([^']+)'/g;
  let cm: RegExpExecArray | null;
  while ((cm = cRe.exec(body)) !== null) evs.push({ pos: cm.index, kind: 'content', name: cm[1] });
  evs.sort((a, b) => a.pos - b.pos);
  for (const ev of evs) {
    if (ev.kind === 'content') {
      for (let k = scopes.length - 1; k >= 0; k--) {
        if (scopes[k].name === null) {
          scopes[k].name = ev.name!;
          scopes[k].node = { name: ev.name!, children: [] };
          break;
        }
      }
    } else if (ev.kind === 'open') {
      scopes.push({ name: null, node: null });
    } else {
      const done = scopes.pop()!;
      if (done.node && scopes.length) {
        const parent = scopes[scopes.length - 1];
        if (parent.node) parent.node.children.push(done.node);
        else if (!root) root = done.node;
      } else if (done.node && !root) root = done.node;
    }
  }
}

// --- port layout code (verbatim re-implementation) ---------------------------
const NODE_SIZE = 60, TREE_SPACING = 20;
class LNode {
  children: LNode[] | null;
  width = NODE_SIZE; height = NODE_SIZE;
  x = 0; y = 0; prelim = 0; mode = 0; change = 0; shift = 0;
  cachedWidth = -1; number = -1;
  thread: LNode | null = null; ancestor: LNode | null = null;
  ref: N;
  parent: LNode | null;
  constructor(ref: N, parent: LNode | null) {
    this.ref = ref; this.parent = parent;
    this.children = ref.children.length > 0 ? ref.children.map((t) => new LNode(t, this)) : null;
  }
  isLeaf(): boolean { return this.children === null || this.children.length === 0; }
  calcWidth(): number {
    if (this.children === null) return this.width;
    if (this.cachedWidth > 0) return this.cachedWidth;
    let c = 0;
    for (const n of this.children) c += n.calcWidth();
    this.cachedWidth = Math.max(this.width, c);
    return this.cachedWidth;
  }
}
class BTL {
  sizeOfLevel: number[] = [];
  constructor(public rootLocation: 'top' | 'bottom', public gapBetweenLevels = 10, public gapBetweenNodes = 10) {}
  layout(root: LNode): void {
    this.firstWalk(root, null);
    this.calcSizeOfLevels(root, 0);
    this.secondWalk(root, -root.prelim, 0, 0);
  }
  private isLevelChangeInYAxis(): boolean { return this.rootLocation === 'top' || this.rootLocation === 'bottom'; }
  private getLevelChangeSign(): number { return this.rootLocation === 'bottom' ? -1 : 1; }
  private getNodeThickness(n: LNode): number { return this.isLevelChangeInYAxis() ? n.height : n.calcWidth(); }
  private getNodeSize(n: LNode): number { return this.isLevelChangeInYAxis() ? n.calcWidth() : n.height; }
  private calcSizeOfLevels(n: LNode, level: number): void {
    let oldSize = 0;
    if (this.sizeOfLevel.length <= level) this.sizeOfLevel.push(0);
    else oldSize = this.sizeOfLevel[level];
    const size = this.getNodeThickness(n);
    if (oldSize < size) this.sizeOfLevel[level] = size;
    if (!n.isLeaf()) for (const c of n.children!) this.calcSizeOfLevels(c, level + 1);
  }
  private getDistance(v: LNode, w: LNode): number {
    return (this.getNodeSize(v) + this.getNodeSize(w)) / 2 + this.gapBetweenNodes;
  }
  private nextLeft(v: LNode): LNode | null { return v.isLeaf() ? v.thread : v.children![0]; }
  private nextRight(v: LNode): LNode | null { return v.isLeaf() ? v.thread : v.children![v.children!.length - 1]; }
  private getNumber(node: LNode, parentNode: LNode): number {
    if (node.number === -1) {
      let number = 1;
      for (const c of parentNode.children!) c.number = number++;
    }
    return node.number;
  }
  private getAncestor(n: LNode): LNode { return n.ancestor ?? n; }
  private moveSubtree(wMinus: LNode, wPlus: LNode, parent: LNode, shift: number): void {
    const subtrees = this.getNumber(wPlus, parent) - this.getNumber(wMinus, parent);
    wPlus.change -= shift / subtrees;
    wPlus.shift += shift;
    wMinus.change += shift / subtrees;
    wPlus.prelim += shift;
    wPlus.mode += shift;
  }
  private apportion(v: LNode, defaultAncestor: LNode, leftSibling: LNode | null, parentOfV: LNode): LNode {
    if (leftSibling === null) return defaultAncestor;
    let vOPlus = v, vIPlus = v, vIMinus = leftSibling, vOMinus = parentOfV.children![0];
    let sIPlus = vIPlus.mode, sOPlus = vOPlus.mode, sIMinus = vIMinus.mode, sOMinus = vOMinus.mode;
    let nr = this.nextRight(vIMinus), nl = this.nextLeft(vIPlus);
    while (nr != null && nl != null) {
      vIMinus = nr; vIPlus = nl;
      vOMinus = this.nextLeft(vOMinus)!; vOPlus = this.nextRight(vOPlus)!;
      vOPlus.ancestor = v;
      const shift = (vIMinus.prelim + sIMinus) - (vIPlus.prelim + sIPlus) + this.getDistance(vIMinus, vIPlus);
      if (shift > 0) {
        this.moveSubtree(this.ancestorOf(vIMinus, parentOfV, defaultAncestor), v, parentOfV, shift);
        sIPlus += shift; sOPlus += shift;
      }
      sIMinus += vIMinus.mode; sIPlus += vIPlus.mode;
      sOMinus += vOMinus.mode; sOPlus += vOPlus.mode;
      nr = this.nextRight(vIMinus); nl = this.nextLeft(vIPlus);
    }
    if (nr != null && this.nextRight(vOPlus) === null) {
      vOPlus.thread = nr; vOPlus.mode += sIMinus - sOPlus;
    }
    if (nl != null && this.nextLeft(vOMinus) === null) {
      vOMinus.thread = nl; vOMinus.mode += sIPlus - sOMinus;
      defaultAncestor = v;
    }
    return defaultAncestor;
  }
  private ancestorOf(vIMinus: LNode, parentOfV: LNode, defaultAncestor: LNode): LNode {
    const a = this.getAncestor(vIMinus);
    return a.parent === parentOfV ? a : defaultAncestor;
  }
  private executeShifts(v: LNode): void {
    let shift = 0, change = 0;
    for (let i = v.children!.length - 1; i >= 0; i--) {
      const w = v.children![i];
      change += w.change;
      w.prelim += shift; w.mode += shift;
      shift += w.shift + change;
    }
  }
  private firstWalk(v: LNode, leftSibling: LNode | null): void {
    if (v.isLeaf()) {
      if (leftSibling != null) v.prelim = leftSibling.prelim + this.getDistance(v, leftSibling);
    } else {
      let defaultAncestor = v.children![0];
      let prev: LNode | null = null;
      for (const w of v.children!) {
        this.firstWalk(w, prev);
        defaultAncestor = this.apportion(w, defaultAncestor, prev, v);
        prev = w;
      }
      this.executeShifts(v);
      const mid = (v.children![0].prelim + v.children![v.children!.length - 1].prelim) / 2;
      if (leftSibling != null) {
        v.prelim = leftSibling.prelim + this.getDistance(v, leftSibling);
        v.mode = v.prelim - mid;
      } else v.prelim = mid;
    }
  }
  private secondWalk(v: LNode, m: number, level: number, levelStart: number): void {
    const sign = this.getLevelChangeSign();
    const onY = this.isLevelChangeInYAxis();
    const levelSize = this.sizeOfLevel[level];
    let x = v.prelim + m;
    let y = levelStart + levelSize - sign * (this.getNodeThickness(v) / 2);
    if (!onY) { const t = x; x = y; y = t; }
    v.x = x; v.y = y;
    if (!v.isLeaf()) {
      const next = levelStart + (levelSize + this.gapBetweenLevels) * sign;
      for (const w of v.children!) this.secondWalk(w, m + v.mode, level + 1, next);
    }
  }
}

// treeLayout() port L1007-1054
const pos = new Map<string, { x: number; y: number }>();
function treeLayout(rootRef: N): void {
  const node = new LNode(rootRef, null);
  const children = node.children ?? [];
  const half = Math.ceil(children.length / 2);
  const leftHalf = children.slice(0, half);
  const rightHalf = children.slice(half);
  node.children = leftHalf;
  new BTL('top', TREE_SPACING, TREE_SPACING).layout(node);
  const lastY = node.y;
  if (rightHalf.length > 0) {
    node.children = rightHalf;
    new BTL('bottom', TREE_SPACING, TREE_SPACING).layout(node);
    shift(leftHalf, node.y - lastY);
  }
  node.children = children;
  copyInfo(node);
}
function shift(children: LNode[], amount: number): void {
  for (const n of children) {
    n.y += amount;
    if (n.children !== null && n.children.length > 0) shift(n.children, amount);
  }
}
function copyInfo(n: LNode): void {
  pos.set(n.ref.name, { x: n.x, y: n.y });
  for (const c of n.children ?? []) copyInfo(c);
}

if (!root) throw new Error('parse failed');
treeLayout(root);
console.log('root:', root.name, 'children:', root.children.map((c) => c.name).join(', '));
console.log('nodes laid out:', pos.size);

const dstm = (x1: number, y1: number, x2: number, y2: number) => Math.abs(x1 - x2) + Math.abs(y1 - y2);
const pairs: [string, string][] = [
  ['core-bastion', 'duct'],
  ['core-bastion', 'beryllium'],
  ['duct', 'duct-router'],
  ['turbine-condenser', 'beam-node'],
  ['breach', 'beryllium-wall'],
];
const viewW = 800, viewH = 600, panX = 0, panY = -200;
for (const [p, c] of pairs) {
  const a = pos.get(p)!, b = pos.get(c)!;
  const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
  const manh = dstm(a.x, a.y, b.x, b.y);
  const nearDiag = Math.abs(dy - dx) <= 1;
  const straight = nearDiag && manh <= 180;
  console.log(
    `${p} (${a.x.toFixed(0)},${a.y.toFixed(0)}) -> ${c} (${b.x.toFixed(0)},${b.y.toFixed(0)}): ` +
    `|dx|=${dx.toFixed(0)} |dy|=${dy.toFixed(0)} dstm=${manh.toFixed(0)} ` +
    `equal≈${nearDiag} => ${straight ? 'SINGLE diagonal' : 'DIAGONAL + VERTICAL TAIL'}`);
  // screen placement (view-local, before zoom): Java y-up vs port y-down
  const offX = panX + viewW / 2, offY = panY + viewH / 2;
  console.log(
    `   java screen (y-up):   p=(${(a.x + offX).toFixed(0)}, ${(a.y + offY).toFixed(0)}) ` +
    `c=(${(b.x + offX).toFixed(0)}, ${(b.y + offY).toFixed(0)})  ` +
    `${b.y > a.y ? 'child ABOVE parent' : 'child BELOW parent'}`);
  const syJ = (y: number) => viewH - (y + offY); // flip to pixel-from-top for Java
  console.log(
    `   port screen (y-down): p=(${(a.x + offX).toFixed(0)}, ${(a.y + offY).toFixed(0)}) ` +
    `c=(${(b.x + offX).toFixed(0)}, ${(b.y + offY).toFixed(0)})  ` +
    `${b.y > a.y ? 'child BELOW parent' : 'child ABOVE parent'}`);
  console.log(
    `   java pixel-from-top:  p=(${(a.x + offX).toFixed(0)}, ${syJ(a.y).toFixed(0)}) ` +
    `c=(${(b.x + offX).toFixed(0)}, ${syJ(b.y).toFixed(0)})`);
}

// level-1 overview: where does each root child land?
console.log('\nroot children positions (graph coords):');
for (const c of root.children) {
  const p = pos.get(c.name)!;
  console.log(`  ${c.name}: (${p.x.toFixed(0)}, ${p.y.toFixed(0)}) ${p.y > 0 ? '(below root in port y-down / above in java y-up)' : ''}`);
}
const rootPos = pos.get('core-bastion')!;
console.log(`  core-bastion (root): (${rootPos.x.toFixed(0)}, ${rootPos.y.toFixed(0)})`);
