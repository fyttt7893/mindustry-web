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
 *   eachBlockIn follows BlockIndexer.eachBlock semantics (W11-F1): circle
 *   filter within(range + hitSize/2), privileged skipped, SELF included
 *   (vanilla menders self-heal).
 *
 * W10-C1 additions (shields & defense turrets):
 *   world/blocks/defense/ForceProjector.java   (force-projector)
 *   world/blocks/defense/BaseShield.java       (shield-projector / large-shield-projector)
 *   world/blocks/defense/ShockwaveTower.java   (shockwave-tower)
 *   world/blocks/defense/Radar.java            (radar — fog reveal stubbed until G10)
 *   world/blocks/defense/turrets/PointDefenseTurret.java (segment)
 *   world/blocks/defense/BuildTurret.java      (build-tower)
 *   + core/Logic.java L42-66 (team ghost-block plan queue) and
 *     world/blocks/ConstructBlock.java L278-437 (construction accounting).
 */
import { Mathf, Rect, Vec2 } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Reads, Writes } from '@/game/arc/util/io';
import { Color } from '@/game/arc/graphics/color';
import { Draw, Fill, Lines } from '@/game/arc/graphics/batch';
import type { TextureRegion } from '@/game/arc/graphics/region';
import { Vars } from '@/game/mindustry/core/vars';
import { state } from '@/game/mindustry/core/state';
import { fogControl } from '@/game/mindustry/game/fogcontrol';
import { rgbaPacked } from '@/game/mindustry/core/teams';
import type { BlockPlan, Team } from '@/game/mindustry/core/teams';
import { Events, Trigger, BlockDestroyEvent, BlockBuildEndEvent } from '@/game/mindustry/core/events';
import { Layer, drawZ } from '@/game/mindustry/graphics/layer';
import { queueZDraw } from '@/game/mindustry/graphics/blockrenderer'; // W21-B1: RepairPoint/BuildTurret turret-layer queues
// W27-C2: MindustryX zone-transparency prefs (mods/mdtx/settings.ts — the
// shared read-only SettingsV2 roster; defaults 0 → these draws are skipped,
// zero behavior difference with the mod layer off).
import {
  overdriveZoneTransparencyPref,
  mendZoneTransparencyPref,
} from '@/game/mods/mdtx/settings';
import { Drawf } from '@/game/mindustry/graphics/drawf';
import { Angles2, Groups } from '@/game/mindustry/entities/groups';
import { Effect, Fx, FxFlags, Pal } from '@/game/mindustry/entities/effects';
import { LAccess, LAccessE, ContentLike } from '../../logic/logic';
import { writeObject, readObject } from '../../io/typeio';
import { content, ContentType } from '@/game/mindustry/core/content';
import { control } from '@/game/mindustry/input/inputhandler';
import { Building } from '../building';
import type { Block } from '../block';
import { ConsumeItems, ConsumeLiquidBase, BlockStatus } from '../block';
import { world } from '../world';
import type { Tile } from '../tile';
import { Point2 } from '../tile';
import type { Bullet } from '../../entities/bullets';
import { TurretBuild } from './turrets';
// W27-C5: MindustryX game-rule read-gates (mdtx-domain helper).
import { staticShieldsBorderActive } from '@/game/mods/mdtx/gamerules';
import {
  Timers,
  UnitRef,
  angleTo,
  canDraw,
  chanceDelta,
  findRegion,
  lerpDelta,
  moveTowardAngle,
  playSound,
  queryUnits,
  randomRange,
  runEffect,
  st,
  trnsx,
  trnsy,
  BehaviorBuild,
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
  /** MendProjector.java L27-28 — Color (blocks-def MendProjectorBlock field). */
  baseColor?: Color;
  phaseColor?: Color;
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
  /** OverdriveProjector.java L30-31 — Color (blocks-def OverdriveProjectorBlock field). */
  baseColor?: Color;
  phaseColor?: Color;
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

  override sense(sensor: LAccessE): number {
    // Java: DoorBuild.sense (Door.java L88-91) — `enabled` reads the OPEN
    // state, not the Building.enabled flag (logic `sensor door@enabled`).
    if (sensor === LAccess.enabled) return this.open ? 1 : 0;
    return super.sense(sensor);
  }

  override control(type: LAccessE, p1: number | unknown, _p2: number, _p3: number, _p4: number): void {
    // Java: DoorBuild.control (Door.java L94-104) — `control door@enabled 0/1`
    // OPENS/CLOSES the door (chain-toggles via configureAny); it must NOT
    // fall through to Building.control, which would set the enabled flag
    // instead and permanently disable the door. Guards: same-state no-op +
    // origin toggle-timer 80f (the Units.anyEntities "don't close on a unit"
    // check is a known entities-wave limitation, see doorConfig).
    if (type === LAccess.enabled && typeof p1 === 'number') {
      const shouldOpen = !Mathf.zero(p1);
      if (this.open === shouldOpen || !this.origin().timer(Timers.toggle, 80)) {
        return;
      }
      this.configureAny(shouldOpen);
      return;
    }
    super.control(type, p1, _p2, _p3, _p4);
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

/** Java MendProjector.baseColor default (L23) — 84f491. */
const mendBaseColor = new Color().setHex('84f491');

/** Scratch for the mend-zone color (Java Tmp.c1 in patch 0015). */
const mendZoneTmp = new Color();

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
      const baseColor = stats.baseColor ?? mendBaseColor;

      this.eachBlockIn(realRange, (other) => other.damaged() && !other.isHealSuppressed(), (other) => {
        other.heal((other.maxHealth * ((stats.healPercent ?? 1) + this.phaseHeat * (stats.phaseBoost ?? 0))) / 100 * this.efficiency);
        other.recentlyHealed();
        // Java L117: per-block heal pulse FX (round-5 complaint #3 "effects missing").
        Fx.healBlockFull.at(other.x, other.y, other.block!.size, baseColor, other.block!);
        any = true;
      });

      if (any) {
        playSound(stats.mendSound ?? 'mend', this.x, this.y, 1, 1);
      }
    }
  }

  override sense(sensor: LAccessE): number {
    // Java sense(LAccess.progress) (L122-125)
    if (sensor === LAccess.progress) return Mathf.clamp(this.charge / this.reload);
    return super.sense(sensor);
  }

  drawSelect(): void {
    // Java: MendProjector.java L132-138 — corner-select every block in range
    // (baseColor 84f491, pulsing alpha) + dashed range circle.
    const stats = st<MendProjectorStats>(this.block);
    const baseColor = stats.baseColor ?? mendBaseColor;
    const realRange = this.range + this.phaseHeat * (stats.phaseRangeBoost ?? 0);
    this.eachBlockIn(realRange, () => true, (other) => {
      Drawf.selected(other.tileX, other.tileY, other.block!, selTmpColor.setc(baseColor).aof(Mathf.absin(4, 1)));
    });
    Drawf.dashCircle(this.x, this.y, realRange, baseColor);
  }

  /** indexer.eachBlock stand-in: scan world builds within range.
   * Java BlockIndexer.eachBlock (L328-358): circle filter
   * `within(wx, wy, range + b.hitSize()/2)`, skips privileged builds, and does
   * NOT exclude self — vanilla menders/overdrives self-heal/boost (W11-F1). */
  protected eachBlockIn(range: number, pred: (b: Building) => boolean, cons: (b: Building) => void): void {
    for (const other of world.builds()) {
      if (other.team !== this.team) continue;
      const reach = range + other.hitSize() / 2;
      if (other.dst2(this.x, this.y) <= reach * reach && !other.block!.privileged && pred(other)) {
        cons(other);
      }
    }
  }

  draw(): void {
    if (!canDraw()) return;
    const base = findRegion(this.block.name);
    if (base !== null) Draw.rect(base, this.x, this.y);

    // MindustryX patch 0015 (HR RenderExt overdriveZone mendZone —
    // MendProjector.java draw prefix): ACTIVE mend projectors draw their
    // effective range as a dashed circle when block.mendZoneTransparency is
    // above 2% (RenderExt.java L122 reads the 0..100 slider /100 → alpha).
    {
      const zoneAlpha = mendZoneTransparencyPref.get() / 100;
      if (this.status() === BlockStatus.active && zoneAlpha > 0.02) {
        const mstats = st<MendProjectorStats>(this.block);
        const realRange = this.range + this.phaseHeat * (mstats.phaseRangeBoost ?? 0);
        const zoneColor = mendZoneTmp.setc(mstats.baseColor ?? mendBaseColor);
        if (this.phaseHeat > 0) zoneColor.lerp(mstats.phaseColor ?? mendBaseColor, 0.5);
        Draw.color(zoneColor, zoneAlpha);
        Lines.dashCircle(this.x, this.y, realRange);
        Draw.reset();
      }
    }

    // Java draw (L131-145): phase-lerped top + pulsing square outline
    // (base region above = drawCached/super.draw stand-in; Lod.l2/alpha2 are
    // desktop-true so both halves draw).
    const top = findRegion(`${this.block.name}-top`);
    if (top !== null) {
      const stats = st<MendProjectorStats>(this.block);
      const f = 1 - (Time.time / 100) % 1;
      const baseColor = stats.baseColor ?? mendBaseColor;
      const phaseColor = stats.phaseColor ?? baseColor;

      Draw.colorLerp(baseColor, phaseColor, this.phaseHeat);
      Draw.alpha(this.heat * Mathf.absin(Time.time, 50 / Mathf.PI2, 1) * 0.5);
      Draw.rect(top, this.x, this.y);
      Draw.alpha(1);
      Lines.stroke((2 * f + 0.2) * this.heat);
      Lines.square(this.x, this.y, Math.min(1 + (1 - f) * this.block.size * tilesize / 2, this.block.size * tilesize / 2));
      Draw.reset();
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

/**
 * RegenProjectorBuild — the persistence twin of Java RegenProjector.
 *
 * Java RegenProjectorBuild (RegenProjector.java L108-215) has NO write/read
 * override and NO version(): a vanilla regen-projector entity chunk contains
 * ONLY the base Building data (writeBase/readBase). The port reuses the
 * MendProjectorBuild behavior for the continuous heal (apply.ts
 * approximation), but MendProjectorBuild.read consumes 8 extra bytes
 * (f heat, f phaseHeat — Java MendProjector.java L167-177), desyncing the
 * read stream of every vanilla save that contains a regen-projector:
 * "Failed to read tile entity of block: regen-projector: Out of bounds
 * access" (origin / caldera-erekir / siege, 3/3 — W27-A1 mapscan). This
 * subclass keeps the behavior and persists NOTHING extra, exactly like Java
 * (W27-A2R F2).
 */
export class RegenProjectorBuild extends MendProjectorBuild {
  /** Java RegenProjectorBuild has no write() override → base-only chunk. */
  override write(_write: Writes): void {}

  /** Java RegenProjectorBuild has no read() override → base-only chunk. */
  override read(_read: Reads, _revision: number): void {}
}

// ===========================================================================
// OverdriveProjector (overdrive-projector, overdrive-dome)
// ===========================================================================

/** arc Geometry.d4 (Geometry.java L9-14): cardinal directions CCW from +x. */
const d4dirs = [
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
];

/** Scratch for drawSelect colors (Java Tmp.c1). */
const selTmpColor = new Color();

/** Java OverdriveProjector baseColor/phaseColor defaults (L30-31). */
const overdriveBaseColor = new Color().setHex('feb380');
const overdrivePhaseColor = new Color().setHex('ffd59e');

/** MindustryX patch 0015 (Layer.java): `overdrive = 127` — the overdrive-zone
 * layer, between shields (125) and weather (130); Renderer.java blits it
 * through the shield effect buffer upstream. The port queues it on the
 * layer.ts z-queue (flushed before the fog composite) — the same sorted-batch
 * slot. */
const OVERDRIVE_LAYER = 127;

/** Java RepairTower.glowColor default (RepairTower.java L23):
 *  Pal.heal.cpy().a(0.5f) — heal = 98ffa9 (Pal.java L77). */
const healHalfAlpha = new Color().setHex('98ffa9').aof(0.5);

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
      // Java L110: indexer.eachBlock(this, realRange, other -> other.block.canOverdrive, …)
      // — includes SELF (eachBlockIn semantics; overdrive blocks opt out via
      // canOverdrive=false, not a self-skip) (W11-F1).
      for (const other of world.builds()) {
        if (other.team !== this.team) continue;
        const reach = realRange + other.hitSize() / 2;
        if (other.dst2(this.x, this.y) <= reach * reach && !other.block!.privileged && other.block!.canOverdrive) {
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

  /** indexer.eachBlock stand-in (same semantics as MendProjector's —
   * BlockIndexer.eachBlock L328-358: circle filter within(range + hitSize/2),
   * privileged skipped, SELF included; W11-F1). */
  protected eachBlockIn(range: number, pred: (b: Building) => boolean, cons: (b: Building) => void): void {
    for (const other of world.builds()) {
      if (other.team !== this.team) continue;
      const reach = range + other.hitSize() / 2;
      if (other.dst2(this.x, this.y) <= reach * reach && !other.block!.privileged && pred(other)) {
        cons(other);
      }
    }
  }

  drawSelect(): void {
    // Java: OverdriveProjector.java L128-134 — corner-select every overdrivable
    // block in range (baseColor, pulsing alpha) + dashed range circle.
    const stats = st<OverdriveProjectorStats>(this.block);
    const baseColor = stats.baseColor ?? overdriveBaseColor;
    const realRange = this.range + this.phaseHeat * (stats.phaseRangeBoost ?? 0);
    this.eachBlockIn(realRange, (other) => other.block!.canOverdrive, (other) => {
      Drawf.selected(other.tileX, other.tileY, other.block!, selTmpColor.setc(baseColor).aof(Mathf.absin(4, 1)));
    });
    Drawf.dashCircle(this.x, this.y, realRange, baseColor);
  }

  draw(): void {
    if (!canDraw()) return;
    const stats = st<OverdriveProjectorStats>(this.block);
    // Java: OverdriveProjector.java L137-159 (Lod.l2 desktop-true, alpha2 = 1).
    const base = findRegion(this.block.name);
    if (base !== null) Draw.rect(base, this.x, this.y);

    // MindustryX patch 0015 (OverdriveProjector.java draw L147-161): the
    // overdrive-zone circle — boosted projectors (realBoost() > 1) draw their
    // effective range at Layer.overdrive (127) when block.overdriveZoneTransparency
    // is above 0 (RenderExt.java L121 reads the 0..100 slider /100 → alpha).
    {
      const zoneAlpha = overdriveZoneTransparencyPref.get() / 100;
      if (this.realBoost() > 1 && zoneAlpha > 0) {
        const realRange = this.range + this.phaseHeat * (stats.phaseRangeBoost ?? 0);
        const zoneColor = this.phaseHeat > 0.2
          ? (stats.phaseColor ?? overdrivePhaseColor)
          : (stats.baseColor ?? overdriveBaseColor);
        drawZ(OVERDRIVE_LAYER, () => {
          if (FxFlags.animateShields) {
            // Java: drawn into the effectBuffer + Shaders.shield (the animated
            // shield shader); the port approximates it as the direct fill —
            // the same deviation as ForceBuild.drawShield's animateShields
            // branch (no shield shader in this port).
            Draw.color(zoneColor);
            Fill.circle(this.x, this.y, realRange);
          } else {
            Draw.color(zoneColor, zoneAlpha);
            Lines.circle(this.x, this.y, realRange);
            Draw.alpha(zoneAlpha * 0.2);
            Fill.circle(this.x, this.y, realRange);
          }
          Draw.reset();
        });
      }
    }

    const top = findRegion(`${this.block.name}-top`);
    if (top !== null) {
      const f = 1 - (Time.time / 100) % 1;

      // Java L143-144: Draw.color(baseColor, phaseColor, phaseHeat) — feb380
      // → ffd59e by phase boost (blocks-def OverdriveProjectorBlock fields).
      Draw.colorLerp(stats.baseColor ?? overdriveBaseColor, stats.phaseColor ?? overdrivePhaseColor, this.phaseHeat);
      Draw.alpha(this.heat * Mathf.absin(Time.time, 50 / Mathf.PI2, 1) * 0.5);
      Draw.rect(top, this.x, this.y);
      Draw.alpha(1);

      // Java L146-157: animated corner brackets collapsing onto the block.
      Lines.stroke((2 * f + 0.1) * this.heat);
      const r = Math.max(0, Mathf.clamp(2 - f * 2) * (this.block.size * tilesize) / 2 - f - 0.2);
      const w = Mathf.clamp(0.5 - f) * this.block.size * tilesize;
      Lines.beginLine();
      for (let i = 0; i < 4; i++) {
        const d = d4dirs[i];
        Lines.linePoint(this.x + d.x * r + d.y * w, this.y + d.y * r - d.x * w);
        if (f < 0.5) {
          Lines.linePoint(this.x + d.x * r - d.y * w, this.y + d.y * r + d.x * w);
        }
      }
      Lines.endLineWrap(true);
      Draw.reset();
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
    // Java: RepairTowerBuild.draw (RepairTower.java L95-108).
    if (!canDraw()) return;
    const base = findRegion(this.block.name);
    if (base !== null) Draw.rect(base, this.x, this.y);
    if (this.warmupv <= 0.001) return;

    // Java L99-106: circle + spinning square at Draw.z(Layer.effect) = 110 —
    // ABOVE all blocks/ground units/bullets, under flying units. W21-B1:
    // queued via drawZ (the renderer flushes <115 after the bullets pass);
    // was drawn inline during the block pass (under everything).
    // Vanilla colors: circleColor = Pal.heal (98ffa9, Pal.java L77);
    // circleStroke 3 / squareRad 3 / squareSpinScl 0.8 (RepairTower.java L24).
    const mod = this.totalProgressv % 1;
    const x = this.x, y = this.y;
    const warmup = this.warmupv;
    const range = this.range;
    drawZ(Layer.effect, () => {
      Draw.z(Layer.effect);
      Draw.color(Pal.heal);
      Lines.stroke(3 * (1 - mod) * warmup);
      Lines.circle(x, y, range * mod);
      Draw.color(Pal.heal);
      // Fill.square 4-arg rotated overload — ported as Fill.squareRot (arc
      // Fill.java L74-83)
      Fill.squareRot(x, y, 3 * warmup, Time.time / 0.8);
      Draw.reset();
    });

    // Java L108: Drawf.additive(glow, glowColor, ...) at Layer.blockAdditive
    // — glowColor = Pal.heal.cpy().a(0.5f) (L23), glowMag 0.5 / glowScl 8 (L24).
    const glowRegion = findRegion(`${this.block.name}-glow`);
    if (glowRegion !== null) {
      drawfAdditive(glowRegion, healHalfAlpha, warmup * (1 - 0.5 + Mathf.absin(Time.time, 8, 0.5)), this.x, this.y, 0, Layer.blockAdditive);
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

  /** Java RepairTurretBuild.status (RepairTurret.java L226-227):
   *  `Mathf.equal(potentialEfficiency, 0f, 0.01f) ? BlockStatus.noInput :
   *  super.status()` — a repair point with no power shows noInput instead of
   *  the generic blink. */
  status(): BlockStatus {
    if (Mathf.equal(this.potentialEfficiency, 0, 0.01)) return BlockStatus.noInput;
    return super.status();
  }

  shouldAmbientSound(): boolean {
    return this.target != null && this.efficiency > 0;
  }

  draw(): void {
    // Java: RepairTurret.RepairPointBuild.draw (RepairTurret.java L164-171)
    // + drawBeam (L110-151).
    if (!canDraw()) return;
    const base = findRegion(this.block.name);
    if (base !== null) Draw.rect(base, this.x, this.y);

    // Java L167-169: barrel at Draw.z(Layer.turret) = 50 — above every
    // block, under ground units — with its drop shadow. W21-B1: queued via
    // queueZDraw (the old inline draw ran during the block pass, in tile
    // order); the shadow (Java: Drawf.shadow(region, x - size/2, y - size/2,
    // rotation - 90)) was missing entirely.
    const turret = findRegion(`${this.block.name}-preview`) ?? findRegion(this.block.name);
    if (turret !== null) {
      const x = this.x, y = this.y;
      const rotation = this.repairRotation - 90;
      const half = this.block.size / 2;
      queueZDraw(Layer.turret, () => {
        Draw.z(Layer.turret);
        Drawf.shadow(turret, x - half, y - half, rotation);
        Draw.rect(turret, x, y, rotation);
      });
    }

    // Java drawBeam L137-151: the beam at Draw.z(Layer.flyingUnit + 1) = 116
    // — ABOVE ALL units (RepairTurret.java L134 comment) — laserColor
    // default 98ffa9 (L53, = Pal.heal), laser top at +1.1. W21-B1: queued
    // via drawZ (was drawn inline during the block pass, under ground
    // units). Residual: Java's laser-white textured beam + rand-wobbled end
    // (L110-135); the port keeps the straight line approximation.
    if (this.strength > 0.01 && this.target != null) {
      const x = this.x, y = this.y;
      const tx = this.target.x + this.offsetX, ty = this.target.y + this.offsetY;
      drawZ(Layer.flyingUnit + 1, () => {
        Draw.z(Layer.flyingUnit + 1);
        Draw.color(Pal.heal);
        Lines.stroke(1);
        Lines.line(x, y, tx, ty);
        Draw.color();
        Draw.z(Layer.flyingUnit + 1.1);
        Draw.color(Color.white);
        Lines.stroke(0.5);
        Lines.line(x, y, tx, ty);
        Draw.color();
      });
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

// ===========================================================================
// W10-C1 — shields & defense turrets
// ===========================================================================

/**
 * W10-C1 timer ids. Each block owns an independent Interval (Java per-block
 * `timers` counter); ids only need to stay below `block.timers`, which the
 * content rows set to 7.
 */
export const DefenseTimers = {
  /** Java ForceProjector.timerUse (ForceProjector.java L31). */
  forceUse: 3,
  /** Java ShockwaveTower.timerCheck (ShockwaveTower.java L23). */
  waveCheck: 4,
  /** Java PointDefenseTurret.timerTarget (PointDefenseTurret.java L20). */
  pdTarget: 3,
  /** Java BuildTurret.timerTarget (BuildTurret.java L28). */
  btTarget: 3,
  /** Java BuildTurret.timerTarget2 (BuildTurret.java L28). */
  btTarget2: 4,
} as const;

// ---------------------------------------------------------------------------
// local geometry / draw helpers (arc + Drawf ports not in the shared modules)
// ---------------------------------------------------------------------------

/** Intersector.isInRegularPolygon (arc Intersector.java L111-119 + L180-193). */
function isInRegularPolygon(sides: number, cx: number, cy: number, radius: number, rotation: number, x: number, y: number): boolean {
  // even-odd raycast over the regular polygon's vertices (Java isInPolygon float[] variant)
  const poly = new Array<number>(sides * 2);
  for (let i = 0; i < sides; i++) {
    const a = (i * 360) / sides + rotation;
    poly[i * 2] = cx + Math.cos((a * Math.PI) / 180) * radius;
    poly[i * 2 + 1] = cy + Math.sin((a * Math.PI) / 180) * radius;
  }
  let oddNodes = false;
  const count = poly.length;
  let j = count - 2;
  for (let i = 0; i <= count - 2; i += 2) {
    const yi = poly[i + 1];
    const yj = poly[j + 1];
    if ((yi < y && yj >= y) || (yj < y && yi >= y)) {
      const xi = poly[i];
      if (xi + ((y - yi) / (yj - yi)) * (poly[j] - xi) < x) oddNodes = !oddNodes;
    }
    j = i;
  }
  return oddNodes;
}

/** Drawf.dashCircle (Drawf.java L398-404): thick gray + thin colored dashed ring. */
function drawfDashCircle(x: number, y: number, rad: number, color: Color): void {
  Lines.stroke(3, Pal.gray);
  Lines.dashCircle(x, y, rad);
  Lines.stroke(1, color);
  Lines.dashCircle(x, y, rad);
  Draw.reset();
}

/**
 * Drawf.additive (Drawf.java L183-192): additive-blended region draw.
 * (GL_SRC_ALPHA, GL_ONE) is arc Blending.additive; Draw.batch.blend() restores
 * normal blending (see unitrenderer.ts weapon heat for the same pattern).
 */
function drawfAdditive(region: TextureRegion, color: Color, alpha: number, x: number, y: number, rotation: number, layer: number): void {
  if (alpha <= 0.0001 || Draw.batch === null) return;
  const pz = Draw.z();
  Draw.z(layer);
  Draw.color(color, alpha * color.a);
  // arc Blending.additive (Blending.java L8) — all four factors:
  // (SRC_ALPHA, ONE, ONE, ONE_MINUS_SRC_ALPHA); alpha-channel pair keeps
  // destination alpha sane in FBOs (effect buffer), matching drawf.ts Drawf.additive.
  Draw.batch.setBlendFunc(0x0302, 0x0001, 0x0001, 0x0303);
  Draw.rect(region, x, y, rotation);
  Draw.batch.blend();
  Draw.color();
  Draw.z(pz);
}

/** Drawf.shadow(region, x, y, rotation) (Drawf.java L366-370, Pal.shadow Pal.java L63). */
function drawfShadowRegion(region: NonNullable<ReturnType<typeof findRegion>>, x: number, y: number, rotation: number): void {
  Draw.color(Pal.shadow);
  Draw.rect(region, x, y, rotation);
  Draw.color();
}

/** Drawf.buildBeam (Drawf.java L131-157) — beam from builder to construct site. */
const beamVecs: Vec2[] = [new Vec2(), new Vec2(), new Vec2(), new Vec2()];
function drawfBuildBeam(x: number, y: number, tx: number, ty: number, radius: number): void {
  const ang = Angles2.angle(x, y, tx, ty);

  beamVecs[0].set(tx - radius, ty - radius);
  beamVecs[1].set(tx + radius, ty - radius);
  beamVecs[2].set(tx - radius, ty + radius);
  beamVecs[3].set(tx + radius, ty + radius);

  // Java: Arrays.sort(vecs, comparingFloat(vec -> -angleDist(angle(x,y,vec), ang))) — descending
  beamVecs.sort(
    (a, b) =>
      Angles2.angleDist(Angles2.angle(x, y, b.x, b.y), ang) -
      Angles2.angleDist(Angles2.angle(x, y, a.x, a.y), ang)
  );

  // Geometry.findClosest(x, y, vecs)
  let close = beamVecs[0];
  let bestDst2 = Infinity;
  for (const v of beamVecs) {
    const d = (v.x - x) * (v.x - x) + (v.y - y) * (v.y - y);
    if (d < bestDst2) {
      bestDst2 = d;
      close = v;
    }
  }

  const x1 = beamVecs[0].x, y1 = beamVecs[0].y;
  const x2 = close.x, y2 = close.y;
  const x3 = beamVecs[1].x, y3 = beamVecs[1].y;

  if (FxFlags.animateShields) {
    if (close !== beamVecs[0] && close !== beamVecs[1]) {
      Fill.tri(x, y, x1, y1, x2, y2);
      Fill.tri(x, y, x3, y3, x2, y2);
    } else {
      Fill.tri(x, y, x1, y1, x3, y3);
    }
  } else {
    Lines.line(x, y, x1, y1);
    Lines.line(x, y, x3, y3);
  }
}

// ---------------------------------------------------------------------------
// stat interfaces (populated by content/blocks-def.ts)
// ---------------------------------------------------------------------------

export interface ForceProjectorStats {
  phaseUseTime?: number;
  phaseRadiusBoost?: number;
  phaseShieldBoost?: number;
  radius?: number;
  sides?: number;
  shieldRotation?: number;
  shieldHealth?: number;
  cooldownNormal?: number;
  cooldownLiquid?: number;
  cooldownBrokenBase?: number;
  coolantConsumption?: number;
  consumeCoolant?: boolean;
  crashDamageMultiplier?: number;
}

export interface BaseShieldStats {
  radius?: number;
  sides?: number;
}

export interface ShockwaveTowerStats {
  range?: number;
  reload?: number;
  bulletDamage?: number;
  falloffCount?: number;
  shake?: number;
  checkInterval?: number;
  cooldownMultiplier?: number;
  shootSound?: string;
}

export interface RadarStats {
  discoveryTime?: number;
  rotateSpeed?: number;
  fogRadius?: number;
  glowScl?: number;
  glowMag?: number;
}

export interface PointDefenseTurretStats {
  retargetTime?: number;
  beamEffect?: string;
  hitEffect?: string;
  shootEffect?: string;
  shootSound?: string;
  shootCone?: number;
  bulletDamage?: number;
  shootLength?: number;
}

export interface BuildTurretStats {
  targetInterval?: number;
  buildSpeed?: number;
  buildBeamOffset?: number;
  elevation?: number;
  heatColor?: Color;
}

// ===========================================================================
// ForceProjector (force-projector)
// ===========================================================================

/**
 * Java: world/blocks/defense/ForceProjector.java — ForceBuild.
 * Absorption happens HERE (Groups.bullet scan in updateTile), not in the
 * bullet damage path (ForceProjector.java L59-69, L258-266).
 */
export class ForceProjectorBuild extends BehaviorBuild {
  /** Java ForceBuild.broken (L165) — starts broken; shield charges up. */
  broken = true;
  buildup = 0;
  radscl = 0;
  hit = 0;
  /** Java ForceBuild.warmup (renamed: Building.warmup() is a method). */
  warmupv = 0;
  phaseHeat = 0;

  private get fpStats(): ForceProjectorStats {
    return st<ForceProjectorStats>(this.block);
  }

  /** Java itemConsumer — the phase-fabric ConsumeItems booster. */
  protected itemConsumer(): ConsumeItems | null {
    const c = this.block.findConsumer((x) => x instanceof ConsumeItems);
    return c instanceof ConsumeItems ? c : null;
  }

  /** Java coolantConsumer — the ConsumeCoolant booster (added by the content row). */
  protected coolantConsumer(): ConsumeLiquidBase | null {
    if (this.fpStats.consumeCoolant === false) return null;
    const c = this.block.findConsumer((x) => x instanceof ConsumeLiquidBase);
    return c instanceof ConsumeLiquidBase ? c : null;
  }

  /** Java ForceBuild.range (ForceProjector.java L285-287, Ranged.java L13): the
   * base classes have no range() slot — logic/lexecutor rangeOf() discovers this
   * duck-typed method dynamically, so no `override` is possible. */
  range(): number {
    return this.realRadius();
  }

  setProp(prop: LAccessE | ContentLike, value: number | unknown): void {
    // Java setProp (L168-175): `shield` charges/discharges by inverting the
    // remaining-health formula (higher shield value → lower buildup).
    if (prop === LAccess.shield && typeof value === 'number') {
      const s = this.fpStats;
      this.buildup = Math.max((s.shieldHealth ?? 700) + (s.phaseShieldBoost ?? 400) * this.phaseHeat - value, 0);
      return;
    }
    super.setProp(prop as LAccessE, value as number);
  }

  shouldAmbientSound(): boolean {
    // Java ForceBuild.shouldAmbientSound (L183-185)
    return !this.broken && this.realRadius() > 1;
  }

  onRemoved(): void {
    // Java ForceBuild.onRemoved (L188-192)
    const radius = this.realRadius();
    if (!this.broken && radius > 1) {
      runEffect('forceShrink', this.x, this.y, radius, this.team.colorPacked);
    }
    super.onRemoved();
  }

  pickedUp(): void {
    // Java ForceBuild.pickedUp (L195-198)
    super.pickedUp();
    this.radscl = 0;
    this.warmupv = 0;
  }

  override inFogTo(_viewer: Team | null): boolean {
    // Java: ForceBuild.inFogTo (ForceProjector.java L201-203) — force
    // projectors are always visible (their shield reaches past the fog).
    return false;
  }

  updateTile(): void {
    // Java ForceBuild.updateTile (L206-256)
    const s = this.fpStats;
    const shieldHealth = s.shieldHealth ?? 700;
    const itemConsumer = this.itemConsumer();
    const phaseValid = itemConsumer !== null && itemConsumer.efficiency(this) > 0;

    this.phaseHeat = lerpDelta(this.phaseHeat, phaseValid ? 1 : 0, 0.1);

    if (phaseValid && !this.broken && this.timer(DefenseTimers.forceUse, (s.phaseUseTime ?? 350) / this.timeScaleValue()) && this.efficiency > 0) {
      this.consume();
    }

    this.radscl = lerpDelta(this.radscl, this.broken ? 0 : this.warmupv, 0.05);

    if (chanceDelta((this.buildup / shieldHealth) * 0.1)) {
      runEffect('reactorsmoke', this.x + randomRange(tilesize / 2), this.y + randomRange(tilesize / 2));
    }

    this.warmupv = lerpDelta(this.warmupv, this.efficiency, 0.1);

    if (this.buildup > 0) {
      let scale = !this.broken ? (s.cooldownNormal ?? 1.75) : (s.cooldownBrokenBase ?? 0.35);

      const coolant = this.coolantConsumer();
      if (coolant !== null && coolant.efficiency(this) > 0) {
        coolant.updateConsumer(this);
        // Java L230: scale *= cooldownLiquid * (1f + (liquids.current().heatCapacity - 0.4f) * 0.9f)
        // (the coolant consumer being valid implies a current liquid exists)
        const heatCapacity = this.liquids !== null ? this.liquids.current().heatCapacity : 0.4;
        scale *= (s.cooldownLiquid ?? 1.5) * (1 + (heatCapacity - 0.4) * 0.9);
      }

      this.buildup -= this.delta() * scale;
    }

    if (this.broken && this.buildup <= 0) {
      this.broken = false;
    }

    if (this.buildup >= shieldHealth + (s.phaseShieldBoost ?? 400) * this.phaseHeat && !this.broken) {
      this.broken = true;
      this.buildup = shieldHealth;
      runEffect('shieldBreak', this.x, this.y, this.realRadius(), this.team.colorPacked);
      playSound('shieldBreak', this.x, this.y);
      if (this.team !== state.rules.defaultTeam) {
        Events.fireTrigger(Trigger.forceProjectorBreak);
      }
    }

    if (this.hit > 0) {
      this.hit -= (1 / 5) * Time.delta;
    }

    this.deflectBullets();
  }

  /** Java ForceBuild.deflectBullets + shieldConsumer (L59-69, L258-266). */
  deflectBullets(): void {
    const realRadius = this.realRadius();
    if (realRadius <= 0 || this.broken) return;

    const s = this.fpStats;
    const sides = s.sides ?? 6;
    const rotation = s.shieldRotation ?? 0;
    // Java: Groups.bullet.intersect(...) — snapshot, absorb() mutates the group
    const bullets = Groups.bullet.all.slice();
    for (const bullet of bullets) {
      if (
        bullet.team !== this.team &&
        bullet.type.absorbable &&
        !bullet.absorbed &&
        isInRegularPolygon(sides, this.x, this.y, realRadius, rotation, bullet.x, bullet.y)
      ) {
        bullet.absorb();
        // Java: hitSound.at(x, y, 1f + Mathf.range(0.1f), hitSoundVolume=0.12f)
        playSound('shieldHit', bullet.x, bullet.y, 0.12, 1 + randomRange(0.1));
        runEffect('absorb', bullet.x, bullet.y);
        this.hit = 1;
        // Java: bullet.type.shieldDamage(bullet) = damage * shieldDamageMultiplier
        // (BulletType.java L665-666)
        this.buildup += bullet.damage * bullet.type.shieldDamageMultiplier;
      }
    }
  }

  /**
   * Java ForceBuild.absorbExplosion (L269-277, ExplosionShield interface).
   * Nothing calls it yet in the port (explosion wave); kept for API parity.
   */
  absorbExplosion(ex: number, ey: number, damage: number): boolean {
    const s = this.fpStats;
    const absorb =
      !this.broken &&
      isInRegularPolygon(s.sides ?? 6, this.x, this.y, this.realRadius(), s.shieldRotation ?? 0, ex, ey);
    if (absorb) {
      runEffect('absorb', ex, ey);
      this.hit = 1;
      this.buildup += damage * (s.crashDamageMultiplier ?? 2);
    }
    return absorb;
  }

  /** Java ForceBuild.realRadius (L279-281). */
  realRadius(): number {
    const s = this.fpStats;
    return ((s.radius ?? 101.7) + this.phaseHeat * (s.phaseRadiusBoost ?? 80)) * this.radscl;
  }

  override sense(sensor: LAccessE): number {
    // Java sense (L283-289): heat → buildup (damage taken); shield → remaining
    // shield health (0 while broken). LExecutor only calls sense() — this is
    // what makes `sensor x@shield` / `x@heat` work (W11-F1).
    if (sensor === LAccess.heat) return this.buildup;
    if (sensor === LAccess.shield) {
      const s = this.fpStats;
      return this.broken ? 0 : Math.max((s.shieldHealth ?? 700) + (s.phaseShieldBoost ?? 400) * this.phaseHeat - this.buildup, 0);
    }
    return super.sense(sensor);
  }

  override warmup(): number {
    return this.warmupv;
  }

  overwrote(previous: Building[]): void {
    // Java ForceBuild.overwrote (L333-338): carry shield state when replaced
    const first = previous[0];
    if (first != null && first.block === this.block && first instanceof ForceProjectorBuild) {
      this.broken = first.broken;
      this.buildup = first.buildup;
    }
  }

  draw(): void {
    // Java ForceBuild.draw (L291-305)
    if (!canDraw()) return;
    const base = findRegion(this.block.name);
    if (base !== null) Draw.rect(base, this.x, this.y);

    const s = this.fpStats;
    if (this.buildup > 0) {
      const top = findRegion(`${this.block.name}-top`);
      if (top !== null) {
        drawfAdditive(top, Color.white, (this.buildup / (s.shieldHealth ?? 700)) * 0.75, this.x, this.y, 0, Layer.blockAdditive);
      }
    }

    this.drawShield();
  }

  /** Java ForceBuild.drawShield (L307-330). */
  drawShield(): void {
    if (this.broken) {
      Draw.reset();
      return;
    }
    const radius = this.realRadius();
    if (radius > 0.001) {
      const s = this.fpStats;
      const sides = s.sides ?? 6;
      const rotation = s.shieldRotation ?? 0;
      // Java: Draw.color(team.color, Color.white, Mathf.clamp(hit))
      const color = new Color().setc(this.team.color).lerp(Color.white, Mathf.clamp(this.hit, 0, 1));

      // queued at Layer.shields so the dome renders above blocks/units/bullets
      // (the block pass itself runs at Layer.block; Java Draw.sort equivalent)
      drawZ(Layer.shields + 0.001 * this.hit, () => {
        // W27-C5 (MindustryX patch 0017 "FR: staticShield", VarsX.kt L77
        // `staticShieldsBorder`): when the pref is on, the shield renders as
        // a STATIC boundary instead of the animated dome. Upstream skips the
        // shield.frag sin-wave distortion (u_static uniform) inside the
        // Layer.shields blit post-process — the port has no shield shader, so
        // the static materialization is the animateShields=false branch
        // (1.5px Lines.poly border + faint fill), forced regardless of the
        // vanilla "animated shields" graphics setting.
        if (FxFlags.animateShields && !staticShieldsBorderActive()) {
          Draw.z(Layer.shields + 0.001 * this.hit);
          Draw.color(color);
          Fill.poly(this.x, this.y, sides, radius, rotation);
        } else {
          Draw.z(Layer.shields);
          Draw.color(color);
          Lines.stroke(1.5);
          Draw.alpha(0.09 + Mathf.clamp(0.08 * this.hit, 0, 1));
          Fill.poly(this.x, this.y, sides, radius, rotation);
          Draw.alpha(1);
          Lines.poly(this.x, this.y, sides, radius, rotation);
        }
        Draw.reset();
      });
    } else {
      Draw.reset();
    }
  }

  write(write: Writes): void {
    // Java ForceBuild.write (L341-348)
    write.bool(this.broken);
    write.f(this.buildup);
    write.f(this.radscl);
    write.f(this.warmupv);
    write.f(this.phaseHeat);
  }

  read(read: Reads, _revision: number): void {
    // Java ForceBuild.read (L351-358)
    this.broken = read.bool();
    this.buildup = read.f();
    this.radscl = read.f();
    this.warmupv = read.f();
    this.phaseHeat = read.f();
  }
}

// ===========================================================================
// BaseShield (shield-projector, large-shield-projector — erekir)
// ===========================================================================

/** Java: world/blocks/defense/BaseShield.java — BaseShieldBuild. */
export class BaseShieldBuild extends BehaviorBuild {
  broken = false;
  hit = 0;
  smoothRadius = 0;

  private get bsStats(): BaseShieldStats {
    return st<BaseShieldStats>(this.block);
  }

  /** Java BaseShieldBuild.radius (L101-103). */
  radius(): number {
    return this.smoothRadius;
  }

  override inFogTo(_viewer: Team | null): boolean {
    // Java: BaseShieldBuild.inFogTo (BaseShield.java L120-123) — "always
    // visible due to their shield nature".
    return false;
  }

  updateTile(): void {
    // Java BaseShieldBuild.updateTile (L88-99)
    const radius = this.bsStats.radius ?? 200;
    this.smoothRadius = lerpDelta(this.smoothRadius, radius * this.efficiency, 0.05);

    const rad = this.radius();
    if (rad > 1) {
      // bulletConsumer (Java L27-36): absorb enemy absorbable bullets inside
      const bullets = Groups.bullet.all.slice();
      for (const bullet of bullets) {
        if (bullet.team !== this.team && bullet.type.absorbable && Angles2.within(bullet.x, bullet.y, this.x, this.y, rad)) {
          bullet.absorb();
          // Java TODO (L32-34): no effect/shield health yet — 1:1
        }
      }

      // unitConsumer (Java L38-57): repel/instakill enemy units.
      // Java Units.nearbyEnemies(team, x, y, radius, cons) (Units.java L482-488)
      // scans x±radius (the TS group helper takes a full SIDE length → ×2)
      // and filters to the circle within(x, y, radius + hitSize/2) (W11-F1 —
      // was x±(rad+10)/2, a halved extent).
      Groups.unit.nearbyEnemies(this.team, this.x, this.y, (rad + 10) * 2, (unit) => {
        if (!Angles2.within(unit.x, unit.y, this.x, this.y, rad + 10 + unit.hitSize / 2)) return;
        const overlapDst = unit.hitSize / 2 + rad - Angles2.dst(unit.x, unit.y, this.x, this.y);

        if (overlapDst > 0) {
          if (overlapDst > unit.hitSize * 1.5) {
            unit.kill();
          } else {
            // stop + push out (Java: vel.setZero() → arc Vec2 has no setZero in the port)
            unit.vel.set(0, 0);
            unit.move(
              tmpUnitVec.set(unit.x, unit.y).sub(this.x, this.y).nor().scl(overlapDst + 0.01).x,
              tmpUnitVec.y
            );

            if (chanceDelta(0.12 * Time.delta)) {
              // Java double-delta quirk: Mathf.chanceDelta(0.12f * Time.delta)
              runEffect('circleColorSpark', unit.x, unit.y, 0, this.team.colorPacked);
            }
          }
        }
      });
    }
  }

  drawSelect(): void {
    // Java BaseShieldBuild.drawSelect (L106-110)
    drawfDashCircle(this.x, this.y, this.bsStats.radius ?? 200, this.team.color);
  }

  draw(): void {
    // Java BaseShieldBuild.draw (L113-117)
    if (!canDraw()) return;
    const base = findRegion(this.block.name);
    if (base !== null) Draw.rect(base, this.x, this.y);
    this.drawShield();
  }

  /** Java BaseShieldBuild.drawShield (L125-146). */
  drawShield(): void {
    if (this.broken) {
      Draw.reset();
      return;
    }
    const radius = this.radius();
    const sides = this.bsStats.sides ?? 24;
    const color = new Color().setc(this.team.color).lerp(Color.white, Mathf.clamp(this.hit, 0, 1));

    drawZ(Layer.shields, () => {
      // W27-C5 (MindustryX patch 0017 + VarsX.kt L77 `staticShieldsBorder`):
      // pref on → static boundary line rendering (the animateShields=false
      // branch) instead of the animated shield dome — same wiring as
      // ForceProjectorBuild.drawShield above.
      if (FxFlags.animateShields && !staticShieldsBorderActive()) {
        Draw.z(Layer.shields);
        Draw.color(color);
        Fill.poly(this.x, this.y, sides, radius);
      } else {
        Draw.z(Layer.shields);
        Draw.color(color);
        Lines.stroke(1.5);
        Draw.alpha(0.09 + Mathf.clamp(0.08 * this.hit, 0, 1));
        Fill.poly(this.x, this.y, sides, radius);
        Draw.alpha(1);
        Lines.poly(this.x, this.y, sides, radius);
        Draw.reset();
      }
      // Java BaseShieldBuild.drawShield trailing Draw.reset() (L146) — runs
      // after both branches so the batch color never leaks team gold into
      // whatever draws next (W10-F8c; was missing).
      Draw.reset();
    });
  }

  version(): number {
    return 1;
  }

  write(write: Writes): void {
    // Java BaseShieldBuild.write (L154-159)
    write.f(this.smoothRadius);
    write.bool(this.broken);
  }

  read(read: Reads, revision: number): void {
    // Java BaseShieldBuild.read (L162-169)
    if (revision >= 1) {
      this.smoothRadius = read.f();
      this.broken = read.bool();
    }
  }
}

const tmpUnitVec = new Vec2();

// ===========================================================================
// ShockwaveTower (shockwave-tower)
// ===========================================================================

/** Java: world/blocks/defense/ShockwaveTower.java — ShockwaveTowerBuild. */
export class ShockwaveTowerBuild extends BehaviorBuild {
  /** Java field init: Mathf.random(reload) — -1 = not yet randomized. */
  reloadCounter = -1;
  heat = 0;
  waveTargets: Bullet[] = [];

  private get swStats(): ShockwaveTowerStats {
    return st<ShockwaveTowerStats>(this.block);
  }

  updateTile(): void {
    // Java ShockwaveTowerBuild.updateTile (L72-105)
    const s = this.swStats;
    const reload = s.reload ?? 90;
    if (this.reloadCounter < 0) this.reloadCounter = Math.random() * reload;

    if (
      this.potentialEfficiency > 0 &&
      (this.reloadCounter += this.edelta()) >= reload &&
      this.timer(DefenseTimers.waveCheck, s.checkInterval ?? 8)
    ) {
      this.waveTargets.length = 0;
      const range = s.range ?? 110;
      for (const b of Groups.bullet.all) {
        if (b.team !== this.team && b.type.hittable && Math.abs(b.x - this.x) <= range && Math.abs(b.y - this.y) <= range) {
          this.waveTargets.push(b);
        }
      }

      if (this.waveTargets.length > 0) {
        this.heat = 1;
        this.reloadCounter = 0;
        // Java L84: waveEffect.at(x, y, range, waveColor=Pal.accent) — runEffect
        // colors are packed rgba8888 ints (rgbaPacked is a free fn, not a Color method).
        runEffect('pointShockwave', this.x, this.y, range, rgbaPacked(Pal.accent));
        playSound(s.shootSound ?? 'shockwaveTower', this.x, this.y, 1, 1 + randomRange(0.15));
        // Java L86: Effect.shake(shake, shake, this) — position for camera falloff.
        Effect.shake(s.shake ?? 2, s.shake ?? 2, this.x, this.y);

        const bulletDamage = s.bulletDamage ?? 160;
        const waveDamage = Math.min(bulletDamage, (bulletDamage * (s.falloffCount ?? 20)) / this.waveTargets.length);

        for (const target of this.waveTargets) {
          if (target.damage > waveDamage) {
            target.damage -= waveDamage;
          } else {
            target.remove();
          }
          runEffect('hitSquaresColor', target.x, target.y, 0, rgbaPacked(Pal.accent));
        }

        if (this.team === state.rules.defaultTeam) {
          Events.fireTrigger(Trigger.shockwaveTowerUse);
        }
      }
    }

    this.heat = Mathf.clamp(this.heat - (Time.delta / reload) * (s.cooldownMultiplier ?? 1), 0, 1);
  }

  override sense(sensor: LAccessE): number {
    // Java sense (L109-115): progress → reload counter fraction, heat → heat.
    // The pre-existing progress() override is NOT called by the LExecutor
    // (lexecutor.ts SensorI → sense()), so @progress read null before (W11-F1).
    if (sensor === LAccess.progress) return this.reloadCounter / (this.swStats.reload ?? 90);
    if (sensor === LAccess.heat) return this.heat;
    return super.sense(sensor);
  }

  override progress(): number {
    // Java sense(LAccess.progress) (L111) — same value, method form (UI parity)
    return this.reloadCounter / (this.swStats.reload ?? 90);
  }

  override warmup(): number {
    return this.heat;
  }

  shouldConsume(): boolean {
    // Java ShockwaveTowerBuild.shouldConsume (L124-126)
    return this.reloadCounter < (this.swStats.reload ?? 90);
  }

  draw(): void {
    // Java ShockwaveTowerBuild.draw (L129-137)
    if (!canDraw()) return;
    const base = findRegion(this.block.name);
    if (base !== null) Draw.rect(base, this.x, this.y);

    const heatRegion = findRegion(`${this.block.name}-heat`);
    if (heatRegion !== null) {
      drawfAdditive(heatRegion, Pal.turretHeat, this.heat, this.x, this.y, 0, Layer.blockAdditive);
    }

    const potential = this.potentialEfficiency;
    const heat = this.heat;
    drawZ(Layer.effect, () => {
      Draw.z(Layer.effect);
      // Java: Draw.color(shapeColor f29c83, waveColor Pal.accent, Mathf.pow(heat, 2f))
      Draw.color(new Color().setHex('f29c83').lerp(Pal.accent, Math.pow(heat, 2)));
      Fill.poly(this.x, this.y, 4, 6 * potential, Time.time * 1);
      Draw.color();
    });
  }

  drawSelect(): void {
    // Java ShockwaveTowerBuild.drawSelect (L140-142)
    drawfDashCircle(this.x, this.y, this.swStats.range ?? 110, Pal.accent);
  }
}

// ===========================================================================
// Radar (radar)
// ===========================================================================

/** Java: world/blocks/defense/Radar.java — RadarBuild. Fog reveal stubbed (G10). */
export class RadarBuild extends BehaviorBuild {
  /** Java RadarBuild.progress (renamed: Building.progress() is a method). */
  radarProgress = 0;
  lastRadius = 0;
  smoothEfficiency = 1;
  /** Java RadarBuild.totalProgress (renamed: Building.totalProgress() is a method). */
  totalProgressv = 0;

  private get rdStats(): RadarStats {
    return st<RadarStats>(this.block);
  }

  override fogRadius(): number {
    // Java RadarBuild.fogRadius (L55-57)
    return (this.rdStats.fogRadius ?? 10) * this.radarProgress * this.smoothEfficiency;
  }

  updateTile(): void {
    // Java RadarBuild.updateTile (L60-72)
    this.smoothEfficiency = lerpDelta(this.smoothEfficiency, this.efficiency, 0.05);

    // Java L63-66: when the smoothed reveal radius changed by >= 0.5, the
    // team's fog buffers must be re-rendered (forceUpdate marks the team's
    // dynamicUpdated + pushes a static event).
    if (Math.abs(this.fogRadius() - this.lastRadius) >= 0.5) {
      fogControl.forceUpdate(this.team, this);
      this.lastRadius = this.fogRadius();
    }

    this.radarProgress += this.edelta() / (this.rdStats.discoveryTime ?? 600);
    this.radarProgress = Mathf.clamp(this.radarProgress, 0, 1);

    this.totalProgressv += this.efficiency * this.edelta();
  }

  override canPickup(): boolean {
    // Java RadarBuild.canPickup (L74-77) — radars may never be picked up.
    return false;
  }

  override progress(): number {
    // Java RadarBuild.progress (L93-95)
    return this.radarProgress;
  }

  override totalProgress(): number {
    return this.totalProgressv;
  }

  drawSelect(): void {
    // Java RadarBuild.drawSelect (L80-82)
    drawfDashCircle(this.x, this.y, this.fogRadius() * tilesize, Pal.accent);
  }

  draw(): void {
    // Java RadarBuild.draw (L85-90)
    if (!canDraw()) return;
    const s = this.rdStats;
    const rotateSpeed = s.rotateSpeed ?? 2;
    const rotation = rotateSpeed * this.totalProgressv;

    const base = findRegion(`${this.block.name}-base`);
    if (base !== null) Draw.rect(base, this.x, this.y);

    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y, rotation);

    const glow = findRegion(`${this.block.name}-glow`);
    if (glow !== null) {
      const glowScl = s.glowScl ?? 5;
      const glowMag = s.glowMag ?? 0.6;
      drawfAdditive(
        glow, Pal.turretHeat,
        1 * (1 - glowMag + Mathf.absin(Time.time, glowScl, glowMag)),
        this.x, this.y, rotation, Layer.blockAdditive
      );
    }
  }

  write(write: Writes): void {
    // Java RadarBuild.write (L98-102)
    write.f(this.radarProgress);
  }

  read(read: Reads, _revision: number): void {
    // Java RadarBuild.read (L105-109)
    this.radarProgress = read.f();
  }
}

// ===========================================================================
// PointDefenseTurret (segment)
// ===========================================================================

/** Java: world/blocks/defense/turrets/PointDefenseTurret.java — PointDefenseBuild. */
export class PointDefenseTurretBuild extends TurretBuild {
  /** Java PointDefenseBuild.target (renamed: TurretBuild.target is TargetPos). */
  bulletTarget: Bullet | null = null;

  private get pdStats(): PointDefenseTurretStats {
    return st<PointDefenseTurretStats>(this.block);
  }

  status(): BlockStatus {
    // Java: PointDefenseTurret extends ReloadTurret extends BaseTurret — NOT
    // Turret — so its status is BaseTurretBuild.status only (BaseTurret.java
    // L143-144): `(activationTimer <= 0) ? super.status() :
    // BlockStatus.inactive`; the Turret hasAmmo branch (Turret.java L369-371)
    // does NOT apply. The port's TurretBuild folds both branches, so
    // Building.status (BuildingComp.java L638-652) is reached directly
    // (TS has no super.super).
    return this.activationTimer <= 0 ? Building.prototype.status.call(this) : BlockStatus.inactive;
  }

  updateTile(): void {
    // Java PointDefenseBuild.updateTile (L62-102)
    const s = this.pdStats;
    const range = this.range;

    // retarget (L65-67): nearest enemy hittable bullet in the square
    if (this.timer(DefenseTimers.pdTarget, s.retargetTime ?? 5)) {
      let best: Bullet | null = null;
      let bestDst2 = Infinity;
      for (const b of Groups.bullet.all) {
        if (b.team === this.team || !b.type.hittable) continue;
        if (Math.abs(b.x - this.x) > range || Math.abs(b.y - this.y) > range) continue;
        const d = Angles2.dist2(this.x, this.y, b.x, b.y);
        if (d < bestDst2) {
          bestDst2 = d;
          best = b;
        }
      }
      this.bulletTarget = best;
    }

    // pooled bullets (L70-72)
    if (this.bulletTarget !== null && !this.bulletTarget.added) {
      this.bulletTarget = null;
    }

    // coolant (L74-76)
    const stats = st<{ coolant?: { amount: number } | null }>(this.block);
    if (stats.coolant != null && this.reloadCounter < this.reload) {
      this.updateCooling();
    }

    // aim + shoot (L79-101)
    const target = this.bulletTarget;
    if (target !== null && Angles2.within(this.x, this.y, target.x, target.y, range) && target.team !== this.team && target.type.hittable) {
      const dest = angleTo(this.x, this.y, target.x, target.y);
      this.turRotation = moveTowardAngle(this.turRotation, dest, this.rotateSpeed * this.edelta());
      this.reloadCounter += this.edelta();

      if (Angles2.withinAngle(this.turRotation, dest, s.shootCone ?? 5) && this.reloadCounter >= this.reload) {
        const realDamage = (s.bulletDamage ?? 10) * state.rules.blockDamage(this.team);
        if (target.damage > realDamage) {
          target.damage -= realDamage;
        } else {
          target.remove();
        }

        const bx = this.x + trnsx(this.turRotation, s.shootLength ?? 3);
        const by = this.y + trnsy(this.turRotation, s.shootLength ?? 3);

        // Java: beamEffect.at(x, y, rotation, color, new Vec2().set(target))
        Fx.pointBeam.at(bx, by, this.turRotation, Color.white, { x: target.x, y: target.y });
        runEffect(s.shootEffect ?? 'sparkShoot', bx, by, this.turRotation);
        runEffect(s.hitEffect ?? 'pointHit', target.x, target.y);
        playSound(s.shootSound ?? 'shootSegment', bx, by, 1, Mathf.random(0.9, 1.1));
        this.reloadCounter = 0;
      }
    }

    // keep the 0-3 building rotation synced (TurretBuild.updateTile behavior)
    this.rotation = Mathf.mod(Math.round(this.turRotation / 90), 4);
  }

  shouldConsume(): boolean {
    // Java PointDefenseBuild.shouldConsume (L104-107): super = BaseTurretBuild →
    // Building.shouldConsume() = enabled (NOT Turret.TurretBuild's
    // `isShooting || reloadCounter < reload` — Java's PDD extends ReloadTurret,
    // not Turret). Using the turret variant would zero efficiency once the gun
    // is reloaded but still rotating, freezing rotation forever (deadlock).
    return this.enabled && this.bulletTarget !== null;
  }

  draw(): void {
    // Java PointDefenseBuild.draw (L110-114)
    if (!canDraw()) return;
    const base = findRegion(`${this.block.name}-base`) ?? findRegion(`block-${this.block.size}`);
    if (base !== null) Draw.rect(base, this.x, this.y);

    const region = findRegion(this.block.name);
    if (region !== null) {
      drawfShadowRegion(region, this.x - this.block.size / 2, this.y - this.block.size / 2, this.turRotation - 90);
      Draw.rect(region, this.x, this.y, this.turRotation - 90);
    }
  }

  write(write: Writes): void {
    // Java PointDefenseBuild.write (L117-121): super (reloadCounter + rotation)
    // + f(rotation) — the Java class writes rotation twice; reproduced 1:1.
    super.write(write);
    write.f(this.turRotation);
  }

  read(read: Reads, revision: number): void {
    super.read(read, revision);
    this.turRotation = read.f();
  }
}

// ===========================================================================
// BuildTurret (build-tower)
// ===========================================================================

/** ConstructBuild accounting state for the active plan (ConstructBlock.java L172-175). */
interface BuildTowerPlan {
  x: number;
  y: number;
  rotation: number;
  block: Block;
  config: unknown;
  /** ConstructBuild.progress. */
  progress: number;
  /** ConstructBuild.accumulator. */
  acc: number[];
  /** ConstructBuild.totalAccumulator. */
  totalAcc: number[];
  /** ConstructBuild.itemsLeft. */
  itemsLeft: number[];
}

/**
 * TypeIO.writePlans + writePlan (TypeIO.java L536-583) — s(count), then per
 * plan: b(breaking), i(packed pos), s(block id), b(rotation), b(hasConfig=1),
 * writeObject(config). File-local: io/typeio.ts has no plan IO (W11-F1).
 */
function writeTowerPlans(write: Writes, plans: BuildTowerPlan[]): void {
  write.s(plans.length);
  for (const plan of plans) {
    write.b(0); // breaking — the port's build turret only holds place plans
    write.i(Point2.pack(plan.x, plan.y));
    write.s(plan.block.id);
    write.b(plan.rotation);
    write.b(1); // always has config
    writeObject(write, plan.config ?? null);
  }
}

/**
 * TypeIO.readPlans + readPlan (TypeIO.java L547-600). Returns null on a -1
 * count. Break plans are consumed byte-exactly (only b + i — the block bytes
 * are inside writePlan's `if(!breaking)`) but dropped: the port's turret
 * cannot deconstruct. Progress/acc state is NOT in the Java plan format — it
 * lives in ConstructBuild on the map in vanilla; here construction restarts
 * from 0 after a load (ConstructBuild integration belongs to buildblock.ts).
 */
function readTowerPlans(read: Reads): BuildTowerPlan[] | null {
  const count = read.s();
  if (count === -1) return null;

  const out: BuildTowerPlan[] = [];
  for (let i = 0; i < count; i++) {
    const type = read.b();
    const position = read.i();

    if (world.tile(position) === null) continue; // Java readPlan L553-555
    if (type === 1) continue; // break plan — consumed above, nothing follows

    const blockId = read.s();
    const rotation = read.b();
    const hasConfig = read.b() === 1;
    const config = readObject(read);

    const block = content.get<Block>(ContentType.block, blockId) ?? null;
    if (block === null || block.isAir()) continue;

    const reqs = block.requirements;
    out.push({
      x: Point2.x(position),
      y: Point2.y(position),
      rotation,
      block,
      config: hasConfig ? config : null,
      progress: 0,
      acc: new Array<number>(reqs.length).fill(0),
      totalAcc: new Array<number>(reqs.length).fill(0),
      itemsLeft: reqs.map((r) => Math.round(r.amount * state.rules.buildCostMultiplier)),
    });
  }
  return out;
}

/** Java: world/blocks/defense/BuildTurret.java — BuildTurretBuild. */
export class BuildTurretBuild extends TurretBuild {
  /** Java BuildTurretBuild.unit.rotation (the hidden BlockUnitUnit, init 90). */
  unitRotation = 90;
  /** Java BuildTurretBuild.warmup (renamed: Building.warmup() is a method). */
  warmupv = 0;
  /**
   * Java BuildTurretBuild.following — mimic a nearby builder unit's plan.
   * Units have no build plans in the port yet (G8), so this stays null.
   */
  following: UnitRef | null = null;
  /** Java BuildTurretBuild.lastPlan (BlockPlan reference). */
  lastPlan: BlockPlan | null = null;
  /** Java unit.buildPlan() — the active construction. */
  current: BuildTowerPlan | null = null;

  private get btStats(): BuildTurretStats {
    return st<BuildTurretStats>(this.block);
  }

  status(): BlockStatus {
    // Java: BuildTurret extends BaseTurret — NOT Turret (BuildTurret.java
    // L27) — so its status is BaseTurretBuild.status only (BaseTurret.java
    // L143-144): `(activationTimer <= 0) ? super.status() :
    // BlockStatus.inactive`; the Turret hasAmmo branch (Turret.java L369-371)
    // does NOT apply. The port's TurretBuild folds both branches, so
    // Building.status (BuildingComp.java L638-652) is reached directly
    // (TS has no super.super).
    return this.activationTimer <= 0 ? Building.prototype.status.call(this) : BlockStatus.inactive;
  }

  updateTile(): void {
    // Java BuildTurretBuild.updateTile (L121-226)
    const s = this.btStats;

    if (this.checkSuppression()) {
      this.efficiency = this.potentialEfficiency = 0;
    }

    // Java L126-130: rotation follows the hidden unit's rotation
    if (this.current !== null) {
      const plan = this.current;
      // Java: unit.lookAt(angleTo(buildPlan)) — UnitComp.lookAt (UnitComp.java L482-484)
      this.unitRotation = moveTowardAngle(
        this.unitRotation,
        angleTo(this.x, this.y, plan.x * tilesize, plan.y * tilesize),
        this.rotateSpeed * Time.delta * this.potentialEfficiency * this.timeScaleValue()
      );
    }
    this.turRotation = this.unitRotation;
    this.rotation = Mathf.mod(Math.round(this.turRotation / 90), 4);

    this.warmupv = lerpDelta(this.warmupv, this.current !== null ? this.efficiency : 0, 0.1);

    if (this.current !== null) {
      // validate the current plan (Java L189-216). The port has no ConstructBuild
      // on the map (construction is plan-driven), so validity = still placeable
      // + plan not removed.
      const plan = this.current;
      const valid =
        !(this.lastPlan !== null && this.lastPlan.removed) &&
        control.input.buildValidPlace(plan.x, plan.y, plan.block, plan.rotation); // W12-F2: BuildTurret uses STATIC Build.validPlace (BuildTurret.java L163/L209)
      if (!valid) {
        this.current = null;
        this.lastPlan = null;
      }
    } else if (this.timer(DefenseTimers.btTarget, s.targetInterval ?? 15)) {
      this.findPlan();
    }

    // "please do not commit suicide" (Java L223: unit.plans().remove(b -> b.build() == this))
    if (this.current !== null && world.build(this.current.x, this.current.y) === this) {
      this.current = null;
    }

    // Java L225: unit.updateBuildLogic() → BuilderComp.updateBuilding
    if (this.current !== null) {
      const plan = this.current;
      const core = this.teamCore();
      if (plan.block.instantBuild) {
        // Java BuilderComp L177-183: instant-build blocks complete immediately
        this.finishPlan(plan);
      } else {
        // Java BuilderComp L211: bs = 1/buildCost * buildSpeed * buildSpeedMultiplier * rules.buildSpeed
        // (buildCost = block.buildTime * buildCostMultiplier — ConstructBlock.java L451)
        const buildCost = Math.max(plan.block.buildTime * state.rules.buildCostMultiplier, 1);
        const bs =
          (1 / buildCost) *
          (s.buildSpeed ?? 1) *
          this.potentialEfficiency *
          this.timeScaleValue() *
          state.rules.buildSpeed(this.team) *
          this.delta();
        this.constructPlan(plan, core, bs);
      }
    }
  }

  /** Java BuildTurretBuild target search (L156-171). */
  protected findPlan(): void {
    const data = this.team.data();
    const core = this.teamCore();
    // Java BuildTurret L163: state.rules.infiniteResources || team.rules().infiniteResources
    const infinite = state.rules.infiniteResources || this.team.rules().infiniteResources;

    for (let i = 0; i < data.plans.length; i++) {
      const block = data.plans[i];
      const btype = block.block as Block | null;
      if (btype == null || btype.isAir()) continue;

      if (this.within(this.range, block.x * tilesize, block.y * tilesize)) {
        if (
          control.input.buildValidPlace(block.x, block.y, btype, block.rotation) && // W12-F2
          (infinite ||
            (core !== null && core.items !== null && core.items.hasStacksScaled(btype.requirements, state.rules.buildCostMultiplier)))
        ) {
          const reqs = btype.requirements;
          this.current = {
            x: block.x,
            y: block.y,
            rotation: block.rotation,
            block: btype,
            config: block.config,
            progress: 0,
            acc: new Array<number>(reqs.length).fill(0),
            totalAcc: new Array<number>(reqs.length).fill(0),
            // Java ConstructBuild.setConstruct (L456): itemsLeft = round(amount * buildCostMultiplier)
            itemsLeft: reqs.map((r) => Math.round(r.amount * state.rules.buildCostMultiplier)),
          };
          // shift plan to tail so the next builder picks something else (Java L166)
          data.plans.push(data.plans.splice(i, 1)[0]);
          this.lastPlan = block;
          return;
        }
      }
    }

    // Java L174-187: mimic a nearby builder unit — units have no build plans
    // in the port yet (G8 gap); `following` stays null.
  }

  /** The team's core building (Java team.core() → TeamData.core()). */
  protected teamCore(): Building | null {
    const core = this.team.data().core();
    return (core as Building | null) ?? null;
  }

  /** Java ConstructBuild.construct (ConstructBlock.java L278-334). */
  private constructPlan(plan: BuildTowerPlan, core: Building | null, amount: number): void {
    const reqs = plan.block.requirements;
    // Java L294: infinite = team.rules().infiniteResources || state.rules.infiniteResources
    const infinite = this.team.rules().infiniteResources || state.rules.infiniteResources;

    // Java L296/304: bypass accounting when coreless or TEAM-infinite (state-infinite
    // still runs checkRequired, but completes instantly via the L308 OR below).
    let maxProgress = core === null || this.team.rules().infiniteResources ? amount : this.checkRequired(plan, core, amount, false, infinite);

    for (let i = 0; i < reqs.length; i++) {
      const reqamount = Math.round(state.rules.buildCostMultiplier * reqs[i].amount);
      plan.acc[i] += Math.min(reqamount * maxProgress, reqamount - plan.totalAcc[i]);
      plan.totalAcc[i] = Math.min(plan.totalAcc[i] + reqamount * maxProgress, reqamount);
    }

    if (!(core === null || this.team.rules().infiniteResources)) {
      maxProgress = this.checkRequired(plan, core, maxProgress, true, infinite);
    }

    plan.progress = Mathf.clamp(plan.progress + maxProgress, 0, 1);

    // Java L308: progress >= 1f || state.rules.infiniteResources (team-infinite
    // still builds up progress over time — it only skips item accounting).
    if (plan.progress >= 1 || state.rules.infiniteResources) {
      // Java L309: canFinish = !current.isOverPlacementLimit(team) — block
      // count limits (map rules) stall completion (W11-F1, was missing).
      let canFinish = !plan.block.isOverPlacementLimit(this.team);

      if (!infinite) {
        for (let i = 0; i < plan.itemsLeft.length; i++) {
          if (plan.itemsLeft[i] > 0) {
            if (core !== null && core.items !== null && core.items.has(reqs[i].item, plan.itemsLeft[i])) {
              core.items.remove(reqs[i].item, plan.itemsLeft[i]);
              plan.itemsLeft[i] = 0;
            } else {
              canFinish = false;
              break;
            }
          }
        }
      }

      if (canFinish) {
        this.finishPlan(plan);
      }
    }
  }

  /** Java ConstructBuild.checkRequired (ConstructBlock.java L401-437). */
  private checkRequired(plan: BuildTowerPlan, core: Building, amount: number, remove: boolean, infinite = false): number {
    let maxProgress = amount;
    const reqs = plan.block.requirements;
    const inventory = core.items;

    if (inventory === null) return 0;

    for (let i = 0; i < reqs.length; i++) {
      if (plan.itemsLeft[i] === 0) continue;

      const sclamount = Math.round(state.rules.buildCostMultiplier * reqs[i].amount);
      const required = Math.trunc(plan.acc[i]);

      if (inventory.get(reqs[i].item) === 0 && sclamount !== 0) {
        maxProgress = 0;
      } else if (required > 0) {
        const maxUse = Math.min(required, inventory.get(reqs[i].item));
        const fraction = required === 0 ? 0 : maxUse / required;

        maxProgress = Math.min(maxProgress, maxProgress * fraction);

        plan.acc[i] -= maxUse;

        // Java L428: if(remove && !infinite) — never drain inventory while infinite.
        if (remove && !infinite) {
          inventory.remove(reqs[i].item, maxUse);
          plan.itemsLeft[i] -= maxUse;
        }
      }
    }

    return maxProgress;
  }

  /** Java Call.constructFinish essentials (ConstructBlock.java L72-121). */
  private finishPlan(plan: BuildTowerPlan): void {
    const tile = world.tile(plan.x, plan.y);
    if (tile !== null) {
      tile.setBlock(plan.block, this.team, plan.rotation);

      const build = tile.build;
      if (build !== null && build.block === plan.block) {
        if (plan.config != null) {
          build.configured(null, plan.config);
        }
        build.placed();

        if (plan.block.placeEffect != null) {
          runEffect(plan.block.placeEffect, tile.drawx(), tile.drawy(), plan.block.size);
        }
        if (plan.block.placeSound != null) {
          playSound(plan.block.placeSound, tile.drawx(), tile.drawy(), 0.8);
        }
      }

      Events.fire(new BlockBuildEndEvent(tile as never, null, this.team, false, plan.config));
    }

    this.current = null;
    this.lastPlan = null;
  }

  shouldConsume(): boolean {
    // Java BuildTurretBuild.shouldConsume (L229-231)
    return this.current !== null && !this.isHealSuppressed();
  }

  override warmup(): number {
    return this.warmupv;
  }

  draw(): void {
    // Java BuildTurretBuild.draw (L234-251)
    if (!canDraw()) return;
    const s = this.btStats;

    const base = findRegion(`${this.block.name}-base`) ?? findRegion(`block-${this.block.size}`);
    if (base !== null) Draw.rect(base, this.x, this.y);
    Draw.color();

    // Java L237-243: shadow + barrel at Draw.z(Layer.turret) = 50 — above
    // every block, under ground units (the same layer DrawTurret submits
    // regular turret barrels to; turrets.ts queues there too). W21-B1:
    // queued via queueZDraw (was drawn inline during the block pass, in
    // tile order — a later-drawn neighbor block could clip the barrel).
    const elevation = s.elevation != null && s.elevation >= 0 ? s.elevation : this.block.size / 2;
    const region = findRegion(this.block.name);
    if (region !== null) {
      const x = this.x, y = this.y;
      const sx = x - elevation, sy = y - elevation;
      const rotation = this.turRotation - 90;
      queueZDraw(Layer.turret, () => {
        Draw.z(Layer.turret);
        drawfShadowRegion(region, sx, sy, rotation);
        Draw.rect(region, x, y, rotation);
      });
    }

    // Java L244-246: glow via Drawf.additive(..., Layer.turretHeat = 50.1) —
    // queued as a SIBLING (not nested inside the 50 callback: nested entries
    // would wait for the next flush, past the ground-unit pass).
    const glow = findRegion(`${this.block.name}-glow`);
    if (glow !== null) {
      const x = this.x, y = this.y;
      const rotation = this.turRotation - 90;
      const warmup = this.warmupv;
      queueZDraw(Layer.turretHeat, () => {
        drawfAdditive(glow, s.heatColor ?? Pal.accent, warmup, x, y, rotation, Layer.turretHeat);
      });
    }

    if (this.efficiency > 0) {
      this.drawBuilding();
    }
  }

  /** Java BuilderComp.drawBuilding + drawBuildingBeam (L317-379) via unit.drawBuilding(). */
  protected drawBuilding(): void {
    const plan = this.current;
    if (plan === null) return;

    const tile = world.tile(plan.x, plan.y);
    if (tile === null) return;

    const s = this.btStats;
    const focusLen = (s.buildBeamOffset ?? 5) + Mathf.absin(Time.time, 3, 0.6);
    const px = this.x + trnsx(this.turRotation, focusLen);
    const py = this.y + trnsy(this.turRotation, focusLen);

    drawZ(Layer.buildBeam, () => {
      const size = plan.block.size;
      const tx = plan.x * tilesize + plan.block.offset;
      const ty = plan.y * tilesize + plan.block.offset;

      Lines.stroke(1, Pal.accent);
      Draw.alpha(1);

      drawfBuildBeam(px, py, tx, ty, (tilesize * size) / 2);

      // Java: Fill.square(px, py, 1.8f + absin, rotation + 45) — 4-arg rotated
      // overload is ported as Fill.squareRot (arc Fill.java L74-83)
      Fill.squareRot(px, py, 1.8 + Mathf.absin(Time.time, 2.2, 1.1), this.turRotation + 45);

      Draw.reset();
    });
  }

  write(write: Writes): void {
    // Java BuildTurretBuild.write (L259-264): super + f(unit rotation) + the
    // hidden unit's plan queue via TypeIO.writePlans (W11-F1 — the queue was
    // dropped before; the port persists the single active `current` plan).
    super.write(write);
    write.f(this.unitRotation);
    writeTowerPlans(write, this.current !== null ? [this.current] : []);
  }

  /** TurretBuild.version() is 1; +1 for the plan-queue bytes (W11-F1). */
  override version(): number {
    return 2;
  }

  read(read: Reads, revision: number): void {
    // Java read (L266-277) + TypeIO.readPlans (L585-600)/readPlan (L547-572).
    super.read(read, revision);
    this.unitRotation = read.f();
    this.current = null;
    this.lastPlan = null;
    // revision 1 (pre-W11-F1) saves stop after the rotation float — the plan
    // queue bytes only exist from revision 2 (Java-style version gating).
    if (revision >= 2) {
      const plans = readTowerPlans(read);
      if (plans !== null && plans.length > 0) {
        this.current = plans[0];
      }
    }
  }

  override sense(sensor: LAccessE): number {
    // Java sense (L281-286) → unit.sense → UnitComp.sense (L291-292):
    // buildX/buildY = active plan tile, -1 when idle.
    if (sensor === LAccess.buildX) return this.current !== null ? this.current.x : -1;
    if (sensor === LAccess.buildY) return this.current !== null ? this.current.y : -1;
    return super.sense(sensor);
  }

  override senseObject(sensor: LAccessE): unknown {
    // Java senseObject (L288-294) → unit.senseObject → UnitComp (L324-325):
    // building = the tile build at the active (non-breaking) plan.
    if (sensor === LAccess.building) {
      return this.current !== null ? world.build(this.current.x, this.current.y) : null;
    }
    if (sensor === LAccess.breaking) {
      return null; // the port's turret never holds break plans
    }
    return super.senseObject(sensor);
  }
}

// ===========================================================================
// team ghost-block plan queue (Java core/Logic.java L42-66)
// ===========================================================================
// Java registers these listeners in the Logic constructor; the port's
// game/logic.ts does not have them, so they live here (W10-C1). They feed the
// TeamData.plans queue that BuildTower (and later BaseBuilderAI) build from.

const tmpRect1 = new Rect();
const tmpRect2 = new Rect();

/** Java Logic.checkOverlappingPlans (Logic.java L255-266). */
function checkOverlappingPlans(team: Team, tile: Tile): void {
  const data = team.data();
  const bounds = tile.block.bounds(tile.x, tile.y, tmpRect1);

  for (let i = data.plans.length - 1; i >= 0; i--) {
    const b = data.plans[i];
    const block = b.block as Block | null;
    if (block == null) continue;
    if (bounds.overlaps(block.bounds(b.x, b.y, tmpRect2))) {
      b.removed = true;
      data.plans.splice(i, 1);
    }
  }
}

Events.on(BlockDestroyEvent, (event) => {
  // Java Logic constructor (Logic.java L42-53): broken blocks are appended to
  // the team's rebuild queue (ghost blocks rule).
  if (!state.rules.ghostBlocks) return;

  const tile = event.tile as unknown as Tile | null;
  if (tile == null || tile.build == null || tile.block == null) return;
  if (!tile.block.rebuildable) return;

  tile.build.addPlan(true);
});

Events.on(BlockBuildEndEvent, (event) => {
  // Java Logic constructor (Logic.java L54-60)
  if (event.breaking) return;
  checkOverlappingPlans(event.team as Team, event.tile as unknown as Tile);
});
