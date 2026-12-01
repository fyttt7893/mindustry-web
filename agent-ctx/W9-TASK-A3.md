# W9-A3 — Minimap interactions (Task ID: W9-A3)

Read W9-SHARED-BRIEF.md first. You are agent 3 of 17.

MISSION: Make the in-game minimap fully interactive 1:1 with Java: click to pan camera, drag to pan continuously, scroll/zoom if Java has it. Currently completely non-clickable. Keep W8-E2's minimap colors (don't regress).

OWNED FILES: src/game/mindustry/graphics/minimap.ts (minimal noted edits elsewhere if input hooks live elsewhere)

REFERENCE: /home/z/mindustry-ref/mindustry/core/src/mindustry/graphics/MinimapRenderer.java; search /home/z/mindustry-ref/mindustry/core/src/mindustry/ui/ for the minimap widget/fragment that receives clicks.

STEPS:
1. Read minimap.ts (556 lines) + Java MinimapRenderer.java.
2. Reproduce: agent-browser (session W9-A3) custom game (Play 243,225 → Custom Game 473,365 → map card 215,217 → Play 748,668). Locate minimap (top-right ~1160,120). Click → camera doesn't move (verify camera position via __game eval before/after).
3. Implement click→camera.position set (with zoom clamping), drag→continuous pan — mirror Java exactly (cite lines).
4. Verify: 3 clicks + 1 drag, screenshots, camera at expected tiles.
5. bun run lint (your files), check dev.log.

DELIVERABLES: agent-ctx/W9-A3.md + W9-A3-PROGRESS.md (append EVERY milestone — MANDATORY). Evidence W9-A3-*.png.
