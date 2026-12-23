# W9-R3 — Map generator review + fixes (Task ID: W9-R3)

Read W9-SHARED-BRIEF.md first. You are agent 13 of 17 (review track: code never audited yet).

MISSION: Deep 1:1 review of src/game/mindustry/gen/** (map generators) vs Java — the user's map rendering complaints ("诶里克尔的喷口等") may partly stem from generators placing wrong content: vents missing/wrong, ore distribution, rivers, Erekir terrain layout. Review + fix generator fidelity.

OWNED FILES: src/game/mindustry/gen/** (all files there)

REFERENCE: /home/z/mindustry-ref/mindustry/core/src/mindustry/maps/generators/** (all generator classes), mindustry/maps/Map.java + maps/generate/Generate.java (the per-planet generation entry: ore/vent/scatter/painting steps), content/SerpuloGenerators? — search for planet generator bindings (Planets.java → generator field; ErekirPlanetGenerator, SerpuloPlanetGenerator in mindustry/maps/generators/ or mindustry/content/).

STEPS:
1. List gen/** files; read fully. Map each to its Java counterpart.
2. Compare generation steps for key maps (Wasteland/Ancient Caldera = Serpulo; Erekir maps e.g. "caldera" or stained variants): ore patches (count/size/distribution), vents (Erekir: arkycite vents — placed? which block?), floor painting order, wall scatter, rivers (Serpulo maps), spawn/core placement.
3. FIX definite divergences (cite Java lines). The Vent block on Erekir: check the generator's vent step + the block name it places (Java: vents are environment blocks placed by generator; our W9-A8 agent fixes their RENDERING — you fix their PLACEMENT; coordinate via reports, you own gen/** only).
4. Verify E2E: agent-browser (session W9-R3): generate/load maps, screenshot ore fields + vent areas, compare vs Java expectations (use W8 evidence agent-ctx/W8-D2-*.png for prior ore work on Serpulo).
5. bun run lint (your files), check dev.log.

DELIVERABLES: agent-ctx/W9-R3.md (gap table + fixes + remaining) + W9-R3-PROGRESS.md (append EVERY milestone — MANDATORY). Evidence W9-R3-*.png.
