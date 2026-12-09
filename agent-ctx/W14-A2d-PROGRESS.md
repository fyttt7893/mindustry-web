# W14-A2d — text-misc (fix track, batch 3)

Task: 3 fixes (A2c owns wrapText/GlyphLayout concurrently — do NOT touch):
1. "1x" overlap in stat strings "[stat]1[lightgray]x" — run/markup layout or
   measurement mismatch. Bun harness dumping per-glyph x positions to find it.
2. TextField placeholder "搜索" drifts UP — replicate Java TextField.java
   message vertical-centering math in widgets.ts TextField.
3. Markup palette — font.ts registers ~70 Pal colors + [gray]=#454545 override;
   vanilla UI.java L104-110 registers ONLY 5 colors; [gray]=arc 0x7f7f7f.
   Fix table to vanilla's exact set.

Ownership: font.ts markup-PARSING/color-table sections + widgets.ts TextField
(message rendering). NOT: wrapText/GlyphLayout functions (A2c), format.ts.

## Milestones
- [t0] PROGRESS file created. Reading brief addenda, W14-R1 (H1/M6 palette,
  M2 TextField message), W14-A1 (advances exact: '1'=4px, 'x'=13px), harness
  precedents W12-A2-*.ts.

## Milestone 1 — "1x" run-advance bug FIXED (font.ts layoutInto)
- [m1] Harness built (agent-ctx/tmp/w14a2d/{dump-metrics.py,metrics.json,harness-1x.ts}):
  REAL font.ts layoutInto via bun (Font subclass w/ rasterize overridden by
  freetype-py autoMedium metrics; advances from the port's EXACT_METRICS),
  Java reference = port of GlyphLayout.java L140-165 + FontData.getGlyphs
  L887-905 + FontCache.addToCache L524-526.
- FINDING: "[stat]1[lightgray]x 穿透" — port placed run2 ("x 穿透") at x=5
  (ink-sum lineOffset of word "1") vs Java x=-1 (advance walk + move-back);
  'x' quad at 12 vs Java 6 → every glyph after a markup color change shifted
  RIGHT by inkwidth(prev run's last glyph): 6px for '1', 13px for '2', 16px
  for '0' ("[stat]10[lightgray] 伤害" ' ' at 39 vs Java 23). Label width was
  ALREADY Java-exact (61=61, 103=103) → drawn glyphs overflowed the measured
  cell into adjacent content = the user-visible overlap. Merged "[stat]1x"
  single-run strings were already correct (Δ=0).
- FIX: layoutInto step 3 `acc.start = pen` (pen at run start = Java run.x:
  pen(first glyph) − entry advance) instead of `w.lineOffset`. 13-line comment
  citing GlyphLayout.java L147-165.
- Post-fix harness: Δ=0 on ALL 6 cases (merged, zh pierce/multiplier/damage,
  plain, EN same-run). tsc: 0 src/ errors. run.x consumers verified:
  drawLayout, drawLayoutWorld, loadrenderer L928 — all benefit.
