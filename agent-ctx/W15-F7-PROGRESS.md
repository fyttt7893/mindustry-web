# W15-F7 Placement interaction fix (round-8 items 9+10)

Task: (a) drag-line placement rotation follows drag direction + mouse wheel rotates (90°/notch,
shift/direction nuances per Java). (b) beam/power node + line blocks have distinct drag behavior
(line placement + link previews).

## Plan
1. Read Java InputHandler.java lineMode/lineModeBlocks/lineScale/getTranslate/lineRect + rotation
   from drag + scroll handling. Also DesktopInput.java + MobileInput.java line placement.
2. Diff port inputhandler.ts (grep line/rotation/scroll/wheel) + mobileinput.ts.
3. Implement verbatim; tsc; report.

## Log
- [t0] /home/z/mindustry-ref was MISSING (sandbox reset). Restored full v159.7 from codeload tarball
  (benefits all agents). Java ground truth gathered:
  - DesktopInput.java L676-680 updateLine on cursor move; L695-710 tap→selectX/Y+mode=placing+updateLine;
    L758-765 drag-rotation: on first scroll notch while dragging, rotation = (int)((angle(select,cursor)+45)/90)%4,
    overrideLineRotation=true; L832-844 axisTap(rotate) → rotation = mod(rotation+tap,4) + splan + updateLine/
    rotatePlans; L478-482 zoom gate: scroll rotates instead of zoom when placing rotatable block.
  - Binding.java L27 rotate=Axis(scroll), L86 zoom=Axis(scroll); KeyboardDevice.scrolled L64-66: axes[scroll]=-amountY,
    cleared each frame (postUpdate).
  - InputHandler.java L1943-1962 updateLine (linePlans + blockreplace getReplacement + handlePlacementLine);
    L2428-2505 iterateLine (diagonal→pathfindLine/upgradeLine, allowRectanglePlacement→normalizeRectangle, else
    normalizeLine; changePlacementPath; baseRotation from drag angle unless overrideLineRotation&&!diagonal;
    per-point rotation via Tile.relativeTo; conveyorPlacement backfill; ignoreLineRotation&&!mobile→fixed rotation).
  - Placement.java L29-125: pathfindLine/normalizeLine/normalizeRectangle/upgradeLine/calculateNodes.
  - PowerNode.java L159-181 drawPlace=getPotentialLinks preview (circles+lasers), changePlacementPath=calculateNodes
    with overlaps; BeamNode.java L108-110 same w/ Chebyshev range; Conveyor/Duct/Conduit handlePlacementLine=
    calculateBridges; ItemBridge L182-194 handlePlacementLine+changePlacementPath.
  - MobileInput.java L606-673 longPress→lineMode=true+updateLine; L880-898 line update+autoPan; L379-397 draw.
- [t1] Diffed port: line placement EXISTS (W12-R4/R12 landed updateLinePlans/iterateLine/overrideLineRotation/
  wheel handler + drag-rotation lock + zoom gate). Block flags (conveyorPlacement/allowDiagonal/
  swapDiagonalPlacement/allowRectanglePlacement/ignoreLineRotation) all set on the right blocks-def classes.
  MISSING: (1) block.changePlacementPath (InputHandler L2462) — power/beam nodes, lights, ALL bridges dragged
  a SOLID line instead of vanilla sparse calculateNodes placement — THE item-10 gap; (2) block.
  handlePlacementLine (L1960) — conveyor/duct/conduit/bridge bridge-conversion pass; (3) iterateLine mobile
  nuances (swapdiagonal L2432, ignoreLineRotation&&!mobile L2484 — both on W14-R4 M1's list, live in MY
  shared section so I did them); (4) wheel rotate sections missing the pollInputPlayer hasField gate (L583).
- [t2] IMPLEMENTED (inputhandler.ts only, my ownership):
  - imports: +PowerNodeBlock/BeamNodeBlock/LightBlockDef/ItemBridgeBlock/DirectionBridgeBlock/
    DuctBridgeBlock/StackConveyorBlock/DuctBlock.
  - updateLinePlans: junction-replacement + NEW handlePlacementLine() now gated on settings
    'blockreplace' (Java L1952).
  - iterateLine: +swapdiagonal flip (L2432-34), +changePlacementPath call (L2462-64), ignoreLineRotation
    now `&& !Vars.mobile` (L2484).
  - NEW: changePlacementPath dispatch (PowerNode overlaps Tile/Tile circle-rect; BeamNode !diagonal
    Chebyshev range+size-1; LightBlock placeRadius2; DirectionBridge Chebyshev range (Java default 4
    fallback — port ItemBridgeBlock inits range=0 and duct-bridge def doesn't set it); ItemBridge Chebyshev).
  - NEW: calculateNodes (Placement L92-125 verbatim, in-place points mutation), isSidePlace (L127-129),
    bridgePositionsValid (ItemBridge L157-164), bridgePlaceable (L143-145/L218-220), calculateBridges
    ItemBridge variant (L131-208, incl. rotated far-end config assignment) + DirectionBridge variant
    (L210-276, no configs), handlePlacementLine dispatch (Conveyor L94-98/Duct L123-27/Conduit L140-48/
    ItemBridge L182-90; StackConveyor+OverflowDuct excluded like Java's Block base; DirectionBridge
    excluded from link-config pass).
  - module fn circleRectOverlap (arc Intersector L638-660, STRICT <) after class.
  - wheelHandler: +scene.hasField() gate on drag-rotation lock, rotation bump, splan rotate, R+scroll
    rotateBlockPlaced (Java pollInputPlayer L583 early-return).
- [t3] VERIFIED: `bunx tsc --noEmit` → 0 src/ errors (agent-ctx/* noise only). eslint on
  inputhandler.ts → clean. (`bun run lint` full-repo OOM-SIGKILL'd — known 4GB issue; single-file pass.)
  dev.log: server serving 200s; stale module-not-found for cursor.ts predates my edits (transient,
  other agent). curl to :3000 refused from my shell (netns) — static verification only, per policy.
- [t4] Confirmed scroll plumbing: arc input.ts onWheel L568-589 normalizes browser deltas → ±1 notches
  (arc sign: down=+amountY) → Ev.Scrolled → Scene.scrolled (UI panes). Game-level zoom/rotate =
  inputhandler's own canvas listener (desktop-only, attachWheel L540). NO arc-level patch needed.
  Known deviation (reported): port rotates once per wheel EVENT (trackpads = many small events → rotation
  storms) vs Java per-frame last-wins axis (KeyboardDevice axes.put replaces; arc input.ts already
  accumulates 50px-unit notches — a future refactor could route the handler through an input.getAxis API).
- [t5] Cross-file patch to report: blocks.ts duct-bridge def missing `b.range = 4` (Java DirectionBridge
  L31); DuctBridgeBuild.range getter `?? 4` can't fire (field=0) → duct-bridge findLink loop range 0 →
  bridges never link (F2 domain). My dispatch compensates on the placement side.
- [t6] WROTE final report agent-ctx/W15-F7.md. DONE.
