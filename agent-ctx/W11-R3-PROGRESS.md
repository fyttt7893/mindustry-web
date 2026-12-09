# W11-R3 PROGRESS — Logic (mlog) subsystem review

Task: 1:1 audit of logic subsystem (lexecutor.ts, lparser.ts, env-binding.ts, logicblocks.ts)
vs Java LExecutor.java / LParser.java / LAssembler.java / LogicBlock.java / LStatements.
REPORT ONLY — no source edits. Output: agent-ctx/W11-R3.md.

Ownership: none (review). Browser: no.

## Milestones

- [t0] Created progress file. Reading W11-SHARED-BRIEF done.

- [m1] Java ref dir /home/z/mindustry-ref is GONE. Recovered reference from tool-results dumps:
  LExecutor.java full (read_1795796184749, 2002L), LogicBlock.java full (read_1796226195798, 948L),
  LStatements.java L1-900/2638 (read_1795796209566), Turret.java (read_1795862656101), others.
  NOTE: LExecutor dump has 40 instruction classes; TS implements 53 statements (extra 13: uradar,
  spawnwave, setrate, sync, clientdata, getflag, setflag, setprop, playsound, playmusic, setmarker,
  makemarker, localeprint) — instructions not in the LExecutor.java dump (v159.7 splits them elsewhere);
  semantics plausible and internally consistent.
- [m2] Dumped Onset processor code via W10-A4a-parse-onset.ts -> agent-ctx/W11-R3-onset-dump.txt.
  KEY FINDING: The 5 world processors use getflag/jump/setrule(mapArea)/setflag/spawn/fetch/sensor
  @ammo/op/stop — NO message/cutscene. The tutorial TEXT comes from Rules.objectives (JSON in map rules
  tag, see W11-R3-onset-rules.txt): 20 objectives (Item/BuildCount/CoreItem/Research/UnitCount/
  CommandMode/Timer/DestroyUnits/DestroyBlock/Flag) with text markers (@onset.*) + flagsAdded
  (defStart/defDone/openMap/breachAmmo). Map rules: limitMapArea:true limitX224 Y67 W89 H79,
  attackMode, waveTeam 3(malis), env 17. The objectives system is NOT ported (state.ts L1052 raw JSON).
- [m3] Verified 1:1 vs Java dumps: LogicBuild.updateTile cadence (accumulator loop, clamp 5*ipt,
  edelta()*ipt after loop, disableWorldProcessors, link dup removal) = LogicBlock.java L483-576.
  updateCode/read/write/loadBlock deferral = L362-421/L785-946. SetRuleI = LExecutor L1753-1831
  incl. checkMapArea L1835-1883. CutsceneI (pan/zoom/stop only) = L1309-1343. FetchI (8 types,
  field order type,result,team,index,extra) = L1345-1409. SpawnUnitI = L1588-1623. FlushMessageI
  (incl. @-bundle + @wait yield) = L1890-1946. RadarI/ControlI/SenseI/Read/Write structures match.
- [m4] DEFECTS FOUND (see report):
  D1 CRIT: env-binding.ts L490 setMapArea -> world.checkMapArea(x,y,w,h) never sets rules.limitX/Y/W/H
     (Java Call.setMapArea -> LExecutor.setMapArea -> checkMapArea(...,true) sets them). setrule
     mapArea is a no-op => Onset map never expands past initial 89x79 area.
  D2 CRIT: TurretBuild (turrets.ts L424) has NO sense() override — Java Turret.java L405-417 returns
     totalAmmo/maxAmmo/rotation/shootX/shootY/shooting/progress. `sensor t @ammo` (Onset P3) returns
     null => breachAmmo flag never set => tutorial objective chain stalls.
  D3 HIGH: objectives system unported (state.rules.objectives raw JSON; nothing evaluates completion,
     sets flagsAdded, or renders markers) — the actual tutorial driver. (Known gap; W11-A7 scope.)
  D4 LOW: logicblocks.ts L573 readable() drops Java's `&& !this.block.privileged` (LogicBlock.java
     L599) — non-privileged processors can read world-processor vars.
  D5 LOW: setrule ban/unban don't rebuild placement fragment (Java L1799/1807 blockfrag.rebuild()).

- [m5] Closed remaining checklist items: LParser/LAssembler audit OK (documented set-expression
  EXTENSION); LogicIO field-order read/write incl. missing-token defaults verified against Onset code;
  blocks.ts processor rows (worldProcessor ipt=8/maxIPT=1000 unverifiable — Blocks.java not dumped);
  MessageBuild/MemoryBuild/SwitchBuild/LogicDisplay runtimes OK (world text + display playback unported,
  D6); effect registry no-op (D7); D4 readable() divergence, D5 ban/unban no rebuild.
- [m6] Cross-checked W11-A7-PROGRESS (same objectives root-cause; my D1/D2 are NEW findings A7 has NOT
  listed — A7 t1 says "setrule mapArea + limitMapArea gating verified" which misses the broken hook).
- [t-final] Report written: agent-ctx/W11-R3.md (defect table D1-D7 + verified-OK list + patches).
  No source edits. No browser. Java citations from recovered tool-results dumps (paths in report).
