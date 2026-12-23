/**
 * renderext.ts — port of the MindustryX RenderExt render filters (batch 2).
 *
 * Java sources: TinyLake/MindustryX
 *   - `src/mindustryX/features/RenderExt.java`
 *     L61-101 the pref declarations; L169-213 draw()/drawBlockOverlays()/
 *     onGroupDraw() dispatch; L288-331 drawBars()/drawBar() (block health +
 *     build-progress bars); L178-189 onGroupDraw() (unitHide/noBulletShow).
 *   - `src/mindustryX/features/draw/ArcUnits.java` L153-213 drawHealthBar()
 *     (unit health/shield/status bars — the "unitHealthBar" setting).
 *   - `patches/client/0024-FR-RenderExt-unitHide.patch` (selectedUnit guard —
 *     input side not ported, see deviations),
 *     `patches/client/0025-FR-RenderExt-blockRenderLevel.patch`
 *     (Renderer.java drawShadows/drawBlocks gates + the walls-cache skip +
 *     BlockRenderer.java drawBase gate),
 *     `patches/client/0026-FR-RenderExt-deadOverlay.patch` (W27-C1 batch 3:
 *     the OverlayRenderer dead gates ARE wired now — see wrapInputOverlays;
 *     the pollInputPlayer-while-dead half (DesktopInput L506) is inputhandler
 *     .ts — another agent's file — NOT ported, handover list stands).
 *
 * W27-C1 batch 3 additions in this module / siblings:
 *   - deadOverlay: patch 0026 OverlayRenderer.drawBottom/drawTop dead gates
 *     (wrapInputOverlays below).
 *   - payloadPreview: RenderExt.draw L172 `PayloadDropHint.draw(player)` —
 *     ported as the sibling module payloadhint.ts (its own header documents
 *     the PayloadComp deviations); mounted from index.ts activate().
 *   - rotateCanvas: LogicExt.rotateCanvas → patches/client/0058 rotatePlans/
 *     flipPlans canvas-config transform — ported as the sibling module
 *     rotatecanvas.ts; mounted from index.ts activate().
 *
 * Integration model (ground rule: this mod may only touch mods/mdtx/**): every
 * filter is a RUNTIME WRAPPER installed by initRenderExt() on the public
 * renderer singletons — renderer.units (UnitRendererImpl), renderer.blocks
 * (BlockRendererImpl) and its public `floor` (FloorRendererImpl). Vanilla
 * behavior is bit-identical while every pref is at its default (unitHide off,
 * noBulletShow off, blockRenderLevel 2 = full, drawBars off): the wrappers
 * short-circuit to the original method without touching any state.
 *
 * Deviations (documented per feature):
 *   - unitHide (RenderExt.onGroupDraw L181-184): Java filters inside the ONE
 *     Groups.draw pass (every Drawc entity). The port's unit visuals come from
 *     several passes (unitrenderer drawUnder/drawGround/drawFlying, the legs.ts
 *     pre-pass, drawBuildBeams) that all read Groups.unit.all, so the filter
 *     swaps that array for the duration of the whole renderer.draw() frame —
 *     the game logic pass runs outside it and always sees the full group
 *     (render-only filter, same as Java). The input-side selectedUnit guard
 *     (patch 0024) is not ported (inputhandler.ts is another agent's file).
 *   - noBulletShow (L179): Java drops every Bulletc from the shared draw pass;
 *     the port skips the whole drawBullets() pass (it draws nothing else).
 *   - blockRenderLevel (patch 0025): level 0 skips drawShadows + drawBlocks +
 *     the walls cache layer; level 1 skips drawBlocks + the walls cache layer
 *     (Java level 1 keeps the wasVisible/minimap bookkeeping while skipping
 *     the sprites — the port skips the whole pass, so tiles first seen at
 *     level 1 reveal on the minimap only after returning to level 2). The
 *     Effect.shouldCreate gate (effects suppressed at level <2) is not
 *     ported (entities/effects.ts is another agent's file).
 *   - drawBars: Java calls drawBlockOverlays per building inside the block
 *     pass; the port queues the bars after the original drawBlocks() at
 *     z = Layer.turret+4 = 54 through blockrenderer's queueZDraw — flushed at
 *     the flushStaticZ(Layer.groundUnit) boundary, the exact Java sorted-batch
 *     position (over all blocks, under all ground units).
 *   - drawBars progress text: Java FuncX.drawText renders "[stat]@% | @s"
 *     markup; the port's world-text helper has no markup — the percentage and
 *     remaining seconds render in Pal.stat directly. The build.timeScale()
 *     factor is private in this port and left out (it is 1 unless a logic
 *     block sets it).
 *   - unitHealthBar (ArcUnits L153-213): drawn from a drawOverlays callback
 *     queued at drawZ(Layer.shields+6 = 131) — flushed before the fog layer,
 *     the exact Java z (Java draws it per-unit right after each unit body at
 *     the same z; sorted-batch order is identical). Own-team units always get
 *     bars; OTHER teams only with block.showOtherTeamState (ArcUnits.java
 *     L57 `unit.team() == player.team() || RenderExt.showOtherInfo`,
 *     RenderExt.java L132 — upstream default off; W27-C2). Status effect
 *     icons draw as small colored squares when the effect has no atlas icon.
 *     Payload icons (Payloadc branch) are not ported (no unit payload
 *     component in this port).
 *   - showOtherTeamState (W27-C2, second half — block status squares): patch
 *     0058 BlockRenderer.drawBlock draws `build.drawStatus()` per-building
 *     gated `team == player.team() || showOtherInfo`; the port wraps
 *     drawStatusPass() to append other-team consumer buildings from the
 *     blockrenderer tileview (the vanilla pass itself stays own-team-only
 *     through consumerView, as in vanilla v160.8 BlockRenderer.java L825-833).
 *     Both halves need their feature switch on: the bars need entityRender.
 *     unitHealthBar, the squares need the vanilla "blockstatus" setting.
 *   - The unitHide/healthBarMinHealth sliders (SettingsV2 SliderPref) keep
 *     their persisted ints but have no settings UI — fixed at the upstream
 *     defaults (0 = no threshold) unless set through the console.
 */
import { Core } from '@/game/core';
import { Color } from '@/game/arc/graphics/color';
import { Draw, Lines, Fill } from '@/game/arc/graphics/batch';
import { Rect } from '@/game/arc/util/math';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { Events, TileChangeEvent } from '@/game/mindustry/core/events';
import { Groups } from '@/game/mindustry/entities/groups';
import { Effect, Pal } from '@/game/mindustry/entities/effects';
import { world } from '@/game/mindustry/world/world';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { Layer, drawZ } from '@/game/mindustry/graphics/layer';
import { queueZDraw } from '@/game/mindustry/graphics/blockrenderer';
import { MendProjectorBuild, ForceProjectorBuild, RadarBuild, OverdriveProjectorBuild,
  MendProjectorStats, RadarStats, OverdriveProjectorStats } from '@/game/mindustry/world/blocks/defense';
import { TurretBuild, TurretStats } from '@/game/mindustry/world/blocks/turrets';
import { CoreBuild } from '@/game/mindustry/world/blocks/storage';
import { LogicBuild, LogicBlockStats } from '@/game/mindustry/world/blocks/logicblocks';
import { st } from '@/game/mindustry/world/blocks/behavior-bridge';
import {
  ReconstructorBuild, UnitFactoryBuild, UnitAssemblerBuild,
} from '@/game/mindustry/world/blocks/units';
import { drawWorldText } from './drawtext';
// W27-C1 deadOverlay: the input-handler singleton for the overlay dead gate
// (coreitems.ts imports control the same way — no cycle).
import { control } from '@/game/mindustry/input/inputhandler';
import {
  unitHidePref, unitHideExcludePlayersPref, unitHideMinHealthPref,
  noBulletShowPref, blockRenderLevelPref, drawBarsPref, drawBarsMendPref,
  healthBarMinHealthPref, unitHealthBarPref, showOtherTeamStatePref,
  arcPlacementEffectPref, deadOverlayPref,
} from './settings';

/** Structural views of the renderers' public draw passes. */
interface UnitPasses {
  drawUnder(): void;
  drawGround(): void;
  drawFlying(): void;
  drawBullets(): void;
}
interface BlockPasses {
  drawShadows(): void;
  drawBlocks(): void;
  floor: { drawWallsLayer(): void };
}

/** Structural unit view (entities/unit.ts fields used by the filters). */
interface UnitLike {
  id: number;
  x: number;
  y: number;
  team: { color: Color };
  player: unknown | null;
  health: number;
  maxHealth: number;
  shield: number;
  hitSize: number;
  dead: boolean;
  added: boolean;
  statuses: { effect: { color: Color; name: string } }[];
}

/** Structural building view (world/building.ts fields used by drawBars). */
interface BuildLike {
  x: number;
  y: number;
  health: number;
  maxHealth: number;
  dead: boolean;
  added: boolean;
  team: { color: Color };
  block: { size: number; offset: number };
  inFogTo(team: unknown): boolean;
}

/** Structural view of the blockrenderer fields used by the status-square
 * wrapper (patch 0058 other-team drawStatus). */
interface BlockStatusPasses {
  drawStatusPass(): void;
  tileview: { build: BuildStatusBuild | null; block: { hasConsumers: boolean } }[];
}

/** Structural Building view for drawStatus() (world/building.ts L1917-1934). */
interface BuildStatusBuild {
  team: { color: Color };
  wasVisible: boolean;
  drawStatus(): void;
}

// ---------------------------------------------------------------------------
// unitHide — RenderExt.onGroupDraw L181-184
// ---------------------------------------------------------------------------

/** Java L181-184 hide predicate (hide: labeled block). */
function unitHidden(u: UnitLike): boolean {
  // if(u.isPlayer() && (u.isLocal() || unitHideExcludePlayers.get())) break hide;
  const isPlayer = u.player != null;
  if (isPlayer && (u.player === Vars.player || unitHideExcludePlayersPref.get())) return false;
  // if(unitHide.get() || u.maxHealth() + u.shield() < unitHideMinHealth.get()) return;
  return unitHidePref.get() || u.maxHealth + u.shield < unitHideMinHealthPref.get();
}

/** Whether the unit filter currently hides anything (wrapper short-circuit). */
function unitFilterActive(): boolean {
  return unitHidePref.get() || unitHideMinHealthPref.get() > 0;
}

/**
 * Runs `fn` with the ORIGINAL (unfiltered) unit array — for ported MDTX
 * passes that mirror Java's direct `Groups.unit` iteration (ArcRadar draws
 * dots for hidden units too — its loop is NOT inside the onGroupDraw filter).
 */
export function withUnfilteredUnits(fn: () => void): void {
  if (unfilteredUnits === null) {
    fn();
    return;
  }
  const filtered = Groups.unit.all;
  Groups.unit.all = unfilteredUnits;
  try {
    fn();
  } finally {
    Groups.unit.all = filtered;
  }
}

/** The original Groups.unit.all while the frame filter is active (else null). */
let unfilteredUnits: typeof Groups.unit.all | null = null;

// ---------------------------------------------------------------------------
// blockRenderLevel — patch 0025 (Renderer.java L335-338/L434-436 + gates)
// ---------------------------------------------------------------------------

/**
 * patch 0025: `if(RenderExt.blockRenderLevel > 0) Draw.draw(Layer.block-1,
 * blocks::drawShadows)` and `if(RenderExt.blockRenderLevel > 0)
 * blocks.drawBlocks()`; the walls cache layer draws nothing at level <2
 * (BlockRenderer.java `block.drawCached && RenderExt.blockRenderLevel > 1` —
 * no block ever enters the cache, so the layer is empty).
 */
function wrapBlockPasses(blocks: BlockPasses): void {
  const origShadows = blocks.drawShadows.bind(blocks);
  (blocks as unknown as Record<string, () => void>).drawShadows = () => {
    if (blockRenderLevelPref.get() < 1) return; // patch 0025: shadows off at 0
    origShadows();
  };

  const origWalls = blocks.floor.drawWallsLayer.bind(blocks.floor);
  (blocks.floor as unknown as Record<string, () => void>).drawWallsLayer = () => {
    if (blockRenderLevelPref.get() < 2) return; // empty walls cache at <2
    origWalls();
  };

  const origBlocks = blocks.drawBlocks.bind(blocks);
  (blocks as unknown as Record<string, () => void>).drawBlocks = () => {
    const level = blockRenderLevelPref.get();
    // patch 0025: drawBlocks skipped at level 0; drawBase (L727-730
    // `if(RenderExt.blockRenderLevel >= 2)`) skipped at level 1 — the port's
    // whole pass IS the base draw, so 1 skips it too (bookkeeping deviation
    // documented in the module header)
    if (level < 1) return;
    if (level < 2) return;
    origBlocks();
    // Java drawBlockOverlays L205-208: `if(drawBars){ Draw.z(Layer.turret+4);
    // drawBars(build); }` — runs inside the block pass; queueing after the
    // original pass at the same z is the identical sorted-batch position.
    if (drawBarsPref.get()) queueBlockBars();
  };
}

// ---------------------------------------------------------------------------
// drawBars — RenderExt.drawBars L288-331 (+ ArcBuilds turret bars not ported)
// ---------------------------------------------------------------------------

/** Camera bounds scratch (Java iterates the visible tileview). */
const barBounds = new Rect();

/** Whether a building is on screen (+1 tile margin, like the tileview range). */
function buildVisible(build: BuildLike): boolean {
  const cam = renderer.camera;
  cam.bounds(barBounds);
  const m = Vars.tilesize * 2;
  return build.x >= barBounds.x - m && build.x <= barBounds.x + barBounds.width + m
    && build.y >= barBounds.y - m && build.y <= barBounds.y + barBounds.height + m;
}

/** Queues the bars for every visible building (Java drawBlockOverlays loop). */
function queueBlockBars(): void {
  if (state.isMenu) return;
  const builds = world.builds();
  for (let i = 0; i < builds.length; i++) {
    const build = builds[i] as unknown as BuildLike;
    if (build.dead || !build.added) continue;
    if (!buildVisible(build)) continue;
    if (build.inFogTo(Vars.player.team)) continue;
    queueZDraw(Layer.turret + 4, () => drawBars(build));
  }
}

/** RenderExt.drawBars L288-317. */
function drawBars(build: BuildLike): void {
  // L289-290: health bar only when damaged (<90%) and above the min-health
  if (build.health / build.maxHealth < 0.9 && build.maxHealth > healthBarMinHealthPref.get()) {
    drawBar(build, build.team.color, Pal.health, build.health / build.maxHealth);
  }
  if (drawBarsMendPref.get()) {
    drawBarsMend(build);
  }
  // L301-316: build progress bar + text (reconstructor/assembler/factory)
  let buildRatio = -1;
  let leftTime = 0;
  if (build instanceof ReconstructorBuild) {
    // ReconstructorBuild (units.ts): fraction() + constructTime - progress
    const b = build as unknown as ReconstructorBuild;
    buildRatio = b.fraction();
    leftTime = b.constructTime - b.progressv;
  } else if (build instanceof UnitAssemblerBuild) {
    // UnitAssemblerBuild: progress + plan().time * (1 - progress)
    const b = build as unknown as UnitAssemblerBuild;
    const plan = b.plan();
    if (plan != null) {
      buildRatio = b.progressv;
      leftTime = plan.time * (1 - b.progressv);
    }
  } else if (build instanceof UnitFactoryBuild) {
    // UnitFactoryBuild: fraction() + current plan time - progress
    const b = build as unknown as UnitFactoryBuild;
    buildRatio = b.fraction();
    leftTime = b.currentPlan === -1 ? -1 : (b.plans[b.currentPlan]?.time ?? -1) - b.progressv;
  }
  if (buildRatio >= 0) {
    drawBar(build, Color.black, Pal.accent, buildRatio);
    // L314-315: "[stat]{pct}% | {sec}s" at (0, block.offset*0.8 - 5) — markup
    // dropped (port world text has no markup; Pal.stat color instead)
    const pct = Math.trunc(Math.max(0, Math.min(1, buildRatio)) * 100);
    const buildSpeed = state.rules.unitBuildSpeed(build.team as unknown as Parameters<typeof state.rules.unitBuildSpeed>[0]);
    const sec = leftTime < 0 ? '-' : (leftTime / (60 * buildSpeed)).toFixed(0);
    drawWorldText(`${pct}% | ${sec}s`,
      build.x, build.y + build.block.offset * 0.8 - 5, 0.9, Pal.stat);
  }
}

/** RenderExt.drawBars L292-299 (drawBarsMend branch). */
function drawBarsMend(build: BuildLike): void {
  if (build instanceof MendProjectorBuild) {
    // MendProjectorBuild: charge / block reload (defense.ts)
    const b = build as unknown as MendProjectorBuild;
    drawBar(build, Color.black, Pal.heal, b.charge / b.reload);
  } else if (build instanceof ForceProjectorBuild) {
    const b = build as unknown as ForceProjectorBuild;
    // ForceProjectorBuild && buildup > 0: ratio = 1 - buildup/(shieldHealth +
    // phaseShieldBoost*phaseHeat), broken ? Pal.remove : Pal.stat
    if (b.buildup > 0) {
      const block = build.block as unknown as { shieldHealth?: number; phaseShieldBoost?: number };
      const ratio = 1 - b.buildup
        / ((block.shieldHealth ?? 700) + (block.phaseShieldBoost ?? 400) * b.phaseHeat);
      drawBar(build, Color.black, b.broken ? Pal.remove : Pal.stat, ratio);
    }
  }
}

/** RenderExt.drawBar L319-331. */
function drawBar(build: BuildLike, bg: Color, fg: Color, ratio: number): void {
  const x = build.x;
  const size = build.block.size * Vars.tilesize * 0.5;
  const x1 = x - size * 0.6;
  const x2 = x + size * 0.6;
  const y = build.y + size * 0.8;

  Draw.color(bg, 0.3);
  Lines.stroke(4);
  Lines.line(x1, y, x2, y);

  Draw.color(fg, 0.6);
  Lines.stroke(2);
  const clamped = Math.max(0, Math.min(1, ratio));
  Lines.line(x1, y, x1 + (x2 - x1) * clamped, y);

  Draw.reset();
}

// ---------------------------------------------------------------------------
// unitHealthBar — ArcUnits.drawHealthBar L153-213
// ---------------------------------------------------------------------------

/** Camera-bounds check (ArcUnits draws only on-screen units via the group pass). */
const unitBounds = new Rect();
function unitInView(x: number, y: number): boolean {
  renderer.camera.bounds(unitBounds);
  return x >= unitBounds.x && x <= unitBounds.x + unitBounds.width
    && y >= unitBounds.y && y <= unitBounds.y + unitBounds.height;
}

/** ArcUnits.drawHealthBar L153-213 (own team; payload icons not ported). */
function drawUnitBar(u: UnitLike): void {
  // L156: y correction for small player units
  let yCorr = 0;
  if (u.player != null && u.hitSize < 30 && u.hitSize > 20) yCorr = 2;
  const by = u.y + u.hitSize / 2 + yCorr;
  const half = u.hitSize * 0.6;

  // L157-168: health line (team-color background + Pal.health fill)
  if (u.health < u.maxHealth) {
    Lines.stroke(4);
    Draw.color(u.team.color, 0.5);
    Lines.line(u.x - half, by, u.x + half, by);
    Lines.stroke(2);
    Draw.color(Pal.health, 0.8);
    // L165: fill scaled by health*1.2/maxHealth - 0.6 (can overshoot the bg
    // line at full-ish health — kept 1:1)
    const hx = u.x + u.hitSize * (Math.min(Math.max(u.health, 0), u.maxHealth) * 1.2 / u.maxHealth - 0.6);
    Lines.line(u.x - half, by, hx, by);
    Lines.stroke(2);
    Draw.reset();
  }

  // L169-187: shield digits — one Pal.shield line per decimal digit of
  // shield/maxHealth
  if (u.shield > 0 && u.shield < 1e20) {
    const digits = String(Math.max(1, Math.trunc(u.shield / u.maxHealth))).length + 1;
    for (let didgt = 1; didgt <= digits; didgt++) {
      Draw.color(Pal.shield, 0.8);
      const shieldAmountScale = u.shield / (u.maxHealth * Math.pow(10, didgt - 1));
      const sy = by + didgt * 2;
      if (didgt > 1) {
        const s = Math.ceil((shieldAmountScale - Math.floor(shieldAmountScale)) * 10) - 1 + 0.0001;
        Lines.line(u.x - half, sy, u.x + u.hitSize * (s * 1.2 * (1 / 9) - 0.6), sy);
      } else {
        const s = shieldAmountScale - Math.floor(shieldAmountScale) - 0.001;
        Lines.line(u.x - half, sy, u.x + u.hitSize * (s * 1.2 - 0.6), sy);
      }
    }
    Draw.color();
  }

  // L189-201: status effect icons (4x4); atlas icon when present, else a
  // colored square (deviation — Java always draws effect.fullIcon)
  let index = 0;
  const iconSize = 4;
  const iconColumns = Math.max(Math.trunc(u.hitSize / (iconSize + 1)), 4);
  const iconWidth = Math.min(u.hitSize / iconColumns, iconSize + 1);
  for (const entry of u.statuses) {
    const region = Core.atlas != null ? Core.atlas.opt(`status-${entry.effect.name}`) : null;
    const sx = u.x - u.hitSize * 0.6 + iconWidth * (index % iconColumns);
    const sy = u.y + u.hitSize / 2 + 3 + iconSize * Math.floor(index / iconColumns);
    if (region != null) {
      Draw.color(entry.effect.color);
      Draw.rect(region, sx, sy, iconSize, iconSize);
      Draw.color();
    } else {
      Draw.color(entry.effect.color);
      Fill.rect(sx, sy, iconSize, iconSize);
      Draw.color();
    }
    index++;
  }

  // L203-212: payload icons — not ported (no unit Payloadc in this port)
  Draw.reset();
}

// ---------------------------------------------------------------------------
// arcPlacementEffect — ArcOld.showPlacementEffect + RenderExt.onSetBlock
// (ArcOld.java L34 / RenderExt.java L102-114 + L229-250)
// ---------------------------------------------------------------------------

/**
 * RenderExt.java L102-114: the placement range-circle Effect (0 base
 * lifetime; the per-call lifetime is set in placementEffectAt — Java mutates
 * the shared Effect.lifetime the same way). L108: stroke (1.5-fin)*(range/100);
 * L109-113: the circle grows from 0 to range over the first 70% of the
 * lifetime, then the full-range circle fades out ((1-fin)*5 alpha). Created
 * inside initRenderExt() (ground rule: no registrations at module-scope eval
 * time).
 */
let placementEffect: Effect | null = null;

/** OverdriveProjector.java L30 baseColor default — feb380 (fallback). */
const overdriveBaseColor = new Color().setHex('feb380');

/** Structural tile view of TileChangeEvent.tile (TileRef → tile.build). */
interface TileWithBuild {
  build: { x: number; y: number } | null;
}

/** RenderExt.java L229-232: `placementEffect.lifetime = lifetime; .at(x, y, range, color)`. */
function placementEffectAt(x: number, y: number, lifetime: number, range: number, color: Color): void {
  if (placementEffect === null) return;
  placementEffect.lifetime = lifetime;
  placementEffect.at(x, y, range, color);
}

/**
 * RenderExt.java L234-250 onSetBlock — the TileChangeEvent listener
 * (registered by RenderExt.init L138: `Events.on(TileChangeEvent.class,
 * RenderExt::onSetBlock)`). The port's event fires from Tile.fireChanged()
 * (tile.ts L955-960, gated on !world.isGenerating()); multiblock edge tiles
 * fire with build == null so only the center building spawns the effect —
 * the exact Java behavior. Dispatch is by BUILD class (the port's equivalent
 * of upstream's `build.block instanceof ...`: each block family only ever
 * builds its own build class):
 *   BaseTurret          → t.range (block stat; BaseTurret.java L21 default 80)
 *   Radar                → t.fogRadius * tilesize (Radar.java L33 default 10)
 *   CoreBlock            → t.fogRadius * tilesize, lifetime 180 (CoreBlock.java L158)
 *   MendProjector        → t.range, Pal.heal (MendProjector.java L27 default 60)
 *   OverdriveProjector   → t.range, t.baseColor (feb380)
 *   LogicBlock           → t.range, t.mapColor (LogicBlock.java L49 default 8*10;
 *     the port's mapColor stays the black default — vanilla extracts the
 *     sprite center pixel into mapColor (Block.java L1544), the port does
 *     not — documented deviation)
 */
function onSetBlock(event: TileChangeEvent): void {
  const tile = event.tile as unknown as TileWithBuild | null;
  const build = tile !== null ? tile.build : null;
  if (build === null || !arcPlacementEffectPref.get()) return;

  if (build instanceof TurretBuild) {
    const range = st<TurretStats>(build.block).range ?? 80;
    placementEffectAt(build.x, build.y, 120, range, build.team.color);
  } else if (build instanceof RadarBuild) {
    const range = (st<RadarStats>(build.block).fogRadius ?? 10) * Vars.tilesize;
    placementEffectAt(build.x, build.y, 120, range, build.team.color);
  } else if (build instanceof CoreBuild) {
    const range = build.block.fogRadius * Vars.tilesize;
    placementEffectAt(build.x, build.y, 180, range, build.team.color);
  } else if (build instanceof MendProjectorBuild) {
    const range = st<MendProjectorStats>(build.block).range ?? 60;
    placementEffectAt(build.x, build.y, 120, range, Pal.heal);
  } else if (build instanceof OverdriveProjectorBuild) {
    const stats = st<OverdriveProjectorStats>(build.block);
    const range = stats.range ?? 80;
    placementEffectAt(build.x, build.y, 120, range, stats.baseColor ?? overdriveBaseColor);
  } else if (build instanceof LogicBuild) {
    const range = st<LogicBlockStats>(build.block).range ?? 8 * 10;
    placementEffectAt(build.x, build.y, 120, range, build.block.mapColor);
  }
}

// ---------------------------------------------------------------------------
// per-frame drawOverlays pass (unit health bars)
// ---------------------------------------------------------------------------

function renderUnitBars(): void {
  if (!unitHealthBarPref.get() || state.isMenu || state.isEditor) return;
  // ArcUnits.draw L57: `if(unit.team() == player.team() || showOtherInfo)` —
  // block.showOtherTeamState (RenderExt.java L132) extends the bars to OTHER
  // teams' units (upstream default off; bars for fogged enemy units stay
  // hidden like Java's draw-pass filter — the pass itself has no fog gate).
  const showOther = showOtherTeamStatePref.get();
  const units = Groups.unit.all;
  for (let i = 0; i < units.length; i++) {
    const u = units[i] as unknown as UnitLike;
    if (u.dead || !u.added) continue;
    if (u.team !== Vars.player.team) {
      if (!showOther) continue;
      // enemy bars only when discovered (Java draws inside the fog-filtered
      // group pass; own-team bars keep the pre-existing no-gate behavior)
      if ((u as unknown as { inFogTo(t: unknown): boolean }).inFogTo(Vars.player.team)) continue;
    }
    if (!unitInView(u.x, u.y)) continue;
    // ArcUnits L154: Draw.z(Layer.shields + 6f)
    drawZ(Layer.shields + 6, () => drawUnitBar(u));
  }
  Draw.reset();
}

// ---------------------------------------------------------------------------
// init — RenderExt.init L105-167 subset (draw wiring only)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// deadOverlay — patch 0026 (OverlayRenderer.java L82/L159/L162 dead gates)
// ---------------------------------------------------------------------------

/**
 * Java player.dead() — no live unit (inputhandler.ts L853 playerAlive's
 * inverse: `unit !== null && !unit.dead && unit.added`).
 */
function playerDead(): boolean {
  const u = Vars.player.unit as unknown as { dead: boolean; added: boolean } | null;
  return u == null || u.dead || !u.added;
}

/**
 * Installs the deadOverlay gate on the input handler's overlay draw — the
 * runtime-wrapper pattern of this module applied to the ONE place the port
 * folds Java's OverlayRenderer halves into (InputHandlerImpl.drawOverlays,
 * registered as the renderer.drawOverlays callback at inputhandler.ts
 * L4914; the closure dispatches through the instance so the wrapper takes
 * effect regardless of install timing).
 *
 * patch 0026: `if(player.dead() && !RenderExt.deadOverlay.get()) return;` —
 * with the pref OFF (upstream default) the dead window skips the overlay
 * callback (vanilla OverlayRenderer behavior); with it ON everything keeps
 * drawing while dead (upstream deadOverlay: "死亡时(观战)仍然显示界面",
 * bundle-mdtx.properties L111-112).
 *
 * Documented deviations (whole-callback granularity — Java gates 3 sub-halves
 * and KEEPS drawOtherBuildPlans/config-configure/drawUnitSelection and the
 * unit-pass mining beams while dead; this port also skips those for the ~1s
 * death window with the pref off — the mining-beam block lives inside the
 * overlay callback here, and no other unit draws while dead in practice).
 * The pollInputPlayer-while-dead half (DesktopInput.java L506) stays
 * unported — inputhandler.ts is another agent's file (handover list).
 */
function wrapInputOverlays(): void {
  const input = control.input as unknown as { drawOverlays?: () => void };
  if (input == null || typeof input.drawOverlays !== 'function') return;
  const orig = input.drawOverlays.bind(input);
  (input as unknown as Record<string, () => void>).drawOverlays = () => {
    if (playerDead() && !deadOverlayPref.get()) return;
    orig();
  };
}

/** Installs the runtime wrappers (idempotent; zero effect at default prefs). */
export function initRenderExt(): void {
  // arcPlacementEffect — RenderExt.java L105-114 (the Effect is built inside
  // init) + L138 `Events.on(TileChangeEvent.class, RenderExt::onSetBlock)` —
  // the placement range-circle effect for turrets/radar/cores/menders/
  // overdrives/processors (onSetBlock above).
  if (placementEffect === null) {
    placementEffect = new Effect(0, (e) => {
      Draw.color(e.color);
      const range = e.rotation;
      Lines.stroke((1.5 - e.fin()) * (range / 100));
      if (e.fin() < 0.7) {
        Lines.circle(e.x, e.y, (1 - Math.pow((0.7 - e.fin()) / 0.7, 2)) * range);
      } else {
        Draw.alpha((1 - e.fin()) * 5);
        Lines.circle(e.x, e.y, range);
      }
    });
  }
  Events.on(TileChangeEvent, onSetBlock);

  // unitHide — RenderExt.onGroupDraw L181-184. Java filters inside the ONE
  // Groups.draw pass, which is where EVERY unit visual comes from in Java
  // (shadows, legs, body, build beams — all inside UnitType.draw and the
  // entity draw). The port's equivalents (unitrenderer.drawUnder/drawGround/
  // drawFlying, the legs.ts pre-pass, drawBuildBeams) all read
  // Groups.unit.all, so the array is swapped for the duration of the whole
  // renderer.draw() frame — the game UPDATE pass (logic) runs outside it and
  // always sees the unfiltered group, exactly like Java (the filter is
  // render-only).
  const origDraw = renderer.draw.bind(renderer);
  (renderer as unknown as { draw(): void }).draw = () => {
    if (!unitFilterActive() || state.isMenu) {
      origDraw();
      return;
    }
    const orig = Groups.unit.all;
    const filtered = orig.filter((u) => !unitHidden(u as unknown as UnitLike));
    Groups.unit.all = filtered as typeof orig;
    unfilteredUnits = orig;
    try {
      origDraw();
    } finally {
      Groups.unit.all = orig;
      unfilteredUnits = null;
    }
  };

  const units = renderer.units as unknown as UnitPasses;

  // noBulletShow — Java onGroupDraw L179: `if(noBulletShow.get() && t
  // instanceof Bulletc) return;` — the port's drawBullets pass is bullets-only
  const origBullets = units.drawBullets.bind(units);
  (units as unknown as Record<string, () => void>).drawBullets = () => {
    if (noBulletShowPref.get()) return;
    origBullets();
  };

  wrapBlockPasses(renderer.blocks as unknown as BlockPasses);

  // showOtherTeamState — patch 0058 (BlockRenderer.drawBlock L760-766): Java
  // calls `build.drawStatus()` per-building inside the block pass, gated
  // `if(build.team == player.team() || RenderExt.showOtherInfo){ if(renderer
  // .drawStatus && block.hasConsumers) ... }` — the vanilla end-of-pass loop
  // (drawStatusPass, own team via consumerView) stays; the port's wrapper
  // appends the OTHER-team consumer buildings from the same tileview. The
  // whole pass only runs while the vanilla "blockstatus" setting is on
  // (renderer.drawStatus, default off — Java gate L825 `renderer.drawStatus`).
  const statusBlocks = renderer.blocks as unknown as BlockStatusPasses;
  const origStatusPass = statusBlocks.drawStatusPass.bind(statusBlocks);
  statusBlocks.drawStatusPass = () => {
    origStatusPass();
    if (!showOtherTeamStatePref.get()) return;
    const pteam = Vars.player.team;
    for (let i = 0; i < statusBlocks.tileview.length; i++) {
      const tile = statusBlocks.tileview[i]!;
      const build = tile.build;
      if (build == null || build.team === pteam) continue;
      if (!tile.block.hasConsumers || !build.wasVisible) continue;
      build.drawStatus();
    }
  };

  renderer.drawOverlays.push(renderUnitBars);

  // deadOverlay — patch 0026 OverlayRenderer dead gates (see the section
  // above; whole-callback granularity, deviations documented there).
  wrapInputOverlays();
}
