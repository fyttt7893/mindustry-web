/**
 * Bullets — port of mindustry.entities.bullet.* (BulletType class family),
 * the runtime Bullet entity (mindustry/entities/comp/BulletComp.java + generated
 * Timedc/Timer semantics), the Damage helper subset (mindustry/entities/Damage.java)
 * and the Bullets content registry (mindustry/content/Bullets.java, v159.7).
 *
 * SOURCES: entities/bullet/{BulletType,BasicBulletType,ArtilleryBulletType,
 * FlakBulletType,LaserBulletType,ContinuousBulletType,ContinuousLaserBulletType,
 * MissileBulletType,LaserBoltBulletType,BombBulletType,LiquidBulletType,
 * SapBulletType,ShrapnelBulletType,RailBulletType,LightningBulletType,
 * EmpBulletType,ExplosionBulletType,FireBulletType,SpaceLiquidBulletType}.java,
 * entities/comp/BulletComp.java, entities/Damage.java, content/Bullets.java.
 *
 * CONTENT REGISTRATION: in Java every `new BulletType()` registers itself into
 * the content map (Content's constructor calls Vars.content.handleContent), so
 * the anonymous inline bullets of UnitTypes.java/Blocks.java become bullet
 * content in construction order. This port reproduces that exactly: the
 * BulletType constructor calls `content.handle(this)`. Bullets are NOT
 * MappableContent, so their ids never appear in save content headers
 * (SaveVersion.writeContentHeader only writes MappableContent lists) — order is
 * still reproduced 1:1 for content-log parity.
 *
 * Effects and sounds are stored as NAME STRINGS (Fx.* / Sounds.* registry keys);
 * the effects wave resolves them (see onBulletEffect), the renderer wave
 * implements Bullet drawing (drawBullet hooks are no-ops here).
 *
 * DEVIATIONS (documented):
 * - Java BulletType has both `init()` (content init) and `init(Bullet)` (per
 *   bullet); TS cannot have two same-named methods — per-bullet versions are
 *   `initBullet(b)` / `updateBullet(b)` / `hitBullet(b,...)` / `despawnedBullet(b)`
 *   / `removedBullet(b)` / `drawBullet(b)` / `drawBulletLight(b)`.
 * - Java `Bullet.rotation()`/`rotation(float)` → `rotationValue()` /
 *   `setRotation(angle)`; the plain `rotation` FIELD is the cached rotation.
 * - Bullet-vs-unit collision is checked inside Bullet.update() (Java performs it
 *   in the async physics pass after updates). Same hitbox math, same outcome.
 * - `aimTile` (Java BulletComp transient field) tracks the tile the bullet was
 *   aimed at: checkUnderBuild lets bullets pass over `underBullets` blocks
 *   (conveyors, conduits...) unless directly aimed at them, and homing
 *   missiles prefer the aimed building. Java's ally-homing branch of
 *   updateHoming (heals()) is not ported (no ally query).
 * - Building bullet damage lives here as `Damage.buildCollision()` (Java
 *   BuildingComp.collision) because world/building.ts's collide() is a no-op
 *   stub owned by another wave.
 * - Fires (incend), puddles and fire runtime are FULLY WIRED (W10-C2): the
 *   entities live in entities/fires.ts + entities/puddles.ts and are invoked
 *   below — see createIncend/createPuddles/makeFire and the
 *   LiquidBulletType/FireBulletType overrides; the fire/puddle ENTITIES draw
 *   themselves via renderer.drawOverlays, registered in those modules at
 *   ClientLoadEvent. Bullet-SHAPE drawing for LiquidBulletType/FireBulletType
 *   orbs is dispatched in graphics/unitrenderer.ts (unowned) — see the
 *   W10-C2-R2 report. Lightning DAMAGE is likewise real (createLightningBolt
 *   spawns per-step damageLightning bullets exactly like Java
 *   Lightning.createLightningInternal); only its along-the-beam VISUAL
 *   effect remains a no-op (see RailBulletType.drawBullet).
 * - `Pal` subset exported from this file (full Pal is the graphics wave's).
 */
import { Color } from '../../arc/graphics/color';
import { Vec2 } from '../../arc/util/math';
import { Time } from '../../arc/util/time';
import { Reads, Writes } from '../../arc/util/io';
import { Interval, Building } from '../world/building';
import { World, world } from '../world/world';
import { Point2 } from '../world/tile';
import type { Tile } from '../world/tile';
import { Content, ContentType, content } from '../core/content';
import { Events, UnitDamageEvent, UnitBulletDestroyEvent, BuildingBulletDestroyEvent, ClientLoadEvent } from '../core/events';
import { randomSeedMax } from '../graphics/layer';
import { state } from '../core/state';
import { Team } from '../core/teams';
import { Vars } from '../core/vars';
import type { Liquid, StatusEffect } from '../type/types';
import { StatusEffects } from '../content/statuses';
import { Liquids } from '../content/liquids';
import { Groups, Angles2 } from './groups';
import { Fx } from './effects';
import { writeObject, readObject } from '../io/typeio';
import type { Unit } from './unit';
// W10-C2: fire/puddle runtimes (side-effect imports — both register their
// frame-loop hooks at module eval; neither dereferences this module then).
import { Fires } from './fires';
import { Puddles } from './puddles';
// W10-C2: weather runtime bootstrap — type/weather.ts registers its update/
// render/sound hooks at module eval (no runtime imports back into bullets).
import '../type/weather';
// W10-C2: Erekir 0.75× bullet rebalance (Java ErekirTechTree.rebalance, L17-48).
// W10-C2-R2: content/units and world/blocks/turrets read THIS module's classes
// at their top level (units.ts: `new BasicBulletType(...)` ×74 + Bullets.placeholder
// field default; turrets.ts: `class PlainBulletType extends BulletType {}`), and
// the launcher imports bullets.ts before both — a static import here evaluates
// them mid-bullets → TDZ ReferenceError. Type-only + lazy import() at
// ClientLoadEvent (below) keeps the graph acyclic at evaluation time.
import type { ErekirUnitType } from '../content/units';
import type { bulletFromAmmoData } from '../world/blocks/turrets';
import { Items } from '../content/items';
import { ItemTurretBlock, ContinuousTurretBlock, ContinuousLiquidTurretBlock } from '../content/blocks-def';

// ---------------------------------------------------------------------------
// Pal subset (mindustry.graphics.Pal — values from Pal.java v159.7)
// ---------------------------------------------------------------------------

function hexc(h: string): Color { return new Color().setHex(h); }

export const Pal = {
  darkMetal: hexc('6e7080'),
  darkerMetal: hexc('565666'),
  darkOutline: hexc('2d2f39'),
  bulletYellow: hexc('fff8e8'),
  bulletYellowBack: hexc('f9c27a'),
  missileYellow: hexc('ffd2ae'),
  missileYellowBack: hexc('e58956'),
  lightFlame: hexc('ffdd55'),
  darkFlame: hexc('db401c'),
  turretHeat: hexc('ab3400'),
  lancerLaser: hexc('a9d8ff'),
  yellowBoltFront: hexc('ffd27e'),
  heal: hexc('98ffa9'),
  accent: hexc('ffd37f'),
  powerLight: hexc('fbd367'),
  unitFront: hexc('ffa665'),
  unitBack: hexc('d06b53'),
  surge: hexc('f3e979'),
  sap: hexc('665c9f'),
  sapBullet: hexc('bf92f9'),
  sapBulletBack: hexc('6d56bf'),
  suppress: hexc('665c9f').mulFloat(1.6),
  techBlue: hexc('8ca9e8'),
  neoplasmOutline: hexc('2e191d'),
};

// ---------------------------------------------------------------------------
// Vec2 helpers our arc Vec2 lacks (trns / setAngle / limit) — Java semantics
// ---------------------------------------------------------------------------

function vecSetAngle(v: Vec2, angle: number): Vec2 {
  const l = v.len();
  return v.set(Math.cos(angle * Math.PI / 180) * l, Math.sin(angle * Math.PI / 180) * l);
}

function vecTrns(v: Vec2, angle: number, length: number): Vec2 {
  return v.set(Angles2.trnsx(angle, length), Angles2.trnsy(angle, length));
}

function vecLimit(v: Vec2, limit: number): Vec2 {
  const l = v.len();
  if (l > limit && l > 0) v.scl(limit / l);
  return v;
}

/** arc math.geom.Geometry.d4 (unit-square offsets). */
const D4 = [
  { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 },
];

// ---------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------

/** Effect/sound references are name strings until the effects/audio registries land. */
export type EffectName = string;
export type SoundName = string;

/** Anything that can own a bullet (Unit / Building subset). */
export interface BulletOwner {
  x: number;
  y: number;
  team: Team;
  vel?: Vec2;
}

// random helpers with Java Mathf semantics
function Mathfzero(v: number): boolean { return Math.abs(v) <= 0.00001; }
function Mathfrandom(minOrMax: number, max?: number): number {
  if (max === undefined) return Math.random() * minOrMax;
  return minOrMax + Math.random() * (max - minOrMax);
}
function seedSign(id: number): boolean { return (Math.imul(id ^ (id >>> 15), 0x9e3779b9) & 1) === 1; }

// effect fire hooks (no-op until the effects wave registers listeners)
type EffectListener = (name: EffectName, x: number, y: number, rotation: number, color: Color | null, data?: number) => void;
const effectListeners: EffectListener[] = [];
export function onBulletEffect(cons: EffectListener): void {
  effectListeners.push(cons);
}
function fireEffect(name: EffectName, x: number, y: number, rotation: number, color: Color | null, data?: number): void {
  if (name === 'none') return;
  for (const l of effectListeners) l(name, x, y, rotation, color, data);
}
function fireEffectShake(_shake: number, _x: number, _y: number): void {
  // Effect.shake — camera shake: renderer wave
}

// owner duck-typing helpers
function isUnit(e: unknown): e is Unit {
  return e != null && (e as Unit).mounts !== undefined;
}
function isBuilding(e: unknown): e is Building {
  return e instanceof Building;
}
function isKillable(o: BulletOwner): boolean {
  return typeof (o as unknown as { kill?: () => void }).kill === 'function';
}
function isDead(o: BulletOwner): boolean {
  return (o as unknown as { dead?: boolean }).dead === true;
}
function killOwner(o: BulletOwner): void {
  (o as unknown as { kill: () => void }).kill();
}

// ---------------------------------------------------------------------------
// Lightning (mindustry.entities.Lightning — bullet-carrying port)
// ---------------------------------------------------------------------------

/** Structural lightning hitter (Java Lightning.create(Bullet, ...) form). */
export interface LightningHitter {
  team: Team;
  damageMultiplier(): number;
  type: { collidesAir: boolean; collidesGround: boolean; pierceCap?: number };
  /** Bullet.owner — passed to the per-step lightning bullets in v160.8. */
  owner?: BulletOwner | null;
}

/** Java Lightning.hitRange / maxChain. */
const LightningHitRange = 30;
const LightningMaxChain = 8;

/** arc Mathf.range(v) — random in [-v, v] (unseeded; see file header). */
function lightningRange(amount: number): number {
  return Math.random() * amount * 2 - amount;
}

/**
 * Java Lightning.createLightningInternal — spawns one `hitCreate` bullet per
 * bolt step (the damage carrier; Java passes the hitter as its data), chains
 * to the furthest enemy unit in a Lightning.hitRange-square, snaps at
 * insulated enemy buildings and ends with the Fx.lightning visual.
 *
 * DEVIATION: Java seeds a Rand per bolt (lastSeed++); this port uses
 * Math.random — the seeded values only shape the visual bolt path (and thus
 * the exact per-step positions), never the damage math.
 */
export function createLightningBolt(
  hitter: LightningHitter | null,
  hitCreate: BulletType | null,
  team: Team,
  color: Color,
  damage: number,
  x: number,
  y: number,
  rotation: number,
  length: number,
): void {
  const hit = new Set<number>();
  const lines: Vec2[] = [];
  const mult = hitter != null ? hitter.damageMultiplier() : 1;
  let bx = x;
  let by = y;
  let rot = rotation;

  for (let i = 0; i < length / 2; i++) {
    // Java v160.8 Lightning.java L50-51: the per-step damage bullet now carries
    // the HITTER'S OWNER (kill/stat credit follows the original shooter) and
    // data=null (v159.7 passed owner=null, data=hitter).
    if (hitCreate != null) {
      const lightningOwner = hitter != null ? (hitter.owner ?? null) : null;
      hitCreate.createFull(lightningOwner, lightningOwner, team, bx, by, rot, damage * mult, 1, 1, null, -1, -1, null);
    }
    lines.push(new Vec2(bx + lightningRange(3), by + lightningRange(3)));

    if (lines.length > 1) {
      // snap to insulated enemy buildings
      const from = lines[lines.length - 2];
      const to = lines[lines.length - 1];
      let snapped = false;
      World.raycastEach(
        World.toTile(from.x), World.toTile(from.y), World.toTile(to.x), World.toTile(to.y),
        (wx, wy) => {
          const tile = world.tile(wx, wy);
          if (tile != null && tile.build !== null && tile.build.isInsulated() && tile.team() !== team) {
            lines[lines.length - 1].set(wx * Vars.tilesize, wy * Vars.tilesize);
            snapped = true;
            return true;
          }
          return false;
        },
      );
      if (snapped) break;
    }

    // Java v160.8 Lightning.java L83-85: a piercing source bullet's pierceCap
    // also caps the lightning chain (arc/lightning weapons with pierceCap).
    if (hitter != null && (hitter.type.pierceCap ?? -1) > 0 && hit.size >= (hitter.type.pierceCap ?? -1)) {
      break;
    }

    // chain to the furthest enemy in a hitRange-square (Geometry.findFurthest)
    let furthest: Unit | null = null;
    let furthestDst = -1;
    if (hit.size < LightningMaxChain) {
      const half = LightningHitRange / 2;
      for (const u of Groups.unit.all) {
        if (u.team === team || hit.has(u.id)) continue;
        if (hitter != null && !u.checkTarget(hitter.type.collidesAir, hitter.type.collidesGround)) continue;
        const dx = u.x - bx, dy = u.y - by;
        if (Math.abs(dx) > half || Math.abs(dy) > half) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 > furthestDst) {
          furthestDst = d2;
          furthest = u;
        }
      }
    }

    // Java v160.8 Lightning.java L89: the furthest unit must also be within
    // hitRange*2 of the bolt head — large units whose hitbox merely overlaps
    // the search square no longer get chained to from far away.
    if (furthest !== null && furthest.within(bx, by, LightningHitRange * 2)) {
      hit.add(furthest.id);
      bx = furthest.x;
      by = furthest.y;
    } else {
      rot += lightningRange(20);
      bx += Angles2.trnsx(rot, LightningHitRange / 2);
      by += Angles2.trnsy(rot, LightningHitRange / 2);
    }
  }

  Fx.lightning.at(bx, by, rot, color, lines);
}

// ---------------------------------------------------------------------------
// BulletType
// ---------------------------------------------------------------------------

/** Base class for all bullet types (mindustry.entities.bullet.BulletType). */
export abstract class BulletType extends Content {
  // lifetime/speed/damage
  /** Lifetime in ticks. */
  lifetime = 40;
  /** Min/max multipliers for lifetime applied to this bullet when spawned. */
  lifeScaleRandMin = 1; lifeScaleRandMax = 1;
  /** Speed in units/tick. */
  speed = 1;
  /** Min/max multipliers for velocity applied to this bullet when spawned. */
  velocityScaleRandMin = 1; velocityScaleRandMax = 1;
  /** Direct damage dealt on hit. */
  damage = 1;
  /** Hitbox size. */
  hitSize = 4;
  /** Clipping hitbox. */
  drawSize = 40;
  /** Angle offset applied to bullet when spawned each time. */
  angleOffset = 0; randomAngleOffset = 0;
  /** Drag as fraction of velocity. */
  drag = 0;
  /** Acceleration per frame. */
  accel = 0;

  // piercing
  /** Whether to pierce units. */
  pierce = false;
  /** Whether to pierce buildings. */
  pierceBuilding = false;
  /** Maximum # of pierced objects. */
  pierceCap = -1;
  /** Multiplier of damage decreased per health pierced. */
  pierceDamageFactor = 0;
  /** If positive, limits non-splash damage dealt to a fraction of the target's maximum health. */
  maxDamageFraction = -1;
  /** If false, this bullet isn't removed after pierceCap is exceeded. */
  removeAfterPierce = true;
  /** For piercing lasers, setting this to true makes it get absorbed by plastanium walls. */
  laserAbsorb = true;
  /** Whether this bullet is considered a laser bullet and thus absorbed by
   *  plastanium walls (Java: BulletType.java L68, v160.8 — e.g. LaserBoltBulletType). */
  laserBullet = false;
  /** Life fraction at which this bullet has the best range/damage/etc. */
  optimalLifeFract = 0;

  // effects (names until the effects wave)
  hitEffect: EffectName = 'hitBulletSmall';
  despawnEffect: EffectName = 'hitBulletSmall';
  shootEffect: EffectName = 'shootSmall';
  /** Effect created when charging starts. */
  chargeEffect: EffectName = 'none';
  smokeEffect: EffectName = 'shootSmallSmoke';
  hitColor: Color = Color.white.cpy();
  shootSound: SoundName = 'none';
  hitSound: SoundName = 'none';
  despawnSound: SoundName = 'none';
  hitSoundPitch = 1; hitSoundPitchRange = 0.1;
  hitSoundVolume = 1;

  // combat stats
  /** Extra inaccuracy when firing. */
  inaccuracy = 0;
  /** How many bullets get created per ammo item/liquid. */
  ammoMultiplier = 2;
  /** Multiplied by turret reload speed to get final shoot speed. */
  reloadMultiplier = 1;
  /** Multiplier of how much base damage is done to tiles. */
  buildingDamageMultiplier = 1;
  /** Multiplier of how much base damage is done to force shields. */
  shieldDamageMultiplier = 1;
  /** Recoil from shooter entities. */
  recoil = 0;
  /** Whether to kill the shooter when this is shot. For suicide bombers. */
  killShooter = false;
  /** Whether to instantly make the bullet disappear. */
  instantDisappear = false;
  /** Damage dealt in splash. 0 to disable. */
  splashDamage = 0;
  /** If true, splash damage is "correctly" affected by unit hitbox size. */
  scaledSplashDamage = false;
  /** Knockback in velocity. */
  knockback = 0;
  /** Should knockback follow the bullet's direction. */
  impact = false;
  /** Status effect applied on hit. */
  status: StatusEffect | null = null;
  /** Intensity of applied status effect in terms of duration. */
  statusDuration = 60 * 8;
  /** Turret only. Function for choosing which unit to target. Overrides turret
   *  sorting (Java: BulletType.java L125, v160.8 — UnitSorts.closest default;
   *  consumed by Turret.findEnemy, see W20R-R7 handover for turrets.ts). */
  unitSort: string = 'closest';
  /** Chance for this bullet to apply its status effect (Java: BulletType.java
   *  L127, v160.8 — 1 = always). */
  statusChance = 1;
  /** Turret only. If false, blocks will not be targeted. */
  targetBlocks = true;
  /** Turret only. If false, missiles will not be targeted. */
  targetMissiles = true;

  // collision
  /** Whether this bullet type collides with tiles. */
  collidesTiles = true;
  /** Whether this bullet type collides with tiles that are of the same team. */
  collidesTeam = false;
  /** Whether this bullet type collides with air/ground units. */
  collidesAir = true; collidesGround = true;
  /** Whether this bullet types collides with anything at all. */
  collides = true;
  /** If true, this projectile collides with non-surface floors. */
  collideFloor = false;
  /** If true, this projectile collides with static walls. */
  collideTerrain = false;

  // velocity semantics
  /** Whether velocity is inherited from the shooter. */
  keepVelocity = true;
  /** If keepVelocity = true, whether to reduce lifetime proportionally to the added speed. */
  scaleKeepVelocity = false;
  /** Whether to scale lifetime to disappear at the target position. Used for artillery. */
  scaleLife = false;
  /** Whether this bullet can be hit by point defense. */
  hittable = true;
  /** Whether this bullet can be reflected. */
  reflectable = true;
  /** Whether this projectile can be absorbed by shields. */
  absorbable = true;
  /** If true, the angle param in create is ignored. */
  ignoreSpawnAngle = false;
  /** Chance for this bullet to be created. */
  createChance = 1;

  // range
  /** Bullet range positive override. */
  maxRange = -1;
  /** When > 0, overrides range even if smaller than base range. */
  rangeOverride = -1;
  rangeChange = 0;
  extraRangeMargin = 0;
  /** Range initialized in init(). */
  range = 0;
  minRangeChange = 0;

  // heal
  /** % of block health healed. */
  healPercent = 0;
  /** flat amount of block health healed. */
  healAmount = 0;
  healSound: SoundName = 'blockHeal';
  healSoundVolume = 0.9;
  healColor: Color = Pal.heal.cpy();
  healEffect: EffectName = 'healBlockFull';
  /** Fraction of bullet damage that heals that shooter. */
  lifesteal = 0;
  /** Whether to make fire on impact (wired: hit/despawn ignite via Fires.create,
   *  bullets.ts L836/L938 — W10-C2 fires wave). */
  makeFire = false;
  /** Whether this bullet will always hit blocks under it. */
  hitUnder = false;
  /** Whether to create hit effects on despawn. Forced true if splash/lightning/frag. */
  despawnHit = false;
  /** If true, this bullet will create bullets when it hits anything. */
  fragOnHit = true;
  /** If true, this bullet will create bullets when it despawns. */
  fragOnDespawn = true;
  /** If false, this bullet will not create frags when absorbed by a shield. */
  fragOnAbsorb = true;
  /** If true, unit armor is ignored in damage calculations. */
  pierceArmor = false;
  /** Multiplies the unit/building armor used in damage calculations. */
  armorMultiplier = 1;
  /** Multiplies only the building armor used in damage calculations. */
  blockArmorMultiplier = 1;
  /** If true, the bullet will "stick" to enemies and get deactivated on collision. */
  sticky = false;
  /** Extra time added to bullet when it sticks to something. */
  stickyExtraLifetime = 0;
  /** Whether status and despawnHit should automatically be set. */
  setDefaults = true;
  /** Amount of shaking produced when this bullet hits something or despawns. */
  hitShake = 0; despawnShake = 0;

  // frags
  /** Bullet type that is created when this bullet expires. */
  fragBullet: BulletType | null = null;
  /** If true, frag bullets are delayed to the next frame (fixes pierce bookkeeping). */
  delayFrags = false;
  fragRandomSpread = 360;
  fragSpread = 0;
  fragAngle = 0;
  /** Number of fragmentation bullets created. */
  fragBullets = 9;
  fragVelocityMin = 0.2; fragVelocityMax = 1;
  fragLifeMin = 1; fragLifeMax = 1;
  fragOffsetMin = 1; fragOffsetMax = 7;
  /** How many times this bullet can release frag bullets, if pierce = true. */
  pierceFragCap = -1;

  // interval bullets
  /** Bullet that is created at a fixed interval. */
  intervalBullet: BulletType | null = null;
  /** Interval, in ticks, between which bullet spawn. */
  bulletInterval = 20;
  /** Number of bullet spawned per interval. */
  intervalBullets = 1;
  intervalRandomSpread = 360;
  intervalSpread = 0;
  intervalAngle = 0;
  /** Use a negative value to disable interval bullet delay. */
  intervalDelay = -1;

  /** If true, this bullet is rendered underwater. */
  underwater = false;

  /** Unit spawned _instead of_ this bullet. Useful for missiles. */
  spawnUnit: import('../content/units').UnitType | null = null;
  /** Unit spawned when this bullet hits something or despawns. */
  despawnUnit: import('../content/units').UnitType | null = null;
  despawnUnitChance = 1;
  despawnUnitCount = 1;
  despawnUnitRadius = 0.1;
  faceOutwards = false;
  /** Bullets spawned when this bullet is created. Rarely necessary, used for visuals. */
  spawnBullets: BulletType[] = [];
  /** Whether to display the stats of the spawned bullet. */
  showStats = false;
  /** Random angle spread of spawn bullets. */
  spawnBulletRandomSpread = 0;

  // trail
  /** Color of trail behind bullet. */
  trailColor: Color = Pal.missileYellowBack.cpy();
  /** Chance of trail effect spawning on bullet per tick. */
  trailChance = -0.0001;
  /** Uniform interval in which trail effect is spawned. */
  trailInterval = 0;
  /** Min velocity required for trail effect to spawn. */
  trailMinVelocity = 0;
  /** Trail effect that is spawned. */
  trailEffect: EffectName = 'missileTrail';
  /** Random offset of trail effect. */
  trailSpread = 0;
  /** Rotation/size parameter that is passed to trail. */
  trailParam = 2;
  /** Whether the parameter passed to the trail is the bullet rotation. */
  trailRotation = false;
  /** Length of trail quads. Any value <= 0 disables the trail. */
  trailLength = -1;
  /** Width of trail, if trailLength > 0. */
  trailWidth = 2;
  trailSinMag = 0; trailSinScl = 3;

  /** If true, the bullet will attempt to circle around its shooting entity. */
  circleShooter = false;
  circleShooterRadius = 13;
  circleShooterRadiusSmooth = 10;
  circleShooterRotateSpeed = 0.3;

  /** Use a negative value to disable splash damage. */
  splashDamageRadius = -1;
  /** If true, splash damage pierces through tiles. */
  splashDamagePierce = false;

  /** Amount of fires attempted around bullet (wired: createIncend → Damage.createIncend,
   *  bullets.ts L848-852 — W10-C2 fires wave). */
  incendAmount = 0;
  incendSpread = 8;
  incendChance = 1;

  /** Power of bullet ability. Usually a number between 0 and 1. */
  homingPower = 0;
  /** Range of homing effect around bullet. */
  homingRange = 50;
  /** Use a negative value to disable homing delay. */
  homingDelay = -1;
  /** Speed at which bullet rotates to follow cursor. <= 0 to disable. */
  followAimSpeed = 0;

  /** Range of healing block suppression effect. */
  suppressionRange = -1;
  suppressionDuration = 60 * 8;
  suppressionEffectChance = 50;
  /** Color used for the regenSuppressSeek effect. */
  suppressColor: Color = Pal.sapBullet.cpy();

  /** Color of lightning created by bullet. */
  lightningColor: Color = Pal.surge.cpy();
  /** Number of separate lightning "roots". */
  lightning = 0;
  /** Length of each lightning strand. */
  lightningLength = 5;
  lightningLengthRand = 0;
  /** Use a negative value to use default bullet damage. */
  lightningDamage = -1;
  lightningCone = 360;
  lightningAngle = 0;
  /** The bullet created at lightning points. */
  lightningType: BulletType | null = null;

  /** Scale of bullet weave pattern. Higher -> less vibration. */
  weaveScale = 1;
  /** Intensity of bullet weaving. */
  weaveMag = 0;
  weaveRandom = true;
  /** Rotation speed of the bullet velocity as it travels. */
  rotateSpeed = 0;

  /** Number of individual puddles created (wired: createPuddles → Puddles deposit,
   *  bullets.ts L855-862 — W10-C2 puddles wave). */
  puddles = 0;
  puddleRange = 0;
  puddleAmount = 5;
  puddleLiquid: Liquid | null = null;

  /** Whether to display the ammo multiplayer for this bullet type in its stats. */
  displayAmmoMultiplier = true;
  statLiquidConsumed = 0;

  /** Radius of light emitted by this bullet; <0 to use defaults. */
  lightRadius = -1;
  lightOpacity = 0.3;
  lightColor: Color = Pal.powerLight.cpy();

  protected cachedDps = -1;

  constructor(speed?: number, damage?: number) {
    super(ContentType.bullet);
    if (speed !== undefined) this.speed = speed;
    if (damage !== undefined) this.damage = damage;
    // Java: every Content constructor registers itself.
    content.handle(this);
  }

  get contentType(): ContentType { return ContentType.bullet; }

  /** Java BulletType.copy() — shallow clone with a new content id. */
  copy(): this {
    const copy = Object.create(Object.getPrototypeOf(this)) as this;
    Object.assign(copy, this);
    copy.id = content.count(ContentType.bullet);
    content.handle(copy);
    return copy;
  }

  /** Content init (Java init()) — bullet defaults + range calculation. */
  init(): void {
    if (this.pierceCap >= 1) {
      this.pierce = true;
      // pierceBuilding is not enabled by default, because a bullet may want to *not* pierce buildings
    }

    if (this.setDefaults) {
      if (this.lightning > 0 && this.status == null) {
        this.status = StatusEffects.shocked;
      }
      if (this.fragBullet != null || this.splashDamageRadius > 0 || this.lightning > 0) {
        this.despawnHit = true;
      }
    }

    if (this.fragBullet != null) {
      this.fragBullet.keepVelocity = false;
      this.fragBullet.scaleKeepVelocity = false;
    }

    if (this.lightningType == null) {
      this.lightningType =
        !this.collidesAir ? Bullets.damageLightningGround :
        !this.collidesGround ? Bullets.damageLightningAir :
        Bullets.damageLightning;
    }

    if (this.lightRadius <= -1) {
      this.lightRadius = Math.max(18, this.hitSize * 5);
    }

    this.drawSize = Math.max(this.drawSize, this.trailLength * this.speed * 2);
    this.range = this.calculateRange();
  }

  /** @return estimated damage per shot. this can be very inaccurate. */
  estimateDPS(): number {
    if (this.cachedDps >= 0) return this.cachedDps;

    if (this.spawnUnit != null) return this.spawnUnit.estimateDps();
    if (this.despawnUnit != null) return this.despawnUnit.estimateDps();

    let sum = (this.damage + this.splashDamage * 0.75) *
      (this.pierce ? (this.pierceCap === -1 ? 2 : Math.min(Math.max(this.pierceCap, 1), 2)) : 1);
    if (this.fragBullet != null && this.fragBullet !== this) {
      sum += this.fragBullet.estimateDPS() * this.fragBullets / 2;
    }
    this.cachedDps = sum;
    return sum;
  }

  /** @return maximum distance the bullet this bullet type has can travel. */
  protected calculateRange(): number {
    if (this.rangeOverride > 0) return this.rangeOverride;
    if (this.spawnUnit != null) return this.spawnUnit.lifetime * this.spawnUnit.speed;
    if (this.despawnUnit != null) return this.despawnUnit.lifetime * this.despawnUnit.speed;
    const base = Mathfzero(this.drag)
      ? this.speed * this.lifetime
      : this.speed * (1 - Math.pow(1 - this.drag, this.lifetime)) / this.drag;
    return Math.max(base, this.maxRange);
  }

  /** @return continuous damage in damage/sec, or -1 if not continuous. */
  continuousDamage(): number { return -1; }

  heals(): boolean { return this.healPercent > 0 || this.healAmount > 0; }

  testCollision(bullet: Bullet, tile: Building): boolean {
    return !this.heals() || tile.team !== bullet.team || tile.health < tile.maxHealth;
  }

  // -----------------------------------------------------------------------
  // Per-bullet lifecycle (Java init(Bullet)/update(Bullet)/hit/...)
  // -----------------------------------------------------------------------

  /** Java init(Bullet b) — called from Bullet.add(). */
  initBullet(b: Bullet): void {
    if (this.killShooter && b.owner != null && isKillable(b.owner) && !isDead(b.owner)) {
      killOwner(b.owner);
    }

    if (this.instantDisappear) {
      b.time = this.lifetime + 1;
    }

    if (this.spawnBullets.length > 0) {
      for (const bullet of this.spawnBullets) {
        bullet.create(b, b.team, b.x, b.y, b.rotationValue() + Mathfrandom(this.spawnBulletRandomSpread / 2) * (Math.random() < 0.5 ? 2 : -1));
      }
    }
  }

  /** Java update(Bullet b) — homing / weaving / trails / interval bullets. */
  updateBullet(b: Bullet): void {
    this.updateHoming(b);
    this.updateWeaving(b);
    this.updateBulletInterval(b);
  }

  /** Java updateHoming: the aimed building (aimTile.build) takes priority, then
   *  the closest enemy unit (Java Units.closestTarget also scans enemy buildings
   *  via the team building tree — not ported; the aimTile covers the aimed case). */
  protected updateHoming(b: Bullet): void {
    if (this.homingPower > 0.0001 && b.time >= this.homingDelay) {
      const realAimX = b.aimX < 0 ? b.x : b.aimX;
      const realAimY = b.aimY < 0 ? b.y : b.aimY;

      let target: { x: number; y: number; id: number } | null = null;
      const aimBuild = b.aimTile != null ? b.aimTile.build : null;
      if (aimBuild != null && aimBuild.team !== b.team && this.collidesGround && !b.hasCollided(aimBuild.id)) {
        target = aimBuild;
      } else {
        target = Groups.unit.closestEnemy(b.team, realAimX, realAimY, this.homingRange,
          (e) => e.checkTarget(this.collidesAir, this.collidesGround) && !b.hasCollided(e.id));
      }

      if (target != null) {
        vecSetAngle(b.vel, Angles2.moveToward(b.rotationValue(), Angles2.angle(b.x, b.y, target.x, target.y), this.homingPower * Time.delta * 50));
      }
    }
  }

  protected updateWeaving(b: Bullet): void {
    if (this.weaveMag !== 0) {
      const dir = this.weaveRandom ? (seedSign(b.id) ? -1 : 1) : 1;
      // Java: vel.rotateRadExact(sin((time + PI*scale/2)/scale) * mag * dir * delta * degRad)
      const deg = Math.sin((b.time + Math.PI * this.weaveScale / 2) / this.weaveScale) * this.weaveMag * dir * Time.delta;
      b.vel.rotate(deg);
    }
    if (this.rotateSpeed !== 0) {
      b.vel.rotate(this.rotateSpeed * Time.delta);
    }
  }

  protected updateBulletInterval(b: Bullet): void {
    if (this.intervalBullet != null && b.time >= this.intervalDelay && b.timer(2, this.bulletInterval)) {
      const ang = b.rotationValue();
      for (let i = 0; i < this.intervalBullets; i++) {
        this.intervalBullet.create(b, b.team, b.x, b.y,
          ang + Mathfrandom(this.intervalRandomSpread) + this.intervalAngle + ((i - (this.intervalBullets - 1) / 2) * this.intervalSpread));
      }
    }
  }

  /** Java hit(Bullet b) — hit effects + splash + lightning. */
  hitBullet(b: Bullet, x = b.x, y = b.y, createFrags = true): void {
    fireEffect(this.hitEffect, x, y, b.rotationValue(), this.hitColor);
    fireEffectShake(this.hitShake, x, y);

    if (createFrags && this.fragOnHit) {
      this.createFrags(b, x, y);
    }
    // Java BulletType.hit L562-563: puddles → incend (before splash)
    this.createPuddles(b, x, y);
    this.createIncend(b, x, y);
    this.createSplashDamage(b, x, y);

    // Java hit(): lightning bolts on impact (Lightning.create(b, ...))
    if (this.lightning > 0) {
      const hitCreate = this.lightningType ?? Bullets.damageLightning ?? null;
      for (let i = 0; i < this.lightning; i++) {
        createLightningBolt(b, hitCreate, b.team, this.lightningColor,
          this.lightningDamage < 0 ? this.damage : this.lightningDamage,
          b.x, b.y,
          b.rotationValue() + Mathfrandom(this.lightningCone / 2) + this.lightningAngle,
          this.lightningLength + Mathfrandom(this.lightningLengthRand));
      }
    }
  }

  /** Java createSplashDamage(Bullet b, float x, float y). */
  createSplashDamage(b: Bullet, x: number, y: number): void {
    if (this.splashDamageRadius > 0 && !b.absorbed) {
      Damage.damage(b.team, x, y, this.splashDamageRadius, this.splashDamage * b.damageMultiplier(), false,
        this.collidesAir, this.collidesGround, this.scaledSplashDamage, b, this.armorMultiplier);

      if (this.status != null && this.status !== StatusEffects.none) {
        // Java v160.8 BulletType.java L611: Damage.status(..., statusChance)
        Damage.status(b.team, x, y, this.splashDamageRadius, this.status, this.statusDuration, this.collidesAir, this.collidesGround, this.statusChance);
      }

      // Java L606-609: makeFire bullets ignite every enemy building in the
      // splash radius (indexer.eachBlock(null, x, y, radius, team != b.team,
      // Fires.create(other.tile)); BlockIndexer.allBuildings L435-450 keeps a
      // building when within(x, y, range + hitSize/2) and skips privileged
      // blocks)
      if (this.makeFire) {
        for (const other of world.builds()) {
          if (other.dead || other.team === b.team) continue;
          if (other.block != null && other.block.privileged) continue;
          if (Angles2.within(x, y, other.x, other.y, this.splashDamageRadius + other.hitSize() / 2)) {
            Fires.create(other.tile);
          }
        }
      }
    }
  }

  /** Java createIncend(Bullet b, float x, float y) (BulletType L578-581). */
  createIncend(_b: Bullet, x: number, y: number): void {
    if (this.incendChance > 0 && (this.incendChance >= 1 || Math.random() < this.incendChance)) {
      Damage.createIncend(x, y, this.incendSpread, this.incendAmount);
    }
  }

  /** Java createPuddles(Bullet b, float x, float y) (BulletType L583-590). */
  createPuddles(_b: Bullet, x: number, y: number): void {
    if (this.puddleLiquid != null && this.puddles > 0) {
      for (let i = 0; i < this.puddles; i++) {
        const tile = world.tileWorld(x + Mathfrandom(-this.puddleRange, this.puddleRange), y + Mathfrandom(-this.puddleRange, this.puddleRange));
        if (tile != null) Puddles.deposit(tile, this.puddleLiquid, this.puddleAmount);
      }
    }
  }

  /** Java createFrags(Bullet b, float x, float y). */
  createFrags(b: Bullet, x: number, y: number): void {
    if (this.fragBullet != null && (this.fragOnAbsorb || !b.absorbed) && (this.pierceFragCap < 0 || b.frags < this.pierceFragCap)) {
      for (let i = 0; i < this.fragBullets; i++) {
        const len = Mathfrandom(this.fragOffsetMin, this.fragOffsetMax);
        const a = b.rotationValue() + Mathfrandom(this.fragRandomSpread / 2) + this.fragAngle +
          this.fragSpread * i - (this.fragBullets - 1) * this.fragSpread / 2;
        this.fragBullet.create(b, b.team, x + Angles2.trnsx(a, len), y + Angles2.trnsy(a, len), a,
          1, Mathfrandom(this.fragLifeMin, this.fragLifeMax));
      }
      b.frags++;
    }
  }

  /** Java hitEntity(Bullet b, Hitboxc entity, float health). */
  hitEntity(b: Bullet, entity: Unit | Building, health: number): void {
    const wasDead = isUnit(entity) && entity.dead;

    let damage = b.damage;
    if (this.maxDamageFraction > 0 && isUnit(entity)) {
      damage = Math.min(damage, entity.maxHealth * this.maxDamageFraction + entity.shield);
    }

    if (this.lifesteal > 0 && b.owner != null && typeof (b.owner as unknown as { heal?: (n: number) => void }).heal === 'function') {
      const result = Math.max(Math.min(isUnit(entity) ? entity.health : (entity as Building).health, damage), 0);
      (b.owner as unknown as { heal: (n: number) => void }).heal(result * this.lifesteal);
    }

    if (isUnit(entity)) {
      if (this.pierceArmor) {
        entity.damagePierce(damage);
      } else if (this.armorMultiplier !== 1) {
        entity.damageArmorMult(damage, this.armorMultiplier);
      } else {
        entity.damage(damage);
      }

      // knockback (Java v160.8 BulletType.java L513-519: direction * knockback
      // * 80 * unit.type.knockbackMultiplier — skipped entirely when the unit's
      // knockbackMultiplier is <= 0; v159.7 had no multiplier; cast for
      // duck-typed test units whose type may predate the field)
      const kbMult = (entity.type as { knockbackMultiplier?: number }).knockbackMultiplier ?? 1;
      if (this.knockback !== 0 && kbMult > 0) {
        if (this.impact) {
          const ang = b.rotationValue() + (this.knockback < 0 ? 180 : 0);
          entity.impulse(Angles2.trnsx(ang, this.knockback * 80 * kbMult), Angles2.trnsy(ang, this.knockback * 80 * kbMult));
        } else {
          const kx = entity.x - b.x, ky = entity.y - b.y;
          const kl = Math.sqrt(kx * kx + ky * ky) || 1;
          entity.impulse((kx / kl) * this.knockback * 80 * kbMult, (ky / kl) * this.knockback * 80 * kbMult);
        }
      }
      // Java v160.8 BulletType.java L521-523: status application is gated by
      // Mathf.chance(statusChance) (default 1 → always).
      if (Math.random() < this.statusChance) {
        entity.apply(this.status, this.statusDuration);
      }

      const ev = new UnitDamageEvent();
      ev.unit = entity;
      ev.bullet = b;
      Events.fire(ev);

      if (!wasDead && entity.dead) {
        const destroyEv = new UnitBulletDestroyEvent();
        destroyEv.unit = entity;
        destroyEv.bullet = b;
        Events.fire(destroyEv);
      }
    } else {
      // direct hit on a building (only via linecast-type bullets; tileRaycast
      // path goes through Damage.buildCollision + hitTile)
      Damage.buildCollision(entity, b);
    }

    this.handlePierce(b, health, entity.x, entity.y);
  }

  /** Java hitTile(Bullet b, Building build, float x, float y, float initialHealth, boolean direct). */
  hitTile(b: Bullet, build: Building, x: number, y: number, initialHealth: number, direct = true): void {
    // Java L458-460: makeFire bullets ignite enemy buildings they hit
    if (this.makeFire && build.team !== b.team) {
      Fires.create(build.tile);
    }

    if (this.heals() && build.team === b.team) {
      fireEffect(this.healEffect, build.x, build.y, 0, this.healColor);
      build.heal(this.healPercent / 100 * build.maxHealth + this.healAmount);
      this.hitBullet(b, x, y);
    } else if (build.team !== b.team && direct) {
      this.hitBullet(b, x, y);
    }

    this.handlePierce(b, initialHealth, x, y);
  }

  /** Java handlePierce(Bullet b, float initialHealth, float x, float y). */
  handlePierce(b: Bullet, initialHealth: number, _x: number, _y: number): void {
    const sub = Mathfzero(this.pierceDamageFactor) ? 0 : Math.max(initialHealth * this.pierceDamageFactor, 0);
    b.damage -= Number.isNaN(sub) ? b.damage : Math.min(b.damage, sub);

    if (this.removeAfterPierce && b.damage <= 0) {
      b.hit = true;
      b.remove();
    }
  }

  /** Java damageMultiplier(Bullet b). */
  damageMultiplier(b: Bullet): number {
    if (b.owner != null && isUnit(b.owner)) {
      // Unit.damageMultiplier is the StatusComp status field (generated getter in Java)
      return b.owner.damageMultiplier * state.rules.unitDamage(b.team);
    }
    if (b.owner != null && isBuilding(b.owner)) {
      return state.rules.blockDamage(b.team);
    }
    return 1;
  }

  /** Java despawned(Bullet b) — lifetime end / external removal. */
  despawnedBullet(b: Bullet): void {
    if (this.despawnHit) {
      this.hitBullet(b, b.x, b.y, false);
    }
    fireEffect(this.despawnEffect, b.x, b.y, b.rotationValue(), this.hitColor);
    fireEffectShake(this.despawnShake, b.x, b.y);
  }

  /** Java removed(Bullet b) — called for ANY removal. Java BulletType.java L664-672. */
  removedBullet(b: Bullet): void {
    // Java L665-667: trail fade (Fx.trailFade) when trailLength > 0 && b.trail non-empty.
    // TODO effects wave: JS Bullet entity has no Trail instance field yet (Java
    // BulletComp.trail only exists when trailLength > 0), so this branch is a no-op.
    // Java L669-671: frag-on-despawn — bullets that never spawned frags (e.g.
    // afflict frags with fragOnHit=false, or any bullet expiring at max range)
    // release their fragBullet here.
    if (b.frags === 0 && this.fragOnDespawn && this.fragBullet != null) {
      this.createFrags(b, b.x, b.y);
    }
  }

  // -----------------------------------------------------------------------
  // Creation (Java create overloads)
  // -----------------------------------------------------------------------

  create(owner: BulletOwner | null, team: Team, x: number, y: number, angle: number): Bullet | null;
  create(owner: BulletOwner | null, team: Team, x: number, y: number, angle: number, velocityScl: number): Bullet | null;
  create(owner: BulletOwner | null, team: Team, x: number, y: number, angle: number, velocityScl: number, lifetimeScl: number, data?: unknown): Bullet | null;
  create(owner: BulletOwner | null, team: Team, x: number, y: number, angle: number, velocityScl = 1, lifetimeScl = 1, data?: unknown): Bullet | null {
    return this.createFull(owner, owner, team, x, y, angle, -1, velocityScl, lifetimeScl, data ?? null, -1, -1, null);
  }

  /**
   * The full Java create(owner, shooter, team, x, y, angle, damage, velocityScl,
   * lifetimeScl, data, mover, aimX, aimY, target). `mover` is omitted (no Mover
   * system yet).
   */
  createFull(
    owner: BulletOwner | null, shooter: BulletOwner | null, team: Team,
    x: number, y: number, angle: number, damage: number, velocityScl: number,
    lifetimeScl: number, data: unknown, aimX: number, aimY: number,
    target: Unit | Building | null,
  ): Bullet | null {
    angle += this.angleOffset + Mathfrandom(this.randomAngleOffset);

    if (Math.random() > this.createChance) return null;
    if (this.ignoreSpawnAngle) angle = 0;

    if (this.spawnUnit != null) {
      const spawned = this.spawnUnit.create(team);
      spawned.x = x;
      spawned.y = y;
      spawned.rotation = angle;
      // immediately spawn at top speed, since it was launched
      if (this.spawnUnit.missileAccelTime <= 0) {
        vecTrns(spawned.vel, angle, this.spawnUnit.speed);
      }
      spawned.add();

      if (this.killShooter && owner != null && isKillable(owner) && !isDead(owner)) killOwner(owner);
      return null;
    }

    const bullet = new Bullet();
    bullet.type = this;
    bullet.owner = owner;
    bullet.shooter = shooter ?? owner;
    bullet.team = team;
    bullet.time = 0;
    bullet.originX = x;
    bullet.originY = y;
    if (!(aimX === -1 && aimY === -1)) {
      bullet.aimTile = isBuilding(target) && target.tile != null ? target.tile : world.tileWorld(aimX, aimY);
    }
    bullet.aimX = aimX;
    bullet.aimY = aimY;
    bullet.initVel(angle, this.speed * velocityScl *
      (this.velocityScaleRandMin !== 1 || this.velocityScaleRandMax !== 1 ? Mathfrandom(this.velocityScaleRandMin, this.velocityScaleRandMax) : 1));
    bullet.set(x, y);
    bullet.lastX = x;
    bullet.lastY = y;
    bullet.lifetime = this.lifetime * lifetimeScl *
      (this.lifeScaleRandMin !== 1 || this.lifeScaleRandMax !== 1 ? Mathfrandom(this.lifeScaleRandMin, this.lifeScaleRandMax) : 1);
    bullet.data = data;
    bullet.hitSize = this.hitSize;
    bullet.damage = (damage < 0 ? this.damage : damage) * bullet.damageMultiplier();
    bullet.buildingDamageMultiplier = this.buildingDamageMultiplier;
    bullet.add();

    if (this.keepVelocity && owner != null && owner.vel != null) {
      const len = bullet.vel.len();
      bullet.vel.addv(owner.vel);
      if (this.scaleKeepVelocity) {
        const newLen = bullet.vel.len();
        if (newLen > 0) bullet.lifetime *= Math.min(1, len / newLen);
      }
    }
    return bullet;
  }

  // -----------------------------------------------------------------------
  // Rendering hooks (renderer wave overrides)
  // -----------------------------------------------------------------------

  drawBullet(_b: Bullet): void { /* renderer wave */ }
  drawBulletLight(_b: Bullet): void { /* renderer wave */ }
}

// ---------------------------------------------------------------------------
// BasicBulletType
// ---------------------------------------------------------------------------

/** Most ammo-based bullets shot from turrets and units. Draws 1-2 sprites that can spin or shrink. */
export class BasicBulletType extends BulletType {
  backColor: Color = Pal.bulletYellowBack.cpy();
  frontColor: Color = Pal.bulletYellow.cpy();
  mixColorFrom: Color = new Color(1, 1, 1, 0);
  mixColorTo: Color = new Color(1, 1, 1, 0);
  width = 5;
  height = 7;
  shrinkX = 0;
  shrinkY = 0.5;
  /** shrinkInterp slope flag (Java Interp.slope). */
  shrinkSlope = false;
  spin = 0;
  rotationOffset = 0;
  sprite: string;
  backSprite: string | null = null;

  constructor(speed?: number, damage?: number, bulletSprite = 'bullet') {
    super(speed, damage);
    this.sprite = bulletSprite;
  }
}

// ---------------------------------------------------------------------------
// ArtilleryBulletType
// ---------------------------------------------------------------------------

/** Artillery bullet: collides ground only, scales lifetime to target distance. */
export class ArtilleryBulletType extends BasicBulletType {
  trailMult = 1;
  trailSize = 4;

  constructor(speed?: number, damage?: number, bulletSprite = 'shell') {
    super(speed, damage, bulletSprite);
    this.collidesTiles = false;
    this.collides = false;
    this.collidesAir = false;
    this.scaleLife = true;
    this.hitShake = 1;
    this.hitSound = 'explosionArtillery';
    this.hitEffect = 'flakExplosion';
    this.shootEffect = 'shootBig';
    this.trailEffect = 'artilleryTrail';

    // default settings:
    this.shrinkX = 0.15;
    this.shrinkY = 0.5;
    this.shrinkSlope = true;
  }

  override updateBullet(b: Bullet): void {
    super.updateBullet(b);
    // trail effect every (3 + fslope*2) * trailMult ticks
    if (b.timer(0, (3 + b.fslope() * 2) * this.trailMult)) {
      fireEffect(this.trailEffect, b.x, b.y, this.trailRotation ? b.rotationValue() : b.fslope() * this.trailSize, this.backColor);
    }
  }
}

// ---------------------------------------------------------------------------
// FlakBulletType
// ---------------------------------------------------------------------------

/** Flak bullet: explodes near air targets. */
export class FlakBulletType extends BasicBulletType {
  explodeRange = 30;
  explodeDelay = 5;
  flakDelay = 0;
  flakInterval = 6;

  constructor(speed?: number, damage?: number) {
    super(speed, damage, 'shell');
    this.splashDamage = 15;
    this.splashDamageRadius = 34;
    this.hitEffect = 'flakExplosionBig';
    this.width = 8;
    this.height = 10;
    this.collidesGround = false;
  }

  override updateBullet(b: Bullet): void {
    super.updateBullet(b);

    // don't check for targets if primed to explode
    if (b.time >= this.flakDelay && b.fdata >= 0 && b.timer(2, this.flakInterval)) {
      for (const unit of Groups.unit.all.slice()) {
        if (b.fdata < 0) break;
        if (unit.team === b.team || unit.dead) continue;
        if (!unit.checkTarget(this.collidesAir, this.collidesGround) || !unit.targetable(b.team)) continue;
        if (Angles2.within(unit.x, unit.y, b.x, b.y, this.explodeRange + unit.hitSize / 2)) {
          // mark as primed, then explode after explodeDelay
          b.fdata = -1;
          const bullet = b;
          Time.run(this.explodeDelay, () => {
            if (bullet.fdata < 0 && bullet.added) bullet.time = bullet.lifetime;
          });
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// LaserBulletType
// ---------------------------------------------------------------------------

/** Instant laser bolt (pierces, length-based). */
export class LaserBulletType extends BulletType {
  colors: Color[] = [Pal.lancerLaser.cpy().mulFloat(0.4), Pal.lancerLaser.cpy(), Color.white.cpy()];
  laserEffect: EffectName = 'lancerLaserShootSmoke';
  length = 160;
  width = 15;
  lengthFalloff = 0.5;
  sideLength = 29;
  sideWidth = 0.7;
  sideAngle = 90;
  lightningSpacing = -1;
  lightningDelay = 0.1;
  lightningAngleRand = 0;
  largeHit = false;

  constructor(damage?: number) {
    super(0, damage ?? 1);

    this.hitEffect = 'hitLaserBlast';
    this.hitColor = this.colors[2].cpy();
    this.despawnEffect = 'none';
    this.shootEffect = 'hitLancer';
    this.smokeEffect = 'none';
    this.hitSize = 4;
    this.lifetime = 16;
    this.impact = true;
    this.keepVelocity = false;
    this.collides = false;
    this.pierce = true;
    this.hittable = false;
    this.absorbable = false;
    this.removeAfterPierce = false;
    this.delayFrags = true;
  }

  /** assume it pierces at least 3 blocks */
  override estimateDPS(): number {
    return super.estimateDPS() * 3;
  }

  override init(): void {
    super.init();
    this.drawSize = Math.max(this.drawSize, this.length * 2);
  }

  protected override calculateRange(): number {
    return Math.max(this.length, this.maxRange);
  }

  override initBullet(b: Bullet): void {
    super.initBullet(b);
    const resultLength = Damage.collideLaser(b, this.length, this.largeHit, this.laserAbsorb, this.pierceCap);
    b.fdata = resultLength;
    fireEffect(this.laserEffect, b.x, b.y, b.rotationValue(), null, resultLength * 0.75);
    // lightning along the beam: TODO effects wave (spacing-based)
  }
}

// ---------------------------------------------------------------------------
// ContinuousBulletType / ContinuousLaserBulletType
// ---------------------------------------------------------------------------

/** Basic continuous (line) bullet type that does not draw itself. Essentially abstract. */
export class ContinuousBulletType extends BulletType {
  length = 220;
  shake = 0;
  damageInterval = 5;
  largeHit = false;
  continuous = true;
  /** If a building fired this, whether to multiply damage by its timescale. */
  timescaleDamage = false;

  constructor(damage?: number) {
    super(0, damage ?? 1);
    this.removeAfterPierce = false;
    this.pierceCap = -1;
    this.despawnEffect = 'none';
    this.shootEffect = 'none';
    this.lifetime = 16;
    this.impact = true;
    this.keepVelocity = false;
    this.collides = false;
    this.pierce = true;
    this.hittable = false;
    this.absorbable = false;
  }

  override continuousDamage(): number {
    if (!this.continuous) return -1;
    return this.damage / this.damageInterval * 60;
  }

  override estimateDPS(): number {
    if (!this.continuous) return super.estimateDPS();
    // assume firing duration is about 100, pierces 3 blocks/units
    return (this.damage * 100) / this.damageInterval * 3;
  }

  protected override calculateRange(): number {
    return Math.max(this.length, this.maxRange);
  }

  override init(): void {
    super.init();
    this.drawSize = Math.max(this.drawSize, this.length * 2);
  }

  override initBullet(b: Bullet): void {
    super.initBullet(b);
    if (!this.continuous) this.applyDamage(b);
  }

  override updateBullet(b: Bullet): void {
    if (!this.continuous) return;

    // damage every `damageInterval` ticks
    if (b.timer(1, this.damageInterval)) {
      this.applyDamage(b);
    }

    if (this.shake > 0) {
      fireEffectShake(this.shake, b.x, b.y);
    }

    this.updateBulletInterval(b);
  }

  applyDamage(b: Bullet): void {
    Damage.collideLine(b, b.team, b.x, b.y, b.rotationValue(), this.currentLength(b), this.largeHit, this.laserAbsorb, this.pierceCap);
  }

  currentLength(_b: Bullet): number {
    return this.length;
  }
}

/** Continuous laser with flame-front rendering (e.g. vela beam). */
export class ContinuousLaserBulletType extends ContinuousBulletType {
  fadeTime = 16;
  lightStroke = 40;
  divisions = 13;
  colors: Color[] = [hexc('ec745855'), hexc('ec7458aa'), hexc('ff9c5a'), Color.white.cpy()];
  strokeFrom = 2;
  strokeTo = 0.5;
  pointyScaling = 0.75;
  backLength = 7;
  frontLength = 35;
  width = 9;
  oscScl = 0.8;
  oscMag = 1.5;

  constructor(damage?: number) {
    super(damage);
    this.shake = 1;
    this.largeHit = true;
    this.hitEffect = 'hitBeam';
    this.hitSize = 4;
    this.drawSize = 420;
    this.hitColor = this.colors[2].cpy();
    this.incendAmount = 1;
    this.incendSpread = 5;
    this.incendChance = 0.4;
    this.lightColor = Color.orange.cpy();
    this.lightOpacity = 0.7;
  }

  override currentLength(b: Bullet): number {
    const fout = b.time > b.lifetime - this.fadeTime
      ? 1 - (b.time - (this.lifetime - this.fadeTime)) / this.fadeTime
      : 1;
    return this.length * Math.min(Math.max(fout, 0), 1);
  }
}

// ---------------------------------------------------------------------------
// MissileBulletType
// ---------------------------------------------------------------------------

/** Missile with homing. */
export class MissileBulletType extends BasicBulletType {
  constructor(speed?: number, damage?: number, bulletSprite = 'missile') {
    super(speed, damage, bulletSprite);
    this.backColor = Pal.missileYellowBack.cpy();
    this.frontColor = Pal.missileYellow.cpy();
    this.homingPower = 0.08;
    this.shrinkY = 0;
    this.width = 8;
    this.height = 8;
    this.hitSound = 'explosion';
    this.trailChance = 0.2;
    this.lifetime = 52;
  }
}

// ---------------------------------------------------------------------------
// LaserBoltBulletType
// ---------------------------------------------------------------------------

/** Small healing laser bolt (heal weapons). */
export class LaserBoltBulletType extends BasicBulletType {
  constructor(speed?: number, damage?: number) {
    super(speed, damage);

    this.smokeEffect = 'hitLaser';
    this.hitEffect = 'hitLaser';
    this.despawnEffect = 'hitLaser';
    this.hittable = false;
    this.reflectable = false;
    // Java v160.8 LaserBoltBulletType.java L19: laserBullet = true —
    // absorbable by plastanium walls (checked in Bullet.tileRaycast).
    this.laserBullet = true;
    this.lightColor = Pal.heal.cpy();
    this.lightOpacity = 0.6;
    // Java re-declares width/height for the line drawing (field shadowing); the
    // defaults live on the same fields here.
    this.width = 2;
    this.height = 7;
  }
}

// ---------------------------------------------------------------------------
// BombBulletType
// ---------------------------------------------------------------------------

/** Template class for an unmoving shrinking bullet. */
export class BombBulletType extends BasicBulletType {
  constructor(damage?: number, radius?: number, sprite = 'shell') {
    super(0.7, 0, sprite);
    if (damage !== undefined) this.splashDamage = damage;
    if (radius !== undefined) this.splashDamageRadius = radius;
    this.collidesTiles = false;
    this.collides = false;
    this.shrinkY = 0.7;
    this.lifetime = 30;
    this.drag = 0.05;
    this.keepVelocity = false;
    this.collidesAir = false;
    this.hitSound = 'explosion';
  }
}

// ---------------------------------------------------------------------------
// LiquidBulletType
// ---------------------------------------------------------------------------

/** Liquid projectile (e.g. atrax slag). */
export class LiquidBulletType extends BulletType {
  liquid: Liquid | null;
  puddleSize = 6;
  orbSize = 3;
  boilTime = 5;

  constructor(liquid: Liquid | null = null) {
    super(3.5, 0);
    this.liquid = liquid;

    if (liquid != null) {
      this.status = liquid.effect;
      this.hitColor = liquid.color.cpy();
      this.lightColor = liquid.lightColor.cpy();
      this.lightOpacity = liquid.lightColor.a;
    }

    this.ammoMultiplier = 1;
    this.lifetime = 34;
    this.statusDuration = 60 * 2;
    this.despawnEffect = 'none';
    this.hitEffect = 'hitLiquid';
    this.smokeEffect = 'none';
    this.shootEffect = 'none';
    this.drag = 0.001;
    this.knockback = 0.55;
    this.displayAmmoMultiplier = false;
  }

  /** Java LiquidBulletType.update (L59-68): boil-away + fire extinguishing. */
  override updateBullet(b: Bullet): void {
    super.updateBullet(b);
    if (this.liquid == null) return;

    // Java: liquid.willBoil() && b.time >= Mathf.randomSeed(b.id, boilTime)
    // (Liquid.willBoil L111-113: Attribute.heat.env() >= boilPoint — the
    // boilTime here is the BulletType field, NOT a Liquid field)
    if (this.liquid.willBoil(state.envAttrs.get('heat')) && b.time >= randomSeedMax(b.id, this.boilTime)) {
      Fx.vaporSmall.at(b.x, b.y, 0, this.liquid.gasColor);
      b.remove();
      return;
    }

    // Java: liquid.canExtinguish() → put out fires the bullet flies over
    // (Liquid.java L115-117: flammability < 0.1 && temperature <= 0.5)
    if (this.liquid.canExtinguish()) {
      const tile = world.tileWorld(b.x, b.y);
      if (tile != null && Fires.has(tile.x, tile.y)) {
        Fires.extinguish(tile, 100);
        b.remove();
        this.hitBullet(b);
      }
    }
  }

  /** Java LiquidBulletType.hit (L94-103): deposit a puddle + extinguish. */
  override hitBullet(b: Bullet, x = b.x, y = b.y, _createFrags = true): void {
    if (this.liquid == null) return;
    fireEffect(this.hitEffect, x, y, 0, this.liquid.color);
    const tile = world.tileWorld(x, y);
    if (tile != null) Puddles.deposit(tile, this.liquid, this.puddleSize);

    // Java: cold non-flammable liquids put out fires where they land, plus
    // the 4 neighboring tiles (hit L99-108: Geometry.d4 * tilesize).
    // v160.8 LiquidBulletType.java L99: intensity scales with the liquid's
    // heatCapacity (water 0.4 → unchanged; cryofluid 0.9 extinguishes 2.25×;
    // v159.7 ignored heatCapacity)
    if (this.liquid.temperature <= 0.5 && this.liquid.flammability < 0.3) {
      const intensity = 400 * (this.liquid.heatCapacity / 0.4) * (this.puddleSize / 6);
      if (tile != null) Fires.extinguish(tile, intensity);
      for (const p of D4) {
        Fires.extinguish(world.tileWorld(x + p.x * Vars.tilesize, y + p.y * Vars.tilesize), intensity);
      }
    }
  }

  /** Java LiquidBulletType.despawned (L71-79): no puddle is created when the
   *  projectile despawns, but the hit effect still plays (unless boiling). */
  override despawnedBullet(b: Bullet): void {
    super.despawnedBullet(b);
    if (this.liquid != null && !this.liquid.willBoil(state.envAttrs.get('heat'))) {
      fireEffect(this.hitEffect, b.x, b.y, b.rotationValue(), this.liquid.color);
    }
  }
}

// ---------------------------------------------------------------------------
// SapBulletType
// ---------------------------------------------------------------------------

/** Sapping laser that heals the shooter. */
export class SapBulletType extends BulletType {
  length = 100;
  lengthRand = 0;
  sapStrength = 0.5;
  color: Color = Color.white.cpy();
  width = 0.4;
  sprite = 'laser';

  constructor() {
    super(0, 1);
    this.speed = 0;
    this.despawnEffect = 'none';
    this.pierce = true;
    this.collides = false;
    this.hitSize = 0;
    this.hittable = false;
    this.hitEffect = 'hitLiquid';
    this.status = StatusEffects.sapped;
    this.lightColor = Pal.sap.cpy();
    this.lightOpacity = 0.6;
    this.statusDuration = 60 * 3;
    this.impact = true;
  }

  protected override calculateRange(): number {
    return Math.max(this.length, this.maxRange);
  }

  override initBullet(b: Bullet): void {
    super.initBullet(b);

    const len = this.length + Math.random() * this.lengthRand;
    const target = Damage.linecast(b, b.x, b.y, b.rotationValue(), len);
    b.data = target;

    if (target != null) {
      const targetHealth = isUnit(target) ? target.health : target.health;
      const result = Math.max(Math.min(targetHealth, this.damage), 0);
      if (b.owner != null && typeof (b.owner as unknown as { heal?: (n: number) => void }).heal === 'function') {
        (b.owner as unknown as { heal: (n: number) => void }).heal(result * this.sapStrength);
      }
    }

    if (isUnit(target)) {
      b.collisionUnit(target, target.x, target.y);
    } else if (target instanceof Building) {
      if (target.team !== b.team) {
        Damage.buildCollision(target, b);
        this.hitBullet(b, target.x, target.y);
      }
    } else {
      b.data = new Vec2(Angles2.trnsx(b.rotationValue(), len) + b.x, Angles2.trnsy(b.rotationValue(), len) + b.y);
    }
  }
}

// ---------------------------------------------------------------------------
// ShrapnelBulletType
// ---------------------------------------------------------------------------

/** Instant shredding beam (toxopid shotgun). */
export class ShrapnelBulletType extends BulletType {
  length = 100;
  width = 20;
  fromColor: Color = Color.white.cpy();
  toColor: Color = Pal.lancerLaser.cpy();
  hitLarge = false;

  serrations = 7;
  serrationLenScl = 10;
  serrationWidth = 4;
  serrationSpacing = 8;
  serrationSpaceOffset = 80;
  serrationFadeOffset = 0.5;

  constructor() {
    super(0, 1);
    this.speed = 0;
    this.hitEffect = 'hitLancer';
    this.shootEffect = 'lightningShoot';
    this.smokeEffect = 'lightningShoot';
    this.lifetime = 10;
    this.despawnEffect = 'none';
    this.keepVelocity = false;
    this.collides = false;
    this.pierce = true;
    this.hittable = false;
    this.absorbable = false;
    this.lightOpacity = 0.6;
  }

  override initBullet(b: Bullet): void {
    super.initBullet(b);
    b.fdata = Damage.collideLaser(b, this.length, this.hitLarge, this.laserAbsorb, this.pierceCap);
  }

  override init(): void {
    super.init();
    this.drawSize = Math.max(this.drawSize, this.length * 2);
  }

  protected override calculateRange(): number {
    return Math.max(this.length, this.maxRange);
  }
}

// ---------------------------------------------------------------------------
// RailBulletType
// ---------------------------------------------------------------------------

/** Instant hitscan railgun. */
export class RailBulletType extends BulletType {
  pierceEffect: EffectName = 'hitBulletSmall';
  pointEffect: EffectName = 'none';
  lineEffect: EffectName = 'none';
  endEffect: EffectName = 'none';
  length = 100;
  pointEffectSpace = 20;

  constructor() {
    super(0, 1);
    this.speed = 0;
    this.pierceBuilding = true;
    this.pierce = true;
    this.reflectable = false;
    this.hitEffect = 'none';
    this.despawnEffect = 'none';
    this.collides = false;
    this.keepVelocity = false;
    this.lifetime = 1;
    this.delayFrags = true;
  }

  protected override calculateRange(): number { return this.length; }

  override handlePierce(b: Bullet, initialHealth: number, x: number, y: number): void {
    const sub = Math.max(initialHealth * this.pierceDamageFactor, 0);

    // Java v160.8 RailBulletType.java L40-44: units pass their CENTER as the
    // hit position; project it onto the rail line so effects/stop distance
    // (fdata) line up with the beam. Angles.trnsx(-rot, dx, dy) is arc's
    // rotate-vector overload = dx·cos(rot) + dy·sin(rot) (the projection onto
    // the beam direction) — NOT Angles2.trnsx's 2-arg semantics.
    const rotRad = b.rotationValue() * Math.PI / 180;
    const dist = Math.max((x - b.x) * Math.cos(rotRad) + (y - b.y) * Math.sin(rotRad), 0);
    x = b.x + Math.cos(rotRad) * dist;
    y = b.y + Math.sin(rotRad) * dist;

    if (b.damage <= 0) {
      b.fdata = Math.min(b.fdata, Angles2.dst(b.x, b.y, x, y));
      return;
    }

    if (b.damage > 0) {
      fireEffect(this.pierceEffect, x, y, b.rotationValue(), null);
    }

    b.damage -= Math.min(b.damage, sub);

    if (b.damage <= 0) {
      b.fdata = Math.min(b.fdata, Angles2.dst(b.x, b.y, x, y));
    }
  }

  override initBullet(b: Bullet): void {
    super.initBullet(b);
    b.fdata = this.length;
    Damage.collideLine(b, b.team, b.x, b.y, b.rotationValue(), this.length, false, false, this.pierceCap);
    const resultLen = b.fdata;

    const nx = Math.cos(b.rotationValue() * Math.PI / 180), ny = Math.sin(b.rotationValue() * Math.PI / 180);
    if (this.pointEffect !== 'none') {
      for (let i = 0; i <= resultLen; i += this.pointEffectSpace) {
        fireEffect(this.pointEffect, b.x + nx * i, b.y + ny * i, b.rotationValue(), this.trailColor);
      }
    }
    if (this.endEffect !== 'none') {
      fireEffect(this.endEffect, b.x + nx * resultLen, b.y + ny * resultLen, b.rotationValue(), this.hitColor);
    }
  }

  override testCollision(bullet: Bullet, tile: Building): boolean {
    return bullet.team !== tile.team;
  }

  override hitTile(b: Bullet, build: Building, x: number, y: number, initialHealth: number, _direct = true): void {
    this.handlePierce(b, initialHealth, x, y);
  }
}

// ---------------------------------------------------------------------------
// LightningBulletType
// ---------------------------------------------------------------------------

/** Lightning "bullet" — lightning creation itself is handled by the effects wave. */
export class LightningBulletType extends BulletType {
  constructor() {
    super(0, 1);
    this.damage = 1;
    this.speed = 0;
    this.lifetime = 1;
    this.despawnEffect = 'none';
    this.hitEffect = 'hitLancer';
    this.keepVelocity = false;
    this.hittable = false;
    this.status = StatusEffects.shocked;
    this.lightningLength = 25;
    this.lightningLengthRand = 0;
    this.lightningColor = Pal.lancerLaser.cpy();
  }

  protected override calculateRange(): number {
    return (this.lightningLength + this.lightningLengthRand / 2) * 6;
  }

  /** Java LightningBulletType.init(Bullet) — Lightning.create(b, ...). */
  override initBullet(b: Bullet): void {
    super.initBullet(b);
    createLightningBolt(
      b,
      this.lightningType ?? Bullets.damageLightning ?? null,
      b.team,
      this.lightningColor,
      this.damage,
      b.x, b.y,
      b.rotationValue(),
      this.lightningLength + Mathfrandom(this.lightningLengthRand),
    );
  }

  override estimateDPS(): number {
    return super.estimateDPS() * Math.max(this.lightningLength / 10, 1);
  }
}

// ---------------------------------------------------------------------------
// EmpBulletType
// ---------------------------------------------------------------------------

/** EMP bullet (navanax) — heals allies, overloads enemy powered blocks. */
export class EmpBulletType extends BasicBulletType {
  radius = 100;
  timeIncrease = 2.5;
  timeDuration = 60 * 10;
  powerDamageScl = 2;
  powerSclDecrease = 0.2;
  hitPowerEffect: EffectName = 'hitEmpSpark';
  chainEffect: EffectName = 'chainEmp';
  applyEffect: EffectName = 'heal';
  hitUnits = true;
  unitDamageScl = 0.7;

  override hitBullet(b: Bullet, x: number, y: number, createFrags = true): void {
    super.hitBullet(b, x, y, createFrags);

    if (!b.absorbed) {
      // ally buildings: heal + overdrive (overdrive application: TODO logic wave)
      for (const other of world.builds()) {
        if (!Angles2.within(x, y, other.x, other.y, this.radius + other.hitSize() / 2)) continue;
        if (other.team === b.team) {
          if (other.damaged()) {
            other.heal(this.healPercent / 100 * other.maxHealth + this.healAmount);
            fireEffect('healBlockFull', other.x, other.y, 0, this.hitColor);
          }
        } else if (other.power != null) {
          other.damage(b.damage * this.powerDamageScl);
          fireEffect(this.hitPowerEffect, other.x, other.y, Angles2.angle(x, y, other.x, other.y), this.hitColor);
        }
      }

      if (this.hitUnits) {
        for (const other of Groups.unit.all.slice()) {
          if (other.team !== b.team && other.hittable() && Angles2.within(x, y, other.x, other.y, this.radius)) {
            fireEffect(this.hitPowerEffect, other.x, other.y, Angles2.angle(x, y, other.x, other.y), this.hitColor);
            other.damage(b.damage * this.unitDamageScl);
            // Java v160.8 EmpBulletType.java L61-63: status gated by
            // Mathf.chance(statusChance) (default 1 → always).
            if (Math.random() < this.statusChance) {
              other.apply(this.status, this.statusDuration);
            }
          }
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// ExplosionBulletType
// ---------------------------------------------------------------------------

/** Non-drawing bullet type that makes an explosion and disappears instantly. */
export class ExplosionBulletType extends BulletType {
  constructor(splashDamage?: number, splashDamageRadius?: number) {
    super(0, 1);
    // Java instance-init block (runs before ctor body):
    this.hittable = false;
    this.lifetime = 1;
    this.speed = 0;
    this.rangeOverride = 20;
    this.shootEffect = 'massiveExplosion';
    this.instantDisappear = true;
    this.scaledSplashDamage = true;
    this.killShooter = true;
    this.collides = false;
    this.keepVelocity = false;
    // Java ctor body:
    if (splashDamage !== undefined) this.splashDamage = splashDamage;
    if (splashDamageRadius !== undefined) this.splashDamageRadius = splashDamageRadius;
    if (splashDamageRadius !== undefined) {
      this.rangeOverride = Math.max(this.rangeOverride, this.splashDamageRadius * 2 / 3);
    }
  }
}

// ---------------------------------------------------------------------------
// FireBulletType / SpaceLiquidBulletType (Bullets.java entries)
// ---------------------------------------------------------------------------

/** Fireball projectile (Bullets.fireball). */
export class FireBulletType extends BulletType {
  colorFrom: Color = Pal.lightFlame.cpy();
  colorMid: Color = Pal.darkFlame.cpy();
  colorTo: Color = Color.gray.cpy();
  radius = 3;
  velMin = 0.6;
  velMax = 2.6;
  fireTrailChance = 0.04;
  trailEffect2: EffectName = 'ballfire';
  fireEffectChance = 0.1;
  fireEffectChance2 = 0.1;

  constructor(speed?: number, damage?: number) {
    super(speed, damage);
    this.pierce = true;
    this.collidesTiles = false;
    this.collides = false;
    this.drag = 0.03;
    this.hitEffect = 'none';
    this.despawnEffect = 'none';
    this.trailEffect = 'fireballsmoke';
  }

  override initBullet(b: Bullet): void {
    super.initBullet(b);
    const len = this.velMin + Math.random() * (this.velMax - this.velMin);
    vecTrns(b.vel, b.rotationValue(), len);
  }

  /** Java FireBulletType.update (L51-64): fire trail + flame effects. */
  override updateBullet(b: Bullet): void {
    super.updateBullet(b);

    // Java: Mathf.chanceDelta(fireTrailChance) → Fires.create(b.tileOn())
    if (Math.random() < this.fireTrailChance * Time.delta) {
      Fires.create(world.tileWorld(b.x, b.y));
    }

    if (Math.random() < this.fireEffectChance * Time.delta) {
      fireEffect(this.trailEffect, b.x, b.y, b.rotationValue(), null);
    }

    if (Math.random() < this.fireEffectChance2 * Time.delta) {
      fireEffect(this.trailEffect2, b.x, b.y, b.rotationValue(), null);
    }
  }
}

/** Space liquid orb (Bullets.spaceLiquid). */
export class SpaceLiquidBulletType extends BulletType {
  orbSize = 5.5;

  constructor() {
    super(3.5, 0);
    this.collides = false;
    this.lifetime = 90;
    this.despawnEffect = 'none';
    this.hitEffect = 'none';
    this.smokeEffect = 'none';
    this.shootEffect = 'none';
    this.drag = 0.002;
    this.hittable = false;
  }
}

/** Whether a segment intersects an axis-aligned rectangle (slab test). */
function segmentIntersectsRect(x1: number, y1: number, x2: number, y2: number, rx: number, ry: number, rw: number, rh: number): boolean {
  return raycastRect(x1, y1, x2, y2, rx, ry, rw, rh) !== null;
}

/**
 * arc math.geom.Geometry.raycastRect — the first segment/rectangle
 * intersection point (entry), or null when the segment misses.
 */
function raycastRect(x1: number, y1: number, x2: number, y2: number, rx: number, ry: number, rw: number, rh: number): { x: number; y: number } | null {
  const dx = x2 - x1, dy = y2 - y1;
  let tMin = 0, tMax = 1;

  for (let axis = 0; axis < 2; axis++) {
    const p = axis === 0 ? x1 : y1;
    const d = axis === 0 ? dx : dy;
    const lo = axis === 0 ? rx : ry;
    const hi = lo + (axis === 0 ? rw : rh);
    if (Math.abs(d) < 1e-9) {
      if (p < lo || p > hi) return null;
    } else {
      let t1 = (lo - p) / d, t2 = (hi - p) / d;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return null;
    }
  }
  return { x: x1 + dx * tMin, y: y1 + dy * tMin };
}

/**
 * World.raycastEachNoDiagonal (Java v160.8 World.java L563-581): a
 * Bresenham walk that NEVER steps diagonally — when the error term is in the
 * middle band it commits to a single x-OR-y step instead of the diagonal
 * double-step of World.raycastEach. Used by Damage.collideLine (v160.8
 * Damage.java L266) so laser/beam damage can no longer pass between two
 * diagonally-adjacent walls. Implemented locally (world/world.ts is outside
 * this wave's file ownership — see W20R-R7 handover).
 */
function raycastEachNoDiagonalWorld(x0: number, y0: number, x1: number, y1: number, cons: (x: number, y: number) => boolean | void): void {
  let startX = World.toTile(x0), startY = World.toTile(y0);
  const endX = World.toTile(x1), endY = World.toTile(y1);
  const xDist = Math.abs(endX - startX);
  const yDist = -Math.abs(endY - startY);
  const xStep = startX < endX ? 1 : -1;
  const yStep = startY < endY ? 1 : -1;
  let error = xDist + yDist;

  for (;;) {
    if (cons(startX, startY) || (startX === endX && startY === endY)) break;

    if (2 * error - yDist > xDist - 2 * error) {
      error += yDist;
      startX += xStep;
    } else {
      error += xDist;
      startY += yStep;
    }
  }
}

// ---------------------------------------------------------------------------
// Damage (mindustry.entities.Damage — subset used by bullets)
// ---------------------------------------------------------------------------

/** Damage-related statics (mindustry.entities.Damage). */
export const Damage = {
  /** @return resulting damage calculated based off of armor. */
  applyArmor(damage: number, armor: number): number {
    return Math.max(damage - armor, Vars.minArmorDamage * damage);
  },

  /** Splash falloff (Damage.calculateDamage). */
  calculateDamage(dist: number, radius: number, damage: number): number {
    const falloff = 0.4;
    const scaled = radius <= 0.00001 ? 1 : (1 - dist / radius) * (1 - falloff) + falloff;
    return damage * scaled;
  },

  /**
   * Java BuildingComp.collision(Bullet) — building-side bullet damage
   * (armor + buildingDamageMultiplier + blockHealth rule).
   */
  buildCollision(build: Building, other: Bullet): boolean {
    const wasDead = build.health <= 0;
    const t = other.type;

    let damage = other.damage * other.buildingDamageMultiplier;
    if (!t.pierceArmor) {
      damage = Damage.applyArmor(damage, build.block!.armor * t.armorMultiplier * t.blockArmorMultiplier);
    }

    // Java L1771: damage(other, other.team, damage) — the bullet-source
    // overload (BuildingComp L1786-89) fires the reused BuildDamageEvent
    // (→ attack indicators + minimap warning pulses). Plain damage() would
    // leave those dormant.
    build.damageBullet(other, other.team, damage);

    if (build.health <= 0 && !wasDead) {
      const ev = new BuildingBulletDestroyEvent();
      ev.build = build;
      ev.bullet = other;
      Events.fire(ev);
    }

    return true;
  },

  /**
   * Damages all enemy units (and, in a simplified complete-damage form, enemy
   * buildings) in a radius. Java Damage.damage(team, x, y, radius, damage,
   * complete, air, ground, scaled, source, armorMult). The tile-raycast
   * explosion model for buildings lands with the turrets wave.
   */
  damage(
    team: Team | null, x: number, y: number, radius: number, damage: number,
    complete = false, air = true, ground = true, scaled = false, source: Bullet | null = null, armorMult = 1,
  ): void {
    for (const unit of Groups.unit.all.slice()) {
      if (team != null && unit.team === team) continue;
      if (!unit.checkTarget(air, ground) || !unit.hittable() || !Angles2.within(x, y, unit.x, unit.y, radius + (scaled ? unit.hitSize / 2 : 0))) continue;

      const dead = unit.dead;
      const amount = Damage.calculateDamage(
        scaled ? Math.max(0, Angles2.dst(unit.x, unit.y, x, y) - unit.hitSize / 2) : Angles2.dst(unit.x, unit.y, x, y),
        radius, damage);
      if (armorMult !== 1) {
        unit.damageArmorMult(amount, armorMult);
      } else {
        unit.damage(amount);
      }

      if (source != null) {
        const ev = new UnitDamageEvent();
        ev.unit = unit;
        ev.bullet = source;
        Events.fire(ev);
        if (!dead && unit.dead) {
          const destroyEv = new UnitBulletDestroyEvent();
          destroyEv.unit = unit;
          destroyEv.bullet = source;
          Events.fire(destroyEv);
        }
      }

      // velocity displacement (Java: vel.add(dir * (1 - dst/radius) * 2 / mass))
      const dx = unit.x - x, dy = unit.y - y;
      const dst = Math.sqrt(dx * dx + dy * dy);
      const scl = (radius > 0 ? 1 - dst / radius : 1) * 2 / unit.mass();
      unit.vel.x += (dst > 0 ? dx / dst : 0) * scl;
      unit.vel.y += (dst > 0 ? dy / dst : 0) * scl;
    }

    if (ground) {
      for (const build of world.builds()) {
        if (team != null && build.team === team) continue;
        if (build.dead && !complete) continue;
        if (!Angles2.within(x, y, build.x, build.y, radius + build.hitSize() / 2)) continue;
        build.damage(damage * (source == null ? 1 : source.type.buildingDamageMultiplier));
      }
    }
  },

  /** Damages everything in a radius, regardless of team. */
  damageAll(x: number, y: number, radius: number, damage: number): void {
    Damage.damage(null, x, y, radius, damage);
  },

  /** Contract alias: damageEnemies(x, y, radius, damage, team). */
  damageEnemies(x: number, y: number, radius: number, damage: number, team: Team | null): void {
    Damage.damage(team, x, y, radius, damage);
  },

  /** Applies a status effect to all enemy units in a range (Damage.java L471-483,
   *  v160.8 — chance param gates each application; default 1 = always). */
  status(team: Team, x: number, y: number, radius: number, effect: StatusEffect, duration: number, air = true, ground = true, chance = 1): void {
    for (const unit of Groups.unit.all.slice()) {
      if (unit.team === team || !unit.checkTarget(air, ground) || !unit.hittable() || !Angles2.within(x, y, unit.x, unit.y, radius)) continue;
      if (Math.random() < chance) {
        unit.apply(effect, duration);
      }
    }
  },

  /**
   * Java Damage.createIncend (Damage.java L135-144) — random fires in a range.
   * W10-C2: wired to the Fires runtime (entities/fires.ts).
   */
  createIncend(x: number, y: number, range: number, amount: number): void {
    for (let i = 0; i < amount; i++) {
      const cx = x + Mathfrandom(-range, range);
      const cy = y + Mathfrandom(-range, range);
      const tile = world.tileWorld(cx, cy);
      if (tile != null) {
        Fires.create(tile);
      }
    }
  },

  /**
   * Java Damage.findLaserLength — clamps the beam length at the first
   * laser-absorbing enemy building.
   */
  findLaserLength(b: Bullet, length: number): number {
    const ex = Angles2.trnsx(b.rotationValue(), length, b.x);
    const ey = Angles2.trnsy(b.rotationValue(), length, b.y);
    const found: { x: number; y: number }[] = [];
    World.raycastEach(
      World.toTile(b.x), World.toTile(b.y), World.toTile(ex), World.toTile(ey),
      (wx, wy) => {
        const tile = world.tile(wx, wy);
        if (tile != null && tile.build !== null && tile.team() !== b.team && tile.build.absorbLasers()) {
          found.push({ x: wx * Vars.tilesize, y: wy * Vars.tilesize });
          return true;
        }
        return false;
      },
    );
    return found.length > 0 ? Math.max(6, Angles2.dst(b.x, b.y, found[0].x, found[0].y)) : length;
  },

  /**
   * Java Damage.findPierceLength — the beam length limited to the pierceCap'th
   * obstruction (buildings via tile raycast + units via segment/hitbox tests).
   */
  findPierceLength(b: Bullet, pierceCap: number, laser: boolean, length: number): number {
    const angle = b.rotationValue();
    const ex = Angles2.trnsx(angle, length, b.x);
    const ey = Angles2.trnsy(angle, length, b.y);

    let maxDst = Infinity;
    const distances: number[] = [];

    if (b.type.collidesGround && b.type.collidesTiles) {
      World.raycastEach(
        World.toTile(b.x), World.toTile(b.y), World.toTile(ex), World.toTile(ey),
        (wx, wy) => {
          const build = world.build(wx, wy);
          if (build != null && build.team !== b.team && build.collide(b) && b.checkUnderBuild(build, wx * Vars.tilesize, wy * Vars.tilesize)) {
            distances.push(Angles2.dst(b.x, b.y, build.x, build.y));

            if (laser && build.absorbLasers()) {
              maxDst = Math.min(maxDst, Angles2.dst(b.x, b.y, build.x, build.y));
              return true;
            }
          }
          return false;
        },
      );
    }

    for (const u of Groups.unit.all) {
      if (u.team === b.team || !u.checkTarget(b.type.collidesAir, b.type.collidesGround) || !u.hittable()) continue;
      if (segmentIntersectsRect(b.x, b.y, ex, ey, u.x - u.hitSize / 2, u.y - u.hitSize / 2, u.hitSize, u.hitSize)) {
        distances.push(Angles2.dst(b.x, b.y, u.x, u.y));
      }
    }

    distances.sort((a, c) => a - c);
    return Math.min(
      distances.length < pierceCap || pierceCap <= 0 ? length : Math.max(6, distances[pierceCap - 1]),
      maxDst,
    );
  },

  /** Java Damage.findLength. */
  findLength(b: Bullet, length: number, laser: boolean, pierceCap: number): number {
    if (pierceCap > 0) {
      return Damage.findPierceLength(b, pierceCap, laser, length);
    } else if (laser) {
      return Damage.findLaserLength(b, length);
    }
    return length;
  },

  /**
   * Java Damage.collideLine (faithful port): collects every building and unit
   * hit by the segment (buildings via tile raycast — with the `large` d4
   * neighbor expansion — and units via segment-vs-grown-hitbox tests), sorts
   * them by distance and applies damage in order. NOTE: unlike the physics
   * pass, there is NO per-bullet collision memory here — every call damages
   * everything along the line again (continuous beams tick this every
   * damageInterval); the per-call `collidedBlocks` set only dedupes buildings
   * within one sweep.
   */
  collideLine(bullet: Bullet, team: Team, x: number, y: number, angle: number, length: number, large = false, laser = true, pierceCap = -1): number {
    length = Damage.findLength(bullet, length, laser, pierceCap);
    bullet.fdata = length;

    const x2 = Angles2.trnsx(angle, length, x);
    const y2 = Angles2.trnsy(angle, length, y);
    const type = bullet.type;

    interface LineHit { x: number; y: number; target: Unit | Building }
    const collided: LineHit[] = [];
    const collidedBlocks = new Set<number>();

    if (type.collidesGround && type.collidesTiles) {
      // Java v160.8 Damage.java L266: raycastEachWorld → raycastEachNoDiagonalWorld
      // — beams no longer leak through diagonal wall corners.
      raycastEachNoDiagonalWorld(x, y, x2, y2, (cx, cy) => {
        const tile = world.build(cx, cy);
        const blocks = tile != null && tile.collide(bullet) && bullet.checkUnderBuild(tile, cx * Vars.tilesize, cy * Vars.tilesize)
          && ((tile.team !== team && tile.collide(bullet)) || type.testCollision(bullet, tile))
          && !collidedBlocks.has(tile.pos());
        if (blocks) {
          collidedBlocks.add(tile.pos());
          collided.push({ x: cx * Vars.tilesize, y: cy * Vars.tilesize, target: tile });

          // largeHit: also damage (and heal) the 4 neighboring buildings of
          // big blocks — Java quirk: the neighbor hit x is p.x + cx*ts (NOT
          // (p.x + cx)*ts), kept verbatim.
          for (const p of D4) {
            const nx = p.x + cx, ny = p.y + cy;
            const other = world.tile(nx, ny);
            if (other !== null && (large || segmentIntersectsRect(x, y, x2, y2, nx * Vars.tilesize, ny * Vars.tilesize, Vars.tilesize, Vars.tilesize))) {
              const build = other.build;
              if (build != null && bullet.checkUnderBuild(build, cx * Vars.tilesize, cy * Vars.tilesize) && !collidedBlocks.has(build.pos())) {
                collidedBlocks.add(build.pos());
                collided.push({ x: p.x + cx * Vars.tilesize, y: (p.y + cy) * Vars.tilesize, target: build });
              }
            }
          }
        }
        return false;
      });
    }

    // Java: rect = segment bounds grown by expand(3)*2; unit hitboxes grown by 6
    const minX = Math.min(x, x2) - 6, maxX = Math.max(x, x2) + 6;
    const minY = Math.min(y, y2) - 6, maxY = Math.max(y, y2) + 6;
    for (const u of Groups.unit.all) {
      if (u.team === team || !u.checkTarget(type.collidesAir, type.collidesGround) || !u.hittable()) continue;
      if (u.x < minX || u.x > maxX || u.y < minY || u.y > maxY) continue;
      const half = u.hitSize / 2 + 6;
      const hit = raycastRect(x, y, x2, y2, u.x - half, u.y - half, half * 2, half * 2);
      if (hit !== null) {
        collided.push({ x: hit.x, y: hit.y, target: u });
      }
    }

    // nearest-first application (Java: collided.sort(c -> hitter.dst2(c.x, c.y)))
    collided.sort((a, b) => Angles2.dist2(bullet.x, bullet.y, a.x, a.y) - Angles2.dist2(bullet.x, bullet.y, b.x, b.y));

    let count = 0;
    for (const c of collided) {
      if (bullet.damage > 0 && (pierceCap <= 0 || count < pierceCap)) {
        if (!isBuilding(c.target)) {
          const u = c.target as Unit;
          bullet.collisionUnit(u, c.x, c.y);
          count++;
        } else {
          const tile = c.target as Building;
          const health = tile.health;

          if (tile.team !== team && tile.collide(bullet)) {
            Damage.buildCollision(tile, bullet);
            type.hitBullet(bullet, c.x, c.y);
            count++;
          }

          // try to heal the tile
          if (type.testCollision(bullet, tile)) {
            type.hitTile(bullet, tile, c.x, c.y, health, false);
          }
        }
      }
    }

    return length;
  },

  /**
   * Laser collision (Java Damage.collideLaser): pierce-limited length +
   * collideLine; the resulting length is stored in the bullet's fdata.
   */
  collideLaser(bullet: Bullet, length: number, largeHit = false, laserAbsorb = true, pierceCap = -1): number {
    const resultLength = Damage.findPierceLength(bullet, pierceCap, laserAbsorb, length);
    Damage.collideLine(bullet, bullet.team, bullet.x, bullet.y, bullet.rotationValue(), resultLength, largeHit, laserAbsorb, pierceCap);
    bullet.fdata = resultLength;
    return resultLength;
  },

  /**
   * Damage.linecast — finds the first unit or building along a line
   * (used by SapBulletType).
   */
  linecast(bullet: Bullet, x: number, y: number, angle: number, length: number): Unit | Building | null {
    const step = 4;
    for (let d = 0; d <= length; d += step) {
      const px = Angles2.trnsx(angle, d, x);
      const py = Angles2.trnsy(angle, d, y);

      const build = world.buildWorld(px, py);
      if (build != null && build.team !== bullet.team && !build.dead) return build;

      const unit = Groups.unit.closestEnemy(bullet.team, px, py, 8, (u) => u.hittable());
      if (unit != null && Angles2.dst(px, py, unit.x, unit.y) < unit.hitSize / 2 + 4) return unit;
    }
    return null;
  },

};

// ---------------------------------------------------------------------------
// Bullet — runtime entity (gen.Bullet + BulletComp)
// ---------------------------------------------------------------------------

let nextBulletId = 0;

/** A bullet entity (mindustry.gen.Bullet). */
export class Bullet {
  id = ++nextBulletId;
  type!: BulletType;
  owner: BulletOwner | null = null;
  /** The original entity that created this bullet (differs from owner for missile chains). */
  shooter: BulletOwner | null = null;
  team: Team = Team.derelict;

  x = 0;
  y = 0;
  vel = new Vec2();

  time = 0;
  lifetime = 40;
  damage = 0;
  hitSize = 4;

  /** Cached rotation (Java keeps private; use rotationValue()/setRotation()). */
  rotation = 0;

  lastX = 0;
  lastY = 0;
  originX = 0;
  originY = 0;
  aimX = -1;
  aimY = -1;
  /** Java BulletComp.aimTile — the tile this bullet was aimed at (checkUnderBuild + homing). */
  aimTile: Tile | null = null;

  /** Misc float data (flak priming, rail/sap/laser length...). */
  fdata = 0;
  data: unknown = null;
  frags = 0;
  buildingDamageMultiplier = 1;

  dead = false;
  added = false;
  /** True when the bullet hit something (skips despawn effects). */
  hit = false;
  absorbed = false;
  keepAlive = false;
  justSpawned = true;

  private timerInterval = new Interval(6);
  /** Entity ids already hit (pierce bookkeeping). */
  collided: number[] = [];

  // -- position ------------------------------------------------------------

  set(x: number, y: number): void {
    this.x = x;
    this.y = y;
  }

  /** Java Bullet.rotation() — derived from velocity when moving. */
  rotationValue(): number {
    const l2 = this.vel.x * this.vel.x + this.vel.y * this.vel.y;
    return l2 < 0.001 * 0.001 ? this.rotation : this.vel.angle();
  }

  /** Java Bullet.rotation(float) — sets rotation and velocity angle. */
  setRotation(angle: number): void {
    this.rotation = angle;
    vecSetAngle(this.vel, angle);
  }

  initVel(angle: number, amount: number): void {
    vecTrns(this.vel, angle, amount);
    this.rotation = angle;
  }

  /** Java Timerc.timer(id, time). */
  timer(id: number, time: number): boolean {
    return this.timerInterval.get2(id, time);
  }

  hasCollided(id: number): boolean {
    return this.collided.length !== 0 && this.collided.includes(id);
  }

  damageMultiplier(): number {
    return this.type.damageMultiplier(this);
  }

  // -- lifecycle ------------------------------------------------------------

  add(): void {
    this.added = true;
    Groups.bullet.add(this);
    this.type.initBullet(this);
  }

  remove(): void {
    if (!this.added) return;
    this.added = false;
    this.dead = true;

    if (!Groups.isClearing) {
      // 'despawned' only counts when the bullet is killed externally or reaches the end of life
      if (!this.hit) {
        this.type.despawnedBullet(this);
      }
      this.type.removedBullet(this);
    }
    this.collided.length = 0;
    Groups.bullet.remove(this);
  }

  /** Java Bullet.absorb(). */
  absorb(): void {
    this.absorbed = true;
    this.remove();
  }

  // -- update (BulletComp + Timedc merged) -----------------------------------

  update(): void {
    // BulletComp.update: for one frame, bullets do not move (spawned visually
    // offset from the weapon at low FPS otherwise)
    if (!this.justSpawned) {
      this.lastX = this.x;
      this.lastY = this.y;
      this.x += this.vel.x * Time.delta;
      this.y += this.vel.y * Time.delta;
      this.vel.scl(Math.max(1 - this.type.drag * Time.delta, 0));
    }
    this.justSpawned = false;

    if (this.type.accel !== 0) {
      const l = this.vel.len();
      vecTrns(this.vel, this.vel.angle(), l + this.type.accel * Time.delta);
    }

    this.type.updateBullet(this);

    // tile collision (Bresenham raycast from last position, Java tileRaycast)
    if (this.type.collidesTiles && this.type.collides && this.type.collidesGround) {
      this.tileRaycast(World.toTile(this.lastX), World.toTile(this.lastY), World.toTile(this.x), World.toTile(this.y));
    }

    // pierce cap
    if (this.type.removeAfterPierce && this.type.pierceCap !== -1 && this.collided.length >= this.type.pierceCap) {
      this.hit = true;
      this.remove();
      return;
    }

    if (this.keepAlive) {
      this.time -= Time.delta;
      this.keepAlive = false;
    }

    // unit collision (Java does this in the async physics pass)
    this.checkUnitCollisions();

    // Timedc.update
    this.time += Time.delta;
    if (this.time >= this.lifetime) {
      this.remove();
    }
  }

  /** Java BulletComp.collides(Hitboxc) — unit variant. */
  collidesUnit(other: Unit): boolean {
    return this.type.collides &&
      !other.dead &&
      other.team !== this.team &&
      other.checkTarget(this.type.collidesAir, this.type.collidesGround) &&
      !(this.type.pierce && this.hasCollided(other.id));
  }

  private checkUnitCollisions(): void {
    if (!this.type.collides) return;
    // snapshot: damage may kill (remove) units mid-iteration
    for (const unit of Groups.unit.all.slice()) {
      if (this.dead || !this.added) return;
      if (!this.collidesUnit(unit)) continue;
      // square hitbox overlap (Java rect.setCentered(hitSize).overlaps)
      const hx = (this.hitSize + unit.hitSize) / 2;
      if (Math.abs(this.x - unit.x) >= hx || Math.abs(this.y - unit.y) >= hx) continue;
      this.collisionUnit(unit, unit.x, unit.y);
    }
  }

  /** Java BulletComp.collision(Hitboxc, x, y) — unit variant. */
  collisionUnit(other: Unit, x: number, y: number): void {
    this.type.hitBullet(this, x, y);

    // must be last.
    if (!this.type.pierce) {
      this.hit = true;
      this.remove();
    } else {
      this.collided.push(other.id);
    }

    this.type.hitEntity(this, other, other.health);
  }

  /** Java BulletComp.tileRaycast (Bresenham over tiles, building collisions). */
  tileRaycast(x1: number, y1: number, x2: number, y2: number): void {
    let x = x1;
    const dx = Math.abs(x2 - x), sx = x < x2 ? 1 : -1;
    let y = y1;
    const dy = Math.abs(y2 - y), sy = y < y2 ? 1 : -1;
    let err = dx - dy;
    const ww = world.width(), wh = world.height();

    while (x >= 0 && y >= 0 && x < ww && y < wh) {
      const build = world.build(x, y);

      if (this.type.collideFloor || this.type.collideTerrain) {
        // Java BulletComp.tileRaycast L238-248: collideFloor bullets die on any
        // tile with a floor SURFACE (hasSurface = !isLiquid && !solid) or a
        // non-air block; collideTerrain only on static walls.
        const tile = world.tile(x, y);
        const floor = tile == null ? null : (tile.floor as unknown as { isLiquid?: boolean; solid?: boolean } | null);
        const hasSurface = floor != null && floor.isLiquid !== true && floor.solid !== true;
        if (this.type.collideFloor && (tile == null || hasSurface || tile.blockID !== 0) ||
          this.type.collideTerrain && tile != null && tile.block.isStatic()) {
          this.remove();
          this.hit = true;
          return;
        }
      }

      if (build != null && this.added && this.checkUnderBuild(build, x * Vars.tilesize, y * Vars.tilesize) &&
        !build.dead && (this.type.collidesTeam || build.team !== this.team) &&
        this.type.testCollision(this, build) &&
        build.collide(this) &&
        !(this.type.pierceBuilding && this.hasCollided(build.id))) {

        let doRemove = false;
        const health = build.health;

        if (build.team !== this.team) {
          const remove = Damage.buildCollision(build, this);
          if (remove || this.type.collidesTeam) {
            // Java snaps to the tile's world position (x * tilesize — the
            // tile CORNER, BulletComp.java L277-279), not its center.
            if (Angles2.dist2(this.lastX, this.lastY, x * Vars.tilesize, y * Vars.tilesize) < Angles2.dist2(this.lastX, this.lastY, this.x, this.y)) {
              this.x = x * Vars.tilesize;
              this.y = y * Vars.tilesize;
            }
            if (!this.type.pierceBuilding) {
              this.hit = true;
              doRemove = true;
            } else {
              this.collided.push(build.id);
            }
          }
        }

        this.type.hitTile(this, build, x * Vars.tilesize, y * Vars.tilesize, health, true);
        if (doRemove) {
          this.remove();
          return;
        }

        // Java v160.8 BulletComp.java L295-299: laser bullets (LaserBoltBulletType
        // — laserBullet=true) are absorbed by plastanium walls even when they
        // pierce buildings (hitTile already ran, so the wall takes the hit).
        if (this.type.laserBullet && build.absorbLasers()) {
          this.hit = true;
          this.remove();
          return;
        }

        // stop raycasting when building is hit
        if (this.type.pierceBuilding) return;
      }

      if (x === x2 && y === y2) break;

      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x += sx;
      }
      if (e2 < dx) {
        err += dx;
        y += sy;
      }
    }
  }

  /** Java BulletComp.checkUnderBuild — under-bullet blocks (conveyors, conduits)
   *  are only hit when aimed at directly, when the type allows it, by ally fire,
   *  by a piercing bullet that overshot the aim tile, or when there is no aim. */
  checkUnderBuild(build: Building, x = this.x, y = this.y): boolean {
    return (
      !build.block!.underBullets ||
      (this.aimTile != null && this.aimTile.build === build) ||
      this.type.hitUnder ||
      build.team === this.team ||
      (this.type.pierce && this.aimTile != null &&
        Angles2.dst(x, y, this.originX, this.originY) > Angles2.dst(this.aimTile.x * Vars.tilesize, this.aimTile.y * Vars.tilesize, this.originX, this.originY) + 2) ||
      (this.aimX === -1 && this.aimY === -1)
    );
  }

  /** Java BulletComp.moveRelative. */
  moveRelative(x: number, y: number): void {
    const rot = this.rotationValue();
    this.x += Angles2.trnsx(rot, x * Time.delta, y * Time.delta);
    this.y += Angles2.trnsy(rot, x * Time.delta, y * Time.delta);
  }

  /** Java BulletComp.turn. */
  turn(x: number, y: number): void {
    const ang = this.vel.angle();
    this.vel.add(Angles2.trnsx(ang, x * Time.delta, y * Time.delta), Angles2.trnsy(ang, x * Time.delta, y * Time.delta));
    vecLimit(this.vel, this.type.speed);
  }

  // -- lifecycle fraction helpers (Java Timedc) ------------------------------

  fin(): number { return this.time / this.lifetime; }
  fout(): number { return 1 - this.fin(); }
  fslope(): number { return 1 - Math.abs(this.time / this.lifetime * 2 - 1); }

  toString(): string {
    return `Bullet#${this.id} (${this.x}, ${this.y})`;
  }

  // -- save serialization (generated Bullet.write/read — entity IO wave) ------
  // Java's Bullet entity is @EntityDef(serialize = false) — desktop saves NEVER
  // contain bullets (SaveVersion.writeWorldEntities skips non-serializing
  // entities) — so the web port defines this rev-2 chunk itself to keep
  // in-flight bullets across saves. Field order follows the same codegen rule
  // as units: alphabetical, TypeIO writers (BulletComp rev 2). Serialized by
  // io/entityio.ts (classId 255).

  /** Entity revision this write() emits (BulletComp rev 2, v159.7). */
  static readonly saveRevision = 2;

  /**
   * Owner entity id read from the save, pending resolution (bullets are read
   * before cross-entity references can be resolved — the Java
   * UnitTetherComp.spawnerUnitId pattern). entityio's afterReadAll pass
   * resolves it and resets this to -1.
   */
  savedOwnerId = -1;

  /** Java generated Bullet.write — rev-2 field order, TypeIO writer semantics. */
  write(write: Writes): void {
    write.s(Bullet.saveRevision);

    // collided: IntSeq — TypeIO.writeIntSeq (int size + int ids)
    write.i(this.collided.length);
    for (const id of this.collided) write.i(id);

    write.f(this.damage);

    // data: Object — TypeIO.writeObject; exotic holders (lightning hitters,
    // live bullets) have no save representation and are stored as null
    if (isSavableBulletData(this.data)) writeObject(write, this.data);
    else writeObject(write, null);

    write.f(this.fdata);
    write.f(this.lifetime);

    // owner: TypeIO.writeEntity — int id (-1 = none), resolved after the load
    const ownerId = (this.owner as { id?: unknown } | null)?.id;
    write.i(typeof ownerId === 'number' ? ownerId : -1);

    write.f(this.rotation);
    write.b(this.team.id);
    write.f(this.time);

    // type: Content (BulletType) — short id
    write.s(this.type.id);

    // vel: Vec2 (TypeIO.writeVec2 — never null)
    write.f(this.vel.x);
    write.f(this.vel.y);

    write.f(this.x);
    write.f(this.y);
  }

  /** Java generated Bullet.read — rev-2 field order, TypeIO reader semantics. */
  read(read: Reads): void {
    const rev = read.s();
    if (rev !== Bullet.saveRevision) {
      throw new Error(`Unknown bullet revision ${rev} (expected ${Bullet.saveRevision})`);
    }

    this.collided.length = 0;
    const collidedCount = read.i();
    for (let i = 0; i < collidedCount; i++) this.collided.push(read.i());

    this.damage = read.f();
    this.data = readObject(read);
    this.fdata = read.f();
    this.lifetime = read.f();
    this.savedOwnerId = read.i();
    this.rotation = read.f();
    this.team = Team.get(read.b());
    this.time = read.f();

    const typeId = read.s();
    const type = content.get<BulletType>(ContentType.bullet, typeId);
    if (type == null) throw new Error(`Unknown bullet type id ${typeId} in save`);
    this.type = type;

    this.vel.x = read.f();
    this.vel.y = read.f();
    this.x = read.f();
    this.y = read.f();

    // HitboxComp transients — snap to the loaded position like a fresh spawn
    this.lastX = this.x;
    this.lastY = this.y;
    this.justSpawned = true;
  }
}

/**
 * Whether TypeIO.writeObject can represent this bullet `data` (anything else
 * would throw mid-write and kill the whole save). Unknown holders become null
 * on load — a documented, lossy-but-safe deviation.
 */
function isSavableBulletData(data: unknown): boolean {
  if (data == null) return true;
  const t = typeof data;
  if (t === 'number' || t === 'bigint' || t === 'string' || t === 'boolean') return true;
  if (data instanceof Content || data instanceof Team || data instanceof Point2 || data instanceof Vec2) return true;
  if (data instanceof Uint8Array) return true;
  if (Array.isArray(data)) return data.every(isSavableBulletData);
  return false;
}

// ---------------------------------------------------------------------------
// Bullets — content registry (mindustry.content.Bullets, v159.7)
// ---------------------------------------------------------------------------

/**
 * Special internal bullets (mindustry.content.Bullets). Since v7 the turret
 * ammo presets are inlined at the source; this class holds only the six
 * internal entries, registered in EXACT Java order:
 * placeholder, damageLightning, damageLightningGround, damageLightningAir,
 * fireball, spaceLiquid.
 * (The task contract's v6-era list — standardCopper, artilleryCopper,
 * flakScrap, laserLance, ... — no longer exists in v159.7 Bullets.java; those
 * bullets are defined inline by UnitTypes/Blocks and are constructed by
 * content/units.ts the same way.)
 */
export const Bullets = {
  placeholder: null as unknown as BasicBulletType,
  spaceLiquid: null as unknown as SpaceLiquidBulletType,
  damageLightning: null as unknown as BulletType,
  damageLightningGround: null as unknown as BulletType,
  damageLightningAir: null as unknown as BulletType,
  fireball: null as unknown as FireBulletType,

  load(): void {
    // not allowed in weapons - used only to prevent NullPointerExceptions
    this.placeholder = new BasicBulletType(2.5, 9, 'ohno');
    this.placeholder.width = 7;
    this.placeholder.height = 9;
    this.placeholder.lifetime = 60;
    this.placeholder.ammoMultiplier = 2;

    // lightning bullets need to be initialized first.
    this.damageLightning = new (class extends BulletType {})(0.0001, 0);
    this.damageLightning.lifetime = 10; // Fx.lightning.lifetime
    this.damageLightning.hitEffect = 'hitLancer';
    this.damageLightning.despawnEffect = 'none';
    this.damageLightning.status = StatusEffects.shocked;
    this.damageLightning.statusDuration = 10;
    this.damageLightning.hittable = false;
    this.damageLightning.lightColor = Color.white.cpy();

    // this is just a copy of the damage lightning bullet that doesn't damage air units
    this.damageLightningGround = this.damageLightning.copy();
    this.damageLightningGround.collidesAir = false;

    this.damageLightningAir = this.damageLightning.copy();
    this.damageLightningAir.collidesGround = false;
    this.damageLightningAir.collidesTiles = false;

    this.fireball = new FireBulletType(1, 4);
    this.fireball.hittable = false;

    this.spaceLiquid = new SpaceLiquidBulletType();
    this.spaceLiquid.knockback = 0.7;
    this.spaceLiquid.drag = 0.01;
  },
};

// ---------------------------------------------------------------------------
// Erekir 0.75× bullet rebalance — Java ErekirTechTree (L17-48)
// ---------------------------------------------------------------------------

/**
 * Java ErekirTechTree.rebalanceBullet (L19-23): multiply a bullet type's
 * damage by 0.75f, ONCE per bullet type (IntSet `balanced` guard). Java's
 * literal 0.75f is used here; content/techtree.ts exports the same value as
 * `ErekirRebalanceFactor` (imported circularly via units/research, so the
 * literal + comment is used instead — see W10-C2 report).
 */
const rebalancedBullets = new Set<BulletType>();

/** Java ErekirTechTree.rebalanceBullet. */
export function rebalanceBullet(bullet: BulletType | null): void {
  if (bullet == null || rebalancedBullets.has(bullet)) return;
  rebalancedBullets.add(bullet);
  bullet.damage *= 0.75;
}

/** Type of the lazily-imported content/units ErekirUnitType class. */
type ErekirUnitTypeClass = typeof ErekirUnitType;
/** Type of the lazily-imported turrets.ts AmmoData→BulletType converter. */
type BulletFromAmmoData = typeof bulletFromAmmoData;

/**
 * Java ErekirTechTree.rebalance() (L26-48), run from ErekirTechTree.load()
 * at content load: every ErekirUnitType weapon bullet, plus every Turret
 * whose requirements contain a NON-serpulo item (ItemTurret ammoTypes /
 * ContinuousLiquidTurret ammoTypes / ContinuousTurret shootType), gets
 * damage × 0.75 once per bullet type. NOTE: some Java content pre-compensates
 * this factor (e.g. Blocks.java breach carbide `325f/0.75f`) — without the
 * rebalance those deal 433 instead of 325.
 *
 * Applied at ClientLoadEvent (all content + tech tree initialized by then;
 * nothing shoots during boot, so the load-time mutation timing is equivalent).
 * The ErekirUnitType class + bulletFromAmmoData are passed in by the listener
 * because importing their modules statically here is a boot TDZ cycle (see
 * the import note at the top of this file).
 */
export function applyErekirRebalance(erekirClass: ErekirUnitTypeClass, bulletFrom: BulletFromAmmoData): void {
  // for(var unit : content.units().select(u -> u instanceof ErekirUnitType))
  for (const unit of content.byType(ContentType.unit)) {
    if (unit instanceof erekirClass) {
      for (const weapon of unit.weapons) {
        rebalanceBullet(weapon.bullet);
      }
    }
  }

  // for(var block : content.blocks()) if Turret && has non-serpulo requirement
  for (const block of content.byType(ContentType.block)) {
    const isRelevantTurret = block instanceof ItemTurretBlock ||
      block instanceof ContinuousLiquidTurretBlock || block instanceof ContinuousTurretBlock;
    if (!isRelevantTurret) continue;

    // Java: Structs.contains(block.requirements, i -> !Items.serpuloItems.contains(i.item))
    const hasErekirItem = block.requirements.some(
      (stack) => !Items.serpuloItems.includes(stack.item),
    );
    if (!hasErekirItem) continue;

    if (block instanceof ContinuousTurretBlock) {
      // Java: rebalanceBullet(cont.shootType) — PowerTurret shootType is NOT
      // rebalanced in Java; only the ContinuousTurret branch is.
      if (block.shootType != null) {
        rebalanceBullet(bulletFrom(block.shootType));
      }
    } else {
      // Java: for(var bullet : item.ammoTypes.values()) rebalanceBullet(bullet)
      // (ItemTurret + ContinuousLiquidTurret)
      for (const ammo of block.ammoTypes.values()) {
        rebalanceBullet(bulletFrom(ammo));
      }
    }
  }
}

// ErekirTechTree.load() calls rebalance() at tech-tree load; the port's boot
// sequence reaches ClientLoadEvent after initTechTree(), so this is the
// earliest shared hook where units + blocks + tech tree all exist. Both
// modules are long-evaluated by then, so the lazy import() resolves from the
// module cache (same lazy-load pattern as core/game.ts → game/logic).
Events.on(ClientLoadEvent, () => {
  void Promise.all([
    import('../content/units'),
    import('../world/blocks/turrets'),
  ])
    .then(([unitsMod, turretsMod]) => {
      applyErekirRebalance(unitsMod.ErekirUnitType, turretsMod.bulletFromAmmoData);
    })
    .catch(() => {
      // chunk load failure — rebalance simply doesn't apply this boot
    });
});
