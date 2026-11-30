# W1-F — Web Audio backend (work record)

Task: arc-level audio primitives (Audio/Sound/Music/AudioBus) for the Mindustry v159.7 web
port, WebAudio replacing SoLoud, plus the Mindustry sound registry glue over
`/assets/manifest.json`. Mindustry-side control (SoundControl: ambient loops, music shuffle,
uiBus routing) is a later wave — this module provides the primitives it needs.

## Files created (owned by W1-F)

| File | Purpose |
|---|---|
| `src/game/arc/audio/audio.ts` | `audio` singleton (gesture-gated AudioContext, master/sound/music gain buses, volume setters w/ 0.05s smoothing, muted, visibility suspend/resume), `Sound` (lazy fetch+decode, per-voice gain+panner, 8-voice cap w/ oldest eviction, arc minInterval/checkFrame intensify, loop/stop/stopVoice/voiceCount/setBus/setMinInterval/getLength), `Music` (single source, always loops, pause/resume via offset tracking, setVolume 0.4s ramp, fadeIn/fadeOut promises, stop disposes source), `calcPan`/`calcFalloff` helpers, manifest loader (`initAudioManifest`), `Sounds`/`Musics` registries + `getSound`/`getMusic`/`preloadCoreSounds` |

Single file, no external deps, strict TS, no DOM access beyond document/window/AudioContext APIs.

## API notes for downstream agents (soundctl wave, boot wave)

- **Mount**: `Core.audio = audio` typechecks as `AudioApi` (compile-time checked in-file via `const _audioApiShapeCheck: AudioApi = audio`). `audio.master.soundVolume/musicVolume` are write-through aliases; `audio.soundVolume = x` (0..1) ramps `soundBus` with 0.05s smoothing. Settings apply as: `audio.soundVolume = settings.getInt('sfxvol')/100` (arc polls this every frame — soundctl should do the same in its update, arc `Audio` does it in an app listener).
- **Voice chain**: `AudioBufferSourceNode → GainNode (per-voice volume) → [StereoPannerNode if pan≠0 and supported] → soundBus → masterGain → destination`. Per-voice GainNode is required by WebAudio (sources have no volume property) and enables the arc same-frame "intensify last voice" behavior; documented deviation from the contract's literal chain.
- **Music chain**: `source → trackGain (per-track volume + fades) → musicBus → masterGain`. `setVolume`/fades act on trackGain; the `musicvol` setting lives on musicBus — combined effect is the effective volume (`fadeIn`'s "0 → musicVolume*master" is thus the audible level).
- **Failure handle is `0`** (arc returns -1); all dropped plays (locked/not loaded/failed) return 0. Pre-unlock plays are dropped and logged once globally.
- **Lazy semantics (arc Sound.createLazy)**: `play()` on an unloaded sound kicks `load()` and replays once decoded (non-looping). `load()` never rejects — errors are `Log.err` once + failed flag. Music does NOT auto-load on play (files are multi-MB; loading is soundctl's job; matches arc Music where handle==0 is a silent no-op).
- **Extras beyond the contract** (all supersets, needed by SoundControl later): `Sound.setBus(bus)` / `Sound.bus` (uiBus routing — create the ui bus GainNode from `audio.ctx` and assign), `Sound.setMinInterval(ms)`, `Sound.voiceCount()` (arc `Core.audio.countPlaying`), `Sound.getLength()`, `Music.isLoaded()/getLength()`, optional 4th param `checkFrame = true` on play/loop, `calcPan(x, camX, camWidth)` / `calcFalloff(x, y, camX, camY, falloff=16000, falloffOffset=0)` (arc Sound.calcPan/calcFalloff formulas; camera passed in — audio module must not depend on graphics).
- **Decoding pre-gesture** uses a reused `OfflineAudioContext(1,1,44100)`; buffers decoded at 44.1kHz are resampled on playback by a 48kHz context (spec-compliant). After unlock, decode uses the live context.
- **Boot must call** `await preloadCoreSounds()` (or `await initAudioManifest()`) before relying on `getSound` — `getSound` is sync; pre-manifest calls return a silent placeholder and retroactively fill `Sounds[name]` (+load) when the manifest arrives. Unknown names (manifest loaded, name absent) log a warning and cache a silent dummy.

## Deviations from the task contract (deliberate, documented)

1. **Per-voice GainNode** inserted in the voice chain (contract sketched source→panner→soundBus): WebAudio cannot apply per-play volume without a gain node; also implements arc's checkFrame intensify.
2. **`preloadCoreSounds` list**: contract suggested `click, tap, message` — manifest has no `tap`/`message` (verified: 205 sounds; UI set is `click, uiButton, uiBack, uiNotify, uiChat, uiUnlock, uiFavorite, waveSpawn`). Loaded set: `click, uiButton, uiBack, uiNotify, uiUnlock` (all <10KB). `waveSpawn` stays lazy (47KB, auto-loads on first play via lazy semantics).
3. **Failure handle 0 vs arc -1** — per contract. Voice ids are unique monotonic from 1 (global counter, like SoLoud handles).
4. **`Music.play()` always restarts from 0** (per contract) and always loops (per contract). arc's `play()`-resumes-when-paused and `setLooping(false)` (used by SoundControl.playOnce for boss music) are NOT ported — pause/resume are separate methods. If the soundctl wave needs non-looping one-shot music (playOnce), it should stop the source on `onended`-equivalent or poll `isPlaying()` (SoundControl already polls `!current.isPlaying()`); report to lead if `setLooping` is needed.
5. **fadeIn/fadeOut do not auto-stop** the source (SoundControl stops explicitly at fade≤0.01, same flow works here). Fades resolve after the ramp duration; a superseded fade resolves immediately.
6. **Voice cap = 8 per sound** (task spec choice; arc SoLoud default is 6) — oldest voice evicted.
7. `Log.err` signature adapted to our `Log` (`Log.err('Audio', msg)` two-arg form).

## Verification evidence (all reproducible)

- `bun /tmp/w1f-test.ts` — **ALL PASS, prints PASS**:
  - manifest shape: **205 sounds (>200), 16 music** entries; real paths verified (`sounds/block/click.ogg`, `music/menu.ogg` exist on disk).
  - `audio.isUnlocked() === false` initially, graph null; `Sound`/`Music` construct with real paths; all control methods safe pre-audio; locked plays return 0 (single drop log).
  - registry: `getSound('click')`/`getMusic('menu')` create + cache; unknown name → silent cached dummy; `Sounds`/`Musics` maps populated; `initAudioManifest` idempotent.
  - `preloadCoreSounds` loads the 5 core UI sounds through fetch+decode (stubbed OfflineAudioContext); non-core sounds stay lazy.
  - fake-AudioContext end-to-end: unlock succeeds; first play of unloaded sound drops + triggers lazy load; distinct non-zero voice handles; **22 plays → voiceCount 8 (cap, oldest evicted)**; `stopVoice` removes one; `stop()` clears all; checkFrame dedup within 16ms drops the replay without a new voice; Music transport play/pause/resume/stop/isPlaying + fades all work.
  - 404 sound: marked failed, logged once, `play()` returns 0, no crash. `unlock()` without `AudioContext` global stays locked gracefully.
- `bunx tsc --noEmit` — **0 errors from `src/game/arc/audio/audio.ts`** (remaining project errors are other waves' in-progress files: scene/*, examples/, skills/).
- `bunx eslint src/game/arc/audio/audio.ts` — clean, exit 0.
- `bun run lint` — my file clean (repo-wide failures are in other agents' files only).
- dev.log: dev server serving `/` normally, no errors from this change.

## Requests to lead (file ownership)

None — everything fits in my single owned file. Note for the boot wave: call
`await preloadCoreSounds()` during boot step 2 ("sounds (lazy registry)"), and for the
soundctl wave: `Core.audio = audio`, poll `sfxvol`/`musicvol` settings per frame, use
`getSound/getMusic`, `Sound.setBus` for ui sounds, `calcPan/calcFalloff` for positional play.
