/**
 * aicontroller.ts — port of mindustry/entities/units/AIController.java (v159.7
 * @ c9686eb5): the base class of every unit AI controller. Provides the
 * updateUnit() template (fallback → visuals → targeting → movement), weapon
 * mount targeting, shared movement helpers (moveTo / circle / circleAttack /
 * pathfind) and target-flag queries.
 *
 * SOURCES:
 *   mindustry/core/src/mindustry/entities/units/AIController.java (all)
 *   mindustry/core/src/mindustry/entities/Units.java (invalidateTarget L151-167,
 *     closest L358-391 incl. scoring overload, closestTarget L257-281,
 *     findDamagedTile L212-214)
 *   mindustry/core/src/mindustry/ai/BlockIndexer.java (getFlagged L315-317,
 *     getEnemy L389-410 — reimplemented over state.teams building lists because
 *     the port has no per-flag building index)
 *
 * WEB-PORT NOTES / DEVIATIONS:
 *  - Java controllers are attached to units via UnitType.controller provs and
 *    unit.controller(); this port's Unit class keeps a STRING state field, so
 *    controllers here are driven by ai/index.ts (registry + WeakMap of
 *    controller state per unit). `unit(unit)` becomes the `unit` field setter.
 *  - Predict.intercept (Java entities/predict) is not ported yet (W10-F4 owns
 *    logic/predict.ts); like weapons/turrets, aim uses the target's CURRENT
 *    position (see units.ts L812, turrets.ts L15 conventions).
 *  - unit.wobble() / prefRotation() (visual) are approximated: flying units
 *    face their velocity heading — identical to the AI-visuals handling in
 *    entities/unit.ts circleAttack (L1093-1097).
 *  - Mechc (mech units) do not exist in this port; omniMovement checks only.
 *  - Payloadc (unloadPayloads) is a no-op — payloads are W10-B2.
 *  - CommandAI/stances (batch 2) are not ported: hasStance() returns false.
 *  - avoidUnit flow-field avoidance ids (PhysicsProcess) are not ported; the
 *    pathfinder Flowfield.getNextTile has no avoidance parameter.
 */
import { Vec2, Mathf } from '@/game/arc/util/math';
import { Predict } from '@/game/mindustry/entities/predict';
import { Time } from '@/game/arc/util/time';
import { Interval } from '@/game/mindustry/world/building';
import type { Building } from '@/game/mindustry/world/building';
import { state } from '@/game/mindustry/core/state';
import { Team } from '@/game/mindustry/core/teams';
import { world, World } from '@/game/mindustry/world/world';
import type { Tile } from '@/game/mindustry/world/tile';
import { BlockFlag, BlockStatus } from '@/game/mindustry/world/block';
import { Groups, Angles2 } from '@/game/mindustry/entities/groups';
import type { Unit } from '@/game/mindustry/entities/unit';
// W21-B2: exact unit collision layer (UnitComp L477-480 + UnderwaterMoveComp
// L24-27) for circleAttack's same-layer avoidance check (AIController L326).
// physics.ts has no ai/ imports — no cycle.
import { collisionLayer } from '@/game/mindustry/entities/physics';
import { waves } from '@/game/mindustry/game/waves';
import { Pathfinder, costGround, costLegs, costNaval, costNone, costHover } from '@/game/mindustry/ai/pathfinder';
import type { Flowfield } from '@/game/mindustry/ai/pathfinder';

/**
 * Java Teamc — anything with a position and a team. In this port every
 * possible target is a Unit or a Building (both satisfy the shape).
 */
export type Teamc = Unit | Building;

/** Java Position — anything with coordinates (moveTo/circle accept these). */
export type Position = { x: number; y: number };

// ---------------------------------------------------------------------------
// shared helpers (Units.java / Sized)
// ---------------------------------------------------------------------------

/** Java Sized.hitSize() — Unit.hitSize is a FIELD, Building.hitSize() a METHOD. */
export function targetHitSize(t: Teamc): number {
  const raw = t as unknown as { hitSize?: number | (() => number) };
  if (typeof raw.hitSize === 'function') return (raw.hitSize as () => number).call(t);
  return typeof raw.hitSize === 'number' ? raw.hitSize : 0;
}

/** Whether a Teamc target is a unit (duck-typed on `mounts`, unit.ts pattern). */
export function isUnitTarget(t: Teamc): t is Unit {
  return (t as Unit).mounts !== undefined;
}

/**
 * Java Units.invalidateTarget(Posc, Team, x, y, range) — Units.java L151-157.
 * range = Number.MAX_VALUE skips the distance check.
 */
export function invalidateTarget(target: Teamc | null, team: Team, x: number, y: number, range: number): boolean {
  return target == null ||
    (range !== Number.MAX_VALUE && !Angles2.within(x, y, target.x, target.y, range + targetHitSize(target) / 2)) ||
    target.team === team ||
    !target.isValid() ||
    (isUnitTarget(target) && !target.targetable(team));
}

/** Java Units.invalidateTarget(Teamc, Unit, range) — Units.java L165-167. */
function invalidFor(target: Teamc | null, unit: Unit, range: number): boolean {
  return invalidateTarget(target, unit.team, unit.x, unit.y, range);
}

/** Java Geometry.findClosest(x, y, array) — closest by dst2. */
function findClosest<T extends { x: number; y: number }>(x: number, y: number, array: T[]): T | null {
  let closest: T | null = null;
  let cdist = Infinity;
  for (const t of array) {
    const dist = Angles2.dist2(x, y, t.x, t.y);
    if (dist < cdist) {
      closest = t;
      cdist = dist;
    }
  }
  return closest;
}

/**
 * arc Vec2.setLength(len) — magnitude becomes |len| (setLength2 squares the
 * sign away), direction preserved; a zero vector stays zero. The port Vec2
 * lacks this method (arc/util/math.ts is shared, not owned by the AI wave).
 */
export function setLength(v: Vec2, len: number): Vec2 {
  const old = v.len();
  if (old === 0) return v;
  const mag = Math.abs(len) / old;
  v.x *= mag;
  v.y *= mag;
  return v;
}

/** arc Vec2.limit(len) — clamps the magnitude to len (len² compare). */
export function limitVec(v: Vec2, cap: number): Vec2 {
  return v.len2() > cap * cap ? setLength(v, cap) : v;
}

/** Unit scoring function (Java Sortf: lower cost wins). */
export type UnitSort = (u: Unit, x: number, y: number) => number;

/**
 * Java Units.closest(team, x, y, range, predicate, sort) — Units.java L376-391:
 * lowest score wins; scores of Infinity are skipped by the `result == null`
 * guard semantics only insofar as no unit produces them.
 */
export function closestScored(team: Team, x: number, y: number, range: number,
  predicate: (u: Unit) => boolean, sort: UnitSort): Unit | null {
  let result: Unit | null = null;
  let cdist = 0;
  Groups.unit.nearby(team, x, y, range * 2, (e) => {
    if (!e.isValid() || !predicate(e)) return;
    const dist = sort(e, x, y);
    if (result === null || dist < cdist) {
      result = e;
      cdist = dist;
    }
  });
  return result;
}

/** Blocks of `team` with `flag` (Java BlockIndexer.getFlagged — flag index). */
function flaggedBuildings(team: Team, flag: BlockFlag): Building[] {
  const out: Building[] = [];
  for (const b of state.teams.get(team).buildings as Building[]) {
    if (b != null && b.block != null && b.block.flags.has(flag)) out.push(b);
  }
  return out;
}

/**
 * Java BlockIndexer.getEnemy(team, flag) — BlockIndexer.java L389-410: all
 * buildings with `flag` belonging to teams present on the map (or every team
 * when none are registered) that are not `team` (derelict excluded unless
 * coreCapture).
 */
function enemyFlaggedBuildings(team: Team, flag: BlockFlag): Building[] {
  const out: Building[] = [];
  const push = (enemy: Team): void => {
    if (enemy === team || (enemy === Team.derelict && !state.rules.coreCapture)) return;
    for (const b of flaggedBuildings(enemy, flag)) out.push(b);
  };

  if (state.teams.present.length === 0) {
    for (const enemy of Team.all) push(enemy);
  } else {
    for (const data of state.teams.present) push(data.team);
  }
  return out;
}

/**
 * Java Units.findDamagedTile(team, x, y) — Units.java L212-214: the closest
 * damaged building of the team (indexer.getDamaged().min(dst2)).
 */
export function findDamagedTile(team: Team, x: number, y: number): Building | null {
  let best: Building | null = null;
  let bestDst = Infinity;
  for (const b of state.teams.get(team).buildings as Building[]) {
    if (b == null || !b.isValid() || b.health >= b.block!.health) continue;
    const d = Angles2.dist2(x, y, b.x, b.y);
    if (d < bestDst) {
      bestDst = d;
      best = b;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// AIController
// ---------------------------------------------------------------------------

/**
 * CommandAI-stance delegation hook (Java AIController.hasStance L56-62 looks
 * up `unit.controller() instanceof CommandAI`). Registered by ai/index.ts at
 * module load — a direct runtime import of the registry from here would make
 * aicontroller ↔ index ↔ types a circular-extends hazard (a types/* module
 * being the cluster entry would extend a partially-evaluated AIController).
 */
export type StanceDelegate = (unit: Unit, stance: unknown) => boolean;
let stanceDelegate: StanceDelegate | null = null;

/** Called once by ai/index.ts (boot) to wire CommandAI stance lookups. */
export function setStanceDelegate(fn: StanceDelegate | null): void {
  stanceDelegate = fn;
}

/** Java AIController — base class of all unit AIs. */
export class AIController {
  /** Java: protected static final float rotateBackTimer = 60f * 5f. */
  protected static readonly rotateBackTimer = 60 * 5;
  /** Java timer slot indices. */
  protected static readonly timerTarget = 0;
  protected static readonly timerTarget2 = 1;
  protected static readonly timerTarget3 = 2;
  protected static readonly timerTarget4 = 3;

  /** Java protected Unit unit (set via unit(unit) / the registry). */
  unit: Unit | null = null;
  /** Java Interval timer (4 slots). */
  protected timer = new Interval(4);
  /** Java fallback controller (field). */
  protected fallback: AIController | null = null;
  protected noTargetTime = 0;

  /** Main target that is being faced (Java @Nullable Teamc target). */
  target: Teamc | null = null;
  protected bomberTarget: Teamc | null = null;
  protected turningAway = false;

  constructor() {
    this.resetTimers();
  }

  protected resetTimers(): void {
    // Java: timer.reset(timerTarget, Mathf.random(40f)) etc.
    this.timer.reset(AIController.timerTarget, Mathf.random(40));
    this.timer.reset(AIController.timerTarget2, Mathf.random(60));
  }

  /** Non-null unit accessor (methods assume unit(unit) was called first). */
  protected get u(): Unit {
    return this.unit as Unit;
  }

  /** Java AIController.updateUnit — the AI tick template. */
  updateUnit(): void {
    // use fallback AI when possible
    if (this.useFallback() && (this.fallback !== null || (this.fallback = this.fallbackController()) !== null)) {
      if (this.fallback.unit !== this.unit) this.setUnit(this.unit);
      this.fallback.updateUnit();
      return;
    }

    this.updateVisuals();
    this.updateTargeting();
    this.updateMovement();
  }

  /**
   * Java AIController.unit(Unit) — assign the controlled unit. `init()` runs
   * whenever the unit changes.
   */
  setUnit(unit: Unit | null): void {
    if (this.unit === unit) return;
    this.unit = unit;
    this.init();
  }

  /**
   * Java AIController.hasStance (L56-62): delegates to the unit's CommandAI
   * when the unit is commanded (see the stanceDelegate hook above).
   */
  hasStance(stance: unknown): boolean {
    return this.unit != null && stanceDelegate != null && stanceDelegate(this.unit, stance);
  }

  /** Java AIController.stanceChanged (L66) — called when the parent CommandAI changes its stance. */
  stanceChanged(): void { /* optional hook */ }

  /**
   * Java AIController.keepState (L72-76): whether controller state should not
   * be reset after reading (save/load — the port does not serialize state).
   */
  keepState(): boolean {
    return false;
  }

  /** Java AIController.isLogicControllable (L82-84). */
  isLogicControllable(): boolean {
    return true;
  }

  /** Java stopShooting. */
  stopShooting(): void {
    for (const mount of this.u.mounts) {
      mount.shoot = false;
    }
  }

  /**
   * Java AIController.fallback() (L93-96) — renamed `fallbackController`
   * (TS forbids a field and method sharing the name `fallback`).
   */
  fallbackController(): AIController | null {
    return null;
  }

  useFallback(): boolean {
    return false;
  }

  /** Java AIController.updateVisuals (L102-108) — flying units wobble
   *  (type.wobble) and face prefRotation(); ground units do nothing. W21-B2
   *  1:1 (was: look at velocity only when moving — wobble + mine-tile/build
   *  facing were missing). */
  updateVisuals(): void {
    if (this.u.isFlying()) {
      if (this.u.type.wobble) this.u.wobble(); // UnitComp.java L94-97
      this.u.lookAt(this.u.prefRotation()); // UnitComp.java L194-202
    }
  }

  updateMovement(): void { /* overridden */ }

  /** Java AIController.updateTargeting — weapons targeting (default). */
  updateTargeting(): void {
    if (this.u.hasWeapons()) {
      this.updateWeapons();
    }
  }

  /**
   * Java AIController.faceTarget (L121-129): looks at the target (predictive
   * intercept in Java; current position here — see header deviation), or the
   * movement heading. Omni-movement units only (no Mechc in this port).
   */
  faceTarget(): void {
    if (this.u.type.omniMovement) {
      if (!invalidFor(this.target, this.u, this.u.range()) && this.u.type.faceTarget && this.u.type.hasWeapons()) {
        // Java AIController.faceTarget L124: predictive look with the FIRST
        // weapon's bullet (entities/predict.ts interceptBullet = the
        // intercept(src, dst, BulletType) overload).
        const to = Predict.interceptBullet(this.u, this.target!, this.u.type.weapons[0].bullet);
        this.u.lookAtPos(to.x, to.y);
      } else if (this.u.vel.len() > 0.1) { // Java unit.moving()
        this.u.lookAt(this.u.vel.angle());
      }
    }
  }

  /** Java AIController.faceMovement. */
  faceMovement(): void {
    if (this.u.type.omniMovement && this.u.vel.len() > 0.1) {
      this.u.lookAt(this.u.vel.angle());
    }
  }

  /** Java AIController.invalid(Teamc). */
  invalid(target: Teamc | null): boolean {
    return invalidateTarget(target, this.u.team, this.u.x, this.u.y, Number.MAX_VALUE);
  }

  /** Java AIController.pathfind(pathTarget) overloads (L141-161). */
  pathfind(pathTarget: number, stopAtTargetTile = true): void {
    // Java: costType = unit.type.flowfieldPathType (UnitType.initPathType)
    const costType = this.flowfieldCostType();

    const tile = this.tileOn();
    if (tile == null) return;
    const field: Flowfield = Pathfinder.getField(this.u.team, costType, pathTarget);
    const targetTile = field.getNextTile(tile); // avoidance ids not ported

    if ((tile === targetTile && stopAtTargetTile) || (targetTile != null && !this.canPass(targetTile.x, targetTile.y))) return;

    this.u.movePref(new Vec2(
      Angles2.trnsx(this.u.angleTo(targetTile!.worldx(), targetTile!.worldy()), this.prefSpeed()),
      Angles2.trnsy(this.u.angleTo(targetTile!.worldx(), targetTile!.worldy()), this.prefSpeed()),
    ));
  }

  /** Java UnitType.initPathType flow-field cost selection (unit.ts L1118-1125). */
  protected flowfieldCostType(): number {
    if (this.u.type.naval) return costNaval;
    if (this.u.type.allowLegStep) return costLegs;
    if (this.u.type.flying) return costNone;
    if (this.u.type.hovering) return costHover;
    return costGround;
  }

  /** Java UnitComp.tileOn — tile under the unit (world.tileWorld). */
  protected tileOn(): Tile | null {
    return world.tile(World.toTile(this.u.x), World.toTile(this.u.y));
  }

  /** Java VelComp.canPass — solidity() null (flyer/hover) or !solid at tile. */
  protected canPass(x: number, y: number): boolean {
    if (this.u.type.hovering || this.u.isFlying()) return true;
    return !world.solid(x, y);
  }

  /** Java VelComp.onSolid — solid tile under the unit. */
  protected onSolid(): boolean {
    return world.solid(World.toTile(this.u.x), World.toTile(this.u.y));
  }

  targetInvalidated(): void {
    // immediately find a new target
    this.timer.reset(AIController.timerTarget, -1);
  }

  /**
   * Java AIController.updateWeapons (L172-256): per-mount autonomous targeting
   * with retarget timers, single-target mode, shoot gating and the 5-second
   * rotate-back-to-base behavior when no target has been seen.
   */
  updateWeapons(): void {
    const unit = this.u;
    const rotation = unit.rotation - 90;
    const ret = this.retarget();

    if (ret) {
      this.target = this.findMainTarget(unit.x, unit.y, unit.range(), unit.type.targetAir, unit.type.targetGround);
    }

    this.noTargetTime += Time.delta;

    if (invalidFor(this.target, unit, Number.MAX_VALUE)) {
      if (this.target != null && !this.target.isValid()) {
        this.targetInvalidated();
      }
      this.target = null;
    } else {
      this.noTargetTime = 0;
    }

    unit.isShooting = false;

    for (const mount of unit.mounts) {
      const weapon = mount.weapon;
      const wrange = weapon.range();

      // let uncontrollable weapons do their own thing
      if (!weapon.controllable || weapon.noAttack) continue;

      if (!weapon.aiControllable) {
        mount.rotate = false;
        continue;
      }

      const mountX = unit.x + Angles2.trnsx(rotation, weapon.x, weapon.y);
      const mountY = unit.y + Angles2.trnsy(rotation, weapon.x, weapon.y);

      if (unit.type.singleTarget) {
        mount.target = this.target;
      } else {
        if (ret) {
          mount.target = this.findTarget(mountX, mountY, wrange, weapon.bullet.collidesAir, weapon.bullet.collidesGround);
        }

        if (mount.target != null && this.checkTarget(mount.target, mountX, mountY, wrange)) {
          mount.target = null;
        }
      }

      let shoot = false;

      if (mount.target != null) {
        shoot = Angles2.within(mountX, mountY, mount.target.x, mount.target.y, wrange + targetHitSize(mount.target) / 2) && this.shouldShoot();

        if (unit.type.autoDropBombs && !shoot) {
          // Java AIController L225-230: bomb-drop assist targets
          if (this.bomberTarget == null || !this.bomberTarget.isValid() ||
            !Angles2.within(this.bomberTarget.x, this.bomberTarget.y, unit.x, unit.y, unit.hitSize / 2 + targetHitSize(this.bomberTarget) / 2)) {
            this.bomberTarget = this.closestTarget(unit.team, unit.x, unit.y, unit.hitSize, (t) => !t.isFlying(), () => true);
          }
          shoot = this.bomberTarget != null;
        }

        // Java AIController L232-234: predictive aim with each weapon's bullet.
        const to = Predict.interceptBullet(unit, mount.target, weapon.bullet);
        mount.aimX = to.x;
        mount.aimY = to.y;
      }

      mount.shoot = shoot;
      mount.rotate = shoot;
      if (!this.shouldFire()) {
        mount.shoot = false;
      }

      unit.isShooting = unit.isShooting || mount.shoot;

      if (mount.target == null && !shoot &&
        !Angles2.withinAngle(mount.rotation, mount.weapon.baseRotation, 0.01) &&
        this.noTargetTime >= AIController.rotateBackTimer) {
        mount.rotate = true;
        const bx = mountX + Angles2.trnsx(unit.rotation + mount.weapon.baseRotation, 5);
        const by = mountY + Angles2.trnsy(unit.rotation + mount.weapon.baseRotation, 5);
        mount.aimX = bx;
        mount.aimY = by;
      }

      if (shoot) {
        unit.aimX = mount.aimX;
        unit.aimY = mount.aimY;
      }
    }
  }

  /** Java AIController.checkTarget (L258-260). */
  checkTarget(target: Teamc | null, x: number, y: number, range: number): boolean {
    return invalidateTarget(target, this.u.team, x, y, range);
  }

  /** Java AIController.shouldFire (L262-265). */
  shouldFire(): boolean {
    return true;
  }

  /** Java AIController.shouldShoot (L267-269). */
  shouldShoot(): boolean {
    return true;
  }

  /** Java AIController.targetFlag (L271-274) — ally (or enemy) flag targets. */
  targetFlag(x: number, y: number, flag: BlockFlag, enemy: boolean): Teamc | null {
    if (this.u.team === Team.derelict) return null;
    return findClosest(x, y, enemy ? enemyFlaggedBuildings(this.u.team, flag) : flaggedBuildings(this.u.team, flag));
  }

  /**
   * Java AIController.targetFlagActive (L276-279): flag targets that have
   * items or are active (status != noInput) and are targetable blocks.
   */
  targetFlagActive(x: number, y: number, flag: BlockFlag, enemy: boolean): Teamc | null {
    if (this.u.team === Team.derelict) return null;
    const active = (b: Building): boolean =>
      ((b.items != null && b.items.total > 0) || b.status() !== BlockStatus.noInput) && b.block!.targetable;
    const list = (enemy ? enemyFlaggedBuildings(this.u.team, flag) : flaggedBuildings(this.u.team, flag)).filter(active);
    return findClosest(x, y, list);
  }

  /**
   * Java AIController.target (L281-283): closest enemy unit or building.
   * (Renamed `targetAt` — TS forbids a field and method sharing the name
   * `target`, which Java allows.) Building predicate: ground targeting +
   * (targetUnderBlocks || !underBullets).
   */
  targetAt(x: number, y: number, range: number, air: boolean, ground: boolean): Teamc | null {
    return this.closestTarget(this.u.team, x, y, range,
      (u) => u.checkTarget(air, ground),
      (t) => ground && (this.u.type.targetUnderBlocks || !t.block!.underBullets));
  }

  /**
   * Java Units.closestTarget (Units.java L267-281): closest enemy unit first,
   * then closest enemy building (Java goes through the block indexer; this
   * port scans present teams' building lists).
   */
  protected closestTarget(team: Team, x: number, y: number, range: number,
    unitPred: (u: Unit) => boolean, tilePred: (t: Building) => boolean = () => true): Teamc | null {
    if (team === Team.derelict) return null;

    const unit = Groups.unit.closestEnemy(team, x, y, range, unitPred);
    if (unit != null) return unit;

    // Java indexer.findEnemyTile — nearest enemy building within range
    let best: Building | null = null;
    let bestDst = Infinity;
    const consider = (enemy: Team): void => {
      if (enemy === team || (enemy === Team.derelict && !state.rules.coreCapture)) return;
      for (const b of state.teams.get(enemy).buildings as Building[]) {
        if (b == null || !b.isValid() || !tilePred(b)) continue;
        const d = Angles2.dist2(x, y, b.x, b.y);
        if (d < bestDst && d <= (range + targetHitSize(b) / 2) ** 2) {
          bestDst = d;
          best = b;
        }
      }
    };
    if (state.teams.present.length === 0) {
      for (const enemy of Team.all) consider(enemy);
    } else {
      for (const data of state.teams.present) consider(data.team);
    }
    return best;
  }

  /** Java AIController.retarget (L285-287). */
  retarget(): boolean {
    return this.timer.get2(AIController.timerTarget, this.target == null ? 40 : 90);
  }

  /** Java AIController.findMainTarget (L289-291). */
  findMainTarget(x: number, y: number, range: number, air: boolean, ground: boolean): Teamc | null {
    return this.findTarget(x, y, range, air, ground);
  }

  /** Java AIController.findTarget (L293-295). */
  findTarget(x: number, y: number, range: number, air: boolean, ground: boolean): Teamc | null {
    return this.targetAt(x, y, range, air, ground);
  }

  /** Java AIController.getClosestSpawner (L306-308). */
  getClosestSpawner(): Tile | null {
    return findClosest(this.u.x, this.u.y, waves.getSpawns() as unknown as { x: number; y: number }[] as Tile[]);
  }

  /** Java AIController.unloadPayloads (L310-316) — Payloadc not ported (W10-B2). */
  unloadPayloads(): void { /* no payload units yet */ }

  /** Java AIController.circleAttack (L318-351) — bomber spiral-in orbit. */
  circleAttack(circleLength: number): void {
    const unit = this.u;
    const target = this.target;
    if (target == null) return;

    const vec = new Vec2(target.x - unit.x, target.y - unit.y);

    const ang = unit.angleTo(target.x, target.y);
    const diff = Angles2.angleDist(ang, unit.rotation);

    // unit-vs-unit avoidance (same collision layer only — Java AIController
    // L326 u.collisionLayer() == unit.collisionLayer(); entities/physics.ts
    // collisionLayer = UnitComp L477-480 + UnderwaterMoveComp L24-27
    // layerUnderwater, W21-B2 exact port — naval targets now correctly never
    // trigger ground/flyer avoidance)
    if (isUnitTarget(target) && collisionLayer(target) === collisionLayer(this.u)) {
      const avoidDist = target.hitSize * 0.7 + 30; // physicSize() + 30f
      if (this.turningAway) {
        this.u.movePref(vec.nor().scl(-this.prefSpeed()));
        if (!this.u.within(target.x, target.y, unit.type.circleTargetRadius * 0.5 + target.hitSize * 0.7)) {
          this.turningAway = false;
        }
        return;
      } else if (this.u.within(target.x, target.y, avoidDist)) {
        this.turningAway = true;
      }
    }

    if (diff > 70 && vec.len() < circleLength) {
      // inside the orbit and facing away from the target: keep heading
      // (Java: vec.setAngle(unit.vel().angle()) — length is reset below)
      const velAngle = unit.vel.angle();
      vec.set(Angles2.trnsx(velAngle, 1), Angles2.trnsy(velAngle, 1));
    } else if (unit.type.omniMovement) {
      // non-omni units get their turning smoothed by rotateMove instead
      const moved = Angles2.moveToward(unit.vel.angle(), vec.angle(), 6);
      vec.set(Angles2.trnsx(moved, 1), Angles2.trnsy(moved, 1));
    }

    setLength(vec, this.prefSpeed());

    unit.movePref(vec);
  }

  /** Java AIController.circle(target, circleLength) — orbit at a radius. */
  circle(target: Position | null, circleLength: number): void {
    this.circleAtSpeed(target, circleLength, this.prefSpeed());
  }

  /** Java AIController.circle(target, circleLength, speed) (L357-369). */
  circleAtSpeed(target: Position | null, circleLength: number, speed: number): void {
    if (target == null) return;

    const vec = new Vec2(target.x - this.u.x, target.y - this.u.y);

    if (vec.len() < circleLength) {
      vec.rotate((circleLength - vec.len()) / circleLength * 180);
    }

    setLength(vec, speed);

    this.u.movePref(vec);
  }

  /** Java AIController.moveTo(target, circleLength) (L371-373). */
  moveTo(target: Position | null, circleLength: number): void {
    this.moveToSmooth(target, circleLength, 100);
  }

  /** Java AIController.moveTo(target, circleLength, smooth) (L375-377). */
  moveToSmooth(target: Position | null, circleLength: number, smooth: number): void {
    this.moveToFull(target, circleLength, smooth, this.u.isFlying(), null);
  }

  /**
   * Java AIController.moveTo (L383-432): approach `target`, slowing down
   * inside `circleLength` (scaled by `smooth` over ±1), backing off when
   * `keepDistance` and well inside it, with an optional `arrive` braking lead.
   * NOTE arc Vec2.setLength(len) squares away the sign, so the scaled vector
   * always points TOWARD the target with magnitude |speed*length| regardless
   * of the sign of `length` (see unit.ts L943-944 note).
   */
  moveToFull(target: Position | null, circleLength: number, smooth: number,
    keepDistance: boolean, offset: Vec2 | null, arrive = false): void {
    if (target == null) return;
    const unit = this.u;

    const speed = this.prefSpeed();

    const vec = new Vec2(target.x - unit.x, target.y - unit.y);

    const length = circleLength <= 0.001 ? 1 : Mathf.clamp((unit.dstTo(target.x, target.y) - circleLength) / smooth, -1, 1);

    setLength(vec, speed * length);

    if (arrive && length > 0) {
      // Java Tmp.v3: braking lead toward the target
      const tx = -unit.vel.x / unit.type.accel * 2 + (target.x - unit.x);
      const ty = -unit.vel.y / unit.type.accel * 2 + (target.y - unit.y);
      const lead = new Vec2(tx, ty);

      const cap = Math.abs(speed * length);
      limitVec(lead, cap);

      if (unit.type.omniMovement || unit.type.rotateMoveFirst) {
        vec.addv(lead);
        limitVec(vec, cap);
      } else {
        // directly move the unit to prevent a backwards movement vector
        unit.moveAt(lead);
      }
    }

    if (length < -0.5) {
      if (keepDistance) {
        vec.rotate(180); // retreat
      } else {
        vec.zero();
      }
    } else if (length < 0) {
      vec.zero();
    }

    if (offset != null) {
      vec.addv(offset);
      setLength(vec, speed * length);
    }

    // ignore invalid movement values
    if (!Number.isFinite(vec.x) || !Number.isFinite(vec.y) || vec.isZero()) return;

    if (!unit.type.omniMovement && unit.type.rotateMoveFirst) {
      const angle = vec.angle();
      unit.lookAt(angle);
      if (Angles2.withinAngle(unit.rotation, angle, 3)) {
        unit.movePref(vec);
      }
    } else {
      unit.movePref(vec);
    }
  }

  /** Java AIController.prefSpeed (L434-436). */
  prefSpeed(): number {
    return this.u.speed();
  }

  /** Java AIController.commandTarget (L297) — CommandAI forwards here. */
  commandTarget(_moveTo: Teamc | null): void { /* optional hook */ }

  /** Java AIController.commandPosition (L299) — CommandAI forwards here. */
  commandPosition(_pos: Vec2 | null): void { /* optional hook */ }

  /** Called after this controller is assigned a unit (Java init). */
  init(): void { /* optional hook */ }
}
