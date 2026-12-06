/**
 * behavior-bridge.ts — shared decoupling layer for the block behavior families
 * (W3-N). The behavior classes in this folder must compile and run while the
 * sibling waves are still in flight:
 *
 *  - `entities/unit.ts` / `entities/groups.ts` (W3-M: Unit, Groups, Bullet)
 *  - `content/blocks.ts` / `content/blocks-def.ts` (W3-L: stat carriers)
 *  - `content/bullets.ts` (bullet content entries)
 *  - renderer / audio waves (atlas regions, sounds, effects)
 *
 * Instead of importing those modules directly, behaviors read stats from
 * `Block` instances through *structural* stat interfaces (declared next to
 * each family) and reach units/bullets/sounds/regions through the pluggable
 * providers registered here. The integration waves wire the real systems:
 *
 *   import { registerUnitQuery, registerBulletResolver, ... } from '.../behavior-bridge';
 *   registerUnitQuery((team, x, y, range, pred) => Groups.unit.query(...));
 *
 * Defaults are inert (empty queries, null bullets, silent sounds, no atlas)
 * so headless tests can substitute fakes and the game boots pre-renderer.
 */
import { Mathf } from '@/game/arc/util/math';
import { Draw } from '@/game/arc/graphics/batch';
import type { TextureRegion } from '@/game/arc/graphics/region';
import { content, ContentType } from '@/game/mindustry/core/content';
import { Time } from '@/game/arc/util/time';
import { Building } from '../building';
import type { Block, Consume } from '../block';
import type { Tile } from '../tile';
import type { Team } from '@/game/mindustry/core/teams';

// ===========================================================================
// math helpers missing from the arc port (Java Mathf/Angles members)
// ===========================================================================

/** Mathf.lerpDelta — frame-rate independent lerp. */
export function lerpDelta(from: number, to: number, frac: number): number {
  return from + (to - from) * Math.min(1, frac * Time.delta);
}

/** Java Mathf.approachDelta — approach `to` by amount * Time.delta (the arc port requires an explicit alpha). */
export function approachDelta(from: number, to: number, amount: number): number {
  return from < to ? Math.min(from + amount * Time.delta, to) : Math.max(from - amount * Time.delta, to);
}

/** Java Mathf.range(v) — random in [-v, v]. */
export function randomRange(v: number): number {
  return Math.random() * 2 * v - v;
}

/** Mathf.chanceDelta — probability scaled by delta (per-tick chance). */
export function chanceDelta(chance: number): boolean {
  return chance > 0 && Math.random() < Math.min(chance * Time.delta, 1);
}

/** Angles.moveToward — rotation approach by degrees. */
export function moveTowardAngle(cur: number, to: number, amount: number): number {
  if (Math.abs(cur - to) > 180) {
    if (cur < to) cur += 360;
    else to += 360;
  }
  cur += Math.min(Math.max(to - cur, -amount), amount);
  return Mathf.mod(cur, 360);
}

/** Angles.trnsx — x component of a rotation vector. */
export function trnsx(angle: number, len = 1): number {
  return Math.cos((angle * Math.PI) / 180) * len;
}

/** Angles.trnsy — y component of a rotation vector. */
export function trnsy(angle: number, len = 1): number {
  return Math.sin((angle * Math.PI) / 180) * len;
}

/** angle from (x1,y1) to (x2,y2) in degrees (Posc#angleTo). */
export function angleTo(x1: number, y1: number, x2: number, y2: number): number {
  let ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  if (ang < 0) ang += 360;
  return ang;
}

// ===========================================================================
// content lookup helpers (stay decoupled from content/blocks.ts)
// ===========================================================================

/** content.getByName(ContentType.block, name) — null-safe. */
export function blockByName(name: string): Block | null {
  return content.getByName<Block>(ContentType.block, name);
}

/** Optional stat reader: `st(block).speed ?? 0.05`. Accepts nullable blocks. */
export function st<T extends object>(block: Block | null | undefined): T {
  return block as unknown as T;
}

// ===========================================================================
// behavior build base class
// ===========================================================================

/**
 * Base class for the W3-N behavior buildings. `Building.block` / `Building.tile`
 * are typed `| null` in the base (they are unset for freshly-constructed
 * objects before `create()`), but every lifecycle hook a behavior overrides
 * (updateTile / onProximity* / handleItem / ...) only runs after
 * `Building.init(tile, ...)` set both. Narrowing them here removes hundreds of
 * non-null assertions from the ported Java bodies.
 *
 * API GAP (reported): Java Building mixes in `TimerComp.timer(int,int)` via the
 * annotation processor; the port exposes `Building.timer(index, time)` already,
 * so no workaround is needed — only `Building.block`/`tile` nullability had to
 * be narrowed locally.
 *
 * CYCLE NOTE (W11 orchestrator): this class intentionally stays HERE (the
 * migration to building.ts was reverted — it surfaced deeper chunk-order
 * cycles). The building.ts → effects.ts → behavior-bridge.ts cycle that
 * TDZ-crashed boot ("Cannot access 'Building' before initialization") is
 * instead broken at the building.ts end via the leaf world/building-hooks.ts
 * placeholder pattern (see building-hooks.ts + entities/effects.ts wiring).
 */
export abstract class BehaviorBuild extends Building {
  /** Set by Building.create() before any behavior hook runs. */
  declare block: Block;
  /** Set by Building.init() before any behavior hook runs (null only while a payload). */
  declare tile: Tile;
}

/**
 * Workaround for the protected `Block.consumeBuilder` (block.ts is lead-owned;
 * apply.ts needs to inspect/extend the consumer list when attaching unit
 * factory / reconstructor dynamic item consumers).
 */
export function consumeBuilderOf(block: Block): Consume[] {
  return (block as unknown as { consumeBuilder: Consume[] }).consumeBuilder;
}

// ===========================================================================
// units bridge (W3-M: entities/unit.ts + Groups)
// ===========================================================================

/** Structural view of a unit as needed by block behaviors. */
export interface UnitRef {
  readonly id: number;
  x: number;
  y: number;
  team: { id: number };
  hitSize: number;
  health: number;
  dead: boolean;
  isFlying(): boolean;
  isGrounded(): boolean;
  isValid(): boolean;
  maxHealth(): number;
  damaged(): boolean;
  heal(amount: number): void;
  /** present on real units (entities/unit.ts); optional for fakes. */
  impulse?(x: number, y: number): void;
  damage?(amount: number): void;
  type?: { name: string } | null;
}

/** (team may be null = any team). */
export type UnitQuery = (team: Team | null, x: number, y: number, range: number, pred: (u: UnitRef) => boolean) => UnitRef[];

let unitQuery: UnitQuery = () => [];

/** Register the real unit query (entities wave: Groups.unit-backed). */
export function registerUnitQuery(query: UnitQuery): void {
  unitQuery = query;
}

/** Query units in range (see UnitQuery). */
export function queryUnits(team: Team | null, x: number, y: number, range: number, pred: (u: UnitRef) => boolean): UnitRef[] {
  return unitQuery(team, x, y, range, pred);
}

/** Units.closest — nearest matching unit in range (ties by id). */
export function closestUnit(team: Team | null, x: number, y: number, range: number, pred: (u: UnitRef) => boolean): UnitRef | null {
  let best: UnitRef | null = null;
  let bestDst = range * range;
  for (const u of unitQuery(team, x, y, range, pred)) {
    const d = (u.x - x) * (u.x - x) + (u.y - y) * (u.y - y);
    if (d <= bestDst) {
      bestDst = d;
      best = u;
    }
  }
  return best;
}

// ===========================================================================
// unit spawning / transformation bridge (unit factories, reconstructors)
// ===========================================================================

export type UnitSpawner = (typeName: string, team: Team, x: number, y: number, rotation: number) => UnitRef | null;

let unitSpawner: UnitSpawner = (typeName, team, x, y, rotation) => {
  // default: unit types registered as content expose spawn() (UnitTypeLike)
  const type = content.getByName(ContentType.unit, typeName) as
    { spawn?: (team: Team, x: number, y: number, rotation: number) => UnitRef } | null;
  return type?.spawn?.(team, x, y, rotation) ?? null;
};

/** Register the real unit factory (entities wave). */
export function registerUnitSpawner(spawner: UnitSpawner): void {
  unitSpawner = spawner;
}

/** Spawn a unit by content name; null if the type is unavailable. */
export function spawnUnitByName(typeName: string, team: Team, x: number, y: number, rotation = 0): UnitRef | null {
  return unitSpawner(typeName, team, x, y, rotation);
}

/** Attempts to transform a unit into another type (reconstructors). */
export type UnitUpgrader = (unit: UnitRef, newTypeName: string) => UnitRef | null;

let unitUpgrader: UnitUpgrader = () => null;

/** Register the real transformation (entities wave: unit.type = ...). */
export function registerUnitUpgrader(upgrader: UnitUpgrader): void {
  unitUpgrader = upgrader;
}

export function upgradeUnit(unit: UnitRef, newTypeName: string): UnitRef | null {
  return unitUpgrader(unit, newTypeName);
}

// ===========================================================================
// bullets bridge (W3-M: entities/bullets.ts; content/bullets.ts registry)
// ===========================================================================

/** Structural view of a bullet type as needed by turrets (see logic BulletTypeLike). */
export interface BulletTypeRef {
  readonly name: string;
  speed: number;
  damage: number;
  reloadMultiplier?: number;
  ammoMultiplier?: number;
  range?: number;
  inaccuracy?: number;
  create(
    owner: unknown,
    team: Team,
    x: number,
    y: number,
    angle: number,
    damage: number,
    velocityScl: number,
    lifeScl: number,
    a: unknown,
    b: unknown,
    aimX: number,
    aimY: number
  ): BulletRef | null;
}

/** Structural view of a live bullet (LaserTurret tracking). */
export interface BulletRef {
  x: number;
  y: number;
  rotation: number;
  time: number;
  life: number;
  keepAlive: boolean;
  owner: unknown;
  type: BulletTypeRef | null;
  isAdded(): boolean;
}

export type BulletResolver = (name: string) => BulletTypeRef | null;

let bulletResolver: BulletResolver = (name) => {
  const type = content.getByName(ContentType.bullet, name) as
    Partial<BulletTypeRef> & { create?: BulletTypeRef['create'] } | null;
  if (type && typeof type.create === 'function') return type as BulletTypeRef;
  return null;
};

/** Register the real bullet type resolver (bullets wave). */
export function registerBulletResolver(resolver: BulletResolver): void {
  bulletResolver = resolver;
}

/** Resolve a bullet type by content name; null when unknown. */
export function resolveBulletType(name: string): BulletTypeRef | null {
  return bulletResolver(name);
}

/** Duck-check: is `o` a resolvable bullet type reference (object or name)? */
export function toBulletType(o: unknown): BulletTypeRef | null {
  if (typeof o === 'string') return resolveBulletType(o);
  if (o != null && typeof (o as BulletTypeRef).create === 'function') return o as BulletTypeRef;
  return null;
}

// ===========================================================================
// sounds / effects bridge (audio + entities waves)
// ===========================================================================

export type SoundPlayer = (name: string, x: number, y: number, volume?: number, pitch?: number) => void;

let soundPlayer: SoundPlayer = () => { /* silent until audio wave registers */ };

export function registerSoundPlayer(player: SoundPlayer): void {
  soundPlayer = player;
}

/** Play a named sound at a position (no-op until the audio wave registers). */
export function playSound(name: string | null | undefined, x: number, y: number, volume = 1, pitch = 1): void {
  if (name && name !== 'none') soundPlayer(name, x, y, volume, pitch);
}

export type EffectRunner = (name: string, x: number, y: number, rotation?: number, color?: number) => void;

let effectRunner: EffectRunner = () => { /* no-op until entities wave registers */ };

export function registerEffectRunner(runner: EffectRunner): void {
  effectRunner = runner;
}

/** Run a named effect at a position (no-op until the entities wave registers). */
export function runEffect(name: string | null | undefined, x: number, y: number, rotation = 0, color?: number): void {
  if (name && name !== 'none') effectRunner(name, x, y, rotation, color);
}

// ===========================================================================
// atlas region bridge (renderer wave)
// ===========================================================================

export type RegionProvider = (name: string) => TextureRegion | null;

let regionProvider: RegionProvider = () => null;

export function registerRegionProvider(provider: RegionProvider): void {
  regionProvider = provider;
}

/** Look up an atlas region; null when the atlas is not loaded / name unknown. */
export function findRegion(name: string): TextureRegion | null {
  return regionProvider(name);
}

/** True when drawing is possible (a batch is bound). */
export function canDraw(): boolean {
  return Draw.batch !== null;
}

// ===========================================================================
// timer indices shared by behavior families (Java `final int timerX = timers++`)
// ===========================================================================

export const Timers = {
  dump: 0,
  target: 1,
  fuel: 2,
  use: 3,
  checkMoved: 4,
  toggle: 5,
  idle: 6,
} as const;

/** Number of timers used by the shared set above. */
export const timerCount = 7;

/**
 * Ensure `block.timers` (Interval capacity) covers the shared indices.
 * Called by apply.ts when attaching behavior; harmless if W3-L already sized it.
 */
export function ensureTimers(block: Block, count = timerCount): void {
  if (block.timers < count) block.timers = count;
}
