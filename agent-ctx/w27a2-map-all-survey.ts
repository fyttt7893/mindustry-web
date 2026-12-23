/**
 * Survey ALL built-in maps: which load cleanly, which throw read errors, and
 * which contain regen-projector / payload-router (the blocks in W26-B's
 * "Failed to read tile entity" errors).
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
import { readFileSync, readdirSync } from 'node:fs';
Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load();
UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();
applyBlockBehaviors();

import { world } from '@/game/mindustry/world/world';
import { MapIO } from '@/game/mindustry/io/mapio';
import { GameMap } from '@/game/mindustry/maps/maps';
import { state, State } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';

const errors: string[] = [];
const origErr = console.error;
console.error = (...args: unknown[]) => { errors.push(args.join(' ').slice(0, 300)); };

const dir = '/home/z/my-project/public/assets/maps/erekir/';
for (const f of readdirSync(dir)) {
  if (!f.endsWith('.msav')) continue;
  errors.length = 0;
  state.reset();
  state.set(State.playing);
  world.loadGenerator(1, 1, () => {}); // reset world between maps
  const bytes = new Uint8Array(readFileSync(dir + f));
  const fi = { readBytes: async () => bytes, path: () => 'maps/erekir/' + f, nameWithoutExtension: () => f.replace('.msav', ''), exists: () => true } as never;
  let ok = true, info = '';
  try {
    const mapInfo = await MapIO.createMap(fi, false);
    const gameMap = GameMap.fromInfo(mapInfo);
    await MapIO.loadMap(fi, world.context);
    // count interesting blocks
    let regen = 0, payr = 0, drills = 0, powered = 0;
    for (const t of world.tiles) {
      const n = t.block.name;
      if (n === 'regen-projector') regen++;
      if (n === 'payload-router') payr++;
      if (t.build !== null && t.isCenter() && t.build.power !== null) powered++;
    }
    info = `regen=${regen} payr=${payr} powered=${powered}`;
  } catch (e) {
    ok = false;
    info = 'LOAD FAILED: ' + (e as Error).message.slice(0, 180);
  }
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${f.padEnd(18)} ${info}` + (errors.length ? `\n     console.error x${errors.length}: ${errors[0]}` : ''));
}
console.error = origErr;
