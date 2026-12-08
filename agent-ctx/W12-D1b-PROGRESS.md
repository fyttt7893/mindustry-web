# W12-D1b Progress — finish evidence sweep (successor of W12-D1)

Task: capture the MISSING evidence D1 died before getting:
1. Serpulo Ground Zero in-game (loading, initial camera, scrolled views core/spawn/corners, minimap, wave/HUD)
2. Erekir Onset: initial view, power node connection lasers, plasma bore placement hover (dashed lines), existing bore mining
3. Build flow: category → picker → ghost valid/invalid → place → construction site
4. FPS overlay in-game
5. Cursor computed styles (menu hover / empty ground / building / ore / placing) — cursor.ts attaches to the CANVAS element (attachCursorElement(canvas), arc/graphics/cursor.ts L127-152)
6. Settings rows close-ups (vertical text offset complaint)

Known facts used:
- GZ ground truth (W12-D2): 256x256 WINTER map, snow/basalt/ice floors, 85.6% static walls (snow-wall 45.7%, dune-wall 22.7%, ice-wall 13.8%), 2195 snow-pine, core-shard @(129,55) EMPTY, spawn overlay @(135,230), viewpos start camera = tile (103.2, 45.9), waveTimer=false (countdown hidden in vanilla HUD), snowfall weather, limitMapArea (90,20,70x60).
- Onset: 512x512, player core-bastion @(276,107) EMPTY items, 5 world-processors, NO player power nodes pre-placed (enemy team-3 beam-nodes/plasma-bores at y=169-178 are OUTSIDE camera limit rect (224,67)-(313,146)) → power/beam evidence must come from player-built blocks (grant items via eval if needed, documented).
- Console errors recorded per screen below.

## Milestones
16:02:55 PAGE WEDGED after eval (for-in over game object). Waiting 30s then reload-once per protocol.
