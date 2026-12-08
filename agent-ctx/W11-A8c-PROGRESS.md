# W11-A8c PROGRESS — tech tree final verification (3rd attempt, verify-only)

## Task
Final browser verification + report for complaint #1 (tech tree). Predecessors:
- W11-A8: root cause found+fixed (tree was vertical mirror: y un-negated in y-down scene);
  5 edits in ui/dialogs-techtree.ts; data 1:1 375/375; layout algorithm 1:1; M6 trace
  proved fixed-port == Java picture (duct/plasma-bore/turbine-condenser/breach ABOVE root).
- W11-A8b: verified 5 edits intact; wheel zoom EXISTS (L947-963, Java-1:1, D5's no-zoom
  claim likely false negative — scroll focus lands on dialog at show(), mouseMoved
  re-targets to view); node buttons 1:1. Was blocked ONLY by TDZ boot failure (since
  FIXED by orchestrator — boot verified working: __game true, scene, 0 console errors).

My mission: ONE browser session (id w11a8c, <=15 actions): boot -> campaign -> Erekir ->
research/tech tree; verify (a) orientation vs Java, (b) line shapes, (c) locked gray +
lock icon + accent lines, (d) wheel zoom 0.25..1 (mouse move first to claim scroll focus),
(e) drag-pan incl. from ON a node (Java capture-phase; if broken = R2b known MED, note only),
(f) click-research a node. Screenshots agent-ctx/W11-A8c-*.png. Then final report
agent-ctx/W11-A8c.md. Fix defects in dialogs-techtree.ts/content/techtree.ts only if found.

## Milestones
- [t0] Brief + A8/A8b progress read. This file created. Starting code-state check.
- [M1] Code state verified: all 5 y-flip edits intact (copyInfo L1081 `node.node.y = -node.y`,
  panY init L523 +200, rebuildTree L1011 +200, bounds L1057 -=NODE_SIZE*1.5, header comment);
  wheel-zoom listener L947-963 (Java-1:1, setScale clamp 0.25..1 + mouseMoved→requestScroll);
  node buttons L554-613 Java-1:1; drag-pan = view.dragged() NORMAL listener (Java uses
  dialog-level CAPTURE ElementGestureListener ResearchDialog.java L175-199 → pan from ON a
  node button is expected to FAIL in the port = R2b's known MED finding; will confirm live,
  not fixing — the 1:1 fix swaps the listener (double-pan risk), not trivial mid-verify).
  Expected fresh-state tree (from A8 M6/D5 data + checkNodes L1085-96): visible = root
  core-bastion(0,90) + 8 children (grandchildren hidden while parent locked): ABOVE root
  (fixed port): duct(-856,170) plasma-bore(-464,170) turbine-condenser(41,170) breach(856,170);
  BELOW: core-citadel(-1045,10) tank-fabricator(-575,10) onset(665,10) beryllium(1045,10).
  Selectable+locked (gray icon, no padlock): plasma-bore/turbine-condenser/onset/beryllium
  (no objectives); non-selectable (padlock+red): duct/breach/core-citadel/tank-fabricator
  (incomplete objectives). Screen math: screenX = viewX+viewW/2+(node.x+panX)*scale (Group
  applyTransform L1157-63 + parentToLocalCoordinates L846-870 handles scale in hit-testing
  → zoomed clicks work).
- [M2] Browser plan (session w11a8c, keep SHORT — w11a6c also active): boot → eval
  seed campaignselect + UI.campaign.show() (same call the Campaign button makes) → real
  clicks via CDP mouse for Erekir sidebar + Tech Tree (fallback synthetic if needed) →
  dump view state → screenshot default → hover plasma-bore (claims scroll focus) → wheel
  dy=700 (14 units → 0.9^14=0.229 → clamped 0.25) → screenshot zoom-out full tree →
  drag from ON root node (pan-from-node test) → dump pan deltas (+ fallback drag from
  empty space if no-op) → inject unlimitedItemPool (Java cheats-equivalent; pool is null
  from menu — campaignItemPool needs state.isGame) → REAL click plasma-bore (research
  test through full spend path) → screenshot post-research → verify unlock+persist.
