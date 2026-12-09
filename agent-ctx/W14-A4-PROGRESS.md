# W14-A4 PROGRESS — tutorial message icon flip + inline vertical offset

Task: round-7 item 4. Erekir tutorial messages (The Onset, e.g. turbine-condenser
placement guidance) render inline icons UPSIDE-DOWN and text lines have vertical
offsets. Fix at the message-markup icon injection path; do NOT regress W12's
registerContentIcons fix in icons.ts.

Ownership: ui/dialogs-messages.ts, ui/icons.ts (message-markup injection paths).
font.ts markup-parsing sections ONLY if the injection lives there (surgical only).

## Milestones

- [13:05] Read dialogs-messages.ts + icons.ts + font.ts + hud.ts + mapobjectives.ts.
  NO second icon-injection path exists (only registerContentIcons glyph registration
  + formatIcons `:name:`→PUA). W12's registerContentIcons fix is intact and correct
  (verified the UV-convention math against arc FontCache.java + TextureRegion.java
  from d4-ref — glyph v=bottom/v2=top matches port TextureRegion, unswapped copy is
  right for the UI pass).
- [13:10] ROOT CAUSE (static, browser-free): the Onset tutorial messages are WORLD
  MARKERS (ShapeText/Text markers, e.g. `@onset.research` with `:tree:`/`:turbine-condenser:`
  icons) drawn via worldLabelDrawAt → Font.draw. The world pass renders with the Y-UP
  camera (renderer.ts L183 `camera.yDown = false`) inside the setWorldFlip bracket
  (atlas regions v/v2-swapped so SPRITES stay upright), but Font.draw/drawLayout is
  Y-DOWN native (top vertex ← v2, lines stack +down). Under the y-up world projection
  EVERY glyph emits vertically mirrored: glyphs upside-down, embedded icons upside-down
  (they mirror with the line), line order reversed (line 1 renders ABOVE line 0),
  ascender/descender yoffsets inverted → the user's "上下颠倒 + 行内文本上下偏移".
  Java truth (downloaded to tmp/a4-ref + d4-ref arc): WorldLabelComp.drawAt L121
  `font.draw(text, x+tx, y, 0, lineAlign, false)` in y-up world; arc FontCache.addGlyph
  L391-434: quad spans [y+yoffset*scaleY, +height*scaleY], LOWER-left ← (u,v),
  UPPER-left ← (u,v2); arc data.down = -lineHeight (y-up). RegisterIcon glyph
  v=region.v2/v2=region.v (Fonts.java L150-153) = arc font-glyph convention (v=bottom,
  v2=top) — NO flip in Java; the port's unswapped snapshot UVs are the same convention.
- [13:15] FIX PLAN: add Font.drawWorld/drawLayoutWorld (arc-exact y-up emit; purely
  additive to font.ts — flag to A1/A2) + swap the 3 world-pass text call sites
  (mapobjectives.ts worldLabelDrawAt, production.ts drawPlaceTextColored,
  buildblock.ts drawSelect) to it. UI-scene text untouched (y-down correct there).
- [13:25] EMPIRICAL CONFIRMATION (no browser): VLM analysis of the EXISTING
  W12-D1b-17-gz-hud-core.png (Ground Zero, W12 era) shows the floating tutorial
  label "接近 铜矿 并点击以手动开采" + inline copper icon rendered UPSIDE-DOWN
  (180°) with reversed line order — exactly the predicted symptom, pre-dating
  this wave. Crop saved: agent-ctx/W14-A4-evidence-before.png.
- [13:40] IMPLEMENTED: font.ts +100 lines (drawWorld + drawLayoutWorld, additive
  hunk @@ -1317,6 +1406,106 — no existing lines touched, A1's uncommitted raster
  hunks untouched); mapobjectives.ts L154 1-line swap; production.ts
  drawPlaceTextColored L668 1-line swap; buildblock.ts drawSelect L731 1-line swap.
  Math verified by hand vs arc: 'M' (yoff=2,h=15) → [lineY-18, lineY-3]; square
  content icon (yoff=-1,h=20) → [lineY-20, lineY] — both byte-equal to arc
  FontCache.addGlyph with yoffsetArc = −ascent − yoffset − h.
- [13:45] bunx tsc --noEmit: ZERO src/ errors (only pre-existing agent-ctx/*.ts).
  bun run lint: clean (exit 0). Remaining font.ts/production.ts diffs in git
  belong to A1/F1's uncommitted wave work — not touched.
- [13:50] Final report written → agent-ctx/W14-A4.md (60 lines). DONE.
  Post-fix live verification delegated to V1/D1 (browser policy).

