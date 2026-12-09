# W18-A6 PROGRESS — Command Mode (item 17: 指挥模式功能很不全)

Owner: A6. Files: src/game/mindustry/input/commandmode.ts, command regions of
input/inputhandler.ts, entities control AI. Cross-task: hud.ts hooks → A4.

## Task list
- [ ] Read W17 claims (`git show w17-mid`/`w17-final` command files) + current TS state
- [ ] Read Java ground truth: CommandAI.java, InputHandler.java command regions,
      MobileInput.java, HudFragment.java, Bind.java, FormationAI.java, UnitGroup
- [ ] Verify live desktop 960x540 (enter command mode, box select, command units)
- [ ] Verify live mobile emulation (command UI reachable)
- [ ] Fix gaps 1:1 (enter/exit + cursor, box-select w/ commandable flag, CommandAI
      follow/attack/idle + formation, selection rings + destination marker, mobile button)
- [ ] Screenshots each stage
- [ ] bun run lint own files
- [ ] Final report → W18-A6.md

## Findings (append as I go)

### Session log
- Dev server up (200). agent-browser auto-launch FAILING (system thread
  exhaustion — 58+ chrome procs from other agents; pthread_create EAGAIN).
  Retrying periodically; static analysis meanwhile.

### Static findings (Java v159.7 vs port)
- Java files: ai/types/CommandAI.java, ai/UnitCommand.java, ai/UnitStance.java,
  ai/ItemUnitStance.java, ai/UnitGroup.java, input/InputHandler.java
  (L108-116 fields, L309-493 @Remotes, L1078-1375 select/draw),
  input/DesktopInput.java (L300-420, 867-932), input/MobileInput.java
  (L300-354 buttons, 606-673 longPress, 696-708 tap, 772-805 update),
  ui/fragments/PlacementFragment.java L442-673, Fx.java L231-241.
- Port state (inputhandler.ts W17-A7 pass) ALREADY HAS: commandMode toggle
  (DEVIATION: toggle instead of hold), box select + buildings fallback,
  tap/double-tap (GestureDetector emu: 20px rect/0.5s ✓), commandTap (L/RMB),
  mouseMiddle queue tap, commandUnits + formation groups, commandBuilding,
  drawCommanded/drawCommandedTargets/drawUnitSelection, commandmode.ts UI
  fragment (command/stance buttons), mobile @command + @command.queue buttons
  (mobileui.ts), mobile longPress rect select + tap ordering.

### GAPS FOUND (to fix)
1. DESKTOP HOLD MODE: Java SettingsMenuDialog L417 `checkPref("commandmodehold",
   true)` default TRUE → DesktopInput L303-304 `commandMode = keyDown(shift)`.
   Port inputhandler.ts L850 toggles on keyTap — WRONG default behavior.
2. DESKTOP EXIT MUST NOT CLEAR selectedUnits (Java DesktopInput L308-310 only
   sets commandMode=false; MOBILE clears, MobileInput L802-805). Port clears
   at L852-855 + L857-861 — desktop keep, mobile already correct.
3. selectAllUnitFactories (H key, Binding L44) NOT ported (desktop).
4. Control groups blockSelect01-10 (1-0 keys) + createControlGroup (ctrl held,
   Binding L41) + distinctcontrolgroups setting + double-tap camera center
   (DesktopInput L360-420) NOT ported.
5. selectAllUnitTransport default KeyCode.unset — unreachable in vanilla
   defaults; skip (note).
6. Onset (tutorial) command-mode hint — out of scope (no onset system claim;
   verify later if time).

### RE-DISPATCH (W18-A6 session 2) — state found in working tree
- Predecessor landed gaps 1-4 as UNCOMMITTED edits in inputhandler.ts (diff
  verified vs Java DesktopInput L300-420 line-by-line):
  - L871-897 commandmodehold hold-mode + desktop exit keeps selection ✓
  - L933-956 selectAllUnitFactories (H) + altAcrossScreen retain ✓
  - L451-464 controlGroups[10] + lastCtrlGroup/millis fields ✓
  - L958-1020 blockSelect01-10 loop + createControlGroup (ctrl) +
    distinctcontrolgroups + double-tap camera center ✓
  - L622-627 reset(): commandBuildings.clear + controlGroups fill(null) ✓
- Settings registered: dialogs.ts L1446 (distinctcontrolgroups, !mobile) +
  L1449 (commandmodehold) — matches SettingsMenuDialog.java L410-417.✓
- NOT yet done: live verification (predecessor's agent-browser launches were
  failing from thread exhaustion), selectTypedUnits/tapCommandUnit audit,
  MobileInput command-region audit, CommandAI.ts deep audit, rendering audit.

## Session-2 task list
- [x] Re-read brief + progress + verify landed diff vs Java
- [x] Audit InputHandler.java L1126-1250 (selectTypedUnits/tapCommandUnit/
      building deselect) vs port — ALL PRESENT (port L3960-4053, 1:1).
- [x] Audit MobileInput.java command regions vs port mobileinput.ts —
      buttons L300-325 (@command/@command.queue, toggle impl L1418+),
      longPress L606-624 rect select (port L697-704), tap L704-708 order
      (port L774-783), update L772-805 (port L297-336 incl. exit clears
      BOTH lists). Fixed stale header note (L48 said "omitted").
- [x] Audit command-ai.ts vs CommandAI.java + UnitGroup.java — 1:1 incl.
      stances setStance/disableStance/init/updateUnit/defaultBehavior/
      finishPath/commandQueue/hit/retarget; formation solver identical
      arithmetic (compress lerp 0.3, rs=1.2, mass split, maxPhysicsIter
      min(1+n^0.65/10,6), 40 iter cap); documented deviations only
      (no ControlPathfinder → straight-line + no unreachable record).
- [x] Audit rendering: drawCommand hexagon (Drawf.poly L1200-1206),
      drawCommanded 2-pass rings + glow lightInner + queue lines
      (L1236-1348), drawCommandedTargets (L1222), drawUnitSelection
      rect-fill + hover hex (L1350-1375), cursor targetCursor (DesktopInput
      L867-884). ALL PRESENT in port (L4719-4748, L5148-5398, L1169-1185).
- [x] UnitCommand/UnitStance flags vs Java loadAll — exact match (all 10
      commands, all 8 stances, icons, incompatibilities, extraStances
      holdPosition for repair/assist/rebuild).
- [x] Blocks: commandable=true already set for UnitFactory/Reconstructor/
      UnitAssembler/PayloadSource/CoreBlock (blocks-def.ts L2630/2651/
      2675/2948/3016).
- [x] FIX LANDED: CoreBuild.isCommandable() override (storage.ts L64-70,
      CROSS-BOUNDARY into A7's file — Java CoreBlock.java L265-269: cores
      only commandable in editor for non-default team; without it the box
      select/H key picked up the CORE as a commandable building).
- [x] bun run lint — clean.
- [ ] LIVE desktop verification (browser launches still failing — system
      thread exhaustion, 789/925 threads from other agents' chromes;
      retrying periodically)
- [ ] LIVE mobile verification
- [ ] Final report → W18-A6.md

### Session-3 (R4 re-dispatch) findings + fixes
- STATIC FIX LANDED (commandable test 1:1): new `isUnitCommandable(unit)` in
  ai/index.ts (Java UnitComp.isCommandable/allowCommand, UnitComp.java
  L498-506 — v159.7: both `controller instanceof CommandAI`). The port's old
  `u.player == null` approximation WRONGLY classified units with an installed
  hard non-CommandAI controller as commandable: evoke/incite/emanate
  (BuilderAI all teams, UnitTypes.java L4342/L4408/L4487), manifold (CargoAI,
  L4569), precept (AssemblerAI, L4596). Applied at every gate:
  - inputhandler.ts: validate loop (DesktopInput L313), G select-all
    (DesktopInput L324), control-group invalid removal (L388),
    selectedCommandUnits/selectedCommandUnit (InputHandler L2209-2215 /
    L2174-2180), commandUnits filter (InputHandler L313-315).
  - commandmode.ts: setUnitCommand (InputHandler L422 `controller()
    instanceof CommandAI`) + setUnitStance (L456) — getOrAssignCommandAI can
    no longer overwrite an installed BuilderAI/CargoAI controller.
  - mobileinput.ts: validate loop (MobileInput L800).
- Cursor audit: DesktopInput.java L867-884 (command-mode targetCursor incl.
  canTarget check + commandQueue keyTap) — port inputhandler.ts L1179-1197
  1:1 (verified this session).
- HudFragment.java: NO command-mode references (command UI is all in
  PlacementFragment.java → commandmode.ts). No hud.ts cross-task items.
- Browser auto-launch STILL failing (system thread exhaustion, ~833/925);
  background retry loop running (W18-A6-browser-retry.log).

### Session-4 (R5 re-dispatch) — LIVE verification
- 01:xx start: git diff src/game/mindustry/input/ EMPTY (changes already committed in
  b15f4d7 "W18 R3-R4 progress ... ai ports wired"). All markers verified present:
  commandmodehold (inputhandler L886-898), controlGroups (L461-465), H factories
  (L944), blockSelect loop + createControlGroup + distinctcontrolgroups (L973-1004),
  isUnitCommandable gates (inputhandler/mobileinput/commandmode), dialogs.ts L1446/1449.
- Java Binding.java verified: commandMode=shiftLeft, commandQueue=mouseMiddle,
  createControlGroup=controlLeft, selectAllUnits=g, selectAllUnitFactories=h,
  blockSelect01-10 = num1..num0.
- Plan: fresh agent-browser --session W18-A6, desktop 960x540, sandbox custom game,
  eval-spawn units (dagger x5 + enemy flare), drive: hold-shift enter, box select,
  move cmd (LMB), attack-move?, enemy attack, queue (MMB), stance buttons (commandmode.ts
  fragment UI), control groups 1-0 + ctrl-create + double-tap camera, exit keeps
  selection. Then mobile pass. Screenshot each.
