/**
 * ui/mobileui.ts — W14-M2: mobile UI, 1:1 with Java Mindustry mobile (v159.7).
 *
 * Java sources mirrored (line-precise):
 *   mindustry/ui/fragments/HudFragment.java L360-449 — the `if(mobile){}`
 *     overlaymarker branch: portrait "paused" label + the "mobile buttons"
 *     row (menu / flip / schematics / pause / chat-research-database).
 *   mindustry/input/MobileInput.java L192-268 — buildPlacementUI (the
 *     inputTable row inside the bottom build bar): hammer (break mode),
 *     diagonal swap, rotate/schematic-mode, confirm placement.
 *   mindustry/input/MobileInput.java L270-276 — showCancel()/hasSchematic().
 *   mindustry/input/MobileInput.java L279-344 — buildUI overlays: the
 *     bottom-left cancel/pause-building pair, the @command / @command.queue
 *     buttons and the schematic flip/rotate/save table.
 *   mindustry/input/InputHandler.java L1534-1557 — showSchematicSave().
 *   arc/scene/ui/layout/Spacer.java — provider-driven spacer (act() poll).
 *
 * Everything here is behind `Vars.mobile` — desktop output is untouched
 * (callers gate the build; nothing in this module mutates shared state when
 * Vars.mobile is false — the only global side effect, Scl, is set from
 * styles.ts, also mobile-gated).
 *
 * Port notes (documented deviations):
 *   - W19-B3 R4 UPDATE: Core.scene.margin* now EXIST (ui/safemargins.ts —
 *     Java UI.updateMargins L257-271), and the two "for better inset visuals"
 *     rects below are ported (HudFragment L361-368, MobileInput L318-322).
 *   - No console fragment / net play: the flip button always toggles the HUD
 *     (Java: console setting → terminal icon + consolefrag.toggleMobile),
 *     the pause button is always the pause-state toggle (Java: net.active()
 *     → player list), and the chat button is research (campaign) / database
 *     (Java: net.active() && mobile → chat toggle).
 *   - W14-M1's input/mobileinput.ts owns the gesture state; this module only
 *     READS it (block/mode/rotation/selectPlans/lastSchematic/isBuilding are
 *     public on InputHandlerImpl, schematicMode/rebuildMode/queueCommandMode/
 *     removals + toggleBreakMode/confirmPressed/cancelPressed/
 *     toggleCommandMode are public on MobileInput) and drives it exactly like
 *     the Java button lambdas do. M1's own minimal button slice is disabled
 *     via the report patch (globalThis.__W14M2_POLISHED_MOBILE_UI__).
 */
import { Core } from '@/game/core';
import { Element, Group } from '@/game/arc/scene/element';
import type { Touchable } from '@/game/arc/scene/element';
import { Table, WidgetGroup } from '@/game/arc/scene/table';
import type { Cell } from '@/game/arc/scene/table';
import { ImageButton, Label, TextField, Image, openOsTextInput } from '@/game/arc/scene/widgets';
import { requestText } from '@/game/platform/textinput';
import { Dialog } from '@/game/arc/scene/dialog';
import { Color } from '@/game/arc/graphics/color';
import { Draw } from '@/game/arc/graphics/batch';
import { Align } from '@/game/arc/graphics/font';
import { Mathf, Scl } from '@/game/arc/util/math';
import { settings as sharedSettings } from '@/game/arc/settings';
import type { Settings } from '@/game/arc/settings';
import { state, State } from '@/game/mindustry/core/state';
import { Events, SchematicCreateEvent } from '@/game/mindustry/core/events';
import { Vars } from '@/game/mindustry/core/vars';
import { control as inputControl, PlaceMode } from '@/game/mindustry/input/inputhandler';
import type { MobileInput } from '@/game/mindustry/input/mobileinput';
import type { Schematic } from './dialogs-schematics';
import {
  schematicsAdd, schematicsFindByName, schematicsOverwrite, schematicsShowInfo,
} from './dialogs-schematics';
import { Styles, Pal } from './styles';
import { Icon } from './icons';
import { UI, buttonOf, labelStyle } from './ui';
import { showConfirmDialog } from './dialogs';

// ---------------------------------------------------------------------------
// Boot-time mobile UI scale (arc Scl.java) + polished-UI flag
// ---------------------------------------------------------------------------

/**
 * W14-M2b: set at module init (long before any world load / input begin), so
 * input/mobileinput.ts's minimal placement-UI slice can detect the polished
 * Java-1:1 UI built here (wired from hud.ts) and skip itself — applied via
 * the mobileinput.ts report patch (see W14-M2b.md).
 */
(globalThis as { __W14M2_POLISHED_MOBILE_UI__?: boolean }).__W14M2_POLISHED_MOBILE_UI__ = true;

/**
 * Mobile UI density scaling — arc Scl.java L20-34, mobile branch:
 *   `scl = max(round((density/1.5 + addition)/0.5)*0.5, 1) * product`
 * with addition=0 (Scl.setAddition never called in vanilla) and product=1
 * (Java Vars.java L516 multiplies the "uiscale" setting — default 100 → 1.0;
 * the port has no UI-scale setting yet). density = window.devicePixelRatio
 * (Java: Core.graphics.getDensity()). Desktop/web branch is `scl = product`
 * (= 1) — NOT applied here, so desktop Scl stays exactly 1 and desktop
 * output is pixel-identical (W14-R4 risk R5).
 *
 * W15-P2 (W15-R3b CRITICAL #1): the Java formula is applied to the
 * PHYSICAL-pixel space (Android surface px); the port's whole UI/scene space
 * is CSS px (= physical/dpr — webapp.ts graphics.setSize, input.ts), so the
 * result is divided by dpr. dpr 1 → Scl 1 (desktop/B1-verified dpr-1 runs
 * unchanged); dpr 2 → 0.75; dpr 3 → 0.667 — same on-screen fractions as
 * vanilla (dialog widths fit, world zoom ≈17 tiles on a 390-CSS-px phone).
 *
 * Java Fonts.java L249/254 also multiplies the font raster size/borderWidth
 * by Scl — Font raster ×Scl landed (W15-M2b, font.ts ctor + ui.ts iconLarge
 * unscaled) — glyph rasters are Scl-scaled on mobile.
 */
export function applyMobileScl(): void {
  if (!Vars.mobile) return;
  const dpr = typeof window !== 'undefined' && window.devicePixelRatio > 0
    ? window.devicePixelRatio : 1;
  Scl.set(Math.max(Math.round((dpr / 1.5) / 0.5) * 0.5, 1) / dpr); // /dpr: CSS-px space ≡ Java physical/dpr
}

// Module-init: evaluated during the hud.ts → mobileui.ts import chain, i.e.
// before ANY UI is constructed (UI.init) and before the first world load —
// the earliest point this module can guarantee. (The core/vars.ts report
// patch re-applies the same formula even earlier, before graphics/renderer.ts
// module-eval reads `targetscale` — see W14-M2b.md remaining-work patches.)
applyMobileScl();

function bundleGet(key: string): string {
  const b = Core.bundle;
  if (b == null) return key;
  return b.has(key) ? b.get(key) : key;
}

/** Mindustry's Core.settings equivalent (see core/vars.ts appSettings). */
function appSettings(): Settings {
  return (Core.settings as Settings | null) ?? sharedSettings;
}

/** arc Table.fill(cons) — full-parent table added to the group. */
function fillTable(parent: Group, cons?: (t: Table) => void): Table {
  const table = new Table();
  table.setFillParent(true);
  parent.addChild(table);
  cons?.(table);
  return table;
}

// ---------------------------------------------------------------------------
// Shared mobile state helpers
// ---------------------------------------------------------------------------

/** Java Core.graphics.isPortrait() — height > width. */
export function isPortrait(): boolean {
  const g = Core.graphics;
  return g != null && g.height > g.width;
}

/** Java HudFragment.java L41 — mobile button cell size. */
const dsize = 65;

/** The active MobileInput (Java control.input in mobile mode); null = desktop. */
function mobileInput(): MobileInput | null {
  return inputControl.input.mobileInput;
}

/**
 * Java MobileInput.showCancel (L270-272) — the cancel/pause row's visibility.
 * Delegates to W14-M1's MobileInput when active; the fallback covers a
 * forced-mobile session that somehow has no gesture controller yet.
 *
 * W17-A2 (R9-35 root cause): reads control.input.mobileInput LIVE on every
 * call. These helpers run from per-frame visible()/checked() providers and
 * Java's equivalents reference `control.input` at evaluation time — the port
 * previously captured a `MobileInput | null` ONCE at UI-init build time (the
 * instance only exists after InputHandler.begin() runs on the first world
 * load, inputhandler.ts L576-579), freezing null into every closure below and
 * turning the ✗ cancel button into a permanent no-op ("R9-35: abandon-changes
 * button does nothing").
 */
function showCancel(): boolean {
  const mi = mobileInput();
  if (mi != null) return mi.showCancel();
  const impl = inputControl.input;
  const unit = impl.playerUnit();
  return unit != null && !unit.dead
    && (impl.plans.length > 0 || impl.block != null || impl.mode === PlaceMode.breaking
      || impl.selectPlans.length > 0);
}

/** Java MobileInput.hasSchematic (L274-276). Live read — see showCancel(). */
function hasSchematic(): boolean {
  const mi = mobileInput();
  if (mi != null) return mi.hasSchematic();
  return inputControl.input.lastSchematic != null && inputControl.input.selectPlans.length > 0;
}

// ---------------------------------------------------------------------------
// HudFragment mobile branch (HudFragment.java L360-449)
// ---------------------------------------------------------------------------

/**
 * The `if(mobile){}` block of the "menu at top left" overlaymarker table:
 * the portrait paused label + the "mobile buttons" row, both above the wave
 * stack. `hud` is the HudFragment (Java toggleMenus flips `shown`).
 * Java: HudFragment.java L360-449.
 */
export function buildMobileHudButtons(cont: Table, hud: { shown: boolean }): void {
  // Java L361-367 — "for better inset visuals": paint the TOP safe-area strip
  // with Tex.paneRight above the buttons. Y-axis flip: Java (y-up) draws
  // [y, y+marginTop] where y = root-area top = screenH-marginTop → the gutter
  // ABOVE the root area; the port (y-down) draws [y-marginTop, y] where y =
  // root-area top = marginTop → the gutter [0, marginTop]. Zero height when
  // there is no notch (marginTop == 0 → draws nothing, like Java).
  cont.rect((batch, x, y, w) => {
    const scene = Core.scene;
    if (scene !== null && scene.marginTop > 0) {
      Draw.color(); // Java L364: reset to white before the pane texture
      Styles.paneRight.draw(batch, x, y - scene.marginTop, w, scene.marginTop);
    }
  }).fillX().row();

  // paused in portrait mode (Java L370-372) — the landscape "paused" banner
  // (HudFragment.java L290) hides on mobile portrait, this label replaces it.
  const portraitCell = cont.label(() => bundleGet(state.gameOver && state.isCampaign ? 'sector.curlost' : 'paused'));
  labelStyle(portraitCell, Styles.outlineLabel);
  const portraitLabel = portraitCell.get();
  if (portraitLabel instanceof Label) portraitLabel.setAlignment(Align.center, Align.center);
  portraitCell
    .visible(() => state.isPaused && hud.shown && isPortrait())
    .touchable('disabled' as Touchable)
    .height(20)
    .padTop(-40)
    .fillX();
  cont.row();

  // "mobile buttons" (Java L374-446)
  cont.table((select) => {
    select.name = 'mobile buttons';
    select.left();
    select.defaults().size(dsize).left();
    select.background(Styles.black6);

    const style = Styles.clearNonei;

    // Java L386: menu button → ui.paused.show()
    select.button(Icon.menu ?? null, style, () => UI.paused.show()).name('menu');

    // Java L387-400: flip button — console setting would swap in the mobile
    // console; without it this is always toggleMenus() (shown = !shown), with
    // the up/down chevron showing the HUD state.
    const flipCell = select.button(Icon.upOpen ?? null, style, () => {
      // Java toggleMenus (HudFragment.java): shown = !shown
      hud.shown = !hud.shown;
    });
    flipCell.update((i) => {
      i.getStyle()!.imageUp = hud.shown ? Icon.downOpen : Icon.upOpen;
    });
    flipCell.get().name = 'flip';

    // Java L403-404: schematics button → ui.schematics.show()
    select.button(Icon.paste ?? null, style, () => UI.schematics.show()).name('schematics');

    // Java L406-419: pause button — net.active() would open the player list;
    // singleplayer: toggle pause state. Icon swaps play/pause; disabled while
    // pauseDisabled or after a campaign game-over.
    select.button(Icon.pause ?? null, style, () => {
      if (!state.rules.pauseDisabled) {
        state.set(state.isPaused ? State.playing : State.paused);
      }
    }).name('pause').update((i) => {
      i.setDisabled(state.rules.pauseDisabled || (state.isCampaign && state.afterGameOver));
      i.getStyle()!.imageUp = state.isPaused ? Icon.play : Icon.pause;
    });

    // Java L422-433: chat button — net+mobile → chat toggle; campaign →
    // research; else database. Icon mirrors the action.
    select.button(Icon.chat ?? null, style, () => {
      if (state.isCampaign) {
        UI.research.show();
      } else {
        UI.database.show();
      }
    }).name('chat').update((i) => {
      i.getStyle()!.imageUp = state.isCampaign ? Icon.tree : Icon.book;
    });

    // Java L435: trailing gray divider
    select.image().color(Pal.gray).width(4).fillY();
  });

  cont.row();
  // Java L448: 4px gray divider below the mobile buttons
  cont.image().height(4).color(Pal.gray).fillX();
  cont.row();
}

// ---------------------------------------------------------------------------
// MobileInput.buildPlacementUI (MobileInput.java L192-268)
// ---------------------------------------------------------------------------

/**
 * The mobile inputTable row (inside the bottom build bar, where the desktop
 * bar shows schematics/database/research/planet). Java:
 * MobileInput.java L192-268. Drives W14-M1's MobileInput state.
 */
export function buildMobilePlacementUI(table: Table): void {
  // Java L193: table.left().margin(0f).defaults().size(48f);
  table.left().margin(0);
  table.defaults().size(48);

  // `impl` (the InputHandler) is a boot-stable singleton, but `mobileInput`
  // is created LAZILY in InputHandler.begin() on the first world load — so
  // every closure below resolves it LIVE at click/update time (Java rebuilds
  // this whole table per world load via InputHandler.add L2243-2251; the port
  // builds it once — W17-A2, R9-35: a boot-time null capture made the
  // confirm/schematic buttons dead in-game before the placement fragment's
  // first PlayEvent rebuild).
  const impl = inputControl.input;

  // Java L195-200: hammer — toggle break mode.
  table.button(Icon.hammer ?? null, Styles.clearNoneTogglei, () => {
    // Java: mode = mode == breaking ? (block == null ? none : placing) : breaking; lastBlock = block;
    impl.mode = impl.mode === PlaceMode.breaking
      ? (impl.block === null ? PlaceMode.none : PlaceMode.placing)
      : PlaceMode.breaking;
    const mi = mobileInput();
    if (mi != null) (mi as unknown as { lastBlock: Block | null }).lastBlock = impl.block;
  }).update((l) => l.setChecked(impl.mode === PlaceMode.breaking)).name('breakmode');

  // Java L203-206: diagonal swap — flips the "swapdiagonal" setting
  // (arc Settings default FALSE; SettingsMenuDialog L567 forces false on
  // desktop — W15-M1 Remaining #2 / F7 leftover).
  table.button(Icon.diagonal ?? null, Styles.clearNoneTogglei, () => {
    appSettings().put('swapdiagonal', !appSettings().getBool('swapdiagonal', false));
  }).update((l) => l.setChecked(appSettings().getBool('swapdiagonal', false)));

  // Java L209-224: rotate — rotatable block → rotate; else schematic mode.
  table.button(Icon.right ?? null, Styles.clearNoneTogglei, () => {
    if (impl.block !== null && impl.block.rotate) {
      // Java: rotation = Mathf.mod(rotation + 1, 4);
      impl.rotation = Mathf.mod(impl.rotation + 1, 4);
    } else {
      const mi = mobileInput();
      if (mi != null) {
        // Java L215-222: schematicMode = !schematicMode; on → clear block/mode,
        // off → rebuildMode = false.
        mi.schematicMode = !mi.schematicMode;
        if (mi.schematicMode) {
          impl.block = null;
          impl.mode = PlaceMode.none;
        } else {
          mi.rebuildMode = false;
        }
      }
    }
  }).update((i) => {
    // Java L218-223: arrow icon rotates with the placement rotation; the copy
    // icon is checked while schematic mode is active.
    // W17-A2 (R9-2, cross-task from W17-A1): NEGATED. Java
    // MobileInput.java L221 `setRotationOrigin(rotation*90, Align.center)`
    // rotates CCW in arc's y-UP scene; the port's scene is y-DOWN
    // (scene.ts draw()), so an un-negated positive Image.rotation renders CW
    // — at rotations 1/3 the button arrow pointed OPPOSITE of the placed
    // rotation. Reference impl: mobileinput.ts L1300-1313 (A1's minimal-UI
    // fallback); precedent: dialogs-schematics.ts L1012 negates Java CCW
    // rotations for the same scene.
    const arrow = impl.block !== null && impl.block.rotate;
    const img = i.getImage();
    img.setOrigin(Align.center);
    img.rotation = !arrow ? 0 : -(impl.rotation * 90);
    i.getStyle()!.imageUp = arrow ? Icon.right : Icon.copy;
    i.setChecked(!arrow && mobileInput()?.schematicMode === true);
  });

  // Java L227-266: confirm — place/break all selected plans (M1's
  // confirmPressed is the same Java body, incl. the removals fade-out).
  table.button(Icon.ok ?? null, Styles.clearNoneTogglei, () => {
    const mi = mobileInput();
    if (mi != null && mi.schematicMode) {
      mi.rebuildMode = !mi.rebuildMode;
    } else if (mi != null) {
      mi.confirmPressed();
    }
  }).visible(() => {
    const mi = mobileInput();
    return impl.selectPlans.length > 0 || (mi != null && (mi.schematicMode || mi.rebuildMode));
  })
    .update((i) => {
      const mi = mobileInput();
      const schem = mi != null && (mi.schematicMode || mi.rebuildMode);
      i.getStyle()!.imageUp = schem ? Icon.wrench : Icon.ok;
      i.setChecked(mi != null && mi.rebuildMode);
      const unit = impl.playerUnit();
      i.setDisabled(unit == null || unit.dead);
    }).name('confirmplace');
}

// ---------------------------------------------------------------------------
// MobileInput.buildUI overlays (MobileInput.java L279-344)
// ---------------------------------------------------------------------------

/** arc Spacer.java — polls the size providers each act() and re-layouts. */
class ProviderSpacer extends Element {
  constructor(private readonly widthProv: () => number, private readonly heightProv: () => number) {
    super();
    this.width = Scl.sclx(this.widthProv());
    this.height = Scl.sclx(this.heightProv());
  }

  act(delta: number): void {
    super.act(delta);
    const w = Scl.sclx(this.widthProv());
    const h = Scl.sclx(this.heightProv());
    if (w !== this.width || h !== this.height) {
      this.width = w;
      this.height = h;
      this.invalidateHierarchy();
    }
  }

  getPrefWidth(): number { return Scl.sclx(this.widthProv()); }
  getPrefHeight(): number { return Scl.sclx(this.heightProv()); }
}

/**
 * Java InputHandler.add (InputHandler.java L2243-2256): the input's own UI
 * group is added to ui.hudGroups and sent toBack, then buildUI(group).
 * Here: one WidgetGroup with the three MobileInput.buildUI fill tables.
 * Java: MobileInput.java L279-344.
 */
export function buildMobileInputOverlays(parent: Group): void {
  // `impl` is the boot-stable InputHandler singleton; `mobileInput` is
  // created lazily on the first world load (see showCancel) — W17-A2 (R9-35):
  // every closure below resolves it LIVE. This group is built ONCE at UI init
  // (Java re-runs MobileInput.buildUI per world load via InputHandler.add
  // L2251-2256), so a boot-time capture was permanently null and the ✗
  // cancel button (R9-35) / @command.queue button never fired.
  const impl = inputControl.input;

  const group = new WidgetGroup();
  group.touchable = 'childrenOnly';
  group.setFillParent(true);
  parent.addChild(group);
  group.toBack(); // Java L2254: uiGroup.toBack()

  // [1] cancel + pause-building pair (Java L281-296)
  fillTable(group, (t) => {
    t.setVisible(() => showCancel());
    t.bottom().left();
    t.button(Icon.cancel ?? null, Styles.cleari, () => {
      // Java L285-291: clear building + selection (M1 cancelPressed = same body)
      const mi = mobileInput();
      if (mi != null) mi.cancelPressed();
    }).width(155 / 2).height(50).margin(12);

    t.button(Icon.pause ?? null, Styles.clearTogglei, () => {
      // Java L293: isBuilding = !isBuilding
      impl.isBuilding = !impl.isBuilding;
    }).width(155 / 2).height(50).margin(12).checked(() => {
      // Java L293-296: checked while the queue is PAUSED; icon mirrors it
      const paused = !impl.isBuilding;
      return paused;
    }).update((b) => {
      b.getStyle()!.imageUp = impl.isBuilding ? Icon.pause : Icon.play;
    });
  });

  // [2] command buttons (Java L298-322)
  fillTable(group, (t) => {
    t.setVisible(() => !hasSchematic() && !(state.isEditor && appSettings().getBool('editor-blocks-shown', false)));
    t.bottom().left();

    // Java L303-306: @command.queue (visible in command mode; M1 stub — the
    // flag toggles but queued orders are not consumed yet, see W14-M1.md)
    const queue = buttonOf(bundleGet('command.queue'), Icon.rightOpen ?? null,
      Styles.clearTogglet as never, () => {
        const mi = mobileInput();
        if (mi != null) mi.queueCommandMode = !mi.queueCommandMode;
      });
    t.add(queue).width(155).height(48).margin(12)
      .checked(() => mobileInput()?.queueCommandMode === true)
      .visible(() => impl.commandMode);
    t.row();

    // Java L308-315: @command — toggle command mode (M1 toggleCommandMode =
    // Java body: block/rebuildMode/mode cleared on enter).
    const command = buttonOf(bundleGet('command'), Icon.units ?? null,
      Styles.clearTogglet as never, () => {
        const mi = mobileInput();
        if (mi != null) {
          mi.toggleCommandMode();
        } else {
          impl.commandMode = !impl.commandMode;
        }
      });
    t.add(command).width(155).height(48).margin(12).checked(() => impl.commandMode);
    t.row();

    // Java L317: spacer that grows when the cancel pair is visible. Java
    // `t.spacerY(...)` is `add().height(...)` — NO growX (arc Table.java);
    // a growX here expands the single column to the full table width, which
    // centers every cell in it (port Cell default align) and drags the
    // @command button to screen-center — overlapping the build bar's
    // inputTable (W16-A1 R9-4: the command row must stay bottom-LEFT like
    // Java's bottom().left() anchor).
    t.add(new ProviderSpacer(() => 0, () => (showCancel() ? 50 : 0)));
    t.row();

    // Java L318-322 — "for better looking insets": paint the BOTTOM safe-area
    // strip with Styles.black6. Java (y-up) draws `.draw(x, 0, w, y)` where
    // y = the row's y = root-area bottom = marginBottom → the gutter [0, y]
    // from the screen bottom; the port (y-down) row sits at root-area bottom
    // = screenH - marginBottom, so drawing [y, y+marginBottom] covers the
    // same strip. Zero height when marginBottom == 0 (draws nothing).
    t.rect((batch, x, y, w) => {
      const scene = Core.scene;
      if (scene !== null && scene.marginBottom > 0) {
        Styles.black6.draw(batch, x, y, w, scene.marginBottom);
      }
    }).fillX().row();
  });

  // [3] schematic flip/rotate/save table (Java L324-343)
  fillTable(group, (t) => {
    t.setVisible(() => hasSchematic());
    t.bottom().left();
    t.table(Styles.pane, (b) => {
      b.defaults().size(50);

      const style = Styles.clearNonei;

      // Java L335: save (disabled without a schematic / for imported files)
      b.button(Icon.save ?? null, style, () => showSchematicSave()).disabled(() =>
        impl.lastSchematic == null || impl.lastSchematic.file != null);
      // Java L336-339: discard the selection
      b.button(Icon.cancel ?? null, style, () => {
        impl.selectPlans.length = 0;
        impl.lastSchematic = null;
      });
      b.row();
      // Java L341-342: flip
      b.button(Icon.flipX ?? null, style, () => impl.flipPlans(impl.selectPlans, true));
      b.button(Icon.flipY ?? null, style, () => impl.flipPlans(impl.selectPlans, false));
      b.row();
      // Java L343-348: rotate (icon mirrored via scale -1,1)
      b.button(Icon.rotate ?? null, style, () => impl.rotatePlans(impl.selectPlans, 1)).update((i) => {
        const img = i.getImage();
        img.setScale(-1, 1);
        // Java: img.setTranslation(img.getWidth(), 0f) — scale origin fix
        img.setTranslation(img.getWidth(), 0);
      });
    }).margin(4);
  });
}

// ---------------------------------------------------------------------------
// InputHandler.showSchematicSave (InputHandler.java L1534-1557)
// ---------------------------------------------------------------------------

/**
 * Java InputHandler.showSchematicSave: name prompt → replace-confirm or add.
 * Java mobile would use the native keyboard (UI.showTextInput mobile branch,
 * core/UI.java L314-332 — M1 platform). The port's TextField listens to
 * window keydown only, so typing here on a phone needs the W15-M3 hidden
 * DOM-input bridge (report note in W14-M2b.md); until then the dialog opens
 * and works with a physical keyboard / desktop-mode testing.
 */
function showSchematicSave(): void {
  const impl = inputControl.input;
  if (impl.lastSchematic == null) return;
  const last = impl.lastSchematic;

  promptText(bundleGet('schematic.add'), bundleGet('name'), 1000, '', (text) => {
    const replacement = schematicsFindByName(text);
    if (replacement != null) {
      showConfirmDialog(bundleGet('confirm'), bundleGet('schematic.replace'), () => {
        schematicsOverwrite(replacement, last);
        UI.showInfoFade(bundleGet('schematic.saved'));
        schematicsShowInfo(replacement);
      });
    } else {
      // Java L1549-1554
      last.tags.set('name', text);
      last.tags.set('description', '');
      schematicsAdd(last);
      UI.showInfoFade(bundleGet('schematic.saved'));
      schematicsShowInfo(last);
      Events.fire(new SchematicCreateEvent(last as never));
    }
  });
}

/**
 * UI.showTextInput — Java core/UI.java L310-352.
 *
 * MOBILE branch (Java L317-330): the OS input dialog
 * (`Core.input.getTextInput(new TextInput{ title, text, maxLength, accepted })`)
 * — the desktop Dialog NEVER opens on phones. W22-M1 (Issue 3): on touch
 * devices the browser-native prompt is the OS-input analog
 * (platform/textinput.ts requestText — window.prompt(title, current); the
 * sync-native modal sidesteps the soft-keyboard problems of the custom
 * bar: covering, layout jump, focus delay). Non-touch mobile-mode
 * (`?device=mobile` on a desktop) keeps the W15-P2 DOM keyboard bar
 * (arc/scene/widgets.ts openOsTextInput — the same bridge chat
 * (hud.ts ChatFragment.toggle) and message-block config (blockconfig.ts)
 * use). This is also the R9-4 layout fix for this file: the desktop Dialog's
 * fixed 330f field + 30f margins ≈ 452 UI units overflows a 393-CSS-px screen
 * at Scl 1 (dpr 1); at dpr ≥ 2 (Scl 0.75/0.667) it fits — the OS bar fits at
 * every density.
 *
 * showSchematicSave passes allowEmpty=false (Java default) — the empty-name
 * OK is refused (native dialog disables confirm; here the accepted callback
 * drops the empty string and the desktop OK button is disabled).
 */
function promptText(
  titleText: string, text: string, textLength: number, def: string,
  confirmed: (text: string) => void,
): void {
  // W22-M1: touch devices → window.prompt (requestText handles the
  // allowEmpty=false refusal + maxLength slicing).
  if (requestText({
    title: titleText,
    message: text,
    text: def,
    maxLength: textLength,
    allowEmpty: false,
  }, confirmed)) {
    return;
  }
  if (Vars.mobile && openOsTextInput({
    title: titleText,
    text: def,
    maxLength: textLength,
    accepted: (value) => {
      if (value.length > 0) confirmed(value);
    },
  })) {
    return;
  }
  // desktop branch (Java L331-352 shape)
  const dialog = new Dialog(titleText);
  dialog.cont.margin(30).add(text).padRight(6);
  const field = new TextField(def);
  field.setMaxLength(textLength);
  dialog.cont.add(field).size(330, 50).padTop(8);
  dialog.cont.row();
  dialog.cont.button(bundleGet('cancel'), () => dialog.hide()).size(120, 54).pad(4);
  dialog.cont.button(bundleGet('ok'), () => {
    dialog.hide();
    confirmed(field.getText());
  }).size(120, 54).pad(4)
    // Java L344: `.disabled(b -> !allowEmpty && field.getText().isEmpty())`
    // — showSchematicSave uses the allowEmpty=false default.
    .disabled(() => field.getText().length === 0);
  dialog.closeOnBack();
  dialog.show();
}

// ---------------------------------------------------------------------------
// Type-only re-exports used by the mobile sections above
// ---------------------------------------------------------------------------

type Block = import('@/game/mindustry/world/block').Block;
void (undefined as unknown as Schematic | null); // keep the Schematic type import honest
