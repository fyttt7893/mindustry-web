/**
 * W27-A3 realistic throttled-rAF harness — presses at 250ms, frames every
 * 500ms (act delta clamped to MAX_FRAME_DELTA=0.1s like webapp.ts L94),
 * i.e. TWO ESC edges drain in one frame, exactly the main-ctrl browser
 * conditions (background tab / software GL).
 *
 * Modes:
 *   js        — webapp.ts order (posts at frame START, gate in scene.act) + JS
 *               hud.ts L1144-1153 gate (no !paused.isShown() term).
 *   jsfix     — same order + the FULL Java Control.java L746-755 gate
 *               (adds !ui.paused.isShown() — the 1:1 fix).
 *   java      — SdlApplication.loop L189-223 order (input.update →
 *               Control gate → scene.act+draw → runnables.run(posts at END)
 *               → input.postUpdate clears the edge) + the full Java gate.
 *               Reference: what vanilla v160.8 does.
 */
import { Core } from '@/game/core';
import { WebInput, KeyCode } from '@/game/arc/input/input';
import { Scene } from '@/game/arc/scene/scene';
import { Dialog, defaultDialogStyle } from '@/game/arc/scene/dialog';
import { Table } from '@/game/arc/scene/table';
import { Time } from '@/game/arc/util/time';

const mode = (process.argv[2] ?? 'js') as 'js' | 'jsfix' | 'java';
const useJavaGate = mode !== 'js';
const javaOrder = mode === 'java';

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
let gateRan = false;
function runGate(): void {
  gateRan = true;
  if (input.keyTap(KeyCode.escape)) {
    if (useJavaGate) {
      // Java Control.java L747-754 (the else-if chain):
      // chatfrag branch omitted (empty in this harness);
      // L749: else if(!ui.paused.isShown() && !scene.hasDialog())
      if (!paused.isShown() && !scene.hasDialog()) {
        paused.show();
      }
    } else {
      // JS hud.ts L1147 (missing the L749 !ui.paused.isShown() term)
      if (!scene.hasDialog()) {
        paused.show();
      }
    }
  }
}
if (!javaOrder) {
  gateTable.update(() => runGate());
  scene.root.addChild(gateTable);
}

function drawPhase(): void {
  for (let i = scene.root.children.length - 1; i >= 0; i--) {
    const child = scene.root.children[i];
    if (!(child instanceof Dialog) || !child.visible) continue;
    if (scene.getKeyboardFocus() == null) {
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

const DT = 0.1; // webapp.ts MAX_FRAME_DELTA clamp (500ms real frame)
function runPosts(): void { const posts = posted.splice(0); for (const run of posts) run(); }
function clearEdge(): void { (input as unknown as { justPressed: Set<KeyCode> }).justPressed.clear(); }

function frameJs(): void {
  // webapp.ts L87-114 order
  Time.update(DT);
  runPosts();               // ← posts BEFORE input.update
  input.update();           // clear edge → drain → dispatch (closeOnBack posts hide)
  // control.update — no ESC gate in the port
  scene.act(DT);
  runGate();               // hud gate lives in scene.act phase
  drawPhase();
}

function frameJava(): void {
  // SdlApplication.loop L189-223 order
  input.update();          // L214: drain → dispatch (closeOnBack posts hide)
  runGate();               // L217: Control.update L746-755 gate
  scene.act(DT);           // L217: UI.update → scene.act
  drawPhase();             // L217: UI.update → scene.draw (Dialog.draw refocus)
  runPosts();              // L219: runnables.run — posted hide executes HERE
  clearEdge();             // L222: input.postUpdate clears the keyTap edge
}

function pushEv(type: number, key: KeyCode | null): void {
  const q = (input as unknown as { queue: { type: number; key: KeyCode | null }[] }).queue;
  q.push({ type, key, character: '', x: 0, y: 0, pointer: 0, button: null, amountX: 0, amountY: 0 });
}

console.log(`mode=${mode} gate=${useJavaGate ? 'Java L746-755' : 'JS hud (no isShown)'} order=${javaOrder ? 'SdlApplication' : 'webapp'}`);
const log: string[] = [];
let pressNo = 0;
// 10 presses at 250ms; a frame every 500ms → presses arrive 2 per frame
for (let frameIdx = 0; frameIdx < 5; frameIdx++) {
  for (let k = 0; k < 2; k++) {
    pressNo++;
    pushEv(0, KeyCode.escape); // keydown arrives between frames
  }
  if (javaOrder) frameJava(); else frameJs();
  log.push(`frame#${frameIdx + 1} after presses #${pressNo - 1},#${pressNo}: isShown=${paused.isShown()} hasDialog=${scene.hasDialog()}`);
  // settle: fade completes within the next frame's act
}
// let the tail settle (posts + fade completion)
for (let i = 0; i < 4; i++) { if (javaOrder) frameJava(); else frameJs(); log.push(`settle#${i}: isShown=${paused.isShown()}`); }

console.log(log.join('\n'));
const openFinal = paused.isShown();
console.log('---');
console.log(`presses=${pressNo} final isShown=${openFinal} → ${openFinal ? 'OPEN' : 'CLOSED'}`);
console.log(openFinal ? 'STUCK OPEN (bug signature)' : 'CLOSED (Java-consistent)');
void gateRan;
void Time;
