/**
 * Weather content registry — port of mindustry.content.Weathers (v159.7).
 * REGISTRATION ORDER IS SAVE-CRITICAL: snowing, rain, sandstorm, sporestorm,
 * fog, suspend-particles.
 * (Java field `snow` holds the content named "snowing".)
 */
import { Color } from '../../arc/graphics/color';
import { content } from '../core/content';
import { ParticleWeather, RainWeather } from '../type/types';
import { StatusEffects } from './statuses';
import { Liquids } from './liquids';

function hex(h: string): Color { return new Color().setHex(h); }
function grays(v: number): Color { return new Color(v, v, v, 1); }

export const Weathers = {
  rain: null as unknown as RainWeather,
  snow: null as unknown as ParticleWeather,
  sandstorm: null as unknown as ParticleWeather,
  sporestorm: null as unknown as ParticleWeather,
  fog: null as unknown as ParticleWeather,
  suspendParticles: null as unknown as ParticleWeather,

  load(): void {
    this.snow = content.handle(new ParticleWeather('snowing'));
    this.snow.particleRegion = 'particle';
    this.snow.sizeMax = 13;
    this.snow.sizeMin = 2.6;
    this.snow.density = 1200;
    this.snow.attrs.set('light', -0.15);
    this.snow.sound = 'windHowl'; // Sounds.windHowl
    this.snow.soundVol = 0;
    this.snow.soundVolOscMag = 1.5;
    this.snow.soundVolOscScl = 1100;
    this.snow.soundVolMin = 0.02;

    this.rain = content.handle(new RainWeather('rain'));
    this.rain.attrs.set('light', -0.2);
    this.rain.attrs.set('water', 0.2);
    this.rain.status = StatusEffects.wet;
    this.rain.sound = 'rain'; // Sounds.rain
    this.rain.soundVol = 0.25;
    this.rain.liquid = Liquids.water; // Java RainWeather field default

    this.sandstorm = content.handle(new ParticleWeather('sandstorm'));
    this.sandstorm.color = hex('f7cba4');
    this.sandstorm.noiseColor = hex('f7cba4');
    this.sandstorm.particleRegion = 'particle';
    this.sandstorm.drawNoise = true;
    this.sandstorm.useWindVector = true;
    this.sandstorm.sizeMax = 140;
    this.sandstorm.sizeMin = 70;
    this.sandstorm.minAlpha = 0;
    this.sandstorm.maxAlpha = 0.2;
    this.sandstorm.density = 1500;
    this.sandstorm.baseSpeed = 5.4;
    this.sandstorm.attrs.set('light', -0.1);
    this.sandstorm.attrs.set('water', -0.1);
    this.sandstorm.opacityMultiplier = 0.35;
    this.sandstorm.force = 0.1;
    this.sandstorm.sound = 'wind'; // Sounds.wind
    this.sandstorm.soundVol = 0.8;
    this.sandstorm.duration = 7 * 60 * 60; // 7f * Time.toMinutes

    this.sporestorm = content.handle(new ParticleWeather('sporestorm'));
    this.sporestorm.color = hex('7457ce');
    this.sporestorm.noiseColor = hex('7457ce');
    this.sporestorm.particleRegion = 'circle-small';
    this.sporestorm.drawNoise = true;
    this.sporestorm.statusGround = false;
    this.sporestorm.useWindVector = true;
    this.sporestorm.sizeMax = 5;
    this.sporestorm.sizeMin = 2.5;
    this.sporestorm.minAlpha = 0.1;
    this.sporestorm.maxAlpha = 0.8;
    this.sporestorm.density = 2000;
    this.sporestorm.baseSpeed = 4.3;
    this.sporestorm.attrs.set('spores', 1);
    this.sporestorm.attrs.set('light', -0.15);
    this.sporestorm.status = StatusEffects.sporeSlowed;
    this.sporestorm.opacityMultiplier = 0.5;
    this.sporestorm.force = 0.1;
    this.sporestorm.sound = 'wind'; // Sounds.wind
    this.sporestorm.soundVol = 0.7;
    this.sporestorm.duration = 7 * 60 * 60; // 7f * Time.toMinutes

    this.fog = content.handle(new ParticleWeather('fog'));
    this.fog.duration = 15 * 60 * 60; // 15f * Time.toMinutes
    this.fog.noiseLayers = 3;
    this.fog.noiseLayerSclM = 0.6; // Java assigns 0.8 then 0.6; the last value wins
    this.fog.noiseLayerAlphaM = 0.7;
    this.fog.noiseLayerSpeedM = 2;
    this.fog.baseSpeed = 0.05;
    this.fog.color = grays(0.4);
    this.fog.noiseColor = grays(0.4);
    this.fog.noiseScale = 1100;
    this.fog.noisePath = 'fog';
    this.fog.drawParticles = false;
    this.fog.drawNoise = true;
    this.fog.useWindVector = false;
    this.fog.xspeed = 1;
    this.fog.yspeed = 0.01;
    this.fog.attrs.set('light', -0.3);
    this.fog.attrs.set('water', 0.05);
    this.fog.opacityMultiplier = 0.47;

    this.suspendParticles = content.handle(new ParticleWeather('suspend-particles'));
    this.suspendParticles.color = hex('a7c1fa');
    this.suspendParticles.noiseColor = hex('a7c1fa');
    this.suspendParticles.particleRegion = 'particle';
    this.suspendParticles.statusGround = false;
    this.suspendParticles.useWindVector = true;
    this.suspendParticles.hidden = true;
    this.suspendParticles.sizeMax = 4;
    this.suspendParticles.sizeMin = 1.4;
    this.suspendParticles.minAlpha = 0.5;
    this.suspendParticles.maxAlpha = 1;
    this.suspendParticles.density = 10000;
    this.suspendParticles.baseSpeed = 0.03;
  },
};
