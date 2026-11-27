/**
 * Logic — port of mindustry.core.Logic (v159.7): THE per-frame game driver.
 *
 * SOURCES: /home/z/mindustry-ref/mindustry/core/src/mindustry/core/Logic.java
 *          (update / updateEntities / checkGameState / play / reset / runWave)
 *          + GameState.update wave-timer semantics (already in core/state.ts).
 *
 * Call `logic.update()` every frame while the app is running (menu included;
 * it no-ops outside a game). The launcher calls BOTH `control.update()`
 * (input, every frame) and `logic.update()` (game tick).
 *
 * DEVIATIONS (documented):
 * - Java merges entity updates through the generated Groups (updatePooling /
 *   all/unit/build/bullet passes). The port's entity classes each have a
 *   single merged update(), so systems run ONCE per frame in the Mindustry
 *   order: buildings → power graphs → units → bullets → effects.
 * - Weather, fog, buildAi/rtsAi, world processors and campaign sector logic
 *   are not ported (later waves / no campaign).
 * - Per-entity update errors are caught + logged once instead of killing the
 *   frame loop (web-port robustness during parallel development).
 * - checkGameState fires the port's WinEvent/LoseEvent in addition to the
 *   faithful GameOverEvent (task contract).
 * - The minimap is updated by the renderer (renderer.update() already calls
 *   minimap.update()), not by the logic tick.
 */
import { Time } from '@/game/arc/util/time';
import { Log } from '@/game/arc/util/struct';
import { state, State, GameRules, GameStats, GameMapInfo } from '@/game/mindustry/core/state';
import { Events, Trigger, ResetEvent, PlayEvent, GameOverEvent, WinEvent, LoseEvent, SaveLoadEvent } from '@/game/mindustry/core/events';
import { Team } from '@/game/mindustry/core/teams';
import { Vars } from '@/game/mindustry/core/vars';
import { world } from '@/game/mindustry/world/world';
import { Groups } from '@/game/mindustry/entities/groups';
import { Effect } from '@/game/mindustry/entities/effects';
import { Pathfinder } from '@/game/mindustry/ai/pathfinder';
import { PowerGraph } from '@/game/mindustry/world/power';
import type { Building } from '@/game/mindustry/world/building';
import { waves, updateTeamUnitStats, playWaveSpawnSound } from '@/game/mindustry/game/waves';
import { control } from '@/game/mindustry/input/inputhandler';
import { content, ContentType } from '@/game/mindustry/core/content';
import type { Item } from '@/game/mindustry/type/types';

const failedEntities = new Set<number>();

/** Runs `run` and logs the first error per entity id (never kills the loop). */
function guarded(id: number, run: () => void): void {
  try {
    run();
  } catch (err) {
    if (!failedEntities.has(id)) {
      failedEntities.add(id);
      Log.err('logic', `entity #${id} update failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

class LogicImpl {
  // -------------------------------------------------------------------------
  // main tick (Logic.update)
  // -------------------------------------------------------------------------

  update(): void {
    if (!state.isGame) return;

    // enemy count (Java: state.enemies = Groups.unit.count(...); clientside)
    let enemies = 0;
    for (const unit of Groups.unit.all) {
      if (unit.team === state.rules.waveTeam && !unit.dead) enemies++;
    }
    state.enemies = enemies;

    if (!state.isPaused) {
      Events.fireTrigger(Trigger.beforeGameUpdate);

      const delta = Time.delta;
      // Java: state.tick += deltaTime(seconds) * 60f — ours is already ticks
      state.tick += Number.isFinite(delta) ? delta : 0;
      state.updateId++;

      // team stats (Java: state.teams.updateTeamStats() + Groups iteration)
      state.teams.updateTeamStats();
      updateTeamUnitStats();

      // wave timer + runWave (GameState.update — fires WaveEvent)
      state.update();
      waves.update();

      this.updateEntities();

      Events.fireTrigger(Trigger.afterGameUpdate);
    }

    // Java: runStateCheck = !net.client() && !world.isInvalidMap() && !state.isEditor() && state.rules.canGameOver
    if (!world.isInvalidMap() && !state.isEditor && state.rules.canGameOver) {
      this.checkGameState();
    }
  }

  // -------------------------------------------------------------------------
  // entities (Logic.updateEntities)
  // -------------------------------------------------------------------------

  protected updateEntities(): void {
    // buildings (Java: Groups.build.update())
    if (!state.isEditor) {
      const builds = world.builds();
      for (let i = 0; i < builds.length; i++) {
        const build = builds[i];
        if (build.dead || !build.added) continue;
        guarded(build.id, () => build.update());
      }

      // power graphs (Java: Groups.powerGraph.update())
      const graphs = new Set<PowerGraph>();
      for (const build of world.builds()) {
        if (build.power !== null && build.power.graph !== null) graphs.add(build.power.graph);
      }
      for (const graph of graphs) {
        graph.update();
      }
    }

    // units (Java: Groups.unit.update()) — snapshot: updates can spawn/remove
    const units = Groups.unit.all.slice();
    for (let i = 0; i < units.length; i++) {
      const unit = units[i];
      if (unit.dead || !unit.added) continue;
      guarded(unit.id, () => unit.update());
    }

    // bullets (Java: Groups.bullet.update() + collide())
    const bullets = Groups.bullet.all.slice();
    for (let i = 0; i < bullets.length; i++) {
      const bullet = bullets[i];
      if (bullet.dead || !bullet.added) continue;
      guarded(bullet.id, () => bullet.update());
    }

    // effects (Java: Groups.all includes effect states; ours is a flat list)
    Effect.update();
  }

  // -------------------------------------------------------------------------
  // game over / win (Logic.checkGameState + Call.gameOver)
  // -------------------------------------------------------------------------

  protected checkGameState(): void {
    // campaign maps do not have a 'win' state — no campaign in this port, so
    // only the non-campaign branch is active.
    if (!state.rules.attackMode && state.teams.playerCores().length === 0 && !state.gameOver) {
      this.gameOver(state.rules.waveTeam);
    } else if (state.rules.attackMode) {
      // count # of teams alive
      let countAlive = 0;
      let left: Team | null = null;
      for (const data of state.teams.getActive()) {
        if (data.isAlive() && data.team !== Team.derelict) {
          countAlive++;
          if (left === null) left = data.team;
        }
      }

      if ((countAlive <= 1 || (!state.rules.pvp && state.rules.defaultTeam.core() === null)) && !state.gameOver) {
        this.gameOver(left ?? Team.derelict);
      }
    } else if (!state.gameOver && state.rules.waves &&
      (state.enemies === 0 && state.rules.winWave > 0 && state.wave >= state.rules.winWave && !waves.isSpawning())) {
      this.gameOver(state.rules.defaultTeam);
    }
  }

  /** Logic.gameOver (remote → client side). */
  gameOver(winner: Team): void {
    state.stats.wavesLasted = state.wave;
    state.gameOver = true;
    state.won = Vars.player.team === winner;
    Events.fire(new GameOverEvent(winner));
    // port-added convenience events (task contract)
    Events.fire(state.won ? new WinEvent() : new LoseEvent());
  }

  // -------------------------------------------------------------------------
  // run setup (Logic.play / Logic.reset / runWave)
  // -------------------------------------------------------------------------

  /**
   * Logic.play: sets state to playing, initializes the wave timer, adds the
   * loadout items to cores and heals all cores. Assumes the world is loaded.
   */
  play(): void {
    state.set(State.playing);
    // grace period of 2x wave time before the game starts
    state.wavetime = (state.rules.initialWaveSpacing <= 0 ? state.rules.waveSpacing * 2 : state.rules.initialWaveSpacing) *
      (state.isCampaign ? state.campaignWaveTimeMultiplier : 1);
    state.stats = new GameStats();
    Events.fire(new PlayEvent());

    // add starting items (Java: skipped for campaign sectors with launch loadouts)
    for (const data of state.teams.getActive()) {
      if (data.hasCore()) {
        const core = data.core() as Building;
        if (core.items === null) continue;
        core.items.clear();
        for (const stack of state.rules.loadout) {
          const item = content.getByName<Item>(ContentType.item, stack.item);
          if (item == null) continue;
          // make sure to cap storage
          core.items.add(item, Math.min(stack.amount, core.getMaximumAccepted(item) - core.items.get(item)));
        }
      }
    }

    // heal all cores on game start
    for (const data of state.teams.getActive()) {
      for (const core of data.cores as Building[]) {
        core.heal();
      }
    }
  }

  /**
   * Begins a run on the CURRENTLY LOADED world (startGame/MapIO/generateWorld
   * must have run first). Resets logic-owned state, applies the rules, plays
   * the loadout, spawns the player and hooks up control + music.
   */
  beginRun(map: GameMapInfo | null = null, rules: GameRules | null = null): void {
    if (rules !== null) state.rules = rules;
    if (map !== null) state.map = map;
    state.gameOver = false;
    state.won = false;
    state.wave = 1;

    Events.fire(new SaveLoadEvent(false));

    this.play();

    // player unit + camera + input reset (Control/InputHandler.begin)
    control.begin();

    // music switch (SoundControl-lite; soundctl owns the full manager)
    Events.fireTrigger(Trigger.newGame);
  }

  /** Logic.runWave (state.runWave already routes to the WaveSpawner). */
  runWave(): void {
    const before = state.wave;
    state.runWave();
    if (state.wave !== before) {
      playWaveSpawnSound();
    }
  }

  /** Logic.skipWave. */
  skipWave(): void {
    this.runWave();
  }

  /** Logic.reset: clear all entities + state, return to menu. */
  reset(): void {
    Groups.clear();
    Effect.clear();
    Pathfinder.clear();
    Time.clear();
    failedEntities.clear();
    world.clear();
    state.reset(); // fires ResetEvent + StateChangeEvent(menu)
  }
}

/** The Logic singleton (`Vars.logic`). */
export const logic = new LogicImpl();

export default logic;
