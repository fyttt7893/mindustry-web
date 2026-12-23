import { Core } from '@/game/core';
import { WebInput, KeyCode } from '@/game/arc/input/input';
import { Scene } from '@/game/arc/scene/scene';
import { Dialog, defaultDialogStyle } from '@/game/arc/scene/dialog';
import { Table } from '@/game/arc/scene/table';
import { Time } from '@/game/arc/util/time';

const posted: (() => void)[] = [];
const app = { post(r: () => void): void { posted.push(r); } };
(Core as unknown as { app: unknown }).app = app;
const input = new WebInput();
const scene = new Scene(null as never, 800, 600);
Core.scene = scene;
(Core as unknown as { input: unknown }).input = input;
input.setProcessor(scene as never);
const paused = new Dialog('paused', defaultDialogStyle());
paused.closeOnBack();
const gateTable = new Table();
gateTable.update(() => {
  if (input.keyTap(KeyCode.escape)) {
    if (!paused.isShown() && !scene.hasDialog()) { console.log('  [gate] SHOW'); paused.show(); }
    else console.log('  [gate] blocked', {isShown: paused.isShown(), hasDialog: scene.hasDialog()});
  }
});
scene.root.addChild(gateTable);
function drawPhase(): void {
  for (let i = scene.root.children.length - 1; i >= 0; i--) {
    const child = scene.root.children[i];
    if (!(child instanceof Dialog) || !child.visible) continue;
    if (scene.getKeyboardFocus() == null) {
      const children = scene.root.children;
      let hi: Dialog | null = null;
      for (let j = children.length - 1; j >= 0; j--) { if (children[j] instanceof Dialog) { hi = children[j]; break; } }
      scene.setKeyboardFocus(hi == null ? child : hi);
      console.log('  [draw] refocus →', hi == null ? 'self' : 'topmost');
    }
    break;
  }
}
const DT = 0.1;
function pushEv(type: number, key: KeyCode | null): void {
  const q = (input as unknown as { queue: { type: number; key: KeyCode | null }[] }).queue;
  q.push({ type, key, character: '', x: 0, y: 0, pointer: 0, button: null, amountX: 0, amountY: 0 });
}
let frameNo = 0;
function frameJs(): void {
  frameNo++;
  const postsBefore = posted.length;
  console.log(`frame ${frameNo}: posts pending=${postsBefore} a=${(paused as unknown as {color:{a:number}}).color.a.toFixed(2)} focus=${scene.getKeyboardFocus() === paused ? 'paused' : scene.getKeyboardFocus() == null ? 'null' : 'other'} root=${scene.root.children.length} shown=${paused.isShown()}`);
  const posts = posted.splice(0);
  for (const run of posts) { console.log('  [post runs]'); run(); }
  input.update();
  scene.act(DT);
  drawPhase();
  console.log(`  end: a=${(paused as unknown as {color:{a:number}}).color.a.toFixed(2)} shown=${paused.isShown()} hasDialog=${scene.hasDialog()}`);
}
for (let f = 0; f < 3; f++) { pushEv(0, KeyCode.escape); pushEv(0, KeyCode.escape); frameJs(); }
for (let i = 0; i < 2; i++) { frameJs(); }
