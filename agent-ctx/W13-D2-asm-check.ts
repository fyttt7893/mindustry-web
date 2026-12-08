// W13-D2 static eval: verify how the port's LAssembler maps the GZ processor
// mlog tokens to SetRuleI fields (is `10` the value or x?).
import { LAssembler } from '../src/game/mindustry/logic/lparser';
import {
  SetRuleI, CutsceneI, SpawnWaveI, GetFlagI, SetFlagI, WaitI, StopI,
} from '../src/game/mindustry/logic/lexecutor';

const programs: Record<string, string> = {
  P1: `getflag wave "spawnWave"\njump 0 equal wave false\nsetflag "spawnWave" false\nspawnwave natural 10 true`,
  P2: `getflag waves "allowWaves"\njump 0 equal waves false\nsetflag "allowWaves" false\nsetrule waveSending true 0 0 100 100\nsetrule waveTimer true 0 0 100 100`,
  P4: `getflag mineOver "mineOver"\njump 0 equal mineOver false\nsetflag "mineOver" false\nsetrule mapArea 10 0 0 256 256\ngetflag end "spawnOver"\njump 4 equal end false\ncutscene pan 135 230 0.03 0\nwait 11\ncutscene stop 100 100 0.06 0\nstop`,
};

for (const [name, code] of Object.entries(programs)) {
  const asm = LAssembler.assemble(code, true);
  console.log(`--- ${name} (${asm.instructions.length} instructions) ---`);
  asm.instructions.forEach((ins, i) => {
    const extra: string[] = [];
    if (ins instanceof SetRuleI) {
      extra.push(`rule=${ins.rule.name}`);
      extra.push(`value=${ins.value?.isobj ? String(ins.value.objval) : ins.value?.numval}`);
      extra.push(`p1=${ins.p1?.numval}`, `p2=${ins.p2?.numval}`, `p3=${ins.p3?.numval}`, `p4=${ins.p4?.numval}`);
    } else if (ins instanceof CutsceneI) {
      extra.push(`action=${ins.action.name}`, `p1=${ins.p1?.numval}`, `p2=${ins.p2?.numval}`, `p3=${ins.p3?.numval}`, `p4=${ins.p4?.numval}`);
    } else if (ins instanceof SpawnWaveI) {
      extra.push(`natural=${ins.natural?.numval}`, `x=${ins.x?.numval}`, `y=${ins.y?.numval}`);
    } else if (ins instanceof GetFlagI) {
      extra.push(`flag=${JSON.stringify(ins.flag?.objval ?? ins.flag?.numval)}`);
    } else if (ins instanceof SetFlagI) {
      extra.push(`flag=${JSON.stringify(ins.flag?.objval ?? ins.flag?.numval)}`, `value=${ins.value?.numval}`);
    } else if (ins instanceof WaitI) {
      extra.push(`value=${ins.value?.numval}`);
    } else if (ins instanceof StopI) {
      extra.push('stop');
    }
    console.log(`  [${i}] ${ins.constructor.name} ${extra.join(' ')}`);
  });
}
