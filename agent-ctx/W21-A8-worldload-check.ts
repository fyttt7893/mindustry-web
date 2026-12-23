/**
 * W21-A8 — validate NetworkIO.loadWorld on the REAL v160.8 world stream
 * captured by the join probe (/tmp/W21-A8-worldstream.zlib), headless.
 */
import { readFileSync } from 'node:fs';
// Import order matters headlessly: maps.ts ↔ saveio.ts is an ESM cycle; letting
// maps.ts evaluate FIRST (like the browser bundle does) avoids the saveRegistry
// TDZ that a network-io-first import triggers.
import '@/game/mindustry/maps/maps';
// contentcreate — mirror boot/launcher.ts L279-318 (dynamic imports register
// all blocks/items/units so saveio's content lookups resolve)
const [
  { Items }, { StatusEffects }, { Liquids }, { Bullets }, { UnitTypes },
  { Blocks }, { Weathers }, { Planets, SectorPresets },
  { applyBlockBehaviors }, research,
] = await Promise.all([
  import('@/game/mindustry/content/items'),
  import('@/game/mindustry/content/statuses'),
  import('@/game/mindustry/content/liquids'),
  import('@/game/mindustry/entities/bullets'),
  import('@/game/mindustry/content/units'),
  import('@/game/mindustry/content/blocks'),
  import('@/game/mindustry/content/weathers'),
  import('@/game/mindustry/content/planets'),
  import('@/game/mindustry/world/blocks/apply'),
  import('@/game/mindustry/game/research'),
]);
Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load();
UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load();
SectorPresets.load(); applyBlockBehaviors(); research.initTechTree();
import { loadWorldFromZlib, netViewPos } from '@/game/mindustry/net/network-io';
import { state } from '@/game/mindustry/core/state';
import { world } from '@/game/mindustry/world/world';
import { Vars } from '@/game/mindustry/core/vars';

const bytes = readFileSync('/tmp/W21-A8-worldstream.zlib');
console.log(`world stream: ${bytes.length} bytes, first=${Array.from(bytes.slice(0, 8)).map((b) => b.toString(16).padStart(2, '0')).join(' ')}`);

const t0 = Date.now();
try {
  await loadWorldFromZlib(new Uint8Array(bytes));
  console.log(`loadWorldFromZlib OK in ${Date.now() - t0}ms`);
  console.log(`map="${state.map?.name}" ${world.tiles.width}x${world.tiles.height} wave=${state.wave} wavetime=${state.wavetime.toFixed(0)} viewPos=${JSON.stringify(netViewPos)}`);
  let floors = 0, walls = 0;
  const n = Math.min(500, world.tiles.array.length);
  for (let i = 0; i < n; i++) {
    const t = world.tiles.array[i];
    if (t && t.floor.id !== 0) floors++;
    if (t && t.block.id !== 0) walls++;
  }
  console.log(`sampled ${n} tiles: non-air floors=${floors} non-air blocks=${walls}`);
  console.log(`rules: mode=${state.rules?.attackMode ? 'attack' : 'survival'} playerName="${Vars.player.name}"`);
  console.log('WORLDLOAD OK');
} catch (e) {
  console.error(`loadWorldFromZlib FAILED: ${(e as Error).stack ?? e}`);
  process.exit(1);
}
