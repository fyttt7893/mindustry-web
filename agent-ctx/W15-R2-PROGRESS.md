# W15-R2 PROGRESS — editor/maps/save-loading REVIEW (REPORT-ONLY, zero src edits)

Scope: dialogs-editor.ts vs MapEditorDialog/MapEditor/EditorTool/MapView/EditorTile; .msav load
(SaveIO/SaveVersion/MapIO parity); custom-game MapListDialog flow; playMap rules/sector-preset;
weather/resize/hotkeys; atlas regions. Collisions with W15-F9 (dialogs-editor.ts) / W15-F10b marked.

## Log
- Read brief; read F9.md (landed: EditorMapsDialog + ui.maps wiring + exit-confirm delegation) +
  F10b progress (just started — dialogs.ts custom-game area is theirs).
- dialogs-editor.ts read in full (3875 LOC, F9-expanded). Java refs read: MapEditorDialog.java,
  MapEditor.java, EditorTool.java, EditorTile.java, MapView.java, MapInfoDialog.java,
  MapResizeDialog.java, EditorMapsDialog.java, MapListDialog.java.
- saveio.ts (SaveVersion read/write meta, regions) vs SaveVersion.java/SaveIO.java — verified
  (v13 rules-after-patches, sector restore, erekir env swap, backup fallback).
- mapio.ts (createMap/writeMap/loadMap/preview incl. v1-13 legacy framing) vs MapIO.java.
- maps.ts vs Maps.java (saveMap/importMap/findFile/getNextMap/sortMaps).
- Play path: game.ts startGame vs Control.playMap + World.loadMap — found missing invalid-map
  validation + silent load failure (relevant to item 15). retainContentFields dead code.
- Weather: state.ts GameRules weather parse + type/weather.ts updateWeather vs Logic.java — OK.
  Verified built-in maps carry weather in rules tag (python msav meta dump: islands rain+sporestorm,
  shattered snow).
- Sector presets: dialogs-campaign launchSector (winWave=captureWave, planet ruleSetters) — OK.
- Atlas: parsed sprites.aatls (5143 regions, python). nomap/whiteui/underline/button OK; black*
  are tinted drawables; icon-font registry covers all editor icons; modeSandbox/Editor absent in
  vanilla too (parity). 4 carried blocks confirmed missing block-*-ui regions.
- tsc --noEmit: only 1 src error — arc/scene/widgets.ts(3158,37) TS2345 (not mine, likely M1).
- Wrote final report agent-ctx/W15-R2.md. DONE.
