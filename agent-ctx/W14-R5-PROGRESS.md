# W14-R5 Progress — fresh-eyes review of W14 batch-1+2 landed code

## Task summary
REVIEW ONLY, NO EDITS. Review set: A3b launchanim, M2b mobile UI, F2 patches, F3 patches, A8 renderRange + regression hunt.

## Milestones
- [2025-07-04] Read brief + W13 summary + all 5 area reports (A3b/M2b/F2/F3/A8).
- [2025-07-04] A3b: launchanim.ts (938 LOC) read fully; verified vs CoreBlock.java/Control.java/PlanetDialog.java/Renderer.java/World.java/Fx.java/PlayerComp.java + arc (Image/Scl/Time/Angles/Position). 8 fixes all Java-exact. Re-derived M5-adjacent camera/zoom math. Timing-race + state-leak audit done.
- [2025-07-04] ENVIRONMENT: /home/z/mindustry-ref/arc is GUTTED (only 5 scene files). Found full arc copy at /tmp/aref/arc-core + FreeTypeFontGenerator at agent-ctx/tmp/d4-ref/arc — used for arc citations.
- [2025-07-04] M2b: mobileui.ts + all 10 hud gates + mainmenu buildMobile + techtree mobile branches + dialogs settings/confirm gates vs HudFragment/MenuFragment/ResearchDialog/SettingsMenuDialog/UI.java/Minimap.java + arc Scl.java. Desktop pixel-identity audited gate-by-gate. Discovered M2b's 6 "remaining" patches are ALL already landed in-tree (F5).
- [2025-07-04] F2: input.ts pointer-0 gate (incl. acquirePointerIndex pinning), env-binding/mapobjectives/editor/mods runtime reads, research GameOverEvent + bankOnRunEnd interplay, font.ts A1-tint vs FontCache.java L141, M4/M5 re-derived MYSELF from arc FontCache.addText/addGlyph + FreeTypeFontGenerator L343-385/L621-631/L730.
- [2025-07-04] F3: Separator verbatim diff (incl. dumpTime=Block.java L438), blocks.ts lancer/meltdown/sublimate/repair defs vs Blocks.java, 10+ stat classes deep-verified (HeatProducer/WallCrafter/BeamNode/ImpactReactor/MassDriver/duct family/RepairTurret/UnitAssembler/BeamDrill/LandingPad), svTiles+svBlockEfficiency vs StatValues.java L313-368. Confirmed consumePowerCond gap is real (RepairTurretBlock has hasPower/powerUse, no consumer).
- [2025-07-04] A8: all effect layers enumerated (41 setLayer sites) → sub-pass assignment checked; Layer.ts values vs Layer.java; renderer.ts 8 renderRange boundaries vs Java Draw order; drawZ/flushZ sorted-order space(160) verified; no double-render; SteamVent emission site 1:1.
- [2025-07-04] Regression hunt: tech-tree elbow intact, water EffectBuffer untouched, cursor machine untouched, research banks interplay safe, lexecutor round-trip safe. `bunx tsc --noEmit`: CLEAN (0 errors).
- [2025-07-04] Wrote agent-ctx/W14-R5.md. DONE.
