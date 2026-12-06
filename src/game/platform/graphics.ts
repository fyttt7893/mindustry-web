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
