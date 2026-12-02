# W9-A8 — Map/world rendering: Erekir vents etc. (Task ID: W9-A8)

Read W9-SHARED-BRIEF.md first. You are agent 8 of 17.

MISSION: Fix world rendering issues ("地图渲染的问题还是很大（诶里克尔的喷口等）"). Focus: Erekir planet maps — vents (steam vents/arkycite vents), Erekir terrain (arkycite floor, beige/stone tiles blends, boulders), plus general remaining issues: floor edge blending correctness, wall shadows, ore visibility. W8-D2 fixed batch color-args bug; W8 fixed ores on Serpulo; don't regress those.

OWNED FILES: src/game/mindustry/graphics/renderer.ts, src/game/mindustry/graphics/blockrenderer.ts, src/game/mindustry/world/tile.ts (render-related only; gen/** belongs to W9-R3)

REFERENCE: /home/z/mindustry-ref/mindustry/core/src/mindustry/graphics/RenderBlocks.java or BlockRenderer.java + renderer classes in mindustry/graphics/; world/Tile.java draw paths; blocks/Blocks.java + environment blocks (vent/arkyctic stone) in mindustry/content/; Java world/edges & floor blending (Floor.java, Generate.java).

STEPS:
1. Read renderer.ts + blockrenderer.ts fully; find how environmental blocks (vents, boulders, walls) and floor blends are drawn.
2. Reproduce: agent-browser (session W9-A8): Custom Game → choose an EREKIR-planet map (map cards: find one with erekir planet — probe or iterate maps; Erekir maps include "caldera"/stained-... names; alternatively any map where vents appear). Screenshot vents area closeup + zoomed out terrain. Compare to Java's look (vent = animated steam vent sprite on dark rock; arkycite = teal liquid-ish floor).
3. Fix vent rendering (block sprite + animation frame cycling if Java has it — check Vent class in Java: mindustry/world/blocks/environment/Vent.java or similar), boulders, floor blends on Erekir tiles, any missing environment blocks.
4. Also verify Serpulo maps didn't regress (Ancient Caldera screenshot).
5. z-ai vision before/after verdicts. 6. bun run lint (your files), check dev.log.

DELIVERABLES: agent-ctx/W9-A8.md + W9-A8-PROGRESS.md (append EVERY milestone — MANDATORY). Evidence W9-A8-*.png.
