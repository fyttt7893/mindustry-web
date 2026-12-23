/**
 * Dialog — port of arc.scene.ui.Dialog + Mindustry BaseDialog.
 *
 * Upstream uses the actions framework for show/hide fades; here a small
 * act()-based alpha tween is used instead (no actions system ported).
 * Mindustry's BaseDialog fills the screen and adds the accent title
 * underline.
 */
import { Element, Group, Align, InputListener, InputEvent, VisibilityEvent, VisibilityListener, ResizeListener, SceneResizeEvent, FocusListener, FocusEvent } from './element';
import { Table } from './table';
import type { Cell } from './table';
import { Label, LabelStyle, defaultFont, ScrollPane, Image } from './widgets';
import { Drawable, ColorDrawable } from './drawable';
import { Color } from '../graphics/color';
import { Core } from '../../core';
import { Draw } from '../graphics/batch';
import type { SpriteBatch } from '../graphics/batch';
import type { Font } from '../graphics/font';
import type { Scene } from './scene';
import { KeyCode } from '../input/input';
import { Vec2 } from '../util/math';
import { getSound } from '../audio/audio';

export class DialogStyle {
  background: Drawable | null = null;
  titleFont: Font | null = null;
  titleFontColor = Color.white.cpy();
  stageBackground: Drawable | null = null;
}

export function defaultDialogStyle(): DialogStyle {
  const s = new DialogStyle();
  s.titleFont = defaultFont();
  s.titleFontColor = new Color().setHex('#ffd37f'); // Pal.accent
  s.stageBackground = new ColorDrawable(0x000000e6); // black9
  return s;
}

export class Dialog extends Table {
  protected styleD: DialogStyle;
  protected isMovable = false;
  isModal = true;
  protected resizableV = false;
  protected centered = true;
  resizeBorder = 8;
  keepWithinStageFlag = true;
  /** when true, clicking the stage background hides the dialog */
  closeable = false;

  previousKeyboardFocus: Element | null = null;
  previousScrollFocus: Element | null = null;

  /** arc Dialog.ignoreTouchDown — attached while the hide fade runs, it
   *  cancels every touchDown that reaches the dialog. */
  protected ignoreTouchDown: InputListener = new (class extends InputListener {
    touchDown(event: InputEvent): boolean {
      event.cancel();
      return false;
    }
  })();

  /** arc Dialog.focusListener — while modal and topmost, cancels focus
   *  changes to elements outside this dialog. Attached whenever the dialog
   *  is removed from the scene (arc setScene(null) quirk, sic). */
  protected focusListener: FocusListener = Dialog.createFocusListener(this);

  readonly cont: Table;
  readonly buttons: Table;
  readonly title: Label;
  readonly titleTable: Table;

  // fade tween state (replaces arc Actions.fadeIn/fadeOut; Mindustry uses 0.1s)
  protected fadeDuration = 0.1;
  protected fadeTarget = 1;
  protected fadingOut = false;
  // root size last seen (fires SceneResizeEvent on change — arc Dialog.act)
  private lastRootWidth = -1;
  private lastRootHeight = -1;

  constructor(title: string, style?: DialogStyle) {
    super();
    this.touchable = 'enabled';
    this.setClip(true);

    const resolved = style ?? Core.scene?.getStyle<DialogStyle>('dialog') ?? defaultDialogStyle();
    this.styleD = resolved;

    this.title = new Label(title, new LabelStyle(resolved.titleFont, resolved.titleFontColor));
    this.title.setEllipsis(true);

    this.titleTable = new Table();
    this.titleTable.add(this.title).expandX().fillX().minWidth(0);
    this.add(this.titleTable).growX().row();

    this.setBackground(resolved.background);
    this.setWidth(150);
    this.setHeight(150);

    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;

    // bring to front on any touch (capture)
    this.addCaptureListener(new class extends InputListener {
      touchDown(_e: InputEvent, _x: number, _y: number, _pointer: number, _button: KeyCode | null): boolean {
        self.toFront();
        return false;
      }
    }());

    // modal input blocking: swallow events that reach the dialog itself
    this.addListener(new class extends InputListener {
      mouseMoved(_e: InputEvent, _x: number, _y: number): boolean { return self.isModal; }
      scrolled(_e: InputEvent, _x: number, _y: number, _ax: number, _ay: number): boolean { return self.isModal; }
      keyDown(_e: InputEvent, _keycode: KeyCode | null): boolean { return self.isModal; }
      keyUp(_e: InputEvent, _keycode: KeyCode | null): boolean { return self.isModal; }
      keyTyped(_e: InputEvent, _character: string): boolean { return self.isModal; }
      touchDown(_e: InputEvent, _x: number, _y: number, _pointer: number, _button: KeyCode | null): boolean {
        // backdrop click closes (only when the click hit the dialog itself,
        // i.e. its padding/empty area — children are hit first)
        if (self.closeable && !self.fadingOut) self.hide();
        return self.isModal;
      }
    }());

    this.setOrigin(Align.center);

    this.defaults().pad(3);
    this.add(this.cont = new Table()).expand().fill();
    this.row();
    this.add(this.buttons = new Table()).fillX();

    this.cont.defaults().pad(3);
    this.buttons.defaults().pad(3);

    // arc Dialog ctor tail: shown(this::updateScrollFocus) — gives inner
    // ScrollPanes the scene scroll focus (deferred, see updateScrollFocus).
    this.shown(() => this.updateScrollFocus());
  }

  getStyle(): DialogStyle { return this.styleD; }

  /** arc Dialog.setScene — the modal focus guard is attached while the
   *  dialog is NOT in a scene (and thus while it is shown after a hide). */
  setScene(stage: Scene | null): void {
    if (stage == null) this.addListener(this.focusListener);
    else this.removeListener(this.focusListener);
    super.setScene(stage);
  }

  private static createFocusListener(dialog: Dialog): FocusListener {
    const changed = (event: FocusEvent): void => {
      const stage = dialog.getScene();
      if (!dialog.isModal || stage == null) return;
      const children = stage.getElements().getChildren();
      if (children.length === 0 || children[children.length - 1] !== dialog) return; // not topmost
      const newFocusedActor = event.relatedActor;
      if (newFocusedActor != null && !newFocusedActor.isDescendantOf(dialog)
        && newFocusedActor !== dialog.previousKeyboardFocus && newFocusedActor !== dialog.previousScrollFocus) {
        event.cancel();
      }
    };
    return new (class extends FocusListener {
      keyboardFocusChanged(event: FocusEvent, _element: Element, _focused: boolean): void { if (!_focused) changed(event); }
      scrollFocusChanged(event: FocusEvent, _element: Element, _focused: boolean): void { if (!_focused) changed(event); }
    })();
  }

  setStyle(style: DialogStyle): void {
    if (style == null) throw new Error('style cannot be null.');
    this.styleD = style;
    this.setBackground(style.background);
    this.invalidateHierarchy();
  }

  act(delta: number): void {
    super.act(delta);

    const scene = this.getScene();
    if (scene != null) {
      this.keepWithinStageBounds();
      if (this.centered && !this.isMovable) this.centerWindow();

      // arc Dialog.act: fire a SceneResizeEvent when the scene root resizes
      // (drives ResizeListeners — dialogs rebuild on window resize).
      const rootW = scene.root.getWidth();
      const rootH = scene.root.getHeight();
      if (this.lastRootWidth >= 0 && this.lastRootHeight >= 0
        && (this.lastRootWidth !== rootW || this.lastRootHeight !== rootH)) {
        this.fire(new SceneResizeEvent());
      }
      this.lastRootWidth = rootW;
      this.lastRootHeight = rootH;

      // fade tween
      if (this.color.a !== this.fadeTarget) {
        const step = this.fadeDuration > 0 ? delta / this.fadeDuration : 1;
        if (this.color.a < this.fadeTarget) this.color.a = Math.min(this.fadeTarget, this.color.a + step);
        else this.color.a = Math.max(this.fadeTarget, this.color.a - step);
        if (this.fadingOut && this.color.a <= 0) {
          this.fadingOut = false;
          // W26-A (Issue 1): Java Dialog.hide(action) (arc Dialog.java, v160.8
          // decompile L586-591) runs the removal as the ACTION SEQUENCE
          // [fadeOut, removeListener(ignoreTouchDown, capture=true), remove()]
          // — the capture listener is explicitly REMOVED before the dialog
          // leaves the scene. The port only called remove(), leaving the
          // input-swallowing ignoreTouchDown capture listener attached
          // ("removed on next show()" — L362), i.e. dormant-but-armed if the
          // dialog instance is ever re-added by another path. 1:1 fix:
          // strip it at fade completion, before remove().
          this.removeCaptureListener(this.ignoreTouchDown);
          this.remove();
          return;
        }
      }
    }
  }

  draw(batch: SpriteBatch): void {
    const stage = this.getScene();

    if (stage != null && stage.getKeyboardFocus() == null) {
      // focus the topmost dialog
      const children = stage.getElements().getChildren();
      let highestDialog: Element | null = null;
      for (let i = children.length - 1; i >= 0; i--) {
        if (children[i] instanceof Dialog) {
          highestDialog = children[i];
          break;
        }
      }
      stage.setKeyboardFocus(highestDialog == null ? this : highestDialog);
    }

    if (this.styleD.stageBackground != null && stage != null) {
      const p1 = this.stageToLocalCoordinates(new Vec2(0, 0));
      const p2 = this.stageToLocalCoordinates(new Vec2(stage.getWidth(), stage.getHeight()));
      const c = this.color;
      const prev = Draw.getColor();
      Draw.color(c.r, c.g, c.b, c.a * this.parentAlpha);
      this.styleD.stageBackground.draw(batch,
        this.x + p1.x, this.y + p1.y,
        (this.x + p2.x) - (this.x + p1.x), (this.y + p2.y) - (this.y + p1.y));
      Draw.color(prev);
    }

    super.draw(batch);
  }

  hit(x: number, y: number, touchable: boolean): Element | null {
    const hit = super.hit(x, y, touchable);
    if (hit == null && this.isModal && (!touchable || this.touchable === 'enabled')) return this;
    return hit;
  }

  /** Centers the dialog in the scene. */
  centerWindow(): void {
    const scene = this.getScene() ?? Core.scene;
    if (!scene) return;
    this.setPosition(
      Math.round((scene.getWidth() - scene.marginLeft - scene.marginRight - this.getWidth()) / 2),
      Math.round((scene.getHeight() - scene.marginTop - scene.marginBottom - this.getHeight()) / 2));
  }

  isMovableFn(): boolean { return this.isMovable; }
  setMovable(isMovable: boolean): void { this.isMovable = isMovable; }
  isModalFn(): boolean { return this.isModal; }
  setModal(isModal: boolean): void { this.isModal = isModal; }
  setKeepWithinStage(keep: boolean): void { this.keepWithinStageFlag = keep; }
  isCentered(): boolean { return this.centered; }
  setCentered(center: boolean): void { this.centered = center; }
  isResizable(): boolean { return this.resizableV; }
  setResizable(isResizable: boolean): void { this.resizableV = isResizable; }
  setCloseable(closeable: boolean): void { this.closeable = closeable; }
  isCloseable(): boolean { return this.closeable; }
  setResizeBorder(resizeBorder: number): void { this.resizeBorder = resizeBorder; }

  protected keepWithinStageBounds(): void {
    if (!this.keepWithinStageFlag) return;
    this.keepInStage();
  }

  /** Focuses the first ScrollPane child (posted — arc defers via app.post so
   * it runs after show() sets the initial scroll focus to the dialog). */
  updateScrollFocus(): void {
    const scene = this.getScene() ?? Core.scene;
    if (!scene) return;
    Core.app?.post(() => {
      let done = false;
      this.forEach((child) => {
        if (done) return;
        if (child instanceof ScrollPane) {
          scene.setScrollFocus(child);
          done = true;
        }
      });
    });
  }

  /** Adds a show() listener. */
  shown(run: () => void): void {
    this.addListener(new class extends VisibilityListener {
      shown(): boolean {
        run();
        return false;
      }
    }());
  }

  /** Adds a hide() listener. */
  hidden(run: () => void): void {
    this.addListener(new class extends VisibilityListener {
      hidden(): boolean {
        run();
        return false;
      }
    }());
  }

  /** Runs the callback when this dialog is resized or shown. */
  resizedShown(run: () => void): void {
    this.resized(run);
    this.shown(run);
  }

  /** Adds a scene resize listener. */
  resized(run: () => void): void {
    this.resizedInvoke(false, run);
  }

  resizedInvoke(invoke: boolean, run: () => void): void {
    if (invoke) run();
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    this.addListener(new class extends ResizeListener {
      resized(): void {
        run();
        // arc: refocus scrollpanes automatically after a rebuild
        self.updateScrollFocus();
      }
    }());
  }

  /** Adds a listener for back/escape keys to hide this dialog. */
  closeOnBack(callback?: () => void): void {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    this.keyDown((key) => {
      if (key === KeyCode.escape || key === KeyCode.back) {
        // arc defers the hide to the next frame (Core.app.post)
        if (Core.app) Core.app.post(() => self.hide());
        else self.hide();
        callback?.();
      }
    });
  }

  isShown(): boolean { return this.getScene() != null; }

  /** Packs the dialog and adds it to the stage with a fade-in. */
  show(stage?: Scene): Dialog {
    const st = stage ?? Core.scene;
    if (!st) return this;

    // arc Dialog.show(stage, action): the clip from the constructor is
    // disabled and the transform enabled for the duration of the animation.
    this.setOrigin(Align.center);
    this.setClip(false);
    this.setTransform(true);

    this.fire(new VisibilityEvent(false));

    this.removeCaptureListener(this.ignoreTouchDown);

    this.previousKeyboardFocus = null;
    const actor = st.getKeyboardFocus();
    if (actor != null && !actor.isDescendantOf(this)) this.previousKeyboardFocus = actor;

    this.previousScrollFocus = null;
    const sActor = st.getScrollFocus();
    if (sActor != null && !sActor.isDescendantOf(this)) this.previousScrollFocus = sActor;

    this.pack();
    st.add(this);
    st.setKeyboardFocus(this);
    st.setScrollFocus(this);
    this.pack();

    this.color.a = 0;
    this.fadeTarget = 1;
    this.fadingOut = false;

    this.centerWindow();
    return this;
  }

  toggle(): void {
    if (this.isShown()) this.hide();
    else this.show();
  }

  /** Hides the dialog with a fade-out, then removes it. */
  hide(): void {
    if (!this.isShown()) return;
    // arc Dialog.hide(): clip off, transform on for the fade-out.
    this.setOrigin(Align.center);
    this.setClip(false);
    this.setTransform(true);

    this.fire(new VisibilityEvent(true));

    const stage = this.getScene();
    if (stage != null) {
      if (this.previousKeyboardFocus != null &&
        (this.previousKeyboardFocus.getScene() == null || !this.previousKeyboardFocus.visible)) {
        this.previousKeyboardFocus = null;
      }
      const actor = stage.getKeyboardFocus();
      if (actor == null || actor.isDescendantOf(this)) stage.setKeyboardFocus(this.previousKeyboardFocus);

      if (this.previousScrollFocus != null &&
        (this.previousScrollFocus.getScene() == null || !this.previousScrollFocus.visible)) {
        this.previousScrollFocus = null;
      }
      const sActor = stage.getScrollFocus();
      if (sActor == null || sActor.isDescendantOf(this)) stage.setScrollFocus(this.previousScrollFocus);
    }

    if (this.fadeDuration > 0 && this.color.a > 0) {
      // arc: addCaptureListener(ignoreTouchDown) — input is dead during the
      // fade-out; removed again on the next show().
      this.addCaptureListener(this.ignoreTouchDown);
      this.fadeTarget = 0;
      this.fadingOut = true;
    } else {
      this.remove();
    }
  }

  /** Fires the scene resize event to listeners. */
  fireResize(): void {
    this.fire(new SceneResizeEvent());
  }
}

/**
 * Mindustry BaseDialog — full-screen dialog with centered title and the
 * accent underline. The pause branch of shown()/hidden() is wired by the UI
 * wave per-dialog (shouldPause); the uiBack hide sound lives here (Java
 * BaseDialog.java L27-32).
 */
export class BaseDialog extends Dialog {
  protected titleImage: Image | null = null;

  constructor(title: string, style?: DialogStyle) {
    super(title, style ?? Core.scene?.getStyle<DialogStyle>('dialog') ?? defaultDialogStyle());
    this.setFillParent(true);
    this.title.setAlignment(Align.center);
    this.titleTable.row();
    // accent underline — 1:1 with Mindustry BaseDialog:
    // titleTable.image(Tex.whiteui, Pal.accent).growX().height(3f).pad(4f).get()
    this.titleImage = this.titleTable.image(new ColorDrawable(Color.white), new Color().setHex('#ffd37f'))
      .growX().height(3).pad(4).get();

    // Java BaseDialog.hidden (BaseDialog.java L27-32): the pause-resume branch
    // is wired per-dialog in the port (shouldPause/wasPaused live on the game
    // dialogs — W12-F3 D2/D5), but the uiBack sound plays on EVERY hide of
    // every BaseDialog (L31 Sounds.uiBack.play()) — the port never played it
    // (W12-R9b C3).
    this.hidden(() => {
      getSound('uiBack').play();
    });
  }

  setTitleColor(color: Color): void {
    this.title.setColor(color);
    this.titleImage?.setColor(color);
  }

  /** Places the buttons as an overlay on top of the content. */
  makeButtonOverlay(): void {
    this.clearChildren();
    this.add(this.titleTable).growX().row();
    this.stack(this.cont, this.buttons).grow();
    this.buttons.bottom();
  }

  addCloseListener(): void {
    this.closeOnBack();
  }

  addCloseButton(width = 210): void {
    this.buttons.defaults().size(width, 64);
    const text = (Core.bundle != null && Core.bundle.has('back')) ? Core.bundle.get('back') : 'Back';
    // Java BaseDialog.addCloseButton: buttons.button("@back", Icon.left, this::hide)
    // — the arc layer can't import mindustry's Icon, so ui.ts assigns the
    // resolved drawable into this static hook after icons load (W10-R3 #3).
    this.buttons.button(text, BaseDialog.backIcon, () => this.hide()).size(width, 64);
    this.addCloseListener();
  }

  /** Set by ui.ts to Icon.left once icons are loaded (arc can't import Icon). */
  static backIcon: import('./drawable').Drawable | null = null;
}
