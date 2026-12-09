# read-d1e-minimap — OUR GZ minimap 3x (crop of D1e-12) — full-map check
Images: W12-D5c-vlm/crops/d1e12-minimap-3x.png

**1) Minimap frame**
- The minimap is at the top-right of the screen. In this 480×480 crop (3x zoom, so the underlying UI region is ~160×160 at 1x), the frame itself appears at roughly x≈30–470, y≈15–460 in the crop — i.e. about ~145px square at 1x (~435px at 3x), consistent with vanilla's ~140px pane.
- Border: a dark gray/charcoal outline, roughly 2px thick at 1x (~6px in the crop), with a slightly lighter gray inner edge — the standard Mindustry pane styling (#2b2b2b-ish border on a near-black background).
- Pane background: pure black, not the game background texture.

**2) Black vs terrain fraction**
- The interior is overwhelmingly black. The rendered terrain blob occupies roughly 190×190px of the crop's ~440px interior, i.e. ~15–20% of the area. So **~80–85% of the minimap interior is pure black**, with only ~15–20% terrain-colored. Vanilla would be ~100% terrain (full square, wall speckles only).

**3) Shape and position of rendered terrain**
- Not a rectangle — a roughly **circular/oval blob** with irregular, noisy edges (dark wall pixels nibbling at the rim, giving a moth-eaten outline).
- Position: **center-right, slightly below vertical center** of the pane — its center sits around 70% across the width and ~55% down the height of the interior. It does not touch any frame edge; large black margins remain on the left, top, and bottom, and a smaller margin on the right.
- The blob contains a muted blue-gray/purple field (snow/ice tones rendered dark and desaturated), scattered black wall speckles, an orange-tan patch right of center (dirt/sand? possibly the ore/duktape floor or a team-colored region), a small purple smudge lower-left, and a few light-white flecks (ice).

**4) Markers/dots/icons**
- One small **yellow/orange square dot** slightly above the center of the blob (likely the player/core position marker).
- Possibly a second faint yellow pixel at the blob's left edge.
- No unit dots, no enemy markers, no other icons.

**Verdict vs vanilla**
**Ours does NOT match vanilla.** Vanilla renders the entire 256×256 map texture scaled to fill the ~140px pane — a full square of snow-colored terrain with dark wall speckles, edge to edge, no black interior. Ours instead shows:

1. **Fog-of-war-like culling despite "no fog of war"** — only a small circular region around (presumably) the player/core is drawn, exactly what you'd see if tile-drawing is gated on a "seen/explored" or camera-radius check that shouldn't exist. That explains the circular blob shape and the black everywhere else.
2. **Wrong colors/exposure** — snow floors render as muted gray-purple instead of bright white-blue, suggesting the map texture is being drawn without proper floor-color lookup or with a darkened/uncached texture pass.
3. The blob's off-center placement (right of pane center) suggests the visible region is being computed relative to the camera/core world position rather than mapping the full map uniformly.

Fix direction: remove the visibility/region gate in the minimap renderer and blit the whole `world.tiles` floor texture once at start, like vanilla's `MinimapRenderer` does.
