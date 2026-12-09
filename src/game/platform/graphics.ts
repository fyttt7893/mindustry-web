/**
 * WebGraphics — port of the arc Graphics backend on WebGL2.
 * Implements the GraphicsApi interface from core.ts.
 *
 * init(canvas) acquires the WebGL2 context once (arc uses antialias:false,
 * alpha:false for its own batch); update(delta) keeps the rolling FPS counter
 * and the per-frame delta that Time's default provider consumes.
 */
import type { GraphicsApi } from '../core';

/** Rolling FPS window in seconds. */
const FPS_WINDOW = 0.5;

export class WebGraphics implements GraphicsApi {
  width = 0;
  height = 0;
  delta = 0;
  framesPerSecond = 0;

  gl: WebGL2RenderingContext | null = null;

  private canvas: HTMLCanvasElement | null = null;
  private fpsFrames = 0;
  private fpsTime = 0;

  /** Acquires the WebGL2 context. Throws a descriptive error when unsupported. */
  init(canvas: HTMLCanvasElement): WebGL2RenderingContext {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error(
        'Failed to create a WebGL2 context. Mindustry Web requires WebGL2 — enable hardware acceleration or use a recent Chrome/Firefox/Safari version.'
      );
    }
    this.gl = gl;
    // logical size in CSS pixels — same space as input coordinates
    // (canvas.width is the backing buffer: CSS × devicePixelRatio)
    this.width = Math.max(1, Math.round(canvas.clientWidth || canvas.width));
    this.height = Math.max(1, Math.round(canvas.clientHeight || canvas.height));
    return gl;
  }

  getGL(): WebGL2RenderingContext {
    if (!this.gl) throw new Error('WebGL2 context not initialized (call init(canvas) first)');
    return this.gl;
  }

  /** Syncs the reported framebuffer size (called by WebApplication on resize). */
  setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  /** Seconds between the last two frames (arc Graphics.getDeltaTime). */
  getDeltaTime(): number {
    return this.delta;
  }

  /** Per-frame bookkeeping: store delta, update the rolling FPS counter. */
  /** Re-apply the GL viewport to the full framebuffer. Call after canvas resize / per frame. */
  applyViewport(): void {
    if (this.canvas && this.gl) {
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  update(delta: number): void {
    this.delta = delta;
    this.fpsFrames++;
    this.fpsTime += delta;
    if (this.fpsTime >= FPS_WINDOW) {
      this.framesPerSecond = this.fpsFrames / this.fpsTime;
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }
  }

  setTitle(title: string): void {
    document.title = title;
  }

  requestCursor(style: string): void {
    if (this.canvas) this.canvas.style.cursor = style;
  }

  isFullscreen(): boolean {
    return document.fullscreenElement != null;
  }

  /**
   * W19-B3 R4 — arc Graphics.getSafeInsets (Graphics.java L103-106) for the
   * web: the CSS `env(safe-area-inset-*)` values of the four screen edges,
   * measured live via a throwaway probe element (the only way JS can read
   * env()). Order LEFT, RIGHT, TOP, BOTTOM — the Java/arc order (consumed by
   * UI.updateMargins, Java UI.java L258-262).
   *
   * Notes:
   *  - env() is 0 on every edge unless the page runs with
   *    `viewport-fit=cover` (app/layout.tsx) — without it the browser
   *    letterboxes the page instead and the insets are correctly zero.
   *  - Called only on scene-margin refresh (UI load + resize), so the probe
   *    cost (one element + one computed style) is per-rotation, not per-frame.
   */
  getSafeInsets(): number[] {
    const zero = [0, 0, 0, 0];
    if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return zero;
    try {
      const probe = document.createElement('div');
      probe.style.cssText =
        'position:fixed;left:-1px;top:-1px;width:1px;height:1px;visibility:hidden;' +
        'padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right);' +
        'padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom);';
      document.body.appendChild(probe);
      const style = getComputedStyle(probe);
      const px = (v: string): number => {
        const n = parseFloat(v);
        return Number.isFinite(n) && n > 0 ? n : 0;
      };
      const insets = [
        px(style.paddingLeft), px(style.paddingRight),
        px(style.paddingTop), px(style.paddingBottom),
      ];
      document.body.removeChild(probe);
      return insets;
    } catch {
      return zero;
    }
  }

  setFullscreen(v: boolean): void {
    if (v) {
      const el = document.documentElement;
      const req = el.requestFullscreen?.bind(el);
      if (req) void req().catch(() => undefined);
    } else {
      const exit = document.exitFullscreen?.bind(document);
      if (exit) void exit().catch(() => undefined);
    }
  }
}
