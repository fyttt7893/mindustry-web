/**
 * W27-A2 probe — double map load in one process (the browser flow: play →
 * quit to menu → play again). W26-B saw readRegion misalignment errors
 * ("Failed to read tile entity of block: regen-projector/payload-router")
 * interrupting startGame on RETRY — i.e. the SECOND load in a process.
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
import { state, State, Gamemode } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { logic } from '@/game/mindustry/game/logic';
import { Time } from '@/game/arc/util/time';

const errors: string[] = [];
const origErr = console.error;
console.error = (...args: unknown[]) => { errors.push(args.join(' ').slice(0, 250)); origErr(...(args as [unknown, ...unknown[]])); };

const files = readdirSync('/home/z/my-project/public/assets/maps/erekir/').filter((f) => f.endsWith('.msav'));

async function loadOnce(file: string): Promise<'ok' | 'fail'> {
  errors.length = 0;
  const bytes = new Uint8Array(readFileSync('/home/z/my-project/public/assets/maps/erekir/' + file));
  const fi = {
    readBytes: async () => bytes,
    path: () => 'maps/erekir/' + file,
    name: () => file.replace('.msav', ''),
    nameWithoutExtension: () => file.replace('.msav', ''),
    exists: () => true,
  } as never;
  try {
    const info = await MapIO.createMap(fi, false);
    const gameMap = GameMap.fromInfo(info);
    state.reset();
    state.set(State.playing);
    await MapIO.loadMap(fi, world.context);
    const rules = gameMap.applyRules(Gamemode.survival);
    logic.beginRun(null, rules);
    // play 3 s
    for (let i = 0; i < 180; i++) { Time.update(1 / 60); logic.update(); }
    return 'ok';
  } catch (e) {
    return 'fail: ' + (e as Error).message.slice(0, 120);
  }
}

for (const f of files) {
  const r1 = await loadOnce(f);
  const r2 = await loadOnce(f); // quit-to-menu → play again
  const errs2 = errors.slice();
  const r3 = await loadOnce(f);
  console.log(`${f.padEnd(20)} load1=${r1 === 'ok' ? 'ok' : r1} load2=${r2 === 'ok' ? 'ok' : r2} load3=${r3 === 'ok' ? 'ok' : r3}` +
    (errs2.length ? `\n   err2: ${errs2[0]}` : '') + (errors.length ? `\n   err3: ${errors[0]}` : ''));
}
console.error = origErr;
console.log('done');
