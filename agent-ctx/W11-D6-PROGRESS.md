# W11-D6 PROGRESS — next-wave gap table (REPORT ONLY)

Mission: updated master Java-port gap table for W12+ (LANDED/REMAINING/PRIORITY + top-10).
Ownership: NO source edits. Output: agent-ctx/W11-D6.md (~120 lines max).

## t0 Setup
- Read W11-SHARED-BRIEF.md (all 4 batch addenda), W9-D2.md (master gap table), W10-SUMMARY.md.
- W11 batch-4 reports (A7d/A6d/A1d/F4/A8d/V1/R7) not yet on disk — will treat batch-3 addendum
  outcome + A1c/A7c/A6c progress tails as latest truth, and mark batch-4 items as "in flight".

## t1 Inventory + diff
- TS: 144 files / 138,279 LOC (W9: 106/107,098). New dirs: ai/types ×13, world/blocks 17 files.
- Java ref: 807 files / 168,547 LOC. Raw class-absence: 138/807 (17%) vs 240/713 (34%) at W9.
  Absent lists captured per package (entities 34, ui 26, world 22, maps 13, graphics 11, net 10, type 8, io 4, game 3, ai 2).
- KEY FINDING: apply.ts gap() registry (43 rows) ~20 STALE — blocks.ts wires ForceProjector/BaseShield/
  Shockwave/Radar/PointDefense/BuildTurret/StackConveyor×2/MassDriver/Impact/PowerDiode/HeatConductor×3/
  VariableReactor/HeaterGenerator/PayloadConveyor/Router/Source/Void/Deconstructor families; gap() only logs,
  so runtime OK but reporting dishonest. Real remaining gap rows: assemblers, constructor, cargo, payload-loader/
  unloader/mass-driver, canvas, launch pads, incinerators, shielded-wall, shock-mine, blast-door(approx),
  sublimate/lustre/parallax(approx), duct-unloader(approx), regen-projector(approx), illuminator(OK).
- Verified present now (was gap in W9): weather sound loop (weather.ts L558 soundLoop), KeybindDialog name,
  Save4-13 classes in saveio, AttackIndicators.ts, mapobjectives+dialogs-messages+buildblock all imported/wired.
- Verified absent/comment-only: AssemblerAI, PrebuildAI (builder-ai.ts comments), stance UI (hud.ts 0 matches),
  FogControl/FogRenderer, Universe (types.ts comment only), LegsComp family, LightRenderer/OverlayRenderer,
  ChildComop, Save1-3 (canyon v2 unplayable, R4-D4).

## t2 Verification
- bunx tsc --noEmit: src/game 0 errors (only agent-ctx scratch scripts fail). dev.log GET / 200. No source edits (git status: only agent-ctx + tool-results changes).

## t3 Final report written
- agent-ctx/W11-D6.md (~120 lines): LANDED (10 systems) / IN-FLIGHT (batch-4 ×7) / REMAINING (G1-G8, V1-V7, U1-U6, housekeeping) / TOP-10 with Java LOC + visibility + deps.
