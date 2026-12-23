/**
 * W27-A2R canyon.msav deep-dive: patch ByteBuf readers to surface the exact
 * failing read (native RangeError "Out of bounds access" loses its stack
 * through readRegion's message-wrap).
 */
const store = new Map<string, string>();
(globalThis as unknown as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: unknown) => void store.set(k, String(v)),
  removeItem: (k: string) => store.delete(k),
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

import { ByteBuf } from '@/game/arc/util/io';

// instrument: wrap every reader with a position-reporting rethrow
for (const m of ['readByte', 'readUByte', 'readShort', 'readUShort', 'readInt', 'readLong', 'readFloat', 'readDouble', 'readBool', 'readBytes'] as const) {
  const orig = (ByteBuf.prototype as unknown as Record<string, Function>)[m] as (...a: unknown[]) => unknown;
  (ByteBuf.prototype as unknown as Record<string, Function>)[m] = function (...args: unknown[]) {
    try {
      return orig.apply(this, args);
    } catch (e) {
      throw new Error(`ByteBuf.${m} @pos=${(this as unknown as { pos: number }).pos} remaining=${(this as unknown as { remaining: number }).remaining} args=${JSON.stringify(args)}: ${e instanceof Error ? e.message : String(e)}\nINNER STACK: ${e instanceof Error ? e.stack : ''}`);
    }
  };
}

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

world.clear();
state.set(State.playing);
try {
  await MapIO.loadMap(new Fi(process.argv[2] ?? 'maps/default/canyon.msav', 'internal'), world.context);
  console.log('LOADED ok, buildings=' + world.builds().length);
} catch (e) {
  console.log('THREW: ' + (e as Error).message);
  console.log('OUTER STACK:\n' + (e as Error).stack);
}
