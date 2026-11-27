/**
 * Unit — runtime unit entity. Port of the generated mindustry.gen.Unit entity
 * (components merged): UnitComp, HealthComp, ShieldComp (damage/armor/shield),
 * StatusComp (statuses), WeaponsComp (mounts/aim), MinerComp (mining),
 * Itemsc (single carried stack), PhysicsComp (mass/impulse), VelComp (move +
 * drag), HitboxComp, TimedKillc (missile lifetime) — with a pragmatic
 * controller: a simplified but REAL AI state machine ('idle' | 'move' |
 * 'attack' | 'mine' | 'retreat') standing in for Java's UnitController classes
 * (GroundAI/FlyingAI/SuicideAI/MinerAI/...). The AI wave replaces
 * updateController() with the real controllers; the API here mirrors Java.
 *
 * SOURCES: mindustry/entities/comp/{UnitComp,HealthComp,ShieldComp,StatusComp,
 * WeaponsComp,MinerComp,PhysicsComp,VelComp,HitboxComp,ItemsComp}.java,
 * mindustry/ai/types/{AIController,FlyingAI,GroundAI}.java (behavior subset),
 * mindustry/entities/Units.java (closestEnemy usage via Groups).
 *
 * DEVIATIONS:
 * - Java merges component updates in one generated update(); this port merges
 *   them in update() in a fixed order (statuses → controller → physics →
 *   weapons → timers/bounds).
 * - StatusComp read-only multiplier FIELDS keep their Java names
 *   (speedMultiplier, damageMultiplier, healthMultiplier, reloadMultiplier,
 *   buildSpeedMultiplier, dragMultiplier); Java's generated getter
 *   Unit.damageMultiplier() is the field itself here.
 * - Unit-vs-unit physics collisions (push-apart) are not implemented yet
 *   (Java async PhysicsProcess) — TODO entities/wave wave.
 * - Payloads/abilities/building are stubs (later waves).
 */
import { Vec2 } from '../../arc/util/math';
import { Time } from '../../arc/util/time';
import { world } from '../world/world';
import type { Tile } from '../world/tile';
import type { Building } from '../world/building';
import { Events, UnitDestroyEvent } from '../core/events';
import { state } from '../core/state';
import { Team } from '../core/teams';
import { Vars } from '../core/vars';
import { ItemStack } from '../type/types';
import type { Item, StatusEffect } from '../type/types';
import { Items } from '../content/items';
import { StatusEffects } from '../content/statuses';
import { Groups, Angles2 } from './groups';
import { Damage } from './bullets';
import type { BulletOwner } from './bullets';
import type { UnitType, WeaponMount } from '../content/units';

/** arc math helpers with Java semantics (delta-scaled). */
function approachDelta(from: number, to: number, amount: number): number {
  const d = to - from;
  const a = amount * Time.delta;
  if (d > a) return from + a;
  if (d < -a) return from - a;
  return to;
}

// ---------------------------------------------------------------------------
// StatusEntry (mindustry.entities.units.StatusEntry)
// ---------------------------------------------------------------------------

/** A status effect on a unit. */
export class StatusEntry {
  effect: StatusEffect | null = null;
  time = 0;
  damageTime = 0;
  // dynamic-status multipliers (Java StatusEntry fields; only used by the
  // dynamic status effect)
  healthMultiplier = 1;
  speedMultiplier = 1;
  reloadMultiplier = 1;
  buildSpeedMultiplier = 1;
  dragMultiplier = 1;
  armorOverride = -1;

  set(effect: StatusEffect, time: number): this {
    this.effect = effect;
    this.time = time;
    return this;
  }
}

// ---------------------------------------------------------------------------
// Controller state
// ---------------------------------------------------------------------------

/** Simplified controller states (Java UnitController implementations). */
export type UnitControllerState = 'idle' | 'move' | 'attack' | 'mine' | 'retreat';

/** Move/target order for the 'move'/'retreat' states. */
export interface MoveCommand {
  x: number;
  y: number;
}

// ---------------------------------------------------------------------------
// Unit
// ---------------------------------------------------------------------------

let nextUnitId = 0;

/** A unit entity (mindustry.gen.Unit). */
export class Unit implements BulletOwner {
  id = ++nextUnitId;
  type: UnitType;
  team: Team;

  x = 0;
  y = 0;
  vel = new Vec2();
  rotation = 0;

  health = 1;
  maxHealth = 1;
  dead = false;
  added = false;

  shield = 0;
  armor = 0;
  hitSize = 8;
  shieldAlpha = 0;

  /** 0 = grounded, 1 = flying (Java @SyncLocal elevation). */
  elevation = 0;
  hitTime = 0;
  healTime = 0;
  drownTime = 0;

  /** Missile lifetime (TimedKillc). */
  lifetime = 0;
  time = 0;

  // WeaponsComp
  mounts: WeaponMount[] = [];
  aimX = 0;
  aimY = 0;
  isShooting = false;
  isRotate = false;

  // controller (simplified AI)
  controller: UnitControllerState = 'idle';
  target: Unit | Building | null = null;
  mineTile: Tile | null = null;
  targetItem: Item | null = null;
  moveCommand: MoveCommand | null = null;
  /** Items to mine (MinerAI). */
  mineItems: Item[] = [];

  // ItemsComp: units carry a single item stack
  stack = new ItemStack(Items.copper, 0);
  mineTimer = 0;

  // StatusComp read-only multipliers (recomputed each update)
  speedMultiplier = 1;
  damageMultiplier = 1;
  healthMultiplier = 1;
  reloadMultiplier = 1;
  buildSpeedMultiplier = 1;
  dragMultiplier = 1;
  armorOverride = -1;
  disarmed = false;
  statuses: StatusEntry[] = [];

  /** Whether this unit is (indirectly) player controlled. */
  player: unknown | null = null;
  spawnedByCore = false;
  flag = 0;

  constructor(type: UnitType, team: Team) {
    this.type = type;
    this.team = team;
    this.setType(type);
  }

  // -- setup ----------------------------------------------------------------

  /** Java UnitComp.setType. */
  setType(type: UnitType): void {
    this.type = type;
    this.maxHealth = type.health;
    this.armor = type.armor;
    this.hitSize = type.hitSize;
    this.setupWeapons(type);
    this.elevation = type.flying ? 1 : 0;
    if (type.isMissile) this.lifetime = type.lifetime;
  }

  /** Java WeaponsComp.setupWeapons. */
  setupWeapons(def: UnitType): void {
    this.mounts = def.weapons.map((w) => w.createMount());
  }

  // -- basic queries ----------------------------------------------------------

  isGrounded(): boolean { return this.elevation < 0.001; }
  isFlying(): boolean { return this.elevation >= 0.09; }
  isPlayer(): boolean { return this.player != null; }

  /** Java UnitComp.checkTarget. */
  checkTarget(targetAir: boolean, targetGround: boolean): boolean {
    return (this.isGrounded() && targetGround) || (this.isFlying() && targetAir);
  }

  canShoot(): boolean { return !this.disarmed; }
  hittable(): boolean { return this.type.hittable; }
  killable(): boolean { return this.type.killable; }
  targetable(_from: Team): boolean { return this.type.targetable; }
  isValid(): boolean { return !this.dead && this.added; }

  hasWeapons(): boolean { return this.type.weapons.length > 0; }
  hasEffect(effect: StatusEffect): boolean {
    return this.statuses.some((e) => e.effect === effect);
  }
  isImmune(effect: StatusEffect): boolean {
    return this.type.immunities.has(effect);
  }
  isBoss(): boolean { return this.hasEffect(StatusEffects.boss); }

  /** Java PhysicsComp.mass. */
  mass(): number { return this.hitSize * this.hitSize * Math.PI; }

  /** Java PhysicsComp.impulse. */
  impulse(x: number, y: number): void {
    const m = this.mass();
    this.vel.x += x / m;
    this.vel.y += y / m;
  }

  within(x: number, y: number, dst: number): boolean {
    return Angles2.within(this.x, this.y, x, y, dst);
  }
  dstTo(x: number, y: number): number {
    return Angles2.dst(this.x, this.y, x, y);
  }
  angleTo(x: number, y: number): number {
    return Angles2.angle(this.x, this.y, x, y);
  }
  bounds(): number { return this.hitSize * 2; }

  /** Java UnitComp.range. */
  range(): number { return this.type.maxRange; }

  // -- speed ------------------------------------------------------------------

  /** Java UnitComp.floorSpeedMultiplier. */
  floorSpeedMultiplier(): number {
    let mult = 1;
    if (this.isGrounded() && !this.type.hovering) {
      const floor = world.floorWorld(this.x, this.y);
      mult = Math.pow((floor as unknown as { speedMultiplier?: number }).speedMultiplier ?? 1, this.type.floorMultiplier);
    }
    return mult * this.speedMultiplier;
  }

  /** Java UnitComp.speed — speed with boost & floor multipliers factored in. */
  speed(): number {
    const strafePenalty = this.isGrounded() || !this.isPlayer() ? 1 : 0.5;
    const boost = 1 + (this.type.canBoost ? this.type.boostMultiplier - 1 : 0) * this.elevation;
    return this.type.speed * strafePenalty * boost * this.floorSpeedMultiplier();
  }

  // -- movement (UnitComp/VelComp) ---------------------------------------------

  /** Java UnitComp.moveAt(vector, acceleration). */
  moveAt(vector: Vec2, acceleration = this.type.accel): void {
    const tx = vector.x - this.vel.x;
    const ty = vector.y - this.vel.y;
    const len = Math.sqrt(tx * tx + ty * ty);
    const scl = Math.min(len, acceleration * Math.sqrt(vector.x * vector.x + vector.y * vector.y) * Time.delta);
    if (len > 0) {
      this.vel.x += (tx / len) * scl;
      this.vel.y += (ty / len) * scl;
    }
  }

  /** Java UnitComp.approach. */
  approach(vector: Vec2): void {
    const tx = vector.x - this.vel.x;
    const ty = vector.y - this.vel.y;
    const len = Math.sqrt(tx * tx + ty * ty);
    const scl = Math.min(len, this.type.accel * this.speed() * Time.delta);
    if (len > 0) {
      this.vel.x += (tx / len) * scl;
      this.vel.y += (ty / len) * scl;
    }
  }

  /** Java UnitComp.movePref. */
  movePref(movement: Vec2): void {
    if (this.type.omniMovement) {
      this.moveAt(movement);
    } else {
      this.rotateMove(movement);
    }
  }

  /** Java UnitComp.rotateMove. */
  rotateMove(vec: Vec2): void {
    const len = Math.sqrt(vec.x * vec.x + vec.y * vec.y);
    this.moveAt(new Vec2(Angles2.trnsx(this.rotation, len), Angles2.trnsy(this.rotation, len)));

    if (len > 0.001) {
      const ang = Math.atan2(vec.y, vec.x) * 180 / Math.PI;
      this.rotation = Angles2.moveToward(this.rotation, (ang + 360) % 360, this.type.rotateSpeed * Time.delta * this.speedMultiplier);
    }
  }

  /** Java UnitComp.lookAt(angle). */
  lookAt(angle: number): void {
    this.rotation = Angles2.moveToward(this.rotation, angle, this.type.rotateSpeed * Time.delta * this.speedMultiplier);
  }
  lookAtPos(x: number, y: number): void { this.lookAt(this.angleTo(x, y)); }
  faceTarget(): void {
    if (this.target != null) this.lookAt(this.angleTo(this.target.x, this.target.y));
  }

  /** Java VelComp.move with solidity checks (simplified axis-wise). */
  move(cx: number, cy: number): void {
    if (this.solidity() != null) {
      const s = this.hitSize / 2;
      const nx = this.x + cx;
      const ny = this.y + cy;
      if (!this.solidAt(nx + Math.sign(cx) * s, this.y)) this.x = nx;
      if (!this.solidAt(this.x, ny + Math.sign(cy) * s)) this.y = ny;
    } else {
      this.x += cx;
      this.y += cy;
    }
  }

  /** Java VelComp.solidity — ground units collide with solids. */
  private solidity(): boolean | null {
    if (this.type.hovering || this.isFlying()) return null;
    return true;
  }

  private solidAt(x: number, y: number): boolean {
    return world.solid(Math.floor(x / Vars.tilesize), Math.floor(y / Vars.tilesize));
  }

  // -- weapons (WeaponsComp) ----------------------------------------------------

  /** Java WeaponsComp.aim — aim all controllable mounts at a position. */
  aim(x: number, y: number): void {
    let dx = x - this.x, dy = y - this.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len < this.type.aimDst) {
      const scl = len > 0 ? this.type.aimDst / len : 0;
      dx *= scl;
      dy *= scl;
    }
    x = dx + this.x;
    y = dy + this.y;

    for (const mount of this.mounts) {
      if (mount.weapon.controllable) {
        mount.aimX = x;
        mount.aimY = y;
      }
    }
    this.aimX = x;
    this.aimY = y;
  }

  /** Java WeaponsComp.controlWeapons. */
  controlWeapons(rotate: boolean, shoot: boolean): void {
    for (const mount of this.mounts) {
      if (mount.weapon.controllable) {
        mount.rotate = rotate;
        mount.shoot = shoot;
      }
    }
    this.isRotate = rotate;
    this.isShooting = shoot;
  }

  // -- items (UnitComp Itemsc) ---------------------------------------------------

  item(): Item | null {
    return this.stack.amount > 0 ? this.stack.item : null;
  }
  stackAmount(): number { return this.stack.amount; }

  acceptsItem(item: Item): boolean {
    return this.type.itemCapacity > 0 &&
      (this.stack.amount === 0 || this.stack.item === item) &&
      this.stack.amount < this.type.itemCapacity;
  }

  /** Java UnitComp.addItem — returns the amount NOT added. */
  addItem(item: Item, amount = 1): number {
    const max = this.type.itemCapacity - this.stack.amount;
    const add = Math.min(amount, this.stack.item === item || this.stack.amount === 0 ? max : 0);
    if (this.stack.amount === 0 || this.stack.item === item) {
      this.stack.item = item;
      this.stack.amount += add;
    }
    return amount - add;
  }

  clearItem(): void {
    this.stack.amount = 0;
  }

  // -- statuses (StatusComp) -------------------------------------------------------

  /** Java StatusComp.apply. */
  apply(effect: StatusEffect | null, duration: number): void {
    if (effect == null || effect === StatusEffects.none || this.isImmune(effect)) return;

    if (this.statuses.length > 0) {
      for (const entry of this.statuses) {
        if (entry.effect === effect) {
          entry.time = Math.max(entry.time, duration);
          return;
        } else if (entry.effect != null && entry.effect.reactsWith(effect)) {
          // find reaction (opposites/affinities)
          const to = effect;
          if (entry.effect.applyTransition(this.transUnit(), to, this.entryData(entry), duration)) {
            return;
          }
        }
      }
    }

    if (!effect.reactive) {
      const entry = new StatusEntry();
      entry.damageTime = 0;
      entry.set(effect, duration);
      this.statuses.push(entry);
    }
  }

  private transUnit(): import('../type/types').TransUnit {
    const unit = this;
    return {
      x: unit.x,
      y: unit.y,
      team: unit.team.id,
      bounds: () => unit.bounds(),
      damage: (amount: number) => unit.damagePierce(amount),
      damagePierce: (amount: number) => unit.damagePierce(amount),
    };
  }

  private entryData(entry: StatusEntry): import('../type/types').StatusEntryData {
    const e = entry;
    return {
      effect: e.effect as StatusEffect,
      time: e.time,
      damageTime: e.damageTime,
      set: (effect: StatusEffect, time: number) => {
        e.effect = effect;
        e.time = time;
      },
    };
  }

  getDuration(effect: StatusEffect): number {
    const entry = this.statuses.find((e) => e.effect === effect);
    return entry == null ? 0 : entry.time;
  }

  clearStatuses(): void {
    this.statuses.length = 0;
  }

  /** Java StatusComp.update — ticks entries and recomputes the multipliers. */
  updateStatuses(): void {
    this.armorOverride = -1;
    this.speedMultiplier = this.damageMultiplier = this.healthMultiplier = this.reloadMultiplier = this.buildSpeedMultiplier = this.dragMultiplier = 1;
    this.disarmed = false;

    if (this.statuses.length === 0) return;

    for (let i = 0; i < this.statuses.length; i++) {
      const entry = this.statuses[i];
      entry.time = Math.max(entry.time - Time.delta, 0);

      if (entry.effect == null || (entry.time <= 0 && !entry.effect.permanent)) {
        this.statuses.splice(i, 1);
        i--;
        continue;
      }

      const effect = entry.effect;
      if (effect.dynamic) {
        this.speedMultiplier *= entry.speedMultiplier;
        this.healthMultiplier *= entry.healthMultiplier;
        this.damageMultiplier *= 1; // dynamic damage multiplier not tracked on entries; statuses with damageMultiplier use effect.damage
        this.reloadMultiplier *= entry.reloadMultiplier;
        this.buildSpeedMultiplier *= entry.buildSpeedMultiplier;
        this.dragMultiplier *= entry.dragMultiplier;
        if (entry.armorOverride >= 0) this.armorOverride = entry.armorOverride;
      } else {
        this.speedMultiplier *= effect.speedMultiplier;
        this.healthMultiplier *= effect.healthMultiplier;
        this.damageMultiplier *= effect.damageMultiplier;
        this.reloadMultiplier *= effect.reloadMultiplier;
        this.buildSpeedMultiplier *= effect.buildSpeedMultiplier;
        this.dragMultiplier *= effect.dragMultiplier;
      }

      this.disarmed = this.disarmed || effect.disarm;

      // StatusEffect.update: damage/heal ticks
      if (effect.damage > 0) {
        entry.damageTime += Time.delta;
        if (entry.damageTime >= 1) {
          this.damageContinuous(effect.damage * entry.damageTime);
          entry.damageTime = 0;
        }
      } else if (effect.damage < 0) {
        entry.damageTime += Time.delta;
        if (entry.damageTime >= 1) {
          this.heal(-effect.damage * entry.damageTime);
          entry.damageTime = 0;
        }
      }
      if (effect.intervalDamage > 0 && effect.intervalDamageTime > 0) {
        entry.damageTime += Time.delta;
        if (entry.damageTime >= effect.intervalDamageTime) {
          if (effect.intervalDamagePierce) {
            this.damagePierce(effect.intervalDamage * entry.damageTime);
          } else {
            this.damageContinuous(effect.intervalDamage * entry.damageTime);
          }
          entry.damageTime = 0;
        }
      }
    }
  }

  // -- damage/heal (ShieldComp + HealthComp) -----------------------------------

  /** Java ShieldComp.damage — armor + healthMultiplier + rules applied. */
  damage(amount: number, withEffect = true): void {
    const pre = this.hitTime;
    this.rawDamage(Damage.applyArmor(amount, this.armorOverride >= 0 ? this.armorOverride : this.armor) /
      this.healthMultiplier / state.rules.unitHealth(this.team));
    if (!withEffect) this.hitTime = pre;
  }

  /** Damage and pierce armor. */
  damagePierce(amount: number, withEffect = true): void {
    const pre = this.hitTime;
    this.rawDamage(amount / this.healthMultiplier / state.rules.unitHealth(this.team));
    if (!withEffect) this.hitTime = pre;
  }

  /** Damage and multiply armor received. */
  damageArmorMult(amount: number, armorMult: number, withEffect = true): void {
    const pre = this.hitTime;
    this.rawDamage(Damage.applyArmor(amount, (this.armorOverride >= 0 ? this.armorOverride : this.armor) * armorMult) /
      this.healthMultiplier / state.rules.unitHealth(this.team));
    if (!withEffect) this.hitTime = pre;
  }

  damageContinuous(amount: number): void {
    this.damage(amount * Time.delta, this.hitTime <= -10 + 9);
  }

  /** Java ShieldComp.rawDamage — shields absorb first. */
  private rawDamage(amount: number): void {
    const hadShields = this.shield > 0.0001;
    if (hadShields) this.shieldAlpha = 1;

    if (Number.isNaN(this.health)) this.health = 0;

    const shieldDamage = Math.min(Math.max(this.shield, 0), amount);
    this.shield -= shieldDamage;
    this.hitTime = 1;
    amount -= shieldDamage;

    if (amount > 0 && this.type.killable) {
      this.health -= amount;
      if (this.health <= 0 && !this.dead) {
        this.kill();
      }
    }
    // Fx.unitShieldBreak: TODO effects wave
  }

  heal(): void;
  heal(amount: number): void;
  heal(amount?: number): void {
    if (amount === undefined) {
      this.dead = false;
      this.health = this.maxHealth;
    } else {
      if (this.health < this.maxHealth && amount > 0) this.healTime = 1;
      this.health += amount;
      this.clampHealth();
    }
  }

  healFract(amount: number): void {
    this.heal(amount * this.maxHealth);
  }

  clampHealth(): void {
    this.health = Math.min(this.health, this.maxHealth);
    if (Number.isNaN(this.health)) this.health = 0;
  }

  damaged(): boolean { return this.health < this.maxHealth - 0.001; }

  // -- death ---------------------------------------------------------------------

  /** Java UnitComp.kill. */
  kill(): void {
    if (this.dead || !this.killable()) return;
    this.killed();
  }

  /** Java UnitComp.killed. */
  killed(): void {
    this.health = Math.min(this.health, 0);
    this.dead = true;

    // don't waste time when the unit is already on the ground, just destroy it
    if (!this.type.flying || !this.type.createWreck) {
      this.destroy();
    }
    // flying wrecks would fall here (renderer/effects wave)
  }

  /** Java UnitComp.destroy — explosions, events, crash damage, removal. */
  destroy(): void {
    if (!this.added || !this.killable()) return;

    // carried item explosion stats
    const item = this.item();
    const explosiveness = 2 + (item ? item.explosiveness * this.stack.amount * 1.53 : 0);
    const flammability = item ? item.flammability * this.stack.amount / 1.9 : 0;
    const power = item ? item.charge * Math.pow(this.stack.amount, 1.11) * 160 : 0;

    if (!this.spawnedByCore) {
      // simplified Damage.dynamicExplosion (radius from bounds, scaled item stats)
      const radius = (this.bounds() + this.type.legLength / 1.7) / 2;
      if (state.rules.damageExplosions) {
        const blast = explosiveness * 3.5 + flammability + power / 150;
        if (blast > 0.1) {
          Damage.damage(this.team, this.x, this.y, radius, blast * radius / 10, true);
        }
      }
    }

    Events.fire(new UnitDestroyEvent(this));

    // shootOnDeath weapons (suicide bombers)
    for (const mount of this.mounts) {
      if (mount.weapon.shootOnDeath && !(mount.weapon.bullet != null && mount.weapon.bullet.killShooter && mount.totalShots > 0)) {
        mount.reload = 0;
        mount.shoot = true;
        mount.weapon.update(this, mount);
      }
    }

    // crash damage for flying units
    if (this.type.flying && !this.spawnedByCore && this.type.createWreck && state.rules.unitCrashDamage(this.team) > 0) {
      const crashDamage = Math.pow(this.hitSize, 0.75) * this.type.crashDamageMultiplier * 2.5 * state.rules.unitCrashDamage(this.team);
      Damage.damage(this.team, this.x, this.y, Math.pow(this.hitSize, 0.94) * 1.25, crashDamage, true, false, true);
    }

    this.remove();
  }

  /** Java UnitComp.remove (entity removal + team count bookkeeping). */
  remove(): void {
    if (!this.added) return;
    this.added = false;
    this.team.data().updateCount(this.type, -1);
    Groups.unit.remove(this);
  }

  /** Java Entityc.add. */
  add(): void {
    if (this.added) return;
    this.added = true;
    this.team.data().updateCount(this.type, 1);
    Groups.unit.add(this);
  }

  // -- mining (MinerComp) ----------------------------------------------------------

  /** Java MinerComp.canMine(Item). */
  canMine(item: Item | null): boolean {
    if (item == null) return false;
    return this.type.mineTier >= item.hardness;
  }

  /** Java MinerComp.getMineResult. */
  getMineResult(tile: Tile | null): Item | null {
    if (tile == null) return null;
    let result: Item | null;
    if (this.type.mineFloor && tile.blockID === 0) {
      result = tile.drop();
    } else if (this.type.mineWalls) {
      result = tile.wallDrop();
    } else {
      return null;
    }
    return this.canMine(result) ? result : null;
  }

  /** Java MinerComp.validMine. */
  validMine(tile: Tile | null, checkDst = true): boolean {
    if (tile == null) return false;
    if (checkDst && !this.within(tile.worldx(), tile.worldy(), this.type.mineRange)) return false;
    return this.getMineResult(tile) != null;
  }

  /** Java MinerComp.canMine(). */
  canMineAtAll(): boolean {
    return this.type.mineSpeed * state.rules.unitMineSpeed(this.team) > 0 && this.type.mineTier >= 0;
  }

  mining(): boolean { return this.mineTile != null; }

  /** Java MinerComp.update — mining progress + pickup. */
  updateMining(): void {
    if (this.mineTile == null) return;

    const core = this.closestCore();
    const item = this.getMineResult(this.mineTile);

    // offload to core when full
    if (core != null && item != null && !this.acceptsItem(item) && this.within(core.x, core.y, Vars.mineTransferRange)) {
      const accepted = core.acceptStack(this.stack.item, this.stack.amount, this);
      if (accepted > 0) {
        this.stack.amount -= accepted;
        core.items?.add(this.stack.item, accepted);
      }
    }

    if (!this.validMine(this.mineTile)) {
      this.mineTile = null;
      this.mineTimer = 0;
    } else if (item != null) {
      this.mineTimer += Time.delta * this.type.mineSpeed * state.rules.unitMineSpeed(this.team);

      if (this.mineTimer >= 50 + (this.type.mineHardnessScaling ? item.hardness * 15 : 15)) {
        this.mineTimer = 0;
        if (this.acceptsItem(item)) {
          this.addItem(item, 1);
        } else {
          this.mineTile = null;
          this.mineTimer = 0;
        }
      }
    }
  }

  /** Java UnitComp.closestCore. */
  closestCore(): Building | null {
    return this.team.core() as Building | null;
  }

  /** Java UnitComp.closestEnemyCore (simplified: first enemy core found). */
  closestEnemyCore(): Building | null {
    for (const data of state.teams.active) {
      if (data.team !== this.team && data.cores.length > 0) {
        return data.cores[0] as Building;
      }
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Controller (simplified AI; Java ai/types/*.java)
  // ---------------------------------------------------------------------------

  /** Called by the game loop (Java AIController.updateUnit via Groups). */
  updateController(): void {
    switch (this.controller) {
      case 'attack': this.updateAttack(); break;
      case 'mine': this.updateMineAI(); break;
      case 'move':
      case 'retreat':
        this.updateMove(); break;
      default: break; // idle
    }
  }

  /** FlyingAI/GroundAI subset: approach target, aim, fire. */
  private updateAttack(): void {
    // validate / find target
    if (this.target != null) {
      const t = this.target;
      if (t.team === this.team || !Angles2.within(this.x, this.y, t.x, t.y, 1200) ||
        (isUnitTarget(t) && (t.dead || !t.added))) {
        this.target = null;
      }
    }
    if (this.target == null) {
      const scan = Math.max(this.type.maxRange, 240) * 2;
      this.target = Groups.unit.closestEnemy(this.team, this.x, this.y, scan, (u) =>
        (u.isFlying() ? this.type.targetAir : this.type.targetGround));
      if (this.target == null) {
        this.target = this.closestEnemyCore();
      }
    }

    if (this.target != null && this.hasWeapons()) {
      const t = this.target;
      if (this.type.circleTarget) {
        // circle around the target (bombers)
        const ang = Angles2.angle(t.x, t.y, this.x, this.y) + 1;
        this.movePref(new Vec2(Angles2.trnsx(ang, this.speed()), Angles2.trnsy(ang, this.speed())));
        this.lookAtPos(t.x, t.y);
      } else {
        const stopAt = this.type.range * 0.8;
        if (!this.within(t.x, t.y, stopAt)) {
          const ang = this.angleTo(t.x, t.y);
          this.movePref(new Vec2(Angles2.trnsx(ang, this.speed()), Angles2.trnsy(ang, this.speed())));
        }
        if (this.type.faceTarget) this.lookAtPos(t.x, t.y);
      }
    }

    // aim + fire
    if (this.target != null) {
      this.aim(this.target.x, this.target.y);
      const margin = (this.target as any).hitSize ? (this.target as any).hitSize : 8;
      const inRange = this.within(this.target.x, this.target.y, this.type.maxRange + margin);
      this.controlWeapons(inRange, inRange && this.canShoot());
    } else {
      this.controlWeapons(false, false);
      // no target: advance toward the enemy core (GroundAI/FlyingAI main-target behavior)
      const core = this.closestEnemyCore();
      if (core != null && !this.within(core.x, core.y, this.type.range * 0.8)) {
        const ang = this.angleTo(core.x, core.y);
        this.movePref(new Vec2(Angles2.trnsx(ang, this.speed()), Angles2.trnsy(ang, this.speed())));
        this.lookAtPos(core.x, core.y);
      }
    }
  }

  /** MinerAI subset: find ore of targetItem, fly to it, mine. */
  private updateMineAI(): void {
    if (this.mineTile == null || !this.validMine(this.mineTile, false)) {
      this.mineTile = this.findOreTile();
    }
    if (this.mineTile != null) {
      const tx = this.mineTile.worldx(), ty = this.mineTile.worldy();
      if (!this.within(tx, ty, this.type.mineRange * 0.9)) {
        const ang = this.angleTo(tx, ty);
        this.movePref(new Vec2(Angles2.trnsx(ang, this.speed()), Angles2.trnsy(ang, this.speed())));
      } else {
        this.lookAtPos(tx, ty);
        this.updateMining();
      }
      // deposit at core when full
      const core = this.closestCore();
      const item = this.item();
      if (core != null && item != null && !this.acceptsItem(item) && this.within(core.x, core.y, Vars.mineTransferRange)) {
        const ang = this.angleTo(core.x, core.y);
        this.movePref(new Vec2(Angles2.trnsx(ang, this.speed()), Angles2.trnsy(ang, this.speed())));
        if (this.within(core.x, core.y, 8)) {
          const accepted = core.acceptStack(item, this.stack.amount, this);
          if (accepted > 0) {
            this.stack.amount -= accepted;
            core.items?.add(item, accepted);
          }
        }
      }
    }
  }

  /** Find the nearest tile that drops a mineable item. */
  private findOreTile(): Tile | null {
    if (this.targetItem == null) {
      this.targetItem = (this.type.mineItems.length > 0 ? this.type.mineItems : [Items.copper])[0];
    }
    const range = Math.min(this.type.mineRange * 2, 200);
    const baseX = Math.floor(this.x / Vars.tilesize);
    const baseY = Math.floor(this.y / Vars.tilesize);
    const r = Math.ceil(range / Vars.tilesize);
    let best: Tile | null = null;
    let bestDist = Infinity;
    for (let dx = -r; dx <= r; dx++) {
      for (let dy = -r; dy <= r; dy++) {
        const tile = world.tile(baseX + dx, baseY + dy);
        if (tile == null) continue;
        const drop = this.type.mineFloor && tile.blockID === 0 ? tile.drop() : (this.type.mineWalls ? tile.wallDrop() : null);
        if (drop !== this.targetItem) continue;
        const d = dx * dx + dy * dy;
        if (d < bestDist) {
          bestDist = d;
          best = tile;
        }
      }
    }
    return best;
  }

  /** Simple steering toward moveCommand. */
  private updateMove(): void {
    if (this.moveCommand == null) return;
    const { x, y } = this.moveCommand;
    if (!this.within(x, y, 4)) {
      const ang = this.angleTo(x, y);
      this.movePref(new Vec2(Angles2.trnsx(ang, this.speed()), Angles2.trnsy(ang, this.speed())));
      this.lookAt(ang);
    }
  }

  // ---------------------------------------------------------------------------
  // Frame update (merged component updates)
  // ---------------------------------------------------------------------------

  /** Called once per frame by the game loop. */
  update(): void {
    // StatusComp
    this.updateStatuses();

    // controller AI
    this.updateController();

    // VelComp: integrate velocity + drag
    this.updatePhysics();

    // WeaponsComp: update all mounts
    this.updateWeapons();

    // HealthComp.update: hitTime
    this.hitTime -= Time.delta / 9;

    // ShieldComp.update: shieldAlpha
    this.shieldAlpha -= Time.delta / 15;
    if (this.shieldAlpha < 0) this.shieldAlpha = 0;

    // heal flash timer
    this.healTime -= Time.delta / 20;

    // TimedKillc (missiles): explode at end of lifetime
    if (this.type.isMissile) {
      this.time += Time.delta;
      if (this.time >= this.lifetime) {
        this.kill();
      }
    }

    // bounds (UnitComp)
    this.updateBounds();
  }

  /** Java VelComp.update + UnitComp drag calculation. */
  updatePhysics(): void {
    const floor = world.floorWorld(this.x, this.y);
    const floorDrag = this.isGrounded() ? ((floor as unknown as { dragMultiplier?: number }).dragMultiplier ?? 1) : 1;
    const drag = this.type.drag * floorDrag * this.dragMultiplier * state.rules.dragMultiplier;

    const px = this.x, py = this.y;
    this.move(this.vel.x * Time.delta, this.vel.y * Time.delta);
    if (px === this.x) this.vel.x = 0;
    if (py === this.y) this.vel.y = 0;
    this.vel.scl(Math.max(1 - drag * Time.delta, 0));
  }

  /** Java WeaponsComp.update. */
  updateWeapons(): void {
    for (const mount of this.mounts) {
      mount.weapon.update(this, mount);
    }
  }

  /** Java UnitComp bounds handling (clamped to map, killed far outside). */
  updateBounds(): void {
    if (!this.type.bounded) return;

    const left = 0, bot = 0;
    const right = world.unitWidth();
    const top = world.unitHeight();

    // repel out of bounds
    let dx = 0, dy = 0;
    if (this.x < left) dx += -(this.x - left) / 8;
    if (this.y < bot) dy += -(this.y - bot) / 8;
    if (this.x > right - Vars.tilesize) dx -= this.x - (right - Vars.tilesize) / 8;
    if (this.y > top - Vars.tilesize) dy -= this.y - (top - Vars.tilesize) / 8;
    if (dx !== 0 || dy !== 0) {
      this.vel.x += dx * Time.delta;
      this.vel.y += dy * Time.delta;
    }

    const margin = Vars.tilesize;
    this.x = Math.min(Math.max(this.x, left - margin), right - Vars.tilesize + margin);
    this.y = Math.min(Math.max(this.y, bot - margin), top - Vars.tilesize + margin);

    if (this.isGrounded()) {
      this.x = Math.min(Math.max(this.x, left), right - Vars.tilesize);
      this.y = Math.min(Math.max(this.y, bot), top - Vars.tilesize);
    }

    // kill when far out of bounds
    if (this.x < -250 + left || this.y < -250 + bot || this.x >= right + 250 || this.y >= top + 250) {
      this.kill();
    }
  }

  // -- save serialization stubs (units are written by the save wave; the fields
  // above are the ones TypeIO writes) ------------------------------------------

  /** Java TypeIO.writeUnit subset — stable field set for the save wave. */
  write(out: { f: (v: number) => void; s: (v: number) => void; b: (v: number) => void }): void {
    out.f(this.x);
    out.f(this.y);
    out.f(this.health);
    out.f(this.rotation);
    out.s(this.type.id);
    out.b(this.team.id);
  }

  toString(): string {
    return `Unit#${this.id}:${this.type.name} (${this.x}, ${this.y})`;
  }
}

function isUnitTarget(t: Unit | Building): t is Unit {
  return (t as Unit).mounts !== undefined;
}
