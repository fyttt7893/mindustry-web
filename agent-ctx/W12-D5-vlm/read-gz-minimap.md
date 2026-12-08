# read-gz-minimap — OUR GZ minimap 2x
Images: W12-D5-vlm/crops/gz-minimap-2x.png

Based on the screenshot, here's what I observe:

**1) Frame/border:**
- A light gray/white rectangular border (~2–3px thick at this zoom) framing the minimap area.
- The map itself is square, with no rounded corners; the border reads as a simple UI panel edge (consistent with Mindustry's gray UI styling).

**2) Interior content:**
- **Overwhelmingly black/empty** — roughly 80–85% of the minimap is pure black. The top-left, bottom-left, and top-right quadrants are entirely dark.
- Terrain is rendered only as a **single, compact, roughly circular/oval blob** slightly below and right of center. It has:
  - A pale gray/white (snow-like) body with darker gray patches.
  - Bluish-purple/lavender shading around the rim (water/ice edge?).
  - A small **orange patch** in the middle-right area (possibly a resource vein, hot spring, or team-colored zone).
  - Irregular black speckles/notches eaten into the blob's edges (dark terrain or deep water biting into the landmass).
  - A faint dark mark near the top of the blob.

**3) Markers:**
- No visible player/team dots, spawn icons, or core markers rendered — the blob appears to be terrain only.
- No enemy/unit indicators.

**Verdict vs vanilla Mindustry:** This does **not** match vanilla no-fog behavior. Vanilla should render the full 256×256 Ground Zero terrain filling the entire minimap (a large white/snow landmass covering most of the frame with dark water margins). Instead, the terrain is compressed into a small circular island surrounded by vast black emptiness — suggesting the minimap is rendering only a sub-region, the terrain data is mostly unwritten/black, or the map draw is scaling/offset incorrectly (e.g., drawing only a small centered chunk of the tile array instead of the whole map).
