/**
 * power2.ts — Erekir/Serpulo power additions (W10-B3, gap G4 power family).
 *
 * Java sources (Mindustry v159.7 @ c9686eb5):
 *   world/blocks/power/ImpactReactor.java — impact-reactor warmup^5 model
 *   world/blocks/power/PowerDiode.java    — one-way battery-graph transfer
 *   world/blocks/power/PowerGenerator.java — GeneratorBuild explosion (L108-142)
 *   world/draw/DrawPlasma.java            — impact reactor plasma visuals
 *
 * The flux-reactor (VariableReactor) and neoplasia-reactor (HeaterGenerator)
 * builds live in world/blocks/heat.ts (W10-B1) and are wired by W10-B1-R2 —
 * they are intentionally NOT duplicated here.
 *
 * Wiring: content/blocks.ts rows `impact-reactor` / `diode` set
 * `block.buildType` directly (the W10-C1 defense-row pattern); apply.ts only
 * gap()s these names, which never touches buildType, so the row wiring
 * survives the later attach pass.
 */
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Reads, Writes } from '@/game/arc/util/io';
import { Draw } from '@/game/arc/graphics/batch';
import { Color } from '@/game/arc/graphics/color';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { Events, Trigger } from '@/game/mindustry/core/events';
import { Building } from '../building';
import { Effect } from '../../entities/effects';
import { Damage } from '../../entities/bullets';
import { LAccess } from '../../logic/logic';
import type { LAccessE } from '../../logic/logic';
import { GeneratorBuild } from './powerblocks';
import {
  Timers,
  canDraw,
  findRegion,
  lerpDelta,
  playSound,
  runEffect,
  st,
  BehaviorBuild,
} from './behavior-bridge';

const tilesize = Vars.tilesize;

// ===========================================================================
// stat interfaces (carried by content/blocks-def.ts + row overrides)
// ===========================================================================

/** Java ImpactReactor.java fields (L18-20 + ctor L36-41 + PowerGenerator L29-40). */
export interface ImpactReactorStats {
  powerProduction?: number;
  /** Java default 0.001 (L19). */
  warmupSpeed?: number;
  /** Java default 60 (L20; Blocks.java L2637 sets 140). */
  itemDuration?: number;
  explosionRadius?: number;
  explosionDamage?: number;
  explosionMinWarmup?: number;
  explodeEffect?: string;
  explodeSound?: string;
  /** Java ctor L36-37 — not on the stat carrier; behavior default = Java value. */
  explosionShake?: number;
  explosionShakeDuration?: number;
}

// ===========================================================================
// ImpactReactor — Java ImpactReactor.java
// ===========================================================================

/** Java DrawPlasma.java L18: plasma1 = ffd06b, plasma2 = ff361b. */
const IMPACT_PLASMA1 = new Color().setHex('ffd06b');
const IMPACT_PLASMA2 = new Color().setHex('ff361b');
/** Java DrawPlasma.java L17: plasmas = 4, suffix = "-plasma-". */
const IMPACT_PLASMAS = 4;

/**
 * Java ImpactReactor.ImpactReactorBuild (L74-135) on top of the shared
 * GeneratorBuild (powerblocks.ts — PowerGenerator.GeneratorBuild).
 */
export class ImpactReactorBuild extends GeneratorBuild {
  /** Java field `warmup` (L75; Building.warmup() is a method in this port). */
  warmupv = 0;
  /** Java field `totalProgress` (L75). */
  totalProgressv = 0;

  private get istats(): ImpactReactorStats {
    return st<ImpactReactorStats>(this.block);
  }

  updateTile(): void {
    // Java ImpactReactor.java L78-101
    if (this.efficiency >= 0.9999 && this.power!.status >= 0.99) {
      // L80: prevOut — was the reactor's production at/below its own draw last tick?
      const prevOut = this.block.consPower !== null && this.getPowerProduction() <= this.block.consPower.requestedPower(this);

      this.warmupv = lerpDelta(this.warmupv, 1, (this.istats.warmupSpeed ?? 0.001) * this.timeScaleValue());
      if (Mathf.equal(this.warmupv, 1, 0.001)) {
        this.warmupv = 1;
      }

      // L87-89: production overtook consumption → impactPower trigger
      if (!prevOut && this.block.consPower !== null && this.getPowerProduction() > this.block.consPower.requestedPower(this)) {
        Events.fireTrigger(Trigger.impactPower);
      }

      // L91-93: burn one blast compound per itemDuration
      if (this.timer(Timers.use, (this.istats.itemDuration ?? 60) / this.timeScaleValue())) {
        this.consume();
      }
    } else {
      // L95: cool-down lerp at fixed 1%/tick
      this.warmupv = lerpDelta(this.warmupv, 0, 0.01);
    }

    // L98
    this.totalProgressv += this.warmupv * Time.delta;

    // L100: quintic ramp — the reactor only reaches full output asymptotically
    this.productionEfficiency = Math.pow(this.warmupv, 5);
  }

  override warmup(): number {
    // Java L103-106
    return this.warmupv;
  }

  override totalProgress(): number {
    // Java L108-111
    return this.totalProgressv;
  }

  override ambientVolume(): number {
    // Java L113-116
    return this.warmupv;
  }

  override sense(sensor: LAccessE): number {
    // Java L118-122
    if (sensor === LAccess.heat) return this.warmupv;
    return super.sense(sensor);
  }

  // ---- Java PowerGenerator.GeneratorBuild L108-142 (reactor explosion) ----

  shouldExplode(): boolean {
    // Java L117-119 (warmup() = the ImpactReactorBuild override)
    return this.warmup() >= (this.istats.explosionMinWarmup ?? 0);
  }

  createExplosion(): void {
    // Java PowerGenerator L121-142
    if (!this.shouldExplode()) return;

    if ((this.istats.explosionDamage ?? 0) > 0) {
      // Java L124: Damage.damage(x, y, explosionRadius * tilesize, explosionDamage) — no team
      Damage.damage(null, this.x, this.y, (this.istats.explosionRadius ?? 12) * tilesize, this.istats.explosionDamage ?? 0);
    }

    // Java ImpactReactor ctor L40-41
    runEffect(this.istats.explodeEffect ?? 'impactReactorExplosion', this.x, this.y);
    playSound(this.istats.explodeSound ?? 'explosionReactor2', this.x, this.y);

    // Java ctor L36-37: explosionShake 6 / duration 16 (fields absent from the
    // stat carrier — defaults here are the Java ctor values).
    const shake = this.istats.explosionShake ?? 6;
    if (shake > 0) {
      Effect.shake(shake, this.istats.explosionShakeDuration ?? 16, this.x, this.y);
    }

    // Java L130-136: explosionPuddles — impact reactor has no puddle liquid → none.
  }

  override onDestroyed(): void {
    // Java PowerGenerator L109-115
    super.onDestroyed();
    if (state.rules.reactorExplosions) {
      this.createExplosion();
    }
  }

  draw(): void {
    if (!canDraw()) return;
    // Java ImpactReactor ctor L34: drawer = DrawMulti(DrawRegion("-bottom"),
    // DrawPlasma(), DrawDefault()) — DrawRegion bottom:
    const bottom = findRegion(`${this.block.name}-bottom`);
    if (bottom !== null) Draw.rect(bottom, this.x, this.y);

    // Java DrawPlasma.draw L36-47: 4 additive, counter-rotating plasma blobs
    if (Draw.batch !== null) {
      // arc Blending.additive (Blending.java L8): (SRC_ALPHA, ONE, ONE,
      // ONE_MINUS_SRC_ALPHA) — all four factors (W18-B1: alpha-channel pair
      // matters when drawn into FBOs, e.g. the effect buffer).
      Draw.batch.setBlendFunc(0x0302, 0x0001, 0x0001, 0x0303);
      for (let i = 0; i < IMPACT_PLASMAS; i++) {
        const region = findRegion(`${this.block.name}-plasma-${i}`);
        if (region === null) continue;
        // L39: r = width * scl() - 3 + absin(time, 2+i, 5 - i*0.5); scl() is 1
        const r = region.width * 1 - 3 + Mathf.absin(Time.time, 2 + i, 5 - i * 0.5);
        // L41-42
        Draw.colorLerp(IMPACT_PLASMA1, IMPACT_PLASMA2, i / IMPACT_PLASMAS);
        Draw.alpha((0.3 + Mathf.absin(Time.time, 2 + i * 2, 0.3 + i * 0.05)) * this.warmup());
        Draw.rect(region, this.x, this.y, r, r, this.totalProgress() * (12 + i * 6));
      }
      Draw.color();
      Draw.batch.blend();
    }

    // DrawDefault:
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
  }

  write(write: Writes): void {
    // Java L125-128: super (productionEfficiency, generateTime) then warmup
    super.write(write);
    write.f(this.warmupv);
  }

  read(read: Reads, revision: number): void {
    // Java L130-134
    super.read(read, revision);
    this.warmupv = read.f();
  }
}

// ===========================================================================
// PowerDiode — Java PowerDiode.java
// ===========================================================================

/**
 * Java PowerDiode.PowerDiodeBuild (L48-83): one-way battery equalization
 * between the power graphs on the back and front sides. The block itself is
 * insulated (def ctor) so the two graphs stay separate; each tick it sends
 * half of the difference toward the equalized battery percentage.
 */
export class PowerDiodeBuild extends BehaviorBuild {
  updateTile(): void {
    // Java PowerDiode.java L56-82
    super.updateTile();

    const front = this.front();
    const back = this.back();
    if (this.tile === null || front === null || back === null || back.block === null || front.block === null || !back.block.hasPower || !front.block.hasPower || back.team !== this.team || front.team !== this.team) return;

    const backGraph = back.power!.graph;
    const frontGraph = front.power!.graph;
    if (backGraph === frontGraph) return;

    const backStored = backGraph.getBatteryStored();
    const backCapacity = backGraph.getTotalBatteryCapacity();
    const frontStored = frontGraph.getBatteryStored();
    const frontCapacity = frontGraph.getTotalBatteryCapacity();

    // L70: only transfer from the fuller side (NaN comparisons fall through,
    // matching Java float semantics for battery-less graphs)
    if (backStored / backCapacity <= frontStored / frontCapacity) return;

    const targetPercentage = (frontStored + backStored) / (frontCapacity + backCapacity);

    // L75: send half of the difference
    let amount = (targetPercentage * frontCapacity - frontStored) / 2;

    // L78: prevent sending more than the front can handle
    amount = Mathf.clamp(amount, 0, frontCapacity - frontStored);

    backGraph.transferPower(-amount);
    frontGraph.transferPower(amount);
  }

  draw(): void {
    if (!canDraw()) return;
    // Java PowerDiode.java L50-53: unrotated base + rotated arrow overlay
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y, 0);
    const arrow = findRegion(`${this.block.name}-arrow`);
    if (arrow !== null) Draw.rect(arrow, this.x, this.y, this.block.rotate ? this.rotdeg() : 0);
  }

  /**
   * Java PowerDiode.bar(Building) L44-45 — battery fraction of a side's graph
   * (used by the back/front UI bars; per-block bar registry is the hud wave).
   */
  sideBarFraction(build: Building | null): number {
    return build !== null && build.block !== null && build.block.hasPower && build.power !== null
      ? build.power.graph.getLastPowerStored() / build.power.graph.getTotalBatteryCapacity()
      : 0;
  }
}
