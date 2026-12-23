/**
 * commandmode.ts — W17-A7 (R9-17): the command-mode UI fragment.
 *
 * 1:1 port of the commandTable block of
 *   mindustry/ui/fragments/PlacementFragment.java L443-673
 * ("commandTable: commanded units") plus the unit/stance helpers it needs:
 *
 *   - InputHandler.setUnitCommand / setUnitStance (@Remote bodies,
 *     InputHandler.java L410-442 / L444-466) — the Call.* targets of the
 *     command/stance buttons,
 *   - UnitType.getUnitStances (UnitType.java L648-674) + the stance default
 *     fill (UnitType.java init L1107-1119) — the port's content/units.ts
 *     never populates UnitType.stances (L1741 "TODO RTS-AI wave"), so the
 *     defaults are computed here, cached per type,
 *   - UnitType.allowCommand / allowStance (UnitType.java L683-685 / L676-681),
 *   - StatValues.stack(UnlockableContent, amount) (StatValues.java L260-262 →
 *     private stack L230-250) for the selected-unit stack list.
 *
 * The hud.ts PlacementFragment swaps blockCatTable ↔ commandTable inside a
 * mainStack on commandMode toggles (PlacementFragment.java L442-460, the
 * hook is marked `// W17-A7` there).
 *
 * PORT NOTES / DEVIATIONS:
 *  - Java attaches CommandAI to every player-commandable unit at spawn
 *    (UnitType.controller prov). The port installs it lazily on the first
 *    order (ai/index.ts getOrAssignCommandAI), so a never-commanded own unit
 *    is shown with its IMPLICIT default command here (CommandAI.init
 *    semantics) instead of reading a controller it does not have; units with
 *    an installed NON-CommandAI controller (evoke/poly-style all-team provs)
 *    contribute no stances, exactly like Java's `instanceof CommandAI` gates.
 *  - `indexer.getAllPresentOres()/hasOre/hasWallOre` (BlockIndexer.java
 *    L130-141/L293-300) are a per-world-load tile scan cached here (Java
 *    updates presence on tile events; ores are static in practice).
 *  - content/units.ts stores UnitCommand STATIC FIELD NAMES as
 *    defaultCommand ('mineCommand'/'rebuildCommand'/'repairCommand', see
 *    units.ts L3243/L3264/L3320) instead of the command NAME strings
 *    ('mine'/'rebuild'/'repair', UnitCommand.java loadAll L74-117). They are
 *    normalized here; cross-task request filed to fix the data at the source.
 *  - `unit.lastCommanded = player.coloredName()` has no port field — skipped.
 *  - The stance/command KEYBIND tap loops (PlacementFragment L651-666) are
 *    ported with vanilla defaults: every unitStance and unitCommand binding
 *    is KeyCode.unset (Binding.java L48-66), so they never fire in vanilla.
 */
import { Core } from '@/game/core';
import { Table, Stack } from '@/game/arc/scene/table';
import { Label, Image } from '@/game/arc/scene/widgets';
import type { TextButtonStyle, ImageButtonStyle } from '@/game/arc/scene/widgets';
import { ClickListener, InputListener } from '@/game/arc/scene/element';
import type { Element, InputEvent } from '@/game/arc/scene/element';
import type { Drawable } from '@/game/arc/scene/drawable';
import { Color } from '@/game/arc/graphics/color';
import { Align } from '@/game/arc/graphics/font';
import { KeyCode } from '@/game/arc/input/input';
import { SystemCursor, cursor as setCursor, restoreCursor } from '@/game/arc/graphics/cursor';
import { Scl } from '@/game/arc/util/math';
import { content, ContentType } from '@/game/mindustry/core/content';
import { Vars, mdtxEnabled, appSettings } from '@/game/mindustry/core/vars';
import { Events, Trigger, WorldLoadEvent } from '@/game/mindustry/core/events';
import { world } from '@/game/mindustry/world/world';
import type { Item } from '@/game/mindustry/type/types';
import type { Unit } from '@/game/mindustry/entities/unit';
import type { UnitType } from '@/game/mindustry/content/units';
import type { Building } from '@/game/mindustry/world/building';
// RUNTIME-ONLY reads (control.input.selectedUnits / commandMode): this module
// sits in the documented hud ↔ inputhandler cycle (hud imports commandmode;
// inputhandler imports hud) and never dereferences these at module init.
import { control } from '@/game/mindustry/input/inputhandler';
import {
  CommandAI, UnitCommands, UnitStances, unitCommandByName, typeCommands,
  itemStance, allItemStances, stanceCompatible, getUnitAI, getOrAssignCommandAI,
  isUnitCommandable,
} from '@/game/mindustry/ai';
import type { UnitCommandDef, UnitStanceDef } from '@/game/mindustry/ai';
import { Icon, Iconc } from '@/game/mindustry/ui/icons';
import { Styles, Pal } from '@/game/mindustry/ui/styles';
import { contentIcon } from '@/game/mindustry/ui/dialogs-info';
import { formatAmount } from '@/game/mindustry/ui/format';
// W27-C4 (MindustryX patch 0058): itemSelectionWidth → the command/stance
// button row break; W27-C3: extendedCommandTable → the RTS sub-select rows
// (data-only mdtx pref module, no side effects).
import { itemSelectionWidthPref, extendedCommandTablePref } from '@/game/mods/mdtx/settings';
import { mdt } from '@/game/mods/mdtx/mdtx-bundle';
// W27-C3: UnitTypes.flare/crawler/retusa icons for the flying/ground/naval
// sub-select buttons (vanilla v160.8 carries no unit emoji — documented
// deviation from the upstream emoji() labels).
import { UnitTypes } from '@/game/mindustry/content/units';
// W27-C3: Blocks.additiveReconstructor — the mobile select-all-buildings
// button's icon (content module, no UI deps).
import { Blocks } from '@/game/mindustry/content/blocks';
// W27-C3: UI.announce for mdtx.rts.selected/removed (UIExt.announce upstream).
// RUNTIME-ONLY use inside click callbacks: this closes the documented
// ui→hud→commandmode→ui cycle (same deferred-usage pattern as the control
// import above — UI is a TDZ const, never dereferenced at module init).
import { UI } from '@/game/mindustry/ui/ui';

// ---------------------------------------------------------------------------
// bundle helpers (PlacementFragment uses Core.bundle.get/format directly)
// ---------------------------------------------------------------------------

function bundleGet(key: string): string {
  const b = Core.bundle;
  return b != null && b.has(key) ? b.get(key) : key;
}

function bundleFormat(key: string, args: (string | number)[]): string {
  const b = Core.bundle;
  return b != null && b.has(key) ? b.get(key, args) : key;
}

/** Java UnitCommand.localized (UnitCommand.java L65-67). */
function commandLocalized(command: UnitCommandDef): string {
  return bundleGet(`command.${command.name}`);
}

/** Java UnitStance.localized (UnitStance.java L70-72) + ItemUnitStance
 *  override (ItemUnitStance.java L37-40: format "stance.mine", item name). */
function stanceLocalized(stance: UnitStanceDef): string {
  if (stance.name.startsWith('item-')) {
    const item = content.getByName<Item>(ContentType.item, stance.name.slice(5));
    if (item != null) return bundleFormat('stance.mine', [item.localizedName]);
  }
  return bundleGet(`stance.${stance.name}`);
}

/** Java UnitStance.getIcon / ItemUnitStance.getIcon (item uiIcon) —
 *  Icon.icons.get(icon, Icon.cancel) fallback (UnitStance.java L73-75). */
function stanceIcon(stance: UnitStanceDef): Drawable {
  if (stance.name.startsWith('item-')) {
    const item = content.getByName<Item>(ContentType.item, stance.name.slice(5));
    const icon = item != null ? contentIcon(item) : null;
    if (icon != null) return icon;
  }
  return Icon.icons.get(stance.icon) ?? Icon.cancel;
}

// ---------------------------------------------------------------------------
// UnitType command/stance queries (UnitType.java)
// ---------------------------------------------------------------------------

/** Whether the unit is processor-controlled (LogicAI) — Java's `controller
 *  instanceof CommandAI` gates treat it as NOT commandable (and installing a
 *  CommandAI would clear the logic controller object — never do that). */
function isLogicControlled(unit: Unit): boolean {
  const ctrl = unit.controller();
  return (ctrl as { isLogicAI?: boolean } | null)?.isLogicAI === true;
}

/**
 * Java UnitType.allowCommand (UnitType.java L683-685):
 * `commands.contains(command)` — the port's UnitType.commands is never
 * populated, so the computed default list (typeCommands) is the same set.
 */
export function allowCommand(unit: Unit, command: UnitCommandDef): boolean {
  return typeCommands(unit.type).includes(command.name);
}

/** Java UnitType.defaultCommand resolution + CommandAI.init (L99-104):
 *  defaultCommand ?? commands.first() ?? move — normalizing the legacy
 *  '<name>Command' field-name spellings stored by content/units.ts. */
export function defaultCommandFor(type: UnitType): UnitCommandDef {
  const raw = type.defaultCommand;
  if (raw != null) {
    const byName = unitCommandByName(raw) ?? unitCommandByName(raw.replace(/Command$/, ''));
    if (byName != null) return byName;
  }
  const commands = typeCommands(type);
  return commands.length > 0 ? (unitCommandByName(commands[0]!) ?? UnitCommands.move) : UnitCommands.move;
}

/** Java UnitType stances default fill (UnitType.java init L1107-1119):
 *  canAttack → stop, holdFire, pursueTarget, patrol (+ram grounded, +boost
 *  canBoost); else stop, patrol. Cached per type (the port's UnitType.stances
 *  is never populated — content/units.ts L1741 TODO). */
const typeStancesCache = new WeakMap<UnitType, UnitStanceDef[]>();

function typeStances(type: UnitType): UnitStanceDef[] {
  const cached = typeStancesCache.get(type);
  if (cached !== undefined) return cached;
  let stances: UnitStanceDef[];
  if (type.stances.length > 0) {
    stances = type.stances
      .map((n) => allStances().find((s) => s.name === n))
      .filter((s): s is UnitStanceDef => s != null);
  } else if (type.canAttack) {
    stances = [UnitStances.stop, UnitStances.holdFire, UnitStances.pursueTarget, UnitStances.patrol];
    if (!type.flying) stances.push(UnitStances.ram);
    if (type.canBoost) stances.push(UnitStances.boost);
  } else {
    stances = [UnitStances.stop, UnitStances.patrol];
  }
  typeStancesCache.set(type, stances);
  return stances;
}

/** Every registered stance: the vanilla set + all item stances (Java
 *  content.unitStances() — UnitStance.loadAll registers the items too). */
function allStances(): UnitStanceDef[] {
  return [...Object.values(UnitStances), ...allItemStances()];
}

// -- ore presence (BlockIndexer.java L130-141/L293-300) -----------------------

let orePresenceCache: { all: Item[]; floor: Set<Item>; wall: Set<Item> } | null = null;

/** One full-map scan of distinct ore drops (floor/overlay + wall ores),
 *  cached per world load. */
function orePresence(): { all: Item[]; floor: Set<Item>; wall: Set<Item> } {
  if (orePresenceCache !== null) return orePresenceCache;
  const floor = new Set<Item>();
  const wall = new Set<Item>();
  for (let ty = 0; ty < world.height(); ty++) {
    for (let tx = 0; tx < world.width(); tx++) {
      const tile = world.tile(tx, ty);
      if (tile === null) continue;
      const drop = tile.drop();
      if (drop !== null) floor.add(drop);
      const wallDrop = tile.wallDrop();
      if (wallDrop !== null) wall.add(wallDrop);
    }
  }
  const all = [...floor];
  for (const w of wall) if (!floor.has(w)) all.push(w);
  orePresenceCache = { all, floor, wall };
  return orePresenceCache;
}

Events.on(WorldLoadEvent, () => { orePresenceCache = null; });

/**
 * Java UnitType.getUnitStances (UnitType.java L648-674): the stances available
 * to a unit given its CURRENT command — the mine command yields mineAuto +
 * per-present-ore item stances; otherwise the type stances filtered by
 * isCompatible(current), plus the command's extraStances (repair/assist/
 * rebuild add holdPosition, UnitStance.loadAll L106-109). APPENDS to out.
 *
 * Port: Java bails when the controller is not a CommandAI (L650) — an
 * installed NON-CommandAI controller (evoke/poly-style all-team provs) bails
 * too; a never-commanded unit (no installed controller) continues with its
 * implicit default command, matching Java's spawn-installed CommandAI.
 */
export function getUnitStances(unit: Unit, out: UnitStanceDef[]): void {
  const ai = getUnitAI(unit);
  if (ai != null && !(ai instanceof CommandAI)) return; // Java L650
  if (ai == null && isLogicControlled(unit)) return;    // Java L650 (LogicAI)

  const current = ai instanceof CommandAI ? ai.currentCommand() : defaultCommandFor(unit.type);

  if (current === UnitCommands.mine) {
    // return mining stances based on present items (L654-665)
    out.push(UnitStances.mineAuto);
    const { all, floor, wall } = orePresence();
    for (const item of all) {
      if (unit.canMine(item)
        && ((unit.type.mineFloor && floor.has(item)) || (unit.type.mineWalls && wall.has(item)))) {
        out.push(itemStance(item));
      }
    }
  } else {
    for (const stance of typeStances(unit.type)) {
      if (stanceCompatible(stance, current)) out.push(stance);
    }
  }

  // L668: there might be duplicates, but that shouldn't cause issues
  // UnitStance.loadAll L106-109: repair/assist/rebuild → holdPosition.
  if (current === UnitCommands.repair || current === UnitCommands.assist || current === UnitCommands.rebuild) {
    out.push(UnitStances.holdPosition);
  }
}

/** Java UnitType.allowStance (UnitType.java L676-681): stop always; a stance
 *  is allowed when getUnitStances currently lists it. */
export function allowStance(unit: Unit, stance: UnitStanceDef): boolean {
  if (stance === UnitStances.stop) return true;
  const tmp: UnitStanceDef[] = [];
  getUnitStances(unit, tmp);
  return tmp.includes(stance);
}

// ---------------------------------------------------------------------------
// Call.setUnitCommand / Call.setUnitStance (InputHandler.java L410-466)
// ---------------------------------------------------------------------------

/**
 * Java InputHandler.setUnitCommand (L410-442, the @Remote body): per unit —
 * allowCommand gate, resetTarget handling, command assignment, and the stance
 * revalidation pass (disable stances the unit's new command no longer
 * supports). The UI pre-filters to allowCommand units (mapInt predicate,
 * PlacementFragment L560/L591), exactly like the ids sent over the wire.
 */
export function setUnitCommand(units: readonly Unit[], command: UnitCommandDef): void {
  for (const unit of units) {
    // Java L422: getByID(id) + team + `unit.controller() instanceof
    // CommandAI` + type.allowCommand — W18-A6: the controller gate is
    // ai/index.ts isUnitCommandable (no controller installed = commandable
    // under the lazy install; an installed non-CommandAI controller —
    // evoke/manifold provs, LogicAI — is not). A unit whose type does not
    // allow the command is skipped BEFORE installing.
    if (unit.player != null || !unit.isValid() || unit.team !== Vars.player.team) continue;
    if (!isUnitCommandable(unit)) continue;
    if (!allowCommand(unit, command)) continue;
    const ai = getOrAssignCommandAI(unit);
    if (ai == null) continue;
    unit.controller = 'ai'; // port-only: tick the ai/ registry controller

    // Java L429-433
    const reset = command.resetTarget || ai.currentCommand().resetTarget;
    ai.commandWith(command);
    if (reset) {
      ai.targetPos = null;
      ai.attackTarget = null;
    }
    // unit.lastCommanded — no port field.

    // Java L436-443: make sure its current stance is valid with its current
    // command — disable stances the unit does not support anymore.
    const stancesOut: UnitStanceDef[] = [];
    getUnitStances(unit, stancesOut);
    for (const stance of allStances()) {
      if (ai.hasStance(stance) && !stancesOut.includes(stance)) {
        ai.disableStance(stance);
      }
    }
  }
}

/**
 * Java InputHandler.setUnitStance (L444-466, the @Remote body): stop cancels
 * orders (clearCommands); other stances apply through allowStance with the
 * `!toggle || enable` gate.
 */
export function setUnitStance(units: readonly Unit[], stance: UnitStanceDef, enable: boolean): void {
  for (const unit of units) {
    // Java L456: team + `unit.controller() instanceof CommandAI` — W18-A6:
    // isUnitCommandable (see setUnitCommand above).
    if (unit.player != null || !unit.isValid() || unit.team !== Vars.player.team) continue;
    if (!isUnitCommandable(unit)) continue;
    const ai = getOrAssignCommandAI(unit);
    if (ai == null) continue;
    unit.controller = 'ai'; // port-only: tick the ai/ registry controller

    if (stance === UnitStances.stop) {
      // not a real stance, just cancels orders (Java L459-461)
      ai.clearCommands();
    } else if (allowStance(unit, stance)) {
      // Java L462-464: if toggle is not allowed, the stance is always set
      // to true when pressed.
      ai.setStanceEnabled(stance, !stance.toggle || enable);
    }
    // unit.lastCommanded — no port field.
  }
}

// ---------------------------------------------------------------------------
// StatValues.stack (StatValues.java L230-250 + L260-262)
// ---------------------------------------------------------------------------

/** A unit stack: 32px 'fit' icon + left-bottom 'stack amount' outline label
 *  (Java StatValues.stack(UnlockableContent, int) — same layout as the port's
 *  payloadStackElement in dialogs-info.ts, which is not exported). */
function unitStackElement(type: UnitType, amount: number): { stack: Stack; icon: Image; label: Label } {
  const stackEl = new Stack();
  const iconTable = new Table();
  iconTable.left();
  const icon = new Image(contentIcon(type), 'fit');
  iconTable.add(icon).size(32);
  stackEl.add(iconTable);
  let label: Label | null = null;
  if (amount !== 0) {
    const overlay = new Table();
    overlay.left().bottom();
    label = new Label(amount >= 1000 ? formatAmount(amount) : `${amount}`);
    label.name = 'stack amount';
    label.setStyle(Styles.outlineLabel);
    overlay.add(label);
    overlay.pack();
    stackEl.add(overlay);
  }
  return { stack: stackEl, icon, label: label! };
}

// ---------------------------------------------------------------------------
// The commandTable fragment (PlacementFragment.java L443-673)
// ---------------------------------------------------------------------------

/**
 * MDTX patch 0058 L2175-2194 `arcSelectUnits` (W27-C3, extendedCommandTable):
 * a 40px sub-select button — LEFT click keeps only the units matching `cons`
 * in the RTS selection (`Seq.select`), RIGHT click removes them
 * (`removeAll`); both fire Trigger.unitCommandChange and announce
 * mdtx.rts.selected / mdtx.rts.removed (UIExt.announce → UI.announce,
 * duration 3).
 *
 * Upstream labels are font glyphs `[green]\uE813` / `[red]\uE80F` /
 * `\uE86E` / `\uE86B` — the port's icon font maps the SAME codepoints to
 * add / wrench / commandAttack / modeSurvival, so Iconc strings stay 1:1;
 * the flying/ground/naval buttons take a Drawable (the flare/crawler/retusa
 * ui icon — vanilla v160.8 has no unit emojis).
 */
function arcSelectUnits(table: Table, icon: string | Drawable, info: string, cons: (unit: Unit) => boolean): void {
  const select = (keep: boolean): void => {
    // Java reassigns the Seq; the port mutates the LIVE array in place (the
    // rebuild closure and the per-frame update hold this same reference).
    const sel = control.input.selectedUnits;
    for (let i = sel.length - 1; i >= 0; i--) {
      const match = cons(sel[i]!);
      if (keep ? !match : match) sel.splice(i, 1);
    }
    Events.fireTrigger(Trigger.unitCommandChange);
    UI.announce(mdt(keep ? 'mdtx.rts.selected' : 'mdtx.rts.removed', info), 3);
  };

  // Java L2179-2194: `table.button(icon, Styles.cleart, () -> {}).size(40f)
  // .with(b -> {...})` — the empty runnable keeps the upstream shape (all
  // behavior rides the KeyCode-specific clicked listeners), plus the
  // HandCursorListener the unit-stack rows use.
  const configure = (b: Element): void => {
    b.clicked(KeyCode.mouseLeft, () => select(true));
    b.clicked(KeyCode.mouseRight, () => select(false));
    b.addListener(new class extends InputListener {
      enter(_e: InputEvent, _x: number, _y: number, pointer: number, _from: Element | null): void {
        if (pointer !== -1) return;
        setCursor(SystemCursor.hand);
      }
      exit(_e: InputEvent, _x: number, _y: number, pointer: number, _to: Element | null): void {
        if (pointer === -1) restoreCursor();
      }
    }());
  };

  if (typeof icon === 'string') {
    table.button(icon, Styles.cleart as TextButtonStyle, () => { /* clicks above */ })
      .size(40).tooltip(info)
      .with(configure);
  } else {
    table.button(icon, Styles.cleari as ImageButtonStyle, () => { /* clicks above */ })
      .size(40).tooltip(info)
      .with(configure);
  }
}

/** The current rebuildCommand closure (Java field L56) — also re-run on
 *  Trigger.unitCommandChange (PlacementFragment ctor L86-90). */
let rebuildCommand: (() => void) | null = null;
let fragmentEventsBound = false;

/**
 * Java PlacementFragment L443 + L471-673: builds and returns the commandTable
 * (background pane2, title, accent divider, the self-updating u table). The
 * hud.ts hook swaps it with blockCatTable inside mainStack.
 */
export function buildCommandTable(): Table {
  const commandTable = new Table(Styles.pane2); // Java L443: new Table(Tex.pane2)
  commandTable.touchable = 'enabled';           // Java L473

  // Java L474: title "commandmode.name".
  commandTable.add(bundleGet('commandmode.name')).fill().center().labelAlign(Align.center).row();

  // Java L475: accent divider line.
  commandTable.image(Styles.whiteui).color(Pal.accent).growX().pad(20).padTop(0).padBottom(4).row();

  // Java L476-670: the u table — unit stacks, command buttons, stances.
  commandTable.table((u: Table) => {
    // Java L478-493: the shared bit sets. Port: Sets keyed by content name
    // (commands/stances are name-keyed registries in this port).
    const activeCommands = new Set<string>();
    const activeStances = new Set<string>();
    const availableCommands = new Set<string>();
    const availableStances = new Set<string>();
    const activeTypes = new Set<number>();
    const prevActiveTypes = new Set<number>();

    u.left(); // Java L495

    const usedCommands = new Set<string>();
    let commands: UnitCommandDef[] = [];
    const usedStances = new Set<string>();
    let stances: UnitStanceDef[] = [];
    const stancesOut: UnitStanceDef[] = [];

    // Java L497-499 countBox: counts per unit type id, shared by the rebuild
    // (stack amount suppliers read it) and the per-frame update.
    let counts: number[] = [];

    const setsEqual = (a: Set<unknown>, b: Set<unknown>): boolean => {
      if (a.size !== b.size) return false;
      for (const v of a) if (!b.has(v)) return false;
      return true;
    };

    const rebuild = (): void => {
      const nUnits = content.count(ContentType.unit);
      if (counts.length !== nUnits) counts = new Array<number>(nUnits).fill(0);

      u.clearChildren();
      const units = control.input.selectedUnits; // LIVE array (Java Seq ref)

      if (units.length > 0) {
        usedCommands.clear();
        usedStances.clear();
        commands = [];
        stances = [];
        counts.fill(0);

        for (const unit of units) {
          counts[unit.type.id]++;

          stancesOut.length = 0;
          getUnitStances(unit, stancesOut);
          for (const stance of stancesOut) {
            if (!usedStances.has(stance.name)) {
              stances.push(stance);
              usedStances.add(stance.name);
            }
          }
        }

        // Java L513-514: the unit list table.
        const unitlistCell = u.table().growX().left();
        const unitlist = unitlistCell.get();
        unitlist.left();

        let col = 0;
        for (let i = 0; i < counts.length; i++) {
          if (counts[i]! <= 0) continue;
          const fi = i;
          const type = content.get<UnitType>(ContentType.unit, i);

          const { stack, icon, label } = unitStackElement(type, counts[i]!);
          unitlist.add(stack).pad(4).with((b) => {
            // Java L522-524: clearListeners nukes the withTooltip listeners
            // (click-to-info + hand cursor), then this fragment's own.
            b.clearListeners();
            b.tooltipText = type.localizedName; // Tooltips.create(...)

            // Java L527-529: live count supplier.
            label.setText(() => `${counts[fi] ?? 0}`);

            const listener = new ClickListener();

            // Java L533-537: left click -> select only this type.
            b.clicked(KeyCode.mouseLeft, () => {
              for (let si = control.input.selectedUnits.length - 1; si >= 0; si--) {
                if (control.input.selectedUnits[si]!.type !== type) control.input.selectedUnits.splice(si, 1);
              }
              Events.fireTrigger(Trigger.unitCommandChange);
            });
            // Java L538-542: right click -> remove this type.
            b.clicked(KeyCode.mouseRight, () => {
              for (let si = control.input.selectedUnits.length - 1; si >= 0; si--) {
                if (control.input.selectedUnits[si]!.type === type) control.input.selectedUnits.splice(si, 1);
              }
              Events.fireTrigger(Trigger.unitCommandChange);
            });

            b.addListener(listener);
            // Java L545: HandCursorListener (enter sets the hand cursor).
            b.addListener(new class extends InputListener {
              enter(_e: InputEvent, _x: number, _y: number, pointer: number, _from: Element | null): void {
                if (pointer !== -1) return;
                setCursor(SystemCursor.hand);
              }
              exit(_e: InputEvent, _x: number, _y: number, pointer: number, _to: Element | null): void {
                if (pointer === -1) restoreCursor();
              }
            }());
            // Java L547: gray on hover (the stack's first icon).
            b.update(() => icon.setColor(listener.isOver() ? Color.lightGray : Color.white));
          });

          if (++col % 7 === 0) unitlist.row(); // Java L549-551

          // Java L553-558: collect the type's commands.
          for (const name of typeCommands(type)) {
            const command = unitCommandByName(name);
            if (command != null && !usedCommands.has(command.name)) {
              commands.push(command);
              usedCommands.add(command.name);
            }
          }
        }

        // Java L561-573: list commands (only when there is a choice).
        if (commands.length > 1) {
          u.row();
          u.table((coms: Table) => {
            coms.left();
            let scol = 0;
            for (const command of commands) {
              // Java L564-567: button → Call.setUnitCommand(player, ids
              // filtered by allowCommand, command).
              coms.button(Icon.icons.get(command.icon) ?? Icon.cancel, Styles.clearNoneTogglei, () => {
                setUnitCommand(units.filter((un) => allowCommand(un, command)), command);
              }).checked(() => activeCommands.has(command.name)).size(50).tooltip(commandLocalized(command));

              // W27-C4 / MDTX patch 0058 (PlacementFragment L620):
              //   if(++scol % (rowWidth + 2) == 0) coms.row();
              // — rowWidth = VarsX.gameUI.itemSelectionWidth (default 4 → % 6,
              // the vanilla row break; mdtx-gated like every core-file read).
              const rowWidth = mdtxEnabled ? itemSelectionWidthPref.get() : 4;
              if (++scol % (rowWidth + 2) === 0) coms.row();
            }
          }).fillX().padTop(4).left();
        }

        // Java L576-595: list stances (divider between commands and stances).
        if (stances.length > 1) {
          u.row();
          if (commands.length > 1) {
            u.add(new Image(Styles.whiteui)).height(3).color(Pal.gray).pad(7).growX().row();
          }
          u.table((coms: Table) => {
            coms.left();
            let scol = 0;
            for (const stance of stances) {
              // Java L583-587: button → Call.setUnitStance(..., !activeStance).
              coms.button(stanceIcon(stance), Styles.clearNoneTogglei, () => {
                setUnitStance(units.filter((un) => allowStance(un, stance)), stance, !activeStances.has(stance.name));
              }).checked(() => activeStances.has(stance.name)).size(50).tooltip(stanceLocalized(stance));

              // W27-C4 / MDTX patch 0058 (PlacementFragment L643):
              //   if(++scol % (rowWidth + 2) == 0) coms.row();
              const rowWidth = mdtxEnabled ? itemSelectionWidthPref.get() : 4;
              if (++scol % (rowWidth + 2) === 0) coms.row();
            }
          }).fillX().padTop(4).left();
        }

        // W27-C3 (extendedCommandTable, MDTX patch 0058 L2045-2075):
        // `if(arcExtra && units.size > 0)` — a fourth block of sub-select
        // buttons over the CURRENT selection, each row only when the
        // selection is actually mixed:
        //  1. high/low health — threshold `rtsWoundUnit%` (ARC slider, ArcOld
        //     L129: 0..100 step 2, default 0 → with no unit below 0×maxHealth
        //     the row never shows, upstream-identical);
        //  2. offensive (no assist command) vs support (assist) — upstream
        //     `type.commands.contains(UnitCommand.assistCommand)`;
        //  3. flying / ground (not flying, not naval) / naval — at least two
        //     of the three present.
        if (mdtxEnabled && extendedCommandTablePref.get()) {
          u.row();
          u.table((sp: Table) => {
            const wound = appSettings().getInt('mdtx.rtsWoundUnit', 0) / 100;
            if (units.some((un) => un.health >= un.maxHealth * wound)
              && units.some((un) => un.health < un.maxHealth * wound)) {
              sp.table((spp: Table) => {
                arcSelectUnits(spp, `[green]${Iconc.add}`, mdt('mdtx.rts.highHealth'), (un) => un.health >= un.maxHealth * wound);
                arcSelectUnits(spp, `[red]${Iconc.wrench}`, mdt('mdtx.rts.lowHealth'), (un) => un.health < un.maxHealth * wound);
              });
            }

            const assistCount = units.filter((un) => typeCommands(un.type).includes(UnitCommands.assist.name)).length;
            if (assistCount > 0 && assistCount !== units.length) {
              sp.table((spp: Table) => {
                arcSelectUnits(spp, Iconc.commandAttack as string, mdt('mdtx.rts.offensive'), (un) => !typeCommands(un.type).includes(UnitCommands.assist.name));
                arcSelectUnits(spp, Iconc.modeSurvival as string, mdt('mdtx.rts.support'), (un) => typeCommands(un.type).includes(UnitCommands.assist.name));
              });
            }

            const hasFlyer = units.some((un) => un.isFlying());
            const hasLand = units.some((un) => !un.isFlying() && !un.type.naval);
            const hasNaval = units.some((un) => un.type.naval);
            if (((hasFlyer ? 1 : 0) + (hasLand ? 1 : 0) + (hasNaval ? 1 : 0)) >= 2) {
              sp.table((spp: Table) => {
                if (hasFlyer) arcSelectUnits(spp, contentIcon(UnitTypes.flare) ?? Icon.cancel, mdt('mdtx.rts.flying'), (un) => un.isFlying());
                if (hasLand) arcSelectUnits(spp, contentIcon(UnitTypes.crawler) ?? Icon.cancel, mdt('mdtx.rts.ground'), (un) => !un.isFlying() && !un.type.naval);
                if (hasNaval) arcSelectUnits(spp, contentIcon(UnitTypes.retusa) ?? Icon.cancel, mdt('mdtx.rts.naval'), (un) => un.type.naval);
              });
            }
          }).fillX().padTop(4).left();
        }
      } else {
        // Java L597-599: no units selected.
        u.add(bundleGet('commandmode.nounits')).color(Color.lightGray).growX().center().labelAlign(Align.center).pad(6);
      }

      // W27-C3 (extendedCommandTable, MDTX patch 0058 L2079-2094):
      // `if(arcExtra && mobile)` — a mobile-only row (shown regardless of
      // the current selection state, matching the upstream placement after
      // the if/else): \uE86D = Iconc.units selects every commandable player
      // unit; the second button (upstream Blocks.additiveReconstructor.emoji()
      // — no block emojis in v160.8, the reconstructor's ui icon stands in)
      // moves the selection to every commandable building.
      if (mdtxEnabled && extendedCommandTablePref.get() && Vars.mobile) {
        u.row();
        u.table((sp: Table) => {
          sp.button(Iconc.units as string, Styles.cleart as TextButtonStyle, () => {
            const sel = control.input.selectedUnits;
            sel.length = 0;
            control.input.commandBuildings.length = 0;
            // Java L2084-2089: every commandable player-team unit
            for (const unit of Vars.player.team.data().units) {
              if (isUnitCommandable(unit as Unit)) sel.push(unit as Unit);
            }
          }).size(40);
          sp.button(contentIcon(Blocks.additiveReconstructor) ?? Icon.cancel, Styles.cleari as ImageButtonStyle, () => {
            control.input.selectedUnits.length = 0;
            control.input.commandBuildings.length = 0;
            for (const build of Vars.player.team.data().buildings) {
              // Java L2091-2093: `build.block.commandable`
              if ((build as Building).isCommandable()) control.input.commandBuildings.push(build as Building);
            }
          }).size(40);
        }).fillX().padTop(4).left().row();
      }
    };

    // Java L602-668: the per-frame update — refresh counts/active/available
    // sets, diff-rebuild when the command/stance/type sets change.
    u.update(() => {
      const nUnits = content.count(ContentType.unit);
      if (counts.length !== nUnits) counts = new Array<number>(nUnits).fill(0);

      activeCommands.clear();
      activeStances.clear();
      availableCommands.clear();
      availableStances.clear();
      activeTypes.clear();
      counts.fill(0);

      for (const unit of control.input.selectedUnits) {
        const ai = getUnitAI(unit);
        // Java L617-620: activeCommands/activeStances only from CommandAI
        // controllers — a never-commanded unit contributes its implicit
        // default command (the port's lazy-CommandAI equivalent); a unit with
        // an installed NON-CommandAI controller (evoke-style provs, LogicAI)
        // contributes none, exactly like the instanceof gate.
        if (ai != null && !(ai instanceof CommandAI)) {
          // installed all-team controller: not commandable
        } else if (ai == null && isLogicControlled(unit)) {
          // processor-controlled: not commandable
        } else if (ai instanceof CommandAI) {
          activeCommands.add(ai.currentCommand().name);
          for (const s of ai.stances) activeStances.add(s);
        } else {
          activeCommands.add(defaultCommandFor(unit.type).name);
        }

        counts[unit.type.id]++;
        activeTypes.add(unit.type.id);

        stancesOut.length = 0;
        getUnitStances(unit, stancesOut);
        for (const stance of stancesOut) availableStances.add(stance.name);

        for (const name of typeCommands(unit.type)) availableCommands.add(name);
      }

      // Java L638-642: diff-rebuild on command/stance/type-set changes.
      if (!setsEqual(usedCommands, availableCommands)
        || !setsEqual(usedStances, availableStances)
        || !setsEqual(prevActiveTypes, activeTypes)) {
        rebuild();
        prevActiveTypes.clear();
        for (const t of activeTypes) prevActiveTypes.add(t);
      }

      // Java L646-657: keybind taps for the listed stances. Vanilla defaults
      // are KeyCode.unset for EVERY unitStance* binding (Binding.java L48-54)
      // — keyTap(unset) never fires, so this is a faithful no-op kept for the
      // rebinding extension point. (Java L659-666, the command loop, is the
      // same no-op; the port's UnitCommandDef carries no keybind field.)
      const input = Core.input;
      if (input != null) {
        for (const stance of stances) {
          if (stance.keybind != null && input.keyTap(KeyCode.unset)) {
            setUnitStance(control.input.selectedUnits.filter((un) => allowStance(un, stance)), stance, !activeStances.has(stance.name));
          }
        }
      }
    });

    rebuildCommand = rebuild;
    rebuild(); // Java L671: rebuildCommand.run()
  }).grow(); // Java L669-670

  // Java PlacementFragment ctor L86-90: re-run rebuildCommand on every
  // unitCommandChange trigger (selection edits — box select, taps, stack-row
  // left/right clicks). Bound once; rebuild() replaces the closure.
  if (!fragmentEventsBound) {
    fragmentEventsBound = true;
    Events.run(Trigger.unitCommandChange, () => { rebuildCommand?.(); });
  }

  return commandTable;
}

/**
 * Java PlacementFragment.java L452-455 — the command-table width hack: the
 * commandTable's LAST cell (the u table) gets the blockCatTable's pixel
 * width, forcing the command table to be the same width as the block menu.
 */
export function applyCommandTableWidthHack(commandTable: Table, blockCatTable: Table): void {
  const cells = commandTable.getCells();
  cells[cells.length - 1]?.width(blockCatTable.getWidth() / Scl.scl);
}
