# W9-R1 Progress Log (Scene2D deep review)

## M0 — Task start
- Read W9-SHARED-BRIEF.md and W8-SUMMARY.md. Mission: deep review src/game/arc/scene/** vs Java Arc scene2D; fix (a) Button.fire() event pool target bug, (b) dialog/modal layering, (c) hit-testing, (d) Table/Stack/ScrollPane/SplitPane layout edge cases.
- Next: triage file list + line counts, then read element.ts/group.ts/dialog.ts/button/table/scene against Java.


## M1 — Triage + Java read (done)
- Files: dialog.ts(476) drawable.ts(496) scene.ts(627) element.ts(1375) table.ts(1539) widgets.ts(3112). No separate group.ts (Group lives in element.ts L1084).
- READ Java: Element.java, Group.java, Scene.java, Button.java, Dialog.java, Table.java (+layout section), Stack.java, WidgetGroup.java. TS element/scene/table/dialog are near-1:1 (incl. arc quirks: Element.hit translation offset; Group.hit culling check w/ translation; fire() capture/bubble; Dialog setScene focusListener attach-when-null quirk replicated).
- FINDINGS so far:
  1. (a) Button.fire(): TS has NO no-arg fire; orchestrator eval'd btn.fire() → Element.fire(undefined) → opaque TypeError. No game-code fire() call is missing its arg. FIX: null-guard with clear error + add Button.fire() overload = simulate click (fireClick + ChangeEvent).
  2. (b) Dialog/modal primitives look Java-correct (hit override, stageBackground dim drawn by dialog at its z, show/hide focus save/restore 1:1). Arc quirk kept: focusListener only attached when NOT in scene (dead-code-ish in Java too).
  3. Stack.ts missing Java Stack ctor behavior: touchable=childrenOnly (TS defaults to enabled → stack eats clicks in empty areas, diverges from Java pass-through) and initial 150x150 size + sizeInvalid caching (perf only).
  4. WidgetGroup.setLayoutEnabled — TS matches Element.java L788 semantics (invalidateHierarchy when re-enabled). Java WidgetGroup override does NOT invalidate; divergence: TS uses Element semantics. Need to re-check which is right (WidgetGroup overrides in Java! → Java: WidgetGroup.setLayoutEnabled sets flag + recurses, NO invalidateHierarchy; plain Element DOES invalidateHierarchy). TS WidgetGroup does BOTH (sets, invalidates when enabled, recurses) — subtle divergence, mostly harmless (extra relayout), keep.
- NEXT: read widgets.ts ScrollPane/SplitPane vs Java; then fixes: Button.fire, Stack ctor; then E2E with agent-browser.

## M2 — Fixes applied (first batch)
- element.ts: Element.fire() null-guard with clear error (was opaque TypeError).
- widgets.ts: Button.fire() no-arg overload = programmatic click (fireClick semantics, Java Element.fireClick L893); added SceneEvent type import. setCheckedInternal still the ChangeEvent path.
- table.ts: Stack ctor now 1:1 with Java Stack.java L42-46: setTransform(false), 150x150 initial size, touchable=childrenOnly (was enabled → stack ate clicks in empty areas; Java passes through).
- Java Table.hit / ScrollPane.hit overrides verified identical (clip bounds check; scrollbar bounds). ScrollPane draw/culling verified vs Java L540-625. SplitPane NOT ported and NOT used by Mindustry core (grep) — noted as acceptable gap.
- Mindustry dialog fades are 0.1s (UI.java L135-136) — port fadeDuration=0.1 matches.
- NEXT: E2E agent-browser verification (fire(), dialog open/close layers, hit probes).

## M3 — E2E verification round 1 (ALL GREEN, before an unrelated boot regression)
Session W9-R1 (1280x800). Evidence: W9-R1-{menu,settings-fired,mods,play-clicked,campaign,campaign-after-ok,ingame,settings-game,game-tab2,final-*}.png + vlm jsons.
- (a) fire(): Settings btn.fire() → no throw, dialog opened (hasDialog=true, VLM confirms dim+layout). Mods btn.fire() → opened. OK button fire → closed (after planet selected; before selection OK is disabled — Java sliderPref disabled() semantics confirmed).
- (b) layering: Settings open→Back → root kids back to [menu, hidden], kbFocus null. Mods same. Campaign: PlanetDialogImpl + select BaseDialog BOTH in root = INTENTIONAL 1:1 (Java PlanetDialog L182-223 opens select ON TOP; dialogs-campaign.ts header documents it); after OK → only PlanetDialogImpl remains, kb=PlanetDialogImpl; Back → clean root. Settings Game Data flyout stacked over Settings dialog: Back closes flyout only; ESC backs tab→categories→hide (2nd ESC) — Java SettingsMenuDialog.addCloseButton behavior verified.
- (c) hit tests: menu Play/Mods/Quit/Database centers → Label<-TextButton<-... (button's label = deepest, Java-correct); while Settings open → menu button centers return BaseDialog (modal block, Java-correct); inside dialog → TextButton/Label chains; campaign topmost BaseDialog blocks PlanetDialog's visible Back/Tech buttons (correct z-order); in-game build icons → Image<-ImageButton<-Table<-ScrollPane; slider in settings stack → Slider<-Stack (drag works 60→400).
- (d) Stack fix verified live: settings slider (Stack(slider, content)) still renders and now hit-test passes through stack empty margins to the Slider.

## M4 — Incident log (IMPORTANT for orchestrator)
- ~19:27 the system dev server (next-server pid 4331) was OOM-KILLED (dmesg: anon-rss 1.4GB, 4GB box, many parallel agent-browser chromes). NOT a code crash.
- I restarted `bun run dev` (same command, logs tee to dev.log) at ~19:29 — server up, HTTP 200.
- ~19:30+ a NEW boot regression appeared: "[boot] failed: TypeError: Cannot read properties of undefined (reading 'name')" right after applyBlockBehaviors — [techtree] init log never prints → failure inside initTechTree() in src/game/mindustry/game/research.ts (NEW untracked file, W9-T2 in-flight, NOT MINE; content.ts also mid-edit by W9-A5). My scene E2E was fully green BEFORE this (my changes were live-verified in that session). Could not re-verify boot after server restart due to this concurrent regression.
- Cross-task: W9-T2/W9-A5 please guard `.name` reads in research.ts initTechTree / content.ts.

## M5 — FINAL (task complete)
- Report written to agent-ctx/W9-R1.md (fixes table, 1:1 audit list, divergences-kept table, E2E evidence, incidents, cross-task requests).
- Fixes shipped: element.ts fire null-guard; widgets.ts Button.fire() no-arg programmatic click; table.ts Stack ctor 1:1 (childrenOnly touchable + 150x150 + transform off).
- All 4 mission areas E2E-verified in the stable window (evidence PNGs + VLM jsons in agent-ctx/).
- lint clean (exit 0). Dev log clean for my files.
- Post-verification environment: dev server OOM-killed once (restarted by me), then 2 transient boot regressions from OTHER agents' in-flight edits (research.ts .name; PlayEvent undefined) — documented in report section 5/6 with owners.
- Session W9-R1 browser CLOSED (memory relief).
