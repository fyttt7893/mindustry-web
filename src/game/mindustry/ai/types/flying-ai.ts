/**
 * flying-ai.ts — port of mindustry/ai/types/FlyingAI.java (v159.7 @ c9686eb5).
 * Default controller of flying wave units: orbit/approach the main target and
 * return to the spawn zone when idle (wave team only).
 *
 * WEB-PORT NOTES:
 *  - Java targetFlag flags come from BlockFlag enum lookups; the port's
 *    UnitType.targetFlags stores BlockFlagName STRINGS, so this class resolves
 *    them through the BlockFlag enum object (unknown names are skipped).
 *  - rand.random(len-1) is arc Rand.random(int) = nextInt(len) — the port Rand
 *    expresses that as nextIntBound(len).
 */
import { Rand } from '@/game/arc/util/math';
import { state } from '@/game/mindustry/core/state';
import { BlockFlag } from '@/game/mindustry/world/block';
import { Angles2 } from '@/game/mindustry/entities/groups';
import { AIController, type Teamc } from '@/game/mindustry/ai/aicontroller';

// Java: final static Rand rand = new Rand();
const rand = new Rand();

/** Java FlyingAI.randomTargets — flag order matters (core first). */
const randomTargets: BlockFlag[] = [
  BlockFlag.core, BlockFlag.storage, BlockFlag.generator, BlockFlag.launchPad,
  BlockFlag.factory, BlockFlag.repair, BlockFlag.battery, BlockFlag.reactor,
  BlockFlag.drill,
];

/** Resolves a BlockFlagName string to a BlockFlag (null when unknown). */
export function flagByName(name: string | null): BlockFlag | null {
  if (name == null) return null;
  return (BlockFlag as unknown as Record<string, BlockFlag | undefined>)[name] ?? null;
}

/** Java FlyingAI. */
export class FlyingAI extends AIController {

  // Java: FlyingAI.updateMovement
  updateMovement(): void {
    this.unloadPayloads();

    if (this.target != null && this.u.hasWeapons()) {
      if (this.u.type.circleTarget) {
        this.circleAttack(this.u.type.circleTargetRadius);
      } else {
        this.moveTo(this.target, this.u.type.range * 0.8);
        this.u.lookAtPos(this.target.x, this.target.y);
      }
    }

    if (this.target == null && state.rules.waves && this.u.team === state.rules.defaultTeam) {
      // Java: moveTo(getClosestSpawner(), state.rules.dropZoneRadius + 130f)
      this.moveTo(this.getClosestSpawner(), state.rules.dropZoneRadius + 130);
    }
  }

  // Java: FlyingAI.findTarget
  findTarget(x: number, y: number, range: number, air: boolean, ground: boolean): Teamc | null {
    const result = this.findMainTarget(x, y, range, air, ground);

    // if the main target is in range, use it, otherwise target whatever is closest
    return this.checkTarget(result, x, y, range) ? this.targetAt(x, y, range, air, ground) : result;
  }

  // Java: FlyingAI.findMainTarget
  findMainTarget(x: number, y: number, range: number, air: boolean, ground: boolean): Teamc | null {
    const core = this.targetFlag(x, y, BlockFlag.core, true);

    if (core != null && Angles2.within(x, y, core.x, core.y, range)) { // Mathf.within
      return core;
    }

    if (state.rules.randomWaveAI) {
      // when there are no waves, it's just random based on the unit
      // Java: rand.setSeed(unit.type.id + (state.rules.waves ? state.wave : unit.id))
      rand.setSeed(BigInt(this.u.type.id + (state.rules.waves ? state.wave : this.u.id)));

      // try a few random flags first
      for (let attempt = 0; attempt < 5; attempt++) {
        // Java: randomTargets[rand.random(randomTargets.length - 1)] — arc
        // Rand.random(int max) is INCLUSIVE = nextInt(len)
        const result = this.targetFlagActive(x, y, randomTargets[rand.nextIntBound(randomTargets.length)], true);
        if (result != null) return result;
      }
      // try the closest target
      const result = this.targetAt(x, y, range, air, ground);
      if (result != null) return result;
    } else {
      for (const flagName of this.u.type.targetFlags) {
        if (flagName == null) {
          const result = this.targetAt(x, y, range, air, ground);
          if (result != null) return result;
        } else if (ground) {
          const flag = flagByName(flagName);
          if (flag == null) continue; // unknown flag name (not in BlockFlag enum)
          const result = this.targetFlagActive(x, y, flag, true);
          if (result != null) return result;
        }
      }
    }

    return core;
  }
}
