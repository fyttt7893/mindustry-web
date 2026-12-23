// W10-V1c: tiny copper-only schematic for the in-game import test (conveyors +
// copper wall). Prints the base64 string + length.
import { Schematic, writeSchematicBase64 } from '@/game/mindustry/ui/dialogs-schematics';
import { content, ContentType } from '@/game/mindustry/core/content';
import { Items } from '@/game/mindustry/content/items';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import { Liquids } from '@/game/mindustry/content/liquids';
import { Blocks } from '@/game/mindustry/content/blocks';
Items.load(); StatusEffects.load(); Liquids.load(); Blocks.load();

const conveyor = content.getByName(ContentType.block, 'conveyor')!;
const wall = content.getByName(ContentType.block, 'copper-wall')!;

const s = new Schematic();
s.width = 6; s.height = 2;
s.tags.set('name', 'Copper Line');
s.tags.set('description', 'v1c ghost placement test');
s.labels = ['test'];
for (let i = 0; i < 5; i++) s.tiles.push({ block: conveyor, x: i, y: 0, config: { k: 0 }, rotation: 0 });
s.tiles.push({ block: wall, x: 5, y: 1, config: { k: 0 }, rotation: 0 });

const b64 = await writeSchematicBase64(s);
console.log('LEN', b64.length);
console.log(b64);
const { readSchematicBase64 } = await import('@/game/mindustry/ui/dialogs-schematics');
const back = readSchematicBase64(b64);
console.error(`roundtrip: ${back.width}x${back.height} ${back.tiles.length} tiles name=${back.name()}`);
