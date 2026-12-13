/**
 * tooltable.ts — port of the MindustryX NewToolTable + AdvanceToolTable.
 *
 * Java sources: TinyLake/MindustryX
 *   - `src/mindustryX/features/ui/toolTable/NewToolTable.kt` L31-104 — the
 *     quick settings grid: a Table with `Styles.black6` background holding a
 *     GridTable whose buttons are `Vars.iconLarge`-sized. Upstream order
 *     L39-73: 信/S/观/版/雾/法/扫 (multiplayer chat commands — not ported),
 *     then the render toggles 块/兵/弹/效/墙 + `${Iconc.map}` minimap +
 *     `${Iconc.blockRadar}` radar; L75-101 the custom-buttons row with the
 *     `${Iconc.settings}` gear opening `Dialog("@settings")` filled by
 *     `SettingsV2.buildSettingsTable` (non-modal, centered, margin 16,
 *     ≤600×800). Only the ported features' buttons are present (the W20
 *     feature selection); every button keeps its upstream icon glyph,
 *     tooltip and checked-semantics (see each button below).
 *   - `src/mindustryX/features/SettingsV2.kt` L130-386 — the settings dialog
 *     content: search field + Icon.filter "only modified" toggle, categories
 *     (accent title + 3px underline, sorted by name — kt L370) with CheckPref
 *     checkboxes, SliderPref rows (kt L262-281: Stack(slider, title+value)),
 *     reset buttons (L152-155) and the ChoosePref slider row (L285-289).
 *     W22-M4 completion: the ported SliderPrefs (entityRender.unitHideMinHealth,
 *     block.healthBarMinHealth, damagePopup.minHealth, arcExtra.radarMode,
 *     arcExtra.radarSize — RenderExt.java L65/L78, DamagePopup.java L45,
 *     ArcRadar.java L51-54) now render as slider rows too.
 *   - `src/mindustryX/features/SettingsV2.kt` L389-416 bindQuickSettings —
 *     the radar button's shift/long-press quick settings panel (ArcRadar
 *     settings), W22-M4 port below.
 *   - `src/mindustryX/features/ui/toolTable/AdvanceToolTable.kt` L34-133 —
 *     the mappingTool window (W22-M4 completion):
 *       · L45 the yellow warning line;
 *       · L47-73 单位 row — 填满核心/清空核心 (L50-57, ported),
 *         克隆 (L58-70, NOT ported — needs Payload full-state IO copy),
 *         自杀 (L71, ported), 单位工厂-X (L72, NOT ported — UnitFactoryDialog);
 *       · L75-87 队伍 row — the 6 baseTeam switch buttons (L78-83, ported —
 *         Vars.player.team(team) per PlayerComp.java L266-271) and "+"
 *         more-teams (L84-86, NOT ported — TeamSelectDialog);
 *       · L89-111 建筑 row — 创世神/解禁/地形蓝图/瞬间完成 — NOT ported
 *         (LogicExt + build-plan APIs live in other agents' files / need
 *         updateBuildLogic; see the module footer);
 *       · L113-129 规则 row — map-info button (L116-119, NOT ported — needs
 *         Vars.ui.editor.build()), 无限火力 (L120-121, ported),
 *         编辑器 (L122-123, ported), 沙盒 (L124-125, ported),
 *         rules-edit button (L126-128, NOT ported — CustomRulesDialog);
 *       · L131-132 沙漏 row — TimeControl.draw (ported since W20).
 *
 * Deviations (documented):
 *   - The vanilla "minimap" toggle button (`${Iconc.map}`, kt L56) is not
 *     ported: this port's HUD minimap has no `Core.settings.minimap`
 *     visibility wiring (mindustry/ui/hud.ts, another agent's file) —
 *     handover item.
 *   - Custom quick-buttons (quickButtons.customButtons — chat/script macros)
 *     are not ported (multiplayer); the gear row shows the settings gear
 *     only, with the upstream 自定义指令 tooltip (kt L100).
 *   - The vanilla settings-menu "MindustryX" category (patch
 *     0022-HC-Settings, settings.category.settingV2) is ported since W22-M4b
 *     (initSettingsEntry below registers it through the dialogs.ts
 *     SettingsCategory registry — the mdtx-side counterpart of Settings.java
 *     L12-27); the in-game entry remains the gear button here (upstream
 *     NewToolTable.kt L82).
 *   - mappingTool skipped buttons stay documented per-row above (1:1 TODO
 *     list in W22-M4-PROGRESS.md); nothing renders that does not work.
 */
import { Table } from '@/game/arc/scene/table';
import { CheckBox, Slider, TextButton } from '@/game/arc/scene/widgets';
import { ClickListener, type InputEvent } from '@/game/arc/scene/element';
import { Dialog } from '@/game/arc/scene/dialog';
import { Core } from '@/game/core';
import { Color } from '@/game/arc/graphics/color';
import { KeyCode } from '@/game/arc/input/input';
import { Time } from '@/game/arc/util/time';
import { appSettings } from '@/game/mindustry/core/vars';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { Team } from '@/game/mindustry/core/teams';
import { content, ContentType } from '@/game/mindustry/core/content';
import { renderer } from '@/game/mindustry/graphics/renderer';
import * as blockrenderer from '@/game/mindustry/graphics/blockrenderer';
import { Styles, Pal } from '@/game/mindustry/ui/styles';
import { Icon, getUnicodeStr } from '@/game/mindustry/ui/icons';
import { UI } from '@/game/mindustry/ui/ui';
// W22-M4b — the vanilla settings-menu category registration (Settings.java
// L13 → SettingsMenuDialog.addCategory; dialogs.ts owns the vanilla port).
import { addSettingsCategory } from '@/game/mindustry/ui/dialogs';
import { mdt } from './mdtx-bundle';
import { GridTable, showFloatPanel } from './overlayui';
import {
  unitHidePref, noBulletShowPref, blockRenderLevelPref,
  damagePopupPref, healPopupPref, damagePopupMinHealthPref,
  spawnerShowPref, mouseInfoPref, overlayButtonPref,
  unitHideExcludePlayersPref, unitHideMinHealthPref,
  drawBarsPref, drawBarsMendPref, healthBarMinHealthPref,
  unitHealthBarPref, radarPref, radarModePref, radarSizePref,
  // W22-M4b P0 additions (settings.ts — all store-only pending hooks)
  damagePopupPlayerOnlyPref, invertMapClickPref,
  itemSelectionHeightPref, itemSelectionWidthPref,
  additionInventoryColumnsPref, minimapSizePref, staticShieldsBorderPref,
  allUnlockedPref, arcTurretPlaceCheckPref, arcTurretPlacementItemPref,
  maxSchematicSizePref, autoSelectSchematicPref,
  hiddenItemTransparencyPref, overdriveZoneTransparencyPref,
  mendZoneTransparencyPref, logicDisplayNoBorderPref, renderSortPref,
  type CheckPref, type SliderPref,
} from './settings';
import { drawTimeControl } from './timecontrol';
import type { Item } from '@/game/mindustry/type/types';

/** Vars.java L139: iconLarge = 8*5, iconMed = 8*4 (Scl.scl() is 1 on web). */
const iconLarge = 8 * 5;
const iconMed = 8 * 4;

/** `${Iconc.settings}` (icons.properties 59388=settings|icon-settings). */
const settingsGlyph = '\uE87C';
/** `${Iconc.blockRadar}` (icons.properties 63149=radar|block-radar-ui). */
const radarGlyph = '\uF6ED';

// ---------------------------------------------------------------------------
// the settings dialog (SettingsV2.buildSettingsTable, NewToolTable.kt L82-99)
// ---------------------------------------------------------------------------

/** One SettingsV2 row: category + title + buildUI + modified (SettingsV2.Data). */
interface SettingRow {
  /** SettingsV2 Data.category — the name up to the first dot (kt L161). */
  category: string;
  /** Data.title — bundle settingV2.<name>.name (kt L162). */
  title: string;
  /** Data.buildUI() — the row element. */
  build(table: Table): void;
  /** Data.modified — `get() != default` (the onlyModified filter, kt L180). */
  modified(): boolean;
}

/** SettingsV2.addResetButton (SettingsV2.kt L152-155): Icon.undo, disabled
 * while at the default, tooltip "@settingV2.reset". */
function resetButton(t: Table, reset: () => void, disabled: () => boolean): void {
  const cell = t.button(Icon.undo, Styles.clearNonei, reset)
    .fillY().padLeft(8).tooltip(mdt('mdtx.settings.reset'));
  cell.get().setDisabled(disabled);
}

/** SettingsV2.CheckPref.UI (SettingsV2.kt L231-246): a CheckBox row. */
function checkRow(category: string, title: string, pref: CheckPref): SettingRow {
  return {
    category,
    title,
    modified: () => pref.isModified(),
    build(t: Table): void {
      const box = new CheckBox(title);
      box.changed(() => pref.set(box.isChecked));
      box.update(() => box.setChecked(pref.get()));
      t.add(box);
      t.add().expandX();
      resetButton(t, () => pref.set(pref.getDefault()), () => !pref.isModified());
    },
  };
}

/**
 * SettingsV2.SliderPref.UI (SettingsV2.kt L262-281): Stack(slider, content)
 * where content = title (left) + labelMap(value) (right), minWidth 220,
 * growX, then the reset button. ChoosePref reuses this — its labelMap shows
 * the value names.
 */
function sliderRow(category: string, title: string, pref: SliderPref): SettingRow {
  return {
    category,
    title,
    modified: () => pref.isModified(),
    build(t: Table): void {
      const slider = new Slider(pref.min, pref.max, pref.step, false);
      slider.setValue(pref.get(), false);
      slider.moved((v) => pref.set(Math.trunc(v)));
      slider.update(() => slider.setValue(pref.get(), false));

      const contentTable = new Table();
      contentTable.touchable = 'disabled';
      contentTable.add(title).left().growX();
      contentTable.label(() => pref.labelMap(pref.get()))
        .padLeft(10).right();

      t.stack(slider, contentTable).minWidth(220).growX();
      resetButton(t, () => pref.set(pref.getDefault()), () => !pref.isModified());
    },
  };
}

/** The ported SettingsV2.ALL subset (upstream key per row in the comments). */
function settingRows(): SettingRow[] {
  return [
    // -- VarsX flat keys (VarsX.kt L62-114; category "" — no dot in the key,
    // SettingsV2.kt L161 category = "" → no category header). W22-M4b.
    sliderRow('', mdt('mdtx.settings.additionInventoryColumns'), additionInventoryColumnsPref),
    sliderRow('', mdt('mdtx.settings.minimapSize'), minimapSizePref),
    checkRow('', mdt('mdtx.settings.staticShieldsBorder'), staticShieldsBorderPref),
    checkRow('', mdt('mdtx.settings.allUnlocked'), allUnlockedPref),
    checkRow('', mdt('mdtx.settings.arcTurretPlaceCheck'), arcTurretPlaceCheckPref),
    checkRow('', mdt('mdtx.settings.arcTurretPlacementItem'), arcTurretPlacementItemPref),
    sliderRow('', mdt('mdtx.settings.maxSchematicSize'), maxSchematicSizePref),
    checkRow('', mdt('mdtx.settings.autoSelectSchematic'), autoSelectSchematicPref),
    // arcExtra.* (ArcRadar.java L51-54) — W22-M4
    sliderRow('arcExtra', mdt('mdtx.settings.arcExtra.radarMode'), radarModePref),
    sliderRow('arcExtra', mdt('mdtx.settings.arcExtra.radarSize'), radarSizePref),
    // block.* (RenderExt.java L74-81, upstream order) — the W22-M4b
    // transparency trio sits before healthBarMinHealth like upstream
    sliderRow('block', mdt('mdtx.settings.block.hiddenItemTransparency'), hiddenItemTransparencyPref),
    sliderRow('block', mdt('mdtx.settings.block.overdriveZoneTransparency'), overdriveZoneTransparencyPref),
    sliderRow('block', mdt('mdtx.settings.block.mendZoneTransparency'), mendZoneTransparencyPref),
    sliderRow('block', mdt('mdtx.settings.block.healthBarMinHealth'), healthBarMinHealthPref),
    // block.renderLevel — ChoosePref (RenderExt.java L80 + SettingsV2.kt L285-289)
    sliderRow('block', mdt('mdtx.settings.block.renderLevel'), blockRenderLevelPref),
    checkRow('block', mdt('mdtx.settings.block.logicDisplayNoBorder'), logicDisplayNoBorderPref),
    // damagePopup.* (DamagePopup.java L41-45, upstream order: enable,
    // playerOnly, showHeal, minHealth)
    checkRow('damagePopup', mdt('mdtx.settings.damagePopup.enable'), damagePopupPref),
    checkRow('damagePopup', mdt('mdtx.settings.damagePopup.playerOnly'), damagePopupPlayerOnlyPref),
    checkRow('damagePopup', mdt('mdtx.settings.damagePopup.showHeal'), healPopupPref),
    sliderRow('damagePopup', mdt('mdtx.settings.damagePopup.minHealth'), damagePopupMinHealthPref),
    // debug.* (RenderExt.java L73 + bundle L191-193) — W22-M4b
    checkRow('debug', mdt('mdtx.settings.debug.renderSort'), renderSortPref),
    // entityRender.* (RenderExt.java L60-65)
    checkRow('entityRender', mdt('mdtx.settings.entityRender.unitHide'), unitHidePref),
    checkRow('entityRender', mdt('mdtx.settings.entityRender.unitHideExcludePlayers'), unitHideExcludePlayersPref),
    sliderRow('entityRender', mdt('mdtx.settings.entityRender.unitHideMinHealth'), unitHideMinHealthPref),
    checkRow('entityRender', mdt('mdtx.settings.entityRender.noBulletShow'), noBulletShowPref),
    // gameUI.* (RenderExt.java L67-70 + OverlayUI.kt L451 + LogicExt.java L26
    // + VarsX.kt L86-93, bundle order L106-119)
    checkRow('gameUI', mdt('mdtx.settings.gameUI.spawnerWaveDisplay'), spawnerShowPref),
    checkRow('gameUI', mdt('mdtx.settings.gameUI.mouseInfo'), mouseInfoPref),
    checkRow('gameUI', mdt('mdtx.settings.gameUI.invertMapClick'), invertMapClickPref),
    sliderRow('gameUI', mdt('mdtx.settings.gameUI.itemSelectionHeight'), itemSelectionHeightPref),
    sliderRow('gameUI', mdt('mdtx.settings.gameUI.itemSelectionWidth'), itemSelectionWidthPref),
    checkRow('gameUI', mdt('mdtx.settings.gameUI.overlayButton'), overlayButtonPref),
    // old ARC settings MindustryX surfaces (bundle setting.*.name)
    checkRow('arc', mdt('mdtx.settings.blockBars'), drawBarsPref),
    checkRow('arc', mdt('mdtx.settings.blockBarsMend'), drawBarsMendPref),
    checkRow('arc', mdt('mdtx.settings.unitHealthBar'), unitHealthBarPref),
  ];
}

/** The category header (SettingsV2.CategoryUI.buildUI, SettingsV2.kt L335-343). */
function categoryHeader(t: Table, title: string): void {
  t.add(title).color(Pal.accent).padTop(10).padBottom(5).center().row();
  t.image(Styles.accentDrawable, Pal.accent).growX().height(3).padBottom(10).row();
}

/**
 * SettingsV2.buildSettingsTable (SettingsV2.kt L348-386): a search row
 * (Icon.zoom + field + the Icon.filter onlyModified toggle) above the
 * categorized setting rows, rebuilt on every search/filter change.
 */
function buildSettingsTable(): Table {
  const root = new Table();
  const searchTable = root.table().growX().get();
  root.row();
  const contentTable = root.table().growX().get();
  root.row();

  let settingSearch = '';
  let onlyModified = false;
  const rebuildContent = (): void => {
    contentTable.clearChildren();
    const categories = new Map<string, SettingRow[]>();
    for (const row of settingRows()) {
      if (onlyModified && !row.modified()) continue;
      if (settingSearch.length > 0) {
        // SettingsV2.kt L362-364 — match against the category + setting name
        const q = settingSearch.toLowerCase();
        const rowText = `${row.category} ${row.title}`.toLowerCase();
        if (!rowText.includes(q)) continue;
      }
      const list = categories.get(row.category) ?? [];
      list.push(row);
      categories.set(row.category, list);
    }
    // kt L370: categories.entries.sortedBy { it.key }
    for (const [key, rows] of [...categories.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      contentTable.table((cat) => {
        // CategoryUI.buildUI (kt L335-337): the header renders only for a
        // NON-empty category key — the VarsX flat keys (no dot → "") skip it.
        if (key.length > 0 && rows.length > 0) {
          categoryHeader(cat, mdt(`mdtx.settings.cat.${key}`));
        }
        for (const row of rows) {
          cat.table((r) => row.build(r)).growX().padBottom(4).row();
        }
      }).growX().padBottom(8).row();
    }
  };

  searchTable.image(Icon.zoom);
  searchTable.field('', (text) => {
    settingSearch = text;
    rebuildContent();
  }).growX();
  searchTable.button(Icon.filter, Styles.squareTogglei, iconMed, () => {
    onlyModified = !onlyModified;
    rebuildContent();
  }).checked(() => onlyModified).tooltip(mdt('mdtx.settings.onlyModified'));

  rebuildContent();
  return root;
}

/** NewToolTable.kt L82-99 — the gear's "@settings" dialog (non-modal). */
export function showMindustryXSettings(): void {
  const scene = Core.scene;
  if (scene == null) return;

  const dialog = new Dialog(UI.get('settings'));
  const content = buildSettingsTable();
  dialog.cont.pane(content).grow().row();
  dialog.cont.button(UI.get('close'), Icon.left, () => dialog.hide()).fillX().row();
  dialog.closeOnBack();
  dialog.isModal = false;
  dialog.margin(16);
  dialog.show();
  // width = parent.width.coerceAtMost(600), height ≤ 800 (kt L97-98)
  dialog.update(() => {
    dialog.setWidth(Math.min(scene.getWidth(), 600));
    dialog.setHeight(Math.min(scene.getHeight(), 800));
  });
}

// ---------------------------------------------------------------------------
// Settings.addSettings (Settings.java L12-27) — the vanilla settings-menu entry
// ---------------------------------------------------------------------------

/**
 * Settings.java L13-25: registers the "MindustryX" category (bundle
 * settings.category.settingV2 = "[gold]MindustryX", Icon.box) into the
 * vanilla settings menu (ui.settings.getCategories().add) — the SAME
 * SettingsV2 table the quickTool gear dialog shows, plus the L20
 * `add().width(500).row()` spacer. The port registers through the dialogs.ts
 * category registry (vanilla SettingsMenuDialog.addCategory, L318-333);
 * only ?mdtx=true sessions call this (index.ts activate() — UIExt.java L37
 * calls Settings.addSettings() right after UIExtKt.init()), so vanilla
 * sessions keep the unmodified vanilla menu.
 */
export function initSettingsEntry(): void {
  addSettingsCategory({
    name: mdt('settings.category.settingV2'),
    icon: Icon.box,
    build: () => {
      const table = buildSettingsTable();
      // Settings.java L20 — the 500-width spacer row under the settings table.
      table.add().width(500).row();
      return table;
    },
  });
}

// ---------------------------------------------------------------------------
// bindQuickSettings (SettingsV2.kt L389-416) — the radar button's quick panel
// ---------------------------------------------------------------------------

/**
 * SettingsV2.bindQuickSettings (kt L389-416): an added ClickListener that on
 * shift-click (KeyCode.shiftLeft held) or a >500ms press shows a float panel
 * with the given settings rows (upstream REPLACES the Button's constructor
 * clickListener — the plain action listener added by Table.button() keeps
 * running on every click, so a long press both toggles the feature and opens
 * the panel; replicated as-is).
 */
function bindQuickSettings(button: Table, settings: SliderPref[]): void {
  let startTime = Number.MAX_SAFE_INTEGER;
  button.addListener(new class extends ClickListener {
    // kt L392-399: touchDown records the press time (upstream calls super
    // for the pressed-tracking; the returned flag gates the recording)
    touchDown(e: InputEvent, x: number, y: number, pointer: number, btn: KeyCode | null): boolean {
      if (super.touchDown(e, x, y, pointer, btn)) {
        startTime = Time.millis();
        return true;
      }
      return false;
    }
    // kt L401-413 clicked — shift or >500ms press opens the settings panel
    clicked(_e: InputEvent, _x: number, _y: number): void {
      const input = Core.input;
      const shift = input != null && input.keyDown(KeyCode.shiftLeft);
      if (shift || Time.timeSinceMillis(startTime) > 500) {
        showFloatPanel((t) => {
          for (const pref of settings) {
            // upstream L403-407: settings.forEach { add(it.ui.buildUI()) } —
            // the full slider row (title + labelMap value)
            const row = sliderRow('arcExtra', pref.title(), pref);
            row.build(t);
            t.row();
          }
        });
      }
    }
  }());
}

// ---------------------------------------------------------------------------
// NewToolTable (NewToolTable.kt L31-104)
// ---------------------------------------------------------------------------

/** NewToolTable toggle — flatToggleMenut + checked provider (kt L110-113). */
function toggleButton(
  grid: Table, icon: string, tooltip: string,
  checked: () => boolean, action: () => void,
): void {
  grid.button(icon, Styles.flatToggleMenut, action)
    .checked(() => checked())
    .tooltip(tooltip);
}

/** NewToolTable plain button — cleart style (kt L106-108). */
function plainButton(grid: Table, icon: string, tooltip: string, action: () => void): void {
  grid.button(icon, Styles.cleart, action).tooltip(tooltip);
}

/** The quickTool window content (NewToolTable.init L34-103, ported subset). */
export function buildNewToolTable(): Table {
  const root = new Table(Styles.black6);
  const grid = new GridTable();
  root.add(grid).growX().row();
  grid.defaults().size(iconLarge);

  // L51-56 — the ported render toggles, in upstream order
  toggleButton(grid, '块', mdt('mdtx.tool.blockRender'),
    () => blockRenderLevelPref.get() > 0,
    () => {
      // RenderExt.blockRenderLevel0.cycle(): (get()+1) % 3 (no upstream
      // announce — the port keeps the level announcement from W20)
      blockRenderLevelPref.cycle();
      UI.announce(mdt(`mdtx.blockLevel.${blockRenderLevelPref.get()}`), 2);
    });
  toggleButton(grid, '兵', mdt('mdtx.tool.unitShow'),
    () => !unitHidePref.get(), () => unitHidePref.toggle());
  toggleButton(grid, '弹', mdt('mdtx.tool.bulletShow'),
    () => !noBulletShowPref.get(), () => noBulletShowPref.toggle());
  toggleButton(grid, '效', mdt('mdtx.tool.effectsShow'),
    () => renderer.enableEffects,
    () => {
      // Settings.toggle("effects") + Java Renderer.update applying it (the
      // port pushes the value instead of polling — dialogs.ts applyGraphics
      // is the vanilla equivalent)
      const next = !appSettings().getBool('effects', true);
      appSettings().putBool('effects', next);
      renderer.enableEffects = next;
    });
  toggleButton(grid, '墙', mdt('mdtx.tool.darknessShow'),
    () => blockrenderer.enableDarkness,
    () => blockrenderer.setEnableDarkness(!blockrenderer.enableDarkness));
  // L58 — the radar button: plain (not checked), toggles ArcRadar.mobileRadar;
  // kt L58-60 `bindQuickSettings(it, ArcRadar.settings)` → the shift/long-press
  // panel with the mode/size sliders
  const radarCell = grid.button(getUnicodeStr('radar') || radarGlyph, Styles.cleart,
    () => radarPref.toggle());
  radarCell.tooltip(mdt('mdtx.tool.radar'));
  bindQuickSettings(radarCell.get() as Table, [radarModePref, radarSizePref]);

  // L75-101 — the custom-buttons GridTable row; only the settings gear is
  // ported (custom chat/script macros are multiplayer-only)
  const custom = new GridTable();
  custom.defaults().size(iconLarge);
  plainButton(custom, settingsGlyph, mdt('mdtx.tool.customButtons'), () => showMindustryXSettings());
  root.add(custom).fillX().row();

  return root;
}

// ---------------------------------------------------------------------------
// AdvanceToolTable — the mappingTool window (AdvanceToolTable.kt L34-133)
// ---------------------------------------------------------------------------

/** The player team's first core (Java Vars.player.core()). */
interface CoreLike {
  items: { set(item: Item, amount: number): void; clear(): void } | null;
  storageCapacity: number;
}

function playerCore(): CoreLike | null {
  const cores = state.teams.get(Vars.player.team).cores as CoreLike[];
  return cores.length > 0 ? cores[0] : null;
}

/** PlayerComp.java L266-271 `player.team(team)` — team + controlled unit. */
function setPlayerTeam(team: Team): void {
  Vars.player.team = team;
  const unit = Vars.player.unit as { team?: Team } | null;
  if (unit != null) unit.team = team;
}

/** A structural view of the controlled unit (the 自杀 button). */
interface PlayerUnitLike { kill(): void; dead: boolean; }

/**
 * The mappingTool window content (W22-M4 completion — the portable subset of
 * AdvanceToolTable.kt L34-133; see the file header for the per-button TODO
 * list). Layout 1:1: warning line (colspan 2), then per section a
 * [label, buttons-table(growX)] row.
 */
export function buildAdvanceToolTable(): Table {
  const root = new Table(Styles.black6);
  // kt L45 — the yellow warning line
  root.add(mdt('mdtx.mapping.warning')).color(Color.yellow).colspan(2).row();

  // kt L47-73 — 单位 row
  root.add(mdt('mdtx.mapping.unit'));
  root.table((t) => {
    t.defaults().size(iconMed).pad(4);
    // kt L50-53 — 填满核心: core.items[item] = core.storageCapacity
    t.button(`${getUnicodeStr('copper')}+`, Styles.cleart, () => {
      const core = playerCore();
      if (core == null) return;
      for (const item of content.byType(ContentType.item) as Item[]) {
        if (core.items != null) core.items.set(item, core.storageCapacity);
      }
    }).tooltip(mdt('mdtx.mapping.fillCore'));
    // kt L54-57 — 清空核心: core.items.clear()
    t.button(`${getUnicodeStr('copper')}[red]-`, Styles.cleart, () => {
      const core = playerCore();
      if (core == null) return;
      core.items?.clear();
    }).tooltip(mdt('mdtx.mapping.clearCore'));
    // kt L58-70 — 克隆 (Payload full-state IO copy) — NOT ported, TODO
    // kt L71 — 自杀: if (!player.dead()) player.unit().kill()
    t.button(`${getUnicodeStr('gamma')}[red]×`, Styles.cleart, () => {
      const unit = Vars.player.unit as PlayerUnitLike | null;
      if (unit != null && !unit.dead) unit.kill();
    }).tooltip(mdt('mdtx.mapping.suicide'));
    // kt L72 — 单位工厂-X (UnitFactoryDialog) — NOT ported, TODO
  }).growX();
  root.row();

  // kt L75-87 — 队伍 row
  root.add(mdt('mdtx.mapping.team'));
  root.table((t) => {
    t.defaults().size(iconMed).maxWidth(120).pad(4).padRight(8);
    for (const team of Team.baseTeams) {
      if (team == null) continue;
      // kt L79-83: flatToggleMenut, checked player.team() === team, label
      // colored by the team color (upstream label.setColor; coloredName()
      // markup is the port's equivalent)
      const cell = t.button(team.coloredName(), Styles.flatToggleMenut, () => setPlayerTeam(team));
      cell.checked(() => Vars.player.team === team);
      const label = (cell.get() as TextButton).getLabel();
      label.setWrap(false);
    }
    // kt L84-86 — "+" more-teams (TeamSelectDialog) — NOT ported, TODO
  }).growX();
  root.row();

  // kt L89-111 — 建筑 row (创世神/解禁/地形蓝图/瞬间完成) — none portable, TODO

  // kt L113-129 — 规则 row
  root.add(mdt('mdtx.mapping.rules'));
  root.table((t) => {
    t.defaults().pad(4).padRight(8);
    // kt L116-119 — map-info button (needs Vars.ui.editor.build()) — TODO
    // kt L120-121 — 无限火力: player.team().rules().cheat toggle
    t.button(mdt('mdtx.mapping.infiniteFirepower'), Styles.flatToggleMenut, () => {
      const rule = state.rules.teams.get(Vars.player.team);
      rule.cheat = !rule.cheat;
    }).checked(() => state.rules.teams.get(Vars.player.team).cheat)
      .tooltip(mdt('mdtx.mapping.infiniteFirepowerTip')).wrapLabel(false);
    // kt L122-123 — 编辑器: state.rules.editor toggle
    t.button(mdt('mdtx.mapping.editor'), Styles.flatToggleMenut, () => {
      state.rules.editor = !state.rules.editor;
    }).checked(() => state.rules.editor).wrapLabel(false);
    // kt L124-125 — 沙盒: state.rules.infiniteResources toggle
    t.button(mdt('mdtx.mapping.sandbox'), Styles.flatToggleMenut, () => {
      state.rules.infiniteResources = !state.rules.infiniteResources;
    }).checked(() => state.rules.infiniteResources).wrapLabel(false);
    // kt L126-128 — rules-edit button (CustomRulesDialog) — NOT ported, TODO
  }).growX();
  root.row();

  // kt L131-132 — 沙漏 row: table(TimeControl::draw)
  root.add(mdt('mdtx.mapping.hourglass'));
  root.table((t) => drawTimeControl(t));
  return root;
}
