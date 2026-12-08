# W14-A2b PROGRESS — text layout fixes (batch 2)

## Task summary
W14-A2b (fix track). 4 fixes per R1 audit + brief:
1. CRITICAL: reroute widgets.ts wrapText through the REAL GlyphLayout port (font.ts getLayout/layoutInto) — fixes CJK anywhere-break (vanilla Font.getWrapIndex Font.java L907-917, GlyphLayout.java L192-196) + H3 color-state-across-lines.
2. HIGH: markup palette → vanilla 5 colors (UI.java L104-110; [gray]=arc 0x7f7f7f; delete ~70 Pal entries + negativeStat). Markup run tint full mul (H2) — NOTE: R1 assigns drawLayout/drawLayoutWorld tint patch to F2 (draw section); verify ownership — H2 is in DRAW sections → leave for F2 unless trivially in my layout scope. Coordinate.
3. "1x" overlap: harness dump glyph x-positions for "[stat]1[lightgray]x" runs; find where x lands on 1. (R3: cell structure Java-identical; A1: advances exact.)
4. TextField placeholder "搜索" drifts up: Java TextField.java message y math — replicate exactly. R1 says textHeight/getTextTop ≡ Java and "drift is NOT in this math — check style/bg paddings + M2 message deltas (messageFont, markup)".

## Ownership
- widgets.ts (wrapText/TextField/Label text paths)
- font.ts LAYOUT/markup-parsing sections (raster+draw = F2's; drawWorld landed, do not touch)
- NO browser.

## Milestones
- [t0] Created progress file; reading R1 audit + widgets.ts + font.ts.

- [t1] Java refs read (d4-ref arc + w14r1-ref UI.java + mindustry-ref Pal.java). Vanilla markup = arc Colors.reset base + ONLY 5 (UI.java L104-110: accent=Pal.accent ffd37f, unlaunched 8982ed, highlight=accent.lerp(white,.3), stat=ffd37f, negstat=Pal.negativeStat e55454). [gray] stays arc 0x7f7f7f (Colors.java L60; Pal.gray 454545 NOT registered for markup). Bundle+src tag inventory: all used tags (accent/lightgray/stat/scarlet/red/gray/white/sky/cyan/royal/orange/negstat) are vanilla-safe. [power]=console.warn only.
- [t2] "1x" ROOT CAUSE CONFIRMED (dead-A2 harness agent-ctx/tmp/w14a2-layout-test.ts + my own GlyphLayout.java derivation):
  * arc run.x for run j+1 = pen where run j's LAST glyph started (GlyphLayout.java L147-152 back-out `x -= lastInk` + getGlyphs xAdvances[0]=prev-run-last ADVANCE Font.java L880-881, L894-897 last entry=INK).
  * Port layoutInto emit sets run.x = acc.start = word.lineOffset = SUM OF WORD INK WIDTHS (widgets-independent, font.ts L1227) — while drawLayout CARRIES prev across runs (adds prev.xadvance at run starts, font.ts L1375-1379). Result: at every markup color boundary mid-line, drawn position = Java + ink(prevRunLastGlyph). '[stat]1[lightgray]x 装填倍数': port 'x' ink@12, Java@8 (+4). '2.5[gray]k': +26px. Icon runs (+30) worst. Fix = emit run.x with arc semantics (penBefore-adj at run's first glyph); NO draw-section change needed (drawLayout's prev-carry + arc run.x = continuous pen; drawLayoutWorld inherits the same fix untouched).
- [t3] TextField "搜索" drift ROOT CAUSE FOUND (my derivation, arc FontCache y-convention + TextField.java getTextY L379-390):
  * Java cap-line (y-down) = boxTop − descent (descent=−3 → cap-line 3px BELOW cursor-box top). Port draws text at `textTop + font.data.descent` (widgets.ts L1738/L1742) = 3px ABOVE box top = 6px too high. Box math itself is Java-identical (R1 verified). FIX: `− font.data.descent` (sign flip) on both draw calls.
  * Also (R1 M2, Java TextField.java L346-364): message must use style.messageFont ?? font, markupEnabled=false + restore, color rgb=messageFontColor/0.7-gray with a *= color.a*parentAlpha, truncate "..." within width−bgL−bgR; display text also markup-off + alpha *= color.a*parentAlpha. glyphPositions must be cumulative xADVANCES + fontOffset=xAdvances[0] (M1, Java L435-445) not per-char ink.
- [t4] PLAN: H2 markup tint full-mul (R1 patch, also listed for F2 — will apply + flag F2 to skip, mission item 2 explicitly assigns it). Label wrap reroute: layout path when wrap||\n (arc Label.java L188-189 `wrap || text.indexOf("\n") != -1`), single font.drawLayout call; prefSize via getLayout(width, Align.left).

- [t5] **HARNESS LIVE-VERIFIED BOTH ROOT CAUSES** (agent-ctx/tmp/w14a2b-geom.ts — real widgets.ts draw paths, mock batch, synthetic-glyph Font + REAL atlas underline 9-patch pads 12/12/12/12):
  * [A] field at y=200: bg ninepatch rows [200,243] ✓, cursor-box [212,231] ✓, but MESSAGE QUADS AT y[13,31] — **widgets.ts L1737/L1741 text+message draw calls are MISSING `+ this.y`** (Java TextField.java L351/L363: `y + textY`). The placeholder renders ~200px ABOVE the field = round-7 item 8 "搜索 drifts up". Cap-line math itself (textTop + descent with port-positive descent) is Java-exact.
  * [B] "[stat]1[lightgray]x 装填倍数": runs {1@0, w4}{x…@4, w93}; drawn 'x' ink@12 vs JAVA 8. Run.x = ink-sum lineOffset (font.ts L1227) vs arc run.x = pen-where-prev-run's-last-glyph-started (GlyphLayout.java L147-152 back-out + Font.java getGlyphs L880-881 xAdvances[0]=prev adv).
  * Runtime metrics note: data.capHeight = 13 (capInk 'M'), descent = +3 (port abs), textHeight = 19.
- [t6] FIX LIST (all verified): font.ts emit run.x arc-semantics; markup palette vanilla-5; H2 tint full-mul (flag F2); Label wrap|\n → GlyphLayout (arc Label.java L188-189); wrapText reroute; TextField +this.y, messageFont/0.7-gray/alpha/murkup-off/"..." truncate (M2), glyphPositions cumulative advances (M1, Java L435-445).
