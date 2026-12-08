# W10-B1 PROGRESS — Erekir heat economy (gap G5)

## Task summary
Port Mindustry v159.7 `world/blocks/heat/*` runtime to TS: HeatConsumer / HeatProducer /
HeatConductor / HeatBlock interfaces, wire Erekir heat blocks (heat-source, heat-conduit,
heat-router, heat-beam-node, heat-beam-tower, vent-condenser?, pyrolysis generator, flux
reactor, etc.) to real behavior + glow drawing.

## File ownership
- NEW: `src/game/mindustry/world/blocks/heat.ts`
- EDIT: `src/game/mindustry/content/blocks.ts` (heat rows ONLY)
- Read-only: everything else.

## Milestones
- [2026-06-10 M0] Brief read (W10-SHARED-BRIEF.md, W9-D2.md). Java heat dir listed: 4 files
  (HeatBlock, HeatConsumer, HeatProducer, HeatConductor). Next: read all 4 + ErekirBlocks heat
  section.
- [2026-06-10 M1] Java refs read. v159.7 reality (no ErekirBlocks.java — all in content/Blocks.java):
  HeatProducers: oxidation-chamber(5) electric-heater(3) slag-heater(8) phase-heater(15)
  heat-reactor(10,debug) heat-source(1000,sandbox) neoplasia-reactor(60, HeaterGenerator).
  HeatConductors: heat-redirector(3x3) small-heat-redirector(2x2) heat-router(3x3,splitHeat).
  HeatConsumers: HeatCrafter ×5 (atmo-concentrator 24, carbide-crucible 40, surge-crucible 40,
  cyanogen-synth 20, phase-synth 32), flux-reactor(VariableReactor maxHeat 150, instability),
  turrets afflict(20)/malign(144). NOTE: v159.7 pyrolysis-generator is a PLAIN ConsumeGenerator
  (no heat); beam-node/tower are POWER nodes (not heat) — mission text described the old beta.
  Core algorithm: BuildingComp.calculateHeat L412-464 (facing rule, contactPoints, split/3,
  cameFrom cycles, recursive cond.updateHeat per state.updateId).
- [2026-06-10 M2] Port surveyed: blocks.ts heat rows L1773-1957+2912-2951+4694 carry all stats;
  apply.ts attaches GenericCrafterBuild to the 5 HeatCrafters (L372) + PowerTurretBuild to
  afflict/malign (L427) AFTER content load (overwrites buildType), conductors/producers/flux/
  neoplasia are gap()d (default Building, dead). Building has proximity/relativeTo(Building
  float variant L580-589 = Java L536-545)/updateConsumption→updateEfficiencyMultiplier
  (efficiencyScale)/updateTile/noUpdateDisabled — all 1:1. state.updateId++ per tick (logic.ts
  L86). Wiring plan: pinHeatBuild() in heat.ts sets buildType via accessor (defineProperty) in
  blocks.ts heat rows so apply.ts attach() overwrites are absorbed (apply.ts NOT owned).
  Draw: Layer.blockAdditive=31 + drawZ()/flushZ() (graphics/layer.ts) for glow ordering;
  additive blend via batch.setBlendFunc(0x0302,0x0001,0x0001,0x0303) = arc Blending.additive.
  All heat sprite regions verified present in sprites.aatls (-top1/-top2/-heat/-glow).
  Next: write world/blocks/heat.ts.
