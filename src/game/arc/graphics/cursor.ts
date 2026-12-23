/**
 * arc Graphics cursor API — port of the cursor half of arc/Graphics.java
 * (Cursor interface L363-389, SystemCursor enum L365-388, newCursor L252-283,
 * cursor()/restoreCursor() L285-305) plus the browser "backend":
 * setCursor(Cursor) / setSystemCursor(SystemCursor) become ONE CSS cursor
 * property on the game canvas. This is exactly what the arc web backend does
 * (Graphics.java L307-313 doc: "Browsers that support cursor:url() and support
 * the png format (the pixmap is converted to a data-url of type image/png)
 * should also support custom cursors").
 *
 * Mindustry replaces EVERY cursor with a PNG sprite from public/assets/cursors/:
 * - SystemCursor arrow/hand/ibeam -> cursor.png / hand.png / ibeam.png
 *   (mindustry/ui/Fonts.java L51-58 loadSystemCursors; called from
 *   ClientLauncher.setup L154 so the cursor appears immediately upon startup)
 * - 4 game cursors drill/unload/target/repair (mindustry/core/UI.java L86 +
 *   L151-154, created in loadSync).
 *
 * HOTSPOT: Graphics.newCursor(String) (arc/Graphics.java L270-275) passes
 * `p.width/2, p.height/2` (int division) to the backend — SDL uses those
 * verbatim (SDL_CreateColorCursor, backend-sdl/SdlGraphics.java L252-256) —
 * so ALL vanilla cursors, INCLUDING the arrow, use the CENTER of the image as
 * the hotspot: (32,32) for the 64x64 sprites. Fonts.cursorScale() is
 * hardcoded 1 in v159.7 (Fonts.java L60-62), so the scaled/outline newCursor
 * overloads (Graphics.java L234-264) are never used and are not ported.
 *
 * Browser notes: applied as `cursor: url(data:image/png;base64,...) hx hy,
 * <keyword>` on the canvas element; the keyword fallback shows until the
 * sprite finishes loading (or forever if the fetch fails). URL cursors render
 * in device pixels like an OS hardware cursor — matching desktop vanilla,
 * where the raw 64x64 pixmap is handed to SDL unscaled.
 */

/** Java arc.Graphics.Cursor — an opaque handle whose backend form is a CSS spec here. */
export interface Cursor {
  /** Full CSS cursor spec (custom `url(...) hx hy, keyword` or plain keyword). */
  readonly css: string;
}

/** Java arc.Graphics.Cursor.SystemCursor enum constants (Graphics.java L365-371). */
export const SystemCursorNames = [
  'arrow', 'ibeam', 'crosshair', 'hand', 'horizontalResize', 'verticalResize',
] as const;
export type SystemCursorName = typeof SystemCursorNames[number];

/**
 * CSS keyword used when a SystemCursor has no sprite override — the
 * setSystemCursor path (Java backends map to SDL_CreateSystemCursor /
 * SDL_SYSTEM_CURSOR_* — SdlGraphics.java L264-284; browsers get the CSS
 * keyword equivalents).
 */
const SYSTEM_CSS: Record<SystemCursorName, string> = {
  arrow: 'default',
  ibeam: 'text',
  crosshair: 'crosshair',
  hand: 'pointer',
  horizontalResize: 'ew-resize',
  verticalResize: 'ns-resize',
};

/** Java arc.Graphics.Cursor.SystemCursor — a system cursor with an optional sprite override. */
export interface SystemCursor extends Cursor {
  readonly name: SystemCursorName;
  /** Java SystemCursor.@Nullable Cursor cursor — the sprite override. */
  readonly override: Cursor | null;
  /** Java SystemCursor.set(Cursor) (Graphics.java L377-379). */
  set(override: Cursor | null): void;
}

class SystemCursorImpl implements SystemCursor {
  override: Cursor | null = null;

  constructor(readonly name: SystemCursorName) {}

  get css(): string {
    // Java Graphics.cursor() L294-299: override -> setCursor(override), else
    // setSystemCursor (keyword here).
    return this.override != null ? this.override.css : SYSTEM_CSS[this.name];
  }

  set(override: Cursor | null): void {
    this.override = override;
  }
}

/** The six system cursors (Java `SystemCursor.arrow` etc.). */
export const SystemCursor: Record<SystemCursorName, SystemCursor> = {
  arrow: new SystemCursorImpl('arrow'),
  ibeam: new SystemCursorImpl('ibeam'),
  crosshair: new SystemCursorImpl('crosshair'),
  hand: new SystemCursorImpl('hand'),
  horizontalResize: new SystemCursorImpl('horizontalResize'),
  verticalResize: new SystemCursorImpl('verticalResize'),
};

/** Where the cursor sprites live (Java: Core.files.internal("cursors/"+name+".png")). */
const CURSOR_BASE = '/assets/cursors/';

/** Decoded cursor sprite: data URL + natural size (arc reads a Pixmap here). */
interface CursorSprite {
  dataUrl: string;
  width: number;
  height: number;
}

/** Fetches cursors/{name}.png as a data URL and decodes its size. */
async function loadCursorSprite(url: string): Promise<CursorSprite> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`cursor sprite failed: ${url} (${res.status})`);
  const blob = await res.blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'));
    reader.readAsDataURL(blob);
  });
  // Java new Pixmap(file): width/height from the image; the hotspot is
  // computed from them (w/2, h/2 — int division).
  const size = await new Promise<{ width: number; height: number }>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error(`cursor decode failed: ${url}`));
    img.src = dataUrl;
  });
  return { dataUrl, ...size };
}

/** The element that carries the CSS cursor (the game canvas). */
let cursorElement: HTMLElement | null = null;
/** Java Graphics.lastCursor (Graphics.java L27-28) — dedupe key. */
let lastCursor: Cursor | null = null;
/** Last CSS spec actually written (backend write dedupe). */
let appliedCss: string | null = null;

function resolveCss(c: Cursor): string {
  return c.css;
}

function applyCss(css: string): void {
  if (appliedCss === css) return;
  appliedCss = css;
  if (cursorElement !== null) cursorElement.style.cursor = css;
}

/** Re-applies the current cursor after a sprite finished loading late. */
function refreshActive(): void {
  if (lastCursor !== null) applyCss(resolveCss(lastCursor));
}

/** Boot wiring: the element that carries the cursor (called with the canvas). */
export function attachCursorElement(el: HTMLElement): void {
  cursorElement = el;
  if (appliedCss !== null) el.style.cursor = appliedCss;
}

/**
 * Java Graphics.cursor(Cursor) (arc/Graphics.java L291-305): sets the display
 * cursor, deduped by identity (`if(lastCursor == cursor) return;`). A
 * SystemCursor resolves to its sprite override when one is set, otherwise to
 * the CSS keyword (setSystemCursor). Call at most once per frame from the
 * render thread — same contract as the Java backend (L307-313).
 */
export function cursor(c: Cursor): void {
  if (lastCursor === c) return;
  lastCursor = c;
  applyCss(resolveCss(c));
}

/** Java Graphics.restoreCursor() (arc/Graphics.java L285-288). */
export function restoreCursor(): void {
  cursor(SystemCursor.arrow);
}

/** A custom sprite cursor (the object newCursor returns). */
class CustomCursor implements Cursor {
  private spec: string;

  constructor(fallback: string, url: string) {
    // Keyword until the sprite URL resolves (browser-only grace period).
    this.spec = fallback;
    loadCursorSprite(url).then(
      (s) => {
        // Java newCursor(p, p.width/2, p.height/2) — CENTER hotspot, int division.
        this.spec = `url("${s.dataUrl}") ${Math.floor(s.width / 2)} ${Math.floor(s.height / 2)}, ${fallback}`;
        refreshActive();
      },
      () => {
        // fetch/decode failure: keep the keyword fallback.
      },
    );
  }

  get css(): string {
    return this.spec;
  }
}

/**
 * Java Graphics.newCursor(String filename, int scale) (arc/Graphics.java
 * L256-264): loads cursors/{filename}.png. scale == 1 (always, see
 * Fonts.cursorScale) delegates to newCursor(filename) — L270-275 — with the
 * hotspot at the image center. The scale != 1 branch (Pixmaps.scale + center
 * hotspot, L258-263) is unreachable in vanilla v159.7; any other scale uses
 * the unscaled sprite (documented deviation).
 */
export function newCursor(filename: string, scale = 1, fallback = 'default'): Cursor {
  void scale;
  return new CustomCursor(fallback, `${CURSOR_BASE}${filename}.png`);
}
