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
 * All features default ON (the mod is opt-in as a whole via ?mdtx=true; the
 * upstream defaults vary per feature — documented per module).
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

  /** CheckPref.toggle(). */
  toggle(): void {
    this.set(!this.get());
  }
}

/** SettingsV2.SliderPref subset: named persisted int (UI slider not ported —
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

  set(value: number): void {
    appSettings().putInt(this.key, value);
  }
}

// -- feature toggles (upstream keys in comments) -------------------------------

/** DamagePopup.java L41 `damagePopup.enable` (upstream default: on). */
export const damagePopupPref = new CheckPref('mdtx.damagePopup', true);
/** WaveInfoDisplay — part of the upstream HUD (default: on). */
export const waveInfoPref = new CheckPref('mdtx.waveInfo', true);
/** RenderExt.java L68 `gameUI.spawnerWaveDisplay` (upstream default: true). */
export const spawnerShowPref = new CheckPref('mdtx.spawnerShow', true);
/** RenderExt.java L70 `gameUI.mouseInfo` (upstream default: off; demo default on). */
export const mouseInfoPref = new CheckPref('mdtx.mouseInfo', true);

// -- batch 2: RenderExt render filters (RenderExt.java L61-101) ----------------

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

// -- batch 2: ArcRadar / minimap / core items ----------------------------------

/** ArcRadar activation (upstream: BindingExt.arcDetail keybind, default unset —
 * the port replaces the keybind with a toolbar toggle). */
export const radarPref = new CheckPref('mdtx.radar', false);
/** Minimap extras in the HUD minimap (patches/client/0031 — always on upstream). */
export const minimapExtPref = new CheckPref('mdtx.minimapExt', true);
/** NewCoreItemsDisplay (replaces the vanilla core items panel while enabled). */
export const coreItemsExtPref = new CheckPref('mdtx.coreItems', false);
