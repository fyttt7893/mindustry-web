# W9-T2 Progress — Tech Tree / ResearchDialog UI

(Continuation session W9-T2c — T2 died before browser E2E. Prior notes below kept.)

## Milestone 2 — E2E session start (W9-T2c)
- Context re-read: W9-SHARED-BRIEF, W9-T1.md (research API), T2 progress, full
  dialogs-techtree.ts (1023 lines) + wiring (dialogs-campaign addTech OK,
  ui.ts UI.research OK).
- Java in-game research entry confirmed: DesktopInput.buildPlacementUI L553-558
  tree button (visible only campaign) → ui.research.show(). Port hud.ts L1737
  currently calls UI.campaign.show() — 1-line wiring fix to make (UI.research).
- Java rebuildItems: pool = ItemSeq summing ALL base sectors of the root
  planet(s); works from menu AND in-game (port: null outside campaign —
  documented deviation, single active sector).
- NEXT: browser session W9-T2c — menu planet dialog → Tech Tree → screenshots.
