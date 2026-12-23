/**
 * W11-A8 — layout hand-trace (agent-ctx script, NOT src/).
 *
 * Runs the port's BranchTreeLayout + treeLayout (verbatim copy of
 * dialogs-techtree.ts L146-1054, PRE-fix) over the extracted Java tree
 * (== port data, verified 1:1 by W11-A8-extract-techtree.ts) and prints:
 *  - the 3 hand-trace cases (vertical chain / wide fan / deep branch),
 *  - graph coords + Java screen mapping (y-up, panY=-200) vs port screen
 *    mapping (y-down): current (unflipped) vs fixed (y negated, panY=+200).
 *
 * Usage: bun agent-ctx/W11-A8-trace-layout.ts
 */
import { readFileSync } from 'node:fs';

interface XNode { content: string; children: XNode[] }
const data = JSON.parse(readFileSync('/home/z/my-project/agent-ctx/tmp/w11a8-java-tree.json', 'utf8')) as {
  serpulo: XNode; erekir: XNode;
};

const NODE_SIZE = 60;
const TREE_SPACING = 20;

// ---- verbatim copy of the port LayoutNode (dialogs-techtree.ts L151-190) ----
class LayoutNode {
  node: TreeNode;
  parent: LayoutNode | null;
  children: LayoutNode[] | null;
  width = NODE_SIZE;
  height = NODE_SIZE;
  x = 0; y = 0; prelim = 0; mode = 0; change = 0; shift = 0; cachedWidth = -1; number = -1;
  thread: LayoutNode | null = null;
  ancestor: LayoutNode | null = null;
  constructor(node: TreeNode, parent: LayoutNode | null) {
    this.node = node;
    this.parent = parent;
    this.children = node.children.length > 0 ? node.children.map((t) => new LayoutNode(t, this)) : null;
  }
  isLeaf(): boolean { return this.children === null || this.children.length === 0; }
  calcWidth(): number {
    if (this.children === null) return this.width;
    if (this.cachedWidth > 0) return this.cachedWidth;
    let cWidth = 0;
    for (const n of this.children) cWidth += n.calcWidth();
    this.cachedWidth = Math.max(this.width, cWidth);
    return this.cachedWidth;
  }
}

interface TreeNode { content: string; children: TreeNode[]; x: number; y: number; width: number; height: number }

// ---- verbatim copy of the port BranchTreeLayout (dialogs-techtree.ts L195-392) ----
class BranchTreeLayout {
  private sizeOfLevel: number[] = [];
  constructor(public rootLocation: 'top' | 'bottom', public gapBetweenLevels = 10, public gapBetweenNodes = 10) {}
  layout(root: LayoutNode): void {
    this.firstWalk(root, null);
    this.calcSizeOfLevels(root, 0);
    this.secondWalk(root, -root.prelim, 0, 0);
  }
  private isLevelChangeInYAxis(): boolean { return this.rootLocation === 'top' || this.rootLocation === 'bottom'; }
  private getLevelChangeSign(): number { return this.rootLocation === 'bottom' ? -1 : 1; }
  private getNodeThickness(node: LayoutNode): number { return this.isLevelChangeInYAxis() ? node.height : node.calcWidth(); }
  private getNodeSize(node: LayoutNode): number { return this.isLevelChangeInYAxis() ? node.calcWidth() : node.height; }
  private calcSizeOfLevels(node: LayoutNode, level: number): void {
    let oldSize = 0;
    if (this.sizeOfLevel.length <= level) this.sizeOfLevel.push(0);
    else oldSize = this.sizeOfLevel[level];
    const size = this.getNodeThickness(node);
    if (oldSize < size) this.sizeOfLevel[level] = size;
    if (!node.isLeaf()) for (const child of node.children!) this.calcSizeOfLevels(child, level + 1);
  }
  private getDistance(v: LayoutNode, w: LayoutNode): number {
    return (this.getNodeSize(v) + this.getNodeSize(w)) / 2 + this.gapBetweenNodes;
  }
  private nextLeft(v: LayoutNode): LayoutNode | null { return v.isLeaf() ? v.thread : v.children![0]; }
  private nextRight(v: LayoutNode): LayoutNode | null { return v.isLeaf() ? v.thread : v.children![v.children!.length - 1]; }
  private getNumber(node: LayoutNode, parentNode: LayoutNode): number {
    if (node.number === -1) { let number = 1; for (const child of parentNode.children!) child.number = number++; }
    return node.number;
  }
  private getAncestor(node: LayoutNode): LayoutNode { return node.ancestor ?? node; }
  private moveSubtree(wMinus: LayoutNode, wPlus: LayoutNode, parent: LayoutNode, shift: number): void {
    const subtrees = this.getNumber(wPlus, parent) - this.getNumber(wMinus, parent);
    wPlus.change -= shift / subtrees;
    wPlus.shift += shift;
    wMinus.change += shift / subtrees;
    wPlus.prelim += shift;
    wPlus.mode += shift;
  }
  private apportion(v: LayoutNode, defaultAncestor: LayoutNode, leftSibling: LayoutNode | null, parentOfV: LayoutNode): LayoutNode {
    if (leftSibling === null) return defaultAncestor;
    let vOPlus: LayoutNode = v; let vIPlus: LayoutNode = v;
    let vIMinus: LayoutNode = leftSibling; let vOMinus: LayoutNode = parentOfV.children![0];
    let sIPlus = vIPlus.mode; let sOPlus = vOPlus.mode; let sIMinus = vIMinus.mode; let sOMinus = vOMinus.mode;
    let nextRightVIMinus = this.nextRight(vIMinus);
    let nextLeftVIPlus = this.nextLeft(vIPlus);
    while (nextRightVIMinus != null && nextLeftVIPlus != null) {
      vIMinus = nextRightVIMinus; vIPlus = nextLeftVIPlus;
      vOMinus = this.nextLeft(vOMinus)!; vOPlus = this.nextRight(vOPlus)!;
      vOPlus.ancestor = v;
      const shift = (vIMinus.prelim + sIMinus) - (vIPlus.prelim + sIPlus) + this.getDistance(vIMinus, vIPlus);
      if (shift > 0) {
        this.moveSubtree(this.ancestorOf(vIMinus, parentOfV, defaultAncestor), v, parentOfV, shift);
        sIPlus += shift; sOPlus += shift;
      }
      sIMinus += vIMinus.mode; sIPlus += vIPlus.mode; sOMinus += vOMinus.mode; sOPlus += vOPlus.mode;
      nextRightVIMinus = this.nextRight(vIMinus);
      nextLeftVIPlus = this.nextLeft(vIPlus);
    }
    if (nextRightVIMinus != null && this.nextRight(vOPlus) === null) { vOPlus.thread = nextRightVIMinus; vOPlus.mode += sIMinus - sOPlus; }
    if (nextLeftVIPlus != null && this.nextLeft(vOMinus) === null) { vOMinus.thread = nextLeftVIPlus; vOMinus.mode += sIPlus - sOMinus; defaultAncestor = v; }
    return defaultAncestor;
  }
  private ancestorOf(vIMinus: LayoutNode, parentOfV: LayoutNode, defaultAncestor: LayoutNode): LayoutNode {
    const ancestor = this.getAncestor(vIMinus);
    return ancestor.parent === parentOfV ? ancestor : defaultAncestor;
  }
  private executeShifts(v: LayoutNode): void {
    let shift = 0; let change = 0;
    for (let i = v.children!.length - 1; i >= 0; i--) {
      const w = v.children![i];
      change += w.change; w.prelim += shift; w.mode += shift; shift += w.shift + change;
    }
  }
  private firstWalk(v: LayoutNode, leftSibling: LayoutNode | null): void {
    if (v.isLeaf()) {
      if (leftSibling != null) v.prelim = leftSibling.prelim + this.getDistance(v, leftSibling);
    } else {
      let defaultAncestor = v.children![0];
      let previousChild: LayoutNode | null = null;
      for (const w of v.children!) {
        this.firstWalk(w, previousChild);
        defaultAncestor = this.apportion(w, defaultAncestor, previousChild, v);
        previousChild = w;
      }
      this.executeShifts(v);
      const midpoint = (v.children![0].prelim + v.children![v.children!.length - 1].prelim) / 2;
      if (leftSibling != null) { v.prelim = leftSibling.prelim + this.getDistance(v, leftSibling); v.mode = v.prelim - midpoint; }
      else v.prelim = midpoint;
    }
  }
  private secondWalk(v: LayoutNode, m: number, level: number, levelStart: number): void {
    const levelChangeSign = this.getLevelChangeSign();
    let x = v.prelim + m;
    let y = levelStart + levelSize(this, level) - levelChangeSign * (this.getNodeThickness(v) / 2);
    function levelSize(self: BranchTreeLayout, lvl: number): number { return self.sizeOfLevel[lvl]; }
    if (!this.isLevelChangeInYAxis()) [x, y] = [y, x];
    v.x = x; v.y = y;
    if (!v.isLeaf()) {
      const nextLevelStart = levelStart + (levelSize(this, level) + this.gapBetweenLevels) * levelChangeSign;
      for (const w of v.children!) this.secondWalk(w, m + v.mode, level + 1, nextLevelStart);
    }
  }
}

// ---- treeLayout flow (verbatim structure of dialogs-techtree.ts L1006-1054) ----
function makeTreeNode(x: XNode): TreeNode {
  return { content: x.content, children: x.children.map(makeTreeNode), x: 0, y: 0, width: NODE_SIZE, height: NODE_SIZE };
}
function treeLayout(root: TreeNode): void {
  const node = new LayoutNode(root, null);
  const children = node.children ?? [];
  const half = Math.ceil(children.length / 2);
  const leftHalf = children.slice(0, half);
  const rightHalf = children.slice(half);
  node.children = leftHalf;
  new BranchTreeLayout('top', TREE_SPACING, TREE_SPACING).layout(node);
  const lastY = node.y;
  if (rightHalf.length > 0) {
    node.children = rightHalf;
    new BranchTreeLayout('bottom', TREE_SPACING, TREE_SPACING).layout(node);
    shiftLayout(leftHalf, node.y - lastY);
  }
  node.children = children;
  copyInfo(node);
}
function shiftLayout(children: LayoutNode[], amount: number): void {
  for (const node of children) {
    node.y += amount;
    if (node.children !== null && node.children.length > 0) shiftLayout(node.children, amount);
  }
}
function copyInfo(node: LayoutNode): void {
  node.node.x = node.x;
  node.node.y = node.y; // CURRENT port behavior (no y flip)
  for (const child of node.children ?? []) copyInfo(child);
}

// ---- run + report ----
function flatten(n: TreeNode, out: Map<string, TreeNode> = new Map()): Map<string, TreeNode> {
  out.set(n.content, n);
  for (const c of n.children) flatten(c, out);
  return out;
}
function show(label: string, n: TreeNode, treeName: string): void {
  console.log(`${label}: ${treeName}/${n.content} graph=(${n.x}, ${n.y})`);
}

// Erekir
const ereRoot = makeTreeNode(data.erekir[0]);
treeLayout(ereRoot);
const ere = flatten(ereRoot);
console.log('=== EREKIR (root core-bastion; halves: top=[duct, plasma-bore, turbine-condenser, breach] bottom=[core-citadel, tank-fabricator, onset, beryllium]) ===');
show('root', ereRoot, 'erekir');
console.log('--- Case 1: vertical chain core-bastion -> core-citadel -> core-acropolis');
show('L1', ere.get('core-citadel')!, 'erekir');
show('L2', ere.get('core-acropolis')!, 'erekir');
console.log('--- Case 2: wide fan (8 root children, 4+4 halves)');
for (const name of ['duct', 'plasma-bore', 'turbine-condenser', 'breach', 'core-citadel', 'tank-fabricator', 'onset', 'beryllium']) {
  show('fan', ere.get(name)!, 'erekir');
}

// Serpulo
const serRoot = makeTreeNode(data.serpulo[0]);
treeLayout(serRoot);
const ser = flatten(serRoot);
console.log('=== SERPULO (root core-shard) ===');
console.log('--- Case 3: deep branch conveyor -> junction -> router (+ router fan)');
for (const name of ['conveyor', 'junction', 'router', 'advanced-launch-pad', 'distributor', 'sorter', 'container', 'bridge-conveyor']) {
  show('chain', ser.get(name)!, 'serpulo');
}

// Screen mapping comparison (view h=800, panY java=-200 / port-fixed=+200)
const H = 800;
console.log('\n=== SCREEN MAPPING (view height 800; Java panY=-200 y-up; port-fixed panY=+200 y-down) ===');
const cases: [string, TreeNode][] = [
  ['erekir root', ereRoot], ['core-citadel', ere.get('core-citaldi') ?? ere.get('core-citadel')!],
  ['serpulo conveyor', ser.get('conveyor')!], ['serpulo router', ser.get('router')!],
];
for (const [label, n] of cases) {
  const javaY = n.y - 200 + H / 2;      // Java y-up screen coord
  const portCur = n.y - 200 + H / 2;    // current port y-down (MIRRORED picture)
  const portFix = -n.y + 200 + H / 2;   // fixed port y-down (flip + panY=+200)
  console.log(`${label}: javaScreenY(y-up)=${javaY}  portCurrent(y-down)=${portCur}  portFixed(y-down)=${portFix}  (mirror check: H-javaY=${H - javaY} == portFixed? ${H - javaY === portFix})`);
}
