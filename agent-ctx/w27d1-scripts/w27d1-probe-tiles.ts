const store = new Map<string, string>();
(globalThis as unknown as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: unknown) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
};
const realFetch = globalThis.fetch;
(globalThis as unknown as { fetch: unknown }).fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = typeof url === 'string' ? url : url instanceof URL ? url.pathname : (url as Request).url;
  if (u.startsWith('/assets/')) {
    const f = Bun.file('/home/z/my-project/public' + u);
    if (await f.exists()) return new Response(await f.arrayBuffer(), { status: 200 });
    return new Response('', { status: 404 });
  }
  return realFetch(url as never, init as never);
}) as typeof fetch;
import '@/game/mindustry/content/units';
import { Items } from '@/game/mindustry/content/items';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import { Liquids } from '@/game/mindustry/content/liquids';
import { Bullets } from '@/game/mindustry/entities/bullets';
import { UnitTypes } from '@/game/mindustry/content/units';
import { Blocks } from '@/game/mindustry/content/blocks';
import { Weathers } from '@/game/mindustry/content/weathers';
import { Planets, SectorPresets } from '@/game/mindustry/content/planets';
import { applyBlockBehaviors } from '@/game/mindustry/world/blocks/apply';
Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load();
UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();
applyBlockBehaviors();
import { world } from '@/game/mindustry/world/world';
import { state, State } from '@/game/mindustry/core/state';
import { Fi } from '@/game/arc/files/fi';
import { MapIO } from '@/game/mindustry/io/mapio';
await MapIO.loadMap(new Fi('maps/erekir/onset.msav', 'internal'), world.context);
state.set(State.playing);
console.log('map size', world.width(), world.height());
const counts = new Map<string, number>();
let air = 0, nonAir = 0, solidCount = 0;
for (let x = 0; x < world.width(); x += 1) {
  for (let y = 0; y < world.height(); y += 1) {
    const t = world.tile(x, y);
    if (t === null) continue;
    const n = t.block.name;
    counts.set(n, (counts.get(n) ?? 0) + 1);
    if (n === 'air') air++; else nonAir++;
    if (t.solid()) solidCount++;
  }
}
console.log('air tiles:', air, 'nonAir:', nonAir, 'solid:', solidCount);
console.log('top block names:', [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12));
// largest clear rect scan (40x40) without the solid check
let found = 0;
for (let x = 40; x < world.width() - 40 && found < 3; x += 2) {
  for (let y = 40; y < world.height() - 40 && found < 3; y += 2) {
    let ok = true;
    outer:
    for (let dx = 0; dx < 40; dx += 1) {
      for (let dy = 0; dy < 40; dy += 1) {
        const t = world.tile(x + dx - 8, y + dy - 8);
        if (t === null || t.block.name !== 'air') { ok = false; break outer; }
      }
    }
    if (ok) { console.log('air-only 40x40 at', x, y); found++; }
  }
}
console.log('found', found);
