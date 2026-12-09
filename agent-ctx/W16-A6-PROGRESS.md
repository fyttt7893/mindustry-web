# W16-A6 PROGRESS — Command Mode (unit command interface) 1:1 port

Task: R9-17 Command mode very incomplete. Port 1:1 from Java.

## Owned files
- src/game/mindustry/input/commandmode*.ts (new or existing)
- unit AI/formation code in src/game/mindustry/ai/** or entities/**
- command UI fragments in my own new files
- NOT hud.ts (A4), NOT mobileinput.ts (A1)

## Plan
1. Read Java: CommandMode.java, FormationAI.java, Unit.java command state,
   InputHandler.java (desktop+mobile), MobileInput.java, HudFragment.java.
2. Grep port state: commandmode|CommandMode|selectedUnits|FormationAI in src/game/.
3. Check W16-A4-PROGRESS.md and W16-A7-PROGRESS.md for collision areas.
4. Implement, verify live (desktop 960x540 + mobile emulation), screenshot each stage.

## Findings
- (filling as I go)

## Changes landed
- (filling as I go)

## Java findings (v159.7 = no CommandMode.java/FormationAI.java — those are v6!)
v159.7 command mode is: CommandAI + UnitCommand + UnitGroup (formation) + InputHandler
fields (commandMode/commandRect/selectedUnits/commandBuildings) + DesktopInput/MobileInput
handling + PlacementFragment commandTable (replaces block categories when commandMode).
- ai/UnitCommand.java: enum-like content: move,repair,rebuild,assist,mine,enterPayload,
  loadUnits,loadBlocks,unloadPayload,loopPayload; flags switchToMove/drawTarget/resetTarget/
  snapToBuilding/exactArrival; controller factory (RepairAI/BuilderAI/MinerAI/null).
- ai/types/CommandAI.java: command/targetPos/attackTarget/commandQueue/group+groupIndex;
  defaultBehavior() = moveTo vecMovePos(=targetPos+group.positions[i]) w/ engageRange
  (type.range-10), raycast path via controlPath, formation offsets, finishPath() pops queue.
- ai/UnitGroup.java: formation = rel-to-centroid offsets; compression+physics iterations
  (max 40), raycast reachability per unit; async in Java (we'll do sync, small N).
- InputHandler.java: L52 queuedCommands ObjectMap<Vec2,Seq<Unit>>; L309 commandUnits()
  remote: sets moveCommand if switchToMove, attackTarget if enemy target, commandPosition
  else, groups per physics layer when finalBatch && ids>1 → calculateFormation;
  Fx.attackCommand / Fx.moveCommand at target. L410 setUnitCommand. L1092 selectUnitsRect(),
  L1115 selectTypedUnits() (double-click all of type on screen), L1127 tapCommandUnit()
  (toggle unit / buildings), L1158 commandTap(x,y,queue) — right-click/tap target.
  L1200 drawCommand (hexagon poly), L1208 drawCommanded (3 layers), L1222 drawCommandedTargets
  (Drawf.target), L1350 drawUnitSelection (rect fill 0.3 alpha + hover poly).
- DesktopInput.java: L300-310 commandMode key toggle (Binding.commandMode; settings
  commandmodehold); L316 selectAllUnits(+selectAcrossScreen); L499 keyRelease(select)+
  commandRect → selectUnitsRect; L571/718 commandRect=true at keyTap(select); L867-884
  targetCursor when hover enemy + canAttack; L881 commandQueue key; L901 tap() —
  double-click selectTypedUnits / single tapCommandUnit; L920 touchDown — mouseRight →
  commandTap; commandQueue key → commandTap queue.
- MobileInput.java: L304-315 bottom-left buttons "@command.queue"(Icon.rightOpen,155x48,
  visible cmdMode) + "@command"(Icon.units) toggle; L618-623 long-press starts commandRect;
  L704-708 tap: selectedUnits>0 → commandTap(x,y,queueCommandMode) else tapCommandUnit;
  L777-805 update: !cmdMode → queueCommandMode=false + clear selectedUnits/commandBuildings;
  cmdMode → mode=none,schematicMode=false; locked/block/schematic → cmdMode=false.
- PlacementFragment.java L443-673: commandTable (Tex.pane2) swaps with blockCatTable in a
  Stack when commandMode; "commandmode.name" title, accent line, unit stack list w/ counts
  (left-click=keep type, right-click=remove type), command buttons 50f clearNoneTogglei
  checked=activeCommands, stances row, keybind taps.
- Fx.java L231-241: moveCommand (Pal.command, circle 6+fin*2, stroke fout*5, 20t, overlayUI);
  attackCommand (Pal.remove, poly4 7+fin*2). Pal.command = ?
- UnitComp L498-518: allowCommand/isCommandable = controller instanceof CommandAI; command().
- UnitType L364-366,683: commands Seq, defaultCommand, allowCommand=contains; L187
  controlSelectGlobal=true default.

## Port state (surveyed)
- command-ai.ts (1135 lines) EXISTS: CommandAI + UnitCommands + stances + CommandGroup.
- inputhandler.ts: commandMode/commandRect/selectedUnits fields exist; selectUnitsRect()
  (L3609), commandTap() (L3629 w/ formation groups + Fx), tapCommandUnit (mobileinput only),
  drawCommandedTargets (L4634), selection-rect draw (L4239), desktop entry = SHIFT toggle
  (L811-832, Java Binding.commandMode = KeyCode.shiftLeft "command" — matches!).
- mobileinput.ts (A1 owns): command button wiring, long-press rect select, tap ordering,
  toggleCommandMode, queueCommandMode flag — all present.
- mobileui.ts (A1 owns): @command + @command.queue buttons present.
- hud.ts (A4 owns): block category table; commandMode only gates gridUpdate — the Java
  PlacementFragment commandTable swap (L443-673) is MISSING (no unit list, no command
  buttons, no stance buttons, no "commandmode.name" panel).
- Bundle keys present (command, command.queue, command.move…, commandmode.name,
  commandmode.nounits).
MISSING vs Java (my deliverables):
 1. Command UI fragment (commandmode.ts NEW FILE owned by me): commandTable replacing the
    block category table while commandMode — title, unit stack list w/ counts + click
    filters, command buttons row (icons, checked state), keybind-less.
 2. setUnitCommand() remote equivalent (InputHandler L410) — switch command of selected.
 3. Desktop: selectTypedUnits (double-click all-of-type), selectAllUnits (G), hover
    drawCommand in drawUnitSelection (L1368-1374), drawCommanded full port (hexagon rings,
    target lines, queue lines) — check what's in inputhandler L4239-4250 & L4622.
 4. drawCommandedTargets (Drawf.target for attack targets) — exists partially.
