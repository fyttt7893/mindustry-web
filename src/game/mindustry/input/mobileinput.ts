/**
 * MobileInput — port of mindustry.input.MobileInput.java (v159.7) plus the arc
 * gesture engine it plugs into (arc-core/src/arc/input/GestureDetector.java,
 * Arc @208a754044).
 *
 * SOURCES:
 *   mindustry/core/src/mindustry/input/MobileInput.java (v159.7, 1121 lines)
 *     — the whole gesture scheme: tap/touchDown/touchUp/longPress/pan/panStop/
 *       zoom (L518-1003), update() (L772-912), updateMovement (L1008-1118),
 *       autoPan (L914-941), checkTargets (L90-106), the selectPlans placement
 *       queue + confirm flow (tap L676-740, buildPlacementUI L192-268).
 *   mindustry/core/src/mindustry/input/InputHandler.java
 *     — GestureDetector registration `new GestureDetector(20, 0.5f, 0.3f,
 *       0.15f, this)` + processor order (add() L2240-2249: the Scene consumes
 *       UI touches FIRST, then the detector, then the raw InputHandler),
 *       selectedUnit/selectedControlBuild (L2045-2065), flushSelectPlans
 *       (L1798-1812), tapCommandUnit (L1127-1151).
 *   arc/arc-core/src/arc/input/GestureDetector.java (@208a754044)
 *     — tap square (half-size 20), tapCountInterval 0.5s, longPress 0.3s
 *       (custom values — NOT the 1.1s default), pinch/pan state machine
 *       (L88-228), VelocityTracker (only the deltaX/deltaY part is needed —
 *       MobileInput implements no fling).
 *   mindustry/core/src/mindustry/core/Control.java
 *     — L371-375: `if(mobile) input = new MobileInput(); else input = new
 *       DesktopInput();` — the mode branch lives in inputhandler.ts.
 *
 * ARCHITECTURE (web deviations, documented):
 * - The port's arc input layer (arc/input/input.ts WebInput) already unifies
 *   mouse + touch via DOM pointer events, but has a SINGLE processor — the
 *   Scene. Java instead multiplexes every event over [Scene, GestureDetector,
 *   InputHandler]. This controller therefore attaches its OWN DOM pointer
 *   listeners to the canvas (the "boot event wiring" of the task contract) and
 *   runs the ported GestureDetector on that stream; pointers that START over a
 *   scene element (scene.hasMouseAt) are dropped up-front, replicating the
 *   Java multiplexer order (Scene first). Like Java, every handler ALSO
 *   re-checks scene.hasMouse per event (MobileInput.java L531/L612/L685).
 * - Pointer indices: Java mobile touches are 0,1,2… (SDL). Browsers hand out
 *   pointerIds; this detector assigns its own sequential indices (first
 *   non-UI pointer = 0, second = 1 — GestureDetector ignores pointer > 1),
 *   mirroring the WebInput "mouse = primary/0" convention so a forced
 *   ?device=mobile session driven with a mouse behaves like Java's SDL
 *   mouse→touch-0 mapping.
 * - No arc Timer: the long-press task uses setTimeout(300ms) with explicit
 *   cancel — same semantics as arc.util.Timer.schedule/cancel.
 * - payloadTarget / Payloadc branches (longPress L627-643, updateMovement
 *   L1039-1064) are NOT ported: the payload subsystem is absent (W8-I3 A1).
 * - queueCommandMode (queued orders) and commandBuildings are omitted in this
 *   first slice; rebuildMode/rebuildArea is stubbed — see W14-M1.md.
 * - The mobile placement UI (Java buildPlacementUI/buildUI L192-353) lives in
 *   the INPUT module in Java, so a minimal version is built here; W14-M2 owns
 *   the polished hud.ts layout (bottom build bar placement/positioning).
 */
import { Core } from '@/game/core';
import { KeyCode } from '@/game/arc/input/input';
import { Mathf, Vec2, Scl, Rect } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Draw, Lines } from '@/game/arc/graphics/batch';
import { state } from '@/game/mindustry/core/state';
import { Events, LineConfirmEvent } from '@/game/mindustry/core/events';
import { Team } from '@/game/mindustry/core/teams';
import { Vars, appSettings } from '@/game/mindustry/core/vars';
import { world, World } from '@/game/mindustry/world/world';
import { Tile } from '@/game/mindustry/world/tile';
import { BuildPlan, PlaceMode } from '@/game/mindustry/input/inputhandler';
import type { InputHandler } from '@/game/mindustry/input/inputhandler';
import type { Block } from '@/game/mindustry/world/block';
import type { Building } from '@/game/mindustry/world/building';
import { Groups, Angles2 } from '@/game/mindustry/entities/groups';
import type { Unit } from '@/game/mindustry/entities/unit';
import { Fx, Pal } from '@/game/mindustry/entities/effects';
import { invalidateTarget, findDamagedTile } from '@/game/mindustry/ai/aicontroller';
import type { Teamc } from '@/game/mindustry/ai/aicontroller';
import { activelyBuilding } from '@/game/mindustry/ai/plans';
import { Predict } from '@/game/mindustry/entities/predict';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { Table } from '@/game/arc/scene/table';
import { ImageButton } from '@/game/arc/scene/widgets';
import { Styles } from '@/game/mindustry/ui/styles';
import { Icon } from '@/game/mindustry/ui/icons';
import { createSchematicFromWorld } from '@/game/mindustry/ui/dialogs-schematics';

const tilesize = Vars.tilesize;

// ===========================================================================
// GestureDetector — port of arc GestureDetector.java (@208a754044)
// ===========================================================================

/** arc GestureDetector.GestureListener (GestureDetector.java L297-361);
 *  every method returns "handled" (arc convention: true = stop propagation). */
export interface GestureListener {
  touchDown(x: number, y: number, pointer: number, button: KeyCode): boolean;
  tap(x: number, y: number, count: number, button: KeyCode): boolean;
  longPress(x: number, y: number): boolean;
  pan(x: number, y: number, deltaX: number, deltaY: number): boolean;
  panStop(x: number, y: number, pointer: number, button: KeyCode): boolean;
  zoom(initialDistance: number, distance: number): boolean;
  pinchStop(): void;
}

/**
 * GestureDetector (GestureDetector.java L13-262). Parameter values are the
 * Mindustry-custom ones from InputHandler.add() L2249:
 *   halfTapSquareSize = 20, tapCountInterval = 0.5s, longPress = 0.3s,
 *   maxFlingDelay = 0.15s (fling unused — MobileInput implements no fling).
 */
export class GestureDetector {
  private readonly listener: GestureListener;

  // gesture state (Java fields L19-41)
  private longPressFired = false;
  private readonly pointer1 = new Vec2();
  private readonly pointer2 = new Vec2();
  private readonly initialPointer1 = new Vec2();
  private readonly initialPointer2 = new Vec2();
  private readonly tapRectangleSize = 20;
  private readonly tapCountIntervalMs = 500;
  private readonly longPressMs = 300;
  private inTapRectangle = false;
  private tapCount = 0;
  private lastTapTime = 0;
  private lastTapX = 0;
  private lastTapY = 0;
  private lastTapPointer = -1;
  private lastTapButton: KeyCode | null = null;
  private pinching = false;
  private panning = false;
  private tapCenterX = 0;
  private tapCenterY = 0;

  // long-press task (arc Timer.schedule/cancel → setTimeout, documented above)
  private longPressTimer: ReturnType<typeof setTimeout> | null = null;

  // minimal VelocityTracker (Java L363-422 — only deltaX/deltaY are consumed;
  // the mean-window velocity is fling-only, not ported)
  private trackerLastX = 0;
  private trackerLastY = 0;
  private trackerDeltaX = 0;
  private trackerDeltaY = 0;

  // DOM pointer bookkeeping (the web "event queue" — see header)
  /** DOM pointerId → this detector's pointer index (lowest free, SDL-style). */
  private readonly pointerIds = new Map<number, number>();
  /** detector index → last position (touched pointers only). */
  private readonly touched = new Map<number, Vec2>();
  /** pointers that started over a scene element — never fed to the detector
   *  (Java multiplexer order: the Scene consumes them first, L2249 comment). */
  private readonly uiPointers = new Set<number>();

  private canvas: HTMLCanvasElement | null = null;
  private attached = false;

  constructor(listener: GestureListener) {
    this.listener = listener;
  }

  /** Whether the DOM listeners are installed. */
  isAttached(): boolean {
    return this.attached;
  }

  /** Whether the given detector pointer index is currently down (arc
   *  Core.input.isTouched(pointer) equivalent for this gesture stream). */
  isTouched(pointer: number): boolean {
    return this.touched.has(pointer);
  }

  /** Installs the DOM listeners (boot event wiring — see header). */
  attach(canvas: HTMLCanvasElement): void {
    if (this.attached) this.detach();
    this.attached = true;
    this.canvas = canvas;
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerCancel);
    window.addEventListener('blur', this.onBlur);
  }

  detach(): void {
    if (!this.attached) return;
    this.attached = false;
    const canvas = this.canvas;
    if (canvas !== null) {
      canvas.removeEventListener('pointerdown', this.onPointerDown);
      canvas.removeEventListener('pointermove', this.onPointerMove);
      canvas.removeEventListener('pointerup', this.onPointerUp);
      canvas.removeEventListener('pointercancel', this.onPointerCancel);
    }
    window.removeEventListener('blur', this.onBlur);
    this.reset();
  }

  /** GestureDetector.cancel (L231-234): no further gestures this touch. */
  cancel(): void {
    this.cancelLongPress();
    this.longPressFired = true;
  }

  /** GestureDetector.reset (L253-258). */
  reset(): void {
    this.cancelLongPress();
    this.longPressFired = false;
    this.pinching = false;
    this.panning = false;
    this.inTapRectangle = false;
    this.tapCount = 0;
    this.pointerIds.clear();
    this.touched.clear();
    this.uiPointers.clear();
  }

  // -- DOM plumbing -----------------------------------------------------------

  private localCoords(e: { clientX: number; clientY: number }): [number, number] {
    const canvas = this.canvas;
    if (canvas === null) return [0, 0];
    const rect = canvas.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    const [x, y] = this.localCoords(e);
    const scene = Core.scene;
    // Java multiplexer: the Scene is the FIRST processor — a touch that starts
    // on a UI element is consumed there and never reaches the GestureDetector
    // (InputHandler.add() L2249 order). Same gate via hasMouseAt.
    if (scene !== null && scene.hasMouseAt(x, y)) {
      this.uiPointers.add(e.pointerId);
      return;
    }
    if (this.uiPointers.has(e.pointerId)) return;

    const index = this.acquireIndex(e.pointerId);
    this.touched.set(index, new Vec2(x, y));
    this.touchDown(x, y, index, KeyCode.mouseLeft);
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (this.uiPointers.has(e.pointerId)) return;
    const index = this.pointerIds.get(e.pointerId);
    if (index === undefined) return;
    const [x, y] = this.localCoords(e);
    this.touched.get(index)?.set(x, y);
    this.touchDragged(x, y, index);
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (this.uiPointers.delete(e.pointerId)) return;
    const index = this.pointerIds.get(e.pointerId);
    if (index === undefined) return;
    const [x, y] = this.localCoords(e);
    this.touched.delete(index);
    this.pointerIds.delete(e.pointerId);
    this.touchUp(x, y, index, KeyCode.mouseLeft);
  };

  private readonly onPointerCancel = (e: PointerEvent): void => {
    // a cancelled pointer releases like touchUp (arc: touchUp on cancel)
    this.onPointerUp(e);
  };

  private readonly onBlur = (): void => {
    this.reset();
  };

  /** DOM pointerId → the LOWEST free detector index (SDL reuses freed touch
   *  indices; a finger swap after a lift must re-enter at 0/1 or the
   *  two-pointer gesture machine would never see it again — pointer > 1 is
   *  ignored, GestureDetector.java L93/L133/L174). */
  private acquireIndex(pointerId: number): number {
    let index = this.pointerIds.get(pointerId);
    if (index === undefined) {
      index = 0;
      const used = new Set(this.pointerIds.values());
      while (used.has(index)) index++;
      this.pointerIds.set(pointerId, index);
    }
    return index;
  }

  // -- gesture state machine (GestureDetector.java L88-228, verbatim) ---------

  /** touchDown (L92-125). */
  private touchDown(x: number, y: number, pointer: number, button: KeyCode): boolean {
    if (pointer > 1) return false;

    if (pointer === 0) {
      this.pointer1.set(x, y);
      this.trackerStart(x, y);
      if (this.isTouched(1)) {
        // Start pinch. (L99-105)
        this.inTapRectangle = false;
        this.pinching = true;
        this.initialPointer1.setv(this.pointer1);
        this.initialPointer2.setv(this.pointer2);
        this.cancelLongPress();
      } else {
        // Normal touch down. (L106-114)
        this.inTapRectangle = true;
        this.pinching = false;
        this.longPressFired = false;
        this.tapCenterX = x;
        this.tapCenterY = y;
        this.scheduleLongPress();
      }
    } else {
      // Start pinch. (L115-123)
      this.pointer2.set(x, y);
      this.inTapRectangle = false;
      this.pinching = true;
      this.initialPointer1.setv(this.pointer1);
      this.initialPointer2.setv(this.pointer2);
      this.cancelLongPress();
    }
    return this.listener.touchDown(x, y, pointer, button);
  }

  /** touchDragged (L132-166). */
  private touchDragged(x: number, y: number, pointer: number): boolean {
    if (pointer > 1) return false;
    if (this.longPressFired) return false;

    if (pointer === 0) this.pointer1.set(x, y);
    else this.pointer2.set(x, y);

    // handle pinch zoom (L141-148)
    if (this.pinching) {
      // pinch() is not implemented by MobileInput (GestureListener default
      // false); only zoom() matters.
      return this.listener.zoom(this.initialPointer1.dst(this.initialPointer2), this.pointer1.dst(this.pointer2));
    }

    // update tracker (L151)
    this.trackerUpdate(x, y);

    // check if we are still tapping. (L153-157)
    if (this.inTapRectangle && !this.isWithinTapRectangle(x, y, this.tapCenterX, this.tapCenterY)) {
      this.cancelLongPress();
      this.inTapRectangle = false;
    }

    // if we have left the tap square, we are panning (L159-163)
    if (!this.inTapRectangle) {
      this.panning = true;
      return this.listener.pan(x, y, this.trackerDeltaX, this.trackerDeltaY);
    }

    return false;
  }

  /** touchUp (L173-228). */
  private touchUp(x: number, y: number, pointer: number, button: KeyCode): boolean {
    if (pointer > 1) return false;

    // check if we are still tapping. (L176-178)
    if (this.inTapRectangle && !this.isWithinTapRectangle(x, y, this.tapCenterX, this.tapCenterY)) {
      this.inTapRectangle = false;
    }

    const wasPanning = this.panning;
    this.panning = false;

    this.cancelLongPress();
    if (this.longPressFired) return false;

    if (this.inTapRectangle) {
      // handle taps (L186-198)
      if (
        this.lastTapButton !== button || this.lastTapPointer !== pointer ||
        Date.now() - this.lastTapTime > this.tapCountIntervalMs ||
        !this.isWithinTapRectangle(x, y, this.lastTapX, this.lastTapY)
      ) {
        this.tapCount = 0;
      }
      this.tapCount++;
      this.lastTapTime = Date.now();
      this.lastTapX = x;
      this.lastTapY = y;
      this.lastTapButton = button;
      this.lastTapPointer = pointer;
      return this.listener.tap(x, y, this.tapCount, button);
    }

    if (this.pinching) {
      // handle pinch end (L200-213) — back to panning with the other finger
      this.pinching = false;
      this.listener.pinchStop();
      this.panning = true;
      if (pointer === 0) this.trackerStart(this.pointer2.x, this.pointer2.y);
      else this.trackerStart(this.pointer1.x, this.pointer1.y);
      return false;
    }

    // handle no longer panning (L216-218)
    let handled = false;
    if (wasPanning && !this.panning) handled = this.listener.panStop(x, y, pointer, button);

    // fling (L220-226) — not ported (MobileInput implements none)
    return handled;
  }

  // -- helpers ------------------------------------------------------------------

  /** isWithinTapRectangle (L260-262). */
  private isWithinTapRectangle(x: number, y: number, centerX: number, centerY: number): boolean {
    return Math.abs(x - centerX) < this.tapRectangleSize && Math.abs(y - centerY) < this.tapRectangleSize;
  }

  /** arc Timer.schedule(longPressTask, longPressSeconds) (L21-26, L113). */
  private scheduleLongPress(): void {
    this.cancelLongPress();
    this.longPressTimer = setTimeout(() => {
      this.longPressTimer = null;
      if (!this.longPressFired) {
        this.longPressFired = this.listener.longPress(this.pointer1.x, this.pointer1.y);
      }
    }, this.longPressMs);
  }

  private cancelLongPress(): void {
    if (this.longPressTimer !== null) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
  }

  private trackerStart(x: number, y: number): void {
    this.trackerLastX = x;
    this.trackerLastY = y;
    this.trackerDeltaX = 0;
    this.trackerDeltaY = 0;
  }

  private trackerUpdate(x: number, y: number): void {
    this.trackerDeltaX = x - this.trackerLastX;
    this.trackerDeltaY = y - this.trackerLastY;
    this.trackerLastX = x;
    this.trackerLastY = y;
  }
}

// ===========================================================================
// MobileInput — port of MobileInput.java
// ===========================================================================

/** arc Mathf.slerp (Mathf.java L455-458) — not in the port's Mathf yet. */
function slerpDeg(from: number, to: number, progress: number): number {
  return from + (to - from) * progress;
}

/** arc Interp.swingIn — gdx swingIn: a -> a*a*a. */
function swingIn(a: number): number {
  return a * a * a;
}

/** arc Vec2.limit (Vec2.java) — clamp length. */
function limitVec(v: Vec2, max: number): Vec2 {
  const len = v.len();
  if (len > max && len > 0) v.scl(max / len);
  return v;
}

/** arc Vec2.setAngle (Vec2.java) — set the angle, keep the length. */
function setVecAngle(v: Vec2, degrees: number): Vec2 {
  const len = v.len();
  v.set(Mathf.cosDeg(degrees) * len, Mathf.sinDeg(degrees) * len);
  return v;
}

/** CSS-pixel canvas width (the space WebInput/mouse coords live in). */
function cssCanvasSize(): { width: number; height: number } {
  const graphics = Core.graphics;
  const app = Core.app as unknown as { canvas?: HTMLCanvasElement | null } | null;
  const canvas = app?.canvas ?? null;
  const width = canvas !== null && canvas.clientWidth > 0 ? canvas.clientWidth : (graphics?.width ?? 1);
  const height = canvas !== null && canvas.clientHeight > 0 ? canvas.clientHeight : (graphics?.height ?? 1);
  return { width, height };
}

/**
 * Java Drawf.target (Drawf.java L275-289): the rotating targeting square the
 * mobile scheme draws over the current autofire target (MobileInput.java
 * L451-460). Not in the port's drawf.ts — ported here (graphics module is
 * outside this task's ownership).
 */
function drawTarget(x: number, y: number, rad: number, color = Pal.remove): void {
  Lines.stroke(3);
  Draw.color(Pal.gray);
  Lines.poly(x, y, 4, rad, Time.time * 1.5);
  Lines.spikes(x, y, (3 / 7) * rad, (6 / 7) * rad, 4, Time.time * 1.5);
  Lines.stroke(1);
  Draw.color(color);
  Lines.poly(x, y, 4, rad, Time.time * 1.5);
  Lines.spikes(x, y, (3 / 7) * rad, (6 / 7) * rad, 4, Time.time * 1.5);
  Draw.reset();
}

/** The mobile input controller. Created by InputHandlerImpl.begin() when
 *  Vars.mobile (Java Control.java L371-375); owns update() + the gesture
 *  handlers from then on (the desktop poll chain is skipped). */
export class MobileInput implements GestureListener {
  /** Maximum speed the player can pan (MobileInput.java L34). */
  private static readonly maxPanSpeed = 1.3;
  /** Distance to edge of screen to start panning (L36) — Scl.scl(60f). */
  readonly edgePan = Scl.sclx(60);

  private readonly impl: InputHandler;

  // gesture data (L39-51)
  private readonly vector = new Vec2();
  private readonly movement = new Vec2();
  private readonly targetPos = new Vec2();
  /** L40 — last pinch zoom scale (-1 = none armed). */
  lastZoom = -1;
  /** L43 — position where the player started dragging a line. */
  lineStartX = 0;
  lineStartY = 0;
  /** L46 — animation scale for the line. */
  lineScale = 0;
  /** L48 — crosshair animation. */
  crosshairScale = 0;
  /** L49. */
  private lastTarget: Teamc | null = null;
  /** L51 — used for shifting build plans (pan while selecting). */
  private shiftDeltaX = 0;
  private shiftDeltaY = 0;

  /** L54 — place plans to be removed (fading ghosts). */
  readonly removals: BuildPlan[] = [];
  /** L56 — whether the player is currently shifting all placed tiles. */
  selecting = false;
  /** L58 — mode flags (Java's "various modes that aren't enums"). */
  lineMode = false;
  schematicMode = false;
  rebuildMode = false;
  queueCommandMode = false;
  /** L62 — whether no recipe was available when switching to break mode. */
  private lastBlock: Block | null = null;
  /** L64 — last placed plan (arrow/bracket overlay). */
  private lastPlaced: BuildPlan | null = null;
  /** L66 — down tracking for panning. */
  down = false;
  /** L68 — whether manual shooting (point with finger) is enabled. */
  manualShooting = false;
  /** L71 — current thing being shot at. */
  target: Teamc | null = null;
  /** L75 — unit last tapped (double-tap control — possession slice pending). */
  private unitTapped: Unit | null = null;
  /** L77 — control building last tapped. */
  private buildingTapped: Building | null = null;

  /** removals fade alpha (Java BuildPlan.animScale — port plans have none). */
  private readonly removalAlpha = new Map<BuildPlan, number>();

  /** The gesture engine (arc GestureDetector; params from InputHandler.add). */
  private readonly detector = new GestureDetector(this);

  // minimal placement UI (Java buildPlacementUI L192-268 + buildUI L279-353)
  private uiRoot: Table | null = null;
  private placementTable: Table | null = null;
  private uiBuilt = false;
  private breakBtn: ImageButton | null = null;
  private rotateBtn: ImageButton | null = null;
  private confirmBtn: ImageButton | null = null;
  private cancelBtn: ImageButton | null = null;
  private commandBtn: ImageButton | null = null;
  private pauseBtn: ImageButton | null = null;

  private overlaysRegistered = false;

  constructor(impl: InputHandler) {
    this.impl = impl;
  }

  // -- lifecycle ---------------------------------------------------------------

  /** Java InputHandler.add() (L2240-2266): register the gesture detector +
   *  build the placement UI. Called from impl.begin() on every world load. */
  begin(): void {
    const app = Core.app as unknown as { canvas?: HTMLCanvasElement | null } | null;
    const canvas = app?.canvas ?? null;
    if (canvas !== null && !this.detector.isAttached()) {
      this.detector.attach(canvas);
    }
    this.detector.reset();
    this.reset();
    this.buildUI();
    this.registerOverlays();
  }

  /** Java MobileInput.reset (L756-759) + updateState (L743-753). */
  reset(): void {
    this.manualShooting = false;
    this.down = false;
    this.lineMode = false;
    this.schematicMode = false;
    this.rebuildMode = false;
    this.selecting = false;
    this.target = null;
    this.unitTapped = null;
    this.buildingTapped = null;
    this.lastPlaced = null;
    this.lastBlock = null;
    this.lastZoom = -1;
    this.removals.length = 0;
    this.removalAlpha.clear();
  }

  private registerOverlays(): void {
    if (this.overlaysRegistered) return;
    this.overlaysRegistered = true;
    // renderer.drawOverlays is a public callback array (impl.registerOverlays
    // uses the same hook).
    renderer.drawOverlays.push(() => this.drawMobileOverlays());
  }

  // -- per-frame update (MobileInput.update L772-912) ---------------------------

  update(): void {
    const impl = this.impl;
    const input = Core.input;
    if (input === null) return;
    const scene = Core.scene;

    // Java MobileInput.updateState L743-753 — the menu clears the mobile
    // state (impl.updateState's desktop clears already ran — super chain).
    if (state.isMenu) {
      impl.selectPlans.length = 0;
      this.removals.length = 0;
      this.removalAlpha.clear();
      impl.mode = PlaceMode.none;
      this.manualShooting = false;
      return;
    }
    if (!state.isGame) return;

    const locked = impl.locked();

    if (!impl.commandMode) {
      this.queueCommandMode = false; // L777-779
    } else {
      impl.mode = PlaceMode.none; // L780-782
      this.schematicMode = false;
    }

    // cannot rebuild and place at the same time (L784-787)
    if (impl.block !== null) this.rebuildMode = false;

    const unit = impl.playerUnit();
    const dead = unit === null || unit.dead;
    if (dead) {
      // L789-793
      impl.mode = PlaceMode.none;
      this.manualShooting = false;
    }

    if (locked || impl.block !== null || (scene !== null && scene.hasField()) || this.hasSchematic()) {
      impl.commandMode = false; // L795-797
    }

    // validate commanding units (L800; Java also drops !allowCommand() — the
    // port's Unit has no allowCommand, every selected unit is commandable)
    for (let i = impl.selectedUnits.length - 1; i >= 0; i--) {
      const u = impl.selectedUnits[i];
      if (!u.isValid() || u.team !== Vars.player.team) {
        impl.selectedUnits.splice(i, 1);
      }
    }

    if (!impl.commandMode) {
      impl.commandRect = false; // L802-805 (commandBuildings n/a)
    }

    // L808-810 zoom axis + L812-820 camera move axis: keyboard/gamepad only
    // (the "keyboard" setting) — not ported; pinch zoom is handled by zoom().

    if (unit !== null && !unit.dead && !state.isPaused && !locked) {
      this.updateMovement(unit); // L832-834
    }

    // reset state when not placing (L836-839)
    if (impl.mode === PlaceMode.none) this.lineMode = false;
    if (this.lineMode && impl.mode === PlaceMode.placing && impl.block === null) this.lineMode = false;

    // if there is no mode and there's a recipe, switch to placing (L845-848)
    if (impl.block !== null && impl.mode === PlaceMode.none) impl.mode = PlaceMode.placing;
    if (impl.block === null && impl.mode === PlaceMode.placing) impl.mode = PlaceMode.none;

    // stop schematic when in block mode (L854-857)
    if (impl.block !== null) this.schematicMode = false;

    // stop select when not in schematic mode (L859-862)
    if (!this.schematicMode && (impl.mode === PlaceMode.schematicSelect || impl.mode === PlaceMode.rebuildSelect)) {
      impl.mode = PlaceMode.none;
    }

    if (!this.rebuildMode && impl.mode === PlaceMode.rebuildSelect) {
      impl.mode = PlaceMode.none; // L864-866
    }

    if (impl.mode === PlaceMode.schematicSelect || impl.mode === PlaceMode.rebuildSelect) {
      // L868-871 (rawTile — no block-offset snap while selecting)
      impl.lastLineX = World.toTile(impl.mouseWorld().x);
      impl.lastLineY = World.toTile(impl.mouseWorld().y);
      this.autoPan();
    }

    // automatically switch to placing after a new recipe is selected (L875-878)
    if (this.lastBlock !== impl.block && impl.mode === PlaceMode.breaking && impl.block !== null) {
      impl.mode = PlaceMode.placing;
      this.lastBlock = impl.block;
    }

    if (this.lineMode) {
      this.lineScale = Mathf.lerpDelta(this.lineScale, 1, 0.1); // L881

      // pan when near screen edges automatically (L883-886) — Java checks
      // Core.input.isTouched(0); this detector's pointer 0 is the gesture
      // finger (see header note on pointer indices).
      if (this.detector.isTouched(0)) this.autoPan();

      const lx = impl.cursorTileX();
      const ly = impl.cursorTileY();

      if ((impl.lastLineX !== lx || impl.lastLineY !== ly) && impl.isPlacing()) {
        impl.lastLineX = lx;
        impl.lastLineY = ly;
        impl.updateLinePlans(); // L893 — updateLine(lineStart, cursor)
      }
    } else {
      impl.linePlans.length = 0; // L896
      this.lineScale = 0;
    }

    // remove place plans that have disappeared (L900-907) — Java lerps
    // plan.animScale to 0 and drops at ≤0.0001; the port has no animScale so
    // a parallel alpha map drives the fade (drawMobileOverlays).
    for (let i = this.removals.length - 1; i >= 0; i--) {
      const plan = this.removals[i];
      const alpha = this.removalAlpha.get(plan) ?? 1;
      const next = Mathf.lerpDelta(alpha, 0, 0.2);
      this.removalAlpha.set(plan, next);
      if (next <= 0.0001) {
        this.removals.splice(i, 1);
        this.removalAlpha.delete(plan);
      }
    }

    // L909-911 — shooting stops while building/mining
    if (impl.playerShooting && unit !== null && !unit.dead && (activelyBuilding(unit) || unit.mining())) {
      impl.playerShooting = false;
    }

    // shared per-frame tails the desktop impl.update() runs (PlayerComp
    // respawn, BuilderComp plan execution)
    impl.updatePlayer();
    impl.updateBuildPlans();

    this.updateUI();
  }

  // -- utility methods (MobileInput.java L87-186) --------------------------------

  /** checkTargets (L90-106): check and assign autofire targets for a tap. */
  private checkTargets(x: number, y: number): void {
    const impl = this.impl;
    const unit = impl.playerUnit();
    if (unit === null || unit.dead) return;

    const enemy = Groups.unit.closestEnemy(unit.team, x, y, 20, (u) => !u.dead);

    if (enemy !== null && unit.type.canAttack) {
      unit.mineTile = null;
      this.target = enemy;
    } else {
      const build = world.buildWorld(x, y);
      if (
        build !== null && unit.type.canAttack &&
        build.team !== unit.team && (build.team !== Team.derelict || state.rules.coreCapture)
      ) {
        unit.mineTile = null;
        this.target = build;
      } else if (build !== null && unit.type.canHeal && build.team === unit.team && build.damaged()) {
        unit.mineTile = null;
        this.target = build;
      }
    }
  }

  /** hasPlan (L108-111). */
  private hasPlan(tile: Tile): boolean {
    return this.getPlan(tile) !== null;
  }

  /** getPlan (L150-171): the SELECT-PLAN overlapping this tile (the mobile
   *  placement queue — NOT the player's build queue, unlike impl.getPlan). */
  private getPlan(tile: Tile): BuildPlan | null {
    // r2: the tile's 1x1 rect centered on worldx/worldy
    const cx = tile.worldx();
    const cy = tile.worldy();
    for (const plan of this.impl.selectPlans) {
      const other = plan.tile();
      if (other === null) continue;
      let bx = 0;
      let by = 0;
      let bw = 0;
      if (!plan.breaking) {
        const b = plan.block!;
        bw = b.size * tilesize;
        bx = other.worldx() + b.offset - bw / 2;
        by = other.worldy() + b.offset - bw / 2;
      } else {
        const b = other.block;
        bw = b.size * tilesize;
        bx = other.worldx() + b.offset - bw / 2;
        by = other.worldy() + b.offset - bw / 2;
      }
      // arc Rect.overlaps (strict), tilesize rect vs plan rect
      if (cx + tilesize / 2 > bx && cx - tilesize / 2 < bx + bw && cy + tilesize / 2 > by && cy - tilesize / 2 < by + bw) {
        return plan;
      }
    }
    return null;
  }

  /** checkOverlapPlacement (L114-147): whether this block overlaps any
   *  selection plans or player plans. */
  private checkOverlapPlacement(x: number, y: number, block: Block): boolean {
    const impl = this.impl;
    const rect = new Rect();
    const otherRect = new Rect();
    const s = block.size * tilesize;
    rect.set(x * tilesize + block.offset - s / 2, y * tilesize + block.offset - s / 2, s, s);

    const test = (plan: BuildPlan): boolean => {
      const other = plan.tile();
      if (other === null || plan.breaking || plan.block === null) return false;
      const os = plan.block.size * tilesize;
      otherRect.set(
        other.worldx() + plan.block.offset - os / 2,
        other.worldy() + plan.block.offset - os / 2,
        os, os,
      );
      return rect.overlaps(otherRect);
    };

    for (const plan of impl.selectPlans) {
      if (test(plan)) return true;
    }

    const unit = impl.playerUnit();
    if (unit !== null && !unit.dead) {
      for (const plan of impl.plans) {
        if (test(plan)) return true;
      }
    }
    return false;
  }

  /** removePlan (L173-178): unselect + add to the fading removals. */
  private removePlan(plan: BuildPlan): void {
    const plans = this.impl.selectPlans;
    const idx = plans.indexOf(plan);
    if (idx >= 0) plans.splice(idx, 1);
    if (!plan.breaking) {
      this.removals.push(plan);
      if (!this.removalAlpha.has(plan)) this.removalAlpha.set(plan, 1);
    }
  }

  /** isLinePlacing (L180-182). */
  isLinePlacing(): boolean {
    const mouse = this.impl.mouseWorld();
    return this.impl.mode === PlaceMode.placing && this.lineMode &&
      Mathf.dst(this.lineStartX * tilesize, this.lineStartY * tilesize, mouse.x, mouse.y) >= 3 * tilesize;
  }

  /** isAreaBreaking (L184-186). */
  isAreaBreaking(): boolean {
    const mouse = this.impl.mouseWorld();
    return this.impl.mode === PlaceMode.breaking && this.lineMode &&
      Mathf.dst(this.lineStartX * tilesize, this.lineStartY * tilesize, mouse.x, mouse.y) >= 2 * tilesize;
  }

  /** showCancel (L270-272) — the cancel/pause row's visibility. */
  showCancel(): boolean {
    const impl = this.impl;
    const unit = impl.playerUnit();
    return unit !== null && !unit.dead &&
      (activelyBuilding(unit) || impl.block !== null || impl.mode === PlaceMode.breaking || impl.selectPlans.length > 0) &&
      !this.hasSchematic();
  }

  /** hasSchematic (L274-276). */
  hasSchematic(): boolean {
    return this.impl.lastSchematic !== null && this.impl.selectPlans.length > 0;
  }

  // -- input events, overrides (MobileInput.java L478-740) -----------------------

  /** touchDown (L518-555). */
  touchDown(x: number, y: number, pointer: number, _button: KeyCode): boolean {
    const impl = this.impl;
    const scene = Core.scene;
    if (state.isMenu || impl.locked()) return false;

    this.down = true;

    const unit = impl.playerUnit();
    if (unit === null || unit.dead) return false;

    // get tile on cursor (L526)
    const cursor = impl.cursorTile();
    if (cursor === null || (scene !== null && scene.hasMouseAt(x, y))) return false;

    // only begin selecting if the tapped block is a plan (L534)
    this.selecting = this.hasPlan(cursor) && !impl.commandMode;

    if (pointer === 0 && !this.selecting) {
      if (this.schematicMode && impl.block === null) {
        // engage schematic selection mode (L538-547)
        impl.mode = PlaceMode.schematicSelect;
        const tileX = impl.cursorTileX();
        const tileY = impl.cursorTileY();
        this.lineStartX = tileX;
        this.lineStartY = tileY;
        impl.lastLineX = tileX;
        impl.lastLineY = tileY;
      } else if (!impl.tryTapPlayer(impl.mouseWorld().x, impl.mouseWorld().y) && appSettings().getBool('keyboard', false)) {
        // shoot on touch down when in keyboard mode (L548-551)
        impl.playerShooting = !state.isEditor;
      }
    }

    return false;
  }

  /** touchUp (L558-603). */
  touchUp(_x: number, _y: number, _pointer: number, _button: KeyCode): boolean {
    const impl = this.impl;
    this.lastZoom = renderer.getScale();

    if (!this.anyTouchDown()) this.down = false;

    this.manualShooting = false; // L565
    this.selecting = false; // L566

    if (this.lineMode) {
      const tileX = impl.cursorTileX();
      const tileY = impl.cursorTileY();

      if (impl.mode === PlaceMode.placing && impl.isPlacing()) {
        // place down a line if in line mode (L573-575)
        this.flushSelectPlans(impl.linePlans);
        Events.fire(new LineConfirmEvent());
      } else if (impl.mode === PlaceMode.breaking) {
        impl.removeSelection(this.lineStartX, this.lineStartY, tileX, tileY);
      }

      this.lineMode = false;
      // port bookkeeping: the desktop draw gates read selectX/breakX
      impl.selectX = -1;
      impl.selectY = -1;
      impl.breakX = -1;
      impl.breakY = -1;
    } else if (impl.mode === PlaceMode.schematicSelect) {
      // L581-589: capture the dragged area as a schematic + enter placement
      impl.selectPlans.length = 0;
      const last = createSchematicFromWorld(this.lineStartX, this.lineStartY, impl.lastLineX, impl.lastLineY);
      impl.useSchematic(last);
      if (impl.selectPlans.length === 0) impl.lastSchematic = null;
      this.schematicMode = false;
      impl.mode = PlaceMode.none;
    } else if (impl.mode === PlaceMode.rebuildSelect) {
      // rebuildArea is not ported (W8-I3 A16 family) — just exit the mode
      impl.mode = PlaceMode.none;
    } else {
      const unit = impl.playerUnit();
      if (unit !== null && !unit.dead) {
        const tile = impl.cursorTile();
        const mouse = impl.mouseWorld();
        impl.tryDropItems(tile !== null ? tile.build : null, mouse.x, mouse.y); // L593-597
      }
    }

    // select some units (L600)
    impl.selectUnitsRect();

    return false;
  }

  private anyTouchDown(): boolean {
    const input = Core.input;
    return input !== null && input.isTouched();
  }

  /** longPress (L606-673). */
  longPress(x: number, y: number): boolean {
    const impl = this.impl;
    const scene = Core.scene;
    if (state.isMenu || impl.locked()) return false;
    const unit = impl.playerUnit();
    if (unit === null || unit.dead) return false;

    // get tile on cursor (L610)
    const cursor = impl.cursorTile();
    if (cursor === null || (scene !== null && scene.hasMouseAt(x, y)) || this.schematicMode) return false;

    if (impl.mode === PlaceMode.none) {
      const pos = impl.mouseWorld();

      if (impl.commandMode) {
        // long press begins rect selection (L620-624)
        impl.commandRect = true;
        impl.commandRectX = pos.x;
        impl.commandRectY = pos.y;
      } else {
        // L627-647: payload pickup branches are not ported (no payload
        // system); plain manual shooting (L644-647)
        this.manualShooting = true;
        this.target = null;
      }

      if (!state.isPaused) Fx.select.at(pos.x, pos.y); // L650
    } else {
      // long pressing enables line mode (L653-669)
      this.lineStartX = cursor.x;
      this.lineStartY = cursor.y;
      impl.lastLineX = cursor.x;
      impl.lastLineY = cursor.y;
      this.lineMode = true;

      if (impl.mode === PlaceMode.breaking) {
        impl.breakX = cursor.x; // port bookkeeping (desktop draw gate)
        impl.breakY = cursor.y;
        if (!state.isPaused) Fx.tapBlock.at(cursor.worldx(), cursor.worldy(), 1);
      } else if (impl.block !== null) {
        // Java updateLine(lineStart, cursor) — the port's updateLinePlans
        // reads selectX/selectY as the line origin
        impl.selectX = this.lineStartX;
        impl.selectY = this.lineStartY;
        impl.updateLinePlans();
        if (!state.isPaused) {
          Fx.tapBlock.at(cursor.worldx() + impl.block.offset, cursor.worldy() + impl.block.offset, impl.block.size);
        }
      }
    }

    return false;
  }

  /** tap (L676-740) — the core tap dispatch. */
  tap(x: number, y: number, count: number, _button: KeyCode): boolean {
    const impl = this.impl;
    const scene = Core.scene;
    if (state.isMenu || this.lineMode || impl.locked()) return false;

    const mouse = impl.mouseWorld(); // tap coords = primary pointer pos
    const cursor = impl.cursorTile();

    // ignore off-screen taps (L684-685)
    if (cursor === null || (scene !== null && scene.hasMouseAt(x, y))) return false;

    // Call.tileTap — multiplayer ping, not ported.

    const linked: Tile = cursor.build === null ? cursor : (cursor.build.tile ?? cursor); // L689

    const unit = impl.playerUnit();
    const dead = unit === null || unit.dead;
    if (!dead) this.checkTargets(mouse.x, mouse.y); // L691-693

    if (this.hasPlan(cursor) && !impl.commandMode) {
      // remove if plan present (L696-697)
      this.removePlan(this.getPlan(cursor)!);
    } else if (impl.mode === PlaceMode.placing && impl.isPlacing() && impl.block !== null &&
      impl.validPlace(cursor.x, cursor.y, impl.block, impl.rotation) &&
      !this.checkOverlapPlacement(cursor.x, cursor.y, impl.block)) {
      // add to selection queue if it's a valid place position (L698-700)
      impl.selectPlans.push(this.lastPlaced = new BuildPlan(cursor.x, cursor.y, impl.rotation, impl.block, impl.block.nextConfig()));
    } else if (impl.mode === PlaceMode.breaking && impl.validBreak(linked.x, linked.y) && !this.hasPlan(linked)) {
      // add to selection queue if it's a valid BREAK position (L701-703)
      impl.selectPlans.push(new BuildPlan(linked.x, linked.y));
    } else if (impl.commandMode && impl.selectedUnits.length > 0) {
      // handle selecting units with command mode (L704-706; commandBuildings
      // not ported) — Java passes queueCommandMode; the port's commandTap has
      // no queue variant.
      impl.commandTap(mouse.x, mouse.y);
    } else if (impl.commandMode) {
      this.tapCommandUnit(); // L707-708
    } else {
      // control units (L711-737)
      if (count === 2) {
        // double tap: control a unit/building — possession (Call.unitControl/
        // buildingControlSelect) is not ported in this slice; run the Java
        // fallback chain pieces that exist (L724).
        if (!impl.checkConfigTap() && !impl.tryBeginMine(cursor)) {
          impl.tileTapped(linked.build);
        }
        return false;
      }

      this.unitTapped = this.selectedUnit(); // L730
      this.buildingTapped = this.selectedControlBuild(); // L731

      // prevent mining if placing/breaking blocks (L733-736)
      if (
        !impl.tryRepairDerelict(cursor) && !impl.tryStopMine() && !impl.canTapPlayer(mouse.x, mouse.y) &&
        !impl.checkConfigTap() && !impl.tileTapped(linked.build) &&
        impl.mode === PlaceMode.none && !appSettings().getBool('doubletapmine', false)
      ) {
        impl.tryBeginMine(cursor);
      }
    }

    return false;
  }

  /** Java InputHandler.selectedUnit (L2045-2054): the closest player-team AI
   *  unit within 40 units of the cursor whose grown hitbox contains it. */
  private selectedUnit(): Unit | null {
    const impl = this.impl;
    const unit = impl.playerUnit();
    if (unit === null || unit.dead) return null;
    const mouse = impl.mouseWorld();
    const closest = Groups.unit.closest(unit.team, mouse.x, mouse.y, 40, (u) => u.isAI() && u.type.playerControllable);
    if (closest !== null &&
      Math.abs(mouse.x - closest.x) <= closest.hitSize / 2 + 6 &&
      Math.abs(mouse.y - closest.y) <= closest.hitSize / 2 + 6) {
      return closest;
    }
    return null;
  }

  /** Java InputHandler.selectedControlBuild (L2056-2065). */
  private selectedControlBuild(): Building | null {
    const impl = this.impl;
    const unit = impl.playerUnit();
    if (unit === null || unit.dead) return null;
    const mouse = impl.mouseWorld();
    const build = world.buildWorld(mouse.x, mouse.y);
    if (build !== null && build.team === unit.team && build.canControlSelect(unit)) {
      return build;
    }
    return null;
  }

  /** Java InputHandler.tapCommandUnit (L1127-1151) — tap-toggle single units
   *  into the command selection. */
  private tapCommandUnit(): void {
    const impl = this.impl;
    const unit = this.selectedUnit();
    if (unit != null) {
      const idx = impl.selectedUnits.indexOf(unit);
      if (idx < 0) impl.selectedUnits.push(unit);
      else impl.selectedUnits.splice(idx, 1);
    }
    // the selectedControlBuild branch toggles commandBuildings — not ported.
  }

  /** Java InputHandler.flushSelectPlans (L1798-1812): line plans → select
   *  plans (dedup via getPlanRect over player+select plans). */
  private flushSelectPlans(plans: BuildPlan[]): void {
    const impl = this.impl;
    for (const plan of plans) {
      if (plan.block !== null && impl.validPlace(plan.x, plan.y, plan.block, plan.rotation, null, true)) {
        const other = impl.getPlanRect(plan.x, plan.y, plan.block.size, null);
        const copy = new BuildPlan(plan.x, plan.y, plan.rotation, plan.block, plan.config);
        if (other === null) {
          impl.selectPlans.push(copy);
        } else if (!other.breaking && other.x === plan.x && other.y === plan.y && other.block !== null && other.block.size === plan.block.size) {
          const oi = impl.selectPlans.indexOf(other);
          if (oi >= 0) impl.selectPlans.splice(oi, 1);
          impl.selectPlans.push(copy);
        }
      }
    }
  }

  // -- camera gestures (L914-1003) ------------------------------------------------

  /** autoPan (L914-941): pan toward the screen edge the cursor is at. */
  private autoPan(): void {
    const input = Core.input;
    if (input === null) return;
    const { width, height } = cssCanvasSize();

    const screenX = input.mouseX;
    const screenY = input.mouseY;
    let panX = 0;
    let panY = 0;

    if (screenX <= this.edgePan) panX = -(this.edgePan - screenX);
    if (screenX >= width - this.edgePan) panX = screenX - width + this.edgePan;
    if (screenY <= this.edgePan) panY = -(this.edgePan - screenY);
    if (screenY >= height - this.edgePan) panY = screenY - height + this.edgePan;

    this.vector.set(panX, panY).scl(renderer.camera.width / Math.max(width, 1));
    limitVec(this.vector, MobileInput.maxPanSpeed);

    // pan view (L938-940): Java adds the screen-axis delta straight to the
    // world-axis camera — camMove(x, y) reproduces that verbatim.
    renderer.camMove(this.vector.x, this.vector.y);
  }

  /** pan (L944-986): one-finger camera drag / plan-shift drag. */
  pan(_x: number, _y: number, deltaX: number, deltaY: number): boolean {
    const impl = this.impl;
    const scene = Core.scene;
    const input = Core.input;
    if (scene === null || scene.hasDialog() || appSettings().getBool('keyboard', false) || impl.locked() || impl.commandRect) {
      return false;
    }

    const { width } = cssCanvasSize();
    const scale = renderer.camera.width / Math.max(width, 1); // L947
    deltaX *= scale;
    deltaY *= scale;

    // can't pan in line mode with one finger or while dropping items! (L951-953)
    if ((this.lineMode && !(input !== null && input.getTouchesCount() > 1)) || impl.isDroppingItem() || this.schematicMode) {
      return false;
    }

    // do not pan with manual shooting enabled (L956-957)
    if (!this.down || this.manualShooting) return false;

    if (this.selecting) {
      // pan all plans (L959-975)
      this.shiftDeltaX += deltaX;
      this.shiftDeltaY += deltaY;

      const shiftedX = Math.trunc(this.shiftDeltaX / tilesize);
      const shiftedY = Math.trunc(this.shiftDeltaY / tilesize);

      if (Math.abs(shiftedX) > 0 || Math.abs(shiftedY) > 0) {
        for (const plan of this.impl.selectPlans) {
          if (plan.breaking) continue; // don't shift removal plans
          plan.x += shiftedX;
          plan.y += shiftedY;
        }
        this.shiftDeltaX %= tilesize;
        this.shiftDeltaY %= tilesize;
      }
    } else {
      // pan camera (L977-980) — camMove flips y to world-up, so the
      // screen-space delta maps as (-dx, +dy), identical to Java's
      // `camera.position.x -= deltaX; camera.position.y -= deltaY`.
      renderer.camMove(-deltaX, deltaY);
    }

    renderer.clamp(); // L983
    return false;
  }

  /** panStop (L988-992). */
  panStop(_x: number, _y: number, _pointer: number, _button: KeyCode): boolean {
    this.shiftDeltaX = 0;
    this.shiftDeltaY = 0;
    return false;
  }

  /** zoom (L995-1003): two-finger pinch. */
  zoom(initialDistance: number, distance: number): boolean {
    if (appSettings().getBool('keyboard', false)) return false;
    if (this.lastZoom < 0) {
      this.lastZoom = renderer.getScale();
    }
    renderer.setScale((distance / initialDistance) * this.lastZoom);
    return true;
  }

  /** GestureDetector.GestureListener.pinchStop (default no-op) — required by
   *  the interface; MobileInput does not override it. */
  pinchStop(): void {
    // no-op (Java GestureListener default)
  }

  // -- movement (L1006-1118) --------------------------------------------------------

  /** updateMovement (L1008-1118): the mobile unit scheme — the unit walks
   *  toward the CAMERA CENTER; taps pick autofire targets; long-press aims
   *  manual shooting at the finger. */
  private updateMovement(unit: Unit): void {
    const impl = this.impl;
    const type = unit.type;

    const omni = type.omniMovement;
    const allowHealing = type.canHeal;
    const targetBuild = this.target as Building | null;
    const validHealTarget = allowHealing && targetBuild !== null && targetBuild.isValid() &&
      targetBuild.team === unit.team && targetBuild.damaged() &&
      unit.within(targetBuild.x, targetBuild.y, unit.range());
    const boosted = false; // Java: Mechc && isFlying() — no mech player units

    // reset target if invalid (L1018-1023)
    if ((invalidateTarget(this.target, unit.team, unit.x, unit.y, unit.range()) && !validHealTarget) || state.isEditor) {
      this.target = null;
    }

    this.targetPos.set(renderer.camera.position.x, renderer.camera.position.y); // L1025

    const attractDst = 15; // L1027
    const speed = unit.speed();
    const range = unit.hasWeapons() ? unit.range() : 0;
    const mouseAngle = Angles2.angle(unit.x, unit.y, unit.aimX, unit.aimY);
    const aimCursor = omni && impl.playerShooting && unit.hasWeapons() && !boosted && type.faceTarget; // L1031

    if (aimCursor) {
      unit.lookAt(mouseAngle);
    } else {
      unit.lookAt(impl.prefRotation(unit));
    }

    // L1039-1064 payload target branches — not ported (no payload system).

    this.movement.set(this.targetPos.x - unit.x, this.targetPos.y - unit.y); // L1066
    limitVec(this.movement, speed);
    setVecAngle(this.movement, slerpDeg(this.movement.angle(), unit.vel.angle(), 0.05)); // L1067

    if (unit.within(this.targetPos.x, this.targetPos.y, attractDst)) {
      // L1069-1072
      this.movement.zero();
      unit.vel.x = Mathf.approachDelta(unit.vel.x, 0, (speed * type.accel) / 2);
      unit.vel.y = Mathf.approachDelta(unit.vel.y, 0, (speed * type.accel) / 2);
    }

    // L1074-1077: boost when the target is far (the solid-overlap half of
    // Java's check needs EntityCollisions.overlapsTile — not ported; the
    // far-target clause covers the common case. Documented deviation.)
    Vars.player.boosting = !unit.within(this.targetPos.x, this.targetPos.y, 85);

    unit.movePref(this.movement); // L1079

    // update shooting if not building + not mining (L1082)
    if (!activelyBuilding(unit) && unit.mineTile === null && !state.isEditor) {
      const mouse = impl.mouseWorld();
      if (this.manualShooting) {
        // manual shooting at the finger (L1085-1088)
        impl.playerShooting = !boosted;
        unit.aim(mouse.x, mouse.y);
      } else if (this.target === null) {
        impl.playerShooting = false;
        // L1090-1100: autotarget
        if (appSettings().getBool('autotarget', true) && type.canAttack) {
          this.target = Groups.unit.closestTarget(
            unit.team, unit.x, unit.y, range,
            (u) => u.checkTarget(type.targetAir, type.targetGround),
          );
        }
        if (allowHealing && this.target === null) {
          const damaged = findDamagedTile(unit.team, unit.x, unit.y);
          if (damaged !== null && unit.within(damaged.x, damaged.y, range)) {
            this.target = damaged;
          }
        }
        // aim at cursor (L1105)
        unit.aim(mouse.x, mouse.y);
      } else {
        // L1107-1113: aim at the intercept position
        const weapon = type.weapons[0];
        let interceptX = this.target.x;
        let interceptY = this.target.y;
        if (weapon != null && weapon.predictTarget) {
          const targetVel = (this.target as Unit).vel;
          const predicted = Predict.intercept(unit.x, unit.y, this.target.x, this.target.y,
            targetVel?.x ?? 0, targetVel?.y ?? 0, weapon.bullet.speed);
          interceptX = predicted.x;
          interceptY = predicted.y;
        }
        impl.playerShooting = !boosted;
        unit.aim(interceptX, interceptY);
      }
    }

    unit.controlWeapons(true, impl.playerShooting && !boosted); // L1117
  }

  // -- mobile drawing (drawBottom/drawOverSelect subset) -----------------------------

  /**
   * The mobile-only overlay pass: fading removals (drawBottom L357-373 minus
   * the line preview — the shared drawOverlays already renders linePlans via
   * the selectX/breakX bookkeeping) + the targeting crosshair (drawOverSelect
   * L450-460). The shared inputhandler drawOverlays draws the selectPlans
   * ghosts and the break rect already (see W14-M1.md coordination notes).
   */
  private drawMobileOverlays(): void {
    if (!state.isGame || Draw.batch === null) return;

    // draw plans about to be removed (L361-373)
    for (const plan of this.removals) {
      const tile = plan.tile();
      if (tile === null) continue;
      const alpha = this.removalAlpha.get(plan) ?? 1;
      Draw.alpha(alpha);
      if (plan.breaking) {
        this.impl.drawSelected(plan.x, plan.y, tile.block, Pal.remove);
      } else if (plan.block !== null) {
        this.impl.drawPlan(plan.x, plan.y, plan.block, plan.rotation, true);
      }
      Draw.reset();
    }

    // draw targeting crosshair (L450-460)
    if (this.target != null && !state.isEditor && !this.manualShooting) {
      if (this.target !== this.lastTarget) {
        this.crosshairScale = 0;
        this.lastTarget = this.target;
      }
      this.crosshairScale = Mathf.lerpDelta(this.crosshairScale, 1, 0.2);
      drawTarget(this.target.x, this.target.y, 7 * swingIn(this.crosshairScale), Pal.remove);
    }

    Draw.reset();
  }

  // -- mobile placement UI (buildPlacementUI L192-268 + buildUI L279-353) -----------
  // MINIMAL first slice (see header): break / rotate / confirm (bottom-left,
  // above the M2 build bar) + command / cancel / pause-building. W14-M2 owns
  // the polished hud.ts layout and bottom positioning.

  private buildUI(): void {
    // W14-M2b wiring patch: the polished mobile UI (ui/mobileui.ts) builds its
    // own 1:1 button set from HudFragment/MobileInput — skip this minimal slice
    // so the two never duplicate (flag set at mobileui.ts module init).
    if ((globalThis as { __W14M2_POLISHED_MOBILE_UI__?: boolean }).__W14M2_POLISHED_MOBILE_UI__) return;
    const scene = Core.scene;
    if (scene === null) return;
    if (this.uiBuilt) return;
    this.uiBuilt = true;

    // buildPlacementUI row (Java L192-268): break / rotate / confirm
    const placement = new Table();
    placement.setFillParent(true);
    placement.bottom().left().padBottom(58);
    placement.defaults().size(48);
    placement.left();

    const breakBtn = new ImageButton(Icon.hammer ?? null, Styles.clearNoneTogglei);
    breakBtn.clicked(() => this.toggleBreakMode());
    placement.add(breakBtn);

    const rotateBtn = new ImageButton(Icon.right ?? null, Styles.clearNoneTogglei);
    rotateBtn.clicked(() => this.rotatePressed());
    placement.add(rotateBtn);

    const confirmBtn = new ImageButton(Icon.ok ?? null, Styles.clearNoneTogglei);
    confirmBtn.clicked(() => this.confirmPressed());
    placement.add(confirmBtn);
    scene.add(placement);

    // buildUI (Java L279-353): cancel + pause-building row (bottom-left) and
    // the command toggle above it.
    const root = new Table();
    root.setFillParent(true);
    root.bottom().left().padBottom(6);
    root.defaults().size(48);

    const commandBtn = new ImageButton(Icon.units ?? null, Styles.clearNoneTogglei);
    commandBtn.clicked(() => this.toggleCommandMode());
    root.add(commandBtn).padBottom(4).row();

    const cancelBtn = new ImageButton(Icon.cancel ?? null, Styles.clearNoneTogglei);
    cancelBtn.clicked(() => this.cancelPressed());
    root.add(cancelBtn);

    const pauseBtn = new ImageButton(Icon.pause ?? null, Styles.clearNoneTogglei);
    pauseBtn.clicked(() => {
      this.impl.isBuilding = !this.impl.isBuilding;
    });
    root.add(pauseBtn);
    scene.add(root);

    this.uiRoot = root;
    this.placementTable = placement;
    this.breakBtn = breakBtn;
    this.rotateBtn = rotateBtn;
    this.confirmBtn = confirmBtn;
    this.cancelBtn = cancelBtn;
    this.commandBtn = commandBtn;
    this.pauseBtn = pauseBtn;
  }

  /** Button checked-states + visibility (Java .update(...) lambdas). */
  private updateUI(): void {
    const impl = this.impl;
    // Java confirm button (L262): visible while any selection/schematic mode
    const showPlacement = impl.selectPlans.length > 0 || this.schematicMode || this.rebuildMode;
    if (this.placementTable !== null) this.placementTable.setVisible(() => showPlacement);
    if (this.breakBtn !== null) this.breakBtn.setCheckedInternal(impl.mode === PlaceMode.breaking, false);
    if (this.confirmBtn !== null) this.confirmBtn.setCheckedInternal(this.rebuildMode, false);
    if (this.rotateBtn !== null) {
      const arrow = impl.block !== null && impl.block.rotate;
      this.rotateBtn.setCheckedInternal(!arrow && this.schematicMode, false);
    }
    if (this.cancelBtn !== null) this.cancelBtn.setVisible(() => this.showCancel());
    if (this.commandBtn !== null) this.commandBtn.setCheckedInternal(impl.commandMode, false);
    if (this.pauseBtn !== null) {
      this.pauseBtn.setCheckedInternal(!impl.isBuilding, false);
    }
    if (this.uiRoot !== null) {
      // Java buildUI group gate (L301): hidden while the schematic save
      // prompt/console is up — neither exists in the port; keep the command/
      // cancel row visible in-game only.
      this.uiRoot.setVisible(() => state.isGame);
    }
  }

  // -- placement UI actions (buildPlacementUI button bodies, L195-267) --------------

  /** The hammer button (L195-198): toggle break mode. */
  toggleBreakMode(): void {
    const impl = this.impl;
    impl.mode = impl.mode === PlaceMode.breaking
      ? (impl.block === null ? PlaceMode.none : PlaceMode.placing)
      : PlaceMode.breaking;
    this.lastBlock = impl.block;
  }

  /** The rotate button (L206-217): rotate rotatable blocks, else toggle
   *  schematic mode (the copy-icon branch; active ghosts rotate in place). */
  rotatePressed(): void {
    const impl = this.impl;
    if (impl.block !== null && impl.block.rotate) {
      impl.rotation = Mathf.mod(impl.rotation + 1, 4);
      if (this.lineMode) impl.updateLinePlans();
    } else if (impl.selectPlans.length > 0) {
      impl.rotatePlans(impl.selectPlans, 1);
    } else {
      this.schematicMode = !this.schematicMode;
      if (this.schematicMode) {
        impl.block = null;
        impl.mode = PlaceMode.none;
      } else {
        this.rebuildMode = false;
      }
    }
  }

  /** The confirm button (L227-267): actually place/break all selected blocks. */
  confirmPressed(): void {
    const impl = this.impl;
    if (this.schematicMode) {
      this.rebuildMode = !this.rebuildMode;
      return;
    }
    const unit = impl.playerUnit();
    if (unit === null || unit.dead) return;

    for (const plan of impl.selectPlans) {
      const tile = plan.tile();
      if (tile === null) continue;

      if (!plan.breaking && plan.block !== null) {
        // actually place (L237-250)
        if (impl.validPlace(plan.x, plan.y, plan.block, plan.rotation, null, true)) {
          const other = impl.getPlanRect(plan.x, plan.y, plan.block.size, null);
          const copy = new BuildPlan(plan.x, plan.y, plan.rotation, plan.block, plan.config);
          if (other === null) {
            impl.plans.push(copy);
          } else if (!other.breaking && other.x === plan.x && other.y === plan.y &&
            other.block !== null && other.block.size === plan.block.size) {
            const oi = impl.plans.indexOf(other);
            if (oi >= 0) impl.plans.splice(oi, 1);
            impl.plans.push(copy);
          }
        }
        impl.rotation = plan.rotation;
      } else if (plan.breaking) {
        impl.tryBreakBlock(tile.x, tile.y); // L252
      }
    }

    // move all current plans to removal array so they fade out (L258)
    for (const r of impl.selectPlans) {
      if (!r.breaking) {
        this.removals.push(r);
        if (!this.removalAlpha.has(r)) this.removalAlpha.set(r, 1);
      }
    }
    impl.selectPlans.length = 0;
    this.selecting = false;
  }

  /** The cancel button (buildUI L284-291): clear building + placement. */
  cancelPressed(): void {
    const impl = this.impl;
    const unit = impl.playerUnit();
    if (unit !== null && !unit.dead) {
      impl.plans.length = 0; // Java player.unit().clearBuilding()
    }
    impl.selectPlans.length = 0;
    impl.mode = PlaceMode.none;
    impl.block = null;
    this.lastPlaced = null;
  }

  /** The command button (buildUI L308-315). */
  toggleCommandMode(): void {
    const impl = this.impl;
    impl.commandMode = !impl.commandMode;
    if (impl.commandMode) {
      impl.block = null;
      this.rebuildMode = false;
      impl.mode = PlaceMode.none;
    } else {
      impl.commandRect = false;
      impl.selectedUnits.length = 0;
    }
  }
}
