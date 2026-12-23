#!/usr/bin/env node
// W18-A7 minimal CDP driver — node version (bun crashes under sandbox thread
// limits; node 24 has native WebSocket).
const CDP_HTTP = 'http://127.0.0.1:9777';
const fs = require('fs');

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getWsUrl() {
  const list = await (await fetch(CDP_HTTP + '/json/list')).json();
  const page = list.find(t => t.type === 'page' && t.url.includes('localhost:3000')) ??
    list.find(t => t.type === 'page' && !t.url.startsWith('chrome://'));
  if (!page) throw new Error('no game tab; tabs=' + JSON.stringify(list.map(t => [t.type, t.url])));
  return page.webSocketDebuggerUrl;
}

const cmd = process.argv[2];
const args = process.argv.slice(3);

if (cmd === 'tabs') {
  const list = await (await fetch(CDP_HTTP + '/json/list')).json();
  console.log(JSON.stringify(list.map(t => ({ type: t.type, url: t.url, id: t.id }))));
  process.exit(0);
}
if (cmd === 'wait') { await sleep(parseInt(args[0] ?? '1000')); console.log('waited'); process.exit(0); }

const ws = new WebSocket(await getWsUrl());
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('ws error')); });

let msgId = 0;
const pending = new Map();
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
};
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++msgId;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('timeout ' + method)); } }, 60000);
  });
}

async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return { error: (r.result.exceptionDetails.exception?.description ?? 'exception').slice(0, 400) };
  return r.result?.result?.value;
}

function mouse(type, x, y, extra = {}) {
  return send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, pointerType: 'mouse', ...extra });
}

try {
  if (cmd === 'eval') {
    console.log(JSON.stringify(await evalJs(args[0])));
  } else if (cmd === 'shot') {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(args[0], Buffer.from(r.result.data, 'base64'));
    console.log('saved ' + args[0] + ' ' + Math.round(r.result.data.length / 1024) + 'KB');
  } else if (cmd === 'click') {
    const [x, y] = args.map(Number);
    await mouse('mouseMoved', x, y); await sleep(60);
    await mouse('mousePressed', x, y); await sleep(50);
    await mouse('mouseReleased', x, y);
    console.log('clicked ' + x + ',' + y);
  } else if (cmd === 'dclick') {
    const [x, y] = args.map(Number);
    await mouse('mouseMoved', x, y); await sleep(60);
    await mouse('mousePressed', x, y, { clickCount: 1 }); await sleep(40);
    await mouse('mouseReleased', x, y, { clickCount: 1 }); await sleep(40);
    await mouse('mousePressed', x, y, { clickCount: 2 }); await sleep(40);
    await mouse('mouseReleased', x, y, { clickCount: 2 });
    console.log('dclicked ' + x + ',' + y);
  } else if (cmd === 'down' || cmd === 'up' || cmd === 'move') {
    const [x, y] = args.map(Number);
    await mouse(cmd === 'down' ? 'mousePressed' : cmd === 'up' ? 'mouseReleased' : 'mouseMoved', x, y);
    console.log(cmd + ' ' + x + ',' + y);
  } else if (cmd === 'drag') {
    const [x1, y1, x2, y2, ms] = args.map(Number);
    await mouse('mouseMoved', x1, y1); await sleep(80);
    await mouse('mousePressed', x1, y1);
    const steps = Math.max(8, Math.round(ms / 40));
    for (let i = 1; i <= steps; i++) {
      await mouse('mouseMoved', x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps);
      await sleep(ms / steps);
    }
    await mouse('mouseReleased', x2, y2);
    console.log('dragged');
  } else if (cmd === 'key' || cmd === 'keyhold') {
    const key = args[0];
    const code = key.replace('Key', '');
    const vk = code.charCodeAt(0);
    const down = { type: 'keyDown', key: code, code: key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
    const up = { type: 'keyUp', key: code, code: key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
    if (cmd === 'key') {
      await send('Input.dispatchKeyEvent', args[1] === 'up' ? up : down);
      if (!args[1]) { await sleep(40); await send('Input.dispatchKeyEvent', up); }
      console.log('key ' + key + ' ' + (args[1] ?? 'tap'));
    } else {
      const ms = parseInt(args[1] ?? '500');
      await send('Input.dispatchKeyEvent', down);
      await sleep(ms);
      await send('Input.dispatchKeyEvent', up);
      console.log('held ' + key + ' ' + ms + 'ms');
    }
  } else if (cmd === 'scroll') {
    const dy = Number(args[0]);
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 480, y: 270, deltaX: 0, deltaY: dy });
    console.log('scrolled ' + dy);
  } else {
    console.log('unknown command ' + cmd);
  }
} finally {
  ws.close();
  await sleep(100);
  process.exit(0);
}
