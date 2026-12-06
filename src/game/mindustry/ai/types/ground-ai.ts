/**
 * ground-ai.ts — port of mindustry/ai/types/GroundAI.java (v159.7 @ c9686eb5).
 * Default controller of ground units: pathfind to the enemy core, engage it
 * when in range, and un-jam stuck clumps of GroundAI units.
 *
 * WEB-PORT NOTES:
 *  - Java Vars.unitCollisionRadiusScale (0.6, Vars.java L121) is not in the
 *    port's Vars — kept as a local constant here.
 *  - Java pushes stuck state into OTHER GroundAI controllers via
 *    Units.nearby + `other.controller() instanceof GroundAI`; the port has no
 *    controller objects on units, so the stuck-state transfer looks the AI
 *    state up in the ai/index.ts registry (getUnitAI) — units without a
 *    registered GroundAI are skipped, matching the instanceof filter.
 *  - pathfind avoidance ids (PhysicsProcess) are not ported; the third
 *    pathfind() argument only gates that in Java, so it is dropped.
 */
import { Time } from '@/game/arc/util/time';
import { Mathf } from '@/game/arc/util/math';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { Groups } from '@/game/mindustry/entities/groups';
import { fieldCore } from '@/game/mindustry/ai/pathfinder';
import { AIController } from '@/game/mindustry/ai/aicontroller';
import { getUnitAI } from '@/game/mindustry/ai';

// Java: static final float stuckRange = tilesize * 1.5f;
const stuckRange = Vars.tilesize * 1.5;

// Java Vars.unitCollisionRadiusScale (Vars.java L121).
const unitCollisionRadiusScale = 0.6;

/** Java GroundAI. */
export class GroundAI extends AIController {
  stuckTime = 0;
  stuckX = -999;
  stuckY = -999;

  // Java: GroundAI.updateMovement
  updateMovement(): void {
    const unit = this.u;

    // if it hasn't moved the stuck range in twice the time it should have taken, it's stuck
    const stuckThreshold = Math.max(1, stuckRange * 2 / unit.type.speed);

    const core = unit.closestEnemyCore();
    let moved = false;

    if (core != null && unit.within(core.x, core.y, unit.range() / 1.3 + core.block!.size * Vars.tilesize / 2)) {
      this.target = core;
      for (const mount of unit.mounts) {
        if (mount.weapon.controllable && mount.weapon.bullet.collidesGround) {
          mount.target = core;
        }
      }
    }

    if (core == null || !unit.within(core.x, core.y, unit.type.range * 0.5)) {
      let move = true;

      if (state.rules.waves && unit.team === state.rules.defaultTeam) {
        const spawner = this.getClosestSpawner();
        if (spawner != null && unit.within(spawner.worldx(), spawner.worldy(), state.rules.dropZoneRadius + 120)) move = false;
        if (spawner == null && core == null) move = false;
      }

      // no reason to move if there's nothing there
      if (core == null && (!state.rules.waves || this.getClosestSpawner() == null)) {
        move = false;
      }

      moved = move;

      if (move) this.pathfind(fieldCore, true); // avoidance not ported
    }

    if (unit.type.canBoost && unit.elevation > 0.001 && !this.onSolid()) {
      unit.elevation = Mathf.approachDelta(unit.elevation, 0, unit.type.descentSpeed);
    }

    this.faceTarget();

    if (moved) {
      if (unit.within(this.stuckX, this.stuckY, stuckRange)) {
        this.stuckTime += Time.delta;
        if (this.stuckTime - Time.delta < stuckThreshold && this.stuckTime >= stuckThreshold) {
          // Java: radius = unit.hitSize * unitCollisionRadiusScale * 2f; push
          // stuck state onto nearby GroundAI units (anti-jam).
          const radius = unit.hitSize * unitCollisionRadiusScale * 2;
          Groups.unit.nearby(unit.team, unit.x, unit.y, radius, (other) => {
            if (other === unit) return;
            const ai = getUnitAI(other);
            if (ai instanceof GroundAI && other.within(unit.x, unit.y, radius + other.hitSize * unitCollisionRadiusScale)) {
              ai.stuckX = other.x;
              ai.stuckY = other.y;
              ai.stuckTime = Math.max(1, stuckRange * 2 / other.type.speed) + 1;
            }
          });
        }
      } else {
        this.stuckX = unit.x;
        this.stuckY = unit.y;
        this.stuckTime = 0;
      }
    } else {
      this.stuckTime = 0;
    }
  }
}
