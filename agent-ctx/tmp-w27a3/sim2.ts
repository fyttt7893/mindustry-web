/**
 * W27-A3 collision harness — the frame where a posted hide coincides with a
 * NEW ESC edge drained later in the same frame (low-fps / throttled-rAF
 * browser reality), i.e. press interval ≈ frame interval.
 *
 * Modes:
 *   collide   — presses every 2 frames (33ms): press#2's posted hide runs at
 *               frame F+1 start; press#3's edge is drained at F+1 too (after
 *               the posts) → the hud gate reads hasDialog()==false (focus
 *               nulled by hide, dialog still fading in-scene).
 *   collidefix— same, but the gate uses the FULL Java Control.java L749 form
 *               (adds !ui.paused.isShown()).
 *   burst     — 10 ESC keydowns queued in ONE frame (rAF fully throttled).
 */
import { Core } from '@/game/core';
import { WebInput, KeyCode } from '@/game/arc/input/input';
import { Scene } from '@/game/arc/scene/scene';
import { Dialog, defaultDialogStyle } from '@/game/arc/scene/dialog';
import { Table } from '@/game/arc/scene/table';
import { Time } from '@/game/arc/util/time';

const mode = (process.argv[2] ?? 'collide') as 'collide' | 'collidefix' | 'burst';
const useJavaGate = mode === 'collidefix';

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
    // hud.ts L1144-1153 (port form) vs Control.java L746-755 (Java form):
    // the ONLY difference is the L749 !ui.paused.isShown() term.
    if (useJavaGate) {
      // Java Control.java L749: else if(!ui.paused.isShown() && !scene.hasDialog())
      if (!paused.isShown() && !scene.hasDialog()) {
        paused.show();
      }
    } else {
      // JS hud.ts L1147: else if (!(Core.scene?.hasDialog() ?? false))
      if (!scene.hasDialog()) {
        paused.show();
      }
    }
  }
});
scene.root.addChild(gateTable);

function drawPhase(): void {
  for (let i = scene.root.children.length - 1; i >= 0; i--) {
    const child = scene.root.children[i];
    if (!(child instanceof Dialog) || !child.visible) continue;
    if (scene.getKeyboardFocus() == null) {
      // Dialog.draw L218-232 refocus block
      const children = scene.root.children;
      let highestDialog: Dialog | null = null;
      for (let j = children.length - 1; j >= 0; j--) {
        if (children[j] instanceof Dialog) { highestDialog = children[j]; break; }
      }
      scene.setKeyboardFocus(highestDialog == null ? child : highestDialog);
    }
    break;
  }
}

const DT = 1 / 60;
function frame(): void {
  Time.update(DT);
  const posts = posted.splice(0);
  for (const run of posts) run();
  input.update();
  scene.act(DT);
  drawPhase();
}

function pushEv(type: number, key: KeyCode | null): void {
  const q = (input as unknown as { queue: { type: number; key: KeyCode | null }[] }).queue;
  q.push({ type, key, character: '', x: 0, y: 0, pointer: 0, button: null, amountX: 0, amountY: 0 });
}

console.log(`mode=${mode} (gate=${useJavaGate ? 'Java L746-755 FULL' : 'JS hud L1144-1153 (no isShown)'})`);
const log: string[] = [];

if (mode === 'burst') {
  // 10 keydowns queued before ONE frame (rAF fully throttled / background tab)
  for (let i = 0; i < 10; i++) pushEv(0, KeyCode.escape);
  frame();
  log.push(`after 1 frame draining 10 ESC edges: isShown=${paused.isShown()}`);
  for (let f = 0; f < 30; f++) frame();
  log.push(`after settle: isShown=${paused.isShown()} hasDialog=${scene.hasDialog()}`);
} else {
  // presses every 2 frames — press#2's posted hide runs at the frame where
  // press#3's edge is also drained (frame collision)
  for (let press = 1; press <= 10; press++) {
    pushEv(0, KeyCode.escape);
    frame();
    pushEv(1, KeyCode.escape);
    frame();
    const expected = press % 2 === 1;
    const open = paused.isShown();
    log.push(`press#${press}: isShown=${open} expect=${expected ? 'OPEN' : 'CLOSED'} ${open === expected ? 'OK' : '** MISMATCH **'}`);
  }
}
console.log(log.join('\n'));
const openFinal = paused.isShown();
console.log(`final: isShown=${openFinal}`);
if (mode !== 'burst') {
  const fail = log.some(l => l.includes('MISMATCH'));
  console.log(fail
    ? (openFinal ? 'RESULT: STUCK OPEN — bug reproduced' : 'RESULT: state diverged from alternation')
    : 'RESULT: perfect alternation (Java-consistent)');
}
