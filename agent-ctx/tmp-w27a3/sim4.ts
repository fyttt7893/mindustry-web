/**
 * W27-A3 final harness (fixed gate phase: the hud gate must run INSIDE
 * scene.act, BEFORE the pause dialog's own act/fade — root-child order
 * [gateTable, dialog] mirrors the real HUD fragment vs. appended dialog).
 *
 * Conditions: presses at 250ms, rAF frames every 500ms (throttled/background
 * tab — the main-ctrl browser reality), act delta clamped to 0.1s
 * (webapp.ts L94 MAX_FRAME_DELTA). Two ESC edges drain per frame.
 *
 *   js     — webapp.ts order + JS hud.ts L1144-1153 gate (no isShown term)
 *   jsfix  — webapp.ts order + FULL Java Control.java L746-755 gate
 *   java   — SdlApplication.loop L189-223 order + full Java gate (reference)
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
if (!javaOrder) {
  gateTable.update(() => {
    if (input.keyTap(KeyCode.escape)) {
      if (useJavaGate) {
        // Java Control.java L749: else if(!ui.paused.isShown() && !scene.hasDialog())
        if (!paused.isShown() && !scene.hasDialog()) paused.show();
      } else {
        // JS hud.ts L1147: else if (!(Core.scene?.hasDialog() ?? false))
        if (!scene.hasDialog()) paused.show();
      }
    }
  });
  scene.root.addChild(gateTable); // FIRST root child → gate runs before dialog.act
}

function drawPhase(): void {
  for (let i = scene.root.children.length - 1; i >= 0; i--) {
    const child = scene.root.children[i];
    if (!(child instanceof Dialog) || !child.visible) continue;
    if (scene.getKeyboardFocus() == null) {
      const children = scene.root.children;
      let hi: Dialog | null = null;
      for (let j = children.length - 1; j >= 0; j--) {
        if (children[j] instanceof Dialog) { hi = children[j]; break; }
      }
      scene.setKeyboardFocus(hi == null ? child : hi);
    }
    break;
  }
}

const DT = 0.1;
function runPosts(): void { const posts = posted.splice(0); for (const run of posts) run(); }
function clearEdge(): void { (input as unknown as { justPressed: Set<KeyCode> }).justPressed.clear(); }

function frameJs(): void {
  Time.update(DT);
  runPosts();             // webapp.ts L100-108: posts BEFORE listener.update
  input.update();          // L110 → input.update(): clear edge → drain → dispatch
  scene.act(DT);           // L111 render → UI.update → scene.act (gate inside)
  drawPhase();             // scene.draw → Dialog.draw refocus
}

function frameJava(): void {
  input.update();          // SdlApplication L214
  // L217 Control.update — the L746-755 gate:
  if (input.keyTap(KeyCode.escape)) {
    if (!paused.isShown() && !scene.hasDialog()) paused.show();
  }
  scene.act(DT);           // L217 UI.update → scene.act
  drawPhase();             // L217 UI.update → scene.draw
  runPosts();              // L219 runnables.run — posted hide HERE (frame end)
  clearEdge();             // L222 input.postUpdate — keyTap edge cleared
}

function pushEv(type: number, key: KeyCode | null): void {
  const q = (input as unknown as { queue: { type: number; key: KeyCode | null }[] }).queue;
  q.push({ type, key, character: '', x: 0, y: 0, pointer: 0, button: null, amountX: 0, amountY: 0 });
}

console.log(`mode=${mode} gate=${useJavaGate ? 'Java L746-755 FULL' : 'JS hud (no isShown)'} order=${javaOrder ? 'SdlApplication' : 'webapp'}`);
const log: string[] = [];
let pressNo = 0;
for (let frameIdx = 0; frameIdx < 5; frameIdx++) {
  for (let k = 0; k < 2; k++) { pressNo++; pushEv(0, KeyCode.escape); }
  if (javaOrder) frameJava(); else frameJs();
  log.push(`frame#${frameIdx + 1} (presses #${pressNo - 1},#${pressNo} drained): isShown=${paused.isShown()} hasDialog=${scene.hasDialog()}`);
}
for (let i = 0; i < 3; i++) { if (javaOrder) frameJava(); else frameJs(); }

const openFinal = paused.isShown();
console.log(log.join('\n'));
console.log(`--- final after ${pressNo} presses: isShown=${openFinal} → ${openFinal ? 'OPEN (STUCK — bug signature)' : 'CLOSED (Java-consistent)'}`);
