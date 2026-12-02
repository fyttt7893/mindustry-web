# W9-A4b — Campaign planet view: rendering, rotation, zoom (Task ID: W9-A4b)

Part 2 of the A4 mission (part 1 = flow, see W9-A4a.md). Implementation by the W9-A4b
agent (code landed in `src/game/mindustry/ui/dialogs-campaign.ts` @ 2026-12-01 01:15,
see W9-A4-PROGRESS.md for its analysis notes); E2E verification below by the
orchestrator (session w9orch) because the implementation agent hit its turn limit
before the browser phase (memory pressure).

## Implemented (from the agent's analysis + code inspection)
- Java-faithful first-open flow context: behind the "@campaign.select" modal the view
  shows the SUN/solar-system state (PlanetDialog.java L179-234: state.planet = Planets.sun
  before the modal) — fixes the earlier "serpulo visible twice" clutter.
- Sector grid rendering per Java renderSectors L451-500: locked sectors shadow-filled
  (0,0,0,.7), start sector derelict-white pulse, hover fill + border pulse, selected
  accent stroke.
- Hover label per Java act() L953-980: `[accent][ [white]<name>[accent] ]` at the
  projected sector center (repositioned to account for the stack offset — the agent's
  root-cause #1).
- Rotation: drag orbits the planet (Java PlanetDialog rotation/camPos fields);
  scroll zoom with clamping; sun glow + orbit lines (uiAlpha fade-in fixed in A4av2).
- Not ported (documented): serpulo attackSectors enemy-base data (asset absent),
  planet mesh biome lighting (texture has baked lighting).

## Orchestrator E2E verification (evidence: W9-orch-planetview3.png, W9-orch-rotated.png,
W9-orch-zoomed.png, W9-orch-hover.png + VLM JSONs)
1. Play → Campaign → (first-time) Select dialog shows; Serpulo card click + OK →
   planet sector view: large planet WITH hexagonal sector grid, selected sector gold
   ring, bottom info panel "Ground Zero / Threat: Low" + description + Launch +
   Tech Tree. VLM: "planet sector view — the screen shown after selecting a planet". PASS
2. Rotation: horizontal drag (700,400 → 1000,450) → planet rotated (gold ring moved to
   upper-right, neighboring sectors visible). VLM: "rotated relative to default face-on
   view". PASS
3. Zoom: scroll -600 at (640,400) → zoomed-in planet (grid cells large, wireframe shell
   cropped at edges). VLM: "consistent with scroll-zoom". PASS
4. Hover label + orbit ring visible in hover shot (VLM noted hex cells + ring). PASS
5. Earlier flow verification (W9-A4av2): launch The Onset/Ground Zero works, Back/ESC
   at every level, zero console errors. PASS

## Remaining (for next wave, from agent's notes)
- Enemy sector team colors on the sun-view orbit map need attackSectors data (asset absent).
- 3D planet mesh lighting fidelity (2D approximation with baked-lighting texture).
- Cross-task (from A4av2): The Onset wave rules (winWave stamping) — W9-T1 noted;
  campaign starting loadout (core items empty at launch) — flagged by W9-D2 as 3-line fix.
