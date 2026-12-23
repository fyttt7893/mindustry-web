/**
 * unitfactory.ts — port of MindustryX UnitFactoryDialog (单位工厂 — the
 * cheat/unit-spawner dialog) + its ContentSelectDialog helper.
 *
 * Java sources: TinyLake/MindustryX
 *  - `src/mindustryX/features/ui/UnitFactoryDialog.java` (whole file):
 *    - L53-60 ctor: BaseDialog("单位工厂") with a LAZY build on shown()
 *      (setup() L62-113: scrollable cont; the left unit-selection table;
 *      the right info/pos/count/items/properties/team/effects(+payload)
 *      tables; the 重置/生成！ buttons; the lookingLocation draw hook
 *      L91-112: the spawn marker circle + rotating icon + the dash-rect
 *      + tile-coordinate label at the cursor).
 *    - L115-125 spawn(): `unitCount` clones of the configured unit at a
 *      random offset within `unitRandDst` tiles, added to the world.
 *    - L136-176 rebuild(): portrait-aware two-column layout (selection |
 *      right pane) + rebuildUnitSelection L200-234 (the UnitStack rows —
 *      vanilla + per-mod; the port has no mods so one stack) and
 *      rebuildSelectTable L236-251 (the 64px unit-type icon grid, checked
 *      per the current type).
 *    - L253-302 setupPosTable: the tile-position label + pick (采集坐标 —
 *      the full-screen click-catcher), eye (camera to the spot, click to
 *      return) and gamma (player position) buttons.
 *    - L304-312 setupCountTable: count field + MAX + slider 1..50.
 *    - L314-347 rebuildInfoTable: 112px icon + localized(name)[id] label +
 *      copy + content-info buttons.
 *    - L349-375 rebuildPropertiesTable: 飞行模式 check + 血量/护盾/朝向
 *      fields.
 *    - L377-398 rebuildItemTable: carried item picker (ContentSelectDialog)
 *      + amount field/MAX/clear + slider to itemCapacity.
 *    - L400-424 rebuildTeamTable: colored team label + the 6 base-team
 *      swatch buttons + the 队伍ID field.
 *    - L426-536 rebuildEffectsTable: the status-effect palette (every
 *      StatusEffect button, dynamic ones disabled while present) + the
 *      multiplier summary panel (伤害/血量/移速/攻速/建速/阻力/装甲,
 *      L433-483) + rebuildEffectSettingTable L538-632 (per-entry icon +
 *      name + 永久/瞬间 labels or the seconds field + ∞ + copy/remove;
 *      dynamic entries get the Card of multiplier fields L590-628).
 *    - L770-799 cloneUnit/resetUnit; L801-815 cloneStatus.
 *    - L829-876 UnitStack (vanilla + mod stacks; port: vanilla only).
 *  - `src/mindustryX/features/ui/ContentSelectDialog.java` (whole file):
 *    the searchable "@contentSelector" picker used for the carried item
 *    (query row + GridTable of icon+localized+name rows, visible by match).
 *
 * Deviations (documented):
 *  - The payload table (L634-729) and the Payloadc branch of
 *    cloneUnit/resetUnit are not ported: the port's Unit has no payload
 *    list (Payloadc is unported; teams.ts notes "units cannot carry
 *    payloads yet"). The ported 单位工厂 configures team/health/shield/
 *    rotation/flying/items/statuses only.
 *  - The port's StatusEntry has NO damageMultiplier field (see
 *    entities/unit.ts writeStatusEntry) — the dynamic-status damage field
 *    of the upstream Card (L594) is skipped; the summary panel's 伤害
 *    row uses the status EFFECT's damageMultiplier only.
 *  - UIExt.hitter → a scene-root fill-parent dark Element that consumes
 *    ONE click and reads the click's WORLD position via the shared
 *    mouseWorld() (identical to Core.camera.unproject(clickX, clickY) for
 *    mouse clicks on desktop). The port tracks the single active catcher
 *    (removeHitter) and drops it on any dialog hidden()/shown() too, so a
 *    hide from another path can never leave the toFront()-every-frame
 *    catcher swallowing input forever (upstream only removes it on click).
 *  - `Core.graphics.isPortrait()` → scene height > width.
 *  - `ui.content.show(type)` → dialogs-info showContentInfo(type).
 *  - TextField.valid(...) numeric guards are done inside the changed
 *    callbacks (parseFloat guards); `runSafely` keeps the upstream
 *    try/catch + error-log semantics.
 *  - The mod stack row is a single "原版" stack (no mods in the port).
 *  - The status palette's 4-column wrap is GridTable's auto-wrap.
 */
import { Table } from '@/game/arc/scene/table';
import { BaseDialog } from '@/game/arc/scene/dialog';
import { Label, Scaling } from '@/game/arc/scene/widgets';
import { TextureRegionDrawable } from '@/game/arc/scene/drawable';
import { Element, Align, ClickListener, InputEvent } from '@/game/arc/scene/element';
import { Color } from '@/game/arc/graphics/color';
import { Draw, Lines, Fill } from '@/game/arc/graphics/batch';
import { Time } from '@/game/arc/util/time';
import { Mathf } from '@/game/arc/util/math';
import { Log } from '@/game/arc/util/struct';
import { Core } from '@/game/core';
import { Team, colorHex } from '@/game/mindustry/core/teams';
import { content, ContentType } from '@/game/mindustry/core/content';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { world } from '@/game/mindustry/world/world';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { contentUiIconRegion } from '@/game/mindustry/ui/hud';
import { Icon } from '@/game/mindustry/ui/icons';
import { Styles, Pal } from '@/game/mindustry/ui/styles';
import { UI } from '@/game/mindustry/ui/ui';
import { showContentInfo } from '@/game/mindustry/ui/dialogs-info';
import { StatusEntry, Unit } from '@/game/mindustry/entities/unit';
import type { StatusEffect } from '@/game/mindustry/type/types';
import type { Item } from '@/game/mindustry/type/types';
import type { UnitType } from '@/game/mindustry/content/units';
import { mouseWorld } from './mouseinfo';
import { drawWorldText, overlayZ } from './drawtext';
import { mdt } from './mdtx-bundle';
import { GridTable } from './overlayui';
import type { Drawable } from '@/game/arc/scene/drawable';
import type { TextureRegion } from '@/game/arc/graphics/region';

/** UnitFactoryDialog.java L39 maxCount. */
const MAX_COUNT = 50;

/** Vars.java L139 (Scl.scl() is 1 on web). */
const iconMed = 8 * 4;
const iconSmall = 8 * 3;

/** Pal.lightishGray (Pal.java L58 "a2a2a2") — outside the port's Pal subset. */
const lightishGray = new Color().setHex('#a2a2a2');
/** Pal.heal (Pal.java L77 "98ffa9") — outside the port's Pal subset. */
const heal = new Color().setHex('#98ffa9');
/** arc Color.teal (Colors.java TEAL — Java's "[teal]" markup color, Java L480
 * "[teal]装甲") — the port's Color subset lacks it. */
const teal = new Color().setHex('#008080');

// ---------------------------------------------------------------------------
// ContentSelectDialog — ContentSelectDialog.java L21-97
// ---------------------------------------------------------------------------

/** ContentSelectDialog.java L22 — the query + the content GridTable.
 * W27-C4R: exported — the PlacementFragment zoom button (patch 0058 L811-818,
 * ui/hud.ts) calls it through a dynamic import (this file already imports
 * hud.ts's contentUiIconRegion, so a static back-edge would close a cycle). */
export function contentSelectOnce<T extends { name: string; localizedName: string }>(
  contents: T[], current: T | null, consumer: (item: T) => void,
): void {
  const dialog = new BaseDialog(mdt('mdtx.contentSelect'));
  let query = '';

  const contentTable = new GridTable();
  contentTable.defaults().width(300);
  contentTable.top();

  const rebuildRows = (): void => {
    contentTable.clearChildren();
    for (const c of contents) {
      const visible = (): boolean => {
        if (query.length === 0) return true;
        const q = query.toLowerCase();
        return c.name.toLowerCase().includes(q) || c.localizedName.toLowerCase().includes(q);
      };
      const region = contentUiIconRegion(contentTypePrefix(c), c.name);
      const btn = contentTable.button((table) => {
        table.image(region).scaling(Scaling.fit).size(48).pad(8).expandX().left();
        table.table((info) => {
          info.add(c.localizedName).ellipsis(true).labelAlign(Align.right);
          info.row();
          info.add(c.name).ellipsis(true).labelAlign(Align.right).color(lightishGray);
        }).fillX();
      }, () => {
        consumer(c);
        dialog.hide();
      }).pad(8).width(300).get();
      btn.setVisible(visible);
    }
  };
  rebuildRows();

  dialog.cont.table((queryTable) => {
    queryTable.image(Icon.zoom).size(iconMed * 2);
    const field = queryTable.field(query, (text) => {
      query = text;
      rebuildRows();
    }).pad(8).growX().get();
    queryTable.button(Icon.cancel, Styles.clearNonei, iconMed * 2, () => {
      query = '';
      field.setText(query);
      rebuildRows();
    }).size(iconMed * 2);
  }).growX().row();
  dialog.cont.pane(contentTable).grow();
  dialog.addCloseButton();
  dialog.show();
}

/** ContentType prefix for a content object's icon region. */
function contentTypePrefix(c: { name: string }): string {
  const name = (c as unknown as { type?: { name?: string } }).type?.name;
  if (typeof name === 'string') {
    const idx = ['item', 'liquid', 'status', 'unit', 'block'].indexOf(name);
    if (idx >= 0) return name;
  }
  return 'item';
}

// ---------------------------------------------------------------------------
// UIExt.hitter — UIExt.java L97-129 (one-shot full-screen click-catcher)
// ---------------------------------------------------------------------------

/** The active hitter (UIExt adds exactly one at a time). */
let hitterEl: Element | null = null;

/** Drops the active hitter (idempotent). Upstream removes it inside the click
 * callback only; in the port the dialog can also be hidden/shown from other
 * paths while a pick is pending, and a leftover toFront()-every-frame
 * catcher would keep swallowing ALL input — so every dialog transition
 * removes it too (wired in showUnitFactoryDialog). */
function removeHitter(): void {
  if (hitterEl != null) {
    hitterEl.remove();
    hitterEl = null;
  }
}

/** UIExt.hitter: dark full-screen catcher; clickWorld receives the cursor. */
function hitter(onClick: () => void): void {
  const scene = Core.scene;
  if (scene == null) return;
  removeHitter();
  const el = new (class extends Element {
    draw(): void {
      Draw.color(Color.black, 0.25);
      Fill.rect(this.x + this.width / 2, this.y + this.height / 2, this.width, this.height);
      Draw.reset();
    }
  })();
  el.setFillParent(true);
  el.touchable = 'enabled';
  el.update(() => { el.toFront(); });
  el.addListener(new (class extends ClickListener {
    clicked(_event: InputEvent, _x: number, _y: number): void {
      removeHitter();
      onClick();
    }
  })());
  hitterEl = el;
  scene.add(el);
}

// ---------------------------------------------------------------------------
// UnitFactoryDialog state
// ---------------------------------------------------------------------------

/** The dialog singleton (lazy-built on first show, upstream ctor L53-60). */
let dialog: BaseDialog | null = null;

/** L43-48 — the unit under construction (payloads dropped, see header). */
let spawnUnit: Unit | null = null;
let unitCount = 1;
let unitRandDst = 4;
let lookingLocation = false;

let selection = new Table();
let infoTable = new Table();
let posTable = new Table();
let countTable = new Table();
let itemTable = new Table();
let propertiesTable = new Table();
let teamTable = new Table();
let effectTable = new Table();

/** The vanilla UnitStack (L829-876; no mods in the port). */
function vanillaUnits(): UnitType[] {
  return (content.byType(ContentType.unit) as UnitType[]).filter((u) => !u.internal);
}

/** Wrap a content icon region as a button Drawable. */
function drawableIcon(type: 'block' | 'unit' | 'item' | 'status', name: string): Drawable {
  const region = contentUiIconRegion(type, name) as TextureRegion | null;
  return region != null ? new TextureRegionDrawable(region) : Icon.none;
}

/** L187-198 setSpawnUnitType — recreate the unit for the type. */
function setSpawnUnitType(unitType: UnitType): void {
  if (spawnUnit == null) return;
  spawnUnit.setType(unitType);
  spawnUnit.health = unitType.health;
  spawnUnit.elevation = unitType.flying ? 1 : 0;
  rebuildTables();
}

/** Java Unit.set(x, y) (Posc) — the port's Unit keeps plain x/y fields. */
function setPos(unit: Unit, x: number, y: number): void {
  unit.x = x;
  unit.y = y;
}

/** L115-125 spawn(). */
function spawn(): void {
  if (spawnUnit == null) return;
  const tilesize = Vars.tilesize;
  for (let n = 0; n < unitCount; n++) {
    const unit = cloneUnit(spawnUnit);
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.random() * unitRandDst * tilesize;
    setPos(unit, unit.x + Math.cos(angle) * dist, unit.y + Math.sin(angle) * dist);
    unit.add();
  }
}

/** L127-134 runSafely. */
function runSafely(runnable: () => void): void {
  try {
    runnable();
  } catch (e) {
    Log.err('UnitFactoryDialog', e instanceof Error ? e.message : String(e));
    UI.showInfoFade(String(e instanceof Error ? e.message : e));
  }
}

/** L136-176 rebuild — the two-column layout. */
function rebuild(): void {
  if (dialog == null || spawnUnit == null) return;
  const scene = Core.scene;
  const portrait = scene != null && scene.getHeight() > scene.getWidth();

  const rightTable = new Table();
  rightTable.top();
  rightTable.defaults().growX();

  rightTable.add(infoTable).row();
  rightTable.add().height(8).row();
  rightTable.table(Styles.pane, (settings) => {
    settings.left();
    settings.defaults().fillX().padTop(8);
    settings.add(posTable).padTop(0).row();
    settings.add(countTable).row();
    settings.table((randDstTable) => {
      randDstTable.left();
      randDstTable.add(mdt('mdtx.factory.randDst'));
      randDstTable.field(autoFixed(unitRandDst, 3), (text) => {
        const v = parseFloat(text);
        if (Number.isFinite(v) && v > 0) unitRandDst = v;
      }).tooltip(mdt('mdtx.factory.randDstTip')).padLeft(4).maxTextLength(6).width(70);
      randDstTable.add(mdt('mdtx.factory.tiles'));
    }).row();
    settings.add(itemTable).row();
    settings.add(propertiesTable).row();
    settings.add(teamTable).row();
  }).row();
  rightTable.add().height(8).row();
  rightTable.add(effectTable).row();

  const cont = new Table();
  cont.top();
  if (portrait) {
    cont.add(selection).growX().row();
    cont.add(rightTable).padTop(8).growX().row();
  } else {
    cont.add(selection).width(420).growY();
    cont.add(rightTable).padLeft(8).growY().row();
  }
  dialog.cont.clearChildren();
  dialog.cont.add(cont).grow();
}

/** L178-185 rebuildTables. */
function rebuildTables(): void {
  if (spawnUnit == null) return;
  rebuildInfoTable(spawnUnit, infoTable);
  rebuildPropertiesTable(spawnUnit, propertiesTable);
  rebuildItemTable(spawnUnit, itemTable);
  rebuildTeamTable(spawnUnit, teamTable);
  rebuildEffectsTable(spawnUnit, effectTable);
}

/** L200-234 rebuildUnitSelection + L236-251 rebuildSelectTable. */
function rebuildUnitSelection(): void {
  selection.top();
  selection.clearChildren();

  // the single stack row (原版) — L207-230 subset
  selection.table((stackTable) => {
    stackTable.left();
    const btn = stackTable.button((b) => {
      b.image(contentUiIconRegion('block', 'duo')).scaling(Scaling.fit).size(48).pad(8);
      b.add(mdt('mdtx.factory.vanilla')).width(128);
    }, Styles.clearTogglei, () => { /* the one stack is always selected */ })
      .height(64).pad(8).get();
    btn.setChecked(true);
  }).fillX().row();

  // the unit-type grid — L236-251
  const unitSelect = new Table();
  let i = 0;
  const rows = 6;
  for (const unit of vanillaUnits()) {
    // Java L245 wraps `new TextureRegionDrawable(unit.uiIcon)`; the port's
    // drawableIcon() is the null→Icon.none stand-in for the guaranteed uiIcon.
    unitSelect.button(drawableIcon('unit', unit.name), Styles.clearTogglei, 32, () => runSafely(() => setSpawnUnitType(unit)))
      .margin(3).size(64).pad(4).tooltip(unit.localizedName)
      .checked(() => spawnUnit?.type === unit);
    if (++i % rows === 0) unitSelect.row();
  }
  selection.add(unitSelect).padLeft(8).padRight(8).grow().row();
}

/** L253-302 setupPosTable. */
function setupPosTable(): void {
  posTable.add(mdt('mdtx.factory.pos'));
  posTable.label(() => {
    if (spawnUnit == null) return '0,0';
    const tileX = Math.trunc(spawnUnit.x / Vars.tilesize);
    const tileY = Math.trunc(spawnUnit.y / Vars.tilesize);
    return `${tileX},${tileY}`;
  }).left().expandX().padLeft(4);

  posTable.defaults().size(48);
  // pick (采集坐标)
  posTable.button(Icon.pickSmall, Styles.clearNonei, () => {
    if (dialog == null) return;
    lookingLocation = true;
    dialog.hide();
    hitter(() => {
      const pos = mouseWorld();
      if (spawnUnit != null) setPos(spawnUnit, pos.x, pos.y);
      Time.run(30, () => { // 0.5s reaction time (L272-275)
        dialog?.show();
        lookingLocation = false;
      });
    });
    UI.announce(mdt('mdtx.factory.pickCoord'), 2);
  });

  // eye — camera to the spot, click to return
  posTable.button(Icon.eyeSmall, Styles.clearNonei, () => {
    if (dialog == null || spawnUnit == null) return;
    lookingLocation = true;
    dialog.hide();
    renderer.camera.position.set(spawnUnit.x, spawnUnit.y);
    (renderer.camera as unknown as { panning?: boolean }).panning = true;
    hitter(() => {
      dialog?.show();
      lookingLocation = false;
    });
    UI.announce(mdt('mdtx.factory.backClick'), 2);
  }).padLeft(4);

  // gamma — the player's position
  posTable.button(drawableIcon('unit', 'gamma'), Styles.clearNonei, 24, () => {
    const unit = Vars.player.unit as Unit | null;
    if (unit != null && spawnUnit != null) setPos(spawnUnit, unit.x, unit.y);
  }).padLeft(4);
}

/** L304-312 setupCountTable. */
function setupCountTable(): void {
  countTable.add(mdt('mdtx.factory.count'));
  const fieldCell = countTable.field(String(unitCount), (text) => {
    const v = parseInt(text, 10);
    if (Number.isFinite(v)) unitCount = Math.min(MAX_COUNT, v);
  });
  fieldCell.get().setMaxLength(4);
  fieldCell.left().expandX().width(80);
  countTable.button((b) => b.add('MAX'), Styles.clearNonei, () => { unitCount = MAX_COUNT; })
    .size(48).padLeft(4);
  countTable.slider(1, MAX_COUNT, 1, unitCount, (n) => { unitCount = Math.trunc(n); })
    .width(128).padLeft(4);
}

/** L314-347 rebuildInfoTable. */
function rebuildInfoTable(unit: Unit, table: Table): void {
  table.clearChildren();
  const type = unit.type;

  table.table(Styles.pane, (imageTable) => {
    imageTable.image(contentUiIconRegion('unit', type.name)).size(112).scaling(Scaling.fit);
  }).top();

  table.table(null, (rightTable) => {
    rightTable.table(Styles.pane, (labelTable) => {
      const name = type.name;
      const localizedName = type.localizedName;
      const text = localizedName + (name !== localizedName ? `(${name})` : '') + `[${type.id}]`;
      const label = labelTable.add(text).labelAlign(Align.left).left().expandX().get() as Label;

      labelTable.table(null, (buttons) => {
        buttons.button(Icon.copySmall, Styles.clearNonei, 16, () => {
          void navigator.clipboard?.writeText(label.getText());
          // Java L334: ui.announce(bundle.copiedSuccessfully(text), 3)
          UI.showInfoFade(mdt('mdtx.factory.copied', label.getText()), 3);
        }).size(28);
        buttons.button('i', () => showContentInfo(type)).size(28).padLeft(4);
      }).right();
    }).growX().row();

    rightTable.table(null, (describeTable) => {
      describeTable.background(Styles.pane);
      describeTable.label(() => type.description ?? '').labelAlign(Align.left).grow().wrap();
    }).grow().maxHeight(80).padTop(4);
  }).grow().padLeft(4);
}

/** L349-375 rebuildPropertiesTable. */
function rebuildPropertiesTable(unit: Unit, table: Table): void {
  table.clearChildren();
  table.defaults().expandX().left();

  table.table((t) => {
    const box = t.check(mdt('mdtx.factory.flying'), unit.elevation > 0, (a) => {
      unit.elevation = a ? 1 : 0;
    }).padBottom(5).padRight(10).get();
    box.tooltip(mdt('mdtx.factory.flyingTip'));
    box.setChecked(unit.elevation > 0);
  });

  table.row();

  table.table((healthTable) => {
    healthTable.add(mdt('mdtx.factory.health'));
    healthTable.field(autoFixed(unit.health, 1), (text) => {
      const v = parseFloat(text);
      if (Number.isFinite(v) && v > 0) unit.health = v;
    }).padLeft(4).width(90);
  });

  table.table((shieldTable) => {
    shieldTable.add(mdt('mdtx.factory.shield'));
    shieldTable.field(autoFixed(unit.shield, 1), (text) => {
      const v = parseFloat(text);
      if (Number.isFinite(v) && v >= 0) unit.shield = v;
    }).padLeft(4).width(90);
  });

  table.row();

  table.table((rotTable) => {
    rotTable.add(mdt('mdtx.factory.rotation'));
    rotTable.field(autoFixed(unit.rotation, 1), (text) => {
      const v = parseFloat(text);
      if (Number.isFinite(v)) unit.rotation = v;
    }).padLeft(4).width(90);
    rotTable.add('°');
  });
}

/** L377-398 rebuildItemTable. */
function rebuildItemTable(unit: Unit, table: Table): void {
  table.clearChildren();
  const itemCapacity = unit.type.itemCapacity;
  if (itemCapacity === 0) return;

  table.add(mdt('mdtx.factory.items'));
  table.button((b) => {
    // Java L384 `b.image(() -> unit.hasItem() ? unit.item().uiIcon :
    // Icon.noneSmall.getRegion())` — the port's Table.image() has no provider
    // overload, so a static image swaps its drawable on item change (the
    // shown-item cache skips the redundant invalidateHierarchy).
    const img = b.image(Icon.none).size(48).scaling(Scaling.fit).padLeft(8).get();
    let shown: Item | null = null;
    img.update(() => {
      const item = unit.item();
      if (item === shown) return;
      shown = item;
      img.setDrawable(item != null ? contentUiIconRegion('item', item.name) : Icon.noneSmall);
    });
  }, Styles.clearNonei, () => {
    const items = content.byType(ContentType.item) as Item[];
    contentSelectOnce(items, unit.item(), (item) => {
      unit.stack.item = item;
      if (unit.stack.amount === 0) unit.stack.amount = 1;
    });
  }).size(48).padLeft(8);

  const fieldCell = table.field(String(unit.stack.amount), (text) => {
    const v = parseInt(text, 10);
    if (Number.isFinite(v)) unit.stack.amount = Mathf.clamp(v, 0, itemCapacity);
  });
  fieldCell.padLeft(8).expandX().left().width(80);
  table.button((b) => b.add('MAX'), Styles.clearNonei, () => {
    unit.stack.amount = itemCapacity;
  }).size(48).padLeft(4);
  table.button(Icon.none, Styles.clearNonei, () => unit.clearItem()).size(48).padLeft(4);

  table.slider(0, itemCapacity, 1, unit.stack.amount, (n) => {
    unit.stack.amount = Math.trunc(n);
  }).width(128).padLeft(4);
}

/** L400-424 rebuildTeamTable. */
function rebuildTeamTable(unit: Unit, table: Table): void {
  table.clearChildren();
  table.add(mdt('mdtx.factory.team'));
  table.label(() => `[#${unit.team.color.toString()}]${unit.team.localized()}`)
    .minWidth(88).padLeft(8);

  const image = table.image().color(unit.team.color).size(48).left().expandX().get();
  const changeTeam = (team: Team): void => {
    unit.team = team;
    image.setColor(team.color);
  };

  for (const team of Team.baseTeams) {
    if (team == null) continue;
    table.button((b) => {
      b.image().grow().color(team.color);
    }, Styles.clearNonei, () => changeTeam(team)).size(36).pad(8);
  }

  table.add(mdt('mdtx.factory.teamId')).padLeft(4);
  const idCell = table.field(String(unit.team.id), (text) => {
    const id = parseInt(text, 10);
    if (!Number.isFinite(id)) return;
    const team = Team.all[Mathf.clamp(id, 0, Team.all.length - 1)];
    if (team != null) changeTeam(team);
  });
  idCell.width(72);
}

/** L426-536 rebuildEffectsTable (payload table dropped, see header). */
function rebuildEffectsTable(unit: Unit, table: Table): void {
  table.clearChildren();
  const unitStatus = unit.statuses;

  const settingTable = new Table();
  settingTable.background(Styles.pane);
  const effectInfo = new Table();

  const rebuildInfo = (): void => {
    const status = [1, 1, 1, 1, 1, 1, -1];
    for (const entry of unitStatus) {
      const effect = entry.effect!;
      if (effect.dynamic) {
        status[1] *= entry.healthMultiplier;
        status[2] *= entry.speedMultiplier;
        status[3] *= entry.reloadMultiplier;
        status[4] *= entry.buildSpeedMultiplier;
        status[5] *= entry.dragMultiplier;
        status[6] = entry.armorOverride;
      } else {
        status[1] *= effect.healthMultiplier;
        status[2] *= effect.speedMultiplier;
        status[3] *= effect.reloadMultiplier;
        status[4] *= effect.buildSpeedMultiplier;
        status[5] *= effect.dragMultiplier;
      }
    }

    effectInfo.clearChildren();
    effectInfo.defaults().pad(4);
    effectInfo.add(mdt('mdtx.factory.stat.health')).color(Color.red).expandX().left();
    effectInfo.add(fmtStat(status[1])).expandX().right();
    effectInfo.row();
    effectInfo.add(mdt('mdtx.factory.stat.hp')).padLeft(12).color(heal).expandX();
    effectInfo.add(fmtStat(status[1])).expandX().right();
    effectInfo.row();
    // 伤害 row: the effect's damageMultiplier only (header deviation)
    let damage = 1;
    for (const entry of unitStatus) damage *= entry.effect!.damageMultiplier;
    effectInfo.add(mdt('mdtx.factory.stat.damage')).color(Color.red).expandX().left();
    effectInfo.add(fmtStat(damage)).expandX().right();
    effectInfo.row();
    effectInfo.add(mdt('mdtx.factory.stat.speed')).color(Color.cyan).expandX().left();
    effectInfo.add(fmtStat(status[2])).expandX().right();
    effectInfo.row();
    if (status[6] >= 0) {
      effectInfo.add(mdt('mdtx.factory.stat.armor')).color(teal).expandX().left();
      effectInfo.add(fmtStat(status[6])).expandX().right();
      effectInfo.row();
    }
  };

  // the palette (L485-530)
  table.table(Styles.pane, (leftTable) => {
    leftTable.top();
    leftTable.defaults().fillY();
    leftTable.table((topTable) => {
      topTable.top();
      topTable.table((statusTable) => {
        statusTable.image(contentUiIconRegion('status', 'burning')).size(iconMed * 2)
          .scaling(Scaling.fit).expandX().left();
        statusTable.button(Icon.refresh, Styles.cleari, 48, () => {
          unitStatus.length = 0;
          rebuildInfo();
          rebuildEffectSettingTable(unitStatus, settingTable, rebuildInfo);
        }).size(64).pad(8);
      }).growX();
      topTable.row();
      topTable.add(effectInfo).fill().pad(8);
    });
    leftTable.row();
    leftTable.table((palette) => {
      for (const effect of content.byType(ContentType.status) as StatusEffect[]) {
        const cell = palette.button(drawableIcon('status', effect.name), Styles.cleari, 32, () => {
          const time = unitStatus.length === 0 ? 600 * 60 : unitStatus[unitStatus.length - 1]!.time;
          unitStatus.push(new StatusEntry().set(effect, time));
          rebuildInfo();
          rebuildEffectSettingTable(unitStatus, settingTable, rebuildInfo);
        }).size(48).pad(4).tooltip(effect.localizedName);
        if (effect.dynamic) {
          cell.disabled(() => unitStatus.some((e) => e.effect === effect));
        }
      }
    }).pad(8).fill().right();
  }).growY();

  table.add(settingTable).grow();
  rebuildInfo();
  rebuildEffectSettingTable(unitStatus, settingTable, rebuildInfo);
}

/** L538-632 rebuildEffectSettingTable — the per-status rows. */

/** Java `t.add(i("...")).style(Styles.outlineLabel)` — arc Cell.style (the
 * port's Cell lacks it, so set the built Label's style directly). */
function outlineLabel(t: Table, text: string): void {
  const cell = t.add(text);
  (cell.get() as Label).setStyle(Styles.outlineLabel);
}

function rebuildEffectSettingTable(unitStatus: StatusEntry[], table: Table, onChanged: () => void): void {
  table.clearChildren();
  table.top();
  table.defaults().growX();

  for (const entry of unitStatus) {
    const effect = entry.effect!;

    table.table(Styles.pane, (t) => {
      t.image(contentUiIconRegion('status', effect.name)).pad(4).size(40).scaling(Scaling.fit);
      t.add(effect.localizedName).ellipsis(true).width(64).padLeft(6);

      if (effect.permanent) {
        t.add(mdt('mdtx.factory.statusPermanent')).expandX();
      } else if (effect.reactive) {
        t.add(mdt('mdtx.factory.statusReactive')).expandX();
      } else {
        t.table((bottom) => {
          bottom.field(Number.isFinite(entry.time) ? String(entry.time / 60) : '∞', (text) => {
            const v = parseFloat(text.replace('∞', 'Infinity'));
            if (Number.isFinite(v) && v >= 0) entry.time = v * 60;
          }).width(100);
          bottom.add(mdt('mdtx.factory.seconds'));
          bottom.button((b) => b.add('∞'), Styles.clearNonei, () => {
            entry.time = Number.POSITIVE_INFINITY;
          }).size(32).padLeft(8).expandX().right();
        }).padTop(8).expandX().left();
      }

      t.button(Icon.copySmall, Styles.clearNonei, 32, () => {
        unitStatus.push(cloneStatus(entry));
        onChanged();
        rebuildEffectSettingTable(unitStatus, table, onChanged);
      }).size(32).disabled(() => effect.dynamic);

      t.button(Icon.cancelSmall, Styles.clearNonei, 32, () => {
        const idx = unitStatus.indexOf(entry);
        if (idx !== -1) unitStatus.splice(idx, 1);
        onChanged();
        rebuildEffectSettingTable(unitStatus, table, onChanged);
      }).size(32);
    }).padLeft(8).padRight(8).padTop(12);

    table.row();

    // the dynamic-status multiplier Card (L590-628; damageMultiplier field
    // is missing on the port's StatusEntry — see header)
    if (effect.dynamic) {
      table.table(Styles.grayPanel, (t) => {
        t.defaults().pad(4).padLeft(8).left();
        outlineLabel(t, mdt('mdtx.factory.stat.hp'));
        t.field(String(entry.healthMultiplier), (text) => {
          const v = parseFloat(text);
          if (Number.isFinite(v) && v > 0) entry.healthMultiplier = v;
        }).width(88);
        outlineLabel(t, mdt('mdtx.factory.stat.speed'));
        t.field(String(entry.speedMultiplier), (text) => {
          const v = parseFloat(text);
          if (Number.isFinite(v) && v > 0) entry.speedMultiplier = v;
        }).width(88);
        t.row();
        outlineLabel(t, mdt('mdtx.factory.stat.reload'));
        t.field(String(entry.reloadMultiplier), (text) => {
          const v = parseFloat(text);
          if (Number.isFinite(v) && v > 0) entry.reloadMultiplier = v;
        }).width(88);
        outlineLabel(t, mdt('mdtx.factory.stat.build'));
        t.field(String(entry.buildSpeedMultiplier), (text) => {
          const v = parseFloat(text);
          if (Number.isFinite(v) && v > 0) entry.buildSpeedMultiplier = v;
        }).width(88);
        t.row();
        outlineLabel(t, mdt('mdtx.factory.stat.drag'));
        t.field(String(entry.dragMultiplier), (text) => {
          const v = parseFloat(text);
          if (Number.isFinite(v) && v > 0) entry.dragMultiplier = v;
        }).width(88);
        outlineLabel(t, mdt('mdtx.factory.stat.armor'));
        t.field(String(entry.armorOverride), (text) => {
          const v = parseFloat(text);
          if (Number.isFinite(v)) entry.armorOverride = v;
        }).width(88);
      }).padLeft(8).padRight(8).fillX();
      table.row();
    }
  }
}

/** L770-790 cloneUnit. */
function cloneUnit(unit: Unit): Unit {
  const cloned = unit.type.create(unit.team);
  cloned.health = unit.health;
  cloned.shield = unit.shield;
  cloned.stack.item = unit.stack.item;
  cloned.stack.amount = unit.stack.amount;
  cloned.elevation = unit.elevation;
  cloned.rotation = unit.rotation;
  setPos(cloned, unit.x, unit.y);

  // statuses deep copy (L786-788)
  cloned.statuses.length = 0;
  for (const entry of unit.statuses) {
    cloned.statuses.push(cloneStatus(entry));
  }
  return cloned;
}

/** L792-799 resetUnit. */
function resetUnit(unit: Unit): void {
  unit.setType(unit.type);
  unit.elevation = unit.type.flying ? 1 : 0; // Java: Mathf.num(flying)
  unit.statuses.length = 0;
}

/** L801-815 cloneStatus (damageMultiplier field absent — header). */
function cloneStatus(entry: StatusEntry): StatusEntry {
  const cloned = new StatusEntry().set(entry.effect!, entry.time);
  if (entry.effect != null && entry.effect.dynamic) {
    cloned.healthMultiplier = entry.healthMultiplier;
    cloned.speedMultiplier = entry.speedMultiplier;
    cloned.reloadMultiplier = entry.reloadMultiplier;
    cloned.buildSpeedMultiplier = entry.buildSpeedMultiplier;
    cloned.dragMultiplier = entry.dragMultiplier;
    cloned.armorOverride = entry.armorOverride;
  }
  return cloned;
}

/** Strings.autoFixed. */
function autoFixed(v: number, maxDecimals: number): string {
  const s = v.toFixed(maxDecimals);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

/** FormatDefault.format — autoFixed(1). */
function fmtStat(v: number): string { return autoFixed(v, 1); }

// ---------------------------------------------------------------------------
// the lookingLocation draw hook — setup() L91-112
// ---------------------------------------------------------------------------

/** The spawn-marker + cursor-tile drawing while picking a position. */
function drawLookingLocation(): void {
  if (!lookingLocation || spawnUnit == null || !state.isGame) return;
  Draw.z(overlayZ);
  Draw.color(spawnUnit.team.color);
  Lines.circle(spawnUnit.x, spawnUnit.y, 10);
  const region = contentUiIconRegion('unit', spawnUnit.type.name);
  if (region != null) {
    Draw.rect(region, spawnUnit.x, spawnUnit.y, 10, 10, Time.time % 360);
  }
  Draw.reset();

  const mouse = mouseWorld();
  const tile = world.tile(Math.trunc(mouse.x / Vars.tilesize), Math.trunc(mouse.y / Vars.tilesize));
  if (tile != null) {
    // Drawf.dashRect(Pal.accent, tile box)
    Draw.z(overlayZ);
    Draw.color(Pal.accent);
    Lines.stroke(1);
    Lines.rect(tile.x * Vars.tilesize, tile.y * Vars.tilesize, Vars.tilesize, Vars.tilesize);
    Draw.reset();
    drawWorldText(`${tile.x},${tile.y}`, tile.x * Vars.tilesize, tile.y * Vars.tilesize - 4, 0.5, Pal.accent);
  }
}

// ---------------------------------------------------------------------------
// dialog wiring — AdvanceToolTable.kt L72 (Icon.waves → factoryDialog.show())
// ---------------------------------------------------------------------------

/** The one-time setup (lazy on first show — ctor L53-60). */
function setup(): void {
  if (dialog == null) return;
  dialog.addCloseButton();
  dialog.buttons.button(mdt('mdtx.factory.reset'), Icon.refresh, () => runSafely(() => {
    if (spawnUnit != null) resetUnit(spawnUnit);
    rebuildTables();
  }));
  dialog.buttons.button(mdt('mdtx.factory.spawn'), Icon.modeAttack, () => runSafely(spawn));

  dialog.cont.top();

  selection = new Table();
  infoTable = new Table();
  posTable = new Table();
  countTable = new Table();
  itemTable = new Table();
  propertiesTable = new Table();
  teamTable = new Table();
  effectTable = new Table();

  setupPosTable();
  setupCountTable();
  rebuildTables();
  rebuild();
  rebuildUnitSelection();
}

/**
 * Opens the 单位工厂 (AdvanceToolTable.kt L72's Icon.waves button). The
 * dialog is built lazily on the first show (upstream ctor L56-59).
 */
export function showUnitFactoryDialog(): void {
  if (dialog == null) {
    dialog = new BaseDialog(mdt('mdtx.factory.title'));
    dialog.isModal = false;
    const emanate = content.getByName<UnitType>(ContentType.unit, 'emanate')
      ?? (content.byType(ContentType.unit) as UnitType[])[0]!;
    spawnUnit = emanate.create(Team.sharded);
    const d = dialog;
    d.shown(() => {
      // hitter lifecycle: any re-show from another path also drops a stale
      // full-screen catcher (see removeHitter above)
      removeHitter();
      if (d.cont.children.length > 0) return;
      setup();
    });
    // hitter lifecycle (UIExt.java L97-129): the click-catcher removes itself
    // on its own click, but a hide() from any other path must drop it too,
    // or the toFront()-every-frame catcher keeps swallowing input forever.
    // hidden() fires synchronously at hide() start — before the pick/eye
    // flows install their hitter — so those intended flows are unaffected.
    d.hidden(removeHitter);
  }
  dialog.show();
}

// the Trigger.draw world pass (setup() L91-112) — ported as a
// renderer.drawOverlays callback like every other mdtx world drawing
let drawHookInstalled = false;

/** UnitFactoryDialog setup-time wiring (called from index.ts activate()). */
export function initUnitFactory(): void {
  if (drawHookInstalled) return;
  drawHookInstalled = true;
  renderer.drawOverlays.push(drawLookingLocation);
}

// (The old "keep unused imports referenced" placeholder line referenced
// classes the file never imported — removed; every real import is used.)
