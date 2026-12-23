/**
 * W27-A1 map scanner: which built-in maps contain regen-projector /
 * payload-router buildings (the readRegion-error blocks W26-B saw)?
 */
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

const maps = process.argv.slice(2);
for (const m of maps) {
  // reset world between loads
  world.clear();
  state.set(State.playing);
  const errs: string[] = [];
  const origErr = console.error;
  console.error = (...a: unknown[]) => { errs.push(a.map(String).join(' ')); origErr(...a as never[]); };
  try {
    await MapIO.loadMap(new Fi(m, 'internal'), world.context);
  } catch (e) {
    console.error = origErr;
    console.log(`${m}: LOAD THREW ${(e as Error).message}`);
    continue;
  }
  console.error = origErr;
  const regen = world.builds().filter((b) => b.block?.name === 'regen-projector').length;
  const router = world.builds().filter((b) => b.block?.name === 'payload-router').length;
  const readErrs = errs.filter((e) => e.includes('Failed to read'));
  console.log(`${m}: buildings=${world.builds().length} regen=${regen} payloadRouter=${router} readErrs=${readErrs.length}${readErrs.length > 0 ? ' :: ' + readErrs.slice(0, 2).join(' | ') : ''}`);
}
