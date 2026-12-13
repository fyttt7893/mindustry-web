/**
 * BlockConfigFragment — 1:1 port of mindustry.ui.fragments.BlockConfigFragment
 * (v159.7), plus the per-block `buildConfiguration()` overrides
 * (mindustry.world.blocks.*) and the ItemSelection grid builder
 * (mindustry.world.blocks.ItemSelection.java).
 *
 * ALSO HERE: PlanConfigFragment (mindustry.ui.fragments.PlanConfigFragment.java)
 * — the pre-placement config UI for BUILD PLANS ("Shamelessly stolen from
 * Foo's Client"): ctrl+drop a grabbed queued plan (DesktopInput.java L803-808)
 * opens an ItemSelection grid at the plan's position; picking an option sets
 * plan.config so the block is PLACED pre-configured. Ported W18-A13.
 *
 * Java flow mirrored here:
 *   InputHandler.tileTapped(build) → ui.configfrag.showConfig(build)
 *     [input wiring: this fragment only EXPORTS the API — inputhandler.ts must
 *      call blockConfig.showConfig(build); see the W7-13 report]
 *   showConfig(build) → build.configTapped()
 *       (SwitchBuild overrides this: toggles + returns false → no table, 1:1
 *        with Java SwitchBlock — there is NO switch config UI in vanilla)
 *     → build.buildConfiguration(table)  (dispatch below — our Building has no
 *       buildConfiguration hook, so it lives here next to the fragment)
 *
 * Positioning (NOT anchored top-left): the config table floats at the tapped
 * building's screen position — BuildingComp.updateTableAlign:
 *   pos = Core.input.mouseScreen(x, y - block.size*tilesize/2 - 1);
 *   table.setPosition(pos.x - scene.marginLeft, pos.y - scene.marginBottom, Align.top);
 * (scene side margins are 0 on desktop — see hud.ts header note.)
 * Z-order (InputHandler.buildUI line 2262): config.build(group) with the group
 * inserted into hudGroup *before* the "overlaymarker" child, i.e. BELOW the
 * wave-info table in draw order — hud.ts inserts this fragment accordingly.
 *
 * Config application goes through Building.configure() → configured() →
 * Block.configurations handlers — the exact same path the save system uses.
 *
 * Port deviations (documented inline):
 *   - Actions.scaleTo(...) tweens are driven manually from table.update
 *     (no arc Actions system in this port);
 *   - ItemSelection filter skips unlockedNow()/isOnPlanet() (no research or
 *     planet system yet — sandbox semantics, like PlacementFragment);
 *   - MessageBlock's TextArea is a single-line TextField (no TextArea widget);
 *   - LogicBlock's ui.logic editor lives in ui/dialogs-logic.ts (plain-code
 *     variant; the LCanvas visual editor is a batch-3 gap).
 */
import { Core } from '@/game/core';
import { Table } from '@/game/arc/scene/table';
import type { Group } from '@/game/arc/scene/element';
import { ButtonGroup, ScrollPane, openOsTextInput } from '@/game/arc/scene/widgets';
import type { TextField, ImageButton } from '@/game/arc/scene/widgets';
import { requestText } from '@/game/platform/textinput';
import { BaseDialog } from '@/game/arc/scene/dialog';
import { TextureRegionDrawable } from '@/game/arc/scene/drawable';
import type { TextureRegion } from '@/game/arc/graphics/region';
import { Color } from '@/game/arc/graphics/color';
import { Align } from '@/game/arc/graphics/font';
import { Time } from '@/game/arc/util/time';
import { content, ContentType } from '@/game/mindustry/core/content';
import { state } from '@/game/mindustry/core/state';
import { Mathf } from '@/game/arc/util/math';
import { Events, ResetEvent } from '@/game/mindustry/core/events';
import type { PlayerRef } from '@/game/mindustry/core/events';
import { Vars } from '@/game/mindustry/core/vars';
import type { Item, Liquid } from '@/game/mindustry/type/types';
import type { Block } from '@/game/mindustry/world/block';
import type { UnitType } from '@/game/mindustry/content/units';
import type { Building } from '@/game/mindustry/world/building';
import { renderer } from '@/game/mindustry/graphics/renderer';
import {
  SorterBuild, DuctRouterBuild, DirectionalUnloaderBuild, ItemSourceBuild, LiquidSourceBuild,
} from '@/game/mindustry/world/blocks/distribution';
import { UnloaderBuild } from '@/game/mindustry/world/blocks/storage';
import { MessageBuild, LogicBuild } from '@/game/mindustry/world/blocks/logicblocks';
import { ConstructBuild } from '@/game/mindustry/world/blocks/buildblock';
import {
  PayloadSourceBuild, PayloadRouterBuild,
  ConstructorBuild,
  canProduceBlock, canProduceUnit, canSortBlock, canSortUnit,
  constructorCanProduce,
} from '@/game/mindustry/world/blocks/payloads';
import { UnitFactoryBuild, UnitCargoUnloadPointBuild } from '@/game/mindustry/world/blocks/units';
import { UnitFactoryBlock, PayloadSourceBlock, PayloadRouterBlock, ConstructorBlockDef, CoreBlockDef } from '@/game/mindustry/content/blocks-def';
import type { BuildPlan } from '@/game/mindustry/input/inputhandler';
import { contentUnlockedNow } from '@/game/mindustry/game/research';
import { showLogicDialog } from './dialogs-logic';
import { Styles } from './styles';
import { Icon } from './icons';

function bundleGet(key: string, def?: string): string {
  const b = Core.bundle;
  if (b == null) return def ?? key;
  if (b.has(key)) return b.get(key);
  return def ?? key;
}

/** content.items() / content.liquids() (ContentLoader Seq views). */
function contentItems(): Item[] {
  return content.byType(ContentType.item) as Item[];
}

function contentLiquids(): Liquid[] {
  return content.byType(ContentType.liquid) as Liquid[];
}

/**
 * PayloadSource.java L114-118 buildConfiguration options:
 * content.blocks().select(canProduce) + content.units().select(canProduce).
 */
function payloadSourceOptions(self: Block): Selectable[] {
  // Java: content.blocks().select(canProduce).<UnlockableContent>as()
  //   .add(content.units().select(canProduce).as()) — one Seq, blocks first.
  return [
    ...(content.byType(ContentType.block) as Block[]).filter((b) => canProduceBlock(b, self)),
    ...(content.byType(ContentType.unit) as UnitType[]).filter((t) => canProduceUnit(t)),
  ];
}

/**
 * PayloadRouter.java L183-186 buildConfiguration options:
 * content.blocks().select(canSort) + content.units().select(canSort).
 */
function payloadRouterOptions(self: Block): Selectable[] {
  // Java: content.blocks().select(canSort).<UnlockableContent>as()
  //   .add(content.units().select(canSort).as()) — one Seq, blocks first.
  return [
    ...(content.byType(ContentType.block) as Block[]).filter((b) => canSortBlock(b, self)),
    ...(content.byType(ContentType.unit) as UnitType[]).filter((t) => canSortUnit(t)),
  ];
}

/** Interp.pow3Out — 1 - (1-t)^3 (arc.math.Interp). */
function pow3Out(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * UnlockableContent.uiIcon region chain (same as hud.ts contentUiIconRegion,
 * duplicated here to keep the fragment free of a hud.ts import cycle):
 * '<ctype>-<name>-ui' → '<ctype>-<name>-full' → '<name>-full' → '<name>' →
 * '<ctype>-<name>' → '<name>1'.
 * Java UnlockableContent.loadIcon (L108-117): uiIcon = find(ctype+"-"+name+"-ui",
 * fullIcon). All 22 items and 11 liquids of the v159.7 atlas have a real '-ui'
 * region (verified), so the fallback chain is dormant here. Item.loadIcon
 * (Item.java L72-88) additionally builds animated multi-frame icons when
 * Item.frames > 0 — no vanilla item uses frames, so the static '-ui' region is
 * the 1:1 result.
 */
function uiIconRegion(c: Selectable): TextureRegion | null {
  const atlas = Core.atlas;
  if (atlas == null) return null;
  const type = selectableTypeName(c);
  const ui = atlas.opt(`${type}-${c.name}-ui`);
  if (ui != null) return ui;
  for (const key of [`${type}-${c.name}-full`, `${c.name}-full`, c.name, `${type}-${c.name}`, `${c.name}1`]) {
    const r = atlas.opt(key);
    if (r != null) return r;
  }
  return null;
}

/**
 * Java `item.isHidden()` (ItemSelection.java L68) — polymorphic per type:
 * Item (Item.java L67-69), Liquid (Liquid.java L102-104) and UnitType
 * (UnitType.java L783-785) return their `hidden` field; Block overrides it
 * (Block.java L1542-44) with `!buildVisibility.visible() &&
 * !state.rules.revealedBlocks.contains(this)` — the port's Block.isHidden()
 * (block.ts L1537). Without this the payload tables would show build-1..16,
 * air and legacy blocks as selectable options.
 */
function isHidden(item: Selectable): boolean {
  return item.contentType === ContentType.block
    ? (item as Block).isHidden()
    : (item as Item | Liquid | UnitType).hidden;
}

/**
 * ContentType.name for the icon-region prefix ("item"/"liquid"/"block"/
 * "unit") — UnlockableContent.getContentType().name().
 */
function selectableTypeName(c: Selectable): string {
  switch (c.contentType) {
    case ContentType.item: return 'item';
    case ContentType.liquid: return 'liquid';
    case ContentType.unit: return 'unit';
    default: return 'block';
  }
}

/**
 * Java selectionSize — the clamp argument of ItemSelection's button size
 * (ItemSelection.java L70): UnlockableContent default 24 (items/liquids,
 * UnlockableContent.java L44), Block ctor 28 (Block.java L443), UnitType 30
 * (UnitType.java L532).
 */
function selectionSizeOf(c: Selectable): number {
  switch (c.contentType) {
    case ContentType.block: return 28;
    case ContentType.unit: return 30;
    default: return 24;
  }
}

// ---------------------------------------------------------------------------
// ItemSelection (mindustry.world.blocks.ItemSelection.java)
// ---------------------------------------------------------------------------

/** Selectable config content — Java's <T extends UnlockableContent> bound
 * (ItemSelection.buildTable is generic: items, liquids, blocks AND unit
 * types — the payload source/router tables pass Block/UnitType). */
type Selectable = Item | Liquid | Block | UnitType;

/**
 * 1:1 port of ItemSelection.buildTable — the item/liquid selection grid used
 * by sorter / source / unloader config tables.
 *
 * Java signature: buildTable(block, table, items, holder, consumer, closeSelect, rows, columns).
 * Our Block has no `selectScroll` field, so the block parameter (scroll
 * position memory) is dropped; rows/columns default to the Block.java
 * defaults (selectionRows = 5, selectionColumns = 4 — line 268).
 */
class ItemSelection {
  private static search: TextField | null = null;
  private static rowCount = 0;

  static buildTable(
    table: Table,
    items: Selectable[],
    holder: () => Selectable | null,
    consumer: (value: Selectable | null) => void,
    rows = 5,
    columns = 4,
    closeSelect = true,
  ): void {
    const group = new ButtonGroup<ImageButton>();
    group.setMinCheckCount(0);
    const cont = new Table().top();
    cont.defaults().size(40);

    if (ItemSelection.search != null) ItemSelection.search.clearText();

    const rebuild = (): void => {
      group.clear();
      cont.clearChildren();

      const text = ItemSelection.search != null ? ItemSelection.search.getText() : '';
      let i = 0;
      ItemSelection.rowCount = 0;

      // Java: items.select(u -> text.isEmpty() || u.localizedName.toLowerCase().contains(...))
      const list = items.filter((u) =>
        text === '' || u.localizedName.toLowerCase().includes(text.toLowerCase()));
      for (const item of list) {
        // Java: !item.unlockedNow() || !item.isOnPlanet(state.getPlanet()) || item.isHidden()
        // — no research/planet system in this port: only isHidden() applies.
        if (isHidden(item)) continue;

        // Java L70-72: cont.button(Tex.whiteui, Styles.clearNoneTogglei,
        //   clamp(item.selectionSize, 0, 40), () -> { if(closeSelect) control.input.config.hideConfig(); })
        //   .tooltip(item.localizedName).group(group).get();
        const button = cont
          .button(Styles.whiteui, Styles.clearNoneTogglei, Math.min(Math.max(selectionSizeOf(item), 0), 40), () => {
            if (closeSelect) blockConfig.hideConfig();
          })
          .tooltip(item.localizedName)
          .get();
        group.add(button);

        // Java L73: button.changed(() -> consumer.get(button.isChecked() ? item : null));
        button.changed(() => consumer(button.isChecked ? item : null));

        // Java L74: button.getStyle().imageUp = new TextureRegionDrawable(item.uiIcon);
        // (ImageButton copies its style — mutating it here is safe.)
        const region = uiIconRegion(item);
        if (region != null && button.getStyle() != null) {
          button.getStyle()!.imageUp = new TextureRegionDrawable(region);
        }

        // Java L75: button.update(() -> button.setChecked(holder.get() == item));
        button.update(() => button.setChecked(holder() === item));

        if (i++ % columns === columns - 1) {
          cont.row();
          ItemSelection.rowCount++;
        }
      }
    };

    rebuild();

    const main = new Table().background(Styles.black6);
    if (ItemSelection.rowCount > rows * 1.5) {
      // Java L87-93: search row (zoom icon + text field) when the grid is tall.
      main.table((s) => {
        s.image(Icon.zoom).padLeft(4);
        ItemSelection.search = s.field('', (_text) => rebuild()).padBottom(4).left().growX().get();
        ItemSelection.search.setMessageText(bundleGet('players.search', 'Search...'));
      }).fillX();
      main.row();
    }

    const pane = new ScrollPane(cont, Styles.smallPane);
    pane.setScrollingDisabled(true, false);
    pane.exited(() => {
      if (pane.hasScroll() && Core.scene != null) Core.scene.setScrollFocus(null);
    });
    pane.setOverscroll(false, false);
    main.add(pane).maxHeight(40 * rows);
    table.top().add(main);
  }
}

// ---------------------------------------------------------------------------
// Building.buildConfiguration dispatch (Java per-block overrides)
// ---------------------------------------------------------------------------

/**
 * The `Building.buildConfiguration(Table)` equivalent. The default
 * (BuildingComp.java L1679) is an EMPTY body — configurable blocks without an
 * override (e.g. power nodes) show an empty, zero-size table, exactly like
 * Java. SwitchBlock has no override either: it toggles in configTapped() and
 * returns false, so showConfig() never opens a table for it.
 */
function buildConfiguration(table: Table, build: Building): void {
  if (build instanceof SorterBuild) {
    // Sorter.java L146: buildTable(Sorter.this, table, content.items(), () -> sortItem,
    //   this::configure, selectionRows, selectionColumns) — Block defaults 5x4.
    ItemSelection.buildTable(table, contentItems(), () => build.sortItem, (v) => build.configure(v), 5, 4);
  } else if (build instanceof DuctRouterBuild) {
    // DuctRouter.java L124: default 5x4 overload, () -> sortItem.
    ItemSelection.buildTable(table, contentItems(), () => build.sortItem, (v) => build.configure(v));
  } else if (build instanceof DirectionalUnloaderBuild) {
    // DirectionalUnloader.java L145: default 5x4 overload, () -> unloadItem.
    ItemSelection.buildTable(table, contentItems(), () => build.unloadItem, (v) => build.configure(v));
  } else if (build instanceof UnloaderBuild) {
    // Unloader.java L257: buildTable(..., content.items(), () -> sortItem, this::configure,
    //   selectionRows, selectionColumns).
    ItemSelection.buildTable(table, contentItems(), () => build.sortItem, (v) => build.configure(v), 5, 4);
  } else if (build instanceof ItemSourceBuild) {
    // ItemSource.java L115: buildTable(..., content.items(), () -> outputItem, ...) — 5x4.
    ItemSelection.buildTable(table, contentItems(), () => build.sourceItem, (v) => build.configure(v), 5, 4);
  } else if (build instanceof LiquidSourceBuild) {
    // LiquidSource.java L93: buildTable(..., content.liquids(), () -> source, ...) — 5x4.
    ItemSelection.buildTable(table, contentLiquids(), () => build.sourceLiquid, (v) => build.configure(v), 5, 4);
  } else if (build instanceof PayloadSourceBuild) {
    // PayloadSource.java L114-118: blocks+units grid (canProduce filters);
    // selectionRows = selectionColumns = 8 (ctor L36).
    ItemSelection.buildTable(table, payloadSourceOptions(build.block!),
      () => build.config() as Selectable | null, (v) => build.configure(v), 8, 8);
  } else if (build instanceof PayloadRouterBuild) {
    // PayloadRouter.java L183-187: blocks+units grid (canSort filters), the
    // 6-arg buildTable overload → Block defaults 5x4; holder = () -> config()
    // (config() returns `sorted`).
    ItemSelection.buildTable(table, payloadRouterOptions(build.block!),
      () => build.config() as Selectable | null, (v) => build.configure(v));
  } else if (build instanceof MessageBuild) {
    buildMessageConfig(table, build);
  } else if (build instanceof LogicBuild) {
    buildLogicConfig(table, build);
  } else if (build instanceof ConstructBuild) {
    // W11-A1b (mission-mandated): tapping a construction site shows its
    // requirements + progress (v159.7 ConstructBuild has no config UI).
    buildConstructConfig(table, build);
  } else if (build instanceof UnitFactoryBuild) {
    // Java UnitFactory.java L277-341: unlocked, non-banned plan units in the
    // standard ItemSelection grid (5x4 Block defaults); plan index is the
    // config. The unit-command button row (L294-330) is not ported (unit
    // command system — W15-F5 Remaining #6). Reconstructor has no config UI.
    const plans = (build.block as UnitFactoryBlock).plans;
    const units = plans.map((p) => content.getByName(ContentType.unit, p.unit) as UnitType | null)
      .filter((u): u is UnitType => u != null && contentUnlockedNow(u) && !state.rules.isBannedUnit(u.name));
    if (units.length > 0) {
      ItemSelection.buildTable(table, units, () => build.unit() as Selectable | null,
        (v) => build.configure(plans.findIndex((p) => p.unit === (v as UnitType).name)), 5, 4);
    } else {
      table.table(Styles.black3, (t) => t.add(bundleGet('none', 'none')).color(Color.lightGray));
    }
  } else if (build instanceof ConstructorBuild) {
    // W20-A6 — Constructor.java L67-69: `ItemSelection.buildTable(Constructor.this,
    // table, filter.isEmpty() ? content.blocks().select(this::canProduce) : filter,
    // () -> recipe, this::configure, selectionRows, selectionColumns)` — the
    // filter entries are content NAME strings here (resolve to Blocks).
    const self = build.block!;
    const filter = (self as ConstructorBlockDef).filter ?? [];
    const options: Selectable[] = filter.length === 0
      ? (content.byType(ContentType.block) as Block[]).filter((b) => constructorCanProduce(b, self))
      : filter
        .map((name) => content.getByName(ContentType.block, name) as Block | null)
        .filter((b): b is Block => b != null && constructorCanProduce(b, self));
    ItemSelection.buildTable(table, options,
      () => build.config() as Selectable | null, (v) => build.configure(v), 5, 4);
  } else if (build instanceof UnitCargoUnloadPointBuild) {
    // W20-A6 — UnitCargoUnloadPoint.java L82-84: the item filter grid
    // (default 5x4 buildTable overload; holder = () -> item).
    ItemSelection.buildTable(table, contentItems(),
      () => (build.config() as Item | null) as Selectable | null, (v) => build.configure(v));
  }
  // else: Java default — empty table.
}

/**
 * The construction-site requirements table (mission-mandated UX, W11-A1b):
 * one row of item icons with remaining/total counts and a progress readout
 * (mirrors ConstructBuild.drawSelect's hover row — the blockconfig variant
 * appears on TAP, like every other config table).
 */
function buildConstructConfig(table: Table, build: ConstructBuild): void {
  const block = build.plan?.block ?? null;
  if (block === null || block.requirements.length === 0) return;

  table.background(Styles.black6);
  table.label((): string => build.getDisplayName()).color(Color.lightGray).padBottom(4);
  table.row();

  for (let i = 0; i < block.requirements.length; i++) {
    const stack = block.requirements[i];
    const region = uiIconRegion(stack.item);
    if (region != null) {
      table.image(region).size(24);
    }
    const idx = i;
    const total = Math.round(stack.amount * state.rules.buildCostMultiplier);
    table.label((): string => `${build.itemsLeft[idx] ?? 0}/${total}`)
      .color(Color.lightGray).padLeft(2).padRight(8).top();
  }

  table.row();
  table.label((): string => `${Math.round(Mathf.clamp(build.progressv, 0, 1) * 100)}%`)
    .color(new Color().setHex('ffd37f')).padTop(4); // Pal.accent
}

/**
 * MessageBlock.java L109-154 buildConfiguration: pencil button → mobile: the
 * OS text input (L111-124 — TextInput multiline, maxLength, accepted →
 * configure when changed); desktop: BaseDialog with the message text, an
 * "n / maxTextLength" counter and an OK button that applies configure(text).
 */
function buildMessageConfig(table: Table, build: MessageBuild): void {
  table.button(Icon.pencil, Styles.cleari, () => {
    // Java L111-124 (mobile branch): the OS input dialog replaces the whole
    // edit dialog. W22-M1 (Issue 3): on touch devices the browser-native
    // prompt is the OS-input analog (window.prompt — single-line; the
    // multiline message is preserved as the prefilled text, typed newlines
    // are the documented prompt limitation); non-touch mobile-mode keeps
    // the web openOsTextInput bar as the getTextInput analog.
    const accepted = (str: string): void => {
      if (str !== build.message.toString()) build.configure(str);
    };
    if (Vars.mobile
      && (requestText({
        text: build.message.toString(),
        multiline: true,
        maxLength: build.maxTextLength,
      }, accepted)
        || openOsTextInput({
          text: build.message.toString(),
          multiline: true,
          maxLength: build.maxTextLength,
          accepted,
        }))) {
      // Java calls deselect() here (→ config.hideConfig()); our Building.deselect
      // is a UI-wave stub, so call the fragment directly.
      blockConfig.hideConfig();
      return;
    }

    const dialog = new BaseDialog(bundleGet('editmessage', 'Edit Message'));
    dialog.setFillParent(false);

    // Java uses a multiline TextArea (380x160, newline filter ≤ maxNewlines=10).
    // No TextArea widget in this port: a single-line TextField with the exact
    // maxTextLength cap (MessageBlock.maxTextLength, default 220).
    const a = dialog.cont
      .field(build.message.toString().replace(/\r/g, '\n'), () => {})
      .size(380, 160)
      .get();
    a.setMaxLength(build.maxTextLength);

    dialog.cont.row();
    dialog.cont.label(() => `${a.getText().length} / ${build.maxTextLength}`).color(Color.lightGray);

    dialog.buttons.button(bundleGet('ok', 'OK'), () => {
      if (a.getText() !== build.message.toString()) build.configure(a.getText());
      dialog.hide();
    }).size(130, 60);

    dialog.update(() => {
      // Java L144-148: hide when tile.build != this (destroyed/replaced).
      if (!build.isValid()) dialog.hide();
    });
    dialog.closeOnBack();
    dialog.show();

    // Java calls deselect() here (→ config.hideConfig()); our Building.deselect
    // is a UI-wave stub, so call the fragment directly.
    blockConfig.hideConfig();
  }).size(40);
}

/**
 * LogicBlock.java L741-743 buildConfiguration: `table.button(Icon.pencil,
 * Styles.cleari, this::showEditDialog).size(40)` — showEditDialog opens the
 * ui.logic code editor (ui/dialogs-logic.ts; the opener there is installed by
 * the showLogicDialog import above).
 */
function buildLogicConfig(table: Table, build: LogicBuild): void {
  table.button(Icon.pencil, Styles.cleari, () => {
    showLogicDialog(build);
  }).size(40);
}

// ---------------------------------------------------------------------------
// BlockConfigFragment (mindustry.ui.fragments.BlockConfigFragment.java)
// ---------------------------------------------------------------------------

class BlockConfigFragment {
  private readonly table = new Table();
  private selected: Building | null = null;

  /**
   * Manual Actions port — Java:
   *   show:  scaleTo(0,1), visible(true), scaleTo(1,1, 0.07f, Interp.pow3Out)
   *   hide:  scaleTo(0,1, 0.06f, Interp.pow3Out), visible(false)
   * Durations in ticks (Time.delta is tick units: 60 = 1s).
   */
  private anim: { t: number; dur: number; closing: boolean; from: number } | null = null;

  build(parent: Group): void {
    this.table.name = 'config';
    this.table.visible = false;
    parent.addChild(this.table);

    Events.on(ResetEvent, () => this.forceHide());

    // Java InputHandler.add L2263: `planConfig.build(group)` — invoked right
    // after config.build(group), on the SAME parent group (hud.ts calls only
    // blockConfig.build; wiring it here keeps the Java child order
    // inv → config → planConfig without touching hud.ts, which A4 owns).
    planConfig.build(parent);
  }

  forceHide(): void {
    this.table.visible = false;
    this.selected = null;
    this.anim = null;
    this.table.setScale(1, 1);
  }

  isShown(): boolean {
    return this.table.visible && this.selected != null;
  }

  getSelected(): Building | null {
    return this.selected;
  }

  showConfig(tile: Building): void {
    if (this.selected != null) this.selected.onConfigureClosed();
    if (tile.configTapped()) {
      this.selected = tile;

      this.table.visible = true;
      this.table.clear();
      this.table.background(null);
      buildConfiguration(this.table, tile);
      this.table.pack();
      this.table.setTransform(true);
      // Actions.scaleTo(0f, 1f) → then the open tween (see tickAnim).
      this.table.setScale(0, 1);
      this.anim = { t: 0, dur: 0.07 * 60, closing: false, from: 0 };

      this.table.update(() => {
        // (port) advance the scale tween every act, before the Java checks.
        this.tickAnim();

        if (this.selected != null && this.selected.shouldHideConfigure(Vars.player as unknown as PlayerRef)) {
          this.hideConfig();
          return;
        }

        this.table.setOrigin(Align.center);

        const sel = this.selected;
        if (sel == null || sel.block == null || sel.block.isAir() || !sel.isValid()) {
          // Java re-calls hideConfig() here every frame (re-adding the actions);
          // the closing-tween guard prevents the restart — same visual result.
          if (this.anim == null || !this.anim.closing) this.hideConfig();
        } else {
          this.updateTableAlign(sel, this.table);
        }
      });
    }
  }

  hasConfigMouse(): boolean {
    const e = Core.scene != null ? Core.scene.getHoverElement() : null;
    return e != null && (e === this.table || e.isDescendantOf(this.table));
  }

  hideConfig(): void {
    if (this.selected != null) this.selected.onConfigureClosed();
    this.selected = null;
    if (this.table.visible) {
      // Actions.scaleTo(0f, 1f, 0.06f, Interp.pow3Out), Actions.visible(false)
      this.anim = { t: 0, dur: 0.06 * 60, closing: true, from: this.table.scaleX };
    } else {
      this.anim = null;
    }
  }

  /**
   * BuildingComp.updateTableAlign (L1683): position the table at the tapped
   * building's screen position, top-aligned just above the block.
   */
  private updateTableAlign(build: Building, table: Table): void {
    // Core.input.mouseScreen(x, y - block.size*tilesize/2 - 1) — worldToScreen
    // is the port's exact equivalent (top-left origin screen pixels).
    const pos = renderer.worldToScreen(build.x, build.y - build.block!.size * Vars.tilesize / 2 - 1);
    // Java: pos.x - Core.scene.marginLeft, pos.y - Core.scene.marginBottom
    // (BuildingComp.java L1685) — worldToScreen is FULL-screen coords, the
    // table lives in the inset root. Y-flip: Java y-up subtracts marginBottom;
    // the port's y-down root offset is marginTop (W19-B3 R4 — margins were
    // previously hard 0, see safemargins.ts).
    const scene = Core.scene;
    const ml = scene !== null ? scene.marginLeft : 0;
    const mt = scene !== null ? scene.marginTop : 0;
    table.setPosition(pos.x - ml, pos.y - mt, Align.top);
  }

  /** Drives the Java scaleTo actions from the table's act/update. */
  private tickAnim(): void {
    const anim = this.anim;
    if (anim == null) return;
    anim.t = Math.min(anim.t + Time.delta, anim.dur);
    const p = anim.dur <= 0 ? 1 : anim.t / anim.dur;
    const e = pow3Out(p);
    if (anim.closing) {
      this.table.setScale(anim.from * (1 - e), 1);
      if (p >= 1) {
        this.table.visible = false;
        this.anim = null;
        this.table.setScale(1, 1);
      }
    } else {
      this.table.setScale(e, 1);
      if (p >= 1) this.anim = null;
    }
  }
}

/** The singleton fragment (Java: control.input.config / ui.configfrag). */
export const blockConfig = new BlockConfigFragment();

// ---------------------------------------------------------------------------
// PlanConfigFragment (mindustry.ui.fragments.PlanConfigFragment.java, whole
// file L23-83 — "Displays the configuration UI for build plans before they
// have been placed. Shamelessly stolen from Foo's Client.")
// ---------------------------------------------------------------------------

/**
 * The input-handler state the fragment's update guard reads (Java
 * `control.input.selectPlans` / `player.dead()` / `player.unit().plans()`).
 * Provided by inputhandler.ts (same provider pattern as
 * fogRenderer.cameraProvider — blockconfig.ts cannot import inputhandler at
 * runtime without a cycle).
 */
export interface PlanConfigInputSource {
  /** Java player.unit().plans() (the port's player build queue). */
  readonly plans: readonly BuildPlan[];
  /** Java InputHandler.selectPlans (schematic placement ghosts). */
  readonly selectPlans: readonly BuildPlan[];
  /** Java player.dead(). */
  playerDead(): boolean;
}

/**
 * Java Block.getPlanConfigs dispatch (Block.java default = EMPTY; overrides:
 * PayloadSource L72-75, PayloadRouter L49-52, Constructor L50-52,
 * UnitFactory L199-205). Returns the selectable plan-config options.
 */
function getPlanConfigs(block: Block, options: Selectable[]): void {
  if (block instanceof PayloadSourceBlock) {
    // PayloadSource.java L72-75: blocks.select(canProduce) + units.select(canProduce).
    for (const b of content.byType(ContentType.block) as Block[]) {
      if (canProduceBlock(b, block)) options.push(b);
    }
    for (const t of content.byType(ContentType.unit) as UnitType[]) {
      if (canProduceUnit(t)) options.push(t);
    }
  } else if (block instanceof PayloadRouterBlock) {
    // PayloadRouter.java L49-52: blocks.select(canSort) + units.select(canSort).
    for (const b of content.byType(ContentType.block) as Block[]) {
      if (canSortBlock(b, block)) options.push(b);
    }
    for (const t of content.byType(ContentType.unit) as UnitType[]) {
      if (canSortUnit(t)) options.push(t);
    }
  } else if (block instanceof ConstructorBlockDef) {
    // Constructor.java L50-52: blocks.select(this::canProduce).
    // canProduce (L54-56): visible, minBlockSize <= size <= maxBlockSize,
    // not a core, not banned, environmentBuildable, (filter empty or contains).
    const filter = block.filter;
    for (const b of content.byType(ContentType.block) as Block[]) {
      if (b.isVisible() && b.size >= block.minBlockSize && b.size <= block.maxBlockSize &&
        !(b instanceof CoreBlockDef) && !state.rules.isBannedBlock(b.name) &&
        b.environmentBuildable() && (filter.length === 0 || filter.includes(b.name))) {
        options.push(b);
      }
    }
  } else if (block instanceof UnitFactoryBlock) {
    // UnitFactory.java L199-205: every non-banned plan unit.
    for (const plan of block.plans) {
      const unit = content.getByName(ContentType.unit, plan.unit) as UnitType | null;
      if (unit != null && !state.rules.isBannedUnit(unit.name)) options.push(unit);
    }
  }
  // else: Java Block.getPlanConfigs default — empty (no plan config).
}

class PlanConfigFragment {
  private readonly table = new Table();
  private selected: BuildPlan | null = null;

  /** inputhandler.ts wires this (Java control.input.* reads in the guard). */
  inputSource: PlanConfigInputSource | null = null;

  /** Same manual Actions port as BlockConfigFragment (show 0.07s / hide 0.06s). */
  private anim: { t: number; dur: number; closing: boolean; from: number } | null = null;

  /** Java PlanConfigFragment.build (L27-32). */
  build(parent: Group): void {
    this.table.visible = false;
    parent.addChild(this.table);

    Events.on(ResetEvent, () => this.forceHide());
  }

  /** Java PlanConfigFragment.showConfig (L34-72). */
  showConfig(plan: BuildPlan): void {
    if (this.selected === plan || plan.block === null) {
      this.hide();
      return;
    }
    const block = plan.block;
    if (!block.configurable) return;
    this.selected = plan;
    this.table.clear();

    const options: Selectable[] = [];
    getPlanConfigs(block, options);

    if (options.length === 0) return;

    // Java L49-57: ItemSelection.buildTable(table, options, holder, consumer,
    //   block.selectionRows, block.selectionColumns) — closeSelect defaults
    //   true (ItemSelection.java 7-arg overload → buildTable(null, ..., true,
    //   rows, columns)), so tapping a button ALSO hides the BLOCK config.
    ItemSelection.buildTable(
      this.table, options,
      (): Selectable | null => {
        // Java: selected != null ? (selected.config instanceof UnlockableContent c ? c : null) : null
        const sel = this.selected;
        const cfg = sel != null ? sel.config : null;
        return cfg != null && typeof (cfg as Selectable).contentType === 'number' ? (cfg as Selectable) : null;
      },
      (content) => {
        // Java: selected.config = content; hide();
        if (this.selected != null) this.selected.config = content;
        this.hide();
      },
      block.selectionRows, block.selectionColumns,
    );
    this.table.pack();
    this.table.setTransform(true);
    this.table.visible = true;
    // Actions.scaleTo(0,1), Actions.visible(true), scaleTo(1,1, 0.07, pow3Out)
    this.table.setScale(0, 1);
    this.anim = { t: 0, dur: 0.07 * 60, closing: false, from: 0 };

    this.table.update(() => {
      this.tickAnim();
      this.table.setOrigin(Align.center);

      // Java L65-68: hide when the plan finished or left both plan lists
      // (selectPlans / player.unit().plans) — unless the player is dead.
      const src = this.inputSource;
      const keep = src != null &&
        (src.selectPlans.includes(plan) || src.playerDead() || src.plans.includes(plan));
      if (plan.isDone() || !keep) {
        // (Java re-calls hide() every frame here; the closing-tween guard
        // keeps the 0.06s exit from restarting — same visual result.)
        if (this.anim == null || !this.anim.closing) this.hide();
        return;
      }

      // Java L69-70: mouseScreen(plan.drawx(), plan.drawy() - size*ts/2 - 1)
      // — drawx/drawy = tile*tilesize + block.offset (BuildPlan.java L142-147).
      const pos = renderer.worldToScreen(
        plan.x * Vars.tilesize + block.offset,
        plan.y * Vars.tilesize + block.offset - block.size * Vars.tilesize / 2 - 1,
      );
      this.table.setPosition(pos.x, pos.y, Align.top);
    });
  }

  /** Java forceHide (L74-77). */
  forceHide(): void {
    this.table.visible = false;
    this.selected = null;
    this.anim = null;
    this.table.setScale(1, 1);
  }

  /** Java hide (L79-82): scaleTo(0,1, 0.06, pow3Out) + visible(false). */
  hide(): void {
    this.selected = null;
    if (this.table.visible) {
      this.anim = { t: 0, dur: 0.06 * 60, closing: true, from: this.table.scaleX };
    } else {
      this.anim = null;
    }
  }

  /** Drives the Java scaleTo actions from the table's act/update. */
  private tickAnim(): void {
    const anim = this.anim;
    if (anim == null) return;
    anim.t = Math.min(anim.t + Time.delta, anim.dur);
    const p = anim.dur <= 0 ? 1 : anim.t / anim.dur;
    const e = pow3Out(p);
    if (anim.closing) {
      this.table.setScale(anim.from * (1 - e), 1);
      if (p >= 1) {
        this.table.visible = false;
        this.anim = null;
        this.table.setScale(1, 1);
      }
    } else {
      this.table.setScale(e, 1);
      if (p >= 1) this.anim = null;
    }
  }
}

/** The plan-config singleton (Java: control.input.planConfig). */
export const planConfig = new PlanConfigFragment();
