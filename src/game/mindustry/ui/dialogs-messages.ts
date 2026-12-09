/**
 * dialogs-messages — the LExecutor `message`/`cutscene` display path + the
 * in-map objective MARKER draw pass, 1:1 with Java v159.7.
 *
 * The Onset does not use `message`/`cutscene` (its tutorial is the objectives
 * system), but custom maps drive them from world processors — and the
 * objectives' world markers render through the same Renderer pass.
 *
 * SOURCES:
 *   mindustry/logic/LExecutor.java L1890-1945 (FlushMessageI: notify →
 *     ui.hudfrag.showToast, announce → ui.announce, toast → ui.showInfoToast,
 *     mission → state.rules.mission) + L1309-1312 (CutsceneI pan/zoom/stop).
 *   mindustry/core/UI.java L407-424 (showInfoToast), L626-653 (announce +
 *     hasAnnouncement/lastAnnouncement).
 *   mindustry/ui/fragments/HudFragment.java L728-742 (scheduleToast +
 *     hasToast), L744-778 (showToast button popup).
 *   mindustry/ui/fragments/HudFragment.java L261-266 (SectorCaptureEvent →
 *     announce "@sector.capture.current" when the sector is being played).
 *   mindustry/core/Renderer.java L384-400 (objective + state marker draw,
 *     scaleFactor = 4f / renderer.getDisplayScale()).
 *   mindustry/input/InputHandler.java L941-947 (logicCutscene camera pan)
 *     + mindustry/core/Renderer.java L156-162 (logicCutsceneZoom target).
 *
 * Wiring: hud.ts calls initMessagesUI() once at HUD build. env-binding's
 * `ui` hooks (message statement) delegate here via setLogicMessageUI.
 */
import Core from '@/game/core';
import { Table } from '@/game/arc/scene/table';
import { Label } from '@/game/arc/scene/widgets';
import { Align } from '@/game/arc/graphics/font';
import { Draw } from '@/game/arc/graphics/batch';
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { state } from '@/game/mindustry/core/state';
import { Icon } from '@/game/mindustry/ui/icons'; // W12-R10 D4
import { Events, SectorCaptureEvent, ResetEvent } from '@/game/mindustry/core/events';
import { bundle } from '@/game/mindustry/core/bundles';
import { content, ContentType } from '@/game/mindustry/core/content';
import type { SectorPreset } from '@/game/mindustry/type/types';
import { parseSectorKey } from '@/game/mindustry/game/research';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { control } from '@/game/mindustry/input/inputhandler';
import { hudfrag } from '@/game/mindustry/ui/hud';
import { UI, labelStyle } from '@/game/mindustry/ui/ui';
import { Styles } from '@/game/mindustry/ui/styles';
import { logicCutsceneState, setLogicMessageUI, type LogicMessageUI } from '@/game/mindustry/logic/env-binding';
import {
  objectivesRuntime, setCamerascaleProvider, setSelectedUnitsProvider,
} from '@/game/mindustry/logic/mapobjectives';

// ===========================================================================
// announce (UI.announce — UI.java L631-653)
// ===========================================================================

/** Java UI.lastAnnouncement — the currently displayed announcement table. */
let lastAnnouncement: Table | null = null;

/**
 * Java UI.announce(text, duration): black3 table, outline label, fadeOut.
 * Exported for the sector land-info announce (W14-A3b — launchanim.ts; the
 * ui.ts UI.announce is a legacy non-1:1 variant kept only as the pre-init
 * fallback in env-binding).
 */
export function announce(text: string, duration: number): void {
  const t = new Table(Styles.black3);
  t.touchable = 'disabled';
  const cell = t.margin(8).add(text);
  labelStyle(cell, Styles.outlineLabel);
  const label = cell.get() as Label | null;
  if (label != null) label.setAlignment(Align.center);
  let life = 0;
  // Java UI.java L636-643 — the per-frame update is: setPosition(center),
  // toFront(), then remove when out of game (the fade is a separate action).
  const positionCenter = (): void => {
    // Java: Core.graphics.getWidth()/getHeight() — the port's GraphicsApi
    // exposes them as `width`/`height` fields (nullable until app init).
    t.setPosition((Core.graphics?.width ?? 0) / 2, (Core.graphics?.height ?? 0) / 2, Align.center);
  };
  t.update(() => {
    positionCenter();
    t.toFront();

    if (state.isMenu || !hudfrag.shown) {
      t.remove();
      return;
    }
    // Java: actions(Actions.fadeOut(duration, Interp.pow4In), Actions.remove()).
    life += Time.delta / 60;
    t.color.a = Math.max(0, 1 - pow4In(Math.min(1, life / duration)));
    if (life > duration) t.remove();
  });
  t.pack();
  // Java L649: t.act(0.1f) before Core.scene.add(t) — advances the fade-out
  // action by 0.1s and runs the update (centering) once, so the table never
  // renders its first frame at (0,0) with full alpha.
  life = 0.1;
  positionCenter();
  t.color.a = 1 - pow4In(Math.min(1, life / duration));
  Core.scene?.add(t);
  lastAnnouncement = t;
}

/** arc Interp.pow4In. */
function pow4In(a: number): number {
  return a * a * a * a;
}

/** Java UI.hasAnnouncement (L626-628): lastAnnouncement still in the scene. */
function hasAnnouncement(): boolean {
  return lastAnnouncement != null && lastAnnouncement.parent != null;
}

// ===========================================================================
// notify (HudFragment.showToast + scheduleToast — L728-778)
// ===========================================================================

/** Java HudFragment.lastToast (millis). */
let lastToast = 0;

/**
 * Java HudFragment.scheduleToast (L728-736): toasts queue with 3.5s spacing;
 * an incoming toast while one is showing is delayed past the window.
 */
function scheduleToast(run: () => void): void {
  const duration = 3.5 * 1000;
  const since = Time.timeSinceMillis(lastToast);
  if (since > duration) {
    lastToast = Time.millis();
    run();
  } else {
    Time.runTask(((duration - since) / 1000) * 60, run);
    lastToast += duration;
  }
}

/** Java HudFragment.showToast(String) → showToast(Icon.ok, text). */
function showToast(text: string): void {
  if (state.isMenu) return;
  // the button-style popup itself (uiNotify sfx, Tex.button, wrapped 280f
  // text, slide-down/up translate) lives in hud.ts showToastIcon — 1:1
  // (W12-R9b C9 slide landed; comment-only touch here, hud.ts owns the code).
  scheduleToast(() => hudfrag.showToast(text));
}

/** Java HudFragment.hasToast (L740-742). */
function hasToast(): boolean {
  return Time.timeSinceMillis(lastToast) < 3.5 * 1000;
}

// ===========================================================================
// toast (UI.showInfoToast — UI.java L407-424) — implemented in ui/ui.ts
// ===========================================================================

function showInfoToast(text: string, duration: number): void {
  UI.showInfoToast(text, duration);
}

// ===========================================================================
// init: env hook registration + capture announce + marker draw + cutscene
// ===========================================================================

let initialized = false;

/** Registers everything with the game; called from hud.ts build. */
export function initMessagesUI(): void {
  if (initialized) return;
  initialized = true;

  // message statement hooks (LExecutor FlushMessageI → env.ui). notify →
  // Icon.info @32 (LExecutor L1937 + HudFragment L765-766 — W12-R10 D4);
  // the plain showToast (Icon.ok) stays for sector-capture & generic uses.
  setLogicMessageUI({
    hasAnnouncement,
    hasToast,
    announce,
    showToast: (text: string) => scheduleToast(() => hudfrag.showToastIcon(Icon.info ?? null, text, 32)),
    showInfoToast,
  });

  // marker drawing (Renderer.java L385-400): qualified objectives' markers,
  // then state.markers (processor-created), each at its own draw layer.
  renderer.drawOverlays.push(() => {
    // Java: float scaleFactor = 4f / renderer.getDisplayScale()
    const scaleFactor = 4 / renderer.getDisplayScale();
    objectivesRuntime.sync(state.rules).eachRunning((obj) => {
      for (const marker of obj.markers) {
        if (marker.world) marker.draw(marker.autoscale ? scaleFactor : 1);
      }
    });
    objectivesRuntime.stateMarkers.each((marker) => {
      if (marker.world) marker.draw(marker.autoscale ? scaleFactor : 1);
    });
    Draw.reset();
  });

  // WorldLabel autoscale reads Vars.renderer.camerascale (WorldLabelComp
  // L106); CommandModeObjective reads control.input.selectedUnits (L672).
  setCamerascaleProvider(() => renderer.camerascale);
  setSelectedUnitsProvider(() => control.selectedUnits);

  // SectorCaptureEvent → announce (HudFragment.java L261-266). Java's
  // Label resolves "@key" bundle markup; the port resolves it here.
  Events.on(SectorCaptureEvent, (e) => {
    const current = state.rules.sector;
    const played = current !== null && (e.sector as { id?: number }).id != null &&
      current.endsWith(`-${(e.sector as { id: number }).id}`);
    if (played) {
      announce(bundle.get('sector.capture.current'), 5);
    } else {
      showToast(bundle.format('sector.capture', [sectorName(e)]));
    }
  });

  // cutscene camera (InputHandler.java L941-947): a scene-level updater runs
  // every rendered frame (like Java's input.update), even while paused.
  // (Empty Table: nothing to draw; touch disabled; Group.act only recurses
  // into VISIBLE children, so it must stay visible.)
  const driver = new Table();
  driver.setFillParent(true);
  driver.touchable = 'disabled';
  driver.update(() => {
    if (!state.isGame) return;
    if (logicCutsceneState.active && !renderer.isCutscene()) {
      // arc Vec2.lerpDelta(target, alpha): alpha = 1 - (1-alpha)^delta.
      const alpha = 1 - Math.pow(1 - logicCutsceneState.panSpeed, Time.delta);
      const cam = renderer.camera.position;
      cam.x += (logicCutsceneState.pan.x - cam.x) * alpha;
      cam.y += (logicCutsceneState.pan.y - cam.y) * alpha;
      // (Cutscene zoom is handled by renderer.maintainCamera via the
      // cutsceneProvider — W12-R10 D2: this driver must NOT overwrite
      // targetscale/setScale, or the player's zoom is lost after the scene.)
    } else {
      logicCutsceneState.zoom = -1;
    }
  });
  Core.scene?.add(driver);

  // clear announcements/toasts on world reset (Java lastAnnouncement dies
  // with the scene; the port's scene persists across maps).
  // W12-R10 D2: give the renderer a cutscene provider (avoids a
// renderer→env-binding import cycle).
renderer.cutsceneProvider = () => logicCutsceneState;

Events.on(ResetEvent, () => {
    lastAnnouncement = null;
    lastToast = 0;
    // W12-R10 D3: a quit-to-menu mid-cutscene must not leak an active
    // cutscene (camera drift + locked input) into the next game (Java
    // InputHandler.updateState L1078-1084 / reset L920).
    logicCutsceneState.active = false;
    logicCutsceneState.zoom = -1;
    // W11-R7 D4: processor-created markers must not leak into the next map
    // (Java GameState.java L39 — fresh MapMarkers per state).
    objectivesRuntime.stateMarkers.clear();
  });
}

/** Sector display name for the capture toast (Java e.sector.name()). */
function sectorName(e: SectorCaptureEvent): string {
  const id = (e.sector as { id?: number }).id;
  const cur = parseSectorKey(state.rules.sector);
  if (cur !== null && id === cur.id) {
    const preset = (content.byType(ContentType.sector) as unknown as SectorPreset[])
      .find((p) => p.planet !== null && p.planet.name === cur.planet && p.sector === cur.id);
    if (preset != null) {
      const key = `sector.${preset.name}.name`;
      if (bundle.has(key)) return bundle.get(key);
    }
  }
  return `Sector ${id ?? '?'}`;
}
