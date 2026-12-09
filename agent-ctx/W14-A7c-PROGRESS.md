# W14-A7c BeamNode placement preview — PROGRESS

Task: Erekir beam node shows NO placement preview while choosing position.
Static-first (two predecessors A7/A7b died at start, no edits landed).
Ownership: powerblocks.ts BeamNode sections, graphics/drawf.ts preview helpers.
inputhandler: REPORT PATCHES ONLY.

## Leads (from briefs)
1. W13-R3-D1 placement-dispatch guard may suppress BeamNode.drawPlace.
2. Diff BeamNode drawPlace/drawPlan vs Java BeamNode.java (dashed laser to potential
   links, ghost, tint, z-order; cursor z-order note).
3. Regression check: Serpulo PowerNode preview must still work.

## Milestones
- [m1] Briefs read. Java BeamNode.java read in full (drawPlace L71-105 verbatim-ported;
  drawLaser L141-153 incl. y2-y1 quirk; getNodeLinks L115-139).
- [m2] Guard verdict: W13-R3-D1's guard (production.ts L1363 `!(BeamDrillBlock) &&
  !(WallCrafterBlock)`) does NOT suppress BeamNode — BeamNodeBlock extends PowerBlockDef
  (blocks-def L1798), BeamDrillBlock extends Block (L1009), disjoint. Dispatch chain
  inputhandler drawOverlays L3668→L3678 → production drawBlockPlace L1364 →
  powerblocks drawPowerBlockPlace L936 → isBeamNodeBlockName → drawBeamNodePlace ✓ reached.
  content.handle() returns identity (no proxy) — instanceof sound.
- [m3] ATLAS GROUND TRUTH (proper u16-length parseAatls port, /tmp/parse_atlas.mjs):
  5182 regions/4 pages. `beam-node`,`beam-tower`,`beam-link`,`power-node`,
  `power-node-large`,`surge-tower`,`power-beam`,`power-beam-end` EXIST (bare names);
  `block-beam-node-full`/`block-beam-tower-full`/`block-power-node-full` DO NOT.
  Only 256 `block-*-full` regions ship (multi-drawer blocks); 410 `block-*-ui`.
- [m4] ROOT CAUSE (static): inputhandler.ts drawPlan L3834 `findRegion(block.icon())` —
  Block.icon() = `block-<name>-full` with NO fallback (block.ts L993-995); missing region
  → early return → ghost sprite never draws. Java resolves fullIcon at load via
  UnlockableContent.loadIcon chain (UnlockableContent.java L108-118: -full → <name>-full
  → <name> → block-<name> → <name>1) to bare `beam-node`. Blast radius: EVERY block
  without a -full region (walls, junction, router, power-node family, beam-node/tower,
  combustion-generator, silicon-smelter, graphite-press, mender, phase-wall/conveyor…).
  Predecessor W14-A7 (contrary to orchestrator's "no edits landed") DID land
  Drawf.planRegion in drawf.ts (+31 lines, uncommitted, verified Java-exact) but NEVER
  WIRED it — planRegion has zero call sites.
- [m5] Cursor z-order lead DISPROVED: cursor.ts = CSS platform cursor (browser-drawn,
  above canvas) — same layering as Java's platform cursor; cannot hide in-scene preview.
- [m6] Serpulo PowerNode regression: drawPowerNodePlace (powerblocks L815-835) is
  Java PowerNode.drawPlace L159-176 verbatim; still reached (power-node registered in
  powerNodeNames, apply.ts L475). Circle+potential-link lasers unaffected. Ghost sprite
  equally missing (same root cause) — fixed by same patch.
- [m7] BeamNode sections re-diffed vs Java: drawBeamNodePlace/drawLaser/couldConnect/
  getNodeLinks/updateDirections/drawBeamLasers all verbatim-equivalent (nodeLinks scan
  deviation documented). No defects found in ownership files.
- [m8] tsc baseline: clean (only pre-existing skills/ + agent-ctx errors).
- [m9] drawConfigure: Building.drawConfigure no-op (building.ts L1831), BeamNodeBuild
  doesn't override — matches Java (BeamNodeBuild has no drawConfigure). ✓
- [m10] z-order deviation noted (report-only): Java draws whole placement preview at
  Layer.plans=85 (Renderer.java L370 Draw.draw(Layer.plans, overlays::drawBottom));
  port draws at overlayUI=120. Known pass-architecture deviation, preview still visible.
