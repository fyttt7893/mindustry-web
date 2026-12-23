/**
 * arc audio port — WebAudio replaces SoLoud.
 * Sources: arc/arc-core/src/arc/audio/{Audio.java, Sound.java, Music.java, AudioBus.java}
 * and (voice caps / min-interval behavior) mindustry/core/src/mindustry/audio/SoundControl.java.
 *
 * Graph:
 *   voice: AudioBufferSourceNode -> GainNode(per-voice volume) -> [StereoPannerNode] -> soundBus
 *   music: AudioBufferSourceNode -> GainNode(per-track volume/fades) -> musicBus
 *   soundBus / musicBus -> masterGain -> destination
 *
 * Mindustry-side control (SoundControl: ambient loops, music shuffle, uiBus) is a later wave;
 * this module provides the arc-level primitives only.
 */
import { Log } from '../util/struct';
import { Mathf } from '../util/math';
import type { AudioApi } from '../../core';

/**
 * Max concurrent voices of the SAME sound before the oldest is stopped.
 * Task spec picks 8; the original arc SoLoud default is 6 (Audio.defaultSoundMaxConcurrent)
 * and desktop Mindustry raises it — 8 is a reasonable middle ground for the web port.
 */
const MAX_CONCURRENT_VOICES = 8;

/** arc Sound.minInterval default (ms): replays within this window intensify the last voice instead of spawning a new one. */
const MIN_PLAY_INTERVAL_MS = 16;

/** Volume smoothing time constant for bus gain changes (settings sliders). */
const BUS_SMOOTHING = 0.05;

/** Smooth ramp time for Music.setVolume. */
const MUSIC_SET_VOLUME_RAMP = 0.4;

// ---------------------------------------------------------------- singleton state

let unlocked = false;
let soundVol = 1;
let musicVol = 1;
let mutedFlag = false;
let loggedUnlockDrop = false;
let loggedNoAudioCtx = false;

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function logDropOnce(): void {
  if (!loggedUnlockDrop) {
    loggedUnlockDrop = true;
    Log.info('Audio', 'Audio locked — playback calls dropped until first user gesture');
  }
}

/**
 * Global audio singleton. Autoplay policy: the AudioContext is created/resumed on the first
 * user gesture (pointerdown/keydown, installed once at module load). All play() calls made
 * before unlock are silently dropped (logged once).
 */
export const audio = {
  ctx: null as AudioContext | null,
  /** Master gain — kept at 1 (settings 'sfxvol'/'musvol' are applied on the buses / per-voice). */
  masterGain: null as GainNode | null,
  /** sfx bus (settings 'sfxvol' -> audio.soundVolume). */
  soundBus: null as GainNode | null,
  /** music bus (settings 'musvol' -> audio.musicVolume). */
  musicBus: null as GainNode | null,
  /** Global mute (ramps masterGain to 0). */
  muted: false,

  get soundVolume(): number { return soundVol; },
  set soundVolume(v: number) {
    soundVol = Mathf.clamp(isFinite(v) ? v : 0, 0, 1);
    const bus = audio.soundBus;
    if (bus !== null && audio.ctx !== null) bus.gain.setTargetAtTime(soundVol, audio.ctx.currentTime, BUS_SMOOTHING);
  },

  get musicVolume(): number { return musicVol; },
  set musicVolume(v: number) {
    musicVol = Mathf.clamp(isFinite(v) ? v : 0, 0, 1);
    const bus = audio.musicBus;
    if (bus !== null && audio.ctx !== null) bus.gain.setTargetAtTime(musicVol, audio.ctx.currentTime, BUS_SMOOTHING);
  },

  /** Called on first user gesture (also safe to call manually); creates + resumes the context. Idempotent. */
  unlock(): void {
    if (unlocked) {
      if (audio.ctx !== null && audio.ctx.state === 'suspended') void audio.ctx.resume().catch(() => { /* retried on next unlock/visibility */ });
      return;
    }
    if (typeof AudioContext === 'undefined') {
      if (!loggedNoAudioCtx) {
        loggedNoAudioCtx = true;
        Log.warn('Audio', 'AudioContext unavailable — audio disabled');
      }
      return;
    }
    try {
      const ctx = new AudioContext();
      const master = ctx.createGain();
      master.gain.value = mutedFlag ? 0 : 1;
      const sBus = ctx.createGain();
      sBus.gain.value = soundVol;
      const mBus = ctx.createGain();
      mBus.gain.value = musicVol;
      sBus.connect(master);
      mBus.connect(master);
      master.connect(ctx.destination);
      audio.ctx = ctx;
      audio.masterGain = master;
      audio.soundBus = sBus;
      audio.musicBus = mBus;
      unlocked = true;
      void ctx.resume().catch(() => { /* retried on next unlock/visibility change */ });
      Log.info('Audio', `Initialized WebAudio @ ${ctx.sampleRate}Hz (state: ${ctx.state})`);
    } catch (err) {
      Log.err('Audio', `Failed to initialize audio, disabling sound: ${String(err)}`);
    }
  },

  isUnlocked(): boolean {
    return unlocked;
  },

  /** Alias so this object can be mounted directly as Core.audio (AudioApi shape). */
  get master(): { soundVolume: number; musicVolume: number } {
    return {
      get soundVolume(): number { return audio.soundVolume; },
      set soundVolume(v: number) { audio.soundVolume = v; },
      get musicVolume(): number { return audio.musicVolume; },
      set musicVolume(v: number) { audio.musicVolume = v; },
    };
  },
};

// compile-time guarantee that the platform layer can do Core.audio = audio
const _audioApiShapeCheck: AudioApi = audio;
void _audioApiShapeCheck;

// Autoplay unlock: first pointerdown/keydown creates+resumes the context (listeners removed after first).
if (typeof window !== 'undefined') {
  const onGesture = (): void => {
    window.removeEventListener('pointerdown', onGesture, true);
    window.removeEventListener('keydown', onGesture, true);
    audio.unlock();
  };
  window.addEventListener('pointerdown', onGesture, true);
  window.addEventListener('keydown', onGesture, true);
}

// Tab visibility: hidden -> suspend context, visible -> resume (only when unlocked).
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (audio.ctx === null || !unlocked) return;
    if (document.hidden) {
      void audio.ctx.suspend().catch(() => { /* ignore */ });
    } else if (audio.ctx.state === 'suspended') {
      void audio.ctx.resume().catch(() => { /* retried later */ });
    }
  });
}

// ---------------------------------------------------------------- decode

/**
 * Reused OfflineAudioContext for decoding before the (gesture-gated) AudioContext exists.
 * Buffers decoded at 44.1kHz play fine on a 48kHz context (WebAudio resamples on playback).
 */
let offlineDecodeCtx: OfflineAudioContext | null = null;

function getOfflineDecodeContext(): OfflineAudioContext | null {
  if (offlineDecodeCtx !== null) return offlineDecodeCtx;
  if (typeof OfflineAudioContext === 'undefined') return null;
  try {
    offlineDecodeCtx = new OfflineAudioContext(1, 1, 44100);
  } catch {
    return null;
  }
  return offlineDecodeCtx;
}

function decodeAudio(bytes: ArrayBuffer): Promise<AudioBuffer> {
  const ctx: BaseAudioContext | null = audio.ctx !== null ? audio.ctx : getOfflineDecodeContext();
  if (ctx === null) return Promise.reject(new Error('no AudioContext/OfflineAudioContext available for decoding'));
  return ctx.decodeAudioData(bytes);
}

// ---------------------------------------------------------------- Sound

/** One active playback instance of a Sound (arc/SoLoud "voice"). */
interface Voice {
  id: number;
  source: AudioBufferSourceNode;
  gain: GainNode;
  panner: StereoPannerNode | null;
}

let nextVoiceId = 1;

/**
 * A short audio clip that can be played numerous times in parallel; fully decoded into memory.
 * Port of arc.audio.Sound (WebAudio backend). A play() that fails / happens before unlock
 * returns 0 (arc returns -1; 0 is our falsy "no voice" handle).
 */
export class Sound {
  readonly url: string;
  /** arc Sound.bus — output bus override (defaults to audio.soundBus). Set by SoundControl for the ui bus. */
  bus: GainNode | null = null;

  private buffer: AudioBuffer | null = null;
  private loadPromise: Promise<void> | null = null;
  private failed = false;
  private minInterval = MIN_PLAY_INTERVAL_MS;
  private voices: Voice[] = [];
  private lastVoice = 0;
  private lastVolume = 0;
  private lastTimePlayed = -Infinity;

  /** url of an .ogg under /assets/ (e.g. '/assets/sounds/block/click.ogg'). */
  constructor(url: string) {
    this.url = url;
  }

  /**
   * Mod-loader support (W23-G): a Sound created from in-memory bytes (a
   * zip entry from a mod's sounds/ folder) instead of a fetched URL.
   * Decoding starts immediately; failures mark the sound failed (never
   * throw — same contract as load()). `label` is used for the failure log.
   */
  static fromBytes(bytes: ArrayBuffer, label: string): Sound {
    const sound = new Sound(`(bytes) ${label}`);
    sound.loadPromise = decodeAudio(bytes)
      .then((buffer) => { sound.buffer = buffer; })
      .catch((err: unknown) => {
        sound.failed = true;
        Log.err('Audio', `Failed to decode mod sound '${label}': ${err instanceof Error ? err.message : String(err)}`);
      });
    return sound;
  }

  /** Lazy fetch + decodeAudioData. Never rejects: failures are logged once and the sound is marked failed. */
  load(): Promise<void> {
    if (this.buffer !== null || this.failed) return Promise.resolve();
    if (this.loadPromise === null) this.loadPromise = this.doLoad();
    return this.loadPromise;
  }

  private async doLoad(): Promise<void> {
    if (this.url === '') { this.failed = true; return; } // placeholder sound
    try {
      const res = await fetch(this.url);
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      this.buffer = await decodeAudio(await res.arrayBuffer());
    } catch (err) {
      this.failed = true;
      Log.err('Audio', `Failed to decode sound ${this.url}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  isLoaded(): boolean {
    return this.buffer !== null;
  }

  /** @return length in seconds (0 when not loaded). */
  getLength(): number {
    return this.buffer !== null ? this.buffer.duration : 0;
  }

  /** Sets the minimum interval between distinct voices, in ms (arc setMinInterval). */
  setMinInterval(intervalMs: number): void {
    this.minInterval = intervalMs;
  }

  /** arc Sound.setBus — routes future voices to a different bus (e.g. the ui bus). */
  setBus(bus: GainNode | null): void {
    this.bus = bus;
  }

  /**
   * Plays the sound, concurrently with any other instances.
   * @param volume volume, typically [0,1] (NaN/Inf are treated as 0, like arc)
   * @param pan stereo pan, -1 (full left) .. 1 (full right)
   * @param pitch playback rate multiplier (arc clamps to 0.0001..10; Mindustry uses 0.1..4)
   * @param checkFrame when true (default, like Mindustry's overloads), replays within
   *                   {@link MIN_PLAY_INTERVAL_MS} intensify the last voice instead of
   *                   spawning a new one
   * @return voice handle, or 0 when dropped (not loaded / audio locked / failed)
   */
  play(volume = 1, pan = 0, pitch = 1, checkFrame = true): number {
    return this.playInternal(volume, pan, pitch, false, checkFrame);
  }

  /** Plays the sound, looping (same parameter semantics as {@link play}). */
  loop(volume = 1, pan = 0, pitch = 1, checkFrame = true): number {
    return this.playInternal(volume, pan, pitch, true, checkFrame);
  }

  private playInternal(volume: number, pan: number, pitch: number, loop: boolean, checkFrame: boolean): number {
    const ctx = audio.ctx;
    if (!unlocked || ctx === null) {
      logDropOnce();
      return 0;
    }
    if (this.buffer === null) {
      // arc lazy-load semantics: kick off the load, replay once ready (non-looping), this call is dropped.
      if (!this.failed && this.loadPromise === null && this.url !== '') {
        const fvolume = volume, fpan = pan, fpitch = pitch;
        void this.load().then(() => {
          if (this.buffer !== null && !loop) this.playInternal(fvolume, fpan, fpitch, loop, false);
        });
      }
      return 0;
    }
    const bus = this.bus !== null ? this.bus : audio.soundBus;
    if (bus === null) return 0;

    if (!isFinite(volume)) volume = 0;
    if (!isFinite(pan)) pan = 0;
    if (!isFinite(pitch)) pitch = 1;

    // arc checkFrame: replay within minInterval -> intensify the last voice instead of a new one
    if (checkFrame && nowMs() - this.lastTimePlayed <= this.minInterval) {
      if (volume > this.lastVolume) {
        const last = this.findVoice(this.lastVoice);
        if (last !== null) {
          this.lastVolume = Math.max(this.lastVolume, Math.min(this.lastVolume + volume, volume * 1.25));
          last.gain.gain.setTargetAtTime(this.lastVolume, ctx.currentTime, 0.03);
          if (last.panner !== null) last.panner.pan.setTargetAtTime(Mathf.clamp(pan, -1, 1), ctx.currentTime, 0.03);
        }
      }
      return 0;
    }
    this.lastTimePlayed = nowMs();
    this.lastVolume = volume;

    // Voice cap for the same sound: stop the oldest beyond MAX_CONCURRENT_VOICES.
    while (this.voices.length >= MAX_CONCURRENT_VOICES) {
      const oldest = this.voices.shift();
      if (oldest !== undefined) this.killVoice(oldest);
    }

    const source = ctx.createBufferSource();
    source.buffer = this.buffer;
    source.loop = loop;
    source.playbackRate.value = Mathf.clamp(pitch, 0.0001, 10);

    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, volume);

    let panner: StereoPannerNode | null = null;
    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.value = Mathf.clamp(pan, -1, 1);
      source.connect(gain);
      gain.connect(panner);
      panner.connect(bus);
    } else {
      source.connect(gain);
      gain.connect(bus);
    }

    const voice: Voice = { id: nextVoiceId++, source, gain, panner };
    source.onended = () => { this.removeVoice(voice.id); };
    this.voices.push(voice);
    try {
      source.start(0);
    } catch (err) {
      Log.debug('Audio', `Failed to start voice: ${String(err)}`);
      this.removeVoice(voice.id);
      this.killVoice(voice);
      return 0;
    }
    this.lastVoice = voice.id;
    return voice.id;
  }

  /** Stops all voices of this sound (arc AudioSource.stop). */
  stop(): void {
    const vs = this.voices;
    this.voices = [];
    for (const v of vs) this.killVoice(v);
    this.lastVoice = 0;
  }

  /** Stops a single voice by handle (no-op for unknown handles). */
  stopVoice(id: number): void {
    const idx = this.voices.findIndex(v => v.id === id);
    if (idx < 0) return;
    const [v] = this.voices.splice(idx, 1);
    this.killVoice(v);
  }

  /** Number of currently active voices (arc Core.audio.countPlaying(sound) equivalent). */
  voiceCount(): number {
    return this.voices.length;
  }

  private findVoice(id: number): Voice | null {
    for (const v of this.voices) if (v.id === id) return v;
    return null;
  }

  private removeVoice(id: number): void {
    const idx = this.voices.findIndex(v => v.id === id);
    if (idx >= 0) this.voices.splice(idx, 1);
  }

  private killVoice(v: Voice): void {
    v.source.onended = null;
    try { v.source.stop(); } catch { /* already stopped */ }
    try { v.source.disconnect(); } catch { /* already disconnected */ }
    try { v.gain.disconnect(); } catch { /* already disconnected */ }
    if (v.panner !== null) {
      try { v.panner.disconnect(); } catch { /* already disconnected */ }
    }
  }
}

// ---------------------------------------------------------------- Music

type MusicState = 'idle' | 'playing' | 'paused';

/**
 * A music track. One source node at a time; play() always restarts from 0 and always loops
 * (Mindustry music loops). Volume semantics: per-track volume (setVolume/fades) * musicBus
 * (musicvol setting) * masterGain — so fadeIn's "volume 0 -> musicVolume*master" is the
 * effective audible volume.
 * Port of arc.audio.Music.
 */
export class Music {
  readonly url: string;

  private buffer: AudioBuffer | null = null;
  private loadPromise: Promise<void> | null = null;
  private failed = false;
  private source: AudioBufferSourceNode | null = null;
  private trackGain: GainNode | null = null;
  private state: MusicState = 'idle';
  private offset = 0; // seconds into the track (pause position)
  private startedAt = 0; // ctx.currentTime when the current source started
  private volume = 1; // per-track volume (arc Music.volume)
  private fadeTimer: ReturnType<typeof setTimeout> | null = null;
  private fadeResolve: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
  }

  /** Lazy fetch + decodeAudioData. Never rejects: failures are logged once and the music is marked failed. */
  load(): Promise<void> {
    if (this.buffer !== null || this.failed) return Promise.resolve();
    if (this.loadPromise === null) this.loadPromise = this.doLoad();
    return this.loadPromise;
  }

  private async doLoad(): Promise<void> {
    if (this.url === '') { this.failed = true; return; } // placeholder music
    try {
      const res = await fetch(this.url);
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      this.buffer = await decodeAudio(await res.arrayBuffer());
    } catch (err) {
      this.failed = true;
      Log.err('Audio', `Failed to decode music ${this.url}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  isLoaded(): boolean {
    return this.buffer !== null;
  }

  /** @return length in seconds (0 when not loaded). */
  getLength(): number {
    return this.buffer !== null ? this.buffer.duration : 0;
  }

  /** Starts playback from 0 (disposing any previous source). No-op when locked or not loaded. */
  play(): void {
    const ctx = audio.ctx;
    if (!unlocked || ctx === null) {
      logDropOnce();
      return;
    }
    if (this.buffer === null) return; // arc Music: not loaded -> silent no-op (load() is the caller's job)
    this.disposeSource();
    this.offset = 0;
    this.cancelFade();
    const gain = this.ensureGain(ctx);
    const t = ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(this.volume, t);
    this.startSource(ctx, 0);
  }

  pause(): void {
    const ctx = audio.ctx;
    if (this.state !== 'playing' || ctx === null || this.source === null) return;
    this.offset += ctx.currentTime - this.startedAt;
    this.disposeSource();
    this.state = 'paused';
  }

  resume(): void {
    const ctx = audio.ctx;
    if (this.state !== 'paused' || ctx === null || this.buffer === null) return;
    this.startSource(ctx, this.offset);
  }

  /** Stops playback and disposes the source node; play() will restart from 0. */
  stop(): void {
    this.cancelFade();
    this.disposeSource();
    this.offset = 0;
    this.state = 'idle';
  }

  isPlaying(): boolean {
    return this.state === 'playing' && this.source !== null;
  }

  /** Sets the per-track volume with a 0.4s smooth ramp. */
  setVolume(v: number): void {
    if (!isFinite(v)) v = 0;
    this.volume = v;
    const g = this.trackGain;
    const ctx = audio.ctx;
    if (g === null || ctx === null) return;
    this.cancelFade();
    const t = ctx.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(v, t + MUSIC_SET_VOLUME_RAMP);
  }

  /** Ramps 0 -> per-track volume over durationSec (effective: 0 -> musicVolume*master). Resolves when done. */
  fadeIn(durationSec = 1.3): Promise<void> {
    return this.fadeTo(this.volume, durationSec, true);
  }

  /** Ramps current -> 0 over durationSec (does not stop the source; call stop() afterwards like SoundControl does). */
  fadeOut(durationSec = 1): Promise<void> {
    return this.fadeTo(0, durationSec, false);
  }

  private fadeTo(target: number, durationSec: number, fromZero: boolean): Promise<void> {
    return new Promise<void>(resolve => {
      const ctx = audio.ctx;
      const g = this.trackGain;
      if (ctx === null || g === null) { resolve(); return; } // not started/unlocked: nothing audible
      this.cancelFade();
      const dur = Math.max(0.01, durationSec);
      const t = ctx.currentTime;
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(fromZero ? 0 : g.gain.value, t);
      g.gain.linearRampToValueAtTime(target, t + dur);
      this.fadeResolve = resolve;
      this.fadeTimer = setTimeout(() => {
        this.fadeTimer = null;
        this.fadeResolve = null;
        resolve();
      }, dur * 1000);
    });
  }

  /** Supersede any running fade: clear its timer and resolve its promise immediately. */
  private cancelFade(): void {
    if (this.fadeTimer !== null) {
      clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
    if (this.fadeResolve !== null) {
      const r = this.fadeResolve;
      this.fadeResolve = null;
      r();
    }
  }

  private ensureGain(ctx: AudioContext): GainNode {
    if (this.trackGain === null) {
      const g = ctx.createGain();
      g.gain.value = this.volume;
      if (audio.musicBus !== null) g.connect(audio.musicBus);
      this.trackGain = g;
    }
    return this.trackGain;
  }

  private startSource(ctx: AudioContext, offset: number): void {
    if (this.buffer === null) return;
    const gain = this.ensureGain(ctx);
    const source = ctx.createBufferSource();
    source.buffer = this.buffer;
    source.loop = true; // Mindustry music always loops
    source.connect(gain);
    let off = Math.max(0, offset);
    if (this.buffer.duration > 0) off = off % this.buffer.duration; // wrap looped pause positions
    source.start(0, off);
    this.source = source;
    this.startedAt = ctx.currentTime;
    this.state = 'playing';
  }

  private disposeSource(): void {
    if (this.source === null) return;
    this.source.onended = null;
    try { this.source.stop(); } catch { /* not started / already stopped */ }
    try { this.source.disconnect(); } catch { /* already disconnected */ }
    this.source = null;
  }
}

// ---------------------------------------------------------------- positional helpers (arc Sound.calcPan/calcFalloff, camera passed in by the caller)

/**
 * Stereo pan for a world x-position relative to the camera (arc Sound.calcPan — pan only
 * depends on x in arc). @param camWidth camera viewport width in world units.
 */
export function calcPan(x: number, camX: number, camWidth: number): number {
  return Mathf.clamp((x - camX) / (camWidth / 2), -0.9, 0.9);
}

/** Distance falloff for a world position (arc Sound.calcFalloff; Audio.falloff = 16000 by default). */
export function calcFalloff(x: number, y: number, camX: number, camY: number, falloff = 16000, falloffOffset = 0): number {
  const dx = x - camX, dy = y - camY;
  const dst2 = Math.max(dx * dx + dy * dy - falloffOffset * falloffOffset, 0);
  return Mathf.clamp(1 / (dst2 / falloff), 0, 1);
}

// ---------------------------------------------------------------- manifest + Mindustry registry glue

interface SoundManifest {
  sounds: Record<string, string>;
  music: Record<string, string>;
}

let manifest: SoundManifest | null = null;
let manifestPromise: Promise<SoundManifest> | null = null;
let loggedManifestFail = false;

/**
 * Loads /assets/manifest.json once (module-level cache). Safe to call repeatedly.
 * Boot should await this (or {@link preloadCoreSounds}) before using getSound/getMusic.
 */
export function initAudioManifest(): Promise<SoundManifest> {
  if (manifest !== null) return Promise.resolve(manifest);
  if (manifestPromise === null) {
    manifestPromise = fetch('/assets/manifest.json')
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
        return res.json() as Promise<unknown>;
      })
      .then(data => {
        if (typeof data !== 'object' || data === null) throw new Error('bad manifest');
        const m = data as { sounds?: unknown; music?: unknown };
        if (typeof m.sounds !== 'object' || m.sounds === null || typeof m.music !== 'object' || m.music === null) {
          throw new Error('bad manifest: missing sounds/music sections');
        }
        manifest = { sounds: m.sounds as Record<string, string>, music: m.music as Record<string, string> };
        return manifest;
      })
      .catch(err => {
        manifestPromise = null; // allow a later retry
        if (!loggedManifestFail) {
          loggedManifestFail = true;
          Log.err('Audio', `Failed to load sound manifest: ${err instanceof Error ? err.message : String(err)}`);
        }
        throw err;
      });
  }
  return manifestPromise;
}

/** Mindustry Sounds registry (name -> Sound), populated lazily by getSound(). */
export const Sounds: Record<string, Sound> = {};
/** Mindustry Musics registry (name -> Music), populated lazily by getMusic(). */
export const Musics: Record<string, Music> = {};

function makeFromManifest(name: string, section: 'sounds' | 'music', registry: Record<string, Sound | Music>, ctor: new (url: string) => Sound | Music): Sound | Music | null {
  if (manifest === null) return null;
  const path: string | undefined = manifest[section][name];
  if (path === undefined) return null;
  const instance = new ctor(`/assets/${path}`);
  registry[name] = instance;
  return instance;
}

/**
 * Gets (or lazily creates) a sound by manifest name, e.g. getSound('click').
 * If the manifest has not been loaded yet, a silent placeholder is returned and the real
 * sound is created + load()-ed into Sounds[name] as soon as the manifest arrives.
 */
export function getSound(name: string): Sound {
  const cached: Sound | undefined = Sounds[name];
  if (cached !== undefined) return cached;
  if (manifest === null) {
    void initAudioManifest()
      .then(() => {
        if (Sounds[name] === undefined) {
          const real = makeFromManifest(name, 'sounds', Sounds, Sound) as Sound | null;
          if (real !== null) void real.load();
        }
      })
      .catch(() => { /* already logged */ });
    return new Sound(''); // silent placeholder for this call
  }
  const sound = makeFromManifest(name, 'sounds', Sounds, Sound) as Sound | null;
  if (sound === null) {
    Log.warn('Audio', `Unknown sound: ${name}`);
    const dummy = new Sound('');
    Sounds[name] = dummy;
    return dummy;
  }
  return sound;
}

/** Gets (or lazily creates) a music track by manifest name, e.g. getMusic('menu'). Same semantics as getSound. */
export function getMusic(name: string): Music {
  const cached: Music | undefined = Musics[name];
  if (cached !== undefined) return cached;
  if (manifest === null) {
    void initAudioManifest()
      .then(() => {
        if (Musics[name] === undefined) {
          const real = makeFromManifest(name, 'music', Musics, Music) as Music | null;
          if (real !== null) void real.load();
        }
      })
      .catch(() => { /* already logged */ });
    return new Music(''); // silent placeholder for this call
  }
  const music = makeFromManifest(name, 'music', Musics, Music) as Music | null;
  if (music === null) {
    Log.warn('Audio', `Unknown music: ${name}`);
    const dummy = new Music('');
    Musics[name] = dummy;
    return dummy;
  }
  return music;
}

/**
 * Light preload of the core UI sounds used before/during early boot UI.
 * Manifest names 'tap'/'message' from the original spec don't exist in this manifest;
 * the actual small UI set is: click, uiButton, uiBack, uiNotify, uiUnlock.
 */
const CORE_SOUND_NAMES = ['click', 'uiButton', 'uiBack', 'uiNotify', 'uiUnlock'];

export async function preloadCoreSounds(): Promise<void> {
  try {
    await initAudioManifest();
  } catch {
    return; // already logged; sounds stay lazy
  }
  for (const name of CORE_SOUND_NAMES) {
    const s = getSound(name);
    if (s.url !== '') await s.load();
  }
}
