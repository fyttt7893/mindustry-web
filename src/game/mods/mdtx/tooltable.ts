/**
 * tooltable.ts — port of the MindustryX floating tool bar.
 *
 * Java source: TinyLake/MindustryX
 *   `src/mindustryX/features/ui/toolTable/NewToolTable.kt` L31-104 — a
 *   compact always-available button strip (black6 background, icon buttons
 *   with tooltips) holding the client's feature toggles (scan mode, block/
 *   unit/bullet render filters, effects, minimap, radar, ...) and quick
 *   commands. The upstream table lives in `ui.hudGroup` and is the single
 *   entry point to the mod's features (AdvanceToolTable adds the desktop
 *   detail panels behind it).
 *   The speed controls come from TimeControl.draw L66-87 (label x{speed} +
 *   /2, ×2, S, N buttons with tooltips).
 *
 * Deviations (documented):
 *   - Only the ported features appear here (damage popups, wave info,
 *     spawner show, mouse info) — the upstream chat-command buttons
 *     (S/观察者/法国军礼 …) are multiplayer server commands, not applicable
 *     to the singleplayer web port.
 *   - Positioned top-center (upstream: bottom-left of the placement area);
 *     the vanilla web HUD already occupies the top-left (wave pane) and
 *     top-right (minimap), and the paused banner in the top-center is a
 *     transient overlay that does not collide with a small button strip.
 */
import { Table } from '@/game/arc/scene/table';
import { Styles } from '@/game/mindustry/ui/styles';
import { UI } from '@/game/mindustry/ui/ui';
import { state } from '@/game/mindustry/core/state';
import { mdt } from './mdtx-bundle';
import {
  getGameSpeed, setGameSpeed, formatSpeed,
} from './timecontrol';
import { buildWaveInfoPanel, waveInfoVisible } from './waveinfo';
import {
  damagePopupPref, waveInfoPref, spawnerShowPref, mouseInfoPref,
  unitHidePref, noBulletShowPref, blockRenderLevelPref, drawBarsPref,
  unitHealthBarPref, radarPref, minimapExtPref, coreItemsExtPref,
} from './settings';

/** The wave-info panel row (waveinfo.ts owns the content). */
let wavePanelHolder: Table | null = null;

/** The block-render-level cycle button label (ChoosePref names, RenderExt L80). */
function blockLevelShort(): string {
  const level = ((blockRenderLevelPref.get() % 3) + 3) % 3;
  if (level === 0) return '建:无';
  if (level === 1) return '建:态';
  return '建:全';
}
function cycleBlockLevel(): void {
  blockRenderLevelPref.set(((blockRenderLevelPref.get() + 2) % 3 + 3) % 3); // 2→1→0→2
  const level = ((blockRenderLevelPref.get() % 3) + 3) % 3;
  UI.announce(mdt(`mdtx.blockLevel.${level}`), 2);
}

/** NewToolTable init block — builds the whole strip. */
function buildStrip(): Table {
  const root = new Table(Styles.black6);
  root.touchable = 'childrenOnly';
  root.margin(4);

  // ── row 1: controls ─────────────────────────────────────────────────────
  const row = new Table();

  row.add('[accent]MDTX').padRight(8);

  // TimeControl.draw L66-73: label + /2 ×2 S N
  row.label(() => formatSpeed(getGameSpeed())).width(48)
    .tooltip(mdt('mdtx.toolbar.speed'));
  row.button('/2', () => setGameSpeed(getGameSpeed() * 0.5))
    .tooltip(mdt('mdtx.toolbar.speed.half')).size(44, 32);
  row.button('×2', () => setGameSpeed(getGameSpeed() * 2))
    .tooltip(mdt('mdtx.toolbar.speed.double')).size(44, 32);
  row.button('[red]S', () => setGameSpeed(0))
    .tooltip(mdt('mdtx.toolbar.speed.stop')).size(36, 32);
  row.button('[green]N', () => setGameSpeed(1))
    .tooltip(mdt('mdtx.toolbar.speed.normal')).size(36, 32);

  // NewToolTable.kt L49-56 toggle-button pattern (flatToggleMenut + checked).
  // R10c fix: row-2 labels must be DISTINCT 2-char shorts — the previous
  // `.slice(0,2)` of 隐藏单位/隐藏弹丸 both produced 隐藏 (two identical
  // buttons). Upstream NewToolTable uses ICONS per feature; the port uses
  // explicit short bundle strings instead (see mdtx.toolbar.short.*).
  addToggle(row, mdt('mdtx.toolbar.damagePopup').slice(0, 2), mdt('mdtx.toolbar.damagePopup'), damagePopupPref);
  addToggle(row, mdt('mdtx.toolbar.waveInfo').slice(0, 2), mdt('mdtx.toolbar.waveInfo'), waveInfoPref);
  addToggle(row, mdt('mdtx.toolbar.spawnerShow').slice(0, 3), mdt('mdtx.toolbar.spawnerShow'), spawnerShowPref);
  addToggle(row, mdt('mdtx.toolbar.mouseInfo').slice(0, 2), mdt('mdtx.toolbar.mouseInfo'), mouseInfoPref);

  root.add(row).row();

  // ── row 2: batch-2 render filters + panels (RenderExt/ArcRadar/…) ────────
  // R10c: distinct 2-char shorts via mdtx.toolbar.short.* (slice(0,2) made
  // 隐藏单位 and 隐藏弹丸 both render 隐藏)
  const row2 = new Table();
  addToggle(row2, mdt('mdtx.toolbar.short.unitHide'), mdt('mdtx.toolbar.unitHide'), unitHidePref);
  addToggle(row2, mdt('mdtx.toolbar.short.noBullet'), mdt('mdtx.toolbar.noBullet'), noBulletShowPref);
  // ChoosePref cycle (SettingsV2 ChoosePref — no settings UI in the port; the
  // button cycles the three levels and announces the new one)
  const levelCell = row2.button(blockLevelShort(), cycleBlockLevel)
    .tooltip(mdt('mdtx.toolbar.blockLevel')).size(52, 32);
  levelCell.get().getLabel().setText(() => blockLevelShort());
  addToggle(row2, mdt('mdtx.toolbar.short.blockBars'), mdt('mdtx.toolbar.blockBars'), drawBarsPref);
  addToggle(row2, mdt('mdtx.toolbar.short.unitBars'), mdt('mdtx.toolbar.unitBars'), unitHealthBarPref);
  addToggle(row2, mdt('mdtx.toolbar.short.radar'), mdt('mdtx.toolbar.radar'), radarPref);
  addToggle(row2, mdt('mdtx.toolbar.short.minimapExt'), mdt('mdtx.toolbar.minimapExt'), minimapExtPref);
  addToggle(row2, mdt('mdtx.toolbar.short.coreItems'), mdt('mdtx.toolbar.coreItems'), coreItemsExtPref);
  root.add(row2).row();

  // ── row 3: wave info panel (WaveInfoDisplay) ────────────────────────────
  wavePanelHolder = new Table();
  wavePanelHolder.add(buildWaveInfoPanel());
  // panel visibility re-evaluated every frame (pref + wavy game gate)
  wavePanelHolder.setVisible(() => waveInfoVisible());
  root.add(wavePanelHolder).row();

  return root;
}

/** NewToolTable.toggle L110-113: flatToggleMenut button + checked provider. */
function addToggle(row: Table, label: string, tooltip: string, pref: { get(): boolean; toggle(): void }): void {
  row.button(label, () => pref.toggle())
    .checked(() => pref.get())
    .tooltip(tooltip)
    .size(44, 32);
}

/** Builds and mounts the strip into the HUD group (ui.hudGroup.addChild). */
export function initToolTable(): void {
  const hud = UI.hudGroup;
  if (hud == null) return;
  const strip = buildStrip();
  strip.setFillParent(true);
  strip.top(); // top-center (default horizontal centering, no left/right bits)
  strip.setVisible(() => state.isGame && !state.isEditor);
  hud.addChild(strip);
}
