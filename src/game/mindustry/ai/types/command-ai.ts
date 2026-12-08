/**
 * command-ai.ts — port of mindustry/ai/types/CommandAI.java (v159.7 @ c9686eb5)
 * PLUS the command/stance content types it depends on:
 *   mindustry/ai/UnitCommand.java  (command descriptors + loadAll L74-117)
 *   mindustry/ai/UnitStance.java   (stance descriptors + loadAll L83-104)
 *   mindustry/ai/ItemUnitStance.java (per-item mine stances)
 *   mindustry/ai/UnitGroup.java    (command formation groups — see CommandGroup)
 *
 * CommandAI is the controller of every player-commandable unit that is not
 * player-possessed (Java UnitType.controller prov: `!playerControllable ||
 * (u.team.isAI() && !rtsAi) ? aiController.get() : new CommandAI()`). It owns
 * the command queue (shift-clicked waypoints), the current command (move /
 * repair / rebuild / assist / mine / payload commands), the stance bits
 * (holdFire / pursueTarget / patrol / ram / boost / holdPosition / mineAuto /
 * item-<item>) and the per-command sub-controller (UnitCommand.controller).
 *
 * WEB-PORT NOTES / DEVIATIONS:
 *  - ControlPathfinder (per-unit A* path requests, `controlPath.getPathPosition`,
 *    raycastFastAvoid, isNearObstacle) is NOT ported. CommandAI.defaultBehavior
 *    L332-341 therefore moves in a straight line toward the command
 *    destination (vecOut = vecMovePos, `unreachable` never fires — the
 *    unreachableBuildings list stays empty). isNearObstacle (used by the
 *    blocking-unit check, ControlPathfinder.java L1086-1088) is approximated
 *    with a solid-tile Bresenham raycast (World.raycast), and the formation
 *    updateRaycast uses the same approximation instead of raycastFastAvoid.
 *  - Payload commands (enterPayload / loadUnits / loadBlocks / unloadPayload /
 *    loopPayload) are only reachable on Payloadc units; no port unit has
 *    payloads yet (W10-B2 follow-up), so those branches are inert guards.
 *  - The formation solver (UnitGroup.calculateFormation) runs synchronously
 *    instead of on Vars.mainExecutor, and the IntQuadTree pair query is a
 *    plain O(n²) ordered-pair loop (identical arithmetic).
 *  - `readAttackTarget`/afterRead (save/load re-link) is a no-op: the port
 *    does not serialize controller state (see report).
 *  - UnitType.commands (content/units.ts) is never populated by the content
 *    wave, so typeCommands() computes the default list from UnitType
 *    properties exactly like UnitType.init (Java UnitType.java L1060-1101).
 */
import { Vec2, Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { content } from '@/game/mindustry/core/content';
import { ContentType } from '@/game/mindustry/core/content';
import type { Item } from '@/game/mindustry/type/types';
import { world, World } from '@/game/mindustry/world/world';
import { Groups, Angles2 } from '@/game/mindustry/entities/groups';
import { AIController, setLength, type Teamc, type Position, isUnitTarget, targetHitSize } from '@/game/mindustry/ai/aicontroller';
import { getUnitAI } from '@/game/mindustry/ai';
import { RepairAI } from '@/game/mindustry/ai/types/repair-ai';
import { BuilderAI } from '@/game/mindustry/ai/types/builder-ai';
import { MinerAI } from '@/game/mindustry/ai/types/miner-ai';
import type { Unit } from '@/game/mindustry/entities/unit';
import type { UnitType } from '@/game/mindustry/content/units';
import type { Bullet } from '@/game/mindustry/entities/bullets';

// ---------------------------------------------------------------------------
// UnitCommand (mindustry/ai/UnitCommand.java)
// ---------------------------------------------------------------------------

/**
 * Java UnitCommand — a pattern of behavior an RTS-controlled unit follows.
 * The port's UnitType stores commands as NAMES (string[]), so this registry
 * is keyed by name.
 */
export interface UnitCommandDef {
  readonly name: string;
  /** Name of the UI icon (Java Icon class name — UI wave). */
  readonly icon: string;
  /**
   * Controller this unit uses while the command is active; null = default
   * CommandAI behavior (Java `controller` Func, null → u -> null).
   */
  readonly controller?: ((unit: Unit) => AIController) | null;
  /** Auto-switch away to `move` when given a position. */
  switchToMove: boolean;
  /** Whether to draw the movement/attack target. */
  drawTarget: boolean;
  /** Whether to reset targets when switching to/from this command. */
  resetTarget: boolean;
  /** Snap the command destination to ally buildings. */
  snapToBuilding: boolean;
  /** Arrive at this command's exact endpoint. */
  exactArrival: boolean;
  /** Refresh the stance list when selected (deprecated in Java). */
  refreshOnSelect: boolean;
}

/** Java UnitCommand.loadAll (L74-117). */
function command(name: string, icon: string, controller: ((unit: Unit) => AIController) | null, init?: Partial<UnitCommandDef>): UnitCommandDef {
  return {
    name,
    icon,
    controller,
    switchToMove: true,
    drawTarget: false,
    resetTarget: true,
    snapToBuilding: false,
    exactArrival: false,
    refreshOnSelect: false,
    ...init,
  };
}

/** The vanilla command set (Java UnitCommand statics). */
export const UnitCommands = {
  move: command('move', 'right', null, { drawTarget: true, resetTarget: false }),
  repair: command('repair', 'modeSurvival', () => new RepairAI()),
  rebuild: command('rebuild', 'hammer', () => new BuilderAI()),
  assist: command('assist', 'players', () => {
    const ai = new BuilderAI();
    ai.onlyAssist = true;
    return ai;
  }),
  mine: command('mine', 'production', () => new MinerAI(), { refreshOnSelect: true }),
  enterPayload: command('enterPayload', 'downOpen', null, {
    switchToMove: false, drawTarget: true, resetTarget: false, snapToBuilding: true,
  }),
  loadUnits: command('loadUnits', 'upload', null, {
    switchToMove: false, drawTarget: true, resetTarget: false,
  }),
  loadBlocks: command('loadBlocks', 'up', null, {
    switchToMove: false, drawTarget: true, resetTarget: false, exactArrival: true,
  }),
  unloadPayload: command('unloadPayload', 'download', null, {
    switchToMove: false, drawTarget: true, resetTarget: false,
  }),
  loopPayload: command('loopPayload', 'resize', null, {
    switchToMove: false, drawTarget: true, resetTarget: false,
  }),
} as const;

/** All vanilla commands in UnitCommand.loadAll order. */
export const allUnitCommands: readonly UnitCommandDef[] = [
  UnitCommands.move, UnitCommands.repair, UnitCommands.rebuild, UnitCommands.assist,
  UnitCommands.mine, UnitCommands.enterPayload, UnitCommands.loadUnits,
  UnitCommands.loadBlocks, UnitCommands.unloadPayload, UnitCommands.loopPayload,
];

/** Java UnitCommand lookup by name (save files / UnitType.commands strings). */
export function unitCommandByName(name: string): UnitCommandDef | null {
  for (const c of allUnitCommands) if (c.name === name) return c;
  return null;
}

/**
 * The commands a unit type supports. Java UnitType.init L1060-1101 fills
 * `commands` with these defaults when empty; content/units.ts never fills
 * the port's UnitType.commands, so compute them here (cached per type).
 */
const typeCommandsCache = new WeakMap<UnitType, string[]>();

export function typeCommands(type: UnitType): string[] {
  const cached = typeCommandsCache.get(type);
  if (cached !== undefined) return cached;

  const commands: string[] = [];
  if (type.commands.length > 0) {
    commands.push(...type.commands);
  } else {
    // Java: if(commands.size == 0){ ... } (UnitType.java L1060-1101)
    commands.push(UnitCommands.move.name);
    if (type.allowedInPayloads) commands.push(UnitCommands.enterPayload.name);
    if (type.canBoost) {
      if (type.buildSpeed > 0) commands.push(UnitCommands.rebuild.name, UnitCommands.assist.name);
      if (type.mineTier > 0) commands.push(UnitCommands.mine.name);
    }
    // healing, mining and building is only supported for flying units
    if (type.flying) {
      if (type.canHeal) commands.push(UnitCommands.repair.name);
      if (type.buildSpeed > 0) commands.push(UnitCommands.rebuild.name, UnitCommands.assist.name);
      if (type.mineTier > 0) commands.push(UnitCommands.mine.name);
    }
    // Payloadc units: no port unit has payloads — payload commands unreachable
  }
  typeCommandsCache.set(type, commands);
  return commands;
}

// ---------------------------------------------------------------------------
// UnitStance (mindustry/ai/UnitStance.java + ItemUnitStance.java)
// ---------------------------------------------------------------------------

/** Java UnitStance — a firing-mode bit CommandAI tracks (Java uses a Bits). */
export interface UnitStanceDef {
  readonly name: string;
  readonly icon: string;
  /** Keybind name (Java KeyBind) — null for mineAuto. */
  readonly keybind: string | null;
  /** Whether this stance can be toggled on/off (UI). */
  readonly toggle: boolean;
  /** Commands mutually exclusive with this stance (convenience lists). */
  readonly incompatibleCommands: readonly string[];
  /** Stances mutually exclusive with this stance (UnitStance.init bits). */
  readonly incompatibleStances: readonly string[];
}

/** The vanilla stances (Java UnitStance.loadAll L83-104). */
export const UnitStances = {
  stop: { name: 'stop', icon: 'cancel', keybind: 'cancelOrders', toggle: false, incompatibleCommands: [], incompatibleStances: [] },
  holdFire: { name: 'holdfire', icon: 'none', keybind: 'unitStanceHoldFire', toggle: true, incompatibleCommands: [], incompatibleStances: [] },
  pursueTarget: { name: 'pursuetarget', icon: 'right', keybind: 'unitStancePursueTarget', toggle: true, incompatibleCommands: [], incompatibleStances: [] },
  patrol: {
    name: 'patrol', icon: 'refresh', keybind: 'unitStancePatrol', toggle: true,
    // Java L88: incompatibleCommands.addAll(repair, assist, rebuild)
    incompatibleCommands: ['repair', 'assist', 'rebuild'], incompatibleStances: [],
  },
  ram: { name: 'ram', icon: 'rightOpen', keybind: 'unitStanceRam', toggle: true, incompatibleCommands: [], incompatibleStances: [] },
  boost: {
    name: 'boost', icon: 'up', keybind: 'unitStanceBoost', toggle: true,
    // Java L92: incompatibleCommands.addAll(rebuild, repair, assist, enterPayload)
    incompatibleCommands: ['rebuild', 'repair', 'assist', 'enterPayload'], incompatibleStances: [],
  },
  holdPosition: { name: 'holdposition', icon: 'effect', keybind: 'unitStanceHoldPosition', toggle: true, incompatibleCommands: [], incompatibleStances: [] },
  mineAuto: { name: 'mineauto', icon: 'settings', keybind: null, toggle: false, incompatibleCommands: [], incompatibleStances: [] },
} as const satisfies Record<string, UnitStanceDef>;

/** Java ItemUnitStance — per-item mine stances ("item-<name>"), built lazily. */
const itemStances = new Map<string, UnitStanceDef>();

export function itemStance(item: Item): UnitStanceDef {
  const name = `item-${item.name}`;
  let stance = itemStances.get(name);
  if (stance === undefined) {
    // Java ItemUnitStance ctor: incompatibleStances.add(mineAuto).addAll(
    // mineAuto.incompatibleStances) — i.e. [mineAuto]; plus the symmetric
    // registration (UnitStance.init) gives mineAuto the item stance's bit,
    // which setStance(mineAuto) implements via allItemStanceNames below.
    stance = { name, icon: name, keybind: null, toggle: true, incompatibleCommands: [], incompatibleStances: [UnitStances.mineAuto.name] };
    itemStances.set(name, stance);
  }
  return stance;
}

/** Java ItemUnitStance.all() — every registered item stance. */
export function allItemStances(): UnitStanceDef[] {
  const items = content.byType(ContentType.item) as unknown as Item[];
  const out: UnitStanceDef[] = [];
  for (const item of items) out.push(itemStance(item));
  return out;
}

/** Java UnitStance.isCompatible — null command or no incompatible bit. */
export function stanceCompatible(stance: UnitStanceDef, command: UnitCommandDef | null): boolean {
  return command === null || !stance.incompatibleCommands.includes(command.name);
}

// ---------------------------------------------------------------------------
// CommandGroup (mindustry/ai/UnitGroup.java)
// ---------------------------------------------------------------------------

/** Java Vars.unitCollisionRadiusScale (Vars.java L121) — also in ground-ai.ts. */
const unitCollisionRadiusScale = 0.6;

/** Java PhysicsProcess layer constants (PhysicsProcess.java L15-17). */
export const layerGround = 0;
export const layerLegs = 1;
export const layerFlying = 2;

/** Java UnitComp.collisionLayer (UnitComp.java L478-480). */
export function collisionLayer(unit: Unit): number {
  const legLayer = (unit.type as unknown as { legPhysicsLayer?: boolean }).legPhysicsLayer !== false;
  return unit.type.allowLegStep && legLayer ? layerLegs : unit.isGrounded() ? layerGround : layerFlying;
}

/**
 * First solid tile hit along a Bresenham tile raycast (stand-in for Java
 * ControlPathfinder.raycast / raycastFastAvoid, which raycast the control
 * path grid).
 */
function raycastSolid(x1: number, y1: number, x2: number, y2: number): { x: number; y: number } | null {
  let hit: { x: number; y: number } | null = null;
  World.raycastEach(x1, y1, x2, y2, (x, y) => {
    const tile = world.tile(x, y);
    if (tile != null && tile.solid()) {
      hit = { x, y };
      return true;
    }
    return false;
  });
  return hit;
}

/**
 * Java UnitGroup — a group of units commanded to reach the same point; holds
 * per-unit formation offsets (relative to the group centroid) computed by a
 * compress-then-separate circle solver, then raycast-trimmed to reachable
 * spots. Runs synchronously (no worker thread) with O(n²) pair physics.
 */
export class CommandGroup {
  units: Unit[] = [];
  collisionLayer = layerGround;
  positions: number[] = [];
  originalPositions: number[] = [];
  valid = false;

  /** Java UnitGroup.calculateFormation (L22-154), synchronous. */
  calculateFormation(dest: Vec2, collisionLayer: number): void {
    this.collisionLayer = collisionLayer;

    let cx = 0, cy = 0;
    for (const unit of this.units) {
      cx += unit.x;
      cy += unit.y;
    }
    cx /= this.units.length;
    cy /= this.units.length;
    const positions = new Array<number>(this.units.length * 2);

    // all positions are relative to the center
    for (let i = 0; i < this.units.length; i++) {
      const unit = this.units[i];
      positions[i * 2] = unit.x - cx;
      positions[i * 2 + 1] = unit.y - cy;
      const ai = getUnitAI(unit);
      if (ai instanceof CommandAI) ai.groupIndex = i;
    }

    // formation solver (Java runs this on mainExecutor; synchronous here)
    const maxSpaceUsage = 0.7;
    let compress = true;
    let compressionIterations = 0;
    let physicsIterations = 0;
    let totalIterations = 0;
    const maxPhysicsIterations = Math.min(1 + Math.trunc(Math.pow(this.units.length, 0.65) / 10), 6);
    const v2 = new Vec2();

    while (totalIterations++ < 40 && physicsIterations < maxPhysicsIterations) {
      let spaceUsed = 0;

      if (compress) {
        compressionIterations++;

        let maxDst = 1, totalArea = 0;
        for (let a = 0; a < this.units.length; a++) {
          // v1.set(positions[a*2], positions[a*2+1]).lerp(v2.set(0,0), 0.3)
          positions[a * 2] += (0 - positions[a * 2]) * 0.3;
          positions[a * 2 + 1] += (0 - positions[a * 2 + 1]) * 0.3;

          const rad = this.units[a].hitSize * unitCollisionRadiusScale;
          maxDst = Math.max(maxDst, Mathf.len(positions[a * 2], positions[a * 2 + 1]) + rad);
          totalArea += Math.PI * rad * rad;
        }

        const boundingArea = Math.PI * maxDst * maxDst;
        spaceUsed = totalArea / boundingArea;

        compress = spaceUsed <= maxSpaceUsage && compressionIterations < 20;
      }

      // uncompress units
      if (!compress || spaceUsed > 0.5) {
        physicsIterations++;

        // Java queries an IntQuadTree per unit — every ORDERED pair (a, b) is
        // visited, so a plain double loop is the exact equivalent.
        for (let a = 0; a < this.units.length; a++) {
          const unit = this.units[a];
          const x = positions[a * 2], y = positions[a * 2 + 1], radius = unit.hitSize / 2;

          for (let b = 0; b < this.units.length; b++) {
            if (a === b) continue;
            const ox = positions[b * 2], oy = positions[b * 2 + 1];
            const other = this.units[b];

            // simulate collision physics
            const rs = (radius + other.hitSize / 2) * 1.2;
            const dst = Mathf.dst(x, y, ox, oy);
            if (dst < rs) {
              v2.set(x - ox, y - oy);
              setLength(v2, rs - dst);
              const mass1 = unit.hitSize, mass2 = other.hitSize;
              const ms = mass1 + mass2, m1 = mass2 / ms, m2 = mass1 / ms;
              const scl = 1;

              positions[a * 2] += v2.x * m1 * scl;
              positions[a * 2 + 1] += v2.y * m1 * scl;
              positions[b * 2] -= v2.x * m2 * scl;
              positions[b * 2 + 1] -= v2.y * m2 * scl;
            }
          }
        }
      }
    }

    this.positions = positions;
    this.originalPositions = positions.slice();

    // raycast from the destination to the offset to make sure it's reachable
    for (let a = 0; a < this.units.length; a++) {
      this.updateRaycast(a, dest);
    }

    this.valid = true;
  }

  /** Java UnitGroup.updateRaycast (L160-185) — pull unreachable spots back. */
  updateRaycast(index: number, dest: Position): void {
    if (this.collisionLayer === layerFlying || this.originalPositions.length === 0 || this.positions.length === 0) return;

    // coordinates in world space
    const x = this.originalPositions[index * 2] + dest.x;
    const y = this.originalPositions[index * 2 + 1] + dest.y;

    // Java: ControlPathfinder.raycastFastAvoid(team, cost, dest → offset)
    const res = raycastSolid(World.toTile(dest.x), World.toTile(dest.y), World.toTile(x), World.toTile(y));

    // collision found, make the destination the point right before it
    if (res != null) {
      const v1 = new Vec2(res.x * Vars.tilesize - dest.x, res.y * Vars.tilesize - dest.y);
      setLength(v1, Math.max(v1.len() - Vars.tilesize - 4, 0));
      this.positions[index * 2] = v1.x;
      this.positions[index * 2 + 1] = v1.y;
    }
  }
}

// ---------------------------------------------------------------------------
// CommandAI (mindustry/ai/types/CommandAI.java)
// ---------------------------------------------------------------------------

/** Java CommandAI statics (L19-22). */
const maxCommandQueueSize = 50;
const avoidInterval = 10;
const transferStateNone = 0;
const transferStateLoad = 1;
const transferStateUnload = 2;

/** A queued command location: a Vec2 waypoint or a Teamc target (Java Position). */
export type CommandQueueEntry = Vec2 | Teamc;

/** Whether a queue entry is a Teamc (unit/building target) — Java `instanceof Teamc`. */
function isTeamcEntry(e: CommandQueueEntry): e is Teamc {
  return (e as Teamc).team !== undefined && typeof (e as Teamc).isValid === 'function';
}

/** arc Vec2.epsilonEquals(o, eps). */
function epsilonEquals(v: Vec2, ox: number, oy: number, eps: number): boolean {
  return Math.abs(v.x - ox) < eps && Math.abs(v.y - oy) < eps;
}

/** Java CommandAI — controller of player-commandable non-possessed units. */
export class CommandAI extends AIController {
  // Java public fields
  commandQueue: CommandQueueEntry[] = [];
  targetPos: Vec2 | null = null;
  attackTarget: Teamc | null = null;
  /** Group of units that were all commanded to reach the same point. */
  group: CommandGroup | null = null;
  groupIndex = 0;
  /** All encountered unreachable buildings of this AI (Building.pos() ints). */
  unreachableBuildings: number[] = [];
  /** ID of unit read as target (save/load; unused — ported for parity). */
  readAttackTarget = -1;

  // Java protected fields
  protected stopAtTarget = false;
  protected stopWhenInRange = false;
  protected lastTargetPos: Vec2 | null = null;
  protected blockingUnit = false;
  protected timeSpentBlocked = 0;
  protected payloadPickupCooldown = 0;
  protected transferState = transferStateNone;

  /** Current command this unit is following. */
  command: UnitCommandDef | null = null;
  /** Enabled stance names (Java: Bits over content.unitStances()). */
  stances = new Set<string>();
  /** Current controller instance based on command. */
  protected commandController: AIController | null = null;
  /** Last command type assigned (change detection). */
  protected lastCommand: UnitCommandDef | null = null;

  // -- command / stance API --------------------------------------------------

  /** Java CommandAI.currentCommand (L51-53). */
  currentCommand(): UnitCommandDef {
    return this.command ?? UnitCommands.move;
  }

  /**
   * Java CommandAI.command(UnitCommand) (L56-63): assign a command when the
   * unit type supports it; clears mine tile + build plans.
   */
  commandWith(command: UnitCommandDef | null): void {
    if (command != null && typeCommands(this.u.type).includes(command.name)) {
      // clear old state.
      this.u.mineTile = null;
      this.u.clearBuilding();
      this.command = command;
    }
  }

  /** Java CommandAI.hasStance (L66-68). */
  override hasStance(stance: unknown): boolean {
    const s = stance as UnitStanceDef | null | undefined;
    return s != null && this.stances.has(s.name);
  }

  /** Java CommandAI.setStance(stance, enabled) (L70-76). */
  setStanceEnabled(stance: UnitStanceDef, enabled: boolean): void {
    if (enabled) {
      this.setStance(stance);
    } else {
      this.disableStance(stance);
    }
  }

  /** Java CommandAI.setStance (L78-85). */
  setStance(stance: UnitStanceDef): void {
    // this happens when an older save reads the removed "stop" stance
    if (stance === UnitStances.stop) return;

    // Java: stances.andNot(stance.incompatibleStanceBits)
    for (const inc of stance.incompatibleStances) this.stances.delete(inc);
    // symmetric registration of ItemUnitStance ↔ mineAuto (UnitStance.init):
    // mineAuto's incompatible bits contain every item stance.
    if (stance === UnitStances.mineAuto) {
      for (const item of allItemStances()) this.stances.delete(item.name);
    }
    this.stances.add(stance.name);
    this.stanceChanged();
  }

  /** Java CommandAI.disableStance (L87-90). */
  disableStance(stance: UnitStanceDef): void {
    this.stances.delete(stance.name);
    this.stanceChanged();
  }

  /** Java CommandAI.stanceChanged (L92-96). */
  override stanceChanged(): void {
    if (this.commandController != null && !(this.commandController instanceof CommandAI)) {
      this.commandController.stanceChanged();
    }
  }

  /** Java CommandAI.init (L99-104). */
  override init(): void {
    if (this.command == null) {
      const type = this.u.type;
      const defaultName = type.defaultCommand;
      const commands = typeCommands(type);
      this.command = (defaultName == null && commands.length > 0
        ? unitCommandByName(commands[0])
        : (defaultName != null ? unitCommandByName(defaultName) : null));
      if (this.command == null) this.command = UnitCommands.move;
    }
  }

  /** Java CommandAI.isLogicControllable (L106-109). */
  isLogicControllable(): boolean {
    return !this.hasCommand();
  }

  /** Java CommandAI.isAttacking (L111-113). */
  isAttacking(): boolean {
    return this.target != null && this.u.within(this.target.x, this.target.y, this.u.range() + 10);
  }

  // -- main update -------------------------------------------------------------

  /** Java CommandAI.updateUnit (L116-171). */
  override updateUnit(): void {
    const unit = this.u;

    if (this.command === UnitCommands.mine && !this.hasStance(UnitStances.mineAuto) && !this.hasAnyItemStance()) {
      this.setStance(UnitStances.mineAuto);
    }

    // pursue the target if relevant
    if (this.hasStance(UnitStances.pursueTarget) && !this.hasStance(UnitStances.patrol) &&
      this.target != null && this.attackTarget == null && this.targetPos == null) {
      this.commandTargetAt(this.target, false);
    }

    // pursue the target for patrol, keeping the current position
    if (this.hasStance(UnitStances.patrol) && this.hasStance(UnitStances.pursueTarget) &&
      this.target != null && this.attackTarget == null) {
      // commanding a target overwrites targetPos, so add it to the queue
      if (this.targetPos != null) {
        this.commandQueue.push(this.targetPos.cpy());
      }
      this.commandTargetAt(this.target, false);
    }

    // remove invalid targets
    if (this.commandQueue.length > 0) {
      this.commandQueue = this.commandQueue.filter((e) => !(isTeamcEntry(e) && !e.isValid()));
    }

    // assign defaults
    if (this.command == null && typeCommands(unit.type).length > 0) {
      const name = unit.type.defaultCommand ?? typeCommands(unit.type)[0];
      this.command = unitCommandByName(name);
    }

    // update command controller based on index.
    const curCommand = this.command;
    if (this.lastCommand !== curCommand) {
      this.lastCommand = curCommand;
      this.commandController = curCommand == null ? null : (curCommand.controller ? curCommand.controller(unit) : null);
    }

    // use the command controller if it is provided, and bail out.
    if (this.commandController != null) {
      if (this.commandController.unit !== unit) this.commandController.setUnit(unit);
      this.commandController.updateUnit();
    } else {
      this.defaultBehavior();
      if (this.shouldBoost() && unit.type.canBoost) {
        // auto land when near target
        if ((this.attackTarget != null && unit.within(this.attackTarget.x, this.attackTarget.y, unit.range())) ||
          (this.hasStance(UnitStances.patrol) && this.target != null && unit.within(this.target.x, this.target.y, unit.range()))) {
          unit.updateBoosting(false);
        } else {
          unit.updateBoosting(true);
        }
      } else {
        // boosting control is not supported, so just don't.
        unit.updateBoosting(false);
      }
    }
  }

  /** Java CommandAI.shouldBoost (L173-175). */
  protected shouldBoost(): boolean {
    return this.hasStance(UnitStances.boost) || this.command === UnitCommands.enterPayload;
  }

  /** Java CommandAI.clearCommands (L177-181). */
  clearCommands(): void {
    this.commandQueue.length = 0;
    this.targetPos = null;
    this.attackTarget = null;
  }

  /** Whether any item mine stance is enabled (Java ItemUnitStance.all().contains). */
  protected hasAnyItemStance(): boolean {
    for (const item of allItemStances()) {
      if (this.stances.has(item.name)) return true;
    }
    return false;
  }

  /** Java CommandAI.tryPickupUnit (L183-188) — Payloadc units only (inert). */
  protected tryPickupUnit(): void {
    const pay = this.u as unknown as { canPickup?: (u: Unit) => boolean };
    if (typeof pay.canPickup !== 'function') return; // no Payloadc units (W10-B2)
    const unit = this.u;
    const target = Groups.unit.closest(unit.team, unit.x, unit.y, unit.type.hitSize * 2, (u) =>
      u.isAI() && u !== unit && u.isGrounded() && (pay.canPickup as (u: Unit) => boolean)(u) && u.within(unit.x, unit.y, u.hitSize + unit.hitSize));
    if (target != null) {
      // Java: Call.pickedUnitPayload(unit, target) — unit payloads (W10-B2)
      const picked = (target as unknown as { pickedUnitPayload?: (u: Unit, t: Unit) => void }).pickedUnitPayload;
      if (typeof picked === 'function') picked(unit, target);
    }
  }

  /** Java CommandAI.findMainTarget (L190-196). */
  override findMainTarget(x: number, y: number, range: number, air: boolean, ground: boolean): Teamc | null {
    if (!this.u.type.autoFindTarget && !this.hasStance(UnitStances.patrol) &&
      !(this.targetPos == null || this.nearAttackTarget(this.u.x, this.u.y, this.u.range()))) {
      return null;
    }
    return super.findMainTarget(x, y, range, air, ground);
  }

  /** Java CommandAI.defaultBehavior (L198-410). */
  protected defaultBehavior(): void {
    const unit = this.u;

    // -- payload command handling (Java L200-239) — no Payloadc units yet --
    if (this.isPayloadUnit()) {
      this.payloadPickupCooldown -= Time.delta;
      // auto-drop everything (unloadPayloadCommand)
      if (this.command === UnitCommands.unloadPayload && this.hasPayload()) {
        this.dropPayload();
      }
      // try to pick up what's under it (loadUnitsCommand)
      if (this.command === UnitCommands.loadUnits) {
        this.tryPickupUnit();
      }
      // try to pick up a block (loadBlocksCommand)
      if (this.command === UnitCommands.loadBlocks && (this.targetPos == null || unit.within(this.targetPos.x, this.targetPos.y, 1))) {
        const build = world.buildWorld(unit.x, unit.y);
        if (build != null && state.teams.canInteract(unit.team, build.team)) {
          // payloads on units are W10-B2 follow-up; blocks with payloads
          // exist but no unit can carry them yet.
        }
      }
    }

    // enter payload command (Java L230-239) — requires an acceptPayload building
    if (this.command === UnitCommands.enterPayload && unit.type.allowedInPayloads) {
      const buildOn = world.buildWorld(unit.x, unit.y);
      if (buildOn != null && (this.targetPos == null || world.buildWorld(this.targetPos.x, this.targetPos.y) === buildOn)) {
        const accept = (buildOn as unknown as { acceptPayload?: (b: unknown, p: unknown) => boolean }).acceptPayload;
        if (buildOn.team === unit.team && typeof accept === 'function' &&
          accept.call(buildOn, buildOn, { unit })) {
          const entered = (unit as unknown as { unitEnteredPayload?: (u: Unit, b: unknown) => void }).unitEnteredPayload;
          if (typeof entered === 'function') entered(unit, buildOn);
          return; // no use updating after this, the unit is gone!
        }
      }
    }

    this.updateVisuals();
    this.updateTargeting();

    if (this.attackTarget != null && this.invalid(this.attackTarget)) {
      this.attackTarget = null;
      this.targetPos = null;
    }

    // move on to the next target
    if (this.attackTarget == null && this.targetPos == null) {
      this.finishPath();
    }

    const ramming = this.hasStance(UnitStances.ram);

    if (this.attackTarget != null) {
      if (this.targetPos == null) {
        this.targetPos = new Vec2();
        this.lastTargetPos = this.targetPos;
      }
      this.targetPos.set(this.attackTarget.x, this.attackTarget.y);

      // Java L263-268: ground units target the closest solid-free EDGE tile of
      // a solid target building (unless legged or ramming)
      const build = !isUnitTarget(this.attackTarget) ? this.attackTarget : null;
      if (unit.isGrounded() && build != null && build.tile != null && build.tile.solid() &&
        !unit.type.allowLegStep && !ramming) {
        const best = build.findClosestEdge(unit, (t) => t.solid());
        if (best != null) {
          this.targetPos.set(best.worldx(), best.worldy());
        }
      }
    }

    let alwaysArrive = false;

    const engageRange = unit.type.range - 10;
    const withinAttackRange = this.attackTarget != null &&
      unit.within(this.attackTarget.x, this.attackTarget.y, engageRange) && !ramming;

    if (this.targetPos != null) {
      let move = true;
      let isFinalPoint = this.commandQueue.length === 0;
      const vecOut = new Vec2(this.targetPos.x, this.targetPos.y);
      const vecMovePos = new Vec2(this.targetPos.x, this.targetPos.y);

      // the enter payload command requires an exact position
      if (this.group != null && this.group.valid && this.groupIndex < this.group.units.length &&
        this.command !== UnitCommands.enterPayload) {
        vecMovePos.add(this.group.positions[this.groupIndex * 2], this.group.positions[this.groupIndex * 2 + 1]);
      }

      const targetBuild = world.buildWorld(this.targetPos.x, this.targetPos.y);

      if (
        (this.hasStance(UnitStances.patrol) && !this.hasStance(UnitStances.pursueTarget) &&
          this.target != null && unit.within(this.target.x, this.target.y, unit.type.range - 2) && !unit.type.circleTarget) ||
        // Java operator precedence: (enterPayload && within4) || (targetBuild != null && ...)
        // — the building-stop clause applies to EVERY command whose position
        // sits on a building (units stop at 0.9× half-size of it).
        (this.command === UnitCommands.enterPayload && unit.within(this.targetPos.x, this.targetPos.y, 4)) ||
        (targetBuild != null && !unit.type.circleTarget &&
          unit.within(targetBuild.x, targetBuild.y, targetBuild.block!.size * Vars.tilesize / 2 * 0.9)) ||
        (this.command === UnitCommands.loopPayload && unit.within(vecMovePos.x, vecMovePos.y, 10))
      ) {
        move = false;
      }

      if (unit.isGrounded() && !ramming) {
        // Java L297-310: stop-for-blocking-ally check every avoidInterval.
        // Java Units.nearbyCheck(x, y, w, h) is a rect query; the port's
        // nearby(team, x, y, size) is the same square (centered, full width).
        if (this.timer.get2(AIController.timerTarget3, avoidInterval)) {
          const dx = Angles2.trnsx(unit.rotation, unit.hitSize / 2);
          const dy = Angles2.trnsy(unit.rotation, unit.hitSize / 2);
          const max = unit.hitSize / 2;
          const radius = Math.max(7, max);
          const margin = 4;
          const tileX = World.toTile(unit.x), tileY = World.toTile(unit.y);
          const targetPos = this.targetPos!;
          this.blockingUnit = false;
          Groups.unit.nearby(unit.team, unit.x + dx, unit.y + dy, radius, (u) => {
            if (this.blockingUnit || u === unit) return;
            const ai = getUnitAI(u);
            if (!(ai instanceof CommandAI) || ai.targetPos == null) return;
            // Java: u.within(unit, u.hitSize/2 + unit.hitSize/2 + margin)
            if (!u.within(unit.x, unit.y, u.hitSize / 2 + unit.hitSize / 2 + margin)) return;
            // stop for another unit only if it's closer to the target
            // (Java: ai.targetPos.equals(targetPos) — exact Vec2 equality)
            if (!(ai.targetPos.x === targetPos.x && ai.targetPos.y === targetPos.y &&
              Angles2.dist2(u.x, u.y, targetPos.x, targetPos.y) < Angles2.dist2(unit.x, unit.y, targetPos.x, targetPos.y))) return;
            // don't stop if they're facing the same way
            if (Angles2.withinAngle(unit.rotation, u.rotation, 15)) return;
            // must be near an obstacle, stopping in open ground is pointless
            if (!isNearObstacle(unit, tileX, tileY, World.toTile(u.x), World.toTile(u.y))) return;
            this.blockingUnit = true;
          });
        }

        const maxBlockTime = 60 * 5;

        if (this.blockingUnit) {
          this.timeSpentBlocked += Time.delta;
          if (this.timeSpentBlocked >= maxBlockTime * 2) {
            this.timeSpentBlocked = 0;
          }
        } else {
          this.timeSpentBlocked = 0;
        }

        // Java L328-342: controlPath.getPathPosition — per-unit A* NOT ported;
        // move straight toward the (formation-adjusted) destination.
        if (withinAttackRange) {
          move = true;
          vecOut.set(vecMovePos.x, vecMovePos.y);
        } else {
          vecOut.set(vecMovePos.x, vecMovePos.y);
          // `unreachable` never fires without the control pathfinder; the
          // naval anti-wiggle check needs result.next — dropped (deviation).
        }

        // rare case where unit must be perfectly aligned (1-tile gaps)
        alwaysArrive = epsilonEquals(vecOut, World.toTile(unit.x) * Vars.tilesize, World.toTile(unit.y) * Vars.tilesize, Mathf.epsilon);
        // final point when the returned coordinate equals the input
        isFinalPoint = isFinalPoint && epsilonEquals(vecMovePos, vecOut.x, vecOut.y, 4.1);

        // unreachable-building recording requires the pathfinder — inert.
      } else {
        vecOut.set(vecMovePos.x, vecMovePos.y);
      }

      if (this.command === UnitCommands.loopPayload) {
        alwaysArrive = true;
      }

      if (move) {
        if (unit.type.circleTarget && this.attackTarget != null) {
          this.target = this.attackTarget;
          this.circleAttack(unit.type.circleTargetRadius);
        } else {
          this.moveToFull(vecOut,
            withinAttackRange ? engageRange :
              unit.isGrounded() ? 0 :
                this.attackTarget != null && !ramming ? engageRange : 0,
            unit.isFlying() ? 40 : 100, false, null, isFinalPoint || alwaysArrive);
        }
      }

      // if stopAtTarget is set, stop trying to move to the target once it is
      // reached - used for defending
      if (this.attackTarget != null && this.stopAtTarget &&
        unit.within(this.attackTarget.x, this.attackTarget.y, engageRange - 1)) {
        this.attackTarget = null;
      }

      if (unit.isFlying() && move && !(unit.type.circleTarget && !unit.type.omniMovement) &&
        (this.attackTarget == null || !unit.within(this.attackTarget.x, this.attackTarget.y, unit.type.range))) {
        unit.lookAtPos(vecMovePos.x, vecMovePos.y);
      } else {
        this.faceTarget();
      }

      // reached destination, end pathfinding
      if (this.attackTarget == null && (
        unit.within(vecMovePos.x, vecMovePos.y, this.currentCommand().exactArrival && this.commandQueue.length === 0
          ? 1
          : Math.max(5, unit.hitSize / 2)) ||
        // for circling units, it doesn't need to reach the exact waypoint.
        (!unit.type.omniMovement && unit.type.flying && !unit.type.rotateMoveFirst &&
          !this.currentCommand().exactArrival &&
          Angles2.angleDist(unit.angleTo(vecMovePos.x, vecMovePos.y), unit.rotation) > 60 &&
          unit.within(vecMovePos.x, vecMovePos.y,
            Math.min(50, 360 / unit.type.rotateSpeed * unit.type.speed / (Math.PI * 2))))
      )) {
        this.finishPath();
      }

      if (this.stopWhenInRange && this.targetPos != null && unit.within(vecMovePos.x, vecMovePos.y, engageRange * 0.9)) {
        this.finishPath();
        this.stopWhenInRange = false;
      }
    } else if (this.target != null) {
      if (unit.type.circleTarget && this.shouldFire()) {
        this.circleAttack(unit.type.circleTargetRadius);
      } else {
        this.faceTarget();
      }
    }
  }

  /** Java CommandAI.finishPath (L412-486). */
  protected finishPath(): void {
    // the enter payload command never finishes until they are actually accepted
    if (this.command === UnitCommands.enterPayload && this.commandQueue.length === 0 && this.targetPos != null) {
      const build = world.buildWorld(this.targetPos.x, this.targetPos.y);
      if (build != null && (build.block as unknown as { acceptsUnitPayloads?: boolean }).acceptsUnitPayloads === true) {
        return;
      }
    }

    // loopPayload transfer cycle (Java L418-458) — Payloadc units only
    if (this.command === UnitCommands.loopPayload && this.isPayloadUnit()) {
      if (this.transferState === transferStateNone) {
        this.transferState = this.hasPayload() ? transferStateUnload : transferStateLoad;
      }

      if (this.payloadPickupCooldown > 0) return;

      if (this.transferState === transferStateUnload) {
        // drop until there's a failure
        let prev = -1;
        while (this.hasPayload() && prev !== this.payloadCount()) {
          prev = this.payloadCount();
          this.dropPayload();
        }
        if (this.hasPayload()) return;
        this.payloadPickupCooldown = 60;
      } else if (this.transferState === transferStateLoad) {
        // pick up units until there's a failure
        let prev = -1;
        while (prev !== this.payloadCount()) {
          prev = this.payloadCount();
          this.tryPickupUnit();
        }
        if (!this.hasPayload()) return;
        this.payloadPickupCooldown = 60;
      }

      // it will never finish
      if (this.commandQueue.length === 0) {
        return;
      }
    }

    this.transferState = transferStateNone;

    const prev = this.targetPos;
    this.targetPos = null;

    if (this.commandQueue.length > 0) {
      const next = this.commandQueue.shift()!;
      if (isTeamcEntry(next)) {
        this.commandTargetAt(next, this.stopAtTarget);
      } else {
        this.commandPosition(next.cpy(), false);
      }

      if (prev != null && (this.hasStance(UnitStances.patrol) || this.command === UnitCommands.loopPayload)) {
        this.commandQueue.push(prev.cpy());
      }

      // make sure spot in formation is reachable
      if (this.group != null) {
        this.group.updateRaycast(this.groupIndex, isTeamcEntry(next) ? { x: next.x, y: next.y } : next);
      }
    } else {
      if (this.group != null) {
        this.group = null;
      }
    }
  }

  /** Java CommandAI.removed (L488-491) — clearUnitAI (ai/index.ts) drops the
   * controller wholesale; queue cleanup happens with it. Kept for parity. */
  removed(_unit: Unit): void {
    this.clearCommands();
  }

  /** Java CommandAI.commandQueue(Position) (L493-503). */
  commandQueuePush(location: CommandQueueEntry): void {
    if (this.targetPos == null && this.attackTarget == null) {
      if (isTeamcEntry(location)) {
        this.commandTargetAt(location, this.stopAtTarget);
      } else {
        this.commandPosition(location.cpy(), false);
      }
    } else if (this.commandQueue.length < maxCommandQueueSize && !this.commandQueue.includes(location)) {
      this.commandQueue.push(location);
    }
  }

  /** Java CommandAI.afterRead (L505-511) — save/load re-link (port: no-op). */
  afterRead(_unit: Unit): void {
    // the port does not serialize controller state (see report); kept 1:1.
  }

  /** Java CommandAI.shouldFire (L513-516). */
  override shouldFire(): boolean {
    return !this.hasStance(UnitStances.holdFire);
  }

  /**
   * Java CommandAI.hit (L518-527): AI teams counter-attack the shooter.
   * Hook: called from the bullet-hit path (see report for the damage.ts diff).
   */
  hit(bullet: Bullet): void {
    const unit = this.u;
    const owner = bullet.owner as unknown as (Teamc & { originX?: number }) | null | undefined;
    // Java: !(bullet.owner instanceof Bullet) && bullet.owner instanceof Teamc —
    // bullets (chain owners) are excluded; the port's Bullet is the only owner
    // type with an `originX` field.
    const isBullet = owner != null && owner.originX !== undefined;
    if (unit.team.isAI() && owner != null && !isBullet && owner.team !== unit.team &&
      this.attackTarget == null &&
      !(isUnitTarget(owner) && !owner.checkTarget(unit.type.targetAir, unit.type.targetGround)) &&
      this.timer.get2(AIController.timerTarget4, 60 * 10)) {
      this.commandTargetAt(owner, true);
    }
  }

  /** Java CommandAI.keepState (L530-532). */
  keepState(): boolean {
    return true;
  }

  /** Java CommandAI.findTarget (L535-537). */
  override findTarget(x: number, y: number, range: number, air: boolean, ground: boolean): Teamc | null {
    if (!this.nearAttackTarget(x, y, range)) {
      return super.findTarget(x, y, range, air, ground);
    }
    return isHittable(this.attackTarget, air, ground) ? this.attackTarget : null;
  }

  /** Java CommandAI.nearAttackTarget (L539-541). */
  nearAttackTarget(x: number, y: number, range: number): boolean {
    return this.attackTarget != null &&
      this.attackTarget.team != null &&
      Angles2.within(this.attackTarget.x, this.attackTarget.y, x, y, range + 3 + targetHitSize(this.attackTarget) / 2);
  }

  /** Java CommandAI.retarget (L543-547) — faster with an explicit target. */
  override retarget(): boolean {
    return this.timer.get2(AIController.timerTarget, this.attackTarget != null ? 10 : 20);
  }

  /** Java CommandAI.hasCommand (L549-551). */
  hasCommand(): boolean {
    return this.targetPos != null;
  }

  /** Java CommandAI.setupLastPos (L553-555). */
  setupLastPos(): void {
    this.lastTargetPos = this.targetPos;
  }

  /** Java CommandAI.commandPosition(Vec2) (L557-565) — forwards to sub-controller. */
  commandPositionTo(pos: Vec2 | null): void {
    if (pos == null) return;
    this.commandPosition(pos.cpy(), false);
    if (this.commandController != null) {
      this.commandController.commandPosition(pos);
    }
  }

  /**
   * Java CommandAI.commandPosition(Vec2, boolean) (L567-580). The second
   * parameter is optional (the 1-arg Java overload passes false).
   */
  override commandPosition(pos: Vec2 | null, stopWhenInRange = false): void {
    if (pos == null) return;

    // this is an allocation, but it's relatively rarely called anyway, and
    // outside mutations must be prevented
    this.targetPos = pos.cpy();
    this.lastTargetPos = this.targetPos;
    if (this.command != null && this.command.snapToBuilding) {
      const build = world.buildWorld(this.targetPos.x, this.targetPos.y);
      if (build != null && build.team === this.u.team) {
        this.targetPos.set(build.x, build.y);
      }
    }
    this.attackTarget = null;
    this.stopWhenInRange = stopWhenInRange;
  }

  /** Java CommandAI.commandTarget(Teamc) (L582-588) — forwards to sub-controller. */
  commandTargetTo(moveTo: Teamc | null): void {
    this.commandTargetAt(moveTo, false);
    if (this.commandController != null) {
      this.commandController.commandTarget(moveTo);
    }
  }

  /**
   * Java CommandAI.commandTarget(Teamc, boolean) (L590-594). The second
   * parameter is optional (the 1-arg Java overload passes false).
   */
  commandTargetAt(moveTo: Teamc | null, stopAtTarget = false): void {
    this.attackTarget = moveTo;
    this.stopAtTarget = stopAtTarget;
  }

  // -- payload-unit duck-typing (Payloadc — W10-B2 follow-up) ------------------

  protected isPayloadUnit(): boolean {
    return typeof (this.u as unknown as { hasPayload?: unknown }).hasPayload === 'function';
  }

  protected hasPayload(): boolean {
    const p = this.u as unknown as { hasPayload?: () => boolean };
    return typeof p.hasPayload === 'function' && p.hasPayload();
  }

  protected payloadCount(): number {
    const p = this.u as unknown as { payloads?: { size: number } | null };
    return p.payloads != null ? p.payloads.size : 0;
  }

  protected dropPayload(): void {
    const p = this.u as unknown as { dropPayload?: (x: number, y: number) => void };
    if (typeof p.dropPayload === 'function') p.dropPayload(this.u.x, this.u.y);
  }
}

/** Java Units.isHittable (Units.java L138-140). */
export function isHittable(target: Teamc | null, air: boolean, ground: boolean): boolean {
  if (target == null) return false;
  if (isUnitTarget(target)) return target.checkTarget(air, ground);
  return ground;
}

/**
 * Java ControlPathfinder.isNearObstacle (ControlPathfinder.java L1086-1088):
 * `raycast(team.id, unit.type.pathCost, x1, y1, x2, y2)` — a tile raycast on
 * the control path grid. Approximated with a solid-tile Bresenham raycast.
 */
function isNearObstacle(unit: Unit, x1: number, y1: number, x2: number, y2: number): boolean {
  return raycastSolid(x1, y1, x2, y2) != null;
}
