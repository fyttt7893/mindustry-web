# W18-A9 PROGRESS — canBreak editor save (Item 21 + R9-3)

## Task list
- [ ] Read shared brief (done)
- [ ] Verify W17 claims live: canBreak rules + editor playtest round-trip
- [ ] Java ground truth: MapEditor/MapEditorDialog/MapIO save flow semantics
- [ ] Java ground truth: canBreak call-sites (Build.validBreak, tryBreakBlock, MobileInput, BuilderComp)
- [ ] Implement editor WIP persistence 1:1 (Item 21)
- [ ] Verify canBreak live: desktop deconstruct core fails; editor mode core removal works
- [ ] Screenshots W18-A9-*.png
- [ ] lint own files
- [ ] Final report agent-ctx/W18-A9.md

## Findings log
(appended as work proceeds)

## Java ground truth (READ COMPLETE)
- MapEditor.java (445 L): NO autosave, NO modified flag. beginEdit(w,h) → blank stone 200x200 (called from MapEditorDialog.shown when !shownWithMap); beginEdit(Map) loads map+tags. reset() clears tags/op stack.
- MapEditorDialog.java:
  - L50 `saved` flag "//currently never read" — tryExit ALWAYS confirms.
  - shown() L290-305: if(!shownWithMap){ logic.reset(); state.rules=new Rules(); editor.beginEdit(200,200); } — fresh open = BLANK map (NOT last edited).
  - menu buttons L73-139: savemap/mapinfo/generate/resize/import/export/ingame/playtest/sectorgenerate/quit(+steam).
  - save() L395-442: name empty → infoDialog + "@editor.save.noname" error; builtin name → "@editor.save.overwrite"; else maps.saveMap(tags,false) → "@editor.saved" fade. menu.hide() always. Returns Map.
  - tryExit() L789-795: showConfirm("@confirm","@editor.unsaved") → OK → logic.reset(); hide(). bundle: "Are you sure you want to exit?\n[scarlet]Any unsaved changes will be lost."
  - playtest() L369-388: save() first, then playtestDialog.show(map, true) (resumeAfterPlaytest on quit).
  - resumeEditing() L316-324: playtest "Back" — shownWithMap=true, show(), restore lastSavedRules.
  - doInput L765-787: ctrl+z undo, ctrl+shift+z / ctrl+y redo, ctrl+s save, ctrl+g grid.
- MapView.java L94-97/L113-115/L134-137: resetSaved() on tool edits (touched/dragged/line).
- EditorMapsDialog.java (165 L): New Map → text input name → ui.editor.show() + editor.tags.put("name", text) (blank 200x200 via shown()); Import Map button; map entry info dialog → "@editor.openin" → ui.editor.beginEditMap(map.file).
- Maps.java saveMap L171-260: writes MapIO.writeMap(file, map) into customMapDirectory (finds same-name map → reuse file, else findFile(name)); map added to list, sorted.
- NO editor autosave/temp file anywhere in Java (searched backup|autosave|lastmap). Editor WIP is in-memory ONLY; explicit Save persists; Quit confirm discards.
- bundle: editor.saved=Saved! / editor.unsaved=确定要退出吗？[scarlet]所有未保存的更改将丢失。 / editor.newmap / editor.mapname=地图名称：

## canBreak ground truth (verified W16 citations, re-checked)
- Build.validBuild L316-320: tile!=null && block!=air && (block.canBreak(tile) && (tile.breakable() || rules.allowEnvironmentDeconstruct)) && tile.interactable(team) ✓ ported inputhandler.ts:2188, plans.ts:339, lexecutor.ts.
- tryBreakBlock L2342-2346 → breakBlock if validBreak ✓ inputhandler.ts:1961 (breakAt re-checks validBreak 1942).
- removeSelection L1870-1921: !flush → tryBreakBlock; flush → validBreak + queue selectPlans ✓ inputhandler.ts:3038-3066.
- drawBreakSelection L1682 → validBreak for brackets ✓ inputhandler.ts:4941.
- MobileInput L701 tap → validBreak before queueing break plan ✓ mobileinput.ts:769; L251-253 confirm → tryBreakBlock ✓ mobileinput.ts:1391. L420 drawOverSelect animScale (invalid → 0.6 shrink) — check port shared ghost pass.
- BuilderComp L190: !initialized && breaking → Build.validBreak before beginBreak ✓ plans.ts:395 (updateUnitBuilding), builder-ai.ts:156.
- CoreBlock.canBreak → state.isEditor ✓ storage.ts:283 + apply.ts:620. LogicBlock/Switch/Memory/Message → accessible() ✓ logicblocks.ts:1226+ / apply.ts:683-709.

## Our port current state (code read)
- Editor flow all present: EditorMapsDialog (New Map textinput→blank 200x200, Open In Editor→beginEditMap), menu (savemap etc. 1:1), save() → maps.saveMap (IndexedDB 'maps/'), tryExit confirm, playtest round-trip (W17), resumeAfterPlaytest, ctrl+s save.
- MISSING (item 21): WIP survives only in memory → page reload loses it (Java-app-quit equivalent, but web users expect session persistence → implement autosave-snapshot adaptation per mission).
- maps.ts: custom maps = Vars.customMapDirectory (Fi, IndexedDB?) — checking Fi backends next.

## RESUME (re-dispatch) — wiring landed
Predecessor had written the WIP snapshot helpers (dialogs-editor.ts 779-951) but
DIED BEFORE WIRING THEM (scheduleWipSnapshot/clearWipSnapshot/tryResumeEditorSession
had ZERO call sites; dialog beginEditMap(map, true) 2-arg call was a latent TS error).
Wired now (all in dialogs-editor.ts):
- MapEditor.mutate → scheduleWipSnapshot() [every tool edit + undo/redo; Java MapView.resetSaved MapView.java L94-137]
- MapEditor.beginEdit → clearWipSnapshot() [fresh blank session: no work to lose]
- MapEditor.beginEditMap → clearWipSnapshot() [session replace: Open In Editor/import/sector/playtest-resume]
- MapEditor.beginEditPixmap → schedule [imported image = unsaved work]
- MapEditor.generate → schedule; MapEditor.resize → schedule [crop/extend = work]
- SectorGenerateDialogImpl.apply success → schedule [both branches]
- MapInfoDialog name/description/author field callbacks → schedule [tag edits = work]
- MapInfoDialog rules/waves/processors/locales sub-dialogs → hidden() → schedule [rules edits live in state.rules, captured at write time]
- MapEditorDialogImpl.save() SUCCESS → scheduleWipSnapshot (NOT clear! Java save() hides only the sub-menu — MapEditorDialog.java L439 `menu.hide()` — editor STAYS OPEN; verified live source this session, see below)
- MapEditorDialogImpl.tryExit confirm → clearWipSnapshot() ["unsaved changes will be lost" stays literal]
- dialog beginEditMap(map, quiet=false) — quiet suppresses the "@editor.errorload" dialog for stale-WIP resume
- EditorMapsDialogImpl.show() → tryResumeEditorSession() first; resumed → hide() the map list (main-menu Editor entry; mainmenu.ts untouched — stays in owned file)
- pagehide + visibilitychange(hidden) → flush pending debounced write (reload-within-1s edge)
Java re-verified this session (mindustry/editor/MapEditorDialog.java):
- save() L395-442: tags surgery → maps.saveMap(editor.tags,false) → showInfoFade("@editor.saved"); name empty → infoDialog+error; builtin → handleSaveBuiltin; L439 menu.hide() ONLY (sub-menu) + saved=true + restore rules.editor. Editor remains open.
- tryExit() L789-795: showConfirm("@confirm","@editor.unsaved") → logic.reset(); hide().
- playtest() L377-389: save() → playtestDialog.playListener=this::hide; show(map,true).
- resumeAfterPlaytest(map) L370-372: beginEditMap(map.file).

## R4 re-dispatch — code state audit (all landed, bce5da4 + W17 commits)
- WIP snapshot wiring ALL present in tree (committed bce5da4, dialogs-editor.ts):
  scheduleWipSnapshot on mutate/beginEditPixmap/generate/resize/sector-generate/
  MapInfo fields + sub-dialogs hidden/save-success; clearWipSnapshot on beginEdit/
  beginEditMap/tryExit-confirm; tryResumeEditorSession on EditorMapsDialogImpl.show;
  pagehide+visibilitychange flush; quiet beginEditMap 2-arg. NOTHING uncommitted to
  dialogs-editor.ts (git diff HEAD clean — earlier agents' work was committed).
- inputhandler.ts uncommitted diff = A1's animScale item-34 work (NOT canBreak);
  canBreak sites all verified in tree: 2090 breakAt / 2110 tryBreakBlock / 2336-2342
  validBreak (Build.java L316-320) / 3198+3208 removeSelection / 3361 workPlan /
  5131 drawBreakSelection. plans.ts:337 team-param validBreak + 395 breaking init;
  builder-ai.ts:155. mobileinput.ts:770 (Java L701), 1384 (Java L251-253).
  storage.ts:297 coreCanBreak=state.isEditor (CoreBlock.java L172-175);
  logicblocks.ts:1234/1249 logicCanBreak/logicAccessibleCanBreak (L114-121).
- resumeAfterPlaytest (W17-A12) at dialogs-editor.ts:3924 → beginEditMap(map) 1:1.

## R4 LIVE verification log (agent-browser --session W18-A9, 960x540)
