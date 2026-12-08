# read-minimap-d1c — OUR GZ minimap D1c-14 corner 2x
Images: W12-D5-vlm/crops/gz-minimap14-2x.png

Here's what the minimap area shows:

**Frame/border:**
- The minimap is bounded by a dark gray (~2px at this zoom) border along the top, right, and left edges of the black region.
- Below the black minimap area, separated by a gray horizontal divider line, is a light blue-white textured strip — this is the **snow floor pattern** (scattered white blotches on a pale blue background), likely part of the UI background or the bottom edge of the game view showing actual snow terrain tiles.

**Interior — black vs terrain:**
- The vast majority of the minimap interior is **pure black** — roughly 85–90% of it. This is a bug or rendering issue: a 256×256 Ground Zero map should fill the entire minimap, not appear as a small blob.
- Only a single **circular terrain blob** is rendered, occupying roughly the center-right of the minimap, maybe ~30–35% of the map width in diameter (so if rendered correctly, this looks like only a small portion of the map is being drawn, or the map is being scaled down massively).

**Blob contents:**
- The blob is roughly circular with jagged, pixelated edges and a whitish outline (looks like the snow/boulder-rich zone edge).
- Coloring matches Ground Zero's palette: predominantly **light gray** (snow/boulder floor), a large **dusty purple region** in the upper and right portions (dark stone/darksand tint), and a prominent **tan/orange patch** in the lower-middle (sand or hot-rock area).
- **Tiny bright yellow/orange pixels** appear at the blob's center, lower-left edge, and right edge — these look like **team spawn markers or core icons**, consistent with Ground Zero's single player spawn (plus possibly enemy markers).
- Scattered darker specks inside the blob are wall/ore clusters (dark stone walls reading as black/purple dots).

**Diagnosis:** The minimap is only rendering a small sub-region of the map (likely centered on the player/core) onto a black background instead of compositing the full 256×256 terrain. Check the minimap framebuffer clear/color-fill logic and the scaling transform used when blitting the map texture — the terrain colors themselves (snow, purple dark stone, tan sand, yellow markers) are being read correctly.
