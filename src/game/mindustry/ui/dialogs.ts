/**
 * Dialogs — 1:1 ports of the Mindustry dialogs needed for the singleplayer
 * core loop (mindustry.ui.dialogs/*):
 *
 *   SettingsMenuDialog (+ SettingsTable inner class) — settings categories
 *   LanguageDialog      — bundle switching (hot-reloads the bundle)
 *   CustomGameDialog    — MapListDialog grid (search + filter + card grid) +
 *                         MapPlayDialog (gamemode grid / rules / play)
 *   LoadDialog          — save slots (name/date/map/wave meta + Play/Delete/
 *                         autosave/export buttons; whole-card click = play,
 *                         guarded by arc Button.childrenPressed)
 *   SaveDialog          — name field + Save (SaveIO), in-dialog status/error
 *                         label, click a slot to overwrite after confirm
 *   PausedDialog        — pause menu (back/settings/save/load/restart/quit;
 *                         shouldPause ↔ state paused/playing; sandbox rules
 *                         book overlay like Java)
 *   GameOverDialog      — moved to dialogs-gameover.ts (W10-F7): win/lose +
 *                        animated stat rows + Continue (campaign) / Menu
 *   JoinDialog          — adapted for the multiplayer PROXY (see
 *                         GAME_ARCHITECTURE "Multiplayer proxy"): proxy URL,
 *                         target host/port, transport, connect/test.
 *
 * Every BaseDialog shell passes `Styles.defaultDialog` explicitly — the exact
 * object Java resolves via `Core.scene.getStyle(DialogStyle.class)` (see
 * javaDialogStyle()). The Database/ContentInfo dialog lives in dialogs-info.ts.
 */
import { Core } from '@/game/core';
import { Group, Align } from '@/game/arc/scene/element';
import type { Scene } from '@/game/arc/scene/scene';
import { Table, Stack } from '@/game/arc/scene/table';
import type { Cell } from '@/game/arc/scene/table';
import { BaseDialog, Dialog } from '@/game/arc/scene/dialog';
import type { DialogStyle } from '@/game/arc/scene/dialog';
import {
  Label, TextButton, Image, Button, ButtonGroup, Slider, CheckBox, TextField, ScrollPane, ImageButton,
} from '@/game/arc/scene/widgets';
import type { TextButtonStyle } from '@/game/arc/scene/widgets';
import type { Drawable } from '@/game/arc/scene/drawable';
import { TextureRegionDrawable, ColorDrawable } from '@/game/arc/scene/drawable';
import { Color } from '@/game/arc/graphics/color';
import { Vec2, Scl } from '@/game/arc/util/math';
import { Texture } from '@/game/arc/graphics/texture';
import { TextureRegion } from '@/game/arc/graphics/region';
import { Pixmap } from '@/game/arc/graphics/pixmap';
import { Draw, Fill } from '@/game/arc/graphics/batch';
import type { SpriteBatch } from '@/game/arc/graphics/batch';
import { KeyCode, keyCodeNames } from '@/game/arc/input/input';
import { settings as sharedSettings } from '@/game/arc/settings';
import type { Settings } from '@/game/arc/settings';
import { Fi } from '@/game/arc/files/fi';
import { audio } from '@/game/arc/audio/audio';
import {
  state, State, GameRules, Gamemode, GamemodeAll, valid as gamemodeValid, hidden as gamemodeHidden,
} from '@/game/mindustry/core/state';
import { Vars, platform } from '@/game/mindustry/core/vars';
import { ResetEvent } from '@/game/mindustry/core/events';
import { maps } from '@/game/mindustry/maps/maps';
import type { GameMap } from '@/game/mindustry/maps/maps';
import { SaveIO } from '@/game/mindustry/io/saveio';
import type { SaveMeta } from '@/game/mindustry/io/saveio';
import { Team } from '@/game/mindustry/core/teams';
import { startGame, loadSave, quitToMenu, bindWorldGenerator } from '@/game/mindustry/core/game';
import { generateWorld } from '@/game/mindustry/gen/generators';
import type { GenOptions } from '@/game/mindustry/gen/generators';
import { UI, buttonOf, labelStyle } from './ui';
import { Styles, Pal, defFont } from './styles';
import { Icon } from './icons';
import { loadBundles } from '@/game/mindustry/core/bundles';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { soundctl } from '@/game/mindustry/audio/soundctl';
import { testProxyConnection, connectProxy, DEFAULT_PROXY_URL, type ProxyTransport } from '@/game/mindustry/net/net-client';
import { Time } from '@/game/arc/util/time';
import { content, ContentType } from '@/game/mindustry/core/content';
import type { SectorPreset } from '@/game/mindustry/type/types';
import type { Building } from '@/game/mindustry/world/building';
import { parseSectorKey } from '@/game/mindustry/game/research';
import { showFullText } from './dialogs-fulltext';

// ---------------------------------------------------------------------------
// shared helpers
// ---------------------------------------------------------------------------

function appSettings(): Settings {
  return (Core.settings as Settings | null) ?? sharedSettings;
}

export function bundleGet(key: string, def?: string): string {
  const b = Core.bundle;
  if (b == null) return def ?? key;
  if (b.has(key)) return b.get(key);
  return def ?? key;
}

export function bundleFormat(key: string, args: (string | number)[]): string {
  const b = Core.bundle;
  if (b == null) return key;
  if (!b.has(key)) return key;
  return b.get(key, args);
}

/** arc Table.fill(cons) — a fill-parent table configured by the consumer. */
function fillTable(parent: Group, cons?: (t: Table) => void): Table {
  const table = new Table();
  table.setFillParent(true);
  parent.addChild(table);
  cons?.(table);
  return table;
}
void fillTable; // used by sibling waves through this module's conventions

/** Converts a Pixmap into a GL TextureRegion (map previews). */
export function pixmapRegion(pixmap: Pixmap): TextureRegion {
  const gl = Draw.batch?.gl;
  if (gl == null) throw new Error('pixmapRegion: no GL context');
  const data = pixmap.toImageData();
  let canvas: HTMLCanvasElement | OffscreenCanvas;
  let ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (typeof OffscreenCanvas !== 'undefined') {
    canvas = new OffscreenCanvas(data.width, data.height);
    ctx = canvas.getContext('2d');
  } else {
    canvas = document.createElement('canvas');
    canvas.width = data.width;
    canvas.height = data.height;
    ctx = canvas.getContext('2d');
  }
  if (ctx == null) throw new Error('pixmapRegion: no 2d context');
  ctx.putImageData(data, 0, 0);
  const texture = Texture.fromImage(gl.raw, canvas as unknown as TexImageSource);
  const region = new TextureRegion();
  region.texture = texture;
  region.u = 0; region.v = 0; region.u2 = 1; region.v2 = 1;
  region.width = texture.width;
  region.height = texture.height;
  return region;
}

/** Gamemode localized name (Gamemode.toString → "mode.<name>.name"). */
function gamemodeName(mode: Gamemode): string {
  return bundleGet(`mode.${Gamemode[mode]}.name`, Gamemode[mode]);
}

/** SaveSlot.mode()-lite: derives the gamemode from save rules. */
function gamemodeFromRules(rules: GameRules): Gamemode {
  if (rules.editor) return Gamemode.editor;
  if (rules.infiniteResources) return Gamemode.sandbox;
  if (rules.pvp) return Gamemode.pvp;
  if (rules.attackMode) return Gamemode.attack;
  return Gamemode.survival;
}

/** Strings.capitalize (arc). */
function capitalize(s: string): string {
  return s.length === 0 ? s : s[0].toUpperCase() + s.substring(1);
}

/**
 * arc Button.childrenPressed() 1:1 — whether the pointer currently rests on a
 * descendant Button. Java guards slot-card clicks with this
 * ("if(button.childrenPressed()) return;") so the inner slot buttons
 * (play/autosave/delete/export) never trigger the card's own click handler —
 * touch events bubble from children to the card's ClickListener otherwise.
 */
function childrenPressed(element: Group): boolean {
  const scene = element.getScene();
  const input = Core.input;
  if (scene == null || input == null) return false;
  let pressed = false;
  element.forEach((e) => {
    if (pressed || !(e instanceof Button)) return;
    const v = e.stageToLocalCoordinates(new Vec2(input.mouseX, input.mouseY));
    if (e.getClickListener().isOver(e, v.x, v.y)) pressed = true;
  });
  return pressed;
}

// ---------------------------------------------------------------------------
// Java shell/widget helpers shared by every dialog below
// ---------------------------------------------------------------------------

/**
 * Java `BaseDialog(title)` → `this(title, Core.scene.getStyle(DialogStyle.class))`
 * — the style Tex.loadStyles installs under "dialog" (= Styles.defaultDialog:
 * windowEmpty shell background + black9 stage backdrop + def/accent title).
 *
 * The port's boot order runs `Styles.load()` (launcher.ts) before `Core.scene`
 * exists, so the scene style registry is EMPTY and the Dialog fallback style
 * (no windowEmpty background → the shell loses its 4/4/2/2 ninepatch padding
 * and min sizes) would be used instead. Passing the same style object
 * explicitly is the identical resolution Java performs, dialog-for-dialog.
 */
function javaDialogStyle(): DialogStyle | undefined {
  return Styles.defaultDialog ?? undefined;
}

/**
 * mindustry.ui.BorderImage 1:1 — an Image that strokes a border around the
 * drawn image (Java: Lines.stroke(thickness) + Lines.rect; the stroke
 * straddles the rect path, hence the ±thickness/2 fill rects here).
 */
class BorderImage extends Image {
  thickness = 4;
  pad = 0;
  borderColor: Color = Pal.gray.cpy();

  constructor(drawable?: Drawable | TextureRegion | string | null, thickness = 4) {
    super(drawable ?? null);
    this.thickness = thickness;
  }

  draw(batch: SpriteBatch): void {
    super.draw(batch);
    const t = this.thickness;
    if (t <= 0 || this.getDrawable() == null) return;
    const x = this.x + this.imageX - this.pad;
    const y = this.y + this.imageY - this.pad;
    const w = this.imageW * this.scaleX + this.pad * 2;
    const h = this.imageH * this.scaleY + this.pad * 2;
    const prev = Draw.getColor();
    Draw.color(this.borderColor.r, this.borderColor.g, this.borderColor.b, this.parentAlpha);
    Fill.crect(x - t / 2, y - t / 2, w + t, t); // top edge
    Fill.crect(x - t / 2, y + h - t / 2, w + t, t); // bottom edge
    Fill.crect(x - t / 2, y + t / 2, t, h - t); // left edge
    Fill.crect(x + w - t / 2, y + t / 2, t, h - t); // right edge
    Draw.color(prev);
    void batch;
  }
}

/** arc Strings.formatMillis — "H:MM:SS" (Java SaveSlot.getPlayTime). */
function formatMillis(val: number): string {
  let sgn = '';
  if (val < 0) sgn = '-';
  let v = Math.abs(val);
  const append = (pfx: string, dgt: number, num: number): string => {
    let out = pfx;
    if (dgt > 1) {
      let pad = dgt - 1;
      for (let xa = num; xa > 9 && pad > 0; xa = Math.floor(xa / 10)) pad--;
      for (let xa = 0; xa < pad; xa++) out += '0';
    }
    return out + num;
  };
  let out = append(sgn, 0, Math.floor(v / 3600000));
  v %= 3600000;
  out += append(':', 2, Math.floor(v / 60000));
  v %= 60000;
  out += append(':', 2, Math.floor(v / 1000));
  return out;
}

/**
 * Java Maps.defaultMapNames — the ONLY built-in maps that exist in Java's map
 * list (desktop client loads exactly these from maps/default/, then sorts by
 * name; campaign sector maps load on demand via loadInternalMap instead).
 * `canyon` ships in assets/maps/default/ but is NOT in the Java list.
 */
const DEFAULT_MAP_NAMES = new Set([
  'maze', 'fortress', 'labyrinth', 'islands', 'tendrils', 'caldera', 'wasteland', 'shattered',
  'fork', 'triad', 'mudFlats', 'moltenLake', 'archipelago', 'debrisField', 'domain', 'veins',
  'glacier', 'passage',
]);

/** Java Maps.defaultMaps() — !custom && mod == null over the Java map list. */
function defaultMapsJava(): GameMap[] {
  return maps.all.filter((m) => !m.custom && m.fi !== null
    && DEFAULT_MAP_NAMES.has(m.fi.nameWithoutExtension()));
}

/** Java Map.getHightScore() — tags "highscore", 0 when missing/unparsable. */
function mapHighScore(map: GameMap): number {
  const raw = map.tags.get('highscore');
  if (raw == null) return 0;
  const v = parseInt(raw, 10);
  return Number.isFinite(v) ? v : 0;
}

/**
 * Simplified rules editor — the web-port subset of CustomRulesDialog's
 * "waves" + "resources" rows (Java edits the passed rules object live, and so
 * does this). Shared by MapPlayDialog's "@customize" button and the paused
 * menu's sandbox rules-book overlay.
 */
function buildSimplifiedRules(table: Table, rules: GameRules): void {
  table.margin(10);
  table.defaults().left();

  const wavesCheck = new CheckBox(bundleGet('rules.waves'));
  wavesCheck.setChecked(rules.waves);
  wavesCheck.changed(() => {
    rules.waves = wavesCheck.isChecked;
    rules.waveTimer = wavesCheck.isChecked;
  });
  table.add(wavesCheck).left().padBottom(6);
  table.row();

  table.add(bundleGet('rules.wavespacing')).left();
  const spacing = new Slider(10, 5 * 60 * 10, 60, false);
  spacing.setValue(Math.round(rules.waveSpacing / 60));
  const spacingLabel = new Label(`${Math.round(rules.waveSpacing / 60)}s`, Styles.outlineLabel);
  spacing.moved((v) => {
    rules.waveSpacing = Math.round(v) * 60;
    spacingLabel.setText(`${Math.round(v)}s`);
  });
  table.add(spacing).growX().padLeft(10);
  table.add(spacingLabel).padLeft(8);
  table.row();

  const infiniteCheck = new CheckBox(bundleGet('rules.infiniteresources'));
  infiniteCheck.setChecked(rules.infiniteResources);
  infiniteCheck.changed(() => {
    rules.infiniteResources = infiniteCheck.isChecked;
  });
  table.add(infiniteCheck).left().padBottom(6);
  table.row();

  table.add(bundleGet('editor.teams')).left();
  const teamGroup = new ButtonGroup<Button>();
  for (const team of Team.baseTeams) {
    if (team == null) continue;
    const btn = new ImageButton(null, Styles.clearNoneTogglei);
    const btnStyle = btn.getStyle();
    if (btnStyle != null) {
      btnStyle.imageUp = Styles.whiteui;
      btnStyle.imageUpColor = team.color.cpy();
    }
    btn.resizeImage(24);
    btn.clicked(() => {
      rules.defaultTeam = team;
    });
    btn.update(() => btn.setChecked(rules.defaultTeam === team));
    table.add(btn).size(40).pad(2);
    teamGroup.add(btn);
  }
}

/** CustomRulesDialog-lite — "@mode.custom" dialog wrapping buildSimplifiedRules. */
function showSimplifiedRulesDialog(rules: GameRules): BaseDialog {
  const dialog = new BaseDialog(bundleGet('mode.custom', 'Custom Rules'), javaDialogStyle());
  dialog.addCloseButton();
  dialog.cont.pane((t) => {
    buildSimplifiedRules(t, rules);
  });
  return dialog;
}

/**
 * arc `Table.button(text, image, style, clicked)` (Table.java L552-554 →
 * L544-550): a TextButton in `style` with a leading `image` cell sized to
 * `image.imageSize()`, cells reversed so the icon sits left of the text.
 * The port's Table interface does not declare the typed overload (only the
 * runtime factory implements it), so this helper calls it with exact types.
 */
function javaTextIconButton(
  table: Table, text: string, image: Drawable | null, style: TextButtonStyle, clicked: () => void,
): Cell<TextButton> {
  return (table as unknown as {
    button(t: string, i: Drawable | null, s: TextButtonStyle, c: () => void): Cell<TextButton>;
  }).button(text, image, style, clicked);
}

/**
 * UI.showConfirm 1:1 (Java UI.java L582-604, desktop branch): BaseDialog +
 * 500-wide wrapped centered text + 200x54 Cancel/OK buttons with icons.
 * The (String, Drawable, Runnable) button overload resolves the scene default
 * TextButtonStyle (= Styles.defaultt, the bordered "button" ninepatch) — the
 * borderless look the web port showed came from an EMPTY scene style registry
 * (Styles.load ran before the scene existed); this port passes the style
 * explicitly so the dialog is correct regardless of registry state.
 */
export function showConfirmDialog(title: string, text: string, onConfirmed: () => void): BaseDialog {
  const dialog = new BaseDialog(title, javaDialogStyle());
  // Java UI.java L584: dialog.cont.add(text).width(mobile ? 400f : 500f)...
  const cell = dialog.cont.add(text).width(Vars.mobile ? 400 : 500).wrap().pad(4);
  (cell.get() as Label).setAlignment(Align.center, Align.center);
  dialog.buttons.defaults().size(200, 54).pad(2);
  dialog.setFillParent(false);
  javaTextIconButton(dialog.buttons, bundleGet('cancel'), Icon.cancel, Styles.defaultt as TextButtonStyle, () => dialog.hide());
  javaTextIconButton(dialog.buttons, bundleGet('ok'), Icon.ok, Styles.defaultt as TextButtonStyle, () => {
    dialog.hide();
    onConfirmed();
  });
  dialog.keyDown(KeyCode.enter, () => {
    dialog.hide();
    onConfirmed();
  });
  dialog.keyDown(KeyCode.escape, () => dialog.hide());
  dialog.keyDown(KeyCode.back, () => dialog.hide());
  dialog.show();
  return dialog;
}

// ---------------------------------------------------------------------------
// SettingsTable (SettingsMenuDialog.SettingsTable)
// ---------------------------------------------------------------------------

type StringProcessor = (i: number) => string;

interface SettingEntry {
  name: string;
  /** Title bundle-key override (Java Setting: "setting.<name>.name"). */
  titleKey?: string;
  add: (table: SettingsTable) => void;
}

/** Java Setting constructor: bundle.get("setting.<name>.name", name). */
function settingTitle(name: string, titleKey?: string): string {
  return bundleGet(titleKey ?? `setting.${name}.name`, name);
}

/** Java Setting constructor: bundle.getOrNull("setting.<name>.description"). */
function settingDescription(name: string): string | null {
  const b = Core.bundle;
  if (b == null) return null;
  return b.has(`setting.${name}.description`) ? b.get(`setting.${name}.description`) : null;
}

/** The Mindustry settings list widget (check/slider/text rows). */
export class SettingsTable extends Table {
  protected list: SettingEntry[] = [];

  constructor() {
    super();
    this.left();
  }

  /** Java sliderPref(name, def, min, max, step, s, changed) — the row is
   * SettingsMenuDialog.java L859-882 (SliderSetting.add): Stack(slider,
   * content) with content margin(3,33,3,33) laid OVER the slider band. */
  sliderPref(name: string, def: number, min: number, max: number, step: number,
    s: StringProcessor, changed?: (v: number) => void): void {
    this.list.push({
      name,
      add: (table) => {
        const title = settingTitle(name);
        const description = settingDescription(name);
        const slider = new Slider(min, max, step, false);
        slider.setValue(appSettings().getInt(name, def));

        const value = new Label('', Styles.outlineLabel);
        const content = new Table();
        labelStyle(content.add(title).left().growX().wrap(), Styles.outlineLabel);
        content.add(value).padLeft(10).right();
        content.margin(3, 33, 3, 33);
        content.touchable = 'disabled';

        slider.changed(() => {
          const v = Math.round(slider.getValue());
          appSettings().putInt(name, v);
          value.setText(s(v));
          changed?.(v);
        });
        value.setText(s(appSettings().getInt(name, def)));

        // Java L880: stack.width(min(getWidth()/1.2/Scl.scl(1), 500)).left().padTop(4)
        // — arc Scl.scl(1f) is the UI-scale factor (1 at 100% ui scale).
        const stack = new Stack(slider, content);
        const elem = table.add(stack).width(Math.min((Core.graphics?.width ?? 500) / 1.2 / Scl.sclx(1), 500)).left().padTop(4).get();
        if (description != null && elem != null) elem.tooltipText = description;
        table.row();
      },
    });
    appSettings().defaults(name, def);
    this.rebuild();
  }

  checkPref(name: string, def: boolean, changed?: (v: boolean) => void): void {
    this.list.push({
      name,
      add: (table) => {
        const title = settingTitle(name);
        const description = settingDescription(name);
        const box = new Button(Styles.grayt);
        box.background(Styles.grayPanel);
        box.margin(10);

        const checkboxImage = new Image(Styles.checkOff ?? null);
        box.add(checkboxImage).update((i) => {
          const drawable = box.isOver()
            ? (box.isChecked ? Styles.checkOnOver : Styles.checkOver)
            : box.isChecked ? Styles.checkOn : Styles.checkOff;
          i.setDrawable(drawable ?? null);
        }).size(32).padRight(8).padLeft(-4);

        box.add(title);

        box.update(() => box.setChecked(appSettings().getBool(name, def)));

        box.clicked(() => {
          appSettings().putBool(name, box.isChecked);
          changed?.(box.isChecked);
        });

        box.left();
        // Java L838: minWidth(min(500, getWidth()/1.2/Scl.scl(1))).fillX()
        // .height(45).left().padTop(7).
        const elem = table.add(box).minWidth(Math.min((Core.graphics?.width ?? 500) / 1.2 / Scl.sclx(1), 500)).fillX().height(45).left().padTop(7).get();
        if (description != null && elem != null) elem.tooltipText = description;
        table.row();
      },
    });
    appSettings().defaults(name, def);
    this.rebuild();
  }

  textPref(name: string, def: string, changed?: (v: string) => void, titleKey?: string): void {
    this.list.push({
      name, titleKey,
      add: (table) => {
        const title = settingTitle(name, titleKey);
        const field = new TextField(appSettings().getString(name, def));
        // Java TextSetting: field.update(() -> field.setText(settings.getString(name)))
        field.update(() => {
          const cur = appSettings().getString(name, def);
          if (field.getText() !== cur) field.setText(cur);
        });
        field.changed(() => {
          appSettings().putString(name, field.getText());
          changed?.(field.getText());
        });
        const prefTable = table.table().left().padTop(3).get();
        prefTable.add(field);
        prefTable.label(() => settingTitle(name, titleKey));
        table.row();
      },
    });
    appSettings().defaults(name, def);
    this.rebuild();
  }

  rebuild(): void {
    this.clearChildren();

    for (const setting of this.list) {
      setting.add(this);
    }

    this.button(bundleGet('settings.reset', 'Reset to Defaults'), () => {
      for (const setting of this.list) {
        appSettings().remove(setting.name);
      }
      this.rebuild();
    }).margin(14).width(240).pad(6);
  }
}

// ---------------------------------------------------------------------------
// SettingsMenuDialog
// ---------------------------------------------------------------------------

/**
 * Java guard for the mirror-key puts inside the uiscale/lasersopacity/zoom
 * string processors (`if(ui.settings != null)` — false while the dialog is
 * still constructing, so defaults are not materialized into storage).
 */
let settingsUiBuilt = false;

/**
 * Java Renderer.update() applies these settings every frame; the port pushes
 * them instead: at construction, on dialog show, and from changed handlers.
 */
function applyGraphicsSettings(): void {
  const s = appSettings();
  renderer.unitLaserOpacity = s.getInt('unitlaseropacity', 100) / 100;
  renderer.laserOpacity = s.getInt('lasersopacity', 100) / 100;
  renderer.bridgeOpacity = s.getInt('bridgeopacity', 100) / 100;
  renderer.drawStatus = s.getBool('blockstatus', false);
  renderer.enableEffects = s.getBool('effects', true);
  renderer.drawLight = s.getBool('drawlight', true);
  renderer.drawWeather = s.getBool('showweather', true);
  renderer.maxZoomInGame = s.getFloat('maxzoomingamemultiplier', 1) * renderer.maxZoom;
  renderer.minZoomInGame = renderer.minZoom / s.getFloat('minzoomingamemultiplier', 1);
}

/** Java SettingsMenuDialog's @settings.data dialog — web subset (cleardata +
 *  clearsaves; the zip export/import, planet/research/campaign clears need
 *  FileChooser/TechTree/sectors which are not ported). */
function dataDialog(): BaseDialog {
  const dialog = new BaseDialog(bundleGet('settings.data'), javaDialogStyle());
  dialog.addCloseButton();
  dialog.shown(() => {
    dialog.title.setText(bundleGet('settings.data'));
    dialog.cont.clearChildren();
    dialog.cont.table(Styles.button, (t) => {
      t.defaults().size(280, 60).left();
      const style = Styles.flatt as TextButtonStyle;

      t.add(buttonOf(bundleGet('settings.cleardata'), Icon.trash, style, 30, () => {
        showConfirmDialog(bundleGet('confirm'), bundleGet('settings.clearall.confirm'), () => {
          // Java: keep usid/uuid keys, clear settings, wipe the data directory, exit
          const s = appSettings();
          const keep = new Map<string, unknown>();
          for (const key of s.keys()) {
            if (key.includes('usid') || key.includes('uuid')) keep.set(key, s.getObject(key, null));
          }
          s.clearAll();
          for (const [key, value] of keep) s.put(key, value);
          void Vars.dataDirectory.deleteDirectory().catch(() => { /* already empty */ });
          // Java Core.app.exit(); the web equivalent is a page reload
          if (typeof location !== 'undefined') location.reload();
        });
      })).marginLeft(4).row();

      t.add(buttonOf(bundleGet('settings.clearsaves'), Icon.trash, style, 30, () => {
        showConfirmDialog(bundleGet('confirm'), bundleGet('settings.clearsaves.confirm'), () => {
          // Java control.saves.deleteAll()
          void Vars.saveDirectory.deleteDirectory().catch(() => { /* nothing to delete */ });
        });
      })).marginLeft(4).row();
    });
  });
  return dialog;
}

// ---------------------------------------------------------------------------
// KeybindDialog (mindustry.ui.dialogs.KeybindDialog) — read-only subset
// ---------------------------------------------------------------------------

/**
 * One KeyBind from Java Binding.java (mindustry/input/Binding.java): name is
 * the bundle key "keybind.<name>.name", the default key/axis, and the
 * category when the bind starts a new group (a null category in Java keeps
 * the previous header — mirrored by only setting `category` on group starts).
 */
interface PortKeyBind {
  name: string;
  /** Single-key default (or a single-key axis such as scroll). */
  key?: KeyCode;
  /** Two-key axis default (min/max). */
  min?: KeyCode;
  max?: KeyCode;
  category?: string;
}

/**
 * mindustry.input.Binding (v159.7) — every KeyBind.add(...) in declaration
 * order with its default. These defaults are also exactly what the port's
 * inputhandler reads (hardcoded KeyCode checks — the port has no KeyBind
 * value system), so this table doubles as the controls reference.
 */
const KEY_BINDS: PortKeyBind[] = [
  { name: 'move_x', min: KeyCode.a, max: KeyCode.d, category: 'general' },
  { name: 'move_y', min: KeyCode.s, max: KeyCode.w },
  { name: 'mouse_move', key: KeyCode.mouseBack },
  { name: 'pan', key: KeyCode.mouseForward },
  { name: 'boost', key: KeyCode.shiftLeft },
  { name: 'respawn', key: KeyCode.v },
  { name: 'control', key: KeyCode.controlLeft },
  { name: 'select', key: KeyCode.mouseLeft },
  { name: 'deselect', key: KeyCode.mouseRight },
  { name: 'break_block', key: KeyCode.mouseRight },
  { name: 'pickupCargo', key: KeyCode.leftBracket },
  { name: 'dropCargo', key: KeyCode.rightBracket },
  { name: 'clear_building', key: KeyCode.q },
  { name: 'pause_building', key: KeyCode.e },
  { name: 'rotate', key: KeyCode.scroll },
  { name: 'rotateplaced', key: KeyCode.r },
  { name: 'diagonal_placement', key: KeyCode.controlLeft },
  { name: 'pick', key: KeyCode.mouseMiddle },
  { name: 'ping', key: KeyCode.p },
  { name: 'rebuild_select', key: KeyCode.b },
  { name: 'schematic_select', key: KeyCode.f },
  { name: 'schematic_flip_x', key: KeyCode.z },
  { name: 'schematic_flip_y', key: KeyCode.x },
  { name: 'schematic_menu', key: KeyCode.t },
  { name: 'command_mode', key: KeyCode.shiftLeft, category: 'command' },
  { name: 'command_queue', key: KeyCode.mouseMiddle },
  { name: 'create_control_group', key: KeyCode.controlLeft },
  { name: 'select_all_units', key: KeyCode.g },
  { name: 'select_all_unit_factories', key: KeyCode.h },
  { name: 'select_all_unit_transport', key: KeyCode.unset },
  { name: 'select_across_screen', key: KeyCode.altLeft },
  { name: 'cancel_orders', key: KeyCode.unset },
  { name: 'unit_stance_hold_fire', key: KeyCode.unset },
  { name: 'unit_stance_pursue_target', key: KeyCode.unset },
  { name: 'unit_stance_patrol', key: KeyCode.unset },
  { name: 'unit_stance_ram', key: KeyCode.unset },
  { name: 'unit_stance_boost', key: KeyCode.unset },
  { name: 'unit_stance_hold_position', key: KeyCode.unset },
  { name: 'unit_command_move', key: KeyCode.unset },
  { name: 'unit_command_repair', key: KeyCode.unset },
  { name: 'unit_command_rebuild', key: KeyCode.unset },
  { name: 'unit_command_assist', key: KeyCode.unset },
  { name: 'unit_command_mine', key: KeyCode.unset },
  { name: 'unit_command_enter_payload', key: KeyCode.unset },
  { name: 'unit_command_load_units', key: KeyCode.unset },
  { name: 'unit_command_load_blocks', key: KeyCode.unset },
  { name: 'unit_command_unload_payload', key: KeyCode.unset },
  { name: 'unit_command_loop_payload', key: KeyCode.unset },
  { name: 'category_prev', key: KeyCode.comma, category: 'blocks' },
  { name: 'category_next', key: KeyCode.period },
  { name: 'block_select_left', key: KeyCode.left },
  { name: 'block_select_right', key: KeyCode.right },
  { name: 'block_select_up', key: KeyCode.up },
  { name: 'block_select_down', key: KeyCode.down },
  { name: 'block_select_01', key: KeyCode.num1 },
  { name: 'block_select_02', key: KeyCode.num2 },
  { name: 'block_select_03', key: KeyCode.num3 },
  { name: 'block_select_04', key: KeyCode.num4 },
  { name: 'block_select_05', key: KeyCode.num5 },
  { name: 'block_select_06', key: KeyCode.num6 },
  { name: 'block_select_07', key: KeyCode.num7 },
  { name: 'block_select_08', key: KeyCode.num8 },
  { name: 'block_select_09', key: KeyCode.num9 },
  { name: 'block_select_10', key: KeyCode.num0 },
  { name: 'zoom', key: KeyCode.scroll, category: 'view' },
  { name: 'detach_camera', key: KeyCode.unset },
  { name: 'teleport_cursor', key: KeyCode.unset },
  { name: 'menu', key: KeyCode.escape },
  { name: 'fullscreen', key: KeyCode.f11 },
  { name: 'pause', key: KeyCode.space },
  { name: 'skip_wave', key: KeyCode.unset },
  { name: 'minimap', key: KeyCode.m },
  { name: 'research', key: KeyCode.j },
  { name: 'planet_map', key: KeyCode.n },
  { name: 'block_info', key: KeyCode.f1 },
  { name: 'toggle_menus', key: KeyCode.c },
  { name: 'screenshot', key: KeyCode.f12 },
  { name: 'toggle_power_lines', key: KeyCode.f5 },
  { name: 'toggle_block_status', key: KeyCode.f6 },
  { name: 'player_list', key: KeyCode.tab, category: 'multiplayer' },
  { name: 'chat', key: KeyCode.enter },
  { name: 'chat_history_prev', key: KeyCode.up },
  { name: 'chat_history_next', key: KeyCode.down },
  { name: 'chat_scroll', key: KeyCode.scroll },
  { name: 'chat_mode', key: KeyCode.tab },
  { name: 'console', key: KeyCode.f8 },
  { name: 'debug_hitboxes', key: KeyCode.unset },
  { name: 'performance_metrics', key: KeyCode.unset },
];

/**
 * KeybindDialog — READ-ONLY port subset. The Java dialog (KeybindDialog.java
 * L19-124) is: "Rebind Keys" title + Back button, a search row (Icon.zoom +
 * field) and a scrollable binds table (gray category headers + 3px gray
 * divider lines, bind name left/padRight(40)/padLeft(8), current key in
 * accent — darkGray when unset — minWidth(90) fillX padRight(20), then a
 * "@settings.rebind" button (140x40, grayt) + "@settings.resetKey" button
 * per row, and a "@settings.reset" reset-all row). The port has no KeyBind
 * value system to write into (every input check reads a hardcoded KeyCode —
 * inputhandler.ts), so rebind/reset controls are omitted instead of being
 * placebo buttons; the search filter and the binds table are 1:1.
 */
class KeybindDialogImpl extends BaseDialog {
  private searchText = '';
  private readonly bindsTable = new Table();
  private searchField: TextField | null = null;

  constructor() {
    super(bundleGet('keybind.title', 'Rebind Keys'));
    // Java KeybindDialog addCloseButton override (L53-60): "@back" 210x64 +
    // escape/back — BaseDialog.addCloseButton provides exactly that.
    this.addCloseButton();
    this.top();

    // Java L38-51: search row above the scroll pane.
    this.cont.table((table) => {
      table.left();
      table.image(Icon.zoom);
      this.searchField = new TextField(this.searchText);
      this.searchField.changed(() => {
        this.searchText = this.searchField != null ? this.searchField.getText() : '';
        this.rebuildBinds();
      });
      table.add(this.searchField).growX();
    }).fillX().padBottom(4).top();

    this.cont.row();
    const pane = new ScrollPane(this.bindsTable);
    pane.setFadeScrollBars(false);
    this.cont.add(pane).grow();

    this.shown(() => {
      this.searchText = '';
      if (this.searchField != null) this.searchField.setText('');
      this.rebuildBinds();
      // Java L47-50: app.post(field::requestKeyboard) — focus the search
      // field once the dialog is shown.
      Core.app?.post(() => this.searchField?.requestKeyboard());
    });
    this.rebuildBinds();
  }

  /** Java rebuildBinds (L60-124), minus the rebind/reset buttons. */
  private rebuildBinds(): void {
    const table = this.bindsTable;
    table.clearChildren();

    table.add().height(10);
    table.row();

    let lastCategory: string | null = null;
    const search = this.searchText.toLowerCase();

    for (const bind of KEY_BINDS) {
      // Java L64-66: filter by localized keybind name.
      const localized = bundleGet(`keybind.${bind.name}.name`, capitalize(bind.name));
      if (search.length > 0 && !localized.toLowerCase().includes(search)) continue;

      // Java L68-70: category header + 3px gray divider when the category
      // changes (null-category binds keep the previous header).
      if (bind.category != null && bind.category !== lastCategory) {
        table.add(bundleGet(`category.${bind.category}.name`, capitalize(bind.category)))
          .color(Color.gray).colspan(2).pad(10).padBottom(4).row();
        // Java `table.image().color(gray)...` — arc image() is a whiteui
        // Image; the port's no-arg Image draws nothing, so the divider is a
        // white ColorDrawable tinted gray (same 3px fillX line).
        table.image(new ColorDrawable(Color.white), Color.gray)
          .fillX().height(3).pad(6).colspan(2).padTop(0).padBottom(10).row();
        lastCategory = bind.category;
      }

      // Java L80/L95: name left().padRight(40).padLeft(8).
      table.add(localized).color(Color.white).left().padRight(40).padLeft(8);

      // Java L81-83 (axis) / L96-99 (single key): accent key text,
      // darkGray when the default is KeyCode.unset.
      const isUnset = bind.key === KeyCode.unset
        || (bind.key == null && (bind.min == null || bind.min === KeyCode.unset));
      const keyText = bind.min != null && bind.max != null
        ? `${keyCodeNames[bind.min]} [red]/[] ${keyCodeNames[bind.max]}`
        : keyCodeNames[bind.key ?? KeyCode.unset];
      table.add(keyText).color(isUnset ? Color.darkGray : Pal.accent)
        .left().minWidth(90).fillX().padRight(20);
      table.row();
    }
  }
}

let keybindDialogInstance: KeybindDialogImpl | null = null;

/** Java ui.controls — the "@settings.controls" settings-menu target. */
function controlsDialog(): KeybindDialogImpl {
  if (keybindDialogInstance == null) keybindDialogInstance = new KeybindDialogImpl();
  return keybindDialogInstance;
}

export function settingsDialog(): BaseDialog {
  const dialog = new BaseDialog(bundleGet('settings', 'Settings'), javaDialogStyle());

  const game = new SettingsTable();
  const graphics = new SettingsTable();
  const sound = new SettingsTable();
  const dev = new SettingsTable();

  const prefs = new Table();
  prefs.top();
  prefs.margin(14);

  const menu = new Table(Styles.button);
  const data = dataDialog();

  const back = (): void => {
    rebuildMenu();
    prefs.clearChildren();
    prefs.add(menu);
  };

  const visible = (index: number): void => {
    prefs.clearChildren();
    const tables = [game, graphics, sound, dev];
    prefs.add(tables[index] ?? game);
  };

  const rebuildMenu = (): void => {
    menu.clearChildren();

    const style = Styles.flatt as TextButtonStyle;
    const marg = 8;
    // Java SettingsMenuDialog.java L342: `float marg = 8f, isize = iconMed;`
    // — iconMed = 8*4 = 32 (Vars.java L139). Was 30 — the category icons
    // rendered 2px small (W12-R3 D3).
    const isize = 32;

    menu.defaults().size(300, 60);
    menu.add(buttonOf(bundleGet('settings.game'), Icon.settings, style, isize, () => visible(0))).marginLeft(marg).row();
    menu.add(buttonOf(bundleGet('settings.graphics'), Icon.image, style, isize, () => visible(1))).marginLeft(marg).row();
    menu.add(buttonOf(bundleGet('settings.sound'), Icon.volumeUp, style, isize, () => visible(2))).marginLeft(marg).row();
    menu.add(buttonOf(bundleGet('settings.language'), Icon.chat, style, isize, () => UI.language.show())).marginLeft(marg).row();
    // Java L350-352: "@settings.controls" (ui.controls::show) — shown when
    // !mobile || settings "keyboard" (always on desktop). Opens the
    // read-only KeybindDialog port above (W12-R3 D10).
    if (!Vars.mobile || appSettings().getBool('keyboard', false)) {
      menu.add(buttonOf(bundleGet('settings.controls'), Icon.move, style, isize, () => controlsDialog().show())).marginLeft(marg).row();
    }
    menu.add(buttonOf(bundleGet('settings.data'), Icon.save, style, isize, () => data.show())).marginLeft(marg).row();
    menu.add(buttonOf(bundleGet('settings.dev'), Icon.fileCode, style, isize, () => visible(3))).marginLeft(marg).row();
  };

  // Java structure: cont/buttons removed, prefs pane + buttons re-added
  dialog.cont.remove();
  dialog.buttons.remove();
  dialog.row();
  const pane = new ScrollPane(prefs);
  pane.setFadeScrollBars(false);
  dialog.add(pane).grow().top();
  dialog.row();
  dialog.add(dialog.buttons).fillX();

  rebuildMenu();
  prefs.add(menu);

  dialog.shown(() => {
    back();
    rebuildMenu(); // Java: shown(() -> { back(); rebuildMenu(); })
    // Java applies these continuously (Renderer.update / SoundControl) — push
    soundctl.setVolumes();
    applyGraphicsSettings();
  });

  // SettingsMenuDialog.addCloseButton override (back navigation)
  dialog.buttons.defaults().size(210, 64).pad(3);
  dialog.buttons.add(buttonOf(bundleGet('back'), Icon.left, Styles.defaultt as TextButtonStyle, 30, () => {
    const first = prefs.getChildren()[0];
    if (first !== menu) back();
    else dialog.hide();
  }));
  dialog.keyDown((key) => {
    if (key === KeyCode.escape || key === KeyCode.back) {
      const first = prefs.getChildren()[0];
      if (first !== menu) back();
      else dialog.hide();
    }
  });

  // ---- addSettings() (Java SettingsMenuDialog.addSettings, desktop subset) ----
  // Sound tab (Java order: alwaysmusic, musicvol, sfxvol, ambientvol)
  sound.checkPref('alwaysmusic', false);
  sound.sliderPref('musicvol', 100, 0, 100, 1, (i) => `${i}%`, (i) => {
    audio.musicVolume = i / 100; // live-apply to the music bus
  });
  sound.sliderPref('sfxvol', 100, 0, 100, 1, (i) => `${i}%`, (i) => {
    audio.soundVolume = i / 100; // live-apply to the sfx bus
  });
  sound.sliderPref('ambientvol', 100, 0, 100, 1, (i) => `${i}%`);

  // Game tab — Java SettingsMenuDialog.addSettings order (L374+): the tab
  // starts with saveinterval; the port-only 'name' textPref that used to sit
  // here was removed (W12-R3 D10 — Java v159.7 has no name row in settings;
  // the name lives in the Join dialog's "@name" field, which the port has
  // and which writes the same 'name' settings key).
  game.sliderPref('saveinterval', 60, 10, 5 * 120, 10, (i) => bundleFormat('setting.seconds', [i]));
  // Java L376-386: mobile-only game prefs — "autotarget" (auto-fire while
  // commanding units) and "keyboard" (physical-keyboard input; also gates
  // the Controls menu row above). Java's changed-handler swaps the input
  // handler at runtime (control.setInput) — the port's input mode is
  // boot-fixed (?device= param / UA detect), so the pref persists and a
  // reload + the W15-M1c detectMobile patch applies it (report patch).
  if (Vars.mobile) {
    game.checkPref('autotarget', true);
    game.checkPref('keyboard', false);
  }
  game.checkPref('communityservers', true);
  game.checkPref('savecreate', true);
  game.checkPref('blockreplace', true);
  game.checkPref('conveyorpathfinding', true);
  game.checkPref('hints', true);
  // Java L410-413: desktop-only game prefs.
  if (!Vars.mobile) {
    game.checkPref('backgroundpause', true);
    game.checkPref('buildautopause', false);
    game.checkPref('distinctcontrolgroups', true);
  }
  game.checkPref('doubletapmine', false);
  game.checkPref('commandmodehold', true);

  // Graphics tab (Java order)
  graphics.sliderPref('uiEdgePadding', 0, 0, 100, 1, (s) => `${s}px`);
  const lastUiScale = [appSettings().getInt('uiscale', 100)];
  graphics.sliderPref('uiscale', 100, 25, 300, 5, (s) => {
    // Java: only a real change counts as 'uiscalechanged'
    appSettings().putBool('uiscalechanged', s !== lastUiScale[0]);
    return `${s}%`;
  });
  graphics.sliderPref('screenshake', 4, 0, 8, 1, (i) => `${i / 4}x`);
  graphics.sliderPref('bloomintensity', 6, 0, 16, 1, (i) => `${Math.trunc((i / 4) * 100)}%`);
  graphics.sliderPref('bloomblur', 2, 1, 16, 1, (i) => `${i}x`);
  graphics.sliderPref('fpscap', 240, 10, 245, 5, (s) =>
    s > 240 ? bundleGet('setting.fpscap.none') : bundleFormat('setting.fpscap.text', [s]));
  graphics.sliderPref('chatopacity', 100, 0, 100, 5, (s) => `${s}%`);
  graphics.sliderPref('lasersopacity', 100, 0, 100, 5, (s) => {
    if (settingsUiBuilt) appSettings().putInt('preferredlaseropacity', s);
    return `${s}%`;
  }, () => applyGraphicsSettings());
  graphics.sliderPref('unitlaseropacity', 100, 0, 100, 5, (s) => `${s}%`, () => applyGraphicsSettings());
  graphics.sliderPref('bridgeopacity', 100, 0, 100, 5, (s) => `${s}%`, () => applyGraphicsSettings());
  graphics.sliderPref('maxmagnificationmultiplierpercent', 100, 100, 200, 25, (s) => {
    if (settingsUiBuilt) appSettings().putFloat('maxzoomingamemultiplier', s / 100);
    return `${s}%`;
  }, () => applyGraphicsSettings());
  graphics.sliderPref('minmagnificationmultiplierpercent', 100, 100, 300, 25, (s) => {
    if (settingsUiBuilt) appSettings().putFloat('minzoomingamemultiplier', s / 100);
    return `${s}%`;
  }, () => applyGraphicsSettings());

  // Java L483-491: vsync/fullscreen are desktop-only on mobile (the else
  // branch is the Android "landscape" orientation lock — no web platform
  // orientation API, documented deviation, W15 follow-up).
  if (!Vars.mobile) {
    graphics.checkPref('vsync', true); // Java changed-handler setVSync: no web API (gap)
    graphics.checkPref('fullscreen', false, (b) => {
      Core.graphics?.setFullscreen(b);
    });
  }
  graphics.checkPref('effects', true, () => applyGraphicsSettings());
  graphics.checkPref('atmosphere', true);
  graphics.checkPref('drawlight', true, () => applyGraphicsSettings());
  graphics.checkPref('destroyedblocks', true);
  graphics.checkPref('blockstatus', false, () => applyGraphicsSettings());
  graphics.checkPref('playerchat', true);
  // Java L510-512: core items display pref is desktop-only (the mobile HUD
  // hides the row unconditionally — HudFragment.java L593).
  if (!Vars.mobile) {
    graphics.checkPref('coreitems', true);
  }
  // Java L515: minimap setting defaults to !mobile (off on phones).
  graphics.checkPref('minimap', !Vars.mobile);
  graphics.checkPref('smoothcamera', true);
  // Java L517-519: desktop-only camera prefs.
  if (!Vars.mobile) {
    graphics.checkPref('detach-camera', false);
  }
  graphics.checkPref('position', false);
  // Java L521-523: desktop-only (no mouse cursor position on touch).
  if (!Vars.mobile) {
    graphics.checkPref('mouseposition', false);
  }
  graphics.checkPref('fps', false);
  graphics.checkPref('playerindicators', true);
  graphics.checkPref('showpings', true);
  graphics.checkPref('showotherbuildplans', true);
  graphics.checkPref('indicators', true);
  graphics.checkPref('showweather', true, () => applyGraphicsSettings());
  graphics.checkPref('animatedwater', true);
  graphics.checkPref('animatedshields', true); // Java: present when Shaders.shield != null
  graphics.checkPref('bloom', true); // Java: changed → renderer.toggleBloom (bloom pipeline unported — gap)
  graphics.checkPref('pixelate', false); // Pixelator unported — gap
  // Java L545-547: iOS/Android GPUs handle nearest filtering better — the
  // linear filter DEFAULT is desktop-only.
  graphics.checkPref('linear', !Vars.mobile); // Java: re-filters atlas textures live (gap)
  graphics.checkPref('skipcoreanimation', false);
  graphics.checkPref('hidedisplays', false);

  // Java L566-568: desktop forces swapdiagonal off (the setting is only
  // meaningful for the mobile inputTable's diagonal-swap button).
  if (!Vars.mobile) {
    appSettings().put('swapdiagonal', false);
  }

  dev.checkPref('console', false);
  dev.checkPref('drawhitboxes', false);
  dev.checkPref('showperformance', false);
  // Java: dev.checkPref("modcrashdisable", true) when !ios — no mod loader (gap)

  // Java applies settings continuously (per-frame reads); the port pushes them
  // at construction and on show (see shown() above).
  settingsUiBuilt = true;
  soundctl.setVolumes();
  applyGraphicsSettings();

  // hot-reload the labels when the language dialog swaps the bundle
  onLocaleReloaded(() => {
    game.rebuild();
    graphics.rebuild();
    sound.rebuild();
    dev.rebuild();
    back();
    rebuildMenu();
    dialog.title.setText(bundleGet('settings', 'Settings'));
    applyGraphicsSettings();
  });

  return dialog;
}

// ---------------------------------------------------------------------------
// LanguageDialog
// ---------------------------------------------------------------------------

/** Locale-reload subscribers (settings dialog refreshes its labels). */
type LocaleReloadListener = () => void;
const localeReloadListeners: LocaleReloadListener[] = [];

/** Subscribes to bundle hot-reloads triggered by LanguageDialog selections. */
export function onLocaleReloaded(listener: LocaleReloadListener): void {
  localeReloadListeners.push(listener);
}

function fireLocaleReloaded(): void {
  for (const listener of [...localeReloadListeners]) {
    try {
      listener();
    } catch (e) {
      console.error('[locale-reload]', e);
    }
  }
}

/** LanguageDialog.displayNames (exact v159.7 map). */
export const LanguageDisplayNames: Record<string, string> = {
  ca: 'Català', id_ID: 'Bahasa Indonesia', da: 'Dansk', de: 'Deutsch', et: 'Eesti',
  en: 'English', es: 'Español', eu: 'Euskara', fil: 'Filipino', fr: 'Français',
  it: 'Italiano', lt: 'Lietuvių', hu: 'Magyar', nl: 'Nederlands', nl_BE: 'Nederlands (België)',
  pl: 'Polski', pt_BR: 'Português (Brasil)', pt_PT: 'Português (Portugal)', ro: 'Română',
  fi: 'Suomi', sv: 'Svenska', vi: 'Tiếng Việt', tk: 'Türkmen dili', tr: 'Türkçe',
  cs: 'Čeština', be: 'Беларуская', bg: 'Български', ru: 'Русский', sr: 'Српски',
  uk_UA: 'Українська', th: 'ไทย', zh_CN: '简体中文', zh_TW: '正體中文', ja: '日本語',
  ko: '한국어', router: 'router',
};

export function languageDisplayName(locale: string): string {
  return LanguageDisplayNames[locale.replace('in_ID', 'id_ID')] ?? locale;
}

/**
 * Lists the available bundle locales (suffixes of bundle_*.properties).
 * 'en' — the default bundle's locale — is always included (Java's generated
 * `locales` file lists it; there is no bundle_en.properties). Java also
 * appends the joke 'router' locale, which has no bundle in the web assets.
 */
async function availableLocales(): Promise<string[]> {
  const out: string[] = [];
  try {
    const children = await new Fi('bundles', 'internal').list();
    for (const c of children) {
      const name = c.name();
      if (name.startsWith('bundle_') && name.endsWith('.properties')) {
        out.push(name.substring('bundle_'.length, name.length - '.properties'.length));
      }
    }
  } catch { /* no bundles dir */ }
  if (!out.includes('en')) out.push('en'); // the default bundle is English
  out.sort((a, b) => languageDisplayName(a).localeCompare(languageDisplayName(b)));
  return out;
}

export function languageDialog(): BaseDialog {
  const dialog = new BaseDialog(bundleGet('settings.language'), javaDialogStyle());
  dialog.addCloseButton();

  const host = new Table();
  const pane = new ScrollPane(host);
  pane.setScrollingDisabled(true, false);
  dialog.cont.add(pane).grow();

  /** Applies a locale selection: persist + hot-reload + refresh labels. */
  const applyLocale = (loc: string, label: string): void => {
    appSettings().putString('locale', loc);
    // no override: loadBundles reads the 'locale' setting ('default' resolves
    // through the browser languages, like Java findClosestLocale)
    void loadBundles()
      .then(() => {
        rebuild(); // re-check the buttons + relabel with the new bundle
        dialog.title.setText(bundleGet('settings.language'));
        fireLocaleReloaded(); // settings dialog etc. relabel
        UI.showInfoFade(`[lightgray]${label}[]`); // Java: "@language.restart" (we hot-swap)
      })
      .catch(() => UI.showInfoFade('[scarlet]failed[]'));
  };

  const rebuild = (): void => {
    host.clearChildren();
    const group = new ButtonGroup<TextButton>();
    const current = appSettings().getString('locale', 'default');

    const defButton = new TextButton(bundleGet('default', 'Default'), Styles.flatTogglet as TextButtonStyle);
    defButton.clicked(() => {
      if (appSettings().getString('locale', 'default') === 'default') return;
      applyLocale('default', bundleGet('default', 'Default'));
    });
    defButton.setChecked(current === 'default');
    host.add(defButton).size(400, 50).row();
    group.add(defButton);

    void availableLocales().then((locales) => {
      for (const loc of locales) {
        const button = new TextButton(languageDisplayName(loc), Styles.flatTogglet as TextButtonStyle);
        button.clicked(() => {
          if (appSettings().getString('locale', 'default') === loc) return;
          applyLocale(loc, languageDisplayName(loc));
        });
        button.setChecked(current === loc);
        host.add(button).size(400, 50).row();
        group.add(button);
      }
    });
  };

  rebuild();
  dialog.shown(rebuild);
  return dialog;
}

// ---------------------------------------------------------------------------
// CustomGameDialog (MapListDialog grid + MapPlayDialog)
// ---------------------------------------------------------------------------

class CustomGameDialogImpl extends BaseDialog {
  private searchString: string | null = null;
  private readonly mapTable = new Table();
  private selectedGamemode = Gamemode.survival;
  private searchField: TextField | null = null;
  /** Java MapListDialog.activeDialog (the open filter dialog, hidden on resize). */
  private activeDialog: BaseDialog | null = null;

  /** Java MapListDialog filter state (persisted settings keys). */
  private readonly modes = new Set<Gamemode>();
  private showBuiltIn = true;
  private showCustom = true;
  private searchAuthor = false;
  private searchDescription = false;
  private prioritizeCustom = false;

  constructor() {
    super(bundleGet('customgame'), javaDialogStyle());

    this.buttons.remove();
    this.addCloseListener();

    this.shown(() => this.setup());
    this.resized(() => {
      if (this.activeDialog != null) this.activeDialog.hide();
      this.setup();
    });
  }

  /** Java MapListDialog.show(): focus the search field after showing. */
  show(stage?: Scene): Dialog {
    super.show(stage);
    if (this.searchField != null) Core.scene?.setKeyboardFocus(this.searchField);
    return this;
  }

  /** MapListDialog.setup(): buttons overlay + search row + scrolling map grid. */
  private setup(): void {
    this.makeButtonOverlay();
    this.buttons.clearChildren();

    this.searchString = null;

    javaTextIconButton(this.buttons, bundleGet('back'), Icon.left, Styles.defaultt as TextButtonStyle, () => this.hide())
      .size(210, 64);

    this.cont.clearChildren();
    this.rebuildMaps();

    const pane = new ScrollPane(this.mapTable);
    pane.setFadeScrollBars(false);
    pane.setScrollingDisabledX(true);

    const search = new Table();
    search.add(new Image(Icon.zoom ?? null));
    this.searchField = search.field('', (t) => {
      this.searchString = t.length > 0 ? t.toLowerCase() : null;
      this.rebuildMaps();
    }).maxTextLength(50).growX().get();
    this.searchField.setMessageText(bundleGet('editor.search', 'Search maps...'));

    // random map (web-port addition, kept as a compact icon button next to
    // Java's filter button — Java has no equivalent in MapListDialog)
    search.button(Icon.map ?? null, Styles.emptyi, () => {
      this.hide();
      // W9-R3c: ensure the procedural generator is bound (gen/generators.ts
      // has no import cycles, so a static import here is safe; the binding
      // itself is idempotent). Previously generateWorldImpl stayed null and
      // this button always fell back to a shuffled built-in map.
      // GenerateWorldFn adapter: GenOptions.planet is the narrower
      // 'serpulo'|'erekir' union while GenerateWorldOptions.planet is string
      // (game.ts's only call site never passes planet; the cast documents
      // the generator's accepted planets).
      bindWorldGenerator((opts) => generateWorld({ ...opts, planet: opts.planet as GenOptions['planet'] }));
      void startGame(null, { mode: this.selectedGamemode });
    }).tooltip(bundleGet('map.random', 'Random Map'));

    // Java: search.button(Icon.filter, Styles.emptyi, this::showMapFilters)
    search.button(Icon.filter ?? null, Styles.emptyi, () => this.showMapFilters())
      .tooltip(bundleGet('editor.filters', 'Filter Maps'));

    this.cont.add(search).growX();
    this.cont.row();
    this.cont.add(pane).padLeft(28).uniformX().grow().padBottom(64);
  }

  /** MapListDialog.rebuildMaps() — the card grid (Java 1:1 card structure). */
  private rebuildMaps(): void {
    this.mapTable.clearChildren();
    this.mapTable.marginRight(12);

    const graphics = Core.graphics;
    const maxwidth = graphics != null ? Math.max(Math.floor(graphics.width / 230), 1) : 4;
    const mapsize = 200;
    let noMapsShown = true;

    // Java: showCustom → customMaps(), showBuiltIn → defaultMaps(), distinct,
    // then prioritizeCustom ? customs-first : plainName sort
    let mapList: GameMap[] = [];
    if (this.showCustom) mapList = mapList.concat(maps.customMaps());
    if (this.showBuiltIn) mapList = mapList.concat(defaultMapsJava());
    mapList = [...new Set(mapList)];
    if (this.prioritizeCustom) {
      mapList = [
        ...mapList.filter((m) => m.custom).sort((a, b) => a.plainName().localeCompare(b.plainName())),
        ...mapList.filter((m) => !m.custom).sort((a, b) => a.plainName().localeCompare(b.plainName())),
      ];
    } else {
      mapList.sort((a, b) => a.plainName().localeCompare(b.plainName()));
    }

    let i = 0;
    for (const map of mapList) {
      let invalid = false;
      for (const mode of this.modes) {
        invalid = invalid || !gamemodeValid(mode, { spawns: map.spawns, teams: map.teams.size });
      }
      if (invalid || (this.searchString != null
        && !map.plainName().toLowerCase().includes(this.searchString)
        && (!this.searchAuthor || !map.plainAuthor().toLowerCase().includes(this.searchString))
        && (!this.searchDescription || !map.plainDescription().toLowerCase().includes(this.searchString)))) {
        continue;
      }

      noMapsShown = false;

      if (i % maxwidth === 0) this.mapTable.row();

      const button = this.mapTable.button('', Styles.grayt as TextButtonStyle, () => this.showMap(map))
        .width(mapsize).bottom().pad(8).get();
      button.clearChildren();
      button.margin(9);
      button.bottom();

      // gamemode icons row (Java: mode<Name>Small icons at 16px, pad 4)
      button.table((t) => {
        t.left();
        for (const mode of GamemodeAll) {
          if (gamemodeHidden(mode)) continue;
          const icon = Icon.icons.get(`mode${capitalize(Gamemode[mode])}Small`);
          if (icon != null && gamemodeValid(mode, { spawns: map.spawns, teams: map.teams.size })) {
            t.add(new Image(icon)).size(16).pad(4);
          }
        }
        if (t.getChildren().length === 0) t.add().size(16).pad(4);
      }).left().row();

      const nameCell = button.add(map.name()).width(mapsize - 18).center();
      (nameCell.get() as Label).setEllipsis(true);
      button.row();
      // Java button.image() — a whiteui Image (arc Image() defaults to whiteui)
      button.add(new Image(Styles.whiteui)).growX().pad(4).color(Pal.gray);
      button.row();
      // preview + 4px gray border (Java: stack(Image, BorderImage), both fit)
      const preview = new Image(Core.atlas?.opt('nomap') ?? null, 'fit');
      const border = new BorderImage(null, 4);
      border.setScaling('fit');
      button.stack(preview, border).size(mapsize - 20);
      void maps.getPreview(map).then((pixmap) => {
        try {
          const drawable = new TextureRegionDrawable(pixmapRegion(pixmap));
          preview.setDrawable(drawable);
          border.setDrawable(drawable);
        } catch { /* GL not ready */ }
      }).catch(() => undefined); // virtual/broken map — keep the nomap placeholder
      // (Java CustomGameDialog passes displayType=false → no type label row)

      i++;
    }

    if (noMapsShown) {
      this.mapTable.add(bundleGet('maps.none', 'No maps found.'));
    }
  }

  /** MapListDialog.showMapFilters() — web subset (no mods / planet filters). */
  private showMapFilters(): void {
    const settings = appSettings();
    this.showBuiltIn = settings.getBool('editorshowbuiltinmaps', true);
    this.showCustom = settings.getBool('editorshowcustommaps', true);
    this.searchAuthor = settings.getBool('editorsearchauthor', false);
    this.searchDescription = settings.getBool('editorsearchdescription', false);
    this.prioritizeCustom = settings.getBool('editorprioritizecustom', false);

    const dialog = this.activeDialog = new BaseDialog(bundleGet('editor.filters', 'Filter Maps'), javaDialogStyle());
    dialog.addCloseButton();

    dialog.cont.table((menu) => {
      menu.table((tab) => {
        // Gamemodes
        tab.table((t) => {
          t.add(bundleGet('editor.filters.mode')).padBottom(6).row();
          t.table(Styles.button, (left) => {
            for (const mode of GamemodeAll) {
              if (gamemodeHidden(mode)) continue;
              const icon = Icon.icons.get(`mode${capitalize(Gamemode[mode])}`);
              if (icon == null) continue;
              left.button(icon, Styles.emptyTogglei, () => {
                if (this.modes.has(mode)) this.modes.delete(mode);
                else this.modes.add(mode);
                this.rebuildMaps();
              }).left().size(60).checked(this.modes.has(mode))
                .tooltip(bundleGet(`mode.${Gamemode[mode]}.name`));
            }
          });
        }).expandX().pad(5);
        // Priorities (web subset: custom priority only — no modded maps)
        tab.table((t) => {
          t.add(bundleGet('editor.filters.priorities')).padBottom(6).row();
          t.table(Styles.button, (right) => {
            right.button(Icon.players ?? null, Styles.emptyTogglei, () => {
              this.prioritizeCustom = !this.prioritizeCustom;
              settings.putBool('editorprioritizecustom', this.prioritizeCustom);
              this.rebuildMaps();
            }).size(60).checked(this.showCustom && this.prioritizeCustom)
              .tooltip(bundleGet('editor.filters.prioritizecustom'))
              .disabled(!this.showCustom);
          });
        }).expandX().pad(5);
      }).padBottom(10);
      menu.row();

      menu.add(bundleGet('editor.filters.type')).width(120).left().row();
      menu.table(Styles.button, (t) => {
        t.button(bundleGet('custom'), Styles.flatTogglet as TextButtonStyle, () => {
          this.showCustom = !this.showCustom;
          settings.putBool('editorshowcustommaps', this.showCustom);
          if (!this.showCustom) {
            this.prioritizeCustom = false;
            settings.putBool('editorprioritizecustom', false);
          }
          this.rebuildMaps();
        }).size(150, 60).checked(this.showCustom);
        t.button(bundleGet('builtin'), Styles.flatTogglet as TextButtonStyle, () => {
          this.showBuiltIn = !this.showBuiltIn;
          settings.putBool('editorshowbuiltinmaps', this.showBuiltIn);
          this.rebuildMaps();
        }).size(150, 60).checked(this.showBuiltIn);
      }).padBottom(10);
      menu.row();

      menu.add(bundleGet('editor.filters.search')).width(120).left().row();
      menu.table(Styles.button, (t) => {
        t.button(bundleGet('editor.filters.author'), Styles.flatTogglet as TextButtonStyle, () => {
          this.searchAuthor = !this.searchAuthor;
          settings.putBool('editorsearchauthor', this.searchAuthor);
          this.rebuildMaps();
        }).size(150, 60).checked(this.searchAuthor);
        t.button(bundleGet('editor.filters.description'), Styles.flatTogglet as TextButtonStyle, () => {
          this.searchDescription = !this.searchDescription;
          settings.putBool('editorsearchdescription', this.searchDescription);
          this.rebuildMaps();
        }).size(150, 60).checked(this.searchDescription);
      });
    });

    dialog.hidden(() => {
      if (this.activeDialog === dialog) this.activeDialog = null;
    });
    dialog.show();
  }

  private showMap(map: GameMap): void {
    // Java: a single MapPlayDialog instance; show(map) rebuilds its content
    mapPlayDialog().showMap(map, (mode) => {
      this.selectedGamemode = mode;
    });
  }
}

let customDialogInstance: CustomGameDialogImpl | null = null;

export function customGameDialog(): BaseDialog {
  if (customDialogInstance == null) customDialogInstance = new CustomGameDialogImpl();
  return customDialogInstance;
}

/**
 * MapPlayDialog — single instance (Java pattern: one dialog, `show(map)`
 * replaces the title text and rebuilds every content table, so no stale
 * labels from a previously shown map can remain). Layout is the Java 1:1
 * port: "Gamemode:" label (colspan 2) over a Tex.button 2-column grid of
 * 140x54 flatToggleMenut buttons + "?" (50px, fillY) beside it; "@customize"
 * opens the rules dialog (CustomRulesDialog-lite — see
 * showSimplifiedRulesDialog); 250px BorderImage(3) preview; high-score label;
 * Back + Play buttons.
 */
class MapPlayDialogImpl extends BaseDialog {
  private selectedGamemode = Gamemode.survival;
  private rules = new GameRules();
  private lastMap: GameMap | null = null;
  private onModeSelected: ((mode: Gamemode) => void) | null = null;

  constructor() {
    super('', javaDialogStyle());
    this.setFillParent(false);
    this.addCloseListener(); // back/escape — registered once; content rebuilt per show

    // Java onResize: re-show the last map, restoring the edited rules
    this.resized(() => {
      if (this.lastMap != null) {
        const rules = this.rules;
        this.rebuild(this.lastMap);
        this.rules = rules;
      }
    });
  }

  /** MapPlayDialog.show(map) — rebuilds the whole dialog for this map. */
  showMap(map: GameMap, onModeSelected?: (mode: Gamemode) => void): void {
    this.lastMap = map;
    if (onModeSelected != null) this.onModeSelected = onModeSelected;
    this.rebuild(map);

    this.pack();
    this.centerWindow();
    this.show();
  }

  private rebuild(map: GameMap): void {
    // title is replaced (never stacked on a stale dialog)
    this.title.setText(map.name());
    this.cont.clearChildren();
    this.buttons.clearChildren();

    const valid = (mode: Gamemode): boolean =>
      gamemodeValid(mode, { spawns: map.spawns, teams: map.teams.size });

    // reset to any valid mode after switching to attack (one must exist)
    if (!valid(this.selectedGamemode)) {
      this.selectedGamemode = GamemodeAll.find(valid) ?? Gamemode.survival;
    }
    this.rules = map.applyRules(this.selectedGamemode);

    // ---- gamemode selection (Java 1:1) ----
    const selmode = new Table();
    selmode.add(bundleGet('level.mode')).colspan(2);
    selmode.row();

    selmode.table(Styles.button, (modes) => {
      let i = 0;
      for (const mode of GamemodeAll) {
        if (gamemodeHidden(mode)) continue;
        modes.button(gamemodeName(mode), Styles.flatToggleMenut as TextButtonStyle, () => {
          this.selectedGamemode = mode;
          this.rules = map.applyRules(mode);
          this.onModeSelected?.(mode);
        }).update((b) => b.setChecked(this.selectedGamemode === mode))
          .size(140, 54)
          .disabled(!valid(mode));
        if (i++ % 2 === 1) modes.row();
      }
    });

    selmode.button('?', Styles.defaultt as TextButtonStyle, () => this.displayGameModeHelp())
      .width(50).fillY().padLeft(18);

    this.cont.add(selmode);
    this.cont.row();

    // ---- rules (Java: "@customize" opens CustomRulesDialog on the live rules) ----
    javaTextIconButton(this.cont, bundleGet('customize'), Icon.settings, Styles.defaultt as TextButtonStyle, () => {
      showSimplifiedRulesDialog(this.rules).show();
    }).height(50).width(230);
    this.cont.row();

    // ---- map preview (Java: new BorderImage(map.safeTexture(), 3f), Scaling.fit) ----
    const preview = new BorderImage(Core.atlas?.opt('nomap') ?? null, 3);
    this.cont.add(preview).size(250).get().setScaling('fit');
    void maps.getPreview(map).then((pixmap) => {
      try {
        preview.setDrawable(new TextureRegionDrawable(pixmapRegion(pixmap)));
      } catch { /* GL not ready */ }
    }).catch(() => undefined); // virtual/broken map — keep the nomap placeholder

    // only maps with survival are valid for high scores (Java: always shown)
    if (valid(Gamemode.survival)) {
      this.cont.row();
      this.cont.label(() => bundleFormat('level.highscore', [mapHighScore(map)])).pad(3);
    }

    // ---- buttons (Java: addCloseButton() then Play) ----
    this.buttons.defaults().size(210, 64).pad(3);
    javaTextIconButton(this.buttons, bundleGet('back'), Icon.left, Styles.defaultt as TextButtonStyle, () => this.hide())
      .size(210, 64);
    javaTextIconButton(this.buttons, bundleGet('play'), Icon.play, Styles.defaultt as TextButtonStyle, () => {
      this.hide();
      UI.custom.hide();
      void startGame(map, { rules: this.rules, mode: this.selectedGamemode });
    }).size(210, 64);
  }

  /** MapPlayDialog.displayGameModeHelp(). */
  private displayGameModeHelp(): void {
    const d = new BaseDialog(bundleGet('mode.help.title', 'Description of modes'), javaDialogStyle());
    d.setFillParent(false);

    const table = new Table();
    table.defaults().pad(1);
    for (const mode of GamemodeAll) {
      if (gamemodeHidden(mode)) continue;
      const desc = bundleGet(`mode.${Gamemode[mode]}.description`, '');
      labelStyle(table.labelWrap(`[accent]${gamemodeName(mode)}:[] [lightgray]${desc}[]`).width(400), Styles.outlineLabel);
      table.row();
    }

    const pane = new ScrollPane(table);
    pane.setFadeScrollBars(false);
    d.cont.add(pane);
    d.buttons.button(bundleGet('ok'), Styles.defaultt as TextButtonStyle, () => d.hide()).size(110, 50).pad(10);
    d.show();
  }
}

let mapPlayDialogInstance: MapPlayDialogImpl | null = null;

/** The singleton MapPlayDialog (ui.custom's play dialog). */
export function mapPlayDialog(): MapPlayDialogImpl {
  if (mapPlayDialogInstance == null) mapPlayDialogInstance = new MapPlayDialogImpl();
  return mapPlayDialogInstance;
}

// ---------------------------------------------------------------------------
// LoadDialog (save slots)
// ---------------------------------------------------------------------------

interface SaveSlotInfo {
  fi: Fi;
  meta: SaveMeta;
  autosave: boolean;
}

async function listSaves(): Promise<SaveSlotInfo[]> {
  const dir = Vars.saveDirectory;
  const out: SaveSlotInfo[] = [];
  let children: Fi[];
  try {
    if (!(await dir.exists())) return out;
    children = await dir.list();
  } catch {
    return out; // local storage unavailable (no IndexedDB / private mode)
  }
  for (const fi of children) {
    if (!fi.extEquals('msav')) continue;
    if (fi.name().includes('-backup')) continue;
    try {
      const meta = await SaveIO.loadMeta(fi);
      out.push({ fi, meta, autosave: false });
    } catch { /* not a save */ }
  }
  out.sort((a, b) => b.meta.saved - a.meta.saved);
  return out;
}

class LoadDialogImpl extends BaseDialog {
  private readonly slots = new Table();
  private searchString: string | null = null;
  private readonly hiddenModes = new Set<Gamemode>();

  constructor() {
    super(bundleGet('loadgame'), javaDialogStyle());
    this.setup();
    this.shown(() => this.setup());
    this.resized(() => this.setup()); // Java onResize(this::setup)
    this.addCloseButton();
    this.addSetup();
  }

  private setup(): void {
    this.cont.clearChildren();
    this.slots.clearChildren();
    const pane = new ScrollPane(this.slots);

    void this.rebuild();

    const search = new Table();
    search.add(new Image(Icon.zoom ?? null));
    const field = new TextField('');
    field.changed(() => {
      const text = field.getText().trim().toLowerCase();
      this.searchString = text.length > 0 ? text : null;
      void this.rebuild();
    });
    field.setMaxLength(50);
    field.setMessageText(bundleGet('save.search', 'search'));
    search.add(field).growX();

    // gamemode filter icons (icon font "mode<Name>" glyphs)
    for (const mode of GamemodeAll) {
      if (gamemodeHidden(mode)) continue;
      const iconName = `mode${capitalize(Gamemode[mode])}`;
      const icon = Icon.icons.get(iconName) ?? (mode === Gamemode.sandbox ? Icon.terrain : null);
      if (icon == null) continue;
      const btn = new ImageButton(icon, Styles.emptyTogglei);
      btn.clicked(() => {
        if (this.hiddenModes.has(mode)) this.hiddenModes.delete(mode);
        else this.hiddenModes.add(mode);
        btn.setChecked(!this.hiddenModes.has(mode));
        void this.rebuild();
      });
      btn.setChecked(!this.hiddenModes.has(mode));
      btn.tooltipText = bundleGet(`mode.${Gamemode[mode]}.name`);
      search.add(btn).size(60).padLeft(-12);
    }

    pane.setFadeScrollBars(false);
    pane.setScrollingDisabled(true, false);

    this.cont.add(search).growX();
    this.cont.row();
    this.cont.add(pane).growY();
  }

  private async rebuild(): Promise<void> {
    this.slots.clearChildren();
    this.slots.marginRight(24).marginLeft(20);

    const saves = await listSaves();
    const graphics = Core.graphics;
    const maxwidth = graphics != null ? Math.max(Math.floor(graphics.width / 470), 1) : 1;

    let i = 0;
    let any = false;

    for (const slot of saves) {
      // Java SaveSlot.getName(): the file name without extension
      const plainName = slot.fi.nameWithoutExtension();
      if (this.searchString != null && !plainName.toLowerCase().includes(this.searchString)) continue;
      const mode = gamemodeFromRules(slot.meta.rules);
      if (this.hiddenModes.has(mode)) continue;

      any = true;

      const button = new TextButton('', Styles.grayt as TextButtonStyle);
      button.getLabel().remove();
      button.clearChildren();
      button.defaults().left();

      button.table((title) => {
        labelStyle(title.add(`[accent]${plainName}`).left().growX().width(230).wrap(), Styles.defaultLabel);
        title.table((t) => {
          t.right();
          t.defaults().size(40);

          // explicit Play button (web-port spec: name + date + Play + Delete
          // per slot; Java loads on whole-card click, kept below)
          const playBtn = new ImageButton(Icon.play ?? null, Styles.emptyi);
          playBtn.name = 'play';
          playBtn.tooltipText = bundleGet('loadgame');
          playBtn.clicked(() => this.runLoadSave(slot));
          t.add(playBtn).right();

          const autosaveBtn = new ImageButton(Icon.save ?? null, Styles.emptyTogglei);
          autosaveBtn.setChecked(slot.autosave);
          autosaveBtn.clicked(() => {
            slot.autosave = !slot.autosave;
            autosaveBtn.setChecked(slot.autosave);
          });
          t.add(autosaveBtn).right();

          const delBtn = new ImageButton(Icon.trash ?? null, Styles.emptyi);
          delBtn.name = 'delete';
          delBtn.clicked(() => {
            showConfirmDialog(bundleGet('confirm'), bundleGet('save.delete.confirm'), () => {
              // Java SaveSlot.delete(): the file and its -backup sibling
              void slot.fi.delete()
                .then(() => SaveIO.backupFileFor(slot.fi).delete().catch(() => undefined))
                .then(() => this.rebuild());
            });
          });
          t.add(delBtn).right();

          const exportBtn = new ImageButton(Icon.export ?? null, Styles.emptyi);
          exportBtn.clicked(() => {
            void slot.fi.readBytes().then((bytes) =>
              platform.shareFile({ name: `${plainName}.${Vars.saveExtension}`, bytes }));
          });
          t.add(exportBtn).right();
        }).padRight(-10).growX();
      }).growX().colspan(2);
      button.row();

      const previewImage = new Image(Core.atlas?.opt('nomap') ?? null, 'fit');
      button.left().add(previewImage).left().size(160).padRight(6);

      button.table((meta) => {
        meta.left().top();
        meta.defaults().padBottom(-2).left().width(290);
        const color = '[lightgray]';
        meta.row();
        meta.add(bundleFormat('save.map', [color + (slot.meta.mapName || bundleGet('unknown'))])).wrap().left();
        meta.row();
        meta.add(`${gamemodeName(mode)} / ${color} ${bundleFormat('save.wave', [color + slot.meta.wave])}`).wrap().left();
        meta.row();
        meta.add(bundleFormat('save.autosave', [color + bundleGet(slot.autosave ? 'on' : 'off')])).wrap().left();
        meta.row();
        meta.add(bundleFormat('save.playtime', [color + formatMillis(slot.meta.playtime)])).wrap().left();
        meta.row();
        meta.add(color + new Date(slot.meta.saved).toLocaleString()).wrap().left();
        meta.row();
      }).left().growX().width(250);

      button.clicked(() => {
        // Java: "if(!button.childrenPressed()) runLoadSave(slot)"
        if (childrenPressed(button)) return;
        this.runLoadSave(slot);
      });
      button.name = 'save-slot';
      this.slots.add(button).uniformX().fillX().pad(4).padRight(8).margin(10);

      if (++i % maxwidth === 0) this.slots.row();
    }

    if (!any) {
      this.slots.add(bundleGet('save.none', 'No saves found.'));
    }
    this.slots.pack();
    // re-pack the dialog: the slots were added asynchronously (listSaves), so
    // the pane's pref width changed after the show-time pack — without this,
    // the pane keeps its empty-list width (Java's synchronous setup +
    // Dialog.show pack do this implicitly)
    this.pack();
  }

  /** LoadDialog.runLoadSave: hide both dialogs, load the slot, corrupted fallback. */
  private runLoadSave(slot: SaveSlotInfo): void {
    this.hide();
    UI.paused.hide();
    void (async () => {
      // Java SaveIO.load(is, context) opens with logic.reset() — our
      // SaveIO.loadBytes only state.reset()s, so clear the entities/world
      // here for the same semantics (dynamic import: logic → inputhandler →
      // this module would be a static cycle, same as game.ts).
      const { logic } = await import('@/game/mindustry/game/logic');
      logic.reset();
      await loadSave(slot.fi);
    })().catch((e: unknown) => {
      console.error('[load]', e);
      UI.showInfo(bundleGet('save.corrupted', 'Corrupted save.'));
    });
  }

  private addSetup(): void {
    this.buttons.add(buttonOf(bundleGet('save.import'), Icon.add, Styles.defaultt as TextButtonStyle, 30, () => {
      platform.showFileChooser({
        filters: ['.msav'],
        multiple: true,
        onSelect: (file: File) => {
          void (async () => {
            try {
              const bytes = new Uint8Array(await file.arrayBuffer());
              await SaveIO.getMetaFromBytes(bytes); // validates
              const name = file.name.replace(/\.[^.]+$/, '');
              const dest = Vars.saveDirectory.child(`${name || 'imported'}.${Vars.saveExtension}`);
              await dest.writeBytes(bytes);
              await this.rebuild();
            } catch (e) {
              console.error('[save-import]', e);
              UI.showInfo(bundleGet('save.import.invalid', 'Invalid save.'));
            }
          })();
        },
      });
    })).fillX().margin(10);
  }
}

let loadDialogInstance: LoadDialogImpl | null = null;

export function loadDialog(): BaseDialog {
  if (loadDialogInstance == null) loadDialogInstance = new LoadDialogImpl();
  return loadDialogInstance;
}

// ---------------------------------------------------------------------------
// SaveDialog — Java SaveDialog extends LoadDialog (slots + "@save.new")
// ---------------------------------------------------------------------------

/**
 * Java Saves.addSave(name): saveDirectory.child(name + "." + saveExtension).
 * The name is user text — path separators are stripped so a slot can never
 * escape the saves/ prefix; empty names fall back to a timestamp slot.
 */
function saveFileFor(name: string): Fi {
  const clean = name.replace(/[\\/]/g, '').trim().slice(0, 30);
  return Vars.saveDirectory.child(`${clean.length > 0 ? clean : Date.now()}.${Vars.saveExtension}`);
}

class SaveDialogImpl extends BaseDialog {
  private readonly slots = new Table();
  private readonly nameField = new TextField('');
  /** In-dialog save status ("@saving" while writing, "@savefail" + reason on error — never a browser alert). */
  private status: Label | null = null;

  constructor() {
    super(bundleGet('savegame'), javaDialogStyle());
    this.addCloseButton();
    // Java SaveDialog: "if(state.isMenu() && isShown()) hide()"
    this.update(() => {
      if (state.isMenu && this.isShown()) this.hide();
    });
    this.shown(() => this.setup());
    this.setup();
  }

  /** LoadDialog.setup() with the new-save row carrying the name field + Save button. */
  private setup(): void {
    this.cont.clearChildren();

    // Java "@save.new" asks for a name via ui.showTextInput("@save", "@save.newslot",
    // 30, "", ...) and then saves — inlined here as a name field + Save button
    // (web-port spec), defaulting to the current map name.
    const row = new Table();
    this.nameField.setText(state.map.name);
    this.nameField.setMaxLength(30);
    this.nameField.setMessageText(bundleGet('save.newslot'));
    row.add(this.nameField).growX().padRight(8);
    row.button(bundleGet('save'), () => {
      void this.saveTo(saveFileFor(this.nameField.getText()));
    }).size(130, 54);
    this.cont.add(row).fillX().padBottom(8);
    this.cont.row();

    // in-dialog status line (Java shows "@saving" via the ui.loadfrag overlay)
    this.status = new Label('', Styles.defaultLabel);
    this.status.name = 'save-status';
    this.cont.add(this.status).growX().padBottom(4).wrap();
    this.cont.row();

    // existing slots — click = overwrite after confirm (Java modifyButton)
    const pane = new ScrollPane(this.slots);
    pane.setFadeScrollBars(false);
    this.cont.add(pane).grow();

    void this.rebuild();
  }

  /** Shows a status/error line inside the dialog (task spec: in-dialog error label, never alert). */
  private setStatus(text: string, error = false): void {
    const label = this.status;
    if (label == null) return;
    label.setText(text);
    label.color.setHex(error ? '#ff8a8a' : '#ffd37f');
    this.pack();
  }

  /** SaveDialog.save(slot): SaveIO.save with "@saving"/"@savefail" feedback. */
  private async saveTo(fi: Fi): Promise<void> {
    this.setStatus(bundleGet('saving', 'Saving...'));
    try {
      await SaveIO.save(fi);
      this.setStatus('');
      UI.showInfoFade(bundleGet('editor.saved', 'Saved!'));
      this.hide();
    } catch (e) {
      console.error('[save]', e);
      const reason = e instanceof Error ? e.message : String(e);
      this.setStatus(`${bundleGet('savefail', 'Failed to save game!')} ${reason}`, true);
    }
  }

  private async rebuild(): Promise<void> {
    this.slots.clearChildren();
    const saves = await listSaves();
    for (const slot of saves) {
      const button = new TextButton('', Styles.grayt as TextButtonStyle);
      button.getLabel().remove();
      button.clearChildren();
      button.defaults().left();
      button.add(`[accent]${slot.fi.nameWithoutExtension()}`).left().growX().width(230);
      button.row();
      button.add(`[lightgray]${bundleFormat('save.wave', [slot.meta.wave])} / ${new Date(slot.meta.saved).toLocaleString()}`).left();
      button.clicked(() => {
        // Java: "if(button.childrenPressed()) return;" + showConfirm(
        // "@overwrite", "@save.overwrite", () -> save(slot))
        if (childrenPressed(button)) return;
        showConfirmDialog(bundleGet('overwrite'), bundleGet('save.overwrite'), () => {
          void this.saveTo(slot.fi);
        });
      });
      button.name = 'save-slot';
      this.slots.add(button).fillX().pad(4).margin(10).row();
    }

    if (saves.length === 0) {
      this.slots.add(bundleGet('save.none'));
    }
    this.slots.pack();
    this.pack(); // async slot list → re-pack (see LoadDialogImpl.rebuild)
  }
}

let saveDialogInstance: SaveDialogImpl | null = null;

/** The singleton SaveDialog (PausedDialog.save). */
export function saveDialog(): BaseDialog {
  if (saveDialogInstance == null) saveDialogInstance = new SaveDialogImpl();
  return saveDialogInstance;
}

// ---------------------------------------------------------------------------
// PausedDialog
// ---------------------------------------------------------------------------

/**
 * Java PausedDialog.java L72 `state.rules.sector.preset.description` — the
 * current campaign sector's preset description (UnlockableContent ctor L91
 * bundle key "sector.<name>.description"), or null for numbered sectors /
 * non-campaign games (showObjective gate, L72).
 */
function currentSectorPresetDescription(): string | null {
  const key = parseSectorKey(state.rules.sector);
  if (key === null) return null;
  const preset = (content.byType(ContentType.sector) as SectorPreset[])
    .find((p) => p.planet !== null && p.planet.name === key.planet && p.sector === key.id) ?? null;
  return preset !== null ? preset.description : null;
}

class PausedDialogImpl extends BaseDialog {
  constructor() {
    super(bundleGet('menu'), javaDialogStyle());

    // Java PausedDialog ctor: the dialog table is rebuilt as
    // title row + stack(cont, sandbox rules-book overlay) — NO buttons row
    // (the buttons table from the Dialog ctor is discarded).
    this.clearChildren();
    this.add(this.titleTable).growX().row();
    this.stack(this.cont, (() => {
      const overlay = new Table();
      overlay.bottom().left();
      overlay.button(Icon.book ?? null, Styles.defaulti, () => {
        // Java: rulesDialog.show(state.rules.copy()); applied on hide
        const toEdit = state.rules.copy();
        const rulesDialog = showSimplifiedRulesDialog(toEdit);
        rulesDialog.hidden(() => {
          state.rules = toEdit;
        });
        rulesDialog.show();
      }).size(70).tooltip(bundleGet('customize'));
      // Java: visible when allowEditRules && (server || !net.active())
      overlay.setVisible(() => state.rules.allowEditRules);
      return overlay;
    })()).grow().row();

    this.shown(() => {
      // Java BaseDialog.show: "if(shouldPause && state.isPlaying()) state.set(State.paused)"
      if (state.isPlaying) state.set(State.paused);
      this.rebuild();
    });
    this.hidden(() => {
      // Java BaseDialog.hideBegin: "if(shouldPause && state.isPaused()) state.set(State.playing)"
      if (state.isPaused) state.set(State.playing);
    });

    this.addCloseListener();
  }

  /** PausedDialog.rebuild() — the desktop (non-mobile) menu, Java L60-113. */
  private rebuild(): void {
    this.cont.clearChildren();
    this.update(() => {
      if (state.isMenu && this.isShown()) this.hide();
    });

    // Java L69-70 (steam checkbox L61-67 is steam-only — never on this port).
    const dw = 220;
    this.cont.defaults().width(dw).height(55).pad(5);

    // Java L72-80: the campaign row — @objective + @abandon. The negative
    // padTop(-60) collapses the row to ZERO height and raises the buttons
    // 60px into the title band (arc Table layout: rowHeight = prefHeight +
    // padTop + padBottom = 55 - 60 + 5 = 0); an invisible cell keeps its
    // layout space in arc, so the non-campaign abandon row also renders
    // nothing (0-height). Abandon colspan/width depend on showObjective
    // (L79) and it is disabled while gameOver (L80; Java also gates
    // net.client(), never true on this port).
    const showObjective = currentSectorPresetDescription() !== null;

    if (showObjective) {
      // Java L74-76: Icon.info → ui.fullText.show("@objective", description)
      // (the "oh dear" fallback is Java's own dead branch).
      javaTextIconButton(this.cont, bundleGet('objective'), Icon.info, Styles.defaultt as TextButtonStyle, () => {
        showFullText(bundleGet('objective'), currentSectorPresetDescription() ?? 'oh dear');
      }).padTop(-60);
    }
    // Java L78-80: Icon.cancel → ui.planet.abandonSectorConfirm(sector, this::hide)
    javaTextIconButton(this.cont, bundleGet('abandon'), Icon.cancel, Styles.defaultt as TextButtonStyle, () => {
      this.abandonSectorConfirm();
    }).padTop(-60)
      .colspan(showObjective ? 1 : 2).width(showObjective ? dw : dw * 2 + 10)
      .disabled(() => state.gameOver)
      .visible(() => state.rules.sector != null).row();

    // Java L82-83.
    javaTextIconButton(this.cont, bundleGet('back'), Icon.left, Styles.defaultt as TextButtonStyle, () => this.hide())
      .name('back');
    javaTextIconButton(this.cont, bundleGet('settings'), Icon.settings, Styles.defaultt as TextButtonStyle, () => UI.settings.show())
      .name('settings');

    if (!state.isCampaign && !state.isEditor) {
      // Java L85-89.
      this.cont.row();
      javaTextIconButton(this.cont, bundleGet('savegame'), Icon.save, Styles.defaultt as TextButtonStyle, () => {
        saveDialog().show();
      }).name('save');
      // Java: .disabled(b -> net.active()) — net is never active in-game on
      // this port (the join proxy connects from the menu), so the button is
      // always enabled.
      javaTextIconButton(this.cont, bundleGet('loadgame'), Icon.upload, Styles.defaultt as TextButtonStyle, () => UI.loadGame.show())
        .name('load');

      // restart (Java has "@hostserver" here — Host Multiplayer Game, colspan
      // 2, width dw*2+10; the web port cannot host, so the task-listed
      // restart button takes its exact slot, replaying the map with the
      // current rules)
      this.cont.row();
      javaTextIconButton(this.cont, bundleGet('restart', 'Restart'), Icon.play, Styles.defaultt as TextButtonStyle, () => {
        this.restartGame();
      }).colspan(2).width(dw * 2 + 10).name('restart');
    } else if (state.isCampaign) {
      // Campaign: Java desktop shows NO save/load row here. The Research +
      // Planet Map buttons are the port's documented deviation (W13-D2 D1 —
      // desktop tutorial research access; they come from Java's MOBILE
      // branch L135-143) — placed in the save/load row's geometry (two
      // 220-wide buttons side by side). Behavior is 1:1: research shows
      // WITHOUT hiding the pause menu (L136 ui.research::show), planet map
      // hides first (L140-143 hide(); ui.planet.show()).
      this.cont.row();
      javaTextIconButton(this.cont, bundleGet('research'), Icon.tree, Styles.defaultt as TextButtonStyle, () => {
        UI.research.show();
      }).name('research');
      javaTextIconButton(this.cont, bundleGet('planetmap'), Icon.map, Styles.defaultt as TextButtonStyle, () => {
        this.hide();
        UI.campaign.show();
      }).name('planetmap');
    }

    // Java L110-112: quit — colspan(2).width(dw+10); the text updates to
    // "@save.quit" when the current save slot is an autosave (Java
    // control.saves.getCurrent()). The port has no current-save-slot
    // tracking (documented gap — see dialogs-gameover.ts header), so the
    // label stays "@quit" (Java's else-branch, what campaign + fresh
    // custom games show in vanilla).
    this.cont.row();
    javaTextIconButton(this.cont, bundleGet('quit'), Icon.exit, Styles.defaultt as TextButtonStyle, () => {
      this.showQuitConfirm();
    }).colspan(2).width(dw + 10).name('quit');
  }

  /**
   * Java PlanetDialog.abandonSectorConfirm(state.rules.sector, this::hide)
   * (PlanetDialog.java L1149-1171, invoked from PausedDialog.java L78):
   * confirm → hide the pause menu (the listener) → the played sector's cores
   * self-destruct 7 ticks later ("force game over in a more dramatic
   * fashion") → the GameOverEvent chain (explosions + GameOverDialog
   * "@sector.lost"; research.bankOnRunEnd's gameOver branch removes the
   * sector bank + base flag on run end). The not-being-played branch clears
   * the sector's banked items + base flag (Java: info.items.clear() +
   * hasCore = false + saveInfo; wasCaptured is NOT touched) — unreachable
   * from the pause menu (abandon is only visible for the live sector) but
   * ported for fidelity. Java's ui.showConfirm(text, confirmed) overload
   * uses title "@confirm" (UI.java L574-576).
   */
  private abandonSectorConfirm(): void {
    showConfirmDialog(bundleGet('confirm'), bundleGet('sector.abandon.confirm'), () => {
      this.hide(); // Java: listener.run() — PausedDialog passes this::hide

      const key = parseSectorKey(state.rules.sector);
      const isBeingPlayed = key !== null && state.isGame
        && `${key.planet}-${key.id}` === state.rules.sector;
      if (isBeingPlayed && key !== null) {
        // Java: hide() — the planet dialog (not shown from the pause menu;
        // hide() is a no-op when not shown). It re-selects/rebuilds itself
        // on next show (setup() on shown) — Java updateSelected/rebuildList.
        UI.campaign.hide();
        // Java Time.runTask(7f, ...): kill every player-team core (copied —
        // killing mutates the live cores array). bankOnRunEnd's gameOver
        // branch (research.ts) removes the bank + base flag at run end,
        // exactly like a lost run.
        Time.runTask(7, () => {
          for (const core of [...state.rules.defaultTeam.cores()] as Building[]) {
            core.kill();
          }
        });
      } else if (key !== null) {
        appSettings().remove(`sector-items-${key.planet}-${key.id}`);
        appSettings().remove(`sector-base-${key.planet}-${key.id}`);
      }
    });
  }

  /** Restarts the current map with the current rules (same path as GameOverDialog). */
  private restartGame(): void {
    this.hide();
    const rules = state.rules;
    const map = maps.byName(state.map.name);
    void (async () => {
      // logic.reset() first so no entities leak from the abandoned run into
      // the restarted one (startGame only state.reset()s; see runLoadSave)
      const { logic } = await import('@/game/mindustry/game/logic');
      logic.reset();
      await startGame(map, { rules, mode: gamemodeFromRules(rules) });
    })();
  }

  /** PausedDialog.showQuitConfirm(). */
  private showQuitConfirm(): void {
    const quit = (): void => {
      this.hide();
      // Java runExitSave tail: logic.reset() — clears entities + world +
      // state → menu, then the menu music/HUD switch (game.ts quitToMenu:
      // hideAll + hideHUD + state.reset + playMenuMusic; its state.reset is
      // idempotent after logic.reset). UI.showMenu() makes the menu switch
      // explicit — the idempotent state.set(State.menu).
      void (async () => {
        const { logic } = await import('@/game/mindustry/game/logic');
        logic.reset();
        await quitToMenu();
        UI.showMenu();
      })();
    };
    showConfirmDialog(bundleGet('confirm'), bundleGet('quit.confirm'), quit);
  }
}

let pausedDialogInstance: PausedDialogImpl | null = null;

export function pausedDialog(): BaseDialog {
  if (pausedDialogInstance == null) pausedDialogInstance = new PausedDialogImpl();
  return pausedDialogInstance;
}

/**
 * The in-game ESC entry point (desktop Mindustry binding). Raw ESC taps are
 * already routed here by the HUD fragment (hud.ts `menu/pause button` table:
 * `input.keyTap(KeyCode.escape) && !hasDialog() && !hasField() &&
 * state.isPlaying → UI.paused.show()`); inputhandler.ts consumes ESC only to
 * cancel placement/breaking/command mode. If the HUD route is ever removed,
 * the one-line wiring for inputhandler.ts is:
 *   `if (input.keyTap(KeyCode.escape) && !(scene?.hasDialog() ?? false)) showPauseMenu();`
 */
export function showPauseMenu(): void {
  pausedDialog().show();
}

/** ESC toggle behavior: shown → hide (resume), hidden → show (pause). */
export function togglePauseMenu(): void {
  pausedDialog().toggle();
}

// ---------------------------------------------------------------------------
// GameOverDialog — moved to dialogs-gameover.ts (W10-F7): full GameOverDialog
// port (campaign "sector.lost" title + Continue button, @highscore row,
// Java button set) + the Control-side GameOverEvent chain
// (Effect.shake + Time.run(3s) → show) that was missing here.
// Re-exported so `import { gameOverDialog } from './dialogs'` (ui.ts
// UI.restart) keeps working.
// ---------------------------------------------------------------------------

export { gameOverDialog, showGameOver } from './dialogs-gameover';

// ---------------------------------------------------------------------------
// JoinDialog (proxy configuration)
// ---------------------------------------------------------------------------

const TRANSPORTS: { id: ProxyTransport; label: string }[] = [
  { id: 'websocket', label: 'WebSocket' },
  { id: 'webtransport', label: 'WebTransport' },
  { id: 'http-poll', label: 'HTTP Poll' },
];

class JoinDialogImpl extends BaseDialog {
  private readonly status = new Label('', Styles.outlineLabel);

  constructor() {
    super(bundleGet('joingame'), javaDialogStyle());
    // Java JoinDialog ctor: makeButtonOverlay() — the content scrolls under
    // the bottom buttons row.
    this.makeButtonOverlay();
    this.addCloseButton();
    this.shown(() => this.setup());
  }

  private setup(): void {
    this.cont.clearChildren();
    this.buttons.clearChildren();

    const settings = appSettings();
    // player name (Java JoinDialog: "@name" field persisted to settings 'name')
    const name = new TextField(settings.getString('name', ''));
    name.setMaxLength(Vars.maxNameLength);
    name.changed(() => {
      Vars.name = name.getText();
      settings.putString('name', name.getText()); // Java JoinDialog: Core.settings.put("name", text)
    });

    const proxyUrl = new TextField(settings.getString('proxyUrl', DEFAULT_PROXY_URL));
    const host = new TextField(settings.getString('ip', ''));
    const portField = new TextField(String(settings.getInt('port', Vars.defaultServerPort)));
    portField.setFilter({
      acceptChar(_f: TextField, c: string): boolean { return c >= '0' && c <= '9'; },
    });
    proxyUrl.setMaxLength(200);
    host.setMaxLength(100);
    portField.setMaxLength(5);

    let transport: ProxyTransport = 'websocket';
    const transportGroup = new ButtonGroup<TextButton>();

    this.cont.add(bundleGet('name')).padRight(5).left();
    this.cont.add(name).size(320, 54);
    this.cont.row();
    this.cont.add(bundleGet('joingame.ip')).padRight(5).left();
    this.cont.add(host).size(320, 54);
    this.cont.row();
    this.cont.add(bundleGet('server.port')).padRight(5).left();
    this.cont.add(portField).size(320, 54);
    this.cont.row();
    this.cont.add('[lightgray]Proxy URL[]').padRight(5).left();
    this.cont.add(proxyUrl).size(320, 54);
    this.cont.row();

    const transportTable = new Table();
    transportTable.add('[lightgray]Transport[]').padRight(8);
    for (const t of TRANSPORTS) {
      const button = new TextButton(t.label, Styles.flatTogglet as TextButtonStyle);
      button.clicked(() => {
        transport = t.id;
      });
      button.setChecked(t.id === 'websocket');
      // size to the label (fixed 110 clipped 'WebSocket'/'WebTransport' and
      // the overflowing text overlapped the neighboring button); Java has no
      // equivalent row — this is the web-proxy adaptation
      const labelW = Math.ceil(defFont().getWidth(t.label));
      transportTable.add(button).size(Math.max(110, labelW + 30), 46).pad(2);
      transportGroup.add(button);
    }
    this.cont.add(transportTable).colspan(2).padTop(6);
    this.cont.row();

    this.cont.add(this.status).colspan(2).padTop(8);

    const readConfig = (): { proxyUrl: string; host: string; port: number; transport: ProxyTransport; timeoutMs: number } => ({
      proxyUrl: proxyUrl.getText().trim() || DEFAULT_PROXY_URL,
      host: host.getText().trim(),
      port: parseInt(portField.getText(), 10) || Vars.defaultServerPort,
      transport,
      timeoutMs: 5000,
    });

    // Java button row: [60 spacer][growX][Back 210x64][action][growX]["?" 60x64]
    // (proxy adaptation: "Connect" replaces "@server.add"; the "?" shows
    // "@join.info"; no left 60 spacer — no steam info button column)
    this.buttons.add().growX();
    javaTextIconButton(this.buttons, bundleGet('back'), Icon.left, Styles.defaultt as TextButtonStyle, () => this.hide())
      .size(210, 64);
    javaTextIconButton(this.buttons, bundleGet('connect', 'Connect'), Icon.play, Styles.defaultt as TextButtonStyle, () => {
      const cfg = readConfig();
      if (cfg.host.length === 0) {
        // in-dialog error label (never alert())
        this.status.setText(`[scarlet]${bundleGet('joingame.ip')}[]`);
        return;
      }
      if (name.getText().trim().length === 0) {
        this.status.setText(`[scarlet]${bundleGet('noname')}[]`);
        return;
      }
      settings.putString('ip', cfg.host);
      settings.putInt('port', cfg.port);
      settings.putString('proxyUrl', cfg.proxyUrl);
      this.status.setText('[accent]' + bundleGet('connecting', 'Connecting...'));
      // real connect attempt through the net proxy (net-client.ts)
      connectProxy(cfg, (conn) => {
        this.status.setText(`[accent]${bundleGet('ok')}[] [lightgray]${cfg.host}:${cfg.port} (${conn.sessionId})[]`);
        // NOTE: switching the whole game into net-client mode is a later
        // wave; the session is established but not yet consumed.
      }, (error) => {
        this.status.setText(`[scarlet]${error}[]`);
      });
    }).name('connect');

    javaTextIconButton(this.buttons, 'Test', Icon.refresh ?? null, Styles.defaultt as TextButtonStyle, () => {
      const cfg = readConfig();
      this.status.setText('[lightgray]...[]');
      void testProxyConnection(cfg).then((result) => {
        if (result.ok) {
          this.status.setText(`[accent]OK[] [lightgray](${Math.round(result.elapsedMs)}ms)[]`);
        } else {
          this.status.setText(`[scarlet]${result.error ?? 'failed'}[]`);
        }
      });
    });

    this.buttons.add().growX();
    this.buttons.button('?', Styles.defaultt as TextButtonStyle, () => {
      UI.showInfo(bundleGet('join.info'));
    }).size(60, 64);
  }
}

let joinInstance: JoinDialogImpl | null = null;

export function joinDialog(): BaseDialog {
  if (joinInstance == null) joinInstance = new JoinDialogImpl();
  return joinInstance;
}

// unused-import guards (API parity with sibling waves)
void Dialog;
void ResetEvent;
void State;
void GameRules;
