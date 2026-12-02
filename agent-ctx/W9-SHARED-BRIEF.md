# W9 Wave — Shared Context Brief (READ FIRST, ALL AGENTS)

## Mission
Mindustry v159.7 1:1 web port (TypeScript, 100% client-side `src/game/**`). Core loop works
(menu → custom game → play → waves) but the user reports many remaining gaps: garbled/small-font
text in several widgets, campaign planet dialog broken (flow + planet rendering + sector hover),
minimap not clickable, tech tree missing, CANNOT BUILD in game, no build-hover info, player unit
shoots for no reason, build-menu block names/costs show "0_xxx, 1_xxx", "?" opens wrong UI,
many dialog buttons have no borders, Erekir map rendering wrong (vents etc.), load animation
differs from original. This wave: fix + review unaudited code + investigate — 17 parallel tasks.

## Paths
- Project: `/home/z/my-project` (Next.js 16 + TS + bun; game under `src/game/**`; entry
  `src/app/page.tsx` → `src/game/boot/launcher.ts` bootGame(canvas))
- TS game modules: `src/game/arc/**` (Arc engine port), `src/game/mindustry/**` (game logic)
- Java reference (READ-ONLY, freshly re-cloned 2026-11-30):
  - Mindustry v159.7 (tag c9686eb): `/home/z/mindustry-ref/mindustry/core/src/mindustry/**`
  - Arc engine (mindustry's lib): `/home/z/mindustry-ref/arc/arc-core/src/arc/**`
    (arc modules: `backends`, `graphics`, `math`, `scene`, `util`, `audio`… under arc-core/src/arc;
    note: master branch, may differ slightly from the v159.7-pinned arc — Mindustry structure wins on conflict)
- Original assets: `/home/z/my-project/public/assets/**` (sprite atlas pngs + .atlas txt; fonts:
  font.woff / icon.ttf / tech.ttf / monospace.woff; bundles incl. bundle.properties +
  bundle_zh_CN.properties; 114 maps .msav)
- Prior wave reports: `/home/z/my-project/agent-ctx/W*.md` (W1-W8). Read `W8-SUMMARY.md` first —
  lists VERIFIED-CORRECT items you must NOT "fix" again.

## Ground Rules (MANDATORY)
1. Dev server ALREADY RUNNING on :3000. NEVER restart it, NEVER `bun run build`. After edits check
   `tail -25 /home/z/my-project/dev.log` for Turbopack compile errors (auto-reload ~2-5s).
2. File ownership STRICT. Edit ONLY files in your task's OWNED FILES. Needed fix elsewhere →
   put it under "CROSS-TASK REQUESTS" in your report. Exception: you may make MINIMAL (1-3 line)
   additive edits elsewhere if strictly required, and MUST note them in your report.
3. No test files. No new npm packages.
4. TypeScript strict. `bun run lint` at end — fix errors in YOUR files only (report others').
   Lint the whole project but only edit your files.
5. Comments cite Java source: `// Java: mindustry.graphics.X.method() L123`.
6. No indigo/blue UI colors (the game's own Pal.java palette is correct and allowed).
7. agent-browser: ALWAYS `--session <yourTaskId>` (parallel agents!). Close when done:
   `agent-browser --session <id> close`.
8. Transient tool failures ("context deadline exceeded", 502): retry 2-3 times, then continue
   with what works; note it in the report.
9. PROGRESS LOG (MANDATORY — user requirement): create and APPEND to
   `/home/z/my-project/agent-ctx/W9-<ID>-PROGRESS.md` after EVERY milestone (≈every 15-20 min):
   what's done, files touched, exact next step, open questions. This lets a successor agent
   resume your task if you hit turn/time limits. Keep it current — it matters more than polish.
10. Keep scope SMALL. Finish within ~120 tool-call turns. If you can't complete everything,
    do the highest-value part fully verified, and leave precise instructions in the progress file.

## Interaction Toolchain (user-space CLI, proven)
```bash
agent-browser --session <ID> open http://localhost:3000/    # wait ~8s for boot
agent-browser --session <ID> set viewport 1280 800
agent-browser --session <ID> screenshot /home/z/my-project/agent-ctx/<ID>-<name>.png
agent-browser --session <ID> console            # game logs (debug info)
agent-browser --session <ID> eval "<js>"
z-ai vision -p "question" -i <shot.png> -o <out.json>   # VLM screenshot review
```
- CRITICAL LESSON (cost the orchestrator 30 min today): when probing widget coords, ALWAYS
  filter `el.visible` (hidden dialogs stay in the scene tree!) and include the element's own
  x/y AND width/height. Then VERIFY the click target before clicking:
  `__game.scene.hit(x, y, true)` → chain must contain the expected element type.
- Clicks: `mouse move X Y` → small sleep → `mouse down left` → sleep → `mouse up left`.
- Scene probe (visible elements with text, absolute coords):
```js
(()=>{const out=[];const walk=(el)=>{if(!el.visible)return;const t=el.getText?String(el.getText()):'';if(t.length>2){let p=el.parent,px=0,py=0;while(p){px+=p.x||0;py+=p.y||0;p=p.parent;}out.push({t:t.slice(0,50).replace(/\n/g,'|'),x:Math.round(px+el.x),y:Math.round(py+el.y),w:Math.round(el.width),h:Math.round(el.height)});}el.children?.forEach(walk);};walk(__game.scene.root,0);return JSON.stringify(out.slice(0,40))})()
```
- Game globals: `__game` (.scene, .Core, …). Enter game: Play(243,225) → Custom Game(473,365)
  → first map card (~215,217) → Play(748,668) → wait ~6s.

## Orchestrator findings TODAY (2026-11-30, evidence W9-00*.png) — use these!
1. **"0_xxx, 1_xxx" ROOT CAUSE FOUND** — `src/game/mindustry/core/content.ts` L29-32:
   `Content.localizedName` builds the bundle key as `` `${this.type}_${name}` `` — `type` is the
   NUMERIC ContentType enum → keys like `0_copper`, `1_conveyor`. Java format is
   `item.<name>.name` / `block.<name>.name` / `unit.<name>.name` / `liquid.<name>.name` /
   `planet.<name>.name` / `status.<name>.name` / `weather.<name>.name`. Fallback returns raw
   internal name ("serpulo", "erekir"). → owned by W9-A5.
2. **Campaign double-dialog bug** — after Play→Campaign, scene root children contain BOTH
   `PlanetDialogImpl` (planet view with Back/OK/Tech Tree, idx 2) AND a modal `BaseDialog`
   ("Select Starting Campaign" with serpulo/erekir cards, idx 3, ON TOP). Java flow: first-time
   campaign shows PlanetSelectDialog; PlanetDialog (sector view) only AFTER OK. Also the
   PlanetDialog shows NO sector grid at all (VLM: no sector nodes/connections visible).
   → owned by W9-A4.
3. **Button.fire() throws** `TypeError: Cannot set properties of undefined (setting 'targetActor')`
   — arc/scene button fire() event-pool bug (no target set on pooled ChangeEvent). → W9-R1.
4. Menu version text renders slightly deformed/blurry (VLM); FPS label shows "FPS: 0" at (0,0)
   not updating. Minimap has NO coordinates text below it (Java shows cursor tile coords).
5. In-game: selecting a build category shows icon buttons but NO hover/selected info box text
   appears (PlacementFragment.rebuildTopTable exists in hud.ts L1726 but no text seen);
   NO placement ghost when moving mouse over map; block placement unverified → W9-A1/A2.
6. Player unit shooting: `inputhandler.ts` L544 `shooting = !scene.hasMouse() && keyDown(mouseLeft)`
   looks right, but user reports constant shooting — suspect weapon autoTarget / unit AI /
   stuck key state. → W9-A1 (fix) + W9-R4 (review).
7. Dialog buttons (exit confirm etc.) lack borders; main-menu buttons are flat by design but
   DIALOG TextButtons in Java have visible bordered styles (Styles.defaultButton with up/down
   drawables). → W9-A6.

## Report Format → `/home/z/my-project/agent-ctx/W9-<ID>.md`
1. Fixed/audited (file:line list)  2. Java sources consulted  3. Evidence (screenshots + VLM
verdicts)  4. Remaining gaps + CROSS-TASK REQUESTS  5. Verified-by commands.
Also keep `W9-<ID>-PROGRESS.md` updated (rule 9).
