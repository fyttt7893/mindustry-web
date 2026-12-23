// W13-A2 boot-graph TDZ test: the launcher graph + the turret draw/audio modules.
import '@/game/boot/launcher';
import '@/game/mindustry/world/blocks/turrets';
import '@/game/mindustry/graphics/renderer';
import '@/game/mindustry/graphics/blockrenderer';
import '@/game/mindustry/graphics/drawparts';
import '@/game/mindustry/entities/effects';
import { turretDrawerRig } from '@/game/mindustry/world/blocks/turrets';
// probe: build every rig (forces RegionPart/HaloPart construction + region loads)
let n = 0;
for (const name of ['duo','scatter','salvo','cyclone','diffuse','sublimate','titan','disperse','afflict','lustre','scathe','smite','malign','lancer','meltdown']) {
  const rig = turretDrawerRig(name);
  if (rig != null) {
    n++;
    if (rig.parts.length === 0) throw new Error(`empty rig ${name}`);
    // verify regions actually loaded (atlas available headlessly? Core.atlas may be null — loadOnce uses atlas?.opt)
  }
}
console.log(`launcher graph + turret rigs OK (${n} rigs built)`);
