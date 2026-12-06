/**
 * drawers.ts — port of the mindustry.world.draw.* DrawBlock family (W10-D3).
 *
 * Java sources (Mindustry v159.7 @ c9686eb5), every class 1:1:
 *   world/draw/DrawBlock.java          — base (draw/drawLight/load contract)
 *   world/draw/DrawMulti.java          — chain container
 *   world/draw/DrawDefault.java        — base sprite at drawrot()
 *   world/draw/DrawRegion.java         — suffixed sprite (+spin/rotation opts)
 *   world/draw/DrawFade.java           — pulsing top overlay
 *   world/draw/DrawFlame.java          — smelter flame + light
 *   world/draw/DrawPlasma.java         — impact reactor plasma (extends flame)
 *   world/draw/DrawWeave.java          — phase weaver weave + accent line
 *   world/draw/DrawMultiWeave.java     — double counter-rotating weaves + glow
 *   world/draw/DrawCells.java          — neoplasia cells + drifting particles
 *   world/draw/DrawBubbles.java        — electrolyzer bubbles
 *   world/draw/DrawCultivator.java     — cultivator middle + bubbles
 *   world/draw/DrawPower.java          — battery fill square / power regions
 *   world/draw/DrawPistons.java        — piston arms (spore press / chem. combust / pyrolysis)
 *   world/draw/DrawSpikes.java         — phase synthesizer spikes
 *   world/draw/DrawCircles.java        — expanding circles (surge crucible / neoplasia)
 *   world/draw/DrawArcSmelt.java       — silicon arc furnace arcs
 *   world/draw/DrawCrucibleFlame.java  — carbide crucible flame
 *   world/draw/DrawGlowRegion.java     — additive pulsing glow region
 *   world/draw/DrawWarmupRegion.java   — warmup-lit top region
 *   world/draw/DrawLiquidRegion.java   — current liquid in a '-liquid' region
 *   world/draw/DrawLiquidTile.java     — tiled fluid frames (LiquidBlock.drawTiledFrames)
 *   world/draw/DrawBlurSpin.java       — spinning rotator w/ blur swap
 *   world/draw/DrawFrames.java         — frame animation (unused in vanilla; API)
 *   world/draw/DrawParticles.java      — orbiting particles (cyanogen / atmospheric)
 *   world/draw/DrawSoftParticles.java  — soft additive particles (flux reactor)
 *   world/draw/DrawPulseShape.java     — regen projector pulse ring
 *   world/draw/DrawShape.java          — rotating polygon (regen projector)
 *   world/draw/DrawLiquidOutputs.java  — rotated liquid output caps (electrolyzer)
 *   world/draw/DrawHeatInput.java      — per-side heat input glow (mirrors heat.ts)
 *   world/draw/DrawHeatOutput.java     — heat output glow (mirrors heat.ts)
 *   world/draw/DrawHeatRegion.java     — heat fraction glow region (mirrors heat.ts)
 *   world/blocks/liquid/LiquidBlock.java L35-74 — drawTiledFrames
 *   core/Renderer.java L132-141        — fluidFrames atlas layout
 *   type/Liquid.java L22-23, L106-107  — fluid frame animation
 *
 * DrawTurret is NOT ported here (turret preview tree — turrets.ts/D2 scope).
 * DrawArcSmelt note: DrawBlock's static `rand` is arc.math.Rand (xorshift128+);
 * a bit-exact copy lives below (same as graphics/layer.ts's private ArcRand).
 *
 * Wiring: content/blocks.ts rows call attachDrawer(block, [drawer chain]) —
 * the pin mirrors heat.ts pinHeatBuild: block.buildType becomes a getter so
 * apply.ts's later attach() assignments pass through (non-pinned blocks) or
 * are absorbed (heat-pinned rows keep their Heat*Build factory). The created
 * building gets an instance-level draw()/drawLight() override — exactly Java
 * `GenericCrafterBuild.draw(){ drawer.draw(this); }` (GenericCrafter.java
 * L192-199, PowerGenerator.java L99-101, Separator.java L104-111,
 * RegenProjector.java L206-213, Battery.java L73-75, DrawMulti dispatch).
 */
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Draw, Fill, Lines } from '@/game/arc/graphics/batch';
import { Color } from '@/game/arc/graphics/color';
import { TextureRegion } from '@/game/arc/graphics/region';
import { Layer, drawZ } from '../../graphics/layer';
import { Pal, Drawf } from '../../entities/effects';
import { state } from '../../core/state';
import { Vars } from '../../core/vars';
import { Building } from '../building';
import type { Block } from '../block';
import { findRegion, canDraw, st, trnsx, trnsy } from './behavior-bridge';
import type { Liquid } from '../../type/types';

const tilesize = Vars.tilesize;

// ===========================================================================
// DrawBlock contract — Java DrawBlock.java
// ===========================================================================

/**
 * Narrowed Building view: `block`/`tile` are null only before init(), and
 * drawers only run from the renderer (post-init) — the behavior classes use
 * the same narrowing (behavior-bridge BehaviorBuild).
 */
export type DrawerBuild = Building & { block: Block };

/** Java DrawBlock: any drawer of a crafter/generator block. */
export interface DrawBlockLike {
  /** Java DrawBlock.draw(Building). */
  draw(build: DrawerBuild): void;
  /** Java DrawBlock.drawLight(Building) — optional (base is a no-op). */
  drawLight?(build: DrawerBuild): void;
  /** Java DrawBlock.load(Block) — block mutations (emitLight, lightClipSize). */
  load?(block: Block): void;
}

/** Java DrawMulti.java — combines several drawers into one. */
export class DrawMulti implements DrawBlockLike {
  constructor(public drawers: DrawBlockLike[] = []) {}

  // Java: DrawMulti.draw L33-37
  draw(build: DrawerBuild): void {
    for (const d of this.drawers) d.draw(build);
  }

  // Java: DrawMulti.drawLight L47-51
  drawLight(build: DrawerBuild): void {
    for (const d of this.drawers) d.drawLight?.(build);
  }

  // Java: DrawMulti.load L54-58
  load(block: Block): void {
    for (const d of this.drawers) d.load?.(block);
  }
}

// ===========================================================================
// arc math bits not in the shared arc port
// ===========================================================================

/**
 * arc.math.Rand — bit-exact xorshift128+ port (arc/arc-core/src/arc/math/Rand.java
 * L149-205; same algorithm as graphics/layer.ts's private ArcRand — the shared
 * arc/util/math.ts Rand is java.util.Random, a different generator). Java
 * DrawBlock.rand is this class; seeding it with build.id makes particle
 * placement identical to the original per building.
 */
class DrawerRand {
  private seed0 = 0n;
  private seed1 = 0n;

  // Java: Rand.setSeed(long) — murmur-hashed initial state
  setSeed(seed: bigint): void {
    const s = seed === 0n ? 0x8000000000000000n : seed;
    const s0 = murmur(s);
    this.seed0 = s0;
    this.seed1 = murmur(s0);
  }

  // Java: Rand.nextLong — xorshift128+ step, signed 64-bit
  private nextLong(): bigint {
    let s1 = this.seed0;
    const s0 = this.seed1;
    this.seed0 = s0;
    s1 = BigInt.asIntN(64, s1 << 23n);
    const next = BigInt.asIntN(
      64,
      s1 ^ s0 ^ (BigInt.asUintN(64, s1) >> 17n) ^ (BigInt.asUintN(64, s0) >> 26n),
    );
    this.seed1 = next;
    return BigInt.asIntN(64, next + s0);
  }

  // Java: Rand.nextFloat — (float)((nextLong() >>> 40) * NORM_FLOAT)
  nextFloat(): number {
    return Number(BigInt.asUintN(64, this.nextLong()) >> 40n) * (1 / (1 << 24));
  }

  // Java: Rand.range(float amount) — nextFloat() * amount * 2 - amount
  range(amount: number): number {
    return this.nextFloat() * amount * 2 - amount;
  }

  // Java: Rand.random(float max) — nextFloat() * max
  random(max: number): number;
  // Java: Rand.random(float min, float max) — inclusive lerp
  random(min: number, max: number): number;
  random(minOrMax: number, max?: number): number {
    return max === undefined
      ? this.nextFloat() * minOrMax
      : minOrMax + (max - minOrMax) * this.nextFloat();
  }
}

/** arc Rand.murmurHash3 (64-bit finalizer) — Rand.java L151-162. */
function murmur(x: bigint): bigint {
  let h = BigInt.asIntN(64, x);
  h = BigInt.asIntN(64, (BigInt.asUintN(64, h) >> 33n) ^ h);
  h = BigInt.asIntN(64, BigInt.asUintN(64, h) * 0xff51afd7ed558ccdn);
  h = BigInt.asIntN(64, (BigInt.asUintN(64, h) >> 33n) ^ h);
  h = BigInt.asIntN(64, BigInt.asUintN(64, h) * 0xc4ceb9fe1a85ec53n);
  h = BigInt.asIntN(64, (BigInt.asUintN(64, h) >> 33n) ^ h);
  return h;
}

/** Java DrawBlock.rand — one shared, re-seeded instance. */
const rand = new DrawerRand();

/** Java Mathf.slope(fin) = 1 - |fin - 0.5| * 2 (Mathf.java L594-596). */
function slope(fin: number): number {
  return 1 - Math.abs(fin - 0.5) * 2;
}

/**
 * arc Mathf.absin(in, scl, mag) — (sin(in/(2·scl))·mag + mag)/2, period 4π·scl
 * (Mathf.java L78-80: absin = (sin(in, scl*2f, mag) + mag)/2f, where
 * sin(radians, scl, mag) = sin(radians/scl)·mag on the radians sin table
 * L42-56/L90-92; Time.time is ticks, so e.g. absin(time, 5, 2) breathes over
 * 4π·5 ≈ 63 ticks ≈ 1 s). The shared arc/util/math.ts absin uses 2π·v/scl
 * semantics (~25× faster oscillation) — drawers must match Java timing exactly,
 * hence this local copy (see W10-D3-R2 report for the math.ts fix).
 */
function arcAbsin(v: number, scl: number, mag: number): number {
  return (Math.sin(v / (2 * scl)) * mag + mag) / 2;
}

/** arc Mathf.sin(radians, scl, mag) = sin(radians/scl)·mag (Mathf.java L90-92). */
function arcSin(radians: number, scl: number, mag: number): number {
  return Math.sin(radians / scl) * mag;
}

/**
 * arc Mathf.curve(f, offset) 2-arg overload (Mathf.java L599-605): 0 below
 * offset, linear ramp (f-offset)/(1-offset) after. The shared math.ts only
 * exports the 3-arg curve — calling it with 2 args makes max undefined → NaN
 * alpha, so this local overload is used instead.
 */
function arcCurve(f: number, offset: number): number {
  return f < offset ? 0 : (f - offset) / (1 - offset);
}

/** arc Interp — the members used by the drawers (Interp.java). */
export const Interp = {
  // Interp.one = a -> 1f
  one: (_a: number): number => 1,
  // Interp.slope = Mathf::slope
  slope: (a: number): number => slope(a),
  // Interp.pow2Out = 1 - (1-a)^2
  pow2Out: (a: number): number => 1 - (1 - a) * (1 - a),
  // Interp.pow3In = a^3
  pow3In: (a: number): number => a * a * a,
  // new PowIn(1.5f) = a^1.5
  powIn15: (a: number): number => Math.pow(a, 1.5),
};

/** arc Blending.additive — (SRC_ALPHA, ONE, ONE, ONE_MINUS_SRC_ALPHA). */
const GL_SRC_ALPHA = 0x0302;
const GL_ONE = 0x0001;
const GL_ONE_MINUS_SRC_ALPHA = 0x0303;

/** Java Draw.blend(Blending.additive) … Draw.blend() — headless-safe. */
function withAdditiveBlend(run: () => void): void {
  const batch = Draw.batch;
  if (batch === null) {
    run();
    return;
  }
  batch.setBlendFunc(GL_SRC_ALPHA, GL_ONE, GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
  run();
  batch.blend();
}

/**
 * Drawf.spinSprite (Drawf.java): draws the region at r%90 and again at
 * r%90-90 with alpha ramp — the cross-fade hides the 90° sprite symmetry.
 */
function spinSprite(region: TextureRegion | null, x: number, y: number, r: number): void {
  if (region === null) return;
  const a = Draw.getColorAlpha();
  const r0 = Mathf.mod(r, 90);
  Draw.rect(region, x, y, r0);
  Draw.alpha((r0 / 90) * a);
  Draw.rect(region, x, y, r0 - 90);
  Draw.alpha(a);
}

/** Drawf.liquid (Drawf.java) — tinted region draw with alpha. */
function drawfLiquid(region: TextureRegion | null, x: number, y: number, alpha: number, color: Color): void {
  if (region === null || alpha < 1 / 255) return;
  Draw.color(color, alpha * color.a);
  Draw.rect(region, x, y);
  Draw.color();
}

/** Scratch color (Java Tmp.c1). */
const tmpC = new Color();

// ===========================================================================
// DrawDefault — Java DrawDefault.java
// ===========================================================================

/** Java DrawDefault.java L12-14. */
export class DrawDefault implements DrawBlockLike {
  draw(build: DrawerBuild): void {
    const region = findRegion(build.block.name);
    if (region !== null) Draw.rect(region, build.x, build.y, build.drawrot());
  }
}

// ===========================================================================
// DrawRegion — Java DrawRegion.java
// ===========================================================================

/** Java DrawRegion.java (all fields L13-23, draw L44-55, load L73-75). */
export class DrawRegion implements DrawBlockLike {
  region: TextureRegion | null = null;
  suffix = '';
  /** If set, overrides the region name. */
  name: string | null = null;
  color: Color | null = null;
  spinSprite = false;
  drawPlan = true;
  buildingRotate = false;
  rotateSpeed = 0;
  x = 0;
  y = 0;
  rotation = 0;
  /** Any number <=0 disables layer changes. */
  layer = -1;

  constructor(suffix = '', rotateSpeed = 0, spinSprite = false) {
    this.suffix = suffix;
    this.rotateSpeed = rotateSpeed;
    this.spinSprite = spinSprite;
  }

  draw(build: DrawerBuild): void {
    this.resolve(build.block);
    if (this.region === null) return;
    const z = Draw.z();
    if (this.layer > 0) Draw.z(this.layer);
    if (this.color !== null) Draw.color(this.color);
    const rot =
      build.totalProgress() * this.rotateSpeed + this.rotation + (this.buildingRotate ? build.rotdeg() : 0);
    if (this.spinSprite) {
      spinSprite(this.region, build.x + this.x, build.y + this.y, rot);
    } else {
      Draw.rect(this.region, build.x + this.x, build.y + this.y, rot);
    }
    if (this.color !== null) Draw.color();
    Draw.z(z);
  }

  load(block: Block): void {
    this.resolve(block);
  }

  private resolve(block: Block): void {
    const name = this.name !== null ? this.name : block.name + this.suffix;
    const r = findRegion(name);
    if (r !== null) this.region = r;
  }
}

// ===========================================================================
// DrawFade — Java DrawFade.java
// ===========================================================================

/** Java DrawFade.java L15-19. */
export class DrawFade implements DrawBlockLike {
  suffix = '-top';
  alpha = 0.6;
  scale = 3;
  x = 0;
  y = 0;
  region: TextureRegion | null = null;

  draw(build: DrawerBuild): void {
    const region = this.region ?? findRegion(build.block.name + this.suffix);
    if (region === null) return;
    this.region = region;
    Draw.alpha(arcAbsin(build.totalProgress(), this.scale, this.alpha) * build.warmup());
    Draw.rect(region, build.x + this.x, build.y + this.y);
    Draw.reset();
  }
}

// ===========================================================================
// DrawFlame — Java DrawFlame.java
// ===========================================================================

/** Java DrawFlame.java L13-17 (fields), L26-31 (load), L34-59 (draw/drawLight). */
export class DrawFlame implements DrawBlockLike {
  flameColor = new Color().setHex('ffc999');
  top: TextureRegion | null = null;
  lightRadius = 60;
  lightAlpha = 0.65;
  lightSinScl = 10;
  lightSinMag = 5;
  flameRadius = 3;
  flameRadiusIn = 1.9;
  flameRadiusScl = 5;
  flameRadiusMag = 2;
  flameRadiusInMag = 1;
  flameX = 0;
  flameY = 0;

  constructor(flameColor?: string) {
    if (flameColor !== undefined) this.flameColor = new Color().setHex(flameColor);
  }

  load(block: Block): void {
    block.emitLight = true;
    block.lightClipSize = Math.max(block.lightClipSize, (this.lightRadius + this.lightSinMag) * 2 * block.size);
  }

  draw(build: DrawerBuild): void {
    // Java L34-53
    if (build.warmup() > 0 && this.flameColor.a > 0.001) {
      const g = 0.3;
      const r = 0.06;
      const cr = Math.random() * 0.1; // Java: Mathf.random(0.1f)

      Draw.z(Layer.block + 0.01);

      Draw.alpha(build.warmup());
      const top = this.top ?? findRegion(build.block.name + '-top');
      this.top = top;
      if (top !== null) Draw.rect(top, build.x, build.y);

      Draw.alpha(((1 - g) + arcAbsin(Time.time, 8, g) + Math.random() * r - r) * build.warmup());

      Draw.tint(this.flameColor);
      Fill.circle(
        build.x + this.flameX, build.y + this.flameY,
        this.flameRadius + arcAbsin(Time.time, this.flameRadiusScl, this.flameRadiusMag) + cr,
      );
      Draw.color(1, 1, 1, build.warmup());
      Fill.circle(
        build.x + this.flameX, build.y + this.flameY,
        this.flameRadiusIn + arcAbsin(Time.time, this.flameRadiusScl, this.flameRadiusInMag) + cr,
      );

      Draw.color();
    }
  }

  drawLight(build: DrawerBuild): void {
    // Java L57-59
    Drawf.light(
      build.x + this.flameX, build.y + this.flameY,
      (this.lightRadius + arcAbsin(Time.time, this.lightSinScl, this.lightSinMag)) * build.warmup() * build.block.size,
      this.flameColor, this.lightAlpha,
    );
  }
}

// ===========================================================================
// DrawPlasma — Java DrawPlasma.java (extends DrawFlame)
// ===========================================================================

/** Java DrawPlasma.java L13-17 (fields), L21-28 (load), L31-47 (draw/drawLight). */
export class DrawPlasma extends DrawFlame {
  x = 0;
  y = 0;
  regions: (TextureRegion | null)[] = [];
  suffix = '-plasma-';
  plasmas = 4;
  plasma1 = new Color().setHex('ffd06b');
  plasma2 = new Color().setHex('ff361b');

  override load(block: Block): void {
    block.emitLight = true;
    this.regions = [];
    for (let i = 0; i < this.plasmas; i++) {
      this.regions.push(findRegion(block.name + this.suffix + i));
    }
  }

  override drawLight(build: DrawerBuild): void {
    Drawf.light(
      build.x, build.y,
      (110 + arcAbsin(Time.time, 5, 5)) * build.warmup(),
      tmpC.setc(this.plasma2).lerp(this.plasma1, arcAbsin(Time.time, 7, 0.2)),
      0.8 * build.warmup(),
    );
  }

  override draw(build: DrawerBuild): void {
    // resolve lazily per draw until every plasma region is found (load() ran at
    // content time, before the atlas was bound)
    if (this.regions.length !== this.plasmas || this.regions.some((r) => r === null)) this.load(build.block);
    withAdditiveBlend(() => {
      for (let i = 0; i < this.regions.length; i++) {
        const region = this.regions[i];
        if (region === null) continue;
        // Java: regions[i].width * regions[i].scl() (atlas regions have scl 1)
        const r = region.width - 3 + arcAbsin(Time.time, 2 + i * 1, 5 - i * 0.5);

        Draw.colorLerp(this.plasma1, this.plasma2, i / this.regions.length);
        Draw.alpha((0.3 + arcAbsin(Time.time, 2 + i * 2, 0.3 + i * 0.05)) * build.warmup());
        Draw.rect(region, build.x + this.x, build.y + this.y, r, r, build.totalProgress() * (12 + i * 6));
      }
      Draw.color();
    });
  }
}

// ===========================================================================
// DrawWeave — Java DrawWeave.java
// ===========================================================================

/** Java DrawWeave.java L12-40. */
export class DrawWeave implements DrawBlockLike {
  weave: TextureRegion | null = null;
  x = 0;
  y = 0;

  draw(build: DrawerBuild): void {
    this.weave = this.weave ?? findRegion(build.block.name + '-weave');
    if (this.weave !== null) Draw.rect(this.weave, build.x, build.y, build.totalProgress());

    Draw.color(Pal.accent);
    Draw.alpha(build.warmup());

    // Java: Mathf.sin(totalProgress, 6f, tilesize/3*size) — arc sin(x, scl, mag)
    Lines.lineAngleCenter(
      build.x + this.x + arcSin(build.totalProgress(), 6, (tilesize / 3) * build.block.size),
      build.y + this.y,
      90,
      (build.block.size * tilesize) / 2,
    );

    Draw.reset();
  }
}

// ===========================================================================
// DrawMultiWeave — Java DrawMultiWeave.java
// ===========================================================================

/** Java DrawMultiWeave.java L11-47. */
export class DrawMultiWeave implements DrawBlockLike {
  weave: TextureRegion | null = null;
  glow: TextureRegion | null = null;
  rotateSpeed = 1;
  rotateSpeed2 = -0.9;
  fadeWeave = false;
  glowColor = new Color(1, 0.4, 0.4, 0.8);
  weaveColor = Color.white.cpy();
  pulse = 0.3;
  pulseScl = 10;

  draw(build: DrawerBuild): void {
    this.weave = this.weave ?? findRegion(build.block.name + '-weave');
    this.glow = this.glow ?? findRegion(build.block.name + '-weave-glow');

    Draw.color(this.weaveColor);
    if (this.fadeWeave) Draw.alpha(build.warmup());

    if (this.weave !== null) {
      Draw.rect(this.weave, build.x, build.y, build.totalProgress() * this.rotateSpeed);
      Draw.rect(this.weave, build.x, build.y, build.totalProgress() * this.rotateSpeed * this.rotateSpeed2);
    }

    withAdditiveBlend(() => {
      Draw.color(this.glowColor, build.warmup() * (this.glowColor.a * (1 - this.pulse + arcAbsin(Time.time, this.pulseScl, this.pulse))));
      if (this.glow !== null) {
        Draw.rect(this.glow, build.x, build.y, build.totalProgress() * this.rotateSpeed);
        Draw.rect(this.glow, build.x, build.y, build.totalProgress() * this.rotateSpeed * this.rotateSpeed2);
      }
    });

    Draw.reset();
  }
}

// ===========================================================================
// DrawCells — Java DrawCells.java
// ===========================================================================

/** Java DrawCells.java L13-17 (fields), L20-42 (draw), L45-47 (load). */
export class DrawCells implements DrawBlockLike {
  middle: TextureRegion | null = null;
  color = Color.white.cpy();
  particleColorFrom = Color.black.cpy();
  particleColorTo = Color.black.cpy();
  particles = 12;
  range = 4;
  recurrence = 2;
  radius = 1.8;
  lifetime = 60 * 3;

  draw(build: DrawerBuild): void {
    this.middle = this.middle ?? findRegion(build.block.name + '-middle');
    drawfLiquid(this.middle, build.x, build.y, build.warmup(), this.color);

    if (build.warmup() > 0.001) {
      rand.setSeed(BigInt(build.id));
      for (let i = 0; i < this.particles; i++) {
        const offset = rand.nextFloat() * 999999;
        const x = rand.range(this.range);
        const y = rand.range(this.range);
        const fin = 1 - (((Time.time + offset) / this.lifetime) % this.recurrence);
        const ca = rand.random(0.1, 1);
        const fslope = slope(fin);

        if (fin > 0) {
          Draw.colorLerp(this.particleColorFrom, this.particleColorTo, ca);
          Draw.alpha(build.warmup());

          Fill.circle(build.x + x, build.y + y, fslope * this.radius);
        }
      }
    }

    Draw.color();
  }
}

// ===========================================================================
// DrawBubbles — Java DrawBubbles.java
// ===========================================================================

/** Java DrawBubbles.java L10-15 (fields), L25-48 (draw). */
export class DrawBubbles implements DrawBlockLike {
  color = new Color().setHex('7457ce');
  amount = 12;
  sides = 8;
  strokeMin = 0.2;
  spread = 3;
  timeScl = 30;
  recurrence = 6;
  radius = 3;
  fill = false;

  constructor(color?: string) {
    if (color !== undefined) this.color = new Color().setHex(color);
  }

  draw(build: DrawerBuild): void {
    // Java: build.warmup() <= 0.001f || !Lod.l1 — Lod.l1 is true except extreme zoom-out
    if (build.warmup() <= 0.001) return;

    Draw.color(this.color);
    Draw.alpha(build.warmup()); // Java: * Lod.alpha1 (1 at normal zoom)

    rand.setSeed(BigInt(build.id));
    for (let i = 0; i < this.amount; i++) {
      const x = rand.range(this.spread);
      const y = rand.range(this.spread);
      const life = 1 - ((Time.time / this.timeScl + rand.random(this.recurrence)) % this.recurrence);

      if (life > 0) {
        const rad = (1 - life) * this.radius;
        if (this.fill) {
          Fill.circle(build.x + x, build.y + y, rad);
        } else {
          Lines.stroke(build.warmup() * (life + this.strokeMin));
          Lines.poly(build.x + x, build.y + y, this.sides, rad);
        }
      }
    }

    Draw.color();
  }
}

// ===========================================================================
// DrawCultivator — Java DrawCultivator.java
// ===========================================================================

/** Java DrawCultivator.java L12-20 (fields), L23-40 (draw), L43-45 (load). */
export class DrawCultivator implements DrawBlockLike {
  plantColor = new Color().setHex('5541b1');
  plantColorLight = new Color().setHex('7457ce');
  bottomColor = new Color().setHex('474747');
  bubbles = 12;
  sides = 8;
  strokeMin = 0.2;
  spread = 3;
  timeScl = 70;
  recurrence = 6;
  radius = 3;
  x = 0;
  y = 0;
  middle: TextureRegion | null = null;

  draw(build: DrawerBuild): void {
    this.middle = this.middle ?? findRegion(build.block.name + '-middle');
    drawfLiquid(this.middle, build.x, build.y, build.warmup(), this.plantColor);

    Draw.colorLerp(this.bottomColor, this.plantColorLight, build.warmup());

    rand.setSeed(BigInt(build.pos()));
    for (let i = 0; i < this.bubbles; i++) {
      const rx = rand.range(this.spread);
      const ry = rand.range(this.spread);
      const life = 1 - ((Time.time / this.timeScl + rand.random(this.recurrence)) % this.recurrence);

      if (life > 0) {
        Lines.stroke(build.warmup() * (life + this.strokeMin));
        Lines.poly(build.x + rx + this.x, build.y + ry + this.y, this.sides, (1 - life) * this.radius);
      }
    }

    Draw.color();
  }
}

// ===========================================================================
// DrawPower — Java DrawPower.java
// ===========================================================================

/** Java DrawPower.java L14-24 (fields), L34-51 (draw), L65-72 (load). */
export class DrawPower implements DrawBlockLike {
  emptyRegion: TextureRegion | null = null;
  fullRegion: TextureRegion | null = null;
  suffix = '-power';
  drawPlan = true;
  /** If false, fades between emptyRegion and fullRegion instead of mixcol. */
  mixcol = true;
  emptyLightColor = new Color().setHex('f8c266');
  fullLightColor = new Color().setHex('fb9567');
  /** Any number <=0 disables layer changes. */
  layer = -1;

  constructor(suffix?: string) {
    if (suffix !== undefined) this.suffix = suffix;
  }

  draw(build: DrawerBuild): void {
    this.resolve(build.block);
    const z = Draw.z();
    if (this.layer > 0) Draw.z(this.layer);
    if (this.mixcol) {
      Draw.colorLerp(this.emptyLightColor, this.fullLightColor, build.power?.status ?? 0);
      if (this.emptyRegion !== null) {
        Draw.rect(this.emptyRegion, build.x, build.y);
      } else {
        Fill.square(build.x, build.y, ((tilesize * build.block.size) / 2 - 1) * Draw.xscl);
      }
    } else {
      if (this.emptyRegion !== null) Draw.rect(this.emptyRegion, build.x, build.y);
      Draw.alpha(build.power?.status ?? 0);
      if (this.fullRegion !== null) Draw.rect(this.fullRegion, build.x, build.y);
    }
    Draw.color();
    Draw.z(z);
  }

  load(block: Block): void {
    this.resolve(block);
  }

  private resolve(block: Block): void {
    if (this.mixcol) {
      if (this.emptyRegion === null) this.emptyRegion = findRegion(block.name + this.suffix);
    } else {
      if (this.emptyRegion === null) this.emptyRegion = findRegion(block.name + this.suffix + '-empty');
      if (this.fullRegion === null) this.fullRegion = findRegion(block.name + this.suffix + '-full');
    }
  }
}

// ===========================================================================
// DrawPistons — Java DrawPistons.java
// ===========================================================================

/** Java DrawPistons.java L12-14 (fields), L25-42 (draw), L45-52 (load). */
export class DrawPistons implements DrawBlockLike {
  sinMag = 4;
  sinScl = 6;
  sinOffset = 50;
  sideOffset = 0;
  lenOffset = -1;
  horiOffset = 0;
  angleOffset = 0;
  x = 0;
  y = 0;
  sides = 4;
  suffix = '-piston';
  region1: TextureRegion | null = null;
  region2: TextureRegion | null = null;
  regiont: TextureRegion | null = null;

  draw(build: DrawerBuild): void {
    this.resolve(build.block);
    for (let i = 0; i < this.sides; i++) {
      const len =
        arcAbsin(build.totalProgress() + this.sinOffset + this.sideOffset * this.sinScl * i, this.sinScl, this.sinMag) + this.lenOffset;
      const angle = this.angleOffset + (i * 360) / this.sides;
      const reg =
        this.regiont !== null && (Mathf.equal(angle, 315) || Mathf.equal(angle, 135)) ? this.regiont
          : angle >= 135 && angle < 315 ? this.region2
            : this.region1;

      if (reg === null) continue;

      if (Mathf.equal(angle, 315)) {
        Draw.yscl = -1;
      }

      // Java: Tmp.v1.trns(angle, len, -horiOffset) — Vec2.trns(deg, x, y) = set(x, y).rotate(deg)
      const rad = (angle * Math.PI) / 180;
      const cos = Math.cos(rad), sin = Math.sin(rad);
      const vx = len * cos - -this.horiOffset * sin;
      const vy = len * sin + -this.horiOffset * cos;
      Draw.rect(reg, build.x + vx + this.x, build.y + vy + this.y, angle);

      Draw.yscl = 1;
    }
  }

  load(block: Block): void {
    this.resolve(block);
  }

  private resolve(block: Block): void {
    if (this.region1 === null) this.region1 = findRegion(block.name + this.suffix + '0') ?? findRegion(block.name + this.suffix);
    if (this.region2 === null) this.region2 = findRegion(block.name + this.suffix + '1') ?? findRegion(block.name + this.suffix);
    if (this.regiont === null) {
      const t = findRegion(block.name + this.suffix + '-t');
      if (t !== null) this.regiont = t;
    }
  }
}

// ===========================================================================
// DrawSpikes — Java DrawSpikes.java
// ===========================================================================

/** Java DrawSpikes.java L8-12 (fields), L22-35 (draw). */
export class DrawSpikes implements DrawBlockLike {
  color = new Color().setHex('7457ce');
  amount = 10;
  layers = 1;
  stroke = 2;
  rotateSpeed = 0.8;
  radius = 6;
  length = 4;
  x = 0;
  y = 0;
  layerSpeed = -1;

  constructor(color?: string) {
    if (color !== undefined) this.color = new Color().setHex(color);
  }

  draw(build: DrawerBuild): void {
    if (build.warmup() <= 0.001) return;

    Draw.color(this.color, build.warmup() * this.color.a);

    Lines.stroke(this.stroke);
    let curSpeed = 1;
    for (let i = 0; i < this.layers; i++) {
      Lines.spikes(build.x + this.x, build.y + this.y, this.radius, this.length, this.amount, build.totalProgress() * this.rotateSpeed * curSpeed);
      curSpeed *= this.layerSpeed;
    }

    Draw.reset();
  }
}

// ===========================================================================
// DrawCircles — Java DrawCircles.java
// ===========================================================================

/** Java DrawCircles.java L10-15 (fields), L25-38 (draw). */
export class DrawCircles implements DrawBlockLike {
  color = new Color().setHex('7457ce');
  amount = 5;
  sides = 15;
  strokeMin = 0.2;
  strokeMax = 2;
  timeScl = 160;
  radius = 12;
  radiusOffset = 0;
  x = 0;
  y = 0;
  /** Java: Interp strokeInterp = Interp.pow3In. */
  strokeInterp = Interp.pow3In;

  constructor(color?: string) {
    if (color !== undefined) this.color = new Color().setHex(color);
  }

  draw(build: DrawerBuild): void {
    if (build.warmup() <= 0.001) return;

    Draw.color(this.color, build.warmup() * this.color.a);

    for (let i = 0; i < this.amount; i++) {
      const life = (Time.time / this.timeScl + i / this.amount) % 1;

      // Java: stroke(warmup * strokeInterp.apply(strokeMax, strokeMin, life))
      Lines.stroke(build.warmup() * (this.strokeMax + (this.strokeMin - this.strokeMax) * this.strokeInterp(life)));
      Lines.poly(build.x + this.x, build.y + this.y, this.sides, this.radiusOffset + life * this.radius);
    }

    Draw.reset();
  }
}

// ===========================================================================
// DrawArcSmelt — Java DrawArcSmelt.java
// ===========================================================================

/** Java DrawArcSmelt.java L10-16 (fields), L20-48 (draw). */
export class DrawArcSmelt implements DrawBlockLike {
  flameColor = new Color().setHex('f58349');
  midColor = new Color().setHex('f2d585');
  flameRad = 1;
  circleSpace = 2;
  flameRadiusScl = 3;
  flameRadiusMag = 0.3;
  circleStroke = 1.5;
  x = 0;
  y = 0;
  alpha = 0.68;
  particles = 25;
  particleLife = 40;
  particleRad = 7;
  particleStroke = 1.1;
  particleLen = 3;
  drawCenter = true;

  draw(build: DrawerBuild): void {
    if (build.warmup() > 0 && this.flameColor.a > 0.001) {
      Lines.stroke(this.circleStroke * build.warmup());

      const si = arcAbsin(Time.time, this.flameRadiusScl, this.flameRadiusMag);
      const a = this.alpha * build.warmup();
      withAdditiveBlend(() => {
        Draw.color(this.midColor, a);
        if (this.drawCenter) Fill.circle(build.x + this.x, build.y + this.y, this.flameRad + si);

        Draw.color(this.flameColor, a);
        if (this.drawCenter) Lines.circle(build.x + this.x, build.y + this.y, (this.flameRad + this.circleSpace + si) * build.warmup());

        Lines.stroke(this.particleStroke * build.warmup());

        const base = Time.time / this.particleLife;
        rand.setSeed(BigInt(build.id));
        for (let i = 0; i < this.particles; i++) {
          const fin = (rand.random(1) + base) % 1;
          const fout = 1 - fin;
          const angle = rand.random(360);
          const len = this.particleRad * Interp.pow2Out(fin);
          Lines.lineAngle(
            build.x + trnsx(angle, len) + this.x, build.y + trnsy(angle, len) + this.y,
            angle, this.particleLen * fout * build.warmup(),
          );
        }
      });
      Draw.reset();
    }
  }
}

// ===========================================================================
// DrawCrucibleFlame — Java DrawCrucibleFlame.java
// ===========================================================================

/** Java DrawCrucibleFlame.java L11-16 (fields), L19-51 (draw). */
export class DrawCrucibleFlame implements DrawBlockLike {
  flameColor = new Color().setHex('f58349');
  midColor = new Color().setHex('f2d585');
  flameRad = 1;
  circleSpace = 2;
  flameRadiusScl = 10;
  flameRadiusMag = 0.6;
  circleStroke = 1.5;
  x = 0;
  y = 0;
  alpha = 0.5;
  particles = 30;
  particleLife = 70;
  particleRad = 7;
  particleSize = 3;
  fadeMargin = 0.4;
  rotateScl = 1.5;
  /** Java: particleInterp = new PowIn(1.5f). */
  particleInterp = Interp.powIn15;

  draw(build: DrawerBuild): void {
    if (build.warmup() > 0 && this.flameColor.a > 0.001) {
      Lines.stroke(this.circleStroke * build.warmup());

      const si = arcAbsin(Time.time, this.flameRadiusScl, this.flameRadiusMag);
      const a = this.alpha * build.warmup();
      withAdditiveBlend(() => {
        Draw.color(this.midColor, a);
        Fill.circle(build.x + this.x, build.y + this.y, this.flameRad + si);

        Draw.color(this.flameColor, a);
        Lines.circle(build.x + this.x, build.y + this.y, (this.flameRad + this.circleSpace + si) * build.warmup());

        const base = Time.time / this.particleLife;
        rand.setSeed(BigInt(build.id));
        for (let i = 0; i < this.particles; i++) {
          const fin = (rand.random(1) + base) % 1;
          const fout = 1 - fin;
          const angle = rand.random(360) + (Time.time / this.rotateScl) % 360;
          const len = this.particleRad * this.particleInterp(fout);
          Draw.alpha(a * (1 - arcCurve(fin, 1 - this.fadeMargin)));
          Fill.circle(
            build.x + trnsx(angle, len) + this.x,
            build.y + trnsy(angle, len) + this.y,
            this.particleSize * fin * build.warmup(),
          );
        }
      });
      Draw.reset();
    }
  }
}

// ===========================================================================
// DrawGlowRegion — Java DrawGlowRegion.java
// ===========================================================================

/** Java DrawGlowRegion.java L12-19 (fields), L38-50 (draw), L53-55 (load). */
export class DrawGlowRegion implements DrawBlockLike {
  suffix = '-glow';
  alpha = 0.9;
  glowScale = 10;
  glowIntensity = 0.5;
  rotateSpeed = 0;
  layer: number = Layer.blockAdditive;
  rotate = false;
  color = Color.red.cpy();
  region: TextureRegion | null = null;

  constructor(layerOrSuffix?: number | string) {
    if (typeof layerOrSuffix === 'number') this.layer = layerOrSuffix;
    else if (typeof layerOrSuffix === 'string') this.suffix = layerOrSuffix;
  }

  draw(build: DrawerBuild): void {
    if (build.warmup() <= 0.001) return;

    this.region = this.region ?? findRegion(build.block.name + this.suffix);
    const region = this.region;
    if (region === null) return;

    const run = (): void => {
      withAdditiveBlend(() => {
        Draw.color(this.color);
        Draw.alpha(
          (arcAbsin(build.totalProgress(), this.glowScale, this.alpha) * this.glowIntensity + 1 - this.glowIntensity)
          * build.warmup() * this.alpha,
        );
        Draw.rect(region, build.x, build.y, build.totalProgress() * this.rotateSpeed + (this.rotate ? build.rotdeg() : 0));
        Draw.reset();
      });
    };

    // z handling: layers above the block pass defer to the z queue (units/effects
    // interleave like Java's sorted batch); the block-relative default draws
    // inline (Java Blending.additive inline switch).
    if (this.layer > Layer.block) {
      drawZ(this.layer, run);
    } else {
      run();
    }
  }

  load(block: Block): void {
    this.region = findRegion(block.name + this.suffix);
  }
}

// ===========================================================================
// DrawWarmupRegion — Java DrawWarmupRegion.java
// ===========================================================================

/** Java DrawWarmupRegion.java L13-15 (fields), L23-28 (draw), L31-35 (load). */
export class DrawWarmupRegion implements DrawBlockLike {
  sinMag = 0.6;
  sinScl = 8;
  color = new Color().setHex('ff9b59');
  region: TextureRegion | null = null;

  draw(build: DrawerBuild): void {
    this.region = this.region ?? findRegion(build.block.name + '-top');
    if (this.region === null) return;
    Draw.color(this.color);
    Draw.alpha(build.warmup() * (1 - this.sinMag) + arcAbsin(Time.time, this.sinScl, this.sinMag) * build.warmup());
    Draw.rect(this.region, build.x, build.y);
    Draw.reset();
  }

  load(block: Block): void {
    this.region = findRegion(block.name + '-top');
  }
}

// ===========================================================================
// DrawLiquidRegion — Java DrawLiquidRegion.java
// ===========================================================================

/** Java DrawLiquidRegion.java L11-14 (fields), L24-30 (draw), L33-39 (load). */
export class DrawLiquidRegion implements DrawBlockLike {
  drawLiquid: Liquid | null = null;
  liquid: TextureRegion | null = null;
  suffix = '-liquid';
  alpha = 1;

  constructor(drawLiquid?: Liquid) {
    if (drawLiquid !== undefined) this.drawLiquid = drawLiquid;
  }

  draw(build: DrawerBuild): void {
    this.liquid = this.liquid ?? findRegion(build.block.name + this.suffix);
    if (this.liquid === null || build.liquids === null) return;
    const drawn = this.drawLiquid !== null ? this.drawLiquid : build.liquids.current();
    drawfLiquid(
      this.liquid, build.x, build.y,
      (build.liquids.get(drawn) / build.block.liquidCapacity) * this.alpha,
      drawn.color,
    );
  }
}

// ===========================================================================
// DrawLiquidTile — Java DrawLiquidTile.java + LiquidBlock.drawTiledFrames
// ===========================================================================

/** Fluid frame animation — Java Liquid.java L22-23, L106-107 (Time.time based). */
function fluidFrameIndex(liquid: Liquid): number {
  const frames = 50;
  const scl = liquid.gas ? 190 : 230;
  return (Math.floor((Time.time / scl) * frames) + liquid.id * 5) % frames;
}

/** Scratch region (Java Tmp.tr1). */
const tmpTr = new TextureRegion();

/** Java TextureRegion.setY(int) in this port's flipped-v convention (top edge = v2). */
function trSetY(reg: TextureRegion, y: number): void {
  reg.v2 = 1 - y / (reg.texture?.height ?? 1);
}

/** Java TextureRegion.getY() — image-top pixel row. */
function trGetY(reg: TextureRegion): number {
  return Math.round((1 - reg.v2) * (reg.texture?.height ?? 1));
}

/** Java TextureRegion.setWidth(int) (no flipX). */
function trSetWidth(reg: TextureRegion, w: number): void {
  reg.u2 = reg.u + w / (reg.texture?.width ?? 1);
  reg.width = w;
}

/**
 * LiquidBlock.drawTiledFrames (LiquidBlock.java L39-74): per-tile fluid-frame
 * sprites squished to fit the block padding. Fluid frame regions come from
 * `fluid-{liquid|gas}-<frame>` (Renderer.java L132-141).
 */
export function drawTiledFrames(
  size: number, x: number, y: number,
  padLeft: number, padRight: number, padTop: number, padBottom: number,
  liquid: Liquid, alpha: number,
): void {
  const frame = findRegion(`fluid-${liquid.gas ? 'gas' : 'liquid'}-${fluidFrameIndex(liquid)}`);
  if (frame === null) return;

  const leftBounds = (size / 2) * tilesize - padRight;
  const bottomBounds = (size / 2) * tilesize - padTop;
  const color = tmpC.setc(liquid.color).aof(1);

  for (let sx = 0; sx < size; sx++) {
    for (let sy = 0; sy < size; sy++) {
      const relx = sx - (size - 1) / 2;
      const rely = sy - (size - 1) / 2;

      tmpTr.set(frame);

      // truncate region if at border
      const rightBorder = relx * tilesize + padLeft;
      const topBorder = rely * tilesize + padBottom;
      const squishX = rightBorder + tilesize / 2 - leftBounds;
      const squishY = topBorder + tilesize / 2 - bottomBounds;
      let ox = 0;
      let oy = 0;

      if (squishX >= 8 || squishY >= 8) continue;

      // cut out the parts that don't fit inside the padding
      if (squishX > 0) {
        trSetWidth(tmpTr, tmpTr.width - squishX * 4);
        ox = -squishX / 2;
      }

      if (squishY > 0) {
        trSetY(tmpTr, trGetY(tmpTr) + squishY * 4);
        oy = -squishY / 2;
      }

      drawfLiquid(tmpTr, x + rightBorder + ox, y + topBorder + oy, alpha, color);
    }
  }
}

/** Java DrawLiquidTile.java L9-12 (fields), L27-30 (draw), L33-38 (load). */
export class DrawLiquidTile implements DrawBlockLike {
  drawLiquid: Liquid | null = null;
  padding = 0;
  padLeft = -1;
  padRight = -1;
  padTop = -1;
  padBottom = -1;
  alpha = 1;

  constructor(drawLiquid?: Liquid, padding?: number) {
    if (drawLiquid !== undefined) this.drawLiquid = drawLiquid;
    if (padding !== undefined) this.padding = padding;
  }

  draw(build: DrawerBuild): void {
    if (build.liquids === null) return;
    const drawn = this.drawLiquid !== null ? this.drawLiquid : build.liquids.current();
    drawTiledFrames(
      build.block.size, build.x, build.y,
      this.padLeft, this.padRight, this.padTop, this.padBottom,
      drawn, (build.liquids.get(drawn) / build.block.liquidCapacity) * this.alpha,
    );
  }

  load(block: Block): void {
    // Java L33-38: unset pads default to `padding`
    if (this.padLeft < 0) this.padLeft = this.padding;
    if (this.padRight < 0) this.padRight = this.padding;
    if (this.padTop < 0) this.padTop = this.padding;
    if (this.padBottom < 0) this.padBottom = this.padding;
  }
}

// ===========================================================================
// DrawBlurSpin — Java DrawBlurSpin.java
// ===========================================================================

/** Java DrawBlurSpin.java L10-12 (fields), L23-25 (draw), L33-36 (load). */
export class DrawBlurSpin implements DrawBlockLike {
  region: TextureRegion | null = null;
  blurRegion: TextureRegion | null = null;
  suffix = '';
  rotateSpeed = 1;
  x = 0;
  y = 0;
  blurThresh = 0.7;

  constructor(suffix = '', speed = 1) {
    this.suffix = suffix;
    this.rotateSpeed = speed;
  }

  draw(build: DrawerBuild): void {
    this.resolve(build.block);
    spinSprite(
      build.warmup() > this.blurThresh ? this.blurRegion : this.region,
      build.x + this.x, build.y + this.y,
      build.totalProgress() * this.rotateSpeed,
    );
  }

  load(block: Block): void {
    this.resolve(block);
  }

  private resolve(block: Block): void {
    if (this.region === null) this.region = findRegion(block.name + this.suffix);
    if (this.blurRegion === null) this.blurRegion = findRegion(block.name + this.suffix + '-blur');
  }
}

// ===========================================================================
// DrawFrames — Java DrawFrames.java (no vanilla users; API completeness)
// ===========================================================================

/** Java DrawFrames.java L10-15 (fields), L19-24 (draw), L33-38 (load). */
export class DrawFrames implements DrawBlockLike {
  frames = 3;
  interval = 5;
  sine = true;
  regions: (TextureRegion | null)[] = [];

  draw(build: DrawerBuild): void {
    this.load(build.block);
    const idx = this.sine
      ? Math.trunc(arcAbsin(build.totalProgress(), this.interval, this.frames - 0.001))
      : Math.trunc((build.totalProgress() / this.interval) % this.frames);
    const region = this.regions[idx];
    if (region !== null && region !== undefined) Draw.rect(region, build.x, build.y);
  }

  load(block: Block): void {
    // rebuild until every frame resolved (first load runs pre-atlas)
    if (this.regions.length === this.frames && this.regions.every((r) => r !== null)) return;
    this.regions = [];
    for (let i = 0; i < this.frames; i++) {
      this.regions.push(findRegion(block.name + '-frame' + i));
    }
  }
}

// ===========================================================================
// DrawParticles — Java DrawParticles.java
// ===========================================================================

/** Java DrawParticles.java L11-21 (fields), L24-61 (draw). */
export class DrawParticles implements DrawBlockLike {
  color = new Color().setHex('f2d585');
  sides = 12;
  x = 0;
  y = 0;
  alpha = 0.5;
  particles = 30;
  particleRotation = 0;
  particleLife = 70;
  particleRad = 7;
  particleSize = 3;
  fadeMargin = 0.4;
  rotateScl = 3;
  reverse = false;
  poly = false;
  particleInterp = Interp.powIn15;
  particleSizeInterp: (a: number) => number = Interp.slope;

  draw(build: DrawerBuild): void {
    if (build.warmup() > 0) {
      const a = this.alpha * build.warmup();

      Draw.color(this.color);

      const base = Time.time / this.particleLife;
      rand.setSeed(BigInt(build.id));
      for (let i = 0; i < this.particles; i++) {
        let fin = (rand.random(2) + base) % 1;
        if (this.reverse) fin = 1 - fin;
        const fout = 1 - fin;
        const angle = rand.random(360) + (Time.time / this.rotateScl) % 360;
        const len = this.particleRad * this.particleInterp(fout);

        Draw.alpha(a * (1 - arcCurve(fin, 1 - this.fadeMargin)));
        if (this.poly) {
          Fill.poly(
            build.x + this.x + trnsx(angle, len),
            build.y + this.y + trnsy(angle, len),
            this.sides,
            this.particleSize * this.particleSizeInterp(fin) * build.warmup(),
            this.particleRotation,
          );
        } else {
          Fill.circle(
            build.x + this.x + trnsx(angle, len),
            build.y + this.y + trnsy(angle, len),
            this.particleSize * this.particleSizeInterp(fin) * build.warmup(),
          );
        }
      }

      Draw.reset();
    }
  }
}

// ===========================================================================
// DrawSoftParticles — Java DrawSoftParticles.java
// ===========================================================================

/** Java DrawSoftParticles.java L13-20 (fields), L23-55 (draw), L58-62 (load). */
export class DrawSoftParticles implements DrawBlockLike {
  region: TextureRegion | null = null;
  color = new Color().setHex('e3ae6f');
  color2 = new Color().setHex('d04d46');
  x = 0;
  y = 0;
  alpha = 0.5;
  particles = 30;
  particleLife = 70;
  particleRad = 7;
  particleSize = 3;
  fadeMargin = 0.4;
  rotateScl = 1.5;
  particleInterp = Interp.powIn15;

  draw(build: DrawerBuild): void {
    if (build.warmup() > 0 && this.color.a > 0.001) {
      this.region = this.region ?? findRegion('circle-shadow');
      const region = this.region;
      if (region === null) return;
      const a = this.alpha * build.warmup();

      Draw.color(this.color, a);
      withAdditiveBlend(() => {
        const base = Time.time / this.particleLife;
        rand.setSeed(BigInt(build.id));
        for (let i = 0; i < this.particles; i++) {
          let fin = (rand.random(1) + base) % 1;
          let fout = 1 - fin;
          fin = 1 - fin;
          fout = 1 - fout;

          const angle = rand.random(360) + (Time.time / this.rotateScl) % 360;
          const col = rand.random(1);
          Draw.tintLerp(this.color, this.color2, col);
          const len = this.particleRad * this.particleInterp(fout);
          Draw.alpha(a * (1 - arcCurve(fin, 1 - this.fadeMargin)));
          const r = this.particleSize * fin * build.warmup() * 2;
          Draw.rect(
            region,
            build.x + this.x + trnsx(angle, len),
            build.y + this.y + trnsy(angle, len),
            r, r,
          );
        }
      });
      Draw.reset();
    }
  }

  load(_block: Block): void {
    this.region = findRegion('circle-shadow');
  }
}

// ===========================================================================
// DrawPulseShape — Java DrawPulseShape.java
// ===========================================================================

/** Java Geometry.d4(i) — the 4 cardinal offsets. */
const d4x = [1, 0, -1, 0];
const d4y = [0, 1, 0, -1];

/** Java DrawPulseShape.java L14-18 (fields), L28-53 (draw). */
export class DrawPulseShape implements DrawBlockLike {
  color = Pal.accent.cpy();
  stroke = 2;
  timeScl = 100;
  minStroke = 0.2;
  x = 0;
  y = 0;
  radiusScl = 1;
  layer = -1;
  square = true;

  constructor(square?: boolean) {
    if (square !== undefined) this.square = square;
  }

  draw(build: DrawerBuild): void {
    const run = (): void => {
      const f = 1 - (Time.time / this.timeScl) % 1;
      const rad = (build.block.size * tilesize) / 2 * this.radiusScl;

      Draw.color(this.color);
      Lines.stroke((this.stroke * f + this.minStroke) * build.warmup());

      if (this.square) {
        Lines.square(build.x + this.x, build.y + this.y, Math.min(1 + (1 - f) * rad, rad));
      } else {
        // Java L41-47: shrinking/rotating diamond built from 4-8 line points
        const r = Math.max(0, Mathf.clamp(2 - f * 2, 0, 1) * rad - f - 0.2);
        const w = Mathf.clamp(0.5 - f, 0, 1) * rad * 2;
        Lines.beginLine();
        for (let i = 0; i < 4; i++) {
          Lines.linePoint(build.x + this.x + d4x[i] * r + d4y[i] * w, build.y + this.y + d4y[i] * r - d4x[i] * w);
          if (f < 0.5) {
            Lines.linePoint(build.x + this.x + d4x[i] * r - d4y[i] * w, build.y + this.y + d4y[i] * r + d4x[i] * w);
          }
        }
        Lines.endLineWrap(true);
      }

      Draw.reset();
    };

    if (this.layer > Layer.block) {
      drawZ(this.layer, run);
    } else {
      run();
    }
  }
}

// ===========================================================================
// DrawShape — Java DrawShape.java
// ===========================================================================

/** Java DrawShape.java L9-12 (fields), L15-24 (draw). */
export class DrawShape implements DrawBlockLike {
  color = Pal.accent.cpy();
  sides = 4;
  radius = 2;
  timeScl = 1;
  layer = -1;
  x = 0;
  y = 0;
  useWarmupRadius = false;

  draw(build: DrawerBuild): void {
    const run = (): void => {
      Draw.color(this.color);
      Fill.poly(
        build.x + this.x, build.y + this.y, this.sides,
        this.useWarmupRadius ? this.radius * build.warmup() : this.radius,
        build.totalProgress() * this.timeScl,
      );
      Draw.reset();
    };

    if (this.layer > Layer.block) {
      drawZ(this.layer, run);
    } else {
      run();
    }
  }
}

// ===========================================================================
// DrawLiquidOutputs — Java DrawLiquidOutputs.java
// ===========================================================================

/** Output-liquid stats carried by the crafter def (GenericCrafter.java). */
interface LiquidOutputsStats {
  outputLiquids?: { liquid: Liquid }[] | null;
  liquidOutputDirections?: number[] | null;
}

/** Java DrawLiquidOutputs.java L13-27 (draw), L44-55 (load). */
export class DrawLiquidOutputs implements DrawBlockLike {
  liquidOutputRegions: (TextureRegion | null)[][] = [];

  draw(build: DrawerBuild): void {
    const crafter = st<LiquidOutputsStats>(build.block);
    if (crafter.outputLiquids == null) return;
    this.load(build.block);

    for (let i = 0; i < crafter.outputLiquids.length; i++) {
      const side = crafter.liquidOutputDirections != null && crafter.liquidOutputDirections.length > i
        ? crafter.liquidOutputDirections[i]
        : -1;
      if (side !== -1) {
        const realRot = Mathf.mod(side + build.rotation, 4);
        const region = this.liquidOutputRegions[realRot > 1 ? 1 : 0]?.[i];
        if (region !== null && region !== undefined) Draw.rect(region, build.x, build.y, realRot * 90);
      }
    }
  }

  load(block: Block): void {
    const crafter = st<LiquidOutputsStats>(block);
    if (crafter.outputLiquids == null) {
      this.liquidOutputRegions = [];
      return;
    }
    // rebuild until every region resolved (first load runs pre-atlas)
    if (
      this.liquidOutputRegions.length === 2
      && this.liquidOutputRegions.every((arr) => arr.every((r) => r !== null))
    ) return;

    this.liquidOutputRegions = [[], []];
    for (let i = 0; i < crafter.outputLiquids.length; i++) {
      for (let j = 1; j <= 2; j++) {
        this.liquidOutputRegions[j - 1].push(findRegion(`${block.name}-${crafter.outputLiquids[i].liquid.name}-output${j}`));
      }
    }
  }
}

// ===========================================================================
// DrawHeatInput / DrawHeatOutput / DrawHeatRegion — Java world/draw files.
// (heat.ts has private copies of these for its own draw paths; the drawer
// classes here are the ones the Java drawer CHAINS reference — B1 note.)
// ===========================================================================

/** Java DrawHeatOutput.java L17-18 + DrawHeatInput.java L16-17 defaults. */
const HEAT_COLOR = new Color(1, 0.22, 0.22, 0.8);
const HEAT_PULSE = 0.3;
const HEAT_PULSE_SCL = 10;
/** Java DrawHeatOutput.glowMult (L18). */
const GLOW_MULT = 1.2;

/** Java heat pulse alpha: color.a * (1 - pulse + absin(scl, pulse)). */
function heatPulseAlpha(color: Color): number {
  return color.a * (1 - HEAT_PULSE + arcAbsin(Time.time, HEAT_PULSE_SCL, HEAT_PULSE));
}

/** Java `build instanceof HeatConsumer` — method-shaped duck check (heat.ts pattern). */
function asHeatConsumer(build: Building): { sideHeat(): number[]; heatRequirement(): number } | null {
  const s = (build as unknown as { sideHeat?: unknown }).sideHeat;
  const r = (build as unknown as { heatRequirement?: unknown }).heatRequirement;
  if (typeof s === 'function' && typeof r === 'function') {
    return build as unknown as { sideHeat(): number[]; heatRequirement(): number };
  }
  return null;
}

/** Java `build instanceof HeatBlock` — method-shaped duck check (heat.ts pattern). */
function asHeatBlock(build: Building): { heat(): number; heatFrac(): number } | null {
  const h = (build as unknown as { heat?: unknown }).heat;
  const f = (build as unknown as { heatFrac?: unknown }).heatFrac;
  if (typeof h === 'function' && typeof f === 'function') {
    return build as unknown as { heat(): number; heatFrac(): number };
  }
  return null;
}

/** Heat value for DrawHeatRegion — HeatCrafterBuild exposes `heatv` (heat.ts). */
function heatOf(build: Building): number {
  const producer = asHeatBlock(build);
  if (producer !== null) return producer.heat();
  return (build as unknown as { heatv?: number }).heatv ?? 0;
}

/** Java DrawHeatInput.java L14-19 (fields), L33-49 (draw), L52-54 (load). */
export class DrawHeatInput implements DrawBlockLike {
  suffix = '-heat';
  heatColor = HEAT_COLOR.cpy();

  constructor(suffix?: string) {
    if (suffix !== undefined) this.suffix = suffix;
  }

  draw(build: DrawerBuild): void {
    const consumer = asHeatConsumer(build);
    if (consumer === null) return;
    const region = findRegion(build.block.name + this.suffix);
    if (region === null) return;

    const side = consumer.sideHeat();
    const req = consumer.heatRequirement();
    // Java: Draw.z(Layer.blockAdditive) for the whole side loop (DrawHeatInput L33-49)
    drawZ(Layer.blockAdditive, () => {
      withAdditiveBlend(() => {
        for (let i = 0; i < 4; i++) {
          if (side[i] > 0) {
            Draw.color(this.heatColor, (side[i] / req) * heatPulseAlpha(this.heatColor));
            Draw.rect(region, build.x, build.y, i * 90);
            Draw.color();
          }
        }
      });
    });
  }
}

/** Java DrawHeatOutput.java L15-21 (fields), L31-45 (draw), L53-57 (load). */
export class DrawHeatOutput implements DrawBlockLike {
  rotOffset = 0;
  drawGlow = true;
  heatColor = HEAT_COLOR.cpy();

  constructor(rotOffset?: number, drawGlow?: boolean) {
    if (rotOffset !== undefined) this.rotOffset = rotOffset;
    if (drawGlow !== undefined) this.drawGlow = drawGlow;
  }

  draw(build: DrawerBuild): void {
    const rotdeg = (build.rotation + this.rotOffset) * 90;
    const top = findRegion(`${build.block.name}${Mathf.mod(build.rotation + this.rotOffset, 4) > 1 ? '-top2' : '-top1'}`);
    if (top !== null) Draw.rect(top, build.x, build.y, rotdeg);

    const heater = asHeatBlock(build);
    if (heater !== null && heater.heat() > 0) {
      // Java: Draw.z(Layer.blockAdditive) for the heat + glow rects (DrawHeatOutput L38-45)
      drawZ(Layer.blockAdditive, () => {
        withAdditiveBlend(() => {
          Draw.color(this.heatColor, heater.heatFrac() * heatPulseAlpha(this.heatColor));
          const heat = findRegion(`${build.block.name}-heat`);
          if (heat !== null) Draw.rect(heat, build.x, build.y, rotdeg);
          // Java L40: Draw.color(Draw.getColor().mul(glowMult))
          const c = Draw.getColor();
          Draw.color(c.r * GLOW_MULT, c.g * GLOW_MULT, c.b * GLOW_MULT, c.a * GLOW_MULT);
          if (this.drawGlow) {
            const glow = findRegion(`${build.block.name}-glow`);
            if (glow !== null) Draw.rect(glow, build.x, build.y);
          }
          Draw.color();
        });
      });
    }
  }
}

/** Java DrawHeatRegion.java L13-18 (fields), L32-45 (draw), L48-50 (load). */
export class DrawHeatRegion implements DrawBlockLike {
  color = new Color(1, 0.22, 0.22, 0.8);
  pulse = 0.3;
  pulseScl = 10;
  layer: number = Layer.blockAdditive;
  suffix = '-glow';

  constructor(layerOrSuffix?: number | string) {
    if (typeof layerOrSuffix === 'number') this.layer = layerOrSuffix;
    else if (typeof layerOrSuffix === 'string') this.suffix = layerOrSuffix;
  }

  draw(build: DrawerBuild): void {
    const heat = heatOf(build);
    if (heat <= 0) return;
    const req = (build as unknown as { heatRequirement?: () => number }).heatRequirement;
    const requirement = typeof req === 'function' ? req.call(build) : 10;

    const region = findRegion(build.block.name + this.suffix);
    if (region === null) return;
    // Java: Draw.z(Layer.blockAdditive), then z=layer if layer > 0 (DrawHeatRegion L32-45)
    drawZ(this.layer > 0 ? this.layer : Layer.blockAdditive, () => {
      withAdditiveBlend(() => {
        Draw.color(
          this.color,
          Mathf.clamp(heat / requirement, 0, 1) * (this.color.a * (1 - this.pulse + arcAbsin(Time.time, this.pulseScl, this.pulse))),
        );
        Draw.rect(region, build.x, build.y);
        Draw.color();
      });
    });
  }
}

// ===========================================================================
// wiring — attachDrawer (pinHeatBuild-style buildType pin + instance patch)
// ===========================================================================

/**
 * Attach a Java drawer chain to a block. Mirrors the Java block classes'
 * `drawer.draw(this)` dispatch:
 *  - GenericCrafter.java L192-199 (GenericCrafterBuild.draw/drawLight)
 *  - PowerGenerator.java L99-101 + L145-148 (GeneratorBuild.draw/drawLight)
 *  - Separator.java L104-111, RegenProjector.java L206-213, Battery.java L71-81
 *
 * `block.buildType` is pinned with a getter (heat.ts pinHeatBuild pattern):
 *  - rows that heat.ts already pinned (accessor present) keep their factory —
 *    apply.ts's later attach() writes are absorbed exactly like pinHeatBuild;
 *  - plain rows store apply.ts's later attach() factory and wrap it, so the
 *    behavior class (ConsumeGeneratorBuild etc.) is preserved and its draw()
 *    is replaced by the drawer chain (which itself contains DrawDefault).
 */
export function attachDrawer(
  block: Block,
  drawers: DrawBlockLike[],
  afterDraw?: (build: DrawerBuild) => void,
): void {
  const chain = new DrawMulti(drawers);
  for (const d of drawers) d.load?.(block);

  const desc = Object.getOwnPropertyDescriptor(block, 'buildType');
  const heatPinned = desc !== undefined && typeof desc.get === 'function';
  let inner: (() => Building) | null = heatPinned
    ? (desc.get as () => () => Building)()
    : typeof block.buildType === 'function'
      ? block.buildType
      : null;

  const wrapped = (): Building => {
    const build = inner !== null ? inner() : new Building();
    // Java: draw() { drawer.draw(this); } — full replacement (chain includes
    // DrawDefault for the base region). drawLight keeps the original
    // implementation then runs the chain lights (GeneratorBuild.drawLight
    // pattern: super.drawLight() + drawer.drawLight(this)).
    const origLight = build.drawLight.bind(build);
    build.draw = (): void => {
      if (!canDraw()) return;
      chain.draw(build as DrawerBuild);
      afterDraw?.(build as DrawerBuild);
    };
    build.drawLight = (): void => {
      origLight();
      chain.drawLight(build as DrawerBuild);
    };
    return build;
  };

  Object.defineProperty(block, 'buildType', {
    get: () => wrapped,
    set: (factory: () => Building) => {
      if (!heatPinned) inner = factory;
    },
    configurable: true,
    enumerable: true,
  });
}

/**
 * Java Blocks.java L2780-2796 + VariableReactor.java L102-114 — the flux
 * reactor draws the drawer chain (super.draw()) and THEN the instability
 * flash on the '-lights' region. heat.ts's VariableReactorBuild.draw contains
 * both; this hook re-adds the flash when the drawer chain replaces draw.
 * (Cross-ref: heat.ts L821-839 — B1 owner may dedupe.)
 */
const FLUX_FLASH_COLOR2 = new Color().setHex('89e8b6');

export function fluxReactorFlash(building: Building): void {
  const build = building as DrawerBuild;
  const b = build as unknown as { instability: number; flash: number };
  const flashThreshold = 0.01;
  if (b.instability <= flashThreshold) return;
  if (!state.isPaused) {
    b.flash += (1 + ((b.instability - flashThreshold) / (1 - flashThreshold)) * 7) * Time.delta;
  }
  const t = (b.instability - flashThreshold) / (1 - flashThreshold);
  const lights = findRegion(`${build.block.name}-lights`);
  if (lights === null) return;
  // Java: Draw.z(Layer.blockAdditive) — the flash renders in the sorted batch
  // above the block pass (units still draw above it at groundUnit=60).
  drawZ(Layer.blockAdditive, () => {
    withAdditiveBlend(() => {
      Draw.colorLerp(Color.red, FLUX_FLASH_COLOR2, arcAbsin(b.flash, 8, 1));
      Draw.alpha(0.4 * Mathf.clamp(t * 4, 0, 1));
      Draw.rect(lights, build.x, build.y);
      Draw.color();
    });
  });
}

/** Java double-brace initializer `{{ field = value; }}` — terse wiring helper. */
export function tweak<T extends object>(drawer: T, fields: Partial<T>): T {
  Object.assign(drawer, fields);
  return drawer;
}

/** Common drawer constructors for one-line content rows. */
export const dr = {
  default: (): DrawDefault => new DrawDefault(),
  region: (suffix = '', rotateSpeed = 0, spinSprite = false): DrawRegion => new DrawRegion(suffix, rotateSpeed, spinSprite),
  flame: (color?: string): DrawFlame => new DrawFlame(color),
  fade: (): DrawFade => new DrawFade(),
  weave: (): DrawWeave => new DrawWeave(),
  liquidRegion: (liquid?: Liquid): DrawLiquidRegion => new DrawLiquidRegion(liquid),
  liquidTile: (liquid?: Liquid, padding?: number): DrawLiquidTile => new DrawLiquidTile(liquid, padding),
  blurSpin: (suffix: string, speed: number): DrawBlurSpin => new DrawBlurSpin(suffix, speed),
  warmupRegion: (): DrawWarmupRegion => new DrawWarmupRegion(),
  glow: (layerOrSuffix?: number | string): DrawGlowRegion => new DrawGlowRegion(layerOrSuffix),
  plasma: (): DrawPlasma => new DrawPlasma(),
  power: (suffix?: string): DrawPower => new DrawPower(suffix),
  pistons: (): DrawPistons => new DrawPistons(),
  heatInput: (suffix?: string): DrawHeatInput => new DrawHeatInput(suffix),
  heatOutput: (rotOffset?: number, drawGlow?: boolean): DrawHeatOutput => new DrawHeatOutput(rotOffset, drawGlow),
  heatRegion: (layerOrSuffix?: number | string): DrawHeatRegion => new DrawHeatRegion(layerOrSuffix),
  liquidOutputs: (): DrawLiquidOutputs => new DrawLiquidOutputs(),
};
