# read-minimap-d1b — OUR GZ minimap D1b-20 crop
Images: W12-D1b-20-gz-minimap-crop.png

Here's what the crop shows:

**Layout:** This is the **small corner minimap**, not an enlarged view. The map widget sits in the **top-right corner** of the frame, rendered at its native small size — the terrain blob inside it is only ~100px across, far too small to be a zoomed/enlarged minimap.

**The purple striped area:** Roughly **80–85% of the image** (everything outside the minimap box) is a lavender/purple background with diagonal white dashes — that's the typical "no data / out-of-bounds" placeholder pattern, not actual terrain. This is why the black minimap frame is so visually dominant: the map background itself is black/empty.

**The minimap contents:**
- The framed square (dark gray border, black interior) is about **15–20% of the crop**, and its interior is **almost entirely black** — maybe 85–90% black.
- In the center is a single **irregular circular blob of terrain** roughly 25–30% of the minimap's width: light gray/lavender snowy ground, darker gray patches (likely the dark stone walls you mentioned), a small **orange/salmon spot** near the center (probably the core zone or a team-colored marker), and tiny specks of orange/white inside.

**Markers:** No player position arrows, enemy markers, or camera-viewport rectangle are visible — just the central orange spot and terrain colors.

**Takeaway:** The minimap is rendering correctly at corner scale, but the 256x256 map's snow terrain occupies only a small central region, with the rest of the map area black (unexplored/out-of-bounds area being drawn as black since fog is disabled), and the surrounding UI background is the placeholder stripe pattern. If you expected the whole 256x256 map to fill the frame, check whether the map bounds or the minimap's world-to-minimap scaling are misconfigured.
