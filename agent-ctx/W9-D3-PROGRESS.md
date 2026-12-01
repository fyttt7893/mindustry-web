# W9-D3 Progress Log — font quality (soft/deformed text) deep audit

## M0 — Context read (done)
- Read W9-SHARED-BRIEF, W8-SUMMARY, W9-TASK-D3.
- font.ts (1344 lines) + ui.ts loadFonts + Java Fonts.java + Java FontCache.java + Label.java read.

## Key findings so far (code-level, pre-baseline)
1. **CONFIRMED BUG (font.ts drawLayout L1226-1236): `integer` flag stored but NEVER applied.**
   Java: FreeTypeFontGenerator L202 `new Font(data, data.regions, true)` — ALL Mindustry fonts have
   integer=true; FontCache.addGlyph L416-421 rounds x/y/width/height (Math.round) when integer.
   Our drawLayout emits fractional quad coords (pen accumulates xadvance*sx, align offsets like
   (width-runW)/2, label x/y fractions) → linear filter resamples every glyph → soft text in ALL
   widgets that draw at fractional positions (menu version text centered under logo = always
   fractional; FPS labels; planet hover at fractional planet coords; etc).
   Fix: apply Math.round(gx), Math.round(gy), Math.round(gw), Math.round(gh) in drawLayout when
   this.integer — exact Java semantics (round after offset+scale, like addGlyph).
2. PixmapPacker: 1px transparent padding — OK (no edge sharing; integer pos + linear filter safe).
3. Page textures: linear/linear filter = Java (Fonts.java L258-259). OK.
4. Menu version draw site (mainmenu.ts L196-204) matches Java MenuFragment L112-131 (outline font,
   centered, 2px below logo) — font CHOICE correct; only fractional-position softness applies.
5. Scene.draw uses fullscreen ortho 0..cssW/0..cssH projection; GL viewport = css*dpr. On dpr=1
   integer logical coords = device pixels → crisp. (dpr fractional e.g. 1.25 would still blur —
   same class as Java desktop at odd scales; not a port bug.)
6. ui.ts Fonts construction: def 18/shadow2, outline 18/outline2, icon 30, iconLarge 48/5,
   tech 18 (MISSING `tech.data.down *= 1.5` — Java Fonts.java L277; only affects LoadRenderer
   splash line spacing, not glyph quality), monospace 16+fallback def. Java outline also sets
   `spaceX -= borderWidth` (cancels FreeType's `+borderWidth` in xadvance → net 0; our comment
   says same). OK.

## M1 — Baseline + ROOT-CAUSE CONFIRMED + FIX APPLIED (done)
- Baseline (W9-D3-baseline-menu2.png): VLM confirms version line blurry/soft, buttons "crisp"
  (but actually half-pixel y — subtle at 1x).
- Live instrumentation (patched drawLayout in browser): **2318 glyphs/frame, 1026 fractional x,
  1292 fractional y** — even button labels at gy=*.5 (vertical centering (70-13)/2=28.5).
  Version text run.x = -92.5 (center alignment of width 185) → every glyph fractional.
- FIX APPLIED (font.ts drawLayout): Java FontCache.addGlyph L409-422 integer rounding
  (round gx/gy/gw/gh when this.integer — FreeTypeFontGenerator L202 builds fonts with
  integer=true). Evidence W9-D3-compare-versiontext.png — VLM verdict:
  before "soft/blurry, ghosting/double-image" → after "crisp, uniform 1px strokes, clean
  outline, pixel grid aligned". Menu screenshot after: W9-D3-after-menu.png.
- icons.ts GlyphDrawable already rounds cx/cy (Java Fonts.getGlyph (int) casts) — no change.

## Next steps (in order)
- Enable 'fps' + minimap position settings, enter game, capture FPS/mem + minimap coords labels.
- Campaign dialog texts (Play → Campaign), planet sector hover label.
- Build info box (hover build category).
- tech.data.down *= 1.5 (Java Fonts.java L277) check — splash-only line spacing, low priority.
