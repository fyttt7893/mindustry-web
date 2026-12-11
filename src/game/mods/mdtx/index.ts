/**
 * index.ts — MindustryX client-QoL mod layer (W20-A3 / New Req 1).
 *
 * Source project: TinyLake/MindustryX ("Optimized mindustry server & client
 * with more API & QoL (v154+, compatible with vanilla)") — the client QoL
 * subset ported to this JS Mindustry port. The Java client wires every
 * feature from `src/mindustryX/Hooks.java` (onClientLoad → feature init
 * calls); activate() below is that single wiring point.
 *
 * Activation contract (from boot/launcher.ts):
 *   - ONLY runs when the page is loaded with `?mdtx=true`
 *     (mindustry/core/vars.ts `mdtxEnabled` — the same URL-parameter pattern
 *     as `?device=mobile|desktop`). The module is a DYNAMIC import, so
 *     without the flag none of this code is ever fetched, imported or run —
 *     zero behavior difference, zero import side effects (ground rule
 *     §1.4: no module-scope registration depending on other modules' values
 *     at eval time; everything below runs post-boot inside activate()).
 *   - Called after the app loop has started (post ClientLoadEvent wiring),
 *     so Core.scene/Core.fonts/renderer/Groups are all live.
 *
 * Ported features (see each module header for the Java source + lines):
 *   timecontrol.ts  TimeControl.java      — game speed ×½/×2/pause/normal
 *   damagepopup.ts  DamagePopup.java      — damage/heal number popups
 *   waveinfo.ts     WaveInfoDisplay.java + ArcWaveSpawner.java — wave preview
 *   spawnshow.ts    ArcSpawnerShow.java   — spawn-point drop-zone inspector
 *   mouseinfo.ts    RenderExt.java L333-  — cursor coordinate label
 *   renderext.ts    RenderExt.java + ArcUnits.java — unitHide/noBulletShow/
 *                    blockRenderLevel/drawBars/unitHealthBar render filters
 *   radar.ts        ArcRadar.java         — the arc world radar
 *   minimapext.ts   patch 0031            — minimap spawns + camera bounds
 *   coreitems.ts    NewCoreItemsDisplay.java — core items/units/power/plans
 *   shiftreplace.ts patch 0062            — shift-drag conveyor replacement
 *   tooltable.ts    NewToolTable.kt       — the floating toggle bar (UI hub)
 */
import { UI } from '@/game/mindustry/ui/ui';
import { mdt } from './mdtx-bundle';
import { initTimeControl } from './timecontrol';
import { initDamagePopup } from './damagepopup';
import { initWaveInfo } from './waveinfo';
import { initSpawnShow } from './spawnshow';
import { initMouseInfo } from './mouseinfo';
import { initRenderExt } from './renderext';
import { initRadar } from './radar';
import { initMinimapExt } from './minimapext';
import { initCoreItems } from './coreitems';
import { initShiftReplace } from './shiftreplace';
import { initToolTable } from './tooltable';

let activated = false;

/** Hooks.onClientLoad equivalent — wires every ported feature once. */
export function activate(): void {
  if (activated) return;
  activated = true;

  // feature init order mirrors MindustryX Hooks.java: logic features first,
  // the UI (tool table + wave panel) last — the wave panel is built inside
  // the tool table strip
  initTimeControl();
  initDamagePopup();
  initWaveInfo();
  initSpawnShow();
  initMouseInfo();
  // batch 2: render filters (Hooks.java RenderExt.init) before the overlays
  // that draw on top (ArcRadar), then the panels
  initRenderExt();
  initRadar();
  initMinimapExt();
  initCoreItems();
  initShiftReplace();
  initToolTable();

  // MindustryX shows a client banner on load (VarsX "MDTX 已启用")
  try {
    UI.announce(mdt('mdtx.activated'), 3);
  } catch {
    // announce is cosmetic
  }
}
