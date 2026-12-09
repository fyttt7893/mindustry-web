/**
 * bullets-extra.ts — the 4 remaining bullet type classes (W18-D1, items
 * 27+28), companion to entities/bullets.ts. Closes entities/bullet to 26/26.
 *
 * SOURCES (mindustry/core/src/mindustry/entities/bullet/):
 *   EmptyBulletType.java      (10 L) — config-only dummy (turret oxide ammo
 *                                    frag/interval carrier, Blocks.java L4771/L4776)
 *   MultiBulletType.java      (61 L) — spawns sub-bullets on create (modding API)
 *   PointBulletType.java      (72 L) — instant hitscan-ish point bullet
 *   InterceptorBulletType.java(53 L) — point-defense interceptor (pairs with
 *                                    PointDefenseBulletWeapon, modding API)
 *
 * Plus the two arc helpers they need, ported verbatim:
 *   arc/math/geom/Geometry.iterateLine (Geometry.java L222-237)
 *   mindustry/entities/EntityCollisions.collide (EntityCollisions.java L173-217)
 *
 * Vanilla usage: EmptyBulletType is used by content/Blocks.java (titan turret
 * oxide ammo cluster); Point/Multi/Interceptor are modding API (no vanilla
 * instantiation — verified by grepping content/ + type/ + world/). Wiring
 * notes for the oxide-ammo 1:1 fix are in the W18-D1 report (cross-task —
 * content/blocks.ts is an existing file).
 *
 * WEB-PORT NOTES:
 *  - The port's BulletType stores effects as NAME STRINGS (EffectName); the
 *    Fx registry is resolved through a local fxOf() (same as
 *    world/blocks/apply.ts L259-262).
 *  - BulletType.create in this port drops Java's mover/aimX/aimY/target
 *    params (bullets.ts L994-997); MultiBulletType.create uses the same
 *    reduced signature.
 *  - Java Bullet.deltaX/deltaY = x - lastX (HitboxComp); computed inline.
 */
import { world } from '@/game/mindustry/world/world';
import { Groups } from '@/game/mindustry/entities/groups';
import { Vec2, Mathf } from '@/game/arc/util/math';
import {
  BulletType,
  BasicBulletType,
  Damage,
} from '@/game/mindustry/entities/bullets';
import { Effect, Fx } from '@/game/mindustry/entities/effects';
import type { Bullet, BulletOwner } from '@/game/mindustry/entities/bullets';
import type { Team } from '@/game/mindustry/core/teams';

/** Java `instanceof Bullet` value check (Bullet is imported as a type). */
function isBullet(v: unknown): v is Bullet {
  return v != null && (v as Bullet).type !== undefined && (v as Bullet).vel !== undefined;
}

/** Effect name → Effect (apply.ts L259-262 convention). */
function fxOf(name: string): Effect | null {
  const fx = (Fx as unknown as Record<string, unknown>)[name];
  return fx instanceof Effect ? fx : null;
}

// ---------------------------------------------------------------------------
// EmptyBulletType (mindustry/entities/bullet/EmptyBulletType.java)
// ---------------------------------------------------------------------------

/**
 * Java EmptyBulletType (L5-11): a no-collision, zero-speed carrier bullet —
 * used purely as a config holder (frag/interval spawn tree, lifetime, ...).
 */
export class EmptyBulletType extends BulletType {
  constructor() {
    super();
    this.hittable = false;
    this.collidesGround = false;
    this.collidesAir = false;
    this.collidesTiles = false;
    this.speed = 0;
    this.keepVelocity = false;
  }
}

// ---------------------------------------------------------------------------
// MultiBulletType (mindustry/entities/bullet/MultiBulletType.java)
// ---------------------------------------------------------------------------

/** Java MultiBulletType (L11-61) — a fake bullet that spawns multiple sub-bullets when "fired". */
export class MultiBulletType extends BulletType {
  bullets: BulletType[] = [];
  /** Amount of times the bullet array is repeated. */
  repeat = 1;

  constructor(bullets?: BulletType[], repeat?: number) {
    super();
    if (bullets != null) this.bullets = bullets;
    if (repeat != null) this.repeat = repeat;
  }

  /** Java MultiBulletType.estimateDPS (L31-38). */
  override estimateDPS(): number {
    let sum = 0;
    for (const b of this.bullets) {
      sum += b.estimateDPS();
    }
    return sum;
  }

  /** Java MultiBulletType.calculateRange (L40-48). */
  protected override calculateRange(): number {
    let max = 0;
    for (const b of this.bullets) {
      // protected on the base class — duck-typed call (Java: b.calculateRange())
      const calc = (b as unknown as { calculateRange?: unknown }).calculateRange;
      max = Math.max(max, typeof calc === 'function' ? calc.call(b) : b.range);
    }
    return max;
  }

  /**
   * Java MultiBulletType.create (L50-61) — spawns every sub-bullet (repeat
   * times) instead of a real bullet; returns the last one created.
   */
  override create(
    owner: BulletOwner | null, team: Team, x: number, y: number, angle: number,
    velocityScl = 1, lifetimeScl = 1, data?: unknown,
  ): Bullet | null {
    angle += this.angleOffset;

    let last: Bullet | null = null;

    for (let i = 0; i < this.repeat; i++) {
      for (const bullet of this.bullets) {
        last = bullet.create(owner, team, x, y, angle, velocityScl, lifetimeScl, data);
      }
    }

    return last;
  }
}

// ---------------------------------------------------------------------------
// PointBulletType (mindustry/entities/bullet/PointBulletType.java)
// ---------------------------------------------------------------------------

/** Java static Geometry.iterateLine (arc Geometry.java L222-237). */
function iterateLine(start: number, x1: number, y1: number, x2: number, y2: number, segment: number, pos: (x: number, y: number) => void): number {
  const len = Mathf.dst(x1, y1, x2, y2);
  const steps = Math.trunc(len / segment);
  const step = 1 / steps;

  let offset = len;
  const tx = x2, ty = y2;
  for (let i = 0; i < steps; i++) {
    const s = step * i;
    // lerp toward (x2, y2)
    const px = x1 + (tx - x1) * s;
    const py = y1 + (ty - y1) * s;
    pos(px, py);
    offset -= step;
  }

  return offset;
}

/** Java PointBulletType statics (L8-9). */
let pointCdist = 0;
let pointResult: import('@/game/mindustry/entities/unit').Unit | null = null;

/**
 * Java PointBulletType (L7-72): a "bullet" that instantly travels to the
 * end of its velocity*Lifetime line, dropping trail effects along the way
 * and hitting the first unit/building at the destination.
 */
export class PointBulletType extends BulletType {
  /** Java: public float trailSpacing = 10f. */
  trailSpacing = 10;

  constructor() {
    super();
    this.scaleLife = true;
    this.lifetime = 100;
    this.collides = false;
    this.reflectable = false;
    this.keepVelocity = false;
  }

  /** Java PointBulletType.init(Bullet) (L19-71). */
  override initBullet(b: Bullet): void {
    super.initBullet(b);

    const px = b.x + b.lifetime * b.vel.x;
    const py = b.y + b.lifetime * b.vel.y;
    const rot = b.rotationValue();

    iterateLine(0, b.x, b.y, px, py, this.trailSpacing, (x, y) => {
      // Java: trailEffect.at(x, y, rot)
      fxOf(this.trailEffect)?.at(x, y, rot);
    });

    b.time = b.lifetime;
    b.set(px, py);

    // calculate hit entity (Java L38-55)
    pointCdist = 0;
    pointResult = null;
    const range = 1;

    // Java: Units.nearbyEnemies(b.team, px - range, py - range, range*2f, range*2f, ...)
    // — the port's nearbyEnemies is center-based with a full size.
    Groups.unit.nearbyEnemies(b.team, px, py, range * 2, (e) => {
      if (e.dead || !e.checkTarget(this.collidesAir, this.collidesGround) || !e.hittable()) return;

      // Java: e.hitbox(Tmp.r1); if(!Tmp.r1.contains(px, py)) return; — the
      // hitbox is a hitSize-sized square centered on the unit.
      if (Math.abs(px - e.x) > e.hitSize / 2 || Math.abs(py - e.y) > e.hitSize / 2) return;

      const dst = e.dstTo(px, py) - e.hitSize;
      if (pointResult == null || dst < pointCdist) {
        pointResult = e;
        pointCdist = dst;
      }
    });

    if (pointResult != null) {
      b.collisionUnit(pointResult, px, py);
    } else if (this.collidesTiles) {
      const build = world.buildWorld(px, py);
      if (build != null && build.team !== b.team) {
        Damage.buildCollision(build, b); // Java: build.collision(b)
        this.hitBullet(b, px, py);
        b.hit = true;
      }
    }

    b.remove();

    b.vel.zero(); // Java setZero()
  }
}

// ---------------------------------------------------------------------------
// InterceptorBulletType (mindustry/entities/bullet/InterceptorBulletType.java)
// ---------------------------------------------------------------------------

/**
 * Java EntityCollisions.collide (EntityCollisions.java L173-217) — swept-AABB
 * intersection test between two moving boxes; writes the collision point to
 * `out` and returns whether they collide within one step. Ported verbatim
 * (including the 0/0 NaN quirks, which behave identically in JS).
 */
export function entityCollisionsCollide(
  x1: number, y1: number, w1: number, h1: number, vx1in: number, vy1in: number,
  x2: number, y2: number, w2: number, h2: number, vx2: number, vy2: number,
  out: Vec2,
): boolean {
  const px = vx1in, py = vy1in;

  let vx1 = vx1in - vx2;
  let vy1 = vy1in - vy2;

  let xInvEntry: number, yInvEntry: number;
  let xInvExit: number, yInvExit: number;

  if (vx1 > 0.0) {
    xInvEntry = x2 - (x1 + w1);
    xInvExit = (x2 + w2) - x1;
  } else {
    xInvEntry = (x2 + w2) - x1;
    xInvExit = x2 - (x1 + w1);
  }

  if (vy1 > 0.0) {
    yInvEntry = y2 - (y1 + h1);
    yInvExit = (y2 + h2) - y1;
  } else {
    yInvEntry = (y2 + h2) - y1;
    yInvExit = y2 - (y1 + h1);
  }

  const xEntry = xInvEntry / vx1;
  const xExit = xInvExit / vx1;
  const yEntry = yInvEntry / vy1;
  const yExit = yInvExit / vy1;

  const entryTime = Math.max(xEntry, yEntry);
  const exitTime = Math.min(xExit, yExit);

  if (entryTime > exitTime || xExit < 0.0 || yExit < 0.0 || xEntry > 1.0 || yEntry > 1.0) {
    return false;
  } else {
    const dx = x1 + w1 / 2 + px * entryTime;
    const dy = y1 + h1 / 2 + py * entryTime;

    out.set(dx, dy);

    return true;
  }
}

/** Java Tmp.v1 stand-in (module-local, single-threaded like Java's Tmp). */
const tmpV1 = new Vec2();

/**
 * Java InterceptorBulletType (L10-53): "can only be used with
 * PointDefenseBulletWeapon" — chases the Bullet stored in its `data` and
 * detonates on swept overlap, damaging or removing it.
 */
export class InterceptorBulletType extends BasicBulletType {
  constructor(speed?: number, damage?: number, bulletSprite?: string) {
    super(speed, damage, bulletSprite);
  }

  /** Java InterceptorBulletType.update(Bullet) (L28-51). */
  override updateBullet(b: Bullet): void {
    super.updateBullet(b);

    const other = isBullet(b.data) ? b.data : null;
    if (other != null) {
      if (other.added) { // Java isAdded()
        // check for an overlap between the two bullet trajectories; it is the
        // responsibility of the creator to make sure the bullet is a valid target
        if (entityCollisionsCollide(
          b.x, b.y,
          b.hitSize, b.hitSize,
          b.x - b.lastX, b.y - b.lastY, // deltaX/deltaY
          other.x, other.y,
          other.hitSize, other.hitSize,
          other.x - other.lastX, other.y - other.lastY,
          tmpV1,
        )) {
          b.set(tmpV1.x, tmpV1.y);

          this.hitBullet(b, b.x, b.y);
          b.remove();

          if (other.damage > this.damage) {
            other.damage -= b.damage;
          } else {
            other.remove();
          }
        }
      } else {
        b.data = null;
      }
    }
  }
}
