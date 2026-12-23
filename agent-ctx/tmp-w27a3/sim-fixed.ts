/**
 * W27-A3 ESC double-trigger offline harness.
 *
 * Reproduces the real runtime with the REAL arc-port classes:
 *  - WebInput (real event queue + keyTap edge semantics)
 *  - Scene (real keyDown dispatch, focus, hasDialog)
 *  - Dialog (real show/hide fade + closeOnBack post)
 *  - frame order copied VERBATIM from webapp.ts frame() L87-114:
 *      graphics.update -> Time.update -> posts -> listener.update
 *      (input.update -> control.update) -> listener.render (scene.act +
 *      hud gate) -> [draw-phase refocus, Dialog.draw L218-232]
 *  - hud gate copied VERBATIM from hud.ts L1139-1153 (the ESC branch).
 *
 * ESC presses are injected between frames (as DOM keydown events would be).
 */
import { Core } from '@/game/core';
import { WebInput, KeyCode } from '@/game/arc/input/input';
import { Scene } from '@/game/arc/scene/scene';
import { Dialog, defaultDialogStyle } from '@/game/arc/scene/dialog';
import { Table } from '@/game/arc/scene/table';
import { Time } from '@/game/arc/util/time';

// ── minimal Core app (webapp.ts post semantics: queue, run at frame start) ──
const posted: (() => void)[] = [];
const app = {
  post(r: () => void): void { posted.push(r); },
};
(Core as unknown as { app: unknown }).app = app;

const input = new WebInput();
const scene = new Scene(null as never, 800, 600);
Core.scene = scene;
(Core as unknown as { input: unknown }).input = input;
input.setProcessor(scene as never);

// The pause dialog: plain arc Dialog + closeOnBack (PausedDialog.addCloseListener
// → BaseDialog.addCloseListener → closeOnBack → Core.app.post(hide)).
const paused = new Dialog('paused', defaultDialogStyle());
paused.closeOnBack();

// helper state standing in for UI.restart/minimapfrag/chatfrag (all off)
const restartShown = false;
const minimapShown = false;
const chatShown = false;

// ── the hud ESC gate (hud.ts L1139-1153, verbatim structure) ──
const gateTable = new Table();
gateTable.update(() => {
  if (input.keyTap(KeyCode.escape) && !restartShown && !minimapShown) {
    if (chatShown) {
      // chatfrag.hide()
    } else if (!paused.isShown() && !scene.hasDialog()) {
      paused.show();
      // state.set(State.paused) — omitted (no game state in the harness)
    }
  }
});
scene.root.addChild(gateTable);

// ── draw phase: Dialog.draw L218-232 focus-refocus block (verbatim logic) ──
function drawPhase(): void {
  for (let i = scene.root.children.length - 1; i >= 0; i--) {
    const child = scene.root.children[i];
    if (!(child instanceof Dialog) || !child.visible) continue;
    if (scene.getKeyboardFocus() == null) {
      // focus the topmost dialog (Dialog.draw L218-232)
      const children = scene.root.children;
      let highestDialog: Dialog | null = null;
      for (let j = children.length - 1; j >= 0; j--) {
        if (children[j] instanceof Dialog) { highestDialog = children[j]; break; }
      }
      scene.setKeyboardFocus(highestDialog == null ? child : highestDialog);
    }
    // only the TOPMOST dialog's draw matters for the refocus; stop here
    break;
  }
}

// ── frame loop: webapp.ts L87-114 order ──
const DT = 1 / 60;
let frameNo = 0;
function frame(): void {
  frameNo++;
  // graphics.update(DT) — noop here; Time.update(DT)
  Time.update(DT);
  // posted runnables execute at the start of the next frame
  const posts = posted.splice(0);
  for (const run of posts) run();
  // listener.update: input.update() then control.update()
  input.update();
  // (control.update has no ESC logic in the port — nothing to call)
  // listener.render: UI.update(scene) → scene.act + scene.draw
  scene.act(DT);
  drawPhase();
}

// ── inject an ESC tap exactly as a DOM keydown between frames ──
function pushEv(type: number, key: KeyCode | null): void {
  const q = (input as unknown as { queue: { type: number; key: KeyCode | null }[] }).queue;
  q.push({ type, key, character: '', x: 0, y: 0, pointer: 0, button: null, amountX: 0, amountY: 0 });
}
function pressEsc(): void { pushEv(0, KeyCode.escape); }  // Ev.KeyDown
function releaseEsc(): void { pushEv(1, KeyCode.escape); } // Ev.KeyUp

// ── run: 10 presses at 250ms (15 frames apart, 60fps) ──
const FRAMES_BETWEEN = 15; // 250ms
const log: string[] = [];
for (let press = 1; press <= 10; press++) {
  pressEsc();
  frame(); // the frame that drains the keydown
  releaseEsc();
  frame(); // the frame that drains the keyup
  const expected = press % 2 === 1 ? 1 : 0; // odd → open, even → closed
  // let the fade settle across the remaining frames of the 250ms gap
  for (let f = 2; f < FRAMES_BETWEEN; f++) frame();
  const open = paused.isShown();
  const hasDialog = scene.hasDialog();
  const ok = (open ? 1 : 0) === expected && (hasDialog ? 1 : 0) === expected;
  log.push(`press#${press}: isShown=${open} hasDialog=${hasDialog} expect=${expected === 1 ? 'OPEN' : 'CLOSED'} ${ok ? 'OK' : '** MISMATCH **'}`);
}

console.log(log.join('\n'));
console.log('---');
const openFinal = paused.isShown();
console.log(`final after 10 presses: isShown=${openFinal} (Java-consistent expectation: CLOSED=false)`);
if (openFinal) console.log('BUG REPRODUCED: menu stuck OPEN after even presses');
else console.log('no repro at 250ms/60fps — narrower windows to try');
