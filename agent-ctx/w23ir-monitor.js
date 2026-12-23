#!/usr/bin/env node
/**
 * W23-IR boot monitor — opens the game in a fresh tab and records console +
 * exceptions + lifecycle events while it boots; polls __game presence with
 * short-timeout evals. Usage: node w23ir-monitor.js [waitMs]
 */
const PORT = 9333;
const URL_ = 'http://localhost:3000/';
const fs = require('fs');
const OUT = '/tmp/w23ir-boot-monitor.log';
const waitMs = Number(process.argv[2] || 120000);

async function main() {
  const ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
  const bws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((r, j) => { bws.onopen = r; bws.onerror = j; });
  let bid = 0;
  const bcdp = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++bid;
    bws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === id) { m.error ? reject(new Error(method + ': ' + JSON.stringify(m.error))) : resolve(m.result); }
    });
    bws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => reject(new Error(method + ' timeout')), 20000);
  });
  // close stale game tabs, then open a fresh one
  const targets = await bcdp('Target.getTargets');
  for (const t of targets.targetInfos) {
    if (t.type === 'page' && /localhost:3000/.test(t.url)) {
      await bcdp('Target.closeTarget', { targetId: t.targetId }).catch(() => {});
      fs.appendFileSync(OUT, `closed stale target ${t.targetId}\n`);
    }
  }
  const t = await bcdp('Target.createTarget', { url: URL_ });
  const targetId = t.targetId;
  fs.appendFileSync(OUT, `opened ${URL_} target=${targetId} at ${new Date().toISOString()}\n`);

  // attach with flatten sessions
  const { sessionId } = await bcdp('Target.attachToTarget', { targetId, flatten: true });
  let sid = 0;
  const scdp = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sid;
    bws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === id && m.sessionId === sessionId) { m.error ? reject(new Error(method + ': ' + JSON.stringify(m.error))) : resolve(m.result); }
    });
    bws.send(JSON.stringify({ id, method, params, sessionId }));
    setTimeout(() => reject(new Error(method + ' timeout')), 25000);
  });
  // event listener (all session events)
  bws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.sessionId === sessionId && m.method) {
      const ts = new Date().toISOString().slice(11, 23);
      if (m.method === 'Runtime.consoleAPICalled') {
        const args = (m.params.args || []).map(a => a.value ?? a.description ?? a.type).join(' ');
        fs.appendFileSync(OUT, `[${ts}] console.${m.params.type}: ${String(args).slice(0, 400)}\n`);
      } else if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        fs.appendFileSync(OUT, `[${ts}] EXCEPTION: ${JSON.stringify(d.exception?.description || d.text || d).slice(0, 600)}\n`);
      } else if (m.method === 'Log.entryAdded') {
        const e = m.params.entry;
        fs.appendFileSync(OUT, `[${ts}] log.${e.level}: ${e.text} ${e.url || ''} ${e.source || ''}\n`);
      } else if (m.method === 'Page.lifecycleEvent') {
        fs.appendFileSync(OUT, `[${ts}] lifecycle: ${m.params.name}\n`);
      } else if (m.method === 'Network.loadingFailed') {
        fs.appendFileSync(OUT, `[${ts}] net FAILED: ${m.params.errorText} ${m.params.type}\n`);
      }
    }
  });
  await scdp('Runtime.enable');
  await scdp('Page.enable');
  await scdp('Log.enable');
  fs.appendFileSync(OUT, 'monitor attached; polling __game\n');

  const t0 = Date.now();
  while (Date.now() - t0 < waitMs) {
    let status = 'eval-timeout';
    try {
      const r = await Promise.race([
        scdp('Runtime.evaluate', { expression: 'typeof __game', returnByValue: true }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('poll timeout')), 15000)),
      ]);
      status = JSON.stringify(r.result?.value);
    } catch (e) { status = 'no-response(' + e.message + ')'; }
    const ts = new Date().toISOString().slice(11, 23);
    fs.appendFileSync(OUT, `[${ts}] poll(+${Math.round((Date.now() - t0) / 1000)}s): __game=${status}\n`);
    await new Promise(r => setTimeout(r, 10000));
  }
  fs.appendFileSync(OUT, `monitor done at ${new Date().toISOString()}\n`);
  process.exit(0);
}
main().catch(e => { fs.appendFileSync(OUT, 'ERR ' + e.message + '\n'); process.exit(1); });
