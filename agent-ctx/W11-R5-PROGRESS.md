# W11-R5 Progress — Fresh-eyes 1:1 review of wave's biggest NEW code

## Task
REPORT ONLY. Reviewed (t0): brief + batch-3 addendum read.

## Findings log
- [t1] buildblock.ts (976L) fully read + line-by-line vs ConstructBlock.java (533L) + Build.java + BuilderComp.java L211 + arc Tile.relativeTo + saveio writeAll/readAll order.
  - IO verified: writeAll=writeBase+write (no missing super.write); saveio sets tile BEFORE readAll (L656→L676) so read()'s this.tile! safe; 255 sentinel + revision gating exact.
  - Defects: layer (blockBuilding) missing; setDeconstruct/setConstruct constructColor resets missing; tapped() blocks decon; checkRequired !infinite guard dropped (latent); isOverPlacementLimit missing. Integration gaps for A1c: quickRotate/instantBuild/derelict/placeBegan/placeEnded/dead=true/floor-branch.
- [t2] distribution.ts duct/conduit sections (L917-2700) vs Duct/Conduit/ArmoredConduit/DuctRouter/OverflowDuct/DuctBridge/DirectionBridge/DirectionLiquidBridge/ItemBridge/BufferedItemBridge/LiquidBridge + Autotiler.java.
  - Autotiler buildBlending/transformCase/SliceMode/topHalf/botHalf verified 1:1. Re-blend on neighbor change verified (updateProximity notifies neighbors).
  - Defects: D1 HIGH ConduitBuild.acceptLiquid missing (backflow/mixing, no noSleep); D2 MED LiquidBridgeBuild.acceptLiquid missing; D3 MED-HIGH crash: DirectionLiquidBridgeBuild inherits acceptItem → items!.total on null (duct→linked r-bridge-conduit); D4 MED findLink scan ≠ Java lastBuild heuristic (overwrites existing links); D5 shouldConsume missing (phase-conduit power); perf: per-frame findRegion strings; UI: drawSelect/drawConfigure/onConfigureBuildTapped missing.
  - Verified-OK: all duct/conduit/duct-router/overflow-duct/bridge update+IO math (ItemBuffer clamp is Java-quirk-exact L66), occupied handling, directions (relativeTo/absoluteRelativeTo/relativeToEdgeOf byte-equal), caps, rotateRegions, blending fns incl. armored isDuct gate + LiquidJunction set.
- [t3] apply.ts BeamDrillBuild (L1000-1279) vs BeamDrill.java: essentially 1:1 — updateTile/updateFacing/updateLasers(nearbySide byte-identical)/draw (incl. (id%9)*9 vs id*9 asymmetry, Drawf.laser delegation, xorshift128+ Rand port, glow blend)/write/read v1/canPlaceOn. Constants Java-exact (Color.sky mul verified vs arc L403-408). Gaps LOW: drawPlace preview, drillspeed bar, ambientSound.
- [t4] tsc: 0 errors in the 3 reviewed files (102 total project errors all pre-existing: agent-ctx scratch + mapobjectives.ts A7 partial).
- [t5] Wrote final report agent-ctx/W11-R5.md. DONE.
