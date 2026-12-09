# W12-A7b Progress — Ground Zero map load/render audit + fix (successor of W12-A7)

Task: round-6 complaint #9 — Serpulo chapter-1 "Ground Zero" renders almost completely
different from vanilla. D2 ground truth: WINTER map (snow/basalt/ice floors; 85.6% static
walls; 2195 snow-pine; core-shard @(129,55) EMPTY; spawn @(135,230); waveTimer=false
processor-gated; winWave=10; limitMapArea (90,20,70x60); loadout=[]; viewpos camera
(103.2,45.9); snowfall weather; no lighting/fog).

Ownership: maps/maps.ts, game/logic.ts, mindustry/io/* (map load); dialogs-campaign.ts +
renderer + floor rendering via EXACT report patches only. NO browser.

Plan (from task):
1. Run predecessor harnesses (W12-A7-load-harness.ts / -render-harness.ts) → diff vs D2.
2. startGame mode: Gamemode.survival handling (RED FLAG a) — trace core/game.ts +
   game/logic.ts; fix logic.ts; report patch for dialogs-campaign.ts.
3. Camera start viewpos (RED FLAG b) — Java Logic.play/World.loadMap/Control.
4. Starting items/loadout (RED FLAG c) — SectorPreset.addStartingItems.
5. Tile commit path: Save11 vs Save13 chunk order; block/floor ID mapping.
6. Floor/wall rendering audit (snow/basalt/ice blend, StaticWall variants, shadows).
7. Wave logic honors waveTimer=false + spawn point.
8. Snowfall weather + noLighting.

## Milestones
- [2026-06-14] Brief + D2 report + A7 progress read. Starting harness runs.
