/**
 * assembler-ai.ts — port of mindustry/ai/types/AssemblerAI.java (v159.7
 * @ c9686eb5, all 25 lines).
 *
 * The controller of the Erekir `assembly-drone` (UnitTypes.java L4596:
 * `controller = u -> new AssemblerAI()`): flies to the assembler's assigned
 * position and rotates to the target angle; `inPosition()` is what
 * UnitAssemblerBuild reads to advance assembly progress
 * (UnitAssembler.java L516/L639 — `units.count(u -> controller.inPosition())`).
 *
 * WIRING (cross-task, ai/index.ts — not this file's scope):
 *   unitAiFactories needs  assemblyDrone: () => new AssemblerAI()
 *   (Java UnitTypes.java L4596). Until wired, assembly drones fall back to
 *   the default FlyingAI 'attack' state and UnitAssembler drone logic
 *   (world/blocks/payloads.ts, A11) cannot consult inPosition().
 *
 * WEB-PORT NOTES:
 *  - moveTo(targetPos, 1f, 3f): Java AIController.moveTo(Vec2, circleLength,
 *    smooth) — the port's moveToSmooth(target, circleLength, smooth).
 *  - Vec2.isZero(): the port's Vec2 has .isZero() (arc Vec2 L388-390).
 */
import { AIController } from '@/game/mindustry/ai/aicontroller';
import { Vec2 } from '@/game/arc/util/math';
import { Angles2 } from '@/game/mindustry/entities/groups';

/** Java AssemblerAI (extends AIController). */
export class AssemblerAI extends AIController {
  /** Java: public Vec2 targetPos = new Vec2(); */
  targetPos = new Vec2();
  /** Java: public float targetAngle; */
  targetAngle = 0;

  /** Java AssemblerAI.updateMovement (L12-19). */
  override updateMovement(): void {
    const unit = this.u;

    if (!this.targetPos.isZero()) {
      // Java: moveTo(targetPos, 1f, 3f) → moveTo(target, circleLength, smooth)
      this.moveToSmooth(this.targetPos, 1, 3);
    }

    if (unit.within(this.targetPos.x, this.targetPos.y, 5)) {
      unit.lookAt(this.targetAngle);
    }
  }

  /** Java AssemblerAI.inPosition (L22-24) — Angles.within(rot, target, 15°). */
  inPosition(): boolean {
    return this.u.within(this.targetPos.x, this.targetPos.y, 10) &&
      Angles2.withinAngle(this.u.rotation, this.targetAngle, 15);
  }
}
