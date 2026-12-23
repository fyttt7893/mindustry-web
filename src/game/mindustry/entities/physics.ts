/**
 * Physics — unit collision physics pass. Port of mindustry/async/PhysicsProcess
 * (unit-vs-unit push-apart with mass-ratio separation) plus the tile-overlap
 * component updates that belong to the same "unit physics" domain in Java:
 * TankComp (crush damage, crushFragile plowing, wall slowdown, tread time) and
 * CrawlComp (crush damage, crawl slowdown, crawl dust), and the GroundAI
 * stuck-detection state machine.
 *
 * SOURCES (Java v160.8 — W27-D2 re-audited line-by-line; frame-integration
 * order restructured to match v160.8 exactly, see physicsBegin below):
 *  - mindustry/async/PhysicsProcess.java (whole file, v160.8) — layers L18-23,
 *    add() L33-50 (body x/y/mass=unit.mass()/radius=hitSize·0.6 captured ONCE),
 *    begin() L53-120, PhysicRef L147-161 (startX/startY "position before
 *    simulation start"), PhysicsWorld.update() L186-251 (the push formula),
 *    PhysicsBody L253-261. NOTE: unit mutual push is NOT HitboxComp.push/
 *    overlaps (those methods do not exist in v160.8) — it is this dedicated
 *    circle-vs-circle process with its own radius (hitSize·0.6, NOT the
 *    hitSize AABB used for bullet collision).
 *  - mindustry/async/AsyncCore.java L12-92 — process list (L14-17:
 *    unitPhysics + avoidance), lifecycle (L24-38: WorldLoadEvent → init(),
 *    ResetEvent → reset()), begin/end wrap the whole client frame, each gated
 *    on state.isPlaying() (L41, L69).
 *  - mindustry/ClientLauncher.java L256-262 — `asyncCore.begin(); super.update();
 *    asyncCore.end();` — begin BEFORE the frame logic, end AFTER it.
 *  - mindustry/core/Logic.java L464-500 (updateEntities) — L470-472:
 *    Groups.unit.updatePhysics() → EntityCollisions.updatePhysics (L122-127:
 *    group.tree().fill + each(Hitboxc::updateLastPosition)) runs INSIDE
 *    logic.update, i.e. AFTER the frame-start push apply and BEFORE the units'
 *    own movement — mirrored by placing the updateLastPosition loop at the
 *    END of physicsBegin() (frame start).
 *  - mindustry/entities/comp/UnitComp.java L486-489 — collisionLayer(); L610 —
 *    add() registers the unit into unitPhysics (pendingAdds).
 *  - mindustry/entities/comp/UnderwaterMoveComp.java L24-27 — collisionLayer()
 *    @Override → layerUnderwater (naval units, UnitTypes.java L74:
 *    risso…navanax are WaterMovec; W20-A8 correction).
 *  - mindustry/entities/comp/PhysicsComp.java L18-20 — mass = hitSize²·π;
 *    L22-29 — impulse = vel.add(x/mass, y/mass).
 *  - mindustry/entities/comp/HitboxComp.java L15 (hitSize), L41-46
 *    (updateLastPosition), L64-67 (hitbox() — full hitSize AABB, bullets only),
 *    L69-76 (hitboxTile() — min(hitSize·0.66, 7.8), tile collision).
 *  - mindustry/Vars.java L121 — unitCollisionRadiusScale = 0.6f.
 *  - mindustry/entities/comp/TankComp.java L26-143 — tank overlap update
 *    (crushFragile L60-68, crush damage L87-97, slowdown L105, treads L107-112).
 *  - mindustry/entities/comp/CrawlComp.java L55-105 — crawler overlap update
 *    (crush damage L81-83, dust L85-87, slowdown L100).
 *  - mindustry/ai/types/GroundAI.java L14-85 — stuckTime/stuckX/stuckY,
 *    stuckRange = tilesize * 1.5f (L18), threshold (L24), crossing propagation
 *    to nearby GroundAI units (L63-81), reset semantics (L77-84).
 *  - mindustry/world/blocks/ConstructBlock.java L59-69 — deconstructFinish
 *    (break effect/sound → BlockBuildEndEvent → tile.remove()).
 *
 * DEVIATIONS (documented; all resolution math is 1:1):
 *  - Threading: Java resolves the four layer worlds on background threads
 *    DURING the frame (begin submits futures L114-119; next begin waits L60-66;
 *    AsyncCore.end L70-75 completes them). The web port is single-threaded:
 *    physicsBegin() (frame start, before logic.update) applies the previous
 *    frame's pushes + captures the snapshot; updatePhysics() (frame end, after
 *    logic.update) runs the resolution. Snapshot age and apply instant are
 *    therefore EXACTLY Java's (v160.8): pushes computed from frame-start
 *    positions, applied at the next frame start (W27-D2 restructure — was:
 *    single call at frame end with fresher snapshot; see old header notes).
 *  - Broadphase: Java uses one QuadTree per layer (PhysicsWorld.tree, filled
 *    per iteration L195); this port uses a per-layer uniform spatial hash
 *    (32px cells). The candidate set of an AABB query is identical (two AABBs
 *    overlap ⇔ they share a hash cell), so the resolved-pair set is 1:1.
 *    Iteration order: Java's refs/bodies Seqs are UNORDERED (Seq(false) —
 *    swap-remove on entity death, arc Seq.java L689-700), so Java's own body
 *    order is an artifact of death history; this port keeps stable insertion
 *    order. The pair set and the `collided` one-pass skip are
 *    order-independent — only the sequential-update micro-order inside a
 *    tangled cluster differs, the same class of variation Java exhibits
 *    between runs.
 *  - The TankComp `walked` flag is set from Unit.moveAt()/approach() in Java;
 *    the equivalent one-line hooks `markUnitWalked(this)` landed in
 *    entities/unit.ts moveAt()/approach() (W10-C3 report §2a, applied).
 *  - The tank/crawl slowdown multiplies UnitComp.floorSpeedMultiplier via a
 *    @Replace in Java; the hook `unitSlowdown(this)` is applied in
 *    entities/unit.ts floorSpeedMultiplier() (W10-C3 report §2b, applied).
 *  - Crawl segment child units (SegmentComp, collisionLayer -1) are not
 *    spawned by the port yet; the head unit carries the update. The port
 *    already excludes future segments via the layer < 0 guard, like Java.
 *  - Tank tread dust/sound (TankComp L34-55) is a visual/audio concern and
 *    stays with the renderer wave; treadTime is tracked here for it.
 *  - GroundAI stuck detection lives in ai/types/ground-ai.ts (full 1:1 state
 *    machine, Java GroundAI.java L14-85). An interim self-driven proxy used
 *    to live here; W20-A8 removed it (dead code — zero consumers).
 *  - AvoidanceProcess (flow-field unit avoidance) is NOT ported here: it has
 *    no consumer until the pathfinder grows avoidance fields (pathfinder.ts
 *    header explicitly lists them as unported). See W10-C3 report.
 */
import { Time } from '../../arc/util/time';
import { Mathf } from '../../arc/util/math';
import { state } from '../core/state';
import { Events, ResetEvent, WorldLoadEvent, BlockBuildEndEvent } from '../core/events';
import { Vars, mdtxEnabled } from '../core/vars';
import { Groups } from './groups';
import { world } from '../world/world';
import { Geometry, type FloorBlock, type Tile } from '../world/tile';
import type { Block } from '../world/block';
import { lerpDelta, chanceDelta, runEffect, playSound } from '../world/blocks/behavior-bridge';
import type { Unit } from './unit';
// W27-C4 (MindustryX patch 0043): noPlayerHitBox → the end() player-unit skip
// (data-only mdtx pref module, no side effects at import time).
import { noPlayerHitBoxPref } from '../../mods/mdtx/settings';

// ---------------------------------------------------------------------------
// Constants (Java: PhysicsProcess.java L16-23, L166; Vars.java L121)
// ---------------------------------------------------------------------------

/** Java: PhysicsProcess.layers (v160.8 L18-23). */
export const layers = 4;
// Java: PhysicsProcess.java L18-23
export const layerGround = 0;
export const layerLegs = 1;
export const layerFlying = 2;
export const layerUnderwater = 3;

/** Java: Vars.java L121 — `public static final float unitCollisionRadiusScale = 0.6f;` */
export const unitCollisionRadiusScale = 0.6;

/** Java: PhysicsProcess.PhysicsWorld scl (v160.8 L166) — movement softening divisor. */
const pushScl = 1.25;

/** Java: PhysicsWorld uses per-layer QuadTrees; this port uses spatial hash cells. */
const cellSize = 32;

// ---------------------------------------------------------------------------
// Collision layer (Java: UnitComp.java L477-480)
// ---------------------------------------------------------------------------

/**
 * The collision layer to use for unit physics (Java UnitComp.collisionLayer,
 * with the UnderwaterMoveComp override). Legged units with legPhysicsLayer
 * sit on the legs layer, other grounded units on the ground layer, flyers on
 * the flying layer; naval units (WaterMovec → UnderwaterMoveComp) are
 * unconditionally on the underwater layer — they only push other naval units,
 * never ground ones. (SegmentComp returns -1 for child segments; no v159.7
 * vanilla unit spawns segments, and the layer<0 guard covers future ones.)
 */
export function collisionLayer(unit: Unit): number {
  // Java: UnderwaterMoveComp.java L24-27 — `return PhysicsProcess.layerUnderwater;`
  // (replaces UnitComp.collisionLayer for WaterMovec entities: risso, minke,
  // bryde, sei, omura, retusa, oxynoe, cyerce, aegires, navanax — UnitTypes L74).
  if (unit.type.naval) return layerUnderwater;
  // Java: UnitComp.java L479 — type.allowLegStep && type.legPhysicsLayer ?
  //       layerLegs : isGrounded() ? layerGround : layerFlying
  return unit.type.allowLegStep && unit.type.legPhysicsLayer
    ? layerLegs
    : unit.isGrounded()
      ? layerGround
      : layerFlying;
}

// ---------------------------------------------------------------------------
// Push-apart physics (Java: PhysicsProcess.java L20-219)
// ---------------------------------------------------------------------------

/** Java: PhysicsProcess.PhysicsWorld.PhysicsBody (L209-218). */
interface PhysicsBody {
  x: number;
  y: number;
  radius: number;
  mass: number;
  layer: number;
  collided: boolean;
  local: boolean;
  /** Broadphase dedupe stamp (replaces QuadTree's one-insert-per-body). */
  stamp: number;
}

/** Java: PhysicsProcess.PhysicRef (v160.8 L147-161) — startX/startY are
 *  "position before simulation start": captured at begin() so the NEXT begin
 *  can move the entity by exactly the async step's accumulated push. */
interface PhysicRef {
  unit: Unit;
  body: PhysicsBody;
  /** Java PhysicRef.startX/startY (L151-152). */
  startX: number;
  startY: number;
}

/** Java: PhysicsProcess.refs — insertion order is the resolution order. */
const refs: PhysicRef[] = [];
/** Java: entity.physref back-pointer. */
const physrefs = new WeakMap<Unit, PhysicRef>();

/** Per-layer spatial hash standing in for Java's QuadTree[] trees. */
const layerGrids: Map<number, PhysicsBody[]>[] = [];
for (let i = 0; i < layers; i++) layerGrids.push(new Map());

let queryStamp = 0;

function cellKey(cx: number, cy: number): number {
  return cx * 1000003 + cy;
}

/** Insert a body into every cell its AABB covers (Java: trees[layer].insert). */
function insertBody(body: PhysicsBody): void {
  const grid = layerGrids[body.layer];
  const minX = Math.floor((body.x - body.radius) / cellSize);
  const maxX = Math.floor((body.x + body.radius) / cellSize);
  const minY = Math.floor((body.y - body.radius) / cellSize);
  const maxY = Math.floor((body.y + body.radius) / cellSize);
  for (let cx = minX; cx <= maxX; cx++) {
    for (let cy = minY; cy <= maxY; cy++) {
      const key = cellKey(cx, cy);
      let arr = grid.get(key);
      if (arr === undefined) {
        arr = [];
        grid.set(key, arr);
      }
      arr.push(body);
    }
  }
}

/**
 * W27-D2 broadphase-dedupe fix: the stamp used to be incremented ONCE per
 * step (per frame), which made a body seen in outer body W's query — e.g. a
 * far-away body merely sharing an AABB corner cell, rejected by the distance
 * test — INVISIBLE to every LATER outer body's query that same frame (its
 * overlapping partners could never find it ⇒ pairs silently stopped pushing
 * in crowds). Java's `seq` is reset per outer body (`seq.size = 0` + a fresh
 * tree.intersect, PhysicsProcess.java L206-207), so each query sees every
 * AABB-overlapping body. Fix: mint a FRESH stamp per outer-body query —
 * dedupe still works within one query (a body in multiple shared cells is
 * added once), but bodies stay visible to later queries, exactly like the
 * per-query Seq in Java.
 */

/**
 * Java: PhysicsWorld.update (v160.8 L186-251) — resolve overlaps for every
 * local body against same-layer candidates, in bodies insertion order.
 * Runs on the SNAPSHOT captured by physicsBegin() (Java captures in begin()
 * L108-109 and resolves on background threads during the frame; the bodies'
 * x/y are only mutated here and by the capture — units moving during the
 * frame do not disturb them).
 */
function stepBodies(): void {
  for (const grid of layerGrids) grid.clear();

  // Java: L195 `tree.fill(bodies)` — rebuild the broadphase from the snapshot;
  // L197-199 — reset the one-pass `collided` flags.
  for (const ref of refs) {
    const body = ref.body;
    body.collided = false;
    if (body.layer >= 0) insertBody(body);
  }

  const candidates: PhysicsBody[] = [];

  // Java: L201-247 — outer loop over bodies (insertion order).
  for (const ref of refs) {
    const body = ref.body;
    // Java: L204 `if(!body.local) continue;` — clients only resolve their
    // local body; the port is singleplayer, so every body is local.
    // layer < 0 = never collides (segment children, Java SegmentComp L98).
    if (!body.local || body.layer < 0) continue;

    // Java: L206-207 — `tree.intersect(body.x - body.radius, body.y -
    // body.radius, body.radius*2, body.radius*2, seq)`: AABB query [x-r, x+r]²
    // (PhysicsBody.hitbox L258-260 = setCentered(x,y,radius*2,radius*2)). The
    // spatial hash returns the same AABB-overlap candidate set (a shared
    // cell is necessary for overlapping AABBs), deduped by the per-query
    // stamp (a body in several shared cells is added once).
    queryStamp++;
    candidates.length = 0;
    const grid = layerGrids[body.layer];
    const minX = Math.floor((body.x - body.radius) / cellSize);
    const maxX = Math.floor((body.x + body.radius) / cellSize);
    const minY = Math.floor((body.y - body.radius) / cellSize);
    const maxY = Math.floor((body.y + body.radius) / cellSize);
    for (let cx = minX; cx <= maxX; cx++) {
      for (let cy = minY; cy <= maxY; cy++) {
        const arr = grid.get(cellKey(cx, cy));
        if (arr === undefined) continue;
        for (let k = 0; k < arr.length; k++) {
          const other = arr[k];
          if (other.stamp !== queryStamp) {
            other.stamp = queryStamp;
            candidates.push(other);
          }
        }
      }
    }

    // Java: L211-244 — inner loop over candidates.
    for (let j = 0; j < candidates.length; j++) {
      const other = candidates[j];
      // Java: L214 — skip self and bodies already resolved as the outer loop.
      if (other === body || other.collided) continue;

      // Java: L216-221 — rs/dx/dy/dst2; `dst2 < rs*rs` skips the sqrt for
      // non-colliding pairs (JS takes the sqrt unconditionally — same result).
      const rs = body.radius + other.radius;
      const dx = body.x - other.x;
      const dy = body.y - other.y;
      const dst = Math.sqrt(dx * dx + dy * dy);

      if (dst < rs) {
        let vx: number;
        let vy: number;
        if (dx === 0 && dy === 0) {
          // Java: L225-226 — exact stacked bodies move apart in a random
          // direction (arc Vec2.isZero() is an exact == 0 test, Vec2.java
          // L674-676; rand.random(360f) → uniform angle).
          const ang = Math.random() * 360;
          vx = Mathf.cosDeg(ang) * (rs - dst);
          vy = Mathf.sinDeg(ang) * (rs - dst);
        } else {
          // Java: L223 `vec.set(dx,dy)` + L227-228 `vec.setLength(rs - dst)`
          // — arc setLength(len) = scl(len/len()) ⇒ (dx,dy)·(rs-dst)/dst.
          const s = (rs - dst) / dst;
          vx = dx * s;
          vy = dy * s;
        }

        // Java: L231-232 — mass ratio split (momentum conservation: the LIGHT
        // unit takes the LARGE share — m1 is the OTHER's mass fraction).
        const ms = body.mass + other.mass;
        const m1 = other.mass / ms;
        const m2 = body.mass / ms;

        // Java: L235-242 — the outer body always moves; the other body only
        // when local (always true here), both softened by scl.
        body.x += (vx * m1) / pushScl;
        body.y += (vy * m1) / pushScl;
        other.x -= (vx * m2) / pushScl;
        other.y -= (vy * m2) / pushScl;
      }
    }
    // Java: L246 — this body has been resolved; later bodies skip it.
    body.collided = true;
  }
}

/**
 * Java: PhysicsProcess.begin (v160.8 L53-120) — the FRAME-START half of the
 * physics cycle, called BEFORE logic.update() each frame (Java: AsyncCore.begin
 * from ClientLauncher.java L257, i.e. before super.update()).
 *
 * Order is exactly Java's begin():
 *  1. L80-86 — apply the previous frame's accumulated pushes to the units
 *     (`entity.move(ref.body.x - ref.startX, ...)`) — the v160.8 "one frame
 *     late" application of the async resolution;
 *  2. L90-98 — remove stale refs (`!entity.isAdded()`);
 *  3. L73-78 pendingAdds flush + L100-111 — sync refs with Groups.unit
 *     (Java: UnitComp.add L610 → PhysicsProcess.add L33-50 creates the ref
 *     with body x/y/mass/radius captured once; the port scans the group the
 *     same way — same bodies present before resolution) and recapture
 *     `startX = body.x = entity.x` (L108-109) — the snapshot the resolution
 *     runs against;
 *  4. updateLastPosition for every unit — Java runs it inside logic.update
 *     (Logic.java L470-472 → EntityCollisions.java L122-127 → HitboxComp.java
 *     L41-46), i.e. right AFTER this push apply and BEFORE the units' own
 *     movement: delta therefore covers [push_{N-1} + AI_{N-1}] exactly like
 *     vanilla (W27-D2: moved here from the frame end).
 *
 * Guard mirrors Java AsyncCore.begin (L41): only while state.isPlaying()
 * (paused/menu/editor do not simulate, like vanilla).
 */
export function physicsBegin(): void {
  if (!state.isPlaying) return;

  // 1. Java L80-86 — move entities by the async step's accumulated pushes.
  // W27-C4 / MDTX patch 0043 (PhysicsProcess entity-move loop, patch L30):
  //   if(entity instanceof Unitc unit && unit.isLocal()
  //       && mindustryX.VarsX.noPlayerHitBox.get()) continue;
  // — the local player's unit skips the collision displacement entirely
  // (取消玩家自身的碰撞, "mild cheat": other units still get pushed off the
  // player, the player itself is never shoved). Unitc.isLocal() is
  // `this == player.unit()` (UnitEntity). The pref is only read in mdtx mode
  // (the dialogs-schematics.ts gate convention — a stored value from a
  // previous mdtx session must not leak into a vanilla page).
  const skipPlayer = mdtxEnabled && noPlayerHitBoxPref.get();
  const playerUnit = Vars.player.unit as Unit | null;
  for (let i = 0; i < refs.length; i++) {
    const ref = refs[i];
    if (skipPlayer && playerUnit != null && ref.unit === playerUnit) continue;
    ref.unit.move(ref.body.x - ref.startX, ref.body.y - ref.startY);
  }

  // 2. Java L90-98 — stale entity removal (`!ref.entity.isAdded()` →
  // refs.remove + hasPhysicsRef=false; the WeakMap drop is the port's
  // equivalent of clearing the back-pointer).
  for (let i = refs.length - 1; i >= 0; i--) {
    const ref = refs[i];
    if (!ref.unit.added) {
      physrefs.delete(ref.unit);
      refs.splice(i, 1);
    }
  }

  // 3. Java L73-78 (pendingAdds flush) + L100-111 — assign bodies to units
  // without one, refresh layer/local, recapture the snapshot.
  const units = Groups.unit.all;
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    // Java add() L34 guard: entity == null || entity.type == null ||
    // !entity.type.physics || hasPhysicsRef.
    if (!unit.type.physics) continue;

    let ref = physrefs.get(unit);
    if (ref === undefined) {
      // Java add() L39-44 — body x/y/mass/radius are captured ONCE at
      // creation (mass = hitSize²·π via PhysicsComp L18-20; radius =
      // hitSize·0.6 via Vars.unitCollisionRadiusScale).
      const body: PhysicsBody = {
        x: unit.x,
        y: unit.y,
        mass: unit.mass(),
        radius: unit.hitSize * unitCollisionRadiusScale,
        layer: layerGround,
        collided: false,
        local: true,
        stamp: -1,
      };
      // Java PhysicRef ctor L154-160 — lastLayer/startX/startY from the unit.
      ref = { unit, body, startX: unit.x, startY: unit.y };
      physrefs.set(unit, ref);
      refs.push(ref);
    }

    // Java L100-106 — layer change check (collisionLayer(); the spatial hash
    // is rebuilt every step, so a changed layer just lands in the new grid —
    // same resolved pairs as Java's layer-world move).
    ref.body.layer = collisionLayer(unit);
    // Java L110 — local = !net.client() || entity.isLocal() (singleplayer:
    // always true).
    ref.body.local = true;
    // Java L108-109 — capture the snapshot: `startX = body.x = entity.x`.
    ref.startX = ref.body.x = unit.x;
    ref.startY = ref.body.y = unit.y;
  }

  // 4. Java Logic.updateEntities L470-472 → EntityCollisions.java L122-127
  // (group.tree().fill + each(Hitboxc::updateLastPosition)) → HitboxComp.java
  // L41-46 — delta tracking at frame start, AFTER the push apply (see header).
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    const ps = unitPhysState(unit);
    ps.deltaX = unit.x - ps.lastX;
    ps.deltaY = unit.y - ps.lastY;
    ps.lastX = unit.x;
    ps.lastY = unit.y;
    ps.deltaLen = Math.hypot(ps.deltaX, ps.deltaY);
  }
}

// ---------------------------------------------------------------------------
// Per-unit physics state (TankComp/CrawlComp transients + GroundAI stuck)
// ---------------------------------------------------------------------------

/** Java transients merged: TankComp L26-30, CrawlComp L24-26, GroundAI L15-16. */
interface UnitPhysState {
  /** HitboxComp L15: lastX/lastY/deltaX/deltaY (per-frame displacement). */
  lastX: number;
  lastY: number;
  deltaX: number;
  deltaY: number;
  /** HitboxComp L52-54: len(deltaX, deltaY). */
  deltaLen: number;
  /** TankComp L29/L132: walked flag (set from moveAt/approach). */
  walked: boolean;
  /** TankComp L28: tread animation time (renderer wave consumes this). */
  treadTime: number;
  /** TankComp L26/L105 — wall-overlap slowdown multiplier. */
  lastSlowdown: number;
  /** TankComp L30 / CrawlComp L24 — last deep floor under the unit (drown). */
  lastDeepFloor: Block | null;
  /** CrawlComp L25/L100 — crawl slowdown multiplier. */
  lastCrawlSlowdown: number;
  /** Component identity (Java instanceof Tankc/Crawlc). */
  isTank: boolean;
  isCrawl: boolean;
}

const unitStates = new WeakMap<Unit, UnitPhysState>();

function unitPhysState(unit: Unit): UnitPhysState {
  let ps = unitStates.get(unit);
  if (ps === undefined) {
    const comps = unit.type.entityComponents;
    ps = {
      lastX: unit.x,
      lastY: unit.y,
      deltaX: 0,
      deltaY: 0,
      deltaLen: 0,
      walked: false,
      treadTime: 0,
      lastSlowdown: 1,
      lastDeepFloor: null,
      lastCrawlSlowdown: 1,
      isTank: comps.includes('Tankc'),
      isCrawl: comps.includes('Crawlc'),
    };
    unitStates.set(unit, ps);
  }
  return ps;
}

/**
 * TankComp.moveAt/approach hook (Java L130-143) — call when the unit moves in
 * a controlled manner. INSERTION POINT (unowned file entities/unit.ts): at the
 * top of Unit.moveAt() and Unit.approach(), `if (len > 0.001) markUnitWalked(this);`
 * — see the W10-C3 report for the exact lines.
 */
export function markUnitWalked(unit: Unit): void {
  unitPhysState(unit).walked = true;
}

// W17-R3: MechComp walked flag (MechComp.java L21/L26/L30 — set from
// Unit.moveAt/approach, consumed+cleared by MechComp.update each frame).
// Same flag the TankComp hooks above use; no unit is both Mechc and Tankc
// (UnitTypes.java L34-45), so the consume/reset is race-free.
export function consumeUnitWalked(unit: Unit): boolean {
  const ps = unitStates.get(unit);
  if (ps === undefined || !ps.walked) return false;
  ps.walked = false;
  return true;
}

/**
 * Floor-speed slowdown from tiles under the unit (Java TankComp.floorSpeedMultiplier
 * @Replace L115-121 × lastSlowdown; CrawlComp L35-40 × lastCrawlSlowdown).
 * INSERTION POINT (unowned file entities/unit.ts): floorSpeedMultiplier() return
 * becomes `mult * this.speedMultiplier * unitSlowdown(this)` — see the report.
 */
export function unitSlowdown(unit: Unit): number {
  const ps = unitStates.get(unit);
  if (ps === undefined) return 1;
  return ps.isCrawl ? ps.lastCrawlSlowdown : ps.lastSlowdown;
}

/**
 * Last deep floor under a tank/crawler (Java TankComp.drownFloor @Replace
 * L123-127 / CrawlComp.drownFloor L48-52) — for the drowning check.
 */
export function drownFloor(unit: Unit): Block | null {
  const ps = unitStates.get(unit);
  return ps === undefined ? null : ps.lastDeepFloor;
}

/** Tread animation accumulator (Java TankComp L107-112) — renderer wave hook. */
export function treadTime(unit: Unit): number {
  const ps = unitStates.get(unit);
  return ps === undefined ? 0 : ps.treadTime;
}

// ---------------------------------------------------------------------------
// ConstructBlock.deconstructFinish (Java: ConstructBlock.java L59-69)
// ---------------------------------------------------------------------------

/**
 * Tank-crushed unitMoveBreakable blocks (props) are deconstructed: break
 * effect + sound, BlockBuildEndEvent, then the tile goes to air.
 * W17-R3: exported — entities/legs.ts leg-splash crush (LegsComp.java
 * L199-201) calls the same ConstructBlock.deconstructFinish.
 */
export function deconstructFinish(tile: Tile, block: Block, builder: Unit): void {
  // Java: L63-66 — effect/sound gated on fog visibility (fog unported →
  // always visible, matching the rest of this port).
  if (block.breakEffect !== null) {
    runEffect(block.breakEffect, tile.drawx(), tile.drawy(), block.size, block.mapColor.packRgba());
  }
  if (block.breakSound !== null) {
    playSound(block.breakSound, tile.drawx(), tile.drawy(), 1, 1);
  }
  // Java: L67-68.
  Events.fire(new BlockBuildEndEvent(tile, builder, tile.team(), true, null));
  tile.remove();
}

// ---------------------------------------------------------------------------
// TankComp.update (Java: TankComp.java L33-113)
// ---------------------------------------------------------------------------

function updateTankPhysics(unit: Unit, ps: UnitPhysState): void {
  const type = unit.type;
  const tilesize = Vars.tilesize;

  // Java: L60-68 — instantly crush enemy 'fragile' blocks in the 8-neighborhood.
  if (type.crushFragile && !unit.disarmed) {
    for (let i = 0; i < 8; i++) {
      const offset = Geometry.d8[i];
      const other = world.buildWorld(unit.x + offset.x * tilesize, unit.y + offset.y * tilesize);
      if (other !== null && other.team !== unit.team && other.block !== null && other.block.crushFragile) {
        other.damage(999999999); // Java: other.damage(team, 999999999f)
      }
    }
  }

  // Java: L71 — tiles overlapping the tank (r from hitSize).
  const r = Math.max(Math.trunc((unit.hitSize * 0.75) / tilesize), 0);
  const total = (r * 2 + 1) * (r * 2 + 1);
  let solids = 0;
  let anyNonDeep = false;

  for (let dx = -r; dx <= r; dx++) {
    for (let dy = -r; dy <= r; dy++) {
      const t = world.tileWorld(unit.x + dx * tilesize, unit.y + dy * tilesize);
      if (t === null || t.solid()) solids++;

      if (t !== null && (t.floor as FloorBlock).isDeep?.() === true) {
        ps.lastDeepFloor = t.floor;
      } else {
        anyNonDeep = true;
      }

      // Java: L87-97 — crush damage to enemy buildings under the treads
      // (requires motion; radius 1 tile smaller than the slowdown scan).
      if (
        type.crushDamage > 0 && !unit.disarmed && (ps.walked || ps.deltaLen >= 0.01) && t !== null &&
        Math.max(Math.abs(dx), Math.abs(dy)) <= r - 1
      ) {
        if (t.build !== null && t.build.team !== unit.team) {
          // Java: t.build.damage(team, crushDamage * delta * crushDamageMultiplier
          //      * unitDamage(team) * ((speedMultiplier - 1) / 5 + 1))
          t.build.damage(
            type.crushDamage * Time.delta * t.block.crushDamageMultiplier *
            state.rules.unitDamage(unit.team) *
            ((unit.speedMultiplier - 1) / 5 + 1)
          );
        } else if (t.block.unitMoveBreakable) {
          deconstructFinish(t, t.block, unit);
        }
      }
    }
  }

  if (anyNonDeep) ps.lastDeepFloor = null;

  // Java: L105 — slowdown from the fraction of solid tiles under the tank
  // (plain Mathf.lerp — instant, NOT delta-scaled in Java).
  ps.lastSlowdown = Mathf.lerp(
    1, type.crawlSlowdown,
    Mathf.clamp(solids / total / type.crawlSlowdownFrac, 0, 1)
  );

  // Java: L107-112 — tread animation advances by distance walked.
  if (ps.walked) {
    ps.treadTime += ps.deltaLen;
    ps.walked = false;
  }
}

// ---------------------------------------------------------------------------
// CrawlComp.update (Java: CrawlComp.java L55-105)
// ---------------------------------------------------------------------------

function updateCrawlPhysics(unit: Unit, ps: UnitPhysState): void {
  const type = unit.type;
  const tilesize = Vars.tilesize;

  // Java: L56 — only while moving. moving() is VelComp L57-59
  // `!vel.isZero(0.01f)` — arc isZero(margin) compares SQUARED length
  // (Vec2.java L679-681: len2() < margin), i.e. speed >= 0.1 — NOT a
  // per-component 0.01 test (W21-B2 numeric fix).
  const moving = unit.vel.x * unit.vel.x + unit.vel.y * unit.vel.y >= 0.01;
  if (!moving) return;

  // Java: L59 — (int)max(0, hitSize / tilesize * 2f).
  const radius = Math.trunc(Math.max(0, (unit.hitSize / tilesize) * 2));
  let count = 0;
  let solids = 0;
  let deeps = 0;
  ps.lastDeepFloor = null;

  for (let cx = -radius; cx <= radius; cx++) {
    for (let cy = -radius; cy <= radius; cy++) {
      // Java: L66 — NOTE the vanilla comparison cx²+cy² <= radius (radius is
      // NOT squared upstream); replicated verbatim.
      if (cx * cx + cy * cy <= radius) {
        count++;
        const t = world.tileWorld(unit.x + cx * tilesize, unit.y + cy * tilesize);
        if (t !== null) {
          if (t.solid()) solids++;

          if ((t.floor as FloorBlock).isDeep?.() === true) {
            deeps++;
            ps.lastDeepFloor = t.floor;
          }

          // Java: L81-83 — crawlers deal plain crush damage under their body
          // (no crushDamageMultiplier, no disarmed check in vanilla).
          if (t.build !== null && t.build.team !== unit.team) {
            t.build.damage(type.crushDamage * Time.delta * state.rules.unitDamage(unit.team));
          }

          // Java: L85-87 — Fx.crawlDust with the floor color.
          if (chanceDelta(0.025)) {
            runEffect('crawlDust', t.worldx(), t.worldy(), 0, t.getFloorColor());
          }
        } else {
          solids++;
        }
      }
    }
  }

  // Java: L96-98 — drown only when >= 75% of the tiles below are deep.
  if (deeps / count < 0.75) ps.lastDeepFloor = null;

  // Java: L100 — crawl slowdown (Mathf.lerpDelta — delta-scaled, unlike tanks).
  ps.lastCrawlSlowdown = lerpDelta(
    1, type.crawlSlowdown,
    Mathf.clamp(solids / count / type.crawlSlowdownFrac, 0, 1)
  );
}

// ---------------------------------------------------------------------------
// Frame entry point
// ---------------------------------------------------------------------------
// W20-A8: the GroundAI stuck-detection interim proxy that used to live here
// (isGroundAI/isGroundStuck/updateGroundStuck, self-driven per frame) was
// removed — ai/types/ground-ai.ts has the full 1:1 GroundAI state machine
// (stuckTime/stuckX/stuckY + propagation, Java GroundAI.java L14-85), so the
// proxy had zero consumers and only burned per-frame bookkeeping.

/**
 * The frame-END half of the physics cycle (W27-D2 split, mirroring Java's
 * async structure): the per-unit TankComp/CrawlComp overlap updates (Java:
 * inside Groups.unit.update() during logic.update) followed by the
 * PhysicsWorld.update() resolution (Java: async threads during the frame;
 * here: synchronously after logic.update, on the physicsBegin() snapshot).
 * The pushes land on the bodies; physicsBegin() applies them next frame.
 *
 * WIRED (W27-D2): src/game/boot/launcher.ts calls this in
 * `update: () => { ... }` on the line AFTER `logic.update();` and calls
 * `physicsBegin()` on the line BEFORE it — the Java ClientLauncher.java
 * L256-262 positions (asyncCore.begin() before super.update(), asyncCore.end()
 * after it).
 *
 * Guard mirrors Java AsyncCore.end (L69): only while playing
 * (paused/menu/editor do not simulate, like vanilla).
 */
export function updatePhysics(_dt?: number): void {
  if (!state.isPlaying) return;

  // Component updates: Java runs TankComp/CrawlComp.update() inside
  // Groups.unit.update() (Logic.updateEntities L478-484), i.e. after the units
  // moved this frame and after the frame-start push apply — same relative
  // order here. (updateLastPosition moved to physicsBegin — Java L470-472.)
  const units = Groups.unit.all;
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    if (unit.dead || !unit.added) continue;

    const ps = unitPhysState(unit);

    if (ps.isTank) {
      updateTankPhysics(unit, ps);
    } else if (ps.isCrawl) {
      updateCrawlPhysics(unit, ps);
    }
  }

  // Java: PhysicsWorld.update (L186-251) — resolve overlaps on the bodies.
  // Java submits this per layer to background threads at the end of begin()
  // (L114-119) and waits at the next begin (L60-66); the single-threaded port
  // runs it here, after logic.update — pushes reach the units at the next
  // physicsBegin(), exactly the one-frame latency Java has.
  stepBodies();
}

/**
 * Java: PhysicsProcess.reset (v160.8 L127-134) + AsyncCore lifecycle (L24-38)
 * — clear all bodies/state on world load and full reset.
 */
export function resetPhysics(): void {
  refs.length = 0;
  for (const grid of layerGrids) grid.clear();
  // WeakMap entries die with their units; nothing else holds per-unit state.
}

// Java: AsyncCore constructor (L24-38) — WorldLoadEvent → init(), ResetEvent
// → reset(). init() only rebuilds the (bounds-less) broadphase here.
Events.on(WorldLoadEvent, () => resetPhysics());
Events.on(ResetEvent, () => resetPhysics());
