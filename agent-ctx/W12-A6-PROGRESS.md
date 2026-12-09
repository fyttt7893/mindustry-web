# W12-A6 Progress — fix planet rendering ("几乎不可用" almost unusable, round-6 #7)

## Task summary
- Deep static diff of the W11 3D planet port vs Java v159.7, fix every deviation that breaks
  usability/1:1: camera defaults, mesh generation (generators/grid), 8 GLSL shaders, sector grid +
  blips, performance (4GB box), dialogs-campaign planet cards + launch view.
- Files owned: src/game/mindustry/graphics/planet3d.ts, src/game/arc/graphics/camera3d.ts.
  dialogs-campaign.ts: report-patches only (A7 co-owns).
- Browser: YES, ONE short session at END only (after D1 — D1 has no screenshots yet as of my start).

## Milestones
- [x] M0: brief + W11-A6/A6b/A6c/A6d progress + W11-R6 report read
- [ ] M1: audit camera defaults (PlanetDialog.java show()/reset() vs camera3d.ts + dialogs-campaign.ts)
- [ ] M2: audit mesh generation (PlanetGrid + both generators vs planet3d.ts; verify Simplex int32 fix intact)
- [ ] M3: audit 8 GLSL shaders byte-vs-vanilla + uniform application
- [ ] M4: audit sector grid/blips/highlight colors + planet cards/launch view
- [ ] M5: audit performance (per-frame allocs, mesh caching, shader recompiles)
- [ ] M6: fix defects in owned files + report patches for dialogs-campaign.ts
- [ ] M7: tsc after each unit, lint ≤2×
- [ ] M8: browser session (serpulo + erekir, screenshots, console errors) — END only
- [ ] M9: final report agent-ctx/W12-A6.md

## Log

### [M0] Context loaded
- W11-R6 defect table: D1-D12 (D1 Simplex int32 + D2-D7 + D10 all applied by A6d per its progress log;
  M2 browser session was "in progress" and W11-A6d.md final report does NOT exist → final verify likely
  never completed; W11-final-02..04 screenshots exist from orchestrator E2E though).
- W11-SUMMARY: complaint #5 marked fixed via VLM "spheres render" — but round-6 user says almost unusable.
- Java ref restored at /home/z/mindustry-ref (v159.7 + arc 208a754044). Shaders exist in both
  mindustry-ref assets and our public/assets/shaders.
