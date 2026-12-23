/**
 * type/weather.ts — Weather RUNTIME, port of mindustry.type.Weather's entity
 * side + the weather parts of the frame loop (v159.7).
 *
 * Sources:
 *   mindustry/core/src/mindustry/type/Weather.java
 *     - WeatherStateComp (L295-342): intensity/opacity/life/effectTimer/
 *       windVector, fade in/out, update()/draw() layer split.
 *     - Weather.updateEffect (L87-106): status application + sound loop.
 *     - Weather.drawParticles (L116-155), drawRain (L157-189),
 *       drawSplashes (L191-236) — bit-exact arc Rand streams (rand.setSeed(0)).
 *     - Weather.WeatherEntry (L262-293) — data half already in core/state.ts.
 *   mindustry/core/src/mindustry/type/weather/ParticleWeather.java
 *     (update force impulses L42-51, drawOver noise+particles L54-88)
 *   mindustry/core/src/mindustry/type/weather/RainWeather.java (L30-37)
 *   mindustry/core/src/mindustry/entities/effect/NoiseEffect.java
 *     (drawNoise/drawNoiseLayers — camera-covering scrolled noise texture)
 *   mindustry/core/src/mindustry/core/Logic.java
 *     - updateWeather (L376-390): per-frame rules.weather cooldown ticking.
 *     - PlayEvent listener (L91-97): shuffled cooldown reset on play.
 *     - envAttrs recompute (L595-598): rules.attributes + weather attrs.
 *   mindustry/core/src/mindustry/maps/generators/PlanetGenerator.java
 *     addWeather (L102-160): terrain scan → rules.weather entries (campaign).
 *
 * DEVIATIONS (documented):
 *  - Weather states live in a flat array here (Java: pooled WeatherState
 *    entities in Groups.weather). `Weather.isActive()/instance()` are attached
 *    to the Weather class by the prototype patch below — which also makes the
 *    world-processor SetWeatherI/SenseWeatherI logic (logic/lexecutor.ts) and
 *    env-binding createWeather work; they call exactly these methods.
 *    instance() CREATES a state when none is active (Java returns null) so
 *    that the existing env-binding createWeather — which calls
 *    `weather.instance().setLife(duration)` — reproduces Java
 *    Call.createWeather's `weather.create(intensity, duration)` instead of
 *    crashing. Once env-binding switches to createWeatherState(), instance()
 *    can revert to find-only.
 *  - Layering: Java draws drawOver at Layer.weather (130, above flying units
 *    115, buildBeam 122 and shields 125) and drawUnder at Layer.debris (20,
 *    below blocks). Both passes are queued at their layer via drawZ since
 *    W12-R9b C6: weather-over flushes in the exact Java order (the renderer's
 *    late flushZ runs after overlayUI/buildBeam/shields). weather-under is
 *    z-tagged but still flushed LATE (above the block passes) — the renderer
 *    pipeline (graphics/renderer.ts, unowned here) needs a
 *    flushZUpTo(Layer.debris)-style boundary inside blocks.draw to land it;
 *    splashes/fires/puddles therefore still render above ground units.
 *  - Weather update runs on Trigger.afterGameUpdate (fires after entity
 *    updates; Java runs updateWeather before entity updates) — one-frame
 *    ordering difference only.
 *  - Sound loops: Java SoundControl.loop accumulates volumes and adjusts a
 *    persistent looping voice via Core.audio.set(id, pan, vol). The arc
 *    Sound port has no set(id, vol); the loop voice is re-created when the
 *    smoothed volume drifts ≥0.1 from the voice's creation volume. Java's
 *    lerpDelta(0.11) smoothing is reproduced.
 *  - renderer.weatherAlpha (Java lerps to 1, 0 during launch) is a local
 *    variable here (launch animator not ported; the lerp still fades weather
 *    in over the first ~2s of a run).
 */
import { Core } from '@/game/core';
import { Color } from '@/game/arc/graphics/color';
import { Draw, Lines } from '@/game/arc/graphics/batch';
import { Texture } from '@/game/arc/graphics/texture';
import { TextureRegion } from '@/game/arc/graphics/region';
import { Mathf, Rect, Vec2 } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Noise } from '@/game/arc/util/noise';
import { getSound, Sound } from '@/game/arc/audio/audio';
import { content, ContentType } from '@/game/mindustry/core/content';
import { state, WeatherEntry } from '@/game/mindustry/core/state';
import { Events, PlayEvent, ResetEvent, ClientLoadEvent, WorldLoadEvent, Trigger } from '@/game/mindustry/core/events';
import { world } from '@/game/mindustry/world/world';
import { Groups } from '@/game/mindustry/entities/groups';
import { ArcRand } from '@/game/mindustry/entities/effects';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { drawZ, Layer } from '@/game/mindustry/graphics/layer';
import { Weathers } from '@/game/mindustry/content/weathers';
import { Liquids } from '@/game/mindustry/content/liquids';
import { Weather, ParticleWeather, RainWeather } from '@/game/mindustry/type/types';
import type { Liquid } from '@/game/mindustry/type/types';

// ---------------------------------------------------------------------------
// module augmentation — Weather gains the runtime accessors (Java methods)
// ---------------------------------------------------------------------------

declare module './types' {
  interface Weather {
    /** Java Weather.isActive(). */
    isActive(): boolean;
    /** Java Weather.instance() — the active WeatherState (creates one when
     *  none is active — see deviations; Java returns null). */
    instance(): WeatherState | null;
  }
}

// ---------------------------------------------------------------------------
// WeatherState — Weather.WeatherStateComp
// ---------------------------------------------------------------------------

/** Java: WeatherStateComp.fadeTime = 60 * 4. */
const fadeTime = 60 * 4;

/** Global render random (Java Weather.rand — arc Rand, reseeded per draw). */
const rand = new ArcRand();

/** Java: Weather.boundMax = 10000 * 8f. */
const boundMax = 10000 * 8;

export class WeatherState {
  weather: Weather;
  intensity = 1;
  opacity = 0;
  life = 0;
  effectTimer = 0;
  windVector = new Vec2();

  added = false;
  dead = false;

  constructor(weather: Weather) {
    this.weather = weather;
    // Java WeatherStateComp: Vec2().setToRandomDirection()
    const theta = Math.random() * Math.PI * 2;
    this.windVector.set(Math.cos(theta), Math.sin(theta));
  }

  /** Java WeatherStateComp.update (L309-324). */
  update(): void {
    if (this.life < fadeTime) {
      this.opacity = Math.min(this.life / fadeTime, this.opacity);
    } else {
      this.opacity = Mathf.lerpDelta(this.opacity, 1, 0.004);
    }

    this.life -= Time.delta;

    weatherUpdate(this.weather, this);
    updateEffect(this.weather, this);

    if (this.life < 0) {
      this.remove();
    }
  }

  add(): void {
    this.added = true;
    this.dead = false;
    weatherStates.push(this);
  }

  /** Java WeatherStateComp.remove. */
  remove(): void {
    if (!this.added) return;
    this.added = false;
    this.dead = true;
    const i = weatherStates.indexOf(this);
    if (i !== -1) weatherStates.splice(i, 1);
  }

  /** logic binding convenience (env-binding createWeather: setLife). */
  setLife(v: number): void { this.life = v; }
}

/** All active weather states (Java Groups.weather). */
export const weatherStates: WeatherState[] = [];

// ---------------------------------------------------------------------------
// Weather runtime methods (Java Weather + ParticleWeather + RainWeather)
// ---------------------------------------------------------------------------

/** Java Weather.create(intensity, duration) (L60-67). */
export function createWeatherState(weather: Weather, intensity = 1, duration = weather.duration): WeatherState {
  const entity = new WeatherState(weather);
  entity.intensity = Mathf.clamp(intensity, 0, 1);
  entity.life = duration;
  entity.add();
  return entity;
}

/** Java Weather.isActive/instance — attached to the class prototype. */
const weatherProto = Weather.prototype as unknown as {
  isActive?: (this: Weather) => boolean;
  instance?: (this: Weather) => WeatherState | null;
};
weatherProto.isActive = function (this: Weather): boolean {
  for (let i = 0; i < weatherStates.length; i++) {
    if (weatherStates[i].weather === this) return true;
  }
  return false;
};
weatherProto.instance = function (this: Weather): WeatherState | null {
  for (let i = 0; i < weatherStates.length; i++) {
    if (weatherStates[i].weather === this) return weatherStates[i];
  }
  // DEViation (see header): env-binding's createWeather calls
  // instance().setLife() — create-on-missing makes it behave like Java's
  // Call.createWeather (weather.create(intensity, duration)) instead of
  // crashing on null.
  return createWeatherState(this, 1, this.duration);
};

/** Java Weather.update(WeatherState) — base: no-op (L83-85). */
function weatherUpdate(weather: Weather, state: WeatherState): void {
  if (weather instanceof ParticleWeather) {
    // Java ParticleWeather.update (L42-51) — wind force impulses on all units.
    const speed = weather.force * state.intensity * Time.delta;
    if (speed > 0.001) {
      const windx = state.windVector.x * speed;
      const windy = state.windVector.y * speed;
      Groups.unit.each((unit) => unit.impulse(windx, windy));
    }
  }
}

/** Java Weather.updateEffect (L87-106) — status application + sound loop. */
function updateEffect(weather: Weather, state: WeatherState): void {
  if (weather.status != null) {
    if (state.effectTimer <= 0) {
      state.effectTimer = weather.statusDuration - 5;

      Groups.unit.each((u) => {
        if (u.checkTarget(weather.statusAir, weather.statusGround)) {
          u.apply(weather.status, weather.statusDuration);
        }
      });
    } else {
      state.effectTimer -= Time.delta;
    }
  }

  if (weather.sound !== 'none') {
    const noise = weather.soundVolOscMag > 0
      ? Math.abs(Noise.rawNoise(Time.time / weather.soundVolOscScl)) * weather.soundVolOscMag
      : 0;
    soundLoop(weather.sound, Math.max((weather.soundVol + noise) * state.opacity, weather.soundVolMin));
  }
}

// ---------------------------------------------------------------------------
// draw helpers (Rect/Circle extras the port's Rect lacks)
// ---------------------------------------------------------------------------

function rectSetCentered(r: Rect, x: number, y: number, w: number, h: number): void {
  r.x = x - w / 2;
  r.y = y - h / 2;
  r.width = w;
  r.height = h;
}

function rectGrow(r: Rect, amount: number): void {
  r.x -= amount;
  r.y -= amount;
  r.width += amount * 2;
  r.height += amount * 2;
}

function rectArea(r: Rect): number { return r.width * r.height; }

/** Java Circle.setCentered(x,y,r).overlaps(Rect). */
function circleOverlapsRect(cx: number, cy: number, cr: number, r: Rect): boolean {
  const closestX = Math.max(r.x, Math.min(cx, r.x + r.width));
  const closestY = Math.max(r.y, Math.min(cy, r.y + r.height));
  const dx = cx - closestX, dy = cy - closestY;
  return dx * dx + dy * dy < cr * cr;
}

/** Java Angles.angle(x, y) — atan2 in degrees, [0, 360). */
function angleOf(x: number, y: number): number {
  let a = Math.atan2(y, x) * 180 / Math.PI;
  if (a < 0) a += 360;
  return a;
}

/** Java arc Mathf.sin(x, scl, mag) — Mathf.java L90-92: sin(radians / scl) * mag
 *  (scl is in RADIANS, no 2π factor — the old 2π form oscillated ~6.3× too fast). */
function sinSclMag(x: number, scl: number, mag: number): number {
  return Math.sin(x / scl) * mag;
}

// scratch (Java Tmp.r1/r2, Tmp.c1)
const r1 = new Rect(), r2 = new Rect();
const tmpColor = new Color();

/** Java Weather draw bound rect (L124/L161/L192): camera-sized, scaled. */
function cameraRect(growAmount: number): void {
  rectSetCentered(
    r1,
    renderer.camera.position.x, renderer.camera.position.y,
    Core.graphics !== null ? Core.graphics.width / renderer.minScale() : 800,
    Core.graphics !== null ? Core.graphics.height / renderer.minScale() : 600,
  );
  rectGrow(r1, growAmount);
  renderer.camera.bounds(r2);
}

// ---------------------------------------------------------------------------
// noise textures (ParticleWeather.drawNoise → NoiseEffect.drawNoise)
// ---------------------------------------------------------------------------

const noiseTextureCache = new Map<string, Texture | null>();

/** Loads sprites/<path>.png as a repeating texture (Java ParticleWeather.load L36-38). */
function loadNoiseTexture(path: string): Texture | null {
  if (noiseTextureCache.has(path)) return noiseTextureCache.get(path) ?? null;
  noiseTextureCache.set(path, null); // pending/failed sentinel
  if (Core.graphics === null) return null;
  const gl = Core.graphics.getGL();
  void fetch(`/assets/sprites/${path}.png`)
    .then((res) => (res.ok ? res.blob() : null))
    .then(async (blob) => {
      if (blob == null) return;
      const bmp = await createImageBitmap(blob, { imageOrientation: 'flipY' });
      // Java: noise.setWrap(repeat); noise.setFilter(linear)
      const tex = Texture.fromImage(gl, bmp, { wrapX: 'repeat', wrapY: 'repeat', minFilter: 'linear', magFilter: 'linear' });
      bmp.close();
      noiseTextureCache.set(path, tex);
    })
    .catch(() => { /* headless/missing — stays null */ });
  return null;
}

const noiseRegion = new TextureRegion();

/**
 * Java NoiseEffect.drawNoise (L60-72): the noise texture scrolled by wind over
 * the camera bounds. (Java draws with negative height to flip V; this port
 * flips the V order in the UVs instead — same texel mapping.)
 */
export function drawNoise(
  noise: Texture, color: Color, noisescl: number, opacity: number, baseSpeed: number,
  intensity: number, vwindx: number, vwindy: number, offset: number,
): void {
  Draw.alpha(opacity);
  Draw.color(color);

  const speed = baseSpeed * intensity;
  const windx = vwindx * speed, windy = vwindy * speed;

  const scale = 1 / noisescl;
  const scroll = Time.time * scale + offset;
  renderer.camera.bounds(r1);
  noiseRegion.texture = noise;
  const du = -windx * scroll;
  const dv = -windy * scroll;
  noiseRegion.setUV(
    r1.x * scale + du, (r1.y + r1.height) * scale + dv,
    (r1.x + r1.width) * scale + du, r1.y * scale + dv,
  );
  Draw.rect(noiseRegion, renderer.camera.position.x, renderer.camera.position.y, renderer.camera.width, renderer.camera.height);
}

// ---------------------------------------------------------------------------
// Weather.drawParticles / drawRain / drawSplashes (bit-exact ports)
// ---------------------------------------------------------------------------

/** Java Weather.drawParticles (L116-155). */
export function drawWeatherParticles(
  regionName: string, color: Color,
  sizeMin: number, sizeMax: number,
  density: number, intensity: number, opacity: number,
  windx: number, windy: number,
  minAlpha: number, maxAlpha: number,
  sinSclMin: number, sinSclMax: number, sinMagMin: number, sinMagMax: number,
  randomParticleRotation: boolean,
): void {
  if (Core.atlas === null || !Core.atlas.has(regionName)) return;
  const region = Core.atlas.find(regionName);
  rand.setSeed(0n);
  cameraRect(sizeMax * 1.5);
  const total = Math.trunc(rectArea(r1) / density * intensity);
  Draw.color(color, opacity);

  for (let i = 0; i < total; i++) {
    const scl = rand.random(0.5, 1);
    const scl2 = rand.random(0.5, 1);
    const size = rand.random(sizeMin, sizeMax);
    let x = rand.random(0, boundMax) + Time.time * windx * scl2;
    const y = rand.random(0, boundMax) + Time.time * windy * scl;
    const alpha = rand.random(minAlpha, maxAlpha);
    const rotation = randomParticleRotation ? rand.random(0, 360) : 0;

    x += sinSclMag(y, rand.random(sinSclMin, sinSclMax), rand.random(sinMagMin, sinMagMax));

    x -= r1.x;
    let y2 = y - r1.y;
    x = Mathf.mod(x, r1.width);
    y2 = Mathf.mod(y2, r1.height);
    x += r1.x;
    y2 += r1.y;

    if (circleOverlapsRect(x, y2, size, r2)) {
      Draw.alpha(alpha * opacity);
      Draw.rect(region, x, y2, size, size, rotation);
    }
  }

  Draw.reset();
}

/** Java Weather.drawRain (L157-189). */
export function drawWeatherRain(
  sizeMin: number, sizeMax: number, xspeed: number, yspeed: number,
  density: number, intensity: number, stroke: number, color: Color,
): void {
  rand.setSeed(0n);
  cameraRect(sizeMax * 0.9);
  const total = Math.trunc(rectArea(r1) / density * intensity);
  Lines.stroke(stroke);
  const alpha = Draw.getColorAlpha();
  Draw.color(color);

  for (let i = 0; i < total; i++) {
    const scl = rand.random(0.5, 1);
    const scl2 = rand.random(0.5, 1);
    const size = rand.random(sizeMin, sizeMax);
    let x = rand.random(0, boundMax) + Time.time * xspeed * scl2;
    const y = rand.random(0, boundMax) - Time.time * yspeed * scl;
    const tint = rand.random(1) * alpha;

    x -= r1.x;
    let y2 = y - r1.y;
    x = Mathf.mod(x, r1.width);
    y2 = Mathf.mod(y2, r1.height);
    x += r1.x;
    y2 += r1.y;

    if (circleOverlapsRect(x, y2, size, r2)) {
      Draw.alpha(tint);
      Lines.lineAngle(x, y2, angleOf(xspeed * scl2, -yspeed * scl), size / 2);
    }
  }
}

/** Java Weather.drawSplashes (L191-236). */
export function drawWeatherSplashes(
  padding: number, density: number, intensity: number, opacity: number,
  timeScale: number, stroke: number, color: Color, splasher: Liquid | null,
): void {
  if (Core.atlas === null) return;
  cameraRect(padding);
  const total = Math.trunc(rectArea(r1) / density * intensity / 2);
  Lines.stroke(stroke);
  rand.setSeed(0n);

  const t = Time.time / timeScale;

  for (let i = 0; i < total; i++) {
    const offset = rand.random(0, 1);
    const time = t + offset;

    const pos = Math.trunc(time);
    const life = time % 1;
    let x = rand.random(0, boundMax) + pos * 953;
    const y = rand.random(0, boundMax) - pos * 453;

    x -= r1.x;
    let y2 = y - r1.y;
    x = Mathf.mod(x, r1.width);
    y2 = Mathf.mod(y2, r1.height);
    x += r1.x;
    y2 += r1.y;

    if (circleOverlapsRect(x, y2, life * 4, r2)) {
      const tile = world.tileWorld(x, y2);
      const floor = tile === null ? null : (tile.floor as unknown as
        { liquidDrop?: Liquid | null; solid?: boolean; mapColor?: Color });

      // only create splashes on specific liquid.
      if (tile !== null && floor !== null && splasher !== null && floor.liquidDrop === splasher) {
        Draw.color(tmpColor.setc(floor.mapColor ?? Color.black).mulFloat(1.5).aof(opacity));
        const name = `splash-${Math.min(Math.trunc(life * (12 - 1)), 11)}`;
        if (Core.atlas.has(name)) {
          Draw.rect(Core.atlas.find(name), x, y2);
        }
      } else if (tile !== null && floor !== null && floor.liquidDrop == null && floor.solid !== true) {
        Draw.color(color);
        Draw.alpha(Mathf.slope(life) * opacity);

        const space = 45;
        for (const j of [-1, 1]) {
          const ang = 90 + j * space;
          const len = 1 + 5 * life;
          const vx = x + Math.cos(ang * Math.PI / 180) * len;
          const vy = y2 + Math.sin(ang * Math.PI / 180) * len;
          Lines.lineAngle(vx, vy, 90 + j * space, 3 * (1 - life));
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// per-weather draw dispatch (ParticleWeather.drawOver / RainWeather over+under)
// ---------------------------------------------------------------------------

function drawWeatherOver(weather: Weather, state: WeatherState): void {
  if (weather instanceof ParticleWeather) {
    let windx: number, windy: number;
    if (weather.useWindVector) {
      const speed = weather.baseSpeed * state.intensity;
      windx = state.windVector.x * speed;
      windy = state.windVector.y * speed;
    } else {
      windx = weather.xspeed;
      windy = weather.yspeed;
    }

    if (weather.drawNoise) {
      const noise = loadNoiseTexture(weather.noisePath);
      if (noise !== null) {
        // Java ParticleWeather.drawOver L73-83
        let sspeed = 1, sscl = 1, salpha = 1, offset = 0;
        for (let i = 0; i < weather.noiseLayers; i++) {
          drawNoise(
            noise, weather.noiseColor, weather.noiseScale * sscl,
            state.opacity * salpha * weather.opacityMultiplier,
            sspeed * (weather.useWindVector ? 1 : weather.baseSpeed),
            state.intensity, windx, windy, offset,
          );
          sspeed *= weather.noiseLayerSpeedM;
          salpha *= weather.noiseLayerAlphaM;
          sscl *= weather.noiseLayerSclM;
          offset += 0.29;
        }
      }
    }

    if (weather.drawParticles) {
      drawWeatherParticles(
        weather.particleRegion, weather.color, weather.sizeMin, weather.sizeMax,
        weather.density, state.intensity, state.opacity, windx, windy,
        weather.minAlpha, weather.maxAlpha, weather.sinSclMin, weather.sinSclMax,
        weather.sinMagMin, weather.sinMagMax, weather.randomParticleRotation,
      );
    }
  } else if (weather instanceof RainWeather) {
    drawWeatherRain(weather.sizeMin, weather.sizeMax, weather.xspeed, weather.yspeed,
      weather.density, state.intensity, weather.stroke, weather.color);
  }
}

function drawWeatherUnder(weather: Weather, state: WeatherState): void {
  if (weather instanceof RainWeather) {
    drawWeatherSplashes(weather.sizeMax, weather.density, state.intensity, state.opacity,
      weather.splashTimeScale, weather.stroke, weather.color, weather.liquid);
  }
}

// ---------------------------------------------------------------------------
// sound loops (Java SoundControl.loop subset — see deviations note)
// ---------------------------------------------------------------------------

class LoopData {
  volume = 0;
  curVolume = 0;
  voiceId = 0;
  voiceVol = -1;
  constructor(public sound: Sound) {}
}

const soundLoops = new Map<string, LoopData>();

function soundLoop(name: string, volume: number): void {
  if (volume <= 0.00001) return;
  let data = soundLoops.get(name);
  if (data === undefined) {
    data = new LoopData(getSound(name));
    soundLoops.set(name, data);
  }
  // Java SoundControl.loop: data.volume += vol, clamp 0..1
  data.volume = Mathf.clamp(data.volume + volume, 0, 1);
}

/** Java SoundControl.updateLoops (L408-445, subset — no pan, no pitch). */
function updateSoundLoops(): void {
  if (!state.isGame) {
    for (const data of soundLoops.values()) {
      if (data.voiceId > 0) data.sound.stopVoice(data.voiceId);
      data.voiceId = 0;
      data.voiceVol = -1;
      data.curVolume = 0;
    }
    soundLoops.clear();
    return;
  }
  if (state.isPaused) return;

  const avol = (Core.settings?.getInt('ambientvol', 100) ?? 100) / 100;

  for (const data of soundLoops.values()) {
    data.curVolume = Mathf.lerpDelta(data.curVolume, data.volume * avol, 0.11);

    const play = data.curVolume > 0.01;
    if (data.voiceId <= 0) {
      if (play) {
        data.voiceId = data.sound.loop(data.curVolume, 0, 1, false);
        data.voiceVol = data.curVolume;
      }
    } else if (data.curVolume <= 0.001) {
      data.sound.stopVoice(data.voiceId);
      data.voiceId = 0;
      data.voiceVol = -1;
    } else if (data.voiceVol >= 0 && Math.abs(data.curVolume - data.voiceVol) >= 0.1) {
      // DEViation: no Core.audio.set(id, vol) — re-anchor the loop voice
      data.sound.stopVoice(data.voiceId);
      data.voiceId = data.sound.loop(data.curVolume, 0, 1, false);
      data.voiceVol = data.curVolume;
    }

    data.volume = 0;
  }
}

// ---------------------------------------------------------------------------
// frame loop — Logic.updateWeather + envAttrs + state updates
// ---------------------------------------------------------------------------

/** Java Logic.updateWeather (L376-390). */
export function updateWeather(): void {
  for (let i = state.rules.weather.length - 1; i >= 0; i--) {
    const entry = state.rules.weather[i];
    const weather = entry.weather == null
      ? null
      : content.getByName<Weather>(ContentType.weather, entry.weather);

    if (weather == null) {
      // Java: state.rules.weather.removeAll(w -> w.weather == null)
      state.rules.weather.splice(i, 1);
      continue;
    }

    // update cooldown
    entry.cooldown -= Time.delta;

    // create new event when not active
    if ((entry.cooldown < 0 || entry.always) && !weather.isActive()) {
      const duration = entry.always ? Number.POSITIVE_INFINITY : Mathf.random(entry.minDuration, entry.maxDuration);
      entry.cooldown = duration + Mathf.random(entry.minFrequency, entry.maxFrequency);
      // Java: Tmp.v1.setToRandomDirection(); Call.createWeather(...)
      const theta = Math.random() * Math.PI * 2;
      const st = createWeatherState(weather, entry.intensity, duration);
      st.windVector.set(Math.cos(theta), Math.sin(theta));
    }
  }
}

/** Java Logic.update weather-attributes tail (L595-598). */
function applyEnvAttributes(): void {
  state.envAttrs.clear();
  state.envAttrs.add(state.rules.attributes);
  for (const w of weatherStates) {
    state.envAttrs.add(w.weather.attrs, w.opacity);
  }
}

/** All per-frame weather logic (Trigger.afterGameUpdate — see deviations). */
function updateWeatherRuntime(): void {
  if (!state.isGame || state.isEditor) return;

  updateWeather();

  // WeatherState.update (snapshot: updates may remove states)
  const snapshot = weatherStates.slice();
  for (const w of snapshot) {
    if (w.dead || !w.added) continue;
    w.update();
  }

  applyEnvAttributes();
  updateSoundLoops();
}

// ---------------------------------------------------------------------------
// campaign weather — PlanetGenerator.addWeather (L102-160)
// ---------------------------------------------------------------------------

/**
 * Terrain scan → rules.weather (Java PlanetGenerator.addWeather, called from
 * World.setSectorRules for every campaign sector load).
 */
export function addWeatherFromTerrain(rules: typeof state.rules): void {
  rules.weather.length = 0;

  // apply weather based on terrain
  const floorc = new Map<string, number>();
  const contentSet = new Set<unknown>();

  for (const tile of world.tiles) {
    if (world.getDarkness(tile.x, tile.y) >= 3) {
      continue;
    }

    const floor = tile.floor as unknown as { name: string; liquidDrop?: Liquid | null; itemDrop?: unknown };
    const overlay = tile.overlay as unknown as { name: string; itemDrop?: unknown };
    const liquid = floor.liquidDrop ?? null;
    if (floor.itemDrop != null) contentSet.add(floor.itemDrop);
    if (overlay.itemDrop != null) contentSet.add(overlay.itemDrop);
    if (liquid != null) contentSet.add(liquid);

    if (!tile.block.isStatic()) {
      floorc.set(floor.name, (floorc.get(floor.name) ?? 0) + 1);
      if (tile.overlayID !== 0) {
        floorc.set(overlay.name, (floorc.get(overlay.name) ?? 0) + 1);
      }
    }
  }

  // sort counts in descending order, remove blocks occurring < 30 times
  const entries = [...floorc.entries()].sort((a, b) => b[1] - a[1]).filter((e) => e[1] >= 30);
  const floors = entries.map((e) => e[0]);

  const hasSnow = floors.length > 0 && (floors[0].includes('ice') || floors[0].includes('snow'));
  const hasRain = floors.length > 0 && !hasSnow && contentSet.has(Liquids.water) && !floors[0].includes('sand');
  const hasDesert = floors.length > 0 && !hasSnow && !hasRain && floors[0] === 'sand';
  const hasSpores = floors.length > 0 && (floors[0].includes('spore') || floors[0].includes('moss') || floors[0].includes('tainted'));

  const add = (weather: Weather): void => {
    // Java new WeatherEntry(weather): duration*2/6 spacing, duration/2..*1.5
    rules.weather.push(new WeatherEntry(weather.name,
      weather.duration * 2, weather.duration * 6, weather.duration / 2, weather.duration * 1.5));
  };

  if (hasSnow) add(Weathers.snow);
  if (hasRain) {
    add(Weathers.rain);
    add(Weathers.fog);
  }
  if (hasDesert) add(Weathers.sandstorm);
  if (hasSpores) add(Weathers.sporestorm);
}

// ---------------------------------------------------------------------------
// render (registered at ClientLoadEvent — renderer.ts is not evaluated yet at
// this module's load time; see deviations in the module header)
// ---------------------------------------------------------------------------

/** Java Renderer.weatherAlpha (L43, L185-190). */
let weatherAlpha = 0;

/**
 * The weather render pass. Called every rendered frame from
 * renderer.drawOverlays (see deviations: drawUnder should be below blocks).
 * Each pass is queued at its Java layer via drawZ (Weather.java L328-341):
 * drawOver at Layer.weather (130) — the renderer's late flushZ runs it after
 * overlayUI (120) / buildBeam (122) / shields (125), which is the exact Java
 * order (W12-R9b C6); drawUnder at Layer.debris (20) — z-tagged, but the
 * single late flush still executes it above the block passes (see the
 * deviations note in the module header).
 */
export function drawWeatherRender(): void {
  weatherAlpha = Mathf.lerpDelta(weatherAlpha, 1, 0.08);

  // Java WeatherState.draw gate (L328)
  if (!(weatherAlpha > 0.0001) || !renderer.drawWeather) return;
  if (Core.settings !== null && !Core.settings.getBool('showweather', true)) return;

  for (const w of weatherStates) {
    drawZ(Layer.debris, () => {
      Draw.alpha(weatherAlpha * w.opacity * w.weather.opacityMultiplier);
      drawWeatherUnder(w.weather, w);
      Draw.reset();
    });
  }
  for (const w of weatherStates) {
    drawZ(Layer.weather, () => {
      Draw.alpha(weatherAlpha * w.opacity * w.weather.opacityMultiplier);
      drawWeatherOver(w.weather, w);
      Draw.reset();
    });
  }
}

// ---------------------------------------------------------------------------
// boot wiring
// ---------------------------------------------------------------------------

// Java Logic.update gates weather on !net.client() && !state.isEditor(); the
// port's afterGameUpdate trigger fires inside logic.update's unpaused block.
Events.run(Trigger.afterGameUpdate, updateWeatherRuntime);

// Java Logic Events.on(PlayEvent) (L91-97) — reset weather on play; campaign
// sectors additionally get their weather from the terrain (World.setSectorRules
// → PlanetGenerator.addWeather, which runs at sector load, before play).
Events.on(PlayEvent, () => {
  if (state.isCampaign) {
    addWeatherFromTerrain(state.rules);
  }

  // reset weather on play: shuffled cumulative cooldowns
  const randomWeather = state.rules.weather.slice();
  // Java Seq.shuffle (Fisher-Yates on the shared rand)
  for (let i = randomWeather.length - 1; i > 0; i--) {
    const j = Math.trunc(Math.random() * (i + 1));
    const tmp = randomWeather[i];
    randomWeather[i] = randomWeather[j];
    randomWeather[j] = tmp;
  }
  let sum = 0;
  for (const weather of randomWeather) {
    weather.cooldown = sum + Mathf.random(0, weather.maxFrequency);
    sum += weather.cooldown;
  }
});

// world unload / menu return — clear every state (Java Groups.clear)
function clearWeatherStates(): void {
  for (const w of weatherStates.slice()) w.remove();
  for (const data of soundLoops.values()) {
    if (data.voiceId > 0) data.sound.stopVoice(data.voiceId);
  }
  soundLoops.clear();
  weatherAlpha = 0;
}
Events.on(ResetEvent, clearWeatherStates);
Events.on(WorldLoadEvent, clearWeatherStates);

// renderer hooks — renderer.ts evaluates after this module (launcher import
// order), so registration waits for ClientLoadEvent (post-boot).
Events.on(ClientLoadEvent, () => {
  renderer.drawOverlays.push(drawWeatherRender);
});
