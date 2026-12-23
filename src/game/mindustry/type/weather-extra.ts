/**
 * weather-extra.ts — port of the two remaining mindustry/type/weather
 * classes (v159.7): SolarFlare + MagneticStorm (W18-D1, items 27+28).
 *
 * Java sources (mindustry/type/weather/, v159.7 c9686eb5):
 *   SolarFlare.java     (12 L) — `//TODO` upstream stub: extends Weather,
 *                          constructor only, no behavior.
 *   MagneticStorm.java   (12 L) — identical `//TODO` stub.
 *
 * VANILLA REGISTRATION STATUS (verified): neither class is instantiated by
 * mindustry/content/Weathers.java (which registers exactly 6 weathers:
 * snowing, rain, sandstorm, sporestorm, fog, suspend-particles — the port's
 * content/weathers.ts mirrors that set 1:1). They exist in the Java source
 * for mods/ClassMap lookups only; this port keeps them for 1:1 source
 * coverage with the same status (present, unregistered — never content).
 *
 * Base class: type/types.ts `Weather` (mindustry/type/Weather.java port,
 * L687-712 there) — the same base ParticleWeather/RainWeather extend.
 */
import { Weather } from './types';

/**
 * Java SolarFlare (SolarFlare.java L5-11):
 * `//TODO` — `public class SolarFlare extends Weather` with a single
 * `SolarFlare(String name)` constructor delegating to `super(name)`.
 */
export class SolarFlare extends Weather {
  // Java L8-10: SolarFlare(String name) { super(name); } — the Weather base
  // constructor (types.ts L705) performs the same UnlockableContent init.
  // Upstream never gave this class behavior (the //TODO at L5 is upstream's).
  constructor(name: string) {
    super(name);
  }
}

/**
 * Java MagneticStorm (MagneticStorm.java L5-11):
 * `//TODO` — identical stub shape: extends Weather, constructor only.
 */
export class MagneticStorm extends Weather {
  // Java L8-10: MagneticStorm(String name) { super(name); }
  constructor(name: string) {
    super(name);
  }
}
