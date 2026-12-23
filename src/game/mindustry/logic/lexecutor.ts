/**
 * MLOG logic processor — VM executor, all instructions and statements.
 * Semantic port of Mindustry v159.7:
 *   - mindustry/logic/LExecutor.java (all 52 LInstruction classes + executor loop + runLogicScript)
 *   - mindustry/logic/LStatements.java (all 53 LStatement classes)
 *   - mindustry/logic/LStatement.java (base class, minus scene UI)
 *   - generated LogicIO.java (statement read/write by keyword + ordered fields)
 *   - mindustry/ai/types/LogicAI.java (fields used by unit instructions)
 *   - arc.util.Interval (radar retarget timer)
 *   - mindustry/world/blocks/logic/LogicBlock.java update loop semantics (run())
 *
 * Statement field order per class mirrors the Java field declaration order exactly (the order the
 * generated LogicIO uses, and thus what mlog text round-trips through).
 */
import { LAssembler } from './lparser';
import {
  Align, BlockFlag, BuildingLike, BlockLike, ConditionOp, ContentLike, ContentType, CutsceneAction,
  DCommand, DisplayBuildLike, DisplayCmd, EffectEntryLike, FetchType, GraphicsType, GraphicsTypeE,
  ItemLike, LAccess, LAccessE, LLocate, LMarkerControl, LMarkerControlE, LiquidLike, LogicEnv,
  LogicOp, LogicRule, LongSeq, LUnitControl, LUnitControlE, LVar, MessageBuildLike, MessageType,
  Named, ObjectiveMarkerLike, QueryShape, QueryType, RadarSort, RadarSortE, RadarTarget, RadarTargetE,
  Settable, StatusEffectLike, StringBuilder, TeamLike, TeamcLike, TileLayer, TileLike, UnitLike,
  UnitTypeLike, WeatherLike, blockFlagValueOf, canParseInt, colorFromDouble, conditionOpValueOf,
  cutsceneActionValueOf, defaultLogicEnv, derelictTeam, doubleBitsLo, fetchTypeValueOf,
  graphicsTypeOrdinal, graphicsTypeValueOf, isBuilding, isContent, isLReadable, isLWritable,
  isRanged, isSenseable, isTeamc, isUnit, isWeather, lAccessValueOf, lLocateValueOf,
  lMarkerControlValueOf, logicOpValueOf, logicRuleValueOf, logicVars, lUnitControlValueOf,
  messageTypeValueOf, noSensed, noneSound, packDraw, packSignDraw, printObj, queryShapeValueOf,
  queryTypeValueOf, radarSortValueOf, radarTargetValueOf, rangeOf, tileLayerValueOf, toDoubleBitsf,
} from './logic';

//region ------------------------------------------------------------------ module env binding

/** Current global logic environment (set by the world wave; defaults are no-ops). */
let currentEnv: LogicEnv = defaultLogicEnv();
export function setLogicEnv(env: LogicEnv): void {
  currentEnv = env;
}
export function getLogicEnv(): LogicEnv {
  return currentEnv;
}

//endregion

//region ------------------------------------------------------------------ constants

/** Vars.buildingRange. */
export const buildingRange = 220;
/** Vars.logicItemTransferRange. */
export const logicItemTransferRange = 45;
/** LogicAI.transferDelay — minimum delay between item transfers. */
export const transferDelay = 60 * 1.5;
/** LogicAI.logicControlTimeout — time after which a unit resets its controller. */
export const logicControlTimeout = 60 * 10;
/** WeatherState.fadeTime. */
export const weatherFadeTime = 60 * 4;
/** MessageBlock.maxTextLength default. */
export const defaultMaxTextLength = 400;

/** Point2.pack — x in high 16 bits, y in low 16 bits. */
export function point2Pack(x: number, y: number): number {
  return (((x << 16) | (y & 0xffff)) | 0);
}

//endregion

//region ------------------------------------------------------------------ Interval (arc.util.Interval)

/** Timer keyed on the environment's global time (ticks). */
class Interval {
  private times: number[];

  constructor(capacity = 1) {
    this.times = new Array(capacity).fill(0);
  }

  /** Interval.get(id, seconds) — returns true once per interval. */
  get(id: number, interval: number, time: number): boolean {
    if (id >= this.times.length) throw new Error(`Out of bounds! Max timer size is ${this.times.length}!`);
    const got = this.check(id, interval, time);
    if (got) this.times[id] = time;
    return got;
  }

  check(id: number, interval: number, time: number): boolean {
    return time - this.times[id] >= interval || time < this.times[id];
  }
}

//endregion

//region ------------------------------------------------------------------ LogicAI (fields used by instructions)

/** mindustry.ai.types.LogicAI — the subset the executor reads/writes. */
export class LogicAI {
  control: LUnitControlE = LUnitControl.idle;
  moveX = 0;
  moveY = 0;
  moveRad = 0;
  controlTimer = logicControlTimeout;
  targetTimer = 0;
  controller: BuildingLike | null = null;
  /** special cache for instructions to store data */
  execCache = new Map<unknown, unknown>();
  aimControl: LUnitControlE = LUnitControl.stop;
  boost = false;
  mainTarget: TeamcLike | null = null;
  shoot = false;
  posTarget = { x: 0, y: 0 };
  private radars = new Set<unknown>();

  /** Build plan the world wave reads (LogicAI.plan). */
  plan = new BuildPlanStub();

  readonly isLogicAI = true;

  isLogicControllable(): boolean {
    return true; // Unit.controller().isLogicControllable() — logic-controlled units are controllable
  }

  /** A radar retargets at most once per 40 ticks (radars set is cleared by the world each 40t). */
  checkTargetTimer(radar: unknown): boolean {
    const was = this.radars.has(radar);
    this.radars.add(radar);
    return !was;
  }
}

/** Minimal BuildPlan port (LogicAI.plan). */
export class BuildPlanStub {
  x = 0;
  y = 0;
  breaking = false;
  rotation = 0;
  block: BlockLike | null = null;
  config: unknown = null;
  progress = 0;
  initialized = false;
  stuck = false;
  tile(): TileLike | null {
    return null;
  }
  set(x: number, y: number, rotation: number, block: BlockLike): void {
    this.x = x;
    this.y = y;
    this.rotation = rotation;
    this.block = block;
  }
}

/** Duck-type: is this controller a LogicAI? */
export function isLogicAI(c: unknown): c is LogicAI {
  return c != null && (c as LogicAI).isLogicAI === true;
}

//endregion

//region ------------------------------------------------------------------ duck-type helpers

function isUnitType(o: unknown): o is UnitTypeLike {
  const t = o as UnitTypeLike | null | undefined;
  return t != null && typeof t.logicControllable === 'boolean' && typeof t.hitSize === 'number';
}

function isBlock(o: unknown): o is BlockLike {
  return isContent(o) && o.contentType === ContentType.block;
}

function isMessageBuild(o: unknown): o is MessageBuildLike {
  const m = o as MessageBuildLike | null | undefined;
  return isBuilding(o) && m != null && m.message != null && typeof m.message.setLength === 'function';
}

function isDisplayBuild(o: unknown): o is DisplayBuildLike {
  const d = o as DisplayBuildLike | null | undefined;
  return isBuilding(o) && d != null && d.rootDisplay != null && typeof d.flushCommands === 'function';
}

function isPayloadc(o: unknown): o is { hasPayload(): boolean; canPickup(u: UnitLike): boolean; canPickupPayload(p: unknown): boolean } {
  const p = o as { hasPayload?: unknown } | null | undefined;
  return p != null && typeof p.hasPayload === 'function';
}

function isSettable(o: unknown): o is Settable {
  const s = o as Settable | null | undefined;
  return s != null && typeof s.setProp === 'function';
}

function isItem(o: unknown): o is ItemLike {
  return isContent(o) && o.contentType === ContentType.item;
}

/** BlockUnitc check: player-controlled building unit exposes tile(). */
function blockUnitTile(u: unknown): BuildingLike | null {
  const b = u as { tile?: () => BuildingLike } | null | undefined;
  return b != null && typeof b.tile === 'function' ? b.tile() : null;
}

function isLAccessE(o: unknown): o is LAccessE {
  const a = o as LAccessE | null | undefined;
  return a != null && a.params != null && typeof a.name === 'string' && lAccessValueOf(a.name) === a;
}

/** LAccess identity by name (avoids importing every constant here). */
function laccess(name: string): LAccessE {
  return lAccessValueOf(name) as LAccessE;
}

//endregion

//region ------------------------------------------------------------------ LInstruction

/** mindustry.logic.LExecutor.LInstruction. */
export interface LInstruction {
  run(exec: LExecutor): void;
}

//endregion

//region ------------------------------------------------------------------ instructions

/** Binds the processor to a unit based on some filters. */
export class UnitBindI implements LInstruction {
  constructor(public type: LVar | null = null) {}

  run(exec: LExecutor): void {
    const env = exec.env;
    if (!exec.privileged && !env.state.rules.logicUnitControl) return;

    if (exec.binds == null) exec.binds = new Map();

    const typeObj = this.type?.obj();

    // binding to `null` was previously possible, but was too powerful and exploitable
    if (isUnitType(typeObj) && typeObj.logicControllable) {
      const seq = env.units.data(exec.team)?.unitCache(typeObj) ?? null;

      if (seq != null && seq.length > 0) {
        const cur = (exec.binds.get(typeObj.id) ?? 0) % seq.length;
        if (cur < seq.length) {
          // bind to the next unit
          exec.unit?.setconst(seq[cur]);
        }
        exec.binds.set(typeObj.id, cur + 1);
      } else {
        // no units of this type found
        exec.unit?.setconst(null);
      }
    } else if (isUnit(typeObj) && (typeObj.team === exec.team || exec.privileged) && typeObj.type.logicControllable) {
      // bind to specific unit object
      exec.unit?.setconst(typeObj);
    } else {
      exec.unit?.setconst(null);
    }
  }
}

/** Uses a unit to find something that may not be in its range. */
export class UnitLocateI implements LInstruction {
  locate: Named = LLocate.building;
  flag: Named = BlockFlag.core;
  constructor(
    locate: Named, flag: Named,
    public enemy: LVar | null = null, public ore: LVar | null = null,
    public outX: LVar | null = null, public outY: LVar | null = null,
    public outFound: LVar | null = null, public outBuild: LVar | null = null,
  ) {
    this.locate = locate;
    this.flag = flag;
  }

  run(exec: LExecutor): void {
    const env = exec.env;
    if (!exec.privileged && !env.state.rules.logicUnitControl) return;

    const unitObj = exec.unit?.obj();
    const ai = UnitControlI.checkLogicAI(exec, unitObj);

    if (isUnit(unitObj) && ai != null) {
      const unit = unitObj;
      ai.controlTimer = logicControlTimeout;

      let cache = ai.execCache.get(this) as LocateCache | undefined;
      if (!cache) {
        cache = new LocateCache();
        ai.execCache.set(this, cache);
      }

      if (ai.checkTargetTimer(this)) {
        let res: TileLike | null = null;
        let build = false;

        switch (this.locate.name) {
          case 'ore': {
            const ore = this.ore?.obj();
            if (isItem(ore)) {
              res = env.units.findClosestOre(unit, ore);
            }
            break;
          }
          case 'building': {
            const buildings = this.enemy?.bool()
              ? env.units.getEnemyBuildings(unit.team, this.flag)
              : env.units.getFlaggedBuildings(unit.team, this.flag);
            const b = findClosest(unit.x, unit.y, buildings);
            res = b == null ? null : b.tile ?? null;
            build = true;
            break;
          }
          case 'spawn': {
            res = findClosest(unit.x, unit.y, env.units.getSpawns());
            break;
          }
          case 'damaged': {
            const b = env.units.findDamagedTile(unit.team, unit.x, unit.y);
            res = b == null ? null : b.tile ?? null;
            build = true;
            break;
          }
        }

        if (res != null && (!build || res.build != null)) {
          cache.found = true;
          // set result if found
          const bx = build && res.build != null ? res.build.x : res.worldx();
          const by = build && res.build != null ? res.build.y : res.worldy();
          cache.x = env.world.conv(bx);
          cache.y = env.world.conv(by);
          this.outX?.setnum(cache.x);
          this.outY?.setnum(cache.y);
          this.outFound?.setnum(1);
        } else {
          cache.found = false;
          this.outFound?.setnum(0);
        }

        if (res != null && res.build != null &&
          (unit.within(res.build.x, res.build.y, Math.max(unit.range(), buildingRange)) || res.build.team === exec.team)) {
          cache.build = res.build;
          this.outBuild?.setobj(res.build);
        } else {
          this.outBuild?.setobj(null);
        }
      } else {
        this.outBuild?.setobj(cache.build);
        this.outFound?.setbool(cache.found);
        this.outX?.setnum(cache.x);
        this.outY?.setnum(cache.y);
      }
    } else {
      this.outFound?.setbool(false);
    }
  }
}

class LocateCache {
  x = 0;
  y = 0;
  found = false;
  build: BuildingLike | null = null;
}

/** Geometry.findClosest. */
function findClosest<T extends { x: number; y: number }>(x: number, y: number, list: T[]): T | null {
  let closest: T | null = null;
  let cdist = 0;
  for (const t of list) {
    const dx = t.x - x, dy = t.y - y;
    const dst = dx * dx + dy * dy;
    if (closest == null || dst < cdist) {
      closest = t;
      cdist = dst;
    }
  }
  return closest;
}

/** Controls the unit based on some parameters. */
export class UnitControlI implements LInstruction {
  type: LUnitControlE = LUnitControl.move;
  constructor(
    type: LUnitControlE,
    public p1: LVar | null = null, public p2: LVar | null = null, public p3: LVar | null = null,
    public p4: LVar | null = null, public p5: LVar | null = null,
  ) {
    this.type = type;
  }

  /** Checks if a unit is valid for logic AI control, and returns the controller.
   *
   * Java v160.8 LExecutor.java L322-341 — three-arg checkLogicAI(exec, unitObj, control):
   * when the unit's controller is not a LogicAI yet and control == false, returns null
   * instead of installing one (callers: ucontrol unbind/within pass false, L348). */
  static checkLogicAI(exec: LExecutor, unitObj: unknown, control = true): LogicAI | null {
    // Java: unit.controller().isLogicControllable() — the units wave exposes the controller()
    // API; units whose controller is not (yet) a controller object cannot be logic-driven.
    if (isUnit(unitObj) && unitObj.isValid() && exec.unit?.obj() === unitObj &&
      (unitObj.team === exec.team || exec.privileged) &&
      typeof unitObj.controller === 'function' && unitObj.controller().isLogicControllable()) {
      const cur = unitObj.controller();
      if (isLogicAI(cur)) {
        cur.controller = exec.thisv?.building() ?? null;
        return cur;
      } else if (control) {
        const la = new LogicAI();
        la.controller = exec.thisv?.building() ?? null;

        unitObj.controller(la);
        // clear old state
        unitObj.mineTile = null;
        unitObj.clearBuilding();

        return la;
      }
    }
    return null;
  }

  run(exec: LExecutor): void {
    const env = exec.env;
    if (!exec.privileged && !env.state.rules.logicUnitControl) return;

    const unitObj = exec.unit?.obj();
    // Java L348: unbind/within never take over the controller (control=false →
    // checkLogicAI may return null but the instruction still runs, L352).
    const control = this.type !== LUnitControl.unbind && this.type !== LUnitControl.within;
    const ai = UnitControlI.checkLogicAI(exec, unitObj, control);

    // only control standard AI units (Java L352: ai != null || !control)
    if (isUnit(unitObj) && (ai != null || !control)) {
      const unit = unitObj;
      const pay = unit as unknown as { hasPayload?(): boolean; canPickup?(u: UnitLike): boolean; canPickupPayload?(p: unknown): boolean };
      // Java L353: controlTimer refreshes for ANY controller-holding path,
      // including unbind/within on an already-bound unit.
      if (ai != null) ai.controlTimer = logicControlTimeout;
      const x1 = env.world.unconv(this.p1?.numf() ?? 0);
      const y1 = env.world.unconv(this.p2?.numf() ?? 0);
      const d1 = env.world.unconv(this.p3?.numf() ?? 0);

      if (!control) {
        // unbind / within run WITHOUT installing a controller (Java L348):
        // within always writes p4; unbind resets only an installed LogicAI
        // (Java L374-378 `unit.controller() instanceof LogicAI`).
        if (this.type === LUnitControl.unbind) {
          if (isLogicAI(typeof unit.controller === 'function' ? unit.controller() : null)) {
            unit.resetController();
          }
        } else {
          this.p4?.setnum(unit.within(x1, y1, d1) ? 1 : 0);
        }
        return;
      }

      // control=true: the Java L352 gate `ai != null || !control` reduces to
      // ai != null — checkLogicAI installed (or found) one above.
      if (ai == null) return;

      switch (this.type.name) {
        case 'idle':
        case 'autoPathfind': {
          ai.control = this.type;
          break;
        }
        case 'move':
        case 'stop':
        case 'approach':
        case 'pathfind': {
          ai.control = this.type;
          ai.moveX = x1;
          ai.moveY = y1;
          if (this.type === LUnitControl.approach) {
            ai.moveRad = d1;
          }

          // stop mining/building
          if (this.type === LUnitControl.stop) {
            unit.mineTile = null;
            unit.clearBuilding();
          }
          break;
        }
        case 'target': {
          ai.posTarget.x = x1;
          ai.posTarget.y = y1;
          ai.aimControl = this.type;
          ai.mainTarget = null;
          ai.shoot = this.p3?.bool() ?? false;
          break;
        }
        case 'targetp': {
          ai.aimControl = this.type;
          const o = this.p1?.obj();
          ai.mainTarget = isTeamc(o) ? o : null;
          ai.shoot = this.p2?.bool() ?? false;
          break;
        }
        case 'boost': {
          ai.boost = this.p1?.bool() ?? false;
          break;
        }
        case 'flag': {
          unit.flag = this.p1?.num() ?? 0;
          break;
        }
        case 'mine': {
          const tile = env.world.tileWorld(x1, y1);
          if (unit.canMine()) {
            unit.mineTile = unit.validMine(tile) ? tile : null;
          }
          break;
        }
        case 'payDrop': {
          if (!exec.timeoutDone(unit, transferDelay)) return;

          if (pay.hasPayload?.()) {
            env.call.payloadDropped(unit, unit.x, unit.y);
            exec.updateTimeout(unit);
          }
          break;
        }
        case 'payTake': {
          if (!exec.timeoutDone(unit, transferDelay)) return;

          // units
          if (this.p1?.bool()) {
            const result = env.units.closest(unit.team, unit.x, unit.y, unit.type.hitSize * 2, (u) =>
              u !== unit && u.isAI() && u.isGrounded() && (pay.canPickup?.(u) ?? false) &&
              u.within(unit.x, unit.y, u.hitSize + unit.hitSize * 1.2));

            if (result != null) {
              env.call.pickedUnitPayload(unit, result);
            }
          } else { // buildings
            const build = env.world.buildWorld(unit.x, unit.y);

            if (build != null && build.team === unit.team) {
              const current = build.getPayload?.() ?? null;
              if (current != null && (pay.canPickupPayload?.(current) ?? false)) {
                env.call.pickedBuildPayload(unit, build, false);
                // pick up whole building directly
              } else if (!build.block.buildHidden?.() && build.canPickup?.() && (pay.canPickup?.(build as unknown as UnitLike) ?? false)) {
                env.call.pickedBuildPayload(unit, build, true);
              }
            }
          }
          exec.updateTimeout(unit);
          break;
        }
        case 'payEnter': {
          const build = env.world.buildWorld(unit.x, unit.y);
          if (build != null && unit.team === build.team && build.canControlSelect?.(unit)) {
            env.call.unitBuildingControlSelect(unit, build);
          }
          break;
        }
        case 'build': {
          const blockObj = this.p3?.obj();
          if ((env.state.rules.logicUnitBuild || exec.privileged) && unit.canBuild() && isBlock(blockObj) &&
            blockObj.canBeBuilt?.() !== false &&
            ((blockObj.unlockedNow?.() ?? true) || (unit.team.isAI?.() ?? false))) {
            const block = blockObj;
            const x = env.world.toTile(x1 - (block.offset ?? 0) / env.world.tilesize);
            const y = env.world.toTile(y1 - (block.offset ?? 0) / env.world.tilesize);
            const rot = mod4(this.p4?.numi() ?? 0);

            // reset state of last request when necessary
            if (ai.plan.x !== x || ai.plan.y !== y || ai.plan.block !== block || unit.plans.length === 0) {
              ai.plan.progress = 0;
              ai.plan.initialized = false;
              ai.plan.stuck = false;
            }

            const conf = this.p5?.obj();
            ai.plan.set(x, y, rot, block);
            ai.plan.config = isContent(conf) ? conf : isBuilding(conf) ? conf : null;

            unit.clearBuilding();
            const tile = ai.plan.tile();

            if (tile != null && !(tile.block() === block && tile.build != null && tile.build.rotation === rot)) {
              unit.updateBuilding = true;
              unit.addBuild(ai.plan);
            }
          }
          break;
        }
        case 'deconstruct': {
          if ((env.state.rules.logicUnitDeconstruct || exec.privileged) && unit.canBuild()) {
            // reset state of last request when necessary
            if (ai.plan.x !== env.world.toTile(x1) || ai.plan.y !== env.world.toTile(y1) ||
              !ai.plan.breaking || unit.plans.length === 0) {
              ai.plan.progress = 0;
              ai.plan.initialized = false;
              ai.plan.stuck = false;
            }

            ai.plan.x = env.world.toTile(x1);
            ai.plan.y = env.world.toTile(y1);
            ai.plan.breaking = true;

            unit.clearBuilding();
            const tile = ai.plan.tile();

            if (tile != null && validBreak(unit.team, ai.plan.x, ai.plan.y, env)) {
              unit.updateBuilding = true;
              unit.addBuild(ai.plan);
            }
          }
          break;
        }
        case 'getBlock': {
          const range = Math.max(unit.range(), unit.type.buildRange);
          if (!unit.within(x1, y1, range)) {
            this.p3?.setobj(null);
            this.p4?.setobj(null);
            this.p5?.setobj(null);
          } else {
            const tile = env.world.tileWorld(x1, y1);
            if (tile == null) {
              this.p3?.setobj(null);
              this.p4?.setobj(null);
              this.p5?.setobj(null);
            } else {
              this.p3?.setobj(tile.block());
              this.p4?.setobj(tile.build != null ? tile.build : null);
              // Allows reading of ore tiles if they are present (overlay is not air) otherwise returns the floor
              this.p5?.setobj(tile.overlay() === env.airBlock ? tile.floor() : tile.overlay());
            }
          }
          break;
        }
        case 'itemDrop': {
          const to = this.p1?.obj();
          if (to !== env.airBlock && !exec.timeoutDone(unit, transferDelay)) return;

          // clear item when dropping to @air
          if (to === env.airBlock) {
            // only server-side; no need to call anything, as items are synced in snapshots
            if (!env.net.client()) {
              unit.clearItem();
            }
          } else {
            const build = this.p1?.building();
            const dropped = Math.min(unit.stack.amount, this.p2?.numi() ?? 0);
            if (build != null && build.team === unit.team && build.isValid() && build.allowDeposit?.() !== false &&
              dropped > 0 && unit.item() != null &&
              unit.within(build.x, build.y, logicItemTransferRange + build.block.size * env.world.tilesize / 2)) {
              const accepted = build.acceptStack?.(unit.item() as ItemLike, dropped, unit) ?? 0;
              if (accepted > 0) {
                env.call.transferItemTo(unit, unit.item() as ItemLike, accepted, unit.x, unit.y, build);
                exec.updateTimeout(unit);
              }
            }
          }
          break;
        }
        case 'itemTake': {
          if (!exec.timeoutDone(unit, transferDelay)) return;

          const build = this.p1?.building();
          const amount = this.p3?.numi() ?? 0;
          const item = this.p2?.obj();

          if (build != null && build.team === unit.team && build.isValid() && build.items != null &&
            isItem(item) && unit.item() != null &&
            unit.within(build.x, build.y, logicItemTransferRange + build.block.size * env.world.tilesize / 2)) {
            const taken = Math.min(build.items.get(item), Math.min(amount, unit.maxAccepted(item)));

            if (taken > 0) {
              env.call.takeItems(build, item, taken, unit);
              exec.updateTimeout(unit);
            }
          }
          break;
        }
        default:
          break;
      }
    }
  }
}

function mod4(v: number): number {
  return ((v % 4) + 4) % 4;
}

/** Build.validBreak port — delegated to the world (default: false without a world). */
let envValidBreak: (team: TeamLike, x: number, y: number, env: LogicEnv) => boolean = () => false;
/** Installs the world's Build.validBreak implementation (world wave). */
export function setValidBreakProvider(p: (team: TeamLike, x: number, y: number, env: LogicEnv) => boolean): void {
  envValidBreak = p;
}
function validBreak(team: TeamLike, x: number, y: number, env: LogicEnv): boolean {
  return envValidBreak(team, x, y, env);
}

/** Controls a building's state. */
export class ControlI implements LInstruction {
  type: LAccessE = LAccess.enabled;
  constructor(
    type: LAccessE,
    public target: LVar | null = null, public p1: LVar | null = null, public p2: LVar | null = null,
    public p3: LVar | null = null, public p4: LVar | null = null,
  ) {
    this.type = type;
  }

  run(exec: LExecutor): void {
    const obj = this.target?.obj();
    if (isBuilding(obj) && (exec.privileged || (exec.build != null && exec.build.validLink(obj)))) {
      const b = obj;

      if (this.type.name === 'enabled') {
        if (this.p1?.bool()) {
          b.noSleep();
        } else {
          // Java: b.lastDisabler = exec.build (the processor Building itself). Our exec.build is
          // a view object, so resolve the real processor from @this when it is a building.
          const disabler = exec.thisv != null && exec.thisv.isobj && isBuilding(exec.thisv.objval)
            ? exec.thisv.objval
            : (exec.build as unknown as BuildingLike | null);
          b.lastDisabler = disabler ?? null;
        }
      }

      if (this.type.isObj && this.p1?.isobj) {
        b.control(this.type, this.p1.obj() as unknown, this.p2?.num() ?? 0, this.p3?.num() ?? 0, this.p4?.num() ?? 0);
      } else {
        b.control(this.type, this.p1?.num() ?? 0, this.p2?.num() ?? 0, this.p3?.num() ?? 0, this.p4?.num() ?? 0);
      }
    }
  }
}

export class GetLinkI implements LInstruction {
  constructor(public output: LVar | null = null, public index: LVar | null = null) {}

  run(exec: LExecutor): void {
    const address = this.index?.numi() ?? 0;
    this.output?.setobj(address >= 0 && address < exec.links.length ? exec.links[address] : null);
  }
}

export class ReadI implements LInstruction {
  constructor(public target: LVar | null = null, public position: LVar | null = null, public output: LVar | null = null) {}

  run(_exec: LExecutor): void {
    const targetObj = this.target?.obj();
    if (isLReadable(targetObj)) {
      if (!targetObj.readable(_exec)) {
        this.output?.setobj(null);
        return;
      }
      targetObj.read(this.position as LVar, this.output as LVar);
    } else {
      const address = this.position?.numi() ?? 0;
      if (typeof targetObj === 'string') {
        this.output?.setnum(address < 0 || address >= targetObj.length ? NaN : targetObj.charCodeAt(address));
      } else if (Array.isArray(targetObj)) {
        this.output?.setobj(address < 0 || address >= targetObj.length ? null : targetObj[address]);
      } else {
        this.output?.setobj(null);
      }
    }
  }
}

export class WriteI implements LInstruction {
  constructor(public target: LVar | null = null, public position: LVar | null = null, public value: LVar | null = null) {}

  run(exec: LExecutor): void {
    const targetObj = this.target?.obj();
    if (isLWritable(targetObj)) {
      if (!targetObj.writable(exec)) return;
      targetObj.write(this.position as LVar, this.value as LVar);
    }
  }
}

export class SenseI implements LInstruction {
  constructor(public from: LVar | null = null, public to: LVar | null = null, public type: LVar | null = null) {}

  run(_exec: LExecutor): void {
    const target = this.from?.obj();
    const sense = this.type?.obj();

    if (target == null && sense === laccess('dead')) {
      this.to?.setnum(1);
      return;
    }

    // note that remote units/buildings can be sensed as well
    if (isSenseable(target)) {
      if (isContent(sense)) {
        this.to?.setnum(target.senseContent ? target.senseContent(sense) : 0);
      } else if (isLAccessE(sense)) {
        const objOut = target.senseObject ? target.senseObject(sense) : noSensed;

        if (objOut === noSensed) {
          // numeric output
          this.to?.setnum(target.sense(sense));
        } else {
          // object output
          this.to?.setobj(objOut);
        }
      }
    } else {
      if (sense === laccess('size') || sense === laccess('bufferSize')) {
        if (typeof target === 'string') {
          this.to?.setnum(target.length);
          return;
        } else if (Array.isArray(target)) {
          this.to?.setnum(target.length);
          return;
        }
      }

      this.to?.setobj(null);
    }
  }
}

export class RadarI implements LInstruction {
  target1: RadarTargetE = RadarTarget.enemy;
  target2: RadarTargetE = RadarTarget.any;
  target3: RadarTargetE = RadarTarget.any;
  sort: RadarSortE = RadarSort.distance;

  // radar instructions cache their output and only change it at fixed intervals (lag prevention)
  lastTarget: UnitLike | null = null;
  lastSourceBuild: unknown = null;
  timer = new Interval();

  private bestValue = 0;
  private best: UnitLike | null = null;

  constructor(
    target1: RadarTargetE, target2: RadarTargetE, target3: RadarTargetE, sort: RadarSortE,
    public radar: LVar | null = null, public sortOrder: LVar | null = null, public output: LVar | null = null,
  ) {
    this.target1 = target1;
    this.target2 = target2;
    this.target3 = target3;
    this.sort = sort;
  }

  run(exec: LExecutor): void {
    const env = exec.env;
    const base = this.radar?.obj();

    const sortDir = this.sortOrder?.bool() ? 1 : -1;
    let ai: LogicAI | null = null;

    if (isRanged(base) && (exec.privileged || base.team === exec.team) &&
      ((isBuilding(base) && (!(base.block.privileged ?? false) || exec.privileged)) ||
        (ai = UnitControlI.checkLogicAI(exec, base)) != null)) { // must be a building or a controllable unit
      const range = rangeOf(base) ?? 0;

      let targeted: UnitLike | null;

      // timers update on a fixed 30 tick interval; units use a per-controller timer
      if ((isBuilding(base) && (this.timer.get(0, 30, env.time.time) || this.lastSourceBuild !== base)) ||
        (ai != null && ai.checkTargetTimer(this))) {
        // if any of the targets involve enemies
        const enemies = this.target1 === RadarTarget.enemy || this.target2 === RadarTarget.enemy || this.target3 === RadarTarget.enemy;
        const allies = this.target1 === RadarTarget.ally || this.target2 === RadarTarget.ally || this.target3 === RadarTarget.ally;

        this.best = null;
        this.bestValue = 0;

        if (enemies) {
          const data = env.units.present();
          for (let i = 0; i < data.length; i++) {
            if (data[i].team !== base.team) {
              this.find(env, base, range, sortDir, data[i].team);
            }
          }
        } else if (!allies) {
          const data = env.units.present();
          for (let i = 0; i < data.length; i++) {
            this.find(env, base, range, sortDir, data[i].team);
          }
        } else {
          this.find(env, base, range, sortDir, base.team);
        }

        if (ai != null) {
          ai.execCache.set(this, this.best);
        }

        this.lastSourceBuild = base;
        this.lastTarget = targeted = this.best;
      } else {
        if (ai != null) {
          targeted = (ai.execCache.get(this) as UnitLike | undefined) ?? null;
        } else {
          targeted = this.lastTarget;
        }
      }

      this.output?.setobj(targeted);
    } else {
      this.output?.setobj(null);
    }
  }

  private find(env: LogicEnv, b: { x: number; y: number; team: TeamLike }, range: number, sortDir: number, team: TeamLike): void {
    const nearby = env.units.nearby(team, b.x, b.y, range);
    for (const u of nearby) {
      if (!u.within(b.x, b.y, range) || !u.targetable(team) || b === u) continue;

      const valid =
        this.target1.func(b.team, u) &&
        this.target2.func(b.team, u) &&
        this.target3.func(b.team, u);

      if (!valid) continue;

      const val = this.sort.func(b, u) * sortDir;
      if (val > this.bestValue || this.best == null) {
        this.bestValue = val;
        this.best = u;
      }
    }
  }
}

export class SetI implements LInstruction {
  constructor(public from: LVar | null = null, public to: LVar | null = null) {}

  run(_exec: LExecutor): void {
    if (this.to && !this.to.constant) this.to.set(this.from as LVar);
  }
}

export class OpI implements LInstruction {
  op: LogicOp = LogicOp.add;
  constructor(op: LogicOp, public a: LVar | null = null, public b: LVar | null = null, public dest: LVar | null = null) {
    this.op = op;
  }

  run(_exec: LExecutor): void {
    const a = this.a as LVar, b = this.b as LVar, dest = this.dest;
    if (!a || !b || !dest) return;
    if (this.op === LogicOp.strictEqual) {
      dest.setnum(a.isobj === b.isobj &&
        ((a.isobj && eqObj(a.objval, b.objval)) || (!a.isobj && a.numval === b.numval)) ? 1 : 0);
    } else if (this.op.unary) {
      dest.setnum(this.op.function1?.(a.num()) ?? 0);
    } else {
      if (this.op.objFunction2 != null && a.isobj && b.isobj) {
        // use object function if both are objects
        dest.setnum(this.op.objFunction2(a.obj(), b.obj()));
      } else {
        // otherwise use the numeric function
        dest.setnum(this.op.function2?.(a.num(), b.num()) ?? 0);
      }
    }
  }
}

function eqObj(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  return false;
}

export class SelectI implements LInstruction {
  op: ConditionOp = ConditionOp.notEqual;
  constructor(
    op: ConditionOp, public result: LVar | null = null, public comp0: LVar | null = null,
    public comp1: LVar | null = null, public a: LVar | null = null, public b: LVar | null = null,
  ) {
    this.op = op;
  }

  run(_exec: LExecutor): void {
    if (!this.result || this.result.constant) return;
    this.result.set(this.op.test(this.comp0 as LVar, this.comp1 as LVar) ? (this.a as LVar) : (this.b as LVar));
  }
}

export class EndI implements LInstruction {
  run(exec: LExecutor): void {
    if (!exec.counter) return;
    exec.counter.numval = exec.instructions.length;
  }
}

export class NoopI implements LInstruction {
  run(_exec: LExecutor): void { /* nothing */ }
}

export class DrawI implements LInstruction {
  type: number;
  constructor(
    type: number, public x: LVar | null = null, public y: LVar | null = null, public p1: LVar | null = null,
    public p2: LVar | null = null, public p3: LVar | null = null, public p4: LVar | null = null,
  ) {
    this.type = type;
  }

  run(exec: LExecutor): void {
    const env = exec.env;
    // graphics on headless servers are useless
    if (env.headless || exec.graphicsBuffer.size >= LExecutor.maxGraphicsBuffer) return;

    // explicitly unpack colorPack, it's pre-processed here
    if (this.type === DCommand.commandColorPack) {
      const packed = this.x?.num() ?? 0;

      const value = doubleBitsLo(packed) | 0;
      const r = (value & 0xff000000) >>> 24;
      const g = (value & 0x00ff0000) >>> 16;
      const b = (value & 0x0000ff00) >>> 8;
      const a = value & 0x000000ff;

      DisplayCmd.add(exec.graphicsBuffer, DCommand.commandColor, packDraw(r), packDraw(g), packDraw(b), packDraw(a), 0, 0);
    } else if (this.type === DCommand.commandPrint) {
      const str = exec.textBuffer;

      if (str.length > 0) {
        const data = env.font;
        const advance = Math.trunc(data.spaceXadvance), lineHeight = Math.trunc(data.lineHeight);

        let xOffset: number, yOffset: number;
        const align = this.p1?.numi() ?? 0;

        let maxWidth = 0, lines = 1, lineWidth = 0;
        for (let i = 0; i < str.length; i++) {
          const next = str.charAt(i);
          if (next === '\n') {
            maxWidth = Math.max(maxWidth, lineWidth);
            lineWidth = 0;
            lines++;
          } else {
            lineWidth++;
          }
        }
        maxWidth = Math.max(maxWidth, lineWidth);

        const width = maxWidth * advance, height = lines * lineHeight;
        const ha = ((Align.isLeft(align) ? -1 : 0) + 1 + (Align.isRight(align) ? 1 : 0)) / 2;
        const va = ((Align.isBottom(align) ? -1 : 0) + 1 + (Align.isTop(align) ? 1 : 0)) / 2;

        xOffset = -Math.trunc(width * ha);
        yOffset = -Math.trunc(height * va) + (lines - 1) * lineHeight;

        const startX = this.x?.numi() ?? 0;
        let curX = startX, curY = this.y?.numi() ?? 0;
        for (let i = 0; i < str.length; i++) {
          const next = str.charAt(i);
          if (next === '\n') {
            // move Y down when newline is encountered
            curY -= lineHeight;
            curX = startX; // reset
            continue;
          }
          if (env.font.hasGlyph(next)) {
            DisplayCmd.add(exec.graphicsBuffer, DCommand.commandPrint,
              packSignDraw(curX + xOffset), packSignDraw(curY + yOffset), next.charCodeAt(0), 0, 0, 0);
          }
          curX += advance;

          if (exec.graphicsBuffer.size >= LExecutor.maxGraphicsBuffer) break;
        }

        exec.textBuffer.setLength(0);
      }
    } else {
      let num1 = packSignDraw(this.p1?.numi() ?? 0);
      let num4 = packSignDraw(this.p4?.numi() ?? 0);
      let xval = packSignDraw(this.x?.numi() ?? 0);
      let yval = packSignDraw(this.y?.numi() ?? 0);

      if (this.type === DCommand.commandImage) {
        let packed = -1;
        const o = this.p1?.obj();
        if (isContent(o)) {
          packed = (o.id << 5) | (o.contentType & 31);
        } else if (isDisplayBuild(o)) {
          packed = (o.rootDisplay.index << 5) | 30 /* displayDrawType */;
        }
        num1 = packed & 0x3FF;
        num4 = packed >> 10;
      } else if (this.type === DCommand.commandScale) {
        xval = packSignDraw(Math.trunc((this.x?.numf() ?? 0) / 0.05 /* LogicDisplay.scaleStep */));
        yval = packSignDraw(Math.trunc((this.y?.numf() ?? 0) / 0.05));
      }

      // add graphics calls, cap graphics buffer size
      DisplayCmd.add(exec.graphicsBuffer, this.type, xval, yval, num1,
        packSignDraw(this.p2?.numi() ?? 0), packSignDraw(this.p3?.numi() ?? 0), num4);
    }
  }
}

export class DrawFlushI implements LInstruction {
  constructor(public target: LVar | null = null) {}

  run(exec: LExecutor): void {
    const b = this.target?.building();
    if (isDisplayBuild(b) && b.isValid() && (b.team === exec.team || exec.privileged)) {
      b.flushCommands(exec.graphicsBuffer);
    }
    exec.graphicsBuffer.clear();
  }
}

export class PrintI implements LInstruction {
  constructor(public value: LVar | null = null) {}

  run(exec: LExecutor): void {
    if (!this.value) return;
    if (exec.textBuffer.length >= LExecutor.maxTextBuffer) return;

    if (this.value.isobj) {
      const strValue = printObj(this.value.objval);

      exec.textBuffer.append(strValue, 0, Math.min(strValue.length, LExecutor.maxTextBuffer - exec.textBuffer.length));
    } else {
      // display integer version when possible
      if (Math.abs(this.value.numval - Math.round(this.value.numval)) < 0.00001) {
        exec.textBuffer.append(Math.round(this.value.numval));
      } else {
        exec.textBuffer.append(this.value.numval);
      }
    }
  }
}

export class PrintCharI implements LInstruction {
  constructor(public value: LVar | null = null) {}

  run(exec: LExecutor): void {
    if (!this.value) return;
    if (exec.textBuffer.length >= LExecutor.maxTextBuffer) return;
    if (this.value.isobj) {
      const o = this.value.objval;
      if (!isContent(o)) return;
      const ch = o.emojiChar?.();
      if (ch === undefined) return;
      exec.textBuffer.append(String.fromCharCode(ch));
      return;
    }

    exec.textBuffer.append(String.fromCharCode(Math.floor(this.value.numval)));
  }
}

export class FormatI implements LInstruction {
  constructor(public value: LVar | null = null) {}

  run(exec: LExecutor): void {
    if (!this.value) return;

    let placeholderIndex = -1;
    let placeholderNumber = 10;

    for (let i = 0; i < exec.textBuffer.length; i++) {
      if (exec.textBuffer.charAt(i) === '{' && exec.textBuffer.length - i > 2) {
        const numChar = exec.textBuffer.charAt(i + 1);

        if (numChar >= '0' && numChar <= '9' && exec.textBuffer.charAt(i + 2) === '}') {
          const num = numChar.charCodeAt(0) - 48;
          if (num < placeholderNumber) {
            placeholderNumber = num;
            placeholderIndex = i;
          }
        }
      }
    }

    if (placeholderIndex === -1) return;

    let str: string;
    if (this.value.isobj) {
      str = printObj(this.value.objval);
    } else if (Math.abs(this.value.numval - Math.round(this.value.numval)) < 0.00001) {
      str = String(Math.round(this.value.numval));
    } else {
      str = String(this.value.numval);
    }

    exec.textBuffer.replace(placeholderIndex, placeholderIndex + 3, str);

    if (exec.textBuffer.length > LExecutor.maxTextBuffer) {
      exec.textBuffer.setLength(LExecutor.maxTextBuffer);
    }
  }
}

export class PrintFlushI implements LInstruction {
  constructor(public target: LVar | null = null) {}

  run(exec: LExecutor): void {
    const b = this.target?.building();
    if (isMessageBuild(b) && b.isValid() &&
      (exec.privileged || (b.team === exec.team && !(b.block.privileged ?? false)))) {
      b.message.setLength(0);
      b.message.append(exec.textBuffer.toString(), 0,
        Math.min(exec.textBuffer.length, b.block.maxTextLength ?? defaultMaxTextLength));
    }
    exec.textBuffer.setLength(0);
  }
}

export class JumpI implements LInstruction {
  op: ConditionOp = ConditionOp.notEqual;
  address = -1;
  constructor(op: ConditionOp, public value: LVar | null = null, public compare: LVar | null = null, address: number) {
    this.op = op;
    this.address = address;
  }

  run(exec: LExecutor): void {
    if (exec.counter && this.address !== -1 && this.op.test(this.value as LVar, this.compare as LVar)) {
      exec.counter.numval = this.address;
    }
  }
}

export class WaitI implements LInstruction {
  curTime = 0;
  constructor(public value: LVar | null = null) {}

  run(exec: LExecutor): void {
    const env = exec.env;
    const v = this.value?.num() ?? 0;
    if (v <= 0) {
      // Just yield without executing the wait again
      exec.yield = true;
      // Start the next wait afresh ('value' might have been modified remotely)
      this.curTime = 0;
    } else if (this.curTime >= v) {
      this.curTime = 0;
    } else {
      // skip back to self.
      if (!exec.counter) return;
      exec.counter.numval--;
      exec.yield = true;
      this.curTime += env.time.delta / 60;
    }
  }
}

export class StopI implements LInstruction {
  run(exec: LExecutor): void {
    // skip back to self.
    if (!exec.counter) return;
    exec.counter.numval--;
    exec.yield = true;
    exec.stop = true;
  }
}

export class LookupI implements LInstruction {
  constructor(public dest: LVar | null = null, public from: LVar | null = null, public type: number = 0) {}

  run(exec: LExecutor): void {
    this.dest?.setobj(exec.env.logicVars.lookupContent(this.type, this.from?.numi() ?? 0));
  }
}

export class PackColorI implements LInstruction {
  constructor(
    public result: LVar | null = null, public r: LVar | null = null, public g: LVar | null = null,
    public b: LVar | null = null, public a: LVar | null = null,
  ) {}

  run(_exec: LExecutor): void {
    this.result?.setnum(toDoubleBitsf(
      clamp01(this.r?.numf() ?? 0),
      clamp01(this.g?.numf() ?? 0),
      clamp01(this.b?.numf() ?? 0),
      clamp01(this.a?.numf() ?? 0),
    ));
  }
}

function clamp01(v: number): number {
  return v > 1 ? 1 : v < 0 ? 0 : v;
}

export class UnpackColorI implements LInstruction {
  constructor(
    public r: LVar | null = null, public g: LVar | null = null, public b: LVar | null = null,
    public a: LVar | null = null, public value: LVar | null = null,
  ) {}

  run(_exec: LExecutor): void {
    const color = colorFromDouble(this.value?.num() ?? 0);
    this.r?.setnum(color.r);
    this.g?.setnum(color.g);
    this.b?.setnum(color.b);
    this.a?.setnum(color.a);
  }
}

export class CutsceneI implements LInstruction {
  action: Named = CutsceneAction.stop;
  constructor(
    action: Named, public p1: LVar | null = null, public p2: LVar | null = null,
    public p3: LVar | null = null, public p4: LVar | null = null,
  ) {
    this.action = action;
  }

  run(exec: LExecutor): void {
    const env = exec.env;
    if (env.headless) return;

    switch (this.action.name) {
      case 'pan': {
        env.input.logicCutscene = true;
        env.input.logicCamPan.x = env.world.unconv(this.p1?.numf() ?? 0);
        env.input.logicCamPan.y = env.world.unconv(this.p2?.numf() ?? 0);
        env.input.logicCamSpeed = this.p3?.numf() ?? 0;
        break;
      }
      case 'zoom': {
        env.input.logicCutscene = true;
        env.input.logicCutsceneZoom = clamp01(this.p1?.numf() ?? 0);
        break;
      }
      case 'stop': {
        env.input.logicCutscene = false;
        break;
      }
    }
  }
}

export class FetchI implements LInstruction {
  type: Named = FetchType.unit;
  constructor(
    type: Named, public result: LVar | null = null, public team: LVar | null = null,
    public extra: LVar | null = null, public index: LVar | null = null,
  ) {
    this.type = type;
  }

  run(exec: LExecutor): void {
    const env = exec.env;
    const i = this.index?.numi() ?? 0;
    const t = this.team?.team();
    if (t == null) return;
    const data = env.units.data(t);
    if (data == null) return;

    switch (this.type.name) {
      case 'unit': {
        const typeObj = this.extra?.obj();
        if (!isUnitType(typeObj)) {
          this.result?.setobj(i < 0 || i >= data.units.length ? null : data.units[i]);
        } else {
          const units = data.unitCache(typeObj);
          this.result?.setobj(units == null || i < 0 || i >= units.length ? null : units[i]);
        }
        break;
      }
      case 'player': {
        const unit = i < 0 || i >= data.players.length ? null : data.players[i].unit();
        const tile = unit != null ? blockUnitTile(unit) : null;
        this.result?.setobj(tile ?? unit);
        break;
      }
      case 'core': {
        this.result?.setobj(i < 0 || i >= data.cores.length ? null : data.cores[i]);
        break;
      }
      case 'build': {
        const blockObj = this.extra?.obj();
        if (!isBlock(blockObj)) {
          this.result?.setobj(i < 0 || i >= data.buildings.length ? null : data.buildings[i]);
        } else {
          const builds = data.getBuildings(blockObj);
          this.result?.setobj(i < 0 || i >= builds.length ? null : builds[i]);
        }
        break;
      }
      case 'unitCount': {
        const typeObj = this.extra?.obj();
        if (!isUnitType(typeObj)) {
          this.result?.setnum(data.units.length);
        } else {
          const units = data.unitCache(typeObj);
          this.result?.setnum(units == null ? 0 : units.length);
        }
        break;
      }
      case 'coreCount': {
        this.result?.setnum(data.cores.length);
        break;
      }
      case 'playerCount': {
        this.result?.setnum(data.players.length);
        break;
      }
      case 'buildCount': {
        const blockObj = this.extra?.obj();
        if (!isBlock(blockObj)) {
          this.result?.setnum(data.buildings.length);
        } else {
          this.result?.setnum(data.getBuildings(blockObj).length);
        }
        break;
      }
    }
  }
}

// region privileged / world instructions

export class QueryI implements LInstruction {
  shape: Named = QueryShape.rect;
  type: Named = QueryType.unit;
  constructor(
    shape: Named, type: Named, public team: LVar | null = null, public x: LVar | null = null,
    public y: LVar | null = null, public width: LVar | null = null, public height: LVar | null = null,
  ) {
    this.shape = shape;
    this.type = type;
  }

  run(exec: LExecutor): void {
    const env = exec.env;
    if (exec.queryResult == null) return;
    let results = exec.queryResult.obj();
    if (!Array.isArray(results)) {
      results = [];
      exec.queryResult.setconst(results);
    }
    const arr = results as unknown[];

    let x = env.world.unconv(this.x?.numf() ?? 0);
    let y = env.world.unconv(this.y?.numf() ?? 0);
    let w = env.world.unconv(this.width?.numf() ?? 0);
    let h = env.world.unconv(this.height?.numf() ?? 0);
    const radius = w, circleX = x, circleY = y;
    const circle = this.shape === QueryShape.circle;
    if (circle) {
      x -= radius;
      y -= radius;
      w = radius * 2;
      h = radius * 2;
    }

    arr.length = 0;
    const team = this.team?.team();

    if (this.type === QueryType.bullet) return; // bugged upstream (pooled bullets)

    if (this.type === QueryType.unit) {
      if (team != null) {
        env.units.data(team)?.tree?.().intersect(x, y, w, h, arr);
      } else {
        for (const other of env.units.present()) {
          other.tree?.().intersect(x, y, w, h, arr);
        }
      }
    } else if (this.type === QueryType.building) {
      if (team != null) {
        const data = env.units.data(team);
        if (data == null || data.buildingTree == null) return;
        data.buildingTree?.intersect(x, y, w, h, arr);
      } else {
        for (const other of env.units.present()) {
          if (other.buildingTree != null) {
            other.buildingTree.intersect(x, y, w, h, arr);
          }
        }
      }
    }

    if (circle) {
      for (let i = arr.length - 1; i >= 0; i--) {
        const u = arr[i] as UnitLike;
        if (!isUnit(u)) {
          arr.splice(i, 1);
          continue;
        }
        const size = (u as unknown as { hitSize?: number }).hitSize ?? u.hitSize;
        if (!u.within(circleX, circleY, radius + size / 2)) {
          arr.splice(i, 1);
        }
      }
    }
  }
}

export class GetBlockI implements LInstruction {
  layer: Named = TileLayer.block;
  constructor(public x: LVar | null = null, public y: LVar | null = null, public dest: LVar | null = null, layer: Named) {
    this.layer = layer;
  }

  run(exec: LExecutor): void {
    const env = exec.env;
    const tile = env.world.tile(Math.round(this.x?.numf() ?? 0), Math.round(this.y?.numf() ?? 0));
    if (tile == null) {
      this.dest?.setobj(null);
    } else {
      switch (this.layer.name) {
        case 'floor': this.dest?.setobj(tile.floor()); break;
        case 'ore': this.dest?.setobj(tile.overlay()); break;
        case 'block': this.dest?.setobj(tile.block()); break;
        case 'building': this.dest?.setobj(tile.build); break;
      }
    }
  }
}

export class SetBlockI implements LInstruction {
  layer: Named = TileLayer.block;
  constructor(
    public x: LVar | null = null, public y: LVar | null = null, public block: LVar | null = null,
    public team: LVar | null = null, public rotation: LVar | null = null, layer: Named,
  ) {
    this.layer = layer;
  }

  run(exec: LExecutor): void {
    const env = exec.env;
    if (env.net.client()) return;

    const tile = env.world.tile(Math.round(this.x?.numf() ?? 0), Math.round(this.y?.numf() ?? 0));
    const blockObj = this.block?.obj();
    if (tile != null && isBlock(blockObj)) {
      const b = blockObj;
      switch (this.layer.name) {
        case 'ore': {
          if ((b.isOverlay?.() || b === env.airBlock) && tile.overlay() !== b) tile.setOverlayNet?.(b);
          break;
        }
        case 'floor': {
          if (b.isFloor?.() && tile.floor() !== b && !b.isOverlay?.() && !b.isAir?.()) {
            tile.setFloorNet?.(b);
          }
          break;
        }
        case 'block': {
          if (!b.isFloor?.() || b === env.airBlock) {
            let t = this.team?.team();
            if (t == null) t = derelictTeam;

            if (tile.block() !== b || tile.team?.() !== t) {
              tile.setNet?.(b, t, Math.max(0, Math.min(3, this.rotation?.numi() ?? 0)));
            }
          }
          break;
        }
        // building case not allowed
      }
    }
  }
}

export class SpawnUnitI implements LInstruction {
  constructor(
    public type: LVar | null = null, public x: LVar | null = null, public y: LVar | null = null,
    public rotation: LVar | null = null, public team: LVar | null = null, public result: LVar | null = null,
    public effect: LVar | null = null,
  ) {}

  run(exec: LExecutor): void {
    const env = exec.env;
    if (env.net.client()) return;

    const t = this.team?.team();
    const typeObj = this.type?.obj();

    if (t != null && isUnitType(typeObj) && !typeObj.internal && env.units.canCreate(t, typeObj) && typeObj.spawn) {
      const type = typeObj;
      // random offset to prevent stacking
      const unit = type.spawn!(t,
        env.world.unconv(this.x?.numf() ?? 0) + range(0.01),
        env.world.unconv(this.y?.numf() ?? 0) + range(0.01),
        this.rotation?.numf() ?? 0);
      if (this.effect?.bool()) {
        env.logic.spawnEffect(unit);
      } else {
        // manually call events
        env.logic.unitSpawnEvent?.(unit);
      }
      this.result?.setobj(unit);
    }
  }
}

/** Mathf.range(s) — random in [-s, s]. */
function range(s: number): number {
  return (Math.random() * 2 - 1) * s;
}

export class SpawnBulletI implements LInstruction {
  constructor(
    public result: LVar | null = null, public from: LVar | null = null, public weapon: LVar | null = null,
    public x: LVar | null = null, public y: LVar | null = null, public rotation: LVar | null = null,
    public team: LVar | null = null, public owner: LVar | null = null, public damage: LVar | null = null,
    public velocityScl: LVar | null = null, public lifeScl: LVar | null = null,
    public aimX: LVar | null = null, public aimY: LVar | null = null,
  ) {}

  run(exec: LExecutor): void {
    const env = exec.env;
    let teamVal = this.team?.team();

    const fromVal = this.from?.obj();
    const ownerVal = this.owner?.obj() ?? null;
    if (teamVal == null && isTeamc(ownerVal)) teamVal = ownerVal.team;
    if (teamVal == null) teamVal = derelictTeam;
    let type: BulletCreator | null = null;

    if (isUnitType(fromVal)) {
      const index = this.weapon?.numi() ?? 0;
      type = index < 0 || index >= fromVal.weapons.length ? null : (fromVal.weapons[index].bullet as BulletCreator);
    } else {
      const t = fromVal as {
        ammoTypes?: Map<unknown, unknown>;
        shootType?: unknown;
      } | null;
      if (t && t.ammoTypes instanceof Map) {
        const item = this.weapon?.obj();
        type = (item == null ? null : t.ammoTypes.get(item) ?? null) as BulletCreator | null;
      } else if (t && t.shootType) {
        type = t.shootType as BulletCreator;
      } else {
        return;
      }
    }

    if (type == null) return;

    this.result?.setobj(type.create(ownerVal, teamVal,
      env.world.unconv(this.x?.numf() ?? 0), env.world.unconv(this.y?.numf() ?? 0),
      this.rotation?.numf() ?? 0, this.damage?.numf() ?? 0,
      this.velocityScl?.numf() ?? 0, this.lifeScl?.numf() ?? 0,
      null, null,
      env.world.unconv(this.aimX?.numf() ?? 0), env.world.unconv(this.aimY?.numf() ?? 0)));
  }
}

export class SenseWeatherI implements LInstruction {
  constructor(public type: LVar | null = null, public to: LVar | null = null) {}

  run(_exec: LExecutor): void {
    const o = this.type?.obj();
    this.to?.setbool(isWeather(o) && o.isActive());
  }
}

export class SetWeatherI implements LInstruction {
  constructor(public type: LVar | null = null, public state: LVar | null = null) {}

  run(exec: LExecutor): void {
    const env = exec.env;
    const o = this.type?.obj();
    if (isWeather(o)) {
      const weather = o;
      if (this.state?.bool()) {
        if (!weather.isActive()) { // create if not already active
          const theta = Math.random() * Math.PI * 2;
          env.call.createWeather(weather, 1, weatherFadeTime, Math.cos(theta), Math.sin(theta));
        } else {
          weather.instance().setLife(weatherFadeTime);
        }
      } else {
        if (weather.isActive() && weather.instance().life > weatherFadeTime) {
          weather.instance().setLife(weatherFadeTime);
        }
      }
    }
  }
}

export class ApplyEffectI implements LInstruction {
  clear = false;
  effect = '';
  constructor(clear: boolean, effect: string, public unit: LVar | null = null, public duration: LVar | null = null) {
    this.clear = clear;
    this.effect = effect;
  }

  run(exec: LExecutor): void {
    const env = exec.env;
    if (env.net.client()) return;

    const u = this.unit?.obj();
    const status: StatusEffectLike | null = env.statusEffects.get(this.effect) ?? null;
    if (isUnit(u) && status != null) {
      if (this.clear) {
        // Java: u.unapply(status) — guarded until the units wave exposes the full Unit API.
        const un = u as { unapply?: (s: StatusEffectLike) => void };
        if (typeof un.unapply === 'function') un.unapply.call(u, status);
      } else if (typeof u.apply === 'function') {
        u.apply(status, (this.duration?.numf() ?? 0) * 60);
      }
    }
  }
}

export class SetRuleI implements LInstruction {
  rule: Named = LogicRule.waveSpacing;
  constructor(
    rule: Named, public value: LVar | null = null, public p1: LVar | null = null, public p2: LVar | null = null,
    public p3: LVar | null = null, public p4: LVar | null = null,
  ) {
    this.rule = rule;
  }

  run(exec: LExecutor): void {
    const env = exec.env;
    const rules = env.state.rules;
    const value = this.value;
    const num = () => value?.num() ?? 0;
    const numi = () => value?.numi() ?? 0;
    const numf = () => value?.numf() ?? 0;
    const bool = () => value?.bool() ?? false;

    switch (this.rule.name) {
      case 'waveTimer': rules.waveTimer = bool(); break;
      case 'wave': env.state.wave = Math.max(numi(), 1); break;
      case 'currentWaveTime': env.state.wavetime = Math.max(numf() * 60, 0); break;
      case 'waves': rules.waves = bool(); break;
      case 'waveSending': rules.waveSending = bool(); break;
      case 'attackMode': rules.attackMode = bool(); break;
      case 'waveSpacing': rules.waveSpacing = numf() * 60; break;
      case 'enemyCoreBuildRadius': rules.enemyCoreBuildRadius = numf() * 8; break;
      case 'dropZoneRadius': rules.dropZoneRadius = numf() * 8; break;
      case 'unitCap': rules.unitCap = Math.max(numi(), 0); break;
      case 'lighting': rules.lighting = bool(); break;
      case 'canGameOver': rules.canGameOver = bool(); break;
      case 'pauseDisabled': rules.pauseDisabled = bool(); break;
      case 'musicVolume': rules.musicVolume = clamp01(numf()); break;
      case 'mapArea': {
        const x = this.p1?.numi() ?? 0, y = this.p2?.numi() ?? 0, w = this.p3?.numi() ?? 0, h = this.p4?.numi() ?? 0;
        // Java L1786-1791: if (!checkMapArea(x, y, w, h, false)) Call.setMapArea(x, y, w, h)
        // — and Call.setMapArea (L1885-1888, singleplayer → local) runs
        // checkMapArea(x, y, w, h, TRUE), which sets rules.limitX/Y/Width/Height
        // and re-enables buildings. env.call.setMapArea is wired to
        // applyMapArea below (W11-R3 D1: the old hook only ran the building
        // re-enable pass and never set the rules fields).
        if (!checkMapArea(env, x, y, w, h, false)) {
          env.call.setMapArea(x, y, w, h);
        }
        break;
      }
      case 'ambientLight': rules.ambientLight = num(); break;
      case 'solarMultiplier': rules.solarMultiplier = Math.max(numf(), 0); break;
      case 'dragMultiplier': rules.dragMultiplier = Math.max(numf(), 0); break;
      case 'ban': {
        const cont = value?.obj();
        if (isBlock(cont)) {
          // Java L1799-1803: arc Set.add returns whether it changed — only
          // then (and !headless) is blockfrag rebuilt.
          const had = rules.bannedBlocks.has(cont);
          rules.bannedBlocks.add(cont);
          if (!had && !env.headless) env.call.rebuildBlockfrag?.();
        } else if (isUnitType(cont)) {
          rules.bannedUnits.add(cont);
        }
        break;
      }
      case 'unban': {
        const cont = value?.obj();
        if (isBlock(cont)) {
          const had = rules.bannedBlocks.has(cont);
          rules.bannedBlocks.delete(cont);
          if (had && !env.headless) env.call.rebuildBlockfrag?.();
        } else if (isUnitType(cont)) {
          rules.bannedUnits.delete(cont);
        }
        break;
      }
      case 'unitHealth':
      case 'unitBuildSpeed':
      case 'unitMineSpeed':
      case 'unitCost':
      case 'unitDamage':
      case 'blockHealth':
      case 'blockDamage':
      case 'buildSpeed':
      case 'rtsMinSquad':
      case 'rtsMinWeight': {
        const team = this.p1?.team();
        if (team != null) {
          const data = env.units.data(team);
          if (data != null) {
            const r = data.rules();
            const n = numf();
            switch (this.rule.name) {
              case 'buildSpeed': r.buildSpeedMultiplier = Math.min(Math.max(n, 0.001), 50); break;
              case 'unitHealth': r.unitHealthMultiplier = Math.max(n, 0.001); break;
              case 'unitBuildSpeed': r.unitBuildSpeedMultiplier = Math.min(Math.max(n, 0), 50); break;
              case 'unitMineSpeed': r.unitMineSpeedMultiplier = Math.max(n, 0); break;
              case 'unitCost': r.unitCostMultiplier = Math.max(n, 0); break;
              case 'unitDamage': r.unitDamageMultiplier = Math.max(n, 0); break;
              case 'blockHealth': r.blockHealthMultiplier = Math.max(n, 0.001); break;
              case 'blockDamage': r.blockDamageMultiplier = Math.max(n, 0); break;
              case 'rtsMinWeight': r.rtsMinWeight = n; break;
              case 'rtsMinSquad': r.rtsMinSquad = Math.trunc(n); break;
            }
          }
        }
        break;
      }
    }
  }
}

/**
 * Call.setMapArea (LExecutor.java L1885-1888): checkMapArea(x, y, w, h, true)
 * — sets rules.limitMapArea/X/Y/Width/Height (the setrule mapArea path).
 * Exported for env-binding's call hook (W11-R3 D1).
 */
export function applyMapArea(x: number, y: number, w: number, h: number): boolean {
  return checkMapArea(getLogicEnv(), x, y, w, h, true);
}

/** @return whether the map area is already set to this value (LogicBlock.checkMapArea port). */
function checkMapArea(env: LogicEnv, x: number, y: number, w: number, h: number, set: boolean): boolean {
  const world = env.world;
  const rules = env.state.rules;
  x = Math.max(x, 0);
  y = Math.max(y, 0);
  w = Math.min(world.width(), w);
  h = Math.min(world.height(), h);
  const full = x === 0 && y === 0 && w === world.width() && h === world.height();

  if (rules.limitMapArea) {
    if (rules.limitX === x && rules.limitY === y && rules.limitWidth === w && rules.limitHeight === h) {
      return true;
    } else if (full) {
      // disable the rule, covers the whole map
      if (set) {
        const prevX = rules.limitX, prevY = rules.limitY, prevW = rules.limitWidth, prevH = rules.limitHeight;
        rules.limitMapArea = false;
        world.checkMapArea(prevX, prevY, prevW, prevH);
        return false;
      }
    }
  } else if (full) { // was already disabled, no need to change anything
    return true;
  }

  if (set) {
    let prevX = rules.limitX, prevY = rules.limitY, prevW = rules.limitWidth, prevH = rules.limitHeight;
    if (!rules.limitMapArea) {
      // it was never on in the first place, so the old bounds don't apply
      prevW = 0;
      prevH = 0;
      prevX = -1;
      prevY = -1;
    }
    rules.limitMapArea = true;
    rules.limitX = x;
    rules.limitY = y;
    rules.limitWidth = w;
    rules.limitHeight = h;
    world.checkMapArea(prevX, prevY, prevW, prevH);
  }

  return false;
}

export class FlushMessageI implements LInstruction {
  type: Named = MessageType.announce;
  constructor(type: Named, public duration: LVar | null = null, public outSuccess: LVar | null = null) {
    this.type = type;
  }

  run(exec: LExecutor): void {
    const env = exec.env;
    // set default to success
    this.outSuccess?.setnum(1);
    if (env.headless && this.type !== MessageType.mission) {
      exec.textBuffer.setLength(0);
      return;
    }

    if (
      (this.type === MessageType.announce && env.ui.hasAnnouncement()) ||
      (this.type === MessageType.notify && env.ui.hasToast()) ||
      (this.type === MessageType.toast && env.ui.hasAnnouncement())
    ) {
      // backwards compatibility; if it is @wait, block execution
      if (this.outSuccess === env.logicVars.waitVar()) {
        if (exec.counter) exec.counter.numval--;
        exec.yield = true;
      } else {
        // set outSuccess=false to let user retry.
        this.outSuccess?.setnum(0);
      }
      return;
    }

    let text = env.ui.formatIcons(exec.textBuffer.toString());
    if (text.startsWith('@')) {
      const substr = text.substring(1);
      if (env.bundle.has(substr)) {
        text = env.bundle.get(substr);
      }
    }

    switch (this.type.name) {
      case 'notify': env.ui.showToast(text); break;
      case 'announce': env.ui.announce(text, this.duration?.numf() ?? 0); break;
      case 'toast': env.ui.showInfoToast(text, this.duration?.numf() ?? 0); break;
      case 'mission': env.state.rules.mission = text; break;
    }

    exec.textBuffer.setLength(0);
  }
}

export class EffectI implements LInstruction {
  constructor(
    public type: EffectEntryLike | null = null, public x: LVar | null = null, public y: LVar | null = null,
    public rotation: LVar | null = null, public color: LVar | null = null, public data: LVar | null = null,
  ) {}

  run(exec: LExecutor): void {
    const env = exec.env;
    if (this.type != null) {
      const col = this.color?.num() ?? 0;
      // limit size so people don't create lag with ridiculous numbers (some explosions scale with size)
      const rot = this.type.rotate
        ? this.rotation?.numf() ?? 0
        : Math.min(this.rotation?.numf() ?? 0, 1000);

      this.type.effect.at(env.world.unconv(this.x?.numf() ?? 0), env.world.unconv(this.y?.numf() ?? 0), rot, col, this.data?.obj());
    }
  }
}

export class ExplosionI implements LInstruction {
  constructor(
    public team: LVar | null = null, public x: LVar | null = null, public y: LVar | null = null,
    public radius: LVar | null = null, public damage: LVar | null = null, public air: LVar | null = null,
    public ground: LVar | null = null, public pierce: LVar | null = null, public effect: LVar | null = null,
  ) {}

  run(exec: LExecutor): void {
    const env = exec.env;
    if (env.net.client()) return;

    const t = this.team?.team() ?? derelictTeam;
    // note that there is a radius cap
    env.call.logicExplosion(t, env.world.unconv(this.x?.numf() ?? 0), env.world.unconv(this.y?.numf() ?? 0),
      env.world.unconv(Math.min(this.radius?.numf() ?? 0, 100)), this.damage?.numf() ?? 0,
      this.air?.bool() ?? false, this.ground?.bool() ?? false, this.pierce?.bool() ?? false,
      this.effect?.bool() ?? false);
  }
}

export class SetRateI implements LInstruction {
  constructor(public amount: LVar | null = null) {}

  run(exec: LExecutor): void {
    if (exec.build == null) return;
    exec.build.ipt = Math.min(Math.max(this.amount?.numi() ?? 0, 1), exec.build.block.maxInstructionsPerTick);
    if (exec.ipt != null) {
      exec.ipt.numval = exec.build.ipt;
    }
  }
}

export class SyncI implements LInstruction {
  /** 20 syncs per second. */
  static readonly syncInterval = 1000 / 20;

  constructor(public variable: LVar | null = null) {}

  run(exec: LExecutor): void {
    const env = exec.env;
    const v = this.variable;
    if (v && !v.constant && env.time.timeSinceMillis(v.syncTime) > SyncI.syncInterval && exec.build != null) {
      v.syncTime = env.time.millis();
      env.call.syncVariable(exec.build as unknown as BuildingLike, v.id, v.isobj ? v.objval : v.numval);
    }
  }
}

export class ClientDataI implements LInstruction {
  constructor(public channel: LVar | null = null, public value: LVar | null = null, public reliable: LVar | null = null) {}

  run(exec: LExecutor): void {
    const env = exec.env;
    const c = this.channel?.obj();
    if (typeof c === 'string') {
      const v = this.value?.isobj ? this.value?.objval : this.value?.numval;
      if (this.reliable?.bool()) {
        env.call.clientLogicDataReliable(c, v ?? null);
      } else {
        env.call.clientLogicDataUnreliable(c, v ?? null);
      }
    }
  }
}

export class GetFlagI implements LInstruction {
  constructor(public result: LVar | null = null, public flag: LVar | null = null) {}

  run(exec: LExecutor): void {
    const f = this.flag?.obj();
    if (typeof f === 'string') {
      this.result?.setbool(exec.env.state.rules.objectiveFlags.has(f));
    } else {
      this.result?.setobj(null);
    }
  }
}

export class SetFlagI implements LInstruction {
  constructor(public flag: LVar | null = null, public value: LVar | null = null) {}

  run(exec: LExecutor): void {
    const env = exec.env;
    const f = this.flag?.obj();
    // don't invoke unless the flag state actually changes
    if (typeof f === 'string' && env.state.rules.objectiveFlags.has(f) !== (this.value?.bool() ?? false)) {
      env.call.setFlag(f, this.value?.bool() ?? false);
    }
  }
}

export class SpawnWaveI implements LInstruction {
  constructor(public natural: LVar | null = null, public x: LVar | null = null, public y: LVar | null = null) {}

  run(exec: LExecutor): void {
    const env = exec.env;
    if (env.net.client()) return;

    if (this.natural?.bool()) {
      env.logic.skipWave();
      return;
    }

    const spawnX = env.world.unconv(this.x?.numf() ?? 0);
    const spawnY = env.world.unconv(this.y?.numf() ?? 0);
    const packed = point2Pack(this.x?.numi() ?? 0, this.y?.numi() ?? 0);

    const spawns = (env.state.rules.spawns ?? []) as SpawnGroupView[];
    for (const group of spawns) {
      if (group.type == null || (group.spawn !== -1 && group.spawn !== packed)) continue;

      const spawned = group.getSpawned(env.state.wave - 1);
      const spread = env.world.tilesize * 2;

      for (let i = 0; i < spawned; i++) {
        const theta = Math.random() * Math.PI * 2;
        const ox = Math.cos(theta) * spread, oy = Math.sin(theta) * spread;
        env.logic.spawnUnit(group, spawnX + ox, spawnY + oy);
      }
    }
  }
}

/** SpawnGroup fields used by SpawnWaveI. */
export interface SpawnGroupView {
  type: UnitTypeLike | null;
  spawn: number;
  getSpawned(wave: number): number;
}

/** BulletType.create signature (SpawnBulletI). */
interface BulletCreator {
  create(owner: unknown, team: TeamLike, x: number, y: number, angle: number, damage: number,
    velocityScl: number, lifeScl: number, a: unknown, b: unknown, aimX: number, aimY: number): unknown;
}

export class SetPropI implements LInstruction {
  constructor(public type: LVar | null = null, public of: LVar | null = null, public value: LVar | null = null) {}

  run(_exec: LExecutor): void {
    const o = this.of?.obj();
    if (isSettable(o)) {
      const sp = o;
      const key = this.type?.obj();
      if (isLAccessE(key)) {
        if (this.value?.isobj) {
          sp.setProp(key, this.value.objval);
        } else {
          sp.setProp(key, this.value?.numval ?? 0);
        }
      } else if (isContent(key)) {
        sp.setProp(key, this.value?.num() ?? 0);
      }
    }
  }
}

export class PlaySoundI implements LInstruction {
  positional = false;
  constructor(
    positional: boolean, public id: LVar | null = null, public volume: LVar | null = null,
    public pitch: LVar | null = null, public pan: LVar | null = null, public x: LVar | null = null,
    public y: LVar | null = null, public limit: LVar | null = null,
  ) {
    this.positional = positional;
  }

  run(exec: LExecutor): void {
    const env = exec.env;
    let sound = env.sounds.getSound(this.id?.numi() ?? 0);
    if (sound == null) sound = noneSound;

    if (this.positional) {
      sound.at(env.world.unconv(this.x?.numf() ?? 0), env.world.unconv(this.y?.numf() ?? 0),
        this.pitch?.numf() ?? 1, Math.min(this.volume?.numf() ?? 0, 2), this.limit?.bool() ?? false);
    } else {
      sound.play(Math.min((this.volume?.numf() ?? 0) * env.audio.sfxVolume, 2),
        this.pitch?.numf() ?? 1, this.pan?.numf() ?? 0, false, this.limit?.bool() ?? false);
    }
  }
}

export class PlayMusicI implements LInstruction {
  constructor(public name: LVar | null = null, public interrupt: LVar | null = null) {}

  run(exec: LExecutor): void {
    const env = exec.env;
    if (env.headless) return;

    // null music = stop
    const music = env.audio.findMusic(printObj(this.name?.obj()));
    env.audio.playMusic(music, this.interrupt?.bool() ?? false);
  }
}

export class SetMarkerI implements LInstruction {
  type: LMarkerControlE = LMarkerControl.pos;
  constructor(
    type: LMarkerControlE, public id: LVar | null = null, public p1: LVar | null = null,
    public p2: LVar | null = null, public p3: LVar | null = null,
  ) {
    this.type = type;
  }

  run(exec: LExecutor): void {
    const env = exec.env;
    if (this.type === LMarkerControl.remove) {
      env.markers.remove(this.id?.numi() ?? 0);
    } else {
      const marker = env.markers.get(this.id?.numi() ?? 0);
      if (marker == null) return;

      if (this.type === LMarkerControl.flushText) {
        marker.setText(exec.textBuffer.toString(), this.p1?.bool() ?? false);
        exec.textBuffer.setLength(0);
      } else if (this.type === LMarkerControl.texture) {
        if (this.p1?.bool()) {
          marker.setTexture(exec.textBuffer.toString());
          exec.textBuffer.setLength(0);
        } else {
          marker.setTexture(this.p2?.obj());
        }
      } else {
        marker.control(this.type, this.p1?.numOrNan() ?? NaN, this.p2?.numOrNan() ?? NaN, this.p3?.numOrNan() ?? NaN);
      }
    }
  }
}

export class MakeMarkerI implements LInstruction {
  static readonly maxMarkers = 20000;

  type = 'shape';
  constructor(
    type: string, public id: LVar | null = null, public x: LVar | null = null, public y: LVar | null = null,
    public replace: LVar | null = null,
  ) {
    this.type = type;
  }

  run(exec: LExecutor): void {
    const env = exec.env;
    const cons = env.markerFactory.get(this.type);

    if (cons != null && env.markers.size < MakeMarkerI.maxMarkers) {
      const mid = this.id?.numi() ?? 0;
      if (this.replace?.bool() || !env.markers.has(mid)) {
        const marker = cons();
        marker.control(LMarkerControl.pos, this.x?.num() ?? 0, this.y?.num() ?? 0, 0);
        env.markers.add(mid, marker);
      }
    }
  }
}

export class LocalePrintI implements LInstruction {
  constructor(public name: LVar | null = null) {}

  run(exec: LExecutor): void {
    const env = exec.env;
    if (exec.textBuffer.length >= LExecutor.maxTextBuffer) return;

    if (this.name?.isobj) {
      const name = printObj(this.name.objval);

      let strValue: string | null;
      if (env.mobile) {
        strValue = env.state.mapLocales.containsProperty(`${name}.mobile`)
          ? env.state.mapLocales.getProperty(`${name}.mobile`)
          : env.state.mapLocales.getProperty(name);
      } else {
        strValue = env.state.mapLocales.getProperty(name);
      }

      if (strValue != null) exec.textBuffer.append(strValue);
    }
  }
}

//endregion

//region ------------------------------------------------------------------ LExecutor

/** The processor building as seen by the executor (LogicBlock.LogicBuild subset). */
export interface LogicBuildLike {
  ipt: number;
  block: { maxInstructionsPerTick: number; instructionsPerTick: number };
  validLink(building: BuildingLike): boolean;
}

/** mindustry.logic.LExecutor. */
export class LExecutor {
  static maxInstructions = 1000;

  static readonly maxGraphicsBuffer = 256;
  static readonly maxDisplayBuffer = 1024;
  static readonly maxTextBuffer = 400;

  instructions: LInstruction[] = [];
  /** Non-constant variables used for network sync. */
  vars: LVar[] = [];

  counter: LVar | null = null;
  unit: LVar | null = null;
  thisv: LVar | null = null;
  ipt: LVar | null = null;
  queryResult: LVar | null = null;

  binds: Map<number, number> | null = null;
  yield = false;
  stop = false;

  graphicsBuffer = new LongSeq();
  textBuffer = new StringBuilder();
  links: BuildingLike[] = [];
  build: LogicBuildLike | null = null;
  linkIds = new Set<number>();
  team: TeamLike = derelictTeam;
  privileged = false;
  /** maps variable name to index in vars; lazily initialized */
  protected nameMap: Map<string, number> | null = null;

  /** yes, this is a minor memory leak, but it's probably not significant enough to matter */
  protected static unitTimeouts = new Map<number, number>();

  private _env: LogicEnv | null = null;
  get env(): LogicEnv { return this._env ?? currentEnv; }
  set env(env: LogicEnv) { this._env = env; }

  /** LExecutor.runLogicScript — executes a standalone privileged script. */
  static runLogicScript(code: string | null, maxInstructions = 100_000, loop = false): void {
    if (code == null || code.length === 0) return;

    const executor = new LExecutor();
    executor.privileged = true;

    try {
      // assembler has no variables, all the standard ones are null
      executor.load(LAssembler.assemble(code, true));
    } catch (_ignored) {
      return;
    }

    // executions are limited to prevent a game freeze
    for (let i = 1; i < maxInstructions; i++) {
      if ((!loop && (executor.counter!.numval >= executor.instructions.length || executor.counter!.numval < 0)) || executor.yield) break;
      executor.runOnce();
    }
  }

  timeoutDone(unit: UnitLike, delay: number): boolean {
    const t = this.env.time.time;
    return t >= (LExecutor.unitTimeouts.get(unit.id) ?? -Infinity) + delay;
  }

  updateTimeout(unit: UnitLike): void {
    LExecutor.unitTimeouts.set(unit.id, this.env.time.time);
  }

  initialized(): boolean {
    return this.instructions.length > 0;
  }

  /** Runs a single instruction. */
  runOnce(): void {
    const counter = this.counter;
    if (!counter) return;
    // reset to start
    if (counter.numval >= this.instructions.length || counter.numval < 0) {
      counter.numval = 0;
    }

    if (counter.numval < this.instructions.length) {
      counter.isobj = false;
      this.instructions[counter.numval++ | 0].run(this);
    }
  }

  /**
   * Convenience per-tick runner (mirrors LogicBuild.updateTile's accumulator loop without the
   * accumulator): runs up to `@ipt` instructions, breaking on yield. The world wave drives
   * `runOnce()` directly for full fidelity.
   */
  run(): void {
    const budget = this.ipt ? Math.max(1, Math.trunc(this.ipt.numval)) : 1;
    for (let i = 0; i < budget; i++) {
      this.runOnce();
      if (this.yield) {
        this.yield = false;
        break;
      }
    }
  }

  /** Loads with a specified assembler. Resets all variables. */
  load(builder: LAssembler): void {
    this.stop = false;
    this.nameMap = null;
    this.vars = [...builder.vars.values()].filter((v) => !v.constant);
    for (let i = 0; i < this.vars.length; i++) {
      this.vars[i].id = i;
    }

    this.instructions = builder.instructions;
    this.counter = builder.getVar('@counter');
    this.unit = builder.getVar('@unit');
    this.thisv = builder.getVar('@this');
    this.ipt = builder.putConst('@ipt', this.build != null ? this.build.ipt : 0);
    if (builder.privileged) this.queryResult = builder.putConst('@queries', null);
  }

  //region utility

  optionalVarByName(name: string): LVar | null {
    if (this.nameMap == null) {
      this.nameMap = new Map();
      for (let i = 0; i < this.vars.length; i++) {
        this.nameMap.set(this.vars[i].name, i);
      }
    }
    const idx = this.nameMap.get(name);
    return idx === undefined ? this.optionalVar(-1) : this.optionalVar(idx);
  }

  /** @return a Var from this processor. May be null if out of bounds. */
  optionalVar(index: number): LVar | null {
    return index < 0 || index >= this.vars.length ? null : this.vars[index];
  }

  //endregion
}

//endregion

//region ------------------------------------------------------------------ LStatement base + field specs

/** A statement is an intermediate representation of an instruction (used for (de)serialization). */
export abstract class LStatement {
  privileged(): boolean { return false; }
  /** If true, this statement is considered useless with privileged processors. */
  nonPrivileged(): boolean { return false; }
  hidden(): boolean { return false; }
  afterRead(): void { /* hook */ }

  abstract build(builder: LAssembler): LInstruction | null;

  write(out: StringBuilder): void {
    LogicIO.write(this, out);
  }

  copy(): LStatement | null {
    const build = new StringBuilder();
    this.write(build);
    // assume privileged when copying (validated on load anyway)
    const read = LAssembler.read(build.toString(), true);
    return read.length === 0 ? null : read[0];
  }
}

export type FieldKind = 'str' | 'int' | 'bool' | 'enum';

export interface FieldSpec {
  name: string;
  kind: FieldKind;
  /** For enum fields: name → instance (null = invalid). */
  valueOf?: (name: string) => unknown;
}

export interface StatementSpec {
  keyword: string;
  create: () => LStatement;
  /** Java field declaration order. */
  fields: FieldSpec[];
}

const statementSpecsByCtor = new Map<unknown, StatementSpec>();
const statementSpecsByKeyword = new Map<string, StatementSpec>();

function str(name: string): FieldSpec { return { name, kind: 'str' }; }
function int(name: string): FieldSpec { return { name, kind: 'int' }; }
function bool(name: string): FieldSpec { return { name, kind: 'bool' }; }
function enumF(name: string, valueOf: (name: string) => unknown): FieldSpec {
  return { name, kind: 'enum', valueOf };
}

/** Registers a statement class (mirrors @RegisterStatement). */
function register(ctor: new () => LStatement, keyword: string, fields: FieldSpec[]): void {
  const spec: StatementSpec = { keyword, create: () => new ctor(), fields };
  statementSpecsByCtor.set(ctor, spec);
  statementSpecsByKeyword.set(keyword, spec);
}

/** Integer.valueOf port for statement int fields (throws on invalid). */
function parseIntStrict(tok: string): number {
  // Integer.valueOf accepts an optional sign and decimal digits only
  if (!/^[+-]?[0-9]+$/.test(tok)) throw new Error(`For input string: "${tok}"`);
  const v = Number(tok);
  if (v > 2147483647 || v < -2147483648) throw new Error(`For input string: "${tok}"`);
  return v;
}

/** Generated LogicIO port: keyword → statement, fields in declaration order. */
export const LogicIO = {
  /** Reads a statement from tokens; returns null for unknown keywords; throws on bad fields. */
  read(tokens: string[], length: number): LStatement | null {
    const entry = statementSpecsByKeyword.get(tokens[0]);
    if (!entry) return null;
    const st = entry.create();
    const obj = st as unknown as Record<string, unknown>;
    let i = 0;
    for (const f of entry.fields) {
      if (length > i + 1) {
        const tok = tokens[i + 1];
        switch (f.kind) {
          case 'str': obj[f.name] = tok; break;
          case 'int': obj[f.name] = parseIntStrict(tok); break;
          case 'bool': obj[f.name] = tok.toLowerCase() === 'true'; break; // Boolean.valueOf
          case 'enum': {
            const v = f.valueOf!(tok);
            if (v == null) throw new Error(`No enum constant: "${tok}"`);
            obj[f.name] = v;
            break;
          }
        }
      }
      i++;
    }
    st.afterRead();
    return st;
  },

  /** Writes a statement as mlog text. */
  write(st: LStatement, out: StringBuilder): void {
    const entry = statementSpecsByCtor.get((st as object).constructor);
    if (!entry) throw new Error('Unregistered statement: ' + String(st));
    out.append(entry.keyword);
    const obj = st as unknown as Record<string, unknown>;
    for (const f of entry.fields) {
      out.append(' ');
      const v = obj[f.name];
      if (f.kind === 'bool') out.append(v ? 'true' : 'false');
      else if (f.kind === 'int') out.append(String(Math.trunc(v as number)));
      else if (f.kind === 'enum') out.append((v as Named).name);
      else out.append(String(v ?? ''));
    }
  },

  /** All registered statement keywords in registration order (editor UI). */
  allKeywords(): string[] {
    return [...statementSpecsByKeyword.keys()];
  },
};

//endregion

//region ------------------------------------------------------------------ statements

/** `noop` — replaces invalid statements. */
export class InvalidStatement extends LStatement {
  build(_builder: LAssembler): LInstruction | null {
    return new NoopI();
  }
}
register(InvalidStatement, 'noop', []);

/** `read` */
export class ReadStatement extends LStatement {
  output = 'result';
  target = 'cell1';
  address = '0';

  build(builder: LAssembler): LInstruction | null {
    return new ReadI(builder.var(this.target), builder.var(this.address), builder.var(this.output));
  }
}
register(ReadStatement, 'read', [str('output'), str('target'), str('address')]);

/** `write` */
export class WriteStatement extends LStatement {
  input = 'result';
  target = 'cell1';
  address = '0';

  build(builder: LAssembler): LInstruction | null {
    return new WriteI(builder.var(this.target), builder.var(this.address), builder.var(this.input));
  }
}
register(WriteStatement, 'write', [str('input'), str('target'), str('address')]);

/** `draw` — all 16 graphics types. */
export class DrawStatement extends LStatement {
  type: GraphicsTypeE = GraphicsType.clear;
  x = '0';
  y = '0';
  p1 = '0';
  p2 = '0';
  p3 = '0';
  p4 = '0';

  afterRead(): void {
    // 0 constant alpha for colors is not allowed
    if (this.type === GraphicsType.color && this.p2 === '0') {
      this.p2 = '255';
    }

    if (this.type === GraphicsType.print && nameToAlignHas(this.p1)) {
      this.p1 = '@' + this.p1;
    }
  }

  build(builder: LAssembler): LInstruction | null {
    const ord = graphicsTypeOrdinal.get(this.type.name) ?? 0;
    return new DrawI(ord, builder.var(this.x), builder.var(this.y), builder.var(this.p1),
      builder.var(this.p2), builder.var(this.p3), builder.var(this.p4));
  }
}
register(DrawStatement, 'draw', [
  enumF('type', graphicsTypeValueOf), str('x'), str('y'), str('p1'), str('p2'), str('p3'), str('p4'),
]);

function nameToAlignHas(name: string): boolean {
  // LStatement.nameToAlign.get(p1) != null
  return ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'].includes(name);
}

/** `print` */
export class PrintStatement extends LStatement {
  value = '"frog"';

  build(builder: LAssembler): LInstruction | null {
    return new PrintI(builder.var(this.value));
  }
}
register(PrintStatement, 'print', [str('value')]);

/** `printchar` */
export class PrintCharStatement extends LStatement {
  value = '65';

  build(builder: LAssembler): LInstruction | null {
    return new PrintCharI(builder.var(this.value));
  }
}
register(PrintCharStatement, 'printchar', [str('value')]);

/** `format` */
export class FormatStatement extends LStatement {
  value = '"frog"';

  build(builder: LAssembler): LInstruction | null {
    return new FormatI(builder.var(this.value));
  }
}
register(FormatStatement, 'format', [str('value')]);

/** `drawflush` */
export class DrawFlushStatement extends LStatement {
  target = 'display1';

  build(builder: LAssembler): LInstruction | null {
    return new DrawFlushI(builder.var(this.target));
  }
}
register(DrawFlushStatement, 'drawflush', [str('target')]);

/** `printflush` */
export class PrintFlushStatement extends LStatement {
  target = 'message1';

  build(builder: LAssembler): LInstruction | null {
    return new PrintFlushI(builder.var(this.target));
  }
}
register(PrintFlushStatement, 'printflush', [str('target')]);

/** `getlink` */
export class GetLinkStatement extends LStatement {
  output = 'result';
  address = '0';

  build(builder: LAssembler): LInstruction | null {
    return new GetLinkI(builder.var(this.output), builder.var(this.address));
  }
}
register(GetLinkStatement, 'getlink', [str('output'), str('address')]);

/** `control` */
export class ControlStatement extends LStatement {
  type: LAccessE = LAccess.enabled;
  target = 'block1';
  p1 = '0';
  p2 = '0';
  p3 = '0';
  p4 = '0';

  build(builder: LAssembler): LInstruction | null {
    return new ControlI(this.type, builder.var(this.target), builder.var(this.p1),
      builder.var(this.p2), builder.var(this.p3), builder.var(this.p4));
  }
}
register(ControlStatement, 'control', [
  enumF('type', lAccessValueOf), str('target'), str('p1'), str('p2'), str('p3'), str('p4'),
]);

/** `radar` — base of `uradar`. */
export class RadarStatement extends LStatement {
  target1: RadarTargetE = RadarTarget.enemy;
  target2: RadarTargetE = RadarTarget.any;
  target3: RadarTargetE = RadarTarget.any;
  sort: RadarSortE = RadarSort.distance;
  radar = 'turret1';
  sortOrder = '1';
  output = 'result';

  build(builder: LAssembler): LInstruction | null {
    return new RadarI(this.target1, this.target2, this.target3, this.sort,
      builder.var(this.radar), builder.var(this.sortOrder), builder.var(this.output));
  }
}
register(RadarStatement, 'radar', [
  enumF('target1', radarTargetValueOf), enumF('target2', radarTargetValueOf),
  enumF('target3', radarTargetValueOf), enumF('sort', radarSortValueOf),
  str('radar'), str('sortOrder'), str('output'),
]);

/** `sensor` */
export class SensorStatement extends LStatement {
  to = 'result';
  from = 'block1';
  type = '@copper';

  build(builder: LAssembler): LInstruction | null {
    return new SenseI(builder.var(this.from), builder.var(this.to), builder.var(this.type));
  }
}
register(SensorStatement, 'sensor', [str('to'), str('from'), str('type')]);

/** `set` */
export class SetStatement extends LStatement {
  to = 'result';
  from = '0';

  build(builder: LAssembler): LInstruction | null {
    return new SetI(builder.var(this.from), builder.var(this.to));
  }
}
register(SetStatement, 'set', [str('to'), str('from')]);

/** `op` */
export class OperationStatement extends LStatement {
  op: LogicOp = LogicOp.add;
  dest = 'result';
  a = 'a';
  b = 'b';

  build(builder: LAssembler): LInstruction | null {
    return new OpI(this.op, builder.var(this.a), builder.var(this.b), builder.var(this.dest));
  }
}
register(OperationStatement, 'op', [enumF('op', logicOpValueOf), str('dest'), str('a'), str('b')]);

/** `select` */
export class SelectStatement extends LStatement {
  result = 'result';
  op: ConditionOp = ConditionOp.notEqual;
  comp0 = 'x';
  comp1 = 'false';
  a = 'a';
  b = 'b';

  build(builder: LAssembler): LInstruction | null {
    return new SelectI(this.op, builder.var(this.result), builder.var(this.comp0),
      builder.var(this.comp1), builder.var(this.a), builder.var(this.b));
  }
}
register(SelectStatement, 'select', [
  str('result'), enumF('op', conditionOpValueOf), str('comp0'), str('comp1'), str('a'), str('b'),
]);

/** `wait` */
export class WaitStatement extends LStatement {
  value = '0.5';

  build(builder: LAssembler): LInstruction | null {
    return new WaitI(builder.var(this.value));
  }
}
register(WaitStatement, 'wait', [str('value')]);

/** `stop` */
export class StopStatement extends LStatement {
  build(_builder: LAssembler): LInstruction | null {
    return new StopI();
  }
}
register(StopStatement, 'stop', []);

/** `lookup` */
export class LookupStatement extends LStatement {
  type: string = 'item';
  result = 'result';
  id = '0';

  build(builder: LAssembler): LInstruction | null {
    return new LookupI(builder.var(this.result), builder.var(this.id),
      lookupTypeOrdinal(this.type));
  }
}
register(LookupStatement, 'lookup', [str('type'), str('result'), str('id')]);

function lookupTypeOrdinal(name: string): number {
  // ContentType.valueOf — any valid content type name
  const ord = ['item', 'block', 'mech_UNUSED', 'bullet', 'liquid', 'status', 'unit', 'weather',
    'effect_UNUSED', 'sector', 'loadout_UNUSED', 'typeid_UNUSED', 'error', 'planet',
    'ammo_UNUSED', 'team', 'unitCommand', 'unitStance'].indexOf(name);
  return ord;
}

/** `packcolor` */
export class PackColorStatement extends LStatement {
  result = 'result';
  r = '1';
  g = '0';
  b = '0';
  a = '1';

  build(builder: LAssembler): LInstruction | null {
    return new PackColorI(builder.var(this.result), builder.var(this.r),
      builder.var(this.g), builder.var(this.b), builder.var(this.a));
  }
}
register(PackColorStatement, 'packcolor', [str('result'), str('r'), str('g'), str('b'), str('a')]);

/** `unpackcolor` */
export class UnpackColorStatement extends LStatement {
  r = 'r';
  g = 'g';
  b = 'b';
  a = 'a';
  value = 'color';

  build(builder: LAssembler): LInstruction | null {
    return new UnpackColorI(builder.var(this.r), builder.var(this.g), builder.var(this.b),
      builder.var(this.a), builder.var(this.value));
  }
}
register(UnpackColorStatement, 'unpackcolor', [str('r'), str('g'), str('b'), str('a'), str('value')]);

/** `end` */
export class EndStatement extends LStatement {
  build(_builder: LAssembler): LInstruction | null {
    return new EndI();
  }
}
register(EndStatement, 'end', []);

/** `jump` */
export class JumpStatement extends LStatement {
  destIndex = 0;
  op: ConditionOp = ConditionOp.notEqual;
  value = 'x';
  compare = 'false';

  build(builder: LAssembler): LInstruction | null {
    return new JumpI(this.op, builder.var(this.value), builder.var(this.compare), this.destIndex);
  }
}
register(JumpStatement, 'jump', [int('destIndex'), enumF('op', conditionOpValueOf), str('value'), str('compare')]);

/** `ubind` */
export class UnitBindStatement extends LStatement {
  type = '@poly';

  build(builder: LAssembler): LInstruction | null {
    return new UnitBindI(builder.var(this.type));
  }
}
register(UnitBindStatement, 'ubind', [str('type')]);

/** `ucontrol` */
export class UnitControlStatement extends LStatement {
  type: LUnitControlE = LUnitControl.move;
  p1 = '0';
  p2 = '0';
  p3 = '0';
  p4 = '0';
  p5 = '0';

  build(builder: LAssembler): LInstruction | null {
    return new UnitControlI(this.type, builder.var(this.p1), builder.var(this.p2),
      builder.var(this.p3), builder.var(this.p4), builder.var(this.p5));
  }
}
register(UnitControlStatement, 'ucontrol', [
  enumF('type', lUnitControlValueOf), str('p1'), str('p2'), str('p3'), str('p4'), str('p5'),
]);

/** `uradar` — radar from the bound unit. */
export class UnitRadarStatement extends RadarStatement {
  constructor() {
    super();
    this.radar = '0';
  }

  build(builder: LAssembler): LInstruction | null {
    return new RadarI(this.target1, this.target2, this.target3, this.sort,
      builder.var('@unit'), builder.var(this.sortOrder), builder.var(this.output));
  }
}
register(UnitRadarStatement, 'uradar', [
  enumF('target1', radarTargetValueOf), enumF('target2', radarTargetValueOf),
  enumF('target3', radarTargetValueOf), enumF('sort', radarSortValueOf),
  str('radar'), str('sortOrder'), str('output'),
]);

/** `ulocate` */
export class UnitLocateStatement extends LStatement {
  locate: Named = LLocate.building;
  flag: Named = BlockFlag.core;
  enemy = 'true';
  ore = '@copper';
  outX = 'outx';
  outY = 'outy';
  outFound = 'found';
  outBuild = 'building';

  build(builder: LAssembler): LInstruction | null {
    return new UnitLocateI(this.locate, this.flag, builder.var(this.enemy), builder.var(this.ore),
      builder.var(this.outX), builder.var(this.outY), builder.var(this.outFound), builder.var(this.outBuild));
  }
}
register(UnitLocateStatement, 'ulocate', [
  enumF('locate', lLocateValueOf), enumF('flag', blockFlagValueOf), str('enemy'), str('ore'),
  str('outX'), str('outY'), str('outFound'), str('outBuild'),
]);

/** `query` (privileged) */
export class QueryStatement extends LStatement {
  shape: Named = QueryShape.circle;
  type: Named = QueryType.unit;
  team = 'null';
  x = '0';
  y = '0';
  w = '10';
  h = '10';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new QueryI(this.shape, this.type, builder.var(this.team), builder.var(this.x),
      builder.var(this.y), builder.var(this.w), builder.var(this.h));
  }
}
register(QueryStatement, 'query', [
  enumF('shape', queryShapeValueOf), enumF('type', queryTypeValueOf),
  str('team'), str('x'), str('y'), str('w'), str('h'),
]);

/** `getblock` (privileged) */
export class GetBlockStatement extends LStatement {
  layer: Named = TileLayer.block;
  result = 'result';
  x = '0';
  y = '0';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new GetBlockI(builder.var(this.x), builder.var(this.y), builder.var(this.result), this.layer);
  }
}
register(GetBlockStatement, 'getblock', [enumF('layer', tileLayerValueOf), str('result'), str('x'), str('y')]);

/** `setblock` (privileged) */
export class SetBlockStatement extends LStatement {
  layer: Named = TileLayer.block;
  block = '@air';
  x = '0';
  y = '0';
  team = '@derelict';
  rotation = '0';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new SetBlockI(builder.var(this.x), builder.var(this.y), builder.var(this.block),
      builder.var(this.team), builder.var(this.rotation), this.layer);
  }
}
register(SetBlockStatement, 'setblock', [
  enumF('layer', tileLayerValueOf), str('block'), str('x'), str('y'), str('team'), str('rotation'),
]);

/** `spawn` (privileged) */
export class SpawnUnitStatement extends LStatement {
  type = '@dagger';
  x = '10';
  y = '10';
  rotation = '90';
  team = '@sharded';
  result = 'result';
  effect = 'true';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new SpawnUnitI(builder.var(this.type), builder.var(this.x), builder.var(this.y),
      builder.var(this.rotation), builder.var(this.team), builder.var(this.result), builder.var(this.effect));
  }
}
register(SpawnUnitStatement, 'spawn', [
  str('type'), str('x'), str('y'), str('rotation'), str('team'), str('result'), str('effect'),
]);

/** `bullet` (privileged) */
export class SpawnBulletStatement extends LStatement {
  result = 'result';
  from = '@dagger';
  index = '0';
  x = 'x';
  y = 'y';
  rotation = 'angle';
  team = 'null';
  owner = 'null';
  damage = '-1';
  velocityScl = '1';
  lifeScl = '1';
  aimX = '-1';
  aimY = '-1';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new SpawnBulletI(builder.var(this.result), builder.var(this.from), builder.var(this.index),
      builder.var(this.x), builder.var(this.y), builder.var(this.rotation), builder.var(this.team),
      builder.var(this.owner), builder.var(this.damage), builder.var(this.velocityScl),
      builder.var(this.lifeScl), builder.var(this.aimX), builder.var(this.aimY));
  }
}
register(SpawnBulletStatement, 'bullet', [
  str('result'), str('from'), str('index'), str('x'), str('y'), str('rotation'), str('team'),
  str('owner'), str('damage'), str('velocityScl'), str('lifeScl'), str('aimX'), str('aimY'),
]);

/** `status` (privileged) */
export class ApplyStatusStatement extends LStatement {
  clear = false;
  effect = 'wet';
  unit = 'unit';
  duration = '10';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new ApplyEffectI(this.clear, this.effect, builder.var(this.unit), builder.var(this.duration));
  }
}
register(ApplyStatusStatement, 'status', [bool('clear'), str('effect'), str('unit'), str('duration')]);

/** `weathersense` (privileged) */
export class WeatherSenseStatement extends LStatement {
  to = 'result';
  weather = '@rain';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new SenseWeatherI(builder.var(this.weather), builder.var(this.to));
  }
}
register(WeatherSenseStatement, 'weathersense', [str('to'), str('weather')]);

/** `weatherset` (privileged) */
export class WeatherSetStatement extends LStatement {
  weather = '@rain';
  state = 'true';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new SetWeatherI(builder.var(this.weather), builder.var(this.state));
  }
}
register(WeatherSetStatement, 'weatherset', [str('weather'), str('state')]);

/** `spawnwave` (privileged) */
export class SpawnWaveStatement extends LStatement {
  x = '10';
  y = '10';
  natural = 'false';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new SpawnWaveI(builder.var(this.natural), builder.var(this.x), builder.var(this.y));
  }
}
register(SpawnWaveStatement, 'spawnwave', [str('x'), str('y'), str('natural')]);

/** `setrule` (privileged) */
export class SetRuleStatement extends LStatement {
  rule: Named = LogicRule.waveSpacing;
  value = '10';
  p1 = '0';
  p2 = '0';
  p3 = '100';
  p4 = '100';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new SetRuleI(this.rule, builder.var(this.value), builder.var(this.p1),
      builder.var(this.p2), builder.var(this.p3), builder.var(this.p4));
  }
}
register(SetRuleStatement, 'setrule', [
  enumF('rule', logicRuleValueOf), str('value'), str('p1'), str('p2'), str('p3'), str('p4'),
]);

/** `message` (privileged) */
export class FlushMessageStatement extends LStatement {
  type: Named = MessageType.announce;
  duration = '3';
  outSuccess = '@wait';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new FlushMessageI(this.type, builder.var(this.duration), builder.var(this.outSuccess));
  }
}
register(FlushMessageStatement, 'message', [enumF('type', messageTypeValueOf), str('duration'), str('outSuccess')]);

/** `cutscene` (privileged) */
export class CutsceneStatement extends LStatement {
  action: Named = CutsceneAction.pan;
  p1 = '100';
  p2 = '100';
  p3 = '0.06';
  p4 = '0';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new CutsceneI(this.action, builder.var(this.p1), builder.var(this.p2),
      builder.var(this.p3), builder.var(this.p4));
  }
}
register(CutsceneStatement, 'cutscene', [
  enumF('action', cutsceneActionValueOf), str('p1'), str('p2'), str('p3'), str('p4'),
]);

/** `effect` (privileged) */
export class EffectStatement extends LStatement {
  type = 'warn';
  x = '0';
  y = '0';
  sizerot = '2';
  color = '%ffaaff';
  data = '';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new EffectI(currentEnv.effects.get(this.type), builder.var(this.x), builder.var(this.y),
      builder.var(this.sizerot), builder.var(this.color), builder.var(this.data));
  }
}
register(EffectStatement, 'effect', [str('type'), str('x'), str('y'), str('sizerot'), str('color'), str('data')]);

/** `explosion` (privileged) */
export class ExplosionStatement extends LStatement {
  team = '@crux';
  x = '0';
  y = '0';
  radius = '5';
  damage = '50';
  air = 'true';
  ground = 'true';
  pierce = 'false';
  effect = 'true';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new ExplosionI(builder.var(this.team), builder.var(this.x), builder.var(this.y),
      builder.var(this.radius), builder.var(this.damage), builder.var(this.air),
      builder.var(this.ground), builder.var(this.pierce), builder.var(this.effect));
  }
}
register(ExplosionStatement, 'explosion', [
  str('team'), str('x'), str('y'), str('radius'), str('damage'), str('air'), str('ground'),
  str('pierce'), str('effect'),
]);

/** `setrate` (privileged) */
export class SetRateStatement extends LStatement {
  amount = '10';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new SetRateI(builder.var(this.amount));
  }
}
register(SetRateStatement, 'setrate', [str('amount')]);

/** `fetch` (privileged) */
export class FetchStatement extends LStatement {
  type: Named = FetchType.unit;
  result = 'result';
  team = '@sharded';
  index = '0';
  extra = '@conveyor';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new FetchI(this.type, builder.var(this.result), builder.var(this.team),
      builder.var(this.extra), builder.var(this.index));
  }
}
register(FetchStatement, 'fetch', [
  enumF('type', fetchTypeValueOf), str('result'), str('team'), str('index'), str('extra'),
]);

/** `sync` (privileged) */
export class SyncStatement extends LStatement {
  variable = 'var';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new SyncI(builder.var(this.variable));
  }
}
register(SyncStatement, 'sync', [str('variable')]);

/** `clientdata` (privileged, hidden) */
export class ClientDataStatement extends LStatement {
  channel = '"frog"';
  value = '"bar"';
  reliable = '0';

  privileged(): boolean { return true; }
  hidden(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    if (!currentEnv.state.rules.allowLogicData) return null;
    return new ClientDataI(builder.var(this.channel), builder.var(this.value), builder.var(this.reliable));
  }
}
register(ClientDataStatement, 'clientdata', [str('channel'), str('value'), str('reliable')]);

/** `getflag` (privileged) */
export class GetFlagStatement extends LStatement {
  result = 'result';
  flag = '"flag"';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new GetFlagI(builder.var(this.result), builder.var(this.flag));
  }
}
register(GetFlagStatement, 'getflag', [str('result'), str('flag')]);

/** `setflag` (privileged) */
export class SetFlagStatement extends LStatement {
  flag = '"flag"';
  value = 'true';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new SetFlagI(builder.var(this.flag), builder.var(this.value));
  }
}
register(SetFlagStatement, 'setflag', [str('flag'), str('value')]);

/** `setprop` (privileged) */
export class SetPropStatement extends LStatement {
  type = '@copper';
  of = 'block1';
  value = '0';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new SetPropI(builder.var(this.type), builder.var(this.of), builder.var(this.value));
  }
}
register(SetPropStatement, 'setprop', [str('type'), str('of'), str('value')]);

/** `playsound` (privileged) */
export class PlaySoundStatement extends LStatement {
  positional = false;
  id = '@sfx-shoot';
  volume = '1';
  pitch = '1';
  pan = '0';
  x = '@thisx';
  y = '@thisy';
  limit = 'true';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new PlaySoundI(this.positional, builder.var(this.id), builder.var(this.volume),
      builder.var(this.pitch), builder.var(this.pan), builder.var(this.x), builder.var(this.y),
      builder.var(this.limit));
  }
}
register(PlaySoundStatement, 'playsound', [
  bool('positional'), str('id'), str('volume'), str('pitch'), str('pan'), str('x'), str('y'), str('limit'),
]);

/** `playmusic` (privileged) */
export class PlayMusicStatement extends LStatement {
  name = '"game1"';
  interrupt = 'true';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new PlayMusicI(builder.var(this.name), builder.var(this.interrupt));
  }
}
register(PlayMusicStatement, 'playmusic', [str('name'), str('interrupt')]);

/** `setmarker` (privileged) */
export class SetMarkerStatement extends LStatement {
  type: LMarkerControlE = LMarkerControl.pos;
  id = '0';
  p1 = '0';
  p2 = '0';
  p3 = '0';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new SetMarkerI(this.type, builder.var(this.id), builder.var(this.p1),
      builder.var(this.p2), builder.var(this.p3));
  }
}
register(SetMarkerStatement, 'setmarker', [
  enumF('type', lMarkerControlValueOf), str('id'), str('p1'), str('p2'), str('p3'),
]);

/** `makemarker` (privileged) */
export class MakeMarkerStatement extends LStatement {
  type = 'shape';
  id = '0';
  x = '0';
  y = '0';
  replace = 'true';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new MakeMarkerI(this.type, builder.var(this.id), builder.var(this.x),
      builder.var(this.y), builder.var(this.replace));
  }
}
register(MakeMarkerStatement, 'makemarker', [str('type'), str('id'), str('x'), str('y'), str('replace')]);

/** `localeprint` (privileged) */
export class LocalePrintStatement extends LStatement {
  value = '"name"';

  privileged(): boolean { return true; }

  build(builder: LAssembler): LInstruction | null {
    return new LocalePrintI(builder.var(this.value));
  }
}
register(LocalePrintStatement, 'localeprint', [str('value')]);

/** All registered statement types (LogicIO.allStatements equivalent for the editor). */
export function allStatements(): LStatement[] {
  return [...statementSpecsByKeyword.values()].map((s) => s.create());
}

//endregion
