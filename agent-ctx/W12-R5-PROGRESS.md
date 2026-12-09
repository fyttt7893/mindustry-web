# W12-R5 PROGRESS — Tech/Research Tree Deep Review (REPORT ONLY)

## Task
Deep review of tech/research tree vs Java (ResearchDialog.java + TechTree.java + BranchTreeLayout.java
+ ItemsDisplay.java + HudFragment/Control toast halves + arc Lines/SpriteBatch/Element infra),
complaint #1 (lines must not be straight diagonals). Orchestrator's elbow fix at
dialogs-techtree.ts L687-695 verified + everything else in the tree reviewed. REPORT ONLY.

## Checklist (all done)
- [x] Read our dialogs-techtree.ts (1338 L) + research.ts (1143 L) in full
- [x] Read Java ResearchDialog.java (816 L) in full, line-cited
- [x] Read Java BranchTreeLayout.java (289 L) + TreeLayout.java + ItemsDisplay.java + TechTree.java spots
- [x] Read Java BaseDialog.java, Control.java L161-175, HudFragment.java L726-872, Styles nodei, Vars iconMed
- [x] arc infra verified: Lines.java L58-105 (cap quad math), SpriteBatch sort/counting-sort flush
      semantics, Element.released/fire/touchFocus, Image ctor defaults, Table.button overloads
- [x] Port infra verified: batch.ts Lines/Draw.z/alpha/reset, element.ts dragged()=view-local deltas,
      widgets.ts ImageButton style copy, styles.ts nodei/Pal, math.ts Scl/Mathf.equal/dstm
- [x] 1. Connection drawing — elbow fix CORRECT (x1,y1)→(x2,y1)→(x2,y2) = Java L804-805;
      diagonal-only condition exact (equal(|dy|,|dx|,1) && dstm≤width*3); two-pass z split ≡
      Draw.sort(true)+Draw.z (stable counting sort; queued requests flush before direct children)
- [x] 2. Node layout — BranchTreeLayout 1:1; y-flip (W11-A8) INTACT incl. clamp mirror proof + bounds -90
- [x] 3. Node buttons — style copy ✓, nodei ✓, state colors ✓ (found Color.scarlet wrong in arc/color.ts)
- [x] 4. Zoom 0.25..1 origin center ✓; dragged deltas view-local ✓ (stageToLocal divides by scale)
- [x] 5. Research flow — canSpend/spend/unlock ✓; found formatAmount 10× divisor bug (HIGH) + missing
      wasPaused pause bug (MED) + ICON_MED 30→32 (MED) + pool = current sector only (MED, arch)
- [x] 6. Both planets — 375 nodes, roots/core-bastion alwaysUnlocked ✓, spot edges match Java exactly,
      erekir multipliers 0.9/.5/.7/.3/.2 ✓, bundle keys identical
- [x] Toasts vs HudFragment L726-872: scheduleToast ✓, grid ✓; found play(0.6) volume, missing
      Scaling.fit on unlock image, life 4 vs 4.5s (LOWs)
- [x] Wrote W12-R5.md (13 defects w/ severity + file:line + Java cite + exact patch; VERIFIED-CORRECT list)

## Milestones
- (final) Review complete. Deliverable: agent-ctx/W12-R5.md. No source edits made (REPORT ONLY).
