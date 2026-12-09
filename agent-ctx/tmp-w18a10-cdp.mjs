// W18-A10: direct CDP driver (bypasses a wedged agent-browser daemon).
// Usage: node tmp-w18a10-cdp.mjs <port> <targetId> "<js-expr>"
// (or <port> auto <js-expr> to pick the first localhost:3000 page)
const port = process.argv[2];
let target = process.argv[3];
const expr = process.argv[4];
const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
if (target === 'auto') {
  const t = list.find((t) => t.type === 'page' && t.url.startsWith('http://localhost:3000'));
  if (!t) { console.error('no page'); process.exit(1); }
  target = t.id;
  console.error('auto target:', t.id, t.url);
}
const page = list.find((t) => t.id === target);
if (!page) { console.error('bad target'); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
const id = 1;
let done = false;
ws.onopen = () => {
  ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true, awaitPromise: true } }));
};
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id === id) {
    done = true;
    const r = m.result?.result;
    if (m.result?.exceptionDetails) {
      console.log('EXC', JSON.stringify(m.result.exceptionDetails.exception?.description ?? m.result.exceptionDetails.text).slice(0, 800));
    } else {
      console.log(typeof r?.value === 'string' ? r.value : JSON.stringify(r?.value));
    }
    ws.close();
    process.exit(0);
  }
};
ws.onerror = (e) => { console.error('ws error', e.message ?? e.type); process.exit(1); };
setTimeout(() => { if (!done) { console.error('timeout'); process.exit(1); } }, 25000);
