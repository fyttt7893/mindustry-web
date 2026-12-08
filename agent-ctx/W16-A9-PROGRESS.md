# W16-A9 PROGRESS — canBreak (R9-3) + Editor save state (R9-21)

## Task list
1. R9-3: Port `canBreak` conditions — cores/protected blocks can't be deconstructed.
   - Java refs: Block.canBreak(Tile), overrides (CoreBlock? BuildBlock? others), InputHandler.tryBreakBlock gate.
   - Port: Block base + inputhandler.ts call-sites + CoreBlock override (coordinate w/ A7).
2. R9-21: Editor half-finished map state lost. Investigate editor save flow
   (dialogs-editor.ts + MapIO / maps list refresh + playtest round-trip session).

## Findings

### R9-3 Java (verified, exact citations)
- NOTE: brief path `/home/z/mindustry-ref/mindustry/core/...` is WRONG in this sandbox; actual
  mirror = `/home/z/mindustry-ref/core/src/mindustry/**` (same v159.7 tree).
- `Block.java` L611-613: `canBreak(Tile)` default `true`.
- `CoreBlock.java` L172-175: `canBreak` → `state.isEditor()` (cores breakable ONLY in editor).
- `LogicBlock.java` L114-121: `canBreak` → `accessible()` = `!privileged || state.rules.editor || state.playtestingMap != null || state.rules.allowEditWorldProcessors`.
- `SwitchBlock.java` L31-38, `MemoryBlock.java` L31-38, `MessageBlock.java` L64-71: same accessible() (no playtesting clause).
- `Build.java` L316-320 `validBreak(team,x,y)`: `tile != null && tile.block() != Blocks.air && (tile.block().canBreak(tile) && (tile.breakable() || state.rules.allowEnvironmentDeconstruct)) && tile.interactable(team)`.
- `InputHandler.java` L2342-2346 `tryBreakBlock` → validBreak → breakBlock; L2387-2389 validBreak → Build.validBreak.
- Other consumers to port-check: MobileInput L420/L701, InputHandler L1682/L1893 (select/box area), BuilderComp L190 (unit executes deconstruct plan).


## Landed changes

### R9-3 (canBreak)
- `src/game/mindustry/world/blocks/storage.ts` L282-291 — NEW `coreCanBreak` (Java CoreBlock.java
  L172-175 `canBreak → state.isEditor()`). Clearly-marked W16-A9 section; A7's regions untouched.
- `src/game/mindustry/world/blocks/apply.ts` L618-620 — wire `b.canBreak = coreCanBreak` on all
  6 core blocks (core-shard…core-acropolis), same style as existing canPlaceOn/canReplace wiring.
- `src/game/mindustry/world/blocks/logicblocks.ts` L1224-1254 — NEW `logicCanBreak` (Java
  LogicBlock.java L118-121 incl. playtestingMap clause) + `logicAccessibleCanBreak` (Java
  SwitchBlock L35-38 / MemoryBlock L35-38 / MessageBlock L68-71, no playtest clause).
- `src/game/mindustry/world/blocks/apply.ts` L683-710 — wire canBreak on processors / memory /
  message / switch (incl. world-* privileged variants).
- Verified pre-existing port plumbing (NO edit needed): `block.ts` L1145-1148 canBreak base=true;
  `inputhandler.ts` L2065-2072 validBreak = Build.validBreak (Build.java L316-320) incl. canBreak;
  tryBreakBlock L1838-1841; removeSelection L2917-2923; plan-exec L3051-3052 (= BuilderComp L190);
  mobileinput L742/L1309 gate on validBreak/tryBreakBlock. `tile.ts` L634-636 breakable() matches
  Java Tile.java L461-462.
- Compile check: dev.log ✓ (Compiled in …ms, no errors).

