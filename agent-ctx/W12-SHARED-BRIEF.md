# W12 Wave Shared Brief (round-6 user feedback) — READ FIRST

## Project state
- Mindustry v159.7 1:1 browser port. Next.js 16 + React 19, ALL game code client-side under `src/game/**` (arc/ = engine, mindustry/ = game). Only user-visible route: `/` (src/app/page.tsx). ~139k LOC.
- W8-W11 landed: fonts/bundle/minimap/tech-tree UI/placement/mining/tech-lock/world-processor+LExecutor/logic editor/heat/defense/payloads/weather/AI/DrawParts/ducts+conduits (700LOC)/FX catalog (266 names + turret muzzle FX + decals)/BuildBlock construction system (build1-16, live-verified)/3D planets (~3300LOC: Camera3D/Mat3D/icosphere/shaders/atmosphere)/tutorial via MapObjectives (live-verified on The Onset). Read `agent-ctx/W11-SUMMARY.md` if you need wave-11 detail.
- The sandbox was RESET before this wave: `/home/z/mindustry-ref` was re-restored by the orchestrator (Mindustry v159.7 tag + Arc at EXACT commit 208a754044 from gradle.properties `archash`). Cursor assets copied to `public/assets/cursors/` (cursor, drill, hand, ibeam, repair, target, unload .png).

## Round-6 user complaints (this wave's priority — 9 items)
1. **Tech-tree connection lines must NOT be straight diagonals.** ROOT CAUSE ALREADY FOUND + FIXED BY ORCHESTRATOR: Java ResearchDialog L786-810 draws an **L-shaped elbow** in the else-branch — first segment is HORIZONTAL `(node.x,node.y)→(child.x, NODE.y)`, then vertical `(child.x,node.y)→(child.x,child.y)`. The port had drawn a full diagonal + vertical (misread of L804). dialogs-techtree.ts L687-695 now fixed. Single direct diagonal ONLY when `Mathf.equal(|dy|,|dx|,1) && dstm(Manhattan) <= node.width*3`. VERIFICATION of the fix + surrounding code is W12-R5's job.
2. **Icon font: beryllium icon OVERLAPS text.** Icon glyphs are injected into the def font via `Fonts.registerIcon` (mindustry/ui/Fonts.java L137-163): glyph w/h = Scaling.fit(region dims → size×size) where size = def lineHeight; `xoffset=(size-w)/2`, `yoffset=(size-h)/2 - size`, `xadvance=size`, `fixedWidth=true`. Our port's injected metrics are wrong (overlap ⇒ advance/xoffset off). Also check how bundle strings embed icons (`Iconc` codepoints) and `Fonts.getLargeIcon` (iconLarge, borderWidth 5).
3. **Text renders TOO BOLD everywhere** (FPS, tutorial, menu version, settings; some rows have inline vertical offset). KEY JAVA FACT (mindustry/ui/Fonts.java L65-120, 248-271): `Fonts.def` = font.woff with **shadow only** (shadowColor darkGray, shadowOffsetY 2, fontParameter() L359-363) — **NO border**. `Fonts.outline` = separate font (borderWidth Scl.scl(2), spaceX -= borderWidth). `icon`/`iconLarge` from icon.ttf (iconLarge borderWidth 5). If our def font bakes a border/outline or double-composites too thick, text is bold. Also gamma: FreeTypeFontParameter.gamma 1.8, renderCount 2, borderGamma 1.8 (arc FreeTypeFontGenerator/Bitmap getPixmap). Vertical row offsets: per-widget alignment — check Java SettingsDialog rows, HudFragment fps label (L550-574), mainmenu version, tutorial label vs ours.
4. **Erekir power lines wrong.** Java PowerNode (world/blocks/power/PowerNode.java L169-196, 509): `Draw.color(Tmp.c1.set(laserColor1).lerp(laserColor2, (1f-satisfaction)*0.86f + Mathf.absin(3f,0.1f)).a(Renderer.laserOpacity))`, then `drawLaser(x*ts+offset, y*ts+offset, link.x, link.y, size, link.block.size)` which insets endpoints by block half-sizes along the axis (L187-196) and calls **`Drawf.laser(laser, laserEnd, laserEnd, ...)`** (mindustry/graphics/Drawf.java — laser(line,start,end,x,y,x2,y2,scale,light,useLod)): `scl=8f*scale*Draw.scl`, rot=angle, caps = Draw.rect(laserEnd rotated) at both ends, `Lines.stroke(12f*scale); Lines.line(lineTex, x+vx, y+vy, x2-vx, y2-vy, false)` — a TEXTURED line (sprite `laser`/`laser-end`, custom per-node: `name+"-laser"`/`name+"-laser-end"` fallback `"laser"`/`"laser-end"` — check PowerNode.load()). Our powerblocks.ts L329-344 draws `Lines.stroke(1); Lines.line()` — completely wrong (needs the full Drawf.laser + textured Lines.line + satisfaction color + laserOpacity + endpoint insets + broken-link color `Draw.color(laserColor1, laserOpacity*0.5f)` L169). BeamNode (erekir source conduction, powerblocks.ts L437-444 `Lines.stroke(0.4)`) likewise needs Java BeamNode drawing (world/blocks/power/PowerSource.java / BeamNode — find exact file).
5. **"Can blocks actually be selected?"** — verify/fix the whole build flow: bottom build bar (category buttons → block grid → click selects block → ghost follows cursor → rotate (R) → click places). Java: DesktopInput.handleInput + BlockConfig fragment + HudFragment buildButtons. Check hitches: tech-lock filtering, category content, ghost rendering, breakWithPickup etc. If any step fails in practice, fix it.
6. **Mouse cursor never changes.** Java: 4 custom sprite cursors `ui.drillCursor/unloadCursor/targetCursor/repairCursor` (UI.java L151-154, `Core.graphics.newCursor(name, Fonts.cursorScale())` ← `public/assets/cursors/{drill,unload,target,repair}.png`), AND SystemCursor arrow/hand/ibeam are ALSO custom sprites (Fonts.java L53-57: `SystemCursor.arrow.set(newCursor("cursor")), hand.set(newCursor("hand")), ibeam.set(newCursor("ibeam"))`). DesktopInput state machine (mindustry/input/DesktopInput.java L125-126, 504-525, 840-900): `cursorType` per-frame = build.getCursor() (hand) / repairCursor / hand when placing / drillCursor when can mine / targetCursor command+canAttack / hand on plan / unloadCursor canTapPlayer; applied via `Core.graphics.cursor(cursorType)` only when `!scene.hasMouse()`; scene hand cursor = SystemCursor.hand for buttons (arc scene). Implementation: draw sprites as DOM cursors (data-URL `cursor: url(...) x y, auto`) — check each PNG hotspot (arc newCursor default hotspot; look at Graphics.newCursor impl in arc backends for hotspot semantics, likely (0,0) or scaled). Keep `image-rendering` crisp.
7. **Planet rendering "almost unusable".** W11 ported planet3d.ts (2885 LOC) + camera3d.ts + dialogs-campaign rewiring, VLM-verified as spheres — but user says big problems. Do a DEEP diff vs Java: PlanetDialog default camera (PlanetDialog.java show() — camPos reset, zoom), lighting/sun direction, terrain color formulas (SerpuloPlanetGenerator/ErekirPlanetGenerator biome colors — exact), atmosphere shader alpha, sector grid + blip sizes/positions, planet card layout, drag/zoom feel (L: rotate speed 0.5?), LOD/perf. Get browser screenshots and compare against real game (reference: agent-ctx has some; also /home/z/my-project/public/assets/sprites/planets/{serpulo,erekir}.png are the FLAT icons used in Java's `planet-grid`? No — Java uses 3D meshes; the pngs are menu icons). Enumerate every visible defect, fix the worst.
8. **Plasma drill (beam drill) placement shows NO dashed lines to reachable ores.** Java BeamDrill.drawPlace (world/blocks/production/BeamDrill.java L138-195): for each `i<size`, `nearbySide(x,y,rotation,i,Tmp.p1)`, scan j=0..range along d4(rotation) until solid wallDrop; then `Drawf.dashLine(found==null?Pal.remove:Pal.placing, p1.x*ts, p1.y*ts, (p1.x+d4x*len)*ts, (p1.y+d4y*len)*ts)` where len=min(j,range-1). Drawf.dashLine (graphics/Drawf.java): `Lines.stroke(3f); Draw.color(Pal.gray, color.a); Lines.dashLine(x,y,x2,y2,segments=(int)(max(|dx|,|dy|)/tilesize*2)); Lines.stroke(1f,color); ...` (read full body incl. the color re-stroke + any outline). Also Drill.drawPlace (production/Drill.java) for regular drills + `drawPlaceText` (block icon + count at place pos). Our port: production.ts drawPlace missing/stubbed — port 1:1. Requires arc `Lines.dashLine(x,y,x2,y2,segments)` (arc-core graphics Lines.java — check exact dash spacing math!) in our arc/graphics/lines.ts equivalent (find it).
9. **Serpulo chapter-1 (Ground Zero) map almost completely different from vanilla.** Our launch path (dialogs-campaign.ts L1170-1240) DOES load `maps/serpulo/groundZero.msav` via FileMapGenerator-equivalent + MapIO.loadMap → startGame. So the msav loads — the difference must be in (a) how tiles/floors/walls RENDER (blending, colors, walls as ruins?), (b) map tag rules application (waves, spawn), (c) start position/camera, (d) missing enemy spawns/decorations, or (e) something regenerating/overriding tiles. W12-D2 parses the msav ground truth; W12-A7 + W12-R7 audit the load+render path for it. Vanilla Ground Zero (v159.7): 250x250? dark-sand/sand floors, scattered stone walls, copper/lead near spawn, 1 core (shard), waves of dagger/flare from right side... verify from the msav itself.

Plus "大量问题" (many more) — every agent must flag ANY additional deviation it notices in its area, however small. The bar is pixel-level 1:1 with the real game.

## Java reference (restored this wave — verify paths exist before citing)
- Mindustry v159.7: `/home/z/mindustry-ref/mindustry/core/src/mindustry/**` + assets `/home/z/mindustry-ref/mindustry/core/assets/**`
- Arc EXACT commit 208a754044 (matches v159.7 gradle.properties archash): `/home/z/mindustry-ref/arc/arc-core/src/arc/**`
- Our extracted assets: `/home/z/my-project/public/assets/**` (sprites incl. sprites.png/aatls, maps/{default,erekir,serpulo}, fonts, cursors NEW)
- Vanilla reference screenshots: `agent-ctx/evidence-orig-menu.png`, `evidence-orig-ingame.png`, `orig-ref-2.jpg`, `orig-ref-4.jpg`

## Ground rules (MANDATORY)
- Dev server ALREADY RUNNING on :3000. NEVER restart it, never `next build`, never `bun run dev`. READ-ONLY: `tail -50 /home/z/my-project/dev.log`.
- Game code is 100% client-side; never import server-only modules into src/game.
- TypeScript strict. `bunx tsc --noEmit 2>&1 | head -30` after each unit (ignore pre-existing agent-ctx/*.ts errors). `bun run lint` AT MOST twice per agent (16 agents share a 4GB box).
- NO test files. NO new npm packages.
- Stay inside your ownership matrix. Cross-file one-liners outside ownership: write the EXACT patch in your report — do NOT edit.
- 1:1 standard: cite Java as `// Java: <File>.java L<line>`. Visual output must match the Java original at the same game state. When porting math, port it VERBATIM (same constants, same order) — do not "improve".
- Do not reformat or reorder unrelated code.

## Progress-record protocol (user-mandated)
1. FIRST ACTION: create `/home/z/my-project/agent-ctx/W12-<ID>-PROGRESS.md` with task summary + ownership. Append a dated milestone after EVERY coherent unit of work.
2. If too large: finish the current coherent sub-slice, typecheck it, write `## Remaining work` precise enough for a successor to resume WITHOUT re-reading everything. Follow-ups WILL be dispatched.
3. Final deliverable: `/home/z/my-project/agent-ctx/W12-<ID>.md`, max ~60 lines: `## What changed` (files + LOC), `## Java citations`, `## Self-check` (tsc/lint + reasoning), `## Remaining` (+ cross-file patches for the orchestrator).

## Browser policy (4GB box — hard limit ~2 concurrent browsers)
- ONLY agents marked BROWSER below may use agent-browser, and only in their assigned window. Keep sessions SHORT; quit when done. If a page wedges, wait 30s, retry once, then fall back to static verification + note it.
- Everyone else: static verification only (code reading + Java diffing + tsc). A verification pass runs after fixes land.

## Ownership matrix (batch 1)
| Agent | Track | Browser | Owns |
|---|---|---|---|
| W12-A1 fonts-bold+icons | fix | no | `src/game/arc/graphics/font.ts`, `pixmap.ts` (raster math only), `mindustry/ui/icons.ts` (icon injection), font params in boot/launcher.ts if referenced |
| W12-A2 ui-text-align | fix | no | `ui/dialogs.ts` (settings dialog only), `ui/hud.ts` (fps/wave/label sections), `ui/mainmenu.ts` (version label only), `ui/dialogs-messages.ts` (tutorial label position only) |
| W12-A3 power-lasers | fix | no | `world/blocks/powerblocks.ts`, NEW/existing `graphics/drawf.ts` (laser+dashLine), arc Lines textured/dash line impl |
| W12-A4 drill-place | fix | no | `world/blocks/production.ts` (drawPlace/Drill/BeamDrill sections), shared Drawf usage (read A3's drawf.ts, coordinate via report) |
| W12-A5 cursors | fix | no | NEW `arc/graphics/cursor.ts` (or graphics module), `input/inputhandler.ts` (cursor state machine section ONLY), `ui/ui.ts` (cursor fields), boot wiring |
| W12-A6 planets | fix | YES (short, after D1) | `graphics/planet3d.ts`, `arc/graphics/camera3d.ts`; dialogs-campaign.ts only via report patches |
| W12-A7 ground-zero | fix | no | `maps/maps.ts`, `game/logic.ts`, `mindustry/io/*` (map load path for serpulo presets); dialogs-campaign.ts via report patches only |
| W12-A8 build-flow | fix | no | `input/inputhandler.ts` (placement/build sections ONLY — NOT the cursor section A5 owns), `ui/hud.ts` (build bar ONLY), `ui/blockconfig.ts` |
| W12-R1..R7 | review | no | REPORT ONLY (no edits) — see briefs |
| W12-D1 evidence | investigate | YES (first) | browser screenshots only |
| W12-D2 msav-ground-truth | investigate | no | parse groundZero.msav + report |
| W12-D3 vanilla-spec | investigate | no | code+asset analysis report |

inputhandler.ts is shared A5(cursor sections)/A8(placement sections): each edits ONLY its own sections; anything else via report patch. hud.ts shared A2(labels)/A8(build bar): same rule.

## Known pitfalls from previous waves
- Fast Refresh mid-game can black-screen (dev-only; reload page to recover).
- Do not regress: font glyph integer rounding, pointer-0 mouse pinning, BranchTreeLayout port, ai/index.ts registry, env-binding lazy getters (TDZ boot crash — never re-add building.ts→effects/puddles/behavior-bridge static imports).
- arc Mathf is typed and arc-exact — use it.
- The tech-tree LINE fix landed TODAY (orchestrator): dialogs-techtree.ts L687-695 elbow now `(x1,y1)→(x2,y1)→(x2,y2)`. Do not undo.
- lexecutor.ts is LIVE (Onset processors run + save round-trip must keep passing).
- Dev server OOM'd in W11 from parallel browsers — respect the browser policy.

## Useful commands
- Typecheck: `cd /home/z/my-project && bunx tsc --noEmit 2>&1 | head -30`
- Lint (max 2×): `cd /home/z/my-project && bun run lint`
- Find Java: `rg -n "pattern" /home/z/mindustry-ref/mindustry/core/src/mindustry` or `/home/z/mindustry-ref/arc`
- Game entry: src/app/page.tsx → src/game/boot/launcher.ts; global `__game` on window; scene tree via `__game.scene.root` (getText() + parent chain for absolute coords).
- Parse an msav: adapt `agent-ctx/W10-A4a-parse-onset.ts` (Onset parser) — maps are at `public/assets/maps/serpulo/groundZero.msav`.
- agent-browser CLI: `agent-browser` skill (navigate/screenshot/eval/console). Screenshots to `agent-ctx/W12-*.png`.

---

## BATCH 2 addendum (batch-1 outcome)

### LANDED (do not undo)
- **W12-A4** (production.ts only): BeamDrill.drawPlace 1:1 + Drawf.dashLine local (drawfDashLine) + Block.drawPlaceText + Drill.drawPlace + Pump/SolidPump/AttributeCrafter/WallCrafter drawPlace + drawBlockPlace dispatcher; inputhandler call-site wired by A8. Report: W12-A4.md (flagged: Drill/Pump rotator speeds 100x/24x too fast, Color.darkGray 0.25 vs 0x3f3f3f, base Block.drawPlace unported).
- **W12-A5** (NEW arc/graphics/cursor.ts ~230L, ui.ts, launcher.ts, widgets.ts cursor lines, inputhandler cursor sections): full cursor system — SystemCursor enum + sprite overrides (arrow/hand/ibeam = cursor/hand/ibeam.png, CENTER hotspots 32,32 per arc newCursor), ui.drillCursor/unload/target/repair, DesktopInput state machine L846-892 + getPlan/selectedEnemyUnit ported. Optional per-block getCursor patches in W12-A5.md for orchestrator.
- **W12-A8** (hud.ts build bar, inputhandler placement sections, blockconfig audited): 10 defects fixed — gridUpdate (number-key select, arrows, comma/period, F1), middle-click eyedropper full updatePick, first-scroll ghost angle bug, ESC semantics, ghost rendering 1:1 (pulsing mixcol, block-select sprites), drawBlockPlace wired. Report: W12-A8.md.
- **W12-D2** (groundZero.msav ground truth): 256x256, save v13, WINTER map (snow 57%/basalt 25%/ice 17% floors; 85.6% tiles are static walls — snow-wall 45.7%, dune-wall 22.7%, ice-wall 13.8%, 2195 snow-pine trees). 61 buildings: 5 world-processors (tutorial), core-shard @(129,55) EMPTY, 55 derelicts, spawn overlay @(135,230). Rules: waveTimer=FALSE (processor-gated), winWave=10 from preset, limitMapArea rect (90,20,70x60), loadout=[] (0 items), 5-group wave list, snowfall weather, no fog/lighting. **RED FLAGS**: (a) dialogs-campaign.ts L1242 passes mode: Gamemode.survival to startGame — Java applies NO gamemode on campaign; if survival forces waveTimer=true the tutorial gating breaks; (b) viewpos camera starts at tile (103,46) not the core; (c) Logic.play wavetime=14400. Full dump: W12-D2-groundZero-full.txt; rules: W12-D2-rules-raw.txt.
- **W12-D3** (vanilla visual spec, 31KB): W12-D3.md — fonts/colors/sizes/positions per surface with Java citations. READ IT.
- **W12-D1 partial**: ~30 screenshots agent-ctx/W12-D1-*.png — menu, settings (4), techtree (wide+zoomed, both planets), campaign first-run + serpulo planet (initial/zoomin/dragged/zoom-extreme/gz-selected), erekir planet. Missing: Ground Zero in-game, Onset power/drill-placement, build flow, FPS overlay, cursor evals.

### FAILED (re-dispatched now as A1b/A2b/A3b/A6b/A7b/D1b — they READ their predecessor's progress + artifacts)
- A1 fonts: died at start (progress file only). A2's analysis scripts in agent-ctx/W12-A2-*.ts are relevant.
- A2 ui-text: died after writing 13 analysis scripts (atlas-dump, band-extent, colors, dump-rect, icon-vs-text, orig-button, png-profile, row-measure, slider-art, slider-region, sprite-colors, strip) — RUN them with bun for measurements.
- A3 power lasers: research COMPLETE (see W12-A3-PROGRESS.md tail — all Java facts verified incl. Lod, laserScale 0.25, sprite sizes laser 4x48/laser-end 72x72, BeamNode/LongPowerNode specifics); drawf.ts (10.6KB) created + powerblocks.ts (43KB) edited, tsc CLEAN — but no completion milestone: verify finish, wire drawPlace/drawConfigure call-sites, write report.
- A6 planets: died early (recon + 3 diag screenshots only).
- A7 ground-zero: died after writing W12-A7-parse-groundzero.ts + 3 harnesses + ref JPGs; D2's ground truth now available.
- D1 evidence: died after erekir planet (screenshot list above).

### Batch-2 ownership
| Agent | Owns |
|---|---|
| W12-A1b fonts-bold+icons | arc/graphics/font.ts, pixmap.ts raster math, ui/icons.ts |
| W12-A2b ui-text-align | ui/dialogs.ts (settings), ui/hud.ts (fps/labels), ui/mainmenu.ts (version), ui/dialogs-messages.ts (tutorial label) |
| W12-A3b power-lasers finish | graphics/drawf.ts, world/blocks/powerblocks.ts (inputhandler/hud via report patches ONLY — A5/A8 own those sections now) |
| W12-A6b planets | graphics/planet3d.ts, arc/graphics/camera3d.ts (dialogs-campaign via report patches) |
| W12-A7b ground-zero | maps/maps.ts, game/logic.ts, io/* map-load (dialogs-campaign via report patches) |
| W12-D1b evidence | browser screenshots (finish the missing list) |
| W12-R1..R7 | REPORT ONLY |

Batch-2 coordination rules:
- production.ts belongs to A4 (landed) — A3b must NOT edit it; if drawf.ts should absorb A4's local drawfDashLine, do the move in drawf.ts and leave a re-export shim decision to the report (or leave production.ts calling its local copy — reviewer R6 will call the canonical answer).
- inputhandler.ts: cursor sections (A5, landed) + placement sections (A8, landed) + A4's drawBlockPlace wiring — READ-ONLY for everyone in batch 2; patches via reports only.
- hud.ts: build bar (A8) landed; A2b edits fps/wave/label sections only.

---

## BATCH 3 addendum (batch-2 outcome)

### LANDED (batch 2)
- **W12-R1 report** (fonts review): icons.ts 3 HIGH defects (yoffset y-flip, Scaling.fit, v/v2 swap — EXACT PATCH) + boldness verdict (raster math Java-exact; delta = canvas coverage vs FreeType autohint; fix ladder: PIL ground truth → calibrated gamma) + FreeType ground-truth PNGs (W12-R1-ft-*) + verified-correct list. READ W12-R1.md.
- **W12-R2 report** (planets review): R1 CRITICAL Mat3D.rotate identity (planets rendered NOTHING — regression from W11-A6d D10 refactor), R2 Color.mulFloat alpha corruption, R3 9 wrong MAP_COLORS, R4 saltFlats captureWave 50/difficulty 8, R5 45 missing attackSectors, R6 randomDirection RNG order, R7 fallenVessel unassigned, R8 sector info extras. READ W12-R2.md.
- **W12-R3 report** (HUD review): outline font's 2px border DOES NOT RENDER (CRITICAL → A1c; root: font.ts rasterizePixels L681-691 strokeText semantics); 13 defects (MED: uiIcon vs full sprite in hovered headers; LOWs); settings rows VERIFIED aligned (the "offset" complaint is the font bug). READ W12-R3.md.
- **W12-R4 report** (input review): A5 cursor VERIFIED 1:1; A8 placement mostly verified; 17 defects — D1 HIGH normalizeArea, D2 break-drag visuals, D3 zoom 0.75, D4 ghost during line drags, D5 validPlace own-plans check, D6 paused gate, D7 cursorTile offset snap, D8 splan drag-move, D9 commandTap buildings + LOWs. READ W12-R4.md.
- **W12-R7 report** (map review): msav load 1:1; D1 viewpos camera, D2 WorldLoadEvent ordering, D3 StaticTree crop (2195 snow-pines!), D4 limitMapArea unit bounds, D5 spawn overlay, D6/D7 LOWs; Gamemode.survival CLEARED (inert). READ W12-R7.md.

### ORCHESTRATOR PATCHES APPLIED (batch 2 → 3 boundary; do not undo)
1. dialogs-techtree.ts L687-695: elbow = horizontal (x1,y1)→(x2,y1) THEN vertical (x2,y1)→(x2,y2) (round-6 #1 root cause — was full diagonal).
2. camera3d.ts rotate(): `r.idt()` before rotation writes (R2-R1 — planets render again).
3. planet3d.ts: mulRgb() helper replaces mulFloat at sun colors + serpulo emissive (R2-R2); MAP_COLORS 9 hex fixes (R2-R3); randomDirection azimuth-first (R2-R6).
4. dialogs-campaign.ts: saltFlats captureWave 50 + difficulty 8 (R2-R4); fallenVessel sector-95 mapping removed (R2-R7).
5. icons.ts registerContentIcons: Scaling.fit + int truncation + y-down yoffset conversion + unswapped v/v2 (R1 D1+D2+D3).
6. game.ts: system stage assigns `state.rules = opts.rules` early (setSectorRules#1 analog); DELETED the duplicate WorldLoadEvent fire; logic.ts: campaign overrides extracted to idempotent applyCampaignOverrides() run from beginRun (R7-D2).
7. saveio.ts: `lastViewPos` export parsed from viewpos tag; inputhandler.begin(): camera + player-unit spawn at viewpos (fallback bestCore) (R7-D1); respawnAt(core, x?, y?).

### FAILED batch-2 agents (re-dispatched as A1c/A2c/A3c/A6c/A7c/D1c + R5/R6/R8)
- A1b died after audit (no font.ts edits yet — its findings are in W12-A1b-PROGRESS.md).
- A2b died after extracting Java specs S1/S2/S3 (settings/slider/menu rows) into W12-A2b-PROGRESS.md; mainmenu.ts MAY have partial edits (verify before editing).
- A3b died immediately (A3's research + landed drawf.ts/powerblocks.ts remain; verify + finish + wire).
- A6b never started.
- A7b died at harness stage (its scripts in agent-ctx/W12-A7-*; D1b notes: Onset is 512x512, player core-bastion @(276,107), enemy beam-nodes OUTSIDE camera limit rect).
- D1b wedged mid-capture (check W12-D1b-PROGRESS.md for what's captured).
- R5, R6 never started (re-dispatch).

### Batch-3 ownership
| Agent | Owns |
|---|---|
| W12-A1c fonts-bold finish | arc/graphics/font.ts, pixmap.ts raster math, ui/icons.ts leftovers |
| W12-A2c ui-text-align | ui/dialogs.ts (settings), ui/hud.ts (labels), ui/mainmenu.ts, ui/dialogs-messages.ts (label) |
| W12-A3c power-lasers finish | graphics/drawf.ts, world/blocks/powerblocks.ts |
| W12-A6c planets verify+R5 | graphics/planet3d.ts, arc/graphics/camera3d.ts (+ attackSectors patch report) |
| W12-A7c ground-zero finish | maps/maps.ts, game/logic.ts, io/saveio.ts (+ blockrenderer StaticTree patch via report... see below) |
| W12-D1c evidence finish | browser |
| W12-R5/R6/R8 | REPORT ONLY |

Batch-3 coordination: inputhandler.ts + ui/hud.ts build bar + production.ts are LANDED (A4/A5/A8) — patches to them go through reports to the orchestrator UNLESS your brief says you own a specific section. blockrenderer.ts StaticTree crop (R7-D3): A7c owns it this batch.

---

## BATCH 4 addendum

### Batch-3 landed
- **W12-A2c** (ui text): settings icons 32 + Controls row + 88-bind KeybindDialog + memory row + unitfactoryactivation branch + version white + announce toFront. Report: W12-A2c.md.
- **W12-A3c** (power lasers): verified A3's chain 1:1; fixed additive blend factors + getPotentialLinks sort; implemented the ENTIRE placement-preview pipeline (drawPotentialLinks/powerNodeGetNodeLinks/beamNodeCouldConnect/drawPowerBlockPlace/drawPowerNodePlanConfigTop). Report patches P1-P6.
- **W12-A7c** (GZ): StaticTree crop (exact for 9 neighbor masks), spawn overlay + OverlayFloor variant-only fix, tick reset, readRules sector-restore. End-to-end headless verify: 256x256 with EXACT D2 tile counts. Found D8 HIGH (team index) + D4/D6/D7 patches.
- **W12-R5** (techtree): elbow fix VERIFIED 1:1; 13 defects (D1 formatAmount, D2/D5 pause, D3 ICON_MED, D4 research pool arch, D6-D13 LOWs).
- **W12-R6** (power/drills): A3+A4 verified 1:1; 16 defects (D1 dead power dispatch, D2 maxNodes cap, D3 drawConfigure dead, D4 rotators x100/spinSprite/DrawPumpLiquid/WallCrafter/BurstDrill, D5-D16).
- **W12-R8** (world render): floor/wall/blending/shadow/minimap structurally 1:1; 11 defects (D1 processDirty Point2, D2 wall-large seeds, D3 darkness over units, D4 water anim, + LOWs).

### Orchestrator patches applied at batch 3→4 boundary (do not undo)
A3c P1-P6 (power dispatch into drawBlockPlace, drawConfigure while config shown, hover drawSelect generalized, plan-config lasers 3 passes, powerLayer 77, canonical Drawf.dashLine), R6-D2 (autolink cap removed), R5-D1/D2/D3 (formatAmount divisors + gray markup, wasPaused, ICON_MED 32), R8-D1 (processDirty Point2 decode), R8-D2 (wall-large seed swap), A7c-D8 (BlockIndexer team rebuild on WorldLoadEvent), A7c-D4 (limitMapArea unit bounds), A7c-D6/D7a/b (campaign multipliers + ring spawn), R4-D1 (normalizeArea swap), R4-D3 (scaleCamera 0.75).
Boot verified by orchestrator: menu renders, 0 console errors, custom cursor active (data-URL PNG on canvas).

### Batch-4 ownership
| Agent | Owns |
|---|---|
| W12-A1d fonts-outline | arc/graphics/font.ts, pixmap.ts (NARROW: the outline-border CRITICAL fix only) |
| W12-A6d planets | planet3d.ts, camera3d.ts, dialogs-campaign.ts (attackSectors + browser verify) |
| W12-D1d evidence | browser (post-fix evidence: techtree elbow, planets, GZ, power lasers, drill dashes, cursors) |
| W12-F1 drills-draw | production.ts, graphics/drawf.ts (R6-D4/D5/D6/D9/D12/D16) |
| W12-F2 input-fixes | input/inputhandler.ts (R4-D2/D4/D5/D6/D7/D9...), ui/hud.ts (R3 uiIcon), arc/scene/scene.ts (R3-D12 tooltip) |
| W12-F3 techtree-low | dialogs-techtree.ts (R5-D6..D13 LOWs), content/techtree.ts if needed |
| W12-F4 worldrender-low | graphics/blockrenderer.ts (R8-D3 darkness z, D5+ LOWs) + renderer.ts darkness call |
| W12-R9 fresh-eyes | REPORT ONLY: review ALL batch-2/3/4 orchestrator patches + landed agent code (see brief) |
| W12-R10 tutorial-flow | REPORT ONLY: review GZ tutorial processor flow vs vanilla (D2's decoded logic) |
| W12-D5 vlm-diff | VLM compare D1/D1d screenshots vs vanilla refs; catalog every remaining visual diff |

---

## BATCH 5 addendum

### Batch-4 landed
- **W12-A1d** fonts: OUTLINE BORDER ROOT CAUSE = mid-pass `clearRect` ran under the translated CTM (only wiped a corner; stale stroke coverage rendered as white glyph growth). Fixed + defensive setTransform. Gamma calibration still NOT attempted (separate task).
- **W12-F1** drills: all rotator speed bugs fixed, Drawf.spinSprite, DrawPumpLiquid fills, WallCrafter per-column, BurstDrillBuild class, dashCircle + turret range/thermal drawPlace dispatch, rim glow + crack sandwich.
- **W12-F2** input: ghost/line double-draw, validPlace own-plans check (+buildValidPlace public), poll gate, cursorTile snap, break-preview Java system (corner brackets + double border + 3 passes), commandTap buildings, uiIcon headers, tooltip, 10 LOWs.
- **W12-F3** techtree: scarlet hex, toast volume/fit/life, ItemsDisplay pane+Collapser, dialog-capture pan, keybind close, alloc cache. Report patches: D5 planet pause (A6d), D4 research pool, uiBack.
- **W12-F4** world render: darkness z=80 over units, scorch under walls, prop shadows, **FULL water animation port (7 verbatim GLSL surface frags + EffectBuffer + SurfaceShaderFx)**, incremental updateDarkness, blender order; re-applied D2 wall-large seed (had been lost to a concurrent batch-3 edit!).
- **W12-R10** tutorial: engine 1:1 (all 15 mlog instructions + 17 objectives + gating chain + snowfall verified); cutscene defects D1-D3 + toast icon D4.

### Orchestrator patches applied at batch 4→5 boundary (do not undo)
R10-D1 (inputLocks/locked() + camera gate + block clear), R10-D2 (renderer cutscene zoom override via cutsceneProvider + minScale/maxScale cutscene bounds + driver zoom branch deleted), R10-D3 (logicCutscene reset on ResetEvent), R10-D4 (showToastIcon size param + notify Icon.info@32), F2-defense (BuildTurret → buildValidPlace), F1-R3/R4 (queueZDraw export + PowerNode/BeamNode laser z-wrap, glow always runs), F4-D6 (env-binding mapArea → updateDarkness incremental).
Boot re-verified: menu renders, no errors.

### Still missing from failed batch-4 agents (re-dispatch now)
- A6d planets (attackSectors + verify) → **A6e**
- D1d post-fix evidence → **D1e**
- R9 fresh-eyes (finished items 1-10 of 11 in progress file; findings: percentStat INVERTED, campaign multipliers save-resume LOW, loadout skip guard LOW-MED — all unapplied) → **R9b** (verify F1/F2/F3/F4 landed edits + write final report + the 3 findings)
- D5 VLM diff (reference triage done) → **D5b**

### Batch-5 ownership
| Agent | Owns |
|---|---|
| W12-A6e planets | dialogs-campaign.ts, planet3d.ts, camera3d.ts |
| W12-D1e evidence | browser |
| W12-R9b fresh-eyes finish | REPORT ONLY |
| W12-D5b vlm-diff | agent-ctx scripts + VLM |
| W12-F5 patch-apply | apply.ts (F1 R1/R7), content/blocks-def.ts (F1 R2 + F4 D8), inputhandler drawPlan ghost tint (F1 R5) + drawOverlapCheck (F1 R6), dialogs-campaign percentStat (R9), game/logic loadout gate (R9), F2 D8 splan drag-move |
| W12-R11 turrets-review | REPORT ONLY: turrets.ts + apply.ts + weather.ts vs Java (F1 flagged turret drawSelect defects; these files unreviewed this wave) |
| W12-D6 gz-e2e | browser: GZ full tutorial first-run E2E (cutscene pan + messages + objectives + wave start) |

---

## W13 WAVE (continuous) — read W12-SUMMARY.md first

W12 landed everything in round-6 (live-verified). W13 = remaining carried work + deep verification + fresh reviews of ALL W12-landed code. Ownership:

| Agent | Track | Owns | Task |
|---|---|---|---|
| W13-A1 | fix | game/research.ts, ui/dialogs-techtree.ts, game/logic.ts | C7 cross-sector research pool — F7b's full patch spec in W12-F7.md (per-sector item banks + Java's proportional deduction ResearchDialog L212-299 + menu research + bank-restore-on-reentry; F7b fixed 2 hazards in F3's sketch — read them) |
| W13-A2 | fix | world/blocks/turrets.ts, entities/effects.ts | R11 leftovers: T12 DrawParts wiring (documented gap — assess scope), T11 coolant fuelburn puffs visuals, T10 type-sound gaps, plus re-verify F6's landed turret draw vs DrawTurret.java once more (fresh eyes) |
| W13-V1 | verify | browser | Erekir live verification: launch The Onset, research plasma bore + power node, BUILD them, verify: power node lasers (textured beam + caps + satisfaction color) + beam node chains + plasma bore placement dashed lines + drill-speed text + mining beams. Screenshots agent-ctx/W13-V1-*.png + verdict per item. (The two round-6 items still unverified live.) Grant items/research via simple one-shot evals if needed (settings/content unlock APIs — explore __game first; NO for-in loops over the game object — it wedges the page) |
| W13-R1 | review | REPORT ONLY | Fresh-eyes review of the FULL W12 landed set in turrets.ts (F6's DrawTurret rewrite + F6b parallax + impulse fix) vs Java DrawTurret.java/Turret.java/TractorBeamTurret.java — every constant, every draw call order |
| W13-R2 | review | REPORT ONLY | Fresh-eyes review of F4's water-shader system + F7b's toast slide + F2's break-preview + splan system in the CURRENT tree vs Java — regression hunt |
| W13-R3 | review | REPORT ONLY | Review world/blocks/production.ts (post A4+F1+F5: drawPlace + rotators + BurstDrill + ghost tint) vs Java Drill/BeamDrill/BurstDrill/Pump/SolidPump/WallCrafter — fresh eyes on the whole file |
| W13-D1 | investigate | VLM + screenshots | Final text-fidelity diff: capture fresh menu/settings/FPS/techtree shots (coordinate with V1's browser window), VLM-compare against vanilla refs (agent-ctx/evidence-orig-menu.png RELATIVE-GEOMETRY-ONLY warning, W12-D5-PROGRESS.md triage) + W12-D3.md spec. Catalog every remaining text/layout delta for the next fix wave |
| W13-D2 | investigate | no browser | Audit the 5 GZ world-processor programs' ACTUAL live behavior vs D2's decoded intent: instrument via simple evals (read processor flags/states via __game APIs — explore carefully) or static trace; verify the tutorial sequence timing/messages/area-expansion match vanilla's first-run experience |

Ground rules unchanged (read the brief top). Progress files agent-ctx/W13-<ID>-PROGRESS.md mandatory; reports agent-ctx/W13-<ID>.md. Browser: V1 and D1 coordinate (max 2 concurrent, V1 first).

---

## W13 batch-1 outcome + batch-2

LANDED: W13-A1 research pool (32/32 headless tests), W13-R1 turret review (H1 titan/afflict no-barrel via -preview composite — A2's DrawParts rig fix covers; H2 parallax z→queueZDraw pending; H3 ammo bar APPLIED by orchestrator), W13-R3 production review (D1 spurious power lasers APPLIED; D2-D6 quick wins pending), W13-D2 tutorial audit (engine 1:1; D1 pause-menu Research/PlanetMap buttons APPLIED; mapArea decode correction — port is RIGHT, D2 doc was wrong).
Orchestrator also applied: R3-D1 placement dispatch guard, D2-D1 campaign pause buttons, R1-H3 ammo bar.
FAILED (re-dispatch): A2 (died at lint/report only — work landed, tsc clean), V1 (Erekir live), R2 (regression hunt), D1 (text fidelity).

### W13 batch-2 ownership
| Agent | Owns | Task |
|---|---|---|
| W13-A2b | turrets.ts | Run lint once + fresh-eyes draw() re-verify vs DrawTurret.java + write agent-ctx/W13-A2.md (predecessor's units all landed; read W13-A2-PROGRESS.md + W13-R1.md H1/H2/M1-M4 for the remaining fix list: H2 parallax queueZDraw + renderer flush line as report patch, M2 lancer charge, M1 z-map confirm, R3's turret-adjacent D2 DrillBuild.drawSelect) |
| W13-V1b | browser | Erekir live verify (same brief as V1 — read W13-V1-PROGRESS.md if it exists; the R3-D1 spurious-laser fix landed so plasma-bore placement should show ONLY dashed bore lines now) |
| W13-R2b | REPORT ONLY | Same brief as R2 (water shaders/toast slide/break-preview/splan/formatAmount/destroy-FX regression hunt) |
| W13-D1b | browser (after V1b) | Same brief as D1 (text fidelity diff vs vanilla refs) |
| W13-F1 | production.ts, apply.ts | Apply W13-R3's D2-D6 + D11 quick wins: DrillBuild.drawSelect dominant-item icon, AttributeCraffer attribute.env() multiplier, canPlaceOn family gates, Drill updateEffect pulverizeSmall, Separator dump |
