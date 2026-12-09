# W14-F4 PROGRESS — game-critical patch application (R2c turrets + R2b campaign)

## Task
Apply R2c/R2b exact report patches (gameplay/campaign-breaking), typecheck after each.

## Ownership
- world/blocks/turrets.ts (R2c T1/T2/T3/T4/T7/T8/T9/T10)
- content/blocks.ts L4561 + blocks-def.ts L224-228 (R2c T5 — sanctioned by queue)
- input/inputhandler.ts L3823 ONLY (R2c T6 basePrefix — sanctioned surgical line)
- ui/dialogs-campaign.ts (R2b B1), game/research.ts + logic.ts stats (R2b B2/B3)

## Milestones
- [x] Read W14-SHARED-BRIEF.md, W14-R2c.md, W14-R2b.md; read Java ContinuousLiquidTurret/LaserTurret/BaseTurret/Turret/ShootSummon/LiquidTurret/ItemTurret
- [x] **T1 APPLIED** (turrets.ts): ContinuousLiquidTurretBuild + activated ramp, updateTile, canConsume, shouldConsume, useAmmo, peekAmmo, hasAmmo, hasCorrectAmmo(true, documented deviation), shouldActiveSound, getAmmoContent, getAmmoFraction — R2c exact patch, Java ContinuousLiquidTurret.java L64-143 verified line-by-line.
- [x] **T2 APPLIED** (turrets.ts): LaserTurretBuild.updateCooling no-op (Java LaserTurret.java L47-50). Cooling math re-verified: handleReload gate `reloadCounter < reload` is true throughout meltdown's DOWN-counting cooldown → generic updateCooling increment `used·heatCapacity·coolantMultiplier(=1)·ammoReload·eff` cancels updateTile's decrement `used·heatCapacity·coolantMultiplier(=1)` at eff 1. No-op = only the decrement runs, Java-exact.
- [x] **T3 APPLIED** (turrets.ts + defense.ts): TurretBuild.turRotation 0→90 (BaseTurret.java L114); TurretBuild.placed() snap `if (block.rotate) turRotation = rotdeg()` (Turret.java L270-275; port hook = buildblock.ts constructFinish L808 build.placed() ≙ Java placeEnded site). Removed PointDefenseTurretBuild's redundant local `override turRotation = 90` + stale comment (dispatch-sanctioned).
- [x] **T4 REJECTED** (report patch would regress): R2c misread Java scoping. Blocks.java L4559 `heatColor = heatc;` sits in the anonymous DrawTurret initializer NESTED in the anonymous ContinuousLiquidTurret initializer — DrawTurret/DrawBlock have NO heatColor field (verified: full field list + grep), so the assignment targets the ENCLOSING block instance's Turret.heatColor (Turret.java L114, public) = sublimate block.heatColor = fa2859. DrawTurret.drawHeat L140 reads block.heatColor → vanilla sublimate heat glow IS fa2859 (pink), NOT ab3400. Port rig-level fa2859 is already Java-exact (port comment at rig L2581 documents this correctly). ContinuousTurret extends Turret confirmed (chain reaches heatColor). NO EDIT.
- [x] **T5 APPLIED** (blocks.ts L4561 + blocks-def.ts): malign ShootSummon `delay: 20` → `spread: 20` (ShootSummon.java L8-13/L20-24 — 4th ctor arg is ±rotation spread; Blocks.java L6246 `new ShootSummon(0f, 0f, circleRad, 20f)`; port dispatch turrets.ts L1268 reads pattern.spread). `delay?: number` dropped from ShootPatternData (grep: never read).
- [x] **T6 APPLIED** (inputhandler.ts L3823-3826, sanctioned surgical line): plan-ghost base fallback `block-${size}` → `${basePrefix}block-${size}` (DrawTurret.java L168-169; erekir = reinforced-block-N).
- [x] **T7 APPLIED** (turrets.ts): logicControlTime 60*10 → 60*2 at controlShoot/controlShootTarget (Turret.java L38 + L384/L395).
- [x] **T8 APPLIED** (turrets.ts): LaserTurretBuild.updateShooting + `!this.charging()` gate (LaserTurret.java L125).
- [x] **T9 APPLIED** (turrets.ts): ItemTurretBuild.hasAmmo + handleItem splice+push → true swap semantics (Turret.java L699, ItemTurret.java L177).
- [x] **T10 APPLIED** (turrets.ts): LiquidTurretBuild.acceptLiquid Java-exact switch threshold `1/ammoMultiplier + 0.001` (LiquidTurret.java L144-148).
- [x] **B1 APPLIED** (dialogs-campaign.ts — R2b 3-part patch + 3 Java-exact completions the patch needs to actually unblock the loop):
  1. CampaignSector.hasBase() dynamic: current-sector → `state.isGame && !state.gameOver`, others → hasSectorBase flag (Sector.java L135-137).
  2. canSelect preset clause → dynamic Java L426-432: contentUnlocked(reg) || node==null || node.parent==null || (parent unlocked && (parent not preset || presetHasBase(parent))).
  3. launchSector: unlockContent(reg, {quiet:true}) on every launch (Control.playSector L442-444) — folded into the existing reg lookup.
  4. COMPLETION isLocked (PlanetDialog.java L1360-1362): was `!preset.alwaysUnlocked && !hasBase` — with only parts 1-3 the launch button would STILL be disabled forever (researched-but-uncaptured sector stays "locked"); now `!contentUnlocked(reg) && !hasBase() && TechTree.node(reg) != null` (preset.locked() ≡ !contentUnlocked; techNode==null → never locked).
  5. COMPLETION Sector.unlocked() (Sector.java L89-91): hasBase() || preset.alwaysUnlocked (feeds the renderSectors gate + preset-icon chain).
  6. COMPLETION renderSectors color: `sec.preset.unlocked()` (preset CONTENT state, contentUnlocked(reg)) instead of the fresh-save proxy sector.unlocked() (PlanetDialog.java L459-465).
  Also: presetContent() helper on CampaignSector; stale ctor/canSelect comments updated; SectorPreset switched to a value import (instanceof). Flow verified end-to-end: capture GZ → frozenForest selectable (parent clause) + button "locked" w/ objectives → research node → launch enabled → re-entry shows "sectors.go".
- [x] **B2 APPLIED** (research.ts registerCampaignListeners): new GameOverEvent listener sets `state.stats.wavesLasted = state.wave` + `state.won = Vars.player.team === event.winner` (Control.java L132-137 handler + Logic.gameOver L433-439) — unconditional, idempotent on the non-campaign path; fixes "Wave: 0" on every campaign loss. Placed in research.ts (ownership) instead of R2b's dialogs-gameover.ts site — same event chain, dialog reads stats 180 ticks later.
- [x] **B3 APPLIED** (research.ts): presetHasBase + planetHasBase current-sector branches `state.isGame` → `state.isGame && !state.gameOver` (Sector.java L135-137 gameOver exclusion).
- [x] lint once (CLEAN), final report W14-F4.md written
- Final tsc: 0 src/ errors. All queue items done (T4 rejected with Java-scoping evidence).
