/**
 * cargo-ai.ts — port of mindustry/ai/types/CargoAI.java (v159.7 @ c9686eb5).
 * The `manifold` cargo-drone AI: an endless loader → cargo-unload-point
 * shuttle loop (pick the most-stocked item at the tethered loader, deliver it
 * to the configured unload point, rotate targets when they go stale).
 *
 * WEB-PORT NOTES (see also the wiring report):
 *  - Java `unit instanceof BuildingTetherc` (the manifold is tethered to its
 *    spawning unit-cargo-loader) has no port equivalent yet; the tether
 *    building is duck-typed via `unit.tetherBuilding?.()` and CargoAI idles
 *    (exactly like Java when the tether is missing) until the loader block
 *    behavior (W10-B2 payloads) provides it.
 *  - `UnitCargoUnloadPointBuild.item` (configured filter item) and `.stale`
 *    (full-for-6-seconds marker) are duck-typed fields; missing → item null /
 *    stale false, matching a freshly-placed Java unload point.
 *  - `Call.takeItems` / `Call.transferItemTo` (InputHandler.java L166-177 /
 *    L247-258) are inlined; transfer effect visuals are dropped (effects wave).
 */
import { AIController } from '@/game/mindustry/ai/aicontroller';
import { BlockFlag } from '@/game/mindustry/world/block';
import { state } from '@/game/mindustry/core/state';
import { content, ContentType } from '@/game/mindustry/core/content';
import type { Team } from '@/game/mindustry/core/teams';
import type { Building } from '@/game/mindustry/world/building';
import type { Unit } from '@/game/mindustry/entities/unit';
import type { Item } from '@/game/mindustry/type/types';

/** Java CargoAI statics (L18-19). */
export const cargoEmptyWaitTime = 60 * 2;
export const cargoDropSpacing = 60 * 1.5;
export const cargoTransferRange = 20;
export const cargoMoveRange = 6;
export const cargoMoveSmoothing = 20;

/** Duck-typed UnitCargoUnloadPointBuild view. */
interface CargoUnloadPoint extends Building {
  /** Configured filter item (Java UnitCargoUnloadPointBuild.item). */
  item?: Item | null;
  /** Full-for-staleTimeDuration marker (Java UnitCargoUnloadPointBuild.stale). */
  stale?: boolean;
}

/** Duck-typed BuildingTetherc view (Java: tether.building()). */
interface TetheredUnit {
  tetherBuilding?: () => Building | null;
}

/** Java CargoAI.orderedItems / targets scratch Seqs (module-static like Java). */
const orderedItems: Item[] = [];
let targets: CargoUnloadPoint[] = [];

/** Java: indexer.getFlagged(team, BlockFlag.unitCargoUnloadPoint). */
function unloadPoints(team: Team): CargoUnloadPoint[] {
  const out: CargoUnloadPoint[] = [];
  for (const b of state.teams.get(team).buildings as Building[]) {
    if (b != null && b.block != null && b.block.flags.has(BlockFlag.unitCargoUnloadPoint)) {
      out.push(b as CargoUnloadPoint);
    }
  }
  return out;
}

/** Java Call.takeItems (InputHandler.java L166-177, effects dropped). */
function takeItems(build: Building, item: Item | null, amount: number, to: Unit): void {
  // Java passes a possibly-null item through; removeStack(null, n) removes 0
  // (ItemModule.get(null) == 0), making the call a no-op — guarded here.
  if (item == null) return;
  // Java: build.removeStack(item, Math.min(to.maxAccepted(item), amount))
  const maxAccepted = to.stack.amount === 0 || to.stack.item === item
    ? to.type.itemCapacity - to.stack.amount
    : 0;
  const removed = build.removeStack(item, Math.min(maxAccepted, amount));
  if (removed === 0) return;
  to.addItem(item, removed);
}

/** Java Call.transferItemTo (InputHandler.java L247-258, effects dropped). */
function transferItemTo(unit: Unit, item: Item, amount: number, build: Building): void {
  if (build.items == null || item == null) return;
  if (unit.item() === item) unit.stack.amount = Math.max(unit.stack.amount - amount, 0);
  if (amount > 0) {
    build.handleStack(item, amount, unit);
  }
}

/** Java CargoAI. */
export class CargoAI extends AIController {
  // Java fields (L21-24)
  unloadTarget: CargoUnloadPoint | null = null;
  itemTarget: Item | null = null;
  noDestTimer = 0;
  targetIndex = 0;

  // Java: CargoAI.updateMovement
  updateMovement(): void {
    const unit = this.u;

    // Java: if(!(unit instanceof BuildingTetherc tether) || tether.building() == null) return;
    const tethered = unit as unknown as TetheredUnit;
    const build = typeof tethered.tetherBuilding === 'function' ? tethered.tetherBuilding() : null;
    if (build == null) return;

    if (build.items == null) return;

    if (unit.item() == null) {
      // empty: approach the loader, even if there's nothing to pick up
      // (units hanging around doing nothing looks bad)
      this.moveToSmooth(build, cargoMoveRange, cargoMoveSmoothing);

      // check if ready to pick up
      if (build.items.total > 0 && unit.within(build.x, build.y, cargoTransferRange)) {
        if (this.retarget()) {
          this.findAnyTarget(build);

          // target has been found, grab items and go
          if (this.unloadTarget != null) {
            takeItems(build, this.itemTarget!, Math.min(unit.type.itemCapacity, build.items.get(this.itemTarget!)), unit);
          }
        }
      }
    } else {
      // the unit has an item: deposit it somewhere.

      // there may be no current target, try to find one
      if (this.unloadTarget == null) {
        if (this.retarget()) {
          this.findDropTarget(unit.item(), 0, null);

          // if there is not even a single place to unload, dump items.
          if (this.unloadTarget == null) {
            unit.clearItem();
          }
        }
      } else {
        // what if some prankster reconfigures or picks up the target while the
        // unit is moving? we can't have that! (Java: isPayload not ported)
        if (this.unloadTarget.item !== this.itemTarget) {
          this.unloadTarget = null;
          return;
        }

        this.moveToSmooth(this.unloadTarget, cargoMoveRange, cargoMoveSmoothing);

        // deposit in bursts, unloading can take a while
        if (unit.within(this.unloadTarget.x, this.unloadTarget.y, cargoTransferRange) &&
          this.timer.get2(AIController.timerTarget2, cargoDropSpacing)) {
          const max = this.unloadTarget.acceptStack(unit.item()!, unit.stack.amount, unit);

          // deposit items when it's possible
          if (max > 0) {
            transferItemTo(unit, unit.item()!, max, this.unloadTarget);
          }

          // keep the target for at most emptyWaitTime, then try change if other need
          if (unit.item() == null || (this.noDestTimer += cargoDropSpacing) >= cargoEmptyWaitTime) {
            // oh no, it's out of space - wait for a while, and if nothing
            // changes, try the next destination

            // next targeting attempt will try the next destination point
            // (Java passes unit.item(), which is null once fully deposited)
            this.targetIndex = this.findDropTarget(unit.item(), this.targetIndex, this.unloadTarget);
            this.noDestTimer = 0;

            // nothing found at all, clear item
            if (this.unloadTarget == null) {
              unit.clearItem();
            }
          }
        }
      }
    }
  }

  /**
   * Java: CargoAI.findDropTarget — find target for the unit's current item.
   * (Java's `ignore` parameter is never read by the Java implementation —
   * selectFrom does not filter it — so it is not filtered here either.)
   */
  findDropTarget(item: Item | null, offset: number, _ignore: CargoUnloadPoint | null): number {
    this.unloadTarget = null;
    this.itemTarget = item;

    // Java: targets.selectFrom(flagged, u -> u.item == item)
    targets = unloadPoints(this.u.team).filter((u) => u.item === item);

    if (targets.length === 0) return 0;

    // Search from offset + 1
    for (let i = 0; i < targets.length; i++) {
      const index = (i + offset + 1) % targets.length;
      const target = targets[index];

      if (!target.stale) {
        this.unloadTarget = target;
        return index;
      }
    }

    // a stale target is better than nothing
    this.unloadTarget = targets[0];
    return 0;
  }

  /** Java: CargoAI.findAnyTarget — pick the best-stocked item with a drop target. */
  findAnyTarget(build: Building): void {
    this.unloadTarget = null;
    this.itemTarget = null;

    const baseTargets = unloadPoints(this.u.team);

    if (baseTargets.length === 0) return;

    // Java: orderedItems = items in the loader, sorted by count descending
    orderedItems.length = 0;
    for (const item of content.byType(ContentType.item) as Item[]) {
      if (build.items!.get(item) > 0) {
        orderedItems.push(item);
      }
    }
    orderedItems.sort((a, b) => build.items!.get(b) - build.items!.get(a));

    let lastStale: CargoUnloadPoint | null = null;

    // Java outer: loop — labeled break
    outer:
    for (const item of orderedItems) {
      const itemTargets = baseTargets.filter((u) => u.item === item);

      if (itemTargets.length > 0) this.itemTarget = item;

      for (let i = 0; i < itemTargets.length; i++) {
        const target = itemTargets[(i + this.targetIndex) % itemTargets.length];

        lastStale = target;

        if (!target.stale) {
          this.unloadTarget = target;
          break outer;
        }
      }
    }

    // if the only thing that was found was a "stale" target, at least try that...
    if (this.unloadTarget == null && lastStale != null) {
      this.unloadTarget = lastStale;
    }
  }
}
