/**
 * Groups — port of mindustry.gen.Groups (entity group registries) + the spatial
 * query helpers from mindustry.entities.Units (closestEnemy / invalidateTarget /
 * nearby*).
 *
 * Runtime dependency note: this module intentionally imports NOTHING at runtime
 * (Unit/Bullet are `import type` only, which is erased). bullets.ts and unit.ts
 * both import Groups at runtime; keeping Groups dependency-free avoids import
 * cycles between the three entity modules.
 *
 * Java uses quad trees per team for spatial queries; this port uses linear scans
 * over per-team buckets (correct, O(n) instead of O(log n) — the renderer/wave
 * waves may swap in a quadtree behind the same methods).
 *
 * Shared arc-math helpers (Angles.trnsx/trnsy/angle/moveToward/within, Java
 * semantics) live here as `Angles2` because arc/util/math.ts is lead-owned and
 * bullets.ts/unit.ts both need them.
 */
import type { Team } from '../core/teams';
import type { Bullet } from './bullets';
import type { Unit } from './unit';

// ---------------------------------------------------------------------------
// Shared math helpers (arc.math.Angles / Mathf subsets with Java semantics)
// ---------------------------------------------------------------------------

export const Angles2 = {
  /** arc Angles.trnsx — x component of a rotation-length vector (degrees). */
  trnsx(angle: number, length: number, x = 0): number {
    return x + Math.cos(angle * Math.PI / 180) * length;
  },
  /** arc Angles.trnsy — y component of a rotation-length vector (degrees). */
  trnsy(angle: number, length: number, y = 0): number {
    return y + Math.sin(angle * Math.PI / 180) * length;
  },
  /** arc Angles.angle(x1, y1, x2, y2) — angle FROM (x1,y1) TO (x2,y2) in degrees. */
  angle(x1: number, y1: number, x2: number, y2: number): number {
    let a = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
    if (a < 0) a += 360;
    return a;
  },
  /** Smallest absolute difference between two angles (0..180). */
  angleDist(a: number, b: number): number {
    a = ((a - b) % 360 + 360) % 360;
    return a > 180 ? 360 - a : a;
  },
  /** Move `from` toward `to` by at most `amount` degrees (arc Angles.moveToward). */
  moveToward(from: number, to: number, amount: number): number {
    const diff = Angles2.angleDist(from, to);
    if (amount >= diff) return to;
    const sign = ((((to - from) % 360) + 540) % 360) - 180 >= 0 ? 1 : -1;
    return (from + sign * amount + 720) % 360;
  },
  /** Whether within(angle, target, cone) — arc Angles.within. */
  withinAngle(angle: number, target: number, cone: number): boolean {
    return Angles2.angleDist(angle, target) < cone;
  },
  dist2(x1: number, y1: number, x2: number, y2: number): number {
    const dx = x1 - x2, dy = y1 - y2;
    return dx * dx + dy * dy;
  },
  dst(x1: number, y1: number, x2: number, y2: number): number {
    return Math.sqrt(Angles2.dist2(x1, y1, x2, y2));
  },
  /** arc Position.within — distance check with radius margin. */
  within(x1: number, y1: number, x2: number, y2: number, dst: number): boolean {
    return Angles2.dist2(x1, y1, x2, y2) <= dst * dst;
  },
};

// ---------------------------------------------------------------------------
// Unit group
// ---------------------------------------------------------------------------

export type UnitPredicate = (u: Unit) => boolean;

/** Predicate always true. */
const ttrue: UnitPredicate = () => true;

/**
 * Group of all units. Maintains per-team buckets for O(team) iteration, like
 * Java's Group<Unit> with its team-indexed tree maps.
 */
export class UnitGroup {
  /** All units, in insertion order (Java Groups.unit). Do not mutate directly. */
  all: Unit[] = [];
  /** Units per team id (Java per-team quad trees). Do not mutate directly. */
  private readonly teamMap = new Map<number, Unit[]>();

  add(unit: Unit): void {
    if (this.all.includes(unit)) return;
    this.all.push(unit);
    this.bucket(unit.team).push(unit);
  }

  remove(unit: Unit): void {
    const i = this.all.indexOf(unit);
    if (i !== -1) this.all.splice(i, 1);
    const b = this.teamMap.get(unit.team.id);
    if (b !== undefined) {
      const j = b.indexOf(unit);
      if (j !== -1) b.splice(j, 1);
    }
  }

  bucket(team: Team): Unit[] {
    let b = this.teamMap.get(team.id);
    if (b === undefined) {
      b = [];
      this.teamMap.set(team.id, b);
    }
    return b;
  }

  /** Groups.unit.each — iterate all units (optionally of one team). */
  each(cons: (u: Unit) => void): void;
  each(team: Team, cons: (u: Unit) => void): void;
  each(teamOrCons: Team | ((u: Unit) => void), cons?: (u: Unit) => void): void {
    if (typeof teamOrCons === 'function') {
      for (let i = 0; i < this.all.length; i++) teamOrCons(this.all[i]);
    } else if (cons !== undefined) {
      const arr = this.teamMap.get(teamOrCons.id);
      if (arr === undefined) return;
      for (let i = 0; i < arr.length; i++) cons(arr[i]);
    }
  }

  /** Iterates enemy units of `team` in a square radius (Units.nearbyEnemies). */
  nearbyEnemies(team: Team, x: number, y: number, size: number, cons: (u: Unit) => void): void {
    const hw = size / 2;
    this.each((u) => {
      if (u.team === team) return;
      if (u.x < x - hw || u.x > x + hw || u.y < y - hw || u.y > y + hw) return;
      cons(u);
    });
  }

  /** Iterates units of `team` in a square radius (Units.nearby). */
  nearby(team: Team, x: number, y: number, size: number, cons: (u: Unit) => void): void {
    const hw = size / 2;
    this.each(team, (u) => {
      if (u.x < x - hw || u.x > x + hw || u.y < y - hw || u.y > y + hw) return;
      cons(u);
    });
  }

  count(): number { return this.all.length; }
  countByTeam(team: Team): number { return this.bucket(team).length; }

  /**
   * Units.closestEnemy — closest valid enemy of `team` within `range`, honoring
   * targetPriority (higher priority always wins over distance).
   */
  closestEnemy(team: Team, x: number, y: number, range: number, predicate: UnitPredicate = ttrue): Unit | null {
    let result: Unit | null = null;
    let cdist = 0;
    let cpriority = -99999;

    this.nearbyEnemies(team, x, y, range * 2, (e) => {
      // Java Units.java L304: `e.dead() || !predicate.get(e) || e.team ==
      // Team.derelict || !e.targetable(team) || e.inFogTo(team)` — turrets/AI
      // do not target fogged units (W14-FOG3 G4; with the fog rule off
      // inFogTo is false → unchanged).
      if (e.dead || !predicate(e) || !e.targetable(team) || e.inFogTo(team)) return;
      const dst2 = Angles2.dist2(x, y, e.x, e.y) - e.hitSize * e.hitSize;
      if (dst2 < range * range &&
        (result === null || dst2 < cdist || e.type.targetPriority > cpriority) &&
        e.type.targetPriority >= cpriority) {
        result = e;
        cdist = dst2;
        cpriority = e.type.targetPriority;
      }
    });

    return result;
  }

  /** Units.closest — closest ally unit of a team in a range. */
  closest(team: Team, x: number, y: number, range: number, predicate: UnitPredicate = ttrue): Unit | null {
    let result: Unit | null = null;
    let cdist = Infinity;
    this.nearby(team, x, y, range * 2, (u) => {
      if (!u.isValid() || !predicate(u)) return;
      const d = Angles2.dist2(x, y, u.x, u.y);
      if (d < cdist) {
        result = u;
        cdist = d;
      }
    });
    return result;
  }

  /**
   * Units.closestTarget analog without the building indexer (buildings wave
   * extends this): closest enemy unit within range.
   */
  closestTarget(team: Team, x: number, y: number, range: number, predicate?: UnitPredicate): Unit | null {
    return this.closestEnemy(team, x, y, range, predicate);
  }

  /**
   * Contract helper: nearest enemy of `from` (searching around from's position).
   */
  nearestEnemy(from: Unit, x: number, y: number, radius: number, predicate?: UnitPredicate): Unit | null {
    return this.closestEnemy(from.team, x, y, radius, predicate);
  }

  /** Java Units.invalidateTarget — whether the target is no longer valid. */
  static invalidateTarget(target: Unit | null, team: Team, x: number, y: number, range: number): boolean {
    if (target === null) return true;
    if (range !== Number.MAX_VALUE && !Angles2.within(x, y, target.x, target.y, range + target.hitSize / 2)) return true;
    if (target.team === team) return true;
    if (!target.isValid()) return true;
    if (!target.targetable(team)) return true;
    return false;
  }

  clear(): void {
    this.all.length = 0;
    this.teamMap.clear();
  }
}

// ---------------------------------------------------------------------------
// Bullet group
// ---------------------------------------------------------------------------

/** Group of all live bullets (Java Groups.bullet). */
export class BulletGroup {
  all: Bullet[] = [];

  add(bullet: Bullet): void {
    if (this.all.includes(bullet)) return;
    this.all.push(bullet);
  }

  remove(bullet: Bullet): void {
    const i = this.all.indexOf(bullet);
    if (i !== -1) this.all.splice(i, 1);
  }

  each(cons: (b: Bullet) => void): void {
    for (let i = 0; i < this.all.length; i++) cons(this.all[i]);
  }

  count(): number { return this.all.length; }

  clear(): void {
    this.all.length = 0;
  }
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

export const Groups = {
  unit: new UnitGroup(),
  bullet: new BulletGroup(),
  /** Java Groups.isClearing — true while the world is being cleared. */
  isClearing: false,

  /** Java Groups.clear — remove every entity. */
  clear(): void {
    Groups.isClearing = true;
    try {
      Groups.unit.clear();
      Groups.bullet.clear();
    } finally {
      Groups.isClearing = false;
    }
  },
};

export type { Unit, Bullet };
