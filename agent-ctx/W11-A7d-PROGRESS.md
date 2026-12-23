# W11-A7d Progress — messages finish (tutorial runtime finish line)

## Task
Batch 4 (final push): fix 4 tsc errors in ui/dialogs-messages.ts (L67 Core.graphics null +
getWidth/getHeight on GraphicsApi; L233 Content[] cast needs `as unknown as`), verify A7c's
mapobjectives wiring is COMPLETE (game/logic.ts per-tick update, hud.ts mission label,
renderer.drawOverlays markers, env-binding markers/markerFactory + setrule mapArea fix,
capture → disableWorldProcessors + clearObjectives), static hand-trace the Onset timeline,
tsc 0 errors + lint (max 2). NO browser.

## Ownership (batch 4)
ui/dialogs-messages.ts, logic/mapobjectives.ts, logic/env-binding.ts, logic/logic.ts,
game/logic.ts, ui/hud.ts (mission label), core/state.ts.

## Milestones
- [t0] Progress file created. Read shared brief (batch 4 addendum), A7/A7c progress, D2 spec,
  R3 audit. tsc: exactly the 4 dialogs-messages.ts errors remain in src/.
- [t1] Type fixes landed in ui/dialogs-messages.ts: L67 → Core.graphics?.width/height
  (GraphicsApi exposes width/height fields — convention from hud.ts L502-503);
  L233 → `as unknown as SectorPreset[]` (+ type-only import, same pattern as
  dialogs-gameover.ts L127). tsc: src/ 0 errors (70 pre-existing agent-ctx
  scratch errors remain, same set as before my edits).
- [t2] WIRING AUDIT (A7c plan vs code):
  - game/logic.ts: ✅ objectivesRuntime.update() per tick (L117-119, !isEditor,
    before updateEntities — Logic.java L581-583); ✅ sectorCapture 1:1
    (waves=false → sector-null early return → captureSector → attackMode=false
    → disableWorldProcessors=true → clearObjectives — Logic.java L393-425);
    ✅ campaign checkGameState attackMode !waveTeam.isAlive() branch.
  - env-binding.ts: ✅ markers (stateMarkers view) + markerFactory
    (createMarkerByName) + uiHooks (setLogicMessageUI) + formatIcons + LogicFx
    34-entry registry + setMapArea → applyMapArea (R3-D1: rules.limitX/Y/W/H
    set) + rebuildBlockfrag hook. lexecutor ban/unban calls it (L1740/1751).
  - mapobjectives.ts: ✅ 13 objective types + 7 markers 1:1 (spot-verified
    ShapeTextMarker L840-948, WorldLabel.drawAt L88-135 vs Java — exact incl.
    Drawf.text() z, autoscale divisor, m:ss timer format); parse =
    JsonIO L289-347 2-pass; writeback registered via setObjectivesWriteSync.
  - stats: ✅ coreItemCount (storage.ts L164 = CoreBlock.java L841),
    enemyUnitsDestroyed (unit.ts L1103 = Logic.java L219-224), placedBlockCount
    (buildblock.ts L787 + plans.ts L564 = BlockBuildEndEvent, Logic.java L56-59).
  - MISSING (found): (a) initMessagesUI() NEVER called — message hooks, marker
    draw pass, cutscene driver, capture announce all dead; (b) hud.ts L1394
    objectives label still the "raw JSON until objectives wave lands" placeholder;
    (c) setBlockfragRebuild never registered; (d) map-area change never rebuilds
    the cached darkness texture (Java checkMapArea → renderer.updateAllDarkness,
    LExecutor.java L1848-1850/1869-1871) → expanded areas stay black.
- [t3] FIXES LANDED:
  - hud.ts: objectives label branch (HudFragment.java L1081-1096 — qualified
    non-hidden text() joined "\n[white]", formatIcons, overrides standard
    status when non-empty); initMessagesUI() called at end of
    HudFragment.build(); setBlockfragRebuild(() => this.blockfrag.rebuild()).
    Import cycle hud↔dialogs-messages verified safe (function decls hoisted,
    zero module-eval derefs both directions).
  - env-binding.ts setMapArea: on change → renderer.blocks.reload() (port's
    updateDarkness full-rebuild equivalent, BlockRenderer.java L309-322) +
    minimap.updateAll() (Renderer.java L251-254). renderer/minimap imports
    lazily dereferenced (hook body only) — no module-eval TDZ.
  - tsc after: src/ 0 errors.
- [t4] ONSET HAND-TRACE findings → 2 more fixes (game/logic.ts, my file):
  - VANILLA GROUND TRUTH (msav dumps): groundZero = waves:true/waveTimer:false/
    waveSending:false + Timer objectives firing spawnWave/allowWaves flags →
    processor #2 runs `setrule waveSending true` + `setrule waveTimer true`
    (campaign wave pacing is DRIVEN BY THE TUTORIAL); onset = no `waves` key
    (Java Rules.waves default false) + waveTimer:false → spawns list DORMANT
    forever. Java campaign rules = pure map JSON (SaveVersion.readRules
    L193-204) — the mode preset is custom-game-only (MapPlayDialog L52).
  - REMOVED the W3-a beginRun `waveTimer=true` force (game/logic.ts): it
    activated the dormant spawn lists on ALL campaign maps (onset: Serpulo
    daggers after 30 min; groundZero: waves before the tutorial allows).
    Custom games keep waveTimer via dialogs.ts applyRules(mode) (1:1).
  - ADDED WorldLoadEvent campaign overrides (Logic.java L96-120): coreIncin-
    erates/infiniteResources/allowEditRules/allowEditWorldProcessors=false,
    worldProcessorPlayerLink=false, planet enemy modifiers (erekir: malis
    buildSpeedMultiplier ×= 0.4, infiniteResources+fillItems via
    enemyInfiniteItems). Fired from startGame 'contentcreate' (core/game.ts
    L238) — after final rules. tsc: src/ 0 errors.
  - CROSS-FILE PATCH for orchestrator (dialogs-campaign.ts = A6d's):
    L1189 `const rules = map.applyRules(Gamemode.survival);` →
    `const rules = map.rulesBase(new GameRules());` (+ add GameRules to the
    L73 state import). Java campaign launches never apply a mode preset —
    The Onset must keep waves:false (survival preset wrongly sets waves=true
    → skip-wave button appears + manual skip spawns the dormant list).
- [t5] Restored agent-ctx/W11-D2-onset-code.txt after accidentally overwriting
  it with a groundZero dump (regenerated via W11-D2-dump-onset.ts default
  path: 806 lines, 743 buildings — byte-identical parse). gz dump now at
  agent-ctx/tmp/gz-dump.txt.
- [t6] Timeline trace COMPLETE (see deliverable W11-A7d.md §Self-check): t=0
  label = "Obtain: 0/60 ⛏Beryllium" (objectives branch overrides wave status);
  ShapeText marker @ world (2320,848)=tile(290,106) at Layer.overlayUI via
  renderer.drawOverlays; 20-objective chain verified mechanism-by-mechanism
  (stats/flags/processors/setrule mapArea + darkness rebuild); capture →
  announce("@sector.capture.current", 5) + processors halt + objectives clear.
- [t7] FINAL: tsc src/ 0 errors, lint clean (2 passes). Deliverable written:
  agent-ctx/W11-A7d.md (What changed / Java citations / Self-check with full
  timeline trace / Remaining incl. the dialogs-campaign cross-file patch).
  DONE.
