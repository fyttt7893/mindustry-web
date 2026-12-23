/**
 * auxiliary.ts — port of MindustryX AuxiliaryTools (the auxiliaryTools
 * OverlayUI window) + AutoFill (一键装填) + the ArcOld.updatePlayer consumers
 * of its toggles (forceBoost / autotarget).
 *
 * Java sources: TinyLake/MindustryX
 *  - `src/mindustryX/features/ui/toolTable/AuxiliaryTools.java` (whole
 *    file):
 *    - L27-40 ctor: `Table(Styles.black6)`; rebuild(); `Trigger.update` —
 *      while an AI is selected and the player lives, BuilderAI.rebuildPeriod
 *      = 10, `selectAI.unit(player.unit()); selectAI.updateUnit();
 *      player.boosting = unit.isShooting` (player-unit AI takeover).
 *    - L42-78 rebuild: defaults().size(40); the four AI toggle buttons
 *      (ArcMinerAI→mono/矿机AI, BuilderAI→poly/重建AI, RepairAI→mega/修复AI,
 *      DefenderAI→oct/保护AI, L44-47); the AI settings gear (L48 — see
 *      deviations); the buildTower button queueing the team's destroyed-
 *      block plans into the build list (L51-60); the copper AutoFill toggle
 *      (L61-62, with the SettingsV2.bindQuickSettings long-press panel);
 *      toggleButton autotarget/forceBoost/detach-camera (L63-65); the
 *      mobile-only rows (L67-77) are not ported (desktop port).
 *    - L85-93 toggleButton: writes Core.settings + announces
 *      bundle.toggleState(desc, on/off).
 *  - `src/mindustryX/features/AutoFill.kt` (whole file): 一键装弹/装填 —
 *    give the carried stack to the building under the cursor / a just-built
 *    turret (tryFill L35-47 via BlockBuildEndEvent L50-55); take the same
 *    resource from nearby cores/warehouses while below half capacity
 *    (update L58-74, nearest storage with the item); per-building cooldown +
 *    minFill sliders and storage/distribution category filters (L22-26).
 *  - `src/mindustryX/features/ArcOld.java` L172-215 updatePlayer — the
 *    consumer of the forceBoost/autotarget toggles: forceBoost →
 *    player.boosting = true; autotarget (desktop, select not held) →
 *    validate/retarget via Units.closestTarget + Predict.intercept →
 *    player.shooting = true + unit.aim(intercept).
 *
 * Deviations (documented):
 *  - The AI settings gear (L48 + L103-126) is dropped: it edits
 *    ArcMinerAI.toMine — an MDTX-specific miner AI the port does not have
 *    (the port's MinerAI is the vanilla one; no ore filter exists).
 *  - The four AI buttons use the port's vanilla AI controllers
 *    (ai/types/*) with the upstream icons/tooltips/checked semantics.
 *  - bindQuickSettings' >500ms LONG-press opens the AutoFill settings float
 *    panel; the port opens it on SHIFT-click (replacing the internal button
 *    clickListener — arc reflection — is not portable).
 *  - `Vars.indexer.findTile` (no indexer in the port) → nearest StorageBlock
 *    scan over team data().buildings within buildingRange (same result on
 *    the port's building list, O(n)).
 *  - `Call.transferInventory / Call.requestItem` → the port's local
 *    equivalents (inputhandler.ts tryDropItems' acceptStack/handleStack
 *    path and blockinv.ts requestItem's removeStack/addItem path — no net
 *    layer in the singleplayer port).
 *  - autotarget runs in Trigger.beforeGameUpdate (after the input update,
 *    before the unit pass) so the aim/shoot override sticks for this frame's
 *    weapon update — upstream runs it from Hooks.update after the input
 *    listener. The port's inputhandler clears playerShooting every frame
 *    while the mouse is not held, so the flags are applied to the unit
 *    directly (aim + controlWeapons(true, true)) instead of to
 *    player.shooting (ArcOld L209-210).
 *  - Unit targeting only (targetGround bullets vs BUILDINGS, L193-195): the
 *    port's Units has no building target query — buildings are only used on
 *    the canHeal path (L197-201: nearest damaged own building replaces
 *    Geometry.findClosest(indexer.getDamaged(team))).
 *  - `player.isBuilder()` (Java instanceof Builderc) → unit.canBuild()
 *    (BuilderComp.canBuild — buildSpeed > 0).
 *  - The port's player has no x/y (Java Player extends Positionables) —
 *    the queue-plans range check uses the player UNIT's position.
 */
import { Table } from '@/game/arc/scene/table';
import { Slider } from '@/game/arc/scene/widgets';
import { ClickListener, InputEvent } from '@/game/arc/scene/element';
import { TextureRegionDrawable } from '@/game/arc/scene/drawable';
import { KeyCode } from '@/game/arc/input/input';
import { Core } from '@/game/core';
import { Interval } from '@/game/mindustry/world/building';
import { Category } from '@/game/mindustry/world/block';
import { Events, Trigger, BlockBuildEndEvent, ResetEvent } from '@/game/mindustry/core/events';
import { state } from '@/game/mindustry/core/state';
import { Vars, appSettings } from '@/game/mindustry/core/vars';
import { Groups } from '@/game/mindustry/entities/groups';
import { Predict } from '@/game/mindustry/entities/predict';
import { world } from '@/game/mindustry/world/world';
import { contentUiIconRegion } from '@/game/mindustry/ui/hud';
import { Icon } from '@/game/mindustry/ui/icons';
import { Styles } from '@/game/mindustry/ui/styles';
import { UI } from '@/game/mindustry/ui/ui';
import { MinerAI } from '@/game/mindustry/ai/types/miner-ai';
import { BuilderAI } from '@/game/mindustry/ai/types/builder-ai';
import { RepairAI } from '@/game/mindustry/ai/types/repair-ai';
import { DefenderAI } from '@/game/mindustry/ai/types/defender-ai';
import { AIController } from '@/game/mindustry/ai/aicontroller';
import type { Block } from '@/game/mindustry/world/block';
import { Building } from '@/game/mindustry/world/building';
import { Unit } from '@/game/mindustry/entities/unit';
import { BuildPlan } from '@/game/mindustry/input/inputhandler';
import { StorageBlock } from '@/game/mindustry/content/blocks-def';
import { mouseWorld } from './mouseinfo';
import { showFloatPanel } from './overlayui';
import { IntPref, CheckPref } from './settings';
import { mdt } from './mdtx-bundle';
import type { Drawable } from '@/game/arc/scene/drawable';
import type { TextureRegion } from '@/game/arc/graphics/region';
import type { BuildPlanLike } from '@/game/mindustry/logic/logic';

/** Vars.java L139 (Scl.scl() is 1 on web). */
const iconMed = 8 * 4;

function playerUnit(): Unit | null {
  return (Vars.player.unit as Unit | null) ?? null;
}

// ---------------------------------------------------------------------------
// AutoFill — AutoFill.kt
// ---------------------------------------------------------------------------

/** AutoFill.kt L20 `var enable = false` (not persisted upstream). */
let autoFillEnable = false;

/** AutoFill.kt L22-26 — the settings (cooldown/minFill sliders + filters). */
// AutoFill.kt L22-25 — the persisted AutoFill settings (exported for the
// SettingsV2 dialog rows, W26-E: settings dialog categories are 1:1 with
// upstream so autoFill.cooldown/minFill/… must appear there).
export const autoFillCooldown = new IntPref('mdtx.autoFill.cooldown', 300);
export const autoFillMinFill = new IntPref('mdtx.autoFill.minFill', 5);
export const autoFillFillStorageBlock = new CheckPref('mdtx.autoFill.fillStorageBlock', false);
export const autoFillFillDistribution = new CheckPref('mdtx.autoFill.fillDistribution', false);

/** AutoFill.kt L21 transferredThisTick. */
const transferredThisTick = new Set<Building>();
/** AutoFill.kt L28 — the shared cooldown Interval. */
const fillTimer = new Interval(1);

/** AutoFill.kt L30-33 justTransferred — true while within the cooldown. */
function justTransferred(build: Building): boolean {
  transferredThisTick.add(build);
  return !fillTimer.get2(0, autoFillCooldown.get() * 60 / 1000);
}

/** AutoFill.kt L35-47 tryFill — deposit the carried stack into `build`. */
function tryFill(build: Building | null): void {
  const unit = playerUnit();
  if (unit == null || unit.dead || unit.stack.amount === 0) return;
  if (build == null) return;
  const block = build.block;
  if (build.team !== Vars.player.team || block == null) return;
  if (!autoFillFillStorageBlock.get() && block instanceof StorageBlock) return;
  if (!autoFillFillDistribution.get() && block.category === Category.distribution) return;
  const item = unit.item();
  if (item == null) return;
  if (unit.within(build.x, build.y, Vars.itemTransferRange)
    && build.acceptStack(item, 9999, unit) >= autoFillMinFill.get()) {
    if (justTransferred(build)) return;
    // Call.transferInventory → the inputhandler tryDropItems path
    // (acceptStack → handleStack → stack-accepted)
    const accepted = build.acceptStack(item, unit.stack.amount, unit);
    if (accepted > 0) {
      build.handleStack(item, accepted, unit);
      unit.stack.amount = Math.max(unit.stack.amount - accepted, 0);
    }
  }
}

/** AutoFill.kt L58-74 update — fill the mouse building + refill from cores. */
function autoFillUpdate(): void {
  transferredThisTick.clear();
  if (!autoFillEnable) return;
  const unit = playerUnit();
  if (unit == null || unit.dead) return;
  const item = unit.item();
  if (item == null) return;

  // L64: fill the building under the cursor
  const mouse = mouseWorld();
  tryFill(world.buildWorld(mouse.x, mouse.y));

  // L66-73: below half capacity → pull from the nearest storage with the item
  if (unit.stack.amount < unit.type.itemCapacity * 0.5) {
    let best: Building | null = null;
    let bestDst = Infinity;
    for (const build of Vars.player.team.data().buildings as Building[]) {
      if (!(build.block instanceof StorageBlock) || build.items == null) continue;
      if (!build.items.has(item)) continue;
      if (transferredThisTick.has(build)) continue;
      if (!unit.within(build.x, build.y, Vars.buildingRange)) continue;
      const dst = (build.x - unit.x) ** 2 + (build.y - unit.y) ** 2;
      if (dst < bestDst) { bestDst = dst; best = build; }
    }
    if (best != null) {
      if (justTransferred(best)) return;
      // Call.requestItem → the blockinv.ts requestItem path
      // (removeStack → addItem, capped by maxAccepted)
      const removed = best.removeStack(item, Math.min(unit.maxAccepted(item), 9999));
      if (removed > 0) unit.addItem(item, removed);
    }
  }
}

// ---------------------------------------------------------------------------
// ArcOld.updatePlayer L172-215 — the forceBoost/autotarget consumers
// ---------------------------------------------------------------------------

/** ArcOld L170 static @Nullable Teamc autoTarget (a live unit/building). */
let autoTarget: Unit | Building | null = null;

/** ArcOld L184 — whether the target is a damaged own BUILDING (heal path). */
function isDamagedOwnBuilding(target: Unit | Building): boolean {
  return target instanceof Building
    && target.team === Vars.player.team && target.damaged();
}

/** Units.invalidateTarget for the polled live target (ArcOld L183-188). */
function invalidateTarget(target: Unit | Building, unit: Unit): boolean {
  const range = unit.hasWeapons() ? unit.type.range : 0;
  if (!Angles_within(unit.x, unit.y, target.x, target.y, range)) return true;
  if (target instanceof Unit) {
    return target.dead || !target.isValid() || target.team === unit.team || !target.targetable(unit.team);
  }
  return !target.isValid();
}

/** arc Angles.within (local alias to avoid the extra import). */
function Angles_within(x1: number, y1: number, x2: number, y2: number, dst: number): boolean {
  const dx = x1 - x2, dy = y1 - y2;
  return dx * dx + dy * dy <= dst * dst;
}

/** L198: Geometry.findClosest(indexer.getDamaged(team)). */
function nearestDamaged(unit: Unit): Building | null {
  let best: Building | null = null;
  let bestDst = Infinity;
  for (const build of unit.team.data().buildings as Building[]) {
    if (!build.damaged()) continue;
    const dst = (build.x - unit.x) ** 2 + (build.y - unit.y) ** 2;
    if (dst < bestDst) { bestDst = dst; best = build; }
  }
  return best;
}

/** ArcOld.updatePlayer — forceBoost + autotarget (see header deviations). */
function updatePlayer(): void {
  const unit = playerUnit();
  if (unit == null) return;

  // L175-177: forceBoost
  if (appSettings().getBool('forceBoost', false)) {
    Vars.player.boosting = true;
  }

  // L180-214: desktop auto-targeting (select not held)
  if (Vars.mobile || Core.input == null || Core.input.keyDown(KeyCode.mouseLeft)
    || !appSettings().getBool('autotarget', true)) {
    autoTarget = null;
    return;
  }
  const type = unit.type;

  // validate (L183-188)
  if (autoTarget != null) {
    const validHealTarget = type.canHeal && isDamagedOwnBuilding(autoTarget);
    if ((invalidateTarget(autoTarget, unit) && !validHealTarget) || state.isEditor) {
      autoTarget = null;
    }
  }

  // retarget (L190-203; the BlockUnitUnit guard L193 is vacuous in the port)
  if (autoTarget == null) {
    const range = unit.hasWeapons() ? unit.range() : 0;
    const target = Groups.unit.closestEnemy(unit.team, unit.x, unit.y, range,
      (u) => u.checkTarget(type.targetAir, type.targetGround));
    if (target != null) {
      autoTarget = target;
    } else if (type.canHeal) {
      const damaged = nearestDamaged(unit);
      if (damaged != null && unit.within(damaged.x, damaged.y, range)) {
        autoTarget = damaged;
      }
    }
  }

  // aim (L206-211): Predict.intercept(unit, target, first weapon bullet speed)
  if (autoTarget != null) {
    const speed = unit.hasWeapons() && unit.mounts.length > 0
      ? unit.mounts[0]!.weapon.bullet.speed : 0;
    const intercept = Predict.interceptPos(unit, autoTarget, speed);
    unit.aim(intercept.x, intercept.y);
    // player.shooting = true upstream — applied to the unit directly (header)
    unit.controlWeapons(true, true);
  }
}

// ---------------------------------------------------------------------------
// AuxiliaryTools — AuxiliaryTools.java L24-127
// ---------------------------------------------------------------------------

/** AuxiliaryTools.java L25 selectAI. */
let selectAI: AIController | null = null;

/** Wrap a content icon region for a button icon (TextureRegionDrawable). */
function regionDrawable(name: string, type: 'block' | 'unit' | 'item'): Drawable | null {
  const region = contentUiIconRegion(type, name) as TextureRegion | null;
  return region != null ? new TextureRegionDrawable(region) : null;
}

/** L80-81 aiButton — toggle an AI takeover of the player unit. */
function aiButton(t: Table, ai: AIController, iconName: string, describe: string): void {
  t.button(regionDrawable(iconName, 'unit') ?? Icon.none, Styles.clearNoneTogglei, iconMed, () => {
    selectAI = selectAI === ai ? null : ai;
  }).checked(() => selectAI === ai).tooltip(describe);
}

/** L85-93 toggleButton(setting name) — flip the setting + announce. */
function settingToggleButton(t: Table, icon: Drawable | null, settingName: string, description: string): void {
  t.button(icon ?? Icon.none, Styles.clearNoneTogglei, iconMed, () => {
    const setting = appSettings().getBool(settingName, false);
    appSettings().putBool(settingName, !setting);
    UI.announce(mdt('mdtx.toggleState', description, setting ? mdt('mdtx.off') : mdt('mdtx.on')));
  }).checked(() => appSettings().getBool(settingName, false)).tooltip(description);
}

/** L95-97 toggleButton(runnable). */
function actionButton(t: Table, icon: Drawable | null, description: string, runnable: () => void): void {
  t.button(icon ?? Icon.none, Styles.clearNonei, iconMed, runnable).tooltip(description);
}

/** L42-78 rebuild — the window content. */
function buildAuxiliaryTools(): Table {
  const root = new Table(Styles.black6);
  root.defaults().size(40);

  // L44-47 — the four AI buttons (the port's vanilla AI controllers)
  aiButton(root, new MinerAI(), 'mono', mdt('mdtx.aux.minerAI'));
  aiButton(root, new BuilderAI(), 'poly', mdt('mdtx.aux.builderAI'));
  aiButton(root, new RepairAI(), 'mega', mdt('mdtx.aux.repairAI'));
  aiButton(root, new DefenderAI(), 'oct', mdt('mdtx.aux.defenderAI'));
  // L48 — the AI settings gear is dropped (ArcMinerAI not ported, see header)

  root.row();

  // L51-60 — queue the team's destroyed-block plans into the build list
  actionButton(root, regionDrawable('build-tower', 'block'), mdt('mdtx.aux.queuePlans'), () => {
    const unit = playerUnit();
    if (unit == null || !unit.canBuild()) return;
    let count = 0;
    const tilesize = Vars.tilesize;
    for (const plan of Vars.player.team.data().plans) {
      if (count >= 255) break;
      if (!unit.within(plan.x * tilesize, plan.y * tilesize, Vars.buildingRange)) continue;
      unit.addBuild(new BuildPlan(plan.x, plan.y, plan.rotation, plan.block as Block | null, plan.config) as unknown as BuildPlanLike);
      count++;
    }
  });

  // L61-62 — the AutoFill toggle with the quick-settings binding
  // SettingsV2.bindQuickSettings (L389-413): normal click toggles;
  // shift-click (the >500ms long-press upstream) opens the settings panel
  // — handled by one ClickListener replacing the button's click action
  const fillCell = root.button(regionDrawable('copper', 'item') ?? Icon.none,
    Styles.clearNoneTogglei, iconMed, () => { /* handled below */ });
  fillCell.checked(() => autoFillEnable).tooltip(mdt('mdtx.aux.autoFill'));
  fillCell.get().addListener(new (class extends ClickListener {
    clicked(_event: InputEvent, _x: number, _y: number): void {
      if (Core.input != null && Core.input.keyDown(KeyCode.shiftLeft)) {
        showAutoFillSettings();
      } else {
        autoFillEnable = !autoFillEnable;
      }
    }
  })());

  // L63-65 — the three setting toggles
  settingToggleButton(root, Icon.modeAttack, 'autotarget', mdt('mdtx.aux.autotarget'));
  settingToggleButton(root, regionDrawable('vela', 'unit'), 'forceBoost', mdt('mdtx.aux.forceBoost'));
  settingToggleButton(root, Icon.eyeSmall, 'detach-camera', mdt('mdtx.aux.detachCamera'));

  return root;
}

/** The AutoFill quick-settings float panel (bindQuickSettings' panel). */
function showAutoFillSettings(): void {
  showFloatPanel((t) => {
    t.defaults().growX().padBottom(4);
    // SliderPref rows: cooldown (300, 0..3000 step 100) + minFill (5, 1..20)
    t.table((row) => {
      row.add(mdt('mdtx.aux.cooldown')).left();
      const slider = new Slider(0, 3000, 100, false);
      slider.setValue(autoFillCooldown.get(), false);
      slider.moved((v) => autoFillCooldown.set(Math.trunc(v)));
      slider.update(() => slider.setValue(autoFillCooldown.get(), false));
      row.add(slider).growX().padLeft(8);
    }).growX().row();
    t.table((row) => {
      row.add(mdt('mdtx.aux.minFill')).left();
      const slider = new Slider(1, 20, 1, false);
      slider.setValue(autoFillMinFill.get(), false);
      slider.moved((v) => autoFillMinFill.set(Math.trunc(v)));
      slider.update(() => slider.setValue(autoFillMinFill.get(), false));
      row.add(slider).growX().padLeft(8);
    }).growX().row();
    // CheckPref rows
    t.check(mdt('mdtx.aux.fillStorageBlock'), (b) => autoFillFillStorageBlock.set(b))
      .checked(autoFillFillStorageBlock.get()).growX().row();
    t.check(mdt('mdtx.aux.fillDistribution'), (b) => autoFillFillDistribution.set(b))
      .checked(autoFillFillDistribution.get()).growX().row();
  });
}

// ---------------------------------------------------------------------------
// window wiring — UIExtKt.kt L30 registerWindow("auxiliaryTools", ...)
// ---------------------------------------------------------------------------

/** Builds the auxiliaryTools window content (AuxiliaryTools ctor). */
export function buildAuxiliaryToolsPanel(): Table {
  const root = buildAuxiliaryTools();

  // AuxiliaryTools.java L30-39 — the AI takeover tick (Trigger.update;
  // beforeGameUpdate = once per game tick, before the unit pass)
  Events.run(Trigger.beforeGameUpdate, () => {
    const unit = playerUnit();
    if (selectAI == null || unit == null || unit.dead) return;
    if (selectAI instanceof BuilderAI) selectAI.rebuildPeriod = 10;
    selectAI.setUnit(unit);
    selectAI.updateUnit();
    Vars.player.boosting = unit.isShooting;
  });

  // AutoFill.kt init — BlockBuildEndEvent → tryFill + the update poll
  Events.on(BlockBuildEndEvent, (e) => {
    if (!autoFillEnable || e.breaking) return;
    tryFill(((e.tile as { build?: Building | null }).build ?? null) as Building | null);
  });
  Events.run(Trigger.afterGameUpdate, autoFillUpdate);

  // ArcOld.updatePlayer consumers — forceBoost/autotarget
  Events.run(Trigger.beforeGameUpdate, () => {
    if (!state.isGame || state.isPaused) return;
    updatePlayer();
  });

  // reset the takeover state with the world
  Events.on(ResetEvent, () => {
    selectAI = null;
    autoTarget = null;
    autoFillEnable = false;
    transferredThisTick.clear();
  });

  return root;
}
