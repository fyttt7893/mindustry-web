/**
 * waveinfo.ts — port of MindustryX WaveInfoDisplay (the waveInfo window).
 *
 * Java sources: TinyLake/MindustryX
 *   - `src/mindustryX/features/ui/WaveInfoDisplay.java` L20-133 — the panel:
 *     `Table(Tex.pane)` with margin(0,4,0,4); a button row (defaults size 32)
 *     [growX] + Icon.waves (opens the wave dialog, tooltip 波次信息) + "<" +
 *     the wave-number button (minHeight 48, maxWidth 160, centered label,
 *     opens 波次设定) + ">" + "R" (恢复当前波次) + "J" (强制跳波 cheat,
 *     confirm [red]这是一个作弊功能[]) + [growX] + "♐>" + the four share
 *     buttons (multiplayer — not ported); below it a horizontal ScrollPane
 *     (noBarPane, Y-scroll disabled, force X) with the per-SpawnGroup unit
 *     cells (icon ×amount, shield/status line under), rebuilt on
 *     WorldLoadEvent/WaveEvent (L26-32), offset clamped ≥ -state.wave+1
 *     (L124-127); a PreferAnyWidth row closes the panel (L85).
 *   - `src/mindustryX/features/ArcWaveSpawner.java` L19-181 — the math:
 *     WaveGroup (L156-178): amount = getSpawned(wave), shield =
 *     getShield(wave), health = (type.health+shield)×amount, effHealth =
 *     health×effect.healthMultiplier, dps = type.estimateDps()×amount×
 *     (effect.damageMultiplier×effect.reloadMultiplier); totals multiply by
 *     the spawn replication `multiplier` (L173). WaveInfo.proTable
 *     (L90-118) — the units/HP/effHP/DPS icon rows used by the wave dialog;
 *     WaveInfo.unitTable (L124-149) — the per-group icon cells.
 *   - `patches/client/0060-FC-extend-WaveInfoDialog.patch` — the in-game
 *     wave dialog ("@waves.title") the Icon.waves button opens: the legend
 *     line + per-wave rows (wave number + first-wave time + live ETA +
 *     proTable + unitTable) with a load-more button.
 *
 * Deviations (documented):
 *   - The four share buttons (shareWaveInfo/shareTeamPower/share items/
 *     share units — chat messages to server players, WaveInfoDisplay
 *     L55-58) are not ported: the web port is singleplayer (share has no
 *     audience). The "♐>" label they hang off is kept.
 *   - The dialog shows the LIST mode only (upstream also has the editor's
 *     WaveGraph mode behind 切换显示模式 — the graph widget is editor-side).
 *   - Unit icons use the content uiIcon atlas regions like upstream
 *     (image().size(iconSmall)); status/item emojis use the icon glyphs.
 */
import { Table } from '@/game/arc/scene/table';
import { ScrollPane } from '@/game/arc/scene/widgets';
import { BaseDialog } from '@/game/arc/scene/dialog';
import { Align } from '@/game/arc/scene/element';
import { Core } from '@/game/core';
import { Styles, Pal } from '@/game/mindustry/ui/styles';
import { UI } from '@/game/mindustry/ui/ui';
import { Icon, getUnicodeStr } from '@/game/mindustry/ui/icons';
import { contentUiIconRegion } from '@/game/mindustry/ui/hud';
import { Color } from '@/game/arc/graphics/color';
import { Events, WorldLoadEvent, WaveEvent } from '@/game/mindustry/core/events';
import { state, SpawnGroup } from '@/game/mindustry/core/state';
import { content, ContentType } from '@/game/mindustry/core/content';
import { waves } from '@/game/mindustry/game/waves';
import type { StatusEffect } from '@/game/mindustry/type/types';
import type { UnitType } from '@/game/mindustry/content/units';
import { mdt } from './mdtx-bundle';
import { PreferAnyWidth } from './overlayui';

/** Vars.java L139 (Scl.scl() is 1 on web). */
const iconMed = 8 * 4;
const iconSmall = 8 * 3;

/** WaveInfoDisplay.java L21 `fontScl = 0.8f`. */
const FONT_SCL = 0.8;

/** ArcRadar-style colors: ArcWaveSpawner.unitTypeColor (L53-59). */
const COLOR_ACID = new Color().setHex('#7fff00');
const COLOR_SKY = new Color().setHex('#87ceeb');
function unitTypeColor(type: UnitType): Color {
  if (type.naval) return Color.cyan;
  if (type.allowLegStep) return Color.magenta;
  if (type.flying) return COLOR_ACID;
  if (type.hovering) return COLOR_SKY;
  return Pal.stat;
}

/** ArcWaveSpawner.WaveGroup — per-group computed row. */
interface WaveGroupInfo {
  group: SpawnGroup;
  type: UnitType | null;
  effect: StatusEffect | null;
  amount: number;
  shield: number;
  health: number;
  effHealth: number;
  dps: number;
  /** replicated totals (multiplier) */
  amountT: number;
  healthT: number;
  effHealthT: number;
  dpsT: number;
}

/** ArcWaveSpawner.WaveGroup ctor L164-178. */
function buildWaveGroup(wave: number, group: SpawnGroup): WaveGroupInfo {
  const type = content.getByName<UnitType>(ContentType.unit, group.type);
  const effect = group.effect != null
    ? content.getByName<StatusEffect>(ContentType.status, group.effect)
    : null;

  const amount = group.getSpawned(wave);
  const shield = group.getShield(wave);
  // L168-171
  const health = ((type?.health ?? 0) + shield) * amount;
  const effMul = effect != null && effect.name !== 'none' ? effect.healthMultiplier : 1;
  const effHealth = health * effMul;
  const dpsMul = effect != null && effect.name !== 'none'
    ? effect.damageMultiplier * effect.reloadMultiplier : 1;
  const dps = (type?.estimateDps() ?? 0) * amount * dpsMul;

  // L173: replication across free spawn points
  const multiplier = group.spawn !== -1 || waves.countSpawns() < 2 ? 1 : Math.max(waves.countSpawns(), 1);

  return {
    group, type, effect, amount, shield, health, effHealth, dps,
    amountT: amount * multiplier,
    healthT: health * multiplier,
    effHealthT: effHealth * multiplier,
    dpsT: dps * multiplier,
  };
}

/** One wave's detail (ArcWaveSpawner.WaveInfo L64-151). */
function buildWaveInfo(wave: number): { groups: WaveGroupInfo[]; amount: number; health: number; effHealth: number; dps: number } {
  const groups: WaveGroupInfo[] = [];
  let amount = 0, health = 0, effHealth = 0, dps = 0;
  for (const g of state.rules.spawns) {
    const info = buildWaveGroup(wave, g);
    if (info.amount === 0) continue;
    groups.push(info);
    amount += info.amountT;
    health += info.healthT;
    effHealth += info.effHealthT;
    dps += info.dpsT;
  }
  return { groups, amount, health, effHealth, dps };
}

/** ArcWaveSpawner.calWinWave L40-51 — the last wave with spawns (cap 10000). */
function calWinWaveClamped(): number {
  let maxwave = 1;
  if (state.rules.winWave >= 1) return Math.min(state.rules.winWave, 10000);
  for (const group of state.rules.spawns) {
    maxwave = Math.max(maxwave, group.end);
  }
  return Math.min(maxwave, 10000);
}

/** WaveInfoDisplay.java L23 `waveOffset`. */
let waveOffset = 0;

/** The composition row (rebuilt in place). */
let waveInfo: Table | null = null;

/** WaveInfoDisplay.rebuildWaveInfo L101-122. */
function rebuild(): void {
  if (waveInfo === null) return;
  waveInfo.clearChildren();

  const curInfoWave = state.wave + waveOffset - 1; // L104

  for (const g of buildWaveInfo(curInfoWave).groups) {
    waveInfo.table((groupT) => {
      groupT.center();
      const region = g.type != null ? contentUiIconRegion('unit', g.type.name) : null;
      const iconCell = groupT.image(region ?? Styles.whiteui);
      iconCell.size(iconSmall).pad(2);
      if (g.amount > 1) groupT.add(`x${g.amount}`).fontScale(FONT_SCL);
      groupT.row();

      // L115-119: effect emoji first, then the shield value, under the icon
      let sub = '';
      if (g.effect != null && g.effect.name !== 'none') sub += getUnicodeStr(g.effect.name);
      if (g.shield > 0) sub += UI.formatAmount(Math.round(g.shield));
      groupT.add(sub).colspan(groupT.getColumns());
    }).pad(0, 4, 0, 4).left().top();
  }
}

/** WaveInfoDisplay.setWaveOffset L129-132. */
function setWaveOffset(offset: number): void {
  waveOffset = offset;
  rebuild();
}

/** WaveInfoDisplay.shiftWaveOffset L124-127. */
function shiftWaveOffset(shift: number): void {
  setWaveOffset(Math.max(waveOffset + shift, -state.wave + 1));
}

// ---------------------------------------------------------------------------
// the wave dialog (patch 0060 list mode — opened by the Icon.waves button)
// ---------------------------------------------------------------------------

/** WaveInfo.proTable L90-118 — the units / HP / effHP / DPS icon rows. */
function buildProTable(wave: number, doesRow: boolean): Table {
  const info = buildWaveInfo(wave);
  if (info.amount === 0) {
    return new Table((t) => t.add(mdt('mdtx.wave.noEnemies')));
  }
  const t = new Table();
  // \uE86D = Iconc.units, \uE813 = Iconc.add, \uE810/\uE86E = the stat glyphs
  t.add('\uE86D').width(50);
  t.add(`[accent]${info.amount}`).growX().padRight(50);
  if (doesRow) t.row();
  t.add('\uE813').width(50);
  t.add(`[accent]${UI.formatAmount(Math.round(info.health))}`).growX().padRight(50);
  if (doesRow) t.row();
  if (Math.abs(info.effHealth - info.health) > 0.5) {
    t.add('\uE810').width(50);
    t.add(`[accent]${UI.formatAmount(Math.round(info.effHealth))}`).growX().padRight(50);
    if (doesRow) t.row();
  }
  t.add('\uE86E').width(50);
  t.add(`[accent]${UI.formatAmount(Math.round(info.dps))}`).growX();
  return t;
}

/** WaveInfo.unitTable L124-149 — the per-group icon cells. */
function buildUnitTable(wave: number, perCol = 10): Table {
  const t = new Table();
  let count = 0;
  for (const wg of buildWaveInfo(wave).groups) {
    count++;
    if (count % perCol === 0) t.row();
    t.table((tt) => {
      tt.table((ttt) => {
        const region = wg.type != null ? contentUiIconRegion('unit', wg.type.name) : null;
        ttt.image(region ?? Styles.whiteui).size(30);
        if (wg.type != null) {
          ttt.add(String(wg.amount)).color(unitTypeColor(wg.type)).fillX();
        }
      }).row();
      // L134-144: shield + "*" (pinned spawn) + effect/item emojis + payload
      let groupInfo = wg.shield > 0 ? UI.formatAmount(Math.round(wg.shield)) : '';
      groupInfo += '\n[]';
      if (wg.group.spawn !== -1) groupInfo += '*';
      if (wg.effect != null && wg.effect.name !== 'none') groupInfo += getUnicodeStr(wg.effect.name);
      const items = wg.group.items;
      if (items != null && items.amount > 0) groupInfo += getUnicodeStr((items as { item: string }).item);
      const payloads = (wg.group as { payloads?: unknown[] }).payloads;
      if (payloads != null && payloads.length > 0) groupInfo += '\uE87B';
      tt.add(groupInfo).fill();
    }).height(80).width(70);
  }
  return t;
}

/** Patch 0060 buildWavesList — the per-wave rows of the wave dialog. */
function buildWaveDialogRows(list: Table, fromWave: number, waveCount: number): void {
  const firstWaveTime = state.rules.initialWaveSpacing <= 0
    ? 2 * state.rules.waveSpacing : state.rules.initialWaveSpacing;

  for (let waveI = fromWave; waveI < fromWave + waveCount; waveI++) {
    if (waveI >= calWinWaveClamped()) break;
    list.table(Styles.button, (t) => {
      t.table((tt) => {
        tt.add(mdt('mdtx.wave.number', waveI + 1)).row();
        const thisTime = waveI * state.rules.waveSpacing + firstWaveTime;
        tt.add(UI.formatTime(thisTime)).row();
        tt.label(() => {
          if (!state.isGame) return '';
          const thisTimeNow = waveI * state.rules.waveSpacing + firstWaveTime;
          const base = state.wave <= 1
            ? firstWaveTime - state.wavetime
            : firstWaveTime + state.rules.waveSpacing * (state.wave - 1) - state.wavetime;
          return UI.formatTime(Math.max(0, thisTimeNow - base));
        }).row();
      }).width(120).left();
      if (buildWaveInfo(waveI).amount === 0) {
        t.add();
        t.add(mdt('mdtx.wave.noEnemies'));
      } else {
        t.add(buildProTable(waveI, true));
        t.pane(buildUnitTable(waveI, 10)).growX();
      }
    }).growX().pad(5).row();
  }
}

/** The Icon.waves button dialog (patch 0060 list mode). */
function showWaveInfoDialog(): void {
  const dialog = new BaseDialog(UI.get('waves.title'));
  const list = new Table();
  list.margin(0).defaults().pad(5).growX();

  let shown = 10;
  const rebuildList = (): void => {
    list.clearChildren();
    // the legend line (bundle mdtx.wave.legend)
    list.table(Styles.button, (t) => {
      t.add(mdt('mdtx.wave.legend')).color(Pal.accent);
    }).growX().row();
    buildWaveDialogRows(list, Math.max(0, state.wave + waveOffset - 1), shown);
    list.button(mdt('mdtx.wave.loadMore'), () => {
      shown *= 2;
      rebuildList();
    }).growX();
  };
  rebuildList();

  dialog.cont.pane(list).grow();
  dialog.addCloseButton();
  dialog.show();
}

// ---------------------------------------------------------------------------
// WaveInfoDisplay ctor L26-86 — the window content
// ---------------------------------------------------------------------------

/**
 * Builds the waveInfo window content (WaveInfoDisplay ctor). The window
 * visibility itself is the OverlayUI window system's (enable + pin).
 */
export function buildWaveInfoPanel(): Table {
  const root = new Table(Styles.pane);
  root.margin(0, 4, 0, 4);

  // L35-59 — the button row
  root.table((buttons) => {
    buttons.defaults().size(32);
    buttons.add().growX();

    buttons.button(Icon.waves, Styles.clearNonei, iconMed, () => showWaveInfoDialog())
      .tooltip(mdt('mdtx.wave.info'));
    buttons.button('<', Styles.cleart, () => shiftWaveOffset(-1));
    const numCell = buttons.button('', Styles.cleart, () => showWaveSetDialog())
      .minHeight(48).maxWidth(160);
    const numBtn = numCell.get();
    numBtn.getLabel().setAlignment(Align.center, Align.center);
    numBtn.getLabel().setText(() => String(state.wave + waveOffset));
    buttons.button('>', Styles.cleart, () => shiftWaveOffset(1));

    buttons.button('R', Styles.cleart, () => setWaveOffset(0)).tooltip(mdt('mdtx.wave.reset'));
    buttons.button('J', Styles.cleart, () => {
      // L48-51 — the jump-wave cheat behind a confirm (net.client() guard is
      // meaningless in the singleplayer port: always allowed)
      UI.showConfirm(mdt('mdtx.wave.jump'), mdt('mdtx.wave.jumpConfirm'), () => {
        state.wave += waveOffset;
        setWaveOffset(0);
      });
    }).tooltip(mdt('mdtx.wave.jump'));

    buttons.add().growX();
    buttons.add('♐>');
    // the four share buttons (L55-58) are multiplayer-only — see header
  }).fillX().row();

  // L61-83 — the horizontal composition scroller
  waveInfo = new Table().left().top();
  const scroller = new class extends ScrollPane {
    getPrefWidth(): number { return 0; }
    getMinHeight(): number { return this.getPrefHeight(); }
  }(waveInfo, Styles.noBarPane);
  scroller.setScrollingDisabledY(true);
  scroller.setForceScroll(true, false);
  // WaveInfoDisplay.java L66-70 — auto-unfocus: once scrollable, release the
  // scene scroll focus when the pointer is not over the pane
  scroller.update(() => {
    if (scroller.hasScroll() && !scroller.hasMouse()) {
      Core.scene?.setScrollFocus(null);
    }
  });
  root.add(scroller).growX().fillY().row();

  // L85 — keep the window width driven by the button row, not the scroller
  root.add(new PreferAnyWidth()).fillX().row();

  rebuild();
  return root;
}

/** WaveInfoDisplay.setWaveOffsetDialog L88-99 — the 波次设定 dialog. */
function showWaveSetDialog(): void {
  const lsSet = new BaseDialog(mdt('mdtx.wave.set'));
  lsSet.cont.add(mdt('mdtx.wave.setLabel')).padRight(5).left();
  const fieldCell = lsSet.cont.field(String(state.wave + waveOffset), (text) => {
    const num = parseInt(text, 10);
    if (!Number.isFinite(num) || num < 1) return;
    waveOffset = num - state.wave;
    rebuild();
  }).size(320, 54);
  fieldCell.get().setMaxLength(100);
  lsSet.cont.row();
  lsSet.cont.slider(1, calWinWaveClamped(), 1, (res) => {
    waveOffset = Math.trunc(res) - state.wave;
    fieldCell.get().setText(String(Math.trunc(res)));
    rebuild();
  }).fillX().colspan(2);
  lsSet.addCloseButton();
  lsSet.show();
}

/** WaveInfoDisplay ctor L28-32 event wiring. */
export function initWaveInfo(): void {
  Events.on(WorldLoadEvent, () => {
    waveOffset = 0;
    rebuild();
  });
  Events.on(WaveEvent, () => rebuild());
}
