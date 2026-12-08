/**
 * flying-follow-ai.ts — port of mindustry/ai/types/FlyingFollowAI.java
 * (v159.7 @ c9686eb5). Wave-support-flyer AI (quell / disrupt): follows the
 * toughest nearby ally in a loose formation ring, engaging targets itself
 * when nothing is followed or the target is close.
 *
 * WEB-PORT NOTES:
 *  - Java checks `u.controller() instanceof FlyingFollowAI` to avoid following
 *    other followers; the port looks the controller up in the ai/index.ts
 *    registry (getUnitAI).
 *  - unit.wobble() (visual) is not ported — see AIController.updateVisuals.
 */
import { state } from '@/game/mindustry/core/state';
import { Angles2 } from '@/game/mindustry/entities/groups';
import { AIController, type Teamc, closestScored, targetHitSize } from '@/game/mindustry/ai/aicontroller';
import { FlyingAI } from '@/game/mindustry/ai/types/flying-ai';
import { getUnitAI } from '@/game/mindustry/ai';

/** Java FlyingFollowAI — "AI/wave team only! Used for wave support flyers". */
export class FlyingFollowAI extends FlyingAI {
  /** Java: public Teamc following. */
  following: Teamc | null = null;

  // Java: FlyingFollowAI.updateMovement
  updateMovement(): void {
    this.unloadPayloads();

    if (this.following != null) {
      // Java: moveTo(following, (Sized ? hitSize()/2*1.1 : 0) + unit.hitSize/2 + 15, 50)
      this.moveToSmooth(this.following, targetHitSize(this.following) / 2 * 1.1 + this.u.hitSize / 2 + 15, 50);
    } else if (this.target != null && this.u.hasWeapons()) {
      this.moveTo(this.target, 80);
    }

    if (this.shouldFaceTarget()) {
      this.u.lookAtPos(this.target!.x, this.target!.y);
    } else if (this.following != null) {
      this.u.lookAtPos(this.following.x, this.following.y);
    }

    if (this.timer.get2(AIController.timerTarget3, 30)) {
      this.following = closestScored(this.u.team, this.u.x, this.u.y, Math.max(this.u.type.range, 400),
        (u) => !u.dead && !(getUnitAI(u) instanceof FlyingFollowAI) && u.type !== this.u.type,
        // Java: (u, tx, ty) -> -u.maxHealth + Mathf.dst2(u.x, u.y, tx, ty) / 6400f
        (u, tx, ty) => -u.maxHealth + Angles2.dist2(u.x, u.y, tx, ty) / 6400,
      );
    }
  }

  // Java: FlyingFollowAI.shouldFaceTarget
  shouldFaceTarget(): boolean {
    return this.target != null && (this.following == null || this.u.within(this.target.x, this.target.y, this.u.range()));
  }

  // Java: FlyingFollowAI.updateVisuals
  updateVisuals(): void {
    if (this.u.isFlying()) {
      // Java: if(unit.type.wobble) unit.wobble(); — not ported (visual)

      if (!this.shouldFaceTarget()) {
        // Java: unit.lookAt(unit.prefRotation()) — port convention: velocity
        // heading for flying units (see aicontroller.updateVisuals).
        if (this.u.vel.len() > 0.01) this.u.lookAt(this.u.vel.angle());
      }
    }
  }

  // Java: FlyingFollowAI.fallback (renamed fallbackController — see aicontroller.ts)
  fallbackController(): AIController | null {
    return new FlyingAI();
  }

  // Java: FlyingFollowAI.useFallback — "only AI teams use this controller"
  useFallback(): boolean {
    return state.rules.pvp || state.rules.waveTeam !== this.u.team;
  }
}
