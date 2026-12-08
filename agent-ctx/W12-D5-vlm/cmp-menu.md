# cmp-menu — MENU diff: vanilla vs orch-verify-menu2
Images: evidence-orig-menu.png + W12-orch-verify-menu2.png

**Note:** The two images show the same menu UI state (main menu), but over **different background maps** — Image 1 is a purple/dark ore-rich map; Image 2 is a gray/purple map with unit sprites. Background content itself differs, so only UI-level differences are listed below.

1. **Version text under logo** — Image 1: orange text "custom build" (~#E8862A), flat, no outline. Image 2: darker orange/tan text "release build 147 (e9000cb3)" (~#D8A878) with a dark outline/shadow, longer text.

2. **Menu panel background** — Image 1: dark purple-black translucent panel behind menu items (~#1A0F1E, fairly opaque, extends to right of text). Image 2: much lighter/less opaque panel tint (~#2A2A33), background map shows through more strongly, panel appears narrower.

3. **Menu vertical spacing/position** — Image 1: menu items start ~y=227 and are spaced ~78px apart (Play…Quit spans 227–576). Image 2: items start higher (~y=186) and are spaced ~74px; whole menu block sits higher and more compressed relative to screen height.

4. **Logo position/size** — Image 1: logo centered around x=647, occupying ~255–1040px, with black letterbox bars top/bottom (game surface inset, 190px margins left/right). Image 2: logo fills full width area (~255–1030) with no letterbox bars; screen edges show map directly to the border. Image 1 has black bars above and below the game view; Image 2 has none (fullscreen stretch).

5. **Menu icon sizes/alignment** — Image 2: icons (play arrow, database, editor, mods, settings, quit) appear slightly larger and shifted left (x≈150) vs Image 1 (x≈305 within letterboxed area). Menu text also left-aligned differently: Image 1 labels start ~x=390; Image 2 ~x=215 — this follows from the letterboxing difference.

6. **"N" indicator** — Image 2 bottom-left shows a dark circular "N" badge (~40px, at ~30,680). Image 1: none visible.

7. **Discord button** — Both present bottom-right (~1210,730), nearly identical; Image 2's appears identical in size/position. Very close.

**Identical/very close:**
- Mindustry logo artwork (white blocky letters, orange chevrons both sides, dark outline) — same shape and colors.
- Menu items text and icons: same labels (Play, Database, Editor, Mods, Settings, Quit), same icon glyphs, same white color, same font.
- Discord button bottom-right.
- Cursor not present in either (Image 1 shows a cursor arrow at ~647,408; Image 2 does not — minor: mouse cursor visible only in Image 1).
