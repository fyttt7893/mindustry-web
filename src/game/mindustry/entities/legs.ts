/**
 * legs.ts — LegsComp + MechComp runtime and UnitType.drawLegs/drawMech.
 *
 * Port of the legged-unit system (spider legs with inverse kinematics) and
 * the mech walk animation (two strutting legs + base rotation), which Java
 * defines as entity components merged into the generated Unit class.
 *
 * SOURCES (Java v159.7):
 *  - mindustry/entities/comp/LegsComp.java (whole file, 261 LOC) — leg state
 *    (legs, totalLength, moveSpace, baseRotation, lastDeepFloor,
 *    curMoveOffset), resetLegs, update (the per-frame IK walk), legOffset /
 *    legAngle / defaultLegAngle, solidity @Replace (legsSolid), drownFloor
 *    @Replace, destroy (leg explode effects, @MethodPriority(-1)).
 *  - mindustry/entities/comp/MechComp.java (whole file, 115 LOC) — baseRotation
 *    (@SyncField), walkTime/walkExtension/walked, update (walk animation +
 *    step effects), drownFloor @Replace (d8 deep check), rotateMove @Replace,
 *    moveAt/approach walked marking (the port reuses the physics.ts walked
 *    flag set from Unit.moveAt/approach — W10-C3 hooks).
 *  - mindustry/entities/Leg.java (whole file) — the Leg data class.
 *  - mindustry/graphics/InverseKinematics.java (whole file) — 2-segment IK
 *    solver used for leg joints.
 *  - mindustry/type/UnitType.java drawLegs L1823-1898, drawMech L1937-1976,
 *    mech sway L1499-1509 (exported for the renderer wave), applyColor
 *    L1998-2006, shadowTX/TY L44.
 *  - mindustry/entities/EntityCollisions.java L133-136 legsSolid.
 *  - mindustry/content/UnitTypes.java L34-45 — the @EntityDef component
 *    groups: Mechc = mace, dagger, crawler, fortress, scepter, reign, vela,
 *    nova, pulsar, quasar; Legsc = corvus, atrax, merui, cleroi, anthicus,
 *    tecta, collaris, spiroct, arkyid, toxipid.
 *
 * COMPONENT MAPPING (same pattern as entities/physics.ts TankComp/CrawlComp):
 * per-unit transient state lives in WeakMaps keyed by the Unit; `entityComponents`
 * markers on UnitType play the role of Java's `instanceof Legsc/Mechc`.
 *
 * DEVIATIONS (documented):
 *  - DRAW PASS: Java draws legs inside UnitType.draw at z-0.02 per unit
 *    (interleaved with bodies by the globally z-sorted batch). This port draws
 *    them in a PRE-PASS (renderer.ts calls drawGroundLegsPass() after
 *    unitrenderer.drawUnder(), before drawGround()): all legs under all
 *    bodies. For every vanilla unit this is pixel-identical: legs sit at
 *    groundLayer + hitSize/4000 - 0.02 and bodies at +hitSize/4000, and no
 *    two ground units' hitSizes differ by more than 80px (the threshold for
 *    cross-unit interleaving). The exact per-unit interleave for unitrenderer
 *    is in the W17-R3 report (CROSS-TASK REQUEST, A6).
 *  - Mech BODY sway (UnitType.java L1503-1509 — unit.trns() before the body
 *    draw, restored after) is exported as mechSwayOffset() but NOT applied to
 *    the body: the body draw lives in graphics/unitrenderer.ts (A6-owned).
 *    Without it mechs bob by 0px instead of ±mechSideSway/frontSway px.
 *  - Region fields: Java UnitType.load resolves leg/joint/foot/base regions
 *    once; here they resolve lazily from Core.atlas on first draw. The
 *    extracted sprites.aatls lacks some regions (vela-*, mace-base,
 *    nova-base, scepter-leg, reign-leg, crawler-base, atrax-leg, arkyid-joint
 *    /-base, merui-leg, tecta-leg …) — every draw is null-gated like Java's
 *    region.found() checks, so missing art degrades exactly like a missing
 *    sprite, never crashes.
 *  - MechComp.update `walked || net.client() || isRemote()`: no MP in this
 *    port — walked alone (same singleplayer behavior).
 *  - Java LegsComp.destroy spawns Damage.dynamicExplosion per leg joint; the
 *    port passes the same arguments through the ported Damage.dynamicExplosion
 *    (damage.ts) and Fx.legDestroy (already ported, effects.ts L4294, waiting
 *    for exactly the data payload this file produces).
 */
import { Vec2, Mathf } from '../../arc/util/math';
import { Time } from '../../arc/util/time';
import { Draw, Lines } from '../../arc/graphics/batch';
import { Color } from '../../arc/graphics/color';
import { Core } from '../../core';
import { world } from '../world/world';
import { Vars } from '../core/vars';
import { state } from '../core/state';
import { Groups, Angles2 } from './groups';
import { Damage } from './damage';
import { Effect, Fx, Drawf, Pal } from './effects';
import type { Effect as EffectT } from './effects';
import { playSound, runEffect } from '../world/blocks/behavior-bridge';
import { consumeUnitWalked, deconstructFinish } from './physics';
import { Layer } from '../graphics/layer';
import type { AtlasRegion } from '../../arc/graphics/region';
import type { FloorBlock, Tile } from '../world/tile';
import { airBlock } from '../world/tile';
import type { UnitType } from '../content/units';
import type { Unit } from './unit';

// ---------------------------------------------------------------------------
// InverseKinematics (Java: mindustry/graphics/InverseKinematics.java)
// ---------------------------------------------------------------------------

/** Java static temps (InverseKinematics.java L7-8) — same single-thread use. */
const ikMat1 = [new Vec2(), new Vec2()];
const ikMat2 = [new Vec2(), new Vec2()];
const ikTemp = new Vec2(), ikAt1 = new Vec2();

function vd(a: Vec2, b: Vec2): number { return a.x * b.x + a.y * b.y; }

/**
 * 2-segment IK: position of the joint between (0,0) and `end` such that
 * (0,0)→result == lengthA and result→end == lengthB. `side` picks which of
 * the two solutions via a rotated attractor.
 * Java: InverseKinematics.java L10-13 (side overload) → L28-40 (core solve).
 * Returns whether IK succeeded (dist > 0 && dist < lengthA).
 */
export function solveIk(lengthA: number, lengthB: number, end: Vec2, side: boolean, result: Vec2): boolean {
  // Java L11: at1.set(end).rotate(side ? 1 : -1).setLength(lengthA + lengthB).add(end.x/2, end.y/2)
  ikAt1.setv(end).rotate(side ? 1 : -1);
  const al = ikAt1.len();
  if (al !== 0) { const s = (lengthA + lengthB) / al; ikAt1.x *= s; ikAt1.y *= s; }
  ikAt1.add(end.x / 2, end.y / 2);
  return solveIkAttracted(lengthA, lengthB, end, ikAt1, result);
}

/** Java: InverseKinematics.java L28-40. */
function solveIkAttracted(lengthA: number, lengthB: number, end: Vec2, attractor: Vec2, result: Vec2): boolean {
  const axis = ikMat2[0].setv(end).nor();
  // Java L30: mat2[1].set(attractor).sub(temp2.set(axis).scl(attractor.dot(axis))).nor()
  const d = vd(attractor, axis);
  ikMat2[1].set(attractor.x - axis.x * d, attractor.y - axis.y * d).nor();
  ikMat1[0].set(ikMat2[0].x, ikMat2[1].x);
  ikMat1[1].set(ikMat2[0].y, ikMat2[1].y);
  result.set(vd(ikMat2[0], end), vd(ikMat2[1], end));
  const len = result.len();
  // Java L35: dist = max(0, min(lengthA, (len + (lenA²-lenB²)/len)/2))
  const dist = Math.max(0, Math.min(lengthA, (len + (lengthA * lengthA - lengthB * lengthB) / len) / 2));
  const src = ikTemp.set(dist, Mathf.sqrt(lengthA * lengthA - dist * dist));
  result.set(vd(ikMat1[0], src), vd(ikMat1[1], src));
  return dist > 0 && dist < lengthA;
}

// ---------------------------------------------------------------------------
// Leg (Java: mindustry/entities/Leg.java)
// ---------------------------------------------------------------------------

/** Java Leg.java L5-10 — joint (knee) + base (foot) positions + anim state. */
export class Leg {
  joint = new Vec2();
  base = new Vec2();
  group = 0;
  moving = false;
  stage = 0;
}

// ---------------------------------------------------------------------------
// arc Vec2 helpers this file needs (arc/math/geom/Vec2.java)
// ---------------------------------------------------------------------------

/** arc Vec2.clampLength L263-271. */
function vClampLength(v: Vec2, min: number, max: number): void {
  const l2 = v.len2();
  if (l2 >= max * max) vLimit(v, max);
  else if (l2 <= min * min) vSetLength(v, min);
}

/** arc Vec2.limit → limit2 L274-285. */
function vLimit(v: Vec2, limit: number): void {
  const l2 = v.len2();
  if (l2 > limit * limit) { const s = limit / Math.sqrt(l2); v.x *= s; v.y *= s; }
}

/** arc Vec2.setLength → setLength2 (0-vector / equal-length no-op). */
function vSetLength(v: Vec2, len: number): void {
  const l2 = v.len2();
  if (l2 === 0 || l2 === len * len) return;
  const s = len / Math.sqrt(l2);
  v.x *= s; v.y *= s;
}

/** arc Vec2.lerpDelta L547-552 — progress × Time.delta, clamped. */
function vLerpDelta(v: Vec2, tx: number, ty: number, alpha: number): void {
  const a = Mathf.clamp(alpha * Time.delta);
  const inv = 1 - a;
  v.x = v.x * inv + tx * a;
  v.y = v.y * inv + ty * a;
}

/** arc Vec2.lerp (plain, not delta-scaled). */
function vLerp(v: Vec2, tx: number, ty: number, t: number): void {
  const inv = 1 - t;
  v.x = v.x * inv + tx * t;
  v.y = v.y * inv + ty * t;
}

/** arc Vec2.trns (L40-46) — set(x, y).rotate(angle). */
function vTrns(v: Vec2, angle: number, x: number, y: number): Vec2 {
  return v.set(x, y).rotate(angle);
}

/** arc Mathf.slerp (Mathf.java L455-458) — smallest-delta angle lerp, [0,360). */
export function slerp(from: number, to: number, progress: number): number {
  const delta = ((to - from + 360 + 180) % 360) - 180;
  return (from + delta * progress + 360) % 360;
}

// ---------------------------------------------------------------------------
// Component identity + per-unit state (WeakMaps, physics.ts pattern)
// ---------------------------------------------------------------------------

/** Java `unit instanceof Legsc` (UnitTypes.java @EntityDef groups). */
export function isLegsUnit(type: UnitType): boolean {
  return type.entityComponents.includes('Legsc');
}

/** Java `unit instanceof Mechc`. */
export function isMechUnit(type: UnitType): boolean {
  return type.entityComponents.includes('Mechc');
}

/** LegsComp transients (LegsComp.java L31-36). */
interface LegsState {
  legs: Leg[];
  totalLength: number;
  moveSpace: number;
  baseRotation: number;
  lastDeepFloor: FloorBlock | null;
  curMoveOffset: Vec2;
}

/** MechComp transients (MechComp.java L19-21) + UnitComp.lastDrownFloor. */
interface MechState {
  baseRotation: number;
  walkTime: number;
  walkExtension: number;
  lastDrownFloor: FloorBlock | null;
}

const legsStates = new WeakMap<Unit, LegsState>();
const mechStates = new WeakMap<Unit, MechState>();

function legsState(unit: Unit): LegsState {
  let s = legsStates.get(unit);
  if (s === undefined) {
    s = { legs: [], totalLength: 0, moveSpace: 0, baseRotation: unit.rotation, lastDeepFloor: null, curMoveOffset: new Vec2() };
    legsStates.set(unit, s);
  }
  return s;
}

function mechState(unit: Unit): MechState {
  let s = mechStates.get(unit);
  if (s === undefined) {
    s = { baseRotation: unit.rotation, walkTime: 0, walkExtension: 0, lastDrownFloor: null };
    mechStates.set(unit, s);
  }
  return s;
}

/** Per-frame dispatcher called from Unit.update (entities/unit.ts W17-R3 hook). */
export function updateLegsAndMech(unit: Unit): void {
  if (isLegsUnit(unit.type)) updateLegs(unit);
  else if (isMechUnit(unit.type)) updateMech(unit);
}

// ---------------------------------------------------------------------------
// LegsComp — offsets / angles (LegsComp.java L236-259)
// ---------------------------------------------------------------------------

/** LegsComp.java L236-247 — outwards offset of leg `index`'s hip. */
function legOffset(unit: Unit, out: Vec2, index: number): Vec2 {
  const type = unit.type;
  const ls = legsState(unit);
  vTrns(out, defaultLegAngle(unit, index), type.legBaseOffset, 0);

  if (type.legStraightness > 0) {
    // Java: straightVec.trns(defaultLegAngle(index) - baseRotation, legBaseOffset);
    //       straightVec.y = sign(y) * legBaseOffset * legStraightLength; rotate(baseRotation);
    //       out.lerp(straightVec, baseLegStraightness);
    vTrns(straightVec, defaultLegAngle(unit, index) - ls.baseRotation, type.legBaseOffset, 0);
    straightVec.y = (straightVec.y < 0 ? -1 : 1) * type.legBaseOffset * type.legStraightLength;
    straightVec.rotate(ls.baseRotation);
    vLerp(out, straightVec.x, straightVec.y, type.baseLegStraightness);
  }
  return out;
}

/** LegsComp.java L250-255. */
function legAngle(unit: Unit, index: number): number {
  const type = unit.type;
  const ls = legsState(unit);
  if (type.legStraightness > 0) {
    return slerp(defaultLegAngle(unit, index), (index >= ls.legs.length / 2 ? -90 : 90) + ls.baseRotation, type.legStraightness);
  }
  return defaultLegAngle(unit, index);
}

/** LegsComp.java L257-259. */
function defaultLegAngle(unit: Unit, index: number): number {
  const ls = legsState(unit);
  return ls.baseRotation + 360 / ls.legs.length * index + (360 / ls.legs.length / 2);
}

// ---------------------------------------------------------------------------
// LegsComp — resetLegs (LegsComp.java L85-110)
// ---------------------------------------------------------------------------

/** LegsComp.resetLegs() (L85-87) — default leg length. */
export function resetLegs(unit: Unit): void {
  resetLegsLength(unit, unit.type.legLength);
}

/** LegsComp.resetLegs(legLength) (L89-110). Also LegsComp.add (L51-53). */
export function resetLegsLength(unit: Unit, legLength: number): void {
  const type = unit.type;
  const ls = legsState(unit);

  if (type.lockLegBase) ls.baseRotation = unit.rotation;

  // Java L92: this.legs = new Leg[count] — the array is sized BEFORE the
  // loop because legAngle()/defaultLegAngle() read legs.length.
  const legs: Leg[] = new Array(type.legCount);
  ls.legs = legs;

  for (let i = 0; i < type.legCount; i++) {
    const l = new Leg();
    const dstRot = legAngle(unit, i);
    // Java: baseOffset = legOffset(Tmp.v5, i).add(x, y)
    legOffset(unit, tmpV5, i);
    const bx = tmpV5.x + unit.x, by = tmpV5.y + unit.y;
    // Java: l.joint.trns(dstRot, legLength/2).add(baseOffset)
    l.joint.set(Angles2.trnsx(dstRot, legLength / 2) + bx, Angles2.trnsy(dstRot, legLength / 2) + by);
    l.base.set(Angles2.trnsx(dstRot, legLength) + bx, Angles2.trnsy(dstRot, legLength) + by);
    legs[i] = l;
  }
  ls.totalLength = Mathf.random(100);
}

// ---------------------------------------------------------------------------
// LegsComp — update (LegsComp.java L112-234)
// ---------------------------------------------------------------------------

/**
 * The per-frame leg walk. Called from Unit.update (W17-R3 hook, after
 * updatePhysics so deltaX/deltaY reflect this frame's movement — Java merges
 * this into the generated update() where HitboxComp deltas are equivalent).
 */
export function updateLegs(unit: Unit): void {
  const type = unit.type;
  const ls = legsState(unit);

  const dx = unit.deltaX(), dy = unit.deltaY();

  // Java L114-116 — NOTE: raw rotateSpeed per frame (arc Angles.moveToward
  // is NOT delta-scaled; verbatim).
  if (Mathf.dst(dx, dy) > 0.001) {
    ls.baseRotation = Angles2.moveToward(ls.baseRotation, Mathf.angleDeg(dx, dy), type.rotateSpeed);
  }

  if (type.lockLegBase) {
    ls.baseRotation = unit.rotation;
  }

  const legLength = type.legLength;

  // set up initial leg positions (L125-127) — also covers LegsComp.add().
  if (ls.legs.length !== type.legCount) {
    resetLegs(unit);
  }

  const moveSpeed = type.legSpeed;
  const div = Math.max(Math.floor(ls.legs.length / type.legGroupSize), 2);
  ls.moveSpace = legLength / 1.6 / (div / 2) * type.legMoveSpace;
  // Java L133 — TODO in vanilla too: should move legs even when still.
  ls.totalLength += type.legContinuousMove
    ? type.speed * unit.speedMultiplier * Time.delta
    : Mathf.dst(dx, dy);

  const trns = ls.moveSpace * 0.85 * type.legForwardScl;

  // Java L138-141 — rotation + smoothed offset vector.
  const moving = Math.abs(unit.vel.x) >= 0.01 || Math.abs(unit.vel.y) >= 0.01; // VelComp.moving L57-59
  let mx = 0, my = 0;
  if (moving) {
    const ang = Mathf.angleDeg(dx, dy);
    mx = Angles2.trnsx(ang, trns);
    my = Angles2.trnsy(ang, trns);
  }
  // make it smooth, not jumpy (curMoveOffset.lerpDelta(moveOffset, 0.1f))
  vLerpDelta(ls.curMoveOffset, mx, my, 0.1);

  ls.lastDeepFloor = null;
  let deeps = 0;

  for (let i = 0; i < ls.legs.length; i++) {
    const dstRot = legAngle(unit, i);
    legOffset(unit, tmpV5, i);
    const baseOffX = tmpV5.x + unit.x, baseOffY = tmpV5.y + unit.y;
    const l = ls.legs[i];

    // Java L151-153 — limit twice (TODO comment in vanilla too).
    l.joint.x -= baseOffX; l.joint.y -= baseOffY;
    vClampLength(l.joint, type.legMinLength * legLength / 2, type.legMaxLength * legLength / 2);
    l.joint.x += baseOffX; l.joint.y += baseOffY;
    l.base.x -= baseOffX; l.base.y -= baseOffY;
    vClampLength(l.base, type.legMinLength * legLength, type.legMaxLength * legLength);
    l.base.x += baseOffX; l.base.y += baseOffY;

    const stageF = (ls.totalLength + i * type.legPairOffset) / ls.moveSpace;
    const stage = Math.floor(stageF);
    const group = ((stage % div) + div) % div; // Java int mod stays non-negative here (stage ≥ 0)
    const move = i % div === group;
    let side = i < ls.legs.length / 2;
    // back legs have reversed directions
    const backLeg = Math.abs((i + 0.5) - ls.legs.length / 2) <= 0.501;
    if (backLeg && type.flipBackLegs) side = !side;
    if (type.flipLegSide) side = !side;

    l.moving = move;
    l.stage = moving ? stageF % 1 : Mathf.lerpDelta(l.stage, 0, 0.1);

    const tile = world.tileWorld(l.base.x, l.base.y);
    // Java: Color floorColor = tile == null ? Color.clear : tile.getFloorColor()
    // (the Color cTor from packed int — reused instance; Effect.at copies).
    const floorColor = tile === null ? Color.clear : floorColorTmp.setInt(tile.getFloorColor());
    const floor = tile === null ? (airBlock() as unknown as FloorBlock) : (tile.floor as FloorBlock);
    // Java: floor.walkSound (Floor.java L198-200 — stepWater default when
    // liquid; the port's floor data carries content overrides only).
    const walkSoundFloor = floor as unknown as { walkSound?: string | null; walkSoundVolume?: number };

    if (floor.isDeep?.() === true) {
      deeps++;
      ls.lastDeepFloor = floor;
    }

    if (l.group !== group) {
      // create effect when transitioning to a group it can't move in (L180-203)
      if (!move && (moving || !type.legContinuousMove) && i % div === l.group) {
        // Java: !headless && !inFogTo(player.team()) gates ONLY the visuals.
        if (!unit.inFogTo(Vars.player.team)) {
          if (floor.isLiquid) {
            // Java: floor.walkEffect (Floor.java L194-195: Fx.ripple when
            // liquid, no vanilla override) + floor.walkSound (L198-200:
            // stepWater default; the port's floor data carries overrides).
            runEffect('ripple', l.base.x, l.base.y, type.rippleScale, tile?.getFloorColor());
            playSound(walkSoundFloor.walkSound ?? 'stepWater', unit.x, unit.y, walkSoundFloor.walkSoundVolume ?? 0.1, 1);
          } else {
            Fx.unitLandSmall.at(l.base.x, l.base.y, type.rippleScale, floorColor);
            playSound(
              type.stepSound, l.base.x, l.base.y, type.stepSoundVolume,
              type.stepSoundPitch + Mathf.range(type.stepSoundPitchRange),
            );
          }

          // shake when legs contact ground
          if (type.stepShake > 0) {
            Effect.shake(type.stepShake, type.stepShake, l.base.x, l.base.y);
          }
        }

        if (type.legSplashDamage > 0 && !unit.disarmed) {
          Damage.damage(
            unit.team, l.base.x, l.base.y, type.legSplashRange,
            type.legSplashDamage * state.rules.unitDamage(unit.team), false, true,
          );
          if (tile !== null && tile.block.unitMoveBreakable) {
            deconstructFinish(tile, tile.block, unit);
          }
        }
      }

      l.group = group;
    }

    // leg destination (L209)
    legOffset(unit, tmpV1, i);
    const legDestX = Angles2.trnsx(dstRot, legLength * type.legLengthScl) + baseOffX + ls.curMoveOffset.x;
    const legDestY = Angles2.trnsy(dstRot, legLength * type.legLengthScl) + baseOffY + ls.curMoveOffset.y;
    // join destination (L211-214): IK on (base - baseOffset)
    ikEnd.set(l.base.x - baseOffX, l.base.y - baseOffY);
    solveIk(legLength / 2, legLength / 2, ikEnd, side, tmpV2);
    const jointDestX = tmpV2.x + baseOffX, jointDestY = tmpV2.y + baseOffY;
    // Java L214: Tmp.v6.set(baseOffset).lerp(l.base, 0.5f) — unused downstream.

    if (move) {
      const moveFract = stageF % 1;
      vLerpDelta(l.base, legDestX, legDestY, moveFract);
      vLerpDelta(l.joint, jointDestX, jointDestY, moveFract / 2);
    }

    vLerpDelta(l.joint, jointDestX, jointDestY, moveSpeed / 4);

    // limit again after updating (L226-227)
    l.joint.x -= baseOffX; l.joint.y -= baseOffY;
    vClampLength(l.joint, type.legMinLength * legLength / 2, type.legMaxLength * legLength / 2);
    l.joint.x += baseOffX; l.joint.y += baseOffY;
    l.base.x -= baseOffX; l.base.y -= baseOffY;
    vClampLength(l.base, type.legMinLength * legLength, type.legMaxLength * legLength);
    l.base.x += baseOffX; l.base.y += baseOffY;
  }

  // when at least 1 leg is touching land, it can't drown (L231-233)
  if (deeps !== ls.legs.length || (unit.floorOn() as unknown as FloorBlock).isDeep?.() !== true) {
    ls.lastDeepFloor = null;
  }
}

// ---------------------------------------------------------------------------
// LegsComp — drownFloor / solidity / destroy @Replaces
// ---------------------------------------------------------------------------

/** LegsComp.drownFloor @Replace (L44-48) — the tracked deep floor. */
export function legsDrownFloor(unit: Unit): FloorBlock | null {
  const s = legsStates.get(unit);
  return s === undefined ? null : s.lastDeepFloor;
}

/**
 * LegsComp.solidity @Replace (L38-42): allowLegStep units collide via
 * EntityCollisions.legsSolid — `tile == null || tile.legSolid()` — letting
 * them walk over staticDarkness<2 props. Consumed by Unit.solidAt (W17-R3
 * hook). (CrawlComp.solidity L29-32 is the same predicate — covered, since
 * init() derives allowLegStep from the 'Crawlc' marker too.)
 */
export function legsUseLegSolid(unit: Unit): boolean {
  return unit.type.allowLegStep;
}

export function legsSolidAt(x: number, y: number): boolean {
  const tile = world.tile(Math.floor(x / Vars.tilesize), Math.floor(y / Vars.tilesize));
  return tile === null || tile.legSolid();
}

/**
 * LegsComp.destroy @MethodPriority(-1) (L60-83) — leg explode effects, fired
 * BEFORE the body explosion (Unit.destroy W17-R3 hook).
 */
export function legsDestroyEffects(unit: Unit): void {
  if (!unit.added) return; // Java: !isAdded() → return (headless n/a in port)

  const type = unit.type;
  const ls = legsStates.get(unit);
  if (ls === undefined || ls.legs.length === 0) return;

  const legRegion = legRegions(unit).leg;
  // Java L65: legExplodeRad = type.legRegion.height / 4f / 1.45f
  const legExplodeRad = (legRegion?.height ?? 8) / 4 / 1.45;

  const deathFx = fxOf(type.deathExplosionEffect);

  // create effects for legs being destroyed
  for (let i = 0; i < ls.legs.length; i++) {
    const l = ls.legs[i];

    legOffset(unit, tmpV1, i);
    const baseX = tmpV1.x + unit.x, baseY = tmpV1.y + unit.y;

    // Java L73: Tmp.v2.set(l.base).sub(l.joint).inv().setLength(legExtension)
    const exX = l.joint.x - l.base.x, exY = l.joint.y - l.base.y; // .sub(joint).inv()
    const el = Math.sqrt(exX * exX + exY * exY);
    if (el !== 0) { const s = type.legExtension / el; tmpV2.set(exX * s, exY * s); } else tmpV2.set(0, 0);

    // Java L75-77: dynamicExplosion at base, joint and foot (no damage
    // contents — 0/0/0 — radius legExplodeRad, damage=rules.damageExplosions,
    // fire=false, team, deathExplosionEffect).
    for (const p of [{ x: baseX, y: baseY }, { x: l.joint.x, y: l.joint.y }, { x: l.base.x, y: l.base.y }]) {
      Damage.dynamicExplosion(
        p.x, p.y, 0, 0, 0, legExplodeRad,
        state.rules.damageExplosions, false, unit.team,
        deathFx ?? undefined,
      );
    }

    // Java L79-80 — Fx.legDestroy with {a, b, region} payloads (the port's
    // effect, effects.ts L4294, takes region by NAME string).
    Fx.legDestroy.at(baseX, baseY, 0, { a: { x: baseX, y: baseY }, b: { x: l.joint.x, y: l.joint.y }, region: `${type.name}-leg` });
    Fx.legDestroy.at(l.joint.x, l.joint.y, 0, { a: { x: l.joint.x + tmpV2.x, y: l.joint.y + tmpV2.y }, b: { x: l.base.x, y: l.base.y }, region: `${type.name}-leg-base` });
  }
}

// ---------------------------------------------------------------------------
// MechComp (MechComp.java)
// ---------------------------------------------------------------------------

/** MechComp.update (L24-58). Called from Unit.update (W17-R3 hook). */
export function updateMech(unit: Unit): void {
  const type = unit.type;
  const ms = mechState(unit);

  // trigger animation only when walking manually (L26-31; no MP in port:
  // net.client()/isRemote() dropped, singleplayer-identical)
  if (consumeUnitWalked(unit)) {
    const dx = unit.deltaX(), dy = unit.deltaY();
    const len = Mathf.len(dx, dy);
    const deltaAngle = Mathf.angleDeg(dx, dy);
    // Java L28: baseRotation moves toward the movement direction, speed
    // baseRotateSpeed scaled by how close to full speed the mech is.
    ms.baseRotation = Angles2.moveToward(
      ms.baseRotation, deltaAngle,
      type.baseRotateSpeed * Mathf.clamp(len / type.speed / Time.delta) * Time.delta,
    );
    ms.walkTime += len;
  }

  // update mech effects (L33-57)
  const extend = mechWalkExtendRaw(unit);
  const base = mechWalkExtend(unit, true);
  const extendScl = base % 1;

  const lastExtend = ms.walkExtension;

  if (extendScl < lastExtend && base % 2 > 1 && !unit.isFlying() && !unit.inFogTo(Vars.player.team)) {
    const side = -(extend < 0 ? -1 : 1); // Java: -Mathf.sign(extend) (Mathf.java L198-200)
    const width = unit.hitSize / 2 * side, length = type.mechStride * 1.35;

    const cx = unit.x + Angles2.trnsx(ms.baseRotation, length, width);
    const cy = unit.y + Angles2.trnsy(ms.baseRotation, length, width);

    if (type.stepShake > 0) {
      Effect.shake(type.stepShake, type.stepShake, cx, cy);
    }

    if (type.mechStepParticles) {
      Effect.floorDust(cx, cy, unit.hitSize / 8);
    }
    playSound(type.stepSound, cx, cy, type.stepSoundVolume, type.stepSoundPitch + Mathf.range(0.1));
  }

  ms.walkExtension = extendScl;

  // UnitComp.updateDrowning stores drownFloor() for the draw tint — for mechs
  // that's the @Replace below (UnitComp.java L630-634 / MechComp.java L62-73).
  ms.lastDrownFloor = mechDrownFloor(unit);
}

/** MechComp.walkExtend(scaled) (L75-87). */
export function mechWalkExtend(unit: Unit, scaled: boolean): number {
  const type = unit.type;
  const ms = mechState(unit);

  // now ranges from -maxExtension to maxExtension*3
  let raw = ms.walkTime % (type.mechStride * 4);

  if (scaled) return raw / type.mechStride;

  if (raw > type.mechStride * 3) raw = raw - type.mechStride * 4;
  else if (raw > type.mechStride * 2) raw = type.mechStride * 2 - raw;
  else if (raw > type.mechStride) raw = type.mechStride * 2 - raw;

  return raw;
}

function mechWalkExtendRaw(unit: Unit): number {
  return mechWalkExtend(unit, false);
}

/** MechComp.rotateMove @Replace (L89-98) — mechs rotate their BASE. */
export function mechRotateMove(unit: Unit, vec: Vec2): void {
  const ms = mechState(unit);
  const len = Math.sqrt(vec.x * vec.x + vec.y * vec.y);
  unit.moveAt(new Vec2(Angles2.trnsx(ms.baseRotation, len), Angles2.trnsy(ms.baseRotation, len)));

  if (vec.x !== 0 || vec.y !== 0) {
    ms.baseRotation = Angles2.moveToward(ms.baseRotation, Mathf.angleDeg(vec.x, vec.y), unit.type.rotateSpeed * Math.max(Time.delta, 1));
  }
}

/**
 * MechComp.drownFloor @Replace (L60-73): large mechs (hitSize ≥ 12) only
 * drown when ALL 8 neighboring floors are deep.
 */
export function mechDrownFloor(unit: Unit): FloorBlock | null {
  if (unit.hitSize >= 12 && unit.canDrown()) {
    const d8 = [
      [-1, -1], [0, -1], [1, -1],
      [-1, 0], [1, 0],
      [-1, 1], [0, 1], [1, 1],
    ];
    for (const p of d8) {
      const f = world.floorWorld(unit.x + p[0] * Vars.tilesize, unit.y + p[1] * Vars.tilesize) as unknown as FloorBlock;
      if (f.isDeep?.() !== true) {
        return null;
      }
    }
  }
  return unit.floorOn() as unknown as FloorBlock;
}

/** MechComp.baseRotation getter (for draw). */
export function mechBaseRotation(unit: Unit): number {
  const s = mechStates.get(unit);
  return s === undefined ? unit.rotation : s.baseRotation;
}

/** LegsComp.baseRotation getter (for draw). */
export function legsBaseRotation(unit: Unit): number {
  const s = legsStates.get(unit);
  return s === undefined ? unit.rotation : s.baseRotation;
}

/**
 * Mech body sway (UnitType.java L1503-1509): the side+front walk sway offset
 * Java applies via unit.trns() before drawing the body and reverts after
 * (L1597-1599). NOT applied by this file (body draw is A6's unitrenderer);
 * exported so the renderer wave can wire it 1:1.
 */
export function mechSwayOffset(unit: Unit, out: Vec2): Vec2 {
  const type = unit.type;
  const ms = mechState(unit);
  const we = mechWalkExtend(unit, true);
  // Java L1503: legOffset.trns(baseRotation, 0, lerp(sin(we, 2/π, 1)*mechSideSway, 0, elevation))
  const side = Mathf.lerp(Mathf.sin(we, 2 / Mathf.PI, 1) * type.mechSideSway, 0, unit.elevation);
  vTrns(out, ms.baseRotation, 0, side);
  // Java L1505: legOffset.add(Tmp.v1.trns(baseRotation + 90, 0, lerp(sin(we, 1/π, 1)*mechFrontSway, 0, elevation)))
  const front = Mathf.lerp(Mathf.sin(we, 1 / Mathf.PI, 1) * type.mechFrontSway, 0, unit.elevation);
  out.add(Angles2.trnsx(ms.baseRotation + 90, 0, front), Angles2.trnsy(ms.baseRotation + 90, 0, front));
  return out;
}

// ---------------------------------------------------------------------------
// UnitType.drawLegs (L1823-1898) / drawMech (L1937-1976)
// ---------------------------------------------------------------------------

/** Java UnitType shadowTX/TY (L44). */
const SHADOW_TX = -12, SHADOW_TY = -13;

/** Lazy per-type region bundle (Java UnitType.load L1153-1169). */
interface LegRegions {
  leg: AtlasRegion | null;               // name + "-leg"
  joint: AtlasRegion | null;             // name + "-joint"
  baseJoint: AtlasRegion | null;         // name + "-joint-base"
  foot: AtlasRegion | null;              // name + "-foot"
  legBase: AtlasRegion | null;           // name + "-leg-base", fallback "-leg"
  base: AtlasRegion | null;              // name + "-base"
}

const regionCache = new WeakMap<UnitType, LegRegions>();

function legRegions(unit: Unit): LegRegions {
  let r = regionCache.get(unit.type);
  if (r === undefined) {
    const atlas = Core.atlas;
    const n = unit.type.name;
    r = {
      leg: atlas === null ? null : atlas.opt(`${n}-leg`),
      joint: atlas === null ? null : atlas.opt(`${n}-joint`),
      baseJoint: atlas === null ? null : atlas.opt(`${n}-joint-base`),
      foot: atlas === null ? null : atlas.opt(`${n}-foot`),
      legBase: atlas === null ? null : (atlas.opt(`${n}-leg-base`) ?? atlas.opt(`${n}-leg`)),
      base: atlas === null ? null : atlas.opt(`${n}-base`),
    };
    regionCache.set(unit.type, r);
  }
  return r;
}

/** Draw scratch vectors (Java Tmp.v1/v5, legOffset field). */
const tmpV1 = new Vec2(), tmpV2 = new Vec2(), tmpV5 = new Vec2();
const straightVec = new Vec2();
const ikEnd = new Vec2();
const mixColor = new Color();
const tmpColor = new Color();
const floorColorTmp = new Color();

/** Java UnitType.applyColor (L1998-2006) — hit/heal flash mix. */
function applyColor(unit: Unit): void {
  Draw.color();
  mixColor.set(1, 1, 1, 1);
  let mixA = unit.hitTime;
  if (unit.type.healFlash) {
    mixColor.set(1, 1, 1, 1).lerp(unit.type.healColor, Mathf.clamp(unit.healTime - unit.hitTime));
    mixA = Math.max(unit.hitTime, unit.type.healFlash ? Mathf.clamp(unit.healTime) : 0);
  }
  Draw.mixcol(mixColor, Mathf.clamp(mixA, 0, 1));
}

/**
 * UnitType.drawLegs (L1823-1898) — the full leg draw: foot shadows, front-
 * first interleaved legs (textured Lines for the segments), joints, base
 * joints and the hip base sprite, all at the unit's z - 0.02.
 */
export function drawLegs(unit: Unit): void {
  const type = unit.type;
  // creating getter: a spawn-frame unit (update not run yet) draws with the
  // defaults — empty legs array (all loops skip, baseRegion still draws) and
  // baseRotation = rotation — exactly Java's fresh LegsComp state.
  const ls = legsState(unit);

  const regions = legRegions(unit);
  applyColor(unit);
  tmpColor.setc(Draw.getMixColor());

  const legs = ls.legs;

  const ssize = (regions.foot?.width ?? 0) * Draw.scl * 1.5;
  const rotation = ls.baseRotation;
  const invDrown = 1 - unit.drownTime;

  // Java z: groundLayer + clamp(hitSize/4000, 0, 0.01) - 0.02 (L1483 + L1497)
  const z = type.groundLayer + Mathf.clamp(type.hitSize / 4000, 0, 0.01) - 0.02;
  Draw.z(z);

  if (regions.foot !== null) {
    for (const leg of legs) {
      Drawf.shadow(leg.base.x, leg.base.y, ssize, invDrown);
    }
  }

  // legs are drawn front first (L1843-1844 index interleave)
  for (let j = legs.length - 1; j >= 0; j--) {
    const jh = Math.floor(j / 2);
    const i = j % 2 === 0 ? jh : legs.length - 1 - jh;
    const leg = legs[i];
    const flip = i >= legs.length / 2;
    const flips = flip ? 1 : -1; // Java Mathf.sign(boolean) (Mathf.java L203-205)

    legOffset(unit, tmpV1, i);
    const px = tmpV1.x + unit.x, py = tmpV1.y + unit.y;

    // Java L1849: Tmp.v1.set(leg.base).sub(leg.joint).inv().setLength(legExtension)
    const exX = leg.joint.x - leg.base.x, exY = leg.joint.y - leg.base.y;
    const el = Math.sqrt(exX * exX + exY * exY);
    const exLen = el !== 0 ? type.legExtension / el : 0;
    const exDx = exX * exLen, exDy = exY * exLen;

    if (regions.foot !== null && leg.moving && type.shadowElevation > 0) {
      const scl = type.shadowElevation * invDrown;
      const elev = Mathf.slope(1 - leg.stage) * scl;
      Draw.color(Pal.shadow);
      Draw.rect(regions.foot, leg.base.x + SHADOW_TX * elev, leg.base.y + SHADOW_TY * elev, Angles2.angle(px, py, leg.base.x, leg.base.y));
      Draw.color();
    }

    Draw.mixcol(tmpColor, tmpColor.a);

    if (regions.foot !== null) {
      Draw.rect(regions.foot, leg.base.x, leg.base.y, Angles2.angle(px, py, leg.base.x, leg.base.y));
    }

    // Java legRegion.scl() == region.scale(1) * Draw.scl
    const rscl = Draw.scl;
    if (regions.legBase !== null && regions.leg !== null) {
      if (type.legBaseUnder) {
        Lines.stroke(regions.legBase.height * rscl * flips);
        Lines.lineRegion(regions.legBase, leg.joint.x + exDx, leg.joint.y + exDy, leg.base.x, leg.base.y, false);

        Lines.stroke(regions.leg.height * rscl * flips);
        Lines.lineRegion(regions.leg, px, py, leg.joint.x, leg.joint.y, false);
      } else {
        Lines.stroke(regions.leg.height * rscl * flips);
        Lines.lineRegion(regions.leg, px, py, leg.joint.x, leg.joint.y, false);

        Lines.stroke(regions.legBase.height * rscl * flips);
        Lines.lineRegion(regions.legBase, leg.joint.x + exDx, leg.joint.y + exDy, leg.base.x, leg.base.y, false);
      }
    }

    if (regions.joint !== null) {
      Draw.rect(regions.joint, leg.joint.x, leg.joint.y);
    }
  }

  // base joints are drawn after everything else (L1885-1891)
  if (regions.baseJoint !== null) {
    for (let j = legs.length - 1; j >= 0; j--) {
      const jh = Math.floor(j / 2);
      legOffset(unit, tmpV1, j % 2 === 0 ? jh : legs.length - 1 - jh);
      Draw.rect(regions.baseJoint, tmpV1.x + unit.x, tmpV1.y + unit.y, rotation);
    }
  }

  if (regions.base !== null) {
    Draw.rect(regions.base, unit.x, unit.y, rotation - 90);
  }

  Draw.reset();
}

/**
 * UnitType.drawMech (L1937-1976) — the two strut legs (mirrored legRegion
 * quads with walk extension squash) + baseRegion, at the unit's z - 0.02.
 */
export function drawMech(unit: Unit): void {
  const type = unit.type;
  const regions = legRegions(unit);
  // creating getter — spawn-frame mechs draw with walkTime 0 / baseRotation
  // = rotation, like Java's fresh MechComp transients.
  const ms = mechState(unit);

  Draw.reset();

  const e = unit.elevation;

  const sin = Mathf.lerp(Mathf.sin(mechWalkExtend(unit, true), 2 / Mathf.PI, 1), 0, e);
  const extension = Mathf.lerp(mechWalkExtend(unit, false), 0, e);
  const boostTrns = e * 2;

  const floor = unit.isFlying()
    ? (airBlock() as unknown as FloorBlock)
    : (unit.floorOn() as unknown as FloorBlock);

  if (floor.isLiquid) {
    Draw.colorLerp(Color.white, floor.mapColor, 0.5);
  }

  // Java z (L1483/L1497): groundLayer + clamp(hitSize/4000, 0, 0.01) - 0.02
  const z = type.groundLayer + Mathf.clamp(type.hitSize / 4000, 0, 0.01) - 0.02;
  Draw.z(z);

  if (regions.leg !== null) {
    for (const i of [-1, 1]) { // Java Mathf.signs
      Draw.mixcol(
        tmpColor.setc(type.mechLegColor).lerp(Color.white, Mathf.clamp(unit.hitTime)),
        Math.max(Math.max(0, i * extension / type.mechStride), unit.hitTime),
      );

      Draw.rect(
        regions.leg,
        unit.x + Angles2.trnsx(ms.baseRotation, extension * i - boostTrns, -boostTrns * i),
        unit.y + Angles2.trnsy(ms.baseRotation, extension * i - boostTrns, -boostTrns * i),
        regions.leg.width * Draw.scl * i,
        regions.leg.height * Draw.scl * (1 - Math.max(-sin * i, 0) * 0.5),
        ms.baseRotation - 90 + 35 * i * e,
      );
    }
  }

  Draw.mixcol(Color.white, unit.hitTime);

  if (ms.lastDrownFloor !== null) {
    Draw.colorLerp(Color.white, tmpColor.setc(ms.lastDrownFloor.mapColor).mulFloat(0.83), unit.drownTime * 0.9);
  } else {
    Draw.color(Color.white);
  }

  if (regions.base !== null) {
    Draw.rect(regions.base, unit.x, unit.y, ms.baseRotation - 90);
  }

  Draw.mixcol(null);
}

// ---------------------------------------------------------------------------
// Renderer pre-pass (see DEVIATIONS — the legs draw before all unit bodies)
// ---------------------------------------------------------------------------

/**
 * Draws legs (Legsc) and mech legs/base (Mechc) for every visible ground
 * unit. Called from graphics/renderer.ts right AFTER unitrenderer.drawUnder()
 * (unit shadows — Java draws those at z-1, so under the legs) and BEFORE
 * unitrenderer.drawGround() (bodies). Population + y-sort mirror drawGround.
 */
export function drawGroundLegsPass(): void {
  if (Draw.batch === null || Core.atlas === null) return;

  const units: Unit[] = [];
  for (const unit of Groups.unit.all) {
    if (!unit.added || unit.isFlying()) continue;
    if (!isLegsUnit(unit.type) && !isMechUnit(unit.type)) continue;
    units.push(unit);
  }
  units.sort((a, b) => a.y - b.y || a.id - b.id);

  for (const unit of units) {
    // Java: legs draw inside UnitType.draw, behind its inFogTo gate (L1468).
    if (unit.inFogTo(Vars.player.team)) continue;
    if (isLegsUnit(unit.type)) drawLegs(unit);
    else drawMech(unit);
  }

  Draw.z(Layer.groundUnit);
  Draw.reset();
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/** Resolves an Effect by Fx registry name (same helper as entities/unit.ts). */
function fxOf(name: string): EffectT | null {
  const fx = (Fx as unknown as Record<string, unknown>)[name];
  return fx instanceof Effect ? fx : null;
}
