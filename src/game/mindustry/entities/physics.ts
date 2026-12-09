/**
 * Physics — unit collision physics pass. Port of mindustry/async/PhysicsProcess
 * (unit-vs-unit push-apart with mass-ratio separation) plus the tile-overlap
 * component updates that belong to the same "unit physics" domain in Java:
 * TankComp (crush damage, crushFragile plowing, wall slowdown, tread time) and
 * CrawlComp (crush damage, crawl slowdown, crawl dust), and the GroundAI
 * stuck-detection state machine.
 *
 * SOURCES (Java v159.7):
 *  - mindustry/async/PhysicsProcess.java (whole file) — layers, PhysicRef /
 *    PhysicsBody, spatial broadphase + push resolution with mass ratio, scl
 *    softening and random un-stack direction; driven by AsyncCore.
 *  - mindustry/async/AsyncCore.java L14-17, L25-38, L40-77 — process list and
 *    lifecycle: WorldLoadEvent → init(), ResetEvent → reset(), begin/end wrap
 *    the whole client frame, gated on state.isPlaying().
 *  - mindustry/ClientLauncher.java L254-260 — asyncCore.begin() before
 *    super.update(), asyncCore.end() after it.
 *  - mindustry/entities/comp/UnitComp.java L477-480 — collisionLayer().
 *  - mindustry/Vars.java L121 — unitCollisionRadiusScale = 0.6f.
 *  - mindustry/entities/comp/TankComp.java L26-143 — tank overlap update
 *    (crushFragile L60-68, crush damage L87-97, slowdown L105, treads L107-112).
 *  - mindustry/entities/comp/CrawlComp.java L55-105 — crawler overlap update
 *    (crush damage L81-83, dust L85-87, slowdown L100).
 *  - mindustry/entities/comp/HitboxComp.java L41-54 — updateLastPosition /
 *    deltaLen tracking (invoked per frame from EntityCollisions.java L123-131).
 *  - mindustry/ai/types/GroundAI.java L14-85 — stuckTime/stuckX/stuckY,
 *    stuckRange = tilesize * 1.5f (L18), threshold (L24), crossing propagation
 *    to nearby GroundAI units (L63-81), reset semantics (L77-84).
 *  - mindustry/world/blocks/ConstructBlock.java L59-69 — deconstructFinish
 *    (break effect/sound → BlockBuildEndEvent → tile.remove()).
 *
 * DEVIATIONS (documented; all resolution math is 1:1):
 *  - Threading/timing: Java splits begin() (capture) / process() (background
 *    thread) / end() (apply) around the entire frame update. The web port is
 *    single-threaded: updatePhysics() runs the whole cycle in ONE call, placed
 *    after logic.update() in the frame chain (see report insertion point).
 *    Positions are captured post-update instead of pre-update — strictly
 *    fresher, same overlap math, identical convergence.
 *  - Broadphase: Java uses one QuadTree per layer (PhysicsWorld.trees); this
 *    port uses a per-layer uniform spatial hash (32px cells). The candidate
 *    set of an AABB query is identical, and the resolution loop iterates
 *    bodies in the same insertion order Java's `bodies` Seq maintains, so
 *    resolved pairs and the `collided` one-pass skip behave 1:1.
 *  - The TankComp `walked` flag is set from Unit.moveAt()/approach() in Java;
 *    entities/unit.ts is not owned by this wave — the one-line hook is
 *    `markUnitWalked(this)` (exact positions in the W10-C3 report). Until it
 *    lands, tanks only crush while actually moving (deltaLen >= 0.01).
 *  - The tank/crawl slowdown multiplies UnitComp.floorSpeedMultiplier via a
 *    @Replace in Java; the one-line hook `unitSlowdown(this)` for
 *    entities/unit.ts floorSpeedMultiplier() is in the report.
 *  - Crawl segment child units (SegmentComp, collisionLayer -1) are not
 *    spawned by the port yet; the head unit carries the update. The port
 *    already excludes future segments via the layer < 0 guard, like Java.
 *  - Tank tread dust/sound (TankComp L34-55) is a visual/audio concern and
 *    stays with the renderer wave; treadTime is tracked here for it.
 *  - GroundAI itself is W10-C4 territory. The stuck state machine is fully
 *    ported and self-driven for AI ground units; `updateGroundStuck(unit,
 *    moved)` + `isGroundStuck(unit)` are exported so C4's GroundAI can drive
 *    them with the exact `moved` flag (Java's is "decided to move", the
 *    interim proxy here is velocity/delta-based).
 *  - AvoidanceProcess (flow-field unit avoidance) is NOT ported here: it has
 *    no consumer until the pathfinder grows avoidance fields (pathfinder.ts
 *    header explicitly lists them as unported). See W10-C3 report.
 */
import { Time } from '../../arc/util/time';
import { Mathf } from '../../arc/util/math';
import { state } from '../core/state';
import { Events, ResetEvent, WorldLoadEvent, BlockBuildEndEvent } from '../core/events';
import { Vars } from '../core/vars';
import { Groups } from './groups';
import { world } from '../world/world';
import { Geometry, type FloorBlock, type Tile } from '../world/tile';
import type { Block } from '../world/block';
import { lerpDelta, chanceDelta, runEffect, playSound } from '../world/blocks/behavior-bridge';
import type { Unit } from './unit';

// ---------------------------------------------------------------------------
// Constants (Java: PhysicsProcess.java L13-18, Vars.java L121, L125)
// ---------------------------------------------------------------------------

/** Java: PhysicsProcess.layers. */
export const layers = 4;
// Java: PhysicsProcess.java L14-18
export const layerGround = 0;
export const layerLegs = 1;
export const layerFlying = 2;
export const layerUnderwater = 3;

/** Java: Vars.java L121 — `public static final float unitCollisionRadiusScale = 0.6f;` */
export const unitCollisionRadiusScale = 0.6;

/** Java: PhysicsProcess.PhysicsWorld scl (L125) — movement softening divisor. */
const pushScl = 1.25;

/** Java: PhysicsWorld uses per-layer QuadTrees; this port uses spatial hash cells. */
const cellSize = 32;

// ---------------------------------------------------------------------------
// Collision layer (Java: UnitComp.java L477-480)
// ---------------------------------------------------------------------------

/**
 * The collision layer to use for unit physics (Java UnitComp.collisionLayer).
 * Legged units with legPhysicsLayer sit on the legs layer, other grounded
 * units on the ground layer, flyers on the flying layer. (Java
 * UnderwaterMoveComp overrides this to layerUnderwater; no vanilla v159.7
 * unit uses it. SegmentComp returns -1 for child segments.)
 */
export function collisionLayer(unit: Unit): number {
  // Java: type.allowLegStep && type.legPhysicsLayer ? layerLegs
  //       : isGrounded() ? layerGround : PhysicsProcess.layerFlying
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

/** Java: PhysicsProcess.PhysicRef (L111-120). */
interface PhysicRef {
  unit: Unit;
  body: PhysicsBody;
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
 * Java: PhysicsWorld.update L163-206 — resolve overlaps for every local body
 * against same-layer candidates, in bodies insertion order.
 */
function stepBodies(): void {
  for (const grid of layerGrids) grid.clear();

  // Java: process() L74-78 force-sets body position from the captured ref
  // position; the single-call port captures the current position instead.
  // Java: update L156-161 — reset collided, insert into the layer tree.
  for (const ref of refs) {
    const body = ref.body;
    body.x = ref.unit.x;
    body.y = ref.unit.y;
    body.collided = false;
    if (body.layer >= 0) insertBody(body);
  }

  queryStamp++;
  const candidates: PhysicsBody[] = [];

  for (const ref of refs) {
    const body = ref.body;
    // Java: L166 — clients only resolve their local body; the port is
    // singleplayer, so every body is local. layer < 0 = never collides
    // (segment children, Java SegmentComp L98).
    if (!body.local || body.layer < 0) continue;

    // Java: L168-171 — hitbox rect intersect against the layer tree. The
    // spatial hash returns the same AABB-overlap candidate set (a shared
    // cell is necessary for overlapping AABBs), deduped by stamp.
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

    for (let j = 0; j < candidates.length; j++) {
      const other = candidates[j];
      // Java: L178 — skip self and bodies already resolved as the outer loop.
      if (other === body || other.collided) continue;

      const rs = body.radius + other.radius;
      const dx = body.x - other.x;
      const dy = body.y - other.y;
      const dst = Math.sqrt(dx * dx + dy * dy);

      if (dst < rs) {
        let vx: number;
        let vy: number;
        if (dx === 0 && dy === 0) {
          // Java: L186-187 — exact stacked bodies move apart in a random
          // direction (arc Vec2.isZero() is an exact == 0 test, Vec2.java
          // L674-676; rand.random(360f) → uniform angle).
          const ang = Math.random() * 360;
          vx = Mathf.cosDeg(ang) * (rs - dst);
          vy = Mathf.sinDeg(ang) * (rs - dst);
        } else {
          // Java: L188-189 — vec.setLength(rs - dst).
          const s = (rs - dst) / dst;
          vx = dx * s;
          vy = dy * s;
        }

        // Java: L192-193 — mass ratio split.
        const ms = body.mass + other.mass;
        const m1 = other.mass / ms;
        const m2 = body.mass / ms;

        // Java: L196-202 — the outer body always moves; the other body only
        // when local (always true here), softened by scl.
        body.x += (vx * m1) / pushScl;
        body.y += (vy * m1) / pushScl;
        other.x -= (vx * m2) / pushScl;
        other.y -= (vy * m2) / pushScl;
      }
    }
    // Java: L205 — this body has been resolved; later bodies skip it.
    body.collided = true;
  }
}

/** Java: PhysicsProcess.begin (L26-67) — sync the ref/body list with Groups.unit. */
function beginPhysics(): void {
  // Java: L31-38 — remove stale entities.
  for (let i = refs.length - 1; i >= 0; i--) {
    const ref = refs[i];
    if (!ref.unit.added) {
      physrefs.delete(ref.unit);
      refs.splice(i, 1);
    }
  }

  // Java: L41-66 — assign bodies to units without one, refresh layer/local.
  const units = Groups.unit.all;
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    // Java: entity == null || entity.type == null || !entity.type.physics
    if (!unit.type.physics) continue;

    let ref = physrefs.get(unit);
    if (ref === undefined) {
      // Java: L45-49 — body mass/radius are captured ONCE at creation.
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
      ref = { unit, body };
      physrefs.set(unit, ref);
      refs.push(ref);
    }

    // Java: L62-65.
    ref.body.layer = collisionLayer(unit);
    ref.body.local = true; // singleplayer: local = !net.client() (Java L28)
  }
}

/** Java: PhysicsProcess.end (L84-94) — apply accumulated pushes via move(). */
function endPhysics(): void {
  for (let i = 0; i < refs.length; i++) {
    const ref = refs[i];
    ref.unit.move(ref.body.x - ref.unit.x, ref.body.y - ref.unit.y);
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
  /** GroundAI L15-16. */
  stuckTime: number;
  stuckX: number;
  stuckY: number;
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
      stuckTime: 0,
      stuckX: -999,
      stuckY: -999,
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

  // Java: L56 — only while moving (VelComp.moving = !vel.isZero(0.01f),
  // arc per-component |v| < 0.01 test).
  const moving = Math.abs(unit.vel.x) >= 0.01 || Math.abs(unit.vel.y) >= 0.01;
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
// GroundAI stuck detection (Java: GroundAI.java L14-85)
// ---------------------------------------------------------------------------

/** Java: GroundAI L18 — `static final float stuckRange = tilesize * 1.5f;` */
function stuckRange(): number {
  return Vars.tilesize * 1.5;
}

/**
 * GroundAI eligibility stand-in (Java: `controller instanceof GroundAI`)
 * until the AI wave (W10-C4) ports the real controllers: AI-controlled
 * ground units whose default controller is the ground AI.
 */
export function isGroundAI(unit: Unit): boolean {
  return !unit.isPlayer() && unit.type.aiControllerName === 'ground' && unit.isGrounded();
}

/** Java: GroundAI L24 — stuck threshold in ticks. */
function stuckThreshold(unit: Unit): number {
  return Math.max(1, (stuckRange() * 2) / unit.type.speed);
}

/** Whether this unit currently counts as stuck (Java: pathfind avoidance arg, L54). */
export function isGroundStuck(unit: Unit): boolean {
  const ps = unitStates.get(unit);
  return ps !== undefined && ps.stuckTime >= stuckThreshold(unit);
}

/**
 * GroundAI.updateMovement stuck bookkeeping (Java: GroundAI.java L63-84).
 * `moved` is Java's "the AI decided to move this frame" flag; until C4 wires
 * the real GroundAI, updatePhysics() self-drives this with a velocity /
 * displacement proxy.
 */
export function updateGroundStuck(unit: Unit, moved: boolean): void {
  const ps = unitPhysState(unit);
  const range = stuckRange();
  const threshold = stuckThreshold(unit);

  if (moved) {
    if (unit.within(ps.stuckX, ps.stuckY, range)) {
      ps.stuckTime += Time.delta;
      // Java: L67 — fire once, when the threshold is crossed.
      if (ps.stuckTime - Time.delta < threshold && ps.stuckTime >= threshold) {
        // Java: L68-75 — propagate the stuck state to stacked teammates so
        // they all start avoiding instead of grinding against each other.
        const radius = unit.hitSize * unitCollisionRadiusScale * 2;
        // Java Units.nearby(team, x, y, radius, cons) uses radius as a
        // half-extent; the port's nearby() takes the full square size.
        Groups.unit.nearby(unit.team, unit.x, unit.y, radius * 2, (other) => {
          if (
            other !== unit && isGroundAI(other) &&
            other.within(unit.x, unit.y, radius + other.hitSize * unitCollisionRadiusScale)
          ) {
            const ops = unitPhysState(other);
            ops.stuckX = other.x;
            ops.stuckY = other.y;
            ops.stuckTime = Math.max(1, (range * 2) / other.type.speed) + 1;
          }
        });
      }
    } else {
      // Java: L77-81 — moved out of the anchor range: re-anchor.
      ps.stuckX = unit.x;
      ps.stuckY = unit.y;
      ps.stuckTime = 0;
    }
  } else {
    // Java: L82-84.
    ps.stuckTime = 0;
  }
}

// ---------------------------------------------------------------------------
// Frame entry point
// ---------------------------------------------------------------------------

/**
 * One frame of unit physics — the merge of AsyncCore.begin() → (frame) →
 * AsyncCore.end() for PhysicsProcess, plus the per-unit TankComp/CrawlComp
 * overlap updates and the GroundAI stuck bookkeeping.
 *
 * INSERTION (unowned file, orchestrator applies — see W10-C3 report):
 *   src/game/boot/launcher.ts, inside `update: () => { ... }`, the line
 *   AFTER `logic.update();`:
 *     updatePhysics();
 *
 * Guard mirrors Java AsyncCore.begin/end (L41, L69): only while playing
 * (paused/menu/editor do not simulate, like vanilla).
 */
export function updatePhysics(_dt?: number): void {
  if (!state.isPlaying) return;

  // Component updates first: Java runs TankComp/CrawlComp.update() inside
  // Groups.unit.update() (Logic.updateEntities) and applies the physics
  // pushes afterwards in asyncCore.end() — same relative order here.
  const units = Groups.unit.all;
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    if (unit.dead || !unit.added) continue;

    const ps = unitPhysState(unit);

    // Java: HitboxComp.updateLastPosition (EntityCollisions.java L127-130).
    ps.deltaX = unit.x - ps.lastX;
    ps.deltaY = unit.y - ps.lastY;
    ps.lastX = unit.x;
    ps.lastY = unit.y;
    ps.deltaLen = Math.hypot(ps.deltaX, ps.deltaY);

    if (ps.isTank) {
      updateTankPhysics(unit, ps);
    } else if (ps.isCrawl) {
      updateCrawlPhysics(unit, ps);
    }

    if (isGroundAI(unit)) {
      // Proxy for Java GroundAI's `moved` decision flag (see header): a
      // unit trying to move keeps velocity, even when the push-apart
      // physics cancels its displacement.
      updateGroundStuck(unit, Math.abs(unit.vel.x) >= 0.01 || Math.abs(unit.vel.y) >= 0.01 || ps.deltaLen >= 0.01);
    }
  }

  // PhysicsProcess begin → process → end (merged; see DEVIATIONS).
  beginPhysics();
  stepBodies();
  endPhysics();
}

/**
 * Java: PhysicsProcess.reset (L96-102) + AsyncCore lifecycle (L25-38) —
 * clear all bodies/state on world load and full reset.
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
