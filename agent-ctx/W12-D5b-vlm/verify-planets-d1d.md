# verify-planets-d1d — PLANET VIEW spec-verify (D1d-12 serpulo GZ-selected + D1c-11 erekir initial)
Images: W12-D1d-12-gz-selected.png + W12-D1c-11-planet-erekir-initial.png

# Audit — PlanetDialog screenshot (image 2 is in-game, not planet dialog)

**Fact 1 — Lit 3D sphere with day/night terminator: MISMATCH.** The planet reads as a flat 2D disc with noisy mottled texture. There is no visible directional lighting gradient or day/night terminator — brightness is roughly uniform across the disc (≈340px diameter, centered ~640,355).

**Fact 2 — Atmosphere rim: MISMATCH.** There IS a purple rim, but it glows far into space — a soft halo extending ~60–100px beyond the limb (from ~x=460 to ~x=830). Vanilla rim hugs the limb subtly. The halo color also reads bright violet rather than the deep blue-purple #3c1b8f.

**Fact 3 — Hex grid over whole surface: MISMATCH.** Only ONE hex outline is visible — the thick amber selection hexagon (~70px wide at center). Zero grid lines on the rest of the surface. Vanilla shows a subtle #ffd37f hex grid across the entire visible sphere.

**Fact 4 — Sector icons projected on surface: MISMATCH.** Only one small white glyph (~695,325) near the selection. No scattered lock icons. On a first-run Serpulo, nearly every sector should show a lock icon (~16 world units) — none are present.

**Fact 5 — "Select a sector" label top-center: MISMATCH.** Top-center is empty; no text of any kind between x≈500–780, y≈20–80.

**Fact 6 — Planet switch + Difficulty buttons: MATCH.** Top-left shows "Serpulo" (~205x40, selected with accent border), "Erekir" (~205x40), and "Difficulty" (~208x40) — sizes and content match.

**Fact 7 — Bottom bar: MATCH (mostly).** Back button bottom-left (~10,660, 200x55), Tech Tree bottom-right (~1075,660, 200x55), center panel with "Ground Zero" in accent gold, "Threat: Low", and a Launch button with play icon. Matches spec layout. (Minor: Back shows an odd circular "N" overlay at its left edge — cosmetic defect.)

**Fact 8 — Purple-tinted cloud layer: MATCH (weak).** Faint lighter purple blotches across the surface are consistent with a subtle cloud layer; can't fully confirm, but nothing contradicts it. Calling MATCH / borderline NOT-VISIBLE.

**Fact 9 — Clean space background: MISMATCH.** Two thin stray diagonal lines cross the full background: one running from (~0,180) through (~460,295), another from (~825,420) to (~1280,590). These are artifacts (possibly orbit-line rendering without clipping). Also the atmosphere glow bleeds ~100px off-planet (already flagged in Fact 2).

**Second screenshot (in-game, Ground Zero launch):** Major defect — a large solid-black void with a soft diagonal edge covers the entire left ~45% of the screen (~0–620px wide, full height). Looks like unrendered/unfogged map region or a broken sector mesh — this is not vanilla fog behavior. Minimap and HUD otherwise fine.

---

## DEFECT LIST (mismatched facts)
1. **Fact 1:** Planet is flat/2D-looking; no day/night terminator, no lighting.
2. **Fact 2:** Atmosphere rim glow bleeds ~60–100px into space instead of hugging the limb; hue too bright violet vs #3c1b8f.
3. **Fact 3:** Hex sector grid missing — only the selection hexagon renders.
4. **Fact 4:** Sector lock icons missing from locked sectors.
5. **Fact 5:** "Select a sector" top-center label missing.
6. **Fact 9:** Two full-screen stray diagonal lines in the space background (artifact).
7. **Other:** Stray "N" circular overlay on the Back button.
8. **Other (in-game):** Black void region covering ~45% of the play field after launching Ground Zero — broken sector rendering/fog.
