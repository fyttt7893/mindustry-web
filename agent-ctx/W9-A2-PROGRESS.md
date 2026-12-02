# W9-A2 Progress Log (HUD text/widgets)

## M0 — Setup (2026-11-30)
- Read W9-SHARED-BRIEF.md + W8-SUMMARY.md. Mission: (a) build-menu hover info box,
  (b) FPS/memory labels, (c) minimap coords text, (d) '?' button → block info.
- Owned: src/game/mindustry/ui/hud.ts, dialogs-info.ts, icons.ts (broken lookups only).
- Next: read hud.ts fully, then Java refs.

## M1 — Code + Java analysis complete (2026-11-30)
- hud.ts (2068 lines), dialogs-info.ts, icons.ts read. Java refs read:
  HudFragment.java L335-351 (minimap+position label), L550-574 (fps/ping — RIGHT of wave
  stack in overlaymarker row, outlineLabel, gated `settings.fps && shown`),
  PlacementFragment.java L277-438 (info box: refresh on isHovered/displayState/team change;
  keyCombo from blockSelect digits — bundle `placement.blockselectkeys = "\n[lightgray]Key: [{0},"`,
  digits via KeyCode num1..num0 → "1".."0"; '?' → ui.content.show(displayBlock)+BlockInfoEvent),
  L753-816 (getUnplaceableReason, hasInfoBox incl. world-hover Displayable, hovered()),
  BuildingComp.display L1562+ (header + team bars + flows), Tile.display L712 (drop header),
  UnitType.display L699 (name + health bar 20px), Units.closestOverlap L395.
- Settings defaults match Java: position/mouseposition/fps all default FALSE (verified
  SettingsMenuDialog.java L519-524). MinimapRenderer.java has NO coord text — the only
  coords-below-minimap in Java = HudFragment position label (settings-gated).
- Port facts: Core.graphics.framesPerSecond IS updated per rAF by WebApplication.frame →
  graphics.update() (webapp.ts L82). Label(prov) re-evaluates every frame (widgets.ts L143).
  So "FPS: 0 stuck" must be reproduced to understand (maybe fine + orchestrator saw menu
  state or settings persisted true).
- control.selectedBlock()/pickBlock exist (inputhandler.ts L638-660; A1 owns build mode).
- Next: browser reproduction (session W9-A2), then implement fixes.

## M2 — Reproduction COMPLETE (2026-11-30, evidence W9-A2-01..07)
- Game entered (custom game, default map). Probes:
  * (a) HOVER info box WORKS now (A5's fix): hovering block-conveyor shows
    "Conveyor" + "?" button + "Copper 200/1" at (1032..1155, 474-505). SELECTED
    state works too (click → pickBlock → box persists after mouse-away).
    MISSING vs Java: keyCombo hint, core==null "*/N" cost case, team/hover
    refresh conditions, world-hover Displayable branch, Collapser reason.
  * (b) fps/position/mouseposition settings were OFF (localStorage default) —
    matches Java defaults (SettingsMenuDialog L519-524). Enabled via settings:
    "FPS: 10" at (333,4) RIGHT of wave pane (Java position ✓), LIVE (rAF ~7-10
    in headless, verified framesPerSecond changes), "Mem: 95mb" live.
    Orchestrator's "FPS: 0 at (0,0)" NOT reproducible — likely their probe read
    el.x/el.y without parent offsets (labels in cells report 0,0) + fps was
    persisted on from their settings probing. Remaining: memory fallback for
    browsers w/o performance.memory.
  * (c) position label below minimap WORKS: "130,32|[lightgray]123,35" at
    (1170,150) — exact Java format (HudFragment L343-349), settings-gated like
    Java. MinimapRenderer.java has NO coord text (verified). VERIFIED CORRECT.
  * (d) '?' button WORKS: opens ContentInfoDialog ("Info" + Conveyor stats),
    NOT the database. Orchestrator's evidence W9-005 shows their info box never
    appeared, so their '?' click hit the 'book' database button below instead.
- Also noted (other agents): "< Core is under attack >" false banner still
  appears at game start (not my file — W8-H2/others).
- NEXT: implement (a) full Java port + (b) memory fallback + (d) show-semantics
  polish; write W9-A2.md.

## M3 — Implementation found COMPLETE in working tree, code-audited vs Java (W9-A2c, 2026-11-30)
- A2 hit turn limit AFTER implementing but BEFORE verifying/reporting. Uncommitted
  `git diff src/game/mindustry/ui/hud.ts` (471 ins) contains ALL gaps:
  keyCombo (L2014-2028), core==null "*/N" (L1966), refresh conditions
  wasHovered/lastDisplayState/lastTeam (L1912), world-hover Displayable branch
  hovered() L1761-1811 + displayBuilding/Unit/Tile L2037-2161, Collapser w/
  live reason provider (L1978-1988, Collapser class L200-260 evaluates
  provider per frame), memory fallback (L1067-1075), '?' → showContentInfo +
  Events.fire(BlockInfoEvent) (L1941-1944). Diff also holds OTHER agents'
  minimap work (W9-A3 pan/gesture) — leave untouched.
- Code audit vs Java (PlacementFragment.java L335-440, Category.java, Arc
  KeyCode.java): ALL CORRECT. Category enum order identical (effect before
  logic — keyCombo keys[category] safe). blockSelect01..10 → KeyCode
  num1..num0 → "1".."0" confirmed (Binding.java + KeyCode.java L42-52,
  toString→getName). bundle placement.blockselectkeys = "\n[lightgray]Key: [{0},"
  (EN, L1484). Collapser BooleanProvider per-frame eval ✓. hovered() checks
  scene.hit+topTable.hit ✓ (Java hasMouse+hit), fog/displayable() on buildings
  skipped (no fog; type.hoverable ✓ on units). getUnplaceableReason port has
  env+banned (Java also !isBuilder/@unit.nobuild, editor-null, block-limit —
  noted gap, port has no non-builder units/limits).
- Remaining: E2E verify in browser (session W9-A2c) + report.

## M4 — E2E verification COMPLETE + core capacity bar (W9-A2c, 2026-11-30)
- Session W9-A2c (browser crashed once from bad `key press` syntax → correct is
  `press <key>`; re-entered game, evidence W9-A2c-01..09). ALL VERIFIED:
  * keyCombo: hover conveyor → "Conveyor\n[lightgray]Key: [3,1]" (W9-A2c-05,
    VLM ✓ gray hint); overflow-gate (i=11) → "Key: [3,1,2]" (double-digit
    formula exact). Cost colors: 200/1 white, 0/2 scarlet.
  * core==null: popped core from team data → cost shows "*/1" (Java-exact).
  * Collapser reason: bannedBlocks.add('conveyor') → "[scarlet]Banned" row
    appears live WITHOUT table rebuild (W9-A2c-06) — Java Collapser
    BooleanProvider behavior.
  * World-hover Displayable: tile → "Sand" floor (W9-A2c-02); spawned dagger
    via eval → unit view "Dagger" + red Health bar (W9-A2c-03 VLM ✓); core →
    building view "Core: Shard" + Health bar (W9-A2c-04).
  * '?': opens ContentInfoDialog (Info + Conveyor stats) — ui.content.show
    semantics; Escape closes it (press Escape ✓; also cancels block
    selection = Java DesktopInput).
  * FPS/Mem: "FPS: 10" + "Mem: 107mb" live at (333,4/23) right of wave pane.
  * Memory fallback: Object.defineProperty shadowed performance.memory →
    label shows "Entities: 2, Items: 200" (no parked 0mb).
  * Position label "130,32|[lightgray]132,31" with position+mouseposition on
    (re-verified Java-exact vs HudFragment L343-349).
- NEW FIX (only edit by A2c): core "capacity" bar missing — Java CoreBlock
  .setBars L144-151 adds it; port showed only Health. Added to
  displayBuildingBars (hud.ts L2116-2129): CoreBlockDef instanceof check,
  label "Capacity: 4000" (bar.capacity), Pal.items color, fraction =
  total/(itemCapacity*itemCount). Verified: core hover now shows Health +
  "Capacity: 4000" bars (probe + W9-A2c-08 VLM ✓). Deviation noted: no
  proximity-storage modeling (storageCapacity=itemCapacity).
- lint CLEAN (whole project), tsc clean for owned files, dev.log clean.
- DONE — final report → W9-A2.md.
