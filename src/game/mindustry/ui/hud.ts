/**
 * HUD fragments — 1:1 ports of mindustry.ui.fragments.* (v159.7 desktop):
 *
 *   HudFragment         — paused banner (top, offset by the wave pane width),
 *                         minimap + position label (top right, Tex.pane frame,
 *                         140px region + 5px margins), wave status table
 *                         (top left: hexagon + health/ammo SideBars + player
 *                         icon + ONE labelWrap with the exact IntFormat texts
 *                         and the skip-wave button), info table (payloads +
 *                         status effect icons), fps/memory labels, coreinfo
 *                         table (pauseHeight spacer collapser + CoreItemsDisplay
 *                         + core-under-attack banner + boss bar + hud label),
 *                         nearpoint spawn warning, toasts.
 *   PlacementFragment   — bottom-right build bar: hover/selected info box
 *                         (buttonEdge2, only while a block is hovered/selected),
 *                         4px separator, pane2 block grid (46px selecti buttons,
 *                         194px scroll pane) + inputTable (DesktopInput:
 *                         schematics/database/research/planet buttons) and the
 *                         2-column category grid (50px clearTogglei buttons,
 *                         empty categories sorted last).
 *   MinimapFragment     — fullscreen map view (click the HUD minimap): black
 *                         background, whole-map texture + entity markers, pan /
 *                         zoom, "Minimap" label + Back button.
 *   ChatFragment        — minimal chat (Enter/T opens, log with fading
 *                         messages, local echo in singleplayer).
 *
 * Java sources mirrored here (line-precise where noted):
 *   mindustry/ui/fragments/HudFragment.java, MinimapFragment.java,
 *   PlacementFragment.java, ChatFragment.java
 *   mindustry/ui/CoreItemsDisplay.java, ItemsDisplay.java (label formats),
 *   mindustry/ui/IntFormat.java, mindustry/ui/Bar.java, mindustry/ui/Minimap.java
 *   arc/scene/ui/layout/Collapser.java (static subset)
 *   mindustry/input/DesktopInput.java (buildPlacementUI)
 *
 * Desktop-only port notes (mobile branch of HudFragment.build skipped):
 *   - no on-screen menu/pause buttons (Java desktop: Esc → pause menu, Space →
 *     pause state, C → toggle menus — Control.java + HudFragment cont.update);
 *   - no scene side gutters (Core.scene.margin* are 0 on desktop);
 *   - no editor teams table (no editor), no net waiting/pause-disabled tables.
 * The minimap uses the real MinimapRenderer port (graphics/minimap.ts).
 */
import { Core } from '@/game/core';
import { Group, Element, ClickListener, InputListener } from '@/game/arc/scene/element';
import type { EventListener, InputEvent } from '@/game/arc/scene/element';
import { Table, Stack, WidgetGroup } from '@/game/arc/scene/table';
import type { Cell } from '@/game/arc/scene/table';
import {
  Label, Image, ImageButton, ScrollPane, ButtonGroup, TextField, TextButton, ImageButtonStyle, TextFieldStyle,
  openOsTextInput,
} from '@/game/arc/scene/widgets';

import type { Drawable } from '@/game/arc/scene/drawable';
import { TextureRegionDrawable } from '@/game/arc/scene/drawable';
import { Color } from '@/game/arc/graphics/color';
import { TextureRegion } from '@/game/arc/graphics/region';
import { Draw, Fill } from '@/game/arc/graphics/batch';
import type { SpriteBatch } from '@/game/arc/graphics/batch';
import { Align } from '@/game/arc/graphics/font';
import { KeyCode } from '@/game/arc/input/input';
import { Mathf, Vec2, Rect, Scl } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { settings as sharedSettings } from '@/game/arc/settings';
import type { Settings } from '@/game/arc/settings';
import { getSound } from '@/game/arc/audio/audio';
import { state, State } from '@/game/mindustry/core/state';
import {
  Events, ResetEvent, Trigger, WorldLoadEvent, BlockInfoEvent, UnlockEvent, PlayEvent,
} from '@/game/mindustry/core/events';
import { Vars, mdtxEnabled } from '@/game/mindustry/core/vars';
// W27-C3 (invertMapClick wiring, MDTX patch 0031): the minimap button-role
// swap — data-only mdtx pref module (imports just core/vars appSettings),
// same vanilla→mods import precedent as ui/title-manager.ts's mdtx-bundle.
import { invertMapClickPref } from '@/game/mods/mdtx/settings';
import { content, ContentType } from '@/game/mindustry/core/content';
// W27-C4R (patch 0058 zoom button): dialog-load failure logging — the same
// leaf-util Log dialogs.ts imports.
import { Log } from '@/game/arc/util/struct';
import { contentUnlockedNow, placementUnlocked, parseSectorKey, sectorDestination, hasSectorBase } from '@/game/mindustry/game/research';
import { Category, CategoryAll, ConsumeLiquid, Block } from '@/game/mindustry/world/block';
import type { Item, Liquid, StatusEffect } from '@/game/mindustry/type/types';
import type { Building } from '@/game/mindustry/world/building';
import { setBuildingConfigFragment } from '@/game/mindustry/world/building';
// W23-A1R: Java ChatFragment.java L65 gates chat on !ui.consolefrag.shown().
import { consolefrag } from './console';
import type { SectorPreset } from '@/game/mindustry/type/types';
import type { Unit } from '@/game/mindustry/entities/unit';
import type { Tile, FloorBlock } from '@/game/mindustry/world/tile';
import { Blocks } from '@/game/mindustry/content/blocks';
import { CoreBlockDef, OreBlock, ItemTurretBlock, UnitFactoryBlock, ReconstructorBlock, AttributeCrafter } from '@/game/mindustry/content/blocks-def'; // W13-R1 H3 + W15-P1 factory bars + W17-A11 AttributeCrafter efficiency bar
import { UnitFactoryBuild, ReconstructorBuild } from '@/game/mindustry/world/blocks/units'; // W15-P1 factory bars/plan row (runtime instanceof — units.ts imports no UI)
// W17-A11 (R9-10): build classes for the Java listBars() chain — runtime
// instanceof, same pattern as units.ts above (none of these files import UI).
import { DrillBuild, PumpBuild, SolidPumpBuild, WallCrafterBuild, GenericCrafterBuild } from '@/game/mindustry/world/blocks/production';
import { PowerNodeBuild, BeamNodeBuild, GeneratorBuild, ConsumeGeneratorBuild, NuclearReactorBuild, PowerSourceBuild } from '@/game/mindustry/world/blocks/powerblocks';
import { ForceProjectorBuild, OverdriveProjectorBuild } from '@/game/mindustry/world/blocks/defense';
import type { ForceProjectorStats, OverdriveProjectorStats } from '@/game/mindustry/world/blocks/defense';
import { HeatProducerBuild, HeatConductorBuild, HeatCrafterBuild, HeaterGeneratorBuild, VariableReactorBuild } from '@/game/mindustry/world/blocks/heat';
import type { HeatProducerStats, HeatConductorStats, VariableReactorStats } from '@/game/mindustry/world/blocks/heat';
// W19-A4 (item 10): ImpactReactor/PowerDiode setBars — power2.ts imports no
// UI module (hud → power2 → powerblocks/behavior-bridge only), so the edge
// stays acyclic.
import { ImpactReactorBuild, PowerDiodeBuild } from '@/game/mindustry/world/blocks/power2';
// W18-A4 (item 10): DirectionalUnloaderBuild (removeBar items) added to the
// distribution import; TurretBuild (heat bar) + PayloadDeconstructorBuild
// (progress bar) below.
import { ItemSourceBuild, LiquidSourceBuild, LiquidJunctionBuild, DirectionalUnloaderBuild } from '@/game/mindustry/world/blocks/distribution';
import { UnloaderBuild } from '@/game/mindustry/world/blocks/storage';
import { BeamDrillBuild } from '@/game/mindustry/world/blocks/apply';
import { TurretBuild } from '@/game/mindustry/world/blocks/turrets';
import { PayloadDeconstructorBuild } from '@/game/mindustry/world/blocks/payloads';
import { st } from '@/game/mindustry/world/blocks/behavior-bridge';
import { Groups } from '@/game/mindustry/entities/groups';
import { world } from '@/game/mindustry/world/world';
import { World } from '@/game/mindustry/world/world';
import { control } from '@/game/mindustry/core/game';
// W12-A8: gridUpdate/updatePick need control.input (commandMode gate + the
// player's plan queue, Java PlacementFragment L145-151/L745) — the core/game
// ControlApi facade deliberately does not expose it (cycle breaker). The real
// control from input/inputhandler is imported directly here, mirroring the
// documented dialogs-schematics ↔ inputhandler edge: inputhandler already
// imports hud.ts (chatfrag/minimapfrag), and both sides only read these
// bindings at RUNTIME (never at module init), so the cycle is TDZ-safe in
// either module evaluation order.
import { control as inputControl } from '@/game/mindustry/input/inputhandler';
import { ForceFieldAbility, ShieldArcAbility } from '@/game/mindustry/content/units';
import { waves } from '@/game/mindustry/game/waves';
import { minimap } from '@/game/mindustry/graphics/minimap';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { getUnicodeStr } from './icons';
import { UI, labelStyle, buttonOf } from './ui';
import { Styles, Pal, atlasDrawable } from './styles';
import { Icon, Iconc, formatIcons } from './icons';
import { showContentInfo } from './dialogs-info';
import { blockConfig } from './blockconfig';
import { blockInv } from './blockinv';
// W12-A8 updatePick: ConstructBuild.current for the eyedropper (Java
// PlacementFragment.updatePick L142) — buildblock is world-side, no cycle.
import { ConstructBuild } from '@/game/mindustry/world/blocks/buildblock';
import { objectivesRuntime } from '@/game/mindustry/logic/mapobjectives';
import { setBlockfragRebuild } from '@/game/mindustry/logic/env-binding';
import { initMessagesUI } from './dialogs-messages';
// W14-M2b: the Java-1:1 mobile UI builders (HudFragment mobile buttons row,
// MobileInput buildPlacementUI/buildUI overlays). Import position matters for
// module-eval order: this sits AFTER the inputhandler import above, so
// mobileui.ts's own imports (inputhandler, dialogs-schematics) resolve to
// already-evaluated modules — its module body only reads Vars/Scl (never the
// cyclic ui.ts exports), so the hud → mobileui → ui cycle stays TDZ-safe.
import {
  buildMobileHudButtons, buildMobileInputOverlays, buildMobilePlacementUI, isPortrait,
} from './mobileui';
// W17-A7: the commandTable fragment (PlacementFragment.java L443-673) + the
// mainStack width hack (L452-455) — runtime-only reads of control.input, so
// the hud ↔ inputhandler cycle stays TDZ-safe (same pattern as line 92).
import { buildCommandTable, applyCommandTableWidthHack } from '@/game/mindustry/input/commandmode';
// W23-DR — ChatFragment's net paths: Call.sendChatMessage /
// Call.pingLocation / net.active() (net-client.ts; imports only core, no cycle).
import { netActive, sendChatMessage, sendPingLocation } from '@/game/mindustry/net/net-client';
// W27-C4 (MindustryX patch 0031/0058): the HUD-side consumers of the mdtx
// minimapSize / itemSelection sliders (VarsX.kt L68/L86/L91). settings.ts is a
// data-only leaf module (pref constants; same precedent as title-manager.ts
// importing mdtx-bundle), so this static import adds no mod side effects.
import {
  minimapSizePref,
  itemSelectionHeightPref,
  itemSelectionWidthPref,
} from '@/game/mods/mdtx/settings';

function appSettings(): Settings {
  return (Core.settings as Settings | null) ?? sharedSettings;
}

function bundleGet(key: string, def?: string): string {
  const b = Core.bundle;
  if (b == null) return def ?? key;
  if (b.has(key)) return b.get(key);
  return def ?? key;
}

function bundleFormat(key: string, args: (string | number)[]): string {
  const b = Core.bundle;
  if (b == null) return key;
  if (!b.has(key)) return key;
  return b.get(key, args);
}

/**
 * Speed-text display guard (W26-B, drillspeed/pumpspeed bars): JS
 * `Number.toFixed` renders "NaN"/"Infinity" verbatim (Java Strings.fixed
 * renders garbage glyphs instead — equally broken, never a legit reading).
 * The port's drill-speed sources can go non-finite through corrupted saves /
 * undefined stats, so the display layer clamps to the neutral "0.00" reading.
 * (Java parity note: Java Drill.setBars L114-119 / BeamDrill L90-95 /
 * WallCrafter L68-73 / SolidPump L49-55 have NO guard — the port's save-IO
 * misalignment path (readRegion errors) can feed NaN where Java's typed
 * fields cannot; this is the missing JS-side protection point.)
 */
function fixed2(v: number): string {
  return (Number.isFinite(v) ? v : 0).toFixed(2);
}

/** fixed2 for one decimal (bar.pumpspeed). */
function fixed1(v: number): string {
  return (Number.isFinite(v) ? v : 0).toFixed(1);
}

/** Dynamic wrapping label (arc Table.labelWrap(Prov)). */
function labelWrapProv(table: Table, prov: () => string): Cell<Element> {
  const cell = table.label(prov);
  const el = cell.get();
  if (el instanceof Label) el.setWrap(true);
  return cell;
}

/** arc Table.fill(cons). */
function fillTable(parent: Group, cons?: (t: Table) => void): Table {
  const table = new Table();
  table.setFillParent(true);
  parent.addChild(table);
  cons?.(table);
  return table;
}

/**
 * UnlockableContent.loadIcon region chain (ctype/name → first atlas hit):
 * fullOverride → '<ctype>-<name>-full' → '<name>-full' → '<name>' →
 * '<ctype>-<name>' → '<name>1'; uiIcon = '<ctype>-<name>-ui' fallback fullIcon.
 */
export function contentIconRegion(type: string, name: string): TextureRegion | null {
  const atlas = Core.atlas;
  if (atlas == null) return null;
  for (const key of [`${type}-${name}-full`, `${name}-full`, name, `${type}-${name}`, `${name}1`]) {
    const r = atlas.opt(key);
    if (r != null) return r;
  }
  return null;
}

/** uiIcon lookup (loadIcon second line). */
export function contentUiIconRegion(type: string, name: string): TextureRegion | null {
  const atlas = Core.atlas;
  if (atlas == null) return null;
  return atlas.opt(`${type}-${name}-ui`) ?? contentIconRegion(type, name);
}

/** Vars icon sizes (v159.7 Vars.java: iconSmall = 8*3, iconMed = 8*4). */
const iconSmall = 8 * 3;
const iconMed = 8 * 4;
/** HudFragment.dsize / pauseHeight. */
const dsize = 65;
const pauseHeight = 36;

// ---------------------------------------------------------------------------
// IntFormat (mindustry.ui.IntFormat)
// ---------------------------------------------------------------------------

/**
 * A low-garbage way to format bundle strings — caches the formatted text and
 * only re-formats when the value changes (exact port; the builder is only
 * touched on value change, matching Java's StringBuilder reuse).
 */
class IntFormat {
  private last = '';
  private lastValue = Number.MIN_SAFE_INTEGER;
  private lastValue2 = Number.MIN_SAFE_INTEGER;

  constructor(private readonly key: string, private readonly converter: (v: number) => string = String) {}

  get(value: number): string {
    if (this.lastValue !== value) {
      this.last = bundleFormat(this.key, [this.converter(value)]);
    }
    this.lastValue = value;
    return this.last;
  }

  get2(value1: number, value2: number): string {
    if (this.lastValue !== value1 || this.lastValue2 !== value2) {
      this.last = bundleFormat(this.key, [value1, value2]);
    }
    this.lastValue = value1;
    this.lastValue2 = value2;
    return this.last;
  }
}

// ---------------------------------------------------------------------------
// Collapser (arc.scene.ui.layout.Collapser — static, non-animated subset)
// ---------------------------------------------------------------------------

/**
 * Collapser — wraps a single table whose layout height collapses to 0. The
 * arc class animates `currentHeight` over 0.4s; this port jumps straight to
 * the end state (identical static layout, no animation).
 */
class Collapser extends WidgetGroup {
  private collapsed: boolean;
  /** arc Collapser.currentHeight — the visible (clipped) height. */
  private currentHeight = 0;
  private readonly table: Table;

  constructor(table: Table, expanded: () => boolean, animate = false) {
    super();
    void animate; // arc Collapser(…, animate) — animation not ported
    this.table = table;
    this.collapsed = !expanded();
    this.addChild(table);
    this.update(() => {
      const col = !expanded();
      if (col !== this.collapsed) {
        this.collapsed = col;
        this.invalidateHierarchy();
      }
    });
  }

  layout(): void {
    this.table.setBounds(0, 0, this.getWidth(), this.getHeight());
    // Java: arc/scene/ui/layout/Collapser.java L128-133 — with no action
    // running, currentHeight follows the collapsed state.
    this.currentHeight = this.collapsed ? 0 : this.table.getPrefHeight();
  }

  /**
   * Java: arc Collapser.draw (L98-108) — the content is NOT drawn when fully
   * collapsed and is scissored to `currentHeight` while open. Without this
   * the wrapped table's children (labels!) still render at their own sizes
   * inside the 0-height group — that drew a permanent "< Core is under
   * attack >" label that no trigger ever fired.
   *
   * Clip args are LOCAL (0,0)-based: Java passes parent-space `x, y` because
   * arc's clipBegin applies the stage's batch matrix (parent space → screen).
   * In this port Group.drawChildren instead temporarily moves children to
   * ABSOLUTE stage coords (ancestors pretend to be at the origin), and
   * clipBegin → localToStageCoordinates adds this element's own x/y to the
   * args — so passing (this.x, this.y) double-counted the offset and
   * scissored the wrapped table completely off-screen (invisible core items
   * display). Passing (0, 0, w, h) is the port's equivalent of Java's call.
   */
  draw(batch: SpriteBatch): void {
    if (this.currentHeight > 1) {
      Draw.flush();
      if (this.clipBegin(0, 0, this.getWidth(), this.currentHeight)) {
        super.draw(batch);
        Draw.flush();
        this.clipEnd();
      }
    }
    // collapsed (currentHeight <= 1): draw nothing.
  }

  getPrefWidth(): number { return this.table.getPrefWidth(); }
  getPrefHeight(): number { return this.collapsed ? 0 : this.table.getPrefHeight(); }
  getMinWidth(): number { return 0; }
  getMinHeight(): number { return 0; }
}

// ---------------------------------------------------------------------------
// Bar (mindustry.ui.Bar)
// ---------------------------------------------------------------------------

/** Tex.bar / Tex.barTop drawables (lazy — atlas loads after module init). */
let barDrawable: Drawable | null = null;
let barTopDrawable: Drawable | null = null;

/** Bar — the mindustry progress bar (Tex.bar + Tex.barTop + outline text). */
class Bar extends Element {
  private value = 0;
  private lastValue = 0;
  private blinkAlpha = 0;
  private outlineRadius = 0;
  private readonly blinkColor = new Color();
  private readonly outlineColor = new Color();
  /** Scratch label color (Java Bar.java L129: font.setColor(1,1,1,1), then
   * the cache draw multiplies parentAlpha — L132). */
  private static readonly labelColor = new Color();
  private label = '';

  constructor(
    name: () => string,
    color: () => Color,
    private readonly fraction: () => number,
  ) {
    super();
    this.lastValue = this.value = Mathf.clamp(fraction());
    this.update(() => {
      this.label = name();
      this.blinkColor.setc(color());
      this.setColor(color());
    });
  }

  blink(color: Color): this {
    this.blinkColor.setc(color);
    return this;
  }

  outline(color: Color, stroke: number): this {
    this.outlineColor.setc(color);
    this.outlineRadius = stroke;
    return this;
  }

  draw(batch: SpriteBatch): void {
    void batch;
    barDrawable ??= atlasDrawable('bar');
    barTopDrawable ??= atlasDrawable('bar-top');
    if (barDrawable == null || barTopDrawable == null) return;

    let computed = Mathf.clamp(this.fraction());
    if (this.lastValue > computed) {
      this.blinkAlpha = 1;
      this.lastValue = computed;
    }
    if (Number.isNaN(this.lastValue)) this.lastValue = 0;
    if (Number.isNaN(this.value)) this.value = 0;
    if (Number.isNaN(computed)) computed = 0;
    this.blinkAlpha = Mathf.lerpDelta(this.blinkAlpha, 0, 0.2);
    this.value = Mathf.lerpDelta(this.value, computed, 0.15);

    if (this.outlineRadius > 0) {
      Draw.color(this.outlineColor);
      barDrawable.draw(Draw.batch!, this.x - this.outlineRadius, this.y - this.outlineRadius,
        this.width + this.outlineRadius * 2, this.height + this.outlineRadius * 2);
    }

    Draw.color(0.1, 0.1, 0.1, 1); // Draw.colorl(0.1f)
    Draw.alpha(this.parentAlpha);
    barDrawable.draw(Draw.batch!, this.x, this.y, this.width, this.height);

    Draw.colorLerp(this.color, this.blinkColor, this.blinkAlpha);
    Draw.alpha(this.parentAlpha);

    const topWidth = this.width * this.value;
    const topRegion = barTopDrawable instanceof TextureRegionDrawable ? barTopDrawable.getRegion() : null;
    if (topWidth > (topRegion?.width ?? 0)) {
      barTopDrawable.draw(Draw.batch!, this.x, this.y, topWidth, this.height);
    } else {
      // scissored partial draw (Java: ScissorStack.push(scissor.set(x, y,
      // topWidth, height)) at Bar.java L117 — batch/parent space, which is
      // LOCAL (0,0) space in this port's draw-time coordinate convention;
      // passing (this.x, this.y) would double-count the bar's position)
      if (this.clipBegin(0, 0, Math.max(topWidth, 0.01), this.height)) {
        barTopDrawable.draw(Draw.batch!, this.x, this.y, topRegion?.width ?? topWidth, this.height);
        this.clipEnd();
      }
    }

    Draw.color();

    const font = Styles.outlineLabel.font;
    if (font != null && this.label.length > 0) {
      const width = font.getWidth(this.label);
      // Java Bar.java L129-132: font.setColor(1,1,1,1) → cache.addText →
      // font.getCache().draw(parentAlpha) — the bar text alpha MULTIPLIES
      // parentAlpha. The old port drew pure white, so labels stayed
      // full-bright inside translucent/fading panels (W19-A4; B2 audit F4).
      Bar.labelColor.set(1, 1, 1, this.parentAlpha);
      font.draw(this.label, this.x + this.width / 2 - width / 2,
        this.y + this.height / 2 - font.capHeight / 2 + 1, Bar.labelColor);
    }
  }
}

// ---------------------------------------------------------------------------
// mindustry.ui.Minimap — the HUD minimap table (Tex.pane + 140px region)
// ---------------------------------------------------------------------------

/** The inner 140x140 minimap renderer element (mindustry.ui.Minimap's Element). */
class MinimapRegionElement extends Element {
  /** MDTX patch 0031 (Minimap.java L58 `mapCell`) — the owning table cell,
   * re-sized from the minimapSize pref every act() (bound by Minimap's ctor). */
  private mapCell: Cell<MinimapRegionElement> | null = null;
  /** W27-C3: the camera-pan listener (upstream `listener`, Minimap.java
   * L26-40) — kept as a field so act() can rebind its button. */
  private readonly pan: ClickListener;
  /** W27-C3: the enclosing Minimap table's tap-toggle listener (upstream
   * `listener2`, bound from the Minimap ctor) — act() rebinds BOTH buttons,
   * mirroring the upstream pair in Minimap.java's act (L96-97). */
  private tapToggle: ClickListener | null = null;

  constructor(private readonly margin: number) {
    super();
    this.setSize(140, 140);
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- captured by the listener closure (Java: anonymous Element)
    const el = this;
    // Java Minimap.java L26-40: ClickListener(KeyCode.mouseRight) — releasing
    // the right button over the element pans the camera to the clicked map
    // position.
    const pan = new class extends ClickListener {
      clicked(_event: InputEvent, cx: number, cy: number): void {
        const region = minimap.getRegion();
        if (region == null) return;
        // Java Minimap.java L32-36: sx/sy from the element-local release
        // coords, minus the element's own x/y (its margin position inside the
        // table — margin quirk kept 1:1).
        const pos = minimap.clickWorldPosition((cx - el.x) / el.width, (cy - el.y) / el.height);
        if (pos != null) {
          // Java: control.input.panCamera(Tmp.v1.set(scaledX, scaledY)) —
          // InputHandler.java L2122-2126 + DesktopInput override L965-969
          // (sets `panning` so the follow camera doesn't pull it back)
          control.panCamera(pos.x, pos.y);
        }
      }
    }();
    pan.setButton(KeyCode.mouseRight);
    this.pan = pan;
    this.addListener(pan);
  }

  /** W27-C4: the Minimap ctor binds the owning cell after add() (upstream
   * keeps `mapCell` as a field captured in the ctor's `add(...)`). */
  bindMapCell(cell: Cell<MinimapRegionElement>): void {
    this.mapCell = cell;
  }

  /** W27-C3: the Minimap ctor binds the toggle listener (upstream
   * `listener2 = new ClickListener(...)` on the table). */
  bindToggleListener(listener: ClickListener): void {
    this.tapToggle = listener;
  }

  act(_delta: number): void {
    // W27-C4 / MDTX patch 0031 (Minimap.java act L91-95):
    //   int size = mindustryX.VarsX.minimapSize.get();
    //   mapCell.size(size);
    //   setSize(Scl.scl(size));
    // re-applied EVERY act so the slider live-resizes the HUD minimap. Cell.size
    // applies Scl internally (the raw pref goes in), the element takes the
    // Scl-scaled value — Scl.scl = 1 here, so the pixel value is the pref
    // value. The pref is only read in mdtx mode (W27-C3 convention: a stored
    // value from a previous mdtx session must not leak into a vanilla page).
    const prefSize = mdtxEnabled ? minimapSizePref.get() : 140;
    this.mapCell?.size(prefSize);
    const size = Scl.sclx(prefSize);
    this.setSize(size, size);
    // Java re-pins the element inside the table every act
    this.setPosition(this.margin, this.margin);

    // W27-C3 / MDTX patch 0031 (Minimap.java act L96-97):
    //   listener.setButton(LogicExt.invertMapClick ? KeyCode.mouseLeft : KeyCode.mouseRight);
    //   listener2.setButton(LogicExt.invertMapClick ? KeyCode.mouseRight : KeyCode.mouseLeft);
    // — inverted, LEFT pans the camera ("左键拖动") and RIGHT opens the
    // fullscreen map ("右键打开"); vanilla keeps right-pan / left-open.
    // The pref is only read in mdtx mode (a stored value from a previous
    // mdtx session must not leak into a vanilla page).
    const inverted = mdtxEnabled && invertMapClickPref.get();
    this.pan.setButton(inverted ? KeyCode.mouseLeft : KeyCode.mouseRight);
    this.tapToggle?.setButton(inverted ? KeyCode.mouseRight : KeyCode.mouseLeft);
  }

  protected sizeChanged(): void {
    // W27-C4 / MDTX patch 0031 (Minimap.java L102-106):
    //   mapCell.getTable().invalidate();
    // Port adaptation: invalidateHierarchy() — the port's layout engine only
    // re-flows an ancestor chain when invalidated up to the root, otherwise
    // the Tex.pane frame / enclosing HUD cells stay at the old size.
    super.sizeChanged();
    this.mapCell?.getTable()?.invalidateHierarchy();
  }

  draw(_batch: SpriteBatch): void {
    if (minimap.getRegion() == null) return;
    if (!this.clipBegin()) return;

    Draw.rect(minimap.getRegion()!, this.x + this.width / 2, this.y + this.height / 2, this.width, this.height);

    if (minimap.getTexture() != null) {
      Draw.alpha(this.parentAlpha);
      minimap.drawEntities(this.x, this.y, this.width, this.height, false);
    }

    this.clipEnd();
  }
}

/** mindustry.ui.Minimap — Tex.pane frame, 5px margins, click → full map view. */
export class Minimap extends Table {
  constructor() {
    super(Styles.pane);
    const margin = 5;
    this.touchable = 'enabled';

    // W27-C4 / MDTX patch 0031: keep the cell (upstream `mapCell = add(...)`) —
    // the element re-applies the minimapSize pref to it every act().
    const mapCell = this.add(new MinimapRegionElement(margin)).size(140);
    const region = mapCell.get();
    region.bindMapCell(mapCell);

    this.margin(margin);

    // scroll: zoom the minimap region (Java Minimap scrolled listener)
    this.addListener(new class extends InputListener {
      scrolled(_event: unknown, _x: number, _y: number, _amountX: number, amountY: number): boolean {
        minimap.zoomBy(amountY);
        return true;
      }
    }() as unknown as EventListener);

    // click: open the fullscreen map (Java: ui.minimapfrag.toggle()).
    // Java Minimap.java L76-110 — tap-square ClickListener: a drag beyond
    // Scl.scl(11f) from the press point cancels the click, so camera-drag
    // strokes that merely end over the minimap never toggle the fullscreen
    // map. The mobile drag-to-zoom branch (L100-103) is ported below.
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- captured by the listener (Java: outer Minimap.this)
    const map = this;
    // W27-C3 / MDTX patch 0031 (Minimap.java L70): `listener2 =
    // new ClickListener(){...}` — kept as a local so the region element can
    // rebind its button from act() (the upstream act does the same pair).
    const tapToggle = new class extends ClickListener {
      constructor() {
        super();
        this.setTapSquareSize(11); // Java: tapSquareSize = Scl.scl(11f), Scl.scl(1)=1
      }

      touchUp(event: InputEvent, x: number, y: number, pointer: number, button: KeyCode | null): void {
        // Java Minimap.java L82-91: only complete the click when the release
        // happens inside the tap square; otherwise silently drop the press.
        if (this.inTapSquare()) {
          super.touchUp(event, x, y, pointer, button);
        } else {
          this.pressed = false;
          this.pressedPointer = -1;
          this.pressedButton = null;
          this.cancelled = false;
        }
      }

      touchDragged(event: InputEvent, x: number, y: number, pointer: number): void {
        // Java Minimap.java L94-99
        if (!this.inTapSquare(x, y)) this.invalidateTapSquare();
        super.touchDragged(event, x, y, pointer);
        // Java Minimap.java L100-103: mobile — dragging vertically zooms the
        // minimap region: zoom 1 at the top edge up to
        // min(world.w, world.h)/16/2 at the bottom edge (`y / height` with
        // height = the enclosing Minimap table's height).
        if (Vars.mobile) {
          const max = Math.min(world.width(), world.height()) / 16 / 2;
          minimap.setZoom(1 + (y / map.getHeight()) * (max - 1));
        }
      }

      clicked(): void {
        minimapfrag.toggle();
      }
    }();
    this.addListener(tapToggle);
    region.bindToggleListener(tapToggle);

    this.update(() => {
      const scene = Core.scene;
      if (scene == null) return;
      const e = scene.getHoverElement();
      if (e != null && e.isDescendantOf(this)) {
        this.requestScroll();
      } else if (scene.getScrollFocus() === this) {
        scene.setScrollFocus(null);
      }
    });
  }
}

// ---------------------------------------------------------------------------
// MinimapFragment (mindustry.ui.fragments.MinimapFragment)
// ---------------------------------------------------------------------------

  /**
   * Fullscreen map view: black background + whole-map texture + entity markers,
   * drag-pan / scroll-zoom / right-click camera pan, "Minimap" title + Back.
   * W27-C3 (invertMapClick, patch 0031 MinimapFragment.java L87/L98): the
   * camera-pan button (touchDown panTo + the right-drag pan override) swaps
   * right→left while inverted; view-dragging rides the OTHER button.
   */
class MinimapFragmentImpl {
  private shownFlag = false;
  private panx = 0;
  private pany = 0;
  private zoom = 1;
  /** Java MinimapFragment.baseSize = Scl.scl(5f). */
  private readonly baseSize = 5;

  /**
   * The fullscreen map element. W23-DR: public — DesktopInput.java L233's Tab
   * focus gate checks isDescendantOf(ui.minimapfrag.elem) (the port's
   * playerListToggleAllowed in dialogs-players.ts).
   */
  elem: Element | null = null;

  private rectBounds(): { x: number; y: number; width: number; height: number } {
    const w = Core.graphics?.width ?? 0;
    const h = Core.graphics?.height ?? 0;
    const tex = minimap.getTexture();
    const ratio = tex == null ? 1 : tex.height / tex.width;
    const size = this.baseSize * this.zoom * world.width();
    return { x: w / 2 + this.panx * this.zoom - size / 2, y: h / 2 + this.pany * this.zoom - size / 2 * ratio, width: size, height: size * ratio };
  }

  build(parent: Group): void {
    const drawFull = (x: number, y: number, w: number, h: number): void => {
      w = Core.graphics?.width ?? 0;
      h = Core.graphics?.height ?? 0;
      const size = this.baseSize * this.zoom * world.width();

      Draw.color(Color.black);
      Fill.crect(0, 0, w, h);

      if (minimap.getFullRegion() != null) {
        Draw.color();
        const tex = minimap.getTexture()!;
        const ratio = tex.height / tex.width;
        Draw.rect(minimap.getFullRegion()!, w / 2 + this.panx * this.zoom, h / 2 + this.pany * this.zoom, size, size * ratio);

        const bounds = this.rectBounds();
        minimap.drawEntities(bounds.x, bounds.y, bounds.width, bounds.height, true);
      }

      Draw.color();
      void x; void y;
    };

    this.elem = new (class extends Element {
      drawFn: ((x: number, y: number, w: number, h: number) => void) | null = null;
      draw(batch: SpriteBatch): void {
        void batch;
        this.drawFn?.(this.x, this.y, this.getWidth(), this.getHeight());
      }
    })();
    (this.elem as unknown as { drawFn: typeof drawFull }).drawFn = drawFull;
    this.elem.setFillParent(true);
    this.elem.setVisible(() => this.shownFlag);
    this.elem.touchable = 'enabled';
    this.elem.update(() => {
      this.elem!.setBounds(0, 0, Core.graphics?.width ?? 0, Core.graphics?.height ?? 0);
      // Java MinimapFragment.java L62-73: take keyboard + scroll focus (unless
      // chat is open / a TextField holds the keyboard) so wheel zoom reaches
      // this element — Scene.scrolled only targets the scroll focus. The
      // update runnable never runs while the element is invisible, and the
      // scene clears focus of invisible elements each act().
      if (!chatfrag.shown() && !(Core.scene?.hasField() ?? false)) {
        this.elem!.requestKeyboard();
        this.elem!.requestScroll();
      }
      // Java: Core.input.keyTap(Binding.menu) → shown = false
      if (Core.input?.keyTap(KeyCode.escape) ?? false) this.shownFlag = false;
    });
    parent.addChild(this.elem);

    // gesture handling (Java MinimapFragment.java L76-118, ElementGestureListener):
    // non-right drag pans the VIEW (panx/pany); right press pans the CAMERA to
    // that map position immediately (L98-103) and right-drag keeps panning it
    // continuously (L88-95 pan override); scroll zooms the view 0.25..10
    // (L123-125). Arc's pooled InputEvent carries the press button into the
    // drag dispatch (InputEvent.reset never clears keyCode), so Java's pan
    // override can test event.keyCode — this port tracks it from touchDown.
    // (Pinch zoom + mobile double-tap ping + the ping key bind are not ported:
    // desktop-only, no multiplayer.)
    // W27-C3: the two mouseRight tests become the inverted-aware camPanButton()
    // (patch 0031 L87 `event.keyCode != (invert ? mouseLeft : mouseRight)` /
    // L98 `button == (invert ? mouseLeft : mouseRight)`).
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- captured by the listener closures below
    const self = this;
    let lastX = 0;
    let lastY = 0;
    let dragButton: KeyCode | null = null;
    this.elem.addListener(new class extends InputListener {
      touchDown(_event: InputEvent, x: number, y: number, _pointer: number, button: KeyCode | null): boolean {
        lastX = x;
        lastY = y;
        dragButton = button;
        // Java L98-103: camera-pan button press → immediate camera pan to the
        // tapped map position (panTo, clamped to the world)
        if (button === self.camPanButton()) self.panCameraToMap(x, y);
        return true;
      }
      touchDragged(_event: InputEvent, x: number, y: number, _pointer: number): void {
        // Java L88-95 pan override: camera-pan-button drag → continuous CAMERA
        // pan; other drags pan the fullscreen view itself
        if (dragButton === self.camPanButton()) {
          self.panCameraToMap(x, y);
        } else {
          self.panx += (x - lastX) / self.zoom;
          self.pany += (y - lastY) / self.zoom;
        }
        lastX = x;
        lastY = y;
      }
      touchUp(_event: InputEvent, _x: number, _y: number, _pointer: number, _button: KeyCode | null): void {
        dragButton = null;
      }
      scrolled(_event: InputEvent, _x: number, _y: number, _ax: number, amountY: number): boolean {
        self.zoom = Mathf.clamp(self.zoom - amountY / 10 * self.zoom, 0.25, 10);
        return true;
      }
    }());

    fillTable(parent, (t) => {
      t.setVisible(() => this.shownFlag);
      labelStyle(t.add(bundleGet('minimap')).pad(10), Styles.outlineLabel);
      t.row();
      t.add().growY();
      t.row();
      const back = buttonOf(bundleGet('back'), Icon.leftOpen ?? null, Styles.defaultt, 40, () => {
        this.shownFlag = false;
      });
      t.add(back).size(220, 60).pad(10);
    });
  }

  shown(): boolean {
    return this.shownFlag;
  }

  /**
   * W27-C3 (invertMapClick): the camera-pan button for the fullscreen map —
   * mouseRight, mouseLeft while `gameUI.invertMapClick` is on (patch 0031
   * MinimapFragment.java L87/L98). Vanilla (!mdtxEnabled) always mouseRight.
   */
  private camPanButton(): KeyCode {
    return mdtxEnabled && invertMapClickPref.get() ? KeyCode.mouseLeft : KeyCode.mouseRight;
  }

  hide(): void {
    this.shownFlag = false;
  }

  toggle(): void {
    if (minimap.getTexture() != null) {
      const size = this.baseSize * this.zoom * world.width();
      const tex = minimap.getTexture()!;
      const ratio = tex.height / tex.width;
      const unit = this.playerPos();
      // Java panx/pany (y-up UI); this port's UI is y-down, so the y term
      // flips: pan to center the player's position in the view
      this.panx = (size / 2 - unit.x / (world.width() * Vars.tilesize) * size) / this.zoom;
      this.pany = (unit.y / (world.height() * Vars.tilesize) * size * ratio - size * ratio / 2) / this.zoom;
    }
    this.shownFlag = !this.shownFlag;
  }

  /** Java MinimapFragment.panTo (L155-157) — click position → world →
   * control.input.panCamera (DesktopInput override: sets `panning`). */
  private panCameraToMap(x: number, y: number): void {
    const r = this.rectBounds();
    const wx = ((x - r.x) / r.width) * world.unitWidth() - Vars.tilesize / 2;
    const wy = world.unitHeight() - ((y - r.y) / r.height) * world.unitHeight() - Vars.tilesize / 2;
    const clampedX = Mathf.clamp(wx, -Vars.tilesize / 2, world.unitWidth() + Vars.tilesize / 2);
    const clampedY = Mathf.clamp(wy, -Vars.tilesize / 2, world.unitHeight() + Vars.tilesize / 2);
    control.panCamera(clampedX, clampedY);
  }

  private playerPos(): { x: number; y: number } {
    const unit = Vars.player.unit as { x?: unknown; y?: unknown } | null;
    if (unit == null || typeof unit.x !== 'number' || typeof unit.y !== 'number') {
      return { x: renderer.camera.position.x, y: renderer.camera.position.y };
    }
    return { x: unit.x, y: unit.y };
  }
}

// ---------------------------------------------------------------------------
// CoreItemsDisplay (mindustry.ui.CoreItemsDisplay)
// ---------------------------------------------------------------------------

interface CoreItemsLike {
  items?: { items?: number[] } | null;
}

/** Minimal core-building shape for the under-attack health watcher. */
interface CoreHealthLike {
  health: number;
  maxHealth: number;
}

/**
 * CoreItemsDisplay — 1:1 port of mindustry.ui.CoreItemsDisplay (v159.7).
 *
 * Per used item the table holds EXACTLY ONE Image (item uiIcon, iconSmall) and
 * ONE amount Label driven by a provider. The table is rebuilt ONLY when a new
 * item type appears in the core (Java `usedItems` set semantics) — amount
 * changes are reflected by the label providers, never by rebuilding. The
 * update listener lives on the display itself (Java rebuild() installs it),
 * so it ticks anywhere the display is added.
 */
class CoreItemsDisplay extends Table {
  private readonly usedItems = new Set<Item>();
  private core: CoreItemsLike | null = null;

  constructor() {
    super();
    this.top();
    this.rebuild();
  }

  /** Java: core = Vars.player.team().core(). */
  private playerCore(): CoreItemsLike | null {
    const data = state.teams.get(Vars.player.team);
    if (data == null || data.cores.length === 0) return null;
    return data.cores[0] as unknown as CoreItemsLike;
  }

  /** Java resetUsed() — drops the used-item set (ResetEvent). */
  resetUsed(): void {
    this.usedItems.clear();
    this.background(null);
  }

  rebuild(): void {
    this.clearChildren();
    if (this.usedItems.size > 0) {
      this.background(Styles.black6);
      this.margin(4);
    }

    // Java rebuild()'s update(): refresh the cached core, rebuild when an item
    // type crosses zero into the core for the first time
    this.update(() => this.updateDisplay());

    let i = 0;
    for (const item of content.byType(ContentType.item) as Item[]) {
      if (!this.usedItems.has(item)) continue;
      // Java: image(item.uiIcon).size(iconSmall).padRight(3) + tooltip
      const iconRegion = contentUiIconRegion('item', item.name);
      const iconCell = this.add(iconRegion != null ? new Image(iconRegion) : new Image(Styles.whiteui));
      iconCell.size(iconSmall).padRight(3);
      iconCell.get().tooltipText = item.localizedName;
      // Java: label(() -> ...).padRight(3).minWidth(52f).left() — ONE label,
      // NO style call → the scene default label (Fonts.def, the shadow font —
      // CoreItemsDisplay.java L39). The old outlineLabel override routed the
      // amounts through the outline font, whose centered 2×outline border
      // stroke fills digit counters (font.ts rasterizePixels), so every
      // number rendered as an unreadable "doubled" solid block.
      this.label(() => this.core == null ? '0' : UI.formatAmount(this.coreAmount(item)))
        .padRight(3).minWidth(52).left();
      if (++i % 4 === 0) this.row();
    }
  }

  private coreAmount(item: Item): number {
    return this.core?.items?.items?.[item.id] ?? 0;
  }

  /** Java rebuild()'s update() body. */
  updateDisplay(): void {
    this.core = this.playerCore();
    let dirty = false;
    for (const item of content.byType(ContentType.item) as Item[]) {
      if ((this.core?.items?.items?.[item.id] ?? 0) > 0 && !this.usedItems.has(item)) {
        this.usedItems.add(item);
        dirty = true;
      }
    }
    if (dirty) this.rebuild();
  }
}

// ---------------------------------------------------------------------------
// player icon + SideBar (HudFragment.makeStatusTable internals)
// ---------------------------------------------------------------------------

/** Minimal player-unit view used by the status table (PlayerComp subset). */
interface PlayerUnitLike {
  x: number;
  y: number;
  health: number;
  maxHealth: number;
  dead: boolean;
  shield: number;
  type: { name: string; drawMinimap: boolean; abilities: unknown[] };
}

function playerUnit(): PlayerUnitLike | null {
  return (Vars.player.unit as unknown as PlayerUnitLike | null) ?? null;
}

/** Java PlayerComp.icon() — dead: core unit/alpha icon, else the unit's icon. */
function playerIconRegion(): TextureRegion | null {
  const unit = playerUnit();
  if (unit == null || unit.dead) {
    // alpha's icon (no bestCore unitType lookup — the core block chain is not
    // exposed to the UI in this port)
    return contentUiIconRegion('unit', 'alpha');
  }
  return contentUiIconRegion('unit', unit.type.name);
}

/** `t.image(() -> player.icon())` — an Image that tracks the player's unit. */
class PlayerIconImage extends Image {
  private current: TextureRegion | null | undefined = undefined;

  constructor() {
    super(playerIconRegion(), 'fit');
    this.update(() => {
      const region = playerIconRegion();
      if (region !== this.current) {
        this.current = region;
        this.setDrawable(region != null ? new TextureRegionDrawable(region) : null);
      }
    });
  }
}

/**
 * HudFragment.SideBar — the chevron health/ammo bar flanking the player icon.
 * Ported line-for-line from HudFragment.java's inner class (Fill.quad shape,
 * blink flash on decrease, lerpDelta-smoothed value).
 */
class SideBar extends Element {
  private last = 0;
  private blink = 0;
  private value = 0;

  constructor(
    private readonly amount: () => number,
    private readonly flash: () => boolean,
    private readonly flip: boolean,
    private readonly drawBackFlag: () => boolean,
    color: Color,
  ) {
    super();
    this.setColor(color);
  }

  draw(_batch: SpriteBatch): void {
    const next = this.amount();

    let clamped = next;
    if (Number.isNaN(clamped) || !Number.isFinite(clamped)) clamped = 1;

    if (clamped < this.last && this.flash()) {
      this.blink = 1;
    }

    this.blink = Mathf.lerpDelta(this.blink, 0, 0.2);
    this.value = Mathf.lerpDelta(this.value, clamped, 0.15);
    this.last = clamped;

    if (Number.isNaN(this.value) || !Number.isFinite(this.value)) this.value = 1;

    const tmp = SideBar.tmpColor;
    if (this.drawBackFlag()) this.drawInner(tmp.setc(Pal.darkishGray), 1);
    this.drawInner(tmp.setc(this.color).lerp(Color.white, this.blink), this.value);
  }

  private static readonly tmpColor = new Color();

  private drawInner(color: Color, fractIn: number): void {
    if (fractIn < 0) return;

    const fract = Mathf.clamp(fractIn);
    let x = this.x;
    let width = this.width;
    if (this.flip) {
      x += width;
      width = -width;
    }

    const stroke = width * 0.35;
    const bh = this.height / 2;
    Draw.color(color.r, color.g, color.b, color.a * this.parentAlpha);

    const f1 = Math.min(fract * 2, 1);
    const f2 = (fract - 0.5) * 2;

    const bo = -(1 - f1) * (width - stroke);

    Fill.quad(
      x, this.y,
      x + stroke, this.y,
      x + width + bo, this.y + bh * f1,
      x + width - stroke + bo, this.y + bh * f1,
    );

    if (f2 > 0) {
      const bx = x + (width - stroke) * (1 - f2);
      Fill.quad(
        x + width, this.y + bh,
        x + width - stroke, this.y + bh,
        bx, this.y + this.height * fract,
        bx + stroke, this.y + this.height * fract,
      );
    }

    Draw.color(1, 1, 1, 1); // Draw.reset()

    // (flip restore: x/width are locals)
  }
}

// ---------------------------------------------------------------------------
// HudFragment
// ---------------------------------------------------------------------------

/** arc Interp.fade = smoother (Interp.java L26: a³·(a·(6a−15)+10)) — the
 * toast slide easing (HudFragment.java L771-777 Actions.translateBy 1s). */
function toastFade(a: number): number {
  return a * a * a * (a * (a * 6 - 15) + 10);
}

class HudFragment {
  shown = true;
  private readonly coreItems = new CoreItemsDisplay();
  /** Java HudFragment.blockfrag — the shared PlacementFragment singleton
   * (declared after the class below, initialized before hudfrag; exported for
   * inputhandler's middle-click eyedropper reroute, W12-A8: Java
   * PlacementFragment.updatePick). */
  private readonly blockfrag: PlacementFragment = blockfrag;

  private hudText = '';
  private showHudText = false;
  private hudLabel: Table | null = null;
  private coreAttackTime = 0;
  /** Previous-frame health of the player's cores (under-attack watcher). */
  private readonly lastCoreHealth = new Map<CoreHealthLike, number>();

  build(parent: Group): void {
    // GameOverDialog wiring lives in dialogs-gameover.ts (W10-F7): the
    // Control-side GameOverEvent handler (Effect.shake + Time.run(3s) →
    // ui.restart.show) — Java Control.java L132-137 / Logic.java L433-439.
    // (The previous WaveEvent/StateChangeEvent listener here never fired:
    // logic.gameOver fires GameOverEvent, which this block did not hear.)
    Events.on(ResetEvent, () => {
      // Java: coreItems.resetUsed() + coreItems.clear()
      this.coreItems.resetUsed();
      this.coreItems.rebuild();
      this.coreAttackTime = 0;
      this.lastCoreHealth.clear();
      if (this.hudLabel != null) this.hudLabel.color.a = 0;
      this.showHudText = false;
      this.blockfrag.rebuild();
    });

    // 'core is under attack' notification timer (Java: Trigger.teamCoreDamage)
    Events.run(Trigger.teamCoreDamage, () => {
      this.coreAttackTime = 240;
    });

    // paused table (HudFragment.build "paused table")
    fillTable(parent, (t) => {
      const sidePad = dsize * 5 + 4;
      t.name = 'paused';
      // Java HudFragment.java L290: the landscape paused banner is hidden on
      // mobile portrait (the mobile overlaymarker's own label replaces it).
      t.top().setVisible(() => state.isPaused && this.shown && !(Vars.mobile && isPortrait()));
      t.touchable = 'disabled';
      t.table(Styles.black6, (top) => {
        labelStyle(top.label(() => bundleGet(state.gameOver && state.isCampaign ? 'sector.curlost' : 'paused'))
          .pad(8), Styles.outlineLabel);
        top.spacerX(sidePad);
      }).height(pauseHeight).growX().padLeft(sidePad);
    });

    // minimap + position (HudFragment.build "minimap + position")
    fillTable(parent, (t) => {
      t.name = 'minimap/position';
      // Java SettingsMenuDialog.java L515: the minimap setting DEFAULTS to
      // !mobile (off on phones — the fullscreen map still opens from the HUD
      // button tap).
      t.setVisible(() => appSettings().getBool('minimap', !Vars.mobile) && this.shown);
      t.add(new Minimap()).name('minimap');
      t.row();
      labelStyle(t.label(() => {
        const pos = appSettings().getBool('position', false);
        const mousePos = appSettings().getBool('mouseposition', false);
        const parts: string[] = [];
        if (pos) {
          const unit = playerUnit();
          const x = unit != null ? unit.x : renderer.camera.position.x;
          const y = unit != null ? unit.y : renderer.camera.position.y;
          parts.push(`${World.toTile(x)},${World.toTile(y)}\n`);
        }
        if (mousePos) {
          const m = mouseWorld();
          parts.push(`[lightgray]${World.toTile(m.x)},${World.toTile(m.y)}`);
        }
        return parts.join('');
      }).visible(() => appSettings().getBool('position', false) || appSettings().getBool('mouseposition', false))
        .touchable('disabled').name('position'), Styles.outlineLabel);
      t.top().right();
    });

    // BlockInventoryFragment (Java InputHandler.add L2261: inv.build(group) —
    // the input group this whole build() mirrors, added to hudGroup BEFORE
    // "overlaymarker"; inv's table is added before config's, matching Java's
    // inv.build → config.build order). Shows the stored-items grid next to a
    // tapped non-configurable building (tileTapped → blockInv.showFor).
    blockInv.build(parent);

    // BlockConfigFragment (Java InputHandler.buildUI L2262: config.build(group),
    // with the group inserted into hudGroup *before* "overlaymarker" — i.e.
    // below the wave-info table in z-order; the table itself floats at the
    // tapped building's screen position, it is NOT anchored top-left).
    blockConfig.build(parent);
    // Java control.input.config singleton — Building.deselect (BuildingComp.java
    // L400-404, W20R-R5 M2) reads it through the building.ts hook (world cannot
    // import ui/blockconfig: module-eval cycle; W21-A6).
    setBuildingConfigFragment(blockConfig);

    // menu at top left (HudFragment.build "overlaymarker")
    fillTable(parent, (cont) => {
      cont.name = 'overlaymarker';
      cont.top().left();

      // Java HudFragment.java L360-449: the `if(mobile){}` branch — portrait
      // paused label + the "mobile buttons" row (menu/flip/schematics/pause/
      // chat-research-database, dsize=65, black6) ABOVE the wave stack.
      // Desktop skips the branch entirely (desktop output pixel-identical).
      if (Vars.mobile) {
        buildMobileHudButtons(cont, this);
      }

      cont.update(() => {
        const input = Core.input;
        if (input == null) return;
        const field = Core.scene?.hasField() ?? false;
        const dialog = Core.scene?.hasDialog() ?? false;
        const keyboard = Core.scene?.hasKeyboard() ?? false;

        // Java HudFragment cont.update: toggleMenus (C) flips HUD visibility
        if (input.keyTap(KeyCode.c) && !chatfrag.shown() && !dialog && !field) {
          this.shown = !this.shown;
        }

        // Control.java L731-737: Binding.pause (Space) — this HUD fragment is
        // the SOLE pause-key owner (the duplicate inputhandler.ts handler was
        // removed — W10-R1 H3; keyTap is true for the whole frame, so two
        // handlers toggled twice = net no-op). Java gates on
        // !renderer.isCutscene() && !scene.hasDialog() && !scene.hasKeyboard()
        // && !ui.restart.isShown() — without the isCutscene term, Space during
        // a launch/land cutscene paused for 1 frame before logic.ts's
        // auto-resume (Control L726-728) un-paused it (W14-A3b P1 flicker).
        // A pauseDisabled ruleset shows a toast in Java (not ported — the
        // toggle is simply refused).
        if (input.keyTap(KeyCode.space) && !renderer.isCutscene() && !dialog && !keyboard && !UI.restart.isShown()
          && (state.isPaused || state.isPlaying)
          && !state.rules.pauseDisabled && !(state.isCampaign && state.afterGameOver)) {
          state.set(state.isPaused ? State.playing : State.paused);
        }
        // Java Control.java L746-755: Binding.menu (ESC) — opens the pause
        // menu, gated on !ui.restart.isShown() (NOT on state.gameOver: once
        // the GameOverDialog is closed, ESC works again — Java has no
        // gameOver gate here). The old !state.gameOver gate left the game in
        // a zombie state when the core died (W10-V1b finding).
        if (input.keyTap(KeyCode.escape) && !UI.restart.isShown() && !minimapfrag.shown()) {
          if (chatfrag.shown()) {
            chatfrag.hide();
          } else if (!UI.paused.isShown() && !(Core.scene?.hasDialog() ?? false)) {
            // W27-A3: the keyTap gate is 1:1 with Java Control.java L749
            // `else if(!ui.paused.isShown() && !scene.hasDialog())` — the
            // `!ui.paused.isShown()` term was previously dropped. It is the
            // ONLY guard for the hide-fade window: Dialog.hide() restores
            // keyboard/scroll focus to null synchronously (dialog.ts L417-425,
            // arc Dialog.java L532-538), so scene.hasDialog() — which is
            // focus-based (scene.ts L96-106 = arc Scene.java L112-114) —
            // reads FALSE the moment hide() runs, while the dialog is still
            // in the scene fading out (arc Dialog.java L540-542 action
            // sequence [fadeOut, removeListener, remove] — isShown() stays
            // true until remove). The posted closeOnBack hide (arc
            // Dialog.java L463-468 `Core.app.post(this::hide)`) then executes
            // at webapp frame start (webapp.ts L99-108), BEFORE the next ESC
            // edge drains (input.update) — so a rapid ESC press sees
            // keyTap=true && hasDialog=false in the SAME frame and re-opened
            // the pause menu it had just closed (W26: "关对话框同帧 pause menu
            // 也打开"). Java blocks that reopen with isShown() because its
            // runnables run after listener.update (SdlApplication.java L217→
            // L219) AND postUpdate clears the edge the same frame
            // (SdlApplication.java L222, KeyboardDevice.java L11-17) — one
            // key edge → one state transition. The isShown term restores
            // exactly that invariant for the pause menu (proved by
            // agent-ctx/tmp-w27a3/sim4.ts: js gate → stuck OPEN; this gate →
            // CLOSED, matching the SdlApplication-order reference).
            UI.paused.show();
            if (!state.rules.pauseDisabled) {
              state.set(State.paused);
            }
          }
        }
      });

      const wavesMain = new Table();
      const editorHeight = new (class extends Element {
        getPrefHeight(): number { return 123; } // Scl.scl(123f)
      })();
      editorHeight.visible = false;
      editorHeight.touchable = 'disabled';
      const stackCell = cont.stack(wavesMain, editorHeight);
      stackCell.name('waves/editor');

      wavesMain.setVisible(() => this.shown && !state.isEditor);
      wavesMain.top().left();
      wavesMain.name = 'waves';

      wavesMain.table((s) => {
        // wave info button with text
        s.add(this.makeStatusTable()).grow().name('status');

        const rightStyle = new ImageButtonStyle();
        rightStyle.over = Styles.buttonRightOver;
        rightStyle.down = Styles.buttonRightDown;
        rightStyle.up = Styles.buttonRight;
        rightStyle.disabled = Styles.buttonRightDisabled;
        rightStyle.imageDisabledColor = Color.clear;
        rightStyle.imageUpColor = Color.white;

        // table with button to skip wave
        const skip = new ImageButton(Icon.play ?? null, rightStyle);
        // Java HudFragment.java L502-508: the click runs logic.skipWave() only
        // — no sound plays on skip (W12-R3 D8).
        skip.clicked(() => {
          state.skipWave();
        });
        skip.update(() => skip.setDisabled(!this.canSkipWave()));
        skip.resizeImage(30);
        skip.name = 'skip';
        s.add(skip).growY().fillX().right().width(40);
        skip.toBack();
      }).width(dsize * 5 + 4).name('statustable');

      wavesMain.row();

      this.addInfoTable(wavesMain.table().width(dsize * 5 + 4).left().get());

      // fps/ping display (same row as the wave stack — right of the wave pane)
      // Java HudFragment.java L550-574: gated by Core.settings.getBool("fps"),
      // fps = Core.graphics.getFramesPerSecond() (the port's rAF-based rolling
      // counter in WebGraphics), memory = the app heap (→ performance.memory
      // on the web; without it the row parks at "Mem: 0mb" like Java would
      // with a zero heap).
      cont.table((info) => {
        info.name = 'fps/ping';
        info.touchable = 'disabled';
        info.top().left().margin(4);
        info.setVisible(() => appSettings().getBool('fps', false) && this.shown);
        // Java HudFragment.java L550-574 — fps row + memory row + (net-only)
        // ping/tps rows, all outlineLabel, left-aligned.
        const fps = new IntFormat('fps');
        const mem = new IntFormat('memory');
        labelStyle(info.label(() => fps.get(Math.round(Core.graphics?.framesPerSecond ?? 0)))
          .left().name('fps'), Styles.outlineLabel);
        info.row();
        // Java L566-568 (desktop branch): mem.get((int)(getJavaHeap()/1024/1024))
        // — ALWAYS "Mem: {0}mb". performance.memory.usedJSHeapSize is the web
        // analog; browsers without it (Firefox/Safari) render "Mem: 0mb"
        // rather than a non-vanilla row (W12-R3 D7).
        labelStyle(info.label(() => {
          const perfMem = (performance as { memory?: { usedJSHeapSize: number } }).memory;
          return mem.get(Math.trunc((perfMem?.usedJSHeapSize ?? 0) / 1024 / 1024));
        })
          .left().name('memory'), Styles.outlineLabel);
      }).top().left();
    });

    // core info (HudFragment.build "coreinfo")
    fillTable(parent, (t) => {
      t.top();
      t.setVisible(() => this.shown);
      t.name = 'coreinfo';

      // Real-core-damage detection for the banner below: Java fires
      // Trigger.teamCoreDamage from CoreBlock.CoreBuild.damage() when the
      // PLAYER team's core is damaged (CoreBlock.java L793-800). The port's
      // CoreBuild has no damage override yet (cross-task: storage.ts), so the
      // HUD detects real damage by diffing core health every frame — the
      // banner can no longer appear at wave start with an untouched core.
      t.update(() => this.watchCoreDamage());

      // pause-height spacer: pushes the core items below the paused banner
      t.add(new Collapser(new Table((v) => {
        v.add().height(pauseHeight);
      }), () => state.isPaused)).row();

      t.table((c) => {
        c.top();
        // core items
        c.add(new Collapser(this.coreItems,
          () => appSettings().getBool('coreitems', true) && !Vars.mobile && this.shown)).fillX().row();

        const notifDuration = 240;

        // 'core is under attack' table
        const attack = new Collapser(new Table((top) => {
          top.background(Styles.black6);
          // Java: add("@coreattack").pad(8) — no style call → scene default
          // label (Fonts.def) — HudFragment.java L603
          const labelCell = top.add(bundleGet('coreattack')).pad(8);
          // Java: the label pulses orange → scarlet (Mathf.absin)
          labelCell.update((label) => {
            label.color.setc(Color.orange).lerp(Color.scarlet, Mathf.absin(Time.time, 2, 1));
          });
        }), () => {
          if (state.isMenu || !state.teams.get(Vars.player.team).hasCore()) {
            this.coreAttackTime = 0;
            return false;
          }
          if (!this.shown || state.isPaused) return false;
          this.coreAttackTime -= Time.delta;
          return this.coreAttackTime > 0;
        }, true);
        attack.touchable = 'disabled';
        c.add(attack).fillX().row();
      }).row();

      // guardian/boss bar
      const maxBosses = 6;
      t.table((v) => {
        v.margin(10);
        v.add(new Bar(() => {
          const bosses = state.teams.bosses;
          const parts: string[] = [];
          for (let i = 0; i < Math.min(bosses.length, maxBosses); i++) {
            const type = (bosses[i] as unknown as { type: { name: string } }).type;
            parts.push(getUnicodeStr(type.name));
          }
          if (bosses.length > maxBosses) parts.push('[accent]+[]');
          parts.push(' ');
          parts.push(bundleGet('guardian'));
          return parts.join('');
        }, () => Pal.health, () => {
          if (state.boss() == null) return 0;
          let max = 0;
          let val = 0;
          for (const boss of state.teams.bosses as unknown as { maxHealth: number; health: number }[]) {
            max += boss.maxHealth;
            val += boss.health;
          }
          return max === 0 ? 0 : val / max;
        }).blink(Color.white).outline(new Color(0, 0, 0, 0.6), 7)).grow();
      }).fillX().width(320).height(60).name('boss')
        // Java HudFragment.java L651: hidden on mobile portrait.
        .visible(() => state.rules.waves && state.boss() != null && !(Vars.mobile && isPortrait()))
        .padTop(7).row();

      // hud label (tutorials / setHudText)
      this.hudLabel = t.table(Styles.black3, (p) => {
        p.margin(4);
        labelStyle(p.label(() => this.hudText), Styles.outlineLabel);
      }).touchable('disabled').get();
      const labelTable = this.hudLabel;
      labelTable.setVisible(() => (labelTable.color.a = Mathf.lerpDelta(labelTable.color.a, this.showHudText ? 1 : 0, 0.2)) >= 0.001);
    });

    // spawner warning (HudFragment "nearpoint")
    fillTable(parent, (t) => {
      t.name = 'nearpoint';
      t.touchable = 'disabled';
      const warn = t.table(Styles.black6, (c) => {
        // Java: c.add("@nearpoint") — no style call → scene default label
        // (Fonts.def) — HudFragment.java L660
        const cell = c.add(bundleGet('nearpoint'));
        (cell.get() as Label).setAlignment(Align.center, Align.center);
        // Java: the label pulses white → scarlet
        cell.update((l) => l.color.setc(Color.white).lerp(Color.scarlet, Mathf.absin(Time.time, 10, 1)));
      }).margin(6).get();
      // Java: the table fades in/out with the player's spawn proximity
      warn.update(() => {
        warn.color.a = Mathf.lerpDelta(warn.color.a, this.playerNearSpawn() ? 1 : 0, 0.1);
      });
      warn.color.a = 0;
    });

    // 'saving' indicator (shown by the saves wave)
    fillTable(parent, (t) => {
      t.name = 'saving';
      t.bottom().setVisible(() => false);
      labelStyle(t.add(bundleGet('saving')), Styles.outlineLabel);
    });

    // bottom-right block inventory
    this.blockfrag.build(parent);

    // LExecutor `message`/`cutscene` display path + objective world-marker
    // draw registration (ui/dialogs-messages.ts; Java needs no init step —
    // ui.*/renderer are global — the port wires its hooks once here, when the
    // HUD group exists).
    initMessagesUI();

    // Java InputHandler.add (InputHandler.java L2252-2256): the active input
    // handler's own UI group is added to ui.hudGroup and sent toBack, then
    // buildUI(group) fills it — on mobile that is MobileInput.buildUI
    // (MobileInput.java L279-344): the bottom-left cancel/pause-building
    // pair, the @command / @command.queue buttons and the schematic
    // flip/rotate/save table. The port's input mode is boot-fixed (?device=
    // param / UA detect), so the group is built once here (toBack keeps it
    // behind every other HUD fragment, matching Java's per-add() toBack).
    if (Vars.mobile) {
      buildMobileInputOverlays(parent);
    }

    // setrule ban/unban → ui.hudfrag.blockfrag.rebuild() (LExecutor.java
    // L1795-1811 !headless branch; W11-R3 D5).
    setBlockfragRebuild(() => this.blockfrag.rebuild());
  }

  /** Java spawner.playerNear() — the player standing in a drop zone. */
  private playerNearSpawn(): boolean {
    const unit = playerUnit();
    if (unit == null || !state.rules.waves) return false;
    return waves.playerNear(unit.x, unit.y, Vars.player.team);
  }

  /**
   * Under-attack detection: any player-team core whose health dropped since
   * the last frame starts the 240-tick notification (Java CoreBlock.java
   * L793-800 fires Trigger.teamCoreDamage from CoreBuild.damage()).
   *
   * Hardening against false positives at wave start: the FIRST observation of
   * a core only initializes its baseline (no trigger), and a drop only counts
   * when the core is genuinely below its maximum — spawn-time normalization
   * (create() → readAll() → heal()) cannot re-arm the banner because a core
   * sitting at ≥ 99.9% health is treated as untouched.
   */
  private watchCoreDamage(): void {
    if (state.isMenu) {
      this.lastCoreHealth.clear();
      return;
    }
    const cores = (state.teams.get(Vars.player.team)?.cores ?? []) as unknown as CoreHealthLike[];
    if (cores.length !== this.lastCoreHealth.size) this.lastCoreHealth.clear();
    for (const core of cores) {
      const prev = this.lastCoreHealth.get(core);
      if (prev !== undefined && core.health < prev - 1e-4
        && core.health < core.maxHealth * 0.999) {
        this.coreAttackTime = 240;
      }
      this.lastCoreHealth.set(core, core.health);
    }
  }

  /** Java HudFragment.canSkipWave (singleplayer: no net checks). */
  private canSkipWave(): boolean {
    return state.rules.waves && state.rules.waveSending && state.enemies === 0 && !waves.isSpawning();
  }

  /** Java HudFragment.setHudText. */
  setHudText(text: string): void {
    this.showHudText = true;
    this.hudText = text;
  }

  /** Java HudFragment.toggleHudText. */
  toggleHudText(shown: boolean): void {
    this.showHudText = shown;
  }

  /**
   * HudFragment.makeStatusTable — the wave pane (Tex.wavepane).
   * Layout 1:1: ONE row [stack(120x80 hexagon + SideBars + player icon,
   * padRight 4), labelWrap(status text, growX, pad 8)].
   */
  private makeStatusTable(): Table {
    const table = new Table(Styles.wavepane);

    const wavef = new IntFormat('wave');
    const wavefc = new IntFormat('wave.cap');
    const enemyf = new IntFormat('wave.enemy');
    const enemiesf = new IntFormat('wave.enemies');
    const enemycf = new IntFormat('wave.enemycore');
    const enemycsf = new IntFormat('wave.enemycores');
    const waitingf = new IntFormat('wave.waiting', (i) => {
      const m = Math.trunc(i / 60);
      const s = Math.trunc(i % 60);
      const build = (out: string[]): void => {
        if (m > 0) {
          out.push(String(m), ':');
          if (s < 10) out.push('0');
        }
        out.push(String(s));
      };
      const parts: string[] = [];
      build(parts);
      return parts.join('');
    });

    table.touchable = 'enabled';
    table.name = 'waves';
    table.marginTop(0).marginBottom(4).marginLeft(4);

    // the hexagon backing element (Java anonymous Element #1)
    const hex = new (class extends Element {
      draw(_batch: SpriteBatch): void {
        Draw.color(Pal.darkerGray.r, Pal.darkerGray.g, Pal.darkerGray.b, this.parentAlpha);
        Fill.poly(this.x + this.width / 2, this.y + this.height / 2, 6, this.height / Math.sqrt(3));
        Draw.color(1, 1, 1, 1);
        // Drawf.shadow (soft circle-shadow region)
        Draw.color(0, 0, 0, 0.4 * this.parentAlpha);
        const shadowRegion = Core.atlas?.opt('circle-shadow') ?? null;
        if (shadowRegion != null) {
          const rad = this.height * 1.13;
          Draw.rect(shadowRegion, this.x + this.width / 2, this.y + this.height / 2, rad, rad);
        }
        Draw.color();
      }
    })();

    // health/shield/ammo SideBars + player icon (Java anonymous Table #2)
    const bars = new Table((t) => {
      const bw = 40;
      const pad = -20;
      t.margin(0);

      const playerDead = (): boolean => playerUnit() == null || playerUnit()!.dead;
      const healthf = (): number => {
        const unit = playerUnit();
        if (unit == null || unit.dead) return 0;
        return unit.maxHealth <= 0 ? 0 : unit.health / unit.maxHealth;
      };

      // left (flip) health bar
      const leftBar = new SideBar(healthf, () => true, true, () => true, Pal.health.cpy());

      // shield bar — visible only for shielded units (ForceField/ShieldArc);
      // Java sets drawBack = !hasPayloads (true without payload units)
      let shieldFrac = 0;
      const shieldBar = new SideBar(() => (playerDead() ? 0 : shieldFrac), () => true, true, () => true, Pal.accent.cpy());
      shieldBar.setVisible(() => {
        const unit = playerUnit();
        if (unit == null || unit.dead) return false;
        const ab = unit.type.abilities.find((a): a is ForceFieldAbility | ShieldArcAbility =>
          a instanceof ForceFieldAbility || a instanceof ShieldArcAbility);
        if (ab instanceof ForceFieldAbility) {
          shieldFrac = unit.shield / ab.max;
          return ab.max > 0;
        }
        if (ab instanceof ShieldArcAbility) {
          shieldFrac = (ab as unknown as { data: number }).data / (ab as unknown as { max: number }).max;
          return (ab as unknown as { max: number }).max > 0;
        }
        return false;
      });

      const sideStack = new Stack(leftBar, shieldBar);
      t.add(sideStack).width(bw).growY().padRight(pad);

      const icon = new PlayerIconImage();
      const iconCell = t.add(icon);
      iconCell.grow().maxWidth(54);

      // right bar: health (no payload/ammo units in this port's player chain)
      const rightBar = new SideBar(healthf, () => true, false, () => true, Pal.health.cpy());
      t.add(rightBar).width(bw).growY().padLeft(pad);

      t.getChildren()[1].toFront();
    });

    table.stack(hex, bars).size(120, 80).padRight(4);

    // the status text — ONE label, exact Java builder.
    // Java: table.labelWrap(prov).growX().pad(8f) — NO style call (HudFragment
    // .java L1065-1154) → arc scene-default LabelStyle = Styles.defaultLabel
    // (Fonts.def, the 2px-shadow font). Applying outlineLabel here is NOT 1:1
    // and renders the 2px centered border stroke as a doubled/ghosted copy
    // (same class of bug as the CoreItemsDisplay amounts, see rebuild()).
    const lcell: { cell: Cell<Element> | null } = { cell: null };
    let couldSkip = true;
    lcell.cell = labelWrapProv(table, () => {
      // update padding depending on whether the skip button is usable
      // (Java HudFragment.java L1067-1077: padRight(8) vs padRight(-42)).
      // NOTE: arc's Label(Prov) evaluates the provider ONCE during
      // construction with exceptions swallowed (Label.java L44-52) — the
      // lcell dereference NPEs on that first call and is ignored, so Java
      // only applies the pad from the first update tick. The null guard is
      // the port's equivalent of that swallowed first evaluation.
      const can = this.canSkipWave();
      if (lcell.cell != null && can !== couldSkip) {
        if (this.canSkipWave()) {
          lcell.cell.padRight(8);
        } else {
          lcell.cell.padRight(-42);
        }
        table.invalidateHierarchy();
        couldSkip = can;
      }

      const builder: string[] = [];

      // mission overrides everything (rules.mission)
      if (state.rules.mission != null && state.rules.mission.length > 0) {
        builder.push(state.rules.mission);
        return builder.join('');
      }

      // objectives (MapObjectives — Java HudFragment.java L1081-1096): all
      // qualified, non-hidden objectives' text() lines joined with
      // "\n[white]" (UI.formatIcons per line); when the joined builder is
      // non-empty it OVERRIDES the standard status text.
      const objectives = objectivesRuntime.sync(state.rules);
      if (objectives.any()) {
        let first = true;
        for (const obj of objectives.all) {
          if (!obj.qualified() || obj.hidden) continue;

          const text = obj.text();
          if (text != null && text.length > 0) {
            if (!first) builder.push('\n[white]');
            builder.push(formatIcons(text));
            first = false;
          }
        }
        // Java TODO: "display standard status when empty objective?"
        if (builder.length > 0) {
          return builder.join('');
        }
      }

      // Java HudFragment.java L1108-1110 — when unit factories are still on
      // their activation delay (erekir campaign rules), a countdown line
      // "[lightgray]Unit Factories Activating: [accent]{time}[white]\n" is
      // prepended to the standard status text.
      if (!Vars.player.team.activateUnitFactories()) {
        builder.push('[lightgray]');
        builder.push(bundleFormat('rules.unitfactoryactivation.objective',
          ['[accent]' + UI.formatTime(Math.max(state.rules.unitActivationDelay(Vars.player.team) - state.tick, 0))]));
        builder.push('[white]\n');
      }

      if (!state.rules.waves && state.rules.attackMode) {
        const sum = Math.max(state.teams.present.reduce(
          (acc, t) => acc + (t.team !== Vars.player.team ? t.cores.length : 0), 0), 1);
        builder.push(sum > 1 ? enemycsf.get(sum) : enemycf.get(sum));
        return builder.join('');
      }

      // do not show status after game over (campaign)
      if (state.afterGameOver && state.isCampaign) {
        return builder.join('');
      }

      if (!state.rules.waves && state.isCampaign) {
        builder.push('[lightgray]');
        builder.push(bundleGet('sector.curcapture'));
      }

      if (!state.rules.waves) {
        return builder.join('');
      }

      if (state.rules.winWave > 1 && state.rules.winWave >= state.wave) {
        builder.push(wavefc.get2(state.wave, state.rules.winWave));
      } else {
        builder.push(wavef.get(state.wave));
      }
      builder.push('\n');

      if (state.enemies > 0) {
        builder.push(state.enemies === 1 ? enemyf.get(state.enemies) : enemiesf.get(state.enemies));
        builder.push('\n');
      }

      if (state.rules.waveTimer) {
        builder.push(state.isWaitingWave()
          ? bundleGet('wave.waveInProgress')
          : waitingf.get(Math.trunc(state.wavetime / 60)));
      } else if (state.enemies === 0) {
        builder.push(bundleGet('waiting'));
      }

      return builder.join('');
    }).growX().pad(8);

    return table;
  }

  /** Java HudFragment.addInfoTable — payload contents + status effect icons. */
  private addInfoTable(table: Table): void {
    table.name = 'infotable';
    table.left();

    // payload contents (Payloadc) — payload units are not implemented in this
    // port yet; the cell + visibility contract is kept for the future port
    table.add().growX().colspan(2);
    table.row();

    // status effect icons (rebuilt when the player's applied set changes)
    const statuses = new Set<string>();
    table.table().update((t) => {
      t.left();
      const unit = playerUnit();
      // statusBits() equivalent: the unit's current effects (icon found only)
      const keys = new Set<string>();
      if (unit != null && !unit.dead) {
        for (const entry of (unit as unknown as { statuses?: { effect: StatusEffect }[] }).statuses ?? []) {
          if (contentUiIconRegion('status', entry.effect.name) != null) keys.add(entry.effect.name);
        }
      }
      if (keys.size !== statuses.size || [...keys].some((k) => !statuses.has(k))) {
        t.clearChildren();
        for (const effect of content.byType(ContentType.status) as StatusEffect[]) {
          if (!keys.has(effect.name)) continue;
          const region = contentUiIconRegion('status', effect.name);
          if (region == null) continue;
          const cell = t.add(new Image(region, 'fit'));
          cell.size(iconMed);
          cell.get().tooltipText = effect.localizedName;
        }
        statuses.clear();
        for (const k of keys) statuses.add(k);
      }
    }).left();
  }

  /** HudFragment.showToast — slide-in toast at the top. The 3.5s toast
   *  QUEUE (Java scheduleToast L728-738 + lastToast L54 + hasToast L740-742)
   *  lives in dialogs-messages.ts — every caller reaches this popup through
   *  its queued wrappers, so this builds the popup immediately. */
  showToast(text: string): void {
    this.showToastIcon(Icon.ok ?? null, text);
  }

  /** W12-R10 D4: Java notify uses Icon.info at 32 (LExecutor L1937 +
   * HudFragment L765-766); the 1-arg showToast keeps Icon.ok (L261-266). */
  showToastIcon(icon: Drawable | null, text: string, size = 40): void {
    if (state.isMenu) return;
    getSound('uiNotify').play();

    const table = new Table(Styles.button);
    table.update(() => {
      if (state.isMenu || !this.shown) table.remove();
    });
    table.margin(12);
    if (icon != null) table.add(new Image(icon)).pad(3).size(size);
    const cell = table.add(formatIcons(text)).wrap().width(280);
    (cell.get() as Label).setAlignment(Align.center, Align.center);
    table.pack();

    // create container table which will align and move (Java L768-769:
    // Core.scene.table() = full-parent Table, content top-aligned).
    const container = new Table();
    container.setFillParent(true);
    container.top();
    container.touchable = 'disabled';

    // Java L770-777: setTranslation(0, prefHeight) hides the toast above
    // the top edge, then the action timeline slides it DOWN into view over
    // 1s (Interp.fade = smoother), holds 2.5s, slides it back UP over 1s
    // and removes it — translate, NOT the port's old alpha fade (W12-R9b
    // C9). The port's scene is y-DOWN, so "up, off-screen" = −y.
    const prefH = table.getPrefHeight();
    let age = 0;
    container.setTranslation(0, -prefH);
    container.update(() => {
      age += Time.delta / 60;
      if (age < 1) {
        container.setTranslation(0, -prefH * (1 - toastFade(age)));
      } else if (age < 3.5) {
        container.setTranslation(0, 0);
      } else if (age < 4.5) {
        container.setTranslation(0, -prefH * toastFade(age - 3.5));
      } else {
        container.remove();
      }
    });
    container.add(table);
    Core.scene?.add(container);
  }
}

// ---------------------------------------------------------------------------
// PlacementFragment (bottom-right build bar — desktop)
// ---------------------------------------------------------------------------

/**
 * Java mindustry.ui.Displayable — the world things the info box can show
 * (PlacementFragment.hovered()). Buildings/units/tiles implement display()
 * in Java; here the views are PlacementFragment methods below.
 */
type HoverDisplay =
  | { kind: 'building'; build: Building }
  | { kind: 'unit'; unit: Unit }
  | { kind: 'tile'; tile: Tile };

/** Java Pal.powerBar ("ec7b4c") / Pal.items ("2ea756") — Bar colors for the
 * hovered-building view (styles.ts is owned by another task). */
const PalPowerBar = new Color().setHex('#ec7b4c');
/** Java Pal.ammo (Pal.java L64, ff8947) — W13-R1 H3. */
const PalAmmo = new Color().setHex('#ff8947');
const PalItems = new Color().setHex('#2ea756');
/** Java Pal.power (Pal.java L92, fbad67) — UnitFactory/Reconstructor "units" bar. */
const PalPower = new Color().setHex('#fbad67');
// W17-A11 (R9-10): Java Pal.lightOrange (Pal.java L54, f68021) — heat bars
// (NuclearReactor/HeatProducer/HeatConductor/HeatCrafter/AttributeCrafter
// efficiency) — Pal.java L54.
const PalLightOrange = new Color().setHex('#f68021');
// W19-A4 (item 10): Java Pal.sap (Pal.java L16, 665c9f) — VariableReactor
// "instability" bar (flux-reactor).
const PalSap = new Color().setHex('#665c9f');

/** Java Units.getCap (Units.java L119-125) — unit cap for the team, MAX for the
 * wave team (non-pvp or campaign) / disabled caps. */
function unitsGetCap(team: { data(): { unitCap: number }; ignoreUnitCap?: boolean }): number {
  // Java L121: (team == waveTeam && !pvp) || (isCampaign() && team ==
  // waveTeam) || disableUnitCap || team.ignoreUnitCap → MAX (the campaign
  // clause is W18-A4 — the wave team ignores the cap in campaign too).
  if ((team === state.rules.waveTeam && !state.rules.pvp)
    || (state.isCampaign && team === state.rules.waveTeam)
    || state.rules.disableUnitCap || team.ignoreUnitCap) {
    return Number.MAX_SAFE_INTEGER;
  }
  return Math.max(0, state.rules.unitCapVariable ? state.rules.unitCap + team.data().unitCap : state.rules.unitCap);
}

/** Java Units.getStringCap (Units.java L131-134): cap as string, ∞ at MAX. */
function unitsStringCap(team: { data(): { unitCap: number }; ignoreUnitCap?: boolean }): string {
  const cap = unitsGetCap(team);
  return cap >= Number.MAX_SAFE_INTEGER - 1 ? '∞' : String(cap);
}

class PlacementFragment {
  currentCategory: Category = Category.distribution;

  private readonly selectedBlocks = new Map<Category, Block | null>();
  private blockTable = new Table();
  private toggler: Table | null = null;
  private topTable = new Table();
  private readonly categoryEmpty: boolean[] = new Array(CategoryAll.length).fill(false);
  private menuHoverBlock: Block | null = null;
  /** Java PlacementFragment.hover — the world Displayable under the cursor. */
  private hover: HoverDisplay | null = null;
  /** Java lastDisplayState / wasHovered / lastTeam — info-box refresh triggers. */
  private lastDisplayState: unknown = null;
  private wasHovered = false;
  private lastTeam: unknown = null;
  /** Rules-stamp: last (rules, sector, planet, editor) the menu was built for. */
  private stampRules: unknown = null;
  private stampSector: string | null = null;
  private stampPlanet = '';
  private stampEditor = false;
  /** W27-C4 / MDTX patch 0058: itemSelection slider stamps — the port's
   * upstream `itemSelectionWidth/Height.changed()` rebuild trigger. */
  private stampItemSelW = 4;
  private stampItemSelH = 4;
  /** W27-C4: mdtx-gated itemSelection reads (upstream VarsX.
   * gameUI.itemSelectionWidth/Height; vanilla sessions always get the vanilla
   * constants — the dialogs-schematics.ts gate convention, same as W27-C3's
   * invertMapClick gate). */
  private get itemSelWidth(): number {
    return mdtxEnabled ? itemSelectionWidthPref.get() : 4;
  }
  private get itemSelHeight(): number {
    return mdtxEnabled ? itemSelectionHeightPref.get() : 4;
  }
  /** Java PlacementFragment L57-59 — the number-key block-select combo state
   * ("<category>,<index>" / "<category>,<tens>,<ones>"). */
  private blockSelectEnd = false;
  private blockSelectSeq = 0;
  private blockSelectSeqMillis = 0;
  /** Java PlacementFragment L46 scrollPositions — per-category pane memory. */
  private readonly scrollPositions = new Map<Category, number>();
  /** Java PlacementFragment L60-75 blockSelect — Binding.blockSelect01..10
   * (KeyCode num1..num0) then blockSelectLeft/Right/Up/Down (arrow keys). */
  private static readonly BlockSelectCodes: KeyCode[] = [
    KeyCode.num1, KeyCode.num2, KeyCode.num3, KeyCode.num4, KeyCode.num5,
    KeyCode.num6, KeyCode.num7, KeyCode.num8, KeyCode.num9, KeyCode.num0,
    KeyCode.left, KeyCode.right, KeyCode.up, KeyCode.down,
  ];

  constructor() {
    // Java PlacementFragment ctor L78-96: world load resets category/selection
    // and rebuilds the menu (campaign gating re-evaluated); research unlocks
    // rebuild it too (newly researched blocks appear immediately).
    Events.on(WorldLoadEvent, () => {
      // Java defers via Core.app.post so state.rules is final on rebuild.
      Core.app?.post(() => {
        this.currentCategory = Category.distribution;
        control.pickBlock(null);
        this.rebuild();
      });
    });
    Events.on(UnlockEvent, (event) => {
      if (event.content instanceof Block) {
        this.rebuild();
      }
    });
    // PORT-ONLY (W10-A3): the staged world loader (worldLoad.run, one frame per
    // stage) fires WorldLoadEvent in the 'contentcreate' stage BEFORE the
    // 'Starting game' stage assigns state.rules (logic.beginRun) — so the posted
    // rebuild above runs with the stale menu rules (sector=null → campaign
    // gating off → every block listed) and nothing rebuilds afterwards. Java
    // never hits this: Control.playMap (L400-410) runs rules assignment +
    // logic.play inside one synchronous loadAnd body. PlayEvent fires from
    // logic.play AFTER state.rules is final — re-evaluate the menu there.
    Events.on(PlayEvent, () => {
      Core.app?.post(() => this.rebuild());
    });
  }

  build(parent: Group): void {
    // the fragment reflects the CURRENT rules; the update guard below only
    // needs to catch changes AFTER this build (stamps initialized here).
    this.stampRules = state.rules;
    this.stampSector = state.rules.sector;
    this.stampPlanet = state.rules.planet;
    this.stampEditor = state.rules.editor;
    // W27-C4 / MDTX patch 0058: the itemSelection slider stamps (upstream
    // reads rowWidth/maxRow once per build — the update lambda's
    // `itemSelectionWidth/Height.changed()` rebuilds on a live slider move).
    this.stampItemSelW = this.itemSelWidth;
    this.stampItemSelH = this.itemSelHeight;
    // MDTX patch 0058 (PlacementFragment.build L283-284):
    //   int maxRow = mindustryX.VarsX.itemSelectionHeight.get();
    // — consumed below as the block pane height `maxRow * 46f + 10f`
    // (vanilla: `.height(194f)` = 4*46+10; gameUI.itemSelectionHeight 4..12,
    // default 4 = the vanilla pane).
    const maxRow = this.itemSelHeight;

    fillTable(parent, (full) => {
      this.toggler = full;
      full.bottom().right().setVisible(() => hudfrag.shown);

      // PORT-ONLY (W10-A3) safety net for the staged world loader (see the
      // PlayEvent note in the ctor): if the rules the menu gates on (campaign
      // sector / planet / editor) changed since this fragment was built and no
      // event rebuild caught it (e.g. in-place rules mutations), rebuild next
      // frame. Cheap reference/field compares; no-op in the steady state.
      // W27-C4 / MDTX patch 0058 (PlacementFragment update lambda L115-121):
      //   if(VarsX.allUnlocked.changed("placement")
      //       || VarsX.itemSelectionWidth.changed()
      //       || VarsX.itemSelectionHeight.changed()) rebuild();
      // — the itemSelection stamp check below is the port's changed() (the
      // full rebuild re-reads maxRow for the pane height + rowWidth grid).
      full.update(() => {
        if (
          this.stampRules !== state.rules ||
          this.stampSector !== state.rules.sector ||
          this.stampPlanet !== state.rules.planet ||
          this.stampEditor !== state.rules.editor
        ) {
          this.stampRules = state.rules;
          this.stampSector = state.rules.sector;
          this.stampPlanet = state.rules.planet;
          this.stampEditor = state.rules.editor;
          Core.app?.post(() => this.rebuild());
          return;
        }
        const selW = this.itemSelWidth;
        const selH = this.itemSelHeight;
        if (this.stampItemSelW !== selW || this.stampItemSelH !== selH) {
          this.stampItemSelW = selW;
          this.stampItemSelH = selH;
          Core.app?.post(() => this.rebuild());
        }
      });

      full.table((frame) => {
        // top table with hover info (visible only while relevant — Java
        // hasInfoBox; the old port rendered an empty buttonEdge2 box always).
        // Java PlacementFragment.java L341-345: the content table is a NEW
        // inner table whose update lambda REFILLS ITSELF (the lambda param
        // `topTable` SHADOWS the field) — the inner table is never removed,
        // so the per-frame refresh loop survives its own clear().
        const topCell = frame.table(Styles.buttonEdge2, (top) => {
          this.topTable = top;
          top.add(new Table()).growX().update((inner) => {
            if (inner instanceof Table) this.rebuildTopTable(inner);
          });
        }).colspan(3).fillX();
        topCell.visible(() => this.hasInfoBox());
        topCell.touchable('enabled');
        frame.row();

        frame.add(new Image(Styles.whiteui)).color(Pal.gray).colspan(3).height(4).growX();
        frame.row();

        const blockCatTable = new Table();

        // blocks pane (left) + input table
        const blocksCell = blockCatTable.table(Styles.pane2, (blocksSelect) => {
          blocksSelect.margin(4).marginTop(0);
          this.blockPane = new ScrollPane((() => {
            this.blockTable = new Table();
            return this.blockTable;
          })(), Styles.smallPane);
          // W17-A2 audit: Java never calls setFadeScrollBars(false) here — removed
          // (port-addition left a stray always-on scrollbar = the "torn strip").
          // W17-A13 (R9-8 root cause): Java PlacementFragment.java L679-686 —
          // the pane's per-frame update RELEASES the scene scroll focus once
          // the cursor is no longer over it (`if(pane.hasScroll()){ Element
          // result = Core.scene.getHoverElement(); if(result == null ||
          // !result.isDescendantOf(pane)) Core.scene.setScrollFocus(null); }`).
          // Without this, merely moving the mouse across the build menu
          // (ScrollPane enter → requestScroll, ScrollPane.java L81-83) left
          // scrollFocus set forever → scene.hasScroll() stayed true → the
          // DesktopInput L478 wheel-zoom gate (`!Core.scene.hasScroll()`)
          // blocked zoom permanently (intermittent "zoom randomly stops").
          this.blockPane.update(() => {
            const pane = this.blockPane;
            if (pane == null) return;
            if (pane.hasScroll()) {
              const scene = Core.scene;
              if (scene == null) return;
              const result = scene.getHoverElement();
              if (result == null || !result.isDescendantOf(pane)) {
                scene.setScrollFocus(null);
              }
            }
          });
          blocksSelect.add(this.blockPane).height(maxRow * 46 + 10).grow();
          blocksSelect.row();
          const inputCell = blocksSelect.table((t) => {
            t.add(new Image(Styles.whiteui)).color(Pal.gray).height(4).colspan(4).growX();
            t.row();
            this.buildPlacementUI(t);
          }).growX();
          inputCell.get().name = 'inputTable';
        }).fillY().bottom();
        blocksCell.get().touchable = 'enabled';

        // categories (right, 2-column grid)
        const catsCell = blockCatTable.table((categories) => {
          categories.bottom();
          const spacerImage = new Image(Styles.black6);
          // Java PlacementFragment.java L698-701: threshold/height use Scl.scl(3f)
          const scl3 = Scl.sclx(3);
          spacerImage.draw = (batch: SpriteBatch): void => {
            if (spacerImage.height <= scl3) return;
            Styles.black6.draw(batch, spacerImage.x, spacerImage.y, spacerImage.width, spacerImage.height - scl3);
          };
          categories.add(spacerImage).colspan(2).growX().growY().padTop(-3);
          categories.row();
          categories.defaults().size(50);

          const group = new ButtonGroup<ImageButton>();

          for (const cat of CategoryAll) {
            this.categoryEmpty[cat] = this.getUnlockedByCategory(cat).length === 0;
          }

          let needsAssign = this.categoryEmpty[this.currentCategory];
          let f = 0;
          // W27-C4R / MDTX patch 0058 (PlacementFragment L811-818): with more
          // than 5 rows the category grid gains a search button —
          //   if(maxRow > 5){
          //     categories.button(Icon.zoom, Styles.clearTogglei, () -> {
          //       ContentSelectDialog.once(content.blocks().select(block
          //       -> block.replaceable), control.input.block, block -> {
          //         control.input.block = block;
          //         currentCategory = block.category;
          //         rebuildCategory.run();
          //       });
          //     }).group(group);
          //     categories.image(Styles.black6);
          //     categories.row();
          //   }
          // — the port reuses its ContentSelectDialog port (contentSelectOnce,
          // mods/mdtx/unitfactory.ts), imported DYNAMICALLY inside the click:
          // unitfactory.ts already imports this file (contentUiIconRegion), so
          // a static edge would close a hud↔unitfactory cycle (launcher.ts's
          // mdtx activate() uses the same dynamic-import pattern; and the
          // module is warm — the zoom button only exists in mdtx mode, where
          // index.ts has already loaded it). Vanilla maxRow=4 → no button.
          if (maxRow > 5) {
            const zoomBtn = new ImageButton(Icon.zoom, Styles.clearTogglei);
            zoomBtn.clicked(() => {
              void import('@/game/mods/mdtx/unitfactory').then(({ contentSelectOnce }) => {
                contentSelectOnce(
                  (content.byType(ContentType.block) as Block[]).filter((b) => b.replaceable),
                  control.selectedBlock(),
                  (block: Block) => {
                    // Java: control.input.block = block (the port's pickBlock
                    // setter) + category switch + grid rebuild.
                    control.pickBlock(block);
                    this.currentCategory = block.category;
                    this.rebuildCategory();
                  },
                );
              }).catch((e: unknown) => {
                Log.err('mdtx', `ContentSelectDialog failed to load: ${e instanceof Error ? e.message : e}`);
              });
            });
            categories.add(zoomBtn);
            group.add(zoomBtn);
            categories.add(new Image(Styles.black6));
            categories.row();
          }
          // Java getCategories(): empty categories sort to the END of the grid
          for (const cat of [...CategoryAll].sort((a, b) => Number(this.categoryEmpty[a]) - Number(this.categoryEmpty[b]))) {
            if (f++ % 2 === 0) categories.row();

            if (this.categoryEmpty[cat]) {
              categories.add(new Image(Styles.black6));
              continue;
            }

            if (needsAssign) {
              this.currentCategory = cat;
              needsAssign = false;
            }

            const icon = Icon.icons.get(Category[cat]) ?? Icon.admin ?? null;
            const btn = new ImageButton(icon, Styles.clearTogglei);
            btn.clicked(() => {
              this.currentCategory = cat;
              // Java: switching category while a block is selected re-selects
              // this category's remembered (or first unlocked) block
              if (control.selectedBlock() != null) {
                control.pickBlock(this.getSelectedBlock(cat));
              }
              this.rebuildCategory();
            });
            btn.update(() => btn.setChecked(this.currentCategory === cat));
            btn.name = `category-${Category[cat]}`;
            categories.add(btn);
            group.add(btn);
          }
        }).fillY().bottom();
        catsCell.get().touchable = 'enabled';

        // W17-A7 (R9-17): Java PlacementFragment.java L442-460 + L741 — the
        // block-category table and the command table (input/commandmode.ts,
        // the L443-673 fragment) swap inside a mainStack whenever command
        // mode toggles; L452-455's hack forces the command table to the
        // block menu's pixel width.
        const commandTable = buildCommandTable();
        const mainStack = new Stack();
        let wasCommandMode = false;
        mainStack.update(() => {
          const cm = inputControl.input.commandMode;
          if (cm !== wasCommandMode) {
            mainStack.clearChildren();
            mainStack.addChild(cm ? commandTable : blockCatTable);
            if (cm) applyCommandTableWidthHack(commandTable, blockCatTable);
            wasCommandMode = cm;
          }
        });
        frame.add(mainStack).colspan(3).fill();
        frame.row();
        mainStack.add(blockCatTable); // Java L741 — the initial stack child

        this.rebuildCategory();

        // Java PlacementFragment.java L744-748 — the per-frame grid update
        // (middle-click eyedropper, number-key block-select combo, comma/
        // period category cycling, F1 block info). A true return re-renders
        // the current category's block grid (Java rebuildCategory.run()).
        frame.update(() => {
          if (!inputControl.input.commandMode && this.gridUpdate()) {
            this.rebuildCategory();
          }
        });
      });
    });
  }

  /**
   * Java PlacementFragment.updatePick (L132-175) — the middle-click
   * eyedropper. Picks the block (and its config, when block.copyConfig) of
   * the building under the cursor — a construction site yields the block
   * being built — else the block of the player's own place PLAN under the
   * cursor (with its config). Selecting switches the build bar to the
   * picked block's category and remembers its config as the ghost config
   * (Block.lastConfig → nextConfig).
   *
   * Not ported: the fog check (no fog), the editor floor/overlay pick branch
   * (L153-158) and Block.getConfig/onPicked (L160-162 — only environment
   * overlays override them; not placeable), and player.isBuilder() (no
   * non-builder player units in this port).
   */
  private updatePick(): boolean {
    const input = Core.input;
    if (input == null) return false;
    // Java L134: keyTap(pick) && player.isBuilder() && !scene.hasDialog()
    if (!input.keyTap(KeyCode.mouseMiddle) || (Core.scene != null && Core.scene.hasDialog())) return false;

    const m = mouseWorld();
    const tile = world.tileWorld(m.x, m.y);
    if (tile == null) return false;

    let build = tile.build;

    // Java L142: a construction site picks as the block it is BUILDING
    let tryBlock: Block | null = build == null ? null
      : build instanceof ConstructBuild ? build.current : build.block;
    // Java L143: copyConfig blocks carry their config into the new selection
    let tryConfig: unknown = build == null || build.block == null || !build.block.copyConfig
      ? null : build.config();

    // Java L145-151: a pending place plan under the cursor picks as its block
    for (const req of inputControl.input.plans) {
      if (!req.breaking && req.block != null && req.block.bounds(req.x, req.y, PlacementFragment.pickRect).contains(m.x, m.y)) {
        tryBlock = req.block;
        tryConfig = req.config;
        break;
      }
    }

    // Java L164-172
    if (tryBlock != null && ((tryBlock.isVisible() && this.unlocked(tryBlock)) || state.rules.editor)) {
      control.pickBlock(tryBlock);
      tryBlock.lastConfig = tryConfig;
      if (tryBlock.isVisible()) {
        this.currentCategory = tryBlock.category;
      }
      return true;
    }
    return false;
  }

  private static readonly pickRect = new Rect();

  /**
   * Java PlacementFragment.gridUpdate (L177-275) — the block-menu keyboard
   * flow, polled every frame from the fragment's update (L744-748):
   *   - updatePick (middle-click eyedropper) first,
   *   - chat/console/keyboard focus aborts (no console fragment in this port),
   *   - num1..num0: 1st press selects the category (if it has unlocked
   *     blocks), 2nd press the 1-based block index, 3rd press the
   *     "<category>,<tens>,<ones>" index — "X,1,0" == "X,0" (Java L211-235,
   *     400ms combo window),
   *   - arrows: directional selection within the category grid (Java L188-210),
   *   - comma/period: previous/next non-empty category (Java L240-258),
   *   - F1: block info dialog of the hovered/selected block (Java L260-272).
   * Returns true when the block grid must be rebuilt.
   */
  private gridUpdate(): boolean {
    const input = Core.input;
    if (input == null) return false;

    // Java L178: remember the pane scroll for the current category
    if (this.blockPane != null) {
      this.scrollPositions.set(this.currentCategory, this.blockPane.getScrollY());
    }

    if (this.updatePick()) return true;

    if (chatfrag.shown() || (Core.scene != null && Core.scene.hasKeyboard())) return false;

    for (let i = 0; i < PlacementFragment.BlockSelectCodes.length; i++) {
      if (!input.keyTap(PlacementFragment.BlockSelectCodes[i])) continue;

      if (i > 9) { // select block directionally (Java L188-210)
        const blocks = this.getUnlockedByCategory(this.currentCategory);
        const currentBlock = this.getSelectedBlock(this.currentCategory);
        for (let j = 0; j < blocks.length; j++) {
          if (blocks[j] === currentBlock) {
            switch (i) {
              // left
              case 10: j = (j - 1 + blocks.length) % blocks.length; break;
              // right
              case 11: j = (j + 1) % blocks.length; break;
              // up
              case 12: {
                j = j > 3 ? j - 4 : blocks.length - (blocks.length % 4) + j;
                j -= j < blocks.length ? 0 : 4;
                break;
              }
              // down
              case 13: j = j < blocks.length - 4 ? j + 4 : j % 4; break;
            }
            control.pickBlock(blocks[j]);
            this.selectedBlocks.set(this.currentCategory, blocks[j]);
            break;
          }
        }
      } else if (this.blockSelectEnd || Time.timeSinceMillis(this.blockSelectSeqMillis) > 400) { // 1st number of combo, select category (Java L211-221)
        // select only visible categories
        if (this.getUnlockedByCategory(CategoryAll[i]).length > 0) {
          this.currentCategory = CategoryAll[i];
          if (control.selectedBlock() != null) {
            control.pickBlock(this.getSelectedBlock(this.currentCategory));
          }
          this.blockSelectEnd = false;
          this.blockSelectSeq = 0;
          this.blockSelectSeqMillis = Time.millis();
        }
      } else { // select block (Java L222-235)
        let idx = i;
        if (this.blockSelectSeq === 0) { // 2nd number of combo
          this.blockSelectSeq = i + 1;
        } else { // 3rd number of combo
          // entering "X,1,0" selects the same block as "X,0"
          idx += (this.blockSelectSeq - (i !== 9 ? 0 : 1)) * 10;
          this.blockSelectEnd = true;
        }
        const blocks = this.getByCategory(this.currentCategory);
        if (idx >= blocks.length || !this.unlocked(blocks[idx])) return true;
        const picked = idx < blocks.length ? blocks[idx] : null;
        control.pickBlock(picked);
        this.selectedBlocks.set(this.currentCategory, picked);
        this.blockSelectSeqMillis = Time.millis();
      }
      return true;
    }

    // Java L240-248 — categoryPrev (comma): previous non-empty category
    if (input.keyTap(KeyCode.comma)) {
      let i = 0;
      do {
        this.currentCategory = CategoryAll[Mathf.mod(this.currentCategory - 1 + CategoryAll.length, CategoryAll.length)];
        i++;
      } while (this.categoryEmpty[this.currentCategory] && i < this.categoryEmpty.length);
      control.pickBlock(this.getSelectedBlock(this.currentCategory));
      return true;
    }

    // Java L250-258 — categoryNext (period): next non-empty category
    if (input.keyTap(KeyCode.period)) {
      let i = 0;
      do {
        this.currentCategory = CategoryAll[Mathf.mod(this.currentCategory + 1, CategoryAll.length)];
        i++;
      } while (this.categoryEmpty[this.currentCategory] && i < this.categoryEmpty.length);
      control.pickBlock(this.getSelectedBlock(this.currentCategory));
      return true;
    }

    // Java L260-272 — blockInfo (F1): show the content info dialog of the
    // hovered unit type, else the menu-hovered/selected/hovered block.
    if (input.keyTap(KeyCode.f1)) {
      const freshHover = this.hovered();
      const hoveredUnit = freshHover != null && freshHover.kind === 'unit' ? freshHover.unit : null;
      if (hoveredUnit != null && contentUnlockedNow(hoveredUnit.type)) {
        showContentInfo(hoveredUnit.type);
      } else {
        const m = mouseWorld();
        const build = world.buildWorld(m.x, m.y);
        const hovering: Block | null = build == null ? null
          : build instanceof ConstructBuild ? build.current : build.block;
        const displayBlock = this.menuHoverBlock != null ? this.menuHoverBlock
          : control.selectedBlock() != null ? control.selectedBlock() : hovering;
        if (displayBlock != null && contentUnlockedNow(displayBlock)) {
          showContentInfo(displayBlock);
          Events.fire(new BlockInfoEvent());
        }
      }
    }

    return false;
  }

  private blockPane: ScrollPane | null = null;

  /** Java getByCategory (L767-769): category + isVisible + environmentBuildable. */
  private getByCategory(cat: Category): Block[] {
    const all = content.byType(ContentType.block) as Block[];
    return all.filter((block) => block.category === cat && block.isVisible() && block.environmentBuildable());
  }

  /**
   * Java PlacementFragment.unlocked(block) (L779-781), via research.ts
   * placementUnlocked: unlockedNowHost() && placeablePlayer &&
   * environmentBuildable() && supportsEnv(rules.env). Outside the campaign
   * everything is unlocked (unlockedNowHost); inside it only researched /
   * always-unlocked blocks (W9-T1 research.ts).
   */
  private unlocked(block: Block): boolean {
    return placementUnlocked(block);
  }

  /**
   * Java getUnlockedByCategory (L771-773): category + isVisible() +
   * unlocked(block), sorted placeable-first
   * (`Boolean.compare(!b1.isPlaceable(), !b2.isPlaceable())` — banned /
   * env-unsupported blocks sort last, mirroring the Java stable sort).
   */
  private getUnlockedByCategory(cat: Category): Block[] {
    return this.getByCategory(cat)
      .filter((block) => this.unlocked(block))
      .sort((a, b) => Number(!a.isPlaceable()) - Number(!b.isPlaceable()));
  }

  /**
   * Java getSelectedBlock (L775-777): the category's remembered block, else the
   * first unlocked block of the FULL category list (getByCategory.find).
   */
  private getSelectedBlock(cat: Category): Block | null {
    const remembered = this.selectedBlocks.get(cat);
    if (remembered != null) return remembered;
    return this.getByCategory(cat).find((block) => this.unlocked(block)) ?? null;
  }

  /**
   * Java block.uiIcon — UnlockableContent.loadIcon (L108-117):
   *   uiIcon = atlas.find(ctype + "-" + name + "-ui", fullIcon)
   * where fullIcon is the loadIcon chain (see contentIconRegion). The official
   * v159.7 sprites.aatls ships pre-generated `block-<name>-ui` 32px sprites for
   * every buildable block (410 regions), so the -ui lookup succeeds for all
   * menu blocks; the '-full'/plain-name chain only serves internal blocks
   * (air, build1-16 ConstructBlock, legacy-*, metal-tiles-*) that never appear
   * in the build menu. Verified in-game (W8-K1): all 236 menu buttons resolve
   * a real `-ui` region; the "gray" look is the unaffordability tint, not a
   * missing icon.
   */
  private blockUiRegion(block: Block): TextureRegion | null {
    const atlas = Core.atlas;
    if (atlas == null) return null;
    return atlas.opt(`block-${block.name}-ui`) ?? contentIconRegion('block', block.name);
  }

  /**
   * DesktopInput.buildPlacementUI — schematics / database / research / planet
   * buttons (48px, clearNonei). The campaign-only buttons stay hidden outside
   * the campaign (no research/planet dialogs yet — wired to the campaign stub).
   */
  private buildPlacementUI(table: Table): void {
    // Java InputHandler.add (InputHandler.java L2243-2251): the "inputTable"
    // row at the bottom of the build bar is cleared and rebuilt by the ACTIVE
    // input handler — DesktopInput.buildPlacementUI (L545-558) on desktop,
    // MobileInput.buildPlacementUI (L192-268) on mobile: hammer (break mode),
    // diagonal swap, rotate/schematic-mode, confirm placement. The port's
    // input mode is boot-fixed (?device= param / UA detect), so the branch is
    // resolved once at fragment build.
    if (Vars.mobile) {
      buildMobilePlacementUI(table);
      return;
    }

    table.left().margin(0);
    table.defaults().size(48).left();

    const paste = new ImageButton(Icon.paste ?? null, Styles.clearNonei);
    paste.clicked(() => UI.schematics.show());
    paste.tooltipText = bundleGet('schematics');
    table.add(paste);

    const book = new ImageButton(Icon.book ?? null, Styles.clearNonei);
    book.clicked(() => UI.database.show());
    book.tooltipText = bundleGet('database');
    table.add(book);

    const tree = new ImageButton(Icon.tree ?? null, Styles.clearNonei);
    // Java DesktopInput.buildPlacementUI L553-558: ui.research.show() (W9-T2c fix
    // — was UI.campaign.show(), the planet dialog).
    tree.clicked(() => UI.research.show());
    tree.tooltipText = bundleGet('research');
    tree.setVisible(() => state.isCampaign);
    table.add(tree);

    const map = new ImageButton(Icon.map ?? null, Styles.clearNonei);
    map.clicked(() => UI.campaign.show());
    map.tooltipText = bundleGet('planetmap');
    map.setVisible(() => state.isCampaign);
    table.add(map);
  }

  /**
   * Java player.core() — the player's team's current core. PlayerComp.core()
   * → team().data().core() → cores.firstOpt() (TeamData.java), i.e. the FIRST
   * core of the player's team; null when the team has no core.
   */
  private playerCore(): CoreItemsLike | null {
    const data = state.teams.get(Vars.player.team);
    return data != null && data.cores.length > 0 ? (data.cores[0] as unknown as CoreItemsLike) : null;
  }

  /**
   * Java core.items.has(block.requirements, state.rules.buildCostMultiplier)
   * — ItemModule.java L153-158: every stack must satisfy
   * get(item) >= Math.round(amount * multiplier).
   */
  private coreHas(core: CoreItemsLike, block: Block): boolean {
    for (const stack of block.requirements) {
      const need = Math.round(stack.amount * state.rules.buildCostMultiplier);
      const amount = core.items?.items?.[stack.item.id] ?? 0;
      if (amount < need) return false;
    }
    return true;
  }

  /** Java PlacementFragment.hasInfoBox (L784-787). */
  private hasInfoBox(): boolean {
    this.hover = this.hovered();
    return control.selectedBlock() != null || this.menuHoverBlock != null || this.hover != null;
  }

  /**
   * Java PlacementFragment.hovered() (L790-816) — the world thing under the
   * cursor, shown in the info box when no block is hovered/selected:
   * a player-team unit (5f overlap radius, non-local + hoverable), else the
   * hovered tile's building, else the tile's item/liquid drop. Returns null
   * while the cursor is over any touchable UI or the info box itself.
   */
  private hovered(): HoverDisplay | null {
    const input = Core.input;
    const scene = Core.scene;
    if (input == null || scene == null) return null;

    const mx = input.mouseX ?? 0;
    const my = input.mouseY ?? 0;

    // if the mouse intersects the UI (any touchable element) or the info box
    // table itself, no hovering can occur (Java: Core.scene.hasMouse +
    // topTable.hit with touchable=false)
    if (scene.hit(mx, my, true) != null) return null;
    const local = this.topTable.stageToLocalCoordinates(new Vec2(mx, my));
    if (this.topTable.hit(local.x, local.y, false) != null) return null;

    const m = mouseWorld();

    // check for a unit — Java: Units.closestOverlap(player.team, x, y, 5f,
    // u -> !u.isLocal() && u.displayable()) (Units.java L395-410)
    const box: { unit: Unit | null } = { unit: null };
    let cdist = Infinity;
    const range = 5;
    const playerUnit = Vars.player.unit as unknown;
    Groups.unit.each(Vars.player.team, (u) => {
      if (!u.isValid() || !u.type.hoverable) return;
      if (u === playerUnit) return; // !isLocal()
      if (u.x < m.x - range || u.x > m.x + range || u.y < m.y - range || u.y > m.y + range) return;
      const d = (u.x - m.x) * (u.x - m.x) + (u.y - m.y) * (u.y - m.y);
      if (d < cdist) {
        box.unit = u;
        cdist = d;
      }
    });
    if (box.unit != null) return { kind: 'unit', unit: box.unit };

    // check the tile being hovered over
    const hoverTile = world.tileWorld(m.x, m.y);
    if (hoverTile != null && hoverTile.inMapArea()) {
      // if the tile has a building, display it (fog check not ported — no fog)
      if (hoverTile.build != null) {
        return { kind: 'building', build: hoverTile.build };
      }
      // if the tile has a drop, display the drop
      if ((hoverTile.drop() != null && hoverTile.block === Blocks.air)
        || hoverTile.wallDrop() != null || ((hoverTile.floor as FloorBlock).liquidDrop ?? null) != null) {
        return { kind: 'tile', tile: hoverTile };
      }
    }

    return null;
  }

  private rebuildCategory(): void {
    this.blockTable.clearChildren();
    this.blockTable.top().margin(5);

    let index = 0;
    // W27-C4 / MDTX patch 0058 (PlacementFragment.build L285):
    //   int rowWidth = mindustryX.VarsX.itemSelectionWidth.get();
    // (vanilla: `final int rowWidth = 4;` — gameUI.itemSelectionWidth 4..12,
    // default 4 = the vanilla grid; mdtx-gated like every core-file mdtx read).
    const rowWidth = this.itemSelWidth;

    const group = new ButtonGroup<ImageButton>();
    // Java PlacementFragment.java L291-292: group.setMinCheckCount(0) — no
    // block has to be selected. Without it the FIRST button is group-checked
    // at add() and can never be unchecked (arc ButtonGroup min-check rule),
    // leaving a permanent yellow border on the first block of every category.
    group.setMinCheckCount(0);

    const blocks = this.getUnlockedByCategory(this.currentCategory);
    for (const block of blocks) {
      // Java L295: double safety — skip anything that locked since the list
      // was built (the list is already filtered, this mirrors the Java loop).
      if (!this.unlocked(block)) continue;
      if (index++ % rowWidth === 0) this.blockTable.row();

      const region = this.blockUiRegion(block);
      const button = new ImageButton(region != null ? new TextureRegionDrawable(region) : null, Styles.selecti);
      button.clicked(() => {
        // Java L301-309: only unlocked blocks can be selected; shift/ctrl
        // held copies the block's icon glyph to the clipboard instead.
        if (!this.unlocked(block)) return;
        const input = Core.input;
        if (input != null && (input.keyDown(KeyCode.shiftLeft) || input.keyDown(KeyCode.controlLeft)) &&
          getUnicodeStr(block.name) !== '') {
          void navigator.clipboard?.writeText(getUnicodeStr(block.name));
          UI.showInfoFade(bundleGet('copied'));
        } else {
          const current = control.selectedBlock();
          control.pickBlock(current === block ? null : block);
          this.selectedBlocks.set(this.currentCategory, current === block ? null : block);
        }
      });
      // (Java has NO right-click handler on block buttons — right-click on
      // the world cancels placement (DesktopInput L733); the port-only
      // button right-click cancel was removed for 1:1, W12-A8.)
      button.resizeImage(iconMed);
      button.tooltipText = block.localizedName;
      button.hovered(() => { this.menuHoverBlock = block; });
      button.exited(() => {
        if (this.menuHoverBlock === block) this.menuHoverBlock = null;
      });
      button.update(() => {
        // Java PlacementFragment.java L313-322 ("color unplacable things gray"):
        //   Building core = player.core();
        //   Color color = (infiniteResources || (core != null && core.items.has(
        //       block.requirements, buildCostMultiplier))) && player.isBuilder()
        //       ? Color.white : Color.gray;
        //   button.forEach(elem -> elem.setColor(color));
        //   button.setChecked(control.input.block == block);
        //   if(!block.isPlace()) button.forEach(... Color.darkGray);
        // (player.isBuilder() = unit can build — this port has no non-builder
        //  player units, so the term is omitted; forEach colors the children,
        //  here the button's Image — the port's Image draws with its own color,
        //  so setting image + button matches the same visual result.)
        const core = this.playerCore();
        let color = state.rules.infiniteResources || (core != null && this.coreHas(core, block))
          ? Color.white : Color.gray;
        button.setChecked(control.selectedBlock() === block);
        button.setColor(color);
        button.getImage().setColor(color);
        if (!block.isPlaceable()) {
          color = Color.darkGray;
          button.setColor(color);
          button.getImage().setColor(color);
        }
      });
      button.name = `block-${block.name}`;
      this.blockTable.add(button).size(46);
      group.add(button);
    }

    // pad out to an even table (Java)
    if (index < rowWidth) {
      for (let i = 0; i < rowWidth - index; i++) {
        this.blockTable.add().size(46);
      }
    }
    this.blockTable.act(0);
    // Java PlacementFragment L338-343: restore the remembered scroll
    // position of this category (posted once more after layout in Java —
    // blockTable.act(0) already laid out here, so a single set is enough)
    if (this.blockPane != null) {
      this.blockPane.setScrollYForce(this.scrollPositions.get(this.currentCategory) ?? 0);
    }
  }

  /** Java getUnplaceableReason (subset: env + banned). */
  private getUnplaceableReason(block: Block | null): string | null {
    if (block == null) return null;
    if (!block.supportsEnv(state.rules.env)) return bundleGet('unsupported.environment');
    if (block.isBanned()) return bundleGet('banned');
    return null;
  }

  /**
   * Java PlacementFragment.java L346-437 — the update lambda of the info-box
   * inner table. `target` is that inner table (Java's lambda param shadows
   * the `topTable` field): it is cleared and refilled whenever the hover
   * state, the displayed block OR the player team changes (L359); the box
   * itself lives while hasInfoBox() (selected block, menu-hovered block or
   * world-hovered Displayable).
   */
  private rebuildTopTable(target: Table): void {
    // find current hovered thing (Java L352-355)
    const hovered = this.hover;
    const displayBlock = this.menuHoverBlock != null ? this.menuHoverBlock : control.selectedBlock();
    const displayState: unknown = displayBlock != null ? displayBlock : hovered;
    const isHovered = displayBlock == null; // use hovered thing if displayBlock is null

    // don't refresh unnecessarily (Java L357-359): refresh only when the hover
    // state changes, or the displayed block changes, or the team changes
    if (this.wasHovered === isHovered && this.lastDisplayState === displayState
      && this.lastTeam === Vars.player.team) return;

    target.clearChildren();
    target.top().left().margin(5);

    this.lastDisplayState = displayState;
    this.wasHovered = isHovered;
    this.lastTeam = Vars.player.team;

    // show details of selected block, with costs (Java L369)
    if (displayBlock != null) {
      // block-select key combo (Java L372-384): the digits are fixed
      // (blockSelect01..10 = KeyCode num1..num0 → "1".."0"), so no keybind
      // system is needed to reproduce the exact Java string
      const keyCombo = this.blockKeyCombo(displayBlock);

      const header = target.table().growX().left().get();
      header.left();
      header.add(new Image(this.blockUiRegion(displayBlock), 'fit')).size(8 * 4);
      // Java L387: locked blocks show "???(block.unknown)" instead of the name
      labelStyle(labelWrapProv(header, () => !this.unlocked(displayBlock)
        ? bundleGet('block.unknown')
        : displayBlock.localizedName + keyCombo)
        .left().width(190).padLeft(5), Styles.defaultLabel);
      header.add().growX();
      // '?' info button (Java L390-394, only for unlocked blocks):
      //   ui.content.show(displayBlock); Events.fire(new BlockInfoEvent());
      // ContentInfoDialog ("@info.title") for THIS block — not the database
      // browser. BlockInfoEvent is a mod/UI hook with no vanilla listener
      // (EventType.java L84) — fired verbatim.
      if (this.unlocked(displayBlock)) {
        const infoCell = header.add(buttonOf('?', null, Styles.flatBordert, () => {
          showContentInfo(displayBlock);
          Events.fire(new BlockInfoEvent());
        }));
        infoCell.size(8 * 5).padTop(-5).padRight(-5).right().grow();
        infoCell.get().name = 'blockinfo';
      }

      target.row();

      // requirements list (Java L399-420)
      const req = target.table().growX().left().margin(3).get();
      req.top().left();

      for (const stack of displayBlock.requirements) {
        const item = stack.item;
        const line = req.table().left().get();
        line.left();
        const itemRegion = contentUiIconRegion('item', item.name);
        line.add(itemRegion != null ? new Image(itemRegion) : new Image(Styles.whiteui)).size(8 * 2);
        const nameCell = line.add(item.localizedName).maxWidth(140).fillX().color(Color.lightGray.cpy()).padLeft(2).left();
        (nameCell.get() as Label).setEllipsis(true);
        labelWrapProv(line, () => {
          const core = this.playerCore();
          const stackAmount = Math.round(stack.amount * state.rules.buildCostMultiplier);
          // Java L410: no core or sandbox → "*/N" (no color markup)
          if (core == null || state.rules.infiniteResources) return `*/${stackAmount}`;
          const amount = core.items?.items?.[item.id] ?? 0;
          const color = amount < stackAmount / 2 ? '[scarlet]' : amount < stackAmount ? '[accent]' : '[white]';
          return `${color}${UI.formatAmount(amount)}[white]/${stackAmount}`;
        }).padLeft(5);
        req.row();
      }

      target.row();

      // unplaceable reason collapser (Java L423-431): ALWAYS added, collapsed
      // while placeable, with a live reason provider
      const collapsible = new Collapser(new Table((b) => {
        b.left();
        b.marginTop(2);
        b.add(new Image(Icon.cancel ?? null)).padRight(2).color(Color.scarlet.cpy());
        labelWrapProv(b, () => {
          const reason = this.getUnplaceableReason(displayBlock);
          return reason == null ? '' : reason;
        }).width(190).wrap();
      }), () => this.getUnplaceableReason(displayBlock) != null);
      target.add(collapsible).left();
      (collapsible as unknown as { name?: string }).name = 'unplaceable';
    } else if (hovered != null) {
      // show hovered thing, whatever that may be (Java L433-436)
      this.displayHovered(target, hovered);
    }
  }

  /** Java L433: hovered.display(topTable) — dispatch to the Displayable views. */
  private displayHovered(target: Table, hovered: HoverDisplay): void {
    if (hovered.kind === 'building') this.displayBuilding(target, hovered.build);
    else if (hovered.kind === 'unit') this.displayUnit(target, hovered.unit);
    else this.displayTile(target, hovered.tile);
  }

  /**
   * Java PlacementFragment.java L60-75 + L372-384 — the block-select key hint
   * appended to the hovered block's name ("\n[lightgray]Key: [3,2]"). The
   * blockSelect KeyBind array is {blockSelect01..10 → KeyCode num1..num0,
   * blockSelectLeft/Right/Up/Down → KeyCode left/right/up/down} (14 entries,
   * L60-75); KeyCode.toString() → getName() → Input.getKeyName → the enum's
   * value string ("1".."0", "Left","Right","Up","Down" — Arc Input.java
   * getKeyName, KeyCode.java L42-52 + L207). The guard is
   * (i + 1) / 10 - 1 < blockSelect.length — block indices above ~148 (never
   * reached in vanilla) get no hint. The keys are fixed, so the port
   * reproduces the exact string without a keybind system.
   */
  private static readonly BlockSelectKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0',
    'Left', 'Right', 'Up', 'Down'];

  private blockKeyCombo(displayBlock: Block): string {
    // Java PlacementFragment.java L373: `if(!mobile)` — the block-select key
    // hint is desktop-only (no number keys on touch).
    if (Vars.mobile) return '';
    const keys = PlacementFragment.BlockSelectKeys;
    const blocks = this.getByCategory(this.currentCategory);
    for (let i = 0; i < blocks.length; i++) {
      if (blocks[i] === displayBlock && Math.trunc((i + 1) / 10) - 1 < keys.length) {
        return bundleFormat('placement.blockselectkeys', [keys[this.currentCategory]])
          + (i < 10 ? '' : `${keys[Math.trunc((i + 1) / 10) - 1]},`)
          + keys[i % 10] + ']';
      }
    }
    return '';
  }

  /**
   * Java BuildingComp.display (L1562-1658) — the hovered-building view:
   * header (block UI icon + display name, enemy team emoji appended), then
   * — only for same-team buildings — the block's FULL bars chain
   * (displayBuildingBars — W17-A11 R9-10) . displayConsumption and the
   * item/liquid flow lists are not ported (no consumer UI / flow stats — gap).
   */
  private displayBuilding(table: Table, build: Building): void {
    const block = build.block;
    if (block == null) return;

    // header (Java L1565-1569: block.getDisplayIcon(tile)/getDisplayName(tile)
    // — tile.build != null → BuildingComp.getDisplayIcon L1553-1555 =
    // block.uiIcon (the -ui atlas region, NOT the full sprite — W12-R3 D2) /
    // BuildingComp.getDisplayName L1546-1553, i.e. the derelict
    // "\n<block.derelict>" suffix or the enemy-team emoji suffix).
    // W18-A4 R4 (item 13): a CONSTRUCTION site resolves through
    // ConstructBuild.getDisplayIcon L188-190 = current.fullIcon (the FULL
    // sprite — Block.getDisplayIcon(Tile) L583-584 dispatches to
    // tile.build.getDisplayIcon()); the old port drew build1's -ui region,
    // which does not exist in the atlas (ConstructBlock.generateIcons=false)
    // — so the hover header for a building under construction showed NO icon
    // at all. getDisplayName is already the ConstructBuild override
    // ("{0}（建造中）" — ConstructBuild.getDisplayName L183-185).
    const header = table.table().growX().left().get();
    header.left();
    const cur = build instanceof ConstructBuild ? build.current : null;
    const headerRegion: TextureRegion | null = cur != null
      ? contentIconRegion('block', cur.name)
      : this.blockUiRegion(block);
    header.add(new Image(headerRegion, 'fit')).size(8 * 4);
    labelStyle(labelWrapProv(header, () => build.getDisplayName()).left().width(190).padLeft(5),
      Styles.defaultLabel);

    // only display everything else if the team is the same (Java L1576)
    const team = build.team;
    if (team === Vars.player.team) {
      table.row();
      const bars = table.table().growX().get();
      bars.defaults().growX().height(18).pad(4);
      this.displayBuildingBars(bars, build);
      // displayConsumption + flow lists skipped (gap)
      table.marginBottom(-5);
    }

    // Java UnitFactoryBuild.display (UnitFactory.java L349-364): the
    // current-plan row (plan icon + name), appended after super.display —
    // UNCONDITIONAL (enemy factories show it too). W15-P1 (F5 patch #3).
    if (block instanceof UnitFactoryBlock && build instanceof UnitFactoryBuild) {
      const fb = build;
      table.row();
      table.table((t) => {
        t.left();
        // Java t.image().update(i -> { i.setDrawable(...); i.setScaling(fit);
        //   i.setColor(...) }).size(32).padBottom(-4).padRight(2)
        const img = new Image(null, 'fit');
        img.update(() => {
          const u = fb.unit();
          if (u == null) {
            img.setDrawable(Icon.cancel);
            img.setColor(Color.lightGray);
          } else {
            const region = contentUiIconRegion('unit', u.name);
            img.setDrawable(region != null ? new TextureRegionDrawable(region) : null);
            img.setColor(Color.white);
          }
        });
        t.add(img).size(32).padBottom(-4).padRight(2);
        // Java t.label(() -> "@none" / localizedName).wrap().width(230).color(lightGray)
        labelWrapProv(t, () => {
          const u = fb.unit();
          return u == null ? bundleGet('none', 'none') : u.localizedName;
        }).width(230).color(Color.lightGray);
      }).left();
    }

    // Java LaunchPadBuild.display (LaunchPad.java L163-177, W20R-R5 M1
    // handover — W21-A6): the export-destination row, appended after
    // super.display and shown ONLY for the local player's own launch pads in
    // a campaign ("Destination: <sector>" — bundle 'launch.destination';
    // "[lightgray]none (sun)[]" — 'sectors.nonelaunch' when unset or the
    // destination has no base). Port: the destination persists through
    // research.sectorDestination (LaunchPad.configTapped writes it,
    // launch.ts L468-471); Sector.name() resolves via the sector-preset
    // content registry like dialogs-gameover's sectorDisplayName, falling
    // back to the sector id (numbered sectors).
    if (block.name === 'launch-pad' && state.isCampaign && build.team === Vars.player.team) {
      table.row();
      labelWrapProv(table, () => {
        const key = parseSectorKey(state.rules.sector);
        const dest = key === null ? null : sectorDestination(key.planet, key.id);
        const name = dest === null || !hasSectorBase(dest.planet, dest.id)
          ? bundleGet('sectors.nonelaunch')
          : `[accent]${PlacementFragment.sectorNameOf(dest)}`;
        return bundleFormat('launch.destination', [name]);
      }).pad(4).width(200).left();
    }
  }

  /** Java Sector.name() for a {planet, id} key — the localized SectorPreset
   *  display name (content registry), else the raw sector id (numbered
   *  sectors have no preset; same resolution as dialogs-gameover L119-133). */
  private static sectorNameOf(dest: { planet: string; id: number }): string {
    for (const preset of content.byType(ContentType.sector) as SectorPreset[]) {
      if (preset.planet !== null && preset.planet.name === dest.planet && preset.sector === dest.id) {
        return preset.localizedName;
      }
    }
    return String(dest.id);
  }

  /**
   * W17-A11 (R9-10): Java bars system, 1:1. Block.setBars (Block.java
   * L696-754) fills an OrderedMap<String, Func<Building,Bar>> (barMap,
   * Block.java L418): addBar (L667-671) REPLACES same-name entries IN PLACE
   * (insertion order kept — exactly JS Map.set), removeBar (L672-673)
   * deletes, and every subclass setBars() override calls super.setBars()
   * FIRST then mutates — so the chain below runs the base bars, then the
   * per-family overrides in Java inheritance order. Finally
   * BuildingComp.displayBars (L1668-1675) iterates listBars() =
   * barMap.values() (L675-677) and SKIPS null bars (locked-content liquid
   * bars return null, Block.addLiquidBar L679-686).
   *
   * Replaces the former hand-coded subset: it lacked PowerNode
   * power-balance/batteries/connections, PowerGenerator output, Drill /
   * BeamDrill / WallCrafter drillspeed, Pump's own liquid bar, SolidPump
   * pumpspeed, ForceProjector shield, OverdriveProjector boost, the Erekir
   * heat bars, and the ItemSource/LiquidSource/Unloader/LiquidJunction bar
   * REMOVALS — and its order deviated (Java appends subclass bars AFTER the
   * base liquids, e.g. turrets read health/power/items/…/ammo).
   */
  private displayBuildingBars(bars: Table, build: Building): void {
    const block = build.block!;
    type BarFactory = () => Bar | null;
    const barMap = new Map<string, BarFactory>();
    /** Java Block.addBar (L667-671): barMap.put — replaces in place. */
    const addBar = (name: string, sup: BarFactory): void => { barMap.set(name, sup); };
    /** Java Block.removeBar (L672-673). */
    const removeBar = (name: string): void => { barMap.delete(name); };
    const liquidCapacity = block.liquidCapacity > 0 ? block.liquidCapacity : 10;

    /** Java Block.addLiquidBar(Liquid) (L679-686): a named bar per
     * consumed/output liquid; null (skipped) while the liquid is locked. */
    const addLiquidBar = (liq: Liquid): void => {
      addBar(`liquid-${liq.name}`, () => (contentUnlockedNow(liq) ? new Bar(
        () => liq.localizedName, () => liq.barColorOr(),
        () => (build.liquids?.get(liq) ?? 0) / liquidCapacity) : null));
    };
    /** Java Block.addLiquidBar(Func) (L688-696): the dynamic current-liquid
     * bar ("liquid" — in-place replace when a subclass swaps its getter). */
    const addDynamicLiquidBar = (current: () => Liquid | null): void => {
      addBar('liquid', () => new Bar(() => {
        const cur = current();
        return cur == null || (build.liquids?.get(cur) ?? 0) <= 0.001
          ? bundleGet('bar.liquid') : cur.localizedName;
      }, () => current()?.barColorOr() ?? Color.clear, () => {
        const cur = current();
        return cur == null ? 0 : (build.liquids?.get(cur) ?? 0) / liquidCapacity;
      }));
    };

    // ---- Block.setBars base chain (Block.java L696-754) ----

    // "health" (L697): every block; blink white when it drops.
    addBar('health', () => new Bar(() => bundleGet('stat.health'), () => Pal.health,
      () => (build.maxHealth <= 0 ? 0 : build.health / build.maxHealth)).blink(Color.white));

    // "power" (L699-711): only when consPower != null; buffered consumers
    // show the stored AMOUNT, else the satisfaction fill — with the Java
    // fraction override: an idle consumer on a producing/stored graph reads
    // FULL (L709-710: requestedPower==0 && produced+batteryStored>0 → 1).
    if (block.consPower != null) {
      const cons = block.consPower;
      const buffered = cons.buffered;
      const capacity = cons.capacity;
      addBar('power', () => {
        const power = build.power;
        if (power == null) return null;
        return new Bar(
          () => buffered
            ? bundleFormat('bar.poweramount', [Number.isNaN(power.status * capacity)
              ? '<ERROR>' : UI.formatAmount(Math.trunc(power.status * capacity))])
            : bundleGet('bar.power'),
          () => PalPowerBar,
          () => (Mathf.zero(cons.requestedPower(build))
            && power.graph.getPowerProduced() + power.graph.getBatteryStored() > 0
            ? 1 : power.status));
      });
    }

    // "items" (L712-717): hasItems && configurable.
    if (block.hasItems && block.configurable) {
      addBar('items', () => (build.items == null || block.itemCapacity <= 0 ? null : new Bar(
        () => bundleFormat('bar.items', [UI.formatAmount(build.items!.total)]),
        () => PalItems,
        () => build.items!.total / block.itemCapacity)));
    }

    // liquids LAST in the base (L722-753): a bar per CONSUMED liquid
    // (ConsumeLiquid; the port has no ConsumeLiquids multi consumer), else
    // one dynamic current-liquid bar.
    if (block.hasLiquids) {
      let added = false;
      for (const consl of block.consumers) {
        if (consl instanceof ConsumeLiquid) {
          addLiquidBar(consl.liquid);
          added = true;
        }
      }
      if (!added) addDynamicLiquidBar(() => build.liquids?.current() ?? null);
    }

    // ---- per-family setBars() overrides, Java inheritance order ----

    // PowerNode.makePowerBalance (PowerNode.java L124-131) +
    // makeBatteryBalance (L133-140) — shared by PowerNode, BeamNode and (via
    // inheritance) sandbox PowerSource.
    const addPowerBalanceBars = (getGraph: () => { getPowerBalance(): number; getLastPowerProduced(): number; getLastPowerNeeded(): number; getLastPowerStored(): number; getLastCapacity(): number } | null): void => {
      addBar('power', () => {
        const graph = getGraph();
        if (graph == null) return null;
        // W18-A4 (item 10): balance is read INSIDE the name provider (Java
        // PowerNode.makePowerBalance L126-131 re-calls getPowerBalance()
        // every frame); the old port captured it once at bar creation, so the
        // "+X/s" text froze at the first hover frame ("power increase"
        // never updated).
        return new Bar(
          () => {
            const balance = graph.getPowerBalance();
            return bundleFormat('bar.powerbalance',
              [`${balance >= 0 ? '+' : ''}${UI.formatAmount(Math.trunc(balance * 60))}`]);
          },
          () => PalPowerBar,
          () => Mathf.clamp(graph.getLastPowerProduced() / graph.getLastPowerNeeded()));
      });
      addBar('batteries', () => {
        const graph = getGraph();
        if (graph == null) return null;
        return new Bar(
          () => bundleFormat('bar.powerstored', [UI.formatAmount(Math.trunc(graph.getLastPowerStored())),
            UI.formatAmount(Math.trunc(graph.getLastCapacity()))]),
          () => PalPowerBar,
          () => Mathf.clamp(graph.getLastPowerStored() / graph.getLastCapacity()));
      });
    };

    // PowerNode.setBars (PowerNode.java L112-141): replaces "power" with the
    // graph balance bar, appends "batteries" and "connections"
    // (links/maxNodes, L135-140). LongPowerNode/PowerSource extend PowerNode
    // in Java (no further setBars) and inherit the same three.
    if (build instanceof PowerNodeBuild) {
      const nb = build;
      addPowerBalanceBars(() => nb.power?.graph ?? null);
      addBar('connections', () => new Bar(
        () => bundleFormat('bar.powerlines', [nb.power?.links.length ?? 0, nb.maxNodes]),
        () => PalItems,
        () => (nb.power?.links.length ?? 0) / nb.maxNodes));
    }

    // Java PowerSource extends PowerNode (sandbox/PowerSource.java L6, no
    // setBars) → the SAME three bars. (The port models its production as a
    // GeneratorBuild subclass — excluded from the generator output bar below
    // so the hover matches Java.)
    if (build instanceof PowerSourceBuild) {
      const ps = build;
      // Java PowerSource ctor (sandbox/PowerSource.java L11): maxNodes = 100
      // (the port's PowerSourceBlock def mirrors it).
      const maxNodes = st<{ maxNodes?: number }>(block).maxNodes ?? 100;
      addPowerBalanceBars(() => ps.power?.graph ?? null);
      addBar('connections', () => new Bar(
        () => bundleFormat('bar.powerlines', [ps.power?.links.length ?? 0, maxNodes]),
        () => PalItems,
        () => (ps.power?.links.length ?? 0) / maxNodes));
    }

    // BeamNode.setBars (BeamNode.java L50-55): power→balance + batteries
    // only (a BeamNode is a PowerBlock, NOT a PowerNode — no connections).
    if (build instanceof BeamNodeBuild) {
      const bn = build;
      addPowerBalanceBars(() => bn.power?.graph ?? null);
    }

    // PowerDiode.setBars (PowerDiode.java L30-34): +back ("bar.input") and
    // +front ("bar.output") — the battery fraction of the power graph on
    // each side (PowerDiode.bar(Building) L44-45 → the port's
    // PowerDiodeBuild.sideBarFraction; builds are wired via blocks.ts
    // buildType — power2.ts). W19-A4 (item 10): diode previously showed
    // only the health bar.
    if (build instanceof PowerDiodeBuild) {
      const pd = build;
      addBar('back', () => new Bar(() => bundleGet('bar.input'), () => PalPowerBar,
        () => pd.sideBarFraction(pd.back())));
      addBar('front', () => new Bar(() => bundleGet('bar.output'), () => PalPowerBar,
        () => pd.sideBarFraction(pd.front())));
    }

    // PowerGenerator.setBars (PowerGenerator.java L71-81): hasPower &&
    // outputsPower → replaces "power" with the OUTPUT bar. All generator
    // builds dispatch through GeneratorBuild (Consume/Thermal/Solar/Nuclear…
    //; the port's PowerSourceBuild is handled as a PowerNode above;
    // ImpactReactor's extra override is a port gap).
    if (build instanceof GeneratorBuild && !(build instanceof PowerSourceBuild)) {
      const gen = build;
      if (block.hasPower && block.outputsPower) {
        addBar('power', () => new Bar(
          // Java: Strings.fixed(getPowerProduction() * 60 * timeScale, 1)
          () => bundleFormat('bar.poweroutput',
            [(gen.getPowerProduction() * 60 * gen.timeScaleValue()).toFixed(1)]),
          () => PalPowerBar,
          () => gen.productionEfficiency));
      }
      // ConsumeGenerator.setBars (ConsumeGenerator.java L41-47):
      // +outputLiquid liquid bar.
      if (build instanceof ConsumeGeneratorBuild) {
        const out = st<{ outputLiquid?: { liquid: Liquid; amount: number } | null }>(block).outputLiquid;
        if (out != null) addLiquidBar(out.liquid);
      }
      // NuclearReactor.setBars (NuclearReactor.java L84-87): +heat.
      // W20-B2: the Java `heat` field is `heatv` in the port build (the name
      // `heat` is the HeatBlock METHOD — Java allows the field/method pair,
      // TS does not).
      if (build instanceof NuclearReactorBuild) {
        const nr = build;
        addBar('heat', () => new Bar(() => bundleGet('bar.heat'), () => PalLightOrange, () => nr.heatv));
      }
      // ImpactReactor.setBars (ImpactReactor.java L45-48): REPLACES "power"
      // with the NET output bar (production − own draw, clamped ≥ 0) — Java
      // runs PowerGenerator.setBars first, then addBar replaces the gross
      // output bar in place (Block.java L667-671). W19-A4 (item 10):
      // impact-reactor previously showed the gross output only.
      if (build instanceof ImpactReactorBuild) {
        const gen = build;
        addBar('power', () => new Bar(
          // Java: Strings.fixed(max(getPowerProduction() - (consPower ==
          // null ? 0f : consPower.usage), 0f) * 60f * timeScale(), 1)
          () => bundleFormat('bar.poweroutput',
            [(Math.max(gen.getPowerProduction() - (block.consPower?.usage ?? 0), 0)
              * 60 * gen.timeScaleValue()).toFixed(1)]),
          () => PalPowerBar,
          () => gen.productionEfficiency));
      }
      // HeaterGenerator.setBars (HeaterGenerator.java L39-42): +heat
      // (entity.heat / heatOutput) — neoplasia-reactor (heat.ts build,
      // pinHeatBuild wiring). W19-A4 (item 10).
      if (build instanceof HeaterGeneratorBuild) {
        const hg = build;
        const heatOutput = st<HeatProducerStats>(block).heatOutput ?? 10;
        addBar('heat', () => new Bar(() => bundleGet('bar.heat'), () => PalLightOrange,
          () => hg.heatv / heatOutput));
      }
      // VariableReactor.setBars (VariableReactor.java L54-59): +instability
      // (bar.instability, Pal.sap) then +heat (bar.heatpercent,
      // heat / maxHeat) — flux-reactor (heat.ts build, pinHeatBuild
      // wiring). W19-A4 (item 10).
      if (build instanceof VariableReactorBuild) {
        const vr = build;
        const maxHeat = st<VariableReactorStats>(block).maxHeat ?? 100;
        addBar('instability', () => new Bar(() => bundleGet('bar.instability'),
          () => PalSap, () => vr.instability));
        addBar('heat', () => new Bar(
          () => bundleFormat('bar.heatpercent',
            [String(Math.trunc(vr.heatv)),
              String(Math.trunc(Mathf.clamp(vr.heatv / maxHeat) * 100))]),
          () => PalLightOrange, () => vr.heatv / maxHeat));
      }
    }

    // Drill.setBars (Drill.java L114-119): +drillspeed (BurstDrillBuild
    // inherits through DrillBuild — no override in Java).
    if (build instanceof DrillBuild) {
      const d = build;
      addBar('drillspeed', () => new Bar(
        // Java: Strings.fixed(lastDrillSpeed * 60 * timeScale, 2)
        // (W26-B) fixed2: non-finite speed → "0.00" instead of "NaN".
        () => bundleFormat('bar.drillspeed', [fixed2(d.lastDrillSpeed * 60 * d.timeScaleValue())]),
        () => PalAmmo, () => d.warmupv));
    }

    // BeamDrill.setBars (BeamDrill.java L90-95): +drillspeed (NO timeScale).
    if (build instanceof BeamDrillBuild) {
      const d = build;
      addBar('drillspeed', () => new Bar(
        // (W26-B) fixed2 guard — no timeScale in Java either.
        () => bundleFormat('bar.drillspeed', [fixed2(d.lastDrillSpeed * 60)]),
        () => PalAmmo, () => d.warmupv));
    }

    // Pump.setBars (Pump.java L99-104): replaces the dynamic "liquid" bar
    // with one keyed on the pump's own liquidDrop (addLiquidBar(Func));
    // SolidPump.setBars (SolidPump.java L49-55): +efficiency (bar.pumpspeed
    // text, formatFloat lastPump*60, fill warmup*efficiency). FrackerBuild
    // extends SolidPumpBuild and inherits both.
    if (build instanceof PumpBuild) {
      const p = build;
      addDynamicLiquidBar(() => p.liquidDrop);
      if (build instanceof SolidPumpBuild) {
        const sp = build;
        addBar('efficiency', () => new Bar(
          // Java: Core.bundle.formatFloat("bar.pumpspeed", lastPump * 60, 1)
          // (W26-B) fixed1 guard.
          () => bundleFormat('bar.pumpspeed', [fixed1(sp.lastPump * 60)]),
          () => PalAmmo, () => sp.warmupv * sp.efficiency));
      }
    }

    // WallCrafter.setBars (WallCrafter.java L68-73): +drillspeed
    // (lastEfficiency * 60 / drillTime, fill warmup).
    if (build instanceof WallCrafterBuild) {
      const w = build;
      addBar('drillspeed', () => new Bar(
        // (W26-B) fixed2 guard — drillTime getter already keeps the divisor
        // positive finite (production.ts), this covers a non-finite numerator.
        () => bundleFormat('bar.drillspeed', [fixed2(w.lastEfficiency * 60 / w.drillTime)]),
        () => PalAmmo, () => w.warmupv));
    }

    // GenericCrafter.setBars (GenericCrafter.java L82-95): liquid OUTPUTS →
    // drop the dynamic bar, add one named bar per output stack.
    if (build instanceof GenericCrafterBuild) {
      const outputs = build.outputLiquids;
      if (outputs != null && outputs.length > 0) {
        removeBar('liquid');
        for (const stack of outputs) addLiquidBar(stack.liquid);
      }
      // AttributeCrafter.setBars (AttributeCrafter.java L36-46): +efficiency
      // (attribute % — gated on displayEfficiency, default true).
      if (block instanceof AttributeCrafter && block.displayEfficiency !== false) {
        const scale = block.displayEfficiencyScale ?? 1;
        const gc = build as GenericCrafterBuild;
        addBar('efficiency', () => new Bar(
          () => bundleFormat('bar.efficiency',
            [String(Math.trunc(gc.efficiencyMultiplier() * 100 * scale))]),
          () => PalLightOrange, () => gc.efficiencyMultiplier()));
      }
      // HeatCrafter.setBars (HeatCrafter.java L25-33): +heat (heatpercent).
      if (build instanceof HeatCrafterBuild) {
        const hc = build;
        addBar('heat', () => new Bar(
          () => bundleFormat('bar.heatpercent', [String(Math.trunc(hc.heatv + 0.01)),
            String(Math.trunc(hc.efficiencyScale() * 100 + 0.01))]),
          () => PalLightOrange, () => hc.heatv / hc.heatRequirement()));
      }
      // HeatProducer.setBars (HeatProducer.java L37-41): +heat (heat /
      // heatOutput, default 10f — HeatProducer.java L14).
      if (build instanceof HeatProducerBuild) {
        const hp = build;
        const heatOutput = st<HeatProducerStats>(block).heatOutput ?? 10;
        addBar('heat', () => new Bar(() => bundleGet('bar.heat'),
          () => PalLightOrange, () => hp.heatv / heatOutput));
      }
    }

    // HeatConductor.setBars (HeatConductor.java L30-35): +heat (heatamount).
    if (build instanceof HeatConductorBuild) {
      const hc = build;
      const visualMaxHeat = st<HeatConductorStats>(block).visualMaxHeat ?? 15;
      addBar('heat', () => new Bar(
        () => bundleFormat('bar.heatamount', [String(Math.trunc(hc.heatv + 0.001))]),
        () => PalLightOrange, () => hc.heatv / visualMaxHeat));
    }

    // ForceProjector.setBars (ForceProjector.java L96-99): +shield.
    if (build instanceof ForceProjectorBuild) {
      const fp = build;
      const stats = st<ForceProjectorStats>(block);
      const shieldHealth = stats.shieldHealth ?? 700;
      const phaseBoost = stats.phaseShieldBoost ?? 400;
      addBar('shield', () => new Bar(() => bundleGet('stat.shieldhealth'), () => Pal.accent,
        () => (fp.broken ? 0 : 1 - fp.buildup / (shieldHealth + phaseBoost * fp.phaseHeat)))
        .blink(Color.white));
    }

    // OverdriveProjector.setBars (OverdriveProjector.java L78-81): +boost.
    if (build instanceof OverdriveProjectorBuild) {
      const od = build;
      const stats = st<OverdriveProjectorStats>(block);
      const speedBoost = stats.speedBoost ?? 1.5;
      const speedBoostPhase = stats.speedBoostPhase ?? 0.75;
      const hasBoost = stats.hasBoost !== false;
      addBar('boost', () => new Bar(
        () => bundleFormat('bar.boost',
          [String(Math.round(Math.max(od.realBoost() * 100 - 100, 0)))]),
        () => Pal.accent,
        () => od.realBoost() / (hasBoost ? speedBoost + speedBoostPhase : speedBoost)));
    }

    // Turret.setBars (Turret.java L192-200): heatRequirement > 0 → the heat
    // percent bar (vanilla heat turrets: afflict 20, malign 144 — def-side
    // heatRequirement/maxHeatEfficiency). W18-A4 (item 10): bar-list parity;
    // the heat CONSUMER (TurretBuild.heatReq, HeatConsumer port) is not yet
    // ported — the bar reads 0 until that lands (cross-task).
    if (build instanceof TurretBuild) {
      const heatRequirement = st<{ heatRequirement?: number }>(block).heatRequirement ?? -1;
      if (heatRequirement > 0) {
        const maxHeatEfficiency = st<{ maxHeatEfficiency?: number }>(block).maxHeatEfficiency ?? 3;
        const heatReqOf = (b: Building): number =>
          (b as unknown as { heatReq?: number }).heatReq ?? 0;
        addBar('heat', () => new Bar(
          () => bundleFormat('bar.heatpercent', [String(Math.trunc(heatReqOf(build))),
            String(Math.trunc(Math.min(heatReqOf(build) / heatRequirement, maxHeatEfficiency) * 100))]),
          () => PalLightOrange,
          () => heatReqOf(build) / heatRequirement));
      }
    }

    // ItemTurret.setBars (ItemTurret.java L58-68): +ammo (W13-R1 H3 — the
    // most prominent vanilla turret bar; totalAmmo/maxAmmo).
    if (block instanceof ItemTurretBlock) {
      const tb = build as unknown as { totalAmmoCount?: () => number };
      const maxAmmo = (block as unknown as { maxAmmo: number }).maxAmmo ?? 30;
      if (typeof tb.totalAmmoCount === 'function') {
        addBar('ammo', () => new Bar(() => bundleGet('stat.ammo'), () => PalAmmo,
          () => tb.totalAmmoCount!() / maxAmmo));
      }
    }

    // Unloader.setBars (Unloader.java L72-75): −items. ItemSource.setBars
    // (ItemSource.java L39-42): −items. DirectionalUnloader.setBars
    // (DirectionalUnloader.java L77-80): −items (duct-unloader — W18-A4
    // item 10). LiquidSource.setBars (LiquidSource.java L42-46): −liquid.
    // LiquidJunction.setBars (LiquidJunction.java L27-30): −liquid.
    // LiquidVoid.setBars (LiquidVoid.java L21-24): −liquid (the port attaches
    // liquid-void as a LiquidRouterBuild subclass, so key off the block name
    // — W18-A4 item 10).
    if (build instanceof UnloaderBuild || build instanceof ItemSourceBuild
      || build instanceof DirectionalUnloaderBuild) removeBar('items');
    if (build instanceof LiquidSourceBuild || build instanceof LiquidJunctionBuild
      || block.name === 'liquid-void') removeBar('liquid');

    // UnitFactory.setBars (UnitFactory.java L119-134) / Reconstructor.setBars
    // (Reconstructor.java L68-83): +progress, +units (W15-P1 F5 patch #3).
    if (block instanceof UnitFactoryBlock || block instanceof ReconstructorBlock) {
      const fb = build as UnitFactoryBuild | ReconstructorBuild;
      addBar('progress', () => new Bar(() => bundleGet('bar.progress'), () => PalAmmo, () => fb.fraction()));
      addBar('units', () => new Bar(
        () => {
          const u = fb.unit();
          if (u == null) return `[lightgray]${Iconc.cancel}[]`;
          // Java: Core.bundle.format("bar.unitcap", emoji, countType, capString)
          return bundleFormat('bar.unitcap', [getUnicodeStr(u.name), build.team.data().countType(u),
            u.useUnitCap ? unitsStringCap(build.team) : '∞']);
        },
        () => PalPower,
        () => {
          const u = fb.unit();
          if (u == null) return 0;
          return u.useUnitCap ? build.team.data().countType(u) / unitsGetCap(build.team) : 1;
        },
      ));
    }

    // PayloadDeconstructor.setBars (PayloadDeconstructor.java L45-49):
    // +progress (e.progress 0..1 — the port's progressv field). W18-A4
    // (item 10): small-deconstructor / deconstructor.
    if (build instanceof PayloadDeconstructorBuild) {
      const pb = build;
      addBar('progress', () => new Bar(() => bundleGet('bar.progress'), () => PalAmmo, () => pb.progressv));
    }

    // CoreBlock.setBars "capacity" bar (Java CoreBlock.java L144-151) — the
    // core storage fraction, appended after the generic bars. Java's
    // storageCapacity adds adjacent storage blocks' capacity (L715); no
    // proximity storage is modeled here, so it is the core's itemCapacity.
    // Java divides by unlockedNow() item count (research-gated in campaign;
    // W9-T1 contentUnlockedNow).
    if (block instanceof CoreBlockDef && build.items != null && block.itemCapacity > 0) {
      const coreItems = build.items;
      const storageCapacity = block.itemCapacity;
      const itemCount = (content.byType(ContentType.item) as Item[]).filter((i) => contentUnlockedNow(i)).length;
      addBar('capacity', () => new Bar(() => bundleFormat('bar.capacity', [UI.formatAmount(storageCapacity)]),
        () => PalItems, () => coreItems.total / (storageCapacity * itemCount)));
    }

    // ---- BuildingComp.displayBars (L1668-1675): iterate listBars(),
    // skip null, one growX row each. ----
    for (const sup of barMap.values()) {
      const bar = sup();
      if (bar == null) continue;
      bars.add(bar).growX();
      bars.row();
    }
  }

  /**
   * Java UnitType.display (L699-737) — header (player-colored name + type for
   * the local player's unit, else the type name) + health bar (20px) + shield
   * ability bars. Payload/logic-controller sections are not ported (gap).
   */
  private displayUnit(table: Table, unit: Unit): void {
    const type = unit.type;
    const header = table.table().growX().left().get();
    header.left();
    header.add(new Image(contentUiIconRegion('unit', type.name), 'fit')).size(iconMed);
    const isPlayer = unit === (Vars.player.unit as unknown);
    labelStyle(labelWrapProv(header, () => isPlayer
      ? `${Vars.player.name}\n[lightgray]${type.localizedName}`
      : type.localizedName).left().width(190).padLeft(5), Styles.defaultLabel);

    table.row();
    const bars = table.table().growX().get();
    bars.defaults().growX().height(20).pad(4);
    bars.add(new Bar(() => bundleGet('stat.health'), () => Pal.health,
      () => (unit.maxHealth <= 0 ? 0 : unit.health / unit.maxHealth)).blink(Color.white));
    bars.row();

    // ability displayBars: ForceFieldAbility → "stat.shieldhealth" bar
    const field = (type.abilities as unknown[]).find((a) => a instanceof ForceFieldAbility) as ForceFieldAbility | undefined;
    if (field != null && field.max > 0) {
      bars.add(new Bar(() => bundleGet('stat.shieldhealth'), () => Pal.accent,
        () => unit.shield / field.max));
      bars.row();
    }
  }

  /**
   * Java Tile.display (L712-724) — the hovered ore/liquid-drop tile: header
   * only (the block/overlay/floor carrying the drop, UI icon + name).
   */
  private displayTile(table: Table, tile: Tile): void {
    const toDisplay = tile.block.itemDrop != null ? tile.block
      : (tile.overlay.itemDrop != null || tile.wallDrop() != null) ? tile.overlay
        : tile.floor;
    const header = table.table().growX().left().get();
    header.left();
    // Java L716-717: toDisplay.getDisplayIcon(this) / getDisplayName(this)
    header.add(new Image(this.tileDisplayIcon(toDisplay), 'fit')).size(8 * 4);
    labelStyle(labelWrapProv(header, () => this.tileDisplayName(toDisplay)).left().width(190).padLeft(5),
      Styles.defaultLabel);
  }

  /**
   * Java Block.getDisplayName(Tile) (L587-588) + overrides. displayTile only
   * receives building-less tiles (displayHovered routes builds to
   * displayBuilding), so the base case reduces to localizedName:
   *  - OreBlock L87-89: bare itemDrop.localizedName (its localizedName
   *    override appends " Wall Ore"; the display name does NOT)
   *  - Floor L209-210: liquidDrop.localizedName (deep water → "Water")
   */
  private tileDisplayName(block: Block | FloorBlock): string {
    if (block instanceof OreBlock && block.itemDrop != null) return block.itemDrop.localizedName;
    const liquid = (block as FloorBlock).liquidDrop;
    if (liquid != null) return liquid.localizedName;
    return block.localizedName;
  }

  /**
   * Java Block.getDisplayIcon(Tile) (L583-584) + Floor override (L204-205):
   * floors with a liquid drop show the LIQUID's uiIcon instead of their own;
   * the base case (building-less tile) is block.uiIcon — the -ui atlas
   * region, not the full sprite (W12-R3 D2; OreBlock inherits the base).
   */
  private tileDisplayIcon(block: Block | FloorBlock): TextureRegion | null {
    const liquid = (block as FloorBlock).liquidDrop;
    if (liquid != null) return contentUiIconRegion('liquid', liquid.name);
    return contentUiIconRegion('block', block.name);
  }

  /** Java core.items.get(item) on the player's core (topTable requirement text). */
  private coreItemCount(item: Item): number {
    const core = this.playerCore();
    return core?.items?.items?.[item.id] ?? 0;
  }

  /**
   * Java PlacementFragment.rebuild (L122-130) — FULL re-build: the toggler is
   * removed and rebuilt into its parent (category grid included, so campaign
   * vs sandbox gating + categoryEmpty re-evaluate), restoring its z-index.
   * Falls back to a block-list-only rebuild when not yet built.
   */
  rebuild(): void {
    const toggler = this.toggler;
    const group = toggler != null ? toggler.parent : null;
    if (toggler != null && group != null) {
      const index = toggler.getZIndex();
      toggler.remove();
      this.build(group);
      // build() re-assigned this.toggler — restore z-index on the NEW table
      // (guard: build() may leave toggler null in the not-yet-built fallback)
      this.toggler?.setZIndex(index);
    } else {
      this.rebuildCategory();
    }
    this.lastDisplayState = null;
  }
}

/** The placement (build bar) fragment singleton (Java ui.hudfrag.blockfrag). */
export const blockfrag = new PlacementFragment();

/** Core.input.mouseWorld (Java) — world coords of the cursor. */
function mouseWorld(): { x: number; y: number } {
  const input = Core.input;
  if (input == null) return { x: 0, y: 0 };
  const cam = renderer.camera;
  const mx = input.mouseX ?? 0;
  const my = input.mouseY ?? 0;
  // screen (y-down) → world (y-up): flip around the camera viewport
  return {
    x: cam.position.x - cam.width / 2 + mx * (cam.width / (Core.graphics?.width ?? cam.width)),
    y: cam.position.y + cam.height / 2 - my * (cam.height / (Core.graphics?.height ?? cam.height)),
  };
}

// ---------------------------------------------------------------------------
// ChatFragment
// ---------------------------------------------------------------------------

/** Java ChatFragment.java L27. */
const messagesShown = 10;

/** Java ChatFragment.java L36-37 (Scl.scl(4)). */
const chatOffset = 4;

/** Java ChatFragment.java L37. */
const chatShadowColor = { r: 0, g: 0, b: 0, a: 0.5 };

/**
 * Java ChatFragment.java L321-352 — the chat target mode cycled with Tab
 * (Binding.chatMode, Binding.java L106): normal "", team "/t", admin "/a"
 * (admin only while player.admin). The prefixes are typed into the field
 * (normalizedPrefix = prefix + ' ') and sent as part of the message — the
 * SERVER parses them (NetServer.java L373-389 /t /a commands).
 */
enum ChatMode {
  normal = '',
  team = '/t',
  admin = '/a',
}

const chatModeAll: ChatMode[] = [ChatMode.normal, ChatMode.team, ChatMode.admin];

function chatModeValid(mode: ChatMode): boolean {
  // Java L324: admin("/a", player::admin) — the only conditional mode.
  return mode !== ChatMode.admin || Vars.player.admin;
}

function normalizedPrefix(mode: ChatMode): string {
  // Java L345-347: prefix.isEmpty() ? "" : prefix + " ".
  return mode === ChatMode.normal ? '' : `${mode} `;
}

/**
 * The input-line table (fieldlabel + chatfield). Java ChatFragment.draw
 * L154-156 paints one shadow rect behind the open input row
 * (rect(offsetx, chatfield.y + scene.marginBottom, chatfield.width + 15,
 * chatfield.height - 1) with shadowColor 0,0,0,0.5); the port paints the
 * row's own bounds with Fill.crect — same color, same screen band.
 */
class ChatInputRow extends Table {
  constructor(private readonly isShown: () => boolean) {
    super();
  }

  draw(batch: SpriteBatch): void {
    if (this.isShown()) {
      Draw.color(chatShadowColor.r, chatShadowColor.g, chatShadowColor.b, chatShadowColor.a);
      Fill.crect(this.x, this.y, this.width, this.height);
      Draw.color();
    }
    super.draw(batch);
  }
}

/**
 * The vanilla server's chat line — NetServer.java L77 default ChatFormatter:
 * "[coral][[" + player.coloredName() + "[coral]]:[white] " + message, where
 * coloredName (PlayerComp.java L454-456) = "[#" + color.toString().toUpperCase()
 * + "]" + name (arc Color.toString() = bare rrggbbaa hex). Used by the
 * singleplayer echo and the votekick send path.
 */
function localChatLine(message: string): string {
  const c = Vars.player.color;
  const to2 = (v: number) => Math.round(v * 255).toString(16).padStart(2, '0');
  const hex = `${to2(c.r)}${to2(c.g)}${to2(c.b)}${to2(c.a)}`.toUpperCase();
  return `[coral][[#${hex}]${Vars.player.name}[coral]]:[white] ${message}`;
}

/** Strings.parseInt(text) → number | null. */
function parseIntOrNull(text: string): number | null {
  const t = text.trim();
  if (t.length === 0) return null;
  if (!/^-?\d+$/.test(t)) return null;
  const v = Number.parseInt(t, 10);
  return Number.isSafeInteger(v) ? v : null;
}

class ChatFragmentImpl extends Table {
  private readonly messages: string[] = [];
  private fadetime = 0;
  private shownFlag = false;
  private chatfield: TextField | null = null;
  private readonly fieldlabel = new Label('>');
  private readonly logTable = new Table();
  private readonly history: string[] = [''];
  private historyPos = 0;
  /** Java L41 scrollPos — wheel-scrolled offset into the message log. */
  private scrollPos = 0;
  /** Java L42 lastFrameHadFocus — the focus-transition guard of the L65 gate. */
  private lastFrameHadFocus = false;
  /** Java L42 lastFrameHadFocus + L50-60 net-off detection state. */
  private wasNet = false;
  /** Java L33 mode. */
  private mode: ChatMode = ChatMode.normal;

  constructor() {
    super();
    this.setFillParent(true);

    // Java ChatFragment.java L50-60 — the visible supplier IS the disconnect
    // clear loop: arc's Group.act runs updateVisibility() on every child each
    // frame EVEN while the child is invisible (Group.act L1104-1110: evaluate
    // the supplier, then act only if visible), so the clear+hide must live in
    // the supplier — an invisible element's update() never runs (W24-4 fix:
    // this block used to sit in update(), which is dead while the fragment is
    // hidden, so messages survived a kick; the port keeps singleplayer chat,
    // so the clear fires only on the ACTIVE→INACTIVE transition — a real
    // disconnect — not for a never-connected singleplayer run).
    this.setVisible(() => {
      const active = netActive();
      if (this.wasNet && !active && this.messages.length > 0) {
        this.clearMessages();
        if (this.shownFlag) this.hide();
      }
      this.wasNet = active;
      // Java returns net.active() && ui.hudfrag.shown() (L59); the port's
      // state.isGame term keeps the singleplayer-chat deviation.
      return state.isGame && hudfrag.shown;
    });
  }

  /**
   * Widget construction happens on the first build() (after UI.load() — the
   * module-scope singleton must not capture pre-load styles/fonts).
   */
  private buildWidgets(): void {
    if (this.chatfield != null) return;

    // Java ChatFragment L107-111: new TextField("", new TextFieldStyle(scene.getStyle(TextFieldStyle.class)))
    // — the style is COPIED before nulling the background. Passing the shared
    // Styles.defaultField here and mutating it would strip the underline from
    // EVERY dialog TextField (join/settings/schematics fields).
    const chatStyle = Object.assign(new TextFieldStyle(), Styles.defaultField);
    this.chatfield = new TextField('', chatStyle);
    this.chatfield.getStyle().background = null;
    this.chatfield.setMaxLength(Vars.maxTextLength);

    // Java L115-117: bottom().left().marginBottom(offsety).marginLeft(offsetx*2);
    // fieldlabel padBottom(6); chatfield padBottom(offsety).padLeft(offsetx)
    // .growX().padRight(offsetx).height(28). W23-DR wraps the pair in the
    // ChatInputRow table (the draw L154-156 input shadow rect — see the class).
    const inputRow = new ChatInputRow(() => this.shownFlag);
    inputRow.left();
    this.bottom().left().marginBottom(chatOffset).marginLeft(chatOffset * 2);
    this.add(inputRow).growX();
    inputRow.add(this.fieldlabel).padBottom(6).get().setVisible(() => this.shownFlag);
    inputRow.add(this.chatfield).padBottom(chatOffset).padLeft(chatOffset).growX()
      .padRight(chatOffset).height(28)
      .get().setVisible(() => this.shownFlag);

    // Java ChatFragment.java L119-123: mobile lifts the chat input above the
    // bottom-left cancel/command buttons (MobileInput.buildUI) and clears
    // the right side so it does not run under the build bar.
    if (Vars.mobile) {
      this.marginBottom(105);
      this.marginRight(240);
    }

    // message log above the input
    const logWrap = new Table();
    logWrap.setFillParent(true);
    logWrap.touchable = 'disabled';
    logWrap.bottom().left().marginBottom(40).marginLeft(8);
    logWrap.add(this.logTable).left();
    this.addChild(logWrap);

    // single update loop (Element.update replaces the previous one)
    this.update(() => {
      // Java L196-198: chat fade timer (fadetime -= delta/180, shown-paused).
      // (The !net.active() clear of Java L50-60 lives in the VISIBLE supplier
      // — see the constructor — because update() is dead while invisible.)
      if (this.fadetime > 0 && !this.shownFlag) {
        this.fadetime -= Time.delta / 180;
      }

      const input = Core.input;
      if (input == null) return;

      // Java L62-86 update() — the toggle gate is EXACTLY L63-66:
      //   hasOtherFocus = (scene.getKeyboardFocus() != null && !chatfield
      //     .hasKeyboard()) && !(ui.minimapfrag.shown() && !(scene
      //     .getKeyboardFocus() instanceof TextField))
      //   if (net.active() && input.keyTap(Binding.chat = enter)
      //     && !hasOtherFocus && !lastFrameHadFocus && !ui.consolefrag.shown())
      //     toggle();
      // The SAME gate both OPENS the chat and (while shown) CLOSES it —
      // toggle()'s close arm is the send path (Time.runTask(2f) workaround
      // for issue #1943). W24-4: the old port gate had a !shownFlag guard +
      // hasField()/hasDialog() substitutes — Enter while open did NOTHING
      // (the message never sent); now the gate is Java-1:1. The net.active()
      // term stays relaxed (the port keeps singleplayer chat — W23-DR's
      // documented deviation; Binding.chat is Enter only, the old KeyCode.t
      // extra is dropped: Binding.java L102 binds enter alone).
      const scene0 = Core.scene;
      const focus = scene0?.getKeyboardFocus() ?? null;
      const chatFocused = this.chatfield != null && focus === this.chatfield;
      const hasOtherFocus = focus != null && !chatFocused
        && !(minimapfrag.shown() && !(focus instanceof TextField));
      if ((input.keyTap(KeyCode.enter))
        && !hasOtherFocus && !this.lastFrameHadFocus && !consolefrag.shown()) {
        this.toggle();
      }
      this.lastFrameHadFocus = hasOtherFocus;

      // Java L69-83 — the shown-state key handling. The chatfield itself is
      // the scene keyboard focus (DesktopInput.java L233's Tab gate excludes
      // it, so the PLAYER-LIST Tab binding never fires while chat is open;
      // the SAME Tab here cycles the chat mode, Java Binding.java L101/L106).
      if (this.shownFlag) {
        // L70-74: Binding.chatHistoryPrev (UP) — historyPos++; the draft is
        // stashed at history[0] on the first step.
        if (input.keyTap(KeyCode.up) && this.historyPos < this.history.length - 1) {
          if (this.historyPos === 0 && this.chatfield != null) {
            this.history[0] = this.chatfield.getText();
          }
          this.historyPos++;
          this.updateChat();
        }
        // L75-77: Binding.chatHistoryNext (DOWN) — historyPos--.
        if (input.keyTap(KeyCode.down) && this.historyPos > 0) {
          this.historyPos--;
          this.updateChat();
        }
        // L79-81: Binding.chatMode (TAB) → nextMode().
        if (input.keyTap(KeyCode.tab)) {
          this.nextMode();
        }
        // L82: scrollPos = clamp(scrollPos + axis(chatScroll), 0,
        // max(0, messages.size - messagesShown)) — the scroll axis is the
        // WebInput scrollAxis() (arc KeyboardDevice.java L64-67 negation).
        const maxScroll = Math.max(0, this.messages.length - messagesShown);
        const next = Mathf.clamp(this.scrollPos + input.scrollAxis(), 0, maxScroll);
        if (next !== this.scrollPos) {
          this.scrollPos = next;
          this.rebuildLog();
        }
      }
    });
  }

  build(parent: Group): void {
    this.buildWidgets();
    parent.addChild(this);
  }

  toggle(): void {
    if (this.chatfield == null) return;
    if (!this.shownFlag) {
      // Java ChatFragment.java L244-256 (mobile branch): the OS input dialog
      // takes over — accepted → setText + sendMessage + hide + keyboard off;
      // canceled → hide. Desktop: keyboard focus + chatfield.fireClick().
      // Port note: mobile must NOT focus the canvas chatfield first — its
      // hidden DOM input would steal focus back from the OS bar's field.
      if (Vars.mobile) {
        this.shownFlag = true;
        openOsTextInput({
          maxLength: Vars.maxTextLength,
          accepted: (text: string) => {
            // Java order (L248-251): setText → sendMessage → hide (hide
            // clears the field, so it must run AFTER the send reads it).
            this.chatfield?.setText(text);
            this.sendMessage();
            this.hide();
          },
          canceled: () => this.hide(),
        });
      } else {
        Core.scene?.setKeyboardFocus(this.chatfield);
        this.shownFlag = true;
      }
    } else {
      // Java L258-266: sending chat has a delay — Time.runTask(2f) workaround
      // for issue #1943 (the field's own Enter handling must settle first).
      Time.runTask(2, () => {
        Core.scene?.setKeyboardFocus(null);
        this.shownFlag = false;
        this.scrollPos = 0;
        this.rebuildLog();
        this.sendMessage();
      });
    }
  }

  hide(): void {
    Core.scene?.setKeyboardFocus(null);
    this.shownFlag = false;
    this.clearChatInput();
  }

  shown(): boolean {
    return this.shownFlag;
  }

  clearMessages(): void {
    // Java L96-100. (scrollPos reset to 0 is a port-side safety Java lacks;
    // Java's draw would clamp the empty loop either way.)
    this.messages.length = 0;
    this.history.length = 0;
    this.history.push('');
    this.historyPos = 0;
    this.scrollPos = 0;
    this.fadetime = 0;
    this.rebuildLog();
  }

  addMessage(message: string): void {
    if (message == null) return;
    // Java L311-319: insert(0) + fadetime bump + scrollPos shift so the
    // viewed window stays on the same (now older) messages while scrolled.
    this.messages.unshift(formatIcons(message));
    this.fadetime = Math.min(this.fadetime + 1, messagesShown) + 1;
    if (this.scrollPos > 0) this.scrollPos++;
    this.rebuildLog();
  }

  /** Java L275-278: mode-prefixed history entry into the field. */
  private updateChat(): void {
    this.chatfield?.setText(normalizedPrefix(this.mode) + (this.history[this.historyPos] ?? ''));
    this.updateCursor();
  }

  /** Java L280-294: cycle the chat mode (skips invalid — admin needs player.admin). */
  private nextMode(): void {
    const prev = this.mode;
    do {
      const idx = chatModeAll.indexOf(this.mode);
      this.mode = chatModeAll[(idx + 1) % chatModeAll.length];
    } while (!chatModeValid(this.mode));

    if (this.chatfield != null) {
      const prevPrefix = normalizedPrefix(prev);
      const text = this.chatfield.getText();
      if (text.startsWith(prevPrefix)) {
        this.chatfield.setText(normalizedPrefix(this.mode) + text.slice(prevPrefix.length));
      } else {
        this.chatfield.setText(normalizedPrefix(this.mode));
      }
      this.updateCursor();
    }
  }

  /** Java L303-305: cursor at the text end. */
  private updateCursor(): void {
    const field = this.chatfield;
    if (field != null) field.setCursorPosition(field.getText().length);
  }

  /**
   * Java L221-237 sendMessage: trim → clearChatInput → prefix/empty guard →
   * history dedupe (L228) → formatIcons → checkPing → send. In Java the
   * send is always Call.sendChatMessage (the SERVER broadcasts the colored
   * line back); the port splits on netActive — connected: the wire packet
   * (net-client.ts sendChatMessage, Java SendChatMessageCallPacket),
   * singleplayer: the local echo formatted EXACTLY like the vanilla server
   * (NetServer.java L77 chatFormatter + PlayerComp.java L454-456 coloredName).
   */
  private sendMessage(): void {
    if (this.chatfield == null) return;
    const message = this.chatfield.getText().trim();
    this.clearChatInput();

    // Java L226: skip empty or pure-prefix messages.
    const prefix = this.mode as string;
    if (message.length === 0 || (message.startsWith(prefix) && message.substring(prefix.length).trim().length === 0)) return;

    // Java L228: history.insert(1, message) when different from the last sent.
    if (this.history.length < 2 || this.history[1] !== message) {
      this.history.splice(1, 0, message);
    }

    this.checkPing(message);

    if (netActive()) {
      // Call.sendChatMessage(message) — the server broadcasts back packet
      // 106/107 (handled in dialogs.ts onChatMessage → addMessage).
      sendChatMessage(message);
    } else {
      // Local echo with the vanilla server format:
      // "[coral][[" + coloredName + "[coral]]:[white] " + message.
      this.addMessage(localChatLine(message));
    }
  }

  /** Java L296-301: reset the draft slot; the field keeps the mode prefix. */
  private clearChatInput(): void {
    this.historyPos = 0;
    this.history[0] = '';
    this.chatfield?.setText(normalizedPrefix(this.mode));
    this.updateCursor();
  }

  /**
   * Java L201-219 checkPing — the "x,y [text]" ping format: a leading
   * "int,int " pair inside the world bounds sends a ping marker to the
   * server (Call.pingLocation(player, x*tilesize, y*tilesize, text), the
   * port's net layer sendPingLocation — packet-io.ts PACKET_PING_LOCATION).
   */
  private checkPing(message: string): void {
    const comma = message.indexOf(',');
    if (comma !== -1) {
      let space = message.indexOf(' ', comma + 1);
      // Java L208-211: handle a space directly after the comma.
      let extra = false;
      if (space === comma + 1) {
        extra = true;
        space = message.indexOf(' ', comma + 2);
      }
      if (space !== -1) {
        const x = parseIntOrNull(message.slice(0, comma));
        const y = parseIntOrNull(message.slice(comma + 1 + (extra ? 1 : 0), space));
        if (x !== null && y !== null && world.tiles.in(x, y)) {
          sendPingLocation(x * Vars.tilesize, y * Vars.tilesize, message.substring(space).trim());
        }
      }
    }
  }

  private rebuildLog(): void {
    this.logTable.clearChildren();
    const opacity = appSettings().getInt('chatopacity', 100) / 100;
    // Java L150: textWidth = min(width/1.5, 700).
    const textWidth = Math.min((Core.graphics?.width ?? 1050) / 1.5, 700);

    // Java draw L169-191: the window is messages[scrollPos .. scrollPos+10),
    // laid out BOTTOM-UP — i ascending (older) stacks upward, so the NEWEST
    // visible message sits at the BOTTOM nearest the input. The table rows
    // are added top-down, so iterate the window REVERSED (oldest first).
    const windowEnd = Math.min(this.messages.length, this.scrollPos + messagesShown);
    for (let i = windowEnd - 1; i >= this.scrollPos; i--) {
      const index = i;
      const message = this.messages[index];
      const row = this.logTable.table(Styles.black3, (t) => {
        t.margin(2);
        // Java ChatFragment.java L48 (font = Fonts.def) + L172 (messages
        // drawn with that font): no outline style on chat message labels.
        t.add(message).left().maxWidth(textWidth).wrap();
      }).left().padTop(2).get();
      row.touchable = 'disabled';
      row.color.a = 0.8 * opacity;
      // Java L169 (i < fadetime || shown — fully faded rows not drawn) +
      // L180-185: alpha = (fadetime - i) * opacity inside the last second.
      row.setVisible(() => this.shownFlag || index < this.fadetime);
      row.update(() => {
        if (this.shownFlag) {
          row.color.a = 0.9 * opacity;
        } else {
          const remaining = this.fadetime - index;
          row.color.a = remaining > 1 ? 0.8 * opacity : Math.max(0, remaining) * 0.8 * opacity;
        }
      });
      this.logTable.row();
    }
  }
}

// ---------------------------------------------------------------------------
// singletons
// ---------------------------------------------------------------------------

export const hudfrag = new HudFragment();
export const chatfrag = new ChatFragmentImpl();
export const minimapfrag = new MinimapFragmentImpl();

/**
 * W23-DR — the shared Call.sendChatMessage tail for UI senders that bypass
 * the input field (PlayerListFragment.java L244-245 votekick:
 * "/votekick #<id> <reason>"). Java always routes through the server; the
 * port echoes the vanilla-formatted line locally when offline (same
 * formatting as sendMessage's echo branch).
 */
export function sendPlayerChat(message: string): void {
  const m = message.trim();
  if (m.length === 0) return;
  if (netActive()) {
    sendChatMessage(m);
  } else {
    chatfrag.addMessage(localChatLine(m));
  }
}

// Java MinimapFragment: WorldLoadEvent → hide the fullscreen map
Events.on(WorldLoadEvent, () => minimapfrag.hide());
