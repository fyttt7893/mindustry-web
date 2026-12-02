# W10-F8 — shield dome render fix (batch 6, fix track)

## Task
Force projector shield dome never renders in-browser (logic runs, draw() + drawShield()
instrumented as called, zero pixels, zero errors). Root-cause statically, fix 1:1 with Java
v159.7 ForceProjector draw/drawShield at Layer.shields, verify power-node auto-link +
BaseShield dome + shockwave rings draw paths, lint (max 2) + tsc clean.

## Ownership
- `src/game/mindustry/world/blocks/defense.ts` (draw paths)
- `src/game/mindustry/graphics/renderer.ts` (ONLY flush/order changes needed)
- `src/game/mindustry/graphics/blockrenderer.ts` (dispatch fix if that's the cause)
- `src/game/mindustry/content/blocks.ts` (ONLY force-projector/shield-projector rows if a def field is wrong)

## Milestones
- [T0] Read brief + skeleton. Traced all 5 suspect paths statically:
  blockrenderer.drawBlocks dispatch (cacheLayer normal + isCenter + hasDrawOverride → build.draw()
  CONFIRMED the main-pass caller; minimap does NOT call build.draw — texel updates only); layer.ts
  drawZ/flushZ/clearZ (single drainer at renderer L524, clearZ only on ResetEvent); Fill.poly at
  flush time (identical code path to working heat.ts consumers); Draw.color/setc/lerp + Team
  sharded color (ffd37f, alpha 1 — fine); Layer.shields=125 runs in flushZ (no high-z skip).
- [T1] Ran dead F8b agent's headless harness (agent-ctx/tmp/w10f8b-harness.ts, fixed aatls path):
  REAL modules, fake GL — dome quads EMIT correctly (3 fan quads, rgba(255,211,127,1), queuedZ=0).
  Wrote w10f8c-harness.ts using the REAL content pipeline (Items/Statuses/Liquids/Bullets/UnitTypes/
  Blocks.load() → real forceProjector def → REAL ForceProjectorBuild) + REAL renderer.draw() frame:
  **works** — buildType=ForceProjectorBuild, hasDrawOverride=true, dome quads emitted. The current
  tree renders the dome headlessly end-to-end.
- [T2] **ROOT CAUSE FOUND — the live evidence was misread.** The orchestrator session screenshots
  are in agent-ctx/W10-me-1{7..9}-*,W10-me-2{0..6}-*.png (Dec 2 20:01-21:11, F8b window). F8b's
  PNG analysis scripts (w10f8b-goldcount/hexshape/hexprofile/radial/diff) hardcode a 4-byte stride
  `(y*w+x)*4` but the shots are colorType 2 (RGB, 3 B/px) → every read was channel-misaligned
  garbage → "no gold dome". Correctly decoded (w10f8c-analyze.ts): W10-me-21-dome2/22-dome3 have
  **252,684 gold pixels** — a full hexagon of EXACTLY rgb(255,211,127) (sharded team color),
  ~754px wide, flat top edge ~358px = Fill.poly 6-side radius 101.7 at zoom≈3.7 — **THE DOME
  RENDERS**. me-23-noshield (drawShield "no-op'd") is byte-identical except 13 px → the no-op
  patch never affected the live instance (Fast-Refresh stale prototype) — dome still there.
  me-18/20 (earlier, "no dome") = projector unpowered at the time (radscl≈0 → realRadius≈0),
  consistent with the power-node confusion below.
- [T3] Power-node auto-link verified 1:1 vs Java PowerNode.java: getPotentialLinks (graphs set,
  sort PowerNode-first-then-distance, maxNodes cap, adjacency skip, insulated bresenham, circle×rect
  overlap) all match; content row maxNodes=10/laserRange=6 matches Blocks.java L2479-2485.
  "Node ~10 tiles from the core never auto-linked" is **correct vanilla behavior** — laserRange 6
  blocks = 48 world units; a core 10 tiles (80u) away is outside the circle×rect range (80−12 > 48);
  the adjacent node links (edge conduction + in-range laser). No `placerange` field exists in Java
  PowerNode (only multiplayer rules.placeRangeCheck — unrelated). placed() DOES run when placed
  while paused in this port (updateBuildPlans is not pause-gated; instantBuild path calls
  finishPlace→build.placed() directly) — autolink runs, no bug.
- [T4] BaseShield (shield-projector) + ShockwaveTower verified vs Java BaseShield.java L125-146 /
  ShockwaveTower.java L129-137: geometry/colors/layers 1:1 (sides 24 default, heat²-lerped square,
  6*potentialEfficiency, Time.time rotation). Found ONE real 1:1 gap: BaseShield drawShield misses
  Java's trailing `Draw.reset()` (L146) → batch color leaks gold after the dome callback. Fixing.

## Fixes
- renderer.ts: `flushZ()` moved from before drawFlying() to after the overlayUI pass — Java Layer
  order (Layer.java): flyingUnit=115 < overlayUI=120 < buildBeam=122 < shields=125 → the dome must
  draw OVER flying units and over the input overlays. Single-flush deviation for low-z entries
  (blockAdditive 31 heat glows etc.) documented in the file header + report (full fix needs a
  boundary-split flushZUpTo in layer.ts — not owned this batch).
- defense.ts: BaseShield drawShield — added the missing trailing `Draw.reset()` inside the queued
  callback (Java BaseShield.java L146).

## Verification
- [T5] Harness re-run after the renderer fix (w10f8c-harness.ts): frame OK, dome quads still
  emitted (rgba(255,211,127,1)), queue drained. Placement math double-checked vs Java:
  Block.offset = ((size+1)%2)*tilesize/2 (Block.java L761) → 3×3 offset 0 → build.x = center
  tile worldx = footprint center — port 1:1 (block.ts L1469), dome concentric with the block.
- [T6] `bunx tsc --noEmit` → 0 src errors. `bun run lint` (run 1 of 2) → clean exit 0.

## Remaining
- Single-flush deviation (see report): low-z zEntries (blockAdditive 31 heat glows, drawer
  overlays, effect-110 shockwave ring) flush after the flying/overlay passes instead of their
  Java layer; weather (130, drawn via drawOverlays) now renders under shields (125) when both
  active. Exact fix = boundary flushes; needs a `flushZUpTo(upTo)` API in graphics/layer.ts
  (NOT owned this batch) — patch text in W10-F8.md for the orchestrator.
- Java desktop renders the dome through effectBuffer + Shaders.shield (Renderer.java L372-376,
  shield.frag: 0.18 alpha fill + animated bands + opaque edge). Port draws the direct hexagon =
  Java's Shaders.shield==null fallback path 1:1; shader/FBO port is a follow-up (renderer wave
  shader infra).

