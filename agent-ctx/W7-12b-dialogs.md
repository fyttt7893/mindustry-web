# W7-12b — Mods / About / Schematics / Campaign dialogs (1:1 ports)

**Status: DONE** — all four dialogs implemented, wired into `ui.ts`, `tsc --noEmit -p tsconfig.check.json` = **0 errors**, PlanetGrid port verified by a bun smoke test (`tmp-tests/w712b-grid.ts`).

## Files

| File | Action | Contents |
|---|---|---|
| `src/game/mindustry/ui/dialogs-about.ts` | NEW | `AboutDialog` 1:1 (`aboutDialog()` factory) |
| `src/game/mindustry/ui/dialogs-mods.ts` | NEW | `ModsDialog` empty-mod-folder state 1:1 (`modsDialog()`) |
| `src/game/mindustry/ui/dialogs-schematics.ts` | NEW | `SchematicsDialog` empty state 1:1 (`schematicsDialog()`) |
| `src/game/mindustry/ui/dialogs-campaign.ts` | NEW | `PlanetDialog` functional-basic (`campaignDialog()`) + **1:1 port of `PlanetGrid.java`** + vanilla serpulo/erekir sector-preset data |
| `src/game/mindustry/ui/ui.ts` | EDIT | only the stub block: `campaign/schematics/about/mods` now call the new factories; `editor` stub **untouched** (other agent's task). Imports added at the top (no other ui.ts changes). |
| `tmp-tests/w712b-grid.ts` | NEW | bun smoke test for the PlanetGrid port (excluded from tsconfig) |

All new modules deliberately **do not import `ui.ts`** (cycle-safe); they use the `Core` singleton + local `bundleGet`/`showInfo`/`showTextInput` helpers copied from the dialogs.ts conventions. Every factory caches a singleton, so `mainmenu.ts`'s `UI.campaign.show()` etc. work unchanged.

## 1:1 status per dialog

### About (`dialogs-about.ts`) — ~1:1
Ported exactly: title `@about.button`; `setup()` builds the `ScrollPane` of link cards — each 600×80 (desktop; 400×90 portrait) `grayPanel` row with the 40px two-tone color strip (`link.color` + `mul(0.6,0.6,0.8)` bottom edge), (h−5)×h grayPanel icon cell, `[accent]` title + wrapped lightgray description (width `w−100−h`), and the `Icon.link` `clearNonei` (h−5)×h button; cards `.size(w,h).padTop(5)`. All 12 `Links.java` entries in Java order with exact colors/icons; `bannedItems` logic kept (nothing banned — desktop build). Buttons row: `addCloseButton()` + `@credits` 200×64. `showCredits()`: `@credits` dialog, centered wrapped `@credits.text`, accent divider, `@contributors` + 3-per-row contributor pane.
- Link click: tries `window.open` (Core.app has no `openURI` on web); on block → Java failure path (`@linkfail` error dialog + clipboard copy). The `UI.showErrorMessage` shape (full-screen, `@error.title`, scarlet divider) is reimplemented locally.

### Mods (`dialogs-mods.ts`) — 1:1 for the empty state
Ported exactly: `@mods` title; `addCloseButton()` (210×64 defaults); `@mods.guide` 210×64 + desktop `@mods.openfolder` (defaults-sized); `setup()`: cont defaults `width(min(gw/1.05, 556)).pad(4)`; invisible `@mod.reloadrequired`; flatBordert row (`@mod.import` add icon / `@mods.browser` menu icon, growX·60·uniformX, margin 12, width `min(gw/1.05−28, 520)`); the `black6` 80px `@mods.none` table. Import sub-dialog 1:1 (`cont.pane(margin 10)` → `Tex.button` table, flatt 300×70 `@mod.import.file`/`@mod.import.github`, margin 12, addCloseButton).

### Schematics (`dialogs-schematics.ts`) — 1:1 for the empty state
Ported exactly: `@schematics` title; `addCloseButton()` + `@schematic.import` (download icon) with `makeButtonOverlay()`; search row (zoom icon + `TextField` with `@schematic.search` message, right-click clears); tags row (`@schematic.tags` + `noBarPane` toggle buttons (tagh 42) + `pencilSmall` `@schematic.edittags`); grid pane `.grow().scrollX(false)` with the empty message — `@none` lightgray, `@none.found` once a search/tag filter is active; `show()` focuses the search field (desktop). Sub-dialogs: `showImport()` (`@editor.import`, `Tex.button` table, flatt 280×60 `@load.clipboard`/`@import.file`, marginLeft 12); `showAllTags()` (`@schematic.edittags` — tag cards with up/down/rename/delete + `@schematic.texttag`/`@schematic.icontag`); `showNewTag` text-input dialog (UI.showTextInput desktop shape); `showNewIconTag` full-screen icon picker (48px `flati` grid over the icon font glyphs).

### Campaign (`dialogs-campaign.ts`) — functional-basic 1:1 (structure 1:1, renderer substituted)
Ported 1:1: `super("", Styles.fullDialog)`, `margin(0)`, the `stack(mainView, modeLabelTable, buttons, planetSelect, expandTable).grow()` layout; `rebuildButtons()` (back 200×54 · growX · `sectorTop` minWidth 230 · growX · tech tree 200×54, bottom); `addTech` visible `mode == look`; `updateSelected()` sectorTop (black6, `[accent] name`, rename `pencilSmall` 40 (only for non-requireUnlock sectors, like Java), accent divider, `sectors.threat` + `displayThreat()` (white→scarlet quantized lerp color), launch button `@sectors.launch` Icon.play growX·54·minWidth 170); first-show `@campaign.select` dialog (serpulo/erekir 320px togglet image buttons, `ButtonGroup(minCheck 0)`, 440-wide wrapped outlineLabel description `@campaign.none|@campaign.serpulo|@campaign.erekir`, OK 300×64 disabled until chosen → `lookAt(start)`, `selectSector(start)`, settings `campaignselect=true`); planet list top-left (`smallPane` ScrollPane, `@campaign.difficulty` bookSmall 208×40 visible `allowCampaignRules && mode != planetLaunch`, black stars table, 200×40 `flatTogglet` planet buttons with `planetSmall` icons + iconColor tint on children[1], pane background); escape/back → deselect-then-hide; wheel zoom (minZoom..maxZoom), drag rotation with Java's exact polar-clamp math (xscale 9 / yscale 10 / margin 1°); hover label (outlineLabel centered at the projected sector center; `[accent][[ name ]]` / `[gray]🔒 Locked`); double-click a selected sector = play.

**The renderer substitution (no 3D on this pass):** `PlanetGrid.java` (the icosahedral geodesic sector grid) is ported **1:1** — verified: create(0..3) = 12/32/92/272 tiles, 20/60/180/540 corners, 30/90/270/810 edges, adjacency symmetric, corner rings intact (`bun tmp-tests/w712b-grid.ts`). Sectors are orthographically projected from the camera direction and drawn with Java's exact sector-render colors: shadow fill `rgba(0,0,0,0.7·uiAlpha)` at the `outlineRad 1.17` shell for non-selectable tiles, `Team.derelict→white` absin pulse outline for the unlocked start sector, accent 0.5 hover fill + pulsing border, accent 0.04-stroke selected outline; `uiAlpha` fades out above zoom 1.9 and `zoom` lerps at 0.4 like Java's `act()`. The planet body is the pre-rendered `sprites/planets/<name>.png` (the same textures Java uses for the select dialog); fallback gray circle while the texture streams in.

**Vanilla data embedded:** serpulo = grid size 3 (272 sectors), start sector **170 = Ground Zero** (`serpulo.json` preset map + `SectorPresets.java` difficulties + the SectorSubmissions late presets fallenVessel/geothermalStronghold/cruxscape); erekir = grid size 2 (92 sectors), start sector **10 = The Onset**; planet flags (`allowLaunchToNumbered`, `allowCampaignRules`, iconColors `7d4dff`/`ff9266`) from `Planets.java`. With no saves/research the **only selectable sector is the start sector** — identical to a fresh Java install.

## Known gaps / later waves
- **Campaign logic (biggest gap):** Launch button toasts `@feature.unsupported` (`control.playSector`/sector generation is the campaign wave; `applyGeneratedRules` in `gen/generators.ts` is the hook). Tech Tree and Campaign Difficulty buttons also toast (`ResearchDialog`/`CampaignRulesDialog` unported). Sector rename is in-memory only (no `saveInfo` persistence). No sector saves/bases/invasions/export-import stats, no `showStats` dialog (Java only shows it for owned sectors), no sector icon picker (`IconSelectDialog`), no preset flyover announcements (`newPresets`), no planet spin (`Planet.getRotation`), no atmosphere/skybox/bloom/3D meshes, `select`/`planetLaunch` modes unexercised, `SectorSelectDialog` unported, lock/warning icons on tiles omitted (hover text shows "Locked" instead), orthographic projection approximates Java's perspective camera (identical grid topology, slightly different limb perspective).
- **Schematics:** no schematic store/parser (`Schematics.read/readBase64/writeBase64`) — grid is static-empty; import actions show `@feature.unsupported`; tags are in-memory only (Java persists `schematic-tags` in settings); chat-key confirm binding omitted (no keybind framework); icon-tag picker iterates all icon glyphs instead of Java's curated `accessibleIcons`.
- **Mods:** no mod loader/FileChooser/GitHub API — import/browser actions show `@feature.unsupported` (browser shows the Java fetch-failure state); `refreshModUpdates`/update rows impossible without installed mods.
- **About:** `contributors` asset not bundled — fetched from `/assets/contributors`, falls back to credits-without-contributors; links open via `window.open` (popup-blocked → Java `@linkfail` path).
- `shouldPause` (schematics/campaign dialogs) is not wired (no pause machinery; both open from the menu today).
- Dialog titles are resolved via `bundleGet` at construction; language hot-reload mid-session won't retitle these dialogs (matches most existing port dialogs).

## Verification
- `cd /home/z/my-project && ./node_modules/.bin/tsc --noEmit --incremental false -p tsconfig.check.json` → **0 errors** (run 4×, final after all edits).
- `bun tmp-tests/w712b-grid.ts` → grid counts + invariants OK (see above).
- No servers started, no browser, no forbidden paths touched, no lint run.

## Next actions for later waves
1. Campaign wave: hook the Launch button to `startGame` with `applyGeneratedRules(planet, difficulty, rand)` + sector seeds (`Planet.sectorSeed`), persist sector state in `Core.settings`, port `ResearchDialog` + tech-tree gating (`requireUnlock` presets beyond the start sector), `CampaignRulesDialog`.
2. Schematic wave: port `Schematic`/`Schematics` (base64 msav schema), wire import/export buttons and the `schematic-tags` settings persistence; then the in-game `control.input.useSchematic` path.
3. Mods wave: `FileChooserDialog` + a mod loader subset, or remove the `@feature.unsupported` fallbacks.
4. Visual polish wave: replace the orthographic planet view with a real 3D `PlanetRenderer` port (MeshBuilder + shaders + bloom) if desired; the `PlanetGrid`/`CampaignPlanet` model in `dialogs-campaign.ts` (exported as `campaignPlanets`) is the intended data source.
