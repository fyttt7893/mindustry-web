/**
 * teamsstats.ts — port of MindustryX TeamsStatDisplay (多队伍资源显示, W22-M4).
 *
 * Java source: TinyLake/MindustryX
 *   - `src/mindustryX/features/ui/TeamsStatDisplay.kt` L27-203 (moved from
 *     mindustry.arcModule.ui.OtherCoreItemDisplay):
 *     · L28-32 state — Interval timer (2s rebuild), the watched teams list,
 *       showStat/showItem/showUnit in-memory toggles;
 *     · L35-45 init — Styles.black6 background, `update { if (timer.get(120f))
 *       rebuild() }`, ResetEvent clears the list + children;
 *     · L47-75 wrapped() — the WINDOW content: the display table (growX,
 *       childrenOnly touchable) + the 40px button row (add-team +
 *       showStat/showItem/showUnit flatTogglet buttons using the
 *       world-processor / item[0] / mono emoji glyphs);
 *     · L77-104 openAddTeamDialog — BaseDialog("添加队伍") listing every
 *       active team as a Button (color swatch + coloredName + "#id" + core
 *       count + per-player rows), disabled when already watched;
 *     · L106-156 rebuild() — auto-adds the active teams (+ waveTeam while
 *       waveTimer), sorts by core count, then the rows: name (+cores, units,
 *       players, per-team eyeOff-remove), the showStat multiplier section
 *       (cheat / blockDamage / blockHealth / buildSpeed / unitDamage /
 *       unitHealth / unitCrashDamage / unitBuildSpeed / unitCost — skipped
 *       while every team is at 1x/unchecked; a single shared value spans the
 *       row, differing values show per team), the showItem core-item counts
 *       (only items some watched team has) and the showUnit type counts.
 *   - `src/mindustryX/features/ui/Format.kt` L13-61 — Format(decimal=2):
 *     fixedPrecision / scienceFormat / format (K/M/B suffixes, "avoid 1000K,
 *     0.99M" thresholds) — ported below for the multiplier rows.
 *
 * Integration: the wrapped() table is the CONTENT of the OverlayUI
 * "teamsStats" window (UIExtKt.kt L38-40: availability = inGameOnly); the
 * window registers in index.ts (registration order = upstream L38).
 */
import { Table, Spacer } from '@/game/arc/scene/table';
import { Button, Image, Label } from '@/game/arc/scene/widgets';
import { BaseDialog } from '@/game/arc/scene/dialog';
import { Align } from '@/game/arc/scene/element';
import type { TextureRegion } from '@/game/arc/graphics/region';
import type { Drawable } from '@/game/arc/scene/drawable';
import { Interval } from '@/game/mindustry/world/building';
import { state } from '@/game/mindustry/core/state';
import { Team, type TeamData } from '@/game/mindustry/core/teams';
import { content, ContentType } from '@/game/mindustry/core/content';
import { Events, ResetEvent } from '@/game/mindustry/core/events';
import { UI } from '@/game/mindustry/ui/ui';
import { Styles, Pal } from '@/game/mindustry/ui/styles';
import { Icon, getUnicodeStr } from '@/game/mindustry/ui/icons';
import { contentUiIconRegion } from '@/game/mindustry/ui/hud';
import type { Item } from '@/game/mindustry/type/types';
import type { UnitType } from '@/game/mindustry/content/units';
import { mdt } from './mdtx-bundle';

/** Vars.java L139 icon sizes (Scl.scl() is 1 on web). */
const iconMed = 8 * 4;
const iconSmall = 8 * 3;

/** TeamsStatDisplay.kt L201 — companion fontScl 0.8f. */
const FONT_SCL = 0.8;

// ---------------------------------------------------------------------------
// Format — Format.kt L13-61 (default decimal = 2)
// ---------------------------------------------------------------------------

/** Strings.fixed(v, decimals) — fixed decimals. */
function stringsFixed(v: number, decimals: number): string {
  return v.toFixed(decimals);
}

/** Format.fixedPrecision (kt L14-19). */
function fixedPrecision(v: number, decimal: number): string {
  const exponent = Math.max(Math.floor(Math.log(Math.abs(v)) / Math.LN10), 0);
  if (exponent >= decimal) return String(Math.trunc(v));
  return stringsFixed(v, decimal - exponent);
}

/** Format.scienceFormat (kt L21-25). */
function scienceFormat(number: number, decimal: number): string {
  const exponent = Math.floor(Math.log(Math.abs(number)) / Math.LN10);
  const mantissa = number / Math.pow(10, exponent);
  return `${stringsFixed(mantissa, decimal)}[gray]E${exponent}[]`;
}

/** Format.format0 (kt L28-31; fixDecimals=false → fixedPrecision). */
function format0(number: number, decimal: number): string {
  return fixedPrecision(number, decimal);
}

/** Format.format(Float) (kt L38-53) — the multiplier row formatter. */
export function formatStat(number: number, decimal = 2): string {
  if (Number.isNaN(number)) return 'NaN';
  if (number === Number.POSITIVE_INFINITY) return 'Inf';
  if (number === Number.NEGATIVE_INFINITY) return '-Inf';
  const abs = Math.abs(number);
  const minNormal = 1.1754943508222875e-38; // Float.MIN_NORMAL
  if (abs <= minNormal) return format0(0, decimal);
  if (abs < Math.pow(10, -decimal)) return scienceFormat(number, decimal);
  if (abs < 1e3 || abs < Math.pow(10, 1 + decimal)) return format0(number, decimal);
  if (abs < 1e6) return `${format0(number / 1e3, decimal)}[gray]K[]`;
  if (abs < 1e9) return `${format0(number / 1e6, decimal)}[gray]M[]`;
  if (abs < 1e12) return `${format0(number / 1e9, decimal)}[gray]B[]`;
  return scienceFormat(number, decimal);
}

// ---------------------------------------------------------------------------
// TeamsStatDisplay state (kt L28-32)
// ---------------------------------------------------------------------------

const timer = new Interval(1);
const teams: TeamData[] = [];
let showStat = true;
let showItem = true;
let showUnit = true;
/** The display table (for the ResetEvent clear — kt L41-44). */
let displayTable: Table | null = null;

/** Structural view of a watched team (TeamsStatDisplay accesses the same
 * fields through Teams.TeamData). */
interface TeamDataView extends TeamData {
  team: Team;
}

// ---------------------------------------------------------------------------
// rebuild (kt L106-156)
// ---------------------------------------------------------------------------

/** kt L182-184 `i(icon)` — 15x15 left-aligned icon image. */
function i(root: Table, icon: TextureRegion | Drawable | null): void {
  root.add(new Image(icon ?? Styles.whiteui)).size(15, 15).left();
}

/** kt L186-189 `stat(value: String)` — one accent colspan(columns-1) label. */
function statValue(root: Table, value: string): void {
  root.add(value).color(Pal.accent).align(Align.center).fontScale(FONT_SCL)
    .colspan(Math.max(root.getColumns() - 1, 1));
  root.row();
}

/** kt L191-198 `stat(f)` — one colored label per watched team. */
function statPerTeam(root: Table, f: (data: TeamDataView) => string): void {
  for (const data of teams as TeamDataView[]) {
    root.label(() => f(data))
      .color(data.team.color)
      .padLeft(2).expandX().uniformX().fontScale(FONT_SCL);
  }
  root.row();
}

/** kt L158-168 addTeamDataF — a Floatf multiplier row (skipped while all 1x). */
function addTeamDataF(
  root: Table, icon: TextureRegion | Drawable | null,
  f: (data: TeamDataView) => number,
): void {
  if (teams.length === 0 || teams.every((t) => f(t as TeamDataView) === 1)) return;
  i(root, icon);
  const value = f(teams[0] as TeamDataView);
  if (teams.every((t) => f(t as TeamDataView) === value)) {
    statValue(root, formatStat(value));
    return;
  }
  statPerTeam(root, (data) => formatStat(f(data)));
}

/** kt L170-180 addTeamDataB — a Boolf row (skipped while all unchecked). */
function addTeamDataB(
  root: Table, icon: TextureRegion | Drawable | null,
  checked: (data: TeamDataView) => boolean,
): void {
  if (teams.length === 0 || teams.every((t) => !checked(t as TeamDataView))) return;
  i(root, icon);
  const value = checked(teams[0] as TeamDataView);
  if (teams.every((t) => checked(t as TeamDataView) === value)) {
    statValue(root, value ? '+' : 'x');
    return;
  }
  statPerTeam(root, (data) => (checked(data) ? '+' : '×'));
}

/** The first core of a team (TeamData.core(), null when no core). */
interface CoreBuildView { items: { get(item: Item): number } | null; }

function teamCore(data: TeamDataView): CoreBuildView | null {
  const core = data.cores[0] as CoreBuildView | undefined;
  return core ?? null;
}

/** kt L106-156 rebuild(). */
function rebuild(root: Table): void {
  if (teams.length === 0) {
    for (const data of state.teams.getActive()) {
      if (!teams.includes(data)) teams.push(data);
    }
    if (state.rules.waveTimer && !teams.includes(state.rules.waveTeam.data())) {
      teams.push(state.rules.waveTeam.data());
    }
  }
  // kt L111 — sort by core count ascending
  teams.sort((a, b) => a.cores.length - b.cores.length);

  root.clearChildren();
  // kt L114-124 — name + cores + units + players + the eye column
  i(root, Icon.players);
  statPerTeam(root, (it) => (it.team.id < 6 ? it.team.localized() : String(it.team.id)));
  i(root, contentUiIconRegion('block', 'core-nucleus'));
  statPerTeam(root, (it) => UI.formatAmount(it.cores.length));
  i(root, contentUiIconRegion('unit', 'mono'));
  statPerTeam(root, (it) => UI.formatAmount(it.units.length));
  i(root, contentUiIconRegion('unit', 'gamma'));
  statPerTeam(root, (it) => String(it.players.length));
  i(root, Icon.eyeSmall);
  for (const data of teams as TeamDataView[]) {
    root.button(Icon.eyeOffSmall, Styles.clearNonei, () => {
      const idx = teams.indexOf(data);
      if (idx !== -1) teams.splice(idx, 1);
      rebuild(root);
    });
  }
  root.row();

  if (showStat) {
    root.add(new Image(Styles.whiteui)).color(Pal.accent).fillX().height(1)
      .colspan(999).padTop(3).padBottom(3).row();
    addTeamDataB(root, contentUiIconRegion('block', 'silicon-smelter'),
      (it) => it.team.rules().cheat);
    addTeamDataF(root, contentUiIconRegion('block', 'arc'),
      (it) => state.rules.blockDamage(it.team));
    addTeamDataF(root, contentUiIconRegion('block', 'titanium-wall'),
      (it) => state.rules.blockHealth(it.team));
    addTeamDataF(root, contentUiIconRegion('block', 'build-tower'),
      (it) => state.rules.buildSpeed(it.team));
    addTeamDataF(root, contentUiIconRegion('unit', 'corvus'),
      (it) => state.rules.unitDamage(it.team));
    addTeamDataF(root, contentUiIconRegion('unit', 'oct'),
      (it) => state.rules.unitHealth(it.team));
    addTeamDataF(root, contentUiIconRegion('unit', 'zenith'),
      (it) => state.rules.unitCrashDamage(it.team));
    addTeamDataF(root, contentUiIconRegion('block', 'tetrative-reconstructor'),
      (it) => state.rules.unitBuildSpeed(it.team));
    addTeamDataF(root, contentUiIconRegion('block', 'basic-assembler-module'),
      (it) => state.rules.unitCost(it.team));
  }

  if (showItem) {
    root.add(new Image(Styles.whiteui)).color(Pal.accent).fillX().height(1)
      .colspan(999).padTop(3).padBottom(3).row();
    for (const item of content.byType(ContentType.item) as Item[]) {
      // kt L142: skip items no watched team's core holds
      const none = teams.every((t) => {
        const core = teamCore(t as TeamDataView);
        return core == null || core.items == null || core.items.get(item) === 0;
      });
      if (none) continue;
      i(root, contentUiIconRegion('item', item.name));
      statPerTeam(root, (it) => {
        const core = teamCore(it);
        if (it.hasCore() && core != null && core.items != null && core.items.get(item) > 0) {
          return UI.formatAmount(core.items.get(item));
        }
        return '-';
      });
    }
  }

  if (showUnit) {
    root.add(new Image(Styles.whiteui)).color(Pal.accent).fillX().height(1)
      .colspan(999).padTop(3).padBottom(3).row();
    for (const unit of content.byType(ContentType.unit) as UnitType[]) {
      if (teams.every((t) => t.countType(unit) === 0)) continue;
      i(root, contentUiIconRegion('unit', unit.name));
      statPerTeam(root, (it) => (it.countType(unit) > 0 ? String(it.countType(unit)) : '-'));
    }
  }
}

// ---------------------------------------------------------------------------
// openAddTeamDialog (kt L77-104)
// ---------------------------------------------------------------------------

/** kt L77-104 — the "添加队伍" dialog over the active teams. */
function openAddTeamDialog(root: Table, onSelected: (data: TeamDataView) => void): void {
  const dialog = new BaseDialog(mdt('mdtx.teamsStats.addTeam'));
  for (const data of state.teams.active as TeamDataView[]) {
    const button = new Button();
    button.table((row) => {
      row.add(new Image(Styles.whiteui)).color(data.team.color).size(iconMed);
      row.add(new Spacer(() => 16, () => 0));
      row.add(new Label(data.team.coloredName()));
      row.add(new Label(`#${data.team.id}`)).color(data.team.color);
      row.add().growX();
      const coreIcon = contentUiIconRegion('block', 'core-foundation');
      row.add(new Image(coreIcon ?? Styles.whiteui)).size(iconSmall).padRight(4);
      row.label(() => String(data.cores.length));
    }).growX().row();
    button.add(new Image(Styles.whiteui)).growX().row();
    for (const player of data.players as { name: string; unit: { type?: { name: string } } | null }[]) {
      button.table((prow) => {
        const typeIcon = player.unit?.type != null
          ? contentUiIconRegion('unit', player.unit.type.name)
          : null;
        prow.add(new Image(typeIcon ?? Icon.units)).size(iconMed);
        prow.add(new Spacer(() => 16, () => 0));
        prow.label(() => player.name).left().expandX();
      }).fillX().row();
    }
    button.clicked(() => onSelected(data));
    button.setDisabled(() => teams.includes(data));
    dialog.cont.add(button).growX().maxWidth(800).row();
  }
  dialog.addCloseButton();
  dialog.show();
}

// ---------------------------------------------------------------------------
// wrapped() (kt L47-75) — the teamsStats OverlayUI window content
// ---------------------------------------------------------------------------

/**
 * The teamsStats window content (kt L47-75): the auto-rebuilding display
 * table + the 40px button row (add-team, showStat / showItem / showUnit).
 */
export function buildTeamsStatPanel(): Table {
  const root = new Table();

  // kt L50 — the display table (growX, childrenOnly touchable)
  const display = new Table(Styles.black6);
  displayTable = display;
  display.touchable = 'childrenOnly';
  // kt L37-39 — update { if (timer.get(120f)) rebuild() }
  display.update(() => {
    if (timer.get(120)) rebuild(display);
  });
  root.add(display).growX().row();

  // kt L51-72 — the buttons row
  root.table((buttons) => {
    buttons.defaults().size(40);
    buttons.button(Icon.addSmall, Styles.flati, () => {
      openAddTeamDialog(display, (data) => {
        if (teams.includes(data)) return;
        teams.push(data);
        rebuild(display);
      });
    });
    buttons.button(getUnicodeStr('world-processor'), Styles.flatTogglet, () => {
      showStat = !showStat;
      rebuild(display);
    }).checked(() => showStat);
    // kt L64 — `Vars.content.items().get(0).emoji()` (item[0] = copper)
    const firstItem = (content.byType(ContentType.item) as Item[])[0];
    buttons.button(getUnicodeStr(firstItem?.name ?? 'copper'),
      Styles.flatTogglet, () => {
        showItem = !showItem;
        rebuild(display);
      }).checked(() => showItem);
    buttons.button(getUnicodeStr('mono'), Styles.flatTogglet, () => {
      showUnit = !showUnit;
      rebuild(display);
    }).checked(() => showUnit);
  }).row();

  return root;
}

/** TeamsStatDisplay init (kt L41-44 ResetEvent) — wired from index.ts. */
export function initTeamsStats(): void {
  Events.on(ResetEvent, () => {
    teams.length = 0;
    if (displayTable != null) displayTable.clearChildren();
  });
}
