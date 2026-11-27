/**
 * UI — port of mindustry.core.UI (the global `ui` instance) plus the font
 * loading of mindustry.ui.Fonts.
 *
 * - `loadFonts()` fetches font.woff / icon.ttf, registers FontFaces and builds
 *   the Font objects (def/outline 18px like Fonts.java, icon 30px, iconLarge
 *   48px with a baked darkGray border).
 * - `UI.load()` builds styles + icons + the UI click sound; `UI.init()` creates
 *   the Scene groups (menuGroup / hudGroup, visibility tied to GameState) and
 *   all fragments and dialogs, exactly like UI.init().
 * - Helpers: showMenu/showHUD/hideAll, showInfo/showConfirm/showInfoFade/
 *   showInfoToast/announce (the Mindustry label overlay fade), buttonOf (arc
 *   Table.button(text, icon, style, [size], listener) equivalents that the
 *   Table prototype factories don't cover), formatAmount/formatTime.
 */
import { Core } from '@/game/core';
import { Scene } from '@/game/arc/scene/scene';
import { Group } from '@/game/arc/scene/element';
import type { Element } from '@/game/arc/scene/element';
import { Table, WidgetGroup } from '@/game/arc/scene/table';
import type { Cell } from '@/game/arc/scene/table';
import { Label, TextButton, Image, Button, installWidgetFactories } from '@/game/arc/scene/widgets';
import type { TextButtonStyle, LabelStyle } from '@/game/arc/scene/widgets';
import { BaseDialog, Dialog } from '@/game/arc/scene/dialog';
import type { Drawable } from '@/game/arc/scene/drawable';
import { TextureRegionDrawable } from '@/game/arc/scene/drawable';
import { Color } from '@/game/arc/graphics/color';
import { Font, registerFontFace, Align } from '@/game/arc/graphics/font';
import type { GL } from '@/game/arc/graphics/gl';
import { Texture } from '@/game/arc/graphics/texture';
import { TextureRegion } from '@/game/arc/graphics/region';
import { Draw, Fill } from '@/game/arc/graphics/batch';
import type { SpriteBatch } from '@/game/arc/graphics/batch';
import { KeyCode } from '@/game/arc/input/input';
import { Time } from '@/game/arc/util/time';
import { getSound } from '@/game/arc/audio/audio';
import { state, State } from '@/game/mindustry/core/state';
import { Events, ResizeEvent } from '@/game/mindustry/core/events';
import { Vars, Version } from '@/game/mindustry/core/vars';
import { Styles, Pal } from './styles';
import { Icon, registerContentIcons } from './icons';
import { hudfrag, chatfrag } from './hud';
import { menufrag } from './mainmenu';
import {
  settingsDialog, languageDialog, customGameDialog, loadDialog,
  pausedDialog, gameOverDialog, joinDialog,
} from './dialogs';

// ---------------------------------------------------------------------------
// Fonts (mindustry.ui.Fonts)
// ---------------------------------------------------------------------------

const FONT_ASSETS: Record<string, { path: string; family: string }> = {
  default: { path: '/assets/fonts/font.woff', family: 'mindustry-font' },
  outline: { path: '/assets/fonts/font.woff', family: 'mindustry-font' },
  icon: { path: '/assets/fonts/icon.ttf', family: 'mindustry-icon' },
  iconLarge: { path: '/assets/fonts/icon.ttf', family: 'mindustry-icon' },
  tech: { path: '/assets/fonts/tech.ttf', family: 'mindustry-tech' },
  monospace: { path: '/assets/fonts/monospace.woff', family: 'mindustry-mono' },
};

const loadedFaces = new Map<string, FontFace>();

async function loadFace(key: string): Promise<FontFace> {
  const cached = loadedFaces.get(key);
  if (cached != null) return cached;
  const spec = FONT_ASSETS[key];
  if (typeof document === 'undefined' || spec == null) {
    throw new Error(`UI.loadFonts: cannot load "${key}" outside a browser`);
  }
  const data = await (await fetch(spec.path)).arrayBuffer();
  const face = new FontFace(spec.family, data);
  await face.load();
  registerFontFace(spec.family, face);
  loadedFaces.set(key, face);
  return face;
}

/** Fonts singleton subset (mindustry.ui.Fonts fields used by the UI). */
export const Fonts = {
  def: null as Font | null,
  outline: null as Font | null,
  icon: null as Font | null,
  iconLarge: null as Font | null,
  tech: null as Font | null,
  monospace: null as Font | null,
};

/**
 * Fonts.loadFonts + loadDefaultFont: builds every Font with the exact
 * parameters from Fonts.java:
 *   def:        18px, shadow darkGray offsetY 2, incremental
 *   outline:    18px, border darkGray width Scl.scl(2)=2
 *   icon:       30px
 *   iconLarge:  48px, border darkGray width 5
 */
export async function loadFonts(): Promise<void> {
  if (Fonts.def != null) return; // idempotent

  await loadFace('default'); // shared face for def/outline

  const def = new Font(FONT_ASSETS.default.family, 18, {
    shadowOffset: 2,
    shadowColor: '#3f3f3f',
  });
  const outline = new Font(FONT_ASSETS.outline.family, 18, {
    outline: 2,
    outlineColor: '#3f3f3f',
  });

  await loadFace('icon');
  const icon = new Font(FONT_ASSETS.icon.family, 30, {});
  const iconLarge = new Font(FONT_ASSETS.icon.family, 48, { outline: 5, outlineColor: '#3f3f3f' });

  let tech: Font;
  let monospace: Font;
  try {
    await loadFace('tech');
    tech = new Font(FONT_ASSETS.tech.family, 18, {});
  } catch {
    tech = def;
  }
  try {
    await loadFace('monospace');
    monospace = new Font(FONT_ASSETS.monospace.family, 16, { fallbackFaces: [FONT_ASSETS.default.family] });
  } catch {
    monospace = def;
  }

  Fonts.def = def;
  Fonts.outline = outline;
  Fonts.icon = icon;
  Fonts.iconLarge = iconLarge;
  Fonts.tech = tech;
  Fonts.monospace = monospace;

  const fonts = Core.fonts ?? (Core.fonts = new Map<string, Font>());
  fonts.set('default', def);
  fonts.set('outline', outline);
  fonts.set('icon', icon);
  fonts.set('iconLarge', iconLarge);
  fonts.set('tech', tech);
  fonts.set('monospace', monospace);
}

/** Font.initGL for every font (uploads glyph pages to the GPU). */
export function fontsInitGL(gl: GL): void {
  Fonts.def?.initGL(gl);
  Fonts.outline?.initGL(gl);
  Fonts.icon?.initGL(gl);
  Fonts.iconLarge?.initGL(gl);
  Fonts.tech?.initGL(gl);
  Fonts.monospace?.initGL(gl);
}

// ---------------------------------------------------------------------------
// Button factory — arc Table.button overloads not covered by the prototype
// ---------------------------------------------------------------------------

/**
 * arc `Table.button(text, icon, style, [iconSize], listener)`:
 * a TextButton with a leading Image cell (cells reversed so the icon lands
 * left of the text), like the generated factory in arc's Table.
 */
export function buttonOf(
  text: string,
  icon: Drawable | null,
  style: TextButtonStyle,
  iconSizeOrListener: number | (() => void),
  listener?: () => void,
): TextButton {
  const iconSize = typeof iconSizeOrListener === 'number' ? iconSizeOrListener
    : (icon?.imageSize?.() ?? 40);
  const run = typeof iconSizeOrListener === 'number' ? listener : iconSizeOrListener;
  const button = new TextButton(text, style);
  if (icon != null) {
    button.add(new Image(icon)).size(iconSize).padRight(6).padLeft(-iconSize / 2);
    button.getCells().reverse();
  }
  if (run != null) button.clicked(run);
  return button;
}

/**
 * Adds a full button to a table: `table.add(buttonOf(...))` + optional layout.
 * Mirrors the `t.button(...)` chains used across Mindustry dialogs.
 */
export function addTextIconButton(
  table: Table,
  text: string,
  icon: Drawable | null,
  style: TextButtonStyle,
  iconSize: number,
  listener: () => void,
): Cell<TextButton> {
  return table.add(buttonOf(text, icon, style, iconSize, listener));
}

/**
 * Applies a LabelStyle to a cell's element (arc Cell.style(LabelStyle)).
 * Accepts any cell-like object whose get() returns a Label.
 */
export function labelStyle(cell: { get(): Element | null }, style: LabelStyle): void {
  const el = cell.get();
  if (el instanceof Label) el.setStyle(style);
}

// ---------------------------------------------------------------------------
// UI singleton (mindustry.core.UI)
// ---------------------------------------------------------------------------

/** arc Strings.fixed(value, 1) — one decimal place, trailing zeros kept. */
function fixed1(value: number): string {
  const negative = value < 0;
  const d = Math.abs(value);
  const dec = String(Math.trunc(d * 10 + 0.0001));
  const decimalPosition = dec.length - 1;
  const result = decimalPosition > 0
    ? `${dec.substring(0, decimalPosition)}.${dec.substring(decimalPosition)}`
    : `0.${dec}`;
  return negative ? `-${result}` : result;
}

class UIImpl {
  menuGroup: WidgetGroup | null = null;
  hudGroup: WidgetGroup | null = null;

  hudfrag: typeof hudfrag | null = null;
  chatfrag: typeof chatfrag | null = null;
  menufrag: typeof menufrag | null = null;

  settings!: BaseDialog;
  language!: BaseDialog;
  custom!: BaseDialog;
  /** LoadDialog (Java `ui.load`; renamed — TS cannot have a `load` field + `load()` method). */
  loadGame!: BaseDialog;
  paused!: BaseDialog;
  restart!: BaseDialog;
  join!: BaseDialog;

  billions = '';
  millions = '';
  thousands = '';

  /** UI.loadColors + loadSync: fonts -> styles -> icons + click sound. */
  async load(): Promise<void> {
    // widget factories on Table.prototype (idempotent; widgets.ts also runs
    // this at module load — repeated here so the contract is explicit)
    installWidgetFactories();

    await loadFonts();
    Styles.load();
    Icon.load(Fonts.icon!, Fonts.def!);
    registerContentIcons(Fonts.def!, Fonts.outline!);

    // ClickListener.clicked = () -> Sounds.uiButton.play()
    Button.clickSound = () => {
      getSound('uiButton').play(0.9);
    };
  }

  /** UI.init() — build the scene groups, fragments and dialogs. */
  init(scene: Scene): void {
    this.billions = Core.bundle?.get('unit.billions') ?? 'B';
    this.millions = Core.bundle?.get('unit.millions') ?? 'M';
    this.thousands = Core.bundle?.get('unit.thousands') ?? 'K';

    this.menuGroup = new WidgetGroup();
    this.hudGroup = new WidgetGroup();
    this.menuGroup.setFillParent(true);
    this.menuGroup.touchable = 'childrenOnly';
    this.menuGroup.setVisible(() => state.isMenu);
    this.hudGroup.setFillParent(true);
    this.hudGroup.touchable = 'childrenOnly';
    this.hudGroup.setVisible(() => state.isGame);

    scene.add(this.menuGroup);
    scene.add(this.hudGroup);

    this.hudfrag = hudfrag;
    this.chatfrag = chatfrag;
    this.menufrag = menufrag;

    hudfrag.build(this.hudGroup);
    menufrag.build(this.menuGroup);
    chatfrag.build(this.hudGroup);

    this.settings = settingsDialog();
    this.language = languageDialog();
    this.custom = customGameDialog();
    this.loadGame = loadDialog();
    this.paused = pausedDialog();
    this.restart = gameOverDialog();
    this.join = joinDialog();
  }

  /** UI.update(): act + draw the scene (called from the game loop). */
  update(scene: Scene): void {
    scene.act(Time.delta / 60);
    scene.draw();
  }

  resize(scene: Scene, width: number, height: number): void {
    scene.resize(width, height);
    Events.fire(new ResizeEvent());
  }

  // -- state-based group switching -----------------------------------------

  showMenu(): void {
    state.set(State.menu);
  }

  showHUD(): void {
    hudfrag.shown = true;
  }

  hideHUD(): void {
    hudfrag.shown = false;
  }

  /** Hides every dialog (used on world load / quit). */
  hideAll(scene: Scene): void {
    for (const child of [...scene.getElements().getChildren()]) {
      if (child instanceof Dialog) child.hide();
    }
  }

  // -- Mindustry helper dialogs (UI.java) ------------------------------------

  /** Bundle get shortcut. */
  get(key: string, ...args: (string | number)[]): string {
    return Core.bundle?.get(key, args) ?? key;
  }

  /** UI.showInfo — modal info dialog with an OK button. */
  showInfo(info: string): void {
    const dialog = new Dialog('');
    const cell = dialog.cont.margin(15).add(info).width(400).wrap();
    (cell.get() as Label).setAlignment(Align.center, Align.center);
    dialog.buttons.button(this.get('ok'), () => dialog.hide()).size(110, 50).pad(4);
    dialog.keyDown(KeyCode.enter, () => dialog.hide());
    dialog.closeOnBack();
    dialog.show();
  }

  /** UI.showConfirm — modal confirmation. */
  showConfirm(title: string, text: string, onConfirmed: () => void): void {
    const dialog = new Dialog(title);
    const cell = dialog.cont.margin(15).add(text).width(420).wrap();
    (cell.get() as Label).setAlignment(Align.center, Align.center);
    dialog.buttons.defaults().size(130, 54).pad(4);
    dialog.buttons.button(this.get('cancel'), () => dialog.hide());
    dialog.buttons.button(this.get('ok'), () => {
      dialog.hide();
      onConfirmed();
    });
    dialog.closeOnBack();
    dialog.show();
  }

  /** UI.showText. */
  showText(title: string, text: string): void {
    const dialog = new Dialog(title);
    const cell = dialog.cont.margin(15).add(text).width(400).wrap();
    (cell.get() as Label).setAlignment(Align.center, Align.center);
    dialog.buttons.button(this.get('ok'), () => dialog.hide()).size(110, 50).pad(4);
    dialog.closeOnBack();
    dialog.show();
  }

  /** UI.showInfoFade — fading label at the top of the screen. */
  showInfoFade(info: string, duration = 7): void {
    const table = new Table();
    table.touchable = 'disabled';
    table.setFillParent(true);
    let life = duration;
    table.update(() => {
      life -= Time.delta / 60;
      table.color.a = Math.max(0, Math.min(1, life / (duration * 0.15)));
      if (life <= 0) table.remove();
    });
    const cell = table.top().add(info);
    labelStyle(cell, Styles.outlineLabel);
    cell.padTop(10);
    Core.scene?.add(table);
  }

  /** UI.showInfoToast — outlined toast label that fades out. */
  showInfoToast(info: string, duration = 5): void {
    getSound('uiNotify').play(0.6);
    const table = new Table();
    table.touchable = 'disabled';
    table.setFillParent(true);
    table.setVisible(() => !state.isMenu);
    let life = duration;
    table.update(() => {
      life -= Time.delta / 60;
      if (life <= 0) table.remove();
      else if (life < duration * 0.2) table.color.a = life / (duration * 0.2);
    });
    table.top().table(Styles.black3, (t) => {
      t.margin(4);
      labelStyle(t.add(info), Styles.outlineLabel);
    }).padTop(10);
    Core.scene?.add(table);
  }

  /** UI.announce — big centered announcement label fading in/out. */
  announce(text: string, duration = 5): void {
    const label = new Label(text, Styles.outlineLabel);
    label.setFontScale(1.6);
    label.setAlignment(Align.center);
    const table = new Table();
    table.touchable = 'disabled';
    table.setFillParent(true);
    table.setVisible(() => !state.isMenu);
    let life = 0;
    table.update(() => {
      life += Time.delta / 60;
      const inT = Math.min(1, life / 0.3);
      const outT = Math.min(1, Math.max(0, (duration - life) / 1.2));
      table.color.a = inT * outT;
      if (life > duration) table.remove();
    });
    table.center().add(label);
    Core.scene?.add(table);
  }

  /** UI.formatAmount — 1:1 port (Strings.fixed(x, 1) keeps one decimal; the thousands tier is an int division). */
  formatAmount(number: number): string {
    // prevent bars displaying erroneous representations of casted infinities
    if (!Number.isFinite(number)) return number > 0 ? '∞' : '-∞';
    const mag = Math.abs(number);
    const sign = number < 0 ? '-' : '';
    if (mag >= 1_000_000_000) return `${sign}${fixed1(mag / 1_000_000_000)}[gray]${this.billions}[]`;
    if (mag >= 1_000_000) return `${sign}${fixed1(mag / 1_000_000)}[gray]${this.millions}[]`;
    if (mag >= 10_000) return `${Math.trunc(number / 1000)}[gray]${this.thousands}[]`;
    return `${Math.trunc(number)}`;
  }

  /** UI.formatTime — ticks to mm:ss / h:mm:ss. */
  formatTime(ticks: number): string {
    const seconds = Math.floor(ticks / 60);
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
    const ss = String(s).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  /** UI.getIcon — icon lookup by name with error fallback. */
  getIcon(name: string): Drawable {
    const icon = Icon.icons.get(name);
    if (icon != null) return icon;
    const region = Core.atlas?.opt('error');
    return region != null ? new TextureRegionDrawable(region) : Styles.none;
  }

  /** IntFormat — bundle key + {0} int. */
  intFormat(key: string): (value: number) => string {
    return (value: number) => Core.bundle?.get(key, [value]) ?? `${key}.${value}`;
  }
}

/** The global UI singleton (Vars.ui). */
export const UI = new UIImpl();

export { Vars, Version, state, State, Events, Pal, Styles, Icon, Draw, Fill, Color, TextButton, BaseDialog, Dialog, Table };
export type { SpriteBatch };

// ---------------------------------------------------------------------------
// Menu background (simplified MenuRenderer)
// ---------------------------------------------------------------------------

/**
 * Menu background: dark space gradient + twinkling starfield + rotating
 * planet (serpulo.png) with an atmosphere rim. Stands in for W4-R's
 * MenuRenderer; swapped out via `setMenuBackground`.
 */
export class MenuBackground {
  private stars: { x: number; y: number; r: number; p: number }[] = [];
  private planetTexture: Texture | null = null;
  private planetRegion: TextureRegion | null = null;
  private planetImage: HTMLImageElement | null = null;
  private rotation = 0;
  private static instance: MenuBackground | null = null;

  static get shared(): MenuBackground {
    if (MenuBackground.instance == null) MenuBackground.instance = new MenuBackground();
    return MenuBackground.instance;
  }

  constructor() {
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 220; i++) {
      this.stars.push({ x: rand(), y: rand(), r: 0.5 + rand() * 1.5, p: rand() });
    }
    // fetch the planet texture (DOM img — NOT the scene Image widget)
    if (typeof document !== 'undefined') {
      void (async () => {
        try {
          const img = document.createElement('img');
          img.src = '/assets/sprites/planets/serpulo.png';
          await img.decode();
          this.planetImage = img;
        } catch { /* planet texture unavailable — procedural fallback */ }
      })();
    }
  }

  render(): void {
    const width = Core.graphics?.width ?? 0;
    const height = Core.graphics?.height ?? 0;
    const time = Time.globalTime / 60;
    this.rotation += 0.0006;

    // deep space gradient
    Draw.color(0.02, 0.02, 0.05, 1);
    Fill.crect(0, 0, width, height);
    Draw.color(0.05, 0.03, 0.09, 1);
    Fill.crect(0, height / 2, width, height / 2);

    // twinkling stars
    for (const s of this.stars) {
      const a = 0.35 + 0.6 * Math.abs(Math.sin(time * (0.4 + s.p) + s.p * 10));
      Draw.color(1, 1, 1, a * (0.3 + s.p * 0.7));
      Fill.crect(s.x * width, s.y * height, s.r, s.r);
    }

    const cx = width * 0.78;
    const cy = height * 0.62;
    const diameter = Math.min(width, height) * 0.85;

    // upload the planet texture lazily once GL is available
    if (this.planetTexture == null && this.planetImage != null) {
      const gl = Draw.batch?.gl;
      if (gl != null) {
        this.planetTexture = Texture.fromImage(gl.raw, this.planetImage);
        const region = new TextureRegion();
        region.texture = this.planetTexture;
        region.u = 0; region.v = 0; region.u2 = 1; region.v2 = 1;
        region.width = this.planetTexture.width;
        region.height = this.planetTexture.height;
        this.planetRegion = region;
      }
    }

    if (this.planetRegion != null) {
      Draw.color(1, 1, 1, 1);
      Draw.rect(this.planetRegion, cx, cy, diameter, diameter, this.rotation * 30);
    } else {
      Draw.color(0.35, 0.33, 0.42, 1);
      Fill.poly(cx, cy, 40, diameter / 2);
      Draw.color(0.45, 0.42, 0.5, 1);
      Fill.poly(cx, cy, 40, diameter / 2 * 0.92);
    }
    // atmosphere rim
    Draw.color(0.55, 0.45, 0.8, 0.25);
    Fill.poly(cx, cy, 40, diameter / 2 * 1.06);
    Draw.color(0.6, 0.5, 0.85, 0.12);
    Fill.poly(cx, cy, 40, diameter / 2 * 1.14);
    Draw.color(1, 1, 1, 1);
  }
}

let menuBackgroundRenderer: { render(): void } = MenuBackground.shared;

/** Replaces the menu background renderer (used by W4-R when it lands). */
export function setMenuBackground(renderer: { render(): void }): void {
  menuBackgroundRenderer = renderer;
}

/** The active menu background renderer. */
export function menuBackground(): { render(): void } {
  return menuBackgroundRenderer;
}
