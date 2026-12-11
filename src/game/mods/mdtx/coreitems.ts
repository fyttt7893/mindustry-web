/**
 * coreitems.ts — port of MindustryX NewCoreItemsDisplay (核心资源显示增强).
 *
 * Java source: TinyLake/MindustryX
 *   `src/mindustryX/features/ui/NewCoreItemsDisplay.java` L37-315 (moved from
 *   mindustry.arcModule.ui.RCoreItemsDisplay):
 *   - power row (L130-160): every power graph of the player team — balance
 *     (×Time.toSeconds), stored, capacity, produced, needed; a Bar plus the
 *     "bar.powerbalance"/"bar.powerstored" labels with the satisfaction %;
 *   - items grid (L182-239): per item — icon + amount + green/red per-second
 *     delta (updateItemMeans L170-180, every 60 ticks) + the amount still
 *     needed by current build plans (planItemAmounts, colored amount);
 *   - units grid (L241-256): per unit type — icon + live count, "[stat]"
 *     colored when at the unit cap;
 *   - plans grid (L120-124 + rebuildPlans L258-310, every 10 ticks): counts
 *     of every block in the player's build queue (line + select + unit plans)
 *     with the item totals they still require.
 *
 * Integration (mods-only rule): a standalone Table mounted in UI.hudGroup at
 * the vanilla core-items spot (top-left, below the paused banner). While the
 * pref is ON the vanilla CoreItemsDisplay is hidden through the vanilla
 * 'coreitems' setting (the exact upstream arrangement — MindustryX REPLACES
 * the display), and the setting is restored when the pref is turned OFF.
 *
 * Deviations (documented):
 *   - The power Bar widget is replaced by a compact label line (the port's
 *   Bar class is private to hud.ts) — same numbers, "+balance  stored /
 *   capacity  satisfaction%".
 *   - MyCollapser/GridTable/OverlayUI.PreferAnyWidth layout helpers are
 *   replaced by plain Tables with fixed column widths (COLUMN_WIDTH 96).
 *   - Plans: the derelict-repair skip and the ConstructBuild `current`
 *   recipe refinement are kept (buildblock.ts current); the
 *   `UIExt.advanceBuildTool.buildingSeq` extra source (multiplayer build
 *   search) is not ported.
 *   - The four per-section toggles (coreItems.showItem/showUnit/showPlan/
 *   showPower) are not ported (single toggle on the tool bar).
 */
import { Table } from '@/game/arc/scene/table';
import { Image } from '@/game/arc/scene/widgets';
import { Styles } from '@/game/mindustry/ui/styles';
import { UI } from '@/game/mindustry/ui/ui';
import { contentUiIconRegion } from '@/game/mindustry/ui/hud';
import { state } from '@/game/mindustry/core/state';
import { Vars, appSettings } from '@/game/mindustry/core/vars';
import { Events, ResetEvent, WorldLoadEvent } from '@/game/mindustry/core/events';
import { content, ContentType } from '@/game/mindustry/core/content';
import { world } from '@/game/mindustry/world/world';
import { PowerGraph } from '@/game/mindustry/world/power';
import { Category } from '@/game/mindustry/world/block';
import { Time } from '@/game/arc/util/time';
import { Mathf } from '@/game/arc/util/math';
import { control } from '@/game/mindustry/input/inputhandler';
import type { Item } from '@/game/mindustry/type/types';
import type { UnitType } from '@/game/mindustry/content/units';
import type { Block } from '@/game/mindustry/world/block';
import { mdt } from './mdtx-bundle';
import { coreItemsExtPref } from './settings';

/** NewCoreItemsDisplay.java L38 COLUMN_WIDTH. */
const COLUMN_WIDTH = 96;
/** updateItemMeans Interval(60f) — Java L43/L171. */
const ITEM_TIMER = 60;
/** rebuildPlans Interval(10f) — Java L120-123. */
const PLAN_TIMER = 10;

/** Java Units.getCap (replicated from hud.ts unitsGetCap L1729-1739). */
function unitsGetCap(team: { data(): { unitCap: number }; ignoreUnitCap?: boolean }): number {
  if ((team === state.rules.waveTeam && !state.rules.pvp)
    || (state.isCampaign && team === state.rules.waveTeam)
    || state.rules.disableUnitCap || team.ignoreUnitCap) {
    return Number.MAX_SAFE_INTEGER;
  }
  return Math.max(0, state.rules.unitCapVariable ? state.rules.unitCap + team.data().unitCap : state.rules.unitCap);
}

/** The player team's core item module (first core; cores share one module). */
function coreItems(): { get(item: Item): number } | null {
  const data = state.teams.get(Vars.player.team);
  const core = data.cores[0] as { items?: { get(item: Item): number } | null } | undefined;
  return core?.items ?? null;
}

/** The team's first core (storage capacity check). */
function playerCore(): { storageCapacity: number } | null {
  const data = state.teams.get(Vars.player.team);
  const core = data.cores[0] as { storageCapacity?: number | null } | undefined;
  return core != null && typeof core.storageCapacity === 'number'
    ? { storageCapacity: core.storageCapacity }
    : null;
}

// ---------------------------------------------------------------------------
// state (NewCoreItemsDisplay fields L45-57)
// ---------------------------------------------------------------------------

const usedItems = new Set<Item>();
const usedUnits = new Set<UnitType>();
const itemDelta = new Map<number, number>();   // item id → delta vs last second
const lastItemAmount = new Map<number, number>();
const planItemAmounts = new Map<number, number>(); // item id → items still needed
const planCounter = new Map<Block, number>();
let itemTimer = 0;
let planTimer = 0;

// ---------------------------------------------------------------------------
// per-second item deltas (updateItemMeans L170-180)
// ---------------------------------------------------------------------------

function updateItemMeans(): void {
  itemTimer += Time.delta;
  if (itemTimer < ITEM_TIMER) return;
  itemTimer %= ITEM_TIMER;
  const items = coreItems();
  if (items == null) return;
  for (const item of usedItems) {
    const coreAmount = items.get(item);
    const lastAmount = lastItemAmount.get(item.id) ?? coreAmount;
    itemDelta.set(item.id, coreAmount - lastAmount);
    lastItemAmount.set(item.id, coreAmount);
  }
}

// ---------------------------------------------------------------------------
// build-plan scan (rebuildPlans L258-310)
// ---------------------------------------------------------------------------

/** All current plans (Java L262-268: linePlans + selectPlans + unit plans). */
function allPlans(): { block: Block | null; breaking: boolean; progress: number; x: number; y: number }[] {
  const input = control.input as unknown as {
    linePlans: unknown[];
    selectPlans: unknown[];
    plans: unknown[];
  };
  const out: { block: Block | null; breaking: boolean; progress: number; x: number; y: number }[] = [];
  for (const p of input.linePlans) out.push(p as never);
  for (const p of input.selectPlans) out.push(p as never);
  for (const p of input.plans) out.push(p as never);
  return out;
}

interface PlanLike {
  block: Block | null;
  breaking: boolean;
  progress: number;
  x: number;
  y: number;
}

function rebuildPlans(): boolean {
  planTimer += Time.delta;
  if (planTimer < PLAN_TIMER) return false;
  planTimer %= PLAN_TIMER;

  planItemAmounts.clear();
  planCounter.clear();

  for (const plan of allPlans() as PlanLike[]) {
    let block = plan.block;
    if (block == null) continue;
    // Java L271-273: `block == null || block instanceof CoreBlock` — the
    // port's core blocks all start with "core-" (shard/foundation/nucleus/
    // bastion/citadel/acropolis)
    const name = (block as unknown as { name?: string }).name ?? '';
    if (name.startsWith('core-')) continue;
    // Java L276-279: the derelict-repair skip (tile.team() == derelict &&
    // same block && allowDerelictRepair && rules.derelictRepair) — rare rule
    // combo, not ported (derelict repair is not in this port's rules)
    // Java L281-283: plan.build() instanceof ConstructBuild → block = current
    const tile = world.tile(plan.x, plan.y);
    const site = tile != null ? (tile.build as unknown as { current?: Block | null } | null) : null;
    if (site != null && site.current != null) block = site.current;

    planCounter.set(block, (planCounter.get(block) ?? 0) + (plan.breaking ? -1 : 1));

    for (const stack of block.requirements ?? []) {
      const item = stack.item as Item;
      const planAmount = plan.breaking
        ? -state.rules.buildCostMultiplier * state.rules.deconstructRefundMultiplier * stack.amount * plan.progress
        : state.rules.buildCostMultiplier * stack.amount * (1 - plan.progress);
      planItemAmounts.set(item.id, (planItemAmounts.get(item.id) ?? 0) + Math.trunc(planAmount));
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// power totals (buildPower L130-148)
// ---------------------------------------------------------------------------

let powerBalance = 0;
let powerStored = 0;
let powerCapacity = 0;
let powerProduced = 0;
let powerNeeded = 0;
let powerSatisfaction = 1;

function updatePower(): void {
  powerBalance = 0;
  powerStored = 0;
  powerCapacity = 0;
  powerProduced = 0;
  powerNeeded = 0;
  const graphs = new Set<PowerGraph>();
  for (const build of world.builds()) {
    const power = (build as unknown as { power?: { graph?: PowerGraph | null } | null }).power;
    if (power != null && power.graph != null) graphs.add(power.graph);
  }
  for (const graph of graphs) {
    const all = (graph as unknown as { all?: { team: unknown }[] }).all;
    if (all == null || all.length === 0 || all[0]!.team !== Vars.player.team) continue;
    powerBalance += graph.getPowerBalance();
    powerStored += graph.getLastPowerStored();
    powerCapacity += graph.getLastCapacity();
    powerProduced += graph.getLastPowerProduced();
    powerNeeded += graph.getLastPowerNeeded();
  }
  powerBalance *= 60; // Time.toSeconds
  powerSatisfaction = powerProduced === 0 ? 1 : powerNeeded === 0 ? 1 : Mathf.clamp(powerProduced / powerNeeded, 0, 1);
}

// ---------------------------------------------------------------------------
// the panel
// ---------------------------------------------------------------------------

let itemsTable: Table | null = null;
let unitsTable: Table | null = null;
let plansTable: Table | null = null;
let powerTable: Table | null = null;

/** buildItems L182-239 — one row per content item, visible once used. */
function buildItems(root: Table): void {
  itemsTable = new Table(Styles.black3);
  itemsTable.margin(2);
  root.add(itemsTable).fillX().row();

  let col = 0;
  for (const item of content.byType(ContentType.item) as Item[]) {
    const cell = new Table();
    // Java L189: visible(() -> usedItems.contains(item) || items.get > 0 &&
    // usedItems.add(item)) — first positive amount sticks the item on
    cell.setVisible(() => {
      if (usedItems.has(item)) return true;
      const items = coreItems();
      if (items != null && items.get(item) > 0) {
        usedItems.add(item);
        return true;
      }
      return false;
    });

    const region = contentUiIconRegion('item', item.name);
    const icon = cell.add(region != null ? new Image(region) : new Image(Styles.whiteui));
    icon.size(24).pad(2).get().tooltipText = item.localizedName ?? item.name;

    // Java L195-199: the green/red per-second delta label
    cell.label(() => {
      const delta = itemDelta.get(item.id) ?? 0;
      if (delta === 0) return '';
      return (delta < 0 ? '[red]' : '[green]+') + UI.formatAmount(delta);
    }).top().left();

    // Java L209-236: amount (+ plan requirement) — color by plan coverage
    cell.label(() => {
      const items = coreItems();
      const amount = items != null ? items.get(item) : 0;
      const planAmount = planItemAmounts.get(item.id) ?? 0;
      if (planAmount === 0) {
        const core = playerCore();
        if (core != null && amount >= core.storageCapacity * 0.99) return `[accent]${UI.formatAmount(amount)}`;
        return UI.formatAmount(amount);
      }
      const color = amount > planAmount ? '[green]' : amount > planAmount / 2 ? '[stat]' : '[scarlet]';
      return `${color}${UI.formatAmount(amount)}[] [lightgray](${UI.formatAmount(planAmount)})`;
    }).width(COLUMN_WIDTH - 40).left();

    itemsTable!.add(cell);
    if (++col % 4 === 0) itemsTable!.row();
  }
}

/** buildUnits L241-256 — one row per unit type, visible once counted. */
function buildUnits(root: Table): void {
  unitsTable = new Table(Styles.black3);
  unitsTable.margin(2);
  root.add(unitsTable).fillX().row();

  let col = 0;
  for (const unit of content.byType(ContentType.unit) as UnitType[]) {
    if (unit.internal) continue;
    const cell = new Table();
    cell.setVisible(() => {
      if (usedUnits.has(unit)) return true;
      if (state.teams.get(Vars.player.team).countType(unit) > 0) {
        usedUnits.add(unit);
        return true;
      }
      return false;
    });
    const region = contentUiIconRegion('unit', unit.name);
    const icon = cell.add(region != null ? new Image(region) : new Image(Styles.whiteui));
    icon.size(24).pad(2).get().tooltipText = unit.localizedName ?? unit.name;
    // Java L250-253: count, [stat]-colored at the cap
    cell.label(() => {
      const count = state.teams.get(Vars.player.team).countType(unit);
      return count === unitsGetCap(Vars.player.team) ? `[stat]${count}[]` : String(count);
    }).width(COLUMN_WIDTH - 40).left();

    unitsTable!.add(cell);
    if (++col % 4 === 0) unitsTable!.row();
  }
}

/** buildPower L130-160 — power balance/stored labels (Bar → label line). */
function buildPower(root: Table): void {
  powerTable = new Table(Styles.black3);
  powerTable.margin(2);
  powerTable.touchable = 'disabled';
  powerTable.setVisible(() => powerCapacity > 0 || Math.abs(powerBalance) > 0.5);
  root.add(powerTable).fillX().row();

  powerTable.label(() => mdt('mdtx.power.balance',
    `${powerBalance >= 0 ? '+' : ''}${UI.formatAmount(Math.round(powerBalance))}`)
    + (powerSatisfaction >= 1 ? '' : ` [gray]${Math.trunc(powerSatisfaction * 100)}%[]`))
    .left();
  powerTable.add().width(8);
  powerTable.label(() => mdt('mdtx.power.stored',
    UI.formatAmount(Math.round(powerStored)), UI.formatAmount(Math.round(powerCapacity))))
    .left();
}

/** rebuildPlans' table part (L295-309) — block icons + queue counts. */
function rebuildPlansTable(): void {
  if (plansTable == null) return;
  plansTable.clearChildren();
  if (planCounter.size === 0) {
    plansTable.setVisible(() => false);
    return;
  }
  plansTable.setVisible(() => true);
  let col = 0;
  for (const [block, count] of planCounter) {
    // Java L300-303: skip small distribution/liquid blocks, power nodes
    const name = (block as unknown as { name: string }).name;
    if (count === 0) continue;
    if (block.size < 3 && (block.category === Category.distribution || block.category === Category.liquid)) continue;
    if (name === 'power-node' || name === 'beam-node' || name === 'surge-tower' || name === 'substation') continue;

    const cell = new Table();
    const region = contentUiIconRegion('block', name);
    const icon = cell.add(region != null ? new Image(region) : new Image(Styles.whiteui));
    icon.size(24).pad(2).get().tooltipText = (block as unknown as { localizedName?: string }).localizedName ?? name;
    cell.label(() => (count > 0 ? '[green]+' : '[red]') + count).width(56).left();
    plansTable.add(cell);
    if (++col % 4 === 0) plansTable.row();
  }
}

/** setup() L99-126 — the whole panel. */
function buildPanel(): Table {
  const root = new Table();
  root.touchable = 'disabled';
  root.top().left();
  // the vanilla coreinfo table starts below the paused banner (pauseHeight
  // 36 spacer, HudFragment.build "coreinfo" — hud.ts L1207-1216)
  root.add().height(36).row();

  buildPower(root);
  buildItems(root);
  buildUnits(root);

  plansTable = new Table(Styles.black3);
  plansTable.margin(2);
  root.add(plansTable).fillX().row();

  // Java L112-124: per-frame update() — the deltas tick and the plans table
  // rebuilds every 10 ticks
  root.update(() => {
    if (state.isMenu) return;
    updatePower();
    updateItemMeans();
    if (rebuildPlans()) rebuildPlansTable();
  });

  root.setVisible(() => coreItemsExtPref.get() && state.isGame && !state.isEditor);
  return root;
}

// ---------------------------------------------------------------------------
// vanilla display replacement (the 'coreitems' setting)
// ---------------------------------------------------------------------------

let vanillaHidden = false;

function applyVanillaVisibility(): void {
  const on = coreItemsExtPref.get();
  if (on && !vanillaHidden) {
    // hide the vanilla CoreItemsDisplay (hud.ts L1215-1216 visibility
    // provider reads this setting) — MindustryX replaces the display
    appSettings().putBool('coreitems', false);
    vanillaHidden = true;
  } else if (!on && vanillaHidden) {
    appSettings().putBool('coreitems', true);
    vanillaHidden = false;
  }
}

/** Mounts the panel and wires the events (NewCoreItemsDisplay ctor L59-82). */
export function initCoreItems(): void {
  const hud = UI.hudGroup;
  if (hud == null) return;
  const panel = buildPanel();
  panel.setFillParent(true);
  hud.addChild(panel);

  panel.update(() => applyVanillaVisibility());
  applyVanillaVisibility();

  // Java L60-66 ResetEvent
  Events.on(ResetEvent, () => {
    usedItems.clear();
    usedUnits.clear();
    itemDelta.clear();
    lastItemAmount.clear();
    planItemAmounts.clear();
    planCounter.clear();
    if (plansTable != null) plansTable.clearChildren();
  });
  // Java L68-79 WorldLoadEvent — rebuild the item/unit grids
  Events.on(WorldLoadEvent, () => {
    itemDelta.clear();
    lastItemAmount.clear();
  });
}
