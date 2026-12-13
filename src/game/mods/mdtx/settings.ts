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
 *     browser-equivalent). The key table is in W22-M4-PROGRESS.md.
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
