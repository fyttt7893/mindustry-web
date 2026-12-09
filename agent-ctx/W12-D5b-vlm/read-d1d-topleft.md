# read-d1d-topleft — OUR GZ top-left HUD 3x (crop of D1d-13) — wave pane + hex icon
Images: W12-D5b-vlm/crops/d1d13-topleft-3x.png

Based on the crop:

**1) Pane shape & background**
- The pane is a wide horizontal bar with **square corners on the left** and a **chamfered (diagonally cut) bottom-right corner** — the bottom-right is clipped at ~45°, Mindustry-style. Top-right appears square (the pane continues off-crop to the right).
- Background: near-black, roughly **#0d0d0f / #111**.
- Border: **none** around most of the pane, except a thin **dark gray (~#3c3c3c) edge outline visible only along the chamfered bottom-right cut**.

**2) Hexagonal status icon**
- A large hexagon (pointy-left/right orientation) sitting at the far left, partially bleeding off the left edge of the pane.
- Fill: **dark gray, ~#2e2e2e** (not red). It is a **filled solid shape**.
- It has a thick **red outline/border (~#e5451f / bright orange-red)** around it — this red is the border, not the fill.
- Inside: the **"Duo" (dual) turret sprite** — two gray gun barrels angled outward from a central orange/copper base, drawn pixel-art style.

**3) Bars/chevrons beside the hexagon**
- **Left of the hexagon:** red chevron shapes — the red border itself forms chevron/arrow-like points extending off the left edge (red angled bands at top-left and bottom-left).
- **Right of the hexagon:** another **red chevron/arrow pointing right** (~#e5451f), i.e., a red "> " shape immediately after the hexagon before the text. No other bars.

**4) Text lines** (all in Mindustry's monospace-style font, white-ish with hard outlines)
- Line 1: `Obtain: 0 /15`
  - `Obtain:` in **yellow/gold ~#ffd37f**
  - `0` in **orange ~#f2915c** (the null/empty glyph "ø" styled zero)
  - `/15` in **white**
- Line 2: `⬤ Copper` — actually a **copper item icon** (tan/orange ingot pixel sprite) followed by `Copper` in **light gray ~#a9a9a9**. The copper icon is **inline before the word**, not overlapping letters.
- Text styling: **hard black outline** (1px solid black stroke around glyphs) plus a subtle soft dark shadow; the outline is clearly crisp, not just a blur shadow.

**5) Play/skip button**
- **None visible** in this crop — no play/skip control appears.

**6) Inline icons**
- The **copper item icon** embedded at the start of line 2. It sits flush before "Copper" with a small gap — it **does not overlap letters**. No other inline icons.
