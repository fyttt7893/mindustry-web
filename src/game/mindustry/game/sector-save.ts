/**
 * Campaign sector saves — port of the sector-slot part of mindustry.game.Saves
 * plus the save/load decisions around it (Mindustry v159.7).
 *
 * Java source map (all 1:1 unless noted):
 * - Saves.getSectorFile   (Saves.java L249-251): saves/sector-&lt;planet&gt;-&lt;id&gt;.msav
 * - Saves.saveSector      (Saves.java L253-263): create slot + setAutosave(true) + save
 * - Saves.update          (Saves.java L204-235): autosave every `saveinterval`
 *                         seconds (default 60 — SettingsMenuDialog.java L374
 *                         `game.sliderPref("saveinterval", 60, 10, 5*120, 10)`)
 * - SaveSlot.save         (Saves.java L330-341): SaveIO.save(file) — the FULL
 *                         .msav (map tiles + buildings + units + team plans +
 *                         rules/wave/tick + the player position "viewpos" tag)
 * - Control.playNewSector (Control.java L583-584): logic.play() is immediately
 *                         followed by saves.saveSector(sector) on first arrival
 * - Control.playSector    (Control.java L437-440): the current sector is saved
 *                         BEFORE switching to another one
 * - Control.playSector    (Control.java L452-558): re-entry with an existing
 *                         slot.load()s the save instead of generating a fresh
 *                         map; a corrupted slot is deleted and the sector
 *                         regenerates (L553-559)
 * - Logic.sectorCapture   (Logic.java L416-418): "save, just in case" — the
 *                         sector is saved the moment it is captured
 * - Control.dispose       (Control.java L596-606): "try to save when exiting" —
 *                         SaveIO.save on application exit (web: pagehide)
 * - PausedDialog.runExitSave (PausedDialog.java L181-212): Esc-menu quit saves
 *                         the current slot when it is an autosave slot (sector
 *                         slots always are) before logic.reset(); no save on a
 *                         lost run (state.gameOver, L196)
 *
 * Storage: the same IndexedDB-backed Fi tree as the port's manual save slots
 * (Vars.saveDirectory, arc/files/fi.ts). The localStorage sector bank in
 * game/research.ts (items/bestCoreType/wave/base flags) is the SectorInfo
 * metadata analog and stays authoritative for it; every full save here also
 * refreshes it (research.saveSectorAtCapture — Java SaveVersion.writeMeta
 * L113-118 runs sector.info.prepare() before every campaign write).
 *
 * Deviations from Java (documented):
 * - The save/load decision for PRESET sectors is made inside MapIO.loadMap
 *   (io/mapio.ts) instead of Control.playSector — the port's launch flow
 *   (ui/dialogs-campaign.ts launchSector → startGame) has no Control layer to
 *   hook, and state.rules.sector is only ever set by campaign launches.
 * - A lost run DELETES the sector save (Java keeps it for the SectorDamage
 *   derelict re-entry simulation, Control.java L464-547, which is not ported);
 *   the port's existing lost-sector semantics are "re-enter fresh + loadout"
 *   (research.bankOnRunEnd's gameOver branch removes the bank), so the msav
 *   must go with it.
 * - The autosave timer only accumulates while the simulation is unpaused
 *   (Trigger.beforeGameUpdate does not fire under a dialog); Java keeps
 *   counting while paused (Saves.java L217). Fewer saves, never more.
 * - pagehide saves are best-effort: the deflate + IndexedDB writes are async
 *   and may not finish before the page dies (Java's dispose has the same
 *   best-effort character on hard kills; the autosave bounds the loss window).
 */

import { Fi } from '@/game/arc/files/fi';
import { Time } from '@/game/arc/util/time';
import { ContentType, content } from '@/game/mindustry/core/content';
import { Events, PlayEvent, ResetEvent, SectorCaptureEvent, Trigger } from '@/game/mindustry/core/events';
import { hasSectorBase, parseSectorKey, saveSectorAtCapture } from '@/game/mindustry/game/research';
import { SaveIO } from '@/game/mindustry/io/saveio';
import { state } from '@/game/mindustry/core/state';
import { Vars, appSettings } from '@/game/mindustry/core/vars';
import { world } from '@/game/mindustry/world/world';
import type { SectorPreset } from '@/game/mindustry/type/types';

// ---------------------------------------------------------------------------
// slot file
// ---------------------------------------------------------------------------

/** Java Saves.getSectorFile (Saves.java L249-251):
 * `saveDirectory.child("sector-" + sector.planet.name + "-" + sector.id + "." + saveExtension)`. */
export function getSectorSaveFile(planet: string, id: number): Fi {
  return Vars.saveDirectory.child(`sector-${planet}-${id}.${Vars.saveExtension}`);
}

/** Whether a full sector save exists (Java `sector.save != null`, Sector.java L33). */
export async function sectorSaveExists(planet: string, id: number): Promise<boolean> {
  return getSectorSaveFile(planet, id).exists();
}

/** Java SaveSlot.delete (Saves.java L487-500): the file and its -backup sibling. */
export async function deleteSectorSave(planet: string, id: number): Promise<void> {
  const fi = getSectorSaveFile(planet, id);
  await fi.delete().catch(() => undefined);
  await SaveIO.backupFileFor(fi).delete().catch(() => undefined);
}

// ---------------------------------------------------------------------------
// saving
// ---------------------------------------------------------------------------

/** Overlap guard (Java Saves.saving, L32/L220-228). */
let saving = false;

/**
 * Writes the FULL current game state to the launched sector's save slot.
 * Java SaveSlot.save (Saves.java L330-341) → SaveIO.save (SaveIO.java L39-52,
 * backup rotation): meta (rules/wave/tick/viewpos = player position,
 * SaveVersion.java L144) + map (tiles + buildings, L212-289) + entities
 * (units + team plans, L446-450) + markers + custom chunks.
 */
export async function saveCurrentSector(reason: string): Promise<boolean> {
  ensureListeners();
  const key = parseSectorKey(state.rules.sector);
  if (key === null) return false; // not in a campaign sector
  // Java PausedDialog.runExitSave L196 / Saves.update L217: never on a lost run.
  if (state.gameOver) return false;
  // No live world (menu / already cleared by logic.reset — the explicit quit
  // and switch paths save BEFORE the reset).
  if (!state.isGame || world.width() === 0) return false;
  // Java PausedDialog.checkPlaytest L170-177: "no exit save" for playtests.
  if (state.playtestingMap != null) return false;
  if (saving) return false;
  saving = true;
  try {
    await SaveIO.save(getSectorSaveFile(key.planet, key.id));
    // Java SaveVersion.writeMeta L113-118: campaign saves run
    // sector.info.prepare() + sector.saveInfo() before writing. The port's
    // SectorInfo analog is research.saveSectorAtCapture (core items +
    // bestCoreType + wave under the sector-* settings keys — the same writes
    // as bankCurrentSectorItems, deliberately not arming bankedRunKey).
    saveSectorAtCapture();
    return true;
  } catch (e) {
    console.error(`[sector-save] '${reason}' save failed for ${key.planet}-${key.id}`, e);
    return false;
  } finally {
    saving = false;
  }
}

// ---------------------------------------------------------------------------
// resuming
// ---------------------------------------------------------------------------

/**
 * Stashed save state for the in-startGame resume path. The preset-sector
 * resume rides the fresh launch pipeline (MapIO.loadMap interception), whose
 * tail (logic.beginRun) re-assigns launch rules / wave=1 / grace wavetime /
 * tick=0 / fresh stats; the loaded values are restored on the first game
 * tick (Java's slot.load branch never runs logic.play — Control.java
 * L548-551 just sets State.playing, so the save's values are authoritative).
 */
interface ResumeStash {
  rules: typeof state.rules;
  wave: number;
  wavetime: number;
  tick: number;
  stats: typeof state.stats;
}

let pendingResume: ResumeStash | null = null;

/**
 * The content-registered preset whose LAUNCH MAP FILE is `mapFi` — the exact
 * file dialogs-campaign.ts launchSector loads for a preset sector
 * (L1834: `maps/${planet.name}/${preset.name}.msav`; rules.sector at L1852
 * carries the launched sector's own grid id). W20-R2c fix: the original
 * numeric lookup (`p.sector === key.id`) compared the content presets'
 * Java originalPosition numbers (planets.ts: groundZero=15 …) against the
 * campaign dialog's sector grid ids (serpulo groundZero=170,
 * Planets.java L153 startSector=170 — Java remaps preset→sector via
 * planet data, SectorPreset.initialize L86-97 `data.presets.get(name,
 * sector)`; the port's SectorPreset.initialize keeps the raw number, so the
 * numeric pair never matches). Identity here must instead be the launch
 * pair the port actually produces: the preset MAP FILE + the launched
 * sector's rules.sector key, which is stable across re-entries of the same
 * sector — 1:1 with Java Control.playSector L452-458, where the resume
 * decision is `sector.save != null` on the LAUNCHED Sector object itself.
 */
function presetForSector(key: { planet: string; id: number }, mapFi: Fi): SectorPreset | null {
  const path = mapFi.path();
  return (content.byType(ContentType.sector) as SectorPreset[])
    .find((p) => p.planet !== null && p.planet.name === key.planet
      && `maps/${key.planet}/${p.name}.msav` === path) ?? null;
}

/**
 * Java Control.playSector L452-458 — the re-entry decision: `if(slot != null)
 * slot.load(world.makeSectorContext(sector))` INSTEAD of loading a fresh map.
 * Called from MapIO.loadMap (io/mapio.ts): state.rules.sector is only ever
 * set by campaign launches (dialogs-campaign.ts L1618/L1675), so a non-null
 * sector key + the launched sector's own preset map file means this is a
 * campaign re-entry.
 *
 * Returns true when the sector save was loaded into the world (the caller
 * must NOT load the fresh map). Corrupted or core-less saves are deleted and
 * false is returned — the fresh load then runs, exactly like Java's
 * SaveException branch (Control.java L553-559) and hadNoCore branch (L464+).
 */
export async function tryResumeSectorSave(mapFi: Fi): Promise<boolean> {
  ensureListeners();
  if (state.isEditor || state.playtestingMap != null) return false;
  const key = parseSectorKey(state.rules.sector);
  if (key === null) return false;
  // presetForSector matches BY LAUNCH MAP FILE (see its header): the call
  // carries the same planet + the exact preset map the launch loads, so a
  // match here means "this launch is a re-entry of a captured preset
  // sector". Numbered sectors never call MapIO.loadMap (startGame's
  // sectorGen path), custom games and the editor never carry rules.sector,
  // so they can never reach this.
  const preset = presetForSector(key, mapFi);
  if (preset === null) return false;

  const fi = getSectorSaveFile(key.planet, key.id);
  if (!(await fi.exists())) return false;

  // Java Control.playSector L463: `hadNoCore = !sector.info.hasCore` — a lost
  // run's stale save (written before the cores died, so its CONTENT still has
  // cores) must NOT resume; Java falls to playNewSector (fresh + loadout) and
  // the slot is overwritten by the launch save. The port's meta equivalent of
  // sector.info.hasCore is the research bank's sector-base key — deleted by
  // bankOnRunEnd's gameOver branch (research.ts L850). W20-LEAD fix: without
  // this gate a lost sector re-entered the pre-loss world.
  if (!hasSectorBase(key.planet, key.id)) {
    await deleteSectorSave(key.planet, key.id);
    return false;
  }

  try {
    // Java SaveSlot.load (Saves.java L318-328): SaveIO.load(file, context) —
    // restores tiles/buildings/units/rules/wave/tick and the player position
    // (viewpos → inputhandler.begin camera + player-unit spawn).
    await SaveIO.load(fi, world.context);
  } catch (e) {
    console.error('[sector-save] corrupted sector save, regenerating sector', e);
    await deleteSectorSave(key.planet, key.id);
    return false;
  }

  // Stale save from a lost run the deletion missed: Java's hadNoCore outcome
  // is a fresh sector + loadout (Control.java L464-468 → playNewSector); the
  // port's fresh path runs when this returns false (startGame's state.reset
  // inside the subsequent MapIO.load cleans the stale world up).
  if (state.rules.defaultTeam.cores().length === 0) {
    await deleteSectorSave(key.planet, key.id);
    return false;
  }

  pendingResume = {
    rules: state.rules,
    wave: state.wave,
    wavetime: state.wavetime,
    tick: state.tick,
    stats: state.stats,
  };
  return true;
}

/** Restores the loaded save's rules/wave/tick on the first game tick after an
 * in-startGame resume (see ResumeStash). Runs before state.update() within
 * the same logic.update (Trigger.beforeGameUpdate fires first, logic.ts
 * L109-132), so the wave timer never advances on the grace value. */
function applyPendingResume(): void {
  const stash = pendingResume;
  pendingResume = null;
  if (stash === null) return;
  state.rules = stash.rules;
  state.wave = stash.wave;
  state.wavetime = stash.wavetime;
  state.tick = stash.tick;
  state.stats = stash.stats;
}

/**
 * Standalone sector resume for launch flows OUTSIDE startGame's map stage
 * (numbered sectors — handoff API for ui/dialogs-campaign.ts launchSector).
 * Mirrors core/game.ts loadSave (the LoadDialog.runLoadSave flow: loading
 * screen → SaveIO.load → State.playing → control.begin → HUD + music), which
 * — unlike startGame — never runs logic.beginRun, so the save's rules/wave/
 * wavetime/tick/stats and core items are authoritative, 1:1 with Java's
 * slot.load branch (Control.java L452-551).
 *
 * Returns false when no save exists or it is corrupt/core-less (delete +
 * fresh path is the caller's job, e.g. startGame(null, { sectorGen })).
 */
export async function resumeSectorIntoWorld(planet: string, id: number): Promise<boolean> {
  ensureListeners();
  const fi = getSectorSaveFile(planet, id);
  if (!(await fi.exists())) return false;
  // Java Control.playSector L463 hadNoCore gate — same as tryResumeSectorSave
  // above: a lost run's stale save must not resume (fresh path instead).
  if (!hasSectorBase(planet, id)) {
    await deleteSectorSave(planet, id);
    return false;
  }
  // Dynamic import: core/game.ts imports io/mapio.ts which imports this module
  // — a static import would be a cycle (the dialogs.ts dynamic-import pattern).
  const { loadSave } = await import('@/game/mindustry/core/game');
  // Java Control.playSector L437-440: the CURRENT sector is saved before the
  // switch — happens at loadSave's state.reset() (ResetEvent listener below).
  try {
    await loadSave(fi);
  } catch (e) {
    console.error('[sector-save] corrupted sector save, regenerating sector', e);
    await deleteSectorSave(planet, id);
    return false;
  }
  if (state.rules.defaultTeam.cores().length === 0) {
    await deleteSectorSave(planet, id);
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// event wiring (lazy — the game/research.ts registerCampaignListeners pattern)
// ---------------------------------------------------------------------------

let listenersRegistered = false;

/** Java autosave accumulator (Saves.java L33/L217-231, in ticks). */
let autosaveTicks = 0;

function ensureListeners(): void {
  if (listenersRegistered) return;
  listenersRegistered = true;

  // Java Control.playNewSector (Control.java L583-584): logic.play() is
  // immediately followed by control.saves.saveSector(sector) — the sector
  // slot is created (and written) on FIRST arrival. queueMicrotask lets
  // logic.play() finish applying the loadout first (the loadout pass runs
  // synchronously right after Events.fire(PlayEvent), logic.ts).
  Events.on(PlayEvent, () => {
    if (pendingResume !== null) return; // re-entry: Control.playSector L452-551 never saves at entry
    if (!state.isCampaign || state.gameOver || state.playtestingMap != null) return;
    if (parseSectorKey(state.rules.sector) === null) return;
    queueMicrotask(() => {
      void saveCurrentSector('launch');
    });
  });

  // Java Logic.sectorCapture tail (Logic.java L416-418): "save, just in case"
  // — control.saves.saveSector(state.rules.sector) on every capture. The
  // metadata half already runs from logic.sectorCapture (research.ts
  // saveSectorAtCapture); this writes the full .msav.
  Events.on(SectorCaptureEvent, () => {
    if (!state.isCampaign || state.gameOver) return;
    if (parseSectorKey(state.rules.sector) === null) return;
    void saveCurrentSector('capture');
  });

  // Java Control.playSector L437-440: before switching sectors, the CURRENT
  // sector's slot is saved. Every launch path runs state.reset() while the
  // old world is still alive (startGame's system stage / loadSave / quitToMenu
  // — ResetEvent fires BEFORE the rules are cleared and before st=menu,
  // state.ts reset()), so the old sector is still readable here. Paths that
  // already cleared the world (logic.reset) are skipped — the explicit quit
  // hook saved before it. A lost run deletes the slot instead (see the
  // deviation note in the header — Java keeps it for SectorDamage, unported).
  Events.on(ResetEvent, () => {
    pendingResume = null;
    if (!state.isGame) return; // mid-load reset: the world no longer matches state.rules
    const key = parseSectorKey(state.rules.sector);
    if (key === null || state.playtestingMap != null) return;
    if (state.gameOver) {
      void deleteSectorSave(key.planet, key.id);
      return;
    }
    if (world.width() === 0) return;
    void saveCurrentSector('switch');
  });

  // Java Saves.update (Saves.java L204-235): autosave every `saveinterval`
  // seconds while a game with an autosave slot is running. Time.delta is in
  // ticks (1/60 s units — arc Time), so the threshold is seconds * 60.
  Events.run(Trigger.beforeGameUpdate, () => {
    if (pendingResume !== null) applyPendingResume();
    if (!state.isGame || state.gameOver || !state.isCampaign || state.playtestingMap != null) {
      autosaveTicks = 0; // Java L232-234: time = 0 when not saving
      return;
    }
    if (parseSectorKey(state.rules.sector) === null) {
      autosaveTicks = 0;
      return;
    }
    const delta = Time.delta;
    // clamp: a background-tab rAF burst can produce a huge first delta; Java's
    // Time.delta is capped by arc maxDelta the same way.
    if (Number.isFinite(delta) && delta > 0) autosaveTicks += Math.min(delta, 600);
    const intervalTicks = appSettings().getInt('saveinterval', 60) * 60;
    if (autosaveTicks > intervalTicks && !saving) {
      autosaveTicks = 0;
      void saveCurrentSector('autosave');
    }
  });

  // Java Control.dispose (Control.java L596-606): "try to save when exiting".
  // Best-effort on the web (see header deviations).
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => {
      if (!state.isGame || state.gameOver || !state.isCampaign) return;
      if (parseSectorKey(state.rules.sector) === null || world.width() === 0) return;
      void saveCurrentSector('dispose');
    });
  }
}
