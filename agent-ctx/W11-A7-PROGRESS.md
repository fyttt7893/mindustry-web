# W11-A7 Progress — worldproc tutorial runtime (complaint #7)

## Task
The Onset (first Erekir sector) shows NO tutorial. 5 pre-placed world processors load with
vanilla logic code (byte-exact), LExecutor has message/cutscene/setrule/spawn registered —
nothing displays. Find the runtime gap, make the vanilla tutorial work end-to-end.

## Ownership
- mindustry/logic/** (env-binding/logic/lexecutor/lparser)
- world/blocks/logicblocks.ts
- game/logic.ts
- NEW ui/dialogs-messages.ts (message overlay UI)
- message hooks in core/state.ts if needed
- Constraint: 152/152-chunk Onset save round-trip MUST keep passing.

## Plan
1. Dump the 5 processors' logic source from onset msav (adapt W10-A4a-parse-onset.ts).
2. Compare Java LogicBlock.updateTile cadence/privileged path vs our logicblocks.ts.
3. Java message/cutscene display path (LMessage → UI) → port to ui/dialogs-messages.ts.
4. SectorPresets The Onset rules vs our game/logic.ts + core/state.ts rules.
5. Hand-trace first processor statements through lexecutor.ts; document message timeline.

## Milestones
- [t0] Created progress file. Starting investigation.
- [t1] INVESTIGATION COMPLETE — root cause found:
  - Dumped all 5 Onset world processors (adapted W10-A4a parser, assets path
    public/assets/maps/erekir/onset.msav — /home/z/mindustry-ref is mounted).
    Code = setrule mapArea (x2), spawn @stell x2 (defStart), fetch/sensor
    breachAmmo flag, setrule unitBuildSpeed. NO message instructions — the
    processors are NOT the tutorial text source.
  - The vanilla tutorial is the **MapObjectives system**: the Onset rules tag
    JSON contains a 20-entry `objectives` array (Item/BuildCount/CoreItem/
    Research/UnitCount/CommandMode/Timer/DestroyUnits/DestroyBlock/Flag) with
    ShapeText/Text world markers (@onset.* bundle keys) + flags (defStart/
    defDone/openMap/breachAmmo) that pair with the 5 processors.
  - Port gap: `state.rules.objectives` is stored as RAW JSON only (state.ts
    L1052, hud.ts L1394 placeholder comment, env-binding.ts L307 no-op markers).
    No runtime → no tutorial. Java: MapObjectives.java (1518 lines),
    HudFragment.java L1081-1106 (mission label override), Renderer.java
    L385-400 (marker draw), Logic.java L581-583 (objectives.update per tick).
  - Existing infra verified: objectiveFlags Set, setrule mapArea + limitMapArea
    draw/build gating, GameStats (placedBlockCount incremented at inputhandler
    L1950 + plans L564; coreItemCount NOT wired anywhere; enemyUnitsDestroyed
    NOT wired), command-mode selectedUnits EXISTS (inputhandler L258/L2897,
    W10-C4b-R2), CommandAI.hasCommand exists, bundle has all onset.* keys,
    renderer.drawOverlays[] extension point at Layer.overlayUI, Fonts/GlyphLayout/
    Lines.poly/Fill.rect/Scl all ported.
  - Plan: NEW logic/mapobjectives.ts (runtime + parse + markers + WorldLabel
    draw), NEW ui/dialogs-messages.ts (mission text provider + overlay draw
    registration), logic.ts hooks (per-tick update + lazy rebuild +
    UnitDestroyEvent stats), env-binding markers/markerFactory wiring,
    hud.ts placeholder hook (4 lines), storage.ts coreItemCount = report patch.
