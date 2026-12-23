/**
 * entities/fires.ts — port of mindustry.entities.Fires + the Fire entity
 * (mindustry/entities/comp/FireComp.java), v159.7.
 *
 * Sources:
 *   mindustry/core/src/mindustry/entities/Fires.java (L13-82)
 *   mindustry/core/src/mindustry/entities/comp/FireComp.java (L20-140)
 *
 * DEVIATIONS (documented):
 *  - Fires live in a flat array + per-tile Map (Java: pooled Fire entities
 *    registered into the world's per-tile fire array via Fires.register).
 *  - Java updates fires in Logic.updateEntities (Groups.all pass); this port
 *    runs Fire.update() from Trigger.afterGameUpdate (same frame, after the
 *    unit/building/bullet passes).
 *  - Fire draws at Layer.effect (110) in Java; here it is drawn from the
 *    renderer.drawOverlays hook (post-flying-unit — above Java's layer).
 *    Registered at ClientLoadEvent (renderer.ts evaluates after this module).
 *  - control.sound.loop(Sounds.loop_fire, this, 0.07f) per fire is skipped:
 *    the port's SoundControl loop system is an empty shell (audio wave) and N
 *    positional loops per fire would need it. Fire sounds stay silent until
 *    the loop system lands (see the W10-C2 report).
 *  - Drawf.light (fire glow, 50f + absin radius) is omitted — the port's
 *    dynamic light renderer is disabled (renderer.drawLight=false).
 *  - net.client() gates dropped (singleplayer port).
 */
import { Draw } from '@/game/arc/graphics/batch';
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { state, Env } from '@/game/mindustry/core/state';
import { Events, ResetEvent, WorldLoadEvent, ClientLoadEvent, Trigger } from '@/game/mindustry/core/events';
import { Team } from '@/game/mindustry/core/teams';
import { world } from '@/game/mindustry/world/world';
import type { Tile } from '@/game/mindustry/world/tile';
import { DamageHooks, Damage } from '@/game/mindustry/entities/damage';
import { Fx, Effect, ArcRand } from '@/game/mindustry/entities/effects';
import { BuildingFxHooks } from '@/game/mindustry/world/building-hooks';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import { Vars } from '@/game/mindustry/core/vars';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { randomSeedRange } from '@/game/mindustry/graphics/layer';
import { Bullets } from '@/game/mindustry/entities/bullets';
import { Puddles } from '@/game/mindustry/entities/puddles';
import type { Unit } from '@/game/mindustry/entities/unit';
import { Core } from '@/game/core';

/** Java Fires.baseLifetime (L14). */
const baseLifetime = 1000;

/** Java FireComp constants (L23-26). */
const frames = 40;
const duration = 90;
const spreadDelay = 22;
const fireballDelay = 40;
const ticksPerFrame = duration / frames;
const warmupDuration = 20;
const damageDelay = 40;
const tileDamage = 1.8;
const unitDamage = 3;

/** Java Mathf.random(spreadDelay) etc. — arc rand stream (float overload). */
const fireRand = new ArcRand();

/** Java Geometry.d4 (cardinal offsets). */
const d4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** All live fires. */
export const fires: Fire[] = [];

/** Per-tile fire map (Java world.tiles fire array). Keyed by tile.array(). */
const fireMap = new Map<number, Fire>();

/** Java FireComp (pooled Fire entity). */
export class Fire {
  static nextId = 0;

  id = ++Fire.nextId;
  tile: Tile | null = null;
  x = 0;
  y = 0;

  time = 0;
  lifetime = baseLifetime;

  // Java FireComp transients (L33-37)
  puddleFlammability = 0;
  damageTimer = fireRand.random(0, 40);
  spreadTimer = fireRand.random(0, spreadDelay);
  fireballTimer = fireRand.random(0, fireballDelay);
  warmup = 0;
  animation = fireRand.random(0, frames - 1);

  added = false;
  dead = false;

  /** Java Timedc.fin(). */
  fin(): number { return this.time / this.lifetime; }

  add(): void {
    this.added = true;
    this.dead = false;
    fires.push(this);
    Fires.register(this);
  }

  /** Java FireComp.remove (L126-129). */
  remove(): void {
    if (!this.added) return;
    this.added = false;
    this.dead = true;
    Fx.fireRemove.at(this.x, this.y, this.animation);
    Fires.remove(this.tile);
    const i = fires.indexOf(this);
    if (i !== -1) fires.splice(i, 1);
  }

  /** Java FireComp.update (L40-101). */
  update(): void {
    if (this.tile == null) {
      this.remove();
      return;
    }

    this.animation += Time.delta / ticksPerFrame;
    this.warmup += Time.delta;
    this.animation %= frames;

    // sound loop skipped (see deviations)

    // faster updates -> disappears more quickly
    // Java L51: 1f + Math.max(state.envAttrs.get(Attribute.water) * 10f, 0)
    const speedMultiplier = 1 + Math.max(state.envAttrs.get('water') * 10, 0);
    this.time = Mathf.clamp(this.time + Time.delta * speedMultiplier, 0, this.lifetime);

    if (this.time >= this.lifetime || this.tile == null || Number.isNaN(this.lifetime)) {
      this.remove();
      return;
    }

    const entity = this.tile.build;
    const damage = entity != null;

    const flammability = this.tile.getFlammability() + this.puddleFlammability;

    if (!damage && flammability <= 0) {
      this.time += Time.delta * 8;
    }

    if (damage) {
      this.lifetime += Mathf.clamp(flammability / 8, 0, 0.6) * Time.delta;
    }

    // Java L76-81: spread to a random neighbor
    if (flammability > 1 && (this.spreadTimer += Time.delta * Mathf.clamp(flammability / 5, 0.3, 2)) >= spreadDelay) {
      this.spreadTimer = 0;
      const p = d4[Math.floor(Math.random() * 4)]; // Java Mathf.random(3) — int, inclusive
      const other = world.tile(this.tile.x + p[0], this.tile.y + p[1]);
      Fires.create(other);
    }

    // Java L83-86: occasional fireball
    if (flammability > 0 && (this.fireballTimer += Time.delta * Mathf.clamp(flammability / 10, 0, 0.5)) >= fireballDelay) {
      this.fireballTimer = 0;
      // Java: Bullets.fireball.createNet(Team.derelict, x, y, Mathf.random(360f), -1f, 1, 1)
      Bullets.fireball.create(null, Team.derelict, this.x, this.y, Mathf.random(0, 360));
    }

    // Java L89-100: apply damage to nearby units & building
    if ((this.damageTimer += Time.delta) >= damageDelay) {
      this.damageTimer = 0;
      const p = Puddles.get(this.tile);
      this.puddleFlammability = p !== null ? p.getFlammability() / 3 : 0;

      if (damage && entity != null) {
        entity.damage(tileDamage);
      }
      // Java: Damage.damageUnits(null, tile.worldx(), tile.worldy(), tilesize, unitDamage,
      // unit -> !unit.isFlying() && !unit.isImmune(StatusEffects.burning),
      // unit -> unit.apply(StatusEffects.burning, 60 * 5))
      Damage.damageUnits(
        null, this.tile.worldx(), this.tile.worldy(), Vars.tilesize, unitDamage,
        (u) => {
          const unit = u as unknown as Unit;
          return !unit.isFlying() && !unit.isImmune(StatusEffects.burning);
        },
        (u) => {
          (u as unknown as Unit).apply(StatusEffects.burning, 60 * 5);
        },
      );
    }
  }

  /** Java FireComp.draw (L104-117). */
  draw(): void {
    if (Core.atlas === null) return;
    const name = `fire${Math.min(Math.trunc(this.animation), frames - 1)}`;
    if (!Core.atlas.has(name)) return;

    // Java: Draw.color(1f, 1f, 1f, Mathf.clamp(warmup / warmupDuration))
    Draw.color(1, 1, 1, Mathf.clamp(this.warmup / warmupDuration, 0, 1));
    Draw.z(110); // Layer.effect (z hint — see deviations)
    // Java: x + Mathf.randomSeedRange((int)y, 2), y + Mathf.randomSeedRange((int)x, 2)
    Draw.rect(
      Core.atlas.find(name),
      this.x + randomSeedRange(Math.trunc(this.y), 2),
      this.y + randomSeedRange(Math.trunc(this.x), 2),
    );
    Draw.reset();
    // Drawf.light omitted (see deviations)
  }

  /** Java FireComp.clipSize @Replace → 25. */
  clipSize(): number { return 25; }
}

/**
 * Fires — port of mindustry.entities.Fires (L13-82).
 */
export const Fires = {
  /** Java Fires.create (L17-33): start a fire on the tile / refresh lifetime. */
  create(tile: Tile | null): void {
    // Java: net.client() || tile == null || !state.rules.fire || !state.rules.hasEnv(Env.oxygen)
    if (tile == null || !state.rules.fire || !state.rules.hasEnv(Env.oxygen)) return;

    let fire = Fires.get(tile);

    if (fire == null) {
      fire = new Fire();
      fire.tile = tile;
      fire.lifetime = baseLifetime;
      fire.x = tile.worldx();
      fire.y = tile.worldy();
      fire.add();
    } else {
      fire.lifetime = baseLifetime;
      fire.time = 0;
    }
  },

  /** Java Fires.get(Tile) (L35-37). */
  get(tile: Tile | null): Fire | null {
    return tile == null ? null : fireMap.get(tile.array()) ?? null;
  },

  /** Java Fires.get(x, y) (L39-40). */
  getAt(x: number, y: number): Fire | null {
    if (!(x >= 0 && y >= 0 && x < world.width() && y < world.height())) return null;
    const tile = world.tile(x, y);
    return tile == null ? null : fireMap.get(tile.array()) ?? null;
  },

  /** Java Fires.set (private, L43-45). */
  set(tile: Tile, fire: Fire | null): void {
    if (fire === null) fireMap.delete(tile.array());
    else fireMap.set(tile.array(), fire);
  },

  /** Java Fires.has (L47-53). */
  has(x: number, y: number): boolean {
    if (!(x >= 0 && y >= 0 && x < world.width() && y < world.height())) return false;
    const fire = Fires.getAt(x, y);
    return fire != null && fire.added && fire.fin() < 1 && fire.tile != null && fire.tile.x === x && fire.tile.y === y;
  },

  /** Java Fires.extinguish (L58-69): shorten a fire's life by `intensity`. */
  extinguish(tile: Tile | null, intensity: number): void {
    if (tile != null) {
      const fire = Fires.get(tile);
      if (fire != null) {
        fire.time += intensity * Time.delta;
        Fx.steam.at(fire.x, fire.y);
        if (fire.time >= fire.lifetime) {
          Events.fireTrigger(Trigger.fireExtinguish);
        }
      }
    }
  },

  /** Java Fires.remove (L71-75). */
  remove(tile: Tile | null): void {
    if (tile != null) {
      Fires.set(tile, null);
    }
  },

  /** Java Fires.register (L77-81). */
  register(fire: Fire): void {
    if (fire.tile != null) {
      Fires.set(fire.tile, fire);
    }
  },
};

// ---------------------------------------------------------------------------
// frame loop + boot wiring
// ---------------------------------------------------------------------------

function updateFires(): void {
  if (!state.isGame || state.isPaused) return;
  // snapshot: updates may remove/spawn fires
  const snapshot = fires.slice();
  for (const fire of snapshot) {
    if (fire.dead || !fire.added) continue;
    fire.update();
  }
}

function drawFires(): void {
  for (const fire of fires) {
    fire.draw();
  }
}

/** World unload — drop every fire without removal fx (Java Groups.clear). */
function clearFires(): void {
  for (const fire of fires) {
    fire.added = false;
    fire.dead = true;
  }
  fires.length = 0;
  fireMap.clear();
}

Events.run(Trigger.afterGameUpdate, updateFires);
Events.on(ResetEvent, clearFires);
Events.on(WorldLoadEvent, clearFires);
Events.on(ClientLoadEvent, () => {
  renderer.drawOverlays.push(drawFires);

  // wire the damage.ts hooks (entities/damage.ts L160-165 — placeholder hooks
  // designed for this module; assignment, not an edit of damage.ts).
  // Wired LAZILY at client-load: a top-level assignment here TDZ-crashes when
  // damage.ts evaluates after fires.ts in the chunk graph (latent import cycle
  // damage.ts → bullets.ts → fires.ts → damage.ts, exposed by inputhandler.ts's
  // W11-A1b restructure — see agent-ctx/W11-D5b-PROGRESS.md 15:41-15:46).
  // By ClientLoadEvent every module has finished evaluating, so the bindings
  // are safe to touch.
  DamageHooks.createFire = (tile) => Fires.create(tile);
  DamageHooks.spawnFireball = (team, x, y, angle) => {
    Bullets.fireball.create(null, team, x, y, angle);
  };

  // Wire building.ts's destroy-explosion hook (leaf world/building-hooks.ts).
  // Java: BuildingComp.onDestroyed (BuildingComp.java L1519) —
  //   Damage.dynamicExplosion(x, y, flammability·flammabilityScale,
  //   explosiveness·3.5·explosivenessScale, power, tilesize·size/2,
  //   state.rules.damageExplosions, block.destroyEffect, block.baseShake).
  // Wired here (not in effects.ts): effects.ts must not statically import
  // ./damage — that edge reorders the module graph and TDZ-crashes boot
  // (bun-verified); fires.ts already imports both modules, so this adds ZERO
  // new graph edges. Same lazy-at-ClientLoad timing as DamageHooks above.
  BuildingFxHooks.exploded = (block, x, y, flammability, explosiveness, power) => {
    const fxEntry = block.destroyEffect !== null
      ? (Fx as unknown as Record<string, unknown>)[block.destroyEffect]
      : undefined;
    const explosionFx = fxEntry instanceof Effect ? fxEntry : Fx.dynamicExplosion;
    Damage.dynamicExplosion(
      x, y,
      flammability * block.flammabilityScale,
      explosiveness * 3.5 * block.explosivenessScale,
      power,
      Vars.tilesize * block.size / 2,
      state.rules.damageExplosions, true, null, explosionFx, block.baseShake,
    );
  };
});
