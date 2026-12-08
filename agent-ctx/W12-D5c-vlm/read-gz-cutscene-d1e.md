# read-gz-cutscene-d1e — OUR GZ landing cutscene (D1e-13) — describe + artifact check
Images: W12-D1e-13-gz-cutscene.png

## 1) Overall state / zoom & void region

- **Zoom level:** Very zoomed in — the terrain tiles look chunky (roughly 90–100 px per tile), so this reads as an early/outer frame of the zoom-in, or the camera is still close-in after the cutscene. It does *not* look like the "very far" start of a core-landing zoom.
- **Letterbox:** No letterbox bars (no fixed black bands top/bottom).
- **Void region:** There is a **large black uncovered region on the left** — roughly the entire left half of the screen: approximately **x = 0–500 px**, full height (y = 0–720), fading into terrain via a soft diagonal gradient edge between ~x = 450–560 px. The terrain only occupies the right ~55% of the frame (x ≈ 560–1280). This looks like the camera is positioned near the map edge, so out-of-bounds void fills the left side — consistent with a mid-cutscene camera position, not necessarily a bug.
- Dark scorched/darker rock tiles occupy the top-center strip (~x = 560–740, y = 0–150) before transitioning to snow.

## 2) HUD elements

- **Top-left objective pane (~0–330 × 0–85):** Red-hexagon core icon, "**Obtain: 0 /15**" in yellow, copper icon + "Copper" in grey below. Looks **complete and fully rendered**.
- **Top-left debug text (~340–450 × 5–40):** "FPS: 16 / Mem: 107mb" — complete, white, but FPS 16 suggests the capture caught a heavy frame (cutscene rendering).
- **Top-right minimap (~1160–1280 × 0–150):** Black square with a small snow-patch blob and one orange dot. Looks complete but very sparse — plausible for a camera hugging the map edge.
- **Bottom-right build bar (~980–1280 × 465–720):** Dark panel with a category button (core/selection icon, yellow-outlined, ~1180–1255 × 470–525), a small unit ghost sprite at ~995–1030 × 480–520, and a bottom row of 4 tab icons (clipboard, list, network/tree, map) at ~1020–1195 × 680–710. Looks **complete**; no mid-animation staggering visible.
- **Bottom-left compass "N" (~20–55 × 665–700):** complete.

No wave counter pane is visible — consistent with pre-first-wave cutscene state.

## 3) Core sprite

- **No core (Launch/landing pad) sprite visible** in the terrain view.
- **No landing beam, shockwave ring, or landing FX** present.
- There is a small **player/unit sprite (yellow-topped mech) at ~600–650 × 340–375**, walking on the snow/stone boundary — this is the only "actor" on screen.
- A faint orange dot at the far right edge (~1270 × 350) and a small brown dot near the minimap-left area (~995–1030 × 480) suggest the core's minimap marker or an off-screen entity peeking in — likely the core is just off-frame to the right/east, so the cutscene target isn't on screen in this frame.

## 4) Visual artifacts

- **No seams or tile misalignment** — the snow/stone/dark-rock transitions look clean.
- **No doubled sprites or ghosting** visible on the unit or rocks.
- **No wrong colors** — palette (snow white, slate rock, dark basalt, purple stone rubble clusters) is consistent with Ground Zero's snow-sky variant.
- **Soft gradient void edge** on the left (~450–560 px) is smooth, not a hard clip — that's the normal out-of-bounds fade, though the void occupying ~45% of the screen is worth noting as a camera-framing concern during the cutscene.
- **No flicker remnants or UI overlap issues** — HUD panels don't collide; the debug FPS text sits cleanly beside the objective pane.
- The unit sprite at ~620 × 355 shows a slight yellow/white highlight that could be a walk-animation frame — looks intentional, not an artifact.

## 5) Tutorial / objective text

- Only one objective string: "**Obtain: 0 /15**" (~135–280 × 20–45). Rendered in the Mindustry UI font: **yellow with a dark outline/stroke (not a drop shadow)**, medium-bold weight, crisp edges at this resolution — good rendering quality.
- Sub-label "Copper" (~150–230 × 45–65) in grey, same outlined style, slightly lighter weight.
- **No tutorial hints, "tap to build", or mission banner text** visible — either the tutorial hasn't triggered yet or it appears later in the launch sequence. If your port shows tutorial text on desktop Ground Zero, its absence here may indicate it's gated to the cutscene's end.

**Summary:** Frame looks like a valid mid-cutscene state — correct HUD, no rendering corruption — but the camera is pointed partly out of bounds (45% void on the left) and the core itself is off-screen, so if this is meant to frame the core landing, the camera anchor is offset east of where it should be.
