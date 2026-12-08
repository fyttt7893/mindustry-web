# W10-B2 payload blocks — PROGRESS

Task: port payload block system core (gap G6a): PayloadBlock base, PayloadConveyor,
PayloadRouter, PayloadSource, PayloadVoid, PayloadDeconstructor. Payload = units/blocks
carried as cargo. Erekir unit progression depends on it.

Ownership: NEW `src/game/mindustry/world/blocks/payloads.ts` + payload rows in
`src/game/mindustry/content/blocks.ts` (payload rows ONLY). Read-only elsewhere;
cross-file one-liners go in the report.

## Milestones

- [boot] Read W10-SHARED-BRIEF.md incl. batch-2 addendum. Created this progress file.
  Starting Java ref survey: mindustry/world/blocks/payloads/*.java, entities/comp/PayloadComp.java,
  entities/payloads/*.java, Blocks.java payload section.
- [survey] Java refs read in full: Payload.java (interface + static write/read),
  PayloadBlock.java (PayloadBlockBuild state machine + blends + pushOutput),
  PayloadConveyor.java (step/timed move, clipRegion UV draw, unitOn push),
  PayloadRouter.java (sorted config, pickNext rotation search), PayloadSource.java,
  PayloadVoid.java, PayloadDeconstructor.java (accum buffer refund), UnitPayload.java
  (dump = spawn unit, draw = unit sprite), BuildPayload.java (wraps Building,
  place() = tile.setBlock). Note: all payload classes live in world/blocks/payloads/
  (there is NO entities/payloads dir; entities/comp/PayloadComp.java is the unit-carry
  side — out of scope for this task).
- [survey-port] Port state confirmed:
  * content/blocks.ts L4563-4729 already registers ALL payload rows as stat stubs
    (PayloadConveyorBlock/PayloadRouterBlock/PayloadDeconstructorBlock/PayloadSourceBlock/
    PayloadVoidBlock from blocks-def.ts L2629-2812). No buildType attached.
  * apply.ts L609-618 registers the payload family as gaps (console.debug only —
    apply.ts NOT owned; gap text stays stale, harmless like heat/defense batch-1).
  * Wiring pattern (from C1 defense, blocks.ts L2238-2323): import Build classes in
    blocks.ts, set `b.buildType = () => new XBuild()` inside the def closure. blocks.ts
    imports payloads.ts → no cycle (payloads.ts imports world/* + entities/* + core/*,
    none import content/blocks.ts; content/units.ts verified cycle-free).
  * Building base (world/building.ts): acceptPayload/handlePayload/getPayload/takePayload
    ABSENT on Building (payloads wave provides them) — my Build classes add them.
    payloadCheck/movePayload/dumpPayload(proximity variant) from BuildingComp.java
    L735/L825/L842 also absent → implement as module functions in payloads.ts.
  * Vec2 lacks approach/clamp(minx..)/setLength/isZero(margin); Mathf lacks slerp;
    Interp absent → local arc-exact helpers (arc Vec2.java L525/L318/L679, Mathf.java
    L455, Interp.java Pow/PowIn/ExpOut).
  * Unit (entities/unit.ts): no set(x,y)/tileOn/unloaded — assign fields directly,
    world.toTile for tileOn. Groups.unit.all iteration for Units.count.
  * UnitType.getTotalRequirements/getBuildTime NOT ported (content/units.ts owned by
    D2) → port-local in payloads.ts reading reconstructor ConsumeItems consumers +
    factory plans from blocks-def stats (Java UnitType.java L1311-1393).
  * Renderer: blockrenderer hasDrawOverride(build) dispatches behavior draw()s;
    world pass flips atlas regions each frame (renderer.ts setWorldFlip) so UV-subrect
    clipping (PayloadConveyor clipRegion) works with Java's linear UV formula.
  * io/entityio.ts exports unitClassId=254 (port-reserved) for UnitPayload write.
- [write] Creating src/game/mindustry/world/blocks/payloads.ts now.
- [write] payloads.ts CREATED (~2100 lines): Payload interface + writePayload/readPayload
  (save IO, unitClassId 254), UnitPayload (dump=spawn w/ Units.canCreate + solid/overlap
  checks, draw = outline/body/cell @elevation 0 + warning overlay), BuildPayload (wraps
  Building, place() = tile.setBlock + dropped, payloadDraw default), payloadBlends
  (PayloadBlock.java L51-73), pushOutput (L75-89), BuildingComp payload members
  (payloadCheck/movePayload/dumpPayloadToProximity/handleUnitPayload), PayloadBlockBuild
  (payVector/payRotation state machine, moveInPayload2/moveOutPayload/dumpPayload/hasArrived/
  drawPayload, exact write/read), PayloadConveyorBuild (step cadence from Time.time,
  checkBlocked/next computation in onProximityUpdate, UV clipRegion scroll draw with
  clipScratch, unitOn push, payloadDraw override), PayloadRouterBuild (pickNext rotation
  search, checkMatch, smoothRot, logic config rotation control, version 1 write/read),
  PayloadSourceBuild (spawns UnitPayload/BuildPayload, scl ramp draw, commandPos save),
  PayloadVoidBuild (moveInPayload(false)+efficiency>0 → delete + Fx.blastExplosion),
  PayloadDeconstructorBuild (accum float buffer refund with buildCostMultiplier/unitCost,
  rounding-error fixup, Drawf.construct approximation, sense(progress)).
  Local ports: unitTotalRequirements/unitBuildTime (UnitType.java L1311-1393, reads
  reconstructor ConsumeItems + factory plans), arc helpers (Vec2.approach/clamp/isZero,
  Mathf.slerp/slerpDelta, Interp.pow5/pow5In/exp5Out, Units.canCreate/count).
- [wire] content/blocks.ts payload rows wired (8 rows): payload-conveyor,
  reinforced-payload-conveyor → PayloadConveyorBuild; payload-router,
  reinforced-payload-router → PayloadRouterBuild (+config Block/UnitType + configClear);
  small-deconstructor, deconstructor → PayloadDeconstructorBuild; payload-source →
  PayloadSourceBuild (+config Block/UnitType + configClear); payload-void →
  PayloadVoidBuild. Import added after the B3 transport2 import (blocks.ts L204-216).
  NOT wired (later waves): payload-mass-driver, large-payload-mass-driver, constructor,
  large-constructor, payload-loader, payload-unloader.
- [verify] `bunx tsc --noEmit`: payloads.ts + my blocks.ts rows CLEAN (remaining tsc
  errors in the project are other batch-2 agents' in-flight files: ai/*, fires.ts,
  power2/transport2 rows, env-binding). dev.log tail clean (compiles OK, no TDZ).
- [lint] `bun run lint` (run 1 of 2): ONLY errors are OTHER agents' in-flight files —
  entities/unit.ts L1806 parse error (F4 owns), type/weather.ts unused-disable warning
  (C2 owns). payloads.ts + content/blocks.ts produce ZERO lint problems.
- [done] Final report written to agent-ctx/W10-B2.md (per-block table + Java citations +
  cross-file one-liners for blockconfig.ts UI dispatch, inputhandler.ts unit pickup,
  apply.ts gap list + Remaining for Constructor/mass-driver/loader/unloader/assemblers/
  PayloadComp). Task COMPLETE for the assigned scope (transport/deconstruct/source/void
  family, 8 blocks wired).
