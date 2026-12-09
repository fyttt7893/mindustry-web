# W13-V1 Progress — Erekir LIVE verification (browser, first in wave)

Task: live-verify the two round-6 items that only have static (W12-R6) verification:
- #4 Erekir power lasers (beam-node chain, textured beam + caps + satisfaction lerp)
- #8 plasma-bore placement dashed lines + drill-speed text + built mining beams
Plus: turret placement dashCircle, beam-node→beam-tower chain, unit cursor states, console errors per screen.
Deliverable: agent-ctx/W13-V1.md + screenshots W13-V1-*.png. NO source edits.

## Ground truth assembled (pre-browser)
- Player unit on The Onset = **evoke** (core-bastion.unitType, CoreBlock.java L3172) — flying,
  mineWalls=true/mineFloor=false, mineTier 3, buildSpeed 1.2 (UnitTypes.java L4340-4356). Elude is
  combat-only (buildSpeed stays -1). Port matches (units.ts L6192-6203).
- Onset map: 512x512, core-bastion @(276,107) [world 2208,856], camera viewpos (2405.2,988.8)
  = tile (300.7,123.6). mapArea limit (224,67)-(343,211) initially. attackMode, waveTimer=false,
  wavetime 108000, placeRangeCheck=true, env 17, attributes heat 0.8. Enemy (malis, rtsAi) south
  ~ (288,198). Pre-placed: 5 world-processors @ (299-301,127),(280,208),(281,208).
- Onset objectives chain (msav rules, W11-R3-onset-rules.txt): 0 Item beryllium 60 [onset.mine]
  → 1 BuildCount turbine-condenser [onset.research] → 2 BuildCount plasma-bore [onset.bore]
  → 3 BuildCount beam-node [onset.power] → 4 CoreItem beryllium 5 [onset.ducts] → 5 CoreItem
  beryllium 200 [onset.moremine] → ... → 12 BuildCount breach ... Markers at world (2320,848),
  (2312,928), (2348,908), (2352,928) = tiles ~(290,106)-(294,116) — vanilla builds right there.
- Java spec to verify against (W12-R6 static + fresh reads):
  - BeamNode.java L62-97 drawPlace: 4-dir scan (first powered non-PowerNode own-team block in
    range, insulated break), Drawf.dashLine Pal.placing from edge+2 to maxLen, square +2.5 rot 0
    on dest. L218-238 draw: Draw.z(Layer.power), color laserColor1(white)→laserColor2(ffd9c2)
    lerp t=(1-satisfaction)*0.86+absin(3,0.1), alpha laserOpacity(0.5 default), w=laserWidth
    0.4+absin(7,0.05), per-dir guard (BeamNode aligned clauses), dst>1+size/2 skip, Drawf.laser
    power-beam/power-beam-end, poff=ts/2. Chain: beam-tower = BeamNode size 3 range 23.
  - BeamDrill.java L138-195 drawPlace: per-side nearbySide scan to first solid, wallDrop ore
    within tier → dashLine Pal.placing else Pal.remove, len=min(j,range-1); drill-speed text
    (drawPlaceText) + item icon (2px darkGray shadow) when found; "drill tier" text when
    invalidItem. L281-350 draw: drill-laser(-end/-center) rotating beams + glow (heatColor red
    pulse) + sparks (sparkColor fd9e81 lerp drop color, 7 sparks) at wall face, z=Layer.power-1.
  - BaseTurret.drawPlace L82-88: Drawf.dashCircle(x,y,range,Pal.placing).
  - Sprites atlas-confirmed: power-beam, power-beam-end, drill-laser/-end/-center/-boost*,
    laser, laser-end, plasma-bore(-top/-glow), beam-node present in sprites.aatls.
- Research API (research.ts): __game.research.unlockContent(resolveContent(name)) sets unlocked
  + fires UnlockEvent → build-bar rebuild (hud.ts L1674). placementUnlocked gates build bar.
  Items: core.items.add(item, n). Rotation while placing is scroll-only (inputhandler L3425
  Java-verbatim) — set via targeted eval write instead (g.control.input.rotation = N).
- Build bar buttons carry scene names: `category-<Category>`, `block-<blockname>` (hud.ts
  L1811/L2277) → findable by scene-tree walk, click by screen coords.
- Cursor: CSS cursor on <canvas> (launcher L386 attachCursorElement) — probe via
  canvas.style.cursor data-URL prefix; drill cursor = cursors/drill.png.
- Nav coords (task brief): first-run Erekir card ~643-963 x 84-404 y, OK ~590,532, Launch
  The Onset bottom ~622,541. Viewport 1280x720 like W12-D6.

## Plan (single tight session)
A. boot (fresh localStorage) → Play → Campaign → first-run dialog → Erekir card → OK → planet →
   Launch The Onset. Screenshots + console per screen.
B. recon: camera/unit/core dump, live scan for vents + beryllic/ore walls + free tiles near core.
C. unlockContent {turbine-condenser, plasma-bore, beam-node, beam-tower, breach} + grant
   beryllium/oxide/silicon to core.
D. UI placements with hover screenshots (previews) + post-build laser screenshots:
   turbine-condenser on vent → beam-node → beam-node#2 + beam-tower (chain) → plasma-bore
   facing beryllic wall (hover VALID + INVALID) → built mining beams → second bore (unsatisfied
   color lerp) → breach turret hover (dashCircle).
E. cursor-state probes (over wall = drill, over UI button = hand, while placing = hand).
F. console dump → quit browser.

## Milestones
- [t0] brief + W12-SUMMARY + W12-R6 read; ground truth assembled (above); helpers written.
