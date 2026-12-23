#!/usr/bin/env node
/**
 * W23-IR CDP driver — raw-CDP page control for the JS↔v160.8 E2E join test.
 * (Extends agent-ctx/w23j-cdp.js with key/click/type input commands.)
 * Usage: node w23ir-cdp.js <command> [args]
 * Commands:
 *   open <url>            navigate + wait load
 *   eval <js>             evaluate (awaitPromise, return JSON); '-': read stdin
 *   shot <out.png>        captureScreenshot viewport
 *   key <Enter|Escape|Tab|t|...> [downMs]  dispatch keyDown+keyUp
 *   type <text>           insertText at focus
 *   click <x> <y>         mouse click (left)
 *   tabs                  list targets
 *   console               dump console messages
 */
const PORT = 9333;
const KEYMAP = {
  enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' },
  escape: { key: 'Escape', code: 'Escape', vk: 27 },
  tab: { key: 'Tab', code: 'Tab', vk: 9 },
  space: { key: ' ', code: 'Space', vk: 32, text: ' ' },
  up: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
  down: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 },
};

async function getTarget() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json`);
  const list = await res.json();
  const pages = list.filter(t => t.type === 'page' && !t.url.startsWith('devtools://'));
  // prefer the game page (localhost:3000) over about:blank/data: helper tabs
  const page = pages.find(t => /localhost:3000/.test(t.url)) ?? pages[0];
  if (!page) throw new Error('no page target: ' + JSON.stringify(list.map(t => t.type + ':' + t.url)));
  return page;
}

function cdpCallFactory(ws) {
  let id = 0;
  return (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id;
    const onmsg = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === mid) {
        ws.removeEventListener('message', onmsg);
        if (m.error) reject(new Error(method + ': ' + JSON.stringify(m.error)));
        else resolve(m.result);
      }
    };
    ws.addEventListener('message', onmsg);
    ws.send(JSON.stringify({ id: mid, method, params }));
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
    const cdp = cdpCallFactory(ws);
    const r = await cdp('Runtime.evaluate', {
      expression: expr, awaitPromise: true, returnByValue: true, replMode: false,
    });
    if (r.exceptionDetails) return 'EXC: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value === undefined ? String(r.result.type) : JSON.stringify(r.result.value);
  });
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const [cmd, a1, a2, a3] = process.argv.slice(2);
  if (cmd === 'tabs') {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
    console.log(list.map(t => `${t.type} ${t.url}`).join('\n'));
  } else if (cmd === 'open') {
    await withPage(async ws => {
      const cdp = cdpCallFactory(ws);
      await cdp('Page.enable');
      await cdp('Page.navigate', { url: a1 });
    });
    console.log('navigated ' + a1);
  } else if (cmd === 'eval') {
    let expr = a1;
    if (expr === '-') expr = await new Promise(r => { let s = ''; process.stdin.on('data', d => s += d).on('end', () => r(s)); });
    console.log(await evalJS(expr));
  } else if (cmd === 'shot') {
    await withPage(async ws => {
      const cdp = cdpCallFactory(ws);
      await cdp('Page.enable');
      const r = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      require('fs').writeFileSync(a1, Buffer.from(r.data, 'base64'));
    });
    console.log('saved ' + a1);
  } else if (cmd === 'key') {
    const hold = Number(a2 || 60);
    await withPage(async ws => {
      const cdp = cdpCallFactory(ws);
      const name = (a1 || '').toLowerCase();
      const k = KEYMAP[name] || { key: a1, code: a1.length === 1 ? 'Key' + a1.toUpperCase() : a1, vk: a1.length === 1 ? a1.toUpperCase().charCodeAt(0) : 0, text: a1.length === 1 ? a1 : undefined };
      await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k.key, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk, text: k.text, unmodifiedText: k.text });
      await sleep(hold);
      await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k.key, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk });
    });
    console.log('key ' + a1);
  } else if (cmd === 'type') {
    await withPage(async ws => {
      const cdp = cdpCallFactory(ws);
      await cdp('Input.insertText', { text: a1 });
    });
    console.log('typed ' + JSON.stringify(a1));
  } else if (cmd === 'click') {
    await withPage(async ws => {
      const cdp = cdpCallFactory(ws);
      const x = Number(a1), y = Number(a2);
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
      await sleep(50);
      await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await sleep(80);
      await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    });
    console.log(`click ${a1},${a2}`);
  } else {
    console.log('unknown command: ' + cmd);
  }
}
main().catch(e => { console.error('ERR ' + (e.message || e)); process.exit(1); });
