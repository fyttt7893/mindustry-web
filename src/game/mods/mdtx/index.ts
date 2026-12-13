/**
 * index.ts — MindustryX client-QoL mod layer (W20-A3 / W21-A7).
 *
 * Source project: TinyLake/MindustryX ("Optimized mindustry server & client
 * with more API & QoL (v154+, compatible with vanilla)") — the client QoL
 * subset ported to this JS Mindustry port. The Java client wires every
 * feature from `src/mindustryX/Hooks.java` (init → feature init calls, L39-48)
 * and the UI from `src/mindustryX/features/UIExtKt.kt` (init → OverlayUI.init
 * + window registration, L20-70); activate() below is that single wiring
 * point.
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
 *   overlayui.ts    OverlayUI.kt          — the window manager (entry UI)
 *   tooltable.ts    NewToolTable.kt + SettingsV2.kt + AdvanceToolTable.kt
 *                    (+ Settings.java L12-27 — the vanilla settings-menu
 *                    "MindustryX" category entry, W22-M4b)
 *   teamsstats.ts   TeamsStatDisplay.kt + Format.kt — multi-team resource
 *                    display (W22-M4: the teamsStats OverlayUI window)
 *   protocol-compat.ts patches 0047+0063 — cross-version server compat
 *                    (W22-N4: mockProtocol/ProtocolMap forceJoin + the
 *                    JoinDialog server-version probe hook)
 *
 * The UI entry is the MindustryX OverlayUI (UIExtKt.init): a left-edge gear
 * button (or the Z key) opens the window manager; the feature panels are
 * draggable windows added from the panel picker. Feature toggles live in
 * the quickTool window's settings dialog (the gear button inside it).
 */
import { state } from '@/game/mindustry/core/state';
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
import { initOverlayUI, registerWindow } from './overlayui';
import { buildNewToolTable, buildAdvanceToolTable, initSettingsEntry } from './tooltable';
import { buildWaveInfoPanel } from './waveinfo';
import { buildCoreItemsPanel, coreItemsWindowSettings } from './coreitems';
import { buildTeamsStatPanel, initTeamsStats } from './teamsstats';
// W22-N4: cross-version server compatibility (JoinDialog forceJoin hook).
import { initProtocolCompat } from './protocol-compat';

let activated = false;

/** Hooks.init + UIExtKt.init — wires every ported feature once. */
export function activate(): void {
  if (activated) return;
  activated = true;

  // Hooks.java L39-48 feature init order (ported subset): logic features
  // first, UI last
  initTimeControl();
  initDamagePopup();
  initWaveInfo();
  initSpawnShow();
  initMouseInfo();
  // batch 2: render filters (Hooks.java RenderExt.init) before the overlays
  // that draw on top (ArcRadar), then the data panels
  initRenderExt();
  initRadar();
  initMinimapExt();
  initShiftReplace();
  initCoreItems();
  // W22-M4: TeamsStatDisplay (multi-team resource display)
  initTeamsStats();
  // W22-N4: JoinDialog cross-version compat hook (server-version probe +
  // forceJoin dialog — protocol-map.ts mockProtocol/ProtocolMap state).
  // Upstream: the 0047/0063 patches are client-wide; the mdtx layer is the
  // port's opt-in boundary, so the hook installs only in ?mdtx=true sessions.
  initProtocolCompat();

  // UIExtKt.init L23-65: OverlayUI.init() first, then window registration.
  // `val inGameOnly = Prov { Vars.state.isGame }`
  initOverlayUI();
  const inGameOnly = (): boolean => state.isGame;
  // registration order = the panel-picker order (upstream UIExtKt.init L29-65
  // subset: debug/auxiliaryTools/quickTool/mappingTool/advanceBuildTool/
  // teamsStats/coreItems/waveInfo/… — the not-ported ones are documented in
  // W22-M4-PROGRESS.md)
  registerWindow('quickTool', buildNewToolTable(), { availability: inGameOnly });
  registerWindow('mappingTool', buildAdvanceToolTable(), { availability: inGameOnly });
  registerWindow('teamsStats', buildTeamsStatPanel(), { availability: inGameOnly });
  registerWindow('coreItems', buildCoreItemsPanel(), {
    availability: inGameOnly,
    settings: coreItemsWindowSettings(),
  });
  registerWindow('waveInfo', buildWaveInfoPanel(), { availability: inGameOnly });

  // UIExt.java L36-37 — UIExtKt.init() then Settings.addSettings(): the
  // "MindustryX" category in the vanilla settings menu (W22-M4b — the
  // missing entry ① of the M4a matrix; the same SettingsV2 table the
  // quickTool gear shows, now reachable from Settings → MindustryX).
  initSettingsEntry();

  // no load announcement: upstream has none either (the entry is the
  // OverlayUI gear button + the Z key)
  void mdt;
}
