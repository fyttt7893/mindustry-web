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
 *   `accurateDelay` charge-time offset stays 0 — no vanilla turret enables it
 *   (lancer sets accurateDelay = false, Blocks.java L3577).
 * - Ammo resolution: the FINAL content wave stores turret ammo as AmmoData
 *   records (content/blocks-def.ts) — `Map<Item, AmmoData>` for ItemTurrets,
 *   `Map<Liquid, AmmoData>` for LiquidTurrets, `shootType: AmmoData` for
 *   PowerTurrets. `bulletFromAmmoData()` materializes a live BulletType from
 *   such a record on first use (mirroring Java's inline anonymous bullets,
 *   which are real content entries).
 * - Shoot patterns: per-pattern bullet offsets + per-bullet DELAYS are 1:1
 *   with Java (delay = firstShotDelay + shotDelay·i, scheduled via Time.run
 *   with the barrel-counter swap — Turret.java L744-776; vanilla users:
 *   lancer firstShot 40, scatter 5, swarmer 5, salvo 3). Only the ShootHelix
 *   weave MOVER is unported (bullet-system limitation, documented deviation).
 */
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Reads, Writes } from '@/game/arc/util/io';
import { Color } from '@/game/arc/graphics/color';
import { content, ContentType } from '@/game/mindustry/core/content';
import { Draw, Fill, Lines } from '@/game/arc/graphics/batch';
import { Drawf } from '@/game/mindustry/graphics/drawf';
import { Layer } from '@/game/mindustry/graphics/layer';
import { Vars } from '@/game/mindustry/core/vars';
import { Team } from '@/game/mindustry/core/teams';
import { state } from '@/game/mindustry/core/state';
import { fogControl } from '@/game/mindustry/game/fogcontrol';
import { Predict } from '@/game/mindustry/entities/predict';
import { Fire, Fires } from '../../entities/fires';
import { Building } from '../building';
import type { Block } from '../block';
import { BlockStatus } from '../block';
import { world } from '../world';
import type { Item, Liquid } from '../../type/types';
import type { AmmoData, ShootPatternData } from '../../content/blocks-def';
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
import { EmptyBulletType } from '../../entities/bullets-extra';
import type { BulletOwner } from '../../entities/bullets';
import {
  Timers,
  UnitRef,
  angleTo,
  approachDelta,
  canDraw,
  findRegion,
  moveTowardAngle,
  playSound,
  queryUnits,
  runEffect,
  st,
  trnsx,
  trnsy,
  BehaviorBuild,
} from './behavior-bridge';
import { Effect, Pal, Interp, Drawf as DrawfFx } from '../../entities/effects';
import { LAccess } from '../../logic/logic';
import type { LAccessE } from '../../logic/logic';
// T10: turret active-sound loops (Turret.java L298/L498-499) + DrawParts
// dispatch (T12 — DrawTurret.java L90-119).
// M3: tractor-beam global loop voice (TractorBeamTurret.java L112-114 →
// SoundControl.java L357-460) + world-unload cleanup (weather.ts pattern).
import { getSound, calcPan, calcFalloff, type Sound } from '@/game/arc/audio/audio';
import { Core } from '@/game/core';
import { Events, ResetEvent, WorldLoadEvent, Trigger } from '../../core/events';
import { Items } from '../../content/items';
import { renderer } from '../../graphics/renderer';
import { queueZDraw } from '../../graphics/blockrenderer';
import {
  DrawPart,
  PartMove,
  PartParams,
  PartProgress,
  RegionPart,
  ShapePart,
  arcAbsin,
  partParams,
  pp,
} from '../../graphics/drawparts';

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
  /** Turret.targetUnderBlocks — also target blocks with underBullets (conveyors). Default TRUE (Java). */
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
  targetInterval?: number;
  newTargetInterval?: number;
  /** name of the shoot sound (audio wave) */
  shootSound?: string;
  /** Volume of the shoot sound (Turret.shootSoundVolume, default 1). */
  shootSoundVolume?: number;
  loopSound?: string;
  /** Active loop base volume (Turret.loopSoundVolume, default 0.5). */
  loopSoundVolume?: number;
  soundPitchMin?: number;
  soundPitchMax?: number;
  /** Number of per-barrel recoil counters (Turret.recoils, -1 = none). */
  recoils?: number;
  /** velocity randomization fraction (Turret.velocityRnd) */
  velocityRnd?: number;
  /** coolant consumer attached by the content wave (ConsumeCoolantDef). */
  coolant?: { amount: number } | null;
  coolantMultiplier?: number;
  /** shoot pattern data (blocks-def ShootPatternData — Java entities.pattern.*). */
  shootPattern?: ShootPatternData | null;
  /** whether the turret rotates to the target (default true) */
  rotate?: boolean;
  /** Whether the turret keeps tracking while charging (Turret.moveWhileCharging,
   *  default true; lancer false — Turret.java L80/L665-667). */
  moveWhileCharging?: boolean;
  /** Whether reload continues while charging (Turret.reloadWhileCharging, default
   *  true — no vanilla turret pauses; Turret.java L82/L717). */
  reloadWhileCharging?: boolean;
  /** Sound played once when a charge begins (Turret.chargeSound, default 'none';
   *  lancer 'chargeLancer' — Turret.java L126/L750). */
  chargeSound?: string;
  /** If true, ammo is only consumed once per shot regardless of bullet count (Turret.consumeAmmoOnce, default true). */
  consumeAmmoOnce?: boolean;
  /** Optional override for all shoot effects (Turret.shootEffect — null = the bullet type's own). */
  shootEffect?: string | null;
  /** Optional override for all smoke effects (Turret.smokeEffect). */
  smokeEffect?: string | null;
  /** Effect created when ammo is used (Turret.ammoUseEffect, default 'none'). */
  ammoUseEffect?: string;
  /** How far back casings eject from the block center (Turret.ammoEjectBack, default 1). */
  ammoEjectBack?: number;
  /** Screen shake intensity per shot (Turret.shake, default 0 = none). */
  shake?: number;
  /** DrawTurret.basePrefix (DrawTurret.java L27) — erekir turrets use "reinforced-"
   *  so the base falls back to reinforced-block-<size>. */
  basePrefix?: string;
  /** Visual elevation of the turret shadow, -1 = size/2 (Turret.java L149-150/L207). */
  elevation?: number;
  /** Power curve applied to visual recoil (Turret.recoilPow, default 1.8 — L146). */
  recoilPow?: number;
  /** Turret heat glow color (Turret.heatColor = Pal.turretHeat ab3400 — Turret.java L114). */
  heatColor?: Color;
  /** Ticks shoot warmup is held after losing target (Turret.warmupMaintainTime,
   *  default 0 = disabled; titan/smite/malign override 120 — L84). */
  warmupMaintainTime?: number;
  /** Minimum firing distance in world units (Turret.minRange, default 0). */
  minRange?: number;
  /** Extra lifetime fraction for artillery shells (Turret.scaleLifetimeOffset). */
  scaleLifetimeOffset?: number;
  /** Whether to lead moving targets by bullet speed (Turret.predictTarget,
   *  default true — Turret.java L105; scathe sets false, Blocks.java L5215:
   *  its missiles home, prediction double-leads them). */
  predictTarget?: boolean;
  /** Java Turret.unitSort (Turret.java L107, UnitSorts.java) — 'closest'
   *  (default) or 'strongest' (foreshadow/lustre/scathe/malign). */
  unitSort?: string;
  /** Java Turret.trackingRange (Turret.java L72) — lock-on range beyond the
   *  firing range (smite/malign 1.4×; clamped to >= range at init L217). */
  trackingRange?: number;
}

/** TractorBeamTurret fields (TractorBeamTurret.java L24-26 — parallax). */
export interface TractorBeamTurretStats extends TurretStats {
  shootLength?: number;
  laserWidth?: number;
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
  /** Bullet-type-level shoot sound (BulletType.shootSound — overrides the block's). */
  shootSound?: string;
  spawnUnit?: string;
  length?: number;
  buildingDamageMultiplier?: number;
  armorMultiplier?: number;
  pierceBuilding?: boolean;
  inaccuracy?: number;
  puddleLiquid?: Liquid | null;
  /** BulletType.hitColor override (meltdown: Pal.meltdownHit ffb98b — Blocks.java L4334). */
  hitColor?: string;
  /** BulletType.timescaleDamage (meltdown true — continuous lasers scale damage
   *  with state timeScale; Blocks.java L4337). */
  timescaleDamage?: boolean;
  /** BulletType.chargeEffect — string[] = Java MultiEffect children fired
   *  together (lancer: lancerLaserCharge + lancerLaserChargeBegin, Blocks.java L3587). */
  chargeEffect?: string | string[];
  // ---- nested-bullet / v160.8 fields (all declared on AmmoData, blocks-def
  // L100-211; consumed since W21-A6 — the W20R-R4 bullets-extra wiring) ----
  /** BulletType.hitSize (breach carbide frag: 7, Blocks.java L4422). */
  hitSize?: number;
  /** BulletType.hittable (disperse surge interval bullet: false, L4962). */
  hittable?: boolean;
  /** BulletType.collides master toggle (titan oxide interval: false, L4780). */
  collides?: boolean;
  /** BulletType.instantDisappear (titan oxide interval: true, L4783). */
  instantDisappear?: boolean;
  /** BulletType.pierceArmor (titan carbide frag: true, L4728). */
  pierceArmor?: boolean;
  /** BulletType.scaledSplashDamage (titan frags: true, L4686/L4727). */
  scaledSplashDamage?: boolean;
  /** BulletType.lightningLengthRand (disperse surge interval: 4, L4957). */
  lightningLengthRand?: number;
  /** BulletType.lightningCone (disperse surge interval: 30, L4959). */
  lightningCone?: number;
  /** Java BulletType.fragBullet — nested ammo data, materialized recursively. */
  fragBullet?: AmmoDataRef;
  /** Java BulletType.fragOnHit (afflict: false — frags on despawn, L5044). */
  fragOnHit?: boolean;
  fragVelocityMin?: number;
  fragVelocityMax?: number;
  fragLifeMin?: number;
  fragSpread?: number;
  fragRandomSpread?: number;
  /** Java BulletType.intervalBullet — nested ammo data, materialized recursively. */
  intervalBullet?: AmmoDataRef;
  bulletInterval?: number;
  intervalBullets?: number;
  intervalAngle?: number;
  intervalSpread?: number;
  intervalRandomSpread?: number;
  /** Java BulletType.unitSort (v160.8 BulletType.java L125) — per-ammo target
   *  sort; Turret.findEnemy prefers it over the block sort (v160.8
   *  Turret.java L643, W20R-R7 handover). */
  unitSort?: 'closest' | 'strongest' | 'grouped';
}

const ammoBulletCache = new WeakMap<object, BulletType>();

/**
 * Charge FX names per materialized bullet type (Java MultiEffect —
 * MultiEffect.java L18-24 fires EVERY child effect at the same position;
 * lancer: lancerLaserCharge + lancerLaserChargeBegin, Blocks.java L3587).
 * BulletType.chargeEffect holds a single name, so the full list rides here
 * and TurretBuild.shoot fires them all (MultiEffect semantics).
 */
const chargeEffectList = new WeakMap<BulletType, string[]>();

/** All charge FX names for a bullet type (empty when none). */
function chargeEffectsOf(type: BulletType): string[] {
  const list = chargeEffectList.get(type);
  if (list != null) return list;
  return type.chargeEffect !== 'none' ? [type.chargeEffect] : [];
}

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
    case 'EmptyBulletType':
      // Java EmptyBulletType (entities/bullet/EmptyBulletType.java L5-11) — a
      // zero-speed, no-collision config holder for frag/interval spawn trees.
      // Vanilla use: titan's oxide ammo cluster (Blocks.java L4771/L4776 —
      // fragBullet + nested intervalBullet chain). W20R-R4 handover wiring.
      type = new EmptyBulletType();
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
  // Nested frag bullet (Java BulletType.fragBullet): recursive materialization
  // with the per-record WeakMap cache — when ONE AmmoData record is both
  // fragBullet and intervalBullet (afflict: `fragBullet = intervalBullet = new
  // BasicBulletType(3f, 35)` Blocks.java L5066) the cache returns the SAME
  // BulletType instance, exactly like Java's shared object. Nested data exists
  // for breach carbide (L4418), titan carbide (L4713), titan oxide
  // EmptyBulletType (L4771) and afflict (L5066); the flat fragDamage fallback
  // below remains for the content wave's approximated entries.
  if (d.fragBullet != null) {
    type.fragBullet = bulletFromAmmoData(d.fragBullet);
  } else if (d.fragBullets !== undefined) {
    // content wave stores frag damage only; build a small frag bullet
    const frag = new PlainBulletType(d.speed ?? 1, d.fragDamage ?? (d.damage ?? 1) / 2);
    frag.lifetime = type.lifetime * 0.6;
    type.fragBullet = frag;
  }
  if (d.fragBullets !== undefined) type.fragBullets = d.fragBullets;
  // Java BulletType frag-spread fields (breach carbide fragRandomSpread=0 /
  // fragSpread=25 / fragVelocityMin=1 — Blocks.java L4414-4416; afflict
  // fragVelocityMin=0.5 / fragVelocityMax=1.2 / fragLifeMin=0.5 — L5093-5096;
  // titan carbide fragLifeMin=1.5 — L4710).
  if (d.fragOnHit !== undefined) type.fragOnHit = d.fragOnHit;
  if (d.fragVelocityMin !== undefined) type.fragVelocityMin = d.fragVelocityMin;
  if (d.fragVelocityMax !== undefined) type.fragVelocityMax = d.fragVelocityMax;
  if (d.fragLifeMin !== undefined) type.fragLifeMin = d.fragLifeMin;
  if (d.fragSpread !== undefined) type.fragSpread = d.fragSpread;
  if (d.fragRandomSpread !== undefined) type.fragRandomSpread = d.fragRandomSpread;
  // Nested interval bullet (Java BulletType.intervalBullet + bulletInterval /
  // intervalBullets / intervalAngle / intervalSpread / intervalRandomSpread):
  // afflict (Blocks.java L5087-5091), disperse surge (L4952-4965), and titan
  // oxide's nested EmptyBulletType carrier (L4771-4786) all fire sub-bullets
  // every bulletInterval ticks from a moving/stationary parent.
  if (d.intervalBullet != null) {
    type.intervalBullet = bulletFromAmmoData(d.intervalBullet);
  }
  if (d.bulletInterval !== undefined) type.bulletInterval = d.bulletInterval;
  if (d.intervalBullets !== undefined) type.intervalBullets = d.intervalBullets;
  if (d.intervalAngle !== undefined) type.intervalAngle = d.intervalAngle;
  if (d.intervalSpread !== undefined) type.intervalSpread = d.intervalSpread;
  if (d.intervalRandomSpread !== undefined) type.intervalRandomSpread = d.intervalRandomSpread;
  // flat v160.8/behavioral extras used by the Erekir nested trees
  // (hitSize/hittable/collides/instantDisappear — Blocks.java L4422/L4962/
  // L4780/L4783; pierceArmor L4728; scaledSplashDamage L4686/L4727;
  // lightningLengthRand/lightningCone L4957/L4959).
  if (d.hitSize !== undefined) type.hitSize = d.hitSize;
  if (d.hittable !== undefined) type.hittable = d.hittable;
  if (d.collides !== undefined) type.collides = d.collides;
  if (d.instantDisappear !== undefined) type.instantDisappear = d.instantDisappear;
  if (d.pierceArmor !== undefined) type.pierceArmor = d.pierceArmor;
  if (d.scaledSplashDamage !== undefined) type.scaledSplashDamage = d.scaledSplashDamage;
  if (d.lightningLengthRand !== undefined) type.lightningLengthRand = d.lightningLengthRand;
  if (d.lightningCone !== undefined) type.lightningCone = d.lightningCone;
  // Per-ammo unit target sort (v160.8 BulletType.java L125) — consumed by
  // findBestUnit below (v160.8 Turret.java L643).
  if (d.unitSort !== undefined) type.unitSort = d.unitSort;
  if (d.hitEffect !== undefined) type.hitEffect = d.hitEffect;
  if (d.despawnEffect !== undefined) type.despawnEffect = d.despawnEffect;
  if (d.shootEffect !== undefined) type.shootEffect = d.shootEffect;
  if (d.smokeEffect !== undefined) type.smokeEffect = d.smokeEffect;
  // Java: ammo-level shootSound (e.g. breach carbide Sounds.shootBreachCarbide,
  // Blocks.java L4411) — BulletType.shootSound wins over the block's (Turret.java L796).
  if (d.shootSound !== undefined) type.shootSound = d.shootSound;
  if (d.buildingDamageMultiplier !== undefined) type.buildingDamageMultiplier = d.buildingDamageMultiplier;
  if (d.armorMultiplier !== undefined) type.armorMultiplier = d.armorMultiplier;
  if (d.inaccuracy !== undefined) type.inaccuracy = d.inaccuracy;
  // W13-R1 L4 — meltdown shootType keys (Blocks.java L4334/L4337):
  // hitColor = Pal.meltdownHit (ffb98b — the class default would be colors[2]
  // ff9c5a, tinting the muzzle FX slightly off) + timescaleDamage = true
  // (continuous lasers only — BulletType field lives on ContinuousBulletType).
  if (d.timescaleDamage !== undefined && type instanceof ContinuousBulletType) {
    type.timescaleDamage = d.timescaleDamage;
  }
  if (d.hitColor !== undefined) type.hitColor = new Color().setHex(d.hitColor);
  // Charge FX: a list = Java MultiEffect children, fired together from
  // TurretBuild.shoot (see chargeEffectList).
  if (d.chargeEffect !== undefined) {
    const fx = Array.isArray(d.chargeEffect) ? d.chargeEffect : [d.chargeEffect];
    if (fx.length > 0 && fx[0] !== 'none') {
      type.chargeEffect = fx[0];
      chargeEffectList.set(type, fx);
    }
  }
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

// ===========================================================================
// SoundLoop (T10 — active turret loop sounds)
// ===========================================================================

/**
 * Port of mindustry/audio/SoundLoop.java — a looping sound at a position with
 * a 0.05·delta fade in/out, one per active turret (Turret.java L298:
 * `soundLoop = loopSound == Sounds.none ? null : new SoundLoop(loopSound,
 * loopSoundVolume)`; driven from updateTile L498-499).
 *
 * DEVIATION (documented): arc's `Core.audio.set(id, pan, volume)` — live
 * update of a playing voice — has no equivalent in the WebAudio port, so a
 * changed audible volume re-anchors the voice (stop + re-loop) once it moved
 * by >= 0.1, the same approach as the weather loop system (type/weather.ts
 * updateSoundLoops).
 */
class TurretSoundLoop {
  /** SoundLoop.java L10 — fadeSpeed. */
  private static readonly fadeSpeed = 0.05;

  private voiceId = 0;
  private anchoredVol = -1;
  private volume = 0;

  constructor(private readonly sound: Sound, private readonly baseVolume: number) {}

  /** SoundLoop.update(x, y, play, volumeScl) (SoundLoop.java L25-47). */
  update(x: number, y: number, play: boolean, volumeScl: number): void {
    if (this.baseVolume <= 0) return;

    if (play) {
      // Java L34-36: fade in.
      this.volume = Mathf.clamp(this.volume + TurretSoundLoop.fadeSpeed * Time.delta, 0, 1);
    } else {
      // Java L37-43: fade out; release the voice once silent.
      this.volume = Mathf.clamp(this.volume - TurretSoundLoop.fadeSpeed * Time.delta, 0, 1);
      if (this.volume <= 0.001) {
        this.stop();
        return;
      }
    }

    const cam = renderer.camera;
    // Java L30/L45: sound.calcVolume(x, y) * volume * baseVolume * volumeScl —
    // calcVolume = calcFalloff (arc Sound.java L151-160, Audio.falloff 16000);
    // the sfxVolume factor is applied by the sound bus in this port.
    const vol = calcFalloff(x, y, cam.position.x, cam.position.y) * this.volume * this.baseVolume * volumeScl;
    const pan = calcPan(x, cam.position.x, cam.width);

    if (this.voiceId <= 0) {
      if (vol > 0.01) {
        this.voiceId = this.sound.loop(vol, pan, 1, false);
        this.anchoredVol = vol;
      }
    } else if (vol <= 0.001) {
      this.stop();
    } else if (Math.abs(vol - this.anchoredVol) >= 0.1) {
      // DEViation (class doc): re-anchor instead of Core.audio.set.
      this.sound.stopVoice(this.voiceId);
      this.voiceId = this.sound.loop(vol, pan, 1, false);
      this.anchoredVol = vol;
    }
  }

  /** SoundLoop.stop (L49-55). */
  stop(): void {
    if (this.voiceId > 0) {
      this.sound.stopVoice(this.voiceId);
      this.voiceId = 0;
      this.volume = 0;
    }
    this.anchoredVol = -1;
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
  /** float turret rotation in degrees (Java TurretBuild.rotation —
   *  BaseTurretBuild.rotation = 90, BaseTurret.java L114: fresh turrets face
   *  UP, not EAST). */
  turRotation = 90;
  reloadCounter = 0;
  /** Java: TurretBuild.lastRangeChange (Turret.java L300) — last ammo range
   * bonus seen by the fog forceUpdate check (L549-554). */
  protected lastRangeChange = 0;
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
  /** Java TurretBuild.soundLoop (Turret.java L298) — built lazily on first
   *  update (null when loopSound == Sounds.none). */
  protected soundLoop: TurretSoundLoop | null | undefined;
  /** Java TurretBuild.curRecoils (Turret.java L297) — per-barrel recoil
   *  counters (duo 2, cyclone 3); null while Turret.recoils <= 0. */
  curRecoils: number[] | null = null;

  // ------------------------------------------------------------------ stats

  get range(): number {
    const base = st<TurretStats>(this.block).range ?? 80;
    const ammo = this.peekAmmo();
    // Java: TurretBuild.range (Turret.java L341-347) — UNCONDITIONAL
    // `range + peekAmmo().rangeChange` (negative rangeChange SHORTENS the
    // range: disperse-thorium −120, Blocks.java L4871).
    return ammo != null ? base + ammo.rangeChange : base;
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

  /** Java Turret.consumeAmmoOnce (default true). */
  get consumeAmmoOnce(): boolean {
    return st<TurretStats>(this.block).consumeAmmoOnce !== false;
  }

  /** Java shoot.firstShotDelay (ShootPattern.java L11 — lancer 40, Blocks.java L3565). */
  get firstShotDelay(): number {
    return st<TurretStats>(this.block).shootPattern?.firstShotDelay ?? 0;
  }

  /** Java TurretBuild.progress (Turret.java L425-427) — clamp(reloadCounter /
   *  reload); LaserTurretBuild overrides with 1 - clamp (LaserTurret.java
   *  L110-112). Used by DrawTurret parts (1 - progress). */
  progressValue(): number {
    return Mathf.clamp(this.reloadCounter / this.reload);
  }

  override fogRadius(): number {
    // Java: TurretBuild.fogRadius (Turret.java L420-422) — note `range` is
    // the BLOCK field (outer Turret.range), NOT the range() method: the ammo
    // range bonus is added separately here.
    const stats = st<{ range?: number; fogRadiusMultiplier?: number }>(this.block);
    const range = stats.range ?? 80;
    const ammoRange = this.hasAmmo() ? (this.peekAmmo()?.rangeChange ?? 0) : 0;
    return (range + ammoRange) / tilesize * (stats.fogRadiusMultiplier ?? 1);
  }

  /** Java TurretBuild.getAmmoContent (Turret.java L319-321) — null base;
   *  ItemTurretBuild/LiquidTurretBuild return the current ammo (used by
   *  DrawTurret ammoParts, DrawTurret.java L108-119). */
  getAmmoContent(): Item | Liquid | null {
    return null;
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

  /** Java TurretBuild.shouldActiveSound (Turret.java L828-830). */
  protected shouldActiveSound(): boolean {
    return this.shootWarmup > 0.01;
  }

  /** Java TurretBuild.activeSoundVolume (Turret.java L824-826). */
  protected activeSoundVolume(): number {
    return this.shootWarmup;
  }

  /** Java TurretBuild.remove (Turret.java L303-308) — stop the loop sound. */
  onRemoved(): void {
    super.onRemoved();
    if (this.soundLoop != null) this.soundLoop.stop();
  }

  /** Java TurretBuild.onDestroyed (L310-315) — stop the loop sound. */
  onDestroyed(): void {
    super.onDestroyed();
    if (this.soundLoop != null) this.soundLoop.stop();
  }

  /** Java Turret.placeEnded (Turret.java L270-275) — snap the turret's aim
   *  to the placement rotation when the block is rotatable. The port's
   *  constructFinish (buildblock.ts) calls build.placed() at the same point
   * where Java fires block.placeEnded, so this is the port-side hook. */
  placed(): void {
    super.placed();
    if (this.block.rotate) this.turRotation = this.rotdeg();
  }

  status(): BlockStatus {
    // Java TurretBuild.status (Turret.java L369-371)...
    if (this.enabled && !this.hasAmmo()) return BlockStatus.noInput;
    // ...whose super is BaseTurretBuild.status (BaseTurret.java L143-144):
    // `(activationTimer <= 0) ? super.status() : BlockStatus.inactive` — a
    // turret disabled by logic/activation shows the light-gray square.
    return this.activationTimer <= 0 ? super.status() : BlockStatus.inactive;
  }

  // ------------------------------------------------------------- update

  updateTile(): void {
    if (!this.validateTarget()) this.target = null;
    // Java: isShooting = alwaysShooting || (player ? unit.isShooting() :
    // logicControlled() ? logicShooting : target != null)
    this.isShooting = this.logicControlled ? this.logicShooting : this.target != null;

    // Java: Turret.java L298 + L498-499 — one positional loop sound per active
    // turret (meltdown beamMeltdown/2f, sublimate shootSublimate/1f, lustre
    // beamLustre/1f, smite loopGlow/0.8f, malign loopMalign/1.3f).
    if (this.soundLoop === undefined) {
      const ls = st<TurretStats>(this.block).loopSound;
      this.soundLoop =
        ls != null && ls !== 'none'
          ? new TurretSoundLoop(getSound(ls), st<TurretStats>(this.block).loopSoundVolume ?? 0.5)
          : null;
    }
    if (this.soundLoop !== null) {
      this.soundLoop.update(this.x, this.y, this.shouldActiveSound(), this.activeSoundVolume());
    }

    const warmupTarget = (this.isShooting && this.canConsume()) || this.charging() ? 1 : 0;
    if (warmupTarget > 0) this.warmupHold = 1;
    if (this.warmupHold > 0) {
      // Java: Turret.java L506-508 — warmupHold -= delta / warmupMaintainTime
      // (default 0 → −Infinity → hold disabled; titan/smite/malign 120).
      this.warmupHold -= Time.delta / (st<TurretStats>(this.block).warmupMaintainTime ?? 0);
    }
    const effectiveWarmup = this.warmupHold > 0 ? 1 : warmupTarget;

    this.shootWarmup = lerpD(
      this.shootWarmup,
      effectiveWarmup,
      // Java default shootWarmupSpeed = 0.1 (Turret.java L82).
      (st<TurretStats>(this.block).shootWarmupSpeed ?? 0.1) * (warmupTarget > 0 ? this.efficiency : 1)
    );

    this.wasShooting = false;

    // Java: Turret.java init L209-210 — recoilTime/cooldownTime < 0 resolve to
    // reload; defaults recoilTime −1 / cooldownTime 20 (L143-148).
    const recoilTime = st<TurretStats>(this.block).recoilTime;
    const cooldownTime = st<TurretStats>(this.block).cooldownTime;
    const recoilTimeVal = recoilTime != null && recoilTime >= 0 ? recoilTime : this.reload;
    this.curRecoil = Mathf.approachDelta(this.curRecoil, 0, 1 / recoilTimeVal);
    this.heat = Mathf.approachDelta(this.heat, 0, 1 / (cooldownTime != null && cooldownTime >= 0 ? cooldownTime : this.reload));
    // Java: Turret.java L517-522 — per-barrel recoil counters decay likewise.
    const recoilsCount = st<TurretStats>(this.block).recoils ?? -1;
    if (recoilsCount > 0) {
      if (this.curRecoils == null) this.curRecoils = new Array<number>(recoilsCount).fill(0);
      for (let i = 0; i < recoilsCount; i++) {
        this.curRecoils[i] = Mathf.approachDelta(this.curRecoils[i], 0, 1 / recoilTimeVal);
      }
    }
    // Java: Turret.java L527 — charge ramps 0→1 over firstShotDelay ticks
    // while bullets are queued (lancer's charge glow reads it via PartParams).
    this.charge = this.charging() ? Mathf.approachDelta(this.charge, 1, 1 / this.firstShotDelay) : 0;

    if (this.logicControlTime > 0) {
      this.logicControlTime -= Time.delta;
    }

    if (this.rotatesToTarget) {
      // sync underlying 0-3 rotation from the float rotation
      this.rotation = Mathf.mod(Math.round(this.turRotation / 90), 4);
    }

    this.handleReload();

    // Java: Turret.java L549-554 — when the loaded ammo's range bonus changes
    // (e.g. swarm/homing ammo), the team's fog must be re-rendered.
    if (state.rules.fog) {
      const newRange = this.hasAmmo() ? (this.peekAmmo()?.rangeChange ?? 0) : 0;
      if (newRange !== this.lastRangeChange) {
        this.lastRangeChange = newRange;
        fogControl.forceUpdate(this.team, this);
      }
    }

    if (this.activationTimer > 0) {
      this.activationTimer -= Time.delta;
      return;
    }

    if (this.hasAmmo()) {
      if (Number.isNaN(this.reloadCounter)) this.reloadCounter = 0;

      if (this.timer(Timers.target, this.targetIntervalFor(this.target != null))) {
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
          // Java: Turret.java L580 — NaN-recovery guard (corrupted saves).
          if (Number.isNaN(this.turRotation)) this.turRotation = 0;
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

  /** Java: the target-timer interval — `target != null ? newTargetInterval :
   *  targetInterval` (Turret.java L565). newTargetInterval resolves to
   *  targetInterval when <= 0 at init (Turret.java L210) — the content default
   *  is -1 (blocks-def.ts), which the old `??` chain passed through VERBATIM,
   *  making Interval.check(-1) always-true → findTarget ran EVERY FRAME for
   *  any turret holding a target (W20-B1). */
  protected targetIntervalFor(hasTarget: boolean): number {
    const stats = st<TurretStats>(this.block);
    const base = stats.targetInterval ?? 20;
    if (!hasTarget) return base;
    const newInterval = stats.newTargetInterval;
    // Java init L210: if(newTargetInterval <= 0f) newTargetInterval = targetInterval;
    return newInterval != null && newInterval > 0 ? newInterval : base;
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
    // Java: TurretBuild.findTarget (Turret.java L647-659) — search the firing
    // range first; if (and only if) nothing is found and the block extends its
    // tracking range (smite/malign: trackingRange = range * 1.4f, Blocks.java
    // L5914/L6257), search again so the turret LOCKS ON (rotates + warms up)
    // toward distant targets it cannot yet shoot. The block field is clamped
    // to >= range at init (Turret.java L217); the runtime pass adds the ammo
    // range bonus (trackingRange() = range() + trackingRange - range, L349-351).
    const stats = st<TurretStats>(this.block);
    const range = this.range;
    this.target = this.findEnemy(range);

    const trackBase = Math.max(stats.range ?? 80, stats.trackingRange ?? 0);
    const trackRange = trackBase + (this.peekAmmo()?.rangeChange ?? 0);
    // Java L652: !Mathf.equal(trackRange, range) && target == null
    if (Math.abs(trackRange - range) > 0.0001 && this.target == null) {
      this.target = this.findEnemy(trackRange);
    }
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

  /** Java Units.bestEnemy (Units.java L318-340) over the bridge query — sort
   *  cost from the UnitSorts table (Turret.unitSort / per-ammo
   *  BulletType.unitSort), targetPriority first, plus the fog-visibility
   *  filter (Java L328 `e.inFogTo(team)`). */
  protected findBestUnit(range: number, missiles: boolean): UnitRef | null {
    if (!this.shootsAir && !this.shootsGround) return null;

    // Java v160.8 Turret.java L641-643 (findEnemy): the AMMO's unitSort
    // overrides the block-level Turret.unitSort (v159.7 Turret.java L107,
    // default UnitSorts.closest) unless it is the 'closest' default — titan's
    // per-ammo sorts (Blocks.java L4702/L4741/L4820) and ripple's block sort
    // ride on this (v160.8 addition, W20R-R7 handover).
    const ammo = this.peekAmmo();
    const ammoSort = ammo != null ? ammo.unitSort : 'closest';
    const sort = ammoSort !== 'closest'
      ? ammoSort
      : (st<TurretStats>(this.block).unitSort ?? 'closest');

    const costOf = (u: UnitRef, dx: number, dy: number): number => {
      const dst2 = dx * dx + dy * dy;
      // Java UnitSorts.java (v159.7 L11-18, v160.8 L11-19) — the full Sortf
      // table; v160.8 adds grouped (L19, defined L27-29).
      switch (sort) {
        case 'closest': return dst2; // L11: closest = Unit::dst2
        case 'farthest': return -dst2; // L12
        // L13: strongest = (u,x,y) -> -u.maxHealth + Mathf.dst2(u.x,u.y,x,y)/6400f
        case 'strongest': return -u.maxHealth() + dst2 / 6400;
        // L14: weakest = u.maxHealth + dst2/6400f
        case 'weakest': return u.maxHealth() + dst2 / 6400;
        default: {
          // v160.8 L19/L27-29: grouped(0.003f) =
          //   -u.team.data().getClustered(u.x,u.y) + Mathf.dst(u.x,u.y,x,y)*0.003f
          // — prefers the densest ground-unit cluster (artillery clustering).
          if (sort === 'grouped') {
            const data = Team.all[u.team.id]?.data();
            const clustered = data != null ? data.getClustered(u.x, u.y) : 0;
            return -clustered + Math.sqrt(dst2) * 0.003;
          }
          // L15-18: armor/shield sorts — structural reads (0 for fakes).
          const armor = (u as unknown as { armor?: number }).armor ?? 0;
          const shield = (u as unknown as { shield?: number }).shield ?? 0;
          if (sort === 'mostArmor') return -armor + dst2 / 6400;
          if (sort === 'leastArmor') return armor + dst2 / 6400;
          if (sort === 'mostShield') return -shield + dst2 / 6400;
          if (sort === 'leastShield') return shield + dst2 / 6400;
          return dst2;
        }
      }
    };

    let best: UnitRef | null = null;
    let bestCost = 0;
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
      // Java bestEnemy L328: e.inFogTo(team) — units hidden by dynamic fog are
      // never targeted (duck-typed: absent on fake units = always visible).
      if ((u as unknown as { inFogTo?: (t: unknown) => boolean }).inFogTo?.(this.team) === true) return false;
      // Java bestEnemy margin: within(x, y, range + hitSize/2)
      const dx = u.x - this.x, dy = u.y - this.y;
      const r = range + u.hitSize / 2;
      return dx * dx + dy * dy <= r * r;
    });

    for (const u of units) {
      const dx = u.x - this.x, dy = u.y - this.y;
      const cost = costOf(u, dx, dy);
      const priority = (u as unknown as { type?: { targetPriority?: number } }).type?.targetPriority ?? 0;
      // Java: (result == null || cost < cdist || priority > cpriority) && priority >= cpriority
      if ((best === null || cost < bestCost || priority > bestPriority) && priority >= bestPriority) {
        best = u;
        bestCost = cost;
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
   * defaults true; scathe disables it (Blocks.java L5215 — homing missiles
   * must aim at the CURRENT position, not the predicted one).
   */
  protected targetPosition(): void {
    const pos = this.target;
    if (pos == null) return; // hasAmmo() is guaranteed by updateTile
    const bullet = this.peekAmmo();
    if (bullet == null) return;

    // Java: if(predictTarget && bullet.speed >= 0.01f) (Turret.java L464).
    if (st<TurretStats>(this.block).predictTarget !== false && bullet.speed >= 0.01) {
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
    // Java: Turret.java L665-667 — the turret freezes while charging unless
    // moveWhileCharging (default true; lancer sets it false, Blocks.java L3576).
    return (st<TurretStats>(this.block).moveWhileCharging ?? true) || !this.charging();
  }

  protected charging(): boolean {
    // Java: Turret.java L711-713 — charging while queued (delayed) bullets
    // exist AND the pattern has a first-shot delay.
    return this.queuedBullets > 0 && this.firstShotDelay > 0;
  }

  protected handleReload(): void {
    // Java: Turret.java L715-722 — the turret always reloads, but pauses while
    // charging unless reloadWhileCharging (default true — no vanilla turret
    // pauses reload during the charge).
    if (
      ((st<TurretStats>(this.block).reloadWhileCharging ?? true) || !this.charging()) &&
      this.reloadCounter < this.reload
    ) {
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
      // Java: ReloadTurret.java L33 — amount * edelta() * capacity *
      // coolantMultiplier * ammoReloadMultiplier() (edelta = efficiency * delta).
      this.reloadCounter +=
        used * liquid.heatCapacity * (stats.coolantMultiplier ?? 5) * this.ammoReloadMultiplier() * this.efficiency;
      this.liquids.remove(liquid, used);

      // Java: ReloadTurret.java L35-37 — Mathf.chance(0.06 * amount) is a
      // PER-FRAME probability over the unscaled coolant amount (NOT
      // delta-scaled — unlike LaserTurret.java L100, where `used` already
      // includes delta). coolEffect (BaseTurret.coolEffect = Fx.fuelburn,
      // BaseTurret.java L30) at ±Mathf.range(size·ts/2).
      if (Math.random() < 0.06 * coolant.amount) {
        runEffect(
          'fuelburn',
          this.x + rangeVal((this.block.size * tilesize) / 2),
          this.y + rangeVal((this.block.size * tilesize) / 2),
        );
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
    const stats = st<TurretStats>(this.block);

    // Java: Turret.java L745-752 — when the pattern has a first-shot delay,
    // play the charge sound + the bullet type's charge FX ONCE at the muzzle
    // (block-level shootX/shootY, NOT the per-pattern offsets).
    if (this.firstShotDelay > 0) {
      const shootY = stats.shootY != null && Number.isFinite(stats.shootY) ? stats.shootY : (this.block.size * tilesize) / 2;
      const bulletX = this.x + rotVecX(this.turRotation - 90, stats.shootX ?? 0, shootY);
      const bulletY = this.y + rotVecY(this.turRotation - 90, stats.shootX ?? 0, shootY);
      // Java L750: chargeSound.at(bulletX, bulletY, random(pitchMin, pitchMax))
      // — the 3-arg overload, default volume 1 (lancer: chargeLancer).
      playSound(
        stats.chargeSound ?? 'none', bulletX, bulletY, 1,
        Mathf.random(stats.soundPitchMin ?? 0.9, stats.soundPitchMax ?? 1.1),
      );
      // Java L751: type.chargeEffect.at(bulletX, bulletY, rotation) — lancer's
      // is a MultiEffect (lancerLaserCharge + lancerLaserChargeBegin,
      // Blocks.java L3587): all children fire at the same position/rotation.
      for (const fx of chargeEffectsOf(type)) runEffect(fx, bulletX, bulletY, this.turRotation);
    }

    // Java: Turret.shoot → shoot.shoot(barrelCounter, handler, incrementer)
    // (entities/pattern/*.java) — per-pattern bullet OFFSETS, the barrel
    // incrementer positions AND the per-bullet DELAYS (firstShotDelay +
    // shotDelay·i, scheduled via Time.run with the barrel-counter swap,
    // Turret.java L756-771) are 1:1.
    this.runShootPattern(
      stats.shootPattern ?? null,
      (x, y, rot, delay) => {
        this.queuedBullets++;
        if (delay > 0) {
          // Java Turret.java L760-767 — delayed bullet; the barrel-counter
          // swap makes it fire from the barrel index it was QUEUED with.
          const barrel = this.barrelCounter;
          Time.run(delay, () => {
            const prev = this.barrelCounter;
            this.barrelCounter = barrel;
            this.bullet(type, x, y, rot);
            this.barrelCounter = prev;
          });
        } else {
          this.bullet(type, x, y, rot);
        }
      },
      // Java: the pattern's barrelIncrementer — `() -> barrelCounter++`
      // (Turret.java L770-771); only ShootAlternate/ShootBarrel call it.
      () => {
        this.barrelCounter++;
      },
    );

    // Java Turret.shoot: with consumeAmmoOnce the whole volley costs one ammo
    if (this.consumeAmmoOnce) {
      this.useAmmo();
    }
  }

  /**
   * Java ShootPattern.shoot dispatch (entities/pattern/{ShootPattern,
   * ShootAlternate,ShootBarrel,ShootSpread,ShootHelix,ShootSummon,
   * ShootMulti}.java). `emit` = the BulletHandler (x, y, rot, delay — every
   * Java pattern passes delay = firstShotDelay + shotDelay·i; ShootMulti sums
   * source + dest delays), `increment` = the barrel incrementer (base
   * ShootPattern/ShootSpread/ShootHelix/ShootSummon never call it — verbatim
   * Java behavior).
   */
  private runShootPattern(
    pattern: TurretStats['shootPattern'],
    emit: (x: number, y: number, rot: number, delay: number) => void,
    increment: () => void,
  ): void {
    const shots = Math.max(1, pattern?.shots ?? 1);
    // Java: per-bullet delay = firstShotDelay + shotDelay * i (every pattern).
    const delayOf = (i: number): number => (pattern?.firstShotDelay ?? 0) + (pattern?.shotDelay ?? 0) * i;
    switch (pattern?.type) {
      case 'ShootAlternate': {
        // ShootAlternate.java L27-33 — barrels alternate along X (world units);
        // index = ((totalShots + i + barrelOffset) % barrels) - (barrels-1)/2
        // (barrelOffset 0, mirror false for every vanilla turret).
        const barrels = Math.max(1, pattern.barrels ?? 2);
        for (let i = 0; i < shots; i++) {
          const index = ((this.totalShots + i) % barrels) - (barrels - 1) / 2;
          emit(index * (pattern.spread ?? 5), 0, 0, delayOf(i));
          increment();
        }
        break;
      }
      case 'ShootBarrel': {
        // ShootBarrel.java L21-27 — cycles the barrel (x, y, rotation) list.
        const bx = pattern.barrelX ?? [0];
        const by = pattern.barrelY ?? [0];
        const br = pattern.barrelRot ?? [0];
        for (let i = 0; i < shots; i++) {
          const idx = (i + this.totalShots) % bx.length;
          emit(bx[idx] ?? 0, by[idx] ?? 0, br[idx] ?? 0, delayOf(i));
          increment();
        }
        break;
      }
      case 'ShootSpread': {
        // ShootSpread.java L24-27 — rotation spread in degrees; no incrementer.
        const spread = pattern.spread ?? 5;
        for (let i = 0; i < shots; i++) {
          emit(0, 0, i * spread - ((shots - 1) * spread) / 2, delayOf(i));
        }
        break;
      }
      case 'ShootHelix': {
        // ShootHelix.java L21-28 — shots × 2 (Mathf.signs); the moveRelative
        // weave MOVER is not ported (bullet system — documented deviation).
        for (let i = 0; i < shots; i++) {
          emit(0, 0, 0, delayOf(i));
          emit(0, 0, 0, delayOf(i));
        }
        break;
      }
      case 'ShootSummon': {
        // ShootSummon.java L20-24 — random point in a circle of `radius`, rot
        // ±spread; no incrementer.
        for (let i = 0; i < shots; i++) {
          const ang = Math.random() * 360;
          const rad = Math.random() * (pattern.radius ?? 0);
          emit(
            (pattern.xScl ?? 0) + trnsx(ang, rad),
            (pattern.yScl ?? 0) + trnsy(ang, rad),
            rangeVal(pattern.spread ?? 0),
            delayOf(i),
          );
        }
        break;
      }
      case 'ShootMulti': {
        // ShootMulti.java L37-45 — source shots get the incrementer, dest
        // patterns don't; emits source + dest offsets AND delays combined
        // (Java: handler.shoot(x + x2, y + y2, rotation + rot2, delay + delay2)).
        const children = pattern.children ?? [];
        const source = children.length > 0 ? children[0] : null;
        const dest = children.slice(1);
        this.runShootPattern(source, (x, y, rot, delay) => {
          for (const d of dest) {
            this.runShootPattern(d, (x2, y2, rot2, delay2) => emit(x + x2, y + y2, rot + rot2, delay + delay2), () => { /* no incrementer */ });
          }
        }, increment);
        break;
      }
      default: {
        // Java base ShootPattern (ShootPattern.java L20-28) — shots at (0,0,0)
        // with delay firstShotDelay + shotDelay·i; the compat overload never
        // calls the incrementer.
        for (let i = 0; i < shots; i++) {
          emit(0, 0, 0, delayOf(i));
        }
        break;
      }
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
    // Java: Turret.java L789 — scaleLifetimeOffset widens the loft, minRange
    // clamps the low end (ripple: 1/9 and 50 — Blocks.java L4073/4077).
    const lifeScl = type.scaleLife
      ? Mathf.clamp(
          (1 + (stats.scaleLifetimeOffset ?? 0)) * Mathf.dst(bulletX, bulletY, this.targetPosX, this.targetPosY) / typeRange,
          (stats.minRange ?? 0) / typeRange,
          this.range / typeRange)
      : 1;
    // Java: velocityScl = (1 - velocityRnd) + Mathf.random(velocityRnd)
    const velocityScl = 1 - velocityRnd + rangeVal(velocityRnd);
    const bullet = type.createFull(
      this as unknown as BulletOwner, this as unknown as BulletOwner, this.team,
      bulletX, bulletY, shootAngle, -1, velocityScl, lifeScl, null,
      this.targetPosX, this.targetPosY, null
    );
    this.handleBullet(bullet, xOffset, yOffset, shootAngle - this.turRotation);

    // Java: Turret.java L794-795 — muzzle FX; a block-level override
    // (shootEffect/smokeEffect, null by default) wins over the bullet type's
    // own effects. Rotation = barrel rotation + volley spread; color = type.hitColor.
    runEffect(stats.shootEffect ?? type.shootEffect, bulletX, bulletY, this.turRotation + angleOffset, type.hitColor.packRgba());
    runEffect(stats.smokeEffect ?? type.smokeEffect, bulletX, bulletY, this.turRotation + angleOffset, type.hitColor.packRgba());

    // Java: Turret.java L796 — the bullet TYPE's shootSound wins unless it is
    // Sounds.none (e.g. breach carbide shootBreachCarbide, Blocks.java L4411);
    // volume = shootSoundVolume (default 1; parallax 0.9 — Blocks.java L371).
    playSound(
      type.shootSound !== 'none' ? type.shootSound : (stats.shootSound ?? 'shootDuo'),
      bulletX, bulletY, stats.shootSoundVolume ?? 1, Mathf.random(stats.soundPitchMin ?? 0.9, stats.soundPitchMax ?? 1.1),
    );

    // Java: Turret.java L798-802 — ammo casing ejection behind the block
    // (Angles.trnsx/y(rotation, ammoEjectBack)); rotation flips with the barrel
    // side (Mathf.sign(xOffset): <0 → -1, else 1).
    const ejectBack = stats.ammoEjectBack ?? 1;
    runEffect(
      stats.ammoUseEffect,
      this.x - trnsx(this.turRotation, ejectBack),
      this.y - trnsy(this.turRotation, ejectBack),
      this.turRotation * (xOffset < 0 ? -1 : 1)
    );

    // Java: Turret.java L804-806 — per-shot screen shake (camera falloff inside Effect.shake).
    const shake = stats.shake ?? 0;
    if (shake > 0) Effect.shake(shake, shake, this.x, this.y);

    this.curRecoil = 1;
    // Java: Turret.java L801-804 — per-barrel recoil:
    // if(recoils > 0) curRecoils[barrelCounter % recoils] = 1f
    // (barrelCounter is incremented AFTER the bullet by the shoot pattern's
    // incrementer — see shoot()/runShootPattern).
    const recoilsCount = stats.recoils ?? -1;
    if (recoilsCount > 0) {
      if (this.curRecoils == null) this.curRecoils = new Array<number>(recoilsCount).fill(0);
      this.curRecoils[this.barrelCounter % recoilsCount] = 1;
    }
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
    // Java Turret.java L38 — logicControlCooldown = 60 * 2 (set at L384).
    this.logicControlTime = 60 * 2;
    this.logicShooting = shoot;
  }

  /** logic `control shootp` */
  controlShootTarget(pos: TargetPos | null, shoot: boolean): void {
    // Java Turret.java L395 — logicControlCooldown = 60 * 2.
    this.logicControlTime = 60 * 2;
    this.logicShooting = shoot;
    if (pos != null) {
      this.targetPosX = pos.x;
      this.targetPosY = pos.y;
    }
  }

  get logicControlled(): boolean {
    return this.logicControlTime > 0;
  }

  // ------------------------------------------------------------- logic sensing

  /**
   * Java: Turret.java L405-417 — TurretBuild.sense override. `sensor turret
   * @ammo` (the Onset tutorial's breachAmmo processor) and friends read these
   * live values instead of Building's defaults (which return NaN → 0 in logic).
   * `rotation` here is the FLOAT turret rotation (BaseTurretBuild.rotation,
   * shadowing Building's int 0-3 rotation — this port's `turRotation`), and
   * shootX/shootY are the target position in TILES (World.conv).
   */
  override sense(sensor: LAccessE): number {
    switch (sensor) {
      case LAccess.ammo: return this.totalAmmoCount();
      case LAccess.ammoCapacity: return this.maxAmmo;
      case LAccess.rotation: return this.turRotation;
      case LAccess.shootX: return this.targetPosX / tilesize;
      case LAccess.shootY: return this.targetPosY / tilesize;
      case LAccess.shooting: return this.isShooting ? 1 : 0;
      case LAccess.progress: return Mathf.clamp(this.reloadCounter / this.reload);
      default: return super.sense(sensor);
    }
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
    const stats = st<TurretStats>(this.block);

    // Java: DrawTurret.draw (DrawTurret.java L74-141). L78 — pedestal base:
    // L153 base = find(name + "-base"); L168-169 fallback find(basePrefix +
    // "block-" + size) (serpulo block-1..4 / erekir reinforced-block-2..5).
    const base =
      findRegion(`${this.block.name}-base`) ??
      findRegion(`${stats.basePrefix ?? ''}block-${this.block.size}`);
    if (base !== null) Draw.rect(base, this.x, this.y);
    Draw.color(); // Java L79

    // Java: Turret.java L532 recoilOffset.trns(rotation, -pow(curRecoil,
    // recoilPow) * recoil) — recoilPow default 1.8 (L146).
    const recoilOffset =
      Math.pow(this.curRecoil, stats.recoilPow ?? 1.8) * (stats.recoil ?? 1);
    const rx = this.x + trnsx(this.turRotation, -recoilOffset);
    const ry = this.y + trnsy(this.turRotation, -recoilOffset);
    const drawrot = this.turRotation - 90; // Java TurretBuild.drawrot (Turret.java L359-361)
    // Java: elevation < 0 resolves to size/2 (Turret.java L207).
    const elevation =
      stats.elevation == null || stats.elevation < 0 ? this.block.size / 2 : stats.elevation;
    const rig = turretDrawerRig(this.block.name);

    // Java L81-83 — shadow of the PREVIEW composite (load L148: preview =
    // find(name + "-preview", block.region)) at z = shadowLayer =
    // Layer.turret - 0.5. Queued: Java's z-sorted batch draws it above every
    // block but below the turret body (this port's batch is immediate-mode).
    const preview = findRegion(`${this.block.name}-preview`) ?? findRegion(this.block.name);
    if (preview !== null) {
      queueZDraw(Layer.turret - 0.5, () => {
        Drawf.shadow(preview, rx - elevation, ry - elevation, drawrot);
      });
    }

    // Java L85-119 — turret body (+ liquid/top regions + DrawParts) at
    // z = turretLayer = Layer.turret (above all blocks, under ground units).
    queueZDraw(Layer.turret, () => {
      Draw.z(Layer.turret);

      // Java's z-sorted batch renders the ~50 layer as: outline (turret−0.01,
      // L93) → under-parts (turret−0.0001, RegionPart.java L70-72) → body /
      // liquid / top (turret, drawTurret L123-134) → over-parts (turret +
      // layerOffset, in parts-then-ammoParts submission order). This port's
      // batch is immediate-mode, so the same order is produced by submitting
      // in that sequence.
      if (rig !== null) {
        // Java L91-96 — outline region under everything when parts exist.
        const outline = findRegion(`${this.block.name}-outline`);
        if (outline !== null) {
          Draw.z(Layer.turret - 0.01);
          Draw.rect(outline, rx, ry, drawrot);
          Draw.z(Layer.turret);
        }

        // Java L98-106 — params.set(warmup, 1-progress, 1-progress, heat,
        // curRecoil, charge, x + recoilOffset.x, y + recoilOffset.y, rotation);
        // per-part recoil from curRecoils[recoilIndex].
        const progress = this.progressValue();
        partParams.set(
          this.shootWarmup, 1 - progress, 1 - progress, this.heat,
          this.curRecoil, this.charge, rx, ry, this.turRotation,
        );

        // under-parts first (behind the body), Java z = turret − 0.0001.
        for (const part of rig.parts) {
          if (!part.under) continue;
          partParams.setRecoil(
            part.recoilIndex >= 0 && this.curRecoils != null
              ? this.curRecoils[part.recoilIndex] : this.curRecoil,
          );
          part.draw(partParams);
        }

        // Java L108-119 — ammo-specific parts (scathe missiles per item).
        const ammoContent = this.getAmmoContent();
        let ammoRigParts: DrawPart[] | null = null;
        if (rig.ammoParts != null && ammoContent != null) {
          ammoRigParts = rig.ammoParts.get(ammoContent.name) ?? null;
          if (ammoRigParts != null) {
            for (const part of ammoRigParts) {
              if (!part.under) continue;
              partParams.setRecoil(
                part.recoilIndex >= 0 && this.curRecoils != null
                  ? this.curRecoils[part.recoilIndex] : this.curRecoil,
              );
              part.draw(partParams);
            }
          }
        }
      }

      // Java drawTurret L123-125 — the body is block.region (find(name)),
      // NEVER the -preview composite (previews are icon art with a baked
      // #404049 outline rim — W13-R1 H1 pixel evidence; part turrets draw
      // their barrels/blades via DrawParts instead). salvo, disperse, lustre,
      // scathe, smite and malign have NO body region at all (atlas-verified)
      // → skipped, exactly like Java's region.found() gate.
      const turretRegion = findRegion(this.block.name);
      if (turretRegion !== null) Draw.rect(turretRegion, rx, ry, drawrot);

      // Java L127-131 — liquid fill (color forced a=1: .write(Tmp.c1).a(1f))
      // + top regions (wave/tsunami/sublimate), at the recoiled position.
      if (this.block.hasLiquids && this.liquids !== null) {
        const liquidRegion = findRegion(`${this.block.name}-liquid`);
        if (liquidRegion !== null) {
          const liquid = this.liquids.current();
          Drawf.liquid(
            liquidRegion, rx, ry,
            this.liquids.get(liquid) / this.block.liquidCapacity,
            tmpLiquidColor.setc(liquid.color).aof(1), drawrot,
          );
        }
      }
      const topRegion = findRegion(`${this.block.name}-top`);
      if (topRegion !== null) Draw.rect(topRegion, rx, ry, drawrot);

      if (rig !== null) {
        // over-parts last (in front of the body), Java z = turret + layerOffset.
        for (const part of rig.parts) {
          if (part.under) continue;
          partParams.setRecoil(
            part.recoilIndex >= 0 && this.curRecoils != null
              ? this.curRecoils[part.recoilIndex] : this.curRecoil,
          );
          part.draw(partParams);
        }
        const ammoContent = this.getAmmoContent();
        if (rig.ammoParts != null && ammoContent != null) {
          const ammoRigParts = rig.ammoParts.get(ammoContent.name);
          if (ammoRigParts != null) {
            for (const part of ammoRigParts) {
              if (part.under) continue;
              partParams.setRecoil(
                part.recoilIndex >= 0 && this.curRecoils != null
                  ? this.curRecoils[part.recoilIndex] : this.curRecoil,
              );
              part.draw(partParams);
            }
          }
        }
      }
    });

    // Java drawHeat L137-141 — additive glow, fading with heat, tracking
    // recoil, at heatLayer = Layer.turretHeat (50.1); heatColor default
    // Pal.turretHeat ab3400 (Turret.java L114), sublimate fa2859 (rig).
    if (this.heat > 0.00001) {
      const heatRegion = findRegion(`${this.block.name}-heat`);
      if (heatRegion !== null) {
        queueZDraw(Layer.turretHeat, () => {
          Drawf.additive(
            heatRegion,
            tmpHeatColor.setc(rig?.heatColor ?? stats.heatColor ?? turretHeatDefault).aof(this.heat),
            rx, ry, drawrot, Layer.turretHeat,
          );
        });
      }
    }
  }

  drawSelect(): void {
    if (!canDraw()) return;
    // Java: BaseTurret.java L134-136 — Drawf.dashCircle(x, y, range(), team.color).
    Drawf.dashCircle(this.x, this.y, this.range, this.team.color);
  }
}

/** Java Pal.turretHeat (Pal.java L52) — Turret.heatColor default. */
const turretHeatDefault = new Color().setHex('ab3400');
/** Scratch for the heat glow color (Java Tmp.c1). */
const tmpHeatColor = new Color();
/** Scratch for the liquid fill color (Java Tmp.c1 in DrawTurret.drawTurret). */
const tmpLiquidColor = new Color();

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

  /** Java ItemTurretBuild.senseObject (ItemTurret.java L115-119):
   * currentAmmoType → the peek (LAST) ammo entry's item, null when empty. */
  override senseObject(sensor: LAccessE): unknown {
    if (sensor === LAccess.currentAmmoType) {
      return this.ammo.length > 0 ? this.ammo[this.ammo.length - 1].item : null;
    }
    return super.senseObject(sensor);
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
    // Java: ItemTurret.java L158-164 — objective triggers fire BEFORE the ammo
    // is added: flameAmmo for pyratite, resupplyTurret when the turret was EMPTY.
    if (item === Items.pyratite) Events.fireTrigger(Trigger.flameAmmo);
    if (this.totalAmmo === 0) Events.fireTrigger(Trigger.resupplyTurret);
    const type = this.ammoTypeOf(item);
    if (type == null) return;
    const mult = this.ammoMultiplierOf(type);
    this.totalAmmo += mult;

    // find ammo entry by type
    for (let i = 0; i < this.ammo.length; i++) {
      const entry = this.ammo[i];
      if (entry.item === item) {
        entry.amount += mult;
        // Java ItemTurret.java L177 — ammo.swap(i, size-1): EXCHANGE the two
        // entries (splice+push would shift the intermediates).
        const top = this.ammo[this.ammo.length - 1];
        this.ammo[this.ammo.length - 1] = entry;
        this.ammo[i] = top;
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
          // Java Turret.java L699 — ammo.swap(size-1, i): EXCHANGE the two
          // entries (splice+push would shift the intermediates, changing
          // which ammo drains next once the promoted entry empties).
          const top = this.ammo[this.ammo.length - 1];
          this.ammo[this.ammo.length - 1] = this.ammo[i];
          this.ammo[i] = top;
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
    // Java ItemTurret.java L212/L214: `read.ub()` — unsigned amount + legacy
    // item ids (W26 b/ub split).
    const amount = read.ub();
    for (let i = 0; i < amount; i++) {
      const item = content.get<Item>(ContentType.item, revision < 2 ? read.ub() : read.s());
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

/** Adapter team for fire targets — Java Fire is NOT a Teamc, so
 * Units.invalidateTarget's team check is skipped for it (instanceof-gated);
 * id -1 never matches a real team, reproducing that. */
const fireTargetTeam = { id: -1 };

/** Java: a Fire entity as a TurretBuild target (LiquidTurret.java L111
 * `target = result` — Posc, not Sized → hitSize 0 in the range check,
 * Turret.java L581). */
function fireTarget(fire: Fire): TargetPos {
  return {
    x: fire.x,
    y: fire.y,
    hitSize: 0,
    team: fireTargetTeam,
    get dead(): boolean {
      return fire.dead || !fire.added;
    },
    isValid: (): boolean => fire.added && !fire.dead,
  };
}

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

  /** Java LiquidTurretBuild.findTarget (LiquidTurret.java L91-118) —
   *  extinguisher turrets (extinguish defaults TRUE, L20; wave/tsunami carry
   *  BlockFlag.extinguisher, Blocks.java L3558/L3912) target the NEAREST fire
   *  in range when the current liquid can extinguish (water: flammability
   *  < 0.1 && temperature <= 0.5, Liquid.java L115), instead of enemies. The
   *  water bullets themselves extinguish on hit (LiquidBulletType.update —
   *  bullets.ts), so this is what makes wave/tsunami actively fight fires. */
  protected override findTarget(): void {
    const stats = st<LiquidTurretStats>(this.block);
    if (
      stats.extinguish !== false && this.liquids !== null &&
      this.liquids.currentAmount() > 0 && this.liquids.current().canExtinguish()
    ) {
      // Java: World.toTile = round(coord / tilesize) (World.java L174).
      const tx = Math.round(this.x / tilesize);
      const ty = Math.round(this.y / tilesize);
      const tr = Math.trunc(this.range / tilesize);
      const range2 = this.range * this.range;
      let result: Fire | null = null;
      let mindst = 0;
      for (let x = -tr; x <= tr; x++) {
        for (let y = -tr; y <= tr; y++) {
          const other = world.tile(x + tx, y + ty);
          const fire = Fires.getAt(x + tx, y + ty);
          const dst = fire == null ? 0 : this.dst2(fire.x, fire.y);
          // Java L103: other != null && fire != null && other.build != this &&
          // Fires.has(...) && dst <= range² && closest-so-far &&
          // (no build or SAME team build — never extinguish enemy fires).
          if (
            other != null && fire != null && other.build !== this && Fires.has(other.x, other.y) &&
            dst <= range2 && (result == null || dst < mindst) &&
            (other.build == null || other.build.team === this.team)
          ) {
            result = fire;
            mindst = dst;
          }
        }
      }
      if (result != null) {
        this.target = fireTarget(result);
        return; // don't run standard targeting
      }
    }
    super.findTarget();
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

  /** Java LiquidTurretBuild.getAmmoContent (LiquidTurret.java L73-76). */
  getAmmoContent(): Liquid | null {
    return this.liquids !== null && this.liquids.currentAmount() > 0 ? this.liquids.current() : null;
  }

  /** Java LiquidTurretBuild.shouldActiveSound (LiquidTurret.java L71-73). */
  protected shouldActiveSound(): boolean {
    return this.wasShooting && this.enabled;
  }

  /** Java LiquidTurretBuild.senseObject (LiquidTurret.java L83-87):
   * currentAmmoType → the current liquid (unconditional — Java has no
   * amount guard here, unlike getAmmoContent). */
  override senseObject(sensor: LAccessE): unknown {
    if (sensor === LAccess.currentAmmoType) {
      return this.liquids !== null ? this.liquids.current() : null;
    }
    return super.senseObject(sensor);
  }

  acceptItem(_source: Building, _item: Item): boolean {
    return false;
  }

  acceptLiquid(_source: Building, liquid: Liquid): boolean {
    if (this.liquids === null) return false;
    const currentData = this.ammoTypeOf(this.liquids.current());
    const current = this.liquids.current();
    // Java LiquidTurret.java L144-148 — switch to the new liquid once the
    // current one is (nearly) drained: 1/ammoMultiplier + 0.001 slack.
    return (
      this.ammoTypeOf(liquid) != null &&
      (current === liquid ||
        (currentData == null ||
          this.liquids.get(current) <= 1 / (bulletFromAmmoData(currentData)?.ammoMultiplier ?? 1) + 0.001))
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

  /** Java PowerTurretBuild.sense (PowerTurret.java L34-40): ammo is the
   * power satisfaction and capacity is 1. (The `heat` case needs the turret
   * HeatConsumer port — Turret.java L295-296/L538-539 heatReq/sideHeat —
   * not yet in the port; afflict's heatRequirement is def-only today.) */
  override sense(sensor: LAccessE): number {
    switch (sensor) {
      case LAccess.ammo: return this.power === null ? 0 : this.power.status;
      case LAccess.ammoCapacity: return 1;
      default: return super.sense(sensor);
    }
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

        // Java: LaserTurret.java L100-102 — Mathf.chance(0.06 * used) where
        // `used` ALREADY includes delta (plain per-frame chance — NOT
        // delta-scaled again); coolEffect (Fx.fuelburn) at ±range(size·ts/2).
        if (Math.random() < 0.06 * used) {
          runEffect(
            'fuelburn',
            this.x + rangeVal((this.block.size * tilesize) / 2),
            this.y + rangeVal((this.block.size * tilesize) / 2),
          );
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

  /** Java LaserTurretBuild.updateCooling (LaserTurret.java L47-50) — no-op:
   *  cooling is handled in updateTile (the counter counts DOWN; the generic
   *  TurretBuild.updateCooling would re-add reloadCounter every frame while
   *  reloadCounter < reload — i.e. throughout the whole cooldown — and cancel
   *  the decrement exactly, freezing the turret and draining coolant 2×). */
  protected override updateCooling(): void { /* no-op */ }

  updateShooting(): void {
    if (this.bullets.length > 0) return;

    // Java LaserTurret.java L125 — !charging() gate (inert for vanilla
    // meltdown, no firstShotDelay; parity).
    if (this.reloadCounter <= 0 && this.efficiency > 0 && !this.charging() && this.shootWarmup >= (st<TurretStats>(this.block).minWarmup ?? 0)) {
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

  /** Java LaserTurretBuild.activeSoundVolume (LaserTurret.java L145-148). */
  protected activeSoundVolume(): number {
    return 1;
  }

  /** Java LaserTurretBuild.shouldActiveSound (LaserTurret.java L150-153). */
  protected shouldActiveSound(): boolean {
    return this.bullets.length > 0;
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

  /** Java ContinuousTurretBuild.activeSoundVolume/shouldActiveSound
   *  (ContinuousTurret.java L166-172 — bullets.any(), volume 1). The port's
   *  continuous turrets do not keep Java's bullet bookkeeping (documented
   *  deviation, file header) — wasShooting is the firing-active proxy. */
  protected activeSoundVolume(): number {
    return 1;
  }

  protected shouldActiveSound(): boolean {
    return this.wasShooting;
  }
}

/**
 * sublimate — ContinuousLiquidTurret (liquid spray).
 * Java ContinuousLiquidTurretBuild extends ContinuousTurretBuild and adds no
 * further persistence (inherits version 3 + f(lastLength) after the base).
 */
export class ContinuousLiquidTurretBuild extends ContinuousTurretBuild {
  /** Java ContinuousLiquidTurretBuild.activated (ContinuousLiquidTurret.java
   *  L65) — ramps up only when the liquid can sustain firing. */
  private activated = false;

  ammoTypes(): [Liquid, AmmoDataRef][] {
    return normalizeLiquidAmmoTypes(st<LiquidTurretStats>(this.block).ammoTypes);
  }

  ammoTypeOf(liquid: Liquid): AmmoDataRef | null {
    for (const [l, data] of this.ammoTypes()) {
      if (l === liquid) return data;
    }
    return null;
  }

  /** Java ContinuousLiquidTurretBuild.updateTile (L83-92) — only allow the
   *  turret to begin firing when the liquid can sustain 4 continuous updates. */
  override updateTile(): void {
    super.updateTile();
    const consumed = st<{ liquidConsumed?: number }>(this.block).liquidConsumed ?? 1 / 60;
    if (this.liquids !== null) {
      const amt = this.liquids.currentAmount();
      if (amt >= consumed * 4) this.activated = true;
      else if (amt < consumed) this.activated = false;
    }
  }

  /** Java L103-105. */
  override canConsume(): boolean {
    return this.hasCorrectAmmo() && super.canConsume();
  }

  /** Java L108-110. */
  override shouldConsume(): boolean {
    return super.shouldConsume() && this.activated;
  }

  /** Java L113-116 — does not consume ammo upon firing. */
  override useAmmo(): BulletType | null {
    return this.peekAmmo();
  }

  /** Java L119-121 — ammo is the CURRENT liquid's bullet type. */
  override peekAmmo(): BulletType | null {
    if (this.liquids === null) return null;
    const data = this.ammoTypeOf(this.liquids.current());
    return data != null ? bulletFromAmmoData(data) : null;
  }

  /** Java L124-126. */
  override hasAmmo(): boolean {
    if (this.liquids === null) return false;
    return (
      this.hasCorrectAmmo() &&
      this.ammoTypeOf(this.liquids.current()) != null &&
      this.liquids.currentAmount() > 0 &&
      this.activated
    );
  }

  /** Java L128-130 — !bullets.any() || bullets.first().bullet.type ==
   *  peekAmmo(). The port has no continuous-bullet bookkeeping (documented
   *  deviation, file header), so a mid-beam ammo switch cannot occur. */
  hasCorrectAmmo(): boolean {
    return true;
  }

  /** Java L68-70. */
  protected override shouldActiveSound(): boolean {
    return this.wasShooting && this.enabled;
  }

  /** Java L73-75. */
  override getAmmoContent(): Liquid | null {
    return this.liquids !== null && this.liquids.currentAmount() > 0 ? this.liquids.current() : null;
  }

  /** Java L78-80. */
  override getAmmoFraction(): number {
    return this.liquids === null ? 0 : this.liquids.currentAmount() / this.block.liquidCapacity;
  }

  /** Java L96-102 — currentAmmoType → liquids.current() (unconditional). */
  override senseObject(sensor: LAccessE): unknown {
    if (sensor === LAccess.currentAmmoType) {
      return this.liquids !== null ? this.liquids.current() : null;
    }
    return super.senseObject(sensor);
  }

  /** Java L137-139. */
  override acceptItem(_source: Building, _item: Item): boolean {
    return false;
  }

  /** Java L141-148 — same switch-liquid rule as LiquidTurretBuild
   * (ContinuousLiquidTurret.java): only ammo liquids, and a new liquid is
   * accepted only once the current one is (nearly) drained. */
  override acceptLiquid(_source: Building, liquid: Liquid): boolean {
    if (this.liquids === null) return false;
    const currentData = this.ammoTypeOf(this.liquids.current());
    const current = this.liquids.current();
    return (
      this.ammoTypeOf(liquid) != null &&
      (current === liquid ||
        (currentData == null ||
          this.liquids.get(current) <= 1 / (bulletFromAmmoData(currentData)?.ammoMultiplier ?? 1) + 0.001))
    );
  }
}

/** parallax — TractorBeamTurret: pulls and damages air targets. */
export class TractorBeamTurretBuild extends TurretBuild {
  private targetUnit: UnitRef | null = null;
  /** Java TractorBeamBuild.lastX/lastY — beam end point (last locked target pos). */
  private lastX = 0;
  private lastY = 0;
  /** Java TractorBeamBuild.strength — beam width ramp (0..1, lerp 0.1). */
  private strength = 0;

  status(): BlockStatus {
    // Java: TractorBeamTurret extends BaseTurret — NOT Turret
    // (TractorBeamTurret.java L19) — so its status is BaseTurretBuild.status
    // only (BaseTurret.java L143-144): `(activationTimer <= 0) ?
    // super.status() : BlockStatus.inactive`; the Turret hasAmmo branch
    // (Turret.java L369-371) does NOT apply. The port's TurretBuild folds
    // both branches, so Building.status (BuildingComp.java L638-652) is
    // reached directly (TS has no super.super).
    return this.activationTimer <= 0 ? Building.prototype.status.call(this) : BlockStatus.inactive;
  }

  /** Java TractorBeamBuild.write — super (f reload, f rotation) + f(rotation). */
  write(write: Writes): void {
    super.write(write);
    write.f(this.turRotation);
  }

  read(read: Reads, revision: number): void {
    super.read(read, revision);
    this.turRotation = read.f();
  }

  /** Stop the shared beam loop voice — this port's per-frame tick is driven
   *  by updateTile, so a removed turret would never fade it out (Java fades
   *  via SoundControl.updateLoops). Hard stop (documented deviation: no
   *  ~15-tick fade; other beaming parallaxes re-request + restart it next
   *  frame). */
  onRemoved(): void {
    super.onRemoved();
    stopTractorBeamLoops();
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

  protected targetPosition(): void {
    // Java TractorBeamTurret extends BaseTurret (NOT Turret) — its updateTile
    // aims straight at the target: `float dest = angleTo(target)`
    // (TractorBeamTurret.java L116), NO Predict.intercept lead (beam weapon,
    // no bullet speed). peekAmmo() is always null here, so the generic lead
    // path (Turret.java L453-473) would early-return and leave a STALE
    // targetPos (initially 0,0 — the turret aimed at the world origin, and
    // the generic cone gate then passed on convergence, pulling/damaging
    // targets from ANY direction while the sprite faced a fixed angle).
    const pos = this.target;
    if (pos == null) return;
    this.targetPosX = pos.x;
    this.targetPosY = pos.y;
  }

  turnToTarget(targetRot: number): number {
    // Java TractorBeamTurret.java L117: moveToward(rotation, dest,
    // rotateSpeed * edelta) — edelta = efficiency * delta
    // (BuildingComp.java L1933-1934), NOT the generic potentialEfficiency
    // factor (Turret.java L662): a power-starved parallax turns at its
    // ACTUAL efficiency (W13-R1 L3).
    this.turRotation = moveTowardAngle(this.turRotation, targetRot, this.rotateSpeed * this.edelta());
    return this.turRotation;
  }

  updateShooting(): void {
    // Java: TractorBeamTurret.java L123-133 — the CONE-GATED half of the
    // look-at block: impulse + continuous damage only. The beam-end tracking
    // + strength ramp (L118-120) run in updateTile BEFORE the shootCone
    // check, so they are NOT repeated here.
    const u = this.targetUnit;
    if (u == null || u.dead || !u.isValid()) return;

    // Java TractorBeamTurret.java L132-133: impulseNet(Tmp.v1.set(this).sub(target)
    // .limit((force + (1-dst/range)*scaledForce) * edelta)) — a PULL toward
    // the turret, distance-scaled (W12-F6b finding: the old code pushed
    // away along turRotation with force only). arc Vec2.limit CAPS the
    // vector, so the magnitude is min(distance, limit) — NOT limit (W13-R1
    // L1: the pull softens over the last ~limit world units).
    {
      const stats = st<{ force: number; scaledForce: number; range: number }>(this.block);
      const dx = this.x - u.x, dy = this.y - u.y;
      const dist = Math.hypot(dx, dy);
      const len = Math.max(dist, 0.001);
      // Java BuildingComp.edelta() = efficiency * delta (BuildingComp.java L1210)
      const limit = (this.force + (1 - dist / (stats.range ?? 1)) * (stats.scaledForce ?? 1)) * this.efficiency * this.delta();
      const mag = Math.min(dist, limit);
      u.impulse?.call(u, (dx / len) * mag, (dy / len) * mag);
    }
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

  updateTile(): void {
    super.updateTile();
    // Java SoundControl.updateLoops (L407-433) runs every frame AFTER all
    // loop() requests; the stamp-guarded tick here processes the previous
    // frame's accumulated requests at the same effective point in the frame.
    tickTractorBeamLoops();
    // Java: TractorBeamTurret.java L110-137 — the beam-end tracking + strength
    // ramp live in the LOOK-AT block, gated on target valid + enemy team +
    // checkTarget(targetAir,targetGround) (UnitComp.java L74-76) + within
    // range+hitSize/2 + efficiency > 0.02 — all BEFORE the shootCone check:
    // while the turret rotates onto a target the width is already ramping
    // (the beam appears near full width at lock) and lastX/lastY stay glued
    // to the target. Cone-gated effects (impulse/damage) stay in
    // updateShooting; `any` (the draw gate) stays cone-gated via wasShooting.
    const u = this.targetUnit;
    const locked =
      u != null && !u.dead && u.isValid() &&
      u.team.id !== this.team.id &&
      ((u.isGrounded() && this.shootsGround) || (u.isFlying() && this.shootsAir)) &&
      this.within2(u.x, u.y, this.range + u.hitSize / 2) &&
      this.efficiency > 0.02;
    if (locked) {
      // Java L118-120 — track the beam end + strength ramp.
      this.lastX = u.x;
      this.lastY = u.y;
      this.strength = lerpD(this.strength, 1, 0.1);
      // Java L112-114 — control.sound.loop(shootSound, this, shootSoundVolume)
      // inside the look-at gate (NOT cone-gated): the beam hum starts while
      // the turret is still rotating onto the target. Data: the
      // TractorBeamTurretBlock class defaults shootSound 'beamParallax' /
      // shootSoundVolume 0.9 (blocks-def.ts L2430-2431 = TractorBeamTurret.java
      // L34-35 field defaults).
      const snd = st<TurretStats>(this.block).shootSound;
      if (snd != null && snd !== 'none') {
        tractorBeamLoop(snd).request(this.x, this.y, st<TurretStats>(this.block).shootSoundVolume ?? 1);
      }
    } else {
      // Java L136 (else branch) — strength decays when the lock is lost.
      this.strength = lerpD(this.strength, 0, 0.1);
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
    // Java: TractorBeamTurret.java L151-153 — baseRegion (@-base fallback
    // block-@size), shadow at −size/2, region at rotation−90 (no -preview).
    const base = findRegion(`${this.block.name}-base`) ?? findRegion(`block-${this.block.size}`);
    if (base !== null) Draw.rect(base, this.x, this.y);

    const region = findRegion(this.block.name);
    if (region !== null) {
      Drawf.shadow(region, this.x - this.block.size / 2, this.y - this.block.size / 2, this.turRotation - 90);
      Draw.rect(region, this.x, this.y, this.turRotation - 90);
    }

    // Java L156-169 — textured tractor beam at Layer.bullet, white pulse mixcol,
    // width scaled by strength * efficiency * laserWidth. Java's sorted batch
    // submits it at Layer.bullet (100 — above ALL blocks/turrets/ground
    // units); this port's Draw.z is a tracked no-op, so the beam is QUEUED at
    // Layer.bullet and the renderer flushes it right before the bullets pass
    // (renderer.ts report patch: flushStaticZ(Layer.bullet + 0.01) before
    // units.drawBullets — blockrenderer.ts flushStaticZ is z<upTo, strict).
    if (this.targetUnit != null && this.wasShooting && !this.isPayload()) {
      const s = st<TractorBeamTurretStats>(this.block);
      const ang = angleTo(this.x, this.y, this.lastX, this.lastY);
      const shootLen = s.shootLength ?? 5;
      queueZDraw(Layer.bullet, () => {
        Draw.z(Layer.bullet);
        Draw.mixcol(Color.white, Mathf.absin(4, 0.6));
        const laser = findRegion(`${this.block.name}-laser`);
        const laserEnd = findRegion(`${this.block.name}-laser-end`);
        if (laser !== null && laserEnd !== null) {
          // Java: laserStart = @-laser-start fallback @-laser-end (parallax has none).
          const laserStart = findRegion(`${this.block.name}-laser-start`) ?? laserEnd;
          Drawf.laser(
            laser, laserStart, laserEnd,
            this.x + trnsx(ang, shootLen), this.y + trnsy(ang, shootLen),
            this.lastX, this.lastY,
            this.strength * this.efficiency * (s.laserWidth ?? 0.6),
          );
        }
        Draw.mixcol(null);
        Draw.z(Layer.block);
      });
    }
  }
}

// ---------------------------------------------------------------------------
// M3 — global-voice loop for tractor beams (Java control.sound.loop)
// ---------------------------------------------------------------------------

/**
 * Java TractorBeamTurret.java L112-114 (inside the look-at gate):
 * `control.sound.loop(shootSound, this, shootSoundVolume)`. SoundControl keeps
 * ONE voice per sound (SoundControl.java L363-384 — per-frame accumulation of
 * falloff-scaled volume, clamped to 1, + volume-weighted position;
 * updateLoops L407-433 fades the voice toward the request at lerpDelta 0.11,
 * starts it above 0.01, stops it at <= 0.001, folds the `ambientvol` setting,
 * and skips entirely while paused). Port: one singleton per sound name
 * (beamParallax is the only turret user), ticked from every
 * TractorBeamTurretBuild.updateTile (Time.timeRaw stamp = once per frame;
 * processes the previous frame's requests, like Java's frame-end run).
 * Same re-anchor deviation as TurretSoundLoop (no live Core.audio.set).
 */
class GlobalVoiceLoop {
  private volume = 0;
  private curVolume = 0;
  private sumX = 0;
  private sumY = 0;
  private total = 0;
  private voiceId = 0;
  private voiceVol = -1;
  private stamp = NaN;

  constructor(private readonly sound: Sound) {}

  /** Java SoundControl.loop → loop(SoundData, ...) (L368-384) — one caller. */
  request(x: number, y: number, volume: number): void {
    if (volume <= 0.00001) return; // Java L368 guard
    const cam = renderer.camera;
    // Java L374-375: baseVol = sound.calcFalloff(x, y); vol = baseVol * volume;
    // the summed volume is clamped to 1 (Java L379).
    const base = calcFalloff(x, y, cam.position.x, cam.position.y);
    this.volume = Mathf.clamp(this.volume + base * volume, 0, 1);
    this.sumX += x * base;
    this.sumY += y * base;
    this.total += base;
  }

  /** Java SoundControl.updateLoops (L407-460) — once per frame (stamp-guarded). */
  tick(): void {
    const frame = Time.timeRaw;
    if (frame === this.stamp) return;
    this.stamp = frame;

    if (!state.isGame) {
      this.stop();
      return;
    }
    if (state.isPaused) return; // Java L416: pause keeps the voice untouched

    // Java L419: curVolume = lerpDelta(curVolume, volume * ambientvol, 0.11).
    const avol = (Core.settings?.getInt('ambientvol', 100) ?? 100) / 100;
    this.curVolume = lerpD(this.curVolume, this.volume * avol, 0.11);
    // Java L421: pan from the volume-weighted caller position.
    const pan = this.total > 0.0001
      ? calcPan(this.sumX / this.total, renderer.camera.position.x, renderer.camera.width)
      : 0;

    if (this.voiceId <= 0) {
      if (this.curVolume > 0.01) {
        this.voiceId = this.sound.loop(this.curVolume, pan, 1, false);
        this.voiceVol = this.curVolume;
      }
    } else if (this.curVolume <= 0.001) {
      this.stop();
    } else if (this.voiceVol >= 0 && Math.abs(this.curVolume - this.voiceVol) >= 0.1) {
      // DEViation (TurretSoundLoop class doc): re-anchor instead of audio.set.
      this.sound.stopVoice(this.voiceId);
      this.voiceId = this.sound.loop(this.curVolume, pan, 1, false);
      this.voiceVol = this.curVolume;
    }

    // Java L455-460: per-frame accumulators reset after the voice update.
    this.volume = 0;
    this.total = 0;
    this.sumX = 0;
    this.sumY = 0;
  }

  /** Hard-stop the voice (menu return / world unload / building removed). */
  stop(): void {
    if (this.voiceId > 0) this.sound.stopVoice(this.voiceId);
    this.voiceId = 0;
    this.voiceVol = -1;
    this.curVolume = 0;
  }
}

/** One loop voice per sound name (Java SoundControl.sounds map). */
const tractorBeamLoops = new Map<string, GlobalVoiceLoop>();

function tractorBeamLoop(name: string): GlobalVoiceLoop {
  let loop = tractorBeamLoops.get(name);
  if (loop === undefined) {
    loop = new GlobalVoiceLoop(getSound(name));
    tractorBeamLoops.set(name, loop);
  }
  return loop;
}

/** Once-per-frame voice management for all tractor-beam loops. */
function tickTractorBeamLoops(): void {
  for (const loop of tractorBeamLoops.values()) loop.tick();
}

/** Stop + forget every tractor-beam loop voice (world unload / menu return —
 *  the weather.ts updateSoundLoops cleanup pattern). */
function stopTractorBeamLoops(): void {
  for (const loop of tractorBeamLoops.values()) loop.stop();
  tractorBeamLoops.clear();
}

Events.on(ResetEvent, stopTractorBeamLoops);
Events.on(WorldLoadEvent, stopTractorBeamLoops);

// ===========================================================================
// T12 — DrawParts rigs (DrawTurret.parts, DrawTurret.java L22/L90-119)
//
// Java defines the per-turret part rigs inline in content/Blocks.java
// (`drawer = new DrawTurret(...)` double-brace inits, cited per case below).
// They are static data, so this port keeps them HERE (turrets.ts) instead of
// the content files: the content wave's blocks.ts carries no drawer concept.
// Dispatch lives in TurretBuild.draw (DrawTurret.draw L90-119).
//
// Every vanilla turret with a `-preview` composite has a rig here (13/13,
// verified against sprites.aatls): duo, scatter, salvo, cyclone, diffuse,
// sublimate, titan, disperse, afflict, lustre, scathe (+ammoParts), smite,
// malign. The Part engine itself is graphics/drawparts.ts (W11).
// ===========================================================================

/**
 * Port of mindustry/entities/part/HaloPart.java (smite + malign rigs; not
 * part of graphics/drawparts.ts). Verbatim draw math.
 */
class HaloPart extends DrawPart {
  hollow = false;
  tri = false;
  shapes = 3;
  sides = 3;
  radius = 3;
  radiusTo = -1;
  stroke = 1;
  strokeTo = -1;
  triLength = 1;
  triLengthTo = -1;
  haloRadius = 10;
  haloRadiusTo = -1;
  x = 0;
  y = 0;
  shapeRotation = 0;
  moveX = 0;
  moveY = 0;
  shapeMoveRot = 0;
  haloRotateSpeed = 0;
  haloRotation = 0;
  rotateSpeed = 0;
  color: Color = Color.white.cpy();
  colorTo: Color | null = null;
  mirror = false;
  clampProgress = true;
  progress: PartProgress = PartProgress.warmup;
  layer = -1;
  layerOffset = 0;

  override draw(params: PartParams): void {
    // Java: HaloPart.java L48-99
    const z = Draw.z();
    if (this.layer > 0) Draw.z(this.layer);
    if (this.under && this.turretShading) Draw.z(z - 0.0001);

    Draw.z(Draw.z() + this.layerOffset);

    const prog = this.clampProgress ? Mathf.clamp(this.progress(params), 0, 1) : this.progress(params);
    const baseRot = Time.time * this.rotateSpeed;
    const rad = this.radiusTo < 0 ? this.radius : Mathf.lerp(this.radius, this.radiusTo, prog);
    const triLen = this.triLengthTo < 0 ? this.triLength : Mathf.lerp(this.triLength, this.triLengthTo, prog);
    const str = this.strokeTo < 0 ? this.stroke : Mathf.lerp(this.stroke, this.strokeTo, prog);
    const haloRad = this.haloRadiusTo < 0 ? this.haloRadius : Mathf.lerp(this.haloRadius, this.haloRadiusTo, prog);

    const len = this.mirror && params.sideOverride === -1 ? 2 : 1;

    for (let s = 0; s < len; s++) {
      const i = params.sideOverride === -1 ? s : params.sideOverride;
      const sign = (i === 0 ? 1 : -1) * params.sideMultiplier;
      // Java: Tmp.v1.set((x + moveX*prog)*sign, y + moveY*prog).rotate(rotation - 90)
      const rad0 = (params.rotation - 90) * Mathf.radiansDeg;
      const cos = Math.cos(rad0), sin = Math.sin(rad0);
      const vx = (this.x + this.moveX * prog) * sign, vy = this.y + this.moveY * prog;
      const rx = params.x + (vx * cos - vy * sin);
      const ry = params.y + (vx * sin + vy * cos);

      if (this.colorTo != null) {
        // Java: Draw.color(color, colorTo, prog) — the lerp overload.
        Draw.colorLerp(this.color, this.colorTo, prog);
      } else {
        Draw.color(this.color);
      }

      const haloRot = (this.haloRotation + this.haloRotateSpeed * Time.time) * sign;

      for (let v = 0; v < this.shapes; v++) {
        const rot = haloRot + (v * 360) / this.shapes + params.rotation;
        const shapeX = trnsx(rot, haloRad) + rx;
        const shapeY = trnsy(rot, haloRad) + ry;
        const pointRot = rot + this.shapeMoveRot * prog * sign + this.shapeRotation * sign + baseRot * sign;

        if (this.tri) {
          if (rad > 0.001 && triLen > 0.001) {
            DrawfFx.tri(shapeX, shapeY, rad, triLen, pointRot);
          }
        } else if (!this.hollow) {
          if (rad > 0.001) {
            Fill.poly(shapeX, shapeY, this.sides, rad, pointRot);
          }
        } else if (str > 0.001) {
          Lines.stroke(str);
          Lines.poly(shapeX, shapeY, this.sides, rad, pointRot);
          Lines.stroke(1);
        }
      }

      Draw.color();
    }

    Draw.z(z);
  }
}

/** A turret's DrawTurret drawer data (DrawTurret.java L22-29). */
export interface TurretDrawerRig {
  parts: DrawPart[];
  /** DrawTurret.ammoParts — keyed by UnlockableContent NAME (scathe items). */
  ammoParts?: Map<string, DrawPart[]>;
  /** Block-level heatColor written by Java's drawer init (sublimate fa2859,
   *  Blocks.java L4559-4560 — the port's content files have no drawer home). */
  heatColor?: Color;
}

const turretRigs = new Map<string, TurretDrawerRig | null>();

/**
 * DrawTurret.parts for a block name; null = no parts (the plain-region path).
 * Lazily built once per name (Java builds at load: DrawTurret.load L155-165).
 */
export function turretDrawerRig(name: string): TurretDrawerRig | null {
  const cached = turretRigs.get(name);
  if (cached !== undefined) return cached;
  const rig = buildTurretDrawerRig(name);
  turretRigs.set(name, rig);
  return rig;
}

function buildTurretDrawerRig(name: string): TurretDrawerRig | null {
  let parts: DrawPart[] | null = null;
  let ammoParts: Map<string, DrawPart[]> | undefined;
  let heatColor: Color | undefined;

  switch (name) {
    case 'duo': {
      // Java: Blocks.java L3303-3310 — for(i<2) RegionPart("-barrel-" + (i==0?"l":"r"))
      // { progress = recoil, recoilIndex = i, under = true, moveY = -1.5f }.
      parts = [];
      for (let i = 0; i < 2; i++) {
        const p = new RegionPart(`-barrel-${i === 0 ? 'l' : 'r'}`);
        p.progress = PartProgress.recoil;
        p.recoilIndex = i;
        p.under = true;
        p.moveY = -1.5;
        parts.push(p);
      }
      break;
    }

    case 'scatter': {
      // Java: Blocks.java L3389-3396 — RegionPart("-mid") { progress = recoil,
      // under = false, moveY = -1.25f }.
      const mid = new RegionPart('-mid');
      mid.progress = PartProgress.recoil;
      mid.under = false;
      mid.moveY = -1.25;
      parts = [mid];
      break;
    }

    case 'salvo': {
      // Java: Blocks.java L3803-3815 — -side (warmup, mirror, moves) + -barrel.
      const side = new RegionPart('-side');
      side.progress = PartProgress.warmup;
      side.moveX = 0.6;
      side.moveRot = -15;
      side.mirror = true;
      side.layerOffset = 0.001;
      side.moves.push(new PartMove(PartProgress.recoil, 0.5, -0.5, 0, 0, -8));
      const barrel = new RegionPart('-barrel');
      barrel.progress = PartProgress.recoil;
      barrel.moveY = -2.5;
      parts = [side, barrel];
      break;
    }

    case 'cyclone': {
      // Java: Blocks.java L4175-4184 — for(i = 3; i > 0; i--) RegionPart("-barrel-" + i)
      // { progress = recoil, recoilIndex = i-1, under = true, moveY = -2f }.
      parts = [];
      for (let i = 3; i > 0; i--) {
        const p = new RegionPart(`-barrel-${i}`);
        p.progress = PartProgress.recoil;
        p.recoilIndex = i - 1;
        p.under = true;
        p.moveY = -2;
        parts.push(p);
      }
      break;
    }

    case 'diffuse': {
      // Java: Blocks.java L4529-4538 — RegionPart("-front") { progress = warmup,
      // moveRot = -10, mirror, moves += PartMove(recoil, 0, -3, -5), heatColor = red }.
      const front = new RegionPart('-front');
      front.progress = PartProgress.warmup;
      front.moveRot = -10;
      front.mirror = true;
      front.moves.push(new PartMove(PartProgress.recoil, 0, -3, 0, 0, -5));
      front.heatColor = Color.red.cpy();
      parts = [front];
      break;
    }

    case 'sublimate': {
      // Java: Blocks.java L4556-4590 — Color heatc = fa2859; heatColor = heatc
      // (the BLOCK heatColor — DrawTurret.drawHeat reads it); -back/-front/-nozzle.
      heatColor = new Color().setHex('fa2859');
      const back = new RegionPart('-back');
      back.progress = PartProgress.warmup;
      back.mirror = true;
      back.moveRot = 40;
      back.x = 22 / 4;
      back.y = -1 / 4;
      back.moveY = 6 / 4;
      back.under = true;
      back.heatColor = heatColor.cpy();
      const front = new RegionPart('-front');
      front.progress = PartProgress.warmup;
      front.mirror = true;
      front.moveRot = 40;
      front.x = 20 / 4;
      front.y = 17 / 4;
      front.moveX = 1;
      front.moveY = 1;
      front.under = true;
      front.heatColor = heatColor.cpy();
      const nozzle = new RegionPart('-nozzle');
      nozzle.progress = PartProgress.warmup;
      nozzle.mirror = true;
      nozzle.moveX = 8 / 4;
      nozzle.heatColor = new Color().setHex('f03b0e');
      parts = [back, front, nozzle];
      break;
    }

    case 'titan': {
      // Java: Blocks.java L4809-4828 — -barrel (recoil.curve(pow2In)) + -side.
      const barrel = new RegionPart('-barrel');
      barrel.progress = pp(PartProgress.recoil).curveInterp(Interp.pow2In).out;
      barrel.moveY = (-5 * 4) / 3;
      barrel.heatColor = new Color().setHex('f03b0e');
      barrel.mirror = false;
      const side = new RegionPart('-side');
      side.heatProgress = PartProgress.warmup;
      side.progress = PartProgress.warmup;
      side.mirror = true;
      side.moveX = (2 * 4) / 3;
      side.moveY = -0.5;
      side.moveRot = -40;
      side.under = true;
      side.heatColor = Color.red.cpy();
      parts = [barrel, side];
      break;
    }

    case 'disperse': {
      // Java: Blocks.java L4976-5001 — -side/-mid/-blade (sky a(0.9) heats).
      const sky = new Color().setHex('87ceeb').aof(0.9); // Color.sky.cpy().a(0.9f)
      const side = new RegionPart('-side');
      side.mirror = true;
      side.under = true;
      side.moveX = 1.75;
      side.moveY = -0.5;
      const mid = new RegionPart('-mid');
      mid.under = true;
      mid.moveY = -1.5;
      mid.progress = PartProgress.recoil;
      mid.heatProgress = pp(PartProgress.recoil).add(0.25).min(PartProgress.warmup).out;
      mid.heatColor = sky.cpy();
      const blade = new RegionPart('-blade');
      blade.heatProgress = PartProgress.warmup;
      blade.heatColor = sky.cpy();
      blade.mirror = true;
      blade.under = true;
      blade.moveY = 1;
      blade.moveX = 1.5;
      blade.moveRot = 8;
      parts = [side, mid, blade];
      break;
    }

    case 'afflict': {
      // Java: Blocks.java L5099-5117 — -blade + -blade-glow (drawRegion=false).
      const blade = new RegionPart('-blade');
      blade.progress = PartProgress.recoil;
      blade.heatColor = new Color().setHex('ff6214');
      blade.mirror = true;
      blade.under = true;
      blade.moveX = 2;
      blade.moveY = -1;
      blade.moveRot = -7;
      const glow = new RegionPart('-blade-glow');
      glow.progress = PartProgress.recoil;
      glow.heatProgress = PartProgress.warmup;
      glow.heatColor = new Color().setHex('ff6214');
      glow.drawRegion = false;
      glow.mirror = true;
      glow.under = true;
      glow.moveX = 2;
      glow.moveY = -1;
      glow.moveRot = -7;
      parts = [blade, glow];
      break;
    }

    case 'lustre': {
      // Java: Blocks.java L5156-5187 — heatp = warmup.blend(p -> absin(2,1)*p.warmup, 0.2).
      const heatp = pp(PartProgress.warmup).blend((p) => arcAbsin(Time.time, 2, 1) * p.warmup, 0.2).out;
      const blade = new RegionPart('-blade');
      blade.progress = PartProgress.warmup;
      blade.heatProgress = PartProgress.warmup;
      blade.heatColor = new Color().setHex('ff6214');
      blade.mirror = true;
      blade.under = true;
      blade.moveX = 2;
      blade.moveRot = -7;
      blade.moves.push(new PartMove(PartProgress.warmup, 0, -2, 0, 0, 3));
      const inner = new RegionPart('-inner');
      inner.heatProgress = heatp;
      inner.progress = PartProgress.warmup;
      inner.heatColor = new Color().setHex('ff6214');
      inner.mirror = true;
      inner.under = false;
      inner.moveX = 2;
      inner.moveY = -8;
      const mid = new RegionPart('-mid');
      mid.heatProgress = heatp;
      mid.progress = PartProgress.warmup;
      mid.heatColor = new Color().setHex('ff6214');
      mid.moveY = -8;
      mid.mirror = false;
      mid.under = true;
      parts = [blade, inner, mid];
      break;
    }

    case 'scathe': {
      // Java: Blocks.java L5542-5610 — -blade (children -side), -mid, -missile
      // + setAmmoParts(carbide/phaseFabric/surgeAlloy missile variants).
      const blade = new RegionPart('-blade');
      blade.progress = PartProgress.warmup;
      blade.heatProgress = PartProgress.warmup;
      blade.heatColor = Color.red.cpy();
      blade.moveRot = -22;
      blade.moveX = 0;
      blade.moveY = -5;
      blade.mirror = true;
      const side = new RegionPart('-side');
      side.progress = pp(PartProgress.warmup).delay(0.6).out;
      side.heatProgress = PartProgress.recoil;
      side.heatColor = Color.red.cpy();
      side.mirror = true;
      side.under = false;
      side.moveY = -4;
      side.moveX = 1;
      side.moves.push(new PartMove(PartProgress.recoil, 1, 6, 0, 0, -40));
      blade.children.push(side);
      const mid = new RegionPart('-mid');
      mid.progress = PartProgress.recoil;
      // Java: warmup.add(-0.2f).add(p -> Mathf.sin(9f, 0.2f) * p.warmup)
      // (arc Mathf.sin(scl, mag) = sin(Time.time/scl)*mag).
      mid.heatProgress =
        pp(PartProgress.warmup).add(-0.2).add((p) => Math.sin(Time.time / 9) * 0.2 * p.warmup).out;
      mid.mirror = false;
      mid.under = true;
      mid.moveY = -5;
      const missile = (suffix: string): RegionPart => {
        // Java: RegionPart(suffix) { progress = reload.curve(pow2In),
        // colorTo = (1,1,1,0), color = white, mixColorTo = Pal.accent,
        // mixColor = (1,1,1,0), outline = false, under = true,
        // layerOffset = -0.01, moves += PartMove(warmup.inv(), 0, -4, 0) }.
        const p = new RegionPart(suffix);
        p.progress = pp(PartProgress.reload).curveInterp(Interp.pow2In).out;
        p.colorTo = new Color(1, 1, 1, 0);
        p.color = Color.white.cpy();
        p.mixColorTo = Pal.accent;
        p.mixColor = new Color(1, 1, 1, 0);
        p.outline = false;
        p.under = true;
        p.layerOffset = -0.01;
        p.moves.push(new PartMove(pp(PartProgress.warmup).inv().out, 0, -4, 0, 0, 0));
        return p;
      };
      parts = [blade, mid, missile('-missile')];
      ammoParts = new Map<string, DrawPart[]>([
        ['carbide', [missile('-missile')]],
        ['phase-fabric', [missile('-missile-phase')]],
        ['surge-alloy', [missile('-missile-surge')]],
      ]);
      break;
    }

    case 'smite': {
      // Java: Blocks.java L5738-5893 — haloProgress = warmup.delay(0.5),
      // haloY = -15, haloRotSpeed = 1; RegionParts + 2 ShapeParts + 5 HaloParts
      // + -blade-bar ×3 + -spine ×4 loops.
      const haloProgress = pp(PartProgress.warmup).delay(0.5).out;
      const haloY = -15;
      const haloRotSpeed = 1;
      const mid = new RegionPart('-mid');
      mid.heatProgress = pp(PartProgress.heat).blend(PartProgress.warmup, 0.5).out;
      mid.mirror = false;
      const blade = new RegionPart('-blade');
      blade.progress = PartProgress.warmup;
      blade.heatProgress = PartProgress.warmup;
      blade.mirror = true;
      blade.moveX = 5.5;
      blade.moves.push(new PartMove(PartProgress.recoil, 0, -3, 0, 0, 0));
      const front = new RegionPart('-front');
      front.progress = PartProgress.warmup;
      front.heatProgress = PartProgress.recoil;
      front.mirror = true;
      front.under = true;
      front.moveY = 4;
      front.moveX = 6.5;
      front.moves.push(new PartMove(PartProgress.recoil, 0, -5.5, 0, 0, 0));
      const back = new RegionPart('-back');
      back.progress = PartProgress.warmup;
      back.heatProgress = PartProgress.warmup;
      back.mirror = true;
      back.under = true;
      back.moveX = 5.5;
      parts = [mid, blade, front, back];
      // Java L5768-5786 — 2 pulsing halo circles.
      for (const [radius, strokeTo] of [[10, 2], [4, 1.6]] as const) {
        const halo = new ShapePart();
        halo.progress = pp(PartProgress.warmup).delay(0.2).out;
        halo.color = Pal.accent;
        halo.circle = true;
        halo.hollow = true;
        halo.stroke = 0;
        halo.strokeTo = strokeTo;
        halo.radius = radius;
        halo.layer = Layer.effect;
        halo.y = haloY;
        halo.rotateSpeed = haloRotSpeed;
        parts.push(halo);
      }
      // Java L5787-5862 — 5 HaloParts.
      const halo = (o: Partial<HaloPart>): HaloPart => {
        const h = new HaloPart();
        h.progress = haloProgress;
        h.color = Pal.accent;
        h.layer = Layer.effect;
        h.y = haloY;
        Object.assign(h, o);
        return h;
      };
      parts.push(
        halo({ haloRotation: 90, shapes: 2, triLength: 0, triLengthTo: 20, haloRadius: 16, tri: true, radius: 4 }),
        halo({ haloRotation: 90, shapes: 2, triLength: 0, triLengthTo: 5, haloRadius: 16, tri: true, radius: 4, shapeRotation: 180 }),
        halo({ haloRotateSpeed: -haloRotSpeed, shapes: 4, triLength: 0, triLengthTo: 5, haloRotation: 45, haloRadius: 16, tri: true, radius: 8 }),
        halo({ haloRotateSpeed: -haloRotSpeed, shapes: 4, shapeRotation: 180, triLength: 0, triLengthTo: 2, haloRotation: 45, haloRadius: 16, tri: true, radius: 8 }),
        halo({ haloRotateSpeed: haloRotSpeed, shapes: 4, triLength: 0, triLengthTo: 3, haloRotation: 45, haloRadius: 10, tri: true, radius: 6 }),
      );
      // Java L5869-5880 — for(i<3) -blade-bar.
      for (let i = 0; i < 3; i++) {
        const p = new RegionPart('-blade-bar');
        p.progress = PartProgress.warmup;
        p.heatProgress = PartProgress.warmup;
        p.mirror = true;
        p.under = true;
        p.outline = false;
        p.layerOffset = -0.3;
        p.turretHeatLayer = Layer.turret - 0.2;
        p.y = 44 / 4 - (i * 38) / 4;
        p.moveX = 2;
        p.color = Pal.accent;
        parts.push(p);
      }
      // Java L5882-5893 — for(i<4) -spine.
      for (let i = 0; i < 4; i++) {
        const p = new RegionPart('-spine');
        p.progress = pp(PartProgress.warmup).delay(i / 5).out;
        p.heatProgress = PartProgress.warmup;
        p.mirror = true;
        p.under = true;
        p.layerOffset = -0.3;
        p.turretHeatLayer = Layer.turret - 0.2;
        p.moveY = -22 / 4 - i * 3;
        p.moveX = 52 / 4 - i + 2;
        p.moveRot = -i * 30;
        p.color = Pal.accent;
        p.moves.push(new PartMove(pp(PartProgress.recoil).delay(i / 5).out, 0, 0, 0, 0, 35));
        parts.push(p);
      }
      break;
    }

    case 'malign': {
      // Java: Blocks.java L5926-6238 — haloColor d370d3, heatCol = Color.purple
      // (arc a020f0 — NOT the port's 800080 purple), haloY -15, haloRotSpeed
      // 1.5, circleProgress = warmup.delay(0.9), circleY 25, circleRad 11,
      // circleRotSpeed 3.5, circleStroke 1.6; ShapePart summoning circle +
      // RegionParts + halo ShapeParts/HaloParts + -spine ×3 loop.
      const haloColor = new Color().setHex('d370d3');
      const heatCol = new Color().setHex('a020f0');
      const haloY = -15;
      const haloRotSpeed = 1.5;
      const circleProgress = pp(PartProgress.warmup).delay(0.9).out;
      const circleY = 25;
      const circleRad = 11;
      const circleRotSpeed = 3.5;
      const circleStroke = 1.6;
      parts = [];
      // Java L6011-6043 — the summoning circle (outer squares block duplicated
      // verbatim in the Java source).
      parts.push(
        (() => {
          const p = new ShapePart();
          p.progress = circleProgress;
          p.color = haloColor;
          p.circle = true;
          p.hollow = true;
          p.stroke = 0;
          p.strokeTo = circleStroke;
          p.radius = circleRad;
          p.layer = Layer.effect;
          p.y = circleY;
          return p;
        })(),
        (() => {
          const p = new ShapePart();
          p.progress = circleProgress;
          p.rotateSpeed = -circleRotSpeed;
          p.color = haloColor;
          p.sides = 4;
          p.hollow = true;
          p.stroke = 0;
          p.strokeTo = circleStroke;
          p.radius = circleRad - 1;
          p.layer = Layer.effect;
          p.y = circleY;
          return p;
        })(),
        (() => {
          const p = new ShapePart();
          p.progress = circleProgress;
          p.rotateSpeed = -circleRotSpeed;
          p.color = haloColor;
          p.sides = 4;
          p.hollow = true;
          p.stroke = 0;
          p.strokeTo = circleStroke;
          p.radius = circleRad - 1;
          p.layer = Layer.effect;
          p.y = circleY;
          return p;
        })(),
        (() => {
          const p = new ShapePart();
          p.progress = circleProgress;
          p.rotateSpeed = -circleRotSpeed / 2;
          p.color = haloColor;
          p.sides = 4;
          p.hollow = true;
          p.stroke = 0;
          p.strokeTo = 2;
          p.radius = 3;
          p.layer = Layer.effect;
          p.y = circleY;
          return p;
        })(),
      );
      // Java L6045-6057 — spikes on circle.
      {
        const p = new HaloPart();
        p.progress = circleProgress;
        p.color = haloColor;
        p.tri = true;
        p.shapes = 3;
        p.triLength = 0;
        p.triLengthTo = 5;
        p.radius = 6;
        p.haloRadius = circleRad;
        p.haloRotateSpeed = haloRotSpeed / 2;
        p.shapeRotation = 180;
        p.haloRotation = 180;
        p.layer = Layer.effect;
        p.y = circleY;
        parts.push(p);
      }
      // Java L6079-6117 — the actual turret: -mouth/-end/-front/-back/-mid.
      const mouth = new RegionPart('-mouth');
      mouth.heatColor = heatCol.cpy();
      mouth.heatProgress = PartProgress.warmup;
      mouth.moveY = -8;
      const end = new RegionPart('-end');
      end.moveY = 0;
      const front = new RegionPart('-front');
      front.heatColor = heatCol.cpy();
      front.heatProgress = PartProgress.warmup;
      front.mirror = true;
      front.moveRot = 33;
      front.moveY = -4;
      front.moveX = 10;
      const back = new RegionPart('-back');
      back.heatColor = heatCol.cpy();
      back.heatProgress = PartProgress.warmup;
      back.mirror = true;
      back.moveRot = 10;
      back.moveX = 2;
      back.moveY = 5;
      const mid = new RegionPart('-mid');
      mid.heatColor = heatCol.cpy();
      mid.heatProgress = PartProgress.recoil;
      mid.moveY = -9.5;
      parts.push(mouth, end, front, back, mid);
      // Java L6096-6112 — 2 halo circles.
      parts.push(
        (() => {
          const p = new ShapePart();
          p.progress = PartProgress.warmup;
          p.color = haloColor;
          p.circle = true;
          p.hollow = true;
          p.stroke = 0;
          p.strokeTo = 2;
          p.radius = 10;
          p.layer = Layer.effect;
          p.y = haloY;
          return p;
        })(),
        (() => {
          const p = new ShapePart();
          p.progress = PartProgress.warmup;
          p.color = haloColor;
          p.sides = 3;
          p.rotation = 90;
          p.hollow = true;
          p.stroke = 0;
          p.strokeTo = 2;
          p.radius = 4;
          p.layer = Layer.effect;
          p.y = haloY;
          return p;
        })(),
      );
      // Java L6113-6236 — 5 HaloParts.
      const halo = (o: Partial<HaloPart>): HaloPart => {
        const h = new HaloPart();
        h.progress = PartProgress.warmup;
        h.color = haloColor;
        h.layer = Layer.effect;
        h.y = haloY;
        Object.assign(h, o);
        return h;
      };
      parts.push(
        halo({ sides: 3, shapes: 3, hollow: true, stroke: 0, strokeTo: 2, radius: 3, haloRadius: 10 + 3 / 2, haloRotateSpeed: haloRotSpeed }),
        halo({ tri: true, shapes: 3, triLength: 0, triLengthTo: 10, radius: 6, haloRadius: 16, haloRotation: 180 }),
        halo({ tri: true, shapes: 3, triLength: 0, triLengthTo: 3, radius: 6, haloRadius: 16, shapeRotation: 180, haloRotation: 180 }),
        halo({ sides: 3, tri: true, shapes: 3, triLength: 0, triLengthTo: 10, shapeRotation: 180, radius: 6, haloRadius: 16, haloRotateSpeed: -haloRotSpeed, haloRotation: 180 / 3 }),
        halo({ sides: 3, tri: true, shapes: 3, triLength: 0, triLengthTo: 4, radius: 6, haloRadius: 16, haloRotateSpeed: -haloRotSpeed, haloRotation: 180 / 3 }),
      );
      // Java L6224-6238 — for(i = 1; i < 4; i++) -spine (heatCol2 = heatCol
      // .cpy().add(0.1, 0.1, 0.1).mul(1.2), color bb68c3).
      const heatCol2 = new Color(
        (heatCol.r + 0.1) * 1.2, (heatCol.g + 0.1) * 1.2, (heatCol.b + 0.1) * 1.2, heatCol.a * 1.2,
      );
      for (let i = 1; i < 4; i++) {
        const p = new RegionPart('-spine');
        p.outline = false;
        p.progress = pp(PartProgress.warmup).delay(i / 5).out;
        p.heatProgress =
          pp(PartProgress.warmup).add((prm) => (arcAbsin(Time.time, 3, 0.2) - 0.2) * prm.warmup).out;
        p.mirror = true;
        p.under = true;
        p.layerOffset = -0.3;
        p.turretHeatLayer = Layer.turret - 0.2;
        p.moveY = 9;
        p.moveX = 1 + i * 4;
        p.moveRot = i * 60 - 130;
        p.color = new Color().setHex('bb68c3');
        p.heatColor = heatCol2.cpy();
        p.moves.push(new PartMove(pp(PartProgress.recoil).delay(i / 5).out, 1, 0, 0, 0, 3));
        parts.push(p);
      }
      break;
    }

    default:
      return null;
  }

  // Java: DrawTurret.load L155-165 — turretShading = true + part.load(name)
  // for parts and ammoParts alike.
  for (const part of parts!) {
    part.turretShading = true;
    part.loadOnce(name);
  }
  if (ammoParts != null) {
    for (const list of ammoParts.values()) {
      for (const part of list) {
        part.turretShading = true;
        part.loadOnce(name);
      }
    }
  }
  return { parts, ammoParts, heatColor };
}
