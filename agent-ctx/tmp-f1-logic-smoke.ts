/**
 * W20R-F1 D2/D3/D7 smoke test (bun) — logic.ts attackAfterWaves branch,
 * enemies count semantics (type.isEnemy), stats event listeners.
 * Run: cd /home/z/my-project && bun agent-ctx/tmp-f1-logic-smoke.ts
 */
// bun lacks localStorage — shim it (research/appSettings persistence).
const store = new Map<string, string>();
(globalThis as unknown as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: unknown) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
};

// content/units first: pre-existing runtime cycle (unit.ts → world →
// generators → blocks → payloads → content/units.ts extends Unit) is
// bun-safe only in this entry order.
import '@/game/mindustry/content/units';
import { Items } from '@/game/mindustry/content/items';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import { Liquids } from '@/game/mindustry/content/liquids';
import { Bullets } from '@/game/mindustry/entities/bullets';
import { UnitTypes } from '@/game/mindustry/content/units';
import { Blocks } from '@/game/mindustry/content/blocks';
import { Weathers } from '@/game/mindustry/content/weathers';
import { Planets, SectorPresets } from '@/game/mindustry/content/planets';
import { logic } from '@/game/mindustry/game/logic';
import { state, State } from '@/game/mindustry/core/state';
import { Team } from '@/game/mindustry/core/teams';
import { Groups } from '@/game/mindustry/entities/groups';
import { Events, SectorCaptureEvent, BlockDestroyEvent, UnitCreateEvent } from '@/game/mindustry/core/events';

// mirror the launcher's content load order
Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load();
UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();

let failures = 0;
const expect = (label: string, got: unknown, want: unknown): void => {
  const ok = got === want;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: got=${JSON.stringify(got)} want=${JSON.stringify(want)}`);
};

let captures = 0;
Events.on(SectorCaptureEvent, () => { captures++; });

// ---------------------------------------------------------------------------
// D2 — intersect (erekir-36) attackAfterWaves
// ---------------------------------------------------------------------------
const checkGameState = (logic as unknown as { checkGameState: () => void }).checkGameState.bind(logic);

// stage: campaign on erekir intersect, wave 9 cleared
state.rules.sector = 'erekir-36';
state.rules.waves = true;
state.rules.winWave = 9;        // dialogs-campaign writes preset.captureWave here
state.wave = 9;
state.enemies = 0;
state.rules.ghostBlocks = false; // keep the defense.ts ghost listener out of fake builds
const playerCore = { team: Team.sharded, block: { unitCapModifier: 10, size: 3 }, items: { get: () => 0 } };
const enemyCore = { team: Team.crux, block: { unitCapModifier: 10, size: 3 }, items: { get: () => 0 } };
state.teams.registerCore(playerCore as never);
state.teams.registerCore(enemyCore as never);
// sanity: the preset lookup actually resolves intersect (erekir, sector 36)
const checkPreset = (logic as unknown as { __f1?: never });
void checkPreset;

checkGameState();
expect('D2: attackMode enabled after win wave', state.rules.attackMode, true);
expect('D2: waves disabled', state.rules.waves, false);
expect('D2: NOT captured yet', captures, 0);

checkGameState(); // still enemy cores → still not captured
expect('D2: still not captured with enemy cores alive', captures, 0);

state.teams.unregisterCore(enemyCore as never);
checkGameState(); // cores dead → NOW captured
expect('D2: captured after enemy cores die', captures, 1);
expect('D2: attackMode reset by sectorCapture', state.rules.attackMode, false);

// control: a NON-attackAfterWaves campaign sector captures directly
captures = 0;
state.rules.sector = 'erekir-10'; // onset
state.rules.waves = true;
state.rules.attackMode = false;
state.rules.winWave = 3;
state.wave = 3;
state.teams.registerCore(enemyCore as never);
checkGameState();
expect('D2 control: onset captures directly at winWave', captures, 1);

// ---------------------------------------------------------------------------
// D3 — enemies count semantics via logic.update()
// ---------------------------------------------------------------------------
// reset scenario to a live game with three fake units
state.rules.sector = null;      // custom game (non-campaign) for a clean update()
state.rules.waves = false;
state.rules.winWave = 0;
state.set(State.playing);
state.teams = new (state.teams.constructor as new () => typeof state.teams)();
state.teams.registerCore(playerCore as never);

interface FakeUnit { id: number; team: Team; type: { id: number; isEnemy: boolean }; dead: boolean; added: boolean; update(): void; isBoss(): boolean }
let nextId = 500;
const mk = (team: Team, isEnemy: boolean, dead: boolean): FakeUnit => ({
  id: nextId++, team, type: { id: 1, isEnemy }, dead, added: true,
  update() { /* no-op */ }, isBoss() { return false; },
});
const missile = mk(Team.crux, false, false);        // wave-team missile (isEnemy=false)
const enemy = mk(Team.crux, true, false);           // live wave-team enemy
const wreck = mk(Team.crux, true, true);            // dead-but-added wreck (Java counts)
const ally = mk(Team.sharded, true, false);         // player unit
for (const u of [missile, enemy, wreck, ally]) Groups.unit.add(u as never);

logic.update();
expect('D3: enemies = type.isEnemy only (missile excluded, wreck counted)', state.enemies, 2);

// ---------------------------------------------------------------------------
// D7 — stats listeners
// ---------------------------------------------------------------------------
state.stats = new (state.stats.constructor as new () => typeof state.stats)();
Events.fire(new UnitCreateEvent(ally as never, null, null));       // default team → created
Events.fire(new UnitCreateEvent(enemy as never, null, null));      // enemy team → not counted
expect('D7: unitsCreated (default team only)', state.stats.unitsCreated, 1);

Events.fire(new BlockDestroyEvent({ build: { team: Team.sharded, block: { name: 'fake-wall' } } } as never));
Events.fire(new BlockDestroyEvent({ build: { team: Team.crux, block: { name: 'fake-turret' } } } as never));
Events.fire(new BlockDestroyEvent({ build: { team: Team.derelict, block: { name: 'fake-turret' } } } as never));
expect('D7: buildingsDestroyed (default team)', state.stats.buildingsDestroyed, 1);
expect('D7: destroyedBlockCount(fake-turret) = 2 (enemy+derelict)', state.stats.destroyedBlockCount['fake-turret'], 2);
expect('D7: destroyedBlockCount(fake-wall) not set', state.stats.destroyedBlockCount['fake-wall'], undefined);

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
