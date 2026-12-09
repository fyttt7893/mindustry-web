# W13-A1 PROGRESS — C7 cross-sector research pool

Task: Implement W12-F7b's P2 patch spec (W12-F7.md Remaining) — per-sector item banks
persisted via Core.settings keys, Java ResearchDialog L212-299 rebuildItems pooling ALL
sectors with bases, proportional cross-sector deduction on research spend, menu research,
bank-restore-on-reentry (loadout skipped on re-entry). Files owned:
- src/game/mindustry/game/research.ts
- src/game/mindustry/ui/dialogs-techtree.ts
- src/game/mindustry/game/logic.ts

Hazards F7b fixed vs F3 sketch (MUST honor):
1. Restore gate = bank-key EXISTENCE (settings.has), NOT hasSectorBase (PlayEvent marks base
   BEFORE loadout block → hasSectorBase gate would starve GZ first entry).
2. Loadout SKIPPED on re-entry (else bank+loadout duplicate).

Java ground truth to diff: ResearchDialog.java L212-299, Sector.java L213-247 (removeItem/items),
SectorInfo item storage.

## Milestones
- [t0] Read W12-SHARED-BRIEF (incl. W13 wave section + ground rules), W12-SUMMARY, W12-F7.md
  (full P2 spec), W12-F3.md (original sketch + its 2 hazards list). Progress file created.
- [t1] Java ground-truth diff COMPLETE (vs F7b spec):
  - ResearchDialog.java L212-299 rebuildItems: rootPlanets from content.planets()
    (techTree==lastNode || lastNode.planet==planet, fallback serpulo), pool = every
    sector hasBase() && !isFrozen() on rootPlanets, values += Math.max(amount,0);
    ItemSeq.add(negative): percentage = amount/max(total - curSectorAmount, 1)
    (curSectorAmount = 0 when active sector not cached), other sectors first
    toRemove = min(counter, min(ceil(%*available), available)) + persist via
    sector.removeItem→saveInfo, active sector LAST toRemove = min(seq.get, counter)
    via curSector.removeItem → LIVE storage.
  - Sector.java: hasBase L135-137 (excludes current sector when state.gameOver!),
    isFrozen L139-141 (no port analog — no invasions), isBeingPlayed L148-151
    (!gameOver), items() L235-247 (isBeingPlayed → defaultTeam.items() LIVE, else
    info.items), addItems/removeItem L207-233 (isBeingPlayed → live storage write,
    hasBase → info.items + checkNegative + saveInfo).
  - Team.java L83-85 items() = core().items — ONE shared module (CoreBuild
    .onProximityUpdate L705-712 shares `items` across ALL cores of a team; port
    storage.ts L83-87 mirrors it) → F7b's per-playerCore SUM would double-count
    multi-core sectors; implemented as single defaultTeam.core().items read
    (Java-exact refinement, documented).
  - SectorInfo.prepare L198-219: items = defaultTeam.core().items copy (empty if
    core null), hasCore = core != null → lost run = empty + no base. Java re-entry:
    Control.playSector L452-458 slot.load (save: buildings+items, NO logic.play →
    no loadout); lost/hadNoCore → SectorDamage path → playNewSector → FRESH +
    loadout. → Port: on ResetEvent with state.gameOver (lost) REMOVE the bank key
    (fresh+loadout re-entry, not banked-empty-restore); else bank items.
  - Logic.play L276-289 loadout gate + CoreBlock/StorageBuild sharing verified.
  - run-end paths all run state.reset() (game.ts startGame/loadSave/quitToMenu,
    dialogs.ts runLoadSave/restartGame/quit) → ResetEvent fires BEFORE teams/rules
    clear (state.ts L1902-1924) → banking there is safe + idempotent (2nd fire is
    menu-state no-op).
- [t2] UNIT 1 LANDED (research.ts): ResetEvent import; sector-items bank helpers
  (sectorItemsKey/defaultTeamCoreItems/snapshotCoreItems/bankCurrentSectorItems/
  hasSectorItems/loadSectorItems/saveSectorItems after markSectorBase); campaignItemPool
  REPLACED with cross-sector version (rootPlanets param, active=!gameOver gated,
  preset+active sector enumeration, Math.max clamps, proportional ceil deduction,
  other-banks-first persisted, active live-module LAST); ResetEvent listener in
  registerCampaignListeners (bank on normal end, remove key on loss); researchApi
  extended with the 4 bank fns; module header documents the new settings key.
  `bunx tsc --noEmit`: src CLEAN (only pre-existing agent-ctx/skills errors).
- [t3] UNIT 2 LANDED (dialogs-techtree.ts): rebuildItems computes rootPlanets
  (Java L216-227: rootForPlanet(p)===lastNode || lastNode.planet?.name===p, fallback
  serpulo) and passes them to campaignItemPool; pool field doc updated. tsc CLEAN.
- [t4] UNIT 3 LANDED (logic.ts): play() — bankExists gate (bank-key existence per
  F7b hazard #1) skips the loadout on re-entry; restore block (clear + add bank +
  storageCapacity clamp = SectorInfo.updateState L186-194) into defaultTeam.core()'s
  shared module; logic.reset() calls bankOnRunEnd() BEFORE Groups/world clear.
- [t5] CRITICAL BUG FOUND+FIXED (harness-driven): logic.reset() clears the WORLD
  (unregistering cores) BEFORE state.reset() fires ResetEvent → the listener's
  snapshot read an EMPTY team on quit/load-save/restart paths (bank = {}). Fix:
  research.bankOnRunEnd() = single idempotent run-end entry (bank on normal end,
  REMOVE key on loss/gameOver) called explicitly at the top of logic.reset() +
  from the ResetEvent listener, guarded by a bankedRunKey run-key flag; flag cleared
  on PlayEvent (new run) AND WorldLoadEvent (save-load run start — game.ts loadSave
  has no PlayEvent). Java analog: Control saves the sector BEFORE Logic.reset
  (Control.java L437-440, dispose L598-608).
- [t6] VERIFICATION (headless bun harnesses, no browser):
  - agent-ctx/W13-A1-pool-test.ts (menu path): 15/15 PASS — pool sums banks by
    rootPlanets with Math.max clamps; erekir/serpulo isolation; proportional
    deduction 5000+3000 −100 → 4937/2963 (ceil(0.0125·5000)=63, counter-capped 37);
    >stock drain (percentage>1 → ceil≥available); persistence; negative clamp.
  - agent-ctx/W13-A1-reentry-test.ts (E2E, real groundZero.msav load + logic.play):
    17/17 PASS — first entry (no bank → loadout path; base marked by PlayEvent
    BEFORE loadout block = F7b hazard #1); run end banks live core items through
    logic.reset's world-clear; re-entry restores 1234 copper (loadout skipped =
    F7b hazard #2); in-game pool live 1234 + bank 3000 = 4234; remove(1000) drains
    the OTHER bank first (3000→2000), live core untouched; remove(2500) drains bank
    to 0 then live core pays 500 (1234→734) = Java active-sector-LAST; loss
    (gameOver) removes the bank.
  - `bunx tsc --noEmit`: my 3 files CLEAN. 3 transient errors in
    world/blocks/turrets.ts (shotsCount/spreadPerShot on TurretBuild) are the
    CONCURRENT W13-A2 agent's in-flight edits — not mine, verified via git diff
    (turrets.ts +569 lines, untouched by me). `bun run lint` 2×: CLEAN (exit 0).
- [t7] Report written: agent-ctx/W13-A1.md.
