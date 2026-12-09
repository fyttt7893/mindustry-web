# read-d1d-minimap — OUR GZ minimap 3x (crop of D1d-13) — full-map check
Images: W12-D5b-vlm/crops/d1d13-minimap-3x.png

1) **Frame:** dark gray border (~#4a4d55, roughly 3–4px at this zoom → ~1–1.5px at native), all four sides, drawn over a light bluish-white outer strip (the game UI background / snow, visible top-left with snow speckle pattern). Pane background is pure black. Total visible pane ≈ 445×435 px in this crop → ~150×145 px native (~140px square minimap + border). Frame edges partially cut off at right/bottom of the crop.

2) **Interior:** ~75–80% pure BLACK, only ~20–25% terrain-colored. That's inverted from vanilla.

3) **Terrain rendered:** a single roughly **circular/round blob** (~230px diameter at zoom → ~75px native, about half the map width), centered around **~65% across, ~55% down** the minimap — center-right of the pane, not filling the frame. Blob is purple-gray (dusky snow/stone mix) with darker purple patches and an orange-ish smear in its middle-right, edged by white/ice pixels and small black wall speckles. This looks like terrain rendered at wrong scale/offset — only a small region of the map texture drawn instead of all 256×256.

4) **Markers:** one small yellow/gold square dot upper-middle of the blob (likely player/core marker), one tiny yellow dot on the blob's left edge, plus the orange smear (could be a rendered zone or artifact, e.g. scorch/lava-tinted floor or a misplaced unit).

**Verdict:** Does NOT match vanilla. Vanilla renders the full 256×256 map as a full square of snow-white terrain with dark wall speckles filling the entire ~140px frame. Ours culls/clips everything except a round-ish region — consistent with a bug like: rendering only tiles near the camera/core with a radial mask, wrong source-rect in the texture draw, or treating unmapped area as black (fog-of-war-like behavior that vanilla doesn't have). Fix: draw the whole map texture scaled to the minimap rect, no radial/viewport culling, and no black fill for "unexplored" tiles.
