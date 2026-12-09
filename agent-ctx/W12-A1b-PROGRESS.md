# W12-A1b Progress — fonts bold + icon overlap (round-6 #2/#3) [successor of W12-A1]

## Task summary
(a) ALL text renders "特别粗" (too bold) vs vanilla; (b) content icons in text
(beryllium) OVERLAP adjacent text. Fix font.ts (+ icons.ts injection, pixmap.ts
raster math).

## Ownership
- src/game/arc/graphics/font.ts, pixmap.ts (raster math), mindustry/ui/icons.ts
- font params in boot/launcher.ts / ui.ts (construction) if referenced

## Java ground truth (verified by reading sources)
- Fonts.java L64-99: def = font.woff shadow only (fontParameter L358-364:
  size 18, shadowColor darkGray, shadowOffsetY 2, incremental — NO border);
  outline = border darkGray (loader L246-251: borderWidth=Scl.scl(2),
  spaceX-=borderWidth); icon@30 no border; iconLarge@48 border 5; tech@18;
  logic@16.
- FreeTypeFontGenerator.createGlyph L522-653:
  - mainPixmap = Bitmap.getPixmap(color, gamma) — FreeType.java L716-763:
    alpha' = (int)(255*(a/255)^gamma) [gamma=1.8 both for glyph & border].
  - border (L544-565): FT_Stroker exterior stroke of the SAME glyph → borderPixmap,
    then `for renderCount(2): borderPixmap.draw(mainPixmap, offX, offY, blend=true)`
    → main double-composited OVER border (OVER associativity ⇒ our closed form ok).
  - shadow (L567-598): shadowPixmap(w+|dx|, h+|dy|) CLEARED; pixels where mainA!=0
    ← (shadowRGB, mainA*shadowA); then `for renderCount(2): shadowPixmap.draw(mainPixmap,
    max(-dx,0), max(-dy,0), true)` → (M over M) over S. NOTE: shadow source alpha
    = the gamma'd (single, pre-renderCount) alpha of main(+border) pixmap.
  - no border & no shadow (L599-603): `for renderCount-1: mainPixmap.draw(self)` → M over M.
  - glyph.xadvance = toInt(horiAdvance) + borderWidth + spaceX (L624).
- Pixmap.blend (arc Pixmap.java L709-725): a = srcA + dstA - dstA*srcA/255 (int
  div), rgb = (dst_rgb*dst_a' + src_rgb*src_a)/a — matches our blendAlpha.
- registerIcon (Fonts.java L137-163): size=(int)(def.lineHeight/scaleY)=20;
  Vec2 out = Scaling.fit(region.w, region.h, size, size) — arc/util/Scaling.java
  L57-63: fit = scale = targetRatio>sourceRatio ? tw/sw : th/sh (i.e. contain —
  UPSCALES small sources, square-limited); glyph.width/height = (int)out (TRUNC);
  xoffset = (size-w)/2 INT DIV; yoffset = (size-h)/2 - size; xadvance = size;
  fixedWidth = true; kerning null; page 0; u=region.u,v=region.v2,u2,v2=region.v.
  Injected into BOTH Fonts.def and Fonts.outline.

## Findings so far (audit of our code)
- ui.ts L123-173 constructs fonts correctly at first glance: def{shadowOffset:2,
  shadowColor #3f3f3f} (no outline), outline{outline:2}, icon@30, iconLarge@48
  {outline:5}. NO border on def. Boldness is NOT from a baked def border.
- font.ts rasterizePixels alpha math matches Java pipeline (associativity).
  GAMMA_LUT = 255*(c/255)^1.8 matches getPixmap.
- icons.ts registerContentIcons (L1401-1455): uses **width-fit + no upscale**
  (`outW=min(w,size); outH=h*outW/w`) — WRONG vs Scaling.fit (contain, upscales
  small regions; tall-region handling differs). Floats, no (int) truncation.
  → FIX to exact Scaling.fit + int truncation.
- SUSPECT #1 for boldness: browser canvas rasterization coverage is bolder than
  FreeType autoMedium coverage (Skia applies gamma/contrast boost + our gamma
  1.8 on top). Plan: measure with PIL (FreeType) ground truth vs screenshot
  ink, then compensate in rasterizePixels (inverse contrast on canvas coverage).

## Milestones
- [2026-06-15] Brief + D3 read, Java Fonts.java/FreeTypeFontGenerator.java/
  FreeType.java/Pixmap.java/Scaling.java audited (facts above). Progress file
  created. Next: PIL ground-truth rasterization + screenshot ink measurements.
