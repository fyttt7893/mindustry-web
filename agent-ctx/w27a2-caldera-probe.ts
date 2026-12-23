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
import { readFileSync } from 'node:fs';
Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load();
UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();
applyBlockBehaviors();
import { world } from '@/game/mindustry/world/world';
import { MapIO } from '@/game/mindustry/io/mapio';
import { GameMap } from '@/game/mindustry/maps/maps';
import { state, State, Gamemode } from '@/game/mindustry/core/state';
import { logic } from '@/game/mindustry/game/logic';
import { Time } from '@/game/arc/util/time';

for (const file of ['caldera-erekir', 'origin', 'siege']) {
  const bytes = new Uint8Array(readFileSync(`/home/z/my-project/public/assets/maps/erekir/${file}.msav`));
  const fi = {
    readBytes: async () => bytes,
    path: () => `maps/erekir/${file}.msav`,
    name: () => file,
    nameWithoutExtension: () => file,
    extension: () => 'msav',
    sibling: (n: string) => ({ name: () => n, path: () => '/' + n, exists: () => false, readBytes: async () => new Uint8Array(0) }),
    exists: () => true,
  } as never;
  try {
    const info = await MapIO.createMap(fi, false);
    const gameMap = GameMap.fromInfo(info);
    state.reset(); state.set(State.playing);
    await MapIO.loadMap(fi, world.context);
    const rules = gameMap.applyRules(Gamemode.survival);
    logic.beginRun(null, rules);
    for (let i = 0; i < 300; i++) { Time.update(1 / 60); logic.update(); }
    console.log(file, 'OK');
  } catch (e) {
    console.log(file, 'FAIL:', (e as Error).message.slice(0, 200));
  }
}
