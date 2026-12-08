# W11-R2b PROGRESS — review round-4 surfaces (fresh dispatch, REPORT ONLY)

## Task
Independent review vs LATEST code state (post batch-1):
- Part A: tech tree (fresh eyes on W11-A8 y-flip fix in ui/dialogs-techtree.ts)
- Part B: input/placement (input/inputhandler.ts + Java DesktopInput/BuilderComp; list A1b integration points)
- Part C: research/build-bar (game/research.ts + hud.ts build bar fill vs Java; ConstructBlock must NOT appear)

Ownership: REPORT ONLY, no source edits. Output: agent-ctx/W11-R2b.md (~80 lines max).

## Milestones
- [t0] Brief + W11-A8-PROGRESS read. Review starts.
- [M1] Part A done: dialogs-techtree.ts read in full (1335L) vs Java ResearchDialog.java (816L) + arc
  ElementGestureListener/ClickListener/Element. Mirror math independently re-derived — A8 fix correct
  at every consumer (buttons/lines/bounds/clamp/info-table/panY). Zoom listener present + dispatch chain
  verified (scene.wheel → scrollFocus → bubble). NEW: A1 MED capture-pan divergence (pan only from empty
  space; moved-flag click suppression missing), A2 LOW checkNodes itemDisplay.
- [M2] Part B done: inputhandler.ts (2820L) vs Java DesktopInput/InputHandler/Build/Units/BuilderComp.
  A1b integration HAS LANDED (sites in placeAt/breakAt/flushPlans/updateBuildPlans; tap chain 1:1).
  Findings: B1 HIGH validPlace missing ConstructBuild same-type clause (Build.java L260-62), B2 MED
  missing getReplacement/blockreplace pass, B3 MED stale lastSchematic, B4 MED removeSelection ±1 window,
  B5 chainNext Duct↔Conduit swap, B6/B7 LOW, B8/B9 notes.
- [M3] Part C done: research.ts + hud.ts + block.ts + blocks.ts vs Java PlacementFragment/Category/
  Blocks.java. All verified 1:1; ConstructBlock excluded (default hidden); 10-block spot-check matches.
- [M4] tsc: reviewed files clean (errors only in other agents' in-flight planet3d.ts/unit.ts/agent-ctx
  scripts). Report written: agent-ctx/W11-R2b.md. DONE.
