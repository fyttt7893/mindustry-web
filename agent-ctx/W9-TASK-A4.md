# W9-A4 — Campaign planet dialog (Task ID: W9-A4)

Read W9-SHARED-BRIEF.md first. You are agent 4 of 17. Orchestrator finding #2 is your area.

MISSION: Fix campaign planet dialog flow + rendering:
(a) FLOW BUG: Play→Campaign opens BOTH modal "Select Starting Campaign" BaseDialog (serpulo/erekir cards, ON TOP, blocks all clicks to it) AND PlanetDialogImpl underneath — both visible. Java: first open → PlanetSelectDialog only; after OK → PlanetDialog. Evidence: agent-ctx/W9-002-campaign.png + W9-002-vlm.json.
(b) SECTOR GRID: Java PlanetDialog shows planet with sector cells (grid, ownership colors, launch connections). VLM confirmed NONE visible in ours.
(c) ROTATION: user says planet rendering/rotation wrong (Java: drag rotates, scroll zooms, slow auto-rotate).
(d) SECTOR HOVER TEXT: hovering sectors shows sector name/info; user says hover text broken (localization keys fixed by W9-A5 — consume .localizedName).

OWNED FILES: src/game/mindustry/ui/dialogs-campaign.ts (1487 lines); src/game/mindustry/content/planets.ts (ONLY rendering data: sector meshes/positions; name localization belongs to W9-A5)

REFERENCE: /home/z/mindustry-ref/mindustry/core/src/mindustry/ui/dialogs/PlanetDialog.java (read fully), PlanetSelectDialog.java, /home/z/mindustry-ref/mindustry/core/src/mindustry/graphics/g3d/**, content/Planets.java + sector presets; sector preset .msav maps in public/assets.

STEPS:
1. Read dialogs-campaign.ts fully; map to Java.
2. Reproduce double-dialog (Play 243,225 → Campaign 473,225; __game eval root children — brief finding #2).
3. Fix flow: select dialog alone first; OK → planet dialog; Back works; Launch → starts sector game (use sector preset map if present, else default).
4. Sector grid rendering: real sector data, ownership colors, hover highlight + name, selected outline, launch connections.
5. Rotation: drag rotate + scroll zoom + auto-rotate.
6. Screenshots + z-ai vision: (1) select dialog only, (2) sector grid + hover highlight + name, (3) two angles after drag.
7. bun run lint (your files), check dev.log.

PRIORITY: flow bug (must) → sector grid + hover (must) → rotation (must) → launch flow (best effort). Keep PROGRESS.md current for successor resume.

DELIVERABLES: agent-ctx/W9-A4.md + W9-A4-PROGRESS.md (append EVERY milestone — MANDATORY). Evidence W9-A4-*.png.
