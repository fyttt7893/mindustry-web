/**
 * mouseinfo.ts — port of MindustryX "mouse info" (cursor coordinates label).
 *
 * Java source: TinyLake/MindustryX `src/mindustryX/features/RenderExt.java`
 *   L70 `CheckPref("gameUI.mouseInfo")` + L333-342 `drawMouseInfo()`:
 *   every frame, at the cursor's WORLD position, draw
 *   `VarsX.bundle.coordinateDistance(tileX, tileY, dst(player, pos)/tilesize)`
 *   — the cursor's tile coordinates and its distance from the player in
 *   tiles — at Layer.overlayUI via FuncX.drawText.
 *
 * The upstream default is OFF; this port ships it ON (the whole mod layer is
 * opt-in via ?mdtx=true, and the toolbar has the toggle).
 */
import { Core } from '@/game/core';
import { Color } from '@/game/arc/graphics/color';
import { Draw } from '@/game/arc/graphics/batch';
import { Vec2 } from '@/game/arc/util/math';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { drawWorldText, overlayZ } from './drawtext';
import { mdt } from './mdtx-bundle';
import { mouseInfoPref } from './settings';

const tmpVec = new Vec2();
const MOUSE_INFO_COLOR = new Color().setHex('#dddddd');

/** Cursor position in world units (Core.input.mouseWorld equivalent). */
export function mouseWorld(out: Vec2 = tmpVec): Vec2 {
  const input = Core.input;
  const graphics = Core.graphics;
  if (input === null || graphics === null) {
    out.set(0, 0);
    return out;
  }
  // CSS-px input coords → world (inputhandler.mouseWorldAt's conversion:
  // viewport = the canvas CSS size, y flipped inside screenToWorld)
  const app = Core.app as unknown as { canvas?: HTMLCanvasElement | null } | null;
  const canvas = app?.canvas ?? null;
  const cssW = canvas !== null && canvas.clientWidth > 0 ? canvas.clientWidth : graphics.width;
  const cssH = canvas !== null && canvas.clientHeight > 0 ? canvas.clientHeight : graphics.height;
  const w = renderer.screenToWorld(input.mouseX, input.mouseY, cssW, cssH);
  out.set(w.x, w.y);
  return out;
}

/** RenderExt.drawMouseInfo L333-342. */
function drawMouseInfo(): void {
  // the port's Player.unit is a field (Java player.unit())
  const unit = Vars.player.unit as { x: number; y: number } | null;
  if (unit == null) return;
  const pos = mouseWorld();
  const tilesize = Vars.tilesize;
  // bundle.coordinateDistance: "({0},{1}) 距离:{2}"
  const text = mdt('mdtx.mouse.info',
    Math.trunc(pos.x / tilesize),
    Math.trunc(pos.y / tilesize),
    Math.trunc(Math.hypot(unit.x - pos.x, unit.y - pos.y) / tilesize));
  Draw.z(overlayZ);
  drawWorldText(text, pos.x, pos.y + 4, 0.5, MOUSE_INFO_COLOR);
  Draw.reset();
}

/** RenderExt.init wiring (Events.run(Trigger.draw, RenderExt::draw) subset). */
export function initMouseInfo(): void {
  renderer.drawOverlays.push(() => {
    if (!mouseInfoPref.get() || state.isMenu || state.isEditor) return;
    drawMouseInfo();
  });
}
