/**
 * transfer-scan.ts — port of MindustryX "NewTransferScanMode" (物流扫描).
 *
 * Java source: TinyLake/MindustryX
 *   - `src/mindustryX/features/RenderExt.java` L68
 *     `CheckPref("gameUI.transportScan")` + L173
 *     `if(transportScan.get()) NewTransferScanMode.INSTANCE.draw();`
 *   - `src/mindustryX/features/NewTransferScanMode.kt` L45-416 — the whole
 *     object: hover a building and the four traversal passes draw its ITEM /
 *     LIQUID transport chains (output in green/cyan, input in orange/blue)
 *     with pulsing connection lines, start dots and direction arrows.
 *
 * Wiring (W27-C2, same pattern as mouseinfo.ts): the draw dispatch lives on
 * renderer.drawOverlays (the Layer.overlayUI pass) — every frame while the
 * pref is on: resolve the hovered building from the cursor world position,
 * `Drawf.selected(build, Pal.accent)` highlight, then
 *   drawOutput(ITEM, itemOutputColor)     — where do its items GO
 *   drawOutput(LIQUID, liquidOutputColor)
 *   drawInput(ITEM, itemInputColor)       — where do its items COME FROM
 *   drawInput(LIQUID, liquidInputColor)
 * each with its own `visited` edge-set reset (NewTransferScanMode.kt L59-73).
 *
 * Port deviations (documented per adaptor):
 *   - The dispatch is by CLASS + a few block NAMES where the port's class
 *     tree differs from vanilla: the port's liquid-void (apply.ts
 *     LiquidVoidBehavior) EXTENDS LiquidRouterBuild while upstream's is its
 *     own Building → the 'liquid-void' name check runs first; the port's
 *     LiquidBridgeBuild/DirectionLiquidBridgeBuild extend ItemBridgeBuild/
 *     DirectionBridgeBuild exactly like vanilla, so subclass-first dispatch
 *     preserves the upstream when-order.
 *   - UnitCargoUnloadPoint / Incinerator are not ported (apply.ts gaps) —
 *     those blocks fall through to DefaultAdaptor (upstream's `else` branch).
 *   - MassDriver.arcLinkValid() (patch 0042) is the port's protected
 *     linkValid() — same body (world.build(link) instanceof MassDriverBuild &&
 *     same block && same team && within range).
 *   - ItemBridge.arcCheckAccept (patch 0042) maps to the port's protected
 *     checkAccept(source, world.tile(link)) — the accept-side of the same
 *     check; the patch's rel==rel2 flip is a MindustryX behavior change not
 *     replicated in core code (transportScan only needs the accept predicate).
 *   - StackConveyor.outputRouter is a block field upstream; the port keeps it
 *     in StackConveyorStats (default true) — read through behavior-bridge st.
 *   - `Drawf.selected(build, color)` — the port's tile-coord overload
 *     (build.tileX, build.tileY) is the same geometry as Java's world-coord
 *     Building overload (x = tileX*tilesize + block.offset).
 *   - Java IntSet/ArrayDeque → Set<number>/array; the stack-overflow marker
 *     (kotlin L176-180 draws Icon.none in orange) draws nothing here (no
 *     Icon.none region) — the traversal still stops at maxStack = 128 (the
 *     same guard as upstream L75-86/L116-127).
 *   - GenericCrafterAdaptor reads the port's GenericCrafterStats
 *     outputItems/outputLiquids (arrays without per-item filter arrays); the
 *     INPUT filter chain over `from`-crafter outputs checks the hovered
 *     block's itemFilter/liquidFilter by output item/liquid id, same as
 *     upstream L381-397.
 */
import { Color } from '@/game/arc/graphics/color';
import { Draw, Lines, Fill } from '@/game/arc/graphics/batch';
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { world } from '@/game/mindustry/world/world';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { Drawf, Lod } from '@/game/mindustry/graphics/drawf';
import { Pal } from '@/game/mindustry/entities/effects';
import { Items } from '@/game/mindustry/content/items';
import type { Item, Liquid } from '@/game/mindustry/type/types';
import type { Building } from '@/game/mindustry/world/building';
import { mouseWorld } from './mouseinfo';
import { transportScanPref } from './settings';

import {
  ConveyorBuild, RouterBuild, JunctionBuild, SorterBuild, OverflowGateBuild,
  DuctBuild, DirectionBridgeBuild, DirectionLiquidBridgeBuild,
  OverflowDuctBuild, ItemBridgeBuild, LiquidBridgeBuild,
  DuctRouterBuild, DuctJunctionBuild, DirectionalUnloaderBuild,
  ConduitBuild, LiquidRouterBuild, LiquidJunctionBuild,
  ItemSourceBuild, LiquidSourceBuild, ItemVoidBuild,
} from '@/game/mindustry/world/blocks/distribution';
import { StackConveyorBuild, MassDriverBuild } from '@/game/mindustry/world/blocks/transport2';
import {
  GenericCrafterBuild, DrillBuild, PumpBuild, WallCrafterBuild,
} from '@/game/mindustry/world/blocks/production';
import { BeamDrillBuild } from '@/game/mindustry/world/blocks/apply';
import { UnloaderBuild, CoreBuild, StorageBuild } from '@/game/mindustry/world/blocks/storage';
import { LandingPadBuild } from '@/game/mindustry/world/blocks/launch';
import { st } from '@/game/mindustry/world/blocks/behavior-bridge';

// NewTransferScanMode.kt L46-49.
const itemInputColor = new Color().setHex('ff8000');
const itemOutputColor = new Color().setHex('80ff00');
const liquidInputColor = new Color().setHex('4080ff');
const liquidOutputColor = new Color().setHex('00ffff');

/** TransportType (kotlin L51-53). */
const enum TransportType { ITEM, LIQUID }

// ---------------------------------------------------------------------------
// per-pass state (kotlin L75-82 module fields)
// ---------------------------------------------------------------------------

const maxStack = 128;

let startBuild: Building | null = null;
let type = TransportType.ITEM;
let drawColor = itemOutputColor;
const visited = new Set<number>();
const stack: Building[] = [];

// ---------------------------------------------------------------------------
// adaptor base (kotlin L182-198)
// ---------------------------------------------------------------------------

/**
 * BuildingAdaptor — the per-block transport semantics for ONE pass:
 * active outputs, passive inputs and active (pulling) inputs. isEndPoint
 * marks sources/voids/crafters whose chain terminates there (they get
 * selected in the traversal's color instead of being followed).
 */
abstract class BuildingAdaptor {
  constructor(public readonly isEndPoint = false) {}

  // active output, haven't checked input
  canOutput(to: Building): boolean { return this.getOutputs().includes(to); }
  getOutputs(): Building[] { return []; }
  getOutputsFrom(_from: Building): Building[] { return this.getOutputs(); }

  // passive input
  canInput(_from: Building): boolean { return false; }
  canInputFromTo(from: Building, _to: Building): boolean { return this.canInput(from); }

  // active input (pull) from other building, like unloader — no canOutput check
  activeInput(from: Building): boolean { return this.activeInputs().includes(from); }
  activeInputs(): Building[] { return []; }
}

/** kotlin L415: `private object NoopAdaptor : BuildingAdaptor()`. */
const NoopAdaptor = new (class extends BuildingAdaptor {})();

/** kotlin L200-201 itemOnly/liquidOnly — NoopAdaptor outside the pass type. */
function itemOnly(body: () => BuildingAdaptor): BuildingAdaptor {
  return type === TransportType.ITEM ? body() : NoopAdaptor;
}
function liquidOnly(body: () => BuildingAdaptor): BuildingAdaptor {
  return type === TransportType.LIQUID ? body() : NoopAdaptor;
}

/** kotlin listOfNotNull(build.front()) — Java's front() is @Nullable. */
function nonNull(b: Building | null): Building[] {
  return b !== null ? [b] : [];
}

// ---------------------------------------------------------------------------
// concrete adaptors (kotlin L240-415)
// ---------------------------------------------------------------------------

/** kotlin L240-249 — conveyors + conduits (directional, front-output). */
class ConveyorAdaptor extends BuildingAdaptor {
  constructor(private build: Building) { super(); }

  override getOutputs(): Building[] { return nonNull(this.build.front()); }

  override canInput(from: Building): boolean {
    if (from === this.build.front()) return false;
    // ITEM: `from is ConveyorBuild || build !is ArmoredConveyorBuild`;
    // LIQUID: `from is ConduitBuild || build !is ArmoredConduitBuild` — the
    // port identifies the armored variants by block name (distribution.ts
    // L376/L1406-1407): armored conveyors only take from other conveyors,
    // plated/reinforced conduits only from other conduits.
    if (type === TransportType.ITEM) {
      return from instanceof ConveyorBuild || this.build.block!.name !== 'armored-conveyor';
    }
    return from instanceof ConduitBuild
      || (this.build.block!.name !== 'plated-conduit' && this.build.block!.name !== 'reinforced-conduit');
  }
}

/** kotlin L251-278 — stack conveyors (state machine: 2 unload / 1 load / 0 move). */
class StackConveyorAdaptor extends BuildingAdaptor {
  constructor(private build: StackConveyorBuild) { super(); }

  /** (build.block as StackConveyor).outputRouter — port: StackConveyorStats. */
  private outputRouter(): boolean {
    return st<{ outputRouter?: boolean }>(this.build.block).outputRouter !== false;
  }

  override getOutputs(): Building[] {
    const front = this.build.front();
    const back = this.build.back();
    switch (this.build.state) {
      // 输出模式 (stateUnload = 2)
      case 2: return this.outputRouter()
        ? this.build.proximity.filter((b) => b !== back)
        : nonNull(front);
      // 输入模式 (stateLoad = 1)
      case 1: return nonNull(front);
      // 待机模式 (stateMove = 0)
      default: return this.build.proximity.filter((b) => b instanceof StackConveyorBuild);
    }
  }

  override canInput(from: Building): boolean {
    switch (this.build.state) {
      case 2: return from instanceof StackConveyorBuild && from === this.build.back();
      case 1: return from !== this.build.front();
      default: return from instanceof StackConveyorBuild && from.front() === this.build;
    }
  }
}

/** kotlin L280-283 — routers (all directions in, all out). */
class RouterAdaptor extends BuildingAdaptor {
  constructor(private build: Building) { super(); }
  override getOutputs(): Building[] { return this.build.proximity.slice(); }
  override canInput(_from: Building): boolean { return true; }
}

/** kotlin L285-290 — sorters + overflow gates (instantTransfer). */
class InstantAdaptor extends BuildingAdaptor {
  constructor(private build: Building) { super(); }
  override getOutputs(): Building[] { return this.build.proximity.slice(); }
  override getOutputsFrom(from: Building): Building[] {
    // from instant → forward only to non-instant neighbors
    return from.block!.instantTransfer
      ? this.build.proximity.filter((b) => !b.block!.instantTransfer)
      : this.getOutputs();
  }
  override canInput(_from: Building): boolean { return true; }
  override canInputFromTo(from: Building, to: Building): boolean {
    // !(from.block.instantTransfer && to.block.instantTransfer)
    return !(from.block!.instantTransfer && to.block!.instantTransfer);
  }
}

/** kotlin L292-296 — unloaders (pull from storage, output to non-storage). */
class UnloaderAdaptor extends BuildingAdaptor {
  constructor(private build: Building) { super(); }
  override getOutputs(): Building[] {
    // `it.block !is StorageBlock` — the port: CoreBuild || StorageBuild
    // (storage.ts — the port's CoreBuild does not extend StorageBuild).
    return this.build.proximity.filter((b) => !(b instanceof CoreBuild || b instanceof StorageBuild));
  }
  override activeInput(from: Building): boolean {
    return from.items !== null && from.canUnload();
  }
  override activeInputs(): Building[] {
    return this.build.proximity.filter((b) => this.activeInput(b));
  }
}

/** kotlin L298-302 — directional unloaders (back in, front out). */
class DirectionalUnloaderAdaptor extends BuildingAdaptor {
  constructor(private build: Building) { super(); }
  override getOutputs(): Building[] { return nonNull(this.build.front()); }
  override activeInput(from: Building): boolean {
    return from.items !== null && from.canUnload() && from === this.build.back();
  }
  override activeInputs(): Building[] {
    const back = this.build.back();
    return back !== null && this.activeInput(back) ? [back] : [];
  }
}

/** kotlin L304-322 — item/liquid bridges (teleport links + fallback dumps). */
class BridgeAdaptor extends BuildingAdaptor {
  private build: ItemBridgeBuild;
  constructor(build: Building) {
    super();
    this.build = build as unknown as ItemBridgeBuild;
  }

  private linkValid(): boolean {
    // block.linkValid(build.tile, world.tile(build.link))
    return this.build.linkValid(this.build.tile, world.tile(this.build.link));
  }

  override getOutputs(): Building[] {
    if (this.linkValid()) return nonNull(world.build(this.build.link));
    return this.build.proximity.filter((b) => this.build.canDump(b, Items.copper));
  }

  override canInput(from: Building): boolean {
    // arcCheckAccept (patch 0042): checkAccept(source, world.tile(link))
    return (this.build as unknown as {
      checkAccept(source: Building, link: ReturnType<typeof world.tile>): boolean;
    }).checkAccept(from, world.tile(this.build.link));
  }

  override activeInputs(): Building[] {
    // 从链接源接收 (the incoming positions set)
    const out: Building[] = [];
    for (const pos of this.build.incoming) {
      const source = world.tile(pos)?.build ?? null;
      if (source !== null) out.push(source);
    }
    return out;
  }
}

/** kotlin L324-339 — junctions (pass through to the opposite side). */
class JunctionAdaptor extends BuildingAdaptor {
  constructor(private build: Building) { super(); }

  private otherSide(a: Building): Building | null {
    const dir = a.relativeTo(this.build);
    // Java build.nearby(dir) — the port's direction-overload is nearbyRot
    // (building.ts L608-617; 0=+x, 1=+y, 2=-x, 3=-y — the same Geometry.d4
    // convention relativeTo returns).
    return dir === -1 ? null : this.build.nearbyRot(dir);
  }

  override getOutputs(): Building[] { return this.build.proximity.slice(); }
  override getOutputsFrom(from: Building): Building[] { return nonNull(this.otherSide(from)); }
  override canOutput(to: Building): boolean {
    const from = this.otherSide(to);
    return from !== null && getWrapper(from).canOutput(this.build);
  }
  override canInputFromTo(from: Building, to: Building): boolean {
    return from === this.otherSide(to) && getWrapper(to).canInput(from);
  }
  override canInput(from: Building): boolean {
    const to = this.otherSide(from);
    return to !== null && getWrapper(to).canInput(this.build);
  }
}

/** kotlin L341-352 — mass drivers (teleport to the linked driver). */
class MassDriverAdaptor extends BuildingAdaptor {
  constructor(private build: MassDriverBuild) { super(); }

  private linkValid(): boolean {
    // arcLinkValid (patch 0042) = linkValid (transport2.ts L1187-1193)
    return (this.build as unknown as { linkValid(): boolean }).linkValid();
  }

  override getOutputs(): Building[] {
    if (this.linkValid()) {
      const target = world.build(this.build.link);
      return target !== null ? [target] : [];
    }
    return this.build.proximity.slice();
  }

  override canInput(from: Building): boolean {
    return this.linkValid()
      || (from instanceof MassDriverBuild && from.link === this.build.pos());
  }
}

/** kotlin L354-369 — duct bridges (directional link, else front). */
class DirectionBridgeAdaptor extends BuildingAdaptor {
  constructor(private build: DirectionBridgeBuild) { super(); }

  override getOutputs(): Building[] {
    const link = this.build.findLink();
    return link !== null ? [link] : nonNull(this.build.front());
  }

  override activeInputs(): Building[] {
    return this.build.occupied.filter((b): b is DirectionBridgeBuild => b !== null);
  }

  override canInput(from: Building): boolean {
    if (this.build.occupied.includes(from as DirectionBridgeBuild)) return true;
    const dir = from.relativeTo(this.build);
    return this.build.findLink() !== null && this.build.occupied[dir] == null;
  }
}

/** GenericCrafterAdaptor stats view (production.ts GenericCrafterStats). */
interface CrafterStatsView {
  outputItems?: { item: Item }[] | null;
  outputLiquids?: { liquid: Liquid }[] | null;
}

/** kotlin L371-397 — generic crafters (end point; filter-matched I/O). */
class GenericCrafterAdaptor extends BuildingAdaptor {
  private build: Building;
  private cstats: CrafterStatsView;
  private block: {
    hasItems: boolean; itemFilter: boolean[]; hasLiquids: boolean; liquidFilter: boolean[];
  };
  constructor(build: Building) {
    super(true);
    this.build = build;
    this.cstats = st<CrafterStatsView>(build.block);
    this.block = build.block as unknown as GenericCrafterAdaptor['block'];
  }

  override getOutputs(): Building[] {
    if (type === TransportType.ITEM && this.cstats.outputItems == null) return [];
    if (type === TransportType.LIQUID && this.cstats.outputLiquids == null) return [];
    return this.build.proximity.slice();
  }

  override canInput(from: Building): boolean {
    if (type === TransportType.ITEM) {
      if (!this.block.hasItems) return false;
      // `(from.block as? GenericCrafter)?.let { b -> return b.outputItems != null
      // && b.outputItems.any { block.itemFilter[it.item.id] } }` — a crafter
      // source must produce something THIS block accepts; anything else falls
      // to this block's own filter.
      if (from instanceof GenericCrafterBuild) {
        const fromStats = st<CrafterStatsView>(from.block);
        return fromStats.outputItems != null
          && fromStats.outputItems.some((s) => this.block.itemFilter[s.item.id] === true);
      }
      return this.block.itemFilter.some((v) => v);
    }
    if (!this.block.hasLiquids) return false;
    if (from instanceof GenericCrafterBuild) {
      const fromStats = st<CrafterStatsView>(from.block);
      return fromStats.outputLiquids != null
        && fromStats.outputLiquids.some((s) => this.block.liquidFilter[s.liquid.id] === true);
    }
    return this.block.liquidFilter.some((v) => v);
  }
}

/** kotlin L400-402 — sources (drills/sources/landing pads — end points). */
class SourceAdaptor extends BuildingAdaptor {
  constructor(private build: Building) { super(true); }
  override getOutputs(): Building[] { return this.build.proximity.slice(); }
}

/** kotlin L404-406 — voids (accept everything, output nothing). */
class VoidAdaptor extends BuildingAdaptor {
  override canInput(_from: Building): boolean { return true; }
}

/** kotlin L408-413 — everything else (generic filter-based input). */
class DefaultAdaptor extends BuildingAdaptor {
  constructor(private build: Building) { super(); }
  override canInput(_from: Building): boolean {
    return type === TransportType.ITEM
      ? this.build.block!.hasItems && this.build.block!.itemFilter.some((v) => v)
      : this.build.block!.hasLiquids && this.build.block!.liquidFilter.some((v) => v);
  }
}

// ---------------------------------------------------------------------------
// getWrapper (kotlin L208-237) — the dispatch
// ---------------------------------------------------------------------------

/**
 * 获取建筑的包装器实例 (Get wrapper instance for build) — the when() branch
 * order is preserved; port-specific notes in the module header.
 */
export function getWrapper(build: Building): BuildingAdaptor {
  // port: liquid-void is a LiquidRouterBuild subclass here — name check first
  if (build.block !== null && build.block.name === 'liquid-void') {
    return liquidOnly(() => new VoidAdaptor());
  }
  if (build instanceof ConduitBuild) return liquidOnly(() => new ConveyorAdaptor(build));
  if (build instanceof LiquidRouterBuild) return liquidOnly(() => new RouterAdaptor(build));
  if (build instanceof LiquidBridgeBuild) return liquidOnly(() => new BridgeAdaptor(build));
  if (build instanceof LiquidJunctionBuild) return liquidOnly(() => new JunctionAdaptor(build));
  // DirectionLiquidBridge.DuctBridgeBuild extends DirectionBridgeBuild — the
  // liquid subclass must dispatch before the shared item base (kotlin L212-213)
  if (build instanceof DirectionLiquidBridgeBuild) return liquidOnly(() => new DirectionBridgeAdaptor(build));
  if (build instanceof PumpBuild || build instanceof LiquidSourceBuild) {
    return liquidOnly(() => new SourceAdaptor(build));
  }

  if (build instanceof ConveyorBuild || build instanceof DuctBuild) {
    return itemOnly(() => new ConveyorAdaptor(build));
  }
  if (build instanceof RouterBuild) return itemOnly(() => new RouterAdaptor(build));
  if (build instanceof SorterBuild || build instanceof OverflowGateBuild) {
    return itemOnly(() => new InstantAdaptor(build));
  }
  if (build instanceof ItemBridgeBuild) return itemOnly(() => new BridgeAdaptor(build));
  if (build instanceof StackConveyorBuild) return itemOnly(() => new StackConveyorAdaptor(build));
  if (build instanceof JunctionBuild || build instanceof DuctJunctionBuild) {
    return itemOnly(() => new JunctionAdaptor(build));
  }
  if (build instanceof DirectionBridgeBuild) return itemOnly(() => new DirectionBridgeAdaptor(build));
  if (build instanceof UnloaderBuild) return itemOnly(() => new UnloaderAdaptor(build));
  if (build instanceof DirectionalUnloaderBuild) return itemOnly(() => new DirectionalUnloaderAdaptor(build));
  if (build instanceof MassDriverBuild) return itemOnly(() => new MassDriverAdaptor(build));
  if (build instanceof OverflowDuctBuild || build instanceof DuctRouterBuild) {
    return itemOnly(() => new RouterAdaptor(build));
  }
  if (build instanceof ItemSourceBuild) return itemOnly(() => new SourceAdaptor(build));
  if (build instanceof LandingPadBuild) return itemOnly(() => new SourceAdaptor(build));
  if (build instanceof DrillBuild || build instanceof BeamDrillBuild || build instanceof WallCrafterBuild) {
    return itemOnly(() => new SourceAdaptor(build));
  }
  if (build instanceof ItemVoidBuild || build instanceof CoreBuild) {
    return itemOnly(() => new VoidAdaptor());
  }

  if (build instanceof GenericCrafterBuild) return new GenericCrafterAdaptor(build);
  return new DefaultAdaptor(build);
}

// ---------------------------------------------------------------------------
// traversal (kotlin L59-139)
// ---------------------------------------------------------------------------

/** kotlin L59-73 — the main entry point. */
function draw(): void {
  // RenderExt.draw L170: `if(player == null || player.dead()) return;` —
  // the port's player is dead exactly when its unit is gone.
  if (Vars.player.unit == null) return;
  const pos = mouseWorld();
  const tile = world.tileWorld(pos.x, pos.y);
  const build = tile !== null ? tile.build : null;
  if (build === null) return;
  if (!build.isDiscovered(Vars.player.team)) return;

  // Drawf.selected(build, Pal.accent) — the port's tile-coord overload.
  Drawf.selected(build.tileX, build.tileY, build.block!, Pal.accent);
  startBuild = build;
  type = TransportType.ITEM; drawColor = itemOutputColor; drawOutput(build); visited.clear();
  type = TransportType.LIQUID; drawColor = liquidOutputColor; drawOutput(build); visited.clear();
  type = TransportType.ITEM; drawColor = itemInputColor; drawInput(build); visited.clear();
  type = TransportType.LIQUID; drawColor = liquidInputColor; drawInput(build); visited.clear();
}

/** kotlin L84-112 — follow the chain towards consumers. */
function drawOutput(build: Building, previous: Building | null = null): void {
  if (!visited.add(build.id * 10007 + (previous?.id ?? 0))) return;
  if (stack.length === maxStack) return; // drawStackOverflow — no Icon.none here
  const wrapper = getWrapper(build);
  if (wrapper.isEndPoint && build !== startBuild) {
    Drawf.selected(build.tileX, build.tileY, build.block!, drawColor);
    return;
  }
  const validReceiver: Building[] = [];
  // 主动输出 (active outputs — from the previous building's perspective)
  const outputs = previous !== null ? wrapper.getOutputsFrom(previous) : wrapper.getOutputs();
  for (const output of outputs) {
    if (!getWrapper(output).canInput(build)) continue;
    validReceiver.push(output);
  }
  // 被动拉取 (passive pull — neighbors actively pulling from this build)
  for (const it of build.proximity) {
    if (getWrapper(it).activeInput(build)) validReceiver.push(it);
  }
  stack.push(build);
  for (const output of validReceiver) {
    drawConnection(build, output, drawColor);
    drawOutput(output, build);
  }
  stack.pop();
}

/** kotlin L114-139 — follow the chain towards sources. */
function drawInput(build: Building, previous: Building | null = null): void {
  if (!visited.add(build.id * 10007 + (previous?.id ?? 0))) return;
  if (stack.length === maxStack) return; // drawStackOverflow — no Icon.none here
  const wrapper = getWrapper(build);
  if (wrapper.isEndPoint && build !== startBuild) {
    Drawf.selected(build.tileX, build.tileY, build.block!, drawColor);
    return;
  }
  const validSource: Building[] = [];
  // 已知输入/主动抽取 (known inputs / active pulls)
  validSource.push(...wrapper.activeInputs());
  // 检查邻居 (check neighbors that can feed this build)
  for (const receiver of build.proximity) {
    const canInput = previous !== null
      ? wrapper.canInputFromTo(receiver, previous)
      : wrapper.canInput(receiver);
    if (canInput && getWrapper(receiver).canOutput(build)) {
      validSource.push(receiver);
    }
  }
  stack.push(build);
  for (const source of validSource) {
    drawConnection(source, build, drawColor);
    drawInput(source, build);
  }
  stack.pop();
}

// ---------------------------------------------------------------------------
// connection rendering (kotlin L145-174)
// ---------------------------------------------------------------------------

/**
 * 绘制单个连接 (Draw single connection) — a pulsing line between the two
 * buildings' TILE centers, plus (when longer than one tile) the start dot
 * and a triangle direction arrow at the midpoint.
 */
function drawConnection(from: Building, to: Building, color: Color, alpha = 1): void {
  const x1 = from.tile!.drawx();
  const y1 = from.tile!.drawy();
  const x2 = to.tile!.drawx();
  const y2 = to.tile!.drawy();

  Draw.color(color, alpha * (Mathf.absin(Time.time, 4, 1) * 0.4 + 0.6));
  Lines.stroke(1.5);
  Lines.line(x1, y1, x2, y2);
  Draw.reset();

  const dst = Math.hypot(x2 - x1, y2 - y1);
  if (dst > Vars.tilesize && Lod.l1) {
    Draw.color(color, alpha * Lod.alpha1);

    // 起点圆点 (start dot)
    Fill.circle(x1, y1, 1.8);

    // 方向箭头 (direction arrow at the midpoint, pointing to `to`)
    const midX = (x1 + x2) / 2;
    const midY = (y1 + y2) / 2;
    const angle = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
    Fill.poly(midX, midY, 3, 3, angle);
    Draw.reset();
  }
}

// ---------------------------------------------------------------------------
// init — RenderExt.draw L173 wiring (`if(transportScan.get()) ... .draw()`)
// ---------------------------------------------------------------------------

/** Installs the drawOverlays pass (idempotent; off at the default pref). */
export function initTransferScan(): void {
  renderer.drawOverlays.push(() => {
    if (!transportScanPref.get() || state.isMenu || state.isEditor) return;
    draw();
    Draw.reset();
  });
}
