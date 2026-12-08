# W16-A7 PROGRESS — Erekir core-unit beams + mine/build exclusivity

Task: R9-6 — (a) while core unit mines, build plans not executed (Java task exclusivity);
(b) core unit must render beam/light toward build target (and ore while mining).

## Plan
1. Read Java refs: CoreBlock.java (CoreUnit + AI), Unit.java buildBeam draw, Drawm.buildBeam,
   ErekirUnitTypes (core unit type), InputHandler.tryBeginMine path.
2. Locate port equivalents: src/game/mindustry/world/blocks/storage.ts, entities/** units,
   graphics/** draw helpers.
3. Reproduce current behavior live (Erekir sandbox, desktop + mobile).
4. Port fixes 1:1; verify with screenshots + probe.

## Findings
(append below as landed)

