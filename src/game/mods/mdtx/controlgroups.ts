/**
 * controlgroups.ts — port of MindustryX ControlGroupTable (the controlGroup
 * OverlayUI window: RTS-style unit control groups 1-10).
 *
 * Java source: TinyLake/MindustryX
 *   `src/mindustryX/features/ui/ControlGroupTable.java` (whole file):
 *   - L26-63 ctor: `Table(Styles.black3)`; WorldLoadEvent + SaveLoadEvent →
 *     updateControlGroup (reads `Vars.control.input.controlGroups` — the
 *     vanilla DesktopInput IntSeq[10], written by the num1..num0 +
 *     ctrl-create bindings); `Trigger.unitCommandChange` → every model
 *     updateSelected(control.input.selectedUnits); `HealthChangedEvent`
 *     (e.amount > 0, own team, unit in group) → model.hitUnit(type) — the
 *     per-type icon flash; per-frame `update` → model.update().
 *   - L65-82 updateControlGroup: create the 10 models once, bind each to the
 *     LIVE controlGroups slot (IntSeq by reference), rebuild.
 *   - L84-154 rebuild: top GridTable of the ten `1`..`10` record buttons
 *     (append the current selection to that group and remove it from every
 *     other group), a gray divider, then the bottom GridTable of per-group
 *     rows (minWidth 320): the group button (key number + the unit icon
 *     grid; click selects the group, ctrl-click also pans the camera to the
 *     group centroid) + per-row clear/append buttons (the mobile-only eye
 *     button is dropped).
 *   - L156-216 setupUnitsTable: one button per UnitType present in the group
 *     (`selected/amount` count label, checked while any of the type is
 *     selected, tooltip = type name, double-click removes the whole type);
 *     hit feedback flashes the icon white→hitColor→white (L196-204).
 *   - L218-231 setControlUnits/getCenter.
 *   - L233-372 ControlGroupModel: units set + per-type counters + the
 *     selected-per-type counters + a hit bitset, all derived from the
 *     vanilla controlGroups IntSeq (kept by reference — append/remove hit
 *     the vanilla group too).
 *
 * Deviations (documented):
 *   - HealthChangedEvent is a MindustryX-only event (patch 0065); the port
 *     has no such event, so the hit feedback is derived the same way
 *     damagepopup.ts derives it: a per-frame health poll of the group's
 *     units inside model.update() marks types whose health decreased.
 *   - `unit.isCommandable()` (Java) maps to ai/index.ts isUnitCommandable —
 *     the same helper the port's own control-group recall uses
 *     (inputhandler W18-A6 L1068).
 *   - The `Vars.mobile` eyeSmall camera button row (L136-139) is dropped
 *     (the port's controlGroups are desktop-keyboard bindings; the
 *     ctrl-click camera pan L126-129 is kept).
 *   - Upstream flashes the icon with arc Actions (color 0.1s + color 0.3s);
 *     the port tracks a flash timer per type and sets the Image color in
 *     the element's update — same visual result.
 *   - Unit lookup by id: Groups.unit has no getByID — O(n) find, same as
 *     the port's own control-group recall code (inputhandler L1067/1076).
 */
import { Table } from '@/game/arc/scene/table';
import { Align, ClickListener, InputEvent } from '@/game/arc/scene/element';
import { Image, Label, LabelStyle, Scaling } from '@/game/arc/scene/widgets';
import { Color } from '@/game/arc/graphics/color';
import { Time } from '@/game/arc/util/time';
import { Core } from '@/game/core';
import { Events, Trigger, WorldLoadEvent, SaveLoadEvent } from '@/game/mindustry/core/events';
import { Groups } from '@/game/mindustry/entities/groups';
import { isUnitCommandable } from '@/game/mindustry/ai/index';
import { control } from '@/game/mindustry/input/inputhandler';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { content, ContentType } from '@/game/mindustry/core/content';
import { contentUiIconRegion } from '@/game/mindustry/ui/hud';
import { Icon } from '@/game/mindustry/ui/icons';
import { Styles, Pal } from '@/game/mindustry/ui/styles';
import type { Unit } from '@/game/mindustry/entities/unit';
import type { UnitType } from '@/game/mindustry/content/units';
import { GridTable, PreferAnyWidth } from './overlayui';

/** Vars.java L139 (Scl.scl() is 1 on web). */
const iconLarge = 8 * 5;
const iconMed = 8 * 4;

/** Mindustry Pal.remove ("e64545") — not in the port's Pal subset. */
const palRemove = new Color().setHex('#e64545');

/** ControlGroupTable.java L27 — white lerped 50% toward Pal.remove. */
const hitColor = Color.white.cpy().lerp(palRemove, 0.5);

/** The inputhandler fields the window drives (control.input impl). */
interface InputLike {
  controlGroups: (number[] | null)[];
  selectedUnits: Unit[];
  panning: boolean;
}

function input(): InputLike {
  return control.input as unknown as InputLike;
}

// ---------------------------------------------------------------------------
// ControlGroupModel — ControlGroupTable.java L233-372
// ---------------------------------------------------------------------------

/** One control group: live view of a vanilla controlGroups IntSeq. */
class ControlGroupModel {
  readonly units = new Set<Unit>();
  private readonly counter = new Map<UnitType, number>();
  private readonly selectCounter = new Map<UnitType, number>();
  /** flash timers per type (seconds remaining) — replaces arc Actions. */
  readonly flashes = new Map<UnitType, number>();
  /** the vanilla group (unit ids) — kept BY REFERENCE like upstream. */
  private groupID: number[] = [];
  /** health cache for the hit-feedback poll (see header deviation). */
  private readonly healthCache = new Map<Unit, number>();
  private lastGroupSize = -1;
  private dirty = false;

  clear(): void {
    this.units.clear();
    this.counter.clear();
    this.selectCounter.clear();
    this.flashes.clear();
    this.healthCache.clear();
    this.groupID.length = 0;
    this.dirty = false;
  }

  changed(): boolean { return this.dirty; }

  consumeChanged(): void { this.dirty = false; }

  isEmpty(): boolean { return this.units.size === 0; }

  /** L275-289 setUnits — bind the LIVE vanilla group and refresh. */
  setUnits(groupID: number[]): void {
    this.groupID = groupID;
    this.units.clear();
    this.counter.clear();
    this.healthCache.clear();
    this.lastGroupSize = groupID.length;
    this.dirty = true;
    for (const id of groupID) {
      const unit = Groups.unit.all.find((u) => u.id === id);
      if (unit != null && !this.units.has(unit)) {
        this.units.add(unit);
        this.counter.set(unit.type, (this.counter.get(unit.type) ?? 0) + 1);
        this.healthCache.set(unit, unit.health);
      }
    }
  }

  /** L291-297 appendUnit — also writes the vanilla group. */
  appendUnit(unit: Unit): void {
    if (!this.units.has(unit)) {
      this.units.add(unit);
      this.groupID.push(unit.id);
      this.counter.set(unit.type, (this.counter.get(unit.type) ?? 0) + 1);
      this.healthCache.set(unit, unit.health);
      this.dirty = true;
    }
  }

  /** L299-305 removeUnit. */
  removeUnit(unit: Unit): void {
    if (this.units.delete(unit)) {
      const idx = this.groupID.indexOf(unit.id);
      if (idx !== -1) this.groupID.splice(idx, 1);
      this.counter.set(unit.type, (this.counter.get(unit.type) ?? 1) - 1);
      this.healthCache.delete(unit);
      this.dirty = true;
    }
  }

  /** L307-319 removeType — every unit of the type. */
  removeType(type: UnitType): void {
    for (const unit of [...this.units]) {
      if (unit.type === type) this.removeUnit(unit);
    }
    this.counter.set(type, 0);
  }

  count(type: UnitType): number { return this.counter.get(type) ?? 0; }

  countSelect(type: UnitType): number { return this.selectCounter.get(type) ?? 0; }

  /** L334-337 hitUnit — start the icon flash (0.4s = 0.1 hit + 0.3 back). */
  hitUnit(type: UnitType): void { this.flashes.set(type, 0.4); }

  consumeHit(type: UnitType): void { this.flashes.delete(type); }

  /** L344-362 update — group resize + invalid-unit sweep + health poll. */
  update(): void {
    if (this.lastGroupSize !== this.groupID.length) {
      this.setUnits(this.groupID);
      return;
    }
    for (const unit of [...this.units]) {
      if (!(isUnitCommandable(unit) && unit.isValid())) {
        this.removeUnit(unit);
        continue;
      }
      // HealthChangedEvent poll (header deviation): damage taken → flash
      const last = this.healthCache.get(unit);
      if (last !== undefined && unit.health < last) this.hitUnit(unit.type);
      this.healthCache.set(unit, unit.health);
    }
    // advance the flash timers (L201: 0.1s at hitColor, then 0.3s back)
    for (const [type, t] of [...this.flashes]) {
      const next = t - Time.delta / 60;
      if (next <= 0) this.flashes.delete(type);
      else this.flashes.set(type, next);
    }
  }

  /** L364-371 updateSelected — per-type selected counters. */
  updateSelected(selected: Unit[]): void {
    this.selectCounter.clear();
    for (const unit of selected) {
      if (this.units.has(unit)) {
        this.selectCounter.set(unit.type, (this.selectCounter.get(unit.type) ?? 0) + 1);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// ControlGroupTable — ControlGroupTable.java L26-231
// ---------------------------------------------------------------------------

let models: ControlGroupModel[] | null = null;
let rootTable: Table | null = null;

/** L218-221 setControlUnits — replace the selection + fire the trigger. */
function setControlUnits(units: Unit[]): void {
  const sel = input().selectedUnits;
  sel.length = 0;
  sel.push(...units);
  Events.fireTrigger(Trigger.unitCommandChange);
}

/** L223-231 getCenter — the group centroid (0,0 when empty). */
function getCenter(model: ControlGroupModel): { x: number; y: number } {
  let x = 0, y = 0;
  const size = model.units.size;
  if (size === 0) return { x, y };
  for (const unit of model.units) { x += unit.x / size; y += unit.y / size; }
  return { x, y };
}

/** L65-82 updateControlGroup. */
function updateControlGroup(): void {
  const controlGroups = input().controlGroups;
  if (models === null) {
    models = [];
    for (let i = 0; i < controlGroups.length; i++) models.push(new ControlGroupModel());
  }
  for (let i = 0; i < controlGroups.length; i++) {
    // "initialize is a must" (L76-78)
    if (controlGroups[i] == null) controlGroups[i] = [];
    models[i]!.setUnits(controlGroups[i]!);
  }
  rebuild();
}

/** L84-154 rebuild. */
function rebuild(): void {
  if (rootTable === null || models === null) return;
  const table = rootTable;
  table.clearChildren();
  table.top();
  table.margin(8);

  const top = table.add(new GridTable()).growX().get();
  table.row();
  table.image().color(Pal.gray).growX().padBottom(4);
  table.row();
  const bottom = table.add(new GridTable()).growX().get();

  bottom.left();
  top.left();
  top.defaults().size(iconLarge);
  bottom.defaults().minWidth(320).growX();

  let keyIndex = 1;
  for (const model of models) {
    const finalI = keyIndex++;

    // L105-113 — the record button: append the current selection to this
    // group and remove it from every other group ("not append")
    top.button(String(finalI), Styles.cleart, () => {
      for (const unit of [...input().selectedUnits]) {
        model.appendUnit(unit);
        for (const other of models!) {
          if (other !== model) other.removeUnit(unit);
        }
      }
    }).get().getLabel().setStyle(Styles.outlineLabel as LabelStyle);

    // L116-130 — the group row: key number + the unit icon grid
    const modelTable = bottom.table().grow().get();
    modelTable.setVisible(() => !model.isEmpty());

    modelTable.button((b) => {
      const keyCell = b.add(String(finalI)).labelAlign(Align.center).width(32);
      (keyCell.get() as Label).setStyle(Styles.outlineLabel as LabelStyle);
      const unitTable = b.add(new GridTable()).padLeft(8).padRight(16).growX().get();
      setupUnitsTable(unitTable, model);
    }, Styles.clearNonei, () => {
      setControlUnits([...model.units]);
      // L126-129: ctrl-click pans the camera to the group centroid
      if (Core.input != null && Core.input.ctrl()) {
        input().panning = true;
        const c = getCenter(model);
        renderer.camera.position.set(c.x, c.y);
      }
    }).padTop(finalI !== 1 ? 4 : 0).grow();

    // L132-149 — the row buttons: clear + append (mobile eye dropped)
    modelTable.table((buttons) => {
      buttons.right();
      buttons.defaults().growY().padLeft(8);
      buttons.button(Icon.cancelSmall, Styles.clearNonei, () => model.clear()).size(iconMed);
      buttons.button(Icon.addSmall, Styles.clearNonei, () => {
        for (const unit of [...input().selectedUnits]) model.appendUnit(unit);
      }).size(iconMed);
    });
  }

  table.row();
  table.add(new PreferAnyWidth()).fillX();
}

/** L156-216 setupUnitsTable — the per-type icon cells of one group. */
function setupUnitsTable(table: Table, model: ControlGroupModel): void {
  table.left();
  table.defaults().minSize(iconMed).padLeft(8);

  for (const type of content.byType(ContentType.unit) as UnitType[]) {
    if (type.internal) continue;
    const amount = model.count(type);
    if (amount === 0) continue;

    const region = contentUiIconRegion('unit', type.name);
    const image = new Image(region);
    // L166-175 — the icon cell with the selected/amount counter (the
    // upstream fill-overlay counter becomes a right-bottom cell of the row)
    table.button((unitTable) => {
      unitTable.add(image).scaling(Scaling.fit).size(iconMed);
      unitTable.label(() => `${model.countSelect(type)}/${amount}`)
        .expandX().right().bottom().fontScale(0.75);
    }, Styles.clearNoneTogglei, () => { /* handled by the ClickListener */ })
      .checked(() => model.countSelect(type) > 0)
      .tooltip(type.localizedName).get()
      // L177-194 — single click selects the type's units, double-click removes
      .addListener(new (class extends ClickListener {
        clicked(_event: InputEvent, _x: number, _y: number): void {
          if (this.getTapCount() >= 2) {
            model.removeType(type);
          } else {
            setControlUnits([...model.units].filter((u) => u.type === type));
          }
        }
      })());

    // L196-204 hit feedback: flash the icon while the type was just hit
    image.setColor(Color.white);
    image.update(() => {
      const t = model.flashes.get(type);
      if (t !== undefined) {
        image.setColor(t > 0.3 ? hitColor : Color.white);
        model.consumeHit(type);
      } else {
        image.setColor(Color.white);
      }
    });
  }

  // L207-215 — rebuild when the model changed
  table.update(() => {
    if (model.changed()) {
      model.consumeChanged();
      model.updateSelected(input().selectedUnits);
      table.clearChildren();
      setupUnitsTable(table, model);
    }
  });
}

// ---------------------------------------------------------------------------
// window wiring — UIExtKt.kt L51-55 registerWindow("controlGroup", ...)
// ---------------------------------------------------------------------------

/**
 * Builds the controlGroup window content (ControlGroupTable ctor). The
 * window chrome/persistence is the OverlayUI system's.
 */
export function buildControlGroupTable(): Table {
  const table = new Table(Styles.black3);

  Events.on(WorldLoadEvent, () => updateControlGroup());
  Events.on(SaveLoadEvent, () => updateControlGroup());
  Events.run(Trigger.unitCommandChange, () => {
    if (models !== null) {
      for (const model of models) model.updateSelected(input().selectedUnits);
    }
  });

  table.update(() => {
    if (models !== null) {
      for (const model of models) model.update();
    }
  });

  rootTable = table;
  updateControlGroup();
  return table;
}
