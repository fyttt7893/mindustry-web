# W4-d — Pause menu + save/load dialogs — work record

Task ID: W4-d. Status: **COMPLETE** (verified, 39/39 checks PASS).
File owned: `src/game/mindustry/ui/dialogs.ts` (pause/save/load sections only — settings /
language / custom-game / gameover / join sections untouched and re-verified green).
Java reference: v159.7 `mindustry/ui/dialogs/{PausedDialog, SaveDialog, LoadDialog}.java`,
`io/SaveIO.java`, `arc/arc-core/src/arc/scene/ui/Button.java` (childrenPressed).

## Starting point

The W2 batch had left a first-pass PausedDialog/LoadDialog/SaveDialog in dialogs.ts. The prior
**W4-d** attempt had left nothing on top of that. This task audited the existing code against
the Java source 1:1, fixed five real bugs, and added the missing task-spec pieces (explicit
Play button, in-dialog save-error label, world reset on quit).

## Java v159.7 pause menu (desktop, non-campaign, non-editor) — exact layout ported

`@back | @settings` row → `@savegame | @loadgame` row → hostserver slot (colspan 2,
width dw*2+10) → `@quit` (colspan 2, width dw+10), `cont.defaults().width(220).height(55).pad(5)`.
Campaign-only rows (objective/abandon, `visible(sector != null)`) never render — the port has
no campaign sectors. Labels come from the real bundle: Back/Settings/Save Game/Load Game/Quit.
**@hostserver ("Host Multiplayer Game") is swapped for a "Restart" button** in the exact same
slot/size — the web port cannot host a server (JoinDialog covers the proxy client). "Back" is
Java's Resume button (task text said "Resume"; Java's bundle string is `back = Back` — kept 1:1).

Wiring:
- **shouldPause**: shown → `if (state.isPlaying) state.set(State.paused)`; hidden →
  `if (state.isPaused) state.set(State.playing)` (exact BaseDialog semantics; any hide path —
  Back button, ESC closeOnBack, quit — resumes).
- Resume → hide (state resumes via the hidden listener). Save → `saveDialog().show()`.
  Load → `UI.loadGame.show()` (same singleton as `loadDialog()`).
- Settings → `UI.settings.show()` (verified by test).
- **Quit** → confirm ("Are you sure you want to quit?") → OK → **`logic.reset()`** (dynamic
  import; clears Groups/Effect/Pathfinder/Time/world → tiles 0x0 + state menu — Java
  runExitSave tail) → `quitToMenu()` (game.ts: hideAll + hideHUD + state.reset + menu music)
  → `UI.showMenu()`. logic.reset is imported dynamically because
  logic → inputhandler → dialogs would be a static cycle (same pattern as game.ts).
- Restart → `logic.reset()` + `startGame(map, {rules})` (same path as custom game / GameOver).
- ESC: `togglePauseMenu()` / `showPauseMenu()` exported. Raw ESC is already routed by
  **hud.ts** (menu/pause button table update: `keyTap(escape) && !hasDialog() && !hasField()
  && state.isPlaying → UI.paused.show()`); **inputhandler.ts:329** consumes ESC only to cancel
  placement/breaking/command mode (Java parity — the pause dialog's `closeOnBack` hides it on
  the next ESC). No wiring change needed; one-liner if the HUD route is ever removed is
  documented in the dialogs.ts comment above `showPauseMenu`.
- `logic.update()` honors pause (logic.ts:80 `if (!state.isPaused)`) — verified read-only, no gap.

## Load dialog

- Lists `.msav` under `Vars.saveDirectory` ('saves/' IndexedDB-backed Fi, filtered `-backup`),
  sorted by saved timestamp desc, search field + gamemode filter icons (Java setup 1:1).
- Per slot: **slot name** (Java `SaveSlot.getName()` = file name w/o extension — fixed; was
  showing the map name), date (`toLocaleString`), Map/Wave/Autosave/Playtime meta rows,
  preview placeholder, and buttons: **Play** (new, task spec; name='play'), autosave toggle,
  **Delete** (confirm → file + `-backup` sibling deleted → rebuild), export (share), rename-free.
  Whole-card click still plays (Java) — now guarded by **`childrenPressed`** (see fixes).
- **Play/card** → `runLoadSave` (Java): hide + `UI.paused.hide()` + **`logic.reset()`** (Java
  SaveIO.load opens with logic.reset; our `SaveIO.loadBytes` only does state.reset — see gaps)
  + `loadSave(fi)` (game.ts: state.reset + SaveIO.load + editor=false + state playing +
  hideAll + showHUD + control.begin + music). Failure → caught → `save.corrupted` info dialog
  (never alert); state is left at menu (matches Java logic.reset-then-error).
- Import button (web file picker) unchanged from the first pass.

## Save dialog

- Name field (defaults to current map name, sanitized: no path separators, ≤30 chars) + Save
  button → `SaveIO.save(fi)` (backup rotation handled inside SaveIO).
- **In-dialog status label** (new, task spec "in-dialog error label, never alert"):
  `@saving` while writing, `Saved!` fade on success (dialog hides), `@savefail` + error
  message in red inside the dialog on failure.
- Existing slots listed; click → confirm `@overwrite`/`@save.overwrite` → save over the slot
  (guarded by childrenPressed).

## Bugs found & fixed in this pass (all in dialogs.ts)

1. **childrenPressed missing** (real bug): touch events bubble from inner slot buttons to the
   card's ClickListener — clicking Delete/Play/Export would ALSO fire the card's load handler.
   Ported arc `Button.childrenPressed()` as a local helper (recursive forEach + pointer-over
   hit test) and guarded both card clicks (Java: `if(button.childrenPressed()) return;`).
   Note: the port's `Button` class lacks the method itself; the helper is local to dialogs.ts
   to respect file ownership (widgets.ts is not this task's file).
2. **Stale pane width** (real bug): slots load asynchronously (`listSaves`), so the ScrollPane
   kept its empty-list preferred width (44px in the test scene) — the pane would render as a
   narrow strip in the browser too. Fixed with `this.pack()` after `this.slots.pack()` in both
   rebuilds (Java's synchronous setup + Dialog.show pack do this implicitly).
3. **Slot title showed the map name** instead of the save-slot (file) name — fixed to Java
   `SaveSlot.getName()`; the map name now lives in the `save.map` meta row (Java parity).
4. **Quit didn't reset the world** — quitToMenu (game.ts, read-only) only does state.reset();
   now the Quit handler calls `logic.reset()` first (world+entities cleared, Java runExitSave),
   verified by `world.width() === 0` after quit.
5. **shouldPause** was unconditional on show — now matches Java (`state.isPlaying` guard).

## Roundtrip status (what is and isn't restored) — REPORTED gaps

`SaveIO.write/read` is complete for: meta (wave/wavetime/tick/rules/stats/mapname), content
header, **tiles (floor/overlay/block + data)**, **buildings (writeAll/readAll — inventories,
config, health, team, rotation)**, team plans. Verified end-to-end through the real dialogs:
wave 9→5, wall tile restored, duo turret building restored, floor + size restored.

**State lost on save/load (saveio.ts — read-only here, owner should fix):**
- **World entities are NOT serialized**: `registerWorldEntityIO` is exported but never called
  by any module — the entities region is written with count 0. In-flight units, bullets and
  puddles vanish on save/load. (saveio.ts header says "the entities wave registers it" — it
  doesn't.)
- `SaveIO.loadBytes` calls `state.reset()` where Java `SaveIO.load` calls **`logic.reset()`**
  (Groups/Effect/Pathfinder/Time/world) — entities from the previous run would leak into the
  loaded one. My dialog layer compensates (runLoadSave calls logic.reset() first), but a direct
  `SaveIO.load` caller (e.g. MapIO/loadMap path used by startGame) still leaks; recommend the
  fix inside loadBytes.
- `loadSave` (game.ts) sets `rules.editor = false` but not `rules.sector = null` (Java sets
  both) — harmless today (no campaign sectors can be embedded).

## Verification (reproducible)

- `bunx tsc --noEmit` → **0 errors in the game tree** (only pre-existing examples/skills
  leftovers, other owners). `bunx eslint src/game/mindustry/ui/dialogs.ts` → **clean**.
- `cd /home/z/my-project && bun /tmp/w4d-test.ts` (canonical copy `/home/z/tmp-tests/w4d-test.ts`,
  agent pattern copy `/tmp/agent-tests/w4d-test.ts`; fake canvas/fonts/atlas, fetch-mocked
  bundle, **in-memory IndexedDB mock** for the Fi local backend, real content registry +
  world + buildings) → **39 passed, 0 failed — PASS**:
  - (a) pause menu: Java-exact labels+order [Back, Settings, Save Game, Load Game, Restart,
    Quit] + element names [back…quit]; open → paused; Back → playing; Settings opens settings
    dialog; togglePauseMenu toggles both ways.
  - (b) roundtrip: fake game (stone world + copper wall + duo) → SaveDialog 'test1' → Save →
    `saves/saves/test1.msav` exists; LoadDialog lists it with slot name + date + Map/Wave meta
    + Play + Delete; Play → playing, wave 9→5 restored, map name, wall block, duo building,
    floor, size all restored; corrupted (meta-valid, map-truncated) save → error dialog, no
    crash.
  - (c) delete: confirm → OK → file + backup gone → list refreshes to "No saves found!".
  - (d) quit: confirm → OK → state menu + UI.showMenu spy called + world.width()===0 +
    all dialogs hidden.
  - (e) childrenPressed: card fireClick with the pointer over the delete button does NOT load;
    without pointer input the card click loads (Java whole-card play).
- Regressions (same shared file): `bun /tmp/w3d-test.ts` → **49 passed** (settings),
  `bun /tmp/w2d-test.ts` → **39 passed** (custom game), `bun /tmp/w2c-test.ts` → **17 passed**
  (HUD). Settings/database parts undisturbed.

## Notes for downstream agents

- **Bun transpiler cache gotcha**: bun 1.3.14 served a stale transpile of dialogs.ts after
  same-second edits, producing phantom "old code" behavior in test runs. If a bun test seems
  to ignore fresh edits, `touch` the file (or edit again) and re-run.
- During this session another agent concurrently fixed a bun-parse-breaking TS quirk in
  `ui/menubg.ts` (interface field initializers) — no action needed, but any bun-driven test of
  the ui/ graph requires it to stay fixed.
- Headless tests: `ScrollPane.draw()` is what positions the scroll content widget each frame;
  without a draw pass, stage coords of pane children are stale — the W4-d test applies the
  same zero-scroll `widget.setPosition(widgetAreaBounds.x/y)` before hit-testing (documented
  in the test).
- Dev server :3000 was NOT restarted; no files outside dialogs.ts were modified.
