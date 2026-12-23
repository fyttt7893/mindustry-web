/**
 * Scene2D core — port of arc.scene.Element, arc.scene.Group and the
 * scene event system (arc/scene/event/*).
 *
 * Source: /home/z/mindustry-ref/arc/arc-core/src/arc/scene/{Element,Group}.java
 *
 * Coordinate system: Y-DOWN, origin at the TOP-LEFT (native web canvas),
 * unlike upstream arc which is y-up. All layout math is identical except the
 * vertical axis direction: "top" alignment = small y, "bottom" = y + height.
 *
 * Actions (arc.scene.actions) are intentionally NOT ported; fade tweens used
 * by Dialog are implemented inline in dialog.ts.
 */
import { Color } from '../graphics/color';
import { Vec2, Rect } from '../util/math';
import { Core } from '../../core';
import { ScissorStack } from '../graphics/batch';
import type { SpriteBatch } from '../graphics/batch';
import { Align } from '../graphics/font';
import { KeyCode } from '../input/input';
import type { Scene } from './scene';

/** arc.util.Align bits — exact arc values, defined in graphics/font.ts and
 * re-exported here for the scene modules (single source of truth). */
export { Align } from '../graphics/font';
export type { AlignBits } from '../graphics/font';

/** arc.scene.event.Touchable */
export type Touchable = 'enabled' | 'disabled' | 'childrenOnly';
export const Touchable = {
  enabled: 'enabled' as Touchable,
  disabled: 'disabled' as Touchable,
  childrenOnly: 'childrenOnly' as Touchable,
};

/** Base of all scene events (arc.scene.event.SceneEvent). */
export class SceneEvent {
  type = '';
  targetActor: Element | null = null;
  listenerActor: Element | null = null;
  capture = false;
  bubbles = true;
  handled = false;
  stopped = false;
  cancelled = false;
  handle(): void { this.handled = true; }
  cancel(): void { this.cancelled = true; this.stopped = true; this.handled = true; }
  stop(): void { this.stopped = true; }
}

export type InputEventType =
  | 'touchDown' | 'touchUp' | 'touchDragged' | 'mouseMoved'
  | 'enter' | 'exit' | 'scrolled'
  | 'keyDown' | 'keyUp' | 'keyTyped';

/** arc.scene.event.InputEvent — x/y are listener-local coords, stageX/stageY are scene coords. */
export class InputEvent extends SceneEvent {
  declare type: InputEventType | string;
  stageX = 0;
  stageY = 0;
  /** coords relative to the element currently handling the event */
  x = 0;
  y = 0;
  pointer = -1;
  scrollAmountX = 0;
  scrollAmountY = 0;
  keyCode: KeyCode | null = null;
  /** alias of keyCode for mouse events (arc reuses keyCode for the button) */
  button: KeyCode | null = null;
  character = '';
  relatedActor: Element | null = null;
  /** true when produced by Scene.cancelTouchFocus (stageX/Y at MIN_VALUE) */
  touchFocusCancel = false;

  isTouchFocusCancel(): boolean { return this.touchFocusCancel; }

  toCoordinates(actor: Element, out: Vec2): Vec2 {
    out.set(this.stageX, this.stageY);
    actor.stageToLocalCoordinates(out);
    this.x = out.x;
    this.y = out.y;
    return out;
  }
}

/** arc.scene.event.ChangeListener.ChangeEvent */
export class ChangeEvent extends SceneEvent { constructor() { super(); this.type = 'change'; } }

/** arc.scene.event.FocusListener.FocusEvent */
export class FocusEvent extends SceneEvent {
  focused = false;
  focusType: 'keyboard' | 'scroll' = 'keyboard';
  relatedActor: Element | null = null;
}

/** arc.scene.event.VisibilityEvent */
export class VisibilityEvent extends SceneEvent {
  hide: boolean;
  constructor(hide: boolean) { super(); this.type = 'visibility'; this.hide = hide; }
}

/** arc.scene.event.SceneResizeEvent */
export class SceneResizeEvent extends SceneEvent { constructor() { super(); this.type = 'sceneResize'; } }

export interface EventListener {
  handle(event: SceneEvent): boolean;
}

/** arc.scene.event.InputListener — subclass and override the callbacks. */
export class InputListener implements EventListener {
  private static tmp = new Vec2();

  handle(e: SceneEvent): boolean {
    if (!(e instanceof InputEvent)) return false;
    const event = e as InputEvent;

    switch (event.type) {
      case 'keyDown': return this.keyDown(event, event.keyCode);
      case 'keyUp': return this.keyUp(event, event.keyCode);
      case 'keyTyped': return this.keyTyped(event, event.character);
    }

    if (event.listenerActor) event.toCoordinates(event.listenerActor, InputListener.tmp);
    else { event.x = event.stageX; event.y = event.stageY; }

    switch (event.type) {
      case 'touchDown': return this.touchDown(event, event.x, event.y, event.pointer, event.keyCode);
      case 'touchUp': this.touchUp(event, event.x, event.y, event.pointer, event.keyCode); return true;
      case 'touchDragged': this.touchDragged(event, event.x, event.y, event.pointer); return true;
      case 'mouseMoved': return this.mouseMoved(event, event.x, event.y);
      case 'scrolled': return this.scrolled(event, event.x, event.y, event.scrollAmountX, event.scrollAmountY);
      case 'enter': this.enter(event, event.x, event.y, event.pointer, event.relatedActor); return false;
      case 'exit': this.exit(event, event.x, event.y, event.pointer, event.relatedActor); return false;
    }
    return false;
  }

  touchDown(_event: InputEvent, _x: number, _y: number, _pointer: number, _button: KeyCode | null): boolean { return false; }
  touchUp(_event: InputEvent, _x: number, _y: number, _pointer: number, _button: KeyCode | null): void { /* noop */ }
  touchDragged(_event: InputEvent, _x: number, _y: number, _pointer: number): void { /* noop */ }
  mouseMoved(_event: InputEvent, _x: number, _y: number): boolean { return false; }
  enter(_event: InputEvent, _x: number, _y: number, _pointer: number, _fromActor: Element | null): void { /* noop */ }
  exit(_event: InputEvent, _x: number, _y: number, _pointer: number, _toActor: Element | null): void { /* noop */ }
  scrolled(_event: InputEvent, _x: number, _y: number, _amountX: number, _amountY: number): boolean { return false; }
  keyDown(_event: InputEvent, _keycode: KeyCode | null): boolean { return false; }
  keyUp(_event: InputEvent, _keycode: KeyCode | null): boolean { return false; }
  keyTyped(_event: InputEvent, _character: string): boolean { return false; }
}

/** arc.scene.event.ClickListener */
export class ClickListener extends InputListener {
  static visualPressedDuration = 0.1;
  /** Global hook run on every click before the listener callback (arc:
   *  Mindustry binds the UI button click sound here — UI.java:149). */
  static clicked: () => void = () => { /* no-op */ };

  protected tapSquareSize = 14;
  protected touchDownX = -1;
  protected touchDownY = -1;
  protected pressedPointer = -1;
  protected pressedButton: KeyCode | null = null;
  protected button: KeyCode | null = KeyCode.mouseLeft;
  protected pressed = false;
  protected over = false;
  protected overAny = false;
  protected cancelled = false;
  protected visualPressedTime = 0;
  protected tapCountInterval = 0.4;
  protected tapCount = 0;
  protected lastTapTime = 0;

  touchDown(event: InputEvent, x: number, y: number, pointer: number, button: KeyCode | null): boolean {
    if (this.pressed) return false;
    if (pointer === 0 && this.button != null && button !== this.button) return false;
    this.pressed = true;
    this.pressedPointer = pointer;
    this.pressedButton = button;
    this.touchDownX = x;
    this.touchDownY = y;
    this.visualPressedTime = Date.now() + ClickListener.visualPressedDuration * 1000;
    return true;
  }

  touchDragged(event: InputEvent, x: number, y: number, pointer: number): void {
    if (pointer !== this.pressedPointer || this.cancelled) return;
    this.pressed = this.isOver(event.listenerActor, x, y);
    if (this.pressed && pointer === 0 && this.button != null && Core.input && !Core.input.keyDown(this.button)) this.pressed = false;
    if (!this.pressed) this.invalidateTapSquare();
  }

  touchUp(event: InputEvent, x: number, y: number, pointer: number, button: KeyCode | null): void {
    if (pointer === this.pressedPointer) {
      if (!this.cancelled) {
        let touchUpOver = this.isOver(event.listenerActor, x, y);
        if (touchUpOver && pointer === 0 && this.button != null && button !== this.button) touchUpOver = false;
        if (touchUpOver) {
          const time = Date.now() / 1000;
          if (time - this.lastTapTime > this.tapCountInterval) this.tapCount = 0;
          this.tapCount++;
          this.lastTapTime = time;
          ClickListener.clicked();
          this.clicked(event, x, y);
        }
      }
      this.pressed = false;
      this.pressedPointer = -1;
      this.pressedButton = null;
      this.cancelled = false;
    }
  }

  enter(_event: InputEvent, _x: number, _y: number, pointer: number, _fromActor: Element | null): void {
    if (pointer === -1 && !this.cancelled) this.over = true;
    if (!this.cancelled) this.overAny = true;
  }

  exit(_event: InputEvent, _x: number, _y: number, pointer: number, _toActor: Element | null): void {
    if (pointer === -1 && !this.cancelled) this.over = false;
    if (!this.cancelled) this.overAny = false;
  }

  cancel(): void {
    if (this.pressedPointer === -1) return;
    this.cancelled = true;
    this.pressed = false;
  }

  clicked(_event: InputEvent, _x: number, _y: number): void { /* override */ }

  /** Returns true if the specified position is over the specified element. */
  isOver(element: Element | null, x: number, y: number): boolean;
  isOver(): boolean;
  isOver(element?: Element | null, x?: number, y?: number): boolean {
    if (element == null) return this.over || this.pressed;
    const v = element.localToStageCoordinates(new Vec2(x!, y!));
    const scene = element.getScene();
    if (!scene) return false;
    const hit = scene.hit(v.x, v.y, true);
    return hit != null && hit.isDescendantOf(element);
  }

  inTapSquare(x: number, y: number): boolean;
  inTapSquare(): boolean;
  inTapSquare(x?: number, y?: number): boolean {
    if (x === undefined || y === undefined) return this.touchDownX !== -1;
    return (this.touchDownX !== -1 || this.touchDownY !== -1) &&
      Math.abs(x - this.touchDownX) < this.tapSquareSize && Math.abs(y - this.touchDownY) < this.tapSquareSize;
  }
  invalidateTapSquare(): void { this.touchDownX = -1; this.touchDownY = -1; }
  isPressed(): boolean { return this.pressed; }
  isVisualPressed(): boolean {
    if (this.pressed) return true;
    if (this.visualPressedTime <= 0) return false;
    if (this.visualPressedTime > Date.now()) return true;
    this.visualPressedTime = 0;
    return false;
  }
  getTapSquareSize(): number { return this.tapSquareSize; }
  setTapSquareSize(halfTapSquareSize: number): void { this.tapSquareSize = halfTapSquareSize; }
  setTapCountInterval(tapCountInterval: number): void { this.tapCountInterval = tapCountInterval; }
  getTapCount(): number { return this.tapCount; }
  setTapCount(tapCount: number): void { this.tapCount = tapCount; }
  getPressedButton(): KeyCode | null { return this.pressedButton; }
  getPressedPointer(): number { return this.pressedPointer; }
  getButton(): KeyCode | null { return this.button; }
  setButton(button: KeyCode | null): void { this.button = button; }
}

/** arc.scene.event.ChangeListener */
export abstract class ChangeListener implements EventListener {
  handle(event: SceneEvent): boolean {
    if (!(event instanceof ChangeEvent)) return false;
    this.changed(event as ChangeEvent, event.targetActor!);
    return false;
  }
  abstract changed(event: ChangeEvent, actor: Element): void;
}

/** arc.scene.event.FocusListener */
export abstract class FocusListener implements EventListener {
  handle(event: SceneEvent): boolean {
    if (!(event instanceof FocusEvent)) return false;
    const focusEvent = event as FocusEvent;
    if (focusEvent.focusType === 'keyboard') this.keyboardFocusChanged(focusEvent, event.targetActor!, focusEvent.focused);
    else this.scrollFocusChanged(focusEvent, event.targetActor!, focusEvent.focused);
    return false;
  }
  keyboardFocusChanged(_event: FocusEvent, _element: Element, _focused: boolean): void { /* override */ }
  scrollFocusChanged(_event: FocusEvent, _element: Element, _focused: boolean): void { /* override */ }
}

/** arc.scene.event.VisibilityListener */
export abstract class VisibilityListener implements EventListener {
  handle(event: SceneEvent): boolean {
    if (event instanceof VisibilityEvent) {
      return (event as VisibilityEvent).hide ? this.hidden() : this.shown();
    }
    return false;
  }
  shown(): boolean { return false; }
  hidden(): boolean { return false; }
}

/** arc.scene.event.ResizeListener */
export abstract class ResizeListener implements EventListener {
  handle(event: SceneEvent): boolean {
    if (event.type === 'sceneResize' || event.type === 'resize') { this.resized(); return false; }
    return false;
  }
  resized(): void { /* override */ }
}

/** arc.scene.utils.Disableable */
export interface Disableable {
  isDisabled(): boolean;
  setDisabled(disabled: boolean): void;
}

/** arc.scene.utils.Cullable */
export interface Cullable {
  setCullingArea(area: Rect | null): void;
  getCullingArea(): Rect | null;
}

/** arc.scene.ui.layout.Table.DrawRect — used by Group.fill */
export interface DrawRect {
  draw(batch: SpriteBatch, x: number, y: number, width: number, height: number): void;
}

/**
 * Late-bound hooks so element.ts can create Tables without a circular import
 * (Table lives in table.ts which imports this file). table.ts installs them.
 */
export const elementHooks: {
  createTable: (() => Group) | null;
} = { createTable: null };

/** Java Core.app.isMobile() for the arc layer — set from Vars.mobile at boot
 * (mindustry/core/vars.ts) so the engine stays decoupled from game code.
 * Exported for sibling arc modules (widgets.ts TextField.addInputDialog). */
export function isMobileApp(): boolean {
  return (globalThis as unknown as { __mindustryMobile__?: boolean }).__mindustryMobile__ === true;
}

/** arc.scene.Element */
export class Element {
  x = 0;
  y = 0;
  width = 0;
  height = 0;
  color = Color.white.cpy();
  originX = 0;
  originY = 0;
  scaleX = 1;
  scaleY = 1;
  rotation = 0;
  name: string | null = null;
  fillParent = false;
  visible = true;
  userObject: unknown = null;
  touchable: Touchable = 'enabled';
  parent: Group | null = null;
  cullable = true;
  /** simple visibility provider (arc Boolp visibility) */
  visibility: (() => boolean) | null = null;
  /** dynamic touchability provider (arc Prov<Touchable> touchablility,
   *  evaluated every act() — field name kept 1:1 with arc, sic) */
  touchablility: (() => Touchable) | null = null;
  translation = new Vec2();
  /** convenience disabled flag (arc uses Disableable; Mindustry reads this) */
  disabled = false;
  /** simple tooltip support — Scene renders a label near the cursor */
  tooltipText: string | null = null;

  /** alpha multiplied into children draws (arc: protected parentAlpha) */
  parentAlpha = 1;
  protected needsLayoutFlag = true;
  protected layoutEnabledFlag = true;
  protected updateFn: (() => void) | null = null;
  /** current stage (arc: protected setScene) */
  protected stageRef: Scene | null = null;
  private listeners: EventListener[] = [];
  private captureListeners: EventListener[] = [];

  constructor() { /* state initialized by field defaults */ }

  /** Draws the element. Does nothing by default. */
  draw(batch: SpriteBatch): void {
    void batch;
    this.validate();
  }

  act(delta: number): void {
    void delta;
    // arc Element.act: touchability provider is re-evaluated every frame,
    // then the update runnable runs.
    if (this.touchablility != null) this.touchable = this.touchablility();
    if (this.updateFn != null) this.updateFn();
  }

  updateVisibility(): void {
    if (this.visibility != null) this.visible = this.visibility();
  }

  hasMouse(): boolean {
    const input = Core.input, scene = Core.scene;
    if (!input || !scene) return false;
    const e = scene.hit(input.mouseX, input.mouseY, true);
    return e === this || (e != null && e.isDescendantOf(this));
  }

  hasKeyboard(): boolean {
    const scene = Core.scene;
    return scene != null && scene.getKeyboardFocus() === this;
  }

  hasScroll(): boolean {
    const scene = Core.scene;
    return scene != null && scene.getScrollFocus() === this;
  }

  requestKeyboard(): void { Core.scene?.setKeyboardFocus(this); }

  /** arc: sets scroll focus unconditionally (no null check). */
  requestScroll(): void {
    const scene = Core.scene ?? this.getScene();
    scene?.setScrollFocus(this);
  }

  /** Fire an event: capture from root, then target, then bubble to ancestors. Returns cancelled. */
  fire(event: SceneEvent): boolean {
    // Java would NPE here with a clear stack trace; the previous behavior was
    // an opaque "Cannot set properties of undefined (setting 'targetActor')".
    if (event == null) throw new Error('event cannot be null (Element.fire).');
    event.targetActor = this;

    const ancestors: Group[] = [];
    let parent: Group | null = this.parent;
    while (parent != null) {
      ancestors.push(parent);
      parent = parent.parent;
    }

    for (let i = ancestors.length - 1; i >= 0; i--) {
      ancestors[i].notify(event, true);
      if (event.stopped) return event.cancelled;
    }

    this.notify(event, true);
    if (event.stopped) return event.cancelled;

    this.notify(event, false);
    if (!event.bubbles) return event.cancelled;
    if (event.stopped) return event.cancelled;

    for (let i = 0; i < ancestors.length; i++) {
      ancestors[i].notify(event, false);
      if (event.stopped) return event.cancelled;
    }
    return event.cancelled;
  }

  notify(event: SceneEvent, capture: boolean): boolean {
    if (event.targetActor == null) throw new Error('The event target cannot be null.');
    const list = capture ? this.captureListeners : this.listeners;
    if (list.length === 0) return event.cancelled;

    event.listenerActor = this;
    event.capture = capture;

    // SnapshotSeq semantics: iterate a snapshot so listeners can be removed
    // (or added) during dispatch; removed listeners are skipped.
    for (const listener of list.slice()) {
      if (!list.includes(listener)) continue;
      if (listener.handle(event)) {
        event.handle();
        if (event instanceof InputEvent) {
          const inputEvent = event as InputEvent;
          if (inputEvent.type === 'touchDown') {
            this.getScene()?.addTouchFocus(listener, this, inputEvent.targetActor!, inputEvent.pointer, inputEvent.keyCode);
          }
        }
      }
    }
    return event.cancelled;
  }

  /** Deepest visible+touchable element at local coords, or null. */
  hit(x: number, y: number, touchable: boolean): Element | null {
    if (touchable && this.touchable !== 'enabled') return null;
    return x >= this.translation.x && x < this.width + this.translation.x &&
      y >= this.translation.y && y < this.height + this.translation.y ? this : null;
  }

  remove(): boolean {
    return this.parent != null && this.parent.removeChild(this, true);
  }

  /** Adds a drag listener receiving positive deltas. */
  dragged(cons: (deltaX: number, deltaY: number) => void): void {
    let lastX = 0, lastY = 0;
    this.addListener(new class extends InputListener {
      touchDown(_event: InputEvent, x: number, y: number, pointer: number, _button: KeyCode | null): boolean {
        // Java: Element.dragged (Element.java L222) — on mobile only the
        // primary pointer (0) drives drag callbacks; a second finger never
        // moves a slider/drag widget.
        if (isMobileApp() && pointer !== 0) return false;
        lastX = x; lastY = y;
        return true;
      }
      touchDragged(_event: InputEvent, x: number, y: number, pointer: number): void {
        if (isMobileApp() && pointer !== 0) return;
        cons(x - lastX, y - lastY);
        lastX = x; lastY = y;
      }
    }());
  }

  scrolled(cons: (amountY: number) => void): void {
    this.addListener(new class extends InputListener {
      scrolled(_event: InputEvent, _x: number, _y: number, _amountX: number, amountY: number): boolean {
        cons(amountY);
        return true;
      }
    }());
  }

  addListener(listener: EventListener): boolean {
    if (!this.listeners.includes(listener)) {
      this.listeners.push(listener);
      return true;
    }
    return false;
  }

  removeListener(listener: EventListener): boolean {
    const idx = this.listeners.indexOf(listener);
    if (idx === -1) return false;
    this.listeners.splice(idx, 1);
    return true;
  }

  getListeners(): EventListener[] { return this.listeners; }

  addCaptureListener(listener: EventListener): boolean {
    if (!this.captureListeners.includes(listener)) this.captureListeners.push(listener);
    return true;
  }

  removeCaptureListener(listener: EventListener): boolean {
    const idx = this.captureListeners.indexOf(listener);
    if (idx === -1) return false;
    this.captureListeners.splice(idx, 1);
    return true;
  }

  getCaptureListeners(): EventListener[] { return this.captureListeners; }

  clearListeners(): void {
    this.listeners.length = 0;
    this.captureListeners.length = 0;
  }

  clear(): void {
    this.clearListeners();
  }

  getScene(): Scene | null { return this.stageRef; }

  /** Called by the framework when this element or any parent is added to a
   * stage. Public for framework use (arc: protected). */
  setScene(stage: Scene | null): void {
    this.stageRef = stage;
  }

  isDescendantOf(actor: Element): boolean {
    if (actor == null) throw new Error('actor cannot be null.');
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- walker variable
    let parent: Element | null = this;
    for (;;) {
      if (parent == null) return false;
      if (parent === actor) return true;
      parent = parent.parent;
    }
  }

  isAscendantOf(actor: Element | null): boolean {
    if (actor == null) throw new Error('actor cannot be null.');
    for (;;) {
      if (actor == null) return false;
      if (actor === this) return true;
      actor = actor.parent;
    }
  }

  hasParent(): boolean { return this.parent != null; }
  isTouchable(): boolean { return this.touchable === 'enabled'; }

  /** X position of the specified alignment (left/center/right edge). */
  getX(alignment: number): number {
    let x = this.x;
    if ((alignment & Align.right) !== 0) x += this.width;
    else if ((alignment & Align.left) === 0) x += this.width / 2;
    return x;
  }

  /** Y position of the specified alignment. y-down: top edge is y. */
  getY(alignment: number): number {
    let y = this.y;
    if ((alignment & Align.bottom) !== 0) y += this.height;
    else if ((alignment & Align.top) === 0) y += this.height / 2;
    return y;
  }

  setPosition(x: number, y: number): void;
  setPosition(x: number, y: number, alignment: number): void;
  setPosition(x: number, y: number, alignment?: number): void {
    if (alignment !== undefined) {
      if ((alignment & Align.right) !== 0) x -= this.width;
      else if ((alignment & Align.left) === 0) x -= this.width / 2;
      // y-down: 'top' anchored at y, 'bottom' at y+height
      if ((alignment & Align.bottom) !== 0) y -= this.height;
      else if ((alignment & Align.top) === 0) y -= this.height / 2;
    }
    this.x = x;
    this.y = y;
  }

  moveBy(x: number, y: number): void {
    if (x !== 0 || y !== 0) {
      this.x += x;
      this.y += y;
    }
  }

  getWidth(): number { return this.width; }

  setWidth(width: number): void {
    if (this.width !== width) {
      this.width = width;
      this.sizeChanged();
    }
  }

  getHeight(): number { return this.height; }

  setHeight(height: number): void {
    if (this.height !== height) {
      this.height = height;
      this.sizeChanged();
    }
  }

  /** visual top edge (y-down). */
  getTop(): number { return this.y; }
  /** visual bottom edge (y-down). */
  getBottom(): number { return this.y + this.height; }
  getRight(): number { return this.x + this.width; }

  protected sizeChanged(): void { this.invalidate(); }
  protected rotationChanged(): void { /* noop */ }

  setSize(size: number): void;
  setSize(width: number, height: number): void;
  setSize(width: number, height?: number): void {
    const h = height === undefined ? width : height;
    if (this.width !== width || this.height !== h) {
      this.width = width;
      this.height = h;
      this.sizeChanged();
    }
  }

  sizeBy(size: number): void;
  sizeBy(width: number, height: number): void;
  sizeBy(width: number, height?: number): void {
    const h = height ?? width;
    if (width !== 0 || h !== 0) {
      this.width += width;
      this.height += h;
      this.sizeChanged();
    }
  }

  setBounds(x: number, y: number, width: number, height: number): void {
    if (this.x !== x || this.y !== y) {
      this.x = x;
      this.y = y;
    }
    if (this.width !== width || this.height !== height) {
      this.width = width;
      this.height = height;
      this.sizeChanged();
    }
  }

  setOrigin(originX: number, originY: number): void;
  setOrigin(alignment: number): void;
  setOrigin(originXOrAlign: number, originY?: number): void {
    if (originY === undefined) {
      const alignment = originXOrAlign;
      if ((alignment & Align.left) !== 0) this.originX = 0;
      else if ((alignment & Align.right) !== 0) this.originX = this.width;
      else this.originX = this.width / 2;

      // y-down
      if ((alignment & Align.top) !== 0) this.originY = 0;
      else if ((alignment & Align.bottom) !== 0) this.originY = this.height;
      else this.originY = this.height / 2;
    } else {
      this.originX = originXOrAlign;
      this.originY = originY;
    }
  }

  setScale(scaleXY: number): void;
  setScale(scaleX: number, scaleY: number): void;
  setScale(scaleX: number, scaleY?: number): void {
    const sy = scaleY ?? scaleX;
    this.scaleX = scaleX;
    this.scaleY = sy;
  }

  scaleBy(scale: number): void;
  scaleBy(scaleX: number, scaleY: number): void;
  scaleBy(scaleX: number, scaleY?: number): void {
    const sy = scaleY ?? scaleX;
    this.scaleX += scaleX;
    this.scaleY += sy;
  }

  getRotation(): number { return this.rotation; }

  setRotation(degrees: number): void {
    if (this.rotation !== degrees) {
      this.rotation = degrees;
      this.rotationChanged();
    }
  }

  rotateBy(amountInDegrees: number): void {
    if (amountInDegrees !== 0) {
      this.rotation += amountInDegrees;
      this.rotationChanged();
    }
  }

  setColor(color: Color): void;
  setColor(r: number, g: number, b: number, a: number): void;
  setColor(colorOrR: Color | number, g?: number, b?: number, a?: number): void {
    if (typeof colorOrR === 'number') this.color.set(colorOrR, g!, b!, a!);
    else this.color.setc(colorOrR);
  }

  toFront(): void { this.setZIndex(Number.MAX_SAFE_INTEGER); }
  toBack(): void { this.setZIndex(0); }

  getZIndex(): number {
    const parent = this.parent;
    if (parent == null) return -1;
    return parent.children.indexOf(this);
  }

  setZIndex(index: number): void {
    if (index < 0) throw new Error('ZIndex cannot be < 0.');
    const parent = this.parent;
    if (parent == null) return;
    const children = parent.children;
    if (children.length === 1) return;
    index = Math.min(index, children.length - 1);
    if (children[index] === this) return;
    const idx = children.indexOf(this);
    if (idx === -1) return;
    children.splice(idx, 1);
    children.splice(index, 0, this);
  }

  /** Clip to this element's bounds (stage-space scissor). */
  clipBegin(): boolean;
  clipBegin(x: number, y: number, width: number, height: number): boolean;
  clipBegin(x?: number, y?: number, width?: number, height?: number): boolean {
    if (x === undefined || y === undefined || width === undefined || height === undefined) {
      if (this.width <= 0 || this.height <= 0) return false;
      return this.clipRectStage(0, 0, this.width, this.height);
    }
    if (width <= 0 || height <= 0) return false;
    return this.clipRectStage(x, y, width, height);
  }

  /**
   * Pushes a scissor for a local-space rect: both corners are transformed to
   * stage coordinates (so rotation/scale/translation of the element and its
   * ancestors shape the rect — the arc stage.calculateScissors equivalent;
   * the result is an axis-aligned box, valid for unrotated chains).
   */
  private clipRectStage(x: number, y: number, width: number, height: number): boolean {
    const p1 = this.localToStageCoordinates(new Vec2(x, y));
    const p2 = this.localToStageCoordinates(new Vec2(x + width, y + height));
    const minX = Math.min(p1.x, p2.x), minY = Math.min(p1.y, p2.y);
    return ScissorStack.push(minX, minY, Math.abs(p2.x - p1.x), Math.abs(p2.y - p1.y));
  }

  clipEnd(): void { ScissorStack.pop(); }

  screenToLocalCoordinates(screenCoords: Vec2): Vec2 {
    const stage = this.getScene();
    if (stage == null) return screenCoords;
    return this.stageToLocalCoordinates(stage.screenToStageCoordinates(screenCoords));
  }

  stageToLocalCoordinates(stageCoords: Vec2): Vec2 {
    if (this.parent != null) this.parent.stageToLocalCoordinates(stageCoords);
    this.parentToLocalCoordinates(stageCoords);
    return stageCoords;
  }

  localToStageCoordinates(localCoords: Vec2): Vec2 {
    return this.localToAscendantCoordinates(null, localCoords);
  }

  localToParentCoordinates(localCoords: Vec2): Vec2 {
    const rotation = -this.rotation;
    const scaleX = this.scaleX, scaleY = this.scaleY;
    const x = this.x + this.translation.x;
    const y = this.y + this.translation.y;
    if (rotation === 0) {
      if (scaleX === 1 && scaleY === 1) {
        localCoords.x += x;
        localCoords.y += y;
      } else {
        const originX = this.originX, originY = this.originY;
        localCoords.x = (localCoords.x - originX) * scaleX + originX + x;
        localCoords.y = (localCoords.y - originY) * scaleY + originY + y;
      }
    } else {
      const radians = rotation * Math.PI / 180;
      const cos = Math.cos(radians), sin = Math.sin(radians);
      const originX = this.originX, originY = this.originY;
      const tox = (localCoords.x - originX) * scaleX;
      const toy = (localCoords.y - originY) * scaleY;
      localCoords.x = (tox * cos + toy * sin) + originX + x;
      localCoords.y = (tox * -sin + toy * cos) + originY + y;
    }
    return localCoords;
  }

  localToAscendantCoordinates(ascendant: Element | null, localCoords: Vec2): Vec2 {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- walker variable
    let actor: Element | null = this;
    while (actor != null) {
      actor.localToParentCoordinates(localCoords);
      actor = actor.parent;
      if (actor === ascendant) break;
    }
    return localCoords;
  }

  parentToLocalCoordinates(parentCoords: Vec2): Vec2 {
    const rotation = this.rotation;
    const scaleX = this.scaleX, scaleY = this.scaleY;
    const childX = this.x + this.translation.x;
    const childY = this.y + this.translation.y;
    if (rotation === 0) {
      if (scaleX === 1 && scaleY === 1) {
        parentCoords.x -= childX;
        parentCoords.y -= childY;
      } else {
        const originX = this.originX, originY = this.originY;
        parentCoords.x = (parentCoords.x - childX - originX) / scaleX + originX;
        parentCoords.y = (parentCoords.y - childY - originY) / scaleY + originY;
      }
    } else {
      const radians = rotation * Math.PI / 180;
      const cos = Math.cos(radians), sin = Math.sin(radians);
      const originX = this.originX, originY = this.originY;
      const tox = parentCoords.x - childX - originX;
      const toy = parentCoords.y - childY - originY;
      parentCoords.x = (tox * cos + toy * sin) / scaleX + originX;
      parentCoords.y = (tox * -sin + toy * cos) / scaleY + originY;
    }
    return parentCoords;
  }

  getMinWidth(): number { return this.getPrefWidth(); }
  getMinHeight(): number { return this.getPrefHeight(); }
  getPrefWidth(): number { return 0; }
  getPrefHeight(): number { return 0; }
  getMaxWidth(): number { return 0; }
  getMaxHeight(): number { return 0; }

  setLayoutEnabled(enabled: boolean): void {
    this.layoutEnabledFlag = enabled;
    if (enabled) this.invalidateHierarchy();
  }

  /** Lays the element out if invalidated. Called in draw() and by parents. */
  validate(): void {
    if (!this.layoutEnabledFlag) return;

    const parent = this.parent;
    if (this.fillParent && parent != null) {
      this.setSize(parent.getWidth(), parent.getHeight());
    }

    if (!this.needsLayoutFlag) return;
    this.needsLayoutFlag = false;
    this.layout();
  }

  needsLayout(): boolean { return this.needsLayoutFlag; }

  invalidate(): void { this.needsLayoutFlag = true; }

  invalidateHierarchy(): void {
    if (!this.layoutEnabledFlag) return;
    this.invalidate();
    const parent = this.parent;
    if (parent != null) parent.invalidateHierarchy();
  }

  pack(): void {
    this.setSize(this.getPrefWidth(), this.getPrefHeight());
    this.validate();
  }

  setFillParent(fillParent: boolean): void { this.fillParent = fillParent; }

  layout(): void { /* override */ }

  keepInStage(): void {
    const stage = this.getScene();
    if (stage == null) return;
    const parentWidth = stage.getWidth();
    const parentHeight = stage.getHeight();
    // y-down variants of the upstream bounds checks
    if (this.getX(Align.right) > parentWidth) this.setPosition(parentWidth, this.getY(Align.right), Align.right);
    if (this.getX(Align.left) < 0) this.setPosition(0, this.getY(Align.left), Align.left);
    if (this.getY(Align.bottom) > parentHeight) this.setPosition(this.getX(Align.bottom), parentHeight, Align.bottom);
    if (this.getY(Align.top) < 0) this.setPosition(this.getX(Align.top), 0, Align.top);
  }

  setTranslation(x: number, y: number): void {
    this.translation.x = x;
    this.translation.y = y;
  }

  /** Adds a keydown listener: either a callback of the key, or a specific key + action. */
  keyDown(key: KeyCode, l: () => void): void;
  keyDown(cons: (key: KeyCode | null) => void): void;
  keyDown(keyOrCons: KeyCode | ((key: KeyCode | null) => void), l?: () => void): void {
    if (typeof keyOrCons === 'function') {
      const cons = keyOrCons;
      this.addListener(new class extends InputListener {
        keyDown(_event: InputEvent, keycode: KeyCode | null): boolean {
          cons(keycode);
          return true;
        }
      }());
    } else {
      const key = keyOrCons;
      this.keyDown((k) => {
        if (k === key) l!();
      });
    }
  }

  /** Fakes a click event on all ClickListeners. */
  fireClick(): void {
    for (const listener of this.getListeners()) {
      if (listener instanceof ClickListener) {
        (listener as ClickListener).clicked(new InputEvent(), -1, -1);
      }
    }
  }

  /** Adds a click listener (left mouse button). */
  clicked(r: () => void): ClickListener;
  clicked(button: KeyCode, r: () => void): ClickListener;
  clicked(buttonOrR: KeyCode | (() => void), r?: () => void): ClickListener {
    const button = typeof buttonOrR === 'function' ? null : buttonOrR;
    const run = typeof buttonOrR === 'function' ? buttonOrR : r!;
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- captured by the listener below
    const elem = this;
    const click = new class extends ClickListener {
      clicked(_event: InputEvent, _x: number, _y: number): void {
        if (!isDisabledElem(elem)) run();
      }
    }();
    if (button != null) click.setButton(button);
    this.addListener(click);
    return click;
  }

  /** Adds a touch-down listener. */
  tapped(r: () => void): InputListener {
    const result = new class extends InputListener {
      touchDown(_event: InputEvent, _x: number, _y: number, _pointer: number, _button: KeyCode | null): boolean {
        r();
        _event.stop();
        return true;
      }
    }();
    this.addListener(result);
    return result;
  }

  hovered(r: () => void): void {
    this.addListener(new class extends InputListener {
      enter(_event: InputEvent, _x: number, _y: number, _pointer: number, _fromActor: Element | null): void { r(); }
    }());
  }

  exited(r: () => void): void {
    this.addListener(new class extends InputListener {
      exit(_event: InputEvent, _x: number, _y: number, _pointer: number, _toActor: Element | null): void { r(); }
    }());
  }

  released(r: () => void): void {
    this.addListener(new class extends InputListener {
      touchDown(_event: InputEvent, _x: number, _y: number, _pointer: number, _button: KeyCode | null): boolean { return true; }
      touchUp(_event: InputEvent, _x: number, _y: number, _pointer: number, _button: KeyCode | null): void { r(); }
    }());
  }

  /** Fires a change event on all listeners. */
  change(): void {
    this.fire(new ChangeEvent());
  }

  /** Adds a change listener; skipped when the element is disabled. */
  changed(r: () => void): void {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- captured by the listener below
    const elem = this;
    this.addListener(new class extends ChangeListener {
      changed(_event: ChangeEvent, _actor: Element): void {
        if (!isDisabledElem(elem)) r();
      }
    }());
  }

  update(r: () => void): this {
    this.updateFn = r;
    return this;
  }

  /** Sets visibility, optionally via a provider evaluated each frame. */
  setVisible(b: boolean | (() => boolean)): this {
    if (typeof b === 'boolean') this.visible = b;
    else this.visibility = b;
    return this;
  }

  /** arc-visibleBool alias. */
  visibleBool(b: boolean | (() => boolean)): this { return this.setVisible(b); }

  /** Sets a dynamic touchability provider (arc: touchable(Prov<Touchable>)). */
  touchability(p: () => Touchable): void {
    this.touchablility = p;
  }

  tooltip(text: string): this {
    this.tooltipText = text;
    return this;
  }

  toString(): string {
    return this.name != null ? this.name : this.constructor.name;
  }
}

/** duck-typed Disableable check (arc: elem instanceof Disableable) */
export function isDisabledElem(elem: Element): boolean {
  const d = elem as unknown as Partial<Disableable>;
  return typeof d.isDisabled === 'function' && d.isDisabled();
}

/** An element that draws a callback rect and fills its parent (Group.fill(rect)). */
class FillElement extends Element {
  constructor(private rect: DrawRect) {
    super();
    this.fillParent = true;
    this.touchable = 'disabled';
  }
  draw(batch: SpriteBatch): void {
    this.rect.draw(batch, 0, 0, this.width, this.height);
  }
}

/**
 * arc.scene.Group — a node with children. Children have a z-order equal to
 * insertion order: later children are drawn on top and hit-tested first.
 *
 * Drawing: when `transform` is true the batch matrix is pushed/translated;
 * otherwise (default) each child is temporarily offset by the group's
 * position — matching upstream arc — so scissor and coordinate math stay
 * consistent while avoiding batch flushes.
 */
export class Group extends Element implements Cullable {
  children: Element[] = [];
  protected transform = false;
  protected cullingArea: Rect | null = null;

  act(delta: number): void {
    super.act(delta);
    for (const child of this.children.slice()) {
      child.updateVisibility();
      if (child.visible) child.act(delta);
    }
  }

  draw(batch: SpriteBatch): void {
    if (this.transform) {
      this.applyTransform(batch);
      this.drawChildren(batch);
      this.resetTransform(batch);
    } else {
      this.drawChildren(batch);
    }
  }

  drawChildren(batch: SpriteBatch): void {
    this.parentAlpha *= this.color.a;

    const cullingArea = this.cullingArea;
    if (this.transform) {
      for (const child of this.children) {
        child.parentAlpha = this.parentAlpha;
        if (!child.visible) continue;
        const cx = child.x, cy = child.y;
        child.x += child.translation.x;
        child.y += child.translation.y;
        if (!cullingArea || !child.cullable ||
          this.overlapsCull(cullingArea, child)) child.draw(batch);
        child.x = cx;
        child.y = cy;
      }
    } else {
      // No transform: temporarily move children into this group's parent
      // coordinate space and pretend this group is at the origin (arc trick —
      // keeps localToStage coordinates correct during child.draw()).
      const offsetX = this.x, offsetY = this.y;
      this.x = 0; this.y = 0;
      try {
        for (const child of this.children) {
          child.parentAlpha = this.parentAlpha;
          if (!child.visible) continue;
          const cx = child.x, cy = child.y;
          if (!cullingArea || !child.cullable || this.overlapsCull(cullingArea, child)) {
            child.x = cx + offsetX + child.translation.x;
            child.y = cy + offsetY + child.translation.y;
            child.draw(batch);
            child.x = cx;
            child.y = cy;
          }
        }
      } finally {
        this.x = offsetX;
        this.y = offsetY;
      }
    }
  }

  private overlapsCull(area: Rect, child: Element, offX = 0, offY = 0): boolean {
    return child.x + offX <= area.x + area.width && child.y + offY <= area.y + area.height &&
      child.x + offX + child.width >= area.x && child.y + offY + child.height >= area.y;
  }

  protected applyTransform(batch: SpriteBatch): void {
    batch.pushTransform();
    batch.translate(this.x + this.originX, this.y + this.originY);
    if (this.rotation !== 0) batch.rotate(this.rotation);
    if (this.scaleX !== 1 || this.scaleY !== 1) batch.scale(this.scaleX, this.scaleY);
    if (this.originX !== 0 || this.originY !== 0) batch.translate(-this.originX, -this.originY);
  }

  protected resetTransform(batch: SpriteBatch): void {
    batch.popTransform();
  }

  getCullingArea(): Rect | null { return this.cullingArea; }
  setCullingArea(area: Rect | null): void { this.cullingArea = area; }

  hit(x: number, y: number, touchable: boolean): Element | null {
    if (touchable && this.touchable === 'disabled') return null;
    const point = new Vec2();
    const cullingArea = this.cullingArea;
    for (let i = this.children.length - 1; i >= 0; i--) {
      const child = this.children[i];
      // arc skips culled children during hit testing too (culling rect is
      // tested against the child's translated position — Group.java:198)
      if (!child.visible
        || (child.cullable && cullingArea != null
          && !this.overlapsCull(cullingArea, child, child.translation.x, child.translation.y))) continue;
      point.set(x, y);
      child.parentToLocalCoordinates(point);
      const hit = child.hit(point.x, point.y, touchable);
      if (hit != null) return hit;
    }
    return super.hit(x, y, touchable);
  }

  /** Called when actors are added to or removed from the group. */
  protected childrenChanged(): void { /* override */ }

  /** Recursively iterates through every descendant. */
  forEach(cons: (e: Element) => void): void {
    for (const e of this.children) {
      cons(e);
      if (e instanceof Group) (e as Group).forEach(cons);
    }
  }

  /** Adds an element that draws a rect over the whole group. */
  fill(rect: DrawRect): Element {
    const e = new FillElement(rect);
    this.addChild(e);
    return e;
  }

  /** Adds a fill-parent table built by cons. */
  fillTable(cons: (t: Group) => void): void {
    if (!elementHooks.createTable) throw new Error('Table not loaded yet');
    const table = elementHooks.createTable();
    (table as unknown as { fillParent: boolean }).fillParent = true;
    this.addChild(table);
    cons(table);
  }

  /** Adds an actor as a child, removing it from its previous parent. */
  addChild(actor: Element): void {
    if (actor.parent != null) {
      if (actor.parent === this) return;
      actor.parent.removeChild(actor, false);
    }
    this.children.push(actor);
    actor.parent = this;
    actor.setScene(this.getScene());
    this.childrenChanged();
  }

  addChildAt(index: number, actor: Element): void {
    if (actor.parent != null) {
      if (actor.parent === this) return;
      actor.parent.removeChild(actor, false);
    }
    if (index >= this.children.length) this.children.push(actor);
    else this.children.splice(index, 0, actor);
    actor.parent = this;
    actor.setScene(this.getScene());
    this.childrenChanged();
  }

  addChildBefore(actorBefore: Element, actor: Element): void {
    const index = this.children.indexOf(actorBefore);
    if (index === -1) { this.addChild(actor); return; }
    if (actor.parent != null) {
      if (actor.parent === this) return;
      actor.parent.removeChild(actor, false);
    }
    this.children.splice(index, 0, actor);
    actor.parent = this;
    actor.setScene(this.getScene());
    this.childrenChanged();
  }

  addChildAfter(actorAfter: Element, actor: Element): void {
    const index = this.children.indexOf(actorAfter);
    if (index === -1 || index === this.children.length - 1) this.addChild(actor);
    else {
      if (actor.parent != null) {
        if (actor.parent === this) return;
        actor.parent.removeChild(actor, false);
      }
      this.children.splice(index + 1, 0, actor);
      actor.parent = this;
      actor.setScene(this.getScene());
    }
    this.childrenChanged();
  }

  removeChild(actor: Element): boolean;
  removeChild(actor: Element, unfocus: boolean): boolean;
  removeChild(actor: Element, unfocus?: boolean): boolean {
    const idx = this.children.indexOf(actor);
    if (idx === -1) return false;
    this.children.splice(idx, 1);
    if (unfocus !== false) {
      const stage = this.getScene();
      if (stage != null) stage.unfocus(actor);
    }
    actor.parent = null;
    actor.setScene(null);
    this.childrenChanged();
    return true;
  }

  clearChildren(): void {
    const stage = this.getScene();
    for (const child of this.children) {
      if (stage != null) stage.unfocus(child);
      child.setScene(null);
      child.parent = null;
    }
    this.children.length = 0;
    this.childrenChanged();
  }

  clear(): void {
    super.clear();
    this.clearChildren();
  }

  /** First (recursive) descendant with the given name. */
  find<T extends Element = Element>(name: string): T | null {
    for (const child of this.children) {
      if (name === child.name) return child as T;
    }
    for (const child of this.children) {
      if (child instanceof Group) {
        const actor = (child as Group).find<T>(name);
        if (actor != null) return actor;
      }
    }
    return null;
  }

  findVisible<T extends Element = Element>(name: string): T | null {
    for (const child of this.children) {
      if (name === child.name && child.visible) return child as T;
    }
    for (const child of this.children) {
      if (child instanceof Group && child.visible) {
        const actor = (child as Group).findVisible<T>(name);
        if (actor != null) return actor;
      }
    }
    return null;
  }

  findBy<T extends Element = Element>(pred: (e: Element) => boolean): T | null {
    for (const child of this.children) {
      if (pred(child)) return child as T;
    }
    for (const child of this.children) {
      if (child instanceof Group) {
        const actor = (child as Group).findBy<T>(pred);
        if (actor != null) return actor;
      }
    }
    return null;
  }

  setScene(stage: Scene | null): void {
    super.setScene(stage);
    for (const child of this.children) child.setScene(stage);
  }

  swapActor(first: number, second: number): boolean;
  swapActor(first: Element, second: Element): boolean;
  swapActor(first: number | Element, second: number | Element): boolean {
    if (typeof first === 'number' && typeof second === 'number') {
      const maxIndex = this.children.length;
      if (first < 0 || first >= maxIndex || second < 0 || second >= maxIndex) return false;
      const t = this.children[first];
      this.children[first] = this.children[second];
      this.children[second] = t;
      return true;
    }
    if (typeof first !== 'number' && typeof second !== 'number') {
      const fi = this.children.indexOf(first), si = this.children.indexOf(second);
      if (fi === -1 || si === -1) return false;
      return this.swapActor(fi, si);
    }
    return false;
  }

  getChildren(): Element[] { return this.children; }
  hasChildren(): boolean { return this.children.length > 0; }
  isTransform(): boolean { return this.transform; }
  setTransform(transform: boolean): void { this.transform = transform; }

  localToDescendantCoordinates(descendant: Element, localCoords: Vec2): Vec2 {
    const parent = descendant.parent;
    if (parent == null) throw new Error('Child is not a descendant.');
    if (parent !== this) this.localToDescendantCoordinates(parent, localCoords);
    descendant.parentToLocalCoordinates(localCoords);
    return localCoords;
  }
}
