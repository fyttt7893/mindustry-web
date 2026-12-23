/**
 * missile-ai.ts — port of mindustry/ai/types/MissileAI.java (v159.7 @ c9686eb5).
 * Controller of MissileUnitType units (Java type/unit/MissileUnitType.java
 * L23: `controller = u -> new MissileAI()`): fly forward forever
 * (accelerating over missileAccelTime), home toward the shooter's aim point
 * after homingDelay, and detonate on enemy building contact. The shooter is
 * passed in by the spawning weapon (Weapon.java L503 passes ai.shooter down
 * to its bullets — the port's weapons don't set it yet; see report).
 *
 * WEB-PORT NOTES / DEVIATIONS:
 *  - Java TimedKillc.time() maps to the port Unit.time field (missiles only).
 *  - `unit.hasTarget = true` (WeaponsComp @SyncLocal) is a duck-set — the
 *    port Unit has no such field (it only feeds logic sensors/UI).
 *  - unloadPayloads is the AIController no-op (no Payloadc units).
 */
import { Vec2 } from '@/game/arc/util/math';
import { world } from '@/game/mindustry/world/world';
import { Angles2 } from '@/game/mindustry/entities/groups';
import { AIController, type Teamc } from '@/game/mindustry/ai/aicontroller';
import type { Unit } from '@/game/mindustry/entities/unit';

/** Java MissileAI. */
export class MissileAI extends AIController {
  shooter: Unit | null = null;

  /** Java MissileAI.resetTimers (L14-16). */
  protected override resetTimers(): void {
    this.timer.reset(AIController.timerTarget, 5);
  }

  /** Java MissileAI.updateMovement (L19-38). */
  override updateMovement(): void {
    const unit = this.u;

    this.unloadPayloads();

    // Java: unit instanceof TimedKillc ? t.time() : 1000000f
    const time = unit.type.isMissile ? unit.time : 1000000;

    if (time >= unit.type.homingDelay && this.shooter != null && !this.shooter.dead) {
      unit.lookAtPos(this.shooter.aimX, this.shooter.aimY);
    }

    // move forward forever (Java: vec.trns(unit.rotation, accel-scaled speed))
    const speed = unit.type.missileAccelTime <= 0
      ? unit.speed()
      : Math.pow(Math.min(time / unit.type.missileAccelTime, 1), 2) * unit.speed();
    unit.moveAt(new Vec2(Angles2.trnsx(unit.rotation, speed), Angles2.trnsy(unit.rotation, speed)));

    // Java: unit.buildOn()
    const build = world.buildWorld(unit.x, unit.y);

    // kill instantly on enemy building contact
    if (build != null && build.team !== unit.team && (build === this.target || !build.block!.underBullets)) {
      (unit as unknown as { hasTarget?: boolean }).hasTarget = true;
      unit.kill();
    }
  }

  /** Java MissileAI.target (L41-43). */
  override targetAt(x: number, y: number, range: number, air: boolean, ground: boolean): Teamc | null {
    return this.closestTarget(this.u.team, x, y, range,
      (u) => u.checkTarget(air, ground) && !u.type.isMissile,
      (t) => ground && (!t.block!.underBullets ||
        (this.shooter != null && t === world.buildWorld(this.shooter.aimX, this.shooter.aimY))));
  }

  /** Java MissileAI.retarget (L46-49) — more frequent due to high speed. */
  override retarget(): boolean {
    return this.timer.get2(AIController.timerTarget, 4);
  }
}
