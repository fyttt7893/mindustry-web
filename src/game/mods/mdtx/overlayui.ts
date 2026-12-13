/**
 * overlayui.ts — port of the MindustryX OverlayUI floating window manager.
 *
 * Java sources: TinyLake/MindustryX
 *   - `src/mindustryX/features/ui/OverlayUI.kt` (whole file) — the manager:
 *     L43-53 WindowData (enabled/pinned/center/size/scale), L128-444 `Window`
 *     (edit/preview rebuild, drag via header, pin/enable persistence), L451
 *     `showOverlayButton = CheckPref("gameUI.overlayButton", true)`, L458-566
 *     the root `WidgetGroup` (fillParent, touchable childrenOnly, visible in
 *     menu OR while the HUD fragment is shown) with three fill-parent layers:
 *       · L466-502 "overlayUI-bg" — black6 dim (touchable enabled, visible
 *         while open) anchored `bottom()` holding the Icon.add panel picker
 *         (iconLarge, width ×1.5) and the Icon.exit close button;
 *       · L503-509 "overlayUI-tips" — top-left "@overlayUI.tips" label
 *         (touchable disabled, visible while open);
 *       · L511-515 "toggle" — the LEFT-EDGE Icon.settings gear (iconMed)
 *         that toggles the overlay, visible per showOverlayButton;
 *     L581-586 registerWindow, L587-589 init (Core.scene.add), L591-597
 *     toggle() (updateVisibility + rebuild of every visible window).
 *   - `src/mindustryX/features/UIExtKt.kt` L20-70 — window registration
 *     (quickTool/coreItems/waveInfo/… with inGameOnly availability) and
 *     L72-97 showFloatSettingsPanel (Tex.pane table at the MOUSE, clamped to
 *     80% of the stage, removed when the pointer leaves it).
 *   - `src/mindustryX/features/ui/comp/GridTable.kt` — the auto-wrapping
 *     button grid used by NewToolTable (initial columns = ceil(sqrt(n·4/3)),
 *     then floor(width / cellWidth), invisible children skipped).
 *   - `src/mindustryX/features/BindingExt.kt` L27-31 — the OverlayUI toggle
 *     keybind `overlayUI(KeyCode.z)`, polled only when no scene field has
 *     the keyboard (BindingExt.pollKeys L45-51).
 *
 * Deviations (documented):
 *   - W22-M3: the DragListener (L129-152) is now the faithful single-listener
 *     form — mouse AND touch (mobile first finger = pointer 0) drag through
 *     the same listener, and the drag END persists the window center via
 *     act() exactly like upstream; the previous `Element.dragged()` +
 *     separate touchUp-listener form never received touchUp (scene touchFocus
 *     only follows listeners whose touchDown returned true).
 *   - AdsorptionSystem edge-snapping (AdsorptionSystem.kt, snap lines drawn
 *     at OverlayUI.kt L517-541) and per-window `scale`/`size` (resize
 *     handles, Window.kt L154-228/L421-443) are not ported — windows keep
 *     their preferred size; dragging persists the window CENTER only
 *     (upstream also stores size + edge constraints).
 *   - Availability: upstream `Vars.state.isMenu || Vars.ui.hudfrag.shown`;
 *     the port has no hudfrag.shown gating in-game (the HUD group is visible
 *     for every `state.isGame` frame), so `state.isMenu || state.isGame`.
 *   - zIndex 99 (OverlayUI.kt L462) is implicit: the group is appended to
 *     the scene root after every vanilla group, and dialogs shown later
 *     still draw above it (same stacking as upstream).
 */

import { Table, WidgetGroup } from '@/game/arc/scene/table';
import {
  Element, InputListener, InputEvent, Align, isMobileApp,
} from '@/game/arc/scene/element';
import { TextButton, Label, ImageButtonStyle } from '@/game/arc/scene/widgets';
import { Core } from '@/game/core';
import { KeyCode } from '@/game/arc/input/input';
import { Color } from '@/game/arc/graphics/color';
import { Draw, Lines } from '@/game/arc/graphics/batch';
import { state } from '@/game/mindustry/core/state';
import { appSettings } from '@/game/mindustry/core/vars';
import { control } from '@/game/mindustry/input/inputhandler';
import { Styles, Pal } from '@/game/mindustry/ui/styles';
import { Icon } from '@/game/mindustry/ui/icons';
import { UI } from '@/game/mindustry/ui/ui';
import { mdt } from './mdtx-bundle';
import { overlayButtonPref } from './settings';

/** Vars.java L139: iconLarge = 8*5, iconMed = 8*4, iconSmall = 8*3
 * (Scl.scl() is 1 on desktop). */
const iconLarge = 8 * 5;
const iconMed = 8 * 4;
const iconSmall = 8 * 3;

/** Whether the OverlayUI edit mode (dim + window chrome) is shown. */
let open = false;

// ---------------------------------------------------------------------------
// GridTable — mindustryX/features/ui/comp/GridTable.kt
// ---------------------------------------------------------------------------

/**
 * Auto-wrapping Table layout: every child uses the SAME cell defaults, the
 * column count is ceil(sqrt(n·4/3)) on first layout and floor(width/cell)
 * afterwards; invisible children stay in the group but outside the grid.
 */
export class GridTable extends Table {
  private columnsInvalid = true;
  private visibleChanged = false;

  invalidate(): void {
    this.columnsInvalid = true;
    super.invalidate();
  }

  /** GridTable.kt L21-23 — reflow when the visible-children count changed. */
  act(delta: number): void {
    const visibleCount = this.children.filter((c) => c.visible).length;
    if (visibleCount !== this.cells.length
      || this.cells.some((c) => c.get()?.visible !== true)) {
      this.visibleChanged = true;
      this.invalidate();
    }
    super.act(delta);
  }

  /** GridTable.kt L30-58 computeColumns. */
  private computeColumns(): void {
    this.columnsInvalid = false;
    if (this.cells.length === 0) return;
    const children = this.children.slice();
    const newColumns = this.width === 0
      ? Math.max(1, Math.ceil(Math.sqrt(this.cells.length * 4 / 3)))
      : (() => {
        const defMin = this.defaults().minWidth();
        const first = children.find((c) => c.visible);
        const cellMinWidth = defMin > 0 ? defMin : (first ? first.getMinWidth() : 0);
        const cellWidth = cellMinWidth > 0 ? cellMinWidth : iconLarge;
        const visible = children.filter((c) => c.visible).length;
        return Math.max(1, Math.min(Math.floor(this.width / cellWidth), Math.max(visible, 1)));
      })();
    if (!this.visibleChanged && this.getColumns() === newColumns) return;

    this.clearChildren();
    let i = 0;
    for (const el of children) {
      if (!el.visible) {
        this.addChild(el);
      } else {
        this.add(el);
        i++;
        if (newColumns > 0 && i % newColumns === 0) this.row();
      }
    }
    this.visibleChanged = false;
  }

  layout(): void {
    if (this.columnsInvalid) this.computeColumns();
    super.layout();
  }

  getMinWidth(): number {
    return this.defaults().minWidth();
  }

  getPrefWidth(): number {
    if (this.columnsInvalid) this.computeColumns();
    return super.getPrefWidth();
  }
}

// ---------------------------------------------------------------------------
// Window — OverlayUI.kt L128-444 (drag/pin/enable persistence, edit chrome)
// ---------------------------------------------------------------------------

/** OverlayUI.PreferAnyWidth (OverlayUI.kt L446-449) — a zero-min-width
 * spacer: the window shrinks to its widest REAL row, not this element. */
export class PreferAnyWidth extends Element {
  getMinWidth(): number { return 0; }
  getPrefWidth(): number { return this.width; }
}

/** OverlayUI.kt L43-53 WindowData (size/scale/constraints dropped, see header). */
interface WindowData {
  enabled: boolean;
  pinned: boolean;
  cx: number;
  cy: number;
}

/** One entry shown in a window's gear float-panel (SettingsV2.Data.buildUI). */
export interface WindowSettingEntry {
  build(table: Table): void;
}

/** OverlayUI.Window — wraps a feature table in the draggable window chrome. */
export class OverlayWindow extends Table {
  readonly name: string;
  readonly title: string;
  /** The feature content (NewToolTable / WaveInfoDisplay / …). */
  readonly content: Table;
  /** OverlayUI.kt L240 `availability = Prov { true }`. */
  availability: () => boolean = () => true;
  /** Extra rows for the header gear float-panel (OverlayUI.kt L339-347). */
  settings: WindowSettingEntry[] = [];

  private data: WindowData;
  private titleLabel: Label;
  /** OverlayUI.kt L236 `state = State.Stable` / L134 `State.Dragging`. */
  private dragging = false;
  /** OverlayUI.kt L150 `State.EndDrag` — act() (L298-303) persists the center. */
  private endDrag = false;

  constructor(name: string, title: string, content: Table) {
    super();
    this.name = name;
    this.title = title;
    this.content = content;
    // OverlayUI.kt L55 `SettingsV2.Data<WindowData>(name, ...)` — the window
    // data persists under the BARE window name (upstream Core.settings key;
    // W20-W21 used `mdtx.overlayUI.<name>` — migrated once on load, the same
    // addFallback mechanism as settings.ts)
    this.data = loadWindowData(name);
    this.titleLabel = new Label(title);
    this.titleLabel.setEllipsis(true);
    this.rebuild();
  }

  /** OverlayUI.kt L248-251 updateVisibility. */
  updateVisibility(): void {
    this.visible = this.data.enabled && this.availability() && (open || this.data.pinned);
  }

  /** OverlayUI.kt L57-58 WindowSetting.enabled setter. */
  setEnabled(v: boolean): void {
    this.data.enabled = v;
    this.persist();
  }

  isEnabled(): boolean { return this.data.enabled; }

  /** OverlayUI.kt L63-67 WindowSetting.pinned setter. */
  setPinned(v: boolean): void {
    this.data.pinned = v;
    this.persist();
  }

  isPinned(): boolean { return this.data.pinned; }

  /** The persisted window center (OverlayUI.kt L78 `value.center`). */
  getCenterX(): number { return this.data.cx; }

  getCenterY(): number { return this.data.cy; }

  /** First enable centers the window (OverlayUI.kt L315-316 updateData). */
  private ensureCenter(): void {
    if (this.data.cx === 0 && this.data.cy === 0 && this.parent != null) {
      this.data.cx = this.parent.getWidth() / 2;
      this.data.cy = this.parent.getHeight() / 2;
    }
  }

  private persist(): void {
    // upstream key = the bare window name (OverlayUI.kt L55)
    appSettings().putJson(this.name, this.data);
  }

  /** OverlayUI.kt L322-392 rebuild() — edit chrome vs. preview passthrough. */
  rebuild(): void {
    this.clearChildren();
    if (open) {
      // edit mode: pane background + drag header + gear/pin/close
      this.setBackground(Styles.pane);
      this.touchable = 'enabled';

      const header = new Table();
      header.touchable = 'enabled';
      header.defaults().size(iconMed).pad(2);
      // OverlayUI.kt L333: title, ellipsized, left-aligned, growX
      header.add(this.titleLabel).ellipsis(true).minWidth(0).growX().labelAlign(Align.left);
      // gear → float settings panel with this window's settings (no tooltip
      // upstream, OverlayUI.kt L340-347)
      header.button(Icon.settingsSmall, Styles.cleari, () => showWindowSettings(this));
      // pin (lockOpenSmall ↔ lockSmall while checked, OverlayUI.kt L348-351)
      const lockStyle = ImageButtonStyle.from(Styles.cleari);
      lockStyle.imageChecked = Icon.lockSmall;
      header.button(Icon.lockOpenSmall, lockStyle, () => {
        this.setPinned(!this.isPinned());
      }).checked(() => this.isPinned());
      // close (disable) — no tooltip upstream (OverlayUI.kt L352-354)
      header.button(Icon.cancelSmall, Styles.cleari, () => {
        this.setEnabled(false);
      });
      this.add(header).fillX().row();

      this.add(this.content).grow().pad(0);

      // red border around the content (OverlayUI.kt L368-378)
      // eslint-disable-next-line @typescript-eslint/no-this-alias -- callbacks need the dialog instance (OverlayUI.kt closure capture)
      const self = this;
      const border = new class extends Element {
        draw(): void {
          Draw.color(Color.red);
          Lines.stroke(1);
          Lines.rect(this.x, this.y, this.width, this.height);
          Draw.reset();
        }
      }();
      border.touchable = 'disabled';
      border.update(() => {
        border.setBounds(self.content.x, self.content.y, self.content.width, self.content.height);
      });
      this.addChild(border);

      // drag by header — OverlayUI.kt L129-152 DragListener, ONE InputListener
      // with touchDown returning TRUE: Element.notify only registers the scene
      // touchFocus (which delivers the later touchDragged/touchUp) for
      // listeners whose touchDown was accepted, so a separate touchUp-only
      // listener would never fire (W22-M3 fix). Mouse and touch flow through
      // the same listener/move path — on mobile the input layer numbers the
      // FIRST finger as pointer 0 (AndroidInput.getFreePointerIndex,
      // AndroidInput.java L720-724), so the Kotlin mobile guard
      // `Core.app.isMobile && pointer != 0` (first finger drags, second does
      // not) holds 1:1; on desktop pointer 0 is the mouse. The drag END is
      // State.EndDrag here and act() below persists the window center
      // (OverlayUI.kt L297-303 "Save Drag Result").
      let grabX = 0;
      let grabY = 0;
      header.addListener(new class extends InputListener {
        touchDown(event: InputEvent, _x: number, _y: number, pointer: number, _button: KeyCode | null): boolean {
          // OverlayUI.kt L131-132 — mobile: only the first finger (pointer 0)
          if (isMobileApp() && pointer !== 0) return false;
          // L133: offset = stage coords − window origin (kept in stage space,
          // like the Kotlin Vec2 offset)
          grabX = event.stageX - self.x;
          grabY = event.stageY - self.y;
          self.dragging = true;
          self.toFront(); // L136 — the grabbed window comes to the front
          return true;
        }

        touchDragged(event: InputEvent, _x: number, _y: number, pointer: number): void {
          // OverlayUI.kt L140-146
          if (isMobileApp() && pointer !== 0) return;
          // L142: setPosition(stage − offset) — absolute, so finger and mouse
          // share ONE move path (the applyScale/unapplyScale pair L143-145 is
          // dropped with the not-ported window scale — header deviation)
          self.setPosition(event.stageX - grabX, event.stageY - grabY);
          self.keepInStage();
        }

        touchUp(_event: InputEvent, _x: number, _y: number, pointer: number, _button: KeyCode | null): void {
          // OverlayUI.kt L148-151 — State.EndDrag (persisted in act())
          if (isMobileApp() && pointer !== 0) return;
          self.endDrag = true;
        }
      }());
    } else {
      // preview mode: no chrome, only the content (OverlayUI.kt L385-391)
      this.setBackground(null);
      this.touchable = 'childrenOnly';
      this.add(this.content).grow();
    }
  }

  /** OverlayUI.kt L253-306 act — visibility, size, position. */
  act(delta: number): void {
    super.act(delta);
    if (!this.data.enabled) return;
    this.updateVisibility();

    // stable state: the window follows its preferred size (kotlin L263-266)
    const pw = this.getPrefWidth();
    const ph = this.getPrefHeight();
    if (this.width !== pw || this.height !== ph) this.setSize(pw, ph);

    if (!this.dragging) {
      this.ensureCenter();
      if (this.data.cx !== 0 || this.data.cy !== 0) {
        this.setPosition(this.data.cx, this.data.cy, Align.center);
      }
    }
    this.keepInStage();

    // OverlayUI.kt L297-303 — "Save Drag Result": EndDrag → Stable, persist
    // the window CENTER (and upstream adsorption constraints — not ported).
    if (this.endDrag) {
      this.endDrag = false;
      this.dragging = false;
      this.data.cx = this.getX(Align.center);
      this.data.cy = this.getY(Align.center);
      this.persist();
    }
  }
}

// ---------------------------------------------------------------------------
// float panel — UIExtKt.kt L72-97 showFloatSettingsPanel
// ---------------------------------------------------------------------------

/** UIExtKt.showFloatSettingsPanel: Tex.pane table at the mouse, 80% clamp. */
export function showFloatPanel(builder: (t: Table) => void): void {
  const scene = Core.scene;
  const input = Core.input;
  if (scene == null || input == null) return;
  const mouseX = input.mouseX;
  const mouseY = input.mouseY;

  const panel = new Table(Styles.pane);
  builder(panel);
  panel.button(UI.get('close'), () => { panel.remove(); }).fillX();
  panel.touchable = 'enabled';
  // removed when the pointer leaves the panel (UIExtKt.kt L83-87)
  panel.addListener(new class extends InputListener {
    exit(_e: InputEvent, x: number, y: number, _pointer: number, _to: Element | null): void {
      if (panel.hit(x, y, false) == null) panel.remove();
    }
  }());
  scene.add(panel);
  panel.pack();
  panel.update(() => {
    if (panel.width > scene.getWidth() * 0.8) panel.width = scene.getWidth() * 0.8;
    if (panel.height > scene.getHeight() * 0.8) panel.height = scene.getHeight() * 0.8;
    panel.setPosition(mouseX, mouseY, Align.center);
    panel.keepInStage();
  });
}

/** OverlayUI.kt L69-125 WindowSetting.UI.buildUI — the always-first gear
 * panel row: listSmall icon + window title + "[center]" position label +
 * the eye (enable) and lock (pin) toggle buttons (the resize/zoom button
 * L97-108 needs the not-ported window scale and is dropped). */
function buildWindowDataRow(t: Table, win: OverlayWindow): void {
  t.image(Icon.listSmall).color(Color.lightGray).padRight(4);
  // OverlayUI.kt L72-73 — clamp long window names out of the position column
  t.add(win.title).width(148).padRight(8).ellipsis(true).left();

  // OverlayUI.kt L76-84 — "[cx,cy]" ([UNUSED] before the first layout)
  t.label(() => {
    if (win.getCenterX() === 0 && win.getCenterY() === 0) return '[grey][UNUSED]';
    return `[${Math.round(win.getCenterX())},${Math.round(win.getCenterY())}]`;
  }).expandX().left();

  // OverlayUI.kt L86-96 — eye/lock ImageButtons (clearNonei-based style,
  // white up / accent checked / darkGray disabled, Vars.iconSmall)
  const myToggleI = ImageButtonStyle.from(Styles.clearNonei);
  myToggleI.imageUpColor = Color.white;
  myToggleI.imageCheckedColor = Pal.accent;
  myToggleI.imageDisabledColor = Color.darkGray;
  t.button(Icon.eyeSmall, myToggleI, iconSmall, () => win.setEnabled(!win.isEnabled()))
    .padRight(4).checked(() => win.isEnabled()).tooltip(mdt('mdtx.overlay.enable'));
  t.button(Icon.lockSmall, myToggleI, iconSmall, () => win.setPinned(!win.isPinned()))
    .padRight(4).checked(() => win.isPinned()).tooltip(mdt('mdtx.overlay.lock'));
  t.row();
}

/** OverlayUI.kt L339-347 — the header gear panel (window settings rows). */
function showWindowSettings(win: OverlayWindow): void {
  showFloatPanel((t) => {
    t.defaults().minWidth(120).pad(4);
    // OverlayUI.kt L341 — `settings = mutableListOf<SettingsV2.Data<*>>(data)`:
    // the window's own data row is always shown first
    buildWindowDataRow(t, win);
    for (const entry of win.settings) {
      entry.build(t);
      t.row();
    }
  });
}

// ---------------------------------------------------------------------------
// OverlayUI — the group + registry (OverlayUI.kt L42-598)
// ---------------------------------------------------------------------------

/** All registered windows, in registration order (UIExtKt.init order). */
export const windows: OverlayWindow[] = [];

/** The OverlayUI root group once initialized (OverlayUI.group). */
let group: WidgetGroup | null = null;

/** OverlayUI.registerWindow (OverlayUI.kt L581-586 + UIExtKt.init L31-35). */
export function registerWindow(
  name: string,
  content: Table,
  opts?: {
    title?: string;
    /** inGameOnly etc. (UIExtKt.kt L28 `Prov { Vars.state.isGame }`). */
    availability?: () => boolean;
    settings?: WindowSettingEntry[];
  },
): OverlayWindow {
  const win = new OverlayWindow(name, opts?.title ?? mdt(`mdtx.overlayUI.${name}`), content);
  if (opts?.availability != null) win.availability = opts.availability;
  if (opts?.settings != null) win.settings.push(...opts.settings);
  windows.push(win);
  if (group != null) group.addChild(win);
  win.updateVisibility();
  return win;
}

/** OverlayUI.kt L451 `showOverlayButton = CheckPref("gameUI.overlayButton", true)`
 * (moved to settings.ts with the other SettingsV2 prefs in W22-M4). */

/** The window-data load + one-time legacy-key migration (`mdtx.overlayUI.<name>`
 * → the upstream bare-name key, SettingsV2.addFallback semantics). */
function loadWindowData(name: string): WindowData {
  const def: WindowData = { enabled: false, pinned: false, cx: 0, cy: 0 };
  try {
    const s = appSettings();
    const legacyKey = `mdtx.overlayUI.${name}`;
    const current = s.has(name) ? s.getJson<WindowData>(name, def) : def;
    const legacy = s.has(legacyKey) ? s.getJson<WindowData>(legacyKey, def) : null;
    if (legacy != null) {
      // upstream: only copy while unmodified, always consume the legacy key
      if (!s.has(name) || (current.enabled === def.enabled && current.pinned === def.pinned
        && current.cx === def.cx && current.cy === def.cy)) {
        s.putJson(name, legacy);
      }
      s.remove(legacyKey);
      return s.getJson<WindowData>(name, def);
    }
    return current;
  } catch {
    return def;
  }
}

/** OverlayUI.toggle (OverlayUI.kt L591-597). */
export function toggle(): void {
  open = !open;
  for (const win of windows) {
    win.updateVisibility();
    if (win.visible) win.rebuild();
  }
}

/** Whether a registered window is currently enabled (WindowSetting.enabled). */
export function windowEnabled(name: string): boolean {
  return windows.some((w) => w.name === name && w.isEnabled());
}

export function isOpen(): boolean { return open; }

/** OverlayUI.init (OverlayUI.kt L587-589) + the root group (L458-566). */
export function initOverlayUI(): void {
  const scene = Core.scene;
  if (scene == null || group != null) return;

  group = new WidgetGroup();
  group.setFillParent(true);
  group.touchable = 'childrenOnly';
  // OverlayUI.kt L464: visible { state.isMenu || ui.hudfrag.shown } (see
  // header deviation — the port's HUD is visible every in-game frame)
  group.setVisible(() => state.isMenu || state.isGame);

  // ── "overlayUI-bg" (L466-502): dim + bottom add/exit buttons ────────────
  const bg = new Table(Styles.black6);
  bg.setFillParent(true);
  bg.name = 'overlayUI-bg';
  bg.touchable = 'enabled';
  bg.setVisible(() => open);
  bg.bottom();
  bg.defaults().size(iconLarge).width(iconLarge * 1.5).pad(4);
  // no tooltips on the add/exit buttons upstream (OverlayUI.kt L472/L501)
  bg.button(Icon.add, () => showAddPanel());
  bg.button(Icon.exit, () => toggle());
  group.addChild(bg);

  // ── "overlayUI-tips" (L503-509): top-left tips label ────────────────────
  const tips = new Table();
  tips.setFillParent(true);
  tips.name = 'overlayUI-tips';
  tips.touchable = 'disabled';
  tips.setVisible(() => open);
  tips.left().top();
  tips.add(mdt('mdtx.overlay.tips')).pad(8);
  group.addChild(tips);

  // ── "toggle" (L511-515): left-edge gear ─────────────────────────────────
  const toggleLayer = new Table();
  toggleLayer.setFillParent(true);
  toggleLayer.name = 'toggle';
  toggleLayer.left();
  toggleLayer.setVisible(() => overlayButtonPref.get());
  // no tooltip upstream (OverlayUI.kt L513)
  toggleLayer.button(Icon.settings, iconMed, () => toggle());
  group.addChild(toggleLayer);

  // BindingExt.overlayUI = KeyCode.z (BindingExt.kt L27-33): polled every
  // frame, skipped while a scene TextField has the keyboard (pollKeys L45-51);
  // the onTap guard skips the toggle while flipping a placed schematic
  // selection (schematicFlipX = Z) and whenever ctrl is held
  group.update(() => {
    const input = Core.input;
    if (input == null || !input.keyTap(KeyCode.z) || scene.hasField()) return;
    const selectPlans = (control.input as { selectPlans?: unknown[] } | null)?.selectPlans;
    if (selectPlans != null && selectPlans.length > 0) return;
    if (!input.ctrl()) toggle();
  });

  scene.add(group);
}

/**
 * The Icon.add panel picker (OverlayUI.kt L472-499): gold "添加面板" header +
 * a smallPane list of window title buttons — click enables the window;
 * already-enabled windows render disabled; unavailable ones listed below.
 */
function showAddPanel(): void {
  showFloatPanel((t) => {
    t.add(mdt('mdtx.overlay.addPanel')).color(Color.gold).center().row();
    const list = new Table();
    list.defaults().minWidth(120).fillX().pad(4);
    const notAvailable: OverlayWindow[] = [];
    for (const win of windows) {
      if (!win.availability()) {
        notAvailable.push(win);
        continue;
      }
      const btn = new TextButton(win.title);
      btn.getLabel().setWrap(false);
      btn.setDisabled(() => win.isEnabled());
      btn.clicked(() => {
        win.setEnabled(true);
        win.updateVisibility();
        if (win.visible) win.rebuild();
      });
      list.add(btn).row();
    }
    if (notAvailable.length > 0) {
      list.add(mdt('mdtx.overlay.notAvailable')).center().row();
      for (const win of notAvailable) {
        const btn = new TextButton(win.title);
        btn.getLabel().setWrap(false);
        btn.setDisabled(true);
        list.add(btn).row();
      }
    }
    t.pane(Styles.smallPane, list).grow().row();
  });
}
