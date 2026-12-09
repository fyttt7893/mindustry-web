# cmp-ingame-hud — IN-GAME HUD diff: vanilla (sandy map) vs ours GZ initial
Images: evidence-orig-ingame.png + W12-D1c-14-gz-ingame-a.png

**NOTICE:** The two images show different game states/content — Image 1 is a normal in-game HUD with wave timer, resource bar, and full build menu; Image 2 is a tutorial/objective state ("Obtain 0/15 Copper") with no wave pane, no resource counts, and an essentially empty build menu. Only the UI chrome can be compared.

**Differences (most important first):**

1. **Wave pane (top-left)**: Vanilla shows a dark rounded pane with core icon (white/grey hexagonal frame), "Wave 1" (orange/yellow text) and "Wave in 4:38" (grey), plus a play ▶ button. Ours instead shows an **objective banner** with a red-outlined hexagonal core frame (red/orange border vs. vanilla's white/grey), text "Obtain: 0 /15" (orange) and "Copper" (grey) with a small copper icon. Text position/line layout differs: ours stacks objective + item line; vanilla has wave + countdown.

2. **Core icon size (top-left)**: Vanilla core icon is large (~90px within dark rounded square with grey border, hexagonal shape). Ours is smaller (~55px) inside a hexagon with a **red border** and red accents not present in vanilla.

3. **Resource bar (top-center)**: Vanilla shows inline resource counts (copper 400, lead 500, diamond?, titanium 200) with item icons. **Ours: completely missing** — no resource counts/icons anywhere along the top.

4. **Wave/chevron button (top-right of wave pane)**: Vanilla has a ▶ next-wave button. Missing in ours.

5. **Minimap (top-right)**: Vanilla minimap is larger (~150×130px), square with thin dark border, shows explored terrain in color. Ours is smaller (~145×145), mostly black (nothing explored), and shows a **player/unit icon blob** (orange/grey circle) — vanilla minimap shows no such marker; ours also seems to lack the border styling, appearing edge-to-edge in the corner.

6. **Build menu (bottom-right)**: Vanilla shows a full category grid — 4×4 block buttons (tinted/dim), right-side column of ~10 category icons (drill, turret, etc.), the "distribution/liquid" style category highlighted with a **yellow/orange border**. Ours shows only one **unhighlighted dark square slot** with a dim core-ish icon, plus a separate top-right button with a **white icon in a yellow-bordered square** (core/zoom icon). The 4×4 grid and category icon column are missing/empty.

7. **Bottom icon row**: Vanilla has 2 icons (clipboard, database/list) bottom-left of the build menu plus more category icons on the right column. Ours has **4 white outline icons in a row** (clipboard, list, something like a route/nodes icon, map icon) — 2 extra icons (route, map) not present in vanilla's row, and vanilla icons appear brighter/filled vs. ours' thin white outlines.

8. **Build menu background**: Vanilla uses dark translucent grey (~#2a2a2a at high opacity) with visible grid cell borders. Ours panel is darker/more transparent (~#1c1c1c), and the panel is smaller with an extra detached grey block on the right (empty column).

9. **Extra button (bottom-left)**: Ours has a circular dark button with "N" at bottom-left — absent in vanilla.

10. **Pane corner styling**: Vanilla top-left pane has a rounded dark background with grey outline and cut/angled corner bottom-right; ours banner has a similar angled cut but a lighter dark background (~#1a1a1a) and thinner outline.

11. **Fonts**: Both use Mindustry's pixel font; sizes look similar. Vanilla "Wave 1" is bold orange (#f2b263); ours "Obtain: 0 /15" similar orange but the "/15" appears lighter grey — minor. Vanilla subtitle grey (#9ca3aa); ours "Copper" grey similar. Very close.

**Identical / very close:**
- Pixel font style and orange (#f0a34b-ish) accent text color for headings; grey secondary text.
- Clipboard & database icons in the bottom icon row (same glyphs).
- General dark translucent panel chrome, angled-corner pane shape at top-left.
- Yellow/orange highlight border treatment exists in both (category selection in vanilla; icon button in ours).
