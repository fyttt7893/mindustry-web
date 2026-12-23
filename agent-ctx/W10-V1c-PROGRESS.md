# W10-V1c PROGRESS — Session 3 (final continuation of W10-V1/V1b)

Task: remaining W10 checklist items, ~20 min budget, sessions ≤8 min:
1. drill + conveyor production regression (custom game) — core copper rises
2. micro-processor tap → logic editor dialog
3. schematic ghost placement (in-game dialog → card → ghosts → stamp/cancel)
4. force projector dome
5. (if time) Erekir heat chain (electric-heater + carbide-crucible)
6. console errors at end of each session

Track: VERIFICATION, REPORT ONLY — no source edits. Browser allowed (session
`w10v1c`). Outputs:
- `/home/z/my-project/agent-ctx/W10-V1c-NN-*.png` captures
- `/home/z/my-project/agent-ctx/W10-V1c.md` final report

Key API notes carried from W10-V1/V1b:
- camera: `__game.renderer.camera` (NOT `__game.camera`); pan via
  `__game.control.input.panning = true` + camera.position.set
- keys: agent-browser keydown does NOT reach game; use
  `window.dispatchEvent(new KeyboardEvent(...))` (chars work too: input.ts
  queues KeyTyped from e.key of keydown events)
- pause API: `__game.state.set(0)` = paused, `.set(1)` = playing (State enum:
  0=paused,1=playing,2=menu). Placement clicks only work while UNPAUSED
  (pollInputPlayer is gated on !isPaused; paused taps only do tileTapped).
  updateBuildPlans (construction progress) runs even while paused.
- drill production / waves only tick while unpaused (logic.update gate).
- LESSON from V1b: waves can destroy the core → PLAN: start Fork custom game
  with waves unchecked via MapPlayDialog "@customize" (buildSimplifiedRules
  edits the live rules object that Play passes to startGame).
- build menu: HUD bottom-left; category buttons have el.name
  `category-<cat>`, block tiles `block-<name>` (probe by walking
  __game.scene.root like w10v1-probe.js).
- control.pickBlock / placeAt(x,y) exist; real placement = mouse clicks at
  projected tile screen pos.
- schematics store starts EMPTY (localStorage only) → need to import one via
  in-game dialog (Import → clipboard → paste dialog; type base64 via
  dispatched KeyboardEvents) or capture via F+right-drag.

## Milestones

- [T0] Briefs read (W10-V1/V1b progress). This file created. Code recon done:
  rules dialog, MapPlayDialog rules flow, inputhandler placement/pause gates,
  PowerNode autolink, ForceProjector warmup, LogicDialog chrome, schematics
  store/import. Fork.msav parse next (find core + copper ore + coal).
