# cmp-gz-terrain-d1d — GZ TERRAIN diff: vanilla snow map vs ours initial cam (D1d-13, post-batch-4 incl. water anim)
Images: W12-A7-ref1.jpg + W12-D1d-13-gz-initial-cam.png

Different content/state: vanilla is zoomed-out mid-game (wave 10) vs port is zoomed-in round-start. Terrain-only comparison:

**Differences**

1. **Snow/ice tile texture** — Vanilla snow floor has a faint diagonal checker/grid micro-pattern per tile (subtle light/dark dither, lavender-white tint ~#DDE0F2); port snow is flat near-white (~#E8ECF0) with sparse white dash/glyph speckles, no per-tile grid pattern.

2. **Dark wall/rock rendering** — Vanilla dark basalt walls appear as contiguous textured masses (multi-tile connected blobs with stepped tile-aligned edges and orange ore specks embedded); port renders walls as discrete rounded boulder/rock sprites (~dark grey #3A3D42 rounded blobs with highlight edges) scattered on the snow, not connected masses.

3. **Ice/mountain wall tiles** — Vanilla has blue-grey ice wall bands with visible per-tile triangular shading forming continuous ridges; port shows ice wall tiles as individual square tiles (~#B8C4D4) with per-tile "C"/gear-like glyph decorations, clearly tile-discrete with hard square edges.

4. **Ore rendering** — Vanilla ore (copper) is tile-aligned small orange/tan blocks clustered in grid patterns on floors and walls; port ore is large organic irregular dark-grey/purple speckled clusters (~#7A7490) placed off-grid, much bigger footprint per deposit.

5. **Floor-type edge blending** — Vanilla edges between snow, dark stone, and ice are dithered/soft per-tile transitions with intermediate tint tiles; port has hard straight/stepped boundaries with a gradient fade directly into black void (large smooth dark gradient at the left/void boundary), no dithered blend tiles.

6. **Black void/fog border** — Vanilla void is pure black with a short per-tile darkening ramp at map edge; port has a wide smooth radial gradient shadow (~150–300px) fading from playable area into black.

7. **Trees** — Vanilla shows small white spruce/pine tree sprites on snow; port shows no trees in the visible area (only white snow mound/boulder sprites ~#D8DCE2, which vanilla lacks as standalone items).

8. **Shadow casters** — Vanilla has small drop shadows under walls/trees (soft dark offset); port has subtle shadows only under boulders/ice tiles, generally softer/larger.

**Identical / very close**
- Overall palette family (white snow, dark grey rock, blue-grey ice, black void) matches.
- Tile grid alignment of floor is roughly the same scale.
- Snow mound/snow-rock sprite style similar in shape language.
- Black background void color identical (pure #000).
