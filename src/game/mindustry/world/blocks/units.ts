/**
 * units.ts — behavior classes for unit-producing blocks (W3-N).
 * Java sources: world/blocks/units/{UnitBlock,UnitFactory,Reconstructor}.java
 *
 * Deviations (documented):
 * - Java factories produce *payloads* (units on the block that then move
 *   out). The payload block system is not part of this wave, so units are
 *   spawned directly at the block's output point (front edge + 1 tile).
 * - Reconstructors upgrade a unit standing on the block (found via the unit
 *   query bridge) instead of a carried payload; transformation goes through
 *   the bridge's upgradeUnit hook (no-op until the entities wave registers).
 */
import { Mathf } from '@/game/arc/util/math';
import { Reads, Writes } from '@/game/arc/util/io';
import { content, ContentType } from '@/game/mindustry/core/content';
import { state } from '@/game/mindustry/core/state';
import { Draw } from '@/game/arc/graphics/batch';
import { Vars } from '@/game/mindustry/core/vars';
import { Building } from '../building';
import { Consume } from '../block';
import type { Block } from '../block';
import { Geometry } from '../tile';
import { ItemStack } from '../../type/types';
import type { Item } from '../../type/types';
import {
  canDraw,
  findRegion,
  playSound,
  queryUnits,
  spawnUnitByName,
  st,
  upgradeUnit,
  BehaviorBuild,
} from './behavior-bridge';
import type { UnitRef } from './behavior-bridge';

const tilesize = Vars.tilesize;

// ===========================================================================
// stats
// ===========================================================================

/** UnitFactory.UnitPlan. */
export interface UnitPlanDef {
  /** unit content name, e.g. 'dagger' */
  unit: string;
  /** build time in ticks */
  time: number;
  requirements: ItemStack[];
}

export interface UnitFactoryStats {
  plans?: UnitPlanDef[];
  createSound?: string;
}

export interface ReconstructorStats {
  constructTime?: number;
  /** [fromTypeName, toTypeName] pairs */
  upgrades?: [string, string][];
  createSound?: string;
}

// ===========================================================================
// UnitFactory (ground/air/naval factory, tank/ship/mech fabricators)
// ===========================================================================

export class UnitFactoryBuild extends BehaviorBuild {
  currentPlan = -1;
  /** Java field `progress` (renamed: Building.progress() is a method in the port). */
  progressv = 0;
  time = 0;
  speedScl = 0;
  /** Java UnitFactoryBuild.commandPos (x part; null when not set). */
  commandX = 0;
  /** Java UnitFactoryBuild.commandPos (y part). */
  commandY = 0;

  get plans(): UnitPlanDef[] {
    return st<UnitFactoryStats>(this.block).plans ?? [];
  }

  created(): void {
    // auto-set to the first plan, it's better than nothing
    if (this.currentPlan === -1) {
      this.currentPlan = this.plans.length > 0 ? 0 : -1;
    }
  }

  fraction(): number {
    return this.currentPlan === -1 ? 0 : this.progressv / (this.plans[this.currentPlan]?.time ?? 1);
  }

  updateTile(): void {
    if (this.currentPlan < 0 || this.currentPlan >= this.plans.length) {
      this.currentPlan = -1;
    }

    if (this.efficiency > 0 && this.currentPlan !== -1) {
      this.time += this.edelta() * this.speedScl * state.rules.unitBuildSpeedMultiplier;
      this.progressv += this.edelta() * state.rules.unitBuildSpeedMultiplier;
      this.speedScl = Mathf.lerpDelta(this.speedScl, 1, 0.05);
    } else {
      this.speedScl = Mathf.lerpDelta(this.speedScl, 0, 0.05);
    }

    if (this.currentPlan !== -1) {
      const plan = this.plans[this.currentPlan];

      if (this.progressv >= plan.time) {
        this.progressv %= 1;

        const unit = this.spawnUnit(plan.unit);
        if (unit !== null) {
          playSound(st<UnitFactoryStats>(this.block).createSound ?? 'unitSpawn', this.x, this.y, 1, 1 + Mathf.range(0.06));
        }
        this.consume();
      }

      this.progressv = Mathf.clamp(this.progressv, 0, plan.time);
    } else {
      this.progressv = 0;
    }
  }

  /** spawn at the factory output point (payload system simplification). */
  protected spawnUnit(typeName: string): UnitRef | null {
    const trns = Math.trunc(this.block.size / 2) + 1;
    const dx = Geometry.d4xi(this.rotation) * trns * tilesize;
    const dy = Geometry.d4yi(this.rotation) * trns * tilesize;
    return spawnUnitByName(typeName, this.team, this.x + dx, this.y + dy, this.rotation * 90);
  }

  progressValue(): number {
    return Mathf.clamp(this.fraction());
  }

  config(): number {
    return this.currentPlan;
  }

  version(): number {
    return 3;
  }

  write(write: Writes): void {
    // Java UnitFactoryBuild.write: f(progress), s(currentPlan),
    // TypeIO.writeVecNullable (f,f — NaN = null), TypeIO.writeCommand (b — 255 = null).
    write.f(this.progressv);
    write.s(this.currentPlan);
    write.f(Number.NaN);
    write.f(Number.NaN);
    write.b(255);
  }

  read(read: Reads, revision: number): void {
    this.progressv = read.f();
    this.currentPlan = read.s();
    if (revision >= 2) {
      // readVecNullable: two floats (NaN = null)
      const x = read.f();
      const y = read.f();
      if (!Number.isNaN(x) && !Number.isNaN(y)) {
        this.commandX = x;
        this.commandY = y;
      }
    }
    if (revision >= 3) {
      read.b(); // command id (255 = null; commands not tracked in this port)
    }
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    const out = findRegion(`${this.block.name}-out`);
    if (out !== null) Draw.rect(out, this.x, this.y, this.rotdeg());
    if (this.currentPlan !== -1 && this.plans[this.currentPlan] != null) {
      const unitType = content.getByName(ContentType.unit, this.plans[this.currentPlan].unit) as { name: string } | null;
      if (unitType != null) {
        const r = findRegion(unitType.name);
        if (r !== null) Draw.rect(r, this.x, this.y, 6, 6);
      }
    }
  }
}

/** Config handler: plan index (Integer). */
export function unitFactoryConfig(build: Building, value: unknown): void {
  const b = build as UnitFactoryBuild;
  const i = value as number;
  if (b.currentPlan === i) return;
  const plans = st<UnitFactoryStats>(b.block).plans ?? [];
  b.currentPlan = i < 0 || i >= plans.length ? -1 : i;
  b.progressv = 0;
}

// ===========================================================================
// Reconstructor
// ===========================================================================

export class ReconstructorBuild extends BehaviorBuild {
  /** Java field `progress` (renamed: Building.progress() is a method in the port). */
  progressv = 0;
  time = 0;
  speedScl = 0;
  constructing = false;
  /** unit currently occupying the block (payload simplification). */
  payload: UnitRef | null = null;

  get constructTime(): number {
    return st<ReconstructorStats>(this.block).constructTime ?? 120;
  }

  get upgrades(): [string, string][] {
    return st<ReconstructorStats>(this.block).upgrades ?? [];
  }

  hasUpgrade(typeName: string): boolean {
    return this.upgrades.some(([from]) => from === typeName);
  }

  upgradeTo(typeName: string): string | null {
    for (const [from, to] of this.upgrades) {
      if (from === typeName) return to;
    }
    return null;
  }

  fraction(): number {
    return this.progressv / this.constructTime;
  }

  updateTile(): void {
    this.constructing = this.payload !== null;
    let valid = false;

    // capture a unit standing on the block
    if (this.payload === null) {
      const units = queryUnits(this.team, this.x, this.y, this.block.size * tilesize, (u) => {
        if (u.dead || !u.isValid() || u.team.id !== this.team.id) return false;
        return u.type != null && this.hasUpgrade(u.type.name);
      });
      if (units.length > 0) this.payload = units[0];
    }

    if (this.payload !== null) {
      const payloadType = this.payload.type?.name;
      if (payloadType == null || !this.hasUpgrade(payloadType)) {
        this.payload = null;
      } else {
        // update progress
        if (this.efficiency > 0) {
          valid = true;
          this.progressv += this.edelta() * state.rules.unitBuildSpeedMultiplier;
        }

        // upgrade the unit
        if (this.progressv >= this.constructTime) {
          const upgraded = upgradeUnit(this.payload, this.upgradeTo(payloadType)!);

          playSound(st<ReconstructorStats>(this.block).createSound ?? 'unitSpawn', this.x, this.y, 1, 1 + Mathf.range(0.06));
          this.progressv %= 1;
          this.consume();
          this.payload = null;
          void upgraded;
        }
      }
    }

    this.speedScl = Mathf.lerpDelta(this.speedScl, Number(valid), 0.05);
    this.time += this.edelta() * this.speedScl * state.rules.unitBuildSpeedMultiplier;
  }

  progressValue(): number {
    return Mathf.clamp(this.fraction());
  }

  version(): number {
    return 3;
  }

  write(write: Writes): void {
    // Java ReconstructorBuild.write: f(progress), writeVecNullable (f,f —
    // NaN = null), writeCommand (b — 255 = null).
    write.f(this.progressv);
    write.f(Number.NaN);
    write.f(Number.NaN);
    write.b(255);
  }

  read(read: Reads, revision: number): void {
    if (revision >= 1) {
      this.progressv = read.f();
    }
    if (revision >= 2) {
      read.f(); // commandPos x (NaN = null)
      read.f(); // commandPos y
    }
    if (revision >= 3) {
      read.b(); // command id
    }
  }

  draw(): void {
    if (!canDraw()) return;
    const region = findRegion(this.block.name);
    if (region !== null) Draw.rect(region, this.x, this.y);
    const top = findRegion(`${this.block.name}-top`);
    if (top !== null) Draw.rect(top, this.x, this.y);
  }
}

// ===========================================================================
// ConsumeItemDynamic port — plan-based item requirements (factories + recons)
// ===========================================================================

/** Java ConsumeItemDynamic(getter) for UnitFactory plans / Reconstructor upgrades. */
export class ConsumeItemPlans extends Consume {
  /** Java Consume.multiplier (Floatf&lt;Building&gt;) — the lead-owned base lacks the field. */
  multiplier: (build: Building) => number = () => 1;

  constructor(private getItems: (build: Building) => ItemStack[]) {
    super();
  }

  apply(block: Block): void {
    block.hasItems = true;
    block.acceptsItems = true;
  }

  trigger(build: Building): void {
    for (const stack of this.getItems(build)) {
      build.items!.remove(stack.item, Math.round(stack.amount * this.multiplier(build)));
    }
  }

  efficiency(build: Building): number {
    const items = this.getItems(build);
    return build.consumeTriggerValid() || build.items!.hasStacksScaled(items, this.multiplier(build)) ? 1 : 0;
  }
}
