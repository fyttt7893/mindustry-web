# cmp-gz-hud-d1e — GZ HUD diff: vanilla snow map (wave 10) vs ours GZ initial (D1e-12, newest)
Images: W12-A7-ref1.jpg + W12-D1e-12-gz-initial-cam.png

**Different game states (expected: wave 10 mid-game vs round-start Ground Zero) — comparing persistent HUD chrome only.**

**Differences:**

1. **Top-left wave pane — major layout mismatch.** Vanilla: small rectangular pane with rounded dark outline (~#1c1c1c bg, gray border), text lines left-aligned ("Wave 10" orange, red lines, white countdown). Ours: much taller pane with a large hexagonal red-outlined unit icon occupying the whole left side, and a diamond/hex notch cut into the bottom-right corner of the pane (vanilla has a plain rectangle with slight corner cut at bottom-right too, but smaller). Ours shows "Obtain: 0 / 15" (orange + white) and an icon+"Copper" line, i.e. different pane content structure entirely.

2. **Hexagonal status icon (ours only at top-left).** Ours: hexagon with thick red (~#e5453c) outline, dark gray fill, gray mech sprite with orange accents inside. Vanilla's top-left pane contains no hexagon icon at all (vanilla shows the hex status icon only next to the minimap in this screenshot — see #3).

3. **Minimap presence/position.** Vanilla: minimap in top-right, roughly 130×110px, dark gray frame with lighter gray border, unit sprite rendered inside. Ours: minimap top-right but larger (~135×135), black background, only a faint circular fog blob visible, thin/no visible gray border. Size/border differ.

4. **Side chevrons next to minimap hex.** Vanilla: right of minimap there are two chevron/arrow bars (yellow/gold and red chevrons pointing left) beside a dark square with a white hex icon. Ours: no chevrons and no hex block next to the minimap at all — that area is empty.

5. **FPS/Mem debug text.** Ours: "FPS: 20 / Mem: 107mb" white text at top-center-left (x≈340). Vanilla: none visible. Stray element.

6. **Compass "N" badge (ours only).** Bottom-left corner, dark circle with white "N". Vanilla has none.

7. **Build bar container.** Vanilla: block grid panel at bottom-right (dark translucent bg, gray border, 3 blocks in top row, large empty area below) with a narrow vertical category column on the RIGHT edge containing 3 category icons; a small clipboard icon in a separate strip below-left. Ours: panel shifted left of the category column, mostly empty dark gray, one block icon top-left, and the bottom strip contains FOUR icons (clipboard, database/document, tree, map) spread horizontally; vanilla's strip shows only the clipboard.

8. **Category column position/orientation.** Vanilla: category icons (units ≡, payload/turret) sit in a vertical strip to the right of the block grid, small dark buttons with orange-outlined selected state. Ours: category column at far right with a single large square button (~44px) with thick orange/gold border and a diamond icon — larger than vanilla's buttons and different icon.

9. **Bottom icon row styling.** Vanilla: single white clipboard icon, plain, no panel border around it beyond its strip. Ours: 4 white icons (clipboard, document, branch/tree, folded map) on dark gray strip, larger and evenly spaced ~40px apart.

10. **Pause/menu buttons missing in ours.** Vanilla: none visible either in these crops (they'd be under the minimap area) — actually neither shows pause/menu buttons; not a difference.

11. **Cursor.** Vanilla: white outlined arrow pointer visible mid-screen. Ours: no visible cursor.

**Colors:** ours wave-pane border gray ~#3a3a3a with darker fill ~#141414 and red hex ~#e04038; vanilla pane bg ~#181818, border ~#555; text colors match style (orange headline, white body) but ours has "Obtain" orange ~#ffa644 vs vanilla "Wave" ~#ffa644 (close).

**Identical/close:** overall font (pixel sans with dark outline) looks the same; top-left pane corner-notch style similar; minimap is top-right in both; build bar occupies bottom-right with block grid + right category column + bottom icon strip in both; text outline/shadow rendering matches.
