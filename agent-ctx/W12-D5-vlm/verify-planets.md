# verify-planets — PLANET VIEW spec-verify (D1c-07 serpulo + D1c-11 erekir)
Images: W12-D1c-07-planet-serpulo-initial.png + W12-D1c-11-planet-erekir-initial.png

## Audit Report

**Fact 1 — 3D sphere with lighting + atmosphere rim (Serpulo #3c1b8f)**
The planet appears as a textured sphere with a faint terminator (lighter top-left region, darker lower-right). However, the atmosphere rim reads as a **bright, saturated purple glow (~#8b3cff range, very luminous)**, not the subtle deep blue-purple #3c1b8f. The rim is far too bright and halo-like. Verdict: **MISMATCH** (rim color/intensity wrong; terminator present).

**Fact 2 — Hex-grid outlines, ACCENT #ffd37f, selected sector ring**
Only **one** hexagon outline is visible — the selected sector (Ground Zero) at planet center (~640,358, ~65px wide) with a bright accent ring. **No other hex grid lines exist anywhere on the surface.** There is also a stray thin white diagonal line crossing the whole screen (from ~(0,270) to ~(1160,480)) which looks like an artifact, not grid geometry. Verdict: **MISMATCH** (sector grid outlines missing; stray line artifact).

**Fact 3 — Sector icons/blips (~16 world units), content icon on unlocked, lock on locked**
Only the selected sector shows an icon (small blip inside the hex, plus a white arrow/marker to its upper-right ~(695,325) whose meaning is unclear). **No other sector blips, content icons, or locks** are visible on the surface. Verdict: **MISMATCH** (missing sector blips / icons / locks).

**Fact 4 — UI layout**
- Top-left planet-switch buttons: "Serpulo" (highlighted, ~205x40) and "Erekir" (~205x40) — MATCH. An extra "Difficulty" button is present (not in the spec but plausible from vanilla; not counted as defect).
- Bottom bar: Back button (~200x40, bottom-left) ✓; Tech Tree button (bottom-right) ✓; selected-sector info panel shows "Ground Zero" in accent, "Threat: Low", and Launch button ✓.
- **Missing: top-center "Select a sector" outlined label.** Verdict: **MISMATCH** (missing top-center label). Rest matches.

**Fact 5 — Dark space background, no artifacts**
Dark starfield background, mostly fine. Two defects: the **long white diagonal line artifact** crossing the screen, and a **large purple nebula-like smudge** around/below the planet (bottom-left quadrant ~ (300–500, 480–620)) that looks like an atmosphere glow bleeding far off-planet rather than a skybox element. Verdict: **MISMATCH** (artifacts).

**Fact 6 — Planet centered, reasonable size**
Planet centered at ~(640, 360), diameter ~330px on a 1280px canvas — reasonable, neither tiny nor screen-filling. Verdict: **MATCH**.

**Fact 7 — Serpulo faint cloud layer**
Faint lighter patches on the surface could be clouds, but they are indistinguishable from terrain texture; no distinct cloud layer motion/appearance is discernible. Verdict: **NOT-VISIBLE** (cannot confirm cloud layer exists; ambiguous).

*(Second screenshot is gameplay, not PlanetDialog — out of scope for facts 1–7; noted the minimap and core-shard HUD render fine.)*

---

## Defects (MISMATCH facts)

1. **Fact 1**: Serpulo atmosphere rim is a bright saturated purple glow instead of subtle deep blue-purple #3c1b8f; overly luminous halo effect.
2. **Fact 2**: Hex-grid sector outlines missing — only the selected sector's hexagon/ring is drawn; no surface grid.
3. **Fact 3**: No other sector blips/icons on the surface — no content icons on unlocked sectors, no locks on locked sectors (unclear white marker arrow also unexplained).
4. **Fact 4**: Top-center "Select a sector" outlined label is missing.
5. **Fact 5**: Background artifacts — stray full-screen white diagonal line, and purple glow smudge bleeding far beyond the planet into the lower-left background.
