# W11-R7 Progress — REVIEW of tutorial/objectives wiring (REPORT ONLY)

Task: Fresh-eyes review of A7/A7c/A7d-landed tutorial/objectives surface.
Scope: mapobjectives.ts, hud.ts mission label, game/logic.ts + core/state.ts hooks,
env-binding.ts setrule mapArea, dialogs-messages.ts, save round-trip risk.
No source edits. Output: agent-ctx/W11-R7.md.

## Milestones
- [t1] Read shared brief (all 4 addenda). Read mapobjectives.ts + Java MapObjectives.java side-by-side.
- [t2] Read TS mapobjectives.ts (1585L) + Java MapObjectives.java (1517L) in full. 13/13 objective types + 7/7 markers registered; noted add()/flatten diff, writeback design, QuadMarker gaps.
- [t3] Reading Java JsonIO.java L289-347, HudFragment L1081-1106, Logic.java L581-583, WorldLabelComp, Rules.java objectives/markers, Call.setMapArea, LMessage dialog.
- [t4] Verified env-binding setrule mapArea + lexecutor checkMapArea 1:1 vs LExecutor L1835-1888 (rules set + world.checkMapArea OK). FOUND: no renderer.updateAllDarkness equivalent — blockrenderer builds darkTex only on reload(); runtime mapArea change leaves stale darkness. Checking Onset processor usage + minimap thumb.
- [t5] dialogs-messages.ts reviewed vs UI.announce/HudFragment toast/Renderer L385-400: scheduleToast 1:1, marker pass 1:1 (eachRunning + stateMarkers, scaleFactor OK). Missing t.toFront() in announce update; minor.
- [t6] hud.ts objectives label block LANDED mid-review by A7d (file changed 16:47→17:03); re-read final state — 1:1 vs Java L1081-1106. CutsceneI env.input getter-only write bug found (HIGH). placedBlockCount team gate missing (MED). stateMarkers never reset (MED). saveio markers region {} stub (LOW). arc ObjectSet.equals verified → objectiveFlags conditional write correct; writeback key-order verified vs arc writeFields.
- [t7] tsc snapshot: only src error = dialogs-campaign.ts(1347) getLockedText (A6d's file, unrelated). Objectives surface compiles clean. Bundle keys verified (objective.*, onset.* ×24, gz.supplyturret). Onset raw rules JSON verified against TS parser (10 types, editorPos packing, parents DAG, team:3).
- [t8] WROTE FINAL REPORT agent-ctx/W11-R7.md.
