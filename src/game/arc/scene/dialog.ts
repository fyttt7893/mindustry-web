/**
 * Dialog — port of arc.scene.ui.Dialog + Mindustry BaseDialog.
 *
 * Upstream uses the actions framework for show/hide fades; here a small
 * act()-based alpha tween is used instead (no actions system ported).
 * Mindustry's BaseDialog fills the screen and adds the accent title
 * underline.
 */
import { Element, Group, Align, InputListener, InputEvent, VisibilityEvent, VisibilityListener, ResizeListener, SceneResizeEvent } from './element';
import { Table } from './table';
import type { Cell } from './table';
import { Label, LabelStyle, defaultFont } from './widgets';
import { Drawable, ColorDrawable } from './drawable';
import { Color } from '../graphics/color';
import { Core } from '../../core';
import { Draw } from '../graphics/batch';
import type { SpriteBatch } from '../graphics/batch';
import type { Font } from '../graphics/font';
import type { Scene } from './scene';
import { KeyCode } from '../input/input';
import { Vec2 } from '../util/math';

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

  readonly cont: Table;
  readonly buttons: Table;
  readonly title: Label;
  readonly titleTable: Table;

  // fade tween state (replaces arc Actions.fadeIn/fadeOut; Mindustry uses 0.1s)
  protected fadeDuration = 0.1;
  protected fadeTarget = 1;
  protected fadingOut = false;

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
  }

  getStyle(): DialogStyle { return this.styleD; }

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

      // fade tween
      if (this.color.a !== this.fadeTarget) {
        const step = this.fadeDuration > 0 ? delta / this.fadeDuration : 1;
        if (this.color.a < this.fadeTarget) this.color.a = Math.min(this.fadeTarget, this.color.a + step);
        else this.color.a = Math.max(this.fadeTarget, this.color.a - step);
        if (this.fadingOut && this.color.a <= 0) {
          this.fadingOut = false;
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

  /** Focuses the first ScrollPane child (posted). */
  updateScrollFocus(): void {
    const scene = this.getScene();
    if (!scene) return;
    let done = false;
    this.forEach((child) => {
      if (done) return;
      const c = child as unknown as { requestScroll?: () => void };
      if (typeof c.requestScroll === 'function') {
        c.requestScroll();
        done = true;
      }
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
    this.addListener(new class extends ResizeListener {
      resized(): void {
        run();
      }
    }());
  }

  /** Adds a listener for back/escape keys to hide this dialog. */
  closeOnBack(callback?: () => void): void {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    this.keyDown((key) => {
      if (key === KeyCode.escape || key === KeyCode.back) {
        self.hide();
        callback?.();
      }
    });
  }

  isShown(): boolean { return this.getScene() != null; }

  /** Packs the dialog and adds it to the stage with a fade-in. */
  show(stage?: Scene): Dialog {
    const st = stage ?? Core.scene;
    if (!st) return this;

    this.setOrigin(Align.center);

    this.fire(new VisibilityEvent(false));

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
 * accent underline. Pause/Sounds behavior is wired by the UI wave via
 * shown()/hidden() listeners.
 */
export class BaseDialog extends Dialog {
  protected titleImage: Element | null = null;

  constructor(title: string, style?: DialogStyle) {
    super(title, style ?? Core.scene?.getStyle<DialogStyle>('dialog') ?? defaultDialogStyle());
    this.setFillParent(true);
    this.title.setAlignment(Align.center);
    this.titleTable.row();
    // accent underline (Mindustry: Tex.whiteui tinted Pal.accent)
    const underline = new ColorDrawable(new Color().setHex('#ffd37f'));
    const image = new (class extends Element {
      draw(batch: SpriteBatch): void {
        underline.draw(batch, this.x, this.y, this.getWidth(), this.getHeight());
      }
    })();
    this.titleImage = image;
    this.titleTable.add(image).growX().height(3).pad(4);
  }

  setTitleColor(color: Color): void {
    this.title.setColor(color);
    // underline keeps the accent color like Mindustry's titleImage tint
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
    this.buttons.button(text, () => this.hide()).size(width, 64);
    this.addCloseListener();
  }
}
