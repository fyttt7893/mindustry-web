/**
 * heat.ts — Erekir heat economy behaviors (W10-B1, gap G5).
 *
 * Java sources (Mindustry v159.7 @ c9686eb5):
 *   world/blocks/heat/HeatBlock.java         — producer interface (heat/heatFrac)
 *   world/blocks/heat/HeatConsumer.java      — consumer interface (sideHeat/heatRequirement)
 *   world/blocks/heat/HeatConductor.java     — conductor build (graph propagation)
 *   world/blocks/heat/HeatProducer.java      — crafter + heat output
 *   world/blocks/production/HeatCrafter.java — crafter + heat input
 *   world/blocks/power/VariableReactor.java  — flux reactor (heat → power + instability)
 *   world/blocks/power/HeaterGenerator.java  — neoplasia reactor (generator + heat output)
 *   world/blocks/power/PowerGenerator.java   — GeneratorBuild reactor explosion (L109-142)
 *   world/blocks/defense/turrets/Turret.java — turret heat requirement (L53-55, L295-296,
 *                                               L538-540, L619-625, L669-674)
 *   entities/comp/BuildingComp.java          — calculateHeat (L412-464),
 *                                               relativeTo(Building) float variant (L536-545)
 *   world/draw/DrawHeatOutput.java           — output glow (top1/top2 + heat + glow regions)
 *   world/draw/DrawHeatInput.java            — per-side input glow
 *   world/draw/DrawHeatRegion.java           — heat fraction glow region
 *   content/Blocks.java                      — per-block heat configs
 *     (heat producers L1427-1527 + 1687-1699 + 6749-6754, HeatCrafters L1398-1685,
 *      flux-reactor L2763-2797, neoplasia-reactor L2799-2861, turret heat L5123/L6241)
 *
 * v159.7 heat transport is BLOCK-ADJACENCY (no heat conduits/beams from the old
 * beta): heaters output from their facing side, redirectors pass heat through,
 * routers split it over 3 faces, consumers read the summed contact heat.
 *
 * Wiring: content/blocks.ts heat rows call pinHeatBuild() so the factories
 * survive the later apply.ts attach() overwrites for the 'crafter' (HeatCrafter
 * blocks) and 'power-turret' (afflict/malign) families. apply.ts is NOT edited
 * (ownership); its stale gap() console notes for these blocks should be removed
 * by an apply.ts owner (see W10-B1 report).
 */
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Reads, Writes } from '@/game/arc/util/io';
import { Draw } from '@/game/arc/graphics/batch';
import { Color } from '@/game/arc/graphics/color';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { Building } from '../building';
import type { Block } from '../block';
import { BlockStatus } from '../block';
import { HeatConductorBlock } from '../../content/blocks-def';
import { Damage } from '../../entities/damage';
import { Layer, drawZ } from '../../graphics/layer';
import { LAccess } from '../../logic/logic';
import type { LAccessE } from '../../logic/logic';
import type { Liquid } from '../../type/types';
import { world } from '../world';
import { Puddles } from '../../entities/puddles';
import { Liquids } from '../../content/liquids';
import {
  approachDelta,
  canDraw,
  chanceDelta,
  findRegion,
  lerpDelta,
  playSound,
  runEffect,
  st,
  BehaviorBuild,
} from './behavior-bridge';
import { GenericCrafterBuild } from './production';
import { ConsumeGeneratorBuild, GeneratorBuild } from './powerblocks';
import { PowerTurretBuild } from './turrets';

const tilesize = Vars.tilesize;

// ===========================================================================
// stat interfaces (populated by content/blocks-def.ts + content/blocks.ts rows)
// ===========================================================================

/** HeatProducer.java / HeaterGenerator.java fields. */
export interface HeatProducerStats {
  heatOutput?: number;
  warmupRate?: number;
}

/** HeatConductor.java fields. */
export interface HeatConductorStats {
  visualMaxHeat?: number;
  splitHeat?: boolean;
}

/** HeatCrafter.java fields. */
export interface HeatCrafterStats {
  heatRequirement?: number;
  overheatScale?: number;
  maxEfficiency?: number;
}

/** VariableReactor.java fields (flux-reactor). */
export interface VariableReactorStats {
  maxHeat?: number;
  unstableSpeed?: number;
  warmupSpeed?: number;
  effectChance?: number;
  explosionRadius?: number;
  explosionDamage?: number;
  explosionMinWarmup?: number;
  explodeEffect?: string;
  explodeSound?: string;
  explosionPuddles?: number;
  explosionPuddleRange?: number;
  explosionPuddleLiquid?: Liquid | null;
  explosionPuddleAmount?: number;
}

/** Turret.java heat fields (afflict / malign). */
export interface TurretHeatStats {
  heatRequirement?: number;
  maxHeatEfficiency?: number;
}

// ===========================================================================
// runtime interfaces (Java HeatBlock / HeatConsumer — duck-typed, see below)
// ===========================================================================

/** Java HeatBlock: any building that produces heat. */
export interface HeatBlockLike {
  /** Current heat level. */
  heat(): number;
  /** Heat as a fraction of max heat. */
  heatFrac(): number;
}

/** Java HeatConsumer: any building that consumes adjacent heat. */
export interface HeatConsumerLike {
  sideHeat(): number[];
  heatRequirement(): number;
}

/** Java `build instanceof HeatBlock` — method-shaped duck check (turret `heat` is a NUMBER field, so it never matches). */
function heatProducerOf(build: Building): HeatBlockLike | null {
  const h = (build as unknown as { heat?: unknown }).heat;
  const f = (build as unknown as { heatFrac?: unknown }).heatFrac;
  if (typeof h === 'function' && typeof f === 'function') return build as unknown as HeatBlockLike;
  return null;
}

// ===========================================================================
// calculateHeat — Java BuildingComp.java L412-464 (the entire propagation model)
// ===========================================================================

/**
 * Sums the heat this building receives from adjacent HeatBlocks.
 *
 * - a non-split heater (producer or redirector) must FACE this building
 *   (`(relativeTo(heater)+2)%4 == heater.rotation`);
 * - a split heat-router must face AWAY (`relativeTo(heater) != heater.rotation`)
 *   — its facing side is the input, the other 3 are outputs;
 * - heat is distributed over the number of contact tiles: `heater.heat / size * contactPoints`;
 * - routers divide by 3 (Java L440-442);
 * - cycles are cut via `cameFrom` (Java L431, L449-454);
 * - adjacent conductors get their own heat calculated lazily, once per frame
 *   (the "massive hack", Java L456-459).
 */
export function calculateHeat(build: Building, sideHeat: number[], cameFrom: Set<number> | null): number {
  // Java: Arrays.fill(sideHeat, 0f); if(cameFrom != null) cameFrom.clear();
  sideHeat.fill(0);
  if (cameFrom !== null) cameFrom.clear();

  let heat = 0;

  for (const other of build.proximity) {
    const heater = other !== null ? heatProducerOf(other) : null;
    if (heater === null) continue;
    // Java: if(build != null && build.team == team && build instanceof HeatBlock heater)
    if (other.team !== build.team) continue;

    // Java: boolean split = build.block instanceof HeatConductor cond && cond.splitHeat;
    const split = other.block instanceof HeatConductorBlock && other.block.splitHeat;

    // Java L428: non-routers must face us, routers must face away
    if (!other.block!.rotate
      || (!split && (build.relativeTo(other) + 2) % 4 === other.rotation)
      || (split && build.relativeTo(other) !== other.rotation)) {

      const conductor = other instanceof HeatConductorBuild ? other : null;

      // Java L430-431: if there's a cycle, ignore its heat
      if (!(conductor !== null && conductor.cameFrom.has(build.id))) {
        // Java L433: x/y coordinate difference across point of contact
        const diff = Math.min(Math.abs(other.x - build.x), Math.abs(other.y - build.y)) / tilesize;
        // Java L435: number of points that this block had contact with
        const contactPoints = Math.min(
          Math.trunc(build.block!.size / 2 + other.block!.size / 2 - diff),
          Math.min(other.block!.size, build.block!.size)
        );

        // Java L438: heat is distributed across building size
        let add = (heater.heat() / other.block!.size) * contactPoints;
        if (split) {
          // Java L440-442: heat routers split heat across 3 surfaces
          add /= 3;
        }

        sideHeat[Mathf.mod(build.relativeTo(other), 4)] += add;
        heat += add;
      }

      // Java L448-454: register traversed cycles
      if (cameFrom !== null) {
        cameFrom.add(other.id);
        if (conductor !== null) {
          for (const v of conductor.cameFrom) cameFrom.add(v);
        }
      }

      // Java L456-459: "massive hack but I don't really care anymore"
      if (conductor !== null) {
        conductor.updateHeat();
      }
    }
  }
  return heat;
}

// ===========================================================================
// heat glow drawing (Java world/draw/DrawHeatOutput / DrawHeatInput / DrawHeatRegion)
// ===========================================================================

/** Java DrawHeatOutput/DrawHeatInput defaults (DrawHeatOutput.java L17-18). */
const HEAT_COLOR = new Color(1, 0.22, 0.22, 0.8);
const HEAT_PULSE = 0.3;
const HEAT_PULSE_SCL = 10;
/** Java DrawHeatOutput.glowMult (L18). */
const GLOW_MULT = 1.2;

/** arc Blending.additive (Blending.java L8): srcAlpha, one, one, oneMinusSrcAlpha. */
const GL_SRC_ALPHA = 0x0302;
const GL_ONE = 0x0001;
const GL_ONE_MINUS_SRC_ALPHA = 0x0303;

/** Java Draw.blend(Blending.additive) … Draw.blend() — no-op when headless. */
function withAdditiveBlend(run: () => void): void {
  const batch = Draw.batch;
  if (batch === null) {
    run();
    return;
  }
  batch.setBlendFunc(GL_SRC_ALPHA, GL_ONE, GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
  run();
  batch.blend();
}

/** Java heat pulse alpha: `color.a * (1 - pulse + Mathf.absin(scl, pulse))` (Mathf.absin uses Time.time). */
function pulseAlpha(color: Color): number {
  return color.a * (1 - HEAT_PULSE + Mathf.absin(Time.time, HEAT_PULSE_SCL, HEAT_PULSE));
}

/**
 * Java DrawHeatOutput.draw (DrawHeatOutput.java L31-45) for one output face.
 * `rotOffset`/`drawGlow` come from the per-block drawer config (Blocks.java).
 */
function drawHeatOutputFace(
  build: Building, heatBlock: HeatBlockLike, rotOffset: number, drawGlow: boolean
): void {
  const rotdeg = (build.rotation + rotOffset) * 90;
  // Java L33: Draw.rect(mod(rotation + rotOffset, 4) > 1 ? top2 : top1, x, y, rotdeg)
  const top = findRegion(`${build.block!.name}${Mathf.mod(build.rotation + rotOffset, 4) > 1 ? '-top2' : '-top1'}`);
  if (top !== null) Draw.rect(top, build.x, build.y, rotdeg);

  if (heatBlock.heat() > 0) {
    const name = build.block!.name;
    const x = build.x;
    const y = build.y;
    const alpha = heatBlock.heatFrac() * pulseAlpha(HEAT_COLOR);
    // Java L36-43: additive glow at Layer.blockAdditive
    drawZ(Layer.blockAdditive, () => {
      withAdditiveBlend(() => {
        Draw.color(HEAT_COLOR, alpha);
        // Java L39: if(heat.found()) Draw.rect(heat, x, y, rotdeg)
        const heatRegion = findRegion(`${name}-heat`);
        if (heatRegion !== null) Draw.rect(heatRegion, x, y, rotdeg);
        // Java L40-41: Draw.color(Draw.getColor().mul(glowMult)); if(drawGlow && glow.found()) ...
        if (drawGlow) {
          const c = Draw.getColor();
          Draw.color(c.r * GLOW_MULT, c.g * GLOW_MULT, c.b * GLOW_MULT, c.a * GLOW_MULT);
          const glowRegion = findRegion(`${name}-glow`);
          if (glowRegion !== null) Draw.rect(glowRegion, x, y);
        }
      });
      // Java L43: Draw.color()
      Draw.color();
    });
  }
}

/**
 * Java DrawHeatInput.draw (DrawHeatInput.java L33-49): one rotated `-heat`
 * overlay per side that carries heat, alpha scaled by `sideHeat[i] / heatRequirement()`.
 */
function drawHeatInputSides(build: Building, consumer: HeatConsumerLike, suffix = '-heat'): void {
  const side = consumer.sideHeat();
  const req = consumer.heatRequirement();
  const name = build.block!.name;
  const x = build.x;
  const y = build.y;
  drawZ(Layer.blockAdditive, () => {
    const region = findRegion(`${name}${suffix}`);
    if (region === null) return;
    for (let i = 0; i < 4; i++) {
      if (side[i] > 0) {
        withAdditiveBlend(() => {
          Draw.color(HEAT_COLOR, (side[i] / req) * pulseAlpha(HEAT_COLOR));
          Draw.rect(region, x, y, i * 90);
          Draw.color();
        });
      }
    }
  });
}

/**
 * Java DrawHeatRegion.draw (DrawHeatRegion.java L32-45): a single heat-fraction
 * glow region (surge-crucible "-glow"/"-vents", cyanogen "-heat-top",
 * phase-synthesizer "-vents").
 */
function drawHeatRegionGlow(
  build: Building, heat: number, heatRequirement: number, suffix: string, color: Color
): void {
  if (heat <= 0) return;
  const name = build.block!.name;
  const x = build.x;
  const y = build.y;
  const alpha = Mathf.clamp(heat / heatRequirement, 0, 1) * pulseAlpha(color);
  drawZ(Layer.blockAdditive, () => {
    const region = findRegion(`${name}${suffix}`);
    if (region === null) return;
    withAdditiveBlend(() => {
      Draw.color(color, alpha);
      Draw.rect(region, x, y);
      Draw.color();
    });
  });
}

// ===========================================================================
// HeatConductor — Java HeatConductor.java (heat-redirector/-router family)
// ===========================================================================

/** Per-block drawer config from Blocks.java L1494-1527 (DrawHeatOutput args). */
const conductorDrawers: Record<string, { outputs: { rotOffset: number; drawGlow: boolean }[]; inputSuffix: string }> = {
  // heat-redirector (Blocks.java L1501): DrawDefault, DrawHeatOutput(), DrawHeatInput("-heat")
  'heat-redirector': { outputs: [{ rotOffset: 0, drawGlow: true }], inputSuffix: '-heat' },
  // small-heat-redirector (Blocks.java L1513): same as above
  'small-heat-redirector': { outputs: [{ rotOffset: 0, drawGlow: true }], inputSuffix: '-heat' },
  // heat-router (Blocks.java L1524): DrawHeatOutput(-1,false), DrawHeatOutput(), DrawHeatOutput(1,false), DrawHeatInput("-heat")
  'heat-router': {
    outputs: [
      { rotOffset: -1, drawGlow: false },
      { rotOffset: 0, drawGlow: true },
      { rotOffset: 1, drawGlow: false },
    ],
    inputSuffix: '-heat',
  },
};

/** Java HeatConductor.HeatConductorBuild (L54-113). */
export class HeatConductorBuild extends BehaviorBuild implements HeatBlockLike, HeatConsumerLike {
  heatv = 0;
  sideHeatArr = new Array<number>(4).fill(0);
  /** Java IntSet cameFrom — cycle detection during propagation. */
  cameFrom = new Set<number>();
  lastHeatUpdate = -1;

  get stats(): HeatConductorStats {
    return st<HeatConductorStats>(this.block);
  }

  // Java L72-79: HeatConsumer interface
  sideHeat(): number[] {
    return this.sideHeatArr;
  }

  heatRequirement(): number {
    return this.stats.visualMaxHeat ?? 15;
  }

  updateTile(): void {
    // Java L82-84
    this.updateHeat();
  }

  /** Java L86-91: once per state.updateId, disabled conductors carry 0 heat. */
  updateHeat(): void {
    if (this.lastHeatUpdate === state.updateId) return;

    this.lastHeatUpdate = state.updateId;
    this.heatv = this.enabled ? calculateHeat(this, this.sideHeatArr, this.cameFrom) : 0;
  }

  // Java L100-107: HeatBlock interface (warmup() == heat())
  heat(): number {
    return this.heatv;
  }

  heatFrac(): number {
    // Java L110-112
    return this.heatv / (this.stats.visualMaxHeat ?? 15) / (this.stats.splitHeat === true ? 3 : 1);
  }

  override warmup(): number {
    // Java L100-102
    return this.heatv;
  }

  override sense(sensor: LAccessE): number {
    // Java L93-97
    if (sensor === LAccess.heat) return this.heatv;
    return super.sense(sensor);
  }

  draw(): void {
    if (!canDraw()) return;
    // DrawDefault (HeatConductor.rotateDraw = false → unrotated base region)
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);

    const cfg = conductorDrawers[this.block.name] ?? { outputs: [{ rotOffset: 0, drawGlow: true }], inputSuffix: '-heat' };
    for (const out of cfg.outputs) {
      drawHeatOutputFace(this, this, out.rotOffset, out.drawGlow);
    }
    drawHeatInputSides(this, this, cfg.inputSuffix);
  }
}

// ===========================================================================
// HeatProducer — Java HeatProducer.java (oxidation-chamber, electric-heater,
// slag-heater, phase-heater, heat-reactor, heat-source)
// ===========================================================================

/** Java HeatProducer.HeatProducerBuild (L43-81). */
export class HeatProducerBuild extends GenericCrafterBuild implements HeatBlockLike {
  heatv = 0;

  private get pstats(): HeatProducerStats {
    return st<HeatProducerStats>(this.block);
  }

  updateTile(): void {
    // Java L47-52: heat approaches target at the same speed regardless of
    // efficiency (approachDelta's extra Time.delta factor is Java behavior —
    // kept 1:1, see behavior-bridge.approachDelta).
    super.updateTile();
    this.heatv = approachDelta(
      this.heatv,
      (this.pstats.heatOutput ?? 10) * this.efficiency,
      (this.pstats.warmupRate ?? 0.15) * this.delta()
    );
  }

  heatFrac(): number {
    // Java L55-58
    return this.heatv / (this.pstats.heatOutput ?? 10);
  }

  heat(): number {
    return this.heatv;
  }

  override sense(sensor: LAccessE): number {
    // Java L65-68
    if (sensor === LAccess.heat) return this.heatv;
    return super.sense(sensor);
  }

  draw(): void {
    if (!canDraw()) return;
    // Java drawer: DrawMulti(DrawDefault, DrawHeatOutput) — rotateDraw = false
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    drawHeatOutputFace(this, this, 0, true);
  }

  write(write: Writes): void {
    // Java L71-74
    super.write(write);
    write.f(this.heatv);
  }

  read(read: Reads, revision: number): void {
    // Java L77-80
    super.read(read, revision);
    this.heatv = read.f();
  }
}

// ===========================================================================
// HeatCrafter — Java HeatCrafter.java (atmospheric-concentrator, carbide- and
// surge-crucible, cyanogen-synthesizer, phase-synthesizer)
// ===========================================================================

/** Per-block heat-drawer config from Blocks.java (DrawHeatInput + DrawHeatRegion entries). */
const crafterHeatDrawers: Record<string, { inputSuffix: string; regions: { suffix: string; color: Color }[] }> = {
  // atmospheric-concentrator (Blocks.java L1403): DrawHeatInput()
  'atmospheric-concentrator': { inputSuffix: '-heat', regions: [] },
  // carbide-crucible (Blocks.java L1543): DrawHeatInput()
  'carbide-crucible': { inputSuffix: '-heat', regions: [] },
  // surge-crucible (Blocks.java L1608-1614): DrawHeatInput(), DrawHeatRegion(){{color="ff6060ff"}},
  //   DrawHeatRegion("-vents"){{color.a=1}}
  'surge-crucible': {
    inputSuffix: '-heat',
    regions: [
      { suffix: '-glow', color: new Color(1, 0x60 / 255, 0x60 / 255, 1) },
      { suffix: '-vents', color: new Color(1, 0.22, 0.22, 1) },
    ],
  },
  // cyanogen-synthesizer (Blocks.java L1637): DrawHeatInput(), DrawHeatRegion("-heat-top")
  'cyanogen-synthesizer': {
    inputSuffix: '-heat',
    regions: [{ suffix: '-heat-top', color: new Color(1, 0.22, 0.22, 0.8) }],
  },
  // phase-synthesizer (Blocks.java L1678-1680): DrawHeatInput(), DrawHeatRegion("-vents"){{color=(1,0.4,0.3,1)}}
  'phase-synthesizer': {
    inputSuffix: '-heat',
    regions: [{ suffix: '-vents', color: new Color(1, 0.4, 0.3, 1) }],
  },
};

/** Java HeatCrafter.HeatCrafterBuild (L43-86). */
export class HeatCrafterBuild extends GenericCrafterBuild implements HeatConsumerLike {
  sideHeatArr = new Array<number>(4).fill(0);
  heatv = 0;

  get cstats(): HeatCrafterStats {
    return st<HeatCrafterStats>(this.block);
  }

  updateTile(): void {
    // Java L48-53: heat is calculated BEFORE the crafter logic so
    // shouldConsume/efficiencyScale see the current frame's heat
    this.heatv = calculateHeat(this, this.sideHeatArr, null);
    super.updateTile();
  }

  shouldConsume(): boolean {
    // Java L56-58: no crafting without any heat
    return ((this.cstats.heatRequirement ?? 10) <= 0 || this.heatv > 0) && super.shouldConsume();
  }

  override status(): BlockStatus {
    // Java v160.8 HeatCrafter.java L56-59: a heat-requiring crafter with no
    // heat shows the noInput status light (W20-R7 — HeatCrafter is R7's task
    // domain; heat.ts itself is otherwise untouched).
    if ((this.cstats.heatRequirement ?? 10) > 0 && this.heatv <= 0 && this.enabled) return BlockStatus.noInput;
    return super.status();
  }

  heatRequirement(): number {
    // Java L61-63
    return this.cstats.heatRequirement ?? 10;
  }

  sideHeat(): number[] {
    // Java L66-68
    return this.sideHeatArr;
  }

  override warmupTarget(): number {
    // Java L71-73
    return Mathf.clamp(this.heatv / (this.cstats.heatRequirement ?? 10), 0, 1);
  }

  override sense(sensor: LAccessE): number {
    // Java L76-79
    if (sensor === LAccess.heat) return this.heatv;
    return super.sense(sensor);
  }

  override efficiencyScale(): number {
    // Java L82-85: overheat formula (all vanilla Erekir crafters cap at
    // maxEfficiency 1, but the full formula is kept 1:1)
    const req = this.cstats.heatRequirement ?? 10;
    const over = Math.max(this.heatv - req, 0);
    return Math.min(
      Mathf.clamp(this.heatv / req, 0, 1) + (over / req) * (this.cstats.overheatScale ?? 1),
      this.cstats.maxEfficiency ?? 4
    );
  }

  draw(): void {
    // base crafter draw (region + warmup lights approximation), then the
    // per-block heat drawer entries
    super.draw();
    if (!canDraw()) return;
    drawHeatInputSides(this, this, crafterHeatDrawers[this.block.name]?.inputSuffix ?? '-heat');
    for (const r of crafterHeatDrawers[this.block.name]?.regions ?? []) {
      drawHeatRegionGlow(this, this.heatv, this.heatRequirement(), r.suffix, r.color);
    }
  }
}

// ===========================================================================
// HeaterGenerator — Java HeaterGenerator.java (neoplasia-reactor)
// ===========================================================================

/** Java HeaterGenerator.HeaterGeneratorBuild (L45-83) + PowerGenerator.GeneratorBuild explosion. */
export class HeaterGeneratorBuild extends ConsumeGeneratorBuild implements HeatBlockLike {
  heatv = 0;

  private get hstats(): HeatProducerStats & { explodeEffect?: string; explodeSound?: string; explosionRadius?: number; explosionDamage?: number; explosionMinWarmup?: number; explosionPuddles?: number; explosionPuddleRange?: number; explosionPuddleLiquid?: Liquid | null; explosionPuddleAmount?: number } {
    return st<HeatProducerStats & { explodeEffect?: string; explodeSound?: string; explosionRadius?: number; explosionDamage?: number; explosionMinWarmup?: number; explosionPuddles?: number; explosionPuddleRange?: number; explosionPuddleLiquid?: Liquid | null; explosionPuddleAmount?: number }>(this.block);
  }

  updateTile(): void {
    // Java L48-54
    super.updateTile();
    this.heatv = approachDelta(
      this.heatv,
      (this.hstats.heatOutput ?? 10) * this.efficiency,
      (this.hstats.warmupRate ?? 0.15) * this.delta()
    );
  }

  heatFrac(): number {
    // Java L57-59
    return this.heatv / (this.hstats.heatOutput ?? 10);
  }

  heat(): number {
    return this.heatv;
  }

  override sense(sensor: LAccessE): number {
    // Java L67-70
    if (sensor === LAccess.heat) return this.heatv;
    return super.sense(sensor);
  }

  // ---- Java PowerGenerator.GeneratorBuild L109-142 (reactor explosion) ----

  shouldExplode(): boolean {
    // Java L117-119 (warmup() = ConsumeGeneratorBuild warmup)
    return this.warmup() >= (this.hstats.explosionMinWarmup ?? 0);
  }

  createExplosion(): void {
    // Java L121-142
    if (!this.shouldExplode()) return;

    if ((this.hstats.explosionDamage ?? 0) > 0) {
      // Java: Damage.damage(x, y, explosionRadius * tilesize, explosionDamage) — no team, hits everyone
      Damage.damage(null, this.x, this.y, (this.hstats.explosionRadius ?? 12) * tilesize, this.hstats.explosionDamage ?? 0);
    }

    // neoplasia-reactor explodeEffect (Blocks.java L2818): MultiEffect(bigShockwave,
    // WrapEffect(titanSmoke, neoplasm.color), neoplasmSplat) — first entry used
    runEffect(this.hstats.explodeEffect ?? 'bigShockwave', this.x, this.y);
    playSound(this.hstats.explodeSound ?? 'none', this.x, this.y);

    // Java L130-136: scatter explosionPuddleLiquid puddles (neoplasia ×80)
    // — Puddles exists since W10 (W11-F1 wired the call site).
    const liquid = this.hstats.explosionPuddleLiquid ?? null;
    if (liquid !== null) {
      const puddles = this.hstats.explosionPuddles ?? 10;
      const range = this.hstats.explosionPuddleRange ?? 16;
      for (let i = 0; i < puddles; i++) {
        const angle = Math.random() * 360;
        const len = Math.random() * range;
        const tile = world.tileWorld(this.x + Math.cos(angle * Math.PI / 180) * len, this.y + Math.sin(angle * Math.PI / 180) * len);
        Puddles.deposit(tile, liquid, this.hstats.explosionPuddleAmount ?? 100);
      }
    }
  }

  override onDestroyed(): void {
    // Java L109-115
    super.onDestroyed();
    if (state.rules.reactorExplosions) {
      this.createExplosion();
    }
  }

  draw(): void {
    if (!canDraw()) return;
    // Java drawer (Blocks.java L2834-2860): DrawRegion("-bottom"), DrawLiquidTile,
    // DrawCircles, DrawRegion("-center"), DrawCells, DrawDefault, DrawHeatOutput,
    // DrawGlowRegion — bottom/center/default + heat output ported; circles/cells
    // are DrawBlock gap V2.
    const bottom = findRegion(`${this.block.name}-bottom`);
    if (bottom !== null) Draw.rect(bottom, this.x, this.y);
    const center = findRegion(`${this.block.name}-center`);
    if (center !== null) Draw.rect(center, this.x, this.y);
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    drawHeatOutputFace(this, this, 0, true);
  }

  write(write: Writes): void {
    // Java L73-76
    super.write(write);
    write.f(this.heatv);
  }

  read(read: Reads, revision: number): void {
    // Java L79-82
    super.read(read, revision);
    this.heatv = read.f();
  }
}

// ===========================================================================
// VariableReactor — Java VariableReactor.java (flux-reactor)
// ===========================================================================

/** Java VariableReactor.java visual constants (L27-32, ctor L42-45). */
const FLUX_EFFECT_COLOR = new Color().setHex('ffdf9d');
const FLUX_FLASH_THRESHOLD = 0.01;
const FLUX_FLASH_ALPHA = 0.4;
const FLUX_FLASH_SPEED = 7;
const FLUX_FLASH_COLOR1 = new Color(1, 0, 0, 1); // Color.red
const FLUX_FLASH_COLOR2 = new Color().setHex('89e8b6');

/** Java VariableReactor.VariableReactorBuild (L74-178). */
export class VariableReactorBuild extends GeneratorBuild implements HeatConsumerLike {
  sideHeatArr = new Array<number>(4).fill(0);
  heatv = 0;
  instability = 0;
  totalProgressv = 0;
  warmupv = 0;
  flash = 0;

  private get rstats(): VariableReactorStats {
    return st<VariableReactorStats>(this.block);
  }

  updateTile(): void {
    // Java L79-94
    this.heatv = calculateHeat(this, this.sideHeatArr, null);

    this.productionEfficiency = this.efficiency;
    this.warmupv = lerpDelta(this.warmupv, this.productionEfficiency > 0 ? 1 : 0, this.rstats.warmupSpeed ?? 0.1);

    if (this.instability >= 1) {
      // Java L87-89: kill() without return — totalProgress/effect still run this frame
      this.kill();
    }

    this.totalProgressv += this.productionEfficiency * Time.delta;

    // Java L91-93: Mathf.chanceDelta(effectChance * warmup) → Fx.fluxVapor at effectColor
    if (chanceDelta((this.rstats.effectChance ?? 0.05) * this.warmupv)) {
      runEffect('fluxVapor', this.x, this.y, 0, FLUX_EFFECT_COLOR.packRgba());
    }
  }

  // ---- Java PowerGenerator.GeneratorBuild L109-142 (reactor explosion) ----

  shouldExplode(): boolean {
    // Java VariableReactor L96-99: override — hot reactor explodes on death
    return this.heatv > 0;
  }

  createExplosion(): void {
    // Java PowerGenerator L121-142
    if (!this.shouldExplode()) return;

    if ((this.rstats.explosionDamage ?? 0) > 0) {
      Damage.damage(null, this.x, this.y, (this.rstats.explosionRadius ?? 12) * tilesize, this.rstats.explosionDamage ?? 0);
    }

    // Java ctor L44: MultiEffect(Fx.bigShockwave, WrapEffect(Fx.titanSmoke, "e3ae6f"))
    runEffect(this.rstats.explodeEffect ?? 'bigShockwave', this.x, this.y);
    // Java ctor L45: Sounds.explosionReactor2
    playSound(this.rstats.explodeSound ?? 'explosionReactor2', this.x, this.y);

    // Java L130-136 + VariableReactor ctor L47-50: 70 slag puddles in a 6-tile
    // radius — the slag default is the JAVA CLASS default (blocks-def's
    // VariableReactorBlock leaves it null; one-liner cross-file patch reported).
    const liquid = this.rstats.explosionPuddleLiquid ?? Liquids.slag;
    if (liquid !== null) {
      const puddles = this.rstats.explosionPuddles ?? 10;
      const range = this.rstats.explosionPuddleRange ?? 16;
      for (let i = 0; i < puddles; i++) {
        const angle = Math.random() * 360;
        const len = Math.random() * range;
        const tile = world.tileWorld(this.x + Math.cos(angle * Math.PI / 180) * len, this.y + Math.sin(angle * Math.PI / 180) * len);
        Puddles.deposit(tile, liquid, this.rstats.explosionPuddleAmount ?? 100);
      }
    }
  }

  override onDestroyed(): void {
    // Java PowerGenerator.GeneratorBuild L109-115
    super.onDestroyed();
    if (state.rules.reactorExplosions) {
      this.createExplosion();
    }
  }

  override updateEfficiencyMultiplier(): void {
    // Java L127-143: at this stage efficiency = coolant provided fraction
    const maxHeat = this.rstats.maxHeat ?? 100;

    // target efficiency value
    const target = Mathf.clamp(this.heatv / maxHeat, 0, 1);

    // fraction of coolant provided (from what is needed)
    const efficiencyMet = Mathf.clamp(Mathf.zero(target) ? 1 : this.efficiency / target, 0, 1);
    const met = efficiencyMet >= 0.99999;

    // requirements met → instability falls at 50% speed; unmet → rises scaled by the shortfall
    this.instability = approachDelta(
      this.instability,
      met ? 0 : 1,
      met ? 0.5 : (this.rstats.unstableSpeed ?? 1 / 60 / 3) * (1 - efficiencyMet)
    );

    // scale efficiency by the heat target
    this.efficiency *= target;
  }

  sideHeat(): number[] {
    // Java L146-148
    return this.sideHeatArr;
  }

  heatRequirement(): number {
    // Java L151-153
    return this.rstats.maxHeat ?? 100;
  }

  override sense(sensor: LAccessE): number {
    // Java L156-159
    if (sensor === LAccess.heat) return this.heatv;
    return super.sense(sensor);
  }

  override totalProgress(): number {
    // Java L117-119
    return this.totalProgressv;
  }

  override warmup(): number {
    // Java L121-124
    return this.warmupv;
  }

  draw(): void {
    if (!canDraw()) return;
    // Java drawer (Blocks.java L2780-2796): DrawRegion("-bottom"), DrawLiquidTile(cyanogen),
    // DrawRegion("-mid"), DrawSoftParticles, DrawDefault, DrawHeatInput,
    // DrawGlowRegion("-ventglow") — bottom/mid/default + heat input ported;
    // liquid tile, particles and the vent glow are DrawBlock gap V2.
    const bottom = findRegion(`${this.block.name}-bottom`);
    if (bottom !== null) Draw.rect(bottom, this.x, this.y);
    const mid = findRegion(`${this.block.name}-mid`);
    if (mid !== null) Draw.rect(mid, this.x, this.y);
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    drawHeatInputSides(this, this);

    // Java VariableReactorBuild.draw L102-114: instability flash on the lights region
    if (this.instability > FLUX_FLASH_THRESHOLD) {
      const x = this.x;
      const y = this.y;
      if (!state.isPaused) {
        this.flash += (1 + ((this.instability - FLUX_FLASH_THRESHOLD) / (1 - FLUX_FLASH_THRESHOLD)) * FLUX_FLASH_SPEED) * Time.delta;
      }
      const t = (this.instability - FLUX_FLASH_THRESHOLD) / (1 - FLUX_FLASH_THRESHOLD);
      drawZ(Layer.blockAdditive, () => {
        const lights = findRegion(`${this.block.name}-lights`);
        if (lights === null) return;
        withAdditiveBlend(() => {
          Draw.colorLerp(FLUX_FLASH_COLOR1, FLUX_FLASH_COLOR2, Mathf.absin(this.flash, 8, 1));
          Draw.alpha(FLUX_FLASH_ALPHA * Mathf.clamp(t * 4, 0, 1));
          Draw.rect(lights, x, y);
        });
        Draw.color();
      });
    }
  }

  write(write: Writes): void {
    // Java L162-168
    super.write(write);
    write.f(this.heatv);
    write.f(this.instability);
    write.f(this.warmupv);
  }

  read(read: Reads, revision: number): void {
    // Java L171-177
    super.read(read, revision);
    this.heatv = read.f();
    this.instability = read.f();
    this.warmupv = read.f();
  }
}

// ===========================================================================
// Heat turret — Java Turret.java heat section (afflict, malign)
// ===========================================================================

/**
 * Java TurretBuild heat handling, split across Turret.java:
 *   L538-540 updateTile: `if(heatRequirement > 0) heatReq = calculateHeat(sideHeat);`
 *   L619-625 canConsume: no shooting without heat
 *   L669-674 updateEfficiencyMultiplier: `efficiency *= min(max(heatReq /
 *       heatRequirement, cheating() ? 1 : 0), maxHeatEfficiency)`
 * Attached to the PowerTurret afflict (heatRequirement 20, Blocks.java L5123)
 * and malign (144, L6241) — both with maxHeatEfficiency 1.
 */
export class HeatTurretBuild extends PowerTurretBuild {
  heatReq = 0;
  sideHeatArr = new Array<number>(4).fill(0);

  private get tstats(): TurretHeatStats {
    return st<TurretHeatStats>(this.block);
  }

  updateTile(): void {
    // Java L538-540 (before the rest of the turret update)
    if ((this.tstats.heatRequirement ?? -1) > 0) {
      this.heatReq = calculateHeat(this, this.sideHeatArr, null);
    }
    super.updateTile();
  }

  override canConsume(): boolean {
    // Java L619-625
    if ((this.tstats.heatRequirement ?? -1) > 0 && this.heatReq <= 0) {
      return false;
    }
    return super.canConsume();
  }

  override updateEfficiencyMultiplier(): void {
    // Java L669-674 (replaces the base method entirely)
    const req = this.tstats.heatRequirement ?? -1;
    if (req > 0) {
      this.efficiency *= Math.min(
        Math.max(this.heatReq / req, this.cheating() ? 1 : 0),
        this.tstats.maxHeatEfficiency ?? 3
      );
    }
  }
}

// ===========================================================================
// wiring — pin the heat build factories onto the content defs
// ===========================================================================

/**
 * Sets `block.buildType` in a way that survives the later `apply.ts`
 * `attach()` assignments for the families it still attaches ('crafter' for the
 * HeatCrafters, 'power-turret' for afflict/malign): a getter returns the heat
 * factory, the setter absorbs the overwrite. For blocks apply.ts does NOT
 * attach (conductors, producers, flux/neoplasia reactors — gap()d there), the
 * plain assignment below would already be enough.
 *
 * This is deliberately confined to the heat rows of content/blocks.ts (W10-B1
 * ownership); the proper long-term wiring is moving these attaches into
 * apply.ts, whose owner can replace the pin with a normal attach().
 */
export function pinHeatBuild(block: Block, factory: () => Building): void {
  block.buildType = factory;
  Object.defineProperty(block, 'buildType', {
    get: () => factory,
    set: () => { /* apply.ts attach() overwrite — heat behavior pinned */ },
    configurable: true,
    enumerable: true,
  });
}
