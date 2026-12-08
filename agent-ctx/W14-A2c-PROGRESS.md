# W14-A2c PROGRESS — wrap/CJK fix (split from A2b)

## Task
Reroute all wrapped UI text (widgets.ts wrapText word-splitter) through the real
GlyphLayout port in font.ts. CRITICAL finding C1 + H3 from W14-R1 audit.
A2d takes "1x"/placeholder/palette — NOT touched here.

## Ownership
- src/game/arc/scene/widgets.ts (wrap path only)
- src/game/arc/graphics/font.ts LAYOUT sections (wrap/GlyphLayout/layoutInto)

## Milestones
- [t0] Task started; reading widgets.ts wrapText + font.ts GlyphLayout port.
