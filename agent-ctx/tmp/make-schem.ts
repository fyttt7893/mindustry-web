// W8-I1a test-schematic generator: builds a small .msch via the port's own
// schematic IO and prints base64 (run: bun agent-ctx/tmp/make-schem.ts).
import { Schematic, writeSchematicBase64 } from '@/game/mindustry/ui/dialogs-schematics';
import { content, ContentType } from '@/game/mindustry/core/content';
import { Items } from '@/game/mindustry/content/items';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import { Liquids } from '@/game/mindustry/content/liquids';
import { Blocks } from '@/game/mindustry/content/blocks';
Items.load(); StatusEffects.load(); Liquids.load(); Blocks.load();

const conveyor = content.getByName(ContentType.block, 'conveyor')!;
const wall = content.getByName(ContentType.block, 'copper-wall')!;
const sorter = content.getByName(ContentType.block, 'sorter')!;
const copper = content.getByName(ContentType.item, 'copper')!;

const s = new Schematic();
s.width = 6; s.height = 4;
s.tags.set('name', 'Test Build');
s.tags.set('description', 'conveyor + wall + sorter test');
s.labels = ['test'];
for (let i = 0; i < 4; i++) s.tiles.push({ block: conveyor, x: i, y: 1, config: { k: 0 }, rotation: 0 });
s.tiles.push({ block: wall, x: 5, y: 0, config: { k: 0 }, rotation: 0 });
s.tiles.push({ block: wall, x: 5, y: 1, config: { k: 0 }, rotation: 0 });
s.tiles.push({ block: sorter, x: 2, y: 2, config: { k: 5, ct: ContentType.item, id: copper.id, ref: copper }, rotation: 0 });

const b64 = await writeSchematicBase64(s);
console.log(b64);
// round-trip check
const { readSchematicBase64 } = await import('@/game/mindustry/ui/dialogs-schematics');
const back = readSchematicBase64(b64);
console.error(`roundtrip: ${back.width}x${back.height} ${back.tiles.length} tiles name=${back.name()}`);
