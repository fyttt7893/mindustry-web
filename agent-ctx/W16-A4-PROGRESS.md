# W16-A4 Progress — Building hover status + unit cap (R9-10, R9-13, R9-16)

Owned files: `src/game/mindustry/ui/blockinv.ts`, `src/game/mindustry/ui/hud.ts`,
unit-cap calc (storage.ts core unitCap / teams data), construction-hover label size.

## Task list
- [ ] R9-10: hover status/bars parity with Java BlockInventoryFragment
- [ ] R9-13: construction-hover text oversized
- [ ] R9-16: unit cap always 0
- [ ] Live verify each (screenshots W16-A4-*.png)
- [ ] bun run lint (my files), final report

## Findings

### Java ground truth (v159.7 fetched from GitHub to /home/z/mindustry-ref — mirror was absent)
- **Hover info box is NOT BlockInventoryFragment** (that = item-withdraw popup, ported
  ok in blockinv.ts). Hover info = PlacementFragment.java L433-436 `hovered.display(topTable)`
  → BuildingComp.display (BuildingComp.java L1562-1658): header (icon 8*4 + name
  labelWrap width 190) + same-team bars (18h/4pad growX, displayBars → block.listBars())
  + displayConsumption (ReqImage row per consumer) + flow lists (distribution/liquid).
- **Bars = Block.setBars (Block.java L696-745)**: health always; power if consPower
  (buffered → bar.poweramount; fraction: produced+battery>0&&no-request → 1 else
  power.status); items if hasItems&&configurable; liquids LAST (per consumed liquid,
  else dynamic current). 42 setBars overrides in world/** (PowerNode: power→balance,
  batteries, connections; PowerGenerator: power→output; BeamNode: balance+batteries;
  ForceProjector: shield; OverdriveProjector: boost; Drill/BeamDrill/WallCrafter:
  drillspeed; Pump: liquid(current); SolidPump: efficiency; AttributeCrafter:
  efficiency; heat family: heat bars; Turret: heat req; BaseTurret: activationtimer;
  ItemTurret: ammo; Unloader/ItemSource: REMOVE items bar; LiquidSource/Void/
  LiquidJunction: REMOVE liquid bar; UnitAssembler/UnitCargoLoader: units;
  Payload* : progress; Accelerator/LandingPad/LaunchPad campaign bars).
- **ConstructBlock (world/blocks/ConstructBlock.java)**: ConstructBuild has NO setBars
  override → construction hover = name via getDisplayName() = bundle "block.constructing"
  ("{0} [lightgray](Constructing)") + health bar only. NO progress bar in the box
  (progress % is drawn in-world by drawPlaceText only for unitfactory activation).
- **Unit cap (R9-16)**: Rules.unitCap=0, unitCapVariable=true (Rules.java L75/157).
  Block.unitCapModifier (Block.java L256, default 0); CoreBlock ctor=10, core defs
  shard 8 / foundation 16 / nucleus 24 / bastion|citadel|acropolis 15 (Blocks.java
  L3138-3220). Accumulation: **BlockIndexer.addIndex L614 `data.unitCap +=
  tile.block().unitCapModifier`**, removeIndex L216 `-=`. Read: Units.getCap (Units.java
  L119-128) = max(0, unitCapVariable ? rules.unitCap + data.unitCap : rules.unitCap);
  wave team/campaign wave team/disableUnitCap/ignoreUnitCap → MAX. Display: factory
  bars "bar.unitcap" ("{0} {1}/{2}").
- **PORT ROOT CAUSE R9-16**: core/teams.ts:289 `public unitCap = 0;` never updated by
  anything (port's indexer stand-ins world.ts addBuildTeamLists/removeBuildTeamLists
  don't accumulate). blocks.ts DOES set unitCapModifier per core. Fix (owned file
  teams.ts): derive unitCap from live cores list (only cores have nonzero modifier
  in vanilla → == BlockIndexer accumulation; robust vs world.ts load-rebuild which
  clears cores but not unitCap — world.ts not mine).

## Fixes landed
- R9-16 core/teams.ts: TeamData.unitCap field → getter summing core.block.unitCapModifier
  (Java BlockIndexer.java L614/L216 semantics via registerCore/unregisterCore callers).
