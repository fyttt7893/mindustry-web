/**
 * hug-ai.ts — port of mindustry/ai/types/HugAI.java (v159.7 @ c9686eb5).
 * Melee AI of the Erekir neoplasm units (renale / latum): beeline to the
 * target with a raycast line-of-sight check, circle it at hug distance,
 * pathfind otherwise; boost-descend when airborne over open ground.
 */
import { Vec2, Mathf } from '@/game/arc/util/math';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { World } from '@/game/mindustry/world/world';
import { Geometry } from '@/game/mindustry/world/tile';
import { AIController, isUnitTarget, targetHitSize, setLength, limitVec, type Teamc } from '@/game/mindustry/ai/aicontroller';
import { fieldCore } from '@/game/mindustry/ai/pathfinder';

/** Java HugAI. */
export class HugAI extends AIController {

  // Java: HugAI.updateMovement
  updateMovement(): void {
    const unit = this.u;
    const core = unit.closestEnemyCore();

    if (core != null && unit.within(core.x, core.y, unit.range() / 1.1 + core.block!.size * Vars.tilesize / 2)) {
      this.target = core;
      for (const mount of unit.mounts) {
        if (mount.weapon.controllable && mount.weapon.bullet.collidesGround) {
          mount.target = core;
        }
      }
    }

    let move = true;

    if (state.rules.waves && unit.team === state.rules.defaultTeam) {
      const spawner = this.getClosestSpawner();
      if (spawner != null && unit.within(spawner.worldx(), spawner.worldy(), state.rules.dropZoneRadius + 120)) move = false;
    }

    // raycast for target: line clear when no tile around the ray is impassable
    const target = this.target;
    let rayClear = false;
    if (target != null && unit.within(target.x, target.y, unit.type.range)) {
      rayClear = !World.raycast(
        World.toTile(unit.x), World.toTile(unit.y),
        targetTileX(target), targetTileY(target),
        (x, y) => {
          for (const p of Geometry.d4c) {
            if (!this.canPass(x + p.x, y + p.y)) {
              return true;
            }
          }
          return false;
        },
      );
    }

    if (rayClear) {
      // vec = target − unit
      const vec = new Vec2(target!.x - unit.x, target!.y - unit.y);
      if (unit.within(target!.x, target!.y, (unit.hitSize + (target != null ? targetHitSize(target) : 1)) * 0.5)) {
        // circle target
        // Java: vec.rotate(90f).setLength(unit.speed())
        unit.movePref(setLength(vec.rotate(90), unit.speed()));
      } else {
        // move toward target in a straight line
        // Java: vec.limit(unit.speed()) — arc limit clamps the magnitude
        unit.movePref(limitVec(vec, unit.speed()));
      }
    } else if (move) {
      this.pathfind(fieldCore);
    }

    if (unit.type.canBoost && unit.elevation > 0.001 && !this.onSolid()) {
      // Java: unit.elevation = Mathf.approachDelta(elevation, 0, descentSpeed)
      unit.elevation = Mathf.approachDelta(unit.elevation, 0, unit.type.descentSpeed);
    }

    this.faceTarget();
  }
}

/** Tile X of a target (Java Teamc.tileX()). */
function targetTileX(t: Teamc): number {
  if (isUnitTarget(t)) return World.toTile(t.x);
  return t.tile != null ? t.tile.x : World.toTile(t.x);
}

/** Tile Y of a target (Java Teamc.tileY()). */
function targetTileY(t: Teamc): number {
  if (isUnitTarget(t)) return World.toTile(t.y);
  return t.tile != null ? t.tile.y : World.toTile(t.y);
}
