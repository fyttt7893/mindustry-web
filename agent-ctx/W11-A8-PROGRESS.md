# W11-A8 PROGRESS — tech tree data fix (3rd attempt)

## Task
User complaint #1: tech-tree connection lines STILL wrong. Line painter proven 1:1 (W10-A2),
8 parent edges fixed (W10-F2). Remaining root cause: node layout DATA (parents/x/y in
content/techtree.ts) or BranchTreeLayout port params.

Ownership (edit): `content/techtree.ts`, `ui/dialogs-techtree.ts`. Browser allowed (end only, short).

## Plan
1. Write extraction script in agent-ctx parsing mindustry TechTree.java (nodes: name, parent, x, y, reqs, planet, depth, hidden).
2. Diff vs content/techtree.ts; fix ALL mismatches.
3. Verify BranchTreeLayout port vs Java (spacingX/Y, gap, root-children halves, y-flip, nodeSize).
4. Hand-trace 3 cases (vertical chain, wide fan, deep branch).
5. Short browser session: screenshots zoomed-out + one branch; verify line shapes.

## Milestones

- [t0] Brief read; progress file created. Starting Java source reading.

- [M1] Java ref located: /home/z/mindustry-ref restored mid-session (clone by parallel agent; version verified
  vs W10-A2 citations: ResearchDialog.java L786-812 matches). NOTE: v159.7 has NO x/y in node() calls —
  TechTree.java L19-72 signatures are (content[, requirements][, objectives], children); TechNode (L78-139)
  has no x/y fields. Positions are 100% BranchTreeLayout-computed from nesting + nodeSize(Scl.scl(60)) +
  spacing(20). Mission-brief "x/y offsets" assumption was from an older version.
- [M2] Wrote agent-ctx/W11-A8-extract-techtree.ts (bun): parses Blocks/Items/Liquids/UnitTypes/SectorPresets
  field->registered-name maps + full {Serpulo,Erekir}TechTree.java trees (content, parent, child ORDER,
  explicit objectives, ItemStack.with overrides, nodeProduce, root flags; strips comments — 4 commented-out
  nodes excluded; handles `constructor` field via null-prototype maps and the erekirSector objective var).
  RESULT: 375/375 nodes (serpulo 223, erekir 152); 0 mismatches of any kind (parent/order/objectives/
  requirements/produce/missing/extra). Port data (post-W10-F2) is 1:1 with Java. All 375 content names
  statically present in port registries -> no runtime hoisting. Data is NOT the remaining root cause.
- [M3] Layout algorithm audit (dialogs-techtree.ts L146-392 vs BranchTreeLayout.java/TreeLayout.java):
  line-identical (firstWalk/apportion/moveSubtree/executeShifts/secondWalk/calcSizeOfLevels/calcWidth,
  gapBetweenLevels=gapBetweenNodes=20 (Java treeLayout L333), halves split ceil(n/2) (L336-337),
  shift/copyInfo/bounds incl. bounds.y += nodeSize*1.5 (L371), checkNodes, nodeSize=60=Scl.scl(60),
  panY=-200, zoom 0.25..1, Group transform wraps drawChildren (element.ts L1100-1108 = Group.java L49-53).
  NO algorithm defect found.
- [M4] FOUND THE DEFECT: the port renders the layout's y axis UNNEGATED in a y-DOWN scene (header comment
  L28-34 claims this "produces the identical tree" — false: it produces the vertical MIRROR of the Java
  picture; reflection != identity). Java: rootLocation=top half grows UP (y-up screen) = first-half children
  above the root; port shows them BELOW (whole tree vertically mirrored). Plus initial panY=-200 pushes the
  wrong direction (double error: mirrored tree + mirrored initial framing => root jammed near top, top fan
  clipped). Fix plan: negate y in copyInfo (single boundary; all consumers — buttons/lines/bounds/clamp —
  read TechTreeNode.x/y so stay consistent) + initial panY -200 -> +200 (View field L511, rebuildTree L997).
  Line shapes are mirror-invariant (|dy|, dstm, vertical tail at child.x) so W10-A2's painter stays valid.

- [M5] FIX IMPLEMENTED (ui/dialogs-techtree.ts, 5 edits):
  1. copyInfo: node.node.y = -node.y (y-flip at the single layout->view boundary; Java copyInfo
     ResearchDialog.java L381-389 copies verbatim in a y-UP scene).
  2. ResearchView.panY init: -200 -> +200 (Java L442 panY=-200 y-up).
  3. rebuildTree panY: -200 -> +200 (Java L320-321).
  4. treeLayout: bounds.y -= NODE_SIZE*1.5 (Java L371 bounds.y += nodeSize*1.5f reserves pan room
     under the bottom button row; flipped rect y = TOP edge so the same visual reservation is -=).
  5. Header comment rewritten (old claim "y-down rendering of same coords produces the identical
     tree" was wrong — it produced the vertical mirror).
  clamp() unchanged: its allowed interval maps to the mirror-invariant set {sliver-at-top,
  sliver-at-bottom}; drag panY += dy already y-down-correct.
- [M6] Hand-trace (agent-ctx/W11-A8-trace-layout.ts, verbatim copy of the port layout over the
  extracted Java tree): Case 1 vertical chain erekir core-bastion(0,90)->core-citadel(-1045,10)->
  core-acropolis(-1045,-70): 80px level gaps, child exactly under parent (dx=0) -> pure vertical
  line; root->core-citadel dx=1045/dy=80 -> diagonal+vertical-tail (vanilla shape). Case 2 wide
  fan: top half duct(-856)/plasma-bore(-464)/turbine-condenser(41)/breach(856) all y=170 (80 above
  root, +60 shift confirmed); bottom half core-citadel(-1045)/tank-fabricator(-575)/onset(665)/
  beryllium(1045) all y=10. Case 3 deep branch serpulo conveyor(-1438.75,170)->junction(-1438.75,250)->
  router(-1438.75,330) perfectly vertical trunk, router fan y=410 spread -1703.75..-1173.75 in
  Java order. Screen-mapping table: portFixed(y-down, -graphY+200) == H - javaScreenY(y-up,
  graphY-200) for every case (mirror check true) -> fixed port renders the identical picture.
- [M7] tsc: only error is W11-A1's in-progress world/blocks/buildblock.ts (not mine). lint run 1/2:
  only that same A1 parse error; my files clean. dev.log compiles clean.
