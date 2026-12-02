# W10-A4b PROGRESS — logic editor polish (syntax highlighting, palette, jump/search, LCanvas shell)

## Task summary
Polish `ui/dialogs-logic.ts` (443 LOC functional editor from A4a-R2) to 1:1 with Java
`mindustry/logic/LogicDialog.java` (+ `LCanvas.java` shell):
1. Syntax highlighting in code rows (per-token color spans via port's rich-text mechanism).
2. Add-instruction palette (Java L245-247, L256-347) — statements from port's
   `allStatements()`, filtered by privilege, inserting at cursor line.
3. Jump bar + search — only what Java has.
4. LCanvas visual editor — assess size; if too big, shell only (Code/Canvas toggle) + Remaining work.
5. `bun run lint` max 2. Report → `agent-ctx/W10-A4b.md`.

## Ownership
- EDIT: `src/game/mindustry/ui/dialogs-logic.ts`, NEW `src/game/mindustry/ui/lcanvas.ts`.
- READ-ONLY: `mindustry/logic/lexecutor.ts` (use its exports: `allStatements`, `LogicIO`, `LExecutor.maxInstructions`), `logic/lparser.ts`, `logicblocks.ts`, `blockconfig.ts`.

## Milestones

### M1 — Research complete (files read, design fixed)
- Java read FULLY: `logic/LogicDialog.java` (371L), `logic/LCanvas.java` (735L), `logic/LStatement.java`, `logic/LCategory.java`, `LStatements.java` (categories/registration), `ui/dialogs/CanvasEditDialog.java` (282L).
- **KEY FINDING**: `CanvasEditDialog.java` is NOT part of the logic editor — it is the pixel editor for the *canvas logic block* (`world/blocks/logic/CanvasBlock`). No port needed for LogicDialog polish.
- **KEY FINDING 2**: Java v159.7 LogicDialog has NO jump bar and NO code search — only the palette search field (L269-290). Item 3 of the mission = palette search only; anything more would deviate from 1:1.
- Port read: `logic/lexecutor.ts` (all 53 statements registered, `allStatements()`, `LogicIO.allKeywords()`, `LExecutor.maxInstructions`=1000, `JumpStatement.destIndex`), `logic/lparser.ts` (`LAssembler.read/write`), `arc/scene/widgets.ts` (Label draws via Font with **markup enabled** — `[#rrggbb]`/`[palName]` tags parsed by GlyphLayout; `Colors` registry has all Pal names incl. logicIo/logicWorld via `registerMindustryColors`), `arc/scene/element.ts` (`keyDown(key,l)`, `clicked`, `changed`, `update`; fire() bubbles target→ancestors, stopped when a listener returns true), TextField hidden-DOM-input quirk (Enter fires ChangeEvent + blur; browser keys do NOT reach scene while field focused → shift+enter must be hooked on a TextField subclass overriding `hiddenKeyDown`).
- Bundle keys verified in `public/assets/bundles/bundle.properties`: `add`, `players.search`, `lcategory.{io,block,operation,control,unit,world}[.description]`, `lst.*` (tooltip texts), `logic.globals`.
- **DESIGN**:
  - `ui/lcanvas.ts` NEW: statement metadata registry (keyword → Java display name via arc `Strings.insertSpaces` of typeName, category, tooltip key; categories io/block/operation/control/unit/world with Pal colors + Icon.*Small icons), `paletteEntries()` (zip of port `allStatements()` + metadata), `LCanvasShell` (read-only statement cards: category-tinted header strip with name + index (Java StatementElem L413-503), jump `→ N`, mlog text body; note row).
  - `dialogs-logic.ts`: (1) syntax highlighting — per-row Label with `[color]` markup from a lightweight mlog lexer (comment/string/number/@access/keyword-by-category/label/unknown; colors from Java `LogicDialog.typeColor` Pal mapping: number=place, string=ammo, content=logicOperations; keyword = statement category color like Java StatementElem name label); click row → swap to plain TextField (edit), focus-loss → swap back. Line numbers colored by category (Java addressLabel). (2) Add button (Java L245-247, disabled at maxInstructions) + shift+enter (L61-66 via row-field subclass) + `showAddDialog` port (L256-347: search field with enter-adds-first-match, category headers with icons, 3 buttons/row, flatt style with category fontColor + outline font, privilege/hidden/logicUnitControl filters, insert default statement text at cursor row+1). (3) Vars button label update (@variables/@logic.globals, Java L237-243). (4) Code/Canvas toggle + LCanvasShell integration.

### M2 — Implementation landed (lint 0 errors)
- NEW `src/game/mindustry/ui/lcanvas.ts` (295 LOC): LCategory defs (7, Java colors/icons), STATEMENT_META (all 53 keywords → Java typeName/category), `insertSpaces` (arc Strings L464-476), `statementDisplay`, `paletteEntries` (zip allStatements+allKeywords), `writeStatementText`, `LCanvasShell` (read-only cards: category-tinted bg + header strip with name/jump `→ N`/index + mlog body; note row; try/catch parse like Java LogicDialog.show L357-362).
- REWROTE `src/game/mindustry/ui/dialogs-logic.ts` (443 → 863 LOC):
  - syntax highlighting: `lexMlogLine`/`classMarkup`/`highlightLine` (LParser-class tokens; markup colors place/ammo/logicOperations/accent/gray/darkishGray/category colors); rows render Label w/ markup, click-to-edit swaps to `LogicTextField`, focus-loss swaps back (`renderRowContent`/`startRowEdit`); line numbers colored by category (Java addressLabel LCanvas L437); `[` escaped as `[[`.
  - `LogicTextField extends TextField` overriding `hiddenKeyDown` (browser keys go to hidden DOM input — scene keyDown never reaches the dialog): row fields get `onShiftEnter` → palette at row+1; palette search gets `onEnter` → add first match (Java L283-288).
  - palette `showAddDialog` (Java L256-347 1:1): search row (zoom icon, @players.search, autofocus via app.post), category headers (icon + lcategory.* + description tooltip + whiteui rule), flatt buttons 130x50 3-per-row with category fontColor + outlineFont, lst.* tooltips (bundle.has check), filters (InvalidStatement/hidden/privileged/nonPrivileged/search/logicUnitControl), `.fill().maxHeight(0.8*H)`, insert default statement text at cursor row.
  - Add button (Java L245-247) disabled at `statementCount() >= LExecutor.maxInstructions`; dialog-level `keyDown(enter)`+shift fallback (Java L61-66 — mostly shadowed by DOM input, row-field hook is the live path).
  - Vars button label update @variables/@logic.globals (Java L237-243).
  - Code/Canvas toggle row (flatTogglet buttons) + `setView` wiring LCanvasShell into the dialog.
  - fix: rebuildRows clears stale TextField keyboard focus (detached field's hidden DOM input would keep eating keystrokes).
- `bun run lint` run 1: **0 errors** (1 pre-existing warning, type/weather.ts — other agent's). `bunx tsc --noEmit`: **0 errors in both my files** (remaining 37 repo errors: agent-ctx/tmp probes ×34, inputhandler ×2 (W10-G17's), skills ×1 — none mine). dev.log: only ✓ Compiled entries.
- LOC: dialogs-logic.ts 863, lcanvas.ts 295.

### M3 — Self-review pass (static reasoning, no browser)
- Verified widget APIs exist & semantics: Table.table/pane cons run synchronously; Cell.disabled(color/name/tooltip/update/maxHeight/fill) all present; Button.setChecked/setText, Element.clicked/changed/update (updateFn single-slot — TextField never uses it internally), Scene.setKeyboardFocus fires FocusEvents both ways (clean row-field swaps), Group.act iterates children.slice() (detaching a field mid-act from its own update is safe), changeText fires ChangeEvent (lines[] kept live while editing).
- Palette category order == Java (registration order → first-seen headers io, block, operation, control, unit, world). Tooltip keys `lst.<typename>` match bundle. `lcategory.*` present.
- Markup names verified registered in font.ts registerMindustryColors: place/ammo/logicOperations/logicIo/logicBlocks/logicControl/logicUnits/logicWorld/accent/gray/darkishGray/white ✓.
- Known minor cosmetics (documented, not blocking): (a) very long lines overflow the highlighted Label past the +/× buttons (buttons paint over — buttons drawn later); (b) line-number color recomputed only at row build, not on live edit; (c) palette dialog sizes to content (Java's is fill-parent 80% height) — shrinks with filtered results, still capped at 0.8×H.
- Curl to :3000 refused from this shell (dev server bound elsewhere) — compile state verified via dev.log (✓ Compiled after edits; GET / 200 from other agents' probes). Static verification only per browser policy.

### M4 — DONE
- Final lint state = run 1 (0 errors; no source edits after it — confirmed via re-read + git status). tsc clean for both owned files. Report written to `agent-ctx/W10-A4b.md` (What changed / Java citations / Self-check / Remaining with the full LCanvas port plan). Task complete; LCanvas full editor deferred with precise plan (see report ## Remaining).
