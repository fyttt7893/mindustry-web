# W16-A8 Progress — TextField caret (R9-19) + pre-JS loading splash (R9-9)

Owned: `src/game/arc/scene/widgets.ts` (TextField caret ONLY), `src/app/page.tsx`
(static splash shell ONLY), `src/game/boot/launcher.ts` (splash handoff ONLY).

## Task list
- [ ] Read brief, widgets.ts TextField region, Java TextField.java
- [ ] Reproduce R9-19 caret misalignment (Join Game search box)
- [ ] Fix caret x to use glyph positions (arc-exact)
- [ ] Verify caret fix visually
- [ ] Read page.tsx + launcher.ts + Java LoadRenderer.java
- [ ] Check public/assets for logo asset
- [ ] Implement static pre-JS splash in page.tsx
- [ ] Implement handoff/removal in launcher.ts
- [ ] Verify: rapid screenshots right after open, steady-state no splash, mobile
- [ ] lint, final report

## Findings
- Java ref NOT at /home/z/mindustry-ref/core/src/arc (arc submodule unchecked out).
  - arc mirror: `/home/z/my-project/agent-ctx/tmp/d4-ref/arc/arc-core/src/arc/**` (has TextField.java, Font.java, GlyphLayout.java)
  - mindustry core: `/home/z/mindustry-ref/core/src/mindustry/**` (has graphics/LoadRenderer.java)
- ROOT CAUSE R9-19 (widgets.ts updateDisplayText L1630-1650):
  - Port builds glyphPositions = [0, 0, w0, w0+w1, ..., total] (len+2 entries, EXTRA leading 0)
    vs Java [0, adv0, adv0+adv1, ..., tightEnd] (len+1). All caret positions shifted one glyph.
  - Port measures per-char `font.getWidth(c)` = single-char LAYOUT width = INK WIDTH
    (blankGlyph space has width=advance, but normal glyphs: width+xoffset-2*... ≠ xadvance)
    vs Java pen advances (FontData.getGlyphs xAdvances) — cumulative drift with typing.
  - Missing fontOffset = xAdvances[0] = -firstGlyph.xoffset*scaleX (Java L441).
  - Missing adjustLastGlyph tight end (Java GlyphLayout L419-425; last xAdvance =
    (width+xoffset)*scaleX) — caret-at-end must sit at the last glyph's ink end.
  - drawCursor (L1822) missing `+ font.data.cursorX` (Java L406; 0 in both, fidelity).
  - letterUnderCursor (L2234) missing cursorX (Java L115).
  - selectionWidth (L1708) missing `- font.data.cursorX` (Java L297).
  - updateDisplayText missing visibleTextStart/End clamps (Java L451-452).
  - Fix approach (all inside widgets.ts — no font.ts change needed): replicate
    FontData.getGlyphs xAdvances loop (font.data.getGlyph + ensureGlyphs first,
    exactly like Font.layoutInto L1089 does before drawing).

## Changes landed
1. widgets.ts L1630-1708 `updateDisplayText` — arc-exact glyphPositions/fontOffset
   from xAdvances (Java TextField.java L435-452; FontData.getGlyphs Font.java
   L866-901; adjustLastGlyph GlyphLayout.java L419-425). Fixes R9-19 caret
   misalignment at end-of-text + drift + one-glyph shift.
2. widgets.ts drawCursor (~L1882) — added `+ font.data.cursorX` (Java L406).
3. widgets.ts calculateOffsets (~L1767) — selectionWidth `- cursorX` (Java L297).
4. widgets.ts letterUnderCursor (~L2298) — added cursorX term (Java L115).
5. src/app/page.tsx — static pre-JS splash `#prejs-splash` (R9-9): server-
   rendered, no JS/game fonts; black bg + diamond matrix (SVG data-URI,
   Pal.accent lerp .9), radial glow, logo.png wordmark, 120px black band w/
   #7f693f borders + skewed indeterminate gold bar flow + 45° centerpiece
   diamond, `<release  159.7>` caption (LoadRenderer.java look; colors
   L25/L142/L442-469). Error overlay z-index 20→30 (above splash).
6. src/game/boot/launcher.ts — `dismissPreJsSplash()` + call inside
   startLoadingLoop frame() after first successful loader.draw() (same rAF
   turn → seamless handoff, no double splash).
