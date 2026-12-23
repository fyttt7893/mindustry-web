/**
 * settings.ts — per-feature toggles for the MindustryX port.
 *
 * Java source: TinyLake/MindustryX `src/mindustryX/features/SettingsV2.kt`
 * (CheckPref — a named boolean setting persisted through Core.settings with
 * an in-memory default; e.g. DamagePopup.java L41-44
 * `new CheckPref("damagePopup.enable")`). The port keeps the same
 * key-namespace (`mdtx.` prefix instead of the scattered upstream names) on
 * the shared localStorage-backed settings instance, so toggles survive page
 * reloads exactly like the desktop mod.
 *
 * All ported feature toggles default ON where the feature was previously
 * always-on in this port (the whole mod layer is opt-in via ?mdtx=true; the
 * upstream per-feature defaults vary and are documented per module — this is
 * the port-wide policy from W20-A3).
 *
 * UI rework (W21-A7): the feature toggles live in the SettingsV2-style
 * dialog (tooltable.ts showMindustryXSettings) with the upstream bundle
 * texts; waveInfo / coreItems are OverlayUI WINDOWS now (overlayui.ts) and
 * no longer have standalone prefs.
 */
import { appSettings } from '@/game/mindustry/core/vars';

/** SettingsV2.CheckPref subset: named persisted boolean. */
export class CheckPref {
  constructor(public readonly key: string, private readonly def: boolean) {}

  get(): boolean {
    try {
      return appSettings().getBool(this.key, this.def);
    } catch {
      return this.def;
    }
  }

  set(value: boolean): void {
    appSettings().putBool(this.key, value);
  }

  /** The upstream default (for the "modified" filter + reset buttons). */
  getDefault(): boolean { return this.def; }

  /** CheckPref.toggle(). */
  toggle(): void {
    this.set(!this.get());
  }
}

/** SettingsV2.TextPref subset (SettingsV2.kt L291-320): named persisted
 * string — the port shows a read-only value row (TextField UI not ported);
 * set() trims like upstream L293. */
export class TextPref {
  constructor(public readonly key: string, private readonly def: string) {}

  get(): string {
    try {
      return appSettings().getString(this.key, this.def);
    } catch {
      return this.def;
    }
  }

  set(value: string): void {
    appSettings().putString(this.key, value.trim());
  }

  getDefault(): string { return this.def; }
}

/** SettingsV2.IntPref subset: named persisted int (UI slider not ported —
 * upstream SettingsV2.kt exposes these through a settings screen with
 * min/max/step; the port keeps the persisted int with the upstream default). */
export class IntPref {
  constructor(public readonly key: string, private readonly def: number) {}

  get(): number {
    try {
      return appSettings().getInt(this.key, this.def);
    } catch {
      return this.def;
    }
  }

  /** SliderPref.set clamps into [min, max] (SettingsV2.kt L253-255). */
  set(value: number, min?: number, max?: number): void {
    let v = Math.round(value);
    if (min != null && max != null) v = Math.min(max, Math.max(min, v));
    appSettings().putInt(this.key, v);
  }

  getDefault(): number { return this.def; }
}

// -- feature toggles (upstream keys in comments) -------------------------------

/** DamagePopup.java L42 `damagePopup.enable` (upstream default: off). */
export const damagePopupPref = new CheckPref('mdtx.damagePopup', true);
/** DamagePopup.java L44 `damagePopup.showHeal` (upstream default: off). */
export const healPopupPref = new CheckPref('mdtx.damagePopup.showHeal', true);

/** RenderExt.java L68 `gameUI.spawnerWaveDisplay` (upstream default: true). */
export const spawnerShowPref = new CheckPref('mdtx.spawnerShow', true);
/** RenderExt.java L70 `gameUI.mouseInfo` (upstream default: off; demo default on). */
export const mouseInfoPref = new CheckPref('mdtx.mouseInfo', true);

// -- RenderExt render filters (RenderExt.java L61-101) -------------------------

/** RenderExt.java L64 `entityRender.unitHide` (MemoryStore default false). */
export const unitHidePref = new CheckPref('mdtx.unitHide', false);
/** RenderExt.java L65 `entityRender.unitHideExcludePlayers` (default true). */
export const unitHideExcludePlayersPref = new CheckPref('mdtx.unitHideExcludePlayers', true);
/** RenderExt.java L66 SliderPref `entityRender.unitHideMinHealth` 0..4000 step 50 (default 0). */
export const unitHideMinHealthPref = new IntPref('mdtx.unitHideMinHealth', 0);
/** RenderExt.java L61 `entityRender.noBulletShow` (default false). */
export const noBulletShowPref = new CheckPref('mdtx.noBulletShow', false);
/** RenderExt.java L80 ChoosePref `block.renderLevel` — 0 hide all / 1 status only / 2 full (default 2). */
export const blockRenderLevelPref = new IntPref('mdtx.blockRenderLevel', 2);
/** RenderExt.java L130 `blockBars` (default false). */
export const drawBarsPref = new CheckPref('mdtx.drawBars', false);
/** RenderExt.java L131 `blockBars_mend` (default false). */
export const drawBarsMendPref = new CheckPref('mdtx.drawBarsMend', false);
/** RenderExt.java L79 SliderPref `block.healthBarMinHealth` 0..4000 step 50 (default 0). */
export const healthBarMinHealthPref = new IntPref('mdtx.healthBarMinHealth', 0);
/** ArcUnits.java L32 `unitHealthBar` (default false). */
export const unitHealthBarPref = new CheckPref('mdtx.unitHealthBar', false);

// -- ArcRadar / minimap ---------------------------------------------------------

/** ArcRadar.mobileRadar activation (upstream: BindingExt.arcDetail keybind,
 * default unset — the port replaces the keybind with the NewToolTable
 * 雷达开关 button, which toggles exactly this pref). */
export const radarPref = new CheckPref('mdtx.radar', false);
/** Minimap extras in the HUD minimap (patches/client/0031 — always on
 * upstream; the port keeps the always-on pref, no toggle UI). */
export const minimapExtPref = new CheckPref('mdtx.minimapExt', true);

// -- NewCoreItemsDisplay section toggles (upstream keys, default true) ---------
// Java: NewCoreItemsDisplay.java L53-56 — the coreItems WINDOW's gear-panel
// checkboxes (settingV2.coreItems.showItem/showUnit/showPlan/showPower).
export const coreItemsShowItemPref = new CheckPref('mdtx.coreItems.showItem', true);
export const coreItemsShowUnitPref = new CheckPref('mdtx.coreItems.showUnit', true);
export const coreItemsShowPlanPref = new CheckPref('mdtx.coreItems.showPlan', true);
export const coreItemsShowPowerPref = new CheckPref('mdtx.coreItems.showPower', true);

// -- W26-E: the full SettingsV2.ALL roster (upstream key per row) ----------------
// Every pref below is registered with the upstream default so the settings
// dialog (tooltable.ts settingRows) shows the same rows as MindustryX; rows
// whose feature module is not ported are "displayed but inert" — the pref is
// persisted and readable, only the consumer is missing (see W26-E-FINAL).

// DamagePopup.java L41-45
export const damagePopupPlayerOnlyPref = new CheckPref('mdtx.damagePopup.playerOnly', true);
export const damagePopupMinHealthPref = new IntPref('mdtx.damagePopup.minHealth', 600);

// RenderExt.java L61-81
export const payloadPreviewPref = new CheckPref('mdtx.entityRender.payloadPreview', false);
export const transportScanPref = new CheckPref('mdtx.gameUI.transportScan', false);
export const announceRtsTakePref = new CheckPref('mdtx.gameUI.announceRtsTake', true);
export const deadOverlayPref = new CheckPref('mdtx.gameUI.deadOverlay', false);
export const blockArcChoiceUiIconPref = new CheckPref('mdtx.block.arcChoiceUiIcon', false);
export const hiddenItemTransparencyPref = new IntPref('mdtx.block.hiddenItemTransparency', 0);
export const overdriveZoneTransparencyPref = new IntPref('mdtx.block.overdriveZoneTransparency', 0);
export const mendZoneTransparencyPref = new IntPref('mdtx.block.mendZoneTransparency', 0);
export const showOtherTeamStatePref = new CheckPref('mdtx.block.showOtherTeamState', false);
export const logicDisplayNoBorderPref = new CheckPref('mdtx.block.logicDisplayNoBorder', false);
export const debugRenderSortPref = new CheckPref('mdtx.debug.renderSort', false);

// LogicExt.java L26-35
export const invertMapClickPref = new CheckPref('mdtx.gameUI.invertMapClick', false);
export const worldCreatorPref = new CheckPref('mdtx.worldCreator', false);
export const terrainSchematicPref = new CheckPref('mdtx.terrainSchematic', false);
export const reliableSyncPref = new CheckPref('mdtx.debug.reliableSync', false);
export const limitUpdatePref = new IntPref('mdtx.debug.limitUpdate', 0);
export const blockRotateCanvasPref = new CheckPref('mdtx.block.rotateCanvas', false);
export const editOtherBlockPref = new CheckPref('mdtx.block.editOtherBlock', false);

// ArcOld.java L32-35
export const colorizedContentPref = new CheckPref('mdtx.arcExtra.colorizedContent', false);
export const backgroundPathPref = new TextPref('mdtx.arcExtra.backgroundPath', '');
export const arcPlacementEffectPref = new CheckPref('mdtx.block.arcPlacementEffect', false);
export const schematicSharePref = new CheckPref('mdtx.arcExtra.schematicShare', true);

// ArcRadar.java L51-54 (mode/size sliders — consumed by radar.ts)
export const radarModePref = new IntPref('mdtx.arcExtra.radarMode', 1);
export const radarSizePref = new IntPref('mdtx.arcExtra.radarSize', 0);

// MenuFloatLabel.java L12
export const menuFloatTextPref = new CheckPref('mdtx.gameUI.menuFloatText', true);

// VarsX.kt L63-114
export const additionInventoryColumnsPref = new IntPref('mdtx.additionInventoryColumns', 0);
export const minimapSizePref = new IntPref('mdtx.minimapSize', 140);
export const arcTurretShowPlaceRangePref = new CheckPref('mdtx.arcTurretPlaceCheck', false);
export const arcTurretShowAmmoRangePref = new CheckPref('mdtx.arcTurretPlacementItem', false);
export const staticShieldsBorderPref = new CheckPref('mdtx.staticShieldsBorder', false);
export const allUnlockedPref = new CheckPref('mdtx.allUnlocked', false);
export const noPlayerHitBoxPref = new CheckPref('mdtx.noPlayerHitBox', false);
export const itemSelectionHeightPref = new IntPref('mdtx.gameUI.itemSelectionHeight', 4);
export const itemSelectionWidthPref = new IntPref('mdtx.gameUI.itemSelectionWidth', 4);
export const researchViewerPref = new CheckPref('mdtx.gameUI.researchViewer', false);
export const maxSchematicSizePref = new IntPref('mdtx.maxSchematicSize', 32);
export const autoSelectSchematicPref = new CheckPref('mdtx.autoSelectSchematic', false);
export const extendedCommandTablePref = new CheckPref('mdtx.gameUI.extendedCommandTable', true);

// LogicSupport.java L31-34
export const logicSupportVisiblePref = new CheckPref('mdtx.logicSupport.visible', true);
export const logicSupportChangeSplashPref = new CheckPref('mdtx.logicSupport.changeSplash', true);
export const memoryColumnsPref = new IntPref('mdtx.logicSupport.memoryColumns', 10);
export const memoryDecimalPref = new IntPref('mdtx.logicSupport.memoryDecimal', 0);

// ReplayController.java L32
export const replayRecordPref = new CheckPref('mdtx.replayRecord', false);

// MetricCollector.kt L20
export const collectMetricsPref = new CheckPref('mdtx.collectMetrics', true);

// AutoUpdate.kt L62-65 (desktop updater — web port keeps the rows inert)
export const autoUpdateShowDialogPref = new CheckPref('mdtx.AutoUpdate.showUpdateDialog', true);
export const autoUpdateUseSdl3Pref = new CheckPref('mdtx.AutoUpdate.useSdl3', false);
export const autoUpdateIgnoreOncePref = new TextPref('mdtx.AutoUpdate.ignoreOnce', '');
export const autoUpdateIgnoreUntilPref = new TextPref('mdtx.AutoUpdate.ignoreUntil', '');

// GithubAcceleration.kt L92-97 (desktop network proxy — inert on web)
export const ghAccelerationEnabledPref = new CheckPref('mdtx.githubAcceleration.enabled', true);
export const ghAccelerationCachePref = new CheckPref('mdtx.githubAcceleration.cache', true);
export const ghAccelerationCacheExpirePref = new IntPref('mdtx.githubAcceleration.cacheExpire', 120);
export const ghAccelerationMaxRetriesPref = new IntPref('mdtx.githubAcceleration.maxRetries', 3);

// quickButtons.customButtons (NewToolTable.kt L156, multiplayer chat macros —
// inert on the web port): the list editor UI is not ported; the row shows the
// stored list size like the upstream Data default UI.
export const quickButtonsCustomCountPref = new IntPref('mdtx.quickButtons.customButtons.count', 0);
