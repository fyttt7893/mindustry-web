/**
 * boost-ai.ts — port of mindustry/ai/types/BoostAI.java (v159.7 @ c9686eb5).
 * RTS-only AI: keeps a unit boosting (elevated) while it has a command
 * target, landing when close to it. Not meant for regular wave units.
 *
 * WEB-PORT NOTES:
 *  - Java checks `unit.controller() instanceof CommandAI`; CommandAI (batch 2)
 *    is not ported, so the CommandAI branch (defaultBehavior + auto-land
 *    command) reduces to its else-branch: keep boosting.
 *  - Java unit.updateBoosting(true, true) (UnitComp.java L119-127) is ported
 *    here as a local helper because Unit has no such method yet — the second
 *    Java parameter only fires a client sound event, which is dropped.
 *  - Java UnitComp.canLand (L174-176) needs Units.count over ALL teams
 *    (no grounded unit inside physicSize); implemented via Groups.unit scan.
 */
import { Mathf } from '@/game/arc/util/math';
import { Groups } from '@/game/mindustry/entities/groups';
import { world, World } from '@/game/mindustry/world/world';
import { AIController } from '@/game/mindustry/ai/aicontroller';
import type { Unit } from '@/game/mindustry/entities/unit';

/** Java UnitComp.physicSize() — hitSize * 0.7f. */
function physicSize(unit: Unit): number {
  return unit.hitSize * 0.7;
}

/** Java VelComp.onSolid. */
function onSolid(unit: Unit): boolean {
  return world.solid(World.toTile(unit.x), World.toTile(unit.y));
}

/** Java UnitComp.canLand — solid-free ground with no grounded unit under us. */
function canLand(unit: Unit): boolean {
  if (onSolid(unit)) return false;
  const size = physicSize(unit);
  const hw = size / 2;
  let count = 0;
  Groups.unit.each((f) => {
    if (f !== unit && f.isGrounded() &&
      f.x >= unit.x - hw && f.x <= unit.x + hw &&
      f.y >= unit.y - hw && f.y <= unit.y + hw) {
      count++;
    }
  });
  return count === 0;
}

/** Java UnitComp.updateBoosting(boost, event) — event (sound) dropped. */
function updateBoosting(unit: Unit, boost: boolean): void {
  if (!unit.type.canBoost || unit.dead) return;

  const shouldBoost = boost || onSolid(unit) || (unit.isFlying() && !canLand(unit));
  unit.elevation = Mathf.approachDelta(
    unit.elevation,
    unit.type.canBoost ? (shouldBoost ? 1 : 0) : 0,
    shouldBoost ? unit.type.riseSpeed : unit.type.descentSpeed,
  );
}

/** Java BoostAI — "not meant to be used outside RTS-AI-controlled units". */
export class BoostAI extends AIController {
  // Java: BoostAI.updateUnit
  updateUnit(): void {
    // Java: CommandAI branch (defaultBehavior + auto-land command) requires
    // CommandAI (batch 2) — not ported; the plain boost branch runs instead.
    updateBoosting(this.u, true);
  }
}
