# W9-D3 — Font rendering deep audit + fix (Task ID: W9-D3)

Read W9-SHARED-BRIEF.md first. You are agent 17 of 17 (investigation + fix track).

MISSION: The user reports garbled/deformed text in specific widgets: main menu version text ("release..."), campaign dialog texts, planet sector hover text, minimap coords, FPS/mem display, in-game block info texts. W8 verified the font PIPELINE healthy (glyph atlas correct via GL readback) and fixed splash-stuck; but these widgets still render wrong (VLM: menu version "blurry/deformed", campaign planet names "overlapping glyphs / distorted pixel font"). Isolate WHY per-widget and fix.

OWNED FILES: src/game/arc/graphics/font.ts (1615 lines), src/game/arc/graphics/fontdata.ts if present, src/game/arc/scene/ui/label parts ONLY if the bug is in Label (minimal, note it). NOTE: ui/ui.ts Fonts setup may be involved — prefer font.ts-side fixes; if ui.ts (Fonts.loadFonts) is the real culprit, make the minimal fix and note it.

REFERENCE: /home/z/mindustry-ref/arc/arc-core/src/arc/graphics/g2d/Font.java + FontData/GlyphLayout; /home/z/mindustry-ref/mindustry/core/src/mindustry/ui/Fonts.java (font construction: sizes, outline params, which font for what); mindustry/core/LoadRenderer.java (tech font usage).

INVESTIGATION ANGLE (likely suspects, verify each):
1. Wrong FONT per widget (e.g. decorative tech/mono font used where def/outline should be — check which style each broken widget uses vs Java).
2. Scale artifacts: label rendered at non-integer scale or with fractional positions → blurry/deformed glyphs (check font.setUseIntegerPositions and camera rounding in Java vs ours).
3. Outline double-draw (W8-H2 fixed outlineLabel misuse in HUD — same misuse pattern may exist in menu version/campaign/planet hover/minimap coords labels).
4. Markup parsing edge cases ([accent] color tags misparsed as glyphs).
5. Small-size hinting: canvas2d rasterization at small px → blurry; Java uses pre-rendered font.woff at fixed sizes — check our sizes match (18px def, outline 18px, per Fonts.java).

STEPS:
1. Read font.ts fully + our Fonts setup (ui/ui.ts L94-152) + Java Fonts.java.
2. For EACH broken widget (menu version label, campaign dialog labels, planet hover label, minimap coords label, FPS/mem labels, build info labels): find the code creating it (rg for its bundle key / text), screenshot a zoomed crop (agent-browser screenshot + crop via eval canvas or just 3x viewport zoom screenshots), VLM-verify the deformation, then compare its font/style against Java's equivalent.
3. Fix root causes in font.ts (or minimal wiring fixes, noted). Prefer systemic fixes over per-widget patches.
4. Re-verify each widget with zoomed screenshots + VLM (crisp glyphs, correct font).
5. bun run lint (your files), check dev.log.

DELIVERABLES: agent-ctx/W9-D3.md (per-widget diagnosis + fix + evidence) + W9-D3-PROGRESS.md (append EVERY milestone — MANDATORY). Evidence W9-D3-*.png.
