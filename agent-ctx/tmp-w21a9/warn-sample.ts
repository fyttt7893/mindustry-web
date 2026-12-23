import '@/game/boot/launcher';
import '@/game/mindustry/ui/ui';
import { Items } from '@/game/mindustry/content/items';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import { Liquids } from '@/game/mindustry/content/liquids';
import { Bullets } from '@/game/mindustry/entities/bullets';
import { UnitTypes } from '@/game/mindustry/content/units';
import { Blocks } from '@/game/mindustry/content/blocks';
import { Weathers } from '@/game/mindustry/content/weathers';
import { Planets, SectorPresets } from '@/game/mindustry/content/planets';
import { applyBlockBehaviors } from '@/game/mindustry/world/blocks/apply';
import { readZip } from '@/game/mods/loader/zip-reader';
import { parseModContent } from '@/game/mods/loader/content-parser';
Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load(); UnitTypes.load();
Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load(); applyBlockBehaviors();
for (const f of ['3snake3-sapphirium.zip', 'alexandremonoyioudis-vanillabigturrets.zip', 'aerodynamic-lawyer-ceruisairm.zip']) {
  const bytes = new Uint8Array(await Bun.file(`/tmp/mods-test/${f}`).arrayBuffer());
  const r = parseModContent('x', readZip(bytes));
  const counts = new Map<string, number>();
  for (const w of r.warnings) {
    const m = w.replace(/'[^']*'/g, "'..'").replace(/\[.*?\]/g, '[..]');
    counts.set(m, (counts.get(m) ?? 0) + 1);
  }
  console.log(`\n=== ${f} (${r.warnings.length} warnings) ===`);
  for (const [k, v] of [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`  ${v}x ${k}`);
}
