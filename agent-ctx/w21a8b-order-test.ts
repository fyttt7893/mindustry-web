import '@/game/mindustry/world/blocks/turrets';
import '@/game/mindustry/maps/maps';
console.log('stage1 ok: turrets + maps evaluated');
const [{ Items }, { StatusEffects }, { Liquids }, { Bullets }] = await Promise.all([
  import('@/game/mindustry/content/items'),
  import('@/game/mindustry/content/statuses'),
  import('@/game/mindustry/content/liquids'),
  import('@/game/mindustry/entities/bullets'),
]);
Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load();
console.log('stage2 ok: base content loaded');
