/**
 * drawf.ts — canonical port of mindustry/graphics/Drawf.java (the subset used
 * by world blocks) + mindustry/graphics/Lod.java.
 *
 * Java sources (v159.7):
 *   mindustry/core/src/mindustry/graphics/Drawf.java
 *   mindustry/core/src/mindustry/graphics/Lod.java
 *
 * This is the SHARED home for these helpers. Previously every block file
 * carried local copies (apply.ts drawfLaser, inputhandler drawLaser,
 * transport2 circles/arrow, defense dashCircle/additive). New code MUST use
 * this module; the locals are legacy (kept to avoid cross-file churn).
 *
 * W12-A3 (power lasers) uses Drawf.laser/circles/square/dashLine/additive;
 * W12-A4 (drill placement) reuses Drawf.dashLine — keep everything GENERIC
 * (no block-specific logic in this file).
 *
 * NOTE Drawf.light: Java queues dynamic lights (renderer.lights); this port
 * has no light renderer, so the hooks are no-ops (same as the older no-op
 * hooks in entities/effects.ts Drawf.light/lightLine).
 */
import { Draw, Fill, Lines } from '@/game/arc/graphics/batch';
import { TextureRegion } from '@/game/arc/graphics/region';
import { Color } from '@/game/arc/graphics/color';
import { Mathf } from '@/game/arc/util/math';
import { Core } from '@/game/core';
import { Vars } from '../core/vars';
import { Pal } from '../entities/effects';
import { Layer } from './layer';
import { renderer } from './renderer';
import type { Block } from '../world/block';
import { findRegion } from '../world/blocks/behavior-bridge'; // W14-A7: canonical region bridge (no cycle: behavior-bridge never imports drawf)

/** Java: mindustry Vars.tilesize (8). */
const tilesize = Vars.tilesize;

// ===========================================================================
// Lod — mindustry/graphics/Lod.java (whole file)
// ===========================================================================

/**
 * Level-of-detail alphas for small geometry. Java updates this every frame
 * (Renderer.java L201 `Lod.update()`); this port recomputes it at each use
 * (Drawf.laser / PowerNodeBuild.setupColor) — identical values at draw time,
 * no renderer call site needed.
 *
 * Java: Lod.java L8-9 thresholds, L19-31 update(). `scale` is
 * graphics.getWidth() / camera.width = pixels per world unit (= camera zoom).
 * At the default zoom (4 px/wu) both alphas are 1; power lasers fade out when
 * zoomed out below 1.4 (alpha1, laser-end caps) / 0.8 (alpha2, whole laser)
 * px per world unit.
 */
export const Lod = {
  // Java: Lod.java L8-9 (private constants, inlined here).
  threshold1: 1.4,
  threshold2: 0.8,
  fade: 0.2,

  disable: false,

  l1: true,
  alpha1: 1,

  l2: true,
  alpha2: 1,

  /** Java Lod.update() (Lod.java L19-31). */
  update(): void {
    if (this.disable) {
      this.l1 = this.l2 = true;
      this.alpha2 = this.alpha1 = 1;
      return;
    }
    // Java: float scale = graphics.getWidth() / camera.width;
    // (uninitialized graphics/camera → division by 0 → +Infinity → alphas 1,
    // which is Java's behavior before the first Renderer.update — kept.)
    const gw = Core.graphics !== null ? Core.graphics.width : 0;
    const camWidth = renderer.camera.width;
    const scale = gw > 0 && camWidth > 0 ? gw / camWidth : Infinity;

    this.alpha1 = Mathf.clamp((scale - this.threshold1) / this.fade);
    this.alpha2 = Mathf.clamp((scale - this.threshold2) / this.fade);
    this.l1 = this.alpha1 >= 1 / 255;
    this.l2 = this.alpha2 >= 1 / 255;
  },
};

// ===========================================================================
// Drawf
// ===========================================================================

/**
 * arc TextureRegion.scl() (TextureRegion.java L311-312): `scale * Draw.scl`.
 * Our TextureRegion has no `scale` field — arc's default is 1 and nothing in
 * vanilla Mindustry sets it on these sprites, so this is Draw.scl unless a
 * region explicitly carries one (mods).
 */
function regionScl(region: TextureRegion): number {
  const scale = (region as { scale?: number }).scale;
  return (scale === undefined ? 1 : scale) * Draw.scl;
}

/** Scratch color for Drawf.square's default bg (Java Tmp.c3, Drawf.java L427). */
const squareBg = new Color();

/**
 * Scratch vertex buffer for Drawf.flameFront (Java Drawf.points — a static
 * FloatSeq reused across calls; Drawf.java L31).
 */
const fanPoints: number[] = [];

/**
 * Java Geometry.d8edge (arc Geometry.java L35-40), used by Drawf.selected —
 * inlined here to keep drawf.ts free of world/tile imports (same approach as
 * blockrenderer.ts L164-170 inlines d4/d8).
 */
const d8edge = [
  { x: 1, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: -1 },
  { x: 1, y: -1 },
];

/** Full laser implementation — Java Drawf.java L521-541. */
function laserImpl(
  line: TextureRegion, start: TextureRegion, end: TextureRegion,
  x: number, y: number, x2: number, y2: number,
  scale: number, light: boolean, useLod: boolean,
): void {
  // Java L522-524:
  const scl = 8 * scale * Draw.scl;
  const rot = Mathf.angleDeg(x2 - x, y2 - y);
  const vx = Mathf.cosDeg(rot) * scl, vy = Mathf.sinDeg(rot) * scl;
  const lod = useLod ? (start.width * scale * regionScl(start) < 10 ? Lod.alpha1 : Lod.alpha2) : 1;
  const a = Draw.getColorAlpha();

  if (a >= 1 / 255) {
    // Java L528-533: laser-end caps (start rotated +180°, end at rot).
    if (lod > 0.0001) {
      Draw.alpha(lod * a);
      Draw.rect(start, x, y, start.width * scale * regionScl(start), start.height * scale * regionScl(start), rot + 180);
      Draw.rect(end, x2, y2, end.width * scale * regionScl(end), end.height * scale * regionScl(end), rot);
      Draw.alpha(a);
    }

    // Java L535-537: textured line (arc Lines.line(region, ..., cap=false) —
    // the region's u axis maps ACROSS the stroke, v axis (48px) is stretched
    // along the segment).
    Lines.stroke(12 * scale);
    Lines.lineRegion(line, x + vx, y + vy, x2 - vx, y2 - vy, false);
    Lines.stroke(1);
  }

  if (light) Drawf.light(x, y, x2, y2);
}

/** Java Drawf.laser overload chain (Drawf.java L501-541). */
export const Drawf = {
  /**
   * Drawf.laser — Java overloads:
   *   laser(line, edge, x, y, x2, y2)                                  L501
   *   laser(line, start, end, x, y, x2, y2)                            L505
   *   laser(line, edge, x, y, x2, y2, scale)                           L509
   *   laser(line, start, end, x, y, x2, y2, scale)                     L513
   *   laser(line, start, end, x, y, x2, y2, scale, light)              L517
   *   laser(line, start, end, x, y, x2, y2, scale, light, useLod)      L521 (impl)
   * A TextureRegion 3rd argument selects the start/end form; numbers do not
   * (Java dispatches on types, we dispatch on typeof).
   */
  laser(
    line: TextureRegion,
    startOrEdge: TextureRegion,
    endOrX: TextureRegion | number,
    xOrY: number, yOrX2: number, x2OrY2: number, y2OrScale?: number,
    scaleOrLight?: number | boolean, lightOrUseLod?: boolean, useLod?: boolean,
  ): void {
    Lod.update();

    if (endOrX instanceof TextureRegion) {
      // (line, start, end, x, y, x2, y2[, scale[, light[, useLod]]])
      const x = xOrY, y = yOrX2, x2 = x2OrY2 as number, y2 = y2OrScale as number;
      const scale = typeof scaleOrLight === 'number' ? scaleOrLight : 1;
      const light = typeof scaleOrLight === 'number' ? (lightOrUseLod ?? true) : true;
      laserImpl(line, startOrEdge, endOrX, x, y, x2, y2, scale, light, useLod ?? true);
    } else {
      // (line, edge, x, y, x2, y2[, scale]) — edge caps both ends
      const x = endOrX, y = xOrY, x2 = yOrX2, y2 = x2OrY2 as number;
      const scale = y2OrScale ?? 1;
      laserImpl(line, startOrEdge, startOrEdge, x, y, x2, y2, scale, true, true);
    }
  },

  /**
   * Drawf.light(x, y, x2, y2) — Java Drawf.java L320-323:
   * `renderer.lights.line(x, y, x2, y2, 30, Color.orange, 0.3f)`.
   * No-op: this port has no dynamic light renderer (Java guards on
   * `renderer == null` too — headless).
   */
  light(_x: number, _y: number, _x2: number, _y2: number): void { /* no lights renderer */ },

  /**
   * Drawf.dashLine(color, x, y, x2, y2[, segments]) — Java Drawf.java
   * L223-234. Two passes: 3px gray (at color.a) then 1px color. Default
   * segments (L224): `(int)(Math.max(Math.abs(x - x2), Math.abs(y - y2)) / tilesize * 2)`.
   */
  dashLine(color: Color, x: number, y: number, x2: number, y2: number, segments?: number): void {
    const seg = segments ?? Math.trunc(Math.max(Math.abs(x - x2), Math.abs(y - y2)) / tilesize * 2);
    Lines.stroke(3);
    Draw.color(Pal.gray, color.a);
    Lines.dashLine(x, y, x2, y2, seg);
    Lines.stroke(1, color);
    Lines.dashLine(x, y, x2, y2, seg);
    Draw.reset();
  },

  /**
   * Drawf.dashLineDst — Java Drawf.java L219-221:
   * segments = `(int)(Mathf.dst(x, y, x2, y2) / tilesize * 1.6f)`.
   */
  dashLineDst(color: Color, x: number, y: number, x2: number, y2: number): void {
    Drawf.dashLine(color, x, y, x2, y2, Math.trunc(Mathf.dst(x, y, x2, y2) / tilesize * 1.6));
  },

  /**
   * Placement-ghost region — Java Block.getPlanRegion (Block.java L881-883):
   * `return fullIcon;`, where fullIcon is the UnlockableContent.loadIcon chain
   * (UnlockableContent.java L108-118), resolved ONCE at load:
   * `find(fullOverride, find("block-<name>-full", find("<name>-full",
   * find(name, find("block-<name>", find(name + "1"))))))`. The port resolves
   * that same chain lazily-once in Block.icon() (block.ts — W14-A7d), so this
   * is the thin cached lookup: beam-node/beam-tower/power-node family/
   * walls/junction/router fall back to their bare region names (the extracted
   * sprites.aatls ships "-full" regions only for the 256 multi-drawer blocks);
   * conveyor/duct/sorter/scrap-wall etc. keep their composed
   * `block-<name>-full`. Without the chain the ghost silently disappears for
   * every block without a "-full" atlas region (W14-A7: "beam node shows no
   * preview while placing"). (graphene-press / reinforced-junction /
   * reinforced-duct-router have NO regions at all in the extracted atlas — a
   * separate atlas-extraction gap, not fixable here.)
   */
  planRegion(block: Block): TextureRegion | null {
    return findRegion(block.icon());
  },

  /**
   * Drawf.liquid — Java Drawf.java L384-396 (the L391-396 no-rotation
   * overload is the common form; the L384-389 rotation form funnels to the
   * same body with a rotation). Liquid fill in a block's `-liquid` region.
   */
  liquid(region: TextureRegion, x: number, y: number, alpha: number, color: Color, rotation = 0): void {
    if (alpha < 1 / 255) return;
    Draw.color(color, alpha * color.a);
    Draw.rect(region, x, y, rotation);
    Draw.color();
  },

  /**
   * Drawf.shadow(TextureRegion, x, y, rotation) — Java Drawf.java L366-370:
   * the region tinted Pal.shadow (rgba 0,0,0,0.22 — Pal.java L63), used for
   * turret/unit drop shadows.
   */
  shadow(region: TextureRegion, x: number, y: number, rotation = 0): void {
    Draw.color(Pal.shadow);
    Draw.rect(region, x, y, rotation);
    Draw.color();
  },

  /**
   * Drawf.flameFront — Java Drawf.java L103-124: the half-ellipse "flame
   * front" fan used by ContinuousLaserBulletType (meltdown beam caps).
   * Right-side half arc from −90° to 90°: local X = cos(rot)/width·length
   * (semi-axis `length` along the beam), local Y = sin(rot)·width (semi-axis
   * `width` across), each point rotated by `rotation` radians and offset by
   * (x, y) — Drawf.point (L126-130) via Vec2.rotateRadExact.
   *
   * `divisions = Mathf.round(divisions, 2) + 1` (L105): arc round(value, step)
   * is TRUNCATING — (int)(value/step)*step (Mathf.java L508-510), not nearest.
   *
   * Fill.poly(float[], int) (arc Fill.java L232-243) decomposes the fan into
   * quads (v0, p_i, p_i+1, p_i+2) — triangle coverage identical to a plain
   * fan (p0, p_j, p_j+1), drawn here with Fill.tri (returns early for < 3
   * points like Java `length < 2*3`).
   */
  flameFront(x: number, y: number, divisions: number, rotation: number, length: number, width: number): void {
    const div = Math.trunc(divisions / 2) * 2 + 1;
    const rad = rotation * Mathf.radiansDeg; // arc degRad = π/180 (port name radiansDeg)
    const c = Math.cos(rad), s = Math.sin(rad);
    fanPoints.length = 0;

    // right side; half arc beginning at -90 (270) and ending at 90
    for (let i = 0; i <= div; i++) {
      const rot = -90 + (180 * i) / div;
      // Tmp.v1.trnsExact(rot, width) → (cosDeg(rot)·width, sinDeg(rot)·width)
      const vx = Mathf.cosDeg(rot) * width;
      const vy = Mathf.sinDeg(rot) * width;
      // point((v1.x)/width·length, v1.y, x, y, rotation)
      const lx = (vx / width) * length;
      fanPoints.push(lx * c - vy * s + x, lx * s + vy * c + y);
    }

    const n = fanPoints.length / 2;
    if (n < 3) return;
    for (let i = 1; i + 1 < n; i++) {
      Fill.tri(fanPoints[0], fanPoints[1], fanPoints[i * 2], fanPoints[i * 2 + 1], fanPoints[i * 2 + 2], fanPoints[i * 2 + 3]);
    }
  },

  /**
   * Drawf.dashCircle — Java Drawf.java L398-403: 3px Pal.gray dashed ring +
   * 1px `color` dashed ring (turret range previews, BaseTurret.drawPlace).
   */
  dashCircle(x: number, y: number, rad: number, color: Color): void {
    Lines.stroke(3, Pal.gray);
    Lines.dashCircle(x, y, rad);
    Lines.stroke(1, color);
    Lines.dashCircle(x, y, rad);
    Draw.reset();
  },

  /**
   * Drawf.circles — Java Drawf.java L406-416: 3px Pal.gray ring + 1px
   * `color` ring (default Pal.accent).
   */
  circles(x: number, y: number, rad: number, color: Color = Pal.accent): void {
    Lines.stroke(3, Pal.gray);
    Lines.circle(x, y, rad);
    Lines.stroke(1, color);
    Lines.circle(x, y, rad);
    Draw.reset();
  },

  /**
   * Drawf.square — Java Drawf.java L426-440 (+ the L418-428 default chain:
   * square(x,y,r) → rotation 45, Pal.accent; square(x,y,r,color) → rotation
   * 45). Draws a 3*scaling bg square at radius+1*scaling then a 1*scaling
   * color square at the same radius. `bgColor` defaults to
   * `Pal.gray.cpy().a(color.a)` (Java L427: `Pal.gray.write(Tmp.c3).a(color.a)`).
   */
  square(
    x: number, y: number, radius: number,
    rotationOrColor: number | Color = 45,
    color: Color = Pal.accent,
    bgColor?: Color,
    scaling = 1,
  ): void {
    let rotation: number;
    let col: Color;
    if (rotationOrColor instanceof Color) {
      // Java square(x, y, radius, Color) → rotation 45 (L421-423).
      rotation = 45;
      col = rotationOrColor;
    } else {
      rotation = rotationOrColor;
      col = color;
    }
    // Java L427: bgColor default `Pal.gray.write(Tmp.c3).a(color.a)` — scratch color.
    const bg = bgColor ?? squareBg.setc(Pal.gray).aof(col.a);

    // Java uses Lines.square(x, y, rad, rot) = arc rotated-square outline.
    Lines.stroke(3 * scaling, bg);
    Lines.squareRot(x, y, radius + 1 * scaling, rotation);
    Lines.stroke(1 * scaling, col);
    Lines.squareRot(x, y, radius + 1 * scaling, rotation);
    Draw.reset();
  },

  /**
   * Drawf.selected — Java Drawf.java L338-348: the four corner sprites of
   * "block-select", one per d8edge direction (i*90° rotations, offset
   * −max(size−1,0)/2·tilesize per axis). The L330-336 Building/Tile
   * overloads are one-line unwraps of this form.
   */
  selected(x: number, y: number, block: Block, color: Color): void {
    Draw.color(color);
    for (let i = 0; i < 4; i++) {
      const p = d8edge[i];
      const offset = -(Math.max(block.size - 1, 0) / 2) * tilesize;
      Draw.rect('block-select',
        x * tilesize + block.offset + offset * p.x,
        y * tilesize + block.offset + offset * p.y, i * 90);
    }
    Draw.reset();
  },

  /**
   * Drawf.spinSprite — Java Drawf.java L605-613: draws a (rotationally
   * symmetric) sprite such that its lighting stays correct while rotating —
   * two passes: the sprite at r=mod(r,90), then at r−90 with alpha r/90
   * cross-faded with the current draw alpha. Used by every drill/water-
   * extractor rotator (Drill.drawSpinSprite default true).
   */
  spinSprite(region: TextureRegion, x: number, y: number, r: number): void {
    const a = Draw.getColorAlpha();
    r = Mathf.mod(r, 90);
    Draw.rect(region, x, y, r);
    Draw.alpha((r / 90) * a);
    Draw.rect(region, x, y, r - 90);
    Draw.alpha(a);
  },

  /**
   * Drawf.additive — Java Drawf.java L160-192 (the (region, color, x, y)
   * overload chain funnels into L183-192): additive-blended region draw at
   * `layer` with `Draw.color(color, alpha * color.a)`, restoring z + blend.
   * arc Blending.additive (Blending.java L8) = (Gl.srcAlpha, Gl.one,
   * Gl.one, Gl.oneMinusSrcAlpha) — the RGB factors are (SRC_ALPHA, ONE) and
   * the ALPHA-channel factors are (ONE, ONE_MINUS_SRC_ALPHA); all four are
   * passed explicitly (Batch.setBlendFunc defaults srcAlpha/dstAlpha to
   * src/dst, which would NOT match arc).
   */
  additive(region: TextureRegion, color: Color, x: number, y: number, rotation = 0, layer: number = Layer.blockAdditive): void {
    if (Draw.batch === null) return;
    const pz = Draw.z();
    Draw.z(layer);
    Draw.color(color, color.a);
    Draw.batch.setBlendFunc(0x0302, 0x0001, 0x0001, 0x0303);
    Draw.rect(region, x, y, rotation);
    Draw.batch.blend();
    Draw.color();
    Draw.z(pz);
  },
};
