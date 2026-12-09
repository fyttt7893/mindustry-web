# W12-A1d Progress — outline font 2px border does not render (NARROW: ONE defect)

## Task summary
R3-CRITICAL: outline-font glyphs (slider titles/values, menu version) show white bodies
with sporadic single #3a px instead of vanilla's solid ~2px #3f3f3f ring (vanilla:
200-580 dark px/row vs our 0-7). Fix in src/game/arc/graphics/font.ts (+ pixmap.ts
raster math if needed). Successor of A1b (audit, no edits) / A1c (died before edits).

## Ownership
- src/game/arc/graphics/font.ts, pixmap.ts (raster math only)

## Constraints
- Do NOT attempt canvas-vs-FreeType gamma calibration (separate concern, other agent).
- Do NOT undo: R1's verified-correct list (raster math Java-exact, gamma LUTs,
  renderCount semantics, compositing associativity — only the BORDER path is broken).

## Milestones
- [start] Briefs read (W12-SHARED-BRIEF batch-4, R3 outline-border section, R1 border
  findings, A1b progress). Next: read font.ts border/stroke implementation + Java
  FreeTypeFontGenerator/FreeType stroker semantics.
- [audit] Java semantics verified: FreeTypeFontGenerator L418-423 stroker radius =
  borderWidth*64 (26.6) = borderWidth px, FT_STROKER_LINEJOIN_ROUND/LINECAP_ROUND
  (borderStraight=false default); L548 strokeBorder(stroker,false) = FT_Glyph_StrokeBorder
  inside=false = OUTER band only (FreeType.java L591-595); L555 borderPixmap =
  getPixmap(borderColor, borderGamma=1.8); L557-559 main drawn OVER border renderCount(2).
  Ours: lineWidth=outline*2 ✓ (centered stroke outer half = Java outer band, incl.
  counter lining), GAMMA_LUT 1.8 on borderCov ✓, D-over-border ✓. ONLY the mid-pass
  clear is wrong.
- [root cause CONFIRMED via W9-D3-glyphpage-outline.png dump analysis] The dump (4x
  scale, made with the SAME border code as now — only the integer-quad-rounding commit
  followed it) shows: first 49 glyph boxes = letters a..y,z,A..W with COUNTERS FILLED
  SOLID WHITE ('m' = solid 18x14 block, 'a' dome solid), ring rendered WHITE/GRAY on
  top/left/right, and a SOLID #3f3f3f(255) band ONLY along the BOTTOM rows (e.g.
  63,63,63,255 x9168 on the page; dark rows only in the lower part of each glyph box).
  This is EXACTLY the signature of rasterizePixels L690 `sctx.clearRect(0,0,srcW,srcH)`
  executing while translated by (-boxLeft,-boxTop): clearRect is subject to the CTM, so
  it wipes device [x0,x0+srcW)x[y0,y0+srcH) = only the bottom-right corner of the box.
  Stale stroke coverage everywhere else is read as MAIN coverage after fillText
  (mainCov = fill ∪ stale stroke) → ring + counter-lining stroke become WHITE glyph
  growth; the actually-cleared bottom strip keeps a dark fragment. Border pipeline
  itself (borderCov capture, gamma, OVER composite) is CORRECT — proven by the dark
  fragments and by R1's term-by-term verification.
- [sim] agent-ctx/tmp/w12a1d-sim.js: synthetic 'i'-stem through both pipelines with the
  exact integer math (GAMMA_LUT 1.8, blendAlpha, renderCount-2 composite). BUGGY
  reproduces the dump (white ring + dark bottom rows only); FIXED gives solid
  [63,63,63,255] ring cols + white stem + [63,63,63,73] AA fringe.
- [next] Apply the fix (clear in glyph space), harden getScratch transform reset, tsc.

## FIX APPLIED (font.ts only, 2 edits)
1. rasterizePixels L711 (pre-edit L690): mid-pass clear changed
   `sctx.clearRect(0, 0, srcW, srcH)` →
   `sctx.clearRect(boxLeft, boxTop, srcW, srcH)` — under the active
   translate(-boxLeft,-boxTop) this clears device [0,srcW)x[0,srcH), the exact
   getImageData read region (Java: border is a separate pixmap — coverages must
   not mix). Comment block cites FreeTypeFontGenerator L418-423/L544-565 +
   FreeType.java L591-595 and documents the bug.
2. getScratch L348-354: cached-context path now does setTransform(1,0,0,1,0,0)
   so the initial device-space clearRect at rasterizePixels L679 (pre-edit L674)
   can never be shifted by a leftover CTM (same bug class, defensive).

## Verification
- tsc: zero errors in font.ts/pixmap.ts. Remaining src/ errors are ONLY in
  production.ts (W12-F1's concurrent in-flight 771-line edit — not pre-existing at
  HEAD but not mine; do not attribute to A1d) + agent-ctx/*.ts scripts (pre-existing).
- lint (1 of 2 budget): `bun run lint` → clean, no output.
- Static sim agent-ctx/tmp/w12a1d-sim.js (exact integer math): buggy reproduces the
  W9-D3 dump artifacts; fixed yields solid [63,63,63,255] ring + white body +
  [63,63,63,73] AA fringe. Full trace in W12-A1d.md.
- NOTE/process: a `git stash`/`stash pop` cycle used to test pre-existence of the
  production.ts errors briefly stashed ALL concurrent agents' working-tree changes;
  it popped cleanly (stash list empty, diff --stat identical before/after). No harm;
  avoid stashing in this shared sandbox again.

## Remaining (for orchestrator)
- Browser visual verify (D1d/D5): menu version text + settings slider labels should
  now show the solid ~2px #3f3f3f ring (vanilla: 200-580 dark px/row).
- NOT touched (separate defects, R1-documented): packer 1px padding vs Java 2px +
  duplicateBorder (R1 MED); markup-tint mulRGB (R1 MED); hex-color pad / named-color
  case / wrap hard-break / blendAlpha off-by-one (R1 LOWs); canvas-vs-FreeType gamma
  calibration (explicitly out of A1d scope).
