// W18-A10: navigate-with-console CDP driver.
// Usage: node tmp-w18a10-nav.mjs <port> <targetId|auto> <url> [seconds]
const port = process.argv[2];
let target = process.argv[3];
const url = process.argv[4];
const secs = parseInt(process.argv[5] ?? '75', 10);
const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
if (target === 'auto') {
  const t = list.find((t) => t.type === 'page' && t.url.startsWith('http://localhost:3000'))
    ?? list.find((t) => t.type === 'page' && t.url === 'about:blank')
    ?? list.find((t) => t.type === 'page' && t.url.startsWith('chrome://newtab'));
  target = t.id;
}
const page = list.find((t) => t.id === target);
const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 0;
const pending = new Map();
function send(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((res) => pending.set(id, res));
}
const logs = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
  if (m.method === 'Runtime.consoleAPICalled') {
    const args = (m.params.args ?? []).map((a) => a.value ?? a.description ?? '').join(' ');
    logs.push(`[console.${m.params.type}] ${args.slice(0, 300)}`);
  } else if (m.method === 'Runtime.exceptionThrown') {
    logs.push('[exception] ' + JSON.stringify(m.params.exceptionDetails).slice(0, 400));
  } else if (m.method === 'Log.entryAdded') {
    logs.push(`[log.${m.params.entry.level}] ${m.params.entry.text} ${m.params.entry.url ?? ''}`.slice(0, 300));
  }
};
ws.onopen = async () => {
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await send('Page.navigate', { url });
  console.log('navigated; collecting for', secs, 's');
  const t0 = Date.now();
  while (Date.now() - t0 < secs * 1000) {
    await new Promise((r) => setTimeout(r, 1000));
  }
  for (const l of logs.slice(-60)) console.log(l);
  // final state
  const r = await send('Runtime.evaluate', { expression: "location.href+' body:'+document.body.children.length+' game:'+(typeof __game)", returnByValue: true }).catch(() => null);
  console.log('FINAL', r?.result?.result?.value ?? JSON.stringify(r?.result ?? null).slice(0, 300));
  process.exit(0);
};
ws.onerror = () => { console.error('ws error'); process.exit(1); };
setTimeout(() => { console.log('HARD-TIMEOUT'); for (const l of logs.slice(-40)) console.log(l); process.exit(1); }, secs * 1000 + 20000);
