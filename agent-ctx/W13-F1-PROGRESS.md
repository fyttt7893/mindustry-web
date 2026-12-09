# W13-F1 — PROGRESS (fix track, no browser)

Task: apply W13-R3's quick-win defects D2-D10 (+D11 partial top-3, D8/D12/D13 INFO documented)
to `src/game/mindustry/world/blocks/production.ts` + `src/game/mindustry/world/blocks/apply.ts`.
D1 (HIGH spurious power lasers) ALREADY APPLIED by orchestrator — do NOT redo.

## Ownership
- src/game/mindustry/world/blocks/production.ts
- src/game/mindustry/world/blocks/apply.ts
- (D5 default may live in content/blocks-def.ts — verify actual location; report patch if outside ownership)

## Plan
1. D2: DrillBuild.drawSelect → drawItemSelection(dominantItem) (Drill.java L261-264, BuildingComp.java L1255-1263)
2. D3: AttributeCraterBuild.efficiencyMultiplier + state.envAttrs.get(attribute) (AttributeCrafter.java L69-71)
3. D4: canPlaceOn gates — drillCanPlaceOn/pumpCanPlaceOn/solidPumpCanPlaceOn/attributeCrafterCanPlaceOn/wallCrafterCanPlaceOn + apply.ts wiring (Drill L125-137, Pump L83-96, SolidPump L68-72, AttributeCrafter L48-52, WallCrafter L136-139)
4. D5: GenericDrill updateEffect default 'pulverize' → 'pulverizeSmall' (Drill.java L61)
5. D6: SeparatorBuild.updateTile dump timer (Separator.java L173-175)
6. D7-D10 LOWs: wasVisible gates (Drill drillEffect L323, crafter effects L249-251/L312-314), pickedUp (L266-269), BeamDrill glow 4-arg blendFunc
7. D11 partial: drawBlockPlace dispatch for top-3 families (projectors/radar/bridges) — read Java drawPlace, port
8. D8/D12/D13: INFO documentation only in report

## Milestones
- [start] Brief + W13-R3.md read; reading production.ts/apply.ts before edits.
- [unit 1] production.ts D2 (drawItemSelection helper + DrillBuild.drawSelect), D8 (DrillBuild.pickedUp), D7 (drillEffect wasVisible gate). Java: Drill.java L261-264/L266-269/L322-323, BuildingComp.java L1255-1263.
- [unit 2] production.ts D3 (AttributeCrafter efficiencyMultiplier + state.envAttrs.get(attribute)), D9 (GenericCrafter updateEffect: drop ×efficiency + wasVisible; craft() craftEffect wasVisible gate). Java: AttributeCrafter.java L69-71, GenericCrafter.java L249-251/L312-314.
- [unit 3] production.ts D6 (SeparatorBuild.updateTile dump timer — Separator.java L173-175).
- [unit 4] production.ts D4 helpers exported (drillCanPlaceOn/pumpCanPlaceOn/solidPumpCanPlaceOn/attributeCrafterCanPlaceOn/wallCrafterCanPlaceOn — Drill L125-137, Pump L83-96, SolidPump L68-72, AttributeCrafter L48-52, WallCrafter L136-139).
- [unit 5] apply.ts D4 wiring (canPlaceOn assignments on 6 drills + 2 burst + 4 pumps + 2 extractors + 3 attribute crafters + 2 cliff crushers) + D10 (BeamDrill glow 4-arg setBlendFunc). blocks-def.ts D5 (GenericDrill.updateEffect 'pulverize' → 'pulverizeSmall' — Drill.java L61; one-line default change, explicitly in my task list, flagged in report).
- [unit 6] production.ts D11 partial: 10 new drawPlace families in drawBlockPlace dispatch — Mend/Overdrive/Regen/Force projectors, Radar, ShockwaveTower, RepairTower, RepairTurret (super + repairRadius), ItemBridge (4 dash lines; link-rect needs lastBuild → report patch P1), DirectionBridge (full). Helpers: eachBlockInCircle (BlockIndexer L328-358), dashRect (Drawf L255-260), baseTurretDrawPlace extracted (BaseTurret L82-90, reused by RepairTurret branch).
- [tsc] `bunx tsc --noEmit` — production.ts/apply.ts/blocks-def.ts CLEAN. Only remaining src/ errors: turrets.ts duplicate `moveWhileCharging` (L144/L169) — that file is W13-A2b's concurrent work this batch (1689-line working-tree diff), NOT mine; routed in report.

## Remaining (in report)
- P1: ItemBridge.drawPlace auto-link rect + bridge-arrow (needs a lastBuild accessor export from distribution.ts — outside ownership).
- D12/D13 INFO + Separator craftEffect artifact + additional findings.

## DONE — final
- All units applied + tsc clean (own files) + lint clean (1 run). Report: agent-ctx/W13-F1.md.
- Routed to others: turrets.ts duplicate `moveWhileCharging` (W13-A2b); P1 report patch (orchestrator).
