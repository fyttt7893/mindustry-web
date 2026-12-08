# W10-A4a Progress — World Processor Runtime (fix track)

## Task
Make world processor (logic block) work end-to-end 1:1 with Java Mindustry v159.7:
- Pre-placed world processors on Erekir campaign maps (The Onset) with their logic code
- LExecutor ticking at Java cadence
- Tap → logic code editor dialog (minimal stub for batch-2 to replace)
- Save/load persistence of code
- LExecutor op coverage for vanilla Erekir sector logic

## Ownership
- `src/game/mindustry/logic/**`
- logic-category rows in `src/game/mindustry/content/blocks.ts`
- map-gen/loader worldProcessor placement (`src/game/mindustry/gen/**`, `io/**` — as needed for logic placement)
- NEW `src/game/mindustry/ui/dialogs-logic.ts`
- Do NOT touch: inputhandler.ts, hud.ts, dialogs-techtree.ts, unit.ts, research.ts, block.ts

## Milestones

### M1 — State read complete (files, not edits)
- Read `logic/{lparser,lexecutor,logic}.ts` (6.5k LOC): parser+executor+ALL 52 instructions & 53 statements ported. Op coverage COMPLETE vs Java (incl. privileged: setrule/spawn/fetch/getflag/setflag/cutscene/message/makemarker...).
- Read `world/blocks/logicblocks.ts` (LogicBuild/LogicDisplay/Memory/Message/Switch): updateTile accumulator loop 1:1; save format zlib config.
- Read `io/saveio.ts` (Save11 patches-after-content ✓), `io/mapio.ts`, `content/blocks.ts` L4785-4899 (logic rows all exist), `ui/blockconfig.ts` (pencil → "not available" stub), `ui/dialogs-editor.ts` (MapProcessorsDialog exists w/ world-processor list), `boot/launcher.ts`, `input/inputhandler.ts` tileTapped.

### M2 — onset.msav probe (agent-ctx/W10-A4a-parse-onset.ts, node tsx)
- The Onset = save v11, 512x512, contains **5 pre-placed world-processors** (299,127),(300,127),(301,127),(280,208),(281,208) with logic code (getflag/jump/setrule/setflag/spawn/fetch/sensor/stop/op div-min).
- Building chunk = rev byte 4 + readBase + [int len + zlib(code+links)] + int varcount + [str name + TypeIO obj]... + int memory + short ipt(priv) + tag/iconTag + waits + float accumulator (Java LogicBlock.java L785-917). Port currently drops everything after the zlib blob (chunk framing skips it) — works but loses @counter/ipt/tag/accumulator.

### M3 — ROOT CAUSE identified (why "world processor not done")
1. **`setLogicEnv` is NEVER called** — LExecutor runs on `defaultLogicEnv()` no-ops (dummy rules/world/units). All instructions parse but do nothing real.
2. **`logicVars` content constants never registered** — `@stell`, `@malis`, `@breach`, `@copper`, `@sharded` resolve to plain null vars (GlobalVars.init content section unported; logicids.dat never loaded; logicVars.update() never driven → @tick/@wave 0).
3. Tap → pencil shows "editor not available" (blockconfig.ts L303).
4. logicblocks.ts gaps vs Java: getLinkName wrong (`core_bastion1` vs `bastion1`); validLink missing worldProcessorPlayerLink/ConstructBuild checks; updateTile missing `disableWorldProcessors` gate; save tail (vars/ipt/tag/waits/accumulator) not read/written; version() missing.
5. inputhandler tileTapped missing `onConfigureBuildTapped` (link-tap) call — W10-A1's file, will note.
6. Unit.controller is a string state not a controller object → ucontrol inert (unit.ts owned by others; onset code doesn't use it — note for batch 2).

### M4 — Implementation plan
- NEW `logic/env-binding.ts`: initLogicEnv() (content constants + logicids.dat + setTeamProvider + setLogicEnv real adapters) + tickLogicEnv() (updateId-guarded logicVars.update).
- EDIT `world/blocks/logicblocks.ts`: tickLogicEnv() in updateTile; Java-exact getLinkName/validLink/disableWorldProcessors; full read/write tail w/ TypeIO; readCompressed link rename; onConfigureBuildTapped/shouldShowConfigure.
- NEW `ui/dialogs-logic.ts`: showLogicDialog(building) minimal editor (code textarea + save/close) 1:1 accessible() gating.
- EDIT `ui/blockconfig.ts` buildLogicConfig → showLogicDialog (small hook, file unowned this batch).
