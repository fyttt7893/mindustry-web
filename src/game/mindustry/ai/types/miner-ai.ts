/**
 * miner-ai.ts — port of mindustry/ai/types/MinerAI.java (v159.7 @ c9686eb5).
 * The mine command's controller (UnitCommand.java L87: mineCommand → new
 * MinerAI()) — and, via CommandAI's mineAuto stance, the default behavior of
 * player-commanded miner units.
 *
 * Cycles: pick the mineable item the CORE has the least of (filtered by the
 * CommandAI's item stances when not mineAuto), fly to the nearest ore of that
 * item, mine it, then return to the core and deposit everything.
 *
 * WEB-PORT NOTES / DEVIATIONS:
 *  - No ore indexer (mindustry/ai/BlockIndexer.java OreScan): findClosestOre
 *    / hasOre are full-map tile scans (the same approach as the logic
 *    executor's ulocate, logic/env-binding.ts findClosestOre). hasOre results
 *    are cached per item — ore tiles are never consumed by mining, so the
 *    answer can only change between maps.
 *  - `indexer.hasWallOre` (wall ores — beryllic walls on Erekir) uses
 *    Tile.wallDrop(); same full-map scan.
 *  - Call.transferItemTo is inlined like cargo-ai.ts (effects dropped).
 */
import { content, ContentType } from '@/game/mindustry/core/content';
import { world } from '@/game/mindustry/world/world';
import { AIController } from '@/game/mindustry/ai/aicontroller';
import { getUnitAI } from '@/game/mindustry/ai';
import { UnitStances, itemStance } from '@/game/mindustry/ai/types/command-ai';
import type { CommandAI } from '@/game/mindustry/ai/types/command-ai';
import type { Item } from '@/game/mindustry/type/types';
import type { Tile } from '@/game/mindustry/world/tile';
import type { Building } from '@/game/mindustry/world/building';
import type { Unit } from '@/game/mindustry/entities/unit';

// ---------------------------------------------------------------------------
// Ore indexer stand-ins (mindustry/ai/BlockIndexer.java — ore scan)
// ---------------------------------------------------------------------------

/** Cached "does the map have floor/overlay ore of this item" (per session). */
const orePresence = new Map<Item, boolean>();
/** Cached "does the map have wall ore of this item" (per session). */
const wallOrePresence = new Map<Item, boolean>();

/** Java indexer.hasOre(item) — floor/overlay ore tiles exist (early-exit scan). */
function hasOre(item: Item): boolean {
  let present = orePresence.get(item);
  if (present === undefined) {
    present = findClosestOre(0, 0, item) != null;
    orePresence.set(item, present);
  }
  return present;
}

/** Java indexer.hasWallOre(item) — wall ore tiles exist (early-exit scan). */
function hasWallOre(item: Item): boolean {
  let present = wallOrePresence.get(item);
  if (present === undefined) {
    present = findClosestWallOre(0, 0, item) != null;
    wallOrePresence.set(item, present);
  }
  return present;
}

/** Java indexer.findClosestOre(x, y, item) — nearest ore tile (full-map scan). */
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

/** Java indexer.findClosestWallOre(x, y, item) — nearest wall-ore tile. */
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

/** All items (Java content.items()). */
function allItems(): Item[] {
  return content.byType(ContentType.item) as unknown as Item[];
}

/** Java Call.transferItemTo (inlined like cargo-ai.ts L77-84). */
function transferItemTo(unit: Unit, item: Item, amount: number, build: Building): void {
  if (build.items == null) return;
  if (unit.item() === item) unit.stack.amount = Math.max(unit.stack.amount - amount, 0);
  if (amount > 0) {
    build.handleStack(item, amount, unit);
  }
}

// ---------------------------------------------------------------------------
// MinerAI (mindustry/ai/types/MinerAI.java)
// ---------------------------------------------------------------------------

/** Java MinerAI. */
export class MinerAI extends AIController {
  mining = true;
  targetItem: Item | null = null;
  ore: Tile | null = null;

  /** The unit's CommandAI, if it is commanded (Java: unit.controller() instanceof CommandAI). */
  private commandAI(): CommandAI | null {
    const ai = getUnitAI(this.u);
    return ai != null && (ai as unknown as { commandQueue?: unknown }).commandQueue !== undefined
      ? (ai as unknown as CommandAI)
      : null;
  }

  /** Java MinerAI.stanceChanged (L16-22). */
  override stanceChanged(): void {
    const cmd = this.commandAI();
    if (this.targetItem != null && cmd != null &&
      !cmd.hasStance(UnitStances.mineAuto) && !cmd.hasStance(itemStance(this.targetItem))) {
      this.mining = false;
      this.targetItem = null;
    }
  }

  /** Java MinerAI.updateMovement (L24-93). */
  override updateMovement(): void {
    const unit = this.u;
    const core = unit.closestCore();

    if (!unit.canMine() || core == null) return;

    if (!unit.validMine(unit.mineTile)) {
      unit.mineTile = null;
    }

    const cmd = this.commandAI();

    if (this.mining) {
      if (this.timer.get2(AIController.timerTarget2, 60 * 4) || this.targetItem == null) {
        if (cmd != null && !cmd.hasStance(UnitStances.mineAuto)) {
          // stanced: only items whose stance is enabled
          this.targetItem = minBy(allItems().filter((i) =>
            ((unit.type.mineFloor && hasOre(i)) || (unit.type.mineWalls && hasWallOre(i))) &&
            unit.canMine(i) && cmd.hasStance(itemStance(i))), (i) => core.items != null ? core.items.get(i) : 0);
        } else {
          this.targetItem = minBy(unit.type.mineItems.filter((i) =>
            ((unit.type.mineFloor && hasOre(i)) || (unit.type.mineWalls && hasWallOre(i))) &&
            unit.canMine(i)), (i) => core.items != null ? core.items.get(i) : 0);
        }
      }

      // core full of the target item, do nothing
      if (this.targetItem != null && core.acceptStack(this.targetItem, 1, unit) === 0) {
        unit.clearItem();
        unit.mineTile = null;
        return;
      }

      // if inventory is full, drop it off.
      if (unit.stack.amount >= unit.type.itemCapacity || (this.targetItem != null && !unit.acceptsItem(this.targetItem))) {
        this.mining = false;
      } else {
        if (this.timer.get2(AIController.timerTarget3, 60) && this.targetItem != null) {
          this.ore = null;
          if (unit.type.mineFloor) this.ore = findClosestOre(core.x, core.y, this.targetItem);
          if (this.ore == null && unit.type.mineWalls) this.ore = findClosestWallOre(core.x, core.y, this.targetItem);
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
        return;
      }

      if (unit.within(core.x, core.y, unit.type.range)) {
        const item = unit.item();
        if (item != null && core.acceptStack(item, unit.stack.amount, unit) > 0) {
          transferItemTo(unit, item, unit.stack.amount, core);
        }

        unit.clearItem();
        this.mining = true;
      }

      this.circle(core, unit.type.range / 1.8);
    }

    if (!unit.type.flying) {
      const floor = unit.floorOn() as { isDuct?: boolean; damageTaken?: number; drownTime?: number };
      unit.updateBoosting(
        unit.type.boostWhenMining ||
        floor.isDuct === true ||
        (floor.damageTaken ?? 0) > 0 ||
        (floor.drownTime ?? 0) > 0, // Java floorOn().isDeep()
      );
    }
  }
}

/** Java Seq.min(selector) — null for empty lists (ties: first wins). */
function minBy<T>(list: T[], selector: (t: T) => number): T | null {
  let best: T | null = null;
  let bestVal = Infinity;
  for (const t of list) {
    const v = selector(t);
    if (v < bestVal) {
      bestVal = v;
      best = t;
    }
  }
  return best;
}
