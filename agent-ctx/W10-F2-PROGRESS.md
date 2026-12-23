# W10-F2 — Research Data Fixes (progress)

Task: fix research-data bugs found by reviewer W10-R2.
Ownership: `src/game/mindustry/content/techtree.ts`, `src/game/mindustry/game/research.ts`, `src/game/mindustry/ui/dialogs-techtree.ts`.
Do NOT touch: content/units.ts, entities/bullets.ts, inputhandler.ts, hud.ts.

Work list (from W10-R2.md):
1. HIGH — 8 wrong parent edges in content/techtree.ts (#1–#6: coastline, beam-tower, regen-projector, reinforced-conduit, cliff-crusher, slag-incinerator, disperse, peaks).
2. MED #8 — wire unlock/"@available" toasts (nodesNewlyAvailable has no caller).
3. LOW if quick — #9 quietUnlock alwaysUnlocked, #10 re-capture event, #11 pan-clamp dims, #12 checkMargin.

## Milestones

- [boot] Read W10-SHARED-BRIEF.md (incl. batch-2 addendum) + W10-R2.md. Created this file.
- [read] W10-A2.md + its git diff on dialogs-techtree.ts: line-draw rewrite (dstm, 2-pass z, Scl stroke)
  + pan clamp vs Core.graphics dims (R2 finding #11 — ALREADY FIXED by A2, do not touch).
- [verify] Read Java refs myself: SerpuloTechTree.java L474-539 (coastline = saltFlats child, sibling
  of tarFields), ErekirTechTree.java L150-248 (beamTower/regenProjector→beamNode; reinforcedConduit/
  cliffCrusher→turbineCondenser; slagIncinerator→electrolyzer, sibling of oxidationChamber),
  L280-300 (disperse→diffuse, sibling of sublimate), L377-414 (peaks→marsh, sibling of ravine).
- [FIXED #1-#6 HIGH] content/techtree.ts — moved 8 nodes to their Java parents (edit regions now
  L762-809 coastline→saltFlats; L1181-1303 beam-tower+regen-projector→beam-node,
  reinforced-conduit+cliff-crusher→turbine-condenser, slag-incinerator→electrolyzer; L1363-1377
  disperse→diffuse; L1582-1587 peaks→marsh). Post-fix audit: 0 parent mismatches, 375/375 nodes,
  produce flags 38/38 — only remaining diff is the documented caldera/caldera-erekir name alias
  (port registers the erekir preset as 'caldera-erekir', planets.ts L413; Java has no serpulo
  caldera — verified).
- [FIXED #8 MED] unlock toasts wired:
  - game/research.ts: new `UnlockFeedback` interface + `setUnlockFeedback()` (UI hook; research.ts
    must not import hud.ts — cycle) + `contentShowUnlock()` (Java showUnlock() gate; only override
    is StatusEffect→false). UnlockEvent listener rewritten to Java Control L161-175 order:
    showUnlock toast → checkAutoUnlocks cascade → SectorPreset branch: nodesNewlyAvailable() →
    "@available" toast per node. Also added both to researchApi.
  - ui/dialogs-techtree.ts: local HudFragment.showUnlock (L785-872) + showToast(icon, iconLarge=40,
    text) (L744-777) + scheduleToast 3.5s spacing (L728-738) ports — implemented here because
    hud.ts is owned by other agents AND importing it would cycle (hud→ui→dialogs-techtree).
    Bundle keys: "unlocked" ("New content unlocked!"), "available" ("New research available!").
    Registered via setUnlockFeedback at module load (before initTechTree can fire any event).
- [FIXED #9 LOW] research.ts unlockContent quiet path: early-return now `c.unlocked || always`
  (Java quietUnlock checks !unlocked() = unlocked||alwaysUnlocked, UnlockableContent L258-263 +
  L281-285) — no more redundant settings write for always-unlocked content.
- [FIXED #10 LOW] research.ts captureSector: SectorCaptureEvent fired on EVERY capture with the
  `initial` flag (Java Logic.sectorCapture L393-410), so re-captures re-run the auto-unlock
  cascade (Control L177-183).
- [FIXED #15 LOW] dialogs-techtree.ts ItemsDisplay margin(15,12,10,12) — Java margin(10)+
  marginLeft(12)+marginTop(15)+marginRight(12) → top=15,left=12,bottom=10,right=12 (was swapped
  top/bottom).
- [FIXED #16 LOW] ItemsDisplay collapse toggle icon swaps downOpen↔upOpen in update() (Java
  ItemsDisplay L60-64; children[1] = icon Image per the button(text,image,clicked) factory).
- [#11 LOW] pan-clamp dims — ALREADY FIXED by W10-A2 (dialogs-techtree clamp() vs Core.graphics);
  verified present, untouched.
- [#12 LOW] checkMargin — portrait-only (isPortrait() always false on desktop → marginTop(0)
  no-op); documented in the dialogs-techtree header instead of porting.
- [#13 LOW] research hotkey — needs input-bindings port (F1 owns keybinds); noted in header.
- [#14 LOW] objective emoji prefix — needs Fonts emoji map (not ported); skipped.
- [#20 INFO] unlockedOnLand quiet-unlock deviation documented in the PlayEvent handler comment.
- [verify] objectives of all 8 moved nodes byte-identical to Java (type+content+order) —
  agent-ctx/tmp/w10f2-obj-check.ts. bun import of techtree.ts parses ✓.
- [lint] run 1 (mid, after all edits incl. toasts): clean exit 0. run 2 (final): clean exit 0.

## Remaining
- None for W10-F2 scope. Out-of-scope notes for orchestrator:
  - #7 MED Erekir 0.75× rebalance (ErekirRebalanceFactor) — assigned to W10-C2 (units/bullets).
  - #13 research keybind close — blocked on input-bindings port (W10-F1 keybind section).
  - #14 objective emoji prefixes — blocked on Fonts emoji map port.
  - hud.ts showToastIcon (used elsewhere) still lacks scheduleToast spacing; my dialogs-techtree
    toasts have it. Unifying would need hud.ts ownership.
  - Verification pass: visually confirm (a) tech tree lines for coastline/saltFlats/tarFields,
    beam-node subtree, disperse/diffuse, peaks/marsh/ravine; (b) "New content unlocked!" toast on
    first core item pickup + research completion; (c) "New research available!" toast on preset
    unlock (e.g. capture aegis → nodes with OnSector(aegis) reachable).
