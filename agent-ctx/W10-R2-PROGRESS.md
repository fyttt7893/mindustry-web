# W10-R2 Progress — Review research/tech-tree vs Java (REPORT ONLY)

Task: Review W9-built `src/game/mindustry/game/research.ts` (~1,066 LOC) and
`src/game/mindustry/ui/dialogs-techtree.ts` (~1,070 LOC) against Java v159.7
TechTree.java / ResearchDialog.java / UnlockableContent.java.
W10-A2 owns tech-line draw fixes; W10-A3 owns research-data/build-menu lock fixes.
I own NO files — zero source edits allowed.

## Scope (per task brief)
1. Graph fidelity: roots + >=25 sampled nodes across Serpulo & Erekir (parents, reqs, objectives, depth/pos); total node count 375?
2. Unlock semantics: `unlock()` persistence, alwaysUnlocked set, campaign vs custom (`unlockedNowHost`).
3. Research dialog UI: node size/spacing, zoom/pan clamps, research button conditions, locked node display, cost display, bottom info panel, tooltip.
4. Visual states (researched/available/locked) vs Java `Pal` colors.
5. Objectives system ported? gate research like `node.canUnlock`?
6. Cost deduction flow vs `ResearchDialog.researchNode`.

## Milestones
- [t0] Brief read; progress file created.
- [t1] Read research.ts (1067 LOC) + content/techtree.ts data (1666 LOC) in full; read Java TechTree.java, SerpuloTechTree.java (768), ErekirTechTree.java (471), ResearchDialog.java (815), UnlockableContent.java, Objectives.java, BranchTreeLayout.java, TreeLayout.java, ItemsDisplay.java, ItemSeq.has, Sector.hasBase/isCaptured, Control (checkAutoUnlocks/playNewSector/core items), Logic.sectorCapture, Block/UnitType researchRequirements.
- [t2] FULL 375-node structural audit (not just sampling): dumped TS tree via bun, parsed Java trees with a Python brace-matching parser (/home/z/tmp-audit/parse_java_tree.py), diffed content/parent/produce/objectives/requirements per node. Result: 375=375 count ✓; 8 REAL parent-edge mismatches (coastline, beam-tower, regen-projector, reinforced-conduit, cliff-crusher, slag-incinerator, disperse, peaks — verified against Java indentation lines); 3 parser artifacts confirmed CORRECT in TS (duct onPlanet(erekir), caldera-erekir naming ×4). 0 objective/requirement/name mismatches.
- [t3] Verified alwaysUnlocked set parity (copper, sand, water, serpulo, erekir, groundZero, onset, core-shard, core-bastion, 9 sandbox blocks, alpha = 19 Java = TS). unlock()/quietUnlock/clearUnlock/unlockedHost/unlockedNowHost semantics checked (1 Low deviation in quiet path). researchRequirements formulas (Block + UnitType ×50/erekir ×10, roundAmount) 1:1; 23 explicit researchCost overrides match. Erekir cost multipliers (0.9 default, oxide .5/surge .7/carbide .3/phase .2) root-exempt ✓.
- [t4] Dialog audit: BranchTreeLayout algorithm line-by-line 1:1 (fixed one bug in MY parser, not the port); node visuals (buttonOver/buttonRed/button + white/gray/Pal.gray + lock icon) exact; info table, canSpend/spend/unlock flow, zoom 0.25-1, pan clamp (screen-vs-view deviation), checkMargin/keyDown/mobile button gaps noted; ItemsDisplay margins swapped (top/bottom).
- [t5] Cross-checks: bundle keys present; SectorPreset names parity (camelCase + caldera-erekir); ErekirRebalanceFactor exported but NEVER applied anywhere (Medium); nodesNewlyAvailable never called (@available toast missing); hud.ts UnlockEvent rebuild already wired by W10-A3.
- [t6] Removed temp dump script; wrote final report agent-ctx/W10-R2.md. NO source files edited (report-only task honored).
