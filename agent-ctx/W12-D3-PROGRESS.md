# W12-D3 PROGRESS — vanilla 1:1 visual spec (investigate, no browser)

## Task
Build code-derived ground-truth visual spec for the 9 round-6 complaint surfaces
(from Java v159.7 + Arc 208a754044 + our assets). Deliverable: agent-ctx/W12-D3.md.
NO source edits.

## Ownership
- Report only: agent-ctx/W12-D3.md (+ this progress file).
- Read-only across src/game, mindustry-ref, public/assets.

## Milestones
- 2025-W12-D3 (start): Read W12-SHARED-BRIEF.md. Plan: 9 surfaces
  (1 FPS/ping overlay, 2 menu version line, 3 settings dialog, 4 tech tree lines/nodes,
  5 Ground Zero load state, 6 planet view, 7 beam drill drawPlace, 8 power node lasers,
  9 cursor states). Will verify Java paths, read each Java file w/ line numbers, check
  bundle.properties strings + sprite regions + cursor PNG dims.

- Milestone 1 (surfaces 1-4 spec data collected):
  - MenuFragment.java L112-131 version line: `[#ffffffba]`+Version.combined(), Fonts.outline,
    centered (fx=w/2), y = logo bottom - Scl.scl(2). Port mainmenu.ts L180-206 already matches.
    NOTE: "[lightgray]v[accent]" format does NOT exist anywhere in Java v159.7 (rg confirmed).
  - HudFragment L550-574 fps/ping table: top().left().margin(4), gated by setting "fps"
    (default false, SettingsMenuDialog L524). Rows: fps(FPS: {0}), memory(Mem: {0}mb) desktop,
    ping(Ping: {0}ms) + tps(TPS: {0}) only when net.client(). Style Styles.outlineLabel
    (Fonts.outline, white). bundle.properties L794-798.
  - Wave labels: makeStatusTable L878-1183 (wavef "[accent]Wave {0}", wave.waiting
    "[lightgray]Wave in {0}" m:ss, wave.waveInProgress, waiting, wave.enemy/enemies...),
    Table(Tex.wavepane), margin(0,4,4,0-ish), SideBar hex icon 120x80 area, labelWrap growX pad(8).
  - SettingsMenuDialog: menu Table(Tex.button), prefs margin(14), buttons 300x60 Styles.flatt
    marginLeft(8); CheckSetting rows: Button grayt + Styles.grayPanel bg, margin(10), 32px check
    Image (checkOn/Over/OnOver/Off), padLeft(-4)/padRight(8), title default label (Fonts.def);
    cell height(45) fillX padTop(7) minWidth(min(500,w/1.2/Scl)). SliderSetting: stack(slider,
    content) — content margin(3,33,3,33), title+value Labels outlineLabel, value padLeft(10)
    right, width min(w/1.2/Scl,500) padTop(4). Full graphics row order captured (L426-568).
  - ResearchDialog L786-813 drawChildren verbatim + TechTreeNode buttons (L457-515):
    nodeSize=Scl.scl(60), ImageButton Styles.nodei, resizeImage(32), per-frame up= buttonOver/
    buttonRed/button, image color white/gray(0.5)/Pal.gray(454545), Draw.z(lock?1:2),
    Lines.stroke(Scl.scl(4f), lock?Pal.gray:Pal.accent), offset=(h%2)/2.
  - Atlas dims dumped via agent-ctx/W12-D3-atlas-dump.ts (parses sprites.aatls): button* 36x27
    splits, check-* 32x32, wavepane 36x27 splits, whiteui 3x3, laser 4x48, laser-end 72x72,
    logo 768x107, scale_marker 4x4 (→ Draw.scl=0.25 via Control.java L330).
  - PowerNode lasers: full Drawf.laser (Drawf.java L521-541) + PowerNode L29-40,183-197,495-513
    + BeamNode.java full draw/drawPlace/drawLaser captured. laserOpacity=lasersopacity/100
    (default setting 100 → 1.0; static init 0.5 only pre-init).
  - BeamDrill.drawPlace L138-195 + Drawf.dashLine L227-234 + arc Lines.dashLine L271-278 +
    Lines.line(textured) L78-133 + Block.drawPlaceText L531-565 + Drill.drawPlace L139-168 +
    bundle bar.drillspeed = "Drill Speed: {0}/s" (formatFloat → Strings.fixed 2 decimals).

- Milestone 2 (surfaces 7-9 + cursors):
  - BeamNode.java (world/blocks/power/BeamNode.java) fully read: drawPlace dashLine Pal.placing
    from block edge+2 to maxLen*ts; draw() color lerp laserColor1→"ffd9c2", alpha=laserOpacity,
    w = laserWidth(0.4) + absin(pulseScl=7, pulseMag=0.05); Drawf.laser with power-beam sprites.
  - DesktopInput cursor machine L846-897 (order matters, last wins): arrow default →
    build.getCursor() (hand if configurable+interactable, BuildingComp L1689-1691; Door/
    ConstructBlock hand; Accelerator canLaunch→hand) → repairCursor (canRepairDerelict) →
    hand (isPlacing&&isBuilder or selectPlans) → drillCursor (!isPlacing&&canMine) →
    targetCursor (commandMode&&selected&&canAttack) → hand (plan under cursor) → unloadCursor
    (canTapPlayer). Applied L516-525: `Core.graphics.cursor(cursorType)` ONLY when
    !scene.hasMouse() && !minimapfrag.shown(); else arrow. L825-826 placing→hand early set.
    L125-126: scene has mouse → force arrow. Dead/locked → arrow (L503-504).
  - Cursor sprites: all 7 PNGs 64x64 RGBA (cursor, drill, hand, ibeam, repair, target, unload)
    — identical bytes to ref assets. arc Graphics.newCursor(filename) L270-275: hotspot =
    (width/2, height/2) = (32,32) CENTER. cursorScale()=1 (Fonts.java L60-62). Alpha bboxes:
    art centered on (32,32) ±4px (cursor 25x25 art, drill 27x27, hand 25x27, ibeam 15x27,
    repair 44x42, target 36x36, unload 36x30).

- Milestone 3 (surfaces 5-6, ground truth via own msav parse — W12-D2 report absent):
  - Wrote agent-ctx/W12-D3-parse-groundzero.ts (SaveVersion.readMap byte-exact; fixed multiblock
    non-center tiles having NO consecutives byte). groundZero.msav (byte-identical to ref):
    256x256; snow/basalt/ice floors; copper 312/lead 239/scrap 67 ore tiles; core-shard @ (129,55);
    5 world-processor cells (94-96,42-43); ruins (conveyors/routers/drills/scrap walls);
    rules: waves=true waveTimer=false loadout=[] limitMapArea(90,20,70,60) + full gz objectives;
    viewpos (825.82,367.04); spawn overlay 1 tile; genfilters 5 scatter boulder filters.
  - Load defaults: Trigger.newGame (Control L198-222) overrides camera to CORE position; landing
    cutscene 160 ticks (CoreBlock landDuration) w/ zoom pow3 0.02→4; player alpha unit spawns
    after animation (CoreBlock.playerSpawn; core-shard unitType=alpha). Core items EMPTY
    (map rules loadout=[] + addStartingItems). wavetime 14400 (waveSpacing 7200 ×2, normal diff).
    Default game zoom Scl.scl(4).
  - Planet view: PlanetDialog zoom=1 on show (clamp [0.5,2]); camPos len=(r+camRadius)*4 camLength,
    fov 60 far 150; grid outlineColor Pal.accent, outlineRad 1.17; blips iw=16 world units via
    PlaneBatch3D (1/150); sector fill colors (sharded/crux/derelict-pulse/gray/shadow(0,0,0,.7));
    serpulo atmosphere #3c1b8f radIn .02 radOut .3, HexMesh 6; erekir #f07218 HexMesh 5;
    sectorTop info panel + expandTable (290 wide, top-right) + LaunchLoadoutDialog layout captured.
- Milestone 4: DELIVERABLE WRITTEN → agent-ctx/W12-D3.md (dense 9-surface spec w/ file:line cites).
  Tools left in agent-ctx (0 tsc errors, verified `bunx tsc --noEmit | rg W12-D3` = empty):
  W12-D3-atlas-dump.ts, W12-D3-cursor-bbox.ts, W12-D3-parse-groundzero.ts.
  NO source files edited (report-only agent).
