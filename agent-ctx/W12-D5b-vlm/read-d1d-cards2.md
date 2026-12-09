# read-d1d-cards2 — OUR campaign cards SECOND capture (D1d-18) — clean vs garbled state check
Images: W12-D1d-18-gz-pausemenu.png

**1) Screen identification:** This is the **"Select Starting Campaign" dialog**, not the pause menu. The title confirms it, and it shows the two planet selection cards.

**2) All text read:**
- Title: **"Select Starting Campaign"**
- Left card title: **"Serpulo"**
- Right card title: **"Erekir"**
- Hint text: **"Select a planet to start on. This can be switched at any time."**
- Bottom-left button: **"Back"** (with an icon)
- Center button: **"OK"** (with a checkmark icon)
- Bottom-right button: **"Tech Tree"** (with an icon)

There is also a faded/ghosted remnant panel in the top-left corner with dim text appearing to read "Serpulo" and "Erekir" — this is a leftover UI artifact (see below), not a deliberate label.

**3) Text quality check:**
- **"Select Starting Campaign"** (title): clean, crisp single-strike glyphs, white on orange divider.
- **"Serpulo"** and **"Erekir"** card titles: clean, sharp golden-yellow glyphs, no ghosting or double-strike.
- **"Select a planet to start on. / This can be switched at any time."**: clean and legible.
- **"OK"**: clean. **"Back"** and **"Tech Tree"**: rendered but visibly **dimmed/faded** (grayed-out appearance), which looks like intended disabled state rather than a glyph defect — no ghosting or garbling.
- The top-left remnant text ("Serpulo", "Erekir") is **not a glyph defect** — the letters are readable but heavily faded.

**Conclusion:** No double-strike, ghosting, missing, or garbled glyphs on any active text. All strings render cleanly.

**4) Other visual defects:**
- **Ghost panel, top-left:** a leftover semi-transparent panel fragment with icons and faded text overlapping the screen's upper-left corner — a compositing/fade-out artifact (plausible for a second capture in the same session, e.g., a previous menu that didn't fully fade).
- **Center divider artifact:** a small dark rectangle peeks out between/below the two planet cards (around the middle seam), likely the top edge of an underlying element or the "Back"-row background bleeding through — a minor layout/z-order artifact.
- Buttons "Back" and "Tech Tree" appear grayed/disabled while "OK" is fully styled — consistent behavior, though worth verifying it's intended at this dialog stage.
- Planet card borders, orange title underline, and planet textures themselves look correct and undistorted.
