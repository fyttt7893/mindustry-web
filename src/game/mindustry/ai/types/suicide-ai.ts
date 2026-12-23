/**
 * suicide-ai.ts — port of mindustry/ai/types/SuicideAI.java (v159.7
 * @ c9686eb5). Kamikaze AI of `crawler` (and future suicide units): charges
 * the nearest target in a straight line when the raycast line is clear,
 * pathfinds otherwise, shooting through enemy blocks in the way. Never
 * targets conveyors or conduits.
 *
 * WEB-PORT NOTES:
 *  - Java `build.block instanceof CoreBlock / Conveyor / Conduit` map to the
 *    port's CoreBlockDef / ConveyorBlock / ConduitBlock classes (armored
 *    conveyors extend ConveyorBlock, matching Java's subclass matching).
 *  - Java's raycast lambda has a QUIRK: every branch returns inside the first
 *    d4c iteration, so only the tile at (x+1, y) is ever inspected. Ported
 *    as-is (first d4c point only) for behavioral parity.
 *  - `static boolean blockedByBlock` stays module-static like Java's static.
 */
import { Vec2 } from '@/game/arc/util/math';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { world, World } from '@/game/mindustry/world/world';
import { Geometry } from '@/game/mindustry/world/tile';
import { BlockGroup } from '@/game/mindustry/world/block';
import { AIController, type Teamc, isUnitTarget, targetHitSize, limitVec } from '@/game/mindustry/ai/aicontroller';
import { GroundAI } from '@/game/mindustry/ai/types/ground-ai';
import { fieldCore } from '@/game/mindustry/ai/pathfinder';
import { CoreBlockDef, ConveyorBlock, ConduitBlock } from '@/game/mindustry/content/blocks-def';
import type { Building } from '@/game/mindustry/world/building';
import type { Unit } from '@/game/mindustry/entities/unit';

// Java: static boolean blockedByBlock (SuicideAI.java L18)
let blockedByBlock = false;

/** Java SuicideAI. */
export class SuicideAI extends GroundAI {

  // Java: SuicideAI.updateUnit
  updateUnit(): void {
    const unit = this.u;

    if (this.checkTarget(this.target, unit.x, unit.y, Number.MAX_VALUE)) {
      this.target = null;
    }

    if (this.retarget()) {
      this.target = this.targetAt(unit.x, unit.y, unit.range(), unit.type.targetAir, unit.type.targetGround);
    }

    const core = unit.closestEnemyCore();

    let rotate = false, shoot = false, moveToTarget = false;

    if (this.target == null) {
      this.target = core;
    }

    if (!this.checkTarget(this.target, unit.x, unit.y, unit.range()) && unit.hasWeapons()) {
      const target = this.target!;
      rotate = true;
      shoot = unit.within(target.x, target.y,
        unit.type.weapons[0].bullet.range +
        (!isUnitTarget(target) ? (target as Building).block!.size * Vars.tilesize / 2 : targetHitSize(target) / 2));

      // do not move toward walls or transport blocks
      // Java: !(build.block instanceof CoreBlock) && (walls || liquids || transportation groups)
      const targetBlock = !isUnitTarget(target) ? (target as Building).block : null;
      const dontApproach = targetBlock != null && !(targetBlock instanceof CoreBlockDef) && (
        targetBlock.group === BlockGroup.walls ||
        targetBlock.group === BlockGroup.liquids ||
        targetBlock.group === BlockGroup.transportation
      );

      if (!dontApproach) {
        blockedByBlock = false;

        // raycast for target (see header note: Java only ever checks the
        // first d4c point, (x+1, y), because every loop branch returns)
        const p = Geometry.d4c[0];
        const blocked = World.raycast(
          World.toTile(unit.x), World.toTile(unit.y),
          isUnitTarget(target) ? World.toTile(target.x) : (target as Building).tile!.x,
          isUnitTarget(target) ? World.toTile(target.y) : (target as Building).tile!.y,
          (x, y) => {
            const tile = world.tile(x + p.x, y + p.y);
            if (tile != null && tile.build === target) return false;
            if (tile != null && tile.build != null && tile.build.team !== unit.team) {
              blockedByBlock = true;
              return true;
            }
            return tile == null || tile.solid();
          },
        );

        // shoot when there's an enemy block in the way
        if (blockedByBlock) {
          shoot = true;
        }

        if (!blocked) {
          moveToTarget = true;
          // move towards target directly (Java L74: vec.set(target).sub(unit).limit(speed))
          const vec = new Vec2(target.x - unit.x, target.y - unit.y);
          limitVec(vec, unit.speed());
          unit.movePref(vec);
        }
      }
    }

    if (!moveToTarget) {
      let move = true;

      // stop moving toward the drop zone if applicable
      if (core == null && state.rules.waves && unit.team === state.rules.defaultTeam) {
        const spawner = this.getClosestSpawner();
        if (spawner != null && unit.within(spawner.worldx(), spawner.worldy(), state.rules.dropZoneRadius + 120)) {
          move = false;
        }
      }

      if (move) {
        this.pathfind(fieldCore);
      }
    }

    unit.controlWeapons(rotate, shoot);

    this.faceTarget();
  }

  // Java: SuicideAI.target — do not target conveyors/conduits
  // (Java method `target` renamed `targetAt` — see aicontroller.ts)
  targetAt(x: number, y: number, range: number, air: boolean, ground: boolean): Teamc | null {
    return this.closestTarget(this.u.team, x, y, range,
      (u: Unit) => u.checkTarget(air, ground),
      (t) => ground && !(t.block instanceof ConveyorBlock || t.block instanceof ConduitBlock));
  }
}
