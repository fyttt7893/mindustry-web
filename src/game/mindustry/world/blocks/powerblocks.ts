/**
 * powerblocks.ts — behavior classes for power blocks (W3-N).
 * Java sources:
 *   world/blocks/power/{PowerNode,LongPowerNode,BeamNode,Battery,PowerGenerator,
 *   ConsumeGenerator,ThermalGenerator,SolarGenerator,NuclearReactor,
 *   PowerSource,PowerVoid}.java
 *
 * Notes:
 * - PowerNode behavior (laser links + auto-linking + config) is fully ported;
 *   laser drawing is the full Drawf.laser chain (W12-A3: graphics/drawf.ts —
 *   textured Lines.lineRegion + laser-end caps + satisfaction color +
 *   Renderer.laserOpacity + Lod + endpoint insets).
 * - W12-A3c: drawPowerBlockPlace is the Block.drawPlace dispatch entry for
 *   the shared placement-ghost dispatcher (production.ts drawBlockPlace,
 *   wired by W12-A8) — PowerNode/BeamNode drawPlace + base
 *   Block.drawPotentialLinks (Block.java L508-529). drawPowerNodePlanConfigTop
 *   is the plan-config laser preview (PowerNode.java L335-351) for queued/
 *   schematic plans carrying Point2[] link configs.
 * - BeamNode (erekir) re-implements getPowerConnections/updateDirections 1:1.
 * - NuclearReactor keeps the heat/coolant model; explosion visuals are
 *   delegated to the effect/sound hooks.
 * - PowerNode "instanceof" checks are name-based: apply.ts registers the
 *   node block names via registerPowerNodeNames().
 */
import { queueZDraw } from '../../graphics/blockrenderer'; // W12-F1 R3
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Reads, Writes } from '@/game/arc/util/io';
import { Draw, Fill, Lines } from '@/game/arc/graphics/batch';
import { Color } from '@/game/arc/graphics/color';
import { TextureRegion } from '@/game/arc/graphics/region';
import { content, ContentType } from '@/game/mindustry/core/content';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { Team } from '@/game/mindustry/core/teams';
import { Building } from '../building';
import type { Block, Consume } from '../block';
import { BlockStatus } from '../block';
import { PowerGraph } from '../power';
import { Geometry, Point2, Tile } from '../tile';
import { world } from '../world';
import type { Item, Liquid } from '../../type/types';
import { Pal, Effect } from '../../entities/effects';
import { Damage } from '../../entities/bullets';
import { Events, Trigger, GeneratorPressureExplodeEvent } from '@/game/mindustry/core/events';
import { LAccess } from '../../logic/logic';
import type { LAccessE } from '../../logic/logic';
import { Layer } from '../../graphics/layer';
import { Drawf, Lod } from '../../graphics/drawf';
import { renderer } from '../../graphics/renderer';
import {
  Timers,
  approachDelta,
  canDraw,
  chanceDelta,
  randomRange,
  findRegion,
  lerpDelta,
  playSound,
  runEffect,
  st,
  BehaviorBuild,
} from './behavior-bridge';

const tilesize = Vars.tilesize;

// ===========================================================================
// stat interfaces (populated by content/blocks-def.ts)
// ===========================================================================

/** PowerNode.java fields. */
export interface PowerNodeStats {
  laserRange?: number;
  maxNodes?: number;
  autolink?: boolean;
  /** Java PowerNode.drawRange (L35, default true) — range circle in drawSelect/drawConfigure. */
  drawRange?: boolean;
  /** Java PowerNode.sameBlockConnection (L35, default false) — linkValid block check. */
  sameBlockConnection?: boolean;
  /** Java PowerNode.laserScale (L36, default 0.25). */
  laserScale?: number;
  /** Java PowerNode.useLod (L37, default true). */
  useLod?: boolean;
  /** Java PowerNode.powerLayer (L38, default Layer.power). */
  powerLayer?: number;
  /** Java PowerNode.laserColor1 (L39, default Color.white). */
  laserColor1?: Color;
  /** Java PowerNode.laserColor2 (L40, default Pal.powerLight). */
  laserColor2?: Color;
  /** Java LongPowerNode glow fields (LongPowerNode.java L13-14, beam-link only). */
  glowColor?: Color;
  glowScl?: number;
  glowMag?: number;
}

export interface BeamNodeStats {
  range?: number;
  /** Java BeamNode.laserColor1 (L34, default Color.white). */
  laserColor1?: Color;
  /** Java BeamNode.laserColor2 (L35, default ffd9c2; set by BeamNodeBlock). */
  laserColor2?: Color;
  /** Java BeamNode.pulseScl / pulseMag / laserWidth (L36-37). */
  pulseScl?: number;
  pulseMag?: number;
  laserWidth?: number;
}

/** PowerGenerator.java fields (all generators). */
export interface PowerGeneratorStats {
  powerProduction?: number;
}

/** ConsumeGenerator.java fields. */
export interface ConsumeGeneratorStats {
  powerProduction?: number;
  /** Java default 120 (ticks one fuel item lasts). */
  itemDuration?: number;
  /** Java default 0.05. */
  warmupSpeed?: number;
  generateEffectRange?: number;
  effectChance?: number;
  generateEffect?: string;
  consumeEffect?: string;
  /** per-item itemDuration multipliers (pyratite 3x on combustion gen). */
  itemDurationMultipliers?: Map<Item, number>;
  outputLiquid?: { liquid: Liquid; amount: number } | null;
  explodeOnFull?: boolean;
}

/** Structural view of a ConsumeItemFilter consumer (blocks-def ConsumeItemFilterDef). */
interface ItemFilterConsumer {
  filter: (item: Item) => boolean;
  getConsumed?: (build: Building) => Item | null;
}

/** Java ConsumeGenerator.init(): filterItem = findConsumer(ConsumeItemFilter). */
function filterItemOf(block: Block): ItemFilterConsumer | null {
  for (const cons of block.consumers) {
    if (typeof (cons as unknown as ItemFilterConsumer).filter === 'function') return cons as unknown as ItemFilterConsumer;
  }
  return null;
}

/** Java ConsumeGenerator.init(): filterLiquid = findConsumer(ConsumeLiquidFilter). */
function filterLiquidOf(block: Block): Consume | null {
  for (const cons of block.consumers) {
    if (typeof (cons as unknown as { liquidFilter?: unknown }).liquidFilter === 'function') return cons;
  }
  return null;
}

/** ThermalGenerator.java fields. */
export interface ThermalGeneratorStats {
  powerProduction?: number;
  attribute?: string;
  effectChance?: number;
  generateEffect?: string;
  outputLiquid?: { liquid: Liquid; amount: number } | null;
}

/** NuclearReactor.java fields (blocks-def NuclearReactorBlock carries the
 *  full set; ctor-only explosion values fall back to Java defaults in the
 *  build class — W20-B2). */
export interface NuclearReactorStats {
  powerProduction?: number;
  heating?: number;
  coolantPower?: number;
  itemDuration?: number;
  fuelItem?: Item | string;
  /** Java L33 heatOutput = 15. */
  heatOutput?: number;
  /** Java L36 heatWarmupRate = 1. */
  heatWarmupRate?: number;
  /** Java L38 ambientCooldownTime = 60f * 20f. */
  ambientCooldownTime?: number;
  /** Java L40 smokeThreshold = 0.3. */
  smokeThreshold?: number;
  /** Java L42 flashThreshold = 0.46. */
  flashThreshold?: number;
  coolColor?: Color;
  hotColor?: Color;
  explosionRadius?: number;
  explosionDamage?: number;
  explodeEffect?: string;
  explodeSound?: string;
  explosionShake?: number;
  explosionShakeDuration?: number;
}

// ===========================================================================
// power-node name registry (instanceof replacement)
// ===========================================================================

const powerNodeNames = new Set<string>();

/** Register block names that count as PowerNodes for linking checks. */
export function registerPowerNodeNames(names: string[]): void {
  for (const n of names) powerNodeNames.add(n);
}

function isPowerNodeBlock(block: Block): boolean {
  return powerNodeNames.has(block.name);
}

/** Vanilla beam-node blocks (Java `block instanceof BeamNode` dispatch). */
const beamNodeNames = new Set<string>(['beam-node', 'beam-tower']);

/** Register additional beam-node block names (mods). */
export function registerBeamNodeNames(names: string[]): void {
  for (const n of names) beamNodeNames.add(n);
}

export function isBeamNodeBlockName(name: string): boolean {
  return beamNodeNames.has(name);
}

/** circle-rect overlap (arc Intersector.overlaps(Circle, Rect)). */
function circleOverlapsRect(cx: number, cy: number, r: number, rx: number, ry: number, rw: number, rh: number): boolean {
  const closestX = Mathf.clamp(cx, rx, rx + rw);
  const closestY = Mathf.clamp(cy, ry, ry + rh);
  const dx = cx - closestX;
  const dy = cy - closestY;
  return dx * dx + dy * dy <= r * r;
}

// ===========================================================================
// laser sprites (Java @Load resolution)
// ===========================================================================

/**
 * Java sprite lookups (v159.7):
 * - PowerNode.java L31-32: `laser = atlas.find(name + "-laser", "laser")`,
 *   `laserEnd = atlas.find(name + "-laser-end", "laser-end")`.
 * - LongPowerNode.load() L25-26 (beam-link): `laser = atlas.find(name + "-beam",
 *   atlas.find("power-beam"))`, `laserEnd = find(name + "-beam-end",
 *   find("power-beam-end"))`.
 * - BeamNode.java L31-32: `laser = find(name + "-beam", "power-beam")`,
 *   `laserEnd = find(name + "-beam-end", "power-beam-end")`.
 * Vanilla v159.7 ships no per-node "-laser"/"-beam" sprites (verified in
 * sprites.aatls), so the fallbacks always win — the chain is ported anyway.
 */
interface LaserSprites { laser: TextureRegion | null; laserEnd: TextureRegion | null }

const powerNodeLaserCache = new Map<string, LaserSprites>();

function powerNodeLaserSprites(block: Block): LaserSprites {
  let cached = powerNodeLaserCache.get(block.name);
  // Cache only successful lookups: findRegion returns null before the atlas
  // is bound (headless boot); retry until the regions exist.
  if (cached === undefined || (cached.laser === null && cached.laserEnd === null)) {
    if (block.name === 'beam-link') {
      // Java LongPowerNode.load() L25-26 (vanilla's only LongPowerNode).
      cached = {
        laser: findRegion(`${block.name}-beam`) ?? findRegion('power-beam'),
        laserEnd: findRegion(`${block.name}-beam-end`) ?? findRegion('power-beam-end'),
      };
    } else {
      // Java PowerNode @Load L31-32.
      cached = {
        laser: findRegion(`${block.name}-laser`) ?? findRegion('laser'),
        laserEnd: findRegion(`${block.name}-laser-end`) ?? findRegion('laser-end'),
      };
    }
    powerNodeLaserCache.set(block.name, cached);
  }
  return cached;
}

const beamNodeLaserCache = new Map<string, LaserSprites>();

function beamNodeLaserSprites(block: Block): LaserSprites {
  let cached = beamNodeLaserCache.get(block.name);
  // Retry while unresolved (see powerNodeLaserSprites).
  if (cached === undefined || (cached.laser === null && cached.laserEnd === null)) {
    // Java BeamNode @Load L31-32.
    cached = {
      laser: findRegion(`${block.name}-beam`) ?? findRegion('power-beam'),
      laserEnd: findRegion(`${block.name}-beam-end`) ?? findRegion('power-beam-end'),
    };
    beamNodeLaserCache.set(block.name, cached);
  }
  return cached;
}

// ===========================================================================
// laser color scratch (Java Tmp.c1)
// ===========================================================================

const tmpLaserColor = new Color();

/** Java LongPowerNode.glowColor (LongPowerNode.java L13). */
const beamLinkGlowColor = new Color().setHex('cbfd81').aof(0.45);

/** Java BeamNode.laserColor2 default (BeamNode.java L35). */
const beamNodeLaserColor2 = new Color().setHex('ffd9c2');

// ===========================================================================
// PowerNode statics (Java PowerNode static methods)
// ===========================================================================

/**
 * Java World.raycast (World.java L558-578) + PowerNode.insulated(int,int,int,int)
 * (PowerNode.java L382-387): bresenham over tiles INCLUDING both endpoints,
 * true when any building on the line is insulated.
 */
function insulatedRaycast(x1: number, y1: number, x2: number, y2: number): boolean {
  let x = x1;
  const dx = Math.abs(x2 - x1), sx = x < x2 ? 1 : -1;
  let y = y1;
  const dy = Math.abs(y2 - y1), sy = y < y2 ? 1 : -1;
  let err = dx - dy;

  for (;;) {
    const b = world.build(x, y);
    if (b !== null && b.isInsulated()) return true;
    if (x === x2 && y === y2) return false;

    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
  }
}

/** do not link to adjacent buildings (they conduct through proximity anyway).
 *  Java PowerNode.getPotentialLinks L230-233 (Edges check with the node's size). */
function isAdjacentAt(block: Block, tile: Tile, other: Building): boolean {
  for (const p of block.getEdges()) {
    const t = world.tile(tile.x + p.x, tile.y + p.y);
    if (t !== null && t.build === other) return true;
  }
  return false;
}

/**
 * Java PowerNode.getPotentialLinks(Tile, Team, Cons) — the static block-level
 * scan (PowerNode.java L221-274). Used by PowerNodeBuild.placed (L400-410) and
 * drawPowerNodePlace (drawPlace L168-173); the team buildingTree intersect is
 * a spatial optimization, so scanning world.builds() is semantically equal.
 *
 * NOTE(world.ts gap, worked around here): `world.builds()` is a cache that
 * is only invalidated from Building.add()/remove() — blocks with
 * update=false (battery, power node itself) are never "added", so placing
 * them does NOT invalidate a previously-cached (possibly empty) list, and a
 * node placed after them would see zero candidates. Java's team buildingTree
 * is always current; invalidate the stand-in cache before scanning so
 * autolink behaves 1:1.
 */
function powerNodeGetPotentialLinks(block: Block, tile: Tile, team: Team, others: (build: Building) => void): void {
  const stats = st<PowerNodeStats>(block);
  if (stats.autolink === false) return;

  world.invalidateBuildCache();

  const laserRange = stats.laserRange ?? 6;
  const maxNodes = stats.maxNodes ?? 3;
  const tempBuilds: Building[] = [];
  const graphs = new Set<PowerGraph>();

  // add conducting graphs to prevent double link (Java L239-244)
  for (const p of block.getEdges()) {
    const other = world.build(tile.x + p.x, tile.y + p.y);
    if (other !== null && other.team === team && other.power !== null) {
      graphs.add(other.power.graph);
    }
  }
  if (tile.build !== null && tile.build.power !== null) {
    graphs.add(tile.build.power.graph);
  }

  // Java L226: src point = tile.x * tilesize + offset (the NODE's offset).
  const srcx = tile.x * tilesize + block.offset;
  const srcy = tile.y * tilesize + block.offset;

  const valid = (other: Building): boolean =>
    other != null &&
    other.tile !== tile &&
    other.block!.connectedPower &&
    other.power !== null &&
    (other.block!.outputsPower || other.block!.consumesPower || isPowerNodeBlock(other.block!)) &&
    // Java L226 overlaps(srcx, srcy, other.tile, laserRange * tilesize) — the
    // other building's hitbox (centered other.x/y, block-size squared).
    circleOverlapsRect(srcx, srcy, laserRange * tilesize,
      other.x - (other.block!.size * tilesize) / 2, other.y - (other.block!.size * tilesize) / 2,
      other.block!.size * tilesize, other.block!.size * tilesize) &&
    other.team === team &&
    !graphs.has(other.power.graph) &&
    !insulatedRaycast(tile.x, tile.y, other.tileX, other.tileY) &&
    !(other instanceof PowerNodeBuild && other.power!.links.length >= (st<PowerNodeStats>(other.block!).maxNodes ?? 3)) &&
    !isAdjacentAt(block, tile, other);

  for (const build of world.builds()) {
    if (build.tile !== tile && valid(build) && !tempBuilds.includes(build)) {
      tempBuilds.push(build);
    }
  }

  tempBuilds.sort((a, b) => {
    // Java L260-264: nodes first, then by distance to the tile (dst2(tile) is
    // measured from the tile's worldx/worldy — NOT drawx, which would add the
    // tile's current block offset).
    const type = -Number(isPowerNodeBlock(a.block!)) + Number(isPowerNodeBlock(b.block!));
    if (type !== 0) return type;
    return a.dst2(tile.worldx(), tile.worldy()) - b.dst2(tile.worldx(), tile.worldy());
  });

  for (const t of tempBuilds) {
    // Java L268-273: tempBuilds.each(valid, ...) — the graph set grows as
    // links are made, so a second building already in a linked graph is not
    // linked twice (and other valid() clauses are re-checked). NO maxNodes
    // cap here — Java getPotentialLinks/placed() link ALL valid consumers
    // (W12-R6 D2: the cap starved surge-tower auto-links); the cap lives
    // only in the "other node full" valid clause + onConfigureBuildTapped.
    if (!valid(t)) continue;
    graphs.add(t.power!.graph);
    others(t);
  }
}

/**
 * Java PowerNode.overlaps(srcx, srcy, Tile other, Block otherBlock, range)
 * (PowerNode.java L199-202): circle vs the other block's rect, centered at
 * other.worldx() + otherBlock.offset (= tile.x * tilesize + offset).
 */
function powerNodeOverlapsPlacement(srcx: number, srcy: number, tile: Tile, otherBlock: Block, range: number): boolean {
  const s = otherBlock.size * tilesize;
  return circleOverlapsRect(srcx, srcy, range,
    tile.x * tilesize + otherBlock.offset - s / 2,
    tile.y * tilesize + otherBlock.offset - s / 2,
    s, s);
}

/**
 * Java PowerNode.getNodeLinks(Tile, Block, Team, Cons) — the static
 * PLACEMENT-side scan (PowerNode.java L278-326): which autolinking power
 * nodes would link TO a block placed at `tile`. Used by the generic
 * Block.drawPotentialLinks preview (Java Block.java L512) and BuildingComp
 * .placed (the port's Building.placed has its own copy in building.ts).
 * Unlike getPotentialLinks there is NO maxNodes cap on the results.
 */
function powerNodeGetNodeLinks(tile: Tile, block: Block, team: Team, others: (node: Building) => void): void {
  const graphs = new Set<PowerGraph>();
  const tempBuilds: Building[] = [];

  const valid = (other: Building): boolean =>
    other !== null &&
    other.tile !== tile &&
    other.power !== null &&
    isPowerNodeBlock(other.block!) &&
    (st<PowerNodeStats>(other.block!).autolink !== false) &&
    other.power.links.length < (st<PowerNodeStats>(other.block!).maxNodes ?? 3) &&
    // Java L282: node.overlaps(other.x, other.y, tile, block, node.laserRange * tilesize)
    powerNodeOverlapsPlacement(other.x, other.y, tile, block, (st<PowerNodeStats>(other.block!).laserRange ?? 6) * tilesize) &&
    other.team === team &&
    !graphs.has(other.power.graph) &&
    !insulatedRaycast(tile.x, tile.y, other.tileX, other.tileY) &&
    !isAdjacentAt(block, tile, other);

  // Java scans the team buildingTree; the port's world.builds() cache can be
  // stale for update=false blocks (see powerNodeGetPotentialLinks) — refresh.
  world.invalidateBuildCache();

  tempBuilds.length = 0;
  graphs.clear();

  // add conducting graphs to prevent double link (Java L293-300: pure
  // consumers do not chain through each other)
  for (const p of block.getEdges()) {
    const t = world.tile(tile.x + p.x, tile.y + p.y);
    if (t !== null && t.build !== null && t.build.team === team && t.build.power !== null &&
      !(block.consumesPower && t.build.block!.consumesPower && !block.outputsPower && !t.build.block!.outputsPower)) {
      graphs.add(t.build.power.graph);
    }
  }
  if (tile.build !== null && tile.build.power !== null) {
    graphs.add(tile.build.power.graph);
  }

  for (const build of world.builds()) {
    if (build.tile !== tile && valid(build) && !tempBuilds.includes(build)) {
      tempBuilds.push(build);
    }
  }

  tempBuilds.sort((a, b) => {
    // Java L316-320: nodes first, then by distance to the tile (dst2(tile)
    // uses the tile's worldx/worldy, not drawx).
    const type = -Number(isPowerNodeBlock(a.block!)) + Number(isPowerNodeBlock(b.block!));
    if (type !== 0) return type;
    return a.dst2(tile.worldx(), tile.worldy()) - b.dst2(tile.worldx(), tile.worldy());
  });

  for (const t of tempBuilds) {
    // Java L322-325: tempBuilds.each(valid, ...) — NO maxNodes cap here.
    if (!valid(t)) continue;
    graphs.add(t.power!.graph);
    others(t);
  }
}

/**
 * Java BeamNodeBuild.couldConnect (BeamNode.java L162-187): whether a beam
 * could theoretically connect with the specified block at a position — scan
 * from the node along `direction`, blocked by insulated buildings and
 * power-connected team buildings, true once a tile of the target rectangle
 * is reached.
 */
function beamNodeCouldConnect(node: BeamNodeBuild, direction: number, target: Block, targetX: number, targetY: number): boolean {
  const offset = -Math.trunc((target.size - 1) / 2);
  const minX = targetX + offset, minY = targetY + offset;
  const maxX = targetX + offset + target.size - 1, maxY = targetY + offset + target.size - 1;
  const dir = Geometry.d4[direction];

  const rangeOffset = Math.trunc(node.block.size / 2);

  // find first block with power in range
  for (let j = 1 + rangeOffset; j <= node.range + rangeOffset; j++) {
    const other = world.tile(node.tile!.x + j * dir.x, node.tile!.y + j * dir.y);

    if (other === null) return false;

    // Java L173-178: hit insulated wall / any power-connected team building
    // (Tile.team() = build team, derelict when empty).
    if ((other.build !== null && other.build.isInsulated()) ||
      (other.block.hasPower && other.block.connectedPower && other.team() === node.team)) {
      return false;
    }

    // within target rectangle
    if (other.x >= minX && other.y >= minY && other.x <= maxX && other.y <= maxY) {
      return true;
    }
  }

  return false;
}

/**
 * Java BeamNode.getNodeLinks (BeamNode.java L115-139): for each of the four
 * directions, the closest beam node that couldConnect(opposite direction) to
 * a block placed at `tile` (up to 4 results, one per direction). The Java
 * spatial ray-rect tree query is a prefilter — scanning the team's beam
 * nodes and testing couldConnect is equivalent (a node can only qualify for
 * the direction the placement lies in).
 */
function beamNodeGetNodeLinks(tile: Tile, block: Block, team: Team, others: (node: Building) => void): void {
  const cx = tile.x * tilesize + block.offset, cy = tile.y * tilesize + block.offset;

  world.invalidateBuildCache();

  const candidates: BeamNodeBuild[] = [];
  for (const build of world.builds()) {
    if (build.team === team && build instanceof BeamNodeBuild) candidates.push(build);
  }

  for (let i = 0; i < 4; i++) {
    // Java L133: tempBuilds.min(b -> couldConnect((fi + 2) % 4, ...), b -> dst2(cx, cy))
    let closest: BeamNodeBuild | null = null;
    let closestDst = Infinity;
    for (const b of candidates) {
      if (beamNodeCouldConnect(b, (i + 2) % 4, block, tile.x, tile.y)) {
        const d = b.dst2(cx, cy);
        if (d < closestDst) {
          closestDst = d;
          closest = b;
        }
      }
    }
    if (closest !== null) others(closest);
  }
}

/**
 * Java PowerNode.setupColor (L183-185) — block-level form (drawPlanConfigTop
 * L337 calls it with satisfaction 1; the build's draw uses its graph's).
 */
function powerNodeSetupColor(block: Block, satisfaction: number): void {
  const stats = st<PowerNodeStats>(block);
  Lod.update();
  Draw.color(
    tmpLaserColor
      .setc(stats.laserColor1 ?? Color.white)
      .lerp(stats.laserColor2 ?? Pal.powerLight, (1 - satisfaction) * 0.86 + Mathf.absin(3, 0.1))
      .aof(renderer.laserOpacity * ((stats.useLod ?? true) ? Lod.alpha2 : 1)),
  );
}

/**
 * Java PowerNode.drawLaser (PowerNode.java L191-197) — module form shared by
 * PowerNodeBuild.drawLaser and drawPowerNodePlace. Insets both endpoints
 * along the axis by `size * tilesize / 2 - 1.5` so the laser does not overdraw
 * the node sprites, then Drawf.laser with laserScale/useLod.
 */
function powerNodeDrawLaserAt(
  block: Block,
  x1: number, y1: number, x2: number, y2: number,
  size1: number, size2: number,
  light = true,
): void {
  const sprites = powerNodeLaserSprites(block);
  if (sprites.laser === null || sprites.laserEnd === null) return;

  const stats = st<PowerNodeStats>(block);
  const angle1 = Mathf.angleDeg(x2 - x1, y2 - y1);
  const vx = Mathf.cosDeg(angle1), vy = Mathf.sinDeg(angle1);
  const len1 = (size1 * tilesize) / 2 - 1.5;
  const len2 = (size2 * tilesize) / 2 - 1.5;

  Drawf.laser(sprites.laser, sprites.laserEnd, sprites.laserEnd,
    x1 + vx * len1, y1 + vy * len1, x2 - vx * len2, y2 - vy * len2,
    stats.laserScale ?? 0.25, light, stats.useLod ?? true);
}

// ===========================================================================
// PowerNode (also power-node-large, surge-tower, beam-link)
// ===========================================================================

export class PowerNodeBuild extends BehaviorBuild {
  get laserRange(): number {
    return st<PowerNodeStats>(this.block).laserRange ?? 6;
  }

  get maxNodes(): number {
    return st<PowerNodeStats>(this.block).maxNodes ?? 3;
  }

  get autolink(): boolean {
    return st<PowerNodeStats>(this.block).autolink !== false;
  }

  placed(): void {
    if (this.power!.links.length > 0) return;

    this.getPotentialLinks((other) => {
      if (!this.power!.links.includes(other.pos())) {
        this.configureAny(other.pos());
      }
    });

    super.placed();
  }

  dropped(): void {
    this.power!.links.length = 0;
    this.updatePowerGraph();
  }

  /** Java PowerNodeBuild.placed → PowerNode.getPotentialLinks(tile, team, cons). */
  getPotentialLinks(others: (build: Building) => void): void {
    powerNodeGetPotentialLinks(this.block!, this.tile!, this.team, others);
  }
  linkValid(other: Building | null, checkMaxNodes = true): boolean {
    // Java PowerNode.linkValid (L362-372) — sameBlockConnection: beam-link only
    // links to other beam-links (L363).
    if (
      this === other || other === null || !other.block!.hasPower || !other.block!.connectedPower ||
      this.team !== other.team ||
      (st<PowerNodeStats>(this.block).sameBlockConnection === true && this.block !== other.block)
    ) return false;

    if (
      this.overlaps(other, this.laserRange * tilesize) ||
      (isPowerNodeBlock(other.block!) && this.overlapsXY(other.x, other.y, (st<PowerNodeStats>(other.block!).laserRange ?? 6) * tilesize, this))
    ) {
      if (checkMaxNodes && isPowerNodeBlock(other.block!)) {
        return other.power!.links.length < (st<PowerNodeStats>(other.block!).maxNodes ?? 3) || other.power!.links.includes(this.pos());
      }
      return true;
    }
    return false;
  }

  /** PowerNode.overlaps(src, other, range). */
  protected overlaps(other: Building, range: number): boolean {
    return this.overlapsXY(this.x, this.y, range, other);
  }

  protected overlapsXY(x: number, y: number, range: number, other: Building): boolean {
    const s = other.block!.size * tilesize;
    return circleOverlapsRect(x, y, range, other.x - s / 2, other.y - s / 2, s, s);
  }

  /** Java PowerNode.insulated(Building, Building) (L378-380) → insulated(int,
   *  int, int, int) (L382-387): plain World.raycast between the anchor tiles
   *  (v159.7 has NO block-size adjustments). */
  insulatedFrom(other: Building): boolean {
    return insulatedRaycast(this.tileX, this.tileY, other.tileX, other.tileY);
  }

  onConfigureBuildTapped(other: Building): boolean {
    if (this.linkValid(other)) {
      this.configure(other.pos());
      return false;
    }

    if (this === other) {
      // double tapped: find links or clear them
      if (this.power!.links.length === 0) {
        const points: Point2[] = [];
        this.getPotentialLinks((link) => {
          if (!this.insulatedFrom(link) && points.length < this.maxNodes) {
            points.push(new Point2(link.tileX - this.tileX, link.tileY - this.tileY));
          }
        });
        this.configureAny(points);
      } else {
        this.configureAny([]);
      }
      this.deselect();
      return false;
    }

    return true;
  }

  /** Java PowerNodeBuild.linked (L515-517). */
  protected linked(other: Building): boolean {
    return this.power!.links.includes(other.pos());
  }

  /** Java PowerNode.setupColor (L183-185): laser color lerped by (lack of)
   *  graph satisfaction + a slow pulse, alpha = laserOpacity * Lod.alpha2. */
  protected setupColor(satisfaction: number): void {
    powerNodeSetupColor(this.block, satisfaction);
  }

  /** Java PowerNode.drawLaser (L187-197). */
  drawLaser(x1: number, y1: number, x2: number, y2: number, size1: number, size2: number, light = true): void {
    powerNodeDrawLaserAt(this.block!, x1, y1, x2, y2, size1, size2, light);
  }

  /** Java LongPowerNodeBuild.warmup (L30) — renamed (Building.warmup() is a
   *  method in this port). */
  glowWarmup = 0;

  /** Java LongPowerNodeBuild.updateTile (L33-37) — beam-link glow warmup only
   *  (vanilla's only LongPowerNode; other nodes have no updateTile). */
  updateTile(): void {
    if (this.block.name === 'beam-link') {
      this.glowWarmup = lerpDelta(this.glowWarmup, this.power!.links.length > 0 ? 1 : 0, 0.05);
    }
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);

    // Java PowerNodeBuild.draw (L495-513): the sprite is drawn via drawCached
    // (super.draw()) there — drawn above here (pass-ordered port); the rest is
    // the laser half, verbatim.
    // Java PowerNodeBuild.draw (L495-513): lasers queue at Layer.power (70)
    // / the per-block powerLayer (77 beam-link) — z=80-darkness ordering via
    // queueZDraw (W12-F1 R3). Guard-wrap (NOT early return) so the
    // LongPowerNode glow below always runs (W12-F1 R4).
    //
    // ██████ R9-7 POWER-LINK INVARIANT (W17-A5) ██████
    // drawLinks() MUST be queued here UNCONDITIONALLY on every draw() — the
    // ONLY permitted gate is the Java L497 guard above (laserOpacity/payload/
    // derelict). Never gate it on fog/wasVisible/zoom/Lod/camera or any other
    // condition: that is how the links "disappeared" repeatedly (R9-7). See
    // the full regression history in the drawLinks() doc block below.
    if (!(Mathf.zero(renderer.laserOpacity) || this.isPayload() || this.team === Team.derelict)) {
      queueZDraw(st<PowerNodeStats>(this.block).powerLayer ?? Layer.power, () => {
        this.drawLinks();
      });
    }

    // Java LongPowerNodeBuild.draw (L39-46): additive glow while linked.
    if (this.block.name === 'beam-link' && this.glowWarmup > 0.001) {
      const stats = st<PowerNodeStats>(this.block);
      const glow = findRegion(`${this.block.name}-glow`);
      if (glow !== null) {
        const glowMag = stats.glowMag ?? 0.6;
        Drawf.additive(
          glow,
          tmpLaserColor
            .setc(stats.glowColor ?? beamLinkGlowColor)
            .mulFloat(this.glowWarmup)
            .mulFloat(1 - glowMag + Mathf.absin(stats.glowScl ?? 16, glowMag)),
          this.x, this.y,
        );
      }
    }
  }

  /**
   * Java PowerNodeBuild.draw laser half (PowerNode.java L495-513) — draws a
   * textured laser to every valid link, deduped between two PowerNodes by id
   * (the LOWER id draws the shared edge).
   *
   * ██████ R9-7 ANTI-REGRESSION INVARIANT (W17-A5) — READ BEFORE EDITING ██████
   *
   * REGRESSION HISTORY of "power connection lines disappeared" (chronic):
   *  - W3-N: original port drew plain Lines.line links (no texture) — worked.
   *  - W12-A3c: full Drawf.laser chain port (textured beam + caps + Lod +
   *    Layer.power z-order via queueZDraw). Static-verified only; the Erekir
   *    live pass never happened (W12-SUMMARY "live-verify pending").
   *  - W15 B2r2 (Dec 6 08:12): lasers verified LIVE on Serpulo
   *    (W15-B2r2-08b-power-links.png, "thin yellow beams").
   *  - W16 user report (R9-7): "lines DISAPPEARED again" — while the three
   *    power files (powerblocks/power2/renderer) were byte-identical to the
   *    W15-pushed tree (verified vs /tmp/mw-push) and zero src edits happened
   *    between the passing live evidence and the report (mtime sweep). The
   *    laser CODE was never the breaker.
   *
   * ROOT CAUSE of the chronic fragility (W17-A5 headless harness proof —
   * agent-ctx/w17a5-power-harness.ts, ALL PASS on the untouched tree):
   * the port, unlike Java's single z-sorted batch, renders lasers through a
   * DEFERRED queue (queueZDraw → blockrenderer.flushStaticZ at the
   * Layer.darkness boundary). Until W17-A5, flushStaticZ ran queued
   * callbacks bare: ONE throwing queued draw (prop/tall-block/turret/heat)
   * aborted the whole flush — leaving every power laser invisible for as
   * long as that entry kept throwing, while block sprites (drawn earlier in
   * the same pass) stayed visible: exactly "power lines disappeared" with
   * no power-file diff. Same bug class was already fixed for layer.ts
   * flushZ in W15-P2 — the static queue was missed.
   *
   * INVARIANTS (do not violate):
   *  1. drawLinks() is queued from draw() on EVERY frame — only the Java
   *     L497 guard may skip it (laserOpacity/payload/derelict).
   *  2. The queue must be flushed even when a render pass throws:
   *     blockrenderer.flushStaticZ isolates entries per-callback, and
   *     renderer.draw()'s end-of-frame safety net drains leftovers.
   *  3. Links DATA (power.links) and lasers are independent — the harness
   *     asserts both; a link regression shows as unpowered buildings, a
   *     draw regression as invisible-but-powered buildings.
   */
  drawLinks(): void {
    this.setupColor(this.power!.graph.getSatisfaction());

    for (let i = 0; i < this.power!.links.length; i++) {
      const link = world.build(this.power!.links[i]);

      if (!this.linkValid(link)) continue;
      if (link instanceof PowerNodeBuild && link.id >= this.id) continue;

      this.drawLaser(this.x, this.y, link!.x, link!.y, this.block.size, link!.block!.size);
    }

    Draw.reset();
  }

  /** Java PowerNodeBuild.drawSelect (L444-455). */
  drawSelect(): void {
    if (st<PowerNodeStats>(this.block).drawRange === false) return;

    Lines.stroke(1);
    Draw.color(Pal.accent);
    Drawf.circles(this.x, this.y, this.laserRange * tilesize);
    Draw.reset();
  }

  /** Java PowerNodeBuild.drawConfigure (L457-488) — drawn by the block config
   *  overlay while this node is selected (Java BlockConfigFragment). */
  drawConfigure(): void {
    Drawf.circles(this.x, this.y, (this.block.size * tilesize) / 2 + 1 + Mathf.absin(Time.time, 4, 1));

    if (st<PowerNodeStats>(this.block).drawRange !== false) {
      Drawf.circles(this.x, this.y, this.laserRange * tilesize);

      for (let x = Math.trunc(this.tile!.x - this.laserRange - 2); x <= this.tile!.x + this.laserRange + 2; x++) {
        for (let y = Math.trunc(this.tile!.y - this.laserRange - 2); y <= this.tile!.y + this.laserRange + 2; y++) {
          const link = world.build(x, y);

          if (link !== null && link !== this && this.linkValid(link, false)) {
            if (this.linked(link)) {
              Drawf.square(link.x, link.y, (link.block!.size * tilesize) / 2 + 1, Pal.place);
            }
          }
        }
      }

      Draw.reset();
    } else {
      for (const i of this.power!.links) {
        const link = world.build(i);
        if (link !== null && this.linkValid(link, false)) {
          Drawf.square(link.x, link.y, (link.block!.size * tilesize) / 2 + 1, Pal.place);
        }
      }
    }
  }
}

// ===========================================================================
// PowerNode.drawPlace / BeamNode.drawPlace (placement previews)
// ===========================================================================

/**
 * Java PowerNode.drawPlace (L158-176): range circle (Pal.placing) + half-alpha
 * lasers to every potential link + Pal.place squares on them. Called from
 * drawPowerBlockPlace (the shared placement-ghost dispatcher in
 * production.ts drawBlockPlace, wired to the ghost by W12-A8).
 */
export function drawPowerNodePlace(block: Block, x: number, y: number): void {
  const tile = world.tile(x, y);
  if (tile === null) return;

  const stats = st<PowerNodeStats>(block);
  if (stats.autolink === false) return;

  Lines.stroke(1);
  Draw.color(Pal.placing);
  Drawf.circles(x * tilesize + block.offset, y * tilesize + block.offset, (stats.laserRange ?? 6) * tilesize);

  powerNodeGetPotentialLinks(block, tile, Vars.player.team, (other) => {
    // Java L169: disabled/broken link color.
    Draw.color(stats.laserColor1 ?? Color.white, renderer.laserOpacity * 0.5);
    powerNodeDrawLaserAt(block, x * tilesize + block.offset, y * tilesize + block.offset, other.x, other.y, block.size, other.block!.size);

    Drawf.square(other.x, other.y, (other.block!.size * tilesize) / 2 + 2, Pal.place);
  });

  Draw.reset();
}

/** Java Tile.relativeTo(x, y, cx, cy) static (Tile.java L103-112). */
function tileRelativeTo(x: number, y: number, cx: number, cy: number): number {
  if (Math.abs(x - cx) > Math.abs(y - cy)) {
    if (x <= cx - 1) return 0;
    if (x >= cx + 1) return 2;
  } else {
    if (y <= cy - 1) return 1;
    if (y >= cy + 1) return 3;
  }
  return -1;
}

/**
 * Java BeamNode.drawPlace (L71-105): per-direction dash lines (Pal.placing) to
 * the max scan length (or the found block) + Pal.accent squares on found
 * power blocks. Called from drawPowerBlockPlace (see drawPowerNodePlace).
 */
export function drawBeamNodePlace(block: Block, x: number, y: number): void {
  const stats = st<BeamNodeStats>(block);
  const range = stats.range ?? 5;

  for (let i = 0; i < 4; i++) {
    let maxLen = range + Math.trunc(block.size / 2);
    let dest: Building | null = null;
    const dir = Geometry.d4[i];
    const dx = dir.x, dy = dir.y;
    const offset = Math.trunc(block.size / 2);
    for (let j = 1 + offset; j <= range + offset; j++) {
      const other = world.build(x + j * dir.x, y + j * dir.y);

      // hit insulated wall
      if (other !== null && other.isInsulated()) break;

      // Java L87: hasPower + player team + not a PowerNode.
      if (other !== null && other.block!.hasPower && other.team === Vars.player.team && !isPowerNodeBlock(other.block!)) {
        maxLen = j;
        dest = other;
        break;
      }
    }

    Drawf.dashLine(Pal.placing,
      x * tilesize + dx * ((tilesize * block.size) / 2 + 2),
      y * tilesize + dy * ((tilesize * block.size) / 2 + 2),
      x * tilesize + dx * maxLen * tilesize,
      y * tilesize + dy * maxLen * tilesize);

    if (dest !== null) {
      Drawf.square(dest.x, dest.y, (dest.block!.size * tilesize) / 2 + 2.5, 0);
    }
  }
}

/**
 * Java Block.drawPotentialLinks (Block.java L508-529) — the base
 * Block.drawPlace body for every power-connected block: half-alpha lasers
 * from each autolinking PowerNode / BeamNode that would link TO the
 * placement + Pal.place squares on those nodes.
 */
export function drawPotentialLinks(block: Block, x: number, y: number): void {
  if (!((block.consumesPower || block.outputsPower) && block.hasPower && block.connectedPower)) return;
  const tile = world.tile(x, y);
  if (tile === null) return;

  powerNodeGetNodeLinks(tile, block, Vars.player.team, (other) => {
    // Java L513-517: node.laserColor1 at half laserOpacity, laser drawn with
    // the NODE's sprites/scale from the placement to the node.
    Draw.color(st<PowerNodeStats>(other.block!).laserColor1 ?? Color.white, renderer.laserOpacity * 0.5);
    powerNodeDrawLaserAt(other.block!,
      x * tilesize + block.offset, y * tilesize + block.offset, other.x, other.y,
      block.size, other.block!.size);

    Drawf.square(other.x, other.y, (other.block!.size * tilesize) / 2 + 2, Pal.place);
  });

  beamNodeGetNodeLinks(tile, block, Vars.player.team, (other) => {
    // Java L520-526: same for beam nodes — drawLaser from the NODE to the
    // placement (BeamNode.drawLaser L142-153; x1/y1 are the beam's origin).
    Draw.color(st<BeamNodeStats>(other.block!).laserColor1 ?? Color.white, renderer.laserOpacity * 0.5);
    if (other instanceof BeamNodeBuild) {
      other.drawLaser(other.x, other.y, x * tilesize + block.offset, y * tilesize + block.offset,
        block.size, other.block!.size);
    }

    Drawf.square(other.x, other.y, (other.block!.size * tilesize) / 2 + 2, Pal.place);
  });
}

/**
 * Java virtual Block.drawPlace dispatch for the power families — the single
 * entry point for the shared placement-ghost dispatcher (production.ts
 * drawBlockPlace, wired to the ghost by W12-A8):
 * - PowerNode.drawPlace (L159-176) for the power-node family,
 * - BeamNode.drawPlace (L72-105) for beam nodes,
 * - base Block.drawPlace (L491-494: drawPotentialLinks + no-op drawOverlay)
 *   for every other power-connected block.
 * Neither PowerNode nor BeamNode calls super.drawPlace (no potential links
 * when placing the nodes themselves).
 */
export function drawPowerBlockPlace(block: Block, x: number, y: number, _rotation: number, _valid: boolean): void {
  if (isPowerNodeBlock(block)) {
    drawPowerNodePlace(block, x, y);
  } else if (isBeamNodeBlockName(block.name)) {
    drawBeamNodePlace(block, x, y);
  } else {
    drawPotentialLinks(block, x, y);
  }
}

/** Minimal BuildPlan surface (inputhandler.ts BuildPlan) — structural type. */
export interface PlanConfigTopPlan {
  x: number;
  y: number;
  block: Block | null;
  config: unknown;
}

/**
 * Java PowerNode.drawPlanConfigTop (L335-351): while a build plan carrying a
 * Point2[] link config is drawn (queued player plans, schematic ghosts,
 * builder units — Java InputHandler L1469/L1842, BuilderComp L241,
 * Schematics L273), draw the link lasers to the other plans the config
 * points at. `list` is the plan list the config targets are searched in.
 */
export function drawPowerNodePlanConfigTop(plan: PlanConfigTopPlan, plans: Iterable<PlanConfigTopPlan>): void {
  // Java: `plan.config instanceof Point2[] ps` (empty arrays pass).
  if (plan.block === null) return;
  if (!Array.isArray(plan.config)) return;
  if (plan.config.length > 0 && !(plan.config[0] instanceof Point2)) return;

  const block = plan.block;

  // Java L337: setupColor(1f) — full satisfaction color.
  powerNodeSetupColor(block, 1);
  for (const point of plan.config as Point2[]) {
    // Java planFinder (L330-332): another plan covering (fx, fy) with a
    // power block — plan bounds x-(size-1)/2 .. x+size/2 (int division).
    const fx = plan.x + point.x;
    const fy = plan.y + point.y;

    let otherReq: PlanConfigTopPlan | null = null;
    for (const p of plans) {
      if (p.block === null || p === plan) continue;
      if (fx >= p.x - Math.trunc((p.block.size - 1) / 2) && fy >= p.y - Math.trunc((p.block.size - 1) / 2) &&
        fx <= p.x + Math.trunc(p.block.size / 2) && fy <= p.y + Math.trunc(p.block.size / 2) &&
        p.block.hasPower) {
        otherReq = p;
        break;
      }
    }

    if (otherReq === null || otherReq.block === null) continue;

    // Java L347: drawLaser(plan.drawx(), plan.drawy(), otherReq.drawx(),
    // otherReq.drawy(), size, otherReq.block.size, false) — light=false.
    powerNodeDrawLaserAt(block,
      plan.x * tilesize + block.offset, plan.y * tilesize + block.offset,
      otherReq.x * tilesize + otherReq.block.offset, otherReq.y * tilesize + otherReq.block.offset,
      block.size, otherReq.block.size, false);
  }
  Draw.color();
}

// ===========================================================================
// BeamNode (erekir) — line-of-sight power conduction
// ===========================================================================

export class BeamNodeBuild extends BehaviorBuild {
  links: (Building | null)[] = [null, null, null, null];
  dests: ({ x: number; y: number } | null)[] = [null, null, null, null];
  lastChange = -2;

  get range(): number {
    return st<BeamNodeStats>(this.block).range ?? 5;
  }

  updateTile(): void {
    if (this.lastChange !== world.tileChanges) {
      this.lastChange = world.tileChanges;
      this.updateDirections();
    }
  }

  pickedUp(): void {
    this.links.fill(null);
    this.dests.fill(null);
  }

  updateDirections(): void {
    for (let i = 0; i < 4; i++) {
      const prev = this.links[i];
      const dir = Geometry.d4[i];
      this.links[i] = null;
      this.dests[i] = null;
      const offset = Math.trunc(this.block.size / 2);
      // find first block with power in range
      for (let j = 1 + offset; j <= this.range + offset; j++) {
        const other = world.build(this.tile!.x + j * dir.x, this.tile!.y + j * dir.y);

        // hit insulated wall
        if (other !== null && other.isInsulated()) break;

        // power nodes do NOT play nice with beam nodes; skip them
        if (other !== null && other.block!.hasPower && other.block!.connectedPower && other.team === this.team && !isPowerNodeBlock(other.block!)) {
          this.links[i] = other;
          this.dests[i] = { x: this.tile!.x + j * dir.x, y: this.tile!.y + j * dir.y };
          break;
        }
      }

      const next = this.links[i];

      if (next !== prev) {
        // unlinked, disconnect and reflow
        if (prev !== null && prev.isAdded() && prev.power !== null) {
          const idx = prev.power.links.indexOf(this.pos());
          if (idx !== -1) prev.power.links.splice(idx, 1);
          const ownIdx = this.power!.links.indexOf(prev.pos());
          if (ownIdx !== -1) this.power!.links.splice(ownIdx, 1);

          const newgraph = new PowerGraph();
          newgraph.reflow(this);

          if (prev.power.graph !== newgraph) {
            const og = new PowerGraph();
            og.reflow(prev);
          }
        }

        // linked to a new one, connect graphs
        if (next !== null && next.power !== null) {
          if (!this.power!.links.includes(next.pos())) this.power!.links.push(next.pos());
          if (!next.power.links.includes(this.pos())) next.power.links.push(this.pos());

          this.power!.graph.addGraph(next.power.graph);
        }
      }
    }
  }

  /** BeamNode overrides getPowerConnections to use its links. */
  getPowerConnections(out: Building[]): Building[] {
    out.length = 0;
    if (this.power === null) return out;
    for (const l of this.links) {
      if (l !== null && l.power !== null && l.team === this.team) out.push(l);
    }
    return out;
  }

  /** Java BeamNodeBuild.status (BeamNode.java L199-203). */
  status(): BlockStatus {
    if (this.power === null) return super.status();
    const balance = this.power.graph.getPowerBalance();
    if (balance > 0) return BlockStatus.active;
    if (balance < 0 && this.power.graph.getLastPowerStored() > 0) return BlockStatus.noOutput;
    return BlockStatus.noInput;
  }

  /**
   * Java BeamNode.drawLaser (L141-153) — used by placement previews
   * (Block.drawPotentialLinks → BeamNode.getNodeLinks). x1/y1 are the
   * coordinates of the node the beam is drawn FROM.
   */
  drawLaser(x1: number, y1: number, x2: number, y2: number, size1: number, size2: number): void {
    const stats = st<BeamNodeStats>(this.block);
    const sprites = beamNodeLaserSprites(this.block);
    if (sprites.laser === null || sprites.laserEnd === null) return;

    const w = stats.laserWidth ?? 0.4;
    // Java L144 (verbatim — y2 - y1, not y1 - y2).
    const dst = Math.max(Math.abs(x1 - x2), Math.abs(y2 - y1)) / tilesize;
    const sizeOff = dst * tilesize - ((size1 + size2) * tilesize) / 2;

    // don't draw lasers for adjacent blocks (Java L148 — `size` is this
    // node's own block size, not size1).
    if (dst > 1 + Math.trunc(this.block.size / 2)) {
      const point = Geometry.d4i(tileRelativeTo(x1, y1, x2, y2));
      const poff = tilesize / 2;
      Drawf.laser(sprites.laser, sprites.laserEnd,
        x1 + poff * this.block.size * point.x, y1 + poff * this.block.size * point.y,
        x1 + (poff * this.block.size + sizeOff) * point.x, y1 + (poff * this.block.size + sizeOff) * point.y,
        w);
    }
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);

    // Java BeamNodeBuild.draw (L206-233): sprite via super.draw() (above),
    // then beams at Layer.power — verbatim below.
    //
    // R9-7 POWER-LINK INVARIANT (W17-A5): drawBeamLasers() is queued
    // UNCONDITIONALLY (only the Java L210 guard); see the full history in
    // PowerNodeBuild.drawLinks() — the same rules apply here.
    if (Mathf.zero(renderer.laserOpacity) || this.team === Team.derelict) return;

    // W12-F1 R3: beams queue at Layer.power (70) for the z=80-darkness
    // ordering.
    queueZDraw(Layer.power, () => this.drawBeamLasers());
  }

  /** BeamNodeBuild.draw laser half (Java L213-233). */
  private drawBeamLasers(): void {
    const stats = st<BeamNodeStats>(this.block);
    // Java L213-214: color lerped by (lack of) satisfaction, alpha laserOpacity.
    Draw.colorLerp(stats.laserColor1 ?? Color.white, stats.laserColor2 ?? beamNodeLaserColor2,
      (1 - this.power!.graph.getSatisfaction()) * 0.86 + Mathf.absin(3, 0.1));
    Draw.alpha(renderer.laserOpacity);
    const w = (stats.laserWidth ?? 0.4) + Mathf.absin(stats.pulseScl ?? 7, stats.pulseMag ?? 0.05);

    const sprites = beamNodeLaserSprites(this.block);
    if (sprites.laser === null || sprites.laserEnd === null) {
      Draw.reset();
      return;
    }

    for (let i = 0; i < 4; i++) {
      const link = this.links[i];
      // Java L218-220 guard. links[i].wasVisible is true in Java for any
      // updated building (updateFogVisibility sets it immediately without
      // fog); this port has no fog tracking — treated as true.
      if (this.dests[i] === null || link === null) continue;

      const linkIsBeam = link instanceof BeamNodeBuild;
      const linkRange = linkIsBeam ? (st<BeamNodeStats>(link.block!).range ?? 5) : 0;
      if (!linkIsBeam ||
        (link.tileX !== this.tileX && link.tileY !== this.tileY) ||
        (link.id > this.id && this.range >= linkRange) || this.range > linkRange) {

        const dst = Math.max(Math.abs(this.dests[i]!.x - this.tile!.x), Math.abs(this.dests[i]!.y - this.tile!.y));
        // don't draw lasers for adjacent blocks
        if (dst > 1 + Math.trunc(this.block.size / 2)) {
          const point = Geometry.d4[i];
          const poff = tilesize / 2;
          // Java L227: from this node's edge to half a tile before the dest
          // tile center (dests[i].worldx()/worldy() = tile * tilesize).
          Drawf.laser(sprites.laser, sprites.laserEnd,
            this.x + poff * this.block.size * point.x, this.y + poff * this.block.size * point.y,
            this.dests[i]!.x * tilesize - poff * point.x, this.dests[i]!.y * tilesize - poff * point.y,
            w);
        }
      }
    }

    Draw.reset();
  }
}

// ===========================================================================
// Battery
// ===========================================================================

/** Java Battery.java L16 emptyLightColor (f8c266) / L17 fullLightColor (fb9567). */
const BATTERY_EMPTY_LIGHT = new Color().setHex('f8c266');
const BATTERY_FULL_LIGHT = new Color().setHex('fb9567');

export class BatteryBuild extends BehaviorBuild {
  warmupValue(): number {
    return this.power!.status;
  }

  /** Java BatteryBuild.status (Battery.java L99-103): empty → noInput, full
   *  → active, partially charged → noOutput (not the generic blink). */
  status(): BlockStatus {
    if (this.power === null) return super.status();
    if (Mathf.equal(this.power.status, 0, 0.001)) return BlockStatus.noInput;
    if (Mathf.equal(this.power.status, 1, 0.001)) return BlockStatus.active;
    return BlockStatus.noOutput;
  }

  overwrote(previous: Building[]): void {
    for (const other of previous) {
      if (other.power !== null && other.block!.consPower !== null && other.block!.consPower.buffered) {
        const amount = other.block!.consPower.capacity * other.power.status;
        this.power!.status = Mathf.clamp(this.power!.status + amount / this.block.consPower!.capacity, 0, 1);
      }
    }
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);

    // Java DrawPower.draw (DrawPower.java L37-50; Battery.checkDrawDefault
    // L39-46 wires empty f8c266 / full fb9567): the '-power' overlay is drawn
    // UNCONDITIONALLY, lerped empty→full by power.status (no 0.01 gate — the
    // old '-lights' + #fefd7f variant never drew: vanilla has no -lights
    // region; W20-B2). Fill.square fallback when the region is missing.
    const powerRegion = findRegion(`${this.block.name}-power`);
    Draw.colorLerp(BATTERY_EMPTY_LIGHT, BATTERY_FULL_LIGHT, this.power!.status);
    if (powerRegion !== null) {
      Draw.rect(powerRegion, this.x, this.y);
    } else {
      Fill.square(this.x, this.y, ((tilesize * this.block.size) / 2 - 1) * Draw.xscl);
    }
    Draw.color();

    // Java DrawRegion("-top") (Battery.checkDrawDefault L44).
    const top = findRegion(`${this.block.name}-top`);
    if (top !== null) Draw.rect(top, this.x, this.y);
  }
}

// ===========================================================================
// PowerGenerator base
// ===========================================================================

export class GeneratorBuild extends BehaviorBuild {
  generateTime = 0;
  /** The efficiency of the producer. 1.0 = 100%. */
  productionEfficiency = 0;

  get powerProduction(): number {
    return st<PowerGeneratorStats>(this.block).powerProduction ?? 0;
  }

  warmupValue(): number {
    return this.enabled ? this.productionEfficiency : 0;
  }

  getPowerProduction(): number {
    return this.enabled ? this.powerProduction * this.productionEfficiency : 0;
  }

  ambientVolume(): number {
    return Mathf.clamp(this.productionEfficiency);
  }

  version(): number {
    return 1;
  }

  write(write: Writes): void {
    write.f(this.productionEfficiency);
    write.f(this.generateTime);
  }

  read(read: Reads, revision: number): void {
    this.productionEfficiency = read.f();
    // Java GeneratorBuild.read: generateTime only exists since revision 1.
    if (revision >= 1) {
      this.generateTime = read.f();
    }
  }
}

// ===========================================================================
// ConsumeGenerator (combustion/steam/rtg/chemical/pyrolysis/differential)
// ===========================================================================

export class ConsumeGeneratorBuild extends GeneratorBuild {
  /** Java field `warmup` (renamed: Building.warmup() is a method in the port). */
  warmupv = 0;
  totalTime = 0;
  efficiencyMultiplier = 1;
  /** Java ConsumeGeneratorBuild.itemDurationMultiplier (per-fuel burn length). */
  itemDurationMultiplier = 1;

  get itemDuration(): number {
    return st<ConsumeGeneratorStats>(this.block).itemDuration ?? 120;
  }

  /** Java ConsumeGeneratorBuild.warmup() override. */
  warmup(): number {
    return this.warmupv;
  }

  /** Java ConsumeGeneratorBuild.updateEfficiencyMultiplier — replaces the base
   * method entirely (efficiencyScale is not applied for consume generators):
   * keep the last fuel's efficiency multiplier while it is still burning. */
  updateEfficiencyMultiplier(): void {
    const filterItem = filterItemOf(this.block);
    const filterLiquid = filterLiquidOf(this.block);
    if (filterItem !== null) {
      const m = (filterItem as unknown as Consume).efficiencyMultiplier(this);
      if (m > 0) this.efficiencyMultiplier = m;
    } else if (filterLiquid !== null) {
      const m = filterLiquid.efficiencyMultiplier(this);
      if (m > 0) this.efficiencyMultiplier = m;
    }
  }

  updateTile(): void {
    const stats = st<ConsumeGeneratorStats>(this.block);
    const valid = this.efficiency > 0;

    this.warmupv = lerpDelta(this.warmupv, valid ? 1 : 0, stats.warmupSpeed ?? 0.05);

    this.productionEfficiency = this.efficiency * this.efficiencyMultiplier;
    this.totalTime += this.warmupv * Time.delta;

    // Java L120 (W20-B2): Mathf.chanceDelta(effectChance) with the class
    // default 0.01 — exact clamp semantics instead of the ad-hoc form.
    if (valid && chanceDelta(stats.effectChance ?? 0.01)) {
      runEffect(stats.generateEffect, this.x + randomRange(stats.generateEffectRange ?? 3), this.y + randomRange(stats.generateEffectRange ?? 3));
    }

    // make sure the multiplier doesn't change when there is nothing to consume while it's still running
    const filterItem = filterItemOf(this.block);
    const consumed = filterItem !== null && filterItem.getConsumed !== undefined ? filterItem.getConsumed(this) : null;
    if (filterItem !== null && valid && stats.itemDurationMultipliers != null && stats.itemDurationMultipliers.size > 0 && consumed !== null) {
      this.itemDurationMultiplier = stats.itemDurationMultipliers.get(consumed) ?? 1;
    }

    // take in items periodically
    if (this.block.hasItems && valid && this.generateTime <= 0) {
      this.consume();
      runEffect(stats.consumeEffect, this.x + randomRange(stats.generateEffectRange ?? 3), this.y + randomRange(stats.generateEffectRange ?? 3));
      this.generateTime = 1;
    }

    if (stats.outputLiquid != null) {
      const added = Math.min(
        this.productionEfficiency * this.delta() * stats.outputLiquid.amount,
        this.block.liquidCapacity - this.liquids!.get(stats.outputLiquid.liquid)
      );
      this.liquids!.add(stats.outputLiquid.liquid, added);
      this.dumpLiquid(stats.outputLiquid.liquid);

      if (stats.explodeOnFull === true && this.liquids!.get(stats.outputLiquid.liquid) >= this.block.liquidCapacity - 0.01) {
        this.kill();
        // Java ConsumeGenerator L143: Events.fire(new GeneratorPressureExplodeEvent(this)).
        Events.fire(new GeneratorPressureExplodeEvent(this));
      }
    }

    // generation time always goes down, but only at the end so
    // consumeTriggerValid doesn't assume fake items
    this.generateTime -= this.delta() / (this.itemDuration * this.itemDurationMultiplier);
    if (this.generateTime < 0) this.generateTime = 0;
  }

  consumeTriggerValid(): boolean {
    return this.generateTime > 0;
  }

  override totalProgress(): number {
    // Java ConsumeGeneratorBuild.totalProgress (L162-164).
    return this.totalTime;
  }

  // Java ConsumeGeneratorBuild does not override write/read: only the two
  // PowerGeneratorBuild floats (productionEfficiency, generateTime) persist.
  // warmup is runtime-only.
}

// ===========================================================================
// ThermalGenerator
// ===========================================================================

export class ThermalGeneratorBuild extends GeneratorBuild {
  sum = 0;

  updateTile(): void {
    const stats = st<ThermalGeneratorStats>(this.block);
    // Java ThermalGenerator.java L79: productionEfficiency = sum + attribute.env()
    // — env() is the map-rules environmental attribute value (Attribute.java
    // env() → state.rules.attributes.get(attribute)). W20-B2: the env term
    // was missing (thermal generators on maps with environmental heat
    // attributes produced nothing).
    this.productionEfficiency = this.sum + state.rules.attributes.get(stats.attribute ?? 'heat');

    // Java L81: Mathf.chanceDelta(effectChance) (class default 0.05).
    if (this.productionEfficiency > 0.1 && chanceDelta(stats.effectChance ?? 0.05)) {
      runEffect(stats.generateEffect, this.x + randomRange(3), this.y + randomRange(3));
    }

    if (stats.outputLiquid != null) {
      const added = Math.min(
        this.productionEfficiency * this.delta() * stats.outputLiquid.amount,
        this.block.liquidCapacity - this.liquids!.get(stats.outputLiquid.liquid)
      );
      this.liquids!.add(stats.outputLiquid.liquid, added);
      this.dumpLiquid(stats.outputLiquid.liquid);
    }
  }

  override totalProgress(): number {
    // Java ThermalGeneratorBuild.totalProgress (L99-101): 0 unless enabled
    // and on a hot tile.
    return this.enabled && this.sum > 0 ? super.totalProgress() : 0;
  }

  afterPickedUp(): void {
    super.afterPickedUp();
    this.sum = 0;
  }

  onProximityAdded(): void {
    super.onProximityAdded();
    const stats = st<ThermalGeneratorStats>(this.block);
    if (stats.attribute != null) {
      this.sum = this.block.sumAttribute(stats.attribute, this.tile!.x, this.tile!.y);
    }
  }
}

// ===========================================================================
// SolarGenerator + PowerSource
// ===========================================================================

export class SolarGeneratorBuild extends GeneratorBuild {
  updateTile(): void {
    // Java: solarMultiplier * maxZero(light.env() + (lighting ? 1 - ambientLight.a : 1))
    this.productionEfficiency = this.enabled
      ? state.rules.solarMultiplier * Math.max(0, state.rules.attributes.get('light') + (state.rules.lighting ? 1 - state.rules.ambientLight.a : 1))
      : 0;
  }
}

/**
 * PowerSource — produces unconditionally.
 *
 * W17-A8 (net world-load fix): Java PowerSourceBuild extends PowerNodeBuild
 * (world/blocks/sandbox/PowerSource.java L15-27), NOT GeneratorBuild. The old
 * GeneratorBuild modeling added read()/write() of two floats
 * (productionEfficiency/generateTime) that vanilla never writes for this block
 * — every save/net stream containing a power-source desynced (the multiplayer
 * world load threw "Out of bounds access" at the first power-source chunk).
 * Wire format now matches Java exactly: base Building IO + PowerModule links.
 */
export class PowerSourceBuild extends PowerNodeBuild {
  /** Java PowerSourceBuild.onProximityUpdate (L20-25). */
  onProximityUpdate(): void {
    super.onProximityUpdate();
    if (!this.allowUpdate()) {
      this.enabled = false;
    }
  }

  /** Java PowerSourceBuild.getPowerProduction (L27-30): unconditional while enabled. */
  getPowerProduction(): number {
    return this.enabled ? (st<PowerGeneratorStats>(this.block).powerProduction ?? 10000) : 0;
  }
}

// ===========================================================================
// NuclearReactor (thorium-reactor)
// ===========================================================================

/** Java NuclearReactor.java L27 coolColor (transparent white). */
const NUCLEAR_COOL_COLOR = new Color(1, 1, 1, 0);
/** Java NuclearReactor.java L28 hotColor (ff9575a3). */
const NUCLEAR_HOT_COLOR = new Color().setHex('ff9575a3');

export class NuclearReactorBuild extends GeneratorBuild {
  /** Java field `heat` (renamed: the HeatBlock method heat() takes the name —
   *  same convention as heat.ts HeatConductorBuild.heatv). */
  heatv = 0;
  /** Java NuclearReactorBuild.heatProgress (L91) — the smoothed HeatBlock
   *  output (heat() returns this, NOT the raw heat; W20-B2). */
  heatProgress = 0;
  /** Java NuclearReactorBuild.flash (L92) — overheat light strobe clock. */
  flash = 0;

  get fuelItem(): Item | null {
    const f = st<NuclearReactorStats>(this.block).fuelItem ?? null;
    if (f === null) return null;
    return typeof f !== 'string' ? f : content.getByName<Item>(ContentType.item, f);
  }

  updateTile(): void {
    const stats = st<NuclearReactorStats>(this.block);
    const fuelItem = this.fuelItem;
    if (fuelItem === null) return;

    const fuel = this.items!.get(fuelItem);
    const fullness = fuel / this.block.itemCapacity;
    this.productionEfficiency = fullness;

    if (fuel > 0 && this.enabled) {
      this.heatv += fullness * (stats.heating ?? 0.001) * Math.min(this.delta(), 4);

      if (this.timer(Timers.fuel, (stats.itemDuration ?? 120) / this.timeScaleValue())) {
        this.consume();
      }
    } else {
      this.productionEfficiency = 0;
      // Java NuclearReactor.java L109: heat - Time.delta / ambientCooldownTime
      // (field L38 default 60f*20f = 1200). W20-B2: the old hardcoded /30
      // cooled the reactor 40× faster than vanilla once its fuel ran out.
      this.heatv = Math.max(0, this.heatv - Time.delta / (stats.ambientCooldownTime ?? 1200));
    }

    if (this.heatv > 0) {
      const maxUsed = Math.min(this.liquids!.currentAmount(), this.heatv / (stats.coolantPower ?? 0.15));
      this.heatv -= maxUsed * (stats.coolantPower ?? 0.15);
      this.liquids!.remove(this.liquids!.current(), maxUsed);
    }

    // Java L118-124: reactor smoke once heat passes smokeThreshold (0.3),
    // chance smoke/20 per tick (smoke ranges 1..2).
    const smokeThreshold = stats.smokeThreshold ?? 0.3;
    if (this.heatv > smokeThreshold) {
      const smoke = 1.0 + (this.heatv - smokeThreshold) / (1 - smokeThreshold);
      if (chanceDelta(smoke / 20)) {
        runEffect('reactorsmoke',
          this.x + randomRange((this.block.size * tilesize) / 2),
          this.y + randomRange((this.block.size * tilesize) / 2));
      }
    }

    this.heatv = Mathf.clamp(this.heatv);

    // Java L127: HeatBlock output smoothing (heatOutput 15 × heat, rate 1).
    const heatOutput = stats.heatOutput ?? 15;
    this.heatProgress = heatOutput > 0
      ? approachDelta(this.heatProgress, this.heatv * heatOutput * (this.enabled ? 1 : 0), (stats.heatWarmupRate ?? 1) * this.delta())
      : 0;

    if (this.heatv >= 0.999) {
      Events.fireTrigger(Trigger.thoriumReactorOverheat);
      this.kill();
    }
  }

  // Java L136-143: NuclearReactorBuild implements HeatBlock — heat() returns
  // the SMOOTHED heatProgress (structural typing: heat.ts calculateHeat picks
  // this up via its method-shaped duck check, no import needed).
  heat(): number {
    return this.heatProgress;
  }

  heatFrac(): number {
    return this.heatProgress / (st<NuclearReactorStats>(this.block).heatOutput ?? 15);
  }

  override sense(sensor: LAccessE): number {
    // Java L146-149: logic @heat reads the RAW heat.
    if (sensor === LAccess.heat) return this.heatv;
    return super.sense(sensor);
  }

  // ---- Java PowerGenerator.GeneratorBuild L108-142 (reactor explosion) ----

  shouldExplode(): boolean {
    // Java NuclearReactor L151-154: base gate (warmup >= explosionMinWarmup,
    // 0 here) + (≥5 fuel left || heat ≥ 0.5).
    return this.warmup() >= 0 && ((this.fuelItem !== null && this.items!.get(this.fuelItem) >= 5) || this.heatv >= 0.5);
  }

  createExplosion(): void {
    // Java PowerGenerator L121-142 + NuclearReactor ctor L64-71.
    if (!this.shouldExplode()) return;
    const stats = st<NuclearReactorStats>(this.block);

    // Java ctor L68: explosionDamage = 1250 * 4 (blocks-def still carries the
    // PowerGenerator base 0 — A4 handover; the Java ctor value applies here).
    const damage = (stats.explosionDamage ?? 0) > 0 ? stats.explosionDamage! : 1250 * 4;
    if (damage > 0) {
      // Java L124: Damage.damage(x, y, radius, damage) — no team, hits everyone.
      Damage.damage(null, this.x, this.y, (stats.explosionRadius ?? 19) * tilesize, damage);
    }

    runEffect(stats.explodeEffect ?? 'reactorExplosion', this.x, this.y);
    playSound(stats.explodeSound ?? 'explosionReactor', this.x, this.y);

    const shake = stats.explosionShake ?? 6;
    if (shake > 0) {
      Effect.shake(shake, stats.explosionShakeDuration ?? 16, this.x, this.y);
    }
    // Java L130-136: explosionPuddleLiquid is null for NuclearReactor — none.
  }

  override onDestroyed(): void {
    // Java PowerGenerator L109-115 — kill() routes here; the old inline
    // blastExplosion/bigExplosion effect pair (wrong names, no damage, no
    // shake) is replaced by the real explosion (W20-B2).
    super.onDestroyed();
    if (state.rules.reactorExplosions) {
      this.createExplosion();
    }
  }

  draw(): void {
    if (!canDraw()) return;
    // Java super.draw() (DrawDefault region).
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);

    const stats = st<NuclearReactorStats>(this.block);

    // Java L164-182: heat tint fill + coolant top + overheat strobe.
    Draw.colorLerp(stats.coolColor ?? NUCLEAR_COOL_COLOR, stats.hotColor ?? NUCLEAR_HOT_COLOR, this.heatv);
    Fill.rect(this.x, this.y, this.block.size * tilesize, this.block.size * tilesize);

    const cur = this.liquids!.current();
    Draw.color(cur.color);
    Draw.alpha(this.liquids!.currentAmount() / this.block.liquidCapacity);
    const top = findRegion(`${this.block.name}-top`);
    if (top !== null) Draw.rect(top, this.x, this.y);

    const flashThreshold = stats.flashThreshold ?? 0.46;
    if (this.heatv > flashThreshold) {
      this.flash += (1 + ((this.heatv - flashThreshold) / (1 - flashThreshold)) * 5.4) * Time.delta;
      Draw.colorLerp(Color.red, Color.yellow, Mathf.absin(this.flash, 9, 1));
      Draw.alpha(0.3);
      const lights = findRegion(`${this.block.name}-lights`);
      if (lights !== null) Draw.rect(lights, this.x, this.y);
    }

    Draw.reset();
  }

  write(write: Writes): void {
    super.write(write);
    write.f(this.heatv);
  }

  read(read: Reads, revision: number): void {
    super.read(read, revision);
    this.heatv = read.f();
  }
}
