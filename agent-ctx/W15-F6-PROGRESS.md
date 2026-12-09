# W15-F6 PROGRESS — block query/status display (items 7+8)

Task:
- (a) Clicking a building (core/factory/drill/conveyor) must show stored resources —
  top-left block inventory panel (Java HudFragment `blockinv` + BlockInventoryDisplay).
- (b) Power node & similar blocks' STATUS display — Block.status(building) icons in
  block info bar (HudFragment `blockinfo` label).

Owns: inputhandler.ts tileQuery/blockQuery/tap-select sections; ui/hud.ts
BlockInventoryDisplay/blockInfo sections; world/block.ts status() sections.

## Log
- [x] Read W15-SHARED-BRIEF.md
- [x] Java ref restored (was missing; another agent sparse-cloned v159.7 core/src to
      /home/z/mindustry-ref — now complete). Read: BlockInventoryFragment.java (250 L, whole),
      InputHandler.java tileTapped L1973-2029 + requestItem L495-509 + takeItems L166-176 +
      createItemTransfer L301-306 + inv field L122-134 + inv.build L2261, BuildingComp.status
      L638-652 + drawStatus L1222-1235, BlockRenderer L579-581 (tileWithConsumerView) + L825-833
      (status pass), DesktopInput L484-489/L695-732 (tap → tileTapped), BlockStatus.java,
      Battery.java L99-103, BeamNode.java L199-203, BaseTurret L143-144, RepairTurret L226-227,
      Lod.java.
- [x] KEY FINDINGS (port gaps):
  1. tileTapped() in inputhandler.ts L2923-2999 misses Java L2014-2026 `inv.showFor(build)`
     entirely (documented as unported) → item 7's root cause.
  2. Building.drawStatus() exists (building.ts L1871-1888) but is NEVER CALLED — the
     BlockRenderer status pass (Java L825-833) is missing, though renderer.drawStatus flag +
     F6 toggle + settings read all exist → item 8's root cause.
  3. status() overrides present: Turret only. Missing: Battery, BeamNode, BaseTurret
     (activationTimer→inactive), RepairTurret. (Incinerators unported gaps; UnitFactory/
     Reconstructor/UnitAssembler need team.activateUnitFactories — F5's units.ts, REPORTED.)
- [ ] Implement: NEW ui/blockinv.ts (BlockInventoryFragment 1:1), wire hud.ts build + inputhandler
      tileTapped + blockrenderer status pass + renderer.ts hook + status() overrides
- [ ] tsc --noEmit
- [ ] Final report W15-F6.md
