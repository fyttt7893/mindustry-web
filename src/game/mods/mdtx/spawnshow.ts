/**
 * spawnshow.ts — port of MindustryX ArcSpawnerShow (spawn-point inspector).
 *
 * Java source: TinyLake/MindustryX
 *   `src/mindustryX/features/ArcSpawnerShow.java` L29-83 (moved from
 *   mindustry.arcModule.toolpack.ArcScanMode), gated by RenderExt.java L68
 *   `spawnerWaveDisplay = CheckPref("gameUI.spawnerWaveDisplay", true)` and
 *   run from RenderExt.draw L170 `ArcSpawnerShow.update(player != null &&
 *   !player.dead() && spawnerWaveDisplay.get())`.
 *
 * Upstream behavior, when the CURSOR is within dropZoneRadius of a ground
 * spawn tile (L35):
 *   - flyer spawn line (L46-59): a line from the spawn tile toward the map
 *     edge (direction = map-center → tile, L41-44) with a dot sliding along
 *     it (curve of Time.time % 240), if any spawn group flies;
 *   - ground drop-zone rings (L63-67): a static circle at dropZoneRadius +
 *     a pulsing circle (Interp.pow3Out applied to the same 240-tick curve) +
 *     a countdown ARC filled by wavetime/waveSpacing + an orbiting dot at
 *     the arc's head (L66-70);
 *   - a HUD table at the projected tile position showing the countdown
 *     (FormatDefault.duration(wavetime/60)) and the wave's unit composition
 *     for this spawn point (ground vs flyer split, L53-59/74-79).
 *
 * Deviations (documented):
 *   - The HUD tables are replaced by two world-space text labels next to
 *     the spawn point (countdown + unit summary) — same information, no
 *     per-frame scene-table churn; the per-spawn ground/flyer split table
 *     is condensed into one line.
 *   - The unit summary lists the NEXT wave's groups (getSpawned at
 *     0-based wave index state.wave — the wave wavetime counts down to).
 */
import { Time } from '@/game/arc/util/time';
import { Mathf } from '@/game/arc/util/math';
import { Draw, Lines, Fill } from '@/game/arc/graphics/batch';
import { Color } from '@/game/arc/graphics/color';
import { Events, ResetEvent } from '@/game/mindustry/core/events';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { world } from '@/game/mindustry/world/world';
import { waves } from '@/game/mindustry/game/waves';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { Interp } from '@/game/mindustry/entities/effects';
import { content, ContentType } from '@/game/mindustry/core/content';
import { getUnicodeStr } from '@/game/mindustry/ui/icons';
import { UI } from '@/game/mindustry/ui/ui';
import { Layer } from '@/game/mindustry/graphics/layer';
import { drawWorldText, overlayZ } from './drawtext';
import { mouseWorld } from './mouseinfo';
import { mdt } from './mdtx-bundle';
import { spawnerShowPref } from './settings';
import type { UnitType } from '@/game/mindustry/content/units';

const tilesize = Vars.tilesize;
const summaryColor = new Color().setHex('#ffffff');

/** ArcSpawnerShow.update L29-83 (per-frame draw pass). */
function drawSpawnShow(): void {
  if (!spawnerShowPref.get()) return;
  // RenderExt.draw L170-171 gate: playing (not menu/editor), wave >= 1,
  // player alive
  if (!state.isGame || state.isEditor || state.wave < 1) return;
  const unit = Vars.player.unit as { x: number; y: number; dead: boolean } | null;
  if (unit == null || unit.dead) return;

  const pos = mouseWorld();
  const spawns = waves.spawns as { x: number; y: number }[];
  for (const tile of spawns) {
    // Java tile.worldx() = x*tilesize (Tile.java) — the drop-zone anchor
    const wx = tile.x * tilesize;
    const wy = tile.y * tilesize;
    // L35: cursor within dropZoneRadius of the spawn point
    if (Math.hypot(wx - pos.x, wy - pos.y) >= state.rules.dropZoneRadius) continue;
    drawSpawnPoint(wx, wy);
    return; // Java returns after the first matching tile (L80)
  }
}

/** The per-spawn-point drawing (ArcSpawnerShow L36-79). */
function drawSpawnPoint(wx: number, wy: number): void {
  const waveTeamColor = state.rules.waveTeam.color;
  const dropZone = state.rules.dropZoneRadius;
  // L36: 240-tick cycle, curve(120..240) — the pulsing ring phase
  const curve = Mathf.curve(Time.time % 240, 120, 240);

  Draw.z(Layer.effect - 2); // Java: Draw.z(Layer.effect - 2f)

  // flyer approach line (L41-59): direction = map center → tile, extended
  // to the map edge, with the dot sliding spawn→tile by `curve`
  const hasFlyer = state.rules.spawns.some((g) => {
    const t = content.getByName<UnitType>(ContentType.unit, g.type);
    return t != null && t.flying;
  });
  if (hasFlyer) {
    const centerX = (world.width() / 2) * tilesize;
    const centerY = (world.height() / 2) * tilesize;
    const angle = Math.atan2(wy - centerY, wx - centerX); // radians
    const trns = Math.max(world.width(), world.height()) * Math.SQRT2 * tilesize;
    const spawnX = Mathf.clamp(centerX + Math.cos(angle) * trns, 0, world.width() * tilesize);
    const spawnY = Mathf.clamp(centerY + Math.sin(angle) * trns, 0, world.height() * tilesize);

    Draw.color(waveTeamColor);
    Lines.stroke(4);
    Lines.line(wx, wy, spawnX, spawnY);
    Fill.circle(wx + (spawnX - wx) * curve, wy + (spawnY - wy) * curve, 8);
  }

  // ground rings (L63-67)
  Draw.color(waveTeamColor);
  Lines.stroke(4);
  if (curve > 0) Lines.circle(wx, wy, dropZone * Interp.pow3Out(curve));
  Lines.circle(wx, wy, dropZone);
  // countdown arc: wavetime/waveSpacing filled from the top (L66-67)
  const fraction = Mathf.clamp(state.wavetime / state.rules.waveSpacing, 0, 1);
  Lines.arc(wx, wy, dropZone - 3, fraction, 90);
  // orbiting head dot (L68-70)
  const ang = Math.PI / 2 + fraction * 2 * Math.PI;
  Fill.circle(wx + (dropZone - 3) * Math.cos(ang), wy + (dropZone - 3) * Math.sin(ang), 6);

  // countdown + next-wave summary as world text (replaces the HUD tables)
  const countdown = UI.formatTime(Math.max(state.wavetime, 0));
  const summary = spawnSummary();
  Draw.z(overlayZ);
  if (summary.length > 0) {
    drawWorldText(`${mdt('mdtx.spawner.ground')}: ${summary}`, wx, wy - 6, 0.5, waveTeamColor);
    drawWorldText(countdown, wx, wy + 6, 0.5, summaryColor);
  } else {
    drawWorldText(countdown, wx, wy, 0.5, summaryColor);
  }
  Draw.reset();
}

/** Unit summary of the NEXT wave (WaveInfo.unitTable condensed to one line). */
let summaryCache = '';
let summaryWave = -1;
function spawnSummary(): string {
  if (summaryWave !== state.wave) {
    summaryWave = state.wave;
    const parts: string[] = [];
    for (const g of state.rules.spawns) {
      const amount = g.getSpawned(state.wave); // next wave (0-based index)
      if (amount === 0) continue;
      const t = content.getByName<UnitType>(ContentType.unit, g.type);
      if (t == null) continue;
      parts.push(`${getUnicodeStr(t.name)}${amount > 1 ? '×' + amount : ''}`);
    }
    summaryCache = parts.join(' ');
  }
  return summaryCache;
}

/** ArcSpawnerShow static wiring (draw hook — MindustryX calls it from
 *  RenderExt.draw; the port's equivalent per-frame world pass hook). */
export function initSpawnShow(): void {
  renderer.drawOverlays.push(drawSpawnShow);
  Events.on(ResetEvent, () => {
    summaryCache = '';
    summaryWave = -1;
  });
}
