# W10-B1-R2 PROGRESS — finish heat wiring (resume of W10-B1)

## Task summary
W10-B1 wrote `src/game/mindustry/world/blocks/heat.ts` (34KB) but ran out of session before
wiring it. This agent: (1) verify/finish heat.ts against Java `world/blocks/heat/*` +
`BuildingComp.calculateHeat` semantics, (2) wire heat.ts into `content/blocks.ts` heat rows
with accessor pattern so apply.ts attach() overwrites are absorbed, (3) verify no import-cycle
TDZ boot crash, (4) static end-to-end walkthrough (electric-heater → heat-conduit →
carbide-crucible chain), (5) lint (max 2), report.

## File ownership
- `src/game/mindustry/world/blocks/heat.ts` (finish/fix)
- heat rows ONLY in `src/game/mindustry/content/blocks.ts`
- Everything else read-only; cross-file one-liners in report.

## Milestones
- [2026-06-10 M0] Brief + W10-B1 progress read. Key M1/M2 facts: v159.7 HeatProducers
  oxidation-chamber(5)/electric-heater(3)/slag-heater(8)/phase-heater(15)/heat-source(1000)/
  neoplasia-reactor(60); conductors heat-redirector/small-heat-redirector/heat-router(splitHeat);
  consumers atmo 24, carbide 40, surge 40, cyanogen 20, phase-synth 32, flux-reactor maxHeat 150,
  turrets afflict 20/malign 144; pyrolysis is PLAIN ConsumeGenerator (no heat). Wiring plan:
  pinHeatBuild() defineProperty accessor. Next: read heat.ts.
- [2026-06-10 M1] heat.ts (933 lines) fully read + verified line-by-line against Java:
  calculateHeat L412-464 (facing rule/contactPoints/split-3/cameFrom/hack) 1:1 incl. positive
  Mathf.mod + Java % parity; HeatConductor/HeatProducer/HeatCrafter/HeaterGenerator/
  VariableReactor/Turret heat sections all match; approachDelta double-delta quirk preserved
  (arc Mathf.approachDelta × delta() — verified arc L420-422); Blending.additive constants
  verified (arc Blending.java L8); duck-check heatProducerOf correct (TurretBuild.heat is a
  number field L436 → turrets never read as producers, matches Java instanceof).
  Port API existence verified: relativeTo(Building) building.ts L575-592 (byte semantics 1:1),
  proximity, state.updateId (game/logic.ts L86 ++), Draw.color/alpha/colorLerp/rect, batch
  setBlendFunc/blend, Layer.blockAdditive=31 + drawZ/flushZ, Damage.damage(null,...) 5-arg,
  LAccess.heat, Fx.fluxVapor/bigShockwave, Interval(get2 bounds), Timers.dump=0 + Block
  timerDump → block.timers≥1 (no ensureTimers needed for gap()d producers; crafters/turrets
  still get ensureTimers from apply.ts attach since only buildType setter is absorbed).
  Import-cycle audit: blocks.ts → heat.ts → {blocks-def, production, powerblocks, turrets,
  building→world→generators→blocks.ts (cycle)} — cycle already exists today via defense.ts
  (same shape); heat.ts top-level reads only Vars.tilesize (plain number prop, core/vars.ts
  L278, same pattern as powerblocks.ts L42/turrets.ts L78 which already boot) + Color consts.
  NO TDZ risk. ONE deviation fixed: VariableReactorBuild.updateTile early return after kill()
  (Java continues frame) — removed.
- [2026-06-10 M2] WIRING. blocks.ts heat rows carry all stats already (atmo L1782, oxidation
  L1798, electric L1815, slag L1827, phase L1841, redirector L1850, small-redirector L1858,
  router L1867, carbide L1882, surge L1909, cyanogen L1926, phase-synth L1941, heat-reactor
  L1957, flux L2946, neoplasia L2960, afflict L4075 (heatRequirement 20), malign L4206 (144),
  heat-source L4731). apply.ts overwrites buildType for the 5 HeatCrafters (L374-377) and
  afflict/malign (L429-432) → pinHeatBuild accessor absorbs; conductors/producers/flux/
  neoplasia are gap()d L591-599 (stale console notes — apply.ts not owned, report item).
  DONE: import block added after defense import (now L189-199) + 18 pinHeatBuild one-liners.
  heat.ts fix: VariableReactorBuild.updateTile no longer early-returns after kill() (Java
  VariableReactorBuild.updateTile L87-89 has no return; totalProgress/effect still run).
- [2026-06-10 M3] VERIFIED. tsc --noEmit: zero errors in src/** (only pre-existing junk in
  agent-ctx/tmp/font-probe.ts). dev.log: clean compiles, GET / 200. bun run lint: CLEAN (1 run).
  Static walkthrough (bun scratch sim, formulas transcribed from heat.ts calculateHeat):
  electric-heater(2×2,3)→carbide(3×3): facing rule (2+2)%4==0 ✓, contact=2, heat=3/2×2=3,
  efficiency=3/40=0.075 ✓ vanilla; oxidation-chamber(3×3,5)→carbide: 5/3×3=5 (×8=40=100%);
  redirector passes heat/3×3=full through facing side only; router(9,split): arrow+2 side
  sides get 9/3=3 each, BACK side (input, relativeTo==rotation) excluded ✓; neoplasia(5×5,60)
  →afflict(4×4): 60/5×4=48≥20 → full efficiency. All match Java BuildingComp L412-464.
  Router semantics NOTE (verified vs DrawHeatOutput rotOffset -1/0/+1): router arrow side
  = OUTPUT, back = input (Java "routers must face away" = away from their heat source).

## Remaining work
None in owned files. Cross-file notes for orchestrator (in report):
- apply.ts L373 comment + L591-599 gap() entries stale (heat now wired).
- production.ts header L11-13 "heat input treated as satisfied" deviation note stale.
- DrawBlock decorative drawers (particles/circles/cells/weave/flame/ventglow) approximated
  (gap V2); Puddles skipped (gap G12); consumer heat bars not ported (UI pass).
