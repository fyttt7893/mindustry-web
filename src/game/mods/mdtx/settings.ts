/**
 * settings.ts — SettingsV2 port (W22-M4 rework: upstream storage-key alignment).
 *
 * Java source: TinyLake/MindustryX
 *   - `src/mindustryX/features/SettingsV2.kt`
 *     L88-112 ArcSetting — a named value lazily loaded from Core.settings
 *     (`Core.settings.get(key, default)` / `put(key, value)` on set, remove on
 *     null); L157-215 Data (name → category = the part before the first dot,
 *     title = bundle `settingV2.<name>.name`, the reset button L152-155, the
 *     modified flag L180 and the addFallbackName migration L191-193);
 *     L221-247 CheckPref (+toggle); L249-282 SliderPref (set clamps to
 *     min..max; UI = Stack(slider, title+labelMap value)); L285-289 ChoosePref
 *     (SliderPref over value names, +cycle()).
 *   - Storage keys: upstream persists every pref through Core.settings under
 *     its literal name — e.g. `new CheckPref("damagePopup.enable")`
 *     (DamagePopup.java L41-45), RenderExt.java L60-81 ("entityRender.*",
 *     "gameUI.*", "block.*"), ArcRadar.java L51-54 ("arcExtra.radarMode"/
 *     "arcExtra.radarSize"), OverlayUI.kt L451 ("gameUI.overlayButton");
 *     the full list lives in assets/bundles/bundle-mdtx.properties L62-197.
 *     The port uses the SAME names on the shared localStorage-backed settings
 *     instance (arc/settings.ts — one JSON blob under the 'arc-settings'
 *     localStorage key; the desktop original writes settings.bin, the
 *     browser-equivalent). The key table is in W22-M4-PROGRESS.md; the
 *     W22-M4b additions (the P0 VarsX/RenderExt/LogicExt keys — all
 *     store-only pending their consumer hooks) are in W22-M4b-PROGRESS.md.
 *   - W20→W22 migration: the W20/W21 port stored prefs under "mdtx."-prefixed
 *     keys. addFallbackName() below reuses the upstream fallback mechanism
 *     (SettingsV2.kt L182-209 addFallback/mayLaterInit: on the FIRST read,
 *     while the value is still at its default, copy the legacy key's stored
 *     value, and always consume/remove the legacy key) so no stored toggle is
 *     lost when the keys are renamed to the upstream names.
 *
 * Port-wide default policy (W20-A3, kept): feature toggles that were
 * always-on in this port keep default ON where upstream defaults OFF (each
 * documented below); the whole mod layer stays opt-in via ?mdtx=true.
 */
import { appSettings } from '@/game/mindustry/core/vars';
import { mdt } from './mdtx-bundle';

// ---------------------------------------------------------------------------
// pref classes — SettingsV2.ArcSetting / CheckPref / SliderPref / ChoosePref
// ---------------------------------------------------------------------------

/** One legacy fallback key (SettingsV2.PersistentProvider.Arc). */
interface LegacyStore {
  /** Whether a value is stored under the legacy name. */
  has(name: string): boolean;
  /** The stored value (undefined when absent / unreadable). */
  read(name: string): boolean | number | undefined;
  /** PersistentProvider.reset — remove the legacy key. */
  remove(name: string): void;
}

function legacyStore(): LegacyStore {
  return {
    has(name: string): boolean {
      try { return appSettings().has(name); } catch { return false; }
    },
    read(name: string): boolean | number | undefined {
      try {
        const s = appSettings();
        if (!s.has(name)) return undefined;
        // stored JSON values keep their type (W20 stored typed bools/ints)
        return s.get<boolean | number>(name, undefined as never);
      } catch { return undefined; }
    },
    remove(name: string): void {
      try { appSettings().remove(name); } catch { /* storage unavailable */ }
    },
  };
}

/** SettingsV2 base: named persisted value + the fallback migration. */
abstract class Pref<T> {
  private readonly fallbackNames: string[] = [];
  private migrated = false;

  protected constructor(public readonly key: string, protected readonly def: T) {}

  /** SettingsV2.Data.addFallbackName (kt L191-193). */
  addFallbackName(name: string): this {
    this.fallbackNames.push(name);
    return this;
  }

  protected abstract read(): T;
  protected abstract write(value: T): void;
  /** Reads the legacy key's stored value (undefined when absent). */
  protected abstract readLegacy(name: string): T | undefined;

  /** addFallback + mayLaterInit (kt L182-209) — runs once, on first get(). */
  private migrate(): void {
    const store = legacyStore();
    const modified = this.read() !== this.def;
    for (const name of this.fallbackNames) {
      if (!store.has(name)) continue;
      const stored = this.readLegacy(name);
      if (!modified && stored !== undefined) this.write(stored);
      store.remove(name);
    }
  }

  get(): T {
    try {
      if (!this.migrated) {
        this.migrated = true;
        this.migrate();
      }
      return this.read();
    } catch {
      return this.def;
    }
  }

  set(value: T): void {
    try {
      this.write(value);
    } catch {
      /* storage unavailable — keep in-memory default semantics */
    }
  }

  /** The upstream default (for the modified filter + reset buttons). */
  getDefault(): T { return this.def; }

  /** SettingsV2.Data.modified (kt L180) — `get() != default`. */
  isModified(): boolean { return this.get() !== this.def; }
}

/** SettingsV2.CheckPref (kt L221-247): named persisted boolean. */
export class CheckPref extends Pref<boolean> {
  constructor(key: string, def: boolean) { super(key, def); }

  protected read(): boolean { return appSettings().getBool(this.key, this.def); }
  protected write(value: boolean): void { appSettings().putBool(this.key, value); }
  protected readLegacy(name: string): boolean | undefined {
    const v = legacyStore().read(name);
    return typeof v === 'boolean' ? v : undefined;
  }

  /** CheckPref.toggle() (kt L225-227). */
  toggle(): void { this.set(!this.get()); }
}

/**
 * SettingsV2.SliderPref (kt L249-282): named persisted int clamped to
 * min..max, with the step + labelMap the settings UI shows. The old port
 * called this IntPref (no bounds, no UI); the bounds are now the upstream
 * ones so `set` clamps exactly like the Java `coerceIn(min, max)`.
 */
export class SliderPref extends Pref<number> {
  constructor(
    key: string,
    def: number,
    public readonly min: number,
    public readonly max: number,
    public readonly step = 1,
    /** SliderPref labelMap (kt L251) — formats the slider VALUE label. */
    public readonly labelMap: (v: number) => string = (v) => String(v),
  ) { super(key, def); }

  protected read(): number { return appSettings().getInt(this.key, this.def); }
  protected write(value: number): void {
    appSettings().putInt(this.key, Math.min(Math.max(value, this.min), this.max));
  }
  protected readLegacy(name: string): number | undefined {
    const v = legacyStore().read(name);
    return typeof v === 'number' ? Math.trunc(v) : undefined;
  }

  /** Data.category title (`settingV2.<name>.name`) for the settings dialog. */
  title(): string { return mdt(`mdtx.settings.${this.key}`); }
}

/** SettingsV2.ChoosePref (kt L285-289) — a SliderPref over value names. */
export class ChoosePref extends SliderPref {
  constructor(key: string, public readonly values: string[], def: number) {
    super(key, def, 0, values.length - 1, 1, (v) => values[Math.trunc(v)] ?? String(v));
  }

  /** ChoosePref.cycle() — (get()+1) % values.length. */
  cycle(): void { this.set((this.get() + 1) % this.values.length); }
}

// ---------------------------------------------------------------------------
// VarsX.bundle label maps used by the ported SliderPrefs (UiTextBundle.kt
// L113-123 + UiTextBundleEn.kt L86-95; the special values 0/30 etc. stay
// literal, the multiplier tail goes through mdt()).
// ---------------------------------------------------------------------------

/** Strings.autoFixed(v, 1) — one decimal, trailing zeros trimmed. */
function autoFixed1(v: number): string {
  const s = v.toFixed(1);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

/** UiTextBundle.hpOrAll — ">0: {v}[red]HP" else "全部显示"/"Show all". */
function hpOrAll(v: number): string {
  return v > 0 ? `${v}[red]HP` : mdt('mdtx.label.hpOrAll');
}

/** UiTextBundle.percentOrOff — ">0: {v}%" else "关闭"/"Off". */
function percentOrOff(v: number): string {
  return v > 0 ? `${v}%` : mdt('mdtx.label.off');
}

/** UiTextBundle.radarSpeedMode — 0 关闭 / 30 瞬间完成 / x{v*0.2}倍搜索速度. */
function radarSpeedMode(v: number): string {
  if (v === 0) return mdt('mdtx.label.off');
  if (v === 30) return mdt('mdtx.label.radarSpeed.instant');
  return mdt('mdtx.label.radarSpeed.mult', autoFixed1(v * 0.2));
}

/** UiTextBundle.radarSizeMode — 0 固定大小 / x{v*0.1}倍. */
function radarSizeMode(v: number): string {
  if (v === 0) return mdt('mdtx.label.radarSize.fixed');
  return mdt('mdtx.label.radarSize.mult', autoFixed1(v * 0.1));
}

// W22-M4b label maps (UiTextBundle.kt L28-29 + UiTextBundleEn.kt L18-19 and
// the zhToEn "无限制"→"Unlimited" L287; VarsX.kt L101-104's maxSchematicSize
// labelMap).

/** VarsX.kt L86 labelMap bundle.itemSelectionHeight — "{v} 行" / "{v} rows". */
function rowsLabel(v: number): string {
  return `${v} ${mdt('mdtx.label.rows')}`;
}
/** VarsX.kt L91 labelMap bundle.itemSelectionWidth — "{v} 列" / "{v} columns". */
function columnsLabel(v: number): string {
  return `${v} ${mdt('mdtx.label.columns')}`;
}
/** VarsX.kt L101-104 labelMap — 257 = i("无限制")/"Unlimited", else "{v}x{v}". */
function schematicSizeLabel(v: number): string {
  return v === 257 ? mdt('mdtx.label.unlimited') : `${v}x${v}`;
}

// ---------------------------------------------------------------------------
// feature toggles (upstream keys in comments; mdtx.* legacy fallbacks)
// ---------------------------------------------------------------------------

/** DamagePopup.java L42 `damagePopup.enable` (upstream default: off). */
export const damagePopupPref = new CheckPref('damagePopup.enable', true)
  .addFallbackName('mdtx.damagePopup');
/** DamagePopup.java L44 `damagePopup.showHeal` (upstream default: off). */
export const healPopupPref = new CheckPref('damagePopup.showHeal', true)
  .addFallbackName('mdtx.damagePopup.showHeal');
/** DamagePopup.java L45 `damagePopup.minHealth` 0..4000 step 50 (upstream
 * default 600; port default 0 = the W20-A3 policy — the port previously
 * showed popups for ALL units, and 600 would suppress nearly every demo wave
 * enemy; the slider restores the full upstream range). */
export const damagePopupMinHealthPref = new SliderPref('damagePopup.minHealth', 0, 0, 4000, 50, hpOrAll)
  .addFallbackName('mdtx.damagePopup.minHealth');
/** DamagePopup.java L43 `damagePopup.playerOnly` (upstream default true — only
 * popups whose damage source is controlled by the local player, upstream
 * check L70 `playerOnly.get() && !inControl(getOwner(event.source))`).
 * W22-M4b: STORE-ONLY — the port's polling diff (damagepopup.ts) carries no
 * damage-source payload, so attribution-based filtering cannot be wired;
 * the value persists under the upstream key ready for the future hook. */
export const damagePopupPlayerOnlyPref = new CheckPref('damagePopup.playerOnly', true);

// -- RenderExt render filters (RenderExt.java L60-81) -------------------------

/** RenderExt.java L63 `entityRender.unitHide` (MemoryStore default false). */
export const unitHidePref = new CheckPref('entityRender.unitHide', false)
  .addFallbackName('mdtx.unitHide');
/** RenderExt.java L64 `entityRender.unitHideExcludePlayers` (default true). */
export const unitHideExcludePlayersPref = new CheckPref('entityRender.unitHideExcludePlayers', true)
  .addFallbackName('mdtx.unitHideExcludePlayers');
/** RenderExt.java L65 SliderPref `entityRender.unitHideMinHealth` 0..4000 step 50 (default 0, label v+"[red]HP"). */
export const unitHideMinHealthPref = new SliderPref('entityRender.unitHideMinHealth', 0, 0, 4000, 50, hpOrAll)
  .addFallbackName('mdtx.unitHideMinHealth');
/** RenderExt.java L60 `entityRender.noBulletShow` (default false). */
export const noBulletShowPref = new CheckPref('entityRender.noBulletShow', false)
  .addFallbackName('mdtx.noBulletShow');
/** RenderExt.java L79 SliderPref `block.healthBarMinHealth` 0..4000 step 50 (default 0, label hpOrAll). */
export const healthBarMinHealthPref = new SliderPref('block.healthBarMinHealth', 0, 0, 4000, 50, hpOrAll)
  .addFallbackName('mdtx.healthBarMinHealth');
/** RenderExt.java L80 ChoosePref `block.renderLevel` — 隐藏全部建筑 / 只显示建筑状态 / 全部显示 (default 2). */
export const blockRenderLevelPref = new ChoosePref('block.renderLevel', [
  mdt('mdtx.blockLevel.0'), mdt('mdtx.blockLevel.1'), mdt('mdtx.blockLevel.2'),
], 2).addFallbackName('mdtx.blockRenderLevel');

// -- W22-M4b P0 block.* additions (RenderExt.java L73-81, upstream order) ----
// All three transparency sliders are STORE-ONLY: the carried-item overlay /
// overdrive-zone / mend-zone draws they feed (RenderExt.draw) are unported.

/** RenderExt.java L75 SliderPref `block.hiddenItemTransparency` 0..100 step 2 (default 0, percentOrOff — 带桥/交叉器内物品的不透明度). */
export const hiddenItemTransparencyPref = new SliderPref('block.hiddenItemTransparency', 0, 0, 100, 2, percentOrOff);
/** RenderExt.java L76 SliderPref `block.overdriveZoneTransparency` 0..100 step 2 (default 0, percentOrOff — 超速范围的不透明度). */
export const overdriveZoneTransparencyPref = new SliderPref('block.overdriveZoneTransparency', 0, 0, 100, 2, percentOrOff);
/** RenderExt.java L77 SliderPref `block.mendZoneTransparency` 0..100 step 2 (default 0, percentOrOff — 修复范围的不透明度). */
export const mendZoneTransparencyPref = new SliderPref('block.mendZoneTransparency', 0, 0, 100, 2, percentOrOff);
/** RenderExt.java L81 CheckPref `block.logicDisplayNoBorder` (default false —
 * removes the LogicDisplay border draw). STORE-ONLY (blockrender border path
 * unported; the RenderExt.java L123 field it feeds is upstream-only). */
export const logicDisplayNoBorderPref = new CheckPref('block.logicDisplayNoBorder', false);

// -- W22-M4b P0 debug.* (RenderExt.java L73 + bundle L191-193) -------------

/** RenderExt.java L73 CheckPref `debug.renderSort` (default false — sort the
 * draw batch by texture, bundle "渲染排序"). STORE-ONLY: the port's render
 * pipeline keeps the upstream default draw order (no texture-sort pass). */
export const renderSortPref = new CheckPref('debug.renderSort', false);

// -- old ARC settings MindustryX surfaces (ArcOld; upstream keys are the
//    legacy names themselves — bundle setting.*.name, no dots) ---------------

/** RenderExt.java L130 `blockBars` (default false). */
export const drawBarsPref = new CheckPref('blockBars', false)
  .addFallbackName('mdtx.drawBars');
/** RenderExt.java L131 `blockBars_mend` (default false). */
export const drawBarsMendPref = new CheckPref('blockBars_mend', false)
  .addFallbackName('mdtx.drawBarsMend');
/** ArcUnits.java L32 `unitHealthBar` (default false). */
export const unitHealthBarPref = new CheckPref('unitHealthBar', false)
  .addFallbackName('mdtx.unitHealthBar');

// -- gameUI.* (RenderExt.java L67-70 + OverlayUI.kt L451) --------------------

/** RenderExt.java L67 `gameUI.spawnerWaveDisplay` (upstream default: true). */
export const spawnerShowPref = new CheckPref('gameUI.spawnerWaveDisplay', true)
  .addFallbackName('mdtx.spawnerShow');
/** RenderExt.java L69 `gameUI.mouseInfo` (upstream default: off; demo default on). */
export const mouseInfoPref = new CheckPref('gameUI.mouseInfo', true)
  .addFallbackName('mdtx.mouseInfo');

// -- W22-M4b P0 gameUI.* additions (LogicExt.java L26 + VarsX.kt L86-93) ----

/** LogicExt.java L26 CheckPref `gameUI.invertMapClick` (default false — swaps
 * the minimap left/right buttons; upstream reads it every update, L51).
 * W22-M4b: STORE-ONLY — the minimap click layer lives in hud.ts (another
 * agent's file; handover, see W22-M4b-PROGRESS.md). */
export const invertMapClickPref = new CheckPref('gameUI.invertMapClick', false);
/** VarsX.kt L86 SliderPref `gameUI.itemSelectionHeight` 4..12 (default 4,
 * label rowsLabel — 建筑选择框行数). STORE-ONLY: the build-menu selection
 * table row count is hud.ts (handover). */
export const itemSelectionHeightPref = new SliderPref('gameUI.itemSelectionHeight', 4, 4, 12, 1, rowsLabel);
/** VarsX.kt L91 SliderPref `gameUI.itemSelectionWidth` 4..12 (default 4,
 * label columnsLabel — 建筑选择框列数). STORE-ONLY (hud.ts handover). */
export const itemSelectionWidthPref = new SliderPref('gameUI.itemSelectionWidth', 4, 4, 12, 1, columnsLabel);

// -- W22-M4b P0 — the VarsX flat keys (VarsX.kt L62-114; category "" — the
//    key has no dot, Data.category = "" (SettingsV2.kt L161)) -----------------
// All STORE-ONLY: their consumers live in unported modules / other agents'
// files (see W22-M4b-PROGRESS.md for the per-key hook).

/** VarsX.kt L63 SliderPref `additionInventoryColumns` 0..12 (default 0 — wider
 * selection/inventory columns; upstream legacy fallback "blockInventoryWidth").
 * STORE-ONLY (hud.ts inventory layout, handover). */
export const additionInventoryColumnsPref = new SliderPref('additionInventoryColumns', 0, 0, 12);
/** VarsX.kt L68 SliderPref `minimapSize` 40..400 step 10 (default 140).
 * STORE-ONLY (minimap sizing is hud.ts, handover). */
export const minimapSizePref = new SliderPref('minimapSize', 140, 40, 400, 10);
/** VarsX.kt L77 CheckPref `staticShieldsBorder` (default false — patch 0017's
 * force-shield static border). STORE-ONLY (patch 0017 unported). */
export const staticShieldsBorderPref = new CheckPref('staticShieldsBorder', false);
/** VarsX.kt L80 CheckPref `allUnlocked` (default false — 显示所有内容(含隐藏);
 * toggled by the mappingTool 解禁 button, AdvanceToolTable.kt L95-96).
 * STORE-ONLY (the content unlock layer is unported). */
export const allUnlockedPref = new CheckPref('allUnlocked', false);
/** VarsX.kt L71 CheckPref `arcTurretPlaceCheck` (default false — 炮台放置时显示
 * 禁建范围). STORE-ONLY (ArcBuilds unported, C9). */
export const arcTurretPlaceCheckPref = new CheckPref('arcTurretPlaceCheck', false);
/** VarsX.kt L74 CheckPref `arcTurretPlacementItem` (default false — 炮台显示
 * 不同弹药射程). STORE-ONLY (ArcBuilds unported, C9). */
export const arcTurretPlacementItemPref = new CheckPref('arcTurretPlacementItem', false);
/** VarsX.kt L101 SliderPref `maxSchematicSize` 64..257 (default
 * Vars.maxSchematicSize = 64 — Vars.java L189; label schematicSizeLabel — 257
 * shows 无限制/Unlimited). STORE-ONLY: the drag cap is a const in
 * dialogs-schematics.ts L616 (handover). */
export const maxSchematicSizePref = new SliderPref('maxSchematicSize', 64, 64, 257, 1, schematicSizeLabel);
/** VarsX.kt L107 CheckPref `autoSelectSchematic` (default false — 蓝图自动选择).
 * STORE-ONLY (schematic-dialog auto-filter unported). */
export const autoSelectSchematicPref = new CheckPref('autoSelectSchematic', false);

/** OverlayUI.kt L451 `gameUI.overlayButton` (upstream default: true). */
export const overlayButtonPref = new CheckPref('gameUI.overlayButton', true)
  .addFallbackName('mdtx.gameUI.overlayButton');

// -- ArcRadar (ArcRadar.java L51-54) -----------------------------------------

/** ArcRadar.java L51 SliderPref `arcExtra.radarMode` 1..30 step 1 (default 1,
 * label radarSpeedMode — extendSpd = mode*0.2; mode 30 = the instant branch). */
export const radarModePref = new SliderPref('arcExtra.radarMode', 1, 1, 30, 1, radarSpeedMode)
  .addFallbackName('mdtx.arcExtra.radarMode');
/** ArcRadar.java L53 SliderPref `arcExtra.radarSize` 0..50 step 1 (default 0,
 * label radarSizeMode — sizeRate = size==0 ? 1 : size*0.1/displayScale). */
export const radarSizePref = new SliderPref('arcExtra.radarSize', 0, 0, 50, 1, radarSizeMode)
  .addFallbackName('mdtx.arcExtra.radarSize');

// -- port-only switches (NO upstream storage key — documented deviations) ----

/**
 * ArcRadar.mobileRadar is a plain `public static boolean` upstream (ArcRadar
 * L33 — NOT persisted); the port persists the toolbar 雷达开关 button under
 * this port-specific key so the toggle survives reloads.
 */
export const radarPref = new CheckPref('mdtx.radar', false);
/** patches/client/0031 minimap extras are unconditional upstream; the port
 * keeps an always-on (undocumented) pref purely as a feature marker. */
export const minimapExtPref = new CheckPref('mdtx.minimapExt', true);

// -- NewCoreItemsDisplay section toggles (upstream keys, default true) --------

/** Java: NewCoreItemsDisplay.java L53-56 — the coreItems WINDOW's gear-panel
 *  checkboxes (settingV2.coreItems.showItem/showUnit/showPlan/showPower). */
export const coreItemsShowItemPref = new CheckPref('coreItems.showItem', true)
  .addFallbackName('mdtx.coreItems.showItem');
export const coreItemsShowUnitPref = new CheckPref('coreItems.showUnit', true)
  .addFallbackName('mdtx.coreItems.showUnit');
export const coreItemsShowPlanPref = new CheckPref('coreItems.showPlan', true)
  .addFallbackName('mdtx.coreItems.showPlan');
export const coreItemsShowPowerPref = new CheckPref('coreItems.showPower', true)
  .addFallbackName('mdtx.coreItems.showPower');

// -- TeamsStatDisplay (TeamsStatDisplay.kt L30-32 — in-memory booleans, NOT
//    persisted upstream; the port keeps them module-local in teamsstats.ts) --
