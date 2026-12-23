/**
 * Table + Cell — the heart of Mindustry UI.
 * Source: arc/arc-core/src/arc/scene/ui/layout/{Table,Cell,WidgetGroup,Stack}.java
 *
 * The two-pass layout algorithm is ported verbatim:
 *  1. computeSize(): per-column/row min+pref sizes from cell constraints
 *     (pref clamped to [min,max], colspan distribution, uniform sizing).
 *  2. layoutImpl(): columns/rows are sized between min and pref weighted by
 *     (pref-min) "grow"; extra space goes to expand-ed columns; cells are
 *     positioned with pad/space and aligned inside their box; fill() expands
 *     the element to the cell box.
 *
 * Coordinate system: y-down. Upstream arc computes elementY from the table
 * top and then flips (height - y - h) into its y-up space; here elementY is
 * used directly as the y-down position.
 */
import { Element, Group, Align } from './element';
import type { Scene } from './scene';
import type { Drawable } from './drawable';
import { Core } from '../../core';
import { Draw } from '../graphics/batch';
import type { SpriteBatch } from '../graphics/batch';
import { Scl, Vec2 } from '../util/math';
import { Color } from '../graphics/color';
// type-only widget imports (erased at runtime — no cycle with widgets.ts)
import type {
  Button, ButtonStyle, CheckBox, Image, ImageButton, ImageButtonStyle,
  ScrollPane, ScrollPaneStyle, Slider, TextField, TextButton, TextButtonStyle,
} from './widgets';

const unset = Number.NEGATIVE_INFINITY;

export type Cons<T> = (t: T) => void;

/** Arguments accepted by Table.add */
export type AddArg = Element | string | Drawable | null | Cons<Table>;

/**
 * Late-bound widget constructors — filled by installWidgetFactories() in
 * widgets.ts (one-way dependency: widgets -> table).
 */
export const widgetRegistry: {
  label: ((text: string) => Element) | null;
  image: ((drawable: Drawable) => Element) | null;
} = { label: null, image: null };

/** Minimal Button shape used by Cell helpers (avoids a circular import). */
interface ButtonLike {
  setChecked(checked: boolean): void;
  isChecked(): boolean;
}

/** arc.scene.ui.layout.Cell */
export class Cell<T extends Element = Element> {
  private static defaultsInstance: Cell | null = null;
  private static creating = false;
  static readonly unset = unset;

  // constraint fields (@internal — Table reads/writes during layout)
  minWidthV = unset;
  minHeightV = unset;
  maxWidthV = unset;
  maxHeightV = unset;
  padTopV = 0;
  padLeftV = 0;
  padBottomV = 0;
  padRightV = 0;
  /** extra outer spacing (libgdx TableLayout compat; arc has none) */
  spaceTopV = 0;
  spaceLeftV = 0;
  spaceBottomV = 0;
  spaceRightV = 0;
  fillXV = 0;
  fillYV = 0;
  alignV = 0;
  expandXV = 0;
  expandYV = 0;
  colspanV = 1;
  uniformXV = false;
  uniformYV = false;

  element: T | null = null;
  elementX = 0;
  elementY = 0;
  elementWidth = 0;
  elementHeight = 0;
  endRow = false;
  column = 0;
  /** row index of this cell (arc Cell has a package-private `row` field;
   *  renamed because `row()` is the public method) */
  rowIndex = 0;
  cellAboveIndex = -1;
  computedPadTop = 0;
  computedPadLeft = 0;
  computedPadBottom = 0;
  computedPadRight = 0;
  table: Table | null = null;

  constructor(table: Table | null = null) {
    this.table = table;
    const defaults = Cell.defaults();
    if (defaults != null && defaults !== this) this.set(defaults);
  }

  /** Global defaults applied to every new cell (Cell.defaults() in arc). */
  static defaults(): Cell | null {
    if (Cell.defaultsInstance == null && !Cell.creating) {
      Cell.creating = true;
      const d = new Cell(null);
      Cell.creating = false;
      d.minWidthV = unset; d.minHeightV = unset; d.maxWidthV = unset; d.maxHeightV = unset;
      d.padTopV = 0; d.padLeftV = 0; d.padBottomV = 0; d.padRightV = 0;
      d.spaceTopV = 0; d.spaceLeftV = 0; d.spaceBottomV = 0; d.spaceRightV = 0;
      d.fillXV = 0; d.fillYV = 0; d.alignV = 0; d.expandXV = 0; d.expandYV = 0;
      d.colspanV = 1; d.uniformXV = false; d.uniformYV = false;
      Cell.defaultsInstance = d;
    }
    return Cell.defaultsInstance;
  }

  setLayout(table: Table): void { this.table = table; }

  /** Sets the element in this cell, adding it to the table. */
  setElement<A extends Element>(newElement: A | null): Cell<A> {
    if (this.element !== newElement) {
      if (this.element != null) this.element.remove();
      this.element = newElement as T | null;
      if (newElement != null) this.table?.addChild(newElement);
    }
    return this as unknown as Cell<A>;
  }

  clearElement(): Cell<T> { return this.setElement(null) as unknown as Cell<T>; }

  with(c: (t: T) => void): Cell<T> {
    c(this.element as T);
    return this;
  }

  self(c: (cell: Cell<T>) => void): Cell<T> {
    c(this);
    return this;
  }

  get(): T {
    return this.element as T;
  }

  hasElement(): boolean { return this.element != null; }

  prefWidth(): number { return this.element == null ? 0 : this.element.getPrefWidth(); }
  prefHeight(): number { return this.element == null ? 0 : this.element.getPrefHeight(); }

  tooltip(text: string): Cell<T> {
    this.element?.tooltip(text);
    return this;
  }

  size(size: number): Cell<T>;
  size(width: number, height: number): Cell<T>;
  size(width: number, height?: number): Cell<T> {
    if (height === undefined) {
      this.minWidthV = this.minHeightV = this.maxWidthV = this.maxHeightV = this.scl(width);
    } else {
      this.minWidthV = this.maxWidthV = this.scl(width);
      this.minHeightV = this.maxHeightV = this.scl(height);
    }
    return this;
  }

  name(name: string): Cell<T> {
    (this.get() as Element).name = name;
    return this;
  }

  update(updater: (t: T) => void): Cell<T> {
    const t = this.get();
    if (t) (t as Element).update(() => updater(t));
    return this;
  }

  /** dynamic or static disabled state (buttons / disableables). */
  disabled(disabled: boolean | ((t: T) => boolean)): Cell<T> {
    const el = this.get() as unknown as { setDisabled?: (b: boolean) => void } | null;
    if (el != null && typeof el.setDisabled === 'function') {
      if (typeof disabled === 'boolean') el.setDisabled(disabled);
      else {
        const t = this.get();
        (this.get() as Element).update(() => el.setDisabled!(disabled(t)));
      }
    }
    return this;
  }

  scrollX(allowScrollX: boolean): Cell<T> {
    const el = this.element as unknown as { setScrollingDisabledX?: (b: boolean) => void } | null;
    el?.setScrollingDisabledX?.(!allowScrollX);
    return this;
  }

  scrollY(allowScrollY: boolean): Cell<T> {
    const el = this.element as unknown as { setScrollingDisabledY?: (b: boolean) => void } | null;
    el?.setScrollingDisabledY?.(!allowScrollY);
    return this;
  }

  touchable(touchable: import('./element').Touchable): Cell<T> {
    (this.get() as Element).touchable = touchable;
    return this;
  }

  visible(visible: boolean | (() => boolean)): Cell<T> {
    (this.get() as Element).setVisible(visible);
    return this;
  }

  scaling(scaling: import('./widgets').Scaling): Cell<T> {
    const el = this.element as unknown as { setScaling?: (s: import('./widgets').Scaling) => void } | null;
    el?.setScaling?.(scaling);
    return this;
  }

  valid(validator: (text: string) => boolean): Cell<T> {
    const el = this.element as unknown as { setValidator?: (v: (t: string) => boolean) => void } | null;
    el?.setValidator?.(validator);
    return this;
  }

  maxTextLength(length: number): Cell<T> {
    const el = this.element as unknown as { setMaxLength?: (n: number) => void } | null;
    el?.setMaxLength?.(length);
    return this;
  }

  wrap(wrapFit = false): Cell<T> {
    const el = this.element as unknown as { setWrap?: (w: boolean, fit?: boolean) => void } | null;
    el?.setWrap?.(true, wrapFit);
    return this;
  }

  ellipsis(ellipsis: boolean | string): Cell<T> {
    const el = this.element as unknown as { setEllipsis?: (e: boolean | string) => void } | null;
    el?.setEllipsis?.(ellipsis);
    return this;
  }

  labelAlign(label: number, line?: number): Cell<T> {
    const el = this.element as unknown as { setAlignment?: (l: number, li?: number) => void } | null;
    el?.setAlignment?.(label, line ?? label);
    return this;
  }

  group<N extends import('./widgets').Button>(group: import('./widgets').ButtonGroup<N>): Cell<T> {
    const el = this.element as unknown as ButtonLike | null;
    if (el != null && typeof el.setChecked === 'function') group.add(el as unknown as N);
    return this;
  }

  wrapLabel(toggle: boolean): Cell<T> {
    const el = this.element as unknown as { getLabel?: () => { setWrap: (b: boolean) => void } } | null;
    el?.getLabel?.().setWrap(toggle);
    return this;
  }

  checked(toggle: boolean | ((t: T) => boolean)): Cell<T> {
    const el = this.get() as unknown as ButtonLike | null;
    if (el != null && typeof el.setChecked === 'function') {
      if (typeof toggle === 'boolean') el.setChecked(toggle);
      else {
        const t = this.get();
        (this.get() as Element).update(() => el.setChecked(toggle(t)));
      }
    }
    return this;
  }

  fontScale(scale: number): Cell<T> {
    const el = this.element as unknown as { setFontScale?: (s: number) => void } | null;
    el?.setFontScale?.(scale);
    return this;
  }

  color(color: Color): Cell<T> {
    (this.get() as Element).setColor(color);
    return this;
  }

  margin(margin: number): Cell<T> {
    const el = this.get() as unknown as Table | null;
    if (el instanceof Table) el.margin(margin);
    return this;
  }

  marginTop(margin: number): Cell<T> {
    const el = this.get() as unknown as Table | null;
    if (el instanceof Table) el.marginTop(margin);
    return this;
  }

  marginBottom(margin: number): Cell<T> {
    const el = this.get() as unknown as Table | null;
    if (el instanceof Table) el.marginBottom(margin);
    return this;
  }

  marginLeft(margin: number): Cell<T> {
    const el = this.get() as unknown as Table | null;
    if (el instanceof Table) el.marginLeft(margin);
    return this;
  }

  marginRight(margin: number): Cell<T> {
    const el = this.get() as unknown as Table | null;
    if (el instanceof Table) el.marginRight(margin);
    return this;
  }

  width(width: number): Cell<T> {
    this.minWidthV = this.maxWidthV = this.scl(width);
    return this;
  }

  height(height: number): Cell<T> {
    this.minHeightV = this.maxHeightV = this.scl(height);
    return this;
  }

  minSize(size: number): Cell<T>;
  minSize(width: number, height: number): Cell<T>;
  minSize(width: number, height?: number): Cell<T> {
    if (height === undefined) {
      this.minWidthV = this.minHeightV = this.scl(width);
    } else {
      this.minWidthV = this.scl(width);
      this.minHeightV = this.scl(height);
    }
    return this;
  }

  /** accessor/getter overloads (arc: minWidth() / minWidth(value)) */
  minWidth(): number;
  minWidth(minWidth: number): Cell<T>;
  minWidth(minWidth?: number): number | Cell<T> {
    if (minWidth === undefined) return this.minWidthV === unset ? (this.element == null ? 0 : this.element.getMinWidth()) : this.minWidthV;
    this.minWidthV = this.scl(minWidth);
    return this;
  }

  minHeight(): number;
  minHeight(minHeight: number): Cell<T>;
  minHeight(minHeight?: number): number | Cell<T> {
    if (minHeight === undefined) return this.minHeightV === unset ? (this.element == null ? 0 : this.element.getMinHeight()) : this.minHeightV;
    this.minHeightV = this.scl(minHeight);
    return this;
  }

  maxWidth(): number;
  maxWidth(maxWidth: number): Cell<T>;
  maxWidth(maxWidth?: number): number | Cell<T> {
    if (maxWidth === undefined) return this.maxWidthV === unset ? (this.element == null ? 0 : this.element.getMaxWidth()) : this.maxWidthV;
    this.maxWidthV = this.scl(maxWidth);
    return this;
  }

  maxHeight(): number;
  maxHeight(maxHeight: number): Cell<T>;
  maxHeight(maxHeight?: number): number | Cell<T> {
    if (maxHeight === undefined) return this.maxHeightV === unset ? (this.element == null ? 0 : this.element.getMaxHeight()) : this.maxHeightV;
    this.maxHeightV = this.scl(maxHeight);
    return this;
  }

  maxSize(size: number): Cell<T>;
  maxSize(width: number, height: number): Cell<T>;
  maxSize(width: number, height?: number): Cell<T> {
    if (height === undefined) {
      this.maxWidthV = this.maxHeightV = this.scl(width);
    } else {
      this.maxWidthV = this.scl(width);
      this.maxHeightV = this.scl(height);
    }
    return this;
  }

  pad(pad: number): Cell<T>;
  pad(top: number, left: number, bottom: number, right: number): Cell<T>;
  pad(top: number, left?: number, bottom?: number, right?: number): Cell<T> {
    if (left === undefined || bottom === undefined || right === undefined) {
      this.padTopV = this.padLeftV = this.padBottomV = this.padRightV = this.scl(top);
    } else {
      this.padTopV = this.scl(top);
      this.padLeftV = this.scl(left);
      this.padBottomV = this.scl(bottom);
      this.padRightV = this.scl(right);
    }
    return this;
  }

  padTop(padTop: number): Cell<T> { this.padTopV = this.scl(padTop); return this; }
  padLeft(padLeft: number): Cell<T> { this.padLeftV = this.scl(padLeft); return this; }
  padBottom(padBottom: number): Cell<T> { this.padBottomV = this.scl(padBottom); return this; }
  padRight(padRight: number): Cell<T> { this.padRightV = this.scl(padRight); return this; }

  space(space: number): Cell<T>;
  space(top: number, left: number, bottom: number, right: number): Cell<T>;
  space(top: number, left?: number, bottom?: number, right?: number): Cell<T> {
    if (left === undefined || bottom === undefined || right === undefined) {
      this.spaceTopV = this.spaceLeftV = this.spaceBottomV = this.spaceRightV = this.scl(top);
    } else {
      this.spaceTopV = this.scl(top);
      this.spaceLeftV = this.scl(left);
      this.spaceBottomV = this.scl(bottom);
      this.spaceRightV = this.scl(right);
    }
    return this;
  }

  spaceTop(v: number): Cell<T> { this.spaceTopV = this.scl(v); return this; }
  spaceLeft(v: number): Cell<T> { this.spaceLeftV = this.scl(v); return this; }
  spaceBottom(v: number): Cell<T> { this.spaceBottomV = this.scl(v); return this; }
  spaceRight(v: number): Cell<T> { this.spaceRightV = this.scl(v); return this; }

  fill(): Cell<T>;
  fill(x: boolean, y: boolean): Cell<T>;
  fill(x: number, y: number): Cell<T>;
  fill(fill: boolean): Cell<T>;
  fill(): Cell<T>;
  fill(x?: boolean | number, y?: boolean | number): Cell<T> {
    if (x === undefined) { this.fillXV = 1; this.fillYV = 1; }
    else if (typeof x === 'boolean' && y === undefined) {
      this.fillXV = x ? 1 : 0; this.fillYV = x ? 1 : 0;
    } else {
      this.fillXV = typeof x === 'boolean' ? (x ? 1 : 0) : x;
      this.fillYV = typeof y === 'boolean' ? (y ? 1 : 0) : (y ?? 0);
    }
    return this;
  }

  fillX(): Cell<T> { this.fillXV = 1; return this; }
  fillY(): Cell<T> { this.fillYV = 1; return this; }

  align(align: number): Cell<T> { this.alignV = align; return this; }
  center(): Cell<T> { this.alignV = Align.center; return this; }
  top(): Cell<T> { this.alignV = (this.alignV | Align.top) & ~Align.bottom; return this; }
  left(): Cell<T> { this.alignV = (this.alignV | Align.left) & ~Align.right; return this; }
  bottom(): Cell<T> { this.alignV = (this.alignV | Align.bottom) & ~Align.top; return this; }
  right(): Cell<T> { this.alignV = (this.alignV | Align.right) & ~Align.left; return this; }

  grow(): Cell<T> { this.expandXV = 1; this.expandYV = 1; this.fillXV = 1; this.fillYV = 1; return this; }
  growX(): Cell<T> { this.expandXV = 1; this.fillXV = 1; return this; }
  growY(): Cell<T> { this.expandYV = 1; this.fillYV = 1; return this; }
  expand(): Cell<T>;
  expand(x: number, y: number): Cell<T>;
  expand(x: boolean, y: boolean): Cell<T>;
  expand(x?: number | boolean, y?: number | boolean): Cell<T> {
    if (x === undefined && y === undefined) {
      this.expandXV = 1;
      this.expandYV = 1;
    } else {
      this.expandXV = typeof x === 'boolean' ? (x ? 1 : 0) : (x ?? 0);
      this.expandYV = typeof y === 'boolean' ? (y ? 1 : 0) : (y ?? 0);
    }
    return this;
  }
  expandX(): Cell<T> { this.expandXV = 1; return this; }
  expandY(): Cell<T> { this.expandYV = 1; return this; }

  colspan(colspan: number): Cell<T> { this.colspanV = colspan; return this; }

  uniform(): Cell<T>;
  uniform(x: boolean, y: boolean): Cell<T>;
  uniform(x?: boolean, y?: boolean): Cell<T> {
    if (x === undefined && y === undefined) {
      this.uniformXV = true;
      this.uniformYV = true;
    } else {
      this.uniformXV = x ?? false;
      this.uniformYV = y ?? false;
    }
    return this;
  }
  uniformX(): Cell<T> { this.uniformXV = true; return this; }
  uniformY(): Cell<T> { this.uniformYV = true; return this; }

  setBounds(x: number, y: number, width: number, height: number): void {
    this.elementX = x;
    this.elementY = y;
    this.elementWidth = width;
    this.elementHeight = height;
  }

  getActorX(): number { return this.elementX; }
  getActorY(): number { return this.elementY; }
  getActorWidth(): number { return this.elementWidth; }
  getActorHeight(): number { return this.elementHeight; }

  isEndRow(): boolean { return this.endRow; }

  row(): void { this.table?.row(); }

  getTable(): Table | null { return this.table; }

  /** Sets all constraint fields to their defaults. */
  clear(): void {
    this.minWidthV = unset;
    this.minHeightV = unset;
    this.maxWidthV = unset;
    this.maxHeightV = unset;
    this.padTopV = 0;
    this.padLeftV = 0;
    this.padBottomV = 0;
    this.padRightV = 0;
    this.spaceTopV = 0;
    this.spaceLeftV = 0;
    this.spaceBottomV = 0;
    this.spaceRightV = 0;
    this.fillXV = 0;
    this.fillYV = 0;
    this.alignV = 0;
    this.expandXV = 0;
    this.expandYV = 0;
    this.colspanV = 1;
    this.uniformXV = false;
    this.uniformYV = false;
  }

  scl(value: number): number { return Scl.sclx(value); }

  set(cell: Cell): Cell<T> {
    this.minWidthV = cell.minWidthV;
    this.minHeightV = cell.minHeightV;
    this.maxWidthV = cell.maxWidthV;
    this.maxHeightV = cell.maxHeightV;
    this.padTopV = cell.padTopV;
    this.padLeftV = cell.padLeftV;
    this.padBottomV = cell.padBottomV;
    this.padRightV = cell.padRightV;
    this.spaceTopV = cell.spaceTopV;
    this.spaceLeftV = cell.spaceLeftV;
    this.spaceBottomV = cell.spaceBottomV;
    this.spaceRightV = cell.spaceRightV;
    this.fillXV = cell.fillXV;
    this.fillYV = cell.fillYV;
    this.alignV = cell.alignV;
    this.expandXV = cell.expandXV;
    this.expandYV = cell.expandYV;
    this.colspanV = cell.colspanV;
    this.uniformXV = cell.uniformXV;
    this.uniformYV = cell.uniformYV;
    return this;
  }

  toString(): string {
    return this.element != null ? this.element.toString() : 'Cell';
  }
}

/** arc.scene.ui.layout.WidgetGroup — a Group participating in layout. */
export class WidgetGroup extends Group {
  getMinWidth(): number { return this.getPrefWidth(); }
  getMinHeight(): number { return this.getPrefHeight(); }

  /**
   * arc: guard, set the flag, then recurse over children (children invalidate
   * themselves when re-enabled — plain Element.setLayoutEnabled does that).
   * Uses the Element-level flag so validate() honors it (1:1 with the single
   * `layoutEnabled` field in Java).
   */
  setLayoutEnabled(enabled: boolean): void {
    if (this.layoutEnabledFlag === enabled) return;
    this.layoutEnabledFlag = enabled;
    if (enabled) this.invalidateHierarchy(); // arc Element.setLayoutEnabled
    for (const child of this.children) child.setLayoutEnabled(enabled);
  }

  isLayoutEnabled(): boolean { return this.layoutEnabledFlag; }

  protected childrenChanged(): void { this.invalidateHierarchy(); }

  protected sizeChanged(): void { this.invalidate(); }

  pack(): void {
    this.setSize(this.getPrefWidth(), this.getPrefHeight());
    this.validate();
    if (this.needsLayout()) {
      this.setSize(this.getPrefWidth(), this.getPrefHeight());
      this.validate();
    }
  }

  draw(batch: SpriteBatch): void {
    this.validate();
    super.draw(batch);
  }
}

/** arc.scene.ui.layout.Stack — layers children on top of each other. */
export class Stack extends WidgetGroup {
  constructor(...actors: Element[]) {
    super();
    // Java Stack.java L42-46 no-arg ctor: setTransform(false) (Group default,
    // explicit), initial 150x150 size, and — critically — touchable =
    // childrenOnly: a Stack itself is transparent to hits, so clicks on empty
    // stack areas fall through to elements BELOW the stack (without this the
    // stack swallowed them, diverging from Java hit-testing).
    this.setTransform(false);
    this.setWidth(150);
    this.setHeight(150);
    this.touchable = 'childrenOnly';
    for (const a of actors) this.addChild(a);
  }

  /** arc Stack.add(actor) — adds and invalidates. */
  add(actor: Element): void {
    this.addChild(actor);
    this.invalidate();
  }

  addChild(actor: Element): void {
    super.addChild(actor);
    this.invalidate();
  }

  layout(): void {
    for (const child of this.children) {
      child.setBounds(0, 0, this.getWidth(), this.getHeight());
      if (child instanceof WidgetGroup) (child as WidgetGroup).validate();
    }
  }

  getMinWidth(): number {
    let w = 0;
    for (const child of this.children) w = Math.max(w, child.getMinWidth());
    return w;
  }

  getMinHeight(): number {
    let h = 0;
    for (const child of this.children) h = Math.max(h, child.getMinHeight());
    return h;
  }

  getPrefWidth(): number {
    let w = 0;
    for (const child of this.children) w = Math.max(w, child.getPrefWidth());
    return w;
  }

  getPrefHeight(): number {
    let h = 0;
    for (const child of this.children) h = Math.max(h, child.getPrefHeight());
    return h;
  }
}

/** arc.scene.ui.layout.Spacer — reserves space with dynamic size. */
export class Spacer extends Element {
  constructor(private widthProv: () => number, private heightProv: () => number) {
    super();
  }
  getPrefWidth(): number { return this.widthProv(); }
  getPrefHeight(): number { return this.heightProv(); }
}

/**
 * arc.scene.ui.layout.Table.
 * Default touchable is childrenOnly (children receive events, the table
 * itself is transparent to hits).
 */
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging -- widget factory methods are declared in the interface below and installed on the prototype by widgets.ts
export class Table extends WidgetGroup {
  /** Default background applied to every new Table. */
  static defaultBackground: Drawable | null = null;

  readonly cells: Cell[] = [];
  protected readonly cellDefaults: Cell;

  marginTopV = unset;
  marginLeftV = unset;
  marginBotV = unset;
  marginRightV = unset;
  /** alignment of the logical table within the actor (field; use align()) */
  alignV: number = Align.center;
  backgroundD: Drawable | null = null;
  round = true;

  protected columns = 0;
  protected rows = 0;
  protected implicitEndRow = false;
  protected rowDefaults: Cell | null = null;
  protected sizeInvalid = true;
  protected columnMinWidth: number[] = [];
  protected rowMinHeight: number[] = [];
  protected columnPrefWidth: number[] = [];
  protected rowPrefHeight: number[] = [];
  protected tableMinWidth = 0;
  protected tableMinHeight = 0;
  protected tablePrefWidth = 0;
  protected tablePrefHeight = 0;
  protected columnWidth: number[] = [];
  protected rowHeight: number[] = [];
  protected expandWidth: number[] = [];
  protected expandHeight: number[] = [];
  protected clip = false;

  constructor(background?: Drawable | null | Cons<Table>) {
    super();
    this.touchable = 'childrenOnly';
    this.cellDefaults = new Cell(this);
    if (typeof background === 'function') {
      background(this);
    } else if (background) {
      this.background(background);
    } else if (Table.defaultBackground != null) {
      this.background(Table.defaultBackground);
    }
  }

  /** Adds and fills a new table within this one (arc Table.fill()). */
  fillNew(): Table {
    const table = new Table();
    table.setFillParent(true);
    this.add(table);
    return table;
  }

  draw(batch: SpriteBatch): void {
    this.validate();
    if (this.isTransform()) {
      // arc Table.draw transform branch: children are drawn in this table's
      // local space under a pushed batch transform; the background is drawn
      // at the local origin.
      this.applyTransform(batch);
      this.drawBackground(batch, 0, 0);
      if (this.clip) {
        const padLeft = this.getMarginLeft();
        const padTop = this.getMarginTop();
        const w = this.getWidth() - padLeft - this.getMarginRight();
        const h = this.getHeight() - padTop - this.getMarginBottom();
        if (this.clipBegin(padLeft, padTop, w, h)) {
          this.drawChildren(batch);
          this.clipEnd();
        }
      } else {
        this.drawChildren(batch);
      }
      this.resetTransform(batch);
    } else {
      this.drawBackground(batch, this.x, this.y);
      this.drawChildren(batch);
    }
  }

  protected drawBackground(batch: SpriteBatch, x: number, y: number): void {
    if (this.backgroundD == null) return;
    const prev = Draw.getColor();
    Draw.color(this.color.r, this.color.g, this.color.b, this.color.a * this.parentAlpha);
    this.backgroundD.draw(batch, x, y, this.width, this.height);
    Draw.color(prev);
  }

  background(d: Drawable | null): Table {
    this.setBackground(d);
    return this;
  }

  getBackground(): Drawable | null { return this.backgroundD; }

  setBackground(background: Drawable | null): void {
    if (this.backgroundD === background) return;
    const padTopOld = this.getMarginTop(), padLeftOld = this.getMarginLeft(),
      padBottomOld = this.getMarginBottom(), padRightOld = this.getMarginRight();
    this.backgroundD = background;
    const padTopNew = this.getMarginTop(), padLeftNew = this.getMarginLeft(),
      padBottomNew = this.getMarginBottom(), padRightNew = this.getMarginRight();
    if (padTopOld + padBottomOld !== padTopNew + padBottomNew || padLeftOld + padRightOld !== padLeftNew + padRightNew) {
      this.invalidateHierarchy();
    } else if (padTopOld !== padTopNew || padLeftOld !== padLeftNew || padBottomOld !== padBottomNew || padRightOld !== padRightNew) {
      this.invalidate();
    }
  }

  hit(x: number, y: number, touchable: boolean): Element | null {
    if (this.clip) {
      if (touchable && this.touchable === 'disabled') return null;
      if (x < 0 || x >= this.getWidth() || y < 0 || y >= this.getHeight()) return null;
    }
    return super.hit(x, y, touchable);
  }

  getClip(): boolean { return this.clip; }

  /**
   * Causes the contents to be clipped if they exceed the table element's
   * bounds. Enabling clipping sets transform to true (arc: setClip also
   * calls setTransform(enabled)).
   */
  setClip(enabled: boolean): void {
    this.clip = enabled;
    this.setTransform(enabled);
    this.invalidate();
  }

  invalidate(): void {
    this.sizeInvalid = true;
    super.invalidate();
  }

  /**
   * Adds a new cell. Arguments: an Element (cell wraps it), a string (label),
   * a Drawable (image), null (spacing cell) or a cons (nested table).
   * One cell per argument; returns the LAST cell.
   */
  add(): Cell<Element>;
  add<T extends Element>(element: T | null): Cell<T>;
  add(...args: AddArg[]): Cell<Element>;
  add(...args: AddArg[]): Cell<Element> {
    let last: Cell<Element> | null = null;
    if (args.length === 0) args = [null];
    for (const arg of args) {
      let element: Element | null = null;
      if (arg == null) {
        element = null;
      } else if (typeof arg === 'string') {
        element = widgetRegistry.label ? widgetRegistry.label(arg) : null;
      } else if (typeof arg === 'function') {
        const t = new Table();
        (arg as Cons<Table>)(t);
        element = t;
      } else if (arg instanceof Element) {
        element = arg;
      } else {
        element = widgetRegistry.image ? widgetRegistry.image(arg as Drawable) : null;
      }
      last = this.addCellInternal(element);
    }
    return last!;
  }

  private addCellInternal<T extends Element>(element: T | null): Cell<T> {
    const cell = new Cell(this);
    cell.element = element;

    // The row was ended for layout, not by the user, so revert it.
    if (this.implicitEndRow) {
      this.implicitEndRow = false;
      this.rows--;
      this.cells[this.cells.length - 1].endRow = false;
    }

    const cellCount = this.cells.length;
    if (cellCount > 0) {
      const lastCell = this.cells[cellCount - 1];
      if (!lastCell.endRow) {
        cell.column = lastCell.column + lastCell.colspanV;
        cell.rowIndex = lastCell.rowIndex;
      } else {
        cell.column = 0;
        cell.rowIndex = lastCell.rowIndex + 1;
      }
      // Set the index of the cell above.
      if (cell.rowIndex > 0) {
        outer:
        for (let i = cellCount - 1; i >= 0; i--) {
          const other = this.cells[i];
          for (let column = other.column, nn = column + other.colspanV; column < nn; column++) {
            if (column === cell.column) {
              cell.cellAboveIndex = i;
              break outer;
            }
          }
        }
      }
    } else {
      cell.column = 0;
      cell.rowIndex = 0;
    }
    this.cells.push(cell);

    // NOTE (1:1 with arc): row() creates rowDefaults but arc's add() never
    // applies them — applying them here would clobber table defaults() for
    // every cell after a row() (verified against Table.java: rowDefaults is
    // only freed/reassigned in row()/clearChildren()).
    cell.set(this.cellDefaults);

    if (element != null) this.addChild(element);

    return cell as unknown as Cell<T>;
  }

  /** Nested table builder (Mindustry: table.table(t => {...})). */
  table(cons: Cons<Table>): Cell<Table>;
  table(background?: Drawable | null): Cell<Table>;
  table(background: Drawable | null | undefined, cons?: Cons<Table>): Cell<Table>;
  table(backgroundOrCons?: Drawable | null | Cons<Table>, cons?: Cons<Table>): Cell<Table> {
    let bg: Drawable | null = null;
    let c: Cons<Table> | undefined;
    if (typeof backgroundOrCons === 'function') c = backgroundOrCons as Cons<Table>;
    else if (backgroundOrCons != null) bg = backgroundOrCons;
    if (cons != null) c = cons;
    const t = new Table(bg);
    if (c != null) c(t);
    return this.add(t);
  }

  /** Adds a cell with a label built by the provider, refreshed every frame. */
  label(textProv: () => string): Cell<Element> {
    const cell = this.add('');
    const setText = (l: Element, t: string) => (l as unknown as { setText(s: string): void }).setText(t);
    setText(cell.get(), textProv());
    cell.get().update(() => setText(cell.get(), textProv()));
    return cell;
  }

  labelWrap(text: string): Cell<Element> {
    const cell = this.add(text);
    (cell.get() as unknown as { setWrap(w: boolean, fit?: boolean): void }).setWrap(true);
    return cell;
  }

  /** Adds a cell without an element (arc add()). */
  addEmpty(): Cell<Element> {
    return this.add(null as unknown as Element);
  }

  /** Adds cells wrapping elements in a Stack. */
  stack(...elements: (Element | null)[]): Cell<Stack> {
    const stack = new Stack();
    for (const e of elements) {
      if (e != null) stack.addChild(e);
    }
    return this.add(stack);
  }

  spacer(width: number, height: number): Cell<Spacer> {
    return this.add(new Spacer(() => width, () => height));
  }

  spacerX(width: number): Cell<Spacer> {
    return this.add(new Spacer(() => width, () => 0));
  }

  spacerY(height: number): Cell<Spacer> {
    return this.add(new Spacer(() => 0, () => height));
  }

  /** Adds a cell that draws a custom rect (arc Table.rect). */
  rect(draw: (batch: SpriteBatch, x: number, y: number, width: number, height: number) => void): Cell<Element> {
    class RectElement extends Element {
      draw(batch: SpriteBatch): void {
        draw(batch, this.x, this.y, this.getWidth(), this.getHeight());
      }
    }
    return this.add(new RectElement());
  }

  removeChild(actor: Element): boolean;
  removeChild(actor: Element, unfocus: boolean): boolean;
  removeChild(actor: Element, unfocus?: boolean): boolean {
    if (!super.removeChild(actor, unfocus !== false)) return false;
    const cell = this.getCell(actor);
    if (cell != null) cell.element = null;
    return true;
  }

  /** Removes all actors and cells from the table. */
  clearChildren(): void {
    for (let i = this.cells.length - 1; i >= 0; i--) {
      const cell = this.cells[i];
      if (cell.element != null) cell.element.remove();
    }
    this.cells.length = 0;
    this.rows = 0;
    this.columns = 0;
    this.rowDefaults = null;
    this.implicitEndRow = false;
    super.clearChildren();
  }

  /** Removes everything and resets all table/cell defaults. */
  reset(): void {
    this.clearChildren();
    this.marginTopV = unset;
    this.marginLeftV = unset;
    this.marginBotV = unset;
    this.marginRightV = unset;
    this.alignV = Align.center;
    this.cellDefaults.clear();
  }

  /** Indicates subsequent cells go on a new row. */
  row(): Table {
    if (this.cells.length > 0) {
      if (!this.implicitEndRow) this.endRow();
      this.invalidate();
    }
    this.implicitEndRow = false;
    this.rowDefaults = new Cell(null);
    this.rowDefaults.clear();
    return this;
  }

  private endRow(): void {
    let rowColumns = 0;
    for (let i = this.cells.length - 1; i >= 0; i--) {
      const cell = this.cells[i];
      if (cell.endRow) break;
      rowColumns += cell.colspanV;
    }
    this.columns = Math.max(this.columns, rowColumns);
    this.rows++;
    this.cells[this.cells.length - 1].endRow = true;
  }

  /** Cell for the specified element, or null. */
  getCell<T extends Element = Element>(actor: Element): Cell<T> | null {
    for (const c of this.cells) {
      if (c.element === actor) return c as unknown as Cell<T>;
    }
    return null;
  }

  getCells(): Cell[] { return this.cells; }

  getPrefWidth(): number {
    if (this.sizeInvalid) this.computeSize();
    const width = this.tablePrefWidth;
    if (this.backgroundD != null) return Math.max(width, this.backgroundD.getMinWidth());
    return width;
  }

  getPrefHeight(): number {
    if (this.sizeInvalid) this.computeSize();
    const height = this.tablePrefHeight;
    if (this.backgroundD != null) return Math.max(height, this.backgroundD.getMinHeight());
    return height;
  }

  getMinWidth(): number {
    if (this.sizeInvalid) this.computeSize();
    return this.tableMinWidth;
  }

  getMinHeight(): number {
    if (this.sizeInvalid) this.computeSize();
    return this.tableMinHeight;
  }

  /** The cell values used as defaults for all cells. */
  defaults(): Cell { return this.cellDefaults; }

  margin(top: number, left: number, bottom: number, right: number): Table;
  margin(pad: number): Table;
  margin(top: number, left?: number, bottom?: number, right?: number): Table {
    if (left === undefined || bottom === undefined || right === undefined) {
      this.marginTopV = this.marginLeftV = this.marginBotV = this.marginRightV = Scl.sclx(top);
    } else {
      this.marginTopV = Scl.sclx(top);
      this.marginLeftV = Scl.sclx(left);
      this.marginBotV = Scl.sclx(bottom);
      this.marginRightV = Scl.sclx(right);
    }
    this.sizeInvalid = true;
    return this;
  }

  marginTop(padTop: number): Table { this.marginTopV = Scl.sclx(padTop); this.sizeInvalid = true; return this; }
  marginLeft(padLeft: number): Table { this.marginLeftV = Scl.sclx(padLeft); this.sizeInvalid = true; return this; }
  marginBottom(padBottom: number): Table { this.marginBotV = Scl.sclx(padBottom); this.sizeInvalid = true; return this; }
  marginRight(padRight: number): Table { this.marginRightV = Scl.sclx(padRight); this.sizeInvalid = true; return this; }

  /** table-level padding aliases (arc margin; Mindustry also calls pad) */
  pad(pad: number): Table { return this.margin(pad); }
  padTop(v: number): Table { return this.marginTop(v); }
  padBottom(v: number): Table { return this.marginBottom(v); }
  padLeft(v: number): Table { return this.marginLeft(v); }
  padRight(v: number): Table { return this.marginRight(v); }

  /** Alignment of the logical table within the actor. */
  align(align: number): Table { this.alignV = align; return this; }
  center(): Table { this.alignV = Align.center; return this; }
  top(): Table { this.alignV |= Align.top; this.alignV &= ~Align.bottom; return this; }
  left(): Table { this.alignV |= Align.left; this.alignV &= ~Align.right; return this; }
  bottom(): Table { this.alignV |= Align.bottom; this.alignV &= ~Align.top; return this; }
  right(): Table { this.alignV |= Align.right; this.alignV &= ~Align.left; return this; }

  getMarginTop(): number {
    return this.marginTopV !== unset ? this.marginTopV : this.backgroundD == null ? 0 : this.backgroundD.getTopHeight();
  }

  getMarginLeft(): number {
    return this.marginLeftV !== unset ? this.marginLeftV : this.backgroundD == null ? 0 : this.backgroundD.getLeftWidth();
  }

  getMarginBottom(): number {
    return this.marginBotV !== unset ? this.marginBotV : this.backgroundD == null ? 0 : this.backgroundD.getBottomHeight();
  }

  getMarginRight(): number {
    return this.marginRightV !== unset ? this.marginRightV : this.backgroundD == null ? 0 : this.backgroundD.getRightWidth();
  }

  getAlign(): number { return this.alignV; }

  /** Row index for the y coordinate (0 = top of table), or -1 if no cells. */
  getRow(y: number): number {
    const cells = this.cells;
    if (cells.length === 0) return -1;
    if (cells.length === 1) return 0;
    let row = 0;
    y += this.getMarginTop();
    let i = 0;
    const n = cells.length;
    while (i < n) {
      const c = cells[i++];
      if (c.elementY + c.computedPadTop < y) break;
      if (c.endRow) row++;
    }
    return row;
  }

  setRound(round: boolean): void { this.round = round; }

  getRows(): number { return this.rows; }
  getColumns(): number { return this.columns; }

  getRowHeight(rowIndex: number): number { return this.rowHeight[rowIndex]; }
  getColumnWidth(columnIndex: number): number { return this.columnWidth[columnIndex]; }

  private ensureSize(array: number[], size: number): number[] {
    if (array.length < size) return new Array(size).fill(0);
    array.fill(0);
    return array;
  }

  layout(): void {
    const width = this.getWidth();
    const height = this.getHeight();

    this.layoutImpl(0, 0, width, height);

    const cells = this.cells;
    if (this.round) {
      for (const c of cells) {
        const actorWidth = Math.round(c.elementWidth);
        const actorHeight = Math.round(c.elementHeight);
        const actorX = Math.round(c.elementX);
        const actorY = Math.round(c.elementY);
        c.setBounds(actorX, actorY, actorWidth, actorHeight);
        const actor = c.element;
        if (actor != null) actor.setBounds(actorX, actorY, actorWidth, actorHeight);
      }
    } else {
      for (const c of cells) {
        const actor = c.element;
        if (actor != null) actor.setBounds(c.elementX, c.elementY, c.elementWidth, c.elementHeight);
      }
    }
    // Validate children separately from sizing so actors without a cell are
    // also validated.
    for (const child of this.children) child.validate();
  }

  protected computeSize(): void {
    this.sizeInvalid = false;

    const cells = this.cells;
    const cellCount = cells.length;

    // Implicitly end the row for layout purposes.
    if (cellCount > 0 && !cells[cellCount - 1].endRow) {
      this.endRow();
      this.implicitEndRow = true;
    }

    const columns = this.columns, rows = this.rows;
    this.columnMinWidth = this.ensureSize(this.columnMinWidth, columns);
    this.rowMinHeight = this.ensureSize(this.rowMinHeight, rows);
    this.columnPrefWidth = this.ensureSize(this.columnPrefWidth, columns);
    this.rowPrefHeight = this.ensureSize(this.rowPrefHeight, rows);
    this.columnWidth = this.ensureSize(this.columnWidth, columns);
    this.rowHeight = this.ensureSize(this.rowHeight, rows);
    this.expandWidth = this.ensureSize(this.expandWidth, columns);
    this.expandHeight = this.ensureSize(this.expandHeight, rows);

    for (let i = 0; i < cellCount; i++) {
      const c = cells[i];
      const column = c.column, row = c.rowIndex, colspan = c.colspanV;

      // Collect rows that expand and colspan=1 columns that expand.
      if (c.expandYV !== 0 && this.expandHeight[row] === 0) this.expandHeight[row] = c.expandYV;
      if (colspan === 1 && c.expandXV !== 0 && this.expandWidth[column] === 0) this.expandWidth[column] = c.expandXV;

      // Compute padding for cells.
      c.computedPadLeft = c.padLeftV + c.spaceLeftV;
      c.computedPadTop = c.padTopV + c.spaceTopV;
      c.computedPadRight = c.padRightV + c.spaceRightV;
      c.computedPadBottom = c.padBottomV + c.spaceBottomV;

      // Determine minimum and preferred cell sizes.
      let prefWidth = c.prefWidth();
      let prefHeight = c.prefHeight();
      const minWidth = c.minWidth();
      const minHeight = c.minHeight();
      const maxWidth = c.maxWidth();
      const maxHeight = c.maxHeight();
      if (prefWidth < minWidth) prefWidth = minWidth;
      if (prefHeight < minHeight) prefHeight = minHeight;
      if (maxWidth > 0 && prefWidth > maxWidth) prefWidth = maxWidth;
      if (maxHeight > 0 && prefHeight > maxHeight) prefHeight = maxHeight;

      if (colspan === 1) {
        const hpadding = c.computedPadLeft + c.computedPadRight;
        this.columnPrefWidth[column] = Math.max(this.columnPrefWidth[column], prefWidth + hpadding);
        this.columnMinWidth[column] = Math.max(this.columnMinWidth[column], minWidth + hpadding);
      }
      const vpadding = c.computedPadTop + c.computedPadBottom;
      this.rowPrefHeight[row] = Math.max(this.rowPrefHeight[row], prefHeight + vpadding);
      this.rowMinHeight[row] = Math.max(this.rowMinHeight[row], minHeight + vpadding);
    }

    let uniformMinWidth = 0, uniformMinHeight = 0;
    let uniformPrefWidth = 0, uniformPrefHeight = 0;
    for (let i = 0; i < cellCount; i++) {
      const c = cells[i];
      const column = c.column;

      // Colspan with expand expands all spanned columns if none of them have
      // expand themselves.
      const expandX = c.expandXV;
      if (expandX !== 0) {
        const nn = column + c.colspanV;
        let has = false;
        for (let ii = column; ii < nn; ii++) {
          if (this.expandWidth[ii] !== 0) { has = true; break; }
        }
        if (!has) {
          for (let ii = column; ii < nn; ii++) this.expandWidth[ii] = expandX;
        }
      }

      // Collect uniform sizes.
      if (c.uniformXV && c.colspanV === 1) {
        const hpadding = c.computedPadLeft + c.computedPadRight;
        uniformMinWidth = Math.max(uniformMinWidth, this.columnMinWidth[column] - hpadding);
        uniformPrefWidth = Math.max(uniformPrefWidth, this.columnPrefWidth[column] - hpadding);
      }
      if (c.uniformYV) {
        const vpadding = c.computedPadTop + c.computedPadBottom;
        uniformMinHeight = Math.max(uniformMinHeight, this.rowMinHeight[c.rowIndex] - vpadding);
        uniformPrefHeight = Math.max(uniformPrefHeight, this.rowPrefHeight[c.rowIndex] - vpadding);
      }
    }

    // Size uniform cells to the same width/height.
    if (uniformPrefWidth > 0 || uniformPrefHeight > 0) {
      for (let i = 0; i < cellCount; i++) {
        const c = cells[i];
        if (uniformPrefWidth > 0 && c.uniformXV && c.colspanV === 1) {
          const hpadding = c.computedPadLeft + c.computedPadRight;
          this.columnMinWidth[c.column] = uniformMinWidth + hpadding;
          this.columnPrefWidth[c.column] = uniformPrefWidth + hpadding;
        }
        if (uniformPrefHeight > 0 && c.uniformYV) {
          const vpadding = c.computedPadTop + c.computedPadBottom;
          this.rowMinHeight[c.rowIndex] = uniformMinHeight + vpadding;
          this.rowPrefHeight[c.rowIndex] = uniformPrefHeight + vpadding;
        }
      }
    }

    // Distribute additional min/pref width added by colspan cells.
    for (let i = 0; i < cellCount; i++) {
      const c = cells[i];
      const colspan = c.colspanV;
      if (colspan === 1) continue;
      const column = c.column;

      const minWidth = c.minWidth();
      let prefWidth = c.prefWidth();
      const maxWidth = c.maxWidth();
      if (prefWidth < minWidth) prefWidth = minWidth;
      if (maxWidth > 0 && prefWidth > maxWidth) prefWidth = maxWidth;

      let spannedMinWidth = -(c.computedPadLeft + c.computedPadRight);
      let spannedPrefWidth = spannedMinWidth;
      let totalExpandWidth = 0;
      for (let ii = column, nn = ii + colspan; ii < nn; ii++) {
        spannedMinWidth += this.columnMinWidth[ii];
        spannedPrefWidth += this.columnPrefWidth[ii];
        totalExpandWidth += this.expandWidth[ii];
      }

      const extraMinWidth = Math.max(0, minWidth - spannedMinWidth);
      const extraPrefWidth = Math.max(0, prefWidth - spannedPrefWidth);
      for (let ii = column, nn = ii + colspan; ii < nn; ii++) {
        const ratio = totalExpandWidth === 0 ? 1 / colspan : this.expandWidth[ii] / totalExpandWidth;
        this.columnMinWidth[ii] += extraMinWidth * ratio;
        this.columnPrefWidth[ii] += extraPrefWidth * ratio;
      }
    }

    // Determine table min and pref size.
    this.tableMinWidth = 0;
    this.tableMinHeight = 0;
    this.tablePrefWidth = 0;
    this.tablePrefHeight = 0;
    for (let i = 0; i < columns; i++) {
      this.tableMinWidth += this.columnMinWidth[i];
      this.tablePrefWidth += this.columnPrefWidth[i];
    }
    for (let i = 0; i < rows; i++) {
      this.tableMinHeight += this.rowMinHeight[i];
      this.tablePrefHeight += Math.max(this.rowMinHeight[i], this.rowPrefHeight[i]);
    }
    const hpadding = this.getMarginLeft() + this.getMarginRight();
    const vpadding = this.getMarginTop() + this.getMarginBottom();
    this.tableMinWidth = this.tableMinWidth + hpadding;
    this.tableMinHeight = this.tableMinHeight + vpadding;
    this.tablePrefWidth = Math.max(this.tablePrefWidth + hpadding, this.tableMinWidth);
    this.tablePrefHeight = Math.max(this.tablePrefHeight + vpadding, this.tableMinHeight);
  }

  /** Positions and sizes children between (x, y, width, height). */
  protected layoutImpl(layoutX: number, layoutY: number, layoutWidth: number, layoutHeight: number): void {
    const cells = this.cells;
    const cellCount = cells.length;

    if (this.sizeInvalid) this.computeSize();

    const padLeft = this.getMarginLeft();
    const hpadding = padLeft + this.getMarginRight();
    const padTop = this.getMarginTop();
    const vpadding = padTop + this.getMarginBottom();

    const columns = this.columns, rows = this.rows;
    const expandWidth = this.expandWidth, expandHeight = this.expandHeight;
    const columnWidth = this.columnWidth, rowHeight = this.rowHeight;

    let totalExpandWidth = 0, totalExpandHeight = 0;
    for (let i = 0; i < columns; i++) totalExpandWidth += expandWidth[i];
    for (let i = 0; i < rows; i++) totalExpandHeight += expandHeight[i];

    // Size columns and rows between min and pref using (pref - min) weighting.
    let columnWeightedWidth: number[];
    const totalGrowWidth = this.tablePrefWidth - this.tableMinWidth;
    if (totalGrowWidth === 0) {
      columnWeightedWidth = this.columnMinWidth;
    } else {
      const extraWidth = Math.min(totalGrowWidth, Math.max(0, layoutWidth - this.tableMinWidth));
      columnWeightedWidth = this.ensureSize([], columns);
      for (let i = 0; i < columns; i++) {
        const growWidth = this.columnPrefWidth[i] - this.columnMinWidth[i];
        const growRatio = growWidth / totalGrowWidth;
        columnWeightedWidth[i] = this.columnMinWidth[i] + extraWidth * growRatio;
      }
    }

    let rowWeightedHeight: number[];
    const totalGrowHeight = this.tablePrefHeight - this.tableMinHeight;
    if (totalGrowHeight === 0) {
      rowWeightedHeight = this.rowMinHeight;
    } else {
      const extraHeight = Math.min(totalGrowHeight, Math.max(0, layoutHeight - this.tableMinHeight));
      rowWeightedHeight = this.ensureSize([], rows);
      for (let i = 0; i < rows; i++) {
        const growHeight = this.rowPrefHeight[i] - this.rowMinHeight[i];
        const growRatio = growHeight / totalGrowHeight;
        rowWeightedHeight[i] = this.rowMinHeight[i] + extraHeight * growRatio;
      }
    }

    // Determine actor and cell sizes (before expand or fill).
    for (let i = 0; i < cellCount; i++) {
      const c = cells[i];
      const column = c.column, row = c.rowIndex;

      let spannedWeightedWidth = 0;
      const colspan = c.colspanV;
      for (let ii = column, nn = ii + colspan; ii < nn; ii++) spannedWeightedWidth += columnWeightedWidth[ii];
      const weightedHeight = rowWeightedHeight[row];

      let prefWidth = c.prefWidth();
      let prefHeight = c.prefHeight();
      const minWidth = c.minWidth();
      const minHeight = c.minHeight();
      const maxWidth = c.maxWidth();
      const maxHeight = c.maxHeight();
      if (prefWidth < minWidth) prefWidth = minWidth;
      if (prefHeight < minHeight) prefHeight = minHeight;
      if (maxWidth > 0 && prefWidth > maxWidth) prefWidth = maxWidth;
      if (maxHeight > 0 && prefHeight > maxHeight) prefHeight = maxHeight;

      c.elementWidth = Math.min(spannedWeightedWidth - c.computedPadLeft - c.computedPadRight, prefWidth);
      c.elementHeight = Math.min(weightedHeight - c.computedPadTop - c.computedPadBottom, prefHeight);

      if (colspan === 1) columnWidth[column] = Math.max(columnWidth[column], spannedWeightedWidth);
      rowHeight[row] = Math.max(rowHeight[row], weightedHeight);
    }

    // Distribute remaining space to expanding columns/rows.
    if (totalExpandWidth > 0) {
      let extra = layoutWidth - hpadding;
      for (let i = 0; i < columns; i++) extra -= columnWidth[i];
      let used = 0;
      let lastIndex = 0;
      for (let i = 0; i < columns; i++) {
        if (expandWidth[i] === 0) continue;
        const amount = extra * expandWidth[i] / totalExpandWidth;
        columnWidth[i] += amount;
        used += amount;
        lastIndex = i;
      }
      columnWidth[lastIndex] += extra - used;
    }
    if (totalExpandHeight > 0) {
      let extra = layoutHeight - vpadding;
      for (let i = 0; i < rows; i++) extra -= rowHeight[i];
      let used = 0;
      let lastIndex = 0;
      for (let i = 0; i < rows; i++) {
        if (expandHeight[i] === 0) continue;
        const amount = extra * expandHeight[i] / totalExpandHeight;
        rowHeight[i] += amount;
        used += amount;
        lastIndex = i;
      }
      rowHeight[lastIndex] += extra - used;
    }

    // Distribute additional width added by colspan cells to spanned columns.
    for (let i = 0; i < cellCount; i++) {
      const c = cells[i];
      const colspan = c.colspanV;
      if (colspan === 1) continue;

      let extraWidth = 0;
      for (let column = c.column, nn = column + colspan; column < nn; column++) {
        extraWidth += columnWeightedWidth[column] - columnWidth[column];
      }
      extraWidth -= Math.max(0, c.computedPadLeft + c.computedPadRight);
      extraWidth /= colspan;
      if (extraWidth > 0) {
        for (let column = c.column, nn = column + colspan; column < nn; column++) {
          columnWidth[column] += extraWidth;
        }
      }
    }

    // Determine table size.
    let tableWidth = hpadding, tableHeight = vpadding;
    for (let i = 0; i < columns; i++) tableWidth += columnWidth[i];
    for (let i = 0; i < rows; i++) tableHeight += rowHeight[i];

    // Position table within the container.
    let align = this.alignV;
    let x = layoutX + padLeft;
    if ((align & Align.right) !== 0) x += layoutWidth - tableWidth;
    else if ((align & Align.left) === 0) x += (layoutWidth - tableWidth) / 2;

    let y = layoutY + padTop;
    if ((align & Align.bottom) !== 0) y += layoutHeight - tableHeight;
    else if ((align & Align.top) === 0) y += (layoutHeight - tableHeight) / 2;

    // Position actors within cells. y-down: elementY measured from row top.
    let currentX = x, currentY = y;
    for (let i = 0; i < cellCount; i++) {
      const c = cells[i];

      let spannedCellWidth = 0;
      for (let column = c.column, nn = column + c.colspanV; column < nn; column++) {
        spannedCellWidth += columnWidth[column];
      }
      spannedCellWidth -= c.computedPadLeft + c.computedPadRight;

      currentX += c.computedPadLeft;

      const fillX = c.fillXV, fillY = c.fillYV;
      if (fillX > 0) {
        c.elementWidth = Math.max(spannedCellWidth * fillX, c.minWidth());
        const maxWidth = c.maxWidthV;
        if (maxWidth > 0) c.elementWidth = Math.min(c.elementWidth, maxWidth);
      }
      if (fillY > 0) {
        c.elementHeight = Math.max(rowHeight[c.rowIndex] * fillY - c.computedPadTop - c.computedPadBottom, c.minHeight());
        const maxHeight = c.maxHeightV;
        if (maxHeight > 0) c.elementHeight = Math.min(c.elementHeight, maxHeight);
      }

      align = c.alignV;
      if ((align & Align.left) !== 0) c.elementX = currentX;
      else if ((align & Align.right) !== 0) c.elementX = currentX + spannedCellWidth - c.elementWidth;
      else c.elementX = currentX + (spannedCellWidth - c.elementWidth) / 2;

      // y-down: top-aligned sits at the row's top padding.
      if ((align & Align.top) !== 0) c.elementY = currentY + c.computedPadTop;
      else if ((align & Align.bottom) !== 0) c.elementY = currentY + rowHeight[c.rowIndex] - c.elementHeight - c.computedPadBottom;
      else c.elementY = currentY + (rowHeight[c.rowIndex] - c.elementHeight + c.computedPadTop - c.computedPadBottom) / 2;

      if (c.endRow) {
        currentX = x;
        currentY += rowHeight[c.rowIndex];
      } else {
        currentX += spannedCellWidth + c.computedPadRight;
      }
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Mindustry widget factory methods — declared here (class/interface merging)
// and implemented on the prototype by installWidgetFactories() in widgets.ts.
// ─────────────────────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging -- intentional: runtime impls installed by widgets.ts installWidgetFactories()
export interface Table {
  button(text: string, listener: () => void): Cell<TextButton>;
  button(text: string, style: TextButtonStyle, listener: () => void): Cell<TextButton>;
  button(cons: (b: Button) => void, listener: () => void): Cell<Button>;
  button(cons: (b: Button) => void, style: ButtonStyle, listener: () => void): Cell<Button>;
  button(icon: Drawable, listener: () => void): Cell<ImageButton>;
  button(icon: Drawable, isize: number, listener: () => void): Cell<ImageButton>;
  button(icon: Drawable, style: ImageButtonStyle, isize: number, listener: () => void): Cell<ImageButton>;
  button(icon: Drawable, style: ImageButtonStyle, listener: () => void): Cell<ImageButton>;
  button(text: string, image: Drawable | null, clicked: () => void): Cell<TextButton>;
  button(text: string, image: Drawable | null, imagesize: number, clicked: () => void): Cell<TextButton>;
  image(drawable?: Drawable | import('../graphics/region').TextureRegion | string | null): Cell<Image>;
  image(drawable: Drawable | import('../graphics/region').TextureRegion | string | null, color: Color): Cell<Image>;
  field(text: string, listener: (text: string) => void): Cell<TextField>;
  area(text: string, listener: (text: string) => void): Cell<TextField>;
  slider(min: number, max: number, step: number, listener: (value: number) => void): Cell<Slider>;
  slider(min: number, max: number, step: number, defvalue: number, listener: (value: number) => void): Cell<Slider>;
  check(text: string, listener: (checked: boolean) => void): Cell<CheckBox>;
  check(text: string, checked: boolean, listener: (checked: boolean) => void): Cell<CheckBox>;
  check(text: string, imagesize: number, checked: boolean, listener: (checked: boolean) => void): Cell<CheckBox>;
  pane(element?: Element | null): Cell<ScrollPane>;
  pane(style: ScrollPaneStyle, element: Element): Cell<ScrollPane>;
  pane(cons: (t: Table) => void): Cell<ScrollPane>;
  pane(style: ScrollPaneStyle, cons: (t: Table) => void): Cell<ScrollPane>;
}

// Install the Group.fill(cons) table factory hook (element.ts late binding).
import { elementHooks } from './element';
elementHooks.createTable = () => new Table();

// keep Vec2 referenced for coordinate helpers used by subclasses
void Vec2;
void Core;
