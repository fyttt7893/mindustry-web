/**
 * buildblock.ts — port of `mindustry.world.blocks.ConstructBlock` (v159.7;
 * v6 name: `BuildBlock.java` / inner `BuildBuild` — the "block in the process
 * of construction").
 *
 * SOURCES (verified line-by-line against the real v159.7 Java, W11-A1b):
 *   mindustry/world/blocks/ConstructBlock.java — build1..16 internal blocks
 *     (ctor L39-50: update=true, health=10, consumesTap=true, solidifes=true,
 *     inEditor=false, sync=true — content/blocks.ts ConstructBlockDef);
 *     ConstructBuild L163-531: current/previous/prevBuild/progress/buildCost/
 *     lastConfig/lastBuilder/wasConstructing/activeDeconstruct/constructColor/
 *     accumulator/totalAccumulator/itemsLeft fields, updateTile L240-248,
 *     construct L278-333, deconstruct L335-399, checkRequired L401-437,
 *     setConstruct L444-461, setDeconstruct L463-476, version=1 L478-481,
 *     write/read L483-530, draw L251-276, tapped L203-211, onDestroyed L231-237.
 *   mindustry/world/Build.java — beginPlace L71-160 / beginBreak L25-67 (the
 *     placeBlockSite/deconstructSite below).
 *   mindustry/entities/comp/BuilderComp.java — the builder UNIT side (plan
 *     queue, approach within type.buildRange, one plan per builder per tick,
 *     build beam) lives in input/inputhandler.ts updateBuildPlans/drawOverlays
 *     (the player's builder component); ConstructBuild exposes addBuilder()
 *     for it.
 *   public/assets/shaders/blockbuild.frag + buildbeam.frag — the actual
 *     shader sources for the construction reveal / beam.
 *
 * PORT ARCHITECTURE (documented deviation): Java's builders CALL
 * entity.construct(bs) once per tick; the port instead keeps a per-site
 * `builders` list and consumes at the sum of registered builders' speeds in
 * updateTile — identical accounting, different driver. inputhandler.ts
 * registers the player unit as builder of exactly ONE site per frame (the
 * first actionable in-range plan, like BuilderComp's buildPlan() head).
 *
 * DEVIATIONS (documented):
 * - No GL shader for the reveal (the port's batch cannot swap shaders):
 *   CPU quads evaluating the EXACT blockbuild.frag math — diamond hole reveal
 *   (4 corner triangles), the 2-dst-unit SOLID accent edge ring (4 trapezoids)
 *   and the moving diagonal shimmer stripes clipped to the sprite's boundary
 *   band (frag cont(); approximated as a 4-texel frame — see the header).
 * - drawSelect() requirements row (hover) + the blockconfig requirements
 *   panel (tap): v159.7 ConstructBuild has NEITHER; both are mission-mandated
 *   UX for the construction system.
 * - The site draws with a remove tint while paused for missing resources
 *   (`noItems`) — vanilla has no such state visualization.
 * - Spark FX reuses Fx.colorSpark (Java Fx.spark is not in the FX catalog;
 *   appended-FX tail avoided to minimize W11-A3 conflicts).
 * - lastBuilder/lastConfig/prevBuild/overwrote are dropped (no multiplayer,
 *   no config-carrying plans that need them; config comes from the plan).
 */
import { Mathf, Scl } from '@/game/arc/util/math';
import { Color } from '@/game/arc/graphics/color';
import { Draw, Fill } from '@/game/arc/graphics/batch';
import { Time } from '@/game/arc/util/time';
import { Writes, Reads } from '@/game/arc/util/io';
import { getSound } from '@/game/arc/audio/audio';
import { Core } from '@/game/core';
import { content, ContentType } from '@/game/mindustry/core/content';
import { state } from '@/game/mindustry/core/state';
import { Team } from '@/game/mindustry/core/teams';
import { Events, BlockBuildBeginEvent, BlockBuildEndEvent } from '@/game/mindustry/core/events';
import { Vars } from '@/game/mindustry/core/vars';
import { fogControl } from '@/game/mindustry/game/fogcontrol'; // W14-FOG3 G4: construct/deconstruct sound-FX fog gates
import { world } from '@/game/mindustry/world/world';
import type { Block } from '@/game/mindustry/world/block';
import { Building } from '@/game/mindustry/world/building';
import type { ItemModule } from '@/game/mindustry/type/types';
import { Fx, Pal, Effect } from '@/game/mindustry/entities/effects';
import { Layer, drawZ } from '@/game/mindustry/graphics/layer';
import { findRegion, canDraw, chanceDelta, randomRange } from './behavior-bridge';
import type { TextureRegion } from '@/game/arc/graphics/region';
import { BuildPlan } from '@/game/mindustry/input/inputhandler';
import type { Unit } from '@/game/mindustry/entities/unit';
import { Align } from '@/game/arc/graphics/font';

const tilesize = Vars.tilesize;

/** Java: ConstructBlock.builds (index = size-1). */
export const constructBlocks: Block[] = [];

/** Java ConstructBlock.getConstructBlock(size) — the build site block for a size. */
export function getConstructBlock(size: number): Block | null {
  return constructBlocks[size - 1] ?? null;
}

/* World-text scale divisor note (W19-D1, deviating from the W19-B2 F2
 * hand-off): Java Block.drawPlaceText uses 1/4/Scl.scl(1f) (Block.java L542)
 * where Scl.scl(1f) is PHYSICAL-space. The port's glyph metrics are already
 * ÷dpr (font.ts measureMetrics L812, glyph w/h L994), so the 1:1 port scale
 * is 1/(4×Scl.scl_css) = 1/camerascale_css — the world text then renders at
 * the UI on-screen size exactly like Java (Java: 1/4/Scl_java =
 * 1/camerascale_java because camerascale = 4×Scl). Dividing by sclJava
 * (=Scl.scl×dpr, as W19-B2 suggested) would cancel the dpr twice → 3× too
 * small at dpr3. Desktop: Scl.scl = 1 → 1/4/1, the pre-fix value. See the
 * full derivation in production.ts (same site, same formula). */

// ===========================================================================
// ConstructBuild — the building of a construction site
// ===========================================================================

/** Java: ConstructBlock.ConstructBuild. */
export class ConstructBuild extends Building {
  /** The plan for this construct block. */
  plan: BuildPlan | null = null;
  /** Whether this is a deconstruction (Java: implied by the driving plan's
   *  `breaking` + wasConstructing; a boolean here — the port's driver needs
   *  it to match plans to sites). */
  deconstruct = false;
  /** The block being replaced (drawn under) / deconstructed. */
  previous: Block | null = null;
  /** Build progress 0..1 (deconstruct: 1..0).
   *  (Java field `progress`; renamed like all block `progress` fields —
   *  Building.progress() is a method in the port.) */
  progressv = 0;
  /** Java: buildCost = block.buildTime * state.rules.buildCostMultiplier
   *  (set in setConstruct/setDeconstruct/read). */
  buildCost = 0;
  /** Requirement accumulators (Java: accumulator/totalAccumulator/itemsLeft). */
  acc: number[] = [];
  totalAcc: number[] = [];
  itemsLeft: number[] = [];
  /** All units currently registered as builders of this site. */
  builders: Unit[] = [];
  /** Paused state: builders present but the core lacks required items. */
  noItems = false;

  /** Java field `current` — the recipe being (de)constructed. */
  get current(): Block | null {
    return this.plan?.block ?? this.previous;
  }

  /** Building.progress() — logic sensing (LAccess.progress). */
  override progress(): number {
    return this.progressv;
  }

  // -- setup (Java setConstruct / setDeconstruct) ------------------------------

  /** Java ConstructBuild.setConstruct(previous, block) L444-461 (the previous
   *  block is assigned by placeBlockSite — Build.beginPlace L153 keeps it only
   *  when it is the same size as the new block). Health is NOT touched: a
   *  fresh site keeps buildN's own 10 HP (Java Building.create). */
  setConstruct(plan: BuildPlan, block: Block): this {
    this.plan = plan;
    this.deconstruct = false;
    // Java L447: constructColor = 0 (a deconstructing site re-targeted as
    // construction drops its red tint immediately)
    this.constructColor = 0;

    const reqs = block.requirements;
    this.acc = new Array<number>(reqs.length).fill(0);
    this.totalAcc = new Array<number>(reqs.length).fill(0);
    // Java: itemsLeft[i] = round(buildCostMultiplier * reqs[i].amount)
    this.itemsLeft = reqs.map((s) => Math.round(state.rules.buildCostMultiplier * s.amount));

    // Java setConstruct does NOT reset progress (fresh sites start at 0
    // anyway; the construct() re-init guard relies on this).
    this.noItems = false;
    this.buildCost = block.buildTime * state.rules.buildCostMultiplier;
    return this;
  }

  /** Java ConstructBuild.setDeconstruct(previous) L463-476: progress starts
   *  FULL (L469) and itemsLeft zero-initializes (the finish pass refunds
   *  `target - itemsLeft`). Health is set by the caller (Build.beginBreak L60:
   *  maxHealth * the removed building's health fraction). x/y are passed by
   *  the caller — the entityprov runs BEFORE init() assigns this.tile. */
  setDeconstruct(previous: Block | null, block: Block, x: number, y: number): this {
    this.plan = new BuildPlan(x, y);
    this.plan.block = block;
    this.deconstruct = true;
    this.previous = previous;

    const reqs = block.requirements;
    this.acc = new Array<number>(reqs.length).fill(0);
    this.totalAcc = new Array<number>(reqs.length).fill(0);
    this.itemsLeft = new Array<number>(reqs.length).fill(0);

    this.progressv = 1;
    this.noItems = false;
    // Java L466: constructColor = 1 (deconstruction sites start fully red)
    this.constructColor = 1;
    this.buildCost = block.buildTime * state.rules.buildCostMultiplier;
    return this;
  }

  // -- builders (Java BuilderComp drives entity.construct per tick; the port
  //    keeps the unit list on the site — see the header ARCHITECTURE note) ---

  /** Registers a unit as a builder of this site (deduped). */
  addBuilder(unit: Unit): void {
    if (!this.builders.includes(unit)) this.builders.push(unit);
  }

  /** Removes a unit from the builder list (port-only: the driver moves the
   *  player between sites — Java's builder just calls construct on one). */
  removeBuilder(unit: Unit): void {
    const i = this.builders.indexOf(unit);
    if (i !== -1) this.builders.splice(i, 1);
  }

  // -- per-frame update (Java ConstructBuild.updateTile) -----------------------

  updateTile(): void {
    // Java L242-243: auto-remove air sites (current == air → remove()).
    //
    // W27-A2R F1: Java ConstructBlock.java L240-246 (v160.8) remove()s ONLY
    // the entity (out of the build group); the tile KEEPS its buildN site
    // block + this now-inert build (a vanilla ghost site — draw() returns
    // early on a null plan target, the world simply no longer updates it).
    // The previous JS-only `this.tile.remove()` (→ setBlock(air): a SILENT
    // tile→air wipe with no FX, no event, no console error) was the top
    // suspect of the "powered drill silently disappears" bug (W27-A1 S1):
    // a size≥3 drill still in its build3/4/5 site phase whose plan went
    // null (sector-save read with current==air, dropped plan) vanished from
    // the map. Removed to match Java 1:1 — DO NOT re-add tile mutation here.
    if (this.plan !== null && !this.plan.breaking && (this.plan.block === null || this.plan.block.isAir())) {
      this.plan = null;
    }
    if (this.plan === null) {
      this.remove();
      return;
    }
    this.plan.progress = this.progressv;

    // Java L246: constructColor = lerpDelta(constructColor, activeDeconstruct ? 1 : 0, 0.2)
    this.constructColor = Mathf.lerpDelta(this.constructColor, this.deconstruct ? 1 : 0, 0.2);

    // prune dead / removed / enemy / out-of-range builders (Java: the site
    // keeps builders while they stay valid; range is re-checked because a
    // builder that walked away must stop contributing)
    for (let i = this.builders.length - 1; i >= 0; i--) {
      const u = this.builders[i];
      if (
        !u.isValid() || u.dead || !u.added || u.team !== this.team ||
        !u.within(this.x, this.y, u.type.buildRange)
      ) {
        this.builders.splice(i, 1);
      }
    }

    if (this.plan === null) return;

    const infinite = state.rules.infiniteResources || state.rules.editor;

    // total build speed = sum of builder speeds (Java: each builder calls
    // construct with bs = 1/buildCost * type.buildSpeed * buildSpeedMultiplier
    // * rules.buildSpeed(team) once per tick — BuilderComp L211)
    let speed = 0;
    for (const u of this.builders) {
      speed += u.type.buildSpeed * u.buildSpeedMultiplier * state.rules.buildSpeed(this.team);
    }
    if (speed <= 0 && !infinite) return;

    const block = this.plan.block ?? this.previous;
    if (block === null) return;
    // Java bs = 1f / entity.buildCost * ... (progress fraction per tick)
    this.buildCost = Math.max(block.buildTime * state.rules.buildCostMultiplier, 0.0001);
    const amount = (1 / this.buildCost) * (infinite ? 1 : speed) * this.delta();

    const before = this.progressv;
    if (this.deconstruct) {
      this.deconstructAmount(amount);
    } else {
      this.construct(amount);
    }
    this.noItems = !infinite && this.progressv === before && this.builders.length > 0;

    // build sparks — PORT-ONLY FX (documented deviation: Java ConstructBuild
    // has no per-tick spark; Fx.colorSpark stands in for the absent Fx.spark)
    if (!this.noItems && this.progressv !== before && chanceDelta(0.06)) {
      const r = this.block!.size * tilesize / 2;
      Fx.colorSpark.at(this.x + randomRange(r), this.y + randomRange(r), Mathf.random(360), this.deconstruct ? Pal.remove : Pal.accent);
    }
  }

  // -- requirement accounting (Java ConstructBlock.checkRequired/construct/deconstruct,
  //      ported verbatim from inputhandler.ts L1812-1932) -----------------------

  /** The team core to consume from / refund to (Java: team.core()). */
  core(): Building | null {
    return (this.team.data().core() as Building | null) ?? null;
  }

  /** ConstructBlock.checkRequired (v159.7). */
  private checkRequired(items: ItemModule, amount: number, remove: boolean): number {
    let maxProgress = amount;
    const reqs = this.plan!.block!.requirements;
    // Java L403: infinite = team.rules().infiniteResources || state.rules.infiniteResources
    const infinite = this.team.rules().infiniteResources || state.rules.infiniteResources;

    for (let i = 0; i < reqs.length; i++) {
      if (this.itemsLeft[i] === 0) continue;

      const sclamount = Math.round(state.rules.buildCostMultiplier * reqs[i].amount);
      const required = Math.trunc(this.acc[i]);

      if (items.get(reqs[i].item) === 0 && sclamount !== 0) {
        maxProgress = 0;
      } else if (required > 0) {
        const maxUse = Math.min(required, items.get(reqs[i].item));
        const fraction = required === 0 ? 0 : maxUse / required;

        maxProgress = Math.min(maxProgress, maxProgress * fraction);
        this.acc[i] -= maxUse;

        // Java L428: remove stuff that is actually used — never in infinite
        // mode (both callers pre-guard; kept 1:1 — W11-R5 B5)
        if (remove && !infinite) {
          items.remove(reqs[i].item, maxUse);
          this.itemsLeft[i] -= maxUse;
        }
      }
    }

    return maxProgress;
  }

  /** ConstructBuild.construct L278-333. */
  construct(amount: number): void {
    const plan = this.plan!;
    const block = plan.block!;
    const reqs = block.requirements;
    const core = this.core();
    const infinite = state.rules.infiniteResources || state.rules.editor;

    // Java L279: accumulator == null → return (uninitialized site — acc stays
    // empty after a read with acsize -1).
    if (this.acc.length === 0 && reqs.length > 0) return;

    // Java L290-292: re-init when the requirement arrays went stale.
    if (reqs.length !== this.acc.length || this.totalAcc.length !== reqs.length) {
      this.setConstruct(plan, block);
    }

    let maxProgress = (core === null || infinite || core.items === null) ? amount : this.checkRequired(core.items, amount, false);

    for (let i = 0; i < reqs.length; i++) {
      const reqamount = Math.round(state.rules.buildCostMultiplier * reqs[i].amount);
      this.acc[i] += Math.min(reqamount * maxProgress, reqamount - this.totalAcc[i]);
      this.totalAcc[i] = Math.min(this.totalAcc[i] + reqamount * maxProgress, reqamount);
    }

    if (!(core === null || infinite || core.items === null)) {
      maxProgress = this.checkRequired(core.items, maxProgress, true);
    }

    this.progressv = Mathf.clamp(this.progressv + maxProgress);

    if (this.progressv >= 1 || infinite) {
      // Java L309: canFinish = !current.isOverPlacementLimit(team) (block
      // limits — a team at its cap stalls the site instead of finishing)
      let canFinish = !block.isOverPlacementLimit(this.team);

      // Java L312-324: look at leftover resources to consume, get them from
      // the core if necessary, delay building if not.
      if (!infinite && core !== null && core.items !== null) {
        for (let i = 0; i < this.itemsLeft.length; i++) {
          if (this.itemsLeft[i] > 0) {
            if (core.items.has(reqs[i].item, this.itemsLeft[i])) {
              core.items.remove(reqs[i].item, this.itemsLeft[i]);
              this.itemsLeft[i] = 0;
            } else {
              canFinish = false;
              break;
            }
          }
        }
      }

      if (canFinish) {
        constructFinish(plan, this.team);
      }
    }
  }

  /** ConstructBuild.deconstruct (renamed: the `deconstruct` boolean field
   *  shares the Java name — fields and methods cannot collide in TS). */
  deconstructAmount(amount: number): void {
    const block = this.previous ?? this.plan!.block!;
    const reqs = block.requirements;
    const core = this.core();
    const deconstructMultiplier = state.rules.deconstructRefundMultiplier;

    // Java L337: accumulator == null → return.
    if (this.acc.length === 0 && reqs.length > 0) return;

    // Java L352-355: re-init when the requirement arrays went stale.
    if (reqs.length !== this.acc.length || this.totalAcc.length !== reqs.length) {
      this.setDeconstruct(block, block, this.tile!.x, this.tile!.y);
    }

    const clampedAmount = Math.min(amount, this.progressv);

    for (let i = 0; i < reqs.length; i++) {
      const reqamount = Math.round(state.rules.buildCostMultiplier * reqs[i].amount);
      this.acc[i] += Math.min(clampedAmount * deconstructMultiplier * reqamount, deconstructMultiplier * reqamount - this.totalAcc[i]);
      this.totalAcc[i] = Math.min(this.totalAcc[i] + reqamount * clampedAmount * deconstructMultiplier, reqamount);

      const accumulated = Math.trunc(this.acc[i]);

      if (clampedAmount > 0 && accumulated > 0) {
        if (core !== null && core.items !== null) {
          const accepting = Math.min(accumulated, core.getMaximumAccepted(reqs[i].item) - core.items.get(reqs[i].item));
          if (!state.rules.infiniteResources) core.items.add(reqs[i].item, accepting);
          this.itemsLeft[i] += accepting;
          this.acc[i] -= accepting;
        } else {
          this.acc[i] -= accumulated;
        }
      }
    }

    this.progressv = Mathf.clamp(this.progressv - amount);

    // Java L382: progress <= current.deconstructThreshold (the block being
    // removed's own threshold — Block.java default 0).
    if (this.progressv <= block.deconstructThreshold || state.rules.infiniteResources) {
      if (core !== null && core.items !== null && !state.rules.infiniteResources) {
        for (let i = 0; i < this.itemsLeft.length; i++) {
          const target = Math.round(reqs[i].amount * state.rules.buildCostMultiplier * deconstructMultiplier);
          const remaining = target - this.itemsLeft[i];
          core.items.add(reqs[i].item, Mathf.clamp(remaining, 0, core.getMaximumAccepted(reqs[i].item) - core.items.get(reqs[i].item)));
          this.itemsLeft[i] = target;
        }
      }

      deconstructFinish(this.tile!.x, this.tile!.y, this.team);
    }
  }

  // -- misc Building overrides -------------------------------------------------

  /** Show the blockconfig requirements panel on tap (mission-mandated UX;
   *  Java ConstructBuild has no config UI — see the header DEVIATIONS). */
  override configTapped(): boolean {
    return this.plan !== null;
  }

  /** Java ConstructBuild.getDisplayName L183-185: "Constructing <block>". */
  override getDisplayName(): string {
    const cur = this.current;
    if (cur === null) return this.block!.localizedName;
    const b = (globalThis as unknown as { __mindustryBundle?: { get(key: string): string; has(key: string): boolean } }).__mindustryBundle;
    const fmt = b != null && b.has('block.constructing') ? b.get('block.constructing') : 'Constructing {0}';
    return fmt.replace('{0}', cur.localizedName);
  }

  /** Java ConstructBuild.tapped L203-211: re-queue the site's plan at the
   *  FRONT of the builder's queue (resumes construction after a reload or a
   *  Q clear; in Java this is how a stalled site is picked up again).
   *  Java has NO deconstruct guard — tapping a DECONSTRUCTION site whose
   *  current block is placeable re-queues a PLACE plan, flipping the site
   *  back to construction (the read() vanilla quirk, kept 1:1 — W11-R5 B4). */
  override tapped(): void {
    const cur = this.current;
    if (cur === null || !cur.isPlaceable()) return;
    onConstructTapped?.(this, cur);
  }

  /** Java ConstructBuild.onDestroyed L231-237: smoke + rubble. */
  override onDestroyed(): void {
    // Java: Fx.blockExplosionSmoke.at(tile) — Effect.at(Position) → x/y.
    Fx.blockExplosionSmoke.at(this.x, this.y);

    // Java: !tile.floor().solid && tile.floor().hasSurface() (Floor.java
    // L323-325: hasSurface = !isLiquid && !solid)
    const floor = this.tile !== null ? (this.tile.floor as { isLiquid?: boolean; solid?: boolean }) : null;
    if (floor !== null && floor.solid !== true && !floor.isLiquid) {
      Effect.rubble(this.x, this.y, this.block!.size);
    }
  }

  /** Java ConstructBuild.checkSolid L193-195: the site blocks movement when
   *  either the recipe or the block being replaced is solid (Tile.solid()
   *  consults this — sites of solid blocks are obstacles, like vanilla). */
  override checkSolid(): boolean {
    return ((this.current !== null && this.current.solid) ||
      (this.previous !== null && this.previous.solid));
  }

  /** Build sites are valid bullet targets (damage during construction). */
  override collide(_other: unknown): boolean {
    return true;
  }

  // -- persistence (Java ConstructBuild.write/read L483-530) --------------------

  /** Java ConstructBuild.version (L478-481) — revision 1 writes itemsLeft. */
  override version(): number {
    return 1;
  }

  /** Exact Java ConstructBuild.write format (L483-500):
   *  f progress, s previous.id (air=0 when none), s current.id (air=0),
   *  b(-1|n), then per requirement f accumulator, f totalAccumulator,
   *  i itemsLeft. */
  override write(write: Writes): void {
    write.f(this.progressv);
    write.s(this.previous === null ? 0 : this.previous.id);
    const cur = this.current;
    write.s(cur === null ? 0 : cur.id);

    if (cur === null || this.plan === null) {
      write.b(-1);
    } else {
      const n = this.acc.length;
      write.b(n);
      for (let i = 0; i < n; i++) {
        write.f(this.acc[i] ?? 0);
        write.f(this.totalAcc[i] ?? 0);
        write.i(this.itemsLeft[i] ?? 0);
      }
    }
  }

  /** Exact Java ConstructBuild.read counterpart (L502-530). */
  override read(read: Reads, revision: number): void {
    this.progressv = read.f();
    const pid = read.s();
    const rid = read.s();
    const acsize = read.b();

    // Java reads a SIGNED byte (write.b(-1) sentinel); our Reads.b() is unsigned
    // (getUint8), so the null-accumulator sentinel 0xFF reads as 255.
    // Java: ConstructBlock.java L514 (read.b() != -1); port: W11-R4 defect D1.
    if (acsize !== 255) {
      this.acc = new Array<number>(acsize);
      this.totalAcc = new Array<number>(acsize);
      this.itemsLeft = new Array<number>(acsize);
      for (let i = 0; i < acsize; i++) {
        this.acc[i] = read.f();
        this.totalAcc[i] = read.f();
        // revision 0 (pre-v6 saves) has no itemsLeft — zeros (documented;
        // the port only ever writes revision 1).
        this.itemsLeft[i] = revision >= 1 ? read.i() : 0;
      }
    }

    const prevBlock = pid <= 0 ? null : content.get<Block>(ContentType.block, pid) ?? null;
    const cur = rid <= 0 ? null : content.get<Block>(ContentType.block, rid) ?? null;
    this.previous = prevBlock;

    if (cur !== null) {
      // Java: a loaded site is mode-agnostic — it is continued by whatever
      // plan targets it (tapped() re-adds a PLACE plan; a saved decon site
      // finishes as construction when re-tapped — vanilla quirk, kept 1:1).
      const plan = new BuildPlan(this.tile!.x, this.tile!.y, this.rotation, cur);
      plan.progress = this.progressv;
      this.plan = plan;
      this.deconstruct = false;
      this.buildCost = cur.buildTime * state.rules.buildCostMultiplier;
    } else {
      // current == air (rid 0 / unknown block id) — Java ConstructBuild.read
      // (ConstructBlock.java L526-527) maps it to Blocks.air and the FIRST
      // updateTile (L242-243) remove()s the entity without touching the tile.
      // W27-A2R F1 read guard: do that remove() here at read time instead of
      // letting a null-plan site linger into the first live frame — same end
      // state as Java (entity out of the build group, tile keeps the ghost
      // site), just deterministic and one frame earlier.
      this.plan = null;
      this.remove();
    }
  }

  // -- drawing (Java ConstructBuild.draw L251-276 + mission drawSelect) --------

  /** Java constructColor L176/L246 — lerps toward 1 while deconstructing. */
  constructColor = 0;

  override draw(): void {
    if (!canDraw() || Draw.batch === null) return;

    const target = this.plan?.block ?? null;      // block being built
    const prev = this.previous;                   // block being replaced/removed
    // Java L260: Draw.color(Pal.accent, Pal.remove, constructColor) — the
    // shimmer/ring tint. Port deviation: the no-resources pause state also
    // ramps it toward Pal.remove (vanilla has no such visualization).
    const t = Math.max(this.constructColor, this.noItems ? 1 : 0);
    const tint = Pal.accent.cpy().lerp(Pal.remove, t);

    // Java L259: Draw.draw(Layer.blockBuilding, ...) — the reveal is DEFERRED
    // to the blockBuilding layer (above every block sprite), so neighbors
    // drawn later in the tile pass cannot overdraw the site. The port's
    // drawZ/flushZ queue is the established sorted-batch replacement
    // (heat.ts/defense.ts). The previous-block underlay below stays at the
    // current layer — Java draws it OUTSIDE the Draw.draw block (L255-257).
    if (this.deconstruct) {
      // draw the block being removed, erased by (shrinking) progress
      if (prev !== null) {
        drawZ(Layer.blockBuilding, () => this.drawConstructSprite(prev, this.progressv, tint));
      }
    } else {
      if (target === null) return;
      // Java L255-257: the previous block's full icon UNDER the construction,
      // at full alpha (only kept when it is the same size — Build.beginPlace L153)
      if (prev !== null && !prev.isAir()) {
        const region = findRegion(prev.icon());
        if (region !== null) {
          // Java L256: Draw.rect(previous.fullIcon, x, y,
          //   previous.rotate ? rotdeg() : 0) — NO visualRotationOffset here
          // (that is only for the constructed sprite, L269).
          Draw.color(1, 1, 1, 1);
          Draw.rect(region, this.x, this.y,
            prev.size * tilesize, prev.size * tilesize,
            prev.rotate ? this.rotdeg() : 0);
          Draw.color();
        }
      }
      drawZ(Layer.blockBuilding, () => this.drawConstructSprite(target, this.progressv, tint));
    }
  }

  /**
   * The construction reveal — CPU evaluation of Shaders.blockbuild
   * (public/assets/shaders/blockbuild.frag, case order 1→3):
   *   1. shimmer — mod(u_time/1.5 + x+y, 20) < 15, clipped to the sprite's
   *      ~3.5-texel boundary band (frag cont() — approximated as a 4-texel
   *      frame; block full-icons are full-bleed squares), drawn SOLID in the
   *      batch color (frag blend(color, v_color) with v_color.a == 1 → pure
   *      v_color — Shaders.java L240: "the provided batch color only changes
   *      the outline").
   *   2. reveal — dst > (1-progress)*center.x → the sprite itself, untinted
   *      (dst = (|x-cx| + |y-cy|)/2 in texel units).
   *   3. ring — dst+2 > (1-progress)*center.x → the 2-dst-unit band at the
   *      hole's edge, SOLID batch color (same blend).
   */
  private drawConstructSprite(block: Block, progress: number, tint: Color): void {
    const region: TextureRegion | null = findRegion(block.icon());
    if (region === null || region.texture === null) return;

    const size = block.size * tilesize;
    const bx = this.x - size / 2;
    const by = this.y - size / 2;
    const rot = block.rotate ? this.rotdeg() + block.visualRotationOffset : 0;

    const w = region.width;
    const h = region.height;
    if (w <= 0 || h <= 0) return;
    const cx = w / 2;
    // shader: hole where dst <= (1-progress)*center.x, dst = (|dx|+|dy|)/2
    const k = (1 - Mathf.clamp(progress, 0, 1)) * cx;
    const K = 2 * k; // hole radius in |dx|+|dy| texel units
    const cos = rot === 0 ? 1 : Mathf.cosDeg(rot);
    const sin = rot === 0 ? 0 : Mathf.sinDeg(rot);
    const batch = Draw.batch!;

    // texel-space (origin bottom-left, y-up) → world-space, rotated about the
    // site center; UVs mapped exactly like batch.draw (bottom→v2, top→v).
    const px = (tx: number): number => bx + (tx / w) * size;
    const py = (ty: number): number => by + (ty / h) * size;
    const uvx = (tx: number): number => region.u + (tx / w) * (region.u2 - region.u);
    const uvy = (ty: number): number => region.v + ((h - ty) / h) * (region.v2 - region.v);
    const corner = (tx: number, ty: number): [number, number] => {
      const x = px(tx), y = py(ty);
      if (rot === 0) return [x, y];
      const dx = x - this.x, dy = y - this.y;
      return [this.x + cos * dx - sin * dy, this.y + sin * dx + cos * dy];
    };
    // textured quad (reveal — sprite pixels, untinted)
    const drawTex = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number): void => {
      const [ax, ay] = corner(x1, y1), [bX, bY] = corner(x2, y2), [cX, cY] = corner(x3, y3), [dX, dY] = corner(x4, y4);
      batch.quadTex(region.texture!, ax, ay, bX, bY, cX, cY, dX, dY,
        uvx(x1), uvy(y1), uvx(x2), uvy(y2), uvx(x3), uvy(y3), uvx(x4), uvy(y4));
    };
    // solid quad (shimmer/ring — pure batch color, frag blend())
    const drawSolid = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number): void => {
      const [ax, ay] = corner(x1, y1), [bX, bY] = corner(x2, y2), [cX, cY] = corner(x3, y3), [dX, dY] = corner(x4, y4);
      Fill.tri(ax, ay, bX, bY, cX, cY);
      Fill.tri(ax, ay, cX, cY, dX, dY);
    };

    // case 2: revealed area = square minus the diamond hole = 4 corner
    // triangles (a triangle is a quad with a collapsed corner)
    Draw.color(1, 1, 1, 1);
    Draw.mixcol(null);
    if (K < w) {
      // top-right (x+y >= w+K)
      drawTex(w, h, w, K, K, h, K, h);
      // bottom-left (x+y <= w-K)
      drawTex(0, 0, 0, w - K, w - K, 0, w - K, 0);
      // south-east (x-y >= K)
      drawTex(w, 0, K, 0, w, w - K, w, w - K);
      // north-west (y-x >= K)
      drawTex(0, w, 0, K, w - K, w, w - K, w);
    }

    Draw.color(tint);

    // case 3: the ring — the 2-dst-unit band just outside the hole (dst+2 > k),
    // trapezoids between diamond radius K and K-4; skipped when K < 4
    // (degenerate near completion — visually negligible).
    if (K >= 4) {
      const K2 = K - 4;
      // top-right band (between x+y = w+K2 and x+y = w+K)
      drawSolid(w, K2, w, K, K, w, K2, w);
      // bottom-left band (between x+y = w-K and x+y = w-K2)
      drawSolid(0, w - K, w - K, 0, w - K2, 0, 0, w - K2);
      // south-east band (between x-y = K and x-y = K2)
      drawSolid(K, 0, K2, 0, w, w - K2, w, w - K);
      // north-west band (between y-x = K and y-x = K2)
      drawSolid(0, K, 0, K2, w - K2, w, w - K, w);
    }

    // case 1: the shimmer — moving diagonal stripes (mod(t/1.5+x+y, 20) < 15)
    // over the sprite's boundary band (frag cont(): opaque pixels within
    // 3.5 texels of transparency/outside — the 4-texel frame here).
    const phase = ((Time.time / 1.5) % 20 + 20) % 20;
    const mod20 = (v: number): number => ((v % 20) + 20) % 20;
    for (const run of shimmerBandRuns(w, h)) {
      const { y, x0, x1 } = run;
      let x = x0;
      while (x <= x1) {
        const m = mod20(phase + x + y);
        if (m >= 15) {
          // OFF stripe — jump to the next ON start
          x += 20 - m;
          continue;
        }
        const end = Math.min(x + (15 - m) - 1, x1);
        drawSolid(x, y, end + 1, y, end + 1, y + 1, x, y + 1);
        x = end + 1 + 5; // skip the 5-texel OFF stripe
      }
    }

    Draw.color();
  }

  /** Mission-mandated requirements display (hover): a row of item icons with
   *  their remaining counts above the site (see the header DEVIATIONS). */
  override drawSelect(): void {
    if (!canDraw() || Draw.batch === null) return;
    const plan = this.plan;
    if (plan === null || this.deconstruct) return;
    const block = plan.block;
    if (block === null || block.requirements.length === 0) return;

    const font = Core.fonts?.get('outline');
    if (font === undefined) return;

    // W17-A11 (R9-13): Java in-world text protocol (Block.drawPlaceText,
    // world/Block.java L538-560): the outline font is measured AND drawn at
    // 1/4/Scl.scl(1) scale with integer positions off, then restored — the
    // arc Font is a UI-space 18px font, so drawing it in world space at scale
    // 1.0 rendered the counts ~4x too large (the "text too large" report;
    // W15-F3's info-box wrap patch never touched this in-world row). Same
    // protocol as production.ts drawPlaceTextColored (the port's DrawPlaceText).
    const ints = font.usesIntegerPositions();
    font.setUseIntegerPositions(false);
    // Java: 1f / 4f / Scl.scl(1f) (Block.java L542), ported with the CSS-space
    // Scl.scl — see the module-level note above (port glyph metrics are ÷dpr,
    // so this equals 1/camerascale_css and the text renders at the UI on-screen
    // size like Java; pre-fix ÷1 was 1.5× too small at dpr3). Desktop: 1/4/1.
    font.data.setScale(1 / 4 / Scl.scl);
    try {
      const y = this.y + (block.size * tilesize) / 2 + 4;
      let totalWidth = 0;
      const drawn: { region: TextureRegion; text: string; width: number }[] = [];

      for (let i = 0; i < block.requirements.length; i++) {
        const stack = block.requirements[i];
        const region = findRegion(stack.item.icon());
        if (region === null) continue;
        const text = `${this.itemsLeft[i] ?? 0}`;
        const tw = font.getWidth(text); // measures at the current (1/4) scale
        drawn.push({ region, text, width: tw });
        totalWidth += region.width * Draw.scl + 2 + tw + 8;
      }

      if (drawn.length > 0) {
        totalWidth -= 8;

        let x = this.x - totalWidth / 2;
        for (const d of drawn) {
          const size = d.region.width * Draw.scl;
          Draw.color(1, 1, 1, 1);
          Draw.rect(d.region, x + size / 2, y);
          if (d.text.length > 0) {
            // W14-A4: drawWorld — world pass is y-up; plain font.draw (y-down UI
            // variant) rendered these counts vertically mirrored. capHeight is
            // already 1/4-scaled here, centering the text on the icon row.
            font.drawWorld(d.text, x + size + 2, y + font.capHeight / 2, Color.white, Align.left);
          }
          x += size + 2 + d.width + 8;
        }
        Draw.color();
      }
    } finally {
      // Java Block.drawPlaceText restore tail (L558-561) — MUST run even when
      // the lazy rasterizer throws mid-draw: FontData.setScale is RELATIVE
      // (multiplies the current scale), so a leaked 1/8 scale would render
      // every later text of this font at ~1% size ("text disappears, icons
      // stay" — W19-B2 F3; the port's render loop swallows per-callback
      // exceptions, unlike Java where an exception kills the visible frame).
      font.setUseIntegerPositions(ints);
      font.data.setScale(1);
    }
  }
}

/** A merged horizontal run of the sprite's shimmer boundary band (texel rows). */
interface ShimmerRun { y: number; x0: number; x1: number }

/** Cached boundary-band runs per sprite size (the band geometry is static;
 *  only the stripe phase moves). */
const shimmerRunCache = new Map<string, ShimmerRun[]>();

/** blockbuild.frag cont(): opaque pixels within 3.5 texels of the region
 *  border (or transparency — not tracked; block full-icons are full-bleed
 *  squares). Returns per-row merged runs of the 4-texel frame. */
function shimmerBandRuns(w: number, h: number): ShimmerRun[] {
  const key = `${w}x${h}`;
  const cached = shimmerRunCache.get(key);
  if (cached !== undefined) return cached;

  const runs: ShimmerRun[] = [];
  const band = 4;
  for (let y = 0; y < h; y++) {
    if (y < band || y >= h - band) {
      runs.push({ y, x0: 0, x1: w - 1 });
    } else if (w > band * 2) {
      runs.push({ y, x0: 0, x1: band - 1 });
      runs.push({ y, x0: w - band, x1: w - 1 });
    } else {
      runs.push({ y, x0: 0, x1: w - 1 });
    }
  }
  shimmerRunCache.set(key, runs);
  return runs;
}

// ===========================================================================
// completion (Java ConstructBlock.constructFinish L72-121 / deconstructFinish
// L59-69 — Call.constructFinish / Call.deconstructFinish)
// ===========================================================================

/** inputhandler.ts registers this to re-queue a tapped site's plan (Java
 *  ConstructBuild.tapped L203-211 — the hook avoids a control import cycle). */
export type ConstructTapFn = (site: ConstructBuild, block: Block) => void;
// W18-A5/W19-A0 TDZ FIX (bare `var`, NO initializer): inputhandler.ts calls
// setConstructTapHandler at MODULE SCOPE (L5555) and this file is circularly
// imported with it (L70 `import { BuildPlan } from input/inputhandler` ↔
// inputhandler L113-122 importing this module). When the module graph
// evaluates inputhandler's body before this file reaches this line, a `let`
// binding makes the early registration throw "Cannot access
// 'onConstructTapped' before initialization" (kills boot), and an INITIALIZED
// var/let would clobber the early registration when this body finally runs.
// A bare var emits no assignment (hoisted to undefined); the `?.` call site
// (L435) handles null/undefined identically. Java: ConstructBlock.java
// L203-211 (tapped re-queue) — behavior unchanged.
// eslint-disable-next-line no-var -- deliberate: var hoisting IS the fix (comment above)
var onConstructTapped: ConstructTapFn | null;

/** Registers the ConstructBuild.tapped handler (inputhandler.ts). */
export function setConstructTapHandler(fn: ConstructTapFn | null): void {
  onConstructTapped = fn;
}

/** ConstructBlock.constructFinish: place the real block + events/FX/stats. */
export function constructFinish(plan: BuildPlan, team: Team): void {
  const block = plan.block!;
  const tile = world.tile(plan.x, plan.y);
  if (tile === null) return;

  // Java L75: the finished block inherits the SITE's health fraction
  // (a damaged construction site yields a damaged building).
  const site = tile.build;
  const healthf = site === null ? 1 : site.healthf();

  tile.setBlock(block, team, plan.rotation);

  // Java L89-111: configured(builder, config) then placed()/playerPlaced()
  // (the port's placed() drives PowerNode auto-linking, core registration,
  // etc.) — only when the real block actually landed.
  if (tile.build !== null && tile.build.block === block) {
    tile.build.health = block.health * healthf;
    if (plan.config !== null && plan.config !== undefined) {
      tile.build.configured(null, plan.config);
    }
    tile.build.placed();
    tile.build.playerPlaced(plan.config);
  }

  // Java L113-116: block.placeEffect.at(drawx, drawy, size) + placeSound —
  // BEFORE placeEnded (L118) and the BlockBuildEndEvent (L120).
  // W14-FOG3 G4 (Java L108-111): gated on `fogControl.isVisibleTile(team,
  // tile.x, tile.y)` — NOTE the BUILDER's team, not the player team (Java
  // quirk: AI-team placements pass isVisibleTile's isAI short-circuit and
  // play audibly; replicated verbatim).
  if (fogControl.isVisibleTile(team, tile.x, tile.y)) {
    Fx.placeBlock.at(tile.drawx(), tile.drawy(), block.size);
    if (block.placeSound != null) getSound(block.placeSound).play(0.8);
  }

  // Java L118: block.placeEnded (Turret aim snap to the placed rotation,
  // environment world-edits) — fired at the end of constructFinish.
  block.placeEnded(tile, plan.rotation, plan.config);

  Events.fire(new BlockBuildEndEvent(tile, null, team, false, plan.config));
  // Java Logic.java L53-61: placedBlockCount counts the DEFAULT team only —
  // enemy AI construction must not complete BuildCount objectives (W11-R7 D3).
  if (team === state.rules.defaultTeam) {
    state.stats.placedBlockCount[block.name] = (state.stats.placedBlockCount[block.name] ?? 0) + 1;
  }
  state.stats.buildingsBuilt++;
}

/** ConstructBlock.deconstructFinish: remove the block + events/FX/stats. */
export function deconstructFinish(x: number, y: number, team: Team): void {
  const tile = world.tileBuilding(x, y);
  if (tile === null) return;
  const block = tile.block;

  // Java L63-68: break effect/sound → BlockBuildEndEvent → tile.remove().
  // (Java passes block.mapColor as the effect color — ConstructBlock.java L64.)
  // W14-FOG3 G4 (Java L61-68): gated on the PLAYER team's tile visibility.
  if (fogControl.isVisibleTile(Vars.player.team, tile.x, tile.y)) {
    Fx.breakBlock.at(tile.drawx(), tile.drawy(), block.size, block.mapColor);
    if (block.breakSound != null) getSound(block.breakSound).play(0.8);
  }
  Events.fire(new BlockBuildEndEvent(tile, null, team, true, null));
  state.stats.buildingsDeconstructed++;
  tile.remove();
}

// ===========================================================================
// build site creation (Java Build.beginPlace L71-160 / beginBreak L25-67)
// ===========================================================================

/** Look up an Fx effect by the block's string effect name (behavior-bridge
 *  convention — see effects.ts registerEffectRunner). */
function fxByName(name: string): Effect | null {
  const fx = (Fx as unknown as Record<string, unknown>)[name];
  return fx instanceof Effect ? fx : null;
}

/**
 * Java Build.beginPlace: turn a (validated) place plan into a construction
 * site at its tile (called lazily by the builder when in range — BuilderComp
 * L163-189). Returns the site (or null when impossible).
 */
export function placeBlockSite(plan: BuildPlan, team: Team): ConstructBuild | null {
  const block = plan.block;
  if (block === null) return null;
  const tile = world.tile(plan.x, plan.y);
  const construct = getConstructBlock(block.size);
  if (tile === null || construct === null) return null;

  // Java L95-118: repair derelict tile — placing the SAME block over a
  // derelict-team building (rules.derelictRepair on) instantly REPAIRS it:
  // no site, no resources; the building changes team and comes back enabled.
  // (Reached from a tryRepairDerelict tap plan or a direct same-block place.)
  if (
    tile.team() === Team.derelict && team !== Team.derelict && tile.block === block &&
    tile.build !== null && block.allowDerelictRepair && state.rules.derelictRepair
  ) {
    const build = tile.build;
    build.rotation = plan.rotation;
    build.changeTeam(team);
    build.enabled = true;
    if (build.power !== null) {
      build.power.links.length = 0;
      build.powerGraphRemoved();
    }
    build.checkAllowUpdate();
    build.updateProximity();
    build.onRepaired();
    world.tileChanges++; // Java L106: a repair should count as a tile change

    // Java L110-114 (Build.java derelict-repair path): placeEffect +
    // rotateBlock FX + playRepairSound, ALL gated on
    // fogControl.isVisibleTile(team, ...) — W14-FOG3 G4.
    if (fogControl.isVisibleTile(team, tile.x, tile.y)) {
      Fx.placeBlock.at(tile.drawx(), tile.drawy(), block.size);
      Fx.rotateBlock.at(build.x, build.y, block.size);
      getSound('blockRepair').play(0.8);
    }

    Events.fire(new BlockBuildEndEvent(tile, null, team, false, build.config()));
    return null; // plan consumed — the caller drops it
  }

  // Java L121-126: break all props in the way (alwaysReplace) with their
  // break effects (block.mapColor — Java L123).
  tile.getLinkedTilesAsCons(block, (t) => {
    if (!t.block.isAir() && t.block.alwaysReplace) {
      if (t.block.breakEffect !== null) {
        const brk = fxByName(t.block.breakEffect);
        if (brk !== null) brk.at(t.drawx(), t.drawy(), t.block.size, t.block.mapColor);
      }
      t.remove();
    }
  });

  // Java L136: `previous` is read AFTER the props are broken — an alwaysReplace
  // prop on the center tile is already gone and is never kept as `previous`.
  const previous = tile.block;

  // Java L140: beforePlaceBegan (core-upgrade item carry-over) runs before
  // the site replaces the tile.
  block.beforePlaceBegan(tile, previous);

  tile.setBlock(construct, team, plan.rotation, () => new ConstructBuild().setConstruct(plan, block));
  const site = tile.build;
  if (site instanceof ConstructBuild) {
    // Java L153: setConstruct(previous.size == sub.size ? previous : Blocks.air,
    // result) — the replaced block is only kept (drawn under / refunded on
    // undo) when it fills the same footprint.
    site.previous = !previous.isAir() && previous.size === construct.size ? previous : null;
    // Java beginPlace L157: the event fires AFTER the site exists.
    Events.fire(new BlockBuildBeginEvent(tile, team, null, false));
    // Java L159: placeBegan (core-upgrade instant completion) — after the
    // event, at the very end of beginPlace.
    block.placeBegan(tile, previous);
    return site;
  }
  return null;
}

/**
 * Java Build.beginBreak: turn a break plan into a deconstruction site over
 * the existing building. Returns the site (or null).
 */
export function deconstructSite(x: number, y: number, team: Team): ConstructBuild | null {
  const tile = world.tileBuilding(x, y);
  if (tile === null) return null;
  const block = tile.block;
  if (block.isAir()) return null;
  const construct = getConstructBlock(block.size);
  if (construct === null) return null;

  // Java L30-36: the site inherits the removed building's health FRACTION.
  const prevPercent = tile.build !== null ? tile.build.healthf() : 1;
  const rotation = tile.build !== null ? tile.build.rotation : 0;

  // Java L42-45: instantly deconstruct (no refund) when the block says so.
  if (block.instantDeconstruct) {
    deconstructFinish(tile.x, tile.y, team);
    return null;
  }

  if (tile.build !== null) {
    tile.build.onDeconstructed(null);
    // Java L53: tile.build.dead = true — the old building entity is spent
    tile.build.dead = true;
  }

  tile.setBlock(construct, team, rotation, () => new ConstructBuild().setDeconstruct(block, block, tile.x, tile.y));
  const site = tile.build;
  if (site instanceof ConstructBuild) {
    // Java L60: tile.build.health = tile.build.maxHealth * prevPercent
    // (maxHealth = the buildN block's own 10 HP).
    site.health = site.maxHealth * prevPercent;
    // Java beginBreak L66: the event fires AFTER the site exists (listeners
    // see the construct block, not the removed one).
    Events.fire(new BlockBuildBeginEvent(tile, team, null, true));
    return site;
  }
  return null;
}

/**
 * Breaking an existing build SITE (Java: the site is driven by a BREAK plan —
 * BuilderComp L196-218 → ConstructBuild.deconstruct resets the accumulators
 * via the wasConstructing branch L339-343): the site's own progress reverses,
 * refunding what was consumed.
 */
export function flipSiteToDeconstruct(site: ConstructBuild): void {
  const block = site.plan?.block ?? site.previous;
  if (block === null) return;
  const reqs = block.requirements;

  Events.fire(new BlockBuildBeginEvent(site.tile!, site.team, null, true));

  site.deconstruct = true;
  site.previous = block;
  site.plan = new BuildPlan(site.tile!.x, site.tile!.y);
  site.plan.block = block;
  site.plan.progress = site.progressv;
  // Java L339-343: switching construct→deconstruct resets the accumulators
  // (itemsLeft KEEPS its value: the deconstruct accounting tops it back up to
  // the requirement as progress reverses, so the refund equals exactly what
  // was consumed).
  site.acc = new Array<number>(reqs.length).fill(0);
  site.totalAcc = new Array<number>(reqs.length).fill(0);
  site.buildCost = block.buildTime * state.rules.buildCostMultiplier;
  site.noItems = false;
}

/**
 * Placing the SAME block over an existing DECONSTRUCTION site resumes
 * construction (Java BuilderComp.java L196 lets the place plan through when
 * cb.current == current.block, and ConstructBuild.construct L278-292 flips
 * the mode: the accumulators are NOT reset — the re-init guard only fires on
 * a requirements-length mismatch — so progress continues from wherever the
 * reversal stopped and re-consumes from there).
 */
export function flipSiteToConstruct(site: ConstructBuild, plan: BuildPlan): void {
  site.deconstruct = false;
  site.plan = plan;
  site.noItems = false;
}

/**
 * Wires the registered build1..build16 content blocks (content/blocks.ts rows)
 * to this class: Java ConstructBlock.init does `consBlocks[size-1] = this`
 * (deconstructThreshold stays the Block default 0 — the deconstruct finish
 * check reads the TARGET block's threshold, ConstructBlock.java L382).
 * Called once after content load.
 */
export function initConstructBlocks(): void {
  for (let size = 1; size <= Vars.maxBlockSize; size++) {
    const block = content.getByName<Block>(ContentType.block, 'build' + size);
    if (block === null) continue;
    block.buildType = () => new ConstructBuild();
    constructBlocks[size - 1] = block;
  }
}

// ===========================================================================
// build beam (Java BuilderComp.drawBuilding → Shaders.buildbeam; the port's
// Drawf.buildBeam triangle variant is already established in defense.ts)
// ===========================================================================

/** Drawf.buildBeam (Drawf.java L131-157) — beam quad from a builder to a site. */
export function drawBuildBeam(x: number, y: number, tx: number, ty: number, radius: number, color: Color): void {
  if (Draw.batch === null) return;
  const ang = Mathf.angleDeg(tx - x, ty - y);

  // four target corners, sorted by descending angle distance; the two closest
  // to the beam direction form the beam edge (Java Arrays.sort + findClosest)
  const corners: [number, number][] = [
    [tx - radius, ty - radius], [tx + radius, ty - radius],
    [tx - radius, ty + radius], [tx + radius, ty + radius],
  ];
  const angDist = (a: number, b: number): number => {
    const d = Math.abs(a - b) % 360;
    return d > 180 ? 360 - d : d;
  };
  const cornerAng = (c: [number, number]): number => Mathf.angleDeg(c[0] - x, c[1] - y);
  corners.sort((a, b) => angDist(cornerAng(b), ang) - angDist(cornerAng(a), ang));

  let close = corners[0];
  let best = Infinity;
  for (const c of corners) {
    const d = (c[0] - x) * (c[0] - x) + (c[1] - y) * (c[1] - y);
    if (d < best) {
      best = d;
      close = c;
    }
  }

  const x1 = corners[0][0], y1 = corners[0][1];
  const x3 = corners[1][0], y3 = corners[1][1];

  const pz = Draw.z();
  Draw.z(Layer.buildBeam);
  Draw.color(color, 0.3 + 0.07 * Math.abs(Math.sin(Time.time / 15))); // buildbeam.frag pulse
  if (close !== corners[0] && close !== corners[1]) {
    Fill.tri(x, y, x1, y1, close[0], close[1]);
    Fill.tri(x, y, x3, y3, close[0], close[1]);
  } else {
    Fill.tri(x, y, x1, y1, x3, y3);
  }
  Draw.z(pz);
  Draw.color();
}
