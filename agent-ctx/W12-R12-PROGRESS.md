# W12-R12 PROGRESS — fresh-eyes review of NEWEST landed changes (batch 5)

Task ID: W12-R12, REVIEW track, REPORT ONLY (no edits, no browser).

## Milestones
- [18:11] Brief read. Scope confirmed: F5's 8 items, A6-series planet changes, 4→5 orchestrator
  patches (R10-D1..D4, F1-R3/R4, F4-D6), F6/F7 in-flight.
- [18:15] splan drag-move system FULLY diffed vs DesktopInput.java L43-70/L156-165/L653-661/
  L682-693/L695-731/L749-756/L773-813/L832-844/L948-960 + InputHandler.java getPlan L1634-1669 /
  validPlace L2349-2387. Fields/clears/follow/tap-chain/delete-hold/finalize/draw all 1:1.
  FINDINGS: splan.rotation scroll-rotate branch (Java L835-837) MISSING (R12-1); splan ghost
  stacking inverted vs OverlayRenderer.drawBottom L84-88 (R12-2).
- [18:20] R10-D1 inputLocks verified (InputHandler.java L85 + L991-993; camera gates correct,
  non-cutscene frames unaffected). REMAINDERS: poll chain not skipped while locked (Java L503-510),
  panCamera no locked() gate (InputHandler L2122-2126), updateCursorType no locked() (L503-504)
  — extends R9b N1; shouldShoot/command-toggle still ungated (F7 owns those two lines only).
- [18:25] R10-D2 verified: maintainCamera = Renderer.java L156-164 exact; minScale/maxScale =
  L521-527; cutsceneProvider set in initMessagesUI (idempotent guard, HUD build, null default)
  — NO TDZ risk. R10-D3 (ResetEvent clear), R10-D4 (showToastIcon size + Icon.info@32) verified.
- [18:30] F1-R3/R4 verified: PowerNode guard-wrap = Java subclass-after-super semantics (glow
  always runs), arrow-this binding OK, links read at z-flush; BeamNode early-return skips whole
  queueZDraw = Java L206-210; drawBeamLasers = L213-233 verbatim.
- [18:35] F4-D6 verified: setMapArea → blocks.updateDarkness() + minimap.updateAll() =
  Renderer.updateAllDarkness L251-254; updateDarkness = BlockRenderer L309-342 (dark tex only,
  darkEvents.clear, limit blackout equivalent).
- [18:40] A6-series verified: SERPULO_ATTACK_SECTORS 45/45 byte-exact vs serpulo.json (parsed);
  generateEnemyBase = Planet.getData L478-488; hasEnemyBase = Sector.java L144-146 fresh-save;
  full preset table diff vs SectorPresets.java + SectorSubmissions.java + serpulo.json presets
  remap (saltFlats 101→98 etc.) — ALL ids/difficulties/captureWaves match; saltFlats revert
  (difficulty 5, no captureWave) CORRECT, R2-R4 was wrong; percentStat/percentStatNeg =
  Difficulty.java L40-47 exact + DIFFICULTIES table exact; wasPaused = BaseDialog L27-39 +
  PlanetDialog L83 ✓.
- [18:45] F5 remainder verified: BurstDrillBuild wiring = Blocks.java L2866-2900 (Drill) vs
  L3071/L3094 (BurstDrill); arrows=3 = BurstDrill L28 + eruption override 2/shake 4 =
  Blocks.java L3103-3106; drawPlan tint gate instanceof GenericDrill = exact Java override set
  (rg-verified: only Drill overrides drawPlanConfig in production); drillDrawPlanConfig =
  Drill.java L100-111; drawOverlapCheck/getEnemyOverlap = InputHandler L1499-1513 + Build.java
  L275-277 + BlockIndexer L456-524 merge-equivalent; canonical Drawf.laser = Drawf.java
  L501-541 overload chain, bore calls = BeamDrill L316/L321 6-arg expansion; TallBlockDef.init
  = TallBlock.java L25-28, runs via apply.ts init loop; loadout gate = Logic.java L277 LITERAL
  (planet.allowLaunchLoadout, not Sector.allowLaunchLoadout()) — data verified (serpulo true
  Planets.java L140, erekir false default Planet.java L117, groundZero only addStartingItems
  SectorPresets.java L24).
- [18:50] F6/F7: progress files exist (created 18:11, initial milestone only — nothing landed).
  tsc src/ CLEAN (only pre-existing agent-ctx/skills errors). No mid-edit breakage. R11 T1-T14/
  A1-A6/W1-W2 + R9b C1-C9/N1-N7 all still open in-tree.
- [18:55] W12-R12.md written (final report).
