# W14-F6 PROGRESS — visibility/fog-radius/consumer patches (fix track)

## Task queue (from orchestrator dispatch)
1. D4-B1 wasVisible never set true → all wasVisible-gated FX dead (blockrenderer.ts)
2. D4-B2 CoreBlockDef.fogRadius=0 vs Java core reveal formula (blocks-def.ts)
3. D4-B3 BaseTurretBlock missing range/tilesize×mult fogRadius init (blocks-def.ts)
4. R5-F3-1 repair-point/repair-turret conditional power consumer (consumer system + blocks-def)
5. F4 leftover: sublimate ConsumeLiquidFilter 18/60 drain (apply.ts/blocks-def)
6. Optional: R5-A3-1 wallDrop solid gate; R5-A3-6 double landing sound (verify first); R2c safe INFOs

## Ownership
graphics/blockrenderer.ts · content/blocks-def.ts · world/blocks/ · consumer system · apply.ts

## Milestones
- [x] Read W14-SHARED-BRIEF.md + W14-D4.md + W14-R5.md + W14-F4.md (+PROGRESS)
- [x] **B1 APPLIED** (blockrenderer.ts drawBlocks): `build.visibleFlags |= 1 << pteam.id; if (!build.wasVisible) build.wasVisible = true;` at the top of the build!==null section (Java BlockRenderer.java L737-746). Port has no FogControl → visible always true; shadow/minimap/recache first-visible hooks documented as fog-transition-only concerns (port refreshes via TileChange events). Was-visible FX now live: drill steam, crafter updateEffect, WallCrafter, BurstDrill, BeamNode, drawOverlapCheck brackets. tsc: 0 src errors. Report patch (inputhandler.ts NOT mine): respawnAt Fx.spawn gate `if (core.wasVisible) Fx.spawn.at(x, y)` (CoreBlock.java L98-100).
- [x] **B2 APPLIED** (blocks-def.ts CoreBlockDef): removed ctor `fogRadius = 0`; new `init()` — `lightRadius = 30 + 20*size; fogRadius = max(fogRadius, trunc(lightRadius/8*3) + 13); emitLight = true` (Java CoreBlock.java L154-161, runs before super.init() so the hasFogRadius flag + lightClipSize see final values; bastion→46, shard→39, nucleus→54). emitLight has no renderer consumer yet (lightClipSize only) — no visual change today. tsc clean.
- [x] **B3 APPLIED** (blocks-def.ts BaseTurretBlock): new `init()` — `fogRadius = max(Math.round(range / Vars.tilesize * fogRadiusMultiplier), fogRadius)` (Java BaseTurret.java L59; Mathf.round ≡ Math.round for these small positives). placeOverlapRange line NOT ported — port validPlace lacks Build.java L268 placeRangeCheck gate (documented for a placement-fidelity batch with Turret.java L212-214). tsc clean.
- [x] **R5-F3-1 APPLIED** (block.ts + blocks-def.ts + apply.ts):
  - block.ts: NEW `ConsumePowerCondition extends ConsumePower` (Java ConsumePowerCondition.java — requestedPower = cond ? usage : 0; inherits efficiency=power.status + powerUse stat display) + `Block.consumePowerCond(usage, cons)` (Java Block.java L1151-1155).
  - blocks-def.ts RepairTurretBlock.init(): `consumePowerCond(powerUse, e -> e.target != null)` (Java RepairTurret.java L88-89; target read structurally — no content→world/blocks import) + `updateClipRadius(repairRadius + tilesize)` (L90). Unpowered repair points no longer repair (efficiency=power.status); powerUse stat row now appears; conditional draw (0 while idle) rides the existing power.ts requestedPower path.
  - apply.ts: repair-point/repair-turret attach drops forced `hasLiquids: true` — Java sets hasLiquids only when acceptCoolant (repair-turret, via its ConsumeCoolant consumer apply()); fixes repair-point phantom liquids module + DB liquid row AND repair-turret liquidCapacity 10→96 (Java Block.java L1415-1424 auto-compute was short-circuited by attach's capacity=10 fallback).
  - tsc clean. NOTE: Java RepairTower (unit-repair-tower) has NO power at all — port attach still forces hasPower:true (pre-existing, LOW, no consumer → no behavior effect).
- [x] **F4 sublimate liquid consumer APPLIED** (block.ts + blocks-def.ts + apply.ts):
  - block.ts: `Consume.noStatDisplay = false` flag (Java anonymous empty-display overrides: LiquidTurret.java L53-55, ContinuousLiquidTurret.java L50-52).
  - blocks-def.ts: NEW `ConsumeLiquidAmmoDef extends ConsumeLiquidFilterDef` (noStatDisplay + optional multiplier = 1/ammoMultiplier of current liquid — Java ContinuousLiquidTurret.java L38-53 anonymous class).
  - apply.ts sublimate: `consume(ConsumeLiquidAmmoDef(ammoLiquids, 18/60, ammoMultiplierOf))` — sublimate now DRAINS ozone while firing (0.3/tick × 1/1.2 for ozone, 0.3 for cyanogen), ContinuousLiquidTurret.java L38-53. Was unported (W14-F4 Remaining 1).
  - BONUS FIX (same Java cite): wave/tsunami consumer switched to ConsumeLiquidAmmoDef + `.setUpdate(false)` — Java LiquidTurret.java L44-56 has EMPTY update() (port DRAINED 1 liquid/tick while shooting/reloading = double drain with useAmmo) and EMPTY display(). tsc clean.
  - REPORT PATCH (dialogs-info.ts NOT mine — for orchestrator): consumerDisplay() needs `if (cons.noStatDisplay) return;` as its first line, else wave/tsunami/sublimate DB keep an input-liquid row vanilla doesn't show (pre-existing for wave/tsunami, new for sublimate).
- [x] **Optional leftovers DONE**:
  - R5-A3-1 APPLIED (launchanim.ts L647-651): wallDrop gains Java's `block.solid` gate (Tile.java L574-579: `block.solid ? (block.itemDrop ?? wallOre branch) : null`).
  - R5-A3-6 VERIFIED-RESOLVED (no edit): `coreLand` plays ONLY in launchanim.ts L194 (the landing cutscene's own sound); inputhandler respawnAt's invented coreLand play was already removed (W14-A3b P2, comment at L3355-3357). No double landing sound in-tree.
  - R2c INFO items (turrets.ts unless noted):
    - senseObject currentAmmoType ×3: ItemTurretBuild (ItemTurret.java L115-119, peek entry item), LiquidTurretBuild (L83-87, liquids.current() unconditional), ContinuousLiquidTurretBuild (L96-102).
    - PowerTurretBuild.sense (PowerTurret.java L34-40): ammo→power.status, ammoCapacity→1. `heat` case NOT ported — needs the turret HeatConsumer system (Turret.java L295-296/L538-539 heatReq/sideHeat/calculateHeat; afflict's heatRequirement=20 is def-only in the port) → documented as remaining.
    - Turret.java L580 NaN-recovery guard `if (Number.isNaN(turRotation)) turRotation = 0` in the AI branch (L563 reloadCounter guard was already present at port L849).
    - ContinuousLiquidTurretBuild acceptItem(false) + acceptLiquid (ContinuousLiquidTurret.java L137-148 — same 1/ammoMultiplier+0.001 switch rule as wave, T10 pattern).
    - ItemTurretBuild.handleItem Trigger events (ItemTurret.java L158-164): flameAmmo (pyratite) + resupplyTurret (empty turret) fire BEFORE ammo is added — wires the tutorial/objective triggers (port Trigger enum already had both).
    - parallax retargetTime=5 ticks (TractorBeamTurret.java L87): TractorBeamTurretBlock gains `targetInterval = 5` mapping (port runs tractor retarget through TurretBuild's target timer; Java uses retargetTime unconditionally). The "coolant efficiency ramp" R2c item is DORMANT in vanilla (parallax has NO coolant consumer — the inline coolant branch at TractorBeamTurret.java L92-103 never runs; the coolantMultiplier block-field mutation quirk is latent) → documented, no edit.
    - segment (PointDefenseTurret): already has its own timerTarget wiring in defense.ts — untouched.
- [x] tsc after every patch: 0 errors in MY files. NOTE: concurrent agents' in-flight errors exist (font.ts Word/runInk — A2c; game/fogcontrol.ts + graphics/fogrenderer.ts — the fog G1/G3 agent, files created 14:56-14:57 DURING my run). My blockrenderer B1 is the wasVisible/visibleFlags SET the fog agent's G4 gate should wrap with `visible = build === null || !build.inFogTo(pteam)` — coordinate.
- [x] lint ONCE: exit 0 (clean).
- FINAL REPORT: agent-ctx/W14-F6.md
