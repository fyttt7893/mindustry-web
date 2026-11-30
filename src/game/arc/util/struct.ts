/** Shared primitives: logging, collections helpers, bits. */
export function arr<T>(...items: T[]): T[] { return items; }

export class Log {
  private static ts(): string { return new Date().toISOString().slice(11, 23); }
  static info(tag: string, msg: string): void { console.log(`[${Log.ts()}] [${tag}] ${msg}`); }
  static warn(tag: string, msg: string): void { console.warn(`[${Log.ts()}] [${tag}] ${msg}`); }
  static err(tag: string, msg: string): void { console.error(`[${Log.ts()}] [${tag}] ${msg}`); }
  static debug(tag: string, msg: string): void { console.debug(`[${Log.ts()}] [${tag}] ${msg}`); }
}

/** Java-style 32-bit string hash (String.hashCode) — used by save hashes and net. */
export function javaHash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}

/** arc StructID — random-ish 8-char id. */
export function structID(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let out = '';
  for (let i = 0; i < 8; i++) out += chars.charAt(Math.floor(Math.random() * chars.length));
  return out;
}

/** Time formatting like arc.util.Time.format. */
export function formatTime(millis: number): string {
  const s = Math.floor(millis / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

/** Grid coordinates helpers (world). */
export function packWorld(x: number, y: number): number { return (x & 0xffffff) | ((y & 0xffffff) << 24); }

/** Simple task scheduler used as Threads/Time.runTask equivalent (ms-based). */
interface Task { time: number; run: () => void; }
const taskQueue: Task[] = [];
export function runTaskDelay(millis: number, run: () => void): void {
  taskQueue.push({ time: performance.now() + millis, run });
}
export function updateTasks(): void {
  const now = performance.now();
  for (let i = taskQueue.length - 1; i >= 0; i--) {
    if (taskQueue[i].time <= now) {
      const t = taskQueue[i];
      taskQueue.splice(i, 1);
      try { t.run(); } catch (e) { console.error('task error', e); }
    }
  }
}

export class Bits {
  private words: number[];
  constructor(length = 64) { this.words = new Array(Math.ceil(length / 32)).fill(0); }
  get(index: number): boolean {
    const word = index >> 5; if (word >= this.words.length) return false;
    return (this.words[word] & (1 << (index & 31))) !== 0;
  }
  set(index: number, v: boolean): void {
    const word = index >> 5;
    while (word >= this.words.length) this.words.push(0);
    if (v) this.words[word] |= 1 << (index & 31); else this.words[word] &= ~(1 << (index & 31));
  }
}

/** Lightweight sequential id generator. */
let nextId = 0;
export function newId(): number { return ++nextId; }
