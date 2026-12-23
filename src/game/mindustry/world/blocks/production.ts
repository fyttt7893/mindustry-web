/**
 * production.ts — behavior classes for production/crafting blocks (W3-N).
 * Java sources:
 *   world/blocks/production/{Drill,GenericCrafter,AttributeCrafter,Pump,
 *   SolidPump,Separator,WallCrafter}.java
 *
 * This file also covers the "crafting" family (GenericCrafter + subclasses);
 * a separate crafting.ts was not needed — all crafting logic fits here.
 *
 * Stats are read through structural `*Stats` interfaces populated by the
 * content wave. Heat-based crafters (HeatCrafter, e.g. atmospheric-concentrator)
 * run with the GenericCrafterBuild behavior — heat input is treated as
 * satisfied (documented deviation; heat wave can refine).
 */
import { Mathf, Rect, Scl } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Reads, Writes } from '@/game/arc/util/io';
import { content, ContentType } from '@/game/mindustry/core/content';
import { Draw, Lines } from '@/game/arc/graphics/batch';
import { Color } from '@/game/arc/graphics/color';
import { Align, GlyphLayout } from '@/game/arc/graphics/font';
import { Core } from '@/game/core';
import { bundle } from '../../core/bundles';
import { Effect, Interp, Pal } from '../../entities/effects';
import { AttributeCrafter, BaseTurretBlock, BeamDrillBlock, BurstDrillBlock, DirectionBridgeBlock, ForceProjectorBlock, FrackerBlock, GenericDrill, ItemBridgeBlock, MendProjectorBlock, OverdriveProjectorBlock, PumpBlock, RadarBlock, RegenProjectorBlock, RepairTowerBlock, RepairTurretBlock, ShockwaveTowerBlock, SolidPumpBlock, ThermalGeneratorBlock, UnitAssemblerBlock, UnitAssemblerModuleBlock, WallCrafterBlock } from '../../content/blocks-def';
import { Vars } from '@/game/mindustry/core/vars';
import { state } from '@/game/mindustry/core/state';
import type { Team } from '@/game/mindustry/core/teams';
import { Layer, randomSeedInt } from '../../graphics/layer';
import { blockrenderer, crackRegions, maxCrackSize } from '../../graphics/blockrenderer';
import { Building } from '../building';
import type { Block } from '../block';
import { world } from '../world';
import { Geometry, Tile } from '../tile';
import { Drawf } from '../../graphics/drawf'; // W12-A3c P6: canonical dashLine
import { drawPowerBlockPlace } from './powerblocks'; // W12-A3c P1
import { DirectionBridgeBuild, lastPlacedItemBridge } from './distribution'; // W13-F1 D11 + P1 (DirectionBridge.drawPlace instanceof checks; ItemBridge lastBuild accessor — no import cycle: distribution.ts does not import production.ts)
import { assemblerDrawPlace, assemblerModuleDrawPlace } from './units'; // W27-D1R: UnitAssembler.drawPlace / UnitAssemblerModule.drawPlace (no import cycle: units.ts does not import production.ts)
import type { Item, Liquid } from '../../type/types';
import { ItemStack } from '../../type/types';
import { Attribute, BlockFlag, ConsumeItems, ConsumeLiquidBase } from '../block';
import { ConstructBuild, getConstructBlock } from './buildblock';
import {
  Timers,
  approachDelta,
  lerpDelta,
  playSound,
  randomRange,
  canDraw,
  findRegion,
  runEffect,
  st,
  BehaviorBuild,
} from './behavior-bridge';

// ===========================================================================
// stat interfaces (populated by content/blocks-def.ts)
// ===========================================================================

/** Drill.java fields. */
export interface DrillStats {
  tier?: number;
  drillTime?: number;
  hardnessDrillMultiplier?: number;
  liquidBoostIntensity?: number;
  warmupSpeed?: number;
  rotateSpeed?: number;
  drawMineItem?: boolean;
  /** Drill.drawRim (Drill.java L68, default false; blast-drill sets true). */
  drawRim?: boolean;
  /** Drill.drawSpinSprite (Drill.java L69, default true — no vanilla drill disables it). */
  drawSpinSprite?: boolean;
  /** Drill.heatColor (Drill.java L70, default ff5512). */
  heatColor?: Color;
  drillEffectChance?: number;
  /** Effect played when an item is produced (Drill.drillEffect, default 'mine'; 'mineBig'/'mineHuge'/'mineImpact' on large/impact drills). */
  drillEffect?: string;
  /** Drill FX spawn radius (Drill.drillEffectRnd, -1 = block size). */
  drillEffectRnd?: number;
  updateEffectChance?: number;
  updateEffect?: string;
  /** item the drill cannot mine (Java blockedItem — Drill.init() folds it into blockedItems). */
  blockedItem?: Item | null;
  /** items the drill cannot mine (Java blockedItems: Seq<Item>) */
  blockedItems?: Item[];
  /** per-item drill time multipliers (Java ObjectFloatMap<Item>, default 1). */
  drillMultipliers?: Map<Item, number>;
}

/** Java GenericCrafter.legacyReadWarmup — only the cultivator sets it (Blocks.java). */
const legacyReadWarmupBlocks = new Set(['cultivator']);

/** GenericCrafter.java fields. */
export interface GenericCrafterStats {
  craftTime?: number;
  outputItem?: ItemStack | null;
  outputItems?: ItemStack[] | null;
  outputLiquid?: LiquidStackDef | null;
  outputLiquids?: LiquidStackDef[] | null;
  liquidOutputDirections?: number[];
  dumpExtraLiquid?: boolean;
  ignoreLiquidFullness?: boolean;
  warmupSpeed?: number;
  /** AttributeCrafter */
  attribute?: string;
  baseEfficiency?: number;
  boostScale?: number;
  maxBoost?: number;
  minEfficiency?: number;
  displayEfficiency?: boolean;
  /** AttributeCrafter.displayScaledOutput (v160.8 AttributeCrafter.java L21) —
   *  show the yield bar. */
  displayScaledOutput?: boolean;
  /** AttributeCrafter.outputScale (v160.8 AttributeCrafter.java L25) — scaled
   *  output (yield) multiplier, scales with attribute; <=0 disables
   *  (silicon-crucible 0.15). */
  outputScale?: number;
  scaleLiquidConsumption?: boolean;
  /** Separator */
  results?: ItemStack[];
  /** effect names (entities wave) */
  craftEffect?: string;
  updateEffect?: string;
  updateEffectChance?: number;
}

/** mindustry.type.LiquidStack. */
export interface LiquidStackDef {
  liquid: Liquid;
  amount: number;
}

/** Pump.java fields. */
export interface PumpStats {
  pumpAmount?: number;
  consumeTime?: number;
  warmupSpeed?: number;
}

/** SolidPump.java fields (water-extractor). */
export interface SolidPumpStats {
  pumpAmount?: number;
  rotateSpeed?: number;
  updateEffectChance?: number;
  /** SolidPump.updateEffect (L20, Fx.none; oil-extractor sets Fx.pulverize). */
  updateEffect?: string;
  baseEfficiency?: number;
  attribute?: string;
  /** result liquid name (content lookup when not a Liquid instance) */
  result?: Liquid | string;
}

/** WallCrafter.java fields (cliff-crusher). */
export interface WallCrafterStats {
  drillTime?: number;
  rotateSpeed?: number;
  output?: Item | string;
  tieDirection?: number;
  /** WallCrafter.liquidBoostIntensity (L37, 1.6) — no vanilla instance has a
   *  liquid booster (large-cliff-crusher's hydrogen is a plain consumer),
   *  kept for parity. */
  liquidBoostIntensity?: number;
  /** WallCrafter.updateEffect (L39, Fx.mineWallSmall). */
  updateEffect?: string;
  /** WallCrafter.updateEffectChance (L40, 0.02). */
  updateEffectChance?: number;
  /** WallCrafter.itemBoostIntensity (L47, 1.6) — graphite booster on large-cliff-crusher. */
  itemBoostIntensity?: number;
  /** WallCrafter.boostItemUseTime (L45, 120). */
  boostItemUseTime?: number;
}

/** BurstDrill.java fields (impact/eruption drills — content/blocks-def.ts BurstDrillBlock). */
export interface BurstDrillStats extends DrillStats {
  /** BurstDrill.shake (L18). */
  shake?: number;
  /** BurstDrill.arrowSpacing / arrowOffset (L27). */
  arrowSpacing?: number;
  arrowOffset?: number;
  /** BurstDrill.arrows (L28, Java default 3). */
  arrows?: number;
  /** BurstDrill.arrowColor (L29, feb380). */
  arrowColor?: Color;
  /** BurstDrill.baseArrowColor (L29, 6e7080). */
  baseArrowColor?: Color;
  /** BurstDrill.glowColor (L30, = arrowColor.cpy()). */
  glowColor?: Color;
  /** BurstDrill.invertedTime (L26, 200). */
  invertedTime?: number;
  /** BurstDrill.speedCurve (L19, Interp.pow2In). */
  speedCurve?: (a: number) => number;
  /** BurstDrill.drillSound (L32, Sounds.drillImpact) + volume/pitch rand (L33). */
  drillSound?: string;
  drillSoundVolume?: number;
  drillSoundPitchRand?: number;
}

/** Java Drill.heatColor default (Drill.java L70: Color.valueOf("ff5512")). */
const drillHeatColor = new Color().setHex('ff5512');

/** Java BurstDrill.arrowColor default (BurstDrill.java L29). */
const burstArrowColor = new Color().setHex('feb380');

/** Java BurstDrill.baseArrowColor default (BurstDrill.java L29). */
const burstBaseArrowColor = new Color().setHex('6e7080');

/** Scratch color for BurstDrillBuild's glow (Java Tmp.c2, BurstDrill.java L177). */
const burstTmpC2 = new Color();

// ===========================================================================
// Drill
// ===========================================================================

/**
 * Java BuildingComp.drawCracks (BuildingComp.java L1237-1245), called as
 * drawDefaultCracks() from DrillBuild/SolidPumpBuild/BurstDrillBuild.draw —
 * cracks drawn BETWEEN the base region and the rotator (Drill.java L350-352,
 * SolidPump.java L107-109, BurstDrill.java L135). The block.drawCracks clause
 * of the Java guard is subsumed: these classes always draw their cracks
 * (their drawCracks() override below keeps BlockRenderer's OUTER pass a
 * no-op — W12-R9b C8).
 */
function drawDefaultCracks(build: Building): void {
  if (build.block === null || !build.damaged() || build.block.size > maxCrackSize) return;
  const cracks = blockrenderer.cracks;
  if (cracks === null) return;
  const id = build.pos();
  const region = cracks[build.block.size - 1]?.[Mathf.clamp(Math.trunc((1 - build.healthf()) * crackRegions), 0, crackRegions - 1)] ?? null;
  if (region === null) return;
  Draw.colorla(0.2, 0.1 + (1 - build.healthf()) * 0.6);
  Draw.rect(region, build.x, build.y, (id % 4) * 90);
  Draw.color();
}

export class DrillBuild extends BehaviorBuild {
  /** Java field `progress` (renamed: Building.progress() is a method in the port). */
  progressv = 0;
  /** Java field `warmup` (renamed: Building.warmup() is a method in the port). */
  warmupv = 0;
  timeDrilled = 0;
  lastDrillSpeed = 0;

  dominantItems = 0;
  dominantItem: Item | null = null;

  shouldConsume(): boolean {
    return this.items!.total < this.block.itemCapacity && this.enabled && this.dominantItem !== null;
  }

  shouldAmbientSound(): boolean {
    return this.efficiency > 0.01 && this.items!.total < this.block.itemCapacity;
  }

  /** Java DrillBuild.drawCracks (Drill.java L339) — EMPTY override: cracks
   *  are drawn inside draw() (the blockCracks sandwich); BlockRenderer's
   *  outer virtual call (BlockRenderer.java L748-752) must be a no-op —
   *  dispatched via blockrenderer's per-instance check (W12-R9b C8).
   *  BurstDrillBuild inherits this override through DrillBuild. */
  drawCracks(): void {}

  /** drill warmup visual */
  warmupValue(): number {
    return this.warmupv;
  }

  /** Java DrillBuild.drawSelect (Drill.java L261-264): the dominant mined
   *  item icon in the block's top-left corner while hovered (W13-R3 D2).
   *  BurstDrillBuild inherits it through DrillBuild, like Java. */
  drawSelect(): void {
    drawItemSelection(this, this.dominantItem);
  }

  /** Java DrillBuild.pickedUp (Drill.java L266-269): after pickup the stale
   *  mine-item tint must not draw until the next proximity update (W13-R3 D8). */
  pickedUp(): void {
    this.dominantItem = null;
  }

  onProximityUpdate(): void {
    super.onProximityUpdate();
    // Java DrillBuild.onProximityUpdate: countOre(tile); dominantItem/Items
    // read the block-level return fields (Drill.java L198-229 + countOre use).
    countOre(this.block, this.tile);
    this.dominantItem = drillReturnItem;
    this.dominantItems = drillReturnCount;
  }

  getDrillTime(item: Item): number {
    return drillTimeOf(this.block, item);
  }

  updateTile(): void {
    if (this.timer(Timers.dump, 5 / this.timeScaleValue())) {
      this.dump(this.dominantItem !== null && this.items!.has(this.dominantItem) ? this.dominantItem : null);
    }

    if (this.dominantItem === null) {
      return;
    }

    this.timeDrilled += this.warmupv * this.delta();

    const delay = this.getDrillTime(this.dominantItem);
    const stats = st<DrillStats>(this.block);

    if (this.items!.total < this.block.itemCapacity && this.dominantItems > 0 && this.efficiency > 0) {
      const speed = Mathf.lerp(1, stats.liquidBoostIntensity ?? 1.6, this.optionalEfficiency) * this.efficiency;

      this.lastDrillSpeed = (speed * this.dominantItems * this.warmupv) / delay;
      this.warmupv = approachDelta(this.warmupv, speed, stats.warmupSpeed ?? 0.015);
      this.progressv += this.delta() * this.dominantItems * speed * this.warmupv;

      // Java: Mathf.chanceDelta(updateEffectChance * warmup)
      const updateChance = (stats.updateEffectChance ?? 0) * this.warmupv;
      if (updateChance > 0 && Math.random() < updateChance * Time.delta) {
        runEffect(stats.updateEffect, this.x + randomRange(this.block.size * 2), this.y + randomRange(this.block.size * 2));
      }
    } else {
      this.lastDrillSpeed = 0;
      this.warmupv = approachDelta(this.warmupv, 0, stats.warmupSpeed ?? 0.015);
      return;
    }

    if (this.dominantItems > 0 && this.progressv >= delay && this.items!.total < this.block.itemCapacity) {
      const amount = Math.trunc(this.progressv / delay);
      for (let i = 0; i < amount; i++) {
        this.offload(this.dominantItem!);
      }

      this.progressv %= delay;

      // Java: Drill.java L322-323 — wasVisible && Mathf.chanceDelta(
      // drillEffectChance * warmup) → drillEffect.at(x + range(drillEffectRnd),
      // y + range(drillEffectRnd), dominantItem.color). drillEffectRnd < 0
      // becomes the block size (Drill.init L96). The wasVisible gate is part
      // of the Java condition (offscreen drills spawn no effects — W13-R3 D7).
      const drillChance = (stats.drillEffectChance ?? 0.02) * this.warmupv;
      if (this.wasVisible && drillChance > 0 && Math.random() < drillChance * Time.delta) {
        const rnd = stats.drillEffectRnd != null && stats.drillEffectRnd >= 0 ? stats.drillEffectRnd : this.block.size;
        runEffect(stats.drillEffect ?? 'mine', this.x + randomRange(rnd), this.y + randomRange(rnd), 0, this.dominantItem!.color.packRgba());
      }
    }
  }

  progressValue(): number {
    // Defensive (W26-B): a corrupted progressv (save IO misalignment) must
    // not leak NaN into bars / logic sensors — Java fields are always finite,
    // the port reads them back from saves.
    if (this.dominantItem === null || !Number.isFinite(this.progressv)) return 0;
    return Mathf.clamp(this.progressv / this.getDrillTime(this.dominantItem));
  }

  draw(): void {
    // Java: DrillBuild.draw (Drill.java L345-377) — 1:1 (W12-F1 D4a + D16).
    if (!canDraw()) return;
    const stats = st<DrillStats>(this.block);

    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);

    Draw.z(Layer.blockCracks);
    drawDefaultCracks(this);
    Draw.z(Layer.blockAfterCracks);

    if (stats.drawRim === true) {
      // Java L347-348 + L355-362: s = 0.3, ts = 0.6; rim drawn additive at a
      // pulsing warmup alpha (blast-drill only — Blocks.java L2904).
      const rim = findRegion(`${this.block.name}-rim`);
      if (rim !== null) {
        const s = 0.3, ts = 0.6;
        Draw.color(stats.heatColor ?? drillHeatColor);
        Draw.alpha(this.warmupv * ts * (1 - s + Mathf.absin(Time.time, 3, s)));
        Draw.batch!.setBlendFunc(0x0302, 0x0001, 0x0001, 0x0303); // Java: Draw.blend(Blending.additive)
        Draw.rect(rim, this.x, this.y);
        Draw.batch!.blend();
        Draw.color();
      }
    }

    const rotator = findRegion(`${this.block.name}-rotator`);
    if (rotator !== null) {
      if (stats.drawSpinSprite !== false) {
        Drawf.spinSprite(rotator, this.x, this.y, this.timeDrilled * (stats.rotateSpeed ?? 2)); // Java L365
      } else {
        Draw.rect(rotator, this.x, this.y, this.timeDrilled * (stats.rotateSpeed ?? 2)); // Java L367
      }
    }

    const top = findRegion(`${this.block.name}-top`);
    if (top !== null) Draw.rect(top, this.x, this.y);

    if (this.dominantItem !== null && stats.drawMineItem !== false) {
      // Java DrillBuild.draw (Drill.java L372-376): itemRegion ("@-item" /
      // "drill-item-@size") tinted with the dominant item's color at region
      // size. (Previously looked up "<item>" — an atlas name that does not
      // exist for items — so the mine item never drew.)
      const itemRegion = drillItemRegion(this.block);
      if (itemRegion !== null) {
        Draw.color(this.dominantItem.color);
        Draw.rect(itemRegion, this.x, this.y);
        Draw.color();
      }
    }
  }

  // Java: Drill.java L380-382 — save revision 1 (progress/warmup fields).
  version(): number {
    return 1;
  }

  write(write: Writes): void {
    write.f(this.progressv);
    write.f(this.warmupv);
  }

  read(read: Reads, revision: number): void {
    // Java DrillBuild.read: fields only exist since revision 1.
    if (revision >= 1) {
      this.progressv = read.f();
      this.warmupv = read.f();
    }
  }
}

// ===========================================================================
// BurstDrill (impact drill / eruption drill) — charge-up arrows, NO rotator
// ===========================================================================

/**
 * Java BurstDrill.BurstDrillBuild (BurstDrill.java L70-181) — the impact and
 * eruption drills use a completely different draw from DrillBuild: a charge-up
 * arrows animation (4 directions × `arrows` arrows lerping baseArrowColor →
 * arrowColor, additive blur pass, glow) with NO rotator spin at all. Ported
 * 1:1 in W12-F1 (R6-D4e); applies to blocks whose content class is
 * BurstDrillBlock (impact-drill, eruption-drill).
 */
export class BurstDrillBuild extends DrillBuild {
  /** Java L72: used so the lights don't fade out immediately. */
  smoothProgress = 0;
  /** Java L73: 0..1 flash of the inverted top after each burst. */
  invertTime = 0;

  updateTile(): void {
    // Java: BurstDrillBuild.updateTile (BurstDrill.java L76-120).
    if (this.dominantItem === null) {
      return;
    }

    const stats = st<BurstDrillStats>(this.block);

    if (this.invertTime > 0) this.invertTime -= this.delta() / (stats.invertedTime ?? 200); // Java L81

    if (this.timer(Timers.dump, 5 / this.timeScaleValue())) {
      this.dump(this.items!.has(this.dominantItem) ? this.dominantItem : null);
    }

    const delay = this.getDrillTime(this.dominantItem);

    this.smoothProgress = Mathf.lerpDelta(this.smoothProgress, this.progressv / (delay - 20), 0.1); // Java L89

    if (this.items!.total <= this.block.itemCapacity - this.dominantItems && this.dominantItems > 0 && this.efficiency > 0) {
      this.warmupv = approachDelta(this.warmupv, this.progressv / delay, 0.01); // Java L92

      const speed = Mathf.lerp(1, stats.liquidBoostIntensity ?? 1.6, this.optionalEfficiency) * this.efficiency;

      this.timeDrilled += (stats.speedCurve ?? Interp.pow2In)(this.progressv / delay) * speed; // Java L96 (NOT delta-scaled)

      this.lastDrillSpeed = (1 / delay) * speed * this.dominantItems;
      this.progressv += this.delta() * speed; // Java L99 — no dominantItems/warmup factor
    } else {
      this.warmupv = approachDelta(this.warmupv, 0, 0.01);
      this.lastDrillSpeed = 0;
      return;
    }

    if (this.dominantItems > 0 && this.progressv >= delay && this.items!.total < this.block.itemCapacity) {
      for (let i = 0; i < this.dominantItems; i++) {
        this.offload(this.dominantItem!);
      }

      this.invertTime = 1; // Java L111
      this.progressv %= delay;

      if (this.wasVisible) {
        // Java L115-118: shake + drillSound + drillEffect (colored).
        Effect.shake(stats.shake ?? 0, stats.shake ?? 0, this.x, this.y);
        playSound(stats.drillSound ?? 'drillImpact', this.x, this.y,
          stats.drillSoundVolume ?? 0.6, 1 + Mathf.range(stats.drillSoundPitchRand ?? 0.1));
        const rnd = stats.drillEffectRnd != null && stats.drillEffectRnd >= 0 ? stats.drillEffectRnd : this.block.size;
        runEffect(stats.drillEffect ?? 'mine', this.x + randomRange(rnd), this.y + randomRange(rnd), 0, this.dominantItem!.color.packRgba());
      }
    }
  }

  override ambientVolume(): number {
    // Java L122-125: super.ambientVolume() * Mathf.pow(progress(), 4f).
    return super.ambientVolume() * Math.pow(this.progressValue(), 4);
  }

  override shouldConsume(): boolean {
    // Java L127-130.
    return this.items!.total <= this.block.itemCapacity - this.dominantItems && this.enabled;
  }

  draw(): void {
    // Java: BurstDrillBuild.draw (BurstDrill.java L133-179) — no rotator, no
    // rim; cracks inline (L135, no z-wrap in Java), charge arrows + glow.
    if (!canDraw()) return;
    const stats = st<BurstDrillStats>(this.block);

    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    drawDefaultCracks(this);

    const top = findRegion(`${this.block.name}-top`);
    if (top !== null) Draw.rect(top, this.x, this.y);
    const topInvert = findRegion(`${this.block.name}-top-invert`);
    if (this.invertTime > 0 && topInvert !== null) {
      // Java L138-142
      Draw.alpha(Interp.pow3Out(this.invertTime));
      Draw.rect(topInvert, this.x, this.y);
      Draw.color();
    }

    if (this.dominantItem !== null && stats.drawMineItem !== false) {
      // Java L144-148
      const itemRegion = drillItemRegion(this.block);
      if (itemRegion !== null) {
        Draw.color(this.dominantItem.color);
        Draw.rect(itemRegion, this.x, this.y);
        Draw.color();
      }
    }

    const arrowRegion = findRegion(`${this.block.name}-arrow`);
    const arrowBlurRegion = findRegion(`${this.block.name}-arrow-blur`);
    const glowRegion = findRegion(`${this.block.name}-glow`);
    const arrowColor = stats.arrowColor ?? burstArrowColor;
    const baseArrowColor = stats.baseArrowColor ?? burstBaseArrowColor;
    const arrows = stats.arrows ?? 3;
    const arrowSpacing = stats.arrowSpacing ?? 4;
    const arrowOffset = stats.arrowOffset ?? 0;

    const fract = this.smoothProgress;
    Draw.color(arrowColor);
    if (arrowRegion !== null) {
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < arrows; j++) {
          // Java L154-156
          const arrowFract = arrows - 1 - j;
          const a = Mathf.clamp(fract * arrows - arrowFract);
          const len = j * arrowSpacing + arrowOffset;
          const ax = this.x + Mathf.cosDeg(i * 90 + 45) * len;
          const ay = this.y + Mathf.sinDeg(i * 90 + 45) * len;

          // Java L159-161
          Draw.z(Layer.block);
          Draw.colorLerp(baseArrowColor, arrowColor, a);
          Draw.rect(arrowRegion, ax, ay, i * 90);

          Draw.color(arrowColor);

          if (arrowBlurRegion !== null) {
            // Java L165-171
            Draw.z(Layer.blockAdditive);
            Draw.batch!.setBlendFunc(0x0302, 0x0001, 0x0001, 0x0303); // Java: Draw.blend(Blending.additive)
            Draw.alpha(Math.pow(a, 10));
            Draw.rect(arrowBlurRegion, ax, ay, i * 90);
            Draw.batch!.blend();
          }
        }
      }
    }
    Draw.color();

    if (glowRegion !== null) {
      // Java L176-178: Drawf.additive(glowRegion, Tmp.c2.set(glowColor)
      //   .a(Mathf.pow(fract, 3f) * glowColor.a), x, y).
      const glowColor = stats.glowColor ?? burstArrowColor.cpy();
      Drawf.additive(glowRegion,
        burstTmpC2.setc(glowColor).aof(Math.pow(fract, 3) * glowColor.a),
        this.x, this.y);
    }
  }
}

// ===========================================================================
// Drill + BeamDrill placement drawing (W12-A4) — Java Drill.drawPlace,
// BeamDrill.drawPlace, Drawf.dashLine, Block.drawPlaceText
// ===========================================================================

/** Java Vars.tilesize (8). */
const tilesize = Vars.tilesize;

/** Java Vars.iconSmall (8*3). */
const iconSmall = 8 * 3;

/**
 * Java BuildingComp.drawItemSelection (BuildingComp.java L1255-1263): the
 * content's fullIcon in the block's top-left corner, dark-gray shadow pass
 * then main pass (W13-R3 D2). Used by DrillBuild.drawSelect; BeamDrillBuild
 * (apply.ts) has its own inline port of the same geometry.
 */
function drawItemSelection(build: Building, selection: Item | null): void {
  if (selection === null || build.block === null) return;
  const region = findRegion(selection.icon());
  if (region === null) return;
  const dx = build.x - (build.block.size * tilesize) / 2;
  const dy = build.y + (build.block.size * tilesize) / 2;
  const h = iconSmall / 4, s = h * (region.width / region.height);
  Draw.mixcol(Color.darkGray, 1);
  Draw.rect(region, dx, dy - 1, s, h);
  Draw.reset();
  Draw.rect(region, dx, dy, s, h);
}

/**
 * arc Strings.fixed (arc-core/src/arc/util/Strings.java L727-760) — fixed-point
 * string with exactly `places` decimals. Used by Bundle.formatFloat
 * (arc I18NBundle.java L472-474: format(get(key), Strings.fixed(value, places))).
 */
function stringsFixed(d: number, places: number): string {
  const negative = d < 0;
  d = Math.abs(d);
  // Java: dec.append((int)(float)(d * Math.pow(10, decimalPlaces) + 0.0001f))
  const dec = String(Math.trunc(Math.fround(d * Math.pow(10, places) + Math.fround(0.0001))));
  const decimalPosition = dec.length - places;
  let result = negative ? '-' : '';
  if (places === 0) {
    return negative ? `-${dec}` : dec;
  } else if (decimalPosition > 0) {
    // insert a dot in the right place
    result += `${dec.substring(0, decimalPosition)}.${dec.substring(decimalPosition)}`;
  } else {
    result += '0.';
    // insert leading zeroes into the decimal part
    for (let p = decimalPosition; p < 0; p++) result += '0';
    result += dec;
  }
  return result;
}

/** Java Core.bundle.formatFloat(key, value, places) — I18NBundle.java L472-474. */
function bundleFormatFloat(key: string, value: number, places: number): string {
  return bundle.get(key, [stringsFixed(value, places)]);
}


/**
 * Java Block.drawPlaceText (world/Block.java L531-533): outline-font text at
 * the place position, colored accent/remove by validity. Returns text width.
 * (File-local port — block.ts is not A4-owned; merge note in W12-A4.md.)
 */
function drawPlaceText(text: string, block: Block, x: number, y: number, valid: boolean): number {
  return drawPlaceTextColored(text, block, x, y, valid ? Pal.accent : Pal.remove, true);
}

/** Java Pools.obtain(GlyphLayout.class) reuse (Block.drawPlaceText). */
const placeTextLayout = new GlyphLayout();

/**
 * Java Block.drawPlaceText scale divisor — see drawPlaceTextColored below.
 * NOTE (W19-D1, deviating from the W19-B2 F2 hand-off note): the divisor is
 * the port's CSS-space `Scl.scl`, NOT `Scl.scl × dpr` (font.ts's sclJava).
 * Derivation (the port's font layout metrics are Java-physical/dpr — font.ts
 * measureMetrics L812 `s = 1/rasterScale`, glyph width/height likewise L994):
 *   Java:  quad_world = metrics_phys × (1/4/Scl_java) and
 *          Scl_java = camerascale_java/4 → scale = 1/camerascale_java, i.e.
 *          the world text renders at EXACTLY the UI on-screen size (Scl
 *          compensation — 25 physical px cap on a dpr3 phone).
 *   Port:  same invariant needs scale = 1/camerascale_css = 1/(4×Scl.scl)
 *          = 1/4/Scl.scl — the metrics are ALREADY ÷dpr, so dividing by
 *          sclJava (=Scl.scl×dpr) would cancel the dpr twice and render the
 *          text 3× too small at dpr3 (B2's F2 table assumed port metrics =
 *          Java physical values; its own §1 row 2/6 shows they are /dpr).
 * Desktop: Scl.scl = 1 (arc Scl.java L29 ignores density) → 1/4/1, the
 * pre-fix value, byte-identical.
 */

/**
 * Java Block.drawPlaceText (world/Block.java L535-565): draws a quarter-scale
 * outline-font string with a two-pass underline above the placement position.
 */
function drawPlaceTextColored(text: string, block: Block, x: number, y: number, color: Color, drawLine: boolean): number {
  // Java: if(renderer.pixelate) return 0 — the port has no pixelate mode (off).
  const font = Core.fonts?.get('outline');
  if (font === undefined) return 0;

  const layout = placeTextLayout;
  const ints = font.usesIntegerPositions();
  font.setUseIntegerPositions(false);
  // Java: 1f / 4f / Scl.scl(1f) (Block.java L542) — with the port's CSS-space
  // Scl.scl, NOT the physical sclJava (see the divisor note above: port glyph
  // metrics are already ÷dpr, so the scale must equal 1/camerascale_css —
  // the world text then renders at the UI on-screen size, exactly like Java;
  // pre-fix ÷1 was 1.5× too small at dpr3). Desktop: 1/4/1 (unchanged).
  font.data.setScale(1 / 4 / Scl.scl);
  try {
    layout.setText(font, text);

    const width = layout.width;

    font.color.setc(color); // Java font.setColor(color)
    const dx = x * tilesize + block.offset, dy = y * tilesize + block.offset + (block.size * tilesize) / 2 + 3;
    // W14-A4: drawWorld — the world pass is y-up; plain font.draw (y-down UI
    // variant) rendered this text vertically mirrored (Block.drawPlaceText's
    // Java body is a plain y-up Font.draw).
    font.drawWorld(text, dx, dy + layout.height + 1, undefined, Align.center);
    const lineY = dy - 1;
    if (drawLine) {
      Lines.stroke(2, Color.darkGray);
      Lines.line(dx - layout.width / 2 - 2, lineY, dx + layout.width / 2 + 1.5, lineY);
      Lines.stroke(1, color);
      Lines.line(dx - layout.width / 2 - 2, lineY, dx + layout.width / 2 + 1.5, lineY);
    }

    return width;
  } finally {
    // Java restore tail (Block.java L558-561) — MUST run even when the lazy
    // rasterizer throws mid-layout: FontData.setScale is RELATIVE (multiplies
    // the current scale), so a leaked 1/8 scale would render every later text
    // of this font at ~1% size ("text disappears, icons stay" — W19-B2 F3;
    // the port's render loop swallows per-callback exceptions, unlike Java
    // where an exception kills the visible frame).
    font.setUseIntegerPositions(ints);
    font.color.setc(Color.white); // Java font.setColor(Color.white)
    font.data.setScale(1);
    Draw.reset();
  }
}

/** Java Drill countOre return fields (Drill.java L47-48, protected). */
let drillReturnItem: Item | null = null;
let drillReturnCount = 0;

/** Java Drill.getDrillTime (Drill.java L170-172) — block level.
 * Defensive (W26-B): Java fields are always initialized (hardness/multipliers
 * are concrete floats — mult==0 cannot arise from Blocks.java), but JS blocks
 * (mods / partial defs / corrupted saves) can carry undefined `item.hardness`
 * or a 0 multiplier, which would poison every downstream consumer
 * (lastDrillSpeed → "NaN" in the drillspeed bar, progressv, smoothProgress).
 * Guard: undefined hardness reads as 0, mult 0/NaN reads as 1, and a
 * non-finite result falls back to the raw drillTime. */
function drillTimeOf(block: Block, item: Item): number {
  const stats = st<DrillStats>(block);
  const raw = stats.drillTime ?? 300;
  const mult = stats.drillMultipliers?.get(item) ?? 1;
  const result = (raw + (stats.hardnessDrillMultiplier ?? 50) * (item.hardness ?? 0))
    / (mult !== 0 && Number.isFinite(mult) ? mult : 1);
  return Number.isFinite(result) ? result : raw;
}

/** Java Drill.canMine (Drill.java L231-236) — block level. */
function drillCanMine(block: Block, tile: Tile): boolean {
  if (tile.block.isStatic()) return false;
  // Java blockedItems: Seq<Item> — object containment, not names. (Java
  // Drill.init() folds a lone blockedItem into blockedItems; the port has no
  // Drill.init hook, so fold it here — behaviorally identical.)
  const stats = st<DrillStats>(block);
  const blocked = stats.blockedItems ?? (stats.blockedItem != null ? [stats.blockedItem] : []);
  const drops = tile.drop();
  return drops !== null && drops.hardness <= (stats.tier ?? 1) && !blocked.includes(drops);
}

/**
 * Java Drill.countOre (Drill.java L198-229): counts minable ore under the
 * block, then picks the dominant item (ascending sort by (!lowPriority,
 * count, id) → last element). Results in drillReturnItem/drillReturnCount.
 */
function countOre(block: Block, tile: Tile): void {
  drillReturnItem = null;
  drillReturnCount = 0;

  const oreCount = new Map<number, number>();

  const tiles: Tile[] = [];
  tile.getLinkedTilesAs(block, tiles);
  for (const other of tiles) {
    if (drillCanMine(block, other)) {
      const drop = other.drop()!;
      oreCount.set(drop.id, (oreCount.get(drop.id) ?? 0) + 1);
    }
  }

  const itemArray = [...oreCount.keys()].map((id) => content.get<Item>(ContentType.item, id));
  itemArray.sort((item1, item2) => {
    const type = Number(!item1.lowPriority) - Number(!item2.lowPriority);
    if (type !== 0) return type;
    const amounts = (oreCount.get(item1.id) ?? 0) - (oreCount.get(item2.id) ?? 0);
    if (amounts !== 0) return amounts;
    return item1.id - item2.id;
  });

  if (itemArray.length === 0) {
    return;
  }

  drillReturnItem = itemArray[itemArray.length - 1];
  drillReturnCount = oreCount.get(drillReturnItem.id) ?? 0;
}

/**
 * Java Drill itemRegion — Java @Load(value = "@-item", fallback = "drill-item-@size")
 * (Drill.java L74): "<name>-item" (impact/eruption drills ship one), falling
 * back to "drill-item-<size>".
 */
function drillItemRegion(block: Block) {
  return findRegion(`${block.name}-item`) ?? findRegion(`drill-item-${block.size}`);
}

/**
 * Java Drill.canPlaceOn (Drill.java L125-137): a drill may only be placed on
 * tiles where it can actually mine something — vanilla REFUSES a drill on
 * bare ground (W13-R3 D4).
 */
export function drillCanPlaceOn(this: Block, tile: Tile): boolean {
  if (this.isMultiblock()) {
    const tiles: Tile[] = [];
    tile.getLinkedTilesAs(this, tiles);
    for (const other of tiles) {
      if (drillCanMine(this, other)) return true;
    }
    return false;
  }
  return drillCanMine(this, tile);
}

/**
 * Java Pump.canPlaceOn (Pump.java L83-96): multiblocks need a single liquid
 * type under the whole footprint (mixed liquids → refuse), single blocks need
 * any liquid floor (canPump = floor.liquidDrop != null, Pump.java L106-108).
 */
export function pumpCanPlaceOn(this: Block, tile: Tile): boolean {
  const dropOf = (t: Tile) => (t.floor as unknown as { liquidDrop?: Liquid | null }).liquidDrop ?? null;
  if (this.isMultiblock()) {
    const tiles: Tile[] = [];
    tile.getLinkedTilesAs(this, tiles);
    let last: Liquid | null = null;
    for (const other of tiles) {
      const drop = dropOf(other);
      if (drop === null) continue;
      if (drop !== last && last !== null) return false;
      last = drop;
    }
    return last !== null;
  }
  return dropOf(tile) !== null;
}

/**
 * Java SolidPump.canPlaceOn (SolidPump.java L68-72): sum of baseEfficiency +
 * floor attribute over the non-liquid (canPump, L80-82) footprint tiles must
 * exceed 0.00001 — a water extractor refuses open liquid tiles only, an oil
 * extractor refuses ground without the oil attribute.
 */
export function solidPumpCanPlaceOn(this: Block, tile: Tile): boolean {
  const sp = st<SolidPumpStats>(this);
  const attr = sp.attribute ?? null;
  const tiles: Tile[] = [];
  tile.getLinkedTilesAs(this, tiles);
  let sum = 0;
  for (const t of tiles) {
    if ((t.floor as unknown as { isLiquid?: boolean }).isLiquid !== true) {
      sum += (sp.baseEfficiency ?? 1) + (attr != null ? t.floor.attributes.get(attr) : 0);
    }
  }
  return sum > 0.00001;
}

/**
 * Java AttributeCrafter.canPlaceOn (AttributeCrafter.java L48-52): the
 * placement location must reach minEfficiency (baseEfficiency + floor
 * attribute sum) — a vent condenser (minEfficiency 9) needs 9 steam vents.
 */
export function attributeCrafterCanPlaceOn(this: Block, tile: Tile): boolean {
  const ac = this as unknown as AttributeCrafter;
  const tiles: Tile[] = [];
  tile.getLinkedTilesAs(this, tiles);
  let sum = ac.baseEfficiency;
  for (const other of tiles) sum += other.floor.attributes.get(ac.attribute);
  return sum >= ac.minEfficiency;
}

/**
 * Java ThermalGenerator.canPlaceOn (ThermalGenerator.java L69-72): the RAW
 * floor-attribute sum over the footprint (NOT Block.sumAttribute — no
 * deep-floor skip, no floating branch) must EXCEED minEfficiency — a
 * turbine condenser (attribute=steam, minEfficiency=9-0.0001, Blocks.java
 * L2685-2690) requires 9 steam-vent tiles beneath it, a thermal generator
 * (minEfficiency=0) needs any heat floor.
 */
export function thermalGeneratorCanPlaceOn(this: Block, tile: Tile): boolean {
  const tg = this as unknown as ThermalGeneratorBlock;
  const tiles: Tile[] = [];
  tile.getLinkedTilesAs(this, tiles);
  let sum = 0;
  for (const other of tiles) sum += other.floor.attributes.get(tg.attribute);
  return sum > tg.minEfficiency;
}

/** Java UnitAssembler.getRect (UnitAssembler.java L76-82). */
function unitAssemblerGetRect(block: UnitAssemblerBlock, rect: Rect, x: number, y: number, rotation: number): Rect {
  const s = block.areaSize * tilesize;
  rect.set(x - s / 2, y - s / 2, s, s);
  const len = (tilesize * (block.areaSize + block.size)) / 2;
  rect.x += Geometry.d4xi(rotation) * len;
  rect.y += Geometry.d4yi(rotation) * len;
  return rect;
}

/**
 * Java UnitAssembler.canPlaceOn (UnitAssembler.java L101-107): overlapping
 * construction areas are not allowed (unless being replaced); the rect is
 * grown by a tiny amount so edges can't overlap either.
 */
export function unitAssemblerCanPlaceOn(this: Block, tile: Tile, team: Team, rotation: number): boolean {
  const ab = this as unknown as UnitAssemblerBlock;
  const rect = unitAssemblerGetRect(ab, new Rect(), tile.worldx() + this.offset, tile.worldy() + this.offset, rotation);
  rect.x -= 0.1; rect.y -= 0.1; rect.width += 0.2; rect.height += 0.2; // Rect.grow(0.1f)
  const other = new Rect();

  // indexer.getFlagged(team, BlockFlag.unitAssembler) (BlockIndexer.java
  // L315-317 → port: team buildings filtered by flag)
  for (const b of state.teams.get(team).buildings as unknown as Building[]) {
    if (b === (tile.build as unknown as Building) || !(b.block instanceof UnitAssemblerBlock)) continue;
    if (unitAssemblerGetRect(b.block, other, b.x, b.y, b.rotation).overlaps(rect)) return false;
  }
  // team.data().getBuildings(ConstructBlock.get(size)) — construct sites of
  // this size whose current recipe is an assembler (the port's buildingTypes
  // map is never populated, so scan the team's buildings directly).
  const site = getConstructBlock(this.size);
  for (const b of state.teams.get(team).buildings as unknown as Building[]) {
    if (b === (tile.build as unknown as Building) || b.block !== site) continue;
    const cur = (b as unknown as ConstructBuild).current;
    if (cur instanceof UnitAssemblerBlock && unitAssemblerGetRect(cur, other, b.x, b.y, b.rotation).overlaps(rect)) return false;
  }
  return true;
}

/** Java UnitAssemblerBuild.moduleFits (UnitAssembler.java L338-349) — pure math. */
function unitAssemblerModuleFits(
  assembler: UnitAssemblerBlock, buildX: number, buildY: number, buildRotation: number,
  other: Block, ox: number, oy: number, rotation: number
): boolean {
  const dx = ox + Geometry.d4xi(rotation) * (other.size / 2 + 0.5) * tilesize;
  const dy = oy + Geometry.d4yi(rotation) * (other.size / 2 + 0.5) * tilesize;

  // Java getUnitSpawn (L332-336): center + d4(rotation) * tilesize*(areaSize+size)/2
  const len = (tilesize * (assembler.areaSize + assembler.size)) / 2;
  const spawnX = buildX + Geometry.d4xi(buildRotation) * len;
  const spawnY = buildY + Geometry.d4yi(buildRotation) * len;

  // Tile.relativeTo(float,float,float,float) — the FLOAT variant
  if (Tile.relativeToFloat(ox, oy, spawnX, spawnY) !== rotation) return false;

  const dst = Math.max(Math.abs(dx - spawnX), Math.abs(dy - spawnY));
  return Mathf.equal(dst, (tilesize * assembler.areaSize) / 2 - tilesize / 2);
}

/**
 * Java UnitAssemblerModule.canPlaceOn (UnitAssemblerModule.java L49-51):
 * there must be a team assembler whose construction area this module fits
 * into (getLink, L66-69).
 */
export function unitAssemblerModuleCanPlaceOn(this: Block, tile: Tile, team: Team, rotation: number): boolean {
  const ox = tile.x * tilesize + this.offset;
  const oy = tile.y * tilesize + this.offset;
  for (const b of state.teams.get(team).buildings as unknown as Building[]) {
    if (b.block instanceof UnitAssemblerBlock && unitAssemblerModuleFits(b.block, b.x, b.y, b.rotation, this, ox, oy, rotation)) {
      return true;
    }
  }
  return false;
}

/**
 * Java UnitCargoLoader.canPlaceOn (UnitCargoLoader.java L65-67):
 * super.canPlaceOn (Block base = true) && Units.canCreate(team, unitType)
 * (Units.java L115-117 + getCap L119-125).
 */
export function unitCargoLoaderCanPlaceOn(this: Block, _tile: Tile, team: Team): boolean {
  const ul = st<{ unitType?: string }>(this);
  const type = ul.unitType != null ? content.getByName(ContentType.unit, ul.unitType) : null;
  if (type === null) return false;
  const t = type as unknown as { useUnitCap: boolean; name: string };
  if (!t.useUnitCap) return true;
  if (state.rules.isBannedUnit(t.name)) return false;
  const wave = team === state.rules.waveTeam && !state.rules.pvp;
  if (wave || state.rules.disableUnitCap || team.ignoreUnitCap) return true;
  const cap = Math.max(0, state.rules.unitCapVariable
    ? state.rules.unitCap + team.data().unitCap
    : state.rules.unitCap);
  return team.data().countType(type as never) < cap;
}

/**
 * Java WallCrafter.canPlaceOn (WallCrafter.java L136-139): facing-wall
 * efficiency must be positive — a cliff crusher refuses bare facing walls.
 */
export function wallCrafterCanPlaceOn(this: Block, tile: Tile, _team: Team, rotation: number): boolean {
  return wallCrafterGetEfficiency(this, tile.x, tile.y, rotation) > 0;
}

/**
 * Java Drill.drawPlace (Drill.java L140-168): ore count / drill speed text
 * above the cursor tile + the item icon, or the drill-tier requirement when
 * only un-mineable ore is present.
 */
function drillDrawPlace(block: Block, x: number, y: number, _rotation: number, valid: boolean): void {
  // Java super.drawPlace → Block.drawPlace (Block.java L491-494:
  // drawPotentialLinks + drawOverlay) — potential power/beam links drawing is
  // not ported yet (see W12-A4.md remaining list).

  const tile = world.tile(x, y);
  if (tile === null) return;

  countOre(block, tile);

  if (drillReturnItem !== null) {
    const width = drawPlaceText(bundleFormatFloat('bar.drillspeed', (60 / drillTimeOf(block, drillReturnItem)) * drillReturnCount, 2), block, x, y, valid);
    const dx = x * tilesize + block.offset - width / 2 - 4, dy = y * tilesize + block.offset + (block.size * tilesize) / 2 + 5, s = iconSmall / 4;
    const iconRegion = findRegion(drillReturnItem.icon());
    if (iconRegion !== null) {
      Draw.mixcol(Color.darkGray, 1);
      Draw.rect(iconRegion, dx, dy - 1, s, s);
      Draw.reset();
      Draw.rect(iconRegion, dx, dy, s, s);
    }

    if (st<DrillStats>(block).drawMineItem !== false) {
      const itemRegion = drillItemRegion(block);
      if (itemRegion !== null) {
        Draw.color(drillReturnItem.color);
        Draw.rect(itemRegion, tile.worldx() + block.offset, tile.worldy() + block.offset);
        Draw.color();
      }
    }
  } else {
    const stats = st<DrillStats>(block);
    const tier = stats.tier ?? 1;
    const blocked = stats.blockedItems ?? (stats.blockedItem != null ? [stats.blockedItem] : []);
    const tiles: Tile[] = [];
    tile.getLinkedTilesAs(block, tiles);
    // Java: find(t -> t.drop() != null && (t.drop().hardness > tier || blockedItems.contains(t.drop())))
    let to: Tile | null = null;
    for (const t of tiles) {
      const drop = t.drop();
      if (drop !== null && (drop.hardness > tier || blocked.includes(drop))) {
        to = t;
        break;
      }
    }
    const item = to === null ? null : to.drop();
    if (item !== null) {
      drawPlaceText(bundle.get('bar.drilltierreq'), block, x, y, valid);
    }
  }
}

/** BeamDrill.java fields carried on BeamDrillBlock (content/blocks-def.ts L992). */
interface BeamDrillPlaceStats {
  drillTime?: number;
  range?: number;
  tier?: number;
  /** Not on the TS class — read structurally; no vanilla bore sets either. */
  drillMultipliers?: Map<Item, number>;
  blockedItems?: Item[] | Set<Item>;
}

/** Java BeamDrill.getDrillTime (BeamDrill.java L216-218) — block level. */
function beamDrillTimeOf(block: Block, item: Item): number {
  const s = st<BeamDrillPlaceStats>(block);
  const m = s.drillMultipliers != null ? (s.drillMultipliers.get(item) ?? 1) : 1;
  return (s.drillTime ?? 200) / m;
}

/** Java BeamDrill blockedItems membership (BeamDrill.java L154/L205). */
function beamBlockedHas(block: Block, item: Item): boolean {
  const b = st<BeamDrillPlaceStats>(block).blockedItems;
  if (b == null) return false;
  if (b instanceof Set) return b.has(item);
  return b.includes(item);
}

/**
 * Java BeamDrill.drawPlace (BeamDrill.java L138-195): a dashed line from each
 * side of the block toward the first solid wall-ore tile in range (red when
 * nothing mineable found, accent while placing), then the drill speed text +
 * item icon — or the drill-tier requirement when only un-mineable ore exists.
 */
function beamDrillDrawPlace(block: Block, x: number, y: number, rotation: number, valid: boolean): void {
  const s = st<BeamDrillPlaceStats>(block);
  const range = s.range ?? 5;
  const tier = s.tier ?? 1;

  let item: Item | null = null, invalidItem: Item | null = null;
  let multiple = false;
  let count = 0;

  const p1 = { x: 0, y: 0 }; // Java Tmp.p1

  for (let i = 0; i < block.size; i++) {
    block.nearbySide(x, y, rotation, i, p1);

    let j = 0;
    let found: Item | null = null;
    for (; j < range; j++) {
      const rx = p1.x + Geometry.d4x[rotation] * j, ry = p1.y + Geometry.d4y[rotation] * j;
      const other = world.tile(rx, ry);
      if (other !== null && other.solid()) {
        const drop = other.wallDrop();
        if (drop !== null) {
          if (drop.hardness <= tier && !beamBlockedHas(block, drop)) {
            found = drop;
            count++;
          } else {
            invalidItem = drop;
          }
        }
        break;
      }
    }

    if (found !== null) {
      // check if multiple items will be drilled
      if (item !== found && item !== null) {
        multiple = true;
      }
      item = found;
    }

    const len = Math.min(j, range - 1);
    Drawf.dashLine(found === null ? Pal.remove : Pal.placing,
      p1.x * tilesize,
      p1.y * tilesize,
      (p1.x + Geometry.d4x[rotation] * len) * tilesize,
      (p1.y + Geometry.d4y[rotation] * len) * tilesize,
    );
  }

  if (item !== null) {
    const width = drawPlaceText(bundleFormatFloat('bar.drillspeed', (60 / beamDrillTimeOf(block, item)) * count, 2), block, x, y, valid);
    if (!multiple) {
      const dx = x * tilesize + block.offset - width / 2 - 4, dy = y * tilesize + block.offset + (block.size * tilesize) / 2 + 5, is = iconSmall / 4;
      const iconRegion = findRegion(item.icon());
      if (iconRegion !== null) {
        Draw.mixcol(Color.darkGray, 1);
        Draw.rect(iconRegion, dx, dy - 1, is, is);
        Draw.reset();
        Draw.rect(iconRegion, dx, dy, is, is);
      }
    }
  } else if (invalidItem !== null) {
    // Java passes `false` (not `valid`) here — BeamDrill.java L192.
    drawPlaceText(bundle.get('bar.drilltierreq'), block, x, y, false);
  }
}

/**
 * Java Pump.drawPlace (Pump.java L40-71): pump speed text + liquid icon when
 * the (valid) placement covers a single liquid. canPump (Pump.java L106-108):
 * any floor with a liquidDrop.
 */
function pumpDrawPlace(block: Block, x: number, y: number, _rotation: number, valid: boolean): void {
  // Java super.drawPlace → Block.drawPlace — no-op in the port (see W12-A4.md).

  const tile = world.tile(x, y);

  if (valid && tile !== null) {
    let amount = 0;
    let liquidDrop: Liquid | null = null;

    const tiles: Tile[] = [];
    tile.getLinkedTilesAs(block, tiles);
    for (const other of tiles) {
      const floor = other.floor as unknown as { liquidDrop?: Liquid | null; liquidMultiplier?: number };
      if (floor.liquidDrop != null) {
        if (liquidDrop !== null && floor.liquidDrop !== liquidDrop) {
          liquidDrop = null;
          break;
        }
        liquidDrop = floor.liquidDrop;
        amount += floor.liquidMultiplier ?? 1;
      }
    }

    if (liquidDrop !== null) {
      const width = drawPlaceText(bundleFormatFloat('bar.pumpspeed', amount * (block as unknown as PumpBlock).pumpAmount * 60, 0), block, x, y, valid);
      const dx = x * tilesize + block.offset - width / 2 - 4, dy = y * tilesize + block.offset + (block.size * tilesize) / 2 + 5, s = iconSmall / 4;
      const iconRegion = findRegion(liquidDrop.icon());
      if (iconRegion !== null) {
        const ratio = iconRegion.width / iconRegion.height;
        Draw.mixcol(Color.darkGray, 1);
        Draw.rect(iconRegion, dx, dy - 1, s * ratio, s);
        Draw.reset();
        Draw.rect(iconRegion, dx, dy, s * ratio, s);
      }
    }
  }
}

/**
 * Java SolidPump.drawPlace (SolidPump.java L39-47): ground efficiency percent
 * (attribute average + solid fraction) above the place position. Fracker
 * (oil-extractor) inherits this — it does not override drawPlace.
 */
function solidPumpDrawPlace(block: Block, x: number, y: number, _rotation: number, valid: boolean): void {
  // Java drawPotentialLinks(x, y) — no potential-links drawing in the port.
  const sp = block as unknown as SolidPumpBlock;
  if (sp.attribute != null) {
    drawPlaceText(bundle.get('bar.efficiency', [Math.round(Math.max(block.sumAttribute(sp.attribute, x, y) / block.size / block.size + block.percentSolid(x, y) * sp.baseEfficiency, 0) * 100)]), block, x, y, valid);
  }
}

/**
 * Java AttributeCrafter.drawPlace (v160.8 AttributeCrafter.java L37-50):
 * efficiency percent (base + attribute boost) and, for scaled-yield crafters,
 * a second yield line; above the place position. Either line hides when its
 * multiplier is <= 0 (boostScale<=0 hides efficiency, outputScale<=0 hides
 * yield; both hidden → no text at all). NOTE: 'bar.yield' is missing from the
 * v159.7 asset bundle — it renders as the raw key until assets are upgraded
 * (same visible artifact Java would show with a missing bundle key).
 */
function attributeCrafterDrawPlace(block: Block, x: number, y: number, _rotation: number, valid: boolean): void {
  // Java super.drawPlace → Block.drawPlace — no-op in the port (see W12-A4.md).
  const ac = block as unknown as AttributeCrafter;

  const showEff = ac.displayEfficiency !== false && ac.boostScale > 0;
  const showYield = ac.displayScaledOutput !== false && (ac.outputScale ?? 0) > 0;
  if (!showEff && !showYield) return;

  const attrsum = block.sumAttribute(ac.attribute, x, y);
  const text =
    (showEff
      ? bundle.get('bar.efficiency', [Math.trunc((ac.baseEfficiency + Math.min(ac.maxBoost, ac.boostScale * attrsum)) * 100)])
      : '') +
    (showYield
      ? '\n' + bundle.get('bar.yield', [Math.trunc((1 + Math.min(ac.maxBoost, (ac.outputScale ?? 0) * attrsum)) * 100)])
      : '');
  drawPlaceText(text, block, x, y, valid);
}

/**
 * Java WallCrafter.getEfficiency (WallCrafter.java L139-181): sums the wall
 * attribute of the solid tiles along the facing side, one column per block
 * edge position. `ctile` is the updateTile path's per-wall effect callback
 * (Java L177-179 — fired for every solid wall column with a POSITIVE
 * attribute value); `cpos` is the per-column callback of the draw path (Java
 * L167-169 — called for EVERY column, before the solid check).
 */
function wallCrafterGetEfficiency(
  block: Block, tx: number, ty: number, rotation: number,
  ctile?: (t: Tile) => void,
  cpos?: (cx: number, cy: number) => void,
): number {
  const attr = (block as unknown as WallCrafterBlock).attribute;
  let eff = 0;
  const cornerX = tx - Math.trunc((block.size - 1) / 2), cornerY = ty - Math.trunc((block.size - 1) / 2), s = block.size;

  for (let i = 0; i < s; i++) {
    let rx = 0, ry = 0;
    switch (rotation) {
      case 0: rx = cornerX + s; ry = cornerY + i; break;
      case 1: rx = cornerX + i; ry = cornerY + s; break;
      case 2: rx = cornerX - 1; ry = cornerY + i; break;
      case 3: rx = cornerX + i; ry = cornerY - 1; break;
    }

    if (cpos !== undefined) {
      cpos(rx, ry); // Java L167-169
    }

    const other = world.tile(rx, ry);
    if (other !== null && other.solid()) {
      const at = other.block.attributes.get(attr);
      eff += at;
      if (at > 0 && ctile !== undefined) {
        ctile(other); // Java L177-179
      }
    }
  }
  return eff;
}

/**
 * Java WallCrafter.drawPlace (WallCrafter.java L131-136): drill speed text
 * from the facing-wall efficiency.
 */
function wallCrafterDrawPlace(block: Block, x: number, y: number, rotation: number, valid: boolean): void {
  const eff = wallCrafterGetEfficiency(block, x, y, rotation);
  drawPlaceText(bundleFormatFloat('bar.drillspeed', (60 / ((block as unknown as WallCrafterBlock).drillTime ?? 150)) * eff, 2), block, x, y, valid);
}

// ===========================================================================
// projector / radar / bridge drawPlace (W13-F1 D11 — R3's highest-visibility
// dispatcher-gap families; Java MendProjector, OverdriveProjector,
// RegenProjector, ForceProjector, Radar, ShockwaveTower, RepairTower,
// RepairTurret, ItemBridge, DirectionBridge .drawPlace)
// ===========================================================================

/** Scratch color for the projector selected flashes (Java Tmp.c1). */
const projectorSelColor = new Color();

/**
 * Java BlockIndexer.eachBlock (BlockIndexer.java L328-358), circle overload:
 * team's buildings within `range + hitSize()/2`, predicate, privileged skipped
 * (block-level twin of defense.ts eachBlockIn — Java calls it with
 * player.team() from every projector drawPlace).
 */
function eachBlockInCircle(team: Team, wx: number, wy: number, range: number, pred: (b: Building) => boolean, cons: (b: Building) => void): void {
  for (const other of world.builds()) {
    if (other.team !== team || other.block === null || other.block.privileged) continue;
    const reach = range + other.hitSize() / 2;
    if (other.dst2(wx, wy) <= reach * reach && pred(other)) cons(other);
  }
}

/** Java Drawf.dashRect (Drawf.java L255-260) — the 4 dashed edges of a rect. */
function dashRect(color: Color, x: number, y: number, width: number, height: number): void {
  Drawf.dashLine(color, x, y, x + width, y);
  Drawf.dashLine(color, x + width, y, x + width, y + height);
  Drawf.dashLine(color, x + width, y + height, x, y + height);
  Drawf.dashLine(color, x, y + height, x, y);
}

/**
 * Java MendProjector.drawPlace (MendProjector.java L76-81) and
 * OverdriveProjector.drawPlace (OverdriveProjector.java L54-59): dashed range
 * circle in the projector's baseColor + a pulsing selected-flash on every
 * block in range (overdrive: only blocks that canOverdrive).
 */
function projectorDrawPlace(block: MendProjectorBlock | OverdriveProjectorBlock, x: number, y: number, baseColor: Color, overdriveOnly: boolean): void {
  const wx = x * tilesize + block.offset, wy = y * tilesize + block.offset;
  Drawf.dashCircle(wx, wy, block.range, baseColor);
  eachBlockInCircle(Vars.player.team, wx, wy, block.range,
    (other) => !overdriveOnly || other.block!.canOverdrive,
    (other) => {
      Drawf.selected(other.tileX, other.tileY, other.block!, projectorSelColor.setc(baseColor).aof(Mathf.absin(4, 1)));
    });
}

/**
 * Java RegenProjector.drawPlace (RegenProjector.java L55-67): dashed range
 * SQUARE (range is in tiles here) + selected flash on every block in the
 * rect (eachBlock rect overload, BlockIndexer.java L364-385 — bounding-box
 * overlap). baseColor default = Pal.accent (L39).
 */
function regenProjectorDrawPlace(block: RegenProjectorBlock, x: number, y: number): void {
  const wx = x * tilesize + block.offset, wy = y * tilesize + block.offset;
  const size = block.range * tilesize;
  const baseColor = (block as unknown as { baseColor?: Color }).baseColor ?? Pal.accent;
  dashRect(baseColor, wx - size / 2, wy - size / 2, size, size);
  const half = size / 2;
  for (const other of world.builds()) {
    if (other.team !== Vars.player.team || other.block === null || other.block.privileged) continue;
    const h = other.hitSize() / 2;
    if (Math.abs(other.x - wx) <= half + h && Math.abs(other.y - wy) <= half + h) {
      Drawf.selected(other.tileX, other.tileY, other.block, projectorSelColor.setc(baseColor).aof(Mathf.absin(4, 1)));
    }
  }
}

/**
 * Java ForceProjector.drawPlace (ForceProjector.java L152-165): NON-dashed
 * shield polygon — 3px gray then 1px team color (sides/radius/shieldRotation).
 */
function forceProjectorDrawPlace(block: Block, x: number, y: number): void {
  const fp = block as ForceProjectorBlock;
  const wx = x * tilesize + block.offset, wy = y * tilesize + block.offset;
  Draw.color(Pal.gray);
  Lines.stroke(3);
  Lines.poly(wx, wy, fp.sides, fp.radius, fp.shieldRotation);
  Draw.color(Vars.player.team.color);
  Lines.stroke(1);
  Lines.poly(wx, wy, fp.sides, fp.radius, fp.shieldRotation);
  Draw.color();
}

/**
 * Java Radar.drawPlace (Radar.java L42-46): dashed fog-radius circle
 * (fogRadius is in TILES — ×tilesize) in Pal.accent.
 */
function radarDrawPlace(block: Block, x: number, y: number): void {
  Drawf.dashCircle(x * tilesize + block.offset, y * tilesize + block.offset, block.fogRadius * tilesize, Pal.accent);
}

/**
 * Java ShockwaveTower.drawPlace (ShockwaveTower.java L60-64): dashed range
 * circle in waveColor (default Pal.accent, L33 — no vanilla override).
 */
function shockwaveTowerDrawPlace(block: ShockwaveTowerBlock, x: number, y: number): void {
  Drawf.dashCircle(x * tilesize + block.offset, y * tilesize + block.offset, block.range, Pal.accent);
}

/** Java RepairTower.drawPlace (RepairTower.java L44-48): dashed range circle. */
function repairTowerDrawPlace(block: RepairTowerBlock, x: number, y: number): void {
  Drawf.dashCircle(x * tilesize + block.offset, y * tilesize + block.offset, block.range, Pal.placing);
}

/**
 * Java BaseTurret.drawPlace (BaseTurret.java L82-90) — dashed range circle
 * (range is already in world units) + the reduced fog-radius circle when
 * fog-of-war rules are on (only scathe sets fogRadiusMultiplier < 1 —
 * Blocks.java L5628). W12-F1 D5; shared by the RepairTurret branch (its Java
 * super call).
 */
function baseTurretDrawPlace(block: BaseTurretBlock, x: number, y: number): void {
  Drawf.dashCircle(x * tilesize + block.offset, y * tilesize + block.offset, block.range, Pal.placing);
  if (block.fogRadiusMultiplier < 0.99 && state.rules.fog) {
    Drawf.dashCircle(x * tilesize + block.offset, y * tilesize + block.offset, block.range * block.fogRadiusMultiplier, Pal.lightishGray);
  }
}

/**
 * Java ItemBridge.drawPlace (ItemBridge.java L118-143): the 4 dashed range
 * lines from the center to each side (note: Java uses x*ts WITHOUT offset
 * here — verbatim), then the auto-link rect + bridge-arrow when findLink
 * finds the last-placed bridge of this type in line/range (L126-143).
 */
function itemBridgeDrawPlace(block: ItemBridgeBlock, x: number, y: number): void {
  const range = block.range;
  for (let i = 0; i < 4; i++) {
    Drawf.dashLine(Pal.placing,
      x * tilesize + Geometry.d4x[i] * (tilesize / 2 + 2),
      y * tilesize + Geometry.d4y[i] * (tilesize / 2 + 2),
      x * tilesize + Geometry.d4x[i] * range * tilesize,
      y * tilesize + Geometry.d4y[i] * range * tilesize);
  }
  Draw.reset();

  // Java L126-143 — auto-link rect + arrow. Block-level findLink (Java
  // ItemBridge.java L167-173) = the last-placed build's own findLink
  // (lastPlacedItemBridge is keyed by this block's name, W13-F1 P1).
  const last = lastPlacedItemBridge(block);
  const link = last !== null ? last.findLink(x, y) : null;
  Draw.color(Pal.placing);
  Lines.stroke(1);
  if (link !== null && Math.abs(link.x - x) + Math.abs(link.y - y) > 1) {
    const rot = link.absoluteRelativeTo(x, y);
    const w = link.x === x ? tilesize : Math.abs(link.x - x) * tilesize - tilesize;
    const h = link.y === y ? tilesize : Math.abs(link.y - y) * tilesize - tilesize;
    Lines.rect((x + link.x) / 2 * tilesize - w / 2, (y + link.y) / 2 * tilesize - h / 2, w, h);
    Draw.rect('bridge-arrow', link.x * tilesize + Geometry.d4x[rot] * tilesize, link.y * tilesize + Geometry.d4y[rot] * tilesize, rot * 90);
  }
  Draw.reset();
}

/**
 * Java DirectionBridge.drawPlace (DirectionBridge.java L94-158 via the L160-164
 * 4-arg wrapper, line=true): dashed input-link lines + Pal.place squares for
 * every same-type facing bridge found backwards on the 3 non-opposite sides,
 * then the forward output-link dashed line (always, line=true) up to the
 * first same-type bridge, with a Pal.accent square on it when found.
 * DuctBridge and DirectionLiquidBridge inherit this (duct-bridge,
 * reinforced-bridge-conduit).
 */
function directionBridgeDrawPlace(block: DirectionBridgeBlock, x: number, y: number, rotation: number): void {
  const range = block.range;
  let length = range;

  // find input links (L96-124)
  for (let d = 0; d < 4; d++) {
    if (d === (rotation + 2) % 4) continue;

    const dx = Geometry.d4x[d], dy = Geometry.d4y[d];

    for (let i = 1; i <= range; i++) {
      const other = world.tile(x - dx * i, y - dy * i);
      if (other !== null && other.build instanceof DirectionBridgeBuild && other.build.block === block && other.build.team === Vars.player.team) {
        if (other.build.rotation === d) {
          const from = other.build;
          Drawf.dashLine(Pal.place,
            from.x + dx * (tilesize / 2 + 2),
            from.y + dy * (tilesize / 2 + 2),
            from.x + dx * i * tilesize,
            from.y + dy * i * tilesize);
          Drawf.square(from.x, from.y, from.block!.size * tilesize / 2 + 2.5, 0, Pal.place);
        }
        // always stop when a bridge is encountered — it blocks incoming links
        break;
      }
    }
  }

  // find the output link (L126-136)
  let found: Building | null = null;
  const dx = Geometry.d4x[rotation], dy = Geometry.d4y[rotation];
  for (let i = 1; i <= range; i++) {
    const other = world.tile(x + dx * i, y + dy * i);
    if (other !== null && other.build instanceof DirectionBridgeBuild && other.build.block === block && other.build.team === Vars.player.team) {
      length = i;
      found = other.build;
      break;
    }
  }

  // line == true from the 4-arg wrapper → the output line always draws (L138-145)
  Drawf.dashLine(Pal.placing,
    x * tilesize + dx * (tilesize / 2 + 2),
    y * tilesize + dy * (tilesize / 2 + 2),
    x * tilesize + dx * length * tilesize,
    y * tilesize + dy * length * tilesize);

  if (found !== null) {
    // line == true → the 4-arg square (rotation 0, Pal.accent default) (L147-155)
    Drawf.square(found.x, found.y, found.block!.size * tilesize / 2 + 2.5, 0);
  }
}

/**
 * Java Drill.drawPlanConfig (Drill.java L100-111): tints the mine item onto
 * the ghost plan (called from Block.drawPlanRegion → drawPlanConfig).
 */
export function drillDrawPlanConfig(block: Block, x: number, y: number): void {
  // Java: if(!plan.worldContext) return — the port's plans have no
  // worldContext flag (always true in practice for the ghost draw path).
  const tile = world.tile(x, y);
  if (tile === null) return;

  countOre(block, tile);
  if (drillReturnItem === null || st<DrillStats>(block).drawMineItem === false) return;

  const itemRegion = drillItemRegion(block);
  if (itemRegion === null) return;
  Draw.tint(drillReturnItem.color);
  Draw.rect(itemRegion, x * tilesize + block.offset, y * tilesize + block.offset); // plan.drawx()/drawy()
  Draw.color();
}

/**
 * Block.drawPlace dispatch (Java virtual call, DesktopInput.java L211 /
 * MobileInput.java L444). The port's Block class has no drawPlace method
 * (block.ts is lead-owned), so placement-time overlays are dispatched here by
 * content family — subclasses inherit exactly like Java (BurstDrill → Drill,
 * Fracker → SolidPump, AttributeCrafter checks displayEfficiency itself).
 */
export function drawBlockPlace(block: Block, x: number, y: number, rotation: number, valid: boolean): void {
  // Java BeamDrill.drawPlace (L137) and WallCrafter.drawPlace (L130) never
  // call super.drawPlace/drawPotentialLinks — no power-link preview for
  // those families (W13-R3 D1: the unconditional dispatch drew spurious
  // node lasers + Pal.place squares during plasma-bore/cliff-crusher
  // placement, polluting the bore's dashed-line preview).
  if (!(block instanceof BeamDrillBlock) && !(block instanceof WallCrafterBlock)) {
    drawPowerBlockPlace(block, x, y, rotation, valid); // W12-A3c P1: PowerNode/BeamNode drawPlace + Block.drawPotentialLinks (Block.java L491-529)
  }
  if (block instanceof BeamDrillBlock) {
    beamDrillDrawPlace(block, x, y, rotation, valid);
  } else if (block instanceof GenericDrill) {
    drillDrawPlace(block, x, y, rotation, valid);
  } else if (block instanceof WallCrafterBlock) {
    wallCrafterDrawPlace(block, x, y, rotation, valid);
  } else if (block instanceof FrackerBlock) {
    // Fracker does not override drawPlace — inherits SolidPump.drawPlace
    solidPumpDrawPlace(block, x, y, rotation, valid);
  } else if (block instanceof SolidPumpBlock) {
    solidPumpDrawPlace(block, x, y, rotation, valid);
  } else if (block instanceof AttributeCrafter) {
    attributeCrafterDrawPlace(block, x, y, rotation, valid);
  } else if (block instanceof PumpBlock) {
    pumpDrawPlace(block, x, y, rotation, valid);
  } else if (block instanceof RepairTurretBlock) {
    // Java RepairTurret.drawPlace (RepairTurret.java L95-99): super call
    // (BaseTurret range + fog circles) + the repairRadius accent circle.
    // MUST precede the BaseTurretBlock branch (subclass — W13-R3 D11).
    baseTurretDrawPlace(block, x, y);
    Drawf.dashCircle(x * tilesize + block.offset, y * tilesize + block.offset, (block as RepairTurretBlock).repairRadius, Pal.accent);
  } else if (block instanceof BaseTurretBlock) {
    // Java: BaseTurret.drawPlace (BaseTurret.java L82-90). W12-F1 D5.
    // Java Turret.drawPlace (Turret.java L249-255) adds a minRange circle when
    // drawMinRange is set — default false and no vanilla turret enables it, so
    // it is not ported.
    baseTurretDrawPlace(block, x, y);
  } else if (block instanceof ThermalGeneratorBlock) {
    // Java: ThermalGenerator.drawPlace (ThermalGenerator.java L60-66) —
    // efficiency percent = sumAttribute * 100 * displayEfficiencyScale (NOT
    // divided by size², unlike AttributeCrafter/SolidPump). W12-F1 D5.
    if ((block as ThermalGeneratorBlock).displayEfficiency !== false) {
      drawPlaceText(bundleFormatFloat('bar.efficiency',
        block.sumAttribute((block as ThermalGeneratorBlock).attribute, x, y) * 100 * ((block as ThermalGeneratorBlock).displayEfficiencyScale ?? 1), 1),
        block, x, y, valid);
    }
  } else if (block instanceof DirectionBridgeBlock) {
    // W13-R3 D11: DirectionBridge.drawPlace (duct-bridge +
    // reinforced-bridge-conduit; DuctBridge/DirectionLiquidBridge inherit).
    // MUST precede ItemBridgeBlock (subclass).
    directionBridgeDrawPlace(block, x, y, rotation);
  } else if (block instanceof ItemBridgeBlock) {
    // W13-R3 D11: ItemBridge.drawPlace (bridge-conveyor, phase-conveyor,
    // bridge-conduit, phase-conduit — BufferedItemBridge/LiquidBridge inherit).
    itemBridgeDrawPlace(block, x, y);
  } else if (block instanceof MendProjectorBlock) {
    // W13-R3 D11: MendProjector.drawPlace (mender, mend-projector).
    projectorDrawPlace(block, x, y, (block as MendProjectorBlock).baseColor, false);
  } else if (block instanceof OverdriveProjectorBlock) {
    // W13-R3 D11: OverdriveProjector.drawPlace (overdrive-projector, -dome).
    projectorDrawPlace(block, x, y, (block as OverdriveProjectorBlock).baseColor, true);
  } else if (block instanceof RegenProjectorBlock) {
    // W13-R3 D11: RegenProjector.drawPlace (regen-projector).
    regenProjectorDrawPlace(block, x, y);
  } else if (block instanceof ForceProjectorBlock) {
    // W13-R3 D11: ForceProjector.drawPlace (force-projector).
    forceProjectorDrawPlace(block, x, y);
  } else if (block instanceof RadarBlock) {
    // W13-R3 D11: Radar.drawPlace (radar).
    radarDrawPlace(block, x, y);
  } else if (block instanceof ShockwaveTowerBlock) {
    // W13-R3 D11: ShockwaveTower.drawPlace (shockwave-tower).
    shockwaveTowerDrawPlace(block, x, y);
  } else if (block instanceof RepairTowerBlock) {
    // W13-R3 D11: RepairTower.drawPlace (unit-repair-tower).
    repairTowerDrawPlace(block, x, y);
  } else if (block instanceof UnitAssemblerBlock) {
    // W27-D1R: Java UnitAssembler.drawPlace (UnitAssembler.java L86-98) —
    // the dashed construction-area rect (accent when placeable, red when
    // invalid). The super.drawPlace chain (Block.drawPotentialLinks) is the
    // unconditional drawPowerBlockPlace call above, so this branch carries
    // only the area overlay. UnitAssemblerBlock/UnitAssemblerModuleBlock are
    // PayloadBlockDef siblings — disjoint from every other branch here.
    assemblerDrawPlace(block, x, y, rotation, valid);
  } else if (block instanceof UnitAssemblerModuleBlock) {
    // W27-D1R: Java UnitAssemblerModule.drawPlace (UnitAssemblerModule.java
    // L39-46) — draws the construction area of the assembler this module
    // would link to (findAssemblerLink); no overlay when unlinked (Java:
    // link == null → nothing drawn, module placement itself is gated by
    // unitAssemblerModuleCanPlaceOn).
    assemblerModuleDrawPlace(block, x, y, rotation);
  }
  // Java base Block.drawPlace (drawPotentialLinks + drawOverlay) is a no-op in
  // the port — see W12-A4.md. Remaining unported drawPlace families (W13-R3
  // D11): BaseShield (editorOnly — not player-placeable), LightBlock,
  // MassDriver, CoreBlock, LogicBlock, PayloadConveyor/PayloadMassDriver,
  // UnitCargoLoader, GenericCrafter.drawOverlay.
}

// ===========================================================================
// GenericCrafter (+ AttributeCrafter, Separator, HeatCrafter approximations)
// ===========================================================================

export class GenericCrafterBuild extends BehaviorBuild {
  /** Java field `progress` (renamed: Building.progress() is a method in the port). */
  progressv = 0;
  /** Java field `totalProgress` (renamed: Building.totalProgress() is a method in the port). */
  totalProgressv = 0;
  /** Java field `warmup` (renamed: Building.warmup() is a method in the port). */
  warmupv = 0;

  get craftTime(): number {
    return st<GenericCrafterStats>(this.block).craftTime ?? 80;
  }

  get outputItems(): ItemStack[] | null {
    const stats = st<GenericCrafterStats>(this.block);
    if (stats.outputItems != null) return stats.outputItems;
    if (stats.outputItem != null) return [stats.outputItem];
    return null;
  }

  get outputLiquids(): LiquidStackDef[] | null {
    const stats = st<GenericCrafterStats>(this.block);
    if (stats.outputLiquids != null) return stats.outputLiquids;
    if (stats.outputLiquid != null) return [stats.outputLiquid];
    return null;
  }

  shouldConsume(): boolean {
    if (this.outputItems !== null) {
      for (const output of this.outputItems) {
        // Java v160.8 GenericCrafter.java L208: scaleOutput(output.amount) —
        // scaled-yield crafters (outputScale) gate on the SCALED output count.
        if (this.items!.get(output.item) + this.scaleOutput(output.amount) > this.block.itemCapacity) {
          return false;
        }
      }
    }

    const outputs = this.outputLiquids;
    if (outputs !== null && st<GenericCrafterStats>(this.block).ignoreLiquidFullness !== true) {
      let allFull = true;
      for (const output of outputs) {
        if (this.liquids!.get(output.liquid) >= this.block.liquidCapacity - 0.001) {
          if (st<GenericCrafterStats>(this.block).dumpExtraLiquid !== true) {
            return false;
          }
        } else {
          allFull = false;
        }
      }
      if (allFull) return false;
    }

    return this.enabled;
  }

  updateTile(): void {
    const stats = st<GenericCrafterStats>(this.block);

    if (this.efficiency > 0) {
      this.progressv += this.getProgressIncrease(this.craftTime);
      this.warmupv = approachDelta(this.warmupv, this.warmupTarget(), stats.warmupSpeed ?? 0.019);

      // continuously output based on efficiency
      if (this.outputLiquids !== null) {
        const inc = this.getProgressIncrease(1);
        for (const output of this.outputLiquids) {
          this.handleLiquid(this, output.liquid, Math.min(output.amount * inc, this.block.liquidCapacity - this.liquids!.get(output.liquid)));
        }
      }

      // Java: wasVisible && Mathf.chanceDelta(updateEffectChance) — NO
      // efficiency factor in v159.7 (GenericCrafter.java L249-251; spread is
      // size * updateEffectSpread, default 4 — W13-R3 D9).
      const updateChance = (stats.updateEffectChance ?? 0);
      if (this.wasVisible && updateChance > 0 && Math.random() < updateChance * Time.delta) {
        runEffect(stats.updateEffect, this.x + randomRange(this.block.size * 4), this.y + randomRange(this.block.size * 4));
      }
    } else {
      this.warmupv = approachDelta(this.warmupv, 0, stats.warmupSpeed ?? 0.019);
    }

    this.totalProgressv += this.warmupv * Time.delta;

    if (this.progressv >= 1) {
      this.craft();
    }

    this.dumpOutputs();
  }

  /** AttributeCrafter multiplier: baseEfficiency + boost (0 when no attribute stat). */
  attrsum = 0;

  /** Java v160.8 GenericCrafterBuild.outputAccumulator (GenericCrafter.java
   *  L191): fractional output carry per outputItems entry — crafters with a
   *  non-integer scaled yield (e.g. silicon-crucible 8×(1+0.15·heat)) bank
   *  fractions and emit whole items when they accumulate. Not persisted
   *  (Java write/read never touch it). */
  outputAccumulator: number[] | null = null;

  /** Java v160.8 GenericCrafter.java L304-306 — scaleOutput hook: base class
   *  returns the amount unchanged; the AttributeCrafterBuild override
   *  (AttributeCrafter.java L109-111) scales by outputMultiplier() when the
   *  block's outputScale > 0. The port merges AttributeCrafterBuild into this
   *  class (see attrsum below), so both branches live here. */
  scaleOutput(amount: number): number {
    const stats = st<GenericCrafterStats>(this.block);
    if (stats.attribute != null && (stats.outputScale ?? 0) > 0) {
      return amount * this.outputMultiplier();
    }
    return amount;
  }

  /** Java v160.8 AttributeCrafter.java L95-97 — outputMultiplier(): the yield
   *  multiplier (baseEfficiency + min(maxBoost, outputScale·attrsum) + env). */
  outputMultiplier(): number {
    const stats = st<GenericCrafterStats>(this.block);
    if (stats.attribute == null) return 1;
    return (stats.baseEfficiency ?? 1) + Math.min(stats.maxBoost ?? 1, (stats.outputScale ?? 0) * this.attrsum)
      + state.envAttrs.get(stats.attribute);
  }

  getProgressIncrease(baseTime: number): number {
    const stats = st<GenericCrafterStats>(this.block);
    // Java v159.7/v160.8 GenericCrafter.java L272-286 (gap-filled in the v160.8
    // pass — the port previously relied on shouldConsume alone): limit progress
    // by the maximum amount of liquid it can produce; v160.8 scales the output
    // amount through scaleOutput.
    if (stats.ignoreLiquidFullness === true) {
      return super.getProgressIncrease(baseTime) * this.efficiencyMultiplier();
    }

    let scaling = 1;
    let max = 1;
    if (this.outputLiquids !== null) {
      max = 0;
      for (const s of this.outputLiquids) {
        const value = (this.block.liquidCapacity - this.liquids!.get(s.liquid)) / (this.scaleOutput(s.amount) * this.edelta());
        scaling = Math.min(scaling, value);
        max = Math.max(max, value);
      }
    }

    // when dumping excess take the maximum value instead of the minimum
    return super.getProgressIncrease(baseTime) * (stats.dumpExtraLiquid === true ? Math.min(max, 1) : scaling) * this.efficiencyMultiplier();
  }

  efficiencyMultiplier(): number {
    const stats = st<GenericCrafterStats>(this.block);
    if (stats.attribute == null) return 1;
    // Java: baseEfficiency + min(maxBoost, boostScale*attrsum) + attribute.env()
    // (AttributeCrafter.java L69-71). The env term is the live environmental
    // attribute (Attribute.env() = state.envAttrs.get, Attribute.java L29-34) —
    // e.g. Erekir's defaultAttributes heat=0.8 (Planets.java L72) makes the
    // silicon crucible craft at 1.8× on every Erekir sector (W13-R3 D3).
    // drawPlace/canPlaceOn correctly EXCLUDE the env term — Java matches there.
    return (stats.baseEfficiency ?? 1) + Math.min(stats.maxBoost ?? 1, (stats.boostScale ?? 1) * this.attrsum)
      + state.envAttrs.get(stats.attribute);
  }

  efficiencyScale(): number {
    const stats = st<GenericCrafterStats>(this.block);
    if (stats.attribute != null && stats.scaleLiquidConsumption === true) {
      return this.efficiencyMultiplier();
    }
    return super.efficiencyScale();
  }

  onProximityUpdate(): void {
    super.onProximityUpdate();
    const stats = st<GenericCrafterStats>(this.block);
    if (stats.attribute != null) {
      this.attrsum = this.block.sumAttribute(stats.attribute, this.tile!.x, this.tile!.y);
    }
  }

  warmupTarget(): number {
    return 1;
  }

  craft(): void {
    this.consume();

    if (this.outputItems !== null) {
      // Java v160.8 GenericCrafter.java L310-325: fractional-output
      // accumulator — scale each output, floor the banked value and offload
      // that many items (replaces the plain `for i < output.amount` loop).
      // Instantiated here instead of created() because outputItems may change
      // at runtime (Java comment, L312-314).
      if (this.outputAccumulator === null || this.outputAccumulator.length !== this.outputItems.length) {
        this.outputAccumulator = new Array<number>(this.outputItems.length).fill(0);
      }
      for (let i = 0; i < this.outputItems.length; i++) {
        const output = this.outputItems[i];

        this.outputAccumulator[i] += this.scaleOutput(output.amount);
        const floored = Math.floor(this.outputAccumulator[i]);
        this.outputAccumulator[i] -= floored;

        for (let j = 0; j < floored; j++) {
          this.offload(output.item);
        }
      }
    }

    // Java: if(wasVisible){ craftEffect.at(x, y) } (GenericCrafter.java
    // L312-314 — W13-R3 D9).
    if (this.wasVisible) {
      runEffect(st<GenericCrafterStats>(this.block).craftEffect, this.x, this.y);
    }
    this.progressv %= 1;
  }

  dumpOutputs(): void {
    if (this.outputItems !== null && this.timer(Timers.dump, 5 / this.timeScaleValue())) {
      for (const output of this.outputItems) {
        // Java v160.8 GenericCrafter.java L338-341: dump up to the SCALED
        // output count per tick (>= 1), stopping at the first full output.
        const amount = Math.max(1, Math.round(this.scaleOutput(output.amount)));
        for (let i = 0; i < amount; i++) {
          if (!this.dump(output.item)) break;
        }
      }
    }

    if (this.outputLiquids !== null) {
      const stats = st<GenericCrafterStats>(this.block);
      for (let i = 0; i < this.outputLiquids.length; i++) {
        const dir = stats.liquidOutputDirections != null && stats.liquidOutputDirections.length > i ? stats.liquidOutputDirections[i] : -1;
        this.dumpLiquid(this.outputLiquids[i].liquid, 2, dir);
      }
    }
  }

  progressValue(): number {
    return Mathf.clamp(this.progressv);
  }

  getMaximumAccepted(_item: Item): number {
    return this.block.itemCapacity;
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    if (this.warmupv > 0.01) {
      const lights = findRegion(`${this.block.name}-lights`);
      if (lights !== null) Draw.rect(lights, this.x, this.y);
    }
  }

  /** Java GenericCrafterBuild display accessors. */
  override progress(): number {
    return this.progressv;
  }

  override totalProgress(): number {
    return this.totalProgressv;
  }

  override warmup(): number {
    return this.warmupv;
  }

  write(write: Writes): void {
    // Java GenericCrafterBuild.write: progress + warmup only (totalProgress is
    // runtime state and does NOT persist); cultivator writes an extra 0 float.
    write.f(this.progressv);
    write.f(this.warmupv);
    if (legacyReadWarmupBlocks.has(this.block.name)) write.f(0);
  }

  read(read: Reads, _revision: number): void {
    this.progressv = read.f();
    this.warmupv = read.f();
    if (legacyReadWarmupBlocks.has(this.block.name)) read.f();
    this.totalProgressv = 0;
  }
}

// ===========================================================================
// Separator (random-output crafter) — full behavior
// ===========================================================================

export class SeparatorBuild extends GenericCrafterBuild {
  /** Java SeparatorBuild.seed (Mathf.randomSeed chain index). */
  seed = 0;

  version(): number {
    return 1;
  }

  created(): void {
    // Java SeparatorBuild.created (Separator.java L82-84): seed initialized
    // from the tile position via the randomSeed INT overload — a per-build
    // deterministic chain start (2147483646 = Integer.MAX_VALUE - 1).
    this.seed = randomSeedInt(this.tile!.pos(), 0, 2147483646);
  }

  override shouldConsume(): boolean {
    // Java SeparatorBuild.shouldConsume (Separator.java L92-101): the total
    // item count EXCLUDING the ConsumeItems input buffer must stay under
    // capacity — "very inefficient way of allowing separators to ignore input
    // buffer storage": the consumed input item may pile up to itemCapacity
    // without stalling the separator (the port previously inherited the
    // GenericCrafter gate, which has no outputItems and thus never blocked).
    let total = this.items!.total;
    const consItems = this.block.findConsumer((c) => c instanceof ConsumeItems) as ConsumeItems | undefined;
    if (consItems != null) {
      for (const stack of consItems.items) {
        total -= this.items!.get(stack.item);
      }
    }
    return total < this.block.itemCapacity && this.enabled;
  }

  write(write: Writes): void {
    // Java SeparatorBuild extends Building (NOT GenericCrafterBuild): the
    // chunk is exactly progress + warmup + seed (no GenericCrafter fields).
    write.f(this.progressv);
    write.f(this.warmupv);
    write.i(this.seed);
  }

  read(read: Reads, revision: number): void {
    this.progressv = read.f();
    this.warmupv = read.f();
    if (revision === 1) this.seed = read.i();
  }

  updateTile(): void {
    // Java SeparatorBuild.updateTile (Separator.java L114-141) — does NOT
    // run the GenericCrafter path: warmup is lerpDelta(0.02) (L121/L123), not
    // approachDelta(warmupSpeed=0.019), totalProgress accumulates FIRST
    // (L116), and there is no updateEffect/outputLiquid handling.
    this.totalProgressv += this.warmupv * this.delta();

    if (this.efficiency > 0) {
      this.progressv += this.getProgressIncrease(this.craftTime);
      this.warmupv = lerpDelta(this.warmupv, 1, 0.02); // Java L121
    } else {
      this.warmupv = lerpDelta(this.warmupv, 0, 0.02); // Java L123
    }

    if (this.progressv >= 1) {
      this.craft(); // seeded output + progress %= 1 (below)
    }

    // Java L139-140: dump ANY item on the dump timer — produced items that
    // found no adjacent acceptor fell back to inventory (BuildingComp.offload
    // L1007-1022) and MUST be re-dumped, or they stick forever (dumpOutputs
    // no-ops for separators: no outputItems/outputLiquids — W13-R3 D6).
    if (this.timer(Timers.dump, 5 / this.timeScaleValue())) {
      this.dump();
    }
  }

  craft(): void {
    // Java SeparatorBuild.updateTile (Separator.java L140-163): the output is
    // picked through the SEEDED chain — `int i = Mathf.randomSeed(seed++, 0,
    // sum - 1)` (arc Mathf.randomSeed INT overload, inclusive range — port
    // randomSeedInt, bit-exact), then the first result whose [count,
    // count+amount) window contains i. NO craftEffect/updateEffect (Separator
    // extends Block, not GenericCrafter — W13-F1 finding), and the item is
    // only offloaded while under capacity (L160-162). Empty results would be
    // an IllegalArgumentException in Java — degenerate data no-ops here.
    const stats = st<GenericCrafterStats & { results?: ItemStack[] }>(this.block);
    const results = stats.results ?? [];

    let sum = 0;
    for (const stack of results) sum += stack.amount;

    if (sum > 0) {
      const i = randomSeedInt(this.seed++, 0, sum - 1);
      let count = 0;
      let item: Item | null = null;
      for (const stack of results) {
        if (i >= count && i < count + stack.amount) {
          item = stack.item;
          break;
        }
        count += stack.amount;
      }

      this.consume();

      // Java L160-162: only offload while this item is under capacity.
      if (item !== null && this.items!.get(item) < this.block.itemCapacity) {
        this.offload(item);
      }
    }

    this.progressv %= 1;
  }

  override canDump(_to: Building, item: Item): boolean {
    // Java SeparatorBuild.canDump (Separator.java L176-179): never dump the
    // consumed input item back out (disassembler keeps its scrap).
    return !this.block!.consumesItem(item);
  }
}

// ===========================================================================
// Pump (mechanical/rotary/impulse + reinforced)
// ===========================================================================

export class PumpBuild extends BehaviorBuild {
  /** Java field `warmup` (renamed: Building.warmup() is a method in the port). */
  warmupv = 0;
  /** Java field `totalProgress` (renamed: Building.totalProgress() is a method in the port). */
  totalProgressv = 0;
  consTimer = 0;
  amount = 0;
  liquidDrop: Liquid | null = null;

  shouldConsume(): boolean {
    return this.liquidDrop !== null && this.liquids!.get(this.liquidDrop) < this.block.liquidCapacity - 0.01 && this.enabled;
  }

  pickedUp(): void {
    this.amount = 0;
  }

  onProximityUpdate(): void {
    super.onProximityUpdate();

    this.amount = 0;
    this.liquidDrop = null;

    const tiles: Tile[] = [];
    this.tile.getLinkedTilesArray(tiles);
    for (const other of tiles) {
      const drop = (other.floor as unknown as { liquidDrop?: Liquid | null }).liquidDrop ?? null;
      if (drop !== null) {
        this.liquidDrop = drop;
        this.amount += (other.floor as unknown as { liquidMultiplier?: number }).liquidMultiplier ?? 1;
      }
    }
  }

  updateTile(): void {
    const stats = st<PumpStats>(this.block);
    const pumpAmount = stats.pumpAmount ?? 0.2;
    const consumeTime = stats.consumeTime ?? 300;

    if (this.efficiency > 0 && this.liquidDrop !== null) {
      const maxPump = Math.min(this.block.liquidCapacity - this.liquids!.get(this.liquidDrop), this.amount * pumpAmount * this.edelta());
      this.liquids!.add(this.liquidDrop, maxPump);

      // does nothing for most pumps, as those do not require items.
      if ((this.consTimer += this.delta()) >= consumeTime) {
        this.consume();
        this.consTimer %= 1;
      }

      this.warmupv = approachDelta(this.warmupv, maxPump > 0.001 ? 1 : 0, stats.warmupSpeed ?? 0.019);
    } else {
      this.warmupv = approachDelta(this.warmupv, 0, stats.warmupSpeed ?? 0.019);
    }

    this.totalProgressv += this.warmupv * Time.delta;

    if (this.liquidDrop !== null) {
      this.dumpLiquid(this.liquidDrop);
    }
  }

  progressValue(): number {
    return Mathf.clamp(this.consTimer / (st<PumpStats>(this.block).consumeTime ?? 300));
  }

  draw(): void {
    // Java: PumpBuild.draw = drawer.draw = DrawMulti(DrawDefault,
    // DrawPumpLiquid) (Pump.java L24, L117-119; DrawPumpLiquid.java L13-18):
    // base region + liquid fill keyed on the pumped liquid. Pumps have NO
    // -rotator sprite in v159.7 (only -liquid) — the previous rotator draw
    // was dead code (and spun 24x too fast). W12-F1 D4c.
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);

    if (this.liquidDrop !== null) {
      // Java DrawPumpLiquid.draw: Drawf.liquid(liquid, x, y,
      //   liquids.get(liquidDrop) / liquidCapacity, liquidDrop.color)
      const liquidRegion = findRegion(`${this.block.name}-liquid`);
      if (liquidRegion !== null) {
        Drawf.liquid(liquidRegion, this.x, this.y,
          this.liquids!.get(this.liquidDrop) / this.block.liquidCapacity, this.liquidDrop.color);
      }
    }
  }

  override warmup(): number {
    return this.warmupv;
  }
}

// ===========================================================================
// SolidPump (water-extractor)
// ===========================================================================

export class SolidPumpBuild extends PumpBuild {
  pumpTime = 0;
  validTiles = 0;
  boost = 0;
  /** Java field `lastPump` (SolidPump.java L95) — pumpspeed bar source
   *  (setBars L55-58: lastPump * 60, fill warmup * efficiency). */
  lastPump = 0;

  get result(): Liquid | null {
    return resolveLiquid(st<SolidPumpStats>(this.block).result ?? null);
  }

  shouldConsume(): boolean {
    const res = this.result;
    return res !== null && this.liquids!.get(res) < this.block.liquidCapacity - 0.01;
  }

  /** Java SolidPumpBuild.drawCracks (SolidPump.java L97) — EMPTY override
   *  (cracks live inside draw(); BlockRenderer's outer virtual call is a
   *  no-op — W12-R9b C8). FrackerBuild inherits it through SolidPumpBuild. */
  drawCracks(): void {}

  updateTile(): void {
    const stats = st<SolidPumpStats>(this.block);
    const res = this.result;
    this.liquidDrop = res;
    if (res === null) return;

    // Java L124 (SolidPump.java): fraction = validTiles + boost +
    // (attribute == null ? 0 : attribute.env()) — the env term is the live
    // environmental attribute value (Attribute.env() = state.envAttrs.get,
    // Attribute.java L29-34; e.g. oil sand under a slag field). W12-R9b N4.
    const attr = stats.attribute ?? null;
    const fraction = Math.max(this.validTiles + this.boost + (attr != null ? state.envAttrs.get(attr) : 0), 0);

    if (this.efficiency > 0 && this.liquids!.get(res) < this.block.liquidCapacity - 0.001) {
      const maxPump = Math.min(
        this.block.liquidCapacity - this.liquids!.get(res),
        (stats.pumpAmount ?? 0.2) * this.delta() * fraction * this.efficiency
      );
      this.liquids!.add(res, maxPump);
      this.lastPump = maxPump / Time.delta; // Java L129
      this.warmupv = Mathf.lerpDelta(this.warmupv, 1, 0.02);
      // Java L131-132: Mathf.chance(delta() * updateEffectChance) →
      // updateEffect.at(x + range(size*2), y + range(size*2)) — oil-extractor
      // puffs 'pulverize' at 0.05 (Blocks.java L2968-2969); Fx.none default.
      if (Math.random() < this.delta() * (stats.updateEffectChance ?? 0.02)) {
        runEffect(stats.updateEffect ?? 'none',
          this.x + randomRange(this.block.size * 2),
          this.y + randomRange(this.block.size * 2));
      }
    } else {
      this.warmupv = Mathf.lerpDelta(this.warmupv, 0, 0.02);
      this.lastPump = 0; // Java L135
    }

    this.pumpTime += this.warmupv * this.edelta();

    this.dumpLiquid(res);
  }

  onProximityUpdate(): void {
    super.onProximityUpdate();

    const stats = st<SolidPumpStats>(this.block);
    const attr = stats.attribute ?? null;
    this.boost = attr != null ? this.block.sumAttribute(attr, this.tile!.x, this.tile!.y) / this.block.size / this.block.size : 0;
    this.validTiles = 0;
    const tiles: Tile[] = [];
    this.tile.getLinkedTilesArray(tiles);
    for (const other of tiles) {
      // SolidPump.canPump: solid (non-liquid) floor
      if ((other.floor as unknown as { isLiquid?: boolean }).isLiquid !== true) {
        this.validTiles += (stats.baseEfficiency ?? 1) / (this.block.size * this.block.size);
      }
    }
    this.liquidDrop = this.result;
  }

  draw(): void {
    // Java: SolidPumpBuild.draw (SolidPump.java L105-114) — 1:1 (W12-F1 D4b
    // + D16): region → cracks sandwich → liquid fill → spinSprite rotator → top.
    if (!canDraw()) return;

    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);

    Draw.z(Layer.blockCracks);
    drawDefaultCracks(this);
    Draw.z(Layer.blockAfterCracks);

    const res = this.result;
    if (res !== null) {
      // Java L111: Drawf.liquid(liquidRegion, x, y, liquids.get(result) /
      // liquidCapacity, result.color) — liquidRegion is LiquidBlock's "@-liquid".
      const liquidRegion = findRegion(`${this.block.name}-liquid`);
      if (liquidRegion !== null) {
        Drawf.liquid(liquidRegion, this.x, this.y,
          this.liquids!.get(res) / this.block.liquidCapacity, res.color);
      }
    }

    const rotator = findRegion(`${this.block.name}-rotator`);
    if (rotator !== null) {
      Drawf.spinSprite(rotator, this.x, this.y, this.pumpTime * (st<SolidPumpStats>(this.block).rotateSpeed ?? 1)); // Java L112
    }

    const top = findRegion(`${this.block.name}-top`);
    if (top !== null) Draw.rect(top, this.x, this.y);
  }
}

// ===========================================================================
// WallCrafter (cliff-crusher) — mines facing wall tiles into items
// ===========================================================================

export class WallCrafterBuild extends BehaviorBuild {
  /** Java field `time` (renamed: Building.progress() is a method in the port). */
  progressv = 0;
  /** Java field `warmup` (renamed: Building.warmup() is a method in the port). */
  warmupv = 0;
  /** Java field `totalTime` — the rotator spin source (draw L243). */
  timeDrilled = 0;
  /** Java field `lastEfficiency` (WallCrafter.java L186) — the drillspeed bar
   *  source (setBars "drillspeed": lastEfficiency * 60 / drillTime, fill warmup). */
  lastEfficiency = 0;

  get output(): Item | null {
    const o = st<WallCrafterStats>(this.block).output ?? null;
    if (o === null) return null;
    return typeof o === 'string' ? content.getByName<Item>(ContentType.item, o) : o;
  }

  get drillTime(): number {
    // Defensive (W26-B): drillTime must stay a positive finite divisor —
    // progressValue divides by it and the hud drillspeed bar computes
    // lastEfficiency * 60 / drillTime (0 → "Infinity", NaN → "NaN").
    const t = st<WallCrafterStats>(this.block).drillTime ?? 300;
    return t > 0 && Number.isFinite(t) ? t : 300;
  }

  /** Java WallCrafter.init() L119-122: hasLiquidBooster = findConsumer(
   *  f -> f instanceof ConsumeLiquidBase && f.booster) != null — computed at
   *  block init there; derived per-build here (consumers are fixed after
   *  content load, same result). No vanilla cliff crusher has one. */
  private hasLiquidBooster(): boolean {
    return this.block.findConsumer((c) => c instanceof ConsumeLiquidBase && c.booster) != null;
  }

  /** Java WallCrafterBuild.shouldConsume (L225-227): the OUTPUT item count,
   *  not items.total — the graphite booster's items must not stall production. */
  shouldConsume(): boolean {
    const out = this.output;
    return out !== null && this.items!.get(out) < this.block.itemCapacity;
  }

  updateTile(): void {
    // Java: WallCrafterBuild.updateTile (WallCrafter.java L186-223) — 1:1
    // (W12-R9b N3; the old port produced at a flat rate from a binary
    // facing-wall check, ignoring wall count/attribute and both boosters).
    const stats = st<WallCrafterStats>(this.block);
    const wc = this.block as unknown as WallCrafterBlock;
    const cons = this.shouldConsume();
    const itemValid = wc.itemConsumer != null && wc.itemConsumer.efficiency(this) > 0;

    this.warmupv = approachDelta(this.warmupv, this.efficiency > 0 ? 1 : 0, 1 / 40); // Java L193
    const dx = Geometry.d4x[this.rotation] * 0.5, dy = Geometry.d4y[this.rotation] * 0.5;

    const eff = wallCrafterGetEfficiency(this.block, this.tile!.x, this.tile!.y, this.rotation,
      (dest) => {
        // Java L197-205: mineWallSmall puffs (colored by the wall's mapColor)
        // on the facing wall columns while producing.
        if (this.wasVisible && cons && Math.random() < (stats.updateEffectChance ?? 0.02) * this.warmupv * Time.delta) {
          runEffect(stats.updateEffect ?? 'mineWallSmall',
            dest.worldx() + randomRange(3) - dx * Vars.tilesize,
            dest.worldy() + randomRange(3) - dy * Vars.tilesize,
            0, dest.block.mapColor.packRgba());
        }
      }) *
      // Java L206: liquid booster scales by optionalEfficiency when one exists
      Mathf.lerp(1, stats.liquidBoostIntensity ?? 1.6, this.hasLiquidBooster() ? this.optionalEfficiency : 0) *
      // Java L207: item booster applies its full intensity while valid
      (itemValid ? (stats.itemBoostIntensity ?? 1.6) : 1);

    // Java L209-211: consume one boost item every boostItemUseTime while it
    // actually contributes.
    if (itemValid && eff * this.efficiency > 0 && this.timer(Timers.use, (stats.boostItemUseTime ?? 120) / this.timeScaleValue())) {
      this.consume();
    }

    this.lastEfficiency = eff * this.timeScaleValue() * this.efficiency; // Java L213

    if (cons) {
      // Java L215-218: time += edelta() * eff; one output item per drillTime.
      this.progressv += this.edelta() * eff;
      if (this.progressv >= this.drillTime) {
        this.offload(this.output!);
        this.progressv %= this.drillTime;
      }
    }

    // Java L220: totalTime += edelta() * warmup * (eff <= 0 ? 0 : 1)
    this.timeDrilled += this.edelta() * this.warmupv * (eff <= 0 ? 0 : 1);

    // Java L222-223: dump(output) every dumpTime
    if (this.timer(Timers.dump, 5 / this.timeScaleValue())) {
      this.dump(this.output);
    }
  }

  progressValue(): number {
    // Defensive (W26-B): see DrillBuild.progressValue — NaN progressv guard.
    return Number.isFinite(this.progressv) ? Mathf.clamp(this.progressv / this.drillTime) : 0;
  }

  draw(): void {
    // Java: WallCrafterBuild.draw (WallCrafter.java L230-246) — 1:1 (W12-F1
    // D4d): base region, top ROTATED by rotdeg(), then per facing-edge column
    // a spinning rotator-bottom + static rotator at 0.6-tile offset toward the
    // wall, at Layer.blockOver. (The old port drew ONE center rotator ×100
    // too fast.) The port's batch is pass-ordered: Draw.z(Layer.blockOver) is
    // kept as the Java-verbatim hint; the rotator sprites sit inside the
    // block footprint (offset (cx−0.6·d4x)), so flush order == Java's z order
    // for them. Spin source: Java totalTime (L218) ≙ this.timeDrilled.
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    const top = findRegion(`${this.block.name}-top`);
    if (top !== null) Draw.rect(top, this.x, this.y, this.rotdeg());

    const stats = st<WallCrafterStats>(this.block);
    const ds = 0.6;
    const dx = Geometry.d4x[this.rotation] * ds, dy = Geometry.d4y[this.rotation] * ds;

    // Java L237: bs = (rotation == 0 || rotation == 3) ? 1 : -1
    const bs = (this.rotation === 0 || this.rotation === 3) ? 1 : -1;

    const rotatorBottom = findRegion(`${this.block.name}-rotator-bottom`);
    const rotator = findRegion(`${this.block.name}-rotator`);
    let idx = 0;
    wallCrafterGetEfficiency(this.block, this.tile!.x, this.tile!.y, this.rotation, undefined, (cx, cy) => {
      // Java L240: sign = idx++ >= size/2 && size % 2 == 0 ? -1 : 1
      const sign = idx++ >= this.block.size / 2 && this.block.size % 2 === 0 ? -1 : 1;
      const vx = (cx - dx) * tilesize, vy = (cy - dy) * tilesize;
      Draw.z(Layer.blockOver);
      if (rotatorBottom !== null) {
        Draw.rect(rotatorBottom, vx, vy, this.timeDrilled * (stats.rotateSpeed ?? 2) * sign * bs); // Java L243
      }
      if (rotator !== null) Draw.rect(rotator, vx, vy); // Java L244
    });
  }
}

// ===========================================================================
// helpers
// ===========================================================================

/** resolve a liquid stat value that may be a name string */
export function resolveLiquid(v: Liquid | string | null | undefined): Liquid | null {
  if (v == null) return null;
  if (typeof v !== 'string') return v;
  return content.getByName<Liquid>(ContentType.liquid, v);
}

/** Attribute key mapping used by AttributeCrafter stats ('heat' etc.). */
export function attributeKey(name: string | undefined): string | null {
  if (name == null) return null;
  const attr = (Attribute as Record<string, string>)[name];
  return attr ?? name;
}

/** re-export world for convenience in tests */
export { world };
