/**
 * Unit — runtime unit entity. Port of the generated mindustry.gen.Unit entity
 * (components merged): UnitComp, HealthComp, ShieldComp (damage/armor/shield),
 * StatusComp (statuses), WeaponsComp (mounts/aim), MinerComp (mining),
 * Itemsc (single carried stack), PhysicsComp (mass/impulse), VelComp (move +
 * drag), HitboxComp, TimedKillc (missile lifetime), BuilderComp (surface
 * API only — building unported) — with a pragmatic controller: a simplified
 * but REAL AI state machine ('idle' | 'move' | 'attack' | 'mine' |
 * 'retreat') standing in for Java's UnitController classes
 * (GroundAI/FlyingAI/SuicideAI/MinerAI/...), PLUS a controller-object layer
 * (unit.controller()/unit.controller(next) callable + StateController adapter
 * + LogicAI driving — W10-A4a-R2 follow-up #2) so the logic executor's
 * ucontrol instructions can take over any AI unit, exactly like Java's
 * Unit.controller()/controller(UnitController) pair.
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
 * - The controller STRING states remain the default AI driver (Java uses
 *   UnitController subclasses); unit.controller is a callable accessor that
 *   ADAPTER-maps those states (see StateController) and forwards installed
 *   object controllers (logic/lexecutor.ts LogicAI) to updateLogicAI.
 * - StatusComp read-only multiplier FIELDS keep their Java names
 *   (speedMultiplier, damageMultiplier, healthMultiplier, reloadMultiplier,
 *   buildSpeedMultiplier, dragMultiplier); Java's generated getter
 *   Unit.damageMultiplier() is the field itself here.
 * - Unit-vs-unit physics collisions (push-apart) are not implemented yet
 *   (Java async PhysicsProcess) — TODO entities/wave wave.
 * - Payloads/abilities/building are stubs (later waves).
 */
import { Vec2, Mathf } from '../../arc/util/math';
import { Time } from '../../arc/util/time';
import { Reads, Writes } from '../../arc/util/io';
import { Color } from '../../arc/graphics/color'; // W21-B2: UnitComp L707-715 unitLand floor color
import { world } from '../world/world';
import { Point2, airBlock, Geometry } from '../world/tile';
import type { Tile } from '../world/tile';
import type { Building } from '../world/building';
import { Events, UnitDestroyEvent, UnitDrownEvent } from '../core/events';
import { fogControl } from '../game/fogcontrol';
import { Core } from '../../core';
import { state } from '../core/state';
import { Team } from '../core/teams';
import { Vars } from '../core/vars';
import { content, ContentType } from '../core/content';
import { ItemStack } from '../type/types';
import type { Item, StatusEffect } from '../type/types';
import { Items } from '../content/items';
import { StatusEffects } from '../content/statuses';
import { Groups, Angles2 } from './groups';
import { Damage } from './bullets';
import { Damage as DamageEntities } from './damage';
import type { BulletOwner } from './bullets';
import { Effect, Fx } from './effects';
import { Predict } from './predict';
import { Pathfinder, costGround, costLegs, costNaval, costNone, costHover, fieldCore } from '../ai/pathfinder';
import { runUnitAI, clearUnitAI, unitAiFactories, assignSpawnAI } from '../ai'; // W10-C4: per-type AI registry (+W21-B2 resetController prov)
// W17-A6 (R9-6a): Java BuilderComp.activelyBuilding/buildPlan for AI units —
// ai/plans.ts is already in this module's runtime graph via ../ai (ai/index
// imports it); the direct import adds no new cycle.
import { activelyBuilding as aiActivelyBuilding, buildPlan as aiBuildPlan } from '../ai/plans';
import { markUnitWalked, unitSlowdown, drownFloor, collisionLayer } from './physics'; // W10-C3: TankComp hooks (acyclic — physics has no runtime unit.ts import; W21-B2: +collisionLayer for circleAttack)
// W21-B2: WaveSpawner.getSpawns for the spawn-zone repel (UnitComp.java L775 —
// waves.ts imports this module TYPE-ONLY, and it is already in unit.ts's runtime
// graph via ../ai, so this edge adds no new module cycle.
import { waves } from '../game/waves';
// W17-R3: LegsComp/MechComp runtime (entities/legs.ts — legs simulation, mech
// walk, drawLegs/drawMech, drownFloor/solidity @Replaces). Type-only Unit
// import there → no cycle.
import {
  updateLegsAndMech, legsDrownFloor, mechDrownFloor, mechRotateMove,
  isMechUnit, legsDestroyEffects, legsUseLegSolid, legsSolidAt,
} from './legs';
import type { BuildPlanLike } from '../logic/logic'; // type-only (logic/logic.ts imports only arc/util)
import { playSound, runEffect } from '../world/blocks/behavior-bridge';
import type { UnitType, WeaponMount, Ability } from '../content/units';

/** Resolves an Effect by its Fx registry name (null when unknown). */
function fxByName(name: string): Effect | null {
  const fx = (Fx as unknown as Record<string, unknown>)[name];
  return fx instanceof Effect ? fx : null;
}

/** arc Mathf.range — random in [-amount, amount]. */
function rangeRand(amount: number): number {
  return amount * (Math.random() * 2 - 1);
}

/** arc Mathf.chanceDelta — chance scaled by frame delta. */
function chanceDelta(d: number): boolean {
  return Math.random() < d * Time.delta;
}

/** arc math helpers with Java semantics (delta-scaled). */
function approachDelta(from: number, to: number, amount: number): number {
  const d = to - from;
  const a = amount * Time.delta;
  if (d > a) return from + a;
  if (d < -a) return from - a;
  return to;
}

// ---------------------------------------------------------------------------
// W17-A6: BuilderComp view + player probe (R9-6a/R9-6b)
// ---------------------------------------------------------------------------

/**
 * Read-only view of a build plan for the unit-side BuilderComp visual state
 * (buildAlpha/lastActive). Java BuilderComp stores Queue<BuildPlan> on every
 * unit; this port splits that queue three ways — the PLAYER unit's plans live
 * on the input handler (inputhandler.ts plans/activeSite), AI units' plans in
 * ai/plans.ts (WeakMap registry) and the logic executor's ucontrol stubs in
 * Unit.plans — so the draw code consumes this uniform view instead.
 * (Java BuildPlan.drawx/drawy: BuildPlan.java L142-147.)
 */
export interface BuildPlanView {
  /** Tile coordinates. */
  x: number;
  y: number;
  /** Java BuildPlan.breaking — deconstruction plan. */
  breaking: boolean;
  /** Block size in tiles (Java drawBuildingBeam L362 resolution baked in:
   *  breaking → the tile's current block size, else plan.block.size). */
  size: number;
  /** World draw position (Java BuildPlan.drawx/drawy). */
  drawx: number;
  drawy: number;
}

/**
 * W17-A6: the input handler's BuilderComp surface for the PLAYER unit
 * (Java player.unit().plans/updateBuilding live on the unit in vanilla; this
 * port keeps them on InputHandlerImpl). Registered at boot by inputhandler.ts
 * — the same provider-injection pattern as mapobjectives.ts
 * setSelectedUnitsProvider.
 */
export interface PlayerBuilderProbe {
  /** Java BuilderComp.activelyBuilding (L301-310) for the local player unit. */
  activelyBuilding(unit: Unit): boolean;
  /** The plan the builder WORKED this frame (the active ConstructBuild site's
   *  plan) — Java updateBuildLogic L148-153 sets lastActive/buildAlpha=1 for
   *  exactly this plan. Null when nothing was worked. */
  workedPlan(unit: Unit): BuildPlanView | null;
  /** The current plan (Java buildPlan() L312-314 — the queue head; the port
   *  prefers the active site's plan since the port does not rotate the queue). */
  currentPlan(unit: Unit): BuildPlanView | null;
}

// W19-A7 emergency boot-unblock (same class as W19-A0 buildblock.ts L813):
// the module graph has a cycle unit.ts → world → generators → blocks →
// defense → inputhandler.ts, whose module-scope setPlayerBuilderProbe call can
// run while this module is still mid-evaluation. An initialized let/const
// binding makes the early registration throw "Cannot access
// 'playerBuilderProbe' before initialization" (kills boot), and an INITIALIZED
// var/let would clobber the early registration when this body finally runs.
// A bare var emits no assignment (hoisted to undefined); the consumer sites
// use nullish checks (!= null) and handle null/undefined identically.
// Java: BuilderComp on player.unit() — behavior unchanged.
// eslint-disable-next-line no-var -- deliberate: var hoisting IS the fix (comment above)
var playerBuilderProbe: PlayerBuilderProbe | null;

/** Installs the player-builder probe (inputhandler.ts boot). */
export function setPlayerBuilderProbe(probe: PlayerBuilderProbe | null): void {
  playerBuilderProbe = probe;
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

/**
 * TypeIO.writeStatus — effect id + time, plus a dynamic-field bit byte and the
 * non-default multiplier floats when the effect is dynamic. (The port has no
 * StatusEntry.damageMultiplier, so Java's bit 0 is always 0 here.)
 */
function writeStatusEntry(write: Writes, entry: StatusEntry): void {
  write.s(entry.effect == null ? -1 : entry.effect.id);
  write.f(entry.time);

  if (entry.effect != null && entry.effect.dynamic) {
    write.b(
      (entry.healthMultiplier !== 1 ? 1 << 1 : 0) |
      (entry.speedMultiplier !== 1 ? 1 << 2 : 0) |
      (entry.reloadMultiplier !== 1 ? 1 << 3 : 0) |
      (entry.buildSpeedMultiplier !== 1 ? 1 << 4 : 0) |
      (entry.dragMultiplier !== 1 ? 1 << 5 : 0) |
      (entry.armorOverride >= 0 ? 1 << 6 : 0),
    );

    if (entry.healthMultiplier !== 1) write.f(entry.healthMultiplier);
    if (entry.speedMultiplier !== 1) write.f(entry.speedMultiplier);
    if (entry.reloadMultiplier !== 1) write.f(entry.reloadMultiplier);
    if (entry.buildSpeedMultiplier !== 1) write.f(entry.buildSpeedMultiplier);
    if (entry.dragMultiplier !== 1) write.f(entry.dragMultiplier);
    if (entry.armorOverride >= 0) write.f(entry.armorOverride);
  }
}

/**
 * TypeIO.readStatus — the read side of writeStatusEntry. Unknown effect ids
 * cannot be skipped (their dynamic layout is unknowable), so they fail the
 * load like Java's content lookup would.
 */
function readStatusEntry(read: Reads): StatusEntry {
  const id = read.s();
  const time = read.f();
  const effect = content.get<StatusEffect>(ContentType.status, id);
  if (effect == null) throw new Error(`Unknown status effect id ${id} in unit save`);

  const entry = new StatusEntry().set(effect, time);

  if (effect.dynamic) {
    const flags = read.b();
    if ((flags & (1 << 0)) !== 0) read.f(); // damageMultiplier (not tracked)
    if ((flags & (1 << 1)) !== 0) entry.healthMultiplier = read.f();
    if ((flags & (1 << 2)) !== 0) entry.speedMultiplier = read.f();
    if ((flags & (1 << 3)) !== 0) entry.reloadMultiplier = read.f();
    if ((flags & (1 << 4)) !== 0) entry.buildSpeedMultiplier = read.f();
    if ((flags & (1 << 5)) !== 0) entry.dragMultiplier = read.f();
    if ((flags & (1 << 6)) !== 0) entry.armorOverride = read.f();
  }

  return entry;
}

// ---------------------------------------------------------------------------
// Controller state
// ---------------------------------------------------------------------------

/** Simplified controller states (Java UnitController implementations). */
export type UnitControllerState = 'idle' | 'move' | 'attack' | 'mine' | 'retreat' | 'ai';

/** Move/target order for the 'move'/'retreat' states. */
export interface MoveCommand {
  x: number;
  y: number;
}

/**
 * Java UnitController (mindustry/entities/units/UnitController.java) — the
 * minimal controller-object surface this port + the logic executor consume
 * (W10-A4a-R2 follow-up #2: ucontrol needs `unit.controller()` resolvable to
 * a controller object with isLogicControllable()).
 */
export interface UnitController {
  /** Java unit(Unit)/unit() overloads — bind/query the controlled unit. */
  unit(next?: Unit): Unit | null;
  /** Java isLogicControllable — whether ucontrol logic can take over. */
  isLogicControllable(): boolean;
  /** Java isValidController — invalid controllers reset every update. */
  isValidController(): boolean;
  /** Java updateUnit — the controller's per-frame behavior. */
  updateUnit(): void;
}

/** The controller accessors' callable shape: unit.controller() / (next). */
export type UnitControllerFn = (next?: UnitController) => UnitController;

/** Structural view of the logic executor's LogicAI (logic/lexecutor.ts) —
 *  instances are installed from there via `unit.controller(ai)`; type-only
 *  (no runtime import of logic/ — module-cycle avoidance). */
interface LogicAIFields {
  control: { name: string };
  aimControl: { name: string };
  moveX: number;
  moveY: number;
  moveRad: number;
  controlTimer: number;
  targetTimer: number;
  shoot: boolean;
  boost: boolean;
  mainTarget: { x: number; y: number } | null;
  posTarget: { x: number; y: number };
  controller: { isValid(): boolean } | null;
  /** Lexecutor LogicAI marker (`readonly isLogicAI = true`). */
  isLogicAI?: boolean;
  /** Private radar-instruction cache (cleared every 40 ticks, LogicAI L51-56). */
  radars?: Set<unknown> | null;
}

/**
 * Adapter over the port's string-state controller machine (stands in for the
 * Java AIController family + Player). The states themselves run via
 * Unit.updateController(); this object only exposes the UnitController API:
 * AI states are logic-controllable (Java AIController.java L82), the player
 * controller is not (PlayerComp.java L174).
 */
class StateController implements UnitController {
  constructor(private readonly owner: Unit) {}

  unit(next?: Unit): Unit | null {
    return next ?? this.owner;
  }

  isLogicControllable(): boolean {
    return this.owner.player == null;
  }

  isValidController(): boolean {
    return true;
  }

  updateUnit(): void {
    this.owner.runControllerState();
  }
}

// ---------------------------------------------------------------------------
// Unit
// ---------------------------------------------------------------------------

let nextUnitId = 0;

/** Java UnitComp.warpDst — out-of-bounds repel velocity divisor (UnitComp.java:38). */
const warpDst = 8;

/** Java HealthComp.hitDuration (HealthComp.java:9) — hitTime decays over 9 ticks. */
const hitDuration = 9;

/**
 * Floor stat fields used by UnitComp (FloorBlock in content/blocks-def.ts;
 * world.floorWorld returns the air block out of bounds, whose defaults match
 * Java Blocks.air.asFloor()).
 */
interface FloorLike {
  status: StatusEffect | null;
  statusDuration: number;
  speedMultiplier?: number;
  dragMultiplier?: number;
  isLiquid?: boolean;
  drownTime?: number;
  damageTaken?: number;
}

/**
 * Copy an ability definition for per-unit state (Java Ability.copy, used by
 * UnitComp.setType L544; content/units.ts owns the concrete data classes).
 */
function copyAbility(a: Ability): Ability {
  const anyA = a as unknown as { copy?: () => Ability };
  if (typeof anyA.copy === 'function') return anyA.copy();
  return Object.assign(Object.create(Object.getPrototypeOf(a)), a) as Ability;
}

/**
 * Target hit size in world units. Java calls Sized.hitSize() on both units and
 * buildings (AIController.updateWeapons: `target instanceof Sized s ?
 * s.hitSize()/2f : 0f`); in this port Unit.hitSize is a plain FIELD while
 * Building.hitSize is a METHOD (building.ts), so resolve both shapes.
 */
function targetHitSize(t: Unit | Building): number {
  const raw = t as unknown as { hitSize?: number | (() => number) };
  // method call (not a detached `hs()`) so `this` stays bound to the building
  if (typeof raw.hitSize === 'function') return (raw.hitSize as () => number).call(t);
  return typeof raw.hitSize === 'number' ? raw.hitSize : 0;
}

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

  /** Java VelComp.drag — recomputed at the end of every UnitComp.update
   *  (UnitComp.java L770; 0.01 while falling dead, L785). */
  private drag = 0;

  /** Missile lifetime (TimedKillc). */
  lifetime = 0;
  time = 0;

  // WeaponsComp
  mounts: WeaponMount[] = [];
  aimX = 0;
  aimY = 0;
  isShooting = false;
  isRotate = false;

  // controller (simplified AI state machine + object-controller layer)
  /** Backing string state (`unit.controller = 'attack'` etc. — inputhandler,
   *  waves.ts). Never read directly: use the controller accessor below. */
  private controllerState: UnitControllerState = 'idle';
  /** Installed object controller (logic executor's LogicAI; Java
   *  UnitComp.controller field). Null while the string state machine runs. */
  private controllerObject: UnitController | null = null;
  /** Java AIController.noTargetTime for the LogicAI weapons loop. */
  private logicNoTargetTime = 0;
  /** Per-unit adapter mapping the string states to the UnitController API. */
  private readonly stateController = new StateController(this);
  /**
   * Java UnitComp.controller()/controller(next) (UnitComp.java L455-461) as
   * ONE callable handle (LExecutor.java L323 consumes it): no args returns
   * the current controller object, a controller argument installs it.
   * String states keep working through the `controller` setter below.
   */
  readonly controllerFn: UnitControllerFn = (next?: UnitController): UnitController => {
    if (next === undefined) return this.getController();
    this.setControllerObject(next);
    return next;
  };

  /** Java UnitComp.controller() — the current controller (callable handle). */
  get controller(): UnitControllerFn {
    return this.controllerFn;
  }

  /** Java UnitComp.controller(next) for the port's string states: assigning
   *  a state swaps the state machine and clears any object controller. */
  set controller(next: UnitControllerState | UnitController) {
    if (typeof next === 'string') {
      this.controllerObject = null;
      this.controllerState = next;
    } else {
      this.setControllerObject(next);
    }
  }

  target: Unit | Building | null = null;
  mineTile: Tile | null = null;
  targetItem: Item | null = null;
  moveCommand: MoveCommand | null = null;
  /** Java AIController.turningAway — circleAttack unit-avoidance state. */
  turningAway = false;
  /** Items to mine (MinerAI). */
  mineItems: Item[] = [];
  /** Java MinerAI timer(timerTarget2) — 240-tick targetItem refresh clock. */
  private mineItemTimer = 0;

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

  /** Java UnitComp.abilities — per-unit ability COPIES (setType L540-549). */
  abilities: Ability[] = [];

  /** update() ticks observed while dead — 0 means the game loop is still
   * skipping dead units (see killed(): unpatched-loop wreck guard). */
  private deadUpdateTicks = 0;

  // W21-B2: Java UnitComp transients (L60, L69, L71) — landing-transition
  // flag, walk-ripple accumulator and the heal-flash latch.
  private wasFlying = false;
  private splashTimer = 0;
  private wasHealed = false;

  /** Whether this unit is (indirectly) player controlled. */
  player: unknown | null = null;
  spawnedByCore = false;
  flag = 0;

  /** Java: UnitComp.lastFogPos (UnitComp.java L61, transient) — last tile
   * position (tx + ty * width) a static fog event was pushed for; compared
   * by FogControl.update each frame (FogControl.java L265-268). */
  lastFogPos = 0;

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
    // Java UnitComp.setType L540-549: abilities are per-unit COPIES so their
    // runtime state never leaks into the shared type definition.
    this.abilities = type.abilities.map((a) => copyAbility(a));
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

  /** Java: UnitComp.inFogTo (UnitComp.java L227-245, @Replace over TeamComp
   * L22-24) — whether this unit is hidden to `viewer` by dynamic fog. Small
   * units check their center tile; large hitboxes check a d8 ring at
   * hitSize/2 (Geometry.d8 = arc Geometry.java L25-34). */
  inFogTo(viewer: Team | null): boolean {
    if (this.team === viewer || !state.rules.fog) return false;

    if (this.hitSize <= 16) {
      return !fogControl.isVisible(viewer, this.x, this.y);
    }

    // for large hitsizes, check around the unit instead
    const trns = this.hitSize / 2;
    for (const p of Geometry.d8) {
      if (fogControl.isVisible(viewer, this.x + p.x * trns, this.y + p.y * trns)) {
        return false;
      }
    }

    return true;
  }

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

  // -- Hitboxc / floor helpers (UnitComp.java) ---------------------------------

  /** Java Hitboxc.deltaX — per-frame movement (x - lastX). The port moves by
   *  vel·delta every update (VelComp), which is the same quantity. */
  deltaX(): number { return this.vel.x * Time.delta; }
  deltaY(): number { return this.vel.y * Time.delta; }

  /** Java UnitComp.floorOn — floor of the tile under the unit (air out of
   *  bounds, like Java Blocks.air.asFloor()). */
  floorOn(): FloorLike {
    return world.floorWorld(this.x, this.y) as unknown as FloorLike;
  }

  /** Java PosComp.onSolid (PosComp.java L64-67). */
  onSolid(): boolean {
    return this.solidAt(this.x, this.y);
  }

  /** Java VelComp.canPassOn (VelComp.java L53-55): whether the unit can exist
   *  on its current tile (its solidity predicate is not violated there). */
  canPassOn(): boolean {
    return this.solidity() == null || !this.solidAt(this.x, this.y);
  }

  /** Java UnitComp.canDrown (UnitComp.java L86-88). */
  canDrown(): boolean {
    return this.isGrounded() && this.type.canDrown;
  }

  /** Java PosComp.tileOn — the tile under the unit (null out of bounds). */
  tileOn(): Tile | null {
    return world.tileWorld(this.x, this.y);
  }

  /** Java UnitComp.physicSize (UnitComp.java L169-171). */
  physicSize(): number {
    return this.hitSize * 0.7;
  }

  /** Java UnitComp.canLand (UnitComp.java L174-176): solid-free ground with
   *  no grounded unit occupying the landing spot (Units.count rect check). */
  canLand(): boolean {
    if (this.onSolid()) return false;
    const size = this.physicSize();
    let count = 0;
    for (const u of Groups.unit.all) {
      if (u !== this && u.isGrounded() &&
        Math.abs(u.x - this.x) < size / 2 && Math.abs(u.y - this.y) < size / 2) {
        count++;
      }
    }
    return count === 0;
  }

  /** Java UnitComp.updateBoosting (UnitComp.java L115-127): rise when the
   *  boost input is held, over solid tiles, or when airborne without a safe
   *  landing spot; descend otherwise. */
  updateBoosting(boost: boolean): void {
    if (!this.type.canBoost || this.dead) return;

    const shouldBoost = boost || this.onSolid() || (this.isFlying() && !this.canLand());
    this.elevation = approachDelta(this.elevation, shouldBoost ? 1 : 0, shouldBoost ? this.type.riseSpeed : this.type.descentSpeed);
  }

  /** Java UnitComp.wobble (UnitComp.java L94-97) — flying-unit idle drift:
   *  Mathf.sin(time + idOffset, 25f, 0.05f) = sin(x/25)·0.05 (Mathf.java
   *  L90-92), scaled by delta and elevation. Called by
   *  AIController.updateVisuals for type.wobble flyers (L102-104). */
  wobble(): void {
    this.x += Mathf.sin(Time.time + (this.id % 10) * 12, 25, 0.05) * Time.delta * this.elevation;
    this.y += Mathf.cos(Time.time + (this.id % 10) * 12, 25, 0.05) * Time.delta * this.elevation;
  }

  /** Java UnitComp.count (UnitComp.java L524-526) — team's live count of this type. */
  count(): number {
    return this.team.data().countType(this.type);
  }

  /** Java UnitComp.cap → Units.getCap (UnitComp.java L528-529, Units.java
   *  L119-125): wave team (incl. campaign, non-pvp) / disabled cap /
   *  ignoreUnitCap → MAX; otherwise unitCap (+team unitCap when variable). */
  cap(): number {
    if ((this.team === state.rules.waveTeam && !state.rules.pvp) ||
        (state.isCampaign && this.team === state.rules.waveTeam) ||
        state.rules.disableUnitCap || this.team.ignoreUnitCap) {
      return Number.MAX_SAFE_INTEGER;
    }
    return Math.max(0, state.rules.unitCapVariable
      ? state.rules.unitCap + this.team.data().unitCap
      : state.rules.unitCap);
  }

  // -- speed ------------------------------------------------------------------

  /** Java UnitComp.floorSpeedMultiplier (UnitComp.java L105-108): flying or
   *  hovering units are on the AIR floor; grounded units on the tile floor. */
  floorSpeedMultiplier(): number {
    const on = (this.isFlying() || this.type.hovering
      ? airBlock()
      : world.floorWorld(this.x, this.y)) as unknown as FloorLike;
    // W10-C3: × tank/crawl wall-overlap slowdown (TankComp.java L105, L115-121
    // / CrawlComp.java L100 via entities/physics.ts unitSlowdown).
    return Math.pow(on.speedMultiplier ?? 1, this.type.floorMultiplier) * this.speedMultiplier * unitSlowdown(this);
  }

  /** Java UnitComp.speed — UnitComp.java L187-191.
   *  Ground units and non-player units have no strafe penalty; flying player
   *  units scale between 1 and type.strafePenalty (default 0.5) by how far the
   *  movement vector points backwards relative to the unit's facing. */
  speed(): number {
    const strafePenalty = this.isGrounded() || !this.isPlayer()
      ? 1
      : 1 + (this.type.strafePenalty - 1) * (Angles2.angleDist(this.vel.angle(), this.rotation) / 180);
    const boost = 1 + (this.type.canBoost ? this.type.boostMultiplier - 1 : 0) * this.elevation;
    return this.type.speed * strafePenalty * boost * this.floorSpeedMultiplier();
  }

  // -- movement (UnitComp/VelComp) ---------------------------------------------

  /** Java UnitComp.moveAt(vector, acceleration). */
  moveAt(vector: Vec2, acceleration = this.type.accel): void {
    // W10-C3: Java TankComp.moveAt L130-135 — walked flag (tank tread
    // animation + grinding a wall while blocked). Arc isZero(0.001f) compares
    // SQUARED length (Vec2.java L679-681: len2() < margin), NOT per-component
    // (W21-B2 numeric fix).
    if (vector.x * vector.x + vector.y * vector.y >= 0.001) markUnitWalked(this);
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
    // W10-C3: Java TankComp.approach L137-143 — walked flag (see moveAt;
    // arc isZero(0.001f) = len2 < 0.001, W21-B2 numeric fix).
    if (vector.x * vector.x + vector.y * vector.y >= 0.001) markUnitWalked(this);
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
    // W17-R3: MechComp.rotateMove @Replace (MechComp.java L89-98) — mechs
    // rotate their BASE (walk direction), not their facing/rotation.
    if (isMechUnit(this.type)) {
      mechRotateMove(this, vec);
      return;
    }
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
    // W17-R3: LegsComp.solidity @Replace (LegsComp.java L38-42 — same for
    // CrawlComp.java L29-32): allowLegStep units collide via
    // EntityCollisions.legsSolid = `tile == null || tile.legSolid()`, letting
    // them walk over staticDarkness<2 props instead of pathing around them.
    if (legsUseLegSolid(this)) {
      return legsSolidAt(x, y);
    }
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

  /** Java ItemsComp.maxAccepted (L47-49) — capacity left for this item. */
  maxAccepted(item: Item): number {
    return this.stack.item !== item && this.stack.amount > 0
      ? 0
      : this.type.itemCapacity - this.stack.amount;
  }

  // -- building (BuilderComp surface; behavior unported — logic executor API) --

  /** Java BuilderComp.plans — build plan queue. Building itself is not
   *  ported; ucontrol's build/deconstruct push stub plans here so their
   *  `plans.length === 0` reset checks still observe them. */
  plans: BuildPlanLike[] = [];
  /** Java BuilderComp.updateBuilding (@SyncLocal L33, default true). */
  updateBuilding = true;

  /** Java BuilderComp.isBuilding (L261-263). */
  isBuilding(): boolean {
    return this.plans.length !== 0;
  }

  /** Java BuilderComp.clearBuilding (L267-269). */
  clearBuilding(): void {
    this.plans.length = 0;
  }

  /** Java BuilderComp.addBuild (L272-296): queue a plan, replacing any plan
   *  already on that tile (progress carry-over needs ConstructBuild —
   *  building is unported, so plans only queue). */
  addBuild(place: BuildPlanLike): void {
    if (!this.canBuild()) return;
    for (let i = 0; i < this.plans.length; i++) {
      if (this.plans[i].x === place.x && this.plans[i].y === place.y) {
        this.plans.splice(i, 1);
        break;
      }
    }
    this.plans.push(place);
  }

  /** Java BuilderComp.canBuild (L40-42). */
  canBuild(): boolean {
    return this.type.buildSpeed > 0 && this.buildSpeedMultiplier > 0;
  }

  // -- W17-A6: BuilderComp activity + build-beam visual state (R9-6a/R9-6b) --

  /** Java BuilderComp.buildAlpha (L38) — beam/square fade, lerped in
   *  updateBuildLogic L85 and snapped to 1 while a plan is worked (L152). */
  buildAlpha = 0;
  /** Java BuilderComp.lastActive (L37) — the last worked plan, kept for the
   *  fade-out beam (drawBuildingBeam L355) until buildAlpha <= 0.01 (L81-83). */
  lastActiveBuild: BuildPlanView | null = null;
  /** Java BuilderComp.lastSize (L38) — breaking-plan block size for the fade. */
  lastBuildSize = 1;

  /**
   * Java BuilderComp.activelyBuilding (L301-310): plans exist, building is
   * enabled (updateBuilding) and the head plan is within buildRange —
   * editor/infinite resources skip the range check. W17-A6 (R9-6a): the
   * PLAYER unit's queue lives on the input handler (probe), AI units use the
   * ai/plans.ts registry, logic-executor stubs use this.plans.
   */
  activelyBuilding(): boolean {
    if (this.isPlayer()) {
      // (!= null: bare-var hoist above leaves the slot undefined pre-boot)
      return playerBuilderProbe != null && playerBuilderProbe.activelyBuilding(this);
    }
    if (aiActivelyBuilding(this)) return true;
    // logic-executor stub plans (ucontrol build/deconstruct)
    if (this.plans.length === 0 || !this.updateBuilding) return false;
    const plan = this.plans[0];
    if (!state.isEditor && !state.rules.infiniteResources) {
      const off = plan.block != null ? ((plan.block as unknown as { offset?: number }).offset ?? 0) : 0;
      if (!this.within(plan.x * Vars.tilesize + off, plan.y * Vars.tilesize + off, this.type.buildRange)) return false;
    }
    return true;
  }

  /**
   * Java BuilderComp.buildPlan (L312-314) — the plan the beam points at,
   * mapped to the uniform BuildPlanView (player probe / ai registry / stub).
   * W17-A6.
   */
  buildPlan(): BuildPlanView | null {
    if (this.isPlayer()) {
      // (!= null: bare-var hoist above leaves the slot undefined pre-boot)
      return playerBuilderProbe != null ? playerBuilderProbe.currentPlan(this) : null;
    }
    const ai = aiBuildPlan(this);
    if (ai != null) {
      const tile = ai.tile();
      const size = ai.breaking
        ? (tile !== null ? tile.block.size : (ai.block != null ? ai.block.size : 1))
        : (ai.block != null ? ai.block.size : 1);
      return { x: ai.x, y: ai.y, breaking: ai.breaking, size, drawx: ai.drawx(), drawy: ai.drawy() };
    }
    const stub = this.plans[0];
    if (stub == null) return null;
    const blk = stub.block as { size?: number; offset?: number } | null;
    // Java BuilderComp.buildPlan: a BREAKING plan's size comes from the tile's
    // current block (world.tile(x,y).block().size), not 1 (W17-R1 cross-task).
    const breakSize = world.tile(stub.x, stub.y)?.block?.size ?? 1;
    const size = !stub.breaking
      ? (blk != null && blk.size != null ? blk.size : 1)
      : breakSize;
    const off = blk != null ? (blk.offset ?? 0) : 0;
    return { x: stub.x, y: stub.y, breaking: stub.breaking, size, drawx: stub.x * Vars.tilesize + off, drawy: stub.y * Vars.tilesize + off };
  }

  /**
   * Java BuilderComp.updateBuildLogic visual half (L79-86, !headless) + the
   * per-work snapshot (L151-153): buildAlpha lerps toward activelyBuilding
   * and snaps to 1 while a plan is worked; a fully-faded lastActive drops.
   * Called from update() every frame. W17-A6.
   */
  updateBuildVisual(): void {
    const active = this.activelyBuilding();
    // Java L85
    this.buildAlpha = Mathf.lerpDelta(this.buildAlpha, active ? 1 : 0, 0.15);
    if (active) {
      // (!= null: bare-var hoist above leaves the slot undefined pre-boot)
      const plan = this.isPlayer() && playerBuilderProbe != null
        ? playerBuilderProbe.workedPlan(this)
        : this.buildPlan();
      if (plan != null) {
        this.lastActiveBuild = plan; // Java L151
        if (plan.breaking) this.lastBuildSize = plan.size; // Java L153
        this.buildAlpha = 1; // Java L152
      }
    } else if (this.lastActiveBuild != null && this.buildAlpha <= 0.01) {
      this.lastActiveBuild = null; // Java L81-83
    }
  }

  /**
   * Java drawBuildingBeam L370 `tile.build instanceof ConstructBuild` — the
   * fade square is suppressed while a construction site still exists on the
   * plan tile. Duck-typed: ConstructBuild carries a `plan` field (buildblock
   * .ts L91), regular buildings do not. W17-A6.
   */
  hasConstructSite(x: number, y: number): boolean {
    const tile = world.tile(x, y);
    return tile !== null && tile.build != null && (tile.build as unknown as { plan?: unknown }).plan !== undefined;
  }

  /** Java drawBuilding L328 `plan.tile() == null` — out-of-bounds plan check. */
  buildPlanTileValid(plan: BuildPlanView): boolean {
    return world.tile(plan.x, plan.y) !== null;
  }

  /** Java UnitComp.isAI — the controller is an AI (not the player). */
  isAI(): boolean {
    return this.player == null;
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
    return {
      x: this.x,
      y: this.y,
      team: this.team.id,
      bounds: () => this.bounds(),
      // Java StatusEffects.java L84 (wet→shocked affinity): unit.damage(transitionDamage)
      // — the ARMORED path (ShieldComp.java L26-31 @Replace damage →
      // Damage.applyArmor); only the burning/melting affinities (L29/L47) use
      // damagePierce, which maps to the pierce entry below. B2 handoff.
      damage: (amount: number) => this.damage(amount),
      damagePierce: (amount: number) => this.damagePierce(amount),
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

  /** Java StatusComp.unapply (L83-91) — remove every entry of an effect. */
  unapply(effect: StatusEffect): void {
    for (let i = 0; i < this.statuses.length; i++) {
      if (this.statuses[i].effect === effect) {
        this.statuses.splice(i, 1);
        i--;
      }
    }
  }

  /** Java StatusComp.update — ticks entries and recomputes the multipliers. */
  updateStatuses(): void {
    // Java StatusComp.update L179-184: grounded non-hovering units take their
    // floor's status EVERY tick (wet on water, freezing on cryo fluid, ...).
    if (this.isGrounded() && !this.type.hovering) {
      const floor = this.floorOn();
      this.apply(floor.status, floor.statusDuration);
    }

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

      // StatusEffect.update (StatusEffect.java L145-162): continuous damage/
      // heal is applied PER FRAME (piercing — armor must not eat burn damage),
      // interval damage is a FLAT amount on its own clock with remainder.
      if (effect.damage > 0) {
        this.damageContinuousPierce(effect.damage);
      } else if (effect.damage < 0) {
        // heal unit
        this.heal(-effect.damage * Time.delta);
      }
      if (effect.intervalDamageTime > 0) {
        entry.damageTime += Time.delta;
        if (entry.damageTime >= effect.intervalDamageTime) {
          entry.damageTime %= effect.intervalDamageTime;
          if (effect.intervalDamagePierce) {
            this.damagePierce(effect.intervalDamage);
          } else {
            this.damage(effect.intervalDamage);
          }
        }
      }

      // Java: StatusEffect.java L164-167 — chance-gated status particles
      // (burning flames, melting drips, wet splashes, ...).
      // `!headless && effect != Fx.none && Mathf.chanceDelta(effectChance)` —
      // the Java inFogTo(player.team) gate is a fog-of-war render check this
      // port does not have (everything renders); Tmp.v1.rnd(Mathf.range(
      // hitSize/2)) is a random unit direction scaled by a signed random
      // length — i.e. a random point in the hitSize/2 disc.
      if (effect.effect != null && effect.effect !== 'none' && chanceDelta(effect.effectChance)) {
        const fx = fxByName(effect.effect);
        if (fx !== null) {
          const len = rangeRand(this.type.hitSize / 2);
          const ang = (Math.random() * 360 * Math.PI) / 180;
          fx.at(
            this.x + Math.cos(ang) * len, this.y + Math.sin(ang) * len,
            0, effect.color, effect.parentizeEffect ? this : null
          );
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

  /** Java HealthComp.damageContinuous (HealthComp.java L91-93). */
  damageContinuous(amount: number): void {
    this.damage(amount * Time.delta, this.hitTime <= -10 + hitDuration);
  }

  /** Java HealthComp.damageContinuousPierce (HealthComp.java L95-97) — used
   *  by StatusEffect damage (burning/melting): armor does NOT apply and the
   *  hit flash only re-triggers after ~2× hitDuration without one. */
  damageContinuousPierce(amount: number): void {
    this.damagePierce(amount * Time.delta, this.hitTime <= -20 + hitDuration);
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

      // Java ShieldComp.rawDamage L77-79: shield-just-broken flash ring
      if (hadShields && this.shield <= 0.0001) {
        Fx.unitShieldBreak.at(this.x, this.y, 0, this.type.shieldColor ?? this.team.color, this);
      }
    }
  }

  heal(): void;
  heal(amount: number): void;
  heal(amount?: number): void {
    if (amount === undefined) {
      this.dead = false;
      this.health = this.maxHealth;
    } else {
      // Java UnitComp.heal (L624-628): only latches wasHealed — update()
      // converts it to the healTime flash at most once per 20t+20t cycle
      // (L730-734), so a continuous heal beam pulses instead of staying lit.
      if (this.health < this.maxHealth && amount > 0) this.wasHealed = true;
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

  /** Java UnitComp.killed (UnitComp.java L960-971). */
  killed(): void {
    this.health = Math.min(this.health, 0);
    this.dead = true;

    // don't waste time when the unit is already on the ground, just destroy it
    if (!this.type.flying || !this.type.createWreck) {
      this.destroy();
    } else {
      // flying units fall as wrecks: the UnitComp.update fall simulation
      // (elevation -= fallSpeed + fall smoke, UnitComp.java L783-810) destroys
      // them on ground contact / overkill — Java has NO fixed delay here.
      playSound(this.type.wreckSound, this.x, this.y, this.type.wreckSoundVolume, 1);

      // SAFETY (port-specific): if the game loop still skips dead units
      // (logic.ts updateEntities not yet updated), the fall simulation never
      // runs — destroy after 90 ticks so wrecks cannot linger as ghosts. When
      // dead units ARE updated, deadUpdateTicks > 0 and this guard no-ops
      // (landing takes ~1/fallSpeed ≈ 56 ticks < 90).
      Time.run(90, () => {
        if (this.dead && this.added && this.deadUpdateTicks === 0) this.destroy();
      });
    }
  }

  /** Java UnitComp.destroy — explosions, effects/sounds, events, crash damage, removal. */
  destroy(): void {
    if (!this.added || !this.killable()) return;

    // W17-R3: LegsComp.destroy @MethodPriority(-1) (LegsComp.java L60-83) —
    // per-leg explode effects + Fx.legDestroy fire BEFORE the body explosion.
    legsDestroyEffects(this);

    // carried item explosion stats
    const item = this.item();
    const explosiveness = 2 + (item ? item.explosiveness * this.stack.amount * 1.53 : 0);
    const flammability = item ? item.flammability * this.stack.amount / 1.9 : 0;
    const power = item ? item.charge * Math.pow(this.stack.amount, 1.11) * 160 : 0;

    if (!this.spawnedByCore) {
      // Damage.dynamicExplosion (radius from bounds, scaled item stats)
      const radius = (this.bounds() + this.type.legLength / 1.7) / 2;
      DamageEntities.dynamicExplosion(this.x, this.y, flammability, explosiveness, power, radius,
        state.rules.damageExplosions && state.rules.unitCrashDamage(this.team) > 0,
        (item ? item.flammability : 0) > 1, this.team,
        fxByName(this.type.deathExplosionEffect) ?? undefined, 0);
    } else {
      // player/core-spawned units: plain death explosion effect
      fxByName(this.type.deathExplosionEffect)?.at(this.x, this.y, this.bounds() / 2 / 8);
    }

    // shake + death sound (Java: Effect.shake + type.deathSound.at)
    // Java: UnitComp.java L879-881 — scorch decal on unit death (under every
    // unit whose type sets createScorch; size = hitSize/5, clamped 0..9).
    if (this.type.createScorch) {
      Effect.scorch(this.x, this.y, Math.trunc(this.hitSize / 5));
    }
    const shake = this.type.deathShake < 0 ? 3 + this.hitSize / 3 : this.type.deathShake;
    Effect.shake(shake, shake, this.x, this.y);
    playSound(this.type.deathSound, this.x, this.y, this.type.deathSoundVolume, 1);

    Events.fire(new UnitDestroyEvent(this));

    // Java: Logic.java L218-221 — the UnitDestroyEvent listener in Logic.init
    // increments the enemy kill counter (Onset DestroyUnits objective +
    // game-over "enemies destroyed" stat read state.stats.enemyUnitsDestroyed).
    if (this.team !== state.rules.defaultTeam) {
      state.stats.enemyUnitsDestroyed++;
    }

    // shootOnDeath weapons (suicide bombers)
    for (const mount of this.mounts) {
      if (mount.weapon.shootOnDeath && !(mount.weapon.bullet != null && mount.weapon.bullet.killShooter && mount.totalShots > 0)) {
        // W21-B2: Java UnitComp.destroy L893-896 — when the unit dies WITHOUT
        // having detonated on a target (hasTarget is the MissileAI contact
        // flag, UnitComp.java L62-63), the weapon's shootOnDeathEffect
        // (UnitTypes 'massiveExplosion') replaces the normal shoot effects.
        if (mount.weapon.shootOnDeathEffect != null && !(this as { hasTarget?: boolean }).hasTarget) {
          mount.allowShootEffects = false;
          fxByName(mount.weapon.shootOnDeathEffect)?.at(this.x, this.y, this.rotation);
        }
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

    // Java: UnitComp.java L912-920 — wreck decals around the death spot
    // (createScorch gates wrecks too). UnitType.load fills wreckRegions with
    // `<name>-wreck0..2`; Tmp.v1.rnd(range) is a random unit direction scaled
    // by hitSize/4; decal rotation = unit rotation - 90 (sprite-space).
    if (this.type.createScorch) {
      const range = this.type.hitSize / 4;
      for (let i = 0; i < 3; i++) {
        const name = `${this.type.name}-wreck${i}`;
        if (Core.atlas !== null && Core.atlas.has(name)) {
          const ang = (Math.random() * 360 * Math.PI) / 180;
          Effect.decal(name, this.x + Math.cos(ang) * range, this.y + Math.sin(ang) * range, this.rotation - 90);
        }
      }
    }

    // Java UnitComp.destroy L922-924: ability death behaviors
    // (SpawnDeathAbility, LiquidExplodeAbility, ...).
    for (const a of this.abilities) {
      (a as unknown as { death?: (unit: Unit) => void }).death?.(this);
    }

    this.remove();
  }

  /** Java UnitComp.remove (entity removal + team count bookkeeping) +
   *  WeaponsComp.remove (WeaponsComp.java L78-89): continuous mount bullets
   *  expire ~10 ticks later instead of damaging from the dead unit's spot. */
  remove(): void {
    if (!this.added) return;
    this.added = false;
    this.team.data().updateCount(this.type, -1);
    for (const mount of this.mounts) {
      if (mount.weapon.continuous && mount.bullet != null && mount.bullet.owner === this) {
        mount.bullet.time = mount.bullet.lifetime - 10;
        mount.bullet = null;
      }
    }
    Groups.unit.remove(this);
    clearUnitAI(this); // W10-C4: drop AI controller state (ai/index.ts WeakMap)
  }

  /** Java Entityc.add. */
  add(): void {
    if (this.added) return;
    this.added = true;
    this.team.data().updateCount(this.type, 1);

    // W21-B2: Java UnitComp.add L592-601 — check if over unit cap. The excess
    // unit dies via Units.unitCapDeath (Units.java L50-56): dead + warning
    // effect + deferred destroy; the count increment is rolled back.
    if (this.type.useUnitCap && this.count() > this.cap() && !this.spawnedByCore && !this.dead && !state.rules.editor) {
      this.dead = true; // Units.unitCapDeath L52
      Fx.unitCapKill.at(this.x, this.y); // L53 (Fx.unitCapKill — position only)
      Time.run(0, () => { if (this.added) this.destroy(); }); // L54: post(unitDestroy)
      this.team.data().updateCount(this.type, -1); // UnitComp.add L598
    }

    Groups.unit.add(this);
  }

  // -- mining (MinerComp) ----------------------------------------------------------

  /** Java MinerComp.canMine(Item) + the no-arg canMine() overload
   *  (MinerComp.java L67-68 — used by ucontrol's mine instruction). */
  canMine(item?: Item | null): boolean {
    if (item === undefined) return this.canMineAtAll();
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

  /**
   * Java MinerComp.mining (MinerComp.java L35-37): `mineTile != null &&
   * !self().activelyBuilding()` — BUILDING HAS PRIORITY. Neither side clears
   * the other's state (tryBeginMine InputHandler.java L2045-2051 sets mineTile
   * only; nothing clears it on addBuild): while a build plan is in range and
   * building is enabled, mining progress (updateMining L1264), the mining
   * beam and the mining sound all pause; they resume once the queue empties.
   * W17-A6 (R9-6a).
   */
  mining(): boolean {
    return this.mineTile != null && !this.activelyBuilding();
  }

  /** Java MinerComp.offloadImmediately — players deposit instantly. */
  offloadImmediately(): boolean {
    return this.isPlayer();
  }

  /** Java MinerComp.update — mining progress + pickup + core deposit. */
  updateMining(): void {
    if (this.mineTile == null) return;

    const core = this.closestCore();
    const item = this.getMineResult(this.mineTile);

    // offload to core when full (non-player units only; players deposit each swing)
    if (core != null && item != null && !this.acceptsItem(item) && this.within(core.x, core.y, Vars.mineTransferRange) && !this.offloadImmediately()) {
      const accepted = core.acceptStack(this.stack.item, this.stack.amount, this);
      if (accepted > 0) {
        // Java MinerComp.update L78-86: Call.transferItemTo deposits the
        // accepted amount (item-flight visual: effects wave), then
        // clearItem() wipes the WHOLE stack — even the unaccepted remainder
        // (1:1 quirk of the Java offload).
        core.handleStack(this.stack.item, accepted, this);
        this.clearItem();
      }
    }

    if (!this.validMine(this.mineTile)) {
      this.mineTile = null;
      this.mineTimer = 0;
    } else if (this.mining() && item != null) {
      this.mineTimer += Time.delta * this.type.mineSpeed * state.rules.unitMineSpeed(this.team);

      // Fx.pulverizeSmall puffs (Java: Mathf.chance(0.06 * Time.delta))
      if (Math.random() < 0.06 * Time.delta) {
        fxByName('pulverizeSmall')?.at(
          this.mineTile.worldx() + rangeRand(Vars.tilesize / 2),
          this.mineTile.worldy() + rangeRand(Vars.tilesize / 2),
          0, item.color);
      }

      if (this.mineTimer >= 50 + (this.type.mineHardnessScaling ? item.hardness * 15 : 15)) {
        this.mineTimer = 0;

        if (core != null && this.within(core.x, core.y, Vars.mineTransferRange) &&
          core.acceptStack(item, 1, this) === 1 && this.offloadImmediately()) {
          // player near core: pick up, then transfer straight into the core
          // (Java: addItem + Call.transferItemTo → stack-1 + core.handleStack)
          if (this.item() === item) this.addItem(item, 1);
          this.stack.amount = Math.max(this.stack.amount - 1, 0);
          core.handleStack(item, 1, this);
        } else if (this.acceptsItem(item)) {
          // InputHandler.transferItemToUnit → addItem
          this.addItem(item, 1);
        } else {
          this.mineTile = null;
          this.mineTimer = 0;
        }
      }

      // mining beam sound loop (Java: control.sound.loop(mineSound))
      playSound(this.type.mineSound, this.x, this.y, this.type.mineSoundVolume, 1);
    }
  }

  /**
   * Java TeamComp.closestCore (TeamComp.java L32-34) → Teams.closestCore
   * (Teams.java L56-58, Geometry.findClosest): the NEAREST core of the unit's
   * own team by position — NOT team.core() (first-inserted).
   */
  closestCore(): Building | null {
    let best: Building | null = null;
    let bestDist = Infinity;
    for (const core of this.team.data().cores as Building[]) {
      const d = Angles2.dist2(this.x, this.y, core.x, core.y);
      if (d < bestDist) {
        bestDist = d;
        best = core;
      }
    }
    return best;
  }

  /**
   * Java UnitComp.closestEnemyCore (UnitComp.java) → Teams.closestEnemyCore
   * (Teams.java L39-49): the CLOSEST core over ALL enemy teams, by dst2 —
   * not merely the first enemy team's first core.
   */
  closestEnemyCore(): Building | null {
    let best: Building | null = null;
    let bestDist = Infinity;
    for (const data of state.teams.active) {
      if (data.team === this.team) continue;
      for (const core of data.cores as Building[]) {
        const d = Angles2.dist2(this.x, this.y, core.x, core.y);
        if (d < bestDist) {
          bestDist = d;
          best = core;
        }
      }
    }
    return best;
  }

  // ---------------------------------------------------------------------------
  // Controller (simplified AI; Java ai/types/*.java)
  // ---------------------------------------------------------------------------

  /** Called by the game loop (Java UnitComp.update L838-846:
   *  controller.updateUnit(), then invalid controllers are reset). */
  updateController(): void {
    // installed object controller (logic executor's LogicAI — ucontrol)
    const obj = this.controllerObject;
    if (obj != null) {
      const la = obj as unknown as Partial<LogicAIFields>;
      if (la.isLogicAI === true) {
        this.updateLogicAI(la as LogicAIFields);
      } else {
        // generic UnitController (future controller classes)
        obj.updateUnit();
      }
      if (!obj.isValidController()) this.resetController();
      return;
    }

    // Java PlayerComp.update L228-234: the player controller drives boost
    // elevation for canBoost units (input via player.boosting — inputhandler;
    // auto over solid tiles / when airborne without a safe landing spot).
    if (this.isPlayer()) this.updatePlayerBoosting();

    this.runControllerState();
  }

  /** The string-state machine (+ the W10-C4 per-type AI registry). Internal
   *  entry point for StateController.updateUnit (Java controller.updateUnit). */
  runControllerState(): void {
    // dedicated per-type AI (W10-C4 ai/index.ts registry; Java UnitController)
    if (this.controllerState === 'ai' && runUnitAI(this)) return;
    switch (this.controllerState) {
      case 'attack': this.updateAttack(); break;
      case 'mine': this.updateMineAI(); break;
      case 'move':
      case 'retreat':
        this.updateMove(); break;
      default: break; // idle
    }
  }

  /**
   * Java UnitComp.controller() (L458-461): the current controller object —
   * the installed object controller, or the adapter for the string-state
   * machine (see StateController).
   */
  getController(): UnitController {
    return this.controllerObject ?? this.stateController;
  }

  /** Java UnitComp.controller(UnitController) (L455-457): install an object
   *  controller and bind it to this unit. */
  private setControllerObject(next: UnitController): void {
    this.controllerObject = next;
    this.logicNoTargetTime = 0;
    // Java: if(controller.unit() != self()) controller.unit(self());
    const u = next as { unit?: (unit?: Unit) => Unit | null };
    if (typeof u.unit === 'function' && u.unit() !== this) u.unit(this);
  }

  /**
   * Java UnitComp.resetController (L465-467): re-create the type's default
   *  controller — type.createController = the controller prov (UnitType.java
   *  L278-281): AI teams get the dedicated or DEFAULT (GroundAI/FlyingAI)
   *  controller, both ticked through the registry ('ai', W21-B2); player-team
   *  units keep the port's lazy-CommandAI convention ('attack' stand-in until
   *  the first order; player units go 'idle' — Java Player controller).
   */
  resetController(): void {
    this.controllerObject = null;
    this.logicNoTargetTime = 0;
    // W21-B2: assignSpawnAI now falls back to GroundAI/FlyingAI for AI-team
    // units (UnitType.java L278-281 default prov) — installing it here mirrors
    // Java creating the controller instance immediately on reset.
    this.controllerState = this.player == null
      ? (assignSpawnAI(this) || unitAiFactories[this.type.name] != null ? 'ai' : 'attack')
      : 'idle';
  }

  /**
   * Java PlayerComp.update L228-234 — the player-controller boost block for
   * canBoost units (nova/pulsar/quasar-family): rise while boosting, over
   * solid tiles, or airborne without a safe landing spot; descend otherwise.
   */
  private updatePlayerBoosting(): void {
    if (!this.type.canBoost || this.dead) return;
    const boosting = (this.player as { boosting?: boolean } | null)?.boosting === true;
    const shouldBoost = this.onSolid() || boosting || (this.isFlying() && !this.canLand());
    this.elevation = approachDelta(this.elevation, shouldBoost ? 1 : 0, shouldBoost ? this.type.riseSpeed : this.type.descentSpeed);
  }

  /**
   * Java UnitComp.prefRotation (L194-202): the angle the unit wants to face —
   * its build plan (unported), the mine tile, the movement heading, or its
   * current rotation.
   */
  prefRotation(): number {
    if (this.mineTile != null) return this.angleTo(this.mineTile.worldx(), this.mineTile.worldy());
    // Java moving() (VelComp L57-59): !vel.isZero(0.01f) — arc isZero(margin)
    // compares len2() < margin (Vec2.java L679-681), i.e. speed >= 0.1, NOT
    // per-component 0.01 (W21-B2 numeric fix).
    if (this.vel.x * this.vel.x + this.vel.y * this.vel.y >= 0.01 && this.type.omniMovement) {
      return this.vel.angle();
    }
    return this.rotation;
  }

  /**
   * Java AIController.moveTo (AIController.java L379-432, no arrive/offset
   * variants): approach `target`, slowing down inside `circleLength` (scaled by
   * `smooth`), and — when `keepDistance` — backing off (rotate 180°) once well
   * inside it. NOTE arc Vec2.setLength(len) = setLength2(len*len) squares away
   * the sign, so the scaled vector always points TOWARD the target with
   * magnitude |speed*length| regardless of the sign of `length`.
   */
  private moveToTarget(target: { x: number; y: number }, circleLength: number, smooth: number, keepDistance: boolean): void {
    const speed = this.speed(); // prefSpeed()
    const vx = target.x - this.x, vy = target.y - this.y;
    const vlen = Math.sqrt(vx * vx + vy * vy);
    if (vlen === 0) return;

    const length = circleLength <= 0.001 ? 1 : Math.max(-1, Math.min(1, (this.dstTo(target.x, target.y) - circleLength) / smooth));
    const scl = Math.abs(speed * length);
    let mx = (vx / vlen) * scl, my = (vy / vlen) * scl;

    if (length < -0.5) {
      if (keepDistance) {
        mx = -mx; // rotate 180°: retreat
      } else {
        mx = 0; my = 0;
      }
    } else if (length < 0) {
      mx = 0; my = 0;
    }

    if (mx === 0 && my === 0) return;
    this.movePref(new Vec2(mx, my));
  }

  /**
   * Java AIController.updateVisuals (AIController.java L102-108): flying
   *  units wobble (type.wobble) and face prefRotation(); ground units do
   * nothing. Called at the head of updateAttack/updateMineAI — the Java
   * updateUnit order is visuals → targeting → movement (L53-55). W21-B2.
   */
  private updateAIVisuals(): void {
    if (this.isFlying()) {
      if (this.type.wobble) this.wobble();
      this.lookAt(this.prefRotation());
    }
  }

  /**
   * Java AIController.faceTarget (AIController.java L121-129): omni units look
   * at the (valid) target, else their movement heading.
   */
  private faceTargetOrMovement(): void {
    if (!this.type.omniMovement) return; // (no Mechc units in this port)
    const t = this.target;
    const valid = t != null && t.team !== this.team &&
      Angles2.within(this.x, this.y, t.x, t.y, this.range() + targetHitSize(t) / 2) &&
      (!isUnitTarget(t) || (!t.dead && t.added));
    if (valid && this.type.faceTarget && this.hasWeapons()) {
      // Java AIController.faceTarget L124: lookAt(Predict.intercept(unit,
      // target, first weapon bullet)) — ground units LEAD moving targets too.
      const to = Predict.interceptBullet(this, t!, this.type.weapons[0].bullet);
      this.lookAtPos(to.x, to.y);
    } else if (this.vel.len() > 0.1) {
      this.lookAt(this.vel.angle());
    }
  }

  /** FlyingAI/GroundAI subset: approach target, aim, fire. */
  private updateAttack(): void {
    // Java AIController.updateUnit L53: updateVisuals() first (W21-B2)
    this.updateAIVisuals();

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

    // Java GroundAI.java L26-36: ground units within range()/1.3 + half the
    // core block size of the enemy core attack it directly.
    if (this.isGrounded() && !this.type.hovering) {
      const core = this.closestEnemyCore();
      if (core != null && this.within(core.x, core.y, this.range() / 1.3 + core.block!.size * Vars.tilesize / 2)) {
        this.target = core;
      }
    }

    // movement (Java AIController.updateUnit: updateTargeting → updateMovement)
    if (this.hasWeapons() && this.type.circleTarget && this.target != null) {
      // Java FlyingAI.updateMovement: circleAttack(circleTargetRadius)
      this.circleAttack(this.type.circleTargetRadius);
    } else if (this.isGrounded() && !this.type.hovering) {
      // Java GroundAI.updateMovement L38-55: pathfind toward the enemy core
      // unless already within range*0.5 of it.
      const core = this.closestEnemyCore();
      if (core == null || !this.within(core.x, core.y, this.type.range * 0.5)) {
        this.pathfindTowardCore();
      }
      // Java GroundAI.updateMovement L57-59: descend once airborne over
      // passable ground (boosting was only to cross an obstacle).
      if (this.type.canBoost && this.elevation > 0.001 && !this.onSolid()) {
        this.elevation = approachDelta(this.elevation, 0, this.type.descentSpeed);
      }
      this.faceTargetOrMovement();
    } else if (this.target != null) {
      // Java FlyingAI.updateMovement L23-24: moveTo(target, range*0.8) — smooth
      // approach, flyers keep their distance — then face the target.
      this.moveToTarget(this.target, this.type.range * 0.8, 100, this.isFlying());
      this.lookAtPos(this.target.x, this.target.y);
    }

    // aim + fire
    if (this.target != null) {
      // Java AIController.updateWeapons L193-255: every controllable,
      // aiControllable, non-noAttack weapon leads the target via
      // Predict.intercept with its OWN bullet speed (L232-234); uncontrollable
      // by AI weapons keep the aim their own autoTarget update set.
      for (const mount of this.mounts) {
        const weapon = mount.weapon;
        if (!weapon.controllable || weapon.noAttack) continue;
        if (!weapon.aiControllable) {
          mount.rotate = false;
          continue;
        }
        const to = Predict.interceptBullet(this, this.target, weapon.bullet);
        mount.aimX = to.x;
        mount.aimY = to.y;
      }
      // Java AIController.updateWeapons: wrange + (target instanceof Sized s ?
      // s.hitSize()/2f : 0f) — HALF the target hit size, resolved for both the
      // Unit field and the Building hitSize() method.
      const margin = targetHitSize(this.target) / 2;
      const inRange = this.within(this.target.x, this.target.y, this.type.maxRange + margin);
      this.controlWeapons(inRange, inRange && this.canShoot());
      // Java L251-254: the unit aim follows the firing mount's aim.
      if (inRange && this.canShoot()) {
        for (const mount of this.mounts) {
          if (mount.weapon.controllable && mount.shoot) {
            this.aimX = mount.aimX;
            this.aimY = mount.aimY;
            break;
          }
        }
      }
    } else {
      this.controlWeapons(false, false);
    }
  }

  /**
   * Java AIController.circleAttack — bomber spiral-in orbit
   * (AIController.java:318-351). The desired heading starts as the direction
   * to the target and is rotated at most 6°/tick away from the CURRENT
   * velocity heading (Angles.moveToward) for omni movers, so a fast bomber
   * overshoots, curves back around and slowly decays its orbit radius instead
   * of holding a fixed tangent circle. When already inside `circleLength` and
   * facing away from the target (>70°), it keeps its current heading.
   */
  private circleAttack(circleLength: number): void {
    const target = this.target;
    if (target == null) return;

    // vec = target − unit (Java: vec.set(target).sub(unit))
    const vec = new Vec2(target.x - this.x, target.y - this.y);

    const ang = this.angleTo(target.x, target.y);
    const diff = Angles2.angleDist(ang, this.rotation);

    // unit-vs-unit avoidance (Java: only when both share a collision layer —
    // AIController.java L326 u.collisionLayer() == unit.collisionLayer();
    // entities/physics.ts collisionLayer = UnitComp L477-480 + UnderwaterMoveComp
    // L24-27 layerUnderwater, W21-B2 exact port)
    if (isUnitTarget(target) && collisionLayer(target) === collisionLayer(this)) {
      const avoidDist = target.hitSize * 0.7 + 30; // physicSize() + 30f
      if (this.turningAway) {
        this.movePref(vec.cpy().nor().scl(-this.speed()));
        if (!this.within(target.x, target.y, this.type.circleTargetRadius * 0.5 + target.hitSize * 0.7)) {
          this.turningAway = false;
        }
        return;
      } else if (this.within(target.x, target.y, avoidDist)) {
        this.turningAway = true;
      }
    }

    let dir = vec.len() > 0 ? vec.angle() : this.vel.angle();
    if (diff > 70 && vec.len() < circleLength) {
      // inside the orbit and facing away from the target: keep current heading
      dir = this.vel.angle();
    } else if (this.type.omniMovement) {
      // non-omni units get their turning smoothed by rotateMove instead
      dir = Angles2.moveToward(this.vel.angle(), dir, 6);
    }

    this.movePref(new Vec2(Angles2.trnsx(dir, this.speed()), Angles2.trnsy(dir, this.speed())));
    // (facing comes from updateAIVisuals — Java circleAttack has no lookAt;
    // the old inline fly-toward-velocity approximation was removed, W21-B2)
  }

  /**
   * Java AIController.pathfind(Pathfinder.fieldCore): move toward the next
   * flow-field tile (enemy cores as goals). No-op when no field/path exists.
   */
  private pathfindTowardCore(): void {
    const tile = world.tile(Math.round(this.x / Vars.tilesize), Math.round(this.y / Vars.tilesize));
    if (tile == null) return;

    const field = Pathfinder.getField(this.team, this.flowfieldCostType(), fieldCore);
    const targetTile = field.getNextTile(tile);

    // at the destination tile, or cannot enter the next tile: stop
    if (targetTile === null || targetTile === tile) return;

    const ang = this.angleTo(targetTile.worldx(), targetTile.worldy());
    this.movePref(new Vec2(Angles2.trnsx(ang, this.speed()), Angles2.trnsy(ang, this.speed())));
  }

  /** Java UnitType.initPathType flow-field cost selection. */
  private flowfieldCostType(): number {
    if (this.type.naval) return costNaval;
    if (this.type.allowLegStep) return costLegs;
    if (this.type.flying) return costNone;
    if (this.type.hovering) return costHover;
    return costGround;
  }

  /** MinerAI subset: find ore of targetItem, fly to it, mine. */
  private updateMineAI(): void {
    // Java AIController.updateUnit L53: updateVisuals() first (MinerAI extends
    // AIController; flying miners face their mine tile via prefRotation, W21-B2)
    this.updateAIVisuals();

    const core = this.closestCore();

    // Java MinerAI.updateMovement L37-43: refresh targetItem every 240 ticks
    // — the mineable item the CORE has the FEWEST of (indexer.hasOre is
    // approximated by the scan in findOreTile finding one).
    this.mineItemTimer -= Time.delta;
    if (core != null && (this.mineItemTimer <= 0 || this.targetItem == null)) {
      this.mineItemTimer = 60 * 4;
      let best: Item | null = null;
      let bestCount = Infinity;
      const candidates = this.type.mineItems.length > 0 ? this.type.mineItems : [Items.copper];
      for (const i of candidates) {
        if (!this.canMine(i)) continue;
        const count = core.items != null ? core.items.get(i) : 0;
        if (count < bestCount) {
          bestCount = count;
          best = i;
        }
      }
      this.targetItem = best;
    }

    if (this.mineTile == null || !this.validMine(this.mineTile, false)) {
      // Java MinerAI L56-60: ore search anchors at the CORE
      // (indexer.findClosestOre(core.x, core.y, targetItem)).
      this.mineTile = this.findOreTile(core);
    }
    if (this.mineTile != null) {
      const tx = this.mineTile.worldx(), ty = this.mineTile.worldy();
      if (!this.within(tx, ty, this.type.mineRange * 0.9)) {
        const ang = this.angleTo(tx, ty);
        this.movePref(new Vec2(Angles2.trnsx(ang, this.speed()), Angles2.trnsy(ang, this.speed())));
      } else {
        this.lookAtPos(tx, ty);
      }
      // NOTE: mining progress itself runs in update() (MinerComp merged update);
      // the AI only steers toward ore + deposits when full.
      const item = this.item();
      if (core != null && item != null && !this.acceptsItem(item) && this.within(core.x, core.y, Vars.mineTransferRange)) {
        const ang = this.angleTo(core.x, core.y);
        this.movePref(new Vec2(Angles2.trnsx(ang, this.speed()), Angles2.trnsy(ang, this.speed())));
      }
    }

    // Java MinerAI.updateMovement L90-92: ground miner units boost while
    // mining over ducts, damaging floors or deep liquid (isDeep = drownTime>0).
    if (!this.type.flying) {
      const floor = this.floorOn() as FloorLike & { isDuct?: boolean };
      this.updateBoosting(
        this.type.boostWhenMining ||
        floor.isDuct === true ||
        (floor.damageTaken ?? 0) > 0 ||
        (floor.drownTime ?? 0) > 0,
      );
    }
  }

  /**
   * Find the nearest tile that drops the target item. Java searches the ore
   * indexer from the CORE (MinerAI.java L56-60); without a spatial index the
   * scan anchors at the core position and falls back to the unit when no
   * core exists.
   */
  private findOreTile(core?: Building | null): Tile | null {
    if (this.targetItem == null) {
      this.targetItem = (this.type.mineItems.length > 0 ? this.type.mineItems : [Items.copper])[0];
    }
    const anchorX = core != null ? core.x : this.x;
    const anchorY = core != null ? core.y : this.y;
    const range = Math.min(this.type.mineRange * 2, 200);
    const baseX = Math.floor(anchorX / Vars.tilesize);
    const baseY = Math.floor(anchorY / Vars.tilesize);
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
  // Logic-controlled units (Java LogicAI; driven by logic/lexecutor.ts)
  // ---------------------------------------------------------------------------

  /**
   * Java LogicAI.updateUnit (LogicAI.java L49-123, via AIController.updateUnit:
   * updateTargeting → updateWeapons, then updateMovement). The logic
   * executor's ucontrol instructions write the ai fields; this applies them
   * every frame.
   */
  private updateLogicAI(ai: LogicAIFields): void {
    // -- updateWeapons (AIController.java L193-255 with LogicAI's overrides:
    // target() maps aimControl → posTarget/mainTarget (L151-158), checkTarget/
    // invalid always false, shouldShoot() = shoot && !(canBoost && boost)
    // (L145-148), retarget always true). (autoDropBombs omitted — no vanilla
    // logic-controlled bombers.) --
    const aim: { x: number; y: number } | null =
      ai.aimControl.name === 'target' ? ai.posTarget
        : ai.aimControl.name === 'targetp' ? ai.mainTarget
          : null;
    const rotation = this.rotation - 90;
    let noTarget = aim == null;
    this.isShooting = false;

    for (const mount of this.mounts) {
      const weapon = mount.weapon;
      if (!weapon.controllable || weapon.noAttack) continue;
      if (!weapon.aiControllable) {
        mount.rotate = false;
        continue;
      }

      const mountX = this.x + Angles2.trnsx(rotation, weapon.x, weapon.y);
      const mountY = this.y + Angles2.trnsy(rotation, weapon.x, weapon.y);
      let shoot = false;

      if (aim != null) {
        shoot = Angles2.within(mountX, mountY, aim.x, aim.y, weapon.range() + targetHitSize(aim as Unit) / 2) &&
          ai.shoot && !(this.type.canBoost && ai.boost);
        // Java AIController L232-234: predictive aim with each weapon's bullet.
        const to = Predict.interceptBullet(this, aim, weapon.bullet);
        mount.aimX = to.x;
        mount.aimY = to.y;
      }

      mount.shoot = shoot;
      mount.rotate = shoot;
      this.isShooting = this.isShooting || shoot;

      // rotate back to base after 5s without a target (L243-252;
      // AIController.rotateBackTimer = 60f * 5f)
      if (aim == null && !shoot && !Angles2.withinAngle(mount.rotation, weapon.baseRotation, 0.01) &&
        this.logicNoTargetTime >= 300) {
        mount.rotate = true;
        mount.aimX = mountX + Angles2.trnsx(this.rotation + weapon.baseRotation, 5);
        mount.aimY = mountY + Angles2.trnsy(this.rotation + weapon.baseRotation, 5);
      }

      if (shoot) {
        this.aimX = mount.aimX;
        this.aimY = mount.aimY;
      }
    }
    this.logicNoTargetTime = noTarget ? this.logicNoTargetTime + Time.delta : 0;

    // -- updateMovement (LogicAI.java L50-123) --
    // radar instruction cache reset (L51-56)
    if (ai.targetTimer > 0) {
      ai.targetTimer -= Time.delta;
    } else {
      ai.radars?.clear();
      ai.targetTimer = 40;
    }

    // timeout when not controlled by logic for a while → default controller
    // (L58-64; controlTimer is refreshed by every ucontrol instruction)
    const exec = ai.controller;
    if (ai.controlTimer > 0 && exec != null && exec.isValid()) {
      ai.controlTimer -= Time.delta;
    } else {
      this.resetController();
      return;
    }

    const movePos = { x: ai.moveX, y: ai.moveY };
    switch (ai.control.name) {
      case 'move':
        // Java: moveTo(v, 1f, 30f) — keepDistance defaults to isFlying()
        this.moveToTarget(movePos, 1, 30, this.isFlying());
        break;
      case 'approach':
        // Java: moveTo(v, moveRad - 7f, 7, true, null)
        this.moveToTarget(movePos, ai.moveRad - 7, 7, true);
        break;
      case 'pathfind':
        // Java routes around buildings via ControlPath.getPathPosition (not
        // ported) — move straight toward the destination instead.
        this.moveToTarget(movePos, 1, 30, this.isFlying());
        break;
      case 'autoPathfind': {
        // Java L83-106: head for the enemy core (the wave-spawner proximity
        // exception for defenders is ai/-wave state — not wired here).
        const core = this.closestEnemyCore();
        if (core == null || !this.within(core.x, core.y, this.range() * 0.5)) {
          if (this.isFlying()) {
            if (core != null) {
              this.moveToTarget(core, this.range() * 0.5, 100, this.isFlying());
            }
          } else {
            this.pathfindTowardCore();
          }
        }
        break;
      }
      case 'stop':
        this.clearBuilding();
        break;
      default:
        break;
    }

    // boost handling while logic-controlled (L112-115)
    if (this.type.canBoost && !this.type.flying) {
      this.updateBoosting(ai.boost);
    }

    // look where moving if there's nothing to aim at (L117-122)
    if (!ai.shoot || !this.type.omniMovement) {
      this.lookAt(this.prefRotation());
    } else if (this.hasWeapons() && this.mounts.length > 0 && !this.mounts[0].weapon.ignoreRotation) {
      this.lookAtPos(this.mounts[0].aimX, this.mounts[0].aimY);
    }
  }

  // ---------------------------------------------------------------------------
  // Frame update (merged component updates)
  // ---------------------------------------------------------------------------

  /** Called once per frame by the game loop. DEAD-but-added units keep
   *  updating (Java Groups.unit.update runs them until remove()): the
   *  controller is gated on !dead (UnitComp.java L839), the fall simulation
   * (updateUnitCompTail) destroys them on ground contact. */
  update(): void {
    if (this.dead || this.health <= 0) this.deadUpdateTicks++;

    // W21-B2: Java UnitComp.update L697-700 — NaN health (e.g. a stray
    // Infinity in a damage formula) kills the unit instead of poisoning
    // every later calculation.
    if (Number.isNaN(this.health)) {
      this.health = 0;
      this.kill();
    }

    // StatusComp
    this.updateStatuses();

    // controller AI — Java UnitComp.update L839: `!net.client() && !dead
    // && shouldUpdateController()`
    if (!this.dead) this.updateController();

    // MinerComp.update — mining progress (no-op without a mineTile; the
    // input handler sets mineTile for players, the MinerAI for AI units)
    this.updateMining();

    // W17-A6: BuilderComp.updateBuildLogic visual half (L79-86 + L151-153) —
    // buildAlpha/lastActive for the build beam (drawn by unitrenderer's
    // drawBuildBeams pass).
    this.updateBuildVisual();

    // VelComp: integrate velocity + drag
    this.updatePhysics();

    // W17-R3: LegsComp.update / MechComp.update (LegsComp.java L113-234,
    // MechComp.java L24-58) — leg IK walk + mech walk animation, after
    // physics so this frame's delta is final (Java merges both into the
    // generated update(); delta source equivalent).
    updateLegsAndMech(this);

    // WeaponsComp: update all mounts
    this.updateWeapons();

    // UnitComp.update tail: land/walk effects, drowning, env death, loop/move
    // sounds, abilities, drag, spawn knockback, wreck fall, floor damage,
    // kill-on-solid (UnitComp.java L630-851; W21-B2 completed the chain)
    this.updateUnitCompTail();

    // HealthComp.update: hitTime
    this.hitTime -= Time.delta / hitDuration;

    // ShieldComp.update: shieldAlpha
    this.shieldAlpha -= Time.delta / 15;
    if (this.shieldAlpha < 0) this.shieldAlpha = 0;

    // heal flash timer (Java UnitComp.update L730-734): wasHealed latched by
    // heal() starts a new flash only after the previous one fully faded past
    // -1 (i.e. at most one flash per 20t+20t cycle); wasHealed resets after
    // every frame. W21-B2 (was a plain decrement before).
    if (this.wasHealed && this.healTime <= -1) {
      this.healTime = 1;
    }
    this.healTime -= Time.delta / 20;
    this.wasHealed = false;

    // TimedKillc (missiles): explode at end of lifetime
    if (this.type.isMissile) {
      this.time += Time.delta;
      if (this.time >= this.lifetime) {
        this.kill();
      }
    }

    // bounds (UnitComp)
    this.updateBounds();

    // W21-B2: Java UnitComp.update L848-851 — remove units spawned by the
    // core once they are no longer player-controlled (Units.unitDespawn
    // L97-101: Fx.unitDespawn + remove; possession/respawn paths in
    // inputhandler cover their own transitions, this is the generic gate).
    if (this.spawnedByCore && !this.isPlayer() && !this.dead) {
      Fx.unitDespawn.at(this.x, this.y, 0, this);
      this.remove();
    }
  }

  /** Java UnitComp.updateDrowning (UnitComp.java L630-649). */
  updateDrowning(): void {
    // Java L631: floor = drownFloor() — floorOn() (UnitComp.java L90) for most
    // units; tanks/crawlers replace it with their tracked deep floor
    // (TankComp.java L123-127 via entities/physics.ts — null when under-75%-deep,
    // i.e. no drowning on mixed terrain, like Java).
    const comps = this.type.entityComponents;
    const tankLike = comps.includes('Tankc') || comps.includes('Crawlc');
    // W17-R3: LegsComp.drownFloor @Replace (LegsComp.java L44-48 — the leg
    // system's tracked deep floor: legs units only drown when EVERY leg is
    // over deep liquid) and MechComp.drownFloor @Replace (MechComp.java
    // L60-73 — hitSize>=12 mechs drown only when all 8 neighbor floors are
    // deep).
    const legsLike = comps.includes('Legsc');
    const mechLike = comps.includes('Mechc');
    const floor: FloorLike | null = tankLike
      ? (drownFloor(this) as unknown as FloorLike | null)
      : legsLike
        ? (legsDrownFloor(this) as unknown as FloorLike | null)
        : mechLike
          ? (mechDrownFloor(this) as unknown as FloorLike | null)
          : this.floorOn();

    if (floor != null && floor.isLiquid && (floor.drownTime ?? 0) > 0 && this.canDrown()) {
      this.drownTime += Time.delta / (this.hitSize / 8 * this.type.drownTimeMultiplier * floor.drownTime!);
      // W21-B2: Java UnitComp.updateDrowning L636-638 — drowning bubbles
      // (Floor.drownUpdateEffect, Floor.java L42 default Fx.bubble; no
      // vanilla content override; color = floor.mapColor).
      if (chanceDelta(0.05)) {
        Fx.bubble.at(this.x, this.y, this.hitSize, (floor as { mapColor?: Color }).mapColor);
      }

      if (this.drownTime >= 0.999) {
        this.kill();
        Events.fire(new UnitDrownEvent(this));
      }
    } else {
      this.drownTime -= Time.delta / 50;
    }

    this.drownTime = Math.min(Math.max(this.drownTime, 0), 1);
  }

  /**
   * The UnitComp.update tail that runs after physics, in Java order
   * (UnitComp.java L630-851): land/walk effects → drowning → env death →
   * loop/move sounds → abilities → drag hand-off → spawn-zone knockback →
   * dead/wreck fall simulation → floor damage → kill-on-solid.
   */
  private updateUnitCompTail(): void {
    // W21-B2: Java UnitComp.update L704-726 — landing transition + walk
    // effects (runs before drowning, same relative order as the merged Java
    // update; VelComp already moved the unit this frame).
    const floor = this.floorOn();
    const tile = this.tileOn();

    if (this.isFlying() !== this.wasFlying) {
      if (this.wasFlying) {
        // L708-712: was flying, now grounded — landing dust ring (liquid
        // floors get the full-size ripple, solids half)
        if (tile != null) {
          Fx.unitLand.at(this.x, this.y, floor.isLiquid ? 1 : 0.5,
            new Color().setInt(tile.getFloorColor()));
        }
      }
      this.wasFlying = this.isFlying(); // L714
    }

    if (!this.type.hovering && this.isGrounded() && this.type.emitWalkEffect) {
      // L718: splashTimer accumulates the walked distance (Hitboxc delta)
      this.splashTimer += Math.hypot(this.deltaX(), this.deltaY());
      if (this.splashTimer >= 7 + this.hitSize / 8) {
        // L719: floor.walkEffect.at(x, y, hitSize/8, floorColor) — Floor.java
        // L36 defaults to Fx.none; L194-196 upgrades liquid floors to
        // Fx.ripple (no vanilla content override), so non-liquid = no-op.
        if (floor.isLiquid) {
          runEffect('ripple', this.x, this.y, this.hitSize / 8,
            tile != null ? tile.getFloorColor() : undefined);
        }
        this.splashTimer = 0;

        // L722-724: floor.walkSound.at(x, y, random pitch 0.8..1.2, vol) —
        // Floor.java L38-40 defaults: none, liquid → stepWater @ 0.1.
        if (this.type.emitWalkSound && floor.isLiquid) {
          playSound('stepWater', this.x, this.y, 0.1, 0.8 + Math.random() * 0.4);
        }
      }
    }

    this.updateDrowning();

    // W21-B2: Java UnitComp.update L751-754 — die on unsupported environment
    // (Units.unitEnvDeath L58-64: dead + Fx.unitEnvKill + deferred destroy).
    // NOTE the vanilla double count-decrement quirk: L753 decrements here AND
    // remove() decrements again when the deferred destroy lands — Teams
    // updateCount clamps at 0 (Teams.java L428-435), replicated verbatim.
    if (!this.type.supportsEnv(state.rules.env) && !this.dead) {
      this.dead = true; // Units.unitEnvDeath L61
      Fx.unitEnvKill.at(this.x, this.y); // L62
      Time.run(0, () => { if (this.added) this.destroy(); }); // L63: post(unitDestroy)
      this.team.data().updateCount(this.type, -1); // UnitComp L753
    }

    // W21-B2: Java UnitComp.update L741-748 — engine loop + movement sounds
    // (control.sound.loop; the port retriggers per frame — arc Sound checkFrame
    // intensifies the same voice instead of stacking, see audio.ts L303-311).
    playSound(this.type.loopSound, this.x, this.y, this.type.loopSoundVolume, 1);
    if (this.type.moveSound !== 'none') {
      const progress = Math.min(Math.max(this.vel.len() / this.type.speed, 0), 1);
      const pitch = this.type.moveSoundPitchMin +
        (this.type.moveSoundPitchMax - this.type.moveSoundPitchMin) * progress;
      playSound(this.type.moveSound, this.x, this.y, this.type.moveSoundVolume * progress, pitch);
    }

    // Java UnitComp.update L756-758: ability behaviors (vela shields, corvus
    // repair, ...). Bodies are stubs in content/units.ts until the abilities
    // wave — the loop + per-unit copies are the UnitComp side.
    for (const a of this.abilities) {
      a.update(this);
    }

    // Java UnitComp.update L770: drag for the NEXT physics frame.
    const floorDrag = this.isGrounded() ? (this.floorOn().dragMultiplier ?? 1) : 1;
    this.drag = this.type.drag * floorDrag * this.dragMultiplier * state.rules.dragMultiplier;

    // W21-B2: Java UnitComp.update L772-780 — apply knockback based on spawns:
    // non-wave-team units inside a spawn zone are pushed out (relativeSize =
    // dropZoneRadius + hitSize/2 + 1; push length 0.1+1-dst/relativeSize,
    // scaled 0.45*delta). WaveSpawner.getSpawns = the wave spawn tiles.
    if (this.team !== state.rules.waveTeam && state.hasSpawns() && this.hittable()) {
      const relativeSize = state.rules.dropZoneRadius + this.hitSize / 2 + 1;
      for (const spawn of waves.getSpawns()) {
        if (this.within(spawn.worldx(), spawn.worldy(), relativeSize)) {
          const dx = this.x - spawn.worldx();
          const dy = this.y - spawn.worldy();
          const d = Math.sqrt(dx * dx + dy * dy);
          // Vec2.setLength on a zero vector stays zero (Vec2.java L304-307)
          if (d > 0) {
            const len = 0.1 + 1 - d / relativeSize;
            this.vel.x += (dx / d) * len * 0.45 * Time.delta;
            this.vel.y += (dy / d) * len * 0.45 * Time.delta;
          }
        }
      }
    }

    // simulate falling down (Java UnitComp.update L783-810)
    if (this.dead || this.health <= 0) {
      // less drag when dead
      this.drag = 0.01;

      // standard fall smoke (Tmp.v1.rnd(range(hitSize)): random direction,
      // random signed length)
      if (chanceDelta(0.1)) {
        const a = Math.random() * 360;
        const len = rangeRand(this.hitSize);
        fxByName(this.type.fallEffect)?.at(
          this.x + Angles2.trnsx(a, len),
          this.y + Angles2.trnsy(a, len),
        );
      }

      // thruster fall trail
      if (chanceDelta(0.2)) {
        const offset = this.type.engineOffset / 2 + (this.type.engineOffset / 2) * this.elevation;
        const range = rangeRand(this.type.engineSize);
        fxByName(this.type.fallEngineEffect)?.at(
          this.x + Angles2.trnsx(this.rotation + 180, offset) + rangeRand(range),
          this.y + Angles2.trnsy(this.rotation + 180, offset) + rangeRand(range),
          Math.random(),
        );
      }

      // move down
      this.elevation -= this.type.fallSpeed * Time.delta;

      if (this.isGrounded() || this.health <= -this.maxHealth * this.type.wreckHealthMultiplier) {
        // Java Call.unitDestroy → Units.unitDestroy → destroy()
        this.destroy();
        return;
      }
    }

    // Java UnitComp.update L812-836 — the tile queries reuse the tile/floor
    // captured at the top of this tail (L704-705).
    if (tile != null && this.isGrounded() && !this.type.hovering) {
      // apply floor damage (Java UnitComp.update L822-825)
      if ((floor.damageTaken ?? 0) > 0) {
        this.damageContinuous(floor.damageTaken!);
      }
    }

    // kill entities on tiles that are solid to them (Java L828-836): boost
    // away if possible (a canBoost unit overlapped by a new wall lifts off),
    // otherwise die.
    if (tile != null && !this.canPassOn()) {
      if (this.type.canBoost) {
        this.elevation = 1;
      } else {
        this.kill();
      }
    }
  }

  /** Java VelComp.update + UnitComp drag field (see updateUnitCompTail). */
  updatePhysics(): void {
    const px = this.x, py = this.y;
    this.move(this.vel.x * Time.delta, this.vel.y * Time.delta);
    if (px === this.x) this.vel.x = 0;
    if (py === this.y) this.vel.y = 0;
    this.vel.scl(Math.max(1 - this.drag * Time.delta, 0));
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

    let left = 0, bot = 0;
    let right = world.unitWidth();
    let top = world.unitHeight();
    // Java UnitComp.java L662-667: hidden map rules clamp non-AI teams to
    // the limited map area (W12-A7c D4 — the player could walk into the
    // pitch-black out-of-area region).
    if (state.rules.limitMapArea && !this.team.isAI()) {
      bot = state.rules.limitY * Vars.tilesize;
      left = state.rules.limitX * Vars.tilesize;
      top = state.rules.limitHeight * Vars.tilesize + bot;
      right = state.rules.limitWidth * Vars.tilesize + left;
    }

    // repel unit out of bounds (Java UnitComp L673-677; /warpDst binds to the
    // WHOLE subtraction — (x - (right - tilesize)) / warpDst)
    let dx = 0, dy = 0;
    if (this.x < left) dx += -(this.x - left) / warpDst;
    if (this.y < bot) dy += -(this.y - bot) / warpDst;
    if (this.x > right - Vars.tilesize) dx -= (this.x - (right - Vars.tilesize)) / warpDst;
    if (this.y > top - Vars.tilesize) dy -= (this.y - (top - Vars.tilesize)) / warpDst;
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

  // -- save serialization (generated Unit.write/read — entity IO wave) --------
  // Java's generated entity IO writes a short REVISION, then every
  // non-transient field of the merged components in ALPHABETICAL order
  // (annotations/entity/EntityIO.java sorts field specs by name), using the
  // TypeIO writer for class-typed fields. This is the plain-Unitc revision-9
  // field set — the base entity every Unitc-only unit type (flare, zenith, …)
  // shares on desktop v159.7. Serialized by io/entityio.ts (classId 254).

  /** Entity revision this write() emits (plain-Unitc entity rev 9, v159.7). */
  static readonly saveRevision = 9;

  /** Java generated Unit.write — rev-9 field order, TypeIO writer semantics. */
  write(write: Writes): void {
    write.s(Unit.saveRevision);

    // abilities: TypeIO.writeAbilities (TypeIO.java L332-337) — byte length +
    // ONE float (a.data) per ability
    write.b(this.abilities.length);
    for (const a of this.abilities) {
      write.f((a as unknown as { data?: number }).data ?? 0);
    }

    // aimX / aimY: @NoSerialize (WeaponsComp) — skipped, like Java

    // controller: TypeIO.writeController — only the TYPE is written, never the
    // AI state ("no real unit controller state is written"); afterRead
    // rebuilds the default controller (resetController)
    const player = this.player as { id: number } | null;
    if (player != null) {
      write.b(0); // player
      write.i(player.id);
    } else {
      write.b(2); // generic AI — resetController maps back to 'ai'/'attack'
    }

    write.f(this.elevation);
    write.d(this.flag);
    write.f(this.health);
    write.bool(this.isShooting);

    // mineTile: TypeIO.writeTile — packed pos, Point2.pack(-1, -1) = -1 = none
    write.i(this.mineTile == null ? -1 : this.mineTile.pos());

    // mounts: TypeIO.writeMounts — byte length + (state byte, aimX, aimY)*
    write.b(this.mounts.length);
    for (const mount of this.mounts) {
      write.b((mount.shoot ? 1 : 0) | (mount.rotate ? 2 : 0));
      write.f(mount.aimX);
      write.f(mount.aimY);
    }

    // plans: Queue<BuildPlan> — build plans are not implemented (always empty)
    write.i(0);

    write.f(this.rotation);
    write.f(this.shield);
    write.bool(this.spawnedByCore);

    // stack: TypeIO.writeItems — writeItem (short id) + int amount
    write.s(this.stack.item == null ? -1 : this.stack.item.id);
    write.i(this.stack.amount);

    // statuses: Seq<StatusEntry> — int size + TypeIO.writeStatus per entry
    write.i(this.statuses.length);
    for (const entry of this.statuses) writeStatusEntry(write, entry);

    // team: TypeIO.writeTeam — byte id
    write.b(this.team.id);

    // type: Content (UnitType) — short id
    write.s(this.type.id);

    // updateBuilding: BuilderComp — no build state in this port, Java default
    write.bool(true);

    // vel: Vec2 (TypeIO.writeVec2 — never null)
    write.f(this.vel.x);
    write.f(this.vel.y);

    write.f(this.x);
    write.f(this.y);
  }

  /** Java generated Unit.read + the EntityComp.read → UnitComp.afterRead tail. */
  read(read: Reads): void {
    const rev = read.s();
    if (rev !== Unit.saveRevision) {
      throw new Error(`Unknown unit revision ${rev} (expected ${Unit.saveRevision})`);
    }

    // abilities (TypeIO.readAbilities L315-329): count byte + one data float
    // per ability; the real ability instances are re-created from the type by
    // setType() below (data floats carry no behavior yet — Ability.update is
    // still a stub), so they are consumed + discarded like Java's
    // EmptyDataAbility placeholders would be.
    const abilityCount = read.b();
    for (let i = 0; i < abilityCount; i++) read.f();

    // controller (TypeIO.readController subset — the port only writes types 0/2)
    const controllerType = read.b();
    if (controllerType === 0) {
      const playerId = read.i();
      if (Vars.player.id === playerId) {
        this.player = Vars.player;
        Vars.player.unit = this; // controller.unit(self())
      }
    } else if (controllerType !== 2) {
      throw new Error(`Unsupported unit controller type ${controllerType} in save`);
    }

    this.elevation = read.f();
    this.flag = read.d();
    this.health = read.f();
    this.isShooting = read.bool();

    // mineTile (TypeIO.readTile)
    const tilePos = read.i();
    this.mineTile = tilePos === -1 ? null : world.tile(tilePos);

    // mounts (TypeIO.readMounts — data lands only on existing mounts; a fresh
    // desktop entity has none, so it is consumed + discarded, and setType()
    // below re-creates the real mounts — same behavior)
    const mountCount = read.b();
    for (let i = 0; i < mountCount; i++) {
      const mstate = read.b();
      const ax = read.f();
      const ay = read.f();
      if (i < this.mounts.length) {
        const mount = this.mounts[i];
        mount.shoot = (mstate & 1) !== 0;
        mount.rotate = (mstate & 2) !== 0;
        mount.aimX = ax;
        mount.aimY = ay;
      }
    }

    // plans (TypeIO.readPlansQueue) — the port never writes any
    const planCount = read.i();
    if (planCount !== 0) throw new Error(`Unexpected ${planCount} build plans in unit save`);

    this.rotation = read.f();
    this.shield = read.f();
    this.spawnedByCore = read.bool();

    // stack (TypeIO.readItems)
    const itemId = read.s();
    const amount = read.i();
    if (itemId !== -1) {
      const item = content.get<Item>(ContentType.item, itemId);
      if (item != null) this.stack.item = item;
    }
    this.stack.amount = amount;

    // statuses
    const statusCount = read.i();
    this.statuses.length = 0;
    for (let i = 0; i < statusCount; i++) {
      this.statuses.push(readStatusEntry(read));
    }

    this.team = Team.get(read.b());

    const typeId = read.s();
    const type = content.get<UnitType>(ContentType.unit, typeId);
    if (type == null) throw new Error(`Unknown unit type id ${typeId} in save`);
    this.type = type;

    read.bool(); // updateBuilding (no build state in this port)

    this.vel.x = read.f();
    this.vel.y = read.f();
    this.x = read.f();
    this.y = read.f();

    // UnitComp.afterRead: re-derive the type stats. Java setType() keeps the
    // loaded elevation; this port's resets it — restore. (maxHealth/armor/
    // hitSize/mounts come from setType, like Java — HealthComp.maxHealth is
    // transient on desktop too.)
    const elevation = this.elevation;
    this.setType(this.type);
    this.elevation = elevation;
    this.dead = false; // HealthComp.dead is transient

    // Java UnitComp.afterRead L577-584: re-create the type's default
    // controller after load (no controller state is persisted — only the
    // player/AI controller TYPE, which resetController maps back to a state).
    this.resetController();
  }

  toString(): string {
    return `Unit#${this.id}:${this.type.name} (${this.x}, ${this.y})`;
  }
}

function isUnitTarget(t: Unit | Building): t is Unit {
  return (t as Unit).mounts !== undefined;
}
