# W12-A1c Progress — fonts bold finish (outline border + boldness calibration) [successor of W12-A1b]

## Task summary
1. CRITICAL (R3): outline font's 2px #3f3f3f border does NOT render (vanilla 200-580
   dark px/row; ours 0-7 + sporadic corner px). Root in font.ts rasterizePixels border
   stage (~L681-691).
2. HIGH (R1 ladder): calibrate main-glyph coverage vs FreeType autoMedium ground truth
   (steeper effective gamma / inverse-contrast before the Java gamma), verify per-glyph
   ink for e/o/8/M at def size within a few %.
Files owned: src/game/arc/graphics/font.ts, pixmap.ts (raster math), mindustry/ui/icons.ts leftovers.

## Key Java facts (verified this session)
- FreeTypeFontGenerator.java L419-423: stroker radius = borderWidth*64, LINECAP/LINEJOIN
  ROUND (borderStraight=false default) — arc FreeType.java L591-595 strokeBorder JNI =
  FT_Glyph_StrokeBorder(inside=false) → OUTSIDE-ONLY ring of thickness borderWidth.
  NOT a centered stroke. Current code uses canvas strokeText(lineWidth=outline*2,
  centered) — geometrically equivalent for the outside half (outline px outside), so the
  R3 lineWidth theory is NOT the root cause by itself.
- createGlyph L544-565: borderPixmap = getPixmap(borderColor, borderGamma 1.8);
  for renderCount(2): borderPixmap.draw(mainPixmap, offX, offY, blend=true) →
  (M over M) over B — composite math in font.ts verified symbolically CORRECT term-by-term.
- PixmapPacker (Fonts.java L241): new PixmapPacker(4096, 2048, 2, true) — 2px padding +
  duplicateBorder (edge replicate). Ours (pixmap.ts L433): pad=1, no replicate →
  glyph-edge texels blend with transparent padding (R1 MED).

## Findings so far
- Construction (ui.ts L128-139) verified CORRECT: outline font = {outline: 2,
  outlineColor '#3f3f3f'}, def = shadow only. this.outline=2 at rasterize time.
- Composite loop font.ts L722-771 verified CORRECT (pure-ring pixel → aL=255, rL=63
  exactly). The quad covers the full border box (R3's sporadic #3f px at box edges prove it).
- Empirical (my PIL measurements, W12-D1-01-menu version text y113-127 + Settings title
  W12-D1-02a y218-248): white body CLEAN, ring rows EMPTY (ring 0-19 px/row), no stale
  white strips either. Both observations are consistent ONLY with the strokeText pass
  producing no ink at all (a broken composite would leave wrong-colored ink, not none).
- SECOND BUG found while auditing: the second clearRect (font.ts L690) runs INSIDE the
  translated CTM → clears a shifted rect; with a working stroke this would leak stale
  border ink into mainCov (top/left L-strip). Masked today only because strokeText
  yields nothing.
- OLD pre-W10 code (f492200) drew strokeText directly on the packer page; current
  pipeline (b36a760) reads stroke coverage from a REUSED scratch OffscreenCanvas via
  getImageData. Cannot test browser canvas runtime (NO-browser track); fix must not
  depend on strokeText.

## Plan
- Unit 1 (CRITICAL): replace strokeText border coverage with a pure-JS round-kernel
  morphological DILATION of the main coverage (max-union over disc offsets, radius =
  outline) — this is structurally what FT_Glyph_StrokeBorder(inside=false) rasterizes
  (ring = silhouette ⊕ disc(r)); drop the second clearRect entirely (fixes the CTM bug);
  packer 2px padding + duplicateBorder edge replication (Java Fonts.java L241).
  Verify in Python vs Java-exact FreeType ground truth (strokeBorder outside ring).
- Unit 2 (HIGH): offline ink calibration — FreeType autoMedium (Java) vs unhinted
  linear coverage (canvas-equivalent) for e/o/8/M(+l/i/S), fit MAIN-glyph gamma
  exponent; implement with derivation comments; sanity-check vs vanilla/ours
  screenshot ink ratio.

## Milestones
- [2026-06-16] Brief, R1, R3, A1b progress read; Java FreeTypeFontGenerator/FreeType
  audited; construction + composite verified correct; PIL measurements of ours vs
  vanilla (version text, Settings title) confirm ring absent; strokeText no-op
  conclusion + clearRect-CTM bug found. Progress file created.
