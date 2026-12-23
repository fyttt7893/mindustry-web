# W10-D3 DrawBlock drawers — PROGRESS

## Task
Port DrawBlock drawer classes batch 1 from Java `mindustry/world/draw/*` to TS.
Factories currently render base sprite only (static crucible/reactor/plasma).

## Ownership
- NEW `src/game/mindustry/world/blocks/drawers.ts`
- Drawer wiring in `content/blocks.ts` rows that get drawers (own rows only).

## Milestones
- [t0] Created progress file. Reading brief + Java draw dir next.

- [m1] Survey complete. Java `world/draw/` has 37 files. Usage counts in Blocks.java:
  DrawMulti 40 (container), DrawRegion 35, DrawDefault 39, DrawTurret 14 (NOT mine — turrets),
  DrawLiquidTile 15, DrawGlowRegion 7, DrawLiquidRegion 6, DrawFlame 4, DrawWarmupRegion 4,
  DrawPistons 3, DrawBubbles/Cells/Weave/Spikes/CrucibleFlame/ArcSmelt/Cultivator/Fade/MultiWeave 1-2 each.
  DrawPlasma (ImpactReactor.java L34), DrawPower (Battery.java L41) wired in block classes, not Blocks.java.
  DrawFrames/DrawTurbines: ZERO vanilla usage (DrawTurbines doesn't exist in v159.7). Porting Frames (trivial) + skipping Turbines.
  DrawHeatInput/Output/Region already implemented in heat.ts (B1) as local fns — will be mirrored as drawer classes (see report note).
- [m2] Drawer→block map extracted (38 non-turret blocks, see report table). Key blocks:
  silicon-smelter/crucible, kiln (DrawFlame), phase-weaver (DrawWeave), plastanium-compressor (DrawFade),
  surge-smelter, pulverizer, separator/disassembler, spore-press, melter, cryofluid-mixer, silicon-arc-furnace
  (DrawArcSmelt), electrolyzer (DrawBubbles+DrawLiquidOutputs), slag-centrifuge (5×DrawGlowRegion),
  cultivator (DrawCultivator), vent/turbine-condenser (DrawBlurSpin), combustion/steam/differential/rtg
  generators (DrawWarmupRegion etc), impact-reactor (DrawPlasma), battery (DrawPower),
  chemical-combustion/pyrolysis (DrawPistons), flux/neoplasia (SoftParticles/Cells/Circles), heat blocks
  (CrucibleFlame, Spikes, MultiWeave, Particles, HeatInput/Output/Region), regen-projector (PulseShape/Shape).
- [m3] Port architecture decided: instance-level draw patch via buildType pin (pinDrawerBuild, mirrors
  heat.ts pinHeatBuild getter/setter pattern, absorb-setter when heat already pinned). Java GenericCrafterBuild.draw
  == drawer.draw(this) → full draw replacement incl. DrawDefault base region is 1:1. Renderer dispatch via
  hasDrawOverride(build) then switches to chain draw. Flux-reactor flash (VariableReactor L102-114) must be
  replicated after chain (heat.ts's copy is inside its own draw() which gets superseded).

- [m4] WROTE `src/game/mindustry/world/blocks/drawers.ts` (~1580 lines): DrawBlockLike + DrawerBuild
  (narrowed Building), DrawMulti, DrawDefault, DrawRegion, DrawFade, DrawFlame, DrawPlasma, DrawWeave,
  DrawMultiWeave, DrawCells, DrawBubbles, DrawCultivator, DrawPower, DrawPistons, DrawSpikes, DrawCircles,
  DrawArcSmelt, DrawCrucibleFlame, DrawGlowRegion, DrawWarmupRegion, DrawLiquidRegion, DrawLiquidTile
  (+ drawTiledFrames + fluid frames), DrawBlurSpin, DrawFrames, DrawParticles, DrawSoftParticles,
  DrawPulseShape, DrawShape, DrawLiquidOutputs, DrawHeatInput/Output/Region, attachDrawer() buildType pin
  (heat.ts pinHeatBuild pattern, absorb-setter for heat rows), fluxReactorFlash() (VariableReactor L102-114),
  tweak()/dr builders. Bit-exact arc.math.Rand (xorshift128+) local copy for particle seeds.
  Additive layers > Layer.block defer via drawZ; inline blend otherwise. Fixed DrawPower xscl precedence.

- [m5] WIRED 43 rows in content/blocks.ts (one attachDrawer line each, Java Blocks.java line cited;
  heat rows after pinHeatBuild so the drawer pin wins; cultivator/vent-condenser/heat-source
  "visual, skipped" comments replaced with real wiring). Import block added after the heat import.
  Rows: silicon-smelter/crucible, kiln, plastanium-compressor, phase-weaver, surge-smelter,
  cryofluid-mixer, melter, separator, disassembler, spore-press, pulverizer, silicon-arc-furnace,
  electrolyzer, cultivator, vent-condenser, atmospheric-concentrator, oxidation-chamber,
  electric/slag/phase-heater, heat-redirector (small), heat-router, carbide-crucible, slag-centrifuge,
  surge-crucible, cyanogen-synthesizer, phase-synthesizer, flux-reactor (+flash), neoplasia-reactor,
  heat-source, battery(+large), combustion/steam/differential/rtg generators, impact-reactor (after
  B3's buildType line), turbine-condenser, chemical-combustion-chamber, pyrolysis-generator,
  regen-projector. ImpactReactorBuild from B3's power2.ts has warmup/totalProgress → plasma animates.
