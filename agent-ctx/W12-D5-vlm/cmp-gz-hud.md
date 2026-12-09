# cmp-gz-hud — GZ HUD diff: vanilla snow map (wave 10) vs ours GZ initial
Images: W12-A7-ref1.jpg + W12-D1c-14-gz-ingame-a.png

**Note:** Images show different game states (mid-game wave 10 vs. round start with "Obtain" objective), so base/terrain content is excluded. Only HUD chrome compared.

**Differences (by importance):**

1. **Top-left HUD pane — entirely different content/layout.** Vanilla: a dark rounded-corner panel (~10,15–160,105) with four stacked text lines: "Wave 10" (yellow/gold, ~#f5c542, "10" highlighted yellow), "Unable to LAUNCH." (red ~#e34a4a), "7 Enemies Remaining." (white bold), "Wave in 3:56" (white). Port: a dark angular (chamfered-corner) panel (~10,10–330,80) containing a red hexagonal/core icon left (~#e02a2a diamond with hex outline), plus "Obtain: 0 /15" (yellow "Obtain:", white numbers) and a second line with a copper item icon + "Copper" (yellow text). Layout, shape, and content do not match at all.

2. **Panel corner style.** Vanilla top-left panel has rounded corners and a thin gray border on right/bottom edges only; Port uses a straight chamfered/beveled cut at bottom-right with red hex accent — different frame geometry.

3. **Top-center objective toast missing in Port.** Vanilla has a black rounded toast (~525,25–760,95) with a large white checkmark ✓ on the left and centered white text "Requirement For Frozen Forest completed: Reach Wave 12 in Ground Zero" (3 lines). Port has nothing in the top-center.

4. **Top-right minimap.** Vanilla: small square minimap (~1183,20–1280,120) showing a colorized unit/building thumbnail with thin light border. Port: larger square (~1160,5–1280,150) with thicker light-gray border showing a circular blob (core) on black — different size, border thickness, and rendering style (port minimap ~15px larger per side).

5. **Bottom-right build menu.** Vanilla: a category block (~1080,530–1280,700) with a row of 3 item icon slots top-left (gray rounded squares), a right-hand column of category tabs (unit icon, turret icon, and a highlighted pale-yellow panel with icon list icon selected, ~1215,570–1245,600), plus a clipboard icon button at bottom (~1090,670). Port: a dark panel (~975,465–1280,720) with a single large selected category button with a diamond "core" icon highlighted by a thick yellow/orange border (~1185,475–1220,510), a faint block icon at ~1010,495, and a bottom toolbar row of 4 white icons (clipboard, document, trident/tech-tree, map) at ~1000–1165,695. Vanilla's multi-slot grid and vertical tab column are absent; Port's icon style is thin white line icons vs. vanilla's filled/color pixel icons.

6. **Selection highlight color.** Vanilla selected category tab uses a pale yellow fill panel (~#f3e2a0 background); Port uses black button with thick golden-yellow stroke (~#f0b428) — different highlight treatment.

7. **Cursor.** Vanilla shows a white mouse arrow cursor at ~722,270; Port shows none (cursor icon missing from screenshot).

8. **Bottom-left indicator.** Port has a circular black button with white "N" letter (~20,665–55,700) at bottom-left; vanilla has nothing there.

9. **Font/weight details.** Vanilla small text appears bold pixel font with dark outlines ("7 Enemies Remaining." has heavy outline); Port text ("Obtain: 0 /15", "Copper") uses similar pixel font but slightly larger, with drop shadow instead of hard outline, and mixed yellow/white coloring not present in vanilla's wave block.

**Identical / very close:**
- Overall dark near-black background chrome tinting.
- Bottom-right HUD occupies same general screen corner with dark semi-transparent panels.
- Top-right minimap in same corner position, roughly square, with light border.
- Top-left HUD anchored at same top-left origin (~10px inset).
- Yellow accent color used for highlighted text in both top-left panels.
