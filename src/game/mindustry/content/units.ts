/**
 * UnitTypes — content registry + the content-side UnitType / Weapon classes.
 * Port of mindustry.content.UnitTypes.java (v159.7, c9686eb5) plus the content
 * definitions of mindustry/type/UnitType.java, type/Weapon.java,
 * entities/units/WeaponMount.java, entities/pattern/Shoot*.java,
 * type/unit/{Erekir,Tank,Missile,Neoplasm}UnitType.java,
 * type/weapons/{RepairBeam,PointDefense,Build}Weapon.java and the ability
 * data classes from entities/abilities/*.
 *
 * REGISTRATION ORDER IS SAVE-CRITICAL. In Java every `new UnitType(...)` (and
 * every inline `new BasicBulletType(...)` inside a weapon initializer)
 * self-registers as content in CONSTRUCTION order — including the anonymous
 * MissileUnitTypes ("anthicus-missile", "quell-missile", "disrupt-missile")
 * which become unit content right after their parents. This port reproduces
 * the construction order 1:1: the UnitType constructor calls content.handle(),
 * exactly like the BulletType constructor in entities/bullets.ts.
 *
 * Runtime wiring: entities/unit.ts imports `UnitType`/`WeaponMount` from this
 * file (type-only, erased — no import cycle) and duck-types the fields.
 * UnitType.create() instantiates the runtime Unit class from entities/unit.ts.
 *
 * SOURCES: content/UnitTypes.java (all 61 declared units in load() order +
 * 3 inline MissileUnitTypes = 64 unit content entries), type/UnitType.java
 * (fields + init()), type/Weapon.java (update/shoot/bullet logic),
 * entities/pattern/{ShootPattern,ShootSpread,ShootAlternate,ShootHelix}.java,
 * entities/units/WeaponMount.java, type/unit/*.java, type/weapons/*.java,
 * entities/abilities/*.java (data fields only).
 *
 * DEVIATIONS (documented):
 * - Java anonymous-class initializers `new X(){{ ... }}` are emulated with the
 *   `cfg(obj, init)` helper (same construction/registration order).
 * - Java's lexical name resolution quirk: assignments inside a BULLET
 *   initializer that name non-BulletType fields (Weapon.shootCone,
 *   Weapon.ejectEffect, Weapon.ignoreRotation, UnitType.aimDst, UnitType
 *   immunities...) target the ENCLOSING weapon/unit. Handled explicitly.
 * - Effects/sounds are NAME STRINGS (Java Fx and Sounds field names), matching
 *   the bullets.ts convention; the effects/audio waves resolve them. Anonymous
 *   inline Effects (MultiEffect/ExplosionEffect/WaveEffect/WrapEffect/custom
 *   lambdas) are mapped to their closest named Fx (see per-site comments).
 * - DrawPart progress visuals ARE ported (graphics/drawparts.ts): RegionPart /
 *   FlarePart / HoverPart / ShapePart data below + unitrenderer passes
 *   (Weapon.java draw() under/over passes, UnitType.java draw() L1558-1576).
 *   Legs/tentacles (UnitType.drawLegs) are still a later wave.
 * - Abilities are DATA classes (exact Java fields); their per-frame update()
 *   behavior lands with the entities/AI wave. update() is a no-op here.
 * - Weapon.findTarget currently returns enemy UNITS only (no building spatial
 *   index yet — the base Java version also targets buildings; RepairBeam and
 *   PointDefense overrides DO work on buildings/bullets respectively).
 * - UnitType.init() also mirrors weapons (doubling reload for mirrored pairs,
 *   otherSide wiring), computes range/maxRange/itemCapacity defaults etc. —
 *   run for every unit at the end of load() (Java content-init phase).
 *   BulletType.init() is run first so weapon ranges resolve.
 * - Java `controller`/`aiController` function fields are stored as name
 *   strings (aiControllerName); `defaultCommand` likewise.
 * - Movers (ShootHelix's moveRelative callback, BulletType.shootPattern) are
 *   omitted — the Mover system is not ported yet (turret-only anyway).
 * - The Erekir 0.75x bullet damage rebalance is NOT applied here: Java applies
 *   it in ErekirTechTree.load() (see ErekirRebalanceFactor in techtree.ts);
 *   the boot layer must apply it after content load.
 */
import { Color } from '../../arc/graphics/color';
import { Mathf, Rect, Vec2 } from '../../arc/util/math';
import { Time } from '../../arc/util/time';
import { content, ContentType, UnlockableContent } from '../core/content';
import { Env } from '../core/state';
import { Team } from '../core/teams';
import { Vars } from '../core/vars';
import type { Item, Liquid, StatusEffect } from '../type/types';
import { Items } from './items';
import { StatusEffects } from './statuses';
import { Liquids } from './liquids';
import { Unit } from '../entities/unit';
import { Predict } from '../entities/predict';
import {
  Pal, Bullets, BulletType, BasicBulletType, ArtilleryBulletType, FlakBulletType,
  LaserBulletType, ContinuousLaserBulletType, MissileBulletType, LaserBoltBulletType,
  BombBulletType, LiquidBulletType, SapBulletType, ShrapnelBulletType, RailBulletType,
  LightningBulletType, EmpBulletType, ExplosionBulletType,
} from '../entities/bullets';
import type { EffectName, SoundName, Bullet } from '../entities/bullets';
import { Angles2, Groups } from '../entities/groups';
import {
  RegionPart, FlarePart, HoverPart, ShapePart, PartMove,
  PartProgress, pp, arcAbsin, Interp,
} from '../graphics/drawparts';
import type { DrawPart } from '../graphics/drawparts';
import { world } from '../world/world';
import type { Building } from '../world/building';

// ---------------------------------------------------------------------------
// Local helpers
// ---------------------------------------------------------------------------

/** Java anonymous-class initializer emulation: run `init` on the fresh object. */
function cfg<T>(obj: T, init: (o: T) => void): T {
  init(obj);
  return obj;
}

function hexc(h: string): Color { return new Color().setHex(h); }

/**
 * bullets.ts declares the per-bullet lifecycle overrides (updateBullet) as
 * `protected` in Artillery/Flak subclasses while they are public in the base —
 * TS then considers those subclasses structurally incompatible with
 * BulletType. Runtime-wise they ARE BulletType subclasses; this performs the
 * (safe) widening for weapon/frag assignment sites.
 */
function bt(b: unknown): BulletType {
  return b as BulletType;
}

/** arc Mathf.lerpDelta. */
function lerpDelta(from: number, to: number, alpha: number): number {
  return Mathf.lerp(from, to, Mathf.clamp(1 - Math.pow(1 - alpha, Time.delta), 0, 1));
}

/** arc Mathf.range — random in [-amount, amount]. */
function rangeRand(amount: number): number {
  return amount * (Math.random() * 2 - 1);
}

/** arc Mathf.slope(fin) — 1 - |fin - 0.5|·2 (triangle around 0.5; Mathf.java L594).
 *  Used by the cleroi spine part data (UnitTypes.java L3257). */
function arcSlope(fin: number): number {
  return 1 - Math.abs(fin - 0.5) * 2;
}

/** arc Mathf.signs. */
const SIGNS = [-1, 1];

/** mindustry.graphics.Layer — numeric constants (draw sort keys). */
export const Layer = {
  scorch: 10,
  debris: 20,
  groundUnit: 60,
  legUnit: 75,
  flyingUnitLow: 90,
  bullet: 100,
  effect: 110,
  flyingUnit: 115,
};

/**
 * Concrete base bullet — Java's anonymous `new BulletType(){{ ... }}` instances
 * (BulletType itself is abstract in this port). Registers identically.
 */
export class PlainBulletType extends BulletType {}

/** mindustry.world.meta.BlockFlag names (targeting priority flags). */
export type BlockFlagName =
  | 'generator' | 'factory' | 'launchPad' | 'storage' | 'battery' | 'core'
  | 'reactor' | 'repair' | 'rally' | 'boulder' | 'resupplyPoint';

// ---------------------------------------------------------------------------
// Weapon-originated effect/sound/shake events (resolved by effects/audio waves)
// ---------------------------------------------------------------------------

export type WeaponEffectListener = (name: EffectName, x: number, y: number, rotation: number, color: Color | null) => void;
const weaponEffectListeners: WeaponEffectListener[] = [];
/** Subscribe to weapon muzzle/eject effects (Java ejectEffect.at / bullet.shootEffect.at). */
export function onWeaponEffect(cons: WeaponEffectListener): void { weaponEffectListeners.push(cons); }
function fireWeaponEffect(name: EffectName, x: number, y: number, rotation: number, color: Color | null): void {
  if (name === 'none') return;
  for (const l of weaponEffectListeners) l(name, x, y, rotation, color);
}

export type WeaponSoundListener = (name: SoundName, x: number, y: number, pitch: number, volume: number) => void;
const weaponSoundListeners: WeaponSoundListener[] = [];
/** Subscribe to weapon shoot/charge sounds (Java shootSound.at). */
export function onWeaponSound(cons: WeaponSoundListener): void { weaponSoundListeners.push(cons); }
function playWeaponSound(name: SoundName, x: number, y: number, pitch: number, volume: number): void {
  if (name === 'none' || name === 'unset') return;
  for (const l of weaponSoundListeners) l(name, x, y, pitch, volume);
}

export type WeaponShakeListener = (strength: number, x: number, y: number) => void;
const weaponShakeListeners: WeaponShakeListener[] = [];
/** Subscribe to weapon screen shake (Java Effect.shake). */
export function onWeaponShake(cons: WeaponShakeListener): void { weaponShakeListeners.push(cons); }
function fireWeaponShake(strength: number, x: number, y: number): void {
  if (strength <= 0) return;
  for (const l of weaponShakeListeners) l(strength, x, y);
}

// ---------------------------------------------------------------------------
// Abilities (mindustry.entities.abilities.* — DATA classes; behavior wave TODO)
// ---------------------------------------------------------------------------

/** Base ability. Java Ability.update(Unit) runs each frame — no-op here. */
export class Ability {
  /** Whether this ability shows its bars in the unit database. */
  display = true;
  update(_unit: Unit): void { /* entities/AI wave */ }
  init(_type: UnitType): void { /* entities/AI wave */ }
  displayBars(_unit: Unit): void { /* UI wave */ }
}

/** Periodically regenerates shields of allies in range. */
export class ShieldRegenFieldAbility extends Ability {
  amount = 1;
  max = 100;
  reload = 100;
  range = 60;
  applyEffect: EffectName = 'shieldApply';
  activeEffect: EffectName = 'shieldWave';
  sound: SoundName = 'shieldWave';
  soundVolume = 0.7;
  parentizeEffects = false;
  constructor(amount?: number, max?: number, reload?: number, range?: number) {
    super();
    if (amount !== undefined) this.amount = amount;
    if (max !== undefined) this.max = max;
    if (reload !== undefined) this.reload = reload;
    if (range !== undefined) this.range = range;
  }
}

/** Periodically heals allies in range. */
export class RepairFieldAbility extends Ability {
  amount = 1;
  reload = 100;
  range = 60;
  healPercent = 0;
  healEffect: EffectName = 'heal';
  activeEffect: EffectName = 'healWaveDynamic';
  sound: SoundName = 'healWave';
  soundVolume = 0.5;
  parentizeEffects = false;
  /** Multiplies healing to units of the same type by this amount. */
  sameTypeHealMult = 1;
  // Java: RepairFieldAbility.java L25-41 (v160.8) — smart-heal rework fields.
  /** Maximum number of units healed. -1 = unlimited. */
  maxTargets = -1;
  /** If true, this ability considers missing hp, target count, cooldowns etc. */
  smartHeal = false;
  /** Damaged-unit health % below which healing fires immediately. */
  smartHealPercent = 0;
  /** Multiplier on potential healing efficiency (high -> AoE, low -> single target). */
  smartHealStrength = 1;
  /** If no damaged unit has been hurt for this long, force healing. */
  smartDowntime = 60 * 8;
  /** How often to re-check for healing when a damaged unit is found. */
  smartInterval = 20;
  /** Random initial reload multiplier to desync healer timers once. <0 = off. */
  randDesync = -1;
  constructor(amount?: number, reload?: number, range?: number, healPercent?: number) {
    super();
    if (amount !== undefined) this.amount = amount;
    if (reload !== undefined) this.reload = reload;
    if (range !== undefined) this.range = range;
    if (healPercent !== undefined) this.healPercent = healPercent;
  }
}

/** Projects a force shield that absorbs damage. */
export class ForceFieldAbility extends Ability {
  radius = 60;
  regen = 0.1;
  max = 200;
  cooldown = 60 * 5;
  sides = 6;
  rotation = 0;
  breakEffect: EffectName = 'shieldBreak';
  breakSound: SoundName = 'shieldBreakBig';
  constructor(radius?: number, regen?: number, max?: number, cooldown?: number, sides?: number, rotation?: number) {
    super();
    if (radius !== undefined) this.radius = radius;
    if (regen !== undefined) this.regen = regen;
    if (max !== undefined) this.max = max;
    if (cooldown !== undefined) this.cooldown = cooldown;
    if (sides !== undefined) this.sides = sides;
    if (rotation !== undefined) this.rotation = rotation;
  }
}

/** Applies a status effect to allies in range periodically. */
export class StatusFieldAbility extends Ability {
  effect: StatusEffect | null = null;
  duration = 60;
  reload = 100;
  range = 20;
  onShoot = false;
  applyEffect: EffectName = 'none';
  activeEffect: EffectName = 'overdriveWave';
  effectX = 0;
  effectY = 0;
  parentizeEffects = false;
  effectSizeParam = true;
  color: Color = Pal.accent.cpy();
  constructor(effect?: StatusEffect, duration?: number, reload?: number, range?: number) {
    super();
    if (duration !== undefined) this.duration = duration;
    if (reload !== undefined) this.reload = reload;
    if (range !== undefined) this.range = range;
    if (effect !== undefined) this.effect = effect;
  }
}

/** Energy field: damages enemies / heals allies in range (aegires). */
export class EnergyFieldAbility extends Ability {
  damage = 1;
  reload = 100;
  range = 60;
  healEffect: EffectName = 'heal';
  hitEffect: EffectName = 'hitLaserBlast';
  damageEffect: EffectName = 'chainLightning';
  status: StatusEffect | null = StatusEffects.electrified;
  shootSound: SoundName = 'shootEnergyField';
  statusDuration = 60 * 6;
  x = 0;
  y = 0;
  healPercent = 0;
  sameTypeHealMult = 0;
  maxTargets = 12;
  constructor(damage?: number, reload?: number, range?: number) {
    super();
    if (damage !== undefined) this.damage = damage;
    if (reload !== undefined) this.reload = reload;
    if (range !== undefined) this.range = range;
  }
}

/** Suppresses enemy weapons/healing in a range (quell/disrupt/navanax). */
export class SuppressionFieldAbility extends Ability {
  reload = 60 * 1.5;
  maxDelay = 60 * 1.5;
  range = 200;
  orbRadius = 4.1;
  orbMidScl = 0.33;
  orbSinScl = 8;
  orbSinMag = 1;
  color: Color = Pal.suppress.cpy();
  layer = Layer.effect;
  x = 0;
  y = 0;
  particles = 15;
  particleSize = 4;
  particleLen = 7;
  rotateScl = 3;
  particleLife = 110;
  active = true;
  particleColor: Color = Pal.sap.cpy();
  effectColor: Color = Pal.sapBullet.cpy();
  applyParticleChance = 13;
}

/** Spawns particles while moving (visual — elude). */
export class MoveEffectAbility extends Ability {
  x = 0;
  y = 0;
  color: Color = Color.white.cpy();
  effect: EffectName = 'none';
  interval = 3;
  teamColor = false;
  rotation = 0;
  constructor(x?: number, y?: number, color?: Color, effect?: EffectName, interval?: number) {
    super();
    if (x !== undefined) this.x = x;
    if (y !== undefined) this.y = y;
    if (color !== undefined) this.color = color;
    if (effect !== undefined) this.effect = effect;
    if (interval !== undefined) this.interval = interval;
    this.display = false;
  }
}

/** Spawns units when the owner dies (latum -> renale). */
export class SpawnDeathAbility extends Ability {
  unit: UnitType | null = null;
  amount = 1;
  spread = 12;
  constructor(unit?: UnitType, amount?: number, spread?: number) {
    super();
    if (unit !== undefined) this.unit = unit;
    if (amount !== undefined) this.amount = amount;
    if (spread !== undefined) this.spread = spread;
  }
}

/** Frontal shield arc (tecta). */
export class ShieldArcAbility extends Ability {
  region = '';
  width = 6;
  radius = 1;
  angle = 65;
  regen = 0.02;
  cooldown = 60 * 8;
  max = 200;
  x = 0;
  y = 0;
  whenShooting = true;
  chanceDeflect = 0;
  display = true;
  /** If pushUnits is true, allow ground units to push air or air units to
   *  push ground (Java: ShieldArcAbility.java L160-162, v160.8 new field,
   *  default true; consumed by the pushUnits gate at L98). */
  pushDiffLayer = true;
}

/** Regenerates a % of max health per second (neoplasm units). */
export class RegenAbility extends Ability {
  /** % healed per tick (Java: amount per tick / percentAmount % per tick). */
  amount = 0;
  percentAmount = 0;
}

/** Explodes into a liquid puddle on death (neoplasm units). */
export class LiquidExplodeAbility extends Ability {
  liquid: Liquid | null = null;
  deathEffect: EffectName = 'none';
  unitDeathEffect: EffectName = 'none';
}

/** Consumes its liquid to heal (neoplasm units). */
export class LiquidRegenAbility extends Ability {
  liquid: Liquid | null = null;
  slurpEffect: EffectName = 'none';
  consumeEffect: EffectName = 'none';
  regenPerLiquid = 0.5;
}

// ---------------------------------------------------------------------------
// UnitEngine (mindustry.type.UnitType.UnitEngine)
// ---------------------------------------------------------------------------

/** A single thruster/engine definition. */
export class UnitEngine {
  constructor(public x = 0, public y = 0, public radius = 0, public rotation = 0) {}
  copy(): UnitEngine { return new UnitEngine(this.x, this.y, this.radius, this.rotation); }
}

// ---------------------------------------------------------------------------
// Shoot patterns (mindustry.entities.pattern.*)
// ---------------------------------------------------------------------------

export type BulletHandler = (x: number, y: number, rotation: number, delay: number) => void;

/** Handles different types of bullet patterns for shooting. */
export class ShootPattern {
  /** Amount of shots per "trigger pull". */
  shots = 1;
  /** Delay in ticks before first shot. */
  firstShotDelay = 0;
  /** Delay in ticks between shots. */
  shotDelay = 0;

  shoot(_totalShots: number, handler: BulletHandler, _barrelIncrementer?: () => void): void {
    for (let i = 0; i < this.shots; i++) {
      handler(0, 0, 0, this.firstShotDelay + this.shotDelay * i);
    }
  }

  /** Subclasses flip their sides (mirror). */
  flip(): void {}

  copy(): ShootPattern {
    const c = Object.create(Object.getPrototypeOf(this)) as ShootPattern;
    return Object.assign(c, this);
  }
}

/** Shoots bullets in an even spread. */
export class ShootSpread extends ShootPattern {
  spread = 5;
  constructor(shots?: number, spread?: number) {
    super();
    if (shots !== undefined) this.shots = shots;
    if (spread !== undefined) this.spread = spread;
  }
  override shoot(_totalShots: number, handler: BulletHandler): void {
    for (let i = 0; i < this.shots; i++) {
      const angleOffset = i * this.spread - (this.shots - 1) * this.spread / 2;
      handler(0, 0, angleOffset, this.firstShotDelay + this.shotDelay * i);
    }
  }
}

/** Shoots from alternating barrels in a horizontal row. */
export class ShootAlternate extends ShootPattern {
  barrels = 2;
  spread = 5;
  barrelOffset = 0;
  mirror = false;
  constructor(spread?: number) {
    super();
    if (spread !== undefined) this.spread = spread;
  }
  override flip(): void { this.mirror = !this.mirror; }
  override shoot(totalShots: number, handler: BulletHandler, barrelIncrementer?: () => void): void {
    for (let i = 0; i < this.shots; i++) {
      const index = ((totalShots + i + this.barrelOffset) % this.barrels) - (this.barrels - 1) / 2;
      // Java: index * spread * -Mathf.sign(mirror) — sign(mirror) = mirror ? 1 : -1
      handler(index * this.spread * (this.mirror ? -1 : 1), 0, 0, this.firstShotDelay + this.shotDelay * i);
      if (barrelIncrementer != null) barrelIncrementer();
    }
  }
}

/** Shoots in a helix (Mover-based sine motion omitted — visual/deviation). */
export class ShootHelix extends ShootPattern {
  scl = 2;
  mag = 1.5;
  offset = Math.PI * 1.25;
  constructor(scl?: number, mag?: number, offset?: number) {
    super();
    if (scl !== undefined) this.scl = scl;
    if (mag !== undefined) this.mag = mag;
    if (offset !== undefined) this.offset = offset;
  }
}

// ---------------------------------------------------------------------------
// WeaponMount (mindustry.entities.units.WeaponMount)
// ---------------------------------------------------------------------------

/** Runtime state of one weapon on a unit. */
export class WeaponMount {
  readonly weapon: Weapon;
  /** Reload in frames; 0 means ready to fire. */
  reload = 0;
  /** Rotation relative to the unit this mount is on. */
  rotation: number;
  /** Weapon recoil. */
  recoil = 0;
  /** Weapon barrel recoil. */
  recoils: number[] | null = null;
  /** Destination rotation. */
  targetRotation = 0;
  /** Current heat, 0 to 1. */
  heat = 0;
  /** Lerps to 1 when shooting, 0 when not. */
  warmup = 0;
  /** Whether the weapon is actively charging. */
  charging = false;
  /** Counts up to 1 when charging, 0 when not. */
  charge = 0;
  /** Lerps to reload time. */
  smoothReload = 0;
  /** Aiming position in world coordinates. */
  aimX = 0;
  aimY = 0;
  /** Whether to shoot right now. */
  shoot = false;
  /** Whether to allow any shooting effects. */
  allowShootEffects = true;
  /** Whether to rotate to face the target right now. */
  rotate = false;
  /** Extra state for alternating weapons. */
  side = false;
  /** Total bullets fired from this mount. */
  totalShots = 0;
  /** Counter for which barrel bullets have been fired from. */
  barrelCounter = 0;
  /** Last aim length of weapon (point lasers). */
  lastLength = 0;
  /** Current bullet for continuous weapons. */
  bullet: Bullet | null = null;
  /** Current target (autonomous weapons and AI). */
  target: Unit | Building | null = null;
  /** Retarget counter. */
  retarget = 0;

  constructor(weapon: Weapon) {
    this.weapon = weapon;
    this.rotation = weapon.baseRotation;
  }
}

/** RepairBeamWeapon mount state (Java RepairBeamWeapon.HealBeamMount). */
export class HealBeamMount extends WeaponMount {
  offset = new Vec2();
  lastEnd = new Vec2();
  strength = 0;
  effectTimer = 0;
}

// ---------------------------------------------------------------------------
// Weapon (mindustry.type.Weapon)
// ---------------------------------------------------------------------------

/** A weapon definition mounted on a unit. */
export class Weapon {
  /** Displayed weapon region (atlas name). */
  name: string;
  /** Bullet shot. */
  bullet: BulletType = Bullets.placeholder;
  /** Shell ejection effect. */
  ejectEffect: EffectName = 'none';
  /** Whether the weapon should appear in the stats of a unit. */
  display = true;
  /** Whether to create a flipped copy of this weapon on init. Default: true. */
  mirror = true;
  /** Whether to flip the weapon's sprite when rendering (internal). */
  flipSprite = false;
  /** Whether to shoot mirrored weapons one after another. */
  alternate = true;
  /** Whether to rotate toward the target independently of the unit. */
  rotate = false;
  /** Whether to show the sprite of the weapon in the database. */
  showStatSprite = true;
  /** Rotation at which this weapon starts at. */
  baseRotation = 0;
  /** Whether to draw the outline on top. */
  top = true;
  /** Whether to hold the bullet in place while firing. */
  continuous = false;
  /** Whether this weapon uses continuous fire without reloading. */
  alwaysContinuous = false;
  /** Speed at which the turret can change its bullet "aim" distance (point lasers). */
  aimChangeSpeed = Number.POSITIVE_INFINITY;
  /** Whether this weapon can be aimed manually by players. */
  controllable = true;
  /** Whether this weapon can be automatically aimed by the unit. */
  aiControllable = true;
  /** Whether this weapon is always shooting. */
  alwaysShooting = false;
  /** Whether to automatically target relevant units (only when controllable = false). */
  autoTarget = false;
  /** Whether to perform target trajectory prediction. */
  predictTarget = true;
  /** If true, this weapon is used for attack range calculations. */
  useAttackRange = true;
  /** Ticks to wait in-between targets. */
  targetInterval = 40;
  targetSwitchInterval = 70;
  /** Rotation speed of weapon when rotation is enabled, degrees/t. */
  rotateSpeed = 20;
  /** Weapon reload in frames. */
  reload = 1;
  /** Inaccuracy of degrees of each shot. */
  inaccuracy = 0;
  /** Intensity and duration of each shot's screen shake. */
  shake = 0;
  /** Visual weapon knockback. */
  recoil = 1.5;
  /** Number of additional counters for recoil. */
  recoils = -1;
  /** Time taken for weapon to return to starting position (uses reload by default). */
  recoilTime = -1;
  /** Power curve applied to visual recoil. */
  recoilPow = 1.8;
  /** Ticks to cool down the heat region. */
  cooldownTime = 20;
  /** Projectile/effect offsets from center of weapon. */
  shootX = 0;
  shootY = 3;
  /** Offsets of weapon position on unit. */
  x = 5;
  y = 0;
  /** Random spread on the X/Y axis. */
  xRand = 0;
  yRand = 0;
  /** Pattern used for bullets. */
  shoot: ShootPattern = new ShootPattern();
  /** Radius of shadow drawn under the weapon; <0 to disable. */
  shadow = -1;
  /** Fraction of velocity that is random. */
  velocityRnd = 0;
  /** Extra velocity that is added as a fraction. */
  extraVelocity = 0;
  /** Fraction of lifetime that is random (Java Weapon.lifeRnd, v160.8). */
  lifeRnd = 0;
  /** Extra lifetime that is added as a fraction (Java Weapon.extraLife, v160.8). */
  extraLife = 0;
  /** The half-radius of the cone in which shooting will start. */
  shootCone = 5;
  /** Cone in which the weapon can rotate relative to its mount. */
  rotationLimit = 361;
  /** Minimum weapon warmup before firing. */
  minWarmup = 0;
  /** Lerp speed for shoot warmup. */
  shootWarmupSpeed = 0.1;
  smoothReloadSpeed = 0.15;
  /** Whether shoot warmup is linear instead of a curve. */
  linearWarmup = false;
  /** Random sound pitch range. */
  soundPitchMin = 0.8;
  soundPitchMax = 1;
  /** Whether shooter rotation is ignored when shooting. */
  ignoreRotation = false;
  /** If true, this weapon cannot be used to attack targets. */
  noAttack = false;
  /** Min velocity required for this weapon to shoot. -1 disables the limit. */
  minShootVelocity = -1;
  /** Max velocity at which this weapon can shoot. -1 disables the limit (Java Weapon.maxShootVelocity, v160.8). */
  maxShootVelocity = -1;
  /** Whether shoot effects follow the unit. */
  parentizeEffects = false;
  /** Internal value used for alternation — do not change! */
  otherSide = -1;
  /** Draw Z offset relative to the default value. */
  layerOffset = 0;
  /** Sound looped when shooting. */
  activeSound: SoundName = 'none';
  activeSoundVolume = 1;
  /** Sound used for shooting. */
  shootSound: SoundName = 'shoot';
  /** Volume of the shoot sound. */
  shootSoundVolume = 1;
  /** Sound used when this weapon first fires (continuous only). */
  initialShootSound: SoundName = 'none';
  /** Sound used for weapons that have a delay. */
  chargeSound: SoundName = 'none';
  /** Heat region tint. */
  heatColor: Color = Pal.turretHeat.cpy();
  /** Status effect applied when shooting. */
  shootStatus: StatusEffect | null = StatusEffects.none;
  /** Type of weapon mount to be used. */
  mountType: (weapon: Weapon) => WeaponMount = (w) => new WeaponMount(w);
  /** Status effect duration when shot. */
  shootStatusDuration = 60 * 5;
  /** Whether this weapon should fire when its owner dies. */
  shootOnDeath = false;
  /** If not null, overrides the shoot effect when its owner dies. */
  shootOnDeathEffect: EffectName | null = null;
  /** Extra animated parts (Java Weapon.parts, Weapon.java L161; drawn by
   *  unitrenderer around the weapon sprite — Weapon.draw L232-244/L271-281). */
  parts: DrawPart[] = [];

  constructor(name = '') {
    this.name = name;
  }

  /** Java Weapon.dps. */
  dps(): number {
    return (this.bullet.estimateDPS() / this.reload) * this.shoot.shots * 60;
  }

  /** Java Weapon.shotsPerSec. */
  shotsPerSec(): number {
    return this.shoot.shots * 60 / this.reload;
  }

  /** Java Weapon.range. */
  range(): number {
    return this.bullet.range;
  }

  /** Java Weapon.copy (shallow clone; shoot pattern shared until flip()). */
  copy(): Weapon {
    const c = Object.create(Object.getPrototypeOf(this)) as Weapon;
    return Object.assign(c, this);
  }

  /** Java Weapon.init. */
  init(): void {
    if (this.alwaysContinuous) this.continuous = true;
    // Java: RepairBeamWeapon.init sets bullet.healPercent = fractionRepairSpeed.
    if (this instanceof RepairBeamWeapon) this.bullet.healPercent = this.fractionRepairSpeed;
  }

  /** Java Weapon.flip — mirror the weapon across the X axis. */
  flip(): void {
    this.x *= -1;
    this.shootX *= -1;
    this.baseRotation *= -1;
    this.flipSprite = !this.flipSprite;
    this.shoot = this.shoot.copy();
    this.shoot.flip();
  }

  /** Create the runtime mount for this weapon (Java mountType). */
  createMount(): WeaponMount {
    return this.mountType(this);
  }

  // -- targeting -------------------------------------------------------------

  /** Java Weapon.findTarget — closest enemy unit (building index: TODO world wave). */
  protected findTarget(unit: Unit, x: number, y: number, range: number, air: boolean, ground: boolean): Unit | Building | null {
    return Groups.unit.closestTarget(unit.team, x, y, range + Math.abs(this.shootY), (u) =>
      u.checkTarget(air, ground));
  }

  /** Java Weapon.checkTarget → Units.invalidateTarget (Units.java L151-157). */
  protected checkTarget(unit: Unit, target: Unit | Building | null, x: number, y: number, range: number): boolean {
    if (target == null) return true;
    // Units.invalidateTarget adds half the target's hitSize to the range;
    // Unit.hitSize is a FIELD, Building.hitSize() a METHOD — resolve both.
    const raw = target as unknown as { hitSize?: number | (() => number) };
    const sized = typeof raw.hitSize === 'function'
      ? (raw.hitSize as () => number).call(target)
      : typeof raw.hitSize === 'number' ? raw.hitSize : 0;
    if (!Angles2.within(x, y, target.x, target.y, range + Math.abs(this.shootY) + sized / 2)) return true;
    if (target.team === unit.team) return true;
    const u = target as Unit;
    if (u.mounts !== undefined && !u.isValid()) return true;
    if (u.mounts !== undefined && !u.targetable(unit.team)) return true;
    return false;
  }

  /** Java Weapon.bulletRotation. */
  protected bulletRotation(unit: Unit, mount: WeaponMount, bulletX: number, bulletY: number): number {
    return this.rotate
      ? unit.rotation + mount.rotation
      : Angles2.angle(bulletX, bulletY, mount.aimX, mount.aimY) +
        (unit.rotation - unit.angleTo(mount.aimX, mount.aimY)) + this.baseRotation;
  }

  // -- update (Java Weapon.update) --------------------------------------------

  update(unit: Unit, mount: WeaponMount): void {
    const can = unit.canShoot();
    const lastReload = mount.reload;
    mount.reload = Math.max(mount.reload - Time.delta * unit.reloadMultiplier, 0);
    mount.recoil = Mathf.approachDelta(mount.recoil, 0, unit.reloadMultiplier / this.recoilTime);
    if (this.recoils > 0) {
      if (mount.recoils == null) mount.recoils = new Array<number>(this.recoils).fill(0);
      for (let i = 0; i < this.recoils; i++) {
        mount.recoils[i] = Mathf.approachDelta(mount.recoils[i], 0, unit.reloadMultiplier / this.recoilTime);
      }
    }
    mount.smoothReload = lerpDelta(mount.smoothReload, mount.reload / this.reload, this.smoothReloadSpeed);
    mount.charge = mount.charging && this.shoot.firstShotDelay > 0
      ? Mathf.approachDelta(mount.charge, 1, 1 / this.shoot.firstShotDelay)
      : 0;

    const warmupTarget = (can && mount.shoot) || (this.continuous && mount.bullet != null) || mount.charging ? 1 : 0;
    if (this.linearWarmup) {
      mount.warmup = Mathf.approachDelta(mount.warmup, warmupTarget, this.shootWarmupSpeed);
    } else {
      mount.warmup = lerpDelta(mount.warmup, warmupTarget, this.shootWarmupSpeed);
    }

    const mountX = unit.x + Angles2.trnsx(unit.rotation - 90, this.x, this.y);
    const mountY = unit.y + Angles2.trnsy(unit.rotation - 90, this.x, this.y);

    // find a new target (autonomous weapons)
    if (!this.controllable && this.autoTarget) {
      mount.retarget -= Time.delta;
      if (mount.retarget <= 0) {
        mount.target = this.findTarget(unit, mountX, mountY, this.bullet.range, this.bullet.collidesAir, this.bullet.collidesGround);
        mount.retarget = mount.target == null ? this.targetInterval : this.targetSwitchInterval;
      }

      if (mount.target != null && this.checkTarget(unit, mount.target, mountX, mountY, this.bullet.range)) {
        mount.target = null;
      }

      let shoot = false;
      if (mount.target != null) {
        const t = mount.target;
        // Java Weapon.update: within(range + |shootY| + target.hitSize()/2).
        // Unit.hitSize is a FIELD here, Building.hitSize is a METHOD (and
        // RepairBeamWeapon targets buildings) — resolve both shapes bound
        // (W4-e targetHitSize pattern in entities/unit.ts); treating the
        // method as a field made the range NaN → weapons never shot buildings.
        const raw = t as unknown as { hitSize?: number | (() => number) };
        const sized = typeof raw.hitSize === 'function'
          ? (raw.hitSize as () => number).call(t)
          : typeof raw.hitSize === 'number' ? raw.hitSize : 0;
        shoot = Angles2.within(mountX, mountY, t.x, t.y, this.bullet.range + Math.abs(this.shootY) + sized / 2) && can;

        // Java Weapon.update L333-340: predictive aim with this weapon's own
        // bullet (predictTarget defaults true; no vanilla weapon disables it).
        if (this.predictTarget) {
          const to = Predict.interceptBullet(unit, t, this.bullet);
          mount.aimX = to.x;
          mount.aimY = to.y;
        } else {
          mount.aimX = t.x;
          mount.aimY = t.y;
        }
      }

      mount.shoot = shoot;
      mount.rotate = shoot;
    }

    // rotate if applicable
    if (this.rotate && (mount.rotate || mount.shoot) && can) {
      const axisX = unit.x + Angles2.trnsx(unit.rotation - 90, this.x, this.y);
      const axisY = unit.y + Angles2.trnsy(unit.rotation - 90, this.x, this.y);

      mount.targetRotation = Angles2.angle(axisX, axisY, mount.aimX, mount.aimY) - unit.rotation;
      mount.rotation = Angles2.moveToward(mount.rotation, mount.targetRotation, this.rotateSpeed * Time.delta);
      if (this.rotationLimit < 360) {
        const dst = Angles2.angleDist(mount.rotation, this.baseRotation);
        if (dst > this.rotationLimit / 2) {
          mount.rotation = Angles2.moveToward(mount.rotation, this.baseRotation, dst - this.rotationLimit / 2);
        }
      }
    } else if (!this.rotate) {
      mount.rotation = this.baseRotation;
      mount.targetRotation = Angles2.angle(unit.x, unit.y, mount.aimX, mount.aimY);
    }

    const weaponRotation = unit.rotation - 90 + (this.rotate ? mount.rotation : this.baseRotation);
    const bulletX = mountX + Angles2.trnsx(weaponRotation, this.shootX, this.shootY);
    const bulletY = mountY + Angles2.trnsy(weaponRotation, this.shootX, this.shootY);
    const shootAngle = this.bulletRotation(unit, mount, bulletX, bulletY);

    if (this.alwaysShooting) mount.shoot = true;

    // update continuous state
    if (this.continuous && mount.bullet != null) {
      const b = mount.bullet;
      if (!b.added || b.time >= b.lifetime || b.type !== this.bullet) {
        mount.bullet = null;
      } else {
        b.setRotation(weaponRotation + 90);
        b.set(bulletX, bulletY);
        mount.reload = this.reload;
        mount.recoil = 1;
        const rot = b.rotationValue() + 180;
        unit.vel.add(Angles2.trnsx(rot, b.type.recoil * Time.delta), Angles2.trnsy(rot, b.type.recoil * Time.delta));
        playWeaponSound(this.shootSound, bulletX, bulletY, 1, 1);

        // target length of laser (smoothed aim distance)
        const shootLength = Math.min(Angles2.dst(bulletX, bulletY, mount.aimX, mount.aimY), this.range());
        const curLength = Angles2.dst(bulletX, bulletY, b.aimX, b.aimY);
        const resultLength = Mathf.approachDelta(curLength, shootLength, this.aimChangeSpeed);
        mount.lastLength = resultLength;
        b.aimX = Angles2.trnsx(shootAngle, resultLength) + bulletX;
        b.aimY = Angles2.trnsy(shootAngle, resultLength) + bulletY;

        if (this.alwaysContinuous && mount.shoot) {
          b.time = b.lifetime * b.type.optimalLifeFract * mount.warmup;
          b.keepAlive = true;

          unit.apply(this.shootStatus, this.shootStatusDuration);
        }
      }
    } else {
      // heat decreases when not firing
      mount.heat = Math.max(mount.heat - Time.delta * unit.reloadMultiplier / this.cooldownTime, 0);
    }

    // flip weapon shoot side for alternating weapons
    const wasFlipped = mount.side;
    if (this.otherSide >= 0 && this.alternate && mount.side === this.flipSprite &&
      this.otherSide < unit.mounts.length && mount.reload <= this.reload / 2 && lastReload > this.reload / 2) {
      unit.mounts[this.otherSide].side = !unit.mounts[this.otherSide].side;
      mount.side = !mount.side;
    }

    // singleplayer delta-length approximation of unit velocity
    const velLen = unit.vel.len();

    // shoot if applicable
    if (mount.shoot &&
      can &&
      !(this.bullet.killShooter && mount.totalShots > 0) &&
      (!this.alternate || wasFlipped === this.flipSprite) &&
      mount.warmup >= this.minWarmup &&
      velLen >= this.minShootVelocity &&
      (mount.reload <= 0.0001 || (this.alwaysContinuous && mount.bullet == null)) &&
      (this.alwaysShooting || Angles2.withinAngle(this.rotate ? mount.rotation : unit.rotation + this.baseRotation, mount.targetRotation, this.shootCone))
    ) {
      this.shootWeapon(unit, mount, bulletX, bulletY, shootAngle);
      mount.reload = this.reload;
    }
  }

  // -- shooting (Java Weapon.shoot / bullet) -----------------------------------

  /**
   * Java Weapon.shoot(Unit, WeaponMount, x, y, rotation) — renamed: `shoot` is
   * the ShootPattern FIELD here (TS cannot have a field and method share a name).
   */
  protected shootWeapon(unit: Unit, mount: WeaponMount, shootX: number, shootY: number, rotation: number): void {
    unit.apply(this.shootStatus, this.shootStatusDuration);

    if (this.shoot.firstShotDelay > 0) {
      mount.charging = true;
      playWeaponSound(this.chargeSound, shootX, shootY, Mathf.random(this.soundPitchMin, this.soundPitchMax), 1);
      fireWeaponEffect(this.bullet.chargeEffect, shootX, shootY, rotation, this.bullet.hitColor);
    }

    this.shootPatternFire(mount, (xOffset, yOffset, angle, delay) => {
      // this is incremented immediately, as it is used for total bullet creation amount detection
      mount.totalShots++;
      const barrel = mount.barrelCounter;

      if (delay > 0) {
        Time.run(delay, () => {
          // hack: make sure the barrel is the same as what it was when the bullet was queued to fire
          const prev = mount.barrelCounter;
          mount.barrelCounter = barrel;
          this.spawnBullet(unit, mount, xOffset, yOffset, angle);
          mount.barrelCounter = prev;
        });
      } else {
        this.spawnBullet(unit, mount, xOffset, yOffset, angle);
      }
    }, () => mount.barrelCounter++);
  }

  /** Dispatch through the shoot pattern (kept separate for subclass overrides). */
  protected shootPatternFire(mount: WeaponMount, handler: BulletHandler, barrelIncrementer: () => void): void {
    this.shoot.shoot(mount.barrelCounter, handler, barrelIncrementer);
  }

  /** Java Weapon.bullet — spawn one bullet (renamed: `bullet` is a field). */
  protected spawnBullet(unit: Unit, mount: WeaponMount, xOffset: number, yOffset: number, angleOffset: number): void {
    if (!unit.added) return;

    mount.charging = false;
    const xSpread = rangeRand(this.xRand);
    const ySpread = rangeRand(this.yRand);
    const weaponRotation = unit.rotation - 90 + (this.rotate ? mount.rotation : this.baseRotation);
    const mountX = unit.x + Angles2.trnsx(unit.rotation - 90, this.x, this.y);
    const mountY = unit.y + Angles2.trnsy(unit.rotation - 90, this.x, this.y);
    const bulletX = mountX + Angles2.trnsx(weaponRotation, this.shootX + xOffset + xSpread, this.shootY + yOffset + ySpread);
    const bulletY = mountY + Angles2.trnsy(weaponRotation, this.shootX + xOffset + xSpread, this.shootY + yOffset + ySpread);
    const shootAngle = this.bulletRotation(unit, mount, bulletX, bulletY) + angleOffset;
    const lifeScl = this.bullet.scaleLife
      ? Mathf.clamp(Angles2.dst(bulletX, bulletY, mount.aimX, mount.aimY) / this.bullet.range, 0, 1)
      : 1;
    const angle = shootAngle + rangeRand(this.inaccuracy + this.bullet.inaccuracy);

    // (MissileAI shooter passthrough: missiles pass their own shooter down — TODO AI wave)
    mount.bullet = this.bullet.createFull(
      unit, unit, unit.team, bulletX, bulletY, angle, -1,
      (1 - this.velocityRnd) + Math.random() * this.velocityRnd + this.extraVelocity,
      lifeScl, null, mount.aimX, mount.aimY, mount.target as Unit | Building | null,
    );
    this.handleBullet(unit, mount, mount.bullet);

    if (!this.continuous) {
      playWeaponSound(this.shootSound, bulletX, bulletY, Mathf.random(this.soundPitchMin, this.soundPitchMax), this.shootSoundVolume);
    } else {
      playWeaponSound(this.initialShootSound, bulletX, bulletY, Mathf.random(this.soundPitchMin, this.soundPitchMax), this.shootSoundVolume);
    }

    if (mount.allowShootEffects) {
      fireWeaponEffect(this.ejectEffect, mountX, mountY, angle * Math.sign(this.x), null);
      fireWeaponEffect(this.bullet.shootEffect, bulletX, bulletY, angle, this.bullet.hitColor);
      fireWeaponEffect(this.bullet.smokeEffect, bulletX, bulletY, angle, this.bullet.hitColor);
    }

    unit.vel.add(Angles2.trnsx(shootAngle + 180, this.bullet.recoil), Angles2.trnsy(shootAngle + 180, this.bullet.recoil));
    fireWeaponShake(this.shake, bulletX, bulletY);
    mount.recoil = 1;
    if (this.recoils > 0 && mount.recoils != null) {
      mount.recoils[mount.barrelCounter % this.recoils] = 1;
    }
    mount.heat = 1;
  }

  /** Java Weapon.handleBullet — continuous aim length tracking. */
  protected handleBullet(unit: Unit, mount: WeaponMount, bullet: Bullet | null): void {
    if (this.continuous && bullet != null) {
      const weaponRotation = unit.rotation - 90 + (this.rotate ? mount.rotation : this.baseRotation);
      const mountX = unit.x + Angles2.trnsx(unit.rotation - 90, this.x, this.y);
      const mountY = unit.y + Angles2.trnsy(unit.rotation - 90, this.x, this.y);
      const bulletX = mountX + Angles2.trnsx(weaponRotation, this.shootX, this.shootY);
      const bulletY = mountY + Angles2.trnsy(weaponRotation, this.shootX, this.shootY);
      // make sure the length updates to the last set value
      const rot = this.bulletRotation(unit, mount, bulletX, bulletY);
      bullet.aimX = Angles2.trnsx(rot, this.shootY + mount.lastLength) + bulletX;
      bullet.aimY = Angles2.trnsy(rot, this.shootY + mount.lastLength) + bulletY;
    }
  }
}

// ---------------------------------------------------------------------------
// Weapon subclasses (mindustry.type.weapons.*)
// ---------------------------------------------------------------------------

/**
 * Repair beam weapon: auto-targets (or is aimed at) damaged ally buildings
 * and units and heals them. Requires a bullet with positive maxRange.
 */
export class RepairBeamWeapon extends Weapon {
  targetBuildings = false;
  targetUnits = true;
  repairSpeed = 0.3;
  fractionRepairSpeed = 0;
  beamWidth = 1;
  pulseRadius = 6;
  pulseStroke = 2;
  widthSinMag = 0;
  widthSinScl = 4;
  recentDamageMultiplier = 0.1;
  laserColor: Color = hexc('98ffa9');
  laserTopColor: Color = Color.white.cpy();
  healColor: Color = Pal.heal.cpy();
  healEffect: EffectName = 'healBlockFull';

  constructor(name = '') {
    super(name);
    // must be >0 to prevent various bugs
    this.reload = 1;
    this.predictTarget = false;
    this.autoTarget = true;
    this.controllable = false;
    this.rotate = true;
    this.mountType = (w) => new HealBeamMount(w);
    this.recoil = 0;
    this.noAttack = true;
    this.useAttackRange = false;
    this.activeSound = 'beamHeal';
  }

  /** Java RepairBeamWeapon.findTarget — damaged ally unit, else damaged ally building. */
  protected override findTarget(unit: Unit, x: number, y: number, range: number): Unit | Building | null {
    let out: Unit | Building | null = null;
    if (this.targetUnits) {
      out = Groups.unit.closest(unit.team, x, y, range, (u) => u !== unit && u.damaged());
    }
    if (out != null || !this.targetBuildings) return out;
    // closest damaged ally building (linear scan — building index: world wave)
    let best: Building | null = null;
    let bestDist = Infinity;
    for (const b of world.builds()) {
      if (b.team !== unit.team || !b.damaged() || b.dead) continue;
      const d = Angles2.dist2(x, y, b.x, b.y);
      if (d < bestDist && d <= (range + b.hitSize() / 2) * (range + b.hitSize() / 2)) {
        bestDist = d;
        best = b;
      }
    }
    return best;
  }

  protected override checkTarget(unit: Unit, target: Unit | Building | null, _x: number, _y: number, range: number): boolean {
    if (target == null) return true;
    if (!Angles2.within(unit.x, unit.y, target.x, target.y, range + unit.hitSize / 2)) return true;
    if (target.team !== unit.team) return true;
    const u = target as Unit;
    if (u.mounts !== undefined) return !(u.damaged() && u.isValid());
    return !((target as Building).damaged() && !(target as Building).dead);
  }

  protected override shootWeapon(): void {
    // does nothing, shooting is handled in update()
  }

  override update(unit: Unit, mount: WeaponMount): void {
    super.update(unit, mount);

    const heal = mount as HealBeamMount;
    const canShoot = mount.shoot;

    heal.strength = lerpDelta(heal.strength, (this.autoTarget ? mount.target : canShoot) ? 1 : 0, 0.2);

    // create heal effect periodically
    if (canShoot && mount.target != null) {
      const t = mount.target;
      if (t.team === unit.team) {
        heal.effectTimer += Time.delta;
        if (heal.effectTimer >= this.reload) {
          fireWeaponEffect(this.healEffect, t.x, t.y, 0, this.healColor);
          heal.effectTimer = 0;
        }

        // heal the target
        const isBuilding = (t as Unit).mounts === undefined;
        const maxHealth = isBuilding ? (t as Building).maxHealth : (t as Unit).maxHealth;
        const baseAmount = this.repairSpeed * heal.strength * Time.delta +
          this.fractionRepairSpeed * heal.strength * Time.delta * maxHealth / 100;
        if (isBuilding) {
          (t as Building).heal(baseAmount * this.recentDamageMultiplier);
        } else {
          (t as Unit).heal(baseAmount * this.recentDamageMultiplier);
        }
      }
    }
  }
}

/** Point defense: autonomously targets and destroys enemy bullets. */
export class PointDefenseWeapon extends Weapon {
  color: Color = Color.white.cpy();
  beamEffect: EffectName = 'pointBeam';

  constructor(name = '') {
    super(name);
    this.predictTarget = false;
    this.autoTarget = true;
    this.controllable = false;
    this.rotate = true;
    this.useAttackRange = false;
    this.targetInterval = 10;
  }

  protected override findTarget(unit: Unit, x: number, y: number, range: number): Unit | Building | null {
    // closest enemy bullet (Java: Groups.bullet.intersect(...).min(...))
    let best: Bullet | null = null;
    let bestDist = Infinity;
    for (const b of Groups.bullet.all) {
      if (b.team === unit.team || b.dead || !b.type.hittable) continue;
      const d = Angles2.dist2(x, y, b.x, b.y);
      if (d <= range * range && d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    return best as unknown as Unit | Building | null;
  }

  protected override checkTarget(unit: Unit, target: Unit | Building | null, _x: number, _y: number, range: number): boolean {
    const b = target as unknown as Bullet | null;
    return !(b != null && Angles2.within(unit.x, unit.y, b.x, b.y, range) && b.team !== unit.team && b.type != null && b.type.hittable);
  }

  protected override shootWeapon(unit: Unit, mount: WeaponMount, shootX: number, shootY: number, rotation: number): void {
    const target = mount.target as unknown as Bullet | null;
    if (target == null) return;

    const bulletDamage = this.bullet.damage * unit.damageMultiplier * 1 /* rules.unitDamage: state wave */;
    if (target.damage > bulletDamage) {
      target.damage -= bulletDamage;
    } else {
      target.remove();
    }

    fireWeaponEffect(this.beamEffect, shootX, shootY, rotation, this.color);
    fireWeaponEffect(this.bullet.shootEffect, shootX, shootY, rotation, this.color);
    fireWeaponEffect(this.bullet.hitEffect, target.x, target.y, 0, this.color);
    playWeaponSound(this.shootSound, shootX, shootY, Mathf.random(0.9, 1.1), 1);
    mount.recoil = 1;
    mount.heat = 1;
  }
}

/** Purely visual turret for build beams; does not shoot anything. */
export class BuildWeapon extends Weapon {
  constructor(name = '') {
    super(name);
    this.rotate = true;
    this.noAttack = true;
    this.predictTarget = false;
    this.display = false;
    this.bullet = new PlainBulletType(); // registers a bullet content entry (Java does too)
    this.useAttackRange = false;
  }

  override update(unit: Unit, mount: WeaponMount): void {
    mount.shoot = false;
    mount.rotate = true;

    // W17-A6: Java BuildWeapon.java L36-44 — always aim at the build plan
    // (unit.activelyBuilding() → unit.buildPlan().drawx/drawy); only when not
    // building does the turret aim for the front (muzzle position ahead).
    if (unit.activelyBuilding()) {
      const plan = unit.buildPlan();
      if (plan !== null) {
        mount.aimX = plan.drawx;
        mount.aimY = plan.drawy;
        super.update(unit, mount);
        return;
      }
    }
    // aim for front (Java L41-43)
    const weaponRotation = unit.rotation - 90 + this.baseRotation;
    mount.aimX = unit.x + Angles2.trnsx(unit.rotation - 90, this.x, this.y) + Angles2.trnsx(weaponRotation, this.shootX, this.shootY);
    mount.aimY = unit.y + Angles2.trnsy(unit.rotation - 90, this.x, this.y) + Angles2.trnsy(weaponRotation, this.shootX, this.shootY);

    super.update(unit, mount);
  }
}

// ---------------------------------------------------------------------------
// UnitType (mindustry.type.UnitType)
// ---------------------------------------------------------------------------

/**
 * Unit content type. Every field of the Java class that UnitTypes.java touches
 * is ported; rendering-only fields (TextureRegions, DrawParts, draw methods)
 * are omitted (renderer wave). The constructor self-registers as content,
 * exactly like Java's Content constructor.
 */
export class UnitType extends UnlockableContent {
  // environment
  /** Environmental flags that are *all* required. 0 = any. */
  envRequired = 0;
  /** Environment flags this unit can function in. */
  envEnabled: number = Env.terrestrial;
  /** Environment flags this unit cannot function in. */
  envDisabled: number = Env.scorching;

  // movement stats
  /** Movement speed (world units/t). */
  speed = 1.1;
  /** Multiplier for speed when boosting. */
  boostMultiplier = 1;
  /** How affected this unit is by terrain. */
  floorMultiplier = 1;
  /** Body rotation speed in degrees/t. */
  rotateSpeed = 5;
  /** Mech base rotation speed in degrees/t. */
  baseRotateSpeed = 5;
  /** Movement drag as fraction. */
  drag = 0.3;
  /** Acceleration as fraction of speed. */
  accel = 0.5;
  /** Size of one side of the hitbox square. */
  hitSize = 6;
  /** Shake on unit death. */
  deathShake = -1;
  /** Shake on each step for leg/mech units. */
  stepShake = -1;
  /** Ripple/dust size for legged units. */
  rippleScale = 1;
  /** Boosting rise speed as fraction. */
  riseSpeed = 0.08;
  /** Boosting descent speed as fraction. */
  descentSpeed = 0.08;
  /** How fast this unit falls upon death. */
  fallSpeed = 0.018;
  /** Ticks to accelerate to full speed (missiles). */
  missileAccelTime = 0;
  /** Raw health amount. */
  health = 200;
  /** Incoming damage reduced by this amount. */
  armor = 0;
  /** Minimum range of any weapon. */
  range = -1;
  /** Maximum range of any weapon. */
  maxRange = -1;
  /** Range at which this unit can mine ores. */
  mineRange = 70;
  /** Range at which this unit can build. */
  buildRange = Vars.buildingRange;
  /** Radius for circleTarget. */
  circleTargetRadius = 80;
  /** Crash damage multiplier for flying units. */
  crashDamageMultiplier = 1;
  /** Wreck health multiplier. */
  wreckHealthMultiplier = 0.25;
  /** Rough DPS estimate; initialized in init(). */
  dpsEstimate = -1;
  /** Graphics clipping size; <0 = automatic. */
  clipSize = -1;
  /** Drowning speed multiplier (higher = slower). */
  drownTimeMultiplier = 1;
  /** Strafing movement penalty. */
  strafePenalty = 0.5;
  /** Tech tree research cost multiplier. */
  researchCostMultiplier = 50;
  /** Multiplier for knockback this unit receives (Java UnitType.knockbackMultiplier, v160.8). */
  knockbackMultiplier = 1;
  /** Ground unit draw layer. */
  groundLayer = Layer.groundUnit;
  /** Flying unit draw layer; <0 for default. */
  flyingLayer = -1;
  /** Payload capacity in world units^2. */
  payloadCapacity = 8;
  /** Building speed multiplier; <0 to disable. */
  buildSpeed = -1;
  /** Minimum distance weapons can target from center. */
  aimDst = -1;
  /** Visual offset of the build beam. */
  buildBeamOffset = 3.8;
  /** Visual offset of the mining beam. Defaults to half hitSize. */
  mineBeamOffset = Number.NEGATIVE_INFINITY;
  /** Targeting priority. */
  targetPriority = 0;
  /** Shadow elevation for ground units. */
  shadowElevation = -1;
  shadowElevationScl = 1;
  /** Backwards engine offset from center. */
  engineOffset = 5;
  /** Main engine radius. */
  engineSize = 2.5;
  /** Layer of all engines (<0 for default). */
  engineLayer = -1;
  /** Visual backwards offset of items on unit. */
  itemOffsetY = 3;
  /** Radius of light emitted; <0 for default. */
  lightRadius = -1;
  lightOpacity = 0.6;
  softShadowScl = 1;
  /** Fog view radius in tiles; <0 = automatic. */
  fogRadius = -1;
  /** Horizontal offset of wave trail (naval). */
  waveTrailX = 4;
  waveTrailY = -3;
  /** Width of all trails. */
  trailScl = 1;

  // flags
  isEnemy = true;
  flying = false;
  wobble = true;
  targetAir = true;
  targetGround = true;
  faceTarget = true;
  circleTarget = false;
  autoDropBombs = false;
  targetBuildingsMobile = true;
  canBoost = false;
  boostWhenBuilding = true;
  boostWhenMining = true;
  logicControllable = true;
  playerControllable = true;
  controlSelectGlobal = true;
  allowedInPayloads = true;
  hittable = true;
  killable = true;
  targetable = true;
  vulnerableWithPayloads = false;
  pickupUnits = true;
  physics = true;
  canDrown = true;
  useUnitCap = true;
  coreUnitDock = false;
  createWreck = true;
  createScorch = true;
  lowAltitude = false;
  rotateToBuilding = true;
  allowLegStep = false;
  legPhysicsLayer = true;
  hovering = false;
  omniMovement = true;
  rotateMoveFirst = false;
  healFlash = true;
  canHeal = false;
  singleTarget = false;
  forceMultiTarget = false;
  canAttack = true;
  hidden = false;
  internal = false;
  internalGenerateSprites = false;
  bounded = true;
  /** Set by init() for naval units. */
  naval = false;
  autoFindTarget = true;
  targetUnderBlocks = true;
  alwaysShootWhenMoving = false;
  hoverable = true;
  alwaysCreateOutline = false;
  generateFullIcon = true;
  squareShape = false;
  drawBuildBeam = true;
  drawMineBeam = true;
  drawCell = true;
  drawItems = true;
  drawShields = true;
  drawBody = true;
  drawSoftShadow = true;
  drawMinimap = true;
  /** Whether this type is a MissileUnitType (TimedKillc). */
  isMissile = false;

  /** Default AI controller (name of the Java ai/types class). */
  aiControllerName: 'ground' | 'flying' | 'suicide' | 'defender' | 'flyingFollow' | 'hug' | 'cargo' | 'assembler' | 'missile' | 'no' = 'ground';
  /** Command assigned on creation (name of the UnitCommand). */
  defaultCommand: string | null = null;

  /** Ability list (data classes; behavior in the entities/AI wave). */
  abilities: Ability[] = [];
  /** All weapons this unit will shoot with (mirrored copies added in init()). */
  weapons: Weapon[] = [];
  /** Status effects that cannot be applied to this unit. */
  immunities = new Set<StatusEffect>();

  // visuals (data only)
  healColor: Color = Pal.heal.cpy();
  lightColor: Color = Pal.powerLight.cpy();
  shieldColor: Color | null = null;
  deathSound: SoundName = 'unset';
  deathSoundVolume = 1;
  wreckSound: SoundName = 'unset';
  wreckSoundVolume = 1;
  loopSound: SoundName = 'none';
  loopSoundVolume = 0.5;
  stepSound: SoundName = 'mechStepSmall';
  stepSoundVolume = 0.5;
  stepSoundPitch = 1;
  stepSoundPitchRange = 0.1;
  tankMoveSound: SoundName = 'tankMove';
  moveSound: SoundName = 'none';
  moveSoundVolume = 1;
  moveSoundPitchMin = 1;
  moveSoundPitchMax = 1;
  tankMoveVolume = 0.5;
  fallEffect: EffectName = 'fallSmoke';
  fallEngineEffect: EffectName = 'fallSmoke';
  deathExplosionEffect: EffectName = 'dynamicExplosion';
  treadEffect: EffectName | null = null;
  /** Extra (usually animated) visual parts (Java UnitType.parts, UnitType.java
   *  L335; drawn at the end of UnitType.draw L1558-1576 by unitrenderer). */
  parts: DrawPart[] = [];
  /** List of engines / thrusters. */
  engines: UnitEngine[] = [];
  /** If false, thrusters display at normal size regardless of elevation. */
  useEngineElevation = true;
  engineColor: Color | null = null;
  engineColorInner: Color = Color.white.cpy();
  /** Length of engine trail (flying) or wave trail (naval). */
  trailLength = 0;
  trailColor: Color | null = null;

  // pathfinding (IDs for the pathfinder wave)
  flowfieldPathType = -1;
  pathCostId = 0;

  /** Flags to target based on priority (null = closest target fallback). */
  targetFlags: (BlockFlagName | null)[] = [null];

  allowChangeCommands = true;
  commands: string[] = [];
  stances: string[] = [];

  outlineColor: Color = Pal.darkerMetal.cpy();
  outlineRadius = 3;
  outlines = true;

  /** Amount of items this unit can carry; <0 to determine from hitSize. */
  itemCapacity = -1;
  /** @deprecated kept for turret compatibility queries. */
  ammoCapacity = 1;

  /** Max hardness of ore this unit can mine (<0 to disable). */
  mineTier = -1;
  /** Mining speed in weird arbitrary units. */
  mineSpeed = 1;
  /** Whether this unit can mine ores from floors/walls. */
  mineWalls = false;
  mineFloor = true;
  mineHardnessScaling = true;
  mineSound: SoundName = 'loopMineBeam';
  mineSoundVolume = 0.6;
  /** Target items to mine (MinerAI). */
  mineItems: Item[] = [Items.copper, Items.lead, Items.titanium, Items.thorium];

  // LEG UNITS
  legCount = 4;
  legGroupSize = 2;
  legLength = 10;
  legSpeed = 0.1;
  legForwardScl = 1;
  legBaseOffset = 0;
  legMoveSpace = 1;
  legExtension = 0;
  legPairOffset = 0;
  legLengthScl = 1;
  legStraightLength = 1;
  legMaxLength = 1.75;
  legMinLength = 0;
  legSplashDamage = 0;
  legSplashRange = 5;
  baseLegStraightness = 0;
  legStraightness = 0;
  legBaseUnder = false;
  lockLegBase = false;
  legContinuousMove = false;
  flipBackLegs = true;
  flipLegSide = false;
  emitWalkSound = true;
  emitWalkEffect = true;

  // MECH UNITS
  mechLandShake = 0;
  mechSideSway = 0.54;
  mechFrontSway = 0.1;
  mechStride = -1;
  mechStepParticles = false;
  mechLegColor: Color = Pal.darkMetal.cpy();

  // TANK UNITS
  /** Treads as rectangles in IMAGE coordinates, mirrored. */
  treadRects: Rect[] = [];
  treadFrames = 18;
  treadPullOffset = 0;
  crushFragile = false;

  // SEGMENTED / CRAWL UNITS
  segments = 0;
  segmentUnits = 1;
  segmentUnit: UnitType | null = null;
  segmentEndUnit: UnitType | null = null;
  segmentLayerOrder = true;
  segmentMag = 2;
  segmentScl = 4;
  segmentPhase = 5;
  segmentRotSpeed = 1;
  segmentMaxRot = 30;
  segmentSpacing = -1;
  segmentRotationRange = 80;
  crawlSlowdown = 0.5;
  /** Damage dealt to blocks under this tank/crawler every frame. */
  crushDamage = 0;
  crawlSlowdownFrac = 0.55;

  // MISSILE UNITS
  /** Lifetime of this missile. */
  lifetime = 60 * 5;
  /** Ticks before this missile starts homing. */
  homingDelay = 10;

  // misc (W2-H convention: alwaysUnlocked lives on subclasses until hoisted)
  alwaysUnlocked = false;

  /**
   * Java @EntityDef component markers for this unit ('Mechc', 'Legsc',
   * 'WaterMovec', 'Payloadc', 'Tankc', 'Crawlc', 'ElevationMovec',
   * 'BlockUnitc', 'BuildingTetherc', 'TimedKillc'). Used by init() to derive
   * naval/allowLegStep and by the AI/renderer waves.
   */
  entityComponents: string[] = [];

  /** init() ran (content-init phase guard). */
  private initialized = false;

  constructor(name: string) {
    super(ContentType.unit, name);
    // Java Content ctor: every content self-registers in construction order.
    content.handle(this);
  }

  get contentType(): ContentType { return ContentType.unit; }

  /** Database icon region (Java generated `unit-<name>-full` sprites). */
  icon(): string { return `unit-${this.name}-full`; }

  /** Whether this unit supports a specific environment (Java supportsEnv). */
  supportsEnv(env: number): boolean {
    return (this.envEnabled & env) !== 0 && (this.envDisabled & env) === 0 &&
      (this.envRequired === 0 || (this.envRequired & env) === this.envRequired);
  }

  hasWeapons(): boolean { return this.weapons.length > 0; }

  /** Java UnitType.create — construct a runtime unit of this type. */
  create(team: Team): Unit {
    const unit = new RuntimeUnit(this, team);
    unit.elevation = this.flying ? 1 : 0;
    unit.heal();
    return unit;
  }

  /** Java UnitType.spawn — create and add a unit to the world. */
  spawn(team: Team, x: number, y: number, rotation = 0): Unit {
    const unit = this.create(team);
    unit.rotation = rotation;
    unit.x = x;
    unit.y = y;
    unit.add();
    return unit;
  }

  /** Java UnitType.estimateDps. */
  estimateDps(): number {
    if (this.dpsEstimate < 0) {
      let sum = 0;
      for (const w of this.weapons) sum += w.dps();
      this.dpsEstimate = sum;
      // suicide enemy: scale down DPS to be insignificant
      if (this.weapons.some((w) => w.bullet.killShooter)) this.dpsEstimate /= 15;
    }
    return this.dpsEstimate;
  }

  /** Java UnitType.setEnginesMirror. */
  setEnginesMirror(...array: UnitEngine[]): void {
    for (const base of array) {
      this.engines.push(base);
      const engine = base.copy();
      engine.x *= -1;
      engine.rotation = 180 - engine.rotation;
      if (engine.rotation < 0) engine.rotation += 360;
      this.engines.push(engine);
    }
  }

  /**
   * Java UnitType.init — derived stats + weapon mirroring. Runs in the
   * content-init phase (called for every unit at the end of UnitTypes.load()).
   */
  init(): void {
    if (this.initialized) return;
    this.initialized = true;

    // component-derived flags (Java: example instanceof ...)
    const comps = this.entityComponents;
    const isWater = comps.includes('WaterMovec');
    this.allowLegStep = comps.includes('Legsc') || comps.includes('Crawlc');

    // water preset
    if (isWater) {
      this.naval = true;
      this.canDrown = false;
      this.emitWalkSound = false;
      this.omniMovement = false;
      this.immunities.add(StatusEffects.wet);
      if (this.shadowElevation < 0) this.shadowElevation = 0.11;
    }

    if (this.flying) this.envEnabled |= Env.space;

    if (this.deathSound === 'unset') {
      this.deathSound = this.hitSize < 12 ? 'unitExplode1' : this.hitSize < 22 ? 'unitExplode2' : 'unitExplode3';
    }
    if (this.wreckSound === 'unset') {
      this.wreckSound = this.hitSize >= 22 ? 'wreckFallBig' : 'wreckFall';
    }

    if (this.lightRadius === -1) this.lightRadius = Math.max(60, this.hitSize * 2.3);
    this.clipSize = Math.max(this.clipSize, this.lightRadius * 1.1);
    this.singleTarget = this.singleTarget || (this.weapons.length <= 1 && !this.forceMultiTarget);

    if (this.itemCapacity < 0) {
      // Java: max(Mathf.round((int)(hitSize*4f), 10), 10) — round = floor to step
      this.itemCapacity = Math.max(Math.floor((this.hitSize * 4) / 10) * 10, 10);
    }

    // assume slight range margin
    const margin = 4;

    if (this.range < 0) {
      this.range = Number.MAX_VALUE;
      for (const weapon of this.weapons) {
        if (!weapon.useAttackRange) continue;
        this.range = Math.min(this.range, weapon.range() - margin);
        this.maxRange = Math.max(this.maxRange, weapon.range() - margin);
      }
    }

    if (this.maxRange < 0) {
      this.maxRange = Math.max(0, this.range);
      for (const weapon of this.weapons) {
        if (!weapon.useAttackRange) continue;
        this.maxRange = Math.max(this.maxRange, weapon.range() - margin);
      }
    }

    if (this.fogRadius < 0) {
      this.fogRadius = Math.max(58 * 3, this.hitSize * 2) / 8;
    }

    if (!this.weapons.some((w) => w.useAttackRange)) {
      if (this.range < 0 || this.range === Number.MAX_VALUE) this.range = this.mineRange;
      if (this.maxRange < 0 || this.maxRange === Number.MAX_VALUE) this.maxRange = this.mineRange;
    }

    if (this.mechStride < 0) this.mechStride = 4 + (this.hitSize - 8) / 2.1;
    if (this.segmentSpacing < 0) this.segmentSpacing = this.hitSize;
    if (this.aimDst < 0) this.aimDst = this.weapons.some((w) => !w.rotate) ? this.hitSize * 2 : this.hitSize / 2;
    if (this.stepShake < 0) {
      this.stepShake = Math.floor((this.hitSize - 11) / 9);
      this.mechStepParticles = this.hitSize > 15;
    }

    if (this.engineSize > 0) {
      this.engines.push(new UnitEngine(0, -this.engineOffset, this.engineSize, -90));
    }

    if (this.mineBeamOffset === Number.NEGATIVE_INFINITY) this.mineBeamOffset = this.hitSize / 2;

    // Java: UnitType.java L955 — flyingLayer default (missiles are lowAltitude
    // → Layer.flyingUnitLow = 90, so their FlarePart/ShapePart at Layer.effect
    // = 110 sort ABOVE the missile body, matching Java's z-sorted batch).
    if (this.flyingLayer < 0) this.flyingLayer = this.lowAltitude ? Layer.flyingUnitLow : Layer.flyingUnit;

    for (const ab of this.abilities) ab.init(this);

    // add mirrored weapon variants
    const mapped: Weapon[] = [];
    for (const w of this.weapons) {
      if (w.recoilTime < 0) w.recoilTime = w.reload;
      mapped.push(w);

      // mirrors are copies with X values negated
      if (w.mirror) {
        const copy = w.copy();
        copy.flip();
        mapped.push(copy);

        // since there are now two weapons, the reload and recoil time must be doubled
        w.recoilTime *= 2;
        copy.recoilTime *= 2;
        w.reload *= 2;
        copy.reload *= 2;

        w.otherSide = mapped.length - 1;
        copy.otherSide = mapped.length - 2;
      }
    }
    this.weapons = mapped;

    for (const w of this.weapons) w.init();

    this.canHeal = this.weapons.some((w) => w.bullet.heals());
    this.canAttack = this.weapons.some((w) => !w.noAttack);

    // default commands/stances assignment: TODO RTS-AI wave (UnitCommand enum)

    this.estimateDps();
  }
}

/**
 * Runtime unit with the arc Position.set(x, y) setter that BulletType.createFull
 * expects (Java's generated entities all have it). The entities wave's Unit
 * class can absorb this directly.
 */
class RuntimeUnit extends Unit {
  set(x: number, y: number): this {
    this.x = x;
    this.y = y;
    return this;
  }
}

// ---------------------------------------------------------------------------
// UnitType subclasses (mindustry.type.unit.*)
// ---------------------------------------------------------------------------

/** Config class for special Erekir unit properties. */
export class ErekirUnitType extends UnitType {
  constructor(name: string) {
    super(name);
    this.outlineColor = Pal.darkOutline.cpy();
    this.envDisabled = Env.space;
    this.researchCostMultiplier = 10;
  }
}

/** Tank preset (erekir treaded units). */
export class TankUnitType extends ErekirUnitType {
  constructor(name: string) {
    super(name);
    this.squareShape = true;
    this.omniMovement = false;
    this.rotateMoveFirst = true;
    this.rotateSpeed = 1.3;
    this.envDisabled = Env.none;
    this.speed = 0.8;
  }
}

/** Field template for missile units (TimedKillc). */
export class MissileUnitType extends UnitType {
  constructor(name: string) {
    super(name);
    this.playerControllable = false;
    this.createWreck = false;
    this.createScorch = false;
    this.logicControllable = false;
    this.isEnemy = false;
    this.useUnitCap = false;
    this.drawCell = false;
    this.allowedInPayloads = false;
    this.aiControllerName = 'missile';
    this.flying = true;
    this.envEnabled = Env.any;
    this.envDisabled = Env.none;
    this.physics = false;
    this.bounded = false;
    this.trailLength = 7;
    this.hidden = true;
    this.hoverable = false;
    this.speed = 4;
    this.lifetime = 60 * 1.7;
    this.rotateSpeed = 2.5;
    this.range = 6;
    this.targetPriority = -1;
    this.outlineColor = Pal.darkOutline.cpy();
    this.fogRadius = 2;
    this.loopSound = 'loopMissileTrail';
    this.loopSoundVolume = 0.05;
    this.drawMinimap = false;
    this.isMissile = true;
    this.entityComponents = ['Unitc', 'TimedKillc'];
  }
}

/** Neoplasm preset (segmented bio units). */
export class NeoplasmUnitType extends UnitType {
  constructor(name: string) {
    super(name);
    this.outlineColor = Pal.neoplasmOutline.cpy();
    this.immunities.add(StatusEffects.burning);
    this.immunities.add(StatusEffects.melting);
    this.envDisabled = Env.none;
    this.drawCell = false;

    this.abilities.push(cfg(new RegenAbility(), (a) => {
      // fully regen in 70 seconds
      a.percentAmount = (1 / (70 * 60)) * 100;
    }));

    this.abilities.push(cfg(new LiquidExplodeAbility(), (a) => {
      a.liquid = Liquids.neoplasm;
    }));

    this.abilities.push(cfg(new LiquidRegenAbility(), (a) => {
      a.liquid = Liquids.neoplasm;
      a.slurpEffect = 'neoplasmHeal';
    }));

    // green flashing is unnecessary since they always regen
    this.healFlash = true;
    this.healColor = hexc('f98f4a'); // Pal.neoplasm1
    this.entityComponents = ['Unitc', 'Crawlc'];
  }
}

// ---------------------------------------------------------------------------
// UnitTypes — content registry (mindustry.content.UnitTypes, v159.7)
// ---------------------------------------------------------------------------

/**
 * All unit types, registered in EXACT Java load() order (save-critical ids).
 * The three inline MissileUnitTypes ("anthicus-missile", "quell-missile",
 * "disrupt-missile") register as content right after their parent units but
 * have no static fields here — same as Java. Fetch them via
 * content.getByName(ContentType.unit, 'anthicus-missile') etc.
 *
 * Java declaration order for reference (UnitTypes.java fields):
 * mech: mace, dagger, crawler, fortress, scepter, reign, vela | legacy: nova,
 * pulsar, quasar | legs: corvus, atrax, merui, cleroi, anthicus, tecta,
 * collaris | legacy legs: spiroct, arkyid, toxopid | hover: elude | air:
 * flare, eclipse, horizon, zenith, antumbra, avert, obviate | legacy air:
 * mono, poly, alpha, beta, gamma | air+payload: mega, evoke, incite, emanate,
 * quell, disrupt | legacy payload: quad, oct | naval: risso, minke, bryde,
 * sei, omura, retusa, oxynoe, cyerce, aegires, navanax | block | tethered:
 * manifold, assemblyDrone | tank: stell, locus, precept, vanquish, conquer |
 * neoplasm: latum, renale. (The load() order below differs from declaration
 * order — it is the authoritative one for content ids.)
 */
export const UnitTypes = {
  // region standard
  mace: null as unknown as UnitType,
  dagger: null as unknown as UnitType,
  crawler: null as unknown as UnitType,
  fortress: null as unknown as UnitType,
  scepter: null as unknown as UnitType,
  reign: null as unknown as UnitType,
  vela: null as unknown as UnitType,
  nova: null as unknown as UnitType,
  pulsar: null as unknown as UnitType,
  quasar: null as unknown as UnitType,
  corvus: null as unknown as UnitType,
  atrax: null as unknown as UnitType,
  merui: null as unknown as ErekirUnitType,
  cleroi: null as unknown as ErekirUnitType,
  anthicus: null as unknown as ErekirUnitType,
  tecta: null as unknown as ErekirUnitType,
  collaris: null as unknown as ErekirUnitType,
  spiroct: null as unknown as UnitType,
  arkyid: null as unknown as UnitType,
  toxopid: null as unknown as UnitType,
  elude: null as unknown as ErekirUnitType,
  flare: null as unknown as UnitType,
  eclipse: null as unknown as UnitType,
  horizon: null as unknown as UnitType,
  zenith: null as unknown as UnitType,
  antumbra: null as unknown as UnitType,
  avert: null as unknown as ErekirUnitType,
  obviate: null as unknown as ErekirUnitType,
  mono: null as unknown as UnitType,
  poly: null as unknown as UnitType,
  mega: null as unknown as UnitType,
  evoke: null as unknown as ErekirUnitType,
  incite: null as unknown as ErekirUnitType,
  emanate: null as unknown as ErekirUnitType,
  quell: null as unknown as ErekirUnitType,
  disrupt: null as unknown as ErekirUnitType,
  quad: null as unknown as UnitType,
  oct: null as unknown as UnitType,
  alpha: null as unknown as UnitType,
  beta: null as unknown as UnitType,
  gamma: null as unknown as UnitType,
  risso: null as unknown as UnitType,
  minke: null as unknown as UnitType,
  bryde: null as unknown as UnitType,
  sei: null as unknown as UnitType,
  omura: null as unknown as UnitType,
  retusa: null as unknown as UnitType,
  oxynoe: null as unknown as UnitType,
  cyerce: null as unknown as UnitType,
  aegires: null as unknown as UnitType,
  navanax: null as unknown as UnitType,
  block: null as unknown as UnitType,
  manifold: null as unknown as ErekirUnitType,
  assemblyDrone: null as unknown as ErekirUnitType,
  stell: null as unknown as TankUnitType,
  locus: null as unknown as TankUnitType,
  precept: null as unknown as TankUnitType,
  vanquish: null as unknown as TankUnitType,
  conquer: null as unknown as TankUnitType,
  renale: null as unknown as NeoplasmUnitType,
  latum: null as unknown as NeoplasmUnitType,
  // Java v160.8: new TargetDummyc unit (UnitTypes.java L79, loaded LAST —
  // content id after latum).
  dummy: null as unknown as UnitType,
  // endregion

  load(): void {
    // region ground attack (Java order: dagger, mace, fortress, scepter, reign)

    this.dagger = cfg(new UnitType('dagger'), (u) => {
      u.entityComponents = ['Unitc', 'Mechc'];
      u.researchCostMultiplier = 0.5;
      u.speed = 0.5;
      u.hitSize = 8;
      u.health = 150;
      u.stepSoundVolume = 0.4;

      u.weapons.push(cfg(new Weapon('large-weapon'), (w) => {
        w.reload = 13;
        w.x = 4;
        w.y = 2;
        w.top = false;
        w.ejectEffect = 'casing1';
        w.bullet = cfg(new BasicBulletType(2.5, 9), (b) => {
          b.width = 7;
          b.height = 9;
          b.lifetime = 60;
        });
      }));
    });

    this.mace = cfg(new UnitType('mace'), (u) => {
      u.entityComponents = ['Unitc', 'Mechc'];
      u.speed = 0.5;
      u.hitSize = 10;
      u.health = 550;
      u.armor = 4;
      u.immunities.add(StatusEffects.burning);

      u.weapons.push(cfg(new Weapon('flamethrower'), (w) => {
        w.top = false;
        w.shootSound = 'shootFlame';
        w.shootY = 2;
        w.reload = 22;
        w.recoil = 1;
        w.ejectEffect = 'none';
        w.bullet = cfg(new PlainBulletType(4.2, 37 * 2), (b) => {
          b.ammoMultiplier = 3;
          b.hitSize = 7;
          b.lifetime = 13;
          b.pierce = true;
          b.pierceBuilding = true;
          b.pierceCap = 2;
          b.statusDuration = 60 * 5;
          b.shootEffect = 'shootSmallFlame';
          b.hitEffect = 'hitFlameSmall';
          b.despawnEffect = 'none';
          b.status = StatusEffects.burning;
          b.keepVelocity = false;
          b.hittable = false;
        });
      }));
    });

    this.fortress = cfg(new UnitType('fortress'), (u) => {
      u.entityComponents = ['Unitc', 'Mechc'];
      u.speed = 0.43;
      u.hitSize = 13;
      u.rotateSpeed = 3;
      u.targetAir = false;
      u.health = 900;
      u.armor = 9;
      u.mechFrontSway = 0.55;
      u.stepSound = 'mechStepSmall';
      u.stepSoundPitch = 0.8;
      u.stepSoundVolume = 0.65;

      u.weapons.push(cfg(new Weapon('artillery'), (w) => {
        w.top = false;
        w.y = 1;
        w.x = 9;
        w.reload = 60;
        w.recoil = 4;
        w.shake = 2;
        w.ejectEffect = 'casing2';
        w.shootSound = 'shootArtillery';
        w.bullet = bt(cfg(new ArtilleryBulletType(2, 20, 'shell'), (b) => {
          b.hitEffect = 'blastExplosion';
          b.knockback = 0.8;
          b.lifetime = 120 - (35 - 8) / 2;
          b.maxRange = 240;
          b.width = 14;
          b.height = 14;
          b.collides = true;
          b.collidesTiles = true;
          b.splashDamageRadius = 35;
          b.splashDamage = 80;
          b.backColor = Pal.bulletYellowBack.cpy();
          b.frontColor = Pal.bulletYellow.cpy();
        }));
      }));
    });

    this.scepter = cfg(new UnitType('scepter'), (u) => {
      u.entityComponents = ['Unitc', 'Mechc'];
      u.speed = 0.36;
      u.hitSize = 22;
      u.rotateSpeed = 2.1;
      u.health = 9000;
      u.armor = 20; // Java v160.8: armor 10 -> 20 (UnitTypes.java L195)
      u.mechFrontSway = 1;

      u.mechStepParticles = true;
      u.stepShake = 0.15;
      u.singleTarget = true;
      u.drownTimeMultiplier = 1.5;
      u.stepSound = 'mechStep';
      u.stepSoundPitch = 0.9;
      u.stepSoundVolume = 0.35;

      u.abilities.push(new ShieldRegenFieldAbility(25, 250, 60 * 1, 60));

      const smallBullet = cfg(new BasicBulletType(12, 20), (b) => {
        b.width = 4.5;
        b.height = 35;
        b.lifetime = (26 * Vars.tilesize) / 12;
        b.shrinkX = 0.6;
        b.shrinkY = 0;
        b.shrinkSlope = true; // Interp.slope

        b.trailChance = 10 / 60;
        b.trailColor = Pal.bulletYellowBack.cpy();
        b.trailEffect = 'bulletSparkSmokeTrailSmall';
        b.trailSpread = 12;
        b.shootEffect = 'shootScepterSecondary';
        b.hitEffect = 'hitScepterSecondary';
      });

      u.weapons.push(
        cfg(new Weapon('scepter-weapon'), (w) => {
          w.top = false;
          w.y = 1;
          w.x = 16;
          w.shootY = 8;
          w.reload = 45;
          w.recoil = 5;
          w.shake = 2;
          w.ejectEffect = 'casing3';
          w.shootSound = 'shootScepter';
          w.shootSoundVolume = 0.95;
          w.inaccuracy = 3;

          w.shoot.shots = 3;
          w.shoot.shotDelay = 4;

          w.bullet = cfg(new BasicBulletType(8, 70), (b) => {
            b.width = 11;
            b.height = 20;
            b.lifetime = 27;
            b.shrinkX = 0.4;
            b.shrinkY = 0;
            b.shootEffect = 'shootBig';
            b.hitEffect = 'blastExplosion';
            b.trailParam = 0.5;
            b.lightning = 2;
            b.lightningLength = 6;
            b.lightningColor = Pal.surge.cpy();
            // standard bullet damage is far too much for lightning
            b.lightningDamage = 20;
            b.despawnSound = 'shockBullet';
            b.bulletInterval = 4;

            b.intervalBullet = cfg(new LightningBulletType(), (lb) => {
              lb.damage = 5;
              lb.lightningLength = 3;
              lb.lightningLengthRand = 4;
              lb.lightningColor = Pal.surge.cpy();
              lb.hitEffect = 'hitLancerLow';
            });
          });
        }),

        cfg(new Weapon('scepter-mount'), (w) => {
          w.reload = 12;
          w.x = 8.5;
          w.y = 6;
          w.rotate = true;
          w.ejectEffect = 'casing1';
          w.bullet = smallBullet;
          w.shootSound = 'shootScepterSecondary';
          w.rotateSpeed = 3;
        }),
        cfg(new Weapon('scepter-mount'), (w) => {
          w.reload = 15;
          w.x = 8.5;
          w.y = -7;
          w.rotate = true;
          w.ejectEffect = 'casing1';
          w.bullet = smallBullet;
          w.shootSound = 'shootScepterSecondary';
          w.rotateSpeed = 3;
        }),
      );
    });

    this.reign = cfg(new UnitType('reign'), (u) => {
      u.entityComponents = ['Unitc', 'Mechc'];
      u.speed = 0.4;
      u.hitSize = 30;
      u.rotateSpeed = 1.65;
      u.health = 24000;
      u.armor = 30; // Java v160.8: armor 18 -> 30 (UnitTypes.java L296)
      u.mechStepParticles = true;
      u.stepShake = 0.75;
      u.drownTimeMultiplier = 1.6;
      u.mechFrontSway = 1.9;
      u.mechSideSway = 0.6;
      u.stepSound = 'mechStepHeavy';
      u.stepSoundPitch = 0.9;
      u.stepSoundVolume = 0.45;

      u.weapons.push(
        cfg(new Weapon('reign-weapon'), (w) => {
          w.top = false;
          w.y = 1;
          w.x = 21.5;
          w.shootY = 11;
          w.reload = 9;
          w.recoil = 5;
          w.shake = 2;
          w.ejectEffect = 'casing4';
          w.shootSound = 'shootReign';

          w.bullet = cfg(new BasicBulletType(13, 80), (b) => {
            b.pierce = true;
            b.pierceCap = 10;
            b.width = 14;
            b.height = 33;
            b.lifetime = 15;
            b.shootEffect = 'shootBig';
            b.fragVelocityMin = 0.4;

            b.hitEffect = 'blastExplosion';
            b.splashDamage = 18;
            b.splashDamageRadius = 13;

            b.fragBullets = 3;
            b.fragLifeMin = 0;
            b.fragRandomSpread = 30;
            b.despawnSound = 'explosion';

            b.fragBullet = cfg(new BasicBulletType(9, 20), (fb) => {
              fb.width = 10;
              fb.height = 10;
              fb.pierce = true;
              fb.pierceBuilding = true;
              fb.pierceCap = 3;

              fb.lifetime = 20;
              fb.hitEffect = 'flakExplosion';
              fb.splashDamage = 15;
              fb.splashDamageRadius = 10;
            });
          });
        }),
      );
    });

    // endregion
    // region ground support (nova, pulsar, quasar, vela, corvus)

    this.nova = cfg(new UnitType('nova'), (u) => {
      u.entityComponents = ['Unitc', 'Mechc'];
      u.canBoost = true;
      u.boostMultiplier = 2; // Java v160.8: 1.5 -> 2 (UnitTypes.java L358)
      u.speed = 0.55;
      u.hitSize = 8;
      u.health = 200; // Java v160.8: 120 -> 200 (UnitTypes.java L361)
      u.buildSpeed = 0.3;
      u.armor = 1;

      // Java v160.8 (UnitTypes.java L364-371): RepairFieldAbility reworked to
      // amount 20 / reload 60*2 / range 100 with smartHeal + maxTargets 6 +
      // sameTypeHealMult 0.15 + smartDowntime 60*4.
      u.abilities.push(cfg(new RepairFieldAbility(20, 60 * 2, 100), (a) => {
        a.sameTypeHealMult = 0.15;
        a.maxTargets = 6;
        a.smartHeal = true;
        a.smartDowntime = 60 * 4;
      }));

      u.weapons.push(cfg(new Weapon('heal-weapon'), (w) => {
        w.top = false;
        w.shootY = 2;
        w.reload = 30; // Java v160.8: 24 -> 30 (UnitTypes.java L381)
        w.x = 4.5;
        w.alternate = false;
        w.ejectEffect = 'none';
        w.recoil = 2;
        w.shootSound = 'shootLaser';

        w.bullet = cfg(new LaserBoltBulletType(5.2, 13), (b) => {
          b.lifetime = 30;
          b.healPercent = 5;
          // Java v160.8 (UnitTypes.java L387-389): nova heal bolt now pierces.
          b.pierce = true;
          b.pierceBuilding = true;
          b.pierceCap = 2;
          b.collidesTeam = true;
          b.backColor = Pal.heal.cpy();
          b.frontColor = Color.white.cpy();
        });
      }));
    });

    this.pulsar = cfg(new UnitType('pulsar'), (u) => {
      u.entityComponents = ['Unitc', 'Mechc'];
      u.canBoost = true;
      u.boostMultiplier = 1.6;
      u.speed = 0.7;
      u.hitSize = 11;
      u.health = 320;
      u.buildSpeed = 0.5;
      u.armor = 4;
      u.riseSpeed = 0.07;
      u.descentSpeed = 0.07;

      u.mineTier = 2;
      u.mineSpeed = 3;

      u.abilities.push(new ShieldRegenFieldAbility(20, 40, 60 * 5, 60));

      u.weapons.push(cfg(new Weapon('heal-shotgun-weapon'), (w) => {
        w.top = false;
        w.x = 5;
        w.shake = 2.2;
        w.y = 0.5;
        w.shootY = 2.5;

        w.reload = 36;
        w.inaccuracy = 35;

        w.shoot.shots = 3;
        w.shoot.shotDelay = 0.5;

        w.ejectEffect = 'none';
        w.recoil = 2.5;
        w.shootSound = 'shootPulsar';

        w.bullet = cfg(new LightningBulletType(), (b) => {
          b.lightningColor = Pal.heal.cpy();
          b.hitColor = Pal.heal.cpy();
          b.damage = 15;
          b.lightningLength = 8;
          b.lightningLengthRand = 7;
          b.shootEffect = 'shootHeal';
          // Does not actually do anything; just here to make stats work
          b.healPercent = 2;

          b.lightningType = cfg(new PlainBulletType(0.0001, 0), (lt) => {
            lt.lifetime = 10; // Fx.lightning.lifetime
            lt.hitEffect = 'hitLancer';
            lt.despawnEffect = 'none';
            lt.status = StatusEffects.shocked;
            lt.statusDuration = 10;
            lt.hittable = false;
            lt.healPercent = 1.6;
            lt.collidesTeam = true;
          });
        });
      }));
    });

    this.quasar = cfg(new UnitType('quasar'), (u) => {
      u.entityComponents = ['Unitc', 'Mechc'];
      u.mineTier = 3;
      u.boostMultiplier = 2;
      u.health = 640;
      u.buildSpeed = 1.1;
      u.canBoost = true;
      u.armor = 9;
      u.mechLandShake = 2;
      u.riseSpeed = 0.05;
      u.descentSpeed = 0.05;

      u.mechFrontSway = 0.55;
      u.stepSound = 'mechStepSmall';
      u.stepSoundPitch = 0.9;
      u.stepSoundVolume = 0.6;

      u.speed = 0.5;
      u.hitSize = 13;

      u.mineSpeed = 4;
      u.drawShields = false;

      u.abilities.push(new ForceFieldAbility(60, 0.4, 500, 60 * 6));

      u.weapons.push(cfg(new Weapon('beam-weapon'), (w) => {
        w.top = false;
        w.shake = 2;
        w.shootY = 4;
        w.x = 6.5;
        w.reload = 55;
        w.recoil = 4;
        w.shootSound = 'shootLancer';

        w.bullet = cfg(new LaserBulletType(), (b) => {
          b.damage = 45;
          b.recoil = 0;
          b.sideAngle = 45;
          b.sideWidth = 1;
          b.sideLength = 70;
          b.healPercent = 10;
          b.collidesTeam = true;
          b.length = 150;
          b.colors = [Pal.heal.cpy().aof(0.4), Pal.heal.cpy(), Color.white.cpy()];
        });
      }));
    });

    this.vela = cfg(new UnitType('vela'), (u) => {
      u.entityComponents = ['Unitc', 'Mechc'];
      u.hitSize = 24;

      u.rotateSpeed = 1.8;
      u.mechFrontSway = 1;
      u.buildSpeed = 3;

      u.mechStepParticles = true;
      u.stepShake = 0.15;
      u.drownTimeMultiplier = 1.3;

      u.speed = 0.44;
      u.boostMultiplier = 2.4;
      u.engineOffset = 12;
      u.engineSize = 6;
      u.lowAltitude = true;
      u.riseSpeed = 0.02;
      u.descentSpeed = 0.02;

      u.health = 8200;
      u.armor = 16; // Java v160.8: armor 9 -> 16 (UnitTypes.java L517)
      u.canBoost = true;
      u.mechLandShake = 4;
      u.immunities = new Set([StatusEffects.burning]);

      u.singleTarget = true;
      u.stepSound = 'mechStep';
      u.stepSoundPitch = 0.9;
      u.stepSoundVolume = 0.25;

      u.weapons.push(cfg(new Weapon('vela-weapon'), (w) => {
        w.mirror = false;
        w.top = false;
        w.shake = 4;
        w.shootY = 14;
        w.x = 0;
        w.y = 0;

        w.shoot.firstShotDelay = 40 - 1; // Fx.greenLaserChargeSmall.lifetime - 1
        w.parentizeEffects = true;

        w.reload = 155;
        w.recoil = 0;
        w.chargeSound = 'chargeVela';
        w.shootSound = 'beamPlasma';
        w.initialShootSound = 'shootBeamPlasma';
        w.continuous = true;
        w.cooldownTime = 200;

        w.bullet = cfg(new ContinuousLaserBulletType(), (b) => {
          b.damage = 35;
          b.length = 180;
          b.hitEffect = 'hitMeltHeal';
          b.drawSize = 420;
          b.lifetime = 160;
          b.shake = 1;
          b.despawnEffect = 'smokeCloud';
          b.smokeEffect = 'none';

          b.chargeEffect = 'greenLaserChargeSmall';

          b.incendChance = 0.1;
          b.incendSpread = 5;
          b.incendAmount = 1;

          // constant healing
          b.healPercent = 1;
          b.collidesTeam = true;

          b.colors = [Pal.heal.cpy().aof(0.2), Pal.heal.cpy().aof(0.5), Pal.heal.cpy().mulFloat(1.2), Color.white.cpy()];
        });

        w.shootStatus = StatusEffects.slow;
        w.shootStatusDuration = 160 + 39; // bullet.lifetime + shoot.firstShotDelay
      }));

      u.weapons.push(cfg(new RepairBeamWeapon('repair-beam-weapon-center-large'), (w) => {
        const rb = w as RepairBeamWeapon;
        rb.x = 44 / 4;
        rb.y = -30 / 4;
        rb.shootY = 6;
        rb.beamWidth = 0.8;
        rb.repairSpeed = 1.4;

        rb.bullet = cfg(new PlainBulletType(), (b) => {
          b.maxRange = 120;
        });
      }));
    });

    this.corvus = cfg(new UnitType('corvus'), (u) => {
      u.entityComponents = ['Unitc', 'Legsc'];
      u.hitSize = 29;
      u.health = 18000;
      u.armor = 14; // Java v160.8: armor 9 -> 14 (UnitTypes.java L588)
      u.stepShake = 1.5;
      u.rotateSpeed = 1.5;
      u.drownTimeMultiplier = 1.6;

      u.stepSound = 'walkerStep';
      u.stepSoundVolume = 1.1;
      u.stepSoundPitch = 0.9;

      u.legCount = 4;
      u.legLength = 14;
      u.legBaseOffset = 11;
      u.legMoveSpace = 1.5;
      u.legForwardScl = 0.58;
      u.hovering = true;
      u.shadowElevation = 0.2;
      u.groundLayer = Layer.legUnit;

      u.speed = 0.3;

      u.drawShields = false;

      u.weapons.push(cfg(new Weapon('corvus-weapon'), (w) => {
        w.shootSound = 'shootCorvus';
        w.chargeSound = 'chargeCorvus';
        w.soundPitchMin = 1;
        w.top = false;
        w.mirror = false;
        w.shake = 14;
        w.shootY = 5;
        w.x = 0;
        w.y = 0;
        w.reload = 350;
        w.recoil = 0;

        w.cooldownTime = 350;

        w.shootStatusDuration = 60 * 2;
        w.shootStatus = StatusEffects.unmoving;
        w.shoot.firstShotDelay = 80; // Fx.greenLaserCharge.lifetime
        w.parentizeEffects = true;

        w.bullet = cfg(new LaserBulletType(), (b) => {
          b.length = 460;
          b.damage = 560;
          b.width = 75;

          b.lifetime = 65;

          b.lightningSpacing = 35;
          b.lightningLength = 5;
          b.lightningDelay = 1.1;
          b.lightningLengthRand = 15;
          b.lightningDamage = 50;
          b.lightningAngleRand = 40;
          b.largeHit = true;
          b.lightColor = Pal.heal.cpy();
          b.lightningColor = Pal.heal.cpy();

          b.chargeEffect = 'greenLaserCharge';

          b.healPercent = 25;
          b.collidesTeam = true;

          b.sideAngle = 15;
          b.sideWidth = 0;
          b.sideLength = 0;
          b.colors = [Pal.heal.cpy().aof(0.4), Pal.heal.cpy(), Color.white.cpy()];
        });
      }));
    });

    // endregion
    // region ground legs (crawler, atrax, spiroct, arkyid, toxopid)

    this.crawler = cfg(new UnitType('crawler'), (u) => {
      u.entityComponents = ['Unitc', 'Mechc'];
      u.researchCostMultiplier = 0.5;
      u.aiControllerName = 'suicide';

      u.speed = 1;
      u.hitSize = 8;
      u.health = 150;
      u.mechSideSway = 0.25;
      u.range = 40;
      u.stepSound = 'walkerStepTiny';
      u.stepSoundVolume = 0.2;

      u.weapons.push(cfg(new Weapon(), (w) => {
        w.shootOnDeath = true;
        // Java: `targetUnderBlocks = false` in the weapon init targets the UNIT
        // (Weapon has no such field).
        u.targetUnderBlocks = false;
        w.reload = 24;
        w.shootCone = 180;
        w.ejectEffect = 'none';
        w.shootSound = 'explosionCrawler';
        w.shootSoundVolume = 0.4;
        w.x = 0;
        w.shootY = 0;
        w.mirror = false;
        w.bullet = cfg(new PlainBulletType(), (b) => {
          b.collidesTiles = false;
          b.collides = false;

          b.rangeOverride = 25;
          b.hitEffect = 'pulverize';
          b.speed = 0;
          b.splashDamageRadius = 44;
          b.instantDisappear = true;
          b.splashDamage = 80;
          b.buildingDamageMultiplier = 0.68;
          b.killShooter = true;
          b.hittable = false;
          b.collidesAir = true;
        });
      }));
    });

    this.atrax = cfg(new UnitType('atrax'), (u) => {
      u.entityComponents = ['Unitc', 'Legsc'];
      u.speed = 0.6;
      u.drag = 0.4;
      u.hitSize = 13;
      u.rotateSpeed = 3;
      u.targetAir = false;
      u.health = 600;
      u.immunities = new Set([StatusEffects.burning, StatusEffects.melting]);

      u.stepSound = 'walkerStepSmall';
      u.stepSoundPitch = 1;
      u.stepSoundVolume = 0.25;

      u.legCount = 4;
      u.legLength = 9;
      u.legForwardScl = 0.6;
      u.legMoveSpace = 1.4;
      u.hovering = true;
      u.armor = 3;

      u.shadowElevation = 0.2;
      u.groundLayer = Layer.legUnit - 1;

      u.weapons.push(cfg(new Weapon('atrax-weapon'), (w) => {
        w.top = false;
        w.shootY = 3;
        w.reload = 9;
        w.ejectEffect = 'none';
        w.recoil = 1;
        w.x = 7;
        w.shootSound = 'shootAtrax';

        w.bullet = cfg(new LiquidBulletType(Liquids.slag), (b) => {
          b.damage = 13;
          b.speed = 2.5;
          b.drag = 0.009;
          b.shootEffect = 'shootSmall';
          b.lifetime = 57;
          b.collidesAir = false;
        });
      }));
    });

    this.spiroct = cfg(new UnitType('spiroct'), (u) => {
      u.entityComponents = ['Unitc', 'Legsc'];
      u.speed = 0.54;
      u.drag = 0.4;
      u.hitSize = 15;
      u.rotateSpeed = 3;
      u.health = 1000;
      u.legCount = 6;
      u.legLength = 13;
      u.legForwardScl = 0.8;
      u.legMoveSpace = 1.4;
      u.legBaseOffset = 2;
      u.hovering = true;
      u.armor = 9; // Java v160.8: armor 5 -> 9 (UnitTypes.java L756)

      u.shadowElevation = 0.3;
      u.groundLayer = Layer.legUnit;

      u.stepSound = 'walkerStepSmall';
      u.stepSoundPitch = 0.7;
      u.stepSoundVolume = 0.35;

      u.weapons.push(cfg(new Weapon('spiroct-weapon'), (w) => {
        w.shootY = 4;
        w.reload = 14;
        w.ejectEffect = 'none';
        w.recoil = 2;
        w.rotate = true;
        w.shootSound = 'shootSap';

        w.x = 8.5;
        w.y = -1.5;

        w.bullet = cfg(new SapBulletType(), (b) => {
          b.sapStrength = 0.4; // Java v160.8: 0.5 -> 0.4 (UnitTypes.java L777)
          b.length = 75;
          b.damage = 23;
          b.shootEffect = 'shootSmall';
          b.hitColor = hexc('bf92f9');
          b.color = hexc('bf92f9');
          b.despawnEffect = 'none';
          b.width = 0.54;
          b.lifetime = 35;
          b.knockback = -1.24;
        });
      }));

      u.weapons.push(cfg(new Weapon('mount-purple-weapon'), (w) => {
        w.reload = 18;
        w.rotate = true;
        w.x = 4;
        w.y = 3;
        w.shootSound = 'shootSap';

        w.bullet = cfg(new SapBulletType(), (b) => {
          b.sapStrength = 0.7; // Java v160.8: 0.8 -> 0.7 (UnitTypes.java L797)
          b.length = 40;
          b.damage = 18;
          b.shootEffect = 'shootSmall';
          b.hitColor = hexc('bf92f9');
          b.color = hexc('bf92f9');
          b.despawnEffect = 'none';
          b.width = 0.4;
          b.lifetime = 25;
          b.knockback = -0.65;
        });
      }));
    });

    this.arkyid = cfg(new UnitType('arkyid'), (u) => {
      u.entityComponents = ['Unitc', 'Legsc'];
      u.drag = 0.1;
      u.speed = 0.62;
      u.hitSize = 23;
      u.health = 8000;
      u.armor = 14; // Java v160.8: armor 6 -> 14 (UnitTypes.java L815)

      u.rotateSpeed = 2.7;

      u.legCount = 6;
      u.legMoveSpace = 1;
      u.legPairOffset = 3;
      u.legLength = 30;
      u.legExtension = -15;
      u.legBaseOffset = 10;
      u.stepShake = 1;
      u.legLengthScl = 0.96;
      u.rippleScale = 2;
      u.legSpeed = 0.2;

      u.stepSound = 'walkerStep';
      u.stepSoundVolume = 0.85;
      u.stepSoundPitch = 1.1;

      u.legSplashDamage = 32;
      u.legSplashRange = 30;

      u.hovering = true;
      u.shadowElevation = 0.65;
      u.groundLayer = Layer.legUnit;

      const sapper = cfg(new SapBulletType(), (b) => {
        b.sapStrength = 0.85;
        b.length = 55;
        b.damage = 40;
        b.shootEffect = 'shootSmall';
        b.hitColor = hexc('bf92f9');
        b.color = hexc('bf92f9');
        b.despawnEffect = 'none';
        b.width = 0.55;
        b.lifetime = 30;
        b.knockback = -1;
      });

      u.weapons.push(
        cfg(new Weapon('spiroct-weapon'), (w) => {
          w.reload = 9;
          w.x = 4;
          w.y = 8;
          w.rotate = true;
          w.bullet = sapper;
          w.shootSound = 'shootSap';
        }),
        cfg(new Weapon('spiroct-weapon'), (w) => {
          w.reload = 14;
          w.x = 9;
          w.y = 6;
          w.rotate = true;
          w.bullet = sapper;
          w.shootSound = 'shootSap';
        }),
        cfg(new Weapon('spiroct-weapon'), (w) => {
          w.reload = 22;
          w.x = 14;
          w.y = 0;
          w.rotate = true;
          w.bullet = sapper;
          w.shootSound = 'shootSap';
        }),
        cfg(new Weapon('large-purple-mount'), (w) => {
          w.y = -7;
          w.x = 9;
          w.shootY = 7;
          w.reload = 45;
          w.shake = 3;
          w.rotateSpeed = 2;
          w.ejectEffect = 'casing1';
          w.shootSound = 'shootArtillerySap';
          w.rotate = true;
          w.shadow = 8;
          w.recoil = 3;

          w.bullet = bt(cfg(new ArtilleryBulletType(2, 12), (b) => {
            b.hitEffect = 'sapExplosion';
            b.despawnSound = 'explosionArtilleryShock';
            b.knockback = 0.8;
            b.lifetime = 70;
            b.width = 19;
            b.height = 19;
            b.collidesTiles = true;
            b.ammoMultiplier = 4;
            b.splashDamageRadius = 70;
            b.splashDamage = 65;
            b.backColor = Pal.sapBulletBack.cpy();
            b.frontColor = Pal.sapBullet.cpy();
            b.lightningColor = Pal.sapBullet.cpy();
            b.lightning = 3;
            b.lightningLength = 10;
            b.smokeEffect = 'shootBigSmoke2';

            b.status = StatusEffects.sapped;
            b.statusDuration = 60 * 10;
          }));

          // Java: `shake = 5f` inside the bullet initializer targets the WEAPON
          // (BulletType has no shake field) — overrides the earlier shake = 3.
          w.shake = 5;
        }),
      );
    });

    this.toxopid = cfg(new UnitType('toxopid'), (u) => {
      u.entityComponents = ['Unitc', 'Legsc'];
      u.drag = 0.1;
      u.speed = 0.5;
      u.hitSize = 26;
      u.health = 22000;
      u.armor = 22; // Java v160.8: armor 13 -> 22 (UnitTypes.java L919)
      u.lightRadius = 140;
      u.stepSound = 'walkerStep';
      u.stepSoundVolume = 1.1;

      u.rotateSpeed = 1.9;

      u.legCount = 8;
      u.legMoveSpace = 0.8;
      u.legPairOffset = 3;
      u.legLength = 75;
      u.legExtension = -20;
      u.legBaseOffset = 8;
      u.stepShake = 1;
      u.legLengthScl = 0.93;
      u.rippleScale = 3;
      u.legSpeed = 0.19;

      u.legSplashDamage = 80;
      u.legSplashRange = 60;

      u.hovering = true;
      u.shadowElevation = 0.95;
      u.groundLayer = Layer.legUnit;

      u.weapons.push(
        cfg(new Weapon('large-purple-mount'), (w) => {
          w.y = -5;
          w.x = 11;
          w.shootY = 7;
          w.reload = 30;
          w.shake = 4;
          w.rotateSpeed = 2;
          w.ejectEffect = 'casing1';
          w.shootSound = 'shootToxopidShotgun';
          w.shootSoundVolume = 0.8;
          w.rotate = true;
          w.shadow = 12;
          w.recoil = 3;

          w.shoot = new ShootSpread(2, 17);

          w.bullet = cfg(new ShrapnelBulletType(), (b) => {
            b.length = 90;
            b.damage = 110;
            b.width = 25;
            b.serrationLenScl = 7;
            b.serrationSpaceOffset = 60;
            b.serrationFadeOffset = 0;
            b.serrations = 10;
            b.serrationWidth = 6;
            b.fromColor = Pal.sapBullet.cpy();
            b.toColor = Pal.sapBulletBack.cpy();
            b.shootEffect = 'sparkShoot';
            b.smokeEffect = 'sparkShoot';
          });
        }),

        cfg(new Weapon('toxopid-cannon'), (w) => {
          w.y = -14;
          w.x = 0;
          w.shootY = 22;
          w.mirror = false;
          w.reload = 210;
          w.shake = 10;
          w.recoil = 10;
          w.rotateSpeed = 1;
          w.ejectEffect = 'casing3';
          w.shootSound = 'shootArtillerySapBig';
          w.rotate = true;
          w.shadow = 30;

          w.rotationLimit = 80;

          w.bullet = bt(cfg(new ArtilleryBulletType(3, 50), (b) => {
            b.despawnSound = 'explosionArtilleryShockBig';
            b.hitEffect = 'sapExplosion';
            b.knockback = 0.8;
            b.lifetime = 80;
            b.width = 25;
            b.height = 25;
            b.collidesTiles = true;
            b.collides = true;
            b.ammoMultiplier = 4;
            b.splashDamageRadius = 80;
            b.splashDamage = 75;
            b.backColor = Pal.sapBulletBack.cpy();
            b.frontColor = Pal.sapBullet.cpy();
            b.lightningColor = Pal.sapBullet.cpy();
            b.lightning = 5;
            b.lightningLength = 20;
            b.smokeEffect = 'shootBigSmoke2';
            b.hitShake = 10;
            b.lightRadius = 40;
            b.lightColor = Pal.sap.cpy();
            b.lightOpacity = 0.6;

            b.status = StatusEffects.sapped;
            b.statusDuration = 60 * 10;

            b.fragLifeMin = 0.3;
            b.fragBullets = 9;

            b.fragBullet = bt(cfg(new ArtilleryBulletType(2.3, 30), (fb) => {
              fb.despawnSound = 'explosionArtilleryShock';
              fb.hitEffect = 'sapExplosion';
              fb.knockback = 0.8;
              fb.lifetime = 90;
              fb.width = 20;
              fb.height = 20;
              fb.collidesTiles = false;
              fb.splashDamageRadius = 70;
              fb.splashDamage = 40;
              fb.backColor = Pal.sapBulletBack.cpy();
              fb.frontColor = Pal.sapBullet.cpy();
              fb.lightningColor = Pal.sapBullet.cpy();
              fb.lightning = 2;
              fb.lightningLength = 5;
              fb.smokeEffect = 'shootBigSmoke2';
              fb.hitShake = 5;
              fb.lightRadius = 30;
              fb.lightColor = Pal.sap.cpy();
              fb.lightOpacity = 0.5;

              fb.status = StatusEffects.sapped;
              fb.statusDuration = 60 * 10;
            }));
          }));
        }),
      );
    });

    // endregion
    // region air attack (flare, horizon, zenith, antumbra, eclipse)

    this.flare = cfg(new UnitType('flare'), (u) => {
      u.entityComponents = ['Unitc'];
      u.researchCostMultiplier = 0.5;
      u.speed = 2.7;
      u.accel = 0.08;
      u.drag = 0.04;
      u.flying = true;
      u.health = 70;
      u.engineOffset = 5.75;
      u.targetFlags = ['generator', null];
      u.hitSize = 9;
      u.itemCapacity = 10;
      u.circleTarget = true;
      u.omniMovement = false;
      u.rotateSpeed = 5;
      u.circleTargetRadius = 60;
      u.wreckSoundVolume = 0.7;

      u.moveSound = 'loopThruster';
      u.moveSoundPitchMin = 0.3;
      u.moveSoundPitchMax = 1.5;
      u.moveSoundVolume = 0.2;

      u.weapons.push(cfg(new Weapon(), (w) => {
        w.y = 1;
        w.x = 0;
        w.minShootVelocity = 2;
        w.shootCone = 10;
        w.reload = 80;
        w.shoot.shots = 3;
        w.shoot.shotDelay = 3;
        w.ejectEffect = 'casing1';
        w.mirror = false;
        w.bullet = cfg(new BasicBulletType(2.5, 9), (b) => {
          b.inaccuracy = 4;
          b.width = 7;
          b.height = 9;
          b.lifetime = 32;
          b.shootEffect = 'shootSmall';
          b.smokeEffect = 'shootSmallSmoke';
          b.ammoMultiplier = 2;
        });
      }));
    });

    this.horizon = cfg(new UnitType('horizon'), (u) => {
      u.entityComponents = ['Unitc'];
      u.health = 340;
      u.speed = 1.65;
      u.accel = 0.08;
      u.drag = 0.03;
      u.flying = true;
      u.hitSize = 11;
      u.targetAir = false;
      u.engineOffset = 7.8;
      u.range = 140;
      u.faceTarget = false;
      u.autoDropBombs = true;
      u.armor = 3;
      u.itemCapacity = 0;
      u.targetFlags = ['factory', null];
      u.circleTarget = true;
      u.omniMovement = false;
      u.rotateSpeed = 4.5;
      u.circleTargetRadius = 40;

      u.moveSound = 'loopThruster';
      u.moveSoundPitchMin = 0.6;
      u.moveSoundVolume = 0.4;

      u.weapons.push(cfg(new Weapon(), (w) => {
        w.minShootVelocity = 1;
        w.x = 3;
        w.shootY = 0;
        w.reload = 12;
        w.shootCone = 180;
        w.ejectEffect = 'none';
        w.inaccuracy = 15;
        w.ignoreRotation = true;
        w.shootSound = 'shootHorizon';
        w.soundPitchMax = 1.2;
        w.bullet = cfg(new BombBulletType(27, 25), (b) => {
          b.width = 10;
          b.height = 14;
          b.hitEffect = 'flakExplosion';
          b.shootEffect = 'none';
          b.smokeEffect = 'none';

          b.status = StatusEffects.blasted;
          b.statusDuration = 60;
          b.damage = 25 * 0.5; // splashDamage * 0.5
        });
      }));
    });

    this.zenith = cfg(new UnitType('zenith'), (u) => {
      u.entityComponents = ['Unitc'];
      u.health = 700;
      u.speed = 1.7;
      u.accel = 0.04;
      u.drag = 0.016;
      u.flying = true;
      u.range = 140;
      u.hitSize = 20;
      u.lowAltitude = true;
      u.forceMultiTarget = true;
      u.armor = 5;

      u.targetFlags = ['launchPad', 'storage', 'battery', null];
      u.engineOffset = 12;
      u.engineSize = 3;

      u.weapons.push(cfg(new Weapon('zenith-missiles'), (w) => {
        w.reload = 40;
        w.x = 7;
        w.rotate = true;
        w.shake = 1;
        w.shoot.shots = 2;
        w.inaccuracy = 5;
        w.velocityRnd = 0.2;
        w.shootSound = 'shootMissileLong';

        w.bullet = cfg(new MissileBulletType(3, 14), (b) => {
          b.width = 8;
          b.height = 8;
          b.shrinkY = 0;
          b.drag = -0.003;
          b.homingRange = 60;
          b.scaleKeepVelocity = true;
          b.splashDamageRadius = 25;
          b.splashDamage = 15;
          b.lifetime = 50;
          b.trailColor = Pal.unitBack.cpy();
          b.backColor = Pal.unitBack.cpy();
          b.frontColor = Pal.unitFront.cpy();
          b.hitEffect = 'blastExplosion';
          b.despawnEffect = 'blastExplosion';
          b.weaveScale = 6;
          b.weaveMag = 1;
        });
      }));
    });

    this.antumbra = cfg(new UnitType('antumbra'), (u) => {
      u.entityComponents = ['Unitc'];
      u.speed = 0.8;
      u.accel = 0.04;
      u.drag = 0.04;
      u.rotateSpeed = 1.9;
      u.flying = true;
      u.lowAltitude = true;
      u.health = 7200;
      u.armor = 17; // Java v160.8: armor 9 -> 17 (UnitTypes.java L1195)
      u.engineOffset = 21;
      u.engineSize = 5.3;
      u.hitSize = 46;
      u.targetFlags = ['generator', 'core', null];

      u.loopSound = 'loopHover';

      const missiles = cfg(new MissileBulletType(2.7, 18), (b) => {
        b.width = 8;
        b.height = 8;
        b.shrinkY = 0;
        b.drag = -0.01;
        b.splashDamageRadius = 20;
        b.splashDamage = 37;
        b.ammoMultiplier = 4;
        b.lifetime = 50;
        b.hitEffect = 'blastExplosion';
        b.despawnEffect = 'blastExplosion';

        b.status = StatusEffects.blasted;
        b.statusDuration = 60;
      });

      u.weapons.push(
        cfg(new Weapon('missiles-mount'), (w) => {
          w.y = 8;
          w.x = 17;
          w.reload = 20;
          w.ejectEffect = 'casing1';
          w.rotateSpeed = 8;
          w.bullet = missiles;
          w.shootSound = 'shootMissile';
          w.rotate = true;
          w.shadow = 6;
        }),
        cfg(new Weapon('missiles-mount'), (w) => {
          w.y = -8;
          w.x = 17;
          w.reload = 35;
          w.rotateSpeed = 8;
          w.ejectEffect = 'casing1';
          w.bullet = missiles;
          w.shootSound = 'shootMissile';
          w.rotate = true;
          w.shadow = 6;
        }),
        cfg(new Weapon('large-bullet-mount'), (w) => {
          w.y = 2;
          w.x = 10;
          w.shootY = 10;
          w.reload = 12;
          w.shake = 1;
          w.rotateSpeed = 2;
          w.ejectEffect = 'casing1';
          w.shootSound = 'shootSpectre';
          w.rotate = true;
          w.shadow = 8;
          w.bullet = cfg(new BasicBulletType(7, 55), (b) => {
            b.width = 12;
            b.height = 18;
            b.lifetime = 25;
            b.shootEffect = 'shootBig';
          });
        }),
      );
    });

    this.eclipse = cfg(new UnitType('eclipse'), (u) => {
      u.entityComponents = ['Unitc'];
      u.speed = 0.54;
      u.accel = 0.04;
      u.drag = 0.04;
      u.rotateSpeed = 1;
      u.flying = true;
      u.lowAltitude = true;
      u.health = 22000;
      u.engineOffset = 38;
      u.engineSize = 7.3;
      u.hitSize = 58;
      u.armor = 22; // Java v160.8: armor 13 -> 22 (UnitTypes.java L1274)
      u.targetFlags = ['reactor', 'battery', 'core', null];

      u.loopSound = 'loopHover';

      const fragBullet = bt(cfg(new FlakBulletType(4, 15), (b) => {
        b.shootEffect = 'shootBig';
        b.ammoMultiplier = 4;
        b.splashDamage = 65;
        b.splashDamageRadius = 25;
        b.collidesGround = true;
        b.lifetime = 47;

        b.status = StatusEffects.blasted;
        b.statusDuration = 60;
      }));

      u.weapons.push(
        cfg(new Weapon('large-laser-mount'), (w) => {
          w.shake = 4;
          w.shootY = 9;
          w.x = 18;
          w.y = 5;
          w.rotateSpeed = 2;
          w.reload = 45;
          w.recoil = 4;
          w.shootSound = 'shootEclipse';
          w.shadow = 20;
          w.rotate = true;

          w.bullet = cfg(new LaserBulletType(), (b) => {
            b.damage = 115;
            b.sideAngle = 20;
            b.sideWidth = 1.5;
            b.sideLength = 80;
            b.width = 25;
            b.length = 230;
            b.shootEffect = 'shockwave';
            b.colors = [hexc('ec7458aa'), hexc('ff9c5a'), Color.white.cpy()];
          });
        }),
        cfg(new Weapon('large-artillery'), (w) => {
          w.x = 11;
          w.y = 27;
          w.rotateSpeed = 2;
          w.reload = 9;
          w.shootSound = 'shootCyclone';
          w.shadow = 7;
          w.rotate = true;
          w.recoil = 0.5;
          w.shootY = 7.25;
          w.bullet = fragBullet;
        }),
        cfg(new Weapon('large-artillery'), (w) => {
          w.y = -13;
          w.x = 20;
          w.reload = 12;
          w.ejectEffect = 'casing1';
          w.rotateSpeed = 7;
          w.shake = 1;
          w.shootSound = 'shootCyclone';
          w.rotate = true;
          w.shadow = 12;
          w.shootY = 7.25;
          w.bullet = fragBullet;
        }),
      );
    });

    // endregion
    // region air support (mono, poly, mega, quad, oct)

    this.mono = cfg(new UnitType('mono'), (u) => {
      u.entityComponents = ['Unitc'];
      u.defaultCommand = 'mine'; // Java: UnitCommand.mineCommand name='mine' (ai/UnitCommand.java L87)

      u.flying = true;
      u.drag = 0.06;
      u.accel = 0.12;
      u.speed = 1.5;
      u.health = 100;
      u.engineSize = 1.8;
      u.engineOffset = 5.7;
      u.range = 50;
      u.isEnemy = false;
      u.controlSelectGlobal = false;
      u.wreckSoundVolume = 0.7;
      u.deathSoundVolume = 0.7;

      u.mineTier = 1;
      u.mineSpeed = 2.5;
    });

    this.poly = cfg(new UnitType('poly'), (u) => {
      u.entityComponents = ['Unitc'];
      u.defaultCommand = 'rebuild'; // Java: UnitCommand.rebuildCommand name='rebuild' (ai/UnitCommand.java L81)

      u.flying = true;
      u.drag = 0.05;
      u.speed = 2.6;
      u.rotateSpeed = 15;
      u.accel = 0.1;
      u.range = 130;
      u.health = 400;
      u.buildSpeed = 0.4; // Java v160.8: 0.5 -> 0.4 (UnitTypes.java L1374)
      u.engineOffset = 6.5;
      u.hitSize = 9;
      u.lowAltitude = true;

      u.mineTier = 2;
      u.mineSpeed = 3.5;
      u.wreckSoundVolume = 0.9;

      u.abilities.push(new RepairFieldAbility(5, 60 * 8, 50));

      u.weapons.push(cfg(new Weapon('poly-weapon'), (w) => {
        w.top = false;
        w.y = -2.5;
        w.x = 3.75;
        w.reload = 30;
        w.ejectEffect = 'none';
        w.recoil = 2;
        w.shootSound = 'shootMissilePlasmaShort';
        w.velocityRnd = 0.5;
        w.inaccuracy = 15;
        w.alternate = true;

        w.bullet = cfg(new MissileBulletType(4, 12), (b) => {
          b.homingPower = 0.08;
          b.weaveMag = 4;
          b.weaveScale = 4;
          b.lifetime = 50;
          b.scaleKeepVelocity = true;
          b.shootEffect = 'shootHeal';
          b.smokeEffect = 'hitLaser';
          b.hitEffect = 'hitLaser';
          b.despawnEffect = 'hitLaser';
          b.frontColor = Color.white.cpy();
          b.hitSound = 'none';

          b.healPercent = 5.5;
          b.collidesTeam = true;
          b.reflectable = false;
          b.backColor = Pal.heal.cpy();
          b.trailColor = Pal.heal.cpy();
        });
      }));
    });

    this.mega = cfg(new UnitType('mega'), (u) => {
      u.entityComponents = ['Unitc', 'Payloadc'];
      u.defaultCommand = 'repair'; // Java: UnitCommand.repairCommand name='repair' (ai/UnitCommand.java L80)

      u.mineTier = 3;
      u.mineSpeed = 4;
      u.health = 460;
      u.armor = 3;
      u.speed = 2.5;
      u.accel = 0.06;
      u.drag = 0.017;
      u.lowAltitude = true;
      u.flying = true;
      u.engineOffset = 10.5;
      u.faceTarget = false;
      u.hitSize = 16.05;
      u.engineSize = 3;
      u.payloadCapacity = (2 * 2) * Vars.tilePayload;
      u.buildSpeed = 2.6;
      u.isEnemy = false;

      u.weapons.push(
        cfg(new Weapon('heal-weapon-mount'), (w) => {
          w.shootSound = 'shootLaser';
          w.reload = 24;
          w.x = 8;
          w.y = -6;
          w.rotate = true;
          w.bullet = cfg(new LaserBoltBulletType(5.2, 10), (b) => {
            b.lifetime = 35;
            b.healPercent = 5.5;
            b.collidesTeam = true;
            b.backColor = Pal.heal.cpy();
            b.frontColor = Color.white.cpy();
          });
        }),
        cfg(new Weapon('heal-weapon-mount'), (w) => {
          w.shootSound = 'shootLaser';
          w.reload = 15;
          w.x = 4;
          w.y = 5;
          w.rotate = true;
          w.bullet = cfg(new LaserBoltBulletType(5.2, 8), (b) => {
            b.lifetime = 35;
            b.healPercent = 3;
            b.collidesTeam = true;
            b.backColor = Pal.heal.cpy();
            b.frontColor = Color.white.cpy();
          });
        }),
      );
    });

    this.quad = cfg(new UnitType('quad'), (u) => {
      u.entityComponents = ['Unitc', 'Payloadc'];
      u.armor = 10; // Java v160.8: armor 8 -> 10 (UnitTypes.java L1474)
      u.health = 6000;
      u.speed = 1.2;
      u.rotateSpeed = 2;
      u.accel = 0.05;
      u.drag = 0.017;
      u.lowAltitude = false;
      u.flying = true;
      u.autoDropBombs = true;
      u.circleTarget = true;
      u.engineOffset = 13;
      u.engineSize = 7;
      u.faceTarget = false;
      u.hitSize = 36;
      u.payloadCapacity = (3 * 3) * Vars.tilePayload;
      u.buildSpeed = 2.5;
      u.buildBeamOffset = 23;
      u.range = 140;
      u.targetAir = false;
      u.targetFlags = ['battery', 'factory', null];

      u.loopSound = 'loopHover';

      u.weapons.push(cfg(new Weapon(), (w) => {
        w.x = 0;
        w.y = 0;
        w.mirror = false;
        w.reload = 55;
        w.minShootVelocity = 0.01;

        w.soundPitchMin = 1;
        w.shootSound = 'shootQuad';

        // NOTE: shootCone / ejectEffect / ignoreRotation are WEAPON fields set
        // from inside the Java bullet initializer (lexical scoping).
        w.shootCone = 180;
        w.ejectEffect = 'none';
        w.ignoreRotation = true;

        w.bullet = cfg(new BasicBulletType(), (b) => {
          b.sprite = 'large-bomb';
          b.width = 120 / 4;
          b.height = 120 / 4;

          b.maxRange = 30;

          b.backColor = Pal.heal.cpy();
          b.frontColor = Color.white.cpy();
          b.mixColorTo = Color.white.cpy();

          b.hitSound = 'explosionQuad';
          b.hitSoundVolume = 0.9;

          b.hitShake = 4;

          b.collidesAir = false;

          b.lifetime = 70;

          b.despawnEffect = 'greenBomb';
          b.hitEffect = 'massiveExplosion';
          b.keepVelocity = false;
          b.spin = 2;

          b.shrinkX = 0.7;
          b.shrinkY = 0.7;

          b.speed = 0;
          b.collides = false;

          b.healPercent = 15;
          b.splashDamage = 220;
          b.splashDamageRadius = 80;
          b.damage = 220 * 0.7; // splashDamage * 0.7
        });
      }));
    });

    this.oct = cfg(new UnitType('oct'), (u) => {
      u.entityComponents = ['Unitc', 'Payloadc'];
      u.aiControllerName = 'defender';

      u.armor = 20; // Java v160.8: armor 16 -> 20 (UnitTypes.java L1550)
      u.health = 24000;
      u.speed = 0.8;
      u.rotateSpeed = 1;
      u.accel = 0.04;
      u.drag = 0.018;
      u.flying = true;
      u.engineOffset = 46;
      u.engineSize = 7.8;
      u.faceTarget = false;
      u.hitSize = 66;
      u.payloadCapacity = (5.5 * 5.5) * Vars.tilePayload;
      u.buildSpeed = 4;
      u.drawShields = false;
      u.lowAltitude = true;
      u.buildBeamOffset = 43;

      u.loopSound = 'loopHover';

      u.abilities.push(
        cfg(new ForceFieldAbility(140, 4, 7000, 60 * 8, 8, 0), (a) => {
          a.breakSound = 'shieldBreak';
        }),
        new RepairFieldAbility(130, 60 * 2, 140),
      );
    });

    // endregion
    // region naval attack (risso, minke, bryde, sei, omura)

    this.risso = cfg(new UnitType('risso'), (u) => {
      u.entityComponents = ['Unitc', 'WaterMovec'];
      u.speed = 1.1;
      u.drag = 0.13;
      u.hitSize = 10;
      u.health = 280;
      u.armor = 2;
      u.accel = 0.4;
      u.rotateSpeed = 3.3;
      u.faceTarget = false;

      u.trailLength = 20;
      u.waveTrailX = 4;
      u.trailScl = 1.3;

      u.moveSoundVolume = 0.4;
      u.moveSound = 'shipMove';

      u.weapons.push(cfg(new Weapon('mount-weapon'), (w) => {
        w.reload = 13;
        w.x = 4;
        w.shootY = 4;
        w.y = 1.5;
        w.rotate = true;
        w.ejectEffect = 'casing1';
        w.bullet = cfg(new BasicBulletType(2.5, 9), (b) => {
          b.width = 7;
          b.height = 9;
          b.lifetime = 60;
          b.ammoMultiplier = 2;
        });
      }));

      u.weapons.push(cfg(new Weapon('missiles-mount'), (w) => {
        w.mirror = false;
        w.reload = 25;
        w.x = 0;
        w.y = -5;
        w.rotate = true;
        w.ejectEffect = 'casing1';
        w.shootSound = 'shootMissileShort';
        w.bullet = cfg(new MissileBulletType(2.7, 12, 'missile'), (b) => {
          b.keepVelocity = true;
          b.width = 8;
          b.height = 8;
          b.shrinkY = 0;
          b.drag = -0.003;
          b.homingRange = 60;
          b.splashDamageRadius = 25;
          b.splashDamage = 10;
          b.lifetime = 65;
          b.trailColor = Color.gray.cpy();
          b.backColor = Pal.bulletYellowBack.cpy();
          b.frontColor = Pal.bulletYellow.cpy();
          b.hitEffect = 'blastExplosion';
          b.despawnEffect = 'blastExplosion';
          b.weaveScale = 8;
          b.weaveMag = 2;
        });
      }));
    });

    this.minke = cfg(new UnitType('minke'), (u) => {
      u.entityComponents = ['Unitc', 'WaterMovec'];
      u.health = 600;
      u.speed = 0.9;
      u.drag = 0.15;
      u.hitSize = 13;
      u.armor = 4;
      u.accel = 0.3;
      u.rotateSpeed = 2.6;
      u.faceTarget = false;

      u.moveSoundVolume = 0.55;
      u.moveSoundPitchMin = 0.9;
      u.moveSoundPitchMax = 0.9;
      u.moveSound = 'shipMove';

      u.trailLength = 20;
      u.waveTrailX = 5.5;
      u.waveTrailY = -4;
      u.trailScl = 1.9;

      u.weapons.push(
        cfg(new Weapon('mount-weapon'), (w) => {
          w.reload = 10;
          w.x = 5;
          w.y = 3.5;
          w.rotate = true;
          w.rotateSpeed = 5;
          w.inaccuracy = 8;
          w.ejectEffect = 'casing1';
          w.shootSound = 'shootDuo';
          w.bullet = bt(cfg(new FlakBulletType(4.2, 3), (b) => {
            b.lifetime = 52.5;
            b.ammoMultiplier = 4;
            b.shootEffect = 'shootSmall';
            b.width = 6;
            b.height = 8;
            b.hitEffect = 'flakExplosion';
            b.splashDamage = 27 * 1.5;
            b.splashDamageRadius = 15;
          }));
        }),

        cfg(new Weapon('artillery-mount'), (w) => {
          w.reload = 30;
          w.x = 5;
          w.y = -5;
          w.rotate = true;
          w.inaccuracy = 2;
          w.rotateSpeed = 2;
          w.shake = 1.5;
          w.ejectEffect = 'casing2';
          w.shootSound = 'shootArtillerySmall';
          w.bullet = bt(cfg(new ArtilleryBulletType(3, 20, 'shell'), (b) => {
            b.hitEffect = 'flakExplosion';
            b.knockback = 0.8;
            b.lifetime = 73.5;
            b.width = 11;
            b.height = 11;
            b.collidesTiles = false;
            b.splashDamageRadius = 30 * 0.75;
            b.splashDamage = 40;
          }));
        }),
      );
    });

    this.bryde = cfg(new UnitType('bryde'), (u) => {
      u.entityComponents = ['Unitc', 'WaterMovec'];
      u.health = 910;
      u.speed = 0.85;
      u.accel = 0.2;
      u.rotateSpeed = 1.8;
      u.drag = 0.17;
      u.hitSize = 20;
      u.armor = 7;
      u.faceTarget = false;

      u.moveSoundVolume = 0.7;
      u.moveSoundPitchMin = 0.77;
      u.moveSoundPitchMax = 0.77;
      u.moveSound = 'shipMove';

      u.trailLength = 22;
      u.waveTrailX = 7;
      u.waveTrailY = -9;
      u.trailScl = 1.5;

      u.abilities.push(new ShieldRegenFieldAbility(20, 40, 60 * 4, 60));

      u.weapons.push(
        cfg(new Weapon('large-artillery'), (w) => {
          w.reload = 65;
          w.mirror = false;
          w.x = 0;
          w.y = -3.5;
          w.rotateSpeed = 1.7;
          w.rotate = true;
          w.shootY = 7;
          w.shake = 5;
          w.recoil = 4;
          w.shadow = 12;

          w.inaccuracy = 3;
          w.ejectEffect = 'casing3';
          w.shootSound = 'shootArtillery';

          w.bullet = bt(cfg(new ArtilleryBulletType(3.2, 15), (b) => {
            b.trailMult = 0.8;
            b.hitEffect = 'massiveExplosion';
            b.knockback = 1.5;
            b.lifetime = 84;
            b.height = 15.5;
            b.width = 15;
            b.collidesTiles = false;
            b.splashDamageRadius = 40;
            b.splashDamage = 70;
            b.backColor = Pal.missileYellowBack.cpy();
            b.frontColor = Pal.missileYellow.cpy();
            b.trailEffect = 'artilleryTrail';
            b.trailSize = 6;
            b.hitShake = 4;

            b.shootEffect = 'shootBig2';

            b.status = StatusEffects.blasted;
            b.statusDuration = 60;
          }));
        }),

        cfg(new Weapon('missiles-mount'), (w) => {
          w.reload = 20;
          w.x = 8.5;
          w.y = -9;

          w.shadow = 6;

          w.rotateSpeed = 4;
          w.rotate = true;
          w.shoot.shots = 2;
          w.shoot.shotDelay = 3;

          w.inaccuracy = 5;
          w.velocityRnd = 0.1;
          w.shootSound = 'shootMissileShort';

          w.ejectEffect = 'none';
          w.bullet = cfg(new MissileBulletType(2.7, 12), (b) => {
            b.width = 8;
            b.height = 8;
            b.shrinkY = 0;
            b.drag = -0.003;
            b.homingRange = 60;
            b.keepVelocity = false;
            b.splashDamageRadius = 25;
            b.splashDamage = 10;
            b.lifetime = 70;
            b.trailColor = Color.gray.cpy();
            b.backColor = Pal.bulletYellowBack.cpy();
            b.frontColor = Pal.bulletYellow.cpy();
            b.hitEffect = 'blastExplosion';
            b.despawnEffect = 'blastExplosion';
            b.weaveScale = 8;
            b.weaveMag = 1;
          });
        }),
      );
    });

    this.sei = cfg(new UnitType('sei'), (u) => {
      u.entityComponents = ['Unitc', 'WaterMovec'];
      u.health = 11000;
      u.armor = 12;

      u.speed = 0.73;
      u.drag = 0.17;
      u.hitSize = 39;
      u.accel = 0.2;
      u.rotateSpeed = 1.3;
      u.faceTarget = false;

      u.moveSoundVolume = 1;
      u.moveSound = 'shipMoveBig';
      u.moveSoundPitchMin = 0.95;
      u.moveSoundPitchMax = 0.95;

      u.trailLength = 50;
      u.waveTrailX = 18;
      u.waveTrailY = -21;
      u.trailScl = 3;

      u.weapons.push(
        cfg(new Weapon('sei-launcher'), (w) => {
          w.x = 0;
          w.y = 0;
          w.rotate = true;
          w.rotateSpeed = 4;
          w.mirror = false;

          w.shadow = 20;

          w.shootY = 4.5;
          w.recoil = 4;
          w.reload = 45;
          w.velocityRnd = 0.4;
          w.inaccuracy = 7;
          w.ejectEffect = 'none';
          w.shake = 1;
          w.shootSound = 'shootMissileLong';

          w.shoot = cfg(new ShootAlternate(), (s) => {
            s.shots = 6;
            s.shotDelay = 1.5;
            s.spread = 4;
            s.barrels = 3;
          });

          w.bullet = cfg(new MissileBulletType(4.2, 42), (b) => {
            b.homingPower = 0.12;
            b.width = 8;
            b.height = 8;
            b.shrinkX = 0;
            b.shrinkY = 0;
            b.drag = -0.003;
            b.homingRange = 80;
            b.keepVelocity = false;
            b.splashDamageRadius = 35;
            b.splashDamage = 45;
            b.lifetime = 62;
            b.trailColor = Pal.bulletYellowBack.cpy();
            b.backColor = Pal.bulletYellowBack.cpy();
            b.frontColor = Pal.bulletYellow.cpy();
            b.hitEffect = 'blastExplosion';
            b.despawnEffect = 'blastExplosion';
            b.weaveScale = 8;
            b.weaveMag = 2;
          });
        }),

        cfg(new Weapon('large-bullet-mount'), (w) => {
          w.reload = 60;
          w.cooldownTime = 90;
          w.x = 70 / 4;
          w.y = -66 / 4;
          w.rotateSpeed = 4;
          w.rotate = true;
          w.shootY = 7;
          w.shake = 2;
          w.recoil = 3;
          w.shadow = 12;
          w.ejectEffect = 'casing3';
          w.shootSound = 'shootSpectre';

          w.shoot.shots = 3;
          w.shoot.shotDelay = 4;

          w.inaccuracy = 1;
          w.bullet = cfg(new BasicBulletType(7, 57), (b) => {
            b.width = 13;
            b.height = 19;
            b.shootEffect = 'shootBig';
            b.lifetime = 35;
          });
        }),
      );
    });

    this.omura = cfg(new UnitType('omura'), (u) => {
      u.entityComponents = ['Unitc', 'WaterMovec'];
      u.health = 22000;
      u.speed = 0.62;
      u.drag = 0.18;
      u.hitSize = 58;
      u.armor = 16;
      u.accel = 0.19;
      u.rotateSpeed = 0.9;
      u.faceTarget = false;

      u.moveSoundVolume = 1.1;
      u.moveSound = 'shipMoveBig';
      u.moveSoundPitchMin = 0.9;
      u.moveSoundPitchMax = 0.9;

      u.trailLength = 70;
      u.waveTrailX = 23;
      u.waveTrailY = -32;
      u.trailScl = 3.5;

      u.weapons.push(cfg(new Weapon('omura-cannon'), (w) => {
        w.reload = 110;
        w.cooldownTime = 90;
        w.mirror = false;
        w.x = 0;
        w.y = -3.5;
        w.rotateSpeed = 1.4;
        w.rotate = true;
        w.shootY = 23;
        w.shake = 6;
        w.recoil = 10.5;
        w.shadow = 50;
        w.shootSound = 'shootOmura';

        w.ejectEffect = 'none';

        w.bullet = cfg(new RailBulletType(), (b) => {
          b.shootEffect = 'railShoot';
          b.length = 500;
          b.pointEffectSpace = 60;
          b.pierceEffect = 'railHit';
          b.pointEffect = 'railTrail';
          b.hitEffect = 'massiveExplosion';
          b.smokeEffect = 'shootBig2';
          b.damage = 1250;
          b.pierceDamageFactor = 0.5;
        });
      }));
    });

    // endregion
    // region naval support (retusa, oxynoe, cyerce, aegires, navanax)

    this.retusa = cfg(new UnitType('retusa'), (u) => {
      u.entityComponents = ['Unitc', 'WaterMovec'];
      u.speed = 0.9;
      u.drag = 0.14;
      u.hitSize = 11;
      u.health = 270;
      u.accel = 0.4;
      u.rotateSpeed = 5;
      u.trailLength = 20;
      u.waveTrailX = 5;
      u.trailScl = 1.3;
      u.faceTarget = false;
      u.range = 100;
      u.armor = 3;

      u.moveSoundVolume = 0.4;
      u.moveSound = 'shipMove';

      u.buildSpeed = 1.5;
      u.rotateToBuilding = false;

      u.weapons.push(cfg(new RepairBeamWeapon('repair-beam-weapon-center'), (wr) => {
        const w = wr as RepairBeamWeapon;
        w.x = 0;
        w.y = -5.5;
        w.shootY = 6;
        w.beamWidth = 0.8;
        w.mirror = false;
        w.repairSpeed = 0.75;

        w.bullet = cfg(new PlainBulletType(), (b) => {
          b.maxRange = 120;
        });
      }));

      u.weapons.push(cfg(new Weapon('retusa-weapon'), (w) => {
        w.shootSound = 'shootLaser';
        w.reload = 22;
        w.x = 4.5;
        w.y = -3.5;
        w.rotateSpeed = 5;
        w.mirror = true;
        w.rotate = true;
        w.bullet = cfg(new LaserBoltBulletType(5.2, 12), (b) => {
          b.lifetime = 30;
          b.healPercent = 5.5;
          b.collidesTeam = true;
          b.backColor = Pal.heal.cpy();
          b.frontColor = Color.white.cpy();
        });
      }));

      u.weapons.push(cfg(new Weapon(), (w) => {
        w.mirror = false;
        w.rotate = true;
        w.reload = 90;
        w.x = 0;
        w.y = 0;
        w.shootX = 0;
        w.shootY = 0;
        w.shootSound = 'shootRetusa';
        w.rotateSpeed = 180;
        w.shootSoundVolume = 0.9;

        w.shoot.shots = 3;
        w.shoot.shotDelay = 7;

        // WEAPON fields set from inside the Java bullet initializer:
        w.ignoreRotation = true;
        w.ejectEffect = 'none';

        w.bullet = cfg(new BasicBulletType(), (b) => {
          b.sprite = 'mine-bullet';
          b.width = 8;
          b.height = 8;
          // b.layer = Layer.scorch — BulletType.layer is not in the port (visual)
          b.shootEffect = 'none';
          b.smokeEffect = 'none';

          b.maxRange = 50;

          b.healPercent = 4;

          b.backColor = Pal.heal.cpy();
          b.frontColor = Color.white.cpy();
          b.mixColorTo = Color.white.cpy();

          b.hitSound = 'explosionPlasmaSmall';
          b.underwater = true;

          b.hitSize = 22;

          b.collidesAir = false;

          b.lifetime = 87;

          b.hitEffect = 'blastExplosion'; // MultiEffect(blastExplosion, greenCloud)
          b.keepVelocity = false;

          b.shrinkX = 0;
          b.shrinkY = 0;

          b.inaccuracy = 2;
          b.weaveMag = 5;
          b.weaveScale = 4;
          b.speed = 0.7;
          b.drag = -0.017;
          b.homingPower = 0.05;
          b.collideFloor = true;
          b.trailColor = Pal.heal.cpy();
          b.trailWidth = 3;
          b.trailLength = 8;

          b.splashDamage = 40;
          b.splashDamageRadius = 32;
        });
      }));
    });

    this.oxynoe = cfg(new UnitType('oxynoe'), (u) => {
      u.entityComponents = ['Unitc', 'WaterMovec'];
      u.health = 560;
      u.speed = 0.83;
      u.drag = 0.14;
      u.hitSize = 14;
      u.armor = 4;
      u.accel = 0.4;
      u.rotateSpeed = 4;
      u.faceTarget = false;

      u.moveSoundVolume = 0.55;
      u.moveSoundPitchMin = 0.9;
      u.moveSoundPitchMax = 0.9;
      u.moveSound = 'shipMove';

      u.trailLength = 22;
      u.waveTrailX = 5.5;
      u.waveTrailY = -4;
      u.trailScl = 1.9;

      u.abilities.push(new StatusFieldAbility(StatusEffects.overclock, 60 * 6, 60 * 6, 60));

      u.buildSpeed = 2;
      u.rotateToBuilding = false;

      u.weapons.push(
        cfg(new Weapon('plasma-mount-weapon'), (w) => {
          w.reload = 5;
          w.x = 4.5;
          w.y = 6.5;
          w.rotate = true;
          w.rotateSpeed = 5;
          w.inaccuracy = 10;
          w.ejectEffect = 'casing1'; // (overridden to 'none' by the bullet init below — Java ordering)
          w.shootSound = 'shootFlamePlasma';
          w.shootSoundVolume = 0.9;
          w.shootCone = 30;

          w.bullet = cfg(new PlainBulletType(3.4, 23), (b) => {
            b.healPercent = 1.5;
            b.collidesTeam = true;
            b.ammoMultiplier = 3;
            b.hitSize = 7;
            b.lifetime = 18;
            b.pierce = true;
            b.collidesAir = false;
            b.statusDuration = 60 * 4;
            b.hitEffect = 'hitFlamePlasma';
            b.despawnEffect = 'none';
            b.status = StatusEffects.burning;
            b.keepVelocity = false;
            b.hittable = false;
            b.shootEffect = 'none'; // custom inline Effect (visual-only)
          });

          // Java: `ejectEffect = Fx.none` inside the bullet initializer targets
          // this weapon (BulletType has no ejectEffect field).
          w.ejectEffect = 'none';
        }),

        cfg(new PointDefenseWeapon('point-defense-mount'), (w) => {
          w.mirror = false;
          w.x = 0;
          w.y = 1;
          w.reload = 9;
          w.targetInterval = 10;
          w.targetSwitchInterval = 15;

          w.bullet = cfg(new PlainBulletType(), (b) => {
            b.shootEffect = 'sparkShoot';
            b.hitEffect = 'pointHit';
            b.maxRange = 100;
            b.damage = 17;
          });
        }),
      );
    });

    this.cyerce = cfg(new UnitType('cyerce'), (u) => {
      u.entityComponents = ['Unitc', 'WaterMovec'];
      u.health = 870;
      u.speed = 0.86;
      u.accel = 0.22;
      u.rotateSpeed = 2.6;
      u.drag = 0.16;
      u.hitSize = 20;
      u.armor = 6;
      u.faceTarget = false;

      u.moveSoundVolume = 0.7;
      u.moveSoundPitchMin = 0.77;
      u.moveSoundPitchMax = 0.77;
      u.moveSound = 'shipMove';

      u.trailLength = 23;
      u.waveTrailX = 9;
      u.waveTrailY = -9;
      u.trailScl = 2;

      u.buildSpeed = 2;
      u.rotateToBuilding = false;

      u.weapons.push(cfg(new RepairBeamWeapon('repair-beam-weapon-center'), (wr) => {
        const w = wr as RepairBeamWeapon;
        w.x = 11;
        w.y = -10;
        w.shootY = 6;
        w.beamWidth = 0.8;
        w.repairSpeed = 0.7;

        w.bullet = cfg(new PlainBulletType(), (b) => {
          b.maxRange = 130;
        });
      }));

      u.weapons.push(cfg(new Weapon('plasma-missile-mount'), (w) => {
        w.reload = 60;
        w.x = 9;
        w.y = 3;

        w.shadow = 5;

        w.rotateSpeed = 4;
        w.rotate = true;
        w.inaccuracy = 1;
        w.velocityRnd = 0.1;
        w.shootSound = 'shootMissilePlasma';

        w.ejectEffect = 'none';
        w.bullet = bt(cfg(new FlakBulletType(2.5, 25), (b) => {
          b.sprite = 'missile-large';
          // for targeting
          b.collidesGround = true;
          b.collidesAir = true;
          b.explodeRange = 40;
          b.width = 12;
          b.height = 12;
          b.shrinkY = 0;
          b.drag = -0.003;
          b.homingRange = 60;
          b.keepVelocity = false;
          b.lightRadius = 60;
          b.lightOpacity = 0.7;
          b.lightColor = Pal.heal.cpy();
          b.despawnSound = 'explosion';

          b.splashDamageRadius = 30;
          b.splashDamage = 25;

          b.lifetime = 80;
          b.backColor = Pal.heal.cpy();
          b.frontColor = Color.white.cpy();

          b.hitEffect = 'explosion'; // custom ExplosionEffect (visual-only)

          b.weaveScale = 8;
          b.weaveMag = 1;

          b.trailColor = Pal.heal.cpy();
          b.trailWidth = 4.5;
          b.trailLength = 29;

          b.fragBullets = 7;
          b.fragVelocityMin = 0.3;

          b.fragBullet = cfg(new MissileBulletType(3.9, 11), (fb) => {
            fb.homingPower = 0.2;
            fb.weaveMag = 4;
            fb.weaveScale = 4;
            fb.lifetime = 60;
            fb.keepVelocity = false;
            fb.shootEffect = 'shootHeal';
            fb.smokeEffect = 'hitLaser';
            fb.splashDamage = 13;
            fb.splashDamageRadius = 20;
            fb.frontColor = Color.white.cpy();
            fb.hitSound = 'none';

            fb.lightColor = Pal.heal.cpy();
            fb.lightRadius = 40;
            fb.lightOpacity = 0.7;

            fb.trailColor = Pal.heal.cpy();
            fb.trailWidth = 2.5;
            fb.trailLength = 20;
            fb.trailChance = -1;

            fb.healPercent = 2.8;
            fb.collidesTeam = true;
            fb.backColor = Pal.heal.cpy();

            fb.despawnEffect = 'none';
            fb.hitEffect = 'explosion'; // custom ExplosionEffect (visual-only)
          });
        }));
      }));
    });

    this.aegires = cfg(new UnitType('aegires'), (u) => {
      u.entityComponents = ['Unitc', 'WaterMovec'];
      u.health = 12000;
      u.armor = 12;

      u.speed = 0.7;
      u.drag = 0.17;
      u.hitSize = 44;
      u.accel = 0.2;
      u.rotateSpeed = 1.4;
      u.faceTarget = false;

      u.moveSoundVolume = 1;
      u.moveSound = 'shipMoveBig';
      u.moveSoundPitchMin = 0.95;
      u.moveSoundPitchMax = 0.95;

      // clip size is massive due to energy field
      u.clipSize = 250;

      u.trailLength = 50;
      u.waveTrailX = 18;
      u.waveTrailY = -17;
      u.trailScl = 3.2;

      u.buildSpeed = 3;
      u.rotateToBuilding = false;
      u.range = 180;
      u.maxRange = 180;

      u.abilities.push(cfg(new EnergyFieldAbility(40, 65, 180), (a) => {
        a.statusDuration = 60 * 6;
        a.maxTargets = 25;
        a.healPercent = 1.5;
        a.sameTypeHealMult = 0.5;
      }));

      for (const mountY of [-18, 14]) {
        u.weapons.push(cfg(new PointDefenseWeapon('point-defense-mount'), (w) => {
          w.x = 12.5;
          w.y = mountY;
          w.reload = 4;
          w.targetInterval = 8;
          w.targetSwitchInterval = 8;

          w.bullet = cfg(new PlainBulletType(), (b) => {
            b.shootEffect = 'sparkShoot';
            b.hitEffect = 'pointHit';
            b.maxRange = 180;
            b.damage = 30;
          });
        }));
      }
    });

    this.navanax = cfg(new UnitType('navanax'), (u) => {
      u.entityComponents = ['Unitc', 'WaterMovec'];
      u.health = 20000;
      u.speed = 0.65;
      u.drag = 0.17;
      u.hitSize = 58;
      u.armor = 20; // Java v160.8: armor 16 -> 20 (UnitTypes.java L2330)
      u.accel = 0.2;
      u.rotateSpeed = 1.1;
      u.faceTarget = false;

      u.moveSoundVolume = 1.1;
      u.moveSound = 'shipMoveBig';
      u.moveSoundPitchMin = 0.9;
      u.moveSoundPitchMax = 0.9;

      u.trailLength = 70;
      u.waveTrailX = 23;
      u.waveTrailY = -32;
      u.trailScl = 3.5;

      u.buildSpeed = 3.5;
      u.rotateToBuilding = false;

      u.weapons.push(cfg(new Weapon('emp-cannon-mount'), (w) => {
        w.rotate = true;

        w.x = 70 / 4;
        w.y = -26 / 4;

        w.reload = 65;
        w.shake = 3;
        w.rotateSpeed = 2;
        w.shadow = 30;
        w.shootY = 7;
        w.recoil = 4;
        w.cooldownTime = 65 - 10; // reload - 10
        w.shootSound = 'shootNavanax';

        w.bullet = cfg(new EmpBulletType(), (b) => {
          const rad = 100;

          b.scaleLife = true;
          b.lightOpacity = 0.7;
          b.unitDamageScl = 0.8;
          b.healPercent = 20;
          b.timeIncrease = 3;
          b.timeDuration = 60 * 20;
          b.powerDamageScl = 3;
          b.damage = 110; // Java v160.8: 60 -> 110 (UnitTypes.java L2372)
          b.hitColor = Pal.heal.cpy();
          b.lightColor = Pal.heal.cpy();
          b.lightRadius = 70;
          // b.clipSize = 250 — BulletType has no clipSize field (visual-only)
          b.shootEffect = 'hitEmpSpark';
          b.smokeEffect = 'shootBigSmoke2';
          b.lifetime = 60;
          b.sprite = 'circle-bullet';
          b.backColor = Pal.heal.cpy();
          b.frontColor = Color.white.cpy();
          b.width = 12;
          b.height = 12;
          b.shrinkY = 0;
          b.speed = 5;
          b.trailLength = 20;
          b.trailWidth = 6;
          b.trailColor = Pal.heal.cpy();
          b.trailInterval = 3;
          b.splashDamage = 110; // Java v160.8: 70 -> 110 (UnitTypes.java L2389)
          b.splashDamageRadius = rad;
          b.hitShake = 4;
          b.trailRotation = true;
          b.status = StatusEffects.electrified;
          b.hitSound = 'explosionNavanax';

          b.trailEffect = 'none'; // custom Effect (visual-only)
          b.hitEffect = 'none'; // custom Effect (visual-only)
        });
      }));

      for (const mountY of [-117 / 4, 50 / 4]) {
        for (const sign of SIGNS) {
          u.weapons.push(cfg(new Weapon('plasma-laser-mount'), (w) => {
            w.shadow = 20;
            w.controllable = false;
            w.autoTarget = true;
            w.mirror = false;
            w.shake = 3;
            w.shootY = 7;
            w.rotate = true;
            w.x = (84 / 4) * sign;
            w.y = mountY;

            w.targetInterval = 20;
            w.targetSwitchInterval = 35;

            w.rotateSpeed = 3.5;
            w.reload = 170;
            w.recoil = 1;
            w.shootSound = 'beamPlasmaSmall';
            w.initialShootSound = 'shootBeamPlasmaSmall';
            w.continuous = true;
            w.cooldownTime = 170; // reload
            u.immunities.add(StatusEffects.burning); // Java: resolves to the UNIT's immunities

            w.bullet = cfg(new ContinuousLaserBulletType(), (b) => {
              b.maxRange = 90;
              b.damage = 27;
              b.length = 95;
              b.hitEffect = 'hitMeltHeal';
              b.drawSize = 200;
              b.lifetime = 155;
              b.shake = 1;

              b.shootEffect = 'shootHeal';
              b.smokeEffect = 'none';
              b.width = 4;
              b.largeHit = false;

              b.incendChance = 0.03;
              b.incendSpread = 5;
              b.incendAmount = 1;

              b.healPercent = 0.4;
              b.collidesTeam = true;

              b.colors = [Pal.heal.cpy().aof(0.2), Pal.heal.cpy().aof(0.5), Pal.heal.cpy().mulFloat(1.2), Color.white.cpy()];
            });
          }));
        }
      }

      u.abilities.push(cfg(new SuppressionFieldAbility(), (a) => {
        a.orbRadius = 5;
        a.particleSize = 3;
        a.y = -10;
        a.particles = 10;
        a.color = Pal.heal.cpy();
        a.particleColor = Pal.heal.cpy();
        a.effectColor = Pal.heal.cpy();
      }));
    });

    // endregion
    // region core (alpha, beta, gamma)

    this.alpha = cfg(new UnitType('alpha'), (u) => {
      u.entityComponents = ['Unitc'];
      u.aiControllerName = 'ground'; // Java: u.team.isAI() ? BuilderAI : CommandAI
      u.isEnemy = false;

      u.targetBuildingsMobile = false;
      u.lowAltitude = true;
      u.flying = true;
      u.mineSpeed = 6.5;
      u.mineTier = 1;
      u.buildSpeed = 0.5;
      u.drag = 0.05;
      u.speed = 3;
      u.rotateSpeed = 15;
      u.accel = 0.1;
      u.fogRadius = 0;
      u.itemCapacity = 30;
      u.health = 150;
      u.engineOffset = 6;
      u.hitSize = 8;
      u.alwaysUnlocked = true;
      u.wreckSoundVolume = 0.8;
      u.deathSoundVolume = 0.7;

      u.weapons.push(cfg(new Weapon('small-basic-weapon'), (w) => {
        w.reload = 17;
        w.x = 2.75;
        w.y = 1;
        w.top = false;
        w.shootSound = 'shootAlpha';

        w.bullet = cfg(new LaserBoltBulletType(2.5, 11), (b) => {
          b.scaleKeepVelocity = true;
          b.width = 1.5;
          b.height = 4.5;
          b.hitEffect = 'hitBulletColor';
          b.despawnEffect = 'hitBulletColor';
          b.trailWidth = 1.2;
          b.trailLength = 3;
          b.shootEffect = 'shootSmallColor';
          b.smokeEffect = 'hitLaserColor';
          b.backColor = Pal.yellowBoltFront.cpy();
          b.trailColor = Pal.yellowBoltFront.cpy();
          b.hitColor = Pal.yellowBoltFront.cpy();
          b.frontColor = Color.white.cpy();
          b.lightColor = Pal.yellowBoltFront.cpy();

          b.lifetime = 60;
          b.buildingDamageMultiplier = 0; // Java v160.8: 0.01 -> 0 (UnitTypes.java L2539, alpha)
          b.homingPower = 0.02;
        });
      }));
    });

    this.beta = cfg(new UnitType('beta'), (u) => {
      u.entityComponents = ['Unitc'];
      u.aiControllerName = 'ground';
      u.isEnemy = false;

      u.targetBuildingsMobile = false;
      u.flying = true;
      u.mineSpeed = 7;
      u.mineTier = 1;
      u.buildSpeed = 0.75;
      u.drag = 0.05;
      u.speed = 3.3;
      u.rotateSpeed = 17;
      u.accel = 0.1;
      u.fogRadius = 0;
      u.itemCapacity = 50;
      u.health = 170;
      u.engineOffset = 6;
      u.hitSize = 9;
      u.lowAltitude = true;

      u.weapons.push(cfg(new Weapon('small-mount-weapon'), (w) => {
        w.top = false;
        w.reload = 20;
        w.x = 3;
        w.y = 1;
        w.recoil = 1;
        w.shoot.shots = 2;
        w.shoot.shotDelay = 4;
        w.shootSound = 'shootAlpha';

        w.bullet = cfg(new LaserBoltBulletType(3, 11), (b) => {
          b.scaleKeepVelocity = true;
          b.width = 1.5;
          b.height = 4.5;
          b.hitEffect = 'hitBulletColor';
          b.despawnEffect = 'hitBulletColor';
          b.trailWidth = 1.2;
          b.trailLength = 3;
          b.shootEffect = 'shootSmallColor';
          b.smokeEffect = 'hitLaserColor';
          b.backColor = Pal.yellowBoltFront.cpy();
          b.trailColor = Pal.yellowBoltFront.cpy();
          b.hitColor = Pal.yellowBoltFront.cpy();
          b.frontColor = Color.white.cpy();
          b.lightColor = Pal.yellowBoltFront.cpy();

          b.lifetime = 60;
          b.buildingDamageMultiplier = 0; // Java v160.8: 0.01 -> 0 (UnitTypes.java L2590, beta)
          b.homingPower = 0.03;
        });
      }));
    });

    this.gamma = cfg(new UnitType('gamma'), (u) => {
      u.entityComponents = ['Unitc'];
      u.aiControllerName = 'ground';
      u.isEnemy = false;

      u.targetBuildingsMobile = false;
      u.lowAltitude = true;
      u.flying = true;
      u.mineSpeed = 8;
      u.mineTier = 2;
      u.buildSpeed = 1;
      u.drag = 0.05;
      u.speed = 3.55;
      u.rotateSpeed = 19;
      u.accel = 0.11;
      u.fogRadius = 0;
      u.itemCapacity = 70;
      u.health = 220;
      u.engineOffset = 6;
      u.hitSize = 11;

      u.weapons.push(cfg(new Weapon('small-mount-weapon'), (w) => {
        w.top = false;
        w.reload = 15;
        w.x = 1;
        w.y = 2;
        w.shoot = cfg(new ShootSpread(), (s) => {
          s.shots = 2;
          s.shotDelay = 3;
          s.spread = 2;
        });

        w.inaccuracy = 3;
        w.shootSound = 'shootAlpha';

        w.bullet = cfg(new LaserBoltBulletType(3.5, 11), (b) => {
          b.scaleKeepVelocity = true;
          b.width = 1.5;
          b.height = 5;
          b.hitEffect = 'hitBulletColor';
          b.despawnEffect = 'hitBulletColor';
          b.trailWidth = 1.2;
          b.trailLength = 4;
          b.shootEffect = 'shootSmallColor';
          b.smokeEffect = 'hitLaserColor';
          b.backColor = Pal.yellowBoltFront.cpy();
          b.trailColor = Pal.yellowBoltFront.cpy();
          b.hitColor = Pal.yellowBoltFront.cpy();
          b.frontColor = Color.white.cpy();
          b.lightColor = Pal.yellowBoltFront.cpy();

          b.lifetime = 70;
          b.buildingDamageMultiplier = 0; // Java v160.8: 0.01 -> 0 (UnitTypes.java L2645, gamma)
          b.homingPower = 0.04;
        });
      }));
    });

    // endregion
    // region erekir - tank (stell, locus, precept, vanquish, conquer)

    this.stell = cfg(new TankUnitType('stell'), (u) => {
      u.entityComponents = ['Unitc', 'Tankc'];
      u.hitSize = 12;
      u.treadPullOffset = 3;
      u.speed = 0.75;
      u.rotateSpeed = 3.5;
      u.health = 850;
      u.armor = 6;
      u.itemCapacity = 0;
      u.floorMultiplier = 0.95;
      u.treadRects = [new Rect(12 - 32, 7 - 32, 14, 51)];
      u.researchCostMultiplier = 0;

      u.tankMoveVolume *= 0.32;
      u.tankMoveSound = 'tankMoveSmall';

      u.weapons.push(cfg(new Weapon('stell-weapon'), (w) => {
        w.shootSound = 'shootStell';
        w.layerOffset = 0.0001;
        w.reload = 50;
        w.shootY = 4.5;
        w.recoil = 1;
        w.rotate = true;
        w.rotateSpeed = 2.2;
        w.mirror = false;
        w.x = 0;
        w.y = -0.75;
        w.heatColor = hexc('f9350f');
        w.cooldownTime = 30;

        w.bullet = cfg(new BasicBulletType(4, 40), (b) => {
          b.sprite = 'missile-large';
          b.smokeEffect = 'shootBigSmoke';
          b.shootEffect = 'shootBigColor';
          b.width = 5;
          b.height = 7;
          b.lifetime = 40;
          b.hitSize = 4;
          b.hitColor = hexc('feb380');
          b.backColor = hexc('feb380');
          b.trailColor = hexc('feb380');
          b.frontColor = Color.white.cpy();
          b.trailWidth = 1.7;
          b.trailLength = 5;
          b.despawnEffect = 'hitBulletColor';
          b.hitEffect = 'hitBulletColor';
        });
      }));
    });

    this.locus = cfg(new TankUnitType('locus'), (u) => {
      u.entityComponents = ['Unitc', 'Tankc'];
      u.hitSize = 18;
      u.treadPullOffset = 5;
      u.speed = 0.7;
      u.rotateSpeed = 2.6;
      u.health = 2100;
      u.armor = 8;
      u.itemCapacity = 0;
      u.floorMultiplier = 0.8;
      u.treadRects = [new Rect(17 - 96 / 2, 10 - 96 / 2, 19, 76)];
      u.crushFragile = true;
      u.researchCostMultiplier = 0;

      u.tankMoveVolume *= 0.55;
      u.tankMoveSound = 'tankMove';

      u.weapons.push(cfg(new Weapon('locus-weapon'), (w) => {
        w.shootSound = 'shootLocus';
        w.layerOffset = 0.0001;
        w.reload = 18;
        w.shootY = 10;
        w.recoil = 1;
        w.rotate = true;
        w.rotateSpeed = 1.4;
        w.mirror = false;
        w.shootCone = 2;
        w.x = 0;
        w.y = 0;
        w.heatColor = hexc('f9350f');
        w.cooldownTime = 30;

        w.shoot = new ShootAlternate(3.5);

        w.bullet = cfg(new RailBulletType(), (b) => {
          b.length = 160;
          b.damage = 48;
          b.hitColor = hexc('feb380');
          b.hitEffect = 'hitBulletColor';
          b.pierceDamageFactor = 0.8;

          b.smokeEffect = 'colorSpark';

          // custom end/shoot/line effects (visual-only):
          b.endEffect = 'hitBulletColor';
          b.shootEffect = 'colorSpark';
          b.lineEffect = 'hitBulletColor';
        });
      }));
    });

    this.precept = cfg(new TankUnitType('precept'), (u) => {
      u.entityComponents = ['Unitc', 'Tankc'];
      u.hitSize = 24;
      u.treadPullOffset = 5;
      u.speed = 0.64;
      u.rotateSpeed = 1.5;
      u.health = 5000;
      u.armor = 11;
      u.itemCapacity = 0;
      u.floorMultiplier = 0.65;
      u.drownTimeMultiplier = 1.2;
      u.immunities.add(StatusEffects.burning);
      u.immunities.add(StatusEffects.melting);
      u.treadRects = [new Rect(16 - 60, 48 - 70, 30, 75), new Rect(44 - 60, 17 - 70, 17, 60)];
      u.crushFragile = true;
      u.researchCostMultiplier = 0;

      u.weapons.push(cfg(new Weapon('precept-weapon'), (w) => {
        w.shootSound = 'explosionDull';
        w.layerOffset = 0.0001;
        w.reload = 80;
        w.shootY = 16;
        w.recoil = 3;
        w.rotate = true;
        w.rotateSpeed = 1.625;
        w.mirror = false;
        w.shootCone = 2;
        w.x = 0;
        w.y = -1;
        w.heatColor = hexc('f9350f');
        w.cooldownTime = 30;
        w.bullet = cfg(new BasicBulletType(7, 120), (b) => {
          b.sprite = 'missile-large';
          b.width = 7.5;
          b.height = 13;
          b.lifetime = 28;
          b.hitSize = 6;
          b.pierceCap = 2;
          b.pierce = true;
          b.pierceBuilding = true;
          b.hitColor = hexc('feb380');
          b.backColor = hexc('feb380');
          b.trailColor = hexc('feb380');
          b.frontColor = Color.white.cpy();
          b.trailWidth = 2.8;
          b.trailLength = 8;
          b.hitEffect = 'blastExplosion';
          b.despawnEffect = 'blastExplosion';
          b.shootEffect = 'shootTitan';
          b.smokeEffect = 'shootSmokeTitan';
          b.splashDamageRadius = 20;
          b.splashDamage = 50;

          b.trailEffect = 'hitSquaresColor';
          b.trailRotation = true;
          b.trailInterval = 3;

          b.fragBullets = 4;

          b.fragBullet = cfg(new BasicBulletType(5, 35), (fb) => {
            fb.sprite = 'missile-large';
            fb.width = 5;
            fb.height = 7;
            fb.lifetime = 15;
            fb.hitSize = 4;
            fb.pierceCap = 3;
            fb.pierce = true;
            fb.pierceBuilding = true;
            fb.hitColor = hexc('feb380');
            fb.backColor = hexc('feb380');
            fb.trailColor = hexc('feb380');
            fb.frontColor = Color.white.cpy();
            fb.trailWidth = 1.7;
            fb.trailLength = 3;
            fb.drag = 0.01;
            fb.despawnEffect = 'hitBulletColor';
            fb.hitEffect = 'hitBulletColor';
          });
        });
      }));
    });

    this.vanquish = cfg(new TankUnitType('vanquish'), (u) => {
      u.entityComponents = ['Unitc', 'Tankc'];
      u.hitSize = 28;
      u.treadPullOffset = 4;
      u.speed = 0.63;
      u.health = 11000;
      u.armor = 20;
      u.itemCapacity = 0;
      u.crushDamage = 13 / 5;
      u.floorMultiplier = 0.5;
      u.drownTimeMultiplier = 1.25;
      u.immunities.add(StatusEffects.burning);
      u.immunities.add(StatusEffects.melting);
      u.crushFragile = true;
      u.treadRects = [new Rect(22 - 154 / 2, 16 - 154 / 2, 28, 130)];

      u.tankMoveVolume *= 1.25;
      u.tankMoveSound = 'tankMoveHeavy';

      u.weapons.push(cfg(new Weapon('vanquish-weapon'), (w) => {
        w.shootSound = 'shootTank';
        w.layerOffset = 0.0001;
        w.reload = 80;
        w.shootY = 71 / 4;
        w.shake = 5;
        w.recoil = 4;
        w.rotate = true;
        w.rotateSpeed = 1;
        w.mirror = false;
        w.x = 0;
        w.y = 0;
        w.shadow = 28;
        w.heatColor = hexc('f9350f');
        w.cooldownTime = 80;

        w.bullet = cfg(new BasicBulletType(8, 150), (b) => {
          b.sprite = 'missile-large';
          b.width = 9.5;
          b.height = 18;
          b.lifetime = 16;
          b.hitSize = 6;
          b.shootEffect = 'shootTitan';
          b.smokeEffect = 'shootSmokeTitan';
          b.pierceCap = 2;
          b.pierce = true;
          b.pierceBuilding = true;

          b.hitColor = hexc('feb380');
          b.backColor = hexc('feb380');
          b.trailColor = hexc('feb380');
          b.frontColor = Color.white.cpy();
          b.trailWidth = 3.1;
          b.trailLength = 8;
          b.hitEffect = 'blastExplosion';
          b.despawnEffect = 'blastExplosion';
          b.splashDamageRadius = 20;
          b.splashDamage = 50;
          b.maxRange = 190;

          b.fragOnHit = false;
          b.pierceFragCap = 1;
          b.fragRandomSpread = 0;
          b.fragSpread = 10;
          b.fragBullets = 5;
          b.fragVelocityMin = 1;
          b.despawnSound = 'explosionDull';

          b.fragBullet = cfg(new BasicBulletType(8, 35), (fb) => {
            fb.sprite = 'missile-large';
            fb.width = 8;
            fb.height = 16;
            fb.lifetime = 10;
            fb.hitSize = 4;
            fb.hitColor = hexc('feb380');
            fb.backColor = hexc('feb380');
            fb.trailColor = hexc('feb380');
            fb.frontColor = Color.white.cpy();
            fb.trailWidth = 2.8;
            fb.trailLength = 6;
            fb.hitEffect = 'blastExplosion';
            fb.despawnEffect = 'blastExplosion';
            fb.splashDamageRadius = 10;
            fb.splashDamage = 20;
          });
        });
      }));

      let i = 0;
      for (const f of [34 / 4, -36 / 4]) {
        const fi = i++;
        u.weapons.push(cfg(new Weapon('vanquish-point-weapon'), (w) => {
          w.reload = 22 + fi * 5;
          w.x = 48 / 4;
          w.y = f;
          w.shootY = 5.5;
          w.recoil = 2;
          w.rotate = true;
          w.rotateSpeed = 2;
          w.shootSound = 'shootStell';

          w.bullet = cfg(new BasicBulletType(12, 50), (b) => {
            b.sprite = 'missile-large';
            b.width = 6.5;
            b.height = 11;
            b.shrinkY = 0;
            b.shrinkX = 0.2;
            b.lifetime = 15;
            b.shootEffect = 'sparkShoot';
            b.smokeEffect = 'shootBigSmoke';
            b.hitColor = hexc('feb380');
            b.backColor = hexc('feb380');
            b.trailColor = hexc('feb380');
            b.frontColor = Color.white.cpy();
            b.trailWidth = 2.5;
            b.trailLength = 5;
            b.hitEffect = 'blastExplosion';
            b.despawnEffect = 'hitBulletColor';
          });
        }));
      }
    });

    this.conquer = cfg(new TankUnitType('conquer'), (u) => {
      u.entityComponents = ['Unitc', 'Tankc'];
      u.hitSize = 46;
      u.treadPullOffset = 1;
      u.speed = 0.48;
      u.health = 22000;
      u.armor = 26;
      u.crushDamage = 25 / 5;
      u.rotateSpeed = 0.8;
      u.floorMultiplier = 0.3;
      u.immunities.add(StatusEffects.burning);
      u.immunities.add(StatusEffects.melting);

      u.tankMoveVolume *= 1.5;
      u.tankMoveSound = 'tankMoveHeavy';
      u.crushFragile = true;

      const xo = 231 / 2, yo = 231 / 2;
      u.treadRects = [
        new Rect(27 - xo, 152 - yo, 56, 73),
        new Rect(24 - xo, 51 - 9 - yo, 29, 17),
        new Rect(59 - xo, 18 - 9 - yo, 39, 19),
      ];

      u.weapons.push(cfg(new Weapon('conquer-weapon'), (w) => {
        w.shootSound = 'shootConquer';
        w.layerOffset = 0.1;
        w.reload = 100;
        w.shootY = 32.5;
        w.shake = 5;
        w.recoil = 5;
        w.rotate = true;
        w.rotateSpeed = 0.6;
        w.mirror = false;
        w.x = 0;
        w.y = -2;
        w.shadow = 50;
        w.heatColor = hexc('f9350f');
        w.shootWarmupSpeed = 0.06;
        w.cooldownTime = 110;
        w.minWarmup = 0.9;

        // Java: UnitTypes.java L2992-3046 (conquer-weapon parts)
        w.parts.push(
          cfg(new RegionPart('-glow'), (p) => {
            p.color = Color.red.cpy();
            p.blending = 'additive';
            p.outline = false;
            p.mirror = false;
          }),
          cfg(new RegionPart('-sides'), (p) => {
            p.progress = PartProgress.warmup;
            p.mirror = true;
            p.under = true;
            p.moveX = 0.75;
            p.moveY = 0.75;
            p.moveRot = 82;
            p.x = 37 / 4;
            p.y = 8 / 4;
          }),
          cfg(new RegionPart('-sinks'), (p) => {
            p.progress = PartProgress.warmup;
            p.mirror = true;
            p.under = true;
            p.heatColor = new Color(1, 0.1, 0.1);
            p.moveX = 17 / 4;
            p.moveY = -15 / 4;
            p.x = 32 / 4;
            p.y = -34 / 4;
          }),
          cfg(new RegionPart('-sinks-heat'), (p) => {
            p.blending = 'additive';
            p.progress = PartProgress.warmup;
            p.mirror = true;
            p.outline = false;
            p.colorTo = new Color(1, 0, 0, 0.5);
            p.color = p.colorTo.cpy().aof(0);
            p.moveX = 17 / 4;
            p.moveY = -15 / 4;
            p.x = 32 / 4;
            p.y = -34 / 4;
          }),
        );
        for (let i = 1; i <= 3; i++) {
          w.parts.push(cfg(new RegionPart('-blade'), (p) => {
            p.progress = pp(PartProgress.warmup).delay((3 - i) * 0.3).blend(PartProgress.reload, 0.3).out;
            p.heatProgress = pp(PartProgress.heat).add(0.3).min(PartProgress.warmup).out;
            p.heatColor = new Color(1, 0.1, 0.1);
            p.mirror = true;
            p.under = true;
            p.moveRot = -40 * i;
            p.moveX = 3;
            p.layerOffset = -0.002;
            p.x = 11 / 4;
          }));
        }

        w.bullet = cfg(new BasicBulletType(8, 360), (b) => {
          b.sprite = 'missile-large';
          b.width = 12;
          b.height = 20;
          b.lifetime = 35;
          b.hitSize = 6;

          b.smokeEffect = 'shootSmokeTitan';
          b.pierceCap = 3;
          b.pierce = true;
          b.pierceBuilding = true;
          b.hitColor = hexc('feb380');
          b.backColor = hexc('feb380');
          b.trailColor = hexc('feb380');
          b.frontColor = Color.white.cpy();
          b.trailWidth = 4;
          b.trailLength = 9;
          b.hitEffect = 'massiveExplosion';
          b.despawnEffect = 'massiveExplosion';

          b.shootEffect = 'explosion'; // custom ExplosionEffect (visual-only)

          const count = 6;
          const spd = 8; // outer bullet speed
          for (let j = 0; j < count; j++) {
            const s = j;
            for (const isign of SIGNS) {
              const fin = 0.05 + (j + 1) / count;
              const life = b.lifetime / Mathf.lerp(fin, 1, 0.5);
              const show = j === 0 && isign > 0;
              b.spawnBullets.push(cfg(new BasicBulletType(spd * fin, 60), (sb) => {
                sb.drag = 0.002;
                sb.width = 12;
                sb.height = 11;
                sb.lifetime = life + 5;
                sb.weaveRandom = false;
                sb.hitSize = 5;
                sb.pierceCap = 2;
                sb.pierce = true;
                sb.showStats = show;
                sb.pierceBuilding = true;
                sb.hitColor = hexc('feb380');
                sb.backColor = hexc('feb380');
                sb.trailColor = hexc('feb380');
                sb.frontColor = Color.white.cpy();
                sb.trailWidth = 2.5;
                sb.trailLength = 7;
                sb.weaveScale = (3 + s / 2) / 1.2;
                sb.weaveMag = isign * (4 - fin * 2);

                sb.splashDamage = 65;
                sb.splashDamageRadius = 30;
                sb.despawnEffect = 'explosion'; // custom ExplosionEffect (visual-only)
              }));
            }
          }
        });
      }));

      // Java: UnitTypes.java L3128-3133 (conquer unit-level -glow part)
      u.parts.push(cfg(new RegionPart('-glow'), (p) => {
        p.color = Color.red.cpy();
        p.blending = 'additive';
        p.layer = -1;
        p.outline = false;
      }));
    });

    // endregion
    // region erekir - mech (merui, cleroi, anthicus, tecta, collaris)

    this.merui = cfg(new ErekirUnitType('merui'), (u) => {
      u.entityComponents = ['Unitc', 'Legsc'];
      u.speed = 0.72;
      u.drag = 0.11;
      u.hitSize = 9;
      u.rotateSpeed = 3;
      u.health = 680;
      u.armor = 4;
      u.legStraightness = 0.3;
      u.stepShake = 0;
      u.stepSound = 'walkerStepTiny';
      u.stepSoundVolume = 0.4;

      u.legCount = 6;
      u.legLength = 8;
      u.lockLegBase = true;
      u.legContinuousMove = true;
      u.legExtension = -2;
      u.legBaseOffset = 3;
      u.legMaxLength = 1.1;
      u.legMinLength = 0.2;
      u.legLengthScl = 0.96;
      u.legForwardScl = 1.1;
      u.legGroupSize = 3;
      u.rippleScale = 0.2;

      u.legMoveSpace = 1;
      u.allowLegStep = true;
      u.hovering = true;
      u.legPhysicsLayer = false;

      u.shadowElevation = 0.1;
      u.groundLayer = Layer.legUnit - 1;
      u.targetAir = false;
      u.researchCostMultiplier = 0;

      u.weapons.push(cfg(new Weapon('merui-weapon'), (w) => {
        w.shootSound = 'shootMerui';
        w.mirror = false;
        w.showStatSprite = false;
        w.x = 0;
        w.y = 1;
        w.shootY = 4;
        w.reload = 63;
        w.cooldownTime = 42;
        w.heatColor = Pal.turretHeat.cpy();

        w.bullet = bt(cfg(new ArtilleryBulletType(3, 40), (b) => {
          b.shootEffect = 'shootSmallColor'; // MultiEffect(shootSmallColor, custom)

          b.collidesTiles = true;
          b.backColor = Pal.techBlue.cpy();
          b.hitColor = Pal.techBlue.cpy();
          b.frontColor = Color.white.cpy();

          b.knockback = 0.8;
          b.lifetime = 46;
          b.width = 9;
          b.height = 9;
          b.splashDamageRadius = 19;
          b.splashDamage = 30;

          b.trailLength = 27;
          b.trailWidth = 2.5;
          b.trailEffect = 'none';
          b.trailColor = b.backColor;

          b.shrinkX = 0.6;
          b.shrinkY = 0.2;

          b.hitEffect = 'hitSquaresColor'; // MultiEffect(hitSquaresColor, WaveEffect)
          b.despawnEffect = 'hitSquaresColor';
        }));
      }));
    });

    this.cleroi = cfg(new ErekirUnitType('cleroi'), (u) => {
      u.entityComponents = ['Unitc', 'Legsc'];
      u.speed = 0.6;
      u.drag = 0.1;
      u.hitSize = 14;
      u.rotateSpeed = 3;
      u.health = 1100;
      u.armor = 5;
      u.stepShake = 0;

      u.stepSound = 'walkerStepSmall';

      u.legCount = 4;
      u.legLength = 14;
      u.lockLegBase = true;
      u.legContinuousMove = true;
      u.legExtension = -3;
      u.legBaseOffset = 5;
      u.legMaxLength = 1.1;
      u.legMinLength = 0.2;
      u.legLengthScl = 0.95;
      u.legForwardScl = 0.7;

      u.legMoveSpace = 1;
      u.hovering = true;

      u.shadowElevation = 0.2;
      u.groundLayer = Layer.legUnit - 1;

      // Java: UnitTypes.java L3253-3264 (cleroi spines, 5 segments)
      for (let i = 0; i < 5; i++) {
        const fi = i;
        u.parts.push(cfg(new RegionPart('-spine'), (p) => {
          p.y = 21 / 4 - (45 / 4) * fi / 4;
          p.moveX = 21 / 4 + arcSlope(fi / 4) * 1.25;
          p.moveRot = 10 - fi * 14;
          const fin = fi / 4;
          p.progress = pp(PartProgress.reload).inv().mul(1.3).add(0.1)
            .sustain(fin * 0.34, 0.14, 0.14).out;
          p.layerOffset = -0.001;
          p.mirror = true;
        }));
      }

      u.weapons.push(
        cfg(new Weapon('cleroi-weapon'), (w) => {
          w.shootSound = 'shootCleroi';
          w.x = 14 / 4;
          w.y = 33 / 4;
          w.reload = 33;
          w.layerOffset = -0.002;
          w.alternate = false;
          w.heatColor = Color.red.cpy();
          w.cooldownTime = 25;
          w.smoothReloadSpeed = 0.15;
          w.recoil = 2;

          w.bullet = cfg(new BasicBulletType(3.5, 30), (b) => {
            b.backColor = Pal.techBlue.cpy();
            b.trailColor = Pal.techBlue.cpy();
            b.hitColor = Pal.techBlue.cpy();
            b.frontColor = Color.white.cpy();
            b.width = 7.5;
            b.height = 10;
            b.lifetime = 40;
            b.trailWidth = 2;
            b.trailLength = 4;

            b.trailEffect = 'missileTrail';
            b.trailParam = 1.8;
            b.trailInterval = 6;

            b.splashDamageRadius = 30;
            b.splashDamage = 43;

            b.despawnSound = 'explosionCleroi';

            b.hitEffect = 'hitBulletColor'; // MultiEffect(hitBulletColor, WaveEffect)
            b.despawnEffect = 'hitBulletColor';

            b.shootEffect = 'shootBigColor'; // MultiEffect(shootBigColor, custom)
            b.smokeEffect = 'shootSmokeSquare';
            b.ammoMultiplier = 2;
          });

          // Java: `shake = 1f` inside the bullet initializer targets the WEAPON.
          w.shake = 1;
        }),

        cfg(new PointDefenseWeapon('cleroi-point-defense'), (w) => {
          w.x = 16 / 4;
          w.y = -20 / 4;
          w.reload = 9;

          w.targetInterval = 9;
          w.targetSwitchInterval = 12;
          w.recoil = 0.5;

          w.bullet = cfg(new PlainBulletType(), (b) => {
            b.shootSound = 'shootLaser';
            b.shootEffect = 'sparkShoot';
            b.hitEffect = 'pointHit';
            b.maxRange = 100;
            b.damage = 38;
          });
        }),
      );
    });

    this.anthicus = cfg(new ErekirUnitType('anthicus'), (u) => {
      u.entityComponents = ['Unitc', 'Legsc'];
      u.speed = 0.65;
      u.drag = 0.1;
      u.hitSize = 21;
      u.rotateSpeed = 3;
      u.health = 2700;
      u.armor = 7;
      u.fogRadius = 40;
      u.stepShake = 0;

      u.stepSound = 'walkerStepSmall';
      u.stepSoundPitch = 0.78;

      u.legCount = 6;
      u.legLength = 18;
      u.legGroupSize = 3;
      u.lockLegBase = true;
      u.legContinuousMove = true;
      u.legExtension = -3;
      u.legBaseOffset = 7;
      u.legMaxLength = 1.1;
      u.legMinLength = 0.2;
      u.legLengthScl = 0.95;
      u.legForwardScl = 0.9;

      u.legMoveSpace = 1;
      u.hovering = true;

      u.shadowElevation = 0.2;
      u.groundLayer = Layer.legUnit - 1;

      // Java: UnitTypes.java L3366-3381 (anthicus blades, 3 segments)
      for (let j = 0; j < 3; j++) {
        const i = j;
        u.parts.push(cfg(new RegionPart('-blade'), (p) => {
          p.layerOffset = -0.01;
          p.heatLayerOffset = 0.005;
          p.x = 2;
          p.moveX = 6 + i * 1.9;
          p.moveY = 8 + -4 * i;
          p.moveRot = 40 - i * 25;
          p.mirror = true;
          p.progress = pp(PartProgress.warmup).delay(i * 0.2).out;
          // Java: heatProgress = p -> Mathf.absin(Time.time + i * 14f, 7f, 1f)
          p.heatProgress = () => arcAbsin(Time.time + i * 14, 7, 1);

          p.heatColor = Pal.techBlue.cpy();
        }));
      }

      u.weapons.push(cfg(new Weapon('anthicus-weapon'), (w) => {
        w.shootSound = 'shootMissileLarge';
        w.shootSoundVolume = 0.5;
        w.x = 29 / 4;
        w.y = -11 / 4;
        w.shootY = 1.5;
        w.showStatSprite = false;
        w.reload = 130;
        w.layerOffset = 0.01;
        w.heatColor = Color.red.cpy();
        w.cooldownTime = 60;
        w.smoothReloadSpeed = 0.15;
        w.shootWarmupSpeed = 0.05;
        w.minWarmup = 0.9;
        w.rotationLimit = 70;
        w.rotateSpeed = 2;
        w.inaccuracy = 20;
        w.shootStatus = StatusEffects.slow;
        // (alwaysShootWhenMoving on the unit — Weapon has no such field)

        w.rotate = true;

        w.shoot = cfg(new ShootPattern(), (s) => {
          s.shots = 2;
          s.shotDelay = 6;
        });

        // Java: UnitTypes.java L3410-3429 (anthicus-weapon blades)
        w.parts.push(
          cfg(new RegionPart('-blade'), (p) => {
            p.mirror = true;
            p.moveRot = -25;
            p.under = true;
            p.moves.push(new PartMove(PartProgress.reload, 1, 0, 0));

            p.heatColor = Color.red.cpy();
            // (Java cooldownTime = 60f targets the WEAPON — lexical quirk)
          }),
          cfg(new RegionPart('-blade'), (p) => {
            p.mirror = true;
            p.moveRot = -50;
            p.moveY = -2;
            p.moves.push(new PartMove(pp(PartProgress.reload).shorten(0.5).out, 1, 0, -15));
            p.under = true;

            p.heatColor = Color.red.cpy();
          }),
        );

        w.bullet = cfg(new PlainBulletType(), (b) => {
          b.shootEffect = 'shootBigColor'; // MultiEffect(shootBigColor, custom, WaveEffect)
          b.smokeEffect = 'shootBigSmoke2';
          b.speed = 0;
          b.keepVelocity = false;
          b.inaccuracy = 2;

          // Java: `shake = 2f` inside the bullet initializer targets the WEAPON.
          w.shake = 2;

          b.spawnUnit = cfg(new MissileUnitType('anthicus-missile'), (m) => {
            m.trailColor = Pal.techBlue.cpy();
            m.engineColor = Pal.techBlue.cpy();
            m.engineSize = 1.75;
            m.engineLayer = Layer.effect;
            m.speed = 3.35;
            m.maxRange = 6;
            m.lifetime = 60 * 1.66;
            m.outlineColor = Pal.darkOutline.cpy();
            m.health = 55;
            m.lowAltitude = true;

            // Java: UnitTypes.java L3462-3470 (anthicus-missile FlarePart)
            m.parts.push(cfg(new FlarePart(), (p) => {
              p.progress = pp(PartProgress.life).slope().curveInterp(Interp.pow2In).out;
              p.radius = 0;
              p.radiusTo = 35;
              p.stroke = 3;
              p.rotation = 45;
              p.y = -5;
              p.followRotation = true;
            }));

            m.weapons.push(cfg(new Weapon(), (mw) => {
              mw.shootSound = 'none';
              mw.shootCone = 360;
              mw.mirror = false;
              mw.reload = 1;
              mw.shootOnDeath = true;
              mw.shootOnDeathEffect = 'massiveExplosion';
              mw.bullet = cfg(new ExplosionBulletType(140, 25), (eb) => {
                eb.shootEffect = 'dynamicSpikes'; // WrapEffect(dynamicSpikes, techBlue)
              });
            }));
          });
        });
      }));
    });

    this.tecta = cfg(new ErekirUnitType('tecta'), (u) => {
      u.entityComponents = ['Unitc', 'Legsc'];
      u.drag = 0.1;
      u.speed = 0.6;
      u.hitSize = 30;
      u.health = 6500;
      u.armor = 5;

      u.lockLegBase = true;
      u.legContinuousMove = true;
      u.legGroupSize = 3;
      u.legStraightness = 0.4;
      u.baseLegStraightness = 0.5;
      u.legMaxLength = 1.3;
      u.researchCostMultiplier = 0;

      u.stepSound = 'walkerStep';
      u.stepSoundVolume = 1;
      u.stepSoundPitch = 1;

      u.abilities.push(cfg(new ShieldArcAbility(), (a) => {
        a.region = 'tecta-shield';
        a.radius = 45;
        a.angle = 82;
        a.regen = 45 / 60;
        a.cooldown = 60 * 8;
        a.max = 2500;
        a.y = -20;
        a.width = 8;
        a.whenShooting = false;
        a.chanceDeflect = 1;
      }));

      u.rotateSpeed = 2.1;

      u.legCount = 6;
      u.legLength = 15;
      u.legForwardScl = 0.45;
      u.legMoveSpace = 1.4;
      u.rippleScale = 2;
      u.stepShake = 0.5;
      u.legExtension = -5;
      u.legBaseOffset = 5;

      u.legSplashDamage = 32;
      u.legSplashRange = 30;
      u.drownTimeMultiplier = 0.5;

      u.hovering = true;
      u.shadowElevation = 0.4;
      u.groundLayer = Layer.legUnit;

      u.weapons.push(cfg(new Weapon('tecta-weapon'), (w) => {
        w.shootSound = 'shootMalign';
        w.mirror = true;
        w.top = false;

        w.x = 62 / 4;
        w.y = 1;
        w.shootY = 47 / 4;
        w.recoil = 3;
        w.reload = 40;
        w.shake = 3;
        w.cooldownTime = 40;

        w.shoot.shots = 3;
        w.inaccuracy = 3;
        w.velocityRnd = 0.33;
        w.heatColor = Color.red.cpy();

        w.bullet = cfg(new MissileBulletType(4.2, 51), (b) => {
          b.homingPower = 0.2;
          b.weaveMag = 4;
          b.weaveScale = 4;
          b.lifetime = 55;
          b.shootEffect = 'shootBig2';
          b.smokeEffect = 'shootSmokeTitan';
          b.splashDamage = 60;
          b.splashDamageRadius = 30;
          b.frontColor = Color.white.cpy();
          b.hitSound = 'none';
          b.width = 10;
          b.height = 10;

          b.lightColor = Pal.techBlue.cpy();
          b.trailColor = Pal.techBlue.cpy();
          b.backColor = Pal.techBlue.cpy();
          b.lightRadius = 40;
          b.lightOpacity = 0.7;

          b.trailWidth = 2.8;
          b.trailLength = 20;
          b.trailChance = -1;
          b.despawnSound = 'explosionDull';

          b.despawnEffect = 'none';
          b.hitEffect = 'explosion'; // custom ExplosionEffect (visual-only)
        });
      }));
    });

    this.collaris = cfg(new ErekirUnitType('collaris'), (u) => {
      u.entityComponents = ['Unitc', 'Legsc'];
      u.drag = 0.1;
      u.speed = 1.1;
      u.hitSize = 44;
      u.health = 18000;
      u.armor = 9;
      u.rotateSpeed = 1.6;
      u.lockLegBase = true;
      u.legContinuousMove = true;
      u.legStraightness = 0.6;
      u.baseLegStraightness = 0.5;

      u.stepSound = 'walkerStep';
      u.stepSoundVolume = 1.1;
      u.stepSoundPitch = 0.9;

      u.legCount = 8;
      u.legLength = 30;
      u.legForwardScl = 2.1;
      u.legMoveSpace = 1.05;
      u.rippleScale = 1.2;
      u.stepShake = 0.5;
      u.legGroupSize = 2;
      u.legExtension = -6;
      u.legBaseOffset = 19;
      u.legStraightLength = 0.9;
      u.legMaxLength = 1.2;

      u.legSplashDamage = 32;
      u.legSplashRange = 32;
      u.drownTimeMultiplier = 0.5;

      u.hovering = true;
      u.shadowElevation = 0.4;
      u.groundLayer = Layer.legUnit;

      u.targetAir = false;
      u.alwaysShootWhenMoving = true;

      u.weapons.push(cfg(new Weapon('collaris-weapon'), (w) => {
        w.shootSound = 'shootCollaris';
        w.mirror = true;
        w.rotationLimit = 30;
        w.rotateSpeed = 0.4;
        w.rotate = true;

        w.x = 48 / 4;
        w.y = -28 / 4;
        w.shootY = 64 / 4;
        w.recoil = 4;
        w.reload = 130;
        w.cooldownTime = 130 * 1.2;
        w.shake = 7;
        w.layerOffset = 0.02;
        w.shadow = 10;

        w.shootStatus = StatusEffects.slow;
        w.shootStatusDuration = 130 + 170;

        w.shoot.shots = 1;
        w.heatColor = Color.red.cpy();

        // Java: UnitTypes.java L3663-3679 (collaris-weapon blades, 5 segments)
        for (let i = 0; i < 5; i++) {
          const fi = i;
          w.parts.push(cfg(new RegionPart('-blade'), (p) => {
            p.under = true;
            p.layerOffset = -0.001;
            p.heatColor = Pal.techBlue.cpy();
            p.heatProgress = pp(PartProgress.heat).add(0.2).min(PartProgress.warmup).out;
            p.progress = pp(PartProgress.warmup).blend(PartProgress.reload, 0.1).out;
            p.x = 13.5 / 4;
            p.y = 10 / 4 - fi * 2;
            p.moveY = 1 - fi * 1;
            p.moveX = fi * 0.3;
            p.moveRot = -45 - fi * 17;

            // Java: PartProgress.reload.inv().mul(1.8f).inv().curve(fi / 5f, 0.2f)
            p.moves.push(new PartMove(
              pp(PartProgress.reload).inv().mul(1.8).inv().curve(fi / 5, 0.2).out,
              0, 0, 36,
            ));
          }));
        }

        w.bullet = bt(cfg(new ArtilleryBulletType(5.5, 260), (b) => {
          b.collidesTiles = true;
          b.collides = true;
          b.lifetime = 60;
          b.shootEffect = 'shootBigColor';
          b.smokeEffect = 'shootSmokeSquareBig';
          b.frontColor = Color.white.cpy();
          b.trailEffect = 'artilleryTrail'; // MultiEffect(artilleryTrail, artilleryTrailSmoke)
          b.hitSound = 'none';
          b.width = 18;
          b.height = 24;
          b.rangeOverride = 385;

          b.lightColor = Pal.techBlue.cpy();
          b.trailColor = Pal.techBlue.cpy();
          b.hitColor = Pal.techBlue.cpy();
          b.backColor = Pal.techBlue.cpy();
          b.lightRadius = 40;
          b.lightOpacity = 0.7;

          b.trailWidth = 4.5;
          b.trailLength = 19;
          b.trailChance = -1;

          b.despawnEffect = 'none';
          b.despawnSound = 'explosionDull';

          b.hitEffect = 'explosion'; // custom ExplosionEffect (visual-only)
          b.despawnEffect = 'explosion';

          b.splashDamage = 120;
          b.splashDamageRadius = 36;

          b.fragBullets = 15;
          b.fragVelocityMin = 0.5;
          b.fragRandomSpread = 130;
          b.fragLifeMin = 0.3;
          b.despawnShake = 5;

          b.fragBullet = cfg(new BasicBulletType(5.5, 37), (fb) => {
            fb.pierceCap = 2;
            fb.pierceBuilding = true;

            fb.homingPower = 0.09;
            fb.homingRange = 150;

            fb.lifetime = 40;
            fb.shootEffect = 'shootBigColor';
            fb.smokeEffect = 'shootSmokeSquareBig';
            fb.frontColor = Color.white.cpy();
            fb.hitSound = 'none';
            fb.width = 12;
            fb.height = 20;

            fb.lightColor = Pal.techBlue.cpy();
            fb.trailColor = Pal.techBlue.cpy();
            fb.hitColor = Pal.techBlue.cpy();
            fb.backColor = Pal.techBlue.cpy();
            fb.lightRadius = 40;
            fb.lightOpacity = 0.7;

            fb.trailWidth = 2.2;
            fb.trailLength = 7;
            fb.trailChance = -1;

            fb.collidesAir = false;

            fb.despawnEffect = 'none';
            fb.splashDamage = 35;
            fb.splashDamageRadius = 30;

            fb.hitEffect = 'blastExplosion'; // MultiEffect(ExplosionEffect, blastExplosion)
          });
        }));
      }));
    });

    // endregion
    // region erekir - flying (elude, avert, obviate, quell, disrupt)

    this.elude = cfg(new ErekirUnitType('elude'), (u) => {
      u.entityComponents = ['Unitc', 'ElevationMovec'];
      u.hovering = true;
      u.canDrown = false;
      u.shadowElevation = 0.1;

      u.drag = 0.07;
      u.speed = 1.8;
      u.rotateSpeed = 5;

      u.accel = 0.09;
      u.health = 600;
      u.armor = 1;
      u.hitSize = 11;
      u.engineOffset = 7;
      u.engineSize = 2;
      u.itemCapacity = 0;
      u.useEngineElevation = false;
      u.researchCostMultiplier = 0;
      u.moveSound = 'loopExtract';
      u.moveSoundVolume = 0.25;
      u.moveSoundPitchMin = 0.7;
      u.moveSoundPitchMax = 1.5;

      u.abilities.push(cfg(new MoveEffectAbility(0, -7, Pal.sapBulletBack.cpy(), 'missileTrailShort', 4), (a) => {
        a.teamColor = true;
      }));

      // Java: UnitTypes.java L3802-3813 (elude HoverParts)
      for (const f of [-3, 3]) {
        u.parts.push(cfg(new HoverPart(), (p) => {
          p.x = 3.9;
          p.y = f;
          p.mirror = true;
          p.radius = 6;
          p.phase = 90;
          p.stroke = 2;
          p.layerOffset = -0.001;
          p.color = hexc('bf92f9');
        }));
      }

      u.weapons.push(cfg(new Weapon('elude-weapon'), (w) => {
        w.shootSound = 'shootElude';
        w.y = -2;
        w.x = 4;
        w.top = true;
        w.mirror = true;
        w.reload = 40;
        w.baseRotation = -35;
        w.shootCone = 360;

        w.shoot = new ShootSpread(2, 11);

        w.bullet = cfg(new BasicBulletType(5, 16), (b) => {
          b.homingPower = 0.19;
          b.homingDelay = 4;
          b.width = 7;
          b.height = 12;
          b.lifetime = 30;
          b.shootEffect = 'sparkShoot';
          b.smokeEffect = 'shootBigSmoke';
          b.hitColor = Pal.suppress.cpy();
          b.backColor = Pal.suppress.cpy();
          b.trailColor = Pal.suppress.cpy();
          b.frontColor = Color.white.cpy();
          b.trailWidth = 1.5;
          b.trailLength = 5;
          b.hitEffect = 'hitBulletColor';
          b.despawnEffect = 'hitBulletColor';
        });
      }));
    });

    this.avert = cfg(new ErekirUnitType('avert'), (u) => {
      u.entityComponents = ['Unitc'];
      u.lowAltitude = false;
      u.flying = true;
      u.drag = 0.08;
      u.speed = 2;
      u.rotateSpeed = 8;
      u.accel = 0.09;
      u.health = 1100;
      u.armor = 3;
      u.hitSize = 12;
      u.engineSize = 0;
      u.fogRadius = 25;
      u.itemCapacity = 0;

      u.setEnginesMirror(
        new UnitEngine(35 / 4, -38 / 4, 3, 315),
        new UnitEngine(39 / 4, -16 / 4, 3, 315),
      );

      u.weapons.push(cfg(new Weapon('avert-weapon'), (w) => {
        w.shootSound = 'shootAvert';
        w.reload = 35;
        w.x = 0;
        w.y = 6.5;
        w.shootY = 5;
        w.recoil = 1;
        w.top = false;
        w.layerOffset = -0.01;
        w.rotate = false;
        w.mirror = false;
        w.shoot = new ShootHelix();

        w.bullet = cfg(new BasicBulletType(5, 22 / 0.75), (b) => {
          b.width = 7;
          b.height = 12;
          b.lifetime = 18;
          // floating point inaccuracy makes 0.6f show as -39%
          b.buildingDamageMultiplier = 0.599999;
          b.blockArmorMultiplier = 0.5;
          b.shootEffect = 'sparkShoot';
          b.smokeEffect = 'shootBigSmoke';
          b.hitColor = Pal.suppress.cpy();
          b.backColor = Pal.suppress.cpy();
          b.trailColor = Pal.suppress.cpy();
          b.frontColor = Color.white.cpy();
          b.trailWidth = 1.5;
          b.trailLength = 5;
          b.hitEffect = 'hitSquaresColor'; // MultiEffect(hitSquaresColor, squareWaveEffect)
          b.despawnEffect = 'hitSquaresColor';

          b.fragOnDespawn = false;
          b.fragBullets = 2;
          b.fragBullet = cfg(new BasicBulletType(3, 10), (fb) => {
            fb.width = 5;
            fb.height = 8;
            fb.lifetime = 14;
            fb.fragVelocityMax = 1;
            fb.fragVelocityMin = 0.7;
            fb.hitColor = Pal.suppress.cpy();
            fb.backColor = Pal.suppress.cpy();
            fb.trailColor = Pal.suppress.cpy();
            fb.frontColor = Color.white.cpy();
            fb.trailWidth = 1.2;
            fb.trailLength = 4;
            fb.hitEffect = 'hitBulletColor';
            fb.despawnEffect = 'hitBulletColor';
          });
        });
      }));
    });

    this.obviate = cfg(new ErekirUnitType('obviate'), (u) => {
      u.entityComponents = ['Unitc'];
      u.flying = true;
      u.drag = 0.08;
      u.speed = 1.8;
      u.rotateSpeed = 2.5;
      u.accel = 0.09;
      u.health = 2300;
      u.armor = 6;
      u.hitSize = 25;
      u.engineSize = 4.3;
      u.engineOffset = 54 / 4;
      u.fogRadius = 25;
      u.itemCapacity = 0;
      u.lowAltitude = true;

      u.setEnginesMirror(
        new UnitEngine(38 / 4, -46 / 4, 3.1, 315),
      );

      // Java: UnitTypes.java L3928-3944 (obviate blade + child side)
      u.parts.push(cfg(new RegionPart('-blade'), (p) => {
        p.moveRot = -10;
        p.moveX = -1;
        p.moves.push(new PartMove(PartProgress.reload, 2, 1, -5));
        p.progress = PartProgress.warmup;
        p.mirror = true;

        p.children.push(cfg(new RegionPart('-side'), (c) => {
          c.moveX = 2;
          c.moveY = -2;
          c.progress = PartProgress.warmup;
          c.under = true;
          c.mirror = true;
          c.moves.push(new PartMove(PartProgress.reload, -2, 2, 0));
        }));
      }));

      u.weapons.push(cfg(new Weapon(), (w) => {
        w.shootSound = 'explosionObviate';
        w.x = 0;
        w.y = -2;
        w.shootY = 0;
        w.reload = 140;
        w.mirror = false;
        w.minWarmup = 0.95;
        w.shake = 3;
        w.cooldownTime = 140 - 10;

        w.bullet = cfg(new BasicBulletType(), (b) => {
          // b.shootPattern = new ShootHelix(5, 1) — turret-only, not ported
          b.shootEffect = 'shootTitan'; // MultiEffect(shootTitan, WaveEffect)
          b.smokeEffect = 'shootSmokeTitan';
          b.hitColor = Pal.sapBullet.cpy();
          b.despawnSound = 'explosionArtilleryShock';

          b.sprite = 'large-orb';
          b.trailEffect = 'missileTrail';
          b.trailInterval = 3;
          b.trailParam = 4;
          b.speed = 3;
          b.damage = 75;
          b.lifetime = 60;
          b.width = 15;
          b.height = 15;
          b.backColor = Pal.sapBulletBack.cpy();
          b.frontColor = Pal.sapBullet.cpy();
          b.shrinkX = 0;
          b.shrinkY = 0;
          b.trailColor = Pal.sapBulletBack.cpy();
          b.trailLength = 12;
          b.trailWidth = 2.2;
          b.despawnEffect = 'explosion'; // custom ExplosionEffect (visual-only)
          b.hitEffect = 'explosion';

          b.intervalBullet = cfg(new LightningBulletType(), (ib) => {
            ib.damage = 16;
            ib.collidesAir = false;
            ib.ammoMultiplier = 1;
            ib.lightningColor = Pal.sapBullet.cpy();
            ib.lightningLength = 3;
            ib.lightningLengthRand = 6;

            // for visual stats only.
            ib.buildingDamageMultiplier = 0.25;

            ib.lightningType = cfg(new PlainBulletType(0.0001, 0), (lt) => {
              lt.lifetime = 10; // Fx.lightning.lifetime
              lt.hitEffect = 'hitLancer';
              lt.despawnEffect = 'none';
              lt.status = StatusEffects.shocked;
              lt.statusDuration = 10;
              lt.hittable = false;
              lt.lightColor = Color.white.cpy();
              lt.buildingDamageMultiplier = 0.25;
            });
          });

          b.bulletInterval = 4;

          b.lightningColor = Pal.sapBullet.cpy();
          b.lightningDamage = 17;
          b.lightning = 8;
          b.lightningLength = 2;
          b.lightningLengthRand = 8;
        });
      }));
    });

    this.quell = cfg(new ErekirUnitType('quell'), (u) => {
      u.entityComponents = ['Unitc', 'Payloadc'];
      u.aiControllerName = 'flyingFollow';
      u.envDisabled = 0;

      u.lowAltitude = false;
      u.flying = true;
      u.drag = 0.06;
      u.speed = 1.1;
      u.rotateSpeed = 3.2;
      u.accel = 0.1;
      u.health = 6000;
      u.armor = 4;
      u.hitSize = 36;
      u.payloadCapacity = 4 * 4 * Vars.tilePayload; // Mathf.sqr(4) * tilePayload
      u.researchCostMultiplier = 0;
      u.targetAir = false;

      u.engineSize = 4.8;
      u.engineOffset = 61 / 4;
      u.range = 4.3 * 60 * 1.4;

      u.loopSoundVolume = 0.85;
      u.loopSound = 'loopHover';

      u.abilities.push(cfg(new SuppressionFieldAbility(), (a) => {
        a.reload = 60 * 8;
        a.orbRadius = 5.3;
        a.y = 1;
      }));

      u.weapons.push(cfg(new Weapon('quell-weapon'), (w) => {
        w.shootSound = 'shootMissileSmall';
        w.x = 51 / 4;
        w.y = 5 / 4;
        w.rotate = true;
        w.rotateSpeed = 2;
        w.reload = 55;
        w.layerOffset = -0.001;
        w.recoil = 1;
        w.rotationLimit = 60;

        w.bullet = cfg(new BasicBulletType(4.3, 70, 'missile-large'), (b) => {
          b.shootEffect = 'shootBig';
          b.smokeEffect = 'shootBigSmoke2';
          b.lifetime = 60 * 0.496;
          b.rangeOverride = 361.2;
          b.followAimSpeed = 5;

          // Java: `shake = 1f` inside the bullet initializer targets the WEAPON.
          w.shake = 1;

          b.width = 12;
          b.height = 22;
          b.hitSize = 7;
          b.hitColor = Pal.sapBulletBack.cpy();
          b.backColor = Pal.sapBulletBack.cpy();
          b.trailColor = Pal.sapBulletBack.cpy();
          b.trailWidth = 3;
          b.trailLength = 12;
          b.hitEffect = 'hitBulletColor';
          b.despawnEffect = 'hitBulletColor';

          b.keepVelocity = false;
          b.collidesGround = true;
          b.collidesAir = false;

          // workaround to get the missile to behave like in spawnUnit while
          // still spawning on death
          b.fragRandomSpread = 0;
          b.fragBullets = 1;
          b.fragVelocityMin = 1;
          b.fragOffsetMax = 1;

          b.fragBullet = cfg(new PlainBulletType(), (fb) => {
            fb.speed = 0;
            fb.keepVelocity = false;
            fb.collidesAir = false;
            fb.spawnUnit = cfg(new MissileUnitType('quell-missile'), (m) => {
              m.targetAir = false;
              m.speed = 4.3;
              m.maxRange = 6;
              m.lifetime = 60 * (1.4 - 0.496);
              m.outlineColor = Pal.darkOutline.cpy();
              m.engineColor = Pal.sapBulletBack.cpy();
              m.trailColor = Pal.sapBulletBack.cpy();
              m.engineLayer = Layer.effect;
              m.health = 45;
              m.loopSoundVolume = 0.1;

              m.weapons.push(cfg(new Weapon(), (mw) => {
                mw.shootSound = 'none';
                mw.shootCone = 360;
                mw.mirror = false;
                mw.reload = 1;
                mw.shootOnDeath = true;
                mw.shootOnDeathEffect = 'massiveExplosion';
                mw.bullet = cfg(new ExplosionBulletType(110, 25), (eb) => {
                  eb.shootEffect = 'shootQuellPulse'; // WrapEffect(shootQuellPulse, suppress)
                  eb.collidesAir = false;
                });
              }));
            });
          });
        });
      }));

      u.setEnginesMirror(
        new UnitEngine(62 / 4, -60 / 4, 3.9, 315),
        new UnitEngine(72 / 4, -29 / 4, 3, 315),
      );
    });

    this.disrupt = cfg(new ErekirUnitType('disrupt'), (u) => {
      u.entityComponents = ['Unitc', 'Payloadc'];
      u.aiControllerName = 'flyingFollow';
      u.envDisabled = 0;

      u.lowAltitude = false;
      u.flying = true;
      u.drag = 0.07;
      u.speed = 1;
      u.rotateSpeed = 2;
      u.accel = 0.1;
      u.health = 12000;
      u.armor = 9;
      u.hitSize = 46;
      u.payloadCapacity = 6 * 6 * Vars.tilePayload; // Mathf.sqr(6) * tilePayload
      u.targetAir = false;

      u.engineSize = 6;
      u.engineOffset = 25.25;

      u.loopSound = 'loopHover';

      const orbRad = 5, partRad = 3;
      const particleCount = 10;

      u.abilities.push(cfg(new SuppressionFieldAbility(), (a) => {
        a.reload = 60 * 15;
        a.range = 320;
        a.orbRadius = orbRad;
        a.particleSize = partRad;
        a.y = 10;
        a.particles = particleCount;
      }));

      for (const i of SIGNS) {
        u.abilities.push(cfg(new SuppressionFieldAbility(), (a) => {
          a.orbRadius = orbRad;
          a.particleSize = partRad;
          a.y = -32 / 4;
          a.x = (43 * i) / 4;
          a.particles = particleCount;
          // visual only, the middle one does the actual suppressing
          a.active = false;
        }));
      }

      u.weapons.push(cfg(new Weapon('disrupt-weapon'), (w) => {
        w.shootSound = 'shootMissileLarge';
        w.shootSoundVolume = 0.6;
        w.x = 78 / 4;
        w.y = -10 / 4;
        w.mirror = true;
        w.rotate = true;
        w.rotateSpeed = 0.4;
        w.reload = 70;
        w.layerOffset = -20;
        w.recoil = 1;
        w.rotationLimit = 22;
        w.minWarmup = 0.95;
        w.shootWarmupSpeed = 0.1;
        w.shootY = 2;
        w.shootCone = 40;
        w.shoot.shots = 3;
        w.shoot.shotDelay = 5;
        w.inaccuracy = 28;

        // Java: UnitTypes.java L4200-4211 (disrupt-weapon blade)
        w.parts.push(cfg(new RegionPart('-blade'), (p) => {
          p.heatProgress = PartProgress.warmup;
          p.progress = pp(PartProgress.warmup).blend(PartProgress.reload, 0.15).out;
          p.heatColor = hexc('9c50ff');
          p.x = 5 / 4;
          p.y = 0;
          p.moveRot = -33;
          p.moveY = -1;
          p.moveX = -1;
          p.under = true;
          p.mirror = true;
        }));

        w.bullet = cfg(new PlainBulletType(), (b) => {
          b.shootEffect = 'sparkShoot';
          b.smokeEffect = 'shootSmokeTitan';
          b.hitColor = Pal.suppress.cpy();
          b.speed = 0;
          b.keepVelocity = false;
          b.collidesAir = false;

          // Java: `shake = 1f` inside the bullet initializer targets the WEAPON.
          w.shake = 1;

          b.spawnUnit = cfg(new MissileUnitType('disrupt-missile'), (m) => {
            m.targetAir = false;
            m.speed = 4.6;
            m.maxRange = 5;
            m.outlineColor = Pal.darkOutline.cpy();
            m.health = 70;
            m.homingDelay = 10;
            m.lowAltitude = true;
            m.engineSize = 3;
            m.engineColor = Pal.sapBulletBack.cpy();
            m.trailColor = Pal.sapBulletBack.cpy();
            m.engineLayer = Layer.effect;
            m.deathExplosionEffect = 'none';
            m.loopSoundVolume = 0.1;

            // Java: UnitTypes.java L4236-4254 (disrupt-missile ShapePart + fins)
            m.parts.push(
              cfg(new ShapePart(), (p) => {
                p.layer = Layer.effect;
                p.circle = true;
                p.y = -0.25;
                p.radius = 1.5;
                p.color = Pal.suppress.cpy();
                p.colorTo = Color.white.cpy();
                p.progress = pp(PartProgress.life).curveInterp(Interp.pow5In).out;
              }),
              cfg(new RegionPart('-fin'), (p) => {
                p.mirror = true;
                p.progress = pp(PartProgress.life).mul(3).curveInterp(Interp.pow5In).out;
                p.moveRot = 32;
                p.rotation = -6;
                p.moveY = 1.5;
                p.x = 3 / 4;
                p.y = -6 / 4;
              }),
            );

            m.weapons.push(cfg(new Weapon(), (mw) => {
              mw.shootCone = 360;
              mw.mirror = false;
              mw.reload = 1;
              mw.shootOnDeath = true;
              mw.shootOnDeathEffect = 'massiveExplosion';
              mw.bullet = cfg(new ExplosionBulletType(140, 25), (eb) => {
                eb.collidesAir = false;
                eb.suppressionRange = 140;
                eb.shootEffect = 'explosion'; // custom ExplosionEffect (visual-only)
              });
            }));
          });
        });
      }));

      u.setEnginesMirror(
        new UnitEngine(95 / 4, -56 / 4, 5, 330),
        new UnitEngine(89 / 4, -95 / 4, 4, 315),
      );
    });

    // endregion
    // region erekir - neoplasm (renale, latum)

    this.renale = cfg(new NeoplasmUnitType('renale'), (u) => {
      u.health = 500;
      u.armor = 2;
      u.hitSize = 9;
      u.omniMovement = false;
      u.rotateSpeed = 2.5;

      u.drownTimeMultiplier = 1.75;
      u.segments = 3;
      u.drawBody = false;
      u.hidden = true;
      u.crushDamage = 0.5;
      u.aiControllerName = 'hug';
      u.targetAir = false;

      u.segmentScl = 3;
      u.segmentPhase = 5;
      u.segmentMag = 0.5;
      u.speed = 1.2;
    });

    this.latum = cfg(new NeoplasmUnitType('latum'), (u) => {
      u.health = 20000;
      u.armor = 12;
      u.hitSize = 48;
      u.omniMovement = false;
      u.rotateSpeed = 1.7;

      u.segments = 4;
      u.drawBody = false;
      u.hidden = true;
      u.crushDamage = 2;
      u.aiControllerName = 'hug';
      u.targetAir = false;

      u.segmentScl = 4;
      u.segmentPhase = 5;
      u.speed = 1;

      u.abilities.push(new SpawnDeathAbility(this.renale, 5, 11));
    });

    // endregion
    // region erekir - core (evoke, incite, emanate)

    const coreFleeRange = 500;

    this.evoke = cfg(new ErekirUnitType('evoke'), (u) => {
      u.entityComponents = ['Unitc', 'Payloadc'];
      u.coreUnitDock = true;
      u.aiControllerName = 'ground'; // Java: BuilderAI(true, coreFleeRange)
      u.isEnemy = false;
      u.envDisabled = 0;

      u.range = 60;
      u.faceTarget = true;
      u.targetPriority = -2;
      u.lowAltitude = false;
      u.mineWalls = true;
      u.mineFloor = false;
      u.mineHardnessScaling = false;
      u.flying = true;
      u.mineSpeed = 6;
      u.mineTier = 3;
      u.buildSpeed = 1.2;
      u.drag = 0.08;
      u.speed = 5.6;
      u.rotateSpeed = 7;
      u.accel = 0.09;
      u.itemCapacity = 60;
      u.health = 300;
      u.armor = 1;
      u.hitSize = 9;
      u.engineSize = 0;
      u.payloadCapacity = 2 * 2 * Vars.tilesize * Vars.tilesize;
      u.pickupUnits = false;
      u.vulnerableWithPayloads = true;

      u.fogRadius = 0;
      u.targetable = false;
      u.hittable = false;
      void coreFleeRange;

      u.setEnginesMirror(
        new UnitEngine(21 / 4, 19 / 4, 2.2, 45),
        new UnitEngine(23 / 4, -22 / 4, 2.2, 315),
      );

      u.weapons.push(cfg(new RepairBeamWeapon(), (wr) => {
        const w = wr as RepairBeamWeapon;
        w.widthSinMag = 0.11;
        w.reload = 20;
        w.x = 0;
        w.y = 6.5;
        w.rotate = false;
        w.shootY = 0;
        w.beamWidth = 0.7;
        w.repairSpeed = 3.1;
        w.fractionRepairSpeed = 0.06;
        w.shootCone = 15;
        w.mirror = false;

        w.targetUnits = false;
        w.targetBuildings = true;
        w.autoTarget = false;
        w.controllable = true;
        w.laserColor = Pal.accent.cpy();
        w.healColor = Pal.accent.cpy();

        w.bullet = cfg(new PlainBulletType(), (b) => {
          b.maxRange = 60;
        });

        // Java: `aimDst = 0f` inside the weapon initializer resolves to the UNIT.
        u.aimDst = 0;
      }));
    });

    this.incite = cfg(new ErekirUnitType('incite'), (u) => {
      u.entityComponents = ['Unitc', 'Payloadc'];
      u.coreUnitDock = true;
      u.aiControllerName = 'ground';
      u.isEnemy = false;
      u.envDisabled = 0;

      u.range = 60;
      u.targetPriority = -2;
      u.lowAltitude = false;
      u.faceTarget = true;
      u.mineWalls = true;
      u.mineFloor = false;
      u.mineHardnessScaling = false;
      u.flying = true;
      u.mineSpeed = 8;
      u.mineTier = 3;
      u.buildSpeed = 1.4;
      u.drag = 0.08;
      u.speed = 7;
      u.rotateSpeed = 8;
      u.accel = 0.09;
      u.itemCapacity = 90;
      u.health = 500;
      u.armor = 2;
      u.hitSize = 11;
      u.payloadCapacity = 2 * 2 * Vars.tilesize * Vars.tilesize;
      u.pickupUnits = false;
      u.vulnerableWithPayloads = true;

      u.fogRadius = 0;
      u.targetable = false;
      u.hittable = false;

      u.engineOffset = 7.2;
      u.engineSize = 3.1;

      u.setEnginesMirror(
        new UnitEngine(25 / 4, -1 / 4, 2.4, 300),
      );

      u.weapons.push(cfg(new RepairBeamWeapon(), (wr) => {
        const w = wr as RepairBeamWeapon;
        w.widthSinMag = 0.11;
        w.reload = 20;
        w.x = 0;
        w.y = 7.5;
        w.rotate = false;
        w.shootY = 0;
        w.beamWidth = 0.7;
        w.shootCone = 15;
        w.mirror = false;

        w.repairSpeed = 3.3;
        w.fractionRepairSpeed = 0.06;

        w.targetUnits = false;
        w.targetBuildings = true;
        w.autoTarget = false;
        w.controllable = true;
        w.laserColor = Pal.accent.cpy();
        w.healColor = Pal.accent.cpy();

        w.bullet = cfg(new PlainBulletType(), (b) => {
          b.maxRange = 60;
        });

        u.aimDst = 0;
      }));

      u.drawBuildBeam = false;

      u.weapons.push(cfg(new BuildWeapon('build-weapon'), (w) => {
        w.rotate = true;
        w.rotateSpeed = 7;
        w.x = 14 / 4;
        w.y = 15 / 4;
        w.layerOffset = -0.001;
        w.shootY = 3;
      }));
    });

    this.emanate = cfg(new ErekirUnitType('emanate'), (u) => {
      u.entityComponents = ['Unitc', 'Payloadc'];
      u.coreUnitDock = true;
      u.aiControllerName = 'ground';
      u.isEnemy = false;
      u.envDisabled = 0;

      u.range = 65;
      u.faceTarget = true;
      u.targetPriority = -2;
      u.lowAltitude = false;
      u.mineWalls = true;
      u.mineFloor = false;
      u.mineHardnessScaling = false;
      u.flying = true;
      u.mineSpeed = 9;
      u.mineTier = 3;
      u.buildSpeed = 1.5;
      u.drag = 0.08;
      u.speed = 7.5;
      u.rotateSpeed = 8;
      u.accel = 0.08;
      u.itemCapacity = 110;
      u.health = 700;
      u.armor = 3;
      u.hitSize = 12;
      u.buildBeamOffset = 8;
      u.payloadCapacity = 2 * 2 * Vars.tilesize * Vars.tilesize;
      u.pickupUnits = false;
      u.vulnerableWithPayloads = true;

      u.fogRadius = 0;
      u.targetable = false;
      u.hittable = false;

      u.engineOffset = 7.5;
      u.engineSize = 3.4;

      u.setEnginesMirror(
        new UnitEngine(35 / 4, -13 / 4, 2.7, 315),
        new UnitEngine(28 / 4, -35 / 4, 2.7, 315),
      );

      u.weapons.push(cfg(new RepairBeamWeapon(), (wr) => {
        const w = wr as RepairBeamWeapon;
        w.widthSinMag = 0.11;
        w.reload = 20;
        w.x = 19 / 4;
        w.y = 19 / 4;
        w.rotate = false;
        w.shootY = 0;
        w.beamWidth = 0.7;
        w.shootCone = 40;
        w.mirror = true;

        w.repairSpeed = 3.6 / 2;
        w.fractionRepairSpeed = 0.03;

        w.targetUnits = false;
        w.targetBuildings = true;
        w.autoTarget = false;
        w.controllable = true;
        w.laserColor = Pal.accent.cpy();
        w.healColor = Pal.accent.cpy();

        w.bullet = cfg(new PlainBulletType(), (b) => {
          b.maxRange = 65;
        });

        u.aimDst = 0;
      }));
    });

    // endregion
    // region internal + special (block, manifold, assemblyDrone)

    this.block = cfg(new UnitType('block'), (u) => {
      u.entityComponents = ['Unitc', 'BlockUnitc'];
      u.speed = 0;
      u.hitSize = 0;
      u.health = 1;
      u.rotateSpeed = 360;
      u.itemCapacity = 0;
      u.hidden = true;
      u.internal = true;
    });

    this.manifold = cfg(new ErekirUnitType('manifold'), (u) => {
      u.entityComponents = ['Unitc', 'BuildingTetherc', 'Payloadc'];
      u.aiControllerName = 'cargo';
      u.isEnemy = false;
      u.allowedInPayloads = false;
      u.logicControllable = false;
      u.playerControllable = false;
      u.envDisabled = 0;
      u.payloadCapacity = 0;

      u.lowAltitude = false;
      u.flying = true;
      u.drag = 0.06;
      u.speed = 3.5;
      u.rotateSpeed = 9;
      u.accel = 0.1;
      u.itemCapacity = 100;
      u.health = 200;
      u.hitSize = 11;
      u.engineSize = 2.3;
      u.engineOffset = 6.5;
      u.hidden = true;

      u.setEnginesMirror(
        new UnitEngine(24 / 4, -24 / 4, 2.3, 315),
      );
    });

    this.assemblyDrone = cfg(new ErekirUnitType('assembly-drone'), (u) => {
      u.entityComponents = ['Unitc', 'BuildingTetherc', 'Payloadc'];
      u.aiControllerName = 'assembler';

      u.flying = true;
      u.drag = 0.06;
      u.accel = 0.11;
      u.speed = 1.3;
      u.health = 90;
      u.engineSize = 2;
      u.engineOffset = 6.5;
      u.payloadCapacity = 0;
      u.targetable = false;
      u.bounded = false;

      u.outlineColor = Pal.darkOutline.cpy();
      u.isEnemy = false;
      u.hidden = true;
      u.useUnitCap = false;
      u.logicControllable = false;
      u.playerControllable = false;
      u.allowedInPayloads = false;
      u.createWreck = false;
      u.envEnabled = Env.any;
      u.envDisabled = Env.none;
    });

    // Java v160.8 (UnitTypes.java L4635-4672): new `dummy` TargetDummyc unit —
    // the immobile sandbox target dummy driven by the target-dummy block
    // (world/blocks/defense/TargetDummy.java). NoAI controller (data-only
    // here; the 'no' aiControllerName has no port-side factory yet — spawn
    // wiring lands with the TargetDummy block port). drawBody override is
    // visual-only (spinSprite) and not ported.
    this.dummy = cfg(new UnitType('dummy'), (u) => {
      u.entityComponents = ['Unitc', 'TargetDummyc'];
      u.aiControllerName = 'no';

      u.envEnabled = Env.any;
      u.envDisabled = Env.none;
      u.isEnemy = false;
      u.allowedInPayloads = false;
      u.logicControllable = false;
      u.playerControllable = false;
      u.hidden = true;
      u.hoverable = false;
      u.canBoost = true;
      u.useUnitCap = false;
      u.killable = false;
      u.physics = false;
      u.internal = true;
      u.internalGenerateSprites = true;

      u.flyingLayer = Layer.flyingUnit - 1;
      u.drag = 0.33;
      u.hitSize = 12;
      u.engineOffset = 7;
      u.engineSize = 2;
      // Java: for(i<3) engines.add(new UnitEngine(d4x(i)*engineOffset,
      // d4y(i)*engineOffset, engineSize, i*90)) — d4 = (1,0),(0,1),(-1,0).
      u.engines.push(
        new UnitEngine(7, 0, 2, 0),
        new UnitEngine(0, 7, 2, 90),
        new UnitEngine(-7, 0, 2, 180),
      );
    });

    // endregion

    // Content-init phase (Java ContentLoader initContent): bullets first (so
    // weapon ranges resolve), then units (derived stats + weapon mirroring).
    // Idempotent — boot may run it again after Blocks register more bullets.
    for (const b of content.byType(ContentType.bullet) as BulletType[]) b.init();
    for (const u of content.byType(ContentType.unit) as UnitType[]) u.init();
  },
};

