# cmp-gz-hud-d1d — GZ HUD diff: vanilla snow map (wave 10) vs ours GZ initial (D1d-13, post-batch-4)
Images: W12-A7-ref1.jpg + W12-D1d-13-gz-initial-cam.png

**State note (expected):** Image 1 is mid-game Frozen Forest (wave 10, built base); Image 2 is round-start Ground Zero with tutorial objectives. Content/state differences (objective text, empty resource bar, missing base, block grid contents) are excluded per instructions.

## Differences (by importance)

1. **Hexagonal status icon (top-left pane, left edge)** — Vanilla: absent (pane starts directly with text). Ours: a red-outlined hex/diamond shape (~#E83A3A stroke) containing a small core-unit sprite on a dark background, occupying the left ~115px of the pane and extending below it. Not present in vanilla at all.

2. **Build-bar container layout (bottom-right)** — Vanilla: tall panel (~1100–1240 x, ~525–700 y) with block grid on the left and a vertical **category column on the right edge** (icons stacked vertically; one highlighted with a yellow/white border box). Clipboard icon sits **bottom-left** inside the panel. Ours: shorter, squarish panel (~975–1210 x, ~465–720 y); the **category icons are in a horizontal row at the bottom** (clipboard, database, tree, map, left-to-right), and the highlighted category icon sits at the **top-right** with a yellow square border. Layout-breaking: category column orientation and position are inverted.

3. **Minimap frame (top-right)** — Vanilla: ~115px box with a thin light-gray border line, positioned with a visible margin from screen edges, mostly showing core sprite. Ours: ~145px, **no visible border/frame**, flush against the top edge, dark background with a large orange/gray blob. Size, border, and margin all differ.

4. **Compass indicator (bottom-left)** — Ours: a dark circle with white "N" at (~38, 683). Vanilla: no such element.

5. **Wave/objective pane width & background** — Vanilla: narrow pane (~0–160px wide), solid black, small corner-cut at bottom-right. Ours: much wider (~0–330px), solid black with corner cut, but the pane visually merges with the hex icon block. Pane proportions differ substantially.

6. **Cursor** — Vanilla: OS arrow cursor visible mid-screen (~720, 270). Ours: no cursor visible. (Minor, may be capture artifact.)

7. **Text styling in top-left pane** — Vanilla: "Wave 10" yellow, following lines red/white, small font, no heavy shadow. Ours: "Obtain: 0 /15" yellow bold with dark outline, "Copper" white with outline, noticeably **larger font** (~1.3–1.5x) and heavier outlines than vanilla's pane text.

8. **Bottom icon row styling** — Vanilla: clipboard icon drawn in simple line-art style, isolated. Ours: four filled white glyphs on dark chips, evenly spaced horizontally. Icon style differs (filled vs line-art).

## Identical / very close
- Overall HUD placement scheme: top-left status pane, top-right minimap, bottom-right build bar.
- Corner-cut (notched bottom-right) treatment on the top-left pane present in both.
- Yellow accent color for objective/selected highlights, dark translucent panel backgrounds, black pane backgrounds.
- General icon vocabulary (clipboard, database, tree, map, core) matches, only arranged differently.
