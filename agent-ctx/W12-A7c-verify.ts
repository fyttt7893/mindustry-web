/**
 * W12-A7c verification harness: GZ campaign launch end-to-end (static).
 * Replicates the startGame 'system' stage (state.reset + early campaign rules
 * assign, R7-D2/orchestrator), loads groundZero.msav via the REAL path
 * (MapIO.createMap → filterContext → SaveIO.load → readMap/readRules), then:
 *   A. readRules sector restore + planet ruleSetter on the during-load rules
 *   B. team core sanity (D2: exactly 1 core, sharded; derelict has NONE)
 *   C. logic.play(): wavetime 14400, state.tick reset to 0
 *   D. tree-crop geometry: walls-layer chunk cache quads for sample snow-pine
 *      tiles vs expected Java StaticTree.drawBase math (crop/offset per side)
 *   E. spawn overlay not drawn (D5) + tree/ore name counts per layer
 */
import { readFileSync } from 'node:fs';
import { Fi } from '@/game/arc/files/fi';

class NodeFi extends Fi {
  constructor(private abs: string, path: string) {
    super(path, 'internal');
  }
  readBytes(): Promise<Uint8Array> {
    return Promise.resolve(new Uint8Array(readFileSync(this.abs)));
  }
}

function approx(a: number, b: number, eps = 1e-4): boolean {
  return Math.abs(a - b) <= eps;
}

async function main(): Promise<void> {
  await import('@/game/mindustry/core/content');
  await import('@/game/mindustry/world/world');
  const { Items } = await import('@/game/mindustry/content/items');
  const { StatusEffects } = await import('@/game/mindustry/content/statuses');
  const { Liquids } = await import('@/game/mindustry/content/liquids');
  const { Bullets } = await import('@/game/mindustry/entities/bullets');
  const { UnitTypes } = await import('@/game/mindustry/content/units');
  const { Blocks } = await import('@/game/mindustry/content/blocks');
  const { Weathers } = await import('@/game/mindustry/content/weathers');
  const { Planets, SectorPresets } = await import('@/game/mindustry/content/planets');
  Items.load(); StatusEffects.load(); Liquids.load(); Bullets.load();
  UnitTypes.load(); Blocks.load(); Weathers.load(); Planets.load(); SectorPresets.load();
  const { applyBlockBehaviors } = await import('@/game/mindustry/world/blocks/apply');
  applyBlockBehaviors();

  // atlas with REAL page-size stub textures (no GL) — needed for the tree-crop
  // UV math (crop / texture.width)
  const { Core } = await import('@/game/core');
  const { TextureAtlas, parseAatls } = await import('@/game/arc/graphics/region');
  const { Texture } = await import('@/game/arc/graphics/texture');
  const aatls = new Uint8Array(readFileSync('/home/z/my-project/public/assets/sprites/sprites.aatls'));
  const parsed = parseAatls(aatls);
  // NOTE: Texture has NO (w,h) constructor — set width/height manually (the
  // old W12-A7 render harness's `new Texture(1, 1)` produced 0×0 stubs and
  // Infinity UVs through setRegion).
  const pageTex = parsed.pages.map((p) => {
    const t = new Texture();
    t.width = p.width;
    t.height = p.height;
    return t;
  });
  const atlas = new TextureAtlas();
  for (const p of pageTex) atlas.textures.push(p);
  for (const region of parsed.regions) {
    const tagged = region as typeof region & { _page: number; _left: number; _top: number };
    region.texture = pageTex[tagged._page] ?? pageTex[0]!;
    region.setRegion(tagged._left, tagged._top, region.packedWidth, region.packedHeight);
    atlas.regions.push(region);
    atlas.regionmap.set(region.name, region);
  }
  Core.atlas = atlas;
  // Java ClientLauncher/Control.loadAsync: Draw.scl = 1 / scale_marker.width
  // (renderer.ts L187-195 runs this in the browser; headless harnesses must
  // set it manually or every region draws at Draw.scl=1 → 4x oversized)
  const { Draw } = await import('@/game/arc/graphics/batch');
  const marker = atlas.opt('scale_marker');
  Draw.scl = marker !== null && marker.width > 0 ? 1 / marker.width : 0.25;

  const { world } = await import('@/game/mindustry/world/world');
  const { state } = await import('@/game/mindustry/core/state');
  const { SaveIO } = await import('@/game/mindustry/io/saveio');
  const { MapIO } = await import('@/game/mindustry/io/mapio');
  const { mapFilters } = await import('@/game/mindustry/gen/generators');
  const { logic } = await import('@/game/mindustry/game/logic');
  const { Vars } = await import('@/game/mindustry/core/vars');

  // --- startGame 'system' stage replication (game.ts L187-199) --------------
  state.reset();
  const campaignRules = state.rules;
  campaignRules.sector = 'serpulo-0';
  state.rules = campaignRules;

  const fi = new NodeFi('/home/z/my-project/public/assets/maps/serpulo/groundZero.msav', 'maps/serpulo/groundZero.msav');
  const info = await MapIO.createMap(fi, false);
  const filters = mapFilters(info.tags);
  const useContext = filters.length !== 0 ? world.filterContext(filters) : world.context;
  await SaveIO.load(fi, useContext);

  // --- A. readRules restore --------------------------------------------------
  const r = state.rules;
  console.log('[A] sector=%s (expect serpulo-0) planet=%s (expect serpulo) waveTeam=%s (expect crux)',
    r.sector, r.planet, r.waveTeam?.name);
  console.log('[A] waveTimer=%s (expect false) waveSending=%s waves=%s limitMapArea=%s rect=(%s,%s %sx%s)',
    r.waveTimer, r.waveSending, r.waves, r.limitMapArea, r.limitX, r.limitY, r.limitWidth, r.limitHeight);
  console.log('[A] derelictRepair=%s (expect true — planet ruleSetter via readRules) hideSpawns=%s placeRangeCheck=%s',
    r.derelictRepair, r.hideSpawns, r.placeRangeCheck);
  console.log('[A] env=%s (expect 233 serpulo defaultEnv) spawns=%s loadout=%s',
    r.env, r.spawns.length, JSON.stringify(r.loadout));
  const pass = (ok: boolean, msg: string): void => {
    console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
    if (!ok) process.exitCode = 1;
  };
  pass(r.sector === 'serpulo-0', 'readRules sector restore (SaveVersion L199-204)');
  pass(r.planet === 'serpulo', 'planet id');
  pass(r.waveTeam?.name === 'crux', 'ruleSetter waveTeam');
  pass(r.derelictRepair === true, 'ruleSetter derelictRepair');
  pass(r.waveTimer === false && r.waveSending === false, 'processor-gated waves survive');
  pass(r.limitMapArea === true && r.limitX === 90 && r.limitY === 20 && r.limitWidth === 70 && r.limitHeight === 60, 'limitMapArea rect');
  pass(r.spawns.length === 5, '5-group runtime wave list');
  pass(r.loadout.length === 0, 'empty loadout');

  // --- B. team cores ----------------------------------------------------------
  const { Team } = await import('@/game/mindustry/core/teams');
  for (const t of [Team.derelict, Team.sharded]) {
    const cores = t.data().cores as Array<{ x: number; y: number; block: { name: string } }>;
    console.log('[B] %s cores=%d %s', t.name, cores.length, cores.map((c) => `${c.block.name}@(${Math.round(c.x / 8)},${Math.round(c.y / 8)})`).join(' '));
  }
  const shardedCores = Team.sharded.data().cores.length;
  pass(shardedCores === 1, 'exactly one sharded core');
  pass(Team.derelict.data().cores.length === 0, 'derelict has NO core (D2 ground truth)');

  // --- C. logic.play ----------------------------------------------------------
  state.tick = 338.16; // the msav tag tick — must reset on play
  logic.play();
  console.log('[C] wavetime=%s (expect 14400) tick=%s (expect 0) state=%s',
    state.wavetime, state.tick, state.st);
  pass(approx(state.wavetime, 14400), 'Logic.play wavetime = waveSpacing*2 (normal difficulty)');
  pass(state.tick === 0, 'PlayEvent tick reset (Logic.java L101)');

  // --- D. tree-crop geometry ---------------------------------------------------
  const { blockrenderer } = await import('@/game/mindustry/graphics/blockrenderer');
  const { CacheLayer } = await import('@/game/mindustry/world/block');
  blockrenderer.debugRecordNames = true;
  state.rules.editor = false;
  blockrenderer.floor.reload();
  console.log('[D] floor cache: %sx%s chunks, %d quads', blockrenderer.floor.chunksX, blockrenderer.floor.chunksY, blockrenderer.floor.quadsTotal);

  // classify snow-pine tiles by neighbor-wall mask (Java nearby(rot): 0=+x,1=+y,2=-x,3=-y)
  const d4x = [1, 0, -1, 0], d4y = [0, 1, 0, -1];
  const classes = new Map<number, { x: number; y: number }[]>();
  let darkTrees = 0;
  for (const tile of world.tiles) {
    if (tile === null || tile.block.name !== 'snow-pine') continue;
    // Java FloorRenderer.cacheChunkLayer L320: darkened walls-layer tiles with
    // data >= 5 are NOT drawn (covered by the darkness overlay) — skip them
    if (tile.isDarkened() && tile.data >= 5) { darkTrees++; continue; }
    let mask = 0;
    for (let i = 0; i < 4; i++) {
      const other = world.tile(tile.x + d4x[i]!, tile.y + d4y[i]!);
      const n = other !== null ? other.block.name : 'air';
      if (n === 'snow-wall' || n === 'dune-wall' || n === 'ice-wall' || n === 'snow-pine') mask |= 1 << i;
    }
    const list = classes.get(mask) ?? [];
    list.push({ x: tile.x, y: tile.y });
    classes.set(mask, list);
  }
  const totalTrees = [...classes.values()].reduce((a, b) => a + b.length, 0);
  console.log('[D] snow-pine total=%d (expect 2195; %d dark/skipped); drawn classes:', totalTrees + darkTrees, darkTrees);
  const sortedClasses = [...classes.entries()].sort((a, b) => b[1].length - a[1].length);
  for (const [mask, list] of sortedClasses.slice(0, 12)) {
    console.log('    mask %d%d%d%d (+x,+y,-x,-y): %d trees, e.g. (%d,%d)',
      (mask >> 0) & 1, (mask >> 1) & 1, (mask >> 2) & 1, (mask >> 3) & 1, list.length, list[0]!.x, list[0]!.y);
  }
  pass(totalTrees + darkTrees === 2195, `2195 snow-pines loaded (${totalTrees} drawn + ${darkTrees} dark/skipped)`);

  // expected Java StaticTree math for a mask: crop=(48-32)/2=8px per side
  const region = Core.atlas!.opt('snow-pine')!;
  const texW = region.texture!.width, texH = region.texture!.height;
  const crop = (region.width - Vars.tilesize * 4) / 2;
  const expect = (mask: number, tx: number, ty: number) => {
    let u = region.u, u2 = region.u2, vTop = Math.max(region.v, region.v2), vBottom = Math.min(region.v, region.v2);
    let ox = 0, oy = 0;
    if (mask & 1) { u2 -= crop / texW; ox -= crop / 2; }
    if (mask & 2) { vTop -= crop / texH; oy -= crop / 2; }
    if (mask & 4) { u += crop / texW; ox += crop / 2; }
    if (mask & 8) { vBottom += crop / texH; oy += crop / 2; }
    const w = region.width - ((mask & 1) ? crop : 0) - ((mask & 4) ? crop : 0);
    const h = region.height - ((mask & 2) ? crop : 0) - ((mask & 8) ? crop : 0);
    return {
      // Java Tile.worldx() = x * tilesize (the tile's CENTER, Tile.java L166-172)
      cx: tx * 8 + ox * 0.25, cy: ty * 8 + oy * 0.25,
      w: w * 0.25, h: h * 0.25,
      u, u2, vTop, vBottom,
    };
  };

  // check one sample per populated mask class (drawn trees only)
  const chunkSize = 30;
  let checked = 0, failures = 0;
  for (const [mask, list] of sortedClasses.slice(0, 10)) {
    const sample = list[0]!;
    const cx = Math.trunc(sample.x / chunkSize), cy = Math.trunc(sample.y / chunkSize);
    const mesh = blockrenderer.floor.chunkMesh(cx, cy, CacheLayer.walls);
    if (mesh == null) { console.log('FAIL no walls mesh for chunk', cx, cy); failures++; continue; }
    const exp = expect(mask, sample.x, sample.y);
    // scan segments for a quad centered near the expected center
    let found: { cx: number; cy: number; w: number; h: number; u: number; u2: number; vT: number; vB: number } | null = null;
    for (const seg of mesh.segments) {
      for (let q = 0; q < seg.quads; q++) {
        const o = q * 24;
        const xs = [seg.data[o]!, seg.data[o + 6]!, seg.data[o + 12]!, seg.data[o + 18]!];
        const ys = [seg.data[o + 1]!, seg.data[o + 7]!, seg.data[o + 13]!, seg.data[o + 19]!];
        const qx = (Math.min(...xs) + Math.max(...xs)) / 2;
        const qy = (Math.min(...ys) + Math.max(...ys)) / 2;
        if (Math.abs(qx - exp.cx) < 1.0 && Math.abs(qy - exp.cy) < 1.0) {
          // grow=0.04 expands by 0.04 per side
          const w = Math.max(...xs) - Math.min(...xs) - 0.08;
          const h = Math.max(...ys) - Math.min(...ys) - 0.08;
          // vertex layout (QuadBuffer.push): 6 floats/vertex [x,y,u,v,color,pad];
          // v1=(u,vBottom) v2=(u,vTop) v3=(u2,vTop) v4=(u2,vBottom)
          found = {
            cx: qx, cy: qy, w, h,
            u: seg.data[o + 2]!, u2: seg.data[o + 14]!,
            vT: seg.data[o + 9]!, vB: seg.data[o + 3]!,
          };
          break;
        }
      }
      if (found !== null) break;
    }
    if (found == null) {
      console.log(`FAIL mask=${mask.toString(2).padStart(4, '0')} tree @(${sample.x},${sample.y}): no quad near (${exp.cx.toFixed(2)},${exp.cy.toFixed(2)})`);
      failures++;
      continue;
    }
    const okPos = approx(found.cx, exp.cx, 0.01) && approx(found.cy, exp.cy, 0.01);
    const okSize = approx(found.w, exp.w, 0.01) && approx(found.h, exp.h, 0.01);
    const okUv = approx(found.u, Math.min(exp.u, exp.u2), 1e-4) && approx(found.u2, Math.max(exp.u, exp.u2), 1e-4)
      && approx(found.vT, Math.max(exp.vTop, exp.vBottom), 1e-4) && approx(found.vB, Math.min(exp.vTop, exp.vBottom), 1e-4);
    console.log(`${okPos && okSize && okUv ? 'PASS' : 'FAIL'} mask=${mask.toString(2).padStart(4, '0')} @(${sample.x},${sample.y}) pos=(${found.cx.toFixed(2)},${found.cy.toFixed(2)})/(${exp.cx.toFixed(2)},${exp.cy.toFixed(2)}) size=${found.w.toFixed(2)}x${found.h.toFixed(2)}/${exp.w.toFixed(2)}x${exp.h.toFixed(2)} uvOk=${okUv}`);
    if (!(okPos && okSize && okUv)) failures++;
    checked++;
  }
  pass(failures === 0 && checked > 0, `tree-crop geometry (${checked} classes checked, ${failures} failures)`);

  // --- E. layer names: spawn must NOT appear in-game; tree names -------------
  const { CL } = { CL: CacheLayer };
  for (const layer of [CL.normal, CL.walls]) {
    const counts = new Map<string, number>();
    for (let x = 0; x < blockrenderer.floor.chunksX; x++) {
      for (let y = 0; y < blockrenderer.floor.chunksY; y++) {
        const mesh = blockrenderer.floor.chunkMesh(x, y, layer);
        if (mesh?.debugNames == null) continue;
        for (const n of mesh.debugNames) {
          const key = n.startsWith('snow-pine') ? (n.includes(':crop') ? 'snow-pine:crop' : 'snow-pine:full') : n;
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }
    }
    const interesting = [...counts.entries()].filter(([n]) => n === 'spawn' || n.startsWith('snow-pine') || n.startsWith('ore-')).sort();
    console.log(`[E] layer ${CL[layer]}: spawn=${counts.get('spawn') ?? 0} (expect 0) ${interesting.map(([n, c]) => `${n}=${c}`).join(' ')}`);
    if (layer === CL.normal || layer === CL.walls) {
      pass((counts.get('spawn') ?? 0) === 0, 'spawn overlay not drawn in-game (SpawnBlock L14-19)');
    }
  }
  const fullTrees = 0; // counted above per layer walls
  void fullTrees;
  console.log('\nDONE. exit=%s', process.exitCode ?? 0);
}

void main().catch((e) => {
  console.error('HARNESS FAILED:', e);
  process.exit(1);
});
