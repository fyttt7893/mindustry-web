# W10 Task Index (round 4) — 22 tasks, 2 batches

## Batch 1 (launched in parallel, 11 agents)
| ID | Track | Mission | Browser |
|---|---|---|---|
| W10-A1 | fix | Click-to-mine input (DesktopInput tap dispatch + tryBeginMine/tryStopMine/canMine) | no |
| W10-A2 | fix | Tech-tree connection lines 1:1 (ResearchDialog.drawChildren algorithm) | no |
| W10-A3 | fix | Tech-lock gating: build menu hides locked blocks in campaign; placement denied | no |
| W10-A4a | fix | World processor block: placeable, pre-placed in Erekir campaign maps, runs LExecutor, opens editor | no |
| W10-B1 | fix | Heat economy (HeatConsumer/Producer/Conductor + 9 Erekir blocks) | no |
| W10-C1 | fix | Shields + defense blocks (force/shield projector dome, shockwave, segment, build tower, radar) | no |
| W10-R1 | review | W9 input changes + inputhandler.ts vs Java InputHandler/DesktopInput | no |
| W10-R2 | review | research.ts + dialogs-techtree.ts vs Java TechTree/ResearchDialog | no |
| W10-R5 | review | dialogs-editor.ts (3,319 LOC, never reviewed) + dialogs-schematics.ts | no |
| W10-R6 | review | entities/unit.ts (6,257 LOC) vs Java UnitComp family | no |
| W10-D1 | investigate | Baseline screenshot sweep of all screens (BEFORE state evidence) | YES |

## Batch 2 (dispatched as batch 1 returns)
| ID | Track | Mission | Browser |
|---|---|---|---|
| W10-A4b | fix | LogicDialog editor UI 1:1 (syntax-highlighted code editor) | no |
| W10-B2 | fix | Payload blocks core (conveyor/router/source/void/deconstructor) | no |
| W10-B3 | fix | Erekir reactors + power diode + stack conveyor + mass driver | no |
| W10-C2 | fix | Weather runtime + fires/puddles | no |
| W10-C3 | fix | Physics push-apart + Predict.intercept + lineDamage | no |
| W10-C4 | fix | AI controllers batch 1 (Defender/Repair/Cargo/Hug/Boost/FlyingFollow) | no |
| W10-D2 | fix | DrawPart system batch 1 (RegionPart/FlarePart/HoverPart/weapons) | no |
| W10-D3 | fix | DrawBlock drawers batch 1 (top-12 by block count) | no |
| W10-R3 | review | W9-A6 styles + A5 names + A3 minimap vs Java | no |
| W10-R4 | review | W9-A8/R3 generators.ts rewrite vs Java generators | no |
| W10-V1 | verify | Final E2E verification of all W10 fixes (golden path + screenshots) | YES |

All agents: read `agent-ctx/W10-SHARED-BRIEF.md` first. Progress protocol mandatory.
