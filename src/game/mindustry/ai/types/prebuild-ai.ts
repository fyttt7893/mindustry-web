/**
 * prebuild-ai.ts — port of mindustry/ai/types/PrebuildAI.java (v159.7
 * @ c9686eb5, all 250 lines).
 *
 * Java's own header comment: "don't use this yet, it's not functional!" — it
 * is nevertheless the BuilderAI fallback for teams with the `prebuildAi` rule
 * (BuilderAI.java L242-251: `if(unit.team.isAI() && unit.team.rules()
 * .prebuildAi) return new PrebuildAI();`), and its static sortPlans() orders
 * the team's rebuild plans (BlockIndexer.java L123-124 seeds data.plans from
 * the map's saved schematic data when prebuildAi is on).
 *
 * Behavior: consume the team's BlockPlan queue — walk to each plan, validate
 * it, mine the missing items when the core cannot afford them, then build.
 *
 * WIRING (cross-task, existing files — not this file's scope):
 *  - ai/types/builder-ai.ts L277-283: replace the generic combat fallback
 *    under `unit.team.rules().prebuildAi` with `new PrebuildAI()` (Java
 *    BuilderAI L242-251).
 *  - ai/index.ts: export PrebuildAI for that file.
 *
 * WEB-PORT NOTES / DEVIATIONS:
 *  - `unit.plans` is this port's per-unit plan registry (ai/plans.ts
 *    AIBuildPlan + WeakMap), not a field on the unit — same convention as
 *    BuilderAI/MinerAI.
 *  - BlockIndexer is not ported: hasOre/findClosestOre/findClosestWallOre
 *    are full-map scans (miner-ai.ts convention, results cached per item).
 *  - `data.buildingTree.any(x, y, w, h)` (L72) — the port has no building
 *    quadtree; replaced by a world.builds() rect scan of the team's
 *    buildings (findNextPlan note below).
 *  - Call.transferItemTo is inlined like cargo-ai.ts/miner-ai.ts (effects
 *    dropped).
 *  - `unit.hasItem()` (Java ItemsComp L~) = stack.amount > 0.
 */
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { world } from '@/game/mindustry/world/world';
import { AIController } from '@/game/mindustry/ai/aicontroller';
import { AIBuildPlan, buildPlan, addBuild, removeFirstPlan, validPlace, validBreak } from '@/game/mindustry/ai/plans';
import { BlockPlan } from '@/game/mindustry/core/teams';
import { ConstructBuild } from '@/game/mindustry/world/blocks/buildblock';
import { Category, CategoryAll } from '@/game/mindustry/world/block';
import { Mathf } from '@/game/arc/util/math';
import type { Block } from '@/game/mindustry/world/block';
import type { Building } from '@/game/mindustry/world/building';
import type { Item } from '@/game/mindustry/type/types';
import type { Tile } from '@/game/mindustry/world/tile';
import type { Unit } from '@/game/mindustry/entities/unit';
import type { Team } from '@/game/mindustry/core/teams';

const { tilesize } = Vars;

/** Java static priorities (L18, L30-36) — indexed by Category ordinal. */
const priorities = new Float64Array(CategoryAll.length);
priorities[Category.production] = 11;
priorities[Category.distribution] = 10;
priorities[Category.liquid] = 9;
priorities[Category.crafting] = 8;

/**
 * Java PrebuildAI.sortPlans (L40-53): sort ascending by category priority
 * then buildTime, then push each onto the HEAD of the queue — net effect:
 * head = highest priority, largest buildTime first within a tie.
 */
export function sortPlans(plans: BlockPlan[]): void {
  const copy = plans.slice();
  copy.sort((a, b) => {
    const pa = priorities[(a.block as Block).category] ?? 0;
    const pb = priorities[(b.block as Block).category] ?? 0;
    if (pa !== pb) return pa - pb;
    return (a.block as Block).buildTime - (b.block as Block).buildTime;
  });

  plans.length = 0;
  for (const plan of copy) {
    plans.unshift(plan); // Java addFirst
  }
}

// -- ore scan (BlockIndexer.java stand-ins — miner-ai.ts convention) --------

/** Cached "does the map have floor/overlay ore of this item". */
const orePresence = new Map<Item, boolean>();

/** Java indexer.hasOre(item) (L130-141). */
function hasOre(item: Item): boolean {
  let present = orePresence.get(item);
  if (present === undefined) {
    present = findClosestOre(0, 0, item) != null;
    orePresence.set(item, present);
  }
  return present;
}

/** Java indexer.findClosestOre(x, y, item) (L528-549) — nearest ore tile. */
function findClosestOre(x: number, y: number, item: Item): Tile | null {
  let best: Tile | null = null;
  let bestDst = Infinity;
  for (let ty = 0; ty < world.height(); ty++) {
    for (let tx = 0; tx < world.width(); tx++) {
      const tile = world.tile(tx, ty);
      if (tile === null) continue;
      if (tile.drop() !== item) continue;
      const dx = tile.worldx() - x, dy = tile.worldy() - y;
      const dist = dx * dx + dy * dy;
      if (dist < bestDst) {
        bestDst = dist;
        best = tile;
      }
    }
  }
  return best;
}

/** Java indexer.findClosestWallOre(x, y, item) (L559-580). */
function findClosestWallOre(x: number, y: number, item: Item): Tile | null {
  let best: Tile | null = null;
  let bestDst = Infinity;
  for (let ty = 0; ty < world.height(); ty++) {
    for (let tx = 0; tx < world.width(); tx++) {
      const tile = world.tile(tx, ty);
      if (tile === null) continue;
      if (tile.wallDrop() !== item) continue;
      const dx = tile.worldx() - x, dy = tile.worldy() - y;
      const dist = dx * dx + dy * dy;
      if (dist < bestDst) {
        bestDst = dist;
        best = tile;
      }
    }
  }
  return best;
}

/** Java Call.transferItemTo (inlined like miner-ai.ts L107-113). */
function transferItemTo(unit: Unit, item: Item, amount: number, build: Building): void {
  if (build.items == null) return;
  if (unit.item() === item) unit.stack.amount = Math.max(unit.stack.amount - amount, 0);
  if (amount > 0) {
    build.handleStack(item, amount, unit);
  }
}

/** Java: core.items.has(block.requirements, multiplier). */
function coreHasRequirements(core: Building, block: Block, multiplier: number): boolean {
  if (core.items == null) return false;
  for (const stack of block.requirements) {
    if (!core.items.has(stack.item, Math.ceil(multiplier * stack.amount))) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// PrebuildAI (mindustry/ai/types/PrebuildAI.java)
// ---------------------------------------------------------------------------

/** Java PrebuildAI (extends AIController). */
export class PrebuildAI extends AIController {
  lastPlan: BlockPlan | null = null;
  collectBlock: Block | null = null;

  collectingItems = false;
  mining = false;
  lastTargetItem: Item | null = null;
  ore: Tile | null = null;

  /** Java PrebuildAI.canBuild (L55-57). */
  private canBuild(core: Building | null, block: Block): boolean {
    return state.rules.infiniteResources || this.u.team.rules().infiniteResources ||
      (core != null && coreHasRequirements(core, block, state.rules.buildCostMultiplier));
  }

  /**
   * Java PrebuildAI.findNextPlan (L59-98). The buildingTree quadtree test
   * (`data.buildingTree.any(x, y, w, h)` — "is any building already there")
   * is a world.builds() rect scan over the unit's team (deviation note).
   */
  private findNextPlan(): BlockPlan | null {
    const unit = this.u;
    const data = unit.team.data();
    const core = unit.closestCore();
    if (core == null) return null;
    const plans = data.plans;

    // tmpCopy + min(pred, selector) (Java L66-79)
    let min: BlockPlan | null = null;
    let minScore = Infinity;
    for (const plan of plans) {
      const block = plan.block as Block;
      // Java pred: (canBuild || all requirements have ore) && building-tree free
      const canAffordOrMine = this.canBuild(core, block) ||
        !block.requirements.some((it) => !hasOre(it.item));
      const siteFree = buildingOverlaps(this.u.team,
        plan.x * tilesize + block.offset - (block.size * tilesize + 1) / 2,
        plan.y * tilesize + block.offset - (block.size * tilesize + 1) / 2,
        block.size * tilesize + 1, block.size * tilesize + 1);
      const pred = canAffordOrMine &&
        (block.category === Category.production || siteFree);
      if (!pred) continue;

      // Java selector: unit.dst(plan) - priorities[category] * 200f
      const score = unit.dstTo(plan.x * tilesize, plan.y * tilesize) -
        (priorities[block.category] ?? 0) * 200;
      if (min === null || score < minScore) {
        min = plan;
        minScore = score;
      }
    }

    if (min != null) {
      return min;
    }

    return plans.length > 0 ? plans[0] : null;
  }

  /** Java PrebuildAI.updateMovement (L100-171). */
  override updateMovement(): void {
    const unit = this.u;

    if (this.target != null && this.shouldShoot()) {
      // Java: unit.lookAt(target) — Position overload
      unit.lookAtPos(this.target.x, this.target.y);
    } else if (!unit.type.flying) {
      unit.lookAt(unit.prefRotation());
    }

    unit.updateBuilding = !this.collectingItems;

    let moving = false;

    if (this.collectingItems) {
      this.doMining();
    } else if (buildPlan(unit) != null) {
      // approach plan if building
      const req = buildPlan(unit)!;

      const reqTile = req.tile();
      const valid =
        !(this.lastPlan != null && this.lastPlan.removed) &&
        ((reqTile != null && reqTile.build instanceof ConstructBuild && reqTile.build.current === req.block) ||
        (req.breaking
          ? validBreak(unit.team, req.x, req.y)
          : validPlace(req.block, unit.team, req.x, req.y, req.rotation)));

      if (valid) {
        const range = Math.min(unit.type.buildRange - 20, 100);
        // move toward the plan
        this.moveToSmooth(reqTile, range - 10, 20);
        moving = reqTile == null || !unit.within(reqTile.worldx(), reqTile.worldy(), range);
      } else {
        // discard invalid plan
        removeFirstPlan(unit);
        this.lastPlan = null;
      }
    } else {
      // find new plan
      if (unit.team.data().plans.length > 0 && this.timer.get2(AIController.timerTarget3, 2)) {
        const plan = this.findNextPlan();

        // check if it's valid (Java L147)
        if (plan != null && validPlace(plan.block as Block, unit.team, plan.x, plan.y, plan.rotation)) { // it's valid
          if (!this.canBuild(unit.closestCore(), plan.block as Block)) {
            this.collectingItems = true;
            this.collectBlock = plan.block as Block;
            this.lastTargetItem = null;
            this.ore = null;
            this.timer.reset(AIController.timerTarget, 0);
          }
          this.lastPlan = plan;
          addBuild(unit, new AIBuildPlan(plan.x, plan.y, plan.rotation, plan.block as Block, plan.config));

          // (Java's commented-out queue-rotation code is omitted, like Java.)
        }
      }
    }

    if (!unit.type.flying) {
      const floor = unit.floorOn() as { isDuct?: boolean; damageTaken?: number; drownTime?: number };
      unit.updateBoosting(
        unit.type.boostWhenBuilding ||
        moving ||
        floor.isDuct === true ||
        (floor.damageTaken ?? 0) > 0 ||
        (floor.drownTime ?? 0) > 0, // Java floorOn().isDeep()
      );
    }
  }

  /** Java PrebuildAI.doMining (L173-249). */
  private doMining(): void {
    const unit = this.u;
    const core = unit.closestCore();

    if (!unit.canMine() || core == null || this.collectBlock == null) return;

    if (!unit.validMine(unit.mineTile)) {
      unit.mineTile = null;
    }

    if (this.mining) {
      // Java: Structs.find(requirements, missing-from-core item)
      let targetStack: { item: Item; amount: number } | null = null;
      for (const stack of this.collectBlock.requirements) {
        if (core.items == null || !core.items.has(stack.item, Mathf.ceil(state.rules.buildCostMultiplier * stack.amount))) {
          targetStack = stack;
          break;
        }
      }
      let targetItem: Item | null = targetStack == null ? null : targetStack.item;

      if (targetItem != null) {
        this.lastTargetItem = targetItem;
      } else {
        targetItem = this.lastTargetItem;
        // hacky way to check if the unit just deposited something
        if (unit.stack.amount === 0 && this.canBuild(core, this.collectBlock)) { // !unit.hasItem()
          this.collectingItems = false;
          return;
        }
      }

      // core full of the target item, do nothing
      if (targetItem != null && core.acceptStack(targetItem, 1, unit) === 0) {
        unit.clearItem();
        unit.mineTile = null;
        return;
      }

      // if inventory is full, drop it off.
      if (targetItem == null || unit.stack.amount >= unit.type.itemCapacity ||
          (targetItem != null && !unit.acceptsItem(targetItem))) {
        this.mining = false;
      } else {
        if (this.timer.get2(AIController.timerTarget3, 60) && targetItem != null) {
          this.ore = null;
          if (unit.type.mineFloor) this.ore = findClosestOre(unit.x, unit.y, targetItem);
          if (this.ore == null && unit.type.mineWalls) this.ore = findClosestWallOre(unit.x, unit.y, targetItem);
        }

        if (this.ore != null) {
          this.moveToSmooth(this.ore, unit.type.mineRange / 2, 20);

          if (unit.within(this.ore.worldx(), this.ore.worldy(), unit.type.mineRange) && unit.validMine(this.ore)) {
            unit.mineTile = this.ore;
          }
        }
      }
    } else {
      unit.mineTile = null;

      if (unit.stack.amount === 0) {
        this.mining = true;

        if (this.canBuild(core, this.collectBlock)) {
          this.collectingItems = false;
        }
        return;
      }

      if (unit.within(core.x, core.y, unit.type.range)) {
        const item = unit.item();
        if (item != null && core.acceptStack(item, unit.stack.amount, unit) > 0) {
          transferItemTo(unit, item, unit.stack.amount, core);
        }

        unit.clearItem();
        this.mining = true;

        if (this.canBuild(core, this.collectBlock)) {
          this.collectingItems = false;
        }
      }

      this.circle(core, unit.type.range / 1.8);
    }
  }
}

/**
 * data.buildingTree.any(x, y, w, h) (quadtree rect query, BlockIndexer.java
 * L72) — port deviation: scan the team's live buildings for one whose
 * bounding box intersects the rect.
 */
function buildingOverlaps(team: Team, x: number, y: number, w: number, h: number): boolean {
  for (const b of world.builds()) {
    if (b.dead || b.team !== team) continue;
    const bs = b.hitSize();
    if (Math.abs(b.x - (x + w / 2)) < (w + bs) / 2 && Math.abs(b.y - (y + h / 2)) < (h + bs) / 2) {
      return true;
    }
  }
  return false;
}
