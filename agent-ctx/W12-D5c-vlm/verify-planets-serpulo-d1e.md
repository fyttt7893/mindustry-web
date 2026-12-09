# verify-planets-serpulo-d1e — PLANET SERPULO spec-verify (D1e-10, post-A6e attackSectors)
Images: W12-D1e-10-planet-serpulo.png + W12-A6e-09-attack-sector-176.png

# Fact-by-Fact Audit

**Fact 1 — Lit 3D sphere with day/night terminator:** MISMATCH (partially). The planet reads as roughly spherical with blobby terrain texture, but the lighting is wrong. The bright limb is on the **right/bottom-right**, dark on the left — okay directionally — but the terminator isn't a smooth directional gradient: the left half is a flat dim purple, the bright crescent is a hard magenta rim on the lower-right rather than sunlit terrain. It reads more like an emissive rim glow than sun lighting. Judge: MISMATCH (lighting model wrong; reads rim-glow, not directional day/night shading).

**Fact 2 — Atmosphere rim #3c1b8f, subtle, ≤30% radius:** MISMATCH. The glow is **bright violet/magenta (#8b5cf6-ish)**, not deep blue-purple #3c1b8f, and it's far from subtle — it extends roughly 60–90 px beyond the ~210 px-radius limb (~30–40% of radius) with a strong bloom, plus a large diffuse purple haze bleeding ~200+ px into space (see also Fact 9). Color and magnitude both wrong.

**Fact 3 — Hex grid across whole visible surface:** PARTIAL MISMATCH. Hex outlines are visible only in a **patch on the left limb** (~x 460–620, faint white/violet, not accent #ffd37f) — the central and right surface (including around the selected sector) shows **no grid**. Grid should be accent-colored and cover the whole sphere.

**Fact 4 — Sector blips: lock icons, red enemy bases (IMAGE 2):** MISMATCH.
- A "🔒 Locked" label with lock icon appears at (~450, 305) — it floats **off-limb / half outside the sphere edge** in screen space rather than projecting onto the surface, and reads as a text label rather than an on-surface blip.
- IMAGE 2 (sector 176, "Threat: High / Enemy Base"): the sector marker at (~610, 285) is a **small white/grey patch with NO red/crux coloring whatsoever**. Enemy base does not read as hostile at all. MISMATCH.

**Fact 5 — "Select a sector" top-center:** MISMATCH. There is **no top-center label** in either image. (The bottom panel shows sector names instead, but the required prompt text is absent.)

**Fact 6 — Planet switch buttons + Difficulty:** MATCH. Top-left has "Serpulo" (~200×40, selected, purple accent border) and "Erekir" (~200×40), plus "Difficulty" button (~205×40) below. Matches size/layout.

**Fact 7 — Bottom bar:** MATCH. "Back" bottom-left (~195×45), "Tech Tree" bottom-right (~215×45), center panel with accent sector name ("Ground Zero" / "176 ✏" in accent #ffd37f with accent underline), "Threat: Low/High", and a "Launch" button (IMAGE 1) / "Enemy Base" red text (IMAGE 2). Matches spec layout.

**Fact 8 — Serpulo purple-tinted cloud layer:** MATCH. Mottled lighter purple-grey patches over the darker base terrain are visible (e.g. upper-right of the sphere), consistent with a purple cloud layer.

**Fact 9 — Clean space background:** MISMATCH. Two defects:
- A **full-screen thin diagonal line** runs from left edge (~y 270) through the planet to the right edge (~y 470) in IMAGE 1; another diagonal line crosses IMAGE 2 (top-right to bottom-left). These look like a mis-rendered orbit/sector-connection line drawn in screen space.
- **Glow bleeding far off-planet**: large diffuse purple haze extends ~200–300 px beyond the limb, especially below-left.

---

## Defect list (MISMATCHes)

1. **Lighting/terminator wrong** (Fact 1): bright lower-right crescent reads as emissive rim glow, not directional sun shading; no smooth day/night gradient across the sphere.
2. **Atmosphere wrong color and far too large/bright** (Fact 2): bright violet/magenta instead of #3c1b8f; glow extends ~30–40%+ of radius plus a huge haze far into space.
3. **Hex grid incomplete and wrong color** (Fact 3): faint whitish grid only on the left limb patch; missing over most of the surface; not accent #ffd37f.
4. **Lock blip not surface-projected** (Fact 4): "Locked" label floats near/off the limb in screen space instead of projecting onto the sphere.
5. **Enemy sector not red/hostile** (Fact 4): sector 176's marker is white/grey, no crux-red emissive patch.
6. **Missing "Select a sector" top-center label** (Fact 5).
7. **Stray diagonal lines across the full screen** (Fact 9) in both images.
8. **Atmosphere glow bleeds ~200–300 px off-planet** (Fact 9).

**Other defects:** the planet silhouette is slightly lumpy (non-circular limb, esp. bottom-left), and the launch-cursor ship icon (~710, 322) floats detached outside the selection hex.
