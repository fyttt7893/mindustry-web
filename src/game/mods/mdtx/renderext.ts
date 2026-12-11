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
 *     `patches/client/0026-FR-RenderExt-deadOverlay.patch` (NOT ported here —
 *     see the module footer: dead-player camera panning already works in this
 *     port; the pollInputPlayer-while-dead half needs inputhandler.ts changes
 *     owned by another agent → handover list).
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
 *     the same z; sorted-batch order is identical). Only own-team units get
 *     bars (Java: own team || showOtherInfo, default off). Status effect
 *     icons draw as small colored squares when the effect has no atlas icon.
 *     Payload icons (Payloadc branch) are not ported (no unit payload
 *     component in this port).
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
import { Groups } from '@/game/mindustry/entities/groups';
import { world } from '@/game/mindustry/world/world';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { Layer, drawZ } from '@/game/mindustry/graphics/layer';
import { queueZDraw } from '@/game/mindustry/graphics/blockrenderer';
import { Pal } from '@/game/mindustry/entities/effects';
import { MendProjectorBuild, ForceProjectorBuild } from '@/game/mindustry/world/blocks/defense';
import {
  ReconstructorBuild, UnitFactoryBuild, UnitAssemblerBuild,
} from '@/game/mindustry/world/blocks/units';
import { drawWorldText } from './drawtext';
import {
  unitHidePref, unitHideExcludePlayersPref, unitHideMinHealthPref,
  noBulletShowPref, blockRenderLevelPref, drawBarsPref, drawBarsMendPref,
  healthBarMinHealthPref, unitHealthBarPref,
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
// per-frame drawOverlays pass (unit health bars)
// ---------------------------------------------------------------------------

function renderUnitBars(): void {
  if (!unitHealthBarPref.get() || state.isMenu || state.isEditor) return;
  // ArcUnits.draw L57: own team (showOtherInfo default off — not ported)
  const units = Groups.unit.all;
  for (let i = 0; i < units.length; i++) {
    const u = units[i] as unknown as UnitLike;
    if (u.dead || !u.added) continue;
    if (u.team !== Vars.player.team) continue;
    if (!unitInView(u.x, u.y)) continue;
    // ArcUnits L154: Draw.z(Layer.shields + 6f)
    drawZ(Layer.shields + 6, () => drawUnitBar(u));
  }
  Draw.reset();
}

// ---------------------------------------------------------------------------
// init — RenderExt.init L105-167 subset (draw wiring only)
// ---------------------------------------------------------------------------

/** Installs the runtime wrappers (idempotent; zero effect at default prefs). */
export function initRenderExt(): void {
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

  renderer.drawOverlays.push(renderUnitBars);
}
