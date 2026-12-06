/**
 * SoundControl — port of mindustry.audio.SoundControl (v159.7).
 *
 * SOURCE: /home/z/mindustry-ref/mindustry/core/src/mindustry/audio/SoundControl.java
 *
 * Responsibilities:
 * - music management: menu music, in-game music shuffle with fade transitions
 *   (the Java play()/playOnce()/silence() state machine), boss music after
 *   boss spawns, dark/ambient track selection;
 * - UI sound wiring: Button.clickSound (also wired by UI.load — the
 *   assignment here is idempotent) + the positional sound player used by the
 *   block behaviors (behavior-bridge registerSoundPlayer: pan + volume
 *   falloff relative to the camera), with Java Sounds name resolution
 *   (none/unset are silent; legacy port shorthands map to the Java fields);
 * - volume settings ('musicvol' / 'sfxvol' / 'ambientvol', 0..100 — the same
 *   keys the settings dialog writes).
 *
 * DEVIATIONS (documented):
 * - No SoLoud buses: ResetEvent stops every registered Sound + Music instead
 *   of soundBus.stop() (WebAudio has no bus pause in the arc port).
 * - The lowpass "paused" filter is not ported (no filter API on the buses).
 * - Ambient loops near blocks (SoundControl.loop / AmbientSource thread) are
 *   minimal: ambient sources are not registered by any block yet, so the
 *   loop bookkeeping is a no-op shell ready for the behaviors to call.
 * - Music tracks resolve lazily through getMusic() (manifest-driven), so a
 *   missing file degrades to silence instead of throwing.
 */
import { Core } from '@/game/core';
import { Time } from '@/game/arc/util/time';
import type { Settings } from '@/game/arc/settings';
import { Mathf } from '@/game/arc/util/math';
import { audio, getSound, getMusic, Musics, Sounds, calcPan, calcFalloff, type Music } from '@/game/arc/audio/audio';
import { Button } from '@/game/arc/scene/widgets';
import { state } from '@/game/mindustry/core/state';
import { Events, ResetEvent, WaveEvent, MusicRegisterEvent } from '@/game/mindustry/core/events';
import { registerSoundPlayer } from '@/game/mindustry/world/blocks/behavior-bridge';
import { renderer } from '@/game/mindustry/graphics/renderer';

function appSettings(): Settings {
  return Core.settings!;
}

/** Mathf.chance. */
function chance(p: number): boolean {
  return Math.random() < p;
}

/** The ambient (normal) game music pool (SoundControl.reload). */
const ambientMusicNames = ['game1', 'game3', 'game6', 'game8', 'game9', 'fine'];
/** Darker music used in times of conflict. */
const darkMusicNames = ['game2', 'game5', 'game7', 'game4'];
/** Music used explicitly after boss spawns. */
const bossMusicNames = ['boss1', 'boss2', 'game2', 'game5'];

// ---------------------------------------------------------------------------
// gameplay sound-name resolution (Java Sounds semantics)
// ---------------------------------------------------------------------------

/**
 * The asset manifest already maps every Java sound name 1:1 (all 205 files under
 * assets/sounds/** keep their generated `Sounds` field names, e.g. healWave →
 * sounds/block/healWave.ogg — including the beams/ block/ charge/ environment/
 * explosions/ loops/ movement/ shoot/ ui/ subdirectories).
 *
 * Two names of the generated Java Sounds class are not file sounds: `none` and
 * `unset` (silent Sound handles used as defaults — e.g. UnitType.loopSound =
 * Sounds.none, deathSound = Sounds.unset until UnitType.init resolves it).
 *
 * A few port call sites still pass pre-port shorthand names; they are mapped to
 * the exact Java Sounds field of the equivalent vanilla behavior:
 *   - 'mend'           → MendProjector.mendSound  = Sounds.healWave
 *   - 'bigExplosion'   → NuclearReactor.explodeSound = Sounds.explosionReactor
 *   - 'shieldBreakBig' → ForceProjector.breakSound = Sounds.shieldBreak
 *   - 'unitSpawn'      → UnitFactory/Reconstructor.createSound = Sounds.unitCreate
 */
const soundNameAliases: Record<string, string> = {
  mend: 'healWave',
  bigExplosion: 'explosionReactor',
  shieldBreakBig: 'shieldBreak',
  unitSpawn: 'unitCreate',
};

/** Java Sounds.none / Sounds.unset — real but silent Sound handles. */
const silentSoundNames = new Set(['none', 'unset']);

/** Resolves a gameplay sound name; '' means "silent" (Sounds.none/unset). */
export function resolveSoundName(name: string): string {
  if (silentSoundNames.has(name)) return '';
  return soundNameAliases[name] ?? name;
}

class SoundControlImpl {
  finTime = 120;
  foutTime = 120;
  musicInterval = 3 * Time.toMinutes;
  musicChance = 0.8;
  musicWaveChance = 0.46;

  protected lastRandomPlayed: Music | null = null;
  protected timer = 0; // Interval(4) tick accumulator
  protected lastPlayed = 0; // Time.millis of the last random track
  protected current: Music | null = null;
  protected fade = 0;
  protected silenced = false;
  protected keepSilent = false;
  protected wasPlaying = false;

  private loaded = false;

  // -------------------------------------------------------------------------
  // setup (SoundControl constructor + reload)
  // -------------------------------------------------------------------------

  /** Wires UI sounds, the positional sound player and music events. Idempotent. */
  load(): void {
    // UI button clicks (ClickListener → Sounds.uiButton; UI.load also does
    // this — assignment, not add, so no double play)
    Button.clickSound = () => {
      getSound('uiButton').play(0.9);
    };

    // positional sound player for block behaviors (Sound.at semantics)
    registerSoundPlayer((name, x, y, volume = 1, pitch = 1) => {
      const resolved = resolveSoundName(name);
      if (resolved === '') return; // Sounds.none / Sounds.unset — silent
      const cam = renderer.camera;
      const pan = calcPan(x, cam.position.x, cam.width);
      const vol = calcFalloff(x, y, cam.position.x, cam.position.y, 16000, 0) * volume;
      if (vol <= 0.0001) return;
      getSound(resolved).play(vol, pan, pitch);
    });

    if (this.loaded) return;
    this.loaded = true;

    // only run music 10 seconds after a wave spawns
    Events.on(WaveEvent, () => {
      Time.run(8 * 60 + Math.random() * 7 * 60, () => {
        if (state.rules.disableMusic) return;

        const boss = state.rules.spawns.some((group) =>
          group.getSpawned(state.wave - 2) > 0 && group.effect === 'boss');

        if (boss) {
          this.playOnce(this.randomTrack(bossMusicNames, this.lastRandomPlayed));
        } else if (chance(this.musicWaveChance)) {
          this.playRandom();
        }
      });
    });

    Events.on(ResetEvent, () => {
      this.lastPlayed = Time.millis();

      // stop all in-game voices (Java: Core.audio.soundBus.stop())
      for (const key of Object.keys(Sounds)) {
        Sounds[key]?.stop();
      }

      this.current = null;
      this.fade = 0;
      this.silenced = false;
    });

    Events.fire(new MusicRegisterEvent());
  }

  // -------------------------------------------------------------------------
  // per-frame update (SoundControl.update)
  // -------------------------------------------------------------------------

  /** Update and play the right music track. Call once per frame. */
  update(): void {
    if (!this.loaded) this.load();

    const playing = state.isGame;

    // check if current track is finished
    if (this.current !== null && !this.current.isPlaying()) {
      this.current = null;
      this.fade = 0;
    }

    if (playing !== this.wasPlaying) {
      this.wasPlaying = playing;
    }

    if (this.keepSilent) {
      this.keepSilent = false;
      this.stop();
    } else if (state.isMenu) {
      this.silenced = false;
      this.play(getMusic('menu'));
    } else if (state.rules.editor) {
      this.silenced = false;
      this.play(getMusic('editor'));
    } else {
      // this just fades out the last track to make way for ingame music
      this.silence();

      if (!state.rules.disableMusic) {
        if (this.alwaysPlayMusic()) {
          if (this.current === null) {
            this.playRandom();
          }
        } else if (Time.timeSinceMillis(this.lastPlayed) > (1000 * this.musicInterval) / 60) {
          // chance to play it per interval
          if (chance(this.musicChance)) {
            this.lastPlayed = Time.millis();
            this.playRandom();
          }
        }
      }
    }

    this.updateLoops();
    this.timer += Time.delta;
  }

  protected alwaysPlayMusic(): boolean {
    return state.rules.alwaysPlayMusic || appSettings().getBool('alwaysmusic');
  }

  protected getBossMusic(): string[] {
    return state.rules.darkMusic !== null && state.rules.darkMusic.length > 0 ? state.rules.darkMusic : bossMusicNames;
  }

  protected getAmbientMusic(): string[] {
    return state.rules.ambientMusic !== null && state.rules.ambientMusic.length > 0 ? state.rules.ambientMusic : ambientMusicNames;
  }

  protected getDarkMusic(): string[] {
    return state.rules.darkMusic !== null && state.rules.darkMusic.length > 0 ? state.rules.darkMusic : darkMusicNames;
  }

  /** Whether to play dark music (SoundControl.isDark). */
  protected isDark(): boolean {
    const core = state.rules.defaultTeam.core() as { health?: number; maxHealth?: number } | null;
    if (core != null && typeof core.health === 'number' && typeof core.maxHealth === 'number' &&
      core.health / core.maxHealth < 0.85) {
      // core damaged -> dark
      return true;
    }

    // it may be dark based on wave
    if (chance(Math.log10(Math.max(0.001, (state.wave - 17) / 19) + 1) / 4)) {
      return true;
    }

    // dark based on enemies
    return chance((state as any).enemies / 70 + 0.1);
  }

  protected volumeMultiplier(): number {
    return (appSettings().getInt('musicvol', 100) / 100) * Mathf.clamp(state.rules.musicVolume);
  }

  /** Plays a random track (SoundControl.playRandom). */
  playRandom(): void {
    if (state.boss() != null) {
      this.playOnce(this.randomTrack(this.getBossMusic(), this.lastRandomPlayed));
    } else if (this.isDark()) {
      this.playOnce(this.randomTrack(this.getDarkMusic(), this.lastRandomPlayed));
    } else {
      this.playOnce(this.randomTrack(this.getAmbientMusic(), this.lastRandomPlayed));
    }
  }

  /** Seq.random(exclude) over manifest names. */
  protected randomTrack(names: string[], exclude: Music | null): Music {
    const pool = names
      .map((n) => getMusic(n))
      .filter((m) => m.url !== '' && m !== exclude);
    if (pool.length === 0) return getMusic(names[0]);
    return pool[Math.floor(Math.random() * pool.length)];
  }

  /** Plays and fades in a music track. Must be called every frame. */
  protected play(music: Music | null): void {
    if (!this.shouldPlay()) {
      if (this.current !== null) {
        this.current.setVolume(0);
      }
      this.fade = 0;
      return;
    }

    // update volume of current track
    if (this.current !== null) {
      this.current.setVolume(this.fade * this.volumeMultiplier());
    }

    // do not update once the track has faded out completely, just stop
    if (this.silenced) {
      return;
    }

    if (this.current === null && music !== null) {
      // begin playing in a new track
      this.current = music;
      this.current.setVolume((this.fade = 0));
      void this.current.load().then(() => {
        if (this.current === music && !music.isPlaying()) music.play();
      }).catch(() => { /* unavailable */ });
      this.silenced = false;
    } else if (this.current === music && music !== null) {
      // fade in the playing track
      this.fade = Mathf.clamp(this.fade + Time.delta / this.finTime, 0, 1);
    } else if (this.current !== null) {
      // fade out the current track
      this.fade = Mathf.clamp(this.fade - Time.delta / this.foutTime, 0, 1);

      if (this.fade <= 0.01) {
        // stop current track when it hits 0 volume
        this.current.stop();
        this.current = null;
        this.silenced = true;
        if (music !== null) {
          // play newly scheduled track
          this.current = music;
          this.current.setVolume((this.fade = 0));
          void this.current.load().then(() => {
            if (this.current === music && !music.isPlaying()) music.play();
          }).catch(() => { /* unavailable */ });
          this.silenced = false;
        }
      }
    }
  }

  /** Plays a music track once and only once. */
  playOnce(music: Music | null): void {
    if (this.current !== null || music === null || !this.shouldPlay()) return; // do not interrupt already-playing tracks

    // save last random track played to prevent duplicates
    this.lastRandomPlayed = music;

    // set fade to 1 and play it, stopping the current when it's done
    this.fade = 1;
    this.current = music;
    this.current.setVolume(this.volumeMultiplier());
    void this.current.load().then(() => {
      if (this.current === music) music.play();
    }).catch(() => { /* unavailable */ });
  }

  protected shouldPlay(): boolean {
    return appSettings().getInt('musicvol', 100) > 0;
  }

  /** Fades out the current track, unless it has already been silenced. */
  silence(): void {
    this.play(null);
  }

  stop(): void {
    this.silenced = true;
    if (this.current !== null) {
      this.current.stop();
      this.current = null;
      this.fade = 0;
    }
  }

  isPlaying(): boolean {
    return this.current !== null && this.current.isPlaying();
  }

  getCurrent(): Music | null {
    return this.current;
  }

  // -------------------------------------------------------------------------
  // loop system (minimal shell — no ambient sources registered yet)
  // -------------------------------------------------------------------------

  protected updateLoops(): void {
    if (!state.isGame) return;
    if (state.isPaused) return;
    // AmbientSource loops (near certain blocks) — no sources registered yet.
  }

  // -------------------------------------------------------------------------
  // settings (volumes)
  // -------------------------------------------------------------------------

  /** Applies the 'musicvol' / 'sfxvol' settings to the audio buses. */
  setVolumes(): void {
    const s = appSettings();
    audio.musicVolume = s.getInt('musicvol', 100) / 100;
    audio.soundVolume = s.getInt('sfxvol', 100) / 100;
  }
}

/** The SoundControl singleton (`Vars.control.sound`). */
export const soundctl = new SoundControlImpl();

export default soundctl;

void Musics;
