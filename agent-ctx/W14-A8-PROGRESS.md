# W14-A8 Progress: Vent FX fog fix

## Milestones
- [ ] M0: Read shared brief
- [ ] M1: Java truth (Renderer.java fog/effect order, Vent.java effect layers)
- [ ] M2: Port audit (renderer.ts, layer.ts, effects.ts, vent emission)
- [ ] M3: Implement fix (fog after effect layer)
- [ ] M4: Check other effects leak through fog
- [ ] M5: Typecheck + final report

## Log
- M0 done: brief read. I own graphics/renderer.ts (fog pass + effect layer order), world/block.ts vent effect sites, layer.ts, entities/effects.ts. No browser.
- M1 done (Java truth from /tmp/mref/Mindustry-c9686eb5 = exact v159.7 checkout; /home/z/mindustry-ref missing):
  * Layer.java (v159.7, big numbers, port layer.ts is 1:1 CORRECT): darkness=80, bullet=100, effect=110,
    flyingUnit=115, overlayUI=120, buildBeam=122, shields=125, weather=130, light=140, playerName=150,
    fogOfWar=155, space=160.
  * Renderer.java draw(): L357 Draw.draw(Layer.darkness, blocks::drawDarkness); L404 overlayUI; L405
    `if(state.rules.fog) Draw.draw(Layer.fogOfWar, fog::drawFog)` — fog covers EVERYTHING <155 incl. effects.
    One globally z-sorted batch (Draw.sort(true)); EffectState=Drawc entity; Effect.render does Draw.z(layer).
  * Fx.java ventSteam: `.layer(Layer.darkness - 1)` = 79 → UNDER darkness overlay (mapArea black-out) AND fog.
    Port effects.ts L2769 setLayer(darkness-1) is 1:1 CORRECT.
  * SteamVent.java L76-81 renderUpdate: Fx.ventSteam.at(x*8-8, y*8-8, Pal.vent) — port blockrenderer L2248 1:1.
  * Port BUG: renderer.ts draws ALL effects in ONE pass AFTER drawDarkness()+drawBullets() (L570→L580 order:
    drawDarkness → bullets → Effect.render) → ventSteam(79) draws ABOVE darkness black-out = "penetrates fog".
    Port has NO fog pass at all (G10) — the black the user sees = darkness mapArea black-out.
- M2 done (port audit):
  * layer.ts constants = 1:1 CORRECT vs v159.7 Layer.java (verified against /tmp/mref source).
  * ventSteam setLayer(darkness-1) CORRECT; blockrenderer vent emission CORRECT (1:1 SteamVent.java).
  * ROOT CAUSE: renderer.ts L570-580 draws ALL effects in ONE pass AFTER drawDarkness()+drawBullets()
    (batch has no z-sort; per-effect layer ignored — known gap W11-D1 #2). ventSteam(79) draws ABOVE
    darkness(80) mapArea black-out (what the user sees as fog). No FogRenderer/FogControl in port at all.
  * Other misordered effects (same root cause): debris(20) dust FX above units/bullets; turret-5(45);
    bullet-2..-0.001(98-99.999) above bullets; overlayUI(120) moveCommand/attackCommand + flyingUnit+5(120)
    unitAssemble UNDER flying units (Java: over); forceShrink(shields 125) under flying/overlays.
  * Weather draws via drawZ(Layer.weather=130) into the final flushZ ✓ (already correct spot).
  * Plan: Effect.renderRange(minZ,maxZ) sub-passes at every Java pass boundary in renderer.draw().
- M3 done (implementation):
  * effects.ts: added `Effect.renderRange(minZ, maxZ)` (half-open layer range, decals fallback
    scoped to the scorch-owning sub-pass); `Effect.render()` now delegates to
    renderRange(-Inf, Inf) — public API unchanged. Header note updated.
  * renderer.ts draw(): replaced the single `Effect.render()` pass with 9 boundary sub-passes
    ([-Inf,32) after blocks.draw, [32,60) before heat-glow flush, [60,80) BEFORE drawDarkness
    = THE vent fix, [80,100) before tractor-beam flush + bullets, [100,115) after bullets,
    [115,120) after flying, [120,122) after overlays, [122,Inf) after flushZ). Frame doc block
    rewritten (5b + FOG OF WAR note: fog belongs after flushZ at z=155, Renderer.java L404-405).
  * Preserved W14-F1's concurrent edits verbatim (flushHeatGlowsBelow(groundUnit) W13-A2 P4,
    flushStaticZ(bullet+0.01) W13-A2 P1 — F1 landed them in renderer.ts DURING this task).
  * tsc: no errors in renderer.ts/effects.ts/layer.ts (only pre-existing agent-ctx + M1's
    in-flight mobileinput.ts errors remain, fluctuating as W14-M1 edits).
- M4 done (other effects audit): all 41 non-default effect layers enumerated; every port effect
  now lands at its Java layer boundary. Explosions/muzzle flashes (110/98-99): Java draws them
  OVER the darkness(80) black-out too — only the fog TEXTURE (fogOfWar 155, not ported, G10)
  covers them; port now matches vanilla darkness behavior 1:1. The sub-pass mechanism covers
  ALL effects automatically when the fog wave lands.
- M5 done: final report written to agent-ctx/W14-A8.md (Java layer table + patches). tsc clean
  for owned files. Task COMPLETE.
