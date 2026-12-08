# W15-F8 PROGRESS — Placement CONDITIONS (canPlaceOn) port

Task: round-8 item 11 — turbine condenser/core/etc must have vanilla placement rules.

## Plan
1. Java survey: grep canPlaceOn across /home/z/mindustry-ref/mindustry/core/src/mindustry/
2. Port survey: grep canPlaceOn / validPlace in src/game/mindustry/
3. Implement missing overrides verbatim (cite Java lines)
4. bunx tsc --noEmit
5. Report /home/z/my-project/agent-ctx/W15-F8.md

## Milestones
- [x] Java survey DONE. NOTE: /home/z/mindustry-ref does NOT exist on this box — fetched official
  Anuken/Mindrome... Anuken/Mindustry tag **v159** (no v159.7 tag exists; closest release) via
  treeless git clone to /tmp/my-project/agent-ctx/tmp/f8-ref/mref (world/ 257 java + content/Blocks.java).
  - canPlaceOn overrides (16 sites): Block.java L606 base=true; Build.java L219 validPlace calls it.
    ThermalGenerator L69 (sum attr > minEfficiency — TURBINE CONDENSER is ThermalGenerator w/
    attribute=steam, minEfficiency=9-ε, Blocks.java L2685); AttributeCrafter L49 (baseEfficiency+
    sum attr >= minEfficiency — VENT CONDENSER, Blocks.java L2981); CoreBlock L184 (editor→true;
    if no tile has !allowCorePlacement && no core block → true; needs core+items; else replace smaller
    core + requiresCoreZone→allMatch allowCorePlacement); Pump L84 (multi: all same liquidDrop & ≥1;
    else canPump); SolidPump L69 (sum>0.00001); Drill L126 (multi: any canMine; else canMine);
    BeamDrill L198 (side-scan wallDrop hardness<=tier); WallCrafter L137 (getEfficiency>0);
    UnitAssembler L101 (no overlapping construction rect); UnitAssemblerModule L49 (getLink!=null);
    UnitCargoLoader L65 (super && Units.canCreate); RemoveWall L36 (tile.block!=air);
    RemoveOre L37 (tile.overlay!=air); OverlayFloor L17 (!wallOre || block.solid).
- [ ] Port survey next.
