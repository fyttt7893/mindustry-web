# W9-A7 — Load animation 1:1 (Task ID: W9-A7)

Read W9-SHARED-BRIEF.md first. You are agent 7 of 17.

MISSION: The map/boot loading animation differs from the original (user complaint). W8 built core/loadrenderer.ts claiming 1:1 with Java LoadRenderer.java, but user says it's wrong. Re-verify against the ACTUAL Java LoadRenderer.java line by line and make it pixel-faithful: layout (logo, bar, text), fonts, colors, timing, asset-list rows. Also check the in-game map-load transition (Java: UI.showLoad / loading dialog with bar + text) and make that 1:1 too.

OWNED FILES: src/game/mindustry/core/loadrenderer.ts; src/game/mindustry/boot/launcher.ts (ONLY splash show/hide timing); minimal edits in maps loading text if needed (note them)

REFERENCE: /home/z/mindustry-ref/mindustry/core/src/mindustry/core/LoadRenderer.java (read FULLY, every draw call); UI.load / LoadingDialog in mindustry/ui/Dialogs.java or UI.java (in-game loading).

STEPS:
1. Read loadrenderer.ts + Java LoadRenderer.java side by side. List every difference (logo placement/size, bar geometry/colors, font choice/size, text strings, background, chevrons/decorations, asset rows, fade timing).
2. Reproduce: agent-browser (session W9-A7) open localhost:3000, screenshot at 1s/3s/6s during boot splash (W9-G-boot-*.png from W8 exist as prior evidence).
3. Fix every difference. Boot splash must match Java: Mindustry logo top-center, horizontal progress bar with border, "loading..." style text, scrolling asset list — whatever Java actually draws (don't assume; READ the Java).
4. In-game map load: enter custom game; Java shows a loading overlay (find its class) — port 1:1 (bar + status text).
5. Screenshots before/after + z-ai vision comparison ("does this match Mindustry's official load screen?").
6. bun run lint (your files), check dev.log.

DELIVERABLES: agent-ctx/W9-A7.md + W9-A7-PROGRESS.md (append EVERY milestone — MANDATORY). Evidence W9-A7-*.png.
