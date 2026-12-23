#!/usr/bin/env bun
/**
 * W27-D3 static coverage verification — the JS statement/instruction registry
 * vs Java v160.8:
 *   - LStatements.java: all @RegisterStatement keywords (annotation processor
 *     LogicStatementProcessor.java generates LogicIO from those, incl. inherited fields)
 *   - LExecutor.java: instruction classes referenced by each statement
 *   - RadarTarget.java / RadarSort.java enum order
 *   - uradar/radar/getlink mlog round-trip via the JS LogicIO write/read
 *
 * Run: bun /tmp/w27-ops/scripts/w27d3-op-coverage.ts
 */
import { LAssembler } from '/home/z/my-project/src/game/mindustry/logic/lparser';
import { LExecutor, LogicIO, RadarStatement, GetLinkStatement } from '/home/z/my-project/src/game/mindustry/logic/lexecutor';
import { RadarTargetAll, RadarSortAll, RadarTarget, RadarSort } from '/home/z/my-project/src/game/mindustry/logic/logic';
import { StringBuilder } from '/home/z/my-project/src/game/mindustry/logic/logic';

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

/** All 54 @RegisterStatement keywords in LStatements.java (v160.8), in file order. */
const JAVA_KEYWORDS = [
  'noop', 'read', 'write', 'draw', 'print', 'printchar', 'format', 'drawflush', 'printflush',
  'getlink', 'control', 'radar', 'sensor', 'set', 'op', 'select', 'wait', 'stop', 'lookup',
  'packcolor', 'unpackcolor', 'end', 'jump', 'ubind', 'ucontrol', 'uradar', 'ulocate',
  'query', 'getblock', 'setblock', 'spawn', 'bullet', 'status', 'weathersense', 'weatherset',
  'spawnwave', 'setrule', 'message', 'cutscene', 'effect', 'explosion', 'setrate', 'fetch',
  'sync', 'clientdata', 'getflag', 'setflag', 'setprop', 'playsound', 'playmusic',
  'setmarker', 'makemarker', 'localeprint',
];

const jsKeywords = LogicIO.allKeywords();
console.log(`JS registry: ${jsKeywords.length} statements; Java v160.8: ${JAVA_KEYWORDS.length}`);
check('statement count 54 == Java 54', jsKeywords.length === JAVA_KEYWORDS.length, `js=${jsKeywords.length}`);

for (const kw of JAVA_KEYWORDS) {
  check(`statement registered: ${kw}`, jsKeywords.includes(kw));
}
for (const kw of jsKeywords) {
  check(`no extra JS statement vs Java: ${kw}`, JAVA_KEYWORDS.includes(kw));
}

// ---------------------------------------------------------------------------
console.log('== enum parity (Java declaration order) ==');
// RadarTarget.java L6-14: any, enemy, ally, player, attacker, flying, boss, ground
const JAVA_RADAR_TARGET = ['any', 'enemy', 'ally', 'player', 'attacker', 'flying', 'boss', 'ground'];
check('RadarTarget names + order match Java',
  JAVA_RADAR_TARGET.length === RadarTargetAll.length &&
  RadarTargetAll.every((t, i) => t.name === JAVA_RADAR_TARGET[i]));

// RadarSort.java L6-11: distance, health, shield, armor, maxHealth
const JAVA_RADAR_SORT = ['distance', 'health', 'shield', 'armor', 'maxHealth'];
check('RadarSort names + order match Java',
  JAVA_RADAR_SORT.length === RadarSortAll.length &&
  RadarSortAll.every((t, i) => t.name === JAVA_RADAR_SORT[i]));

// ---------------------------------------------------------------------------
console.log('== mlog round-trips (LogicIO write → LParser read) ==');
function roundtrip(source: string): string {
  const st = LAssembler.read(source, false);
  const out = new StringBuilder();
  for (const s of st) LogicIO.write(s, out);
  return out.toString().trim();
}

check('radar round-trip',
  roundtrip('radar enemy any any distance turret1 1 result') === 'radar enemy any any distance turret1 1 result');
// uradar serializes ALL 7 fields (inherited `radar` = "0") — the generated
// LogicStatementProcessor writes superclass fields too (L57: fields.addAll(superclass().fields()))
check('uradar round-trip keeps the hidden radar field (7 tokens)',
  roundtrip('uradar enemy any any distance 0 1 result') === 'uradar enemy any any distance 0 1 result');
check('getlink round-trip',
  roundtrip('getlink result 0') === 'getlink result 0');
check('ubind round-trip', roundtrip('ubind @poly') === 'ubind @poly');
check('ulocate round-trip',
  roundtrip('ulocate building core true @copper outx outy found building') ===
  'ulocate building core true @copper outx outy found building');
check('ucontrol round-trip',
  roundtrip('ucontrol move 10 10 0 0 0') === 'ucontrol move 10 10 0 0 0');

// ---------------------------------------------------------------------------
console.log('== statement→instruction wiring ==');
{
  const asm = LAssembler.assemble('radar enemy any any distance turret1 1 result', false);
  check('radar builds RadarI', asm.instructions[0].constructor.name === 'RadarI');
  const asm2 = LAssembler.assemble('getlink result 1', false);
  check('getlink builds GetLinkI', asm2.instructions[0].constructor.name === 'GetLinkI');
  const asm3 = LAssembler.assemble('uradar enemy any any distance 0 1 result', false);
  check('uradar builds RadarI', asm3.instructions[0].constructor.name === 'RadarI');
  const asm4 = LAssembler.assemble('ubind @poly', false);
  check('ubind builds UnitBindI', asm4.instructions[0].constructor.name === 'UnitBindI');
  const asm5 = LAssembler.assemble('ulocate building core true @copper outx outy found building', false);
  check('ulocate builds UnitLocateI', asm5.instructions[0].constructor.name === 'UnitLocateI');
  const asm6 = LAssembler.assemble('lookup unit result 0', false);
  check('lookup builds LookupI', asm6.instructions[0].constructor.name === 'LookupI');
}

// ---------------------------------------------------------------------------
console.log('== executor constants ==');
check('LExecutor.maxInstructions = 1000 (Java L40)', LExecutor.maxInstructions === 1000);
check('maxGraphicsBuffer = 256 / maxDisplayBuffer = 1024 / maxTextBuffer = 400 (Java L42-45)',
  LExecutor.maxGraphicsBuffer === 256 && LExecutor.maxDisplayBuffer === 1024 && LExecutor.maxTextBuffer === 400);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
