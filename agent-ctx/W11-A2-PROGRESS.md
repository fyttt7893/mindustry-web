# W11-A2 Progress — Erekir ducts/conduits rendering (user complaint #2)

## Task
Erekir ducts/conduits (管道) do not render. Block data exists but placing shows nothing/wrong sprites.
Port rendering 1:1 with vanilla Java (Duct.java, Conduit.java, DuctRouter, DuctBridge, ArmoredConduit).

## Ownership
- src/game/mindustry/world/blocks/transport2.ts
- src/game/mindustry/world/blocks/distribution.ts (duct/conduit sections only)
- duct/conduit rows in src/game/mindustry/content/blocks.ts

## Milestones
- [t0] Brief read; progress file created. Starting Java reference search.
- [t1] `/home/z/mindustry-ref` was MISSING in this sandbox — restored it: sparse-cloned
  Anuken/Mindustry @ tag v159.7 (core/src) + Anuken/Arc @ archash 208a754044
  (arc-core/src) into the expected layout. Available for the whole wave now.
- [t2] Java read: Duct.java, Conduit.java, ArmoredConduit.java, LiquidBlock.java,
  DuctRouter.java, DirectionBridge.java, DuctBridge.java, OverflowDuct.java,
  Autotiler.java (buildBlending/transformCase/sliced/topHalf/botHalf/blends helpers),
  Drawf.liquid (L384-396), Blocks.java L2177-2455 (erekir duct/conduit rows).
- [t3] TS state: distribution.ts DuctBuild.draw = single rotated region + item
  (no top/bottom regions, no blendbits/blending slices); ConduitBuild.draw = single
  region (no top/bot/liquid at all → INVISIBLE/sprite-missing conduits);
  DuctRouterBuild inherits RouterBuild.draw (region+item — wrong);
  DirectionBridgeBuild.draw = region+dir but NO bridge/link visuals;
  apply.ts wires overflow/underflow-duct → OverflowGateBuild (Java: OverflowDuct).
  Sprites ALL exist in sprites.aatls (duct-top/bottom-0..4, armored-duct-top-0..4,
  conduit-top/bottom-0..4 + cap, pulse/plated/reinforced-conduit-top-0..4 + caps,
  duct-router-top, overflow/underflow-duct-top, duct-bridge-{bridge,bridge-bottom,dir,arrow},
  fluid-liquid/gas-<0..49>). Infra verified: Draw.scl/xscl/yscl, Layer.*,
  Tile.nearbyBuild/nearbyRot, Building.relativeTo/relativeToEdge/front/back,
  Edges.getFacingEdge, Liquid.animationFrames=50, getAnimationFrame().
  Drawf.liquid missing in port → will be file-local in distribution.ts.
- [t4] IMPLEMENTED in distribution.ts (+ ~700 LOC): file-local Autotiler port
  (atFacing/lookingAt/lookingAtEither/blendsArmored×2/ductBlends/conduitBlends/
  armoredConduitBlends/blendsDir/transformCase/buildBlending), SliceMode + sliced
  topHalf/botHalf (arc setX/setWidth semantics incl. mirrored right half),
  duct/conduit top/bottom-0..4 region tables with @Load fallbacks, conduit
  rotateRegions (4×2×50 padded fluid frames, lazy module cache), drawfLiquid,
  drawScl. DuctBuild: 1:1 draw (bot+extra sliced ducts+item lerp+top),
  onProximityUpdate blendbits, acceptItem/handleItem 1:1 (fixed missing
  progressv=-1, recDir=relativeToEdge). DuctRouterBuild.draw 1:1. NEW classes:
  OverflowDuctBuild, DirectionLiquidBridgeBuild, LiquidBridgeBuild.
  DirectionBridgeBuild.draw + drawBridge 1:1 (bridge span/bottom/arrows).
  ConduitBuild: full 1:1 (blendbits, caps, smoothed liquid, drawAt rotateRegions).
  LiquidRouterBuild.draw 1:1 (bottom + drawTiledFrames + region). Removed
  local trnsX/trnsY/lerpD. transport2.ts: fixed StackRouterBuild.acceptItem
  arg order (facingEdge.relativeTo(tile) semantics).
  ARG-ORDER BUG FOUND+FIXED while porting: Java `facingEdge.relativeTo(tile)` =
  direction FROM facing edge TOWARD tile — initial port had it inverted.
- [t5] tsc: src/ clean (only buildblock.ts L758 syntax error remains — W11-A1
  mid-edit file, not mine). blocks.ts rows verified == Java (no row edits
  needed; row discipline preserved).
