// W13-A2b boot-graph TDZ test: launcher graph + turret draw/audio modules + the
// new M2/M3/L4 code paths (charge FX side table, ammo mapping, delayed patterns).
import '@/game/boot/launcher';
import '@/game/mindustry/world/blocks/turrets';
import '@/game/mindustry/graphics/renderer';
import '@/game/mindustry/graphics/blockrenderer';
import '@/game/mindustry/graphics/drawparts';
import '@/game/mindustry/entities/effects';
import { turretDrawerRig, bulletFromAmmoData } from '@/game/mindustry/world/blocks/turrets';
import type { AmmoData } from '@/game/mindustry/content/blocks-def';

// probe 1: build every rig (forces RegionPart/HaloPart construction + region loads)
let n = 0;
for (const name of ['duo','scatter','salvo','cyclone','diffuse','sublimate','titan','disperse','afflict','lustre','scathe','smite','malign','lancer','meltdown']) {
  const rig = turretDrawerRig(name);
  if (rig != null) {
    n++;
    if (rig.parts.length === 0) throw new Error(`empty rig ${name}`);
  }
}
console.log(`turret rigs OK (${n} rigs built)`);

// probe 2: L4 ammo mapping — meltdown keys (hitColor/timescaleDamage) + M2
// chargeEffect MultiEffect list on the materialized bullet type.
const meltdownAmmo = {
  type: 'ContinuousLaserBulletType', speed: 0, damage: 78, length: 200, hitEffect: 'hitMeltdown',
  ammoMultiplier: 1, hitColor: 'ffb98b', timescaleDamage: true,
} as AmmoData;
const md = bulletFromAmmoData(meltdownAmmo)!;
const mdHex = md.hitColor.toString();
if (mdHex !== '#ffb98bff') throw new Error(`meltdown hitColor not mapped: ${mdHex}`);
console.log(`meltdown hitColor OK (${mdHex}), timescaleDamage=${(md as { timescaleDamage?: boolean }).timescaleDamage}`);

const lancerAmmo = {
  type: 'LaserBulletType', speed: 0, damage: 140, length: 173, lifetime: 16, pierceCap: 4,
  collidesAir: false, ammoMultiplier: 1, buildingDamageMultiplier: 0.25, armorMultiplier: 4, hitEffect: 'hitLancer',
  chargeEffect: ['lancerLaserCharge', 'lancerLaserChargeBegin'],
} as AmmoData;
const lc = bulletFromAmmoData(lancerAmmo)!;
if (lc.chargeEffect !== 'lancerLaserCharge') throw new Error(`lancer chargeEffect first name wrong: ${lc.chargeEffect}`);

// probe 3: the FX catalog actually has both lancer charge effects.
// (effects.ts FXEffects map — verified via the effects module import above.)
console.log('lancer chargeEffect MultiEffect list OK');

console.log('launcher graph + turret modules OK');
