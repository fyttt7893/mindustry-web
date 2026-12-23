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
 * - Weather is not ported (later waves); fog-of-war data IS ported
 *   (fogControl.update below, W14-FOG1); world processors run via
 *   the LExecutor (W10); in-map objectives + campaign capture ARE ported
 *   (objectivesRuntime / sectorCapture below).
 * - Per-entity update errors are caught + logged once instead of killing the
 *   frame loop (web-port robustness during parallel development).
 * - checkGameState fires the port's WinEvent/LoseEvent in addition to the
 *   faithful GameOverEvent (task contract).
 * - The minimap is updated by the renderer (renderer.update() already calls
 *   minimap.update()), not by the logic tick.
 * - W11-A7d: the old W3-a deviation (beginRun forcing `waveTimer = true`
 *   when waves are enabled) is REMOVED — it broke the vanilla campaign wave
 *   pacing: campaign maps embed `waveTimer:false` deliberately, and the
 *   TUTORIAL re-enables it (Ground Zero: Timer objectives fire spawnWave/
 *   allowWaves flags → world processors run `setrule waveTimer true` —
 *   processor #2 code in the groundZero msav; The Onset never enables it:
 *   its spawns list is dormant, waves:false). Custom games get waveTimer
 *   from the mode preset instead (dialogs.ts map.applyRules(mode) —
 *   Java MapPlayDialog L52 / Map.applyRules L87-92, exact).
 */
import { Time } from '@/game/arc/util/time';
import { Log } from '@/game/arc/util/struct';
import { Mathf } from '@/game/arc/util/math';
import { state, State, GameRules, GameStats, GameMapInfo } from '@/game/mindustry/core/state';
import { Events, Trigger, ResetEvent, PlayEvent, GameOverEvent, WinEvent, LoseEvent, SaveLoadEvent, WorldLoadEvent, SectorCaptureEvent, BlockDestroyEvent, UnitCreateEvent } from '@/game/mindustry/core/events';
import { Team } from '@/game/mindustry/core/teams';
import { Vars } from '@/game/mindustry/core/vars';
import { world } from '@/game/mindustry/world/world';
import { Groups } from '@/game/mindustry/entities/groups';
import { Effect } from '@/game/mindustry/entities/effects';
import { Pathfinder } from '@/game/mindustry/ai/pathfinder';
import { PowerGraph } from '@/game/mindustry/world/power';
import type { Building } from '@/game/mindustry/world/building';
import { CoreBuild } from '@/game/mindustry/world/blocks/storage';
import { waves, updateTeamPlayerStats } from '@/game/mindustry/game/waves';
import { fogControl } from '@/game/mindustry/game/fogcontrol';
import { control } from '@/game/mindustry/input/inputhandler';
import { content, ContentType } from '@/game/mindustry/core/content';
import type { Item, Planet, SectorPreset } from '@/game/mindustry/type/types';
import type { Block } from '@/game/mindustry/world/block';
import { objectivesRuntime } from '@/game/mindustry/logic/mapobjectives';
import { captureSector, parseSectorKey, hasSectorItems, loadSectorItems, bankOnRunEnd, saveSectorAtCapture } from '@/game/mindustry/game/research';
// W14-A3: core launch/landing cutscene system (Control.java Trigger.newGame
// landing listener + PlanetDialog launch sequence live in launchanim.ts —
// importing it registers the Trigger.newGame listener).
import '@/game/mindustry/game/launchanim';
import { renderer } from '@/game/mindustry/graphics/renderer';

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

/**
 * Resolves the current campaign sector's SectorPreset (the Java
 * `state.rules.sector.preset` — Sectors own their preset there; the port
 * keeps sector as a "planetName-sectorId" string, so the preset is looked up
 * from the content table). Null outside campaigns / non-preset sectors.
 */
function findSectorPreset(sectorKey: ReturnType<typeof parseSectorKey> = parseSectorKey(state.rules.sector)): SectorPreset | null {
  if (sectorKey === null) return null;
  return (content.byType(ContentType.sector) as SectorPreset[])
    .find((p) => p.planet !== null && p.planet.name === sectorKey.planet && p.sector === sectorKey.id) ?? null;
}

class LogicImpl {
  // -------------------------------------------------------------------------
  // main tick (Logic.update)
  // -------------------------------------------------------------------------

  update(): void {
    if (!state.isGame) return;

    // Java Control.java L726-728: "cannot launch while paused" — a paused
    // game auto-resumes while a launch/landing cutscene plays (the cutscene
    // needs Time to advance; landTime only ticks unpaused).
    if (state.isPaused && renderer.isCutscene()) {
      state.set(State.playing);
    }

    // Java Control.java L739-741: campaign sectors are always paused once the
    // game is in the afterGameOver state (GameOverDialog.show sets it) — the
    // world freezes behind the dialog until the player leaves via Continue.
    if (state.isCampaign && state.afterGameOver) {
      state.set(State.paused);
    }

    // enemy count (Java: Logic.java L513 — state.enemies = Groups.unit.count(
    //   u -> u.team() == state.rules.waveTeam && u.isEnemy())). isEnemy()
    // (UnitComp.java L427-429) is `type.isEnemy` — NOT a dead check: enemy
    // missiles and core-spawn units (alpha/beta/gamma, MissileUnitType ctor
    // isEnemy=false) must NOT count, while dead-but-added wrecks (still in
    // Groups.unit until remove()) DO count, delaying the winWave capture by
    // the fall duration exactly like vanilla. (W20R-F1 D3 — the old
    // `!unit.dead` check miscounted both directions.)
    let enemies = 0;
    for (const unit of Groups.unit.all) {
      if (unit.team === state.rules.waveTeam && unit.type.isEnemy) enemies++;
    }
    state.enemies = enemies;

    if (!state.isPaused) {
      Events.fireTrigger(Trigger.beforeGameUpdate);

      const delta = Time.delta;
      // Java: state.tick += deltaTime(seconds) * 60f — ours is already ticks
      state.tick += Number.isFinite(delta) ? delta : 0;
      state.updateId++;

      // team stats (Java: state.teams.updateTeamStats() — Teams.java L181-250).
      // The port splits it in two: Teams.updateTeamStats does the clear phase
      // + the Groups.unit recount (units/unitsByType/typeCounts/unitCount/
      // bosses/present, W20R-F1 D1), and updateTeamPlayerStats does the
      // Groups.player pass (Java L238-240) — fog sees fresh unit lists either way.
      state.teams.updateTeamStats();
      updateTeamPlayerStats();

      // Java: Logic.java L525-527 — `if(state.rules.fog){ fogControl.update(); }`
      // right after team stats.
      if (state.rules.fog) {
        fogControl.update();
      }

      // Java: Time.update() runs inside Logic.update before the entity passes
      // (the web launcher's rAF loop already advanced Time; headless tests call
      // Time.update() themselves).

      // wave timer + runWave (GameState.update — fires WaveEvent)
      state.update();
      waves.update();

      // Java: Pathfinder runs on a dedicated thread with a per-update budget;
      // this port recomputes dirty flow fields synchronously, throttled.
      Pathfinder.update();

      // Java Logic.java L581-583: objectives update after the team-AI pass
      // and BEFORE updateEntities — so world processors (buildings, updated
      // below) observe this tick's flagsAdded only next tick, like vanilla.
      if (!state.isEditor) {
        objectivesRuntime.update();
      }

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
    // Java Logic.updateEntities order: units → power graphs → buildings →
    // bullets (+ collide) — effects are part of Java's Groups.all, running
    // before units; the port's merged entity updates keep the same relative
    // order and append the flat effect list at the end.

    // units (Java: Groups.unit.update()) — snapshot: updates can spawn/remove
    const units = Groups.unit.all.slice();
    for (let i = 0; i < units.length; i++) {
      const unit = units[i];
      // Java Groups.unit.update runs DEAD-but-added units until remove():
      // UnitComp's wreck fall simulation (unit.ts updateUnitCompTail,
      // UnitComp.java L783-810) needs these frame updates. updateController
      // is already gated on !dead inside Unit.update (UnitComp.java L839).
      if (!unit.added) continue;
      guarded(unit.id, () => unit.update());
    }

    if (!state.isEditor) {
      // power graphs (Java: Groups.powerGraph.update())
      const graphs = new Set<PowerGraph>();
      for (const build of world.builds()) {
        if (build.power !== null && build.power.graph !== null) graphs.add(build.power.graph);
      }
      for (const graph of graphs) {
        graph.update();
      }

      // buildings (Java: Groups.build.update())
      const builds = world.builds();
      for (let i = 0; i < builds.length; i++) {
        const build = builds[i];
        if (build.dead || !build.added) continue;
        guarded(build.id, () => build.update());
      }
    }

    // bullets (Java: Groups.bullet.update() + collide(); collision runs inside
    // update() here — same hitbox math, same frame)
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
    // Java Logic.checkGameState (L327-373): campaign maps do not have a
    // 'win' state — killing the wave team CAPTURES the sector instead.
    if (state.isCampaign) {
      // gameover only when cores are dead (L330-333)
      if (state.teams.playerCores().length === 0 && !state.gameOver) {
        state.gameOver = true;
        Events.fire(new GameOverEvent(state.rules.waveTeam));
      }

      // check if there are no enemy spawns (L335-339)
      if (state.rules.waves &&
        waves.getSpawns().length + state.teams.get(state.rules.waveTeam).cores.length <= 0) {
        state.rules.waves = false;
      }

      // win wave finished, or attack-mode sector cleared (L341-358)
      if (
        (state.rules.waves && state.enemies === 0 && state.rules.winWave > 0 &&
          state.wave >= state.rules.winWave && !waves.isSpawning()) ||
        (state.rules.attackMode && !state.rules.waveTeam.isAlive())
      ) {
        // Java Logic.java L346-353 — presets with attackAfterWaves (erekir
        // "intersect", SectorPresets.java L179-182 — the port defines it in
        // content/planets.ts L389-392) do NOT capture outright when the win
        // wave is cleared: the sector switches to ATTACK MODE to destroy the
        // remaining enemy cores first, and is only captured by the
        // `attackMode && !waveTeam.isAlive()` arm above. (W20R-F1 D2 — this
        // branch was previously missing and intersect captured at wave 9.)
        const preset = findSectorPreset();
        if (preset !== null && preset.attackAfterWaves && !state.rules.attackMode) {
          // activate attack mode to destroy cores after waves are done
          state.rules.attackMode = true;
          state.rules.waves = false;
          // Call.setRules(state.rules) — NetClient.java L429-431 assigns
          // state.rules (no-op in singleplayer beyond the mutations above).
        } else {
          this.sectorCapture();
        }
      }
      return;
    }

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

  /**
   * Logic.sectorCapture (Logic.java L394-425, @Remote server): the sector has
   * been conquered — waves get disabled, the capture is recorded (SectorCapture
   * event → research auto-unlocks + the HUD "Sector Captured!" announce),
   * attack mode ends, world processors are disabled and the in-map objectives
   * are cleared. Java also re-saves the sector base here (control.saves
   * .saveSector); the port's capture marking (markSectorBase) already covers
   * the persistence-relevant part.
   */
  sectorCapture(): void {
    // the sector has been conquered - waves get disabled
    state.rules.waves = false;

    if (state.rules.sector === null) {
      // disable attack mode
      state.rules.attackMode = false;
      return;
    }

    const current = parseSectorKey(state.rules.sector);
    // wasCaptured = true + Events.fire(SectorCaptureEvent) (research.ts
    // captureSector — the port's Sector.info analog).
    if (current !== null) captureSector(current.planet, current.id);

    // disable attack mode
    state.rules.attackMode = false;

    // map is over, no more world processor objective stuff
    state.rules.disableWorldProcessors = true;

    // Call.clearObjectives (NetClient.java L452-455)
    objectivesRuntime.clearObjectives();

    // save, just in case (Java Logic.java L416-418: !headless && !net.client()
    // → control.saves.saveSector(state.rules.sector)). W19-A9 rebuild of the
    // lost W18-A10 fix: persist the capture state IMMEDIATELY (items bank +
    // bestCoreType + wave — research.ts saveSectorAtCapture, same keys as
    // bankCurrentSectorItems) so a hard page reload between capture and run
    // end cannot lose it; the later run-end bank still overwrites (the hook
    // does not arm bankedRunKey).
    saveSectorAtCapture();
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
    // Java PlayEvent listener (Logic.java L91-102, fired above): weather
    // cooldown shuffle (type/weather.ts) + "//tick resets on new save play"
    // — the tag-loaded tick (e.g. GZ's saved 338.16) starts the run at 0.
    state.tick = 0;

    // add starting items (Java Logic.java L276-289). Campaign skip gate
    // (Logic.java L277):
    //   !state.isCampaign() || !sector.planet.allowLaunchLoadout
    //   || (sector.preset != null && sector.preset.addStartingItems)
    // — serpulo (allowLaunchLoadout = true, Planets.java L140) does NOT get
    // the default loadout (the launch dialog's chosen loadout is used there
    // in vanilla) except for presets with addStartingItems (groundZero,
    // SectorPresets.java L24); erekir (Planet default false) and custom games
    // always get it. The port resolves planet/preset from the sector key
    // ("planetName-sectorId") via the content tables, same convention as
    // research.presetHasBase.
    const sectorKey = parseSectorKey(state.rules.sector);
    let addLoadout = true;
    if (state.isCampaign && sectorKey !== null) {
      const planet = content.getByName<Planet>(ContentType.planet, sectorKey.planet);
      const preset = findSectorPreset(sectorKey);
      addLoadout = !(planet !== null && planet.allowLaunchLoadout) || (preset !== null && preset.addStartingItems);
    }
    // W12-F7b C7 / W13-A1 re-entry gate: a banked item storage for this
    // sector means it was played before (bank written on run end, research.ts
    // ResetEvent listener). Java re-entry loads the sector SAVE instead of
    // running the fresh-sector path — Control.playSector (Control.java
    // L452-458) slot.load()s the save (buildings + core items) and never
    // calls logic.play(), so the loadout is NOT re-applied. The gate MUST be
    // bank-key existence (settings.has), NOT hasSectorBase — the PlayEvent
    // listener above already marked the base BEFORE this block runs, so a
    // hasSectorBase gate would skip the loadout on FIRST entry too and starve
    // fresh sectors (F7b hazard #1).
    const bankExists = state.isCampaign && sectorKey !== null && hasSectorItems(sectorKey.planet, sectorKey.id);
    if (addLoadout && !bankExists) {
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
    }

    // Re-entry: restore the banked core items. The port re-loads the preset
    // map instead of a sector save, so the bank (written when the previous
    // run ended) is re-seeded here. Java equivalent = loading the save's core
    // ItemModule / SectorInfo.updateState (SectorInfo.java L186-194):
    // `entity.items.clear(); entity.items.add(items); clamp to
    // storageCapacity` — clear first so the fresh map's authored core items
    // never stack on top of the bank (F7b hazard #2: loadout skipped, or the
    // items would double).
    if (bankExists && sectorKey !== null) {
      const bank = loadSectorItems(sectorKey.planet, sectorKey.id);
      // Java reads state.rules.defaultTeam.core() (Team.items(), Team.java
      // L83-85) — the ONE shared core module (CoreBuild.onProximityUpdate
      // shares `items` across all the team's cores), which is also what the
      // bank was snapshotted from.
      const core = state.rules.defaultTeam.core() as Building | null;
      if (core !== null && core.items !== null) {
        const storageCapacity = (core as unknown as { storageCapacity?: number }).storageCapacity ?? 0;
        core.items.clear();
        for (const name of Object.keys(bank)) {
          const item = content.getByName<Item>(ContentType.item, name);
          if (item == null) continue;
          // Java: items.add clamped to storageCapacity (SectorInfo L193-194)
          core.items.add(item, Math.max(Math.min(bank[name] ?? 0, storageCapacity - core.items.get(item)), 0));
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
    // Java fires WorldLoadEvent (Logic.java L96-125 campaign overrides) with
    // the sector already set; our event fires earlier, so run the body here
    // where the FINAL rules are assigned (W12-R7 D2).
    applyCampaignOverrides();
    if (map !== null) state.map = map;
    // NOTE: no waveTimer forcing here — Java Logic.play (L267-275) only sets
    // the grace-period wavetime. Campaign maps keep their authored
    // `waveTimer:false` (the tutorial's world processors enable it — see the
    // header note); custom games already carry the mode preset's waveTimer
    // (dialogs.ts applyRules).
    state.gameOver = false;
    state.won = false;
    state.wave = 1;

    Events.fire(new SaveLoadEvent(false));

    this.play();

    // player unit + camera + input reset (Control/InputHandler.begin)
    control.begin();

    // music switch (SoundControl-lite; soundctl owns the full manager)
    //
    // W15-F1 re-entry gate: Java fires Trigger.newGame ONLY on the fresh-sector
    // / new-map paths — Control.playMap (L414: every custom game + editor
    // playtest) and Control.playNewSector (L586: first arrival at a sector —
    // L584 saves.saveSector creates the sector save right there). The sector
    // RE-ENTRY path (Control.playSector L452-551, `slot != null` save-load
    // branch) NEVER fires it — no landing cutscene, no prebuildBase fly-in, no
    // respawn delay, game music starts immediately. The port has no sector
    // saves; the research bank is the save-existence equivalent (bankOnRunEnd
    // writes it at every run end, removes it on a LOST run so a lost sector
    // re-enters fresh-with-cutscene — the same proxy logic.play's loadout
    // gate uses, W13-A1), so a banked campaign sector = Java's save-load
    // re-entry = do not fire newGame (launchanim's landing listener stays
    // silent; prebuildBase blocks stand as-placed like a loaded save).
    {
      const sectorKey = parseSectorKey(state.rules.sector);
      if (!(sectorKey !== null && hasSectorItems(sectorKey.planet, sectorKey.id))) {
        Events.fireTrigger(Trigger.newGame);
      }
    }
  }

  /** Logic.runWave (state.runWave already routes to the WaveSpawner). */
  runWave(): void {
    state.runWave();
    // the waveSpawn sound fires from the WaveEvent listener (Java Control),
    // see waves.ts — playing it here as well would double it.
  }

  /** Logic.skipWave. */
  skipWave(): void {
    this.runWave();
  }

  /** Logic.reset: clear all entities + state, return to menu. */
  reset(): void {
    // W13-A1 (C7): bank the campaign sector's core items BEFORE the world is
    // cleared — world.clear() below unregisters the cores, so the ResetEvent
    // that state.reset() fires at the end would snapshot an empty team. Java
    // captures the sector save at every run end BEFORE Logic.reset runs
    // (Control.playSector L437-440 saves the current sector first;
    // Control.dispose saves on exit). Idempotent per run (run-key guard in
    // research.bankOnRunEnd), so the later ResetEvent is a no-op here.
    bankOnRunEnd();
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

// Pathfinder needs the wave spawner's spawn tiles for the default-team
// field (Java: spawner.getSpawns()); bound once at module load.
Pathfinder.bindSpawns(() => waves.getSpawns());

// Java Logic static initializer, Events.on(WorldLoadEvent) campaign
// overrides (Logic.java L96-125): campaign sectors force the campaign rule
// set (no editing, processors not player-linkable) and apply the planet's
// enemy modifiers — erekir: waveTeam malis buildSpeedMultiplier ×= 0.4 +
// infinite items/fill (enemyInfiniteItems default true; Planets.java L74-84).
// W12-R7 D2: the port's world-load event fires BEFORE state.rules carries
// the sector (map-tag rules only), so this body ALSO runs from beginRun
// after the final rules assignment. Idempotent per Rules object — the
// multiplicative planet modifiers must not double-apply.
function applyCampaignOverrides(): void {
  if (!state.isCampaign) return;
  const rules = state.rules as GameRules & { __campaignOverridesApplied?: boolean };
  if (rules.__campaignOverridesApplied) return;
  rules.__campaignOverridesApplied = true;

  // enable building AI on campaign unless the preset disables it
  rules.coreIncinerates = true;
  rules.infiniteResources = false;
  rules.allowEditRules = false;
  rules.allowEditWorldProcessors = false;
  rules.worldProcessorPlayerLink = false;

  const planet = content.getByName<Planet>(ContentType.planet, state.getPlanet());
  if (planet != null) {
    const wave = rules.teams.get(rules.waveTeam);
    if (planet.enemyInfiniteItems) {
      wave.infiniteResources = true;
      wave.fillItems = true;
    }
    wave.buildSpeedMultiplier *= planet.enemyBuildSpeedMultiplier;

    if (planet.enemyFactoryActivationDelay > 0 && wave.unitFactoryActivationDelay === 0) {
      wave.unitFactoryActivationDelay = planet.enemyFactoryActivationDelay;
    }
  }
}

Events.on(WorldLoadEvent, applyCampaignOverrides);

// ---------------------------------------------------------------------------
// W20R-F1 (R8 D7): Java Logic constructor stats listeners — Logic.java
// L202-216 (BlockDestroyEvent) and L228-234 (UnitCreateEvent). The port's
// other stats counters are already wired (buildingsBuilt/buildingsDeconstructed
// + placedBlockCount: buildblock.ts/plans.ts; enemyUnitsDestroyed: unit.ts;
// coreItemCount: storage.ts; wavesLasted: gameOver below); these three were
// missing, so the game-over panel always showed 0 for them. The Java
// checkCampaignStats() planet-stats mirror is covered by the research bank
// system — not ported (documented gap, see the SectorCaptureEvent note below).
// ---------------------------------------------------------------------------

// Java: Events.on(BlockDestroyEvent.class, e -> { if(e.tile.team() ==
// state.rules.defaultTeam){ state.stats.buildingsDestroyed++; } else {
// state.stats.destroyedBlockCount.increment(e.tile.block()); } })
Events.on(BlockDestroyEvent, (e) => {
  const build = (e.tile as { build?: { team: Team; block?: { name?: string } | null } | null } | null)?.build ?? null;
  if (build == null) return;
  if (build.team === state.rules.defaultTeam) {
    state.stats.buildingsDestroyed++;
  } else {
    // "...should derelict blocks count as 'destroyed'? technically, they
    // could be destroyed by the enemy, but that is very rare" — yes, they do.
    const block = build.block;
    if (block != null && block.name != null) {
      state.stats.destroyedBlockCount[block.name] = (state.stats.destroyedBlockCount[block.name] ?? 0) + 1;
    }
  }
});

// Java: Events.on(UnitCreateEvent.class, e -> { if(e.unit.team ==
// state.rules.defaultTeam){ state.stats.unitsCreated++; } })
Events.on(UnitCreateEvent, (e) => {
  if (e.unit.team === state.rules.defaultTeam) {
    state.stats.unitsCreated++;
  }
});

// ---------------------------------------------------------------------------
// W17-A12 (R9-24): Java Logic.java L133-166 — the SectorCaptureEvent listener.
// (1) the played sector's wave-team buildings turn derelict + its units die
//     (Teams.java TeamData.destroyToDerelict L328-362, scheduleDerelict
//     L396-409: privileged blocks stay, cores are killed, others become
//     Team.derelict with a 20% 0-6s delayed kill, units die within 0-5s);
// (2) the planet's sectorCaptureReplacements floors swap on capture
//     (Planets.java L158-161 — serpulo: metal-tiles-12→11, metal-tiles-6→10).
// Java additionally calls planet.generator.onSectorCaptured (procedural
// generator lifecycle) and increments PlanetStats.sectorsCaptured — neither
// is ported (no planet-generator sector hooks / planet stats); documented gaps.
// ---------------------------------------------------------------------------

/** Teams.java TeamData.destroyToDerelict (L328-362) — wave-team wipe. */
function destroyToDerelict(team: Team): void {
  // no remaining blocks, cease building if applicable (L337: plans.clear())
  team.data().plans.length = 0;

  // convert all team tiles to neutral, randomly killing them (L339-350)
  for (const b of world.builds()) {
    if (b.team !== team || b.block === null || b.block.privileged) continue;

    if (b instanceof CoreBuild) {
      b.kill();
    } else {
      // scheduleDerelict (L396-409): batched Call.setTeams(..., derelict) —
      // every scheduled build switches team — plus Mathf.chance(0.2) delayed
      // kill. (The UnitPayload destroyPayload call is not ported: the payload
      // system has no destroyPayload hook yet.)
      b.changeTeam(Team.derelict);
      if (Mathf.random() < 0.2) {
        const build = b;
        Time.run(Mathf.random(0, 60 * 6), () => {
          if (!build.dead) build.kill();
        });
      }
    }
  }

  // kill all units randomly (L352-358: Time.run(random(0, 60*5)) → u.kill())
  for (const u of Groups.unit.all.slice()) {
    if (u.team !== team) continue;
    const unit = u;
    Time.run(Mathf.random(0, 60 * 5), () => {
      if (unit.team === team && !unit.dead) unit.kill();
    });
  }
}

Events.on(SectorCaptureEvent, (e) => {
  // singleplayer: the !net.client() guards are always true
  const ref = e.sector as { id?: number; planet?: string };
  const key = parseSectorKey(state.rules.sector);
  const played = key !== null && ref.id === key.id && state.isGame;

  if (played) {
    destroyToDerelict(state.rules.waveTeam);
  }

  // floor replacements (Java builds a block-id-keyed map when the indexer
  // reports the source floor present — a presence check, then eachTile)
  const planetName = ref.planet ?? (played ? key!.planet : null);
  if (planetName !== null) {
    const planet = content.getByName<Planet>(ContentType.planet, planetName);
    const replacements = planet?.sectorCaptureReplacements ?? {};
    const targets = new Map<string, Block>();
    for (const from of Object.keys(replacements)) {
      const to = content.getByName<Block>(ContentType.block, replacements[from]!);
      if (to !== null && to.isFloor()) targets.set(from, to);
    }
    if (targets.size > 0) {
      world.tiles.eachTile((t) => {
        const to = targets.get(t.floor.name);
        if (to !== undefined && to !== t.floor) t.setFloor(to);
      });
    }
  }
});

export default logic;
