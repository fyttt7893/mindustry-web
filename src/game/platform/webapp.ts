/**
 * WebApplication — port of the arc Application backend (rAF loop, lifecycle,
 * clipboard, posting) for the browser. Boot semantics follow ClientLauncher /
 * the arc LWJGL backend:
 *
 *   start(listener) → listener.init() → per-frame:
 *     delta → graphics.update(delta) → Time.update(delta) → posted runnables →
 *     listener.update() → listener.render() → updateTasks()
 *
 * Lifecycle: visibilitychange → pause()/resume(); beforeunload → pause();
 * resize (ResizeObserver on the canvas' parent) → canvas.width/height synced to
 * clientWidth/Height × devicePixelRatio, then listener.resize(w, h).
 */
import type { AppListener, Application } from '../core';
import { Log, updateTasks } from '../arc/util/struct';
import { Time } from '../arc/util/time';
import type { WebGraphics } from './graphics';

const MAX_FRAME_DELTA = 0.1; // seconds

export class WebApplication implements Application {
  readonly type = 'web' as const;

  canvas: HTMLCanvasElement;
  listener: AppListener | null = null;

  private graphics: WebGraphics | null;
  private running = false;
  private rafId = 0;
  private lastFrameTime = 0;
  private posted: (() => void)[] = [];
  private resizeObserver: ResizeObserver | null = null;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, graphics?: WebGraphics) {
    this.canvas = canvas;
    this.graphics = graphics ?? null;
  }

  /** Begins the application: runs listener.init(), then the rAF loop. */
  start(listener: AppListener): void {
    if (this.running) return;
    this.listener = listener;

    const boot = async (): Promise<void> => {
      try {
        await listener.init?.();
      } catch (e) {
        Log.err('app', `listener init failed: ${e instanceof Error ? e.stack ?? e.message : e}`);
      }
      // W19-B3: guard the FIRST resize — an exception here (e.g. a listener
      // whose resize path derefs a not-yet-wired ref) must not kill the loop
      // before `running` is set: an unhandled rejection in this async fn left
      // the app permanently frozen with a black/garbled canvas and NO console
      // surfacing beyond one page error (observed live: the game froze at
      // boot with every scene element stuck at 0,0). Java runs resize() from
      // inside the main loop, where a throw is at least VISIBLE; the port's
      // render loop instead swallows per-callback errors (blockrenderer.ts
      // L210 convention), so the first-resize path gets the same treatment.
      try {
        this.applyResize();
      } catch (e) {
        Log.err('app', `first resize failed: ${e instanceof Error ? e.stack ?? e.message : e}`);
      }
      this.running = true;
      this.lastFrameTime = performance.now();
      this.rafId = requestAnimationFrame(this.frame);
    };
    void boot();
  }

  /** Halts the frame loop and detaches observers (no listener callbacks). */
  stop(): void {
    this.running = false;
    if (this.rafId !== 0) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('beforeunload', this.onBeforeUnload);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
  }

  /** The per-frame loop. */
  private frame = (now: number): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.frame);

    let deltaSeconds = (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;
    if (!Number.isFinite(deltaSeconds) || deltaSeconds < 0) deltaSeconds = 1 / 60;
    if (deltaSeconds > MAX_FRAME_DELTA) deltaSeconds = MAX_FRAME_DELTA;

    this.graphics?.update(deltaSeconds);
    Time.update(deltaSeconds);

    // posted runnables execute at the start of the next frame
    const posts = this.posted;
    this.posted = [];
    for (const run of posts) {
      try {
        run();
      } catch (e) {
        Log.err('app', `posted runnable failed: ${e instanceof Error ? e.message : e}`);
      }
    }

    this.listener?.update?.();
    this.listener?.render?.();

    updateTasks();
  };

  /** Queues a runnable to run at the start of the next frame. */
  post(runnable: () => void): void {
    this.posted.push(runnable);
  }

  /** Stops the loop, notifies the listener and shows an exit screen (no alert()). */
  exit(): void {
    if (this.disposed) return;
    this.stop();
    this.listener?.pause?.();
    this.listener?.dispose?.();
    this.disposed = true;

    const overlay = document.createElement('div');
    overlay.setAttribute('role', 'alert');
    overlay.style.cssText =
      'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;' +
      'background:#1c1c1e;color:#dddddd;font:16px/1.6 monospace;z-index:2147483647;';
    overlay.textContent = 'Game exited. Refresh to restart.';
    document.body.appendChild(overlay);
  }

  /** Reads the clipboard; falls back to execCommand, then empty string. */
  async getClipboard(): Promise<string> {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        return await navigator.clipboard.readText();
      }
    } catch {
      // fall through to the legacy path
    }
    return legacyClipboardRead();
  }

  /** Writes to the clipboard; falls back to execCommand. */
  setClipboard(text: string): void {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        void navigator.clipboard.writeText(text);
        return;
      }
    } catch {
      // fall through to the legacy path
    }
    legacyClipboardWrite(text);
  }

  // ------------------------------------------------------------------
  // lifecycle plumbing
  // ------------------------------------------------------------------

  private onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') {
      this.listener?.pause?.();
    } else {
      this.listener?.resume?.();
      this.lastFrameTime = performance.now(); // avoid a huge catch-up delta
    }
  };

  private onBeforeUnload = (): void => {
    this.listener?.pause?.();
  };

  /**
   * W19-B3 (W19-B2 report §5.6 handoff): `webglcontextlost` under memory
   * pressure on real phones left a dead black canvas with no recovery (the
   * GL wrapper caches program/texture IDs, so in-place context restoration
   * is impossible). No Java equivalent — arc's native backends crash loudly
   * instead; the web-appropriate behavior is a notice + reload.
   */
  private contextLostHandled = false;
  private onContextLost = (e: Event): void => {
    e.preventDefault(); // suppress default propagation; we recover by reload
    if (this.contextLostHandled) return;
    this.contextLostHandled = true;
    try {
      this.stop();
      this.listener?.pause?.();
    } catch {
      // listener may already be gone; the reload below is the recovery
    }
    const overlay = document.createElement('div');
    overlay.setAttribute('role', 'alert');
    overlay.style.cssText =
      'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;' +
      'background:#1c1c1e;color:#dddddd;font:16px/1.6 monospace;z-index:2147483647;';
    overlay.textContent = 'Renderer context lost. Reloading…';
    document.body.appendChild(overlay);
    window.setTimeout(() => window.location.reload(), 1500);
  };

  /** Installs the resize observer and lifecycle listeners. Called from start() via applyResize path. */
  private installObservers(): void {
    if (this.resizeObserver) return;
    const target = this.canvas.parentElement ?? this.canvas;
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.applyResize());
      this.resizeObserver.observe(target);
    }
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('beforeunload', this.onBeforeUnload);
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
  }

  /**
   * Resizes the canvas drawing buffer to its CSS size × devicePixelRatio.
   *
   * Logical size (graphics + listener.resize) is CSS pixels — the SAME space
   * WebInput reports mouse coordinates in (clientX/Y − rect). The backing
   * buffer stays at CSS × DPR for crispness; graphics.applyViewport() uses
   * canvas.width directly, so GL rendering is unaffected. Mixing the two
   * spaces (logical = backing px) breaks pointer alignment on any display
   * with devicePixelRatio ≠ 1 (125%/150% scaling, Retina).
   */
  applyResize(): void {
    this.installObservers();
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const cssWidth = Math.max(1, Math.round(rect.width || this.canvas.clientWidth || 1));
    const cssHeight = Math.max(1, Math.round(rect.height || this.canvas.clientHeight || 1));
    const backWidth = Math.max(1, Math.round(cssWidth * dpr));
    const backHeight = Math.max(1, Math.round(cssHeight * dpr));
    if (this.canvas.width !== backWidth || this.canvas.height !== backHeight) {
      this.canvas.width = backWidth;
      this.canvas.height = backHeight;
    }
    this.graphics?.setSize(cssWidth, cssHeight);
    this.listener?.resize?.(cssWidth, cssHeight);
  }
}

/** Legacy clipboard read via a focused hidden textarea + execCommand('paste'). */
function legacyClipboardRead(): string {
  try {
    const textarea = document.createElement('textarea');
    textarea.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0;';
    document.body.appendChild(textarea);
    textarea.focus();
    document.execCommand('paste');
    const value = textarea.value;
    document.body.removeChild(textarea);
    return value;
  } catch {
    return '';
  }
}

/** Legacy clipboard write via a hidden textarea + execCommand('copy'). */
function legacyClipboardWrite(text: string): void {
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0;';
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
  } catch {
    Log.warn('app', 'Clipboard write unavailable');
  }
}
