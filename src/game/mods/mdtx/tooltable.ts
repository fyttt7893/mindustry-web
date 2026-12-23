/**
 * tooltable.ts — port of the MindustryX NewToolTable (the quickTool window).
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
 *     tooltip and checked-semantics:
 *       · 块 (建筑显示) checked `blockRenderLevel > 0`, click cycles
 *         blockRenderLevel0 (+1 mod 3, RenderExt.java L80 / SettingsV2.kt
 *         L286-288),
 *       · 兵 (兵种显示) checked `!unitHide`, click `unitHide.toggle()`,
 *       · 弹 (子弹显示) checked `!noBulletShow`, click `noBulletShow.toggle()`,
 *       · 效 (特效显示) checked `renderer.enableEffects`, click toggles the
 *         vanilla "effects" setting and pushes it to the renderer,
 *       · 墙 (墙体阴影显示) checked `Vars.enableDarkness`, click flips it,
 *       · `${Iconc.blockRadar}` (雷达开关) plain button → ArcRadar toggle.
 *   - `src/mindustryX/features/SettingsV2.kt` L130-386 — the settings dialog
 *     content: search field + Icon.filter "only modified" toggle, categories
 *     (accent title + 3px underline) with CheckPref checkboxes, reset
 *     buttons (L152-155) and the ChoosePref slider row (L262-289).
 *   - `src/mindustryX/features/ui/toolTable/AdvanceToolTable.kt` L34-133 —
 *     the mappingTool window: warning line + the 单位 section's 单位工厂-X
 *     entry (Icon.waves → UnitFactoryDialog.show(), kt L67-72 — wired to
 *     unitfactory.ts's showUnitFactoryDialog) + the 沙漏 (hourglass) row
 *     holding TimeControl.draw (L131-132). The rest of the 单位/队伍/建筑/
 *     规则 cheat rows are not ported (W20 decision — single-player map-making
 *     cheats out of scope for this port).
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
 *     0022-HC-Settings, settings.category.settingV2) lives in
 *     mindustry/ui/dialogs.ts (another agent's file) — handover item; the
 *     in-game entry is the gear button here (upstream NewToolTable.kt L82).
 */
import { Table } from '@/game/arc/scene/table';
import { CheckBox, Slider } from '@/game/arc/scene/widgets';
import { Dialog } from '@/game/arc/scene/dialog';
import { Core } from '@/game/core';
import { Color } from '@/game/arc/graphics/color';
import { appSettings } from '@/game/mindustry/core/vars';
import { renderer } from '@/game/mindustry/graphics/renderer';
import * as blockrenderer from '@/game/mindustry/graphics/blockrenderer';
import { Styles, Pal } from '@/game/mindustry/ui/styles';
import { Icon, getUnicodeStr } from '@/game/mindustry/ui/icons';
import { UI } from '@/game/mindustry/ui/ui';
import { mdt, mdtOr } from './mdtx-bundle';
import { GridTable, overlayButtonPref, OverlayWindow, windows, buildWindowDataRow } from './overlayui';
import {
  unitHidePref, noBulletShowPref, blockRenderLevelPref,
  damagePopupPref, healPopupPref, spawnerShowPref, mouseInfoPref,
  unitHideExcludePlayersPref, drawBarsPref, drawBarsMendPref,
  unitHealthBarPref, radarPref, type CheckPref, type IntPref,
  damagePopupPlayerOnlyPref, damagePopupMinHealthPref,
  payloadPreviewPref, transportScanPref, announceRtsTakePref, deadOverlayPref,
  blockArcChoiceUiIconPref, hiddenItemTransparencyPref,
  overdriveZoneTransparencyPref, mendZoneTransparencyPref,
  showOtherTeamStatePref, logicDisplayNoBorderPref, debugRenderSortPref,
  invertMapClickPref, worldCreatorPref, terrainSchematicPref,
  reliableSyncPref, limitUpdatePref, blockRotateCanvasPref, editOtherBlockPref,
  colorizedContentPref, backgroundPathPref, arcPlacementEffectPref,
  schematicSharePref, radarModePref, radarSizePref, menuFloatTextPref,
  additionInventoryColumnsPref, minimapSizePref, arcTurretShowPlaceRangePref,
  arcTurretShowAmmoRangePref, staticShieldsBorderPref, allUnlockedPref,
  noPlayerHitBoxPref, itemSelectionHeightPref, itemSelectionWidthPref,
  researchViewerPref, maxSchematicSizePref, autoSelectSchematicPref,
  extendedCommandTablePref, logicSupportVisiblePref,
  logicSupportChangeSplashPref, memoryColumnsPref, memoryDecimalPref,
  replayRecordPref, collectMetricsPref, autoUpdateShowDialogPref,
  autoUpdateUseSdl3Pref, autoUpdateIgnoreOncePref, autoUpdateIgnoreUntilPref,
  ghAccelerationEnabledPref, ghAccelerationCachePref,
  ghAccelerationCacheExpirePref, ghAccelerationMaxRetriesPref,
  quickButtonsCustomCountPref, coreItemsShowItemPref, coreItemsShowUnitPref,
  coreItemsShowPlanPref, coreItemsShowPowerPref, healthBarMinHealthPref,
  unitHideMinHealthPref, type TextPref,
} from './settings';
import { drawTimeControl } from './timecontrol';
import { showUnitFactoryDialog } from './unitfactory';
import { autoFillCooldown, autoFillMinFill, autoFillFillStorageBlock, autoFillFillDistribution } from './auxiliary';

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

/** SettingsV2.addHelpButton (SettingsV2.kt L147-150): Icon.info tooltip on
 * the rows that have a `settingV2.<name>.description` upstream. */
function helpButton(t: Table, help: string): void {
  t.button(Icon.info, Styles.clearNonei, () => { UI.showInfo(help); })
    .fillY().padLeft(8).tooltip(help);
}

/** SettingsV2.CheckPref.UI (SettingsV2.kt L231-246): a CheckBox row. */
function checkRow(category: string, title: string, pref: CheckPref, help?: string): SettingRow {
  return {
    category,
    title,
    modified: () => pref.get() !== pref.getDefault(),
    build(t: Table): void {
      const box = new CheckBox(title);
      box.changed(() => pref.set(box.isChecked));
      box.update(() => box.setChecked(pref.get()));
      t.add(box);
      t.add().expandX();
      if (help != null) helpButton(t, help);
      resetButton(t, () => pref.set(pref.getDefault()), () => pref.get() === pref.getDefault());
    },
  };
}

/** SettingsV2.SliderPref.UI (SettingsV2.kt L262-281): Stack(slider, content)
 * where content = the title + labelMap value labels, minWidth 220 growX. */
function sliderRow(
  category: string, title: string, pref: IntPref,
  min: number, max: number, step: number,
  labelMap: (v: number) => string, help?: string,
): SettingRow {
  return {
    category,
    title,
    modified: () => pref.get() !== pref.getDefault(),
    build(t: Table): void {
      const slider = new Slider(min, max, step, false);
      slider.setValue(pref.get(), false);
      // SliderPref.set coerces into [min, max] (kt L253-255)
      slider.moved((v) => pref.set(Math.trunc(v), min, max));
      slider.update(() => slider.setValue(pref.get(), false));

      const content = new Table();
      content.touchable = 'disabled';
      content.add(title).left().growX();
      content.label(() => labelMap(pref.get())).padLeft(10).right();

      t.stack(slider, content).minWidth(220).growX();
      if (help != null) helpButton(t, help);
      resetButton(t, () => pref.set(pref.getDefault(), min, max),
        () => pref.get() === pref.getDefault());
    },
  };
}

/** SettingsV2.Data default UI (SettingsV2.kt L164-170): the title + a gray
 * read-only value label + tools — used by the TextPref/ListData rows whose
 * editors (TextField / list collapser) are not ported (inert value rows). */
function dataRow(
  category: string, title: string,
  value: () => string, modified: () => boolean,
  reset: () => void, atDefault: () => boolean,
  help?: string,
): SettingRow {
  return {
    category,
    title,
    modified,
    build(t: Table): void {
      t.add(title).padRight(8);
      t.label(value).ellipsis(true).color(Color.gray).left().growX();
      if (help != null) helpButton(t, help);
      resetButton(t, reset, atDefault);
    },
  };
}

/** A TextPref row shown through the Data default UI (value label). */
function textRow(category: string, title: string, pref: TextPref, help?: string): SettingRow {
  return dataRow(category, title,
    () => pref.get(), () => pref.get() !== pref.getDefault(),
    () => pref.set(pref.getDefault()), () => pref.get() === pref.getDefault(), help);
}

/** UiTextBundle label maps (kt L115-123 / En.kt L88-96) — the slider value
 * texts, resolved through the locale-aware bundle table. */
/** Strings.autoFixed(v, 1) — one decimal, trailing zeros trimmed. */
function autoFixed1(v: number): string {
  const s = v.toFixed(1);
  return s.endsWith('.0') ? s.slice(0, -2) : s;
}
const hpLabel = (v: number): string => mdt('mdtx.label.hp', v);
const hpOrAllLabel = (v: number): string => (v > 0 ? mdt('mdtx.label.hp', v) : mdt('mdtx.label.hpOrAll'));
const percentOrOffLabel = (v: number): string => (v > 0 ? `${v}%` : mdt('mdtx.label.percentOrOff'));
const rowsLabel = (v: number): string => mdt('mdtx.label.rows', v);
const columnsLabel = (v: number): string => mdt('mdtx.label.columns', v);
const radarSpeedLabel = (v: number): string => {
  if (v === 0) return mdt('mdtx.label.radarSpeedMode.off');
  if (v === 30) return mdt('mdtx.label.radarSpeedMode.instant');
  return mdt('mdtx.label.radarSpeedMode', autoFixed1(v * 0.2));
};
const radarSizeLabel = (v: number): string => (v === 0
  ? mdt('mdtx.label.radarSizeMode.fixed')
  : mdt('mdtx.label.radarSizeMode', autoFixed1(v * 0.1)));
// W27-C3: label mirrors the consumer clamp (Hooks.java L85: values are
// SliderPref [64,257]; the stale W26-E default 32 displays as the effective
// vanilla 64, matching what the schematic capture actually does now).
const maxSchematicLabel = (v: number): string => (v >= 257
  ? mdt('mdtx.label.maxSchematicSize.unlimited')
  : `${Math.max(64, Math.min(256, v))}x${Math.max(64, Math.min(256, v))}`);
const cacheExpireLabel = (v: number): string => mdt('mdtx.label.cacheExpire', v);
const plainLabel = (v: number): string => String(v);

/** overlayUI.* WindowSetting row (OverlayUI.kt L69-125): listSmall + title +
 * [center] label + eye/lock toggles + reset. `win == null` = the window is
 * not ported — a ghost row with disabled eye/lock buttons ([UNUSED] value). */
function windowRow(win: OverlayWindow | null, title: string): SettingRow {
  if (win != null) {
    return {
      category: 'overlayUI',
      title,
      modified: () => win.isEnabled() || win.isPinned() || win.getCenterX() !== 0 || win.getCenterY() !== 0,
      build(t: Table): void {
        buildWindowDataRow(t, win);
      },
    };
  }
  return {
    category: 'overlayUI',
    title,
    modified: () => false,
    build(t: Table): void {
      t.image(Icon.listSmall).color(Color.lightGray).padRight(4);
      t.add(title).width(148).padRight(8).ellipsis(true).left();
      t.label(() => '[grey][UNUSED]').expandX().left();
      const eye = t.button(Icon.eyeSmall, Styles.clearNonei, iconMed, () => {});
      eye.padRight(4);
      eye.get().setDisabled(() => true);
      const lock = t.button(Icon.lockSmall, Styles.clearNonei, iconMed, () => {});
      lock.padRight(4);
      lock.get().setDisabled(() => true);
      t.row();
    },
  };
}

/** The full SettingsV2.ALL roster (upstream rows 1:1 — see W26-E-PROGRESS for
 * the per-row source table). Rows whose feature module is not ported stay
 * interactive (pref persists) but inert — the consumers do not exist yet. */
function settingRows(): SettingRow[] {
  const byWindow = (name: string): OverlayWindow | null =>
    windows.find((w) => w.name === name) ?? null;

  return [
    // -- AutoUpdate (bundle L81-86; desktop updater — inert on web) -----------
    checkRow('AutoUpdate', mdt('mdtx.settings.AutoUpdate.showUpdateDialog'), autoUpdateShowDialogPref),
    checkRow('AutoUpdate', mdt('mdtx.settings.AutoUpdate.useSdl3'), autoUpdateUseSdl3Pref),
    textRow('AutoUpdate', mdt('mdtx.settings.AutoUpdate.ignoreOnce'), autoUpdateIgnoreOncePref),
    textRow('AutoUpdate', mdt('mdtx.settings.AutoUpdate.ignoreUntil'), autoUpdateIgnoreUntilPref),
    // -- additionInventoryColumns (bundle L121-122; vanilla UI width — inert) -
    sliderRow('additionInventoryColumns', mdt('mdtx.settings.additionInventoryColumns'),
      additionInventoryColumnsPref, 0, 12, 1, plainLabel,
      mdt('mdtx.settings.additionInventoryColumns.description')),
    // -- allUnlocked (VarsX, W27-C5 real — research.ts/block.ts) /
    // noPlayerHitBox (W27-C4/R — physics.ts) ---------------------------------
    checkRow('allUnlocked', mdt('mdtx.settings.allUnlocked'), allUnlockedPref),
    // -- arcExtra (bundle L147-153; radarMode/radarSize wired into radar.ts) --
    checkRow('arcExtra', mdt('mdtx.settings.arcExtra.colorizedContent'), colorizedContentPref),
    textRow('arcExtra', mdt('mdtx.settings.arcExtra.backgroundPath'), backgroundPathPref,
      mdt('mdtx.settings.arcExtra.backgroundPath.description')),
    sliderRow('arcExtra', mdt('mdtx.settings.arcExtra.radarMode'), radarModePref, 1, 30, 1, radarSpeedLabel),
    sliderRow('arcExtra', mdt('mdtx.settings.arcExtra.radarSize'), radarSizePref, 0, 50, 1, radarSizeLabel),
    checkRow('arcExtra', mdt('mdtx.settings.arcExtra.schematicShare'), schematicSharePref),
    // -- arcTurretPlaceCheck / arcTurretPlacementItem (VarsX L71-74, inert) ---
    checkRow('arcTurretPlaceCheck', mdt('mdtx.settings.arcTurretPlaceCheck'), arcTurretShowPlaceRangePref),
    checkRow('arcTurretPlacementItem', mdt('mdtx.settings.arcTurretPlacementItem'), arcTurretShowAmmoRangePref),
    // -- autoFill (bundle L67-72; AutoFill.kt — real, auxiliary.ts) -----------
    sliderRow('autoFill', mdt('mdtx.settings.autoFill.cooldown'), autoFillCooldown, 0, 3000, 100, plainLabel,
      mdt('mdtx.settings.autoFill.cooldown.description')),
    sliderRow('autoFill', mdt('mdtx.settings.autoFill.minFill'), autoFillMinFill, 1, 20, 1, plainLabel),
    checkRow('autoFill', mdt('mdtx.settings.autoFill.fillStorageBlock'), autoFillFillStorageBlock),
    checkRow('autoFill', mdt('mdtx.settings.autoFill.fillDistribution'), autoFillFillDistribution),
    // -- autoSelectSchematic (bundle L139, inert) -----------------------------
    checkRow('autoSelectSchematic', mdt('mdtx.settings.autoSelectSchematic'), autoSelectSchematicPref),
    // -- block (bundle L155-166; renderLevel/healthBarMinHealth real) --------
    checkRow('block', mdt('mdtx.settings.block.rotateCanvas'), blockRotateCanvasPref),
    checkRow('block', mdt('mdtx.settings.block.arcChoiceUiIcon'), blockArcChoiceUiIconPref),
    sliderRow('block', mdt('mdtx.settings.block.hiddenItemTransparency'), hiddenItemTransparencyPref,
      0, 100, 2, percentOrOffLabel),
    sliderRow('block', mdt('mdtx.settings.block.overdriveZoneTransparency'), overdriveZoneTransparencyPref,
      0, 100, 2, percentOrOffLabel),
    sliderRow('block', mdt('mdtx.settings.block.mendZoneTransparency'), mendZoneTransparencyPref,
      0, 100, 2, percentOrOffLabel),
    sliderRow('block', mdt('mdtx.settings.block.healthBarMinHealth'), healthBarMinHealthPref,
      0, 4000, 50, hpOrAllLabel),
    // block.renderLevel — ChoosePref (RenderExt.java L80 + SettingsV2.kt L285-289)
    {
      category: 'block',
      title: mdt('mdtx.settings.block.renderLevel'),
      modified: () => blockRenderLevelPref.get() !== blockRenderLevelPref.getDefault(),
      build(t: Table): void {
        // ChoosePref = SliderPref over the value names (SettingsV2.kt L262-281):
        // Stack(slider, title+value label), minWidth 220, growX
        const slider = new Slider(0, 2, 1, false);
        slider.setValue(blockRenderLevelPref.get(), false);
        slider.moved((v) => blockRenderLevelPref.set(Math.trunc(v)));
        slider.update(() => slider.setValue(blockRenderLevelPref.get(), false));

        const content = new Table();
        content.touchable = 'disabled';
        content.add(mdt('mdtx.settings.block.renderLevel')).left().growX();
        content.label(() => mdt(`mdtx.blockLevel.${blockRenderLevelPref.get()}`))
          .padLeft(10).right();

        t.stack(slider, content).minWidth(220).growX();
        resetButton(t, () => blockRenderLevelPref.set(2),
          () => blockRenderLevelPref.get() === 2);
      },
    },
    checkRow('block', mdt('mdtx.settings.block.showOtherTeamState'), showOtherTeamStatePref),
    checkRow('block', mdt('mdtx.settings.block.editOtherBlock'), editOtherBlockPref),
    // W27-C5 real: logicDisplayNoBorder → logicblocks.ts LogicDisplayBuild.draw;
    // arcPlacementEffect → renderext.ts onSetBlock (TileChangeEvent).
    checkRow('block', mdt('mdtx.settings.block.logicDisplayNoBorder'), logicDisplayNoBorderPref),
    checkRow('block', mdt('mdtx.settings.block.arcPlacementEffect'), arcPlacementEffectPref),
    // -- collectMetrics (bundle L140-141, inert desktop telemetry) ------------
    checkRow('collectMetrics', mdt('mdtx.settings.collectMetrics'), collectMetricsPref,
      mdt('mdtx.settings.collectMetrics.description')),
    // -- coreItems (bundle L74-78; NewCoreItemsDisplay.java — real) -----------
    checkRow('coreItems', mdt('mdtx.coreItems.showItem'), coreItemsShowItemPref),
    checkRow('coreItems', mdt('mdtx.coreItems.showUnit'), coreItemsShowUnitPref),
    checkRow('coreItems', mdt('mdtx.coreItems.showPlan'), coreItemsShowPlanPref),
    checkRow('coreItems', mdt('mdtx.coreItems.showPower'), coreItemsShowPowerPref),
    // -- damagePopup (bundle L92-96; minHealth wired into damagepopup.ts) -----
    checkRow('damagePopup', mdt('mdtx.settings.damagePopup.enable'), damagePopupPref),
    checkRow('damagePopup', mdt('mdtx.settings.damagePopup.playerOnly'), damagePopupPlayerOnlyPref),
    checkRow('damagePopup', mdt('mdtx.settings.damagePopup.showHeal'), healPopupPref),
    sliderRow('damagePopup', mdt('mdtx.settings.damagePopup.minHealth'), damagePopupMinHealthPref,
      0, 4000, 50, hpLabel),
    // -- debug (bundle L191-196, inert) ---------------------------------------
    checkRow('debug', mdt('mdtx.settings.debug.renderSort'), debugRenderSortPref,
      mdt('mdtx.settings.debug.renderSort.description')),
    checkRow('debug', mdt('mdtx.settings.debug.reliableSync'), reliableSyncPref),
    sliderRow('debug', mdt('mdtx.settings.debug.limitUpdate'), limitUpdatePref, 0, 100, 1, plainLabel,
      mdt('mdtx.settings.debug.limitUpdate.description')),
    // -- entityRender (bundle L98-103; real filters in renderext.ts) ----------
    checkRow('entityRender', mdt('mdtx.settings.entityRender.unitHide'), unitHidePref),
    checkRow('entityRender', mdt('mdtx.settings.entityRender.unitHideExcludePlayers'), unitHideExcludePlayersPref),
    sliderRow('entityRender', mdt('mdtx.settings.entityRender.unitHideMinHealth'), unitHideMinHealthPref,
      0, 4000, 50, hpLabel),
    checkRow('entityRender', mdt('mdtx.settings.entityRender.noBulletShow'), noBulletShowPref),
    checkRow('entityRender', mdt('mdtx.settings.entityRender.payloadPreview'), payloadPreviewPref),
    // -- gameUI (bundle L105-118) ---------------------------------------------
    checkRow('gameUI', mdt('mdtx.settings.gameUI.spawnerWaveDisplay'), spawnerShowPref),
    checkRow('gameUI', mdt('mdtx.settings.gameUI.transportScan'), transportScanPref),
    checkRow('gameUI', mdt('mdtx.settings.gameUI.mouseInfo'), mouseInfoPref),
    checkRow('gameUI', mdt('mdtx.settings.gameUI.menuFloatText'), menuFloatTextPref),
    checkRow('gameUI', mdt('mdtx.settings.gameUI.announceRtsTake'), announceRtsTakePref),
    checkRow('gameUI', mdt('mdtx.settings.gameUI.deadOverlay'), deadOverlayPref,
      mdt('mdtx.settings.gameUI.deadOverlay.description')),
    checkRow('gameUI', mdt('mdtx.settings.gameUI.invertMapClick'), invertMapClickPref,
      mdt('mdtx.settings.gameUI.invertMapClick.description')),
    sliderRow('gameUI', mdt('mdtx.settings.gameUI.itemSelectionHeight'), itemSelectionHeightPref,
      4, 12, 1, rowsLabel),
    sliderRow('gameUI', mdt('mdtx.settings.gameUI.itemSelectionWidth'), itemSelectionWidthPref,
      4, 12, 1, columnsLabel),
    checkRow('gameUI', mdt('mdtx.settings.gameUI.researchViewer'), researchViewerPref),
    checkRow('gameUI', mdt('mdtx.settings.gameUI.extendedCommandTable'), extendedCommandTablePref),
    // gameUI.overlayButton (OverlayUI.kt L451 CheckPref("gameUI.overlayButton",
    // true) — registered into SettingsV2.ALL, so it shows in this dialog)
    checkRow('gameUI', mdt('mdtx.settings.gameUI.overlayButton'), overlayButtonPref),
    // -- githubAcceleration (bundle L129-135; desktop network — inert) --------
    checkRow('githubAcceleration', mdt('mdtx.settings.githubAcceleration.enabled'), ghAccelerationEnabledPref,
      mdt('mdtx.settings.githubAcceleration.enabled.description')),
    checkRow('githubAcceleration', mdt('mdtx.settings.githubAcceleration.cache'), ghAccelerationCachePref),
    sliderRow('githubAcceleration', mdt('mdtx.settings.githubAcceleration.cacheExpire'),
      ghAccelerationCacheExpirePref, 10, 1440, 10, cacheExpireLabel),
    sliderRow('githubAcceleration', mdt('mdtx.settings.githubAcceleration.maxRetries'),
      ghAccelerationMaxRetriesPref, 1, 8, 1, plainLabel),
    // proxies — ListData editor not ported (inert value row, upstream default
    // = the 2 built-in mirrors)
    dataRow('githubAcceleration', mdt('mdtx.settings.githubAcceleration.proxies'),
      () => '[2]', () => false, () => {}, () => true),
    // -- logicSupport (bundle L168-172, inert) --------------------------------
    checkRow('logicSupport', mdt('mdtx.settings.logicSupport.visible'), logicSupportVisiblePref),
    checkRow('logicSupport', mdt('mdtx.settings.logicSupport.changeSplash'), logicSupportChangeSplashPref),
    sliderRow('logicSupport', mdt('mdtx.settings.logicSupport.memoryColumns'), memoryColumnsPref,
      2, 15, 1, plainLabel),
    sliderRow('logicSupport', mdt('mdtx.settings.logicSupport.memoryDecimal'), memoryDecimalPref,
      0, 8, 1, plainLabel),
    // -- maxSchematicSize (VarsX.kt L101-104, inert) --------------------------
    sliderRow('maxSchematicSize', mdt('mdtx.settings.maxSchematicSize'), maxSchematicSizePref,
      64, 257, 1, maxSchematicLabel),
    // -- minimapSize (VarsX.kt L68; wired W27-C4/R — MinimapRegionElement.act
    // re-applies it to the HUD minimap every frame, ui/hud.ts) --------------
    sliderRow('minimapSize', mdt('mdtx.settings.minimapSize'), minimapSizePref, 40, 400, 10, plainLabel),
    // -- noPlayerHitBox (VarsX.kt L83; wired W27-C4/R — physicsBegin's move
    // loop skips the local player unit, entities/physics.ts) -----------------
    checkRow('noPlayerHitBox', mdt('mdtx.settings.noPlayerHitBox'), noPlayerHitBoxPref),
    // -- overlayUI (bundle L174-189; the 12 WindowSetting rows) -------------
    windowRow(byWindow('debug'), mdt('mdtx.overlayUI.debug')),
    windowRow(byWindow('auxiliaryTools'), mdt('mdtx.overlayUI.auxiliaryTools')),
    windowRow(byWindow('quickTool'), mdt('mdtx.overlayUI.quickTool')),
    windowRow(byWindow('mappingTool'), mdt('mdtx.overlayUI.mappingTool')),
    windowRow(byWindow('advanceBuildTool'), mdt('mdtx.overlayUI.advanceBuildTool')),
    windowRow(byWindow('teamsStats'), mdt('mdtx.overlayUI.teamsStats')),
    windowRow(byWindow('coreItems'), mdt('mdtx.overlayUI.coreItems')),
    windowRow(byWindow('waveInfo'), mdt('mdtx.overlayUI.waveInfo')),
    windowRow(byWindow('controlGroup'), mdt('mdtx.overlayUI.controlGroup')),
    windowRow(byWindow('broadOverlay'), mdt('mdtx.overlayUI.broadOverlay')),
    windowRow(byWindow('markAndShare'), mdt('mdtx.overlayUI.markAndShare')),
    windowRow(byWindow('replay'), mdt('mdtx.overlayUI.replay')),
    // -- quickButtons (bundle L88-90; chat macros — inert) --------------------
    dataRow('quickButtons', mdt('mdtx.settings.quickButtons.customButtons'),
      () => `[${quickButtonsCustomCountPref.get()}]`,
      () => quickButtonsCustomCountPref.get() !== 0,
      () => quickButtonsCustomCountPref.set(0),
      () => quickButtonsCustomCountPref.get() === 0),
    // -- replayRecord (bundle L136-137, inert) --------------------------------
    checkRow('replayRecord', mdt('mdtx.settings.replayRecord'), replayRecordPref,
      mdt('mdtx.settings.replayRecord.description')),
    // -- staticShieldsBorder (W27-C5 real — defense.ts drawShield) /
    // terrainSchematic / worldCreator (inert) -------------------------------
    checkRow('staticShieldsBorder', mdt('mdtx.settings.staticShieldsBorder'), staticShieldsBorderPref),
    checkRow('terrainSchematic', mdt('mdtx.settings.terrainSchematic'), terrainSchematicPref,
      mdt('mdtx.settings.terrainSchematic.description')),
    checkRow('worldCreator', mdt('mdtx.settings.worldCreator'), worldCreatorPref,
      mdt('mdtx.settings.worldCreator.description')),
    // -- old ARC settings MindustryX surfaces (bundle setting.*.name) ---------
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
    // sortedBy { it.key } — Kotlin String.compareTo (ASCII: uppercase first,
    // AutoUpdate < additionInventoryColumns < …), not localeCompare
    for (const [key, rows] of [...categories.entries()].sort(
      (a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0),
    )) {
      contentTable.table((cat) => {
        // CategoryUI title: bundle settingV2.<key>.category, falling back to
        // the raw key (SettingsV2.kt L332 — the single-row categories)
        categoryHeader(cat, mdtOr(`mdtx.settings.cat.${key}`, key));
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
      // RenderExt.blockRenderLevel0.cycle(): (get()+1) % 3
      blockRenderLevelPref.set((blockRenderLevelPref.get() + 1) % 3);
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
  // L58 — the radar button: plain (not checked), toggles ArcRadar.mobileRadar
  plainButton(grid, getUnicodeStr('radar') || radarGlyph, mdt('mdtx.tool.radar'),
    () => radarPref.toggle());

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

/**
 * The mappingTool window content: the upstream warning line + the 单位 row
 * with the 单位工厂-X button (Icon.waves → showUnitFactoryDialog, the only
 * 单位-section entry ported — the rest are player/core cheats, W20 decision)
 * + the 沙漏 (hourglass) row with TimeControl.draw.
 */
export function buildAdvanceToolTable(): Table {
  const root = new Table(Styles.black6);
  // kt L45 — the yellow warning line
  root.add(mdt('mdtx.mapping.warning')).color(Color.yellow).colspan(2).row();
  // kt L67-72 — 单位： + the waves button opening the unit factory dialog
  // (`button(Icon.waves, Styles.clearNonei) { factoryDialog.show()
  //  .tooltip(i("单位工厂-X"))`)
  root.add(mdt('mdtx.mapping.unit'));
  root.table((t) => {
    t.defaults().size(iconMed).pad(4);
    t.button(Icon.waves, Styles.clearNonei, () => showUnitFactoryDialog())
      .tooltip(mdt('mdtx.factory.entry'));
  }).growX();
  root.row();
  // kt L131-132 — 沙漏： + table(TimeControl::draw)
  root.add(mdt('mdtx.mapping.hourglass'));
  root.table((t) => drawTimeControl(t));
  return root;
}
