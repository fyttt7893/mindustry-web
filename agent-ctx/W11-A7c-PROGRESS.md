# W11-A7c Progress — tutorial runtime (MapObjectives engine, complaint #7)

## Task
Make The Onset's vanilla tutorial work end-to-end. A7's investigation (W11-A7-PROGRESS.md) found the
tutorial = MapObjectives engine (20 objectives in rules JSON + world markers + HUD mission label), with
the 5 world processors as flag-triggered side-effects. A7b never started; A7's partial mapobjectives.ts
(1258L, 32 tsc errors, not imported anywhere) exists and is my starting point.

## Ownership (batch 3)
logic/mapobjectives.ts, logic/env-binding.ts, logic/logic.ts, game/logic.ts, NEW ui/dialogs-messages.ts,
ui/hud.ts (mission label + ban/unban only), core/state.ts. Mission text also names R3 D1 (env-binding:490
setrule mapArea) + D4-D7 LOW fixes (logicblocks readable, lexecutor ban/unban rebuild, message-block world
text, effect registry) as mine. lexecutor.ts/logicblocks.ts edits are scoped to those named defects only.

## Plan
1. mapobjectives.ts full rewrite: fix imports (Interp→entities/effects, UnitType→content/units,
   formatIcons→ui/icons), literal-type fields, duplicate `text` field/method (TS can't have both → field
   renamed with citation), Color.toFloatBits→abgrPacked, worldLabel autoscale divisor (0.2*camerascale+0.05),
   PointMarker Scl.scl on stroke, ShapeMarker Fill.arc, LineMarker lineColors gradient, validate(),
   completed/countup parse+writeback (arc Json.writeFields writes private non-transient fields when
   != default — Java field order insertion), stateMarkers (Java state.markers).
2. env-binding: wire markers/markerFactory to mapobjectives (setmarker/makemarker live), setMapArea→
   real rules.limitX/Y/W/H via lexecutor checkMapArea(set=true) (D1), effects registry (D7: LogicFx
   34-entry table + color double→Color adapter), uiHooks→dialogs-messages (Java UI/HudFragment paths),
   formatIcons real.
3. lexecutor: D5 ban/unban blockfrag rebuild hook (Java: only Block set changes, !headless).
4. game/logic.ts: objectives.update per tick (Logic.java L581-583, !isEditor, before updateEntities),
   campaign checkGameState branch (L327-358) + sectorCapture (L394-425: waves=false, attackMode=false,
   disableWorldProcessors=true, clearObjectives).
5. dialogs-messages.ts NEW: LMessage display 1:1 (announce=UI.announce black3 outlineLabel fadeOut pow4In,
   notify=scheduleToast(3.5s queue)→hudfrag.showToast, toast=UI.showInfoToast, mission=rules.mission),
   SectorCaptureEvent announce listener, cutscene camera pan consumption (Java InputHandler L941-947),
   marker draw registration via renderer.drawOverlays (Renderer.java L385-400, scaleFactor=4/getDisplayScale).
6. hud.ts: replace L1394 placeholder with Java objectives label branch (HudFragment L1081-1106) + register
   blockfrag rebuild + initMessagesUI.
7. state.ts: setObjectivesWriteSync hook called in write() — writes completed/countup into raw JSON at
   Java field-order positions (keeps map round-trip byte-exact when nothing deviates).
8. logicblocks: D4 readable (caller's privileged/team + !block.privileged), D6 MessageBuild.drawSelect
   (Java MessageBlock drawSelect: outline font 1/4 scale, 90f wrap, black 0.2 bg).

## Milestones
- [t0] Progress file created. Recon complete: all infra verified (state.rules.objectives raw JSON +
  objectiveFlags Set + stats.coreItemCount wired in storage.ts + placedBlockCount in buildblock/plans +
  enemyUnitsDestroyed in unit.ts + selectedUnits + CommandAI.hasCommand + bundle onset.*/objective.* keys
  + renderer.drawOverlays@Layer.overlayUI + Fonts/GlyphLayout/Lines/Fill.arc/lineColors + captureSector
  in research.ts + SectorCaptureEvent exists). Java MapObjectives.java (1517L) fully read.
