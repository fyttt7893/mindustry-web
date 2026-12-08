# verify-techtree-d1d — TECHTREE spec-verify (D1d-10 wide + D1d-11 zoomed, POST-elbow-fix)
Images: W12-D1d-10-techtree-serpulo-wide.png + W12-D1d-11-techtree-serpulo-zoomed.png

# Audit Report — ResearchDialog vs vanilla v159.7

## Fact-by-fact

**1. Connection line shapes — MISMATCH (partial)**
- Node (638,430) → child (638,507): straight **vertical**, child directly below parent — legal.
- Node (638,507) → locked child (638,588): straight **vertical** — legal.
- Node (638,430) → far child (1224,507): **horizontal segment at y≈430 from x≈668→1224, then vertical drop** — correct horizontal-first elbow. ✔
- Node (1224,507) → (993,588): horizontal at y≈508 (1224→993), then vertical down to 588 — correct elbow. ✔
- Node (1224,507) → locked (1165,588): horizontal then short vertical — correct. ✔
- **Defect:** the root node at (508,347) connects via a **vertical segment first (x=508, y≈370→430), then joins the horizontal spine at y≈430**. That is vertical-then-horizontal from the parent, violating the "horizontal first, then vertical" rule. It should run horizontally at the parent's y (~347) then drop down.
- No diagonals, no S-curves, no rounded corners observed. ✔

**2. Stroke width & colors — MATCH (with one unverifiable)**
- Strokes measure ~4px. ✔
- Unlocked chain lines (638,430)→(1224,430), (638,430)→(638,507), y≈508 branch to (993,588) and (1224,507) are the accent **#ffd37f** (pale yellow). ✔
- Lines into locked children should be #454545. The drop into (1165,588) reads darker than the accent, but the drop into the locked node at (638,588) is only ~40px long and too faint against the dark background to measure confidently — **NOT-VISIBLE / inconclusive**. Layering (locked under unlocked) is NOT-VISIBLE — no crossings present.

**3. Node buttons / frames / lock icons — MATCH**
- Buttons measure ~56–60px square with ~32px icons inside. ✔
- Locked nodes at (57,507), (638,588), (1165,588) show lock glyphs; red frames on all three. Per the rule, red frames are legal only for *selectable-but-unaffordable* nodes. (638,588) and (1165,588) are plausible children of unlocked parents (selectable). (57,507) hangs off a line from far off-screen left — frame plausibly legal; no clear violation to report.
- No locked node shows a *grayed image + lock* with a wrong-colored frame. ✔

**4. Top bar — MATCH**
- 32px planet icon + "Serpulo" in accent yellow at top center. ✔

**5. Bottom row — MISMATCH (label)**
- Back button ≈205×62 px. ✔
- Second button ≈215×62 px but is labeled **"Core Database"**, not "Database" as in vanilla.

**6. Hover info panel — MATCH**
- Screenshot 2: dark pane with border, white ⓘ icon, node name "Mechanical Drill", requirement row with copper icon (~24px) + "Copper" + red "0 / 10", plus description text ("When placed on ore, outputs items at a slow pace indefinitely..."). Matches vanilla layout. ✔

**7. Scroll bars — MATCH**
- No scroll bars anywhere in the tree view. ✔

## Other defects
- **Background ghosting:** the main menu (MINDUSTRY logo, Play/Database/Editor/Mods/Settings/Quit list) is clearly readable through the dialog background. In vanilla the tech tree darkens the background much more aggressively; here it reads as a transparency/layering bug rather than intended backdrop.
- Hover panel is fine, but it fully occludes the mechanical-drill node while hovering — vanilla keeps the hovered node visible above the panel; minor.
- The left edge of the tree spine runs to x=0 with a locked node half-cut by the viewport — likely just pan position, not a defect.

## Numbered MISMATCH list (defects)
1. **Fact 1 violation:** root node (508,347) connects vertical-first (vertical from parent, then horizontal along y≈430) instead of horizontal-then-vertical elbow.
2. **Fact 5 violation:** bottom-right button is labeled **"Core Database"** instead of "Database".
3. **Rendering defect:** main-menu UI (logo + menu items) ghosts through the dialog background; the darkening/blur layer is missing or too weak compared to vanilla.
