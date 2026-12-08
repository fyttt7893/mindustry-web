# W13-R1 — turret rewrite fresh-eyes review (REPORT ONLY — NO source edits, NO browser)

Task: deep review of the ENTIRE current src/game/mindustry/world/blocks/turrets.ts
turret draw layer vs Java v159.7 (/home/z/mindustry-ref):
1. DrawTurret.java L74-141 draw() — base fallbacks, recoilOffset, shadow, liquid, heat.
2. Turret.java shooting/aiming draw — rotation smoothing, warmup, muzzle FX, ammo display, unit reload.
3. TractorBeamTurret.java — F6b rewrite + orchestrator impulse fix.
4. ContinuousLaserBulletType.java L44-72 — meltdown beam.
5. BaseTurret.drawSelect dashCircle.
6. T13 liquid regions + T11/T10 (W13-A2 parallel) — current state.
7. LaserTurret/PowerTurret charge/warmup visuals, RippleTurret lifeScl.

Deliverable: agent-ctx/W13-R1.md (defects with severity/file:line/Java citation/exact patch
+ CONFIRMED-CORRECT list).

## Milestones
- [start] Brief + W12-SHARED-BRIEF W13 section + W12-F6.md (consolidated F6/F6b report)
  + W12-F6b-PROGRESS.md read. F6 landed: T1-T5+T13 DrawTurret rewrite, T6/T9/T10/T11
  stats, T7 meltdown beam, T8 parallax beam (F6b), W1 snowfall, A1/A3/A4/A6.
  F6b flagged: parallax impulse direction inverted (orchestrator patch pending — verify).
- [java] All Java refs read in full: DrawTurret.java, BaseTurret, ReloadTurret, Turret
  (878L), ItemTurret, LiquidTurret, PowerTurret, LaserTurret, TractorBeamTurret,
  ContinuousLaserBulletType, Drawf.java L103-541, Layer.java, Pal.java, arc
  Mathf/Angles/Vec2, PhysicsComp/HealthComp/UnitComp (impulse/damageContinuousPierce/
  checkTarget), Blocks.java L3290-6260 turret defs + firstShotDelay survey (lancer only).
- [port] turrets.ts read in full (1766L at start) + blocks.ts/blocks-def.ts turret defs +
  drawf.ts (laser/flameFront/shadow/liquid/additive/dashCircle) + unitrenderer
  drawContinuousLaserBullet + bullets.ts (ContinuousLaser/Artillery/BulletType.range/
  optimalLifeFract) + unit.ts (impulse/mass/damageContinuousPierce) + behavior-bridge +
  blockrenderer/renderer z-pass architecture (Draw.z tracked no-op; flushStaticZ at
  groundUnit/darkness only).
- [pixels] Wrote atlas-decode harnesses (agent-ctx/tmp/w13r1-{turret-sprites,rgb,rim,
  hist,composite}.ts): region rects + luminance ASCII + RGBA histograms + part
  composites from sprites.png. KEY FINDINGS: (a) `duo` main = body + SHORT barrel
  stubs; long barrels are DrawPart sprites (duo-barrel-l/r) — Java body=block.region
  + parts; (b) `-preview` sprites = full-barrel composite + THICK #404049 outline,
  NO baked base (histograms: no block-1/reinforced palette in any preview) → current
  port (preview as body) shows an icon-outline rim vanilla never draws; (c) titan +
  afflict have parts but NO -preview → port renders titan WITHOUT its barrel, afflict
  WITHOUT blades (HIGH).
- [parallel] Discovered W13-A2 landing IN FLIGHT (file grew 1766→1936 during review):
  TurretSoundLoop + T11 chance/edelta fixes + shootSoundVolume + recoils stat +
  DrawParts imports landed; rigs/body-fix (Unit C) pending. Read W13-A2-PROGRESS.md —
  their Unit C direction (body=region+parts, preview=shadow-only) CONFIRMED by my
  independent pixel evidence; their "baked base/diamond" rationale corrected in my
  report. Re-verified all changed sections (updateCooling, bullet() FX, LaserTurret
  cooldown, sound loop wiring, shouldActiveSound overrides) — all Java-correct.
- [verify] Parallax (F6b + orchestrator impulse fix) verified in detail: pull direction
  ✓, distance-scaled force ✓, edelta = efficiency·delta ✓, damageContinuousPierce
  armor-pierced with delta inside ✓, look-at gate exact UnitComp L74-76 form ✓;
  found: impulse magnitude min(dist,limit) nit (LOW), shootCone 8 vs Java 6 (LOW),
  beam at Layer.bullet renders inline in block pass (HIGH — needs queueZDraw +
  renderer flushStaticZ(Layer.bullet)), beam loop sound beamParallax missing (MED).
  Meltdown beam (ContinuousLaserBulletType L44-72 + Drawf.flameFront + laser)
  verified line-by-line 1:1 incl. optimalLifeFract=0 full-width semantics. drawSelect
  dashCircle 1:1. lifeScl 1:1 (ripple 1/9 + minRange 50). Lancer firstShotDelay 40
  charge sequence entirely missing (MED — only vanilla turret with it). ItemTurret
  ammo bar missing from hud.ts block panel (HIGH cross-file).
- [done] FINAL REPORT written: agent-ctx/W13-R1.md — 3 HIGH (H1 preview-as-body w/
  titan/afflict missing parts; H2 parallax beam z; H3 ammo bar), 4 MED (M1 z layering
  — A2 covering; M2 lancer charge; M3 parallax loop sound; M4 DrawParts rigs — A2
  covering), 6 LOW + 8 INFO, each with file:line + Java citation + exact patch where
  actionable, plus a ~40-item CONFIRMED-CORRECT list and a coordination summary
  (A2 / orchestrator / R2). No source edits made (REPORT ONLY). No tsc/lint needed
  (read-only); scratch scripts live in agent-ctx/tmp/w13r1-*.
- [final re-check] turrets.ts reached 2070 lines (A2 mid-Unit-C) — draw() re-verified
  UNCHANGED (still preview-as-body, no rigs in draw) so H1/M1/M4 statements remain
  accurate for the reviewed snapshot; report line citations updated to the final
  snapshot with a drift note. W13-R1 COMPLETE.
