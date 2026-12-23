/**
 * BlockInventoryFragment — 1:1 port of
 * mindustry/ui/fragments/BlockInventoryFragment.java (v159.7).
 *
 * The floating "block contents" panel: tapping a non-configurable synthetic
 * building with items (core / factory / drill / conveyor / unloader …) shows a
 * small 3-column grid of its stored item icons + amounts next to the block's
 * top-right corner (InputHandler.tileTapped L2016-2022 → inv.showFor(build)).
 * Clicking an icon withdraws the whole stack into the player unit; HOLDING an
 * icon withdraws one item per 20 ticks (holdWithdraw); entries whose item ran
 * out shrink away after 120 ticks (holdShrink) and the panel hides when the
 * building empties for holdShrink ticks.
 *
 * Java wiring mirrored by this port:
 *   InputHandler.java L122-134 — `public final BlockInventoryFragment inv`
 *     (constructed in the InputHandler ctor).
 *   InputHandler.java L2261 — `inv.build(group)` (the input group, inserted
 *     into ui.hudGroup BEFORE "overlaymarker"; hud.ts wires build() next to
 *     blockConfig.build with the same parent).
 *   InputHandler.java L2014-2026 — tileTapped shows/hides it (inputhandler.ts).
 *   BlockInventoryFragment.java L37-39 — hide() on WorldLoadEvent.
 *
 * Port notes (documented deviations):
 *   - `Call.requestBlockSnapshot` (showFor L54) is net-only; skipped offline.
 *   - The Java per-rebuild `table.update(lambda)` is a single update handler
 *     installed once in build() (the lambda body reads the fragment fields,
 *     which is exactly what the captured field accesses in Java evaluate to);
 *     hide() therefore keeps driving its closing scale tween.
 *   - `parent.setTransform(true)` (build L44) is an arc Group flag with an
 *     identity-transform parent here — the port's proven blockconfig pattern
 *     (table.setTransform only) is used instead.
 *   - HandCursorListener (L158-159) uses the port's CSS cursor helpers with
 *     the same `enabled` Boolp gate.
 *   - Durations in ticks (Time.delta is tick units: 60 = 1s), like blockconfig.
 */
import { Core } from '@/game/core';
import { Table, Stack } from '@/game/arc/scene/table';
import type { Group, Element } from '@/game/arc/scene/element';
import { ClickListener, InputListener } from '@/game/arc/scene/element';
import type { InputEvent } from '@/game/arc/scene/element';
import { Image } from '@/game/arc/scene/widgets';
import { TextureRegionDrawable } from '@/game/arc/scene/drawable';
import type { TextureRegion } from '@/game/arc/graphics/region';
import { Align } from '@/game/arc/graphics/font';
import { KeyCode } from '@/game/arc/input/input';
import { SystemCursor, cursor as setCursor, restoreCursor } from '@/game/arc/graphics/cursor';
import { Mathf } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Events, WorldLoadEvent } from '@/game/mindustry/core/events';
import { state } from '@/game/mindustry/core/state';
import { Vars } from '@/game/mindustry/core/vars';
import { content, ContentType } from '@/game/mindustry/core/content';
import type { Item } from '@/game/mindustry/type/types';
import type { Building } from '@/game/mindustry/world/building';
import type { Unit } from '@/game/mindustry/entities/unit';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { Fx } from '@/game/mindustry/entities/effects';
import { UI } from './ui';

/** Java BlockInventoryFragment L27-28 (ticks). */
const holdWithdraw = 20;
const holdShrink = 120;

/** Interp.pow3Out — 1 - (1-t)^3 (arc.math.Interp). */
function pow3Out(t: number): number {
  return 1 - (1 - t) ** 3;
}

/** The local player's unit (Java player.unit()); null/dead = player.dead(). */
function playerUnit(): Unit | null {
  return (Vars.player.unit as unknown as Unit | null) ?? null;
}

/** item.uiIcon lookup (Java Item.loadIcon: '<name>-ui' fallback fullIcon;
 * same chain as hud.ts contentUiIconRegion — inlined to avoid a hud cycle). */
function itemUiIcon(item: Item): TextureRegion | null {
  const atlas = Core.atlas;
  if (atlas === null) return null;
  return atlas.opt(`item-${item.name}-ui`) ?? atlas.opt(`${item.name}-ui`)
    ?? atlas.opt(`${item.name}-full`) ?? atlas.opt(item.name);
}

/**
 * Java InputHandler.requestItem (L495-509) for the offline/local player,
 * with Call.takeItems (L166-176) + transferItemEffect (L160-163 →
 * createItemTransfer L301-306) inlined: guards, withdraw, fly-to-unit FX.
 */
function requestItem(build: Building, item: Item, amount: number, unit: Unit): void {
  // Java L497: interactable + within itemTransferRange + not dead + amount > 0.
  if (!build.interactable(Vars.player.team)
    || !unit.within(build.x, build.y, Vars.itemTransferRange)
    || unit.dead || amount <= 0) return;

  // Java takeItems L169: removed = build.removeStack(item, min(maxAccepted, amount)).
  const removed = build.removeStack(item, Math.min(unit.maxAccepted(item), amount));
  if (removed === 0) return;

  // Java L172: to.addItem(item, removed).
  unit.addItem(item, removed);
  // Java L173-175: clamp(removed/3, 1, 8) delayed transfer effects (int div).
  const fx = Mathf.clamp(Math.trunc(removed / 3), 1, 8);
  for (let j = 0; j < fx; j++) {
    const delay = j * 3;
    Time.run(delay, () => {
      // Java createItemTransfer L302: Fx.itemTransfer.at(x, y, amount, item.color, to).
      Fx.itemTransfer.at(build.x, build.y, 1, item.color, unit);
    });
  }
}

/** Java BlockInventoryFragment.round (L222-231). */
function round(f: number): string {
  f = Math.trunc(f);
  if (f >= 1000000) {
    return Math.trunc(f / 1000000) + '[gray]' + UI.millions;
  } else if (f >= 1000) {
    return Math.trunc(f / 1000) + UI.thousands;
  } else {
    return f + '';
  }
}

class BlockInventoryFragment {
  /** Java L30-35 fields. */
  private readonly table = new Table();
  /** Java field `build` (L31) — renamed `sel` (TS collision with the
   * build(Group) method; blockconfig.ts uses `selected` for the same concept). */
  private sel: Building | null = null;
  private holdTime = 0;
  private emptyTime = 0;
  private holding = false;
  private held = false;
  private shrinkHoldTimes = new Float64Array((content.byType(ContentType.item) as Item[]).length);
  private lastItem: Item | null = null;
  /** item ids shown by the current rebuild (Java's local `container` IntSet,
   * captured by the update lambda — a field so the shared handler can read it). */
  private container = new Set<number>();

  /**
   * Manual Actions port (Java hide L64 / rebuild L214-219):
   *   show:  setScale(0,1), scaleTo(1,1, 0.07f, pow3Out)
   *   hide:  scaleTo(0,1, 0.06f, pow3Out) → clearChildren + visible(false)
   */
  private anim: { t: number; dur: number; closing: boolean; from: number } | null = null;

  constructor() {
    // Java L37-39: instance initializer — hide on world load.
    Events.on(WorldLoadEvent, () => this.hide());
  }

  /** Java build (L41-46). */
  build(parent: Group): void {
    this.table.name = 'inventory';
    this.table.setTransform(true);
    this.table.visible = false; // (port) stays invisible until showFor
    parent.addChild(this.table);
    // (Java installs the per-frame lambda in rebuild(); the port drives both
    // the Java update body and the scale tween from this one handler.)
    this.table.update(() => this.tickUpdate());
  }

  /** Java showFor (L48-59). */
  showFor(t: Building): void {
    if (this.sel === t) {
      this.hide();
      return;
    }
    this.sel = t;
    // Java L54: Call.requestBlockSnapshot(t.pos()) — net/mobile sync, skipped.
    if (this.sel === null || this.sel.block === null || !this.sel.block.isAccessible()
      || this.sel.items === null || this.sel.items.total === 0) {
      return;
    }
    this.rebuild(true);
  }

  /** Java hide (L61-71). */
  hide(): void {
    if (this.sel === null && this.anim === null) return;
    // Java: actions(scaleTo(0,1,0.06,pow3Out), run(clearChildren+listeners+update(null)), visible(false))
    if (this.table.visible) {
      this.anim = { t: 0, dur: 0.06 * 60, closing: true, from: this.table.scaleX };
    } else {
      this.finishHide();
    }
    this.table.touchable = 'disabled';
    this.sel = null;
  }

  /** Java takeItem (L73-87). */
  private takeItem(requested: number): void {
    const build = this.sel;
    if (build === null || !build.canWithdraw()) return;

    // take everything: amount = min(requested, player.unit().maxAccepted(lastItem))
    const unit = playerUnit();
    if (unit === null || unit.dead || this.lastItem === null) return;
    const amount = Math.min(requested, unit.maxAccepted(this.lastItem));

    if (amount > 0) {
      // Java L80: Call.requestItem(player, build, lastItem, amount).
      requestItem(build, this.lastItem, amount, unit);
      this.holding = false;
      this.holdTime = 0;
      this.held = true;
      // (net.client() WithdrawEvent — offline skip)
    }
  }

  /** Java rebuild (L89-220). */
  private rebuild(actions: boolean): void {
    const container = new Set<number>();

    this.holdTime = 0;
    this.emptyTime = 0;
    this.shrinkHoldTimes.fill(0);

    this.table.clearChildren();
    const invRegion = Core.atlas !== null ? Core.atlas.find('inventory') : null;
    this.table.background(invRegion !== null ? new TextureRegionDrawable(invRegion) : null);
    this.table.touchable = 'enabled';
    // (Java L99-140 replaces table.update(...) — the port's shared handler in
    // build() runs the same body every frame; see tickUpdate().)

    const cols = 3;
    let row = 0;

    this.table.margin(4);
    // Java L146: table.defaults().size(8 * 5).pad(4f).
    this.table.defaults().size(8 * 5).pad(4);

    const build = this.sel!;

    if (build.block!.hasItems) {
      const items = content.byType(ContentType.item) as Item[];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (build.items === null || !build.items.has(item)) continue;

        container.add(i);

        // Java L156: !player.dead() && unit.acceptsItem(item) && !paused && within(range)
        const canPick = (): boolean => {
          const unit = playerUnit();
          return unit !== null && !unit.dead && unit.acceptsItem(item)
            && !state.isPaused && unit.within(build.x, build.y, Vars.itemTransferRange);
        };

        // Java L158-159: HandCursorListener with enabled = canPick.
        const image = this.itemImage(itemUiIcon(item), () => {
          const b = this.sel;
          if (b === null || !b.isValid()) return '';
          return round(b.items !== null ? b.items.get(item) : 0);
        });
        image.addListener(new class extends InputListener {
          enter(_e: InputEvent, _x: number, _y: number, pointer: number, _from: Element | null): void {
            if (pointer !== -1 || !canPick()) return;
            setCursor(SystemCursor.hand);
          }
          exit(_e: InputEvent, _x: number, _y: number, pointer: number, _to: Element | null): void {
            if (pointer === -1) restoreCursor();
          }
        }());

        // Java L169: !canPick || build null/invalid/items null/!has(item)
        const validClick = (): boolean => canPick()
          && this.sel !== null && this.sel.isValid()
          && this.sel.items !== null && this.sel.items.has(item);

        // eslint-disable-next-line @typescript-eslint/no-this-alias -- arc-style class listener needs `this` capture (see widgets.ts L610)
        const self = this;
        image.addListener(new class extends ClickListener {
          touchDown(event: InputEvent, x: number, y: number, pointer: number, button: KeyCode | null): boolean {
            self.held = false;
            if (validClick()) {
              self.lastItem = item;
              self.holding = true;
            }
            return super.touchDown(event, x, y, pointer, button);
          }

          clicked(_event: InputEvent, _x: number, _y: number): void {
            if (!validClick() || self.held) return;

            // take all
            const b = self.sel;
            if (b === null || b.items === null) return;
            self.lastItem = item;
            self.takeItem(b.items.get(item));
          }

          touchUp(event: InputEvent, x: number, y: number, pointer: number, button: KeyCode | null): void {
            super.touchUp(event, x, y, pointer, button);

            self.holding = false;
            self.lastItem = null;
          }
        }());
        this.table.add(image);

        // Java L202: if(row++ % cols == cols - 1) table.row();
        if (row++ % cols === cols - 1) this.table.row();
      }
    }

    this.container = container;

    if (row === 0) {
      this.table.setSize(0, 0);
    }

    this.updateTablePosition();

    this.table.visible = true;

    if (actions) {
      this.table.setScale(0, 1);
      this.anim = { t: 0, dur: 0.07 * 60, closing: false, from: 0 };
    } else {
      this.table.setScale(1, 1);
      this.anim = null;
    }
  }

  /** Java update lambda body (L99-140) + the manual Actions port. */
  private tickUpdate(): void {
    this.tickAnim();

    const build = this.sel;
    if (build === null) return;

    // Java L101: menu / null / invalid / inaccessible / empty-too-long → hide.
    if (state.isMenu || !build.isValid() || build.block === null
      || !build.block.isAccessible() || this.emptyTime >= holdShrink) {
      this.hide();
      return;
    }

    // Java L104-108.
    if (build.items !== null && build.items.total === 0) {
      this.emptyTime += Time.delta;
    } else {
      this.emptyTime = 0;
    }

    // Java L110-115: take one when held.
    if (this.holding && this.lastItem !== null && (this.holdTime += Time.delta) >= holdWithdraw) {
      this.holdTime = 0;

      this.takeItem(1);
    }

    this.updateTablePosition();
    // Java L118-134: shrink-away bookkeeping for shown-but-empty item cells.
    if (build.block.hasItems) {
      let dirty = false;
      const items = content.byType(ContentType.item) as Item[];
      if (this.shrinkHoldTimes.length !== items.length) {
        this.shrinkHoldTimes = new Float64Array(items.length);
      }

      for (let i = 0; i < items.length; i++) {
        const has = build.items !== null && build.items.has(items[i]);
        const had = this.container.has(i);
        if (has) {
          this.shrinkHoldTimes[i] = 0;
          dirty = dirty || !had;
        } else if (had) {
          this.shrinkHoldTimes[i] += Time.delta;
          dirty = dirty || this.shrinkHoldTimes[i] >= holdShrink;
        }
      }
      if (dirty) this.rebuild(false);
    }

    // Java L136-138.
    if (this.table.getChildren().length === 0) {
      this.hide();
    }
  }

  /** Java updateTablePosition (L233-237). */
  private updateTablePosition(): void {
    const build = this.sel;
    if (build === null || build.block === null) return;
    // Java L234: Core.input.mouseScreen(x + size*ts/2, y + size*ts/2) — the
    // port's worldToScreen is the exact top-left-origin equivalent.
    const v = renderer.worldToScreen(
      build.x + build.block.size * Vars.tilesize / 2,
      build.y + build.block.size * Vars.tilesize / 2,
    );
    this.table.pack();
    // Java L236: `setPosition(v.x - marginLeft, v.y - marginBottom)` — the
    // worldToScreen result is FULL-screen coords while the table's parent
    // chain lives in the inset root, so the margins are subtracted. Y-axis
    // flip: Java's y-up subtracts marginBottom (root offset is bottom);
    // the port's y-down root offset is marginTop (scene.ts act L143-146).
    // W19-B3 R4: margins were previously hard 0 — now real (safemargins.ts).
    const scene = Core.scene;
    const ml = scene !== null ? scene.marginLeft : 0;
    const mt = scene !== null ? scene.marginTop : 0;
    this.table.setPosition(v.x - ml, v.y - mt, Align.topLeft);
  }

  /** Java itemImage (L239-248). */
  private itemImage(region: TextureRegion | null, text: () => string): Element {
    const stack = new Stack();

    const t = new Table();
    t.left().bottom();
    t.label(text);

    stack.add(region !== null ? new Image(region) : new Image());
    stack.add(t);
    return stack;
  }

  /** Drives the Java scaleTo actions from the table's update. */
  private tickAnim(): void {
    const anim = this.anim;
    if (anim === null) return;
    anim.t = Math.min(anim.t + Time.delta, anim.dur);
    const p = anim.dur <= 0 ? 1 : anim.t / anim.dur;
    const e = pow3Out(p);
    if (anim.closing) {
      this.table.setScale(anim.from * (1 - e), 1);
      if (p >= 1) {
        this.finishHide();
        this.anim = null;
      }
    } else {
      this.table.setScale(e, 1);
      if (p >= 1) this.anim = null;
    }
  }

  /** Java hide()'s action tail: clearChildren + clearListeners + update(null) + visible(false). */
  private finishHide(): void {
    this.table.clearChildren();
    this.table.clearListeners();
    this.table.visible = false;
    this.table.setScale(1, 1);
    this.container.clear();
  }
}

/** The singleton fragment (Java: control.input.inv / ui.invfrag). */
export const blockInv = new BlockInventoryFragment();
