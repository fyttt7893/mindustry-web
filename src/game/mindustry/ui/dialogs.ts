/**
 * Dialogs — 1:1 ports of the Mindustry dialogs needed for the singleplayer
 * core loop (mindustry.ui.dialogs/*):
 *
 *   SettingsMenuDialog (+ SettingsTable inner class) — settings categories
 *   LanguageDialog      — bundle switching (hot-reloads the bundle)
 *   CustomGameDialog    — MapListDialog grid + MapPlayDialog (modes/rules/play)
 *   LoadDialog          — save slots with meta, delete, import/export
 *   SaveDialog          — save into a slot (SaveIO)
 *   PausedDialog        — pause menu
 *   GameOverDialog      — win/lose + stats + restart/menu
 *   JoinDialog          — adapted for the multiplayer PROXY (see
 *                         GAME_ARCHITECTURE "Multiplayer proxy"): proxy URL,
 *                         target host/port, transport, test connection.
 */
import { Core } from '@/game/core';
import { Group } from '@/game/arc/scene/element';
import { Table } from '@/game/arc/scene/table';
import type { Cell } from '@/game/arc/scene/table';
import { BaseDialog, Dialog } from '@/game/arc/scene/dialog';
import {
  Label, TextButton, Image, Button, ButtonGroup, Slider, CheckBox, TextField, ScrollPane, ImageButton,
} from '@/game/arc/scene/widgets';
import type { TextButtonStyle } from '@/game/arc/scene/widgets';
import type { Drawable } from '@/game/arc/scene/drawable';
import { TextureRegionDrawable } from '@/game/arc/scene/drawable';
import { Color } from '@/game/arc/graphics/color';
import { Texture } from '@/game/arc/graphics/texture';
import { TextureRegion } from '@/game/arc/graphics/region';
import { Pixmap } from '@/game/arc/graphics/pixmap';
import { Draw } from '@/game/arc/graphics/batch';
import { KeyCode } from '@/game/arc/input/input';
import { settings as sharedSettings } from '@/game/arc/settings';
import type { Settings } from '@/game/arc/settings';
import { Fi } from '@/game/arc/files/fi';
import { audio } from '@/game/arc/audio/audio';
import {
  state, State, GameRules, Gamemode, GamemodeAll, valid as gamemodeValid, hidden as gamemodeHidden,
} from '@/game/mindustry/core/state';
import { Vars, platform } from '@/game/mindustry/core/vars';
import { Events, ResetEvent } from '@/game/mindustry/core/events';
import { maps } from '@/game/mindustry/maps/maps';
import type { GameMap } from '@/game/mindustry/maps/maps';
import { SaveIO } from '@/game/mindustry/io/saveio';
import type { SaveMeta } from '@/game/mindustry/io/saveio';
import { Team } from '@/game/mindustry/core/teams';
import { startGame, loadSave, quitToMenu } from '@/game/mindustry/core/game';
import { UI, buttonOf, labelStyle } from './ui';
import { Styles, Pal } from './styles';
import { Icon } from './icons';
import { loadBundles } from '@/game/mindustry/core/bundles';
import { testProxyConnection, DEFAULT_PROXY_URL, type ProxyTransport } from '@/game/mindustry/net/net-client';

// ---------------------------------------------------------------------------
// shared helpers
// ---------------------------------------------------------------------------

function appSettings(): Settings {
  return (Core.settings as Settings | null) ?? sharedSettings;
}

function bundleGet(key: string, def?: string): string {
  const b = Core.bundle;
  if (b == null) return def ?? key;
  if (b.has(key)) return b.get(key);
  return def ?? key;
}

function bundleFormat(key: string, args: (string | number)[]): string {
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

// ---------------------------------------------------------------------------
// SettingsTable (SettingsMenuDialog.SettingsTable)
// ---------------------------------------------------------------------------

type StringProcessor = (i: number) => string;

interface SettingEntry {
  name: string;
  title: string;
  description: string | null;
  add: (table: SettingsTable) => void;
}

/** The Mindustry settings list widget (check/slider/text rows). */
export class SettingsTable extends Table {
  protected list: SettingEntry[] = [];

  constructor() {
    super();
    this.left();
  }

  sliderPref(name: string, def: number, min: number, max: number, s: StringProcessor, changed?: (v: number) => void): void {
    const title = bundleGet(`setting.${name}.name`, name);
    const description = Core.bundle?.has(`setting.${name}.description`)
      ? Core.bundle.get(`setting.${name}.description`) : null;
    this.list.push({
      name, title, description,
      add: (table) => {
        const slider = new Slider(min, max, 1, false);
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

        const stack = new Table();
        stack.add(slider).grow();
        stack.add(content).grow();
        const elem = table.add(stack).width(Math.min((Core.graphics?.width ?? 500) / 1.2, 500)).left().padTop(4).get();
        if (description != null && elem != null) elem.tooltipText = description;
        table.row();
      },
    });
    appSettings().defaults(name, def);
    this.rebuild();
  }

  checkPref(name: string, def: boolean, changed?: (v: boolean) => void): void {
    const title = bundleGet(`setting.${name}.name`, name);
    const description = Core.bundle?.has(`setting.${name}.description`)
      ? Core.bundle.get(`setting.${name}.description`) : null;
    this.list.push({
      name, title, description,
      add: (table) => {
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
        const elem = table.add(box).minWidth(Math.min((Core.graphics?.width ?? 500) / 1.2, 500)).fillX().height(45).left().padTop(7).get();
        if (description != null && elem != null) elem.tooltipText = description;
        table.row();
      },
    });
    appSettings().defaults(name, def);
    this.rebuild();
  }

  textPref(name: string, def: string, changed?: (v: string) => void): void {
    const title = bundleGet(`setting.${name}.name`, name);
    this.list.push({
      name, title, description: null,
      add: (table) => {
        const field = new TextField(appSettings().getString(name, def));
        field.changed(() => {
          appSettings().putString(name, field.getText());
          changed?.(field.getText());
        });
        const prefTable = table.table().left().padTop(3).get();
        prefTable.add(field);
        prefTable.label(() => title);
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

export function settingsDialog(): BaseDialog {
  const dialog = new BaseDialog(bundleGet('settings', 'Settings'));

  const game = new SettingsTable();
  const graphics = new SettingsTable();
  const sound = new SettingsTable();
  const dev = new SettingsTable();

  const prefs = new Table();
  prefs.top();
  prefs.margin(14);

  const menu = new Table(Styles.button);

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
    const isize = 30;

    menu.defaults().size(300, 60);
    menu.add(buttonOf(bundleGet('settings.game'), Icon.settings, style, isize, () => visible(0))).marginLeft(marg).row();
    menu.add(buttonOf(bundleGet('settings.graphics'), Icon.image, style, isize, () => visible(1))).marginLeft(marg).row();
    menu.add(buttonOf(bundleGet('settings.sound'), Icon.volumeUp, style, isize, () => visible(2))).marginLeft(marg).row();
    menu.add(buttonOf(bundleGet('settings.language'), Icon.chat, style, isize, () => UI.language.show())).marginLeft(marg).row();
    menu.add(buttonOf(bundleGet('settings.data'), Icon.save, style, isize, () => visible(3))).marginLeft(marg).row();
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

  dialog.shown(() => back());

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

  // ---- addSettings() ----
  sound.checkPref('alwaysmusic', false);
  sound.sliderPref('musicvol', 100, 0, 100, (i) => `${i}%`, (i) => {
    audio.musicVolume = i / 100;
  });
  sound.sliderPref('sfxvol', 100, 0, 100, (i) => `${i}%`, (i) => {
    audio.soundVolume = i / 100;
  });
  sound.sliderPref('ambientvol', 100, 0, 100, (i) => `${i}%`);

  game.sliderPref('saveinterval', 60, 10, 5 * 120, (i) => bundleFormat('setting.seconds', [i]));
  game.checkPref('savecreate', true);
  game.checkPref('blockreplace', true);
  game.checkPref('conveyorpathfinding', true);
  game.checkPref('hints', true);
  game.checkPref('backgroundpause', true);
  game.checkPref('buildautopause', false);
  game.checkPref('distinctcontrolgroups', true);
  game.checkPref('doubletapmine', false);
  game.checkPref('commandmodehold', true);
  game.checkPref('communityservers', true);

  graphics.sliderPref('uiEdgePadding', 0, 0, 100, (s) => `${s}px`);
  graphics.sliderPref('uiscale', 100, 25, 300, (s) => `${s}%`);
  graphics.sliderPref('screenshake', 4, 0, 8, (i) => `${i / 4}x`);
  graphics.sliderPref('fpscap', 240, 10, 245, (s) =>
    s > 240 ? bundleGet('setting.fpscap.none') : bundleFormat('setting.fpscap.text', [s]));
  graphics.sliderPref('chatopacity', 100, 0, 100, (s) => `${s}%`);
  graphics.sliderPref('lasersopacity', 100, 0, 100, (s) => `${s}%`);
  graphics.sliderPref('unitlaseropacity', 100, 0, 100, (s) => `${s}%`);
  graphics.sliderPref('bridgeopacity', 100, 0, 100, (s) => `${s}%`);

  graphics.checkPref('vsync', true);
  graphics.checkPref('fullscreen', false, (b) => {
    Core.graphics?.setFullscreen(b);
  });
  graphics.checkPref('effects', true);
  graphics.checkPref('atmosphere', true);
  graphics.checkPref('drawlight', true);
  graphics.checkPref('destroyedblocks', true);
  graphics.checkPref('blockstatus', false);
  graphics.checkPref('playerchat', true);
  graphics.checkPref('coreitems', true);
  graphics.checkPref('minimap', true);
  graphics.checkPref('smoothcamera', true);
  graphics.checkPref('detach-camera', false);
  graphics.checkPref('position', false);
  graphics.checkPref('mouseposition', false);
  graphics.checkPref('fps', false);
  graphics.checkPref('playerindicators', true);
  graphics.checkPref('showpings', true);
  graphics.checkPref('showotherbuildplans', true);
  graphics.checkPref('indicators', true);
  graphics.checkPref('showweather', true);
  graphics.checkPref('animatedwater', true);
  graphics.checkPref('bloom', true);
  graphics.checkPref('pixelate', false);
  graphics.checkPref('linear', true);
  graphics.checkPref('skipcoreanimation', false);
  graphics.checkPref('hidedisplays', false);

  dev.checkPref('console', false);
  dev.checkPref('drawhitboxes', false);
  dev.checkPref('showperformance', false);

  return dialog;
}

// ---------------------------------------------------------------------------
// LanguageDialog
// ---------------------------------------------------------------------------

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

/** Lists the available bundle locales (suffixes of bundle_*.properties). */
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
  out.sort((a, b) => languageDisplayName(a).localeCompare(languageDisplayName(b)));
  return out;
}

export function languageDialog(): BaseDialog {
  const dialog = new BaseDialog(bundleGet('settings.language'));
  dialog.addCloseButton();

  const host = new Table();
  const pane = new ScrollPane(host);
  pane.setScrollingDisabled(true, false);
  dialog.cont.add(pane).grow();

  const rebuild = (): void => {
    host.clearChildren();
    const group = new ButtonGroup<TextButton>();
    const current = appSettings().getString('locale', 'default');

    const defButton = new TextButton(bundleGet('default', 'Default'), Styles.flatTogglet as TextButtonStyle);
    defButton.clicked(() => {
      appSettings().putString('locale', 'default');
      void loadBundles('default')
        .then(() => UI.showInfoFade('[lightgray]Default[]'))
        .catch(() => UI.showInfoFade('[scarlet]failed[]'));
    });
    defButton.setChecked(current === 'default');
    host.add(defButton).size(400, 50).row();
    group.add(defButton);

    void availableLocales().then((locales) => {
      for (const loc of locales) {
        const button = new TextButton(languageDisplayName(loc), Styles.flatTogglet as TextButtonStyle);
        button.clicked(() => {
          if (appSettings().getString('locale', 'default') === loc) return;
          appSettings().putString('locale', loc);
          void loadBundles(loc)
            .then(() => UI.showInfoFade('[lightgray]' + languageDisplayName(loc) + '[]'))
            .catch(() => UI.showInfoFade('[scarlet]failed[]'));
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

  constructor() {
    super(bundleGet('customgame'));

    this.buttons.remove();
    this.addCloseListener();

    this.shown(() => this.setup());
  }

  private setup(): void {
    this.cont.clearChildren();

    this.rebuildMaps();

    const pane = new ScrollPane(this.mapTable);
    pane.setFadeScrollBars(false);
    pane.setScrollingDisabledX(true);

    const search = new Table();
    search.add(new Image(Icon.zoom ?? null));
    const field = new TextField('');
    field.changed(() => {
      const text = field.getText().trim().toLowerCase();
      this.searchString = text.length > 0 ? text : null;
      this.rebuildMaps();
    });
    field.setMaxLength(50);
    field.setMessageText(bundleGet('editor.search', 'search'));
    search.add(field).growX();

    // random map (generator or shuffled built-ins) — task addition
    search.add(buttonOf(bundleGet('map.random'), Icon.map, Styles.defaultt as TextButtonStyle, 30, () => {
      this.hide();
      void startGame(null, { mode: this.selectedGamemode });
    })).padLeft(8).minWidth(200);

    this.cont.add(search).growX();
    this.cont.row();
    this.cont.add(pane).padLeft(28).uniformX().grow().padBottom(64);
  }

  private rebuildMaps(): void {
    this.mapTable.clearChildren();
    this.mapTable.marginRight(12);

    const graphics = Core.graphics;
    const maxwidth = graphics != null ? Math.max(Math.floor(graphics.width / 230), 1) : 4;
    const mapsize = 200;
    let noMapsShown = true;

    const mapList = [...maps.all].sort((a, b) => a.plainName().localeCompare(b.plainName()));

    let i = 0;
    for (const map of mapList) {
      if (this.searchString != null && !map.plainName().toLowerCase().includes(this.searchString)) continue;
      noMapsShown = false;

      if (i % maxwidth === 0) this.mapTable.row();

      const button = new TextButton('', Styles.grayt as TextButtonStyle);
      button.getLabel().remove();
      button.clearChildren();
      button.margin(9);
      button.bottom();
      button.clicked(() => this.showMap(map));

      // gamemode icons row
      button.table((t) => {
        t.left();
        for (const mode of GamemodeAll) {
          if (gamemodeHidden(mode)) continue;
          const icon = Icon.icons.get(`mode${capitalize(Gamemode[mode])}Small`);
          if (gamemodeValid(mode, { spawns: map.spawns, teams: map.teams.size }) && icon != null) {
            t.add(new Image(icon)).size(16).pad(4);
          }
        }
        if (t.getChildren().length === 0) t.add().size(16).pad(4);
      }).left().row();

      const nameCell = button.add(map.name()).width(mapsize - 18).center();
      (nameCell.get() as Label).setEllipsis(true);
      button.row();
      button.add(new Image(Styles.whiteui)).growX().pad(4).color(Pal.gray);
      button.row();
      const previewImage = new Image(Core.atlas?.opt('nomap') ?? null, 'fit');
      button.add(previewImage).size(mapsize - 20);
      void maps.getPreview(map).then((pixmap) => {
        try {
          previewImage.setDrawable(new TextureRegionDrawable(pixmapRegion(pixmap)));
        } catch { /* GL not ready */ }
      });

      button.row();
      button.add(map.custom ? bundleGet('custom') : bundleGet('builtin')).color(Color.gray.cpy()).padTop(3);

      this.mapTable.add(button).width(mapsize).bottom().pad(8);
      i++;
    }

    if (noMapsShown) {
      this.mapTable.add(bundleGet('maps.none', 'No maps found.'));
    }
  }

  private showMap(map: GameMap): void {
    mapPlayDialog(map, (mode) => {
      this.selectedGamemode = mode;
    }).show();
  }
}

let customDialogInstance: CustomGameDialogImpl | null = null;

export function customGameDialog(): BaseDialog {
  if (customDialogInstance == null) customDialogInstance = new CustomGameDialogImpl();
  return customDialogInstance;
}

/**
 * MapPlayDialog — gamemode buttons, simplified rules editor (task spec:
 * waves / wave spacing / infinite resources / team select), preview + PLAY.
 */
export function mapPlayDialog(map: GameMap, onModeSelected?: (mode: Gamemode) => void): BaseDialog {
  const dialog = new BaseDialog(map.name());
  dialog.setFillParent(false);
  dialog.addCloseListener(); // back/escape once (buttons are rebuilt per show)

  let selectedGamemode: Gamemode = Gamemode.survival;
  if (!gamemodeValid(Gamemode.survival, { spawns: map.spawns, teams: map.teams.size })) {
    selectedGamemode = GamemodeAll.find((m) =>
      gamemodeValid(m, { spawns: map.spawns, teams: map.teams.size })) ?? Gamemode.survival;
  }

  let rules = map.applyRules(selectedGamemode);

  dialog.shown(() => {
    dialog.cont.clearChildren();
    dialog.buttons.clearChildren();

    const selmode = new Table();
    selmode.add(bundleGet('level.mode')).colspan(2);
    selmode.row();

    selmode.table(Styles.button, (modes) => {
      let i = 0;
      for (const mode of GamemodeAll) {
        if (gamemodeHidden(mode)) continue;
        const modeButton = new TextButton(gamemodeName(mode), Styles.flatToggleMenut as TextButtonStyle);
        modeButton.clicked(() => {
          selectedGamemode = mode;
          rules = map.applyRules(mode);
          onModeSelected?.(mode);
        });
        modeButton.update(() => modeButton.setChecked(selectedGamemode === mode));
        modeButton.setDisabled(!gamemodeValid(mode, { spawns: map.spawns, teams: map.teams.size }));
        modes.add(modeButton).size(140, 54);
        if (i++ % 2 === 1) modes.row();
      }
    });

    dialog.cont.add(selmode);
    dialog.cont.row();

    // simplified rules editor
    const rulesTable = new Table(Styles.button);
    rulesTable.margin(10);
    rulesTable.defaults().left();

    const wavesCheck = new CheckBox(bundleGet('rules.waves'));
    wavesCheck.setChecked(rules.waves);
    wavesCheck.changed(() => {
      rules.waves = wavesCheck.isChecked;
      rules.waveTimer = wavesCheck.isChecked;
    });
    rulesTable.add(wavesCheck).left().padBottom(6);
    rulesTable.row();

    rulesTable.add(bundleGet('rules.wavespacing')).left();
    const spacing = new Slider(10, 5 * 60 * 10, 60, false);
    spacing.setValue(Math.round(rules.waveSpacing / 60));
    const spacingLabel = new Label(`${Math.round(rules.waveSpacing / 60)}s`, Styles.outlineLabel);
    spacing.moved((v) => {
      rules.waveSpacing = Math.round(v) * 60;
      spacingLabel.setText(`${Math.round(v)}s`);
    });
    rulesTable.add(spacing).growX().padLeft(10);
    rulesTable.add(spacingLabel).padLeft(8);
    rulesTable.row();

    const infiniteCheck = new CheckBox(bundleGet('rules.infiniteresources'));
    infiniteCheck.setChecked(rules.infiniteResources);
    infiniteCheck.changed(() => {
      rules.infiniteResources = infiniteCheck.isChecked;
    });
    rulesTable.add(infiniteCheck).left().padBottom(6);
    rulesTable.row();

    rulesTable.add(bundleGet('editor.teams')).left();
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
      rulesTable.add(btn).size(40).pad(2);
      teamGroup.add(btn);
    }
    rulesTable.row();

    dialog.cont.add(rulesTable).growX();
    dialog.cont.row();

    // map preview
    const preview = new Image(Core.atlas?.opt('nomap') ?? null, 'fit');
    dialog.cont.add(preview).size(250);
    void maps.getPreview(map).then((pixmap) => {
      try {
        preview.setDrawable(new TextureRegionDrawable(pixmapRegion(pixmap)));
      } catch { /* GL not ready */ }
    });

    dialog.buttons.defaults().size(210, 64).pad(3);
    dialog.buttons.add(buttonOf(bundleGet('play'), Icon.play, Styles.defaultt as TextButtonStyle, 30, () => {
      dialog.hide();
      UI.custom.hide();
      void startGame(map, { rules, mode: selectedGamemode });
    })).size(210, 64);

    // back button rebuilt per show (buttons were cleared above)
    dialog.buttons.add(buttonOf(bundleGet('back'), Icon.left, Styles.defaultt as TextButtonStyle, 30, () => {
      dialog.hide();
    })).size(210, 64);

    dialog.pack();
    dialog.centerWindow();
  });

  return dialog;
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
    super(bundleGet('loadgame'));
    this.setup();
    this.shown(() => this.setup());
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
      const plainName = slot.meta.mapName || bundleGet('unknown');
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
          const autosaveBtn = new ImageButton(Icon.save ?? null, Styles.emptyTogglei);
          autosaveBtn.setChecked(slot.autosave);
          autosaveBtn.clicked(() => {
            slot.autosave = !slot.autosave;
            autosaveBtn.setChecked(slot.autosave);
          });
          t.add(autosaveBtn).right();

          const delBtn = new ImageButton(Icon.trash ?? null, Styles.emptyi);
          delBtn.clicked(() => {
            UI.showConfirm(bundleGet('confirm'), bundleGet('save.delete.confirm'), () => {
              void slot.fi.delete().then(() => this.rebuild());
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
        meta.add(bundleFormat('save.map', [color + plainName])).wrap().left();
        meta.row();
        meta.add(`${gamemodeName(mode)} / ${color} ${bundleFormat('save.wave', [color + slot.meta.wave])}`).wrap().left();
        meta.row();
        meta.add(bundleFormat('save.autosave', [color + bundleGet(slot.autosave ? 'on' : 'off')])).wrap().left();
        meta.row();
        meta.add(bundleFormat('save.playtime', [color + UI.formatTime((slot.meta.playtime / 1000) * 60)])).wrap().left();
        meta.row();
        meta.add(color + new Date(slot.meta.saved).toLocaleString()).wrap().left();
        meta.row();
      }).left().growX().width(250);

      button.clicked(() => {
        this.hide();
        UI.paused.hide();
        void loadSave(slot.fi).catch((e: unknown) => {
          console.error('[load]', e);
          UI.showInfo(bundleGet('save.corrupted', 'Corrupted save.'));
        });
      });
      this.slots.add(button).uniformX().fillX().pad(4).padRight(8).margin(10);

      if (++i % maxwidth === 0) this.slots.row();
    }

    if (!any) {
      this.slots.add(bundleGet('save.none', 'No saves found.'));
    }
    this.slots.pack();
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
// SaveDialog (save into a slot)
// ---------------------------------------------------------------------------

export function saveDialog(): BaseDialog {
  const dialog = new BaseDialog(bundleGet('savegame'));

  const build = (): void => {
    dialog.cont.clearChildren();
    const slots = new Table();
    const pane = new ScrollPane(slots);
    pane.setFadeScrollBars(false);

    void listSaves().then((saves) => {
      for (const slot of saves) {
        const button = new TextButton('', Styles.grayt as TextButtonStyle);
        button.getLabel().remove();
        button.clearChildren();
        button.defaults().left();
        button.add(`[accent]${slot.meta.mapName || bundleGet('unknown')}`).left().growX().width(230);
        button.row();
        button.add(`[lightgray]${bundleFormat('save.wave', [slot.meta.wave])} / ${UI.formatTime((slot.meta.playtime / 1000) * 60)}`).left();
        button.clicked(() => {
          void doSave(slot.fi, dialog);
        });
        slots.add(button).fillX().pad(4).margin(10).row();
      }

      const newButton = new TextButton('[accent]+ [] ' + bundleGet('savegame'), Styles.flatt as TextButtonStyle);
      newButton.clicked(() => {
        void doSave(Vars.saveDirectory.child(`${Date.now()}.${Vars.saveExtension}`), dialog);
      });
      slots.add(newButton).fillX().pad(4).margin(10).row();
      slots.pack();
    });

    dialog.cont.add(pane).grow();
  };

  dialog.shown(build);
  build();
  dialog.addCloseButton();
  return dialog;
}

async function doSave(fi: Fi, dialog: BaseDialog): Promise<void> {
  try {
    await SaveIO.save(fi);
    UI.showInfoFade(bundleGet('editor.saved', 'Saved!'));
    dialog.hide();
  } catch (e) {
    console.error('[save]', e);
    UI.showInfo(bundleGet('savefail', 'Failed to save game!'));
  }
}

// ---------------------------------------------------------------------------
// PausedDialog
// ---------------------------------------------------------------------------

class PausedDialogImpl extends BaseDialog {
  private saveDlg: BaseDialog | null = null;

  constructor() {
    super(bundleGet('menu'));

    this.shown(() => {
      state.set(State.paused);
      this.rebuild();
    });
    this.hidden(() => {
      if (state.isPaused) state.set(State.playing);
    });

    this.addCloseListener();
  }

  private rebuild(): void {
    this.cont.clearChildren();
    this.update(() => {
      if (state.isMenu && this.isShown()) this.hide();
    });

    const dw = 220;
    this.cont.defaults().width(dw).height(55).pad(5);

    const backCell = this.cont.add(buttonOf(bundleGet('back'), Icon.left, Styles.defaultt as TextButtonStyle, 30, () => this.hide()));
    backCell.get().name = 'back';
    this.cont.add(buttonOf(bundleGet('settings'), Icon.settings, Styles.defaultt as TextButtonStyle, 30, () => UI.settings.show())).get().name = 'settings';

    if (!state.isCampaign && !state.isEditor) {
      this.cont.row();
      this.cont.add(buttonOf(bundleGet('savegame'), Icon.save, Styles.defaultt as TextButtonStyle, 30, () => {
        if (this.saveDlg == null) this.saveDlg = saveDialog();
        this.saveDlg.show();
      }));
      this.cont.add(buttonOf(bundleGet('loadgame'), Icon.upload, Styles.defaultt as TextButtonStyle, 30, () => UI.loadGame.show()));
    }

    this.cont.row();
    this.cont.add(buttonOf(bundleGet('quit'), Icon.exit, Styles.defaultt as TextButtonStyle, 30, () => {
      UI.showConfirm(bundleGet('confirm'), bundleGet('quit.confirm'), () => {
        this.hide();
        void quitToMenu();
      });
    })).colspan(2).width(dw + 10);
  }
}

let pausedDialogInstance: PausedDialogImpl | null = null;

export function pausedDialog(): BaseDialog {
  if (pausedDialogInstance == null) pausedDialogInstance = new PausedDialogImpl();
  return pausedDialogInstance;
}

// ---------------------------------------------------------------------------
// GameOverDialog
// ---------------------------------------------------------------------------

class GameOverDialogImpl extends BaseDialog {
  private winner: Team | null = null;
  private hudShown = true;

  constructor() {
    super(bundleGet('gameover'));
    this.setFillParent(true);
    this.titleTable.remove();

    this.shown(() => {
      this.hudShown = UI.hudfrag?.shown ?? true;
      if (UI.hudfrag != null) UI.hudfrag.shown = false;
      this.rebuild();
    });
    this.hidden(() => {
      if (UI.hudfrag != null) UI.hudfrag.shown = this.hudShown;
    });

    Events.on(ResetEvent, () => this.hide());
  }

  showGameOver(winner: Team | null): void {
    this.winner = winner;
    state.afterGameOver = true;
    this.show();
  }

  private rebuild(): void {
    this.buttons.clearChildren();
    this.cont.clearChildren();
    this.buttons.margin(10);

    this.cont.table((t) => {
      if (state.rules.pvp && this.winner != null) {
        t.add(bundleFormat('gameover.pvp', [this.winner.coloredName()])).center().pad(6);
      } else {
        t.add(bundleGet('gameover')).center().pad(6);
      }
      t.row();

      t.pane((p) => {
        p.margin(13);
        p.left().defaults().left();
        p.background(Styles.black3);

        p.table((stats) => {
          const addStat = (name: string, value: number): void => {
            labelStyle(stats.add(name).left().pad(5).growX().height(50), Styles.outlineLabel);
            labelStyle(stats.add(`[accent]${value}[]`).right().pad(5).growX().height(50), Styles.outlineLabel);
            stats.row();
          };
          if (state.rules.waves) addStat(bundleGet('stats.wave'), state.stats.wavesLasted);
          addStat(bundleGet('stats.unitsCreated'), state.stats.unitsCreated);
          addStat(bundleGet('stats.enemiesDestroyed'), state.stats.enemyUnitsDestroyed);
          addStat(bundleGet('stats.built'), state.stats.buildingsBuilt);
          addStat(bundleGet('stats.destroyed'), state.stats.buildingsDestroyed);
          addStat(bundleGet('stats.deconstructed'), state.stats.buildingsDeconstructed);
        }).top().grow().row();
      }).grow().pad(12).top();
    }).center().minWidth(370).maxWidth(600).grow();

    this.buttons.defaults().size(160, 60).pad(3);
    this.buttons.add(buttonOf(bundleGet('restart', 'Restart'), Icon.play, Styles.defaultt as TextButtonStyle, 30, () => {
      this.hide();
      const rules = state.rules;
      const map = maps.byName(state.map.name);
      void startGame(map, { rules, mode: gamemodeFromRules(rules) });
    }));

    this.buttons.add(buttonOf(bundleGet('menu'), Icon.exit, Styles.defaultt as TextButtonStyle, 30, () => {
      this.hide();
      void quitToMenu();
    }));
  }
}

let gameOverInstance: GameOverDialogImpl | null = null;

export function gameOverDialog(): BaseDialog {
  if (gameOverInstance == null) gameOverInstance = new GameOverDialogImpl();
  return gameOverInstance;
}

/** GameOverDialog.show(Team) entry point. */
export function showGameOver(winner: Team | null): void {
  const dialog = gameOverDialog() as GameOverDialogImpl;
  dialog.showGameOver(winner);
}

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
    super(bundleGet('joingame'));
    this.addCloseButton();
    this.shown(() => this.setup());
  }

  private setup(): void {
    this.cont.clearChildren();

    const settings = appSettings();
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
      transportTable.add(button).size(110, 46).pad(2);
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

    this.buttons.defaults().size(190, 64).pad(3);
    this.buttons.add(buttonOf(bundleGet('connect', 'Connect'), Icon.play, Styles.defaultt as TextButtonStyle, 30, () => {
      const cfg = readConfig();
      settings.putString('ip', cfg.host);
      settings.putInt('port', cfg.port);
      settings.putString('proxyUrl', cfg.proxyUrl);
      this.status.setText('[accent]' + bundleGet('connecting', 'Connecting...'));
      void testProxyConnection(cfg).then((result) => {
        if (result.ok) {
          this.status.setText(`[accent]OK[] [lightgray](${Math.round(result.elapsedMs)}ms)[]`);
          UI.showInfoFade(`[accent]${cfg.host}:${cfg.port}[] ${bundleGet('ok')}`);
        } else {
          this.status.setText(`[scarlet]${result.error ?? 'failed'}[]`);
        }
      });
    }));

    this.buttons.add(buttonOf('Test', Icon.refresh ?? null, Styles.defaultt as TextButtonStyle, 30, () => {
      const cfg = readConfig();
      this.status.setText('[lightgray]...[]');
      void testProxyConnection(cfg).then((result) => {
        if (result.ok) {
          this.status.setText(`[accent]OK[] [lightgray](${Math.round(result.elapsedMs)}ms)[]`);
        } else {
          this.status.setText(`[scarlet]${result.error ?? 'failed'}[]`);
        }
      });
    }));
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
