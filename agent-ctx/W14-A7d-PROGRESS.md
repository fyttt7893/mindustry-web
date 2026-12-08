# W14-A7d icon fallback fix — PROGRESS

Task: FOCUSED RETRY of W14-A7/A7b/A7c. Predecessor A7c found ROOT CAUSE
(milestone 4): Block.icon() returns `block-<name>-full` with NO fallback
(block.ts L993-995); blocks without a `-full` atlas region (beam-node, beam-tower,
power-node family, walls, junction, router, combustion-generator, silicon-smelter,
graphite-press, mender, phase-wall/conveyor...) → findRegion fails → drawPlan early
return → placement ghost NEVER draws. Java resolves via UnlockableContent.loadIcon
chain (UnlockableContent.java L108-118): `-full` → `<name>-full` → `<name>` →
`block-<name>` → `<name>1`, resolved ONCE at load.

OWNERSHIP: world/block.ts icon resolution, inputhandler.ts drawPlan call-site (that
section ONLY), graphics/drawf.ts planRegion verify/wire. W14-A7 also landed
Drawf.planRegion (+31 lines) but never wired it.

Fix plan:
1. block.ts: Java loadIcon fallback chain, resolved once at load.
2. inputhandler.ts drawPlan: use resolved icon (check whether to use Drawf.planRegion).
3. Static verify: beam-node + power-node + wall + junction ghosts; regression on -full blocks.
4. Typecheck after each unit. NO browser.

## Milestones
- [m0] Brief + A7c progress read. Progress file created. Starting block.ts icon read.
- [m1] Java ground truth re-read: UnlockableContent.loadIcon (L108-118) — fullIcon =
  find(fullOverride, find("block-<name>-full", find("<name>-full", find(name,
  find("block-<name>", find(name+"1")))))), uiIcon = find("block-<name>-ui", fullIcon);
  Block.getPlanRegion (Block.java L881-883) returns fullIcon; drawDefaultPlanRegion
  (L856-868) draws getPlanRegion. Port Block.icon() (block.ts L993) = raw
  `block-<name>-full`, no fallback — confirmed. Drawf.planRegion exists (drawf.ts,
  A7's uncommitted +31 lines, ZERO call sites) but duplicated the whole chain
  per-frame (Java resolves ONCE).
- [m2] block.ts: icon() now resolves the loadIcon chain lazily-ONCE (memoized
  fullIconName; pre-atlas window returns uncached step-2 name — blocks are
  constructed before boot mounts Core.atlas). uiIcon getter now Java-correct:
  prefers `block-<name>-ui` (410 regions ship), falls back to the fullIcon chain
  (was returning fullIcon name). Consumers: drawPlan ghost, ConstructBlock build
  animation (buildblock L568/599, blockrenderer drawConstructPreview L2546/2552),
  database contentIcon fallback (dialogs-info L191), payloads, effects — all fixed
  by the one change. tsc clean.
- [m3] drawf.ts planRegion simplified to the Java getPlanRegion equivalent
  (thin `findRegion(block.icon())` — chain lives in block.ts, resolved once);
  inputhandler drawPlan L3839 wired to `Drawf.planRegion(block)` (A7's helper,
  now used). tsc clean.
- [m4] BUG CAUGHT by static trace: first impl overwrote a valid step-2
  `block-<name>-full` hit when a later bare/variant region also existed
  (scrap-wall→scrap-wall1, mechanical-drill/sorter/duo/scatter→bare — Java nested
  find keeps the FIRST hit). Fixed: chain.find() over the full 5-key array with
  `block-<name>-full` FIRST. tsc clean.
- [m5] ATLAS VERIFICATION (mirror of block.ts chain vs real sprites.aatls parse,
  /home/z/agent-tmp/verify2.mjs, 5143 regions — parse mirrors runtime
  region.ts parseAatls): 22/22 PASS. Fixed blocks: beam-node/beam-tower/
  beam-link/power-node/power-node-large/surge-tower/copper-wall/titanium-wall/
  junction/router/combustion-generator/silicon-smelter/mender/phase-wall/
  phase-conveyor → bare-name region (all exist) — ghost now draws. Regression
  blocks keep composed -full: mechanical-drill/sorter/duo/scatter/scrap-wall/
  conveyor/duct → `block-<name>-full` (step 2, first-hit). uiIcon resolves
  `block-<name>-ui` for all 22.
- [m6] Ghost static trace (drawPlan path): beam-node → not BaseTurretBlock →
  Drawf.planRegion → block.icon() → chain hit `beam-node` (memoized) →
  findRegion ≠ null → Draw.rect(pulsing mixcol, rotation*90 when rotate &&
  rotateDraw) → GHOST DRAWS. Same for power-node (`power-node`), copper-wall
  (`copper-wall`), junction (`junction`). Bonus verified fixed: ConstructBlock
  under-sprite (blockrenderer L2546 prev.icon()) + editor block list
  (dialogs-editor L3100 was SKIPPING blocks with null uiIcon — beam-node now
  resolves `block-beam-node-ui`).
- [m7] Known unfixed gaps (atlas-extraction, NOT this fix): spirit-fabricator,
  graphene-press, reinforced-junction, reinforced-duct-router have NO atlas
  region at any chain step — icon() keeps step-2 name → null, same as before
  (Java: error region, visually identical "no sprite").
- [m8] Final tsc: clean (only pre-existing skills/ + agent-ctx/ errors). No
   browser (per instructions — orchestrator live-verifies). Report written.

## Remaining work
- NONE in owned files. Cross-file note for orchestrator: item/liquid/unit icon()
  chains (types.ts `item-<name>`, units.ts `unit-<name>-full`) have the same
  no-fallback shape if any atlas gaps appear there (out of ownership; all item/
  liquid regions verified present by earlier waves).
