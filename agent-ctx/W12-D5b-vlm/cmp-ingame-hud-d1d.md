# cmp-ingame-hud-d1d — IN-GAME HUD diff: vanilla sandy map vs ours GZ initial (D1d-13)
Images: evidence-orig-ingame.png + W12-D1d-13-gz-initial-cam.png

**Note on comparability:** The two screenshots show different game states (vanilla: mid-game custom match; ours: campaign round start). Expected state differences (no wave text, empty resource bar, empty block grid, "Obtain" objective instead of "Wave") are excluded per instructions. The vanilla image is letterboxed (black margins around the game surface), which shifts absolute positions; relative positions are compared.

## Differences

1. **Top-left pane – core icon frame (top-left corner, ~0–130px):** Vanilla shows a dark grey/black hexagonal badge with a subtle grey outline and a muted, dark core emblem inside. Ours has a **bright red (#e03030-ish) angular frame** around the core emblem — the red border is absent in vanilla. Frame also looks slightly larger/thicker.

2. **Missing pause/play button:** Vanilla has a small white **▶ (play) arrow** immediately right of the wave pane (~x=495, y=95). Our port has no pause/play control next to the pane.

3. **Extra "N" compass button (bottom-left, ~x=40, y=710):** Our port shows a circular dark button with an "N" glyph; vanilla has nothing there.

4. **Build menu – category button column missing:** Vanilla has a dedicated right-hand column of ~10 white category icons (armor, liquid, distribution, turrets, production, units, power, effects, etc.) with one highlighted by an orange selection border. Our port shows **only a single button** (core/selection icon with orange border) at the top-right of the container — the rest of the category column is absent.

5. **Build menu container background:** Vanilla container is very dark, near-black and semi-transparent (~#0d0d0d at ~85% opacity). Ours is a **noticeably lighter opaque grey (~#3a3a3a)**, making the empty grid area read as a solid grey slab.

6. **Minimap frame/position (top-right):** Vanilla minimap (~155×145px) sits with a small margin from the top/right screen edge and has a thin grey border. Ours is **flush against the very top-right corner (no margin)** with a **thicker light-grey border** and slightly larger size (~150×150px at different scale). Border color is brighter (~#c8c8c8) than vanilla's (~#6a6a6a).

7. **Bottom icon row glyph style:** Vanilla clipboard/document icons are chunky, solid white filled glyphs with thick strokes. Ours (clipboard, database, tree, map — count expected) use **thinner, more outline-style strokes**, appearing lighter-weight and slightly smaller relative to their cell.

8. **Pane bottom-right corner cut:** Vanilla wave pane has a small 45° beveled/cut corner at bottom-right (classic Mindustry pane shape). Our pane appears to have a similar but slightly less pronounced cut; edge highlight along the bottom edge is brighter in ours.

## Identical / very close

- Overall pane geometry: dark rounded/beveled top-left pane with hex core slot on left and two-line text on right; same relative placement.
- Font rendering: same pixel font, orange (#f2a558-ish) keyword + white value pattern, subtle drop shadow rather than hard outline, similar size/weight.
- Bottom icon row position (bottom of build container, left-aligned) matches.
- Build container anchored bottom-right, with grid area left and category column right (layout skeleton matches even though ours is empty).
- Resource bar slot style (colored chip icon + outlined number text) matches where visible in vanilla (ours empty, expected).
