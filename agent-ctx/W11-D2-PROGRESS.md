# W11-D2 PROGRESS — Onset tutorial spec (INVESTIGATION, REPORT ONLY)

Task: Produce precise behavioral spec of vanilla The Onset tutorial (5 world processors)
+ sector rules, for W11-A7 (parallel fixer) + batch-2 verification.
No source edits. Deliverables: agent-ctx/W11-D2.md (spec) + W11-D2-onset-code.txt (dump) + W11-D2-dump-onset.ts (parser).

## ⚡ HEADLINE FINDING (read this first, W11-A7!)
**The Onset tutorial is NOT driven by the 5 world processors.** It is driven by the
**in-map OBJECTIVES system** (`rules.objectives` — a 20-entry JSON array inside the map's
`rules` meta tag), rendered by HudFragment (top-left wavepane label) + in-world markers.
The 5 processors are only SIDE-EFFECT reactors to objective flags. Mindustry's `message`
statement is NOT used anywhere on The Onset.

## Milestones
- [t0] Read brief; created progress file.
- [t1] Confirmed public/assets/maps/erekir/onset.msav is byte-identical to vanilla v159.7
  (md5 8a3a5cde…; /home/z/mindustry-ref does NOT exist on this box — network works:
  sparse-cloned Mindustry v159.7 core/src to /tmp/mind/Mindustry for Java citations).
- [t2] Adapted W10 parser → agent-ctx/W11-D2-dump-onset.ts → dump W11-D2-onset-code.txt
  (822 lines: all meta tags, FULL rules JSON, ALL 743 buildings w/ team, 5 processor sources).
- [t3] Decoded rules tag: `objectives:[...]` = 20 MapObjectives (Item/BuildCount/CoreItem/
  Research/UnitCount/CommandMode/Timer/DestroyUnits/DestroyBlock/Flag) with parent indices,
  flagsAdded (defStart/defDone/openMap), markers (Text/ShapeText w/ bundle keys @onset.*).
- [t4] Read Java: MapObjectives.java (all classes+markers, 1518L), JsonIO MapObjectives
  serializer, Logic.java (update loop L582 + stats + capture L344-356), NetClient.completeObjective,
  Renderer.java L388 (marker draw), MinimapRenderer L280, HudFragment makeStatusTable L878-1180
  (objectives label), LExecutor (SetRuleI mapArea/unitBuildSpeed, SetFlagI/GetFlagI →
  state.rules.objectiveFlags!, SpawnUnitI, FlushMessageI, CutsceneI), WorldProcessor block
  (privileged, 8 instr/tick), WorldLabelComp.drawAt, HintsFragment, SectorPresets.onset,
  Planets.erekir ruleSetter, Team ids (1=sharded 2=crux 3=malis), CoreBlock.handleItem stats,
  core-bastion.unitType = evoke.
- [t5] Port gap check: objectiveFlags+setflag/getflag wiring EXISTS (env-binding L486);
  placedBlockCount wired; spawn/setrule mapArea registered; ui.announce/showInfoToast exist;
  hud.ts makeStatusTable exists (L1258). MISSING: MapObjectives runtime, objectives HUD label,
  world markers, stats.coreItemCount increment, stats.enemyUnitsDestroyed increment, turret
  @ammo sensor (totalAmmo), capture→disableWorldProcessors+clearObjectives.
  BUG (dialogs-campaign.ts L2017-2027, owned by A6): Erekir launch applies SERPULO ruleSetter
  (waveTeam=crux, waves=true, waveTimer=true, derelictRepair) — must be erekir setter:
  waveTeam=malis, fog/staticFog=true, keep map attackMode/waveTimer=false, onlyDepositCore.
- [t6] Wrote final spec → agent-ctx/W11-D2.md. DONE.

## Key protocol facts (for A7)
- Flags: logic `setflag`/`getflag` + objective `flagsAdded` all use **state.rules.objectiveFlags**
  (port already has this Set<string> — just add objective completion writing to it).
- Objective completion: Logic.update (not editor) → MapObjectives.update() → each qualified
  obj.update() → true → completeObjective(i) → done(): objectiveFlags += flagsAdded, completed=true.
- qualified() = !completed && all parents completed. parents = indices into the flat array
  (JsonIO 2-pass read).
- HUD: status-table label (Tex.wavepane, top-left) priority: mission > objectives (all qualified
  non-hidden text() lines joined "\n[white]") > unit-factory-activation > attackMode core count > wave.
- Markers: drawn while qualified; world:true default (minimap:false) at Layer.overlayUI in world
  space; TextMarker = WorldLabel.drawAt (font 0.25×fontSize, black α0.3 bg, outline, white);
  ShapeTextMarker = gray 3px + #ffd37f 1px poly (sides 4, default radius 6) + label above.
- setrule mapArea p1..p4 = x,y,w,h (value arg unused): P1 → (224,67,119,144) on defDone;
  P4 → (224,67,119,293) on openMap. Initial map rules: (224,67,89,79). setrule unitBuildSpeed
  targets team @crux(2) — NO crux buildings on map → INERT (authoring artifact).
- Timer obj14 (defStart) has NO duration field → default 1800 ticks = 30s. obj18 = 7200 = 2min.
- ItemObjective counts core items (manual deposits OK); CoreItemObjective counts only
  stats.coreItemCount (transport-block deliveries into core); BuildCount uses
  stats.placedBlockCount (player-team placements only — pre-placed map blocks don't count).
- Sector capture (attackMode, no winWave): all malis cores destroyed → sectorCapture():
  waves=false, attackMode=false, disableWorldProcessors=true, clearObjectives, announce
  "@sector.capture.current" 5s. Player must kill BOTH malis cores (287,197)+(293,288).
- worldProcessor block: privileged=true, instructionsPerTick=8, maxIPT=1000, forceDark,
  targetable=false. `stop` = freeze processor forever (counter-- + yield + stop flag).
- Hints (HintsFragment, left-center black5 popup 400px, fade 1s, only after 8s total playtime,
  one at a time): on Onset desktop shows desktopMove (WASD) → depositItems (when carrying
  items) → schematicSelect (after duct router) → launch (after capture). factoryControl hint
  is explicitly suppressed on the Onset. isTutorial flag = Ground Zero (serpulo), NOT onset.
