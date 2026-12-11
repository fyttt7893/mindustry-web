/**
 * W20R-F1 D1 smoke test (bun) — verifies the Teams.updateTeamStats recount
 * chain without a browser: unitCount/typeCounts/unitsByType/bosses/present.
 * Run: cd /home/z/my-project && bun agent-ctx/tmp-f1-smoke.ts
 */
import { state } from '@/game/mindustry/core/state';
import { content, ContentType, Content } from '@/game/mindustry/core/content';
import { Team } from '@/game/mindustry/core/teams';
import { Groups } from '@/game/mindustry/entities/groups';

// --- fake content units (ids assigned by handle(): 0,1,2) ---
class FakeUnitContent {
  public type = ContentType.unit;
  public id = -1;
  constructor(public name: string) {}
}
const fakeTypes = [
  content.handle(new FakeUnitContent('fake-dagger') as unknown as Content),
  content.handle(new FakeUnitContent('fake-mace') as unknown as Content),
];
if (content.byType(ContentType.unit).length < 2) throw new Error('fake units not registered');

// --- fake units in the group ---
interface FakeUnit { id: number; type: { id: number }; team: Team; isBoss(): boolean; added: boolean }
const mk = (typeId: number, team: Team, boss: boolean, id: number): FakeUnit =>
  ({ id, type: fakeTypes[typeId], team, isBoss: () => boss, added: true });

const u1 = mk(0, Team.crux, false, 101);   // wave team, dagger
const u2 = mk(0, Team.crux, true, 102);    // wave team, dagger BOSS
const u3 = mk(1, Team.crux, false, 103);   // wave team, mace
const u4 = mk(1, Team.sharded, true, 104); // PLAYER team boss (must NOT count as boss)
for (const u of [u1, u2, u3, u4]) Groups.unit.add(u as never);

// wave team default = crux? verify:
console.log('waveTeam =', state.rules.waveTeam.name, '| defaultTeam =', state.rules.defaultTeam.name);

// --- run the recount ---
state.teams.updateTeamStats();

const crux = state.teams.get(Team.crux);
const sharded = state.teams.get(Team.sharded);
let failures = 0;
const expect = (label: string, got: unknown, want: unknown): void => {
  const ok = got === want;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: got=${JSON.stringify(got)} want=${JSON.stringify(want)}`);
};

expect('crux.unitCount', crux.unitCount, 3);
expect('crux.countType(fake-dagger)', crux.countType(fakeTypes[0]), 2);
expect('crux.countType(fake-mace)', crux.countType(fakeTypes[1]), 1);
expect('crux.units.length', crux.units.length, 3);
expect('crux.unitsByType[0].length', crux.unitsByType?.[0]?.length, 2);
expect('crux.unitsByType[1].length', crux.unitsByType?.[1]?.length, 1);
expect('sharded.unitCount', sharded.unitCount, 1);
expect('bosses (wave team only)', state.teams.bosses.length, 1);
expect('boss is u2', state.teams.bosses[0] === (u2 as never), true);
// present must include unit-only teams (D1 ordering fix): crux has no buildings
expect('present includes crux (units only)', state.teams.present.includes(crux), true);
expect('present includes sharded', state.teams.present.includes(sharded), true);
// getUnits/unitCache
expect('crux.getUnits(fake-dagger)', crux.getUnits(fakeTypes[0])?.length, 2);

// --- payload recursion (duck-typed): a carrier holding 2 unit payloads ---
const carriedA = mk(0, Team.crux, false, 201);
const carriedB = mk(1, Team.crux, false, 202);
const carrier = mk(1, Team.crux, false, 203) as unknown as { payloads: unknown[] };
carrier.payloads = [
  { unit: carriedA },              // UnitPayload-like
  { unit: null },                  // non-unit payload slot
  { noUnitField: true },           // block payload — must be skipped
  { unit: carriedB },
];
Groups.unit.add(carrier as never);
state.teams.updateTeamStats();
expect('with payloads: crux.unitCount', crux.unitCount, 3 + 1 + 2); // 3 direct + carrier + 2 carried
// dagger = u1 + u2 + carriedA = 3; mace = u3 + carrier + carriedB = 3
expect('with payloads: countType(dagger) exact', crux.countType(fakeTypes[0]), 3);
expect('with payloads: countType(mace) exact', crux.countType(fakeTypes[1]), 3);

// --- removal: counts drop next frame ---
Groups.unit.remove(u2 as never);
Groups.unit.remove(carrier as never);
state.teams.updateTeamStats();
expect('after removal: crux.unitCount', crux.unitCount, 2); // u1 + u3 (carrier+payloads gone)
expect('after removal: bosses', state.teams.bosses.length, 0);

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
