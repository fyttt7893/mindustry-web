# W10-C3 Progress — Unit physics (push-apart, crush, ram, stuck detection)

Task: Port unit collision physics + related damage fidelity from Mindustry v159.7 Java.
Gap G13 from agent-ctx/W9-D2.md.

## Ownership
- NEW file `src/game/mindustry/entities/physics.ts` (or `async/physics.ts`) ONLY.
- All hooks into unowned files (game loop, unit.ts) → exact insertion points in report `/home/z/my-project/agent-ctx/W10-C3.md`.

## Milestones
- [done] Read shared brief + batch-2 addendum.
- [done] Java sources read fully: async/PhysicsProcess.java (220L), async/AvoidanceProcess.java (113L), async/AsyncCore.java (93L), ClientLauncher.java L230-280 (asyncCore begin/end wrap), entities/comp/{TankComp,CrawlComp,UnderwaterMoveComp,SegmentComp,HitboxComp,UnitComp L477-480 collisionLayer, PhysicsComp mass}. Vars.java L121 unitCollisionRadiusScale=0.6.
- [done] Verified: crush in v159.7 = BUILDING damage only (TankComp L60-97 crushFragile d8 + crushDamage×crushDamageMultiplier×unitDamage; CrawlComp L81-83 no multiplier). NO unit-vs-unit crush. "Ram" = UnitStance.ram AI stance in CommandAI L254-296 (charge-through behavior, no collision damage) → C4 territory, noted.
- [done] GroundAI.java L14-85 stuckTimer read (stuckRange=tilesize*1.5, threshold=max(1,range*2/speed), propagation to nearby GroundAI units at threshold cross; feeds pathfind avoidance).
- [done] Port state mapped: game loop = game/logic.ts update→updateEntities (state.updateId++ L86); frame chain in boot/launcher.ts L447-456 (input→control→logic→sound). Unit.ts has mass()=hitSize²π, move(cx,cy) w/ solidity, floorSpeedMultiplier, isGrounded. UnitType (content/units.ts) HAS physics/allowLegStep/legPhysicsLayer/crushDamage/crushFragile/crawlSlowdown(+Frac)/entityComponents('Tankc'/'Crawlc') — data side complete. Block has crushDamageMultiplier/crushFragile/unitMoveBreakable. Groups.unit.nearby(team,x,y,SIZE=fullwidth). behavior-bridge: runEffect/playSound/chanceDelta/lerpDelta wired. state.isPlaying getter = Java isPlaying.
- [done] WROTE src/game/mindustry/entities/physics.ts (~600L): collisionLayer, spatial-hash push-apart (exact Java math: radius=hitSize×0.6, mass-ratio split, scl=1.25, exact-zero→random dir, collided one-pass skip in insertion order), tank update (crushFragile d8, crush damage w/ multiplier+speedMultiplier bonus+unitDamage, wall slowdown, treadTime), crawl update (crush, vanilla cx²+cy²<=radius quirk kept, crawlDust, lerpDelta slowdown, 0.75 deep-ratio drown gate), GroundAI stuck machine + propagation, deconstructFinish (breakEffect+sound+BlockBuildEndEvent+tile.remove). Lifecycle self-subscribed to WorldLoadEvent/ResetEvent (AsyncCore.java L25-38).
- [done] VERIFIED: `bunx tsc -p tsconfig.json --noEmit` → 0 errors in physics.ts (only project errors = other agent's agent-ctx/tmp/font-probe.ts). `bun run lint` (run 1/2) → only error is W10-C2's type/weather.ts L576 (in-flight, not mine). Static math check: two overlapping units separate 80% of overlap per frame (geometric convergence), identical to Java numbers.

## Insertion points (for orchestrator; files I do NOT own)
1. REQUIRED boot/launcher.ts: import + one call after `logic.update();` (L450) — see W10-C3.md.
2. OPTIONAL unit.ts (F4): markUnitWalked in moveAt/approach; unitSlowdown × floorSpeedMultiplier L341.

## Remaining work
- Wire the launcher insertion (orchestrator) — until then physics.ts is dormant dead code (compiles clean).
- AvoidanceProcess (unit-avoidance flow fields) NOT ported — requires pathfinder support; belongs with C4/AI wave (pathfinder.ts header lists avoidance as unported).
- C4: GroundAI should drive updateGroundStuck(unit, moved) with the real `moved` flag + isGroundStuck() as pathfind avoidance arg.
- D2: treadTime(unit) accessor ready for tread animation.
- F4: drownFloor(unit) accessor ready for when drowning is implemented (port has only the drownTime field today).
