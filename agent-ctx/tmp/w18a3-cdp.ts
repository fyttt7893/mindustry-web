// Minimal CDP driver for the orphaned W18-A3 chrome (agent-browser daemon
// thread-starved). Talks to the browser endpoint directly.
import { WebSocket } from 'ws';

const BROWSER_WS = process.argv[2] ?? 'ws://127.0.0.1:46741/devtools/browser/5589db01-f659-4f29-95ab-be777e937b3b';

async function main() {
  const ws = new WebSocket(BROWSER_WS, { perMessageDeflate: false });
  let id = 0;
  const pending = new Map();
  const send = (method: string, params: Record<string, unknown> = {}) =>
    new Promise<any>((resolve, reject) => {
      const msgId = ++id;
      pending.set(msgId, { resolve, reject });
      ws.send(JSON.stringify({ id: msgId, method, params }));
    });
  ws.on('message', (data: unknown) => {
    const msg = JSON.parse(String(data));
    if (msg.id != null && pending.has(msg.id)) {
      const p = pending.get(msg.id)!;
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(JSON.stringify(msg.error)));
      else p.resolve(msg.result);
    }
  });
  await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });

  const cmd = process.argv[3] ?? 'info';
  const firstPage = async () => {
    const targets = await send('Target.getTargets');
    const pages = targets.targetInfos.filter((t: any) => t.type === 'page');
    const page = pages.find((t: any) => String(t.url).includes('localhost')) ?? pages[0];
    if (!page) throw new Error('NO_PAGE');
    const session = await send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
    return session.sessionId as string;
  };
  const sendSession = (sid: string, method: string, params: Record<string, unknown> = {}) =>
    new Promise<any>((resolve, reject) => {
      const msgId = ++id;
      pending.set(msgId, { resolve, reject });
      ws.send(JSON.stringify({ id: msgId, method, params, sessionId: sid }));
    });

  if (cmd === 'info') {
    const ver = await send('Browser.getVersion');
    const targets = await send('Target.getTargets');
    console.log(JSON.stringify({ ver: ver.product, targets: targets.targetInfos.map((t: any) => ({ t: t.type, id: t.targetId, url: t.url, att: t.attached })) }, null, 1));
  } else if (cmd === 'eval') {
    const expr = process.argv[4] ?? '1+1';
    const sid = await firstPage();
    const res = await sendSession(sid, 'Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    console.log(JSON.stringify(res.result?.value ?? res, null, 1).slice(0, 9000));
  } else if (cmd === 'nav') {
    const url = process.argv[4];
    const sid = await firstPage();
    const res = await sendSession(sid, 'Page.navigate', { url });
    console.log(JSON.stringify(res));
  } else if (cmd === 'shot') {
    const path = process.argv[4];
    const sid = await firstPage();
    const res = await sendSession(sid, 'Page.captureScreenshot', { format: 'png' });
    const { writeFileSync } = await import('fs');
    writeFileSync(path, Buffer.from(res.data, 'base64'));
    console.log('SAVED', path);
  } else if (cmd === 'device') {
    const sid = await firstPage();
    await sendSession(sid, 'Emulation.setDeviceMetricsOverride', {
      width: 393, height: 852, deviceScaleFactor: 3, mobile: true,
    });
    await sendSession(sid, 'Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
    await sendSession(sid, 'Emulation.setUserAgentOverride', { userAgent: ua });
    console.log('DEVICE_SET');
  } else if (cmd === 'click') {
    const x = Number(process.argv[4]), y = Number(process.argv[5]);
    const sid = await firstPage();
    const mk = (type: string) => ({ type, x, y, button: 'left', clickCount: 1 });
    await sendSession(sid, 'Input.dispatchMouseEvent', mk('mousePressed'));
    await new Promise((r) => setTimeout(r, 60));
    await sendSession(sid, 'Input.dispatchMouseEvent', mk('mouseReleased'));
    console.log('CLICKED', x, y);
  } else if (cmd === 'tap') {
    const x = Number(process.argv[4]), y = Number(process.argv[5]);
    const sid = await firstPage();
    const pts = [{ x, y }];
    await sendSession(sid, 'Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts });
    await new Promise((r) => setTimeout(r, 80));
    await sendSession(sid, 'Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    console.log('TAPPED', x, y);
  } else if (cmd === 'key') {
    const key = process.argv[4];
    const sid = await firstPage();
    await sendSession(sid, 'Input.dispatchKeyEvent', { type: 'keyDown', key });
    await sendSession(sid, 'Input.dispatchKeyEvent', { type: 'keyUp', key });
    console.log('KEYED', key);
  }
  ws.close();
  process.exit(0);
}
main().catch((e) => { console.error('ERR', e.message); process.exit(1); });
