# W14-R2b PROGRESS — review (REPORT ONLY, NO EDITS)

Task: Fresh-eyes review of W13-landed code vs Java (regression hunt).
Half of split W14-R2: research pool (W13-A1) + production quick wins (W13-F1) + orchestrator R2b-D3/R1-H3. W14-R2c takes turrets.

## Scope checklist — ALL DONE
- [x] A1 research.ts (banks, campaignItemPool, proportional deduction) vs ResearchDialog.java L212-299 — 1:1 re-verified line-by-line
- [x] A1 dialogs-techtree.ts rebuildItems rootPlanets ≡ Java L216-231 (roots' planet == tree planet; extra clause harmless)
- [x] A1 logic.ts play/reset re-entry + ALL run-end banking paths traced (restart/quit/quitToMenu/loadSave/saveio.loadBytes/startGame)
- [x] A1 edge cases: multi-core shared module (storage.ts L85 shares ONE ItemModule ✓); bank-before-world-clear ✓; re-entry order ✓; save/load round-trip ✓ (created()→read() order ✓)
- [x] GameOverEvent interplay (F2 read-only): A5 patch = Java Control L187-196-faithful; compatible w/ bankOnRunEnd guard; cautions listed in report
- [x] F1 production.ts: Separator FULL rework (updateTile/shouldConsume/created/write/read/canDump/craft) vs Separator.java L82-201 — RNG bit-exact vs arc source found at /tmp/aref (Mathf.randomSeed L297-303 + Rand.java xorshift128+)
- [x] F1: ItemBridge drawPlace P1 patch vs ItemBridge.java L118-143 + findLink L167-173 + linkValid L149-155 — verbatim
- [x] F1: drawSelect dominant item (BuildingComp L1255-1263), AttributeCrafter env multiplier chain (erekir heat 0.8 → saveio applySectorPlanetRules → state.envAttrs), canPlaceOn ×6 helpers + apply.ts 17-block wiring, pulverizeSmall, wasVisible gates, BeamDrill blendFunc (arc Blending.additive verified), 10 drawPlace families (mend/overdrive/regen/force verified vs Java + BlockIndexer eachBlock overloads + Drawf dashSquare=dashRect identity)
- [x] W14-A4 drill place-text drawWorld — current state ≡ Block.drawPlaceText L535-565 + font.drawWorld y-up arc-exact
- [x] R2b-D3 base-flag removal (research.ts L798-802) ✓ applied; R1-H3 ammo bar (hud.ts L2551-2561) ✓ intact
- [x] tsc: 0 errors under src/ at review snapshot (agent-ctx/skills noise only)
- [x] Final report W14-R2b.md WRITTEN

## Findings summary
- HIGH 1: campaign progression dead-end — planet dialog never reads sector-base flags (CampaignSector.hasBase()=false hardcoded + static selectablePresets + missing playSector preset quietUnlock). W13-A1 landed the flags but no consumer.
- MED 1: campaign loss screen shows "Wave 0" — wavesLasted/won never set on the campaign GameOverEvent path (Java Control L132-137/L434-439 set them; stale comment at dialogs-gameover.ts L322).
- LOW 1: presetHasBase/planetHasBase gameOver-blindness (Java Sector.hasBase L135-137 excludes current-when-gameOver).
- INFO 4: AttributeCrafterBuild.pickedUp (L79-82) unported; WallCrafter drillTime ?? 300 vs Java 150 (unreachable); Separator degenerate sum<=0 skips consume; F2 interplay notes.

## Remaining
None — report complete. Cross-file patches (planet-dialog bridge, GameOverEvent handler stats) written for orchestrator dispatch.
