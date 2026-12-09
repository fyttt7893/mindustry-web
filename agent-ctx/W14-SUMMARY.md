# W14 Wave — Summary (round-7 feedback, 5 batches, 47 subagent sessions + orchestrator)

Scale: 18 + 12 + 10 + 7 + 4 subagent dispatches (several resumed/re-split after context-limit deaths) + orchestrator patches + orchestrator live browser E2E.

## Round-7 items → status (live-verified unless noted)
1. **Core launch/landing animation** — LANDED (W14-A3 + A3b: launchanim.ts wired; white fade, prebuildBase default-team fly-in, landing cutscene, music/announce fidelity; 8 defects fixed by A3b; R5 re-verified math). Live-visual capture inconclusive (loading banner covered the moment) — statically traced end-to-end.
2. **"1x" overlap** — FIXED (W14-A2d: layoutInto run.x advance bug — glyphs after markup color-change shifted right by prev-run ink width; harness Δ=0 on 6 cases; A2e's rewrite kept it). Live: no overlaps on stat pages.
3. **Fonts "not packaged"/different** — fonts were always shipped; the delta was raster fidelity. W14-A1 hardened the raster to PROVABLY bit-exact FreeType-equivalent integer math (+expandBorder packer ring, blendAlpha arc-exact). R1's full audit found the real leftovers (below).
4. **Erekir tutorial message icons upside-down + inline offsets** — FIXED (W14-A4: world-space labels drawn y-down inside the y-up world pass → 180° flip; new Font.drawWorld/drawLayoutWorld arc-exact + 4 call sites; R1-M5 ascent sign + R1-M4 yoffset bake fixed by F2). LIVE-VERIFIED: Onset tutorial markers upright and readable.
5. **Esc menu incomplete** — FIXED (W14-A5: campaign @objective/@abandon row with Java padTop(-60) geometry + abandonSectorConfirm verbatim + FullTextDialog; A6-era Research/PlanetMap already there). LIVE-VERIFIED: all 8 buttons present.
6. **CJK line-breaking** — root-caused + FIXED (R1: ALL wrapped text went through a simplified word-splitter in widgets.ts, NOT the GlyphLayout engine; A2e: full verbatim GlyphLayout.java/Font.java getWrapIndex port — vanilla breaks CJK anywhere via the i−1 fallback; 3 harnesses + A2d harness re-run 34/34; 4 extra markup bugs fixed). Static-verified (harnesses used real zh strings).
7. **Core Database 1:1** — AUDITED + FIXED (R3: 2 HIGH/16 MED/13 LOW catalog; A6/A6b/A6c applied P1-P14 + F3 P7/P12c + 15 missing stat classes + svTiles; R6 fresh-eyes confirmed). LIVE-VERIFIED: tabs/categories/filters match vanilla; locked content gating works.
8. **Search placeholder "搜索" drifts up** — FIXED (A2f diagnosis: message drawn WITHOUT this.y — rendered at absolute screen top; orchestrator applied this.y + messageFont; A2g added Java's 5 secondary deltas: 0.7-gray fallback alpha, markup-off draws, halign+truncate "…", visibleText substring, getTextY int snap). LIVE-VERIFIED: placeholder centered.
9. **Laser/beam node no placement preview** — FIXED (A7c root cause: Block.icon() had NO atlas fallback — every block lacking a `-full` region (beam node, power nodes, walls, junction…) drew NO ghost; A7d: Java loadIcon chain ported lazy-memoized + drawf.planRegion + wired). LIVE-VERIFIED: beam node ghost + dashed link lines render.
10. **"Thorough font review"** — DONE (W14-R1 exhaustive: 24 defects — CRITICAL wrapText bypass, markup palette invention, M4/M5; all fixed this wave by A2d/A2e/A2f/F2; verified-correct list recorded so future waves stop re-auditing).
11. **Vent FX through fog** — FIXED (A8: vent steam layer=79 drew AFTER the darkness overlay; replaced single effect pass with 9 Java-order boundary sub-passes via Effect.renderRange; R7 verified all 41 non-default layers). THEN the real gap surfaced: fog-of-war itself was NEVER IMPLEMENTED → built it (below).
12. **ore-xxx in drill detail** — FIXED (R3-01: contentName() recomputed block.<name>.name bypassing OreBlock.localizedName; one-line fix by A6b/A6c). LIVE-VERIFIED: proper item names + icons.
13. **Mobile support** — LANDED (M1: 3-way device detect ?device= param + UA/pointer, MobileInput port 1607 LOC — GestureDetector, tap-move/drag-pan/pinch/long-press line/command-rect/tap-dispatch/autoPan/minimal placement UI; M2b: full mobile UI wiring — Scl density scaling, mobile HUD/build bar/MenuFragment.buildMobile/research touch-usable/settings mobile layout; F2: R4-R1 BLOCKER input.ts stuck-mouseLeft fixed + 4 Vars.mobile frozen copies → runtime reads; F5: 6 wiring patches + Scl-scaled zoom clamps; R4: 22-item gap list → W15-M0..M5 follow-up plan). Browser touch-emulation verify deferred to next wave.
14. **GitHub publish** — DONE by orchestrator: public repo github.com/fyttt7893/mindustry-web (clean tree, no internal files), CI workflow (bun install → prisma generate → lint → tsc; first run failed on missing prisma client — fixed + repushed), README + GAME_ARCHITECTURE.md included.

## NEW SUBSYSTEM LANDED: FOG OF WAR (the "war fog" behind item 11)
D4 scoped it (Onset DOES use fog in vanilla — Planets.java L74-84; the port set rules.fog=true with ZERO consumers — whole map revealed). FOG1 (data: FogControl verbatim, per-team Bits double-buffer, 25FPS dynamic, circle/hline raster, logic tick + G2 block fog data) + FOG2 (render: 2 FBOs @1px/tile, fog.frag verbatim, Layer 155 pass, minimap overlay, saveio "static-fog-data" RLE chunk) + FOG3 (G4: blockrenderer draw gates with sticky wasVisible, unit draw skip, closestEnemy fog term, validPlace gate) + R7-02 N-S mirror fix (orchestrator-applied). LIVE-VERIFIED: fog renders, reveal centered on core, not mirrored.

## Other game-critical fixes found by reviews and applied
- R2b-B1: campaign DEAD-END (hasBase hardcoded false → next sector never selectable; F4's 3-part patch + isLocked/unlocked completions — full campaign loop now traces)
- R2c-T1: sublimate NEVER FIRED (9 missing ContinuousLiquidTurret overrides — F4)
- R2c-T2: meltdown cooldown mathematically frozen (updateCooling no-op — F4)
- R2c-T3: turrets faced wrong way (rotation 90 + placed snap — F4)
- D4-B1: wasVisible never set → drill steam/crafter FX dead on EVERY planet (F6)
- F6: ConsumePowerCondition feature (repair turrets were free), sublimate liquid drain + wave/tsunami double-drain fix
- F4/F3/F7: malign spread, erekir plan-ghost prefix, Separator Java-verbatim, ItemBridge arrow, placeOverlapRange/targetGround placement rules, R6-01 adjacency, global.properties (33 sector credits), ability-name minify registry
- R7-01: lastGlyph-null wrap restart (GlyphLayout.java L250)

## Live E2E (orchestrator browser session, agent-ctx/W14-ORCH-01..24)
Menu clean (avg brightness matches vanilla ref; the near-black first shot was a Fast-Refresh artifact — known dev-only pitfall) → Database tabs/placeholder/drill-detail → campaign first-run → Erekir launch → Onset live (fog, upright tutorial markers, pause menu complete, beam node ghost+dashes). All green.

## Known remaining (W15 candidates)
- Mobile: R4's W15-M0..M5 (OS-keyboard bridge, scene act mobile branch, Planet/Database/Join mobile variants, double-tap ping, Fonts raster ×Scl) + touch-emulation E2E
- Landing cutscene live-visual capture (static-verified only)
- R2c/R5/R6/R7 INFO-level leftovers; F7's ui.ts markupEnabled pair-patch; R1-L10 applyEllipsis
- Fog: dynamic-pass white-color assumption browser check (R7), derelict filter in groups.ts, unit indicators/player names over fog
- W12 carried: C5 sector ring (Sector model + Perlin), C6-under flushZUpTo consumers, Universe day/night, PlanConfigDialog, font_jp (ja locale)
- 4 blocks with no atlas region at any chain step (spirit-fabricator, graphene-press, reinforced-junction, reinforced-duct-router) — atlas-extraction gap
