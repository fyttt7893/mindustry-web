# W10-G17-R2 — Schematic placement (G17) + inputhandler fixes + B2 payload hooks

RESUME of W10-G17 (died before writing code; left ONE broken call:
dialogs-schematics.ts L1281 `control.input.useSchematic(s)` — tsc error,
method didn't exist).

## Ownership
- `src/game/mindustry/input/inputhandler.ts` (full)
- `src/game/mindustry/ui/dialogs-schematics.ts` (full)

## Mission checklist — ALL DONE
1. [DONE] `useSchematic` on InputHandlerImpl: Java DesktopInput.useSchematic
   (L529-537) + Schematics.toPlans (L294-302) + hover-follow (DesktopInput L596-599)
   + click-place flushPlans (InputHandler L1823-1832, DesktopInput L701-702) +
   right-click/ESC clear (DesktopInput L736-738) + ghost drawing (DesktopInput
   drawBottom L174-186) + scroll-rotate (DesktopInput L830-844 / rotatePlans
   InputHandler L1558-1583) + Z/X flips (DesktopInput L643-649 / flipPlans L1596-1616).
2. [DONE] Fix tsc errors inputhandler.ts ~L1878/1879 (Block|null in canRepairDerelict).
3. [DONE] B2 follow-up #2: payload pickup hook in tileTapped
   (canControlSelect/onControlSelect; Java InputHandler L749-766 control-select path).
4. [DONE — stretch] drag-select selectSchematics (F key, DesktopInput L613-632 +
   break-drag copy L779-791 + drawSelection L140-142) + flipPlans.

## Findings (pre-implementation)
- dialogs-schematics.ts ALREADY has: dispatchSelect (L1273-1284, card click →
  useSchematic+hide / menu → info / schematicsAllowed rule gate) and the chat-key
  Enter confirm (L1181-1184 → dispatchSelect(firstSchematic)). Both 1:1 vs
  SchematicsDialog.java L123-130/L189-198. ONLY the input-handler side is missing.
- Schematic class (dialogs-schematics.ts L558): tiles {block,x,y,config:SchemConfig,
  rotation}, width, height. `schemConfigValue()` (L487) converts tagged SchemConfig →
  runtime config value (Point2/Content/...) — reuse via direct import
  (cycle inputhandler↔dialogs-schematics already exists via ui/ui L49, runtime-only
  access, function declaration hoisted → safe both eval orders).
- Block has: schematicPriority (L844), planRotation (L1549), isVisible (L1200),
  acceptsUnitPayloads (L597), invertFlip (L667). CoreBlockDef in content/blocks-def
  (L2843) = instanceof CoreBlock. contentUnlockedNow = Java unlockedNow (research.ts L276).
- Building base has canControlSelect (building.ts L1833, false) but NOT
  onControlSelect → duck-type cast at the hook site.
- state.rules.possessionAllowed exists (state.ts L916) — gate the pickup like
  Java DesktopInput L423.
- tsc baseline (src/game only): inputhandler 1878/1879 + dialogs-schematics 1281
  (mine); blockconfig 93/102/214 = F6's.

## Milestones

### 2025-01-XX milestone 1 — useSchematic + full schematic placement loop (item 1) DONE
Edits to `src/game/mindustry/input/inputhandler.ts` (~290 lines added):
- Imports: `schemConfigValue` (value) + `Schematic` (type) from dialogs-schematics
  (no new cycle — ui/ui → dialogs-schematics → inputhandler already existed;
  runtime-only access both ways); `CoreBlockDef` from content/blocks-def.
- New fields: `selectPlans: BuildPlan[]` (Java InputHandler L103), `schematicX/Y`
  (DesktopInput L46-47). Cleared in begin()/reset()/updateState(menu)/pickBlock
  (DesktopInput L610-612)/cancelPlace.
- `useSchematic(schem, checkHidden=true)` (DesktopInput L529-537) + `isUsingSchematic()`
  (InputHandler L910-912) + private `toPlans` (Schematics.java L294-302: center on
  cursor via int-div width/2, drop invisible-except-cores + locked, sort by
  -schematicPriority; config via schemConfigValue) — inputhandler.ts ~L884-938.
- `pointConfig` (BuildPlan.java static), `rotatePlans` (InputHandler L1558-1583),
  `flipPlans` (L1596-1616 + Block.flipRotation) — ~L940-1047.
- `flushPlans` (InputHandler L1823-1832, validPlace-gated copies; affordability =
  existing hasAll/stuck queue pass) after flushLinePlans ~L1630.
- pollInputPlayer: hover-follow (DesktopInput L596-599) ~L642; left-click stamp
  branch before isPlacing (DesktopInput L701-702) ~L682; right-click deselect
  clear (L736-738) ~L762.
- update(): ESC clears ghosts via isUsingSchematic (cancelPlace); Z/X flips
  (DesktopInput L643-649, Binding.schematicFlipX/Z, FlipY/X) ~L556.
- wheelHandler: scroll rotates ghosts (DesktopInput L841-843, chat-gated) ~L2395.
- drawOverlays: per-plan validPlace-tinted ghost draw (DesktopInput drawBottom
  L174-186; drawOverPlan config-top pass not ported) ~L2459.
- Header DEVIATIONS note updated (drag-select creation + save hint NOT ported).

### 2025-01-XX milestone 2 — tsc errors fixed (item 2) DONE
- canRepairDerelict (~L2127): extracted `const block = tile.build.block` with a
  null guard (TS couldn't narrow the aliased `build.block` property path).
- dialogs-schematics L1281 error resolved implicitly by useSchematic existing.
- `bunx tsc --noEmit`: **0 errors in src/game** (all of them, incl. blockconfig —
  F6 evidently landed). Remaining errors only in agent-ctx/tmp + skills/ (not ours).

### 2025-01-XX milestone 3 — B2 payload pickup hook (item 3) DONE
- tileTapped (~L1957-1972): payload control-select branch before the configurable
  branch — `state.rules.possessionAllowed && blk.acceptsUnitPayloads &&
  build.canControlSelect(pu)` → duck-typed `onControlSelect(pu)` (PayloadControlBuild
  type alias; base Building lacks onControlSelect) → consume tap. Java citations:
  InputHandler.buildingControlSelect L749-766, DesktopInput L423-434 (possession).
  Note: player units are core-spawned (spawnedByCore=true) so canControlSelect
  rejects them — hook is live only for future non-core-spawned player units
  (matches Java: possession of factory units).

### 2025-01-XX milestone 4 — drag-select + flips (item 4 stretch) DONE
- `dialogs-schematics.ts`: NEW exported `createSchematicFromWorld(x1,y1,x2,y2)`
  (Java Schematics.create L389-443: normalizeArea clamp to maxSchematicSize=64,
  two-pass bounds+collect, multiblock footprint expansion, pos() dedupe,
  config re-tagged via schemConfigFromValue; fog gate skipped — no fog system).
  Imports += Mathf, CoreBlockDef. (~L604-682)
- `inputhandler.ts`: fields schemX/schemY + lastSchematic (DesktopInput L52-53,
  InputHandler L97); F keyTap starts drag (L613-616), F release creates +
  useSchematic (L618-632); break-drag origin doubles as schematic origin
  (L740-744); right-release with F held: capture → removeSelection(64 clamp)
  → useSchematic (L779-791); Q also clears ghosts (L610-612);
  removeSelection/drawBreakSelection parameterized maxLength;
  drawSchematicSelection (InputHandler.drawSelection L1757-1795, double-stroke
  accent rect; "WxH" label skipped — no world-space font) + preview wiring
  (DesktopInput L140-142).
- rebuildSelect (B-key rubble rebuild) NOT ported; save-hint UI NOT ported
  (needs hud.ts — F6 owns).

### 2025-01-XX milestone 5 — verification DONE
- `bunx tsc --noEmit`: my files (inputhandler.ts, dialogs-schematics.ts) ZERO
  errors. Whole src/game was 0 mid-session; 3 NEW errors appeared at the end in
  `ai/types/command-ai.ts` (C4b's in-flight edits — missing builder-ai/miner-ai
  modules mid-write). NOT mine; untouched.
- `bun run lint` (runs 1 AND 2 of 2): COMPLETELY CLEAN project-wide (no output).
- Dev-server smoke test (no browser): `curl localhost:3000/` → 200,
  Turbopack compiled my modules fine (dev.log: GET / 200 compile: 149ms).
- Cycle safety re-verified: inputhandler ↔ dialogs-schematics both directions
  runtime-only; dev compile confirms no TDZ/boot crash.

## Remaining work (for follow-ups)
1. Floating "@schematic.add" save hint (DesktopInput L108-117 table +
   InputHandler.showSchematicSave L1534-1556): needs a HUD-fragment table in
   hud.ts (F6-owned). lastSchematic is already maintained by the drag-select.
   The save flow itself (name prompt → overwrite-confirm / schematicsStore.add
   + checkSchematicTags + showInfoFade + SchematicCreateEvent) can live in
   dialogs-schematics.ts (store + showTextInput helpers are local there).
2. rebuildSelect (B key): drag → rebuildArea (rubble→plans) — DesktopInput
   L633-636/L625-631, InputHandler.rebuildArea — separate feature.
3. drawOverPlan / drawPlanConfigTop overlay for ghosts (Java draws config tops
   like sorter items over the ghosts; port has no drawPlanConfigTop).
4. "WxH (area)" label on the drag rect (needs world-space font pass).
5. splan single-plan drag-to-front/move (DesktopInput L653-660/L705-712) —
   pre-existing gap, unrelated to schematics.
6. Payload pickup hook is dormant for the default player (spawnedByCore=true
   → canControlSelect false); goes live with unit possession (factory units).
