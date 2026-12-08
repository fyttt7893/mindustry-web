# W15-F8b PROGRESS — Placement CONDITIONS (canPlaceOn) port (resumed from W15-F8)

Task: round-8 item 11 — turbine condenser/core/etc must have vanilla placement rules.
W15-F8 completed the FULL Java survey (16 sites, injected in dispatch). I did port survey + impl.

## Plan
1. [x] Java survey DONE (W15-F8; ref clone still at /tmp/my-project/agent-ctx/tmp/f8-ref/mref,
   world/ + content/Blocks.java only — payloads-family lives in world/blocks/units/)
2. [x] Port survey: 13 of 16 sites ALREADY ported verbatim (W13-R3 D4 + later waves; wired in
   world/blocks/apply.ts, impls in production.ts + storage.ts). MISSING: RemoveWall L36,
   RemoveOre L37, OverlayFloor L17 (blocks-def.ts classes had no overrides).
3. [x] Implemented the 3 missing overrides in apply.ts (+26 LOC wiring loop + 3 impl fns):
   environment section before the content-init loop; imports OverlayFloorBlock/RemoveOreBlock/
   RemoveWallBlock. SteamVent stays base-true (Floor, not OverlayFloor) — matches Java hierarchy.
4. [x] validPlace path static trace: inputhandler.validPlaceIgnoreUnits L1940 + ai/plans.ts L241
   call type.canPlaceOn; ghost tint = drawBuildPlans L3943-4057/drawArrow L4279 via validPlace;
   tryPlaceBlock L1774 refuses; mobileinput L1076/1165/1556; BuildTurret → buildValidPlace
   (defense.ts L1781). Vent chain verified: floors attributes.set('steam',1) (blocks.ts L1046),
   turbineCondenser minEfficiency=9-0.0001 (L3150), ventCondenser minEff=9-0.0001 baseEff=0
   (L3385-6) → 3x3 over 9 vents passes, 8 vents refused, red ghost.
5. [x] bunx tsc --noEmit: 0 src errors (all 115 errors pre-existing agent-ctx/*+skills/).
   eslint apply.ts clean. dev.log: Turbopack recompiled clean after edits.
6. [x] Report written: agent-ctx/W15-F8b.md (Java-site → port-status table + 3 report patches:
   validPlace floor-check (Build.java L224-227), environmentBuildable term (L203-204), for
   inputhandler.ts + ai/plans.ts — outside my ownership, exact patch text in report).

## Milestones
- [m1] Read briefs (W15-SHARED, W15-F8, W14-F7). Created this file.
- [m2] Port survey done (grep canPlaceOn/validPlace; read apply.ts/production.ts/storage.ts/
  block.ts/inputhandler.ts/plans.ts + Java ref for all 16 sites — 13 verbatim ✓ 3 missing).
- [m3] Implemented 3 missing overrides + wiring in apply.ts. tsc 0 src errors, lint clean.
- [m4] Static verification of the whole path (vents → attributes → gates → ghost tint) + report.
