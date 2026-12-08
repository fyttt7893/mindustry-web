# W12-A5 Cursor System — Progress Log

Task: Implement Mindustry's full cursor system 1:1 (round-6 complaint #6: "the mouse cursor never changes").

Ownership (per W12-SHARED-BRIEF):
- NEW `src/game/arc/graphics/cursor.ts` (arc Cursor/SystemCursor/Graphics.cursor/restoreCursor)
- `src/game/input/inputhandler.ts` — cursor state machine section ONLY (A8 owns placement sections)
- `src/game/ui/ui.ts` — cursor fields (drill/unload/target/repair cursors)
- Boot wiring (launcher.ts cursor preload)
- Scene-level hand cursor on UI hover (arc scene equivalent)

Approach: DOM CSS cursors — convert each PNG in public/assets/cursors/ to a data URL,
`element.style.cursor = url(...) X Y, fallback`. Hotspot from arc backend semantics (verify).
DesktopInput per-frame cursor resolution ported verbatim (L840-900 chain).

## Milestones

### 2025-06-14 (analysis complete — Java ground truth)
- **Hotspot**: arc `Graphics.newCursor(String)` (Graphics.java L270-275) passes `p.width/2, p.height/2` → **ALL vanilla cursors (incl. arrow) have CENTER hotspot** (SDL backend L252-256 uses verbatim). Our 64x64 sprites → hotspot (32,32). cursorScale()=1 (Fonts.java L60-62) so the scaled/outline overloads are dead code in vanilla.
- **System cursor overrides**: Fonts.loadSystemCursors (Fonts.java L51-58, called ClientLauncher.setup L154) sets arrow/hand/ibeam to custom sprites + restoreCursor().
- **Game cursors**: UI.java L86 + L151-154 (loadSync) — drill/unload/target/repair.
- **Scene hand cursor**: NOT Element/Scene-level — per-widget listeners: Button.java L95 + Slider.java L54 add HandCursorListener (enter→cursor(hand), exit→restoreCursor(), disabled/invisible check L25+L41-43); TextField.java L105 IbeamCursorListener. Our port's equivalents live in arc/scene/widgets.ts (currently raw CSS 'pointer'/'default'/'text' via requestCursor — replaced, see below).
- **DesktopInput machine**: L125-126 drawTop reset; L503-507 dead/locked→arrow; L516-525 apply gate `!scene.hasMouse() && !ui.minimapfrag.shown()` + changedCursor; L846-892 chain (build.getCursor → repair → placing-hand → canMine-drill → command-target → getPlan-hand → canTapPlayer-unload). BuildingComp.getCursor L1689-1691 default = `configurable && interactable ? hand : arrow`; overrides: ConstructBlock L198-200 (always hand if interactable), Door L138-140, Message L167, Logic L467, Reconstructor L193, LandingPad/Accelerator/LaunchPad (not ported).
- Port state: canMine/canRepairDerelict/canTapPlayer/isPlacing/selectPlans/commandMode/selectedUnits/mouseWorld/playerUnit all exist in inputhandler.ts; getPlan + selectedEnemyUnit MISSING (ported as part of cursor section); no fog-of-war (inFogTo skipped, documented); no input locks (locked()=false).
- Coordination: A8 (progress file checked, no milestones yet) owns inputhandler placement sections; my cursor section is self-contained (fields near commandMode, updateCursorType+apply after pollInput dispatch in update(), drawTop reset at top of drawOverlays()).

### 2025-06-14 unit 1 — NEW src/game/arc/graphics/cursor.ts (arc Graphics cursor API)
- Cursor interface, SystemCursor (6 names + sprite override `.set()`), `cursor()`/`restoreCursor()` with Java-identical lastCursor dedupe, `newCursor(filename, scale, fallback)` → CSS `url(dataURL) 32 32, keyword` on the canvas element (keyword fallback until the fetch resolves), `attachCursorElement(el)` boot wiring. Cited Graphics.java L252-305/L363-389, SdlGraphics L252-284.

### 2025-06-14 unit 2 — ui.ts (Fonts + UIImpl)
- Fonts singleton: +`cursorScale()` (Fonts.java L60-62) and `loadSystemCursors()` (Fonts.java L51-58: arrow/hand/ibeam sprite overrides + restoreCursor).
- UIImpl: +drillCursor/unloadCursor/targetCursor/repairCursor fields (UI.java L86), created in `load()` (UI.java L151-154 loadSync position).

### 2025-06-14 unit 3 — boot/launcher.ts
- doBootGame: `attachCursorElement(canvas)` + `Fonts.loadSystemCursors()` right after Core.graphics init — ClientLauncher.setup L154 position ("cursor appears immediately upon startup"; the loading screen itself gets the custom arrow).

### 2025-06-14 unit 4 — arc/scene/widgets.ts (scene-level hand/ibeam cursors — the task's "scene system must do the same" item)
- Button constructor listener + Slider constructor listener: requestCursor('pointer'/'default') → HandCursorListener port (Button.java L95 / Slider.java L54; HandCursorListener.java L22-39): enter → `setCursor(SystemCursor.hand)` unless disabled/invisible self-or-ancestor (L25 + L41-43, via new local `handCursorDisabled()` helper using element.ts `isDisabledElem` + parent recursion); exit → `restoreCursor()`.
- TextField.initialize: 'text'/'default' → IbeamCursorListener port (TextField.java L105; IbeamCursorListener.java L9-22): enter → ibeam when targetActor.visible, exit → restoreCursor.
- ONLY the cursor lines of these three listeners were touched — no other widgets.ts changes. `WebGraphics.requestCursor` is now dead code (left in place — file not owned).

### 2025-06-14 unit 5 — input/inputhandler.ts (DesktopInput cursor state machine — A5 section)
- Fields: `cursorType` (DesktopInput.java L32-33) + private `changedCursor` (L64), after selectedUnits.
- update(): apply gate after the pollInput dispatch (Java L503-525): `updateCursorType()` then `!overUI && !minimapfrag.shown()` → setCursor every frame + changedCursor=..., else cursorType=arrow + one-shot reset.
- drawOverlays() top: drawTop reset (Java L125-126).
- New section `-- cursor (DesktopInput cursor state machine; A5 owns this section) --` between update() and the mouse-handling section: `updateCursorType()` (L846-892 chain verbatim: build.getCursor / repairCursor / placing-hand / drillCursor via canMine / targetCursor via command-mode canAttack incl. UnitComp.canTarget L508-510 / hand on getPlan / unloadCursor via canTapPlayer; dead→arrow L503-507), `buildCursor()` (BuildingComp.getCursor L1689-1691 default + ConstructBuild override ConstructBlock.java L198-200 + duck-typed getCursor() hook for other blocks), `selectedEnemyUnit()` (InputHandler.java L2182-2194, group iteration instead of quadtree, no fog), `getPlan()/getPlanRect()` (InputHandler.java L1634-1669 — was MISSING in the port, also generally useful; A8 may reuse).
- Deviations (all commented in code): no fog of war (inFogTo → true), no cutscene input locks (locked() → false), quadtree → group iteration, pollInputPlayer-skip-over-UI compensated by updateCursorType running from update() directly.

### 2025-06-14 verification
- `bunx tsc --noEmit`: clean for src/** (only pre-existing agent-ctx/*.ts errors).
- `bun run lint` (1/2 used): clean.
- Static order analysis vs vanilla frame loop (SDL: drain input → module update): our DOM-event → update → act order yields the SAME stable states (hand persists over buttons when previous cursor was arrow; one-shot arrow reset when a game cursor was active — both vanilla-exact emergent behavior). In menu, control.update early-returns → hand/arrow fully scene-driven, like Java (Control.java L704 gates input.update on isGame).
- Java citations re-verified: Button.java L95 / Slider.java L54 / TextField.java L105 confirmed on disk.

## Remaining work
- OPTIONAL per-block getCursor overrides via the duck-typed hook (patches in W12-A5.md report for orchestrator): DoorBuild (defense.ts, Door.java L138-140), Message/Logic builds (logicblocks.ts, MessageBlock.java L167-169 + accessible() L64-66, LogicBlock.java L467-469), Reconstructor (units.ts, Reconstructor.java L193-195). LandingPad/Accelerator/LaunchPad not ported (apply.ts gap).
- Vanilla attaches HandCursorListener to some non-Button images (DatabaseDialog L200, HudFragment L610, BlockInventoryFragment L158, PlayerListFragment L120, LCanvas L429, StatValues L214, MapImagesView L253, MapObjectivesDialog L601/633) — per-file concerns for their owners; pattern: `addListener(enter → setCursor(SystemCursor.hand) unless disabled, exit → restoreCursor())`.
- Browser verification (A5 is static-only): hover states — menu buttons (hand sprite), world (arrow sprite), ore with alive unit (drill), placing block (hand), schematic ghosts (hand), construction site (hand), command mode over enemy (target), paused dialog (arrow).

