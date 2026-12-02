/**
 * defender-ai.ts — port of mindustry/ai/types/DefenderAI.java (v159.7
 * @ c9686eb5). Used by `oct` (Serpulo support unit): orbits and defends the
 * highest-health ally (or the core).
 */
import { state } from '@/game/mindustry/core/state';
import { Angles2 } from '@/game/mindustry/entities/groups';
import { AIController, type Teamc, closestScored, targetHitSize } from '@/game/mindustry/ai/aicontroller';

/** Java DefenderAI. */
export class DefenderAI extends AIController {

  // Java: DefenderAI.updateMovement
  updateMovement(): void {
    this.unloadPayloads();

    if (this.target != null) {
      // Java: moveTo(target, (Sized s ? s.hitSize()/2f*1.1f : 0f) + unit.hitSize/2f + 15f, 50f)
      this.moveToSmooth(this.target, targetHitSize(this.target) / 2 * 1.1 + this.u.hitSize / 2 + 15, 50);
      this.u.lookAtPos(this.target.x, this.target.y);
    }
  }

  // Java: DefenderAI.updateTargeting
  updateTargeting(): void {
    if (this.retarget()) this.target = this.findTarget(this.u.x, this.u.y, this.u.range(), true, true);
  }

  // Java: DefenderAI.findTarget — sort by max health and closer target
  findTarget(x: number, y: number, range: number, _air: boolean, _ground: boolean): Teamc | null {
    const unit = this.u;

    const result = closestScored(unit.team, x, y, Math.max(range, 400),
      (u) => !u.dead && u.type !== unit.type && u.targetable(unit.team) && u.type.playerControllable,
      // Java: (u, tx, ty) -> -u.maxHealth + Mathf.dst2(u.x, u.y, tx, ty) / 6400f
      (u, tx, ty) => -u.maxHealth + Angles2.dist2(u.x, u.y, tx, ty) / 6400,
    );
    if (result != null) return result;

    // return core if found
    const core = unit.closestCore();
    if (core != null) return core;

    // for enemies, target the enemy core
    if (state.rules.waves && unit.team === state.rules.waveTeam) {
      return unit.closestEnemyCore();
    }

    return null;
  }
}
