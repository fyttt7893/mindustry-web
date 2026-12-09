# W12-R1 PROGRESS — Font/text/icon rendering deep review (REPORT ONLY)

Task: fresh-eyes review of font system vs Java (Arc @208a754044 + Mindustry v159.7).
User complaints in scope: text "特别粗" (too bold), icons overlap text.
Scope: arc/graphics/font.ts, pixmap.ts raster math, mindustry/ui/icons.ts, font
construction in boot, Label/Font draw path. Also review W12-A1b's in-flight fixes
(checked: **W12-A1b-PROGRESS.md does NOT exist yet** — A1b has not started/landed
anything as of this review start; reviewing the pre-existing code state).

## Milestones
- [t0] Read W12-SHARED-BRIEF.md + W12-D3.md (vanilla spec) in full. Progress file created.
- [t0] Confirmed agent-ctx has no W12-A1b* artifacts (only W11-A1b/A1d from wave 11) —
  A1b has NOT started; review = fresh-eyes baseline of pre-existing code.
- [t1] Java refs read in full: Font.java (FontData/Glyph/setGlyphRegion/getGlyphs),
  GlyphLayout.java, FontCache.java (addGlyph integer rounding, tint), FreeTypeFontGenerator.java
  (createGlyph/getLoadingFlags/generateData/renderCount/shadow/border), FreeType.java
  getPixmap gamma, Pixmap.java blend, Fonts.java (all params + registerIcon + getLargeIcon),
  AssetsProcess (Icon nameSmall generation), Scl.java (product = uiscale/100 → 1.0 default),
  Colors.java (exact-case keys), UI.formatIcons.
- [t2] Our side read in full: font.ts (1357L), pixmap.ts (498L), icons.ts (1463L),
  ui.ts loadFonts + styles.ts + widgets.ts Label/TextField draw paths.
- [t3] DEFECTS FOUND (details + patches in W12-R1.md):
  - HIGH icons.ts L1441 yoffset = arc y-up value in y-down port → injected icons 20px too
    high → THE "icons overlap text" bug (beryllium).
  - HIGH icons.ts L1427-1429 fit math ≠ Scaling.fit → 74/538 icons too tall (oil 32px,
    water 26px…), 1 never upscales, no int casts.
  - HIGH icons.ts L1444 v/v2 swapped for our UV convention → icons upside-down.
  - Boldness "特别粗": font.ts raster math verified Java-EXACT (gamma/renderCount/shadow/
    border/blend all term-by-term); root cause = canvas unhinted coverage vs FreeType
    autohint. Generated FreeType ground truth PNGs + generator script for A1b.
  - MED: packer 1px-transparent padding vs Java 2px+duplicateBorder; largeIcon() never
    rasterizes (planet lock/warning icons missing); markup tint alpha-only vs Java full mul.
  - LOW: hex pad 1-5 digits, case-insensitive color names, mid-word wrap, alphachan alias,
    Fonts.logic missing, space width, blendAlpha ±1, unicodeToName name vs regionName.
- [t4] VERIFIED-CORRECT list compiled (metrics table validated 100% vs freetype-py for all
  6 fonts; kerning-free exact — no font has kerning; def shadow params exact; outline
  advance cancellation; Icon.load small via font.woff's embedded PUA glyphs; Label/TextField
  single-draw; integer rounding; style font assignments).
- [t5] Artifacts: W12-R1-ft-{def,outline,icon30,iconL48}.png/.txt, W12-R1-ft-raw-e.txt,
  tmp/w12r1-freetype-gt.py, tmp/w12r1-icon-fit.ts, tmp/w12r1-ink*.ts.
- [t6] Final deliverable written: agent-ctx/W12-R1.md. No source edits (REPORT ONLY). Done.
