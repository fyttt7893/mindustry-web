/** Quick probe: which blocks does wasteland.msav reference (read errors seen?). */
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
import { state, State } from '@/game/mindustry/core/state';
import { Team } from '@/game/mindustry/core/teams';
import { Vars } from '@/game/mindustry/core/vars';

// patch console.error to SEE the read errors that W26-B saw
const origErr = console.error;
const errors: string[] = [];
console.error = (...args: unknown[]) => { errors.push(args.join(' ')); origErr(...(args as [unknown, ...unknown[]])); };

const bytes = new Uint8Array(readFileSync('/home/z/my-project/public/assets/maps/default/wasteland.msav'));
const fi = { readBytes: async () => bytes, path: () => 'maps/default/wasteland.msav', nameWithoutExtension: () => 'wasteland', exists: () => true } as never;
const info = await MapIO.createMap(fi, false);
const gameMap = GameMap.fromInfo(info);
state.reset();
state.set(State.playing);
await MapIO.loadMap(fi, world.context);
console.log('loaded. errors during load:', errors.length);
for (const e of errors.slice(0, 10)) console.log('ERR:', e.slice(0, 200));

// survey blocks present
const counts = new Map<string, number>();
for (const t of world.tiles) {
  const n = t.block.name;
  if (n !== 'air') counts.set(n, (counts.get(n) ?? 0) + 1);
}
console.log('distinct blocks:', counts.size);
console.log('has regen-projector:', counts.get('regen-projector') ?? 0, 'has payload-router:', counts.get('payload-router') ?? 0);
console.log('top blocks:', [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([n, c]) => `${n}:${c}`).join(' '));

// power network audit: how many powered builds / graphs
let powered = 0, links = 0;
for (const t of world.tiles) {
  if (t.build !== null && t.isCenter()) {
    const b = t.build as unknown as { power?: { links: number[] } | null };
    if (b.power !== null) { powered++; links += b.power.links.length; }
  }
}
console.log('powered buildings:', powered, 'total links:', links);
