/**
 * plans.ts — unit build-plan side-module (W10-C4b-R2, gap G8).
 *
 * Java keeps a `Queue<BuildPlan> plans` on every builder unit (BuilderComp)
 * and drives construction in BuilderComp.updateBuildLogic → ConstructBuild.
 * The port's Unit only has a stub `plans` array for the logic executor
 * (ucontrol), so this module is the AI-side equivalent of BuilderComp's plan
 * storage + the build/break execution loop:
 *
 * SOURCES:
 *   mindustry/core/src/mindustry/entities/units/BuildPlan.java   (plan shape)
 *   mindustry/core/src/mindustry/entities/comp/BuilderComp.java
 *     (addBuild L272-296, validatePlans L50-70, updateBuildLogic L78-215,
 *      shouldSkip L262-266, activelyBuilding L300-309, buildPlan L312-314)
 *   mindustry/core/src/mindustry/world/Build.java
 *     (validPlaceIgnoreUnits / contactsShallows / checkNoUnitOverlap / validBreak)
 *   mindustry/core/src/mindustry/world/blocks/ConstructBlock.java
 *     (construct / deconstruct item accounting — same inlined form the port's
 *      inputhandler uses for the player's plans, see inputhandler.ts L1488-1607)
 *
 * WEB-PORT NOTES / DEVIATIONS:
 *  - Plans live in a WeakMap<Unit, AIBuildPlan[]> (the registry pattern of
 *    ai/index.ts) instead of on the unit: entities/unit.ts is orchestrator-
 *    owned and its `plans` field is the logic executor's. `unit.clearBuilding()`
 *    does NOT clear these — use clearPlans(unit); CommandAI.commandWith()
 *    does (see command-ai.ts).
 *  - No ConstructBuild world blocks: like the player's plans
 *    (inputhandler.updateBuildPlans), progress/accounting is per-plan instead
 *    of shared per-tile. Two builders on one tile therefore progress
 *    independently (documented port-wide convention).
 *  - Java's construct progress `bs` uses ConstructBuild.buildCost; the port
 *    convention is block.buildTime (inputhandler L1460/L1479) scaled by the
 *    unit's buildSpeed/buildSpeedMultiplier (Java BuilderComp L195).
 *  - The multi-plan "rotate the queue to find one in range" loop
 *    (BuilderComp L127-153) is simplified: plans out of range are skipped in
 *    order, like the port's player plan loop.
 *  - `block.unlockedNowHost()` (L166) is approximated with the port's tech
 *    lock: state.rules.revealedBlocks / isBannedBlock (same filter the
 *    player's validPlace uses); campaign-locked blocks are not AI-built.
 */
import { getSound } from '@/game/arc/audio/audio';
import { state } from '@/game/mindustry/core/state';
import { Events, BlockBuildBeginEvent, BlockBuildEndEvent } from '@/game/mindustry/core/events';
import { Team } from '@/game/mindustry/core/teams';
import { Vars } from '@/game/mindustry/core/vars';
import { world } from '@/game/mindustry/world/world';
import { Geometry } from '@/game/mindustry/world/tile';
import type { FloorBlock, Tile } from '@/game/mindustry/world/tile';
// W15-P1 (F8b patches): floor placement branch — runtime instanceof, hence a
// VALUE import (aliased: FloorBlock the TYPE above is the structural tile.ts
// type; FloorBlockDef is the blocks-def class actual floors instantiate).
import { FloorBlock as FloorBlockDef, OverlayFloorBlock } from '@/game/mindustry/content/blocks-def';
import { Liquids } from '@/game/mindustry/content/liquids';
import { BuildVisibility } from '@/game/mindustry/world/block';
import { Groups, Angles2 } from '@/game/mindustry/entities/groups';
import { Fx } from '@/game/mindustry/entities/effects';
import type { Block } from '@/game/mindustry/world/block';
import type { Building } from '@/game/mindustry/world/building';
import type { Unit } from '@/game/mindustry/entities/unit';
import type { Item } from '@/game/mindustry/type/types';

const { tilesize } = Vars;

// ---------------------------------------------------------------------------
// BuildPlan (mindustry/entities/units/BuildPlan.java)
// ---------------------------------------------------------------------------

/** Java BuildPlan + the ConstructBuild accounting fields (port convention). */
export class AIBuildPlan {
  x: number;
  y: number;
  rotation: number;
  block: Block | null;
  breaking: boolean;
  config: unknown = null;

  /** Last progress (0..1 for place plans; 1..0 for break plans). */
  progress = 0;
  /** Whether construction has started for this plan. */
  initialized = false;
  stuck = false;

  /** ConstructBuild accounting state (inputhandler BuildPlan pattern). */
  acc: number[] = [];
  totalAcc: number[] = [];
  itemsLeft: number[] = [];

  constructor(x: number, y: number, rotation?: number, block?: Block | null, config?: unknown) {
    this.x = x;
    this.y = y;
    if (block !== undefined && block !== null) {
      this.rotation = rotation ?? 0;
      this.block = block;
      this.breaking = false;
      this.config = config ?? null;
    } else {
      // remove plan (Java BuildPlan(int, int) ctor)
      this.rotation = -1;
      const tile = world.tile(x, y);
      this.block = tile !== null ? tile.block : null;
      this.breaking = true;
    }
  }

  /** Java BuildPlan.initAccumulators equivalent (inputhandler L153-164). */
  initAccumulators(): void {
    const reqs = this.block?.requirements ?? [];
    this.acc = new Array<number>(reqs.length).fill(0);
    this.totalAcc = new Array<number>(reqs.length).fill(0);
    // setConstruct fills itemsLeft with the full amounts; setDeconstruct
    // ZERO-fills it (refund = target - itemsLeft).
    this.itemsLeft = this.breaking
      ? new Array<number>(reqs.length).fill(0)
      : reqs.map((s) => Math.round(s.amount * state.rules.buildCostMultiplier));
  }

  tile(): Tile | null {
    return world.tile(this.x, this.y);
  }

  /** World position (Java BuildPlan.drawx/drawy). */
  drawx(): number { return this.x * tilesize + (this.block == null ? 0 : this.block.offset); }
  drawy(): number { return this.y * tilesize + (this.block == null ? 0 : this.block.offset); }
}

// ---------------------------------------------------------------------------
// Per-unit plan queue (Java BuilderComp.plans — WeakMap side-storage)
// ---------------------------------------------------------------------------

/** Java BuilderComp.plans (Queue<BuildPlan>) — per-unit side storage. */
const unitPlans = new WeakMap<Unit, AIBuildPlan[]>();

/** The unit's plan queue (created lazily; mutations go through the helpers). */
export function plansOf(unit: Unit): AIBuildPlan[] {
  let plans = unitPlans.get(unit);
  if (plans === undefined) {
    plans = [];
    unitPlans.set(unit, plans);
  }
  return plans;
}

/** Java BuilderComp.buildPlan (L312-314) — the first plan, or null. */
export function buildPlan(unit: Unit): AIBuildPlan | null {
  const plans = unitPlans.get(unit);
  return plans != null && plans.length > 0 ? plans[0] : null;
}

/** Java BuilderComp.isBuilding (L256-258) — place queue contains items. */
export function hasUnitPlans(unit: Unit): boolean {
  const plans = unitPlans.get(unit);
  return plans != null && plans.length > 0;
}

/**
 * Java BuilderComp.activelyBuilding (L300-309): building is enabled and the
 * head plan is within buildRange (editor/infinite skips the range check).
 */
export function activelyBuilding(unit: Unit): boolean {
  if (!hasUnitPlans(unit)) return false;
  if (!unit.updateBuilding) return false;
  const plan = buildPlan(unit);
  if (!state.isEditor && plan != null &&
    !unit.within(plan.drawx(), plan.drawy(), state.rules.infiniteResources ? Number.MAX_VALUE : unit.type.buildRange)) {
    return false;
  }
  return true;
}

/** Java BuilderComp.clearBuilding (L267-269). */
export function clearPlans(unit: Unit): void {
  const plans = unitPlans.get(unit);
  if (plans != null) plans.length = 0;
}

/**
 * Java BuilderComp.addBuild (L272-296): queue a plan, replacing any existing
 * plan on the same tile, at the tail (or head when tail = false).
 */
export function addBuild(unit: Unit, place: AIBuildPlan, tail = true): void {
  if (!unit.canBuild()) return;

  const plans = plansOf(unit);
  for (let i = 0; i < plans.length; i++) {
    if (plans[i].x === place.x && plans[i].y === place.y) {
      plans.splice(i, 1);
      break;
    }
  }
  if (tail) {
    plans.push(place);
  } else {
    plans.unshift(place);
  }
}

/** Java BuilderComp.removeBuild (L246-253). */
export function removeBuild(unit: Unit, x: number, y: number, breaking: boolean): void {
  const plans = unitPlans.get(unit);
  if (plans == null) return;
  const idx = plans.findIndex((p) => p.breaking === breaking && p.x === x && p.y === y);
  if (idx !== -1) plans.splice(idx, 1);
}

/** plans.removeFirst() (Java Seq/Queue idiom used all over BuilderAI). */
export function removeFirstPlan(unit: Unit): void {
  plansOf(unit).shift();
}

// ---------------------------------------------------------------------------
// Build.validPlace / validBreak (mindustry/world/Build.java) — team-parameterized
// (the inputhandler's copies are player-team-only; this is the same port of
// Build.java with the team passed in, plus checkNoUnitOverlap).
// ---------------------------------------------------------------------------

/**
 * Java Build.validPlaceIgnoreUnits + Build.validPlace's checkNoUnitOverlap
 * (Build.java; ported after inputhandler.validPlace L919-1009).
 */
export function validPlace(type: Block | null, team: Team, x: number, y: number, rotation: number): boolean {
  if (type == null) return false;

  // visibility + banned blocks (Java Build.java L194-196: the checkVisible
  // branch also refuses !type.environmentBuildable() — erekir-only blocks on
  // serpulo maps. W15-P1, F8b patch #3.)
  if (!state.rules.editor) {
    const visible = type.buildVisibility !== BuildVisibility.hidden || state.rules.revealedBlocks.has(type.name);
    if (!visible || !type.environmentBuildable() || state.rules.isBannedBlock(type.name)) return false;
  }

  // enemy core build radius
  if (!state.rules.editor) {
    const wx = x * tilesize + type.offset;
    const wy = y * tilesize + type.offset;
    const r2 = state.rules.enemyCoreBuildRadius * state.rules.enemyCoreBuildRadius;
    for (const data of state.teams.getActive()) {
      if (data.team === team || data.team === Team.derelict) continue;
      for (const core of data.cores as Building[]) {
        if (Angles2.dist2(wx, wy, core.x, core.y) < r2) return false;
      }
    }
  }

  const tile = world.tile(x, y);
  if (tile === null) return false;

  if (!type.canPlaceOn(tile, team, rotation)) return false;

  // Java Build.java L224-227: floors have different checks — an overlay
  // replaces the overlay layer, other floors the floor layer; the same floor
  // already there → invalid (early return skips the building checks below).
  // W15-P1 (F8b patch #2; instanceof the blocks-def classes, not the block.ts
  // isFloor()/isOverlay() stubs — no block.ts↔blocks-def cycle).
  if (type instanceof FloorBlockDef) {
    return type instanceof OverlayFloorBlock ? tile.overlay !== type : tile.floor !== type;
  }

  // darkness check
  if (!type.ignoreBuildDarkness && world.getDarkness(x, y) >= 3) return false;

  if (!type.requiresWater && !contactsShallows(tile.x, tile.y, type) && !type.placeableLiquid) return false;

  // check limits for non-AI teams
  if (type.isOverPlacementLimit(team)) return false;

  const offsetx = -Math.trunc((type.size - 1) / 2);
  const offsety = -Math.trunc((type.size - 1) / 2);

  for (let dx = 0; dx < type.size; dx++) {
    for (let dy = 0; dy < type.size; dy++) {
      const wx = dx + offsetx + tile.x;
      const wy = dy + offsety + tile.y;

      const check = world.tile(wx, wy);
      if (
        check === null ||
        (type.size === 2 && world.getDarkness(wx, wy) >= 3) ||
        ((check.floor as FloorBlock).isDeep?.() === true && !type.floating && !type.requiresWater && !type.placeableLiquid) ||
        (!state.rules.derelictRepair && check.team() === Team.derelict && check.build !== null) ||
        (type === check.block && check.build !== null && rotation === check.build.rotation && type.rotate) ||
        !check.interactable(team) ||
        (!check.floor.placeableOn && !type.ignoreBuildDarkness) ||
        !(type.canReplace(check.block) || (check.build !== null && check.build.canBeReplaced(type)) || check.block.isAir() || check.block.alwaysReplace) ||
        (type.requiresWater && (check.floor as FloorBlock).liquidDrop !== Liquids.water)
      ) {
        return false;
      }
    }
  }

  if (!checkNoUnitOverlap(type, x, y)) return false;

  return true;
}

/** Build.checkNoUnitOverlap (inputhandler L991-1009). */
function checkNoUnitOverlap(type: Block, x: number, y: number): boolean {
  if (!type.solid && !type.solidifes) return true;

  const bx = x * tilesize + type.offset - (type.size * tilesize) / 2;
  const by = y * tilesize + type.offset - (type.size * tilesize) / 2;
  const bw = type.size * tilesize;
  const bh = type.size * tilesize;

  for (const u of Groups.unit.all) {
    if (u.dead || !u.added) continue;
    if (!(u.isGrounded() && u.type != null && !u.type.allowLegStep)) continue;
    const size = Math.min(u.hitSize * 0.66, 7.8);
    const hx = u.x - size / 2;
    const hy = u.y - size / 2;
    if (hx < bx + bw && hx + size > bx && hy < by + bh && hy + size > by) return false;
  }
  return true;
}

/** Build.contactsShallows (inputhandler L1012-1032). */
function contactsShallows(x: number, y: number, block: Block): boolean {
  if (block.isMultiblock()) {
    for (const point of block.getInsideEdges()) {
      const tile = world.tile(x + point.x, y + point.y);
      if (tile !== null && (tile.floor as FloorBlock).isDeep?.() !== true) return true;
    }
    for (const point of block.getEdges()) {
      const tile = world.tile(x + point.x, y + point.y);
      if (tile !== null && (tile.floor as FloorBlock).isDeep?.() !== true) return true;
    }
  } else {
    for (const point of Geometry.d4) {
      const tile = world.tile(x + point.x, y + point.y);
      if (tile !== null && (tile.floor as FloorBlock).isDeep?.() !== true) return true;
    }
    const tile = world.tile(x, y);
    return tile !== null && (tile.floor as FloorBlock).isDeep?.() !== true;
  }
  return false;
}

/** Java Build.validBreak (inputhandler L1035-1041) — team-parameterized. */
export function validBreak(team: Team, x: number, y: number): boolean {
  const tile = world.tile(x, y);
  return tile !== null && !tile.block.isAir() &&
    tile.block.canBreak(tile) &&
    (tile.breakable() || state.rules.allowEnvironmentDeconstruct) &&
    tile.interactable(team);
}

// ---------------------------------------------------------------------------
// Build execution (BuilderComp.updateBuildLogic + ConstructBuild) — the
// unit-driven twin of inputhandler.updateBuildPlans.
// ---------------------------------------------------------------------------

/**
 * Java BuilderComp.updateBuildLogic (L78-215) + ConstructBlock.construct /
 * deconstruct (inlined like inputhandler L1488-1607): advance the unit's plan
 * queue. Called from the unit update (integration diff — see report).
 */
export function updateUnitBuilding(unit: Unit): void {
  if (unit.type.buildSpeed <= 0) return;

  validatePlans(unit);

  if (!unit.updateBuilding || !unit.canBuild()) return;

  const plans = unitPlans.get(unit);
  if (plans == null || plans.length === 0) return;

  const team = unit.team;
  const core = unit.closestCore();
  const infinite = state.rules.infiniteResources || team.rules().infiniteResources;
  const finalPlaceDst = state.rules.infiniteResources ? Number.MAX_VALUE : unit.type.buildRange;

  if (core == null && !infinite) return;

  let count = 0;
  const maxPerFrame = infinite ? plans.length : 10;

  for (let i = 0; i < plans.length && count < maxPerFrame;) {
    const plan = plans[i];
    const tile = world.tile(plan.x, plan.y);
    count++;

    if (tile === null || plan.block == null) {
      plans.splice(i, 1);
      continue;
    }

    // range check (Java: !within(tile, finalPlaceDst) → skip this frame)
    if (!state.isEditor && !unit.within(plan.drawx(), plan.drawy(), finalPlaceDst)) {
      i++;
      continue;
    }

    if (plan.breaking) {
      if (!plan.initialized) {
        if (!validBreak(team, plan.x, plan.y)) {
          plans.splice(i, 1);
          continue;
        }
        Events.fire(new BlockBuildBeginEvent(tile, team, null, true));
        plan.initialized = true;
      }
      deconstructPlan(unit, plan, core, buildSpeedOf(unit, plan));
    } else {
      if (!plan.initialized) {
        if (!validPlace(plan.block, team, plan.x, plan.y, plan.rotation)) {
          plans.splice(i, 1);
          continue;
        }
        // make sure there's at least 1 item of each type first
        const hasAll = infinite || (core !== null && core.items !== null &&
          plan.block.requirements.every((s) => core.items!.has(s.item, Math.min(Math.round(s.amount * state.rules.buildCostMultiplier), 1))));
        if (!hasAll) {
          plan.stuck = true;
          i++;
          continue;
        }
        Events.fire(new BlockBuildBeginEvent(tile, team, null, false));
        plan.initialized = true;
      }
      constructPlan(unit, plan, core, buildSpeedOf(unit, plan));
    }

    if (plans[i] === plan) i++;
  }
}

/**
 * Java BuilderComp L195: bs = 1f / entity.buildCost * type.buildSpeed *
 * buildSpeedMultiplier * state.rules.buildSpeed(team) — buildCost maps to the
 * port's block.buildTime * buildCostMultiplier (inputhandler L1460/L1479).
 */
function buildSpeedOf(unit: Unit, plan: AIBuildPlan): number {
  return (1 / Math.max(plan.block!.buildTime * state.rules.buildCostMultiplier, 1)) *
    unit.type.buildSpeed * unit.buildSpeedMultiplier * state.rules.buildSpeed(unit.team);
}

/** ConstructBlock.checkRequired (v159.7; inputhandler L1488-1519). */
function checkRequired(
  items: { get(item: Item): number; remove(item: Item, amount: number): void },
  plan: AIBuildPlan, amount: number, remove: boolean,
): number {
  let maxProgress = amount;
  const reqs = plan.block!.requirements;

  for (let i = 0; i < reqs.length; i++) {
    if (plan.itemsLeft[i] === 0) continue;

    const sclamount = Math.round(state.rules.buildCostMultiplier * reqs[i].amount);
    const required = Math.trunc(plan.acc[i]);

    if (items.get(reqs[i].item) === 0 && sclamount !== 0) {
      maxProgress = 0;
    } else if (required > 0) {
      const maxUse = Math.min(required, items.get(reqs[i].item));
      const fraction = required === 0 ? 0 : maxUse / required;

      maxProgress = Math.min(maxProgress, maxProgress * fraction);
      plan.acc[i] -= maxUse;

      if (remove) {
        items.remove(reqs[i].item, maxUse);
        plan.itemsLeft[i] -= maxUse;
      }
    }
  }

  return maxProgress;
}

/** ConstructBuild.construct (inputhandler L1521-1563). */
function constructPlan(unit: Unit, plan: AIBuildPlan, core: Building | null, amount: number): void {
  const reqs = plan.block!.requirements;
  const infinite = state.rules.infiniteResources || state.rules.editor;

  let maxProgress = (core === null || infinite) ? amount : checkRequired(core.items!, plan, amount, false);

  for (let i = 0; i < reqs.length; i++) {
    const reqamount = Math.round(state.rules.buildCostMultiplier * reqs[i].amount);
    plan.acc[i] += Math.min(reqamount * maxProgress, reqamount - plan.totalAcc[i]);
    plan.totalAcc[i] = Math.min(plan.totalAcc[i] + reqamount * maxProgress, reqamount);
  }

  if (!(core === null || infinite)) {
    maxProgress = checkRequired(core.items!, plan, maxProgress, true);
  }

  plan.progress = Math.min(1, Math.max(0, plan.progress + maxProgress));

  if (plan.progress >= 1 || infinite) {
    let canFinish = true;

    if (!infinite && core !== null && core.items !== null) {
      for (let i = 0; i < plan.itemsLeft.length; i++) {
        if (plan.itemsLeft[i] > 0) {
          if (core.items.has(reqs[i].item, plan.itemsLeft[i])) {
            core.items.remove(reqs[i].item, plan.itemsLeft[i]);
            plan.itemsLeft[i] = 0;
          } else {
            canFinish = false;
            break;
          }
        }
      }
    }

    if (canFinish) {
      finishPlace(unit, plan);
      removePlan(unit, plan);
    }
  }
}

/** ConstructBuild.deconstruct (inputhandler L1565-1607). */
function deconstructPlan(unit: Unit, plan: AIBuildPlan, core: Building | null, amount: number): void {
  const block = plan.block!;
  const reqs = block.requirements;
  const deconstructMultiplier = state.rules.deconstructRefundMultiplier;

  const clampedAmount = Math.min(amount, plan.progress);

  for (let i = 0; i < reqs.length; i++) {
    const reqamount = Math.round(state.rules.buildCostMultiplier * reqs[i].amount);
    plan.acc[i] += Math.min(clampedAmount * deconstructMultiplier * reqamount, deconstructMultiplier * reqamount - plan.totalAcc[i]);
    plan.totalAcc[i] = Math.min(plan.totalAcc[i] + reqamount * clampedAmount * deconstructMultiplier, reqamount);

    const accumulated = Math.trunc(plan.acc[i]);

    if (clampedAmount > 0 && accumulated > 0) {
      if (core !== null && core.items !== null) {
        const accepting = Math.min(accumulated, core.getMaximumAccepted(reqs[i].item) - core.items.get(reqs[i].item));
        if (!state.rules.infiniteResources) core.items.add(reqs[i].item, accepting);
        plan.itemsLeft[i] += accepting;
        plan.acc[i] -= accepting;
      } else {
        plan.acc[i] -= accumulated;
      }
    }
  }

  plan.progress = Math.min(1, Math.max(0, plan.progress - amount));

  if (plan.progress <= block.deconstructThreshold || state.rules.infiniteResources) {
    if (core !== null && core.items !== null && !state.rules.infiniteResources) {
      for (let i = 0; i < plan.itemsLeft.length; i++) {
        const target = Math.round(reqs[i].amount * state.rules.buildCostMultiplier * deconstructMultiplier);
        const remaining = target - plan.itemsLeft[i];
        core.items.add(reqs[i].item, Math.max(0, Math.min(remaining, core.getMaximumAccepted(reqs[i].item) - core.items.get(reqs[i].item))));
        plan.itemsLeft[i] = target;
      }
    }

    finishBreak(unit, plan.x, plan.y);
    removePlan(unit, plan);
  }
}

/** Remove a finished plan from its owner's queue. */
function removePlan(unit: Unit, plan: AIBuildPlan): void {
  const plans = unitPlans.get(unit);
  if (plans == null) return;
  const idx = plans.indexOf(plan);
  if (idx !== -1) plans.splice(idx, 1);
}

/** ConstructBlock.constructFinish (inputhandler finishPlace L1610-1631). */
function finishPlace(unit: Unit, plan: AIBuildPlan): void {
  const block = plan.block!;
  const team = unit.team;
  const tile = world.tile(plan.x, plan.y);
  if (tile === null) return;

  tile.setBlock(block, team, plan.rotation);
  // Java: Call.constructFinish → build.placed() (+ playerPlaced for players —
  // AI builders only fire placed()).
  if (tile.build !== null) {
    tile.build.placed();
  }
  Events.fire(new BlockBuildEndEvent(tile, null, team, false, plan.config));
  // Java Logic.java L53-61: default-team gate (W11-R7 D3 — enemy AI builds
  // must not complete BuildCount objectives).
  if (team === state.rules.defaultTeam) {
    state.stats.placedBlockCount[block.name] = (state.stats.placedBlockCount[block.name] ?? 0) + 1;
  }
  state.stats.buildingsBuilt++;

  Fx.placeBlock.at(tile.drawx(), tile.drawy(), block.size);
  if (block.placeSound != null) getSound(block.placeSound).play(0.8);
}

/** ConstructBlock.deconstructFinish (inputhandler finishBreak L1633-1646). */
function finishBreak(unit: Unit, x: number, y: number): void {
  const tile = world.tileBuilding(x, y);
  if (tile === null) return;
  const block = tile.block;

  tile.remove();
  Events.fire(new BlockBuildEndEvent(tile, null, unit.team, true, null));
  state.stats.buildingsDeconstructed++;

  Fx.breakBlock.at(tile.drawx(), tile.drawy(), block.size);
  if (block.breakSound != null) getSound(block.breakSound).play(0.8);
}

/**
 * Java BuilderComp.validatePlans (L50-70): drop completed/invalid plans.
 */
export function validatePlans(unit: Unit): void {
  const plans = unitPlans.get(unit);
  if (plans == null || plans.length === 0) return;
  for (let i = plans.length - 1; i >= 0; i--) {
    const plan = plans[i];
    const tile = world.tile(plan.x, plan.y);
    const isSameDerelict = tile != null && tile.build != null && tile.block === plan.block &&
      tile.build.tile != null && tile.build.tile.x === plan.x && tile.build.tile.y === plan.y &&
      tile.team() === Team.derelict;
    if (
      tile == null ||
      (plan.breaking && tile.block.isAir()) ||
      (!plan.breaking && ((tile.build != null && tile.build.rotation === plan.rotation && !isSameDerelict) || !plan.block!.rotate) &&
        (tile.block === plan.block && !isSameDerelict))
    ) {
      plans.splice(i, 1);
    }
  }
}
