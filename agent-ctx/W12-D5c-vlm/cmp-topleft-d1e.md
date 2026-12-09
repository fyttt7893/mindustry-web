# cmp-topleft-d1e — TOP-LEFT wave pane diff: vanilla ref1 crop (2x) vs our D1e-12 crop (3x)
Images: W12-D5b-vlm/crops/ref1-topleft-2x.png + W12-D5c-vlm/crops/d1e12-topleft-3x.png

The two images show different UI states/content (wave status vs. tutorial objectives), so text content differences are expected and not reported. Note also different zoom levels (2x vs 3x) and different viewport crops, so some apparent size/position differences are zoom artifacts.

**Differences:**

1. **WHERE: entire pane background (left portion).** WHAT: Image 1 shows the dark pane background (dark gray, ~#2b2b2b) occupying the left half of the crop, with the rest black outside the rounded corner. Image 2 shows the pane background as pure black with no visible dark-gray panel fill; only the chamfered border edge is visible on the right side. Pane fill color/tint differs (~#2b2b2b vs ~#000000).

2. **WHERE: hexagonal status icon area (left side, only in Image 2).** WHAT: Image 1 has no visible hexagon, chevrons, or red angular frame (they're presumably cropped out or not present at this state). Image 2 shows a large red (bright ~#e8442a) angular diamond/chevron frame around a dark gray (~#3c3c3c) hexagon containing a gray/orange block sprite (looks like a unit/factory icon). Whether this red frame + hex should be present at this state cannot be verified from Image 1 — flagging as unverifiable rather than a definite error.

3. **WHERE: text rendering (both).** WHAT: Image 1 text ("Wave 10", "7 Enemies Remaining") uses Mindustry's pixel font with a hard 1px black outline; stroke is thin and crisp. Image 2 text ("Obtain: 0 /15", "Copper") appears to have a thicker/heavier outline or bolder weight, and glyphs look smoother/anti-aliased rather than crisply pixelated — likely a font-rendering/scale difference (3x vs 2x) but the outline thickness looks heavier than a clean scale-up.

4. **WHERE: right edge border/chamfer (Image 1 right side vs Image 2 right side).** WHAT: Image 1's pane has a visible dark-gray rounded/chamfered bottom-right corner with a lighter gray (~#555) border line and the chamfer is a smooth diagonal. Image 2's pane edge also shows a chamfer with gray (~#555) outline, but the corner chamfer appears smaller/shallower relative to pane size and the border line is thinner/dimmer. Minor, partly zoom-related.

5. **WHERE: text color accents.** WHAT: Image 1 uses yellow (~#ffd37f) for "Wave 10" and red (~#ff5f5f) for "Unable to LAUNCH." Image 2 uses a more orange-yellow (~#ffcc6e) for "Obtain:" — close but Image 2's accent looks slightly more saturated/orange. Very minor.

6. **WHERE: play/skip button.** WHAT: Absent in both crops (Image 1 is described as having it at right, but it's not visible in the crop; nothing to compare). No visible difference.

**Identical / very close:**
- Font family style (Mindustry pixel font, same glyph shapes).
- Accent color scheme (yellow highlight text, white/gray body text).
- Chamfered bottom-right corner concept and gray border line present in both.
- Black background outside the pane in both.

**Not comparable / unverifiable:** hexagon icon fill/outline details, chevron side-bar shapes, red angular frame — these appear only in Image 2; Image 1's crop doesn't show them, so their correctness can't be judged from these screenshots alone.
