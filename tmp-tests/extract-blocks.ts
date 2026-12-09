import { content, ContentType } from '@/game/mindustry/core/content';
import { Blocks } from '@/game/mindustry/content/blocks';

Blocks.load();
const blocks = content.blocks();
console.log(JSON.stringify(blocks.map((b: { name: string }) => b.name)));
