# W14-D4 PROGRESS — fog-of-war gap scope (investigate, NO browser, NO src/ edits)

## Task
Scope the fog-of-war GAP (port has NO fog renderer at all — W14-A8 batch-2 confirmed; user's round-7
item 11 was actually the darkness mapArea black-out). Produce the dispatch-ready port plan.

Ownership: REPORT ONLY. Files: agent-ctx/W14-D4.md. No edits to src/.

## Milestones
- [2025-06-14] Progress file created. Starting Java fog system map (FogRenderer.java).
- [2025-06-14] Java map DONE: FogRenderer.java (2 FBOs, world-size 1px/tile, fog.frag quantize shader,
  Layer 155 draw), FogControl.java (per-team Bits double-buffer + staticData, 25 FPS dynamic thread,
  circle/hline raster, save chunk "static-fog-data"), rules (Rules.java L198-205), Erekir ruleSetter
  (Planets.java L74-84) + CampaignRules.apply L19, UnitType.fogRadius auto (L987-990), BaseTurret.init
  L59, CoreBlock.init L157-158, Radar, Turret L420-422 fogRadius override, consumers mapped (Units
  closestEnemy/bestEnemy, Build.validPlace L252, BlockRenderer wasVisible, MinimapRenderer, UnitType.draw
  L1471, OverlayRenderer, DesktopInput).
- [2025-06-14] THE ONSET verdict: fog ON in vanilla (erekir ruleSetter fog=true + campaignRuleDefaults.fog=true,
  onset preset SectorPresets.java L166-169 sets no rules; CampaignRules.apply forces rules.fog=cr.fog default true).
- [2025-06-14] Port census DONE: rules fields + erekir launch path + CampaignRulesDialog fog checkbox + all
  block/unit fogRadius values + fogOnly BuildVisibility + fog.frag asset + visibleFlags save round-trip ALL EXIST.
  MISSING: FogControl, FogRenderer, inFogTo/isDiscovered, wasVisible setter, unit render gate, minimap fog,
  closestEnemy fog term, Build fog validity, BaseTurret/CoreBlock fogRadius init formulas.
  LIVE BUGS FOUND: (1) wasVisible never set true → all wasVisible-gated FX (drill steam, crafter effects)
  never play on ANY planet today; (2) CoreBlockDef.fogRadius=0 vs Java max(-1, 46ish); (3) BaseTurretBlock
  missing init fogRadius formula.
- [2025-06-14] Render insertion point confirmed: renderer.ts L714-729 tail needs flushZUpTo(155) split;
  fog.frag shipped; ScissorStack.pushWindow is the FBO-space clip; FogBlit = SpriteShader vert + fog.frag.
- [2025-06-14] W14-D4.md written (map + 6-unit dispatch plan G1-G6). DONE.
