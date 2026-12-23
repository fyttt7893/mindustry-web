# W10-B3 PROGRESS — Erekir power + transport blocks (G4 family)

Task: port impact reactor, flux reactor (VariableReactor — coordinate w/ B1-R2 heat),
neoplasia reactor, power diode, stack conveyor, mass driver. 1:1 with Java citations.
Priority if too large: impact reactor → diode → stack conveyor → mass driver → neoplasia.

## Ownership
- NEW `src/game/mindustry/world/blocks/power2.ts` (or transport2.ts) — my files.
- My rows only in `src/game/mindustry/content/blocks.ts`.
- No edits to shared files outside my rows.

## Milestones

### M0+M1 — survey done (2026-01-XX)
- Java read: ImpactReactor.java (136 L), PowerDiode.java (84), StackConveyor.java (405),
  StackRouter.java (95), MassDriver.java (381), MassDriverBolt.java (105), Autotiler.java
  (blend bits/transformCase L101-161, blendsArmored/notLookingAt/lookingAtEither L197-236),
  PowerGenerator.java (explosion model L108-142), DrawPlasma.java, Blocks.java rows
  L2083/L2166/L2236/L2254/L2502/L2632. DrawPlasma colors ffd06b/ff361b, Interp.smooth=a*a*(3-2a).
- TS survey: apply.ts gap() rows L586-593 (my 7 blocks: plastanium/surge conveyor, surge-router,
  mass-driver, impact-reactor, flux-reactor, neoplasia-reactor, diode). Content rows already
  exist w/ stats (blocks.ts L2344/L2427/L2497/L2512/L2747/L2851/L2946/L2960).
- **SCOPE DECISION**: flux-reactor + neoplasia-reactor builds ALREADY exist in
  world/blocks/heat.ts (W10-B1: VariableReactorBuild L695, HeaterGeneratorBuild L589) —
  wiring those rows is B1-R2's ownership (heat rows). I skip them; only note coordination.
  My scope: impact-reactor, diode, plastanium-conveyor, surge-conveyor, surge-router, mass-driver.
- blocks-def carriers exist (StackConveyorBlock/StackRouterBlock/MassDriverBlock/PowerDiodeBlock/
  ImpactReactorBlock) but ImpactReactorBlock explosion stats are WRONG vs Java (40/900 vs Java
  radius 12 default + damage 1900*4, minWarmup .3, effect/sound/shake missing) → fixed in MY row.
- Wiring pattern (from C1 defense rows, blocks.ts L2262-2264): `b.timers = 7; b.buildType = () => new XBuild();`
  inside the row lambda. apply.ts gap() doesn't touch buildType → row wiring survives. Block.init()
  (apply.ts L644) keeps existing buildType.
- Infra confirmed: PowerGraph.getBatteryStored/getTotalBatteryCapacity/transferPower exist (diode);
  Damage.dynamicExplosion (entities/damage.ts L428) for bolt hit; Bullet.createFull passes `data`
  (bullets.ts L936-997); Bullet.update→type.updateBullet override point; BasicBulletType rendered
  by unitrenderer.drawBasicBullet (sprite 'shell' auto-works). Time.run exists. Effect.shake exists.
  Trigger.impactPower exists. configTagOf: number→'Integer', Point2→'Point2'.
- GOTCHA: inputhandler tileTapped does NOT call onConfigureBuildTapped (Java InputHandler L1987-1994)
  → mass-driver link-by-tap + power-node manual link need a 1-line inputhandler patch (F1's file —
  written into report, NOT edited).
- GOTCHA: Java MassDriverBuild.float rotation SHADOWS Building.rotation int → TS uses separate
  `driverRotation` field (save IO identical: base writes int rotation, build writes float).

### M2+M3+M4 — implementation + wiring done
- NEW `src/game/mindustry/world/blocks/power2.ts` (~290 L): ImpactReactorBuild
  (warmup^5 model Java L78-101, explosion L108-142 w/ shake 6/16, DrawPlasma 1:1,
  save warmup float) + PowerDiodeBuild (graph transfer L56-82, arrow draw, sideBarFraction).
- NEW `src/game/mindustry/world/blocks/transport2.ts` (~1235 L): StackConveyorBuild
  (full autotiler port: blendsTo/blendsDirection/buildBlendBits from Autotiler.java
  L101-161+L175-236, state machine L217-260, update L267-316, sliced-region draw
  w/ arc topHalf/botHalf UV semantics, save link+cooldown), StackRouterBuild (unloading
  batch-offload + real DuctRouter mechanics incl. target()/handleItem/progress renamed
  progressv), MassDriverBoltType (Bullet subclass w/ updateBullet intersection L28-71,
  despawned drop-item effects L74-86, hit dynamicExplosion L89-104), MassDriverBuild
  (idle/accepting/shooting state machine L133-221, fire/handlePayload, waitingShooters
  queue, driverRotation float field replacing Java's shadowed rotation, config Point2/Integer).
- content/blocks.ts: wired MY 6 rows (plastanium-conveyor, mass-driver w/
  config handlers, surge-conveyor, surge-router, diode, impact-reactor w/ corrected
  explosion stats radius12/damage7600/minWarmup0.3/effect/sound/emitLight115/timers7)
  + import block after the B1 heat import. B1-R2 landed heat wiring in parallel —
  no textual conflicts (verified by re-read).
- Type check: `bunx tsc --noEmit --incremental false` → 0 errors in power2/transport2/
  blocks.ts. (Project-wide 122 pre-existing/parallel-agent errors in ai/, fires.ts,
  unit.ts etc. — NOT mine; project doesn't gate on tsc, lint=eslint only.)
- Fixed during check: StackRouterBuild.progress→progressv (Building.progress() method
  conflict), Bullet has no .dst() (→Mathf.dst), Building.dead is a field (→ data.to.dead),
  blendsDirection this-vs-other typo, null-assertions on Building.block, dropped
  `override` on dropped() (not in port's Building base).

### M5 — verification + z-layer pass done
- Z fidelity pass: stack-conveyor glow → drawZ(Layer.blockAdditive), stack+item →
  drawZ(Layer.blockAdditive + 0.01 when glow region exists, Java L181-183), surge-router
  glow → drawZ(Layer.blockAdditive).
- Sleep check: neither StackConveyorBuild nor MassDriverBuild ever call sleep() (same as
  Java) — no wake-up hazard; the port's base handleItem matches Java (no noSleep).
- Lint run 1 (mid) + run 2 (final): **0 errors** (1 pre-existing warning in
  type/weather.ts — C2's file). Both of my 2 lint runs used.
- Final tsc: my 3 files 0 errors. (blocks.ts L224 `Interp` error appeared from D3's
  parallel drawers import mid-edit — NOT mine; my import block L232-235 + all 6 rows
  verified intact after parallel edits by B1-R2/B2/D3.)
- dev.log tail: healthy, no boot/TDZ errors.

## Remaining work (for follow-up)
1. **apply.ts gap() cleanup** (orchestrator patch — not my file): delete the 6 now-stale
   gap() lines for plastanium-conveyor, surge-conveyor, surge-router, mass-driver,
   impact-reactor, diode (apply.ts L586-593 area). Cosmetic only (console list); the
   row-level buildType wiring already wins.
2. **inputhandler tileTapped onConfigureBuildTapped patch** (F1's file): Java
   InputHandler.java L1987-1994 — when a config is shown and another configurable
   building is tapped, `config.getSelected().onConfigureBuildTapped(build)` must be
   consulted before showConfig. Without it mass-driver link-by-tap (and power-node
   manual linking) cannot be done via tapping; logic-config Integer still works.
3. **Renderer drawConfigure pass**: Building.drawConfigure exists but is never called
   by any renderer pass (project-wide; PowerNode lasers have the same limitation) —
   mass-driver link overlay (implemented 1:1 in MassDriverBuild.drawConfigure) lights
   up when that pass lands.
4. **Diode UI bars**: PowerDiodeBuild.sideBarFraction() is the Java bar() logic; the
   per-block addBar registry is the hud wave (hud.ts).
5. **DuctRouterBlock.rotatedOutput** (blocks-def, content wave's file): Java
   DuctRouter.java L72-74 overrides rotatedOutput → false; the def doesn't → surge
   conveyors blending against duct-routers use rotate=true. 1-line def fix.
6. **drawPlace/drawPlanRegion** placement-preview hooks (mass-driver dashed range
   circle + diode arrow preview) — Block has no drawPlace in the port (placement wave).
7. Impact reactor explosionShake/shakeDuration + diode arrow fields live as structural
   stat reads with Java-ctor defaults (carriers lack the fields — content wave could
   add them; behavior reads them if present).


