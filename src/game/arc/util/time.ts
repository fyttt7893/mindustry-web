/**
 * Port of arc.util.Time.
 *
 * Java splits the frame update in two calls:
 *  - `updateGlobal()` (called by the graphics backend): refreshes `delta` from the
 *    delta provider and advances `globalTime` (unscaled wall animation clock).
 *  - `update()` (called once per frame): advances `time` by `delta` and fires
 *    delayed `run()` tasks.
 * The web port merges them into `Time.update(deltaSeconds)` for the rAF loop;
 * calling `Time.update()` without an argument performs only the tick half.
 *
 * Mindustry (ClientLauncher) overrides the delta provider with
 * `clamp(deltaSeconds * 60, 0.0001, maxDeltaClient=4)`; the default here is the
 * arc default (`min(deltaSeconds * 60 * scale, 3)`), and `setDeltaProvider`
 * allows the launcher to install Mindustry's exact behavior.
 */
import { runTaskDelay } from './struct';

/** arc.util.Time.DelayRun */
export interface DelayRun {
  delay: number;
  finish: () => void;
}

/** Delta provider: maps frame delta-seconds to the tick delta (Java Floatp). */
export type DeltaProvider = (deltaSeconds: number) => number;

const MAX_DELTA = 3;

export const Time = {
  /** Conversion factors for ticks to other unit values. */
  toSeconds: 60,
  toMinutes: 60 * 60,
  toHours: 60 * 60 * 60,

  nanosPerMilli: 1000000,

  /** Global delta value (in ticks). Do not change directly. */
  delta: 1,
  /** Global time values, in ticks. `time` is scaled gameplay time; `globalTime` is unscaled wall-clock animation time. */
  time: 0,
  globalTime: 0,
  /** Raw (double-precision) counters, exposed like Java's getInternalTime(). */
  timeRaw: 0,
  globalTimeRaw: 0,
  /** Web-port extension: time scale applied to `delta`/`time` (game speed). Does not affect globalTime. */
  scale: 1,

  /** Scheduled tick-delayed tasks (arc Time.run). */
  runs: [] as DelayRun[],

  /** Performance marks for mark()/elapsed(). */
  marks: [] as number[],

  /** Default delta provider: min(deltaSeconds * 60 * scale, 3), NaN/inf → 1. */
  deltaImpl: ((deltaSeconds: number): number => {
    const result = Math.min(deltaSeconds * 60 * Time.scale, MAX_DELTA);
    return Number.isFinite(result) ? result : 1;
  }) as DeltaProvider,

  getRuns(): DelayRun[] {
    return Time.runs;
  },

  setRuns(runs: DelayRun[]): void {
    Time.runs = runs;
  },

  /** Runs a task with a delay of several ticks. If Time.clear() is called, this task is cancelled. */
  run(delay: number, run: () => void): void {
    Time.runs.push({ delay, finish: run });
  },

  /** Runs a task with a delay of several ticks. Unless the application is closed, this task always completes. */
  runTask(delay: number, run: () => void): void {
    runTaskDelay((delay / 60) * 1000, run);
  },

  /**
   * Frame update. With an argument: refreshes delta from the provider and ticks
   * (merged updateGlobal + update). Without: tick only (Java update()).
   */
  update(deltaSeconds?: number): void {
    if (deltaSeconds !== undefined) Time.updateGlobal(deltaSeconds);
    Time.tick();
  },

  /** Java updateGlobal(): refreshes delta, advances the unscaled global clock. */
  updateGlobal(deltaSeconds: number): void {
    Time.globalTimeRaw += deltaSeconds * 60;
    Time.delta = Time.deltaImpl(deltaSeconds);

    if (!Number.isFinite(Time.timeRaw)) Time.timeRaw = 0;

    Time.time = Time.timeRaw;
    Time.globalTime = Time.globalTimeRaw;
  },

  /** Java update(): advances scaled time by delta and fires delayed runs. */
  tick(): void {
    Time.timeRaw += Time.delta;

    if (!Number.isFinite(Time.timeRaw)) Time.timeRaw = 0;

    Time.time = Time.timeRaw;
    Time.globalTime = Time.globalTimeRaw;

    // iterate backwards so fired tasks can schedule new ones safely
    for (let i = Time.runs.length - 1; i >= 0; i--) {
      const run = Time.runs[i];
      run.delay -= Time.delta;
      if (run.delay <= 0) {
        Time.runs.splice(i, 1);
        try {
          run.finish();
        } catch (e) {
          console.error('Time.run task error', e);
        }
      }
    }
  },

  getInternalTime(): number {
    return Time.timeRaw;
  },

  setInternalTime(timeInternal: number): void {
    Time.timeRaw = timeInternal;
    Time.time = timeInternal;
  },

  /** Clears all pending run() tasks. */
  clear(): void {
    Time.runs.length = 0;
  },

  setDeltaProvider(impl: DeltaProvider): void {
    Time.deltaImpl = impl;
    Time.delta = impl(0);
  },

  /**
   * Stopwatch mark. Returns the timestamp (ms) to hand to `elapsed`, and also
   * pushes it on an internal stack for the Java-style mark()/elapsed() pair.
   */
  mark(): number {
    const now = Time.millis();
    Time.marks.push(now);
    return now;
  },

  /** Java elapsed(): pops the last mark() and returns milliseconds since it (-1 if never marked). */
  elapsedMillis(): number {
    if (Time.marks.length === 0) return -1;
    return Time.millis() - (Time.marks.pop() as number);
  },

  /** Whether at least `thresholdMs` (default 1000) elapsed since a `mark()` timestamp. */
  elapsed(since: number, thresholdMs = 1000): boolean {
    return Time.millis() - since >= thresholdMs;
  },

  /** Current value of the system timer, in nanoseconds (ms precision on the web). */
  nanos(): number {
    return Math.round(performance.now() * 1000000);
  },

  /** Milliseconds since midnight, January 1, 1970 UTC. */
  millis(): number {
    return Date.now();
  },

  nanosToMillis(nanos: number): number {
    return Math.floor(nanos / Time.nanosPerMilli);
  },

  millisToNanos(millis: number): number {
    return millis * Time.nanosPerMilli;
  },

  /** Nanoseconds passed since a previous nanos timestamp. */
  timeSinceNanos(prevTime: number): number {
    return Time.nanos() - prevTime;
  },

  /** Milliseconds passed since a previous millis timestamp. */
  timeSinceMillis(prevTime: number): number {
    return Time.millis() - prevTime;
  },
};

export default Time;
