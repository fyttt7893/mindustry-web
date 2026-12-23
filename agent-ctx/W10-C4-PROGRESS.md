# W10-C4 PROGRESS — AI controllers batch 1 (G7)

## Task
Port Java `mindustry/ai/types/*` batch 1 to NEW `src/game/mindustry/ai/*.ts`:
DefenderAI, RepairAI, CargoAI, HugAI, BoostAI, FlyingFollowAI (+ SuicideAI if quick).
Survey existing controller wiring in `entities/unit.ts` (string-state controllers) +
`ai/pathfinder.ts`. Produce unit→AI mapping table + exact insertion diffs for
orchestrator (entities/unit.ts NOT owned).

## Ownership
- NEW files under `src/game/mindustry/ai/` ONLY.
- No edits to `entities/unit.ts`, `content/units.ts` etc. — diffs in report.

## Milestones

### M0 2025-06-24 — bootstrap
- Read W10-SHARED-BRIEF.md (incl. batch-2 addendum), W9-D2 G7 row.
- Java ai/types has 16 files; target batch = DefenderAI(46L), RepairAI(81L),
  CargoAI(179L), HugAI(62L), BoostAI(23L), FlyingFollowAI(61L), SuicideAI(105L).
- TS side: `src/game/mindustry/ai/pathfinder.ts` exists (859L). Next: survey
  unit.ts controller mechanism + read all 7 Java files fully.

### M1 2025-06-24 — survey complete
- Read fully: AIController.java (450L), FlyingAI, GroundAI, DefenderAI, RepairAI,
  CargoAI, HugAI, BoostAI, FlyingFollowAI, SuicideAI + Units.java helpers
  (invalidateTarget/closest/closestTarget/findDamagedTile) + BlockIndexer.getEnemy/getFlagged.
- unit.ts wiring: `controller: UnitControllerState` STRING union at L159/L228;
  `updateController()` switch at L926-935; waves.ts spawnEffect sets 'attack'
  (L591); inputhandler sets 'move'/'attack' for commanded units (L1847-50),
  'idle' for player unit (L1923). NO existing registry hook → create ai/index.ts.
- UnitType↔AI mapping (UnitTypes.java): crawler→SuicideAI(L653), oct→DefenderAI
  (L1534), quell→FlyingFollowAI(L4031), disrupt→FlyingFollowAI(L4136),
  renale→HugAI(L4306), latum→HugAI(L4325), manifold→CargoAI(L4569).
  RepairAI/BoostAI: no unit assigns directly (RepairAI = UnitCommand 'repair'
  fallback, BoostAI = RTS-only); porting anyway per mission.
- Available TS APIs: Groups.unit.closest/closestEnemy (no building scan — must
  add own closestTarget w/ building iteration over state.teams), Interval
  (world/building.ts), waves.getSpawns() (game/waves.ts, no cycle risk —
  verified all runtime import chains), Pathfinder.getField/getNextTile,
  World.raycast, Geometry.d4c, world.solid. Unit lacks: wobble(), prefRotation(),
  updateBoosting(), moving() (use vel.len()>0.1), canPass (reimplement),
  physicSize() (= hitSize*0.7 per unit.ts L1070).
- Cycle-safe import plan: unit.ts→ai/index→{aicontroller→waves/building/groups
  /pathfinder} — none import entities/unit.ts at runtime (all type-only). CargoAI
  tether (BuildingTetherc) does not exist on Unit → CargoAI no-ops until the
  cargo-loader block behavior (W10-B2 payloads) provides it; ported 1:1 anyway.

### M2 2025-06-24 — batch-1 controllers written (tsc-clean)
- NEW `ai/aicontroller.ts` (~700L): AIController base 1:1 (updateUnit template,
  updateWeapons w/ singleTarget + rotateBackTimer + bomberTarget, moveTo w/
  arrive+limit semantics, circleAttack, circle, pathfind, targetFlag(Active),
  targetAt [renamed from Java `target` — TS forbids field+method same name],
  closestTarget w/ building scan, getClosestSpawner via waves.getSpawns,
  findDamagedTile, invalidateTarget, closestScored w/ Sortf).
- NEW `ai/types/`: flying-ai.ts (FlyingAI + randomWaveAI rand), ground-ai.ts
  (GroundAI + stuck-anti-jam via getUnitAI), defender-ai.ts, repair-ai.ts
  (ConstructBuild skip via ConstructBlockDef), cargo-ai.ts (tether duck-type,
  takeItems/transferItemTo inlined from InputHandler.java L166-177/L247-258;
  Java quirk kept: findDropTarget `ignore` param unused), hug-ai.ts (raycast
  LOS + circle-at-hug-distance), boost-ai.ts (updateBoosting/canLand local
  helpers), flying-follow-ai.ts (following ring, fallback FlyingAI), suicide-ai.ts
  (raycast quirk: only d4c[0]=(x+1,y) ever checked — Java loop always returns
  on first iteration; conveyor/conduit exclusion via instanceof classes).
- NEW `ai/index.ts`: unitAiFactories registry (7 types), commandAiFactories
  (repair/boost for CommandAI batch 2), WeakMap state, assignSpawnAI /
  getUnitAI / runUnitAI / clearUnitAI.
- VERIFIED: `bun node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` —
  ZERO errors in src/game/mindustry/ai/** (pre-existing errors elsewhere:
  agent-ctx/tmp/font-probe.ts scratch, type/weather.ts (C2 mid-work) — not mine).
- TODO: self-review pass vs Java, wiring diffs for report, lint (max 2), report.

### M3 2025-06-24 — type-fix pass + self-review + lint CLEAN
- Found real tsc errors hidden by parse-broken sibling files (weather.ts mid-edit
  by C2): field/method name collisions (`target`, `fallback` → renamed methods
  `targetAt`/`fallbackController`), missing Vec2.setLength/limit (implemented as
  arc-exact helpers `setLength`/`limitVec` in aicontroller.ts — arc/util/math.ts
  not owned), `ItemModule.total` is a FIELD not method, Angles2.within vs
  withinAngle for angle checks, Teamc retyped as `Unit | Building` union.
- Fixed cargo-ai (takeItems null guard, findDropTarget(Item|null) — Java passes
  possibly-null item; Java's unused `ignore` param NOT filtered, matching Java),
  hug-ai (targetTileX/Y helpers take Teamc), flying-follow-ai (fallback rename).
- Re-verified: tsc (probe tsconfig excluding C2's broken weather.ts + scratch
  files): ZERO errors project-wide incl. all 12 ai/ files.
- ESLint scoped `eslint src/game/mindustry/ai/`: ZERO problems.
- FULL `bun run lint` (run #1 of 2): 0 errors, 1 warning — the warning is in
  type/weather.ts (W10-C2's file, not mine). My files: clean.
- unit.ts was edited by W10-F4 mid-session (now 1813L) — re-read and confirmed
  current insertion points: UnitControllerState L166, updateController L1082,
  remove() L918, read() controller L1719-1729, afterRead L1795-1803.
  waves.ts unchanged: spawnEffect L591, imports end L48.

### M4 2025-06-24 — DONE
- Final report written: agent-ctx/W10-C4.md (mapping table, exact wiring diffs
  for unit.ts L50/L166/L1082/L918 + optional afterRead L1802 hook, waves.ts
  L48/L591, cycle-safety analysis, remaining work).
- Deliverables: 11 new files, 1830 LOC, tsc-clean, lint-clean (full project
  lint: 0 errors / 1 foreign warning in C2's weather.ts).
- Session complete; remaining work listed in report §Remaining (wiring diffs
  for orchestrator, CargoAI tether dependency on W10-B2, G7 batch 2).
