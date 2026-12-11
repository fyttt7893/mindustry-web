/**
 * minimapext.ts — port of the MindustryX minimap enhancements (batch 2).
 *
 * Java source: TinyLake/MindustryX
 *   `patches/client/0031-FC-minimap.patch` — minimap 缩略中显示 玩家名/视野/出生点:
 *   MinimapRenderer.java draws the spawn/wave indicators (drawSpawns) and the
 *   camera view rectangle in the small HUD minimap too (the patch replaces
 *   the two `if(fullView)` gates with unconditional blocks — the vanilla
 *   upstream only draws them in the fullscreen map).
 *
 * Integration (mods-only rule): a runtime wrapper on the public
 * `minimap.drawEntities(x, y, w, h, fullView)` — after the vanilla pass ran,
 * the extras are drawn with the SAME world→element mapping the pass built
 * (getRect + the mapX/mapY formulas from graphics/minimap.ts drawEntities
 * L539-561). The private drawSpawns pass is reused through a structural cast
 * so the spawn indicator visuals stay 1:1 with the vanilla fullscreen map.
 *
 * Deviations (documented):
 *   - The extras draw AFTER the vanilla pass's attack indicators (Java's
 *   statement order is units → fog → spawns → camera bounds → indicators;
 *   the port appends spawns/bounds last — they overlay the attack-indicator
 *   squares, a z-difference only visible where a damaged building coincides
 *   with a spawn marker).
 *   - Player name labels (drawLabel) need net.active() — multiplayer-only,
 *   not ported (same as the vanilla port's minimap).
 *   - The rest of patch 0031 — minimapSize slider, invertMapClick, drag-to-
 *   pan — lives in mindustry/ui/Minimap.java (the port's ui/hud.ts HUD
 *   minimap element), which is outside this mod's file ownership; see the
 *   handover list in the R10 report.
 */
import { Draw, Lines } from '@/game/arc/graphics/batch';
import { Scl, Mathf } from '@/game/arc/util/math';
import { Vars } from '@/game/mindustry/core/vars';
import { world } from '@/game/mindustry/world/world';
import { minimap } from '@/game/mindustry/graphics/minimap';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { Pal } from '@/game/mindustry/entities/effects';
import { minimapExtPref } from './settings';

/** Structural access to the private drawSpawns pass (same file signature). */
interface MinimapInternals {
  drawSpawns(
    mapX: (wx: number) => number,
    mapY: (wy: number) => number,
    sx: number,
    sy: number,
  ): void;
}

/** Installs the drawEntities wrapper (idempotent; pref-gated per call). */
export function initMinimapExt(): void {
  const internal = minimap as unknown as MinimapInternals;
  const orig = minimap.drawEntities.bind(minimap);
  (minimap as unknown as { drawEntities(x: number, y: number, w: number, h: number, fullView: boolean): void })
    .drawEntities = (x: number, y: number, w: number, h: number, fullView: boolean) => {
    orig(x, y, w, h, fullView);
    // patch 0031: the fullView gates become unconditional — but keep the
    // fullscreen map untouched (it already draws these) and honor the toggle
    if (fullView || !minimapExtPref.get()) return;

    const worldW = world.unitWidth();
    const worldH = world.unitHeight();
    if (worldW <= 0 || worldH <= 0) return;

    // the zoomed-view rect + mapping (graphics/minimap.ts drawEntities
    // L539-561 — exact same formulas)
    const r = minimap.getRect();
    const rectX = r.x, rectY = r.y, rectW = r.width, rectH = r.height;
    const ts = Vars.tilesize;
    const mapX = (wx: number): number => Mathf.clamp(x + ((wx + ts / 2 - rectX) / rectW) * w, x, x + w);
    const mapY = (wy: number): number => Mathf.clamp(y + h - ((wy + ts / 2 - rectY) / rectH) * h, y, y + h);
    const sx = w / rectW;
    const sy = h / rectH;

    // patch 0031 (MinimapRenderer.java L238-241): drawSpawns() — the
    // spawn/wave icon + pulsing drop-zone rings, now in the HUD minimap too
    internal.drawSpawns(mapX, mapY, sx, sy);

    // patch 0031 (MinimapRenderer.java L243-250): the camera view rectangle —
    // "draw bounds for camera"; same stroke/color math as the fullView branch
    // of drawEntities (graphics/minimap.ts L623-636)
    const cam = renderer.camera;
    const scaleFactor = rectW / w; // Java: 1 / (w / rect.width)
    Lines.stroke(Scl.sclx(3) * scaleFactor);
    Draw.color(Pal.accent);
    Lines.rect(
      mapX(cam.position.x - cam.width / 2),
      mapY(cam.position.y + cam.height / 2),
      (cam.width / rectW) * w,
      (cam.height / rectH) * h,
    );
    Draw.color();
  };
}
