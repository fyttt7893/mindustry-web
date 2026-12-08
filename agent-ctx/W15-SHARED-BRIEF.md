# W15 Wave Shared Brief (round-8 user feedback) — READ FIRST, ALL AGENTS

## Project state
- Mindustry v159.7 1:1 browser port. Next.js 16 + React 19, ALL game code client-side under `src/game/**`
  (`arc/` = engine port, `mindustry/` = game). Only user-visible route `/` (src/app/page.tsx). ~150k LOC.
- W8–W14 landed (read `agent-ctx/W14-SUMMARY.md` first — lists VERIFIED-CORRECT items you must NOT
  "fix" again: fonts/bundle keys/cursors/minimap/tech-tree elbows/3D planets/tutorial engine/world
  processors/BuildBlock construction/turret DrawParts/fog-of-war/GlyphLayout CJK verbatim port/
  database 1:1/launch anim (W14-A3)/mobile input 1607 LOC + mobile UI wiring).
- Java reference (READ-ONLY): `/home/z/mindustry-ref/mindustry/core/src/mindustry/**` (v159.7)
  + `/home/z/mindustry-ref/arc/arc-core/src/arc/**` (exact commit 208a754044).
- Assets: `public/assets/**` (atlas png + .atlas txt, fonts, bundles incl. bundle_zh_CN.properties, 114 maps .msav).
- Dev server IS RUNNING on :3000. NEVER restart it, NEVER `bun run build`. Check
  `tail -25 /home/z/my-project/dev.log` after edits (Turbopack auto-reloads in ~2-5s).

## Round-8 user complaints (this wave's priority — 20 items, mapped to agents)
1. **Core launch/landing animation renders EVERY frame — must ONLY render during actual launch.**
   W14-A3/A3b landed `game/launchanim.ts` (938 LOC). Symptom: the launch/landing cutscene visuals
   (fade/thrust/fly-in) draw constantly instead of only while a launch is in progress. Audit every
   draw/update gate vs Java `Control.java` win/launch sequence + `SectorCutscene`/landing code;
   find the missing state gate. → **W15-F1**.
2. **Item conduits/ducts running PARALLEL and flush against an output building render wrong**
   (Erekir ducts adjacent to a block's output). Compare `world/blocks/transport2.ts` duct draw
   with Java `Duct.java`/`DuctRouter.java` + `ItemBridge`/`ArmoredConveyor` blends & masks. → **W15-F2**.
3. **Serpulo CONVEYORS broken: items inside NOT displayed + wrong textures.** Java `Conveyor.java`
   draws items via `Draw.color()/ItemImage` at `cwrite` positions with blend logic (len/spacing);
   textures: conveyor has animated frame regions (`-0..-3` belt frames + `-edge/-corner` blends).
   Check atlas region naming vs Java `Blocks.conveyor` variants, `Conveyor.draw()` item positions
   (itemSpace 8, cwrite smooth), and that items render at all. → **W15-F2**.
4. **When placing a building, the requirement "xxx/xxx" text wraps to MULTIPLE lines — must be one line.**
   Java `PlacementFragment.java`/`HudFragment` build bar: `reqText`/`reqDisplay` uses
   `Fonts.def` (or outline font) and a fixed-width layout; compare wrap/truncate/width. → **W15-F3**.
5. **Tech tree node HOVER icons wrong.** `ui/dialogs-techtree.ts` hover tooltip: icon + name + cost
   (Java `ResearchDialog.java` `nodeInfo` tooltip, hovering a node shows icon/name/description/cost).
   Verify icon region, size, layout vs Java L466-520 + `Styles` tooltip. → **W15-F4**.
6. **Tank factory (坦克制造厂 — Erekir tank refabricator / unit factories) renders wrong AND can't
   accept items or produce units.** `world/blocks/units.ts` (343 LOC — likely too thin): Java
   `UnitFactory.java` + `Reconstructor.java` — acceptItem checks `plan` + stack, production timer,
   `UnitFactory.buildUnit`/spawn payload or unit, `draw()` = region + frame layer + spawn animation
   (`unit.build)`  progress). Check both Serpulo ground/naval/air factories and Erekir
   fabricator/refabricators. → **W15-F5**.
7. **Cannot click a building (core/factory/drill/conveyor) to view its stored resources.**
   Java: tapping a block sets `InputHandler.tileQuery`/`blockQuery` → `ui.hudfrag` shows
   `BlockInventoryDisplay` (block name + icon grid of stored items/liquids, top-left) — see
   `HudFragment.java` `blockinv` label + `BlockInventoryDisplay.java`. Our port: inputhandler
   tap-select likely only selects for config/destruction. → **W15-F6**.
8. **Power node & similar buildings' STATUS display incomplete.** Java: selected/hovered block info
   bar shows `block.status(building)` icons (power missing, no output, etc. — `Block.status()`
   returns `Status` enum, drawn in `BlockInventoryDisplay`/`TileQuery` bottom bar). → **W15-F6**.
9. **Drag-line placement rotation should follow the drag direction; mouse wheel should ALSO rotate.**
   Java `InputHandler.java`: line-mode placement (`lineMode`, `getTranslate`...) computes rotation
   from drag vector (dominant axis); wheel = `Inputs.scroll` → rotation +/- (desktop
   `DesktopInput`/`InputHandler.java` scroll handler rotates `rotation` 90° per notch, inverts
   with `flipRotation`/shift). Port: check inputhandler scroll handling exists at all. → **W15-F7**.
10. **Beam node / power node drag behavior must differ (line placement draws link previews).**
    Java: while dragging power blocks, `drawPotentialLinks`/`powerGraph` preview + line placement
    rules differ per block (`Block.isLinePlace`? conveyors/ducts/power nodes = line blocks; other
    blocks drag = rubber-band single placement). → **W15-F7**.
11. **Turbine condenser / core etc. must have PLACEMENT CONDITIONS.** Java `Block.canPlaceOn`/
    `BasePlan` — TurbineCondenser requires vent floor beneath (`TurbineCondenser.java`
    `canPlaceOn` → `tile.floor().attributes`/vent), core has placement restrictions (adjacent/
    spacing), Erekir blocks on erekir floors only. Audit ALL blocks' canPlaceOn vs Java. → **W15-F8**.
12. **Build-mode hover info font too big (or wrong font).** The hover/selected block info popup
    (block name + requirements) — Java uses `Fonts.def` small/outline. Compare pixel size/spacing
    with Java `PlacementFragment` `hover`/`rebuildTopTable` — note W14's font raster is now
    bit-exact, so a size delta means the port passes a wrong font size/scale. → **W15-F3**.
13. **Join game barely implemented; proxy can't connect.** Investigate vanilla `JoinDialog.java`
    (IP connect, community servers list, LAN). Browser CANNOT do UDP/TCP — vanilla's own GWT/html
    target behavior is the ground truth (`modules/` html? if absent — match UI 1:1 + vanilla-identical
    failure UX). Implement UI parity + honest, vanilla-identical connect attempt/fail. → **W15-D1**.
14. **Map editor should NOT open directly into the editor main body.** Verify vanilla flow FIRST
    (Java `MapEditorDialog.java` `show()` — what appears on open: last map? welcome dialog? create
    dialog?). Our port opens straight into editor canvas. Diff and fix. → **W15-F9**.
15. **Cannot ENTER custom game maps.** Play → Custom Game → map card → (map info dialog → Play) —
    flow stalls somewhere. Trace `dialogs.ts`/load dialog custom-game flow vs Java
    `CustomGameDialog`/`MapsDialog`/`LoadDialog` + `Control.playMap`. → **W15-F10**.
16. **Settings → Data tab incomplete.** Java `SettingsMenuDialog.java` Data section: clear research,
    clear campaigns, export/import saves?, open data directory, crash logs, etc. Match visible
    rows 1:1 (browser-inapplicable rows: match the vanilla html/GWT target's hiding rules if they
    exist, else keep the row with a vanilla-style disabled behavior). → **W15-F10**.
17. **Map editor "confirm exit" dialog UI broken.** `dialogs-editor.ts` exit-confirm — compare with
    Java editor `showExit`/discard-confirm dialog (button text, sizes, layout). → **W15-F9**.
18. **Mobile UI SCALING wrong.** Execute W14-R4 plan item **M2b**: Scl mobile formula
    (density=devicePixelRatio), boot-time `Scl.set`, font raster ×Scl — desktop must stay
    pixel-identical (diff-gate). → **W15-M1**.
19. **Mobile: many building buttons unclickable, cannot build.** Execute W14-R4 plan items
    **M0** (input.ts drain() pointer-0 fix + viewport meta), **M1b** (GestureDetector port),
    **M1c** (inputhandler mobile branches: playerSelectRange, ignoreLineRotation, updateMovement),
    plus M2c/M2d/M2e/M3/M4/M5 UI wiring. Read `agent-ctx/W14-R4.md` plan in full. → **W15-M1 + W15-M2**.
20. **CI must build a standalone Release Build artifact.** ORCHESTRATOR task — agents IGNORE.

0. **GitHub push** — ORCHESTRATOR task (public repo github.com/fyttt7893/mindustry-web). Agents:
   do NOT commit/push anything.

## Carried from W14 (do not lose; fix if your task touches the area)
- W14-R4's W15-M0..M5 mobile plan — executed this wave by M1/M2 (read `agent-ctx/W14-R4.md`).
- Landing cutscene live-visual capture (static-verified only) — B2 re-attempts.
- R2c/R5/R6/R7 INFO leftovers; F7's ui.ts markupEnabled pair-patch; R1-L10 applyEllipsis.
- Fog: dynamic-pass white-color assumption browser check; derelict filter groups.ts; unit
  indicators/player names over fog.
- W12 carried: C5 sector ring (Sector model + Perlin), C6-under flushZUpTo, Universe day/night,
  PlanConfigDialog, font_jp (ja locale).
- 4 blocks with no atlas region at any chain step (spirit-fabricator, graphene-press,
  reinforced-junction, reinforced-duct-router) — atlas-extraction gap; F5 checks whether its task
  intersects.
- Tech tree connecting lines: W13 landed L-shaped elbows, live-verified — do NOT re-change unless
  F4 finds the hover work requires it.

## Ground rules (MANDATORY, unchanged)
1. TypeScript strict. `cd /home/z/my-project && bunx tsc --noEmit 2>&1 | head -30` after each
   coherent unit (ignore pre-existing agent-ctx/* + skills/ errors). `bun run lint` AT MOST ONCE
   per agent, fix only YOUR files.
2. NO test files. NO new npm packages. Do NOT restart the dev server. Do NOT `bun run build`.
3. File ownership STRICT (matrix below). Section-level ownership for shared files. Cross-file
   one-liners outside ownership: write the EXACT patch in your report — do NOT edit.
4. 1:1 standard: cite Java as `// Java: <File>.java L<line>`. Port math VERBATIM (same constants,
   same order) — do not "improve". Replicate vanilla quirks.
5. agent-browser ONLY for BROWSER-marked agents (`--session <id>`, close when done). Others:
   static verification + note. Hard limit 2 concurrent browsers on this 4GB box.
6. Transient tool failures: retry 2-3x, then continue and note it.
7. PROGRESS LOG (user-mandated): FIRST ACTION create
   `/home/z/my-project/agent-ctx/W15-<ID>-PROGRESS.md`; append a milestone after EVERY coherent
   unit (what's done, files touched, exact next step). If context runs out, a successor resumes
   from this file — keep it current, it matters more than polish.
8. Final deliverable `/home/z/my-project/agent-ctx/W15-<ID>.md`, max ~60 lines: `## What changed`
   (files + LOC), `## Java citations`, `## Self-check` (tsc/lint), `## Remaining` (+ exact
   cross-file patches for the orchestrator).
9. Keep scope SMALL (~100-120 tool calls). Finish + verify the highest-value slice fully rather
   than half-fixing everything; leave precise Remaining instructions.

## Ownership matrix (section-level)
| Agent | Track | Browser | Owns (files/sections) |
|---|---|---|---|
| W15-F1 launch-anim-gate | fix | no | `game/launchanim.ts`, `game/logic.ts` win/launch trigger sections, renderer cutscene hooks |
| W15-F2 transport-render | fix | no | `world/blocks/transport2.ts` draw sections, `graphics/` conveyor/duct draw helpers |
| W15-F3 build-ui-text | fix | no | `ui/hud.ts` PlacementFragment/build-bar sections (req text, hover info); report patches for font.ts/widgets.ts |
| W15-F4 techtree-hover | fix | no | `ui/dialogs-techtree.ts` hover/tooltip sections |
| W15-F5 unit-factory | fix | no | `world/blocks/units.ts`, `world/blocks/payloads.ts` factory sections |
| W15-F6 block-query | fix | no | `inputhandler.ts` tileQuery/blockQuery/tap-select sections, `ui/hud.ts` BlockInventoryDisplay sections, `world/block.ts` status() sections |
| W15-F7 placement-interact | fix | no | `inputhandler.ts` desktop line-mode/rotation/scroll sections, arc input scroll plumbing |
| W15-F8 place-conditions | fix | no | `world/blocks/*` canPlaceOn sites (turbine condenser in heat/production), `world/block.ts` canPlaceOn/validPlace sections |
| W15-F9 editor-flow | fix | no | `ui/dialogs-editor.ts` (open flow + exit confirm) |
| W15-F10 customgame-data | fix | no | custom-game map entry flow (dialogs.ts sections), settings Data tab (dialogs.ts sections) |
| W15-M1 mobile-input | fix (opus) | no | `arc/input/input.ts` drain, NEW `input/gesturedetector.ts`, `inputhandler.ts` mobile branch points, `arc/math` Scl + `font.ts` raster ×Scl, `app/layout.tsx` viewport meta |
| W15-M2 mobile-ui | fix | no | `ui/hud.ts` mobile sections, `ui/mobileui.ts`, `ui/dialogs-techtree.ts` mobile sections, `ui/mainmenu.ts` buildMobile, `ui/dialogs.ts` settings mobile + scene act mobile branch |
| W15-D1 join-net | investigate+fix | no | `ui/dialogs.ts` JoinDialog sections, net plumbing; report bigger options |
| W15-R1 w14-review | review | no | REPORT ONLY — W14-landed: launchanim.ts, fogcontrol/fogrenderer, font.ts GlyphLayout engine, block icon chain, F6 consumers |
| W15-R2 editor-maps-review | review | no | REPORT ONLY — dialogs-editor.ts + custom-game/load flow + .msav loading + never-reviewed areas |
| W15-R3 mobile-review | review | no | REPORT ONLY — mobileinput.ts + W14-M2b mobile UI landing fresh-eyes |
| W15-B1 mobile-e2e | browser | YES (1st) | touch-emulation E2E: items 18/19 symptoms + evidence, feeds M1/M2 |
| W15-B2 desktop-e2e | browser | YES (2nd) | desktop before-state evidence for items 1-12, incl. landing-cutscene capture retry |

## Interaction toolchain (proven, user-space CLI)
```bash
agent-browser --session <ID> open http://localhost:3000/     # wait ~8s for boot
agent-browser --session <ID> set viewport 1280 800
agent-browser --session <ID> screenshot /home/z/my-project/agent-ctx/W15-<ID>-<name>.png
agent-browser --session <ID> console            # game logs
agent-browser --session <ID> eval "<js>"        # scene probe
z-ai vision -p "question" -i <shot.png> -o <out.json>
```
- Scene probe (visible text elements, absolute coords):
```js
(()=>{const out=[];const walk=(el)=>{if(!el.visible)return;const t=el.getText?String(el.getText()):'';if(t.length>2){let p=el.parent,px=0,py=0;while(p){px+=p.x||0;py+=p.y||0;p=p.parent;}out.push({t:t.slice(0,50).replace(/\n/g,'|'),x:Math.round(px+el.x),y:Math.round(py+el.y),w:Math.round(el.width),h:Math.round(el.height)});}el.children?.forEach(walk);};walk(__game.scene.root,0);return JSON.stringify(out.slice(0,40))})()
```
- Enter game: Play(243,225) → Custom Game(473,365) → first map card (~215,217) → Play(748,668)
  → wait ~6s. Mobile: open `http://localhost:3000/?device=mobile`.
- `__game` globals; NEVER `for..in` over `__game` (wedges the page). Filter `el.visible` when
  probing (hidden dialogs stay in the scene tree).

## Known pitfalls from previous waves
- Fast Refresh mid-game can black-screen (dev-only; reload page to recover).
- Do not regress: font glyph integer rounding, pointer-0 mouse pinning, BranchTreeLayout,
  env-binding lazy getters (TDZ boot crash), tech-tree elbow `(x1,y1)→(x2,y1)→(2,y2)`, lexecutor
  round-trip, water-shader EffectBuffer, cursor state machine, research pool banks, GlyphLayout
  wrap engine (W14-A2e verbatim port — treat as FROZEN except via report patch), fog FBO pipeline.
- `dialogs-info.ts`/`inputhandler.ts`/`hud.ts` are huge — read sections, not whole files.
- zh_CN bundle: `public/assets/bundles/bundle_zh_CN.properties`.
- Dev server OOM'd in W11 from >2 parallel browsers — respect the browser policy.
