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

/**
 * arc.struct.Bits — bitset without size limitation.
 *
 * Words are JS 32-bit ints (Java uses 64-bit longs; the bit-index arithmetic
 * `index >>> 5` / `index & 31` is the 32-bit equivalent of Java's
 * `index >>> 6` / `index & 0x3F`). Range-set/clear semantics are verbatim
 * from arc/struct/Bits.java (W14-FOG1; the fog data layer packs one bit per
 * world tile).
 */
export class Bits {
  private words: number[];
  constructor(length = 64) { this.words = new Array(Math.ceil(length / 32)).fill(0); }

  get(index: number): boolean {
    const word = index >> 5; if (word >= this.words.length) return false;
    return (this.words[word] & (1 << (index & 31))) !== 0;
  }

  /** Java: Bits.set(int index) — set a single bit true. */
  set(index: number): void;
  /** Java: Bits.set(int index, boolean value). */
  set(index: number, value: boolean): void;
  /** Java: Bits.set(int from, int to) — set the range [from, to) true. */
  set(from: number, to: number): void;
  set(from: number, to?: number | boolean): void {
    if (typeof to === 'number') {
      // Java: Bits.java L92-116 — range set, `to` exclusive.
      if (from === to) return;
      // (defensive: Java throws on negatives; the port's callers — fog hline
      // raster + RLE save read — always clamp to >= 0 first)
      if (from < 0 || to < 0) return;

      const startWordIndex = from >>> 5;
      const endWordIndex = (to - 1) >>> 5;
      this.checkCapacity(endWordIndex);

      const mask = ~0; // 0xffffffff
      const firstWordMask = mask << from; // JS `<<` uses from & 31 (Java: & 63)
      const lastWordMask = mask >>> -to; // JS `>>>` uses (-to) & 31 (Java: & 63)

      if (startWordIndex === endWordIndex) {
        // Case 1: One word
        this.words[startWordIndex] |= firstWordMask & lastWordMask;
      } else {
        // Case 2: Multiple words
        this.words[startWordIndex] |= firstWordMask;
        for (let i = startWordIndex + 1; i < endWordIndex; i++) this.words[i] = mask;
        this.words[endWordIndex] |= lastWordMask;
      }
      return;
    }

    const value = to !== false; // undefined = true (single-arg overload)
    // (defensive negative guard, see above)
    if (from < 0) return;
    const word = from >>> 5;
    this.checkCapacity(word);
    if (value) this.words[word] |= 1 << (from & 31);
    else this.words[word] &= ~(1 << (from & 31));
  }

  /** Java: Bits.clear(int index) — clear a single bit. */
  clear(index: number): void;
  /** Java: Bits.clear() — clear the entire bitset. */
  clear(): void;
  clear(index?: number): void {
    if (index === undefined) {
      // Java: Bits.java L143-149
      for (let i = 0; i < this.words.length; i++) this.words[i] = 0;
      return;
    }
    const word = index >>> 5;
    if (word >= this.words.length) return;
    this.words[word] &= ~(1 << (index & 31));
  }

  /** Java: Bits.checkCapacity(len) — grow to exactly len+1 words. */
  private checkCapacity(len: number): void {
    if (len >= this.words.length) {
      const next = new Array<number>(len + 1).fill(0);
      for (let i = 0; i < this.words.length; i++) next[i] = this.words[i];
      this.words = next;
    }
  }
}

/** Lightweight sequential id generator. */
let nextId = 0;
export function newId(): number { return ++nextId; }
