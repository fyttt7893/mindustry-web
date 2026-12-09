# W18-A13 PROGRESS — Leftovers sweep (Item 26)

## Task list
- [ ] 1. FogRenderer GC polish (per-frame allocations → transient reuse, Java 1:1)
- [ ] 2. PlanConfigDialog port check (mindustry/ui/dialogs/PlanConfigDialog.java)
- [ ] 3. 4 blocks missing atlas -ui regions (content/blocks-def.ts vs atlas txt)
- [ ] 4. MapView grid/brush visuals (editor grid + brush outline vs Java MapView.java)
- [ ] 5. W15-SUMMARY leftovers in MY files
- [ ] 6. Smoke sweep 2-3 random screens (report-only, cross-task)
- [ ] 7. bun run lint own files; final report → agent-ctx/W18-A13.md

## Findings log
(appended as I go)

### Task 1 — FogRenderer GC polish (DONE, code)
- File: src/game/mindustry/graphics/fogrenderer.ts
- Java ref: mindustry/graphics/FogRenderer.java (whole file — per-frame path allocates
  NOTHING; `Rect rect` field reused L22/L63/L92; indexer.getFlagged returns cached Seq
  (BlockIndexer.java L315)). arc Fill.poly allocates nothing (Angles.trnsx statics).
- Fixes:
  - drawFog: `new Float32Array(Draw.projNow())` per frame → reused `projScratch`
    (fogrenderer.ts ~L503).
  - copyFromCpu: same → `copyProjScratch` (nested call needs its own buffer) (~L637).
  - flaggedFogBuildings: per-frame `new Building[]` → member `flaggedScratch` reused,
    now a private method (~L622). Matches Java cached-Seq zero-alloc semantics.
- NOTE (cross-task, not mine): ScissorStack.pushImpl allocates `new Rect` per push
  (batch.ts L1731) — Java arc pushes the caller's single reused Rect. Shared infra,
  left alone (pop() returns the rect; pooling risky).
- Live verify: pending (fog maps = Erekir; will verify visually after other tasks).

### Task 2 — PlanConfigFragment (DONE, code; live verify pending)
- W15 called it "PlanConfigDialog"; the real v159.7 class is
  mindustry/ui/fragments/PlanConfigFragment.java (83 LOC, "stolen from Foo's
  Client") — pre-placement config for build plans.
- Java refs: PlanConfigFragment.java (whole), DesktopInput.java L796-810
  (ctrl+drop splan → showConfig), InputHandler.java L1974 (tileTapped hide),
  L2263 (build), Block.getPlanConfigs (PayloadSource L72-75, PayloadRouter
  L49-52, Constructor L50-56, UnitFactory L199-205), ItemSelection.java
  (closeSelect=true via the 7-arg overload), BuildPlan.java L150-161 isDone.
- Port (all in ui/blockconfig.ts unless noted):
  - PlanConfigFragment class + `planConfig` singleton (~L678-804): verbatim
    showConfig/forceHide/hide + manual scaleTo tween (0.07s in / 0.06s out,
    pow3Out), update guard (isDone || left both plan lists → hide; dead player
    keeps), positioning mouseScreen(drawx, drawy - size*ts/2 - 1) Align.top.
  - getPlanConfigs dispatch (~L639): PayloadSource/PayloadRouter (reuse
    canProduce/canSort from payloads.ts), Constructor (local canProduce:
    min/maxBlockSize + filter), UnitFactory (non-banned plan units).
  - ItemSelection.buildTable reused with block.selectionRows/Columns
    (PayloadSource 8x8 via its ctor; rest 5x4).
  - Input-source provider hook (`planConfig.inputSource`) bound in
    inputhandler.ts after impl creation (cycle-free, fogRenderer pattern).
  - BuildPlan.isDone() added (inputhandler.ts ~L250, Java BuildPlan.java
    L150-161).
  - finalizeSplan ctrl branch (inputhandler.ts ~L1574, Java L803-808).
  - tileTapped build===null: planConfig.hide() (~L3503, Java L1974).
  - Fragment built at end of BlockConfigFragment.build (Java InputHandler.add
    L2263 order inv→config→planConfig preserved WITHOUT touching hud.ts/A4).
- NOTE: renderer.ts showLaunch (Renderer.java L562-572) hides config fragments
  — port has the comment "no floating core" → cross-task note only.

### Task 4 — MapView grid/brush visuals (IN PROGRESS — re-dispatched agent)
- MapView class lives in **ui/dialogs-editor.ts L1247-1645** (NOT lcanvas.ts — that's the
  LOGIC canvas LCanvas.java port). Region conflict check: A9's regions = editor SAVE flow
  (WIP snapshots L779-951, MapEditor.mutate) — no overlap with MapView.draw/input region.
  A9 progress confirms. Proceeding; only touching L1038-1677 region.
- Java ref: mindustry/editor/MapView.java L233-329 (draw) + ui/GridImage.java (whole, 38
  LOC) + arc Geometry.pixelCircle (Geometry.java L156-207) + arc Lines.poly Vec2[]
  (Lines.java L383-389) + EditorTool.java (line tool edit=false).
- Deviations found (ours vs Java):
  1. Map-quad border: ours Pal.accent 4×Fill.rect AFTER map; Java Pal.remove (#e55454)
     Lines.stroke(2) rect at (left-1,top-1,mw+2,mh+2) BEFORE the map quad (map covers
     inner half of stroke → 1px red rim). [MapView.java L251-253]
  2. Grid: ours black α0.25 1px lines, gated scale>=4; Java GridImage = Color.gray
     (#7f7f7f) 2px bars on tile boundaries with jump-spacing (min 10px between lines,
     jumpx = max(10,xspace)/xspace) — no zoom gate. [MapView.java L257-260, GridImage
     L15-32]
  3. MISSING: quarter guides — 4 lines Pal.bulletYellowBack (#f9c27a) stroke 2 at ±1/4
     map size + center cross Pal.accent stroke 3. [MapView.java L262-274]
  4. Brush: ours square outline (4 Fill rects, trunc radius, α0.9); Java = pixelCircle
     POLYGON outline per brush size (brushPolygons ctor L38-42), Pal.accent stroke
     Scl.scl(2), pencil square-mode → Lines.square (L305-306), multiblock → Lines.square
     with even-size offset (L315-319), line-tool drag → TWO polys at start+snapped end
     (L291-298), mobile gate (!mobile || drawing) (L300/L312), eraser bypasses
     multiblock branch (L290).
  5. Line preview: ours filled Bresenham tiles (non-Java); Java shows only the two brush
     polys. ALSO port touchDragged L140-151 orthogonal snap (mode 1) for the preview
     endpoint (touchedLine already snaps — L1057 port ✓).
  6. MISSING: element frame — Pal.accent Lines.stroke(Scl.scl(3)) rect around the whole
     MapView element. [MapView.java L323-325]
  7. Port line tool has edit:true; Java line edit=false (EditorTool.java — no instance
     init block) → affects brush-preview gating only (onDown line branch returns early
     already).
  8. Java right/middle click temporarily swaps tool (eraser/zoom) → affects preview
     shape; port uses erasing/panning flags → emulate with effective tool in draw.
- Fixes applied (dialogs-editor.ts):
  - L79 import +Lines; L85 import +Scl.
  - L1057 line edit:true → edit:false (EditorTool.java L28 — no edit flag).
  - Added before MapView: PAL_BULLET_YELLOW_BACK/PAL_REMOVE consts (Pal.java L32/L86),
    pixelCircle() port (Geometry.java L160-207 incl. size==3 angle sort L177-184),
    brushPolygons (MapView.java L28/L38-42), brushPoly() (Lines.poly Vec2[] L383-389,
    y-mirrored for y-down scene).
  - draw() rewritten: red rim before map, GridImage verbatim (2px gray bars + jump),
    quarter guides + center cross, brush polygon/square/multiblock previews with mobile
    gating + effective-tool (erasing→eraser, panning→zoom), two-poly line drag preview,
    element frame; old black grid/accent border/Bresenham fill/square brush removed.
  - onDrag: orthogonal snap (MapView.java L140-151).
- Live verify: pending (editor screenshot grid on + brush + line tool).

### Task 3 — "4 blocks missing atlas -ui regions" (RESOLVED: PHANTOM)
- W14-A7d claimed spirit-fabricator, graphene-press, reinforced-junction,
  reinforced-duct-router have "no atlas region at any chain step".
- Verified: NONE of those 4 names exist in vanilla v159.7
  (core/src/mindustry/content/Blocks.java), NOR in the official
  public/assets/sprites/sprites.aatls (5182 regions, parsed with the port's own
  format), NOR in our port's content/blocks.ts. They are phantom (mod/beta)
  names — nothing to fix.
- Systematic sweep instead: all 405 port block names vs atlas:
  - 410 `block-<name>-ui` regions ship; every BUILDABLE port block resolves one.
  - Region-less = only the 5 hidden legacy blocks (legacy-unit-factory ×3,
    legacy-mech-pad, command-center [LegacyCommandCenter]) — exactly vanilla's
    set, all inEditor=false (blocks-def.ts LegacyBlockDef, Java LegacyBlock).
    Java would resolve the atlas error region; ours resolves null — they are
    never rendered in either (editor/database/build menu all filter them).
  - Environment blocks (metal-tiles-*, metal-wall-*, colored-wall) lack -ui in
    BOTH vanilla and port → fullIcon fallback = Java find(name+"-ui", fullIcon).
- Fix: comment-only correction in graphics/drawf.ts L234-243 (A7's file —
  comment text only, no code; flagged in report for A7).

### Task 4 — R3 re-dispatch (this session): MapView input/zoom 1:1 polish
Previous session verified visually: red rim ✓, gray grid + jump ✓, quarter guides +
center cross ✓, brush pixelCircle polygon ✓ (shots 19-21 + vision). Shot 22 (line-tool
2-poly preview) captured wrong content — re-verify pending.

NEW deviations found by re-reading Java MapView.java vs port (all fixed in
dialogs-editor.ts):
1. project() missing Java L210-215 even-multiblock −0.5 shift (eraser-exempt, effective
   tool after right/middle swap) + `(int)` TRUNCATION (not Math.floor — x∈(-1,0)→0).
   → half-tile misalignment of even-size block preview/paint. FIXED.
2. Zoom model: port stored px-per-tile with cursor-anchored ×1.2 wheel + offset
   clamping; Java = zoom field [0.2,20], wheel ×(1−amountY/10) (arc KeyboardDevice
   stores −amountY; scroll-up = zoom IN), CENTER-anchored (MapView.java L196-203
   act + L285 scaling), NO offset clamp. FIXED (zoom field + derived scale getter).
3. Initial zoom: port fit-to-element; Java zoom=1 → map width = min(w,h) px (square
   fit). FIXED (fitScale removed; center() no longer touches zoom, Java L165-168).
4. WASD pan missing (act L179-186, moveX=Axis(a,d) moveY=Axis(s,w), 15px/s ÷ zoom,
   gated on no-TextField/no-ctrl). FIXED in update() (tile-unit equivalent).
5. requestScroll on mouseMoved/enter (Java L52-60) so the palette ScrollPane doesn't
   keep scroll focus. FIXED in MapViewInput.
6. onDown/onDrag bounds gates removed (Java has none — drawCircle/drawBlocks
   bounds-check per tile; strokes may start outside the map). Line anchor sentinel
   (lineX=-1) replaced with lineStroking flag — Java startx can be −1 legitimately.
7. Same-tile drag gate `!(p==last)` (Java L132) added to avoid redundant repaints.
8. pixelCircle size-3 sort: Mathf.radDeg → Mathf.degRad (port constant names are
   legacy-swapped: degRad = 180/π) + exact Angles.angle arg order (point→center).
   (tsc error from previous session fixed.)
- tsc: my files clean. Live verify pending (line preview, multiblock square, eraser,
  WASD pan, wheel zoom).

### Task 4 — remaining known gaps (REPORTED, not fixed)
- Mobile editor gesture pan/pinch-zoom (MapView GestureListener L331-355, requires
  GestureDetector infra in the editor scene) — desktop unaffected; cross-task note.

### R4 session (re-dispatch #4)
- Verified HEAD state: fogrenderer GC + blockconfig PlanConfigFragment + Task-4 MapView
  rewrite are all committed in bce5da4 ("W18 in-flight"). Working tree has TWO other
  agents' in-flight edits NOT mine: inputhandler.ts (+54 animScale/drawOverSelect —
  A1 item-34) and dialogs-editor.ts (+11 beginEdit editor flag — A9 region). Left
  untouched.
- NEW FIX (MapView input guards, Java MapView.java L66-73 + L105-108, the
  "multi-touch guard" flagged last session as reported-not-fixed):
  - MapViewInput.touchDown: `pointer !== 0` → return false (L67-69) +
    desktop exotic non-mouse button consumed → return true (L71-73).
  - MapViewInput.touchUp: same non-mouse-button gate (L106-108).
  (dialogs-editor.ts MapViewInput ~L1873-1899.)
