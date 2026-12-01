# W9-D2 Progress Log — Master Gap Table Refresh (investigation, no code edits)

## Milestone 1 (start)
- Read W9-SHARED-BRIEF.md + W8-I3.md (prior master table).
- Inventory done: 106 TS files, 107,098 LOC under src/game (mindustry ~78 files, arc ~28).
  - Top files: units.ts 6,257 · blocks.ts 4,905 · effects.ts 3,909 · dialogs-editor.ts 3,319 ·
    lexecutor.ts 3,280 · widgets.ts 3,133 · blocks-def.ts 3,115 · dialogs-info.ts 2,638 ·
    bullets.ts 2,592 · logic.ts 2,518 · hud.ts 2,417 · generators.ts 2,352 (post-R3c2 rewrite).
  - Only 1 ai/ file (pathfinder.ts 859) — AI controllers live in entities/unit.ts (simplified).

## Milestone 2 — marker scan + git diff + package diff done
- Marker scan: ~253 hits/45 files. Classified: 64 = apply.ts runtime gap registry (tracked);
  ~30 = units.ts DrawPart comments; ~14 = i18n "{0} placeholder" noise (bundles/lexecutor);
  rest = doc-comment trackers mapping to master-table rows.
- Git: HEAD a2ea648 (2026-11-30 00:04). Today: 34 modified + 2 NEW files (game/research.ts
  1,066 L, ui/dialogs-techtree.ts 1,070 L). Lint whole-project CLEAN. dev.log healthy.
- Package word-scan: ~240/713 Java class names have zero TS occurrence (33.8%), incl. known
  comment-only false-"present" names (CommandAI/RtsAI/BaseBuilderAI = comments only).
- KEY FINDING: W9-D3 (font audit, agent 17) NEVER RAN — no report, no progress, font.ts
  untouched in git diff. Garbled-text complaint still OPEN.
- KEY FINDING: A8 (vents render) + R3c2 (generator rewrite) code LANDED but browser E2E
  verification PENDING (both progress files say so). T2 tech-tree UI code landed (hud.ts
  L1739 UI.research.show() wired) but no final T2 report.

## Milestone 3 — all W9 reports read (A1,A2,A3,A4a,A5,A6,A7,R1,R2,R4,T1 + progress files
for A8/R3/D1/T2 + W8-SUMMARY). All user complaints cross-checked. Writing W9-D2.md now.

## Milestone 4 (FINAL) — W9-D2.md WRITTEN
- Deliverable: `agent-ctx/W9-D2.md` — master gap table:
  - §0 snapshot (106 files/107,098 LOC; ~240/713 Java class names absent ≈ 34%);
  - §1 user-complaint cross-check: 10 of 12 complaints FIXED with owner+evidence; 2 open
    (fonts → F4 because D3 never ran; planet rendering → V3) + vents = code-landed-unverified (F1);
  - §2 package-diff table with real-vs-comment classification (CommandAI/RtsAI/HeatConductor
    etc. are comment-only matches — real AI gap stays ~22/29);
  - §3 master table: F1-F4 verification debt, G1-G17 gameplay gaps, V1-V9 visual, polish,
    descope list, W8 §C bug-list status (C3/C5/C9/C14/C16 fixed; C7/C8/C13/C17 still open);
  - §4 next-wave splits: W10-A verify+finish (6 S-tasks), W10-B erekir-playable (4 M-tasks),
    W10-C combat/world (5), W10-D visuals (3), later-wave list.
- Static-only claims verified: apply.ts gap registry untouched by git diff (64 gaps stand);
  `bun run lint` exit 0; dev.log clean; research.ts + dialogs-techtree.ts are the only new files.
- Browser intentionally NOT opened (memory-tight per mission; runtime counts from
  A4av2/T1v2/R4 console-capture evidence, all zero-error).
- NO source files edited (investigation track). Task COMPLETE.
