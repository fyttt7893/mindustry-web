# W9-R2 — World/Building logic review (Task ID: W9-R2)

Read W9-SHARED-BRIEF.md first. You are agent 12 of 17 (review track: code never audited yet).

MISSION: Deep 1:1 review of world/building.ts (2069 lines) + world/block.ts (1599 lines) vs Java — these power block behaviors (construct/produce/rotate/accept items, power, liquids). The user suspects many files never completed 1:1 porting; these are the biggest unaudited logic files. Produce a gap table; FIX clear bugs (you own these two files).

OWNED FILES: src/game/mindustry/world/building.ts, src/game/mindustry/world/block.ts

REFERENCE: /home/z/mindustry-ref/mindustry/core/src/mindustry/world/Build.java (entity base — huge file, focus on: update loop, construct complete, item handling, power graph connect, proximity updates, draw/drawLight hooks), world/Block.java (init, requirements, place/removal, canPlaceOn, outputs, consume system basics), world/consume/** (if ported), world/modules/** for ItemModule/PowerModule parity (if in our port elsewhere, note).

STEPS:
1. Read building.ts + block.ts fully (they're big — read in chunks). Build a divergence table: method-by-method (exists in Java? ported? wrong?).
2. Prioritize gameplay-visible: BuildPlan execution (progress, requirements depletion), building rotation on placement, item transfer between buildings (acceptItem/hsndleItem), power production/consumption basics, building removal (deconstruct refunds).
3. FIX definite bugs (cite Java lines). Do NOT attempt full consume-system rewrite if missing — report it as a gap with a plan.
4. Verify E2E where possible: place a conveyor chain + drill (build input is being fixed by W9-A1 — if not yet working, verify via __game eval: programmatically create a building via world API and check it updates/produces).
5. bun run lint (your files), check dev.log.

DELIVERABLES: agent-ctx/W9-R2.md (gap table + fixes + remaining) + W9-R2-PROGRESS.md (append EVERY milestone — MANDATORY). Evidence W9-R2-*.png.
