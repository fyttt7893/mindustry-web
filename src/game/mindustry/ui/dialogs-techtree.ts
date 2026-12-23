/**
 * dialogs-techtree.ts — ResearchDialog port (v159.7).
 *
 * Java reference (the task brief's "TechTreeDialog"; in v159.7 the file is):
 *   mindustry/ui/dialogs/ResearchDialog.java — FULL 1:1 port:
 *     - fullscreen BaseDialog (titleTable removed, margin(0).marginBottom(8))
 *     - titleTable = planet/tree selector button (root icon + [accent] name)
 *       opening the "@techtree.select" BaseDialog (flatTogglet root rows)
 *     - cont.stack(titleTable, View, ItemsDisplay).grow()
 *     - View (arc Group): pan/zoom node graph, Styles.nodei ImageButtons
 *       (60px, 32px fit icon) tinted by research state, hover info table,
 *       connection lines (Scl.scl(4) stroke, Pal.accent / Pal.gray, locked
 *       lines drawn under unlocked ones — ResearchDialog.java L786-812)
 *     - treeLayout(): BranchTreeLayout (mindustry/ui/layout/BranchTreeLayout,
 *       the abego treelayout algorithm) with the root's children split into
 *       halves — top layout for the left half, bottom layout for the right
 *       half (ResearchDialog.java L332-372)
 *     - ItemsDisplay (mindustry/ui/ItemsDisplay.java): collapsible
 *       "@globalitems" panel listing the current item pool
 *     - research flow: click a locked node → canSpend && locked → spend
 *       (game/research.ts spendNode against the campaign item pool)
 *     - unlock feedback toasts (Java Control.java L161-175 UnlockEvent
 *       listener UI half + HudFragment.showUnlock/showToast): "New content
 *       unlocked!" / "New research available!" slide-in toasts, wired into
 *       game/research.ts via setUnlockFeedback (see bottom of this file)
 *
 * Port-specific notes:
 * - Y AXIS: the port scene is y-DOWN, Java arc is y-UP. BranchTreeLayout
 *   computes graph coords where rootLocation=top branches have LARGER y
 *   (up on a y-up screen). Rendering those coords un-negated in a y-down
 *   scene mirrors the whole tree vertically (first-half children below the
 *   root instead of above) — NOT the Java picture. copyInfo() therefore
 *   negates y at the layout→view boundary (single flip point; buttons, lines,
 *   bounds and clamp all read TechTreeNode.x/y so stay consistent), and the
 *   initial pan flips with it: Java panY=-200 (y-up) → port panY=+200, which
 *   reproduces Java's exact framing (root 110px below the view center, panY
 *   -200 in Java = panY +200 here; screenY_port = -graphY + panY + h/2 ≡
 *   H - screenY_java through the view center). bounds.y gets
 *   -nodeSize*1.5: Java adds +90 to the y-up rect BOTTOM (reserves pan room
 *   under the bottom button row); the flipped rect's y is the TOP edge, so
 *   the same visual reservation is -= 90. Line shapes are mirror-invariant
 *   (|dy|, dstm, vertical tail at child.x), so W10-A2's painter is
 *   unaffected.
 * - Pan is a dialog-level CAPTURE gesture listener (W12-R5 D11, Java
 *   ResearchDialog.java L174-198): drags starting anywhere inside the dialog
 *   (node buttons, title, items panel, database button) pan the view, after
 *   leaving the 20px tap square (arc GestureDetector halfTapSquareSize);
 *   deltas are dialog-local == stage coords, divided by the view scale
 *   (`panX += deltaX / view.scaleX`, Java L193-194).
 * - ElementGestureListener pinch-zoom omitted (2-pointer, mobile-only);
 *   wheel zoom 1:1 (`scale - amountY/10*scale`, clamp 0.25..1, origin center).
 * - ItemsDisplay uses a local Collapser port (arc Collapser.java, 0.3s
 *   animation) wrapping the rows in a pane with horizontal scrolling disabled
 *   (Java ItemsDisplay.java L40-66; W12-R5 D10).
 * - The mobile-only "@research" button (Java L758-768) IS ported behind
 *   Vars.mobile (W14-M2b): mobile tap = select + info table + research button
 *   (Java L466-484 tap-select with the auto-pan-to-fit action), desktop click
 *   = direct spend (Java L484-487).
 * - checkMargin() (Java L202-210) is portrait-only (Core.graphics.isPortrait()
 *   is always false on desktop → marginTop(0), a no-op) — not ported. The
 *   `research`-keybind dialog close (Java L145-149) IS ported (KeyCode.j =
 *   the port keybind table's default for "research").
 */
import { Core } from '@/game/core';
import { Group, InputListener, InputEvent, Align } from '@/game/arc/scene/element';
import type { Element as SceneElement } from '@/game/arc/scene/element';
import { Table, WidgetGroup } from '@/game/arc/scene/table';
import type { Cell } from '@/game/arc/scene/table';
import { BaseDialog } from '@/game/arc/scene/dialog';
import type { Dialog } from '@/game/arc/scene/dialog';
import type { Scene } from '@/game/arc/scene/scene';
import { Label, Image, ImageButton, TextButton, TextButtonStyle } from '@/game/arc/scene/widgets';
import type { ImageButtonStyle } from '@/game/arc/scene/widgets';
import type { Drawable } from '@/game/arc/scene/drawable';
import { Color } from '@/game/arc/graphics/color';
import { Draw, Lines } from '@/game/arc/graphics/batch';
import type { SpriteBatch } from '@/game/arc/graphics/batch';
import { Mathf, Rect, Scl } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { getSound } from '@/game/arc/audio/audio';
import { KeyCode } from '@/game/arc/input/input';
import { content, ContentType } from '@/game/mindustry/core/content';
import type { UnlockableContent } from '@/game/mindustry/core/content';
import { formatAmount } from '@/game/mindustry/ui/format'; // W12-R9 C2: canonical UI.formatAmount
import type { Item } from '@/game/mindustry/type/types';
import { state, State } from '@/game/mindustry/core/state';
import { Events, ResetEvent, ResizeEvent } from '@/game/mindustry/core/events';
import { Vars } from '@/game/mindustry/core/vars';
import { bundle } from '@/game/mindustry/core/bundles';
import {
  TechTree, TechNode, selectableNode, lockedNode, canSpend, spendNode,
  campaignItemPool, contentUnlocked, researchProgress, parseSectorKey,
  setUnlockFeedback,
} from '@/game/mindustry/game/research';
import type { ItemPool } from '@/game/mindustry/game/research';
import { contentIcon, showContentInfo, showDatabase } from './dialogs-info';
import { Styles, Pal, atlasDrawable, defFont } from './styles';
import { Icon } from './icons';

// ---------------------------------------------------------------------------
// localized text + number helpers (local copies — this module must not import
// ui.ts / dialogs.ts; dialogs-campaign.ts imports this file, see its header)
// ---------------------------------------------------------------------------

/**
 * W12-R5 D13: contentIcon() allocates a new TextureRegionDrawable per call,
 * and the per-frame node-button update called it for every visible node
 * (~375/frame ≈ 45k allocs/s) plus 3 Color.cpy() each. Java keeps ONE
 * drawable per content (UnlockableContent.uiIcon is a field, and
 * ResearchDialog L511 mutates it in place via setRegion) and passes the
 * SHARED color constants to getColor().setColor (arc copies the values).
 * This per-content cache is the port equivalent; setColor(value) copies via
 * setc, so sharing the constants is alias-free.
 */
const ICON_DRAWABLES = new Map<UnlockableContent, Drawable | null>();
function cachedContentIcon(c: UnlockableContent): Drawable | null {
  let d = ICON_DRAWABLES.get(c);
  if (d === undefined) {
    d = contentIcon(c);
    ICON_DRAWABLES.set(c, d);
  }
  return d;
}

/** Java Core.bundle.get("@key"). */
function bundleGet(key: string, def?: string): string {
  const b = Core.bundle;
  if (b == null) return def ?? key;
  return b.has(key) ? b.get(key) : (def ?? key);
}

// (UI.formatAmount lives in ui/format.ts since W12-R9 C2 — this local copy
//  had the ≥1000 tier but stripped the trailing ".0" (Java Strings.fixed keeps
//  it: 1000 → "1.0k") and used uppercase B/M/K fallbacks; it now imports the
//  canonical shared port, Java UI.java L793-809.)

// Java: ResearchDialog.nodeSize = Scl.scl(60f) (ResearchDialog.java L39) — an
// INSTANCE field evaluated at dialog construction. Every use in this port is
// runtime (instance-field initializers + calls after UI init), so a lazy read
// keeps the mobile UI scale (ui/mobileui.ts applyMobileScl, arc Scl.java
// mobile branch) exact while desktop stays 60 (Scl = 1).
function nodeSize(): number { return Scl.sclx(60); }
// Java treeLayout(): float spacing = 20f (local var — NOT Scl-scaled)
const TREE_SPACING = 20;
// Java: Lines.stroke(Scl.scl(4f), ...) — Scl-scaled per draw call in
// drawChildren (ResearchDialog.java L799)
const LINE_STROKE = 4;
// Java: clamp(scaleX - amountY/10*scaleX, 0.25f, 1f)
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 1;
// Java Fonts.iconMed
const ICON_MED = 32; // Java Vars.java L139: iconMed = 8*4f = 32 (W12-R5 D3)

/**
 * arc Mathf.dstm — Manhattan distance |x1-x2| + |y1-y2| (arc/math/Mathf.java
 * L663-665). The port's arc/util/math.ts Mathf has dst/dst2 but no dstm, so
 * this local helper is used by View.drawChildren (Java ResearchDialog.java
 * L801). Do NOT confuse with Euclidean dst — the shortcut condition is
 * manhattan-based and the two disagree for diagonal pairs.
 */
function dstm(x1: number, y1: number, x2: number, y2: number): number {
  return Math.abs(x1 - x2) + Math.abs(y1 - y2);
}

// ---------------------------------------------------------------------------
// BranchTreeLayout — mindustry/ui/layout/BranchTreeLayout.java (abego
// treelayout algorithm) + mindustry/ui/layout/TreeLayout.TreeNode
// ---------------------------------------------------------------------------

/** mindustry.ui.layout.TreeNode — layout graph node with internals. */
class LayoutNode {
  node: TechTreeNode;
  parent: LayoutNode | null;
  children: LayoutNode[] | null;
  width = nodeSize();
  height = nodeSize();
  // TreeNode internals
  x = 0;
  y = 0;
  prelim = 0;
  mode = 0;
  change = 0;
  shift = 0;
  cachedWidth = -1;
  number = -1;
  thread: LayoutNode | null = null;
  ancestor: LayoutNode | null = null;

  constructor(node: TechTreeNode, parent: LayoutNode | null) {
    this.node = node;
    this.parent = parent;
    // Java LayoutNode ctor: children built only when node.children != null
    // (TechTreeNode always has an array; empty array → leaf)
    this.children = node.children.length > 0
      ? node.children.map((t) => new LayoutNode(t, this))
      : null;
  }

  isLeaf(): boolean { return this.children === null || this.children.length === 0; }

  /** TreeNode.calcWidth — cached subtree width. */
  calcWidth(): number {
    if (this.children === null) return this.width;
    if (this.cachedWidth > 0) return this.cachedWidth;
    let cWidth = 0;
    for (const n of this.children) cWidth += n.calcWidth();
    this.cachedWidth = Math.max(this.width, cWidth);
    return this.cachedWidth;
  }
}

type TreeLocation = 'top' | 'bottom';

/** BranchTreeLayout.java 1:1 (alignment fixed to awayFromRoot, as used). */
class BranchTreeLayout {
  private sizeOfLevel: number[] = [];

  constructor(
    public rootLocation: TreeLocation,
    public gapBetweenLevels = 10,
    public gapBetweenNodes = 10,
  ) {}

  layout(root: LayoutNode): void {
    this.firstWalk(root, null);
    this.calcSizeOfLevels(root, 0);
    this.secondWalk(root, -root.prelim, 0, 0);
  }

  private isLevelChangeInYAxis(): boolean {
    return this.rootLocation === 'top' || this.rootLocation === 'bottom';
  }

  private getLevelChangeSign(): number {
    return this.rootLocation === 'bottom' ? -1 : 1;
  }

  private getNodeThickness(node: LayoutNode): number {
    // getWidthOrHeightOfNode(node, !isLevelChangeInYAxis())
    return this.isLevelChangeInYAxis() ? node.height : node.calcWidth();
  }

  private getNodeSize(node: LayoutNode): number {
    return this.isLevelChangeInYAxis() ? node.calcWidth() : node.height;
  }

  private calcSizeOfLevels(node: LayoutNode, level: number): void {
    let oldSize = 0;
    if (this.sizeOfLevel.length <= level) {
      this.sizeOfLevel.push(0);
    } else {
      oldSize = this.sizeOfLevel[level];
    }
    const size = this.getNodeThickness(node);
    if (oldSize < size) this.sizeOfLevel[level] = size;
    if (!node.isLeaf()) {
      for (const child of node.children!) this.calcSizeOfLevels(child, level + 1);
    }
  }

  private getDistance(v: LayoutNode, w: LayoutNode): number {
    const sizeOfNodes = this.getNodeSize(v) + this.getNodeSize(w);
    return sizeOfNodes / 2 + this.gapBetweenNodes;
  }

  private nextLeft(v: LayoutNode): LayoutNode | null {
    return v.isLeaf() ? v.thread : v.children![0];
  }

  private nextRight(v: LayoutNode): LayoutNode | null {
    return v.isLeaf() ? v.thread : v.children![v.children!.length - 1];
  }

  private getNumber(node: LayoutNode, parentNode: LayoutNode): number {
    if (node.number === -1) {
      let number = 1;
      for (const child of parentNode.children!) child.number = number++;
    }
    return node.number;
  }

  private getAncestor(node: LayoutNode): LayoutNode {
    return node.ancestor ?? node;
  }

  private moveSubtree(wMinus: LayoutNode, wPlus: LayoutNode, parent: LayoutNode, shift: number): void {
    const subtrees = this.getNumber(wPlus, parent) - this.getNumber(wMinus, parent);
    wPlus.change -= shift / subtrees;
    wPlus.shift += shift;
    wMinus.change += shift / subtrees;
    wPlus.prelim += shift;
    wPlus.mode += shift;
  }

  private apportion(v: LayoutNode, defaultAncestor: LayoutNode, leftSibling: LayoutNode | null,
    parentOfV: LayoutNode): LayoutNode {
    if (leftSibling === null) return defaultAncestor;

    let vOPlus: LayoutNode = v;
    let vIPlus: LayoutNode = v;
    let vIMinus: LayoutNode = leftSibling;
    let vOMinus: LayoutNode = parentOfV.children![0];

    let sIPlus = vIPlus.mode;
    let sOPlus = vOPlus.mode;
    let sIMinus = vIMinus.mode;
    let sOMinus = vOMinus.mode;

    let nextRightVIMinus = this.nextRight(vIMinus);
    let nextLeftVIPlus = this.nextLeft(vIPlus);

    while (nextRightVIMinus != null && nextLeftVIPlus != null) {
      vIMinus = nextRightVIMinus;
      vIPlus = nextLeftVIPlus;
      vOMinus = this.nextLeft(vOMinus)!;
      vOPlus = this.nextRight(vOPlus)!;
      vOPlus.ancestor = v;
      const shift = (vIMinus.prelim + sIMinus) - (vIPlus.prelim + sIPlus) + this.getDistance(vIMinus, vIPlus);

      if (shift > 0) {
        this.moveSubtree(this.ancestorOf(vIMinus, parentOfV, defaultAncestor), v, parentOfV, shift);
        sIPlus += shift;
        sOPlus += shift;
      }
      sIMinus += vIMinus.mode;
      sIPlus += vIPlus.mode;
      sOMinus += vOMinus.mode;
      sOPlus += vOPlus.mode;

      nextRightVIMinus = this.nextRight(vIMinus);
      nextLeftVIPlus = this.nextLeft(vIPlus);
    }

    if (nextRightVIMinus != null && this.nextRight(vOPlus) === null) {
      vOPlus.thread = nextRightVIMinus;
      vOPlus.mode += sIMinus - sOPlus;
    }
    if (nextLeftVIPlus != null && this.nextLeft(vOMinus) === null) {
      vOMinus.thread = nextLeftVIPlus;
      vOMinus.mode += sIPlus - sOMinus;
      defaultAncestor = v;
    }
    return defaultAncestor;
  }

  private ancestorOf(vIMinus: LayoutNode, parentOfV: LayoutNode, defaultAncestor: LayoutNode): LayoutNode {
    const ancestor = this.getAncestor(vIMinus);
    return ancestor.parent === parentOfV ? ancestor : defaultAncestor;
  }

  private executeShifts(v: LayoutNode): void {
    let shift = 0;
    let change = 0;
    for (let i = v.children!.length - 1; i >= 0; i--) {
      const w = v.children![i];
      change += w.change;
      w.prelim += shift;
      w.mode += shift;
      shift += w.shift + change;
    }
  }

  private firstWalk(v: LayoutNode, leftSibling: LayoutNode | null): void {
    if (v.isLeaf()) {
      if (leftSibling != null) {
        v.prelim = leftSibling.prelim + this.getDistance(v, leftSibling);
      }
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
      if (leftSibling != null) {
        v.prelim = leftSibling.prelim + this.getDistance(v, leftSibling);
        v.mode = v.prelim - midpoint;
      } else {
        v.prelim = midpoint;
      }
    }
  }

  private secondWalk(v: LayoutNode, m: number, level: number, levelStart: number): void {
    const levelChangeSign = this.getLevelChangeSign();
    const levelChangeOnYAxis = this.isLevelChangeInYAxis();
    const levelSize = this.sizeOfLevel[level];

    let x = v.prelim + m;

    // alignment = awayFromRoot (Java default)
    let y = levelStart + levelSize - levelChangeSign * (this.getNodeThickness(v) / 2);

    if (!levelChangeOnYAxis) {
      // swap x/y for left/right root locations (Java: temp variable swap)
      [x, y] = [y, x];
    }

    v.x = x;
    v.y = y;

    if (!v.isLeaf()) {
      const nextLevelStart = levelStart + (levelSize + this.gapBetweenLevels) * levelChangeSign;
      for (const w of v.children!) {
        this.secondWalk(w, m + v.mode, level + 1, nextLevelStart);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// TechTreeNode — Java ResearchDialog.TechTreeNode
// ---------------------------------------------------------------------------

/** Java ResearchDialog.TechTreeNode (visibility/selectable + layout pos). */
class TechTreeNode {
  readonly node: TechNode;
  readonly parent: TechTreeNode | null;
  readonly children: TechTreeNode[];
  readonly width = nodeSize();
  readonly height = nodeSize();
  visible = true;
  selectable = true;
  x = 0;
  y = 0;

  constructor(node: TechNode, parent: TechTreeNode | null, registry: TechTreeNode[]) {
    this.node = node;
    this.parent = parent;
    this.children = node.children.map((c) => new TechTreeNode(c, this, registry));
    registry.push(this);
  }
}

// ---------------------------------------------------------------------------
// ItemsDisplay — mindustry/ui/ItemsDisplay.java
// ---------------------------------------------------------------------------

/** An ItemPool reading as empty (Java: rebuild(new ItemSeq()) in the ctor). */
const EMPTY_POOL: ItemPool = {
  get: () => 0,
  remove: () => { /* nothing */ },
};

/**
 * Java `label.setColor(Pal.accent); label.actions(Actions.color(target, 0.75f,
 * Interp.fade))` — the port has no actions framework, so the fade runs on the
 * label's per-frame update (ResearchDialog L699-704/L726-731, ItemsDisplay).
 */
function accentFade(label: Label, target: Color): void {
  const start = performance.now();
  const from = Pal.accent.cpy();
  const to = target.cpy();
  label.setColor(from.cpy());
  label.update(() => {
    const f = Math.min((performance.now() - start) / 750, 1);
    label.setColor(from.cpy().lerp(to, f));
    if (f >= 1) label.update(() => { /* fade complete */ });
  });
}

/**
 * arc.scene.ui.layout.Collapser — LOCAL port (the port scene has no Collapser
 * widget; W12-R5 D10). Single-child WidgetGroup whose visible height animates
 * linearly between 0 and the child's preferred height over `seconds`
 * (CollapseAction: ±delta * prefHeight / seconds), drawing clipped to
 * currentHeight (arc Collapser.java L22-49 + L82-131). ItemsDisplay uses it
 * with duration 0.3 (ItemsDisplay.java L56).
 */
class Collapser extends WidgetGroup {
  private readonly table: Table;
  private currentHeight = 0;
  private actionRunning = false;
  private seconds = 0.4;
  collapsed: boolean;

  constructor(cons: (t: Table) => void, collapsed: boolean) {
    super();
    this.table = new Table();
    cons(this.table);
    this.collapsed = collapsed;
    this.setTransform(true);
    this.updateTouchableState();
    this.addChild(this.table);
    // arc act(delta) runs the CollapseAction every frame while animating; the
    // port drives it from the update hook (Time.delta is frame units —
    // /60 gives seconds, same idiom as toastContainer below).
    this.update(() => this.step());
  }

  /** arc setDuration — returns this for chaining (ItemsDisplay: 0.3s). */
  setDuration(seconds: number): this {
    this.seconds = seconds;
    return this;
  }

  /** arc toggle() — animated collapse/expand. */
  toggle(): void {
    this.setCollapsed(!this.collapsed, true);
  }

  isCollapsed(): boolean { return this.collapsed; }

  /** arc setCollapsed(collapse, withAnimation). */
  setCollapsed(collapse: boolean, withAnimation: boolean): void {
    this.collapsed = collapse;
    this.updateTouchableState();
    if (withAnimation) {
      this.actionRunning = true;
    } else {
      // arc: snap — expanded → full pref height, collapsed → 0
      this.currentHeight = collapse ? 0 : this.table.getPrefHeight();
      this.actionRunning = false;
      this.invalidateHierarchy();
    }
  }

  private updateTouchableState(): void {
    this.touchable = this.collapsed ? 'disabled' : 'enabled';
  }

  private step(): void {
    if (!this.actionRunning) return;
    const delta = Time.delta / 60;
    const pref = this.table.getPrefHeight();
    if (this.collapsed) {
      this.currentHeight -= delta * pref / this.seconds;
      if (this.currentHeight <= 0) {
        this.currentHeight = 0;
        this.actionRunning = false;
      }
    } else {
      this.currentHeight += delta * pref / this.seconds;
      if (this.currentHeight > pref) {
        this.currentHeight = pref;
        this.actionRunning = false;
      }
    }
    this.invalidateHierarchy();
  }

  layout(): void {
    // arc Collapser.layout: the child always fills the FULL bounds; the draw
    // clip is what hides the collapsed part.
    this.table.setBounds(0, 0, this.getWidth(), this.getHeight());
    if (!this.actionRunning) {
      this.currentHeight = this.collapsed ? 0 : this.table.getPrefHeight();
    }
  }

  draw(batch: SpriteBatch): void {
    this.validate();
    // arc draw(): clipBegin(x, y, width, currentHeight) — local coords here
    // (the port clipBegin treats params as local; arc passes stage-space
    // (this.x, this.y), identical for this untransformed-parent case).
    if (this.currentHeight > 1) {
      this.applyTransform(batch);
      if (this.clipBegin(0, 0, this.getWidth(), this.currentHeight)) {
        this.drawChildren(batch);
        this.clipEnd();
      }
      this.resetTransform(batch);
    }
  }

  getPrefWidth(): number { return this.table.getPrefWidth(); }

  getPrefHeight(): number {
    // arc: while animating report the in-flight height, else 0 / full
    if (this.actionRunning) return this.currentHeight;
    return this.collapsed ? 0 : this.table.getPrefHeight();
  }

  getMinWidth(): number { return 0; }   // arc: enforceMinSize = false
  getMinHeight(): number { return 0; }
}

/** Collapsible "@globalitems" panel (Java ItemsDisplay.java, 1:1). */
class ItemsDisplay extends Table {
  private collapsed = false;

  constructor() {
    super();
    this.rebuild(EMPTY_POOL);
  }

  /** Java ItemsDisplay.rebuild(items, shine) — one row per item with count > 0. */
  rebuild(pool: ItemPool, shine?: Set<Item>): void {
    this.clear();
    this.top().left();
    this.margin(0);

    this.table(Styles.button, (c) => {
      // Java L36-37: margin(10) then marginLeft(12) + marginTop(15) +
      // marginRight(12) → top=15, left=12, bottom=10, right=12 (port margin
      // order: top, left, bottom, right).
      c.margin(15, 12, 10, 12).left();

      // Java L40-58 (W12-R5 D10): Collapser(base -> base.pane(rows)
      // .scrollX(false), collapsed) with a 0.3s animation — the port had an
      // instant visibility toggle before. The pane disables horizontal
      // scrolling (Cell.scrollX(false) → ScrollPane.setScrollingDisabledX);
      // vertical scrolling engages only when the pane is allocated less
      // height than its content, exactly like arc.
      const col = new Collapser((base) => {
        base.pane((t) => {
          t.marginRight(30).left();
          const items = content.byType(ContentType.item) as Item[];
          for (const item of items) {
            const amount = pool.get(item);
            if (amount <= 0) continue;
            // Java: label(formatAmount) | icon(8*3) | name(lightGray), accent
            // shine on just-spent items (accentFade = Actions.color fade).
            const label = t.add(formatAmount(amount)).left().get() as Label;
            t.image(cachedContentIcon(item) ?? Icon.cancel).size(8 * 3).padLeft(4).padRight(4);
            t.add(item.localizedName).color(Color.lightGray.cpy()).left();
            t.row();
            if (shine !== undefined && shine.has(item)) accentFade(label, Color.white);
          }
        }).scrollX(false);
      }, this.collapsed).setDuration(0.3);
      col.setCollapsed(this.collapsed, false); // Java L58: snap to the remembered state

      // Java L60-64: toggle button (flatTogglet, Icon.downOpen/upOpen swapped
      // by collapsed state).
      const toggleCell = c.button(bundleGet('globalitems'), Icon.downOpen, () => col.toggle());
      (toggleCell.get() as TextButton).setStyle(Styles.flatTogglet as TextButtonStyle);
      toggleCell.update((b) => {
        b.setChecked(col.isCollapsed());
        this.collapsed = col.isCollapsed();
        // Java L63: swap the toggle image with the collapsed state —
        // children[1] is the icon Image (added after the label by the
        // button(text, image, clicked) factory, widgets.ts L3046-3057).
        const img = b.getChildren()[1];
        if (img instanceof Image) img.setDrawable(col.isCollapsed() ? Icon.upOpen : Icon.downOpen);
      });
      toggleCell.padBottom(4).left().fillX().margin(12).minWidth(200);
      c.row();

      c.add(col); // Java L66 — no size constraints (pref-sized, left-aligned)
    });
  }
}

// ---------------------------------------------------------------------------
// ResearchView — Java ResearchDialog.View (Group with pan/zoom graph)
// ---------------------------------------------------------------------------

/** Java ResearchDialog.View. */
class ResearchView extends Group {
  panX = 0;
  // Java: panY = -200 with arc's y-up axis. The port scene is y-down and the
  // graph y is negated in copyInfo(), so the identical framing is +200
  // (ResearchDialog.java L442 / L320-321).
  panY = 200;
  moved = false;
  hoverNode: ImageButton | null = null;
  readonly infoTable = new Table();
  /**
   * W14-M2b mobile tap-select (Java ResearchDialog.java L471-483): the
   * RelativeTemporalAction(0.1s, Interp.fade) that pans panX left so the
   * tapped node's info table fits on screen. The port has no actions
   * framework — the per-frame tween below reproduces
   * `panX -= moveBy * percentDelta` with Interp.fade = x·x·(3-2x).
   */
  private panAnim: { moveBy: number; elapsed: number; lastFade: number } | null = null;

  constructor(private readonly dialog: ResearchDialogImpl) {
    super();
    this.touchable = 'enabled';
    this.rebuildAll();

    // Java rebuildAll tail: setOrigin(center); setTransform(true);
    // released(moved = false) — registered once here (Java re-adds on every
    // rebuildAll; idempotent either way).
    this.setOrigin(Align.center);
    this.setTransform(true);
    this.released(() => { this.moved = false; });

    // W14-M2b: the mobile info-table pan tween (see panAnim). Desktop never
    // registers an update — its act() path is untouched.
    if (Vars.mobile) {
      this.update(() => {
        const anim = this.panAnim;
        if (anim == null) return;
        anim.elapsed = Math.min(anim.elapsed + (Core.graphics?.delta ?? 0), 0.1);
        const x = anim.elapsed / 0.1;
        const fade = x * x * (3 - 2 * x); // arc Interp.fade (smoothstep)
        this.panX -= anim.moveBy * (fade - anim.lastFade);
        anim.lastFade = fade;
        if (anim.elapsed >= 0.1) this.panAnim = null;
      });
    }

    // W12-R5 D11: pan is NOT a View listener in Java — the dialog-level
    // CAPTURE ElementGestureListener (ResearchDialog.java L175-198, added in
    // the ResearchDialogImpl ctor below) pans the view from drags starting
    // anywhere inside the dialog (node buttons, title, items panel). The
    // former View.dragged() listener only panned from the view interior and
    // is removed to match Java (a View listener here would double-pan).
  }

  // -- node buttons -------------------------------------------------------------

  /** Java View.rebuildAll(). */
  rebuildAll(): void {
    this.clearChildren();
    this.hoverNode = null;
    this.infoTable.clear();
    this.infoTable.touchable = 'enabled';

    for (const node of this.dialog.treeNodes) {
      // Java: new ImageButton(node.node.content.uiIcon, Styles.nodei) —
      // cached drawable (Java's uiIcon is a per-content singleton; W12-R5 D13)
      const button = new ImageButton(cachedContentIcon(node.node.content), Styles.nodei as ImageButtonStyle);
      button.resizeImage(32);
      button.getImage().setScaling('fit');
      button.setVisible(() => node.visible);
      button.clicked(() => {
        // Java L463-487: if(moved) return; mobile → tap SELECTS the node
        // (hoverNode + rebuild + auto-pan the info table into view); desktop
        // → direct spend when affordable+locked.
        if (this.moved) return;
        if (Vars.mobile) {
          // Java L467-483 (mobile branch)
          this.hoverNode = button;
          this.rebuild();
          const right = this.infoTable.getRight();
          const screenW = Core.graphics?.width ?? 0;
          if (right > screenW) {
            this.panAnim = { moveBy: right - screenW, elapsed: 0, lastFade: 0 };
          }
        } else if (canSpend(node.node, this.dialog.pool) && lockedNode(node.node)) {
          this.dialog.spendClick(node.node);
        }
      });
      button.hovered(() => {
        // Java L491-498: hover-select is desktop-only (`!mobile &&`).
        if (!Vars.mobile && this.hoverNode !== button && node.visible) {
          this.hoverNode = button;
          this.rebuild();
        }
      });
      button.exited(() => {
        // Java L500-505: hover-clear is desktop-only (`!mobile &&`).
        if (!Vars.mobile && this.hoverNode === button && !this.infoTable.hasMouse() && !button.hasMouse()) {
          this.hoverNode = null;
          this.rebuild();
        }
      });
      button.userObject = node.node;
      button.setSize(nodeSize());
      button.update(() => {
        // Java L505-514
        const offset = ((Core.graphics?.height ?? 0) % 2) / 2;
        button.setPosition(
          node.x + this.panX + this.width / 2,
          node.y + this.panY + this.height / 2 + offset,
          Align.center,
        );
        const locked = lockedNode(node.node);
        const style = button.getStyle()!;
        // up: unlocked → buttonOver; (!selectable || !canSpend) → buttonRed;
        // else button (Java L509)
        let up: Drawable = Styles.button;
        if (!locked) up = Styles.buttonOver;
        else if (!node.selectable || !canSpend(node.node, this.dialog.pool)) up = this.dialog.buttonRed;
        style.up = up;
        // Java L510-511: imageUp region + L512 shared color constants (no
        // per-frame allocation — W12-R5 D13; setColor copies via setc).
        style.imageUp = node.selectable
          ? cachedContentIcon(node.node.content) ?? Icon.lock
          : Icon.lock;
        button.getImage().setColor(
          !locked ? Color.white : node.selectable ? Color.gray : Pal.gray);
        button.touchable = node.visible ? 'enabled' : 'disabled';
      });
      this.addChild(button);
    }

    // Java L519-533: mobile — a touch that lands on the empty View (scene hit
    // == the View itself, i.e. no child consumed it) clears the selected
    // node's info table. Java re-adds this listener on every rebuildAll
    // (identical, idempotent behavior) — replicated verbatim.
    if (Vars.mobile) {
      // eslint-disable-next-line @typescript-eslint/no-this-alias
      const view = this;
      this.addListener(new class extends InputListener {
        override touchDown(event: InputEvent, _x: number, _y: number, pointer: number, _button: KeyCode | null): boolean {
          if (pointer === -1) return false;
          // Java: Core.scene.hit(Core.input.mouseX(pointer), mouseY(pointer),
          // true) — the port's InputEvent carries the same scene coords.
          const e = Core.scene?.hit(event.stageX, event.stageY, true) ?? null;
          if (e === view) {
            view.hoverNode = null;
            view.rebuild();
          }
          return false;
        }
      }());
    }
  }

  // -- clamping / drawing ---------------------------------------------------------

  /** Java View.clamp() (ResearchDialog.java L537-549) — keeps the graph bounds on screen. */
  clamp(): void {
    const pad = nodeSize();
    const bounds = this.dialog.bounds;

    const ox = this.width / 2, oy = this.height / 2;
    let rx = bounds.x + this.panX + ox;
    let ry = this.panY + oy + bounds.y;
    const rw = bounds.width, rh = bounds.height;
    // Java L545-546 clamps against the full SCREEN (Core.graphics.getWidth()
    // / getHeight()), not this view's own size — the view is smaller than the
    // screen (dialog button row), so Java allows panning slightly further.
    const screenW = Core.graphics !== null ? Core.graphics.width : this.width;
    const screenH = Core.graphics !== null ? Core.graphics.height : this.height;
    rx = Mathf.clamp(rx, -rw + pad, screenW - pad);
    ry = Mathf.clamp(ry, -rh + pad, screenH - pad);
    this.panX = rx - bounds.x - ox;
    this.panY = ry - bounds.y - oy;
  }

  /**
   * Java View.drawChildren() (ResearchDialog.java L786-812) — connection
   * lines under everything, then the children.
   *
   * Endpoints are node CENTER-to-CENTER: Java TechTreeNode.x/y hold the
   * BranchTreeLayout center positions (copyInfo, Java L397-406) and the node
   * buttons are placed with Align.center at the same node.x+panX+width/2
   * coordinates (Java L505-514), so lines and buttons share offsets.
   */
  drawChildren(batch: SpriteBatch): void {
    // Java L788: clamp() before drawing
    this.clamp();
    // Java L789: float offsetX = panX + width/2f, offsetY = panY + height/2f
    const offsetX = this.panX + this.width / 2;
    const offsetY = this.panY + this.height / 2;

    // Java L790 Draw.sort(true) + L797 Draw.z(lock ? 1f : 2f): every line quad
    // is buffered and flushed stable-sorted by z (arc SpriteBatch counting
    // sort keeps submission order within one z), so ALL locked lines (z=1)
    // render under ALL unlocked lines (z=2). The port batch has no sort mode
    // (Draw.z is only a layer hint, batch.ts "sorting is the caller's job"),
    // so the identical stable z-order is produced with two passes: locked
    // (z=1) first, unlocked (z=2) second, node/child iteration order kept.
    for (let pass = 0; pass < 2; pass++) {
      const lockedPass = pass === 0;
      // Java L797: Draw.z(lock ? 1f : 2f) — constant within the pass; arc's
      // z() early-outs when unchanged.
      Draw.z(lockedPass ? 1 : 2);

      for (const node of this.dialog.treeNodes) {
        if (!node.visible) continue;
        for (const child of node.children) {
          if (!child.visible) continue;
          const lock = lockedNode(node.node) || lockedNode(child.node);
          if (lock !== lockedPass) continue;

          // Java L799: Lines.stroke(Scl.scl(4f), lock ? Pal.gray : Pal.accent)
          Lines.stroke(Scl.sclx(LINE_STROKE), lock ? Pal.gray : Pal.accent);
          // Java L800: Draw.alpha(parentAlpha)
          Draw.alpha(this.parentAlpha);

          const x1 = node.x + offsetX, y1 = node.y + offsetY;
          const x2 = child.x + offsetX, y2 = child.y + offsetY;
          // Java L801: Mathf.equal(|dy|, |dx|, 1f) && Mathf.dstm(...) <=
          // node.width*3 — dstm is MANHATTAN distance (arc Mathf.java
          // L663-665), NOT Euclidean dst.
          if (Mathf.equal(Math.abs(node.y - child.y), Math.abs(node.x - child.x), 1)
            && dstm(node.x, node.y, child.x, child.y) <= node.width * 3) {
            // diagonal + close: single straight line (Java L802)
            Lines.line(x1, y1, x2, y2);
          } else {
            // Java L804-805: HORIZONTAL segment (node.x,node.y)→(child.x,
            // NODE.y) then VERTICAL tail (child.x,node.y)→(child.x,child.y).
            // The first segment ends at node.y + offsetY — NOT child.y (an
            // earlier port misread this as a diagonal; vanilla renders an
            // L-shaped elbow: horizontal first, then vertical).
            Lines.line(x1, y1, x2, y1);
            Lines.line(x2, y1, x2, y2);
          }
        }
      }
    }

    // Java L810-811: Draw.sort(false); Draw.reset();
    Draw.reset();
    // Java L812: children (node buttons, info table) on top of every line
    super.drawChildren(batch);
  }

  // -- hover info table (Java View.rebuild L627-784) -------------------------------

  /** Java ResearchDialog.View.rebuild() — info table next to the hovered node button. */
  rebuild(shine?: boolean[]): void {
    const button = this.hoverNode;

    this.infoTable.remove();
    this.infoTable.clear();
    this.infoTable.touchable = 'enabled';

    if (button === null) return;

    const node = button.userObject as TechNode;
    const dialog = this.dialog;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const view = this;

    // Java L644-654: exit closes the table when the pointer leaves both the
    // table and the hovered button (Java L649 additionally gates on
    // `Core.app.isDesktop() || pointer == 0`; the port's platform flag is
    // Vars.mobile, so desktop ≡ !Vars.mobile).
    this.infoTable.addListener(new class extends InputListener {
      override exit(_event: InputEvent, _x: number, _y: number, pointer: number, _from: SceneElement | null): void {
        const hit = Core.scene?.hit(Core.input?.mouseX ?? 0, Core.input?.mouseY ?? 0, true) ?? null;
        const inside = hit !== null
          && (hit === view.infoTable || hit.isDescendantOf(view.infoTable)
            || hit === button || hit.isDescendantOf(button));
        if (view.hoverNode === button && !inside && (!Vars.mobile || pointer === 0)) {
          view.hoverNode = null;
          view.rebuild();
        }
      }
    }());

    // Java L656: setPosition(button.x + width, button.y + height, topLeft) —
    // arc is y-up so that anchors the table at the button's top-right corner;
    // the port is y-down where the button's top edge is `button.y`.
    this.infoTable.update(() => {
      this.infoTable.setPosition(button.x + button.getWidth(), button.y, Align.topLeft);
    });

    this.infoTable.left();
    this.infoTable.background(Styles.button).margin(8);

    const selectable = selectableNode(node);

    this.infoTable.table((b) => {
      b.left();
      b.margin(0).left().defaults().left();

      if (selectable) {
        // Java: b.button(Icon.info, Styles.flati, () -> ui.content.show(...))
        b.button(Icon.info, Styles.flati as ImageButtonStyle, () => showContentInfo(node.content))
          .growY().width(50);
      }
      b.add().grow();
      b.table((desc) => {
        desc.left().defaults().left();
        desc.add(selectable ? node.content.localizedName : '[accent]???');
        desc.row();

        if (lockedNode(node)) {
          desc.table((t) => {
            t.left();
            if (selectable) {
              // research progress text when partially finished (Java L685-705)
              if (node.finishedRequirements.some((f) => f > 0)) {
                const p = researchProgress(node);
                const pl = t.add(bundle.format('research.progress', [Math.min(Math.trunc(p.pct * 100), 99)]))
                  .left().color(Color.lightGray.cpy()).get() as Label;
                // Java: any shiny stack → accent, fading back to lightGray
                if (shine !== undefined && shine.some(Boolean)) accentFade(pl, Color.lightGray);
                t.row();
              }
              // requirement rows (Java L707-736)
              for (let i = 0; i < node.requirements.length; i++) {
                const req = node.requirements[i];
                const completed = node.finishedRequirements[i];
                if (req.amount <= completed) continue; // skip finished stacks

                t.table((list) => {
                  const reqAmount = req.amount - completed;
                  list.left();
                  list.image(cachedContentIcon(req.item) ?? Icon.cancel).size(8 * 3).padRight(3);
                  list.add(req.item.localizedName).color(Color.lightGray.cpy());
                  const has = dialog.pool !== null && dialog.pool.get(req.item) > 0;
                  const target = has ? Color.lightGray.cpy() : Color.scarlet.cpy();
                  const label = list.label(() => {
                    const have = dialog.pool !== null ? dialog.pool.get(req.item) : 0;
                    return ` ${formatAmount(Math.min(have, reqAmount))} / ${formatAmount(reqAmount)}`;
                  }).get() as Label;
                  label.setColor(target);
                  // Java L726-731: shiny (just-spent) rows flash accent, fading
                  // back to the target color over 0.75s
                  if (shine !== undefined && shine[i]) accentFade(label, target);
                }).fillX().left();
                t.row();
              }
            } else if (node.objectives.length > 0) {
              // objectives list (Java L737-750)
              t.table((r) => {
                r.add(bundleGet('complete', '[lightgray]Complete:')).colspan(2).left();
                r.row();
                for (const o of node.objectives) {
                  if (o.complete()) continue;
                  r.add(`> ${o.display(node)}`).color(Color.lightGray.cpy()).left();
                  r.image(Icon.cancel, Color.scarlet.cpy()).padLeft(3);
                  r.row();
                }
              });
              t.row();
            }
          });
        } else {
          desc.add(bundleGet('completed', '[accent]Researched'));
        }
      }).pad(9).left().growX();

      // Java L758-768: mobile + locked node → a "@research" button under the
      // requirements, spending directly from the info table (research is
      // otherwise hover-driven on desktop). Port note: arc
      // Table.button(text, image, style, listener) (arc Table.java L549-555) —
      // TextButton + Image sized image.imageSize()/Scl.scl(1) + reversed cells.
      if (Vars.mobile && lockedNode(node)) {
        b.row();
        const style = Object.assign(new TextButtonStyle(), {
          // Java L759-765 (anonymous TextButtonStyle)
          disabled: Styles.button,
          font: defFont(),
          fontColor: Color.white.cpy(),
          disabledFontColor: Color.gray.cpy(),
          up: Styles.buttonOver,
          over: Styles.buttonDown,
        });
        const researchBtn = new TextButton(bundleGet('research'), style);
        const icon = Icon.ok;
        const isize = (icon?.imageSize?.() ?? 40) / Scl.sclx(1);
        if (icon != null) researchBtn.add(new Image(icon)).size(isize);
        researchBtn.getCells().reverse();
        researchBtn.clicked(() => this.dialog.spendClick(node));
        b.add(researchBtn).growX().height(44).colspan(3)
          .disabled(() => !canSpend(node, this.dialog.pool));
      }
    }).growX().left();

    this.infoTable.row();
    // description (Java L772-775; inlineDescription defaults true, no vanilla
    // content sets it false)
    const description = node.content.description;
    if (description !== null && selectable) {
      this.infoTable.table((t) => {
        t.margin(3).left();
        // Java L773: labelWrap(displayDescription()).color(lightGray)
        //   .minWidth(len > 20 ? 270f : 0f).growX() — a WRAPPED arc Label has
        // prefWidth 0 (arc Label.java L233 `if(wrap) return 0`), so the cell
        // width comes from minWidth + growX and the description fills the
        // panel width (wraps at it). The port now matches arc for ALL wrapped
        // labels (W15-P1); setWrap(true, true)'s wrapFit arg is redundant but
        // harmless (the old fixed .width(270) pin left a dead gap whenever the
        // name/cost rows were wider than 270 — Java L772-775).
        const cell = t.add(description).color(Color.lightGray.cpy());
        if (description.length > 20) cell.minWidth(270);
        cell.growX();
        (cell.get() as Label).setWrap(true, true);
      }).fillX();
    }

    this.addChild(this.infoTable);
    // Java rebuild L779-780: checkMargin(); Core.app.post(() -> checkMargin())
    this.dialog.checkMargin();
    Core.app?.post(() => this.dialog.checkMargin());
    this.infoTable.pack();
    // Java L783: infoTable.act(Core.graphics.getDeltaTime()) — runs the
    // just-registered update listener (top-right anchor position) in the SAME
    // frame the table is built, so it never renders a frame at its
    // unpositioned origin.
    this.infoTable.act(Core.graphics?.delta ?? 0);
  }
}

// ---------------------------------------------------------------------------
// ResearchDialog — Java ResearchDialog extends BaseDialog
// ---------------------------------------------------------------------------

class ResearchDialogImpl extends BaseDialog {
  /** W12-R5 D2: BaseDialog.java L27-39 wasPaused capture — closing the
   * dialog must not resume a game paused before opening it. */
  private wasPaused = false;
  treeNodes: TechTreeNode[] = [];
  root: TechTreeNode;
  /** Java lastNode — the root TechNode of the displayed tree. */
  lastNode: TechNode;
  bounds = new Rect();
  readonly view: ResearchView;
  readonly itemDisplay = new ItemsDisplay();

  /** Java items (ItemSeq of sector storages) — port: cross-sector item pool
   * (live core items of the sector being played + banked storages of every
   * other sector with a base on the tree's planets; see rebuildItems). */
  pool: ItemPool | null = null;

  /** Tex.buttonRed (atlas "button-red" ninepatch). */
  readonly buttonRed: Drawable;

  /** Planet the caller (planet dialog) wants shown; consumed on show(). */
  pendingPlanetName: string | null = null;

  /** Java showTechSelect field (L50) — written by the title button's
   * visible() lambda, read by checkMargin(). */
  private showTechSelectFlag = false;

  /**
   * The pendingPlanetName captured by the current show() call (one-shot).
   * Java reads `ui.planet.isShown() ? ui.planet.state.planet : …` LIVE in
   * shown()/getPrefRoot(); the port approximates "the planet dialog is the
   * caller" with a request that is valid for exactly ONE show — a stale
   * request must not hijack a later direct show() (e.g. the in-game
   * ui.research.show() tree button on a different planet's sector).
   */
  private planetRequest: string | null = null;

  constructor() {
    super(''); // Java: super("")

    this.buttonRed = atlasDrawable('button-red') ?? Styles.button;

    Events.on(ResetEvent, () => this.hide());

    // Java L40-42: root = new TechTreeNode(TechTree.roots.first(), null)
    this.lastNode = TechTree.roots[0];
    this.root = new TechTreeNode(this.lastNode, null, this.treeNodes);

    // -- title table: planet selector button (Java L75-108) ---------------------
    this.titleTable.remove();
    this.titleTable.clear();
    this.titleTable.top();
    this.titleTable.button((b) => {
      const img = b.image(cachedContentIcon(this.root.node.content)).padRight(8).size(ICON_MED).get() as Image;
      img.update(() => {
        img.setDrawable(cachedContentIcon(this.root.node.content) ?? Icon.cancel);
      });
      b.add().growX();
      b.label(() => this.root.node.localizedName()).color(Pal.accent.cpy());
      b.add().growX();
      b.add().size(ICON_MED);
    }, () => this.showTechSelect())
      .minWidth(300)
      // Java L108: the visible() lambda WRITES the showTechSelect field
      // (read by checkMargin below).
      .visible(() => {
        this.showTechSelectFlag = TechTree.roots
          .filter((r) => !(r.requiresUnlock && !contentUnlocked(r.content))).length > 1;
        return this.showTechSelectFlag;
      });

    this.margin(0, 0, 8, 0); // Java: margin(0).marginBottom(8)
    this.cont.stack(this.titleTable, this.view = new ResearchView(this), this.itemDisplay).grow();
    this.titleTable.toFront();

    // Java L118: onResize(this::checkMargin) — the port has no dialog-level
    // onResize hook; the global ResizeEvent covers the same window resizes.
    Events.on(ResizeEvent, () => this.checkMargin());

    // Java shouldPause = true + BaseDialog.java L27-39 wasPaused capture
    // (W12-R5 D2: closing the dialog must not resume a game that was
    // already paused via ESC/planet before opening it).
    this.shown(() => {
      if (state.isGame) {
        this.wasPaused = state.isPaused;
        state.set(State.paused);
      }
    });
    this.hidden(() => {
      if (state.isGame && !this.wasPaused) state.set(State.playing);
    });

    // Java shown() (L120-139)
    this.shown(() => {
      // Java: planet from ui.planet (open) or the campaign sector
      const planetName = this.planetRequest ?? this.campaignPlanetName();
      if (planetName !== null) {
        const root = TechTree.rootForPlanet(planetName);
        if (root !== null) this.switchTree(root);
      }
      this.rebuildItems();
      this.checkNodes(this.root);
      this.treeLayout();
      this.view.hoverNode = null;
      this.view.infoTable.remove();
      this.view.infoTable.clear();
      // Java shown() L121-122: checkMargin(); Core.app.post(this::checkMargin)
      this.checkMargin();
      Core.app?.post(() => this.checkMargin());
    });

    // Java hidden(ui.planet::setup) — rebuild the planet dialog under this one
    // (dynamic import: dialogs-campaign imports this module, no static cycle)
    this.hidden(() => {
      void (async () => {
        const mod = await import('./dialogs-campaign');
        const planet = mod.campaignDialog() as unknown as { isShown(): boolean; setup(): void };
        if (planet.isShown()) planet.setup();
      })();
    });

    this.addCloseButton();
    // Java L145-149: keyDown(Binding.research) closes the dialog (Core.app.post
    // → hide). Port default bind: dialogs.ts KEY_BINDS "research" = KeyCode.j
    // (the port keybind table is read-only — no rebindable values yet).
    this.keyDown((key) => {
      if (key === KeyCode.j) Core.app?.post(() => this.hide());
    });
    // Java buttons: "@database" (210x64, Icon.book)
    this.buttons.button(bundleGet('database'), Icon.book, () => {
      this.hide();
      showDatabase();
    }).size(210, 64).name('database');

    // -- zoom on scroll + scroll focus (Java L156-171) ----------------------------
    const view = this.view;
    this.addListener(new class extends InputListener {
      override scrolled(_event: InputEvent, _x: number, _y: number, _ax: number, amountY: number): boolean {
        // Java L160: clamp(scaleX - amountY/10*scaleX, 0.25f, 1f)
        view.setScale(Mathf.clamp(view.scaleX - (amountY / 10) * view.scaleX, ZOOM_MIN, ZOOM_MAX));
        view.setOrigin(Align.center);
        view.setTransform(true);
        return true;
      }

      override mouseMoved(): boolean {
        // Java L167-170: view.requestScroll()
        view.requestScroll();
        return false;
      }
    }());

    // -- pan from ANY drag inside the dialog (Java L174-198, W12-R5 D11) ----------
    // Java: addCaptureListener(new ElementGestureListener(){ pan(...) }) on the
    // DIALOG — the capture phase sees every touchDown on any descendant (node
    // buttons, title table, items panel, database button), so drags starting
    // there pan the view too, not just drags on the view interior. The gesture
    // detector (arc GestureDetector, halfTapSquareSize=20) only reports pan
    // once the pointer leaves the 20px tap square — |x-cx| < 20 strict — so
    // small wiggles keep `moved == false` and a click still spends (Java
    // identical). Deltas here are DIALOG-local == stage coords (fullscreen
    // unscaled dialog; arc ElementGestureListener.stageToLocalAmount is the
    // identity for it) and are divided by the view scale (Java L193-194).
    // The zoom()/pinch branch (Java L178-186) needs 2 pointers — mobile-only,
    // omitted (desktop wheel zoom is the listener above).
    this.addCaptureListener(new class extends InputListener {
      private inTapRect = true;
      private centerX = 0;
      private centerY = 0;
      private lastX = 0;
      private lastY = 0;

      // arc ElementGestureListener.handle: touchDown returns true → registers
      // a touch focus so later touchDragged events reach this listener too.
      override touchDown(_e: InputEvent, x: number, y: number, _p: number, _b: KeyCode | null): boolean {
        this.inTapRect = true;
        this.centerX = x;
        this.centerY = y;
        this.lastX = x;
        this.lastY = y;
        return true;
      }

      override touchDragged(_e: InputEvent, x: number, y: number, _p: number): void {
        // GestureDetector L260-262: in the tap rectangle while
        // |x-cx| < 20 && |y-cy| < 20 (strict).
        if (this.inTapRect && !(Math.abs(x - this.centerX) < 20 && Math.abs(y - this.centerY) < 20)) {
          this.inTapRect = false;
        }
        if (!this.inTapRect) {
          // Java L193-198: panX += deltaX / view.scaleX; moved = true; clamp()
          view.panX += (x - this.lastX) / view.scaleX;
          view.panY += (y - this.lastY) / view.scaleY;
          view.moved = true;
          view.clamp();
        }
        this.lastX = x;
        this.lastY = y;
      }
    }());

    this.touchable = 'enabled';
  }

  /**
   * Captures the pending planet request for this show only (see planetRequest)
   * and shows the dialog.
   */
  show(stage?: Scene): Dialog {
    this.planetRequest = this.pendingPlanetName;
    this.pendingPlanetName = null;
    return super.show(stage);
  }

  // -- helpers ---------------------------------------------------------------------

  /** Current campaign planet name (Java state.rules.sector.planet). */
  private campaignPlanetName(): string | null {
    if (!state.isCampaign) return null;
    const parsed = parseSectorKey(state.rules.sector);
    return parsed?.planet ?? null;
  }

  /** Java getPrefRoot() — the tree the planet dialog / campaign would show. */
  private prefRoot(): TechNode | null {
    const name = this.planetRequest ?? this.campaignPlanetName();
    return name !== null ? TechTree.rootForPlanet(name) : null;
  }

  // -- tree switching / layout (Java L301-401) ---------------------------------------

  /** Java switchTree(node). */
  switchTree(node: TechNode): void {
    if (this.lastNode === node || node === null) return;
    this.treeNodes = [];
    this.root = new TechTreeNode(node, null, this.treeNodes);
    this.lastNode = node;
    this.view.rebuildAll();
    this.rebuildItems();
  }

  /** Java rebuildTree(node) — switchTree + reset pan/zoom. */
  rebuildTree(node: TechNode): void {
    this.switchTree(node);
    this.view.panX = 0;
    // Java L320-321: panY = -200f (arc y-up); flipped axis here → +200
    // (see copyInfo note).
    this.view.panY = 200;
    this.view.setScale(1);
    this.view.hoverNode = null;
    this.view.infoTable.remove();
    this.view.infoTable.clear();
    this.checkNodes(this.root);
    this.treeLayout();
  }

  /** Java treeLayout() — BranchTreeLayout halves + bounds. */
  treeLayout(): void {
    const node = new LayoutNode(this.root, null);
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
      this.shiftLayout(leftHalf, node.y - lastY);
    }

    node.children = children;

    let minx = 0, miny = 0, maxx = 0, maxy = 0;
    this.copyInfo(node);

    for (const n of this.treeNodes) {
      if (!n.visible) continue;
      minx = Math.min(n.x - n.width / 2, minx);
      maxx = Math.max(n.x + n.width / 2, maxx);
      miny = Math.min(n.y - n.height / 2, miny);
      maxy = Math.max(n.y + n.height / 2, maxy);
    }
    this.bounds = new Rect(minx, miny, maxx - minx, maxy - miny);
    // Java L371: bounds.y += nodeSize*1.5f — adds 90 to the y-up rect's
    // BOTTOM edge (reserves pan room under the dialog's bottom button row).
    // After the copyInfo y-flip the port rect's y is the TOP edge; the same
    // visual reservation (tree may sink 90px further down the screen) is a
    // subtraction here.
    this.bounds.y -= nodeSize() * 1.5;
  }

  /** Java shift(children, amount). */
  private shiftLayout(children: LayoutNode[], amount: number): void {
    for (const node of children) {
      node.y += amount;
      if (node.children !== null && node.children.length > 0) this.shiftLayout(node.children, amount);
    }
  }

  /**
   * Java copyInfo (ResearchDialog.java L381-389): node.node.x = node.x,
   * node.node.y = node.y. The port negates y: arc renders the graph in a
   * y-UP scene (rootLocation=top branches appear ABOVE the root); the port
   * scene is y-DOWN, so passing the graph y through un-negated mirrors the
   * whole tree vertically. Negating here — the single layout→view boundary —
   * reproduces the Java picture exactly (see header). All consumers (button
   * positions L578-582, line endpoints L666-679, bounds L1030-1038, clamp)
   * read these flipped values, and |dy|/dstm line-shape math is symmetric
   * under the flip, so W10-A2's verified painter is unaffected.
   */
  private copyInfo(node: LayoutNode): void {
    node.node.x = node.x;
    node.node.y = -node.y;
    for (const child of node.children ?? []) this.copyInfo(child);
  }

  /** Java checkNodes(node). */
  checkNodes(node: TechTreeNode): void {
    const locked = lockedNode(node.node);
    if (!locked && (node.parent === null || node.parent.visible)) node.visible = true;
    node.selectable = selectableNode(node.node);
    for (const l of node.children) {
      // children always have a parent (they are node's children) — Java L1056
      // would NPE otherwise; the assertion documents that invariant
      l.visible = !locked && l.parent!.visible;
      this.checkNodes(l);
    }
  }

  // -- items (Java rebuildItems L212-299) ---------------------------------------------

  /**
   * Java rebuildItems() (L212-299): builds the cross-sector ItemSeq. The pool
   * covers every sector with a base on the tree's root planets — Java L216-227:
   * `for(planet : content.planets()) if(planet.techTree == lastNode ||
   * lastNode.planet == planet) rootPlanets.add(planet)`, falling back to
   * serpulo when empty (L228-231, dead code in practice — the lastNode's own
   * planet always matches). The actual pooling/deduction math lives in
   * research.ts campaignItemPool (W12-F7b C7 / W13-A1).
   */
  rebuildItems(): void {
    const rootPlanets = TechTree.planets().filter(
      (p) => TechTree.rootForPlanet(p) === this.lastNode || this.lastNode.planet?.name === p,
    );
    this.pool = campaignItemPool(rootPlanets.length > 0 ? rootPlanets : undefined);
    this.itemDisplay.rebuild(this.pool ?? EMPTY_POOL);
  }

  // -- research (Java spend L567-606 + unlock L608-625) -------------------------------

  /** Java View.spend(node) + unlock() tail. */
  spendClick(node: TechNode): void {
    const result = spendNode(node, this.pool);
    if (result.complete) {
      // Java unlock(): checkNodes, hoverNode = null, treeLayout, rebuild
      this.checkNodes(this.root);
      this.view.hoverNode = null;
      this.treeLayout();
      getSound('uiUnlock').play();
    }
    // Java spend L567-597: shine[i] per requirement stack that had items taken
    const shine = node.requirements.map(
      (req) => result.used.some((u) => u.item === req.item && u.amount > 0));
    this.view.rebuild(shine);
    this.itemDisplay.rebuild(this.pool ?? EMPTY_POOL, new Set(result.used.map((u) => u.item)));
    // Java spend L605: checkMargin() after the rebuilds.
    this.checkMargin();
  }

  /**
   * Java checkMargin (ResearchDialog.java L202-210): on portrait screens with
   * the tech-tree selector visible, the items display moves below the
   * selector (marginTop 60); otherwise it hugs the top. No-op layout-wise on
   * desktop (never portrait), like Java. (Not `private`: Java's View is an
   * inner class that calls the outer method — the port's ResearchView
   * reaches it from rebuild().)
   */
  checkMargin(): void {
    const g = Core.graphics;
    const portrait = g != null && g.height > g.width;
    if (portrait && this.showTechSelectFlag) {
      this.itemDisplay.marginTop(60);
    } else {
      this.itemDisplay.marginTop(0);
    }
    this.itemDisplay.invalidate();
    this.itemDisplay.layout();
  }

  // -- planet selector (Java titleTable button → "@techtree.select") ------------------

  /** Java "@techtree.select" BaseDialog with the root list. */
  private showTechSelect(): void {
    const select = new BaseDialog(bundleGet('techtree.select', 'Tech Tree Selection'));
    select.cont.pane((t) => {
      t.table(Styles.button, (inn) => {
        inn.defaults().width(300).height(60);
        for (const node of TechTree.roots) {
          // Java L91: skip locked requiresUnlock roots unless pref root
          if (node.requiresUnlock && !contentUnlocked(node.content) && node !== this.prefRoot()) continue;
          const cell = inn.button(node.localizedName(), cachedContentIcon(node.content) ?? Icon.cancel, ICON_MED, () => {
            if (node === this.lastNode) return;
            this.rebuildTree(node);
            select.hide();
          }).marginLeft(12);
          const tb = cell.get() as TextButton;
          tb.setStyle(Styles.flatTogglet as TextButtonStyle);
          cell.checked(node === this.lastNode);
          cell.row();
        }
      });
    });
    select.addCloseButton();
    select.show();
  }
}

// ---------------------------------------------------------------------------
// Unlock feedback toasts — Java Control.java L161-175 (UnlockEvent listener,
// UI half) + HudFragment.showUnlock / showToast (HudFragment.java L744-872)
// ---------------------------------------------------------------------------

/**
 * These are HudFragment methods in Java (ui.hudfrag.showUnlock / showToast,
 * called from Control's UnlockEvent handler). They are implemented here
 * because (a) the W10 file-ownership matrix assigns hud.ts to other agents
 * and (b) importing hud.ts from this module would create a cycle
 * (hud.ts → ui.ts → dialogs-techtree.ts). The visuals use the exact
 * container idiom of hud.ts's HudFragment.showToast port, plus Java's
 * scheduleToast 3.5s spacing (HudFragment.java L728-738).
 *
 * Java's `!ui.hudfrag.shown` removal guard (L760) is approximated with the
 * menu check alone — the HUD can only be hidden via the C toggle in-game.
 */

/** Java HudFragment lastUnlockLayout — the live toast's icon-grid table. */
let lastUnlockLayout: Table | null = null;
/** Java HudFragment lastUnlockTable — the live toast's container. */
let lastUnlockTable: Table | null = null;
/** Java HudFragment lastToast (millis timestamp of the last shown toast). */
let lastToastAt = 0;

/**
 * Java HudFragment.scheduleToast (HudFragment.java L728-738): toasts are
 * spaced ≥3.5s apart — a toast arriving too soon is postponed by the
 * remaining time (and the next slot is reserved immediately).
 */
function scheduleToast(run: () => void): void {
  const duration = 3500;
  const since = performance.now() - lastToastAt;
  if (since > duration) {
    lastToastAt = performance.now();
    run();
  } else {
    setTimeout(run, duration - since);
    lastToastAt += duration;
  }
}

/**
 * Top slide-in toast container (the hud.ts showToastIcon idiom): Java
 * translates the container in over 1s, holds 2.5s, translates out over 1s —
 * the port approximates the slide with a life timer + final-second fade.
 */
function toastContainer(table: Table, lifeSecs: number, onRemove: () => void): Table {
  const container = new Table();
  container.setFillParent(true);
  container.top();
  container.touchable = 'disabled';
  let life = lifeSecs;
  container.update(() => {
    life -= Time.delta / 60;
    if (life <= 0 || state.isMenu) {
      container.remove();
      onRemove();
    } else if (life < 1) {
      container.color.a = life;
    }
  });
  container.add(table).padTop(10);
  Core.scene?.add(container);
  return container;
}

/**
 * Java HudFragment.showToast(icon, iconLarge, text) (HudFragment.java
 * L752-777) as called by Control.java L171: the node's content icon at
 * iconLarge (Vars.java L139: 8*5 = 40) + bundle "available" ("New research
 * available!"), wrapped to 280 and centered.
 */
function showAvailableToast(c: UnlockableContent): void {
  if (state.isMenu) return; // Java L753

  // Java L755: scheduleToast(() -> { sound; build; show; })
  scheduleToast(() => {
    getSound('uiNotify').play(); // Java L756 (Sounds.uiNotify.play(), vol 1 — W12-R5 D7)

    const table = new Table(Styles.button); // Java L758 (Tex.button)
    table.margin(12); // Java L764
    table.add(new Image(cachedContentIcon(c) ?? Icon.cancel)).pad(3).size(8 * 5); // Java L765-766
    const cell = table.add(bundleGet('available')).wrap().width(280); // Java L767
    (cell.get() as Label).setAlignment(Align.center, Align.center);
    table.pack();

    // Java L770-776: slide in 1s + delay 2.5s + slide out 1s = 4.5s total
    // (W12-R5 D9; the unlock toast below already used 4.5).
    toastContainer(table, 4.5, () => { /* no bookkeeping */ });
  });
}

/**
 * Java HudFragment.showUnlock(content) (HudFragment.java L785-872): the
 * "New content unlocked!" toast — content icon at 8*6 = 48 (pad 2) next to
 * the "@unlocked" text (bundle "unlocked"). Unlocks arriving while the toast
 * is still up accumulate icons in a 3-wide grid, capped at 8 elements after
 * which an Icon.add "and more" marker is shown instead (Java L832-871).
 */
function showUnlockToast(c: UnlockableContent): void {
  if (state.isMenu) return; // Java L788

  getSound('uiNotify').play(); // Java L790 — vol 1 (W12-R5 D7); played
  // immediately, before the schedule check (Java plays it outside scheduleToast)

  if (lastUnlockLayout !== null && lastUnlockTable !== null && lastUnlockTable.hasParent()) {
    // Java L832-871: append to the live toast's icon grid (immediate, not
    // scheduled).
    const col = 3; // Java L834: max column size
    const cap = col * col - 1; // Java L836: max elements minus the '+' slot
    const elements = [...lastUnlockLayout.getChildren()];
    const esize = elements.length;
    if (esize > cap) return; // Java L843: grid already full

    // Java L846: 48 / min(count+1, col)
    const size = 48 / Math.min(elements.length + 1, col);

    lastUnlockLayout.clearChildren();
    for (let i = 0; i < esize; i++) {
      lastUnlockLayout.add(elements[i]).size(size).pad(2);
      if (i % col === col - 1) lastUnlockLayout.row(); // Java L854-856
    }
    if (esize < cap) {
      // Java L857-861: new Image(content.uiIcon) + setScaling(Scaling.fit)
      // (W12-R5 D8 — the accumulate branch sets fit too, not just the toast)
      lastUnlockLayout.add(new Image(cachedContentIcon(c) ?? Icon.cancel, 'fit')).size(size).pad(2);
    } else {
      lastUnlockLayout.image(Icon.add).size(size).pad(2); // Java L867
    }
    lastUnlockLayout.pack(); // Java L870
  } else {
    // Java L793-831: scheduleToast(create the toast).
    scheduleToast(() => {
      const table = new Table(Styles.button); // Java L795 (Tex.button)
      table.margin(12); // Java L803

      const inTable = new Table();
      // Java L808-811: Image(content.uiIcon) + setScaling(Scaling.fit) — the
      // only toast that uses fit (arc Image default is stretch; W12-R5 D8).
      inTable.add(new Image(cachedContentIcon(c) ?? Icon.cancel, 'fit')).size(8 * 6).pad(2);

      table.add(inTable).padRight(8); // Java L814
      table.add(bundleGet('unlocked')); // Java L815 ("@unlocked")
      table.pack();

      // Java L770-776/L819-827: slide in, hold 2.5s, slide out.
      lastUnlockTable = toastContainer(table, 4.5, () => {
        lastUnlockTable = null;
        lastUnlockLayout = null;
      });
      lastUnlockLayout = inTable;
    });
  }
}

// Wire the unlock-toast UI half into the research event flow (Java
// Control.java L161-175 listener; game/research.ts UnlockEvent handler).
// Registered at module load — before initTechTree()/any UnlockEvent can fire.
setUnlockFeedback({
  showUnlock: showUnlockToast,
  showAvailable: showAvailableToast,
});

// ---------------------------------------------------------------------------
// Singleton + entry point
// ---------------------------------------------------------------------------

let researchDialogInstance: ResearchDialogImpl | null = null;

/** The ResearchDialog singleton (Java ui.research). */
export function researchDialog(): BaseDialog {
  if (researchDialogInstance === null) researchDialogInstance = new ResearchDialogImpl();
  return researchDialogInstance;
}

/**
 * Java ui.research.show() entry. `planetName` is the calling planet dialog's
 * planet (Java reads ui.planet.state.planet when the planet dialog is shown);
 * null → the campaign sector's planet, else the last browsed tree.
 */
export function showResearchDialog(planetName?: string | null): void {
  const dialog = researchDialog() as ResearchDialogImpl;
  dialog.pendingPlanetName = planetName ?? null;
  dialog.show();
}


