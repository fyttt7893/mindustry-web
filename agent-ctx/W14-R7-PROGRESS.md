# W14-R7 PROGRESS — batch-4 fresh-eyes review (REPORT ONLY, NO EDITS)

Task: final review of batch-4 landed code before wave summary.
Review set: A2e GlyphLayout · A7d icon fallback · F6 visibility/consumers · FOG1+FOG2 fog ·
orchestrator TextField fix · pitfall sweep + desktop pixel-identity.

## Milestones
- [x] Brief + reports read (A2e/A7d/F6/FOG1/FOG2-PROGRESS/R6). Note: W14-FOG2.md final report
  does NOT exist — FOG2's progress file stops after research; landed code reviewed as-found.
- [x] **A2e**: font.ts layoutInto read line-by-line vs GlyphLayout.java L73-303 + Font.java
  L866-924 + parseColorMarkup L427-471. Harnesses re-run (trace-wrap/trace-mixed: ALL PASS).
  FOUND R7-01: missing `lastGlyph = null` after wrap restart (Java L250) — wrote 2 proof
  harnesses (agent-ctx/tmp/w14a2e/r7-lastglyph*.ts): run2.x 31 vs Java 47 (pen delta ≈
  xadvance−ink+xoffset ≈ 2px; borderline wrap decisions shift). wrapText re-emission verified
  (round-trip + blank lines + [[ escape + [] pops). Non-wrapped labels untouched (wrap flag
  gates; wrapText only called from Label L233/L275). A2d run.x fix survived (L1283-1291).
- [x] **A7d**: block.ts icon()/uiIcon vs UnlockableContent.java L107-119 (chain order
  first-hit-wins ✓, memoization + pre-atlas window ✓, no invalidation needed — no atlas
  reload path, icons locale-independent); drawf.planRegion thin ✓; inputhandler L3858 wired ✓;
  consumers buildblock L569/600 + blockrenderer L2581/2587 + dialogs-info L187/191 +
  dialogs-editor L3100 ✓. INFO: ghost team-overlay (Block.java L861-866) pre-existing gap.
- [x] **F6**: blockrenderer L2412-2461 == BlockRenderer.java L723-746 (visible gate + Java
  side-effect order); CoreBlockDef.init L3020-22 == CoreBlock L154-161 (trunc); BaseTurret
  init L2291 == BaseTurret L59 (round); ConsumePowerCondition verbatim (ConsumePowerCondition.
  java); repair: hasLiquids via coolant apply + liquidCapacity 96 (Block.java L1415-1424);
  ConsumeLiquidAmmoDef == LiquidTurret L44-56 + ContinuousLiquidTurret L38-53 (18/60,
  1/ammoMultiplier); setUpdate(false) ≡ Java empty update (updateConsumers-only gating
  verified, efficiency via separate consumers array); noStatDisplay gate landed (dialogs-info
  L1686); respawnAt wasVisible gate landed (L3372); wallDrop solid gate landed (launchanim L651).
- [x] **FOG1**: fogcontrol.ts vs FogControl.java full (events, queries, 1/5 sweep, 25 FPS,
  +1 radius, double-buffer, RLE chunk, circle/hline verbatim, Bits arc-exact). Documented
  FogEvent 53-bit packing deviation — lossless, acceptable.
- [x] **FOG2**: fogrenderer.ts vs FogRenderer.java + arc Draw.fbo/FrameBuffer/SpriteBatch.
  FOUND R7-02 HIGH: FogBlit.drawFbo passes (u, v, u2, v2) UNSWAPPED — Java does
  `Tmp.tr1.set(u, v2, u2, v)` (region.v = NORTH at the larger-y edge per constructVertices
  L376-380). Port's draw() maps larger-y (TOP in the y-up world camera) ← v-param = SOUTH →
  the world fog composite is mirrored N↔S about the camera centerline. Minimap path
  (drawMinimapFogQuad, y-down UI) is CORRECT — internal inconsistency proves the bug.
  Erekir ships fog+staticFog=true (planets.ts L73-79) → visible today. Everything else
  verified correct (FogBuffer/begin-end/scissor/passes/copyFromCpu/renderEvent/half-tile
  offset/alpha floor/fog.frag verbatim/255-254 quirk/minimap G5/realBlock/saveio registry/
  flushZUpTo/renderer wiring).
- [x] **TextField fix**: widgets.ts L1751-1767 vs TextField.java L346/L358-362 — this.y +
  messageFont + descent correct (getTextTop+descent ≡ getTextY y-up→y-down, verified by
  construction); 2 latent LOWs (markup not disabled L358-360/L399-401; no "..." truncate +
  halign semantics).
- [x] **Pitfalls + pixel-identity**: tsc src CLEAN (only pre-existing agent-ctx/* + skills/
  errors). Touch blocker pointer===0 ✓, techtree elbow ✓, font integer rounding ✓, cursor
  machine ✓. Fog-off (desktop Ground Zero) behavior identical (inFogTo→false→visible; wasVisible
  set + side effects match Java's no-fog path). Batch-4 contains no mobile-gated code.
- [x] FOG3 coordination captured (R7-02 patch, canAttack fog term + stale comment, stale seam
  docs, open validPlace/ConstructBlock gates, dynamic-pass color assumption).
- [x] Deliverable W14-R7.md written. 0 CRITICAL / 1 HIGH / 1 MED / 3 LOW / 9 INFO.
