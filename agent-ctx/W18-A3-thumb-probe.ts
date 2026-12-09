/**
 * W18-A3 probe v3: generate REAL map previews headlessly — full content load
 * chain (launcher.ts L271-277 order), no fake registry. Dumps per-map color
 * stats so the "Domain thumbnail is blank/black" orchestrator note can be
 * classified: legit dark map vs. failed/exceptional preview.
 */
import { MapIO } from '@/game/mindustry/io/mapio';
import { Items } from '@/game/mindustry/content/items';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import { Liquids } from '@/game/mindustry/content/liquids';
import { Bullets } from '@/game/mindustry/entities/bullets';
import { UnitTypes } from '@/game/mindustry/content/units';
import { Blocks } from '@/game/mindustry/content/blocks';
import { Weathers } from '@/game/mindustry/content/weathers';
import { Planets, SectorPresets } from '@/game/mindustry/content/planets';
import type { Fi } from '@/game/arc/files/fi';

Items.load();
StatusEffects.load();
Liquids.load();
Bullets.load();
UnitTypes.load();
Blocks.load();
Weathers.load();
Planets.load();
SectorPresets.load();

async function fileFi(path: string): Promise<Fi> {
  const bytes = new Uint8Array(await Bun.file(path).arrayBuffer());
  const name = path.split('/').pop() ?? 'map.msav';
  return {
    path: () => `maps/builtin:${name}`,
    readBytes: async () => bytes,
    extEquals: (ext: string) => name.endsWith(`.${ext}`),
    name: () => name,
  } as unknown as Fi;
}

function dump(pixmap: { pixels: Uint32Array | Int32Array; width: number; height: number }, label: string): void {
  const colors = new Map<number, number>();
  let black = 0;
  for (const c of pixmap.pixels) {
    if ((c & 0xffffff) === 0) black++;
    colors.set(c, (colors.get(c) ?? 0) + 1);
  }
  const top = [...colors.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
    .map(([c, n]) => `0x${(c >>> 0).toString(16).padStart(8, '0')}×${n}`);
  console.log(`[${label}] ${pixmap.width}x${pixmap.height} distinct=${colors.size} black=${black}/${pixmap.pixels.length}`);
  console.log(`  top: ${top.join(' ')}`);
}

for (const name of ['domain', 'archipelago', 'caldera', 'debrisField', 'fork', 'glacier']) {
  const path = `/home/z/my-project/public/assets/maps/default/${name}.msav`;
  try {
    const fi = await fileFi(path);
    const info = await MapIO.createMap(fi, true);
    const map = { fi, width: info.width, height: info.height, teams: new Set<number>(), spawns: 0 };
    const result = await MapIO.generatePreviewData(map as never);
    dump(result.pixmap as never, `${name} v${info.version}`);
  } catch (e) {
    console.log(`[${name}] THREW: ${(e as Error).message} @ ${(e as Error).stack?.split('\n')[1]?.trim()}`);
  }
}
