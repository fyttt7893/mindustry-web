/**
 * payloadhint.ts — port of mindustryX/features/draw/PayloadDropHint.java
 * (upstream setting: RenderExt.java L61 `entityRender.payloadPreview`, read
 * at RenderExt.draw L172 `if(payloadPreview.get()) PayloadDropHint.draw(player)`).
 *
 * Upstream draw(Player) halves (PayloadDropHint.java L21-66):
 *  - dropHint (L30-47): a Payloadc player unit carrying payloads → the drop
 *    ghost at the tile under it (payload acceptor / valid place position,
 *    red on invalid).
 *  - pickHint (L48-65): the nearest pickable ground unit → ghost; else the
 *    building under the player: its payload content ghost (only for
 *    NON-interactable builds — L56 `if(build == null || build.interactable
 *    (unit.team)) return;`, i.e. foreign-team payload intel), or the
 *    pickup-able building itself.
 * Both draw through the private helper (L68-83): accent/red at
 * 0.6*Lod.alpha1, block fullIcon at size*tilesize + `Lines.square(size*0.9,
 * 20°)`, unit fullIcon rotated + `Lines.square(hitSize, 20°)`, all at
 * `Draw.z(Layer.flyingUnit + 0.1f)` (L28).
 *
 * PORT ADAPTATION (the honest deviations, all forced by missing upstream
 * dependencies — payloads.ts header "unit-side carry system (PayloadComp …)
 * NOT ported"; W23-F matrix):
 *  - upstream's first line (`player.unit() instanceof Payloadc … : null`)
 *    can never pass in this port — no unit carries payloads, so the dropHint
 *    half and the pickHint UNIT-target / block-pickup branches (they all
 *    predicate on unit payload capability: `unit.canPickup(u)`,
 *    `unit.canPickupPayload(payload)`, `unit.canPickup(build)`) cannot be
 *    evaluated. Dropped, not faked.
 *  - What IS real here: payload buildings carrying payloads
 *    (PayloadBlockBuild family — payload-conveyor/router/source/void/
 *    deconstructor, reconstructor & unit-factory production payloads, all
 *    with getPayload()). This port keeps the pickHint BUILDING-payload
 *    branch verbatim: the player unit standing on a foreign-team
 *    (non-interactable, upstream L56) payload building sees its payload
 *    content ghost above it — the "载荷拾起预览" preview on the building side.
 *
 * Wiring (RenderExt.draw L172 — Trigger.draw neighborhood): registered as a
 * renderer.drawOverlays callback (drawtext/mouseinfo precedent). Registration
 * order — mdtx callbacks at boot, the input handler's overlay callback at
 * first world load — keeps this hint UNDER the z=120 plan ghosts, matching
 * Java's sorted 115.1 position (Layer.flyingUnit + 0.1).
 */
import { Core } from '@/game/core';
import { Color } from '@/game/arc/graphics/color';
import { Draw, Lines } from '@/game/arc/graphics/batch';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { ContentType } from '@/game/mindustry/core/content';
import type { UnlockableContent } from '@/game/mindustry/core/content';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { Layer } from '@/game/mindustry/graphics/layer';
import { Lod } from '@/game/mindustry/graphics/drawf';
import { Pal } from '@/game/mindustry/entities/effects';
import { payloadPreviewPref } from './settings';

/** Player-unit view (Unit fields read here). */
interface PlayerUnitView {
  x: number;
  y: number;
  dead: boolean;
  tileOn(): { build: PayloadBuildView | null } | null;
}

/** Structural view of a payload-carrying building (payloads.ts
 * PayloadBlockBuild.getPayload + Building.x/y/interactable). */
interface PayloadBuildView {
  x: number;
  y: number;
  interactable(team: unknown): boolean;
  getPayload?(): PayloadView | null;
}

/** Structural view of a payload (payloads.ts Payload subset). */
interface PayloadView {
  content(): UnlockableContent;
  rotation(): number;
  /** BuildPayload.build.rotation (0..3) — present on block payloads. */
  build?: { rotation: number };
}

function playerUnit(): PlayerUnitView | null {
  const unit = Vars.player.unit as PlayerUnitView | null;
  if (unit == null || unit.dead) return null;
  return unit;
}

/**
 * PayloadDropHint.draw L72-83 — the shared ghost helper: accent (red when
 * invalid) at 0.6*Lod.alpha1, the content's fullIcon (block: size*tilesize
 * explicit square; unit: region size, rotated about center) and a rotated
 * square frame (`Lines.square(x, y, r, 20)`).
 */
function drawHint(x: number, y: number, type: UnlockableContent, rotation: number, valid: boolean): void {
  Draw.color(valid ? Pal.accent : Color.red, 0.6 * Lod.alpha1);
  const atlas = Core.atlas;
  if (atlas !== null) {
    const region = atlas.opt(type.icon());
    if (region != null) {
      if (type.contentType === ContentType.block) {
        // `float size = block.size * Vars.tilesize` (L75) — undefined guard
        // (tsc strict): block.size always present in practice, 1 = safe floor.
        const size = ((type as unknown as { size?: number }).size ?? 1) * Vars.tilesize;
        Draw.rect(region, x, y, size, size, rotation);
        // Lines.square(x, y, size * 0.9f, 20) — the rotated-square overload.
        Lines.squareRot(x, y, size * 0.9, 20);
      } else {
        // unit branch (L79-80): Draw.rect(type.fullIcon, x, y, rotation) —
        // the arc 4-arg region,x,y,rotation overload (region size, rotated
        // about its center); frame radius = unit.hitSize.
        Draw.rect(region, x, y, rotation);
        const hitSize = (type as unknown as { hitSize?: number }).hitSize;
        if (typeof hitSize === 'number') {
          Lines.squareRot(x, y, hitSize, 20);
        }
      }
    }
  }
  Draw.color();
}

/**
 * PayloadDropHint.draw(player) — the port's pickHint building-payload branch
 * (L55-61): `Building build = on.build; if(build == null || build.
 * interactable(unit.team)) return; Payload payload = build.getPayload();
 * if(payload != null ...) draw(payload, payload.content(), …)`.
 * `unit.canPickupPayload(payload)` (PayloadComp) does not exist here — the
 * payload != null check alone gates (documented deviation).
 */
function drawPayloadHint(): void {
  if (!payloadPreviewPref.get() || state.isMenu || state.isEditor) return;
  const unit = playerUnit();
  if (unit == null) return;
  if (!Lod.l1) return; // upstream L24: `if(!Lod.l1) return;`
  const on = unit.tileOn();
  if (on == null) return;

  // upstream L28: Draw.z(Layer.flyingUnit + 0.1f) — above all flying units,
  // under the z=120 overlay ghosts (the drawOverlays array order keeps the
  // input handler's ghost callback after this one).
  Draw.z(Layer.flyingUnit + 0.1);

  const build = on.build;
  if (build == null || build.interactable(Vars.player.team)) return;
  const getPayload = build.getPayload;
  const payload = typeof getPayload === 'function' ? getPayload.call(build) : null;
  if (payload != null) {
    // upstream L59: draw(payload, payload.content(), payload instanceof
    // BuildPayload b ? b.build.rotation * 90 : payload.rotation())
    const rotation = payload.build != null
      ? payload.build.rotation * 90
      : payload.rotation();
    drawHint(build.x, build.y, payload.content(), rotation, true);
  }

  // upstream L62-64 (the pickup-able building itself): `build.block.
  // buildVisibility != hidden && build.canPickup() && unit.canPickup(build)`
  // — the latter is a PayloadComp capability that does not exist in this
  // port; dropped instead of faked (header deviations).

  Draw.color();
}

/** Hooks init — RenderExt.draw L172 wiring (`PayloadDropHint.draw(player)`). */
export function initPayloadHint(): void {
  renderer.drawOverlays.push(() => drawPayloadHint());
}
