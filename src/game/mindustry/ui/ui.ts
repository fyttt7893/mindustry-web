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
import { Draw, Fill } from '@/game/arc/graphics/batch';
import type { SpriteBatch } from '@/game/arc/graphics/batch';
import { KeyCode } from '@/game/arc/input/input';
import { Time } from '@/game/arc/util/time';
import { Cursor, SystemCursor, newCursor, restoreCursor } from '@/game/arc/graphics/cursor';
import { getSound } from '@/game/arc/audio/audio';
import { state, State } from '@/game/mindustry/core/state';
import { Events, ResizeEvent } from '@/game/mindustry/core/events';
import { Vars, Version } from '@/game/mindustry/core/vars';
import { Styles, Pal } from './styles';
import { formatAmount } from './format'; // W12-R9 C2: canonical UI.formatAmount (shared with dialogs-info/techtree)
import { Icon, registerContentIcons } from './icons';
import { hudfrag, chatfrag, minimapfrag } from './hud';
// W23-DR — Java UI.java L47/L196/L246 listfrag (PlayerListFragment).
import { playerlist } from './dialogs-players';
// W23-A1R: the real ConsoleFragment (Java ConsoleFragment.java L23-278) —
// built topmost among the HUD fragments (UI.java L247).
import { consolefrag } from './console';
import { menufrag } from './mainmenu';
import {
  settingsDialog, languageDialog, customGameDialog, loadDialog,
  pausedDialog, gameOverDialog, joinDialog, hostDialog,
} from './dialogs';
import { databaseDialog } from './dialogs-info';
import { campaignDialog } from './dialogs-campaign';
import { researchDialog } from './dialogs-techtree';
import { schematicsDialog } from './dialogs-schematics';
import { aboutDialog } from './dialogs-about';
// W21-A9b: the real mod-loading ModsDialog (IndexedDB store + JSON content
// registration). The W8-I1a stub (ui/dialogs-mods.ts) stays on disk for its
// mod-browser/GitHub-import flows — see agent-ctx/W21-A9.md 移交.
import { modsDialog } from '@/game/mods/loader/mods-dialog';
import { editorDialog, editorMapsDialog } from './dialogs-editor';
import { fullTextDialog } from './dialogs-fulltext';
// W19-B3 R4: safe-inset scene margins (leaf module — see safemargins.ts for
// why this is not in mobileui.ts).
import { updateSceneMargins } from './safemargins';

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

  /** Java Fonts.cursorScale (Fonts.java L60-62). */
  cursorScale(): number {
    return 1;
  },

  /**
   * Java Fonts.loadSystemCursors (Fonts.java L51-58): all three system
   * cursors become custom sprites from cursors/{cursor,hand,ibeam}.png, then
   * restoreCursor() applies the (new) arrow immediately. Called from a static
   * context so the cursor appears right upon startup (ClientLauncher.java
   * L154 — the launcher calls this during boot).
   */
  loadSystemCursors(): void {
    SystemCursor.arrow.set(newCursor('cursor', this.cursorScale(), 'default'));
    SystemCursor.hand.set(newCursor('hand', this.cursorScale(), 'pointer'));
    SystemCursor.ibeam.set(newCursor('ibeam', this.cursorScale(), 'text'));

    restoreCursor();
  },
};

/**
 * Fonts.loadFonts + loadDefaultFont: builds every Font with the exact
 * parameters from Fonts.java:
 *   def:        18px, shadow darkGray offsetY 2, incremental
 *   outline:    18px, border darkGray width Scl.scl(2) (physical px — W17-A3)
 *   icon:       30px
 *   iconLarge:  48px, border darkGray width 5 (unscaled)
 *
 * W17-A3: every parameter below is the RAW Java value; font.ts's ctor applies
 * the Scl scaling in Java's PHYSICAL-pixel space (rasterSize = (int)(size ×
 * Scl.scl × dpr), border = Scl.scl(2) physical, shadowOffsetY unscaled —
 * Fonts.java L248-256/L358-364) and rasterizes the glyph atlas at the device
 * raster size with integer box math, storing layout metrics in CSS px.
 * Desktop (dpr 1, Scl 1) is byte-identical to the previous behavior.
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
  // W15-M2b: unscaled — Java Fonts.java L31 `unscaled = {"iconLarge", "logic"}`
  // (the loader's Scl size scaling L253-256 skips it; its borderWidth 5f is
  // fixed too, L84-90).
  const iconLarge = new Font(FONT_ASSETS.icon.family, 48, { outline: 5, outlineColor: '#3f3f3f', unscaled: true });

  let tech: Font;
  let monospace: Font;
  try {
    await loadFace('tech');
    tech = new Font(FONT_ASSETS.tech.family, 18, {});
    // Java: Fonts.java L277 — Fonts.tech.getData().down *= 1.5f (splash line
    // spacing); only the real tech face gets it, not the def fallback.
    tech.data.down *= 1.5;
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
  // Java UI.loadSync L115-116: markup enabled ONLY for def + outline (arc
  // FontData defaults to false — icon/tech/monospace keep it disabled so '['
  // in their strings stays literal; C2 T5).
  def.data.markupEnabled = true;
  outline.data.markupEnabled = true;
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

class UIImpl {
  menuGroup: WidgetGroup | null = null;
  hudGroup: WidgetGroup | null = null;

  hudfrag: typeof hudfrag | null = null;
  chatfrag: typeof chatfrag | null = null;
  /** Java ui.listfrag (UI.java L47) — the Tab player list. */
  listfrag: typeof playerlist | null = null;
  menufrag: typeof menufrag | null = null;
  /** Java ui.consolefrag (UI.java L45) — the F8 developer console. */
  consolefrag: typeof consolefrag | null = null;

  settings!: BaseDialog;
  language!: BaseDialog;
  custom!: BaseDialog;
  /** DatabaseDialog (Java `ui.database` — the Core Database / ContentInfo view). */
  database!: BaseDialog;
  /** LoadDialog (Java `ui.load`; renamed — TS cannot have a `load` field + `load()` method). */
  loadGame!: BaseDialog;
  paused!: BaseDialog;
  /** Java ui.host (UI.java L61 — the Esc menu "@hostserver" button opens it;
   * W24-5, HostDialog 1:1 with the honest no-NetServer footer). */
  host!: BaseDialog;
  restart!: BaseDialog;
  join!: BaseDialog;
  /** Java ui.campaign (PlanetDialog). Placeholder until dialogs-campaign lands. */
  campaign!: BaseDialog;
  /** Java ui.research (ResearchDialog — dialogs-techtree, W9-T2). */
  research!: BaseDialog;
  /** Java ui.schematics (SchematicsDialog). Placeholder until dialogs-schematics lands. */
  schematics!: BaseDialog;
  /** Java ui.about (AboutDialog). Placeholder until dialogs-about lands. */
  about!: BaseDialog;
  /** Java ui.editor (MapEditorDialog). Placeholder until dialogs-editor lands. */
  editor!: BaseDialog;
  /** Java ui.maps (EditorMapsDialog — UI.java L58) — the main-menu Editor
   * entry opens the maps list, not the editor body (W15-F9 + W15-M2). */
  maps!: BaseDialog;
  /** Java ui.mods (ModsDialog). Placeholder until dialogs-mods lands. */
  mods!: BaseDialog;
  /** Java ui.fullText (FullTextDialog — dialogs-fulltext, W14-A5). */
  fullText!: BaseDialog;

  billions = '';
  millions = '';
  thousands = '';

  /** Java UI.java L86 — the four custom sprite game cursors (loadSync L151-154). */
  drillCursor: Cursor | null = null;
  unloadCursor: Cursor | null = null;
  targetCursor: Cursor | null = null;
  repairCursor: Cursor | null = null;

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

    // Java BaseDialog.addCloseButton uses Icon.left on the Back button —
    // assigned into the arc-layer static hook here (icons are loaded above).
    BaseDialog.backIcon = Icon.left;

    // Java UI.loadSync (UI.java L151-154): the four game cursors.
    this.drillCursor = newCursor('drill', Fonts.cursorScale());
    this.unloadCursor = newCursor('unload', Fonts.cursorScale());
    this.targetCursor = newCursor('target', Fonts.cursorScale());
    this.repairCursor = newCursor('repair', Fonts.cursorScale());
  }

  /** UI.init() — build the scene groups, fragments and dialogs. */
  init(scene: Scene): void {
    // W19-B3 R4 — Java UI.loadSync (UI.java L122-127) runs updateMargins()
    // right after Core.scene is created and made the input processor
    // (launcher.ts does both before UI.init); refresh the safe-inset margins
    // at the same point so every fill-parent layout lands inside the notch.
    updateSceneMargins();
    // W8-R4: Styles.load() first ran during UI.load() when Core.scene was
    // still null — its scene-registry install block was skipped, leaving
    // implicit-style widgets (TextField etc.) frameless. Re-run it now that
    // the scene exists (idempotent: rebuilds style objects and installs them
    // into the registry; fragments/dialogs are created after this point).
    Styles.load();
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
    this.listfrag = playerlist; // Java UI.java L196
    this.menufrag = menufrag;
    this.consolefrag = consolefrag;

    hudfrag.build(this.hudGroup);
    menufrag.build(this.menuGroup);
    chatfrag.build(this.hudGroup);
    minimapfrag.build(this.hudGroup); // Java UI.java L249 (fullscreen map view)
    // W23-DR — Java UI.java L246: listfrag.build(hudGroup) — the Tab player
    // list sits ABOVE the console layer (Java build order hudfrag →
    // chatfrag → minimapfrag → listfrag → consolefrag; consolefrag goes to
    // the scene ROOT, so it is added after — see below); its own visible()
    // gate (PlayerListFragment.java L36-38) keeps it hidden unless
    // net.active() && state.isGame().
    playerlist.build(this.hudGroup);
    // Java UI.java L247 passes hudGroup, but ConsoleFragment.build IGNORES
    // its parent and attaches to the SCENE ROOT (ConsoleFragment.java
    // L87-89 `scene.add(this)`) — the root Group.act visibility poll then
    // evaluates the fragment's visible() supplier (F8 gate, L43-58) once
    // per frame in EVERY app state, which is what makes the console usable
    // at the MAIN MENU too (W24-1). The hudGroup argument is kept 1:1 with
    // Java's (discarded) call shape.
    consolefrag.build(this.hudGroup);

    this.settings = settingsDialog();
    this.language = languageDialog();
    this.custom = customGameDialog();
    this.database = databaseDialog();
    this.loadGame = loadDialog();
    this.paused = pausedDialog();
    // W24-5 — Java UI.java L213: host = new HostDialog() (lazy singleton —
    // Java constructs it eagerly in init; the lazy getter is this port's
    // dialog convention throughout).
    this.host = hostDialog();
    this.restart = gameOverDialog();
    this.join = joinDialog();

    this.campaign = campaignDialog();
    this.research = researchDialog();
    this.schematics = schematicsDialog();
    this.about = aboutDialog();
    // Java ui.editor (MapEditorDialog) — dialogs-editor wave (W7-12).
    this.editor = editorDialog();
    // Java UI.java L222: maps = new EditorMapsDialog() (W15-F9 patch).
    this.maps = editorMapsDialog();
    this.mods = modsDialog();
    // Java ui.fullText — sole in-game caller is PausedDialog's @objective
    // (PausedDialog.java L75; dialogs.ts already works via showFullText(),
    // this registers the ui.fullText handle for 1:1 parity).
    this.fullText = fullTextDialog();
  }

  /** UI.update(): act + draw the scene (called from the game loop). */
  update(scene: Scene): void {
    scene.act(Time.delta / 60);
    scene.draw();
  }

  resize(scene: Scene, width: number, height: number): void {
    // W19-B3 R4 — Java UI.resize (UI.java L275-281): updateMargins() runs
    // BEFORE scene.resize so rotation re-reads env(safe-area-inset-*) first.
    updateSceneMargins();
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

  /** UI.formatAmount — canonical shared port (./format.ts, W12-R9 C2): the
   *  Java tier list incl. the ≥1000 tier (UI.java L804-805) — 2500 → "2.5k",
   *  1000 → "1.0k" (Strings.fixed keeps the trailing .0). */
  formatAmount(number: number): string {
    return formatAmount(number);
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
