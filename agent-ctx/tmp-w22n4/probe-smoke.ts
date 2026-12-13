/**
 * W22-N4 verification — the browser's version-probe exchange, run against the
 * LIVE proxy (:3001) exactly like mods/mdtx/protocol-compat.ts
 * probeServerVersion does (the same WebSocket + `serverping` control message,
 * re-implemented with Bun's WebSocket because the client module itself only
 * loads inside the Next bundle).
 *
 * Requires: `bun agent-ctx/tmp-w22n4/fake-v146-server.ts &` (or a real
 * Mindustry server) and the proxy on :3001 (bun --hot reloads serverping.ts
 * automatically; see W22-N4-PROGRESS.md for restart instructions).
 *
 * Checks:
 *  1. serverping against the fake v146 server → serverinfo with version=146
 *  2. serverping against a dead port → error (probe failure → client degrades
 *     to the vanilla connect path)
 *  3. serverping against an invalid target → parse error
 */
const PROXY = 'ws://127.0.0.1:3001/?XTransformPort=3001';
const TARGET = process.argv[2] ?? '127.0.0.1:6599';
const [host, portStr] = TARGET.split(':');
const port = Number(portStr ?? 6599);

function sendProbe(target: { host: string; port: number }): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    const ws = new WebSocket(PROXY);
    const timer = setTimeout(() => {
      resolve({ type: 'timeout' });
      try { ws.close(); } catch { /* already closed */ }
    }, 4000);
    ws.onmessage = (ev) => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(String(ev.data)) as Record<string, unknown>);
      } catch {
        resolve({ type: 'unparseable' });
      }
      try { ws.close(); } catch { /* already closed */ }
    };
    ws.onerror = () => {
      clearTimeout(timer);
      resolve({ type: 'ws-error' });
    };
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'serverping', target }));
    };
  });
}

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, detail: string): void {
  if (ok) { pass++; console.log(`PASS ${name} ${detail}`); }
  else { fail++; console.log(`FAIL ${name} ${detail}`); }
}

// 1. live fake v146 server
const info = await sendProbe({ host, port });
check(
  'serverinfo-from-v146',
  info['type'] === 'serverinfo' && info['version'] === 146 && info['vertype'] === 'official',
  `→ ${JSON.stringify(info)}`,
);

// 2. dead port (nothing listens) → error reply (the client degrade trigger)
const dead = await sendProbe({ host: '127.0.0.1', port: 61337 });
check('dead-target-error', dead['type'] === 'error', `→ ${JSON.stringify(dead)}`);

// 3. invalid target (port 0) → proxy parse error
const invalid = await sendProbe({ host: '127.0.0.1', port: 0 });
check('invalid-target-rejected', invalid['type'] === 'error', `→ ${JSON.stringify(invalid)}`);

console.log(`\n${pass}/${pass + fail} PASS`);
process.exit(fail === 0 ? 0 : 1);
