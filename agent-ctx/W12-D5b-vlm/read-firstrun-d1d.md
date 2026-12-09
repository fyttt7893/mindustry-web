# read-firstrun-d1d — OUR first-run campaign cards (D1d-05) — A1d outline-fix ghosting check
Images: W12-D1d-05-campaign.png

## 1) Text transcription

- **Header (top center):** "Select Starting Campaign" — yellow, clean.
- **Card titles:** "Serpulo" (left card) and "Erekir" (right card), both in yellow/orange.
- **Top-left planet list:** two entries, "Serpulo" and "Erekir", both very dim gray.
- **Hint text under cards:** "Select a planet to start on. This can be switched at any time."
- **Buttons:** "Back" (bottom-left, with a dark circular "N"-like glyph), "OK" (bottom-center, with a white checkmark), "Tech Tree" (bottom-right, with an anchor-like icon).

## 2) Card titles — NOT clean

Both large card titles show **severe ghosting / double-strike smearing**:

- **"Serpulo":** Glyphs look doubled and horizontally smeared — the letterforms appear struck twice with a slight offset, making the word look bold-blobbed and slightly illegible (reads more like "Serputo"-blur). The strokes are thickened with a hazy duplicate trailing each glyph.
- **"Erekir":** Same defect — double-struck, thickened glyphs with visible ghost offsets; letters merge together (the "Erekir" reads smeared, almost like "Erokir"). Clearly a shadow/outline pass misaligned with the fill pass, not a clean render.

## 3) Header and top-left list

- **Header "Select Starting Campaign":** renders **cleanly** — crisp yellow glyphs, single-strike, no ghosting, no smearing. This is the reference-quality text on screen.
- **Top-left planet list:** defective, but differently:
  - **"Serpulo"** (first item) is **badly clipped/obscured** — it's mostly cut off/overwritten by the panel border, appearing as a dark smudged blur barely identifiable as text.
  - **"Erekir"** (second item) is legible but rendered in very faint, low-contrast gray with soft/blurry edges — not crisp, though no obvious double-strike.

## 4) Other defects

- **Hint text ghosting:** "Select a planet to start on. This can be switched at any time." shows the **same double-strike/ghost offset** as the card titles — glyphs are thickened, doubled, and smeared (looks like "This can be suitched at any tiae"). So the font-outline bug fix clearly did not cover this text style.
- **Dimmed/disabled UI:** Back, Tech Tree, and the planet-list panel are rendered at very low opacity — likely intentional (locked/disabled state), but "Back" and "Tech Tree" are near-illegible.
- **No clipping, misalignment, or wrong colors** elsewhere: cards, planet sprites, selected-card yellow border, and the OK button all look correct.

**Summary:** Header text is clean; card titles and the hint paragraph still show pronounced ghosting/double-strike smearing; the top-left list's "Serpulo" entry is clipped/smudged and "Erekir" is faint-blurry.
