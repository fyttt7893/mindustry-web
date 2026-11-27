/**
 * damage.ts — port of mindustry.entities.Damage (+ mindustry.entities.Lightning)
 * v159.7 @ c9686eb5.
 *
 * Sources:
 *   mindustry/core/src/mindustry/entities/Damage.java
 *   mindustry/core/src/mindustry/entities/Lightning.java
 *   mindustry/core/src/mindustry/entities/comp/ShieldComp.java  (armor path)
 *
 * Web-port notes / deviations (see final report):
 *  - Unit queries go through the W3-N behavior bridge (`queryUnits` /
 *    `registerUnitQuery`) instead of importing W3-M's Groups directly —
 *    Groups.unit did not exist when this was written, and the bridge is the
 *    codebase's designated sibling-wave integration point. The integration
 *    wave wires `registerUnitQuery((team, x, y, range, pred) => ...Groups.unit)`.
 *    Tests inject fake units the same way.
 *  - applyArmor formula (EXACT, from Damage.java + Vars.minArmorDamage):
 *      applyArmor(damage, armor) = max(damage - armor, 0.1 * damage)
 *    Units apply it inside ShieldComp.damage(); plain objects without a
 *    damage() method get it applied by this module.
 *  - tileDamage runs synchronously (Java defers with Time.run(0f)).
 *  - lineDamage is a simplified Damage.collideLine: no pierce caps, no laser
 *    absorbers, no per-bullet hit effects (those need W3-M's Bullet).
 *  - createLightning ports Lightning.create. Java spawns a damageLightning
 *    bullet per step; here each step damages enemies near the bolt point
 *    directly (armor + shocked status + Fx.hitLancer, like the bullet would)
 *    unless `DamageHooks.lightningBullet` is registered (W3-M integration).
 *  - dynamicExplosion: lightning/fireballs spawn immediately (no Time.run
 *    delays) and fireballs are skipped unless DamageHooks.spawnFireball is
 *    registered (needs Bullets).
 *  - applySuppression / findAbsorber / findLength / collideLaser / linecast /
 *    collidePoint are NOT ported (need Bullet + indexer + heal-suppression).
 */
import { Color } from '@/game/arc/graphics/color';
import { Mathf, Rand, Vec2 } from '@/game/arc/util/math';
import { Team } from '@/game/mindustry/core/teams';
import { world, World } from '@/game/mindustry/world/world';
import { Point2, Tile } from '@/game/mindustry/world/tile';
import { StatusEffect } from '@/game/mindustry/type/types';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import { registerUnitQuery } from '@/game/mindustry/world/blocks/behavior-bridge';
import { Groups } from './groups';
import { Effect, Fx, Pal } from './effects';

/** Vars.minArmorDamage (Java: 0.1f). */
export const minArmorDamage = 0.1;

const tilesize = 8;

// ===========================================================================
// structural unit view (satisfied by W3-M's Unit; loose for tests)
// ===========================================================================

/** What Damage needs from a unit. `damage` handles armor for real units. */
export interface DamageUnit {
  id: number;
  x: number;
  y: number;
  team: Team;
  health: number;
  maxHealth?: number;
  dead: boolean;
  armor?: number;
  hitSize?: number | (() => number);
  isPlayer?: () => boolean;
  hittable?: () => boolean;
  checkTarget?: (air: boolean, ground: boolean) => boolean;
  within?: (x: number, y: number, radius: number) => boolean;
  dst?: (x: number, y: number) => number;
  damage?: (amount: number) => void;
  apply?: (effect: StatusEffect, duration: number) => void;
  vel?: { add: (x: number, y: number) => void };
  mass?: () => number;
  type?: { hitSize?: number };
  [key: string]: any;
}

function unitHitSize(u: DamageUnit): number {
  if (typeof u.hitSize === 'function') return u.hitSize();
  if (typeof u.hitSize === 'number') return u.hitSize;
  if (u.type && typeof u.type.hitSize === 'number') return u.type.hitSize;
  return 8;
}

function unitDst(u: DamageUnit, x: number, y: number): number {
  if (typeof u.dst === 'function') return u.dst(x, y);
  return Mathf.dst(u.x, u.y, x, y);
}

function unitWithin(u: DamageUnit, x: number, y: number, radius: number): boolean {
  if (typeof u.within === 'function') return u.within(x, y, radius);
  return Mathf.dst2(u.x, u.y, x, y) <= radius * radius;
}

function unitHittable(u: DamageUnit): boolean {
  if (typeof u.hittable === 'function') return u.hittable();
  return !u.dead;
}

function unitCheckTarget(u: DamageUnit, air: boolean, ground: boolean): boolean {
  if (typeof u.checkTarget === 'function') return u.checkTarget(air, ground);
  return air || ground;
}

/** Java Units.nearbyEnemies(team, rect, cons) — via Groups.unit. */
function nearbyEnemies(team: Team | null, x: number, y: number, squareSize: number,
  cons: (u: DamageUnit) => void): void {
  if (team !== null) {
    Groups.unit.nearbyEnemies(team, x, y, squareSize, (u) => cons(u as unknown as DamageUnit));
  } else {
    // Java Units.nearby(rect) — every team
    const hw = squareSize / 2;
    Groups.unit.each((u) => {
      const d = u as unknown as DamageUnit;
      if (d.x >= x - hw && d.x <= x + hw && d.y >= y - hw && d.y <= y + hw) cons(d);
    });
  }
}

// Integration wiring (behavior-bridge header): expose Groups.unit to the
// block-behavior families. Identical to what the integration wave registers.
registerUnitQuery((team, x, y, range, pred) => {
  const out: unknown[] = [];
  if (team !== null) {
    Groups.unit.nearbyEnemies(team, x, y, range * 2, (u) => {
      if (pred(u as never)) out.push(u);
    });
  } else {
    Groups.unit.each((u) => {
      if (pred(u as never)) out.push(u);
    });
  }
  return out as never;
});

/**
 * Applies damage to a unit. Real units (W3-M Unit) apply armor/shields inside
 * damage() (ShieldComp); plain objects get applyArmor + health subtraction.
 */
function applyUnitDamage(u: DamageUnit, amount: number): void {
  if (typeof u.damage === 'function') {
    u.damage(amount);
    return;
  }
  const armor = typeof u.armor === 'number' ? u.armor : 0;
  u.health -= Damage.applyArmor(amount, armor);
  if (u.health <= 0 && !u.dead) {
    u.health = Math.min(u.health, 0);
    u.dead = true;
  }
}

// ===========================================================================
// hooks for later waves
// ===========================================================================

export const DamageHooks = {
  /** Fires.create(tile) — entities wave. */
  createFire: (_tile: Tile): void => { /* no-op until the fire system exists */ },
  /** Call.createBullet(Bullets.fireball, ...) — bullets wave. */
  spawnFireball: (_team: Team, _x: number, _y: number, _angle: number, _damage: number): void => { /* no-op */ },
  /**
   * Lightning per-step bullet spawn (Java Lightning.create's `hitCreate`).
   * When set, this replaces the built-in direct damage of createLightning.
   */
  lightningBullet: null as ((team: Team, x: number, y: number, rotation: number, damage: number) => void) | null,
};

// ===========================================================================
// Damage
// ===========================================================================

export const Damage = {

  /** Vars.minArmorDamage-scaled armor formula (Damage.applyArmor). */
  applyArmor(damage: number, armor: number): number {
    return Math.max(damage - armor, minArmorDamage * damage);
  },

  /** Radius falloff (Damage.calculateDamage). */
  calculateDamage(dist: number, radius: number, damage: number): number {
    const falloff = 0.4;
    const scaled = radius <= 0.00001 ? 1 : Mathf.lerp(1 - dist / radius, 1, falloff);
    return damage * scaled;
  },

  /**
   * Damages all enemy units in a radius (W3-P contract form of the unit half
   * of Java Damage.damage). Applies distance falloff, armor (for plain
   * objects; real Units apply it inside damage()), an optional status effect
   * and the explosion velocity push.
   */
  damageEnemies(
    team: Team, x: number, y: number, radius: number, damage: number,
    options?: { effect?: StatusEffect | null; duration?: number; air?: boolean; ground?: boolean; scaled?: boolean },
  ): void {
    const air = options?.air ?? true;
    const ground = options?.ground ?? true;
    const scaled = options?.scaled ?? false;

    nearbyEnemies(team, x, y, radius * 2, (unit) => {
      if (unit.team === team) return;
      if (!unitCheckTarget(unit, air, ground) || !unitHittable(unit)) return;
      if (!unitWithin(unit, x, y, radius + (scaled ? unitHitSize(unit) / 2 : 0))) return;

      const amount = this.calculateDamage(
        scaled ? Math.max(0, unitDst(unit, x, y) - unitHitSize(unit) / 2) : unitDst(unit, x, y),
        radius, damage,
      );
      applyUnitDamage(unit, amount);

      if (options?.effect != null && typeof unit.apply === 'function') {
        unit.apply(options.effect, options.duration ?? 60);
      }

      // velocity push (Java Damage.damage cons tail)
      if (unit.vel && typeof unit.mass === 'function') {
        const dx = unit.x - x, dy = unit.y - y;
        const dst = Mathf.len(dx, dy);
        const k = (radius > 0 ? 1 - dst / radius : 1) * 2 / unit.mass();
        const l = dst === 0 ? 0 : k / dst;
        unit.vel.add(dx * l, dy * l);
      }
    });
  },

  /**
   * Circular damage to enemy buildings (Java completeDamage — used when
   * `complete` is true, e.g. crashes and unit explosions).
   */
  damageBuildings(team: Team | null, x: number, y: number, radius: number, damage: number): void {
    const trad = Math.trunc(radius / tilesize);
    const cx = Math.round(x / tilesize);
    const cy = Math.round(y / tilesize);
    for (let dx = -trad; dx <= trad; dx++) {
      for (let dy = -trad; dy <= trad; dy++) {
        const tile = world.tile(cx + dx, cy + dy);
        if (tile !== null && tile.build !== null && (team === null || team !== tile.team()) &&
          dx * dx + dy * dy <= trad * trad) {
          tile.build.damageFrom(team, damage);
        }
      }
    }
  },

  /**
   * Java Damage.damage(team, x, y, radius, damage, complete, air, ground):
   * units in radius + buildings (tileDamage rays, or completeDamage when
   * `complete`).
   */
  damage(
    team: Team | null, x: number, y: number, radius: number, damage: number,
    complete = false, air = true, ground = true,
  ): void {
    if (team !== null) {
      this.damageEnemies(team, x, y, radius, damage, { air, ground });
    } else {
      // Java damage(null, ...): every unit nearby
      nearbyEnemies(null, x, y, radius * 2, (unit) => {
        if (!unitCheckTarget(unit, air, ground) || !unitHittable(unit) || !unitWithin(unit, x, y, radius)) return;
        applyUnitDamage(unit, this.calculateDamage(unitDst(unit, x, y), radius, damage));
        if (unit.vel && typeof unit.mass === 'function') {
          const dx = unit.x - x, dy = unit.y - y;
          const dst = Mathf.len(dx, dy);
          const k = (radius > 0 ? 1 - dst / radius : 1) * 2 / unit.mass();
          const l = dst === 0 ? 0 : k / dst;
          unit.vel.add(dx * l, dy * l);
        }
      });
    }

    if (ground) {
      if (!complete) {
        this.tileDamage(team, World_toTile(x), World_toTile(y), radius / tilesize, damage);
      } else {
        this.damageBuildings(team, x, y, radius, damage);
      }
    }
  },

  /** Java Damage.status — applies a status effect to enemies in range. */
  status(
    team: Team | null, x: number, y: number, radius: number,
    effect: StatusEffect, duration: number, air = true, ground = true,
  ): void {
    nearbyEnemies(team, x, y, radius * 2, (unit) => {
      if (team !== null && unit.team === team) return;
      if (!unitCheckTarget(unit, air, ground) || !unitHittable(unit) || !unitWithin(unit, x, y, radius)) return;
      if (typeof unit.apply === 'function') unit.apply(effect, duration);
    });
  },

  /**
   * Java Damage.tileDamage — per-building raycast damage from an explosion
   * (runs synchronously; Java defers one frame with Time.run(0f)).
   */
  tileDamage(team: Team | null, tx: number, ty: number, baseRadius: number, damage: number): void {
    const x = Mathf.clamp(tx, -100, world.width() + 100);
    const y = Mathf.clamp(ty, -100, world.height() + 100);

    const inside = world.build(x, y);
    // spawned inside a multiblock: deal the damage of an entire side
    if (inside !== null && inside.team !== team && (inside.block?.size ?? 1) > 1 && inside.health > damage) {
      const d = damage * Math.min(inside.block!.size, baseRadius * 0.4);
      inside.damageFrom(team, d);
      return;
    }

    const radius = Math.min(baseRadius, 100);
    const rad2 = radius * radius;
    const rays = Mathf.ceil(radius * 2 * Math.PI);
    const spacing = Math.PI * 2 / rays;
    const damages = new Map<number, number>();

    for (let i = 0; i <= rays; i++) {
      let dealt = 0;
      let startX = x;
      let startY = y;
      const endX = x + Math.trunc(Math.cos(spacing * i) * radius);
      const endY = y + Math.trunc(Math.sin(spacing * i) * radius);

      const xDist = Math.abs(endX - startX);
      const yDist = -Math.abs(endY - startY);
      const xStep = startX < endX ? 1 : -1;
      const yStep = startY < endY ? 1 : -1;
      let error = xDist + yDist;

      while (startX !== endX || startY !== endY) {
        const build = world.build(startX, startY);
        if (build !== null && build.team !== team) {
          // damage dealt at circle edge
          const edgeScale = 0.6;
          const mult = (1 - (Mathf.dst2(startX, startY, x, y) / rad2) + edgeScale) / (1 + edgeScale);
          const next = damage * mult - dealt;
          const p = Point2.pack(startX, startY);
          damages.set(p, Math.max(damages.get(p) ?? 0, next));
          dealt += build.health;

          if (next - dealt <= 0) {
            break;
          }
        }

        if (2 * error - yDist > xDist - 2 * error) {
          error += yDist;
          startX += xStep;
        } else {
          error += xDist;
          startY += yStep;
        }
      }
    }

    // apply damage
    for (const [pos, amount] of damages) {
      const build = world.build(Point2.x(pos), Point2.y(pos));
      if (build !== null) {
        build.damageFrom(team, amount);
      }
    }
  },

  /**
   * Simplified Damage.collideLine: damages enemy units and buildings along a
   * segment. No pierce cap / laser absorbers / per-bullet effects (W3-M).
   */
  lineDamage(
    team: Team, x: number, y: number, angle: number, length: number, damage: number,
  ): void {
    const x2 = x + Math.cos(angle * Math.PI / 180) * length;
    const y2 = y + Math.sin(angle * Math.PI / 180) * length;

    // buildings along the ray (each once)
    const hitBuilds = new Set<number>();
    World.raycastEachWorld(x, y, x2, y2, (cx, cy) => {
      const build = world.build(cx, cy);
      if (build !== null && build.team !== team && !hitBuilds.has(build.id)) {
        hitBuilds.add(build.id);
        build.damageFrom(team, damage);
      }
      return false;
    });

    // units near the segment
    const minX = Math.min(x, x2) - 12, maxX = Math.max(x, x2) + 12;
    const minY = Math.min(y, y2) - 12, maxY = Math.max(y, y2) + 12;
    const midX = (x + x2) / 2, midY = (y + y2) / 2;
    const queryRange = Math.max(Mathf.len(maxX - midX, maxY - midY), 16) * 2;
    nearbyEnemies(team, midX, midY, queryRange, (unit) => {
      if (unit.team === team || !unitHittable(unit)) return;
      const hs = unitHitSize(unit) / 2 + 3;
      if (distToSegment(unit.x, unit.y, x, y, x2, y2) <= hs) {
        applyUnitDamage(unit, damage);
      }
    });
  },

  /** Java Damage.damageUnits — predicate-filtered square damage. */
  damageUnits(
    team: Team | null, x: number, y: number, size: number, damage: number,
    predicate: (u: DamageUnit) => boolean, acceptor?: (u: DamageUnit) => void,
  ): void {
    nearbyEnemies(team, x, y, size * 2, (unit) => {
      if (!predicate(unit) || !unitHittable(unit)) return;
      // Java checks hitbox overlap with the centered square
      if (Math.abs(unit.x - x) > size + unitHitSize(unit) / 2 ||
        Math.abs(unit.y - y) > size + unitHitSize(unit) / 2) return;
      applyUnitDamage(unit, damage);
      acceptor?.(unit);
    });
  },

  /** Java Damage.createIncend — random fires in a range (hook-based). */
  createIncend(x: number, y: number, range: number, amount: number): void {
    for (let i = 0; i < amount; i++) {
      const cx = x + Mathf.random(-range, range);
      const cy = y + Mathf.random(-range, range);
      const tile = world.tileWorld(cx, cy);
      if (tile !== null) {
        DamageHooks.createFire(tile);
      }
    }
  },

  /**
   * Java Damage.dynamicExplosion — explosion scaled by block contents.
   * Lightning/fireballs spawn immediately (no Time.run delays); fireball
   * bullets require DamageHooks.spawnFireball (bullets wave).
   */
  dynamicExplosion(
    x: number, y: number, flammability: number, explosiveness: number, power: number,
    radius: number, damage = true, fire = true, ignoreTeam: Team | null = null,
    explosionFx = Fx.dynamicExplosion, baseShake = 3,
  ): void {
    if (damage) {
      for (let i = 0; i < Mathf.clamp(power / 700, 0, 8); i++) {
        const length = 5 + Mathf.clamp(Math.trunc(Math.pow(power, 0.98) / 500), 1, 18);
        Damage.createLightning(Team.derelict, Pal.power, 3 + Math.pow(power, 0.35),
          x, y, Mathf.random(0, 360), length + Mathf.random(-2, 2));
      }

      if (fire) {
        for (let i = 0; i < Mathf.clamp(flammability / 4, 0, 30); i++) {
          DamageHooks.spawnFireball(Team.derelict, x, y, Mathf.random(0, 360), 5);
        }
      }

      const waves = explosiveness <= 2 ? 0 : Mathf.clamp(Math.trunc(explosiveness / 11), 1, 25);
      const damagePerWave = explosiveness / 2;

      for (let i = 0; i < waves; i++) {
        const f = i;
        Damage.damage(ignoreTeam, x, y, Mathf.clamp(radius + explosiveness, 0, 50) * ((f + 1) / waves), damagePerWave, false);

        Fx.blockExplosionSmoke.at(x + Mathf.random(-radius, radius), y + Mathf.random(-radius, radius));
      }
    }

    if (explosiveness > 15) {
      Fx.shockwave.at(x, y);
    }

    if (explosiveness > 30) {
      Fx.bigShockwave.at(x, y);
    }

    const shake = Math.min(explosiveness / 4 + baseShake, 9);
    Effect.shake(shake, shake, x, y);
    explosionFx.at(x, y, radius / 8);
  },

  // -----------------------------------------------------------------------
  // Lightning (mindustry.entities.Lightning)
  // -----------------------------------------------------------------------

  /**
   * Java Lightning.create(team, color, damage, x, y, targetAngle, length).
   * Use Team.derelict to damage everyone.
   */
  createLightning(
    team: Team, color: Color, damage: number, x: number, y: number,
    targetAngle: number, length: number, hitter?: {
      team: Team;
      damageMultiplier?: () => number;
      type?: { collidesAir?: boolean; collidesGround?: boolean };
    } | null,
  ): void {
    createLightningInternal(hitter ?? null, null, lastSeed++, team, color, damage, x, y, targetAngle, length);
  },

  /**
   * Java Lightning.create(bulletCreated, team, color, damage, ...): a custom
   * per-step bullet type replaces damageLightning. `bulletCreated` is opaque —
   * it is forwarded to DamageHooks.lightningBullet.
   */
  createLightningBullet(
    bulletCreated: unknown, team: Team, color: Color, damage: number, x: number, y: number,
    targetAngle: number, length: number,
  ): void {
    createLightningInternal(null, bulletCreated, lastSeed++, team, color, damage, x, y, targetAngle, length);
  },
};

// ===========================================================================
// Lightning internals
// ===========================================================================

const lightningRand = new Rand();
const hit = new Set<number>();
const maxChain = 8;
const hitRange = 30;
let lastSeed = 0;

function createLightningInternal(
  hitter: { team: Team; damageMultiplier?: () => number; type?: { collidesAir?: boolean; collidesGround?: boolean } } | null,
  hitCreate: unknown,
  seed: number,
  team: Team,
  color: Color,
  damage: number,
  x: number,
  y: number,
  rotation: number,
  length: number,
): void {
  lightningRand.setSeed(BigInt(seed | 0));
  hit.clear();

  const lines: Vec2[] = [];
  const multiplier = hitter && typeof hitter.damageMultiplier === 'function' ? hitter.damageMultiplier() : 1;

  for (let i = 0; i < length / 2; i++) {
    // Java: hitCreate.create(null, team, x, y, rotation, damage * multiplier, ...)
    if (DamageHooks.lightningBullet !== null && hitCreate !== null) {
      DamageHooks.lightningBullet(team, x, y, rotation, damage * multiplier);
    } else {
      lightningStepDamage(hitter, team, x, y, damage * multiplier);
    }
    lines.push(new Vec2(x + randRange(3), y + randRange(3)));

    if (lines.length > 1) {
      // snap to insulated enemy buildings
      const from = lines[lines.length - 2];
      const to = lines[lines.length - 1];
      World.raycastEach(
        World_toTile(from.x), World_toTile(from.y), World_toTile(to.x), World_toTile(to.y),
        (wx, wy) => {
          const tile = world.tile(wx, wy);
          if (tile !== null && tile.build !== null && tile.build.isInsulated() && tile.team() !== team) {
            lines[lines.length - 1].set(wx * tilesize, wy * tilesize);
            return true;
          }
          return false;
        },
      );
    }

    // chain to the furthest nearby enemy
    const entities: DamageUnit[] = [];
    if (hit.size < maxChain) {
      nearbyEnemies(team, x, y, hitRange, (u) => {
        if (!hit.has(u.id) &&
          (hitter === null || unitCheckTarget(u, hitter.type?.collidesAir ?? true, hitter.type?.collidesGround ?? true))) {
          entities.push(u);
        }
      });
    }

    const furthest = findFurthest(x, y, entities);

    if (furthest !== null) {
      hit.add(furthest.id);
      x = furthest.x;
      y = furthest.y;
    } else {
      rotation += randRange(20);
      x += Math.cos(rotation * Math.PI / 180) * hitRange / 2;
      y += Math.sin(rotation * Math.PI / 180) * hitRange / 2;
    }
  }

  Fx.lightning.at(x, y, rotation, color, lines);
}

/**
 * Per-step damage in place of the damageLightning bullet: hits enemies close
 * to the bolt point (armor via damage(), shocked status, hitLancer effect).
 */
function lightningStepDamage(
  hitter: { team: Team } | null,
  team: Team,
  x: number,
  y: number,
  damage: number,
): void {
  if (damage <= 0) return;
  let anyHit = false;
  nearbyEnemies(team, x, y, 12, (u) => {
    if (hit.has(u.id) || !unitHittable(u)) return;
    hit.add(u.id);
    applyUnitDamage(u, damage);
    if (typeof u.apply === 'function' && StatusEffects.shocked != null) {
      u.apply(StatusEffects.shocked, 10);
    }
    Fx.hitLancer.at(u.x, u.y);
    anyHit = true;
  });
  if (!anyHit) {
    // building hit at the bolt tile (damageLightning collides with tiles)
    const build = world.build(World_toTile(x), World_toTile(y));
    if (build !== null && build.team !== team && !hit.has(build.id)) {
      hit.add(build.id);
      build.damageFrom(hitter?.team ?? team, damage);
      Fx.hitLancer.at(x, y);
    }
  }
}

/** Geometry.findFurthest. */
function findFurthest(x: number, y: number, seq: DamageUnit[]): DamageUnit | null {
  let furthest: DamageUnit | null = null;
  let fld = -1;
  for (const u of seq) {
    const dst = Mathf.dst2(u.x, u.y, x, y);
    if (dst > fld) {
      fld = dst;
      furthest = u;
    }
  }
  return furthest;
}

function randRange(amount: number): number {
  return Math.random() * amount * 2 - amount;
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1, dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Mathf.dst(px, py, x1, y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / l2;
  t = Mathf.clamp(t, 0, 1);
  return Mathf.dst(px, py, x1 + t * dx, y1 + t * dy);
}

/** World.toTile. */
function World_toTile(coord: number): number {
  return Math.round(coord / tilesize);
}
