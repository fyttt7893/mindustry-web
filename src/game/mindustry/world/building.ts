/**
 * Building — port of the generated `mindustry.gen.Building` (v159.7), whose
 * implementation is the merged `mindustry.entities.comp.BuildingComp` +
 * base components (EntityComp / HealthComp / TimerComp / TeamComp). Method
 * merge semantics of the annotation processor are reproduced:
 * - void methods with multiple component bodies run ALL bodies in ascending
 *   @MethodPriority order (e.g. heal() = HealthComp body + BuildingComp body),
 * - methods marked @Replace keep ONLY the highest-priority body
 *   (e.g. update(), damage(float), kill(), isValid() are BuildingComp's),
 * - add()/remove() get the entity-group guard + index handling; here the
 *   group is the World builds cache (world.addBuild / world.removeBuild).
 *
 * Also in this file (world/modules + arc.util ports needed by Building):
 * - arc.util.Interval (timer)
 * - ItemModule / LiquidModule (world/modules/*.java, core + exact save IO;
 *   flow-rate stats are a later wave — W2-H owns the canonical ItemModule)
 *
 * Not ported yet (documented no-ops / TODO): net (Call.*), Fx/Sounds,
 * payloads, sense/logic sensors, UI tables. (Fog visibility IS ported —
 * isDiscovered/inFogTo/updateFogVisibility + the game/fogcontrol.ts data
 * layer, W14-FOG1.)
 */
import { Mathf, Rect } from '@/game/arc/util/math';
import { Color } from '@/game/arc/graphics/color';
import { Draw, Fill } from '@/game/arc/graphics/batch';
import { Layer } from '@/game/mindustry/graphics/layer';
import { Time } from '@/game/arc/util/time';
import { newId } from '@/game/arc/util/struct';
import { Reads, Writes } from '@/game/arc/util/io';
import { content, ContentType } from '@/game/mindustry/core/content';
import { state } from '@/game/mindustry/core/state';
import { Team } from '@/game/mindustry/core/teams';
import { Events, BuildTeamChangeEvent, BlockDestroyEvent, BuildDamageEvent, PlayerRef } from '@/game/mindustry/core/events';
import { Vars } from '@/game/mindustry/core/vars';
import { world } from './world';
import { Tile, Edges, Geometry, emptyTile, Point2 } from './tile';
import { Block, BlockStatus, BlockStatusColors, BlockFlag } from './block';
import { Pal } from '@/game/mindustry/ui/styles';
// W11 orchestrator: A1b's destroy rubble decal + liquid-leak puddles run
// through the LEAF world/building-hooks.ts placeholder module instead of
// static imports of effects.ts/puddles.ts — those edges created the module-eval
// cycle building.ts → effects.ts → behavior-bridge.ts → building.ts (TDZ boot
// crash, see behavior-bridge.ts CYCLE NOTE). Wired at entities/effects.ts +
// entities/puddles.ts module eval (they never import world/building.ts).
import { BuildingFxHooks } from './building-hooks';
import { fogControl, FogRenderHooks } from '../game/fogcontrol';
import { PowerModule } from './power';
import { ItemModule } from '../type/types';
import type { Item, Liquid } from '../type/types';
import {
  ContentLike, GlobalVars, LAccess, LAccessE, isContent, noSensed, rangeOf, toDoubleBitsf,
} from '../logic/logic';

const tilesize = Vars.tilesize;

// ===========================================================================
// arc.util.Interval (port — needed by the timer)
// ===========================================================================

export class Interval {
  private times: number[];

  constructor(capacity: number) {
    this.times = new Array<number>(capacity).fill(0);
  }

  get(time: number): boolean {
    return this.get2(0, time);
  }

  get2(id: number, time: number): boolean {
    if (id >= this.times.length) throw new Error(`Out of bounds! Max timer size is ${this.times.length}!`);
    const got = this.check(id, time);
    if (got) this.times[id] = Time.time;
    return got;
  }

  check(id: number, time: number): boolean {
    return Time.time - this.times[id] >= time || Time.time < this.times[id];
  }

  reset(id: number, time: number): void {
    this.times[id] = Time.time - time;
  }

  clear(): void {
    this.times.fill(0);
  }

  getTime(id: number): number {
    return Time.time - this.times[id];
  }

  getTimes(): number[] {
    return this.times;
  }
}

// ===========================================================================
// world/modules/ItemModule — owned by type/types.ts (W2-H). Imported above.
// ===========================================================================

// ===========================================================================
// world/modules/LiquidModule — core + exact save IO (flow stats: later wave)
// ===========================================================================

export class LiquidModule {
  protected liquids: number[];
  protected currentID: number;

  constructor(capacity?: number) {
    this.liquids = new Array<number>(capacity ?? content.count(ContentType.liquid)).fill(0);
    this.currentID = 0;
  }

  /** Last received or loaded liquid. */
  current(): Liquid {
    return content.get<Liquid>(ContentType.liquid, this.currentID);
  }

  reset(liquid: Liquid, amount: number): void {
    this.liquids.fill(0);
    this.checkArrayCapacity(liquid.id + 1);
    this.liquids[liquid.id] = amount;
    this.currentID = liquid.id;
  }

  set(liquid: Liquid, amount: number): void {
    this.checkArrayCapacity(liquid.id + 1);
    if (amount >= this.liquids[this.currentID]) {
      this.currentID = liquid.id;
    }
    this.liquids[liquid.id] = amount;
  }

  currentAmount(): number {
    return this.liquids[this.currentID] ?? 0;
  }

  get(liquid: Liquid): number {
    if (liquid.id >= this.liquids.length) this.checkArrayCapacity(liquid.id + 1);
    return this.liquids[liquid.id] ?? 0;
  }

  clear(): void {
    this.liquids.fill(0);
  }

  add(liquid: Liquid, amount: number): void {
    this.checkArrayCapacity(liquid.id + 1);
    this.liquids[liquid.id] += amount;
    this.currentID = liquid.id;
  }

  remove(liquid: Liquid, amount: number): void {
    // cap to prevent negative removal
    this.add(liquid, Math.max(-amount, -this.get(liquid)));
  }

  each(cons: (liquid: Liquid, amount: number) => void): void {
    for (let i = 0; i < this.liquids.length; i++) {
      if (this.liquids[i] > 0) {
        cons(content.get<Liquid>(ContentType.liquid, i), this.liquids[i]);
      }
    }
  }

  sum(calc: (liquid: Liquid, amount: number) => number): number {
    let sum = 0;
    for (let i = 0; i < this.liquids.length; i++) {
      if (this.liquids[i] > 0) {
        sum += calc(content.get<Liquid>(ContentType.liquid, i), this.liquids[i]);
      }
    }
    return sum;
  }

  checkArrayCapacity(size: number): void {
    if (this.liquids.length < size) {
      const old = this.liquids;
      this.liquids = new Array<number>(size).fill(0);
      for (let i = 0; i < old.length; i++) this.liquids[i] = old[i];
    }
  }

  /** exact LiquidModule.write: short count, then (short id, float amount)* */
  write(write: Writes): void {
    let amount = 0;
    for (const liquid of this.liquids) {
      if (liquid > 0) amount++;
    }

    write.s(amount);

    for (let i = 0; i < this.liquids.length; i++) {
      if (this.liquids[i] > 0) {
        write.s(i); // liquid ID
        write.f(this.liquids[i]); // liquid amount
      }
    }
  }

  /** exact LiquidModule.read. */
  read(read: Reads, legacy: boolean): void {
    this.liquids.fill(0);
    // Java LiquidModule.java L184/L187: `legacy ? read.ub() : read.s()` —
    // unsigned legacy ids (W26 b/ub split).
    const count = legacy ? read.ub() : read.s();

    for (let j = 0; j < count; j++) {
      const liq = content.get<Liquid>(ContentType.liquid, legacy ? read.ub() : read.s()) ?? null;
      const amount = read.f();
      if (liq !== null) {
        this.checkArrayCapacity(liq.id + 1);
        this.liquids[liq.id] = amount;
        if (amount > (this.liquids[this.currentID] ?? 0)) {
          this.currentID = liq.id;
        }
      }
    }
  }
}

// ===========================================================================
// Building
// ===========================================================================

/** statics from BuildingComp */
// W27-A2R F4 — NOT APPLIED (premise disproved against the actual reference):
// Java v160.8 BuildingComp.java L56 reads
//   `static final float timeToSleep = 60f * 1, recentDamageTime = 60f * 5f;`
// i.e. buildings sleep after 60 TICKS (1 second at 60 TPS), NOT 60 seconds.
// W27-A1's audit note ("Java `60f*60f` — 60 seconds") misread the reference;
// the port's existing `60 * 1` was already 1:1. Kept unchanged deliberately.
const timeToSleep = 60 * 1;
const recentDamageTime = 60 * 5;

/** reused event instances (Java pattern) */
const teamChangeEvent = new BuildTeamChangeEvent();
const bulletDamageEvent = new BuildDamageEvent();

// ---------------------------------------------------------------------------
// deselect wiring (W21-A6, M2 — W20R-R5 handover)
// ---------------------------------------------------------------------------

/**
 * Structural view of Java `control.input.config` (BlockConfigFragment —
 * ui/blockconfig.ts). building.ts must NOT import that module directly: the
 * edge building.ts → ui/blockconfig.ts → world/blocks/storage.ts → building.ts
 * would reorder module evaluation and TDZ-crash the block classes (same class
 * of cycle as BuildingFxHooks in building-hooks.ts). The real fragment is
 * registered by ui/hud.ts at blockConfig.build time; a null hook = headless /
 * UI not built (Java's `!headless` gate, BuildingComp.java L401).
 */
export interface BuildingConfigFragmentApi {
  getSelected(): unknown;
  hideConfig(): void;
}

let buildingConfigFragment: BuildingConfigFragmentApi | null = null;

/** Registers the BlockConfigFragment singleton (called by ui/hud.ts). */
export function setBuildingConfigFragment(frag: BuildingConfigFragmentApi | null): void {
  buildingConfigFragment = frag;
}

export class Building {
  /** static counters (Java: Building.sleepingEntities) */
  public static sleepingEntities = 0;

  // EntityComp / HealthComp / TeamComp imported fields
  id = newId();
  x = 0;
  y = 0;
  health = 0;
  maxHealth = 1;
  dead = false;
  team: Team = Team.derelict;

  // BuildingComp fields
  tile: Tile | null = null;
  block: Block | null = null;
  proximity: Building[] = [];
  cdump = 0;
  rotation = 0;
  lastAccessed: string | null = null;
  visualLiquid = 0;

  /** Each bit corresponds to a team ID (Java long; number here). */
  visibleFlags = 0;
  wasVisible = false;

  enabled = true;
  lastDisabler: Building | null = null;

  power: PowerModule | null = null;
  items: ItemModule | null = null;
  liquids: LiquidModule | null = null;

  /** Base efficiency. Takes the minimum value of all consumers. */
  efficiency = 0;
  /** Same as efficiency, but for optional consumers only. */
  optionalEfficiency = 0;
  /** The efficiency this block *would* have if shouldConsume() returned true. */
  potentialEfficiency = 0;
  /** Whether there are any consumers (aside from power) that have efficiency > 0. */
  shouldConsumePower = false;

  healSuppressionTime = -1;
  lastHealTime = -120 * 10;
  suppressColor = new Color().setHex('bf92f9'); // Pal.sapBullet

  /** Java: field `timer` (Interval) — renamed, `timer(index, time)` is the method. */
  timerInterval = new Interval(6);

  // private BuildingComp state
  private lastDamageTime = -recentDamageTime;
  private timeScale = 1;
  private timeScaleDuration = 0;
  private dumpAccum = 0;
  private sleeping = false;
  private sleepTime = 0;
  private _initialized = false;

  // used only by the indexer (entities wave)
  wasDamaged = false;
  hitTime = 0;

  /** EntityComp.added flag. */
  added = false;

  // -------------------------------------------------------------------------
  // initialization
  // -------------------------------------------------------------------------

  /** Sets this tile entity data to this and adds it if necessary. */
  init(tile: Tile, team: Team, shouldAdd: boolean, rotation: number): this {
    if (!this._initialized) {
      this.create(tile.block, team);
    } else {
      if (this.block!.hasPower) {
        this.power!.init = false;
        // reinit power graph
        new PowerModule().graph.add(this);
      }
    }
    this.proximity.length = 0;
    this.rotation = rotation;
    this.tile = tile;

    this.set(tile.drawx(), tile.drawy());

    if (shouldAdd) {
      this.add();
      // ambient sound source — audio wave
    }

    this.checkAllowUpdate();
    this.created();

    return this;
  }

  /** Sets up all the necessary variables, but does not add this entity anywhere. */
  create(block: Block, team: Team): this {
    this.block = block;
    this.team = team;

    this.health = block.health;
    this.maxHealth = block.health;
    this.timerInterval = new Interval(block.timers);

    if (block.hasItems) this.items = new ItemModule();
    if (block.hasLiquids) this.liquids = new LiquidModule();
    if (block.hasPower) {
      this.power = new PowerModule();
      this.power.graph.add(this);
    }

    this._initialized = true;

    return this;
  }

  // EntityComp
  isAdded(): boolean {
    return this.added;
  }

  /** group add (Groups.build stand-in: world builds cache + team data). */
  add(): void {
    if (this.added) return;
    world.addBuild(this);
    this.added = true;
    if (this.power !== null) {
      this.power.graph.checkAdd();
    }
  }

  /** group remove. */
  remove(): void {
    if (!this.added) return;
    world.removeBuild(this);
    this.added = false;
  }

  get tileX(): number {
    return this.tile!.x;
  }

  get tileY(): number {
    return this.tile!.y;
  }

  set(x: number, y: number): void {
    this.x = x;
    this.y = y;
  }

  // -------------------------------------------------------------------------
  // timer (TimerComp)
  // -------------------------------------------------------------------------

  timer(index: number, time: number): boolean {
    if (!Number.isFinite(time)) return false;
    return this.timerInterval.get2(index, time);
  }

  // -------------------------------------------------------------------------
  // IO (exact SaveVersion building chunk)
  // -------------------------------------------------------------------------

  writeBase(write: Writes): void {
    //TODO(Java): legacy module mess kept as-is for save compatibility
    const writeVisibility = state.rules.fog && this.visibleFlags !== 0;

    write.f(this.health);
    write.b(this.rotation | 0b10000000);
    write.b(this.team.id);
    write.b(writeVisibility ? 4 : 3); // version
    write.b(this.enabled ? 1 : 0);
    // write presence of items/power/liquids/cons, so removing/adding them does not corrupt future saves.
    write.b(this.moduleBitmask());
    if (this.items !== null) this.items.write(write);
    if (this.power !== null) this.power.write(write);
    if (this.liquids !== null) this.liquids.write(write);

    // write timescale if relevant
    if (this.timeScale !== 1) {
      write.f(this.timeScale);
      write.f(this.timeScaleDuration);
    }

    if (this.lastDisabler !== null && this.lastDisabler.isValid()) {
      write.i(this.lastDisabler.pos());
    }

    // efficiency is written as two bytes to save space
    write.b(Math.trunc(Mathf.clamp(this.efficiency, 0, 1) * 255));
    write.b(Math.trunc(Mathf.clamp(this.optionalEfficiency, 0, 1) * 255));

    // only write visibility when necessary, saving 8 bytes - implies new version
    if (writeVisibility) {
      write.l(BigInt(this.visibleFlags));
    }
  }

  readBase(read: Reads): void {
    // cap health by block health in case of nerfs
    this.health = Math.min(read.f(), this.block!.health);
    const rot = read.b();
    this.team = Team.get(read.b());

    this.rotation = rot & 0b01111111;

    let moduleBits = this.moduleBitmask();
    let legacy = true;
    let version = 0;

    // new version
    if ((rot & 0b10000000) !== 0) {
      version = read.b(); // version of entity save
      if (version >= 1) {
        const on = read.b();
        this.enabled = on === 1;
      }

      // get which modules should actually be read; this was added in version 2
      if (version >= 2) {
        moduleBits = read.b(); // (unsigned in Java: read.ub(); our b() is unsigned)
      }
      legacy = false;
    }

    if ((moduleBits & 1) !== 0) (this.items === null ? new ItemModule() : this.items).read(read, legacy);
    if ((moduleBits & (1 << 1)) !== 0) (this.power === null ? new PowerModule() : this.power).read(read);
    if ((moduleBits & (1 << 2)) !== 0) (this.liquids === null ? new LiquidModule() : this.liquids).read(read, legacy);
    // 1 << 3 is skipped (old consume module)
    if ((moduleBits & (1 << 4)) !== 0) {
      this.timeScale = read.f();
      this.timeScaleDuration = read.f();
    }
    if ((moduleBits & (1 << 5)) !== 0) {
      this.lastDisabler = world.build(read.i());
    }

    // unnecessary consume module read in version 2 and below
    if (version <= 2) read.bool();

    // version 3 has efficiency numbers instead of bools
    if (version >= 3) {
      this.efficiency = this.potentialEfficiency = read.b() / 255;
      this.optionalEfficiency = read.b() / 255;
    }

    // version 4 has visibility flags
    if (version === 4) {
      this.visibleFlags = Number(read.l());
    }
  }

  moduleBitmask(): number {
    return (
      (this.items !== null ? 1 : 0) |
      (this.power !== null ? 1 << 1 : 0) |
      (this.liquids !== null ? 1 << 2 : 0) |
      (1 << 3) | // old consume module
      (this.timeScale !== 1 ? 1 << 4 : 0) |
      (this.lastDisabler !== null && this.lastDisabler.isValid() ? 1 << 5 : 0)
    );
  }

  writeAll(write: Writes): void {
    this.writeBase(write);
    this.write(write);
  }

  readAll(read: Reads, revision: number): void {
    this.readBase(read);
    this.read(read, revision);
  }

  writeSync(write: Writes): void {
    this.writeAll(write);
  }

  readSync(read: Reads, revision: number): void {
    this.readAll(read, revision);
  }

  /** Overridden by subclasses! */
  write(_write: Writes): void {}

  /** Overridden by subclasses! */
  read(_read: Reads, _revision: number): void {}

  /** Returns the version of this Building IO code. */
  version(): number {
    return 0;
  }

  // -------------------------------------------------------------------------
  // position / rotation utilities
  // -------------------------------------------------------------------------

  pos(): number {
    return this.tile!.pos();
  }

  /** packed position of this building's center (Java: pos()). */
  packedPos(): number {
    return this.pos();
  }

  rotdeg(): number {
    return this.rotation * 90;
  }

  /** preferred rotation of the main texture region */
  drawrot(): number {
    return this.block!.rotate && this.block!.rotateDraw ? this.rotation * 90 : 0;
  }

  floor(): Block {
    return this.tile!.floor;
  }

  hitSize(): number {
    return this.tile!.block.size * tilesize;
  }

  dst(x: number, y: number): number {
    return Mathf.dst(this.x, this.y, x, y);
  }

  dst2(x: number, y: number): number {
    return Mathf.dst2(this.x, this.y, x, y);
  }

  within(dst: number, x: number, y: number): boolean {
    return this.dst2(x, y) <= dst * dst;
  }

  nearby(dx: number, dy: number): Building | null {
    return world.build(this.tile!.x + dx, this.tile!.y + dy);
  }

  nearbyRot(rotation: number): Building | null {
    switch (rotation) {
      case 0: return world.build(this.tile!.x + 1, this.tile!.y);
      case 1: return world.build(this.tile!.x, this.tile!.y + 1);
      case 2: return world.build(this.tile!.x - 1, this.tile!.y);
      case 3: return world.build(this.tile!.x, this.tile!.y - 1);
      default: return null;
    }
  }

  relativeTo(tile: Tile): number;
  relativeTo(build: Building): number;
  relativeTo(cx: number, cy: number): number;
  relativeTo(tileOrBuildOrCx: Tile | Building | number, cy?: number): number {
    if (typeof tileOrBuildOrCx === 'number') return this.tile!.absoluteRelativeTo(tileOrBuildOrCx, cy!);
    if (tileOrBuildOrCx instanceof Building) {
      const build = tileOrBuildOrCx;
      if (Math.abs(this.x - build.x) > Math.abs(this.y - build.y)) {
        if (this.x <= build.x - 1) return 0;
        if (this.x >= build.x + 1) return 2;
      } else {
        if (this.y <= build.y - 1) return 1;
        if (this.y >= build.y + 1) return 3;
      }
      return -1;
    }
    return this.tile!.relativeTo(tileOrBuildOrCx);
  }

  relativeToEdge(other: Tile): number {
    // Java BuildingComp.relativeToEdge (L547-549):
    //   relativeTo(Edges.getFacingEdge(other, tile)) — the FACING EDGE is on
    //   OTHER's block (Edges.getFacingEdge(Tile,Tile) — Edges.java L57-60 —
    //   clamps the FIRST arg's multiblock bounds toward the second), and
    //   relativeTo(Tile) → relativeTo(tile.x, tile.y) → tile.absoluteRelativeTo
    //   (BuildingComp.java L551-553 — the multiblock-aware float variant, NOT
    //   the strict adjacent-only Tile.relativeTo). The old port computed THIS
    //   block's edge with the strict variant, which for every 1×1 block
    //   resolved to its own tile → constant -1 (W19-A4; W19-B1 audit §5
    //   handoff. distribution.ts keeps its identical local relativeToEdgeOf).
    const facing = Edges.getFacingEdge(other.block, other.x, other.y, this.tile!);
    return this.tile!.absoluteRelativeTo(facing.x, facing.y);
  }

  /** Multiblock front. */
  front(): Building | null {
    const trns = Math.trunc(this.block!.size / 2) + 1;
    return this.nearby(Geometry.d4xi(this.rotation) * trns, Geometry.d4yi(this.rotation) * trns);
  }

  /** Multiblock back. */
  back(): Building | null {
    const trns = Math.trunc(this.block!.size / 2) + 1;
    return this.nearby(Geometry.d4xi(this.rotation + 2) * trns, Geometry.d4yi(this.rotation + 2) * trns);
  }

  /** Multiblock left. */
  left(): Building | null {
    const trns = Math.trunc(this.block!.size / 2) + 1;
    return this.nearby(Geometry.d4xi(this.rotation + 1) * trns, Geometry.d4yi(this.rotation + 1) * trns);
  }

  /** Multiblock right. */
  right(): Building | null {
    const trns = Math.trunc(this.block!.size / 2) + 1;
    return this.nearby(Geometry.d4xi(this.rotation + 3) * trns, Geometry.d4yi(this.rotation + 3) * trns);
  }

  eachEdge(cons: (tile: Tile) => void): void {
    for (const edge of this.block!.getEdges()) {
      const other = world.tile(this.tile!.x + edge.x, this.tile!.y + edge.y);
      if (other !== null) {
        cons(other);
      }
    }
  }

  findClosestEdge(to: { x: number; y: number } | null, solid: (tile: Tile) => boolean): Tile | null {
    if (to === null) return null;
    let best: Tile | null = null;
    let mindst = 0;
    for (const point of Edges.getEdges(this.block!.size)) {
      const other = world.tile(this.tile!.x + point.x, this.tile!.y + point.y);
      if (other !== null && !solid(other) && (best === null || Mathf.dst2(to.x, to.y, other.worldx(), other.worldy()) < mindst)) {
        best = other;
        mindst = Mathf.dst2(to.x, to.y, other.worldx(), other.worldy());
      }
    }
    return best;
  }

  // -------------------------------------------------------------------------
  // state / validity
  // -------------------------------------------------------------------------

  isValid(): boolean {
    return this.tile !== null && this.tile.build === this && !this.dead;
  }

  isPayload(): boolean {
    return this.tile === emptyTile;
  }

  isDiscovered(viewer: Team | null): boolean {
    // Java: BuildingComp.isDiscovered (BuildingComp.java L315-333) — outside
    // the limited map area (darkness >= 3) nothing is discoverable; without
    // static fog everything is; blocks > 2 tiles check 5 sample points
    // because a big block counts as discovered when any corner region is.
    if (state.rules.limitMapArea && world.getDarkness(this.tile!.x, this.tile!.y) >= 3) {
      return false;
    }

    if (viewer === null || !state.rules.staticFog || !state.rules.fog) {
      return true;
    }

    if (this.block!.size <= 2) {
      return fogControl.isDiscovered(viewer, this.tile!.x, this.tile!.y);
    }

    const s = Math.trunc(this.block!.size / 2);
    const tx = this.tile!.x, ty = this.tile!.y;
    return (
      fogControl.isDiscovered(viewer, tx, ty) ||
      fogControl.isDiscovered(viewer, tx - s, ty - s) ||
      fogControl.isDiscovered(viewer, tx - s, ty + s) ||
      fogControl.isDiscovered(viewer, tx + s, ty + s) ||
      fogControl.isDiscovered(viewer, tx + s, ty - s)
    );
  }

  /** Java: BuildingComp.inFogTo (BuildingComp.java L2227-2245, @Replace over
   * TeamComp L22-24) — hidden when undiscovered (static) or no covered tile
   * is currently visible (dynamic). */
  inFogTo(viewer: Team | null): boolean {
    if (this.team === viewer || !state.rules.fog) return false;

    const size = this.block!.size, of = this.block!.sizeOffset;
    const tx = this.tile!.x, ty = this.tile!.y;

    if (!this.isDiscovered(viewer)) return true;

    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        if (fogControl.isVisibleTile(viewer, tx + x + of, ty + y + of)) {
          return false;
        }
      }
    }

    return true;
  }

  /**
   * When a block is newly revealed outside of camera view range, it is
   * updated on the minimap. (Java: BuildingComp.updateFogVisibility,
   * BuildingComp.java L2283-2287; called by FogControl.update's 1/5 building
   * sweep.) The renderer calls (updateShadow/minimap.update) route through
   * FogRenderHooks (wired by the render side, W14-FOG2/G4); Java's
   * `if(block.drawCached) recache()` is a no-op here — the port draws every
   * building dynamically (blockrenderer.ts SIMPLIFICATIONS).
   */
  updateFogVisibility(): void {
    if (!this.wasVisible && !this.inFogTo(Vars.player.team)) {
      this.visibleFlags |= 1 << Vars.player.team.id;
      this.wasVisible = true;
      FogRenderHooks.buildingRevealed(this);
    }
  }

  interactable(team: Team): boolean {
    return state.teams.canInteract(team, this.team);
  }

  cheating(): boolean {
    return this.team.rules().cheat;
  }

  status(): BlockStatus {
    if (!this.enabled) {
      return BlockStatus.logicDisable;
    }

    if (!this.shouldConsume()) {
      return BlockStatus.noOutput;
    }

    if (this.efficiency <= 0 || !this.productionValid()) {
      return BlockStatus.noInput;
    }

    return ((state.tick / 30) % 1) < this.efficiency ? BlockStatus.active : BlockStatus.noInput;
  }

  /** @return whether this block is allowed to update based on team/environment. */
  allowUpdate(): boolean {
    const r = state.rules;
    return (
      this.team !== Team.derelict &&
      this.block!.supportsEnv(r.env) &&
      // check if outside map limit (privileged blocks are exempt)
      (this.block!.privileged || !r.limitMapArea || !r.disableOutsideArea ||
        new Rect(r.limitX, r.limitY, r.limitWidth, r.limitHeight).contains(this.tile!.x, this.tile!.y))
    );
  }

  inMapArea(): boolean {
    const r = state.rules;
    if (!r.limitMapArea) return true;
    return new Rect(r.limitX * tilesize, r.limitY * tilesize, r.limitWidth * tilesize, r.limitHeight * tilesize).contains(this.x, this.y);
  }

  checkAllowUpdate(): void {
    if (!this.allowUpdate()) {
      this.enabled = false;
    }
  }

  // -------------------------------------------------------------------------
  // boost / suppression / sleep
  // -------------------------------------------------------------------------

  /** Sets the time scale of the building to the given intensity, unless it's above that value. */
  applyBoost(intensity: number, duration: number): void {
    if (!this.block!.canOverdrive) return;
    // do not refresh time scale when getting a lower intensity
    if (intensity >= this.timeScale - 0.001) {
      this.timeScaleDuration = Math.max(this.timeScaleDuration, duration);
    }
    this.timeScale = Math.max(this.timeScale, intensity);
  }

  /** Sets the time scale of the building to the given intensity, unless it's below that value. */
  applySlowdown(intensity: number, duration: number): void {
    // do not refresh time scale when getting a higher intensity
    if (intensity <= this.timeScale + 0.001) {
      this.timeScaleDuration = Math.max(this.timeScaleDuration, duration);
    }
    this.timeScale = Math.min(this.timeScale, intensity);
  }

  timeScaleValue(): number {
    return this.timeScale;
  }

  applyHealSuppression(amount: number, suppressColor?: Color): void {
    this.healSuppressionTime = Math.max(this.healSuppressionTime, Time.time + amount);
    if (suppressColor !== undefined) this.suppressColor = suppressColor;
  }

  isHealSuppressed(): boolean {
    return this.block!.suppressable && Time.time <= this.healSuppressionTime;
  }

  recentlyHealed(): void {
    this.lastHealTime = Time.time;
  }

  wasRecentlyHealed(duration: number): boolean {
    return this.lastHealTime + duration >= Time.time;
  }

  wasRecentlyDamaged(): boolean {
    return this.lastDamageTime + recentDamageTime >= Time.time;
  }

  checkSuppression(): boolean {
    // Fx.regenSuppressParticle — effects wave
    return this.isHealSuppressed();
  }

  /** Call when nothing is happening to the entity. This increments the internal sleep timer. */
  sleep(): void {
    this.sleepTime += Time.delta;
    if (!this.sleeping && this.sleepTime >= timeToSleep) {
      this.remove();
      this.sleeping = true;
      Building.sleepingEntities++;
    }
  }

  /** Call when this entity is updating. This wakes it up. */
  noSleep(): void {
    this.sleepTime = 0;
    if (this.sleeping) {
      this.add();
      this.sleeping = false;
      Building.sleepingEntities--;
    }
  }

  // -------------------------------------------------------------------------
  // lifecycle hooks (virtual)
  // -------------------------------------------------------------------------

  created(): void {}

  updateTile(): void {}

  /** Called after this building is created in the world. May be called multiple times, or when adjacent buildings change. */
  onProximityAdded(): void {
    if (this.power !== null) {
      this.updatePowerGraph();
    }
  }

  /** Called shortly before this building is removed. */
  onProximityRemoved(): void {
    if (this.power !== null) {
      this.powerGraphRemoved();
    }
  }

  /** Called when anything adjacent to this building is placed/removed, including itself. */
  onProximityUpdate(): void {
    this.noSleep();
  }

  onRemoved(): void {}

  /** Called after the block is placed by this client. */
  playerPlaced(_config: unknown): void {}

  /** Called after the block is placed by anyone. */
  placed(): void {
    // Java: BuildingComp.placed() (L1362-1372) — when any power block is
    // placed, autolinking PowerNodes in range link TO it via the static
    // PowerNode.getNodeLinks (other.configureAny(pos()) adds the link both
    // ways + merges graphs). PowerNodeBuild.placed() (its own node→others
    // scan) calls super.placed(), so nodes get both halves exactly as in Java.
    if ((this.block!.consumesPower || this.block!.outputsPower) && this.block!.hasPower && this.block!.connectedPower) {
      getNodeLinks(this, (other) => {
        if (!other.power!.links.includes(this.pos())) {
          other.configureAny(this.pos());
        }
      });
    }
  }

  /** Called when this block is derelict repaired. */
  onRepaired(): void {
    // Java: BuildingComp.onRepaired (BuildingComp.java L1374-1381)
    this.placed();
    if (this.block!.flags.has(BlockFlag.hasFogRadius)) {
      fogControl.forceUpdate(this.team, this);
    }
  }

  /** Called when a block is placed over some other blocks. */
  overwrote(_previous: Building[]): void {}

  /** Called when arbitrary configuration is applied to a tile. */
  configured(builder: PlayerRef | null, value: unknown): void {
    const type = configTagOf(value);

    if (builder != null && (builder as { isPlayer?: () => boolean }).isPlayer?.() === true) {
      this.updateLastAccess((builder as unknown as { getPlayer(): PlayerRef }).getPlayer());
    }

    const handler = this.block!.configurations.get(type);
    if (handler !== undefined) {
      handler(this, value);
    } else if (value instanceof Building) {
      // copy config of another building
      const conf = value.config();
      if (conf !== null && !(conf instanceof Building)) {
        this.configured(builder, conf);
      }
    }
  }

  /** Save the last used config and apply it (singleplayer semantics of Call.tileConfig). */
  configure(value: unknown): void {
    this.block!.lastConfig = value;
    this.configured(null, value);
  }

  configureAny(value: unknown): void {
    this.configured(null, value);
  }

  updateLastAccess(player: PlayerRef): void {
    this.lastAccessed = (player as unknown as { coloredName(): string }).coloredName();
  }

  /** Called when the block is tapped by the local player. */
  tapped(): void {}

  /** @return whether the configuration UI should be shown. */
  configTapped(): boolean {
    return true;
  }

  onConfigureBuildTapped(other: Building): boolean {
    if (this.block!.clearOnDoubleTap) {
      if (this === other) {
        this.deselect();
        this.configure(null);
        return false;
      }
      return true;
    }
    return this !== other;
  }

  onConfigureTapped(_x: number, _y: number): boolean {
    return false;
  }

  onConfigureClosed(): void {}

  shouldShowConfigure(_player: PlayerRef): boolean {
    return true;
  }

  shouldHideConfigure(_player: PlayerRef): boolean {
    return false;
  }

  deselect(): void {
    // Java BuildingComp.deselect (L400-404):
    //   if(!headless && control.input.config.getSelected() == self())
    //       control.input.config.hideConfig();
    // The UI wave (W20R-R5 M2) left this a stub; the fragment hook above is
    // registered by hud.ts at boot, so a null hook covers Java's !headless
    // gate (W21-A6).
    if (!Vars.headless && buildingConfigFragment != null
      && buildingConfigFragment.getSelected() === this) {
      buildingConfigFragment.hideConfig();
    }
  }

  /** Tile configuration. Defaults to null. Used for block rebuilding. */
  config(): unknown {
    return null;
  }

  // -------------------------------------------------------------------------
  // damage / heal (HealthComp + BuildingComp merge semantics)
  // -------------------------------------------------------------------------

  healthf(): number {
    return this.health / this.maxHealth;
  }

  damaged(): boolean {
    return this.health < this.maxHealth - 0.001;
  }

  /** (merged: HealthComp.heal + BuildingComp.heal) */
  heal(): void;
  /** (merged: HealthComp.heal(amount) + BuildingComp.heal(amount)) */
  heal(amount: number): void;
  heal(amount?: number): void {
    if (amount === undefined) {
      this.dead = false;
      this.health = this.maxHealth;
    } else {
      this.health += amount;
      this.clampHealth();
    }
    this.healthChanged();
  }

  /** Heals by a 0-1 fraction of max health. */
  healFract(amount: number): void {
    this.heal(amount * this.maxHealth);
  }

  clampHealth(): void {
    this.health = Math.min(this.health, this.maxHealth);
    if (Number.isNaN(this.health)) this.health = 0;
  }

  /** (BuildingComp.damage — @Replace over HealthComp; 2-arg version is HealthComp's) */
  damage(amount: number): void;
  damage(amount: number, withEffect: boolean): void;
  damage(amount: number, withEffect?: boolean): void {
    if (withEffect !== undefined) {
      // HealthComp.damage(amount, withEffect)
      const pre = this.hitTime;
      this.damageOne(amount);
      if (!withEffect) {
        this.hitTime = pre;
      }
      return;
    }
    this.damageOne(amount);
  }

  private damageOne(amount: number): void {
    if (this.dead) return;

    const dm = state.rules.blockHealth(this.team);
    this.lastDamageTime = Time.time;

    let dmg = amount;
    if (Mathf.zero(dm)) {
      dmg = this.health + 1;
    } else {
      dmg /= dm;
    }

    this.health -= this.handleDamage(dmg);

    this.healthChanged();

    if (this.health <= 0) {
      // Call.buildDestroyed -> build.killed() (singleplayer)
      this.killed();
    }
  }

  /** Damage and pierce armor. */
  damagePierce(amount: number, withEffect = true): void {
    this.damage(amount, withEffect);
  }

  /** Damage and multiply armor received. */
  damageArmorMult(amount: number, _armorMult: number, withEffect = true): void {
    this.damage(amount, withEffect);
  }

  damageContinuous(amount: number): void {
    this.damage(amount * Time.delta, this.hitTime <= -10 + 9);
  }

  damageContinuousPierce(amount: number): void {
    this.damagePierce(amount * Time.delta, this.hitTime <= -20 + 9);
  }

  damageContinuousArmorMult(amount: number, armorMult: number): void {
    this.damageArmorMult(amount * Time.delta, armorMult, this.hitTime <= -20 + 9);
  }

  /** Used to handle damage from splash damage for certain types of blocks. */
  damageFrom(source: Team | null, damage: number): void {
    this.damage(damage);
  }

  /** Handles splash damage with a bullet source. */
  damageBullet(bullet: unknown, source: Team | null, damage: number): void {
    this.damageFrom(source, damage);
    bulletDamageEvent.set(this, bullet as never);
    Events.fire(bulletDamageEvent);
  }

  handleDamage(amount: number): number {
    return amount;
  }

  healthChanged(): void {
    // net.server batching + indexer.notifyHealthChanged — net/entities waves.
    // Java: BlockIndexer.notifyHealthChanged (ai/BlockIndexer.java L415-431)
    // maintains `wasDamaged = damaged()` — it CLEARS when fully healed (the
    // per-team damagedTiles lists it also maintains are the entities wave).
    this.wasDamaged = this.damaged();
  }

  /** (BuildingComp.kill — @Replace: Call.buildDestroyed(self())) */
  kill(): void {
    this.killed();
  }

  killed(): void {
    this.dead = true;
    Events.fire(new BlockDestroyEvent(this.tile as never));
    this.onDestroyed();
    if (this.tile !== emptyTile && this.tile !== null) {
      this.tile.remove();
    }
    this.remove();
    this.afterDestroyed();
  }

  /** Called *after* the tile has been removed. */
  afterDestroyed(): void {
    // block.destroyBullet spawn — bullets wave
  }

  /** Called when the block is destroyed. The tile is still intact at this stage. */
  onDestroyed(): void {
    let explosiveness = this.block!.baseExplosiveness;
    let flammability = 0;
    let power = 0;

    if (this.block!.hasItems && this.items !== null) {
      for (const item of content.byType(ContentType.item) as Item[]) {
        const amount = Math.min(this.items.get(item), this.explosionItemCap());
        explosiveness += item.explosiveness * amount;
        flammability += item.flammability * amount;
        power += item.charge * Math.pow(amount, 1.1) * 150;
      }
    }

    if (this.block!.hasLiquids && this.liquids !== null) {
      flammability += this.liquids.sum((liquid, amount) => (liquid.flammability * amount) / 2);
      explosiveness += this.liquids.sum((liquid, amount) => (liquid.explosiveness * amount) / 2);
    }

    if (this.block!.consPower !== null && this.block!.consPower.buffered) {
      power += this.power!.status * this.block!.consPower.capacity;
    }

    // Java: BuildingComp.java L1519 — Damage.dynamicExplosion(x, y, flam·scale,
    // expl·3.5·scale, power, tilesize·size/2, rules.damageExplosions,
    // block.destroyEffect, block.baseShake) + L1525-1543 destroy sounds, via
    // the building-hooks leaf (fires.ts wires the explosion half — it already
    // imports damage.ts; effects.ts the sounds — never import effects here).
    BuildingFxHooks.exploded(this.block!, this.x, this.y, flammability, explosiveness, power);
    BuildingFxHooks.destroySounds(this.block!, this.x, this.y, flammability, explosiveness, power);

    // Java: BuildingComp.java L1521-1523 (after dynamicExplosion): rubble decal
    // on destructible blocks on non-solid, non-liquid floors.
    if (this.block!.createRubble && this.tile !== null) {
      const floor = this.tile.floor as { solid?: boolean; isLiquid?: boolean };
      if (floor.solid !== true && !floor.isLiquid) {
        BuildingFxHooks.rubble(this.x, this.y, this.block!.size);
      }
    }

    // TODO(entities wave): splash liquids
  }

  playDestroySound(): void {
    // Java: BuildingComp.playDestroySound (L1543) — block.destroySound at
    // random(destroyPitchMin, destroyPitchMax) · destroySoundVolume. Leaf hook
    // (effects.ts wires the sound player; Block.init L1394-1395 carries the
    // size-based defaults, WallBlock.init the blockExplodeWall override).
    BuildingFxHooks.playDestroySound(this.block!, this.x, this.y);
  }

  /** @return the cap for item amount calculations, used when this block explodes. */
  explosionItemCap(): number {
    return this.block!.itemCapacity;
  }

  getDisplayName(): string {
    // Java: BuildingComp.getDisplayName (L1546-1551) — derelict suffix from
    // bundle "block.derelict", other teams append their emoji.
    if (this.team === Team.derelict) {
      const b = (globalThis as unknown as { __mindustryBundle?: { get(key: string): string; has(key: string): boolean } }).__mindustryBundle;
      return `${this.block!.localizedName}\n${b != null && b.has('block.derelict') ? b.get('block.derelict') : 'derelict'}`;
    }
    return this.block!.localizedName + (this.team === Vars.player.team || this.team.emoji.length === 0 ? '' : ` ${this.team.emoji}`);
  }

  getDisplayIcon(): string {
    return this.block!.icon();
  }

  // -------------------------------------------------------------------------
  // items
  // -------------------------------------------------------------------------

  handleItem(_source: Building, item: Item): void {
    this.items!.add(item, 1);
  }

  acceptItem(_source: Building, item: Item): boolean {
    return this.block!.consumesItem(item) && this.items!.get(item) < this.getMaximumAccepted(item);
  }

  getMaximumAccepted(_item: Item): number {
    return this.block!.itemCapacity;
  }

  canWithdraw(): boolean {
    return true;
  }

  canUnload(): boolean {
    return this.block!.unloadable;
  }

  canResupply(): boolean {
    return this.block!.allowResupply;
  }

  /** Returns the amount of items this block can accept. */
  acceptStack(item: Item, amount: number, source: { team: Team } | null): number {
    if (this.acceptItem(this, item) && this.block!.hasItems && (source === null || source.team === this.team)) {
      return Math.min(this.getMaximumAccepted(item) - this.items!.get(item), amount);
    }
    return 0;
  }

  /** Remove a stack from this inventory, and return the amount removed. */
  removeStack(item: Item, amount: number): number {
    if (this.items === null) return 0;
    const removed = Math.min(amount, this.items.get(item));
    this.noSleep();
    this.items.remove(item, removed);
    return removed;
  }

  /** Handle a stack input. */
  handleStack(item: Item, amount: number, _source: unknown): void {
    this.noSleep();
    this.items!.add(item, amount);
  }

  /** @return the item module to use for flow rate calculations. */
  flowItems(): ItemModule | null {
    return this.items;
  }

  /** Called when an unloader takes an item. */
  itemTaken(_item: Item): void {}

  /** Tries to put this item into a nearby container, if there are no available containers, it gets added to the block's inventory. */
  offload(item: Item): void {
    this.produced(item, 1);
    const dump = this.cdump;

    for (let i = 0; i < this.proximity.length; i++) {
      this.incrementDump(this.proximity.length);
      const other = this.proximity[(i + dump) % this.proximity.length];
      if (other.acceptItem(this, item) && this.canDump(other, item)) {
        other.handleItem(this, item);
        return;
      }
    }

    this.handleItem(this, item);
  }

  /** Tries to put this item into a nearby container. Returns success. Unlike offload(), this does not change the block inventory. */
  put(item: Item): boolean {
    const dump = this.cdump;

    for (let i = 0; i < this.proximity.length; i++) {
      this.incrementDump(this.proximity.length);
      const other = this.proximity[(i + dump) % this.proximity.length];
      if (other.acceptItem(this, item) && this.canDump(other, item)) {
        other.handleItem(this, item);
        return true;
      }
    }

    return false;
  }

  /** Try offloading an item to a nearby container in its facing direction. Returns true if success. */
  moveForward(item: Item): boolean {
    const other = this.front();
    if (other !== null && other.team === this.team && other.acceptItem(this, item)) {
      other.handleItem(this, item);
      return true;
    }
    return false;
  }

  produced(_item: Item, _amount = 1): void {
    // sector production info + item unlocking — campaign wave
  }

  /** Dumps any item with an accumulator. May dump multiple times per frame. Use with care. */
  dumpAccumulate(item: Item | null = null): boolean {
    let res = false;
    this.dumpAccum += this.delta();
    while (this.dumpAccum >= 1) {
      res = this.dump(item) || res;
      this.dumpAccum -= 1;
    }
    return res;
  }

  /** Try dumping any item near the building. */
  dump(): boolean;
  dump(todump: Item | null): boolean;
  dump(todump?: Item | null): boolean {
    if (!this.block!.hasItems || this.items === null || this.items.total === 0 || this.proximity.length === 0) return false;
    const item = todump ?? null;
    if (item !== null && !this.items.has(item)) return false;

    const dump = this.cdump;

    if (item === null) {
      const allItems = content.byType(ContentType.item) as Item[];

      for (let i = 0; i < this.proximity.length; i++) {
        const other = this.proximity[(i + dump) % this.proximity.length];

        for (const it of allItems) {
          if (!this.items.has(it)) continue;

          if (other.acceptItem(this, it) && this.canDump(other, it)) {
            other.handleItem(this, it);
            this.items.remove(it, 1);
            this.incrementDump(this.proximity.length);
            return true;
          }
        }

        this.incrementDump(this.proximity.length);
      }
    } else {
      for (let i = 0; i < this.proximity.length; i++) {
        const other = this.proximity[(i + dump) % this.proximity.length];

        if (other.acceptItem(this, item) && this.canDump(other, item)) {
          other.handleItem(this, item);
          this.items.remove(item, 1);
          this.incrementDump(this.proximity.length);
          return true;
        }

        this.incrementDump(this.proximity.length);
      }
    }
    return false;
  }

  incrementDump(prox: number): void {
    // this is possible if transferring an item changed a block
    if (prox !== 0) {
      this.cdump = (this.cdump + 1) % prox;
    }
  }

  /** Used for dumping items. */
  canDump(_to: Building, _item: Item): boolean {
    return true;
  }

  // -------------------------------------------------------------------------
  // liquids
  // -------------------------------------------------------------------------

  acceptLiquid(_source: Building, liquid: Liquid): boolean {
    return this.block!.hasLiquids && this.block!.consumesLiquid(liquid);
  }

  handleLiquid(_source: Building, liquid: Liquid, amount: number): void {
    this.liquids!.add(liquid, amount);
  }

  canDumpLiquid(_to: Building, _liquid: Liquid): boolean {
    return true;
  }

  getLiquidDestination(_from: Building, _liquid: Liquid): Building {
    return this;
  }

  transferLiquid(next: Building, amount: number, liquid: Liquid): void {
    const flow = Math.min(next.block!.liquidCapacity - next.liquids!.get(liquid), amount);

    if (next.acceptLiquid(this, liquid)) {
      next.handleLiquid(this, liquid, flow);
      this.liquids!.remove(liquid, flow);
    }
  }

  /** @param outputDir output liquid direction relative to rotation, or -1 to use any direction. */
  dumpLiquid(liquid: Liquid, scaling = 2, outputDir = -1): void {
    const dump = this.cdump;

    if (this.liquids!.get(liquid) <= 0.0001) return;

    for (let i = 0; i < this.proximity.length; i++) {
      this.incrementDump(this.proximity.length);

      let other = this.proximity[(i + dump) % this.proximity.length];
      if (outputDir !== -1 && (outputDir + this.rotation) % 4 !== this.relativeTo(other)) continue;

      other = other.getLiquidDestination(this, liquid);

      if (other !== null && other !== undefined && other.block!.hasLiquids && this.canDumpLiquid(other, liquid) && other.liquids !== null) {
        const ofract = other.liquids.get(liquid) / other.block!.liquidCapacity;
        const fract = this.liquids!.get(liquid) / this.block!.liquidCapacity;

        if (ofract < fract) this.transferLiquid(other, ((fract - ofract) * this.block!.liquidCapacity) / scaling, liquid);
      }
    }
  }

  moveLiquidForward(leaks: boolean, liquid: Liquid): number {
    const next = this.tile!.nearbyRot(this.rotation);

    if (next === null) return 0;

    if (next.build !== null) {
      return this.moveLiquid(next.build, liquid);
    } else if (leaks && !next.block.solid && !next.block.hasLiquids) {
      // Java BuildingComp.java L936-938: leak onto the ground as a puddle
      // (deposit 6-arg: initial=true, cap=true) before removing.
      const leakAmount = this.liquids!.get(liquid) / 1.5;
      BuildingFxHooks.liquidLeak(next, this.tile!, liquid, leakAmount);
      this.liquids!.remove(liquid, leakAmount);
    }
    return 0;
  }

  moveLiquid(next: Building, liquid: Liquid): number {
    if (next === null) return 0;

    const dest = next.getLiquidDestination(this, liquid);

    if (dest.team === this.team && dest.block!.hasLiquids && dest.liquids !== null && this.liquids!.get(liquid) > 0) {
      const ofract = dest.liquids.get(liquid) / dest.block!.liquidCapacity;
      const fract = (this.liquids!.get(liquid) / this.block!.liquidCapacity) * this.block!.liquidPressure;
      let flow = Math.min(Mathf.clamp(fract - ofract, 0, 1) * this.block!.liquidCapacity, this.liquids!.get(liquid));
      flow = Math.min(flow, dest.block!.liquidCapacity - dest.liquids.get(liquid));

      if (flow > 0 && ofract <= fract && dest.acceptLiquid(this, liquid)) {
        dest.handleLiquid(this, liquid, flow);
        this.liquids!.remove(liquid, flow);
        return flow;
        // handle reactions between different liquid types
      } else if (!dest.block!.consumesLiquid(liquid) && dest.liquids.currentAmount() / dest.block!.liquidCapacity > 0.1 && fract > 0.1) {
        // TODO(entities wave): liquid reactions (fire/steam effects + damage)
      }
    }
    return 0;
  }

  // -------------------------------------------------------------------------
  // proximity / power
  // -------------------------------------------------------------------------

  updateProximity(): void {
    const tmpTiles = new Set<Building>();
    this.proximity.length = 0;

    const nearby = Edges.getEdges(this.block!.size);
    for (const point of nearby) {
      const other = world.build(this.tile!.x + point.x, this.tile!.y + point.y);

      if (other === null || other.team !== this.team) continue;

      if (!other.proximity.includes(this)) other.proximity.push(this);

      tmpTiles.add(other);
    }

    // using a set to prevent duplicates
    for (const tile of tmpTiles) {
      this.proximity.push(tile);
    }

    this.onProximityAdded();
    this.onProximityUpdate();

    for (const other of tmpTiles) {
      other.onProximityUpdate();
    }
  }

  removeFromProximity(): void {
    this.onProximityRemoved();
    const tmpTiles = new Set<Building>();

    const nearby = Edges.getEdges(this.block!.size);
    for (const point of nearby) {
      const other = world.build(this.tile!.x + point.x, this.tile!.y + point.y);
      // remove this tile from all nearby tile's proximities
      if (other !== null) {
        tmpTiles.add(other);
      }
    }

    for (const other of tmpTiles) {
      const idx = other.proximity.indexOf(this);
      if (idx !== -1) other.proximity.splice(idx, 1);
      other.onProximityUpdate();
    }
    this.proximity.length = 0;
  }

  onNearbyBuildAdded(_other: Building): void {}

  updatePowerGraph(): void {
    const tempBuilds: Building[] = [];
    for (const other of this.getPowerConnections(tempBuilds)) {
      if (other.power !== null) {
        other.power.graph.addGraph(this.power!.graph);
      }
    }
  }

  powerGraphRemoved(): void {
    if (this.power === null) return;

    this.power.graph.remove(this);
    for (let i = 0; i < this.power.links.length; i++) {
      const other = world.tile(this.power.links[i]);
      if (other !== null && other.build !== null && other.build.power !== null) {
        const idx = other.build.power.links.indexOf(this.pos());
        if (idx !== -1) other.build.power.links.splice(idx, 1);
      }
    }
    this.power.links.length = 0;
  }

  conductsTo(_other: Building): boolean {
    return !this.block!.insulated;
  }

  getPowerConnections(out: Building[]): Building[] {
    out.length = 0;
    if (this.power === null) return out;

    for (const other of this.proximity) {
      if (
        other !== null && other.power !== null &&
        other.team === this.team &&
        !(this.block!.consumesPower && other.block!.consumesPower && !this.block!.outputsPower && !other.block!.outputsPower && !this.block!.conductivePower && !other.block!.conductivePower) &&
        this.conductsTo(other) && other.conductsTo(this) &&
        !this.power.links.includes(other.pos())
      ) {
        out.push(other);
      }
    }

    for (let i = 0; i < this.power.links.length; i++) {
      const link = world.tile(this.power.links[i]);
      if (link !== null && link.build !== null && link.build.power !== null && link.build.team === this.team) out.push(link.build);
    }
    return out;
  }

  canPickup(): boolean {
    return this.block!.canPickup;
  }

  /** Called right before this building is picked up. */
  pickedUp(): void {}

  /** Called right after this building is picked up. */
  afterPickedUp(): void {
    if (this.power !== null) {
      this.power.graph = new PowerModule().graph;
      this.power.links.length = 0;
      if (this.block!.consPower !== null && !this.block!.consPower.buffered) {
        this.power.status = 0;
      }
    }
  }

  /** Changes this building's team in a safe manner. */
  changeTeam(next: Team, updatePower = true): void {
    if (this.team === next) return;
    if (this.block!.forceTeam !== null) this.team = this.block!.forceTeam;

    const last = this.team;

    if (last === next) return;

    const was = this.isValid();

    // indexer removeIndex / addIndex stand-ins:
    if (was) world.removeBuildTeamLists(this);

    this.team = next;

    if (this.power !== null && updatePower) {
      const oldGraph = this.power.graph;
      for (const other of this.proximity) {
        if (other !== null && other.team !== this.team && other.power !== null && other.power.graph === oldGraph) {
          new PowerModule().graph.reflow(other);
        }
      }
      for (let i = 0; i < this.power.links.length; i++) {
        const other = world.build(this.power.links[i]);

        // only reflow links that were connected to the old power graph
        if (other !== null && other.team !== this.team && other.power !== null && other.power.graph === oldGraph) {
          const idx = this.power.links.indexOf(other.pos());
          if (idx !== -1) this.power.links.splice(idx, 1);
          const idx2 = other.power.links.indexOf(this.pos());
          if (idx2 !== -1) other.power.links.splice(idx2, 1);

          new PowerModule().graph.reflow(other);

          i--;
        }
      }
      new PowerModule().graph.reflow(this);

      this.updatePowerGraph();
    }

    if (was) {
      world.addBuildTeamLists(this);
      Events.fire(teamChangeEvent.set(last, this));
    }

    this.checkAllowUpdate();
  }

  // -------------------------------------------------------------------------
  // consumption update chain
  // -------------------------------------------------------------------------

  consume(): void {
    for (const cons of this.block!.consumers) {
      cons.trigger(this);
    }
  }

  canConsume(): boolean {
    return this.potentialEfficiency > 0;
  }

  /** Scaled delta. */
  delta(): number {
    return Time.delta * this.timeScale;
  }

  /** Efficiency * delta. */
  edelta(): number {
    return this.efficiency * this.delta();
  }

  /** Called after efficiency is updated but before consumers are updated. Use to apply your own multiplier. */
  updateEfficiencyMultiplier(): void {
    const scale = this.efficiencyScale();
    this.efficiency *= scale;
    this.optionalEfficiency *= scale;
  }

  /** Calculate your own efficiency multiplier. By default, this is applied in updateEfficiencyMultiplier. */
  efficiencyScale(): number {
    return 1;
  }

  /** @return whether this block is currently "active" and should be consuming requirements. */
  shouldConsume(): boolean {
    return this.enabled;
  }

  productionValid(): boolean {
    return true;
  }

  /** @return the power produced per tick (overridden by generators). */
  getPowerProduction(): number {
    return 0;
  }

  /** @return whether this building is currently "burning" a trigger consumer (an item). */
  consumeTriggerValid(): boolean {
    return false;
  }

  getProgressIncrease(baseTime: number): number {
    return (1 / baseTime) * this.edelta();
  }

  getDisplayEfficiency(): number {
    return this.getProgressIncrease(1) / this.edelta();
  }

  shouldAmbientSound(): boolean {
    return this.shouldConsume();
  }

  updateConsumption(): void {
    // everything is valid when cheating
    if (!this.block!.hasConsumers || this.cheating()) {
      this.potentialEfficiency = this.enabled && this.productionValid() ? 1 : 0;
      this.efficiency = this.optionalEfficiency = this.shouldConsume() ? this.potentialEfficiency : 0;
      this.shouldConsumePower = true;
      this.updateEfficiencyMultiplier();
      return;
    }

    // disabled -> nothing works
    if (!this.enabled) {
      this.potentialEfficiency = this.efficiency = this.optionalEfficiency = 0;
      this.shouldConsumePower = false;
      return;
    }

    const update = this.shouldConsume() && this.productionValid();

    let minEfficiency = 1;

    // assume efficiency is 1 for the calculations below
    this.efficiency = this.optionalEfficiency = 1;
    this.shouldConsumePower = true;

    // first pass: get the minimum efficiency of any consumer
    for (const cons of this.block!.nonOptionalConsumers) {
      const result = cons.efficiency(this);

      if (cons !== this.block!.consPower && result <= 0.0000001) {
        this.shouldConsumePower = false;
      }

      minEfficiency = Math.min(minEfficiency, result);
    }

    // same for optionals
    for (const cons of this.block!.optionalConsumers) {
      this.optionalEfficiency = Math.min(this.optionalEfficiency, cons.efficiency(this));
    }

    // efficiency is now this minimum value
    this.efficiency = minEfficiency;
    this.optionalEfficiency = Math.min(this.optionalEfficiency, minEfficiency);

    // assign "potential"
    this.potentialEfficiency = this.efficiency;

    // no updating means zero efficiency
    if (!update) {
      this.efficiency = this.optionalEfficiency = 0;
    }

    this.updateEfficiencyMultiplier();

    // second pass: update every consumer based on efficiency
    if (update && this.efficiency > 0) {
      for (const cons of this.block!.updateConsumers) {
        cons.updateConsumer(this);
      }
    }
  }

  /** (BuildingComp.update — @Replace) */
  update(): void {
    // TODO(Java): refactor to separate loop?
    this.timeScaleDuration -= Time.delta;
    if (this.timeScaleDuration <= 0) {
      this.timeScale = 1;
    }

    this.updateConsumption();

    if (this.enabled || !this.block!.noUpdateDisabled) {
      this.updateTile();
    }
  }

  updatePayload(_unitHolder: unknown, _buildingHolder: unknown): void {
    this.update();
  }

  ambientVolume(): number {
    return this.efficiency;
  }

  // -------------------------------------------------------------------------
  // misc
  // -------------------------------------------------------------------------

  warmup(): number {
    return 0;
  }

  totalProgress(): number {
    return Time.time;
  }

  progress(): number {
    return 0;
  }

  fogRadius(): number {
    return this.block!.fogRadius;
  }

  isCommandable(): boolean {
    return this.block!.commandable;
  }

  canBeReplaced(other: Block): boolean {
    return other.canReplace(this.block!);
  }

  canPickupPayload(): boolean {
    return false;
  }

  /** Called when a block begins (not finishes!) deconstruction. */
  onDeconstructed(_builder: unknown): void {
    // deposit non-incinerable liquid on ground (Puddles — entities wave)
  }

  /** Rebuild plan for drones (used when destroyed). */
  addPlan(checkPrevious: boolean, ignoreConditions = false): void {
    if (!ignoreConditions && (!this.block!.rebuildable || (this.team === state.rules.defaultTeam && state.isCampaign && !this.block!.isVisible()))) return;

    let overrideConfig: unknown = null;
    const toAdd = this.block!;

    // (ConstructBuild special case — construction wave)

    const data = this.team.data();

    if (checkPrevious) {
      // remove existing blocks that have been placed here.
      for (let i = 0; i < data.plans.length; i++) {
        const b = data.plans[i];
        if (b.x === this.tile!.x && b.y === this.tile!.y) {
          data.plans.splice(i, 1);
          break;
        }
      }
    }

    data.plans.unshift({ x: this.tile!.x, y: this.tile!.y, rotation: this.rotation, block: toAdd, config: overrideConfig === null ? this.config() : overrideConfig, removed: false });
  }

  // -------------------------------------------------------------------------
  // drawing (renderer wave — no-op virtuals)
  // -------------------------------------------------------------------------

  draw(): void {
    // Draw.rect(block.region, x, y, drawrot()) — renderer wave
  }

  drawStatus(): void {
    // Java: BuildingComp.drawStatus (L1222-1235) — the little status square in
    // the bottom-right corner of consumer buildings (enabled by the "block
    // status" setting; BlockRenderer calls this over consumer buildings).
    if (!this.block!.enableDrawStatus || this.block!.consumers.length === 0) return;
    if (Draw.batch === null) return;

    const multiplier = this.block!.size > 1 ? 1 : 0.64;
    const brcx = this.x + (this.block!.size * tilesize / 2) - (tilesize * multiplier / 2);
    const brcy = this.y - (this.block!.size * tilesize / 2) + (tilesize * multiplier / 2);

    Draw.z(Layer.power + 1);
    Draw.color(Pal.gray, 1); // Java: Draw.color(Pal.gray, Lod.alpha2) — alpha2 is 1 except far zoom
    Fill.squareRot(brcx, brcy, 2.5 * multiplier, 45);
    Draw.color(BlockStatusColors[this.status()], 1);
    Fill.squareRot(brcx, brcy, 1.5 * multiplier, 45);
    Draw.color();
  }

  drawCached(): void {
    this.draw();
  }

  drawTeamTop(): void {}

  drawLight(): void {}

  drawSelect(): void {}

  drawConfigure(): void {}

  drawDisabled(): void {}

  drawCracks(): void {}

  drawTeam(): void {}

  checkSolid(): boolean {
    return false;
  }

  absorbLasers(): boolean {
    return this.block!.absorbLasers;
  }

  isInsulated(): boolean {
    return this.block!.insulated;
  }

  collide(_other: unknown): boolean {
    return true;
  }

  // -------------------------------------------------------------------------
  // logic selection / payloads (BuildingComp — canControlSelect, getPayload*)
  // -------------------------------------------------------------------------

  /** @return whether the player can select (but not actually control) this building. */
  canControlSelect(_player: unknown): boolean {
    return false;
  }

  /**
   * ControlBlock check. The Java base Building does not implement ControlBlock;
   * player-controllable blocks (turrets, routers, ...) override this with true.
   */
  canControl(): boolean {
    return false;
  }

  /** The payload this block currently holds, if applicable (payloads wave overrides). */
  getPayload(): unknown {
    return null;
  }

  /** Tries to take the payload. Returns null if no payload is present. */
  takePayload(): unknown {
    return null;
  }

  /** Payload sequence for multi-payload blocks (PayloadSeq); null otherwise. */
  getPayloads(): PayloadSeqLike | null {
    return null;
  }

  // -------------------------------------------------------------------------
  // logic sensing (BuildingComp — Senseable)
  // -------------------------------------------------------------------------

  /** Java sense(LAccess sensor). Values are in "logic" units (tiles). */
  sense(sensor: LAccessE): number {
    switch (sensor) {
      case LAccess.x: return this.x / tilesize; // World.conv(x)
      case LAccess.y: return this.y / tilesize;
      case LAccess.color: return toDoubleBitsf(this.team.color.r, this.team.color.g, this.team.color.b, 1);
      case LAccess.dead: return !this.isValid() ? 1 : 0;
      case LAccess.solid: return this.block!.solid || this.checkSolid() ? 1 : 0;
      case LAccess.team: return this.team.id;
      case LAccess.health: return this.health;
      case LAccess.maxHealth: return this.maxHealth;
      case LAccess.efficiency: return this.efficiency;
      case LAccess.timescale: return this.timeScale;
      case LAccess.range: {
        // this instanceof Ranged r ? r.range() / tilesize : 0
        const r = rangeOf(this);
        return r !== null ? r / tilesize : 0;
      }
      case LAccess.rotation: return this.rotation;
      // totalLiquids is inherently bad design, but unfortunately it is useful for conduits/tanks
      case LAccess.totalItems: return this.items === null ? 0 : this.items.total;
      case LAccess.totalLiquids: return this.liquids === null ? 0 : this.liquids.currentAmount();
      case LAccess.totalPower:
        return this.power === null || this.block!.consPower === null
          ? 0
          : this.power.status * (this.block!.consPower.buffered ? this.block!.consPower.capacity : 1);
      case LAccess.itemCapacity: return this.block!.hasItems ? this.block!.itemCapacity : 0;
      case LAccess.liquidCapacity: return this.block!.hasLiquids ? this.block!.liquidCapacity : 0;
      case LAccess.powerCapacity: return this.block!.consPower !== null ? this.block!.consPower.capacity : 0;
      case LAccess.powerNetIn: return this.power === null ? 0 : this.power.graph.getLastScaledPowerIn() * 60;
      case LAccess.powerNetOut: return this.power === null ? 0 : this.power.graph.getLastScaledPowerOut() * 60;
      case LAccess.powerNetStored: return this.power === null ? 0 : this.power.graph.getLastPowerStored();
      case LAccess.powerNetCapacity: return this.power === null ? 0 : this.power.graph.getLastCapacity();
      case LAccess.enabled: return this.enabled ? 1 : 0;
      case LAccess.controlled: {
        // this instanceof ControlBlock c && c.isControlled() ? GlobalVars.ctrlPlayer : 0
        const u = this.blockUnit();
        return u !== null && u.isPlayer() ? GlobalVars.ctrlPlayer : 0;
      }
      case LAccess.payloadCount:
        return (this.getPayloads() !== null ? this.getPayloads()!.total() : 0) + (this.getPayload() !== null ? 1 : 0);
      case LAccess.size: return this.block!.size;
      case LAccess.cameraX:
      case LAccess.cameraY:
      case LAccess.cameraWidth:
      case LAccess.cameraHeight: {
        // this instanceof ControlBlock c ? c.unit().sense(sensor) : 0
        const u = this.blockUnit();
        return u !== null && u.sense !== undefined ? u.sense(sensor) : 0;
      }
      default: return Number.NaN; // gets converted to null in logic
    }
  }

  /** Java senseObject(LAccess sensor). */
  senseObject(sensor: LAccessE): unknown {
    switch (sensor) {
      case LAccess.type: return this.block;
      case LAccess.firstItem: return this.items === null ? null : this.items.first();
      case LAccess.config: return this.block!.configSenseable() ? this.config() : null;
      case LAccess.payloadType: {
        // getPayload() instanceof UnitPayload ? .unit.type : instanceof BuildPayload ? .block() : null
        const p = this.getPayload() as { unit?: { type: unknown } | null; block?: () => unknown } | null;
        if (p !== null && p !== undefined) {
          if (p.unit != null) return p.unit.type;
          if (typeof p.block === 'function') return p.block();
        }
        return null;
      }
      default: return noSensed;
    }
  }

  /** Java sense(Content content) — item / liquid / payload counts. */
  senseContent(content: ContentLike): number {
    if (this.items !== null && content.contentType === ContentType.item) {
      return this.items.get(content as unknown as Item);
    }
    if (this.liquids !== null && content.contentType === ContentType.liquid) {
      return this.liquids.get(content as unknown as Liquid);
    }
    const payloads = this.getPayloads();
    if (payloads !== null) {
      if (content.contentType === ContentType.unit || content.contentType === ContentType.block) {
        return payloads.get(content);
      }
    }
    return Number.NaN; // invalid sense
  }

  // -------------------------------------------------------------------------
  // logic control (BuildingComp — Controllable)
  // -------------------------------------------------------------------------

  /**
   * Java control(LAccess type, double p1, ...) and control(LAccess type, Object p1, ...).
   * A numeric p1 selects the double overload, anything else the Object one
   * (ControlI dispatches exactly like the Java overload resolution).
   */
  control(type: LAccessE, p1: number | unknown, _p2: number, _p3: number, _p4: number): void {
    if (typeof p1 === 'number') {
      // control(LAccess type, double p1, double p2, double p3, double p4)
      if (type === LAccess.enabled) {
        this.enabled = !Mathf.zero(p1);
      }
      return;
    }

    // control(LAccess type, Object p1, double p2, double p3, double p4)
    // don't execute configure instructions that copy logic building configures; this can cause extreme lag
    if (type === LAccess.config && this.block!.logicConfigurable && !isLogicBuild(p1)) {
      // change config only if it's new
      this.configured(null, p1);
    }
  }

  // -------------------------------------------------------------------------
  // logic properties (BuildingComp — Settable)
  // -------------------------------------------------------------------------

  /** Java setProp(LAccess prop, double value) / setProp(LAccess prop, Object value). */
  setProp(prop: LAccessE, value: number | unknown): void;
  /** Java setProp(UnlockableContent content, double value). */
  setProp(content: ContentLike, value: number): void;
  setProp(prop: LAccessE | ContentLike, value: number | unknown): void {
    if (isContent(prop)) {
      this.setPropContent(prop, typeof value === 'number' ? value : Number(value));
      return;
    }

    if (typeof value === 'number') {
      // setProp(LAccess prop, double value)
      switch (prop) {
        case LAccess.health: {
          this.health = Mathf.clamp(value, 0, this.maxHealth);
          if (this.health <= 0 && !this.dead) {
            // Call.buildDestroyed(self()) -> killed() (singleplayer path)
            this.killed();
          } else {
            this.healthChanged();
          }
          break;
        }
        case LAccess.team: {
          const team = Team.get(Math.trunc(value));
          if (this.team !== team) {
            this.changeTeam(team);
          }
          break;
        }
        case LAccess.totalPower: {
          if (this.power !== null && this.block!.consPower !== null && this.block!.consPower.buffered) {
            this.power.status = Mathf.clamp(value / this.block!.consPower.capacity);
          }
          break;
        }
        default:
          break;
      }
      return;
    }

    // setProp(LAccess prop, Object value)
    if (prop === LAccess.team && value instanceof Team && this.team !== value) {
      this.changeTeam(value);
    }
  }

  /** Java setProp(UnlockableContent content, double value) — items and liquids. */
  private setPropContent(content: ContentLike, value: number): void {
    if (content.contentType === ContentType.item && this.items !== null) {
      const item = content as unknown as Item;
      const amount = Math.trunc(value);
      if (this.items.get(item) !== amount) {
        if (this.items.get(item) < amount) {
          this.handleStack(item, this.acceptStack(item, amount - this.items.get(item), null), null);
        } else if (amount >= 0) {
          this.removeStack(item, this.items.get(item) - amount);
        }
      }
    } else if (content.contentType === ContentType.liquid && this.liquids !== null) {
      const liquid = content as unknown as Liquid;
      const amount = Mathf.clamp(value, 0, this.block!.liquidCapacity);
      // decreasing amount is always allowed
      if (amount < this.liquids.get(liquid) ||
        (this.acceptLiquid(this, liquid) &&
          (this.liquids.current() === liquid || this.liquids.currentAmount() <= 0.1 || this.block!.consumesLiquid(liquid)))) {
        this.liquids.set(liquid, amount);
      }
    }
  }

  /** ControlBlock.unit() proxy — only ControlBlock builds expose one (units wave). */
  private blockUnit(): BlockUnitLike | null {
    const unit = (this as unknown as { unit?: () => unknown }).unit;
    if (typeof unit !== 'function') return null;
    const u = unit.call(this) as BlockUnitLike | null | undefined;
    return u ?? null;
  }

  toString(): string {
    return `Building#${this.id}[${this.tileX},${this.tileY}]:${this.block}`;
  }
}

// ===========================================================================
// helpers
// ===========================================================================

/** PayloadSeq surface used by sense/senseContent (payloads wave provides the real one). */
export interface PayloadSeqLike {
  total(): number;
  get(content: ContentLike): number;
}

/** ControlBlock.unit() proxy surface (BlockUnit — units wave provides the real one). */
interface BlockUnitLike {
  isPlayer(): boolean;
  sense?(sensor: LAccessE): number;
}

/** Java `p1 instanceof LogicBuild` — processors are the only builds carrying an LExecutor. */
function isLogicBuild(p1: unknown): boolean {
  return p1 != null && typeof p1 === 'object' && (p1 as { executor?: unknown }).executor != null;
}

// ===========================================================================
// PowerNode auto-link (Java: BuildingComp.placed → PowerNode.getNodeLinks)
// ===========================================================================

/** PowerNodeBuild surface used by getNodeLinks (blocks/powerblocks.ts). */
interface PowerNodeLike extends Building {
  readonly autolink: boolean;
  readonly maxNodes: number;
  readonly laserRange: number;
  overlapsXY(x: number, y: number, range: number, other: Building): boolean;
  insulatedFrom(other: Building): boolean;
}

/** Duck-typed `instanceof PowerNode` (powerblocks.ts PowerNodeBuild). */
function isPowerNodeLike(b: Building): b is PowerNodeLike {
  const n = b as unknown as Partial<PowerNodeLike>;
  return typeof n.laserRange === 'number' && typeof n.maxNodes === 'number' && typeof n.autolink === 'boolean';
}

/**
 * Java PowerNode.getNodeLinks (static) — find autolinking power nodes that
 * should link to a newly-placed power block. The team buildingTree intersect
 * is a spatial optimization; scanning world.builds() is semantically equal.
 */
function getNodeLinks(build: Building, others: (node: PowerNodeLike) => void): void {
  const tile = build.tile!;
  const block = build.block!;
  const team = build.team;
  const graphs = new Set<unknown>();
  const tempBuilds: PowerNodeLike[] = [];

  // add conducting graphs to prevent double link
  for (const p of Edges.getEdges(block.size)) {
    const other = world.tile(tile.x + p.x, tile.y + p.y);
    if (
      other !== null && other.team() === team && other.build !== null && other.build.power !== null &&
      !(block.consumesPower && other.block.consumesPower && !block.outputsPower && !other.block.outputsPower)
    ) {
      graphs.add(other.build.power.graph);
    }
  }
  if (build.power !== null) {
    graphs.add(build.power.graph);
  }

  const valid = (node: PowerNodeLike): boolean =>
    node.tile !== tile &&
    node.autolink &&
    node.power!.links.length < node.maxNodes &&
    node.overlapsXY(node.x, node.y, node.laserRange * tilesize, build) &&
    node.team === team &&
    !graphs.has(node.power!.graph) &&
    !node.insulatedFrom(build) &&
    // do not link to adjacent buildings (they conduct through proximity anyway)
    !Edges.getEdges(block.size).some((p) => {
      const t = world.tile(tile.x + p.x, tile.y + p.y);
      return t !== null && t.build === node;
    });

  for (const b of world.builds()) {
    if (b !== build && isPowerNodeLike(b) && valid(b)) {
      tempBuilds.push(b);
    }
  }

  tempBuilds.sort((a, b) => a.dst2(tile.worldx(), tile.worldy()) - b.dst2(tile.worldx(), tile.worldy()));

  for (const node of tempBuilds) {
    if (valid(node)) {
      graphs.add(node.power!.graph);
      others(node);
    }
  }
}

/** Java: value class -> config handler key. */
function configTagOf(value: unknown): string {
  if (value === null || value === undefined) return 'void';
  if (typeof value === 'number') return 'Integer';
  if (typeof value === 'boolean') return 'Boolean';
  // Java config arrays are Point2[] (PowerNode link lists, incl. the empty
  // `new Point2[0]` used to clear links) — the only array config type.
  if (Array.isArray(value)) return 'Point2[]';
  const ct = (value as { contentType?: number }).contentType;
  if (ct !== undefined) {
    switch (ct) {
      case ContentType.item: return 'Item';
      case ContentType.liquid: return 'Liquid';
      case ContentType.block: return 'Block';
      case ContentType.unit: return 'UnitType';
      default: return 'UnlockableContent';
    }
  }
  if (value instanceof Point2) return 'Point2';
  const ctor = (value as object).constructor;
  if (ctor !== undefined && ctor.name && ctor.name !== 'Object') return ctor.name;
  return 'Object';
}
