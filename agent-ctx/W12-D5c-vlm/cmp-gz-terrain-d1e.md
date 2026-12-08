# cmp-gz-terrain-d1e — GZ TERRAIN diff: vanilla snow map vs ours initial cam (D1e-12, newest)
Images: W12-A7-ref1.jpg + W12-D1e-12-gz-initial-cam.png

**Note:** Different UI states/locations (vanilla: zoomed-out base view wave 10; port: round-start near core). Terrain-only comparison below.

## Differences (by importance)

1. **Wall rendering (major)** — Vanilla (e.g., dark basalt masses right side ~x=900, center ~x=700): walls form large contiguous textured blocks with edge blending into surrounding floor. Port (dark rock mass top ~x=600–780, center-left ~x=560–760): walls render as discrete rounded boulders/pebble sprites scattered in clusters, no contiguous mass or blended tile edges.

2. **Ore rendering** — Vanilla (copper ore patches ~x=330–520 bottom, ~x=790–860 right): tile-aligned, grid-snapped ore markings forming blocky patches. Port (dark ore cluster center ~x=800–960, y=200–570): organic amorphous blob clusters of small rock sprites, not tile-aligned.

3. **Floor texture detail** — Vanilla snow/ice floor (center, ~x=500–850): subtle per-tile dither/checker pattern, lavender-tinted ice (#b8b0e0-ish) alternating with pale snow (#e8e8f0). Port snow floor (right half): flatter, near-uniform pale bluish-white (#dce4ec) with faint speckle marks only; no per-tile dither, less purple tint.

4. **Void/fog border** — Vanilla: black void forms organic blob shapes hugging terrain contours with hard-ish edges and slight light rim on terrain edge. Port: very wide soft black gradient (left ~40% of screen, x=0–650) fading gradually into terrain — much wider, smoother transition.

5. **Floor-to-wall edge blending** — Vanilla: snow floor transitions into dark walls through a soft gradient/blended rim. Port: hard tile-edge staircase boundary between snow floor and wall tiles (top-left, ~x=560–780), no blend layer.

6. **Shadows under props** — Vanilla: visible soft dark shadows under walls/buildings. Port: boulders/ore have minimal or no drop shadows beneath them.

7. **Snow prop style** — Vanilla: mostly bare floor with occasional small white bumps/dots. Port: large white snow-mound sprites (~x=760,y=195 and ~x=890,y=545) with soft shading — bigger, rounder props than anything in vanilla view.

8. **Trees** — Neither screenshot clearly shows snow-pines; cannot compare.

## Identical / very close
- Snow floor base hue (pale bluish-white) similar in both.
- Dark rock color (near-black charcoal, ~#1a1a1a–#2a2a2a) similar.
- Tile grid size/scale appears comparable (~8px tiles at zoom).
