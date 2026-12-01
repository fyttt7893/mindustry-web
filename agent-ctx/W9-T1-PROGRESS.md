# W9-T1 Progress — Tech Tree Data + Research Logic Layer

## Milestone 0 — Context gathered (turns 1-20)
- Read: W9-SHARED-BRIEF, W8-SUMMARY, content/techtree.ts (data, 1665 lines, Serpulo+Erekir
  trees with objectives/requirements/multipliers/produce markers), Java TechTree.java,
  Objectives.java, UnlockableContent.java, Universe.java, Control.java (playNewSector,
  checkAutoUnlocks), Logic.java (sector capture), ResearchDialog.java (spend/canSpend/
  selectable/locked + items pool), Block.java researchRequirements (exact formula).
- Port state discovered:
  - `core/content.ts`: ContentLoader with getByName(type,name); UnlockableContent has
    `unlocked` field (bool) but no techNode map.
  - `world/block.ts`: researchRequirements() ALREADY ported 1:1 (L1534-1546) incl.
    researchCost/researchCostMultiplier + getDependencies().
  - `type/types.ts`: Planet.techTree: TechNode|null (data type); SectorPreset with
    planet+sector ids; Item/UnitType classes; ItemStack.
  - `core/state.ts`: GameRules.researched Set<string> (multiplayer-only in Java);
    state.rules.sector = "planetName-sectorId" string; state.isCampaign.
  - `core/vars.ts`: appSettings() = localStorage-backed Settings ('arc-settings').
  - `core/events.ts`: Events.on/fire + UnlockEvent, ResearchEvent, SectorCaptureEvent,
    WinEvent, WorldLoadEvent.
  - `ui/hud.ts` PlacementFragment.getUnlockedByCategory L1659: currently NO unlock gate
    ("no research system yet: sandbox-like") — needs my minimal wiring edit.
  - `ui/dialogs-campaign.ts`: launchSector stamps rules.sector; uiResearchStub() for
    tech tree button (W9-T2 replaces); CampaignSector.hasBase() returns false.
  - core-shard + core-bastion already alwaysUnlocked=true in blocks.ts (Java 1:1) so
    tech tree roots are always visible. groundZero/onset presets alwaysUnlocked.
- KEY Java facts for implementation:
  - Research state persistence = Core.settings per-content keys `<name>-unlocked` (bool)
    + `req-<content>-<item>` (int finished amounts) — GLOBAL, not per-universe.
  - Erekir multipliers: set on root via context() AFTER root ctor → apply to children
    only (root reqs NOT multiplied). All items 0.9; oxide .5/surge-alloy .7/carbide .3/
    phase-fabric .2.
  - TechNode auto-objectives: SectorComplete(parent preset) when parent is sector preset;
    Research(dep) for each content dependency.
  - unlock(): guard `!unlocked && !alwaysUnlocked`, put setting, onUnlock, UnlockEvent.
  - selectable(node) = content.unlockedHost() || all objectives complete;
    locked(node) = !content.unlockedHost().
  - spend(): per-req used = max(min(req.amount - finished.amount, items.get(item)), 0);
    items.remove; finished += used; complete → unlock(node) (+ parent chain in MP);
    node.save(); fires ResearchEvent + Sounds.uiUnlock.
  - checkAutoUnlocks(): unlock nodes with no requirements, parent unlocked, objectives ok.
  - playNewSector → saveSector → sector.hasBase()=true (port: mark on WorldLoadEvent).
  - Sector capture (wasCaptured) on campaign win (port: WinEvent listener).
  - Control L719: in campaign, core items each unlock (item content unlocked when in core).
- NEXT: write game/research.ts (graph build + state + objectives + spend + persistence),
  minimal wiring: hud.ts unlock gate, launcher.ts initTechTree() call after content load,
  WorldLoadEvent/WinEvent subscriptions for sector base/capture markers.

## Milestone 1 — W9-T1c continuation (implementation + fixes)
- Verified in-flight research.ts (977 lines from T1): tree builds 375 nodes
  (serpulo 223 = Java 223; erekir 152 = Java 156 − 4 commented-out Java nodes
  [slag-centrifuge, heat-reactor, fissile-matter, gallium] → data 1:1).
  Data naming (camelCase presets, renames) all resolves — no skip warnings.
- FIXED in research.ts:
  1. TS error: 'produce' not in TechObjective union (union extended locally).
  2. Assembler unit research costs: UnitFactory plans and UnitAssembler plans
     both match `plans` structurally — factory loop now requires ItemStack
     entries; assembler branch implements Java getRequirements L1339-1353
     (block payload → build cost × amount; unit payload → TOTAL requirements
     × amount) + getTotalRequirements reconstructor-chain recursion w/ memo.
  3. UnitType getDependencies objectives (reconstructor blocks + cost items).
  4. Core-item unlock moved from PlayEvent (fires BEFORE loadout lands in
     core) to Trigger.afterGameUpdate (Java Control.update L717-720, non-quiet
     unlock()). markSectorBase + unlockedOnLand stay on PlayEvent.
  5. roundAmount: added missing >=10 → round-to-10 step (Java UI L820-822).
- MINIMAL cross-file edits (noted): block.ts roundStep Math.round→Math.trunc
  (Java Mathf.round truncates; also fixes scaledHealth), roundQuantity made
  exact (was approximate; only used by researchRequirements), per-item
  researchCostMultipliers applied (Java Block L1276). hud.ts L1812 liquidDrop
  cast to FloorBlock (TS2339 fix). dialogs-campaign.ts launchSector: +2 lines
  stamping rules.winWave = preset.captureWave (SectorPreset.rules L22) —
  REQUIRED for sector capture (Logic win branch needs winWave>0) + imports.
- NEXT: browser verification (costs vs Java ground truth, research flow,
  persistence, campaign vs sandbox gating).

## Milestone 2 — W9-T1v verification (costs audited vs Java ground truth)
- Static audit of research.ts complete vs Java TechTree.java/UnlockableContent.java/
  Objectives.java/ResearchDialog.java/UnitType.getRequirements — semantics match
  (roundAmount incl. the >=100→round-to-100 step IS Java behavior, initially
  suspected wrong — verified against core/UI.java L811-826).
- COSTS VERIFIED 1:1 in browser (eval, session W9-T1v):
  - conveyor copper:5 (Java explicit L2073) ✓ mechanical-drill copper:10 (L2873) ✓
  - router copper:100 (derived 127.7→120→100) ✓ junction 100 ✓
  - mend-projector copper:1500/lead:3300/titanium:700/silicon:1200 (hand-computed
    from Java L1933 formula) ✓
  - units: dagger silicon:5/lead:5 (plan 10/10 ×0.5 mult), mace silicon:2000/
    graphite:2000 (additive-reconstructor consume 40/40 ×50), flare silicon:7
    (15×0.5 trunc), nova 1500/1000/1000 (×50) ✓
  - erekir multipliers: duct 4 (explicit 5×0.9), duct-router 27 (30×0.9),
    duct-bridge 90 (derived 100×0.9 w/ block mult 0.3), reinforced-conduit 270
    (300×0.9) ✓
- Browser session recovered after stale-chrome issue (pkill + reopen).
- NEXT: campaign E2E (spendNode deducts core items), sandbox vs campaign build
  menu gating, persistence reload, objective locking.

## Milestone 3 — W9-T1v2 final E2E (all 4 checks PASS; mission complete)
- E2E 1 spendNode (campaign serpulo-170 via full UI flow Play→Campaign→Serpulo→
  OK→GroundZero→Launch): 0 copper → refused (used:[], not unlocked); 3 copper →
  partial 3/5 recorded; +2 → completed, core deducted EXACTLY 5 total, unlocked,
  keys req-conveyor-copper=5 + conveyor-unlocked=true written. canSpend matches Java.
- E2E 2 gating: campaign fresh UI shows only category-distribution +
  category-effect; distribution pane = ONE button block-conveyor; effect =
  core-shard+core-bastion (alwaysUnlocked, Java 1:1). Sandbox custom game: all 10
  categories, 26 distribution buttons = full computed set.
- E2E 3 persistence (full reload): conveyor/router/junction unlocked flags,
  junction partial 30/100, conveyor 5/5, sector-base-serpulo-170 + captured all
  survive via arc-settings localStorage. router research cascaded junction+conveyor
  unlocks (parent chain, Java unlock L602-625). Test state cleaned afterwards.
- E2E 4 objectives: sectorComplete/onPlanet/onSector-gated nodes selectable=false
  with localized display ("Capture Cratered Battleground", "Control Sector On
  Erekir", "???" masking). captureSector → checkAutoUnlocks → frozenForest
  auto-unlocked (cascade verified).
- BUG FOUND+FIXED: content/planets.ts serpulo presets held Java ORIGINAL positions
  (groundZero 15) not the planets/serpulo.json-remapped real ids (groundZero 170)
  → presetHasBase/presetCaptured always false. Fixed with SERPULO_PRESET_REMAP
  (planets.ts L347-374, mirrors Java SectorPreset.initialize L88-95; erekir
  identity — verified). Cross-file edit noted in report.
- CROSS-TASK REQUEST filed: campaign starting items (rules.loadout copper 100)
  never applied to core on launch (Java FileMapGenerator L120-122) — W9-A4's
  launchSector; port core starts with 0 items.
- lint clean; final report W9-T1.md written (design→implementation→cost table→
  E2E→public API for W9-T2). MISSION COMPLETE.
