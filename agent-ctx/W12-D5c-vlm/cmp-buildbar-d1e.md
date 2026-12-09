# cmp-buildbar-d1e — BUILD BAR detail diff: vanilla crop vs our D1e-12 crop (2x)
Images: W12-D5b-vlm/crops/vanilla-buildbar-2x.png + W12-D5c-vlm/crops/d1e12-buildbar-2x.png

**Different UI states/content — not fully comparable.** IMAGE 1 is a zoomed-in crop of a populated build pane (vanilla, 2 bottom icons); IMAGE 2 is a zoomed-out campaign view with a mostly empty grid (expected). Comparing only the shared pane styling:

1. **Pane darkness/opacity (biggest):** Vanilla pane is near-black and opaque (~#0a0a0a), floor texture barely bleeds through. Ours is much lighter semi-transparent gray (~#3d4145), floor texture clearly visible through it — reads as "gray" not "black."

2. **Resize handle missing:** Vanilla has a faint thin diagonal line in the pane's lower-right corner (bottom-right of the grid area, above the icon row). Ours shows no diagonal resize-handle line.

3. **Category button column:** Vanilla shows a full right-hand column of category buttons (10 visible, 2-column layout: distribution, liquids, power, defense, crafting, units, etc.) with the selected one highlighted by a yellow/orange border (~#f3b13d). Ours has only one category button top-right of the pane — legitimate for campaign state, but the surrounding pane area right of the grid is untextured/floating with no column frame.

4. **Highlight border thickness:** Vanilla selected-button outline is a thin 2px orange frame with black padding inside. Ours is a thicker, chunkier yellow-orange frame around a solid black button square — larger and bolder proportionally.

5. **Icon glyph style/weight:** Vanilla glyphs are crisp, moderately weighted white line icons (clipboard, database). Ours glyphs (clipboard, database, logic/tree, map) are noticeably heavier/bolder with thick strokes and a soft dark drop shadow; the map icon is a white outline style rather than filled shapes.

6. **Bottom icon row framing:** Vanilla icon row sits in its own darker sub-panel separated by a black divider strip from the grid; icons are left-aligned with tight spacing. Ours icon row sits in a lighter gray strip with no visible divider; icons are more widely spaced and slightly larger.

7. **Border framing:** Vanilla pane has a heavy solid black outer frame. Ours has only a thin (1–2px) darker gray border, much less prominent.

8. **Grid cell rendering:** Vanilla cells contain rendered block sprites filling the grid; ours is empty except one small block sprite at top-left (expected).

**Identical/very close:** Selected-category highlight hue (yellow-orange), white icon color, bottom-left icon set (clipboard, database) shape and meaning, pane corner geometry, general layout (grid left, category right, icon row along bottom).
