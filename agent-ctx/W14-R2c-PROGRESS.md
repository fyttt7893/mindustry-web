# W14-R2c PROGRESS — Turret DrawParts review (REPORT ONLY, NO EDITS)

Task: Fresh-eyes review of turret drawing/animation system vs Java.
Scope: W13-A2 DrawParts rigs (turrets.ts + drawers.ts, 13 families) + W14-F1 turret patches (turretHeatLayer, flushHeatGlowsBelow, parallax rotateSpeed + targetPosition fixes) + regression hunt (W13-R1 H1 no-barrel composites, H3 ammo bar survived?).
Java ref: /home/z/mindustry-ref/mindustry (v159.7, restored). NO EDITS MADE.

## Milestones

- [t0] PROGRESS file created. Read W13-A2.md + W14-F1.md + briefs.
- [t1] Read turrets.ts in full (3173 L): TurretBuild core, ItemTurret/LiquidTurret/PowerTurret/LaserTurret/Continuous/TractorBeam builds, GlobalVoiceLoop, HaloPart, 13 rigs.
- [t2] Read drawparts.ts in full (805 L) + Java DrawPart/RegionPart/ShapePart/HaloPart/DrawTurret — all draw math 1:1 (incl. ShapePart `params.rotation - 90*sign` precedence quirk, origin-shift correction, CompatFix chain).
- [t3] Read Java Turret.java/BaseTurret/ReloadTurret/ItemTurret/LiquidTurret/PowerTurret/LaserTurret/ContinuousTurret/ContinuousLiquidTurret/TractorBeamTurret/PointDefenseTurret + SoundLoop.java + SoundControl loop sections. Verified updateTile/shoot/bullet/targetPosition/recoil/heat/charge/warmup/save/sense + SoundLoop/GlobalVoiceLoop semantics.
- [t4] Verified all 13 rigs + turret defs against Java Blocks.java L3258-6264 (duo…malign, incl. every HaloPart/ShapePart constant, ammoParts, turretHeatLayer=turret-0.2, malign heatCol2 math, scathe mid heatProgress sin lambda). Also spot-checked salvo/swarmer/ripple/fuse/foreshadow/spectre/wave/tsunami defs.
- [t5] Verified W14-F1 patches in-tree: turretHeatLayer widening ✔ (drawparts L417 + rigs), flushHeatGlowsBelow(Layer.groundUnit) at renderer L661 ✔, flushStaticZ(bullet+0.01) at L684 ✔, parallax edelta turn ✔, parallax targetPosition fix ✔ Java-exact vs TractorBeamTurret.java L116. F3's def-value patches (meltdown hitColor/timescaleDamage L4176, lancer chargeEffect L3807, sublimate L4288/L4295) all landed and consumed correctly.
- [t6] Regression hunt: H1 body=find(name) ✔ survived (L1547); H2 parallax beam queued Layer.bullet ✔ survived; H3 ammo bar ✔ survived (hud.ts L2500-09, Pal.ammo ff8947); W13-R2b-D1 plan-ghost rotation ✔ survived (inputhandler L3813-31).
- [t7] tsc: 0 src errors (agent-ctx/skills only). Found 16 findings: 2 CRITICAL (sublimate never fires; meltdown cooldown frozen), 1 HIGH (turRotation init 0 vs Java 90 + no placeEnded snap), 3 MED, 4 LOW, 6 INFO. Wrote W14-R2c.md.

## DONE — final report at agent-ctx/W14-R2c.md
