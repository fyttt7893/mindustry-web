/* W20-A9: raw CDP key events with proper virtual key codes (agent-browser press
 * omits windowsVirtualKeyCode so native caret default actions never ran).
 * Usage: bun tmp-w20a9/cdp-keys.ts <wsUrl> <spec...>
 * spec: shift+Right | Right | shift+Home | Home | shift+End | End | ctrl+a | a
 */
import { setTimeout as delay } from 'timers/promises';

const wsUrl = process.argv[2]!;
const specs = process.argv.slice(3);

const KEYMAP: Record<string, { code: string; key: string; vk: number }> = {
  right: { code: 'ArrowRight', key: 'ArrowRight', vk: 39 },
  left: { code: 'ArrowLeft', key: 'ArrowLeft', vk: 37 },
  up: { code: 'ArrowUp', key: 'ArrowUp', vk: 38 },
  down: { code: 'ArrowDown', key: 'ArrowDown', vk: 40 },
  home: { code: 'Home', key: 'Home', vk: 36 },
  end: { code: 'End', key: 'End', vk: 35 },
  a: { code: 'KeyA', key: 'a', vk: 65 },
  c: { code: 'KeyC', key: 'c', vk: 67 },
  v: { code: 'KeyV', key: 'v', vk: 86 },
  enter: { code: 'Enter', key: 'Enter', vk: 13 },
  escape: { code: 'Escape', key: 'Escape', vk: 27 },
};

const ws = new WebSocket(wsUrl);
await new Promise<void>((res, rej) => {
  ws.addEventListener('open', () => res());
  ws.addEventListener('error', (e) => rej(new Error(String(e))));
});
let nextId = 1;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(String(ev.data));
  if (msg.id != null && pending.has(msg.id)) {
    const p = pending.get(msg.id)!;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message));
    else p.resolve(msg.result);
  }
});
const send = (method: string, params: any = {}) => {
  const id = nextId++;
  const p = new Promise<any>((resolve, reject) => pending.set(id, { resolve, reject }));
  ws.send(JSON.stringify({ id, method, params }));
  return p;
};

async function press(spec: string) {
  const parts = spec.split('+').map((s) => s.trim());
  const keyName = parts[parts.length - 1].toLowerCase();
  const km = KEYMAP[keyName];
  if (!km) throw new Error(`unknown key ${keyName}`);
  const ctrl = parts.includes('ctrl') || parts.includes('control');
  const shift = parts.includes('shift');
  const alt = parts.includes('alt');
  let modifiers = 0;
  if (ctrl) modifiers |= 2;
  if (shift) modifiers |= 8;
  if (alt) modifiers |= 1;
  const base = { modifiers, code: km.code, key: km.key, windowsVirtualKeyCode: km.vk, nativeVirtualKeyCode: km.vk };
  await send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
  await delay(40);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  await delay(160);
  console.log(`pressed ${spec}`);
}

await send('Runtime.enable');
for (const s of specs) await press(s);
await delay(200);
ws.close();
