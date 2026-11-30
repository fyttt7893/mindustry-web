# W7-12a — Map Editor dialog (functional-basic 1:1)

**Status: COMPLETE — tsc 0 errors** (`./node_modules/.bin/tsc --noEmit --incremental false -p tsconfig.check.json`)

## Files

| File | Change |
|---|---|
| `src/game/mindustry/ui/dialogs-editor.ts` | NEW (2079 lines) — full editor module |
| `src/game/mindustry/ui/ui.ts` | wiring only: added `import { editorDialog } from './dialogs-editor';` and replaced the `this.editor = stub('editor', 'Editor');` line with `this.editor = editorDialog();` (stub helper + comment removed; the campaign/schematics/about/mods lines untouched). NOTHING else. |

The mainmenu's existing `ui.editor.show()` now opens the real editor.

## What was built (Java → port mapping)

### MapEditorDialog.java → `MapEditorDialogImpl` (extends BaseDialog*)
- Full-screen editor dialog (`setFillParent`, `margin(0)`, black background — Java `Styles.black`, port uses `black6`).
- `build()` 1:1 3-region layout, rebuilt on every `shown()`:
  - **Left column (`mid`)**: `tools` grid (58px desktop cells) in exact Java order — `menu` btn, `grid` toggle, `zoom` / `undo`, `redo`, `pick` / `line`, `pencil`, `eraser` / `fill`, `spray`, `rotate` (icon rotates with `editor.rotation*90`) — separator (`whiteui`/`Pal.gray`, colspan 3, h4) — **team grid** (6 `Team.baseTeams` whiteui swatch buttons, 3/row, ButtonGroup) — brush **slider** stacked with the `@editor.brush` label (`underline` bg) — `showblocks`/`showterrain`/`showfloor` checkboxes — `@editor.center` button. Tool buttons have the **M1/M2… mode indicator** overlay (red, bottom-right) and **right-click alt-mode popup** (black6 table at the button's stage position, `flatTogglet` mode toggles w/ name+description, auto-removed on hide) — 1:1 with Java's popup.
  - **Middle**: `MapView` (`t.add(view).grow()`).
  - **Right**: `addBlockSelection` — search field (zoom icon), `underline` label of the current drawBlock localizedName (live), `ScrollPane` block grid (6 cols, 50px, `clearNoneTogglei`, tooltip, checked-state update, `resizeImage(32)`), Java `rebuildBlockSelection` sort (cores → non-synthetic → non-overlay → id) and filters (`atlas.opt(uiIcon)`, `inEditor`, `buildVisibility !== debugOnly`, localized-name search).
- **`@menu` BaseDialog** (1:1 button grid 180×60): savemap, mapinfo / generate, resize / import, export / ingame, playtest + sectorgenerate (full-width) + quit (confirm `@editor.unsaved` → `logic.reset()` + hide).
- **`doInput()`** (update-polled while the dialog holds keyboard focus, Java semantics): tool hotkeys v/i/l/b/e/g/r, escape → menu, `r`/`e` rotation, ctrl+z / ctrl+shift+z / ctrl+y / ctrl+s / ctrl+g.
- `shown()`: `logic.reset(); state.rules = new GameRules(); state.rules.editor = true` (port addition — keeps placed buildings inert; Java uses EditorTiles) + `editor.beginEdit(200, 200)` + rebuild.

### MapEditor.java → `MapEditor` (module singleton `editor`, tiles live in `world.tiles` like Java)
- `brushSizes = [1, 1.5, 2, 3, 4, 5, 9, 15, 20]`, `brushSize`, `rotation`, `drawBlock` (lazy `Blocks.stone` default), `drawTeam = Team.sharded`, `showTerrain/showFloor/showBuildings`, `tags`.
- `beginEdit(w,h)` (stone-floored tile grid), `beginEditMap(map)` (`MapIO.loadMap(fi, world.context)` + tag copy), `generate(w,h)` (gen/generators `generateWorld`), `resize(w,h,sx,sy)` (centered crop/extend with shift, Java offset math).
- `drawBlocks` / `drawBlocksReplace` / `drawBlocksImpl(square, forceOverlay, tester)` incl. **multiblock clamp + `hasOverlap`**, floor/overlay/wall routing (see note below), `drawCircle` (Java `Mathf.within` brush disc), `drawSquare`, `addCliffs` (cliff rotation data via `tile.data`).
- Every mutation goes through `mutate(tile, fn)` → undo snapshot + `view.tileChanged` (Java: `renderer.updateStatic`).

### EditorTool.java → `toolDefs` (zoom, pick, line, pencil, eraser, fill, spray — Java enum order)
- All tools with `key`, `altModes`, `mode`, `edit`, `draggable` flags 1:1:
  - **pick** — block → overlay → floor selection (`inEditor` check) 1:1.
  - **line** — Bresenham apply on release, `orthogonal` straighten + `replace` modes.
  - **pencil** — normal/replace/square/drawteams/underliquid modes.
  - **eraser** — remove block / `eraseores` (clearOverlay).
  - **fill** — Java's exact **span-based flood fill** ported (`floodFill`), modes: standard, `replaceall`, `fillteams`, `fillerase`, `fillcliffs`, `fillunderliquid`; multiblock→pencil fallback.
  - **spray** — 0.012 chance, floor/replace/normal paths.
- **Note (task brief vs Java)**: the task text mentioned a *rectangle* tool — **EditorTool.java (v159.7) has none** (zoom/pick/line/pencil/eraser/fill/spray only); Java wins, no rectangle tool.

### MapView.java → `MapView extends Element` (functional-basic)
- Renders via **REUSED `MapIO.generatePreviewFromTiles(world.tiles)`** (the mapio preview path) into an offscreen canvas → single **NEAREST-filtered GL texture**; incremental edits pushed per-tile via `gl.texSubImage2D` once per frame (y-flip math verified for the FLIP_Y upload + y-down UI scene — tile y=0 renders at the map's bottom edge, like Java).
- Overlays drawn in the same element: tile **grid** (≥4px/tile, black α.25), accent **map border**, **brush square preview**, **line-tool preview** (Bresenham dots).
- Input (InputListener): **left-drag paint** with Bresenham interpolation between events, **right-click/right-drag erase**, middle-drag or zoom-tool drag = **pan**, **wheel zoom around cursor** (sign matches the minimap convention: wheel-up = zoom in), hover tracking, out-of-bounds guards. Line tool: press anchors, drag previews, release applies.
- `center()` fits the map to the view (clamped 0.25–48 px/tile).

### Sub-dialogs (Java shells)
- **MapInfoDialog** — name/description/author fields writing `editor.tags` (TextArea→TextField, single-line) + `Tex.button` flatt grid: rules/waves/objectives/generation/locales/worldprocessors/assets (generation opens the Generate dialog; the rest `@feature.unsupported`).
- **MapResizeDialog** — width/height (50–800, Java minSize/maxSize) + shiftx/shifty fields, cancel/ok 200×50.
- **MapGenerateDialog** — basic: width/height + Generate → `generateWorld` noise terrain into the editor (replaces the Java filter/genfilters UI).
- **MapLoadDialog** — scrolling grid of all maps (async preview images via `maps.getPreview` + `pixmapRegion`), select + Load → `editor.beginEditMap(map)` (any of the 114 built-ins can be loaded as a starting point).

### Undo/redo
`EditorOps` — snapshot-based per stroke (pre-change floor/overlay/block/team/rotation per tile), 100-op undo stack, redo stack; toolbar undo/redo buttons disable via `update()`; ctrl+z/y hotkeys. (Java packs per-tile TileOps into DrawOperations — same effect, simpler representation.)

### Save / Play Test / Export
- **Save** — Java flow: name required (else MapInfo + `@editor.save.noname`), builtin-overwrite guard (`@editor.save.overwrite`), then **`maps.saveMap(tags)`** → real `.msav` in IndexedDB custom maps (`MapIO.writeMap` of the editor world). NOT localStorage — the task allowed localStorage, but the real custom-map pipeline was already complete, so saved maps appear in Custom Game immediately. Noted as deviation-upgrade.
- **Play Test** — `save()` → hide editor → **`mapPlayDialog().showMap(map)`** (the exact dialog Custom Game uses; Play → `startGame(map)` which hides all dialogs). Rules come from `map.applyRules(mode)` — same path as custom maps.
- **Export** — save then `maps.exportMap` (.msav download). Import / Edit-In-Game / Sector Generate → `@feature.unsupported` (no FileChooser / no in-game editor renderer / no sector gen).

## 1:1 deviations / gaps (functional-basic scope)
1. **EditorTile class not ported** — regular `Tile`s are used; placed building-blocks (cores, …) create real (inert, `rules.editor`) Buildings so teams/cores serialize on save. Team drawing (pencil M3) therefore works on building blocks only, like save/load.
2. **Rendering** — single scaled texture instead of Java's chunked EditorRenderer (no static block shadows/team overlays beyond `colorFor` team colors); brush circle renders as its bounding square (Java draws the brush square too).
3. **Resize drops buildings/teams** (tiles are re-created with floor/overlay/block ids only).
4. **Reopening the editor always starts a fresh 200×200 map** — no `shownWithMap`/`resumeAfterPlaytest` resume of the previous session.
5. **Generate** uses the world generator (noise terrain) rather than the filter-based `MapGenerateDialog` UI; map `rules`/`genfilters` tags are not written on save (playtest rules fall back to mode defaults).
6. **MapInfoDialog**: description is a single-line TextField (no TextArea widget); rules/waves/objectives/locales/world-processors/assets editors are unsupported stubs.
7. **EditorTile.setFloor redirect** (OverlayFloor → overlay slot) is reproduced inside `drawBlocksImpl`/spray using `FloorBlock`/`OverlayFloorBlock` instanceof checks — the port's `Block.isFloor()/isOverlay()` are TODO stubs, so classification uses the content classes (Java-identical semantics: `isFloor()` = `instanceof Floor` includes overlays).
8. Rotation of *existing* placed blocks (Java `opRotation` for rotate blocks with builds) is applied on placement; no per-tile config (`editorPicked`/`placeEnded`) — noted.
9. `ctrl+number` alt-mode hotkeys and the mobile double-tap popup trigger are omitted (desktop client).
10. Bundle keys use `bundleGet(key, fallback)` everywhere — missing keys fall back to English text.

## Verification
- `tsc --noEmit -p tsconfig.check.json`: **0 errors** (checked 3× during development).
- Runtime/browser verification NOT possible in this environment (dev server down, browser forbidden) — static review only.
