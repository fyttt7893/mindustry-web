/**
 * Styles — port of mindustry.ui.Styles (v159.7).
 *
 * Every drawable here maps to a REAL atlas region (names verified against
 * sprites.aatls): button / button-down / button-over / button-disabled /
 * button-select / sideline / flat-down-base / pane / underline / underline-white
 * / underline-disabled / underline-red / clear / scroll* / slider-back /
 * slider-knob(-over/-down) / check-* / window-empty / whiteui / selection /
 * cursor.
 *
 * Region names use the generated Tex camelCase → atlas kebab-case mapping
 * (buttonDown → "button-down"); arc's `atlas.drawable()` wraps split regions
 * in a ScaledNinePatchDrawable (scale = Scl.scl(1), TextureAtlas.java L240)
 * with splits + optional pads read from sprites.aatls: e.g. button
 * [12,12,12,12], button-select [4,4,4,4], window-empty [4,4,2,2] — all with
 * pads=null, so the drawable padding falls back to the split sizes like
 * arc's NinePatchDrawable).
 */
import { Core } from '@/game/core';
import { Color } from '@/game/arc/graphics/color';
import {
  TextureRegionDrawable, ScaledNinePatchDrawable, NinePatch,
} from '@/game/arc/scene/drawable';
import type { Drawable } from '@/game/arc/scene/drawable';
import { AtlasRegion } from '@/game/arc/graphics/region';
import {
  ButtonStyle, TextButtonStyle, ImageButtonStyle, ScrollPaneStyle,
  SliderStyle, LabelStyle, TextFieldStyle, CheckBoxStyle, ProgressBarStyle,
} from '@/game/arc/scene/widgets';
import { DialogStyle } from '@/game/arc/scene/dialog';
import { registerMindustryColors, type Font } from '@/game/arc/graphics/font';

/** Mindustry Pal (subset used by Styles). */
export const Pal = {
  accent: new Color().setHex('#ffd37f'),
  /** Java Pal.stat = Color.valueOf("ffd37f"). */
  stat: new Color().setHex('#ffd37f'),
  darkestGray: new Color().setHex('#1a1a1a'),
  darkestestGray: new Color().setHex('#0d0d0d'),
  health: new Color().setHex('#ff341c'),
  gray: new Color().setHex('#454545'),
  darkerGray: new Color().setHex('#333333'),
  darkishGray: new Color().setHex('#4d4d4d'),
};

/**
 * arc Core.atlas.drawable(name) — arc TextureAtlas.drawable L225-244: a split
 * region becomes `new ScaledNinePatchDrawable(patch, drawableScale)` (L240,
 * drawableScale default 1 → scale = Scl.scl(1)) with pads applied via
 * patch.setPadding (L238-239), everything else a TextureRegionDrawable. The
 * Scaled wrapper is what makes vanilla button borders/insets Scl-scaled on
 * mobile (W18-B1: the plain NinePatchDrawable used before was the root cause
 * of the item-4 mid-word wraps — border 12 CSS at dpr 3 vs Java's 8).
 */
export function atlasDrawable(name: string): Drawable | null {
  const atlas = Core.atlas;
  if (atlas == null) return null;
  const region = atlas.opt(name);
  if (region == null) return null;
  if (region.splits != null) {
    const s = region.splits;
    const patch = new NinePatch(region, s[0], s[1], s[2], s[3]);
    if (region.pads != null) patch.setPadding(region.pads[0], region.pads[1], region.pads[2], region.pads[3]);
    return new ScaledNinePatchDrawable(patch, 1);
  }
  return new TextureRegionDrawable(region);
}

/** arc Core.atlas.drawable(name) with kebab-case Tex name (Tex.button → "button"). */
function tex(name: string): Drawable {
  const d = atlasDrawable(name);
  if (d == null) throw new Error(`Styles: missing atlas region "${name}"`);
  return d;
}

/** Flat-down nine patch with zeroed padding/min-size (Styles.createFlatDown L479-491). */
class FlatDownDrawable extends ScaledNinePatchDrawable {
  getLeftWidth(): number { return 0; }
  getRightWidth(): number { return 0; }
  getTopHeight(): number { return 0; }
  getBottomHeight(): number { return 0; }
}

/**
 * The Styles singleton — field names match mindustry.ui.Styles exactly
 * (black, black9, defaultb, defaultt, flatt, ...). `load()` must be called
 * after the atlas + fonts exist.
 */
export const Styles = {
  // plain drawables
  black: null as unknown as Drawable,
  black9: null as unknown as Drawable,
  black8: null as unknown as Drawable,
  black6: null as unknown as Drawable,
  black5: null as unknown as Drawable,
  black3: null as unknown as Drawable,
  none: null as unknown as Drawable,
  grayPanel: null as unknown as Drawable,
  grayPanelDark: null as unknown as Drawable,
  flatDown: null as unknown as Drawable,
  flatOver: null as unknown as Drawable,
  accentDrawable: null as unknown as Drawable,

  // Tex.* equivalents used across the UI
  button: null as unknown as Drawable,
  buttonDown: null as unknown as Drawable,
  buttonOver: null as unknown as Drawable,
  buttonDisabled: null as unknown as Drawable,
  buttonSelect: null as unknown as Drawable,
  buttonEdge2: null as unknown as Drawable,
  buttonEdge4: null as unknown as Drawable,
  buttonRight: null as unknown as Drawable,
  buttonRightDown: null as unknown as Drawable,
  buttonRightOver: null as unknown as Drawable,
  buttonRightDisabled: null as unknown as Drawable,
  pane: null as unknown as Drawable,
  pane2: null as unknown as Drawable,
  /** W19-B3 R4 — Java Tex.paneRight (atlas "pane-right"): the edge texture
   * painted over the safe-area strips (HudFragment.java L320/L365). */
  paneRight: null as unknown as Drawable,
  wavepane: null as unknown as Drawable,
  whiteui: null as unknown as Drawable,
  underline: null as unknown as Drawable,
  underlineWhite: null as unknown as Drawable,
  underlineDisabled: null as unknown as Drawable,
  underlineRed: null as unknown as Drawable,
  selection: null as unknown as Drawable,
  cursor: null as unknown as Drawable,
  checkOn: null as unknown as Drawable,
  checkOff: null as unknown as Drawable,
  checkOnOver: null as unknown as Drawable,
  checkOver: null as unknown as Drawable,
  checkOnDisabled: null as unknown as Drawable,
  checkDisabled: null as unknown as Drawable,

  // button styles
  defaultb: null as unknown as ButtonStyle,
  underlineb: null as unknown as ButtonStyle,

  defaultt: null as unknown as TextButtonStyle,
  flatt: null as unknown as TextButtonStyle,
  grayt: null as unknown as TextButtonStyle,
  flatTogglet: null as unknown as TextButtonStyle,
  flatBordert: null as unknown as TextButtonStyle,
  nonet: null as unknown as TextButtonStyle,
  logicTogglet: null as unknown as TextButtonStyle,
  flatToggleMenut: null as unknown as TextButtonStyle,
  togglet: null as unknown as TextButtonStyle,
  cleart: null as unknown as TextButtonStyle,
  clearTogglet: null as unknown as TextButtonStyle,
  fullTogglet: null as unknown as TextButtonStyle,
  squareTogglet: null as unknown as TextButtonStyle,
  logict: null as unknown as TextButtonStyle,

  // image button styles
  defaulti: null as unknown as ImageButtonStyle,
  nodei: null as unknown as ImageButtonStyle,
  emptyi: null as unknown as ImageButtonStyle,
  emptyTogglei: null as unknown as ImageButtonStyle,
  selecti: null as unknown as ImageButtonStyle,
  logici: null as unknown as ImageButtonStyle,
  geni: null as unknown as ImageButtonStyle,
  grayi: null as unknown as ImageButtonStyle,
  graySquarei: null as unknown as ImageButtonStyle,
  flati: null as unknown as ImageButtonStyle,
  squarei: null as unknown as ImageButtonStyle,
  squareTogglei: null as unknown as ImageButtonStyle,
  grayTogglei: null as unknown as ImageButtonStyle,
  clearNonei: null as unknown as ImageButtonStyle,
  cleari: null as unknown as ImageButtonStyle,
  clearTogglei: null as unknown as ImageButtonStyle,
  clearNoneTogglei: null as unknown as ImageButtonStyle,

  // panes / sliders / labels / fields / checks / dialogs
  defaultPane: null as unknown as ScrollPaneStyle,
  horizontalPane: null as unknown as ScrollPaneStyle,
  smallPane: null as unknown as ScrollPaneStyle,
  noBarPane: null as unknown as ScrollPaneStyle,
  defaultSlider: null as unknown as SliderStyle,
  defaultLabel: null as unknown as LabelStyle,
  outlineLabel: null as unknown as LabelStyle,
  techLabel: null as unknown as LabelStyle,
  monoLabel: null as unknown as LabelStyle,
  defaultField: null as unknown as TextFieldStyle,
  nodeField: null as unknown as TextFieldStyle,
  areaField: null as unknown as TextFieldStyle,
  nodeArea: null as unknown as TextFieldStyle,
  defaultCheck: null as unknown as CheckBoxStyle,
  defaultDialog: null as unknown as DialogStyle,
  fullDialog: null as unknown as DialogStyle,

  loaded: false,

  /** Styles.load() — requires Core.atlas + fonts "def"/"outline" in Core.fonts. */
  load(): void {
    // Tex.loadStyles() equivalent: register the widget defaults into the
    // CURRENT scene whenever one exists. Java order is `Core.scene = new
    // Scene()` FIRST, then `Styles.load(); Tex.loadStyles();` (UI.java
    // loadSync L124-133) — but this port's first Styles.load() call runs
    // during UI.load() while Core.scene is still null, so the registry
    // install must ALSO run on every later call (UI.init() re-invokes
    // load() once the scene exists — W8-R4). Without this the registry
    // stays empty and every implicitly-styled widget (Table.button(text,cb)
    // → Styles.defaultt bordered buttons, `new Dialog(title)` →
    // windowEmpty panel, Labels, TextFields...) falls back to frameless
    // defaults: dialog buttons render as flat text with no borders.
    const sceneRef = Core.scene;
    if (sceneRef != null && this.loaded) {
      this.installSceneStyles(sceneRef);
    }
    if (this.loaded) return;
    const fonts = Core.fonts;
    if (fonts == null) throw new Error('Styles.load: fonts not loaded');
    const def = fonts.get('default')!;
    const outline = fonts.get('outline')!;
    void def;
    const whiteui = new TextureRegionDrawable(Core.atlas!.find('whiteui'));

    this.whiteui = whiteui;
    this.button = tex('button');
    this.buttonDown = tex('button-down');
    this.buttonOver = tex('button-over');
    this.buttonDisabled = tex('button-disabled');
    this.buttonSelect = tex('button-select');
    this.buttonEdge2 = tex('button-edge-2');
    this.buttonEdge4 = tex('button-edge-4');
    this.buttonRight = tex('button-right');
    this.buttonRightDown = tex('button-right-down');
    this.buttonRightOver = tex('button-right-over');
    this.buttonRightDisabled = tex('button-right-disabled');
    this.pane = tex('pane');
    this.pane2 = tex('pane-2');
    this.paneRight = tex('pane-right'); // W19-B3 R4: Java Tex.paneRight
    this.wavepane = tex('wavepane');
    this.underline = tex('underline');
    this.underlineWhite = tex('underline-white');
    this.underlineDisabled = tex('underline-disabled');
    this.underlineRed = tex('underline-red');
    this.selection = tex('selection');
    this.cursor = tex('cursor');
    this.checkOn = tex('check-on');
    this.checkOff = tex('check-off');
    this.checkOnOver = tex('check-on-over');
    this.checkOver = tex('check-over');
    this.checkOnDisabled = tex('check-on-disabled');
    this.checkDisabled = tex('check-disabled');

    this.black = whiteui.tint(0, 0, 0, 1);
    this.black9 = whiteui.tint(0, 0, 0, 0.9);
    this.black8 = whiteui.tint(0, 0, 0, 0.8);
    this.black6 = whiteui.tint(0, 0, 0, 0.6);
    this.black5 = whiteui.tint(0, 0, 0, 0.5);
    this.black3 = whiteui.tint(0, 0, 0, 0.3);
    this.none = whiteui.tint(0, 0, 0, 0);
    this.grayPanel = whiteui.tint(Pal.darkestGray);
    this.grayPanelDark = whiteui.tint(Pal.darkestestGray);
    this.flatOver = whiteui.tint(new Color().setHex('#454545'));
    this.accentDrawable = whiteui.tint(Pal.accent);

    { // flatDown (Styles.createFlatDown)
      const region = Core.atlas!.find('flat-down-base') as AtlasRegion;
      // Java Styles.createFlatDown L480-483: region.splits when present, else
      // 12,12,12,12 — raw texture-px values passed straight into NinePatch,
      // wrapped in ScaledNinePatchDrawable (scale = Scl.scl(1), see
      // ScaledNinePatchDrawable) so the border scales with Scl like every
      // other atlas ninepatch (W18-B1: replaced the ÷dpr fallback — splits are
      // texture px, the CSS-space conversion lives in the Scaled wrapper).
      const splits = region.splits ?? [12, 12, 12, 12];
      const d = new FlatDownDrawable(new NinePatch(region, splits[0], splits[1], splits[2], splits[3]));
      d.setMinWidth(0);
      d.setMinHeight(0);
      d.setTopHeight(0);
      d.setRightWidth(0);
      d.setBottomHeight(0);
      d.setLeftWidth(0);
      this.flatDown = d;
    }

    this.defaultb = Object.assign(new ButtonStyle(), {
      down: this.buttonDown, up: this.button, over: this.buttonOver, disabled: this.buttonDisabled,
    });

    this.underlineb = Object.assign(new ButtonStyle(), {
      down: this.flatOver, up: tex('sideline'), over: tex('sideline-over'), checked: this.flatOver,
    });

    this.defaultt = Object.assign(new TextButtonStyle(), {
      over: this.buttonOver, disabled: this.buttonDisabled, font: def, fontColor: Color.white.cpy(),
      disabledFontColor: Color.gray.cpy(), down: this.buttonDown, up: this.button,
    });

    this.nonet = Object.assign(new TextButtonStyle(), {
      font: outline, fontColor: Color.lightGray.cpy(), overFontColor: Pal.accent.cpy(),
      disabledFontColor: Color.gray.cpy(), up: this.none,
    });

    this.flatt = Object.assign(new TextButtonStyle(), {
      over: this.flatOver, font: def, fontColor: Color.white.cpy(),
      disabledFontColor: Color.gray.cpy(), down: this.flatOver, up: this.black,
    });

    this.grayt = Object.assign(new TextButtonStyle(), {
      over: this.flatOver, font: def, fontColor: Color.white.cpy(),
      disabledFontColor: Color.gray.cpy(), disabled: this.grayPanelDark,
      down: this.flatOver, up: this.grayPanel,
    });

    this.logict = Object.assign(new TextButtonStyle(), {
      over: this.flatOver, font: def, fontColor: Color.white.cpy(),
      disabledFontColor: Color.gray.cpy(), down: this.flatOver, up: this.underlineWhite,
    });

    this.flatBordert = Object.assign(new TextButtonStyle(), {
      // Java: over = flatDownBase — Tex.flatDownBase is the RAW
      // atlas drawable of "flat-down-base" (ninepatch padding from its
      // splits [12,12,12,12]); flatDown (createFlatDown) is the PADDED-TO-
      // ZERO variant used for down/checked. They are different drawables.
      down: this.flatOver, up: tex('pane'), over: tex('flat-down-base'),
      font: def, fontColor: Color.white.cpy(), disabledFontColor: Color.gray.cpy(),
    });

    this.cleart = Object.assign(new TextButtonStyle(), {
      down: this.flatDown, up: this.none, over: this.flatOver,
      font: def, fontColor: Color.white.cpy(), disabledFontColor: Color.gray.cpy(),
    });

    this.flatTogglet = Object.assign(new TextButtonStyle(), {
      font: def, fontColor: Color.white.cpy(), checked: this.flatDown, down: this.flatDown,
      up: this.black, over: this.flatOver, disabled: this.black, disabledFontColor: Color.gray.cpy(),
    });

    this.logicTogglet = Object.assign(new TextButtonStyle(), {
      font: outline, fontColor: Color.white.cpy(), checked: this.accentDrawable, down: this.accentDrawable,
      up: this.black, over: this.flatOver, disabled: this.black, disabledFontColor: Color.gray.cpy(),
    });

    // flatToggleMenut (Java Styles.java L210-219) — the MAIN-MENU button style
    // (MenuFragment.buttons uses it for every desktop + submenu button).
    // Visual contract, verified against the real atlas pixels:
    //   up      = "clear" region — 4x4, FULLY TRANSPARENT (resting buttons are
    //             plain icon+text on the black6 column strip, by design);
    //   over    = flatOver — whiteui tinted #454545, opaque gray hover box;
    //   down / checked = flatDown — flat-down-base ninepatch (36x27,
    //             splits [12,12,12,12]): black fill + 4px Pal.accent #ffd37f
    //             border, padding + minSize zeroed (createFlatDown);
    //   disabled = black; font = def, white label, gray disabled label.
    // Java sets NO overFontColor/downFontColor for this style — keep null.
    this.flatToggleMenut = Object.assign(new TextButtonStyle(), {
      font: def, fontColor: Color.white.cpy(), checked: this.flatDown, down: this.flatDown,
      up: tex('clear'), over: this.flatOver, disabled: this.black, disabledFontColor: Color.gray.cpy(),
    });

    this.togglet = Object.assign(new TextButtonStyle(), {
      font: def, fontColor: Color.white.cpy(), checked: this.buttonDown, down: this.buttonDown,
      up: this.button, over: this.buttonOver, disabled: this.buttonDisabled, disabledFontColor: Color.gray.cpy(),
    });

    this.clearTogglet = Object.assign(new TextButtonStyle(), {
      font: def, fontColor: Color.white.cpy(), down: this.flatDown, checked: this.flatDown,
      up: this.black6, over: this.flatOver, disabled: this.black, disabledFontColor: Color.gray.cpy(),
    });

    this.fullTogglet = Object.assign(new TextButtonStyle(), {
      font: def, fontColor: Color.white.cpy(), checked: this.flatOver, down: this.flatOver,
      up: this.black, over: this.flatOver, disabled: this.black, disabledFontColor: Color.gray.cpy(),
    });

    this.squareTogglet = Object.assign(new TextButtonStyle(), {
      font: def, fontColor: Color.white.cpy(), checked: this.flatOver, down: this.flatOver,
      up: tex('pane'), over: this.flatOver, disabled: this.black, disabledFontColor: Color.gray.cpy(),
    });

    this.defaulti = Object.assign(new ImageButtonStyle(), {
      down: this.buttonDown, up: this.button, over: this.buttonOver,
      imageDisabledColor: Color.gray.cpy(), imageUpColor: Color.white.cpy(), disabled: this.buttonDisabled,
    });

    this.nodei = Object.assign(new ImageButtonStyle(), { up: this.buttonOver, over: this.buttonDown });

    this.emptyi = Object.assign(new ImageButtonStyle(), {
      imageDownColor: Pal.accent.cpy(), imageOverColor: Color.lightGray.cpy(), imageUpColor: Color.white.cpy(),
    });

    this.emptyTogglei = Object.assign(new ImageButtonStyle(), {
      imageCheckedColor: Color.white.cpy(), imageDownColor: Color.white.cpy(),
      imageUpColor: Color.gray.cpy(), imageDisabledColor: Color.darkGray.cpy(),
    });

    this.selecti = Object.assign(new ImageButtonStyle(), { checked: this.buttonSelect, up: this.none });
    this.logici = Object.assign(new ImageButtonStyle(), { imageUpColor: Color.black.cpy() });
    this.geni = Object.assign(new ImageButtonStyle(), {
      imageDownColor: Pal.accent.cpy(), imageUpColor: Color.black.cpy(),
    });
    this.grayi = Object.assign(new ImageButtonStyle(), {
      imageUpColor: Color.lightGray.cpy(), imageDownColor: Color.white.cpy(),
    });
    this.graySquarei = Object.assign(new ImageButtonStyle(), {
      imageUpColor: Color.white.cpy(), imageDownColor: Color.lightGray.cpy(),
      over: this.flatOver, down: this.flatOver, up: this.grayPanel,
    });
    this.flati = Object.assign(new ImageButtonStyle(), {
      down: this.flatOver, up: this.black, over: this.flatOver,
    });
    this.squarei = Object.assign(new ImageButtonStyle(), {
      down: whiteui, up: tex('pane'), over: this.flatDown,
    });
    this.clearNonei = Object.assign(new ImageButtonStyle(), {
      down: this.flatDown, up: this.none, over: this.flatOver, disabled: this.none,
      imageDisabledColor: Color.gray.cpy(), imageUpColor: Color.white.cpy(),
    });
    this.squareTogglei = Object.assign(new ImageButtonStyle(), {
      down: this.flatDown, checked: this.flatDown, up: this.black, over: this.flatOver,
    });
    this.grayTogglei = Object.assign(new ImageButtonStyle(), {
      over: this.flatOver, disabled: this.grayPanelDark, down: this.flatOver,
      up: this.grayPanel, checked: this.flatDown,
    });
    this.cleari = Object.assign(new ImageButtonStyle(), {
      down: this.flatDown, up: this.black6, over: this.flatOver, disabled: this.black6,
      imageDisabledColor: Color.lightGray.cpy(), imageUpColor: Color.white.cpy(),
    });
    this.clearTogglei = Object.assign(new ImageButtonStyle(), {
      down: this.flatDown, checked: this.flatDown, up: this.black6, over: this.flatOver,
    });
    this.clearNoneTogglei = Object.assign(new ImageButtonStyle(), {
      down: this.flatDown, checked: this.flatDown, up: this.none, over: this.flatOver,
    });

    this.defaultPane = Object.assign(new ScrollPaneStyle(), {
      vScroll: tex('scroll'), vScrollKnob: tex('scroll-knob-vertical-black'),
    });
    this.horizontalPane = Object.assign(new ScrollPaneStyle(), {
      vScroll: tex('scroll'), vScrollKnob: tex('scroll-knob-vertical-black'),
      hScroll: tex('scroll-horizontal'), hScrollKnob: tex('scroll-knob-horizontal-black'),
    });
    this.smallPane = Object.assign(new ScrollPaneStyle(), {
      vScroll: tex('clear'), vScrollKnob: tex('scroll-knob-vertical-thin'),
    });
    this.noBarPane = new ScrollPaneStyle();

    this.defaultSlider = Object.assign(new SliderStyle(), {
      background: tex('slider-back'), knob: tex('slider-knob'),
      knobOver: tex('slider-knob-over'), knobDown: tex('slider-knob-down'),
    });

    this.defaultLabel = new LabelStyle(def, Color.white.cpy());
    this.outlineLabel = new LabelStyle(outline, Color.white.cpy());
    this.techLabel = new LabelStyle(fonts.get('tech') ?? def, Color.white.cpy());
    this.monoLabel = new LabelStyle(fonts.get('monospace') ?? def, Color.white.cpy());

    this.defaultField = Object.assign(new TextFieldStyle(), {
      font: def, fontColor: Color.white.cpy(), disabledFontColor: Color.gray.cpy(),
      disabledBackground: this.underlineDisabled, selection: this.selection,
      background: this.underline, invalidBackground: this.underlineRed, cursor: this.cursor,
      messageFont: def, messageFontColor: Color.gray.cpy(),
    });
    this.nodeField = Object.assign(new TextFieldStyle(), {
      font: def, fontColor: Color.white.cpy(), disabledFontColor: Color.gray.cpy(),
      disabledBackground: this.underlineDisabled, selection: this.selection,
      background: this.underlineWhite, invalidBackground: this.underlineRed, cursor: this.cursor,
      messageFont: def, messageFontColor: Color.gray.cpy(),
    });
    this.areaField = Object.assign(new TextFieldStyle(), {
      font: def, fontColor: Color.white.cpy(), disabledFontColor: Color.gray.cpy(),
      selection: this.selection, background: this.underline, cursor: this.cursor,
      messageFont: def, messageFontColor: Color.gray.cpy(),
    });
    this.nodeArea = Object.assign(new TextFieldStyle(), {
      font: def, fontColor: Color.white.cpy(), disabledFontColor: Color.gray.cpy(),
      selection: this.selection, background: this.underlineWhite, cursor: this.cursor,
      messageFont: def, messageFontColor: Color.gray.cpy(),
    });

    this.defaultCheck = Object.assign(new CheckBoxStyle(), {
      checkboxOn: this.checkOn, checkboxOff: this.checkOff, checkboxOnOver: this.checkOnOver,
      checkboxOver: this.checkOver, checkboxOnDisabled: this.checkOnDisabled,
      checkboxOffDisabled: this.checkDisabled,
      font: def, fontColor: Color.white.cpy(), disabledFontColor: Color.gray.cpy(),
    });

    this.defaultDialog = Object.assign(new DialogStyle(), {
      stageBackground: this.black9, titleFont: def, background: tex('window-empty'),
      titleFontColor: Pal.accent.cpy(),
    });
    this.fullDialog = Object.assign(new DialogStyle(), {
      stageBackground: this.black, titleFont: def, background: tex('window-empty'),
      titleFontColor: Pal.accent.cpy(),
    });

    // install into the scene style registry (Tex.loadStyles + widget defaults)
    const scene = Core.scene;
    if (scene != null) {
      this.installSceneStyles(scene);
    }

    registerMindustryColors();
    this.loaded = true;
  },

  /**
   * Generated Tex.loadStyles() equivalent: every Styles field named
   * `default*` becomes its widget class's scene default (Java:
   * Scene.registerStyles(Styles) — fields starting with "default").
   */
  installSceneStyles(scene: import('@/game/arc/scene/scene').Scene): void {
    scene.addStyle('label', this.defaultLabel);
    scene.addStyle('outlineLabel', this.outlineLabel);
    scene.addStyle('button', this.defaultb);
    scene.addStyle('textButton', this.defaultt);
    scene.addStyle('imageButton', this.defaulti);
    scene.addStyle('checkBox', this.defaultCheck);
    scene.addStyle('slider', this.defaultSlider);
    scene.addStyle('progressBar', this.defaultSlider as unknown as ProgressBarStyle);
    scene.addStyle('textField', this.defaultField);
    scene.addStyle('scrollPane', this.defaultPane);
    scene.addStyle('dialog', this.defaultDialog);
  },
};

/** Convenience: an icon-tinted copy of a drawable. */
export function tinted(d: Drawable, color: Color): Drawable {
  if (d instanceof TextureRegionDrawable) return d.tint(color);
  return d;
}

/** Current default font accessor (Fonts.def). */
export function defFont(): Font {
  const f = Core.fonts?.get('default');
  if (f == null) throw new Error('Styles: default font missing');
  return f;
}

/** Current outline font accessor (Fonts.outline). */
export function outlineFont(): Font {
  const f = Core.fonts?.get('outline');
  if (f == null) throw new Error('Styles: outline font missing');
  return f;
}
