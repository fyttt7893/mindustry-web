# W15-R1 progress (fresh-eyes review of W14-landed code) — REPORT ONLY

## Scope
1. launchanim.ts + logic.ts Trigger.newGame gate (post-W15-F1 current state)
2. Fog of war: fogcontrol.ts, fogrenderer.ts, minimap overlay, saveio chunk
3. font.ts GlyphLayout engine (FROZEN; verbatim check + R7-01)
4. Block icon chain: block.ts icon()/uiIcon() + drawf.planRegion
5. W14-F6: blockrenderer wasVisible gates, ConsumePowerCondition, turret fixes

## Log
- [t0] Read briefs. [t1] launchanim.ts fully diffed vs Java (CoreBlock/Control/
  Renderer/PlanetDialog) + renderer.ts cutscene state + logic.ts gate. Gates OK;
  1 MED (loadfrag.toFront), several INFO.
- [t2] fogcontrol.ts (706 LOC) diffed vs FogControl.java — verbatim incl. RLE save
  chunk + circle/hline; io.ts b() reads unsigned (uint8) ✓; chunk ordering same as
  Java (custom chunks read after readMap/WorldLoadEvent, read replaces FogData —
  Java-identical). fogrenderer.ts vs FogRenderer.java + arc Draw.fbo L297-309 ✓
  (half-tile quirk + R7-02 v/v2 swap). minimap overlay vs MinimapRenderer L203-237 ✓.
  renderer Layer.fogOfWar(155) order ✓. blockrenderer gates vs BlockRenderer.java
  L717-752 ✓. 2 LOW GC findings (flaggedFogBuildines per-frame array; savedProj).
- [t3] font.ts GlyphLayout main loop/wrap/wrapSplit/adjustLastGlyph/parseColorMarkup/
  getGlyphsFor/getWrapIndex diffed vs GlyphLayout.java + Font.java L866-917 —
  verbatim; R7-01 (lastGlyph=null restart, Java L232/L250) CONFIRMED at font.ts
  L1365+L1386. Documented deviations only (no truncate/kerning/missingGlyph/pooling).
- [t4] block.ts icon()/uiIcon() chain vs UnlockableContent.java L106-119 ✓ (lazy
  memo + atlas-null guard); drawf.planRegion = Block.getPlanRegion L881-883 ✓.
  ConsumePowerCondition verbatim; repairPoint wired (blocks-def.ts L2734); power
  graph consumes requestedPower ✓. Turrets: rotation 90 + placeEnded snap + Building
  rotation sync + meltdown LaserTurret updateTile cooldown + sublimate 9 overrides —
  all verbatim vs Java. 1 LOW (generic updateCooling efficiency-scaling hybrid).
- [t5] tsc: 1 src/ error — widgets.ts:3158 TS2345 (W15-M1 OS-keyboard bridge) — HIGH,
  patch in report. Everything else agent-ctx/skills noise.
- [t6] Wrote final deliverable agent-ctx/W15-R1.md. DONE. Zero src/ edits.
