/* W19-R1: CDP helper for the #9 loading-timeline verification.
 * Usage:
 *   bun agent-ctx/W19-R1-cdp.ts targets <cdpHttpOrigin>            — list page targets
 *   bun agent-ctx/W19-R1-cdp.ts throttle <wsUrl> <Bps> <latencyMs> — emulate slow network on the page session
 *   bun agent-ctx/W19-R1-cdp.ts unthrottle <wsUrl>                 — remove emulation
 *   bun agent-ctx/W19-R1-cdp.ts inject <wsUrl>                     — add new-document timeline recorder
 * Minimal CDP client over Bun's native WebSocket. */
import { setTimeout as delay } from 'timers/promises';

const argv = process.argv.slice(2);
const cmd = argv[0] ?? '';

async function jsonFetch(url: string): Promise<any> {
  const res = await fetch(url);
  return res.json();
}

interface CdpClient {
  send(method: string, params?: any): Promise<any>;
  close(): void;
}

async function connect(wsUrl: string): Promise<CdpClient> {
  const ws = new WebSocket(wsUrl);
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener('open', () => resolve());
    ws.addEventListener('error', (e) => reject(new Error(`ws error: ${String(e)}`)));
  });
  let nextId = 1;
  const pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id != null && pending.has(msg.id)) {
      const p = pending.get(msg.id)!;
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message ?? JSON.stringify(msg.error)));
      else p.resolve(msg.result);
    }
  });
  return {
    send(method, params = {}) {
      const id = nextId++;
      const p = new Promise<any>((resolve, reject) => pending.set(id, { resolve, reject }));
      ws.send(JSON.stringify({ id, method, params }));
      return p;
    },
    close() { ws.close(); },
  };
}

async function main() {
  if (cmd === 'targets') {
    const origin = argv[1];
    const list = await jsonFetch(`${origin}/json/list`);
    for (const t of list) console.log(`${t.type}\t${t.url}\t${t.webSocketDebuggerUrl ?? ''}`);
    return;
  }
  const wsUrl = argv[1];
  if (!wsUrl || !wsUrl.startsWith('ws')) throw new Error('need wsUrl (see targets)');
  const c = await connect(wsUrl);
  try {
    if (cmd === 'throttle') {
      const bps = Number(argv[2] ?? 262144);
      const latency = Number(argv[3] ?? 150);
      await c.send('Network.enable');
      await c.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: bps, uploadThroughput: Math.floor(bps / 4) });
      console.log(`throttled: ${bps} B/s down, ${latency}ms rtt`);
    } else if (cmd === 'unthrottle') {
      await c.send('Network.enable');
      await c.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      console.log('throttle removed');
    } else if (cmd === 'inject') {
      const src = `(() => {
  const rec = window.__tl = { t0: performance.now(), splashHidden: null, bootDone: null, frames: 0, resCount: 0, resBytes: 0, log: [] };
  const note = (m) => rec.log.push([Math.round(performance.now() - rec.t0), m]);
  note('doc ' + document.readyState);
  document.addEventListener('DOMContentLoaded', () => note('DOMContentLoaded'));
  const loop = () => {
    rec.frames++;
    const s = document.getElementById('prejs-splash');
    const disp = s ? (s.style.display || 'block') : 'missing';
    if (disp === 'none' && rec.splashHidden == null) { rec.splashHidden = performance.now() - rec.t0; note('splash hidden (canvas frame)'); }
    const res = performance.getEntriesByType('resource');
    rec.resCount = res.length; rec.resBytes = res.reduce((a, r) => a + (r.transferSize || 0), 0);
    if (window.__game && rec.bootDone == null) { rec.bootDone = performance.now() - rec.t0; note('__game ready'); }
    if (performance.now() - rec.t0 < 45000) requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
})();`;
      await c.send('Page.enable');
      const r = await c.send('Page.addScriptToEvaluateOnNewDocument', { source: src, runImmediately: true });
      console.log('injected, id=' + JSON.stringify(r));
    } else {
      throw new Error(`unknown cmd ${cmd}`);
    }
  } finally {
    await delay(100);
    c.close();
  }
}

main().catch((e) => { console.error(String(e)); process.exit(1); });
