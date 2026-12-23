/**
 * attack-indicators.ts — port of mindustry.game.AttackIndicators.java (v159.7
 * @ c9686eb5): "Updates and stores attack indicators for the minimap."
 *
 * Java wiring lives in mindustry.core.Control (this port has no Control class,
 * so the equivalent subscriptions live here):
 *  - Control.java L68-72: BuildDamageEvent on the PLAYER's team buildings →
 *    indicators.add(build.tileX(), build.tileY()). The port's
 *    world/building.ts damageBullet() fires the reused BuildDamageEvent
 *    (BuildingComp.java L1786-1789); NOTE entities/bullets.ts buildCollision
 *    still calls plain damage() — see the W10-F6 report cross-file one-liner.
 *  - Control.java L704-709: indicators.update() every frame while
 *    state.isGame() && !state.isPaused() — ported as a Trigger.afterGameUpdate
 *    subscription (game/logic.ts L80-106 fires it under exactly that gate).
 *  - Control.java L113-117: ResetEvent → indicators.clear().
 *
 * The Java @Struct Indicator packs (int pos, float time) into one long; the
 * port stores the same pair as a plain object (behavior-identical).
 *
 * Java quirk kept 1:1 (AttackIndicators.java L40-59): on timeout-removal only
 * the element that slid INTO the removed slot has its posToIndex entry fixed;
 * entries for elements after it go stale (so a later add() may reset the time
 * of the wrong indicator). Faithfully reproduced.
 */
import { Time } from '@/game/arc/util/time';
import { Events, BuildDamageEvent, ResetEvent, Trigger } from '@/game/mindustry/core/events';
import { Vars } from '@/game/mindustry/core/vars';
import { Point2 } from '@/game/mindustry/world/tile';

/** Java: private static final float duration = 15f * 60f (15s of ticks). */
const duration = 15 * 60;

/** Java @Struct Indicator — packed (pos, time) long → object pair. */
export interface Indicator {
  pos: number;
  time: number;
}

/** Java AttackIndicators. */
export class AttackIndicators {
  private indicators: Indicator[] = [];
  private posToIndex = new Map<number, number>();

  /** Java list() — the live indicator list (draw loop reads pos + time). */
  list(): Indicator[] {
    return this.indicators;
  }

  /** Java clear(). */
  clear(): void {
    this.indicators.length = 0;
    this.posToIndex.clear();
  }

  /** Java add(x, y) — new indicator at the tile, or time-reset of the existing one. */
  add(x: number, y: number): void {
    const pos = Point2.pack(x, y);
    const index = this.posToIndex.get(pos) ?? -1;

    // there is an existing indicator...
    if (index !== -1) {
      // reset its time (new attack)
      this.indicators[index].time = 0;
    } else {
      // new indicator created
      this.indicators.push({ pos, time: 0 });
      this.posToIndex.set(pos, this.indicators.length - 1);
    }
  }

  /** Java update() — advance times, drop the timed-out ones (15s). */
  update(): void {
    for (let i = 0; i < this.indicators.length; i++) {
      const ind = this.indicators[i];
      ind.time += Time.delta;

      if (ind.time >= duration) {
        // remove the indicator as it has timed out, make sure to not skip the next one
        this.indicators.splice(i, 1);
        this.posToIndex.delete(ind.pos);

        if (this.indicators.length > 0) {
          // relocation of head to this new index (Java only fixes THIS slot —
          // later entries keep stale indices, quirk kept 1:1)
          const moved = this.indicators[i];
          if (moved != null) this.posToIndex.set(moved.pos, i);
        }

        i--;
      }
    }
  }
}

/** Java control.indicators singleton. */
export const attackIndicators = new AttackIndicators();

// -- Control.java wiring (see module header) ---------------------------------

// Control.java L68-72
Events.on(BuildDamageEvent, (e) => {
  const build = e.build;
  if (build != null && build.team === Vars.player.team) {
    attackIndicators.add(build.tileX, build.tileY);
  }
});

// Control.java L704-709 (logic.update fires afterGameUpdate under the same gate)
Events.run(Trigger.afterGameUpdate, () => attackIndicators.update());

// Control.java L113-117
Events.on(ResetEvent, () => attackIndicators.clear());
