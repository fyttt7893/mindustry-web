/**
 * teamsstats.ts — port of MindustryX TeamsStatDisplay (the teamsStats
 * OverlayUI window: per-team cores/units/items/rules scoreboard).
 *
 * Java source: TinyLake/MindustryX
 *   `src/mindustryX/features/ui/TeamsStatDisplay.kt` (whole file, moved from
 *   mindustry.arcModule.ui.OtherCoreItemDisplay):
 *   - L27-45 ctor: `Table(Styles.black6)`; per-frame update with
 *     `timer.get(120f)` → rebuild; ResetEvent → clear teams + children.
 *   - L47-75 wrapped(): the window content — the stat table (growX,
 *     touchable childrenOnly) + the 40px button row: Icon.addSmall (flati,
 *     openAddTeamDialog), worldProcessor emoji (flatTogglet, showStat),
 *     first item emoji (showItem), mono emoji (showUnit) — all checked-toggles.
 *   - L77-104 openAddTeamDialog: BaseDialog "添加队伍" listing every active
 *     team (color swatch, coloredName, #id, coreFoundation icon + core
 *     count, player rows) — clicking selects it; already-added teams are
 *     disabled.
 *   - L106-156 rebuild(): seed teams from state.teams.getActive() (+ the
 *     wave team when rules.waveTimer), sort by core count; the header stat
 *     rows (players icon → team name, coreNucleus → cores, mono → units,
 *     gamma → players, eyeSmall → per-team remove buttons); showStat block:
 *     cheat (siliconSmelter), blockDamage (arc), blockHealth (titaniumWall),
 *     buildSpeed (buildTower), unitDamage (corvus), unitHealth (oct),
 *     unitCrashDamage (zenith), unitBuildSpeed (tetrativeReconstructor),
 *     unitCost (basicAssemblerModule); showItem block: every item any team
 *     core holds; showUnit block: every unit type any team counts.
 *   - L158-198 addTeamDataF/addTeamDataB/stat/i helpers (all-same value →
 *     one label; fontScale 0.8).
 *
 * Deviations (documented):
 *   - The port has no mods: the stats table content is identical, only the
 *     wrapped() button row keeps the upstream emoji glyphs.
 *   - `UI.formatAmount` is the port's canonical formatter (format.ts).
 *   - No `VarsX.bundle` strings: the window/dialog texts come from
 *     mdtx-bundle (mdt()).
 */
import { Table } from '@/game/arc/scene/table';
import { BaseDialog } from '@/game/arc/scene/dialog';
import { Button } from '@/game/arc/scene/widgets';
import type { Drawable } from '@/game/arc/scene/drawable';
import type { TextureRegion } from '@/game/arc/graphics/region';
import { Color } from '@/game/arc/graphics/color';
import { Interval } from '@/game/mindustry/world/building';
import { Events, ResetEvent } from '@/game/mindustry/core/events';
import { state } from '@/game/mindustry/core/state';
import { content, ContentType } from '@/game/mindustry/core/content';
import { contentUiIconRegion } from '@/game/mindustry/ui/hud';
import { Icon, getUnicodeStr } from '@/game/mindustry/ui/icons';
import { Styles, Pal } from '@/game/mindustry/ui/styles';
import { UI } from '@/game/mindustry/ui/ui';
import type { TeamData } from '@/game/mindustry/core/teams';
import type { Item } from '@/game/mindustry/type/types';
import type { UnitType } from '@/game/mindustry/content/units';
import { mdt } from './mdtx-bundle';

/** TeamsStatDisplay.kt L201 — companion object fontScl = 0.8f. */
const FONT_SCL = 0.8;

/** Vars.iconMed (8*4) for the wrapped() button row (kt L53 defaults 40). */
const iconMed = 8 * 4;

// ---------------------------------------------------------------------------
// TeamsStatDisplay — the table itself (kt L27-203)
// ---------------------------------------------------------------------------

/** kt L29-32 private state. */
class TeamsStatsState {
  readonly timer = new Interval(1);
  readonly teams: TeamData[] = [];
  showStat = true;
  showItem = true;
  showUnit = true;
}

const st = new TeamsStatsState();

/** kt L182-184 i(icon) — the 15x15 left icon cell of a stat row. */
type IconLike = Drawable | TextureRegion | null;

function i(t: Table, icon: IconLike): void {
  t.image(icon).size(15, 15).left();
}

/** Icon for a block/emoji stat row (kt uses block.uiIcon fields). */
function blockIcon(name: string): IconLike {
  return contentUiIconRegion('block', name);
}

/** L144 — the team core's stored amount of an item ("-" when none). */
function coreItemCount(data: TeamData, item: Item): number {
  const core = data.core();
  if (core == null || core.items == null) return 0;
  return core.items.get(item);
}

/** kt L191-198 stat(crossinline f) — one label per team, team-colored. */
function stat(t: Table, f: (data: TeamData) => string): void {
  for (const data of st.teams) {
    t.label(() => f(data))
      .color(data.team.color)
      .padLeft(2).expandX().uniformX().fontScale(FONT_SCL);
  }
  t.row();
}

/** kt L186-189 stat(value) — the single all-same value label. */
function statValue(t: Table, value: string): void {
  t.add(value).color(Pal.accent).center().fontScale(FONT_SCL).colspan(Math.max(t.getColumns() - 1, 1));
  t.row();
}

/** kt L158-168 addTeamDataF — a float stat row (skipped when all are 1). */
function addTeamDataF(t: Table, icon: IconLike, f: (data: TeamData) => number, format: (v: number) => string): void {
  if (st.teams.length === 0 || st.teams.every((d) => f(d) === 1)) return;
  i(t, icon);
  const value = f(st.teams[0]!);
  if (st.teams.every((d) => f(d) === value)) {
    statValue(t, format(value));
    return;
  }
  stat(t, (d) => format(f(d)));
}

/** kt L170-180 addTeamDataB — a boolean stat row (skipped when all false). */
function addTeamDataB(t: Table, icon: IconLike, checked: (data: TeamData) => boolean): void {
  if (st.teams.length === 0 || st.teams.every((d) => !checked(d))) return;
  i(t, icon);
  const value = checked(st.teams[0]!);
  if (st.teams.every((d) => checked(d) === value)) {
    statValue(t, value ? '+' : 'x');
    return;
  }
  stat(t, (d) => (checked(d) ? '+' : '×'));
}

/** FormatDefault.format — autoFixed(1). */
function fmt(v: number): string {
  const s = v.toFixed(1);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

/** The accent divider row (kt L127/140/150). */
function divider(t: Table): void {
  t.image().color(Pal.accent).fillX().height(1).colspan(999).padTop(3).padBottom(3);
  t.row();
}

/** kt L77-104 openAddTeamDialog. */
function openAddTeamDialog(onSelected: (data: TeamData) => void): void {
  const dialog = new BaseDialog(mdt('mdtx.teamsStats.addTeam'));
  for (const team of state.teams.getActive()) {
    const button = new Button(Styles.flatt);
    // the name row (kt L81-89)
    button.table((inner) => {
      inner.image().color(team.team.color).size(iconMed);
      inner.add().width(16);
      inner.add(team.team.coloredName());
      inner.add(`#${team.team.id}`).color(team.team.color);
      inner.add().growX();
      inner.image(contentUiIconRegion('block', 'core-foundation')).size(8 * 3).padRight(4);
      inner.label(() => String(team.cores.length));
    }).growX().row();
    button.image().growX().row();
    // the player rows (kt L91-97)
    for (const p of team.players) {
      button.table((pt) => {
        pt.image(contentUiIconRegion('unit', 'gamma')).size(iconMed);
        pt.add().width(16);
        pt.label(() => String((p as { name?: string }).name ?? '')).left().expandX();
      }).fillX().row();
    }
    button.clicked(() => onSelected(team));
    button.setDisabled(() => st.teams.includes(team));
    dialog.cont.add(button).growX().maxWidth(800).row();
    dialog.cont.image().growX().row();
  }
  dialog.addCloseButton();
  dialog.show();
}

/** kt L106-156 rebuild. */
function rebuild(table: Table): void {
  if (st.teams.length === 0) {
    for (const data of state.teams.getActive()) {
      if (!st.teams.includes(data)) st.teams.push(data);
    }
    if (state.rules.waveTimer) {
      const wave = state.rules.waveTeam.data();
      if (!st.teams.includes(wave)) st.teams.push(wave);
    }
  }
  st.teams.sort((a, b) => a.cores.length - b.cores.length);

  table.clearChildren();

  // L115-124 — the header stat rows
  i(table, Icon.players);
  stat(table, (d) => (d.team.id < 6 ? d.team.localized() : String(d.team.id)));
  i(table, blockIcon('core-nucleus'));
  stat(table, (d) => UI.formatAmount(d.cores.length));
  i(table, blockIcon('mono'));
  stat(table, (d) => UI.formatAmount(d.units.length));
  i(table, blockIcon('gamma'));
  stat(table, (d) => String(d.players.length));
  // L119-124 — the per-team eyeOff remove buttons
  i(table, Icon.eyeSmall);
  for (const data of st.teams) {
    table.button(Icon.eyeOffSmall, Styles.clearNonei, () => {
      const idx = st.teams.indexOf(data);
      if (idx !== -1) st.teams.splice(idx, 1);
      rebuild(table);
    });
  }
  table.row();

  // L126-137 — the rules stat block
  if (st.showStat) {
    divider(table);
    addTeamDataB(table, blockIcon('silicon-smelter'), (d) => d.cheat);
    addTeamDataF(table, blockIcon('arc'), (d) => state.rules.blockDamage(d.team), fmt);
    addTeamDataF(table, blockIcon('titanium-wall'), (d) => state.rules.blockHealth(d.team), fmt);
    addTeamDataF(table, blockIcon('build-tower'), (d) => state.rules.buildSpeed(d.team), fmt);
    addTeamDataF(table, blockIcon('corvus'), (d) => state.rules.unitDamage(d.team), fmt);
    addTeamDataF(table, blockIcon('oct'), (d) => state.rules.unitHealth(d.team), fmt);
    addTeamDataF(table, blockIcon('zenith'), (d) => state.rules.unitCrashDamage(d.team), fmt);
    addTeamDataF(table, blockIcon('tetrative-reconstructor'), (d) => state.rules.unitBuildSpeed(d.team), fmt);
    addTeamDataF(table, blockIcon('basic-assembler-module'), (d) => state.rules.unitCost(d.team), fmt);
  }

  // L139-147 — the item block
  if (st.showItem) {
    divider(table);
    const items = content.byType(ContentType.item) as Item[];
    for (const item of items) {
      if (st.teams.every((t) => coreItemCount(t, item) === 0)) continue;
      i(table, contentUiIconRegion('item', item.name));
      stat(table, (d) => {
        const amount = coreItemCount(d, item);
        return amount > 0 ? UI.formatAmount(amount) : '-';
      });
    }
  }

  // L149-155 — the unit block
  if (st.showUnit) {
    divider(table);
    const units = content.byType(ContentType.unit) as UnitType[];
    for (const unit of units) {
      if (st.teams.every((t) => t.countType(unit) === 0)) continue;
      i(table, contentUiIconRegion('unit', unit.name));
      stat(table, (d) => (d.countType(unit) > 0 ? String(d.countType(unit)) : '-'));
    }
  }
}

// ---------------------------------------------------------------------------
// window content — UIExtKt.kt L38-40 registerWindow("teamsStats", wrapped())
// ---------------------------------------------------------------------------

/**
 * Builds the teamsStats window content (TeamsStatDisplay().wrapped()). The
 * window chrome/persistence is the OverlayUI system's.
 */
export function buildTeamsStatsPanel(): Table {
  const statTable = new Table(Styles.black6);
  statTable.update(() => {
    if (st.timer.get(120)) rebuild(statTable);
  });
  Events.on(ResetEvent, () => {
    st.teams.length = 0;
    statTable.clearChildren();
  });

  // kt L47-75 wrapped()
  const table = new Table();
  const statCell = table.add(statTable).growX();
  statTable.touchable = 'childrenOnly';
  table.row();
  table.table((buttons) => {
    buttons.defaults().size(40);
    buttons.button(Icon.addSmall, Styles.flati, () => {
      openAddTeamDialog((team) => {
        if (st.teams.includes(team)) return;
        st.teams.push(team);
        rebuild(statTable);
      });
    });
    // worldProcessor emoji toggle (kt L60-63)
    buttons.button(getUnicodeStr('world-processor'), Styles.flatTogglet, () => {
      st.showStat = !st.showStat;
      rebuild(statTable);
    }).checked(() => st.showStat);
    // first item emoji (copper) toggle (kt L64-67)
    buttons.button(getUnicodeStr(copperName()), Styles.flatTogglet, () => {
      st.showItem = !st.showItem;
      rebuild(statTable);
    }).checked(() => st.showItem);
    // mono emoji toggle (kt L68-71)
    buttons.button(getUnicodeStr('mono'), Styles.flatTogglet, () => {
      st.showUnit = !st.showUnit;
      rebuild(statTable);
    }).checked(() => st.showUnit);
  }).row();

  rebuild(statTable);
  return table;
}

/** kt L64 `Vars.content.items().get(0)` — the first item's name. */
function copperName(): string {
  const items = content.byType(ContentType.item) as Item[];
  return items[0]?.name ?? 'copper';
}
