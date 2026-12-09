# cmp-gz-terrain — GZ TERRAIN diff: vanilla snow map vs ours GZ zoomout
Images: W12-A7-ref1.jpg + W12-D1b-10-gz-zoomout.png

**COMPARABILITY NOTE:** The two screenshots show **different UI states and different zoom levels** — vanilla is zoomed-out mid-game (wave 10, full base) while ours is a zoomed-in round start. A 1:1 comparison is impossible, but terrain style can still be compared.

## Differences (terrain rendering)

1. **Snow ground texture (entire ground)** — Vanilla snow is very pale icy blue (~#DCE3F2) rendered as a **visible per-tile grid**: every tile has diagonal hatched/striated edges giving a crisp checkerboard-of-ice look. Ours is a slightly flatter gray-blue (~#D6DCE6) with **no per-tile grid**; instead it uses large scattered white dash/comma-shaped speckles, softer and more diffuse.

2. **Purple "striped" snow variant** — Vanilla shows lavender patches (~#B6AFDF) blending smoothly into snow with the same tile grid texture (upper-middle and center). Ours shows purple diagonal-striped tiles only in the top-right corner (~#9B9BD2), a harder-edged, more saturated block with clear stripe bands.

3. **Copper ore rendering** — Vanilla ore = small uniform orange blocks (~#C97A3A) laid out in a strict tile grid, reading as "filled tiles." Ours = large irregular brown pebble/rock clusters (~#B07A45), organic scattered shapes several times larger, not grid-aligned.

4. **Dark rock walls / boulders** — Vanilla dark stone walls (~#38333E) have a faceted triangular/shingled texture with lighter top edges and read as contiguous wall masses. Ours uses **individual boulder sprites** (dark gray rocks ~#5A5860 with soft drop shadows) sitting on snow rather than tiled wall faces; e.g. the dark strip at top-left of ours is a column of discrete blocks, not a textured wall.

5. **Snow-covered rocks/boulders** — Vanilla white boulders are tiny (a few px) simple white lumps; ours are large rounded white rock mounds (~#E8EAF0) with prominent dark shading and drop shadows.

6. **Water/ice patches** — Vanilla has dark blue-purple liquid patches (~#4548A8) visible inside dark terrain (right side, bottom). Ours shows no water/ice tile at all in the visible area — cannot confirm rendering parity.

7. **Black void / fog border** — Vanilla map is surrounded by pure-black unexplored void with a soft jagged fog silhouette hugging the map edge. Ours has **no visible black border** (map fills the frame); the black void rendering cannot be verified.

8. **Trees** — Vanilla has dark spiky tree sprites on snow (center, ~#2E2A33). Ours shows no trees in the visible area.

9. **Overall edge treatment** — Vanilla terrain regions have crisp pixel-level tile boundaries; ours has slightly blurred/anti-aliased edges on rocks and ore (scaling artifacts, suggesting non-pixel-perfect rendering).

## Identical / very close

- Snow color palette hue direction (pale blue-white) is similar.
- Dark boulder color range roughly matches vanilla's dark stone.
- Copper ore hue (~orange-brown) matches.
- Both render purple-striped ground tiles (different implementation but same tile type exists).

Unverifiable due to state mismatch: fog-of-war edges, minimap terrain colors, HUD overlay differences (buildings/HUD excluded per instructions).
