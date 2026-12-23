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
 *   PausedDialog        — pause menu (back/settings/save/load/hostserver/quit;
 *                         shouldPause ↔ state paused/playing; sandbox rules
 *                         book overlay like Java; net.client gates — loadgame/
 *                         hostserver disabled and abandon blocked while a
 *                         join connection is live, W23-DR + W24-5 mock-aware)
 *   HostDialog           — ui.host (W24-5): the "@hostserver" target — 1:1
 *                         name/port/host form with the honest web-build
 *                         no-NetServer footer (see HostDialogImpl header)
 *   GameOverDialog      — moved to dialogs-gameover.ts (W10-F7): win/lose +
 *                        animated stat rows + Continue (campaign) / Menu
 *   JoinDialog          — 1:1 vanilla port (server cards, community list,
 *                         add/edit servers, palette, honest bridge connect —
 *                         see the JoinDialog section for browser limits)
 *
 * Every BaseDialog shell passes `Styles.defaultDialog` explicitly — the exact
 * object Java resolves via `Core.scene.getStyle(DialogStyle.class)` (see
 * javaDialogStyle()). The Database/ContentInfo dialog lives in dialogs-info.ts.
 */
import { Core } from '@/game/core';
import { Group, Align, Element } from '@/game/arc/scene/element';
import type { Scene } from '@/game/arc/scene/scene';
import { Table, Stack } from '@/game/arc/scene/table';
import type { Cell } from '@/game/arc/scene/table';
import { BaseDialog, Dialog } from '@/game/arc/scene/dialog';
import type { DialogStyle } from '@/game/arc/scene/dialog';
import {
  Label, TextButton, Image, Button, ButtonGroup, Slider, CheckBox, TextField, ScrollPane, ImageButton,
  TextButtonStyle, ImageButtonStyle,
} from '@/game/arc/scene/widgets';
import type { Drawable } from '@/game/arc/scene/drawable';
import { TextureRegionDrawable, ColorDrawable } from '@/game/arc/scene/drawable';
import { Color } from '@/game/arc/graphics/color';
import { Vec2, Scl, Mathf } from '@/game/arc/util/math';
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
import { Vars, Version, platform } from '@/game/mindustry/core/vars';
import { isPortrait } from './mobileui'; // W15-P1: MapPlayDialog preview L72 (hoisted fn — cycle-safe vs mobileui's dialogs import)
import { ResetEvent } from '@/game/mindustry/core/events';
import { maps } from '@/game/mindustry/maps/maps';
import type { GameMap } from '@/game/mindustry/maps/maps';
import { SaveIO } from '@/game/mindustry/io/saveio';
import type { SaveMeta } from '@/game/mindustry/io/saveio';
import { Team } from '@/game/mindustry/core/teams';
import { startGame, loadSave, quitToMenu, bindWorldGenerator, InvalidMapError, control } from '@/game/mindustry/core/game';
import { generateWorld } from '@/game/mindustry/gen/generators';
import type { GenOptions } from '@/game/mindustry/gen/generators';
import { UI, buttonOf, labelStyle } from './ui';
import { Styles, Pal, defFont, outlineFont, atlasDrawable } from './styles';
import { Icon, Iconc } from './icons';
import { loadBundles } from '@/game/mindustry/core/bundles';
import { Log } from '@/game/arc/util/struct';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { WarningBar } from '@/game/mindustry/core/loadrenderer';
import { getSound } from '@/game/arc/audio/audio';
import { soundctl } from '@/game/mindustry/audio/soundctl';
import {
  testProxyConnection, currentProxyUrl, fetchCommunityServers, communityServersFetched,
  cachedCommunityGroups, classifyNetError, getUsid, joinNet, normalizeBridgeError, ServerGroup,
  netActive, disconnectQuietly, type Host, type JoinController,
} from '@/game/mindustry/net/net-client';
import { formatByteCount, kickReasonQuiet, type KickReasonName } from '@/game/mindustry/net/packet-io';
import { pingServerInfo } from '@/game/mindustry/net/server-info';
import { Time } from '@/game/arc/util/time';
import { content, ContentType, UnlockableContent } from '@/game/mindustry/core/content';
import type { SectorPreset, Planet } from '@/game/mindustry/type/types';
import type { Building } from '@/game/mindustry/world/building';
import { parseSectorKey, TechTree, clearUnlockContent } from '@/game/mindustry/game/research';
import type { TechNode } from '@/game/mindustry/game/research';
// W20-A2 — campaign sector saves (Esc-quit / autosave / re-entry resume).
import { saveCurrentSector } from '@/game/mindustry/game/sector-save';
import { ByteBuf, CRC32, writeUTFBytes, readUTFBytes, base64Encode } from '@/game/arc/util/io';
import { inflateRaw } from '@/game/arc/util/inflate';
import { Planets } from '@/game/mindustry/content/planets';
import { showFullText } from './dialogs-fulltext';
// W24-5 — the mock-aware net.active() stand-in (W23-DR's single source of
// truth for the net branches) + the listfrag singleton (HostDialog name field
// listener calls ui.listfrag.rebuild(), HostDialog.java L28). Cycle-safe:
// dialogs-players' module body only constructs the fragment instance; every
// cross-module read below happens at dialog runtime, long after both modules
// are fully loaded (same pattern as the mobileui isPortrait import above).
import { playerListNetActive, playerlist, removeNetPlayer } from './dialogs-players';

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

// ---------------------------------------------------------------------------
// Settings → Game Data — Java SettingsMenuDialog.java L173-293 (dataDialog)
// + L94-171 (planetDataDialog), browser backend:
//   - "open data directory" (L281) is desktop-only in Java (`if(!mobile)`);
//     v159.7 has NO html/GWT module in the vanilla repo (modules: android/
//     core/desktop/ios/server/tests/tools) so there is no vanilla html hiding
//     rule to mirror — the row is hidden here and the deviation is noted.
//   - FileChooser.export/open become a blob download / <input type=file>.
// ---------------------------------------------------------------------------

/** Java L46: `private Planet planet = Planets.serpulo` (planet-data target). */
let dataPlanet: Planet = Planets.serpulo;

/** Java L107-118 filter: `generator == null || sectors.empty || !accessible`. */
function planetDataCandidates(): Planet[] {
  return (content.byType(ContentType.planet) as Planet[])
    .filter((p) => p.generator !== null && p.sectorSize > 0 && p.accessible);
}

/** Java UnlockableContent.databaseTabs ∋ planet (predicate per dialogs-info.ts
 * computeDatabaseTabs: tree membership + Block.shownPlanets). */
function contentOnPlanet(c: unknown, planet: Planet): boolean {
  const nodes = TechTree.nodesOf(c as never) as TechNode[] | undefined;
  if (nodes !== undefined && nodes.some((n) => n.planet === planet)) return true;
  const shown = (c as { shownPlanets?: string[] }).shownPlanets;
  return shown !== undefined && shown.includes(planet.name);
}

/** Java `sec.clearInfo()` (Sector.java L120-123): the port's SectorInfo analog
 * is the persisted per-sector bank/base/captured settings keys (research.ts). */
function clearSectorInfo(planetName: string): void {
  const s = appSettings();
  for (const key of s.keys()) {
    if (key.startsWith(`sector-items-${planetName}-`)
      || key.startsWith(`sector-base-${planetName}-`)
      || key.startsWith(`sector-captured-${planetName}-`)) {
      s.remove(key);
    }
  }
}

/** Java `slot.isSector()` (SaveSlot) via the save's rules — sector key set
 * (the port's rules.sector is the "planet-id" string; see parseSectorKey). */
async function deleteSectorSaveSlots(planet: Planet | null): Promise<void> {
  let children: Fi[];
  try {
    if (!(await Vars.saveDirectory.exists())) return;
    children = await Vars.saveDirectory.list();
  } catch {
    return;
  }
  for (const fi of children) {
    if (!fi.extEquals('msav')) continue;
    try {
      const meta = await SaveIO.loadMeta(fi);
      const sector = parseSectorKey(meta.rules.sector);
      if (sector === null) continue;
      if (planet !== null && sector.planet !== planet.name) continue;
      await fi.delete();
    } catch { /* not a save */ }
  }
}

// -- zip container (java.util.zip.{Zip,ZipOutput}Stream browser equivalent) --

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

/** Minimal ZIP writer — STORED entries (valid zip, no compression). ZIP is a
 * LITTLE-endian format (unlike arc ByteBuf's Java big-endian) — a local
 * little-endian writer is used for the fixed headers. */
class LeWriter {
  private buf = new Uint8Array(1024);
  private view = new DataView(this.buf.buffer);
  length = 0;

  private ensure(extra: number): void {
    if (this.length + extra <= this.buf.length) return;
    let cap = this.buf.length * 2;
    while (cap < this.length + extra) cap *= 2;
    const old = this.buf;
    this.buf = new Uint8Array(cap);
    this.buf.set(old);
    this.view = new DataView(this.buf.buffer);
  }

  u16(v: number): void { this.ensure(2); this.view.setUint16(this.length, v, true); this.length += 2; }
  u32(v: number): void { this.ensure(4); this.view.setUint32(this.length, v, true); this.length += 4; }
  bytes(b: Uint8Array): void { this.ensure(b.length); this.buf.set(b, this.length); this.length += b.length; }

  out(): Uint8Array { return this.buf.slice(0, this.length); }
}

function zipCreate(entries: ZipEntry[]): Uint8Array {
  const out = new LeWriter();
  const central = new LeWriter();
  const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
  for (const entry of entries) {
    const name = enc(entry.name);
    const crc = new CRC32();
    crc.update(entry.data);
    const crcVal = crc.getValue();
    const offset = out.length;
    // local file header (30 bytes + name)
    out.u32(0x04034b50); out.u16(20); out.u16(0); out.u16(0);
    out.u16(0); out.u16(0);
    out.u32(crcVal); out.u32(entry.data.length); out.u32(entry.data.length);
    out.u16(name.length); out.u16(0); out.bytes(name); out.bytes(entry.data);
    // central directory record (46 bytes + name)
    central.u32(0x02014b50); central.u16(20); central.u16(20);
    central.u16(0); central.u16(0); central.u16(0); central.u16(0);
    central.u32(crcVal); central.u32(entry.data.length); central.u32(entry.data.length);
    central.u16(name.length); central.u16(0); central.u16(0);
    central.u16(0); central.u16(0); central.u32(0);
    central.u32(offset); central.bytes(name);
  }
  const cdOffset = out.length;
  const cdBytes = central.out();
  out.bytes(cdBytes);
  // end of central directory (22 bytes)
  out.u32(0x06054b50); out.u16(0); out.u16(0);
  out.u16(entries.length); out.u16(entries.length);
  out.u32(cdBytes.length); out.u32(cdOffset); out.u16(0);
  return out.out();
}

/** Minimal ZIP reader — STORED + DEFLATE entries (vanilla desktop zips use
 * deflate, so desktop exports import into the browser). */
function zipParse(data: Uint8Array): ZipEntry[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  // scan for the EOCD signature from the end (max comment 65535)
  let eocd = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zip: end of central directory not found');
  const count = view.getUint16(eocd + 10, true);
  let ptr = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) throw new Error('zip: bad central record');
    const method = view.getUint16(ptr + 10, true);
    const csize = view.getUint32(ptr + 20, true);
    const nlen = view.getUint16(ptr + 28, true);
    const elen = view.getUint16(ptr + 30, true);
    const clen = view.getUint16(ptr + 32, true);
    const lho = view.getUint32(ptr + 42, true);
    const name = dec.decode(data.subarray(ptr + 46, ptr + 46 + nlen));
    ptr += 46 + nlen + elen + clen;
    if (name.endsWith('/')) continue; // directory record
    // local header: fixed 30 bytes + name + extra
    const lnlen = view.getUint16(lho + 26, true);
    const lelen = view.getUint16(lho + 28, true);
    const dataStart = lho + 30 + lnlen + lelen;
    let bytes: Uint8Array;
    if (method === 0) {
      bytes = data.slice(dataStart, dataStart + csize);
    } else if (method === 8) {
      bytes = inflateRaw(data, dataStart, csize)[0];
    } else {
      throw new Error(`zip: unsupported method ${method}`);
    }
    out.push({ name, data: bytes });
  }
  return out;
}

// -- arc Settings settings.bin (arc Settings.java L210-243 saveValues format) --

const SETTINGS_BIN_TYPES = { bool: 0, int: 1, long: 2, float: 3, string: 4, binary: 5 } as const;

/** Serializes the settings store as arc's settings.bin (desktop-compatible). */
function settingsBinWrite(): Uint8Array {
  const out = new ByteBuf(1024);
  const s = appSettings();
  const keys = s.keys();
  out.writeInt(keys.length);
  for (const key of keys) {
    writeUTFBytes(out, key);
    const value = s.getObject<unknown>(key, null);
    if (typeof value === 'boolean') {
      out.writeByte(SETTINGS_BIN_TYPES.bool); out.writeBool(value);
    } else if (typeof value === 'number') {
      if (Number.isInteger(value)) {
        out.writeByte(SETTINGS_BIN_TYPES.int); out.writeInt(value);
      } else {
        out.writeByte(SETTINGS_BIN_TYPES.float); out.writeFloat(value);
      }
    } else if (typeof value === 'string') {
      out.writeByte(SETTINGS_BIN_TYPES.string); writeUTFBytes(out, value);
    } else {
      // objects/arrays (JSON values on this backend) are stored as strings
      out.writeByte(SETTINGS_BIN_TYPES.string); writeUTFBytes(out, JSON.stringify(value));
    }
  }
  return out.bytes.slice();
}

/** Reads arc settings.bin into key→value pairs (long→number, binary as base64). */
function settingsBinRead(data: Uint8Array): Record<string, unknown> | null {
  const buf = new ByteBuf(data.length);
  buf.writeBytes(data);
  try {
    const count = buf.readInt();
    const out: Record<string, unknown> = {};
    for (let i = 0; i < count; i++) {
      const key = readUTFBytes(buf);
      const type = buf.readByte();
      switch (type) {
        case SETTINGS_BIN_TYPES.bool: out[key] = buf.readBool(); break;
        case SETTINGS_BIN_TYPES.int: out[key] = buf.readInt(); break;
        case SETTINGS_BIN_TYPES.long: out[key] = Number(buf.readLong()); break;
        case SETTINGS_BIN_TYPES.float: out[key] = buf.readFloat(); break;
        case SETTINGS_BIN_TYPES.string: out[key] = readUTFBytes(buf); break;
        case SETTINGS_BIN_TYPES.binary: {
          const len = buf.readInt();
          // byte[] cannot round-trip through the JSON store — keep base64
          out[key] = base64Encode(buf.readBytes(len));
          break;
        }
        default: return null; // corrupt / unknown type
      }
    }
    return out;
  } catch {
    return null;
  }
}

/** Browser FileChooser.export — downloads bytes as a file. */
function downloadFile(name: string, mime: string, bytes: Uint8Array): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Browser FileChooser.open — picks one file, resolves its bytes (null=cancel). */
function pickFile(accept: string): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') { resolve(null); return; }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => {
      const file = input.files !== null && input.files.length > 0 ? input.files[0] : null;
      if (file == null) { resolve(null); return; }
      void file.arrayBuffer().then((ab) => resolve(new Uint8Array(ab)));
    };
    input.click();
  });
}

/** Java exportData (L579-612): settings.bin + maps/saves/mods/schematics dirs
 * (+ previews — the port's regenerable map-preview cache, Java's
 * mapPreviewDirectory which importData clears). */
async function collectDataEntries(): Promise<ZipEntry[]> {
  const entries: ZipEntry[] = [{ name: 'settings.bin', data: settingsBinWrite() }];
  const dirs = ['maps/', 'saves/', 'mods/', 'schematics/', 'previews/'];
  for (const dir of dirs) {
    let children: Fi[];
    try {
      const root = Vars.dataDirectory.child(dir);
      if (!(await root.exists())) continue;
      children = await root.list();
    } catch {
      continue;
    }
    for (const fi of children) {
      try {
        entries.push({ name: dir + fi.name(), data: await fi.readBytes() });
      } catch { /* unreadable */ }
    }
  }
  return entries;
}

/** Java importData (L614-640): validate, wipe saves/tmp, copy entries back
 * into the data directory, replace the settings store. Throws on invalid. */
async function importDataEntries(entries: ZipEntry[]): Promise<void> {
  const byName = new Map(entries.map((e) => [e.name, e] as const));
  if (!byName.has('settings.bin')) {
    throw new Error('Not valid save data.');
  }
  // delete old saves so they don't interfere (L625)
  await Vars.saveDirectory.deleteDirectory().catch(() => undefined);
  // purge existing tmp data (L631)
  await Vars.tmpDirectory.deleteDirectory().catch(() => undefined);
  // clear old map previews (L263)
  await Vars.mapPreviewDirectory.deleteDirectory().catch(() => undefined);
  for (const entry of entries) {
    if (entry.name === 'settings.bin') continue;
    if (entry.name.includes('..')) continue; // path safety
    const target = Vars.dataDirectory.child(entry.name);
    await target.writeBytes(entry.data);
  }
  // settings.clear() + settings.load() (L637-639): replace the whole store
  const values = settingsBinRead(byName.get('settings.bin')!.data);
  if (values !== null) {
    const s = appSettings();
    s.clearAll();
    for (const [key, value] of Object.entries(values)) s.put(key, value);
  }
}

/** Java planetDataDialog (L94-171). */
function planetDataDialog(): BaseDialog {
  const dialog = new BaseDialog(bundleGet('settings.data'), javaDialogStyle());
  dialog.addCloseButton();
  dialog.shown(() => {
    dialog.title.setText(bundleGet('settings.data'));
    dialog.cont.clearChildren();
    dialog.cont.table(Styles.button, (t) => {
      t.defaults().size(280, 60).left();
      const style = Styles.flatt as TextButtonStyle;

      // Java L101-123: planet selector button ("Planet: [color]<name>", the
      // label a Supplier that re-renders when the selection changes)
      const selectBtn = buttonOf('', Icon.planet ?? null, style, 30, () => {
        const picker = new BaseDialog('', javaDialogStyle());
        picker.cont.pane((p) => {
          p.background(Styles.button);
          let i = 0;
          for (const plan of planetDataCandidates()) {
            const candidate = plan;
            // Java L110-113: planet = plan; dialog.hide();
            p.button(plan.localizedName, Styles.flatTogglet as TextButtonStyle, () => {
              dataPlanet = candidate;
              picker.hide();
            }).size(110, 45).checked(dataPlanet === plan);
            if (++i % 4 === 0) p.row();
          }
        });
        picker.setFillParent(false);
        picker.addCloseButton();
        picker.show();
      });
      selectBtn.getLabel().setText(() =>
        bundleFormat('settings.planetselect', [`[#${dataPlanet.iconColor.toString().slice(1)}]${dataPlanet.localizedName}`]));
      t.add(selectBtn).marginLeft(4).row();

      // Java L127-142: clear planet research
      t.add(buttonOf(bundleGet('settings.clearplanetresearch'), Icon.trash, style, 30, () => {
        showConfirmDialog(bundleGet('confirm'),
          bundleFormat('settings.clearplanetresearch.confirm', [dataPlanet.localizedName]), () => {
            // Java: universe.clearLoadoutInfo() — the port persists no launch
            // loadout (launch-resources-seq/lastloadout-* keys absent) — no-op.
            const root = TechTree.rootForPlanet(dataPlanet.name);
            for (const node of TechTree.all) {
              if (node.rootNode === root) node.reset();
            }
            content.each((c) => {
              if (c instanceof UnlockableContent && contentOnPlanet(c, dataPlanet)) {
                clearUnlockContent(c);
              }
            });
            // Java settings.remove("unlocks") — no such key on this backend
          });
      })).marginLeft(4).row();

      // Java L146-168: clear planet campaign saves
      t.add(buttonOf(bundleGet('settings.clearplanetcampaignsaves'), Icon.trash, style, 30, () => {
        showConfirmDialog(bundleGet('confirm'),
          bundleFormat('settings.clearplanetcampaignsaves.confirm', [dataPlanet.localizedName]), () => {
            // Java planet.clearStats() — no CampaignStats subsystem on the port
            clearSectorInfo(dataPlanet.name);
            void deleteSectorSaveSlots(dataPlanet);
          });
      })).marginLeft(4).row();
    });
  });
  return dialog;
}

/** Java SettingsMenuDialog dataDialog (L173-293) — all rows 1:1 in order. */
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
          // Java L181-194: keep usid/uuid keys, clear settings, wipe the data
          // directory, exit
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

      // Java L199: clear planet data → the per-planet sub-dialog
      t.add(buttonOf(bundleGet('settings.clearplanetdata'), Icon.trash, style, 30, () => {
        planetDataDialog().show();
      })).marginLeft(4).row();

      t.add(buttonOf(bundleGet('settings.clearsaves'), Icon.trash, style, 30, () => {
        showConfirmDialog(bundleGet('confirm'), bundleGet('settings.clearsaves.confirm'), () => {
          // Java control.saves.deleteAll()
          void Vars.saveDirectory.deleteDirectory().catch(() => { /* nothing to delete */ });
        });
      })).marginLeft(4).row();

      // Java L209-222: clear research
      t.add(buttonOf(bundleGet('settings.clearresearch'), Icon.trash, style, 30, () => {
        showConfirmDialog(bundleGet('confirm'), bundleGet('settings.clearresearch.confirm'), () => {
          // Java: universe.clearLoadoutInfo() — no loadout persistence on the
          // port (launch-resources-seq / lastloadout-* keys absent) — no-op.
          for (const node of TechTree.all) node.reset();
          content.each((c) => {
            if (c instanceof UnlockableContent) clearUnlockContent(c);
          });
          // Java settings.remove("unlocks") — no such key on this backend
        });
      })).marginLeft(4).row();

      // Java L226-250: clear campaign saves
      t.add(buttonOf(bundleGet('settings.clearcampaignsaves'), Icon.trash, style, 30, () => {
        showConfirmDialog(bundleGet('confirm'), bundleGet('settings.clearcampaignsaves.confirm'), () => {
          for (const planet of content.byType(ContentType.planet) as Planet[]) {
            // Java planet.clearStats() — no CampaignStats subsystem on the port
            clearSectorInfo(planet.name);
          }
          // Java L244-248: delete every sector save slot (any planet)
          void deleteSectorSaveSlots(null);
        });
      })).marginLeft(4).row();

      // Java L254-256: export data (FileChooser.export → browser download)
      t.add(buttonOf(bundleGet('data.export'), Icon.upload, style, 30, () => {
        void collectDataEntries().then((entries) => {
          downloadFile('mindustry-data-export.zip', 'application/zip', zipCreate(entries));
          UI.showInfoFade(bundleGet('data.exported'));
        }).catch(() => UI.showInfo(bundleGet('data.invalid')));
      })).marginLeft(4).row();

      // Java L260-277: import data (FileChooser.open → browser file picker)
      t.add(buttonOf(bundleGet('data.import'), Icon.download, style, 30, () => {
        showConfirmDialog(bundleGet('confirm'), bundleGet('data.import.confirm'), () => {
          void pickFile('.zip').then((bytes) => {
            if (bytes === null) return;
            try {
              const entries = zipParse(bytes);
              void importDataEntries(entries).then(() => {
                // Java L263-266: previews cleared, save reset, new GameState,
                // Core.app.exit() — the reload reboots with the imported data
                if (typeof location !== 'undefined') location.reload();
              }).catch(() => UI.showInfo(bundleGet('data.invalid')));
            } catch {
              UI.showInfo(bundleGet('data.invalid'));
            }
          });
        });
      })).marginLeft(4).row();

      // Java L279-282 "@data.openfolder" — HIDDEN: desktop-only (`if(!mobile)`)
      // and v159.7 has no html/GWT module whose hiding rule could be mirrored.

      // Java L286-292: export crash logs (no crashes/last_log.txt → @crash.none)
      t.add(buttonOf(bundleGet('crash.export'), Icon.upload, style, 30, () => {
        void (async () => {
          const crashes = Vars.dataDirectory.child('crashes');
          const lastLog = Vars.dataDirectory.child('last_log.txt');
          let crashFiles: Fi[] = [];
          let hasLog = false;
          try {
            if (await crashes.exists()) crashFiles = await crashes.list();
          } catch { /* no crash dir */ }
          try {
            hasLog = await lastLog.exists();
          } catch { /* no log */ }
          if (crashFiles.length === 0 && !hasLog) {
            UI.showInfo(bundleGet('crash.none'));
            return;
          }
          // Java getLogs (L303-316): crashes/* then "last log:" + last_log.txt
          const parts: string[] = [];
          for (const fi of crashFiles) {
            try {
              parts.push(`${fi.name()}\n\n${new TextDecoder().decode(await fi.readBytes())}\n`);
            } catch { /* unreadable */ }
          }
          if (hasLog) {
            try {
              parts.push(`\nlast log:\n${new TextDecoder().decode(await lastLog.readBytes())}`);
            } catch { /* unreadable */ }
          }
          downloadFile('logs.txt', 'text/plain', new TextEncoder().encode(parts.join('')));
        })();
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
      startGame(null, { mode: this.selectedGamemode }).catch(recoverFromMapLoadError);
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
 * The custom-game Play/random-map failure path. Java Control.playMap
 * (Control.java L400-425) has no catch — a broken map crashes to the platform
 * exception handler; the port's `void startGame(...)` used to strand the
 * player instead: stage 3 of the load already ran UI.hideAll, so the
 * rejection left a menu-less, HUD-less screen ("cannot enter custom game").
 *
 * Recovery mirrors the Java flows that DO guard map/save loads:
 * - LoadDialog.java L256-260 (catch SaveException): `Log.err(e);
 *   logic.reset(); ui.showErrorMessage("@save.corrupted");`
 * - Maps.java L295-311 tryCatchMapError (the editor's map-open guard):
 *   "Outdated legacy map format" → "@editor.errornot", "Incorrect header!"
 *   → "@editor.errorheader", else ui.showException("@editor.errorload", e).
 *
 * The menu return is the port's paused-quit triple (see PausedDialogImpl
 * runExit): logic.reset() (clears entities/world, state → menu) +
 * quitToMenu() (hideAll/hideHUD/menu music) + UI.showMenu().
 */
function recoverFromMapLoadError(e: unknown): void {
  console.error('[custom] map load failed', e);
  void (async () => {
    const { logic } = await import('@/game/mindustry/game/logic');
    logic.reset();
    await quitToMenu();
    UI.showMenu();
    // W15-P1 (R2 HIGH#1): game.ts's load/contentcreate stages throw
    // InvalidMapError with the already-localized Java message
    // ("@map.invalid"/"@map.nospawn"[.pvp/.attack], World.java L350-392) —
    // show it verbatim; it already includes the colored team name.
    if (e instanceof InvalidMapError) {
      showMapLoadErrorMessage(e.message);
      return;
    }
    const message = e instanceof Error ? e.message : String(e);
    // Java Maps.tryCatchMapError L303-309 message special cases
    if (message === 'Outdated legacy map format') {
      showMapLoadErrorMessage(bundleGet('editor.errornot', 'Map is too old to load.'));
    } else if (message != null && message.includes('Incorrect header!')) {
      showMapLoadErrorMessage(bundleGet('editor.errorheader', 'Incorrect file header.'));
    } else {
      showMapLoadErrorMessage(bundleGet('editor.errorload', 'Error loading file.'));
    }
  })();
}

/** Local UI.showErrorMessage (UI.java L495-508 chrome, as in dialogs-about.ts). */
function showMapLoadErrorMessage(text: string): void {
  const dialog = new Dialog('');
  dialog.setFillParent(true);
  dialog.cont.margin(15);
  dialog.cont.add(bundleGet('error.title', 'Error'));
  dialog.cont.row();
  dialog.cont.image(Styles.whiteui, Color.scarlet).width(300).pad(2).height(4);
  dialog.cont.row();
  const cell = dialog.cont.add(text).pad(2).growX().wrap();
  (cell.get() as Label).setAlignment(Align.center, Align.center);
  dialog.cont.row();
  dialog.cont.button(bundleGet('ok', 'OK'), () => dialog.hide()).size(120, 50).pad(4);
  dialog.closeOnBack();
  dialog.show();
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
  // W17-A12 (R9-21): Java MapPlayDialog.show(map, playtesting) (L39-41) —
  // the editor's Play Test passes true; the Play button forwards it to
  // control.playMap → state.playtestingMap (Control.java L419).
  private playtesting = false;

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

  /** MapPlayDialog.show(map[, playtesting]) — rebuilds the whole dialog for this map. */
  showMap(map: GameMap, onModeSelected?: (mode: Gamemode) => void, playtesting = false): void {
    this.lastMap = map;
    if (onModeSelected != null) this.onModeSelected = onModeSelected;
    this.playtesting = playtesting;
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

    // ---- map preview (Java: new BorderImage(map.safeTexture(), 3f), Scaling.fit;
    // size L72 = mobile && !isPortrait() ? 150 : 250) ----
    const preview = new BorderImage(Core.atlas?.opt('nomap') ?? null, 3);
    this.cont.add(preview).size(Vars.mobile && !isPortrait() ? 150 : 250).get().setScaling('fit');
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
    // W15-P1: dropped the port-only `.pad(3)` on the defaults (Java
    // BaseDialog.addCloseButton L73-75 is `buttons.defaults().size(width, 64)`
    // with NO pad) — the row was 12px wider than vanilla (B1: dialog 446px on
    // a 412px screen, Back 7px offscreen). Vanilla itself is ~426+margins wide
    // here and clips symmetrically on narrow logical screens — parity.
    this.buttons.defaults().size(210, 64);
    javaTextIconButton(this.buttons, bundleGet('back'), Icon.left, Styles.defaultt as TextButtonStyle, () => this.hide())
      .size(210, 64);
    javaTextIconButton(this.buttons, bundleGet('play'), Icon.play, Styles.defaultt as TextButtonStyle, () => {
      this.hide();
      UI.custom.hide();
      // Java MapPlayDialog L87-92 → control.playMap(map, rules, playtesting).
      // The catch keeps a failed load from stranding the player (see
      // recoverFromMapLoadError header — LoadDialog.java L256-260 +
      // Maps.java L295-311).
      startGame(map, { rules: this.rules, mode: this.selectedGamemode, playtesting: this.playtesting })
        .catch(recoverFromMapLoadError);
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
      // W20-A2 — Java SaveSlot.isHidden (Saves.java L381-383: isSector() =
      // meta.rules.sector != null) and LoadDialog.java L100 (`if(slot.isHidden())
      // continue`): campaign sector saves never show in the load list (they
      // are managed by the campaign itself, and loading one as a custom game
      // would double-manage its state).
      if (parseSectorKey(meta.rules.sector) !== null) continue;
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
      // Java PausedDialog.java L37: visible(() -> state.rules.allowEditRules
      // && (net.server() || !net.active())) — net.server() is unreachable on
      // this port (browsers cannot listen; see the HostDialogImpl header),
      // so the gate reduces to allowEditRules && !net.active(). W24-5: the
      // gate now reads the SAME mock-aware net.active() source of truth as
      // the rest of the menu (playerListNetActive, dialogs-players.ts) — a
      // CONNECTED CLIENT (real join OR the offline mock) never sees the
      // customize book (the server owns the rules).
      overlay.setVisible(() => state.rules.allowEditRules && !playerListNetActive());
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
    // (L79). L84 .disabled(b -> net.client() || state.gameOver): a connected
    // client cannot abandon the sector (server-owned state) — W24-5: net.client()
    // reads the mock-aware net source (a real join IS a client; the offline
    // mock simulates one).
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
      .disabled(() => playerListNetActive() || state.gameOver)
      .visible(() => state.rules.sector != null).row();

    // Java L82-83.
    javaTextIconButton(this.cont, bundleGet('back'), Icon.left, Styles.defaultt as TextButtonStyle, () => this.hide())
      .name('back');
    javaTextIconButton(this.cont, bundleGet('settings'), Icon.settings, Styles.defaultt as TextButtonStyle, () => UI.settings.show())
      .name('settings');

    if (!state.isCampaign && !state.isEditor) {
      // Java L89-93: savegame + loadgame row; loadgame is disabled while
      // net.active() (a client's save slots are local files, not the shared
      // world — the join wave's active connection now trips this gate; W24-5:
      // mock-aware, same net.active() source as the player list).
      this.cont.row();
      javaTextIconButton(this.cont, bundleGet('savegame'), Icon.save, Styles.defaultt as TextButtonStyle, () => {
        saveDialog().show();
      }).name('save');
      javaTextIconButton(this.cont, bundleGet('loadgame'), Icon.upload, Styles.defaultt as TextButtonStyle, () => {
        UI.loadGame.show();
      }).name('load').disabled(() => playerListNetActive());
    }

    if (state.isCampaign) {
      // Campaign: Java desktop shows NO save/load row (L89-93 skips
      // campaign) — hostserver + quit below close the menu. The Research +
      // Planet Map buttons are the port's documented W13-D2 D1 campaign
      // deviation (desktop tutorial research access; they come from Java's
      // MOBILE branch L135-143) — placed in the save/load row's geometry
      // (two 220-wide buttons side by side). Behavior is 1:1: research
      // shows WITHOUT hiding the pause menu (L136 ui.research::show),
      // planet map hides first (L140-143 hide(); ui.planet.show()).
      this.cont.row();
      javaTextIconButton(this.cont, bundleGet('research'), Icon.tree, Styles.defaultt as TextButtonStyle, () => {
        UI.research.show();
      }).name('research');
      javaTextIconButton(this.cont, bundleGet('planetmap'), Icon.map, Styles.defaultt as TextButtonStyle, () => {
        this.hide();
        UI.campaign.show();
      }).name('planetmap');
    }

    // Java L95-105: the hostserver row — "@hostserver" (editor keeps
    // "@hostserver.mobile" at colspan 1/dw), Icon.host, colspan(2)
    // .width(dw*2+10). The vanilla 1:1 slot an older wave's restart deviation
    // had borrowed was restored by W23-DR (restart is NOT in Java's desktop
    // pause menu). The disabled gate (L104) is !((steam && net.server()) ||
    // !net.active()) — steam is never true in-browser, so it reduces to
    // net.active(): a CONNECTED CLIENT sees the button disabled, exactly
    // like Java-on-steamless (W24-5: mock-aware net.active source). The L105
    // label update ("@invitefriends") only fires for steam servers — never
    // here, so the label is static. Java runs this row for EVERY desktop
    // state (campaign/editor included, right after the save/load section).
    // W24-5: the click opens the REAL HostDialog (Java L98-103: steam server
    // → platform.inviteFriends(), else ui.host.show() — only the else arm can
    // run here).
    this.cont.row();
    javaTextIconButton(
      this.cont,
      bundleGet(state.isEditor ? 'hostserver.mobile' : 'hostserver'),
      Icon.host, Styles.defaultt as TextButtonStyle,
      () => hostDialog().show(),
    )
      .disabled(() => playerListNetActive())
      .colspan(state.isEditor ? 1 : 2).width(state.isEditor ? dw : dw * 2 + 10)
      .name('host');

    // Java L110-112: quit — colspan(2).width(dw+10); the text updates to
    // "@save.quit" when the current save slot is an autosave (Java
    // control.saves.getCurrent()). Campaign sector slots are ALWAYS autosave
    // (Saves.saveSector L259 setAutosave(true)), so a campaign game shows the
    // save-and-quit label; custom games have no current slot on this port
    // (documented gap — see dialogs-gameover.ts header) and keep "@quit"
    // (Java's else-branch). Label fixed at rebuild time: rebuild runs on
    // every show, and the campaign state cannot change while paused.
    this.cont.row();
    javaTextIconButton(this.cont, bundleGet(state.isCampaign ? 'save.quit' : 'quit'), Icon.exit, Styles.defaultt as TextButtonStyle, () => {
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

  /** PausedDialog.showQuitConfirm(). */
  private showQuitConfirm(): void {
    const quit = (): void => {
      this.hide();
      // Java PausedDialog.runExitSave L193-195 (v160.8): a live multiplayer
      // client disconnects BEFORE the world reset (`boolean wasClient =
      // net.client(); if(net.client()) netClient.disconnectQuietly();`) —
      // quitting the session must leave net.active() false so later offline
      // games render the pause-menu buttons (load/host/abandon) in their
      // enabled state instead of stuck client-disabled (W24-R join→quit
      // regression found in real-browser re-verification).
      if (netActive()) disconnectQuietly();
      // Java runExitSave tail: logic.reset() — clears entities + world +
      // state → menu, then the menu music/HUD switch (game.ts quitToMenu:
      // hideAll + hideHUD + state.reset + playMenuMusic; its state.reset is
      // idempotent after logic.reset). UI.showMenu() makes the menu switch
      // explicit — the idempotent state.set(State.menu).
      void (async () => {
        const { logic } = await import('@/game/mindustry/game/logic');
        // W17-A12 (R9-21): Java PausedDialog.runExitSave (L192-199) — a
        // PLAYTEST session returns to the EDITOR, not the menu
        // (checkPlaytest L167-175: logic.reset + ui.editor
        // .resumeAfterPlaytest, which re-opens the saved playtest map). This
        // is the vanilla "editor persistence" path: the playtest saved the
        // map before launching, so nothing is lost.
        if (state.playtestingMap != null) {
          const testing = state.playtestingMap;
          logic.reset();
          const { resumeAfterPlaytest } = await import('@/game/mindustry/ui/dialogs-editor');
          if (await resumeAfterPlaytest(testing)) return;
        }
        // W20-A2 — Java PausedDialog.runExitSave (PausedDialog.java L196-210):
        // the campaign sector's save slot is an autosave slot (Saves.java
        // L253-263), so quitting writes the FULL SaveIO state — map/buildings,
        // core resources, units and the player position ("viewpos" meta tag,
        // SaveVersion.java L144) — BEFORE logic.reset() clears the world.
        // Java wraps this in ui.loadAnd("@saving", ...) — the port awaits
        // inline (the write is a single-frame snapshot + async deflate).
        // Skipped on a lost run (Java L196: state.gameOver — the sector
        // re-enters fresh; sector-save.ts deletes the stale slot at reset).
        if (state.isCampaign && !state.gameOver) {
          await saveCurrentSector('quit');
        }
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
// HostDialog — ui.host (W24-5): the "@hostserver" Esc-menu button's target
// ---------------------------------------------------------------------------

/** arc Strings.parseInt(text, def) — the def when unparsable (arc semantics). */
function parseIntSafe(text: string, def: number): number {
  const n = Number.parseInt(text, 10);
  return Number.isNaN(n) ? def : n;
}

/**
 * arc `Table.button(text, style, listener)` — a plain TextButton with an
 * EXPLICIT style (Java's 2-arg `cont.button("@host", runnable)` resolves the
 * scene default TextButtonStyle = Styles.defaultt; passing it explicitly is
 * this file's convention — see showConfirmDialog's empty-registry note).
 */
function javaTextButton(table: Table, text: string, style: TextButtonStyle, clicked: () => void): Cell<TextButton> {
  return (table as unknown as {
    button(t: string, s: TextButtonStyle, c: () => void): Cell<TextButton>;
  }).button(text, style, clicked);
}

let hostDialogInstance: HostDialogImpl | null = null;

/** The singleton HostDialog (Java ui.host — UI.java L61/L213). */
export function hostDialog(): HostDialogImpl {
  if (hostDialogInstance == null) hostDialogInstance = new HostDialogImpl();
  return hostDialogInstance;
}

/**
 * Java HostDialog (HostDialog.java, 106 lines — verified v160.8): the dialog
 * the Esc menu's "@hostserver" button opens (PausedDialog.java L98-103 →
 * ui.host.show()). A plain name/port form — NO map or gamemode picker in
 * v160.8 (hosting keeps the CURRENT world state; a map/mode/speed picker
 * never existed in the desktop host dialog). Every reference below is
 * HostDialog.java file+line:
 *  - L16 w=300; L18-19 super("@hostserver"); L21 addCloseButton()
 *  - L23-38 name row: "@name" + field (40 chars → player.name/settings +
 *    ui.listfrag.rebuild()) + 54px palette color button (Tex.whiteui/
 *    Styles.squarei, imageUpColor = player.color)
 *  - L40-47 steam friends-only checkbox — steam-only (never on this port)
 *  - L49-60 port row: "@server.port" + field (max 5 chars, valid 1..65535,
 *    onChange stores settings "port", default 6567 = Vars.port)
 *  - L62-79 host row: 65px spacer + "@host" width(300) height(70)
 *    .disabled(!portField.isValid()) + "?" (65x70, padLeft 6) → @host.info
 *  - L81-85 shown: getBoolOnce("hostinfo") → showInfo("@host.info")
 *  - L88-105 runHost(): ui.loadfrag.show("@hosting") + Time.runTask(5f) →
 *    net.host(port) + player.admin = true + HostEvent (catch → showException)
 *
 * HONEST DEGRADATION (documented port deviation): the web port has NO
 * NetServer — src/game/mindustry/net/ is client-only (the W15-D1 bridge
 * forwards the JOIN direction; a browser page cannot listen on TCP/UDP), so
 * net.host(port) has nothing to call. The dialog UI is 1:1 (name/port/host/?/
 * back + every validity/disabled rule), and runHost() logs the rejected
 * attempt while the [scarlet] footer line below stays visible. When a host
 * direction ever lands, runHost() is the single place to wire it.
 */
class HostDialogImpl extends BaseDialog {
  /** Java L16: float w = 300. */
  private readonly w = 300;
  /** Java L51: the port TextField (shared with the host button gate L73). */
  private portField: TextField | null = null;

  constructor() {
    super(bundleGet('hostserver'), javaDialogStyle()); // Java L18-19
    this.addCloseButton(); // Java L21

    // Java L23-38 — the name row (colspan 3, 300x70, pad 4).
    this.cont.table((t) => {
      t.add(bundleGet('name')).padRight(10);
      t.field(appSettings().getString('name', ''), (text) => {
        Vars.player.name = text; // Java: player.name(text)
        appSettings().putString('name', text);
        playerlist.rebuild(); // Java L28: ui.listfrag.rebuild()
      }).grow().pad(8).maxTextLength(40); // Java L28-29: setMaxLength(40)
      const button = t.button(Styles.whiteui, Styles.squarei as ImageButtonStyle, 40, () => {
        // Java L31-36: palette → player.color + settings "color-0".
        new PaletteDialog().showPalette((color) => {
          Vars.player.color.setc(color);
          appSettings().putInt('color-0', packRgba(color));
        });
      }).size(54).get() as ImageButton;
      button.update(() => {
        // Java L37: button.getStyle().imageUpColor = player.color()
        if (button.style != null) button.style.imageUpColor = Vars.player.color;
      });
    }).width(this.w).height(70).pad(4).colspan(3);

    // (Java L40-47 — the steam "friends only" checkbox is steam-only; the
    // port's Vars.steam is hard false, so the branch is never built.)

    this.cont.row(); // Java L49

    // Java L51-60 — the port row.
    this.cont.table((t) => {
      t.add(bundleGet('server.port')).padRight(10);
      this.portField = t.field(String(appSettings().getInt('port', Vars.port)), (text) => {
        // Java L55: Core.settings.put("port", Strings.parseInt(text, 6567))
        // — 6567 is Vars.port; unparsable input falls back to the default.
        appSettings().putInt('port', parseIntSafe(text, Vars.port));
      }).pad(8).grow().maxTextLength(5)
        .valid((text) => {
          // Java L56-59: parseInt(text) (0 on failure) must be 1..65535.
          const p = parseIntSafe(text, 0);
          return p >= 1 && p <= 65535;
        }).get() as TextField;
    }).width(this.w).height(70).pad(4).colspan(3);

    this.cont.row(); // Java L62

    // Java L64 — the 65px spacer that keeps the host row under the fields.
    this.cont.add().width(65);

    // Java L66-73 — "@host": empty name → "@noname" info; else runHost().
    javaTextButton(this.cont, bundleGet('host'), Styles.defaultt as TextButtonStyle, () => {
      if (appSettings().getString('name', '').trim().length === 0) {
        UI.showInfo(bundleGet('noname')); // Java L67-70
        return;
      }
      this.runHost();
    }).width(this.w).height(70).disabled(() => !(this.portField?.isValid() ?? false));

    // Java L75-76 (non-steam) — the "?" info button, 65x70, padLeft 6.
    javaTextButton(this.cont, '?', Styles.defaultt as TextButtonStyle, () => {
      UI.showInfo(bundleGet('host.info'));
    }).size(65, 70).padLeft(6);

    // HONEST DEGRADATION footer (port-only rows — Java has nothing here): a
    // visible [scarlet] line stating hosting cannot start in the web build
    // (the class header documents why), plus the working alternative.
    this.cont.row();
    this.cont.add('[scarlet]Web build: hosting not available[]').colspan(3).padTop(14).center();
    this.cont.row();
    this.cont.add('[gray]Use Join Game on the main menu (bridge-backed).[]').colspan(3).padTop(4).center();

    // Java L81-85 — show the "@host.info" popup once, ever (non-steam arm).
    this.shown(() => {
      Core.app?.post(() => {
        appSettings().getBoolOnce('hostinfo', () => UI.showInfo(bundleGet('host.info')));
      });
    });
  }

  /**
   * Java runHost() L88-105 — in Java: ui.loadfrag.show("@hosting") +
   * Time.runTask(5f) → net.host(port) + player.admin = true + HostEvent, then
   * loadfrag.hide() + hide() either way. The port has no NetServer (class
   * header), so the honest path is: log the rejected attempt and leave the
   * dialog open with the [scarlet] footer above — the loadfrag overlay and
   * the hide() are skipped BECAUSE no server can ever start (flashing a
   * loading screen just to fail would be the dishonest version).
   */
  private runHost(): void {
    Log.warn('NetServer', `net.host(${appSettings().getInt('port', Vars.port)}) requested from HostDialog — no server implementation in the web build (net layer is client/join-only); request rejected`);
  }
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
// JoinDialog — 1:1 port of mindustry.ui.dialogs.JoinDialog (v159.7)
// ---------------------------------------------------------------------------
// Java: mindustry/core/src/mindustry/ui/dialogs/JoinDialog.java.
//
// Browser reality (W15-D1, documented): raw TCP/UDP sockets do not exist in
// browsers. The connect attempt runs through the WebSocket↔TCP bridge
// (mini-services/proxy, reached as /?XTransformPort=3001) and sends a genuine
// vanilla ConnectPacket (net-client.ts); every failure surfaces exactly like
// Net.showError (vanilla net/Net.java L96-142 → bundle `connectfail` dialog).
// LAN discovery (UDP multicast 227.2.7.7) is impossible in a browser, so that
// section shows the vanilla "no hosts" state.
//
// W24-3: the server-info ping — Java's UDP {-2,1} probe (ArcNetProvider
// .pingHostImpl L281-296) answered by writeServerData — now runs through the
// mdnet-bridge UDP relay (net/server-info.ts): remote-server cards render the
// REAL Host data (name, version, players, map, description, ping) in the
// vanilla buildServer layout. Community hosts are external (unreachable in
// the sandbox), so their cards keep the honest address-only display.

interface JoinServerData {
  ip: string;
  port: number;
}

function countChar(s: string, c: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) if (s[i] === c) n++;
  return n;
}

/** Java JoinDialog.Server (JoinDialog.java L757-795). */
class JoinServer {
  ip = '';
  port = Vars.port;
  /** transient card content table (Java `transient Table content`). */
  content: Table | null = null;
  /** Java `transient Host lastHost` — set by refreshServer's info ping (W24-3). */
  lastHost: Host | null = null;

  /** Java Server.setIP (L764-783): "[ipv6]:port" / "host:port" / bare host. */
  setIP(ip: string): void {
    try {
      const isIpv6 = countChar(ip, ':') > 1;
      const lastBracket = ip.lastIndexOf(']:');
      if (isIpv6 && lastBracket !== -1 && lastBracket !== ip.length - 1) {
        const idx = ip.indexOf(']:');
        this.ip = ip.substring(1, idx);
        this.port = parseInt(ip.substring(idx + 2), 10);
      } else if (!isIpv6 && ip.lastIndexOf(':') !== -1 && ip.lastIndexOf(':') !== ip.length - 1) {
        const idx = ip.lastIndexOf(':');
        this.ip = ip.substring(0, idx);
        this.port = parseInt(ip.substring(idx + 1), 10);
      } else {
        this.ip = ip;
        this.port = Vars.port;
      }
      if (!Number.isFinite(this.port)) throw new Error('nan');
    } catch {
      this.ip = ip;
      this.port = Vars.port;
    }
  }

  /** Java Server.displayIP (L785-791). */
  displayIP(): string {
    if (countChar(this.ip, ':') > 1) {
      return this.port !== Vars.port ? `[${this.ip}]:${this.port}` : this.ip;
    }
    return this.ip + (this.port !== Vars.port ? `:${this.port}` : '');
  }

  static fromData(d: JoinServerData): JoinServer {
    const s = new JoinServer();
    s.ip = d.ip;
    s.port = d.port;
    return s;
  }

  toData(): JoinServerData {
    return { ip: this.ip, port: this.port };
  }
}

/** Java Vars.playerColors (Vars.java L145-160) — palette + default player color. */
const PLAYER_COLORS = [
  '82759a', 'c0c1c5', 'ffffff', '7d2953', 'ff074e', 'ff072a', 'ff76a6', 'a95238',
  'ffa108', 'feeb2c', 'ffcaa8', '008551', '00e339', '423c7b', '4b5ef1', '2cabfe',
].map((hex) => new Color().setHex(`#${hex}`));

/** arc Strings.animated (Strings.java L406-408) — cycling dots. */
function stringsAnimated(length: number, scale: number, replacement: string): string {
  const n = Math.abs(Math.trunc(Time.time / scale) % length);
  return replacement.repeat(n);
}

function colorEquals(a: Color, b: Color): boolean {
  return Math.abs(a.r - b.r) < 0.01 && Math.abs(a.g - b.g) < 0.01 && Math.abs(a.b - b.b) < 0.01;
}

/** rgba8888 pack (arc Color.rgba() = rgba8888(), Color.java L365-368). */
function packRgba(c: Color): number {
  return ((c.r * 255) << 24) | ((c.g * 255) << 16) | ((c.b * 255) << 8) | (c.a * 255);
}

/**
 * Java PaletteDialog (PaletteDialog.java, 44 lines): 4-column grid of the 16
 * player colors as 48px square toggles; picking fires the cons and hides.
 */
class PaletteDialog extends Dialog {
  private cons: ((color: Color) => void) | null = null;

  constructor() {
    super('');
    this.cont.table((table) => {
      for (let i = 0; i < PLAYER_COLORS.length; i++) {
        const color = PLAYER_COLORS[i];
        // Java: table.button(Tex.whiteui, Styles.squareTogglei, 34, () -> {cons.get(color); hide();}).size(48)
        const button = table.button(Styles.whiteui, Styles.squareTogglei as ImageButtonStyle, 34, () => {
          this.cons?.(color);
          this.hide();
        }).size(48).get() as ImageButton;
        button.setChecked(colorEquals(Vars.player.color, color));
        if (button.style != null) button.style.imageUpColor = color.cpy();
        if (i % 4 === 3) table.row();
      }
    });
    this.closeOnBack();
  }

  /** Java PaletteDialog.show(Cons<Color>) — renamed to avoid the arc Dialog.show(Stage) override. */
  showPalette(cons: (color: Color) => void): void {
    this.cons = cons;
    super.show();
  }
}

/**
 * mindustry.ui.Bar (Bar.java, W17-A8) — the progress bar of the connect
 * overlay: black Tex.bar background, Tex.barTop fill lerping toward the
 * fraction (0.15 delta), a blink flash when the value decreases (0.2 delta),
 * and the outline-font percentage text centered on top.
 */
class MindustryBar extends Element {
  private fraction: (() => number) | null = null;
  private barName = '';
  private value = 0;
  private lastValue = 0;
  private blink = 0;
  private readonly blinkColor = new Color();

  /** Bar.reset(value): cancels the animation (value = lastValue = blink = v). */
  reset(value: number): void {
    this.value = value;
    this.lastValue = value;
    this.blink = value;
  }

  /** Bar.set(Prov\<String\>, Floatp, Color). */
  set(name: () => string, fraction: () => number, color: Color): void {
    this.fraction = fraction;
    this.lastValue = fraction();
    this.blinkColor.setc(color);
    this.color.setc(color);
    this.update(() => {
      this.barName = name();
    });
  }

  /** Bar.snap(): jump the animation to the current fraction. */
  snap(): void {
    if (this.fraction !== null) {
      this.lastValue = this.value = this.fraction();
    }
  }

  /** Bar.flash(). */
  flash(): void {
    this.blink = 1;
  }

  draw(_batch: SpriteBatch): void {
    void _batch;
    if (this.fraction === null) return;
    const bar = atlasDrawable('bar'); // Tex.bar
    const top = atlasDrawable('bar-top'); // Tex.barTop
    if (bar == null || top == null) return;

    let computed = Mathf.clamp(this.fraction());
    if (this.lastValue > computed) {
      this.blink = 1;
      this.lastValue = computed;
    }
    if (Number.isNaN(this.lastValue)) this.lastValue = 0;
    if (!Number.isFinite(this.lastValue)) this.lastValue = 1;
    if (Number.isNaN(this.value)) this.value = 0;
    if (!Number.isFinite(this.value)) this.value = 1;
    if (Number.isNaN(computed)) computed = 0;
    if (!Number.isFinite(computed)) computed = 1;

    this.blink = Mathf.lerpDelta(this.blink, 0, 0.2);
    this.value = Mathf.lerpDelta(this.value, computed, 0.15);

    // Java: Draw.colorl(0.1f); Draw.alpha(parentAlpha); bar.draw(...)
    Draw.color(0.1, 0.1, 0.1, this.parentAlpha);
    bar.draw(_batch, this.x, this.y, this.width, this.height);
    // Java: Draw.color(color, blinkColor, blink)
    const mix = this.blink;
    Draw.color(
      this.color.r + (this.blinkColor.r - this.color.r) * mix,
      this.color.g + (this.blinkColor.g - this.color.g) * mix,
      this.color.b + (this.blinkColor.b - this.color.b) * mix,
      this.parentAlpha,
    );
    const topWidth = this.width * this.value;
    const topRegion = Core.atlas?.opt('bar-top');
    if (topRegion != null && topWidth > topRegion.width) {
      top.draw(_batch, this.x, this.y, topWidth, this.height);
    } else if (topWidth > 0 && topRegion != null) {
      // Java scissors the bar-top region to topWidth (ScissorStack); the port
      // draws a left-clipped sub-region instead — identical pixels.
      const clip = new TextureRegion();
      clip.set(topRegion);
      const frac = topRegion.width > 0 ? topWidth / topRegion.width : 0;
      clip.u2 = clip.u + (clip.u2 - clip.u) * frac;
      clip.width = topWidth;
      new TextureRegionDrawable(clip).draw(_batch, this.x, this.y, topWidth, this.height);
    }

    Draw.color();
    const font = outlineFont(); // Fonts.outline
    if (this.barName.length > 0) {
      font.draw(this.barName, this.x + this.width / 2, this.y + this.height / 2, Color.white, Align.center);
    }
  }
}

/**
 * Java ui.loadfrag (LoadingFragment.java) — the full-screen connect overlay:
 * black8 backdrop, 133 spacer, WarningBar, status label, WarningBar, the
 * progress Bar cell (invisible until showProgressBar), cancel button (visible
 * only via setButton — JoinDialog's connect() uses it). Built here because the
 * port's world-load fragment is private to loadrenderer.ts (cross-file patch
 * noted in W15-D1.md).
 */
class ConnectingOverlay extends Table {
  private readonly nameLabel: Label;
  private readonly cancelButton: TextButton;
  private readonly bar: MindustryBar;
  private cancelListener: (() => void) | null = null;
  private fading = false;
  private progValue = 0;

  constructor() {
    super();
    this.setFillParent(true);
    this.touchable = 'enabled';
    this.visible = false;
    this.add().height(133).row();
    this.add(new WarningBar()).growX().height(24).row();
    this.nameLabel = new Label('', Styles.outlineLabel);
    this.add(this.nameLabel).pad(10).row();
    this.add(new WarningBar()).growX().height(24).row();
    // Java: bar = t.add(new Bar()).pad(3).padTop(6).size(500f, 40f).visible(false)
    this.bar = new MindustryBar();
    this.bar.visible = false;
    this.add(this.bar).pad(3).padTop(6).size(500, 40).row();
    this.cancelButton = new TextButton(bundleGet('cancel'), Styles.defaultt as TextButtonStyle);
    this.cancelButton.clicked(() => {
      this.cancelListener?.();
    });
    this.cancelButton.visible = false;
    this.add(this.cancelButton).pad(20).size(250, 70).row();
  }

  draw(batch: SpriteBatch): void {
    // Java: Styles.black8 full-screen rect faded by the table's alpha
    const g = Core.graphics;
    if (g != null) {
      const prev = Draw.getColor();
      Draw.color(0, 0, 0, 0.8 * this.color.a * this.parentAlpha);
      Fill.crect(0, 0, g.width, g.height);
      Draw.color(prev);
    }
    super.draw(batch);
  }

  act(delta: number): void {
    super.act(delta);
    if (!this.fading) return;
    // Java hide(): actions(fadeOut(0.5f), visible(false))
    this.color.a = Math.max(0, this.color.a - delta / 0.5);
    if (this.color.a <= 0) {
      this.fading = false;
      this.visible = false;
      this.remove();
    }
  }

  /** Java LoadingFragment.show(text) (L110-121). */
  show(text: string): void {
    this.cancelButton.visible = false;
    this.cancelListener = null;
    this.bar.visible = false; // Java show(): bar.visible = false
    this.fading = false;
    this.color.a = 1;
    this.nameLabel.setText(text);
    this.visible = true;
    const scene = Core.scene;
    if (scene != null) scene.add(this);
    this.toFront();
  }

  /** Java setText(String). */
  setText(text: string): void {
    this.nameLabel.setText(text);
  }

  /** Java setButton(Runnable) (L100-106). */
  setButton(listener: () => void): void {
    this.cancelButton.visible = true;
    this.cancelListener = listener;
  }

  /** Java showProgressBar() (L74-77). */
  showProgressBar(): void {
    if (!this.bar.visible) {
      this.setProgressProvider(() => `${Math.trunc(this.progValue * 100)}%`, () => this.progValue);
    }
  }

  /** Java showingProgress(). */
  showingProgress(): boolean {
    return this.bar.visible;
  }

  /** Java setProgress(Floatp) (L58-63): bar.reset(0) + visible + set(...). */
  setProgressProvider(name: () => string, fraction: () => number): void {
    this.bar.reset(0);
    this.bar.visible = true;
    this.bar.set(name, fraction, Pal.accent);
  }

  /** Java setProgress(float) (L69-72): stores the value, initializing the
   *  provider on the first call. */
  setProgress(progress: number): void {
    this.progValue = progress;
    if (!this.bar.visible) {
      this.setProgressProvider(() => `${Math.trunc(this.progValue * 100)}%`, () => this.progValue);
    }
  }

  /** Java snapProgress() → bar.snap(). */
  snapProgress(): void {
    this.bar.snap();
  }

  /** Java hide(): fadeOut(0.5f). */
  hide(): void {
    this.fading = true;
  }
}

/**
 * arc Collapser-lite: wraps a table and collapses it out of layout (the port's
 * layout keeps space for invisible elements exactly like arc, so the wrapper
 * cell height is zeroed instead — Java Collapser animates to height 0 over
 * 0.1s; the end state is identical).
 */
class CollapserLite extends Table {
  private collapsed = false;
  private readonly cellRef: Cell<Table>;

  constructor(child: Table, collapsed: boolean) {
    super();
    this.collapsed = collapsed;
    this.cellRef = this.add(child).grow();
    this.applyCollapse();
  }

  private applyCollapse(): void {
    if (this.collapsed) this.cellRef.height(0).growX();
    else {
      this.cellRef.grow();
      // undo the collapsed height(0) constraint (arc: unset = pref-sized;
      // Cell.unset === Number.NEGATIVE_INFINITY, Cell is a type-only import)
      this.cellRef.minHeightV = Number.NEGATIVE_INFINITY;
      this.cellRef.maxHeightV = Number.NEGATIVE_INFINITY;
    }
    this.invalidate();
  }

  toggle(): void {
    this.collapsed = !this.collapsed;
    this.applyCollapse();
  }

  isCollapsed(): boolean {
    return this.collapsed;
  }
}

class JoinDialogImpl extends BaseDialog {
  private readonly local = new Table();
  private readonly remote = new Table();
  private readonly global = new Table();
  private readonly hosts = new Table();
  private servers: JoinServer[] = [];
  private addDialog!: BaseDialog;
  private addField!: TextField;
  private renaming: JoinServer | null = null;
  private showHidden = false;
  private refreshes = 0;
  private serverSearch = '';
  private totalHosts = 0;
  private discoverTimer: ReturnType<typeof setTimeout> | null = null;
  private connectController: JoinController | null = null;
  /** Java JoinDialog lastIp/lastPort (reconnect L616-633). */
  private lastIp: string | null = null;
  private lastPort = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly overlay = new ConnectingOverlay();
  private cardStyle!: TextButtonStyle;

  constructor() {
    // Java: super("@joingame")
    super(bundleGet('joingame'), javaDialogStyle());
    this.makeButtonOverlay();

    // Java L53-60: server-card TextButtonStyle (flatOver/black5, Fonts.def)
    this.cardStyle = new TextButtonStyle(Styles.black5, Styles.flatOver, null, defFont());
    this.cardStyle.fontColor = Color.white.cpy();
    this.cardStyle.disabledFontColor = Color.gray.cpy();

    this.loadServers();

    // Java L64-78: button row [60 spacer][growX][Back][@server.add][growX]["?"]
    const infoButton = !Vars.steam && !Vars.mobile;
    if (infoButton) this.buttons.add().width(60);
    this.buttons.add().growX();
    this.addCloseButton(Vars.mobile ? 190 : 210);
    javaTextIconButton(this.buttons, bundleGet('server.add'), Icon.add, Styles.defaultt as TextButtonStyle, () => {
      this.renaming = null;
      this.addDialog.show();
    });
    this.buttons.add().growX();
    if (infoButton) {
      this.buttons.button('?', Styles.defaultt as TextButtonStyle, () => {
        UI.showInfo(bundleGet('join.info'));
      }).size(60, 64);
    }

    // Java L80-109: the add/edit server dialog
    this.addDialog = new BaseDialog(bundleGet('joingame.title'), javaDialogStyle());
    this.addDialog.cont.add(bundleGet('joingame.ip')).padRight(5).left();
    this.addField = this.addDialog.cont.field(appSettings().getString('ip', ''), (text) => {
      appSettings().putString('ip', text);
    }).size(320, 54).maxTextLength(100).get();
    this.addDialog.cont.row();
    this.addDialog.buttons.defaults().size(140, 60).pad(4);
    this.addDialog.buttons.button(bundleGet('cancel'), () => this.addDialog.hide());
    this.addDialog.buttons.button(bundleGet('ok'), () => {
      // Java L91-101: add new / rename, persist, rebuild cards
      if (this.renaming == null) {
        const server = new JoinServer();
        server.setIP(appSettings().getString('ip', ''));
        this.servers.push(server);
      } else {
        this.renaming.setIP(appSettings().getString('ip', ''));
      }
      this.saveServers();
      this.setupRemote();
      this.refreshRemote();
      this.addDialog.hide();
    }).disabled(() => appSettings().getString('ip', '').length === 0);
    this.addDialog.shown(() => {
      // Java L104-109: title + field swap when renaming
      this.addDialog.title.setText(this.renaming != null ? bundleGet('server.edit') : bundleGet('server.add'));
      if (this.renaming != null) {
        this.addField.setText(this.renaming.displayIP());
      }
    });

    // Java L111: keyDown(f5, this::refreshAll)
    this.keyDown(KeyCode.f5, () => this.refreshAll());

    this.shown(() => {
      this.setup();
      this.refreshAll();
      // Java L117-119: settings.getBoolOnce("joininfo") → ui.showInfo("@join.info")
      if (!Vars.steam) {
        appSettings().getBoolOnce('joininfo', () => UI.showInfo(bundleGet('join.info')));
      }
    });
  }

  // -- persistence (Java loadServers/saveServers L650-661, L734-736) --------

  private loadServers(): void {
    // Java: Core.settings.getJson("servers", Seq.class, Server.class, Seq::new)
    const data = appSettings().getJson<JoinServerData[]>('servers', []);
    this.servers = data.map((d) => JoinServer.fromData(d));
  }

  private saveServers(): void {
    appSettings().putJson('servers', this.servers.map((s) => s.toData()));
  }

  // -- layout helpers (Java columns L503-505, targetWidth L646-648) ----------

  /** Java columns(): clamp((int)((width / Scl.scl * 0.9) / targetWidth()), 1, 4).
   *  (renamed — `columns` clashes with the arc Table field) */
  private columnsCount(): number {
    const w = Core.graphics?.width ?? 800;
    return Math.max(1, Math.min(4, Math.trunc((w / Scl.scl * 0.9) / this.targetWidth())));
  }

  /** Java targetWidth(): min(width / Scl.scl * 0.9, 550). */
  private targetWidth(): number {
    const w = Core.graphics?.width ?? 800;
    return Math.min(w / Scl.scl * 0.9, 550);
  }

  // -- setup (Java L309-350) --------------------------------------------------

  private setup(): void {
    this.local.clearChildren();
    this.remote.clearChildren();
    this.global.clearChildren();
    this.hosts.clearChildren();
    const w = this.targetWidth();

    // Java L317: hosts.marginBottom(70f) — the button overlay needs room
    this.hosts.marginBottom(70);

    this.section(bundleGet('servers.local'), this.local, false);
    this.section(bundleGet('servers.remote'), this.remote, false);
    if (appSettings().getBool('communityservers', true)) {
      this.section(bundleGet('servers.global'), this.global, true);
    }

    const pane = new ScrollPane(this.hosts);
    pane.setFadeScrollBars(false);
    pane.setScrollingDisabled(true, false);

    this.setupRemote();

    this.cont.clearChildren();
    this.cont.table((t) => {
      // Java L333-346: name field + palette color button
      t.add(bundleGet('name')).padRight(10);
      t.field(appSettings().getString('name', ''), (text) => {
        Vars.player.name = text;
        appSettings().putString('name', text);
      }).grow().pad(8).maxTextLength(Vars.maxNameLength);
      const button = t.button(Styles.whiteui, Styles.squarei as ImageButtonStyle, 40, () => {
        new PaletteDialog().showPalette((color) => {
          Vars.player.color.setc(color); // Java player.color().set(color)
          appSettings().putInt('color-0', packRgba(color));
        });
      }).size(54).get() as ImageButton;
      button.update(() => {
        if (button.style != null) button.style.imageUpColor = Vars.player.color;
      });
    }).width(w).height(70).pad(4);
    this.cont.row();
    this.cont.add(pane).width((w + 5) * this.columnsCount() + 33).pad(0);
    this.cont.row();
  }

  /** Java section() (L352-377): accent label + collapse toggle + 3px divider. */
  private section(label: string, servers: Table, eye: boolean): void {
    const coll = new CollapserLite(servers, appSettings().getBool(`collapsed-${label}`, false));

    this.hosts.table((name) => {
      name.add(label).pad(10).growX().left().color(Pal.accent);

      if (eye) {
        // Java L360-364: show/hide hidden community servers
        const eyeBtn = name.button(Icon.eyeSmall, Styles.emptyi as ImageButtonStyle, () => {
          this.showHidden = !this.showHidden;
          this.refreshCommunity();
        }).size(40).right().padRight(3).get() as ImageButton;
        eyeBtn.update(() => {
          if (eyeBtn.style != null) {
            eyeBtn.style.imageUp = this.showHidden ? Icon.eyeSmall : Icon.eyeOffSmall;
          }
        });
        eyeBtn.tooltip(bundleGet('servers.showhidden'));
      }

      // Java L367-370: collapse toggle arrow
      const downBtn = name.button(Icon.downOpen, Styles.emptyi as ImageButtonStyle, () => {
        coll.toggle();
        appSettings().putBool(`collapsed-${label}`, coll.isCollapsed());
      }).size(40).right().padRight(10).get() as ImageButton;
      downBtn.update(() => {
        if (downBtn.style != null) {
          downBtn.style.imageUp = !coll.isCollapsed() ? Icon.upOpen : Icon.downOpen;
        }
      });
    }).growX();
    this.hosts.row();
    this.hosts.image(Styles.whiteui).growX().pad(5).padLeft(10).padRight(10).height(3).color(Pal.accent);
    this.hosts.row();
    this.hosts.add(coll).width((this.targetWidth() + 5) * this.columnsCount());
    this.hosts.row();
  }

  // -- remote server cards (Java setupRemote L145-207) ------------------------

  private setupRemote(): void {
    this.remote.clearChildren();

    for (const server of this.servers) {
      const button = this.remote.button(() => { /* card content */ }, this.cardStyle, () => {
        // Java L153-160: whole-card click connects (children guard)
        if (!childrenPressed(button)) {
          if (server.lastHost != null) {
            this.safeConnect(server.lastHost.address, server.lastHost.port, server.lastHost.version);
          } else {
            this.connect(server.ip, server.port);
          }
        }
      }).width(this.targetWidth()).growY().top().left().pad(4).get();

      if (this.remote.getChildren().length % this.columnsCount() === 0) {
        this.remote.row();
      }

      const inner = new Table(Styles.whiteui);
      inner.setColor(Pal.gray);
      button.clearChildren();
      button.add(inner).growX();

      // Java L173: "[accent]" + displayIP, outline style, wrap
      labelStyle(inner.add(`[accent]${server.displayIP()}`).left().padLeft(10).wrap().growX(), Styles.outlineLabel);

      // Java L175-201: reorder / refresh / edit / delete icon buttons
      inner.button(Icon.upOpen, Styles.emptyi as ImageButtonStyle, () => {
        this.moveRemote(server, -1);
      }).margin(3).padTop(6).top().right();
      inner.button(Icon.downOpen, Styles.emptyi as ImageButtonStyle, () => {
        this.moveRemote(server, 1);
      }).margin(3).pad(2).padTop(6).top().right();
      inner.button(Icon.refresh, Styles.emptyi as ImageButtonStyle, () => {
        this.refreshServer(server);
      }).margin(3).pad(2).padTop(6).top().right();
      inner.button(Icon.pencil, Styles.emptyi as ImageButtonStyle, () => {
        this.renaming = server;
        this.addDialog.show();
      }).margin(3).pad(2).padTop(6).top().right();
      inner.button(Icon.trash, Styles.emptyi as ImageButtonStyle, () => {
        // Java L195-200: ui.showConfirm("@confirm", "@server.delete", ...)
        showConfirmDialog(bundleGet('confirm'), bundleGet('server.delete'), () => {
          this.servers.splice(this.servers.indexOf(server), 1);
          this.saveServers();
          this.setupRemote();
          this.refreshRemote();
        });
      }).margin(3).pad(2).pad(6).top().right();

      button.row();
      // Java L205: server.content = button.table(t -> {}).grow().get()
      server.content = button.table(() => { /* filled by refreshServer */ }).grow().get();
    }
  }

  /** Java moveRemote (L209-227). */
  private moveRemote(server: JoinServer, sign: number): void {
    const index = this.servers.indexOf(server);
    if (index + sign < 0) return;
    if (index + sign > this.servers.length - 1) return;
    this.servers.splice(index, 1);
    this.servers.splice(index + sign, 0, server);
    this.saveServers();
    this.setupRemote();
    for (const other of this.servers) {
      if (other.lastHost != null) {
        this.setupServerCard(other, other.lastHost);
      } else {
        this.refreshServer(other);
      }
    }
  }

  private refreshAll(): void {
    this.refreshes++;
    this.refreshLocal();
    this.refreshRemote();
    if (appSettings().getBool('communityservers', true)) {
      this.refreshCommunity();
    }
  }

  // -- local/LAN section (Java refreshLocal L379-386, finishLocalHosts L558-568)
  // Browsers cannot UDP-broadcast (Java ArcNetProvider.discoverServers L298-314),
  // so after the vanilla 3s discovery window the section settles on the exact
  // vanilla no-hosts state: "@hosts.none" + a refresh button.

  private refreshLocal(): void {
    this.totalHosts = 0;
    this.local.clearChildren();
    this.local.background(null);
    // Java L384: "[accent]@hosts.discovering.any" + animated dots
    this.local.table(Styles.button, (t) => {
      t.label(() => `[accent]${bundleGet('hosts.discovering.any')}${stringsAnimated(4, 10, '.')}`).pad(10);
    }).growX();
    if (this.discoverTimer != null) clearTimeout(this.discoverTimer);
    // Java discoverHosts(..., 3000, ...) — 3s UDP window with no responses
    this.discoverTimer = setTimeout(() => this.finishLocalHosts(), 3000);
  }

  /** Java finishLocalHosts (L558-568). */
  private finishLocalHosts(): void {
    this.discoverTimer = null;
    if (this.totalHosts === 0) {
      this.local.clearChildren();
      this.local.background(Styles.button);
      this.local.add(bundleGet('hosts.none')).pad(10);
      this.local.add().growX();
      this.local.button(Icon.refresh, Styles.emptyi as ImageButtonStyle, () => this.refreshLocal())
        .pad(-12).padLeft(0).size(70);
    } else {
      this.local.background(null);
    }
  }

  // -- remote refresh (Java refreshRemote/refreshServer L237-256) --------------
  // W24-3: the vanilla info ping (UDP {-2,1} → writeServerData) runs through
  // the bridge UDP relay (net/server-info.ts pingServerInfo); a successful
  // ping renders the full Java buildServer card. When the info ping fails
  // (bridge down / server unreachable / no reply) the card degrades honestly:
  // the pre-info plain-RTT probe card when the bridge can still TCP-dial the
  // server, and the vanilla "@host.invalid" state when it cannot (L246).

  private refreshRemote(): void {
    for (const server of this.servers) {
      this.refreshServer(server);
    }
  }

  private refreshServer(server: JoinServer): void {
    if (server.content == null) return;
    server.content.clearChildren();
    server.content.background(whitePaneDrawable()).setColor(Pal.gray);
    // Java L240: "@server.refreshing" + animated dots
    labelStyle(
      server.content.label(() => `${bundleGet('server.refreshing')}${stringsAnimated(4, 11, '.')}`)
        .grow().center().padBottom(4),
      Styles.outlineLabel,
    );

    // Java L242: net.pingHost(ip, port, host -> setupServer(server, host), e -> ...)
    // failures fall through to the plain reachability probe below (W24-3)
    void pingServerInfo(server.ip, server.port).then((host) => {
      if (server.content == null) return;
      if (host != null) {
        this.setupServerCard(server, host);
        return;
      }
      // info ping failed — honest degradation: real TCP round-trip through
      // the bridge (vanilla chartBar "Nms" line, L303-305) when reachable
      void testProxyConnection({
        proxyUrl: currentProxyUrl(),
        host: server.ip,
        port: server.port,
        transport: 'websocket',
        timeoutMs: 4000,
      }).then((result) => {
        if (server.content == null) return;
        server.content.clearChildren();
        server.content.background(whitePaneDrawable()).setColor(Pal.gray);
        if (result.ok) {
          server.content.add(`${Iconc.chartBar} ${Math.max(1, Math.round(result.elapsedMs))}ms`).left();
        } else {
          // Java L246: "@host.invalid"
          server.content.add(bundleGet('host.invalid')).grow().center();
        }
      });
    });
  }

  /** Java setupServer (L258-262): remember the Host, rebuild the card. */
  private setupServerCard(server: JoinServer, host: Host): void {
    server.lastHost = host;
    if (server.content == null) return;
    server.content.clearChildren();
    this.buildServerCard(host, server.content, false, true);
  }

  /**
   * Java buildServer (L264-315) — the Host info card: name+version header row
   * over a whitePane body with description (≤3 newlines), players count,
   * "Map: X / mode" and the chartBar ping line. Used by the remote-server
   * cards (addName=true — the IP is already the card's own header) and by
   * local/community cards (addName=false).
   */
  private buildServerCard(host: Host, content: Table, local: boolean, addName: boolean): void {
    content.top().left();
    const isBanned = local && Vars.steam && host.description != null && host.description === '[banned]';
    const versionString = this.getVersionString(host) + (isBanned ? '[red] [banned]' : '');

    const twidth = this.targetWidth() - 40;

    content.background(null);

    const color = Pal.gray;

    if (addName) {
      content.table(Styles.whiteui, (t) => {
        t.left();
        t.setColor(color);
        // Java L280: (name + "   " + versionString).replace('\n', ' ')
        labelStyle(
          t.add((host.name + '   ' + versionString).replace(/\n/g, ' '))
            .padLeft(10).width(twidth).left().ellipsis(true),
          Styles.outlineLabel,
        );
      }).growX().height(36).row();
    }

    content.table(whitePaneDrawable(), (t) => {
      t.top().left();
      t.setColor(color);
      t.left();

      if (host.description.length > 0 && !isBanned) {
        // Java L288-300: limit newlines to 3
        let newlineCount = 0;
        let result = '';
        for (const c of host.description) {
          if (c === '\n') {
            newlineCount++;
            if (newlineCount < 3) result += c;
          } else {
            result += c;
          }
        }
        t.add(`[gray]${result}`).width(twidth).left().wrap();
        t.row();
      }

      // Java L305-307: "players" / "players.single" with colored counts
      const single = host.players === 1 && host.playerLimit <= 0;
      const count = (host.players === 0 ? '[lightgray]' : '[accent]') + host.players
        + (host.playerLimit > 0 ? `[lightgray]/[accent]${host.playerLimit}` : '') + '[lightgray]';
      t.add(`[lightgray]${bundleFormat(single ? 'players.single' : 'players', [count])}`).left().row();

      // Java L308: "Map: <mapname> / <mode|modeName>" (single line, clipped)
      const modeName = host.modeName == null ? this.hostModeName(host) : host.modeName;
      t.add((`[lightgray]${bundleFormat('save.map', [host.mapname])}[lightgray] / ${modeName}`).replace(/\n/g, ' '))
        .width(twidth).left().ellipsis(true).row();

      // Java L310-313: chartBar ping line (only when ping > 0)
      if (host.ping > 0) {
        labelStyle(t.add(`${Iconc.chartBar} ${host.ping}ms`).color(Pal.gray).left(), Styles.outlineLabel);
      }
    }).growY().growX().left().bottom();
  }

  /** Java `host.mode.toString()` — Gamemode enum name; out-of-range → 0
   *  (NetworkIO.readServerData L222 Gamemode.all clamp). */
  private hostModeName(host: Host): string {
    const mode = host.mode < GamemodeAll.length ? host.mode : 0;
    return Gamemode[mode];
  }

  // -- community section (Java refreshCommunity L388-460) ---------------------

  private refreshCommunity(): void {
    this.global.clearChildren();
    this.global.background(null);

    // Java L394-396: kick off the fetch if needed; the async result re-renders
    if (!communityServersFetched()) {
      const cur = this.refreshes;
      void fetchCommunityServers().then(() => {
        if (this.refreshes === cur) this.refreshCommunity();
      });
    }

    // Java L398-404: search row
    this.global.table((t) => {
      t.add(bundleGet('search')).padRight(10);
      const field = t.field(this.serverSearch, (text) => {
        // Java: text.trim().replaceAll(" +", " ").toLowerCase()
        this.serverSearch = text.trim().replace(/ +/g, ' ').toLowerCase();
      }).grow().pad(8).get();
      field.keyDown(KeyCode.enter, () => this.refreshCommunity());
      t.button(Icon.zoom, Styles.emptyi as ImageButtonStyle, () => this.refreshCommunity()).size(54);
    }).width((this.targetWidth() + 5) * this.columnsCount()).height(70).pad(4).row();

    const groups = cachedCommunityGroups();
    // Java L410-411: rotate the list so it doesn't always start identically
    for (let i = 0; i < groups.length; i++) {
      const group = groups[(i + Math.trunc(groups.length / 2)) % groups.length];
      const hidden = group.hidden();
      if (hidden && !this.showHidden) continue;

      // Java L447-451: groupTable header (created lazily on ping in Java;
      // created eagerly here — every listed address renders a card)
      const headerHolder = new Table();
      this.global.add(headerHolder).fillX().left().row();
      this.addHeader(headerHolder, group, hidden);

      const container = headerHolder.table(() => undefined).top().left().grow().get();
      for (const address of group.addresses) {
        this.addCommunityHost(group, address, container);
      }
    }
  }

  /** Java addHeader (L462-501): group name + line + favorite star + hide eye. */
  private addHeader(header: Table, group: ServerGroup, hidden: boolean): void {
    header.table((head) => {
      // Java L472: prioritized groups get the accent color
      const col = group.prioritized ? Pal.accent : Color.lightGray;
      if (group.name.length > 0) {
        head.add(group.name).color(col).padRight(4);
      }
      head.image(Styles.whiteui).height(3).growX().color(col);

      // Java L480-487: favorite star toggle
      const favorite = group.favorite();
      const starBtn = head.button(Icon.star, Styles.emptyi as ImageButtonStyle, () => {
        group.setFavorite(!group.favorite());
        if (starBtn.style != null) {
          starBtn.style.imageUpColor = group.favorite() ? Pal.accent : LIGHTISH_GRAY;
        }
      }).size(40).get() as ImageButton;
      if (starBtn.style != null) starBtn.style.imageUpColor = favorite ? Pal.accent : LIGHTISH_GRAY;

      // Java L490-497: hide-group eye toggle with tooltip
      const eyeBtn = head.button(hidden ? Icon.eyeOffSmall : Icon.eyeSmall, Styles.grayi as ImageButtonStyle, () => {
        group.setHidden(!group.hidden());
        if (eyeBtn.style != null) {
          eyeBtn.style.imageUp = group.hidden() ? Icon.eyeOffSmall : Icon.eyeSmall;
        }
        if (group.hidden() && !this.showHidden) {
          this.refreshCommunity();
        }
      }).size(40).get() as ImageButton;
      // Java: Tooltip(label(() -> !group.hidden() ? "@server.shown" : "@server.hidden"))
      eyeBtn.tooltipText = bundleGet(hidden ? 'server.hidden' : 'server.shown');
      eyeBtn.update(() => {
        eyeBtn.tooltipText = bundleGet(group.hidden() ? 'server.hidden' : 'server.shown');
      });
    }).width(this.targetWidth() * this.columnsCount()).padBottom(-2).row();
  }

  /**
   * Java addCommunityHost (L507-556). Without a UDP info ping the card shows
   * the server address as its title (the only identity the browser has) and
   * connects through the bridge on click; the [+] button still adds the
   * server to the remote list (Java L540-547).
   */
  private addCommunityHost(group: ServerGroup, address: string, container: Table): void {
    this.global.background(null);
    const w = this.targetWidth();
    container.left().top();

    // Java L427-428: "host:port" split with the default port fallback
    const parts = address.split(':');
    const isIpv6 = countChar(address, ':') > 1;
    let host = address;
    let port = Vars.port;
    if (!isIpv6 && parts.length === 2) {
      host = parts[0];
      const parsed = parseInt(parts[1], 10);
      if (Number.isFinite(parsed) && parsed > 0) port = parsed;
    }

    // Java search filter (L441-445) on name/description/map/mode — the
    // browser only has the group name + address
    if (this.serverSearch.length > 0) {
      const hay = `${group.name.toLowerCase()} ${address.toLowerCase()}`;
      if (!hay.includes(this.serverSearch)) return;
    }

    const button = container.button(() => { /* card body */ }, this.cardStyle, () => {
      // Java L516-529: disclaimer flow then safeConnect
      if (childrenPressed(button)) return;
      if (!appSettings().getBool('server-disclaimer', false)) {
        showConfirmDialog(bundleGet('warning'), bundleGet('servers.disclaimer'), () => {
          appSettings().putBool('server-disclaimer', true);
          this.safeConnect(host, port, -1);
        });
      } else {
        this.safeConnect(host, port, -1);
      }
    }).width(w).padBottom(7).padRight(4).top().left().growY().uniformY().get();

    const inner = new Table(Styles.whiteui);
    inner.setColor(Pal.gray);
    button.clearChildren();
    button.add(inner).height(45).growX();

    // Java L538: host.name + "   " + versionString — no ping ⇒ address only
    labelStyle(inner.add(address.replace(/\n/g, ' ')).left().padLeft(10).wrap().growX(), Styles.outlineLabel);

    // Java L540-547: [+] add to remote servers
    inner.button(Icon.add, Styles.emptyi as ImageButtonStyle, () => {
      const server = new JoinServer();
      server.setIP(`${host}:${port}`);
      this.servers.push(server);
      this.saveServers();
      this.setupRemote();
      this.refreshRemote();
    }).margin(3).pad(8).padRight(4).top().right();

    button.row();

    if (container.getChildren().length % this.columnsCount() === 0) {
      container.row();
    }
  }

  // -- connect (Java connect L588-614 / safeConnect L637-644 / reconnect
  //    L616-633 / NetClient handlers) ------------------------------------------

  /** Java JoinDialog.connect (L588-614) — full join via the arcnet client. */
  private connect(ip: string, port: number): void {
    // Java L589-592: name check
    if (Vars.player.name.trim().length === 0) {
      UI.showInfo(bundleGet('noname'));
      return;
    }

    this.lastIp = ip;
    this.lastPort = port;

    // Java L594-599: ui.loadfrag.show("@connecting") + cancel → disconnectQuietly
    this.overlay.show(bundleGet('connecting'));
    this.overlay.setButton(() => {
      this.overlay.hide();
      this.connectController?.cancel(); // netClient.disconnectQuietly()
    });

    // Java L601: ui.editor.hide()
    UI.editor?.hide();

    // Java L603: Time.runTask(2f, ...) — 2 ticks
    setTimeout(() => {
      // Java L604-605: logic.reset(); net.reset() — a clean slate for the
      // join (double-join resets any previous connection; net-client closes
      // the old WebSocket itself).
      state.reset();
      this.connectController = joinNet(ip, port, {
        // Java NetClient ConnectPacket build (core/NetClient.java L105-118)
        version: Version.build,
        versionType: Version.type,
        name: Vars.player.name,
        locale: localeString(),
        usid: getUsid(ip),
        uuid: platform.getUUID(),
        mobile: Vars.mobile,
        color: packRgba(Vars.player.color),
      }, {
        // arc Connect event (RegisterUDP confirmed — the ConnectPacket was
        // already sent by the client). NetClient.java L93-99.
        onEstablish: () => {
          this.overlay.setText(bundleGet('connecting.establish'));
          this.overlay.setButton(() => {
            this.overlay.hide();
            this.connectController?.cancel();
          });
        },
        // StreamBegin(type=world): NetClient.java L155-167 — showProgressBar,
        // setProgress(0)+snap, "@receiving.world" with the byte count.
        onWorldStreamBegin: (total) => {
          this.overlay.showProgressBar();
          this.overlay.setProgress(0);
          this.overlay.snapProgress();
          this.overlay.setText(bundleFormat('receiving.world', [formatByteCount(total)]));
        },
        // StreamChunk: Net.java L300-307 — setProgress(builder.progress())+snap.
        onWorldStreamProgress: (got, total) => {
          if (this.overlay.showingProgress()) {
            this.overlay.setProgress(total > 0 ? got / total : 0);
            this.overlay.snapProgress();
          }
        },
        // WorldStream complete → NetworkIO.loadWorld + finishConnecting both
        // ran in the client (connectConfirm sent, state already playing).
        // NetClient.java L145-153 + L683-696.
        onWorldLoaded: (viewPos) => {
          // W23-DR — the join's world stream rewrote Vars.player (readNetPlayer);
          // re-seed the player list registry's local row from it (Java's
          // Groups.player gets the entity from the same stream; the port's
          // registry is dialogs-players.ts resetNetPlayers).
          void import('./dialogs-players').then(({ resetNetPlayers, clearMockNet }) => {
            clearMockNet();
            resetNetPlayers();
          });
          // Java finishConnecting: ui.join.hide(); post(ui.loadfrag::hide)
          this.hide();
          this.addDialog.hide();
          this.overlay.hide();
          // Java relies on the server's respawn/setPosition packets for the
          // player unit; the port has no in-world sync yet, so the loadSave
          // enter-world steps run instead (documented deviation): HUD switch +
          // control.begin (input/camera/unit setup), then the camera goes to
          // the net player position (the Java analog is Call.setPosition).
          const scene = Core.scene;
          if (scene != null) UI.hideAll(scene);
          UI.showHUD();
          control.begin();
          // W19-A7: the stream's PlayerComp x/y is (0,0) on a fresh join (the
          // server positions the player via in-world setPosition packets, not
          // ported). Java's own fallback for a zero player position is the
          // team core (Control.java L97-107) — which control.begin() just
          // applied. Only override the unit/camera when the stream actually
          // carried a non-zero position; otherwise the camera was stomped to
          // the world corner (0,0) → the joined world rendered as a black
          // viewport (out-of-map space) even though the world data is fine.
          const hasView = viewPos.x !== 0 || viewPos.y !== 0;
          const unit = Vars.player.unit as { x?: number; y?: number } | null;
          if (unit != null && hasView && typeof unit.x === 'number' && typeof unit.y === 'number') {
            unit.x = viewPos.x;
            unit.y = viewPos.y;
          }
          if (hasView) {
            renderer.camera.position.set(viewPos.x, viewPos.y);
            renderer.clamp();
            renderer.camera.update();
          }
          console.log('[join] world loaded; entered server world at', viewPos.x.toFixed(1), viewPos.y.toFixed(1));
        },
        // W23-DR — packets 106/107 (Call.sendMessage / sendMessage(String,
        // String, Player)): NetClient.java L306-329 forwards the message to
        // ui.chatfrag.addMessage + Sounds.uiChat.play(). The server has
        // already colored the line (NetServer.java L77 chatFormatter:
        // "[coral][[" + coloredName + "[coral]]:[white] " + message), so it
        // arrives display-ready; the port's chatfrag formats it the same way.
        // Dynamic import — hud ↔ dialogs module-cycle discipline (see
        // dialogs-players.ts's own hud import).
        onChatMessage: (message) => {
          void import('./hud').then(({ chatfrag }) => {
            chatfrag.addMessage(message);
            getSound('uiChat').play();
          });
        },
        // W24-3 typecheck gap left by the JoinHandlers typing: packet 88
        // (Call.playerDisconnect) — NetClient.java L516-521 drops the player
        // entity; the port's player-list registry row goes with it
        // (dialogs-players.ts removeNetPlayer, already the documented handler).
        onPlayerDisconnect: (playerid) => {
          removeNetPlayer(playerid);
        },
        // Call.kick(KickReason) — NetClient.java L401-413. The client already
        // disconnected quietly; Java: logic.reset + (serverRestarting →
        // reconnect) + reason dialog + loadfrag.hide.
        onKickReason: (reason) => {
          state.reset();
          this.overlay.hide();
          const name = reason as KickReasonName;
          if (name === 'serverRestarting') {
            this.reconnect();
            return;
          }
          if (!kickReasonQuiet(name)) {
            const extra = bundleGet(`server.kicked.${name}.text`, '');
            if (extra.length > 0) {
              UI.showText(bundleGet(`server.kicked.${name}`), extra);
            } else {
              UI.showText(bundleGet('disconnect'), bundleGet(`server.kicked.${name}`));
            }
          }
        },
        // Call.kick(String) — NetClient.java L415-420.
        onKickString: (text) => {
          state.reset();
          this.overlay.hide();
          UI.showText(bundleGet('disconnect'), text);
        },
        // arc Disconnect event — NetClient.java L128-149: logic.reset, name
        // and color reloaded from settings, loadfrag hidden after 3s (the
        // overlay fades on its own), reason dialog.
        onDisconnected: (reason) => {
          // W23-DR — Java leaves Groups.player empty after logic.reset (the
          // entities die with the world); the registry clears the mock flag
          // so the list reverts to !net.active() hidden.
          void import('./dialogs-players').then(({ clearMockNet }) => clearMockNet());
          state.reset();
          Vars.player.name = appSettings().getString('name', '');
          Vars.player.color.rgba8888(appSettings().getInt('color-0', 0xffa108ff));
          this.overlay.hide();
          const title = reason === 'closed' ? bundleGet('disconnect.closed')
            : reason === 'timeout' ? bundleGet('disconnect.timeout')
              : bundleGet('disconnect.error');
          UI.showText(title, bundleGet('disconnect.closed'));
        },
        // Net.showError (net/Net.java L96-142): map the raw error to a bundle
        // message and show "[scarlet]connectfail\n\n[accent]{error}".
        onFail: (raw) => {
          const kind = classifyNetError(normalizeBridgeError(raw));
          console.warn('[join] connect failed:', raw, '→', kind);
          this.overlay.hide();
          UI.showText('', bundleFormat('connectfail', [bundleGet(kind)]));
        },
      });
    }, (2 / 60) * 1000);
  }

  /**
   * Java JoinDialog.reconnect (L616-633): show "@reconnecting" and retry every
   * second until the server is reachable. The reachability gate is vanilla's
   * net.pingHost — a UDP probe (ArcNetProvider.pingHostImpl L278-292) that is
   * impossible in a browser; the port retries after 1s without the gate
   * (documented deviation — the cancel button still aborts).
   */
  private reconnect(): void {
    if (this.lastIp == null || this.lastIp.length === 0) return;
    this.overlay.show(bundleGet('reconnecting'));
    if (this.reconnectTimer != null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.lastIp != null) this.connect(this.lastIp, this.lastPort);
    }, 1000);
    this.overlay.setButton(() => {
      this.overlay.hide();
      if (this.reconnectTimer != null) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
    });
  }

  /** Java safeConnect (L637-644). */
  private safeConnect(ip: string, port: number, version: number): void {
    if (version !== Version.build && Version.build !== -1 && version !== -1) {
      // Java L639-640: KickReason.clientOutdated/serverOutdated + server.versions
      const reason = version > Version.build ? 'server.kicked.clientOutdated' : 'server.kicked.serverOutdated';
      UI.showInfo(`[scarlet]${bundleGet(reason)}[]\n${bundleFormat('server.versions', [Version.build, version])}`);
    } else {
      this.connect(ip, port);
    }
  }

  /** Java getVersionString (L777-792) — the card's version annotation. */
  private getVersionString(host: Host): string {
    if (host.version === -1) {
      return bundleFormat('server.version', [bundleGet('server.custombuild'), '']);
    }
    if (host.version === 0) {
      return bundleGet('server.outdated');
    }
    if (host.version < Version.build && Version.build !== -1) {
      return `\n${bundleFormat('server.version', [host.version, host.versionType])} ${bundleGet('server.outdated')}`;
    }
    if (host.version > Version.build && Version.build !== -1) {
      return `\n${bundleFormat('server.version', [host.version, host.versionType])} ${bundleGet('server.outdated.client')}`;
    }
    if (host.version === Version.build && Version.type === host.versionType) {
      // not important
      return '';
    }
    return bundleFormat('server.version', [host.version, host.versionType === 'official' ? '' : host.versionType]);
  }
}

/** Java Pal.lightishGray (Pal.java L58). */
const LIGHTISH_GRAY = new Color().setHex('#a2a2a2');

let whitePane: Drawable | null = null;
/** Java Tex.whitePane — atlas region "white-pane". */
function whitePaneDrawable(): Drawable {
  if (whitePane == null) {
    const region = Core.atlas?.find('white-pane');
    whitePane = region != null ? new TextureRegionDrawable(region) : Styles.whiteui;
  }
  return whitePane;
}

/** Java NetClient locale resolution (core/NetClient.java L100-103). */
function localeString(): string {
  const loc = appSettings().getString('locale', 'default');
  if (loc === 'default' || loc.length === 0) {
    return typeof navigator !== 'undefined' ? navigator.language : 'en';
  }
  return loc;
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
