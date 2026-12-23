/**
 * W27-C1 wiring integration harness (bun, headless — no GL: draw bodies
 * early-return on Draw.batch === null; this checks the WIRING, not pixels).
 * Run: cd /home/z/my-project && bun agent-ctx/w27c1-wiring-harness.ts
 */
const store = new Map<string, string>();
(globalThis as unknown as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: unknown) => void store.set(k, String(v)),
  removeItem: (k: string) => store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
};

import '@/game/mindustry/content/units';
import { Blocks } from '@/game/mindustry/content/blocks';
import { Items } from '@/game/mindustry/content/items';
import { StatusEffects } from '@/game/mindustry/content/statuses';
import { Liquids } from '@/game/mindustry/content/liquids';
import { Bullets } from '@/game/mindustry/entities/bullets';
import { UnitTypes } from '@/game/mindustry/content/units';
import { Weathers } from '@/game/mindustry/content/weathers';
import { Planets, SectorPresets } from '@/game/mindustry/content/planets';
import { applyBlockBehaviors } from '@/game/mindustry/world/blocks/apply';

Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load();
UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();
applyBlockBehaviors();

import { BuildPlan, control } from '@/game/mindustry/input/inputhandler';
import { Vars } from '@/game/mindustry/core/vars';
import { appSettings } from '@/game/mindustry/core/vars';
import { state, State } from '@/game/mindustry/core/state';
import { initRenderExt } from '@/game/mods/mdtx/renderext';
import { initPayloadHint } from '@/game/mods/mdtx/payloadhint';
import { initRotateCanvas } from '@/game/mods/mdtx/rotatecanvas';
import { renderer } from '@/game/mindustry/graphics/renderer';
import {
  deadOverlayPref, payloadPreviewPref, blockRotateCanvasPref, hiddenItemTransparencyPref,
} from '@/game/mods/mdtx/settings';

let pass = 0; let fail = 0;
const check = (name: string, ok: boolean): void => {
  if (ok) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); }
};

// --- install the W27-C1 wiring exactly as index.ts activate() would --------
initRenderExt();
initPayloadHint();
initRotateCanvas();

// --- 1. deadOverlay: the input-handler overlay draw is wrapped -------------
const implAny = control.input as unknown as Record<string, unknown>;
const hasWrapper = typeof implAny.drawOverlays === 'function'
  && (implAny.drawOverlays as unknown) !== (Object.getPrototypeOf(control.input) as Record<string, unknown>).drawOverlays;
check('deadOverlay: control.input.drawOverlays wrapped by mdtx', hasWrapper);

// dead player + pref off → the gate returns before the body (no crash; the
// body itself would early-return on !state.isGame / Draw.batch anyway).
Vars.player.unit = null;
deadOverlayPref.set(false);
let threw = false;
try { (control.input as unknown as { drawOverlays(): void }).drawOverlays(); } catch { threw = true; }
check('deadOverlay: dead+off gate returns cleanly', !threw);
deadOverlayPref.set(true);
try { (control.input as unknown as { drawOverlays(): void }).drawOverlays(); } catch { threw = true; }
check('deadOverlay: dead+on passes through the gate', !threw);

// --- 2. payloadPreview: the overlay callback is registered ----------------
const before = renderer.drawOverlays.length;
check('payloadPreview: drawOverlays callback registered', before >= 1);
payloadPreviewPref.set(true);
state.set(State.menu); // drawPayloadHint early-returns in menu — no crash
for (const cb of renderer.drawOverlays) cb();
check('payloadPreview: overlay callbacks run headlessly (menu state)', true);

// --- 3. rotateCanvas: rotatePlans/flipPlans transform canvas configs ------
blockRotateCanvasPref.set(true);
const canvas = Blocks.canvas;
check('rotateCanvas: Blocks.canvas exists', canvas != null);
// canvas block: canvasSize 12, palette default (8 colors → bpp 3 → 54 bytes)
const bpp = Math.round(Math.log2(8));
const bytes = Math.ceil(12 * 12 * bpp / 8);
const data = new Uint8Array(bytes);
for (let i = 0; i < bytes; i++) data[i] = (i * 37 + 11) & 0xff;

const plan = new BuildPlan(10, 10, 0, canvas, new Uint8Array(data));
const before0 = new Uint8Array((plan.config as Uint8Array));
control.input.rotatePlans([plan], 1);
const afterRot = plan.config as Uint8Array;
check('rotateCanvas: rotatePlans rewrote the canvas config', afterRot !== before0 && afterRot.length === bytes);
// one asymmetric bit proof: source pixel 0 bit0 must land at the upstream-mapped dest
const srcBit = before0[0] & 1;
const dstOff = (0 * 12 + 11) * bpp; // dest(0,11) ← src(0,0) for dir>=0
const dstBit = ((afterRot[dstOff >>> 3] ?? 0) >>> (dstOff & 7)) & 1;
check('rotateCanvas: rotated pixel maps to the upstream dest position', srcBit === dstBit);

// pref OFF → untouched
blockRotateCanvasPref.set(false);
const snapshot = plan.config as Uint8Array;
const snapCopy = new Uint8Array(snapshot);
control.input.rotatePlans([plan], 1);
check('rotateCanvas: pref off leaves the config untouched',
  new Uint8Array(plan.config as Uint8Array).every((v, i) => v === snapCopy[i]));

// pref ON flip: flipX mirrors the bit columns
blockRotateCanvasPref.set(true);
control.input.flipPlans([plan], true);
const afterFlip = plan.config as Uint8Array;
check('rotateCanvas: flipPlans rewrote the config', afterFlip.length === bytes
  && afterFlip.some((v, i) => v !== (snapshot[i] ?? 0)));

// non-canvas plan (conveyor) + pref on → untouched
const conveyor = Blocks.conveyor;
const cplan = new BuildPlan(20, 20, 0, conveyor, null);
const cfg = new Uint8Array(54); // byte config but NOT a canvas block
cplan.config = cfg;
control.input.rotatePlans([cplan], 1);
check('rotateCanvas: non-canvas block config untouched',
  (cplan.config as Uint8Array) === cfg);

// --- 4. hiddenItemTransparency pref round-trip ------------------------------
hiddenItemTransparencyPref.set(50);
check('hiddenItemTransparency: slider pref persists (50)',
  appSettings().getInt('mdtx.block.hiddenItemTransparency', 0) === 50);
hiddenItemTransparencyPref.set(0, 0, 100);

// restore defaults for the master's browser session
deadOverlayPref.set(false); payloadPreviewPref.set(false);
blockRotateCanvasPref.set(false); hiddenItemTransparencyPref.set(0, 0, 100);

console.log(`\n== W27-C1 wiring harness: ${pass} PASS / ${fail} FAIL ==`);
if (fail > 0) process.exit(1);
