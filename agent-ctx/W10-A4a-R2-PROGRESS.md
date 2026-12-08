# W10-A4a-R2 Progress — Finish World Processor (batch 2, resume of W10-A4a)

## Task
Resume W10-A4a (ran out of session). Finish world-processor integration:
1. `ui/dialogs-logic.ts` logic editor dialog + `ui/blockconfig.ts` pencil hook (PRIORITY — tap must do something)
2. logicblocks.ts save-tail round-trip (vars/ipt/tag/waits/accumulator)
3. getLinkName / validLink / disableWorldProcessors / version() fixes
4. Verify env-binding initLogicEnv actually runs (tickLogicEnv on first tick)
5. Note follow-ups for files I don't own (inputhandler tap hook, unit.controller)

## Ownership
- `src/game/mindustry/logic/**`, `src/game/mindustry/world/blocks/logicblocks.ts`
- NEW `src/game/mindustry/ui/dialogs-logic.ts`
- `ui/blockconfig.ts` pencil hook ONLY (~L303 stub)
- Do NOT touch: inputhandler.ts, hud.ts, unit.ts, blocks.ts non-logic rows

## Milestones

### M0 — Session start (resume)
- Read W10-SHARED-BRIEF (batch-2 addendum), W10-A4a-PROGRESS (M3 root causes, M4 plan).
- dev.log healthy (GET / 200, no compile errors).

### M1 — Verification sweep of landed state (STATIC, vs Java sources)
- getLinkName (logicblocks.ts L203-215) = Java L123-135 EXACT ("core-bastion"→"bastion") — A4a already fixed; M3 claim stale. validLink L331-345 incl. worldProcessorPlayerLink+construct ✓. updateTile disableWorldProcessors gate L476 ✓ (Java L558). version()=4 L811 ✓ (Java L780-782). onConfigureBuildTapped L824 ✓. Save tail read L719-804 / write L646-713 both present ✓ (A4a landed them; saveio framing L576-579/L673-677 calls version()+readAll → tail round-trips).
- Ran A4a onset parse probe (bun): tail decodes EXACTLY as Java format: varcount=1, var[0]="@counter", TypeIO byte 11 (Double, 8 bytes =0.0), memory=0, ipt=8 (short), tag null marker (1 byte), iconTag short, waits short, accumulator float. Chunk consumed 152/152 bytes ✓ read path format-verified.
- env-binding verified: updateTile → tickLogicEnv (L396) → initLogicEnv on first tick (idempotent) + logicVars.update guarded by state.updateId (game/logic.ts L86 increments per tick) ✓. GlobalVars port complete (registerContent/registerTeam/registerSound/loadLogicIds/@tick etc., logic.ts L1830-1949).
- REAL BUGS FOUND (mine to fix):
  1. write path: io/typeio writeObject encodes JS numbers as case 1 (int, 4B) / case 3 (float, 4B) — Java writes LVar.numval (Double) as case 11 + 8-byte double (TypeIO.java L87-89; verified in onset bytes). Never byte-1:1. Fix LOCAL to logicblocks write (typeio.ts not owned).
  2. writeObject case 17 (Unit): requires `__unitRef` marker that NOTHING in the codebase sets → saving a processor holding a unit var (e.g. spawn result) THROWS "Unknown object type". Fix locally (duck-typed unit write).
  3. unboxRef checks `__unitBox` but readObjectBoxed case 17 returns `{id}` → unit vars never unbox (Java UnitBox.unbox → Groups.unit.getByID). Fix locally via Groups.unit scan.
  4. Config handlers logicConfig/logicTagConfig/logicIconConfig/logicLinkConfig missing Java accessible() gates (LogicBlock.java L66/72/80/86).
- inputhandler.ts tileTapped (L1602-1618) misses Java onConfigureBuildTapped chain (L1989-1994) — NOT my file, exact patch written for report.
- dialogs-editor.ts MapProcessorsDialog.showEditProcessor should call build.showEditDialog(true) (Java MapProcessorsDialog.java L95) — NOT my file (F3 owns), note in report.

### M2 — Edits landed (logicblocks.ts write path + config gates)
- `world/blocks/logicblocks.ts` (+~75 LOC net):
  - NEW file-local `writeLogicVarValue(a, value)` — Java-exact TypeIO.writeObject for logic vars (TypeIO.java L50-153): null→0, number→11+8B double (was int/float 4B via shared writeObject — NOT byte-1:1), string→4, Content→5, boolean→10, Building→12, Unit→17 (duck-typed: id+type, no block — shared writeObject would THROW on units since no `__unitRef` marker is ever set), Team→20, unknown→0. Used by write() for @unit + var pool.
  - `unboxRef`: `{id}` unit refs now resolve via Groups.unit.all scan (Java UnitBox.unbox → Groups.unit.getByID, TypeIO.java L1336-1343). Was checking `__unitBox` which readObjectBoxed never sets → units never round-tripped.
  - Config handlers logicConfig/logicLinkConfig/logicTagConfig/logicIconConfig: added Java accessible() gates (LogicBlock.java L66/L86/L72/L80).
  - NEW export `compressProcessorConfig(code, links)` (Java compress L137-166) for the editor dialog.
  - imports: +Content, +Team, +Groups, -writeObject.

### M3 — NEW `ui/dialogs-logic.ts` (~430 LOC) + blockconfig hook
- `ui/dialogs-logic.ts` (NEW): LogicDialogImpl (BaseDialog 'logic') — port of mindustry/logic/LogicDialog.java:
  - per-line code editor (TextField rows + × / + row buttons; multi-line paste split on gather) — plain-code stand-in for LCanvas (batch-3).
  - Button bar = Java setup(): Back / Edit / Variables (Add = documented gap). Edit menu = Java L90-149: rename tag (privileged; configure(tag)+tag=), Clear (showConfirm logic.clear.confirm), Copy/Import clipboard (Core.app.setClipboard/getClipboard), Restart (forceRestart → re-apply on close).
  - Variables inspector = Java L165-241: non-constant vars, live value every 15 ticks (Time.delta counter) + accent flash, PrintI.toString formatting (LExecutor.java L1074-1085), typeColor/typeName (LogicDialog.java L58-86, Pal hex from Pal.java L64-128).
  - Close = Java consumer chain exactly: forceEditor rules hack → compressProcessorConfig(code, relativeConnections()) → maxCompressedLen check (bundle logic.error.toolong with args; Java error path does NOT restore rules.editor — kept bug-for-bug) → build.configure(bytes) → readCompressed → re-parse (LogicBlock.java L750-760).
  - shouldPause=1:1 (BaseDialog.java L24-37) with wasPaused guard; Variables sub-dialog unpauses while shown (Java L171-181).
  - `showLogicDialog(build, {forceEditor})` exported; `setLogicEditorOpener` installed at module load (safe: only import path is blockconfig → logicblocks-first import order, logicblocks fully evaluated before dialogs-logic body).
- `ui/blockconfig.ts` (~15 LOC): buildLogicConfig stub → `table.button(Icon.pencil, Styles.cleari, () => showLogicDialog(build)).size(40)` (Java L741-743); header gap note updated.

### M4 — Verification
- tsc --noEmit: 0 errors in my files (6 pre-existing errors elsewhere: agent-ctx/tmp/font-probe.ts, type/weather.ts — other agents' files).
- bun run lint (run 1): 0 errors, 1 pre-existing warning (weather.ts).
- dev.log: "✓ Compiled" after edits, no compile errors; GET / 200 (curl blocked in this shell sandbox, log shows browser traffic OK).
- Import-cycle audit: blockconfig → dialogs-logic → {logicblocks, ui/ui} — no new cycle edges from logicblocks (content/teams/groups are leaves); dialogs-logic top-level side effect (setLogicEditorOpener) only touches logicblocks after its body completed (blockconfig imports logicblocks before dialogs-logic).
- ucontrol follow-up confirmed: lexecutor.ts L390-413 UnitControlI.checkLogicAI expects `unit.controller` to be a function returning a controller object with isLogicControllable(); unit.ts L165-267 has `controller: UnitControllerState = 'idle'` (string property) → checkLogicAI always null. W10-F4 scope.

### M5 — env-binding.ts inherited type errors FIXED (2 were runtime bugs)
env-binding.ts (A4a's uncommitted file, my ownership) had 23 tsc errors from its creation (A4a ran out of session before typechecking). All fixed:
- RUNTIME BUG: `worldHook.conv/unconv/toTile` called STATIC World methods on the `world` singleton (`world.conv` is undefined → TypeError when ucontrol/ubuild/ulocate run) → now `World.conv/unconv/toTile` statics (world/world.ts L199-208).
- RUNTIME BUG: `get tilesize() { return world.tilesize; }` — World has no instance tilesize → undefined/NaN in ubuild (lexecutor L543) → now `Vars.tilesize` (Java World.tileSize static).
- ambientLight getter/setter: GameRules.ambientLight is a port Color object, LogicRules.ambientLight a packed-double — now converts via toDoubleBitsf/colorFromDouble (Java: SetRule `rules.ambientLight.fromDouble(...)` LExecutor.java L1792).
- Type hygiene: double-casts for Block/Sound/Music→logic-side Like types, content.byType → ContentLike[] casts, getByName<BlockLike> generic dropped in valid-break provider, findDamagedTile optional b.x/b.y.
Final tsc: 0 errors in ALL my files (remaining repo errors are other batch-2 agents' in-flight files: defense/drawers/bullets/techtree/unit/puddles/inputhandler + agent-ctx tmp probes).

### M6 — Final verification
- `bun run lint` (run 2, final): 0 errors, 1 pre-existing warning (type/weather.ts, C2's).
- dev.log: ✓ Compiled clean after all edits, GET / 200, no "Failed to compile"/"Module not found".
- Final files: logicblocks.ts 1277 LOC, env-binding.ts ~690 LOC, dialogs-logic.ts 443 LOC (NEW), blockconfig.ts pencil hook.

## Remaining work
1. **inputhandler.ts (NOT MINE — orchestrator applies)** — Java InputHandler.tileTapped L1987-2006 chain. Replace in `tileTapped(build)` (inputhandler.ts L1611-1616):
   ```ts
   if (build.block?.configurable) {
     blockConfig.showConfig(build);
   } else {
     blockConfig.hideConfig();
     build.tapped();
   }
   ```
   with:
   ```ts
   if (build.block?.configurable) {
     // Java tileTapped L1989-1994: show when hidden (shouldShowConfigure gate
     // — hides the pencil for locked world processors in campaign), or let the
     // currently-selected building agree to switch (link-tap via
     // onConfigureBuildTapped → LogicBuild toggles a link to the tapped build).
     const player = Vars.player as unknown as PlayerRef;
     if ((!blockConfig.isShown() && build.shouldShowConfigure(player)) ||
         (blockConfig.isShown() && blockConfig.getSelected() != null &&
           blockConfig.getSelected()!.onConfigureBuildTapped(build) && build.shouldShowConfigure(player))) {
       blockConfig.showConfig(build);
     }
   } else if (!blockConfig.hasConfigMouse()) {
     // Java L1996-2005: non-configurable tap — the selected building may
     // consume it (link-tap) before the config fragment hides.
     if (blockConfig.isShown() && blockConfig.getSelected() != null &&
         blockConfig.getSelected()!.onConfigureBuildTapped(build)) {
       blockConfig.hideConfig();
     }
     if (blockConfig.isShown()) { /* consumed */ }
     blockConfig.hideConfig();
     build.tapped();
   } else {
     blockConfig.hideConfig();
     build.tapped();
   }
   ```
   (also add a `hasConfigMouse()` pass-through on the blockConfig export if missing — check blockconfig.ts for it; LogicBuild.onConfigureBuildTapped already exists in logicblocks.ts L824-836.)
2. **dialogs-editor.ts (F3's file)** — MapProcessorsDialog.showEditProcessor (L2121-2145) should call `build.showEditDialog(true)` (Java MapProcessorsDialog.java L95, forceEditor=true) instead of its own name+code mini-dialog, now that ui/dialogs-logic.ts is installed.
3. **LCanvas visual editor + Add-instruction palette + syntax highlighting** — batch-3 (ui/dialogs-logic.ts is the plain-code variant; `showLogicDialog` is the stable entry point to swap the body of).
4. **typeioHooks.getUnitById (io/typeio.ts) is never assigned** — readUnit case 2 and readObjectBoxed case 17 (non-boxed) resolve units to null. Entities wave should assign it to `Groups.unit.all.find(u => u.id === id)`; my unboxRef in logicblocks.ts works around it for logic vars only.
5. **table.ts button() overload gap** — arc `Table.button(text, image, style, clicked)` exists at runtime (widgets.ts L3038) but not in the TS overload declarations (table.ts L1517-1526); ui/ui.ts `addTextIconButton` is the workaround I used.
6. **ucontrol inert** — unit.ts `controller` is a string state, not a controller object (see M4). W10-F4 scope.
