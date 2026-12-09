# W12-A8 Progress — build-flow (round-6 complaint #5: "can blocks actually be selected?")

Task: audit + fix END-TO-END block selection/build flow 1:1 with Java DesktopInput +
HudFragment.buildButtons + BlockConfig fragment.

Ownership:
- input/inputhandler.ts (placement/build sections ONLY — A5 owns cursor state machine)
- ui/hud.ts (build bar ONLY — A2 owns labels)
- ui/blockconfig.ts
- Cross-file: report patches only.

## Milestones

### 2025-06-14 (analysis complete, pre-edit)
Java ground truth read: PlacementFragment.java (818L — the build bar; the task's
"HudFragment.buildButtons" name is wrong, the bar is PlacementFragment),
DesktopInput.java (1040L), InputHandler.java (relevant sections),
BlockConfigFragment.java (79L), Binding.java (keybinds), Category.java.

FLOW AUDIT RESULT (static, no browser):
- Build bar → category buttons → block grid → click select → pickBlock →
  ghost (drawOverlays) → line drag → flush → plans → updateBuildPlans →
  workPlan → placeBlockSite (W11-A1d handoff INTACT; W11-R2b B1/B2/B3/B4/B5
  all verified applied in inputhandler.ts).
- blockconfig.ts = 1:1 BlockConfigFragment ✓ (positioned at tapped building,
  not bottom-left — matches Java).
- DEFECTS FOUND:
  D1 [HIGH] gridUpdate entirely missing: number-key block select combo
     (num1..num0 + arrows), comma/period category cycle, F1 block info —
     PlacementFragment.java L177-275 + frame.update L744-748.
  D2 [MED] middle-click eyedropper (updatePick L132-175) impoverished: no
     lastConfig, no currentCategory switch, no plan-under-cursor check, no
     ConstructBuild.current — pickBlockAt in inputhandler.ts is a subset.
  D3 [LOW] block buttons have a port-only right-click cancel (Java: none).
  D4 [LOW] R key: port rotates ghost/quick-rotates alone; Java rotate=scroll,
     R (rotatePlaced) only gates scroll (R held + scroll = quick-rotate placed
     block, DesktopInput L894; zoom suppressed while R held, L478-482).
  D5 [LOW] ESC cancels placement in port; Java deselect=mouseRight only
     (Binding.java L19), ESC=menu (Control.java L743-752).
  D6 [LOW] per-category scroll position memory (scrollPositions) missing.
  D7 [LOW] info-box '?' button + name not gated on unlocked() (dead branch in
     practice — displayBlock is always unlocked — but 1:1 requires the gate).
  D8 [MED] wheel line-lock computed the drag angle from (-1,-1) when a block
     was selected but not yet pressed (pickBlock pre-sets mode=placing;
     selectX still -1) → first scroll after selecting snapped the ghost to a
     garbage rotation.
  D9 [HIGH] block.drawPlace NEVER called: W12-A4's drawBlockPlace dispatch
     (Drill/BeamDrill/Pump previews — round-6 complaint #8) is dead code.
     Java DesktopInput.java L211.
  D10 [MED] ghost render deviations: fixed 0.6 alpha + invalid-only tint
     (Java: white/red PULSING mixcol, alpha 1 — Block.drawPlan L830-838);
     rotation not gated on rotateDraw; drawArrow missing the back-color pass
     (y-1) and defaulting valid=true instead of computing validPlace
     (InputHandler L2399-2426); drawSelected drew hand-made lines instead of
     the "block-select" corner sprites (Drawf.selected L338-348); the placing
     ghost drew a selection square (Java: none — brackets are for tapped
     buildings/hovered plans only); queued plans drew valid=true always
     (Java: validPlace || planMatches); line preview drew valid=true always
     + no arrow on the last rotatable plan (Java drawBottom L194-202).

### 2025-06-14 (edits landed)
hud.ts (PlacementFragment — build bar):
- gridUpdate ported 1:1 (L177-275): updatePick first, chat/keyboard gate,
  num1..num0 combo (category → index → tens/ones, 400ms window, "X,1,0"=="X,0"),
  arrow-key directional select, comma/period category cycling, F1 block info.
  Wired as frame.update (Java L744-748), gated on !commandMode.
- updatePick ported 1:1 (L132-175): ConstructBuild.current, copyConfig→config(),
  plan-bounds pick, lastConfig, category switch, unlocked gate. inputhandler's
  old pickBlockAt removed (middle-click now routes through the fragment).
- scrollPositions per-category pane memory (save in gridUpdate, restore in
  rebuildCategory — Java L46/L178/L338-343).
- Block button: port-only right-click cancel removed (Java has none);
  shift/ctrl+click clipboard glyph copy added (Java L302-304).
- Info box: name shows block.unknown when locked; '?' button gated on
  unlocked() (Java L387/L390).
- blockfrag singleton exported; HudFragment uses it. inputControl imported
  from inputhandler for control.input (cycle documented, runtime-only reads).

inputhandler.ts (placement sections):
- ESC-cancel branch REMOVED (Java: deselect=mouseRight only; ESC=menu).
- R-alone rotate/quick-rotate REMOVED; wheel handler restructured Java-verbatim:
  zoom gate (R held suppresses; ctrl forces; placing-rotate/selectPlans block),
  line-lock FIRST with selectX!==-1 guard (D8 fix), then rotation bump +
  updateLinePlans/rotatePlans, then R+scroll quick-rotate via new
  rotateBlockPlaced() (= InputHandler.rotateBlock L686-702).
- pickBlockAt + middle-click pick branch removed (fragment owns it now).
- drawOverlays ghost pipeline 1:1: queued plans validPlace||planMatches with
  progress/active-site skip (Java drawBuildPlans L1438-1457); line preview
  per-plan valid + last-plan arrow (drawBottom L194-202); ghost uses
  planRotation, Draw.color(), drawPlan, drawBlockPlace (D9 fix), NO selection
  square; drawPlan = Block.drawPlan verbatim (pulsing mixcol, rotateDraw gate);
  drawArrow = double-pass InputHandler.drawArrow verbatim; drawSelected =
  Drawf.selected block-select sprites verbatim.

tsc: src/game clean (only pre-existing skills/ + agent-ctx errors remain).
lint: clean (2/2 runs used).

### Remaining (see final report W12-A8.md)
drawPlanConfig/drawPlanConfigTop (sorter icons on ghosts), drawOverlapCheck,
splan drag-move (W11-R2b B9), rebuildSelect (B), pause/over-UI pollInputPlayer
gating deviation — all pre-existing gaps, documented.

### 2025-06-14 (final pass)
- Hover-plan accent bracket ADDED (Java drawBottom L168-173 — was missing);
  port-only tapped-building bracket REMOVED (Java draws none; selectedBuild()
  bookkeeping field stays).
- tsc: my 3 files clean (powerblocks.ts errors are W12-A3's in-flight work).
- lint: clean. dev.log: page compiles + serves 200.



