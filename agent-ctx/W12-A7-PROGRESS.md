# W12-A7 Progress — Ground Zero map load/render audit + fix

Task: round-6 complaint #9 — Serpulo chapter-1 "Ground Zero" differs almost completely
from vanilla. Audit launch path (dialogs-campaign L1170-1240 → startGame → MapIO.loadMap
→ world.loadMap → tile commit) + rules/spawn/camera application; fix in owned files
(maps/maps.ts, game/logic.ts, mindustry/io/*); report patches for dialogs-campaign.ts /
renderer.

Ownership: maps/maps.ts, game/logic.ts (sector bits), mindustry/io/* (map load path);
dialogs-campaign.ts via report patches only. NO browser use.

## Milestones

- [2026-06-14] Brief read. Starting investigation: D2 report status, launch path trace.
