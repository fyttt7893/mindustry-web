# W14-A2 PROGRESS — text layout fixes (fix track)

## Task summary (round-7 items 2 + 6 + 8)
1. "1x" stat-table overlap: Java StatValues renders value + "x" as SEPARATE cells; port merged into one string. Fix every x-suffix path (multiplierModifier, addMultModifier, ammoStat).
2. CJK inline line-breaking: determine vanilla behavior from Arc @208a754 (isBreakChar/breakChars in GlyphLayout/Font wrap), replicate EXACTLY in font.ts wrap.
3. Database search-box placeholder "搜索" drifts up: widgets.ts TextField hint/message vertical alignment vs Java TextField.java.

## Ownership
- font.ts LAYOUT sections only (GlyphLayout/wrap/advance-cache) — NOT raster/gamma/outline (A1 owns).
- ui/widgets.ts TextField message.
- ui/format.ts StatValues cells.
- dialogs-info.ts is read-only (A6 owns) — report patches only.

## Milestones
- [t1] Brief read. Java ref tree was sparse (only PausedDialog.java); fetched exact refs from
  GitHub to /tmp/w14a2-ref: Arc@208a754044 {Font,GlyphLayout,TextField,Table,Label}.java +
  Mindustry@v159.7 {StatValues,Stats,StatUnit,Styles,Fonts,ContentInfoDialog,Turret,ItemTurret}.java.
  (W14-D2 later restored the full tree to /home/z/mindustry-ref/mindustry.)
- [t2] DEFECT#1 ROOT CAUSE FOUND (headless replica agent-ctx/tmp/w14a2-layout-test.ts):
  font.ts layoutInto positions runs at INK-based lineOffset (Σ word ink), while Arc
  GlyphLayout.java uses a CONTINUOUS ADVANCE walk across markup run boundaries
  (GlyphLayout.java L147-152 back-out + Font.java getGlyphs L880-881 first xAdvance =
  prev-run last glyph advance). Net effect: every markup color boundary shifts the next
  run RIGHT by the previous run's last-glyph INK width. Replica: "[stat]1[lightgray]x 装填倍数"
  → 'x' drawn at 12 vs Java 8; "2.5[gray]k[]" → 'k' at 43 vs Java 30 (+13px).
  Java StatValues multiplierModifier MERGES value+unit (merge=TRUE default, StatValues.java
  L74-93) — port merge is CORRECT; the brief's suspect (a) disproven. The zh_CN bundle
  bullet.multiplier = "[stat]{0}[lightgray]x 装填倍数" splits runs between "1" and "x".
- [t3] DEFECT#2 VERDICT: Arc@208a754 breakChars NEVER SET (Font.java L540 default null; zero
  assignments in arc+mindustry — grep verified; Mindustry Fonts.java has no breakChars) →
  isBreakChar always false → wrap ONLY at whitespace. Emergency per-glyph hard-break when
  run.x==0 (GlyphLayout L193-196), whole-run demotion when mid-line (L198-236). Matches
  W14-D2's independent verdict. Our port's word-wrap replicates this EXCEPT: ink-based
  lineWidth (wraps later than Java; drawn runs overflow layout box) + hard-break check uses
  advance instead of ink (per-glyph `x + inkWidth <= targetWidth` GlyphLayout L176-177).
- [t4] Starting defect#3: TextField message vertical alignment (widgets.ts vs arc TextField.java).
