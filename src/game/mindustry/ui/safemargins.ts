/**
 * ui/safemargins.ts — W19-B3 R4: the safe-area/scene-margin layer.
 *
 * Java source (mindustry/core/UI.java, v159.7 — read from the reference git
 * objects, sparse checkout does not materialize core/):
 *
 *   L257-271  updateMargins():
 *     int[] insets = Core.graphics.getSafeInsets();
 *     int customPadding = (int)Scl.scl(Core.settings.getInt("uiEdgePadding", 0));
 *     Core.scene.marginLeft   = insets[0];
 *     Core.scene.marginRight  = insets[1];
 *     Core.scene.marginTop    = insets[2];
 *     Core.scene.marginBottom = insets[3];
 *     if(Core.graphics.getHeight() > Core.graphics.getWidth()){   // portrait
 *         Core.scene.marginTop    += customPadding;
 *         Core.scene.marginBottom += customPadding;
 *     }else{                                                      // landscape
 *         Core.scene.marginLeft  += customPadding;
 *         Core.scene.marginRight += customPadding;
 *     }
 *
 *   L122-127 loadSync(): right after `Core.scene = new Scene()` +
 *     `Core.input.addProcessor(Core.scene)` → `updateMargins();`
 *   L275-281 resize(): `updateMargins(); Core.scene.resize(w, h);`
 *
 * Port call sites: ui.ts UI.init() (loadSync site — Core.scene is assigned in
 * launcher.ts before UI.init runs) and UI.resize() — see those two one-line
 * insertions.
 *
 * Why a separate module (deviation from W18-A3's layout, which had this
 * function in mobileui.ts): ui.ts must import it, but mobileui.ts imports
 * ui.ts — a direct ui.ts → mobileui.ts import would close an import cycle
 * (W19 ground rule 4). This module imports only leaf modules (Core, Scl,
 * arc Settings), so the import graph stays acyclic.
 *
 * Consumers of the margins once set (all already in the tree):
 *   - arc/scene/scene.ts act() L143-146 — root placement/size (the port's
 *     y-down equivalent of Java Scene.java L156-159 `root.y = marginBottom`).
 *   - ui/mobileui.ts — the two "for better inset visuals" rects
 *     (HudFragment.java L361-367, MobileInput.java L319-323).
 *   - ui/blockinv.ts / ui/blockconfig.ts — floating panel positioning
 *     (BlockInventoryFragment.java L236, BuildingComp.java L1685).
 */
import { Core } from '@/game/core';
import { Scl } from '@/game/arc/util/math';
import { settings as sharedSettings } from '@/game/arc/settings';
import type { Settings } from '@/game/arc/settings';

/** Java Core.settings (see core/vars.ts appSettings). */
function appSettings(): Settings {
  return (Core.settings as Settings | null) ?? sharedSettings;
}

/**
 * UI.updateMargins (UI.java L257-271) — refresh Core.scene.margin* from the
 * platform safe insets + the "uiEdgePadding" setting (Scl-scaled; the setting
 * slider lives in SettingsMenuDialog, which calls ui.updateMargins() — the
 * port's settings dialog simply calls this export).
 */
export function updateSceneMargins(): void {
  const scene = Core.scene;
  if (scene === null) return; // Java resize() guard (UI.java L277)
  const graphics = Core.graphics;

  const insets = graphics !== null ? graphics.getSafeInsets() : [0, 0, 0, 0];
  const customPadding = Math.trunc(Scl.sclx(appSettings().getInt('uiEdgePadding', 0)));

  scene.marginLeft = insets[0];
  scene.marginRight = insets[1];
  scene.marginTop = insets[2];
  scene.marginBottom = insets[3];

  if (graphics !== null && graphics.height > graphics.width) {
    // portrait: pad the long edges (top/bottom)
    scene.marginTop += customPadding;
    scene.marginBottom += customPadding;
  } else {
    // landscape: pad the long edges (left/right)
    scene.marginLeft += customPadding;
    scene.marginRight += customPadding;
  }
}
