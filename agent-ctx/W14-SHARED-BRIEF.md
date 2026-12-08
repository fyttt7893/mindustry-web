# W14 Wave Shared Brief (round-7 user feedback) — READ FIRST

## Project state
- Mindustry v159.7 1:1 browser port. Next.js 16 + React 19, ALL game code client-side under `src/game/**` (arc/ = engine, mindustry/ = game). Only user-visible route: `/` (src/app/page.tsx). ~145k LOC.
- W8–W13 landed (read `agent-ctx/W13-SUMMARY.md` + `W12-SUMMARY.md` for detail): fonts/bundle/cursors/minimap/tech-tree elbows (L-shaped, live-verified)/3D planets/Ground Zero winter map 1:1/tutorial engine (15 mlog + 17 objectives, live-verified)/world processors + logic editor/BuildBlock construction/water shaders/break-preview/cursor state machine/research pool (W13-A1)/turret DrawParts rigs (W13-A2)/production quick wins (W13-F1)/campaign pause Research+PlanetMap buttons.
- Java reference: `/home/z/mindustry-ref/mindustry` (v159.7) + `/home/z/mindustry-ref/arc` (EXACT commit 208a754044).
- Dev server IS RUNNING on port 3000 (do NOT restart it, do NOT run `bun run build`). Reload-only.

## Round-7 user complaints (this wave's priority — 14 items)
1. **Core launch/landing animation MISSING.** When a sector is won the core must LAUNCH (Java: `Control.java` win/launch sequence, `Fx.launch`, announce); when entering an Erekir sector the core LANDS (rg "land" in Control.java/SectorInfo/Universe — landing cutscene with core dropping + thrust FX). Port has neither. → W14-A3.
2. **"1x" text: the "1" and "x" overlap.** Stat tables show e.g. turret damage multipliers "1x". Suspects: (a) `ui/format.ts` StatValues merges value+"x" into ONE string while Java adds SEPARATE table cells (see comment at L525/L562); (b) glyph advance-width bug for last char; (c) cell padding zero. Find every "x"-suffix stat value path and compare with Java StatValues.java. → W14-A2 (fix) + W14-R3 (review).
3. **"有些字体没有打包？字体渲染和原游戏有点不一样"** — fonts ARE packaged (`public/assets/fonts/`: font.woff, font_jp.woff, monospace.woff, icon.ttf, logic.ttf, tech.ttf). The delta is RENDERING: our canvas raster (font.ts measureText/strokeText) vs Java FreeTypeFontGenerator (gamma, shadowOffset, borderWidth, hinting). W12-R1 built FreeType ground-truth PNGs (`agent-ctx/W12-R1-ft-*.png`, PIL-rendered) and proposed a calibrated-gamma ladder — NEVER EXECUTED. → W14-A1 (execute it).
4. **Erekir tutorial messages (含图标) render icons UPSIDE-DOWN + inline text vertical offsets.** The Onset tutorial toasts/messages with inline `[beryllium]`-style icons. W12-R1 fixed `icons.ts registerContentIcons` y-flip for SOME paths; the message-text icon injection path (dialogs-messages.ts markup → icon glyph region) still flips Y and/or baseline. Compare with Java: message icons are Font glyphs (same baseline as text, no flip). → W14-A4.
5. **Esc menu incomplete.** `ui/dialogs.ts` L1955+ PausedDialogImpl. Java PausedDialog.java (desktop + campaign variants): Research/Planet Map (landed W13), Statistics?/Info?, Save/Load/Import, Restart, Quit, plus campaign `@objective`/`@abandon` buttons (W13-R2b D2 — NOT yet applied). Diff EVERY button + order + styling vs Java. → W14-A5.
6. **CJK inline line-breaking differs.** Determine vanilla behavior FIRST: Arc `Font.java`/`GlyphLayout` at commit 208a754 — `isBreakChar`/break-anywhere logic for CJK. Is CJK-anywhere-break a vanilla feature, a vanilla bug, or our regression? Then match vanilla EXACTLY (even if buggy). → W14-A2 + W14-D2 ground truth.
7. **Core Database vs original UI must be 1:1.** Database dialog is `ui/dialogs-info.ts` (comment header cites DatabaseDialog.java; `visibleInDatabase` ~L2247). Audit: tab set (Blocks/Items/Liquids/Units/Planets…), grid layout, cards, detail pane, unlock filtering, search. → W14-A6 (fix) + W14-R3 (review).
8. **Database search-box placeholder "搜索" drifts UP.** TextField hint/message rendering: vertical centering wrong. Java TextField.java draws message at cell center via addGetX/alignment. → W14-A2 (shared with widgets) — coordinate: A2 owns widgets.ts TextField message; A6 must NOT edit it.
9. **Laser node (beam node) shows NO preview while placing** (may be hidden under cursor sprite). W12-A3c landed drawPotentialLinks/drawPowerBlockPlace pipeline; beam node ghost may be missing/underdrawn. LIVE verify then fix. → W14-A7 (browser).
10. **"对字体渲染进行彻头彻尾的审查，每次都出问题"** — user demands an EXHAUSTIVE font/text audit. → W14-R1 (report-only, whole subsystem: font.ts, pixmap.ts, glyph cache, markup, caches, unicode fallback, Fonts.java param diff) feeding W14-A1.
11. **Vent FX penetrate fog of war.** Erekir steam-vent particles/effects visible through fog. Java: effects draw BELOW the fog layer (Layer.fog renders after world+effects; fog covers them). Our renderer likely draws fog before effects or effects above fog. → W14-A8.
12. **Mechanical drill detail page shows "ore-xxx"** (e.g. copper shows as ore-copper). Drill stats `Stat.drillTier` path emits the ORE BLOCK localization key/emoji-name instead of the localized ITEM name (Java: `StatValues.content` on the mineable ITEMS, localized via item.localizedName). → W14-A6.
13. **Mobile device support missing.** Port + wire: (a) UA auto-detection (coarse pointer / touch), (b) URL query param `?device=mobile|desktop` to FORCE mode (wins over UA), (c) mobile input scheme (Java `MobileInput.java`: tap-to-move, drag pan, pinch zoom, placement tap-flow, unit command gestures) and (d) mobile UI (build bar layout, bigger touch targets, mobile block config). `src/game/mindustry/core/vars.ts` L258 already has `mobile: detectMobile()`. → W14-M1 (input + detection + URL param) + W14-M2 (UI adaptation; static in batch 1) + W14-R4 (readiness audit).
14. **GitHub publish** — handled by ORCHESTRATOR directly (public repo + workflow + push). Agents: IGNORE, but do NOT commit/push anything yourselves.

Plus the standing "大量问题": reviews of everything not yet reviewed + last-round regressions (R2/R3/R4).

## Carried from W13/W12 (do not lose)
- **W13-A2b report patches P1–P4 NOT YET APPLIED**: renderer `flushStaticZ(Layer.bullet+0.01)` for parallax beam layering; blocks-def AmmoData keys (hitColor/timescaleDamage/chargeEffect); drawparts turretHeatLayer widening; part-heat flush split. → W14-F1 (read `agent-ctx/W13-A2.md`).
- **W13-F1 report patch P1**: ItemBridge lastPlaced arrow + Separator RNG/craftEffect findings. → W14-F1.
- **W13-R1 leftovers M4** DrawParts param audit (LOW/INFO). → W14-F1 (apply safe ones, list rest).
- **W13-V1/V1b Erekir live verification FAILED twice** (browser agents died): power-node lasers + plasma-bore dashes + lancer charge + titan/afflict barrels + parallax beam. FIRST browser priority. → W14-V1.
- **W13-D1/D1b text-fidelity browser diff failed twice** (brief: final text-fidelity side-by-side vs vanilla refs; W12-D3.md spec + `agent-ctx/evidence-orig-menu.png` RELATIVE-GEOMETRY-ONLY warning). → W14-D1.
- W12 carried: C5 getDarkness sector ring (needs Sector model + Perlin port), C6-under renderer flushZUpTo, Universe day/night, PlanConfigDialog, font_jp usage audit. → W14-D2 documents; fixes next batch.

## Ground rules (unchanged from W12, enforced)
- TypeScript strict. `cd /home/z/my-project && bunx tsc --noEmit 2>&1 | head -30` after each coherent unit (ignore pre-existing agent-ctx/*.ts errors). `bun run lint` AT MOST ONCE per agent.
- NO test files. NO new npm packages. Do NOT restart the dev server, do NOT `bun run build`.
- Stay inside your ownership matrix. Cross-file one-liners outside ownership: write the EXACT patch in your report — do NOT edit.
- 1:1 standard: cite Java as `// Java: <File>.java L<line>`. Port math VERBATIM (same constants, same order) — do not "improve". When vanilla has a quirk (e.g. CJK wrapping), REPLICATE the quirk.
- Do not reformat or reorder unrelated code. Do not undo landed fixes (see W13-SUMMARY + brief history).

## Progress-record protocol (user-mandated)
1. FIRST ACTION: create `/home/z/my-project/agent-ctx/W14-<ID>-PROGRESS.md` with task summary + ownership. Append a dated milestone after EVERY coherent unit.
2. If too large: finish the current coherent sub-slice, typecheck, write `## Remaining work` precise enough for a successor to resume WITHOUT re-reading everything. Follow-ups WILL be dispatched.
3. Final deliverable: `/home/z/my-project/agent-ctx/W14-<ID>.md`, max ~60 lines: `## What changed` (files + LOC), `## Java citations`, `## Self-check` (tsc/lint + reasoning), `## Remaining` (+ cross-file patches for orchestrator).

## Browser policy (4GB box — hard limit ~2 concurrent browsers)
- ONLY agents marked BROWSER may use agent-browser: **V1 first, D1 second**. A7 is browser-LOW (short session at the END, after static work; if wedged → static-verify + report).
- Keep sessions SHORT; quit when done. If a page wedges, wait 30s, retry once, then fall back to static verification + note it. NEVER for-in loop over `__game` (it wedges the page).
- M2: NO browser in batch 1 (static + headless reasoning only; browser verification comes in batch 2).

## Ownership matrix (batch 1)
| Agent | Track | Browser | Owns |
|---|---|---|---|
| W14-A1 font-raster | fix (opus) | no | `arc/graphics/font.ts` (glyph raster/gamma/outline/shadow sections), `pixmap.ts` raster math |
| W14-A2 text-layout | fix | no | `font.ts` LAYOUT sections only (GlyphLayout/wrap/advance/caches), `ui/widgets.ts` TextField message, `ui/format.ts` StatValues cells |
| W14-A3 launch-anim | fix | no | `game/logic.ts` (win/launch), `game/control`-equivalent sections, renderer cutscene wiring, effects hooks (report patches for inputhandler camera) |
| W14-A4 msg-icons | fix | no | `ui/dialogs-messages.ts`, `ui/icons.ts` message-markup injection paths |
| W14-A5 pause-menu | fix | no | `ui/dialogs.ts` PausedDialogImpl section ONLY |
| W14-A6 database | fix | no | `ui/dialogs-info.ts` (DatabaseDialog + detail panes), drill `Stat.drillTier` emit sites (production.ts stats sections); widgets/format via report patches ONLY |
| W14-A7 beamnode-preview | fix | browser-low | `world/blocks/powerblocks.ts` BeamNode sections, `graphics/drawf.ts` preview helpers |
| W14-A8 vent-fog | fix | no | `graphics/renderer.ts` fog pass + effect layer order, `world/block.ts` vent effect sites |
| W14-F1 w13-patches | fix | no | `graphics/renderer.ts` (flushStaticZ), `content/blocks-def.ts` (AmmoData keys), `world/blocks/drawers.ts`/turrets heat layers, `production.ts` Separator/ItemBridge |
| W14-M1 mobile-input | fix (opus) | no | NEW `input/mobileinput.ts`, `core/vars.ts` detectMobile + URL param, `input/inputhandler.ts` mobile branch points ONLY (report patches for the rest) |
| W14-M2 mobile-ui | fix | no (batch 1) | `ui/hud.ts` mobile build-bar sections, `ui/dialogs.ts` mobile sizing hooks, `ui/styles.ts` mobile styles — ALL behind the mobile flag, desktop output must be pixel-identical |
| W14-R1 font-audit | review (opus) | no | REPORT ONLY — whole text subsystem |
| W14-R2 w13-review | review | no | REPORT ONLY — W13-landed code fresh-eyes |
| W14-R3 database-review | review | no | REPORT ONLY — database/content-info/stats subsystem |
| W14-R4 mobile-readiness | review | no | REPORT ONLY — desktop-bias audit + mobile port plan validation |
| W14-D1 evidence | investigate | YES (2nd) | browser screenshots/UI dumps for round-7 items |
| W14-D2 ground-truth | investigate | no | Java excerpts + expected-behavior doc for every round-7 item |
| W14-V1 erekir-verify | verify | YES (1st) | Erekir live verification (W13 carryover) |

## Known pitfalls from previous waves
- Fast Refresh mid-game can black-screen (dev-only; reload page to recover).
- Do not regress: font glyph integer rounding, pointer-0 mouse pinning, BranchTreeLayout, env-binding lazy getters (TDZ boot crash), tech-tree elbow `(x1,y1)→(x2,y1)→(x2,y2)`, lexecutor round-trip, water-shader EffectBuffer, cursor state machine, research pool banks.
- `dialogs-info.ts` is >2200 lines — read sections, not the whole file at once.
- Bundle files: `public/assets/bundles/bundle*.properties` — zh_CN is `bundle_zh_CN.properties`.
- Dev server OOM'd in W11 from parallel browsers — respect the browser policy.

## Useful commands
- Typecheck: `cd /home/z/my-project && bunx tsc --noEmit 2>&1 | head -30`
- Find Java: `rg -n "pattern" /home/z/mindustry-ref/mindustry/core/src/mindustry` or `/home/z/mindustry-ref/arc/arc-core/src/arc`
- Game entry: src/app/page.tsx → src/game/boot/launcher.ts; global `__game`; scene tree via `__game.scene.root` (getText() + parent chain).
- Vanilla ref screenshots: `agent-ctx/evidence-orig-*.png`, `agent-ctx/W8-E2-refs/`, W12-D3.md spec, W12-R1-ft-*.png FreeType ground truth.
- agent-browser CLI: `agent-browser` skill (navigate/screenshot/eval/console/mouse). Screenshots to `agent-ctx/W14-*.png`.
- Live page: http://localhost:3000 (server already running).

---

## BATCH 2 addendum (batch-1 outcome — 9 landed, 9 re-dispatched)

### LANDED (do not undo)
- **W14-A1** font raster: W12-A1e's gamma (2.45) was already live; hardened to Java-bit-exact integer math (blendAlpha arc-exact, blendPx full Pixmap.blend, sequential Java-order compositing, expandBorder ring into packer padding, space glyph width=xadvance). Pipeline now PROVABLY bit-identical to FreeTypeFontGenerator given coverage. Advances verified exact ('1'=4px,'x'=13px). Report: W14-A1.md (+markup-tint mulRGB report patch for F2).
- **W14-A4** msg icons: ROOT CAUSE = world-space labels (Onset tutorial markers, drill/bore/pump place text, construction counts) drawn with y-DOWN quads inside the y-UP world pass → 180° flip. Added Font.drawWorld/drawLayoutWorld (arc-exact y-up emit) + fixed 4 call sites (mapobjectives L158, production L671, buildblock L733). Report: W14-A4.md.
- **W14-A5** pause menu: campaign @objective/@abandon row added (Java-exact padTop(-60) geometry, abandonSectorConfirm verbatim PlanetDialog L1149-1171), NEW dialogs-fulltext.ts. Report patches for F2: research.ts GameOverEvent bank removal + ui.ts fullText registration. NOTE: A5 RESTORED /home/z/mindustry-ref/mindustry (full v159.7 core tree).
- **W14-A8** vent fog: the "fog" leak was actually the DARKNESS mapArea black-out (Layer.darkness=80) — vent steam Fx layer=79 drew after it. Replaced single effect pass with 9 Java-order boundary sub-passes via Effect.renderRange(minZ,maxZ). Fog itself STILL UNIMPLEMENTED (G10 gap, separate wave). Report: W14-A8.md.
- **W14-F1** W13 patches: ALL applied (flushStaticZ(bullet+0.01), AmmoData keys, turretHeatLayer, flushHeatGlowsBelow, ItemBridge drawPlace+arrow, Separator seeded RNG, parallax rotateSpeed fix + targetPosition world-origin bug fix). Report: W14-F1.md (+blocks.ts cross-file patches for F3).
- **W14-M1** mobile input: vars.ts 3-way detect (?device= param wins), NEW mobileinput.ts 1607 LOC (GestureDetector arc port + MobileInput: tap-move/drag-pan/pinch/long-press line/command rect/tap dispatch/autoPan/minimal placement UI), inputhandler mobile branch. Report: W14-M1.md (remaining: possession double-tap, queue-command, keyboard axes, payload gestures).
- **W14-R1** font audit (REPORT): 24 defects. CRITICAL: widgets.ts wrapText L48-66 is a simplified word-splitter used for ALL wrapped UI text — NOT the GlyphLayout port (can't break CJK/mid-word; vanilla breaks anywhere via Font.getWrapIndex Font.java L907-917). HIGH: markup palette invented (~70 Pal colors + [gray] override; vanilla registers only 5 colors UI.java L104-110, [gray]=arc 0x7f7f7f). MED: M4 scaled-yoffset bake, M5 drawWorld −ascent sign (≤1px). zh_CN uses font.woff (20932 CJK glyphs — port 1:1); font_jp NOT implemented (ja-only). "1x" merged string is Java-identical → overlap is a RENDERING/measurement bug (NOT cell structure). Report: W14-R1.md.
- **W14-R3** database audit (REPORT): 2 HIGH + 16 MED + 13 LOW. R3-01 (ore-xxx): contentName() (dialogs-info.ts L108-112) recomputes block.<name>.name bypassing the correct OreBlock.localizedName override — vanilla has NO block.ore-*.name keys; fix = `return c.localizedName`. "1x" verdict: port cells Java-identical → not dialogs-info. 11 block classes missing stat branches entirely. DB menu unlock gating stale. Patches P1–P14 ready in W14-R3.md (P1–P6/P8–P11/P13/P14 → A6b; P7/P12 + missing-class branches → F3).
- **W14-R4** mobile audit (REPORT): 22 missed plan items + 5 risks. R4-R1 BLOCKER (exists today): arc/input/input.ts L731-744 touch pointerdown injects mouseLeft key state but release only runs for pointer===0 → STUCK mouseLeft after first tap (permanent shooting). R4-R4: Vars.mobile frozen at module-init in 4 hardcoded copies (env-binding @clientMobile, mapobjectives locales, editor, mods) need runtime reads. W15-M0..M5 dispatch-ready task list in W14-R4.md.
- **Orchestrator**: fixed M2's 3 leftover type errors (mobileui.ts visible→setVisible); dev server restarted (it OOM'd mid-wave); GitHub publish DONE (repo fyttt7893/mindustry-web, clean tree + CI workflow, pushed).

### FAILED batch-1 agents (re-dispatched now: A2b, A3b, A6b, A7b, M2b, R2b, R2c, D1b, V1b, D2b + new F2/F3)
- A2 died at start. A3 died at max-turns AFTER landing launchanim.ts (wired into logic.ts L57, tsc-clean — read W14-A3-PROGRESS.md for remaining). A6 died before edits (R3's patches now define its scope). A7 died at start. M2 died after landing mobileui.ts + hud/styles edits (visible-errors fixed by orchestrator; read W14-M2-PROGRESS.md). R2 died at start. D1/D2/V1 died (browser/size).

### Batch-2 ownership
| Agent | Track | Browser | Owns |
|---|---|---|---|
| W14-A2b text-layout | fix | no | widgets.ts wrapText→GlyphLayout reroute + markup palette + "1x" rendering bug + TextField message drift |
| W14-A3b launch finish | fix (resume) | no | launchanim.ts, logic.ts win/landing wiring, renderer cutscene |
| W14-A6b database | fix | no | dialogs-info.ts (R3 P1–P6/P8–P11/P13/P14) |
| W14-A7b beamnode | fix | short (after V1b) | powerblocks.ts BeamNode, drawf.ts preview |
| W14-M2b mobile-ui finish | fix (resume) | no | mobileui.ts, hud/styles mobile sections (R4 M2b–M2e list) |
| W14-F2 patch-apply-1 | fix | no | input.ts touch blocker (R4-R1), ui.ts+research.ts (A5), font.ts draw-section (A1 markup-tint + R1 M4/M5), vars runtime reads (R4-R4) |
| W14-F3 patch-apply-2 | fix | no | blocks-def/blocks.ts (F1 cross-file), blockrenderer (A8), dialogs-info P7/P12 + stat-class branches (R3) |
| W14-R2b review-research | review | no | REPORT: W13-A1 research pool + W13-F1 production quick wins |
| W14-R2c review-turrets | review | no | REPORT: W13-A2 turret DrawParts rigs + W14-F1's turret patches |
| W14-D1b evidence-menu | investigate | YES #1 | browser: database tabs/search/drill/pause/1x + font crops |
| W14-V1b erekir-verify | verify | YES #2 | browser: power lasers, bore dashes, beam-node preview, tutorial labels upright, vent-under-darkness |
| W14-D2b bundle-sweep | investigate | no | raw-key leaks (R3's 9 out-of-scope), zh_CN bundle completeness vs vanilla |

Batch-2 coordination: font.ts is FREE now (A1/A4 done) — A2b owns layout sections, F2 owns draw-section patches (A1 markup-tint, R1 M4/M5). dialogs-info.ts: A6b owns P1-P6/P8-P11/P13/P14, F3 owns P7/P12 — different sections, both surgical. input.ts: F2 owns the touch fix; M2b must NOT touch it. hud.ts mobile sections: M2b only. Browser: D1b + V1b only (2 concurrent max), A7b brief browser AFTER V1b finishes.

---

## BATCH 3 addendum (batch-2 outcome)

### LANDED
- **W14-A3b** launch/landing COMPLETE: 8 defects fixed (white fade not black, prebuildBase default-team-only, dropped invented thrusterOffset, sorted resource announce, land-music conflict, endLaunch guard, Java UI.announce, Ready-stage music skip). Full static trace: win-fires-no-GameOverEvent confirmed, W13-R2b D3 chain intact. Report patches P1/P2 for F5.
- **W14-M2b** mobile UI COMPLETE: mobileui.ts now WIRED (was dead code) — applyMobileScl (arc Scl.java formula, no font-raster changes), hud mobile branches (banner/bossbar/minimap/buttons/inputTable/chat), MenuFragment.buildMobile, research touch-usable (M2d), settings mobile layout, dialog confirm width. 6 report patches for F5 (mobileinput buildUI flag, Scl early set, renderer targetscale, tooltip offset, minimap bounds, detectMobile keyboard pref).
- **W14-F2** patches set 1 COMPLETE: input.ts touch blocker FIXED (pointer-0-only injection), 4 Vars.mobile frozen copies → runtime reads, A5's research GameOverEvent + ui.fullText, A1 markup tint (full-channel mul), R1 M4 (yoffset scale-independence) + M5 (drawWorld ascent). A8 debris patch verified-ready (F5 applies).
- **W14-F3** patches set 2 COMPLETE: F1 def patches (lancer chargeEffect MultiEffect, meltdown hitColor/timescaleDamage, sublimate timescaleDamage/hitColor), Separator shouldConsume+updateTile Java-verbatim+canDump, R3 P7 (allLiquids boosters) + P12c (BeamDrill 2.5x), ALL 15 missing stat classes ported (~30 blocks), R3-23 svTiles in-game attribute lists. R3-45a proven FALSE (blast-drill 3.24x is vanilla — do NOT "fix"). New finding: repair turrets have no power gating (consumePowerCond gap).
- **W14-R2b** review REPORT: pool math ≡ Java line-by-line; 1 HIGH R2b-B1 (campaign dead-ends: CampaignSector.hasBase() hardcoded false L305 + static canSelect presets — sector-base flags have no planet-dialog consumer; Control.playSector L442-444 quiet-unlock unported; blocks the WHOLE campaign loop), 1 MED B2 (campaign loss never sets wavesLasted/won → "Wave: 0"), B3 LOW + 4 INFO.
- **W14-R2c** turret review REPORT: T1 CRITICAL (sublimate NEVER FIRES — ContinuousLiquidTurretBuild missing 9 Java overrides L64-143; peekAmmo null), T2 HIGH (meltdown cooldown mathematically frozen — missing updateCooling no-op LaserTurret.java L47-50), T3 HIGH (turret initial rotation 0 vs Java 90 + missing placeEnded snap), T4-T6 MED (sublimate heatColor fa2859→ab3400 block-level, malign ShootSummon delay:20 is spread not delay, erekir plan-ghost basePrefix), 4 LOW + 6 INFO. All F1 turret patches verified Java-exact; W13-R1 H1/H2/H3 fixes survived.
- **W14-D2b** bundle REPORT: bundles byte-identical to vanilla (2896/2896 keys both locales); MISSING: global.properties unshipped (33 sector credits + 2 latent); HIGH latent: production-minify breaks ability-name keys (constructor.name at dialogs-info L2116/2156); R3's 9 keys = 8 port-invented EN-only + 1 false positive; loader/fallback arc-faithful. P1-P6 patches ready.
- **Orchestrator**: A6b died AFTER applying P12a/b (+possibly more — A6c reads its progress); transient tsc errors resolved; dev server healthy; GitHub CI fixed (prisma generate step) + repo synced.

### FAILED batch-2 agents (re-dispatched: A2c/A2d split, A6c, A7c, D1c, V1c + new F4/F5/R5/D4)
- A2b died at start (split into A2c wrap+CJK / A2d 1x+placeholder+palette). A6b died mid-work (P12a/b landed; A6c finishes). A7b died at start. D1b/V1b died (browser agents keep dying — D1c/V1c get TINY timeboxed lists).

### Batch-3 ownership
| Agent | Track | Browser | Owns |
|---|---|---|---|
| W14-A2c wrap-fix | fix | no | widgets.ts wrapText→GlyphLayout reroute + CJK break-anywhere |
| W14-A2d text-misc | fix | no | "1x" overlap rendering, TextField placeholder drift, markup palette (R1 exact patches) |
| W14-A6c database-finish | fix (resume) | no | dialogs-info.ts remaining R3 patches (read W14-A6b-PROGRESS.md first) |
| W14-A7c beamnode | fix | short-last | powerblocks.ts BeamNode, drawf.ts preview |
| W14-F4 game-critical | fix | no | R2c T1/T2/T3+MEDs (turrets.ts), R2b B1/B2/B3 (dialogs-campaign.ts, logic.ts stats) |
| W14-F5 patch-apply-3 | fix | no | D2b P1 (global.properties) + P2 (ability registry), M2b's 6 wiring patches, A3b P1/P2, A8 debris |
| W14-D1c evidence-menu | investigate | YES #1 | browser: TIMEBOXED menu captures (database, drill, 1x, pause, settings) |
| W14-V1c erekir-verify | verify | YES #2 | browser: TIMEBOXED 6-shot Erekir list |
| W14-R5 w14-review | review | no | REPORT: fresh-eyes on A3b launchanim + M2b mobile UI + F2/F3 patches + A8 renderRange |
| W14-D4 fog-scope | investigate | no | G10 fog-of-war gap: scope Java FogRenderer/visibility, which sectors need fog, port plan |
