# W18-A4 Progress — hover Bars + unit cap (Items 10, 13, 16)

Task: verify/fix hover Bars display (item 10), construction-hover font size (item 13),
unit cap always 0 (item 16). Owned: ui/blockinv.ts, ui/hud.ts.

## TODO
- [ ] Read Java sources: PlacementFragment L433-436, BuildingComp.display L1562-1658,
      Block.setBars L696-745, all setBars overrides, PowerNode, HudFragment unit display,
      Rules.unitCap default
- [ ] Inventory current TS state (blockinv.ts, hud.ts, bars system from w17-mid)
- [ ] Item 10: compare bar lists vs Java, fix missing (PowerNode balance/connections,
      generator output, battery stored, construction progress...)
- [ ] Item 13: construction-hover label font scale vs Java
- [ ] Item 16: unitCap wiring in HUD
- [ ] Live verify: desktop 960x540 screenshots (power node/battery/generator/factory/
      under-construction), mobile spot-check
- [ ] bun run lint (own files), final report W18-A4.md

## Findings

### Java ground truth re-confirmed (read this wave)
- Hover pipeline: PlacementFragment.hasInfoBox L784-787 (`hover = hovered()`), hovered()
  L790-816 (scene.hasMouse → null; unit closestOverlap 5f non-local; tile.build; tile drop).
  Info box refill: L346-437 (`hovered.display(topTable)` L433-436).
- BuildingComp.display L1562-1658: header icon 8*4 + labelWrap name width 190 padLeft 5;
  same-team only → bars table (defaults growX().height(18).pad(4)) + displayConsumption +
  flow lists (distribution/liquid displayFlow); marginBottom(-5).
- Block.setBars base L696-754: health; power if consPower (buffered → bar.poweramount,
  else bar.power with fraction: requestedPower==0 && produced+stored>0 → 1 else status);
  items if hasItems&&configurable; liquids LAST (per ConsumeLiquid else dynamic current).
- Full Java setBars override set (42) verified; TS hud.ts displayBuildingBars currently
  covers: PowerNode(balance+batteries+connections), PowerSource, BeamNode, PowerGenerator
  (output), ConsumeGenerator(outputLiquid), NuclearReactor(heat), Drill/BeamDrill/
  WallCrafter(drillspeed), Pump(liquid)/SolidPump(efficiency), GenericCrafter(output
  liquids), AttributeCrafter(efficiency), HeatCrafter/HeatProducer/HeatConductor(heat),
  ForceProjector(shield), OverdriveProjector(boost), ItemTurret(ammo), Unloader/ItemSource
  (−items), LiquidSource/LiquidJunction(−liquid), UnitFactory/Reconstructor(progress+units),
  CoreBlock(capacity).
- MISSING in TS (Java overrides not yet ported — candidate gap for item 10):
  * DirectionalUnloader.setBars → removeBar("items") (duct-unloader, Erekir)
  * LiquidVoid.setBars → removeBar("liquid")
  * UnitAssembler.setBars → plan liquids + progress + units (tank/ship/mech-assembler)
  * UnitCargoLoader.setBars → units bar (block-def exists, no build class → key off block)
  * PayloadLoader/PayloadUnloader(BlockProducer extends) → progress/loadprogress bar
  * PayloadDeconstructor.setBars → progress bar (build class exists)
  * Constructor (BlockProducer subclass) → progress bar (ConstructorBlockDef)
  * HeaterGenerator.setBars → heat bar (neoplasia-reactor)
  * VariableReactor.setBars → instability + heat bars (flux-reactor)
  * ImpactReactor.setBars → power = NET output bar (impact-reactor)
  * PowerDiode.setBars → back(front)/back(input/output) bars (diode)
  * Turret.setBars heat (heatRequirement>0: heatpercent bar) — TS: afflict only, def-only
  * BaseTurret activationtimer (activationTime>0 — check vanilla: likely none use it)
  * LaunchPad.setBars → items + progress(launchcooldown); LandingPad → liquid+cooldown;
    Accelerator → powerBufferRequirement (campaign blocks; TS has LaunchPadBlock etc.)
- ConstructBlock.java: NO setBars → construction hover = header (getDisplayName =
  bundle block.constructing "{0}（建造中）", getDisplayIcon = current.fullIcon) + health bar
  ONLY (same-team). TS displayBuilding uses blockUiRegion(build.block) — for a ConstructBuild
  that's build1 (hidden, no ui icon) → WRONG icon vs Java (current.fullIcon). Name OK
  (ConstructBuild.getDisplayName overridden).
- Unit cap (item 16): Rules.unitCap=0, unitCapVariable=true; Units.getCap L119-125 =
  max(0, unitCapVariable ? rules.unitCap + team.data().unitCap : rules.unitCap), wave team/
  disableUnitCap/ignoreUnitCap → MAX. TeamData.unitCap accumulated by BlockIndexer
  (+unitCapModifier per indexed building). Cores: shard 8 / foundation 16 / nucleus 24 /
  bastion|citadel|acropolis 15. TS: TeamData.unitCap getter (teams.ts L298-304) sums
  core.block.unitCapModifier; unitsGetCap in hud.ts L1709-1715 mirrors Java. UnitFactory
  "units" bar shows "{0} {1}/{2}" (bar.unitcap). TO VERIFY LIVE (user says always 0).

### Infra note
- agent-browser Chrome launch failing (EAGAIN pthread/fork — cgroup pids ~698/limit,
  55 chrome procs from concurrent agent sessions). Retrying periodically while doing
  static analysis. Cleaned stale ~/.agent-browser/W18-A4.* locks.

### Fixes landed (hud.ts — static, pending live verify)
1. **Power-balance stale text** (item 10 root cause #1): hud.ts addPowerBalanceBars —
   `balance` was captured ONCE at Bar creation (the factory runs once per info-box
   rebuild), so the "+X/s" label froze at the first hover frame. Now read inside the
   name provider (Java PowerNode.makePowerBalance L126-131 calls getPowerBalance()
   per frame). File: displayBuildingBars → addPowerBalanceBars (~L2778).
2. **DirectionalUnloader.setBars** (Java DirectionalUnloader.java L77-80): −items bar
   (duct-unloader) — added to the removeBar chain (L3022).
3. **LiquidVoid.setBars** (Java LiquidVoid.java L21-24): −liquid bar — liquid-void
   attach is a LiquidRouterBuild subclass, keyed off block.name (L3025).
4. **PayloadDeconstructor.setBars** (Java PayloadDeconstructor.java L45-49): +progress
   bar (progressv 0..1) for small-deconstructor/deconstructor (L3052).
5. **Turret.setBars heat** (Java Turret.java L192-200): heatRequirement>0 →
   bar.heatpercent (afflict 20 / malign 144), inserted BEFORE ItemTurret ammo (Java
   order: Turret.setBars runs before ItemTurret's). Value reads duck-typed heatReq=0
   until the HeatConsumer port lands (cross-task note). (L2989)
6. **unitsGetCap campaign clause** (Java Units.java L121): added
   `state.isCampaign && team === state.rules.waveTeam` → MAX (L1718).

### Reachability audit (item 10 — which Java bars can even show)
- GAPPED blocks (apply.ts gap() — no behavior, unplaceable or default Building):
  impact-reactor, flux-reactor, neoplasia-reactor, diode, heat-redirector family,
  electric-heater etc. (HeatProducer), force-projector, tank/ship/mech-assembler
  (UnitAssembler), basic-assembler-module, payload-loader/unloader/mass-driver,
  constructor/large-constructor, unit-cargo-loader, unit-cargo-unload-point,
  launch-pad/advanced-launch-pad/landing-pad/interplanetary-accelerator,
  mass-driver/surge-conveyor family, radar/segment/build-tower/shockwave-tower.
  → their setBars bars are UNREACHABLE; not ported this task (would need the blocks
  themselves — cross-task to D1 porter / A13).
- BaseTurret activationtimer: no vanilla block sets activationTime → dead in vanilla.
- Battery: no setBars override in Java; base chain shows health + power(amount) via
  consumePowerBuffered(4000/50000) — port def matches ✓.

(starting)

## R4 (4th dispatch) — 00:10 Dec 9
- Read brief + progress + landed diffs (all in commit bce5da4; tree clean).
- Browser infra: pthread_create EAGAIN (threads 697/925) — chrome launches die.
  Root cause confirmed via manual launch (exit 134, pthread_create errors).
  Background retry loop started (agent-ctx/W18-A4-retry3.sh, 40x25s). 9 live
  sibling session daemons (A1/A2/A5/A7/A14/B1/B2/C1) — NOT touched.
- FIX LANDED (hud.ts displayBuilding ~L2622): construction-hover header icon.
  Java Block.getDisplayIcon(Tile) L583-584 → tile.build.getDisplayIcon() →
  ConstructBuild.getDisplayIcon L188-190 = current.fullIcon. Old port drew
  build1's -ui region (ConstructBlock.generateIcons=false → no such atlas
  region) → null icon. Now: cur = build.current → contentIconRegion('block',
  cur.name) (the loadIcon/fullIcon chain), else blockUiRegion(block).
  Item 13 (info-box part). Compile OK (dev.log clean).
- Static audit item 16 complete: Rules defaults (unitCap=0, unitCapVariable=true
  — state.ts L943/L1025) ✓; TeamData.unitCap getter (teams.ts L298-304, sums
  core unitCapModifier: shard 8/foundation 16/nucleus 24/bastion-family 15 —
  blocks.ts L3519-3588, blocks-def L3012 ctor 10) ✓; world.ts L106 + storage.ts
  L98/164 registerCore on load/place ✓; unitsGetCap mirrors Java Units.getCap
  L119-125 incl. campaign clause ✓; bar.unitcap = "{0} {1}/{2}" (zh L1291) ✓;
  getUnicodeStr emoji chain (icons.ts L1382) ✓. No live root cause found yet
  — NEED live test (factory hover units bar).
- Static audit item 10: PowerNode bars chain (health, power(balance per-frame
  — predecessor fix), batteries, connections) matches Java PowerNode.setBars
  L112-141 1:1 (verified PowerGraph API power.ts L148-207: getPowerBalance/
  LastPowerProduced/Needed/Stored/Capacity all present). PowerNode consumes
  nothing (Java ctor L40: consumesPower=false) → no base power bar → order
  health,power,batteries,connections ✓. Bundle strings verified (zh L1279-1299).

## R4 live-test plan (once browser capacity frees)
- Host kernel threads-max=925; nr_threads 912-922 (loadavg field 4). pthread/
  posix_spawn EAGAIN system-wide; ~9 concurrent sibling agent chrome sessions
  hold ~700 tasks in the shared cgroup. Dev server ALSO hitting EAGAIN (node
  pthread_create; restarted by someone at 00:21/00:24 — NOT by me).
- Retry loop 4 (load-aware, fires <880): agent-ctx/W18-A4-retry4.sh, log
  W18-A4-retry.log. Predecessors' shots: 01-menu (menu ok) + 03 (map dialog);
  everything else 2668B blank — NO live bar verification ever happened.
- Expected Java bar chains for the test set (verified vs source this dispatch):
  * power-node (own team): 生命值; 电力：+X/秒 (frac=produced/needed);
    电力储存：N/M (frac=stored/cap); 连接数：L/10.
  * battery: 生命值; 电力：N (bar.poweramount buffered, frac=status —
    ConsumePower.buffered w/ capacity 4000; Battery.java has NO setBars).
  * combustion-generator: 生命值; 电力输出：{0.0} (bar.poweroutput,
    frac=productionEfficiency; ConsumeGenerator consumes flammable items).
  * ground-factory: 生命值; 电力 (bar.power — consumePower(1.2) unbuffered
    consumer w/ Java L709-710 full-when-idle override); 制造进度 (progress);
    单位 {emoji} 0/{cap} (units — ITEM 16: cap must read 8 on shard-core map,
    NOT 0) + the UnitFactoryBuild.display plan row (icon+name) appended.
  * construction site (item 13): header = current.fullIcon + "{名称}（建造中）"
    (block.constructing zh L1855); bars = 生命值 ONLY (ConstructBlock:
    hasItems=false, consPower=null — health 10). No in-world text in vanilla
    (drawPlaceText users grep'd: placement previews + logic/activation/core
    deposit drawSelect — NOT construct sites; the port's requirements row is
    a documented deviation, currently at Java 1/4 font scale since W17-A11).
- Mobile spot-check after desktop: set device iPhone 16 → reload → factory
  hover → bar labels visible (A14 font fix in bce5da4); report residuals.
