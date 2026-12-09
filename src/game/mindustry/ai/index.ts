/**
 * index.ts — unit AI registry (W10-C4 batch 1 + W10-C4b-R2 batch 2).
 *
 * Java attaches controllers per UnitType:
 *   mindustry/core/src/mindustry/type/UnitType.java L278-281
 *     aiController = () -> !flying ? new GroundAI() : new FlyingAI()  (default)
 *     controller   = u -> !playerControllable || (u.team.isAI() && !rtsAi)
 *                        ? aiController.get() : new CommandAI()
 * with per-type overrides in content/UnitTypes.java:
 *     crawler  -> SuicideAI     (L653)   oct      -> DefenderAI      (L1534)
 *     quell    -> FlyingFollowAI (L4031) disrupt  -> FlyingFollowAI  (L4136)
 *     renale   -> HugAI         (L4306)  latum    -> HugAI           (L4325)
 *     manifold -> CargoAI       (L4569, direct `controller` prov — all teams)
 *     alpha/beta/gamma -> u.team.isAI() ? BuilderAI(true, 400f) : CommandAI()
 *                        (L2481/L2532/L2583)
 *     evoke/incite/emanate -> BuilderAI(true, coreFleeRange=500f), all teams
 *                        (L4342/L4408/L4487)
 *     *-missile (anthicus/quell/disrupt, MissileUnitType.java L23) -> MissileAI
 *
 * This port's Unit keeps a STRING controller state (entities/unit.ts L159),
 * so this module is the bridge: a unit-type-name → AI-factory map plus a
 * WeakMap holding the live controller state per unit. entities/unit.ts and
 * game/waves.ts consult it through runUnitAI()/assignSpawnAI().
 *
 * Default controllers (GroundAI/FlyingAI for unlisted types) remain the
 * existing 'attack' string state in entities/unit.ts.
 *
 * BATCH 2 (W10-C4b-R2):
 *  - CommandAI (+UnitCommand/UnitStance content, command queue, formation
 *    groups) is installed on player-commandable units by the INPUT layer
 *    (see getOrAssignCommandAI — the inputhandler diff is in the report) and
 *    is the player-team fallback of alpha/beta/gamma spawns.
 *  - BuilderAI drives alpha/beta/gamma (AI teams) + evoke/incite/emanate and
 *    the rebuild/assist commands; its build plans live in ai/plans.ts.
 *  - MinerAI is the mine command controller; MissileAI the missile units'.
 */
import type { Unit } from '@/game/mindustry/entities/unit';
import { AIController, setStanceDelegate } from '@/game/mindustry/ai/aicontroller';
import { DefenderAI } from '@/game/mindustry/ai/types/defender-ai';
import { RepairAI } from '@/game/mindustry/ai/types/repair-ai';
import { CargoAI } from '@/game/mindustry/ai/types/cargo-ai';
import { HugAI } from '@/game/mindustry/ai/types/hug-ai';
import { BoostAI } from '@/game/mindustry/ai/types/boost-ai';
import { FlyingFollowAI } from '@/game/mindustry/ai/types/flying-follow-ai';
import { SuicideAI } from '@/game/mindustry/ai/types/suicide-ai';
import { CommandAI } from '@/game/mindustry/ai/types/command-ai';
import { BuilderAI } from '@/game/mindustry/ai/types/builder-ai';
import { MinerAI } from '@/game/mindustry/ai/types/miner-ai';
import { MissileAI } from '@/game/mindustry/ai/types/missile-ai';
import { clearPlans, updateUnitBuilding } from '@/game/mindustry/ai/plans';
import { Events, UnitDamageEvent } from '@/game/mindustry/core/events';

/**
 * Unit type name → dedicated AI factory (UnitTypes.java overrides; see
 * header). Receives the unit (Java controller provs are Func<Unit, ...>).
 * Units NOT listed use the default GroundAI/FlyingAI behavior that
 * entities/unit.ts already implements as the 'attack' state.
 */
export type AIFactory = (unit: Unit) => AIController;

export const unitAiFactories: Record<string, AIFactory> = {
  // Serpulo
  crawler: () => new SuicideAI(),
  oct: () => new DefenderAI(),
  // Erekir
  quell: () => new FlyingFollowAI(),
  disrupt: () => new FlyingFollowAI(),
  renale: () => new HugAI(),
  latum: () => new HugAI(),
  manifold: () => new CargoAI(),
  // core builder units (Java UnitTypes.java L2481/L2532/L2583:
  // `u.team.isAI() ? new BuilderAI(true, 400f) : new CommandAI()`)
  alpha: (u) => (u.team.isAI() ? new BuilderAI(true, 400) : new CommandAI()),
  beta: (u) => (u.team.isAI() ? new BuilderAI(true, 400) : new CommandAI()),
  gamma: (u) => (u.team.isAI() ? new BuilderAI(true, 400) : new CommandAI()),
  // Erekir core drones: BuilderAI for ALL teams (L4342/L4408/L4487,
  // coreFleeRange = 500f)
  evoke: () => new BuilderAI(true, 500),
  incite: () => new BuilderAI(true, 500),
  emanate: () => new BuilderAI(true, 500),
  // missile units (MissileUnitType.java L23)
  'anthicus-missile': () => new MissileAI(),
  'quell-missile': () => new MissileAI(),
  'disrupt-missile': () => new MissileAI(),
};

/**
 * Command-mode AI factories by command name (Java UnitCommand.loadAll
 * L74-117 controller provs). CommandAI resolves sub-controllers through the
 * UnitCommands registry itself (command-ai.ts); this map is the external
 * (input/UI) lookup for the same set.
 */
export const commandAiFactories: Record<string, AIFactory> = {
  repair: () => new RepairAI(),
  boost: () => new BoostAI(), // RTS-only (no vanilla assignment)
  rebuild: () => new BuilderAI(),
  assist: () => {
    const ai = new BuilderAI();
    ai.onlyAssist = true;
    return ai;
  },
  mine: () => new MinerAI(),
};

/** Live controller state per unit (Java: unit.controller()). */
const controllers = new WeakMap<Unit, AIController>();

/**
 * Java UnitType.create → controller(unit) prov: build this unit type's
 * dedicated AI, or null when the type has none (default Ground/FlyingAI —
 * the port's 'attack' state) or the unit is player-controlled (CommandAI /
 * Player — the port's 'idle'/'move'/'attack' states).
 */
export function assignSpawnAI(unit: Unit): boolean {
  if (unit.player != null) return false;
  const factory = unitAiFactories[unit.type.name];
  if (factory == null) return false;
  const ai = factory(unit);
  ai.setUnit(unit);
  controllers.set(unit, ai);
  return true;
}

/** The unit's live AI controller state, if any (Java unit.controller()). */
export function getUnitAI(unit: Unit): AIController | null {
  return controllers.get(unit) ?? null;
}

/**
 * Install an explicit controller on a unit (Java unit.controller(next) for
 * AI controllers — used by the input layer to hand out CommandAI).
 */
export function setUnitAI(unit: Unit, ai: AIController): void {
  ai.setUnit(unit);
  controllers.set(unit, ai);
}

/**
 * The unit's CommandAI, installing one if needed (Java: the first command
 * given to a player-commandable unit constructs its CommandAI — the
 * UnitType.controller prov). Returns null when the unit is player-possessed
 * (the player controller is not replaceable).
 */
export function getOrAssignCommandAI(unit: Unit): CommandAI | null {
  if (unit.player != null) return null;
  const existing = controllers.get(unit);
  if (existing instanceof CommandAI) return existing;
  const ai = new CommandAI();
  ai.setUnit(unit);
  controllers.set(unit, ai);
  return ai;
}

/**
 * Java UnitComp.isCommandable / allowCommand (UnitComp.java L498-506 — in
 * v159.7 both are `controller instanceof CommandAI`). Port semantics under
 * the lazy install (getOrAssignCommandAI above): a unit with NO installed
 * controller is commandable — in Java its spawn default IS a CommandAI
 * (UnitType.java L278-281 controller prov) and the port materializes one on
 * the first order — while a unit with an installed NON-CommandAI controller
 * is NOT commandable: evoke/incite/emanate (BuilderAI, UnitTypes.java
 * L4342/L4408/L4487), manifold (CargoAI, L4569) and precept (AssemblerAI,
 * L4596) install their controller for EVERY team, and LogicAI/possessed
 * units replace it entirely. W18-A6: this replaces the previous
 * `u.player == null` approximation in every input-layer commandable gate.
 */
export function isUnitCommandable(unit: Unit): boolean {
  if (unit.player != null) return false;
  const ai = controllers.get(unit);
  return ai == null || ai instanceof CommandAI;
}

/**
 * Tick a unit's dedicated AI (Java Unit.update → controller.updateUnit()).
 * Creates the controller lazily on first tick. Returns false (and does
 * nothing) when the type has no dedicated AI or the unit is player-held —
 * callers then fall through to the default state machine.
 */
export function runUnitAI(unit: Unit): boolean {
  if (unit.player != null) return false;
  let ai = controllers.get(unit);
  if (ai === undefined) {
    if (!assignSpawnAI(unit)) return false;
    ai = controllers.get(unit)!;
  }
  ai.updateUnit();
  // Java BuilderComp.update → updateBuildLogic runs on the UNIT (any builder,
  // any controller); entities/unit.ts is orchestrator-owned, so the AI tick
  // drives plan progress for the units it controls (player-possessed builders
  // go through inputhandler.updateBuildPlans instead — same ConstructBlock
  // accounting, see ai/plans.ts).
  if (unit.type.buildSpeed > 0) updateUnitBuilding(unit);
  return true;
}

/** Drop cached AI state (unit removal / world reset). */
export function clearUnitAI(unit: Unit): void {
  controllers.delete(unit);
  clearPlans(unit); // ai/plans.ts WeakMap (Java BuilderComp.plans dies with the unit)
}

// Java AIController.hasStance L56-62 delegation: sub-controllers under a
// CommandAI see the parent's stances (see aicontroller.ts setStanceDelegate).
setStanceDelegate((unit, stance) => {
  const ai = controllers.get(unit);
  return ai != null && (ai as unknown as { commandQueue?: unknown }).commandQueue !== undefined &&
    ai.hasStance(stance);
});

// Java BulletType.hitEntity → unit.collision → unit.hit(bullet) →
// controller.hit (CommandAI counter-attack, CommandAI.java L518-527). The
// port's bullet→unit damage path fires UnitDamageEvent with the bullet
// (entities/bullets.ts hitEntity L915-918), so the hook lives here instead of
// in bullets.ts (ownership + no new module edges).
Events.on(UnitDamageEvent, (ev) => {
  if (ev.unit == null || ev.bullet == null) return;
  const ai = controllers.get(ev.unit as Unit);
  if (ai != null && typeof (ai as unknown as { hit?: unknown }).hit === 'function') {
    (ai as unknown as { hit: (b: unknown) => void }).hit(ev.bullet);
  }
});

// re-exports for wiring convenience
export { AIController };
export { DefenderAI, RepairAI, CargoAI, HugAI, BoostAI, FlyingFollowAI, SuicideAI };
export { FlyingAI } from '@/game/mindustry/ai/types/flying-ai';
export { GroundAI } from '@/game/mindustry/ai/types/ground-ai';
export { CommandAI, CommandGroup, UnitCommands, UnitStances, allUnitCommands, unitCommandByName, typeCommands, itemStance, allItemStances, stanceCompatible, collisionLayer, isHittable } from '@/game/mindustry/ai/types/command-ai';
export type { UnitCommandDef, UnitStanceDef, CommandQueueEntry } from '@/game/mindustry/ai/types/command-ai';
export { layerGround, layerLegs, layerFlying } from '@/game/mindustry/ai/types/command-ai';
export { BuilderAI } from '@/game/mindustry/ai/types/builder-ai';
export { MinerAI } from '@/game/mindustry/ai/types/miner-ai';
export { MissileAI } from '@/game/mindustry/ai/types/missile-ai';
