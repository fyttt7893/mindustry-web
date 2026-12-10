/**
 * builder-ai.ts — port of mindustry/ai/types/BuilderAI.java (v159.7 @ c9686eb5).
 * The AI of core builder units: alpha/beta/gamma (AI teams only — Java
 * UnitTypes.java L2481: `u.team.isAI() ? new BuilderAI(true, 400f) :
 * new CommandAI()`), evoke/incite/emanate (ALL teams — L4342/4408/4487, Erekir
 * core-unit drones) and the rebuild/assist player commands
 * (UnitCommand.java L81-86).
 *
 * Behavior: follow/assist other builders, pull rebuild plans from the team's
 * BlockPlan queue (TeamData.plans — filled by Building.addPlan when team
 * blocks are destroyed), approach them, flee enemies when idle, and boost
 * over bad terrain while building.
 *
 * WEB-PORT NOTES / DEVIATIONS:
 *  - Build plans live in the ai/plans.ts WeakMap side-module (the port Unit's
 *    `plans` field is the logic executor's); all plan access goes through
 *    plans.ts helpers (buildPlan/addBuild/removeFirstPlan/...).
 *  - No ConstructBuild world blocks: "is another unit already building here"
 *    checks (Java L120-122, L158-167) cannot see construction-in-progress
 *    state, and the assist timing gate (`dist / speed < cons.buildCost * 0.9`)
 *    reduces to "helper is actively building". Followed builders mirror the
 *    helper's head plan as a CLONE (progress is per-plan in this port, not
 *    shared through a ConstructBuild).
 *  - Groups.player does not exist in the port: the "clear break plan when a
 *    player is breaking it" check (Java L107-116) and the onlyAssist
 *    closest-player search (Java L171-185) find nothing (single local player
 *    whose plans are inputhandler-owned, not unit-owned). Rebuild plans work.
 *  - PrebuildAI (the prebuildAi-rule fallback, Java L242-246) is wired since
 *    W19-R2 (was "not ported" gap G14 — the file existed but was orphaned).
 */
import { Time } from '@/game/arc/util/time';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { world } from '@/game/mindustry/world/world';
import { Groups } from '@/game/mindustry/entities/groups';
import { AIController, type Teamc } from '@/game/mindustry/ai/aicontroller';
import { getUnitAI } from '@/game/mindustry/ai';
import {
  AIBuildPlan, buildPlan, addBuild, removeFirstPlan, clearPlans, hasUnitPlans,
  activelyBuilding, validPlace, validBreak,
} from '@/game/mindustry/ai/plans';
import { FlyingAI } from '@/game/mindustry/ai/types/flying-ai';
import { GroundAI } from '@/game/mindustry/ai/types/ground-ai';
// W19-R2 wiring (W18-A6 10:53 lost, rebuilt): the prebuildAi-rule fallback
// (Java BuilderAI.java L242-246 `return new PrebuildAI()`).
import { PrebuildAI } from '@/game/mindustry/ai/types/prebuild-ai';
import { UnitStances } from '@/game/mindustry/ai/types/command-ai';
import type { CommandAI } from '@/game/mindustry/ai/types/command-ai';
import type { BlockPlan } from '@/game/mindustry/core/teams';
import type { Block } from '@/game/mindustry/world/block';
import type { Unit } from '@/game/mindustry/entities/unit';

/** Java BuilderAI statics (L16). */
export const buildRadius = 1500;
export const retreatDst = 110;
/** Java: retreatDelay = Time.toSeconds * 2f (120 ticks). */
export const retreatDelay = 60 * 2;
/** Java: defaultRebuildPeriod = 60f * 2f. */
export const defaultRebuildPeriod = 60 * 2;

/** Java BuilderAI. */
export class BuilderAI extends AIController {
  assistFollowing: Unit | null = null;
  following: Unit | null = null;
  enemy: Teamc | null = null;
  /** The team BlockPlan this unit took (nulls when the plan is abandoned). */
  lastPlan: BlockPlan | null = null;

  fleeRange = 370;
  rebuildPeriod = defaultRebuildPeriod;
  alwaysFlee = false;
  onlyAssist = false;

  protected found = false;
  protected retreatTimer = 0;

  constructor(alwaysFlee = false, fleeRange = 370) {
    super();
    this.alwaysFlee = alwaysFlee;
    this.fleeRange = fleeRange;
  }

  /** Java BuilderAI.init (L39-44): rebuild faster with buildAi rules. */
  override init(): void {
    if (this.rebuildPeriod === defaultRebuildPeriod && this.u.team.rules().buildAi) {
      this.rebuildPeriod = 10;
    }
  }

  /** Java BuilderAI.updateMovement (L46-234). */
  override updateMovement(): void {
    const unit = this.u;

    if (this.target != null && this.shouldShoot()) {
      unit.lookAtPos(this.target.x, this.target.y);
    } else if (!unit.type.flying) {
      unit.lookAt(unit.prefRotation());
    }

    unit.updateBuilding = true;

    if (this.assistFollowing != null && !this.assistFollowing.isValid()) this.assistFollowing = null;
    if (this.following != null && !this.following.isValid()) this.following = null;

    if (this.assistFollowing != null && activelyBuilding(this.assistFollowing)) {
      this.following = this.assistFollowing;
    }

    let moving = false;
    const hold = this.hasStance(UnitStances.holdPosition);

    if (this.following != null) {
      this.retreatTimer = 0;
      // try to follow and mimic someone

      // validate follower
      if (!this.following.isValid() || !activelyBuilding(this.following)) {
        this.following = null;
        clearPlans(unit);
        return;
      }

      // set to follower's first build plan, whatever that is
      clearPlans(unit);
      const head = buildPlan(this.following);
      if (head != null) addBuild(unit, clonePlan(head), false);
      this.lastPlan = null;
    } else if ((buildPlan(unit) == null || this.alwaysFlee) && !hold) {
      // not following anyone or building
      if (this.timer.get2(AIController.timerTarget4, 40)) {
        this.enemy = this.targetAt(unit.x, unit.y, this.fleeRange, true, true);
      }

      // fly away from enemy when not doing anything, but only after a delay
      this.retreatTimer += Time.delta;
      if (this.retreatTimer >= retreatDelay || this.alwaysFlee) {
        if (this.enemy != null) {
          clearPlans(unit);
          const core = unit.closestCore();
          if (core != null && !unit.within(core.x, core.y, retreatDst)) {
            this.moveTo(core, retreatDst);
            moving = true;
          }
        }
      }
    }

    const req = buildPlan(unit);
    if (req != null) {
      if (!this.alwaysFlee) this.retreatTimer = 0;
      // approach plan if building

      // clear break plan if another player is breaking something (Java
      // L107-116): no Groups.player in the port — see header deviation.

      const valid =
        !(this.lastPlan != null && this.lastPlan.removed) &&
        (req.breaking
          ? validBreak(unit.team, req.x, req.y)
          : validPlace(req.block, unit.team, req.x, req.y, req.rotation));

      if (valid) {
        if (!hold) {
          const range = Math.min(unit.type.buildRange - unit.type.hitSize * 2, buildRadius);
          // move toward the plan
          this.moveToSmooth(req.tile(), range, 20);
          moving = req.tile() == null || !unit.within(req.drawx(), req.drawy(), range);
        } else if (!unit.within(req.drawx(), req.drawy(), unit.type.buildRange - Vars.tilesize) && !state.rules.infiniteResources) {
          // discard the plan, it's too far away to reach while holding
          // position. try the next one.
          removeFirstPlan(unit);
          this.lastPlan = null;
        }
      } else {
        // discard invalid plan
        removeFirstPlan(unit);
        this.lastPlan = null;
      }
    } else {

      if (this.assistFollowing != null && !hold) {
        this.moveTo(this.assistFollowing, this.assistFollowing.type.hitSize + unit.type.hitSize / 2 + 60);
        moving = !unit.within(this.assistFollowing.x, this.assistFollowing.y,
          this.assistFollowing.type.hitSize + unit.type.hitSize / 2 + 65);
      }

      // follow someone and help them build
      if (this.timer.get2(AIController.timerTarget2, 20)) {
        this.found = false;

        Groups.unit.nearby(unit.team, unit.x, unit.y, buildRadius * 2, (u) => {
          if (this.found) return;

          if (u.canBuild() && u !== unit && activelyBuilding(u)) {
            const plan = buildPlan(u);
            if (plan == null) return;

            // Java: only when a ConstructBuild exists and the builder can
            // reach it in time (L158-167) — no ConstructBuild in the port
            // (see header): follow any actively-building helper.
            this.following = u;
            this.found = true;
          }
        });

        if (this.onlyAssist) {
          // Java: closest builder PLAYER (L171-185) — no players visible to
          // AI units in this port (plans are inputhandler-owned); assist
          // keeps whoever it was given.
        }
      }

      // find new plan
      const data = unit.team.data();
      if (!this.onlyAssist && data.plans.length > 0 && this.following == null &&
        this.timer.get2(AIController.timerTarget3, this.rebuildPeriod)) {
        const blocks = data.plans;

        if (hold) {
          // essentially build turret behavior (find first plan in range)
          for (let i = 0; i < blocks.length; i++) {
            const block = blocks[i];
            if (state.rules.infiniteResources || unit.within(block.x * Vars.tilesize, block.y * Vars.tilesize, unit.type.buildRange)) {
              const btype = block.block as Block;
              if (validPlace(btype, unit.team, block.x, block.y, block.rotation)) {
                addBuild(unit, new AIBuildPlan(block.x, block.y, block.rotation, btype, block.config));
                // shift build plan to tail so next unit builds something else
                blocks.push(blocks.splice(i, 1)[0]);
                this.lastPlan = block;
                break;
              }
            }
          }
        } else {
          const block = blocks[0];

          // check if it's already been placed
          const tile = world.tile(block.x, block.y);
          if (tile != null && tile.block === block.block) {
            blocks.shift();
          } else if (validPlace(block.block as Block, unit.team, block.x, block.y, block.rotation)
            && (!this.alwaysFlee || !this.nearEnemy(block.x, block.y))) { // check if it's valid
            this.lastPlan = block;
            // add build plan
            addBuild(unit, new AIBuildPlan(block.x, block.y, block.rotation, block.block as Block, block.config));
            // shift build plan to tail so next unit builds something else
            blocks.push(blocks.shift()!);
          } else {
            // shift head of queue to tail, try something else next time
            blocks.push(blocks.shift()!);
          }
        }
      }
    }

    if (!unit.type.flying) {
      const floor = unit.floorOn() as { isDuct?: boolean; damageTaken?: number; drownTime?: number };
      unit.updateBoosting(
        unit.type.boostWhenBuilding ||
        moving ||
        floor.isDuct === true ||
        (floor.damageTaken ?? 0) > 0 ||
        (floor.drownTime ?? 0) > 0, // Java floorOn().isDeep()
      );
    }
  }

  /** Java BuilderAI.nearEnemy (L236-238). */
  protected nearEnemy(x: number, y: number): boolean {
    // Java: Units.nearEnemy(team, x*ts - flee/2, y*ts - flee/2, flee, flee) —
    // a flee×flee rect centered on the tile; port nearbyEnemies is a centered
    // square of the same full width.
    let found = false;
    Groups.unit.nearbyEnemies(this.u.team, x * Vars.tilesize, y * Vars.tilesize, this.fleeRange, (u) => {
      found = true;
    });
    return found;
  }

  /** Java BuilderAI.fallback (L241-246) — prebuildAi teams get the
   *  base-building wave AI (PrebuildAI, wired W19-R2; the generic combat
   *  fallback runs for everyone else). */
  override fallbackController(): AIController | null {
    if (this.u.team.isAI() && this.u.team.rules().prebuildAi) {
      return new PrebuildAI();
    }
    return this.u.type.flying ? new FlyingAI() : new GroundAI();
  }

  /** Java BuilderAI.useFallback (L248-254). */
  override useFallback(): boolean {
    if (this.u.team.isAI() && this.u.team.rules().prebuildAi) {
      return true;
    }
    return state.rules.waves && this.u.team === state.rules.waveTeam && !this.u.team.rules().rtsAi;
  }

  /** Java BuilderAI.shouldFire (L256-259). */
  override shouldFire(): boolean {
    const ai = getUnitAI(this.u);
    if (ai != null && (ai as unknown as { commandQueue?: unknown }).commandQueue !== undefined) {
      return (ai as unknown as CommandAI).shouldFire();
    }
    return true;
  }

  /** Java BuilderAI.shouldShoot (L261-264). */
  override shouldShoot(): boolean {
    return !hasUnitPlans(this.u) && this.u.type.canAttack;
  }
}

/** Clone a plan for the follow-mimic path (Java shares the plan object; the
 * port's per-plan accounting needs a copy — see header deviation). */
function clonePlan(src: AIBuildPlan): AIBuildPlan {
  const copy = src.breaking
    ? new AIBuildPlan(src.x, src.y)
    : new AIBuildPlan(src.x, src.y, src.rotation, src.block, src.config);
  copy.progress = src.progress;
  copy.initialized = false;
  copy.stuck = src.stuck;
  if (!copy.breaking) copy.initAccumulators();
  return copy;
}
