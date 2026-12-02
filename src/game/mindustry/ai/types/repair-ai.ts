/**
 * repair-ai.ts — port of mindustry/ai/types/RepairAI.java (v159.7 @ c9686eb5).
 * Repair-unit controller (e.g. mender-type units, UnitCommand.repair):
 * finds damaged allied buildings, orbits/flies to them and heals with its
 * weapons; retreats to the core when threatened while idle.
 *
 * WEB-PORT NOTES:
 *  - Java `target instanceof ConstructBuild` (construct ghosts) is detected via
 *    the port's ConstructBlockDef block class ('build1'...'build16').
 *  - hasStance(UnitStance.holdPosition) requires CommandAI (batch 2) — always
 *    false here, matching the AIController default.
 */
import { Time } from '@/game/arc/util/time';
import { AIController, type Teamc, findDamagedTile, isUnitTarget } from '@/game/mindustry/ai/aicontroller';
import type { Building } from '@/game/mindustry/world/building';
import { ConstructBlockDef } from '@/game/mindustry/content/blocks-def';

/** Java RepairAI statics (L13). */
export const repairRetreatDst = 160;
export const repairFleeRange = 310;
export const repairRetreatDelay = Time.toSeconds * 3; // 180

/** Java RepairAI. */
export class RepairAI extends AIController {
  // Java: @Nullable Teamc avoid
  avoid: Teamc | null = null;
  retreatTimer = 0;
  damagedTarget: Building | null = null;

  // Java: RepairAI.updateMovement
  updateMovement(): void {
    const unit = this.u;
    const targetIsBuilding = this.target != null && !isUnitTarget(this.target);

    if (targetIsBuilding) {
      const t = this.target as Building;
      let shoot = false;

      if (unit.within(t.x, t.y, unit.type.range)) {
        unit.aim(t.x, t.y);
        shoot = true;
      }

      unit.controlWeapons(shoot, shoot); // Java controlWeapons(shoot)
    } else if (this.target == null) {
      unit.controlWeapons(false, false); // Java controlWeapons(false)
    }

    const hold = this.hasStance('holdPosition'); // CommandAI not ported

    if (targetIsBuilding && (this.target as Building).team === unit.team) {
      const t = this.target as Building;
      if (!hold) {
        if (unit.type.circleTarget) {
          this.circleAttack(unit.type.circleTargetRadius);
        } else if (!unit.within(t.x, t.y, unit.type.range * 0.65)) {
          // Java: moveTo(target, unit.type.range * 0.65f)
          this.moveTo(t, unit.type.range * 0.65);
        }
      }

      if (!unit.type.circleTarget) {
        unit.lookAtPos(t.x, t.y);
      }
    }

    // not repairing
    if (!targetIsBuilding && !hold) {
      if (this.timer.get2(AIController.timerTarget4, 40)) {
        // Java: avoid = target(unit.x, unit.y, fleeRange, true, true)
        this.avoid = this.targetAt(unit.x, unit.y, repairFleeRange, true, true);
      }

      this.retreatTimer += Time.delta;
      if (this.retreatTimer >= repairRetreatDelay) {
        // fly away from enemy when not doing anything
        if (this.avoid != null) {
          const core = unit.closestCore();
          if (core != null && !unit.within(core.x, core.y, repairRetreatDst)) {
            // Java: moveTo(core, retreatDst)
            this.moveTo(core, repairRetreatDst);
          }
        }
      }
    } else {
      this.retreatTimer = 0;
    }
  }

  // Java: RepairAI.updateTargeting
  updateTargeting(): void {
    if (this.timer.get2(AIController.timerTarget, 15)) {
      this.damagedTarget = findDamagedTile(this.u.team, this.u.x, this.u.y);
      // Java: if(damagedTarget instanceof ConstructBuild) damagedTarget = null;
      if (this.damagedTarget != null && this.damagedTarget.block instanceof ConstructBlockDef) {
        this.damagedTarget = null;
      }
    }

    if (this.damagedTarget == null) {
      super.updateTargeting();
    } else {
      this.target = this.damagedTarget;
    }
  }
}
