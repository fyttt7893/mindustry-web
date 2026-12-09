# cmp-buildbar
Images: vanilla-buildbar-2x.png + ours-buildbar-2x.png

**1) Vanilla block-grid area:**
Very dark, nearly black pane (opaque black/very dark gray). Block buttons sit on it with no visible cell borders or slot outlines — buttons just float on the dark background with spacing between them; empty slots are not outlined. A thin lighter gray border frames the whole panel. Terrain does not show through.

**2) Vanilla category column (right side):**
Two columns of white outline icons, roughly 4 rows = **8 buttons** visible (tank-ish, drill/production, one with vertical dots = distributor?, a curved shape, lightning, shield/heart, factory, UFO; below the main panel sit two more: circle-in-square and gear). Arranged 2 per row. One is highlighted — the vertical-dots icon has a **thick yellow/orange border**. Buttons are large (~50px) white outline glyphs on black squares.

**3) Ours, category column:**
Only **ONE** square button visible, at the top of the right column (a core/venue icon with a diamond). It **is highlighted** with the same yellow/orange border. It sits on a solid **black** cell. The rest of the column is not an empty placeholder grid — it's just the pane background with no cell outlines. Left grid shows one unlocked block (a small copper wall-ish tile) at top-left and is otherwise empty (expected).

**4) Pane darkness:**
**Ours is much lighter** — a mid-gray, semi-translucent-looking dark gray (~#3a3f44), noticeably lighter than vanilla's near-black pane. Terrain does **not** clearly show through either, but ours reads as mid-gray while vanilla is black. (The snow/rock terrain visible is outside the panel.)

**5) Bottom icon row:**
- Vanilla: only **2 icons** (clipboard, database/document) inside the bordered pane; tree and map icons are not visible. Icons white outline, moderate size (~50px), pane is black with a gray frame.
- Ours: **4 icons** (clipboard, database, tech-tree, map), slightly smaller-looking white outline icons, on the mid-gray pane. Same icon art style, ours appear marginally smaller relative to the pane.

**6) Other structural differences:**
- Vanilla shows a faint diagonal **resize handle** line in the lower-right of the grid pane; ours shows none.
- Vanilla's whole panel has a distinct thin gray outline on all edges; ours has a thinner/darker border.
- No top-left "unfold" chevron visible in either crop.
- Proportions: vanilla's grid pane is wider relative to the category column (4 columns of blocks), ours is a wide empty pane + narrow category column; ours looks like a 2-column-wide grid area with mostly empty space.
