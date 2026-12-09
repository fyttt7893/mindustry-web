/**
 * GestureDetector — EXACT port of arc-core/src/arc/input/GestureDetector.java
 * (Arc @208a754044), extracted from mobileinput.ts (W14-M1) and completed to
 * full parity: VelocityTracker mean-window + fling, the pinch() listener
 * callback, isLongPressed/invalidateTapSquare/setters.
 *
 * W16-A1: the RAW InputProcessor leg (`rawProcessor`) reproduces Java's
 * `Core.input.addProcessor(this)` (InputHandler.add, InputHandler.java
 * L2240-2243) — see RawInputProcessor below.
 *
 * Construction constants are Mindustry's (InputHandler.add(),
 * InputHandler.java L2240-2245):
 *   Core.input.addProcessor(detector = new GestureDetector(20, 0.5f, 0.3f, 0.15f, this));
 *   Core.input.addProcessor(this);
 * i.e. halfTapSquareSize 20, tapCountInterval 0.5s, longPressDuration 0.3s
 * (NOT the arc default 1.1s), maxFlingDelay 0.15s.
 *
 * InputMultiplexer semantics (InputMultiplexer.java L61-155, stop-on-true,
 * index 0→n): Java multiplexes every event over [Scene, GestureDetector,
 * InputHandler] — the Scene was added FIRST at boot, so a touch that lands on a
 * UI element THAT HANDLES IT is consumed there and never reaches the
 * detector; a touch the Scene did NOT handle (empty space, or a touchable
 * element without an accepting listener — Label/Image) falls through to the
 * detector exactly like any other processor chain.
 *
 * W19-B3 R10: this is now implemented THE SAME WAY — WebInput
 * (arc/input/input.ts) dispatches every queued touch to the Scene first and
 * forwards the unhandled remainder to this detector via
 * `setFallthroughProcessor` (frame-drain timing, like Java's InputEventQueue).
 * The previous implementation attached its own DOM listeners and dropped any
 * pointer that STARTED over `scene.hasMouseAt` (hit != null) — that swallowed
 * touches on listener-less touchable elements, which Java forwards
 * (W18-B2 F8: dead zones under floating labels, no pinch when the second
 * finger lands on one). The scene-first order is now the real multiplexer
 * order, not an approximation.
 *
 * Pointer indices: WebInput pins the mouse to 0 and hands touch fingers the
 * lowest free index ≥ 1 (SDL semantics, W19-B3/W18-B2 F1); this detector
 * re-numbers the accepted game pointers to ITS own lowest-free 0-based
 * indices (first game finger = 0) so the two-pointer gesture machine and
 * MobileInput's `pointer == 0` checks behave like Java's SDL backend, where
 * the first finger is always 0.
 * Time base: Java timestamps are nanoseconds (Core.input.getCurrentEventTime /
 * Time.nanos); this port uses performance.now() milliseconds (monotonic).
 * VelocityTracker.getVelocityX/Y therefore divide the mean sample time by
 * 1000 (ms→s), not Java's 1e9 — identical px/second results.
 *
 * Event timing: W19-B3 R10 events arrive from WebInput's per-frame drain
 * (input.update()), matching Java's InputEventQueue frame processing — the
 * long-press Timer task still fires between frames via setTimeout.
 *
 * Long-press task: arc Timer.schedule/cancel → setTimeout with explicit
 * cancel (no arc Timer in the port).
 */
import { KeyCode } from '@/game/arc/input/input';
import type { InputApi, InputProcessor } from '@/game/arc/input/input';
import { Vec2 } from '@/game/arc/util/math';
import { osInputOpen } from '@/game/arc/scene/widgets';
// (widgets.ts pulls no input-layer module — no cycle; mobileinput.ts already
// imports both.)

/** Monotonic event clock (ms) — Time.nanos()/getCurrentEventTime equivalent. */
function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/**
 * The raw InputProcessor leg of Java's InputMultiplexer — InputHandler.add()
 * registers BOTH the detector and the InputHandler itself:
 *   Core.input.addProcessor(detector = new GestureDetector(20, 0.5f, 0.3f, 0.15f, this));
 *   Core.input.addProcessor(this);
 * (InputHandler.java L2242-2243), multiplexer order [Scene, GestureDetector,
 * InputHandler] (InputMultiplexer.java L61-155 — stop at the first processor
 * that returns true).
 *
 * Mindustry's MobileInput overrides the INT-coordinate InputProcessor methods
 * `touchDown(int,int,int,KeyCode)` and `touchUp(int,int,int,KeyCode)
 * (MobileInput.java L518/L558) — the raw release handler that ends lineMode
 * (flushSelectPlans/LineConfirmEvent), `selecting`, `manualShooting` and runs
 * selectUnitsRect. The detector's own touchUp returns FALSE when a long press
 * fired (GestureDetector.java L205-206 `if(longPressFired) return false`), so
 * the multiplexer ALWAYS falls through to the raw processor on finger
 * release — that leg was missing in the web port (W16-A1 R9-1: long-press
 * line placement / command box-select never ended).
 *
 * touchDown is NOT dispatched through this leg: the port merged Java's two
 * touchDown overloads — MobileInput's raw int-touchDown body is attached to
 * the GestureListener float-touchDown slot the detector already calls
 * (GestureDetector.java L124), so it runs exactly once per pointer down, like
 * Java's multiplexer third leg. touchDragged has no MobileInput override
 * (Java: no touchDragged in MobileInput.java) — only touchUp needs the raw
 * dispatch.
 */
export interface RawInputProcessor {
  /** InputProcessor.touchUp — raw finger release (MobileInput.java L558). */
  touchUp(x: number, y: number, pointer: number, button: KeyCode): boolean;
  /** InputProcessor.touchDown — the multiplexer's THIRD leg runs it for every
   *  scene-unhandled pointer; MobileInput's int-touchDown (L518) reaches it
   *  only for pointers ≥ 2 here (pointer 0/1 are merged into the
   *  GestureListener slot the machine already calls — see the class header). */
  touchDown?(x: number, y: number, pointer: number, button: KeyCode): boolean;
}

/**
 * arc GestureDetector.GestureListener (GestureDetector.java L297-361).
 * Every method returns "handled" (arc convention: true = stop propagation).
 * Java gives every method a default no-op/false body; the port makes them
 * required — implement no-ops where Java relied on the defaults
 * (MobileInput overrides touchDown/tap/longPress/pan/panStop/zoom only).
 */
export interface GestureListener {
  /** L298-300. */
  touchDown(x: number, y: number, pointer: number, button: KeyCode): boolean;
  /** L308-310. @param count the number of taps. */
  tap(x: number, y: number, count: number, button: KeyCode): boolean;
  /** L312-314. */
  longPress(x: number, y: number): boolean;
  /** L322-324 — velocity in pixels per second. */
  fling(velocityX: number, velocityY: number, button: KeyCode): boolean;
  /** L331-333 — delta in pixels to the last drag event. */
  pan(x: number, y: number, deltaX: number, deltaY: number): boolean;
  /** L336-338. */
  panStop(x: number, y: number, pointer: number, button: KeyCode): boolean;
  /** L346-348 — pinch zoom. */
  zoom(initialDistance: number, distance: number): boolean;
  /** L354-356. */
  pinch(initialPointer1: Vec2, initialPointer2: Vec2, pointer1: Vec2, pointer2: Vec2): boolean;
  /** L359-360. */
  pinchStop(): void;
}

/**
 * VelocityTracker (GestureDetector.java L363-443). sampleSize 10; keeps a
 * rolling window of mean deltas and sample times; velocity = meanDelta /
 * (meanTime in seconds). Timestamps are ms here (Java ns — see header).
 */
export class VelocityTracker {
  private readonly sampleSize = 10;
  private lastX = 0;
  private lastY = 0;
  deltaX = 0;
  deltaY = 0;
  lastTime = 0;
  private numSamples = 0;
  private readonly meanX = new Float64Array(this.sampleSize);
  private readonly meanY = new Float64Array(this.sampleSize);
  private readonly meanTime = new Float64Array(this.sampleSize);

  /** L373-385. */
  start(x: number, y: number, timeStamp: number): void {
    this.lastX = x;
    this.lastY = y;
    this.deltaX = 0;
    this.deltaY = 0;
    this.numSamples = 0;
    for (let i = 0; i < this.sampleSize; i++) {
      this.meanX[i] = 0;
      this.meanY[i] = 0;
      this.meanTime[i] = 0;
    }
    this.lastTime = timeStamp;
  }

  /** L387-399. */
  update(x: number, y: number, currTime: number): void {
    this.deltaX = x - this.lastX;
    this.deltaY = y - this.lastY;
    this.lastX = x;
    this.lastY = y;
    const deltaTime = currTime - this.lastTime;
    this.lastTime = currTime;
    const index = this.numSamples % this.sampleSize;
    this.meanX[index] = this.deltaX;
    this.meanY[index] = this.deltaY;
    this.meanTime[index] = deltaTime;
    this.numSamples++;
  }

  /** L401-406. */
  getVelocityX(): number {
    const meanX = getAverage(this.meanX, this.numSamples);
    const meanTime = getAverage(this.meanTime, this.numSamples) / 1000; // ms → s
    if (meanTime === 0) return 0;
    return meanX / meanTime;
  }

  /** L408-413. */
  getVelocityY(): number {
    const meanY = getAverage(this.meanY, this.numSamples);
    const meanTime = getAverage(this.meanTime, this.numSamples) / 1000; // ms → s
    if (meanTime === 0) return 0;
    return meanY / meanTime;
  }
}

/** L415-422 / L424-432 getAverage (float + long overloads; both mean here —
 *  Java's long variant truncates on division, immaterial for the mean). */
function getAverage(values: Float64Array, numSamples: number): number {
  const n = Math.min(values.length, numSamples);
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += values[i];
  }
  return sum / n;
}

/**
 * GestureDetector (GestureDetector.java L13-262). Constructed with
 * Mindustry's constants — see the file header (InputHandler.java L2242).
 */
export class GestureDetector {
  private readonly listener: GestureListener;
  private readonly tracker = new VelocityTracker();
  private readonly pointer2 = new Vec2();
  private readonly initialPointer1 = new Vec2();
  private readonly initialPointer2 = new Vec2();
  /** L19. */
  longPressFired = false;
  /** L20. */
  pointer1 = new Vec2();

  /** The raw InputProcessor leg (InputHandler.add, InputHandler.java L2243:
   *  `Core.input.addProcessor(this)`). Set by MobileInput.begin(). */
  rawProcessor: RawInputProcessor | null = null;

  // L27-31: parameters (time params stored in ms — Java ns, see header)
  private tapRectangleWidth: number;
  private tapRectangleHeight: number;
  private tapCountInterval: number;
  private longPressSeconds: number;
  private maxFlingDelay: number;
  // L32-41: gesture state
  private inTapRectangle = false;
  private tapCount = 0;
  private lastTapTime = 0;
  private lastTapX = 0;
  private lastTapY = 0;
  private lastTapPointer = -1;
  private lastTapButton: KeyCode | null = null;
  private pinching = false;
  panning = false;
  private tapRectangleCenterX = 0;
  private tapRectangleCenterY = 0;
  private gestureStartTime = 0;

  // long-press task (Java L21-26 Timer Task → setTimeout)
  private longPressTimer: ReturnType<typeof setTimeout> | null = null;

  // -- web event source (the WebInput fallthrough leg — see header) ----------

  /** The host WebInput this detector is registered with (null = detached). */
  private host: InputApi | null = null;
  /** WebInput pointer index → this detector's 0-based game-pointer index. */
  private readonly webToDetector = new Map<number, number>();
  /** detector index → last position (touched pointers only). */
  private readonly touched = new Map<number, Vec2>();

  /** L59-62 (square overload — the one InputHandler.add uses; the rectangle
   *  height L73-81 defaults to the width). */
  constructor(
    halfTapRectangleWidth: number,
    tapCountInterval: number,
    longPressDuration: number,
    maxFlingDelay: number,
    listener: GestureListener,
    halfTapRectangleHeight: number = halfTapRectangleWidth,
  ) {
    this.tapRectangleWidth = halfTapRectangleWidth;
    this.tapRectangleHeight = halfTapRectangleHeight;
    this.tapCountInterval = tapCountInterval * 1000; // s → ms (Java ×1e9 ns)
    this.longPressSeconds = longPressDuration;
    this.maxFlingDelay = maxFlingDelay * 1000; // s → ms
    this.listener = listener;
  }

  /** L83-85. */
  getListener(): GestureListener {
    return this.listener;
  }

  // ── gesture state machine (GestureDetector.java L88-228, verbatim) ────────

  /** touchDown (L92-125). `time` = the event timestamp (Java
   *  Core.input.getCurrentEventTime()); defaults to now(). */
  touchDown(x: number, y: number, pointer: number, button: KeyCode, time = now()): boolean {
    if (pointer > 1) return false;

    if (pointer === 0) {
      this.pointer1.set(x, y);
      this.gestureStartTime = time;
      this.tracker.start(x, y, this.gestureStartTime);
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
        this.tapRectangleCenterX = x;
        this.tapRectangleCenterY = y;
        // L113: `if(!longPressTask.isScheduled()) Timer.schedule(...)`
        if (this.longPressTimer === null) this.scheduleLongPress();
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
  touchDragged(x: number, y: number, pointer: number, time = now()): boolean {
    if (pointer > 1) return false;
    if (this.longPressFired) return false;

    if (pointer === 0) this.pointer1.set(x, y);
    else this.pointer2.set(x, y);

    // handle pinch zoom (L141-148)
    if (this.pinching) {
      const result = this.listener.pinch(this.initialPointer1, this.initialPointer2, this.pointer1, this.pointer2);
      return this.listener.zoom(this.initialPointer1.dst(this.initialPointer2), this.pointer1.dst(this.pointer2)) || result;
    }

    // update tracker (L151)
    this.tracker.update(x, y, time);

    // check if we are still tapping. (L153-157)
    if (this.inTapRectangle && !this.isWithinTapRectangle(x, y, this.tapRectangleCenterX, this.tapRectangleCenterY)) {
      this.cancelLongPress();
      this.inTapRectangle = false;
    }

    // if we have left the tap square, we are panning (L159-163)
    if (!this.inTapRectangle) {
      this.panning = true;
      return this.listener.pan(x, y, this.tracker.deltaX, this.tracker.deltaY);
    }

    return false;
  }

  /** touchUp (L173-228). */
  touchUp(x: number, y: number, pointer: number, button: KeyCode, time = now()): boolean {
    if (pointer > 1) return false;

    // check if we are still tapping. (L176-178)
    if (this.inTapRectangle && !this.isWithinTapRectangle(x, y, this.tapRectangleCenterX, this.tapRectangleCenterY)) {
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
        time - this.lastTapTime > this.tapCountInterval ||
        !this.isWithinTapRectangle(x, y, this.lastTapX, this.lastTapY)
      ) {
        this.tapCount = 0;
      }
      this.tapCount++;
      this.lastTapTime = time;
      this.lastTapX = x;
      this.lastTapY = y;
      this.lastTapButton = button;
      this.lastTapPointer = pointer;
      this.gestureStartTime = 0;
      return this.listener.tap(x, y, this.tapCount, button);
    }

    if (this.pinching) {
      // handle pinch end (L200-213) — back to panning with the other finger
      this.pinching = false;
      this.listener.pinchStop();
      this.panning = true;
      // we are in pan mode again, reset velocity tracker
      if (pointer === 0) {
        // first pointer has lifted off, set up panning to use the second pointer...
        this.tracker.start(this.pointer2.x, this.pointer2.y, time);
      } else {
        // second pointer has lifted off, set up panning to use the first pointer...
        this.tracker.start(this.pointer1.x, this.pointer1.y, time);
      }
      return false;
    }

    // handle no longer panning (L216-218)
    let handled = false;
    if (wasPanning && !this.panning) handled = this.listener.panStop(x, y, pointer, button);

    // handle fling (L220-226)
    this.gestureStartTime = 0;
    if (time - this.tracker.lastTime < this.maxFlingDelay) {
      this.tracker.update(x, y, time);
      handled = this.listener.fling(this.tracker.getVelocityX(), this.tracker.getVelocityY(), button) || handled;
    }
    return handled;
  }

  /** No further gesture events will be triggered for the current touch, if
   *  any. (L231-234). */
  cancel(): void {
    this.cancelLongPress();
    this.longPressFired = true;
  }

  /** @return whether the user touched the screen long enough to trigger a
   *  long press event. (L237-239). */
  isLongPressed(): boolean {
    return this.isLongPressedFor(this.longPressSeconds);
  }

  /** @return whether the user touched the screen for as much or more than the
   *  given duration. (L244-247). */
  isLongPressedFor(duration: number): boolean {
    if (this.gestureStartTime === 0) return false;
    return now() - this.gestureStartTime > duration * 1000;
  }

  /** L249-251. */
  isPanning(): boolean {
    return this.panning;
  }

  /** L253-258 (+ web bookkeeping clears). */
  reset(): void {
    this.gestureStartTime = 0;
    this.panning = false;
    this.inTapRectangle = false;
    this.tracker.lastTime = 0;
    this.cancelLongPress();
    this.longPressFired = false;
    this.pinching = false;
    this.tapCount = 0;
    this.webToDetector.clear();
    this.touched.clear();
  }

  /** L260-262. */
  private isWithinTapRectangle(x: number, y: number, centerX: number, centerY: number): boolean {
    return Math.abs(x - centerX) < this.tapRectangleWidth && Math.abs(y - centerY) < this.tapRectangleHeight;
  }

  /** The tap square will no longer be used for the current touch. (L265-267). */
  invalidateTapSquare(): void {
    this.inTapRectangle = false;
  }

  /** L269-271. */
  setTapSquareSize(halfTapSquareSize: number): void {
    this.setTapRectangleSize(halfTapSquareSize, halfTapSquareSize);
  }

  /** L273-276. */
  setTapRectangleSize(halfTapRectangleWidth: number, halfTapRectangleHeight: number): void {
    this.tapRectangleWidth = halfTapRectangleWidth;
    this.tapRectangleHeight = halfTapRectangleHeight;
  }

  /** @param tapCountInterval time in seconds that must pass for two touch
   *  down/up sequences to be detected as consecutive taps. (L278-281). */
  setTapCountInterval(tapCountInterval: number): void {
    this.tapCountInterval = tapCountInterval * 1000;
  }

  /** L283-285. */
  setLongPressSeconds(longPressSeconds: number): void {
    this.longPressSeconds = longPressSeconds;
  }

  /** L287-289 (seconds, like the constructor). */
  setMaxFlingDelay(maxFlingDelay: number): void {
    this.maxFlingDelay = maxFlingDelay * 1000;
  }

  // ── long-press task (arc Timer.schedule/cancel) ───────────────────────────

  /** Timer.schedule(longPressTask, longPressSeconds) (L21-26, L113). */
  private scheduleLongPress(): void {
    this.cancelLongPress();
    this.longPressTimer = setTimeout(() => {
      this.longPressTimer = null;
      if (!this.longPressFired) {
        this.longPressFired = this.listener.longPress(this.pointer1.x, this.pointer1.y);
      }
    }, this.longPressSeconds * 1000);
  }

  private cancelLongPress(): void {
    if (this.longPressTimer !== null) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
  }

  // ── web plumbing (WebInput fallthrough leg — the real multiplexer order) ──

  /** Whether the detector is registered as a WebInput fallthrough. */
  isAttached(): boolean {
    return this.host !== null;
  }

  /** Whether the given detector pointer index is currently down (arc
   *  Core.input.isTouched(pointer) equivalent for this gesture stream). */
  isTouched(pointer: number): boolean {
    return this.touched.has(pointer);
  }

  /**
   * W19-B3 R10 — registers this detector as the WebInput fallthrough
   * processor (InputMultiplexer legs 2+3, InputHandler.java L2240-2245).
   * Every touch the Scene did NOT handle is forwarded here per frame drain;
   * `detach()` restores plain single-processor behavior.
   */
  attach(input: InputApi): void {
    if (this.host === input) return;
    this.detach();
    this.host = input;
    input.setFallthroughProcessor(this.queueProcessor);
    window.addEventListener('blur', this.onBlur);
  }

  detach(): void {
    const host = this.host;
    if (host === null) return;
    this.host = null;
    host.setFallthroughProcessor(null);
    window.removeEventListener('blur', this.onBlur);
    this.reset();
  }

  /**
   * The InputProcessor face WebInput forwards scene-unhandled touches to.
   * Coordinates are canvas CSS px (the space WebInput/the Scene use);
   * `pointer` is WebInput's index (mouse pinned 0, touch lowest-free ≥ 1),
   * translated to this detector's 0-based game-pointer indices below.
   */
  private readonly queueProcessor: InputProcessor = {
    keyDown: () => false,
    keyUp: () => false,
    keyTyped: () => false,
    mouseMoved: () => false,
    scrolled: () => false,
    touchDown: (x, y, pointer, button) => this.onQueueTouchDown(x, y, pointer, button),
    touchDragged: (x, y, pointer) => this.onQueueTouchDragged(x, y, pointer),
    touchUp: (x, y, pointer, button) => this.onQueueTouchUp(x, y, pointer, button),
  };

  private onQueueTouchDown(x: number, y: number, webPointer: number, button: KeyCode): boolean {
    // Java's OS text-input dialog is MODAL — no game input reaches
    // MobileInput while it is open (W15-P2, W15-R3b MED #5). The DOM bar
    // only covers the bottom strip, so drop the gesture here (moves/ups of
    // an unmapped pointer are ignored below — same as the old DOM gate).
    if (osInputOpen()) return false;

    // acquireIndex returns the EXISTING index for a repeated down of the
    // same web pointer (a mouse pressing a second button queues another
    // TouchDown for pointer 0 — SDL does the same, SdlInput.java L61-64,
    // and Java's multiplexer feeds every one of them to the detector).
    const index = this.acquireIndex(webPointer);
    this.touched.set(index, new Vec2(x, y));
    // GestureDetector state machine (also calls the merged
    // MobileInput.touchDown listener slot for pointer 0/1 — see header).
    const handled = this.touchDown(x, y, index, button);
    // Java multiplexer THIRD leg (InputHandler itself) runs MobileInput's
    // int-touchDown (L518) for EVERY scene-unhandled pointer; the machine
    // above only reaches the listener for pointer ≤ 1 (GestureDetector.java
    // L93 `if(pointer > 1) return false`), so forward fingers ≥ 2 to the raw
    // leg explicitly.
    if (index > 1) this.rawProcessor?.touchDown?.(x, y, index, button);
    return handled;
  }

  private onQueueTouchDragged(x: number, y: number, webPointer: number): boolean {
    const index = this.webToDetector.get(webPointer);
    if (index === undefined) return false;
    this.touched.get(index)?.set(x, y);
    return this.touchDragged(x, y, index);
  }

  private onQueueTouchUp(x: number, y: number, webPointer: number, button: KeyCode): boolean {
    const index = this.webToDetector.get(webPointer);
    if (index === undefined) return false;
    this.webToDetector.delete(webPointer);
    this.touched.delete(index);
    // Multiplexer order [Scene, detector, InputHandler] — the Scene leg ran in
    // WebInput; the detector state machine next, and when it did not consume
    // the event (its touchUp returns false when a long press fired,
    // GestureDetector.java L205-206, and for pointer > 1, L174) the RAW
    // InputProcessor leg runs (InputHandler.add, InputHandler.java L2243;
    // MobileInput.touchUp, MobileInput.java L558-603). W16-A1 R9-1.
    const handled = this.touchUp(x, y, index, button);
    if (!handled) this.rawProcessor?.touchUp(x, y, index, button);
    return handled;
  }

  private readonly onBlur = (): void => {
    // Web-only robustness: a gesture interrupted by window blur may never see
    // the queued touchUp (WebInput.resetState clears its queue on blur) —
    // release the raw processor for every touched pointer so MobileInput
    // state (lineMode/selecting/down) cannot stick (Java: SDL always delivers
    // the final touchUp before the app loses focus; the browser does not).
    const entries = [...this.touched.entries()];
    this.reset();
    for (const [index, pos] of entries) {
      this.rawProcessor?.touchUp(pos.x, pos.y, index, KeyCode.mouseLeft);
    }
  };

  /** WebInput pointer index → the LOWEST free detector index (SDL reuses freed
   *  touch indices; a finger swap after a lift must re-enter at 0/1 or the
   *  two-pointer gesture machine would never see it again — pointer > 1 is
   *  ignored, GestureDetector.java L93/L133/L174). */
  private acquireIndex(webPointer: number): number {
    let index = this.webToDetector.get(webPointer);
    if (index === undefined) {
      index = 0;
      const used = new Set(this.webToDetector.values());
      while (used.has(index)) index++;
      this.webToDetector.set(webPointer, index);
    }
    return index;
  }
}
