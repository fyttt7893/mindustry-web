/**
 * Game start/stop flow — the web-port composition of mindustry.core.Control
 * (control.playMap / control.saves.loadSector subset) and Logic.reset.
 *
 * `startGame(map, opts)`:
 *   1. resets state,
 *   2. loads the world either from a map file (MapIO.loadMap → SaveIO.load,
 *      identical reader path) or through the bound world generator
 *      (W4-G `generateWorld`; falls back to a shuffled built-in map),
 *   3. applies the rules, sets the map info + wave timer,
 *   4. switches state to playing, hides the menu UI, shows the HUD and calls
 *      `control.begin()` (W4-S InputHandler contract),
 *   5. switches the music to a random game track (SoundControl-lite).
 *
 * Sibling contracts defined here (import exactly, do not redefine):
 *   - `control` (W4-S): pickBlock/isPlacing/cancelPlace/begin — call
 *     `bindControl()` from input/inputhandler.ts; a no-op fallback is
 *     installed until then so the UI compiles + runs standalone.
 *   - `generateWorld` (W4-G): call `bindWorldGenerator()`.
 */
import { Core } from '@/game/core';
import { state, State, GameRules, Gamemode, apply as applyGamemode } from '@/game/mindustry/core/state';
import { Events, ResetEvent, WorldLoadEvent } from '@/game/mindustry/core/events';
import { world } from '@/game/mindustry/world/world';
import { MapIO } from '@/game/mindustry/io/mapio';
import { maps } from '@/game/mindustry/maps/maps';
import type { GameMap } from '@/game/mindustry/maps/maps';
import { worldLoad } from '@/game/mindustry/core/loadrenderer';
import { bundle } from '@/game/mindustry/core/bundles';
import { getMusic, Musics, initAudioManifest, type Music } from '@/game/arc/audio/audio';
import { UI } from '@/game/mindustry/ui/ui';
import { renderer } from '@/game/mindustry/graphics/renderer';
import type { Block } from '@/game/mindustry/world/block';

// ---------------------------------------------------------------------------
// Control contract (W4-S input/inputhandler.ts)
// ---------------------------------------------------------------------------

/** The `control` API the UI uses (mindustry.core.Control subset). */
export interface ControlApi {
  /** Selects a block for placement (InputHandler.block = block). */
  pickBlock(block: Block | null): void;
  /** The block currently selected for placement (null = none). */
  selectedBlock(): Block | null;
  isPlacing(): boolean;
  cancelPlace(): void;
  /** Called after a world is loaded (input reset, camera positioning). */
  begin(): void;
  /** Java control.input.panCamera (DesktopInput.java L965-969): force the
   * camera to a position and keep it there (minimap click/drag pan). */
  panCamera(x: number, y: number): void;
}

/** No-op fallback control (real one is installed by W4-S via bindControl). */
const fallbackControl: ControlApi = {
  pickBlock(_block: Block | null): void { /* W4-S binds the real handler */ },
  selectedBlock(): Block | null { return null; },
  isPlacing(): boolean { return false; },
  cancelPlace(): void { /* noop */ },
  begin(): void { /* noop */ },
  panCamera(_x: number, _y: number): void { /* noop */ },
};

let controlImpl: ControlApi = fallbackControl;

/**
 * The control singleton used by the UI (mindustry.control). Delegates to the
 * implementation installed by W4-S (bindControl); no-op until then.
 */
export const control: ControlApi = {
  pickBlock(block: Block | null): void { controlImpl.pickBlock(block); },
  selectedBlock(): Block | null { return controlImpl.selectedBlock(); },
  isPlacing(): boolean { return controlImpl.isPlacing(); },
  cancelPlace(): void { controlImpl.cancelPlace(); },
  begin(): void { controlImpl.begin(); },
  panCamera(x: number, y: number): void { controlImpl.panCamera(x, y); },
};

/** W4-S entry point: installs the real control implementation. */
export function bindControl(impl: ControlApi): void {
  controlImpl = impl;
}

// ---------------------------------------------------------------------------
// World generator contract (W4-G gen/generators.ts)
// ---------------------------------------------------------------------------

export interface GenerateWorldOptions {
  width: number;
  height: number;
  seed: number;
  planet?: string;
  /** Campaign sector identity (W18-A10 — Java World.loadSector): the
   *  generator uses sector.id as the rand seed, sector.threat as the
   *  difficulty and the REAL SectorRect basis instead of a synthesized
   *  patch. Flows verbatim into GenOptions.sector (gen/generators.ts). */
  sector?: {
    id: number;
    difficulty: number;
    center: { x: number; y: number; z: number };
    top: { x: number; y: number; z: number };
    right: { x: number; y: number; z: number };
  };
}

export type GenerateWorldFn = (opts: GenerateWorldOptions) => Promise<void>;

let generateWorldImpl: GenerateWorldFn | null = null;

/** W4-G entry point: installs generateWorld(opts). */
export function bindWorldGenerator(fn: GenerateWorldFn): void {
  generateWorldImpl = fn;
}

// ---------------------------------------------------------------------------
// Music (SoundControl-lite)
// ---------------------------------------------------------------------------

const GAME_TRACKS = ['game1', 'game2', 'game3', 'game4', 'game5', 'game6', 'game7', 'game8', 'game9'];
let currentTrack: string | null = null;

function playMusic(name: string): void {
  if (currentTrack === name) return;
  for (const key of Object.keys(Musics)) {
    if (key !== name) Musics[key]?.stop();
  }
  currentTrack = name;

  const attempt = (track: Music): void => {
    track.load()
      .then(() => {
        if (currentTrack === name) track.play();
      })
      .catch(() => { /* music unavailable — stay silent */ });
  };

  const track = getMusic(name);
  if (Musics[name] === track) {
    attempt(track);
  } else {
    // getMusic returned a silent placeholder — the sound manifest is still
    // loading. Wait for it, then play the real track it registered.
    void initAudioManifest()
      .catch(() => { /* already logged by the audio module */ })
      .then(() => {
        if (currentTrack !== name) return;
        const real = Musics[name];
        if (real == null) return;
        for (const key of Object.keys(Musics)) {
          if (key !== name) Musics[key]?.stop();
        }
        attempt(real);
      });
  }
}

/** Menu music loop (music/menu.ogg). */
export function playMenuMusic(): void {
  playMusic('menu');
}

/** Random game track (SoundControl.playRandomGameMusic-lite). */
export function playGameMusic(): void {
  const name = GAME_TRACKS[Math.floor(Math.random() * GAME_TRACKS.length)];
  playMusic(name);
}

// ---------------------------------------------------------------------------
// Start / quit
// ---------------------------------------------------------------------------

export interface StartGameOptions {
  /** Rules override (already gamemode-applied + map-overlaid by the caller). */
  rules?: GameRules;
  /** Seed for generated maps. */
  seed?: number;
  /** Generated map size (used when map is null). */
  width?: number;
  height?: number;
  /** Gamemode used when picking a random fallback map. */
  mode?: Gamemode;
  /** Playtesting an editor map (skips save registration). */
  playtesting?: boolean;
  /** Campaign numbered-sector generation (W18-A10 — Java World.loadSector,
   *  World.java L265-296): drives the bound planet generator with the sector
   *  identity + real SectorRect; mapName becomes state.map.name (Java
   *  World.setSectorRules L311: "<planet>; Sector <id>"). */
  sectorGen?: SectorGenOptions;
}

/** The campaign sector-generation payload (see StartGameOptions.sectorGen). */
export interface SectorGenOptions {
  planet: 'serpulo' | 'erekir';
  sectorId: number;
  /** Java Sector.threat — the generator difficulty. */
  difficulty: number;
  /** Java SectorRect basis (Sector.makeRect): center + tangent top/right. */
  center: { x: number; y: number; z: number };
  top: { x: number; y: number; z: number };
  right: { x: number; y: number; z: number };
  /** state.map.name for the run. */
  mapName: string;
}

/**
 * Java World.loadMap's invalid-map error (World.java L350-392): carries the
 * already-localized bundle message ("@map.invalid" / "@map.nospawn"[.pvp/
 * .attack]). W15-P1 (R2 HIGH#1): thrown from the load/contentcreate stages
 * below; dialogs.ts recoverFromMapLoadError (W15-F10b) catches it, shows the
 * message and returns to the menu — the two compose (detection at load,
 * recovery in the UI layer) instead of duplicating Java's post-back-to-menu.
 */
export class InvalidMapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidMapError';
  }
}

/** Loads a map (or generated/random map) and enters the game. */
export async function startGame(map: GameMap | null, opts: StartGameOptions = {}): Promise<void> {
  const scene = Core.scene;

  // Java: control.playMap → ui.loadAnd("@loading", runnable) — the loading
  // screen covers the screen while the world loads/generates. The runnable's
  // body (logic.reset → world.loadMap → rules → logic.play) is split into the
  // staged progress below; each stage is one virtual "asset" so the chevron
  // band, the `[[ map ]]` center text and the `NN%` status advance like the
  // desktop AssetManager-driven screen (mindustry/core/loadrenderer.ts).
  const mapKey = 'maps/' + (map !== null && map.fi !== null ? map.fi.name() : 'generated.msav');
  let loadedMap: GameMap | null = map;
  let rules: GameRules;

  await worldLoad.run([
    {
      key: 'system',
      status: 'Loading...',
      run: () => {
        state.reset();
        // Java World.setSectorRules #1 (World.java L265-297): the sector's
        // rules are assigned BEFORE generate/load so anything reading
        // state.rules.sector during the load (fog, mapArea, objectives)
        // sees it. Campaign launchSector passes final opts.rules (W12-R7 D2).
        if (opts.rules != null) state.rules = opts.rules;
      },
    },
    {
      key: mapKey,
      status: map !== null && map.fi !== null ? 'Loading map' : 'Generating world',
      run: async () => {
        if (loadedMap !== null && loadedMap.fi !== null) {
          // map file: identical reader path as saves (MapIO.loadMap → SaveIO.load)
          try {
            await MapIO.loadMap(loadedMap.fi, world.context);
          } catch (e) {
            // Java World.loadMap L350-357: catch → ui.showErrorMessage(
            // "@map.invalid") + post state.set(menu) + invalidMap = true.
            // The throw routes to recoverFromMapLoadError (menu return).
            console.error('[game] map load failed', e);
            world.setInvalidMap(true);
            // W27-A2R F5: a mid-read failure leaves the world HALF-LOADED —
            // readMap's finally already ran context.end(), so the tiles and
            // buildings read so far stay registered in the world/team lists.
            // Clear it so no half-load residue (stale team buildings,
            // orphaned multiblock proxies — the W27-A1 S2 "pass-0 连清"
            // upstream) leaks into the next startGame or render frame: the
            // campaign launch site swallows this rejection
            // (dialogs-campaign.ts `.then(resolve, resolve)`) and would
            // otherwise carry the residue; the custom-game site's
            // logic.reset() → world.clear() is idempotent with this.
            world.clear();
            throw new InvalidMapError(bundle.format('map.invalid'));
          }
        } else {
          // generated map (W4-G) or shuffled built-in fallback
          let generated = false;
          if (generateWorldImpl != null) {
            await generateWorldImpl({
              width: opts.width ?? 250,
              height: opts.height ?? 250,
              seed: opts.seed ?? Math.floor(Math.random() * 100000),
              planet: opts.sectorGen?.planet,
              sector: opts.sectorGen != null ? {
                id: opts.sectorGen.sectorId,
                difficulty: opts.sectorGen.difficulty,
                center: opts.sectorGen.center,
                top: opts.sectorGen.top,
                right: opts.sectorGen.right,
              } : undefined,
            });
            generated = true;
          }
          if (!generated) {
            const fallback = maps.getNextMap(opts.mode ?? Gamemode.survival, null);
            if (fallback != null && fallback.fi != null) {
              loadedMap = fallback;
              // W27-A2R F5: the shuffled built-in fallback map reads through
              // the same save reader — same half-load guard as above.
              try {
                await MapIO.loadMap(fallback.fi, world.context);
              } catch (e) {
                console.error('[game] fallback map load failed', e);
                world.setInvalidMap(true);
                world.clear();
                throw new InvalidMapError(bundle.format('map.invalid'));
              }
            } else {
              throw new Error('game: no maps available and no world generator bound (W4-G)');
            }
          }
        }
      },
    },
    {
      key: 'contentcreate',
      status: 'Preparing world',
      run: () => {
        // rules: caller-provided > map-applied-gamemode defaults
        rules = opts.rules ?? (loadedMap !== null
          ? loadedMap.applyRules(opts.mode ?? Gamemode.survival)
          : applyGamemode(opts.mode ?? Gamemode.survival, new GameRules()));

        state.map = loadedMap !== null
          ? { name: loadedMap.name(), tags: Object.fromEntries(loadedMap.tags), width: loadedMap.width, height: loadedMap.height, spawns: loadedMap.spawns, teams: loadedMap.teams.size }
          : { name: opts.sectorGen?.mapName ?? 'Generated Map', tags: {} };

        // Java World.loadMap L358-392 (non-headless): invalidMap reset per
        // load, then the core-count validation — no defaultTeam cores &&
        // !pvp → "@map.nospawn"; pvp with < 2 core teams →
        // "@map.nospawn.pvp"; attackMode with a coreless waveTeam →
        // "@map.nospawn.attack". Invalid → error dialog + back to menu
        // (here: throw → recoverFromMapLoadError, same recovery as load
        // failures — W15-P1, composes with W15-F10b).
        world.setInvalidMap(false);
        if (state.teams.cores(rules.defaultTeam).length === 0 && !rules.pvp) {
          world.setInvalidMap(true);
          throw new InvalidMapError(bundle.format('map.nospawn', [rules.defaultTeam.coloredName()]));
        } else if (rules.pvp) {
          // pvp maps need two cores to be valid
          if (state.teams.getActive().filter((d) => d.hasCore()).length < 2) {
            world.setInvalidMap(true);
            throw new InvalidMapError(bundle.format('map.nospawn.pvp'));
          }
        } else if (rules.attackMode) {
          // attack maps need two cores to be valid
          if (rules.waveTeam.data().noCores()) {
            world.setInvalidMap(true);
            throw new InvalidMapError(bundle.format('map.nospawn.attack', [rules.waveTeam.coloredName()]));
          }
        }

        // NOTE: no WorldLoadEvent fire here — world.ts's loadMap finalize
        // already fired it (Java fires exactly once per load; the duplicate
        // was W12-R7 D2). The campaign overrides run from logic.beginRun
        // where state.rules is final.

        // switch UI
        if (scene != null) UI.hideAll(scene);
      },
    },
    {
      key: mapKey,
      status: 'Starting game',
      run: async () => {
        // W17-A12 (R9-21): Java Control.playMap (L417-419) —
        // `if(playtest) state.playtestingMap = map;` before logic.play().
        // The playtest flag comes from the editor's Play Test (MapPlayDialog
        // show(map, true)); quitting or losing the playtest then resumes the
        // EDITOR (PausedDialog.checkPlaytest → ui.editor.resumeAfterPlaytest)
        // instead of the main menu. state.reset() above cleared the field —
        // assign AFTER it, exactly like Java assigns after logic.reset().
        state.playtestingMap = opts.playtesting === true && state.map != null
          ? state.map
          : null;
        // Java Control.playMap tail: state.rules = rules → logic.play() →
        // Trigger.newGame → state.set(playing). beginRun does exactly this:
        // wave/gameOver reset, loadout items into cores, 2x waveSpacing grace
        // timer, PlayEvent, player unit spawn (control.begin) + Trigger.newGame.
        // (Dynamic import: logic → inputhandler → this module is a static cycle.)
        const { logic } = await import('@/game/mindustry/game/logic');
        logic.beginRun(null, rules);
      },
    },
    {
      key: mapKey,
      status: 'Ready',
      run: () => {
        UI.showHUD();
        // W14-A3b: while the sector-landing cutscene is playing, the random
        // game track must NOT start over the land music (Musics.land, started
        // by launchanim.ts at Trigger.newGame). Java's SoundControl fades out
        // the previous track and its ambient scheduler only starts a random
        // track once nothing is playing; the port's approximation starts the
        // game track when the cutscene ends (CoreLaunchAnimator.endLaunch).
        if (!renderer.isCutscene()) playGameMusic();
      },
    },
  ]);
}

/** Load an existing save file into the world and resume. */
export async function loadSave(fi: import('@/game/arc/files/fi').Fi): Promise<void> {
  const scene = Core.scene;
  // Java: LoadDialog.runLoadSave → ui.loadAnd(...) — same loading screen.
  const key = 'maps/' + fi.name();
  await worldLoad.run([
    {
      key: 'system',
      status: 'Loading...',
      run: () => {
        state.reset();
      },
    },
    {
      key,
      status: 'Loading save',
      run: async () => {
        const { SaveIO } = await import('@/game/mindustry/io/saveio');
        await SaveIO.load(fi, world.context);
        state.rules.editor = false;
        state.set(State.playing);
      },
    },
    {
      key,
      status: 'Starting game',
      run: () => {
        if (scene != null) UI.hideAll(scene);
        UI.showHUD();
        controlImpl.begin();
        playGameMusic();
      },
    },
  ]);
}

/** Logic.reset + return to menu (PausedDialog.runExitSave). */
export async function quitToMenu(): Promise<void> {
  const scene = Core.scene;
  if (scene != null) UI.hideAll(scene);
  UI.hideHUD();
  state.reset(); // fires ResetEvent + StateChangeEvent(menu)
  playMenuMusic();
}

// stop menu music switching helper for tests
export function currentMusic(): string | null {
  return currentTrack;
}

void ResetEvent;
