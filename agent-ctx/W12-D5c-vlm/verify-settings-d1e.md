# verify-settings-d1e — SETTINGS spec-verify (D1e-02 menu + D1e-03 game-rows-3x + D1e-05 graphics-rows-3x)
Images: W12-D1e-02-settings.png + W12-D1e-03-settings-game-rows-3x.png + W12-D1e-05-settings-graphics-rows-3x.png

## Audit Report

**IMAGE 1 — Settings main menu (1x)**

**Fact 1 — MATCH.** Background shows a ~90% black dim (menu content barely visible beneath). Title "Settings" in ACCENT gold (#ffd37f) at top-center (~x=639, y=14). A ~3px gold divider bar spans the full 1280px width at y≈27–30, directly under the title.

**Fact 2 — MISMATCH (partially).** The bordered pane (Tex.button-style border) sits at x≈480–800, holding all SEVEN rows in correct order: Game, Graphics, Sound, Language, Controls, Game Data, Developer Options. Each button ≈318x61 (close to 300x60, ~5:1 ratio acceptable). Icon ≈32px at left with left margin ≈8px, one per row. **However, the text is CENTERED in the row, not left-aligned next to the icon**: e.g. "Game" spans x≈628–680, leaving a ~100px gap between the icon (ends x≈510) and the text; "Developer Options" spans x≈565–745, visually centered. In vanilla the text must sit immediately right of the icon (~8–16px gap).

**Fact 3 — MATCH.** Back button at bottom center: x≈538–742 (width ≈204px), y≈650–710 (height ≈60–64px), white left-arrow icon at left (~x=546), "Back" text; horizontally centered (center ≈x=640).

**Fact 4 — MATCH.** Category labels ("Game", "Graphics", …) and Back label are plain white Mindustry-style font, no outline, subtle shadow only, not bold.

**Fact 6 — MATCH.** Pane top edge at y≈122, directly under the title/divider (title y≈14). Clearly top-anchored, not vertically centered (screen is 720 tall; pane occupies y≈122–562 but is positioned right under the title).

**Fact 7 — MATCH (Image 1).** No bold/double-struck/ghosted text in the menu; icons do not overlap text (though the centered text leaves excessive icon–text gap per Fact 2).

**IMAGE 2 — Game tab check rows (3x)**

**Fact 5 — MATCH.** Rows have dark panel background (≈#1a1a1a tint, visibly darker than the light-gray "Save Interval" slider pane above). Checkbox ≈96px at 3x = **32px actual**, at left. Checkbox right edge ≈x=255, text starts ≈x=280 → gap ≈25px at 3x ≈ **8px actual** — tight to text, matches padLeft -4/padRight 8. Row height: "Fetch Community Server List" row y≈155–285 ≈ **130–135px at 3x = ~43–45px actual** — matches ~45px. Titles are plain white, not bold, no outline. Row order/content (Fetch Community Server List … Hold For Command Mode) is plausible vanilla Game-tab content.

**IMAGE 3 — Graphics tab (3x)**

**Fact 5 (Graphics) — NOT-VISIBLE.** The crop only shows slider rows ("UI Edge Padding 0px", "UI Scaling 100%", "Screen Shake 1x"); no check rows (e.g. VSync/Show FPS) are in frame, so checkbox geometry can't be verified on this tab. The visible slider rows themselves look correct (dark panes, white plain labels, values right-aligned).

**Fact 7 (Images 2–3) — MATCH.** Text is crisp, plain white with subtle shadow; no ghosting/bolding; checkboxes don't overlap text.

**Other observations:**
- Image 2: "Auto-Pause Building" and "Double-Tap to Mine" checkboxes render as solid black octagons (unchecked) vs gray octagons (checked) — plausible, but unchecked state contrast is low; minor, not a spec violation.
- Image 1: pane button width ≈318px vs spec 300px — within tolerance.
- Ghosted "Mindustry" build-string text visible in background of Images 1/3 is just the dimmed main menu behind the dialog, not a rendering defect.

## Defect list

1. **Fact 2 — Category button text is CENTERED in each row instead of left-aligned immediately right of the icon** (icon–text gap ≈100px in "Game"/"Sound" rows; spec requires ~8–16px gap with text flush left of icon).
