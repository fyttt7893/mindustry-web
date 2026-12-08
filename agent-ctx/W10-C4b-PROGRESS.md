# W10-C4b — AI controllers batch 2 (G7 continuation + G8) — progress

## Task summary
Port remaining AI controllers as NEW files under `src/game/mindustry/ai/`:
1. CommandAI (+UnitStance/UnitCommand semantics, formation seek, retargeting, command targets)
2. BuilderAI + unit build plans (G8) — plans live in `ai/plans.ts` side-module (WeakMap); unit.ts diff in report
3. LogicAI (world-processor ucontrol) — controller class + unit.ts hook documented in report
4. MissileAI + real MinerAI (ore-priority + deposit) — if time
5. Clear suicide-ai.ts L102 type error (Vec2.setLength); lint ≤2 runs

Ownership: `ai/**` ONLY (incl. ai/index.ts + ai/types/*). unit.ts/waves.ts/logic.ts diffs → report.

## File ownership
- NEW: `ai/types/command-ai.ts`, `ai/plans.ts`, `ai/types/builder-ai.ts`, `ai/types/logic-ai.ts`, `ai/types/missile-ai.ts`, `ai/types/miner-ai.ts`
- EDIT: `ai/index.ts` (register new factories), `ai/aicontroller.ts` (if shared helpers needed), `ai/types/suicide-ai.ts` (L102 fix)
- Report-only: `entities/unit.ts`, `game/waves.ts`, `logic/**` hooks

## Milestones
- [pending]
