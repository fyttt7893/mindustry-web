/** W18-A5 trace analyzer pass 2: v8 sampling profile (hot stacks) + rAF frame breakdown. */
import { readFileSync } from 'node:fs';
const path = process.argv[2] ?? 'agent-ctx/W18-A5-R6-trace1.json';
const raw = JSON.parse(readFileSync(path, 'utf8')) as { traceEvents: Array<Record<string, unknown>> };
const ev = raw.traceEvents;
const profChucks = ev.filter((e) => e.name === 'ProfileChunk');
console.log(`ProfileChunk events: ${profChucks.length}`);
if (profChucks.length > 0) {
  // build code-dictionary: node ids -> callframe
  const nodes = new Map<number, { fn: string; url: string; parent: number }>();
  const cpu = ev.find((e) => e.name === 'CpuProfile');
  void cpu;
  for (const c of profChucks) {
    const args = (c.args as { data?: { cpuProfile?: { nodes?: Array<{ id: number; callFrame: { functionName: string; url: string }; parent?: unknown }> } } })?.data;
    const n = args?.cpuProfile?.nodes ?? [];
    const parentById = new Map<number, number>();
    // parent info is in args.data.cpuProfile? not in chunk; use parent from 'parent' field if present
    for (const node of n) {
      nodes.set(node.id, { fn: node.callFrame.functionName, url: node.callFrame.url, parent: 0 });
    }
    void parentById;
  }
  console.log(`profile nodes: ${nodes.size}`);
  // samples + timeDeltas: count leaf frames
  const samples = ev.filter((e) => e.name === 'ProfileChunk');
  const counts = new Map<string, number>();
  for (const c of samples) {
    const d = (c.args as { data?: { cpuProfile?: { samples?: number[] } } })?.data;
    const s = d?.cpuProfile?.samples ?? [];
    for (const id of s) {
      const n = nodes.get(id);
      if (n) counts.set(n.fn, (counts.get(n.fn) ?? 0) + 1);
    }
  }
  console.log('--- hot leaf functions (sample counts):');
  for (const [fn, c] of [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`  ${c}  ${fn}`);
} else {
  console.log('no sampling profiler data — checking FunctionCall stack sizes');
  const fc = ev.filter((e) => e.name === 'FunctionCall' && e.ph === 'X');
  const byFn = new Map<string, { n: number; total: number }>();
  for (const f of fc) {
    const a = (f.args as { data?: { functionName?: string } })?.data;
    const fn = a?.functionName ?? '(anon)';
    const cur = byFn.get(fn) ?? { n: 0, total: 0 };
    cur.n++; cur.total += (f.dur as number) / 1000;
    byFn.set(fn, cur);
  }
  console.log('--- FunctionCall by name (count, total ms):');
  for (const [fn, v] of [...byFn.entries()].sort((x, y) => y[1].total - x[1].total).slice(0, 20)) console.log(`  ${v.n}x  ${Math.round(v.total)}ms  ${fn}`);
}
