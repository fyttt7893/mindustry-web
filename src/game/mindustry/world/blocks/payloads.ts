/**
 * payloads.ts — 1:1 port of the mindustry.world.blocks.payloads CORE family
 * (v159.7 @ c9686eb5). Payloads are units/blocks carried as cargo — the base
 * of the Erekir unit progression (units are produced as payloads, moved on
 * payload conveyors, upgraded in reconstructors).
 *
 * Java sources (all in mindustry/world/blocks/payloads/):
 *   Payload.java            — the Payload interface + static write/read
 *   UnitPayload.java        — unit cargo (dump = spawn, draw = unit sprite)
 *   BuildPayload.java       — block cargo (wraps a Building, place() on tile)
 *   PayloadBlock.java       — PayloadBlockBuild: carry / move-in / move-out
 *                             state machine (payVector / payRotation) + blends
 *   PayloadConveyor.java    — timed step transport (payload-conveyor,
 *                             reinforced-payload-conveyor)
 *   PayloadRouter.java      — sorting router (payload-router,
 *                             reinforced-payload-router)
 *   PayloadSource.java      — sandbox source: spawns any unit/block payload
 *   PayloadVoid.java        — sandbox void: deletes payloads
 *   PayloadDeconstructor.java — small-deconstructor / deconstructor: progress
 *                             deconstruction → item refund via accum buffer
 * plus the BuildingComp payload members they rely on:
 *   BuildingComp.java L702-721 (handleUnitPayload), L735-737 (payloadCheck),
 *   L825-835 (movePayload), L842-860 (dumpPayload to proximity).
 *
 * NOT ported here (later waves — see W10-B2 report): Constructor /
 * BlockProducer (block assemblers), PayloadLoader / PayloadUnloader,
 * PayloadMassDriver (+large), UnitAssembler (+modules) and the unit-side carry
 * system (entities/comp/PayloadComp.java — units as payload carriers).
 *
 * Port deviations (documented inline, all cited):
 *  - regions: Java TextureRegion fields resolve lazily by NAME (atlas lookup
 *    at draw time) with PayloadBlock.findFactoryRegion's fallback chain
 *    (name+suf → factory{suf}-{size}{regionSuffix}; the mod branch is dropped).
 *  - UnitPayload.draw: unitrenderer's single-unit draw is private (renderer
 *    wave), so the elevation=0 body subset (outline+body+cell) is drawn here
 *    (Java: unit.type.draw(unit) — UnitPayload.java L156-159).
 *  - Puddles.deposit for the PayloadDeconstructor liquid dump (L149-152) — ported
 *    (W11-F1); the stale "puddles not ported" skip was removed.
 *  - UnitUnloadEvent / Units.notifyUnitSpawn / NetServer.syncBuilding — no
 *    event/net hooks yet; skipped.
 *  - UnitType.getTotalRequirements()/getBuildTime() (content/units.ts is
 *    D2-owned) are ported HERE as module functions reading the reconstructor
 *    ConsumeItems consumers + unit-factory plan stats (Java UnitType.java
 *    L1311-1393).
 *  - ItemSelection.buildTable config UI for source/router needs the shared
 *    ui/blockconfig.ts dispatch (not owned) — exact patch in the report.
 */
import { Mathf, Vec2 } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Reads, Writes } from '@/game/arc/util/io';
import { Color } from '@/game/arc/graphics/color';
import { Draw, Lines } from '@/game/arc/graphics/batch';
import { Core } from '@/game/core';
import { TextureRegion } from '@/game/arc/graphics/region';
import { content, ContentType, ContentTypeAll } from '@/game/mindustry/core/content';
import type { UnlockableContent } from '@/game/mindustry/core/content';
import { state } from '@/game/mindustry/core/state';
import { Team } from '@/game/mindustry/core/teams';
import { Vars } from '@/game/mindustry/core/vars';
import { world } from '../world';
import { Geometry, emptyTile } from '../tile';
import type { Tile, FloorBlock } from '../tile';
import { Building } from '../building';
import type { Block } from '../block';
import { ConsumeItems, ConsumePower } from '../block';
import { ItemStack } from '../../type/types';
import type { Item, Liquid } from '../../type/types';
import { Layer, drawZ } from '@/game/mindustry/graphics/layer';
import { queueZDraw } from '@/game/mindustry/graphics/blockrenderer'; // W21-B1: payload z-order (Layer.blockOver queue)
import { Drawf as GfxDrawf } from '@/game/mindustry/graphics/drawf'; // W17-A10: canonical Drawf.construct (alias: legacy Drawf stub imported below)
import { Groups } from '../../entities/groups';
import { Unit } from '../../entities/unit';
import type { UnitType } from '../../content/units';
import { UnitTypes } from '../../content/units';
import { CoreBlockDef } from '../../content/blocks-def';
import { Fx, Drawf, Pal } from '../../entities/effects';
import { Puddles } from '../../entities/puddles';
import { unitClassId } from '../../io/entityio';
import { LAccess, LAccessE, ContentLike } from '../../logic/logic';
import {
  angleTo,
  canDraw,
  findRegion,
  moveTowardAngle,
  playSound,
  runEffect,
  st,
  trnsx,
  trnsy,
  BehaviorBuild,
} from './behavior-bridge';

const tilesize = Vars.tilesize;

// ===========================================================================
// arc helpers not (yet) in the shared arc port — exact arc sources
// ===========================================================================

/** arc Vec2.approach(target, alpha) — Vec2.java L525-539. */
function approachVec(v: Vec2, tx: number, ty: number, alpha: number): void {
  const dx = v.x - tx, dy = v.y - ty;
  const alpha2 = alpha * alpha;
  const len2 = dx * dx + dy * dy;
  if (len2 > alpha2) {
    const scl = Math.sqrt(alpha2 / len2);
    v.x -= dx * scl;
    v.y -= dy * scl;
  } else {
    v.set(tx, ty);
  }
}

/** arc Vec2.clamp(minx, miny, maxx, maxy) — Vec2.java L318-322. */
function clampVec(v: Vec2, minx: number, miny: number, maxx: number, maxy: number): void {
  v.x = Mathf.clamp(v.x, minx, maxx);
  v.y = Mathf.clamp(v.y, miny, maxy);
}

/** arc Vec2.isZero(margin) — Vec2.java L679-681 (len2 < margin). */
function isZeroMargin(v: Vec2, margin: number): boolean {
  return v.len2() < margin;
}

/** arc Position.within — dst² ≤ dst². */
function withinPoint(x: number, y: number, px: number, py: number, dst: number): boolean {
  const dx = x - px, dy = y - py;
  return dx * dx + dy * dy <= dst * dst;
}

/** arc Mathf.slerp(deg, deg, progress) — Mathf.java L455-458. */
function slerpDeg(fromDegrees: number, toDegrees: number, progress: number): number {
  const delta = Mathf.mod(toDegrees - fromDegrees + 360 + 180, 360) - 180;
  return Mathf.mod(fromDegrees + delta * progress + 360, 360);
}

/** arc Mathf.slerpDelta — Mathf.java L460-462. */
function slerpDelta(from: number, to: number, progress: number): number {
  return slerpDeg(from, to, Mathf.clamp(progress * Time.delta, 0, 1));
}

/** arc Interp.pow5 = Pow(5) — Interp.java L44 + L103-106. */
function pow5(a: number): number {
  if (a <= 0.5) return Math.pow(a * 2, 5) / 2;
  return Math.pow((a - 1) * 2, 5) / 2 + 1;
}

/** arc Interp.pow5In = PowIn(5) — Interp.java L45 + L118-121. */
function pow5In(a: number): number {
  return Math.pow(a, 5);
}

/** arc Interp.exp5Out = ExpOut(2, 5) — Interp.java L57 + L167-175. */
function exp5Out(a: number): number {
  // Exp base 2, power 5: min = 2^-5, scale = 1/(1-min)
  const min = Math.pow(2, -5);
  const scale = 1 / (1 - min);
  return 1 - (Math.pow(2, -5 * a) - min) * scale;
}

/** mindustry iconSmall — Vars.java L139: `iconSmall = 8*3f` = 24 (no Scl on desktop). */
const ICON_SMALL = 24;

// ===========================================================================
// stat interfaces (populated by content/blocks-def.ts payload carriers)
// ===========================================================================

/** PayloadBlock.java L18-20 fields. */
export interface PayloadBlockStats {
  payloadSpeed?: number;
  payloadRotateSpeed?: number;
  regionSuffix?: string;
}

/** PayloadConveyor.java L21-26 fields. */
export interface PayloadConveyorStats extends PayloadBlockStats {
  moveTime?: number;
  moveForce?: number;
  payloadLimit?: number;
  pushUnits?: boolean;
}

/** PayloadRouter.java L24. */
export interface PayloadRouterStats extends PayloadConveyorStats {
  invert?: boolean;
}

/** PayloadDeconstructor.java L18-20 fields. */
export interface PayloadDeconstructorStats extends PayloadBlockStats {
  maxPayloadSize?: number;
  deconstructSpeed?: number;
  dumpRate?: number;
}

// ===========================================================================
// Payload — mindustry.world.blocks.payloads.Payload (interface, L15-113)
// ===========================================================================

/** Payload.java L16 — payloadUnit = 0. */
export const payloadUnit = 0;
/** Payload.java L16 — payloadBlock = 1. */
export const payloadBlock = 1;

/** Payload.java — the payload interface. */
export interface Payload {
  /** Sets this payload's position on the map. */
  set(x: number, y: number, rotation: number): void;
  /** Draws this payload at its position. */
  draw(): void;
  drawShadow(alpha: number): void;
  /** @return hitbox size of the payload. */
  size(): number;
  x(): number;
  y(): number;
  /** @return the items needed to make this payload; may be empty. */
  requirements(): ItemStack[];
  /** @return the time taken to build this payload. */
  buildTime(): number;
  contentEquals(other: Payload): boolean;
  /** Update this payload inside a container unit or building (either null). */
  update(unitHolder: Unit | null, buildingHolder: Building | null): void;
  /** @return whether this payload was dumped. */
  dump(): boolean;
  /** @return whether this payload fits in a given size (Payload.java L50-52). */
  fits(s: number): boolean;
  /** @return rotation of this payload (Payload.java L55-57). */
  rotation(): number;
  destroyed(): void;
  /** Writes the payload for saving. */
  write(write: Writes): void;
  /** @return icon region name describing the contents. */
  icon(): string;
  /** @return content describing this payload (block or unit). */
  content(): UnlockableContent;
  remove(): void;
}

/** Payload.write(Payload, Writes) — Payload.java L82-89. */
export function writePayload(payload: Payload | null, write: Writes): void {
  if (payload === null) {
    write.bool(false);
  } else {
    write.bool(true);
    payload.write(write);
  }
}

/**
 * Payload.read(Reads) — Payload.java L93-113. The unit branch uses the
 * port-reserved unit class id (io/entityio.ts — desktop saves' generated
 * class ids are unknown here, matching the entity-region convention).
 */
export function readPayload(read: Reads): Payload | null {
  const exists = read.bool();
  if (!exists) return null;

  const type = read.b();
  if (type === payloadBlock) {
    const block = content.get<Block>(ContentType.block, read.s());
    if (block === undefined) return null;
    const payload = new BuildPayload(block, Team.derelict);
    const version = read.b();
    payload.build.readAll(read, version);
    payload.build.tile = emptyTile;
    return payload;
  } else if (type === payloadUnit) {
    const id = read.b();
    if (id !== unitClassId) return null; // unknown entity type: payload dropped
    const unit = new Unit(UnitTypes.alpha, Team.derelict);
    unit.mounts = []; // fresh entities hold no mounts (entityio convention)
    unit.read(read);
    return new UnitPayload(unit);
  }
  return null;
}

// ===========================================================================
// unit requirement resolution — UnitType.java L1311-1393 (getBuildTime /
// getTotalRequirements / getRequirements), ported HERE because
// content/units.ts is D2-owned. Reads the plan/consumer stats the content
// wave registered (ReconstructorBlock.upgrades + consumeItems, UnitFactory
// plans).
// ===========================================================================

/** Reconstructor stats shape (blocks-def.ts ReconstructorBlock). */
interface ReconstructorLike extends Block {
  upgrades?: [string, string][];
}

/** UnitFactory stats shape (blocks-def.ts UnitFactoryBlock). */
interface UnitFactoryLike extends Block {
  plans?: { unit: string; time: number; requirements: ItemStack[] }[];
}

/** The ConsumeItems of a block (post-init consumers or the pre-init builder). */
function consumeItemsOf(block: Block): ItemStack[] | null {
  const ci = block.consumers.find((c) => c instanceof ConsumeItems) as ConsumeItems | undefined;
  if (ci !== undefined) return ci.items;
  // pre-init fallback: the consumer builder (world/block.ts consumeBuilder)
  const builder = (block as unknown as { consumeBuilder?: ConsumeItems[] }).consumeBuilder;
  if (builder !== undefined) {
    for (const c of builder) if (c instanceof ConsumeItems) return c.items;
  }
  return null;
}

/** Java UnitType.getRequirements result (requirements + previous unit name). */
function unitRequirements(typeName: string): { reqs: ItemStack[] | null; prev: string | null } {
  // find reconstructor whose upgrades produce this unit (L1347-1356)
  for (const b of content.byType(ContentType.block) as Block[]) {
    const rec = b as ReconstructorLike;
    if (rec.upgrades === undefined || rec.upgrades.length === 0) continue;
    for (const [from, to] of rec.upgrades) {
      if (to !== typeName) continue;
      const items = consumeItemsOf(b);
      if (items !== null) {
        return { reqs: items, prev: from };
      }
    }
  }
  // find a factory plan producing this unit (L1358-1366). Structural guard:
  // UnitAssembler blocks also carry `plans`, but with PayloadStack entries
  // ({unit|block, amount}) — those belong to the assembler branch below.
  for (const b of content.byType(ContentType.block) as Block[]) {
    const factory = b as UnitFactoryLike;
    if (factory.plans === undefined) continue;
    for (const plan of factory.plans) {
      if (plan.unit === typeName
        && plan.requirements.every((s) => (s as unknown as { item?: unknown }).item != null)) {
        return { reqs: plan.requirements, prev: null };
      }
    }
  }
  // find an assembler plan producing this unit (UnitType.java L1368-1387,
  // W20-A6): PayloadStacks are expanded — block payloads contribute their
  // build requirements × amount, unit payloads contribute that unit's TOTAL
  // requirements × amount (ItemSeq.add sums duplicates; prevReturn is NOT
  // set for assemblers — the unit expansion happens inline).
  for (const b of content.byType(ContentType.block) as Block[]) {
    const assembler = b as unknown as {
      plans?: { unit: string; requirements: { unit?: string; block?: string; amount: number }[] }[];
    };
    if (assembler.plans === undefined) continue;
    const plan = assembler.plans.find((p) => p.unit === typeName);
    if (plan == null) continue;
    const seq = new Map<Item, number>();
    const addAll = (stacks: ItemStack[], times: number): void => {
      for (const s of stacks) seq.set(s.item, (seq.get(s.item) ?? 0) + s.amount * times);
    };
    for (const stack of plan.requirements) {
      if (stack.block !== undefined) {
        const block = content.getByName<Block>(ContentType.block, stack.block);
        if (block != null) addAll(block.requirements, stack.amount);
      } else if (stack.unit !== undefined) {
        addAll(unitTotalRequirements(stack.unit), stack.amount);
      }
    }
    return { reqs: [...seq.entries()].map(([item, amount]) => new ItemStack(item, amount)), prev: null };
  }
  return { reqs: null, prev: null };
}

const unitRequirementCache = new Map<string, ItemStack[]>();
const unitBuildTimeCache = new Map<string, number>();

/** Java UnitType.getTotalRequirements (L1318-1342) — includes reconstructor steps. */
export function unitTotalRequirements(typeName: string): ItemStack[] {
  const cached = unitRequirementCache.get(typeName);
  if (cached !== undefined) return cached;

  // guard against circular reconstructor chains (L1325: totalRequirements = empty first)
  unitRequirementCache.set(typeName, ItemStack.empty);

  const { reqs, prev } = unitRequirements(typeName);
  let result: ItemStack[] = ItemStack.empty;
  if (reqs !== null) {
    // ItemSeq add (types.ts ItemSeq.add sums per item)
    const seq = new Map<Item, number>();
    const addAll = (stacks: ItemStack[]): void => {
      for (const s of stacks) seq.set(s.item, (seq.get(s.item) ?? 0) + s.amount);
    };
    addAll(reqs);
    if (prev !== null) {
      addAll(unitTotalRequirements(prev));
    }
    result = [...seq.entries()].map(([item, amount]) => new ItemStack(item, amount));
  }

  unitRequirementCache.set(typeName, result);
  return result;
}

/** Java UnitType.getBuildTime (L1312-1315): Σ stack.item.cost × amount. */
export function unitBuildTime(typeName: string): number {
  const cached = unitBuildTimeCache.get(typeName);
  if (cached !== undefined) return cached;
  let t = 0;
  for (const stack of unitTotalRequirements(typeName)) {
    t += stack.item.cost * stack.amount;
  }
  unitBuildTimeCache.set(typeName, t);
  return t;
}

// ===========================================================================
// UnitPayload — UnitPayload.java
// ===========================================================================

/** Java UnitPayload.overlayDuration. */
const OVERLAY_DURATION = 40;

/** UnitPayload.java L22-184. */
export class UnitPayload implements Payload {
  unit: Unit;
  overlayTime = 0;
  overlayRegion: string | null = null;

  constructor(unit: Unit) {
    this.unit = unit;
  }

  /** Flashes a red overlay region — UnitPayload.java L34-37. */
  showOverlay(icon: string | null): void {
    this.overlayRegion = icon;
    this.overlayTime = 1;
  }

  // Payload.java L50-52 fits()
  fits(s: number): boolean {
    return this.size() / tilesize <= s;
  }

  rotation(): number {
    return this.unit.rotation;
  }

  contentEquals(other: Payload): boolean {
    // Java L46-48
    return other instanceof UnitPayload && other.unit.type === this.unit.type;
  }

  update(_unitHolder: Unit | null, _buildingHolder: Building | null): void {
    // Java L51-53: unit.type.updatePayload(...) — payload-held units don't
    // tick in this port (no PayloadComp controller state); no-op.
  }

  content(): UnlockableContent {
    return this.unit.type;
  }

  requirements(): ItemStack[] {
    // Java L61-63
    return unitTotalRequirements(this.unit.type.name);
  }

  buildTime(): number {
    // Java L66-68
    return unitBuildTime(this.unit.type.name);
  }

  write(write: Writes): void {
    // Java L71-75
    write.b(payloadUnit);
    write.b(unitClassId);
    this.unit.write(write);
  }

  set(x: number, y: number, rotation: number): void {
    // Java L78-81 (UnitComp.set)
    this.unit.x = x;
    this.unit.y = y;
    this.unit.rotation = rotation;
  }

  x(): number {
    return this.unit.x;
  }

  y(): number {
    return this.unit.y;
  }

  size(): number {
    // Java L99-101
    return this.unit.hitSize;
  }

  dump(): boolean {
    // Java UnitPayload.dump L104-141
    if (this.unit.type == null) return true;

    if (!canCreateUnit(this.unit.team, this.unit.type)) {
      this.overlayTime = 1;
      this.overlayRegion = null;
      return false;
    }

    // check if unit can be dumped here — Java L115-123 uses the unit's
    // solidity() predicate: naval hulls get waterSolid (blocked by LAND too),
    // other grounded units get solid. WaterMoveComp.java L63-67 +
    // EntityCollisions.java L138-146.
    if (this.unit.isGrounded() && !this.unit.type.hovering) {
      const tx = Math.floor((this.unit.x + trnsx(this.unit.rotation, 1)) / tilesize);
      const ty = Math.floor((this.unit.y + trnsy(this.unit.rotation, 1)) / tilesize);
      const tile = world.tile(tx, ty);
      const solidHere = this.unit.type.naval
        ? tile === null || tile.solid() || !((tile.floor as FloorBlock).isLiquid ?? false)
        : world.solid(tx, ty);
      if (solidHere) return false;
    }

    // cannot dump when there's a lot of overlap going on (L126-128)
    if (!this.unit.type.flying && countUnits(
      this.unit.x, this.unit.y, this.unit.hitSize * 0.7 * 1.05, // physicSize() = hitSize*0.7 (UnitComp.java L169-171)
      (o) => o.isGrounded() && o.type.allowLegStep === this.unit.type.allowLegStep,
    ) > 0) {
      return false;
    }

    // prevents stacking (L134)
    this.unit.vel.x += Mathf.range(0.5);
    this.unit.vel.y += Mathf.range(0.5);
    this.unit.add();
    // Java: unit.unloaded(); UnitUnloadEvent; Units.notifyUnitSpawn — not ported
    return true;
  }

  drawShadow(alpha: number): void {
    // Java L144-149: unit.type.drawSoftShadow(unit, alpha) — the renderer
    // wave's soft shadow blob (unitrenderer deviation, same shape)
    Drawf.shadow(this.unit.x, this.unit.y, Math.max(this.unit.hitSize, 8) * 1.1, alpha);
  }

  draw(): void {
    // Java L152-178: unit.type.draw(unit) at elevation 0 + warning overlay.
    // (elevation=0 means no engine flames in Java; the body subset drawn here
    //  is outline → body → cell — see the header deviation note.)
    const atlas = Core.atlas;
    if (atlas === null || this.unit.type == null) return;
    const type = this.unit.type;
    const unit = this.unit;
    const rot = unit.rotation - 90;

    // body subset of unitrenderer.drawUnit (outline → body → cell)
    const outline = atlas.opt(`${type.name}-outline`);
    if (outline !== null) {
      Draw.colorLerp(Draw.getColor(), type.outlineColor, 1);
      Draw.rect(outline, unit.x, unit.y, rot);
      Draw.reset();
    }
    const body = atlas.opt(type.name);
    if (body !== null) {
      Draw.rect(body, unit.x, unit.y, rot);
    }
    if (type.drawCell) {
      const cell = atlas.opt(`${type.name}-cell`) ?? atlas.opt('power-cell');
      if (cell !== null) {
        // cellColor: black → team color by health (UnitType.cellColor)
        const f = Mathf.clamp(unit.maxHealth > 0 ? unit.health / unit.maxHealth : 1, 0, 1);
        const cellCol = new Color(0, 0, 0, 1).lerp(
          unit.team.color,
          Mathf.clamp(f + Mathf.absin(Time.time, Math.max(f * 5, 1), 1 - f), 0, 1),
        );
        Draw.color(cellCol);
        Draw.rect(cell, unit.x, unit.y, rot);
        Draw.reset();
      }
    }

    // draw warning (L163-177)
    if (this.overlayTime > 0) {
      // Java L164-176: the warning icon draws at Draw.z(Layer.groundUnit + 1)
      // = 61 — ABOVE all ground units (60) in the sorted batch. W21-B1:
      // queued via queueZDraw; the renderer flushes z<80 after the ground
      // unit pass, the exact Java position. (If this payload is itself being
      // drawn from a queued Layer.blockOver callback, the nested entry simply
      // waits for the next flush — flushStaticZ mutates the queue before
      // running callbacks, so nested entries are never re-run.)
      const regionName = this.overlayRegion === null ? 'warning' : this.overlayRegion;
      const wx = unit.x, wy = unit.y;
      const alpha = 0.8 * exp5Out(this.overlayTime);
      queueZDraw(Layer.groundUnit + 1, () => {
        const region = findRegion(regionName);
        if (region !== null) {
          Draw.color(Color.scarlet);
          Draw.alpha(alpha);
          Draw.rect(region, wx, wy, 8, 8);
          Draw.reset();
        }
      });

      this.overlayTime = Math.max(this.overlayTime - Time.delta / OVERLAY_DURATION, 0);
    }
  }

  icon(): string {
    // Java L182: unit.type.fullIcon
    return this.unit.type.icon();
  }

  destroyed(): void {
    // Payload default no-op (payloads despawn silently with the holder)
  }

  remove(): void {
    // Payload.java L80 default no-op
  }
}

/** Units.canCreate — Units.java L115-117 (+ getCap L119-125). Exported for
 * world/blocks/units.ts (UnitAssembler/UnitCargoLoader, W20-A6). */
export function canCreateUnit(team: Team, type: UnitType): boolean {
  if (!type.useUnitCap) return true;
  if (state.rules.isBannedUnit(type.name)) return false;
  const wave = team === state.rules.waveTeam && !state.rules.pvp;
  if (wave || state.rules.disableUnitCap || team.ignoreUnitCap) return true;
  const cap = Math.max(0, state.rules.unitCapVariable
    ? state.rules.unitCap + team.data().unitCap
    : state.rules.unitCap);
  return team.data().countType(type) < cap;
}

/** Units.count(x, y, size, filter) — Units.java L413-426 (square bounds). */
function countUnits(x: number, y: number, size: number, filter: (u: Unit) => boolean): number {
  let count = 0;
  const hw = size / 2;
  for (const u of Groups.unit.all) {
    if (u.x >= x - hw && u.x <= x + hw && u.y >= y - hw && u.y <= y + hw && filter(u)) count++;
  }
  return count;
}

// ===========================================================================
// BuildPayload — BuildPayload.java
// ===========================================================================

/** BuildPayload.java L16-133. */
export class BuildPayload implements Payload {
  build: Building;

  constructor(blockOrBuild: Block | Building, team?: Team) {
    if (blockOrBuild instanceof Building) {
      // Java L24-26
      this.build = blockOrBuild;
    } else {
      // Java L19-22
      this.build = blockOrBuild.newBuilding().create(blockOrBuild, team ?? Team.derelict);
      this.build.tile = emptyTile;
    }
  }

  block(): Block {
    return this.build.block!;
  }

  /** Places this payload's building on a tile — Java L32-39. */
  place(tile: Tile, rotation = 0): void {
    tile.setBlock(this.build.block!, this.build.team, rotation, () => this.build);
    (this.build as unknown as { dropped?: () => void }).dropped?.();
  }

  fits(s: number): boolean {
    return this.size() / tilesize <= s;
  }

  rotation(): number {
    return 0;
  }

  contentEquals(other: Payload): boolean {
    // Java L42-44
    return other instanceof BuildPayload && other.block() === this.block();
  }

  content(): UnlockableContent {
    return this.block();
  }

  update(unitHolder: Unit | null, buildingHolder: Building | null): void {
    // Java L52-57
    if (unitHolder !== null && !this.build.block!.updateInUnits) return;
    this.build.tile = emptyTile;
    this.build.updatePayload(unitHolder, buildingHolder);
  }

  destroyed(): void {
    // Java L60-63
    this.build.dead = true;
    this.build.onDestroyed();
  }

  requirements(): ItemStack[] {
    // Java L66-68
    return this.build.block!.requirements;
  }

  buildTime(): number {
    // Java L71-73
    return this.build.block!.buildTime;
  }

  x(): number {
    return this.build.x;
  }

  y(): number {
    return this.build.y;
  }

  size(): number {
    // Java L87-89
    return this.build.block!.size * tilesize;
  }

  /** Payload.java L45-47 default — block payloads cannot be dumped as units. */
  dump(): boolean {
    return false;
  }

  remove(): void {
    // Java L91-93
    this.build.remove();
  }

  write(write: Writes): void {
    // Java L96-101
    write.b(payloadBlock);
    write.s(this.build.block!.id);
    write.b(this.build.version());
    this.build.writeAll(write);
  }

  set(x: number, y: number, _rotation: number): void {
    // Java L104-106
    this.build.set(x, y);
  }

  drawShadow(alpha: number): void {
    // Java L109-111
    Drawf.squareShadow(this.build.x, this.build.y, this.build.block!.size * tilesize * 1.85, alpha);
  }

  draw(): void {
    // Java L114-127. The z-transform rescaling (Draw.zTransform) has no port
    // equivalent; the block sprite draws directly at the current z (the
    // payload block draw()s run at Layer.blockOver ≥ any under-unit z anyway).
    Drawf.squareShadow(this.build.x, this.build.y, this.build.block!.size * tilesize * 1.85, 1);
    this.build.tile = emptyTile;
    // build.payloadDraw() — BuildingComp default: Draw.rect(block.fullIcon, x, y)
    const payloadDraw = (this.build as unknown as { payloadDraw?: () => void }).payloadDraw;
    if (typeof payloadDraw === 'function') {
      payloadDraw.call(this.build);
    } else {
      const region = findRegion(this.build.block!.icon());
      if (region !== null) Draw.rect(region, this.build.x, this.build.y);
    }
  }

  icon(): string {
    // Java L130-132
    return this.block().icon();
  }
}

// ===========================================================================
// region resolution — PayloadBlock.load / findFactoryRegion (L34-49)
// ===========================================================================

/** PayloadBlock.findFactoryRegion — name+suf → factory{suf}-{size}{regionSuffix}.
 * Exported for world/blocks/units.ts (UnitFactory/Reconstructor draw — they
 * share this exact fallback chain, Java UnitFactory/Reconstructor inherit
 * PayloadBlock.load). */
export function findFactoryRegion(block: Block, suf: string): TextureRegion | null {
  const atlas = Core.atlas;
  if (atlas === null) return null;
  const suffix = st<PayloadBlockStats>(block).regionSuffix ?? '';

  let region = atlas.opt(block.name + suf);
  if (region !== null) return region;
  // (Java mod branch dropped — no mods in this port)
  region = atlas.opt(`factory${suf}-${block.size}${suffix}`);
  return region;
}

/** @Load("@-top") — direct name+"-top" lookup. */
function topRegionOf(block: Block): TextureRegion | null {
  const atlas = Core.atlas;
  return atlas === null ? null : atlas.opt(`${block.name}-top`);
}

// ===========================================================================
// BuildingComp payload members (building.ts is lead-owned → module functions)
// ===========================================================================

/** BuildingComp.payloadCheck — BuildingComp.java L735-737. */
export function payloadCheck(build: Building, conveyorRotation: number): boolean {
  return build.block!.rotate && (build.rotation + 2) % 4 === conveyorRotation;
}

/** BuildingComp.movePayload — BuildingComp.java L825-835. */
export function movePayload(build: Building, todump: Payload): boolean {
  const trns = Math.trunc(build.block!.size / 2) + 1;
  const next = build.tile!.nearby(Geometry.d4xi(build.rotation) * trns, Geometry.d4yi(build.rotation) * trns);

  if (next !== null && next.build !== null && next.build.team === build.team) {
    const acceptor = next.build as Building & PayloadAcceptor;
    if (acceptor.acceptPayload(build, todump)) {
      acceptor.handlePayload(build, todump);
      return true;
    }
  }
  return false;
}

/** BuildingComp.dumpPayload — BuildingComp.java L842-860 (any proximity side). */
export function dumpPayloadToProximity(build: Building, todump: Payload): boolean {
  if (build.proximity.length === 0) return false;

  const dump = build.cdump;
  for (let i = 0; i < build.proximity.length; i++) {
    const other = build.proximity[(i + dump) % build.proximity.length] as Building & PayloadAcceptor;
    if (other.acceptPayload(build, todump)) {
      other.handlePayload(build, todump);
      build.incrementDump(build.proximity.length);
      return true;
    }
    build.incrementDump(build.proximity.length);
  }
  return false;
}

/** BuildingComp.handleUnitPayload — BuildingComp.java L702-721. */
export function handleUnitPayload(unit: Unit, grabber: (payload: Payload) => void): void {
  Fx.spawn.at(unit.x, unit.y);

  // Java: player.clearUnit() when player-controlled — the port's player unit
  // bookkeeping (Vars.player.unit) is input-handler-owned; skip.

  unit.remove();
  // Java reassigns the unit id (net bookkeeping) — singleplayer: keep the id.

  grabber(new UnitPayload(unit));
  Fx.unitDrop.at(unit.x, unit.y);
}

/** Structural view of a building that carries payloads. */
export interface PayloadAcceptor {
  acceptPayload(source: Building | null, payload: Payload): boolean;
  handlePayload(source: Building | null, payload: Payload): void;
}

// ===========================================================================
// PayloadBlock.blends + pushOutput — PayloadBlock.java L51-89
// ===========================================================================

/** PayloadBlock.blends(Building, int) — PayloadBlock.java L51-73. */
export function payloadBlends(build: Building, direction: number): boolean {
  const size = build.block!.size;
  const trns = Math.trunc(build.block!.size / 2) + 1;
  const accept = build.nearby(Geometry.d4xi(direction) * trns, Geometry.d4yi(direction) * trns);
  if (accept === null || accept.block === null || !accept.block.outputsPayload) return false;

  const ablock = accept.block;
  const tilesizeNum = tilesize;
  return (
    // if size is the same, block must either be facing this one, or not be rotating
    (ablock.size === size
      && Math.abs(accept.tileX - build.tileX) % size === 0 // check alignment
      && Math.abs(accept.tileY - build.tileY) % size === 0
      && ((ablock.rotate && accept.tileX + Geometry.d4xi(accept.rotation) * size === build.tileX
        && accept.tileY + Geometry.d4yi(accept.rotation) * size === build.tileY)
        || !ablock.rotate
        || !ablock.outputFacing))
    ||
    // if the other block is smaller, check alignment
    (ablock.size !== size
      && (accept.rotation % 2 === 0 // check orientation; make sure it's aligned properly with this block
        ? Math.abs(accept.y - build.y) <= Math.abs(size * tilesizeNum - ablock.size * tilesizeNum) / 2 // check Y alignment
        : Math.abs(accept.x - build.x) <= Math.abs(size * tilesizeNum - ablock.size * tilesizeNum) / 2 // check X alignment
      ) && (!ablock.rotate || accept.front() === build || !ablock.outputFacing) // make sure it's facing this block
    )
  );
}

/** PayloadBlock.pushOutput — PayloadBlock.java L75-89. */
export function pushOutput(payload: Payload, progress: number): void {
  const thresh = 0.55;
  if (progress >= thresh) {
    const legStep = payload instanceof UnitPayload && payload.unit.type.allowLegStep;
    const size = payload.size(), radius = size / 2, x = payload.x(), y = payload.y();
    const scl = Mathf.clamp(((progress - thresh) / (1 - thresh)) * 1.1);

    // Groups.unit.intersect — square bounds (Units.count convention)
    const hw = size / 2;
    for (const u of Groups.unit.all) {
      if (u.x < x - hw || u.x > x + hw || u.y < y - hw || u.y > y + hw) continue;
      const dx = u.x - x, dy = u.y - y;
      const dst = Math.sqrt(dx * dx + dy * dy);
      const rs = radius + u.hitSize / 2;
      if (u.isGrounded() && u.type.allowLegStep === legStep && dst < rs) {
        const len = Math.min(rs - dst, 1);
        const vl = Math.sqrt(dx * dx + dy * dy);
        // arc Vec2.setLength on a zero vector is a no-op (Vec2.java L304-306:
        // oldLen2 == 0 → return this) — so a perfectly-centered unit gets NO push.
        const nx = vl > 0.0001 ? (dx / vl) * len : 0, ny = vl > 0.0001 ? (dy / vl) * len : 0;
        u.vel.x += nx * scl;
        u.vel.y += ny * scl;
      }
    }
  }
}

// ===========================================================================
// PayloadBlockBuild — PayloadBlock.java L91-280 (PayloadBlockBuild<T>)
// ===========================================================================

/**
 * Base class of all payload-carrying buildings. Java is the generic inner
 * class PayloadBlockBuild&lt;T extends Payload&gt;; the port drops the generic
 * (payload: Payload | null).
 */
export class PayloadBlockBuild extends BehaviorBuild implements PayloadAcceptor {
  payload: Payload | null = null;
  /** Java field (Vec2) — offset of the payload from the block center. */
  payVector = new Vec2();
  /** Java field — payload rotation in degrees. */
  payRotation = 0;
  carried = false;

  /** Java PayloadBlockBuild.acceptUnitPayload (L98-100). */
  acceptUnitPayload(_unit: Unit): boolean {
    return false;
  }

  /** Java canControlSelect (L102-104) — player unit standing on the block. */
  canControlSelect(player: unknown): boolean {
    const unit = player as Unit;
    if (unit == null || typeof unit !== 'object' || unit.type == null) return false;
    const tileOn = world.tile(Math.floor(unit.x / tilesize), Math.floor(unit.y / tilesize));
    return !unit.spawnedByCore && unit.type.allowedInPayloads && this.payload === null
      && this.acceptUnitPayload(unit) && tileOn !== null && tileOn.build === this;
  }

  /** Java onControlSelect (L107-113) — a player unit is picked up into the block. */
  onControlSelect(player: Unit): void {
    const x = player.x, y = player.y;
    handleUnitPayload(player, (p) => { this.payload = p; });
    this.payVector.set(x - this.x, y - this.y);
    clampVec(this.payVector, -this.block.size * tilesize / 2, -this.block.size * tilesize / 2,
      this.block.size * tilesize / 2, this.block.size * tilesize / 2);
    this.payRotation = player.rotation;
  }

  /** Java acceptPayload (L116-118). */
  acceptPayload(_source: Building | null, _payload: Payload): boolean {
    return this.payload === null;
  }

  /** Java handlePayload (L121-127). */
  handlePayload(source: Building | null, payload: Payload): void {
    this.payload = payload;
    this.payVector.set(source!.x - this.x, source!.y - this.y);
    clampVec(this.payVector, -this.block.size * tilesize / 2, -this.block.size * tilesize / 2,
      this.block.size * tilesize / 2, this.block.size * tilesize / 2);
    this.payRotation = payload.rotation();

    this.updatePayload();
  }

  /** Java getPayload (L130-132). */
  getPayload(): Payload | null {
    return this.payload;
  }

  /** Java pickedUp (L135-137). */
  pickedUp(): void {
    this.carried = true;
  }

  /** Java drawTeamTop (L140-142). */
  drawTeamTop(): void {
    this.carried = false;
  }

  /** Java takePayload (L145-149). */
  takePayload(): Payload | null {
    const t = this.payload;
    this.payload = null;
    return t;
  }

  /** Java onRemoved (L152-155). */
  onRemoved(): void {
    super.onRemoved();
    if (this.payload !== null && !this.carried) this.payload.dump();
  }

  /** Java updateTile (L158-162). */
  updateTile(): void {
    if (this.payload !== null) {
      this.payload.update(null, this);
    }
  }

  /** Java onDestroyed (L165-168). */
  onDestroyed(): void {
    if (this.payload !== null) this.payload.destroyed();
    super.onDestroyed();
  }

  /** Java blends(int) (L170-172). */
  blends(direction: number): boolean {
    return payloadBlends(this, direction);
  }

  /** Java updatePayload (L174-178). */
  updatePayload(): void {
    if (this.payload !== null) {
      this.payload.set(this.x + this.payVector.x, this.y + this.payVector.y, this.payRotation);
    }
  }

  /** @return true if the payload is in position — Java moveInPayload (L181-183). */
  moveInPayload(): boolean {
    return this.moveInPayload2(true);
  }

  /** Java moveInPayload(boolean) (L185-197). */
  moveInPayload2(rotate: boolean): boolean {
    if (this.payload === null) return false;

    this.updatePayload();

    if (rotate) {
      this.payRotation = moveTowardAngle(this.payRotation, this.block.rotate ? this.rotdeg() : 90,
        (st<PayloadBlockStats>(this.block).payloadRotateSpeed ?? 5) * this.delta());
    }
    approachVec(this.payVector, 0, 0, (st<PayloadBlockStats>(this.block).payloadSpeed ?? 0.7) * this.delta());

    return this.hasArrived();
  }

  /** Java moveOutPayload (L199-228). */
  moveOutPayload(): void {
    if (this.payload === null) return;

    this.updatePayload();

    const destX = trnsx(this.rotdeg(), this.block.size * tilesize / 2);
    const destY = trnsy(this.rotdeg(), this.block.size * tilesize / 2);

    this.payRotation = moveTowardAngle(this.payRotation, this.rotdeg(),
      (st<PayloadBlockStats>(this.block).payloadRotateSpeed ?? 5) * this.delta());
    approachVec(this.payVector, destX, destY, (st<PayloadBlockStats>(this.block).payloadSpeed ?? 0.7) * this.delta());

    const front = this.front();
    const frontBlock = front === null ? null : front.block;
    const canDump = front === null || !front.tile!.solid();
    const canMove = frontBlock !== null && (frontBlock.outputsPayload || frontBlock.acceptsPayload);

    if (canDump && !canMove) {
      pushOutput(this.payload, 1 - (Math.sqrt(
        (this.payVector.x - destX) * (this.payVector.x - destX)
        + (this.payVector.y - destY) * (this.payVector.y - destY)) / (this.block.size * tilesize / 2)));
    }

    if (withinPoint(this.payVector.x + this.x, this.payVector.y + this.y, this.x + destX, this.y + destY, 0.001)) {
      clampVec(this.payVector, -this.block.size * tilesize / 2, -this.block.size * tilesize / 2,
        this.block.size * tilesize / 2, this.block.size * tilesize / 2);

      if (canMove) {
        if (movePayload(this, this.payload)) {
          this.payload = null;
        }
      } else if (canDump) {
        this.dumpPayload();
      }
    }
  }

  /** Java dumpPayload (L230-240). */
  dumpPayload(): void {
    // translate payload forward slightly
    const tx = trnsx(this.payload!.rotation(), 0.1), ty = trnsy(this.payload!.rotation(), 0.1);
    this.payload!.set(this.payload!.x() + tx, this.payload!.y() + ty, this.payload!.rotation());

    if (this.payload!.dump()) {
      this.payload = null;
    } else {
      this.payload!.set(this.payload!.x() - tx, this.payload!.y() - ty, this.payload!.rotation());
    }
  }

  /** Java hasArrived (L242-244). */
  hasArrived(): boolean {
    return isZeroMargin(this.payVector, 0.01);
  }

  /** Java drawPayload (L246-253).
   *
   * W21-B1 z-order: Java draws the payload at `Draw.z(Layer.blockOver)`
   * inside the ONE globally z-sorted batch (PayloadBlock.java L246-253), so
   * the sprite sorts ABOVE every z=30 block sprite regardless of tile
   * order — mandatory here, because a payload sliding between two
   * PayloadConveyors spans both 3×3 blocks and an oversize unit payload
   * (clipSize = size*tilesize*2.1, PayloadConveyor.java L72-73) overhangs
   * the host block. This port's batch is pass-ordered, so the draw is
   * QUEUED at Layer.blockOver (blockrenderer queueZDraw; the renderer
   * flushes z<Layer.groundUnit after the whole block pass — the exact Java
   * sorted position). `scl` reproduces PayloadSource.draw's Draw.scl(scl)
   * (PayloadSource.java L162-163) inside the deferred callback, where the
   * caller's Draw.reset() can no longer reach it. */
  drawPayload(scl = 1): void {
    const payload = this.payload;
    if (payload !== null) {
      this.updatePayload();

      queueZDraw(Layer.blockOver, () => {
        if (scl !== 1) {
          // Java PayloadSource.draw L162: Draw.scl(scl) → xscl/yscl
          Draw.xscl = scl;
          Draw.yscl = scl;
        }
        payload.draw();
        if (scl !== 1) Draw.reset(); // Java L163 Draw.reset()
      });
    }
  }

  /** Java sense(Content) (L256-260) — payload content match. */
  senseContent(c: ContentLike): number {
    if (this.payload instanceof UnitPayload && (this.payload.unit.type as unknown as ContentLike) === c) return 1;
    if (this.payload instanceof BuildPayload && (this.payload.block() as unknown as ContentLike) === c) return 1;
    return super.senseContent(c);
  }

  /** Java write (L263-270). */
  write(write: Writes): void {
    write.f(this.payVector.x);
    write.f(this.payVector.y);
    write.f(this.payRotation);
    writePayload(this.payload, write);
  }

  /** Java read (L273-279). */
  read(read: Reads, _revision: number): void {
    this.payVector.set(read.f(), read.f());
    this.payRotation = read.f();
    this.payload = readPayload(read);
  }
}

// ===========================================================================
// PayloadConveyorBuild — PayloadConveyor.java L76-389
// ===========================================================================

/** PayloadConveyor.java L76+. */
export class PayloadConveyorBuild extends BehaviorBuild implements PayloadAcceptor {
  item: Payload | null = null;
  /** Java field `progress` (renamed: Building.progress() is a method here). */
  progressv = 0;
  itemRotation = 0;
  animation = 0;
  curInterp = 0;
  lastInterp = 0;
  next: Building | null = null;
  blocked = false;
  step = -1;
  stepAccepted = -1;

  get moveTime(): number {
    return st<PayloadConveyorStats>(this.block).moveTime ?? 45;
  }

  /** Java canControlSelect (L85-87). */
  canControlSelect(player: unknown): boolean {
    const unit = player as Unit;
    if (unit == null || typeof unit !== 'object' || unit.type == null) return false;
    const tileOn = world.tile(Math.floor(unit.x / tilesize), Math.floor(unit.y / tilesize));
    return this.item === null && unit.type.allowedInPayloads && !unit.spawnedByCore
      && unit.hitSize / tilesize <= (st<PayloadConveyorStats>(this.block).payloadLimit ?? 3)
      && tileOn !== null && tileOn.build === this;
  }

  /** Java onControlSelect (L89-92). */
  onControlSelect(player: Unit): void {
    handleUnitPayload(player, (p) => { this.item = p; });
  }

  /** Java takePayload (L95-99). */
  takePayload(): Payload | null {
    const t = this.item;
    this.item = null;
    return t;
  }

  /** Java onProximityUpdate (L102-122) — computes `next` + blocked state. */
  onProximityUpdate(): void {
    super.onProximityUpdate();

    const accept = this.nearby(
      Geometry.d4xi(this.rotation) * (Math.trunc(this.block.size / 2) + 1),
      Geometry.d4yi(this.rotation) * (Math.trunc(this.block.size / 2) + 1),
    );
    // next block must be aligned and of the same size
    if (accept !== null && accept.block != null && (
      // same size
      (accept.block.size === this.block.size
        && this.tileX + Geometry.d4xi(this.rotation) * this.block.size === accept.tileX
        && this.tileY + Geometry.d4yi(this.rotation) * this.block.size === accept.tileY)
      ||
      // differing sizes
      (accept.block.size > this.block.size
        && (this.rotation % 2 === 0 // check orientation
          ? Math.abs(accept.y - this.y) <= (accept.block.size * tilesize - this.block.size * tilesize) / 2 // check Y alignment
          : Math.abs(accept.x - this.x) <= (accept.block.size * tilesize - this.block.size * tilesize) / 2 // check X alignment
        )))) {
      this.next = accept;
    } else {
      this.next = null;
    }
    this.checkBlocked();
  }

  /** Java checkBlocked (L124-128). */
  checkBlocked(): void {
    const ntrns = 1 + Math.trunc(this.block.size / 2);
    const next = this.tile!.nearby(Geometry.d4xi(this.rotation) * ntrns, Geometry.d4yi(this.rotation) * ntrns);
    this.blocked = (next !== null && next.solid() && !(next.block.outputsPayload || next.block.acceptsPayload))
      || (this.next !== null && payloadCheck(this.next, this.rotation));
  }

  /** Java getPayload (L131-133). */
  getPayload(): Payload | null {
    return this.item;
  }

  /** Java updateTile (L136-189). */
  updateTile(): void {
    if (this.enabled) {
      if (this.item !== null) this.item.update(null, this);
      this.lastInterp = this.curInterp;
      this.curInterp = this.fract();
      // rollover skip
      if (this.lastInterp > this.curInterp) this.lastInterp = 0;
      this.progressv = this.time() % this.moveTime;
    }

    this.updatePayload();

    if (!this.enabled) return;

    if (this.item !== null && this.next === null) {
      pushOutput(this.item, this.progressv / this.moveTime);
    }

    // (Java TODO nondeterministic input priority — ported as-is)
    const curStep = this.curStep();
    if (curStep > this.step) {
      const valid = this.step !== -1;
      this.step = curStep;
      const had = this.item !== null;

      if (valid && this.stepAccepted !== curStep && this.item !== null) {
        this.checkBlocked();
        if (this.next !== null) {
          // trigger update forward
          this.next.updateTile();

          if (this.next !== null && (this.next as Building & PayloadAcceptor).acceptPayload(this, this.item)) {
            // move forward
            (this.next as Building & PayloadAcceptor).handlePayload(this, this.item);
            this.item = null;
            this.moved();
          }
        } else if (!this.blocked) {
          // dump item forward
          if (this.item.dump()) {
            this.item = null;
            this.moved();
            // Java: NetServer.syncBuilding(this) — no net in this port
          }
        }
      }

      if (had && this.item !== null) {
        this.moveFailed();
      }
    }
  }

  /** Java moveFailed (L191-193) — router override point. */
  moveFailed(): void {
    // no-op
  }

  /** Java moved (L195-197). */
  moved(): void {
    // no-op
  }

  /** Java drawBottom (L199-201) — base block draw (called under units by
   *  renderers that split conveyor passes; unused by this port's renderer). */
  drawBottom(): void {
    this.drawBaseRegion();
  }

  /** Java onDestroyed (L203-207). */
  onDestroyed(): void {
    if (this.item !== null) this.item.destroyed();
    super.onDestroyed();
  }

  /** Java draw (L210-257). */
  draw(): void {
    if (!canDraw()) return;
    const atlas = Core.atlas;
    if (atlas === null) return;

    this.drawBaseRegion();

    const topRegion = atlas.opt(`${this.block.name}-top`);
    const edgeRegion = atlas.opt(`${this.block.name}-edge`);

    const dst = 0.8;

    if (topRegion !== null) {
      const glow = Math.max((dst - Math.abs(this.fract() - 0.5) * 2) / dst, 0);
      Draw.mixcol(this.team.color, glow);
    }

    const s = tilesize * this.block.size;
    const trnext = s * this.fract(), trprev = s * (this.fract() - 1), rot = this.rotdeg();

    // hitboxes (Java tile.getHitbox into Tmp.r1/r2)
    const bx = this.x - s / 2, by = this.y - s / 2;

    // next
    let clipped = topRegion === null ? null : clipRegion(bx, by, s, s, bx + trnext, by, s, s, topRegion);
    if (clipped !== null) {
      const widthNext = (s - clipped.width) * 0.5;
      const heightNext = (s - clipped.height) * 0.5;
      const vx = widthNext, vy = heightNext;
      const cos = Mathf.cosDeg(rot), sin = Mathf.sinDeg(rot);
      Draw.rect(clipped, this.x + (vx * cos - vy * sin), this.y + (vx * sin + vy * cos), rot);
    }

    // prev
    clipped = topRegion === null ? null : clipRegion(bx, by, s, s, bx + trprev, by, s, s, topRegion);
    if (clipped !== null) {
      const widthPrev = (clipped.width - s) * 0.5;
      const heightPrev = (clipped.height - s) * 0.5;
      const vx = widthPrev, vy = heightPrev;
      const cos = Mathf.cosDeg(rot), sin = Mathf.sinDeg(rot);
      Draw.rect(clipped, this.x + (vx * cos - vy * sin), this.y + (vx * sin + vy * cos), rot);

      for (let i = 0; i < 4; i++) {
        if (this.blends(i) && i !== this.rotation) {
          Draw.alpha(1 - pow5In(this.fract()));
          // prev from back
          const rotI = i * 90 + 180;
          const c2 = Mathf.cosDeg(rotI), s2 = Mathf.sinDeg(rotI);
          Draw.rect(clipped, this.x + (vx * c2 - vy * s2), this.y + (vx * s2 + vy * c2), rotI);
        }
      }
    }

    Draw.reset();

    if (edgeRegion !== null) {
      for (let i = 0; i < 4; i++) {
        if (!this.blends(i)) {
          Draw.rect(edgeRegion, this.x, this.y, i * 90);
        }
      }
    }

    // Java L248-252: Draw.z(Layer.blockOver) + item.draw() — queued for the
    // z-sorted position (W21-B1; the sliding payload spans two 3×3 blocks —
    // see PayloadBlockBuild.drawPayload). Equal-z (35) entries keep queue
    // submission order = Java's tile-order stable sort.
    const item = this.item;
    if (item !== null) {
      queueZDraw(Layer.blockOver, () => {
        item.draw();
      });
    }
  }

  /** Java payloadDraw override (L259-262) — this conveyor carried as payload. */
  payloadDraw(): void {
    const region = findRegion(this.block.icon());
    if (region !== null) Draw.rect(region, this.x, this.y);
  }

  /** Java time() (L264-266). */
  time(): number {
    return Time.time;
  }

  /** Java unitOn (L269-276) — conveyor pushes ground units along. */
  unitOn(unit: Unit): void {
    const pushUnits = st<PayloadConveyorStats>(this.block).pushUnits ?? true;
    const moveForce = st<PayloadConveyorStats>(this.block).moveForce ?? 201;
    if (!pushUnits || !this.enabled || this.lastInterp === 0) return;

    // calculate derivative of units moved last frame
    const delta = (this.curInterp - this.lastInterp) * this.block.size * tilesize;
    const fx = trnsx(this.rotdeg(), delta * moveForce) / Math.max(unit.mass(), 201);
    const fy = trnsy(this.rotdeg(), delta * moveForce) / Math.max(unit.mass(), 201);
    unit.move(fx, fy);
  }

  /** Java acceptPayload (L279-283). */
  acceptPayload(_source: Building | null, payload: Payload): boolean {
    return this.item === null
      && payload.fits(st<PayloadConveyorStats>(this.block).payloadLimit ?? 3)
      && (_source === this || (this.enabled && this.progressv <= 5));
  }

  /** Java handlePayload (L286-293). */
  handlePayload(source: Building | null, payload: Payload): void {
    this.item = payload;
    this.stepAccepted = this.curStep();
    this.itemRotation = source === this ? this.rotdeg() : angleTo(source!.x, source!.y, this.x, this.y);
    this.animation = 0;

    this.updatePayload();
  }

  /** Java sense(Content) (L296-300). */
  senseContent(c: ContentLike): number {
    if (this.item instanceof UnitPayload && (this.item.unit.type as unknown as ContentLike) === c) return 1;
    if (this.item instanceof BuildPayload && (this.item.block() as unknown as ContentLike) === c) return 1;
    return super.senseContent(c);
  }

  /** Java onRemoved (L302-306). */
  onRemoved(): void {
    super.onRemoved();
    if (this.item !== null) this.item.dump();
  }

  /** Java write (L309-315). */
  write(write: Writes): void {
    write.f(this.progressv);
    write.f(this.itemRotation);
    writePayload(this.item, write);
  }

  /** Java read (L317-325). */
  read(read: Reads, _revision: number): void {
    // for derelicts
    this.progressv = read.f();
    this.itemRotation = read.f();
    this.item = readPayload(read);
  }

  /** Java updatePayload (L327-348) — payload slide/rotate animation. */
  updatePayload(): void {
    if (this.item !== null) {
      if (this.animation > this.fract()) {
        this.animation = lerpTo(this.animation, 0.8, 0.15);
      }

      this.animation = Math.max(this.animation, this.fract());

      const fract = this.animation;
      const rot = slerpDeg(this.itemRotation, this.rotdeg(), fract);

      let vx: number, vy: number;
      if (fract < 0.5) {
        const len = (0.5 - fract) * tilesize * this.block.size;
        vx = trnsx(this.itemRotation + 180, len);
        vy = trnsy(this.itemRotation + 180, len);
      } else {
        const len = (fract - 0.5) * tilesize * this.block.size;
        vx = trnsx(this.rotdeg(), len);
        vy = trnsy(this.rotdeg(), len);
      }

      this.item.set(this.x + vx, this.y + vy, rot);
    }
  }

  /** Java blends(int) override (L350-355). */
  blends(direction: number): boolean {
    if (direction === this.rotation) {
      return !this.blocked || this.next !== null;
    }
    return payloadBlends(this, direction);
  }

  /** Java curStep (L382-384). */
  curStep(): number {
    return Math.trunc(this.time() / this.moveTime);
  }

  /** Java fract (L386-388) — Interp.pow5(progress / moveTime). */
  fract(): number {
    return pow5(this.progressv / this.moveTime);
  }

  /** BuildingComp.draw base region (block region rotated when block.rotate). */
  protected drawBaseRegion(): void {
    const region = findRegion(this.block.region);
    if (region !== null) Draw.rect(region, this.x, this.y, this.block.rotate ? this.rotdeg() : 0);
  }
}

/** arc Mathf.lerp with delta clamp (Vec2 lerp 0.15 ≈ Java Mathf.lerp). */
function lerpTo(from: number, to: number, alpha: number): number {
  return from + (to - from) * alpha;
}

/**
 * Java PayloadConveyorBuild.clipRegion (L357-380) — intersect `bounds` with a
 * sprite rect (the block bounds moved by the scroll offset) and produce the
 * matching UV sub-region of `region`. Arguments here are world-space edges.
 * (Java reuses Tmp.tr1; the same single scratch region is used here — the
 * returned region is drawn before the next call.)
 */
const clipScratch = new TextureRegion();

function clipRegion(
  bx: number, by: number, bw: number, bh: number,
  sx: number, sy: number, sw: number, sh: number,
  region: TextureRegion,
): TextureRegion | null {
  // Intersector.intersectRectangles
  const ox = Math.max(bx, sx);
  const oy = Math.max(by, sy);
  const ox2 = Math.min(bx + bw, sx + sw);
  const oy2 = Math.min(by + bh, sy + sh);
  const overlaps = ox < ox2 && oy < oy2;

  const out = clipScratch;
  out.texture = region.texture;
  if (overlaps) {
    const w = region.u2 - region.u;
    const h = region.v2 - region.v;
    const x = region.u, y = region.v;
    const newX = ((ox - sx) / sw) * w + x;
    const newY = ((oy - sy) / sh) * h + y;
    const newW = ((ox2 - ox) / sw) * w, newH = ((oy2 - oy) / sh) * h;
    out.u = newX; out.v = newY; out.u2 = newX + newW; out.v2 = newY + newH;
    out.width = ox2 - ox;
    out.height = oy2 - oy;
    return out;
  }
  // Java sets a zero region (draws nothing)
  out.u = 0; out.v = 0; out.u2 = 0; out.v2 = 0;
  out.width = 0; out.height = 0;
  return out;
}

// ===========================================================================
// PayloadRouterBuild — PayloadRouter.java L62-219
// ===========================================================================

/** PayloadRouter.java L62+. */
export class PayloadRouterBuild extends PayloadConveyorBuild {
  /** Sorted block/unit content (Block or UnitType content object). */
  sorted: UnlockableContent | null = null;
  recDir = 0;
  matches = false;

  smoothRot = 0;
  controlTime = -1;

  /** Java add() (L71-74). */
  add(): void {
    super.add();
    this.smoothRot = this.rotdeg();
  }

  /** Java pickNext (L76-103). */
  pickNext(): void {
    if (this.item !== null && this.controlTime <= 0) {
      if (this.matches) {
        // when the item matches, always move forward
        this.rotation = this.recDir;
        this.onProximityUpdate();
      } else {
        let rotations = 0;
        do {
          this.rotation = (this.rotation + 1) % 4;
          // if it doesn't match the sort item and this router is facing forward, skip this rotation
          if (!this.matches && this.sorted !== null && this.rotation === this.recDir) {
            this.rotation++;
          }
          this.onProximityUpdate();

          // force update to transfer if necessary
          if (this.next instanceof PayloadConveyorBuild && !(this.next instanceof PayloadRouterBuild)) {
            this.next.updateTile();
          }
          // this condition intentionally uses "accept from itself" conditions (Java comment)
        } while ((this.blocked || this.next === null
          || !(this.next as Building & PayloadAcceptor).acceptPayload(this.next, this.item))
          && ++rotations < 4);
      }
    } else {
      this.onProximityUpdate();
    }
  }

  /** Java control(LAccess.config, rotation) override (L106-117). */
  control(type: LAccessE, p1: number | unknown, p2: number, p3: number, p4: number): void {
    super.control(type, p1, p2, p3, p4);
    if (type === LAccess.config && typeof p1 === 'number') {
      const prev = this.rotation;
      this.rotation = Mathf.mod(Math.trunc(p1), 4);
      // when manually controlled, routers do not turn automatically for a while, same as turrets
      this.controlTime = 60 * 6;
      if (prev !== this.rotation) {
        this.onProximityUpdate();
      }
    }
  }

  /** Java onControlSelect (L120-125). */
  onControlSelect(player: Unit): void {
    super.onControlSelect(player);
    // this will immediately snap back if logic controlled
    this.recDir = this.rotation;
    this.checkMatch();
  }

  /** Java handlePayload (L128-135). */
  handlePayload(source: Building | null, payload: Payload): void {
    super.handlePayload(source, payload);
    if (this.controlTime < 0) { // don't overwrite logic recDir
      // Java: PayloadRouter.java L131 — source.relativeTo(this) = direction the payload
      // TRAVELED (source → this), i.e. forward; this.relativeTo(source) points BACK at the source.
      this.recDir = source === null ? this.rotation : source.relativeTo(this);
    }
    this.checkMatch();
    this.pickNext();
  }

  /** Java checkMatch (L137-143). */
  checkMatch(): void {
    this.matches = this.sorted !== null
      && ((this.item instanceof BuildPayload && this.item.block() === this.sorted)
        || (this.item instanceof UnitPayload && this.item.unit.type === this.sorted));

    if (st<PayloadRouterStats>(this.block).invert ?? false) this.matches = !this.matches;
  }

  /** Java moveFailed (L146-149). */
  moveFailed(): void {
    this.pickNext();
  }

  /** Java updateTile (L151-156). */
  updateTile(): void {
    super.updateTile();

    this.controlTime -= Time.delta;
    this.smoothRot = slerpDelta(this.smoothRot, this.rotdeg(), 0.2);
  }

  /** Java drawSelect (L159-161) — BuildingComp.drawItemSelection (L1255-1263). */
  drawSelect(): void {
    const selection = this.sorted;
    if (selection !== null) {
      // Java: dx/dy = block top-left corner; s = iconSmall/4 * ratio, h = iconSmall/4
      const dx = this.x - this.block.size * tilesize / 2, dy = this.y + this.block.size * tilesize / 2;
      const h = ICON_SMALL / 4;
      const region = findRegion(selection.icon());
      if (region !== null && region.height > 0) {
        const s = h * (region.width / region.height); // fullIcon.ratio()
        Draw.mixcol(Color.darkGray, 1);
        Draw.rect(region, dx, dy - 1, s, h);
        Draw.reset();
        Draw.rect(region, dx, dy, s, h);
      }
    }
  }

  /** Java draw (L164-180). */
  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);

    const topRegion = topRegionOf(this.block);
    const overRegion = findRegion(`${this.block.name}-over`);
    const dst = 0.8;

    if (topRegion !== null) {
      Draw.mixcol(this.team.color, Math.max((dst - Math.abs(this.fract() - 0.5) * 2) / dst, 0));
      Draw.rect(topRegion, this.x, this.y, this.smoothRot);
      Draw.reset();
    }

    if (overRegion !== null) {
      Draw.rect(overRegion, this.x, this.y);
    }

    // Java L174-178: Draw.z(Layer.blockOver) + item.draw() — queued (W21-B1,
    // same as PayloadConveyorBuild.draw).
    const item = this.item;
    if (item !== null) {
      queueZDraw(Layer.blockOver, () => {
        item.draw();
      });
    }
  }

  /** Java config (L191-193). */
  config(): unknown {
    return this.sorted;
  }

  /** Java version (L196-198). */
  version(): number {
    return 1;
  }

  /** Java write (L201-206). */
  write(write: Writes): void {
    super.write(write);
    write.b(this.sorted === null ? -1 : this.sorted.contentType);
    write.s(this.sorted === null ? -1 : this.sorted.id);
    write.b(this.recDir);
  }

  /** Java read (L209-218). */
  read(read: Reads, revision: number): void {
    super.read(read, revision);
    if (revision >= 1) {
      const ctype = read.b();
      const sort = read.s();
      this.sorted = ctype === -1 ? null : content.get<UnlockableContent>(ContentTypeAll[ctype], sort) ?? null;
      this.recDir = read.b();
      this.checkMatch();
    }
  }
}

// ===========================================================================
// PayloadSourceBuild — PayloadSource.java L97-189
// ===========================================================================

/** PayloadSource.java L97+. */
export class PayloadSourceBuild extends PayloadBlockBuild {
  /** Configured unit type to produce (Java field `unit`). */
  unitType: UnitType | null = null;
  /** Configured block to produce (Java field `configBlock`). */
  configBlock: Block | null = null;
  commandX = 0;
  commandY = 0;
  commandSet = false;
  scl = 0;

  /** Java acceptPayload (L127-129) — sources never accept. */
  acceptPayload(_source: Building | null, _payload: Payload): boolean {
    return false;
  }

  /** Java updateTile (L132-154). */
  updateTile(): void {
    super.updateTile();
    if (this.payload === null) {
      this.scl = 0;
      if (this.unitType !== null) {
        const unit = this.unitType.create(this.team);
        this.payload = new UnitPayload(unit);
        // Java: command position + UnitCreateEvent — command system not ported
      } else if (this.configBlock !== null) {
        this.payload = new BuildPayload(this.configBlock, this.team);
      }
      this.payVector.zero();
      this.payRotation = this.rotdeg();
    }
    this.scl = lerpDelta2(this.scl, 1, 0.1);

    this.moveOutPayload();
  }

  /** Java draw (L157-165). */
  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    const out = findFactoryRegion(this.block, '-out');
    if (out !== null) Draw.rect(out, this.x, this.y, this.rotdeg());
    const top = findFactoryRegion(this.block, '-top');
    if (top !== null) Draw.rect(top, this.x, this.y);

    // Draw.scl(scl) — arc Draw.scl(float) sets xscl/yscl (Draw.java L107-114).
    // W21-B1: the scale now rides inside the queued payload callback
    // (drawPayload(scl)) — the caller-side Draw.reset() ran before the
    // deferred draw executes.
    this.drawPayload(this.scl);
    Draw.reset(); // Java L163
  }

  /** Java config (L122-124). */
  config(): unknown {
    return this.unitType ?? this.configBlock;
  }

  /** Java version (L168-170). */
  version(): number {
    return 1;
  }

  /** Java write (L173-178). */
  write(write: Writes): void {
    super.write(write);
    write.s(this.unitType === null ? -1 : this.unitType.id);
    write.s(this.configBlock === null ? -1 : this.configBlock.id);
    // TypeIO.writeVecNullable: f,f — NaN = null
    write.f(this.commandSet ? this.commandX : Number.NaN);
    write.f(this.commandSet ? this.commandY : Number.NaN);
  }

  /** Java read (L181-188). */
  read(read: Reads, revision: number): void {
    super.read(read, revision);
    this.unitType = content.get<UnitType>(ContentType.unit, read.s()) ?? null;
    this.configBlock = content.get<Block>(ContentType.block, read.s()) ?? null;
    if (revision >= 1) {
      const x = read.f(), y = read.f();
      this.commandSet = Number.isFinite(x) && Number.isFinite(y);
      this.commandX = x;
      this.commandY = y;
    }
  }
}

/** arc Mathf.lerpDelta — frame-rate independent lerp (math.ts has it, but the
 *  behavior files use the bridge copy; kept local for the 0.1 scl ramp). */
function lerpDelta2(from: number, to: number, frac: number): number {
  return from + (to - from) * Math.min(1, frac * Time.delta);
}

// ===========================================================================
// PayloadVoidBuild — PayloadVoid.java L32-65
// ===========================================================================

/** PayloadVoid.java L32+. */
export class PayloadVoidBuild extends PayloadBlockBuild {
  /** Java draw (L35-49). */
  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);

    // draw input
    const inRegion = findFactoryRegion(this.block, '-in');
    if (inRegion !== null) {
      for (let i = 0; i < 4; i++) {
        if (this.blends(i)) {
          Draw.rect(inRegion, this.x, this.y, (i * 90) - 180);
        }
      }
    }

    const top = findFactoryRegion(this.block, '-top');
    if (top !== null) Draw.rect(top, this.x, this.y);

    Draw.z(Layer.blockOver);
    this.drawPayload();
  }

  /** Java acceptUnitPayload (L52-54). */
  acceptUnitPayload(_unit: Unit): boolean {
    return true;
  }

  /** Java updateTile (L57-64). */
  updateTile(): void {
    super.updateTile();
    if (this.moveInPayload2(false) && this.efficiency > 0) {
      this.payload = null;
      Fx.blastExplosion.at(this.x, this.y);
      playSound('unitExplode1', this.x, this.y, 1, 1);
    }
  }
}

// ===========================================================================
// PayloadDeconstructorBuild — PayloadDeconstructor.java L51-253
// ===========================================================================

/** PayloadDeconstructor.java L51+. */
export class PayloadDeconstructorBuild extends PayloadBlockBuild {
  deconstructing: Payload | null = null;
  accum: number[] | null = null;
  /** Java field `progress` (renamed: Building.progress() is a method here). */
  progressv = 0;
  time = 0;
  speedScl = 0;

  get maxPayloadSize(): number {
    return st<PayloadDeconstructorStats>(this.block).maxPayloadSize ?? 4;
  }

  get deconstructSpeed(): number {
    return st<PayloadDeconstructorStats>(this.block).deconstructSpeed ?? 2.5;
  }

  get dumpRate(): number {
    return st<PayloadDeconstructorStats>(this.block).dumpRate ?? 4;
  }

  /** Java draw (L58-89). */
  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);

    // draw input
    const inRegion = findFactoryRegion(this.block, '-in');
    if (inRegion !== null) {
      for (let i = 0; i < 4; i++) {
        if (this.blends(i)) {
          Draw.rect(inRegion, this.x, this.y, (i * 90) - 180);
        }
      }
    }

    // Java L68-70: Draw.z(Layer.blockOver) + drawPayload() — the payload
    // itself now queues at Layer.blockOver inside drawPayload (W21-B1).
    Draw.z(Layer.blockOver);
    this.drawPayload();
    if (this.deconstructing !== null) {
      this.deconstructing.set(this.x + this.payVector.x, this.y + this.payVector.y, this.payRotation);

      const deconstructing = this.deconstructing;
      const progressSnapshot = this.progressv;
      const payRotationSnapshot = this.payRotation;
      // Java L72-75: Draw.z(Layer.blockOver) + deconstructing.drawShadow(1f -
      // progress) — queued (W21-B1): the shadow blob (size*1.85 for block
      // payloads) overhangs the host block, so it must sort above every
      // z=30 block like Java's sorted batch, not draw inline in tile order.
      queueZDraw(Layer.blockOver, () => {
        deconstructing.drawShadow(1 - progressSnapshot);
      });

      // Java L77-85: Draw.draw(Layer.blockOver, () -> {
      //   Drawf.construct(x, y, deconstructing.icon(), Pal.remove,
      //     deconstructing instanceof BuildPayload ? 0f : payRotation - 90f,
      //     1f - progress, 1f - progress, time);
      //   Draw.color(Pal.remove); Draw.alpha(1f);
      //   Lines.lineAngleCenter(x + sin(time, 20, tilesize/2*block.size - 3f),
      //     y, 90f, block.size*tilesize - 6f);
      //   Draw.reset(); })
      // — the (x, y, region, color, ...) constructXY form (Drawf.java
      // L564-576: NO scan line of its own; the Pal.remove line is drawn here,
      // PayloadDeconstructor.java L79-82).
      const time = this.time;
      const x = this.x, y = this.y, size = this.block.size;
      const isBuild = this.deconstructing instanceof BuildPayload;
      // Java L77-85: Draw.draw(Layer.blockOver, ...) — the port previously
      // used layer.ts drawZ, which only flushes at the flyingUnit(115)
      // boundary (over bullets); queueZDraw flushes at Layer.groundUnit
      // (60) = the exact Java sorted position of 35 (W21-B1).
      queueZDraw(Layer.blockOver, () => {
        const icon = findRegion(deconstructing.icon());
        if (icon !== null) {
          GfxDrawf.constructXY(x, y, icon, Pal.remove,
            isBuild ? 0 : payRotationSnapshot - 90,
            1 - progressSnapshot, 1 - progressSnapshot, time);
        }

        Draw.color(Pal.remove);
        Draw.alpha(1);
        Lines.stroke(1);
        Lines.lineAngleCenter(
          x + Mathf.sin(time, 20, tilesize / 2 * size - 3),
          y, 90, size * tilesize - 6);
        Draw.reset();
      });

      // Java L87-88: Draw.rect(topRegion) — still at z=blockOver (the
      // Draw.z above is never reset back to Layer.block in Java!) — queued
      // at the same 35 so it stays above the payload/construct sprites.
      const topRegion = findFactoryRegion(this.block, '-top');
      if (topRegion !== null) {
        queueZDraw(Layer.blockOver, () => {
          Draw.rect(topRegion, x, y);
        });
      }
      return;
    }

    // Java L87-88 (no deconstruction): top at Layer.blockOver too — the
    // whole method runs after Draw.z(Layer.blockOver) with no reset.
    const top = findFactoryRegion(this.block, '-top');
    if (top !== null) {
      const x = this.x, y = this.y;
      queueZDraw(Layer.blockOver, () => {
        Draw.rect(top, x, y);
      });
    }
  }

  /** Java acceptUnitPayload (L92-95). */
  acceptUnitPayload(unit: Unit): boolean {
    return this.payload === null && this.deconstructing === null && unit.type.allowedInPayloads
      && !unit.spawnedByCore
      && unitTotalRequirements(unit.type.name).length > 0
      && unit.hitSize / tilesize <= this.maxPayloadSize;
  }

  /** Java handlePayload (L98-101). */
  handlePayload(source: Building | null, payload: Payload): void {
    super.handlePayload(source, payload);
    this.accum = null;
  }

  /** Java acceptPayload (L104-106). */
  acceptPayload(source: Building | null, payload: Payload): boolean {
    return this.deconstructing === null && this.payload === null && super.acceptPayload(source, payload)
      && payload.requirements().length > 0 && payload.fits(this.maxPayloadSize);
  }

  /** Java updateTile (L109-203). */
  updateTile(): void {
    super.updateTile();
    if (this.items !== null && this.items.total > 0) {
      for (let i = 0; i < this.dumpRate; i++) {
        this.dumpAccumulate();
      }
    }

    if (this.deconstructing === null) {
      this.progressv = 0;
    }

    this.payRotation = moveTowardAngle(this.payRotation, 90,
      (st<PayloadBlockStats>(this.block).payloadRotateSpeed ?? 5) * this.edelta());

    if (this.deconstructing !== null) {
      const reqs = this.deconstructing.requirements();
      if (this.accum === null || reqs.length !== this.accum.length) {
        this.accum = new Array<number>(reqs.length).fill(0);
      }

      const itemCapacity = this.block.itemCapacity;

      // check if there is enough space to get the items for deconstruction
      let canProgress = this.items!.total <= itemCapacity;
      if (canProgress) {
        for (const ac of this.accum) {
          if (ac >= 1) {
            canProgress = false;
            break;
          }
        }
      }

      // move progress forward if possible
      if (canProgress) {
        const shift = this.edelta() * this.deconstructSpeed / this.deconstructing.buildTime();
        const realShift = Math.min(shift, 1 - this.progressv);

        // if began deconstruction... dump the payload's stored liquid on the
        // floor (does not respect block configuration for dumping liquids)
        // — Java PayloadDeconstructor.java L146-153.
        if (this.progressv === 0 && shift > 0 && this.deconstructing instanceof BuildPayload) {
          const build = this.deconstructing.build;
          if (build.liquids !== null && build.liquids.currentAmount() > 0) {
            const perCell = build.liquids.currentAmount() / (this.block.size * this.block.size) * 2;
            this.tile!.getLinkedTiles((other) => Puddles.deposit(other, build.liquids!.current(), perCell));
          }
        }

        this.progressv += shift;
        this.time += this.edelta();

        for (let i = 0; i < reqs.length; i++) {
          this.accum[i] += reqs[i].amount
            * (this.deconstructing instanceof BuildPayload ? state.rules.buildCostMultiplier : state.rules.unitCost(this.team))
            * realShift;
        }
      }

      this.speedScl = lerpDelta2(this.speedScl, canProgress ? 1 : 0, 0.1);

      // transfer items from accumulation buffer into block inventory when they reach integers
      for (let i = 0; i < reqs.length; i++) {
        const taken = Math.min(Math.trunc(this.accum[i]), itemCapacity - this.items!.total);
        if (taken > 0) {
          this.items!.add(reqs[i].item, taken);
          this.accum[i] -= taken;
        }
      }

      // finish deconstruction, prepare for next payload
      if (this.progressv >= 1) {
        canProgress = true;
        // check for rounding errors
        for (let i = 0; i < reqs.length; i++) {
          if (Mathf.equal(this.accum[i], 1, 0.0001)) {
            if (this.items!.total < itemCapacity) {
              this.items!.add(reqs[i].item, 1);
              this.accum[i] = 0;
            } else {
              canProgress = false;
              break;
            }
          }
        }

        if (canProgress) {
          Fx.breakBlock.at(this.x, this.y, this.deconstructing.size() / tilesize);

          this.deconstructing = null;
          this.accum = null;
        }
      }
    } else if (this.moveInPayload2(false) && this.payload !== null) {
      this.accum = new Array<number>(this.payload.requirements().length).fill(0);
      this.deconstructing = this.payload;
      this.payload = null;
      this.progressv = 0;
    }
  }

  /** Java sense(Content) (L206-210). */
  senseContent(c: ContentLike): number {
    if (this.deconstructing instanceof UnitPayload) {
      return (this.deconstructing.unit.type as unknown as ContentLike) === c ? 1 : 0;
    }
    if (this.deconstructing instanceof BuildPayload) {
      return (this.deconstructing.build.block as unknown as ContentLike) === c ? 1 : 0;
    }
    return super.senseContent(c);
  }

  /** Java sense(LAccess) (L213-216). */
  sense(sensor: LAccessE): number {
    if (sensor === LAccess.progress) return this.progressv;
    return super.sense(sensor);
  }

  /** Java shouldConsume (L219-221). */
  shouldConsume(): boolean {
    return this.deconstructing !== null && this.enabled;
  }

  /** Java write (L224-237). */
  write(write: Writes): void {
    super.write(write);

    write.f(this.progressv);
    if (this.accum !== null) {
      write.s(this.accum.length);
      for (const v of this.accum) {
        write.f(v);
      }
    } else {
      write.s(0);
    }
    writePayload(this.deconstructing, write);
  }

  /** Java read (L240-252). */
  read(read: Reads, revision: number): void {
    super.read(read, revision);
    this.progressv = read.f();
    const accums = read.s();
    if (accums > 0) {
      this.accum = new Array<number>(accums);
      for (let i = 0; i < accums; i++) {
        this.accum[i] = read.f();
      }
    }
    this.deconstructing = readPayload(read);
  }
}

// ===========================================================================
// config handlers (Java config(...) registrations — attached in blocks.ts rows)
// ===========================================================================

/** Java PayloadSource.canProduce(Block) — PayloadSource.java L89-91. */
export function canProduceBlock(b: Block, self: Block): boolean {
  return b.isVisible() && b.size < self.size && !(b instanceof CoreBlockDef)
    && !state.rules.isBannedBlock(b.name) && b.environmentBuildable();
}

/** Java PayloadSource.canProduce(UnitType) — PayloadSource.java L93-95. */
export function canProduceUnit(t: UnitType): boolean {
  return !t.hidden && !state.rules.isBannedUnit(t.name) && t.supportsEnv(state.rules.env);
}

/** Java PayloadRouter.canSort(Block) — PayloadRouter.java L54-56. */
export function canSortBlock(b: Block, self: Block): boolean {
  return b.isVisible() && b.size <= self.size && !(b instanceof CoreBlockDef)
    && !state.rules.isBannedBlock(b.name) && b.environmentBuildable();
}

/** Java PayloadRouter.canSort(UnitType) — PayloadRouter.java L58-60. */
export function canSortUnit(t: UnitType): boolean {
  return !t.hidden && !state.rules.isBannedUnit(t.name) && t.supportsEnv(state.rules.env);
}

/** Java config(Block) — PayloadSource.java L45-52. */
export function payloadSourceConfigBlock(build: Building, value: unknown): void {
  const b = build as PayloadSourceBuild;
  const block = value as Block;
  if (block != null && canProduceBlock(block, b.block) && b.configBlock !== block) {
    b.configBlock = block;
    b.unitType = null;
    b.payload = null;
    b.scl = 0;
  }
}

/** Java config(UnitType) — PayloadSource.java L54-61. */
export function payloadSourceConfigUnit(build: Building, value: unknown): void {
  const b = build as PayloadSourceBuild;
  const unit = value as UnitType;
  if (unit != null && canProduceUnit(unit) && b.unitType !== unit) {
    b.unitType = unit;
    b.configBlock = null;
    b.payload = null;
    b.scl = 0;
  }
}

/** Java configClear — PayloadSource.java L63-68. */
export function payloadSourceConfigClear(build: Building): void {
  const b = build as PayloadSourceBuild;
  b.configBlock = null;
  b.unitType = null;
  b.payload = null;
  b.scl = 0;
}

/** Java config(Block/UnitType) — PayloadRouter.java L36-38. */
export function payloadRouterConfig(build: Building, value: unknown): void {
  (build as PayloadRouterBuild).sorted = value as UnlockableContent | null;
}

/** Java configClear — PayloadRouter.java L38. */
export function payloadRouterConfigClear(build: Building): void {
  (build as PayloadRouterBuild).sorted = null;
}

// ===========================================================================
// W20-A6 — the payload economy back half
// ===========================================================================

/** Java Block flag default used by PayloadLoader family (PayloadLoader.java
 *  ctor L46: canOverdrive = false; set by blocks-def already). */

/** PayloadLoader timer id — Java `final int timerLoad = timers++` per block
 *  class (PayloadLoader.java L20); the port shares the behavior-bridge timer
 *  space (dump..idle = 0-6), so this block-local id is 7. */
export const payloadTimerLoad = 7;

/** ConsumePowerDynamic — mindustry/world/consumers/ConsumePowerDynamic.java
 *  (whole class): a power consumer whose per-tick request is a function of
 *  the building. Used by PayloadLoader.init (L77-84) for the dynamic
 *  base + battery-charging power draw. */
export class ConsumePowerDynamic extends ConsumePower {
  constructor(
    /** Displayed usage (Java displayedPowerUsage; stat-only). */
    public displayedPowerUsage: number,
    private readonly usageFn: (build: Building) => number,
  ) {
    super(0, 0, false);
  }

  override requestedPower(entity: Building): number {
    return this.usageFn(entity);
  }
}

// ===========================================================================
// PayloadSeq — mindustry/type/PayloadSeq.java (whole class)
// ===========================================================================

/** PayloadSeq.java L10-113 — an ObjectIntMap of UnlockableContent → count
 *  with a running total. The UnitAssembler's stored payload inventory.
 *  Keys are stored structurally (ContentLike) so the class satisfies
 *  building.ts's PayloadSeqLike sense surface. */
export class PayloadSeq {
  private payloads = new Map<ContentLike, number>();
  private totalCount = 0;

  /** Java isEmpty (L14-16). */
  isEmpty(): boolean { return this.totalCount === 0; }

  /** Java any (L18-20). */
  any(): boolean { return this.totalCount > 0; }

  /** Java total() (L22-24) — PayloadSeqLike.total. */
  total(): number { return this.totalCount; }

  /** Java add(UnlockableContent, int) (L30-34). */
  add(block: ContentLike | null, amount: number): void {
    if (block == null) return;
    this.payloads.set(block, (this.payloads.get(block) ?? 0) + amount);
    this.totalCount += amount;
  }

  /** Java remove(UnlockableContent) / remove(content, amount) (L36-42). */
  remove(block: ContentLike | null, amount = 1): void {
    this.add(block, -amount);
  }

  /** Java clear (L61-64). */
  clear(): void {
    this.payloads.clear();
    this.totalCount = 0;
  }

  /** Java get (L66-68) — PayloadSeqLike.get(ContentLike). */
  get(block: ContentLike | null): number {
    return block == null ? 0 : this.payloads.get(block) ?? 0;
  }

  /** Java contains(UnlockableContent, int) (L74-76). */
  contains(block: ContentLike | null, amount: number): boolean {
    return this.get(block) >= amount;
  }

  /** Java contains(UnlockableContent) (L78-80). */
  contains1(block: ContentLike | null): boolean {
    return this.get(block) >= 1;
  }

  /** Java write (L86-95) — size is NEGATED (new-format marker). */
  write(write: Writes): void {
    write.s(-this.payloads.size);
    for (const [key, value] of this.payloads) {
      write.b(key.contentType);
      write.s(key.id);
      write.i(value);
    }
  }

  /** Java read (L97-113) — old (positive) format is block-only. */
  read(read: Reads): void {
    this.totalCount = 0;
    this.payloads.clear();
    const amount = read.s();
    if (amount >= 0) {
      // old format, block only - can safely ignore, really
      for (let i = 0; i < amount; i++) {
        this.add(content.get<Block>(ContentType.block, read.s()), read.i());
      }
    } else {
      // new format
      for (let i = 0; i < -amount; i++) {
        // Java PayloadSeq.java read L109: `ContentType.all[read.ub()]` —
        // unsigned content-type byte (W26 b/ub split; was `read.b() & 0xff`
        // under the old unsigned-b() deviation).
        this.add(content.get<UnlockableContent>(ContentTypeAll[read.ub()], read.s()), read.i());
      }
    }
  }
}

// ===========================================================================
// BlockProducerBuild — BlockProducer.java L77-183 (BlockProducerBuild)
// ===========================================================================

/** BlockProducer stats shape (blocks-def.ts BlockProducerBlock). */
export interface BlockProducerStats extends PayloadBlockStats {
  buildSpeed?: number;
  minBlockSize?: number;
  maxBlockSize?: number;
}

/**
 * Generic building that produces other buildings as BuildPayloads
 * (BlockProducer.java L77+). The port drops the Java generic
 * (payload: Payload | null on the base).
 */
export abstract class BlockProducerBuild extends PayloadBlockBuild {
  progressv = 0;
  time = 0;
  heat = 0;

  /** Java recipe() (L80) — the block being produced, null when idle. */
  abstract recipe(): Block | null;

  get buildSpeed(): number {
    return st<BlockProducerStats>(this.block).buildSpeed ?? 0.4;
  }

  /** Java acceptItem (L83-85). */
  acceptItem(_source: Building, item: Item): boolean {
    return this.items!.get(item) < this.getMaximumAccepted(item);
  }

  /** Java getMaximumAccepted (L88-94). */
  getMaximumAccepted(item: Item): number {
    const recipe = this.recipe();
    if (recipe === null) return 0;
    for (const stack of recipe.requirements) {
      if (stack.item === item) return stack.amount * 2;
    }
    return 0;
  }

  /** Java acceptPayload (L97-99) — producers never take payloads in. */
  acceptPayload(_source: Building | null, _payload: Payload): boolean {
    return false;
  }

  /** Java shouldConsume (L102-104). */
  shouldConsume(): boolean {
    return super.shouldConsume() && this.recipe() !== null;
  }

  /** Java updateTile (L107-128). */
  updateTile(): void {
    super.updateTile();
    const recipe = this.recipe();
    const produce = recipe !== null && this.efficiency > 0 && this.payload === null;

    if (produce) {
      this.progressv += this.buildSpeed * this.edelta();

      if (this.progressv >= recipe!.buildTime) {
        this.consume();
        this.payload = new BuildPayload(recipe!, this.team);
        // Java: payload.block().placeEffect.at(x, y, payload.size()/tilesize)
        // (this.payload is typed Payload on the base — narrow to BuildPayload,
        // whose block() carries the Block stats).
        const produced = this.payload as BuildPayload;
        runEffect(produced.block().placeEffect, this.x, this.y, produced.size() / tilesize);
        this.payVector.zero();
        this.progressv %= 1;
      }
    }

    this.heat = Mathf.lerpDelta(this.heat, produce ? 1 : 0, 0.15);
    this.time += this.heat * this.delta();

    this.moveOutPayload();
  }

  /** Java draw (L131-164). */
  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.region);
    if (region !== null) Draw.rect(region, this.x, this.y);
    const out = findFactoryRegion(this.block, '-out');
    if (out !== null) Draw.rect(out, this.x, this.y, this.rotdeg());

    const recipe = this.recipe();
    if (recipe !== null) {
      Drawf.shadow(this.x, this.y, recipe.size * tilesize * 2, this.progressv / recipe.buildTime);
      // Java L138-151: Shaders.blockbuild pass over recipe.getGeneratedIcons()
      // — the port draws the combined fullIcon once through the same
      // CPU-evaluated build-shader core (documented deviation, see header).
      const preview = findRegion(recipe.icon());
      if (preview !== null) {
        const rotation = recipe.rotate ? this.rotdeg() : 0;
        const progress = this.progressv / recipe.buildTime;
        const time = this.time;
        const x = this.x, y = this.y;
        // Java L138: Draw.draw(Layer.blockBuilding, ...) — queued via
        // queueZDraw so it flushes at Layer.groundUnit (60), the exact Java
        // sorted position of 40 (W21-B1; the old layer.ts drawZ only
        // flushed at the flyingUnit/115 boundary, over bullets).
        queueZDraw(Layer.blockBuilding, () => {
          GfxDrawf.constructXY(x, y, preview, rotation, progress, 1, time);
        });
      }
      // Java L152-158: accent scan line at Layer.blockBuilding + 1 (41).
      {
        const x = this.x, y = this.y;
        const heat = this.heat;
        const time = this.time;
        const size = recipe.size;
        queueZDraw(Layer.blockBuilding + 1, () => {
          Draw.color(Pal.accent, heat);
          Lines.stroke(1);
          Lines.lineAngleCenter(
            x + Mathf.sin(time, 10, Vars.tilesize / 2 * size + 1),
            y, 90, size * Vars.tilesize + 1);
          Draw.reset();
        });
      }
    }

    this.drawPayload();

    // Java L162-163: Draw.z(Layer.blockBuilding + 1.1f) + topRegion — queued
    // at 41.1 (W21-B1), above the payload (35) and the construct (40/41).
    const top = findFactoryRegion(this.block, '-top');
    if (top !== null) {
      const x = this.x, y = this.y;
      queueZDraw(Layer.blockBuilding + 1.1, () => {
        Draw.rect(top, x, y);
      });
    }
  }

  /** Java sense (L167-170). */
  sense(sensor: LAccessE): number {
    if (sensor === LAccess.progress) return this.progressv;
    return super.sense(sensor);
  }

  /** Java write (L173-176). */
  write(write: Writes): void {
    super.write(write);
    write.f(this.progressv);
  }

  /** Java read (L179-182). */
  read(read: Reads, revision: number): void {
    super.read(read, revision);
    this.progressv = read.f();
  }
}

// ===========================================================================
// ConstructorBuild — Constructor.java L58-100 (ConstructorBuild)
// ===========================================================================

/** Constructor stats shape (blocks-def.ts ConstructorBlockDef). */
export interface ConstructorStats extends BlockProducerStats {
  /** block content-name filter ([] = all matching produceable blocks). */
  filter?: string[];
}

/** Java Constructor.canProduce (Constructor.java L54-56). */
export function constructorCanProduce(b: Block, self: Block): boolean {
  const stats = st<ConstructorStats>(self);
  const minBlockSize = stats.minBlockSize ?? 1;
  const maxBlockSize = stats.maxBlockSize ?? 2;
  const filter = stats.filter ?? [];
  return b.isVisible()
    && b.size >= minBlockSize && b.size <= maxBlockSize
    && !(b instanceof CoreBlockDef)
    && !state.rules.isBannedBlock(b.name)
    && b.environmentBuildable()
    && (filter.length === 0 || filter.includes(b.name));
}

/** Java ConstructorBuild (Constructor.java L58-100). */
export class ConstructorBuild extends BlockProducerBuild {
  /** Java field recipe (@Nullable Block). */
  recipev: Block | null = null;

  /** Java recipe() (L62-64). */
  recipe(): Block | null {
    return this.recipev;
  }

  /** Java config() (L72-74). */
  config(): unknown {
    return this.recipev;
  }

  /** Java drawSelect (L77-87) — BuildingComp.drawItemSelection shape
   *  (the icon at the block's top-left corner, dark-gray shadow + main pass;
   *  the 24f icon size is ICON_SMALL — see PayloadRouterBuild.drawSelect). */
  drawSelect(): void {
    if (this.recipev !== null) {
      const dx = this.x - this.block.size * tilesize / 2, dy = this.y + this.block.size * tilesize / 2;
      const region = findRegion(this.recipev.icon());
      if (region !== null && region.height > 0) {
        const h = ICON_SMALL / 4, s = h * (region.width / region.height);
        Draw.mixcol(Color.darkGray, 1);
        Draw.rect(region, dx, dy - 1, s, h);
        Draw.reset();
        Draw.rect(region, dx, dy, s, h);
      }
    }
  }

  /** Java write (L90-93). */
  write(write: Writes): void {
    super.write(write);
    write.s(this.recipev === null ? -1 : this.recipev.id);
  }

  /** Java read (L96-99). */
  read(read: Reads, revision: number): void {
    super.read(read, revision);
    this.recipev = content.get<Block>(ContentType.block, read.s()) ?? null;
  }
}

/** Java Constructor config(Block) (Constructor.java L32-37):
 *  `if(tile.recipe != block) tile.progress = 0f; if(canProduce(block)) tile.recipe = block;` */
export function constructorConfig(build: Building, value: unknown): void {
  const b = build as ConstructorBuild;
  const block = value as Block | null;
  if (b.recipev !== block) b.progressv = 0;
  if (block != null && constructorCanProduce(block, b.block)) {
    b.recipev = block;
  }
}

/** Java Constructor configClear (Constructor.java L31/L38). */
export function constructorConfigClear(build: Building): void {
  (build as ConstructorBuild).recipev = null;
}

// ===========================================================================
// PayloadLoaderBuild — PayloadLoader.java L86-261 (PayloadLoaderBuild)
// ===========================================================================

/** PayloadLoader stats shape (blocks-def.ts PayloadLoaderBlock). */
export interface PayloadLoaderStats extends PayloadBlockStats {
  loadPowerDynamic?: boolean;
}

/** Java PayloadLoader defaults (PayloadLoader.java L22-27). */
interface PayloadLoaderConstants {
  loadTime: number;
  itemsLoaded: number;
  liquidsLoaded: number;
  maxBlockSize: number;
  maxPowerConsumption: number;
}
const LOADER_DEFAULTS: PayloadLoaderConstants = {
  loadTime: 2,
  itemsLoaded: 8,
  liquidsLoaded: 40,
  maxBlockSize: 3,
  maxPowerConsumption: 40,
};

/** Java PayloadLoaderBuild (PayloadLoader.java L86-261). */
export class PayloadLoaderBuild extends PayloadBlockBuild {
  /** Java field exporting (L87). */
  exporting = false;

  get loadTime(): number { return LOADER_DEFAULTS.loadTime; }
  get itemsLoaded(): number { return LOADER_DEFAULTS.itemsLoaded; }
  get liquidsLoaded(): number { return LOADER_DEFAULTS.liquidsLoaded; }
  get maxBlockSize(): number { return LOADER_DEFAULTS.maxBlockSize; }
  get maxPowerConsumption(): number { return LOADER_DEFAULTS.maxPowerConsumption; }

  /** The dynamic power consumer's base draw (PayloadLoader.init L78-83;
   *  wired by applyPayloadEconomy — the static consumePower usage). */
  basePowerUse = 0;

  /** Java acceptPayload (L90-101). */
  acceptPayload(_source: Building | null, payload: Payload): boolean {
    if (!(super.acceptPayload(_source, payload) && payload.fits(this.maxBlockSize)
      && payload instanceof BuildPayload)) {
      return false;
    }
    const build = payload.build;
    const block = payload.block();
    return (
      // item container
      (block.hasItems && block.unloadable && block.itemCapacity >= 10 && block.size <= this.maxBlockSize)
      // liquid container
      || (block.hasLiquids && block.liquidCapacity >= 10)
      // battery
      || (build.block!.consPower !== null && build.block!.consPower.buffered)
    );
  }

  /** Java handlePayload (L104-107). */
  handlePayload(source: Building | null, payload: Payload): void {
    super.handlePayload(source, payload);
    this.exporting = false;
  }

  /** Java acceptItem (L110-112). */
  acceptItem(source: Building, item: Item): boolean {
    return this.items!.total < this.block.itemCapacity && !(source instanceof PayloadUnloaderBuild);
  }

  /** Java acceptLiquid (L115-117). */
  acceptLiquid(source: Building, liquid: Liquid): boolean {
    return (this.liquids!.current() === liquid || this.liquids!.currentAmount() < 0.2)
      && !(source instanceof PayloadUnloaderBuild);
  }

  /** Java draw (L120-145). */
  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.region);
    if (region !== null) Draw.rect(region, this.x, this.y);

    // draw input
    const inRegion = findFactoryRegion(this.block, '-in');
    let fallback = true;
    if (inRegion !== null) {
      for (let i = 0; i < 4; i++) {
        if (this.blends(i) && i !== this.rotation) {
          Draw.rect(inRegion, this.x, this.y, (i * 90) - 180);
          fallback = false;
        }
      }
      if (fallback) Draw.rect(inRegion, this.x, this.y, this.rotation * 90);
    }

    const out = findFactoryRegion(this.block, '-out');
    if (out !== null) Draw.rect(out, this.x, this.y, this.rotdeg());

    // drawn below payload so 3x3 blocks don't look even weirder
    const top = findFactoryRegion(this.block, '-top');
    if (top !== null) Draw.rect(top, this.x, this.y);

    // Java L136-138: Draw.z(Layer.blockOver) + drawPayload() — the payload
    // queues itself at 35 inside drawPayload (W21-B1).
    Draw.z(Layer.blockOver);
    this.drawPayload();

    // Java L139-143: overRegion at Layer.blockOver + 0.1 (35.1) — queued as
    // a sibling so it stays ABOVE the (deferred) payload sprite, like Java's
    // sorted batch (z 35.1 > 35).
    const over = findRegion(`${this.block.name}-over`);
    if (over !== null) {
      const x = this.x, y = this.y;
      queueZDraw(Layer.blockOver + 0.1, () => {
        Draw.rect(over, x, y);
      });
    }
  }

  /** Java updateTile (L148-217). */
  updateTile(): void {
    super.updateTile();
    if (this.shouldExport()) {
      this.moveOutPayload();
    } else if (this.moveInPayload() && this.payload instanceof BuildPayload) {
      const payload = this.payload;

      // load up items
      if (payload.block().hasItems && this.items!.any()) {
        let acceptedAny = true;
        if (this.efficiency > 0.01 && this.timer(payloadTimerLoad, this.loadTime / this.efficiency)) {
          acceptedAny = false;
          // load up items a set amount of times
          for (let j = 0; j < this.itemsLoaded && this.items!.any(); j++) {
            for (const item of content.byType(ContentType.item) as Item[]) {
              if (this.items!.get(item) > 0) {
                if (payload.build.acceptItem(payload.build, item)) {
                  payload.build.handleItem(payload.build, item);
                  this.items!.remove(item, 1);
                  acceptedAny = true;
                  break;
                } else if (payload.block().separateItemCapacity || payload.block().consumesItem(item)) {
                  this.exporting = true;
                  break;
                }
              }
            }
          }
        }
        if (!acceptedAny) {
          this.exporting = true;
        }
      }

      // load up liquids
      if (payload.block().hasLiquids && this.liquids!.currentAmount() >= 0.001) {
        const liq = this.liquids!.current();
        const total = this.liquids!.currentAmount();
        const flow = Math.min(
          Math.min(this.liquidsLoaded * this.edelta(), payload.block().liquidCapacity - payload.build.liquids!.get(liq)),
          total,
        );
        if (payload.build.acceptLiquid(payload.build, liq)) {
          payload.build.liquids!.add(liq, flow);
          this.liquids!.remove(liq, flow);
        } else {
          this.exporting = true;
        }
      }

      // load up power
      if (this.hasBattery()) {
        // base power input that in raw units
        const powerInput = this.power!.status * (this.basePowerUse + this.maxPowerConsumption);
        // how much is actually usable
        const availableInput = Math.max(powerInput - this.basePowerUse, 0);

        // charge the battery
        const cap = payload.block().consPower!.capacity;
        payload.build.power!.status += availableInput / cap * this.edelta();

        // export if full
        if (payload.build.power!.status >= 1) {
          this.exporting = true;
          payload.build.power!.status = Mathf.clamp(payload.build.power!.status);
        }
      }
    }
  }

  /** Java fraction (L219-225). */
  fraction(): number {
    const payload = this.payload;
    if (payload === null) return 0;
    if (!(payload instanceof BuildPayload)) return 0;
    if (payload.build.items !== null && payload.block().hasItems) {
      return payload.build.items.total / payload.block().itemCapacity;
    }
    if (payload.build.liquids !== null && payload.block().hasLiquids) {
      return payload.build.liquids.currentAmount() / payload.block().liquidCapacity;
    }
    if (this.hasBattery()) return payload.build.power!.status;
    return 0;
  }

  /** Java shouldExport (L227-233). */
  shouldExport(): boolean {
    const payload = this.payload;
    if (payload === null || !(payload instanceof BuildPayload)) return false;
    const block = payload.block();
    return (
      this.exporting
      || (block.hasLiquids && this.liquids!.currentAmount() >= 0.1
        && payload.build.liquids!.currentAmount() >= block.liquidCapacity - 0.001)
      || (block.hasItems && this.items!.any() && block.separateItemCapacity
        && (content.byType(ContentType.item) as Item[]).some(
          (i) => payload.build.items!.get(i) >= block.itemCapacity && this.items!.get(i) > 0))
      || (this.hasBattery() && payload.build.power!.status >= 0.999999999)
    );
  }

  /** Java hasBattery (L235-237). */
  hasBattery(): boolean {
    const payload = this.payload;
    if (!(payload instanceof BuildPayload)) return false;
    const cons = payload.block().consPower;
    return cons !== null && cons.buffered;
  }

  /** Java shouldConsume (L240-242). */
  shouldConsume(): boolean {
    return this.payload !== null;
  }

  /** Java version (L245-247). */
  version(): number {
    return 1;
  }

  /** Java write (L250-253). */
  write(write: Writes): void {
    super.write(write);
    write.bool(this.exporting);
  }

  /** Java read (L256-261). */
  read(read: Reads, revision: number): void {
    super.read(read, revision);
    if (revision >= 1) {
      this.exporting = read.bool();
    }
  }
}

// ===========================================================================
// PayloadUnloaderBuild — PayloadUnloader.java L32-123 (PayloadUnloaderBuild)
// ===========================================================================

/** Java PayloadUnloader fields (PayloadUnloader.java L9-11). */
const UNLOADER_DEFAULTS = {
  offloadSpeed: 4,
  /** per frame */
  maxPowerUnload: 80,
};

/** Java PayloadUnloaderBuild (PayloadUnloader.java L32-123). */
export class PayloadUnloaderBuild extends PayloadLoaderBuild {
  /** Java field lastOutputPower (L33). */
  lastOutputPower = 0;

  get offloadSpeed(): number { return UNLOADER_DEFAULTS.offloadSpeed; }
  get maxPowerUnload(): number { return UNLOADER_DEFAULTS.maxPowerUnload; }

  /** Java acceptItem (L36-38). */
  acceptItem(_source: Building, _item: Item): boolean {
    return false;
  }

  /** Java acceptLiquid (L41-43). */
  acceptLiquid(_source: Building, _liquid: Liquid): boolean {
    return false;
  }

  /** Java getPowerProduction (L46-48). */
  getPowerProduction(): number {
    return this.lastOutputPower;
  }

  /** Java updateTile (L51-109). */
  updateTile(): void {
    if (this.payload !== null) {
      this.payload.update(null, this);
    }
    this.lastOutputPower = 0;

    if (this.shouldExport()) {
      // one-use, disposable block
      if (this.payload instanceof BuildPayload && this.payload.block().instantDeconstruct) {
        runEffect(this.payload.block().breakEffect, this.x, this.y, this.payload.block().size);
        this.payload = null;
      } else {
        this.moveOutPayload();
      }
    } else if (this.moveInPayload() && this.payload instanceof BuildPayload) {
      const payload = this.payload;

      // unload items
      if (payload.block().hasItems && !this.full()) {
        if (this.efficiency > 0.01 && this.timer(payloadTimerLoad, this.loadTime / this.efficiency)) {
          // load up items a set amount of times
          for (let j = 0; j < this.itemsLoaded && !this.full(); j++) {
            for (const item of content.byType(ContentType.item) as Item[]) {
              if (payload.build.items!.get(item) > 0) {
                payload.build.items!.remove(item, 1);
                this.items!.add(item, 1);
                break;
              }
            }
          }
        }
      }

      // unload liquids
      if (payload.block().hasLiquids && payload.build.liquids!.currentAmount() >= 0.01
        && (this.liquids!.current() === payload.build.liquids!.current()
          || this.liquids!.currentAmount() <= 0.2)) {
        const liq = payload.build.liquids!.current();
        const remaining = this.block.liquidCapacity - this.liquids!.currentAmount();
        const flow = Math.min(
          Math.min(this.liquidsLoaded * this.edelta(), remaining),
          payload.build.liquids!.currentAmount(),
        );

        this.liquids!.add(liq, flow);
        payload.build.liquids!.remove(liq, flow);
      }

      if (this.hasBattery()) {
        const cap = payload.block().consPower!.capacity;
        const total = payload.build.power!.status * cap;
        const unloaded = Math.min(this.maxPowerUnload * this.edelta(), total);
        this.lastOutputPower = unloaded;
        payload.build.power!.status -= unloaded / cap;
      }
    }

    this.dumpLiquid(this.liquids!.current());
    for (let i = 0; i < this.offloadSpeed; i++) {
      this.dumpAccumulate();
    }
  }

  /** Java full (L111-113). */
  full(): boolean {
    return this.items!.total >= this.block.itemCapacity;
  }

  /** Java shouldExport (L116-122). */
  shouldExport(): boolean {
    const payload = this.payload;
    if (payload === null || !(payload instanceof BuildPayload)) return false;
    const block = payload.block();
    return (
      (!block.hasItems || payload.build.items!.empty())
      && (!block.hasLiquids || payload.build.liquids!.currentAmount() <= 0.011)
      && (!this.hasBattery() || payload.build.power!.status <= 0.0000001)
    );
  }
}
