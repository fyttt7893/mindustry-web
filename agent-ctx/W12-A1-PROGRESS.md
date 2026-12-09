# W12-A1 Progress — fonts bold + icon overlap (round-6 #2/#3)

## Task summary
User reports: (a) ALL text renders "特别粗" (much too bold) vs vanilla; (b) content icons
embedded in text (e.g. beryllium 铍) OVERLAP adjacent text.

## Ownership
- `src/game/arc/graphics/font.ts` (glyph rasterization + compositing + markup)
- `src/game/arc/graphics/pixmap.ts` (raster math only)
- `src/game/mindustry/ui/icons.ts` (icon glyph injection)
- font params in boot/launcher.ts if referenced

## Java ground truth to port 1:1
- `Fonts.def` = font.woff, **shadow only** (shadowColor darkGray, shadowOffsetY 2) — NO border
  (mindustry/ui/Fonts.java fontParameter() L359-363, loadFonts L65-68).
- `Fonts.outline` separate font (borderWidth Scl.scl(2), spaceX -= borderWidth) — Fonts.java L248-271.
- `iconLarge` borderWidth 5 (L84-91).
- FreeTypeFontParameter gamma 1.8, renderCount 2 (arc FreeTypeFontGenerator/Bitmap getPixmap).
- `Fonts.registerIcon` (Fonts.java L137-163): size = def lineHeight/scaleY; w/h = Scaling.fit;
  xoffset (size-w)/2; yoffset (size-h)/2 - size; xadvance = size; fixedWidth = true; kerning null.
- `getLargeIcon` + largeIcons cache (L125-135).

## Milestones
