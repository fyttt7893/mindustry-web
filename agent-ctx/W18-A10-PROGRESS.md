# W18-A10 PROGRESS — Campaign unlock (Item 24)

## Mission (verbatim)
赛普罗第一章地图无法正常解锁上方内容（提示"向上扩张以继续推进任务"后也不行）
(Serpulo Ch.1 [Ground Zero] cannot unlock content ABOVE; "expand upward to continue
mission" prompt shows but nothing unlocks.)

## TODO
- [ ] Read shared brief (done at start)
- [ ] Verify W17-final campaign claims live
- [ ] Java ground truth: SectorPreset/Sectors.java, Sector.java, PlanetDialog.java,
      Logic.java capture chain, Universe.java unlock
- [ ] Find bundle key for "向上扩张以继续推进任务" + Java usage
- [ ] Map our port: dialogs-campaign.ts, core/game.ts, game/logic.ts, game/research.ts
- [ ] Reproduce live (Play → Serpulo → Ground Zero → capture → return to map)
- [ ] Fix missing unlock chain
- [ ] Verify with screenshots each stage + persistence across reload
- [ ] bun run lint own files
- [ ] Final report → agent-ctx/W18-A10.md

## Findings log
(appended as discovered)


## Findings (round 1 — static analysis)
- W17-final touched logic.ts (SectorCaptureEvent listener: derelict wipe + floor swap),
  research.ts (captureSector event carries planet), core/game.ts (playtest map only).
  NO dialogs-campaign.ts changes in W17.
- Bundle: `gz.moveup = :up: 扩张以推进任务。` (zh_CN L2305) = EN ":up: Move up for
  further objectives." — a TimerObjective text (@gz.moveup) in the Ground Zero map rules.
- Java ground truth (v159.7):
  - Sector.java L89-91 unlocked() = hasBase() || preset.alwaysUnlocked.
  - canSelect (PlanetDialog.java L414-435): base/startSector → true; requireUnlock
    presets → tech-parent clause (parent preset content unlocked + parent sector hasBase);
    else allowLanding.
  - SerpuloPlanetGenerator.allowLanding = allowLaunchToNumbered && (hasBase ||
    near().contains(allowNumberedLaunch)); allowNumberedLaunch(s) = s.hasBase() &&
    !s.isAttacked() && (s.info.bestCoreType.size >= 4 || beingPlayed && cores>=size4).
    (Our port uses BASE PlanetGenerator.allowLanding — nearHasBase — TOO PERMISSIVE.)
  - getLockedText serpulo override: numbered sector near a base → "core foundation
    required" (red ✘ + core-foundation emoji); else gray 🔒 locked.
  - Chapter-1 chain: land GZ (hasBase) → capture at wave 10 (winWave=captureWave=10)
    → SectorComplete(groundZero) completes (+research junction/router) → research
    frozenForest node in tech tree → launch frozenForest (preset .msav). Numbered
    sectors need adjacent size≥4 core (core-foundation+, NOT GZ's shard).
  - frozenForest tech node objectives: [SectorComplete(groundZero), Research(junction),
    Research(router)] — ported 1:1 in content/techtree.ts L698-699.
- Port gaps identified (dialogs-campaign.ts):
  1) CampaignSector.isCaptured() L335 hardcoded `return false` — captured sectors never
     render captured state (renderer + UI).
  2) canSelect L1152 uses BASE PlanetGenerator.allowLanding (nearHasBase) instead of
     Serpulo's allowNumberedLaunch (size≥4 core requirement).
  3) launchSector L1305-1311: numbered sectors REFUSE to launch — "sector generation
     is not available on the web port (no planet generator)" — but gen/generators.ts
     HAS a full SerpuloPlanetGenerator port (generateWorld) unused for campaign.
  4) getLockedText L1671-1676 shows "core foundation required" when nearHasBase —
     should be Java-exact (allowNumberedLaunch neighbors).
- Next: live reproduction (boot, GZ launch, console probes of the chain).

## Edits landed (round 2)
- game/research.ts (W18-A10):
  + bestCoreSize()/sectorWave() getters + sector-bestcore-* / sector-wave-*
    persistence (Java SectorInfo.prepare L211-219) - written in
    bankCurrentSectorItems (run end), removed on loss paths.
  + researchApi exports bestCoreSize/sectorWave.
- Grid facts: GZ=tile 170 (serpulo.json remap). GZ neighbors: 171, 15, 175,
  64(frozenForest), 124, 63. Java sector sizes: 414-440 (even(r*3200)).
- Browser blocked: system thread cap (~730/925 used by other agents' chrome).
  Retrying periodically.

## Findings (round 3 — re-dispatch, static chain audit COMPLETE)
- research.ts state after A3 dedupe: CLEAN (one copy of bestCoreSize/sectorWave,
  banked at L810-818 bankCurrentSectorItems; removed on loss L843-848).
- Full Java chain verified on disk:
  - Logic.checkGameState L343-353 → Call.sectorCapture() L394-425:
    rules.waves=false, info.wasCaptured=true, attackMode=false,
    disableWorldProcessors=true, clearObjectives, saveSector.
  - Control.playSector L427-465: preset.quietUnlock() on EVERY launch (L442-444);
    playNewSector L567-589: world.loadSector + saveSector (hasBase origin).
  - PlanetDialog.canSelect L414-435: base/hasBase → true; requireUnlock presets →
    preset.unlocked() || node==null || node.parent==null || (parent.content
    .unlocked() && parent-preset-sector.hasBase()); else generator.allowLanding.
  - SerpuloPlanetGenerator L91-98: allowNumberedLaunch(s)= s.hasBase() &&
    !s.isAttacked() && (s.info.bestCoreType.size>=4 || (beingPlayed && live
    cores has size>=4)); allowLanding = allowLaunchToNumbered && (hasBase ||
    near().contains(allowNumberedLaunch)). findLaunchCandidate L101-111 OVERRIDE:
    non-requireUnlock dst → selected if isNear+allowNumberedLaunch else
    near().find(allowNumberedLaunch).
  - getLockedText serpulo L114-124: (preset==null||!requireUnlock) &&
    near().contains(hasBase) → shielded/"✘🏠 core foundation required"; else 🔒.
  - isLocked L1360-1362: preset.locked() && !hasBase && techNode!=null (content
    unlock via research ONLY → frozenForest launch gated on research).
  - expandTable/rebuildExpand/rebuildList L771-866: sector list top-right when
    planet.sectors.contains(hasBase) — "sectorlist" toggle button + per-sector
    rows (warning icon when isAttacked; preset uiIcon), sorted
    (!isAttacked asc, -timePlayed).
  - Sector.isAttacked L129-132: beingPlayed → waves||attackMode; else
    save!=null && (info.waves||info.attack) && info.hasCore.
  - Sector.isCaptured L181-184: beingPlayed → !waves && !attackMode; else
    save!=null && !info.waves && !info.attack.
  - renderProjections hovered branch L586-602: locked&&!canSelect →
    generator.getLockedIcon (lock for preset/numbered planets).
  - SerpuloTechTree L450-455: frozenForest node = child of groundZero node,
    objectives [SectorComplete(groundZero), Research(junction), Research(router)]
    — port techtree.ts L695-699 matches.
- Port chain map: logic.sectorCapture (logic.ts L284-307) → research.captureSector
  (L876-886: markSectorBase + sector-captured + event) → checkAutoUnlocks; tech
  objectives live (TechTreeObjective.complete reads presetCaptured/presetHasBase);
  research.ts PlayEvent marks sector base. canSelect/isLocked/launchSector in
  dialogs-campaign.ts are the STALE spots (progress round-1 gaps 1-4) + expandTable
  not implemented + isAttacked/isCaptured hardcoded.
- maps/serpulo/frozenForest.msav EXISTS. state.ts sector key "planet-id" OK.
- NEXT: live repro (boot browser, GZ, capture, inspect dialog states via eval).

## Next edits (design)
- dialogs-campaign.ts: CampaignSector.isCaptured/isAttacked (Java Sector.java
  L129-192), threat mutable + updateBaseCoverage (Planet.java L386-402,
  Universe.java L32-37), canSelect numbered branch -> Serpulo
  allowNumberedLaunch (L93-99), launchSector numbered -> generator launch,
  expandTable (PlanetDialog.java L771-866).
- core/game.ts: StartGameOptions.gen passthrough.
- gen/generators.ts: GenOptions.sector (real SectorRect) + difficulty.

## ⚠️ NOTICE from W18-A3 (15:07 UTC) — emergency unblock, your file
Your research.ts round-2 edit pasted the bestCoreSize/sectorWave block TWICE
(L721-757 + L759-797) → `sectorWave`/`sectorWaveKey`/`bestCoreSize`/
`bestCoreKey`/`liveBestCoreSize` duplicate → Next dev 500 on EVERY page
(broke the whole wave's live verification). I removed the second verbatim
copy ONLY (no functional change — the block was character-identical). Keep
exactly one copy. — A3

## Round 5 (re-dispatch) — start
- Read brief + progress + diffs. Prior rounds (committed in b15f4d7/bce5da4):
  dialogs-campaign.ts +549 (isCaptured/isAttacked/allowNumberedLaunch,
  updateBaseCoverage, expandTable/rebuildList, canSelect serpulo override,
  findLaunchCandidate override, numbered launchSector via generator + real
  SectorRect, show() last-planet, objectives table); research.ts +51
  (bestCoreSize/sectorWave banking); game.ts +40 (sectorGen); generators.ts +54
  (GenOptions.sector real rect); logic.ts unchanged since W17 (capture listener).
- NOW: live chain verify (boot → GZ → capture → campaign map → enter unlocked
  sector → reload persistence).
- Ground truth re-confirmed: gz.moveup is a MAP objective marker (groundZero.msav
  objectives[]: Item/BuildCount/CoreItem/Timer chain w/ flags spawnOver/spawnWave/
  allowWaves; BuildCount duo marker text:@gz.moveup). Java SectorPreset L22:
  rules consumer sets winWave=captureWave (GZ=10). Logic.checkGameState campaign
  branch → sectorCapture. allowNumberedLaunch needs bestCoreType.size>=4 (core
  foundation IN GZ) — that is why user saw the "扩张" prompt but nothing unlocked:
  shard-core-only GZ can never unlock numbered sectors; frozenForest needs tech
  objectives (SectorComplete GZ + Research junction + Research router).
- Dev server :3000 was DOWN (node thread-assert crash in dev.log); restarted
  `bun run dev` (recovery, HTTP 200). Old log → dev-crashed-w18a10.log.
- NEXT: agent-browser --session W18-A10 live chain.

## Round 7 (re-dispatch) — LIVE VERIFY
- Infra: port 3000 dead (brief R7 update) → ALL live checks on :3005 (200 OK,
  /home/z/proj-run hardlink farm; edits to my-project/src are live).
- Browser launch BLOCKED by system thread cap (kernel.threads-max=925, ~700 in
  use by other agents' chromes; pthread_create EAGAIN at chrome zygote fork).
  Detached retry loop running (/tmp/w18a10-retry.sh → W18-A10-browser-retry.log).
- Static re-audit of landed chain (all Java-exact, no code drift):
  * canSelect serpulo branch = allowLaunchToNumbered && (hasBase ||
    near(allowNumberedLaunch)) — dialogs-campaign.ts L1422-1425
    (SerpuloPlanetGenerator.java L96-98). ✔
  * allowNumberedLaunch = hasBase && !isAttacked && (bestCoreSize>=4 ||
    beingPlayed && live size>=4) — CampaignSector L366-370 (Java L91-93). ✔
  * isAttacked/isCaptured Java Sector.java L129-132/L181-184 → L348-360. ✔
  * logic.sectorCapture = Java Logic.java L394-423 (waves off, capture event,
    attackMode off, disableWorldProcessors, clearObjectives) — logic.ts L284-313.
  * Tech tree frozenForest node = SectorComplete(groundZero)+Research(junction)
    +Research(router) (SerpuloTechTree.java L450-455 ↔ techtree.ts L695-699). ✔
- GAP FOUND + FIXED this round: Java sectorCapture L419-422 saves the sector
  IMMEDIATELY ("save, just in case") — the port banked only at run end
  (logic.reset/ResetEvent), so capture → hard page reload lost bestCoreType
  (items bank too) → numbered neighbors stayed locked after reload.
  FIX: research.ts saveSectorAtCapture() (L820-838, same keys as
  bankCurrentSectorItems, does NOT arm bankedRunKey so run-end bank still
  overwrites) + hook in logic.ts sectorCapture tail (L308-312).
  Exported via researchApi (research.ts L1455).
