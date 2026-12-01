# W9-T2 — Tech tree UI dialog (Task ID: W9-T2)

Read W9-SHARED-BRIEF.md first. You are agent 10 of 17 (tech tree task 2 of 2; data/research logic is W9-T1's — coordinate via reports).

MISSION: Implement the TechTreeDialog UI 1:1 (user: "科技树没做"). Java mindustry/ui/dialogs/TechTreeDialog.java: full-screen dialog with pan/zoom node graph, planet/tech-tree selector tabs, node cards (icon, name, research state, requirements tooltip), research button with cost display, hover info. Wire the "Tech Tree" button (exists in campaign dialog bottom-right at 1175,768 — dialogs-campaign.ts owned by W9-A4: make only the minimal 1-3 line click-handler wiring edit, note it).

OWNED FILES: NEW src/game/mindustry/ui/dialogs-techtree.ts (+ minimal wiring noted above; do NOT edit techtree.ts data or research.ts — W9-T1's)

REFERENCE: /home/z/mindustry-ref/mindustry/core/src/mindustry/ui/dialogs/TechTreeDialog.java (read FULLY — layout structure, node view class, panning, zoom, colors, research button flow); related: mindustry/ui/Fonts display + styles; W9-T1's report if present (agent-ctx/W9-T1.md) for the research API — if absent, define the interface you NEED in your report and code against a thin wrapper you own.

STEPS:
1. Read Java TechTreeDialog.java fully (it's large — every visual detail: node size, spacing, lines between nodes, colors researched/available/locked, hover card contents, research button + cost list, planet switch buttons).
2. Check if W9-T1 finished (agent-ctx/W9-T1.md exists?). Code against its API (or your wrapper).
3. Implement dialogs-techtree.ts: BaseDialog fullscreen; graph = Table of node buttons in a pan/zoom container (Java uses a custom layout — port faithfully); node button: block icon + state tint; click → select → info panel (name, description, cost, research button); research → deduct + mark; locked nodes show lock icon + objective text.
4. Wire campaign "Tech Tree" button → show dialog.
5. Verify E2E: agent-browser (session W9-T2): Play → Campaign → Tech Tree button → dialog opens with Serpulo tree nodes visible; click a node → info panel; (research interaction if T1's API ready, else visual-only + note).
6. z-ai vision: node graph layout matches Java (compare with Java screenshot references in earlier reports if any).
7. bun run lint (your files), check dev.log.

DELIVERABLES: agent-ctx/W9-T2.md + W9-T2-PROGRESS.md (append EVERY milestone — MANDATORY). Evidence W9-T2-*.png.
