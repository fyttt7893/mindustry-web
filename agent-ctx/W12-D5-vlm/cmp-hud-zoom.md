# cmp-hud-zoom — GZ HUD closeup: vanilla vs ours 3x crop
Images: W12-A7-ref1.jpg + W12-D1b-19-gz-hud-topleft-crop.png

**COMPARABILITY NOTE (must state first):** The two images show *different UI content*. IMAGE 1's top-left pane is the **wave/launch status** ("Wave 10 / Unable to LAUNCH / 7 Enemies Remaining / Wave in 3:56"). IMAGE 2's crop shows a completely different element — an **objective/mission toast** ("Obtain: 0/15 Copper") with a red diamond hex icon. There is no wave-status pane, no play/skip button, and no "Wave N" text visible in IMAGE 2, so a line-by-line comparison of the wave pane is **not possible** from these images. All differences below are between the elements that ARE visible.

1. **Element type/content mismatch (top-left HUD):** IMAGE 1 = multi-line wave/launch status box; IMAGE 2 = objective toast with resource counter. Entirely different widget — layout-breaking in the sense that the port is displaying a different HUD element at this screen location (or at a different state/time).

2. **Hex/diamond icon (IMAGE 2, left):** A large (~150px) diamond outline in bright red (~#e83c3c) with thick stroke, containing a gray/orange enemy-unit sprite. IMAGE 1 has **no such icon** anywhere in its top-left pane. No equivalent exists to compare shape/color against.

3. **Toast background (IMAGE 2):** Dark gray translucent panel (~#33343a) with a lighter gray outline (~#55565c) and a **notched/cut corner at bottom-right** (chamfered octagon style). IMAGE 1's top-left box is a plain dark translucent rectangle with a thin light border and square corners; no chamfer.

4. **Text string mismatch:** IMAGE 1 text: "Wave 10" (white/yellow), "Unable to LAUNCH." (red, with "LAUNCH" in yellow outline style), "7 Enemies Remaining", "Wave in 3:56" — all small white text. IMAGE 2 text: "Obtain: 0 /15" — "Obtain" in **orange/tan** (~#d8a04a) with what appears to be a copper-item icon overlapping the "O", ": 0" in white, "/15" in larger bold white with dark outline; second line "Copper" in gray (~#a0a0a8). Completely different strings.

5. **Font size/weight (IMAGE 2):** "/15" is noticeably larger and bolder with a strong dark outline/shadow than any text in IMAGE 1, whose text is uniformly small with a soft drop shadow.

6. **Icon-in-text (IMAGE 2):** A small copper-ore item icon (~30px) is embedded at the start of the word "Obtain", overlapping the first letter. IMAGE 1 has no inline item icons.

7. **Icon sizes generally:** IMAGE 2's unit sprite inside the diamond is ~3x zoom scale, pixelated; IMAGE 1's HUD has no sprite icons in that pane to compare.

**IDENTICAL / very close:**
- Overall font family appears to be the same pixel/outline style used by Mindustry (same glyph shapes, e.g. digits and letters match style).
- Translucent dark panel aesthetic with thin light border is consistent between the two.
- In-game map background (snow/ice tiles, purple slab terrain) is visually consistent in style and palette.

**Recommendation:** Re-capture IMAGE 2 showing the actual wave-status pane (same game state: wave counter, enemies remaining, timer, play/skip button) for a proper 1:1 comparison.
