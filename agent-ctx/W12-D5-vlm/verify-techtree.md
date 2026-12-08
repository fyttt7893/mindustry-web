# verify-techtree — TECHTREE spec-verify (D1-05b zoomed + D1-06a wide)
Images: W12-D1-05b-techtree-serpulo-zoomed.png + W12-D1-06a-techtree-wide.png

## Audit — Image 1 (zoomed Serpulo tech tree) & Image 2 (planet selection screen)

**Important note first:** Image 2 is not a zoomed-out tech tree at all — it is the "Select Starting Campaign" planet-picking screen. Many facts are therefore NOT-VISIBLE in image 2.

**Fact 1 — Elbow-shaped lines:** MISMATCH. In image 1, lines leaving "Core: Shard" run horizontally right, then turn down vertically (elbow, OK), but on the far right a line drops from the y≈467 horizontal trunk toward the copper node at (1224,548) and continues diagonally past it toward the right edge (x≈1224–1280, sloped segment). Also there is a large faint curved/diagonal line sweeping from upper-left (~170,70) down through (~600,300) to (~640,430) — a long diagonal/curve, not an elbow. **MISMATCH.**

**Fact 2 — Line stroke ~4px, colors #ffd37f unlocked / #454545 locked, locked under unlocked:** Lines are ~3–4px. Unlocked lines to the right of Core: Shard are orange-yellow (~#ffd37f) — MATCH. However, LOCKED node connections are drawn in RED (~#e05a4a), e.g. the vertical stub from (508,390) node down to the red lock node at (60,548) is gray, but the locked nodes themselves have red border outlines and their connecting stubs near locked nodes appear red-tinted; vanilla uses dark gray #454545 for locked lines, never red. **MISMATCH (locked node/line color is red instead of #454545 gray).**

**Fact 3 — Node buttons ~60px with ~32px icons; locked nodes show lock icon and gray out; unlocked node has lighter "over" frame:** Node buttons measured ~55×55 (e.g. Core: Shard at 610–668). Locked nodes show lock glyphs — MATCH — but locked nodes are outlined in RED with red lock icons rather than grayed-out/dark gray. Hovered Core: Shard shows a white/light border "over" frame — MATCH. **PARTIAL MISMATCH (locked color red, not gray).**

**Fact 4 — Top bar: planet root icon (32) + planet name in accent color:** MATCH — "Serpulo" in yellow accent with a ~32px icon at (492–530, 14–54).

**Fact 5 — Bottom-right "Database" button ~210x64:** MISMATCH. Bottom-right shows only a faint disabled "Tech Tree" button (~1080–1280, ~64px tall). The active button is "Core Database" centered at bottom (~648–852 x, ~725–787 y, ≈204×62 — size matches but wrong position; labeled "Core Database" not "Database"). **MISMATCH (position/label).**

**Fact 6 — Hover info panel with item requirement rows (icon 24 + name + "x / y"):** The hover panel exists (bg pane, "Core: Shard / Researched", description text) — but there are NO item requirement rows ("x / y" amounts); panel shows only an "i" info icon. Amount rows NOT-VISIBLE/MISMATCH (may be correct for a fully researched node, but nothing to confirm the row format). **NOT-VISIBLE.**

**Fact 7 — Zoom/pan fills dialog, no scroll bars:** MATCH — no scroll bars visible; view fills the 1280×798 canvas.

**Image 2:** Not the tech tree; shows planet selection with "Serpulo"/"Erekir" cards, OK/Back buttons, faint "Tech Tree" bottom-right. Also contains rendering defects: ghost/duplicated text "Serpulo/Erekir" top-left, garbled subtitle text. Out of scope for the 7 facts → NOT-VISIBLE for all, but its presence indicates the port opened the wrong screen for "zoomed-out view."

## Defects (numbered MISMATCH list)

1. **Fact 1:** Non-elbow lines — long curved/diagonal line from upper-left (~170,70) to (~640,430), and diagonal segment at right edge near the copper node (~1224–1280, 548→470).
2. **Fact 2:** Locked lines/nodes colored red instead of dark gray #454545 (red outlines around all locked nodes; red lock icons).
3. **Fact 3:** Locked nodes are red-highlighted rather than grayed out.
4. **Fact 5:** Bottom-right button is a disabled "Tech Tree" instead of "Database" ~210×64; the "Core Database" button is bottom-center.
5. **Fact 6:** Hover panel shows no item requirement rows (icon 24 + name + "x / y") — only an info icon and description.
6. **Bonus (image 2):** Zoomed-out view shows the campaign planet-selection screen with text ghosting/garbling artifacts instead of the zoomed-out tech tree.
