/**
 * radar.ts — port of MindustryX ArcRadar (the "arc radar" world minimap).
 *
 * Java source: TinyLake/MindustryX `src/mindustryX/features/ArcRadar.java`
 *   L26-237 (moved from mindustry.arcModule.toolpack.arcScanner):
 *   - L28-48 constants/state: ratio 10, unitSize 0.1, markerSize 15*ts,
 *     basicRadarCir 25, scanTime (per-map), scanRate, scanSpeed -0.02;
 *   - L63-65: WorldLoadEvent → scanTime = max(dst(map)/20, 7.5);
 *   - L67-95: activation — upstream is a KEYBIND (BindingExt.arcDetail,
 *     default unset) with a mode slider (arcExtra.radarMode 1..30, default 1 →
 *     extendSpd 0.2 < 6 = hold-to-scan branch: scanRate approaches 1 at
 *     1*extendSpd/(60*scanTime) while held, decays at 3x when released; mode
 *     30 → extendSpd 6 = the instant tap branch) plus a ">> 雷达扫描中 <<"
 *     banner table; W22-M4 wires the mode/size sliders (ArcRadar.java L51-54)
 *     — the toolbar toggle (mdtx.radar pref) drives both branches (edge = tap).
 *   - L97-124: ring layout math (playerToBorder, worldSize, sizeRate,
 *     rRatio, expandRate, radarCir) + the labeled range rings at 30/150/270°;
 *   - L126-154: scan edge circle, full-map rect + pulsing rings, the rotating
 *     scan line;
 *   - L156-218: markers — spawn points (units icon + pulsing drop-zone
 *     rings, non-pvp, <25 spawns), every team's cores, every unit, every
 *     player, arc chat markers.
 *
 * Deviations (documented):
 *   - Activation: the upstream arcDetail KEYBIND is replaced by the toolbar
 *     toggle (mdtx.radar pref) — same scanRate animation math; the mode/size
 *     sliders (arcExtra.radarMode/radarSize, ArcRadar.java L51-54) are wired
 *     since W22-M4 (settings dialog + the radar button's quick panel).
 *   - The searched-block markers (UIExt.advanceBuildTool.buildingSeq — the
 *     multiplayer build-search tool) and the arc chat markers (MarkerType)
 *     are not ported (no multiplayer).
 *   - Spawn point icon: Icon.units' glyph region (same chain as the minimap's
 *     iconUnitsRegion); cores draw their block sprite region.
 *   - Players: the port is singleplayer — only the local player triangle.
 */
import { Core } from '@/game/core';
import { Color } from '@/game/arc/graphics/color';
import { TextureRegion } from '@/game/arc/graphics/region';
import { Draw, Lines, Fill } from '@/game/arc/graphics/batch';
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Align } from '@/game/arc/graphics/font';
import type { Glyph } from '@/game/arc/graphics/font';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { Team } from '@/game/mindustry/core/teams';
import { Events, WorldLoadEvent } from '@/game/mindustry/core/events';
import { Groups } from '@/game/mindustry/entities/groups';
import { world } from '@/game/mindustry/world/world';
import { waves } from '@/game/mindustry/game/waves';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { Pal } from '@/game/mindustry/entities/effects';
import { Interp } from '@/game/mindustry/entities/effects';
import { Icon } from '@/game/mindustry/ui/icons';
import { Table } from '@/game/arc/scene/table';
import { Styles } from '@/game/mindustry/ui/styles';
import { UI } from '@/game/mindustry/ui/ui';
import { drawWorldText } from './drawtext';
import { withUnfilteredUnits } from './renderext';
import { mdt } from './mdtx-bundle';
import { radarPref, radarModePref, radarSizePref } from './settings';

/** ArcRadar L28-30 constants. */
const RATIO = 10;
const UNIT_SIZE = 0.1;
const MARKER_SIZE = 15 * Vars.tilesize;
const BASIC_RADAR_CIR = 25;
/** L44 scanSpeed. */
const SCAN_SPEED = -0.02;

/** L40-48 state (working = the L48 activation flag; W22-M4). */
let scanTime = 5;
let scanRate = 0;
let working = false;
let prevActive = false;
let rRatio = 1;
let rMarkerSize = 0;
let radarCir = 25;
let curScanRange = 0;
let expandRate = 1;

/** Player view (Vars.player.unit fields used here). */
interface RadarUnit {
  x: number;
  y: number;
  rotation: number;
  team: { color: Color };
  hitSize: number;
  dead: boolean;
}

function playerUnit(): RadarUnit | null {
  const unit = Vars.player.unit as RadarUnit | null;
  if (unit == null || unit.dead) return null;
  return unit;
}

/** L63-65: WorldLoadEvent → scanTime = max(dst(map)/20, 7.5). (Wired in
 * initRadar() — no module-scope registrations, ground rule §4.) */
function onWorldLoad(): void {
  scanTime = Math.max(Mathf.dst(world.width(), world.height()) / 20, 7.5);
}

/** L229-235 transX/transY. */
function transX(x: number, px: number): number {
  return px + (x - px) / rRatio;
}
function transY(y: number, py: number): number {
  return py + (y - py) / rRatio;
}

/** Icon.units glyph region (same chain as minimap.ts iconUnitsRegion). */
const iconRegion = new TextureRegion();
function unitsIconRegion(): TextureRegion | null {
  const glyph = (Icon.units as unknown as { glyph?: Glyph }).glyph;
  if (glyph == null || glyph.texture == null) return null;
  iconRegion.texture = glyph.texture;
  iconRegion.u = glyph.u;
  iconRegion.v = glyph.v;
  iconRegion.u2 = glyph.u2;
  iconRegion.v2 = glyph.v2;
  iconRegion.width = glyph.width;
  iconRegion.height = glyph.height;
  return iconRegion;
}

/** L221-227 arcDrawNearby (spawn icon, clamped by scan range at the caller). */
function drawSpawnIcon(region: TextureRegion, tile: { x: number; y: number }, player: RadarUnit, size: number): void {
  Draw.rect(region, transX(tile.x * Vars.tilesize, player.x), transY(tile.y * Vars.tilesize, player.y), size, size);
}

/** The ">> 雷达扫描中 <<" banner (L85-93), built once on first activation. */
let banner: Table | null = null;
function ensureBanner(): void {
  if (banner !== null || UI.hudGroup == null) return;
  banner = new Table(Styles.black3);
  banner.touchable = 'disabled';
  banner.margin(8);
  banner.add(mdt('mdtx.radar.scanning')).color(Pal.accent);
  banner.pack();
  banner.setVisible(() => working && scanRate > 0);
  banner.update(() => {
    const g = Core.graphics;
    if (g != null) {
      banner!.setPosition(g.width / 2, g.height * 0.1, Align.center);
    }
  });
  UI.hudGroup.addChild(banner);
}

/** ArcRadar.draw L67-218 (arcDetail keybind → toolbar pref; mode/size
 * sliders wired per L68-84/L103-107). */
function drawRadar(): void {
  const player = playerUnit();
  if (player == null) return;

  // L68: extendSpd = mode * 0.2 — ArcRadar.java L51 SliderPref
  // arcExtra.radarMode (1..30, default 1)
  const mode = radarModePref.get();
  const extendSpd = mode * 0.2;
  const active = radarPref.get();
  if (extendSpd >= 6) {
    // L70-75: the instant tap branch — keyTap || mobileRadar flips `working`
    // and jumps scanRate (the port: the pref false→true edge is the tap)
    if (active !== prevActive) {
      working = !working;
      scanRate = working ? 1 : 0;
    }
  } else {
    // L77-84: the hold branch — scanRate approaches 1 at 1*extendSpd/(60*
    // scanTime) while active, 0 at 3x when released
    working = active;
    if (active) {
      scanRate = Mathf.approachDelta(scanRate, 1, 1 * extendSpd / (60 * scanTime));
    } else {
      scanRate = Mathf.approachDelta(scanRate, 0, 3 * extendSpd / (60 * scanTime));
    }
  }
  prevActive = active;
  if (scanRate <= 0) return;
  ensureBanner();

  const ts = Vars.tilesize;
  const tileX = Math.trunc(player.x / ts);
  const tileY = Math.trunc(player.y / ts);

  // L97-98: playerToBorder = farthest corner distance (tiles); worldSize
  // clamped to whole radarCir multiples of the map diagonal
  const playerToBorder = Math.max(
    Math.max(Mathf.dst(tileX, tileY), Mathf.dst(world.width() - tileX, tileY)),
    Math.max(Mathf.dst(world.width() - tileX, world.height() - tileY), Mathf.dst(tileX, world.height() - tileY)),
  );
  const worldSize = Math.min(playerToBorder, Math.trunc(Mathf.dst(world.width(), world.height()) / radarCir) * radarCir);

  // L100: player marker size
  const playerSize = Math.min(world.width(), world.height()) * ts * 0.03;

  // L103-107: sizeRate — ArcRadar.java L53 SliderPref arcExtra.radarSize
  // (0..50, default 0): 0 → 1, else value*0.1/displayScale; then scaled by
  // the scene/map fit ratio; rRatio/rUnitSize/rMarkerSize
  const g = Core.graphics;
  const sceneW = g != null ? g.width : 1;
  const sceneH = g != null ? g.height : 1;
  const sizeVal = radarSizePref.get();
  let sizeRate = sizeVal === 0 ? 1 : sizeVal * 0.1 / renderer.getDisplayScale();
  sizeRate *= Math.min(sceneH / (world.height() * ts), sceneW / (world.width() * ts)) * 2;
  rRatio = RATIO / sizeRate;
  const rUnitSize = UNIT_SIZE * sizeRate;
  rMarkerSize = MARKER_SIZE * sizeRate;

  // L110-114: expandRate / radarCir / curScanRange
  expandRate = worldSize / BASIC_RADAR_CIR / 10 + 1;
  radarCir = Math.trunc(expandRate) * BASIC_RADAR_CIR; // 地图越大，radar间隔越大
  curScanRange = worldSize * ts * scanRate;
  expandRate *= sizeRate;

  // L116-124: labeled range rings
  const rings = Math.trunc(curScanRange / radarCir / ts) + 1;
  for (let i = 1; i < rings + 1; i++) {
    Draw.color(player.team.color, 0.45);
    Lines.stroke(expandRate * 0.75);
    const ringR = (radarCir * i * ts) / rRatio;
    Lines.circle(player.x, player.y, ringR);
    // labels at 30°/150°/270° around the ring
    const cirRatio = ringR + 2;
    drawWorldText(String(i * Math.trunc(radarCir)),
      player.x + Math.cos(30 * Math.PI / 180) * cirRatio,
      player.y + Math.sin(30 * Math.PI / 180) * cirRatio, 1.25 * expandRate, Pal.accent);
    drawWorldText(String(i * Math.trunc(radarCir)),
      player.x + Math.cos(150 * Math.PI / 180) * cirRatio,
      player.y + Math.sin(150 * Math.PI / 180) * cirRatio, 1.25 * expandRate, Pal.accent);
    drawWorldText(String(i * Math.trunc(radarCir)),
      player.x + Math.cos(270 * Math.PI / 180) * cirRatio,
      player.y + Math.sin(270 * Math.PI / 180) * cirRatio, 1.25 * expandRate, Pal.accent);
  }

  // L126-150: scan edge vs expanded view
  if (scanRate < 1) {
    Draw.color(player.team.color, 0.8);
    Lines.stroke(expandRate);
    Lines.circle(player.x, player.y, curScanRange / rRatio);
    Draw.color(player.team.color, 0.1);
    Fill.circle(player.x, player.y, curScanRange / rRatio);
  } else {
    curScanRange = Math.trunc(curScanRange / radarCir / ts + 1) * radarCir * ts;

    Draw.color(player.team.color, 0.1);
    Fill.circle(player.x, player.y, curScanRange / rRatio);

    // L139-144: two pulsing edge rings
    Draw.color(player.team.color, 0.6);
    const curve = Mathf.curve(Time.time % 360, 120, 360);
    Lines.stroke(expandRate * 1.5);
    Lines.circle(player.x, player.y, curScanRange / rRatio);
    Lines.stroke(expandRate * 1.5);
    Lines.circle(player.x, player.y, curScanRange * Interp.pow3Out(curve) / rRatio);
    Lines.stroke(expandRate * 1.5);

    // L146-149: the scaled full-map rect
    const mapW = world.width() * ts / rRatio;
    const mapH = world.height() * ts / rRatio;
    Draw.color(player.team.color, 0.1);
    Fill.rect(player.x - player.x / rRatio + mapW / 2, player.y - player.y / rRatio + mapH / 2, mapW, mapH);
    Draw.color(player.team.color, 0.85);
    Lines.rect(player.x - player.x / rRatio, player.y - player.y / rRatio, mapW, mapH);
  }

  // L152-154: the rotating scan line
  Draw.color(player.team.color, 0.8);
  const lineAng = Time.time * SCAN_SPEED;
  Lines.line(player.x, player.y,
    player.x + curScanRange * Math.cos(lineAng) / rRatio,
    player.y + curScanRange * Math.sin(lineAng) / rRatio);
  Draw.reset();

  // L156-173: 出怪点 spawn points (non-pvp, < 25)
  if (waves.countSpawns() < 25 && !state.rules.pvp) {
    const icon = unitsIconRegion();
    for (const tile of waves.spawns) {
      const wx = tile.x * ts, wy = tile.y * ts;
      if (scanRate < 1 && Math.hypot(wx - player.x, wy - player.y) > curScanRange) continue;

      const size = Math.max(6 * expandRate, state.rules.dropZoneRadius / rRatio / 2);
      Draw.color(state.rules.waveTeam.color, 1);
      if (icon != null) drawSpawnIcon(icon, tile, player, size);

      const curve = Mathf.curve(Time.time % 200, 60, 200);
      Draw.color(state.rules.waveTeam.color, 1);
      Lines.stroke(expandRate);
      Lines.circle(transX(wx, player.x), transY(wy, player.y),
        state.rules.dropZoneRadius * Interp.pow3Out(curve) / rRatio);
      Draw.color(state.rules.waveTeam.color, 0.5);
      Lines.stroke(expandRate * 0.8);
      Lines.dashCircle(transX(wx, player.x), transY(wy, player.y), state.rules.dropZoneRadius / rRatio);
    }
  }

  // L174-183: 绘制核心 — every team's cores (Java `for(Team team : Team.all)`;
  // pvp fog check)
  for (const team of Team.all) {
    const data = state.teams.get(team);
    for (const core of data.cores as { x: number; y: number; block: { name: string }; inFogTo(t: unknown): boolean }[]) {
      if (state.rules.pvp && core.inFogTo(Vars.player.team)) continue;
      if (scanRate < 1 && Math.hypot(core.x - player.x, core.y - player.y) > curScanRange) continue;
      const region = Core.atlas != null ? Core.atlas.opt(core.block.name) : null;
      if (region != null) {
        Draw.color(team.color, 1);
        Draw.rect(region, transX(core.x, player.x), transY(core.y, player.y), 4 * expandRate, 4 * expandRate);
      }
    }
  }

  // L184-189: 绘制搜索的方块 (advanceBuildTool) — not ported (multiplayer tool)

  // L190-195: 绘制单位 — every unit as a team-colored dot (Java iterates the
  // raw group; withUnfilteredUnits keeps unitHide from eating the dots)
  withUnfilteredUnits(() => {
    const units = Groups.unit.all;
    for (let i = 0; i < units.length; i++) {
      const unit = units[i] as unknown as { x: number; y: number; team: { color: Color }; hitSize: number; dead: boolean; added: boolean };
      if (unit.dead || !unit.added) continue;
      if (scanRate < 1 && Math.hypot(unit.x - player.x, unit.y - player.y) > curScanRange) continue;
      Draw.color(unit.team.color, 0.6);
      Fill.circle(transX(unit.x, player.x), transY(unit.y, player.y), unit.hitSize * rUnitSize);
    }
  });

  // L196-207: 绘制玩家 — the local player as a rotation triangle
  {
    const unit = Vars.player.unit as RadarUnit | null;
    if (unit != null && !unit.dead) {
      Draw.color(unit.team.color, 0.9);
      const angle = unit.rotation * Math.PI / 180;
      Fill.tri(
        transX(unit.x + Math.cos(angle) * playerSize, player.x),
        transY(unit.y + Math.sin(angle) * playerSize, player.y),
        transX(unit.x + Math.cos(angle + Math.PI * 2 / 3) * playerSize * 0.75, player.x),
        transY(unit.y + Math.sin(angle + Math.PI * 2 / 3) * playerSize * 0.75, player.y),
        transX(unit.x + Math.cos(angle + Math.PI * 4 / 3) * playerSize * 0.75, player.x),
        transY(unit.y + Math.sin(angle + Math.PI * 4 / 3) * playerSize * 0.75, player.y),
      );
    }
  }

  // L208-218: arc 标记 (MarkerType) — not ported (multiplayer chat markers)

  Draw.reset();
}

/** RenderExt.draw L172 `ArcRadar.draw()` wiring (the port's overlay pass). */
export function initRadar(): void {
  Events.on(WorldLoadEvent, onWorldLoad);
  renderer.drawOverlays.push(() => {
    if (state.isMenu || state.isEditor) return;
    // Java RenderExt.draw: ArcRadar.draw() runs only while the player unit
    // is alive (draw() early-returns above otherwise)
    drawRadar();
  });
}
