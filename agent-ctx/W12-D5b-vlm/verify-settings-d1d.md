# verify-settings-d1d — SETTINGS spec-verify (D1d-02 + D1d-03b rows, post-A2c)
Images: W12-D1d-02-settings.png + W12-D1d-03b-settings-rows-2x.png

# Audit Report — SettingsMenuDialog vs vanilla v159.7 spec

## Fact-by-fact verdicts (Image 1 = main settings menu, Image 2 = Game tab checkboxes)

**Fact 1 — Full-screen table, dim, title color, full-width divider**
MATCH. Title "Settings" is in accent #ffd37f, top-center of the screen (~y=14). A continuous accent divider bar spans the entire 1280px width directly beneath it. Background shows a dark dim over the game scene; transparent dialog background is consistent with the menu floating over the game UI (Play/Database/Editor/Mods/Settings/Quit visible behind).

**Fact 2 — Bordered pane, 7 rows, order, 300x60 buttons, 32px icons, left-aligned**
MISMATCH. The bordered pane is present, inset near the top. All seven rows present and in correct order: Game, Graphics, Sound, Language, Controls, Game Data, Developer Options. Icons are present per row (~32px). **However, the row text is horizontally CENTERED in the pane rather than left-aligned** — e.g. "Game" sits at x≈655, "Developer Options" at x≈648, with a large empty gap between icon (~x=500) and text. Vanilla places text next to the icon, left-aligned. Also the pane is ~320px wide × ~425px tall, i.e. rows are ~52px tall, close enough, but the row width is wider than the 300px spec suggests it should render — borderline; the text alignment is the clear defect.

**Fact 3 — Back button ~210x64, left arrow, bottom-center**
MATCH. Back button at ~x=535–745 (center ≈640 = screen center), ~210x64, left-arrow icon visible, bottom of screen (~y=645–705).

**Fact 4 — Plain white font, no outline, subtle shadow, not bold**
MATCH (borderline). Menu row text appears plain white with a subtle drop shadow, not bold, no outline.

**Fact 5 — Check rows: dark panel #1a1a1a tint, 32x32 checkbox left, plain white title, ~45px rows**
MISMATCH. Image 2 shows dark panel backgrounds and 32px-ish checkbox icons at the left with plain white titles — good — **but row height is clearly oversized (~85–100px per row at this rendering vs the ~45px spec)**, and the rows are very wide with no visible right-side padding/content; also the rows extend to the right edge of a very wide table with the checkbox-to-text gap noticeably large (padLeft/padRight proportions look wrong — checkbox at ~x=290, text starting ~x=370). Row height is the primary deviation.

**Fact 6 — Slider rows: title left, value right, outlined font, visible thumb**
NOT-VISIBLE. No slider rows shown in either screenshot.

**Fact 7 — Menu pane near the top under title**
MATCH. Pane top edge at ~y=122, roughly 100px below the title/divider — near the top, no large mid-screen gap. Bottom of pane ~y=565 with Back button well below.

**Fact 8 — No overly bold/double-struck text, no ghosting**
MATCH. All labels render cleanly; no double-strike or ghost images detected in either screenshot.

## Other visual defects
- **Menu pane text centered instead of left-aligned** (covered in Fact 2).
- **Checkbox rows too tall / oversized spacing** (covered in Fact 5).
- The Game-tab check rows appear to span an extremely wide area (~1030px) with a very large gap between checkbox and label; vanilla packs checkbox tight (padLeft -4, padRight 8) — spacing here looks like ~80px between checkbox and text.
- Image 2 shows no scrollpane border/pane background or visible slider/value elements; can't confirm scrolling behavior from a still.
- No clipping, misaligned icons, or stray elements observed otherwise.

## Numbered defect list
1. **Fact 2 (partial):** Category menu row labels are center-aligned within the pane instead of left-aligned next to the icon (vanilla: text immediately follows the 32px icon).
2. **Fact 5:** Game-tab check rows are roughly double the spec height (~85–100px vs ~45px), and checkbox-to-title spacing far exceeds the padLeft -4 / padRight 8 spec (~80px gap), producing overly wide, sparse rows.
