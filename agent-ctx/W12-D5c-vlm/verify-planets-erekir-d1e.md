# verify-planets-erekir-d1e — PLANET EREKIR spec-verify (D1e-11 + 11b dragged, post-A6e)
Images: W12-D1e-11-planet-erekir.png + W12-D1e-11b-planet-erekir-dragged.png

## Fact-by-fact audit

**1. Lit 3D sphere with day/night terminator; Erekir tidally locked (one face lit) — MISMATCH.**
The planet renders as a sphere, but in IMAGE 1 the entire visible disk is in darkness (dark charcoal, ~#101014) with only a thin bright crescent rim along the top/left limb (roughly from 340,180 to 780,220). There is no lit daytime hemisphere at all — a tidally-locked planet viewed from the sector-selection camera should show one face fully lit with a terminator crossing the disk. This reads as the sun being directly behind the planet (eclipse-like), not a lit face with a terminator. In IMAGE 2 the surface is still nearly all dark. No day/night terminator across the visible disk.

**2. Atmosphere rim ORANGE #f07218, subtle, hugging limb — MISMATCH.**
There is a rim, but it is not subtle and not uniformly orange: it's a very bright, thick (~40–50 px) glow, orange at the top-left (≈355,180) but shifting to rainbow/green/teal hues on the right limb (≈800,240 down to ≈760,500). The multi-colored, over-bright halo looks like an unclamped additive shader artifact, not the subtle single-color #f07218 limb.

**3. Hex-grid of thin sector outlines (#ffd37f) over whole visible surface — MISMATCH.**
In IMAGE 1 essentially no grid is visible (only one faint arc at ~460,255–485,310 on the left limb). In IMAGE 2 after dragging, hex outlines appear only on a partial patch of the lower-right hemisphere (roughly 620–830 x, 270–520 y), fading out elsewhere. Grid does not cover the whole visible surface and is largely invisible pre-drag.

**4. Terrain: dark charcoal/red-orange craggy, no clouds, no purple — PARTIAL MISMATCH.**
Terrain is dark charcoal (OK), no clouds visible (OK). However the background behind/below the planet has a large purple nebula cloud (roughly 250–700 x, 380–720 y) and the limb shows green/teal/purple tinting — purple is visible in the scene. Also no red-orange craggy texture detail can be discerned on the (unlit) surface.

**5. Starting sector visible, lock icons, enemy sectors red — MISMATCH / NOT-VISIBLE.**
No sector markers, lock icons, or red enemy sectors are visible in either image. Only one small white diamond-ish marker at ~(455–485, 270–330) in IMAGE 2 and a white arrow marker at ~(785,240) / (783,236). No locked-sector lock icons, no red crux sectors, no selected-sector highlight.

**6. Top-left planet switch buttons + Difficulty; top-center "Select a sector" — MISMATCH (partial).**
Top-left is correct: "Serpulo" and "Erekir" (Erekir selected, orange outline) buttons at y≈28/68, Difficulty at y≈124. However there is NO "Select a sector" label anywhere along the top-center of the canvas (top-center is occupied by the yellow sun at 465–755 x).

**7. Bottom bar: Back bottom-left, Tech Tree bottom-right, selected-sector panel — MISMATCH (partial).**
Back button bottom-left (~8–205, 663–712) and Tech Tree bottom-right (~1076–1266, 663–712) are correct, but there is no selected-sector panel anywhere (expected since no sector is selected/displayed).

**8. Drag rotation smoothness (IMG 2 vs IMG 1) — MISMATCH.**
The rotation itself appears to have happened (planet repositioned, grid patch now visible), but there are artifacts: (a) the hex grid appears only on a patch, suggesting the grid/sphere alignment is broken or grid faces away-hidden incorrectly; (b) a floating white polygon outline detached near the left limb (~455–490, 265–335) that doesn't sit on the sphere surface — looks like a misaligned/separated sector outline; (c) the doubled-looking rainbow rim with color banding (green/teal band inside an orange band, right side) — consistent with a doubled rim / additive blending artifact; (d) the terminator/lighting did not follow plausibly (still fully dark face).

## Defect list (MISMATCH facts)

1. **Fact 1** — No lit day-side hemisphere or terminator; planet appears fully dark (eclipse-like), inconsistent with tidal locking.
2. **Fact 2** — Atmosphere rim not subtle-orange #f07218: over-bright thick halo with rainbow green/teal color banding.
3. **Fact 3** — Hex sector grid missing pre-drag and only covers a partial patch after drag; not whole-surface.
4. **Fact 4** — Purple nebula/cloud visible in scene; no red-orange craggy terrain detail.
5. **Fact 5** — No starting-sector markers, lock icons, or red enemy sectors.
6. **Fact 6** — "Select a sector" top-center label missing.
7. **Fact 7** — Selected-sector panel missing (Back/Tech Tree OK).
8. **Fact 8** — Drag artifacts: detached floating sector outline at left limb, partial/patchy grid, doubled rainbow rim banding.

**Other defects noted:** the background sun overlaps the top UI area and may be intercepting the "Select a sector" label region; the rim glow also exhibits visible color quantization (rainbow bands) suggesting a shader using view-angle hue rather than the fixed atmospheric color.
