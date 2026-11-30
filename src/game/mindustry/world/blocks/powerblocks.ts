/**
 * powerblocks.ts — behavior classes for power blocks (W3-N).
 * Java sources:
 *   world/blocks/power/{PowerNode,LongPowerNode,BeamNode,Battery,PowerGenerator,
 *   ConsumeGenerator,ThermalGenerator,SolarGenerator,NuclearReactor,
 *   PowerSource,PowerVoid}.java
 *
 * Notes:
 * - PowerNode behavior (laser links + auto-linking + config) is fully ported;
 *   laser drawing issues Lines calls through the bridge (no-op headless).
 * - BeamNode (erekir) re-implements getPowerConnections/updateDirections 1:1.
 * - NuclearReactor keeps the heat/coolant model; explosion visuals are
 *   delegated to the effect/sound hooks.
 * - PowerNode "instanceof" checks are name-based: apply.ts registers the
 *   node block names via registerPowerNodeNames().
 */
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Reads, Writes } from '@/game/arc/util/io';
import { Draw, Lines } from '@/game/arc/graphics/batch';
import { content, ContentType } from '@/game/mindustry/core/content';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { Building } from '../building';
import type { Block, Consume } from '../block';
import { PowerGraph } from '../power';
import { Geometry, Point2 } from '../tile';
import { world } from '../world';
import type { Item, Liquid } from '../../type/types';
import {
  BehaviorBuild,
  Timers,
  canDraw,
  randomRange,
  findRegion,
  lerpDelta,
  playSound,
  runEffect,
  st,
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
}

export interface BeamNodeStats {
  range?: number;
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

/** NuclearReactor.java fields. */
export interface NuclearReactorStats {
  powerProduction?: number;
  heating?: number;
  coolantPower?: number;
  itemDuration?: number;
  fuelItem?: Item | string;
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

/** circle-rect overlap (arc Intersector.overlaps(Circle, Rect)). */
function circleOverlapsRect(cx: number, cy: number, r: number, rx: number, ry: number, rw: number, rh: number): boolean {
  const closestX = Mathf.clamp(cx, rx, rx + rw);
  const closestY = Mathf.clamp(cy, ry, ry + rh);
  const dx = cx - closestX;
  const dy = cy - closestY;
  return dx * dx + dy * dy <= r * r;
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

  /** PowerNode.getPotentialLinks (buildingTree replaced by world.builds scan).
   *
   * NOTE(world.ts gap, worked around here): `world.builds()` is a cache that
   * is only invalidated from Building.add()/remove() — blocks with
   * update=false (battery, power node itself) are never "added", so placing
   * them does NOT invalidate a previously-cached (possibly empty) list, and a
   * node placed after them would see zero candidates. Java's team buildingTree
   * is always current; invalidate the stand-in cache before scanning so
   * autolink behaves 1:1. */
  getPotentialLinks(others: (build: Building) => void): void {
    if (!this.autolink) return;

    world.invalidateBuildCache();

    const tempBuilds: Building[] = [];
    const graphs = new Set<PowerGraph>();

    // add conducting graphs to prevent double link
    for (const p of this.block.getEdges()) {
      const other = world.build(this.tile!.x + p.x, this.tile!.y + p.y);
      if (other !== null && other.team === this.team && other.power !== null) {
        graphs.add(other.power.graph);
      }
    }
    if (this.power !== null) {
      graphs.add(this.power.graph);
    }

    const valid = (other: Building): boolean =>
      other != null &&
      other.tile !== this.tile &&
      other.block!.connectedPower &&
      other.power !== null &&
      (other.block!.outputsPower || other.block!.consumesPower || isPowerNodeBlock(other.block!)) &&
      this.overlaps(other, this.laserRange * tilesize) &&
      other.team === this.team &&
      !graphs.has(other.power.graph) &&
      !this.insulatedFrom(other) &&
      !(other instanceof PowerNodeBuild && other.power!.links.length >= (st<PowerNodeStats>(other.block!).maxNodes ?? 3)) &&
      !this.isAdjacent(other);

    for (const build of world.builds()) {
      if (build !== this && valid(build) && !tempBuilds.includes(build)) {
        tempBuilds.push(build);
      }
    }

    tempBuilds.sort((a, b) => {
      const type = -Number(isPowerNodeBlock(a.block!)) + Number(isPowerNodeBlock(b.block!));
      if (type !== 0) return type;
      return a.dst2(this.x, this.y) - b.dst2(this.x, this.y);
    });

    let returned = 0;
    for (const t of tempBuilds) {
      // Java: tempBuilds.each(valid, ...) — the graph set grows as links are
      // made, so a second building already in a linked graph is not linked twice.
      if (graphs.has(t.power!.graph)) continue;
      if (returned++ < this.maxNodes) {
        graphs.add(t.power!.graph);
        others(t);
      }
    }
  }

  /** do not link to adjacent buildings (they conduct through proximity anyway). */
  protected isAdjacent(other: Building): boolean {
    for (const p of this.block.getEdges()) {
      const t = world.tile(this.tile!.x + p.x, this.tile!.y + p.y);
      if (t !== null && t.build === other) return true;
    }
    return false;
  }

  linkValid(other: Building | null, checkMaxNodes = true): boolean {
    if (this === other || other === null || !other.block!.hasPower || !other.block!.connectedPower || this.team !== other.team) return false;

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

  /** PowerNode.insulated — bresenham raycast for insulated buildings between nodes. */
  insulatedFrom(other: Building): boolean {
    let x1 = this.tileX, y1 = this.tileY, x2 = other.tileX, y2 = other.tileY;
    x1 += (Math.sign(x2 - x1) * (this.block.size - 1)) / 2;
    y1 += (Math.sign(y2 - y1) * (this.block.size - 1)) / 2;
    x2 -= (Math.sign(x2 - x1) * (other.block!.size - 1)) / 2;
    y2 -= (Math.sign(y2 - y1) * (other.block!.size - 1)) / 2;

    const dx = Math.abs(x2 - x1), dy = Math.abs(y2 - y1);
    const sx = x2 > x1 ? 1 : -1, sy = y2 > y1 ? 1 : -1;
    let err = dx - dy;
    let x = x1, y = y1;

    while (x !== x2 || y !== y2) {
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x += sx; }
      if (e2 < dx) { err += dx; y += sy; }
      if (x === x2 && y === y2) break;
      const b = world.build(x, y);
      if (b !== null && b.isInsulated()) return true;
    }
    return false;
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

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);

    // draw lasers
    Lines.stroke(1);
    for (let i = 0; i < this.power!.links.length; i++) {
      const link = world.build(this.power!.links[i]);

      if (!this.linkValid(link)) continue;
      if (link instanceof PowerNodeBuild && link.id >= this.id) continue;

      Lines.line(this.x, this.y, link!.x, link!.y);
    }
    Draw.color();
  }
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

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    Lines.stroke(0.4);
    for (let i = 0; i < 4; i++) {
      if (this.dests[i] !== null && this.links[i] !== null) {
        const dst = Math.max(Math.abs(this.dests[i]!.x - this.tile!.x), Math.abs(this.dests[i]!.y - this.tile!.y));
        if (dst > 1 + Math.trunc(this.block.size / 2)) {
          Lines.line(this.x, this.y, this.dests[i]!.x * tilesize + tilesize / 2, this.dests[i]!.y * tilesize + tilesize / 2);
        }
      }
    }
    Draw.color();
  }
}

// ===========================================================================
// Battery
// ===========================================================================

export class BatteryBuild extends BehaviorBuild {
  warmupValue(): number {
    return this.power!.status;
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
    if (this.power!.status > 0.01) {
      const lights = findRegion(`${this.block.name}-lights`);
      if (lights !== null) {
        Draw.color('#fefd7f');
        Draw.rect(lights, this.x, this.y);
        Draw.color();
      }
    }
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

    if (valid && (stats.effectChance ?? 0) > 0 && Math.random() < (stats.effectChance ?? 0) * Time.delta) {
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
    this.productionEfficiency = this.sum;

    if (this.productionEfficiency > 0.1 && Math.random() < Math.min(stats.effectChance ?? 0.06, 1) * Time.delta) {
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

/** PowerSource — produces unconditionally. */
export class PowerSourceBuild extends GeneratorBuild {
  updateTile(): void {
    this.productionEfficiency = 1;
  }
}

// ===========================================================================
// NuclearReactor (thorium-reactor)
// ===========================================================================

export class NuclearReactorBuild extends GeneratorBuild {
  heat = 0;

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
      this.heat += fullness * (stats.heating ?? 0.001) * Math.min(this.delta(), 4);

      if (this.timer(Timers.fuel, (stats.itemDuration ?? 120) / this.timeScaleValue())) {
        this.consume();
      }
    } else {
      this.productionEfficiency = 0;
      this.heat = Math.max(0, this.heat - Time.delta / 30);
    }

    if (this.heat > 0) {
      const maxUsed = Math.min(this.liquids!.currentAmount(), this.heat / (stats.coolantPower ?? 0.15));
      this.heat -= maxUsed * (stats.coolantPower ?? 0.15);
      this.liquids!.remove(this.liquids!.current(), maxUsed);
    }

    this.heat = Mathf.clamp(this.heat);

    if (this.heat >= 0.999) {
      runEffect('blastExplosion', this.x, this.y);
      playSound('bigExplosion', this.x, this.y);
      this.kill();
    }
  }

  write(write: Writes): void {
    super.write(write);
    write.f(this.heat);
  }

  read(read: Reads, revision: number): void {
    super.read(read, revision);
    this.heat = read.f();
  }
}
