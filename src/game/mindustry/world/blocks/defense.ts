/**
 * defense.ts — behavior classes for defense blocks (W3-N).
 * Java sources:
 *   world/blocks/defense/{Wall,Door,MendProjector,OverdriveProjector}.java
 *   world/blocks/units/{RepairTower,RepairTurret}.java
 *
 * Notes:
 * - Plain walls have no building behavior in Java (lightning deflection is a
 *   bullet-collision callback owned by the entities wave) — they keep the
 *   default Building.
 * - Doors chain-link groups and toggle solidity via config.
 * - MendProjector/OverdriveProjector iterate world.builds() for targets
 *   (Java uses the block indexer; equivalent while the map is small).
 */
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Reads, Writes } from '@/game/arc/util/io';
import { Draw, Lines } from '@/game/arc/graphics/batch';
import { Vars } from '@/game/mindustry/core/vars';
import { Building } from '../building';
import type { Block } from '../block';
import { world } from '../world';
import type { Tile } from '../tile';
import {
  BehaviorBuild,
  Timers,
  UnitRef,
  canDraw,
  findRegion,
  lerpDelta,
  playSound,
  queryUnits,
  runEffect,
  st,
} from './behavior-bridge';

const tilesize = Vars.tilesize;

// ===========================================================================
// stat interfaces (populated by content/blocks-def.ts)
// ===========================================================================

export interface MendProjectorStats {
  reload?: number;
  range?: number;
  healPercent?: number;
  phaseBoost?: number;
  phaseRangeBoost?: number;
  useTime?: number;
  baseColor?: number;
  phaseColor?: number;
  mendSound?: string;
}

export interface OverdriveProjectorStats {
  reload?: number;
  range?: number;
  speedBoost?: number;
  speedBoostPhase?: number;
  phaseRangeBoost?: number;
  useTime?: number;
  hasBoost?: boolean;
  baseColor?: number;
  phaseColor?: number;
}

export interface RepairTowerStats {
  range?: number;
  healAmount?: number;
  refreshInterval?: number;
}

export interface RepairTurretStats {
  repairRadius?: number;
  repairSpeed?: number;
  /** coolant support (acceptCoolant) */
  acceptCoolant?: boolean;
  coolantMultiplier?: number;
}

// ===========================================================================
// Wall — no behavior (default Building); kept for the attach registry.
// ===========================================================================

export class WallBuild extends BehaviorBuild {}

// ===========================================================================
// Door
// ===========================================================================

export class DoorBuild extends BehaviorBuild {
  open = false;
  chained: DoorBuild[] = [];

  onProximityAdded(): void {
    super.onProximityAdded();
    this.updateChained();
  }

  onProximityRemoved(): void {
    super.onProximityRemoved();

    for (const b of this.proximity) {
      if (b instanceof DoorBuild) {
        b.updateChained();
      }
    }
  }

  origin(): DoorBuild {
    return this.chained.length === 0 ? this : this.chained[0];
  }

  updateChained(): void {
    this.chained = [];
    const doorQueue: DoorBuild[] = [this];
    const seen = new Set<DoorBuild>([this]);

    while (doorQueue.length > 0) {
      const next = doorQueue.pop()!;
      this.chained.push(next);

      for (const b of next.proximity) {
        if (b instanceof DoorBuild && !seen.has(b)) {
          seen.add(b);
          doorQueue.unshift(b);
        }
      }
    }
  }

  checkSolid(): boolean {
    return !this.open;
  }

  tapped(): void {
    if (!this.origin().timer(Timers.toggle, 60)) {
      return;
    }
    this.configure(!this.open);
  }

  config(): boolean {
    return this.open;
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.open ? `${this.block.name}-open` : this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
  }

  write(write: Writes): void {
    write.bool(this.open);
  }

  read(read: Reads, _revision: number): void {
    this.open = read.bool();
  }
}

/** Config handler for doors (Boolean). */
export function doorConfig(build: Building, value: unknown): void {
  const b = build as DoorBuild;
  const open = value === true;

  playSound('door', b.x, b.y);

  for (const entity of b.chained.length === 0 ? [b] : b.chained) {
    // skip doors with things in them (units standing inside — entities wave)
    if (entity.open === open) continue;
    entity.open = open;
  }
}

// ===========================================================================
// MendProjector (mender, mend-projector)
// ===========================================================================

export class MendProjectorBuild extends BehaviorBuild {
  heat = 0;
  /** -1 = not yet randomized (Java field init: Mathf.random(reload)). */
  charge = -1;
  phaseHeat = 0;
  smoothEfficiency = 0;

  get reload(): number {
    return st<MendProjectorStats>(this.block).reload ?? 250;
  }

  get range(): number {
    return st<MendProjectorStats>(this.block).range ?? 60;
  }

  get useTime(): number {
    return st<MendProjectorStats>(this.block).useTime ?? 400;
  }

  updateTile(): void {
    const stats = st<MendProjectorStats>(this.block);
    if (this.charge < 0) this.charge = Math.random() * this.reload;
    const canHeal = !this.checkSuppression();

    this.smoothEfficiency = lerpDelta(this.smoothEfficiency, this.efficiency, 0.08);
    this.heat = lerpDelta(this.heat, this.efficiency > 0 && canHeal ? 1 : 0, 0.08);
    this.charge += this.heat * this.delta();

    this.phaseHeat = lerpDelta(this.phaseHeat, this.optionalEfficiency, 0.1);

    if (this.optionalEfficiency > 0 && this.timer(Timers.use, this.useTime / this.timeScaleValue()) && canHeal) {
      this.consume();
    }

    if (this.charge >= this.reload && canHeal) {
      const realRange = this.range + this.phaseHeat * (stats.phaseRangeBoost ?? 0);
      this.charge = 0;

      let any = false;

      this.eachBlockIn(realRange, (other) => other.damaged() && !other.isHealSuppressed(), (other) => {
        other.heal((other.maxHealth * ((stats.healPercent ?? 1) + this.phaseHeat * (stats.phaseBoost ?? 0))) / 100 * this.efficiency);
        other.recentlyHealed();
        any = true;
      });

      if (any) {
        playSound(stats.mendSound ?? 'mend', this.x, this.y, 1, 1);
      }
    }
  }

  /** indexer.eachBlock stand-in: scan world builds within range. */
  protected eachBlockIn(range: number, pred: (b: Building) => boolean, cons: (b: Building) => void): void {
    for (const other of world.builds()) {
      if (other === this || other.team !== this.team) continue;
      if (other.dst2(this.x, this.y) <= range * range && pred(other)) {
        cons(other);
      }
    }
  }

  draw(): void {
    if (!canDraw()) return;
    const base = findRegion(this.block.name);
    if (base !== null) Draw.rect(base, this.x, this.y);
    if (this.heat > 0.01) {
      const top = findRegion(`${this.block.name}-top`);
      if (top !== null) {
        Draw.color('#84f491');
        Draw.rect(top, this.x, this.y);
        Draw.color();
      }
    }
  }

  write(write: Writes): void {
    write.f(this.heat);
    write.f(this.phaseHeat);
  }

  read(read: Reads, _revision: number): void {
    this.heat = read.f();
    this.phaseHeat = read.f();
  }
}

// ===========================================================================
// OverdriveProjector (overdrive-projector, overdrive-dome)
// ===========================================================================

export class OverdriveProjectorBuild extends BehaviorBuild {
  heat = 0;
  /** -1 = not yet randomized (Java field init: Mathf.random(reload)). */
  charge = -1;
  phaseHeat = 0;
  smoothEfficiency = 0;
  useProgress = 0;

  get reload(): number {
    return st<OverdriveProjectorStats>(this.block).reload ?? 60;
  }

  get range(): number {
    return st<OverdriveProjectorStats>(this.block).range ?? 80;
  }

  get useTime(): number {
    return st<OverdriveProjectorStats>(this.block).useTime ?? 300;
  }

  updateTile(): void {
    const stats = st<OverdriveProjectorStats>(this.block);
    if (this.charge < 0) this.charge = Math.random() * this.reload;

    this.smoothEfficiency = lerpDelta(this.smoothEfficiency, this.efficiency, 0.08);
    this.heat = lerpDelta(this.heat, this.efficiency > 0 ? 1 : 0, 0.08);
    this.charge += this.heat * Time.delta;

    if (stats.hasBoost !== false) {
      this.phaseHeat = lerpDelta(this.phaseHeat, this.optionalEfficiency, 0.1);
    }

    if (this.charge >= this.reload) {
      const realRange = this.range + this.phaseHeat * (stats.phaseRangeBoost ?? 0);

      this.charge = 0;
      for (const other of world.builds()) {
        if (other === this || other.team !== this.team) continue;
        if (other.dst2(this.x, this.y) <= realRange * realRange && other.block!.canOverdrive) {
          other.applyBoost(this.realBoost(), this.reload + 1);
        }
      }
    }

    if (this.efficiency > 0) {
      this.useProgress += this.delta();
    }

    if (this.useProgress >= this.useTime) {
      this.consume();
      this.useProgress %= this.useTime;
    }
  }

  realBoost(): number {
    const stats = st<OverdriveProjectorStats>(this.block);
    return ((stats.speedBoost ?? 1.5) + this.phaseHeat * (stats.speedBoostPhase ?? 0.75)) * this.efficiency;
  }

  draw(): void {
    if (!canDraw()) return;
    const base = findRegion(this.block.name);
    if (base !== null) Draw.rect(base, this.x, this.y);
    if (this.heat > 0.01) {
      const top = findRegion(`${this.block.name}-top`);
      if (top !== null) {
        Draw.color('#ffb98c');
        Draw.rect(top, this.x, this.y);
        Draw.color();
      }
    }
  }

  write(write: Writes): void {
    write.f(this.heat);
    write.f(this.phaseHeat);
  }

  read(read: Reads, _revision: number): void {
    this.heat = read.f();
    this.phaseHeat = read.f();
  }
}

// ===========================================================================
// RepairTower (unit-repair-tower, erekir)
// ===========================================================================

export class RepairTowerBuild extends BehaviorBuild {
  refresh = Math.random() * 12;
  /** Java field `warmup` (renamed: Building.warmup() is a method in the port). */
  warmupv = 0;
  /** Java field `totalProgress` (renamed: Building.totalProgress() is a method in the port). */
  totalProgressv = 0;
  targets: UnitRef[] = [];

  get range(): number {
    return st<RepairTowerStats>(this.block).range ?? 80;
  }

  updateTile(): void {
    const stats = st<RepairTowerStats>(this.block);

    if (this.potentialEfficiency > 0 && (this.refresh += Time.delta) >= (stats.refreshInterval ?? 12)) {
      this.targets.length = 0;
      this.refresh = 0;
      this.targets = queryUnits(this.team, this.x, this.y, this.range, (u) => u.isValid() && !u.dead && u.damaged() && u.team.id === this.team.id);
    }

    if (this.checkSuppression()) {
      this.warmupv = 0;
      return;
    }

    let any = false;
    if (this.efficiency > 0) {
      for (const target of this.targets) {
        if (target.damaged()) {
          target.heal((stats.healAmount ?? 1) * this.edelta());
          any = true;
        }
      }
    }

    this.warmupv = lerpDelta(this.warmupv, any ? this.efficiency : 0, 0.08);
    this.totalProgressv += Time.delta / 120;
  }

  shouldConsume(): boolean {
    return this.targets.length > 0;
  }

  draw(): void {
    if (!canDraw()) return;
    const base = findRegion(this.block.name);
    if (base !== null) Draw.rect(base, this.x, this.y);
    if (this.warmupv > 0.001) {
      const mod = this.totalProgressv % 1;
      Draw.color('#8df8ff');
      Lines.stroke(3 * (1 - mod) * this.warmupv);
      Lines.circle(this.x, this.y, this.range * mod);
      Draw.color();
    }
  }

  override warmup(): number {
    return this.warmupv;
  }
}

// ===========================================================================
// RepairTurret (repair-point, repair-turret)
// ===========================================================================

export class RepairPointBuild extends BehaviorBuild {
  target: UnitRef | null = null;
  offsetX = 0;
  offsetY = 0;
  strength = 0;
  /** float rotation in degrees (Java RotBlock buildRotation). */
  repairRotation = 90;

  version(): number {
    return 1;
  }

  write(write: Writes): void {
    // Java RepairTurret.RepairTurretBuild: super + f(rotation).
    write.f(this.repairRotation);
  }

  read(read: Reads, revision: number): void {
    if (revision >= 1) {
      this.repairRotation = read.f();
    }
  }

  get repairRadius(): number {
    return st<RepairTurretStats>(this.block).repairRadius ?? 90;
  }

  get repairSpeed(): number {
    return st<RepairTurretStats>(this.block).repairSpeed ?? 0.2;
  }

  updateTile(): void {
    const stats = st<RepairTurretStats>(this.block);
    let multiplier = 1;
    if (stats.acceptCoolant === true && this.liquids != null && this.liquids.currentAmount() > 0.01) {
      multiplier = 1 + this.liquids.current().heatCapacity * (stats.coolantMultiplier ?? 1) * this.optionalEfficiency;
    }

    if (this.target != null && (this.target.dead || !this.target.isValid() || this.dst(this.target.x, this.target.y) - this.target.hitSize / 2 > this.repairRadius || !this.target.damaged())) {
      this.target = null;
    }

    if (this.target == null) {
      this.offsetX = 0;
      this.offsetY = 0;
    }

    let healed = false;

    if (this.target == null && this.timer(Timers.target, 14)) {
      this.findTarget();
    }

    if (this.target != null && this.efficiency > 0) {
      const angle = angleBetween(this.x, this.y, this.target.x + this.offsetX, this.target.y + this.offsetY);
      if (angleDiff(this.repairRotation, angle) < 30) {
        healed = true;
        this.target.heal(this.repairSpeed * this.strength * this.edelta() * multiplier);
      }
      this.repairRotation = rotateToward(this.repairRotation, angle, 0.5 * this.efficiency * this.timeScaleValue());
    }

    this.strength = lerpDelta(this.strength, healed ? 1 : 0, 0.08 * Time.delta);
  }

  protected findTarget(): void {
    const units = queryUnits(this.team, this.x, this.y, this.repairRadius, (u) => u.isValid() && !u.dead && u.damaged() && u.team.id === this.team.id);
    // closest damaged unit
    let best: UnitRef | null = null;
    let bestDst = Infinity;
    for (const u of units) {
      const d = (u.x - this.x) ** 2 + (u.y - this.y) ** 2;
      if (d < bestDst) {
        bestDst = d;
        best = u;
      }
    }
    this.target = best;
    if (best != null) {
      this.offsetX = Mathf.range(best.hitSize / 2);
      this.offsetY = Mathf.range(best.hitSize / 2);
    }
  }

  shouldConsume(): boolean {
    return this.target != null;
  }

  shouldAmbientSound(): boolean {
    return this.target != null && this.efficiency > 0;
  }

  draw(): void {
    if (!canDraw()) return;
    const base = findRegion(this.block.name);
    if (base !== null) Draw.rect(base, this.x, this.y);
    const turret = findRegion(`${this.block.name}-preview`) ?? findRegion(this.block.name);
    if (turret !== null) Draw.rect(turret, this.x, this.y, this.repairRotation - 90);
    if (this.strength > 0.01 && this.target != null) {
      Draw.color('#8df8ff');
      Lines.stroke(1);
      Lines.line(this.x, this.y, this.target.x + this.offsetX, this.target.y + this.offsetY);
      Draw.color();
    }
  }
}

// helpers
function angleBetween(x1: number, y1: number, x2: number, y2: number): number {
  let ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  if (ang < 0) ang += 360;
  return ang;
}

function angleDiff(a: number, b: number): number {
  let d = Math.abs(a - b) % 360;
  if (d > 180) d = 360 - d;
  return d;
}

function rotateToward(cur: number, to: number, speed: number): number {
  if (angleDiff(cur, to) > 0.001) {
    const sign = Math.sign(((to - cur) % 360 + 540) % 360 - 180);
    cur += sign * Math.min(speed, angleDiff(cur, to));
  }
  return ((cur % 360) + 360) % 360;
}

/** runEffect re-export for apply-time wiring. */
export function defenseEffect(name: string, x: number, y: number): void {
  runEffect(name, x, y);
}
