/**
 * W27-A2R full-map scan: load every built-in .msav and record which blocks
 * fail tile-entity reads (the F2 byte-mismatch census).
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

const fs = require('fs');
function walk(d: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.isDirectory()) walk(d + '/' + e.name, out);
    else if (e.name.endsWith('.msav')) out.push(d + '/' + e.name);
  }
  return out;
}
const maps = walk('public/assets/maps').map((p) => p.replace('public/assets/', ''));
const only = process.argv.slice(2);
const list = only.length ? only : maps;

let fail = 0;
for (const m of list) {
  world.clear();
  state.set(State.playing);
  const errs: string[] = [];
  const origErr = console.error;
  console.error = (...a: unknown[]) => { errs.push(a.map(String).join(' ')); };
  try {
    await MapIO.loadMap(new Fi(m, 'internal'), world.context);
    console.error = origErr;
    const readErrs = errs.filter((e) => e.includes('Failed to read'));
    if (readErrs.length > 0) {
      fail++;
      console.log(`FAIL ${m.replace('public/assets/', '')} :: ${readErrs.slice(0, 2).join(' | ')}`);
    } else {
      console.log(`ok   ${m.replace('public/assets/', '')} buildings=${world.builds().length}`);
    }
  } catch (e) {
    console.error = origErr;
    fail++;
    console.log(`THROW ${m.replace('public/assets/', '')} :: ${(e as Error).message}`);
  }
}
console.log(`\n${list.length} maps, ${fail} failing`);
