/**
 * W18-A5 trace analyzer (agent-ctx only). Extracts from the captured Chrome
 * DevTools profile of the wedged in-world page: rAF cadence, long tasks, the
 * JS functions inside the worst tasks, and event-type histogram.
 * Run: bun run agent-ctx/W18-A5-analyze-trace.ts [trace.json]
 */
import { readFileSync } from 'node:fs';

const path = process.argv[2] ?? '/home/z/my-project/agent-ctx/W18-A5-profile1.json';
const raw = JSON.parse(readFileSync(path, 'utf8')) as {
  traceEvents: Array<Record<string, unknown>>;
};
const ev = raw.traceEvents;

// focus on the renderer main thread
const tid = ev.find((e) => e.name === 'thread_name' && (e.args as { name?: string })?.name === 'CrRendererMain')?.tid as number | undefined;
const main = ev.filter((e) => e.tid === tid && e.ph === 'X' && typeof e.dur === 'number');
console.log(`renderer main tid=${tid} complete events=${main.length}`);

// ---- requestAnimationFrame cadence ----
const rafFire = main.filter((e) => e.name === 'RequestAnimationFrame' || e.name === 'FireAnimationFrame').sort((a, b) => (a.ts as number) - (b.ts as number));
console.log(`\n--- rAF events: ${rafFire.length}`);
const rafTimes = rafFire.map((e) => e.ts as number);
for (let i = 1; i < Math.min(rafTimes.length, 40); i++) {
  console.log(`  rAF dt=${((rafTimes[i] - rafTimes[i - 1]) / 1000).toFixed(1)}ms`);
}

// ---- long tasks ----
const tasks = main.filter((e) => e.name === 'RunTask').sort((a, b) => (b.dur as number) - (a.dur as number));
console.log(`\n--- RunTask total=${tasks.length}, top 15 by dur (ms):`);
for (const t of tasks.slice(0, 15)) console.log(`  ${(t.dur as number) / 1000 > 0 ? ((t.dur as number) / 1000).toFixed(1) : '?'}ms  ts=${t.ts}`);

// ---- timer / raf / event dispatch histogram ----
const hist = new Map<string, number>();
for (const e of main) hist.set(e.name, (hist.get(e.name) ?? 0) + 1);
console.log('\n--- event histogram (top 25):');
for (const [n, c] of [...hist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`  ${c}  ${n}`);

// ---- JS function names inside the 5 longest FunctionCall/v8-sample tasks ----
const calls = main.filter((e) => /FunctionCall|v8\.execute|MajorGC|MinorGC|ParseHTML|XHRReadyStateChange|Paint|Layout|CompositeLayers|UpdateLayoutTree/.test(e.name)).sort((a, b) => (b.dur as number) - (a.dur as number));
console.log('\n--- top 20 JS/layout/GC/paint events by dur:');
for (const c of calls.slice(0, 20)) {
  const args = c.args as { data?: { functionName?: string; url?: string; lineNumber?: number } } | undefined;
  const fn = args?.data?.functionName ? ` fn=${args.data.functionName}` : '';
  const url = args?.data?.url ? ` ${args.data.url}:${args.data.lineNumber ?? 0}` : '';
  console.log(`  ${((c.dur as number) / 1000).toFixed(1)}ms ${c.name}${fn}${url}`);
}

// ---- GC pressure ----
const gcs = main.filter((e) => e.name === 'MajorGC' || e.name === 'MinorGC' || e.name === 'V8.GCFinalizeMC' || e.name === 'V8.GCIncrementalMarking');
console.log(`\n--- GC events: ${gcs.length} (major=${gcs.filter((g) => g.name === 'MajorGC').length})`);

// ---- console flood: look for 'Log' events ----
const logs = ev.filter((e) => e.name === 'Log' && (e.cat as string | undefined)?.includes('devtools'));
console.log(`\n--- console Log events: ${logs.length}`);

// ---- pass 2: whole-trace thread/event census + span + beginframes ----
const byThread = new Map<string, number>();
for (const e of ev) {
  if (e.ph !== 'X') continue;
  const k = `${e.pid}/${e.tid}`;
  byThread.set(k, (byThread.get(k) ?? 0) + 1);
}
console.log('\n--- complete events per thread (top 10):');
for (const [k, c] of [...byThread.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)) console.log(`  ${c}  pid/tid=${k}`);
const tsAll = ev.filter((e) => typeof e.ts === 'number').map((e) => e.ts as number);
const span = (Math.max(...tsAll) - Math.min(...tsAll)) / 1000;
console.log(`\ntrace span: ${span.toFixed(2)}s (${Math.min(...tsAll)} .. ${Math.max(...tsAll)})`);
for (const name of ['BeginFrame', 'DrawFrame', 'NeedsBeginFrameChanged', 'CommitLoad', 'ParseAuthorStyleSheet', 'Screenshot', 'EvaluateScript', 'EventDispatch', 'TimerInstall', 'TimerFire', 'XHRLoad', 'ResourceSendRequest', 'ImageDecode']) {
  const n = ev.filter((e) => e.name === name).length;
  if (n) console.log(`${name}: ${n}`);
}
const names = new Map<string, number>();
for (const e of ev) names.set(e.name, (names.get(e.name) ?? 0) + 1);
console.log('\n--- ALL-event histogram (top 30):');
for (const [n, c] of [...names.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`  ${c}  ${n}`);

// ---- pass 3: B-phase (never-completed) tasks on renderer main — sync hang? ----
const begs = ev.filter((e) => e.ph === 'B' && e.tid === tid && /RunTask|ThreadControllerImpl/.test(e.name));
console.log(`\n--- never-completed (B) tasks on renderer main: ${begs.length}`);
for (const b of begs) console.log(`  ${b.name} ts=${b.ts}`);
const ends = ev.filter((e) => e.ph === 'E' && e.tid === tid);
console.log(`E-phase on renderer main: ${ends.length}`);
