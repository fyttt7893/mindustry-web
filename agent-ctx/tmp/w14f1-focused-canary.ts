// W14-F1 focused canary: boot MY touched modules WITHOUT the launcher graph
// (W14-A3's in-flight game/launchanim.ts currently breaks the full-graph boot
// — their file, not mine). Verifies: turret rigs still build (incl. smite/
// malign direct turretHeatLayer), drawparts flush exports, renderer module
// boot, production/distribution module boot + lastPlacedItemBridge export.
import '@/game/mindustry/world/blocks/turrets';
import '@/game/mindustry/graphics/renderer';
import '@/game/mindustry/graphics/drawparts';
import '@/game/mindustry/world/blocks/production';
import '@/game/mindustry/world/blocks/distribution';
import { turretDrawerRig, bulletFromAmmoData } from '@/game/mindustry/world/blocks/turrets';
import { flushHeatGlowsBelow, flushHeatGlows } from '@/game/mindustry/graphics/drawparts';
import { lastPlacedItemBridge } from '@/game/mindustry/world/blocks/distribution';
import type { AmmoData } from '@/game/mindustry/content/blocks-def';

// probe 1: every rig still builds (direct p.turretHeatLayer assignments).
let n = 0;
for (const name of ['duo', 'scatter', 'salvo', 'cyclone', 'diffuse', 'sublimate', 'titan', 'disperse', 'afflict', 'lustre', 'scathe', 'smite', 'malign', 'lancer', 'meltdown']) {
  const rig = turretDrawerRig(name);
  if (rig != null) {
    n++;
    if (rig.parts.length === 0) throw new Error(`empty rig ${name}`);
  }
}
console.log(`turret rigs OK (${n} rigs built)`);

// probe 2: AmmoData hitColor/chargeEffect keys typecheck at the def level and
// still map through bulletFromAmmoData (W13-A2 P2).
const md = bulletFromAmmoData({
  type: 'ContinuousLaserBulletType', speed: 0, damage: 78, length: 200, hitEffect: 'hitMeltdown',
  ammoMultiplier: 1, hitColor: 'ffb98b', timescaleDamage: true,
} as AmmoData)!;
if (md.hitColor.toString() !== '#ffb98bff') throw new Error(`meltdown hitColor not mapped: ${md.hitColor}`);

// probe 3: new drawparts flush split export exists and no-ops on empty queue.
flushHeatGlowsBelow(60);
flushHeatGlows();
console.log('drawparts flush split OK');

// probe 4: distribution accessor exported (returns null pre-world).
if (typeof lastPlacedItemBridge !== 'function') throw new Error('lastPlacedItemBridge missing');
console.log('lastPlacedItemBridge export OK');

// probe 5: separator seeded chain — randomSeedInt matches arc's INT overload
// shape for the separator pick (deterministic per seed, inclusive range).
import { randomSeedInt } from '@/game/mindustry/graphics/layer';
const sum = 12; // separator results 5+3+2+2
const picks: number[] = [];
let seed = randomSeedInt(1234, 0, 2147483646); // created() init
for (let k = 0; k < 5; k++) picks.push(randomSeedInt(seed++, 0, sum - 1));
if (picks.some((p) => p < 0 || p > sum - 1)) throw new Error(`pick out of range: ${picks}`);
const again: number[] = [];
let seed2 = randomSeedInt(1234, 0, 2147483646);
for (let k = 0; k < 5; k++) again.push(randomSeedInt(seed2++, 0, sum - 1));
if (picks.join(',') !== again.join(',')) throw new Error('seeded chain not deterministic');
console.log(`separator seeded chain OK (${picks.join(',')}) — deterministic, in [0,${sum - 1}]`);

console.log('W14-F1 focused canary OK');
