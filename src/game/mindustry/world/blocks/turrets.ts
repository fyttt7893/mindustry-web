/**
 * turrets.ts — behavior classes for turret blocks (W3-N).
 * Java sources:
 *   world/blocks/defense/turrets/{BaseTurret,ReloadTurret,Turret,ItemTurret,
 *   PowerTurret,LaserTurret,LiquidTurret}.java (+ approximations for the
 *   specialized erekir turrets, see file bottom).
 *
 * Port notes:
 * - Java TurretBuild shadows `Building.rotation` (0-3) with a float rotation
 *   in degrees. Here the float lives in `turRotation`; the integer tile
 *   rotation is synced each update when `block.rotate`.
 * - Target finding uses the behavior-bridge unit query (registered by the
 *   entities wave) + a world.builds() scan for enemy buildings. Default sort
 *   is closest-first (Java UnitSorts.closest).
 * - `Predict.intercept` IS ported (entities/predict.ts): targetPosition()
 *   leads moving targets by bullet speed (Turret.java L453-473). The
 *   `accurateDelay` charge-time offset is 0 — firstShotDelay is not modeled
 *   (see below).
 * - Ammo resolution: the FINAL content wave stores turret ammo as AmmoData
 *   records (content/blocks-def.ts) — `Map<Item, AmmoData>` for ItemTurrets,
 *   `Map<Liquid, AmmoData>` for LiquidTurrets, `shootType: AmmoData` for
 *   PowerTurrets. `bulletFromAmmoData()` materializes a live BulletType from
 *   such a record on first use (mirroring Java's inline anonymous bullets,
 *   which are real content entries).
 * - Shoot patterns are simplified: `shots` bullets per volley, evenly spread
 *   by `spread` degrees; barrel delays (firstShotDelay etc.) are not delayed
 *   in time (documented deviation).
 */
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Reads, Writes } from '@/game/arc/util/io';
import { content, ContentType } from '@/game/mindustry/core/content';
import { Draw, Lines } from '@/game/arc/graphics/batch';
import { Vars } from '@/game/mindustry/core/vars';
import { Team } from '@/game/mindustry/core/teams';
import { state } from '@/game/mindustry/core/state';
import { Predict } from '@/game/mindustry/entities/predict';
import { Building } from '../building';
import type { Block } from '../block';
import { BlockStatus } from '../block';
import { world } from '../world';
import type { Item, Liquid } from '../../type/types';
import type { AmmoData } from '../../content/blocks-def';
import {
  ArtilleryBulletType,
  BasicBulletType,
  BombBulletType,
  Bullet,
  BulletType,
  ContinuousBulletType,
  ContinuousLaserBulletType,
  FlakBulletType,
  LaserBoltBulletType,
  LaserBulletType,
  LightningBulletType,
  LiquidBulletType,
  MissileBulletType,
  RailBulletType,
  SapBulletType,
  ShrapnelBulletType,
  SpaceLiquidBulletType,
} from '../../entities/bullets';
import type { BulletOwner } from '../../entities/bullets';
import {
  BehaviorBuild,
  Timers,
  UnitRef,
  angleTo,
  approachDelta,
  canDraw,
  chanceDelta,
  findRegion,
  moveTowardAngle,
  playSound,
  queryUnits,
  st,
  trnsx,
  trnsy,
} from './behavior-bridge';

const tilesize = Vars.tilesize;

/** Java Units.bestEnemy skips units on the derelict team. */
const TeamDerelictId = Team.derelict.id;

// ===========================================================================
// stat interfaces (populated by content/blocks-def.ts — FINAL shapes)
// ===========================================================================

/** BaseTurret + Turret fields (TurretBlock in blocks-def.ts). */
export interface TurretStats {
  range?: number;
  reload?: number;
  rotateSpeed?: number;
  /** inaccuracy in degrees */
  inaccuracy?: number;
  /** degrees within which the turret can shoot */
  shootCone?: number;
  targetAir?: boolean;
  targetGround?: boolean;
  /** whether buildings can be targeted (Turret.targetBlocks, default true) */
  targetBlocks?: boolean;
  /** Turret.targetUnderBlocks — also target blocks with underBullets (conveyors). Default false. */
  targetUnderBlocks?: boolean;
  /** turret can heal ally buildings (targetHealing) */
  targetHealing?: boolean;
  /** barrel sprite offset (Turret.shootX/shootY; shootY -inf = auto) */
  shootX?: number;
  shootY?: number;
  recoil?: number;
  recoilTime?: number;
  cooldownTime?: number;
  /** shoot warmup */
  shootWarmupSpeed?: number;
  minWarmup?: number;
  moveWhileCharging?: boolean;
  targetInterval?: number;
  newTargetInterval?: number;
  /** name of the shoot sound (audio wave) */
  shootSound?: string;
  loopSound?: string;
  soundPitchMin?: number;
  soundPitchMax?: number;
  /** velocity randomization fraction (Turret.velocityRnd) */
  velocityRnd?: number;
  /** coolant consumer attached by the content wave (ConsumeCoolantDef). */
  coolant?: { amount: number } | null;
  coolantMultiplier?: number;
  /** shoot pattern data (blocks-def ShootPatternData). */
  shootPattern?: { shots?: number; spread?: number } | null;
  /** whether the turret rotates to the target (default true) */
  rotate?: boolean;
  /** If true, ammo is only consumed once per shot regardless of bullet count (Turret.consumeAmmoOnce, default true). */
  consumeAmmoOnce?: boolean;
}

/** ItemTurret ammo map (blocks-def ItemTurretBlock.ammoTypes: Map<Item, AmmoData>). */
export type AmmoTypesStat =
  | Map<Item, AmmoData>
  | [Item, AmmoData][]
  | { item: Item; ammo?: AmmoData; type?: AmmoData }[]
  | Record<string, AmmoData>;

export interface ItemTurretStats extends TurretStats {
  ammoTypes?: AmmoTypesStat;
  ammoPerShot?: number;
  maxAmmo?: number;
}

export interface LiquidTurretStats extends TurretStats {
  ammoTypes?: Map<Liquid, AmmoData> | [Liquid, AmmoData][] | Record<string, AmmoData>;
  extinguish?: boolean;
}

export interface PowerTurretStats extends TurretStats {
  shootType?: AmmoData | null;
}

export interface LaserTurretStats extends PowerTurretStats {
  shootDuration?: number;
  firingMoveFract?: number;
}

// ===========================================================================
// AmmoData -> live BulletType materialization
// ===========================================================================

/** Structural view of content/blocks-def AmmoData used by the converter. */
export type AmmoDataRef = AmmoData;

/** Concrete BulletType for the abstract base (Java `new BulletType(...){}`). */
class PlainBulletType extends BulletType {}

/** Extra data-driven fields on AmmoData not present on every bullet class. */
interface AmmoDataExtra {
  type?: string;
  speed?: number;
  damage?: number;
  lifetime?: number;
  ammoMultiplier?: number;
  reloadMultiplier?: number;
  rangeChange?: number;
  splashDamage?: number;
  splashDamageRadius?: number;
  status?: unknown;
  statusDuration?: number;
  pierce?: boolean;
  pierceCap?: number;
  collidesAir?: boolean;
  collidesGround?: boolean;
  collidesTiles?: boolean;
  homingPower?: number;
  homingRange?: number;
  knockback?: number;
  width?: number;
  height?: number;
  lightning?: number;
  lightningDamage?: number;
  lightningLength?: number;
  fragBullets?: number;
  fragDamage?: number;
  hitEffect?: string;
  despawnEffect?: string;
  shootEffect?: string;
  smokeEffect?: string;
  spawnUnit?: string;
  length?: number;
  buildingDamageMultiplier?: number;
  armorMultiplier?: number;
  pierceBuilding?: boolean;
  inaccuracy?: number;
  puddleLiquid?: Liquid | null;
}

const ammoBulletCache = new WeakMap<object, BulletType>();

/**
 * Materialize a live BulletType from an AmmoData record (the content wave's
 * representation of Java's inline anonymous bullets). Cached per record.
 * NOTE: depends on Bullets.load() having run (init() references the internal
 * lightning types).
 */
export function bulletFromAmmoData(data: AmmoDataRef): BulletType | null {
  if (data == null) return null;
  const cached = ammoBulletCache.get(data as unknown as object);
  if (cached !== undefined) return cached;

  const d = data as AmmoDataExtra;
  let type: BulletType;

  switch (d.type) {
    case 'BasicBulletType':
      type = new BasicBulletType(d.speed ?? 1, d.damage ?? 1);
      if (d.width !== undefined) (type as BasicBulletType).width = d.width;
      if (d.height !== undefined) (type as BasicBulletType).height = d.height;
      break;
    case 'ArtilleryBulletType':
      type = new ArtilleryBulletType(d.speed ?? 1, d.damage ?? 1);
      if (d.width !== undefined) (type as BasicBulletType).width = d.width;
      if (d.height !== undefined) (type as BasicBulletType).height = d.height;
      break;
    case 'FlakBulletType':
      type = new FlakBulletType(d.speed ?? 1, d.damage ?? 1);
      break;
    case 'MissileBulletType':
      type = new MissileBulletType(d.speed ?? 1, d.damage ?? 1);
      break;
    case 'LaserBoltBulletType':
      type = new LaserBoltBulletType(d.speed ?? 1, d.damage ?? 1);
      break;
    case 'BombBulletType':
      type = new BombBulletType(d.damage ?? 1, d.splashDamageRadius ?? 30);
      break;
    case 'LiquidBulletType':
      type = new LiquidBulletType();
      if (d.puddleLiquid != null) type.puddleLiquid = d.puddleLiquid as never;
      break;
    case 'SpaceLiquidBulletType':
      type = new SpaceLiquidBulletType();
      break;
    case 'SapBulletType':
      type = new SapBulletType();
      break;
    case 'ShrapnelBulletType':
      type = new ShrapnelBulletType();
      if (d.length !== undefined) (type as ShrapnelBulletType).length = d.length;
      break;
    case 'RailBulletType':
      type = new RailBulletType();
      if (d.length !== undefined) (type as RailBulletType).length = d.length;
      break;
    case 'LightningBulletType':
      type = new LightningBulletType();
      if (d.damage !== undefined) type.damage = d.damage;
      break;
    case 'LaserBulletType':
      type = new LaserBulletType(d.damage ?? 1);
      if (d.length !== undefined) (type as LaserBulletType).length = d.length;
      break;
    case 'ContinuousBulletType':
    case 'ContinuousFlameBulletType':
    case 'ContinuousLaserBulletType':
      type = d.type === 'ContinuousLaserBulletType'
        ? new ContinuousLaserBulletType(d.damage ?? 1)
        : new ContinuousBulletType(d.damage ?? 1);
      if (d.length !== undefined) (type as ContinuousBulletType).length = d.length;
      break;
    case 'PointLaserBulletType':
      // approximation: instant laser bolt (real class is renderer-oriented)
      type = new LaserBulletType(d.damage ?? 1);
      if (d.length !== undefined) (type as LaserBulletType).length = d.length;
      break;
    case 'BulletType':
    default:
      type = new PlainBulletType(d.speed ?? 1, d.damage ?? 1);
      break;
  }

  // common data-driven fields (1:1 with the Java AmmoData keys used by content)
  if (d.lifetime !== undefined) type.lifetime = d.lifetime;
  if (d.ammoMultiplier !== undefined) type.ammoMultiplier = d.ammoMultiplier;
  if (d.reloadMultiplier !== undefined) type.reloadMultiplier = d.reloadMultiplier;
  if (d.rangeChange !== undefined) type.rangeChange = d.rangeChange;
  if (d.splashDamage !== undefined) type.splashDamage = d.splashDamage;
  if (d.splashDamageRadius !== undefined) type.splashDamageRadius = d.splashDamageRadius;
  if (d.status !== undefined && d.status !== null) type.status = d.status as never;
  if (d.statusDuration !== undefined) type.statusDuration = d.statusDuration;
  if (d.pierce !== undefined) type.pierce = d.pierce;
  if (d.pierceCap !== undefined) type.pierceCap = d.pierceCap;
  if (d.pierceBuilding !== undefined) type.pierceBuilding = d.pierceBuilding;
  if (d.collidesAir !== undefined) type.collidesAir = d.collidesAir;
  if (d.collidesGround !== undefined) type.collidesGround = d.collidesGround;
  if (d.collidesTiles !== undefined) type.collidesTiles = d.collidesTiles;
  if (d.homingPower !== undefined) type.homingPower = d.homingPower;
  if (d.homingRange !== undefined) type.homingRange = d.homingRange;
  if (d.knockback !== undefined) type.knockback = d.knockback;
  if (d.lightning !== undefined) type.lightning = d.lightning;
  if (d.lightningDamage !== undefined) type.lightningDamage = d.lightningDamage;
  if (d.lightningLength !== undefined) type.lightningLength = d.lightningLength;
  if (d.fragBullets !== undefined) {
    // content wave stores frag damage only; build a small frag bullet
    type.fragBullets = d.fragBullets;
    const frag = new PlainBulletType(d.speed ?? 1, d.fragDamage ?? (d.damage ?? 1) / 2);
    frag.lifetime = type.lifetime * 0.6;
    type.fragBullet = frag;
  }
  if (d.hitEffect !== undefined) type.hitEffect = d.hitEffect;
  if (d.despawnEffect !== undefined) type.despawnEffect = d.despawnEffect;
  if (d.shootEffect !== undefined) type.shootEffect = d.shootEffect;
  if (d.smokeEffect !== undefined) type.smokeEffect = d.smokeEffect;
  if (d.buildingDamageMultiplier !== undefined) type.buildingDamageMultiplier = d.buildingDamageMultiplier;
  if (d.armorMultiplier !== undefined) type.armorMultiplier = d.armorMultiplier;
  if (d.inaccuracy !== undefined) type.inaccuracy = d.inaccuracy;
  if (d.spawnUnit !== undefined && d.spawnUnit !== null) {
    const ut = content.getByName(ContentType.unit, d.spawnUnit);
    if (ut != null) type.spawnUnit = ut as never;
  }

  type.init();

  ammoBulletCache.set(data as unknown as object, type);
  return type;
}

// ===========================================================================
// ammo entries
// ===========================================================================

export class ItemEntry {
  amount = 0;
  private resolved: BulletType | null | undefined;

  constructor(public item: Item, public data: AmmoDataRef) {}

  type(): BulletType | null {
    if (this.resolved === undefined) this.resolved = bulletFromAmmoData(this.data);
    return this.resolved;
  }
}

/** Normalize AmmoTypesStat into [item, AmmoData][] pairs. */
export function normalizeAmmoTypes(stat: AmmoTypesStat | undefined): [Item, AmmoDataRef][] {
  if (stat == null) return [];
  const out: [Item, AmmoDataRef][] = [];
  if (stat instanceof Map) {
    for (const [item, data] of stat) {
      if (item != null && data != null) out.push([item as Item, data]);
    }
  } else if (Array.isArray(stat)) {
    for (const entry of stat) {
      if (Array.isArray(entry)) {
        if (entry[0] != null && entry[1] != null) out.push([entry[0] as Item, entry[1]]);
      } else if (entry != null && entry.item != null) {
        const data = entry.ammo ?? entry.type;
        if (data != null) out.push([entry.item, data]);
      }
    }
  } else {
    for (const itemName of Object.keys(stat)) {
      const item = content.getByName<Item>(ContentType.item, itemName);
      const data = (stat as Record<string, AmmoDataRef>)[itemName];
      if (item != null && data != null) out.push([item, data]);
    }
  }
  return out;
}

/** Normalize LiquidTurret ammo stats into [liquid, AmmoData][] pairs. */
export function normalizeLiquidAmmoTypes(stat: LiquidTurretStats['ammoTypes']): [Liquid, AmmoDataRef][] {
  if (stat == null) return [];
  const out: [Liquid, AmmoDataRef][] = [];
  if (stat instanceof Map) {
    for (const [liquid, data] of stat) {
      if (liquid != null && data != null) out.push([liquid as Liquid, data]);
    }
  } else if (Array.isArray(stat)) {
    for (const [liquid, data] of stat) {
      if (liquid != null && data != null) out.push([liquid as Liquid, data]);
    }
  } else {
    for (const liquidName of Object.keys(stat)) {
      const liquid = content.getByName<Liquid>(ContentType.liquid, liquidName);
      const data = (stat as Record<string, AmmoDataRef>)[liquidName];
      if (liquid != null && data != null) out.push([liquid, data]);
    }
  }
  return out;
}

// ===========================================================================
// TurretBuild base
// ===========================================================================

/** A turret target: unit or building. */
export interface TargetPos {
  x: number;
  y: number;
  hitSize: number;
  team: { id: number };
  dead: boolean;
  isValid(): boolean;
}

export class TurretBuild extends BehaviorBuild {
  /** float turret rotation in degrees (Java TurretBuild.rotation). */
  turRotation = 0;
  reloadCounter = 0;
  target: TargetPos | null = null;
  targetPosX = 0;
  targetPosY = 0;
  logicControlTime = -1;
  logicShooting = false;
  wasShooting = false;
  isShooting = false;
  shootWarmup = 0;
  warmupHold = 0;
  charge = 0;
  curRecoil = 0;
  heat = 0;
  totalShots = 0;
  barrelCounter = 0;
  queuedBullets = 0;
  activationTimer = 0;

  // ------------------------------------------------------------------ stats

  get range(): number {
    const base = st<TurretStats>(this.block).range ?? 80;
    const ammo = this.peekAmmo();
    return ammo != null && ammo.rangeChange > 0 ? base + ammo.rangeChange : base;
  }

  get reload(): number {
    return st<TurretStats>(this.block).reload ?? 10;
  }

  get rotateSpeed(): number {
    return st<TurretStats>(this.block).rotateSpeed ?? 5;
  }

  get shootCone(): number {
    return st<TurretStats>(this.block).shootCone ?? 8;
  }

  get ammoPerShot(): number {
    return st<ItemTurretStats>(this.block).ammoPerShot ?? 1;
  }

  get maxAmmo(): number {
    return st<ItemTurretStats>(this.block).maxAmmo ?? 30;
  }

  get rotatesToTarget(): boolean {
    return st<TurretStats>(this.block).rotate !== false;
  }

  get shootsAir(): boolean {
    return st<TurretStats>(this.block).targetAir !== false;
  }

  get shootsGround(): boolean {
    return st<TurretStats>(this.block).targetGround !== false;
  }

  get shotsCount(): number {
    return Math.max(1, st<TurretStats>(this.block).shootPattern?.shots ?? 1);
  }

  get spreadPerShot(): number {
    return st<TurretStats>(this.block).shootPattern?.spread ?? 0;
  }

  /** Java Turret.consumeAmmoOnce (default true). */
  get consumeAmmoOnce(): boolean {
    return st<TurretStats>(this.block).consumeAmmoOnce !== false;
  }

  // ------------------------------------------------------------- turret API

  /** @return whether the turret has ammo. */
  hasAmmo(): boolean {
    if (!this.canConsume()) return false;
    return this.cheating() ? this.peekAmmo() != null : this.totalAmmoCount() > 0;
  }

  /** ammo entries count hook (ItemTurretBuild/LiquidTurretBuild override). */
  totalAmmoCount(): number {
    return 0;
  }

  peekAmmo(): BulletType | null {
    return null;
  }

  useAmmo(): BulletType | null {
    return this.peekAmmo();
  }

  shouldConsume(): boolean {
    return this.isShooting || this.reloadCounter < this.reload;
  }

  status(): BlockStatus {
    if (this.enabled && !this.hasAmmo()) return BlockStatus.noInput;
    return super.status();
  }

  // ------------------------------------------------------------- update

  updateTile(): void {
    if (!this.validateTarget()) this.target = null;
    // Java: isShooting = alwaysShooting || (player ? unit.isShooting() :
    // logicControlled() ? logicShooting : target != null)
    this.isShooting = this.logicControlled ? this.logicShooting : this.target != null;

    const warmupTarget = (this.isShooting && this.canConsume()) || this.charging() ? 1 : 0;
    if (warmupTarget > 0) this.warmupHold = 1;
    if (this.warmupHold > 0) {
      this.warmupHold -= Time.delta / warmupMaintainTime;
    }
    const effectiveWarmup = this.warmupHold > 0 ? 1 : warmupTarget;

    this.shootWarmup = lerpD(
      this.shootWarmup,
      effectiveWarmup,
      (st<TurretStats>(this.block).shootWarmupSpeed ?? 0.08) * (warmupTarget > 0 ? this.efficiency : 1)
    );

    this.wasShooting = false;

    this.curRecoil = Mathf.approachDelta(this.curRecoil, 0, 1 / (st<TurretStats>(this.block).recoilTime ?? this.reload));
    this.heat = Mathf.approachDelta(this.heat, 0, 1 / (st<TurretStats>(this.block).cooldownTime ?? this.reload));
    this.charge = this.charging() ? Mathf.approachDelta(this.charge, 1, 1 / 10) : 0;

    if (this.logicControlTime > 0) {
      this.logicControlTime -= Time.delta;
    }

    if (this.rotatesToTarget) {
      // sync underlying 0-3 rotation from the float rotation
      this.rotation = Mathf.mod(Math.round(this.turRotation / 90), 4);
    }

    this.handleReload();

    if (this.activationTimer > 0) {
      this.activationTimer -= Time.delta;
      return;
    }

    if (this.hasAmmo()) {
      if (Number.isNaN(this.reloadCounter)) this.reloadCounter = 0;

      const stats = st<TurretStats>(this.block);
      if (this.timer(Timers.target, this.target != null ? (stats.newTargetInterval ?? stats.targetInterval ?? 20) : (stats.targetInterval ?? 20))) {
        this.findTarget();
      }

      if (this.validateTarget()) {
        let canShoot: boolean;

        if (this.logicControlled) {
          // Java logic branch: shoot at the logic-assigned position; the AI
          // targetPosition() is NOT consulted.
          canShoot = this.logicShooting;
        } else {
          // default AI behavior
          this.targetPosition();
          canShoot = this.target != null && this.within2(this.target.x, this.target.y, this.range + this.target.hitSize / 1.9);
        }

        const targetRot = angleTo(this.x, this.y, this.targetPosX, this.targetPosY);

        if (this.shouldTurn()) {
          this.turnToTarget(targetRot);
        }

        if (Math.abs(Mathf.angleDist(this.turRotation, targetRot)) < this.shootCone && canShoot) {
          this.wasShooting = true;
          this.updateShooting();
        }
      } else {
        this.target = null;
      }
    }
  }

  protected validateTarget(): boolean {
    // Java: !Units.invalidateTarget(target, team, x, y) || controlled() ||
    // logicControlled(). The 4-arg invalidateTarget overload passes
    // range = Float.MAX_VALUE (NO range check — an out-of-range target stays
    // valid; re-finding happens on the target timer).
    return !this.invalidateTarget(this.target, this.team, this.x, this.y, Infinity) || this.logicControlled;
  }

  /** Units.invalidateTarget port (range = Infinity disables the range check). */
  protected invalidateTarget(target: TargetPos | null, team: { id: number }, x: number, y: number, range: number): boolean {
    return (
      target == null ||
      target.dead ||
      !target.isValid() ||
      target.team.id === team.id ||
      (range !== Infinity && !this.within2(target.x, target.y, range + target.hitSize / 2))
    );
  }

  protected within2(x: number, y: number, r: number): boolean {
    const dx = this.x - x, dy = this.y - y;
    return dx * dx + dy * dy <= r * r;
  }

  /** find a target (units via the bridge, buildings via world scan). */
  protected findTarget(): void {
    this.target = this.findEnemy(this.range);
  }

  /** Java Angles.trnsx(angle, x, y) — x component of the (x,y) vector rotated by angle. */
  protected buildTarget(b: Building): TargetPos {
    return {
      x: b.x,
      y: b.y,
      hitSize: b.hitSize(),
      team: b.team,
      dead: b.dead,
      isValid: (): boolean => b.isValid(),
    };
  }

  /**
   * Java TurretBuild.findEnemy → Units.bestTarget order:
   *  1. best enemy UNIT (Units.bestEnemy: targetPriority first — a higher
   *     priority always beats distance — then closest; derelict-team units and
   *     missiles (unless the ammo targets them) are skipped),
   *  2. if (and only if) no unit was found: the closest enemy BUILDING
   *     (Units.findEnemyTile) — this is how turrets attack cores when no
   *     units are around.
   */
  protected findEnemy(range: number): TargetPos | null {
    // air-only turrets only ever target units (Java findEnemy branch 1)
    if (this.shootsAir && !this.shootsGround) {
      const air = this.findBestUnit(range, true);
      return air != null ? this.unitTarget(air) : null;
    }

    const ammo = this.peekAmmo();
    const buildings = this.shootsGround && st<TurretStats>(this.block).targetBlocks !== false && (ammo == null || ammo.targetBlocks);
    const missiles = ammo == null || ammo.targetMissiles;

    // units always take priority over buildings (Java Units.bestTarget)
    const unit = this.findBestUnit(range, missiles);
    if (unit != null) return this.unitTarget(unit);

    if (!buildings) return null;
    const building = this.findEnemyBuilding(range);
    return building != null ? this.buildTarget(building) : null;
  }

  /** Java Units.bestEnemy (closest + targetPriority) over the bridge query. */
  protected findBestUnit(range: number, missiles: boolean): UnitRef | null {
    if (!this.shootsAir && !this.shootsGround) return null;

    let best: UnitRef | null = null;
    let bestDst = 0;
    let bestPriority = -99999;

    const units = queryUnits(null, this.x, this.y, range, (u) => {
      if (u.dead || !u.isValid()) return false;
      if (u.team.id === this.team.id || u.team.id === TeamDerelictId) return false; // Java skips derelict
      // Java bestEnemy: !e.targetable(team) — structural check (Unit.targetable
      // just returns type.targetable; avoids an unbound method call on fakes)
      const uType = (u as unknown as { type?: { targetable?: boolean } }).type;
      if (uType != null && uType.targetable === false) return false;
      if (u.isGrounded() && !this.shootsGround) return false;
      if (!u.isGrounded() && !this.shootsAir) return false;
      if (!missiles && (u as unknown as { type?: { isMissile?: boolean } }).type?.isMissile === true) return false;
      // Java bestEnemy margin: within(x, y, range + hitSize/2)
      const dx = u.x - this.x, dy = u.y - this.y;
      const r = range + u.hitSize / 2;
      return dx * dx + dy * dy <= r * r;
    });

    for (const u of units) {
      const dx = u.x - this.x, dy = u.y - this.y;
      const dst = dx * dx + dy * dy;
      const priority = (u as unknown as { type?: { targetPriority?: number } }).type?.targetPriority ?? 0;
      // Java: (result == null || cost < cdist || priority > cpriority) && priority >= cpriority
      if ((best === null || dst < bestDst || priority > bestPriority) && priority >= bestPriority) {
        best = u;
        bestDst = dst;
        bestPriority = priority;
      }
    }
    return best;
  }

  /**
   * Java Units.findEnemyTile → BlockIndexer.findEnemyTile:
   *  - skips own team; derelict buildings are skipped unless rules.coreCapture
   *  - filters through the Turret.buildingFilter
   *    (`targetUnderBlocks || !b.block.underBullets` — conveyors are NOT
   *    targeted by default) and `b.block.targetable`
   *  - distance is `dst - hitSize/2` (must be < range)
   *  - ordering: higher Block.targetPriority always wins, then closest
   *    (TargetPriority: wall -3 < under -2 < transport -1 < base 0 < turret 1
   *    < core 2 — turrets prefer cores over factories, walls last).
   */
  protected findEnemyBuilding(range: number): Building | null {
    const stats = st<TurretStats>(this.block);
    let best: Building | null = null;
    let bestDst = 0;
    let bestPriority = 0;
    for (const b of world.builds()) {
      if (b.dead || !b.isValid()) continue;
      if (b.team.id === this.team.id) continue;
      if (b.team.id === TeamDerelictId && !state.rules.coreCapture) continue;
      // Java Turret.buildingFilter
      if (!(stats.targetUnderBlocks === true || !b.block!.underBullets)) continue;
      if (!b.block!.targetable) continue;

      const dx = b.x - this.x, dy = b.y - this.y;
      const bdst = Math.sqrt(dx * dx + dy * dy) - b.hitSize() / 2;
      if (bdst >= range) continue;

      const priority = b.block!.priority;
      // Java findTile: closer AND at least equal priority, or higher priority
      if (best === null || (bdst < bestDst && bestPriority <= priority) || bestPriority < priority) {
        best = b;
        bestDst = bdst;
        bestPriority = priority;
      }
    }
    return best;
  }

  protected unitTarget(u: UnitRef): TargetPos {
    return u as unknown as TargetPos;
  }

  /**
   * Java TurretBuild.targetPosition (Turret.java L453-473): lead the target
   * with Predict.intercept(this, pos, offset, bullet.speed). The shooter
   * (a building) never moves, so only the target's velocity counts. The
   * `accurateDelay && !moveWhileCharging` charge-time offset stays 0 —
   * shoot.firstShotDelay is not modeled (see file docs). `predictTarget`
   * defaults true and no vanilla turret disables it.
   */
  protected targetPosition(): void {
    const pos = this.target;
    if (pos == null) return; // hasAmmo() is guaranteed by updateTile
    const bullet = this.peekAmmo();
    if (bullet == null) return;

    if (bullet.speed >= 0.01) {
      const to = Predict.interceptOffset(this, pos, 0, 0, bullet.speed);
      this.targetPosX = to.x;
      this.targetPosY = to.y;
      // Java: if(targetPos.isZero()) targetPos.set(pos) — a target exactly at
      // the world origin (Vec2.isZero, not length-based)
      if (this.targetPosX === 0 && this.targetPosY === 0) {
        this.targetPosX = pos.x;
        this.targetPosY = pos.y;
      }
    } else {
      this.targetPosX = pos.x;
      this.targetPosY = pos.y;
    }
  }

  protected turnToTarget(targetRot: number): number {
    this.turRotation = moveTowardAngle(this.turRotation, targetRot, this.rotateSpeed * this.delta() * this.potentialEfficiency);
    return this.turRotation;
  }

  protected shouldTurn(): boolean {
    return true;
  }

  protected charging(): boolean {
    // barrel first-shot delays are not modeled (see file docs)
    return false;
  }

  protected handleReload(): void {
    if (this.reloadCounter < this.reload) {
      this.updateReload();
      this.updateCooling();
    }
  }

  protected updateReload(): void {
    // Java ReloadTurretBuild.updateReload: delta * ammoReloadMultiplier * baseReloadSpeed()
    // (baseReloadSpeed = efficiency — power turrets cannot reload without power).
    this.reloadCounter += this.delta() * this.ammoReloadMultiplier() * this.baseReloadSpeed();
  }

  /** Java ReloadTurretBuild.baseReloadSpeed. */
  protected baseReloadSpeed(): number {
    return this.efficiency;
  }

  protected ammoReloadMultiplier(): number {
    const ammo = this.peekAmmo();
    return ammo != null ? ammo.reloadMultiplier : 1;
  }

  /** Java Turret.updateCooling — via the block's coolant consumer. */
  protected updateCooling(): void {
    const stats = st<TurretStats>(this.block);
    const coolant = stats.coolant;
    if (
      coolant != null && this.liquids != null &&
      this.liquids.currentAmount() > 0.01 && this.efficiency > 0
    ) {
      const liquid = this.liquids.current();
      const used = Math.min(this.liquids.get(liquid), coolant.amount) * this.delta();
      this.reloadCounter += used * liquid.heatCapacity * (stats.coolantMultiplier ?? 5) * this.ammoReloadMultiplier();
      this.liquids.remove(liquid, used);

      if (chanceDelta(0.06 * coolant.amount)) {
        // coolEffect — entities wave
      }
    }
  }

  protected updateShooting(): void {
    if (this.reloadCounter >= this.reload && !this.charging() && this.shootWarmup >= (st<TurretStats>(this.block).minWarmup ?? 0)) {
      const type = this.peekAmmo();
      if (type != null) {
        this.shoot(type);
        this.reloadCounter %= this.reload;
      }
    }
  }

  protected shoot(type: BulletType): void {
    for (let i = 0; i < this.shotsCount; i++) {
      this.queuedBullets++;
      const angleOffset = (i - (this.shotsCount - 1) / 2) * this.spreadPerShot;
      this.bullet(type, 0, 0, angleOffset);
    }

    this.barrelCounter++;

    // Java Turret.shoot: with consumeAmmoOnce the whole volley costs one ammo
    if (this.consumeAmmoOnce) {
      this.useAmmo();
    }
  }

  protected bullet(type: BulletType, xOffset: number, yOffset: number, angleOffset: number): void {
    this.queuedBullets--;

    // Java: only check ammo when it is consumed per bullet
    if (this.dead || (!this.consumeAmmoOnce && !this.hasAmmo())) return;

    const stats = st<TurretStats>(this.block);
    const shootYAuto = (this.block.size * tilesize) / 2;
    const shootY = stats.shootY != null && Number.isFinite(stats.shootY) ? stats.shootY : shootYAuto;
    const bulletX = this.x + rotVecX(this.turRotation - 90, (stats.shootX ?? 0) + xOffset, shootY + yOffset);
    const bulletY = this.y + rotVecY(this.turRotation - 90, (stats.shootX ?? 0) + xOffset, shootY + yOffset);
    const shootAngle = this.turRotation + angleOffset + rangeVal((stats.inaccuracy ?? 0) + type.inaccuracy);

    const velocityRnd = stats.velocityRnd ?? 0;
    const typeRange = Math.max(type.range, 0.001);
    const lifeScl = type.scaleLife
      ? Mathf.clamp(Mathf.dst(bulletX, bulletY, this.targetPosX, this.targetPosY) / typeRange, 0, this.range / typeRange)
      : 1;
    // Java: velocityScl = (1 - velocityRnd) + Mathf.random(velocityRnd)
    const velocityScl = 1 - velocityRnd + rangeVal(velocityRnd);
    const bullet = type.createFull(
      this as unknown as BulletOwner, this as unknown as BulletOwner, this.team,
      bulletX, bulletY, shootAngle, -1, velocityScl, lifeScl, null,
      this.targetPosX, this.targetPosY, null
    );
    this.handleBullet(bullet, xOffset, yOffset, shootAngle - this.turRotation);

    playSound(stats.shootSound ?? 'shoot', bulletX, bulletY, 1, Mathf.random(stats.soundPitchMin ?? 0.9, stats.soundPitchMax ?? 1.1));

    this.curRecoil = 1;
    this.heat = 1;
    this.totalShots++;

    // Java: per-bullet ammo consumption when consumeAmmoOnce is false
    if (!this.consumeAmmoOnce) {
      this.useAmmo();
    }
  }

  /** LaserTurret hook. */
  protected handleBullet(_bullet: Bullet | null, _offsetX: number, _offsetY: number, _angleOffset: number): void {}

  // ------------------------------------------------------------- logic control

  /** logic `control shoot` */
  controlShoot(x: number, y: number, shoot: boolean): void {
    this.targetPosX = x;
    this.targetPosY = y;
    this.logicControlTime = 60 * 10;
    this.logicShooting = shoot;
  }

  /** logic `control shootp` */
  controlShootTarget(pos: TargetPos | null, shoot: boolean): void {
    this.logicControlTime = 60 * 10;
    this.logicShooting = shoot;
    if (pos != null) {
      this.targetPosX = pos.x;
      this.targetPosY = pos.y;
    }
  }

  get logicControlled(): boolean {
    return this.logicControlTime > 0;
  }

  // ------------------------------------------------------------- save

  version(): number {
    return 1;
  }

  write(write: Writes): void {
    write.f(this.reloadCounter);
    write.f(this.turRotation);
  }

  read(read: Reads, revision: number): void {
    if (revision >= 1) {
      this.reloadCounter = read.f();
      this.turRotation = read.f();
    }
  }

  draw(): void {
    if (!canDraw()) return;
    const base = findRegion(this.block.name);
    if (base !== null) Draw.rect(base, this.x, this.y);

    const turretRegion = findRegion(`${this.block.name}-preview`) ?? findRegion(this.block.name);
    if (turretRegion !== null) {
      const recoilOffset = Math.pow(this.curRecoil, 1) * (st<TurretStats>(this.block).recoil ?? 1);
      const rx = this.x + trnsx(this.turRotation, -recoilOffset);
      const ry = this.y + trnsy(this.turRotation, -recoilOffset);
      Draw.rect(turretRegion, rx, ry, this.turRotation - 90);
    }

    if (this.heat > 0.01) {
      const heatRegion = findRegion(`${this.block.name}-heat`);
      if (heatRegion !== null) {
        Draw.color('#ff9c5a');
        Draw.rect(heatRegion, this.x, this.y, this.turRotation - 90);
        Draw.color();
      }
    }
  }

  drawSelect(): void {
    if (!canDraw()) return;
    Lines.stroke(1);
    Draw.color('#ffd37f');
    Lines.circle(this.x, this.y, this.range);
    Draw.color();
  }
}

/** Java Mathf.range(v) — random in [-v, v]. */
function rangeVal(v: number): number {
  return Math.random() * 2 * v - v;
}

/** Java Angles.trnsx(angle, x, y) — x of the (x,y) vector rotated by angle. */
function rotVecX(angle: number, x: number, y: number): number {
  const rad = (angle * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  return x * cos - y * sin;
}

/** Java Angles.trnsy(angle, x, y) — y of the (x,y) vector rotated by angle. */
function rotVecY(angle: number, x: number, y: number): number {
  const rad = (angle * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  return x * sin + y * cos;
}

function lerpD(from: number, to: number, frac: number): number {
  return from + (to - from) * Math.min(1, frac * Time.delta);
}

/** Java Turret.warmupMaintainTime. */
const warmupMaintainTime = 60;

// ===========================================================================
// ItemTurret
// ===========================================================================

export class ItemTurretBuild extends TurretBuild {
  ammo: ItemEntry[] = [];
  totalAmmo = 0;

  onProximityAdded(): void {
    super.onProximityAdded();

    // add first ammo item to cheaty blocks so they can shoot properly
    if (!this.hasAmmo() && this.cheating() && this.ammoTypes().length > 0) {
      this.handleItem(this, this.ammoTypes()[0][0]);
    }
  }

  /** normalized [item, AmmoData][] pairs. */
  ammoTypes(): [Item, AmmoDataRef][] {
    return normalizeAmmoTypes(st<ItemTurretStats>(this.block).ammoTypes);
  }

  ammoTypeOf(item: Item): AmmoDataRef | null {
    for (const [i, data] of this.ammoTypes()) {
      if (i === item) return data;
    }
    return null;
  }

  totalAmmoCount(): number {
    return this.totalAmmo;
  }

  getAmmoContent(): Item | null {
    return this.ammo.length > 0 ? this.ammo[this.ammo.length - 1].item : null;
  }

  getAmmoFraction(): number {
    return this.totalAmmo / this.maxAmmo;
  }

  acceptStack(item: Item, amount: number, _source: unknown): number {
    const type = this.ammoTypeOf(item);
    if (type == null) return 0;
    const mult = this.ammoMultiplierOf(type);
    return Math.min(Math.trunc((this.maxAmmo - this.totalAmmo) / mult), amount);
  }

  handleStack(item: Item, amount: number, _source: unknown): void {
    for (let i = 0; i < amount; i++) {
      this.handleItem(this, item);
    }
  }

  removeStack(_item: Item, _amount: number): number {
    // currently can't remove items from turrets
    return 0;
  }

  handleItem(_source: Building | null, item: Item): void {
    const type = this.ammoTypeOf(item);
    if (type == null) return;
    const mult = this.ammoMultiplierOf(type);
    this.totalAmmo += mult;

    // find ammo entry by type
    for (let i = 0; i < this.ammo.length; i++) {
      const entry = this.ammo[i];
      if (entry.item === item) {
        entry.amount += mult;
        // move to the right (top of stack)
        this.ammo.splice(i, 1);
        this.ammo.push(entry);
        return;
      }
    }

    // must not be found — Java starts the entry at ammoMultiplier units
    const entry = new ItemEntry(item, type);
    entry.amount = mult;
    this.ammo.push(entry);
  }

  protected ammoMultiplierOf(data: AmmoDataRef): number {
    return data.ammoMultiplier ?? 1;
  }

  acceptItem(_source: Building, item: Item): boolean {
    const type = this.ammoTypeOf(item);
    return type != null && this.totalAmmo + this.ammoMultiplierOf(type) <= this.maxAmmo;
  }

  hasAmmo(): boolean {
    // skip first entry if it has less than the required amount of ammo
    if (this.ammo.length >= 2 && this.ammo[this.ammo.length - 1].amount < this.ammoPerShot) {
      for (let i = 0; i < this.ammo.length; i++) {
        if (this.ammo[i].amount >= this.ammoPerShot) {
          const entry = this.ammo.splice(i, 1)[0];
          this.ammo.push(entry);
          break;
        }
      }
    }

    if (!this.canConsume()) return false;

    return this.ammo.length > 0 && (this.ammo[this.ammo.length - 1].amount >= this.ammoPerShot || this.cheating());
  }

  peekAmmo(): BulletType | null {
    return this.ammo.length === 0 ? null : this.ammo[this.ammo.length - 1].type();
  }

  useAmmo(): BulletType | null {
    if (this.cheating()) return this.peekAmmo();

    const entry = this.ammo[this.ammo.length - 1];
    entry.amount -= this.ammoPerShot;
    if (entry.amount <= 0) this.ammo.pop();
    this.totalAmmo -= this.ammoPerShot;
    this.totalAmmo = Math.max(this.totalAmmo, 0);
    return entry.type();
  }

  version(): number {
    return 2;
  }

  write(write: Writes): void {
    super.write(write);
    write.b(this.ammo.length);
    for (const entry of this.ammo) {
      write.s(entry.item.id);
      write.s(Math.min(entry.amount, 32767));
    }
  }

  read(read: Reads, revision: number): void {
    super.read(read, revision);
    this.ammo.length = 0;
    this.totalAmmo = 0;
    const amount = read.b();
    for (let i = 0; i < amount; i++) {
      const item = content.get<Item>(ContentType.item, revision < 2 ? read.b() : read.s());
      const itemAmount = Math.min(read.s(), this.maxAmmo);

      // only add ammo if this is a valid ammo type
      if (item != null && this.ammoTypeOf(item) != null) {
        this.totalAmmo += itemAmount;
        this.ammo.push(new ItemEntry(item, this.ammoTypeOf(item)!));
        this.ammo[this.ammo.length - 1].amount = itemAmount;
      }
    }
  }
}

// ===========================================================================
// LiquidTurret (wave, tsunami)
// ===========================================================================

export class LiquidTurretBuild extends TurretBuild {
  /** normalized [liquid, AmmoData][] pairs. */
  ammoTypes(): [Liquid, AmmoDataRef][] {
    return normalizeLiquidAmmoTypes(st<LiquidTurretStats>(this.block).ammoTypes);
  }

  ammoTypeOf(liquid: Liquid): AmmoDataRef | null {
    for (const [l, data] of this.ammoTypes()) {
      if (l === liquid) return data;
    }
    return null;
  }

  peekAmmo(): BulletType | null {
    if (this.liquids === null) return null;
    const data = this.ammoTypeOf(this.liquids.current());
    return data != null ? bulletFromAmmoData(data) : null;
  }

  useAmmo(): BulletType | null {
    const data = this.liquids !== null ? this.ammoTypeOf(this.liquids.current()) : null;
    if (data == null) return null;
    const type = bulletFromAmmoData(data)!;
    if (!this.cheating() && this.liquids !== null) {
      this.liquids.remove(this.liquids.current(), 1 / type.ammoMultiplier);
    }
    return type;
  }

  hasAmmo(): boolean {
    if (this.liquids === null) return false;
    const data = this.ammoTypeOf(this.liquids.current());
    if (data == null) return false;
    const type = bulletFromAmmoData(data);
    if (type === null) return false;
    return this.liquids.currentAmount() >= 1 / type.ammoMultiplier;
  }

  getAmmoFraction(): number {
    return this.liquids === null ? 0 : this.liquids.currentAmount() / this.block.liquidCapacity;
  }

  acceptItem(_source: Building, _item: Item): boolean {
    return false;
  }

  acceptLiquid(_source: Building, liquid: Liquid): boolean {
    if (this.liquids === null) return false;
    const currentData = this.ammoTypeOf(this.liquids.current());
    const current = this.liquids.current();
    return (
      this.ammoTypeOf(liquid) != null &&
      (current === liquid ||
        (currentData == null && this.liquids.get(current) <= 0.001))
    );
  }
}

// ===========================================================================
// PowerTurret
// ===========================================================================

const shootTypeCache = new WeakMap<object, BulletType | null>();

export class PowerTurretBuild extends TurretBuild {
  getAmmoFraction(): number {
    return this.power === null ? 0 : this.power.status;
  }

  useAmmo(): BulletType | null {
    // nothing used directly
    return this.shootType();
  }

  hasAmmo(): boolean {
    // you can always rotate, but never shoot if there's no power
    return true;
  }

  peekAmmo(): BulletType | null {
    return this.shootType();
  }

  shootType(): BulletType | null {
    const raw = st<PowerTurretStats>(this.block).shootType ?? null;
    if (raw == null) return null;
    const key = raw as unknown as object;
    if (!shootTypeCache.has(key)) {
      shootTypeCache.set(key, bulletFromAmmoData(raw));
    }
    return shootTypeCache.get(key) ?? null;
  }
}

// ===========================================================================
// LaserTurret (continuous beam: meltdown)
// ===========================================================================

export class BulletEntry {
  constructor(
    public bullet: Bullet,
    public x: number,
    public y: number,
    public rotation: number,
    public life: number
  ) {}
}

export class LaserTurretBuild extends PowerTurretBuild {
  bullets: BulletEntry[] = [];

  get shootDuration(): number {
    return st<LaserTurretStats>(this.block).shootDuration ?? 100;
  }

  shouldConsume(): boolean {
    // still consumes power when bullet is around (Java: bullets.any() || isActive(),
    // isActive() = (target != null || wasShooting) && enabled && activationTimer <= 0)
    if (this.bullets.length > 0 || ((this.target != null || this.wasShooting) && this.enabled && this.activationTimer <= 0)) return true;
    return this.isShooting;
  }

  placed(): void {
    super.placed();
    this.reloadCounter = this.reload;
  }

  updateTile(): void {
    super.updateTile();

    // remove dead bullets
    this.bullets = this.bullets.filter((b) => b.bullet.added && b.bullet.type != null && b.life > 0 && b.bullet.owner === this);

    if (this.bullets.length > 0) {
      const stats = st<TurretStats>(this.block);
      const shootX = stats.shootX ?? 0;
      const shootY = stats.shootY != null && Number.isFinite(stats.shootY) ? stats.shootY : (this.block.size * tilesize) / 2;

      for (const entry of this.bullets) {
        const bulletX = this.x + rotVecX(this.turRotation - 90, shootX + entry.x, shootY + entry.y);
        const bulletY = this.y + rotVecY(this.turRotation - 90, shootX + entry.x, shootY + entry.y);
        const angle = this.turRotation + entry.rotation;

        entry.bullet.rotation = angle;
        entry.bullet.x = bulletX;
        entry.bullet.y = bulletY;
        // Java: bullet.time = type.lifetime * type.optimalLifeFract (keeps the
        // continuous beam's fin()/fout() at the optimal draw fraction)
        entry.bullet.time = entry.bullet.type.lifetime * entry.bullet.type.optimalLifeFract;
        entry.bullet.keepAlive = true;
        entry.life -= (Time.delta * this.timeScaleValue()) / Math.max(this.efficiency, 0.00001);
      }

      this.wasShooting = true;
      this.heat = 1;
      this.curRecoil = 1;
    } else if (this.reloadCounter > 0) {
      // Java LaserTurretBuild: cool down by coolant only — the counter counts
      // DOWN to 0 (unlike regular turrets, whose reload counts up to `reload`).
      const stats = st<TurretStats>(this.block);
      const coolant = stats.coolant;
      if (coolant != null && this.liquids != null) {
        const liquid = this.liquids.current();
        const maxUsed = coolant.amount;
        const used = (this.cheating() ? maxUsed : Math.min(this.liquids.get(liquid), maxUsed)) * this.delta();
        this.reloadCounter -= used * liquid.heatCapacity * (stats.coolantMultiplier ?? 5);
        this.liquids.remove(liquid, used);

        if (chanceDelta(0.06 * used)) {
          // coolEffect — entities wave
        }
      } else {
        this.reloadCounter -= this.edelta();
      }
    }
  }

  progressValue(): number {
    return 1 - Mathf.clamp(this.reloadCounter / this.reload);
  }

  /** Java LaserTurretBuild.updateReload — updated in updateTile() depending on coolant. */
  protected updateReload(): void { /* no-op */ }

  updateShooting(): void {
    if (this.bullets.length > 0) return;

    if (this.reloadCounter <= 0 && this.efficiency > 0 && this.shootWarmup >= (st<TurretStats>(this.block).minWarmup ?? 0)) {
      const type = this.peekAmmo();
      if (type != null) {
        this.shoot(type);
        this.reloadCounter = this.reload;
      }
    }
  }

  turnToTarget(targetRot: number): number {
    const fract = this.bullets.length > 0 ? (st<LaserTurretStats>(this.block).firingMoveFract ?? 0.25) : 1;
    this.turRotation = moveTowardAngle(this.turRotation, targetRot, this.efficiency * this.rotateSpeed * this.delta() * fract);
    return this.turRotation;
  }

  handleBullet(bullet: Bullet | null, offsetX: number, offsetY: number, angleOffset: number): void {
    if (bullet != null) {
      this.bullets.push(new BulletEntry(bullet, offsetX, offsetY, angleOffset, this.shootDuration));
    }
  }
}

// ===========================================================================
// Specialized turret approximations (erekir)
// - lustre (ContinuousTurret): shootType-based burst firing (no continuous
//   beam bookkeeping — deviation, documented).
// - sublimate (ContinuousLiquidTurret): liquid ammo + fast reload spray.
// - parallax (TractorBeamTurret): continuous pull + damage beam.
// ===========================================================================

/** lustre — ContinuousTurret without power. */
export class ContinuousTurretBuild extends TurretBuild {
  /** Java ContinuousTurretBuild.lastLength (runtime only since rev 3). */
  lastLength = 0;

  version(): number {
    return 3;
  }

  write(write: Writes): void {
    // Java ContinuousTurretBuild: super (f reload, f rotation) + f(lastLength).
    super.write(write);
    write.f(this.lastLength);
  }

  read(read: Reads, revision: number): void {
    super.read(read, revision);
    if (revision >= 3) {
      this.lastLength = read.f();
    }
  }

  peekAmmo(): BulletType | null {
    const raw = st<PowerTurretStats>(this.block).shootType ?? null;
    if (raw == null) return null;
    const key = raw as unknown as object;
    if (!shootTypeCache.has(key)) {
      shootTypeCache.set(key, bulletFromAmmoData(raw));
    }
    return shootTypeCache.get(key) ?? null;
  }

  useAmmo(): BulletType | null {
    return this.peekAmmo();
  }

  hasAmmo(): boolean {
    return this.peekAmmo() != null;
  }

  getAmmoFraction(): number {
    return 1;
  }
}

/**
 * sublimate — ContinuousLiquidTurret (liquid spray).
 * Java ContinuousLiquidTurretBuild extends ContinuousTurretBuild and adds no
 * further persistence (inherits version 3 + f(lastLength) after the base).
 */
export class ContinuousLiquidTurretBuild extends ContinuousTurretBuild {
  ammoTypes(): [Liquid, AmmoDataRef][] {
    return normalizeLiquidAmmoTypes(st<LiquidTurretStats>(this.block).ammoTypes);
  }

  ammoTypeOf(liquid: Liquid): AmmoDataRef | null {
    for (const [l, data] of this.ammoTypes()) {
      if (l === liquid) return data;
    }
    return null;
  }
}

/** parallax — TractorBeamTurret: pulls and damages air targets. */
export class TractorBeamTurretBuild extends TurretBuild {
  private targetUnit: UnitRef | null = null;

  write(write: Writes): void {
    // Java TractorBeamTurretBuild: super (f reload, f rotation) + f(rotation).
    super.write(write);
    write.f(this.turRotation);
  }

  read(read: Reads, revision: number): void {
    super.read(read, revision);
    this.turRotation = read.f();
  }

  get force(): number {
    return st<{ force?: number; scaledForce?: number }>(this.block).force ?? 0.3;
  }

  get beamDamage(): number {
    return st<{ damage?: number }>(this.block).damage ?? 0;
  }

  hasAmmo(): boolean {
    return true;
  }

  peekAmmo(): BulletType | null {
    return null;
  }

  updateShooting(): void {
    // continuous beam: pull + damage
    if (this.target == null) return;
    const u = this.targetUnit;
    if (u == null || u.dead || !u.isValid()) return;

    u.impulse?.call(u,
      trnsx(this.turRotation, this.force * this.delta()),
      trnsy(this.turRotation, this.force * this.delta())
    );
    if (this.beamDamage > 0) {
      // Java TractorBeamTurret.java L125: damageContinuousPierce(damage * eff
      // * timeScale * state.rules.blockDamage(team)) — armor PIERCED; the
      // frame delta is applied INSIDE damageContinuousPierce.
      const amount = this.beamDamage * this.efficiency * this.timeScaleValue() * state.rules.blockDamage(this.team);
      const pierced = u as unknown as { damageContinuousPierce?: (amount: number) => void };
      if (typeof pierced.damageContinuousPierce === 'function') {
        pierced.damageContinuousPierce.call(u, amount);
      } else {
        u.damage?.call(u, amount * Time.delta);
      }
    }
  }

  protected findTarget(): void {
    const units = queryUnits(null, this.x, this.y, this.range, (u) => {
      if (u.dead || !u.isValid()) return false;
      if (u.team.id === this.team.id) return false;
      if (u.isGrounded() && !this.shootsGround) return false;
      if (!u.isGrounded() && !this.shootsAir) return false;
      return true;
    });
    let best: UnitRef | null = null;
    let bestDst = Infinity;
    for (const u of units) {
      const d = (u.x - this.x) ** 2 + (u.y - this.y) ** 2;
      if (d < bestDst) {
        bestDst = d;
        best = u;
      }
    }
    this.targetUnit = best;
    this.target = best != null ? this.unitTarget(best) : null;
  }

  draw(): void {
    if (!canDraw()) return;
    const base = findRegion(this.block.name);
    if (base !== null) Draw.rect(base, this.x, this.y);

    const turretRegion = findRegion(`${this.block.name}-preview`) ?? findRegion(this.block.name);
    if (turretRegion !== null) {
      Draw.rect(turretRegion, this.x, this.y, this.turRotation - 90);
    }

    if (this.targetUnit != null && this.wasShooting) {
      Draw.color('#dfd3f5');
      Lines.stroke(1);
      Lines.line(this.x, this.y, this.targetUnit.x, this.targetUnit.y);
      Draw.color();
    }
  }
}
