/**
 * Scene2D widgets — port of arc.scene.ui.*
 * (Label, Image, Button, TextButton, ImageButton, CheckBox, Slider,
 * ProgressBar, TextField, ScrollPane, ButtonGroup) plus
 * installWidgetFactories() which augments Table.prototype with the
 * Mindustry widget factories (button/field/slider/check/pane/...).
 *
 * Styles are plain objects matching the arc style classes; defaults come
 * from the Scene style registry ("label", "button", "textButton", ...) and
 * fall back to built-ins so widgets work before UI.load().
 */
import { Element, Group, Align, InputListener, ClickListener, ChangeEvent, ChangeListener, FocusEvent, FocusListener, isDisabledElem, isMobileApp } from './element';
import type { InputEvent, EventListener, SceneEvent, Touchable } from './element';
import { Table, Cell, widgetRegistry } from './table';
import type { Drawable } from './drawable';
import { ColorDrawable, TextureRegionDrawable } from './drawable';
import { Color } from '../graphics/color';
import { TextureRegion } from '../graphics/region';
import { Draw, ScissorStack } from '../graphics/batch';
import type { SpriteBatch } from '../graphics/batch';
import type { Font, Glyph } from '../graphics/font';
import { Core } from '../../core';
import { Mathf, Vec2, Rect } from '../util/math';
import { KeyCode } from '../input/input';
import { SystemCursor, cursor as setCursor, restoreCursor } from '../graphics/cursor';

const tmpColor = new Color();

/** Resolves a named style from the scene registry. */
export function sceneStyle<T>(name: string): T | null {
  return (Core.scene?.getStyle(name) as T | undefined) ?? null;
}

export function defaultFont(): Font | null {
  const ls = sceneStyle<{ font: Font | null }>('label');
  if (ls?.font) return ls.font;
  return Core.fonts?.get('default') ?? null;
}

/** Base for all widget styles (arc.scene.style.Style). */
export class Style { }

// ---------------------------------------------------------------------------
// text helpers
// ---------------------------------------------------------------------------

/**
 * Wraps text into lines at wrapWidth via the GlyphLayout port (arc
 * FontData.getWrapIndex Font.java L907-917 + GlyphLayout.java wrap loop —
 * see Font.layoutInto). Vanilla behavior: breaks at whitespace; a run that
 * starts its line breaks BETWEEN ANY TWO GLYPHS (run.x==0 && wrapIndex==0 →
 * i-1 fallback) — vanilla CJK/mid-word breaking, replicated 1:1.
 *
 * Each returned line RE-EMITS markup color tags ([#rrggbbaa] via
 * Color.toString, '[]' pops, literal '[' re-escaped to '[[') so colors
 * survive across wrapped lines — labels re-parse and draw per line
 * (Label.draw), and a color opened on a previous line would otherwise be
 * lost (W14-R1 C1 markup desync).
 */
export function wrapText(font: Font, text: string, wrapWidth: number): string[] {
  if (text.length === 0) return [''];
  if (wrapWidth <= 0) return text.split('\n');
  const layout = font.getLayout(text, wrapWidth);
  const lines: string[] = [];
  let lineIndex = -1;
  let active: string | null = null; // '#rrggbbaa' of the open markup color; null = base
  for (const run of layout.runs) {
    if (run.lineIndex !== lineIndex) {
      while (lines.length < run.lineIndex) lines.push(''); // blank lines carry no runs
      lines.push('');
      lineIndex = run.lineIndex;
      active = null; // tags do not carry across lines — re-emit per line
    }
    const want = run.markup ? run.color.toString() : null;
    if (want !== active) {
      lines[lines.length - 1] += want == null ? '[]' : '[' + want + ']';
      active = want;
    }
    // run.text is glyph text ('[' escapes already collapsed) — re-escape.
    lines[lines.length - 1] += run.text.replace(/\[/g, '[[');
  }
  while (lines.length < layout.lines.length) lines.push('');
  return lines;
}

function applyEllipsis(font: Font, line: string, width: number, ellipsis: string): string {
  if (ellipsis == null || font.getWidth(line) <= width) return line;
  let s = line;
  while (s.length > 0 && font.getWidth(s + ellipsis) > width) s = s.slice(0, -1);
  return s + ellipsis;
}

// ---------------------------------------------------------------------------
// Scaling
// ---------------------------------------------------------------------------

export type Scaling = 'fit' | 'fill' | 'stretch' | 'x' | 'y';
export const Scaling = {
  fit: 'fit' as Scaling,
  fill: 'fill' as Scaling,
  stretch: 'stretch' as Scaling,
  x: 'x' as Scaling,
  y: 'y' as Scaling,
};

export function applyScaling(scaling: Scaling, sourceWidth: number, sourceHeight: number,
  targetWidth: number, targetHeight: number): Vec2 {
  switch (scaling) {
    case 'fit': {
      const scale = Math.min(targetWidth / sourceWidth, targetHeight / sourceHeight);
      return new Vec2(sourceWidth * scale, sourceHeight * scale);
    }
    case 'fill': {
      const scale = Math.max(targetWidth / sourceWidth, targetHeight / sourceHeight);
      return new Vec2(sourceWidth * scale, sourceHeight * scale);
    }
    case 'x': return new Vec2(targetWidth, sourceHeight * targetWidth / sourceWidth);
    case 'y': return new Vec2(sourceWidth * targetHeight / sourceHeight, targetHeight);
    default: return new Vec2(targetWidth, targetHeight);
  }
}

// ---------------------------------------------------------------------------
// Label
// ---------------------------------------------------------------------------

export class LabelStyle extends Style {
  font: Font | null = null;
  fontColor: Color | null = null;
  background: Drawable | null = null;

  constructor(font?: Font | null, fontColor?: Color | null) {
    super();
    this.font = font ?? null;
    this.fontColor = fontColor ?? null;
  }
}

export class Label extends Element {
  protected textStr = '';
  style: LabelStyle | null = null;
  protected labelAlign: number = Align.left;
  protected lineAlign: number = Align.left;
  protected wrap = false;
  protected wrapFit = false;
  protected lastPrefHeight = -1;
  protected prefSizeInvalid = true;
  protected prefW = 0;
  protected prefH = 0;
  fontScaleX = 1;
  fontScaleY = 1;
  protected fontScaleChanged = false;
  protected ellipsisStr: string | null = null;
  protected layoutLines: string[] = [];

  constructor(text: string | (() => string), style?: LabelStyle | null) {
    super();
    this.style = style ?? sceneStyle<LabelStyle>('label') ?? new LabelStyle(defaultFont(), Color.white);
    if (typeof text === 'function') {
      const prov = text;
      this.setText(prov());
      this.update(() => this.setText(prov()));
    } else {
      this.setText(text);
    }
    if (this.textStr.length > 0) this.setSize(this.getPrefWidth(), this.getPrefHeight());
  }

  getStyle(): LabelStyle | null { return this.style; }

  setStyle(style: LabelStyle): void {
    if (style == null) throw new Error('style cannot be null.');
    this.style = style;
    this.invalidateHierarchy();
  }

  setText(newText: string | (() => string)): void {
    if (typeof newText === 'function') {
      const prov = newText;
      this.update(() => this.setTextInternal(prov()));
      this.setTextInternal(prov());
      return;
    }
    this.setTextInternal(newText);
  }

  private setTextInternal(newText: string | null): void {
    if (newText == null) newText = '';
    // bundle resolution ($key / @key) like arc Label
    if (newText.length > 0 && (newText[0] === '$' || newText[0] === '@') && Core.bundle != null) {
      const key = newText.substring(1);
      newText = Core.bundle.has(key) ? Core.bundle.get(key) : newText;
    }
    if (this.textStr === newText) return;
    this.textStr = newText;
    this.invalidateHierarchy();
  }
  textEquals(other: string): boolean { return this.textStr === other; }
  getText(): string { return this.textStr; }

  invalidate(): void {
    super.invalidate();
    this.prefSizeInvalid = true;
  }

  private withScale<T>(fn: () => T): T {
    const font = this.style?.font;
    if (!font) return fn();
    const ox = font.data.scaleX, oy = font.data.scaleY;
    if (this.fontScaleChanged) font.data.setScale(this.fontScaleX, this.fontScaleY);
    try {
      return fn();
    } finally {
      if (this.fontScaleChanged) font.data.setScale(ox, oy);
    }
  }

  private computePrefSize(): void {
    this.prefSizeInvalid = false;
    const font = this.style?.font;
    if (!font) {
      this.prefW = 0;
      this.prefH = 0;
      return;
    }
    this.withScale(() => {
      let lines: string[];
      if (this.wrap && this.ellipsisStr == null) {
        let width = this.getWidth();
        if (this.style?.background != null) {
          width -= this.style.background.getLeftWidth() + this.style.background.getRightWidth();
        }
        lines = wrapText(font, this.textStr, width);
      } else {
        lines = this.textStr.split('\n');
      }
      let w = 0;
      for (const l of lines) w = Math.max(w, font.getWidth(l));
      this.prefW = w;
      // arc: prefSize.y = GlyphLayout.height = capHeight + (lines-1)*lineHeight
      // (data metrics are already font-scaled inside withScale); prefHeight
      // then subtracts descent*2 — arc's descent is negative, so it ADDS
      // 2*descent in this y-down port (Label.java L247-255 + GlyphLayout L302).
      this.prefH = font.capHeight
        + Math.max(0, lines.length - 1) * font.lineHeight
        + 2 * font.data.descent;
    });
  }

  layout(): void {
    const font = this.style?.font;
    if (!font) { this.layoutLines = []; return; }

    const wrap = this.wrap && this.ellipsisStr == null;
    if (wrap) {
      const prefHeight = this.getPrefHeight();
      if (prefHeight !== this.lastPrefHeight) {
        this.lastPrefHeight = prefHeight;
        this.invalidateHierarchy();
      }
    }

    let width = this.getWidth(), height = this.getHeight();
    let x = 0, y = 0;
    const background = this.style!.background;
    if (background != null) {
      x = background.getLeftWidth();
      y = background.getTopHeight();
      width -= background.getLeftWidth() + background.getRightWidth();
      height -= background.getTopHeight() + background.getBottomHeight();
    }

    this.withScale(() => {
      if (wrap) {
        this.layoutLines = wrapText(font, this.textStr, width);
      } else {
        // arc: ellipsis == null lays the full text out (may overflow); only
        // an explicit ellipsis truncates to the label width.
        this.layoutLines = this.ellipsisStr != null
          ? this.textStr.split('\n').map((l) => applyEllipsis(font, l, width, this.ellipsisStr!))
          : this.textStr.split('\n');
      }
    });
  }

  draw(batch: SpriteBatch): void {
    this.validate();
    const font = this.style?.font;
    if (this.style?.background != null) {
      const c = Draw.getColor();
      Draw.color(this.color.r, this.color.g, this.color.b, this.color.a * this.parentAlpha);
      this.style.background.draw(batch, this.x, this.y, this.width, this.height);
      Draw.color(c);
      void tmpColor;
    }
    if (!font || this.layoutLines.length === 0) return;

    tmpColor.setc(this.color);
    tmpColor.a *= this.parentAlpha;
    if (this.style?.fontColor != null) tmpColor.mul(this.style.fontColor);

    let x = 0, y = 0;
    let width = this.getWidth(), height = this.getHeight();
    const background = this.style!.background;
    if (background != null) {
      x = background.getLeftWidth();
      y = background.getTopHeight();
      width -= background.getLeftWidth() + background.getRightWidth();
      height -= background.getTopHeight() + background.getBottomHeight();
    }

    // arc Label.layout() with the font scale applied (withScale scales the
    // data metrics, so font.capHeight/lineHeight/descent below are scaled).
    // Font.draw's y is the CAP-LINE (top of capitals) — the same convention
    // as arc's FontCache (cache y = cap-line: +ascent in addText is cancelled
    // by the negated glyph yoffsets).
    this.withScale(() => {
      const lineH = font.lineHeight;
      const multi = this.wrap || this.textStr.includes('\n');
      // arc GlyphLayout.height = capHeight + (lines-1)*lineHeight
      const textHeight = multi
        ? font.capHeight + Math.max(0, this.layoutLines.length - 1) * lineH
        : font.capHeight;

      // vertical block alignment (y-down: top = small y; arc flips descent).
      // Center aligns the CAP box (arc Label.java L198-207 — no descent term).
      if ((this.labelAlign & Align.top) !== 0) y += font.data.descent;
      else if ((this.labelAlign & Align.bottom) !== 0) y += height - textHeight - font.data.descent;
      else y += (height - textHeight) / 2;

      // horizontal: align the text block per labelAlign (multi-line only)
      let blockWidth = width;
      if (multi) {
        let textWidth = 0;
        for (const line of this.layoutLines) textWidth = Math.max(textWidth, font.getWidth(line));
        blockWidth = Math.max(1, textWidth);
        if ((this.labelAlign & Align.left) === 0) {
          if ((this.labelAlign & Align.right) !== 0) x += width - textWidth;
          else x += (width - textWidth) / 2;
        }
      }

      const ox = this.x + x;
      for (const line of this.layoutLines) {
        // horizontal line alignment within the text block
        let lx = ox;
        if ((this.lineAlign & Align.right) !== 0) lx += blockWidth - font.getWidth(line);
        else if ((this.lineAlign & Align.left) === 0) lx += (blockWidth - font.getWidth(line)) / 2;
        font.draw(line, lx, this.y + y, tmpColor);
        y += lineH;
      }
    });
  }

  getMinWidth(): number { return this.wrap ? 0 : super.getMinWidth(); }

  getPrefWidth(): number {
    // Java: arc Label.java L231-233 — `if(style == null) return 0; if(wrap) return 0;`
    // Arc has NO wrapFit: a wrap label's pref width is always 0; the cell/parent
    // supplies the width (via minWidth/growX/width). This keeps PlacementFragment
    // requirement amounts single-line: width 0 → font.ts GlyphLayout.java L80-81
    // wrap guard fires (wrap disabled when targetWidth <= spaceXadvance*3).
    if (this.style == null || this.wrap) return 0;
    if (this.prefSizeInvalid) this.computePrefSize();
    let width = this.prefW;
    if (this.style.background != null) width += this.style.background.getLeftWidth() + this.style.background.getRightWidth();
    return width;
  }

  getPrefHeight(): number {
    if (this.style == null) return 0;
    if (this.prefSizeInvalid) this.computePrefSize();
    let height = this.prefH;
    if (this.style.background != null) height += this.style.background.getTopHeight() + this.style.background.getBottomHeight();
    return height;
  }

  setWrap(wrap: boolean, wrapFit = false): void {
    this.wrap = wrap;
    this.wrapFit = wrapFit;
    this.invalidateHierarchy();
  }

  getLabelAlign(): number { return this.labelAlign; }
  getLineAlign(): number { return this.lineAlign; }

  setAlignment(alignment: number): void;
  setAlignment(labelAlign: number, lineAlign: number): void;
  setAlignment(labelAlign: number, lineAlign?: number): void {
    this.labelAlign = labelAlign;
    const la = lineAlign ?? labelAlign;
    if ((la & Align.left) !== 0) this.lineAlign = Align.left;
    else if ((la & Align.right) !== 0) this.lineAlign = Align.right;
    else this.lineAlign = Align.center;
    this.invalidate();
  }

  setFontScale(scale: number): void;
  setFontScale(fontScaleX: number, fontScaleY: number): void;
  setFontScale(fontScaleX: number, fontScaleY?: number): void {
    const sy = fontScaleY ?? fontScaleX;
    this.fontScaleChanged = true;
    this.fontScaleX = fontScaleX;
    this.fontScaleY = sy;
    this.invalidateHierarchy();
  }

  getFontScaleX(): number { return this.fontScaleX; }
  getFontScaleY(): number { return this.fontScaleY; }
  setFontScaleX(v: number): void { this.setFontScale(v, this.fontScaleY); }
  setFontScaleY(v: number): void { this.setFontScale(this.fontScaleX, v); }

  setEllipsis(ellipsis: boolean | string | null): void {
    if (typeof ellipsis === 'string') this.ellipsisStr = ellipsis;
    else if (ellipsis === true) this.ellipsisStr = '...';
    else this.ellipsisStr = null;
  }

  toString(): string { return `${super.toString()}: ${this.textStr}`; }
}

// ---------------------------------------------------------------------------
// Image
// ---------------------------------------------------------------------------

export class Image extends Element {
  protected imageX = 0;
  protected imageY = 0;
  protected imageW = 0;
  protected imageH = 0;
  protected scaling: Scaling = 'stretch';
  protected align: number = Align.center;
  protected drawable: Drawable | null = null;

  constructor(drawable?: Drawable | TextureRegion | string | null, scaling: Scaling = 'stretch', align: number = Align.center) {
    super();
    if (typeof drawable === 'string') {
      const region = Core.atlas?.find(drawable) ?? null;
      this.setDrawable(region ? new TextureRegionDrawable(region) : null);
    } else if (drawable instanceof TextureRegion) {
      this.setDrawable(new TextureRegionDrawable(drawable));
    } else {
      this.setDrawable(drawable ?? null);
    }
    this.scaling = scaling;
    this.align = align;
    this.setSize(this.getPrefWidth(), this.getPrefHeight());
  }

  layout(): void {
    if (this.drawable == null) return;
    const regionWidth = this.drawable.getMinWidth();
    const regionHeight = this.drawable.getMinHeight();
    const width = this.getWidth();
    const height = this.getHeight();

    const size = applyScaling(this.scaling, regionWidth, regionHeight, width, height);
    this.imageW = size.x;
    this.imageH = size.y;

    if ((this.align & Align.left) !== 0) this.imageX = 0;
    else if ((this.align & Align.right) !== 0) this.imageX = Math.trunc(width - this.imageW);
    else this.imageX = Math.trunc(width / 2 - this.imageW / 2);

    // y-down: top = 0
    if ((this.align & Align.top) !== 0) this.imageY = 0;
    else if ((this.align & Align.bottom) !== 0) this.imageY = Math.trunc(height - this.imageH);
    else this.imageY = Math.trunc(height / 2 - this.imageH / 2);
  }

  draw(batch: SpriteBatch): void {
    this.validate();
    const c = Draw.getColor();
    Draw.color(this.color.r, this.color.g, this.color.b, this.color.a * this.parentAlpha);
    if (this.drawable != null) {
      if (this.drawable.drawTransformed) {
        this.drawable.drawTransformed(batch, this.x + this.imageX, this.y + this.imageY,
          this.originX - this.imageX, this.originY - this.imageY,
          this.imageW, this.imageH, this.scaleX, this.scaleY, this.rotation);
      } else {
        this.drawable.draw(batch, this.x + this.imageX, this.y + this.imageY,
          this.imageW * this.scaleX, this.imageH * this.scaleY);
      }
    }
    Draw.color(c);
  }

  getRegion(): TextureRegion | null {
    return this.drawable instanceof TextureRegionDrawable ? this.drawable.getRegion() : null;
  }

  getDrawable(): Drawable | null { return this.drawable; }

  setDrawable(drawable: Drawable | TextureRegion | string | null): void {
    let d: Drawable | null;
    if (typeof drawable === 'string') {
      const region = Core.atlas?.find(drawable) ?? null;
      d = region ? new TextureRegionDrawable(region) : null;
    } else if (drawable instanceof TextureRegion) {
      d = new TextureRegionDrawable(drawable);
    } else {
      d = drawable;
    }
    if (this.drawable === d) return;
    if (d != null) {
      if (this.getPrefWidth() !== d.getMinWidth() || this.getPrefHeight() !== d.getMinHeight()) this.invalidateHierarchy();
    } else {
      this.invalidateHierarchy();
    }
    this.drawable = d;
  }

  setScaling(scaling: Scaling): this {
    this.scaling = scaling;
    this.invalidate();
    return this;
  }

  setAlign(align: number): void {
    this.align = align;
    this.invalidate();
  }

  getMinWidth(): number { return 0; }
  getMinHeight(): number { return 0; }
  getPrefWidth(): number { return this.drawable != null ? this.drawable.getMinWidth() : 0; }
  getPrefHeight(): number { return this.drawable != null ? this.drawable.getMinHeight() : 0; }

  getImageX(): number { return this.imageX; }
  getImageY(): number { return this.imageY; }
  getImageWidth(): number { return this.imageW; }
  getImageHeight(): number { return this.imageH; }
}

// ---------------------------------------------------------------------------
// Button
// ---------------------------------------------------------------------------

export class ButtonStyle extends Style {
  up: Drawable | null = null;
  down: Drawable | null = null;
  over: Drawable | null = null;
  checked: Drawable | null = null;
  checkedOver: Drawable | null = null;
  disabled: Drawable | null = null;
  pressedOffsetX = 0; pressedOffsetY = 0;
  unpressedOffsetX = 0; unpressedOffsetY = 0;
  checkedOffsetX = 0; checkedOffsetY = 0;

  constructor(up?: Drawable | null, down?: Drawable | null, checked?: Drawable | null) {
    super();
    this.up = up ?? null;
    this.down = down ?? null;
    this.checked = checked ?? null;
  }

  static from(style: ButtonStyle): ButtonStyle {
    const s = new ButtonStyle();
    Object.assign(s, style);
    return s;
  }
}

/**
 * Java arc.scene.event.HandCursorListener.isDisabled
 * (HandCursorListener.java L41-43): the element — or any ancestor — is
 * disabled or invisible, in which case the hand cursor is suppressed
 * (HandCursorListener.java L25, checkEnabled).
 */
function handCursorDisabled(el: Element | null): boolean {
  return el !== null && ((!el.visible || isDisabledElem(el)) || handCursorDisabled(el.parent));
}

export class Button extends Table {
  /** press sound hook — the UI wave wires Sounds.click here */
  static clickSound: (() => void) | null = null;

  isChecked = false;
  protected isDisabledFlag = false;
  buttonGroup: ButtonGroup<Button> | null = null;
  protected disabledProvider: (() => boolean) | null = null;
  style: ButtonStyle | null = null;
  protected clickListener: ClickListener;
  programmaticChangeEvents = false;
  private lastPressedState = false;

  constructor(style?: ButtonStyle | Drawable) {
    super();
    this.touchable = 'enabled';
    const resolved = style == null
      ? sceneStyle<ButtonStyle>('button') ?? new ButtonStyle()
      : (style instanceof ButtonStyle ? style : new ButtonStyle(style));
    this.clickListener = new ClickListener();
    this.addListener(this.clickListener);
    // Java arc Button constructor (arc/scene/ui/Button.java L95):
    // addListener(new HandCursorListener()) — enter sets SystemCursor.hand,
    // exit restores (arc/scene/event/HandCursorListener.java L22-39), unless
    // the target/from element (or an ancestor) is disabled or invisible
    // (HandCursorListener.java L25 + L41-43 isDisabled).
    this.addListener(new class extends InputListener {
      enter(e: InputEvent, _x: number, _y: number, pointer: number, from: Element | null): void {
        if (pointer !== -1 || handCursorDisabled(e.targetActor) || handCursorDisabled(from)) return;
        setCursor(SystemCursor.hand);
      }
      exit(_e: InputEvent, _x: number, _y: number, pointer: number, _to: Element | null): void {
        if (pointer === -1) restoreCursor();
      }
    }());
    // internal toggle on click
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    this.addListener(new class extends ClickListener {
      clicked(_e: InputEvent, _x: number, _y: number): void {
        if (self.isDisabled()) return;
        self.setCheckedInternal(!self.isChecked, true);
      }
    }());
    this.setStyle(resolved);
    this.setSize(this.getPrefWidth(), this.getPrefHeight());
  }

  act(delta: number): void {
    super.act(delta);
    if (this.disabledProvider != null) {
      this.setDisabled(this.disabledProvider());
    }
  }

  setCheckedInternal(isChecked: boolean, fireEvent: boolean): void {
    if (this.isChecked === isChecked) return;
    if (this.buttonGroup != null && !this.buttonGroup.canCheck(this, isChecked)) return;
    this.isChecked = isChecked;
    this.disabled = this.isDisabledFlag;
    if (fireEvent) {
      const changeEvent = new ChangeEvent();
      if (this.fire(changeEvent)) this.isChecked = !isChecked;
    }
  }

  toggle(): void { this.setChecked(!this.isChecked); }

  isCheckedFn(): boolean { return this.isChecked; }

  setChecked(isChecked: boolean): void {
    this.setCheckedInternal(isChecked, this.programmaticChangeEvents);
  }

  /**
   * Overloads:
   *  - fire(event): arc Element.fire(SceneEvent) — full capture/bubble dispatch.
   *  - fire(): programmatic click ("btn.fire()" console/test idiom). Java arc has
   *    no no-arg Button.fire — the equivalent there is Element.fireClick()
   *    (Element.java L893), which runs clicked() on every ClickListener. This
   *    includes the internal toggle listener (which fires the ChangeEvent via
   *    setChecked(!checked, true) — Button.java L100-107) and every user
   *    .clicked(...) callback, so both listener kinds run. Disabled buttons do
   *    nothing (Java: clicked handlers check isDisabled()).
   */
  fire(event?: ChangeEvent | SceneEvent): boolean;
  fire(event?: SceneEvent): boolean {
    if (event === undefined) {
      if (this.isDisabled()) return false;
      this.fireClick();
      return false;
    }
    return super.fire(event);
  }

  isPressed(): boolean { return this.clickListener.isVisualPressed(); }
  isOver(): boolean { return this.clickListener.isOver(); }

  getClickListener(): ClickListener { return this.clickListener; }

  isDisabled(): boolean { return this.isDisabledFlag; }

  setDisabled(disabled: boolean | (() => boolean)): void {
    if (typeof disabled === 'function') {
      this.disabledProvider = disabled;
      this.isDisabledFlag = disabled();
    } else {
      this.isDisabledFlag = disabled;
      this.disabled = disabled;
    }
  }

  setProgrammaticChangeEvents(v: boolean): void { this.programmaticChangeEvents = v; }

  getStyle(): ButtonStyle | null { return this.style; }

  setStyle(style: ButtonStyle): void {
    if (style == null) throw new Error('style cannot be null.');
    this.style = style;

    let background: Drawable | null;
    if (this.isPressed() && !this.isDisabled()) {
      background = style.down == null ? style.up : style.down;
    } else {
      if (this.isDisabled() && style.disabled != null) background = style.disabled;
      else if (this.isChecked && style.checked != null) {
        background = (this.isOver() && style.checkedOver != null) ? style.checkedOver : style.checked;
      } else if (this.isOver() && style.over != null) background = style.over;
      else background = style.up;
    }
    this.setBackground(background);
  }

  getButtonGroup(): ButtonGroup<Button> | null { return this.buttonGroup; }

  draw(batch: SpriteBatch): void {
    this.validate();

    const isDisabled = this.isDisabled();
    const isPressed = this.isPressed();
    const isChecked = this.isChecked;
    const isOver = this.isOver();
    const style = this.style!;
    const pressed = this.clickListener.isPressed();
    if (pressed !== this.lastPressedState) {
      this.lastPressedState = pressed;
      if (pressed && !isDisabled) Button.clickSound?.();
    }

    let background: Drawable | null = null;
    if (isDisabled && style.disabled != null) background = style.disabled;
    else if (isPressed && style.down != null) background = style.down;
    else if (isChecked && style.checked != null) {
      background = (style.checkedOver != null && isOver) ? style.checkedOver : style.checked;
    } else if (isOver && style.over != null) background = style.over;
    else if (style.up != null) background = style.up;

    this.setBackground(background);

    let offsetX: number, offsetY: number;
    if (isPressed && !isDisabled) {
      offsetX = style.pressedOffsetX;
      offsetY = style.pressedOffsetY;
    } else if (isChecked && !isDisabled) {
      offsetX = style.checkedOffsetX;
      offsetY = style.checkedOffsetY;
    } else {
      offsetX = style.unpressedOffsetX;
      offsetY = style.unpressedOffsetY;
    }

    const children = this.getChildren();
    for (const child of children) child.moveBy(offsetX, offsetY);
    super.draw(batch);
    for (const child of children) child.moveBy(-offsetX, -offsetY);
  }

  getPrefWidth(): number {
    let width = super.getPrefWidth();
    const style = this.style!;
    if (style.up != null) width = Math.max(width, style.up.getMinWidth());
    if (style.down != null) width = Math.max(width, style.down.getMinWidth());
    if (style.checked != null) width = Math.max(width, style.checked.getMinWidth());
    return width;
  }

  getPrefHeight(): number {
    let height = super.getPrefHeight();
    const style = this.style!;
    if (style.up != null) height = Math.max(height, style.up.getMinHeight());
    if (style.down != null) height = Math.max(height, style.down.getMinHeight());
    if (style.checked != null) height = Math.max(height, style.checked.getMinHeight());
    return height;
  }

  getMinWidth(): number { return this.getPrefWidth(); }
  getMinHeight(): number { return this.getPrefHeight(); }
}

// ---------------------------------------------------------------------------
// TextButton
// ---------------------------------------------------------------------------

export class TextButtonStyle extends ButtonStyle {
  font: Font | null = null;
  fontColor: Color | null = null;
  downFontColor: Color | null = null;
  overFontColor: Color | null = null;
  checkedFontColor: Color | null = null;
  checkedOverFontColor: Color | null = null;
  disabledFontColor: Color | null = null;

  constructor(up?: Drawable | null, down?: Drawable | null, checked?: Drawable | null, font?: Font | null) {
    super(up, down, checked);
    this.font = font ?? null;
  }

  static from(style: TextButtonStyle): TextButtonStyle {
    const s = new TextButtonStyle();
    Object.assign(s, style);
    return s;
  }
}

export class TextButton extends Button {
  /** the wrapped Label (renamed from arc's `label` — Table.label() is a method) */
  protected labelEl: Label | null = null;
  declare style: TextButtonStyle | null;

  constructor(text: string, style?: TextButtonStyle) {
    const resolved = style ?? sceneStyle<TextButtonStyle>('textButton') ?? new TextButtonStyle(null, null, null, defaultFont());
    super(resolved);
    this.style = resolved;
    this.labelEl = new Label(text, new LabelStyle(resolved.font, resolved.fontColor));
    this.labelEl.setAlignment(Align.center);
    this.add(this.labelEl).grow().wrap();
    this.setSize(this.getPrefWidth(), this.getPrefHeight());
  }

  getStyle(): TextButtonStyle | null { return this.style; }

  setStyle(style: ButtonStyle): void {
    if (style == null) throw new Error('style cannot be null.');
    super.setStyle(style);
    this.style = style as TextButtonStyle;
    if (this.labelEl != null) {
      const textButtonStyle = style as TextButtonStyle;
      const labelStyle = this.labelEl.getStyle() ?? new LabelStyle();
      labelStyle.font = textButtonStyle.font;
      labelStyle.fontColor = textButtonStyle.fontColor;
      this.labelEl.setStyle(labelStyle);
    }
  }

  draw(batch: SpriteBatch): void {
    const style = this.style!;
    let fontColor: Color | null;
    if (this.isDisabled() && style.disabledFontColor != null) fontColor = style.disabledFontColor;
    else if (this.isPressed() && style.downFontColor != null) fontColor = style.downFontColor;
    else if (this.isChecked && style.checkedFontColor != null) {
      fontColor = (this.isOver() && style.checkedOverFontColor != null) ? style.checkedOverFontColor : style.checkedFontColor;
    } else if (this.isOver() && style.overFontColor != null) fontColor = style.overFontColor;
    else fontColor = style.fontColor;
    if (fontColor != null && this.labelEl?.getStyle()) {
      this.labelEl.getStyle()!.fontColor = fontColor;
    }
    super.draw(batch);
  }

  getLabel(): Label {
    return this.labelEl!;
  }

  getLabelCell(): Cell<Label> | null {
    return this.labelEl ? (this.getCell(this.labelEl) as unknown as Cell<Label> | null) : null;
  }

  getText(): string { return this.labelEl ? this.labelEl.getText() : ''; }
  setText(text: string): void { this.labelEl?.setText(text); }
}

// ---------------------------------------------------------------------------
// ImageButton
// ---------------------------------------------------------------------------

export class ImageButtonStyle extends ButtonStyle {
  imageUp: Drawable | null = null;
  imageDown: Drawable | null = null;
  imageOver: Drawable | null = null;
  imageChecked: Drawable | null = null;
  imageCheckedOver: Drawable | null = null;
  imageDisabled: Drawable | null = null;
  imageUpColor: Color | null = null;
  imageDownColor: Color | null = null;
  imageOverColor: Color | null = null;
  imageCheckedColor: Color | null = null;
  imageDisabledColor: Color | null = null;

  constructor(up?: Drawable | null, down?: Drawable | null, checked?: Drawable | null,
    imageUp?: Drawable | null, imageDown?: Drawable | null, imageChecked?: Drawable | null) {
    super(up, down, checked);
    this.imageUp = imageUp ?? null;
    this.imageDown = imageDown ?? null;
    this.imageChecked = imageChecked ?? null;
  }

  static from(style: ImageButtonStyle): ImageButtonStyle {
    const s = new ImageButtonStyle();
    Object.assign(s, style);
    return s;
  }
}

export class ImageButton extends Button {
  /** the icon Image (renamed from arc's `image` — Table.image() is a factory) */
  protected imageWidget: Image | null = null;
  declare style: ImageButtonStyle | null;

  constructor(icon?: Drawable | TextureRegion | string | null, style?: ImageButtonStyle) {
    // Java ImageButton(Drawable, ImageButtonStyle): super(new ImageButtonStyle(stylen))
    // then style.imageUp = icon — the passed style is COPIED, never mutated.
    // Shared styles (Styles.selecti/clearTogglei/...) must stay pristine or every
    // button built with one draws the LAST icon (build-bar placeholder bug).
    const base = style ?? sceneStyle<ImageButtonStyle>('imageButton') ?? new ImageButtonStyle();
    const resolved = ImageButtonStyle.from(base);
    if (icon != null) {
      if (typeof icon === 'string') {
        const region = Core.atlas?.find(icon) ?? null;
        if (region != null) resolved.imageUp = new TextureRegionDrawable(region);
      } else if (icon instanceof TextureRegion) {
        resolved.imageUp = new TextureRegionDrawable(icon);
      } else {
        resolved.imageUp = icon;
      }
    }
    super(resolved);
    this.style = resolved;
    let upRegion: TextureRegion | null = null;
    if (resolved.imageUp instanceof TextureRegionDrawable) upRegion = resolved.imageUp.getRegion();
    const white = Core.atlas?.find(Core.atlas?.has('whiteui') ? 'whiteui' : 'white') ?? null;
    this.imageWidget = new Image(upRegion ?? white, 'fit');
    this.add(this.imageWidget);
    this.setStyle(resolved);
    this.setSize(this.getPrefWidth(), this.getPrefHeight());
  }

  getStyle(): ImageButtonStyle | null { return this.style; }

  setStyle(style: ButtonStyle): void {
    super.setStyle(style);
    this.style = style as ImageButtonStyle;
    if (this.imageWidget != null) this.updateImage();
  }

  replaceImage(element: Element): void {
    this.getImageCell()?.setElement(element);
    this.addChild(element);
    this.imageWidget?.remove();
  }

  /** Updates the image drawable from the style by state. */
  protected updateImage(): void {
    const style = this.style!;
    let drawable: Drawable | null = null;
    if (this.isDisabled() && style.imageDisabled != null) drawable = style.imageDisabled;
    else if (this.isPressed() && style.imageDown != null) drawable = style.imageDown;
    else if (this.isChecked && style.imageChecked != null) {
      drawable = (style.imageCheckedOver != null && this.isOver()) ? style.imageCheckedOver : style.imageChecked;
    } else if (this.isOver() && style.imageOver != null) drawable = style.imageOver;
    else if (style.imageUp != null) drawable = style.imageUp;

    let color: Color | null = null;
    if (this.isDisabled() && style.imageDisabledColor != null) color = style.imageDisabledColor;
    else if (this.isPressed() && style.imageDownColor != null) color = style.imageDownColor;
    else if (this.isChecked && style.imageCheckedColor != null) color = style.imageCheckedColor;
    else if (this.isOver() && style.imageOverColor != null) color = style.imageOverColor;
    else if (style.imageUpColor != null) color = style.imageUpColor;

    this.imageWidget!.setDrawable(drawable);
    if (color != null) this.imageWidget!.setColor(color);
  }

  draw(batch: SpriteBatch): void {
    this.updateImage();
    super.draw(batch);
  }

  getImage(): Image {
    return this.imageWidget!;
  }

  getImageCell(): Cell<Image> | null {
    const c = this.imageWidget ? this.getCell(this.imageWidget) : null;
    return (c ?? (this.cells.length > 0 ? this.cells[0] : null)) as unknown as Cell<Image> | null;
  }

  resizeImage(size: number): void {
    this.getImageCell()?.size(size);
  }
}

// ---------------------------------------------------------------------------
// CheckBox
// ---------------------------------------------------------------------------

export class CheckBoxStyle extends TextButtonStyle {
  checkboxOn: Drawable | null = null;
  checkboxOff: Drawable | null = null;
  checkboxOver: Drawable | null = null;
  checkboxOnDisabled: Drawable | null = null;
  checkboxOffDisabled: Drawable | null = null;
  checkboxOnOver: Drawable | null = null;
}

export class CheckBox extends TextButton {
  protected checkboxImage: Image | null = null;
  protected imageCell: Cell<Image> | null = null;
  declare style: CheckBoxStyle | null;

  constructor(text: string, style?: CheckBoxStyle) {
    const resolved = style ?? sceneStyle<CheckBoxStyle>('checkBox') ?? (() => {
      const s = new CheckBoxStyle();
      s.font = defaultFont();
      s.fontColor = Color.white;
      const off = Core.atlas?.find('checkOff') ?? null;
      const on = Core.atlas?.find('checkOn') ?? null;
      s.checkboxOff = off ? new TextureRegionDrawable(off) : new ColorDrawable(Color.white);
      s.checkboxOn = on ? new TextureRegionDrawable(on) : new ColorDrawable(Color.green);
      return s;
    })();
    super(text, resolved);
    this.style = resolved;
    this.clearChildren();
    const label = this.getLabel();
    this.imageCell = this.add(this.checkboxImage = new Image(resolved.checkboxOff, 'stretch'));
    this.add(label).padLeft(4);
    label.setAlignment(Align.left);
    label.setWrap(false);
    this.setSize(this.getPrefWidth(), this.getPrefHeight());
  }

  getStyle(): CheckBoxStyle | null { return this.style; }

  draw(batch: SpriteBatch): void {
    const style = this.style!;
    let checkbox: Drawable | null = null;
    if (this.isDisabled()) {
      if (this.isChecked && style.checkboxOnDisabled != null) checkbox = style.checkboxOnDisabled;
      else checkbox = style.checkboxOffDisabled;
    }
    if (checkbox == null) {
      if (this.isChecked && this.isOver() && style.checkboxOnOver != null) checkbox = style.checkboxOnOver;
      else if (this.isChecked && style.checkboxOn != null) checkbox = style.checkboxOn;
      else if (this.isOver() && style.checkboxOver != null && !this.isDisabled()) checkbox = style.checkboxOver;
      else checkbox = style.checkboxOff;
    }
    this.checkboxImage?.setDrawable(checkbox);
    super.draw(batch);
  }

  getImage(): Image | null { return this.checkboxImage; }

  getImageCell(): Cell<Image> | null { return this.imageCell; }
}

// ---------------------------------------------------------------------------
// ProgressBar
// ---------------------------------------------------------------------------

export class ProgressBarStyle extends Style {
  background: Drawable | null = null;
  disabledBackground: Drawable | null = null;
  knob: Drawable | null = null;
  disabledKnob: Drawable | null = null;
  knobBefore: Drawable | null = null;
  knobAfter: Drawable | null = null;
  disabledKnobBefore: Drawable | null = null;
  disabledKnobAfter: Drawable | null = null;

  constructor(background?: Drawable | null, knob?: Drawable | null) {
    super();
    this.background = background ?? null;
    this.knob = knob ?? null;
  }
}

export class ProgressBar extends Element {
  readonly vertical: boolean;
  protected position = 0;
  protected disabledFlag = false;
  protected style: ProgressBarStyle;
  protected minV: number;
  protected maxV: number;
  protected stepSizeV: number;
  protected value = 0;
  protected animateFromValue = 0;
  protected animateDuration = 0;
  protected animateTime = 0;
  protected round = true;

  constructor(min: number, max: number, stepSize: number, vertical: boolean, style?: ProgressBarStyle) {
    super();
    if (min > max) throw new Error(`max must be > min. min,max: ${min}, ${max}`);
    if (stepSize <= 0) throw new Error(`stepSize must be > 0: ${stepSize}`);
    this.style = style ?? sceneStyle<ProgressBarStyle>('progressBar') ?? new ProgressBarStyle();
    this.minV = min;
    this.maxV = max;
    this.stepSizeV = stepSize;
    this.vertical = vertical;
    this.value = min;
    this.setSize(this.getPrefWidth(), this.getPrefHeight());
  }

  getStyle(): ProgressBarStyle { return this.style; }

  setStyle(style: ProgressBarStyle): void {
    if (style == null) throw new Error('style cannot be null.');
    this.style = style;
    this.invalidateHierarchy();
  }

  act(delta: number): void {
    super.act(delta);
    if (this.animateTime > 0) this.animateTime -= delta;
  }

  draw(batch: SpriteBatch): void {
    const style = this.style;
    const disabled = this.disabledFlag;
    const knob = this.getKnobDrawable();
    const bg = (disabled && style.disabledBackground != null) ? style.disabledBackground : style.background;
    const knobBefore = (disabled && style.disabledKnobBefore != null) ? style.disabledKnobBefore : style.knobBefore;
    const knobAfter = (disabled && style.disabledKnobAfter != null) ? style.disabledKnobAfter : style.knobAfter;

    const x = this.x;
    const y = this.y;
    const width = this.getWidth();
    const height = this.getHeight();
    const knobHeight = knob == null ? 0 : knob.getMinHeight();
    const knobWidth = knob == null ? 0 : knob.getMinWidth();
    const percent = this.getVisualPercent();

    const prev = Draw.getColor();
    Draw.color(this.color.r, this.color.g, this.color.b, this.color.a * this.parentAlpha);

    if (this.vertical) {
      let positionHeight = height;
      let bgTopHeight = 0, bgBottomHeight = 0;
      if (bg != null) {
        bg.draw(batch, Math.round(x + (width - bg.getMinWidth()) * 0.5), y, Math.round(bg.getMinWidth()), height);
        bgTopHeight = bg.getTopHeight();
        bgBottomHeight = bg.getBottomHeight();
        positionHeight -= bgTopHeight + bgBottomHeight;
      }
      let knobHeightHalf = 0;
      if (this.minV !== this.maxV) {
        if (knob == null) {
          knobHeightHalf = knobBefore == null ? 0 : knobBefore.getMinHeight() * 0.5;
          // y-down: fill grows from the bottom
          this.position = Math.min(positionHeight - knobHeightHalf, (positionHeight - knobHeightHalf) * percent);
          this.position = positionHeight - this.position;
        } else {
          knobHeightHalf = knobHeight * 0.5;
          this.position = Math.min(positionHeight - knobHeight, (positionHeight - knobHeight) * percent);
          this.position = positionHeight - this.position - knobHeight + bgBottomHeight;
        }
        this.position = Math.max(0, this.position);
      }
      if (knobBefore != null) {
        const beforeH = Math.max(0, positionHeight - this.position);
        knobBefore.draw(batch, Math.round(x + (width - knobBefore.getMinWidth()) * 0.5),
          Math.round(y + height - beforeH), Math.round(knobBefore.getMinWidth()), Math.round(beforeH));
      }
      if (knobAfter != null) {
        knobAfter.draw(batch, Math.round(x + (width - knobAfter.getMinWidth()) * 0.5),
          Math.round(y), Math.round(knobAfter.getMinWidth()), Math.round(this.position));
      }
      if (knob != null) {
        knob.draw(batch, Math.round(x + (width - knobWidth) * 0.5), Math.round(y + this.position),
          Math.round(knobWidth), Math.round(knobHeight));
      }
    } else {
      let positionWidth = width;
      let bgLeftWidth = 0;
      if (bg != null) {
        bg.draw(batch, x, y, width, height);
        bgLeftWidth = bg.getLeftWidth();
        positionWidth -= bgLeftWidth + bg.getRightWidth();
      }
      let knobWidthHalf = 0;
      if (this.minV !== this.maxV) {
        if (knob == null) {
          knobWidthHalf = knobBefore == null ? 0 : knobBefore.getMinWidth() * 0.5;
          this.position = (positionWidth - knobWidthHalf) * percent;
          this.position = Math.min(positionWidth - knobWidthHalf, this.position) + bgLeftWidth;
        } else {
          knobWidthHalf = knobWidth * 0.5;
          this.position = (positionWidth - knobWidth) * percent;
          this.position = Math.min(positionWidth - knobWidth, this.position) + bgLeftWidth;
        }
        this.position = Math.max(0, this.position);
      }
      if (knobBefore != null) {
        knobBefore.draw(batch, Math.round(x + bgLeftWidth), Math.round(y + (height - knobBefore.getMinHeight()) * 0.5),
          Math.round(this.position + knobWidthHalf - bgLeftWidth), Math.round(knobBefore.getMinHeight()));
      }
      if (knobAfter != null) {
        knobAfter.draw(batch, Math.round(x + this.position + knobWidthHalf), Math.round(y + (height - knobAfter.getMinHeight()) * 0.5),
          Math.round(width - this.position - knobWidthHalf), Math.round(knobAfter.getMinHeight()));
      }
      if (knob != null) {
        knob.draw(batch, Math.round(x + this.position), Math.round(y + (height - knobHeight) * 0.5),
          Math.round(knobWidth), Math.round(knobHeight));
      }
    }
    Draw.color(prev);
  }

  getValue(): number { return this.value; }

  getVisualValue(): number {
    if (this.animateTime > 0 && this.animateDuration > 0) {
      const t = 1 - this.animateTime / this.animateDuration;
      const smooth = t * t * (3 - 2 * t);
      return this.animateFromValue + (this.value - this.animateFromValue) * smooth;
    }
    return this.value;
  }

  getPercent(): number { return (this.value - this.minV) / (this.maxV - this.minV); }
  getVisualPercent(): number { return Mathf.clamp((this.getVisualValue() - this.minV) / (this.maxV - this.minV), 0, 1); }

  protected getKnobDrawable(): Drawable | null {
    return (this.disabledFlag && this.style.disabledKnob != null) ? this.style.disabledKnob : this.style.knob;
  }

  getKnobPosition(): number { return this.position; }

  setValue(value: number, fireChanged = true): boolean {
    value = this.clamp(Math.round(value / this.stepSizeV) * this.stepSizeV);
    const oldValue = this.value;
    if (value === oldValue) return false;
    const oldVisualValue = this.getVisualValue();
    this.value = value;
    const changeEvent = fireChanged ? new ChangeEvent() : null;
    const cancelled = changeEvent != null && this.fire(changeEvent);
    if (cancelled) this.value = oldValue;
    else if (this.animateDuration > 0) {
      this.animateFromValue = oldVisualValue;
      this.animateTime = this.animateDuration;
    }
    return !cancelled;
  }

  protected clamp(value: number): number { return Mathf.clamp(value, this.minV, this.maxV); }

  setRange(min: number, max: number): void {
    if (min > max) throw new Error('min must be <= max');
    this.minV = min;
    this.maxV = max;
    if (this.value < min) this.setValue(min);
    else if (this.value > max) this.setValue(max);
  }

  getPrefWidth(): number {
    if (this.vertical) {
      const knob = this.getKnobDrawable();
      const bg = this.style.background;
      return Math.max(knob == null ? 0 : knob.getMinWidth(), bg == null ? 0 : bg.getMinWidth());
    }
    return 140;
  }

  getPrefHeight(): number {
    if (this.vertical) return 140;
    const knob = this.getKnobDrawable();
    const bg = (this.disabledFlag && this.style.disabledBackground != null) ? this.style.disabledBackground : this.style.background;
    return Math.max(knob == null ? 0 : knob.getMinHeight(), bg == null ? 0 : bg.getMinHeight());
  }

  getMinValue(): number { return this.minV; }
  getMaxValue(): number { return this.maxV; }
  getStepSize(): number { return this.stepSizeV; }

  setStepSize(stepSize: number): void {
    if (stepSize <= 0) throw new Error(`steps must be > 0: ${stepSize}`);
    this.stepSizeV = stepSize;
  }

  setAnimateDuration(duration: number): void { this.animateDuration = duration; }
  setRound(round: boolean): void { this.round = round; }

  isDisabled(): boolean { return this.disabledFlag; }
  setDisabled(disabled: boolean): void { this.disabledFlag = disabled; this.disabled = disabled; }
  isVertical(): boolean { return this.vertical; }
}

// ---------------------------------------------------------------------------
// Slider
// ---------------------------------------------------------------------------

export class SliderStyle extends ProgressBarStyle {
  knobOver: Drawable | null = null;
  knobDown: Drawable | null = null;
}

export class Slider extends ProgressBar {
  protected draggingPointer: number | null = null;
  protected mouseOver = false;
  protected snapValues: number[] | null = null;
  protected snapThreshold = 0;

  constructor(min: number, max: number, stepSize: number, vertical = false, style?: SliderStyle) {
    super(min, max, stepSize, vertical,
      (style ?? sceneStyle<SliderStyle>('slider') ?? new SliderStyle()) as ProgressBarStyle);
    this.addListener(new class extends InputListener {
      // Java arc Slider constructor (arc/scene/ui/Slider.java L54):
      // addListener(new HandCursorListener()) — see Button.
      enter(e: InputEvent, _x: number, _y: number, pointer: number, from: Element | null): void {
        if (pointer !== -1 || handCursorDisabled(e.targetActor) || handCursorDisabled(from)) return;
        setCursor(SystemCursor.hand);
      }
      exit(_e: InputEvent, _x: number, _y: number, pointer: number, _to: Element | null): void {
        if (pointer === -1) restoreCursor();
      }
    }());
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    this.addListener(new class extends InputListener {
      touchDown(_e: InputEvent, x: number, y: number, pointer: number, _button: KeyCode | null): boolean {
        if (self.isDisabled()) return false;
        if (self.draggingPointer != null) return false;
        self.draggingPointer = pointer;
        self.calculatePositionAndValue(x, y);
        return true;
      }
      touchUp(_e: InputEvent, x: number, y: number, pointer: number, _button: KeyCode | null): void {
        if (pointer !== self.draggingPointer) return;
        self.draggingPointer = null;
        if (!self.calculatePositionAndValue(x, y)) {
          self.fire(new ChangeEvent());
        }
      }
      touchDragged(_e: InputEvent, x: number, y: number, pointer: number): void {
        if (pointer !== self.draggingPointer) return;
        self.calculatePositionAndValue(x, y);
      }
      enter(_e: InputEvent, _x: number, _y: number, pointer: number, _from: Element | null): void {
        if (pointer === -1) self.mouseOver = true;
      }
      exit(_e: InputEvent, _x: number, _y: number, pointer: number, _to: Element | null): void {
        if (pointer === -1) self.mouseOver = false;
      }
    }());
  }

  getStyle(): SliderStyle {
    return this.style as SliderStyle;
  }

  protected getKnobDrawable(): Drawable | null {
    const style = this.getStyle();
    return (this.isDisabled() && style.disabledKnob != null) ? style.disabledKnob
      : (this.isDragging() && style.knobDown != null) ? style.knobDown
        : ((this.mouseOver && style.knobOver != null) ? style.knobOver : style.knob);
  }

  calculatePositionAndValue(x: number, y: number): boolean {
    const style = this.getStyle();
    const knob = this.getKnobDrawable();
    const bg = (this.isDisabled() && style.disabledBackground != null) ? style.disabledBackground : style.background;

    let value: number;
    const oldPosition = this.position;

    const min = this.getMinValue();
    const max = this.getMaxValue();

    if (this.vertical) {
      const height = this.getHeight() - (bg ? bg.getTopHeight() + bg.getBottomHeight() : 0);
      const knobHeight = knob == null ? 0 : knob.getMinHeight();
      const range = height - knobHeight;
      // y-down: y=0 is the top; the max value is at the top (like upstream)
      this.position = Mathf.clamp(y - (bg ? bg.getBottomHeight() : 0) - knobHeight * 0.5, 0, Math.max(0, range));
      value = max - (max - min) * (range > 0 ? this.position / range : 0);
    } else {
      const width = this.getWidth() - (bg ? bg.getLeftWidth() + bg.getRightWidth() : 0);
      const knobWidth = knob == null ? 0 : knob.getMinWidth();
      this.position = x - (bg ? bg.getLeftWidth() : 0) - knobWidth * 0.5;
      value = min + (max - min) * (width - knobWidth > 0 ? this.position / (width - knobWidth) : 0);
      this.position = Math.max(0, this.position);
      this.position = Math.min(width - knobWidth, this.position);
    }

    const oldValue = value;
    const input = Core.input;
    const shift = (input != null && (input.keyDown(KeyCode.shiftLeft) || input.keyDown(KeyCode.shiftRight))) || false;
    if (!shift) value = this.snap(value);
    const valueSet = this.setValue(value);
    if (value === oldValue) this.position = oldPosition;
    return valueSet;
  }

  moved(listener: (value: number) => void): void {
    this.changed(() => listener(this.getValue()));
  }

  protected snap(value: number): number {
    if (this.snapValues == null) return value;
    for (const v of this.snapValues) {
      if (Math.abs(value - v) <= this.snapThreshold) return v;
    }
    return value;
  }

  setSnapToValues(values: number[] | null, threshold: number): void {
    this.snapValues = values;
    this.snapThreshold = threshold;
  }

  isDragging(): boolean { return this.draggingPointer != null; }
}

// ---------------------------------------------------------------------------
// TextField
// ---------------------------------------------------------------------------

export class TextFieldStyle extends Style {
  font: Font | null = null;
  fontColor: Color | null = null;
  focusedFontColor: Color | null = null;
  disabledFontColor: Color | null = null;
  background: Drawable | null = null;
  focusedBackground: Drawable | null = null;
  disabledBackground: Drawable | null = null;
  invalidBackground: Drawable | null = null;
  cursor: Drawable | null = null;
  selection: Drawable | null = null;
  messageFont: Font | null = null;
  messageFontColor: Color | null = null;
}

export interface TextFieldFilter {
  acceptChar(field: TextField, c: string): boolean;
}

export const TextFieldFilter = {
  digitsOnly: { acceptChar(_f: TextField, c: string): boolean { return c >= '0' && c <= '9'; } } as TextFieldFilter,
  floatsOnly: {
    acceptChar(f: TextField, c: string): boolean {
      return (c >= '0' && c <= '9') || (!f.getText().includes('.') && c === '.');
    },
  } as TextFieldFilter,
};

let hiddenInput: HTMLInputElement | null = null;
let hiddenInputOwner: TextField | null = null;
/** W19-A8 (#19): IME composition state of the shared hidden input. */
let hiddenComposing = false;
/** W19-A8 (#19): composition/select handlers attached once per hidden input. */
let hiddenSelectSyncInstalled = false;

// W17-A9 R9-20 -----------------------------------------------------------------
// Soft-keyboard/user-activation hook. The scene processes touch events from a
// queue drained in the app loop (rAF), so TextFieldClickListener.touchDown
// (and therefore focusHiddenInput via the keyboard-focus FocusListener) runs
// OUTSIDE the browser's transient user-activation window — focusing the
// hidden DOM input there never opens a mobile soft keyboard. This hook runs
// in the DOM pointerdown capture phase (a real user gesture) and focuses the
// hidden input for the TextField the tap is about to hit, using the exact
// same hit path as Scene.touchDown (scene.hit(x, y, true), deepest touchable
// element). The queued touchDown that follows then only re-syncs the caret.
let textFieldGestureHookInstalled = false;

function installTextFieldGestureFocusHook(): void {
  if (textFieldGestureHookInstalled || typeof window === 'undefined') return;
  textFieldGestureHookInstalled = true;
  window.addEventListener('pointerdown', (e: PointerEvent) => {
    // only taps on the game canvas (the hidden input itself must not re-trigger)
    if (!(e.target instanceof HTMLCanvasElement)) return;
    const scene = Core.scene;
    if (scene == null) return;
    const rect = e.target.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let el: Element | null = scene.hit(x, y, true);
    while (el != null && !(el instanceof TextField)) el = el.parent;
    if (!(el instanceof TextField) || el.isDisabled()) return;
    // W19-A8 (#20): mobile fields open the OS text-input bar (Java
    // TextField.addInputDialog, TextField.java L172-198 — mobile NEVER types
    // into the canvas TextField); desktop fields focus the hidden input.
    // gestureFocusHiddenInput() routes to the right surface.
    (el as unknown as { gestureFocusHiddenInput(): void }).gestureFocusHiddenInput();
  }, true);
}
// ^ W17-A9 R9-20

// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging -- moveCursor is installed on the prototype below (arc package-private)
export class TextField extends Element {
  static keyRepeatInitialTime = 0.4;
  static keyRepeatTime = 0.1;

  protected textStr = '';
  protected cursor = 0;
  protected selectionStart = 0;
  protected hasSelection = false;
  protected displayText = '';
  protected fontOffset = 0;
  protected textHeight = 16;
  protected textOffset = 0;
  protected style: TextFieldStyle;
  protected validator: ((text: string) => boolean) | null = null;
  protected filter: TextFieldFilter | null = null;
  protected disabledFlag = false;
  protected focusTraversal = true;
  protected passwordMode = false;
  protected renderOffset = 0;
  protected cursorOn = true;
  protected lastBlink = 0;
  protected programmaticChangeEvents = false;
  protected messageText: string | null = null;
  protected textHAlign: number = Align.left;
  protected selectionX = 0;
  protected selectionWidth = 0;
  protected visibleTextStart = 0;
  protected visibleTextEnd = 0;
  protected maxLength = 0;
  protected blinkTime = 0.32;
  protected glyphPositions: number[] = [0];
  protected usingHiddenInput = false;
  protected lastChangeTime = 0;
  protected hasInputDialog = false;
  protected inputDialogListener: InputListener | null = null;

  constructor(text = '', style?: TextFieldStyle) {
    super();
    this.style = style ?? sceneStyle<TextFieldStyle>('textField') ?? (() => {
      const s = new TextFieldStyle();
      s.font = defaultFont();
      s.fontColor = Color.white;
      return s;
    })();
    this.textHeight = TextField.textHeightOf(this.style.font);
    this.initialize();
    this.setText(text);
    this.setSize(this.getPrefWidth(), this.getPrefHeight());
  }

  protected initialize(): void {
    installTextFieldGestureFocusHook(); // W17-A9 R9-20: canvas-gesture hidden-input focus
    this.addListener(this.createInputListener());
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    this.addListener(new class extends InputListener {
      // Java arc TextField (arc/scene/ui/TextField.java L105):
      // addListener(new IbeamCursorListener()) — enter sets
      // SystemCursor.ibeam when the target is visible, exit restores
      // (arc/scene/event/IbeamCursorListener.java L9-22).
      enter(e: InputEvent, _x: number, _y: number, pointer: number, _from: Element | null): void {
        if (pointer === -1 && e.targetActor !== null && e.targetActor.visible) {
          setCursor(SystemCursor.ibeam);
        }
      }
      exit(_e: InputEvent, _x: number, _y: number, pointer: number, _to: Element | null): void {
        if (pointer === -1) restoreCursor();
      }
    }());
    this.addListener(new class extends FocusListener {
      keyboardFocusChanged(_event: FocusEvent, _element: Element, focused: boolean): void {
        if (focused) self.focusHiddenInput();
        else self.removeHiddenInput();
      }
    }());
    // Java: TextField.java L104-106 — initialize() ends with addInputDialog()
    // (mobile-only OS dialog; no-op on desktop).
    this.addInputDialog();
  }

  protected createInputListener(): InputListener {
    return new TextFieldClickListener(this);
  }

  getStyle(): TextFieldStyle { return this.style; }

  setStyle(style: TextFieldStyle): void {
    if (style == null) throw new Error('style cannot be null.');
    this.style = style;
    this.textHeight = TextField.textHeightOf(style.font);
    this.invalidateHierarchy();
  }

  /**
   * arc TextField L228: textHeight = capHeight - descent*2 (arc descent is
   * negative; this port's font.data.descent is the positive distance below
   * the baseline, so the arc formula becomes capHeight + 2*descent).
   */
  protected static textHeightOf(font: Font | null): number {
    return font ? font.capHeight + 2 * font.data.descent : 16;
  }

  // -- hidden DOM input for IME / native text editing ----------------------

  /**
   * Java arc TextField.removeInputDialog (TextField.java L165-170).
   */
  removeInputDialog(): void {
    if (this.hasInputDialog && this.inputDialogListener != null) {
      this.removeListener(this.inputDialogListener);
      this.hasInputDialog = false;
    }
  }

  /**
   * Java arc TextField.addInputDialog (TextField.java L172-198): on mobile,
   * tapping the field opens the OS text-input dialog instead of typing into
   * the canvas TextField (`//mobile only` L173). accepted → clearText +
   * appendText + change (L191-194); canceled → release keyboard focus
   * (L195-199). Web equivalent of Core.input.getTextInput is the DOM OS
   * keyboard bar (openOsTextInput below — a REAL <input> the soft keyboard
   * can attach to).
   *
   * Port note on `useKeyboard` (Java L179 `if(input.useKeyboard()) return;`):
   * the port bakes the mobile 'keyboard' pref into Vars.mobile at boot
   * (mindustry/core/vars.ts — a keyboard-pref device boots desktop mode),
   * and addInputDialog only installs when the app is mobile, so the check
   * is subsumed by the isMobileApp() gate.
   */
  addInputDialog(): void {
    // mobile only (Java L173)
    if (!isMobileApp() || this.hasInputDialog) return;
    this.hasInputDialog = true;
    this.inputDialogListener = this.tapped(() => {
      this.openOsInputDialog();
    });
  }

  /**
   * The OS text-input dialog body (Java TextField.addInputDialog L180-198).
   * openOsTextInput dedups by owner, so the DOM-gesture open (user-activation
   * window) and this queued scene tapped call cannot open two bars.
   */
  protected openOsInputDialog(): void {
    openOsTextInput({
      owner: this,
      text: this.getText(),
      maxLength: this.maxLength > 0 ? this.maxLength : undefined,
      accepted: (text: string) => {
        // Java L191-194: clearText(); appendText(text); change();
        // (setOnscreenKeyboardVisible(false) — the bar's removal blurs its
        // field, the web equivalent.)
        this.clearText();
        this.appendText(text);
        this.change();
      },
      canceled: () => {
        // Java L195-199: `if(hasKeyboard()) scene.setKeyboardFocus(null);`
        const scene = this.getScene();
        if (scene != null && scene.getKeyboardFocus() === this) scene.setKeyboardFocus(null);
      },
    });
  }

  protected focusHiddenInput(): void {
    if (typeof document === 'undefined') return;
    // Java TextFieldClickListener.touchDown L921-922: `if(!hasInputDialog){
    // input.setOnscreenKeyboardVisible(true); }` — on mobile the OS input
    // bar (addInputDialog) is the keyboard surface; focusing the hidden
    // input here would steal focus from the bar's field mid-typing.
    if (this.hasInputDialog) return;
    // W17-A9 R9-20: owner-aware re-entry. Re-acquire when ownership was taken
    // by another field (the old `usingHiddenInput` guard stranded a field
    // whose hidden input was stolen); skip the value clobber on re-entry so an
    // in-flight IME composition is not destroyed.
    const reentry = this.usingHiddenInput && hiddenInputOwner === this;
    if (!reentry) this.acquireHiddenInput();
    const input = hiddenInput;
    if (input == null) return;
    // W17-A9 R9-20: focus SYNCHRONOUSLY, no setTimeout deferral. Java
    // TextField.java L921-922 calls input.setOnscreenKeyboardVisible(true)
    // directly inside TextFieldClickListener.touchDown — a deferral here
    // dropped the call outside the user-activation window, so mobile soft
    // keyboards never opened (R9-20).
    if (document.activeElement !== input) {
      input.focus({ preventScroll: true });
    }
    // W19-A8 (#19): DOM setSelectionRange(start, end) COLLAPSES the selection
    // to a caret when start > end (verified live: setSelectionRange(21,0) →
    // 0-0) — always push the ordered (min, max) extent, mirroring the arc
    // selection (cursor is one endpoint, selectionStart the other).
    const selMin = this.hasSelection ? Math.min(this.cursor, this.selectionStart) : this.cursor;
    const selMax = this.hasSelection ? Math.max(this.cursor, this.selectionStart) : this.cursor;
    input.setSelectionRange(selMin, selMax);
  }

  /** W17-A9 R9-20 / W19-A8 #20: DOM-gesture entry (installTextFieldGestureFocusHook).
   * Runs inside the pointerdown user-activation window — the only moment a
   * programmatic focus() summons the mobile software keyboard. Desktop
   * fields focus the hidden input; mobile fields (hasInputDialog) open the
   * OS text-input bar whose REAL <input> gets focused while the activation
   * is still live (Java mobile equivalent: the OS dialog, addInputDialog). */
  protected gestureFocusHiddenInput(): void {
    if (this.hasInputDialog) {
      this.openOsInputDialog();
      return;
    }
    this.focusHiddenInput();
  }

  /** Creates/adopts the shared hidden input and binds this field's handlers. */
  protected acquireHiddenInput(): void {
    this.usingHiddenInput = true;
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- module-scoped owner tracking
    hiddenInputOwner = this;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    if (!hiddenInput) {
      hiddenInput = document.createElement('input');
      hiddenInput.type = 'text';
      hiddenInput.autocomplete = 'off';
      hiddenInput.autocapitalize = 'off';
      hiddenInput.spellcheck = false;
      hiddenInput.tabIndex = -1;
      Object.assign(hiddenInput.style, {
        position: 'fixed', top: '0px', left: '0px', width: '1px', height: '1px',
        opacity: '0.01', border: 'none', zIndex: '-1', pointerEvents: 'none',
      });
      document.body.appendChild(hiddenInput);
    }
    const input = hiddenInput;
    input.value = self.textStr;
    input.maxLength = self.maxLength > 0 ? self.maxLength : 524288;
    // W18-A1 (round-11 item 20): inputmode mirrors the field's filter so a
    // mobile soft keyboard shows the matching key layout (digitsOnly →
    // numeric pad, floatsOnly → decimal). Java arc v159.7 always opens the
    // DEFAULT OS keyboard (TextField.java L922 setOnscreenKeyboardVisible(
    // true) — no keyboard-type field), so 'text' is the 1:1 default and the
    // numeric mapping only applies where the port's own TextFieldFilter
    // already restricts input to digits.
    input.setAttribute('inputmode',
      self.filter === TextFieldFilter.digitsOnly ? 'numeric'
        : self.filter === TextFieldFilter.floatsOnly ? 'decimal'
          : 'text');
    input.oninput = () => { self.syncFromHiddenInput(); };
    input.onkeydown = (ev) => { self.hiddenKeyDown(ev); };
    // W19-A8 (#19): the input element's `select` event fires on every NATIVE
    // caret/selection change (Chrome fires it even for caret-only moves) —
    // shift+arrows, shift+home/end, native select-all, drag-select inside
    // the hidden input. Without this listener those keyboard selections
    // never reached the arc field, so the selection highlight never showed
    // (round-11 #19). Programmatic setSelectionRange does NOT fire `select`,
    // so there is no feedback loop with syncHiddenInput(). Skipped during
    // IME composition (the composition range is not a user selection — Java
    // guards the same state via `imeData != null`, TextField.java L916/926).
    // Owner-aware module handlers (attached once, below next to the module
    // state) delegate to whichever field currently owns the hidden input.
    if (!hiddenSelectSyncInstalled) {
      hiddenSelectSyncInstalled = true;
      hiddenInput!.addEventListener('compositionstart', () => { hiddenComposing = true; });
      hiddenInput!.addEventListener('compositionend', () => {
        hiddenComposing = false;
        (hiddenInputOwner as unknown as { syncFromHiddenInput(): void } | null)?.syncFromHiddenInput();
      });
      hiddenInput!.addEventListener('select', () => {
        if (!hiddenComposing) {
          (hiddenInputOwner as unknown as { syncFromHiddenInput(): void } | null)?.syncFromHiddenInput();
        }
      });
    }
    input.onblur = () => {
      if (hiddenInputOwner === self) {
        const scene = self.getScene();
        if (scene && scene.getKeyboardFocus() === self) scene.setKeyboardFocus(null);
      }
    };
  }

  protected removeHiddenInput(): void {
    if (!this.usingHiddenInput) return;
    this.usingHiddenInput = false;
    if (hiddenInputOwner === this) {
      hiddenInputOwner = null;
      if (hiddenInput) {
        hiddenInput.oninput = null;
        hiddenInput.onkeydown = null;
        hiddenInput.onblur = null;
        hiddenInput.blur();
      }
    }
  }

  protected syncFromHiddenInput(): void {
    const input = hiddenInput;
    if (!input || hiddenInputOwner !== this) return;
    const value = input.value;
    const domStart = input.selectionStart ?? value.length;
    const domEnd = input.selectionEnd ?? domStart;
    // W19-A8 (#19): Chrome can fire the `select` event (asynchronously) for
    // our own programmatic setSelectionRange pushes — an echo. If the DOM
    // extent already matches the arc selection, skip the cursor/selection
    // adoption so the echo cannot flip the caret to the other endpoint (or
    // worse, corrupt a fresh selectAll). Genuine user selections that happen
    // to cover the same extent are visually identical, so skipping is safe.
    const sameExtent = this.hasSelection
      ? Math.min(domStart, domEnd) === Math.min(this.cursor, this.selectionStart)
        && Math.max(domStart, domEnd) === Math.max(this.cursor, this.selectionStart)
      : domStart === domEnd && domStart === this.cursor;
    if (!sameExtent) {
      this.cursor = domStart;
      if (domEnd !== domStart) {
        this.selectionStart = domEnd;
        this.hasSelection = true;
      } else {
        this.hasSelection = false;
      }
    }
    if (value !== this.textStr) {
      this.changeText(this.textStr, value);
      this.updateDisplayText();
    }
  }

  protected hiddenKeyDown(ev: KeyboardEvent): void {
    const input = hiddenInput;
    if (!input || hiddenInputOwner !== this) return;
    let handled = true;
    switch (ev.key) {
      case 'Escape': {
        const scene = this.getScene();
        scene?.setKeyboardFocus(null);
        break;
      }
      case 'Enter':
        this.fire(new ChangeEvent());
        if (this.focusTraversal) {
          this.getScene()?.setKeyboardFocus(null);
        }
        break;
      case 'a': case 'A': {
        // W19-A8 (#19): Java TextFieldClickListener.keyDown L987-989 —
        // `if(keycode == KeyCode.a){ selectAll(); return true; }`. The hidden
        // input would otherwise perform a NATIVE select-all (no input event,
        // no caret move) that the arc field never heard about — the selection
        // highlight never rendered (round-11 #19).
        if (ev.ctrlKey || ev.metaKey) {
          this.selectAll();
        } else {
          handled = false;
        }
        break;
      }
      case 'Tab':
        // W24-4: arc TextField NEVER traverses focus on Tab — SceneStage has
        // no Tab traversal, and the GLFW char callback does not fire for
        // control keys, so Java's keyTyped('\t') branch never receives a
        // Tab. In the browser the un-prevented default action (focus
        // traversal) blurs the hidden input: input.onblur →
        // scene.setKeyboardFocus(null) (the arc field loses focus mid-chat)
        // AND window blur → WebInput.onBlur → resetState() wipes the pending
        // KeyDown — so keyTap(tab) never fired (chat chatMode cycle dead on
        // the first press, and DesktopInput's player-list Tab gate saw a null
        // focus). preventDefault here keeps DOM focus in the hidden input
        // while the game still receives the keydown via the window listener.
        handled = true;
        break;
      case 'ArrowLeft': case 'ArrowRight': case 'Home': case 'End':
        handled = false; // native caret movement, then re-sync
        setTimeout(() => this.syncFromHiddenInput(), 0);
        break;
      default:
        handled = false;
    }
    if (handled) ev.preventDefault();
  }

  // -- measurement ---------------------------------------------------------

  protected updateDisplayText(): void {
    const font = this.style.font;
    if (!font) {
      this.displayText = this.textStr;
      this.glyphPositions = [0];
      this.fontOffset = 0;
      if (this.selectionStart > this.textStr.length) this.selectionStart = this.textStr.length;
      return;
    }
    let text = this.textStr;
    if (this.passwordMode) text = '\u2022'.repeat(text.length);
    this.displayText = text;

    // Java: TextField.java L435 — layout.setText(font, displayText with
    // every \n/\r replaced by ' '); the field's GlyphLayout ignores markup
    // (constructed `new GlyphLayout(true)`), so the whole string is ONE run.
    // L436-449 then reads that run's xAdvances — the EXACT pen advances
    // Font.draw uses when drawing the text (FontData.getGlyphs, Font.java
    // L866-901, with GlyphLayout.adjustLastGlyph L419-425 applied to the
    // final run):
    //   xAdvances[0] = -g0.xoffset * scaleX (fixedWidth → 0)   → fontOffset
    //   xAdvances[k] = g_{k-1}.xadvance * scaleX
    //   xAdvances[n] = (g_{n-1}.width + g_{n-1}.xoffset) * scaleX (tight ink
    //                  bound; xadvance*scaleX when fixedWidth)
    // glyphPositions[i] = pen x of glyph i (i = glyph index), and the last
    // entry = the text end — so the caret at end-of-text sits exactly at the
    // rendered ink end of the last glyph (R9-19: the old per-char
    // font.getWidth() loop measured INK widths, not advances, and pushed one
    // extra leading 0, shifting every caret position by a glyph).
    const data = font.data;
    const sx = data.scaleX;
    const flat = text.replace(/\n/g, ' ').replace(/\r/g, ' ');
    // Font.layoutInto L1089 rasterizes unknown codepoints before measuring;
    // the caret must see the same glyphs the draw will use.
    font.ensureGlyphs(flat);

    const xAdvances: number[] = [];
    let prev: Glyph | null = null;
    for (const ch of flat) {
      const g = data.getGlyph(ch.codePointAt(0)!);
      if (g == null) continue; // missingGlyph == null → no advance (layoutInto)
      if (prev == null) {
        // First glyph on the line: adjust so it isn't drawn left of 0
        // (Font.java L885-887; - padLeft, which is 0 for FreeType fonts).
        xAdvances.push(g.fixedWidth ? 0 : -g.xoffset * sx);
      } else {
        xAdvances.push(prev.xadvance * sx); // + kerning (none in port)
      }
      prev = g;
    }

    if (prev != null) {
      // GlyphLayout.adjustLastGlyph (GlyphLayout.java L419-425, applied to the
      // last run because runEnd == end): the final xAdvance becomes the last
      // glyph's tight bounds instead of its advance.
      xAdvances.push(prev.fixedWidth ? prev.xadvance * sx : (prev.width + prev.xoffset) * sx);

      // Java: TextField.java L441-449 — fontOffset = first xAdvance;
      // glyphPositions = accumulated pen positions (add(x) BEFORE advancing).
      this.fontOffset = xAdvances[0];
      const positions: number[] = [];
      let x = 0;
      for (let i = 1, n = xAdvances.length; i < n; i++) {
        positions.push(x);
        x += xAdvances[i];
      }
      positions.push(x);
      this.glyphPositions = positions;
    } else {
      // Java L446-448: no runs → fontOffset = 0, single end position.
      this.fontOffset = 0;
      this.glyphPositions = [0];
    }

    // Java: TextField.java L451-452.
    this.visibleTextStart = Math.min(this.visibleTextStart, this.glyphPositions.length);
    this.visibleTextEnd = Mathf.clamp(this.visibleTextEnd, this.visibleTextStart, this.glyphPositions.length);
    if (this.selectionStart > text.length) this.selectionStart = this.textStr.length;
  }

  protected calculateOffsets(): void {
    let visibleWidth = this.getWidth();
    const background = this.getBackgroundDrawable();
    if (background != null) visibleWidth -= background.getLeftWidth() + background.getRightWidth();

    const glyphPositions = this.glyphPositions;
    const glyphCount = glyphPositions.length;

    this.cursor = Mathf.clamp(this.cursor, 0, glyphCount - 1);
    const distance = glyphPositions[Math.max(0, this.cursor - 1)] + this.renderOffset;
    if (distance <= 0) this.renderOffset -= distance;
    else {
      const index = Math.min(glyphCount - 1, this.cursor + 1);
      const minX = glyphPositions[index] - visibleWidth;
      if (-this.renderOffset < minX) this.renderOffset = -minX;
    }

    let maxOffset = 0;
    const width = glyphPositions[Mathf.clamp(glyphCount - 1, 0, glyphCount - 1)];
    for (let i = glyphCount - 2; i >= 0; i--) {
      const x = glyphPositions[i];
      if (width - x > visibleWidth) break;
      maxOffset = x;
    }
    if (-this.renderOffset > maxOffset) this.renderOffset = -maxOffset;

    this.visibleTextStart = 0;
    let startX = 0;
    for (let i = 0; i < glyphCount; i++) {
      if (glyphPositions[i] >= -this.renderOffset) {
        this.visibleTextStart = Math.max(0, i);
        startX = glyphPositions[i];
        break;
      }
    }

    const length = Math.min(this.displayText.length, glyphCount - 1);
    this.visibleTextEnd = Math.min(length, this.cursor + 1);
    for (; this.visibleTextEnd <= length; this.visibleTextEnd++) {
      if (glyphPositions[this.visibleTextEnd] > startX + visibleWidth) break;
    }
    this.visibleTextEnd = Math.max(0, this.visibleTextEnd - 1);

    if ((this.textHAlign & Align.left) === 0) {
      this.textOffset = visibleWidth - (glyphPositions[this.visibleTextEnd] - startX);
      if ((this.textHAlign & Align.center) !== 0) this.textOffset = Math.round(this.textOffset * 0.5);
    } else {
      this.textOffset = startX + this.renderOffset;
    }

    if (this.hasSelection) {
      const minIndex = Math.min(this.cursor, this.selectionStart);
      const maxIndex = Math.max(this.cursor, this.selectionStart);
      const minX = Math.max(glyphPositions[minIndex] - glyphPositions[this.visibleTextStart], -this.textOffset);
      const maxX = Math.min(glyphPositions[maxIndex] - glyphPositions[this.visibleTextStart], visibleWidth - this.textOffset);
      this.selectionX = minX;
      // Java: TextField.java L297 — selectionWidth = maxX - minX - cursorX.
      this.selectionWidth = maxX - minX - (this.style.font?.data.cursorX ?? 0);
    }
  }

  protected getBackgroundDrawable(): Drawable | null {
    const stage = this.getScene();
    const focused = stage != null && stage.getKeyboardFocus() === this;
    return (this.disabledFlag && this.style.disabledBackground != null) ? this.style.disabledBackground
      : (this.style.invalidBackground != null) && !this.isValid() ? this.style.invalidBackground
        : ((focused && this.style.focusedBackground != null) ? this.style.focusedBackground : this.style.background);
  }

  // -- drawing --------------------------------------------------------------

  draw(batch: SpriteBatch): void {
    super.draw(batch);
    const stage = this.getScene();
    const focused = stage != null && stage.getKeyboardFocus() === this;

    const font = this.style.font;
    const fontColor = (this.disabledFlag && this.style.disabledFontColor != null) ? this.style.disabledFontColor
      : ((focused && this.style.focusedFontColor != null) ? this.style.focusedFontColor : this.style.fontColor);
    const selection = this.style.selection;
    const cursorPatch = this.style.cursor;
    const background = this.getBackgroundDrawable();

    const prev = Draw.getColor();
    Draw.color(this.color.r, this.color.g, this.color.b, this.color.a * this.parentAlpha);

    let bgLeftWidth = 0;
    let bgRightWidth = 0; // Java TextField.java L333
    if (background != null) {
      background.draw(batch, this.x, this.y, this.getWidth(), this.getHeight());
      bgLeftWidth = background.getLeftWidth();
      bgRightWidth = background.getRightWidth();
    }

    if (!font) {
      Draw.color(prev);
      return;
    }

    let textTop = this.getTextTop();
    // Java TextField.java L388: if(font.usesIntegerPositions()) textY = (int)textY.
    // textY is the y-up cap-line offset from the widget BOTTOM; this port's
    // cap-line offset from the TOP is textTop + descent = height - textY, so
    // the int cast maps to height - trunc(height - capline). The snapped
    // position must feed text, selection AND cursor (one textY in Java).
    if (font.usesIntegerPositions()) {
      const h = this.getHeight();
      const capline = h - Math.trunc(h - (textTop + font.data.descent));
      textTop = capline - font.data.descent;
    }
    this.calculateOffsets();

    if (focused && this.hasSelection && selection != null) {
      selection.draw(batch, this.x + bgLeftWidth + this.textOffset + this.selectionX + this.fontOffset,
        this.y + textTop, this.selectionWidth, this.textHeight);
    }

    if (this.displayText.length === 0) {
      if (!focused && this.messageText != null) {
        // Java TextField.java L346: message uses the style's messageFont when set.
        const mfont = this.style.messageFont ?? font;
        // Java L349-353: with a style color the rgb is used as-is and the
        // alpha is multiplied by color.a*parentAlpha; the fallback is 0.7
        // gray (NOT arc Color.gray 0.5) with the same alpha math.
        if (this.style.messageFontColor != null) {
          const mc = this.style.messageFontColor;
          tmpColor.set(mc.r, mc.g, mc.b, mc.a * this.color.a * this.parentAlpha);
        } else {
          tmpColor.set(0.7, 0.7, 0.7, this.color.a * this.parentAlpha);
        }
        // Java L356-360: markup is disabled around the message draw — and the
        // port's applyEllipsis measures via layoutInto (markup-aware), so the
        // disable must wrap the truncation too (Java truncates inside the
        // markup-off draw, measuring literal characters).
        const hadMarkup = mfont.data.markupEnabled;
        mfont.data.markupEnabled = false;
        // Java L358-359: drawn at x+bgLeftWidth (no textOffset) with
        // halign=textHAlign inside targetWidth = width-bgLeft-bgRight and
        // truncated with "..." (arc Font.draw's truncate parameter — the
        // port pre-truncates via applyEllipsis, Label's ellipsis pattern).
        const targetWidth = this.getWidth() - bgLeftWidth - bgRightWidth;
        const message = applyEllipsis(mfont, this.messageText, targetWidth, '...');
        // Cap-line y uses the STYLE font's descent (Java L336 computes textY
        // from the style font even when messageFont differs) and includes
        // this.y — the element's own y offset MUST be present (Label.draw
        // L331 does `this.y + y`; missing this.y made the placeholder render
        // at absolute screen top — the round-7 "搜索 drifts up" bug).
        mfont.draw(message, this.x + bgLeftWidth, this.y + textTop + font.data.descent,
          tmpColor, this.textHAlign, targetWidth);
        mfont.data.markupEnabled = hadMarkup;
      }
    } else {
      // Java L364: fontColor with alpha *= color.a*parentAlpha (rgb as-is).
      tmpColor.setc(fontColor ?? Color.white);
      tmpColor.a *= this.color.a * this.parentAlpha;
      // Java L397-401 drawText: markup disabled and only the visible
      // substring [visibleTextStart, visibleTextEnd) is drawn at
      // x+textOffset with Align.left (same absolute-coordinate convention
      // as the selection/cursor draws above).
      const hadMarkup = font.data.markupEnabled;
      font.data.markupEnabled = false;
      font.draw(this.displayText.substring(this.visibleTextStart, this.visibleTextEnd),
        this.x + bgLeftWidth + this.textOffset, this.y + textTop + font.data.descent,
        tmpColor, Align.left);
      font.data.markupEnabled = hadMarkup;
    }

    if (focused && !this.disabledFlag) {
      this.blink();
      if (this.cursorOn && cursorPatch != null) {
        // Java: TextField.java L404-408 drawCursor — x + textOffset +
        // glyphPositions[cursor] - glyphPositions[visibleTextStart] +
        // fontOffset + font.getData().cursorX.
        cursorPatch.draw(batch,
          this.x + bgLeftWidth + this.textOffset + this.glyphPositions[this.cursor] - this.glyphPositions[this.visibleTextStart] + this.fontOffset + font.data.cursorX,
          this.y + textTop, cursorPatch.getMinWidth(), this.textHeight);
      }
    }
    Draw.color(prev);
  }

  /**
   * y-down: top of the text selection/cursor box = cap-line - descent.
   * The cap-line (font.draw y) is at getTextTop() + descent; the box spans
   * [cap-line - descent, cap-line + capHeight + descent] exactly like arc's
   * drawSelection/drawCursor (TextField.java L374-402, y-up).
   */
  protected getTextTop(): number {
    const background = this.getBackgroundDrawable();
    let top = (this.getHeight() - this.textHeight) / 2;
    if (background != null) {
      const bgTop = background.getTopHeight();
      const bgBottom = background.getBottomHeight();
      top = bgTop + (this.getHeight() - bgTop - bgBottom - this.textHeight) / 2;
    }
    return top;
  }

  protected blink(): void {
    const time = Date.now();
    if ((time - this.lastBlink) / 1000 > this.blinkTime) {
      this.cursorOn = !this.cursorOn;
      this.lastBlink = time;
    }
  }

  isValid(): boolean { return this.validator == null || this.validator(this.textStr); }

  // -- text editing ----------------------------------------------------------

  copy(): void {
    if (this.hasSelection && !this.passwordMode) {
      const text = this.textStr.substring(Math.min(this.cursor, this.selectionStart), Math.max(this.cursor, this.selectionStart));
      void navigator?.clipboard?.writeText?.(text);
      Core.app?.setClipboard(text);
    }
  }

  cut(fireChangeEvent = this.programmaticChangeEvents): void {
    if (this.hasSelection && !this.passwordMode) {
      this.copy();
      this.cursor = this.deleteText(fireChangeEvent);
      this.updateDisplayText();
      this.syncHiddenInput();
    }
  }

  paste(content: string | null, fireChangeEvent = true): void {
    if (content == null) return;
    let buffer = '';
    let textLength = this.textStr.length;
    if (this.hasSelection) textLength -= Math.abs(this.cursor - this.selectionStart);
    for (let i = 0; i < content.length; i++) {
      if (!this.withinMaxLength(textLength + buffer.length)) break;
      const c = content[i];
      if (c === '\r' || c === '\n') continue;
      if (this.filter != null && !this.filter.acceptChar(this, c)) continue;
      buffer += c;
    }
    if (this.hasSelection) this.cursor = this.deleteText(false);
    const newText = this.insert(this.cursor, buffer, this.textStr);
    if (fireChangeEvent) this.changeText(this.textStr, newText);
    else this.textStr = newText;
    this.updateDisplayText();
    this.cursor += buffer.length;
    this.syncHiddenInput();
  }

  protected insert(position: number, text: string, to: string): string {
    if (to.length === 0) return text;
    return to.substring(0, position) + text + to.substring(position);
  }

  protected deleteText(fireChangeEvent: boolean): number {
    const from = this.selectionStart;
    const to = this.cursor;
    const minIndex = Math.min(from, to);
    const maxIndex = Math.max(from, to);
    const newText = (minIndex > 0 ? this.textStr.substring(0, minIndex) : '')
      + (maxIndex < this.textStr.length ? this.textStr.substring(maxIndex) : '');
    if (fireChangeEvent) this.changeText(this.textStr, newText);
    else this.textStr = newText;
    this.clearSelection();
    return minIndex;
  }

  protected withinMaxLength(size: number): boolean { return this.maxLength <= 0 || size < this.maxLength; }

  changeText(oldText: string, newText: string): boolean {
    if (newText === oldText) return false;
    this.textStr = newText;
    const changeEvent = new ChangeEvent();
    const cancelled = this.fire(changeEvent);
    if (cancelled) this.textStr = oldText;
    return !cancelled;
  }

  getMaxLength(): number { return this.maxLength; }

  setMaxLength(maxLength: number): void {
    this.maxLength = maxLength;
    if (hiddenInput && hiddenInputOwner === this) hiddenInput.maxLength = maxLength > 0 ? maxLength : 524288;
  }

  clearText(): void { this.setText(''); }

  getProgrammaticChangeEvents(): boolean { return this.programmaticChangeEvents; }
  setProgrammaticChangeEvents(v: boolean): void { this.programmaticChangeEvents = v; }

  appendText(str: string | null): void {
    if (str == null) str = '';
    this.clearSelection();
    this.cursor = this.textStr.length;
    this.paste(str, this.programmaticChangeEvents);
  }

  getText(): string { return this.textStr; }

  setText(str: string | null): void {
    if (str == null) str = '';
    if (str === this.textStr) {
      this.syncHiddenInput();
      return;
    }
    this.clearSelection();
    const oldText = this.textStr;
    this.textStr = '';
    this.paste(str, false);
    if (this.programmaticChangeEvents) this.changeText(oldText, this.textStr);
    this.cursor = 0;
    this.syncHiddenInput();
  }

  protected syncHiddenInput(): void {
    if (hiddenInput && hiddenInputOwner === this) {
      if (hiddenInput.value !== this.textStr) hiddenInput.value = this.textStr;
      // W19-A8 (#19): mirror the arc selection (not just the caret), always
      // ORDERED — DOM setSelectionRange collapses start>end to a caret
      // (verified live). Previously this pushed (cursor, cursor) only, so
      // selectAll() left the two states diverged and the next native
      // shift+arrow moved relative to the wrong anchor.
      const selMin = this.hasSelection ? Math.min(this.cursor, this.selectionStart) : this.cursor;
      const selMax = this.hasSelection ? Math.max(this.cursor, this.selectionStart) : this.cursor;
      hiddenInput.setSelectionRange(selMin, selMax);
    }
  }

  getSelectionStart(): number { return this.selectionStart; }

  getSelection(): string {
    return this.hasSelection
      ? this.textStr.substring(Math.min(this.selectionStart, this.cursor), Math.max(this.selectionStart, this.cursor))
      : '';
  }

  setSelection(selectionStart: number, selectionEnd: number): void {
    if (selectionStart < 0 || selectionEnd < 0) throw new Error('selectionStart/End must be >= 0');
    selectionStart = Math.min(this.textStr.length, selectionStart);
    selectionEnd = Math.min(this.textStr.length, selectionEnd);
    if (selectionEnd === selectionStart) {
      this.clearSelection();
      return;
    }
    if (selectionEnd < selectionStart) {
      const temp = selectionEnd;
      selectionEnd = selectionStart;
      selectionStart = temp;
    }
    this.hasSelection = true;
    this.selectionStart = selectionStart;
    this.cursor = selectionEnd;
    this.syncHiddenInput();
  }

  selectAll(): void { this.setSelection(0, this.textStr.length); }
  clearSelection(): void { this.hasSelection = false; }

  getCursorPosition(): number { return this.cursor; }

  setCursorPosition(cursorPosition: number): void {
    if (cursorPosition < 0) throw new Error('cursorPosition must be >= 0');
    this.clearSelection();
    this.cursor = Math.min(cursorPosition, this.textStr.length);
    this.syncHiddenInput();
  }

  getFilter(): TextFieldFilter | null { return this.filter; }
  setFilter(filter: TextFieldFilter | null): void { this.filter = filter; }

  getValidator(): ((text: string) => boolean) | null { return this.validator; }
  setValidator(validator: ((text: string) => boolean) | null): void { this.validator = validator; }

  setFocusTraversal(v: boolean): void { this.focusTraversal = v; }

  getMessageText(): string | null { return this.messageText; }

  setMessageText(messageText: string | null): void {
    if (messageText != null && (messageText.startsWith('$') || messageText.startsWith('@'))
      && Core.bundle != null && Core.bundle.has(messageText.substring(1))) {
      this.messageText = Core.bundle.get(messageText.substring(1));
    } else {
      this.messageText = messageText;
    }
  }

  setAlignment(alignment: number): void { this.textHAlign = alignment; }

  isPasswordMode(): boolean { return this.passwordMode; }
  setPasswordMode(passwordMode: boolean): void {
    this.passwordMode = passwordMode;
    this.updateDisplayText();
  }

  setBlinkTime(blinkTime: number): void { this.blinkTime = blinkTime; }

  isDisabled(): boolean { return this.disabledFlag; }
  setDisabled(disabled: boolean): void {
    this.disabledFlag = disabled;
    this.disabled = disabled;
  }

  getPrefWidth(): number { return 150; }

  getPrefHeight(): number {
    let topAndBottom = 0, minHeight = 0;
    if (this.style.background != null) {
      topAndBottom = Math.max(topAndBottom, this.style.background.getBottomHeight() + this.style.background.getTopHeight());
      minHeight = Math.max(minHeight, this.style.background.getMinHeight());
    }
    if (this.style.focusedBackground != null) {
      topAndBottom = Math.max(topAndBottom, this.style.focusedBackground.getBottomHeight() + this.style.focusedBackground.getTopHeight());
      minHeight = Math.max(minHeight, this.style.focusedBackground.getMinHeight());
    }
    if (this.style.disabledBackground != null) {
      topAndBottom = Math.max(topAndBottom, this.style.disabledBackground.getBottomHeight() + this.style.disabledBackground.getTopHeight());
      minHeight = Math.max(minHeight, this.style.disabledBackground.getMinHeight());
    }
    return Math.max(topAndBottom + this.textHeight, minHeight);
  }
}

/** arc TextFieldClickListener — scene-driven keyboard/touch editing. */
export class TextFieldClickListener extends ClickListener {
  constructor(protected field: TextField) {
    super();
  }

  clicked(_event: InputEvent, x: number, _y: number): void {
    const field = this.field;
    const count = this.getTapCount() % 4;
    if (count === 0) field.clearSelection();
    if (count === 2) {
      const range = wordUnderCursorIndex(field, letterUnderCursor(field, x));
      field.setSelection(range[0], range[1]);
    }
    if (count === 3) field.selectAll();
  }

  /**
   * Java arc TextFieldClickListener.setCursorPosition(x, y) — TextField.java
   * L940-944. Moves the cursor WITHOUT clearing the selection and un-hides
   * the caret. W17-A9 R9-19: the old code called the PUBLIC
   * TextField.setCursorPosition(int) here, which clearSelection()s on every
   * call — each touchDragged move wiped hasSelection, so the selection
   * highlight (drawSelection, L1822) never had a chance to render.
   */
  protected setCursorPosition(x: number, _y: number): void {
    const f = this.field as unknown as {
      lastBlink: number; cursorOn: boolean; cursor: number; syncHiddenInput(): void;
    };
    f.lastBlink = 0;
    f.cursorOn = false;
    f.cursor = letterUnderCursor(this.field, x);
    // port-only: keep the hidden DOM input's caret at the same index so text
    // typed after a drag inserts at the caret (Java has no hidden input).
    f.syncHiddenInput();
  }

  touchDown(event: InputEvent, x: number, y: number, pointer: number, button: KeyCode | null): boolean {
    if (!super.touchDown(event, x, y, pointer, button)) return false;
    const field = this.field;
    if (pointer === 0 && button !== KeyCode.mouseLeft) return false;
    if (field.isDisabled()) return true;
    this.setCursorPosition(x, y);
    (field as unknown as { selectionStart: number }).selectionStart =
      (field as unknown as { cursor: number }).cursor;
    const stage = field.getScene();
    if (stage != null) stage.setKeyboardFocus(field);
    (field as unknown as { hasSelection: boolean }).hasSelection = true;
    return true;
  }

  touchDragged(event: InputEvent, x: number, y: number, pointer: number): void {
    super.touchDragged(event, x, y, pointer);
    this.setCursorPosition(x, y);
  }

  touchUp(event: InputEvent, x: number, y: number, pointer: number, button: KeyCode | null): void {
    const field = this.field;
    const f = field as unknown as { selectionStart: number; cursor: number; hasSelection: boolean };
    if (f.selectionStart === f.cursor) f.hasSelection = false;
    super.touchUp(event, x, y, pointer, button);
  }

  keyDown(event: InputEvent, keycode: KeyCode | null): boolean {
    const field = this.field;
    const f = field as unknown as {
      cursor: number; selectionStart: number; hasSelection: boolean; usingHiddenInput: boolean;
      lastBlink: number; cursorOn: boolean;
      passwordMode: boolean; moveCursor(forward: boolean, jump: boolean): void;
    };
    if (field.isDisabled()) return false;
    if (f.usingHiddenInput) return true; // the hidden DOM input handles keys
    // Java L959-960: un-hide the caret on any key press. (No
    // setCursorPosition call in Java — the public one clearSelection()s and
    // broke repeated shift+arrow anchor extension; W17-A9 R9-19.)
    f.lastBlink = 0;
    f.cursorOn = false;

    const stage = field.getScene();
    if (stage == null || stage.getKeyboardFocus() !== field) return false;

    const input = Core.input;
    const ctrl = input != null && input.ctrl() && !input.alt();
    const jump = ctrl && !f.passwordMode;

    if (ctrl && keycode != null) {
      if (keycode === KeyCode.v) {
        void (async () => {
          const clip = await (navigator?.clipboard?.readText?.() ?? Promise.resolve(null));
          field.paste(clip, true);
        })();
        return true;
      }
      if (keycode === KeyCode.c || keycode === KeyCode.insert) {
        field.copy();
        return true;
      }
      if (keycode === KeyCode.x) {
        field.cut(true);
        return true;
      }
      if (keycode === KeyCode.a) {
        field.selectAll();
        return true;
      }
    }

    const shift = input != null && input.shift();
    if (shift) {
      const temp = f.cursor;
      if (keycode === KeyCode.left) f.moveCursor(false, jump);
      else if (keycode === KeyCode.right) f.moveCursor(true, jump);
      else if (keycode === KeyCode.home) f.cursor = 0;
      else if (keycode === KeyCode.end) f.cursor = field.getText().length;
      else return false;
      if (!f.hasSelection) {
        f.selectionStart = temp;
        f.hasSelection = true;
      }
    } else {
      if (keycode === KeyCode.left) { f.moveCursor(false, jump); field.clearSelection(); }
      else if (keycode === KeyCode.right) { f.moveCursor(true, jump); field.clearSelection(); }
      else if (keycode === KeyCode.home) { f.cursor = 0; field.clearSelection(); }
      else if (keycode === KeyCode.end) { f.cursor = field.getText().length; field.clearSelection(); }
      else if (keycode === KeyCode.escape || keycode === KeyCode.back) {
        stage.setKeyboardFocus(null);
      } else {
        return false;
      }
    }
    f.cursor = Mathf.clamp(f.cursor, 0, field.getText().length);
    return true;
  }

  keyTyped(event: InputEvent, character: string): boolean {
    const field = this.field;
    const f = field as unknown as {
      cursor: number; selectionStart: number; hasSelection: boolean; usingHiddenInput: boolean;
      textStr: string; filter: TextFieldFilter | null;
      deleteText(fireChangeEvent: boolean): number;
      insert(position: number, text: string, to: string): string;
      withinMaxLength(size: number): boolean;
      changeText(oldText: string, newText: string): boolean;
      updateDisplayText(): void; renderOffset: number;
    };
    if (field.isDisabled()) return false;
    if (f.usingHiddenInput) return true;

    const stage = field.getScene();
    if (stage == null || stage.getKeyboardFocus() !== field) return false;

    const ch = character;
    if (ch === '\u007f' || ch === '\b' || ch === '\t' || ch === '\r' || ch === '\n') {
      if (ch === '\b' || ch === '\u007f') {
        const deleteChar = ch === '\u007f';
        const oldText = f.textStr;
        const oldCursor = f.cursor;
        if (f.hasSelection) {
          f.cursor = f.deleteText(true);
        } else if (!deleteChar && f.cursor > 0) {
          f.textStr = f.textStr.substring(0, f.cursor - 1) + f.textStr.substring(f.cursor);
          f.cursor--;
          f.renderOffset = 0;
          f.changeText(oldText, f.textStr);
        } else if (deleteChar && f.cursor < f.textStr.length) {
          f.textStr = f.textStr.substring(0, f.cursor) + f.textStr.substring(f.cursor + 1);
          f.changeText(oldText, f.textStr);
        }
        f.updateDisplayText();
        field.setCursorPosition(f.cursor);
        return true;
      }
      // tab/enter: release focus (traversal)
      stage.setKeyboardFocus(null);
      return true;
    }
    if (ch < ' ') return false;

    if (f.filter != null && !f.filter.acceptChar(field, ch)) return true;
    if (!f.withinMaxLength(f.textStr.length)) return true;
    const oldText = f.textStr;
    if (f.hasSelection) f.cursor = f.deleteText(false);
    f.textStr = f.insert(f.cursor, ch, f.textStr);
    f.cursor++;
    f.changeText(oldText, f.textStr);
    f.updateDisplayText();
    field.setCursorPosition(f.cursor);
    return true;
  }
}

/** letter index under local x (uses protected glyph positions). */
function letterUnderCursor(field: TextField, x: number): number {
  const f = field as unknown as {
    textOffset: number; fontOffset: number; glyphPositions: number[]; visibleTextStart: number;
    getBackgroundDrawable(): Drawable | null; getStyle(): TextFieldStyle;
  };
  // Java: TextField.java L113-115 — x -= textOffset + fontOffset -
  // style.font.getData().cursorX - glyphPositions.get(visibleTextStart).
  let px = x - f.textOffset - f.fontOffset + (f.getStyle().font?.data.cursorX ?? 0) + f.glyphPositions[f.visibleTextStart];
  const background = f.getBackgroundDrawable();
  if (background != null) px -= background.getLeftWidth();
  const positions = f.glyphPositions;
  const n = positions.length;
  for (let i = 1; i < n; i++) {
    if (positions[i] > px) {
      if (positions[i] - px <= px - positions[i - 1]) return i;
      return i - 1;
    }
  }
  return n - 1;
}

function wordUnderCursorIndex(field: TextField, at: number): [number, number] {
  const text = field.getText();
  let right = text.length, left = 0;
  const isWord = (c: string) => /[a-zA-Z0-9]/.test(c);
  if (at >= text.length) {
    left = text.length;
    right = 0;
  } else {
    for (let index = at; index < right; index++) {
      if (!isWord(text[index])) { right = index; break; }
    }
    for (let index = at - 1; index > -1; index--) {
      if (!isWord(text[index])) { left = index + 1; break; }
    }
  }
  return [left, right];
}

/** word-jump cursor movement (arc TextField.moveCursor). */
TextField.prototype.moveCursor = function (this: TextField, forward: boolean, jump: boolean): void {
  const f = this as unknown as { cursor: number };
  const text = this.getText();
  const limit = forward ? text.length : 0;
  const isWord = (c: string) => /[a-zA-Z0-9]/.test(c);
  const continueCursor = (index: number, offset: number) => isWord(text[index + offset]);
  if (forward) {
    while (++f.cursor < limit && jump) {
      if (!continueCursor(f.cursor, 0)) break;
    }
  } else {
    while (--f.cursor > limit && jump) {
      if (!continueCursor(f.cursor, -1)) break;
    }
  }
  f.cursor = Mathf.clamp(f.cursor, 0, text.length);
} as never;

// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging -- see the class above
export interface TextField {
  moveCursor(forward: boolean, jump: boolean): void;
}

// ---------------------------------------------------------------------------
// ScrollPane
// ---------------------------------------------------------------------------

export class ScrollPaneStyle extends Style {
  background: Drawable | null = null;
  corner: Drawable | null = null;
  hScroll: Drawable | null = null;
  hScrollKnob: Drawable | null = null;
  vScroll: Drawable | null = null;
  vScrollKnob: Drawable | null = null;
}

export class ScrollPane extends Table {
  protected hScrollBounds = new Rect();
  protected vScrollBounds = new Rect();
  protected hKnobBounds = new Rect();
  protected vKnobBounds = new Rect();
  protected widgetAreaBounds = new Rect();
  protected disableX = false;
  protected disableY = false;
  protected scrollX = false;
  protected scrollY = false;
  protected vScrollOnRight = true;
  protected hScrollOnBottom = true;
  protected amountX = 0;
  protected amountY = 0;
  protected visualAmountX = 0;
  protected visualAmountY = 0;
  protected maxX = 0;
  protected maxY = 0;
  protected touchScrollH = false;
  protected touchScrollV = false;
  protected areaWidth = 0;
  protected areaHeight = 0;
  protected fadeAlpha = 1;
  protected fadeAlphaSeconds = 1;
  protected fadeDelay = 0;
  protected fadeDelaySeconds = 1;
  protected flickScroll = true;
  protected velocityX = 0;
  protected velocityY = 0;
  protected flingTimer = 0;
  protected flingTime = 1;
  protected draggingPointer: number | null = null;
  protected style: ScrollPaneStyle;
  protected widget: Element | null = null;
  protected fadeScrollBars = false;
  protected smoothScrolling = true;
  protected overscrollX = true;
  protected overscrollY = true;
  protected overscrollDistance = 50;
  protected overscrollSpeedMin = 30;
  protected overscrollSpeedMax = 200;
  protected forceScrollX = false;
  protected forceScrollY = false;
  protected clampEnabled = true;
  protected scrollbarsOnTop = false;
  protected variableSizeKnobs = true;
  protected clipEnabled = true;
  protected lastDragX = 0;
  protected lastDragY = 0;
  protected lastDragTime = 0;

  constructor(widget?: Element | null, style?: ScrollPaneStyle) {
    super();
    this.style = style ?? sceneStyle<ScrollPaneStyle>('scrollPane') ?? new ScrollPaneStyle();
    this.touchable = 'childrenOnly';
    this.setWidget(widget ?? null);
    this.setSize(150, 150);
    // Java: arc/scene/ui/ScrollPane.java L75 — setTransform(true): the whole
    // pane (background, widget content AND scrollbars) draws in LOCAL space
    // under a pushed batch transform (draw() applies it below). Without it the
    // local-space scrollbar bounds (vScrollBounds etc.) rendered at
    // stage-(0,0)-based coordinates — the build-menu knob sliced through the
    // top-left wave pane as a 12px dark band.
    this.setTransform(true);

    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    // wheel scroll
    this.addListener(new class extends InputListener {
      scrolled(_e: InputEvent, _x: number, _y: number, _sx: number, amountY: number): boolean {
        self.resetFade();
        if (self.scrollY) self.setScrollY(self.amountY + self.getMouseWheelY() * amountY);
        return self.scrollX || self.scrollY;
      }
    }());

    // flick scroll (drag + fling) — y-down: dragging down shows earlier content
    this.addListener(new class extends InputListener {
      touchDown(_e: InputEvent, x: number, y: number, pointer: number, _button: KeyCode | null): boolean {
        if (self.draggingPointer != null) return false;
        self.draggingPointer = pointer;
        self.lastDragX = x;
        self.lastDragY = y;
        self.lastDragTime = Date.now();
        self.velocityX = 0;
        self.velocityY = 0;
        self.flingTimer = 0;
        self.resetFade();
        return true;
      }
      touchDragged(_e: InputEvent, x: number, y: number, pointer: number): void {
        if (pointer !== self.draggingPointer) return;
        const now = Date.now();
        const dt = Math.max(1, now - self.lastDragTime) / 1000;
        const dx = x - self.lastDragX;
        const dy = y - self.lastDragY;
        self.amountX -= dx;
        self.amountY -= dy;
        self.clampScroll();
        self.velocityX = -dx / dt;
        self.velocityY = dy / dt;
        self.lastDragX = x;
        self.lastDragY = y;
        self.lastDragTime = now;
        self.resetFade();
      }
      touchUp(_e: InputEvent, _x: number, _y: number, pointer: number, _button: KeyCode | null): void {
        if (pointer !== self.draggingPointer) return;
        self.draggingPointer = null;
        const speed = Math.sqrt(self.velocityX * self.velocityX + self.velocityY * self.velocityY);
        if (speed > 150 && self.flickScroll) {
          self.flingTimer = self.flingTime;
          self.resetFade();
        } else {
          self.velocityX = 0;
          self.velocityY = 0;
        }
      }
      enter(_e: InputEvent, _x: number, _y: number, pointer: number, _from: Element | null): void {
        if (pointer === -1) self.requestScroll();
      }
    }());
  }

  requestScroll(): void {
    // arc Element.requestScroll — unconditional
    const scene = Core.scene ?? this.getScene();
    scene?.setScrollFocus(this);
  }

  protected resetFade(): void {
    this.fadeAlpha = this.fadeAlphaSeconds;
    this.fadeDelay = this.fadeDelaySeconds;
  }

  cancel(): void {
    this.draggingPointer = null;
    this.touchScrollH = false;
    this.touchScrollV = false;
    this.flingTimer = 0;
    this.velocityX = 0;
    this.velocityY = 0;
  }

  protected clampScroll(): void {
    if (!this.clampEnabled) return;
    this.scrollXFn(this.overscrollX
      ? Mathf.clamp(this.amountX, -this.overscrollDistance, this.maxX + this.overscrollDistance)
      : Mathf.clamp(this.amountX, 0, this.maxX));
    this.scrollYFn(this.overscrollY
      ? Mathf.clamp(this.amountY, -this.overscrollDistance, this.maxY + this.overscrollDistance)
      : Mathf.clamp(this.amountY, 0, this.maxY));
  }

  getStyle(): ScrollPaneStyle { return this.style; }

  setStyle(style: ScrollPaneStyle): void {
    if (style == null) throw new Error('style cannot be null.');
    this.style = style;
    this.invalidateHierarchy();
  }

  act(delta: number): void {
    super.act(delta);

    if (this.fadeAlpha > 0 && this.fadeScrollBars && this.draggingPointer == null
      && !this.touchScrollH && !this.touchScrollV) {
      this.fadeDelay -= delta;
      if (this.fadeDelay <= 0) this.fadeAlpha = Math.max(0, this.fadeAlpha - delta);
    }

    if (this.flingTimer > 0) {
      this.resetFade();
      const alpha = this.flingTimer / this.flingTime;
      this.amountX -= this.velocityX * alpha * delta;
      this.amountY -= this.velocityY * alpha * delta;
      this.clampScroll();

      if (this.amountX === -this.overscrollDistance) this.velocityX = 0;
      if (this.amountX >= this.maxX + this.overscrollDistance) this.velocityX = 0;
      if (this.amountY === -this.overscrollDistance) this.velocityY = 0;
      if (this.amountY >= this.maxY + this.overscrollDistance) this.velocityY = 0;

      this.flingTimer -= delta;
      if (this.flingTimer <= 0) {
        this.velocityX = 0;
        this.velocityY = 0;
      }
    }

    if (this.smoothScrolling && this.flingTimer <= 0 && this.draggingPointer == null) {
      if (this.visualAmountX !== this.amountX) {
        if (this.visualAmountX < this.amountX) {
          this.visualScrollX(Math.min(this.amountX, this.visualAmountX + Math.max(200 * delta, (this.amountX - this.visualAmountX) * 7 * delta)));
        } else {
          this.visualScrollX(Math.max(this.amountX, this.visualAmountX - Math.max(200 * delta, (this.visualAmountX - this.amountX) * 7 * delta)));
        }
      }
      if (this.visualAmountY !== this.amountY) {
        if (this.visualAmountY < this.amountY) {
          this.visualScrollY(Math.min(this.amountY, this.visualAmountY + Math.max(200 * delta, (this.amountY - this.visualAmountY) * 7 * delta)));
        } else {
          this.visualScrollY(Math.max(this.amountY, this.visualAmountY - Math.max(200 * delta, (this.visualAmountY - this.amountY) * 7 * delta)));
        }
      }
    } else {
      if (this.visualAmountX !== this.amountX) this.visualScrollX(this.amountX);
      if (this.visualAmountY !== this.amountY) this.visualScrollY(this.amountY);
    }

    if (this.draggingPointer == null) {
      if (this.overscrollX && this.scrollX) {
        if (this.amountX < 0) {
          this.resetFade();
          this.amountX += (this.overscrollSpeedMin + (this.overscrollSpeedMax - this.overscrollSpeedMin) * -this.amountX / this.overscrollDistance) * delta;
          if (this.amountX > 0) this.scrollXFn(0);
        } else if (this.amountX > this.maxX) {
          this.resetFade();
          this.amountX -= (this.overscrollSpeedMin + (this.overscrollSpeedMax - this.overscrollSpeedMin) * -(this.maxX - this.amountX) / this.overscrollDistance) * delta;
          if (this.amountX < this.maxX) this.scrollXFn(this.maxX);
        }
      }
      if (this.overscrollY && this.scrollY) {
        if (this.amountY < 0) {
          this.resetFade();
          this.amountY += (this.overscrollSpeedMin + (this.overscrollSpeedMax - this.overscrollSpeedMin) * -this.amountY / this.overscrollDistance) * delta;
          if (this.amountY > 0) this.scrollYFn(0);
        } else if (this.amountY > this.maxY) {
          this.resetFade();
          this.amountY -= (this.overscrollSpeedMin + (this.overscrollSpeedMax - this.overscrollSpeedMin) * -(this.maxY - this.amountY) / this.overscrollDistance) * delta;
          if (this.amountY < this.maxY) this.scrollYFn(this.maxY);
        }
      }
    }
  }

  setClipEnabled(clip: boolean): void { this.clipEnabled = clip; }

  layout(): void {
    const bg = this.style.background;
    const hScrollKnob = this.style.hScrollKnob;
    const vScrollKnob = this.style.vScrollKnob;

    let bgLeftWidth = 0, bgRightWidth = 0, bgTopHeight = 0, bgBottomHeight = 0;
    if (bg != null) {
      bgLeftWidth = bg.getLeftWidth();
      bgRightWidth = bg.getRightWidth();
      bgTopHeight = bg.getTopHeight();
      bgBottomHeight = bg.getBottomHeight();
    }

    const width = this.getWidth();
    const height = this.getHeight();

    let scrollbarHeight = 0;
    if (hScrollKnob != null) scrollbarHeight = hScrollKnob.getMinHeight();
    if (this.style.hScroll != null) scrollbarHeight = Math.max(scrollbarHeight, this.style.hScroll.getMinHeight());
    let scrollbarWidth = 0;
    if (vScrollKnob != null) scrollbarWidth = vScrollKnob.getMinWidth();
    if (this.style.vScroll != null) scrollbarWidth = Math.max(scrollbarWidth, this.style.vScroll.getMinWidth());

    this.areaWidth = width - bgLeftWidth - bgRightWidth;
    this.areaHeight = height - bgTopHeight - bgBottomHeight;

    if (this.widget == null) return;

    let widgetWidth = this.widget.getPrefWidth();
    let widgetHeight = this.widget.getPrefHeight();

    this.scrollX = this.forceScrollX || (widgetWidth > this.areaWidth && !this.disableX);
    this.scrollY = this.forceScrollY || (widgetHeight > this.areaHeight && !this.disableY);

    const fade = this.fadeScrollBars;
    if (!fade) {
      if (this.scrollY) {
        this.areaWidth -= scrollbarWidth;
        if (!this.scrollX && widgetWidth > this.areaWidth && !this.disableX) this.scrollX = true;
      }
      if (this.scrollX) {
        this.areaHeight -= scrollbarHeight;
        if (!this.scrollY && widgetHeight > this.areaHeight && !this.disableY) {
          this.scrollY = true;
          this.areaWidth -= scrollbarWidth;
        }
      }
    }

    // bounds of the scrollable area (y-down: y from top)
    this.widgetAreaBounds.set(bgLeftWidth, bgTopHeight, this.areaWidth, this.areaHeight);

    if (!fade && !this.scrollbarsOnTop) {
      if (this.scrollX && this.hScrollOnBottom) this.widgetAreaBounds.height -= scrollbarHeight;
      if (this.scrollY && !this.vScrollOnRight) this.widgetAreaBounds.x += scrollbarWidth;
    }

    widgetWidth = this.disableX ? this.areaWidth : Math.max(this.areaWidth, widgetWidth);
    widgetHeight = this.disableY ? this.areaHeight : Math.max(this.areaHeight, widgetHeight);

    this.maxX = widgetWidth - this.areaWidth;
    this.maxY = widgetHeight - this.areaHeight;

    if (fade && this.scrollX && this.scrollY) {
      this.maxY -= scrollbarHeight;
      this.maxX -= scrollbarWidth;
    }
    // arc ScrollPane.layout L481-482: only X is clamped here; the Y clamp is
    // commented out upstream (amountY is left alone until act()'s overscroll
    // spring-back / clampScroll handles it).
    this.scrollXFn(Mathf.clamp(this.amountX, 0, this.maxX));
    // this.scrollYFn(Mathf.clamp(this.amountY, 0, this.maxY));

    if (this.scrollX && hScrollKnob != null) {
      const hScrollHeight = hScrollKnob.getMinHeight();
      const boundsX = this.vScrollOnRight ? bgLeftWidth : bgLeftWidth + scrollbarWidth;
      const boundsY = this.hScrollOnBottom ? height - bgBottomHeight - hScrollHeight : bgTopHeight;
      this.hScrollBounds.set(boundsX, boundsY, this.areaWidth, hScrollHeight);
      this.hKnobBounds.width = this.variableSizeKnobs
        ? Math.max(hScrollKnob.getMinWidth(), Math.trunc(this.hScrollBounds.width * this.areaWidth / Math.max(1, widgetWidth)))
        : hScrollKnob.getMinWidth();
      this.hKnobBounds.height = hScrollKnob.getMinHeight();
      this.hKnobBounds.x = this.hScrollBounds.x + Math.trunc((this.hScrollBounds.width - this.hKnobBounds.width) * this.getScrollPercentX());
      this.hKnobBounds.y = this.hScrollBounds.y;
    } else {
      this.hScrollBounds.setSize(0, 0);
      this.hKnobBounds.setSize(0, 0);
    }

    if (this.scrollY && vScrollKnob != null) {
      const vScrollWidth = vScrollKnob.getMinWidth();
      const boundsY = bgTopHeight;
      const boundsX = this.vScrollOnRight ? width - bgRightWidth - vScrollWidth : bgLeftWidth;
      this.vScrollBounds.set(boundsX, boundsY, vScrollWidth, this.areaHeight);
      this.vKnobBounds.width = vScrollKnob.getMinWidth();
      this.vKnobBounds.height = this.variableSizeKnobs
        ? Math.max(vScrollKnob.getMinHeight(), Math.trunc(this.vScrollBounds.height * this.areaHeight / Math.max(1, widgetHeight)))
        : vScrollKnob.getMinHeight();
      this.vKnobBounds.x = boundsX;
      this.vKnobBounds.y = this.vScrollBounds.y + Math.trunc((this.vScrollBounds.height - this.vKnobBounds.height) * this.getScrollPercentY());
    } else {
      this.vScrollBounds.setSize(0, 0);
      this.vKnobBounds.setSize(0, 0);
    }

    this.widget.setSize(widgetWidth, widgetHeight);
    this.widget.validate();
  }

  draw(batch: SpriteBatch): void {
    if (this.widget == null) return;
    this.validate();

    // Java: arc ScrollPane.draw L543 — "Setup transform for this group":
    // applyTransform(computeTransform()) ... resetTransform() at L623. All
    // draws below (background, widget, scrollbars) are in the pane's LOCAL
    // space; the transform maps them to the pane's stage position.
    this.applyTransform(batch);
    try {
      this.drawPane(batch);
    } finally {
      this.resetTransform(batch);
    }
  }

  /** arc ScrollPane.draw body (L545-621) — must run under applyTransform. */
  private drawPane(batch: SpriteBatch): void {
    if (this.scrollX) {
      this.hKnobBounds.x = this.hScrollBounds.x + Math.trunc((this.hScrollBounds.width - this.hKnobBounds.width) * this.getVisualScrollPercentX());
    }
    if (this.scrollY) {
      this.vKnobBounds.y = this.vScrollBounds.y + Math.trunc((this.vScrollBounds.height - this.vKnobBounds.height) * this.getVisualScrollPercentY());
    }

    // widget position (y-down). Java (y-up) is
    //   y -= scrollY ? (maxY - visualAmountY) : maxY
    // with the widget bottom anchored at the area bottom; flipping the axis
    // for y-down anchors the widget TOP at the area TOP, so:
    //   amountY = 0  ->  widget.y = areaY   (first row fully visible)
    //   amountY = maxY -> widget.y = areaY - maxY (last row at the bottom)
    // (maxY is 0 whenever !scrollY, mirroring the Java no-op branch.)
    let y = this.widgetAreaBounds.y;
    if (!this.scrollY) y -= this.maxY;
    else y -= this.visualAmountY;

    let x = this.widgetAreaBounds.x;
    if (this.scrollX) x -= this.visualAmountX;

    // arc ScrollPane.draw L563-577: with non-fading bars drawn ON TOP of the
    // content, the widget is shifted so the end-of-scroll row is not hidden
    // under the bar (y-up "+= bar" = y-down "-= bar"; never set by Mindustry).
    if (!this.fadeScrollBars && this.scrollbarsOnTop) {
      if (this.scrollX && this.hScrollOnBottom) {
        let scrollbarHeight = 0;
        if (this.style.hScrollKnob != null) scrollbarHeight = this.style.hScrollKnob.getMinHeight();
        if (this.style.hScroll != null) scrollbarHeight = Math.max(scrollbarHeight, this.style.hScroll.getMinHeight());
        y -= scrollbarHeight;
      }
      if (this.scrollY && !this.vScrollOnRight) {
        let scrollbarWidth = 0;
        if (this.style.vScrollKnob != null) scrollbarWidth = this.style.vScrollKnob.getMinWidth();
        if (this.style.vScroll != null) scrollbarWidth = Math.max(scrollbarWidth, this.style.vScroll.getMinWidth());
        x += scrollbarWidth;
      }
    }

    // (draw() already early-returns when widget is null — re-narrow for TS)
    const widget = this.widget;
    if (widget != null) {
      widget.setPosition(x, y);

      if (widget instanceof Group) {
        const bounds = this.widgetAreaBounds;
        (widget as Group).setCullingArea(new Rect(
          -widget.x + bounds.x, -widget.y + bounds.y, bounds.width, bounds.height));
      }
    }

    const prev = Draw.getColor();

    if (this.style.background != null) {
      Draw.color(this.color.r, this.color.g, this.color.b, this.color.a * this.parentAlpha);
      this.style.background.draw(batch, 0, 0, this.getWidth(), this.getHeight());
    }

    // clip to the widget area (scissor in stage space)
    const origin = this.localToStageCoordinates(new Vec2(this.widgetAreaBounds.x, this.widgetAreaBounds.y));
    let clipped = false;
    if (this.clipEnabled) {
      Draw.flush();
      clipped = ScissorStack.push(origin.x, origin.y, this.widgetAreaBounds.width, this.widgetAreaBounds.height);
    }
    if (!this.clipEnabled || clipped) {
      this.drawChildren(batch);
    }
    if (clipped) {
      Draw.flush();
      ScissorStack.pop();
    }

    // scrollbars — drawn on top, with the fade alpha applied to the color
    // (arc ScrollPane.draw: color.a * parentAlpha * Interp.fade.apply(fadeAlpha / fadeAlphaSeconds))
    const fadeT = this.fadeAlpha / this.fadeAlphaSeconds;
    const fadeMul = fadeT * fadeT * fadeT * (fadeT * (fadeT * 6 - 15) + 10); // Interp.fade (smootherstep)
    Draw.color(this.color.r, this.color.g, this.color.b, this.color.a * this.parentAlpha * fadeMul);
    const style = this.style;
    if (this.scrollX && this.scrollY && style.corner != null) {
      style.corner.draw(batch, this.hScrollBounds.x + this.hScrollBounds.width, this.hScrollBounds.y,
        this.vScrollBounds.width, this.vScrollBounds.y);
    }
    // arc draws NOTHING when the knob style is null (no invented fallback
    // bar — the old port-only gray overlay was the "plain gray rectangle
    // overlapping content" defect; ScrollPane.java L601-613).
    if (this.scrollX) {
      if (style.hScroll != null) style.hScroll.draw(batch, this.hScrollBounds.x, this.hScrollBounds.y, this.hScrollBounds.width, this.hScrollBounds.height);
      if (style.hScrollKnob != null) style.hScrollKnob.draw(batch, this.hKnobBounds.x, this.hKnobBounds.y, this.hKnobBounds.width, this.hKnobBounds.height);
    }
    if (this.scrollY) {
      if (style.vScroll != null) style.vScroll.draw(batch, this.vScrollBounds.x, this.vScrollBounds.y, this.vScrollBounds.width, this.vScrollBounds.height);
      if (style.vScrollKnob != null) style.vScrollKnob.draw(batch, this.vKnobBounds.x, this.vKnobBounds.y, this.vKnobBounds.width, this.vKnobBounds.height);
    }

    Draw.color(prev);
  }

  getPrefWidth(): number {
    let width = 0;
    if (this.widget != null) {
      this.validate();
      width = this.widget.getPrefWidth();
    }
    if (this.style.background != null) width += this.style.background.getLeftWidth() + this.style.background.getRightWidth();
    return width;
  }

  getPrefHeight(): number {
    let height = 0;
    if (this.widget != null) {
      this.validate();
      height = this.widget.getPrefHeight();
    }
    if (this.style.background != null) height += this.style.background.getTopHeight() + this.style.background.getBottomHeight();
    return height;
  }

  getMinWidth(): number { return 0; }
  getMinHeight(): number { return 0; }

  getWidget(): Element | null { return this.widget; }

  setWidget(widget: Element | null): void {
    if (widget === (this as unknown as Element)) throw new Error('widget cannot be the ScrollPane.');
    if (this.widget != null) super.removeChild(this.widget, false);
    this.widget = widget;
    if (widget != null) super.addChild(widget);
    this.invalidate();
  }

  removeChild(actor: Element, unfocus?: boolean): boolean {
    if (actor !== this.widget) return false;
    this.widget = null;
    return super.removeChild(actor, unfocus !== false);
  }

  hit(x: number, y: number, touchable: boolean): Element | null {
    if (x < 0 || x >= this.getWidth() || y < 0 || y >= this.getHeight()) return null;
    if (this.scrollX && this.hScrollBounds.contains(x, y)) return this;
    if (this.scrollY && this.vScrollBounds.contains(x, y)) return this;
    return super.hit(x, y, touchable);
  }

  protected scrollXFn(pixelsX: number): void { this.amountX = pixelsX; }
  protected scrollYFn(pixelsY: number): void { this.amountY = pixelsY; }
  protected visualScrollX(pixelsX: number): void { this.visualAmountX = pixelsX; }
  protected visualScrollY(pixelsY: number): void { this.visualAmountY = pixelsY; }

  protected getMouseWheelY(): number { return Math.min(this.areaHeight, this.areaHeight * 0.9 / 4); }

  setScrollXForce(pixels: number): void { this.visualAmountX = pixels; this.amountX = pixels; }
  getScrollX(): number { return this.amountX; }
  setScrollYForce(pixels: number): void { this.visualAmountY = pixels; this.amountY = pixels; }
  getScrollY(): number { return this.amountY; }

  updateVisualScroll(): void {
    this.visualAmountX = this.amountX;
    this.visualAmountY = this.amountY;
  }

  getVisualScrollX(): number { return !this.scrollX ? 0 : this.visualAmountX; }
  getVisualScrollY(): number { return !this.scrollY ? 0 : this.visualAmountY; }
  getVisualScrollPercentX(): number { return Mathf.clamp(this.visualAmountX / this.maxX, 0, 1); }
  getVisualScrollPercentY(): number { return Mathf.clamp(this.visualAmountY / this.maxY, 0, 1); }
  getScrollPercentX(): number {
    if (Number.isNaN(this.amountX / this.maxX)) return 1;
    return Mathf.clamp(this.amountX / this.maxX, 0, 1);
  }
  getScrollPercentY(): number {
    if (Number.isNaN(this.amountY / this.maxY)) return 1;
    return Mathf.clamp(this.amountY / this.maxY, 0, 1);
  }

  setScrollPercentX(percentX: number): void { this.scrollXFn(this.maxX * Mathf.clamp(percentX, 0, 1)); }
  setScrollPercentY(percentY: number): void { this.scrollYFn(this.maxY * Mathf.clamp(percentY, 0, 1)); }

  setFlickScroll(flickScroll: boolean): void {
    if (this.flickScroll === flickScroll) return;
    this.flickScroll = flickScroll;
    this.invalidate();
  }

  /** Scrolls so the rect (widget coords, y-down from widget top) is in view. */
  scrollTo(x: number, y: number, width: number, height: number, centerHorizontal = false, centerVertical = false): void {
    let amountX = this.amountX;
    if (centerHorizontal) amountX = x - this.areaWidth / 2 + width / 2;
    else {
      if (x + width > amountX + this.areaWidth) amountX = x + width - this.areaWidth;
      if (x < amountX) amountX = x;
    }
    this.scrollXFn(Mathf.clamp(amountX, 0, this.maxX));

    // y-down: amountY measures how far the widget top is above the view top
    let amountY = this.amountY;
    if (centerVertical) amountY = y + height / 2 - this.areaHeight / 2;
    else {
      if (y < amountY) amountY = y;
      if (y + height > amountY + this.areaHeight) amountY = y + height - this.areaHeight;
    }
    this.scrollYFn(Mathf.clamp(amountY, 0, this.maxY));
  }

  getMaxX(): number { return this.maxX; }
  getMaxY(): number { return this.maxY; }

  getScrollBarHeight(): number {
    if (!this.scrollX) return 0;
    let height = 0;
    if (this.style.hScrollKnob != null) height = this.style.hScrollKnob.getMinHeight();
    if (this.style.hScroll != null) height = Math.max(height, this.style.hScroll.getMinHeight());
    return height;
  }

  getScrollBarWidth(): number {
    if (!this.scrollY) return 0;
    let width = 0;
    if (this.style.vScrollKnob != null) width = this.style.vScrollKnob.getMinWidth();
    if (this.style.vScroll != null) width = Math.max(width, this.style.vScroll.getMinWidth());
    return width;
  }

  getScrollWidth(): number { return this.areaWidth; }
  getScrollHeight(): number { return this.areaHeight; }

  isScrollX(): boolean { return this.scrollX; }
  isScrollY(): boolean { return this.scrollY; }

  setScrollX(pixels: number): void { this.scrollXFn(Mathf.clamp(pixels, 0, this.maxX)); }
  setScrollY(pixels: number): void { this.scrollYFn(Mathf.clamp(pixels, 0, this.maxY)); }

  setScrollingDisabled(x: boolean, y: boolean): void { this.disableX = x; this.disableY = y; }
  setScrollingDisabledX(x: boolean): void { this.disableX = x; }
  setScrollingDisabledY(y: boolean): void { this.disableY = y; }
  isScrollingDisabledX(): boolean { return this.disableX; }
  isScrollingDisabledY(): boolean { return this.disableY; }

  isLeftEdge(): boolean { return !this.scrollX || this.amountX <= 0; }
  isRightEdge(): boolean { return !this.scrollX || this.amountX >= this.maxX; }
  isTopEdge(): boolean { return !this.scrollY || this.amountY <= 0; }
  isBottomEdge(): boolean { return !this.scrollY || this.amountY >= this.maxY; }

  isDragging(): boolean { return this.draggingPointer != null; }
  isPanning(): boolean { return this.draggingPointer != null; }
  isFlinging(): boolean { return this.flingTimer > 0; }

  getVelocityX(): number { return this.velocityX; }
  setVelocityX(v: number): void { this.velocityX = v; }
  getVelocityY(): number { return this.velocityY; }
  setVelocityY(v: number): void { this.velocityY = v; }

  setOverscroll(overscrollX: boolean, overscrollY: boolean): void {
    this.overscrollX = overscrollX;
    this.overscrollY = overscrollY;
  }

  setupOverscroll(distance: number, speedMin: number, speedMax: number): void {
    this.overscrollDistance = distance;
    this.overscrollSpeedMin = speedMin;
    this.overscrollSpeedMax = speedMax;
  }

  setForceScroll(x: boolean, y: boolean): void {
    this.forceScrollX = x;
    this.forceScrollY = y;
  }

  setFlingTime(flingTime: number): void { this.flingTime = flingTime; }
  setClampEnabled(clamp: boolean): void { this.clampEnabled = clamp; }

  setScrollBarPositions(bottom: boolean, right: boolean): void {
    this.hScrollOnBottom = bottom;
    this.vScrollOnRight = right;
  }

  setFadeScrollBars(fadeScrollBars: boolean): void {
    if (this.fadeScrollBars === fadeScrollBars) return;
    this.fadeScrollBars = fadeScrollBars;
    if (!fadeScrollBars) this.fadeAlpha = this.fadeAlphaSeconds;
    this.invalidate();
  }

  setupFadeScrollBars(fadeAlphaSeconds: number, fadeDelaySeconds: number): void {
    this.fadeAlphaSeconds = fadeAlphaSeconds;
    this.fadeDelaySeconds = fadeDelaySeconds;
  }

  setSmoothScrolling(smoothScrolling: boolean): void { this.smoothScrolling = smoothScrolling; }
  setScrollbarsOnTop(scrollbarsOnTop: boolean): void { this.scrollbarsOnTop = scrollbarsOnTop; this.invalidate(); }
  getVariableSizeKnobs(): boolean { return this.variableSizeKnobs; }
  setVariableSizeKnobs(variableSizeKnobs: boolean): void { this.variableSizeKnobs = variableSizeKnobs; }
}

// ---------------------------------------------------------------------------
// ButtonGroup
// ---------------------------------------------------------------------------

export class ButtonGroup<T extends Button = Button> {
  private buttons: T[] = [];
  private checkedButtons: T[] = [];
  private minCheckCount: number;
  private maxCheckCount = 1;
  private uncheckLastFlag = true;
  private lastChecked: T | null = null;

  constructor(...buttons: T[]) {
    this.minCheckCount = buttons.length > 0 ? 0 : 1;
    this.add(...buttons);
    this.minCheckCount = 1;
  }

  add(...buttons: T[]): void {
    for (const button of buttons) {
      if (button == null) throw new Error('button cannot be null.');
      button.buttonGroup = null;
      const shouldCheck = button.isChecked || this.buttons.length < this.minCheckCount;
      button.setChecked(false);
      button.buttonGroup = this as unknown as ButtonGroup<Button>;
      this.buttons.push(button);
      button.setChecked(shouldCheck);
    }
  }

  remove(...buttons: T[]): void {
    for (const button of buttons) {
      if (button == null) throw new Error('button cannot be null.');
      button.buttonGroup = null;
      const idx = this.buttons.indexOf(button);
      if (idx !== -1) this.buttons.splice(idx, 1);
      const cidx = this.checkedButtons.indexOf(button);
      if (cidx !== -1) this.checkedButtons.splice(cidx, 1);
    }
  }

  clear(): void {
    this.buttons.length = 0;
    this.checkedButtons.length = 0;
  }

  canCheck(button: T, newState: boolean): boolean {
    if (button.isChecked === newState) return false;

    if (!newState) {
      if (this.checkedButtons.length <= this.minCheckCount) return false;
      const idx = this.checkedButtons.indexOf(button);
      if (idx !== -1) this.checkedButtons.splice(idx, 1);
    } else {
      if (this.maxCheckCount !== -1 && this.checkedButtons.length >= this.maxCheckCount) {
        if (this.uncheckLastFlag) {
          const old = this.minCheckCount;
          this.minCheckCount = 0;
          this.lastChecked?.setChecked(false);
          this.minCheckCount = old;
        } else {
          return false;
        }
      }
      this.checkedButtons.push(button);
      this.lastChecked = button;
    }
    return true;
  }

  uncheckAll(): void {
    const old = this.minCheckCount;
    this.minCheckCount = 0;
    for (const button of this.buttons) button.setChecked(false);
    this.minCheckCount = old;
    this.checkedButtons.length = 0;
  }

  getChecked(): T | null {
    return this.checkedButtons.length > 0 ? this.checkedButtons[0] : null;
  }

  setCheckedText(text: string): void {
    for (const button of this.buttons) {
      if (button instanceof TextButton && text === button.getText()) {
        button.setChecked(true);
        return;
      }
    }
  }

  getCheckedIndex(): number {
    if (this.checkedButtons.length > 0) return this.buttons.indexOf(this.checkedButtons[0]);
    return -1;
  }

  getAllChecked(): T[] { return this.checkedButtons; }
  getButtons(): T[] { return this.buttons; }

  setMinCheckCount(minCheckCount: number): void { this.minCheckCount = minCheckCount; }

  setMaxCheckCount(maxCheckCount: number): void {
    this.maxCheckCount = maxCheckCount === 0 ? -1 : maxCheckCount;
  }

  setUncheckLast(uncheckLast: boolean): void { this.uncheckLastFlag = uncheckLast; }
}

// ---------------------------------------------------------------------------
// OS text input bridge (mobile) — arc Core.input.getTextInput(TextInput)
// ---------------------------------------------------------------------------
// Java mobile never types into the canvas TextField: focused fields open the
// OS input dialog instead (arc TextField.addInputDialog, TextField.java
// L172-198 → Core.input.getTextInput, Input.java L33-45 — TextInput carries
// text/maxLength/multiline + accepted/canceled callbacks). Browsers have no
// modal OS input, so the web equivalent is a DOM bottom bar with a REAL
// <input>/<textarea>: focusing a genuine DOM element from within the tap's
// transient-activation window is the only way to summon the software
// keyboard. Same platform-dialog spirit as the DOM <input type=file>
// chooser (mindustry/core/vars.ts showFileChooser).

export interface OsTextInput {
  /** arc TextInput.title (unused by the dark bar — the OS dialog shows it). */
  title?: string;
  /** arc TextInput.text — initial contents. */
  text?: string;
  /** arc TextInput.maxLength (0 = unlimited). */
  maxLength?: number;
  /** arc TextInput.multiline — textarea + newlines instead of a single line. */
  multiline?: boolean;
  /**
   * W19-A8 (#20): dedup key — the TextField whose OS dialog this bar is.
   * While a bar for the same owner is open, a second openOsTextInput call
   * just re-focuses the existing field (the DOM-gesture open inside the
   * pointerdown activation window and the queued scene tapped listener
   * both fire for one tap — Java opens its OS dialog once).
   */
  owner?: unknown;
  /** arc TextInput.accepted — fires once with the final text (OK / Enter). */
  accepted: (text: string) => void;
  /** arc TextInput.canceled — dismiss without applying. */
  canceled?: () => void;
}

/**
 * Opens the mobile OS-keyboard input bar (arc Core.input.getTextInput).
 * Returns true when the bar was opened (DOM available), false otherwise —
 * callers fall back to the desktop branch in that case.
 *
 * Java's OS input dialog is MODAL — no game input reaches MobileInput while
 * it is open. The DOM bar only covers the bottom strip, so the canvas below
 * would keep receiving gestures; osInputOpen() lets the input layer drop
 * them (gesturedetector onPointerDown — W15-P2, W15-R3b MED #5).
 */
let osInputOpenCount = 0;

/** True while at least one OS text-input bar is open (modal in Java). */
export function osInputOpen(): boolean {
  return osInputOpenCount > 0;
}

/** W19-A8 (#20): live bars keyed by their owner (see OsTextInput.owner). */
const osInputBars = new Map<unknown, { field: HTMLInputElement | HTMLTextAreaElement; close(): void }>();

export function openOsTextInput(opts: OsTextInput): boolean {
  if (typeof document === 'undefined' || document.body == null) return false;

  // W19-A8 (#20): owner dedup — a bar for this owner is already open: just
  // re-focus its field (idempotent; keeps the keyboard attached) and return.
  if (opts.owner != null && osInputBars.has(opts.owner)) {
    const existing = osInputBars.get(opts.owner)!;
    if (existing.field.isConnected) {
      existing.field.focus({ preventScroll: true });
      return true;
    }
    osInputBars.delete(opts.owner);
  }
  // Modal semantics (Java's OS dialog blocks the game): opening a bar for a
  // NEW owner dismisses the previous owner's bar — one field dialog at a
  // time. Ownerless bars (chat / promptText) manage their own lifecycle.
  for (const entry of osInputBars.values()) entry.close();

  const bar = document.createElement('div');
  Object.assign(bar.style, {
    position: 'fixed', left: '0', right: '0', bottom: '0', zIndex: '2147483647',
    background: '#000000d9', padding: '8px', boxSizing: 'border-box',
    display: 'flex', gap: '8px', alignItems: 'flex-end',
    fontFamily: 'sans-serif', direction: 'ltr',
  } satisfies Partial<CSSStyleDeclaration>);

  const field = opts.multiline === true
    ? document.createElement('textarea')
    : document.createElement('input');
  field.value = opts.text ?? '';
  if (opts.maxLength != null && opts.maxLength > 0) field.maxLength = opts.maxLength;
  Object.assign(field.style, {
    flex: '1', background: '#1b1b1b', color: '#ffffff',
    border: '1px solid #5a5a5a', borderRadius: '4px',
    font: '16px sans-serif', padding: '8px', outline: 'none',
    boxSizing: 'border-box', minWidth: '0',
  } satisfies Partial<CSSStyleDeclaration>);
  if (opts.multiline === true) {
    (field as HTMLTextAreaElement).rows = 4;
    (field as HTMLTextAreaElement).style.resize = 'none';
  }
  bar.appendChild(field);

  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    osInputOpenCount = Math.max(0, osInputOpenCount - 1);
    if (opts.owner != null) osInputBars.delete(opts.owner);
    bar.remove();
  };
  // W19-A8 (#20): register the closer BEFORE the field focus below so the
  // modal-dismiss loop above (new owner closes old bars) can use it.
  if (opts.owner != null) osInputBars.set(opts.owner, { field, close });
  const accept = (): void => {
    if (closed) return;
    const text = field.value;
    close();
    opts.accepted(text);
  };
  const cancel = (): void => {
    if (closed) return;
    close();
    opts.canceled?.();
  };

  const mkButton = (label: string, onClick: () => void): HTMLButtonElement => {
    const b = document.createElement('button');
    b.textContent = label;
    b.addEventListener('click', onClick);
    Object.assign(b.style, {
      background: '#3a3a3a', color: '#ffffff', border: '1px solid #666666',
      borderRadius: '4px', font: '16px sans-serif', padding: '10px 16px',
    } satisfies Partial<CSSStyleDeclaration>);
    return b;
  };
  bar.appendChild(mkButton('OK', accept));
  bar.appendChild(mkButton('✕', cancel));

  // single-line Enter = accept (arc: the OS dialog's Done button); Escape =
  // cancel. Multiline keeps Enter as a newline.
  (field as HTMLElement).addEventListener('keydown', (ev: KeyboardEvent) => {
    if (opts.multiline !== true && ev.key === 'Enter') {
      ev.preventDefault();
      accept();
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      cancel();
    }
  });
  // focus within the tap's user-activation window so the software keyboard opens
  bar.addEventListener('pointerdown', (ev) => ev.stopPropagation());

  document.body.appendChild(bar);
  osInputOpenCount++;
  field.focus({ preventScroll: true });
  field.setSelectionRange(field.value.length, field.value.length);
  return true;
}

// ---------------------------------------------------------------------------
// Table widget factories (prototype augmentation — installed once)
// ---------------------------------------------------------------------------
// The TYPE declarations for these factory methods live in table.ts
// (export interface Table, class/interface merging); this section installs the
// runtime implementations on Table.prototype.

let factoriesInstalled = false;

export function installWidgetFactories(): void {
  if (factoriesInstalled) return;
  factoriesInstalled = true;

  widgetRegistry.label = (text: string): Element => new Label(text);
  widgetRegistry.image = (drawable: Drawable): Element => new Image(drawable);

  const proto = Table.prototype as unknown as Record<string, unknown>;

  proto.button = function (this: Table, a: unknown, b?: unknown, c?: unknown, d?: unknown): Cell<Element> {
    // text + listener
    if (typeof a === 'string' && typeof b === 'function') {
      const button = new TextButton(a);
      button.clicked(b as () => void);
      return this.add(button);
    }
    // text + style + listener
    if (typeof a === 'string' && b instanceof TextButtonStyle && typeof c === 'function') {
      const button = new TextButton(a, b);
      button.clicked(c as () => void);
      return this.add(button);
    }
    // cons + [style] + listener
    if (typeof a === 'function' && b instanceof ButtonStyle && typeof c === 'function') {
      const button = new Button(b);
      button.clearChildren();
      button.clicked(c as () => void);
      (a as (bt: Button) => void)(button);
      return this.add(button);
    }
    if (typeof a === 'function' && typeof b === 'function') {
      const button = new Button();
      button.clearChildren();
      button.clicked(b as () => void);
      (a as (bt: Button) => void)(button);
      return this.add(button);
    }
    // icon variants
    if (a != null && typeof a === 'object' && 'draw' in (a as object)) {
      const icon = a as Drawable;
      if (b instanceof ImageButtonStyle) {
        // arc Table.button(icon, style, [isize,] listener): resizeImage(isize)
        // or icon.imageSize() when no explicit size (Table.java L474-486).
        const button = new ImageButton(icon, b);
        const listener = (typeof c === 'function' ? c : d) as (() => void) | undefined;
        if (listener != null) button.clicked(listener);
        button.resizeImage(typeof c === 'number' ? c : (icon.imageSize?.() ?? 40));
        return this.add(button);
      }
      const button = new ImageButton(icon);
      if (typeof b === 'function') button.clicked(b as () => void);
      else if (typeof b === 'number' && typeof c === 'function') {
        button.clicked(c as () => void);
        button.resizeImage(b);
      }
      return this.add(button);
    }
    // text + image [+ style] + clicked — arc Table.java L536-554. (The 5-arg
    // (text, image, style, imagesize, clicked) variant needs a wider factory
    // signature — see the button() declaration in table.ts.)
    if (typeof a === 'string' && b != null && typeof b === 'object' && 'draw' in (b as object)) {
      const image = b as Drawable;
      // (text, image, style, clicked) — imagesize = image.imageSize()
      if (c instanceof TextButtonStyle && typeof d === 'function') {
        const button = new TextButton(a, c);
        button.add(new Image(image)).size(image.imageSize?.() ?? 40);
        button.getCells().reverse();
        button.clicked(d as () => void);
        return this.add(button);
      }
      if (typeof c === 'number' && typeof d === 'function') {
        const button = new TextButton(a);
        button.add(new Image(image)).size(c);
        button.getCells().reverse();
        button.clicked(d as () => void);
        return this.add(button);
      }
      if (typeof c === 'function') {
        const button = new TextButton(a);
        button.add(new Image(image)).size(image.imageSize?.() ?? 40);
        button.getCells().reverse();
        button.clicked(c as () => void);
        return this.add(button);
      }
    }
    throw new Error('Table.button: unsupported arguments');
  };

  proto.image = function (this: Table, a?: Drawable | TextureRegion | string | null, b?: unknown): Cell<Image> {
    if (b instanceof Color) {
      const image = new Image(a ?? null);
      image.setColor(b);
      return this.add(image);
    }
    return this.add(new Image(a ?? null));
  };

  proto.field = function (this: Table, text: string, listener: (text: string) => void): Cell<TextField> {
    const field = new TextField(text);
    field.changed(() => listener(field.getText()));
    return this.add(field);
  };

  proto.area = function (this: Table, text: string, listener: (text: string) => void): Cell<TextField> {
    const field = new TextField(text);
    field.changed(() => listener(field.getText()));
    return this.add(field);
  };

  proto.slider = function (this: Table, min: number, max: number, step: number, a?: number | ((v: number) => void), b?: (v: number) => void): Cell<Slider> {
    const defvalue = typeof a === 'number' ? a : 0;
    const listener = typeof a === 'function' ? a : b;
    const slider = new Slider(min, max, step, false);
    slider.setValue(defvalue, false);
    if (listener != null) slider.moved(listener);
    return this.add(slider);
  };

  proto.check = function (this: Table, text: string, a: number | boolean | ((checked: boolean) => void), b?: boolean | ((checked: boolean) => void), c?: (checked: boolean) => void): Cell<CheckBox> {
    let checked = false;
    let listener: (checked: boolean) => void;
    let imagesize = 0;
    if (typeof a === 'number') {
      imagesize = a;
      checked = b as boolean;
      listener = c!;
    } else if (typeof a === 'boolean') {
      checked = a;
      listener = b as (checked: boolean) => void;
    } else {
      listener = a as (checked: boolean) => void;
    }
    const button = new CheckBox(text);
    button.changed(() => listener(button.isChecked));
    if (imagesize > 0) button.getImageCell()?.size(imagesize);
    button.setChecked(checked);
    return this.add(button);
  };

  proto.pane = function (this: Table, a?: Element | ScrollPaneStyle | ((t: Table) => void), b?: Element | ((t: Table) => void)): Cell<ScrollPane> {
    if (a instanceof ScrollPaneStyle) {
      if (typeof b === 'function') {
        const table = new Table();
        (b as (t: Table) => void)(table);
        return this.add(new ScrollPane(table, a));
      }
      return this.add(new ScrollPane(b as Element, a));
    }
    if (typeof a === 'function') {
      const table = new Table();
      (a as (t: Table) => void)(table);
      return this.add(new ScrollPane(table));
    }
    return this.add(new ScrollPane(a ?? null));
  };
}

// Install immediately on module load (idempotent) — Scene also calls this.
installWidgetFactories();
