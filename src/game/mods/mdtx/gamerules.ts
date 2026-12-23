/**
 * gamerules.ts — W27-C5 game-rule setting gates.
 *
 * MindustryX upstream (TinyLake/MindustryX):
 *   - `src/mindustryX/VarsX.kt` L63-114 — the VarsX pref roster (game-rule
 *     class): L77 `staticShieldsBorder`, L80 `allUnlocked`.
 *   - `src/mindustryX/features/RenderExt.java` L81 `logicDisplayNoBorder0 =
 *     CheckPref("block.logicDisplayNoBorder")` (fallback name
 *     "logicDisplayNoBorder", L99; cached per-frame into the static field at
 *     L123).
 *   - `src/mindustryX/features/ArcOld.java` L34 `showPlacementEffect =
 *     CheckPref("block.arcPlacementEffect")` (fallback "arcPlacementEffect",
 *     L40).
 *
 * This module is the W27-C5 "mdtx 域辅助文件": the four game-rule pref READERS
 * imported by the vanilla-side wiring points (game/research.ts,
 * world/block.ts, world/blocks/defense.ts, world/blocks/logicblocks.ts) so
 * those files never import the whole settings roster — one inert data module
 * (same import model as ui/title-manager.ts → mdtx-bundle.ts; no side effects
 * at eval time, all reads lazy through appSettings()).
 *
 * The pref VALUES only become settable through the MindustryX settings dialog
 * (tooltable.ts, ?mdtx=true), so without the mod layer every reader below
 * returns the persisted value or the upstream default (false) — bit-identical
 * vanilla behavior.
 */
import {
  allUnlockedPref,
  staticShieldsBorderPref,
  logicDisplayNoBorderPref,
  arcPlacementEffectPref,
} from './settings';

/**
 * VarsX.kt L80 `allUnlocked` — patch 0040 "worldCreator (创世神) allUnlocked
 * (解锁)": gates UnlockableContent.unlockedNow()/unlockedNowHost(),
 * Block.isVisible() and PlacementFragment.unlocked(block).
 */
export function allUnlockedActive(): boolean {
  return allUnlockedPref.get();
}

/**
 * VarsX.kt L77 `staticShieldsBorder` — patch 0017 "FR: staticShield": the
 * shield renders as a STATIC boundary instead of the animated (rippling)
 * shield dome.
 */
export function staticShieldsBorderActive(): boolean {
  return staticShieldsBorderPref.get();
}

/**
 * RenderExt.java L81 `block.logicDisplayNoBorder` — patch 0016: LogicDisplay
 * renders without its outer frame (block body sprite skipped; the content
 * rect is enlarged +16 to cover the frame area upstream).
 */
export function logicDisplayNoBorderActive(): boolean {
  return logicDisplayNoBorderPref.get();
}

/**
 * ArcOld.java L34 `block.arcPlacementEffect` — RenderExt.onSetBlock
 * (L229-250): the placement range-circle effect when a turret/radar/core/
 * mend/overdrive/logic building is set.
 */
export function arcPlacementEffectActive(): boolean {
  return arcPlacementEffectPref.get();
}
