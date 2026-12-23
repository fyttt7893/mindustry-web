/**
 * rotatecanvas.ts — port of the MindustryX `block.rotateCanvas` wiring
 * (LogicExt.java L34 `CheckPref("block.rotateCanvas")`, consumed by
 * patches/client/0058-ARC-merged.patch inside InputHandler.rotatePlans /
 * flipPlans):
 *
 *   rotatePlans: `if(LogicExt.rotateCanvas.get() && plan.block instanceof
 *   CanvasBlock cb){ … makePixmap((byte[])plan.config, pix); pix.each((px, py)
 *   -> pix2.set(dir>=0 ? py : size-py-1, dir>=0 ? size-px-1 : px, pix.getRaw
 *   (px, py))); plan.config = temp.packPixmap(pix2); }` — rotating a
 *   schematic rotates the canvas pixel data with it.
 *   flipPlans: `… Pixmap out = x ? pix.flipX() : pix.flipY(); plan.config =
 *   temp.packPixmap(out); }`.
 *
 * The pixel data format (vanilla CanvasBlock.java): a byte[] of
 * `ceil(size² · bitsPerPixel / 8)` bytes, each pixel's palette index packed
 * LSB-first at bit offset `pos * bitsPerPixel` (CanvasBuild.getByte/setByte,
 * L134-144/L218-226); bitsPerPixel = log2(nextPowerOfTwo(palette.length))
 * (canvas: 8 colors → 3 bits; large-canvas: 16 → 4 bits).
 *
 * Integration model (renderext.ts ground rule — runtime wrappers on the
 * public singleton): `control.input.rotatePlans`/`flipPlans` are wrapped;
 * after the vanilla rotation runs, every plan whose block carries
 * `canvasSize` (the CanvasBlockDef family duck-type) and whose config is the
 * expected-length byte array gets its pixels rotated/flipped. Identical
 * result to the upstream in-loop placement (the vanilla mutation of
 * x/y/rotation happens first either way).
 *
 * HONEST LIMITATION (pre-existing port gap, NOT created here): the canvas
 * block's behavior half (CanvasBuild — the pixel editor, texture and ghost
 * preview) is unported (apply.ts `gap('canvas', 'CanvasBlock not
 * ported')`), so no in-game editor produces a canvas config. The wiring IS
 * live on real data: schematics imported from .msch keep byte[] configs
 * (dialogs-schematics.ts readSchemConfig case 14 → Uint8Array →
 * schemConfigValue → BuildPlan.config), so rotating/flipping an imported
 * canvas schematic transforms its pixel data exactly like upstream — it
 * persists back into the plan and is written into the placement config.
 * Once the CanvasBuild wave lands, this wiring lights up with zero changes.
 * (bundle: 蓝图旋转时会旋转画板内容 — bundle-mdtx.properties L156.)
 */
import { control } from '@/game/mindustry/input/inputhandler';
import { blockRotateCanvasPref } from './settings';

/** Structural plan view (inputhandler.ts BuildPlan + CanvasBlockDef duck-type). */
interface CanvasPlan {
  block: ({ canvasSize?: number; palette?: string[] } & { name?: string }) | null;
  config: unknown;
  breaking: boolean;
}

/** Mathf.nextPowerOfTwo — smallest power of two >= value (1 for 0/1). */
function nextPowerOfTwo(value: number): number {
  if (value <= 1) return 1;
  let v = value - 1;
  v |= v >> 1;
  v |= v >> 2;
  v |= v >> 4;
  v |= v >> 8;
  v |= v >> 16;
  return v + 1;
}

/** CanvasBlock.java L46-47: bitsPerPixel = log2(nextPowerOfTwo(palette.length)). */
function bitsPerPixelOf(paletteLength: number): number {
  return Math.round(Math.log2(nextPowerOfTwo(Math.max(1, paletteLength))));
}

/**
 * The canvas geometry of a plan — non-null only for canvas-family blocks
 * with a byte[] config of exactly `ceil(size²·bpp/8)` bytes (upstream casts
 * `(byte[])plan.config`; CanvasBuild.data is sized exactly that way, and the
 * config listener checks `build.data.length == bytes.length` — a length
 * mismatch means the config is not canvas pixel data → left untouched).
 */
function canvasOf(plan: CanvasPlan): { size: number; bpp: number } | null {
  if (plan.breaking) return null;
  const block = plan.block;
  if (block == null || typeof block.canvasSize !== 'number') return null;
  // Vanilla default palette = 8 colors; the port's CanvasBlockDef defaults
  // palette to [] ('canvas' never sets it in blocks.ts) — treat empty as 8.
  const paletteLength = Math.max(8, block.palette?.length ?? 0);
  const size = block.canvasSize;
  const bpp = bitsPerPixelOf(paletteLength);
  const config = plan.config;
  if (!(config instanceof Uint8Array)) return null;
  if (config.length !== Math.ceil(size * size * bpp / 8)) return null;
  return { size, bpp };
}

/** CanvasBuild.getByte L134-140 — read the bpp-bit pixel at bitOffset (LSB-first). */
function getPixelBits(data: Uint8Array, bitOffset: number, bpp: number): number {
  let result = 0;
  for (let i = 0; i < bpp; i++) {
    const word = (i + bitOffset) >>> 3;
    result |= (((data[word] & (1 << ((i + bitOffset) & 7))) === 0 ? 0 : 1) << i);
  }
  return result;
}

/** CanvasBuild.setByte L218-226 — write the bpp-bit pixel at bitOffset. */
function setPixelBits(bytes: Uint8Array, bitOffset: number, value: number, bpp: number): void {
  for (let i = 0; i < bpp; i++) {
    const word = (i + bitOffset) >>> 3;
    if (((value >>> i) & 1) === 0) {
      bytes[word] &= ~(1 << ((i + bitOffset) & 7)) & 0xff;
    } else {
      bytes[word] |= 1 << ((i + bitOffset) & 7);
    }
  }
}

/**
 * patch 0058 rotatePlans canvas branch — `pix.each((px, py) -> pix2.set(
 * direction >= 0 ? py : size - py - 1, direction >= 0 ? size - px - 1 : px,
 * pix.getRaw(px, py)))` then `packPixmap(pix2)`: every source pixel (px, py)
 * lands at (dx, dy). Row-major bit order: pos = y*size + x (makePixmap
 * L131-133: `target.set(i % canvasSize, i / canvasSize, …)`).
 */
export function rotateCanvasConfig(
  data: Uint8Array, canvasSize: number, bpp: number, direction: number,
): Uint8Array {
  const out = new Uint8Array(data.length);
  for (let py = 0; py < canvasSize; py++) {
    for (let px = 0; px < canvasSize; px++) {
      const value = getPixelBits(data, (py * canvasSize + px) * bpp, bpp);
      const dx = direction >= 0 ? py : canvasSize - py - 1;
      const dy = direction >= 0 ? canvasSize - px - 1 : px;
      setPixelBits(out, (dy * canvasSize + dx) * bpp, value, bpp);
    }
  }
  return out;
}

/**
 * patch 0058 flipPlans canvas branch — `Pixmap out = x ? pix.flipX() :
 * pix.flipY()` then `packPixmap(out)`: flipX mirrors horizontally (x →
 * size-1-x), flipY vertically (y → size-1-y).
 */
export function flipCanvasConfig(
  data: Uint8Array, canvasSize: number, bpp: number, x: boolean,
): Uint8Array {
  const out = new Uint8Array(data.length);
  for (let py = 0; py < canvasSize; py++) {
    for (let px = 0; px < canvasSize; px++) {
      const value = getPixelBits(data, (py * canvasSize + px) * bpp, bpp);
      const dx = x ? canvasSize - px - 1 : px;
      const dy = x ? py : canvasSize - py - 1;
      setPixelBits(out, (dy * canvasSize + dx) * bpp, value, bpp);
    }
  }
  return out;
}

/** The per-plan rotate branch (called after the vanilla rotation ran). */
function rotateCanvasPlan(plan: CanvasPlan, direction: number): void {
  const c = canvasOf(plan);
  if (c === null) return;
  const config = plan.config as Uint8Array;
  plan.config = rotateCanvasConfig(config, c.size, c.bpp, direction);
}

/** The per-plan flip branch (called after the vanilla flip ran). */
function flipCanvasPlan(plan: CanvasPlan, x: boolean): void {
  const c = canvasOf(plan);
  if (c === null) return;
  const config = plan.config as Uint8Array;
  plan.config = flipCanvasConfig(config, c.size, c.bpp, x);
}

/**
 * Hooks init — wraps control.input.rotatePlans/flipPlans (the same
 * runtime-wrapper pattern as renderext.ts; the wrappers run the vanilla
 * rotation first, then the canvas-config transform when the pref is on —
 * exactly upstream's in-loop ordering `plan.rotation = …; if(rotateCanvas…
 * get() …) plan.config = …`).
 */
export function initRotateCanvas(): void {
  const input = control.input as unknown as {
    rotatePlans?(plans: CanvasPlan[], direction: number): void;
    flipPlans?(plans: CanvasPlan[], x: boolean): void;
  };
  if (input == null || typeof input.rotatePlans !== 'function'
    || typeof input.flipPlans !== 'function') return;

  const origRotate = input.rotatePlans.bind(input);
  input.rotatePlans = (plans: CanvasPlan[], direction: number) => {
    origRotate(plans, direction);
    // LogicExt.rotateCanvas.get() gate (patch 0058 L623).
    if (!blockRotateCanvasPref.get()) return;
    for (const plan of plans) rotateCanvasPlan(plan, direction);
  };

  const origFlip = input.flipPlans.bind(input);
  input.flipPlans = (plans: CanvasPlan[], x: boolean) => {
    origFlip(plans, x);
    // LogicExt.rotateCanvas.get() gate (patch 0058 L644).
    if (!blockRotateCanvasPref.get()) return;
    for (const plan of plans) flipCanvasPlan(plan, x);
  };
}
