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

// -- feature toggles (upstream keys in comments) -------------------------------

/** DamagePopup.java L41 `damagePopup.enable` (upstream default: on). */
export const damagePopupPref = new CheckPref('mdtx.damagePopup', true);
/** WaveInfoDisplay — part of the upstream HUD (default: on). */
export const waveInfoPref = new CheckPref('mdtx.waveInfo', true);
/** RenderExt.java L68 `gameUI.spawnerWaveDisplay` (upstream default: true). */
export const spawnerShowPref = new CheckPref('mdtx.spawnerShow', true);
/** RenderExt.java L70 `gameUI.mouseInfo` (upstream default: off; demo default on). */
export const mouseInfoPref = new CheckPref('mdtx.mouseInfo', true);
