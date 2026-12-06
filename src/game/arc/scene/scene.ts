/**
 * Scene — port of arc.scene.Scene: root group, input routing (touch/mouse/
 * wheel/keys with capture + drag focus), hover enter/exit tracking, keyboard
 * and scroll focus with FocusEvents, a named style registry, and simple
 * tooltips.
 *
 * Coordinate system: y-down; stage coordinates equal screen/canvas pixels
 * (the UI camera is a fullscreen ortho projection managed by the batch).
 */
import { Group, Element, InputEvent, InputListener, FocusEvent, SceneEvent, Align } from './element';
import type { EventListener, Touchable } from './element';
import { Table } from './table';
import { installWidgetFactories, Label, TextField } from './widgets';
import { Dialog } from './dialog';
import { ColorDrawable } from './drawable';
import { Color } from '../graphics/color';
import { Vec2, Scl } from '../util/math';
import { Core } from '../../core';
import type { SpriteBatch } from '../graphics/batch';
import { KeyCode } from '../input/input';
import { mat4Ortho } from '../graphics/camera';

// make sure Table gains its widget factories before any UI is built
installWidgetFactories();

interface TouchFocus {
  listener: EventListener;
  listenerActor: Element;
  target: Element;
  pointer: number;
  button: KeyCode | null;
}

export class Scene {
  root: Group;
  batch: SpriteBatch;
  /** margins for fill layouts */
  marginLeft = 0;
  marginRight = 0;
  marginTop = 0;
  marginBottom = 0;

  protected widthV = 0;
  protected heightV = 0;
  private styleDefaults = new Map<string, unknown>();
  private tempCoords = new Vec2();
  private pointerOverActors: (Element | null)[] = new Array(20).fill(null);
  private pointerTouched: boolean[] = new Array(20).fill(false);
  private pointerScreenX: number[] = new Array(20).fill(0);
  private pointerScreenY: number[] = new Array(20).fill(0);
  private touchFocuses: TouchFocus[] = [];
  private mouseScreenX = 0;
  private mouseScreenY = 0;
  private mouseOverElement: Element | null = null;
  private keyboardFocusEl: Element | null = null;
  private scrollFocusEl: Element | null = null;
  private actionsRequestRendering = true;

  // tooltip state
  private tooltipTimer = 0;
  private tooltipTable: Table | null = null;
  private tooltipText = '';

  constructor(batch: SpriteBatch, width = 0, height = 0) {
    this.batch = batch;
    this.widthV = width;
    this.heightV = height;
    this.root = new Group();
    this.root.touchable = 'childrenOnly';
    this.root.setScene(this);
    this.root.setSize(width, height);
  }

  // -- styles ---------------------------------------------------------------

  getStyle<T>(name: string): T | null {
    return (this.styleDefaults.get(name) as T | undefined) ?? null;
  }

  hasStyle(name: string): boolean { return this.styleDefaults.has(name); }

  addStyle(name: string, style: unknown): void {
    this.styleDefaults.set(name, style);
  }

  // -- queries ----------------------------------------------------------------

  getHoverElement(): Element | null { return this.mouseOverElement; }

  hasField(): boolean { return this.getKeyboardFocus() instanceof TextField; }

  hasMouse(): boolean { return this.getHoverElement() != null; }

  hasMouseAt(mousex: number, mousey: number): boolean { return this.hit(mousex, mousey, true) != null; }

  hasDialog(): boolean {
    // arc: scrollFocus instanceof Dialog || keyboardFocus is (descendant of)
    // any Dialog — isDescendantOf(pred) includes the element itself.
    if (this.getScrollFocus() instanceof Dialog) return true;
    let e: Element | null = this.getKeyboardFocus();
    while (e != null) {
      if (e instanceof Dialog) return true;
      e = e.parent;
    }
    return false;
  }

  hasKeyboard(): boolean { return this.getKeyboardFocus() != null; }
  hasScroll(): boolean { return this.getScrollFocus() != null; }

  getDialog(): Dialog | null {
    const kb = this.getKeyboardFocus();
    if (kb instanceof Dialog) return kb;
    const sf = this.getScrollFocus();
    if (sf instanceof Dialog) return sf;
    return null;
  }

  // -- main loop ---------------------------------------------------------------

  draw(): void {
    if (!this.root.visible) return;
    // fullscreen y-down ortho projection (0..w, 0..h — top-left origin)
    if (this.projW !== this.widthV || this.projH !== this.heightV || this.projectionDirty) {
      this.projW = this.widthV;
      this.projH = this.heightV;
      mat4Ortho(this.projection, 0, Math.max(1, this.widthV), Math.max(1, this.heightV), 0, -100, 100);
      this.projectionDirty = false;
    }
    this.batch.setProjection(this.projection);
    this.batch.begin();
    this.root.draw(this.batch);
    this.drawTooltip(this.batch);
    this.batch.end();
  }

  private projection = new Float32Array(16);
  private projW = -1;
  private projH = -1;
  private projectionDirty = true;

  act(delta: number): void {
    this.root.x = this.marginLeft;
    this.root.y = this.marginTop;
    this.root.setSize(this.getWidth() - this.marginLeft - this.marginRight,
      this.getHeight() - this.marginTop - this.marginBottom);

    // update over-actors for active pointers (enter/exit without new events)
    for (let pointer = 0; pointer < this.pointerOverActors.length; pointer++) {
      const overLast = this.pointerOverActors[pointer];
      if (!this.pointerTouched[pointer]) {
        if (overLast != null) {
          this.pointerOverActors[pointer] = null;
          this.screenToStageCoordinates(this.tempCoords.set(this.pointerScreenX[pointer], this.pointerScreenY[pointer]));
          const event = new InputEvent();
          event.type = 'exit';
          event.stageX = this.tempCoords.x;
          event.stageY = this.tempCoords.y;
          event.relatedActor = overLast;
          event.pointer = pointer;
          overLast.fire(event);
        }
        continue;
      }
      this.pointerOverActors[pointer] = this.fireEnterAndExit(overLast, this.pointerScreenX[pointer], this.pointerScreenY[pointer], pointer);
    }
    // mouse hover (pointer -1)
    // Java: Scene.java L181-189 — desktop/web fires enter/exit for the mouse
    // element; MOBILE (no real mouse) skips enter/exit entirely and only
    // refreshes the over-element with a raw hit() — hover styles never flash
    // while a finger drags across the UI, and hover-only listeners stay cold.
    if (!sceneIsMobile()) {
      this.mouseOverElement = this.fireEnterAndExit(this.mouseOverElement, this.mouseScreenX, this.mouseScreenY, -1);
    } else {
      this.mouseOverElement = this.hit(this.mouseScreenX, this.mouseScreenY, true);
    }

    if (this.scrollFocusEl != null && (!this.scrollFocusEl.visible || this.scrollFocusEl.getScene() == null)) this.scrollFocusEl = null;
    if (this.keyboardFocusEl != null && (!this.keyboardFocusEl.visible || this.keyboardFocusEl.getScene() == null)) this.keyboardFocusEl = null;

    if (this.scrollFocusEl != null) {
      let curr: Element | null = this.scrollFocusEl;
      while (curr != null && curr.parent != null) {
        if (!curr.visible) {
          this.scrollFocusEl = null;
          break;
        }
        curr = curr.parent;
      }
    }

    this.root.act(delta);

    // tooltip timing
    const over = this.mouseOverElement;
    if (over != null && over.tooltipText != null && over.tooltipText.length > 0) {
      this.tooltipTimer += delta;
    } else {
      this.tooltipTimer = 0;
    }
  }

  find<T extends Element = Element>(name: string): T | null { return this.root.find<T>(name); }
  findVisible<T extends Element = Element>(name: string): T | null { return this.root.findVisible<T>(name); }
  findBy<T extends Element = Element>(pred: (e: Element) => boolean): T | null { return this.root.findBy<T>(pred); }

  /** Adds and returns a table that fills the whole scene. */
  table(cons?: (t: Table) => void): Table {
    const table = new Table();
    table.setFillParent(true);
    this.add(table);
    cons?.(table);
    return table;
  }

  private fireEnterAndExit(overLast: Element | null, screenX: number, screenY: number, pointer: number): Element | null {
    this.screenToStageCoordinates(this.tempCoords.set(screenX, screenY));
    const over = this.hit(this.tempCoords.x, this.tempCoords.y, true);
    if (over === overLast) return overLast;

    if (overLast != null) {
      const event = new InputEvent();
      event.stageX = this.tempCoords.x;
      event.stageY = this.tempCoords.y;
      event.pointer = pointer;
      event.type = 'exit';
      event.relatedActor = over;
      overLast.fire(event);
    }
    if (over != null) {
      const event = new InputEvent();
      event.stageX = this.tempCoords.x;
      event.stageY = this.tempCoords.y;
      event.pointer = pointer;
      event.type = 'enter';
      event.relatedActor = overLast;
      over.fire(event);
    }
    return over;
  }

  // -- input routing -----------------------------------------------------------

  /** Mouse press in canvas coords. button: 0 left, 1 middle, 2 right. */
  pointerDown(screenX: number, screenY: number, button = 0, pointer = 0): boolean {
    return this.touchDown(screenX, screenY, pointer, mouseButtonToCode(button));
  }

  pointerUp(screenX: number, screenY: number, button = 0, pointer = 0): boolean {
    return this.touchUp(screenX, screenY, pointer, mouseButtonToCode(button));
  }

  pointerMove(screenX: number, screenY: number): boolean {
    return this.mouseMoved(screenX, screenY);
  }

  pointerDrag(screenX: number, screenY: number, pointer = 0): boolean {
    return this.touchDragged(screenX, screenY, pointer);
  }

  wheel(amountY: number, amountX = 0): boolean {
    return this.scrolled(amountX, amountY);
  }

  touchDown(screenX: number, screenY: number, pointer: number, button: KeyCode | null): boolean {
    this.pointerTouched[pointer] = true;
    this.pointerScreenX[pointer] = screenX;
    this.pointerScreenY[pointer] = screenY;
    this.mouseScreenX = screenX;
    this.mouseScreenY = screenY;

    this.screenToStageCoordinates(this.tempCoords.set(screenX, screenY));

    const event = new InputEvent();
    event.type = 'touchDown';
    event.stageX = this.tempCoords.x;
    event.stageY = this.tempCoords.y;
    event.pointer = pointer;
    event.keyCode = button;
    event.button = button;

    const target = this.hit(this.tempCoords.x, this.tempCoords.y, true);
    if (target == null) {
      if (this.root.touchable === 'enabled') this.root.fire(event);
    } else {
      target.fire(event);
    }

    return event.handled;
  }

  touchDragged(screenX: number, screenY: number, pointer: number): boolean {
    this.pointerScreenX[pointer] = screenX;
    this.pointerScreenY[pointer] = screenY;
    this.mouseScreenX = screenX;
    this.mouseScreenY = screenY;

    if (this.touchFocuses.length === 0) return false;

    this.screenToStageCoordinates(this.tempCoords.set(screenX, screenY));

    const event = new InputEvent();
    event.type = 'touchDragged';
    event.stageX = this.tempCoords.x;
    event.stageY = this.tempCoords.y;
    event.pointer = pointer;

    for (const focus of this.touchFocuses.slice()) {
      if (focus.pointer !== pointer) continue;
      if (!this.touchFocuses.includes(focus)) continue; // focus already gone
      event.targetActor = focus.target;
      event.listenerActor = focus.listenerActor;
      if (focus.listener.handle(event)) event.handle();
    }

    return event.handled;
  }

  touchUp(screenX: number, screenY: number, pointer: number, button: KeyCode | null): boolean {
    this.pointerTouched[pointer] = false;
    this.pointerScreenX[pointer] = screenX;
    this.pointerScreenY[pointer] = screenY;

    if (this.touchFocuses.length === 0) return false;

    this.screenToStageCoordinates(this.tempCoords.set(screenX, screenY));

    const event = new InputEvent();
    event.type = 'touchUp';
    event.stageX = this.tempCoords.x;
    event.stageY = this.tempCoords.y;
    event.pointer = pointer;
    event.keyCode = button;
    event.button = button;

    for (const focus of this.touchFocuses.slice()) {
      if (focus.pointer !== pointer || focus.button !== button) continue;
      const idx = this.touchFocuses.indexOf(focus);
      if (idx === -1) continue; // focus already gone
      this.touchFocuses.splice(idx, 1);
      event.targetActor = focus.target;
      event.listenerActor = focus.listenerActor;
      if (focus.listener.handle(event)) event.handle();
    }

    return event.handled;
  }

  mouseMoved(screenX: number, screenY: number): boolean {
    this.mouseScreenX = screenX;
    this.mouseScreenY = screenY;

    this.screenToStageCoordinates(this.tempCoords.set(screenX, screenY));

    const event = new InputEvent();
    event.type = 'mouseMoved';
    event.stageX = this.tempCoords.x;
    event.stageY = this.tempCoords.y;

    let target = this.hit(this.tempCoords.x, this.tempCoords.y, true);
    if (target == null) target = this.root;

    target.fire(event);
    return event.handled;
  }

  scrolled(amountX: number, amountY: number): boolean {
    const target = this.scrollFocusEl == null ? this.root : this.scrollFocusEl;

    this.screenToStageCoordinates(this.tempCoords.set(this.mouseScreenX, this.mouseScreenY));

    const event = new InputEvent();
    event.type = 'scrolled';
    event.scrollAmountX = amountX;
    event.scrollAmountY = amountY;
    event.stageX = this.tempCoords.x;
    event.stageY = this.tempCoords.y;
    target.fire(event);
    return event.handled;
  }

  keyDown(keyCode: KeyCode): boolean {
    const target = this.keyboardFocusEl == null ? this.root : this.keyboardFocusEl;
    const event = new InputEvent();
    event.type = 'keyDown';
    event.keyCode = keyCode;
    target.fire(event);
    return event.handled;
  }

  keyUp(keyCode: KeyCode): boolean {
    const target = this.keyboardFocusEl == null ? this.root : this.keyboardFocusEl;
    const event = new InputEvent();
    event.type = 'keyUp';
    event.keyCode = keyCode;
    target.fire(event);
    return event.handled;
  }

  keyTyped(character: string): boolean {
    const target = this.keyboardFocusEl == null ? this.root : this.keyboardFocusEl;
    const event = new InputEvent();
    event.type = 'keyTyped';
    event.character = character;
    target.fire(event);
    return event.handled;
  }

  /** Releases every focus (e.g. canvas blur). */
  blur(): void {
    this.unfocusAll();
  }

  // -- touch focus (drag capture) -----------------------------------------------

  addTouchFocus(listener: EventListener, listenerActor: Element, target: Element, pointer: number, button: KeyCode | null): void {
    this.touchFocuses.push({ listener, listenerActor, target, pointer, button });
  }

  removeTouchFocus(listener: EventListener, listenerActor: Element, target: Element, pointer: number, button: KeyCode | null): void {
    for (let i = this.touchFocuses.length - 1; i >= 0; i--) {
      const focus = this.touchFocuses[i];
      if (focus.listener === listener && focus.listenerActor === listenerActor && focus.target === target
        && focus.pointer === pointer && focus.button === button) {
        this.touchFocuses.splice(i, 1);
      }
    }
  }

  cancelTouchFocus(actor?: Element): void {
    if (actor === undefined) {
      this.cancelTouchFocusExcept(null, null);
      return;
    }
    const event = new InputEvent();
    event.type = 'touchUp';
    event.stageX = Number.MIN_SAFE_INTEGER;
    event.stageY = Number.MIN_SAFE_INTEGER;
    event.touchFocusCancel = true;

    for (const focus of this.touchFocuses.slice()) {
      if (focus.listenerActor !== actor) continue;
      const idx = this.touchFocuses.indexOf(focus);
      if (idx === -1) continue;
      this.touchFocuses.splice(idx, 1);
      event.targetActor = focus.target;
      event.listenerActor = focus.listenerActor;
      event.pointer = focus.pointer;
      event.keyCode = focus.button;
      focus.listener.handle(event);
    }
  }

  cancelTouchFocusExcept(exceptListener: EventListener | null, exceptActor: Element | null): void {
    const event = new InputEvent();
    event.type = 'touchUp';
    event.stageX = Number.MIN_SAFE_INTEGER;
    event.stageY = Number.MIN_SAFE_INTEGER;
    event.touchFocusCancel = true;

    for (const focus of this.touchFocuses.slice()) {
      if (focus.listener === exceptListener && focus.listenerActor === exceptActor) continue;
      const idx = this.touchFocuses.indexOf(focus);
      if (idx === -1) continue;
      this.touchFocuses.splice(idx, 1);
      event.targetActor = focus.target;
      event.listenerActor = focus.listenerActor;
      event.pointer = focus.pointer;
      event.keyCode = focus.button;
      focus.listener.handle(event);
    }
  }

  // -- hierarchy -----------------------------------------------------------------

  add(actor: Element): void {
    this.root.addChild(actor);
  }

  getElements(): Group {
    return this.root;
  }

  addListener(listener: EventListener): boolean { return this.root.addListener(listener); }
  removeListener(listener: EventListener): boolean { return this.root.removeListener(listener); }
  addCaptureListener(listener: EventListener): boolean { return this.root.addCaptureListener(listener); }
  removeCaptureListener(listener: EventListener): boolean { return this.root.removeCaptureListener(listener); }

  clear(): void {
    this.unfocusAll();
    this.root.clear();
  }

  unfocusAll(): void {
    this.setScrollFocus(null);
    this.setKeyboardFocus(null);
    this.cancelTouchFocus();
  }

  unfocus(actor: Element): void {
    this.cancelTouchFocus(actor);
    if (this.scrollFocusEl != null && this.scrollFocusEl.isDescendantOf(actor)) this.setScrollFocus(null);
    if (this.keyboardFocusEl != null && this.keyboardFocusEl.isDescendantOf(actor)) this.setKeyboardFocus(null);
  }

  // -- focus ----------------------------------------------------------------------

  setKeyboardFocus(actor: Element | null): boolean {
    if (this.keyboardFocusEl === actor) return true;

    const event = new FocusEvent();
    event.type = 'focus';
    event.focusType = 'keyboard';
    const oldKeyboardFocus = this.keyboardFocusEl;
    if (oldKeyboardFocus != null) {
      event.focused = false;
      event.relatedActor = actor;
      event.targetActor = oldKeyboardFocus;
      oldKeyboardFocus.fire(event);
    }
    let success = !event.cancelled;
    if (success) {
      this.keyboardFocusEl = actor;
      if (actor != null) {
        event.focused = true;
        event.relatedActor = oldKeyboardFocus;
        event.targetActor = actor;
        actor.fire(event);
        success = !event.cancelled;
        if (!success) this.setKeyboardFocus(oldKeyboardFocus);
      }
    }
    return success;
  }

  getKeyboardFocus(): Element | null { return this.keyboardFocusEl; }

  setScrollFocus(actor: Element | null): boolean {
    if (this.scrollFocusEl === actor) return true;

    const event = new FocusEvent();
    event.type = 'focus';
    event.focusType = 'scroll';
    const oldScrollFocus = this.scrollFocusEl;
    if (oldScrollFocus != null) {
      event.focused = false;
      event.relatedActor = actor;
      event.targetActor = oldScrollFocus;
      oldScrollFocus.fire(event);
    }
    let success = !event.cancelled;
    if (success) {
      this.scrollFocusEl = actor;
      if (actor != null) {
        event.focused = true;
        event.relatedActor = oldScrollFocus;
        event.targetActor = actor;
        actor.fire(event);
        success = !event.cancelled;
        if (!success) this.setScrollFocus(oldScrollFocus);
      }
    }
    return success;
  }

  getScrollFocus(): Element | null { return this.scrollFocusEl; }

  // -- coordinates ---------------------------------------------------------------

  getWidth(): number { return this.widthV; }
  getHeight(): number { return this.heightV; }

  resize(width: number, height: number): void {
    this.widthV = width;
    this.heightV = height;
    this.root.setSize(width, height);
    this.projectionDirty = true;
  }

  hit(stageX: number, stageY: number, touchable: boolean): Element | null {
    this.root.parentToLocalCoordinates(this.tempCoords.set(stageX, stageY));
    return this.root.hit(this.tempCoords.x, this.tempCoords.y, touchable);
  }

  /** fullscreen y-down canvas: stage == screen */
  screenToStageCoordinates(screenCoords: Vec2): Vec2 {
    return screenCoords;
  }

  stageToScreenCoordinates(stageCoords: Vec2): Vec2 {
    return stageCoords;
  }

  getActionsRequestRendering(): boolean { return this.actionsRequestRendering; }
  setActionsRequestRendering(v: boolean): void { this.actionsRequestRendering = v; }

  // -- tooltips --------------------------------------------------------------------

  protected ensureTooltip(text: string): Table {
    if (this.tooltipTable != null && this.tooltipText === text) return this.tooltipTable;
    const table = new Table();
    // Java UI.addDescTooltip (core/UI.java L388-395): Styles.black8 bg
    // (whiteui.tint(0,0,0,0.8), Styles.java L108 → 0x000000cc), table margin
    // 4, lightGray text (was 0x000000c8 bg, white text, pad 5 — W12-R3 D12).
    table.background(new ColorDrawable(0x000000cc));
    table.margin(4);
    table.add(new Label(text)).color(Color.lightGray);
    table.pack();
    this.tooltipTable = table;
    this.tooltipText = text;
    return table;
  }

  protected drawTooltip(batch: SpriteBatch): void {
    // Java arc Tooltip.enter (Tooltip.java L135-136): `if(Core.app.isMobile())
    // return;` — hover tooltips NEVER appear on mobile; the only mobile
    // tooltips are explicit long-press ones (LCanvas palette, allowMobile),
    // which draw through their own tables, not this scene mechanism.
    if (sceneIsMobile()) return;
    const over = this.mouseOverElement;
    if (over == null || over.tooltipText == null || over.tooltipText.length === 0) return;
    if (this.tooltipTimer < 0.6) return;
    const tip = this.ensureTooltip(over.tooltipText);
    let x = this.mouseScreenX + 14;
    // Java UI.java L139-142: `if(mobile) Tooltips.getInstance().offsetY +=
    // Scl.scl(60f)` — lifts the tooltip clear of the finger on touch (arc
    // Tooltips default offsetY=19; the port's base offset is 18, drawn
    // below-right of the pointer in this y-down scene). Mobile flag comes from
    // the boot global — the arc layer must not import mindustry/vars.
    const mobile = (globalThis as unknown as { __mindustryMobile__?: boolean }).__mindustryMobile__ === true;
    let y = this.mouseScreenY + 18 + (mobile ? Scl.sclx(60) : 0);
    if (x + tip.getWidth() > this.getWidth()) x = this.mouseScreenX - tip.getWidth() - 8;
    if (y + tip.getHeight() > this.getHeight()) y = this.mouseScreenY - tip.getHeight() - 8;
    tip.setPosition(Math.max(0, x), Math.max(0, y));
    tip.draw(batch);
  }
}

/** Java Core.app.isMobile() for the arc layer — set from Vars.mobile at boot
 * (mindustry/core/vars.ts) so the engine stays decoupled from game code. */
function sceneIsMobile(): boolean {
  return (globalThis as unknown as { __mindustryMobile__?: boolean }).__mindustryMobile__ === true;
}

function mouseButtonToCode(button: number): KeyCode {
  switch (button) {
    case 1: return KeyCode.mouseMiddle;
    case 2: return KeyCode.mouseRight;
    default: return KeyCode.mouseLeft;
  }
}

// unused import guards (kept for API completeness)
void Align;
void SceneEvent;
void InputListener;
void Core;
