/**
 * waveinfo.ts — port of MindustryX wave composition preview.
 *
 * Java sources: TinyLake/MindustryX
 *   - `src/mindustryX/features/ui/WaveInfoDisplay.java` L20-133 — the HUD
 *     panel: wave-number label + </>/R browse buttons, per-SpawnGroup unit
 *     cells (icon ×amount, shield under), rebuilt on WorldLoadEvent/WaveEvent
 *     (L26-32), offset clamped to ≥ -state.wave+1 (L124-127).
 *   - `src/mindustryX/features/ArcWaveSpawner.java` L19-181 — the math:
 *     WaveGroup (L156-178): amount = getSpawned(wave), shield =
 *     getShield(wave), health = (type.health+shield)×amount, effHealth =
 *     health×effect.healthMultiplier, dps = type.estimateDps()×amount×
 *     (effect.damageMultiplier×effect.reloadMultiplier); TOTALS multiply by
 *     the spawn-point replication `multiplier = spawn!=-1 || countSpawns()<2
 *     ? 1 : countSpawns()` (L173) — every spawn point spawns the same squad
 *     when the group is not pinned to one point.
 *
 * Deviations (documented):
 *   - Upstream shows the panel inside its replaced wave fragment with a
 *     WaveInfoDialog + share buttons (shareWaveInfo/shareTeamPower/openShare
 *     — chat messages to server players) and a J "jump wave" cheat (L48-51).
 *     Not ported: the web port is singleplayer (share has no audience) and
 *     the cheat is out of scope; vanilla skip-wave (state.skipWave) exists.
 *   - Unit icons use the content emoji glyphs (Fonts.getUnicodeStr) in
 *     labels instead of ImageView+uiIcon — same glyphs, no atlas lookups.
 */
import { Table } from '@/game/arc/scene/table';
import { Styles, Pal } from '@/game/mindustry/ui/styles';
import { UI } from '@/game/mindustry/ui/ui';
import { getUnicodeStr } from '@/game/mindustry/ui/icons';
import { Events, WorldLoadEvent, WaveEvent } from '@/game/mindustry/core/events';
import { state, SpawnGroup } from '@/game/mindustry/core/state';
import { content, ContentType } from '@/game/mindustry/core/content';
import { waves } from '@/game/mindustry/game/waves';
import type { StatusEffect } from '@/game/mindustry/type/types';
import type { UnitType } from '@/game/mindustry/content/units';
import { mdt } from './mdtx-bundle';
import { waveInfoPref } from './settings';

/** WaveInfoDisplay.java L21 `fontScl = 0.8f`. */
const FONT_SCL = 0.8;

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

/** WaveInfoDisplay.java L23 `waveOffset`. */
let waveOffset = 0;

/** The panel body (rebuilt in place). */
let panel: Table | null = null;

/** WaveInfoDisplay.rebuildWaveInfo L101-122 + proTable/unitTable. */
function rebuild(): void {
  if (panel === null) return;
  panel.clearChildren();
  // the wave-number label is a provider Label — refreshes itself (arc
  // Table.label(textProv) wraps the provider in update())

  const curInfoWave = state.wave + waveOffset - 1; // L104
  const info = buildWaveInfo(curInfoWave);

  if (info.groups.length === 0) {
    panel.add(mdt('mdtx.spawner.none')).color(Pal.accent).pad(2);
    return;
  }

  // unit composition cells (unitTable L120-149, 8 per row)
  let col = 0;
  for (const g of info.groups) {
    if (col > 0 && col % 8 === 0) panel.row();
    col++;
    const cell = new Table();
    const icon = g.type != null ? getUnicodeStr(g.type.name) : '?';
    cell.add(`${icon}${g.amount > 1 ? '×' + g.amount : ''}`).pad(0, 4, 0, 4).row();
    // L115-118: effect emoji + shield value under the icon
    const sub: string[] = [];
    if (g.shield > 0) sub.push(UI.formatAmount(Math.round(g.shield)));
    if (g.effect != null && g.effect.name !== 'none' && g.type != null) {
      // effect tint hint — upstream appends the effect emoji; content status
      // icons have no emoji glyphs here, use the localized name's first word
      sub.push('[lightgray]' + (g.effect.localizedName ?? g.effect.name));
    }
    cell.add(sub.join(' ')).pad(0, 4, 0, 4);
    panel.add(cell);
  }
  panel.row();

  // totals (proTable L90-118): ×units | total HP | eff HP (if different) | DPS
  const totals = new Table();
  totals.add(`[accent]${info.amount}`).left();
  totals.add(`[lightgray]HP [accent]${UI.formatAmount(Math.round(info.health))}`).padLeft(10).left();
  if (Math.abs(info.effHealth - info.health) > 0.5) {
    totals.add(`[lightgray]${mdt('mdtx.wave.effHealth')} [accent]${UI.formatAmount(Math.round(info.effHealth))}`).padLeft(10).left();
  }
  totals.add(`[lightgray]DPS [accent]${UI.formatAmount(Math.round(info.dps))}`).padLeft(10).left();
  panel.add(totals).padTop(4).row();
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

/** Builds the panel (WaveInfoDisplay ctor L26-86, trimmed). */
export function buildWaveInfoPanel(): Table {
  const root = new Table(Styles.black6);
  root.touchable = 'childrenOnly';
  root.margin(4);

  // L39-47: wave number + < > R browse buttons (label L44: state.wave+offset)
  const header = new Table();
  header.label(() => String(state.wave + waveOffset)).width(48);
  header.button('<', () => shiftWaveOffset(-1)).tooltip(mdt('mdtx.wave.prev')).size(36, 32);
  header.button('>', () => shiftWaveOffset(1)).tooltip(mdt('mdtx.wave.next')).size(36, 32);
  header.button('R', () => setWaveOffset(0)).tooltip(mdt('mdtx.wave.reset')).size(36, 32);
  root.add(header).row();

  panel = new Table();
  panel.left().top();
  root.add(panel).growX().row();

  rebuild();
  return root;
}

/** WaveInfoDisplay ctor L28-32 event wiring. */
export function initWaveInfo(): void {
  Events.on(WorldLoadEvent, () => {
    waveOffset = 0;
    rebuild();
  });
  Events.on(WaveEvent, () => rebuild());
  // pref toggle → hide/show is handled by the tool bar (visibility), the
  // panel itself stays fresh regardless
}

/** Whether the panel should currently be shown (pref + in a wavy game). */
export function waveInfoVisible(): boolean {
  return waveInfoPref.get() && state.isGame && state.rules.waves && !state.isEditor;
}
