# W14-A6b PROGRESS — Database UI 1:1 (round-7 items 7 + 12)

Task: apply R3 patches **P1–P6, P8–P11, P13, P14** (NOT P7/P12 — F3 owns those)
to `src/game/mindustry/ui/dialogs-info.ts` (+ production.ts/block.ts stat sites per R3).
Verify each patch against Java v159.7 (/home/z/mindustry-ref/mindustry) before applying.
No browser (D1b captures evidence). Typecheck after each unit.

## Ownership
- ui/dialogs-info.ts (DatabaseDialog + detail panes + StatValues ports)
- production.ts drill stat emit sites (only where R3 patches point — P1 fallout only)
- block.ts stat sections per R3 (none in patch list; only if P fallout)
- Do NOT touch: widgets.ts (A2b), P7 svBoosters liquid iteration, P12 drills (F3)

## Milestones
- [x] M0 brief+R3 read, progress file created
- [x] M1 SURVEY (surprise: predecessor A6 landed MORE than the brief said):
  - ALREADY APPLIED by A6 (verified vs Java, keep): P1 contentName→c.localizedName
    (L129); P10 menu unlock gating (!isCampaign&&!isMenu)||unlocked (L215);
    R3-02 DB rework (planet tab strip, ONE scroll pane, all.margin(20/0/30),
    category headers+dividers, tag sub-headers, icon grid, fillers, shift-click
    copy, banned-cross sort); R3-05 planet filtering (computeDatabaseTabs via
    shownPlanets, allDatabaseTabs); search no-trim; P7-lookalike allLiquids in
    svBoosters/svSpeedBoosters (F3's P7 already in, leave); P12(b) BurstDrill
    drillTier/drillSpeed + plain booster (F3's P12 partial, leave).
  - STILL MISSING (my work): P2, P3, P4, P5, P6(+R3-19 statLiquidConsumed),
    P8, P9, P11, P13, P14. All verified against Java v159.7 this session:
    Weapon.java L186 (space), UnitType.java L792 + arc Strings.java L304-321
    (unit dropped), ContinuousTurret.java L29-36 (remove inaccuracy),
    LaserTurret.java L26-34 (input, baseReload=false, this::consumesLiquid),
    ContinuousLiquidTurret.java L32-38 + StatValues.java L648-651/L692
    (statLiquidConsumed title suffix + multiplier guard),
    StatValues.java L550 ([lightgray]), ThermalGenerator.java L49 (tiles row),
    DatabaseDialog.java L39 + BaseDialog.java L27-39 (shouldPause),
    ContentInfoDialog.java L104 (content.unlocked()), CoreBlock.java L138
    ('?' button, unlockedNow gate).
