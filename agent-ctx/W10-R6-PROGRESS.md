# W10-R6 Progress — REVIEW track: unit.ts entity review

Task: Review unit.ts merged UnitComp port vs Java v159.7. REPORT ONLY — no source edits.
Note: task said "unit.ts ~6,257 LOC" — actual: `entities/unit.ts` = 1,471 LOC; the 6,257-LOC
file is `content/units.ts` (UnitType/Weapon/WeaponMount port). Both reviewed + `graphics/unitrenderer.ts` (607).

## Milestones

- M1 (done): Read entities/unit.ts (1,471 LOC) fully; content/units.ts Weapon/WeaponMount/UnitType
  sections (L484-1730) + grep sweep of the rest; graphics/unitrenderer.ts fully; game/logic.ts update loop.
- M2 (done): Read Java: UnitComp (988), ShieldComp, HealthComp, StatusComp, MinerComp, WeaponsComp,
  ItemsComp, VelComp, PhysicsComp, TimedKillComp, BlockUnitComp (partial), BuilderComp (L1-160),
  AIController, FlyingAI, GroundAI, MinerAI, Weapon.java update/shoot/bullet, UnitType.init/draw/
  drawItems/drawShield, StatusEffect.update, Units.java (kill chain/invalidateTarget/closestTarget),
  arc Mathf (round/approachDelta/equal), arc Vec2 (setLength/approachDelta), Predict.java,
  annotations EntityProcess.java (merge order!) L431-580.
- M3 (done): Derived exact Java merged update() order (EntityProcess L462: priority asc, then
  alphabetical comp name): VelComp(-1) → Builder → Health → Items → Miner → Shield → Status →
  UnitComp(incl. controller.updateUnit L839) → Weapons. TS order differs (documented header).
  Confirmed heal(float) merge = BOTH bodies (HealthComp heal + UnitComp wasHealed) — healing works
  in v159.7. Confirmed kill() → Call.unitDeath → killed() chain. finalWorldBounds=250 ✓,
  mineTransferRange=220 ✓, minArmorDamage=0.1 ✓. Mathf.round(int,int) IS floor → TS itemCapacity
  formula correct. Confirmed no maxSpeed clamp in Java. Confirmed NO per-mount ammo in v7.
- M4 (done): Report written to agent-ctx/W10-R6.md. 40 findings (3 HIGH, ~17 MEDIUM, rest LOW),
  physics + combat audits, N/A list. No source files edited.

## Key findings (summary — full table in W10-R6.md)
HIGH: (1) status damage/heal tick semantics wrong (needs damageContinuousPierce, per-frame);
(2) Predict.intercept missing everywhere (G14 confirmed — weapon autoTarget + AI aim + faceTarget);
(3) dead-unit update/render pipeline missing (no wreck fall, renderer skips dead → wrecks vanish).
MEDIUM: boost/elevation never changes (canBoost units stuck grounded), floor statuses never
applied, closestCore = cores[0] not nearest, drowning/floor damage/kill-on-solid missing,
mine beam never drawn, per-mount AI targeting missing (single target + maxRange), unitShieldBreak
never fired, MinerAI always mines copper, abilities never update, MinerComp partial offload
semantics, land/walk fx + trails + unit cap + GroundAI unstick missing.

- M5 (final): Report delivered at `agent-ctx/W10-R6.md` (Verdict / 30-row Findings table /
  Physics audit / Combat audit / N-A list). Zero source edits confirmed (only agent-ctx/*.md
  touched). Lint not run (no code changed — REPORT ONLY).
