# verify-techtree-d1e — TECHTREE spec-verify (D1e-08 wide + D1e-09 zoomed, post-F3/elbow)
Images: W12-D1e-08-techtree-serpulo-wide.png + W12-D1e-09-techtree-serpulo-zoomed.png

## Audit

**Fact 1 — Elbow lines (horizontal-first from parent):** Mostly correct, but one clear violation. Trace descriptions:
- Root "ground zero core" node at ≈(307,248) (image 2): the line **drops VERTICALLY first** at x≈307 from the root's bottom edge down to y≈325, then runs horizontally right to the Core Shard node at ≈(438,330). This is vertical-first, not horizontal-first at the parent's y. The parent's y is ≈248; the horizontal segment runs at y≈325 — the child's row, not the parent's. **MISMATCH** (this is not a 45° hop; |dy|≈77 ≫ |dx|≈0).
- Core Shard ≈(438,330) → locked node below at ≈(438,488): pure vertical segment at x≈438 — fine (straight vertical elbow).
- Core Shard → Copper node ≈(1024,407): long HORIZONTAL segment at y≈325 from x≈456 to x≈1024, then vertical drop into the copper node. Correct elbow (horizontal at parent's y first).
- Copper ≈(1024,407) → water ≈(793,487): horizontal at y≈407 leftward to x≈793, then vertical down. Correct. Copper → rightmost node ≈(1252,492): horizontal at y≈407 then vertical down — correct. Its child ≈(1152,565) connects with vertical up to y≈510 then horizontal — correct elbow.
No S-curves or long diagonals observed. Only the root line violates orientation.

**Fact 2 — Stroke/colors/z-order:** Stroke ≈4px on all connectors. Gold (#ffd37f-ish) lines from unlocked parents; dark gray (~#454545) lines into locked children (e.g., into lock nodes at (438,488), (963,487)). Gray line to the leftmost lock node at (57,488) runs under the gold horizontal line where they coexist. **MATCH.**

**Fact 3 — Node buttons/icons:** Buttons ≈58–62px square (e.g., 420–462 x-range ≈ 60px... measured (438±30)); icons ≈32px. Red frames on locked nodes at (438,488), (963,487), (1152,565), (57,488); lighter/outline frames on unlocked nodes. Lock glyph + gray-tinted icon on locked nodes. **MATCH.**

**Fact 4 — Top bar:** Planet icon (≈32px) + "Serpulo" in accent gold inside a bordered chip at top-center (≈(640,34)). **MATCH.**

**Fact 5 — Bottom buttons:** "Back" button ≈210×64 with left arrow, "Core Database" button ≈210×64. **MISMATCH on label:** reads "Core Database", not "Database". (Dimensions match.)

**Fact 6 — Hover info panel:** No hover shown in these screenshots. **NOT-VISIBLE.**

**Fact 7 — No scroll bars:** No scrollbars visible in the tree area in either image. **MATCH.**

**Fact 8 — Backdrop:** Dark space backdrop with faint planet; dialog appears to be fullDialog. **BUT** readable main-menu remnants bleed through: "Tech Tree" button text bottom-right (≈(1190,690)), "Difficulty" panel top-left is dimmed but legible, and a ghost "Ground Zero" text + underline overlaps the locked node at ≈(640,615–630) and nearly collides with the Back button. **MISMATCH (ghosting) / defect.**

**Other defects:** "Ground Zero" sector-name text renders at high transparency overlapping a node (ghosting/z-order bug); in image 1 it also collides with the bottom button row area. Also the faint hexagonal planet grid is noticeable but acceptable.

## MISMATCH defects
1. **Fact 1 violated at the root:** line from ground-zero core (307,248) → Core Shard (438,330) drops VERTICALLY first instead of leaving horizontally at the parent's y.
2. **Fact 5:** bottom-right button is labeled "Core Database" instead of vanilla's exact "Database".
3. **Fact 8 (partial):** readable main-menu remnants bleed through the dialog — "Tech Tree" bottom-right and ghosted "Ground Zero" sector text overlapping nodes/buttons (transparency/z-order bug).
