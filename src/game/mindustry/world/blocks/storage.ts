/**
 * storage.ts — behavior classes for storage blocks (W3-N).
 * Java sources: world/blocks/storage/{CoreBlock,StorageBlock,Unloader}.java
 *
 * Notes:
 * - Cores share one ItemModule per team and extend their capacity with
 *  adjacent vaults/containers (coreMerge).
 * - state.teams core registration happens through world.addBuild (BlockFlag
 *  core) — CoreBuild.onProximityUpdate keeps capacities in sync 1:1.
 * - The Unloader ports the ContainerStat priority system exactly.
 */
import { Time } from '@/game/arc/util/time';
import { Reads, Writes } from '@/game/arc/util/io';
import { content, ContentType } from '@/game/mindustry/core/content';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { Draw, Fill } from '@/game/arc/graphics/batch';
import { Building } from '../building';
import { Block, BlockFlag } from '../block';
import type { Tile } from '../tile';
import type { Team } from '../../core/teams';
import { ItemModule } from '../../type/types';
import type { Item } from '../../type/types';
import { Damage } from '../../entities/damage';
import { Effect, Fx } from '../../entities/effects';
import { BehaviorBuild, canDraw, findRegion, st } from './behavior-bridge';

// ===========================================================================
// stats
// ===========================================================================

export interface CoreBlockStats {
  /** unit type that spawns from this core (name) */
  unitType?: string;
  /** CoreBlock.firstTier etc. not needed for behavior */
  incinerateNonBuildable?: boolean;
  landDuration?: number;
}

export interface StorageBlockStats {
  coreMerge?: boolean;
}

export interface UnloaderStats {
  speed?: number;
}

// ===========================================================================
// CoreBlock
// ===========================================================================

export class CoreBuild extends BehaviorBuild {
  storageCapacity = 0;
  noEffect = false;
  iframes = -1;
  thrusterTime = 0;
  /** Java commandPos — last unit-command target (saved as a NaN-pair when null). */
  commandPos: { x: number; y: number } | null = null;

  canUnload(): boolean {
    return this.block.unloadable && state.rules.allowCoreUnloaders;
  }

  /** W18-A6 (cross-boundary, A7 review): Java CoreBlock.CoreBuild.isCommandable
   *  (CoreBlock.java L265-269) — despite Block.commandable = true (L82), cores
   *  are ONLY commandable in the EDITOR for the non-default team; in normal
   *  play the command-mode box select / H key must never pick the core. */
  isCommandable(): boolean {
    return this.team !== state.rules.defaultTeam && state.rules.editor;
  }

  updateTile(): void {
    this.iframes -= Time.delta;
    this.thrusterTime -= Time.delta / 90;
  }

  canPickup(): boolean {
    // cores can never be picked up
    return false;
  }

  acceptItem(_source: Building, item: Item): boolean {
    return state.rules.coreIncinerates || this.items!.get(item) < this.getMaximumAccepted(item);
  }

  getMaximumAccepted(_item: Item): number {
    return state.rules.coreIncinerates ? Number.MAX_SAFE_INTEGER / 2 : this.storageCapacity;
  }

  onProximityUpdate(): void {
    super.onProximityUpdate();

    for (const other of state.teams.cores(this.team) as unknown as CoreBuild[]) {
      if (other.tile !== this.tile) {
        this.items = other.items;
      }
    }
    state.teams.registerCore(this);

    this.storageCapacity = this.block.itemCapacity;
    for (const e of this.proximity) {
      if (this.owns(e)) this.storageCapacity += e.block!.itemCapacity;
    }
    for (const t of this.proximity) {
      if (this.owns(t)) {
        t.items = this.items;
        (t as StorageBuild).linkedCore = this;
      }
    }

    for (const other of state.teams.cores(this.team) as unknown as CoreBuild[]) {
      if (other.tile === this.tile) continue;
      this.storageCapacity += other.block.itemCapacity;
      for (const e of other.proximity) {
        if (this.owns(other, e)) this.storageCapacity += e.block!.itemCapacity;
      }
    }

    if (this.items === null) this.items = new ItemModule();
    for (const item of content.byType(ContentType.item) as Item[]) {
      this.items.set(item, Math.min(this.items.get(item), this.storageCapacity));
    }

    for (const other of state.teams.cores(this.team) as unknown as CoreBuild[]) {
      other.storageCapacity = this.storageCapacity;
    }
  }

  owns(tile: Building, other?: Building): boolean {
    const core = other ?? this;
    return (
      tile instanceof StorageBuild &&
      st<StorageBlockStats>(tile.block).coreMerge !== false &&
      (tile.linkedCore === core || tile.linkedCore === null)
    );
  }

  onRemoved(): void {
    let totalCapacity = 0;
    for (const e of this.proximity) {
      if (e.items !== null && e.items === this.items) totalCapacity += e.block!.itemCapacity;
    }

    for (const e of [...this.proximity]) {
      if (this.owns(e) && e.items === this.items) {
        const ent = e as StorageBuild;
        ent.linkedCore = null;
        ent.items = new ItemModule();
        for (const item of content.byType(ContentType.item) as Item[]) {
          ent.items.set(item, Math.trunc(Math.min(e.block!.itemCapacity, (this.items?.get(item) ?? 0) * (e.block!.itemCapacity / totalCapacity))));
        }
      }
    }

    state.teams.unregisterCore(this);

    for (const other of state.teams.cores(this.team) as unknown as CoreBuild[]) {
      other.onProximityUpdate();
    }
  }

  placed(): void {
    super.placed();
    state.teams.registerCore(this);
  }

  handleItem(source: Building, item: Item): void {
    const incinerate = st<CoreBlockStats>(this.block).incinerateNonBuildable === true && !item.buildable;

    // Java: CoreBlock.java L840-842 — every item entering the default team's
    // core counts (even incinerated ones); tutorial CoreItem objectives read
    // this counter (mapobjectives.ts reads coreItemCount[item.name]).
    if (this.team === state.rules.defaultTeam) {
      state.stats.coreItemCount[item.name] = (state.stats.coreItemCount[item.name] ?? 0) + 1;
    }

    if (this.items!.get(item) >= this.storageCapacity || incinerate) {
      // incineration effect — entities wave
      this.noEffect = false;
    } else {
      super.handleItem(source, item);
    }
  }

  handleStack(item: Item, amount: number, source: unknown): void {
    const incinerate = st<CoreBlockStats>(this.block).incinerateNonBuildable === true && !item.buildable;
    const realAmount = incinerate ? 0 : Math.min(amount, this.storageCapacity - this.items!.get(item));
    super.handleStack(item, realAmount, source);
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
  }

  onDestroyed(): void {
    // Java: CoreBlock.java L628-657.
    if (state.rules.coreCapture) {
      // just create an explosion, no fire. this prevents immediate recapture
      Damage.dynamicExplosion(this.x, this.y, 0, 0, 0, Vars.tilesize * this.block!.size / 2, state.rules.damageExplosions);
      Fx.commandSend.at(this.x, this.y, 140);

      // make sure the sound still plays (port is never headless)
      this.playDestroySound();
    } else {
      super.onDestroyed();
    }

    Effect.shockwaveDust(this.x, this.y, 40 + this.block!.size * Vars.tilesize, 0.5);
    Fx.coreExplosion.at(this.x, this.y, this.team.color);

    // Java L647-653 (campaign spawn-overlay on last enemy core) needs
    // state.isCampaign/sector/spawner — not ported; Java L656 CoreChangeEvent
    // is fired by world.removeBuild on the same destroy path in this port.
  }

  // Java: CoreBlock.java L866-868 — save revision 1 (commandPos).
  version(): number {
    return 1;
  }

  // Java: CoreBlock.java L870-874 — TypeIO.writeVecNullable(commandPos).
  write(write: Writes): void {
    write.f(this.commandPos === null ? Number.NaN : this.commandPos.x);
    write.f(this.commandPos === null ? Number.NaN : this.commandPos.y);
  }

  // Java: CoreBlock.java L876-882 — TypeIO.readVecNullable.
  read(read: Reads, revision: number): void {
    if (revision >= 1) {
      const x = read.f();
      const y = read.f();
      this.commandPos = Number.isNaN(x) || Number.isNaN(y) ? null : { x, y };
    }
  }
}

// ===========================================================================
// CoreBlock placement rules (Java CoreBlock.java L178-199)
// ===========================================================================

/**
 * Java CoreBlock.canReplace (CoreBlock.java L178-181): core blocks can
 * upgrade smaller cores, in addition to the base Block.canReplace rules.
 */
export function coreCanReplace(this: Block, other: Block): boolean {
  return (
    Block.prototype.canReplace.call(this, other) ||
    (other.flags.has(BlockFlag.core) && this.size >= other.size && other !== this)
  );
}

/**
 * Java CoreBlock.canPlaceOn (CoreBlock.java L184-199). Verbatim:
 * - in the editor, cores can be placed anywhere for convenience;
 * - if NO footprint tile has restricted floor (allowCorePlacement=false) and
 *   no tile holds a core → the site is plain ground, placement allowed;
 * - otherwise the team must have a core carrying ALL build requirements
 *   (unless infiniteResources), and the target tile must hold a SMALLER core
 *   being upgraded; requiresCoreZone cores (erekir bastion/citadel/acropolis,
 *   Blocks.java L3179/3199/3217) additionally require every footprint tile
 *   to be allowCorePlacement floor (core-zone).
 * (The Java `tile == null` guard is satisfied by every port caller —
 * inputhandler.validPlaceIgnoreUnits checks the tile before canPlaceOn.)
 */
export function coreCanPlaceOn(this: Block, tile: Tile, team: Team, _rotation: number): boolean {
  // in the editor, you can place them anywhere for convenience
  if (state.isEditor) return true;

  const core = team.core() as Building | null;

  // special floor upon which cores can be placed
  const tempTiles: Tile[] = [];
  tile.getLinkedTilesAs(this, tempTiles);
  if (!tempTiles.some((o) => (o.floor as unknown as { allowCorePlacement?: boolean }).allowCorePlacement !== true || o.block.flags.has(BlockFlag.core))) {
    return true;
  }

  // must have all requirements
  if (core === null || (!state.rules.infiniteResources && !core.items!.hasStacksScaled(this.requirements, state.rules.buildCostMultiplier))) return false;

  return (
    tile.block.flags.has(BlockFlag.core) &&
    this.size > tile.block.size &&
    (st<{ requiresCoreZone?: boolean }>(this).requiresCoreZone !== true || tempTiles.every((o) => (o.floor as unknown as { allowCorePlacement?: boolean }).allowCorePlacement === true))
  );
}

/**
 * Java CoreBlock.canBreak (CoreBlock.java L172-175): cores can ONLY be broken
 * in the editor — never in normal gameplay (deconstruct tool / break plans /
 * box-remove all gate through Build.validBreak → block.canBreak).
 * (W16-A9: clearly-separated addition for R9-3; the rest of this section is
 * placement rules only.)
 */
export function coreCanBreak(this: Block, _tile: Tile): boolean {
  return state.isEditor;
}

// ===========================================================================
// StorageBlock (container, vault, reinforced variants)
// ===========================================================================

export class StorageBuild extends BehaviorBuild {
  linkedCore: Building | null = null;

  acceptItem(source: Building, item: Item): boolean {
    return this.linkedCore !== null ? this.linkedCore.acceptItem(source, item) : this.items!.get(item) < this.getMaximumAccepted(item);
  }

  canUnload(): boolean {
    return this.linkedCore === null ? super.canUnload() : this.linkedCore.canUnload();
  }

  handleItem(source: Building, item: Item): void {
    if (this.linkedCore !== null) {
      if ((this.linkedCore as CoreBuild).items!.get(item) >= (this.linkedCore as CoreBuild).storageCapacity) {
        // incineration effect — entities wave
      }
      (this.linkedCore as CoreBuild).noEffect = true;
      this.linkedCore.handleItem(source, item);
    } else {
      super.handleItem(source, item);
    }
  }

  itemTaken(item: Item): void {
    if (this.linkedCore !== null) {
      this.linkedCore.itemTaken(item);
    }
  }

  removeStack(item: Item, amount: number): number {
    return super.removeStack(item, amount);
  }

  getMaximumAccepted(_item: Item): number {
    return this.linkedCore !== null ? this.linkedCore.getMaximumAccepted(_item) : this.block.itemCapacity;
  }

  explosionItemCap(): number {
    // when linked to a core, containers/vaults are made significantly less explosive
    return this.linkedCore !== null ? Math.min(this.block.itemCapacity / 60, 6) : this.block.itemCapacity;
  }

  canPickup(): boolean {
    return this.linkedCore === null;
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
  }
}

// ===========================================================================
// Unloader
// ===========================================================================

class ContainerStat {
  building: Building | null = null;
  notStorage = false;
  canLoad = false;
  canUnload = false;
  loadFactor = 0;
  lastUsed = 0;
}

export class UnloaderBuild extends BehaviorBuild {
  unloadTimer = 0;
  rotations = 0;
  sortItem: Item | null = null;
  dumpingFrom: ContainerStat | null = null;
  dumpingTo: ContainerStat | null = null;
  possibleBlocks: ContainerStat[] = [];

  get speed(): number {
    return st<UnloaderStats>(this.block).speed ?? 1;
  }

  get allowCoreUnload(): boolean {
    return state.rules.allowCoreUnloaders;
  }

  onProximityUpdate(): void {
    // filter all blocks in the proximity that will never be able to trade items
    super.onProximityUpdate();
    this.possibleBlocks = [];

    for (let i = 0; i < this.proximity.length; i++) {
      const other = this.proximity[i];
      if (!other.interactable(this.team)) continue;

      // partial check
      const canLoad = !(other instanceof CoreBuild || other instanceof StorageBuild);
      const canUnload = other.canUnload() && (this.allowCoreUnload || canLoad || (other instanceof StorageBuild && other.linkedCore === null)) && other.items !== null;

      if (canLoad || canUnload) {
        const pb = new ContainerStat();
        pb.building = other;
        pb.notStorage = canLoad;
        this.possibleBlocks.push(pb);
      }
    }
  }

  private isPossibleItem(item: Item): boolean {
    let hasProvider = false;
    let hasReceiver = false;
    let isDistinct = false;

    for (const pb of this.possibleBlocks) {
      const other = pb.building!;

      pb.canLoad = pb.notStorage && other.acceptItem(this, item);
      pb.canUnload = other.canUnload() && other.items !== null && other.items.has(item);

      isDistinct = isDistinct || (hasProvider && pb.canLoad) || (hasReceiver && pb.canUnload);
      hasProvider = hasProvider || pb.canUnload;
      hasReceiver = hasReceiver || pb.canLoad;
    }
    return isDistinct;
  }

  updateTile(): void {
    this.unloadTimer += this.delta();
    if (this.unloadTimer < this.speed || this.possibleBlocks.length < 2) return;

    let item: Item | null = null;
    let any = false;

    if (this.sortItem !== null) {
      if (this.isPossibleItem(this.sortItem)) item = this.sortItem;
    } else {
      // selects the next item for nulloaders
      const allItems = content.byType(ContentType.item) as Item[];
      for (let i = 0; i < allItems.length; i++) {
        const id = (this.rotations + i + 1) % allItems.length;
        const possibleItem = allItems[id];

        if (this.isPossibleItem(possibleItem)) {
          item = possibleItem;
          break;
        }
      }
    }

    if (item != null) {
      this.rotations = item.id;
      const pbs = this.possibleBlocks;

      for (const pb of pbs) {
        const other = pb.building!;
        const maxAccepted = other.getMaximumAccepted(item);
        pb.loadFactor = maxAccepted === 0 || other.items === null ? 0 : other.items.get(item) / maxAccepted;
        pb.lastUsed = (pb.lastUsed + 1) % Number.MAX_SAFE_INTEGER;
      }

      // sort so it gives priority for blocks that can only either receive or
      // give (not both), and then by load, and then by last use
      pbs.sort((x, y) => {
        const unloadCore = Number(!x.notStorage) - Number(!y.notStorage);
        if (unloadCore !== 0) return unloadCore;
        const unloadPriority = Number(x.canUnload && !x.canLoad) - Number(y.canUnload && !y.canLoad);
        if (unloadPriority !== 0) return unloadPriority;
        const loadPriority = Number(x.canUnload || !x.canLoad) - Number(y.canUnload || !y.canLoad);
        if (loadPriority !== 0) return loadPriority;
        const loadFactor = x.loadFactor - y.loadFactor;
        if (loadFactor !== 0) return loadFactor;
        return y.lastUsed - x.lastUsed;
      });

      this.dumpingTo = null;
      this.dumpingFrom = null;

      // choose the building to accept the item
      for (const pb of pbs) {
        if (pb.canLoad) {
          this.dumpingTo = pb;
          break;
        }
      }

      // choose the building to take the item from
      for (let i = pbs.length - 1; i >= 0; i--) {
        if (pbs[i].canUnload) {
          this.dumpingFrom = pbs[i];
          break;
        }
      }

      // trade the items
      if (this.dumpingFrom !== null && this.dumpingTo !== null && (this.dumpingFrom.loadFactor !== this.dumpingTo.loadFactor || !this.dumpingFrom.canLoad)) {
        this.dumpingTo.building!.handleItem(this, item);
        this.dumpingFrom.building!.removeStack(item, 1);
        this.dumpingTo.lastUsed = 0;
        this.dumpingFrom.lastUsed = 0;
        any = true;
      }
    }

    if (any) {
      this.unloadTimer %= this.speed;
    } else {
      this.unloadTimer = Math.min(this.unloadTimer, this.speed);
    }
  }

  config(): Item | null {
    return this.sortItem;
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    if (this.sortItem !== null) {
      Draw.color(this.sortItem.color);
      Fill.square(this.x, this.y, 2);
      Draw.color();
    }
  }

  version(): number {
    return 1;
  }

  write(write: Writes): void {
    write.s(this.sortItem === null ? -1 : this.sortItem.id);
  }

  read(read: Reads, revision: number): void {
    // Java UnloaderBuild.read: revision 0 stored the item id as a byte.
    const id = revision === 1 ? read.s() : read.b();
    this.sortItem = id === -1 ? null : content.get<Item>(ContentType.item, id) ?? null;
  }
}
