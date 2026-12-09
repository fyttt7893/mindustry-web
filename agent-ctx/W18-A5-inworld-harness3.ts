/**
 * W18-A5 in-world logic-storm harness v3 (agent-ctx only — NOT part of the build).
 * v1 body + bun import-order fix: saveio is imported FIRST (maps.ts constructs
 * Maps at module scope whose constructor dereferences saveRegistry; under bun's
 * eval order with logic.ts imported first this was a TDZ ReferenceError).
 * Run: bun run agent-ctx/W18-A5-inworld-harness3.ts [frames=300]
 */
import '@/game/mindustry/io/saveio'; // MUST be first (TDZ fix)
import { joinNet } from '@/game/mindustry/net/net-client';
import { state, State } from '@/game/mindustry/core/state';
import { netViewPos, netPlayerUnit } from '@/game/mindustry/net/network-io';
import { Time } from '@/game/arc/util/time';
import { world } from '@/game/mindustry/world/world';
import { Groups } from '@/game/mindustry/entities/groups';

const FRAMES = Number(process.argv[2] ?? 600);

const log = (tag: string, msg: string): void => console.error(`[${tag}] ${msg}`); // stderr = unbuffered

// ---------------------------------------------------------------- join ----
const uuid = 'U3RhbmRhcmQ=';
const started = Date.now();

const join = joinNet('127.0.0.1', 6567, {
  version: 159,
  versionType: 'official',
  name: 'probe',
  locale: 'en_US',
  usid: 'AAAAAAAAAAA=',
  uuid,
  mobile: false,
  color: 0xffa108ff,
}, {
  onEstablish(): void { log('join', 'arc Connect event'); },
  onWorldStreamBegin(total: number): void { log('join', `world stream ${total} bytes`); },
  onWorldStreamProgress(): void { /* quiet */ },
  onWorldLoaded(viewPos: { x: number; y: number }): void {
    log('join', `world loaded at ${viewPos.x.toFixed(1)},${viewPos.y.toFixed(1)} — measuring logic.update() x${FRAMES}`);
    void measure(viewPos);
  },
  onKickReason(reason: string): void { log('join', `KICKED: ${reason}`); process.exit(1); },
  onKickString(text: string): void { log('join', `KICKED: ${text}`); process.exit(1); },
  onDisconnected(reason): void { log('join', `DISCONNECTED: ${reason}`); process.exit(1); },
  onFail(raw): void { log('join', `FAIL: ${raw}`); process.exit(1); },
});

void join;

setTimeout(() => {
  log('join', `TIMEOUT after 45s (state=${state.isGame ? 'game' : 'menu'})`);
  process.exit(2);
}, 45000);

// ------------------------------------------------------------ measure ----
async function measure(viewPos: { x: number; y: number }): Promise<void> {
  const { logic } = await import('@/game/mindustry/game/logic');

  const builds = world.builds().length;
  let units = 0;
  for (const u of Groups.unit.all) units++;
  log('world', `map ${state.map?.name ?? '?'} ${world.width()}x${world.height()} tiles, ${builds} builds, ${units} units`);
  log('world', `rules: fog=${state.rules.fog} staticFog=${state.rules.staticFog} waves=${state.rules.waves} waveTimer=${state.rules.waveTimer} pvp=${state.rules.pvp} attack=${state.rules.attackMode} editor=${state.rules.editor} canGameOver=${state.rules.canGameOver}`);
  log('world', `state: ${State[state.getState?.() as unknown as keyof typeof State] ?? '?'} paused=${state.isPaused} tick=${state.tick.toFixed(0)} wave=${state.wave} netPlayerUnit=${JSON.stringify(netPlayerUnit)} netViewPos=${JSON.stringify(netViewPos)}`);

  // warm-up (first frame does lazy init) — a wedge HERE means frame #1 hangs
  log('measure', 'warmup frame starting');
  Time.update(1 / 60);
  logic.update();
  log('measure', 'warmup frame done');

  const times: number[] = [];
  for (let i = 0; i < FRAMES; i++) {
    if (i % 50 === 0) log('measure', `frame ${i} starting`);
    Time.update(1 / 60);
    const t0 = performance.now();
    logic.update();
    times.push(performance.now() - t0);
    if (i % 50 === 0) log('measure', `frame ${i} done`);
  }

  const sorted = [...times].sort((a, b) => a - b);
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  const pct = (p: number): string => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(2);
  log('measure', `logic.update() over ${FRAMES} frames: avg=${avg.toFixed(2)}ms p50=${pct(0.5)}ms p90=${pct(0.9)}ms p99=${pct(0.99)}ms max=${sorted[sorted.length - 1].toFixed(2)}ms`);
  log('measure', `budget at 60fps = 16.7ms → avg is ${(avg / 16.7).toFixed(1)}x the frame budget`);
  log('measure', `first 12 frames: ${times.slice(0, 12).map((t) => t.toFixed(1)).join(', ')}`);
  log('measure', `last 12 frames: ${times.slice(-12).map((t) => t.toFixed(1)).join(', ')}`);
  log('measure', `entities after run: builds=${world.builds().length} units=${Groups.unit.all.length} bullets=${Groups.bullet.all.length}`);
  const held = ((Date.now() - started) / 1000).toFixed(1);
  log('done', `total wall ${held}s`);
  process.exit(0);
}
