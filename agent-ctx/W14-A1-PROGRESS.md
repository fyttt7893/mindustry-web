# W14-A1 font-raster fidelity — PROGRESS

Task: fix glyph RASTER fidelity (font.ts glyph raster/gamma/outline/shadow sections + pixmap.ts raster math) so text matches Java FreeTypeFontGenerator output. Round-7 items 3+10 ("字特别粗/和原游戏不一样"). A2 concurrently owns LAYOUT sections (GlyphLayout/wrap/advance-cache) — do not touch.

Plan:
1. Read W12-R1.md, W12-A1b-PROGRESS.md, list W12-R1-ft-*.png ground truth.
2. Diff font generation params vs Java Fonts.java (default/outline/tech: sizes, gamma, shadow, border, spacing, incremental).
3. Implement calibrated gamma in font.ts; keep outline (2px border) correct; keep W12-A1d mid-pass clearRect/setTransform fix.
4. Verify per-glyph advances vs FreeType widths (report to A2 if wrong).
5. tsc after each unit. NO browser.

## Milestones
- [t0] Progress file created; starting context read.
- [t1] Context read COMPLETE. KEY FINDING: the mission's "calibrated gamma" was
  ALREADY EXECUTED by W12-A1e and is LIVE in font.ts: MAIN_COV_EXPONENT=2.45
  (L362), applied at rasterizePixels L776 `GAMMA_LUT[MAIN_COV_LUT[mainCov]]`,
  with a 45-line derivation comment (L327-366) + W12-A1e.md report (fit: def ink
  mean +13.9%→+0.4%, rms 1.9% vs FreeType GT). The orchestrator brief's "NEVER
  EXECUTED" is outdated. Outline border path verified untouched by calibration
  (borderCov raw, A1d mid-pass clearRect fix intact at L752).
- [t1b] Java citations verified first-hand: FreeType.java L759 gamma
  `(int)(a*pow(alpha/255,gamma))`, FreeTypeFontGenerator L540/L555 getPixmap,
  L558/L595 renderCount(2) draws, L601 self-draw, L624 xadvance, L516 space
  width=xadvance+padRight; Fonts.java L241 UI.packer = PixmapPacker(4096,2048,
  padding 2, duplicateBorder TRUE); PixmapPacker.java L274-286 duplicateBorder
  ring write (4 edges + 4 corners); ui.ts font params ≡ Fonts.java (def 18
  shadow2 #3f3f3f / outline 18 border2 / icon 30 / iconLarge 48 border5 / tech
  18 down*1.5 / mono 16 fallback def) — NO ui.ts patches needed.
- REMAINING raster-fidelity defects in my ownership (from W12-R1/R3 + my audit):
  (a) packer: no duplicateBorder ring → linear-filtered glyph edge texels blend
  with TRANSPARENT padding at half strength (Java writes edge-dup ring; R1 MED,
  unlanded); (b) blendAlpha off-by-one vs arc Pixmap.blend integer form (R1 LOW);
  (c) space glyph width 0 vs Java xadvance (wrap-width delta, R1 LOW; raster
  section emits it — fix + notify A2); (d) border+shadow font shadow source aC1
  should be (M over M) over B (unreachable in Mindustry, exactness nit).
  Advances verified exact (EXACT_METRICS table; outline advance cancel verified).
- [t2] NUMERIC FACTS (agent-ctx/tmp/w14a1-verify.py, brute force over all 256²
  blend inputs): (1) old blendAlpha `sa+floor(da*(255-sa)/255)` differs from
  arc Pixmap.blend `sa+(da-floor(da*sa/255))` on 63540/65536 inputs by exactly
  1 (arc ≥ old — systematic under-count, not the "imperceptible" R1 assumed);
  (2) integer OVER is NOT associative: Java's sequential `blend(m, blend(m,s))`
  ≠ our closed `blend(blend(m,m),s)` on 14292/65536 alpha inputs (Δ1) and rgb
  differs on 30282/65536 (Δ1) — the font.ts "(M over M) over L is exact"
  comment was WRONG in integer math; (3) the border+shadow shadow source aC1
  should be the post-border layer (Java stamps from the bordered mainPixmap,
  L577-589), ours used single M-over-B.
- [t3] CODE UNIT 1 LANDED (font.ts, rasterizePixels compositing rewrite):
  * blendAlpha → arc-exact integer form (Pixmap.java L719-720).
  * NEW blendPx(): full arc Pixmap.blend (rgba + early returns, L709-725).
  * rasterizePixels compositing rewritten as TWO SEQUENTIAL STAGES exactly in
    Java draw order (stage 1 = border pass L557-563: B then M-over-B twice;
    stage 2 = shadow pass L567-598: stamp then layer-over-stamp twice; plain
    self-draw L599-603 only when borderWidth==0; bordered-no-shadow fonts take
    NO stage-2 draw). Shadow stamp source = layerA (post-border alpha) ✓.
  * A1d mid-pass clearRect + getScratch setTransform fixes UNTOUCHED.
  * MAIN_COV calibration (2.45) untouched and still main-path-only.
- [t4] CODE UNIT 2 LANDED: expandBorder() + putImageData at (region.x-1,
  region.y-1) — arc PixmapPacker duplicateBorder ring (4 edges + 4 corners,
  PixmapPacker.java L274-286; UI.packer pad=2+dupBorder, Fonts.java L241).
  Ring lands exactly inside the packer's reserved (w+2)x(h+2) box (region.x≥1
  invariant verified). Verbatim-execution test (agent-ctx/tmp/
  w14a1-expandborder-test.ts, extracts the LIVE function from font.ts):
  caught a real offset bug pre-ship (top row written at stride+4 instead of 4)
  — fixed, now ALL OK incl. 1x1 degenerate glyph.
- [t5] CODE UNIT 3 LANDED: space glyph width = xadvance (Java
  FreeTypeFontGenerator L509-516, padRight=0) — wrap/trailing-space ink now
  Java-exact (R1 LOW fixed from the raster side; A2 wrap consumes it
  transparently). pixmap.ts packer docs updated to the Java pad-2+dupBorder
  equivalence.
- [t6] VERIFICATION (agent-ctx/tmp/w14a1-pipeline-check.py, uses W12-A1e's
  stored Skia canvas coverage + FreeType GT):
  * OLD-pipeline replication @P=2.45 reproduces A1e's published after-table
    EXACTLY (validates the replication).
  * NEW pipeline on canvas coverage vs Java GT def ink: set +0.42% (was
    +0.23% — the old blend's systematic -1 partially masked the calibration
    overshoot; per-glyph now: l -0.01%, e -0.58%, M -1.15%, m +4.10%, P +3.61%).
    The blend forms are now Java-BIT-EXACT; the residual is purely the
    canvas-vs-autohint coverage delta (the calibration target, ±4% band).
  * NEW pipeline UNCALIBRATED (MAIN_COV identity) on FreeType hinted coverage
    == Java GT ink EXACTLY for all 12 glyphs (main AND def) — the integer
    pipeline is now provably bit-identical to FreeTypeFontGenerator.
  * tsc: ZERO errors in font.ts/pixmap.ts (only src/ errors are launchanim.ts,
    W14-A3's concurrent in-flight edit; all other errors pre-existing
    agent-ctx scripts).
  * icon.ttf PUA autohint MYSTERY RESOLVED: freetype-py renders icon glyphs
    fine (rows=33 w=24 for U+E810, matches W12-R1-ft-icon30.txt) — A1e's
    "pixel_mode 0 empty bitmaps" was a freetype-py chained-call API quirk
    (g.get_glyph().to_bitmap(...) transient-object invalidation), NOT FreeType
    behavior. Icon fonts ARE autohinted by Java too → the 2.45 calibration is
    uniformly valid; W12-R1's icon GT artifacts are valid.

- [t7] OUTLINE VERIFICATION (agent-ctx/tmp/w14a1-outline-check.py): replicated
  the NEW stage-1 border pass (blendPx ×2 sequential, single m, early returns)
  on FreeType main+stroker coverage → ink BIT-EXACT vs W12-R1-ft-outline.txt
  for all 15 glyph instances (P l a y S e t t i n g s M x g). Def path already
  proven exact (t6) → the whole rasterizePixels integer pipeline is now
  provably Java-identical given FreeType coverage.
- [t8] lint (1 of 1 budget): `bun run lint` → clean, zero findings.
  git diff --stat: font.ts +258/-65 region (incl. comments), pixmap.ts docs
  only (+16). GT artifacts re-runnable & reproduce the stored W12-R1 files
  byte-identically (diff empty). FINAL STATE: task complete, report written.
