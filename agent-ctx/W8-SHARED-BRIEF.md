# W8 Wave — Shared Context Brief (READ FIRST, ALL AGENTS)

## Mission
Mindustry v159.7 1:1 web port (TypeScript). Core loop works (menu → custom game → Wasteland → waves) but VLM screenshot review found severe visual regressions. This wave: fix them + audit remaining 1:1 gaps + investigate new issues.

## Paths
- Project: `/home/z/my-project` (Next.js 16 + TS + bun; game 100% client-side under `src/game/**`, entry `src/app/page.tsx` → `src/game/boot/launcher.ts` bootGame(canvas))
- TS game modules: `src/game/arc/**` (Arc engine port), `src/game/mindustry/**` (game logic)
- Java reference (READ-ONLY, v159.7 tag c9686eb): `/home/z/mindustry-ref/mindustry/core/src/**` (807 files; arc reference may still be cloning at `/home/z/mindustry-ref/arc` — check existence; core `arc` classes are also mirrored under `core/src/arc` in the Mindustry repo if the separate arc clone is incomplete)
- Original assets: `/home/z/my-project/public/assets/**` (sprites atlas `-full`/`-0` png + .atlas txt, fonts: font.woff/icon.ttf/tech.ttf/monospace.woff, bundles incl. bundle_zh_CN.properties, 114 maps .msav)
- Prior wave reports: `/home/z/my-project/agent-ctx/*.md` (W1-W7)

## Ground Rules (MANDATORY)
1. Dev server ALREADY RUNNING on :3000. NEVER restart it, NEVER `bun run build`. After edits check `tail -20 /home/z/my-project/dev.log` for Turbopack compile errors (auto-reload).
2. File ownership STRICT. Edit ONLY files in your task's OWNED FILES. Needed fix elsewhere → "CROSS-TASK REQUESTS" section in report.
3. No test files. No new npm packages (prefer none).
4. TypeScript strict. `bun run lint` at end — fix errors in YOUR files only (report others').
5. Comments cite Java source: `// Java: mindustry.graphics.X.method() L123`.
6. No indigo/blue UI colors (original game `Pal.java` palette is correct — it IS the game's palette).
7. IMPORTANT: When using agent-browser, ALWAYS use `--session <yourTaskId>` so parallel agents don't collide. Close your session when done: `agent-browser --session <id> close`.
8. If a tool call fails transiently ("tool call failed" / timeout), retry it a few times before giving up; report persistent infra failure in your report.

## Verification Toolchain (user-space, proven)
```bash
agent-browser --session <ID> open http://localhost:3000/   # then wait ~6s (boot)
agent-browser --session <ID> set viewport 960 540
agent-browser --session <ID> screenshot /home/z/my-project/agent-ctx/<ID>-shot.png
agent-browser --session <ID> console        # game logs
agent-browser --session <ID> eval "<js>"
z-ai vision -p "question" -i <shot.png> -o <out.json>   # VLM review
```
- Game global `__game` (has .scene, .Core…). Scene-tree probe (buttons/labels + absolute coords):
```js
const out=[];const walk=(el)=>{if(/^(TextButton|ImageButton|Label|CheckBox|Slider)$/.test(el.constructor?.name||'')){let p=el.parent,px=0,py=0;while(p){px+=p.x||0;py+=p.y||0;p=p.parent;}out.push({c:el.constructor.name,t:String(el.getText?.()??el.text??'').slice(0,24),x:Math.round(px+el.x+el.width/2),y:Math.round(py+el.y+el.height/2)});}el.children?.forEach(walk);};walk(__game.scene.root,0);JSON.stringify(out)
```
- Click at viewport coords: `agent-browser --session X mouse move <x> <y>` → `mouse down left` → `mouse up left`.
- Enter game: Play → Custom Game → map card → Play map. (Probe coords with the walk above first.)

## Known Regressions (evidence: agent-ctx/evidence-current-menu.png + W7 reports)
1. ALL text garbled — button labels "Q_APRDA"-style pseudo-glyphs; version text deformed. (W8-A owns font.ts)
2. Buttons drawn as slanted parallelograms (ninepatch/batch shear?) (W8-J owns batch/region/drawable)
3. Menu background wrong: no planet/starfield, dark diamond grid; logo covers center. (W8-B)
4. Map preview thumbnails: black/gray blocks, no terrain. (W8-C)
5. In-game: minimap all black (W8-E); resource counter duplicated (W8-H); copper/lead ores missing; rivers missing (W8-D); Teams panel overlaps bottom buttons (W8-H); effects/fx issues (W8-F).
6. Map loading animation missing (Java LoadRenderer) (W8-G).
7. 16 call sites show `feature.unsupported` "你的设备不支持此功能" — user very unhappy. Many CAN be implemented for web: base64 import, file download, clipboard, etc. (W8-I)

## Report Format → `/home/z/my-project/agent-ctx/<TASK-ID>.md`
1. Fixed/audited (file:line list)  2. Java sources consulted  3. Evidence (screenshots + VLM verdicts)  4. Remaining gaps + CROSS-TASK REQUESTS  5. Verified-by commands

## ── W8 PHASE-2 FINDINGS (2026-11-29, orchestrator-verified) ──────────────────
SOLVED (do NOT re-fix): boot hang at maps stage (parallel+timeout+singleton guard in launcher.ts/maps.ts — by orchestrator); "garbled menu text" was the STUCK BOOT SPLASH (LoadRenderer tech-font splash = "[ MAP ] <RELEASE 129.7>" IS BY DESIGN 1:1, not a bug). Menu layout (Play at y=(H-420)/2, logo top-center possibly covering it on narrow windows) is FAITHFUL arc behavior — arc Table vertically centers content (Table.java L1219-1223); verified against original screenshot. Map previews in Custom Game = WORKING (colored). Font pipeline = WORKING (glyphs verified via GL texture readback).

REMAINING REAL BUGS (evidence: agent-ctx/W8-ingame.png, W8-customgame-full.png, W8-mapdetail.png):
1. HUD: wave text DOUBLED (two overlapping "Wave 1" lines, top-center); resource bar shows only Copper (should show copper+lead at start... actually shows only collected items — verify vs Java HudFragment BlockInventoryFragment); resource numbers blurry/double-drawn; FALSE "< Core is under attack >" at wave 1 start.
2. Ores essentially invisible in world (Ancient Caldera should show copper/lead specks).
3. Build menu block icons: many GRAY/BLANK placeholders (only some show real sprites).
4. Core building sprite looks wrong (gray box + copper dome); no starting units visible.
5. Minimap: low contrast (dark) — should be brighter terrain colors + unit dots.
6. 16× "你的设备不支持此功能" (feature.unsupported) call sites — implement web equivalents where possible.
7. Version text slightly blurry (outline font metrics?).

VERIFIED-CORRECT (keep 1:1): menu button layout/logo/version placement; load splash design; map card previews; tech font for splash.

## Infra constraint (applies to ALL agents)
Parallel subagent launches FAIL in this environment (orchestrator deadline). Dispatch is SEQUENTIAL. Keep scope SMALL and finish within ~150 turns: fix → verify (screenshot+VLM) → report. If you cannot finish, write what's left in the report.
