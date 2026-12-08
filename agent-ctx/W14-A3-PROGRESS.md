# W14-A3 Core Launch + Landing Animations — PROGRESS

## Task
Round-7 item 1: sector win → core LAUNCH cutscene (Java Control.java win/launch, Fx.launch,
announce); sector enter → core LANDING (Erekir landing sequence). 1:1 with Mindustry v159.7.

## Ownership
- game/logic.ts (win/launch/landing sections)
- game/control-equivalent code in src/game/mindustry/game/*.ts
- renderer cutscene wiring sections (graphics/renderer.ts)
- effects.ts Fx entries (launch/landing params)
- inputhandler/hud → REPORT PATCHES ONLY

## Milestones
- [pending] Java truth: Control.java win/launch sequence
- [pending] Java truth: Fx.launch params
- [pending] Java truth: landing sequence (playSector/landOn)
- [pending] Port implementation
