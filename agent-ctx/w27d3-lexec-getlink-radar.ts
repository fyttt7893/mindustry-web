#!/usr/bin/env bun
/**
 * W27-D3 headless verification — getlink / radar / uradar / ubind / ucontrol
 * against the JS port of the mlog LExecutor (src/game/mindustry/logic/).
 *
 * Every assertion cites the Java v160.8 line it mirrors:
 *   - LExecutor.java GetLinkI  L596-613
 *   - LExecutor.java RadarI    L727-831 (run L754-811, find L813-830)
 *   - LExecutor.java UnitBindI  L168-209
 *   - LExecutor.java UnitControlI L305-555 (checkLogicAI L322-341, control L348)
 *   - RadarTarget.java / RadarSort.java (filter + sort predicates)
 *   - Teams.java present list L246-248; Units.nearby L445-451
 *
 * Run: bun /tmp/w27-ops/scripts/w27d3-lexec-getlink-radar.ts
 */
import { LAssembler } from '/home/z/my-project/src/game/mindustry/logic/lparser';
import { LExecutor, LogicAI } from '/home/z/my-project/src/game/mindustry/logic/lexecutor';
import {
  RadarTarget, RadarSort, defaultLogicEnv, isBuilding, isRanged, derelictTeam,
} from '/home/z/my-project/src/game/mindustry/logic/logic';
import type { LVar, UnitLike, BuildingLike, TeamLike, LogicEnv } from '/home/z/my-project/src/game/mindustry/logic/logic';

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    passed++;
    console.log(`  ok  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

// ---------------------------------------------------------------------------
// fixture helpers
// ---------------------------------------------------------------------------
const teamSharded: TeamLike = { id: 4, name: 'sharded' };
const teamCrux: TeamLike = { id: 2, name: 'crux' };
const teamDerelict: TeamLike = { id: 0, name: 'derelict' };

const defaultCtrl = { isLogicControllable: () => true, isValidController: () => true, updateUnit: () => {} };

interface FixtureUnit {
  id: number;
  tag: string;
  x: number;
  y: number;
  team: TeamLike;
  health: number;
  shield: number;
  armor: number;
  maxHealth: number;
  flying: boolean;
  boss: boolean;
  player: boolean;
  canShoot: boolean;
  targetableFlag: boolean;
  hitSize: number;
  flag: number;
  elevation: number;
  mineTile: null;
  plans: never[];
  updateBuilding: boolean;
  stack: { amount: number };
  items: null;
  ctrl: unknown;
  type: { name: string; contentType: number; id: number; logicControllable: boolean; internal: boolean; flying: boolean; hitSize: number; buildRange: number; weapons: never[]; canBoost: boolean; riseSpeed: number; descentSpeed: number; omniMovement: boolean };
}

let unitId = 0;
function mkUnit(over: Partial<FixtureUnit>): UnitLike {
  const u: Record<string, unknown> = {
    id: unitId++,
    tag: `u${unitId}`,
    x: 0, y: 0,
    team: teamCrux,
    // shield/armor/maxHealth stay numeric FIELDS — RadarSort.numFieldOrCall
    // accepts fields OR methods (live units expose fields, unit.ts).
    health: 100, shield: 0, armor: 0, maxHealth: 100,
    flying: false, boss: false, player: false, canShoot: true, targetableFlag: true,
    hitSize: 8, flag: 0, elevation: 0,
    mineTile: null, plans: [], updateBuilding: false,
    stack: { amount: 0 }, items: null,
    ctrl: defaultCtrl,
    type: {
      name: 'dagger', contentType: 4 /* ContentType.unit */, id: 0,
      logicControllable: true, internal: false, flying: false, hitSize: 8,
      buildRange: 220, weapons: [], canBoost: false, riseSpeed: 1, descentSpeed: 1, omniMovement: false,
    },
    ...over,
  };
  u.isValid = () => true;
  u.isPlayer = () => u.player as boolean;
  u.canShoot = () => u.canShoot as boolean;
  u.isFlying = () => u.flying as boolean;
  u.isGrounded = () => !u.flying as boolean;
  u.isBoss = () => u.boss as boolean;
  u.isAI = () => true;
  u.canMine = () => false;
  u.canBuild = () => false;
  u.range = () => 200;
  u.within = (x: number, y: number, r: number) => {
    const dx = (u.x as number) - x, dy = (u.y as number) - y;
    return dx * dx + dy * dy <= r * r;
  };
  u.dst2 = (x: number, y: number) => {
    const dx = (u.x as number) - x, dy = (u.y as number) - y;
    return dx * dx + dy * dy;
  };
  u.targetable = () => u.targetableFlag as boolean;
  u.apply = () => {};
  u.unapply = () => {};
  u.clearItem = () => {};
  u.item = () => null;
  u.maxAccepted = () => 0;
  u.addBuild = () => {};
  u.clearBuilding = () => {};
  u.validMine = () => false;
  u.resetController = () => { u.ctrl = null; };
  u.controller = (next?: unknown) => {
    if (next !== undefined) u.ctrl = next;
    return u.ctrl ?? defaultCtrl;
  };
  return u as unknown as UnitLike;
}

/** Fake turret building — the radar base (Java RadarI L761 `base instanceof Ranged`). */
function mkBuilding(team: TeamLike, x: number, y: number, range: number): BuildingLike {
  const b = {
    x, y, team, range, enabled: true, lastDisabler: null, tileX: 0, tileY: 0,
    block: { name: 'turret', contentType: 3 /* ContentType.block */, id: 1, privileged: false, size: 1 },
    isValid: () => true,
    noSleep: () => {},
  };
  return b as unknown as BuildingLike;
}

/** LogicEnv with in-memory team/unit registries (Units.nearby / teams.present). */
let timeNow = 0;
const unitsByTeam = new Map<TeamLike, UnitLike[]>();
function resetUnits(): void { unitsByTeam.clear(); }
function addUnit(u: UnitLike): void {
  const list = unitsByTeam.get(u.team) ?? [];
  list.push(u);
  unitsByTeam.set(u.team, list);
}

const teamData = (team: TeamLike) => ({
  team,
  units: unitsByTeam.get(team) ?? [],
  players: [],
  cores: [],
  buildings: [],
  unitCache: (type: unknown) => unitsByTeam.get(team)?.filter((u) => u.type === type) ?? null,
  getBuildings: () => [],
  rules: () => ({
    buildSpeedMultiplier: 1, unitHealthMultiplier: 1, unitBuildSpeedMultiplier: 1,
    unitMineSpeedMultiplier: 1, unitCostMultiplier: 1, unitDamageMultiplier: 1,
    blockHealthMultiplier: 1, blockDamageMultiplier: 1, rtsMinWeight: 0, rtsMinSquad: 0,
  }),
});

const env: LogicEnv = {
  ...defaultLogicEnv(),
  time: { delta: 1, time: 0, millis: () => 0, timeSinceMillis: () => 0 },
  units: {
    nearby: (team, x, y, range) =>
      (unitsByTeam.get(team) ?? []).filter((u) => {
        // Java Units.nearby L445-451: candidate circle = range + hitSize/2.
        const dx = u.x - x, dy = u.y - y;
        return dx * dx + dy * dy <= (range + u.hitSize / 2) * (range + u.hitSize / 2);
      }),
    closest: () => null,
    findDamagedTile: () => null,
    canCreate: () => true,
    findClosestOre: () => null,
    getEnemyBuildings: () => [],
    getFlaggedBuildings: () => [],
    getSpawns: () => [],
    data: (team) => teamData(team),
    present: () => [...unitsByTeam.keys()].map(teamData),
    bulletsIntersect: () => {},
  },
};

/** Builds + loads a processor for mlog source. */
function makeExec(source: string): { exec: LExecutor; get: (n: string) => LVar | null } {
  const asm = LAssembler.assemble(source, false);
  const exec = new LExecutor();
  exec.env = env;
  exec.team = teamSharded;
  exec.load(asm);
  return { exec, get: (n) => asm.getVar(n) };
}

/** Runs the whole program once (LogicBuild runs @ipt instructions per tick; ipt=0 here → 1/tick). */
function runAll(exec: LExecutor): void {
  for (let i = 0; i < exec.instructions.length; i++) exec.runOnce();
}

const num = (v: LVar | null | undefined): number => (v ? v.numval : NaN);
const objv = (v: LVar | null | undefined): unknown => (v ? v.objval : undefined);

// ===========================================================================
console.log('== getlink (Java LExecutor.java L596-613) ==');
{
  const linkA = mkBuilding(teamSharded, 0, 0, 10);
  const linkB = mkBuilding(teamSharded, 8, 0, 10);
  const { exec, get } = makeExec(
    [
      'getlink a 0',
      'getlink b 1',
      'getlink c 2',   // out of bounds -> null
      'getlink d -1',  // negative -> null
      'getlink e 1.9', // numi() truncates -> 1
      'getlink f 0',   // links re-bound between runs below
      'end',
    ].join('\n'),
  );
  exec.links = [linkA, linkB] as never;

  runAll(exec);
  check('getlink 0 -> first link', objv(get('a')) === linkA);
  check('getlink 1 -> second link', objv(get('b')) === linkB);
  check('getlink 2 (oob) -> null', objv(get('c')) === null);
  check('getlink -1 -> null', objv(get('d')) === null);
  check('getlink 1.9 -> numi() truncation -> link 1', objv(get('e')) === linkB);

  // links removed (Java: LogicBuild.updateLinks rebuilds exec.links; index shifts)
  exec.links = [linkB] as never;
  runAll(exec);
  check('getlink after link removal shifts by index', objv(get('f')) === linkB);
}

// ===========================================================================
console.log('== radar: targets, filters and sort (Java L727-831, RadarTarget/RadarSort) ==');
{
  resetUnits();
  // radar base turret at (0,0), range 400, sharded team
  const turret = mkBuilding(teamSharded, 0, 0, 400);

  // crux enemies: boss@90 (999hp), e1@100, player@110, fly@150 (flying),
  // e2@200, pacifist@250 (canShoot=false), e3@300 (230hp), far@3000, untargetable@70
  const untargetable = mkUnit({ tag: 'untarg@70', x: 70, y: 0, team: teamCrux, targetableFlag: false, health: 77 });
  const bossU = mkUnit({ tag: 'boss@90', x: 90, y: 0, team: teamCrux, boss: true, health: 999, maxHealth: 999 });
  const e1 = mkUnit({ tag: 'e1@100', x: 100, y: 0, team: teamCrux, health: 50 });
  const playerU = mkUnit({ tag: 'player@110', x: 110, y: 0, team: teamCrux, player: true, health: 15 });
  const fly = mkUnit({ tag: 'fly@150', x: 150, y: 0, team: teamCrux, flying: true, health: 20 });
  const e2 = mkUnit({ tag: 'e2@200', x: 200, y: 0, team: teamCrux, health: 80 });
  const pacifist = mkUnit({ tag: 'pacifist@250', x: 250, y: 0, team: teamCrux, canShoot: false, health: 44 });
  const e3 = mkUnit({ tag: 'e3@300', x: 300, y: 0, team: teamCrux, health: 230 });
  const far = mkUnit({ tag: 'far@3000', x: 3000, y: 0, team: teamCrux, health: 9999 });
  // sharded ally + a DERELICT unit at 80 (closer than boss — only selected if the
  // enemy filter is broken)
  const ally = mkUnit({ tag: 'ally@50', x: 50, y: 0, team: teamSharded, health: 10 });
  const derelict = mkUnit({ tag: 'derelict@80', x: 80, y: 0, team: teamDerelict, health: 60 });
  addUnit(untargetable); addUnit(bossU); addUnit(e1); addUnit(playerU); addUnit(fly);
  addUnit(e2); addUnit(pacifist); addUnit(e3); addUnit(far); addUnit(ally); addUnit(derelict);

  const radar = (t1: string, t2: string, t3: string, sort: string, order: string): unknown => {
    timeNow += 40; env.time.time = timeNow; // force the 30-tick retarget window
    const { exec, get } = makeExec(`radar ${t1} ${t2} ${t3} ${sort} turret1 ${order} result\nend`);
    get('turret1')!.objval = turret;
    runAll(exec);
    return objv(get('result'));
  };

  // distance 1 → closest VALID enemy: derelict@80 excluded (RadarTarget.java L8),
  // untargetable@70 excluded (find() L815) → boss@90
  check('radar enemy/any/any distance 1 -> closest enemy boss@90', radar('enemy', 'any', 'any', 'distance', '1') === bossU);
  check('radar enemy excludes derelict@80 (boss@90 wins instead)', radar('enemy', 'any', 'any', 'distance', '1') === bossU);
  // distance, order=0 (sortDir=-1 → maximize +dst2) → farthest IN RANGE: e3 @300
  check('radar enemy any any distance 0 -> farthest in range e3', radar('enemy', 'any', 'any', 'distance', '0') === e3);
  // boss filter
  check('radar enemy boss any -> boss unit', radar('enemy', 'boss', 'any', 'distance', '1') === bossU);
  // flying filter
  check('radar enemy flying any -> fly', radar('enemy', 'flying', 'any', 'distance', '1') === fly);
  // ground filter excludes flying → boss@90 (derelict also grounded but enemy-filtered)
  check('radar enemy ground any distance 1 -> boss@90', radar('enemy', 'ground', 'any', 'distance', '1') === bossU);
  // attacker filter (canShoot): pacifist@250 excluded → boss@90
  check('radar enemy attacker any -> boss@90', radar('enemy', 'attacker', 'any', 'distance', '1') === bossU);
  // player filter
  check('radar enemy player any -> playerU', radar('enemy', 'player', 'any', 'distance', '1') === playerU);
  // ally filter (Java L784-790: allies → find on own team only)
  check('radar ally any any -> ally unit', radar('ally', 'any', 'any', 'distance', '1') === ally);
  // no enemy/ally → scan ALL present teams (Java L784-787) — closest anywhere = ally@50
  check('radar any any any -> global closest (ally @50)', radar('any', 'any', 'any', 'distance', '1') === ally);
  // health sort (order 1: maximize health → boss 999)
  check('radar enemy any any health 1 -> max health boss', radar('enemy', 'any', 'any', 'health', '1') === bossU);
  // health sort descending (order 0 → maximize -health → min health): player 15
  check('radar enemy any any health 0 -> min health playerU', radar('enemy', 'any', 'any', 'health', '0') === playerU);
  // shield / maxHealth sorts read fields (RadarSort.java L7-11)
  const shielded = mkUnit({ tag: 'shielded@40', x: 40, y: 0, team: teamCrux, shield: 90 });
  addUnit(shielded);
  check('radar enemy any any shield 1 -> shielded unit', radar('enemy', 'any', 'any', 'shield', '1') === shielded);
  check('radar enemy any any maxHealth 1 -> boss (999)', radar('enemy', 'any', 'any', 'maxHealth', '1') === bossU);
  // untargetable never selected (Java find() L815: !u.targetable(team) → skip)
  untargetable.health = 100000;
  check('radar enemy any any health 1 skips untargetable', radar('enemy', 'any', 'any', 'health', '1') === bossU);
  // out-of-range never selected (Java L815 !u.within(b, range))
  far.health = 1e9;
  check('radar enemy any any health 1 skips out-of-range', radar('enemy', 'any', 'any', 'health', '1') === bossU);

  // cache: within the 30-tick window the result must NOT change (Java L769)
  {
    const { exec, get } = makeExec('radar enemy any any health turret1 1 result\nend');
    get('turret1')!.objval = turret;
    env.time.time = timeNow; // same tick as last radar() call
    runAll(exec);
    check('radar caches result inside 30-tick window', objv(get('result')) === bossU);
    // new strongest unit appears INSIDE the window → still cached boss
    const stronger = mkUnit({ tag: 'stronger@20', x: 20, y: 0, team: teamCrux, health: 5000 });
    addUnit(stronger);
    runAll(exec);
    check('radar cache not refreshed before 30 ticks (Java L769)', objv(get('result')) === bossU);
    // advance 31 ticks → retarget → stronger wins
    env.time.time = timeNow + 31;
    runAll(exec);
    check('radar retargets after 30-tick window', objv(get('result')) === stronger);
  }
}

// ===========================================================================
console.log('== radar gate: team & privilege (Java L761-762) ==');
{
  const enemyTurret = mkBuilding(teamCrux, 0, 0, 400);
  const { exec, get } = makeExec('radar enemy any any distance turret1 1 result\nend');
  get('turret1')!.objval = enemyTurret;
  exec.team = teamSharded;
  runAll(exec);
  check('radar base on enemy team (non-privileged) -> null', objv(get('result')) === null);

  exec.privileged = true; // world processor
  runAll(exec);
  check('radar base on enemy team + privileged -> runs', objv(get('result')) !== null);
  exec.privileged = false;

  // radar base with null object
  const { exec: ex2, get: g2 } = makeExec('radar enemy any any distance turret1 1 result\nend');
  g2('turret1')!.objval = null;
  runAll(ex2);
  check('radar with null base -> null output', objv(g2('result')) === null);
}

// ===========================================================================
console.log('== uradar: radar from the bound unit (LStatements.java L1103-1125) ==');
{
  resetUnits();
  // bound sharded unit at (0,0); enemies at 100/200
  const bound = mkUnit({ tag: 'bound', x: 0, y: 0, team: teamSharded, health: 1 });
  const enemy = mkUnit({ tag: 'enemy@100', x: 100, y: 0, team: teamCrux, health: 50 });
  const enemy2 = mkUnit({ tag: 'enemy2@200', x: 200, y: 0, team: teamCrux, health: 80 });
  addUnit(bound); addUnit(enemy); addUnit(enemy2);

  // bind the unit via ubind so @unit holds it and a LogicAI is installed
  const { exec: bex, get: bg } = makeExec('ubind @unittype\nend');
  bg('@unittype')!.objval = bound.type;
  bex.team = teamSharded;
  runAll(bex);
  check('ubind bound the fixture unit', objv(bex.unit) === bound);

  // 7 tokens: uradar t1 t2 t3 sort radar sortOrder output — the generated
  // LogicIO serializes ALL fields incl. the inherited `radar` ("0" default).
  const { exec, get } = makeExec('uradar enemy any any distance 0 1 result\nend');
  exec.team = teamSharded;
  exec.unit!.objval = bound;
  exec.unit!.isobj = true;
  runAll(exec);
  check('uradar enemy any any distance 1 -> enemy @100', objv(get('result')) === enemy);
  // self must not be selected (Java find() L815 `b == u`)
  env.time.time += 40;
  runAll(exec);
  check('uradar never returns the bound unit itself', objv(get('result')) !== bound);

  // LogicAI execCache path — radar result stored in the controller's cache
  const ai = bound.controller() as LogicAI;
  check('uradar wrote LogicAI.execCache (Java L793-795)', ai.execCache.size > 0);
}

// ===========================================================================
console.log('== ubind rotation (Java UnitBindI L168-209) ==');
{
  resetUnits();
  const t = mkUnit({}).type as never;
  const u0 = mkUnit({ tag: 'u0', x: 0, y: 0, team: teamSharded });
  const u1 = mkUnit({ tag: 'u1', x: 10, y: 0, team: teamSharded });
  u0.type = t; u1.type = t;
  addUnit(u0); addUnit(u1);

  const { exec, get } = makeExec('ubind @unittype\nend');
  get('@unittype')!.objval = t;
  exec.team = teamSharded;

  runAll(exec);
  check('ubind #1 -> first unit', objv(exec.unit) === u0);
  runAll(exec);
  check('ubind #2 -> second unit (binds rotation)', objv(exec.unit) === u1);
  runAll(exec);
  check('ubind #3 -> wraps to first unit (binds[id] %= seq.size)', objv(exec.unit) === u0);

  // no units of the type → @unit null (Java L198-201)
  const { exec: ex2, get: g2 } = makeExec('ubind @unknown\nend');
  g2('@unknown')!.objval = { ...mkUnit({}).type, name: 'nonexistent' } as never;
  ex2.team = teamSharded;
  runAll(ex2);
  check('ubind with no matching units -> @unit null', objv(ex2.unit) === null);

  // bind to a specific Unit object (Java L202-204)
  const specific = mkUnit({ tag: 'specific', x: 5, y: 5, team: teamSharded });
  const { exec: ex3, get: g3 } = makeExec('ubind unitobj\nend');
  g3('unitobj')!.objval = specific;
  ex3.team = teamSharded;
  runAll(ex3);
  check('ubind with a Unit object -> binds that unit', objv(ex3.unit) === specific);

  // rules gate (Java L181: !privileged && !logicUnitControl -> return)
  const savedRules = env.state.rules.logicUnitControl;
  env.state.rules.logicUnitControl = false;
  const { exec: ex4, get: g4 } = makeExec('ubind @unittype\nend');
  g4('@unittype')!.objval = t;
  ex4.team = teamSharded;
  runAll(ex4);
  check('ubind gated by logicUnitControl=false (non-privileged)', objv(ex4.unit) === null);
  env.state.rules.logicUnitControl = savedRules;
}

// ===========================================================================
console.log('== ucontrol unbind / within without a controller (Java L348/L352/L374-380) ==');
{
  // a unit whose controller is NOT logic-controllable (a "player" unit)
  const civ = mkUnit({ tag: 'civ', x: 0, y: 0, team: teamSharded });
  const civCtrl = { isLogicControllable: () => false, isValidController: () => true, updateUnit: () => {} };
  (civ as unknown as { ctrl: unknown }).ctrl = civCtrl;

  const { exec, get } = makeExec('ucontrol within 100 0 50 result 0 0\nend');
  exec.unit!.objval = civ;
  exec.unit!.isobj = true;
  exec.team = teamSharded;
  runAll(exec);
  check('ucontrol within works without a LogicAI (Java L379-381)', num(get('result')) === 0);

  const { exec: ex2, get: g2 } = makeExec('ucontrol within 40 0 50 result 0 0\nend');
  ex2.unit!.objval = civ;
  ex2.unit!.isobj = true;
  ex2.team = teamSharded;
  runAll(ex2);
  check('ucontrol within true case (unconv: 320 <= 400)', num(g2('result')) === 1);

  // unbind on a non-LogicAI controller is a NO-OP (controller stays)
  const { exec: ex3 } = makeExec('ucontrol unbind 0 0 0 0 0\nend');
  ex3.unit!.objval = civ;
  ex3.unit!.isobj = true;
  ex3.team = teamSharded;
  runAll(ex3);
  check('ucontrol unbind no-ops on non-LogicAI controller (Java L374-378)', civ.controller() === civCtrl);

  // move alone installs a LogicAI (control=true path, Java L329-337)
  const logicUnit = mkUnit({ tag: 'logic', x: 0, y: 0, team: teamSharded });
  const { exec: ex4 } = makeExec('ucontrol move 50 0 0 0 0\nend');
  ex4.unit!.objval = logicUnit;
  ex4.unit!.isobj = true;
  ex4.team = teamSharded;
  runAll(ex4);
  check('ucontrol move installs LogicAI (control=true path)',
    (logicUnit.controller() as { isLogicAI?: boolean } | null)?.isLogicAI === true);

  // move then unbind: the installed LogicAI is reset (Java L374-378)
  const logicUnit2 = mkUnit({ tag: 'logic2', x: 0, y: 0, team: teamSharded });
  const { exec: ex5 } = makeExec('ucontrol move 50 0 0 0 0\nucontrol unbind 0 0 0 0 0\nend');
  ex5.unit!.objval = logicUnit2;
  ex5.unit!.isobj = true;
  ex5.team = teamSharded;
  runAll(ex5);
  check('ucontrol unbind resets an installed LogicAI',
    (logicUnit2.controller() as { isLogicAI?: boolean } | null)?.isLogicAI !== true);
}

// ===========================================================================
console.log('== instruction-level duck-type mirrors ==');
{
  check('isRanged accepts building with range (Java Ranged)', isRanged(mkBuilding(teamSharded, 0, 0, 100)));
  check('isBuilding accepts building stub', isBuilding(mkBuilding(teamSharded, 0, 0, 100)));
  check('RadarTarget.enemy excludes derelict by identity (RadarTarget.java L8)',
    RadarTarget.enemy.func(teamSharded, mkUnit({ team: derelictTeam })) === false);
  check('RadarTarget.enemy excludes live Team.derelict (id 0, different object)',
    RadarTarget.enemy.func(teamSharded, mkUnit({ team: teamDerelict })) === false);
  check('RadarTarget.enemy accepts other team',
    RadarTarget.enemy.func(teamSharded, mkUnit({ team: teamCrux })) === true);
  check('RadarTarget.ally same team only',
    RadarTarget.ally.func(teamSharded, mkUnit({ team: teamSharded })) === true &&
    RadarTarget.ally.func(teamSharded, mkUnit({ team: teamCrux })) === false);
  check('RadarSort.distance = -dst2 (RadarSort.java L7)',
    RadarSort.distance.func({ x: 0, y: 0 }, mkUnit({ x: 3, y: 4 })) === -25);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
