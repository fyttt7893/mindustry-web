/**
 * Tech tree runtime + research logic — port of:
 *   - mindustry/content/TechTree.java (TechNode runtime class, roots/all graph,
 *     requirements + researchCostMultipliers application, auto-objectives)
 *   - mindustry/ctype/UnlockableContent.java (unlocked / alwaysUnlocked /
 *     unlockedHost / unlock() / clearUnlock() semantics + settings persistence)
 *   - mindustry/game/Objectives.java (Research / Produce / SectorComplete /
 *     OnSector / OnPlanet complete() + display())
 *   - mindustry/ui/dialogs/ResearchDialog.java (selectable / locked / canSpend /
 *     spend / unlock cascade + ResearchEvent)
 *   - mindustry/core/Control.java checkAutoUnlocks (L350-360), playNewSector
 *     hasBase semantics (L567-584) and core-item unlocking (L717-720)
 *   - mindustry/core/Logic.java sector capture (L395-410)
 *
 * Persistence (localStorage via appSettings() — the port's Core.settings):
 *   - "<contentName>-unlocked"     bool   (Java UnlockableContent ctor + unlock())
 *   - "req-<content>-<item>"       number (Java TechNode.setupRequirements/save)
 *   - "sector-base-<planet>-<id>"  bool   (port equivalent of Java sector saves:
 *                                         playNewSector → saveSector → hasBase())
 *   - "sector-captured-<planet>-<id>" bool (Java Sector.info.wasCaptured)
 *   - "sector-items-<planet>-<id>"  json   (Java Sector.info.items — the banked
 *                                         core-item storage of a sector, written
 *                                         on run end; W12-F7b C7 / W13-A1)
 * Like Java, research state is GLOBAL across campaigns (settings-keyed), not
 * per-universe.
 *
 * The UI layer (ResearchDialog, W9-T2) consumes the exported `TechTree` graph
 * and the research/spend functions; the placement menu gates on
 * `contentUnlockedNow()` (Java PlacementFragment.unlocked → unlockedNowHost).
 */
import { ContentType, content, UnlockableContent } from '@/game/mindustry/core/content';
import {
  ItemStack, Item, Liquid, Planet, SectorPreset, StatusEffect, ItemModule,
} from '@/game/mindustry/type/types';
import { UnitType } from '@/game/mindustry/content/units';
import { Block, BlockFlag, ConsumeItems } from '@/game/mindustry/world/block';
import { Time } from '@/game/arc/util/time';
import { SerpuloTechTree, ErekirTechTree } from '@/game/mindustry/content/techtree';
import type { TechNode as TechNodeData, TechObjective } from '@/game/mindustry/content/techtree';
import { state } from '@/game/mindustry/core/state';
import { appSettings, Vars } from '@/game/mindustry/core/vars';
import {
  Events, UnlockEvent, ResearchEvent, SectorCaptureEvent, WinEvent, PlayEvent, ResetEvent,
  WorldLoadEvent, Trigger, GameOverEvent,
} from '@/game/mindustry/core/events';
import { bundle } from '@/game/mindustry/core/bundles';
// W27-C5: MindustryX allUnlocked read-gate (mdtx-domain helper; settings.ts
// stays read-only). Inert data module — no side effects at eval time.
import { allUnlockedActive } from '@/game/mods/mdtx/gamerules';

// ---------------------------------------------------------------------------
// Objective — mindustry.game.Objectives (data-driven subset)
// ---------------------------------------------------------------------------

/** One evaluated unlock prerequisite (Java mindustry.game.Objectives.*). */
export class TechTreeObjective {
  constructor(
    /** Java objective class — the data union plus the runtime-only 'produce'. */
    public readonly type: TechObjective['type'] | 'produce',
    /** content name referenced by the objective (preset/item/planet name). */
    public readonly contentName: string,
  ) {}

  /** Java Objective.complete(). */
  complete(): boolean {
    switch (this.type) {
      case 'research':
      case 'produce': {
        // Java Research/Produce: content.unlockedHost()
        const c = resolveContent(this.contentName);
        return c !== null && contentUnlocked(c);
      }
      case 'sectorComplete':
        // Java SectorComplete: preset.sector.save != null && isCaptured() && hasBase()
        return presetCaptured(this.contentName);
      case 'onSector':
        // Java OnSector: preset.sector.hasBase()
        return presetHasBase(this.contentName);
      case 'onPlanet':
        // Java OnPlanet: planet.sectors.contains(Sector::hasBase)
        return planetHasBase(this.contentName);
      default:
        return false;
    }
  }

  /**
   * Java Objective.display() (bundle keys requirement.research / .produce /
   * .capture / .onsector / .onplanet). `parentNode` is the objective's owning
   * node (used for the Research "???" masking, Java Objectives.Research.display).
   */
  display(parentNode: TechNode | null): string {
    switch (this.type) {
      case 'research': {
        const node = TechTree.nodeByName(this.contentName);
        // Java: (content.techNode == null || content.techNode.parent == null ||
        //        content.techNode.parent.content.unlockedHost()) ? emoji+name : "???"
        const visible = node === null || node.parent === null || contentUnlocked(node.parent.content);
        const c = resolveContent(this.contentName);
        const label = visible && c !== null ? c.localizedName : '???';
        return bundle.format('requirement.research', [label]);
      }
      case 'produce': {
        const c = resolveContent(this.contentName);
        const label = c !== null && contentUnlocked(c) ? c.localizedName : '???';
        return bundle.format('requirement.produce', [label]);
      }
      case 'sectorComplete': {
        const preset = presetByName(this.contentName);
        return bundle.format('requirement.capture', [preset !== null ? preset.localizedName : this.contentName]);
      }
      case 'onSector': {
        const preset = presetByName(this.contentName);
        return bundle.format('requirement.onsector', [preset !== null ? preset.localizedName : this.contentName]);
      }
      case 'onPlanet': {
        const planet = content.getByName<Planet>(ContentType.planet, this.contentName);
        return bundle.format('requirement.onplanet', [planet !== null ? planet.localizedName : this.contentName]);
      }
      default:
        return this.contentName;
    }
  }

  toString(): string {
    return `${this.type}: ${this.contentName}`;
  }
}

// ---------------------------------------------------------------------------
// TechNode — Java mindustry.content.TechTree.TechNode (runtime)
// ---------------------------------------------------------------------------

/** Runtime tech tree node (Java TechTree.TechNode). */
export class TechNode {
  /** Requirement node. */
  parent: TechNode | null;
  /** Root of this node's tree (self for roots). */
  rootNode: TechNode;
  /** Nodes that depend on this node. */
  readonly children: TechNode[] = [];
  /** Depth in the tech tree. */
  readonly depth: number;
  /** Content to be researched. */
  readonly content: UnlockableContent;
  /** Name for root node — used in tech tree selector ('serpulo'/'erekir'). */
  name: string | null = null;
  /** For roots only: must be unlocked before selectable in the research dialog. */
  requiresUnlock = false;
  /** Planet associated with this node. */
  planet: Planet | null = null;
  /** Item requirements (final research cost — multipliers already applied). */
  requirements: ItemStack[] = ItemStack.empty;
  /** Fulfilled requirement amounts, parallel to `requirements`. */
  finishedRequirements: number[] = [];
  /** Extra objectives needed to research this (data + auto-generated). */
  objectives: TechTreeObjective[] = [];
  /** nodeProduce(...) entry — content production node, no research cost. */
  produce = false;

  constructor(parent: TechNode | null, content: UnlockableContent) {
    this.parent = parent;
    this.content = content;
    this.depth = parent === null ? 0 : parent.depth + 1;
    this.rootNode = parent === null ? this : parent.rootNode;
    if (parent !== null) {
      parent.children.push(this);
      this.planet = parent.planet;
    }
  }

  /** Root localizedName: bundle key "techtree.<name>" (Java TechNode.localizedName). */
  localizedName(): string {
    if (this.name === null) return this.content.localizedName;
    return bundle.getOr(`techtree.${this.name}`, this.name);
  }

  /** Persists finished requirements (Java TechNode.save, L194-202). */
  save(): void {
    const settings = appSettings();
    for (let i = 0; i < this.requirements.length; i++) {
      const key = `req-${this.content.name}-${this.requirements[i].item.name}`;
      if (settings.getInt(key, 0) !== this.finishedRequirements[i]) {
        settings.putInt(key, this.finishedRequirements[i]);
      }
    }
  }

  /** Resets finished requirements and saves (Java TechNode.reset). */
  reset(): void {
    this.finishedRequirements = this.finishedRequirements.map(() => 0);
    this.save();
  }

  /** Recursively iterates through everything that is a child of this node, including itself (Java each()). */
  each(consumer: (node: TechNode) => void): void {
    consumer(this);
    for (const child of this.children) child.each(consumer);
  }
}

// ---------------------------------------------------------------------------
// Tree registry (Java TechTree.all / TechTree.roots / content.techNode)
// ---------------------------------------------------------------------------

const nodeByContent = new Map<UnlockableContent, TechNode>();
const nodesByContent = new Map<UnlockableContent, TechNode[]>();
const nodeByNameMap = new Map<string, TechNode>();
const planetRoots = new Map<string, TechNode>();

/** Java TechTree statics, ported as a namespace object. */
export const TechTree = {
  /** All registered nodes (Java TechTree.all). */
  all: [] as TechNode[],
  /** Tree roots (Java TechTree.roots). */
  roots: [] as TechNode[],

  /** Java content.techNode — the (last) node for this content. */
  node(c: UnlockableContent | null | undefined): TechNode | null {
    return c == null ? null : nodeByContent.get(c) ?? null;
  },

  /** Node lookup by registered content name. */
  nodeByName(name: string): TechNode | null {
    return nodeByNameMap.get(name) ?? null;
  },

  /** Java content.techNodes — every tree this content appears in. */
  nodesOf(c: UnlockableContent): TechNode[] {
    return nodesByContent.get(c) ?? [];
  },

  /** Root node of a planet's tree (Java Planet.techTree). */
  rootForPlanet(planetName: string): TechNode | null {
    return planetRoots.get(planetName) ?? null;
  },

  /** Names of planets with trees (for the tree selector). */
  planets(): string[] {
    return [...planetRoots.keys()];
  },
};

// ---------------------------------------------------------------------------
// Content helpers
// ---------------------------------------------------------------------------

/**
 * Resolves a registered content name to its UnlockableContent. Tech tree data
 * references blocks, units, items, liquids and sector presets (in that
 * priority — no vanilla name collisions across these types in tree data).
 */
export function resolveContent(name: string): UnlockableContent | null {
  for (const type of [ContentType.block, ContentType.unit, ContentType.item, ContentType.liquid, ContentType.sector]) {
    const hit = content.getByName<UnlockableContent>(type, name);
    if (hit !== null) return hit;
  }
  return null;
}

function presetByName(name: string): SectorPreset | null {
  return content.getByName<SectorPreset>(ContentType.sector, name);
}

function itemByName(name: string): Item | null {
  return content.getByName<Item>(ContentType.item, name);
}

// ---------------------------------------------------------------------------
// Unlock state — UnlockableContent semantics (singleplayer host)
// ---------------------------------------------------------------------------

/** Java UnlockableContent.unlockedHost() (singleplayer): unlocked || alwaysUnlocked. */
export function contentUnlocked(c: UnlockableContent): boolean {
  return c.unlocked || (c as unknown as { alwaysUnlocked?: boolean }).alwaysUnlocked === true;
}

/**
 * Java UnlockableContent.unlockedNowHost():
 * `!state.isCampaign() || unlockedHost()` — everything is unlocked outside the
 * campaign; inside it, only researched/always-unlocked content. This is the
 * gate the build menu (PlacementFragment.unlocked) and core database use.
 *
 * W27-C5 (MindustryX patch 0040, UnlockableContent.java L268-280):
 * `unlockedNowHost()`/`unlockedNow()` gain the leading `allUnlocked.get() ||`
 * clause — the VarsX.kt L80 `allUnlocked` CheckPref (“显示所有内容(含隐藏)")
 * makes every content usable regardless of research progress (the port's
 * singleplayer host merges both Java variants into this one gate).
 */
export function contentUnlockedNow(c: UnlockableContent): boolean {
  return allUnlockedActive() || !state.isCampaign || contentUnlocked(c);
}

/**
 * Java PlacementFragment.unlocked(block) (PlacementFragment.java L779-781):
 * `block.unlockedNowHost() && block.placeablePlayer && block.environmentBuildable()
 * && block.supportsEnv(state.rules.env)` — the gate for showing/selecting a
 * block in the build menu. Locked blocks never enter the menu, so (as in
 * Java) they can never be selected and thus never placed.
 *
 * W27-C5 (MindustryX patch 0040, PlacementFragment.java L784-787):
 * `unlocked(block)` gains the leading `allUnlocked.get() ||` clause — with
 * the pref on, every block passes the build-menu gate.
 */
export function placementUnlocked(block: Block): boolean {
  return allUnlockedActive() || contentUnlockedNow(block) && block.placeablePlayer && block.environmentBuildable() && block.supportsEnv(state.rules.env);
}

/**
 * Java UnlockableContent.showUnlock() (L237-240): whether an UnlockEvent
 * shows the "New content unlocked!" toast. Base returns true; the only
 * vanilla override is StatusEffect → false (type/StatusEffect.java L139-142).
 */
export function contentShowUnlock(c: UnlockableContent): boolean {
  return !(c instanceof StatusEffect);
}

/**
 * Java UnlockableContent.unlock() / quietUnlock(): makes this content unlocked
 * and persists "<name>-unlocked". Fires UnlockEvent unless quiet. Returns
 * whether the state changed.
 */
export function unlockContent(c: UnlockableContent, opts: { quiet?: boolean } = {}): boolean {
  const always = (c as unknown as { alwaysUnlocked?: boolean }).alwaysUnlocked === true;
  if (opts.quiet) {
    // Java quietUnlock (L258-263): `if(!unlocked())` — unlocked() is
    // `unlocked || alwaysUnlocked` in singleplayer (L281-285), the same gate
    // as unlock(). Skips the redundant settings write for always-unlocked
    // content.
    if (c.unlocked || always) return false;
    c.unlocked = true;
    appSettings().putBool(`${c.name}-unlocked`, true);
    return true;
  }
  if (c.unlocked || always) return false;
  c.unlocked = true;
  appSettings().putBool(`${c.name}-unlocked`, true);
  Events.fire(new UnlockEvent(c));
  return true;
}

/** Java UnlockableContent.clearUnlock(): locks this content again. */
export function clearUnlockContent(c: UnlockableContent): void {
  if (c.unlocked) {
    c.unlocked = false;
    appSettings().putBool(`${c.name}-unlocked`, false);
  }
}

/** All researched content names (debug/inspect helper). */
export function researchedContentNames(): string[] {
  const out: string[] = [];
  content.each((c) => {
    if (c instanceof UnlockableContent && c.unlocked) out.push(c.name);
  });
  return out;
}

/** Clears all research + progress (debug; no vanilla equivalent). */
export function resetAllResearch(): void {
  const settings = appSettings();
  content.each((c) => {
    if (!(c instanceof UnlockableContent)) return;
    if (c.unlocked) {
      c.unlocked = false;
      settings.putBool(`${c.name}-unlocked`, false);
    }
  });
  for (const node of TechTree.all) node.reset();
}

// ---------------------------------------------------------------------------
// Research requirements — Java getRequirements formula
// ---------------------------------------------------------------------------

/** Java Mathf.round(value, step): integer floor-to-multiple. */
function roundStepInt(value: number, step: number): number {
  return Math.trunc(value / step) * step;
}

/** Java UI.roundAmount (core/UI.java L811-826) — exact. */
export function roundAmount(number: number): number {
  if (number >= 1_000_000_000) return roundStepInt(number, 100_000_000);
  if (number >= 1_000_000) return roundStepInt(number, 100_000);
  if (number >= 10_000) return roundStepInt(number, 1000);
  if (number >= 1000) return roundStepInt(number, 100);
  if (number >= 100) return roundStepInt(number, 100);
  if (number >= 10) return roundStepInt(number, 10);
  return number;
}

/** Block stats shapes needed for unit research costs (world/blocks/units.ts). */
interface PlanHolder { plans?: { unit: string; requirements: ItemStack[] }[] }
/** UnitAssembler plans — PayloadStack entries (unit?/block? + amount). */
interface AssemblerPlanHolder { plans?: { unit: string; requirements: { unit?: string; block?: string; amount: number }[] }[] }
interface UpgradeHolder { upgrades?: [string, string][] }

/** Java UnitType.getRequirements (L1321-1346) — raw producing-structure stacks. */
function unitPlanRequirements(unit: UnitType): ItemStack[] | null {
  const blocks = content.byType(ContentType.block) as Block[];

  // 1. reconstructor whose upgrades produce this unit → its ConsumeItems
  for (const b of blocks) {
    const upgrades = (b as unknown as UpgradeHolder).upgrades;
    if (upgrades !== undefined && upgrades.some(([, to]) => to === unit.name)) {
      const ci = b.findConsumer((c) => c instanceof ConsumeItems) as ConsumeItems | undefined;
      if (ci != null) return ci.items;
    }
  }

  // 2. factory plan requirements (UnitFactory.UnitPlan — ItemStack costs).
  //    Structural guard: UnitAssembler blocks also carry `plans`, but with
  //    PayloadStack entries ({unit|block, amount}) — handled in step 3.
  for (const b of blocks) {
    const plans = (b as unknown as PlanHolder).plans;
    if (plans === undefined) continue;
    const plan = plans.find(
      (p) => p.unit === unit.name && p.requirements.every((s) => (s as { item?: unknown }).item != null),
    );
    if (plan != null) return plan.requirements;
  }

  // 3. assembler plan (UnitAssembler.AssemblerUnitPlan): PayloadStacks are
  //    expanded — block payloads contribute their build requirements × amount,
  //    unit payloads contribute that unit's TOTAL requirements × amount
  //    (Java L1339-1353). ItemSeq.add sums duplicate items.
  for (const b of blocks) {
    const plans = (b as unknown as AssemblerPlanHolder).plans;
    if (plans === undefined) continue;
    const plan = plans.find((p) => p.unit === unit.name);
    if (plan == null) continue;
    const seq = new Map<Item, number>();
    for (const stack of plan.requirements) {
      if (stack.block !== undefined) {
        const block = content.getByName<Block>(ContentType.block, stack.block);
        if (block == null) continue;
        for (const req of block.requirements) {
          seq.set(req.item, (seq.get(req.item) ?? 0) + req.amount * stack.amount);
        }
      } else if (stack.unit !== undefined) {
        const dep = content.getByName<UnitType>(ContentType.unit, stack.unit);
        if (dep == null) continue;
        for (const req of unitTotalRequirements(dep)) {
          seq.set(req.item, (seq.get(req.item) ?? 0) + req.amount * stack.amount);
        }
      }
    }
    return [...seq.entries()].map(([item, amount]) => new ItemStack(item, amount));
  }

  return null;
}

const totalRequirementsCache = new Map<string, ItemStack[]>();

/**
 * Java UnitType.getTotalRequirements (L1319-1343): plan requirements plus the
 * previous unit's total (reconstructor chain), memoized; empty while
 * recursing to guard against circular chains.
 */
function unitTotalRequirements(unit: UnitType): ItemStack[] {
  const hit = totalRequirementsCache.get(unit.name);
  if (hit !== undefined) return hit;
  // cycle guard (Java: totalRequirements = ItemStack.empty before recursion)
  totalRequirementsCache.set(unit.name, ItemStack.empty);

  const seq = new Map<Item, number>();
  let result = unitPlanRequirements(unit);

  if (result !== null) {
    // the reconstructor that produces this unit also names its PREDECESSOR —
    // find the upgrade entry to chain totals (Java prevReturn)
    let prev: UnitType | null = null;
    for (const b of content.byType(ContentType.block) as Block[]) {
      const upgrades = (b as unknown as UpgradeHolder).upgrades;
      const pair = upgrades?.find(([, to]) => to === unit.name);
      if (pair !== undefined) {
        prev = content.getByName<UnitType>(ContentType.unit, pair[0]);
        break;
      }
    }
    for (const s of result) seq.set(s.item, (seq.get(s.item) ?? 0) + s.amount);
    if (prev !== null) {
      for (const s of unitTotalRequirements(prev)) seq.set(s.item, (seq.get(s.item) ?? 0) + s.amount);
    }
    result = [...seq.entries()].map(([item, amount]) => new ItemStack(item, amount));
  }

  totalRequirementsCache.set(unit.name, result ?? ItemStack.empty);
  return result ?? ItemStack.empty;
}

/**
 * Java UnitType.researchRequirements (L1403-1427): raw plan stacks ×
 * researchCostMultiplier (default 50), UI.roundAmount'd, zero-cost entries
 * filtered out. Returns ItemStack.empty when the unit has no producing
 * structure (Java falls back to UnlockableContent's empty).
 */
function unitResearchRequirements(unit: UnitType): ItemStack[] {
  const stacks = unitPlanRequirements(unit);
  if (stacks === null) return ItemStack.empty;

  // defensive: drop stacks with unresolved items (unported content in plans)
  const valid = stacks.filter((s) => s.item != null);
  if (valid.length !== stacks.length) {
    console.warn(`[techtree] unit '${unit.name}' production structure has unresolved requirement items`);
  }
  const out = valid
    .map((s) => new ItemStack(s.item, roundAmount(Math.trunc(s.amount * unit.researchCostMultiplier))))
    .filter((s) => s.amount > 0);
  return out;
}

/**
 * Java UnlockableContent.researchRequirements() dispatch: blocks derive from
 * build requirements (Block.researchRequirements — already ported 1:1 in
 * world/block.ts L1534-1546), units from their production structure, and
 * everything else (items, liquids, presets) is free.
 */
export function researchRequirementsFor(c: UnlockableContent): ItemStack[] {
  if (c instanceof Block) return c.researchRequirements();
  if (c instanceof UnitType) return unitResearchRequirements(c);
  return ItemStack.empty;
}

/** Per-item multiplier lookup for a subtree (data 'default' key convention). */
function multiplierFor(mults: Record<string, number> | null, item: Item): number {
  if (mults === null) return 1;
  const direct = mults[item.name];
  if (direct !== undefined) return direct;
  return mults['default'] ?? 1;
}

// ---------------------------------------------------------------------------
// Tree building (from content/techtree.ts data — SerpuloTechTree + ErekirTechTree)
// ---------------------------------------------------------------------------

function makeObjectives(data: TechNodeData, node: TechNode): TechTreeObjective[] {
  const objectives: TechTreeObjective[] = [];

  // explicit data objectives (node(content, requirements, objectives, ...))
  for (const o of data.objectives ?? []) {
    objectives.push(new TechTreeObjective(o.type, o.content));
  }

  // Java TechTree.node (L46-48): insert missing sector parent dependency at
  // index 0 — when the parent node is a SectorPreset, SectorComplete(parent)
  // gates this node (skipped when the data already declares it).
  if (
    node.parent !== null &&
    node.parent.content instanceof SectorPreset &&
    !objectives.some((o) => o.type === 'sectorComplete' && o.contentName === node.parent!.content.name)
  ) {
    objectives.unshift(new TechTreeObjective('sectorComplete', node.parent.content.name));
  }

  // Java nodeProduce (L66-68): Produce(content) appended to the objectives.
  if (data.produce === true) {
    node.produce = true;
    objectives.push(new TechTreeObjective('produce', node.content.name));
  }

  // Java TechNode ctor (L127-134): content dependencies become Research
  // objectives. Blocks: build + consumed items (Block.getDependencies);
  // units: every reconstructor that upgrades into this unit, plus the
  // items of its research requirements (UnitType.getDependencies L764-780).
  const seen = new Set<string>();
  const pushDep = (d: UnlockableContent | null | undefined): void => {
    if (d != null && typeof (d as { name?: unknown }).name === 'string' && !seen.has(d.name)) {
      seen.add(d.name);
      objectives.push(new TechTreeObjective('research', d.name));
    }
  };
  if (node.content instanceof Block) {
    node.content.getDependencies((dep) => pushDep(dep as UnlockableContent | null));
  } else if (node.content instanceof UnitType) {
    for (const b of content.byType(ContentType.block) as Block[]) {
      const upgrades = (b as unknown as UpgradeHolder).upgrades;
      if (upgrades !== undefined && upgrades.some(([, to]) => to === node.content.name)) {
        pushDep(b);
      }
    }
    for (const stack of researchRequirementsFor(node.content)) {
      pushDep(stack.item as unknown as UnlockableContent);
    }
  }

  return objectives;
}

function loadFinishedRequirements(node: TechNode): void {
  // Java TechNode.setupRequirements (L167-175): finished amounts come from
  // settings "req-<content>-<item>".
  const settings = appSettings();
  node.finishedRequirements = node.requirements.map(
    (r) => settings.getInt(`req-${node.content.name}-${r.item.name}`, 0),
  );
}

function registerNode(node: TechNode): void {
  TechTree.all.push(node);
  nodeByNameMap.set(node.content.name, node);
  nodeByContent.set(node.content, node);
  const list = nodesByContent.get(node.content);
  if (list === undefined) nodesByContent.set(node.content, [node]);
  else list.push(node);
}

/**
 * Builds one runtime node from data. Returns null when the content is not
 * registered (unported block/unit); children of a missing node are re-attached
 * to the nearest surviving ancestor so no subtree is lost.
 */
function buildNode(
  data: TechNodeData,
  parent: TechNode | null,
  mults: Record<string, number> | null,
  planet: Planet | null,
): TechNode | null {
  const c = resolveContent(data.content);
  if (c === null) {
    console.warn(`[techtree] skipping node '${data.content}' — content not registered`);
    // re-attach children to the current parent (flatten over the gap)
    let attached = 0;
    for (const child of data.children ?? []) {
      if (buildNode(child, parent, mults, planet) !== null) attached++;
    }
    return null;
  }

  const node = new TechNode(parent, c);
  if (parent === null) {
    node.name = data.rootName ?? null;
    node.requiresUnlock = data.requireUnlock === true;
    node.planet = planet;
  }

  // ---- requirements (Java TechNode ctor L104-139) ----
  let reqs: ItemStack[];
  if (data.requirements !== undefined) {
    // explicit override: node(content, ItemStack[], ...)
    reqs = [];
    for (const r of data.requirements) {
      const item = itemByName(r.item);
      if (item !== null) reqs.push(new ItemStack(item, r.amount));
    }
  } else {
    // node(content) form: derived from the content itself
    reqs = researchRequirementsFor(c);
  }

  // Per-item multipliers apply to every node below the root that declared
  // them (Java: inherited via context().researchCostMultipliers; the root
  // itself is constructed before the map is assigned, so roots stay unmultiplied).
  // Defensive: skip requirement stacks whose item failed to resolve.
  const validReqs = reqs.filter((r) => r.item != null);
  if (validReqs.length !== reqs.length) {
    console.warn(`[techtree] node '${c.name}' has unresolved requirement items (${reqs.length - validReqs.length} dropped)`);
  }
  reqs = validReqs;
  const hasMults = mults !== null && Object.keys(mults).length > 0;
  if (hasMults) {
    reqs = reqs.map((r) => new ItemStack(r.item, Math.trunc(r.amount * multiplierFor(mults, r.item))));
  }
  node.requirements = reqs;

  node.objectives = makeObjectives(data, node);
  loadFinishedRequirements(node);
  registerNode(node);

  // children inherit this node's multiplier map (data may re-declare one)
  const childMults = data.researchCostMultipliers ?? mults;
  for (const child of data.children ?? []) {
    buildNode(child, node, childMults, planet);
  }
  return node;
}

function buildTree(roots: TechNodeData[], planetName: string): void {
  const planet = content.getByName<Planet>(ContentType.planet, planetName);
  if (planet === null) {
    console.warn(`[techtree] planet '${planetName}' not registered — tree skipped`);
    return;
  }
  for (const rootData of roots) {
    const root = buildNode(rootData, null, null, planet);
    if (root === null) continue;
    TechTree.roots.push(root);
    planetRoots.set(planetName, root);
    // Java: Planets.<planet>.techTree = root (types.ts keeps the data-typed
    // field; the runtime registry lives in TechTree.rootForPlanet).

    // Java Planet.init (type/Planet.java L456-459): when autoAssignPlanet, the
    // planet is added to the shownPlanets of ALL content in its tree — this is
    // what Block.environmentBuildable() (= isOnPlanet(state.getPlanet()))
    // checks, hiding e.g. erekir blocks in a serpulo campaign (W10-A3).
    if (planet.autoAssignPlanet) {
      root.each((node) => {
        if (node.content instanceof Block) node.content.shownPlanets.add(planet.name);
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Sector progress — persistence (port equivalent of Java sector saves)
// ---------------------------------------------------------------------------

/** Parses state.rules.sector ("planetName-sectorId") into its parts. */
export function parseSectorKey(sector: string | null): { planet: string; id: number } | null {
  if (typeof sector !== 'string' || sector.length === 0) return null;
  const idx = sector.lastIndexOf('-');
  if (idx === -1) return null;
  const id = Number.parseInt(sector.substring(idx + 1), 10);
  if (!Number.isFinite(id)) return null;
  return { planet: sector.substring(0, idx), id };
}

/** Java Sector.hasBase() equivalent: a base save exists for this sector. */
export function hasSectorBase(planetName: string, sectorId: number): boolean {
  return appSettings().getBool(`sector-base-${planetName}-${sectorId}`, false);
}

/** Java Sector.isCaptured() equivalent (Sector.info.wasCaptured). */
export function isSectorCaptured(planetName: string, sectorId: number): boolean {
  return appSettings().getBool(`sector-captured-${planetName}-${sectorId}`, false);
}

/** Marks a sector as having a base (Java playNewSector → saves.saveSector). */
export function markSectorBase(planetName: string, sectorId: number): void {
  const key = `sector-base-${planetName}-${sectorId}`;
  if (!appSettings().getBool(key, false)) appSettings().putBool(key, true);
  // W20-A7: remember the id — the launch-logistics eachImportSource iterates
  // every sector that can have a base (numbered sectors have no preset entry)
  knownSectorIds(planetName).add(sectorId);
}

// ---------------------------------------------------------------------------
// Sector save fields — best core type / wave (W18-A10 item 24)
// Java SectorInfo.prepare (SectorInfo.java L211-219): at every save write,
// `bestCoreType = cores().max(e -> e.block.size).block` (air when no core)
// and `wave = state.wave`; `waves = state.rules.waves`. The port has no
// sector saves, so the run-end bank (below) persists them instead — read
// back by the planet dialog (SerpuloPlanetGenerator.allowNumberedLaunch
// L93-95 needs bestCoreType.size >= 4 to unlock adjacent NUMBERED sectors;
// the sector list shows "Wave: N" while un-captured).
// ---------------------------------------------------------------------------

function bestCoreKey(planet: string, id: number): string {
  return `sector-bestcore-${planet}-${id}`;
}

/** Java Sector.info.bestCoreType.size (0 = none/air — no core in the save). */
export function bestCoreSize(planetName: string, sectorId: number): number {
  return appSettings().getInt(bestCoreKey(planetName, sectorId), 0);
}

/** The default team's largest core size right now (Java prepare: cores max by block.size). */
function liveBestCoreSize(): number {
  let best = 0;
  for (const b of state.rules.defaultTeam.cores()) {
    if (b.block != null && b.block.size > best) best = b.block.size;
  }
  return best;
}

function sectorWaveKey(planet: string, id: number): string {
  return `sector-wave-${planet}-${id}`;
}

/** Java Sector.info.wave (persisted at the last run-end bank). */
export function sectorWave(planetName: string, sectorId: number): number {
  return appSettings().getInt(sectorWaveKey(planetName, sectorId), 0);
}

// ---------------------------------------------------------------------------
// Sector item banks — port analog of the Java sector save's item storage
// (Sector.info.items, SectorInfo.java L36/L198-219; W12-F7b C7 / W13-A1)
// ---------------------------------------------------------------------------

function sectorItemsKey(planet: string, id: number): string {
  return `sector-items-${planet}-${id}`;
}

/**
 * The default team's live core storage (Java Team.items(), Team.java L83-85:
 * `core() == null ? ItemModule.empty : core().items` — ONE module; all cores
 * of a team share it via CoreBuild.onProximityUpdate, SectorInfo.prepare
 * L202-210 copies from it). Reading it once (NOT summing over playerCores) is
 * Java-exact and never double-counts the shared module on multi-core maps.
 */
function defaultTeamCoreItems(): ItemModule | null {
  const core = state.rules.defaultTeam.core() as unknown as { items: ItemModule | null } | null;
  return core !== null ? core.items : null;
}

/** Snapshot of the default team's shared core module as a name→amount record. */
function snapshotCoreItems(): Record<string, number> {
  const bank: Record<string, number> = {};
  const items = defaultTeamCoreItems();
  if (items !== null) {
    for (const item of content.byType(ContentType.item) as Item[]) {
      const n = items.get(item);
      if (n > 0) bank[item.name] = n;
    }
  }
  return bank;
}

/**
 * Run-end bank guard: the sector key already banked for the current run.
 * logic.reset() banks BEFORE it clears the world (world.clear() unregisters
 * the cores, so the ResetEvent that state.reset() fires later would snapshot
 * an EMPTY team) — this flag makes that later call a no-op. Java captures the
 * sector save at every run end BEFORE Logic.reset runs (Control.playSector
 * L437-440 saves the current sector first; Control.dispose saves on exit).
 * Cleared on PlayEvent (a new run re-arms banking).
 */
let bankedRunKey: string | null = null;

/**
 * Banks the current sector's core items on run end — the port analog of Java
 * saving the sector (SectorInfo.prepare, SectorInfo.java L198-219: items =
 * defaultTeam.core().items copy; hasCore = core != null). The port has no
 * campaign-save system, so the bank lives under a Core.settings key instead.
 */
export function bankCurrentSectorItems(): void {
  const key = parseSectorKey(state.rules.sector);
  if (key === null) return;
  appSettings().putJson(sectorItemsKey(key.planet, key.id), snapshotCoreItems());
  // SectorInfo.prepare L211-219 (W18-A10): bestCoreType + wave at the bank.
  appSettings().putInt(bestCoreKey(key.planet, key.id), liveBestCoreSize());
  appSettings().putInt(sectorWaveKey(key.planet, key.id), state.wave);
  // W20-A7: export/import means are part of the sector save too
  // (SectorInfo state written on every save).
  persistSectorStats(key.planet, key.id);
  bankedRunKey = `${key.planet}-${key.id}`;
}

/**
 * The single run-end banking entry point — called from logic.reset() (before
 * the world is cleared) and from the ResetEvent listener (paths that only run
 * state.reset(): campaign launch, save load, quitToMenu). Idempotent per run.
 */
export function bankOnRunEnd(): void {
  if (!state.isGame || !state.isCampaign) return;
  const current = parseSectorKey(state.rules.sector);
  if (current === null) return;
  const runKey = `${current.planet}-${current.id}`;
  if (bankedRunKey === runKey) return; // already banked for this run
  if (state.gameOver) {
    // Lost run: Java's base is destroyed — SectorInfo.prepare writes an
    // empty items seq with hasCore = false (Sector.java hasBase() L135-137
    // excludes the sector from the pool, and Control.playSector's hadNoCore
    // path lands a FRESH sector + loadout on re-entry). Remove the bank so
    // the port's re-entry gate (logic.play) takes the same fresh + loadout
    // path.
    appSettings().remove(sectorItemsKey(current.planet, current.id));
    // W13-R2b D3: the base flag must go too — Java SectorInfo.prepare
    // (L222) writes hasCore=false on loss → Sector.hasBase (L135-137)
    // false → Objectives.OnSector (L100-102) no longer complete; a stale
    // flag kept OnSector objectives completed after losing the sector.
    appSettings().remove(`sector-base-${current.planet}-${current.id}`);
    // W18-A10: prepare also writes bestCoreType=air (size 0) on loss (the
    // cores are all dead when gameOver fires) — allowNumberedLaunch would
    // otherwise keep a stale foundation-size entry for a lost sector.
    appSettings().remove(bestCoreKey(current.planet, current.id));
    appSettings().remove(sectorWaveKey(current.planet, current.id));
  } else {
    bankCurrentSectorItems();
  }
  bankedRunKey = runKey;
}

/**
 * Java Logic.sectorCapture tail (Logic.java L416-418): "save, just in case" —
 * `if(!headless && !net.client()){ control.saves.saveSector(state.rules.sector); }`
 * (Saves.java L253-262 → SaveIO write → SectorInfo.prepare L197-220). The
 * sector is saved IMMEDIATELY at capture, so a hard page reload between the
 * capture and the run end cannot lose the capture state. The port analog
 * re-runs the exact bank writes of bankCurrentSectorItems (items +
 * bestCoreType + wave; the wasCaptured flag was already persisted by
 * captureSector above) but deliberately does NOT arm bankedRunKey — the
 * run-end bank (logic.reset / ResetEvent → bankOnRunEnd) still runs later
 * and overwrites with newer data, matching Java where the next saveSector
 * write is simply newer.
 * W18-A10 item 24 GAP, rebuilt W19-A9 (the original fix landed 11:0x on the
 * lost proj-run farm, after the c401a18 mirror snapshot): without this,
 * capture → hard reload lost bestCoreType, so numbered neighbours stayed
 * locked (SerpuloPlanetGenerator.allowNumberedLaunch L91-93 requires
 * info.bestCoreType.size >= 4 to select/land on a numbered sector).
 */
export function saveSectorAtCapture(): void {
  const key = parseSectorKey(state.rules.sector);
  if (key === null) return;
  appSettings().putJson(sectorItemsKey(key.planet, key.id), snapshotCoreItems());
  appSettings().putInt(bestCoreKey(key.planet, key.id), liveBestCoreSize());
  appSettings().putInt(sectorWaveKey(key.planet, key.id), state.wave);
  // W20-A7: the sector save written at capture carries the SectorInfo stats.
  persistSectorStats(key.planet, key.id);
}

/** Whether a banked item storage exists for this sector (re-entry gate). */
export function hasSectorItems(planet: string, id: number): boolean {
  return appSettings().has(sectorItemsKey(planet, id));
}

/** Reads a sector's banked core items (Java Sector.info.items). */
export function loadSectorItems(planet: string, id: number): Record<string, number> {
  return appSettings().getJson(sectorItemsKey(planet, id), {} as Record<string, number>);
}

/** Persists a sector's banked core items (Java SectorInfo.saveInfo). */
export function saveSectorItems(planet: string, id: number, bank: Record<string, number>): void {
  appSettings().putJson(sectorItemsKey(planet, id), bank);
}

// ---------------------------------------------------------------------------
// SectorInfo launch logistics — Java mindustry/game/SectorInfo.java
// (W20-A7: export/import statistics, launch destination, import cooldown
// timers, and the Universe launch-resource seq — the state the campaign
// LaunchPad / LandingPad / Accelerator read & write)
// ---------------------------------------------------------------------------

/** arc WindowedMean (arc-core/src/arc/math/WindowedMean.java) — 1:1 subset. */
class WindowedMean {
  private readonly values: number[];
  private addedValues = 0;
  private lastValue = 0;

  constructor(windowSize: number) {
    this.values = new Array<number>(windowSize).fill(0);
  }

  /** Java add(float): replaces the oldest value once the window is full. */
  add(value: number): void {
    if (this.addedValues < this.values.length) this.addedValues++;
    this.values[this.lastValue++] = value;
    if (this.lastValue > this.values.length - 1) this.lastValue = 0;
  }

  /** Java rawMean(): usable before the window has enough data. */
  rawMean(): number {
    if (this.addedValues === 0) return 0;
    let sum = 0;
    const n = this.hasEnoughData() ? this.values.length : this.lastValue;
    for (let i = 0; i < n; i++) sum += this.values[i];
    return sum / this.addedValues;
  }

  /** Java fill(float). */
  fill(value: number): void {
    this.values.fill(value);
    this.addedValues = this.values.length;
    this.lastValue = 0;
  }

  hasEnoughData(): boolean {
    return this.addedValues >= this.values.length;
  }
}

/** Java SectorInfo.ExportStat (L354-365) — counter + windowed mean. */
export class ExportStat {
  counter = 0;
  mean = 0;
  readonly means = new WindowedMean(valueWindow);
  loaded = false;
}

/** Java SectorInfo.valueWindow = 60 (average window size in samples). */
const valueWindow = 60;
/** Java SectorInfo.refreshPeriod = 60 (refresh period of export in ticks). */
const refreshPeriod = 60;

function sectorDestinationKey(planet: string, id: number): string {
  return `sector-destination-${planet}-${id}`;
}
function sectorExportKey(planet: string, id: number): string {
  return `sector-export-${planet}-${id}`;
}
function sectorImportKey(planet: string, id: number): string {
  return `sector-import-${planet}-${id}`;
}

/**
 * Java SectorInfo.destination (L52): the sector launch pads in `<planet>-<id>`
 * export to. Stored as the sector key of the destination (null when unset).
 */
export function sectorDestination(planet: string, id: number): { planet: string; id: number } | null {
  const raw = appSettings().getJson<{ planet: string; id: number } | null>(sectorDestinationKey(planet, id), null);
  return raw !== null && typeof raw.planet === 'string' && Number.isFinite(raw.id) ? raw : null;
}

/** Java LaunchPad.buildConfiguration L194-197 (info.destination = other). */
export function setSectorDestination(planet: string, id: number, dest: { planet: string; id: number } | null): void {
  if (dest === null) appSettings().remove(sectorDestinationKey(planet, id));
  else appSettings().putJson(sectorDestinationKey(planet, id), dest);
}

/** Reads a sector's persisted export/import means (Java info.export / .imports). */
function loadSectorStats(planet: string, id: number, key: (p: string, i: number) => string): Record<string, number> {
  return appSettings().getJson<Record<string, number>>(key(planet, id), {});
}

function saveSectorStats(planet: string, id: number, key: (p: string, i: number) => string, means: Record<string, number>): void {
  appSettings().putJson(key(planet, id), means);
}

// -- runtime statistics for the sector being played (Java SectorInfo fields) --

/** Java SectorInfo.export — runtime stats of the CURRENT sector. */
const exportStats = new Map<string, ExportStat>();
/** Java SectorInfo.imports — runtime stats of the CURRENT sector. */
const importStats = new Map<string, ExportStat>();
/** Java SectorInfo.importCooldownTimers (L84) — CURRENT sector only. */
const importCooldownTimers = new Map<string, number>();
/** Java SectorInfo.time (Interval) — refresh timer for updateSectorInfo(). */
let sectorInfoTimer = 0;

function statFor(map: Map<string, ExportStat>, item: Item): ExportStat {
  let stat = map.get(item.name);
  if (stat === undefined) {
    stat = new ExportStat();
    map.set(item.name, stat);
  }
  return stat;
}

/**
 * Reloads the played sector's runtime stats from the persisted means (the
 * port analog of Java loading SectorInfo from the sector save — means are
 * restored and marked `loaded` so the first updateStats does not zero them).
 */
function loadSectorInfoRuntime(planet: string, id: number): void {
  exportStats.clear();
  importStats.clear();
  importCooldownTimers.clear();
  sectorInfoTimer = 0;
  const seed = (map: Map<string, ExportStat>, key: (p: string, i: number) => string): void => {
    for (const [name, mean] of Object.entries(loadSectorStats(planet, id, key))) {
      const item = content.getByName<Item>(ContentType.item, name);
      if (item == null) continue;
      const stat = statFor(map, item);
      stat.mean = mean;
      // Java updateStats L299-303: !stat.loaded → means.fill(stat.mean)
      stat.means.fill(mean);
      stat.loaded = true;
    }
  };
  seed(exportStats, sectorExportKey);
  seed(importStats, sectorImportKey);
}

/**
 * Java SectorInfo.handleItemExport (L118-125) — a launch pad payload left the
 * CURRENT sector with this stack.
 */
export function handleItemExport(item: Item, amount: number): void {
  statFor(exportStats, item).counter += amount;
}

/**
 * Java SectorInfo.handleItemImport (L128-130) — a landing pad in the CURRENT
 * sector received items.
 */
export function handleItemImport(item: Item, amount: number): void {
  statFor(importStats, item).counter += amount;
}

/** Java SectorInfo.updateStats (L297-309) — per-refresh-window mean update. */
function updateStats(map: Map<string, ExportStat>): void {
  for (const stat of map.values()) {
    // initialize stat after loading
    if (!stat.loaded) {
      stat.means.fill(stat.mean);
      stat.loaded = true;
    }
    stat.means.add(Math.max(stat.counter, 0));
    stat.counter = 0;
    stat.mean = stat.means.rawMean();
  }
}

/**
 * Java SectorInfo.update (L260-295) — every frame while a campaign runs;
 * every `refreshPeriod` ticks the export/import means are recomputed from the
 * counters and the import means are capped by the raw import rate.
 */
export function updateSectorInfo(): void {
  if (!state.isGame || !state.isCampaign) return;
  sectorInfoTimer += Time.delta;
  if (sectorInfoTimer < refreshPeriod) return;
  sectorInfoTimer %= refreshPeriod;

  const key = parseSectorKey(state.rules.sector);
  if (key === null) return;

  updateStats(exportStats);
  updateStats(importStats);

  // import can't exceed max import rate (L286-289)
  const rates = getImportRates(key.planet, key.id);
  for (const [name, stat] of importStats) {
    stat.mean = Math.min(stat.mean, rates[name] ?? 0);
  }
}

// -- persisted-stat readers (other sectors read the settings banks) --

/** Java SectorInfo.getExport(item) (L132-134) — mean, from the bank when offline. */
export function sectorExportMean(planet: string, id: number, item: Item): number {
  const current = parseSectorKey(state.rules.sector);
  if (current !== null && current.planet === planet && current.id === id && state.isGame && !state.gameOver) {
    return statFor(exportStats, item).mean;
  }
  return loadSectorStats(planet, id, sectorExportKey)[item.name] ?? 0;
}

/** Java SectorInfo.hasExport(item) (L136-139). */
export function sectorHasExport(planet: string, id: number, item: Item): boolean {
  return sectorExportMean(planet, id, item) > 0;
}

/** Java SectorInfo.anyExports() (L329-334) — Σ means >= 0.01. */
export function sectorAnyExports(planet: string, id: number): boolean {
  const current = parseSectorKey(state.rules.sector);
  const live = current !== null && current.planet === planet && current.id === id && state.isGame && !state.gameOver;
  let sum = 0;
  if (live) {
    for (const stat of exportStats.values()) sum += stat.mean;
  } else {
    for (const mean of Object.values(loadSectorStats(planet, id, sectorExportKey))) sum += mean;
  }
  return sum >= 0.01;
}

/** All export means of a sector as a name→mean record (UI stats dialog). */
export function sectorExportRates(planet: string, id: number): Record<string, number> {
  const current = parseSectorKey(state.rules.sector);
  if (current !== null && current.planet === planet && current.id === id && state.isGame && !state.gameOver) {
    const out: Record<string, number> = {};
    for (const [name, stat] of exportStats) out[name] = stat.mean;
    return out;
  }
  return loadSectorStats(planet, id, sectorExportKey);
}

/** All import means of a sector as a name→mean record (UI stats dialog). */
export function sectorImportRates(planet: string, id: number): Record<string, number> {
  const current = parseSectorKey(state.rules.sector);
  if (current !== null && current.planet === planet && current.id === id && state.isGame && !state.gameOver) {
    const out: Record<string, number> = {};
    for (const [name, stat] of importStats) out[name] = stat.mean;
    return out;
  }
  return loadSectorStats(planet, id, sectorImportKey);
}

/**
 * Java SectorInfo.eachImport (L345-352): every sector of the planet that has
 * a base, exports something and whose destination is `<planet>-<id>`.
 */
export function eachImportSource(planet: string, id: number, cons: (source: { planet: string; id: number }) => void): void {
  for (const i of knownSectorIds(planet)) {
    if (i === id) continue;
    if (!hasSectorBase(planet, i)) continue;
    if (!sectorAnyExports(planet, i)) continue;
    const dest = sectorDestination(planet, i);
    if (dest === null || dest.planet !== planet || dest.id !== id) continue;
    cons({ planet, id: i });
  }
}

/**
 * Every sector id that can possibly have a base on this planet: the preset
 * sectors (content registry) plus every id ever markSectorBase'd (numbered
 * sectors — the port has no planet-grid model here, so the base-mark registry
 * doubles as the id registry).
 */
const baseMarkedIds = new Map<string, Set<number>>();

function knownSectorIds(planet: string): Set<number> {
  let ids = baseMarkedIds.get(planet);
  if (ids === undefined) {
    ids = new Set<number>();
    baseMarkedIds.set(planet, ids);
    for (const p of content.byType(ContentType.sector) as SectorPreset[]) {
      if (p.planet !== null && p.planet.name === planet) ids.add(p.sector);
    }
  }
  return ids;
}

/**
 * W20-A7 — the known sector ids of a planet as an array (LandingPad's
 * redirect-exports scan, world/blocks/launch.ts): preset ids + every id ever
 * markSectorBase'd. A sector can only have exports if it has a base, so the
 * base-mark registry doubles as the id registry.
 */
export function allKnownSectorIds(planet: string): number[] {
  return [...knownSectorIds(planet)];
}

// importRateCache — Java SectorInfo.importRateCache (L85)
const importRateCache = new Map<string, Record<string, number>>();

/**
 * Java SectorInfo.refreshImportRates (L141-150): recompute the import rates
 * of `<planet>-<id>` = Σ export means of every sector importing into it.
 */
export function refreshImportRates(planet: string, id: number): void {
  const rates: Record<string, number> = {};
  eachImportSource(planet, id, (source) => {
    for (const [name, mean] of Object.entries(loadSectorStats(source.planet, source.id, sectorExportKey))) {
      rates[name] = (rates[name] ?? 0) + mean;
    }
  });
  importRateCache.set(`${planet}-${id}`, rates);
}

/**
 * Java SectorInfo.getImportRates (L152-157) — item-name → items/second.
 * (The Java per-item-id float[] is a name record here.)
 */
export function getImportRates(planet: string, id: number): Record<string, number> {
  const k = `${planet}-${id}`;
  if (!importRateCache.has(k)) refreshImportRates(planet, id);
  return importRateCache.get(k) ?? {};
}

/** Java SectorInfo.getImportRate(planet, item) (L160-162) — items/second. */
export function getImportRate(planet: string, id: number, item: Item): number {
  return getImportRates(planet, id)[item.name] ?? 0;
}

/** Java SectorInfo.importCooldownTimers accessors (current sector only). */
export function getImportCooldownTimer(item: Item, fallback = 0): number {
  return importCooldownTimers.get(item.name) ?? fallback;
}

export function setImportCooldownTimer(item: Item, value: number): void {
  importCooldownTimers.set(item.name, value);
}

/**
 * Persists the CURRENT sector's export/import means (Java: SectorInfo state
 * is written to the sector save at every bank — same write points as
 * bankCurrentSectorItems). Also applies SectorInfo.prepare L244-249: export
 * stats are CLEARED when the sector has no launch pads, or none with
 * efficiency > 0.
 */
function persistSectorStats(planet: string, id: number): void {
  // Java SectorInfo.prepare L244-249 — "disable export when launch pads are
  // disabled, or there aren't any active ones"
  let activePads = 0;
  let pads = 0;
  for (const b of state.rules.defaultTeam.data().buildings) {
    const block = (b as { block?: Block | null }).block;
    if (block == null || !block.flags.has(BlockFlag.launchPad)) continue;
    pads++;
    if (((b as unknown as { efficiency?: number }).efficiency ?? 0) > 0) activePads++;
  }
  const exportMeans: Record<string, number> = {};
  if (pads > 0 && activePads > 0) {
    for (const [name, stat] of exportStats) {
      if (stat.mean > 0) exportMeans[name] = stat.mean;
    }
  }
  const importMeans: Record<string, number> = {};
  for (const [name, stat] of importStats) {
    if (stat.mean > 0) importMeans[name] = stat.mean;
  }
  saveSectorStats(planet, id, sectorExportKey, exportMeans);
  saveSectorStats(planet, id, sectorImportKey, importMeans);
  // destination-dependent caches are stale now
  importRateCache.clear();
}

// -- Universe launch resources (Java mindustry/game/Universe.java L99-124) --

const launchResourcesKey = 'launch-resources-seq';
const launchLoadoutKey = 'launch-loadout-core';

/** Java Universe.getLaunchResources (L108-111). */
export function getLaunchResources(): Record<string, number> {
  return appSettings().getJson<Record<string, number>>(launchResourcesKey, {});
}

/** Java Universe.updateLaunchResources (L113-116). */
export function updateLaunchResources(stacks: Record<string, number>): void {
  appSettings().putJson(launchResourcesKey, stacks);
}

/**
 * Java Universe.updateLoadout((CoreBlock)launchBlock) (Accelerator.java
 * L282): the core the NEXT landing places. (Java stores a schematic; the
 * port stores the core block name — Loadouts are single-core.)
 */
export function updateLoadout(coreName: string): void {
  appSettings().putString(launchLoadoutKey, coreName);
}

/** Java Universe.getLastLoadout → the stored loadout core (null = default). */
export function getLoadoutCore(): string | null {
  const name = appSettings().getString(launchLoadoutKey, '');
  return name.length > 0 ? name : null;
}

/** Java Universe.clearLoadoutInfo (L99-105). */
export function clearLoadoutInfo(): void {
  appSettings().remove(launchResourcesKey);
  appSettings().remove(launchLoadoutKey);
}


/**
 * Java Logic.sectorCapture (L393-410): marks wasCaptured and fires
 * SectorCaptureEvent on EVERY capture (initialCapture flag = whether this was
 * the first capture — Control L177-183 re-runs checkAutoUnlocks each time).
 * Returns whether this was the initial capture.
 */
export function captureSector(planetName: string, sectorId: number): boolean {
  const initial = !isSectorCaptured(planetName, sectorId);
  markSectorBase(planetName, sectorId);
  appSettings().putBool(`sector-captured-${planetName}-${sectorId}`, true);
  // W17-A12: the fake sector ref carries `planet` so Logic's capture listener
  // (game/logic.ts, Java Logic.java L133-166) can resolve the planet's
  // sectorCaptureReplacements without parsing state.rules.sector (correct
  // when a NON-current sector is captured, e.g. future off-screen invasions).
  Events.fire(new SectorCaptureEvent({ x: 0, y: 0, id: sectorId, planet: planetName } as never, initial));
  return initial;
}

/** Java Objectives.OnSector / SectorComplete preset lookups. */
export function presetHasBase(presetName: string): boolean {
  const preset = presetByName(presetName);
  if (preset === null || preset.planet === null) return false;
  // the sector currently being played counts as having a base — Java
  // Sector.hasBase (L135-137) excludes it while state.gameOver (the instant
  // the core dies, before any save write: Objectives.OnSector.complete()
  // L100-102 flips false in that window).
  const current = parseSectorKey(state.rules.sector);
  if (current !== null && current.planet === preset.planet.name && current.id === preset.sector) {
    return state.isGame && !state.gameOver;
  }
  return hasSectorBase(preset.planet.name, preset.sector);
}

export function presetCaptured(presetName: string): boolean {
  const preset = presetByName(presetName);
  if (preset === null || preset.planet === null) return false;
  return isSectorCaptured(preset.planet.name, preset.sector);
}

/** Java Objectives.OnPlanet: planet.sectors.contains(Sector::hasBase). */
export function planetHasBase(planetName: string): boolean {
  for (const p of content.byType(ContentType.sector) as SectorPreset[]) {
    if (p.planet !== null && p.planet.name === planetName && hasSectorBase(p.planet.name, p.sector)) {
      return true;
    }
  }
  // numbered sectors: the current campaign sector, if on this planet (same
  // gameOver exclusion as Java Sector.hasBase, L135-137)
  const current = parseSectorKey(state.rules.sector);
  return current !== null && current.planet === planetName && state.isGame && !state.gameOver;
}

/** Number of captured sectors on a planet (planet dialog stats). */
export function planetCapturedCount(planetName: string): number {
  let n = 0;
  for (const p of content.byType(ContentType.sector) as SectorPreset[]) {
    if (p.planet !== null && p.planet.name === planetName && isSectorCaptured(p.planet.name, p.sector)) n++;
  }
  return n;
}

// ---------------------------------------------------------------------------
// Research dialog logic — selectable / locked / canSpend / spend (Java L403-625)
// ---------------------------------------------------------------------------

/**
 * Java ResearchDialog.selectable(node) (L403-406): content unlocked, or every
 * objective complete.
 */
export function selectableNode(node: TechNode): boolean {
  return contentUnlocked(node.content) || node.objectives.every((o) => o.complete());
}

/** Java ResearchDialog.locked(node) (L408-410). */
export function lockedNode(node: TechNode): boolean {
  return !contentUnlocked(node.content);
}

/** Item source for research spending (Java ItemSeq of all sector storage). */
export interface ItemPool {
  get(item: Item): number;
  remove(item: Item, amount: number): void;
}

/**
 * The campaign research item pool — Java ResearchDialog.rebuildItems
 * (L212-299) 1:1: an ItemSeq summing the storage of EVERY sector with a base
 * on the tree's root planets (plus the sector being played, which reads the
 * live core module — Java Sector.items() L235-247 isBeingPlayed branch).
 *
 * The port has no sector saves; a sector's banked storage lives under the
 * `sector-items-<planet>-<id>` settings key (written on run end, see
 * bankCurrentSectorItems). `remove` implements Java's proportional
 * cross-sector deduction (ItemSeq.add(item, -amount) override, L248-295):
 * other sectors are drained first at `ceil(percentage * available)` each,
 * capped at their stock and the remaining counter; the active sector's live
 * core storage is consumed LAST (L285-295).
 *
 * Null when no sector with a base exists on the root planets (Java: an empty
 * ItemSeq — the panel shows no rows and nothing can be spent).
 *
 * `rootPlanets` = the planets of the displayed tree (Java L216-227, computed
 * by the dialog); when omitted it falls back to the active sector's planet,
 * then serpulo (Java L228-231 fallback).
 */
export function campaignItemPool(rootPlanets?: string[]): ItemPool | null {
  // Java curSector = state.isCampaign() ? state.rules.sector : null — and
  // Sector.hasBase()/isBeingPlayed() both exclude the current sector once
  // state.gameOver (Sector.java L135-137/L148-151): a lost run's items are
  // not in the pool.
  const inGame = state.isGame && state.isCampaign && !state.gameOver;
  const active = inGame ? parseSectorKey(state.rules.sector) : null;

  let planets: string[];
  if (rootPlanets !== undefined && rootPlanets.length > 0) {
    planets = rootPlanets;
  } else if (active !== null) {
    planets = [active.planet];
  } else {
    planets = ['serpulo']; // Java L228-231 fallback (Planets.serpulo)
  }

  // Java cache: ObjectMap<Sector, ItemSeq> — one snapshot per pooled sector.
  const banks: { planet: string; id: number; items: Record<string, number>; active: boolean }[] = [];
  const seen = new Set<string>();
  const addSector = (planet: string, id: number): void => {
    const k = `${planet}-${id}`;
    if (seen.has(k)) return;
    const isActive = active !== null && active.planet === planet && active.id === id;
    // Java L249: sector.hasBase() && !sector.isFrozen() — isFrozen (under
    // attack, not playing; Sector.java L139-141) has no port analog (no
    // sector invasions), so only hasBase gates here. The sector being played
    // always has a base (playNewSector saves it on landing).
    if (!isActive && !hasSectorBase(planet, id)) return;
    seen.add(k);
    const items: Record<string, number> = {};
    if (isActive) {
      // Java Sector.items() L235-246 isBeingPlayed: live default-team core
      // storage (Team.items() = the one shared core module).
      Object.assign(items, snapshotCoreItems());
    } else {
      // else: info.items — the banked sector save storage
      Object.assign(items, loadSectorItems(planet, id));
    }
    banks.push({ planet, id, items, active: isActive });
  };
  for (const planet of planets) {
    for (const p of content.byType(ContentType.sector) as SectorPreset[]) {
      if (p.planet !== null && p.planet.name === planet) addSector(planet, p.sector);
    }
    // the sector being played may not be a preset (numbered sector); Java
    // iterates planet.sectors, which contains it
    if (active !== null && active.planet === planet) addSector(planet, active.id);
  }
  if (banks.length === 0) return null;

  const curBank = banks.find((b) => b.active) ?? null;
  const totalOf = (item: Item): number => {
    let n = 0;
    for (const b of banks) n += Math.max(b.items[item.name] ?? 0, 0); // Java Math.max(amount, 0)
    return n;
  };
  return {
    get: totalOf,
    remove(item: Item, amount: number): void {
      // Java ItemSeq.add(item, -amount) override (L248-295).
      const curAmount = curBank !== null ? (curBank.items[item.name] ?? 0) : 0;
      // % removed from each sector except the current one; denominator is the
      // OTHER sectors' total (0 when the active sector is not in this tree's
      // pool → max(…, 1) guard, Java L254-256)
      const percentage = amount / Math.max(totalOf(item) - curAmount, 1);
      let counter = amount;
      for (const b of banks) {
        // Java L258-260: skip when done or when this IS the current sector
        if (counter === 0 || b === curBank) continue;
        const available = b.items[item.name] ?? 0;
        if (available <= 0) continue;
        // Java L266-267: toRemove = min(counter, min(ceil(%·available), available))
        const toRemove = Math.min(counter, Math.min(Math.ceil(percentage * available), available));
        b.items[item.name] = available - toRemove;
        saveSectorItems(b.planet, b.id, b.items); // Java sector.removeItem → saveInfo
        counter -= toRemove;
      }
      // only consume from the active sector last (Java L283-295)
      if (counter > 0 && curBank !== null) {
        const available = curBank.items[item.name] ?? 0;
        const toRemove = Math.min(available, counter);
        if (toRemove > 0) {
          // Java curSector.removeItem → Sector.addItems isBeingPlayed branch
          // (L221-226): writes the LIVE shared core module (storage.add with
          // the negated amount).
          const items = defaultTeamCoreItems();
          if (items !== null) items.remove(item, toRemove);
          curBank.items[item.name] = available - toRemove;
        }
      }
    },
  };
}

/** An infinite pool (debug / cheats / programmatic research). */
export const unlimitedItemPool: ItemPool = {
  get: () => Number.MAX_SAFE_INTEGER,
  remove: () => { /* nothing to deduct */ },
};

/** Java ResearchDialog.canSpend (L551-565). */
export function canSpend(node: TechNode, pool: ItemPool | null): boolean {
  if (!selectableNode(node)) return false;
  if (node.requirements.length === 0) return true;
  // can spend when there's at least 1 item that can be spent (non complete)
  for (let i = 0; i < node.requirements.length; i++) {
    const hasItem = pool !== null && pool.get(node.requirements[i].item) > 0;
    if (node.finishedRequirements[i] < node.requirements[i].amount && hasItem) return true;
  }
  // can always spend when locked (zero-cost completion path)
  return !contentUnlocked(node.content);
}

export interface SpendResult {
  /** All requirements reached (content was unlocked). */
  complete: boolean;
  /** Items actually taken from the pool. */
  used: { item: Item; amount: number }[];
}

/**
 * Java ResearchDialog.spend (L567-600): takes as many items as possible from
 * the pool, records progress, and unlocks the content (plus its parent chain,
 * Java unlock(node) L602-625) when complete. Fires ResearchEvent + persists.
 */
export function spendNode(node: TechNode, pool: ItemPool | null): SpendResult {
  const used: { item: Item; amount: number }[] = [];
  let complete = true;

  for (let i = 0; i < node.requirements.length; i++) {
    const req = node.requirements[i];
    const finished = node.finishedRequirements[i];
    const available = pool !== null ? pool.get(req.item) : 0;
    // amount actually taken from inventory
    const use = Math.max(Math.min(req.amount - finished, available), 0);
    if (use > 0) {
      (pool as ItemPool).remove(req.item, use);
      node.finishedRequirements[i] = finished + use;
      used.push({ item: req.item, amount: use });
    }
    if (node.finishedRequirements[i] < req.amount) complete = false;
  }

  if (complete) {
    unlockNode(node);
  }

  node.save();
  return { complete, used };
}

/**
 * Java ResearchDialog.unlock(node) (L602-625): unlocks the content and every
 * parent node's content, fires ResearchEvent.
 */
export function unlockNode(node: TechNode): void {
  unlockContent(node.content);
  // Java: unlock parent nodes (comment says multiplayer; code is unconditional)
  let parent = node.parent;
  while (parent !== null) {
    unlockContent(parent.content);
    parent = parent.parent;
  }
  Events.fire(new ResearchEvent(node.content));
}

/**
 * Fully researches a node without an item source (cheats / auto-unlock /
 * programmatic testing): fills finished requirements and unlocks.
 */
export function researchNode(node: TechNode): void {
  node.finishedRequirements = node.requirements.map((r) => r.amount);
  node.save();
  unlockNode(node);
}

/** Research progress fraction for the node's info box (Java L684-695). */
export function researchProgress(node: TechNode): { used: number; sum: number; pct: number } {
  let sum = 0;
  let used = 0;
  for (let i = 0; i < node.requirements.length; i++) {
    sum += node.requirements[i].item.cost * node.requirements[i].amount;
    used += node.requirements[i].item.cost * Math.min(node.finishedRequirements[i], node.requirements[i].amount);
  }
  return { used, sum, pct: sum > 0 ? Math.min(used / sum, 1) : 1 };
}

/**
 * Java Control.checkAutoUnlocks (L350-360): unlocks everything with no
 * requirements, an unlocked parent and complete objectives (sector presets,
 * free items). Called at load, on UnlockEvent and on SectorCaptureEvent.
 */
export function checkAutoUnlocks(): void {
  for (const node of TechTree.all) {
    if (
      !contentUnlocked(node.content) &&
      node.requirements.length === 0 &&
      (node.parent === null || contentUnlocked(node.parent.content)) &&
      node.objectives.every((o) => o.complete())
    ) {
      unlockContent(node.content);
    }
  }
}

/**
 * Nodes that just became available after a sector capture — for the
 * "@available" toast (Java Control UnlockEvent handler L166-176).
 */
export function nodesNewlyAvailable(presetName: string): TechNode[] {
  return TechTree.all.filter(
    (node) =>
      !contentUnlocked(node.content) &&
      node.objectives.some((o) => o.type === 'sectorComplete' && o.contentName === presetName) &&
      node.objectives.every((o) => o.complete()),
  );
}

// ---------------------------------------------------------------------------
// Unlock feedback (UI hook) — Java Control.java L161-175
// ---------------------------------------------------------------------------

/**
 * The UI half of Java Control's UnlockEvent handler (L161-175):
 *   - showUnlock: "New content unlocked!" toast (HudFragment.showUnlock,
 *     bundle "unlocked")
 *   - showAvailable: "New research available!" toast per newly-reachable
 *     node (HudFragment.showToast with bundle "available")
 * Injected by ui/dialogs-techtree.ts at module load. This module must not
 * import UI files itself: hud.ts imports this module (import cycle).
 */
export interface UnlockFeedback {
  showUnlock(content: UnlockableContent): void;
  showAvailable(content: UnlockableContent): void;
}

let unlockFeedback: UnlockFeedback | null = null;

/** Registers (or clears) the unlock-toast UI hook. */
export function setUnlockFeedback(fb: UnlockFeedback | null): void {
  unlockFeedback = fb;
}

// ---------------------------------------------------------------------------
// Campaign integration (auto-wired event listeners)
// ---------------------------------------------------------------------------

let listenersRegistered = false;

function registerCampaignListeners(): void {
  if (listenersRegistered) return;
  listenersRegistered = true;

  // Java Control UnlockEvent handler (L161-175): unlock toast → auto-unlock
  // cascade → for a SectorPreset unlock, an "available" toast for every node
  // whose objectives it just completed (still unresearched = researchable
  // now). Order matters: the cascade may unlock more content, whose own
  // UnlockEvents fire the same handler recursively.
  Events.on(UnlockEvent, (e) => {
    if (unlockFeedback !== null && contentShowUnlock(e.content)) {
      unlockFeedback.showUnlock(e.content);
    }

    checkAutoUnlocks();

    if (unlockFeedback !== null && e.content instanceof SectorPreset) {
      for (const node of nodesNewlyAvailable(e.content.name)) {
        unlockFeedback.showAvailable(node.content);
      }
    }
  });

  // Java Control SectorCaptureEvent handler (L178-183).
  Events.on(SectorCaptureEvent, () => {
    checkAutoUnlocks();
  });

  // Java playNewSector (Control L567-584): landing in a sector gives it a base
  // (saveSector). Hooked on PlayEvent (logic.play): unlike WorldLoadEvent it
  // fires after state.rules is assigned (beginRun), so isCampaign/sector are
  // correct. unlockedOnLand content unlocks quietly here too (Java processes
  // it in the Accelerator launch path — Accelerator.java L278, with a
  // non-quiet unlock(); the port's campaign launches via the planet dialog
  // instead. No behavioral difference: erekir's only unlockedOnLand entry,
  // core-bastion, is alwaysUnlocked, so both paths no-op).
  Events.on(PlayEvent, () => {
    if (!state.isCampaign) return;
    // a new run re-arms run-end banking (see bankOnRunEnd)
    bankedRunKey = null;
    const current = parseSectorKey(state.rules.sector);
    if (current !== null) {
      markSectorBase(current.planet, current.id);
      // W20-A7: (re)load this sector's SectorInfo runtime stats from the bank
      loadSectorInfoRuntime(current.planet, current.id);
    }

    const planet = current !== null ? content.getByName<Planet>(ContentType.planet, current.planet) : null;
    if (planet !== null) {
      for (const name of planet.unlockedOnLand) {
        const c = resolveContent(name);
        if (c !== null) unlockContent(c, { quiet: true });
      }
    }

    checkAutoUnlocks();
  });

  // Java Control.update (L717-720): in a campaign, every item present in the
  // player's core is unlocked (item content "research" — copper in your core
  // makes copper show as researched). Runs each game update; unlock() no-ops
  // on already-unlocked content.
  Events.run(Trigger.afterGameUpdate, () => {
    if (!state.isCampaign || state.gameOver) return;
    const core = state.rules.defaultTeam.core() as unknown as { items: ItemModule | null } | null;
    if (core === null || core.items === null) return;
    core.items.each((item) => {
      unlockContent(item);
    });
  });

  // W20-A7 — Java Logic.update L529-531: `if(state.isCampaign())
  // state.rules.sector.info.update()` — refreshes the export/import mean
  // windows every refreshPeriod ticks while the sector is played.
  Events.run(Trigger.afterGameUpdate, () => {
    updateSectorInfo();
  });

  // Java Logic sector capture (L395-410): winning a campaign sector captures
  // it (wasCaptured = true, SectorCaptureEvent).
  Events.on(WinEvent, () => {
    if (!state.isCampaign || !state.won) return;
    const current = parseSectorKey(state.rules.sector);
    if (current === null) return;
    captureSector(current.planet, current.id);
  });

  // W12-F7b C7 / W13-A1: bank the current sector's core items on run end.
  // Every run-end path runs state.reset() (menu return, sector launch, save
  // load, restart), and state.reset() fires ResetEvent BEFORE clearing
  // teams/rules (state.ts reset()), so the live core module and sector key
  // are still readable here — EXCEPT on paths that first ran logic.reset()
  // (quit / load-save / restart), which clears the WORLD (unregistering the
  // cores) before state.reset(): those call bankOnRunEnd() up front, and the
  // run-key guard inside makes this second invocation a no-op. Port analog of
  // Java saving the sector on exit / launch (SectorInfo.prepare + saveInfo).
  Events.on(ResetEvent, () => bankOnRunEnd());

  // Java Control's GameOverEvent handler (Control.java L132-137): the
  // handler itself sets stats.wavesLasted = state.wave BEFORE the dialog —
  // the campaign loss path fires GameOverEvent directly from checkGameState
  // (logic.ts) without logic.gameOver(), so without this every campaign loss
  // shows "Wave: 0". Logic.gameOver L433-439 sets state.won in the same chain
  // (player.team() == winner). Idempotent on the non-campaign path (the
  // port's gameOver() already set both before firing).
  Events.on(GameOverEvent, (event) => {
    state.stats.wavesLasted = state.wave;
    state.won = Vars.player.team === (event.winner as typeof Vars.player.team);
  });

  // Java Control's GameOverEvent handler (Control.java L188-196): a campaign
  // game over persists the lost sector state IMMEDIATELY ("save gameover
  // state immediately" — the sector save is rewritten with hasCore=false /
  // empty items before the 3s GameOverDialog even shows). The port's analog
  // of that save is the gameOver branch of bankOnRunEnd(): remove the lost
  // sector's item bank + base flag NOW, so the planet dialog shown by the
  // dialog's Continue button (which never runs logic.reset) already sees the
  // sector base-less — not only at the next launch. bankedRunKey is set so
  // the later run-end bankOnRunEnd() for the same run is a no-op (the guard
  // inside). state.gameOver is already true when this fires (logic.ts fires
  // the event right after setting it). Affects ALL campaign losses incl.
  // PausedDialog abandon (W14-A5), which funnels through the same event.
  Events.on(GameOverEvent, () => {
    if (!state.isCampaign) return;
    const current = parseSectorKey(state.rules.sector);
    if (current === null) return;
    appSettings().remove(sectorItemsKey(current.planet, current.id));
    appSettings().remove(`sector-base-${current.planet}-${current.id}`);
    // W18-A10 (SectorInfo.prepare L211-219 on loss): bestCoreType=air, wave 0.
    appSettings().remove(bestCoreKey(current.planet, current.id));
    appSettings().remove(sectorWaveKey(current.planet, current.id));
    bankedRunKey = `${current.planet}-${current.id}`;
  });

  // A run can also start by LOADING a save (game.ts loadSave — no PlayEvent,
  // no logic.play): Java's slot.load replaces the sector save, so the next
  // run-end must re-bank it. WorldLoadEvent fires exactly once per load (map
  // AND save paths — world.ts endMapLoad), always before the new run plays.
  Events.on(WorldLoadEvent, () => {
    bankedRunKey = null;
  });
}

// ---------------------------------------------------------------------------
// Initialization
// ---------------------------------------------------------------------------

let initialized = false;

/**
 * Builds the tech tree graph from the data module (SerpuloTechTree +
 * ErekirTechTree) after content is registered, restores persisted unlock
 * state (Java UnlockableContent ctor reads "<name>-unlocked" from settings)
 * and runs checkAutoUnlocks (Java ClientLoadEvent handler). Idempotent.
 */
export function initTechTree(): void {
  if (initialized) return;
  initialized = true;

  // 1. restore unlock flags (Java UnlockableContent constructor)
  const settings = appSettings();
  content.each((c) => {
    if (c instanceof UnlockableContent) {
      c.unlocked = settings.getBool(`${c.name}-unlocked`, false);
    }
  });

  // 2. build the graph
  buildTree(SerpuloTechTree, 'serpulo');
  buildTree(ErekirTechTree, 'erekir');

  // 3. campaign event wiring
  registerCampaignListeners();

  // 4. Java Control ClientLoadEvent → checkAutoUnlocks()
  checkAutoUnlocks();

  console.log(
    `[techtree] initialized: ${TechTree.all.length} nodes, ${TechTree.roots.length} roots ` +
    `(serpulo ${countNodes('serpulo')}, erekir ${countNodes('erekir')}); ` +
    `${researchedContentNames().length} researched`,
  );
}

function countNodes(planetName: string): number {
  const root = TechTree.rootForPlanet(planetName);
  let n = 0;
  if (root !== null) root.each(() => { n++; });
  return n;
}

/**
 * Debug / integration surface exposed as `__game.research` (launcher.ts) for
 * the UI agent (W9-T2) and browser-eval verification. Not used by game logic.
 */
export const researchApi = {
  TechTree,
  init: initTechTree,
  resolveContent,
  contentUnlocked,
  contentUnlockedNow,
  contentShowUnlock,
  placementUnlocked,
  unlockContent,
  clearUnlockContent,
  setUnlockFeedback,
  researchedContentNames,
  resetAllResearch,
  researchRequirementsFor,
  selectableNode,
  lockedNode,
  canSpend,
  spendNode,
  unlockNode,
  researchNode,
  researchProgress,
  checkAutoUnlocks,
  nodesNewlyAvailable,
  campaignItemPool,
  unlimitedItemPool,
  bankCurrentSectorItems,
  saveSectorAtCapture,
  hasSectorItems,
  loadSectorItems,
  saveSectorItems,
  // W20-A7 — SectorInfo launch logistics + Universe launch resources
  sectorDestination,
  setSectorDestination,
  handleItemExport,
  handleItemImport,
  updateSectorInfo,
  sectorExportMean,
  sectorHasExport,
  sectorAnyExports,
  sectorExportRates,
  sectorImportRates,
  eachImportSource,
  refreshImportRates,
  getImportRates,
  getImportRate,
  getImportCooldownTimer,
  setImportCooldownTimer,
  getLaunchResources,
  updateLaunchResources,
  updateLoadout,
  getLoadoutCore,
  clearLoadoutInfo,
  hasSectorBase,
  isSectorCaptured,
  markSectorBase,
  captureSector,
  bestCoreSize,
  sectorWave,
  presetHasBase,
  presetCaptured,
  planetHasBase,
  planetCapturedCount,
  parseSectorKey,
  TechTreeObjective,
};
