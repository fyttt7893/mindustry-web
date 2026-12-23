#!/usr/bin/env node
/**
 * W23-J CDP driver — minimal raw-CDP page control for the caldera comparison.
 * Node 24 native WebSocket. No daemon, no playwright.
 * Usage: node cdp.js <command> [args]
 * Commands:
 *   open <url>            navigate + wait load
 *   eval <js>             evaluate (awaitPromise, return JSON) — stdin-safe via file
 *   evalfile <path.js>    evaluate file contents
 *   shot <out.png>        captureScreenshot viewport
 *   tabs                  list targets
 *   size                  report innerWidth/innerHeight + canvas size
 */
const PORT = 9333;

async function getTarget() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json`);
  const list = await res.json();
  const page = list.find(t => t.type === 'page' && !t.url.startsWith('devtools://'));
  if (!page) throw new Error('no page target: ' + JSON.stringify(list.map(t => t.type + ':' + t.url)));
  return page;
}

async function cdpCall(ws, method, params = {}, sessionId) {
  const id = cdpCall._id = (cdpCall._id || 0) + 1;
  return new Promise((resolve, reject) => {
    const onmsg = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === id) {
        ws.removeEventListener('message', onmsg);
        if (m.error) reject(new Error(method + ': ' + JSON.stringify(m.error)));
        else resolve(m.result);
      }
    };
    ws.addEventListener('message', onmsg);
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
}

async function withPage(fn) {
  const target = await getTarget();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  try { return await fn(ws); } finally { ws.close(); }
}

async function evalJS(expr) {
  return withPage(async ws => {
    const r = await cdpCall(ws, 'Runtime.evaluate', {
      expression: expr, awaitPromise: true, returnByValue: true, replMode: false,
    });
    if (r.exceptionDetails) return 'EXC: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value === undefined ? String(r.result.type) : JSON.stringify(r.result.value);
  });
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const [cmd, a1, a2] = process.argv.slice(2);
  if (cmd === 'tabs') {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
    console.log(list.map(t => `${t.type} ${t.url}`).join('\n'));
  } else if (cmd === 'open') {
    await withPage(async ws => {
      await cdpCall(ws, 'Page.enable');
      await cdpCall(ws, 'Emulation.setDeviceMetricsOverride', { width: 900, height: 700, deviceScaleFactor: 1, mobile: false });
      const nav = cdpCall(ws, 'Page.navigate', { url: a1 });
      await nav;
    });
    console.log('navigated ' + a1);
  } else if (cmd === 'eval') {
    // read full expression from stdin if arg is '-'
    let expr = a1;
    if (expr === '-') expr = await new Promise(r => { let s = ''; process.stdin.on('data', d => s += d).on('end', () => r(s)); });
    console.log(await evalJS(expr));
  } else if (cmd === 'evalfile') {
    const expr = require('fs').readFileSync(a1, 'utf8');
    console.log(await evalJS(expr));
  } else if (cmd === 'shot') {
    await withPage(async ws => {
      const r = await cdpCall(ws, 'Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      require('fs').writeFileSync(a1, Buffer.from(r.data, 'base64'));
    });
    console.log('saved ' + a1);
  } else if (cmd === 'size') {
    console.log(await evalJS('JSON.stringify({vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio, canvas: (()=>{const c=document.querySelector("canvas"); return c? c.width+"x"+c.height : null})()})'));
  } else {
    console.log('unknown command: ' + cmd);
  }
}
main().catch(e => { console.error('ERR ' + (e.message || e)); process.exit(1); });
