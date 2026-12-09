/**
 * drawparts.ts — port of mindustry.entities.part.* (v159.7 @ c9686eb5):
 *   mindustry/core/src/mindustry/entities/part/DrawPart.java   (PartParams,
 *     PartMove, PartProgress + CompatFix combinators, base class)
 *   mindustry/core/src/mindustry/entities/part/RegionPart.java (the big one)
 *   mindustry/core/src/mindustry/entities/part/FlarePart.java
 *   mindustry/core/src/mindustry/entities/part/HoverPart.java
 *   mindustry/core/src/mindustry/entities/part/ShapePart.java
 * plus the two CALL SITES that drive parts on units:
 *   mindustry/core/src/mindustry/type/Weapon.java   draw() L232-244 (under
 *     parts, before the weapon sprite) + L271-281 (over parts, after heat)
 *   mindustry/core/src/mindustry/type/UnitType.java draw() L1558-1576
 *     (unit-level parts, after shields; Scaled life for missiles L1569-1571)
 * — see graphics/unitrenderer.ts for the wiring.
 *
 * There is NO WeaponPart class in v159.7: weapon barrels/greebles are plain
 * DrawParts attached to `Weapon.parts`, and `DrawPart.weaponIndex` selects
 * which mount a UNIT-level part reads its reload/warmup/heat/recoil from.
 * Legs (LegPart/DrawPart in UnitType.drawLegs) and TentaclePart are NOT part
 * of this file (later waves).
 *
 * ─── z-sorting emulation (important) ─────────────────────────────────────────
 * Java renders the whole frame through a z-SORTED batch (Draw.sort(true)):
 * sprites are reordered globally by z, stable per equal z. In particular
 * RegionPart's heat glow is drawn at `Draw.z() + heatLayerOffset` (default +1,
 * RegionPart.java L146), which sorts ABOVE every same-layer unit body drawn in
 * the rest of the frame — not just above this unit's own sprite. This port's
 * batch is immediate-mode, so drawparts queues those heat glows
 * (queueHeatGlow) and the unit renderer flushes them at the END of each unit
 * pass (flushHeatGlows, stable-sorted by z) — same visual order as Java:
 *   ground pass  → bodies (60..61) → heat glows (61..62) → bullets (100)…
 *   flying pass  → bodies (115)    → heat glows (116)    → …
 *
 * ─── deviations (documented) ─────────────────────────────────────────────────
 *  - Drawf.light (RegionPart.heatLight) is a no-op: the port has no light
 *    renderer yet (port-wide deviation, see effects.ts Drawf.light).
 *  - RegionPart.getOutlines (sprite outline generation at pack time) is not
 *    ported — the release atlas already contains -outline regions.
 *  - arc's sin/cos lookup tables are replaced with exact Math.sin/cos
 *    (table precision is ~1e-4 rad; visually identical).
 *  - PartProgress is a plain function type; Java's default-method chaining is
 *    emulated by the fluent `pp(...)` builder (all CompatFix combinators).
 */
import { Draw, Fill, Lines } from '@/game/arc/graphics/batch';
import type { AtlasRegion } from '@/game/arc/graphics/region';
import { Color } from '@/game/arc/graphics/color';
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Core } from '@/game/core';
import { Pal } from '../entities/bullets';
import { Drawf, Interp } from '../entities/effects';
import { Layer } from './layer';

export { Interp };

// ---------------------------------------------------------------------------
// PartParams (DrawPart.java L25-51)
// ---------------------------------------------------------------------------

/** Parameters for drawing a part in draw() (Java DrawPart.PartParams). */
export class PartParams {
  warmup = 0;
  reload = 0;
  smoothReload = 0;
  heat = 0;
  recoil = 0;
  life = 0;
  charge = 0;
  x = 0;
  y = 0;
  rotation = 0;
  sideOverride = -1;
  sideMultiplier = 1;

  /** Java PartParams.set(...) — also resets sideOverride/-life/sideMultiplier. */
  set(
    warmup: number, reload: number, smoothReload: number, heat: number,
    recoil: number, charge: number, x: number, y: number, rotation: number,
  ): this {
    this.warmup = warmup;
    this.reload = reload;
    this.heat = heat;
    this.recoil = recoil;
    this.smoothReload = smoothReload;
    this.charge = charge;
    this.x = x;
    this.y = y;
    this.rotation = rotation;
    this.sideOverride = -1;
    this.life = 0;
    this.sideMultiplier = 1;
    return this;
  }

  /** Java PartParams.setRecoil. */
  setRecoil(recoil: number): this {
    this.recoil = recoil;
    return this;
  }
}

/** The single shared params instance (Java DrawPart.params static). */
export const partParams = new PartParams();

// ---------------------------------------------------------------------------
// PartProgress (DrawPart.java L73-284) — named progresses + CompatFix chain
// ---------------------------------------------------------------------------

/** Java PartProgress: a function of the draw params. */
export type PartProgress = (p: PartParams) => number;

/** Named base progresses (DrawPart.java L75-90). */
export const PartProgress = {
  /** Reload of the weapon - 1 right after shooting, 0 when ready to fire. */
  reload: ((p: PartParams) => p.reload) as PartProgress,
  /** Reload, but smoothed out, so there is no sudden jump between 0-1. */
  smoothReload: ((p: PartParams) => p.smoothReload) as PartProgress,
  /** Weapon warmup, 0 when not firing, 1 when actively shooting. */
  warmup: ((p: PartParams) => p.warmup) as PartProgress,
  /** Weapon charge, 0 when beginning to charge, 1 when finished. */
  charge: ((p: PartParams) => p.charge) as PartProgress,
  /** Weapon recoil with no curve applied. */
  recoil: ((p: PartParams) => p.recoil) as PartProgress,
  /** Weapon heat, 1 when just fired, 0 when it has cooled down. */
  heat: ((p: PartParams) => p.heat) as PartProgress,
  /** Lifetime fraction, 0 to 1. Only for missiles. */
  life: ((p: PartParams) => p.life) as PartProgress,
  /** Current unscaled value of Time.time. */
  time: (() => Time.time) as PartProgress,
};

/** PartProgress.constant(value) (DrawPart.java L94-96). */
export function ppConstant(value: number): PartProgress {
  return () => value;
}

/** PartParams getClamp(p, clamp) — clamp AFTER evaluating (L98-104). */
function getClamp(progress: PartProgress, p: PartParams, clamp: boolean): number {
  return clamp ? Mathf.clamp(progress(p), 0, 1) : progress(p);
}

/**
 * Fluent chain over PartProgress — mirrors Java's default methods
 * (`progress.delay(0.3f).blend(PartProgress.reload, 0.3f)`), all of which
 * delegate to the static CompatFix helpers (DrawPart.java L196-284).
 * `.out` unwraps the plain function for the `progress`/`heatProgress` fields.
 */
export class PartProgressChain {
  constructor(readonly out: PartProgress) {}

  /** inv() — 1 - self (CompatFix.inv L198). */
  inv(): PartProgressChain { return new PartProgressChain((p) => 1 - this.out(p)); }
  /** slope() — Mathf.slope(self) = 1 - |v - 0.5|·2 (L202 + arc Mathf.java L594). */
  slope(): PartProgressChain { return new PartProgressChain((p) => 1 - Math.abs(this.out(p) - 0.5) * 2); }
  /** clamp() — Mathf.clamp(self, 0, 1) (L206). */
  clamp(): PartProgressChain { return new PartProgressChain((p) => Mathf.clamp(this.out(p), 0, 1)); }
  /** add(amount) / add(other) (L210-215). */
  add(amount: number | PartProgress): PartProgressChain {
    return typeof amount === 'number'
      ? new PartProgressChain((p) => this.out(p) + amount)
      : new PartProgressChain((p) => this.out(p) + amount(p));
  }
  /** delay(amount) — (self - amount) / (1 - amount) (L218). */
  delay(amount: number): PartProgressChain {
    return new PartProgressChain((p) => (this.out(p) - amount) / (1 - amount));
  }
  /** curve(offset, duration) — (self - offset) / duration, NO clamping (L222). */
  curve(offset: number, duration: number): PartProgressChain {
    return new PartProgressChain((p) => (this.out(p) - offset) / duration);
  }
  /** sustain(offset, grow, sustain) (L226-231). */
  sustain(offset: number, grow: number, sustain: number): PartProgressChain {
    return new PartProgressChain((p) => {
      const val = this.out(p) - offset;
      return Math.min(Math.max(val, 0) / grow, (grow + sustain + grow - val) / grow);
    });
  }
  /** shorten(amount) — self / (1 - amount) (L233). */
  shorten(amount: number): PartProgressChain {
    return new PartProgressChain((p) => this.out(p) / (1 - amount));
  }
  /** compress(start, end) — Mathf.curve(self, start, end), arc linear ramp (L237 + arc Mathf.java L608). */
  compress(start: number, end: number): PartProgressChain {
    return new PartProgressChain((p) => {
      const f = this.out(p);
      if (f < start) return 0;
      if (f > end) return 1;
      return (f - start) / (end - start);
    });
  }
  /** blend(other, amount) — Mathf.lerp(self, other, amount) (L242). */
  blend(other: PartProgress, amount: number): PartProgressChain {
    return new PartProgressChain((p) => Mathf.lerp(this.out(p), other(p), amount));
  }
  /** mul(other) / mul(amount) (L245-250). */
  mul(amount: number | PartProgress): PartProgressChain {
    return typeof amount === 'number'
      ? new PartProgressChain((p) => this.out(p) * amount)
      : new PartProgressChain((p) => this.out(p) * amount(p));
  }
  /** min(other) (L253). */
  min(other: PartProgress): PartProgressChain {
    return new PartProgressChain((p) => Math.min(this.out(p), other(p)));
  }
  /** sin(offset, scl, mag) — self + sin((Time.time + offset)/scl)·mag (L257 + arc Mathf L90). */
  sin(offset: number, scl: number, mag: number): PartProgressChain {
    return new PartProgressChain((p) => this.out(p) + Math.sin((Time.time + offset) / scl) * mag);
  }
  /** absin(scl, mag) — self + arc Mathf.absin(Time.time, scl, mag) (L265 + arc Mathf L78). */
  absin(scl: number, mag: number): PartProgressChain {
    return new PartProgressChain((p) => this.out(p) + (Math.sin(Time.time / (scl * 2)) * mag + mag) / 2);
  }
  /** mod(amount) — Mathf.mod(self, amount) (L269). */
  mod(amount: number): PartProgressChain {
    return new PartProgressChain((p) => Mathf.mod(this.out(p), amount));
  }
  /** loop(time) — Mathf.mod(self/time, 1) (L273). */
  loop(time: number): PartProgressChain {
    return new PartProgressChain((p) => Mathf.mod(this.out(p) / time, 1));
  }
  /** curve(interp) — interp.apply(self) (L281). */
  curveInterp(interp: (a: number) => number): PartProgressChain {
    return new PartProgressChain((p) => interp(this.out(p)));
  }
}

/** Start a PartProgress chain: `pp(PartProgress.warmup).delay(0.3).out`. */
export function pp(progress: PartProgress): PartProgressChain {
  return new PartProgressChain(progress);
}

/** arc Mathf.absin(in, scl, mag) — (sin(in/(scl·2))·mag + mag)/2 (arc Mathf.java L78-80).
 *  Used by the custom lambdas in UnitTypes (e.g. anthicus blade heatProgress). */
export function arcAbsin(input: number, scl: number, mag: number): number {
  return (Math.sin(input / (scl * 2)) * mag + mag) / 2;
}

// ---------------------------------------------------------------------------
// PartMove (DrawPart.java L53-71)
// ---------------------------------------------------------------------------

/** Java DrawPart.PartMove — a move/rotate/grow offset driven by a progress. */
export class PartMove {
  constructor(
    public progress: PartProgress = PartProgress.warmup,
    public x = 0, public y = 0,
    public gx = 0, public gy = 0,
    public rot = 0,
  ) {}
}

// ---------------------------------------------------------------------------
// DrawPart base (DrawPart.java L8-22)
// ---------------------------------------------------------------------------

/** Blending modes used by parts (arc Blending.java L5-8). */
export type PartBlending = 'normal' | 'additive';

export abstract class DrawPart {
  /** If true, turret shading is used. Set up by the block drawer (D3), NOT units. */
  turretShading = false;
  /** If true, the layer is overridden to be under the weapon/turret itself. */
  under = false;
  /** For units, this is the index of the weapon this part gets its progress for. */
  weaponIndex = 0;
  /** Which recoil counter to use. < 0 to use base recoil. */
  recoilIndex = -1;

  abstract draw(params: PartParams): void;
  load(_name: string): void {}

  /** Web-port lazy load: the port resolves atlas regions at first draw, not in
   *  a content load phase (Java UnitType.load → part.load(name) L1147-1149 /
   *  Weapon.load → part.load(name) L574-577). */
  private loadedOnce = false;
  loadOnce(name: string): void {
    if (this.loadedOnce) return;
    this.loadedOnce = true;
    this.load(name);
  }
}

// ---------------------------------------------------------------------------
// Heat glow queue (Java z-sorted batch emulation — see module header)
// ---------------------------------------------------------------------------

interface HeatGlowEntry { z: number; seq: number; run: () => void; }
const heatGlowQueue: HeatGlowEntry[] = [];
let heatGlowSeq = 0;

/** Queue a Drawf.additive heat-glow draw at `z` (flushed by the unit renderer). */
function queueHeatGlow(z: number, run: () => void): void {
  heatGlowQueue.push({ z, seq: heatGlowSeq++, run });
}

/** Flush queued heat glows in stable z order (Java's globally sorted batch). */
export function flushHeatGlows(): void {
  if (heatGlowQueue.length === 0) return;
  heatGlowQueue.sort((a, b) => a.z - b.z || a.seq - b.seq);
  const pz = Draw.z();
  for (let i = 0; i < heatGlowQueue.length; i++) heatGlowQueue[i].run();
  heatGlowQueue.length = 0;
  Draw.z(pz);
}

/**
 * Flush only the queued heat glows with z < upTo (stable z order), keeping
 * the rest for the later full flushes. The renderer calls this at the
 * Layer.groundUnit boundary: turret PART heat glows are queued during the
 * blocks pass at turretHeatLayer 50.1 (or 49.8 — smite/malign spines) and
 * must draw UNDER ground units (Layer.groundUnit=60) and unit shadows (59)
 * like Java's sorted batch, instead of after the whole ground-unit pass
 * (W13-A2 P4).
 */
export function flushHeatGlowsBelow(upTo: number): void {
  if (heatGlowQueue.length === 0) return;
  let any = false;
  for (let i = 0; i < heatGlowQueue.length; i++) any ||= heatGlowQueue[i].z < upTo;
  if (!any) return;
  const run: HeatGlowEntry[] = [];
  const keep: HeatGlowEntry[] = [];
  for (const e of heatGlowQueue) (e.z < upTo ? run : keep).push(e);
  run.sort((a, b) => a.z - b.z || a.seq - b.seq);
  const pz = Draw.z();
  for (let i = 0; i < run.length; i++) run[i].run();
  heatGlowQueue.length = 0;
  for (let i = 0; i < keep.length; i++) heatGlowQueue.push(keep[i]);
  Draw.z(pz);
}

/** GL enums for arc Blending.additive (SRC_ALPHA, ONE, ONE, ONE_MINUS_SRC_ALPHA). */
const GL_SRC_ALPHA = 0x0302, GL_ONE = 0x0001, GL_ONE_MINUS_SRC_ALPHA = 0x0303;

/**
 * Drawf.additive(region, color, alpha, x, y, rotation, layer, originX, originY)
 * (Drawf.java L194-203) — additive-blended region at an explicit layer.
 * The z is queued (see module header): the draw itself runs at flush time.
 */
function drawfAdditive(
  region: AtlasRegion, color: Color, alpha: number,
  x: number, y: number, rotation: number, layer: number,
  originX: number, originY: number,
): void {
  const pz = Draw.z();
  const w = region.width * Draw.scl * Draw.xscl, h = region.height * Draw.scl * Draw.yscl;
  const ox = w / 2 + originX * Draw.scl * Draw.xscl;
  const oy = h / 2 + originY * Draw.scl * Draw.yscl;
  // capture the color now — later draws mutate shared Color instances
  const cr = color.r, cg = color.g, cb = color.b, ca = alpha * color.a;
  queueHeatGlow(layer, () => {
    Draw.z(layer);
    Draw.color(cr, cg, cb, ca);
    Draw.batch!.setBlendFunc(GL_SRC_ALPHA, GL_ONE, GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
    Draw.rect(region, x, y, w, h, ox, oy, rotation);
    Draw.batch!.blend();
    Draw.color();
    Draw.z(pz);
  });
}

// shared temps (Java Tmp.v1/Tmp.c1; Tmp.v2's rotation is inlined in RegionPart)
const tmpV1 = { x: 0, y: 0 };
const tmpC1 = new Color();

/** Vec2.rotateRadExact — exact-trig CCW rotation by radians (arc Vec2.java L486). */
function rotateRad(x: number, y: number, radians: number): void {
  const cos = Math.cos(radians), sin = Math.sin(radians);
  const nx = x * cos - y * sin;
  const ny = x * sin + y * cos;
  tmpV1.x = nx; tmpV1.y = ny;
}

// ---------------------------------------------------------------------------
// RegionPart (RegionPart.java)
// ---------------------------------------------------------------------------

/** Java RegionPart — region-driven part with mirror/move/heat/children. */
export class RegionPart extends DrawPart {
  /** Java RegionPart.childParam — a PER-INSTANCE params object for children
   *  (must NOT be the shared DrawPart.params, which the weapon/unit passes
   *  keep re-reading between parts). */
  private childParam = new PartParams();

  /** Appended to unit/weapon/block name and drawn. */
  suffix = '';
  /** Overrides suffix if set. */
  name: string | null = null;
  heat: AtlasRegion | null = null;
  light: AtlasRegion | null = null;
  regions: (AtlasRegion | null)[] = [];
  outlines: (AtlasRegion | null)[] = [];

  /** If true, parts are mirrored across the turret. Requires -1 and -2 regions. */
  mirror = false;
  /** If true, an outline is drawn under the part. */
  outline = true;
  /** If true, this part has an outline created 'in-place'. Currently vanilla only, do not use this! */
  replaceOutline = false;
  /** If true, the base + outline regions are drawn. Set to false for heat-only regions. */
  drawRegion = true;
  /** If true, the heat region produces light. */
  heatLight = false;
  /** Whether to clamp progress to (0-1). */
  clampProgress = true;
  /** Progress function for determining position/rotation. */
  progress: PartProgress = PartProgress.warmup;
  /** Progress function for scaling. */
  growProgress: PartProgress = PartProgress.warmup;
  /** Progress function for heat alpha. */
  heatProgress: PartProgress = PartProgress.heat;
  blending: PartBlending = 'normal';
  layer = -1;
  layerOffset = 0;
  heatLayerOffset = 1;
  /** Java float field (RegionPart.java L41) — smite/malign spines override it
   *  with Layer.turret - 0.2f (Blocks.java L5878/L5894/L6228). */
  turretHeatLayer: number = Layer.turretHeat;
  outlineLayerOffset = -0.001;
  // note that origin DOES NOT AFFECT child parts
  x = 0; y = 0; xScl = 1; yScl = 1; rotation = 0; originX = 0; originY = 0;
  moveX = 0; moveY = 0; growX = 0; growY = 0; moveRot = 0;
  heatLightOpacity = 0.3;
  color: Color | null = null;
  colorTo: Color | null = null;
  mixColor: Color | null = null;
  mixColorTo: Color | null = null;
  heatColor: Color = Pal.turretHeat.cpy();
  children: DrawPart[] = [];
  moves: PartMove[] = [];

  /** Java RegionPart(String region) — suffix only. */
  constructor(suffix = '') { super(); this.suffix = suffix; }

  /** Java RegionPart(region, blending, color) — outline = false. */
  static colored(suffix: string, blending: PartBlending, color: Color): RegionPart {
    const part = new RegionPart(suffix);
    part.blending = blending;
    part.color = color;
    part.outline = false;
    return part;
  }

  override draw(params: PartParams): void {
    // Java: RegionPart.java L67-177
    const z = Draw.z();
    if (this.layer > 0) Draw.z(this.layer);
    // TODO 'under' should not be special cased like this... (Java comment L70)
    if (this.under && this.turretShading) Draw.z(z - 0.0001);
    Draw.z(Draw.z() + this.layerOffset);

    const prevZ = Draw.z();
    const prog = getClamp(this.progress, params, this.clampProgress);
    const sclProg = getClamp(this.growProgress, params, this.clampProgress);
    let mx = this.moveX * prog, my = this.moveY * prog,
      mr = this.moveRot * prog + this.rotation,
      gx = this.growX * sclProg, gy = this.growY * sclProg;

    if (this.moves.length > 0) {
      for (let i = 0; i < this.moves.length; i++) {
        const move = this.moves[i];
        const p = getClamp(move.progress, params, this.clampProgress);
        mx += move.x * p;
        my += move.y * p;
        mr += move.rot * p;
        gx += move.gx * p;
        gy += move.gy * p;
      }
    }

    const len = this.mirror && params.sideOverride === -1 ? 2 : 1;
    const preXscl = Draw.xscl, preYscl = Draw.yscl;
    Draw.xscl *= this.xScl + gx;
    Draw.yscl *= this.yScl + gy;
    const prevMixCol = Draw.getMixColorPacked(), prevCol = Draw.getColorPacked();

    for (let s = 0; s < len; s++) {
      // use specific side if necessary
      const i = params.sideOverride === -1 ? s : params.sideOverride;

      // can be null
      const region = this.drawRegion && this.regions.length > 0
        ? this.regions[Math.min(i, this.regions.length - 1)] : null;
      const sign = (i === 0 ? 1 : -1) * params.sideMultiplier;
      rotateRad((this.x + mx) * sign, this.y + my, (params.rotation - 90) * Mathf.radiansDeg);

      Draw.xscl *= sign;

      if (this.originX !== 0 || this.originY !== 0) {
        // correct for offset caused by origin shift (L108-111)
        const ocos = Math.cos((params.rotation - 90) * Mathf.radiansDeg);
        const osin = Math.sin((params.rotation - 90) * Mathf.radiansDeg);
        const vx = -this.originX * Draw.xscl, vy = -this.originY * Draw.yscl;
        // Tmp.v2.set(vx, vy).rotate(deg) → then .add(originX*xscl, originY*yscl)
        const rx2 = vx * ocos - vy * osin + this.originX * Draw.xscl;
        const ry2 = vx * osin + vy * ocos + this.originY * Draw.yscl;
        tmpV1.x -= rx2;
        tmpV1.y -= ry2;
      }

      const rx = params.x + tmpV1.x;
      const ry = params.y + tmpV1.y;
      const rot = mr * sign + params.rotation - 90;

      if (this.outline && this.drawRegion) {
        Draw.z(prevZ + this.outlineLayerOffset);
        const outlineRegion = this.outlines[Math.min(i, this.regions.length - 1)];
        if (outlineRegion != null) this.rect(outlineRegion, rx, ry, rot);
        Draw.z(prevZ);
      }

      if (this.drawRegion && region != null) {
        if (this.color != null && this.colorTo != null) {
          Draw.colorLerp(this.color, this.colorTo, prog);
        } else if (this.color != null) {
          Draw.color(this.color);
        }

        if (this.mixColor != null && this.mixColorTo != null) {
          Draw.mixcolLerp(this.mixColor, this.mixColorTo, prog);
        } else if (this.mixColor != null) {
          Draw.mixcol(this.mixColor, this.mixColor.a);
        }

        if (this.blending === 'additive') {
          Draw.batch!.setBlendFunc(GL_SRC_ALPHA, GL_ONE, GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
        } else {
          Draw.batch!.blend();
        }
        this.rect(region, rx, ry, rot);
        Draw.batch!.blend();
        if (this.color != null) Draw.color();
      }

      if (this.heat != null) {
        const hprog = getClamp(this.heatProgress, params, this.clampProgress);
        tmpC1.setc(this.heatColor).aof(hprog * this.heatColor.a);
        drawfAdditive(this.heat, tmpC1, 1, rx, ry, rot,
          this.turretShading ? this.turretHeatLayer : Draw.z() + this.heatLayerOffset,
          this.originX, this.originY);
        // Java: if (heatLight) Drawf.light(rx, ry, light.found() ? light : heat,
        //   rot, Tmp.c1, heatLightOpacity * hprog); — light renderer not ported.
      }

      Draw.xscl *= sign;
    }

    Draw.batch!.setPackedColor(prevCol);
    Draw.batch!.setPackedMixColor(prevMixCol);

    Draw.z(z);

    // draw child, if applicable - only at the end (L158-174)
    if (this.children.length > 0) {
      for (let s = 0; s < len; s++) {
        const i = (params.sideOverride === -1 ? s : params.sideOverride);
        const sign = (i === 1 ? -1 : 1) * params.sideMultiplier;
        rotateRad((this.x + mx) * sign, this.y + my, (params.rotation - 90) * Mathf.radiansDeg);

        this.childParam.set(params.warmup, params.reload, params.smoothReload, params.heat,
          params.recoil, params.charge, params.x + tmpV1.x, params.y + tmpV1.y, mr * sign + params.rotation);
        this.childParam.sideMultiplier = params.sideMultiplier;
        this.childParam.life = params.life;
        this.childParam.sideOverride = i;
        for (const child of this.children) {
          child.draw(this.childParam);
        }
      }
    }

    Draw.xscl = preXscl;
    Draw.yscl = preYscl;
  }

  /** Java RegionPart.rect (L179-182) — region sized by Draw.xscl/yscl, rotated
   *  about w/2 + originX·xscl. */
  private rect(region: AtlasRegion, x: number, y: number, rotation: number): void {
    const w = region.width * Draw.scl * Draw.xscl, h = region.height * Draw.scl * Draw.yscl;
    Draw.rect(region, x, y, w, h, w / 2 + this.originX * Draw.xscl, h / 2 + this.originY * Draw.yscl, rotation);
  }

  override load(name: string): void {
    // Java: RegionPart.java L184-211
    const realName = this.name == null ? name + this.suffix : this.name;
    const atlas = Core.atlas;

    if (this.drawRegion) {
      if (this.mirror && this.turretShading) {
        this.regions = [
          atlas?.opt(`${realName}-r`) ?? null,
          atlas?.opt(`${realName}-l`) ?? null,
        ];
        this.outlines = [
          atlas?.opt(`${realName}-r-outline`) ?? null,
          atlas?.opt(`${realName}-l-outline`) ?? null,
        ];
      } else {
        this.regions = [atlas?.opt(realName) ?? null];
        this.outlines = [atlas?.opt(`${realName}-outline`) ?? null];
      }
    }

    this.heat = atlas?.opt(`${realName}-heat`) ?? null;
    this.light = atlas?.opt(`${realName}-light`) ?? null;
    for (const child of this.children) {
      child.turretShading = this.turretShading;
      child.load(name);
    }
  }
}

// ---------------------------------------------------------------------------
// FlarePart (FlarePart.java)
// ---------------------------------------------------------------------------

/** Java FlarePart — spinning tech-blue/white triangle flare. */
export class FlarePart extends DrawPart {
  sides = 4;
  radius = 100;
  radiusTo = -1;
  stroke = 6;
  innerScl = 0.5;
  innerRadScl = 0.33;
  x = 0; y = 0; rotation = 0; rotMove = 0; spinSpeed = 0;
  followRotation = false;
  color1: Color = Pal.techBlue.cpy();
  color2: Color = Color.white.cpy();
  clampProgress = true;
  progress: PartProgress = PartProgress.warmup;
  layer = Layer.effect;

  override draw(params: PartParams): void {
    // Java: FlarePart.java L20-48
    const z = Draw.z();
    if (this.layer > 0) Draw.z(this.layer);

    const prog = getClamp(this.progress, params, this.clampProgress);
    const i = params.sideOverride === -1 ? 0 : params.sideOverride;

    const sign = (i === 0 ? 1 : -1) * params.sideMultiplier;
    const rad = (params.rotation - 90) * Mathf.radiansDeg;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    const vx = this.x * sign, vy = this.y;
    tmpV1.x = vx * cos - vy * sin;
    tmpV1.y = vx * sin + vy * cos;

    const rx = params.x + tmpV1.x;
    const ry = params.y + tmpV1.y;
    const rot = (this.followRotation ? params.rotation : 0) + this.rotMove * prog
      + this.rotation + Time.time * this.spinSpeed;
    const radius = this.radiusTo < 0 ? this.radius : Mathf.lerp(this.radius, this.radiusTo, prog);

    Draw.color(this.color1);
    for (let j = 0; j < this.sides; j++) {
      Drawf.tri(rx, ry, this.stroke, radius, (j * 360) / this.sides + rot);
    }

    Draw.color(this.color2);
    for (let j = 0; j < this.sides; j++) {
      Drawf.tri(rx, ry, this.stroke * this.innerScl, radius * this.innerRadScl, (j * 360) / this.sides + rot);
    }

    Draw.color();
    Draw.z(z);
  }
}

// ---------------------------------------------------------------------------
// HoverPart (HoverPart.java)
// ---------------------------------------------------------------------------

/** Java HoverPart — pulsing polygon rings (elude). */
export class HoverPart extends DrawPart {
  radius = 4;
  x = 0; y = 0; rotation = 0; phase = 50; stroke = 3; minStroke = 0.12;
  circles = 2;
  sides = 4;
  color: Color = Color.white.cpy();
  mirror = false;
  layer = -1;
  layerOffset = 0;

  override draw(params: PartParams): void {
    // Java: HoverPart.java L16-50
    const z = Draw.z();
    if (this.layer > 0) Draw.z(this.layer);
    if (this.under && this.turretShading) Draw.z(z - 0.0001);

    Draw.z(Draw.z() + this.layerOffset);

    const len = this.mirror && params.sideOverride === -1 ? 2 : 1;

    Draw.color(this.color);

    for (let c = 0; c < this.circles; c++) {
      const fin = ((Time.time / this.phase + c / this.circles) % 1);
      Lines.stroke((1 - fin) * this.stroke + this.minStroke);

      for (let s = 0; s < len; s++) {
        // use specific side if necessary
        const i = params.sideOverride === -1 ? s : params.sideOverride;

        const sign = (i === 0 ? 1 : -1) * params.sideMultiplier;
        const rad = (params.rotation - 90) * Mathf.radiansDeg;
        const cos = Math.cos(rad), sin = Math.sin(rad);
        const vx = this.x * sign, vy = this.y;
        tmpV1.x = vx * cos - vy * sin;
        tmpV1.y = vx * sin + vy * cos;

        const rx = params.x + tmpV1.x;
        const ry = params.y + tmpV1.y;

        Lines.poly(rx, ry, this.sides, this.radius * fin, params.rotation);
      }
    }

    Draw.reset();

    Draw.z(z);
  }
}

// ---------------------------------------------------------------------------
// ShapePart (ShapePart.java)
// ---------------------------------------------------------------------------

/** Java ShapePart — procedural polygon/circle part (disrupt-missile orb). */
export class ShapePart extends DrawPart {
  circle = false;
  hollow = false;
  sides = 3;
  radius = 3;
  radiusTo = -1;
  stroke = 1;
  strokeTo = -1;
  x = 0; y = 0; rotation = 0;
  moveX = 0; moveY = 0; moveRot = 0;
  rotateSpeed = 0;
  color: Color = Color.white.cpy();
  colorTo: Color | null = null;
  mirror = false;
  clampProgress = true;
  progress: PartProgress = PartProgress.warmup;
  layer = -1;
  layerOffset = 0;

  override draw(params: PartParams): void {
    // Java: ShapePart.java L23-73
    const z = Draw.z();
    if (this.layer > 0) Draw.z(this.layer);
    if (this.under && this.turretShading) Draw.z(z - 0.0001);

    Draw.z(Draw.z() + this.layerOffset);

    const prog = getClamp(this.progress, params, this.clampProgress);
    const baseRot = Time.time * this.rotateSpeed;
    const rad = this.radiusTo < 0 ? this.radius : Mathf.lerp(this.radius, this.radiusTo, prog);
    const str = this.strokeTo < 0 ? this.stroke : Mathf.lerp(this.stroke, this.strokeTo, prog);

    const len = this.mirror && params.sideOverride === -1 ? 2 : 1;

    for (let s = 0; s < len; s++) {
      // use specific side if necessary
      const i = params.sideOverride === -1 ? s : params.sideOverride;

      const sign = (i === 0 ? 1 : -1) * params.sideMultiplier;
      const radn = (params.rotation - 90) * Mathf.radiansDeg;
      const cos = Math.cos(radn), sin = Math.sin(radn);
      const vx = (this.x + this.moveX * prog) * sign, vy = this.y + this.moveY * prog;
      tmpV1.x = vx * cos - vy * sin;
      tmpV1.y = vx * sin + vy * cos;

      const rx = params.x + tmpV1.x;
      const ry = params.y + tmpV1.y;

      if (this.colorTo != null) {
        Draw.colorLerp(this.color, this.colorTo, prog);
      } else {
        Draw.color(this.color);
      }

      // NOTE: exact Java precedence (L56): params.rotation - 90 * sign + ...
      const shapeRot = this.moveRot * prog * sign + params.rotation - 90 * sign
        + this.rotation * sign + baseRot * sign;

      if (!this.hollow) {
        if (!this.circle) {
          Fill.poly(rx, ry, this.sides, rad, shapeRot);
        } else {
          Fill.circle(rx, ry, rad);
        }
      } else if (str > 0.0001) {
        Lines.stroke(str);
        if (!this.circle) {
          Lines.poly(rx, ry, this.sides, rad, shapeRot);
        } else {
          Lines.circle(rx, ry, rad);
        }
        Lines.stroke(1);
      }
      Draw.color();
    }

    Draw.z(z);
  }
}
