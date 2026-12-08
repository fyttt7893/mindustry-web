# W16 Wave — Shared Context Brief (READ FIRST, ALL AGENTS)

## Mission
Mindustry v159.7 1:1 web port (TypeScript). Round-9 user feedback = 28 items. Goal: code
behavior + visuals 1:1 (100%) with the real game at the same moment. User demands MAXIMUM
review depth: compare every small detail against Java source + real-game screenshots.

## Paths
- Project: `/home/z/my-project` (Next.js 16 + TS + bun; game 100% client-side `src/game/**`;
  entry `src/app/page.tsx` → `src/game/boot/launcher.ts`)
- Java reference (READ-ONLY, v159.7): `/home/z/mindustry-ref/mindustry/core/src/**`
  (arc engine mirror: `/home/z/mindustry-ref/mindustry/core/src/arc/**`; separate clone may
  exist at `/home/z/mindustry-ref/arc`)
- Original assets: `/home/z/my-project/public/assets/**` (atlas png+txt, fonts, bundles incl.
  `bundle_zh_CN.properties`, 114 .msav maps)
- Prior wave reports: `/home/z/my-project/agent-ctx/W*.md` (W15-SUMMARY.md = latest state)
- TCP↔WS proxy mini-service: `/home/z/my-project/mini-services/proxy` on :3001 (restarted by
  orchestrator this wave; check `curl localhost:3001/healthz` = "ok"; restart with
  `cd mini-services/proxy && nohup bun run dev > ../../agent-ctx/proxy-w16.log 2>&1 &` if dead)

## Ground Rules (MANDATORY)
1. Dev server ALREADY RUNNING on :3000. NEVER restart it, NEVER `bun run build`.
   After edits check `tail -20 /home/z/my-project/dev.log` for compile errors.
2. File ownership STRICT. Edit ONLY your OWNED FILES (below). Needed fix elsewhere →
   write it in "CROSS-TASK REQUESTS" section of your report.
3. No test files. No new npm packages.
4. TypeScript strict. `bun run lint` at end — fix errors in YOUR files only (report others').
5. Comments cite Java: `// Java: mindustry.graphics.X.method() L123`.
6. No indigo/blue UI colors (game's own Pal.java palette IS correct).
7. agent-browser: ALWAYS `--session <yourTaskId>`; close session when done.
8. Transient tool failures: retry a few times; report persistent infra failures.
9. PROGRESS PROTOCOL (user-mandated): create
   `/home/z/my-project/agent-ctx/<TASK-ID>-PROGRESS.md` IMMEDIATELY at start (task list,
   findings, file:line of each fix as you land it). Append as you go. If you run out of
   turns, the file lets a re-dispatched agent resume. DO NOT batch-write at the end.
10. Prefer verbatim Java ports over approximations. Verify EVERY fix live (agent-browser
    screenshot + reasoning, `z-ai vision` when visual). Static "should work" = not done.

## Verification Toolchain (user-space, proven)
```bash
agent-browser --session <ID> open http://localhost:3000/   # wait ~6s boot
agent-browser --session <ID> set viewport 960 540
agent-browser --session <ID> screenshot /home/z/my-project/agent-ctx/<ID>-shot.png
agent-browser --session <ID> console        # game logs
agent-browser --session <ID> eval "<js>"    # evaluate in page
z-ai vision -p "question" -i <shot.png> -o <out.json>   # VLM review of screenshots
```
- Mobile emulation: `agent-browser --session <ID> emulate mobile [--dpr 3]` then
  `open`/reload (viewport meta makes layout reflow).
- Game global `__game` (.scene, .Core…). Scene-tree probe (buttons/labels + absolute coords):
```js
const out=[];const walk=(el)=>{if(/^(TextButton|ImageButton|Label|CheckBox|Slider)$/.test(el.constructor?.name||'')){let p=el.parent,px=0,py=0;while(p){px+=p.x||0;py+=p.y||0;p=p.parent;}out.push({c:el.constructor.name,t:String(el.getText?.()??el.text??'').slice(0,24),x:Math.round(px+el.x+el.width/2),y:Math.round(py+el.y+el.height/2)});}el.children?.forEach(walk);};walk(__game.scene.root,0);JSON.stringify(out)
```
- Click at viewport coords: `mouse move x y` → `mouse down left` → `mouse up left`.
- Enter game: Play → Custom Game → map card → Play map. (Probe coords first.)
- Erekir campaign: Play → Erekir planet → sector. Serpulo campaign: Play → Serpulo.

## ROUND-9 USER ISSUES (verbatim intent, R9-#)
1. Mobile long-press placing ducts / box-selecting buildings: releasing finger does NOT end
   the gesture (placement/selection continues).
2. Mobile build-rotation arrow points OPPOSITE of actual placed rotation.
3. Deconstruction must have conditions — cores can't be deconstructed (Java canBreak).
4. Mobile: some content still overflows screen.
5. Mobile: some font rendering broken (e.g., main-menu version number); desktop fine.
6. While core-unit is mining, building should be blocked(?); and there is no beam/light from
   the ship (core unit) to the target building — Erekir build beam missing.
7. Power connection lines DISAPPEARED again (regression — was fixed in an earlier wave).
8. Mouse-wheel zoom randomly stops working.
9. No loading animation while the JS bundle itself loads (pre-boot blank).
10. Building hover status STILL incomplete (e.g., power node bars/status lines).
11. Erekir duct parallel-adjacent to an output building: FIRST duct tile's texture wrong.
12. Dragging a duct into another duct: vanilla has special handling (autotiler path).
13. Hover on building-under-construction: the text above is still too large.
14. Duct router placement preview looks wrong/weird.
15. Tank factory: unit-under-construction sprite drawn TOO BIG.
16. Unit cap always shows 0.
17. Command mode (unit command) very incomplete.
18. Multiplayer join always errors "已经连接。" (already connected) — smoking gun:
    `net-client.ts classifyNetError` maps 'connection is closed' → alreadyconnected (WRONG);
    also proxy was dead (orchestrator restarted it) — retest full flow.
19. Input field blinking caret misaligned with text end (caret x != text end x).
20. Mobile: tapping an input field does NOT open the soft keyboard (OS keyboard bridge).
21. Editor: half-finished map state is lost (no autosave/save-on-exit?).
22. Serpulo conveyor item textures TEARING (UV bleed?).
23. Map floor tile textures tearing (UV bleed / filtering).
24. Serpulo Chapter-1 (Ground Zero) sector: cannot unlock content above ("expand up to
    continue mission" prompt appears but progression never unlocks).
25. Conveyors / ducts / mobile / font rendering have MANY defects — full systematic re-audit
    (this wave's R1/R2/R4/V1 tasks).
26. Fix historical leftovers too (see W15-SUMMARY "Known remaining" below).
27. Continue porting remaining uncovered Java source (R5 coverage task).
28. Continue strict quality/coverage checks on already-ported code (R-tasks).

## W15 Known-Remaining (feed into fixes; R9-26)
- Multiplayer in-world sync after RegisterUDP handshake (A5).
- LegacySaveVersion (v1-3) world readers — old maps list but unplayable (R5 scope).
- Mobile ghost-queue lastPlaced drawPlace link previews (A1).
- MapPlayDialog Java mobile button branches; pathfindLine settings row (A1).
- Duct-parallel Erekir live screenshot pass (A2 + V1).
- R2 LOW leftovers: MapView grid/brush visuals, playtest gaps, resize-dialog quirks (A13).
- R1 GC polish: fogrenderer allocations (A13).
- W14 carried: C5 sector ring, Universe day/night, PlanConfigDialog, font_jp,
  4 blocks with no atlas -ui regions (A13).
- User R9 items map: 1,2,4,20→A1; 11,12,14,22,23→A2; 7→A3; 10,13,16→A4; 18→A5;
  17→A6; 6→A7; 19,9→A8; 3,21→A9; 24→A10; 15→A11; 8→A12; 5→R4(fonts)+A1(mobile).

## File Ownership Map (STRICT — conflicts reported, not edited)
- A1: src/game/mindustry/input/mobileinput.ts, input/gesturedetector.ts, ui/mobileui.ts,
  scene-act mobile branches (src/game/minecraft… no — src/game/arc/scene/scene.ts mobile
  branches + OS-keyboard bridge), src/app/layout.tsx viewport/meta
- A2: src/game/mindustry/world/blocks/distribution.ts, transport2.ts, world/autotiler*,
  world/draw.ts buildBlending callers, floor/tile UV (world/floor.ts, world/tiles renderer,
  graphics/renderers block/floor layers)
- A3: src/game/mindustry/world/blocks/powerblocks.ts, power2.ts, power-graph/laser render
  (graphics/renderers.ts power layer), LaserPower/BeamNode draw
- A4: src/game/mindustry/ui/blockinv.ts, hud.ts (status/unit-cap fragments), unit-cap calc
  (world/blocks/storage.ts core unitCap / teams data), construction-hover label size
- A5: src/game/mindustry/net/net-client.ts, net/joindialog (in dialogs.ts? locate),
  ConnectingOverlay; mini-services/proxy/** (its own repo, safe)
- A6: src/game/mindustry/input/commandmode* (new or existing), unit-command UI fragments
  (hud.ts command rect — coordinate with A4 via progress file), entities/units control AI
- A7: Erekir core-unit control: entities/unit cores, world/blocks/storage.ts core unit
  control (mine/build switching), unit build/mine beam rendering (graphics/units draw)
- A8: src/game/arc/scene/widgets.ts (TextField caret ONLY — R4 owns font metrics!),
  pre-JS loader: src/app/page.tsx static shell + boot/launcher.ts handoff
- A9: src/game/mindustry/input/inputhandler.ts (canBreak/tryBreakBlock ONLY),
  ui/dialogs-editor.ts, maps editor save flow (mindustry/editor or maps.ts)
- A10: campaign/sector unlock: game/*.ts (research.ts? campaign), ui/dialogs-campaign.ts,
  logic/mapobjectives.ts (sector expand objective), content/SerpsuPoles? (planet sectors)
- A11: src/game/mindustry/world/blocks/payloads.ts (Drawf.construct preview scale),
  world/draw.ts construct helpers if needed
- A12: input zoom: mindustry/input (desktopinput? inputhandler zoom path — SHARE with A9:
  A9 owns tryBreakBlock region ONLY; A12 owns zoom/scroll region), arc input wheel dispatch
- A13: leftovers: graphics/fogrenderer GC, Universe day/night (universe.ts), sector ring
  (dialogs-campaign — coordinate with A10), PlanConfigDialog, font_jp loading,
  4 blocks missing -ui regions (content/blocks-def.ts), MapView grid/brush
- R1: REVIEW-ONLY mobile stack (reports; may fix in files NOBODY owns this wave)
- R2: REVIEW-ONLY distribution/conveyor/autotiler stack
- R3: REVIEW-ONLY units.ts/payloads/net/blockinv
- R4: OWNS font stack: src/game/arc/graphics/font.ts, arc/util GlyphLayout, font loading/
  atlas (boot), mobile version-number font path
- R5: OWNS new files only (legacy save readers etc.) + coverage report
- V1: LIVE-COMPARE only (screenshots + VLM vs real-game references via image-search)

## Report Format → `/home/z/my-project/agent-ctx/<TASK-ID>.md`
1. Fixed/audited (file:line list, each with Java citation)  2. Java sources consulted
3. Evidence (screenshots + VLM verdicts)  4. Remaining gaps + CROSS-TASK REQUESTS
5. Verified-by commands (so orchestrator can re-run)
