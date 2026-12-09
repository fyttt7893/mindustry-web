# W14-A2g — TextField secondary deltas (fix track, SMALL; successor of A2f)

Task: A2f's milestone-1 remaining Java TextField deltas in widgets.ts draw
(Java = arc/arc-core/src/arc/scene/ui/TextField.java). Primary this.y +
messageFont fix already landed by orchestrator (L1751-1767) — verified present.

Ownership: widgets.ts TextField draw/getTextY sections ONLY.

## Milestones
- [t0] PROGRESS created. Verified current state: all 5 deltas MISSING.
  Recon done: FontData.markupEnabled (font.ts L132, default true) gates
  layoutInto markup runs; Font.draw(text,x,y,color?,align?,wrapWidth?) —
  layoutInto aligns within wrapWidth when align!=left (L1413-1433, arc
  GlyphLayout L278-299) but WRAPS when wrapWidth>3*spaceXadvance → must
  pre-truncate message via module applyEllipsis (L86, Label pattern) so wrap
  never triggers. Port fonts default integer=true (font.ts L595) and
  Math.round glyph quads (L1581) → usesIntegerPositions() live.
  visibleTextStart/End are UTF-16 indices 1:1 with Java chars
  (updateDisplayText L1638 per-char loop) → substring() = Java L400 exactly.
  Vanilla Styles.java L398-444 sets messageFont=def + messageFontColor=gray
  (port styles.ts L434 matches) — 0.7 fallback is parity-only for custom styles.
  Java L336: getTextY uses the STYLE font even when messageFont differs →
  message cap-line y must use font.data.descent (not mfont's).
- [m1] ALL 5 DELTAS LANDED (widgets.ts draw, L1717-1786):
  1. bgRightWidth read (Java L333) + message color: explicit style color
     keeps rgb, a *= mc.a*color.a*parentAlpha; fallback 0.7-gray (NOT
     Color.gray 0.5) with a = color.a*parentAlpha (Java L349-353).
  2. markupEnabled save/disable/restore around BOTH message and text draws
     (Java L356-360/L398-401; port FontData.markupEnabled gates layout) — for
     the message the disable ALSO wraps applyEllipsis (getWidth → layoutInto
     is markup-aware; Java truncates inside the markup-off draw).
  3. Message drawn at x+bgLeftWidth (textOffset dropped — Java L358) with
     halign=textHAlign within targetWidth=width-bgLeft-bgRight, truncated
     "..." via applyEllipsis (Java L358-359 truncate param).
  4. Text draw uses displayText.substring(visibleTextStart, visibleTextEnd)
     (Java L400) + fontColor alpha *= color.a*parentAlpha (Java L364).
  5. Java L388 int cast: textY is y-up cap-line from widget BOTTOM; port
     cap-line from TOP = textTop+descent = H-textY → snap
     capline = H - trunc(H - (textTop+descent)) when
     font.usesIntegerPositions(); textTop := capline-descent so text,
     selection and cursor all use the snapped position (Java: one textY
     feeds drawSelection/drawText/drawCursor). trunc (not floor) = Java
     (int) cast semantics.
  Also: message draw y now uses font.data.descent (style font — Java L336).
  tsc: 0 errors; eslint: clean (see W14-A2g.md).
