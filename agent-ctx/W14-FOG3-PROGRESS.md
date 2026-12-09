# W14-FOG3 PROGRESS — G4 gameplay integration + E2E fog verification

## Task
- Verify FOG1 (game/fogcontrol.ts) + FOG2 (graphics/fogrenderer.ts) landed state vs D4 G1-G6.
- G4: block draw gate (blockrenderer), unit draw skip (unitrenderer), closestEnemy/bestEnemy
  fog term, validPlace fog term, minimap bridge activation (fogDataActive), ConstructBlock gates.
- E2E static trace: rules.fog=true (Erekir launch) → beginRun → fogControl.reset → update loop
  → renderer z=155 → minimap. Ground Zero no-fog path unchanged.

## Ownership
- game/fogcontrol.ts + graphics/fogrenderer.ts (finish/fix)
- graphics/renderer.ts + graphics/blockrenderer.ts (draw gates)
- entities/groups.ts (closestEnemy/bestEnemy fog term)
- input/inputhandler.ts validPlace fog term (sanctioned line)
- world/blocks/buildblock.ts (ConstructBlock gates) if in D4 G4 list

## Milestones
- [x] Brief + D4 + FOG1/FOG2 progress read. FOG2 progress file only documents research —
  verified ACTUAL landed tree state (FogControl data layer + FogRenderer + renderer/saveio/
  minimap seams all in, tsc-clean start assumed).
- [x] **Landed-vs-plan map (G1-G6)**:
  - G1 data layer: DONE (fogcontrol.ts 700 LOC; Bits ext; Building/Unit inFogTo/isDiscovered/
    updateFogVisibility; logic.ts fogControl.update; vars singleton via direct export).
  - G2 block fog data: DONE (F6 B2/B3 + FOG1 Turret/Radar forceUpdate, shield inFogTo→false).
  - G3 render pass: DONE (fogrenderer.ts 675 LOC; renderer.ts L744-770 flushZUpTo(155)+
    drawFog+flushZ+renderRange; FogRenderHooks.handleEvent wired in initGL).
  - G5 minimap: DONE (realBlock wasVisible gate L431-437, unit inFogTo skip L569, fog overlay
    L582-611 via fogRenderer.drawMinimapFogQuad/StaticQuad, no fogDataActive gate needed —
    FOG2 landed direct fogControl integration instead of the installFogData seam).
  - G6 save chunk: DONE (saveio custom-chunk registry + addCustomChunk('static-fog-data')).
  - G4 gameplay: PARTIAL — missing: blockrenderer draw gate (draws all buildings; wasVisible
    set UNCONDITIONALLY = wrong under fog + makes minimap realBlock gate show everything),
    unitrenderer unit skip, groups.ts closestEnemy fog term, inputhandler validPlace fog term,
    ConstructBlock sound/FX gates (constructFinish/deconstructFinish/derelict-repair).
- [x] **Unit A DONE (blockrenderer.ts drawBlocks fog gate)**: Java-exact
  `visible = build===null || !build.inFogTo(pteam)`, skip draw unless
  `visible || wasVisible` (sticky statics keep drawing; never-seen don't);
  visibleFlags/wasVisible now set ONLY when visible (was unconditional — the
  minimap-reveals-everything bug); first-visible hooks markShadowAround +
  minimap.update(tile) (Java L733-744). tsc 0 src errors.
- [x] **Unit B DONE (unitrenderer.ts)**: drawUnit early-return
  `unit.inFogTo(Vars.player.team)` (UnitType.java L1469-1471) + drawUnder
  shadow-pass skip (shadows draw inside the gated UnitType.draw in Java).
  tsc 0.
- [x] **Unit C DONE (entities/groups.ts)**: closestEnemy filter + `e.inFogTo(team)`
  (Units.java L304; covers turrets/AI/homing bullets/mobileinput — all funnel
  through Groups.unit.closestEnemy). NOTE: pre-existing gap NOT touched — the
  `e.team == Team.derelict` term + `team == Team.derelict` early-out are absent
  (groups.ts is runtime-import-free by design; needs a lazy Team reference).
- [x] **Unit D DONE (inputhandler.ts validPlaceIgnoreUnits)**: per-tile
  `(state.rules.staticFog && state.rules.fog && !fogControl.isDiscovered(team,
  wx, wy))` term (Build.java L252) + fogControl import. tsc 0.
- [x] **Unit E DONE (buildblock.ts ConstructBlock gates)**: constructFinish
  placeEffect/sound gated `isVisibleTile(team,…)` (Java BUILDER-team quirk
  L108-111); deconstructFinish gated on PLAYER team (L61-68); derelict-repair
  rotate path placeEffect+rotateBlock+blockRepair sound gated (Build.java
  L110-114). tsc 0.
- [x] **Unit F DONE (blockrenderer.updateShadow + wiring)**: public
  updateShadow(Building) (Java L873-882, null-tile guard) +
  FogRenderHooks.buildingRevealed now calls it + minimap.update
  (BuildingComp L2283-2287 complete). Stale renderer.ts comment fixed. tsc 0.
- [x] **E2E STATIC TRACE VERIFIED** (no browser, per mission):
  - Erekir launch: dialogs-campaign L1331-36 sets rules.fog+staticFog=true →
    startGame stage 1 assigns rules BEFORE load (game.ts L198 — W12-R7 D2
    comment explicitly anticipated fog) → state.reset fires ResetEvent →
    fogControl.stop ✓.
  - WorldLoadEvent (world.endMapLoad, buildings already placed →
    world.builds() has the core): stop → ww/wh → pushStaticBlocks(true)+
    updateStatic+loadedStatic ✓. fogRenderer WorldLoadEvent: lastTeam=null,
    events cleared ✓. minimap reset+updateAll ✓.
  - Tick: logic.ts L120-122 `if (state.rules.fog) fogControl.update()` after
    team stats (Logic.java L525-527) — 1/5 sweep updateFogVisibility, unit
    lastFogPos events → FogRenderHooks.handleEvent → fogRenderer.events,
    25 FPS dynamic flush radius+1, static flush ✓.
  - Frame: renderer.ts L751 flushZUpTo(155) [beams 122/shields 125/weather
    130 UNDER fog] → L757 renderRange(122,155) → L760 drawFog (getDiscovered
    early-out → resize → copyFromCpu on team change → dynamic FBO every frame
    → static events pass → LINEAR → dynamic quad (0.5 alpha floor) + static
    quad (black, half-tile offset quirk) through fog.frag) → L765 flushZ
    [space 160 ABOVE fog] → L770 renderRange(155,∞) ✓.
  - Minimap bridge CONFIRMED end-to-end: no fogDataActive() gate needed
    (FOG2 landed direct fogControl integration, superseding the planned
    installFogData seam); realBlock + unit skip + overlay all activate
    correctly now that wasVisible is maintained Java-exactly (fog sweep +
    gated render set). Core pixel flips air→core on first reveal like Java.
  - Save/load (G6): write shouldWrite → RLE chunk; read order = Java's
    (map region → WorldLoadEvent w/ stale rules → custom chunk → readRules;
    update()'s `!loadedStatic` fallback re-pushes idempotently — Java
    identical, FogControl.java L194-199).
  - Ground Zero path UNCHANGED: rules.fog=false → every gate short-circuits
    (Building/Unit.inFogTo → false, isDiscovered → true [staticFog false],
    isVisibleTile → true, renderer skips drawFog, minimap realBlock → real
    block, no overlay). D4-B1 wasVisible FX fix preserved (first-frame set).
  - AI fog asymmetry verified: malis (isAI) → isVisibleTile returns true →
    sees through fog (Team.isAI: waves/attack/campaign && ≠defaultTeam);
    player turrets can't target fogged malis units (dynamic bits).
  - Lint: clean (run once). tsc: 0 src errors at every unit.

## Remaining work
- **Browser live-verify** (orchestrator/V-series): The Onset launch — fog
  composite over terrain, minimap overlay, enemy bases hidden, building a
  drill beyond discovered area rejected, radar reveal, save/load round-trip.
- Pre-existing gaps NOT in scope (noted for future dispatch):
  - groups.ts closestEnemy lacks Java's `e.team == Team.derelict` filter +
    `team == Team.derelict` early-out (module is runtime-import-free; needs a
    lazy Team handle — e.g. `e.team.id === 0` or a registrant hook).
  - OverlayRenderer edge-of-screen unit indicators (Java L110, `!rules.fog`
    gate) — feature not ported at all (no player name labels either:
    PlayerComp.drawName unported).
  - Java BlockRenderer L805-828 tileExtraCachedView pass + drawStatus
    (wasVisible-gated) — port has no drawStatus pass (no consumer to gate).
  - Schematics preview wasVisible/isDiscovered gates (Schematics.java
    L406/437) — port's dialogs-schematics.ts L613 documents the skip.
  - EnvRenderers erekir space env at fogOfWar+1 — env renderers unported.
  - Optional INFO batch from D4 G4: StatusEffect/MoveEffect/Tank/Legs/Mech
    FX fog gates (unit.ts L925-937 comment) — cosmetic, units are already
    not drawn in fog; only affects FX spawned by fogged units.
