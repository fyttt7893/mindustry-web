# cmp-menu-d1c — MENU diff: vanilla vs D1c-01
Images: evidence-orig-menu.png + W12-D1c-01-menu.png

**Note on comparability:** Both show the Mindustry main menu with the same layout (logo, "custom build"-style subtitle, menu list Play/Database/Editor/Mods/Settings/Quit, Discord button bottom-right), so they ARE comparable — but the background map content differs (different map/planet: purple dark terrain + units cursor in IMG1 vs. brown/grey snowy-sand terrain with flying units and shadows in IMG2). Background content itself is not a UI bug per se, but it changes overall palette.

**Differences (ordered):**

1. **Aspect ratio / letterboxing**: IMG1 is pillarboxed 4:3 (black bars left/right, ~190px each side); IMG2 fills full 16:9 width. Game viewport width differs (~900px vs 1280px).
2. **Subtitle text under logo**: IMG1: "custom build" in orange (~#E8A23C), crisp, centered, fully legible. IMG2: reads "release build 147 (2 builds?)" — grey/white text with a dark drop shadow/outline, appears blurry/aliased and slightly wider. Different text content, color (grey-white vs orange), and legibility.
3. **Menu row spacing**: IMG2 rows are slightly tighter relative to viewport height? Actually rows: IMG1 Play at y≈227, Quit y≈575 (~70px gaps); IMG2 Play y≈186, Quit y≈537 (~70px gaps) — similar spacing; main difference is vertical start position due to full-height background. Minor.
4. **Logo size/position**: IMG1 logo is larger relative to screen and centered in the 4:3 viewport (x≈270–1020); IMG2 logo is proportionally smaller and shifted left of center (x≈258–1018 in 1280px width, so roughly centered but with slightly less margin). Subtitle sits closer to logo bottom in IMG2.
5. **Menu icons**: same set (play arrow, list, mountain, book, gear, exit) in both, same style and left-column position — IMG2 icons are at same x (~150) but the sidebar translucent dark panel is narrower in IMG2 (~x 125–360 vs ~285–510 in IMG1), i.e., sidebar panel width/position differs relative to text.
6. **Sidebar dark overlay**: IMG1 dark translucent strip spans behind the whole menu column including icon column (x≈285–510). IMG2 dark strip covers x≈125–360, also behind icons+text, similar opacity. Very close — minor width difference.
7. **Bottom-left**: IMG2 has a circular dark "N" button (pause/next?), absent in IMG1. IMG1 has a white mouse cursor arrow mid-screen; IMG2 has none (cursor not captured).
8. **Background palette/detail**: IMG1 purple/magenta craters with dark basalt; IMG2 grey hexagonal snow floor with brown dirt patches, orange-lit flying units (fovos?) casting shadows. Not a UI diff but a content/state diff.
9. **Discord button**: present in both, bottom-right, blue-purple with white Discord icon; IMG2's is slightly larger and flush with the very bottom-right corner (IMG1 has ~2px margin). Minor.
10. **Background darkening**: IMG1 background appears dimmed/darker overall (purple tones muted); IMG2 background is brighter, less dimmed behind the menu area on the right side.

**Identical/very close:**
- Logo art (MINDUSTRY with orange arrow chevrons, blocky white letters, dark outline).
- Menu text labels (Play, Database, Editor, Mods, Settings, Quit) — same white pixel font, same left-ish alignment, same order and icons.
- Icon glyphs themselves and their white color.
- Discord button presence/styling.
- Overall layout hierarchy (logo top, subtitle, vertical menu below-left).
