# W7-13 — BlockConfigFragment (tapping a building opens its config UI)

## Status: DONE ✅ (tsc 0 errors)

## What was built

### 1. NEW FILE `src/game/mindustry/ui/blockconfig.ts` (~430 lines)
1:1 port of `mindustry/ui/fragments/BlockConfigFragment.java` + the per-block
`buildConfiguration()` overrides + `mindustry/world/blocks/ItemSelection.java`.

**Singleton export:** `blockConfig` with the exact Java fragment API:
- `build(parent: Group)` — adds the (initially invisible) table to the group,
  registers `Events.on(ResetEvent, forceHide)`.
- `showConfig(building: Building)` — Java flow: `onConfigureClosed()` on the
  previous selection → `building.configTapped()` gate (SwitchBuild toggles and
  returns `false` → **no table, exactly Java SwitchBlock — there is no switch
  config UI in vanilla**) → clear/rebuild/pack/setTransform(true) →
  scaleTo(0,1)→(1,1) open tween → `table.update(...)` running the Java checks:
  `shouldHideConfigure(player)`, `selected.block.isAir() || !isValid()` →
  auto-hide, else re-align every frame.
- `hideConfig()` — `onConfigureClosed()` + scaleTo(0,1, 0.06s pow3Out) close
  tween → visible(false).
- `forceHide()`, `isShown()`, `getSelected()`, `hasConfigMouse()` (for the
  input handler's tap-through / weapon-block logic, Java
  `InputHandler.tileTapped` L1996).

**Positioning (per Java, NOT top-left anchored):** `BuildingComp.updateTableAlign`
— the table floats at the tapped building's screen position, top-aligned:
`renderer.worldToScreen(x, y - block.size*tilesize/2 - 1)` then
`table.setPosition(pos.x, pos.y, Align.top)` (scene margins are 0 on desktop).
Z-order matches Java `InputHandler.buildUI` L2259-2262: fragment group inserted
into hudGroup **before** the `"overlaymarker"` child (below the wave info).

**`buildConfiguration(table, build)` dispatch** (our `Building` has no such
hook — it lives in this file; default = Java empty body, so configurable blocks
without an override show an empty zero-size table like vanilla):

| Block (Java ref) | Config UI |
|---|---|
| Sorter (`Sorter.java:146`) | ItemSelection item grid 5×4, 40px buttons, `content.items()`, holder `sortItem`, `configure(v)` |
| Duct Router (`DuctRouter.java:124`) | same grid, default 5×4 |
| Directional Unloader (`DirectionalUnloader.java:145`) | same grid, holder `unloadItem` |
| Unloader (`Unloader.java:257`) | same grid, 5×4 |
| Item Source (`ItemSource.java:115`) | same grid over items, holder `sourceItem` |
| Liquid Source (`LiquidSource.java:93`) | same grid over `content.liquids()`, holder `sourceLiquid` |
| Message (`MessageBlock.java:109`) | pencil button (40px, `Styles.cleari`) → BaseDialog("@editmessage"): text field 380×160, `x / 220` counter (`Color.lightGray`), OK button 130×60 → `configure(text)`, auto-hide when building invalid, `closeOnBack()`; then `hideConfig()` (Java `deselect()`) |
| Logic processor (`LogicBlock.java:741`) | pencil button → **disabled note** dialog (`ui.logic` editor not ported yet — W7-13 contract allowed this) |
| Switch (`SwitchBlock.java`) | **no UI** — toggles via `configTapped()` returning false (already implemented in `logicblocks.ts`), 1:1 with Java |

**ItemSelection grid (1:1):** ButtonGroup(minCheckCount 0), `cont.defaults().size(40)`,
buttons = `Tex.whiteui` + `Styles.clearNoneTogglei` + image size 40
(`clamp(selectionSize,0,40)` — all vanilla items/liquids are 40), `.tooltip(localizedName)`,
`changed(() -> consumer(isChecked ? item : null))` (uncheck → `configure(null)` →
`configClear` handler), `style.imageUp = item uiIcon`, `update(() -> setChecked(holder() === item))`,
row wrap `i++ % columns == columns-1`, `black6` background, search row
(zoom icon + `@players.search` field) when `rowCount > rows*1.5`, ScrollPane
(`Styles.smallPane`, X-scroll disabled, overscroll off, `maxHeight(40*rows)`).

**Config values APPLY** through `Building.configure(v)` → `configured(null, v)`
→ `Block.configurations` handlers (`sorterConfig`, `itemSourceConfig`,
`liquidSourceConfig`, `unloaderConfig`, `messageConfig` — same path the save
system uses; `block.lastConfig` is updated too).

### 2. `src/game/mindustry/ui/hud.ts` — ONE small edit
- Added import `blockConfig` from `./blockconfig` (line 85).
- In `HudFragment.build`, inserted `blockConfig.build(parent);` immediately
  BEFORE the `"overlaymarker"` fillTable (lines 853-857) to mirror the Java
  z-order. Nothing else in hud.ts was touched.

## 3. ⚠️ REQUIRED INPUT WIRING (inputhandler.ts is owned by another agent)

**File:** `src/game/mindustry/input/inputhandler.ts`
**Method:** `tileTapped(build: Building | null): boolean` (InputHandlerImpl)
**Location:** line ~1418 (the `this.selected = build;` line + the stale comment
`// Java calls build.tapped() here (config/inventory UI wave)`).

**Minimal one-line change** (replace the comment line 1418):
```ts
this.selected = build;
if (build.block?.configurable) blockConfig.showConfig(build); else blockConfig.hideConfig();
return true;
```
plus the import: `import { blockConfig } from '../ui/blockconfig';`

**Full Java-1:1 version** (recommended; Java `InputHandler.tileTapped` L1987-2006)
replaces the same lines:
```ts
this.selected = build;
if (build.block != null && build.block.configurable && build.interactable(Vars.player.team)) {
  if (!blockConfig.isShown() && build.shouldShowConfigure(Vars.player)) {
    blockConfig.showConfig(build);
  } else if (blockConfig.isShown()
    && blockConfig.getSelected()!.onConfigureBuildTapped(build)
    && build.shouldShowConfigure(Vars.player)) {
    blockConfig.showConfig(build);
  }
} else if (!blockConfig.hasConfigMouse()) {
  if (blockConfig.isShown() && blockConfig.getSelected()!.onConfigureBuildTapped(build)) {
    blockConfig.hideConfig();
  }
}
return true;
```
(Our `tileTapped` already gates on `interactable`, so the minimal version is safe.
`blockConfig.hasConfigMouse()` is also what Java `DesktopInput` uses to keep
taps over the config UI from shooting — available for that agent to use.)

Note: `showConfig` internally calls `building.configTapped()`, which is what
makes **switch blocks toggle on tap** — so even the minimal wiring fixes switches.

## Port deviations (all documented inline)
- `Actions.scaleTo` tweens are driven manually from `table.update` (no arc
  Actions system in the port). Durations/easing exact: 0.07s/0.06s `pow3Out`.
- ItemSelection filter keeps only `item.hidden` (no `unlockedNow()` /
  `isOnPlanet()` — no research/planet system; consistent with PlacementFragment's
  sandbox semantics).
- Block `selectScroll` scroll-memory dropped (our Block has no such field).
- MessageBlock's multiline TextArea is a single-line TextField (no TextArea
  widget in the port yet); `maxTextLength` cap, counter, OK button all 1:1.
- LogicBlock pencil opens a "not available yet" note dialog instead of `ui.logic`.
- `Element.update()` replaces (arc appends) — net behavior identical since the
  Java closures only read the `selected` field.

## Verification
- `tsc --noEmit -p tsconfig.check.json` → **0 errors in my files**
  (`blockconfig.ts`, `hud.ts`). NOTE: a final re-run showed 26 errors in
  `src/game/mindustry/ui/dialogs-editor.ts` — a file I did NOT create or touch
  (it appeared mid-session from a parallel agent's in-progress work). All my
  earlier runs and the filtered re-run confirm my two files contribute zero
  errors; once the parallel dialogs-editor work lands, the tree should return
  to 0.
- Button semantics verified against the port's `Button`/`ButtonGroup`
  (click fires ChangeEvent → `changed()` consumer; programmatic `setChecked`
  does NOT re-fire — matches arc, so the `update()` checked-sync can't loop).
- `Styles.whiteui/clearNoneTogglei/cleari/smallPane/black6` all initialized by
  `Styles.load()` before any config table can be built.
- No circular import: blockconfig.ts imports styles/icons/world-blocks only
  (the uiIcon region chain is duplicated locally instead of importing hud.ts).

## Next actions (for orchestrator / other agents)
1. **Apply the inputhandler.ts wiring above** (required for the feature to be
   reachable — the fragment is built but nothing calls `showConfig` yet).
2. Optional: wire `blockConfig.hasConfigMouse()` into DesktopInput's
   shoot-block logic (Java `canShoot`/`tileTapped` behavior).
3. Optional follow-up wave: TextArea widget → multiline MessageBlock editor;
   LogicDialog (ui.logic) for processors.
