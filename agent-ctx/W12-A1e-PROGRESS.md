# W12-A1e Progress — text gamma (coverage) calibration (round-6 #3 FINAL piece)

## Task summary
Canvas-vs-FreeType coverage calibration: browser canvas 2D renders glyphs bolder than
FreeType autoMedium (autohint). Raster math is Java-exact (R1); border fixed (A1d).
Land a calibrated inverse-power correction on the MAIN glyph alpha BEFORE the Java
gamma 1.8 in font.ts rasterizePixels. Border/shadow stay Java-exact.

## Inputs read
- W12-SHARED-BRIEF.md (batch 4+5): A1d landed the outline-border fix; gamma calibration
  explicitly NOT attempted by A1d → this task. A1c died pre-landing; left
  tmp/w12a1c-calibrate.py (hinted-vs-unhinted gamma fit — proxy, never applied).
- W12-R1.md fix ladder: (1) dump def glyph page, compare per-glyph totalAlpha to
  W12-R1-ft-def.txt; (2) steeper coverage curve for MAIN glyph only; (3) pre-baked
  atlas (bigger change). This task = ladder step 2, calibrated.
- R1 ground truth: W12-R1-ft-def.txt (P=29067, e=25167, l=10554 totalAlpha incl.
  shadow), generator tmp/w12r1-freetype-gt.py (autoMedium flags, gamma 1.8, rc2,
  arc Pixmap.blend integer math).
- A1d report: border = clearRect-CTM bug, FIXED; strokeText border semantics verified
  1:1 (outer band); do not touch border path.
- Our pipeline (font.ts L674-799): scratch canvas → fillText white → getImageData
  alpha = mainCov; g = GAMMA_LUT[mainCov]; dMain = blend(g,g); shadow stamp from aC1
  (= g, no border) at +2y. Def font = 18px 'mindustry-font' shadow-only
  (ui.ts L128-131, FONT_ASSETS L60).

## Plan
1. [in progress] Extend R1's FreeType GT generator (freetype-py) for e,o,a,m,i,0,8,M,W
   at 18px def config: raw autohint coverage grids + Java pipeline ink (gamma 1.8 +
   rc2 + shadow 2) + row/col profiles → JSON.
2. Replicate OUR pipeline offline: bun + @napi-rs/canvas (Skia — installed OK,
   network available) with the EXACT rasterizePixels math (box from measureText,
   fillText white, alpha = coverage; integer pipeline identical to font.ts) →
   canvas coverage grids + pipeline ink JSON.
3. Sanity anchor vs REAL browser: run A1c's empirical-ink measurement (PLAY button,
   ours W12-D1e-01-menu.png / W12-D1-01-menu.png vs vanilla evidence-orig-menu.png vs
   Java GT) — if real-browser ours/GT ratio ≈ sim ratio, sim is faithful; else scale
   by the empirical ratio (document uncertainty).
4. Fit single inverse-power constant P: c' = 255*(c/255)^P applied to mainCov BEFORE
   GAMMA_LUT so per-glyph pipeline ink matches FreeType GT within a few %. Also
   per-pixel scatter to validate the power-law model.
5. Apply in font.ts (main glyph path ONLY — borderCov untouched; shadow inherits via
   aC1 which mirrors Java's own thin main) + derivation comments.
6. Verify post-correction profiles; `bunx tsc --noEmit`; lint (max 2). Report
   W12-A1e.md with measurement table.

## Milestones
- [2026-06-17] Briefs + R1/A1b/A1c/A1d artifacts + font.ts read. @napi-rs/canvas
  install verified (network OK). Progress file created.
- [GT] tmp/w12a1e-ft-gt.py: extended R1's generator (sequential-blend shadow =
  Java-exact; cross-check = R1 totals 0-diff on P/l/a/e/S/M/i). Glyph set
  e,o,a,m,i,0,8,M,W (+P,l,S): raw hinted cov, unhinted cov, java_main_ink,
  java_def_ink + row profiles -> tmp/w12a1e-ft-gt.json.
- [SIM] tmp/w12a1e-canvas-sim.ts (bun + @napi-rs/canvas = Skia): EXACT
  rasterizePixels replication (measureText box, fillText white, integer
  pipeline) -> tmp/w12a1e-canvas-sim.json. RESULT: canvas def ink +8..+22%
  (mean +13.9%) vs FreeType GT — the boldness, confirmed and quantified.
- [MODEL] canvas cov ≈ linear-unhinted cov ^ (1/2.2) (per-pixel median power
  2.11-2.32 across glyphs) = Skia's text-gamma boost; per-pixel
  canvas→hinted-FT power median ~2.2-2.6. Power-law inverse correction valid.
- [FIT] def-ink optimum P=2.55 (rms 1.8%/worst 3.1%); main-ink optimum P=2.35
  (rms 2.7%/worst 5.3%); JOINT choice P=2.45: def mean +0.4% rms 1.9% worst
  3.8%; main mean -1.2% rms 2.9% worst 6.0%.
- [EMPIRICAL ANCHOR attempted, inconclusive] PLAY-button ink from screenshots:
  measurement can't isolate text (button includes icon; vanilla version text
  absent from expected region; D1e shot is 1280x720 different scale).
  Documented as residual uncertainty: real-Chromium canvas may differ from
  @napi-rs Skia by a few % (hinting prefs / gamma LUT); refinement hook =
  dump def glyph page in-browser and re-fit (see report).
- [OUTLINE check] outline font (border 2) composite is ring-solid: total ink
  unchanged by the main correction (before/after identical 43085/45868/69746
  for e/o/M; +5.2/+6.4/+2.2% vs GT from the BORDER path = A1d's verified
  Java-exact stroke — out of scope by design). Correction affects only the
  white-body edge + fringe color mix, matching Java's thin autohint main.
- [ICON check] icon.ttf@30px autohint bitmaps come back EMPTY from freetype-py
  (pixel_mode 0) — no GT measurable this way (R1's icon30 PNG likewise
  notdef-based). Correction is engine-level (coverage-based), applies
  uniformly; noted in report.
- [LANDED] font.ts: MAIN_COV_LUT (255*(c/255)^2.45, Uint8Array, Math.round)
  applied as GAMMA_LUT[MAIN_COV_LUT[mainCov alpha]] in rasterizePixels main
  path ONLY (borderCov + shadow stamp stay Java-exact; shadow inherits via
  aC1 = corrected g, mirroring Java's own thin main). 45-line derivation
  comment block with the measurement table. GAMMA_LUT stays 1.8 (Java).
- [VERIFY] post-correction table recomputed through the ACTUAL font.ts LUT
  code (extracted verbatim, tmp scripts): per-glyph def deltas -2.4%..+3.8%
  (rms 1.85%), main -6.0%..+3.1% (rms 2.87%). tsc: font.ts/pixmap.ts ZERO
  errors (1 src error = unitrenderer.ts findLength, concurrent agent's
  uncommitted edit — verified in git diff, not mine). lint run 1/2: clean.
- [DONE] Report: agent-ctx/W12-A1e.md.
