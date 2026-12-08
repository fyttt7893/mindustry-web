# W11-D3 Progress — TechTree data extract & diff (REPORT ONLY)

Task: independently extract vanilla tech-tree layout from Java TechTree.java, understand
BranchTreeLayout positioning, dump port techtree.ts, diff tables, sanity-check parser.

Ownership: REPORT ONLY. No source edits. Parser scripts live in agent-ctx/ only.

## Plan
1. Read TechTree.java, extract every TechNode (name, parent, x, y, reqs, researchCost, planet, flags).
2. Read BranchTreeLayout.java + TreeLayout.java + ResearchDialog.java treeLayout() — document x/y semantics.
3. Parse src/game/mindustry/content/techtree.ts → same table shape.
4. Diff → agent-ctx/W11-D3-diff.txt, report in agent-ctx/W11-D3.md.

## Milestones
- [t0] Progress file created. Starting Java source reading.
- [t1] /home/z/mindustry-ref was missing at t0, now being populated by background sync
  (5 files @15:04 → 807 files @15:06). Waiting for TechTree.java + layout files.
  NOTE: repo.tar (/home/sync) is only the project repo, not the Java ref.
- [t2] Read TechTree.java (204 L), SerpuloTechTree.java (768 L), ErekirTechTree.java (471 L),
  BranchTreeLayout.java (290 L), TreeLayout.java (34 L), ResearchDialog.java (816 L).
  KEY FACT: vanilla v159.7 TechNode has NO x/y fields — layout is computed purely from
  nesting (parents + children ORDER) by BranchTreeLayout; treeLayout() splits root
  children into leftHalf (first ceil(n/2), rootLocation=top) / rightHalf (rest, bottom),
  spacing=20, nodeSize=Scl.scl(60)=60.
- [t3] Wrote parser agent-ctx/W11-D3-extract.ts (bun). Fixed 3 parser bugs: nested-call
  regex skip, `->` arrow breaking comma-split depth, Object.prototype 'constructor'
  shadowing in the name map. All 8 hand sanity checks PASS.
- [t4] **RESULT: DATA TABLES ARE 1:1.** java serpulo=223/erekir=152 nodes, port identical;
  0 missing, 0 extra, 0 wrong parents, 0 sibling-order diffs, 0 objective diffs,
  0 requirement diffs, flags+multipliers identical; layout sim (Java algorithm re-run
  on both trees) → identical x/y for every node. Full tables: W11-D3-{java,port}-table.txt.
- [t5] NOTICED: dialogs-techtree.ts changed between my reads — A8 is editing it LIVE.
  A8 added `copyInfo` y-NEGATION (claiming arc scene is y-up). Verifying arc's scene
  y direction now — this decides whether the negation is correct. Also found port
  TechTreeNode registry order = POST-order (children pushed before self) vs Java
  ObjectSet PRE-order (self added before children) — draw/z-order deviation.
