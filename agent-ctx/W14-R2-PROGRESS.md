# W14-R2 PROGRESS — fresh-eyes review of ALL W13-landed code vs Java

Task ID: W14-R2. REPORT ONLY, NO EDITS.
Mission: review (1) W13-A1 research pool, (2) W13-A2 turret DrawParts rigs, (3) W13-F1 production quick wins, (4) orchestrator W13 patches (R3-D1 placement guard, D2-D1 pause buttons, R1-H3 ammo bar, R2b-D1 plan-ghost rotation, R2b-D3 lost-sector base flag). For each: CONFIRMED-CORRECT (cite why) or DEFECT (ID, severity, file+line, Java citation, exact patch). Regression hunt in adjacent behavior.

## Milestones

- [start] Read W14-SHARED-BRIEF.md + W13-SUMMARY.md. Now reading W13 reports (A1/A2/F1) then current code.
- [setup] Java ref NOT on disk (/home/z/mindustry-ref has only PausedDialog.java; d4-ref has 614 mostly-arc files). Fetching v159.7 sources from raw.githubusercontent.com into /tmp/w14r2-ref (works; api.github.com rate-limited). Got: ResearchDialog, Turret, DrawTurret, Logic, Sector(type), SectorInfo, Team, Objectives, ItemSeq, CoreBlock, ItemsDisplay.
- [read] W13-A1.md + research.ts L700-1079 (pool + banks) read.
- [A1 verified] Pool math vs fetched ResearchDialog.java L212-299 1:1 (percentage/max-1-guard/ceil/min-cap/curSector-last/live-module read). logic.play re-entry gate + restore = Java SectorInfo.write L189-195 + Control.playSector L452-490 semantics; state.reset fires ResetEvent before rules teardown (state.ts L1902-1925 verified); startGame stage-1 state.reset banks old run with world intact. Multi-core: port CoreBuild.onProximityUpdate shares one ItemModule (storage.ts L83-87) ≡ Java CoreBlock L705-712 — single-module read correct. Win path: campaign capture does NOT set gameOver (logic.ts L194-217) so won sectors keep bank/base ≡ Java. ItemSeq.has/get ≡ port pool. ItemModule.remove clamps ≡ Java.
- [A1 DEFECT R1 found] Lost-run window (gameOver, post-dialog): campaignItemPool still pools the lost sector via stale bank + presetHasBase/planetHasBase current-sector checks lack Java hasBase's `!gameOver` clause (Sector.java L135-137). Reachable: ESC → pause menu → Research (W13-D2-D1 buttons). Java excludes the lost current sector entirely. Patch drafted (3 sites).
- Next: W13-A2 turrets vs fetched DrawTurret/Turret/DrawPart/RegionPart/HaloPart + Blocks.java turret rigs.
