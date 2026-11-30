/**
 * User-defined JS middleware: loader + sandboxed executor.
 *
 * Middleware files are plain CommonJS-style .js files (module.exports = {...})
 * loaded at startup from ./middleware (override with PROXY_MIDDLEWARE_DIR).
 *
 * Each file executes inside an ISOLATED FUNCTION SCOPE built with
 * `new Function('module', 'exports', code)` - a vm-like soft sandbox. It has no
 * access to proxy module scope, only to the `module`/`exports` objects we hand
 * it plus ambient globals. NOTE: this is not a hard security boundary (globals
 * such as `process` remain reachable); run untrusted middleware inside a
 * container/VM if you need real isolation.
 *
 * Execution semantics:
 *  - ordered by `priority` DESC (default 0), ties broken by name
 *  - `transform` chains output -> next input; returning null DROPS the packet
 *  - a middleware error or timeout (default 100ms, PROXY_MW_TIMEOUT_MS) never
 *    crashes the proxy and never breaks the session: the original payload is
 *    passed through and the error is logged + counted in /stats
 *  - `onConnect` may veto a connection by returning { reject: "reason" }
 *  - `inspect` runs fire-and-forget on every data frame (must not mutate)
 *  - `transform` only runs for sessions whose connect options.middleware list
 *    contains the middleware name ('*' = every loaded middleware)
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { logLine, stats } from '../metrics/stats';

export type MiddlewareDirection = 'client-to-server' | 'server-to-client' | 'session';

/** Context passed to every middleware hook (loader adds ctx.log). */
export interface MiddlewareContextBase {
  sessionId: string;
  direction: MiddlewareDirection;
  channel: 'tcp' | 'udp';
  timestamp: number;
}

export interface MiddlewareContext extends MiddlewareContextBase {
  log(...args: unknown[]): void;
}

type OnConnectFn = (ctx: MiddlewareContext) => void | { reject: string } | Promise<void | { reject: string }>;
type OnCloseFn = (ctx: MiddlewareContext) => void | Promise<void>;
type TransformFn = (payload: Uint8Array, ctx: MiddlewareContext) => Uint8Array | null | Promise<Uint8Array | null>;
type InspectFn = (payload: Uint8Array, ctx: MiddlewareContext) => void | Promise<void>;

export interface LoadedMiddleware {
  readonly name: string;
  readonly priority: number;
  readonly sourceFile: string;
  readonly onConnect?: OnConnectFn;
  readonly onClose?: OnCloseFn;
  readonly transform?: TransformFn;
  readonly inspect?: InspectFn;
}

export interface MiddlewareVeto {
  name: string;
  reason: string;
}

function envInt(name: string, def: number): number {
  const raw = process.env[name];
  if (!raw) return def;
  const n = Number(raw);
  return Number.isFinite(n) ? n : def;
}

const MW_TIMEOUT_MS = Math.max(1, envInt('PROXY_MW_TIMEOUT_MS', 100));
const DEFAULT_MIDDLEWARE_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'middleware',
);

const registry = new Map<string, LoadedMiddleware>();
/** All loaded middlewares, priority DESC then name ASC. */
let order: LoadedMiddleware[] = [];

export function middlewareDir(): string {
  const custom = process.env.PROXY_MIDDLEWARE_DIR;
  return custom ? path.resolve(custom) : DEFAULT_MIDDLEWARE_DIR;
}

export function loadedMiddlewareNames(): string[] {
  return [...registry.keys()].sort();
}

/** Loads every *.js file in the middleware directory. Invalid files are logged and skipped. */
export async function loadMiddlewares(): Promise<void> {
  const dir = middlewareDir();
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch (err) {
    logLine('middleware', `directory not readable (${dir}): ${(err as Error).message} - continuing without middleware`);
    return;
  }
  const files = entries.filter((f) => f.endsWith('.js') && !f.startsWith('.')).sort();
  for (const file of files) {
    try {
      const code = await readFile(path.join(dir, file), 'utf8');
      const def = compileMiddleware(code, file);
      const loaded = validateMiddleware(def, file);
      const existing = registry.get(loaded.name);
      if (existing) {
        logLine(
          'middleware',
          `duplicate name "${loaded.name}" in ${file} - keeping the one from ${existing.sourceFile}`,
        );
        continue;
      }
      registry.set(loaded.name, loaded);
      logLine('middleware', `loaded "${loaded.name}" (priority ${loaded.priority}) from ${file}`);
    } catch (err) {
      stats.noteMiddlewareError();
      logLine('middleware', `failed to load ${file}: ${(err as Error).message}`);
    }
  }
  order = [...registry.values()].sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name));
}

/** Compiles a middleware file inside an isolated function scope (soft sandbox). */
function compileMiddleware(code: string, file: string): Record<string, unknown> {
  const factory = new Function(
    'module',
    'exports',
    `"use strict";\n// ${file}\n${code}\n//# sourceURL=mindustry-proxy-middleware://${file}`,
  ) as (moduleObj: { exports: unknown }, exports: unknown) => void;
  const moduleObj = { exports: {} as unknown };
  factory(moduleObj, moduleObj.exports);
  const def = moduleObj.exports;
  if (typeof def !== 'object' || def === null || Array.isArray(def)) {
    throw new Error('middleware file must set module.exports to an object');
  }
  return def as Record<string, unknown>;
}

function validateMiddleware(def: Record<string, unknown>, file: string): LoadedMiddleware {
  const name = typeof def.name === 'string' ? def.name.trim() : '';
  if (name.length === 0 || name.length > 64) {
    throw new Error('middleware must have a "name" (string, 1-64 chars)');
  }
  const priority = typeof def.priority === 'number' && Number.isFinite(def.priority) ? def.priority : 0;
  for (const key of ['onConnect', 'onClose', 'transform', 'inspect']) {
    const hook = def[key];
    if (hook !== undefined && hook !== null && typeof hook !== 'function') {
      throw new Error(`middleware "${name}": "${key}" must be a function if present`);
    }
  }
  return {
    name,
    priority,
    sourceFile: file,
    onConnect: def.onConnect as OnConnectFn | undefined,
    onClose: def.onClose as OnCloseFn | undefined,
    transform: def.transform as TransformFn | undefined,
    inspect: def.inspect as InspectFn | undefined,
  };
}

/** Maps requested middleware names to loaded modules ('*' = all). */
export function resolveMiddlewares(names: string[]): LoadedMiddleware[] {
  if (names.includes('*')) return [...order];
  const out: LoadedMiddleware[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    const mw = registry.get(name);
    if (!mw) {
      logLine(
        'middleware',
        `unknown middleware "${name}" requested - ignored (loaded: ${loadedMiddlewareNames().join(', ') || 'none'})`,
      );
      continue;
    }
    if (seen.has(name)) continue;
    seen.add(name);
    out.push(mw);
  }
  return out.sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name));
}

type TimeoutOutcome<T> = { kind: 'done'; value: T } | { kind: 'error'; error: Error } | { kind: 'timeout' };

/** Races a promise against a timeout; never rejects. */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<TimeoutOutcome<T>> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve({ kind: 'timeout' });
      }
    }, ms);
    p.then(
      (value) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve({ kind: 'done', value });
        }
      },
      (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve({ kind: 'error', error: err instanceof Error ? err : new Error(String(err)) });
        }
      },
    );
  });
}

function ctxFor(mw: LoadedMiddleware, base: MiddlewareContextBase): MiddlewareContext {
  return {
    ...base,
    log: (...args: unknown[]) => {
      logLine(`mw:${mw.name}`, ...args);
    },
  };
}

function noteError(mw: LoadedMiddleware, message: string): void {
  stats.noteMiddlewareError();
  logLine('middleware', `error in "${mw.name}" (${mw.sourceFile}): ${message}`);
}

/** Runs the transform chain. Returns the final payload, or null when dropped. */
export async function runTransformChain(
  mws: LoadedMiddleware[],
  payload: Uint8Array,
  base: MiddlewareContextBase,
): Promise<Uint8Array | null> {
  let current = payload;
  for (const mw of mws) {
    if (!mw.transform) continue;
    const outcome = await withTimeout(
      Promise.resolve().then(() => mw.transform!(current, ctxFor(mw, base))),
      MW_TIMEOUT_MS,
    );
    if (outcome.kind === 'timeout') {
      noteError(mw, `transform timed out after ${MW_TIMEOUT_MS}ms - passing original payload`);
      continue;
    }
    if (outcome.kind === 'error') {
      noteError(mw, `transform threw: ${outcome.error.message} - passing original payload`);
      continue;
    }
    const value = outcome.value;
    if (value === null) return null; // deliberate packet drop
    if (!(value instanceof Uint8Array)) {
      noteError(mw, `transform returned ${typeof value} (expected Uint8Array|null) - passing original payload`);
      continue;
    }
    current = value;
  }
  return current;
}

/** Fire-and-forget inspect hooks on a data frame (payload is read-only). */
export function runInspect(mws: LoadedMiddleware[], payload: Uint8Array, base: MiddlewareContextBase): void {
  for (const mw of mws) {
    if (!mw.inspect) continue;
    void withTimeout(Promise.resolve().then(() => mw.inspect!(payload, ctxFor(mw, base))), MW_TIMEOUT_MS).then(
      (outcome) => {
        if (outcome.kind === 'timeout') noteError(mw, `inspect timed out after ${MW_TIMEOUT_MS}ms`);
        else if (outcome.kind === 'error') noteError(mw, `inspect threw: ${outcome.error.message}`);
      },
    );
  }
}

/**
 * Sequential onConnect hooks. A middleware may veto the connection by
 * returning/resolving { reject: "reason" } (thrown errors are logged but do
 * NOT veto - bugs must not break sessions).
 */
export async function runOnConnect(
  mws: LoadedMiddleware[],
  base: MiddlewareContextBase,
): Promise<MiddlewareVeto | null> {
  for (const mw of mws) {
    if (!mw.onConnect) continue;
    const outcome = await withTimeout(
      Promise.resolve().then(() => mw.onConnect!(ctxFor(mw, base))),
      MW_TIMEOUT_MS,
    );
    if (outcome.kind === 'timeout') {
      noteError(mw, `onConnect timed out after ${MW_TIMEOUT_MS}ms`);
      continue;
    }
    if (outcome.kind === 'error') {
      noteError(mw, `onConnect threw: ${outcome.error.message}`);
      continue;
    }
    const value = outcome.value;
    if (value && typeof value === 'object' && typeof (value as { reject?: unknown }).reject === 'string') {
      return { name: mw.name, reason: (value as { reject: string }).reject };
    }
  }
  return null;
}

/** Fire-and-forget onClose hooks (session teardown must never block). */
export function runOnClose(mws: LoadedMiddleware[], base: MiddlewareContextBase): void {
  void (async () => {
    for (const mw of mws) {
      if (!mw.onClose) continue;
      const outcome = await withTimeout(
        Promise.resolve().then(() => mw.onClose!(ctxFor(mw, base))),
        MW_TIMEOUT_MS,
      );
      if (outcome.kind === 'timeout') noteError(mw, `onClose timed out after ${MW_TIMEOUT_MS}ms`);
      else if (outcome.kind === 'error') noteError(mw, `onClose threw: ${outcome.error.message}`);
    }
  })();
}
