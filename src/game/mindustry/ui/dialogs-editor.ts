/**
 * dialogs-editor.ts — functional-basic port of the Mindustry map editor
 * (v159.7).
 *
 * Java reference:
 *   - mindustry/editor/MapEditorDialog.java — the full-screen editor Dialog:
 *     `build()` lays out a 3-column table: [tools column | MapView | block
 *     selection], with the tools column holding the tool button grid (menu,
 *     grid toggle, zoom / undo, redo, pick / line, pencil, eraser / fill,
 *     spray, rotate), a team-color button grid, the brush slider overlayed
 *     with the "@editor.brush" label, the show* checkboxes and the center
 *     button. The "@menu" BaseDialog holds savemap/mapinfo/generate/resize/
 *     import/export/ingame/playtest (+ sectorgenerate, quit).
 *   - mindustry/editor/MapEditor.java — editor state (brushSizes, drawBlock,
 *     drawTeam, rotation, tags) + tile ops (drawBlocks/drawCircle/drawSquare/
 *     drawBlocksReplace/hasOverlap/resize/beginEdit). Like Java, the editor
 *     tile grid lives in `world.tiles`, which makes save/playtest reuse the
 *     normal map pipeline (maps.saveMap → MapIO.writeMap / startGame).
 *   - mindustry/editor/EditorTool.java — zoom/pick/line/pencil/eraser/fill/
 *     spray with alt modes and the span-based flood fill.
 *   - mindustry/editor/MapInfoDialog.java, MapResizeDialog.java,
 *     MapLoadDialog.java — sub-dialog shells.
 *
 * Web-port notes / deviations (functional-basic):
 * - MapView renders with MapIO.generatePreviewFromTiles into an offscreen
 *   canvas uploaded as a single NEAREST-filtered texture (Java uses the
 *   chunked EditorRenderer + static shadows); incremental tile edits are
 *   pushed via gl.texSubImage2D. Grid + brush + line previews are drawn in
 *   the same element.
 * - Undo/redo is snapshot-based per stroke (Java packs per-tile TileOps into
 *   DrawOperations); rotation/team data is preserved via the live Building.
 * - Editor tiles are regular Tiles (no EditorTile class): placed blocks with
 *   buildings (cores, …) create real (inert) Buildings so teams serialize.
 * - W8-I1b — no more "@feature.unsupported" toasts:
 *   · Import opens the Java createDialog sub-menu: Import Map (the saved-map
 *     list), Import File (hidden <input type=file .msav> → maps.importMap →
 *     editor.beginEditMap) and Import Image File (.png → Pixmap.fromImage →
 *     MapEditor.beginEditPixmap = Java MapIO.readImage).
 *   · Export opens the Java sub-menu: Export File (.msav download) and
 *     Export Terrain Image (MapIO.writeImage → PNG download).
 *   · Map Info › Rules = CustomRulesDialog functional subset (edits the live
 *     state.rules; save() writes them to the map's "rules" tag exactly like
 *     Java MapEditorDialog.save).
 *   · Map Info › Waves = WaveInfoDialog functional subset (spawn groups with
 *     per-group editors, add/copy/remove, clipboard JSON, random, default).
 *   · Map Info › Locales = MapLocalesDialog functional subset (per-map
 *     translation bundles stored in the "locales" tag, clipboard I/O).
 *   · Map Info › World Processors = MapProcessorsDialog functional subset
 *     (list + rename + code editing + Add placement).
 *   · Map Info › Assets = MapAssetsDialog shell: the Java "@asset.guide"
 *     link opens the datapatches wiki; import/export zip are Java-style
 *     disabled (the data-asset system, state.data, is not ported).
 *   · Sector Generate = SectorGenerateDialog functional subset (planet +
 *     sector + seed): preset sectors load their bundled maps/<planet>/*.msav
 *     (Java world.loadSector); numbered sectors fall back to the port's
 *     noise generator (no planet generators on the web port).
 *   · Edit In-Game remains a Java-style disabled button (the in-game editor
 *     renderer/input is not ported) — grayed, not a toast.
 * - Save uses the real custom-map pipeline (IndexedDB 'maps/' via
 *   maps.saveMap), not localStorage; playtest goes through the shared
 *   MapPlayDialog (same path as Custom Game).
 * - Generating terrain reuses gen/generators.ts generateWorld (random noise
 *   world) instead of the filter-based MapGenerateDialog UI.
 */
import { Core } from '@/game/core';
import { Table } from '@/game/arc/scene/table';
import type { Cell } from '@/game/arc/scene/table';
import { Element, InputListener } from '@/game/arc/scene/element';
import type { InputEvent } from '@/game/arc/scene/element';
import { BaseDialog, Dialog, defaultDialogStyle } from '@/game/arc/scene/dialog';
import type { DialogStyle } from '@/game/arc/scene/dialog';
import type { Scene } from '@/game/arc/scene/scene';
import { settings as sharedSettings } from '@/game/arc/settings';
import type { Settings } from '@/game/arc/settings';
import { Label, TextButton, Button, ImageButton, ScrollPane, ButtonGroup, Image, CheckBox, TextField } from '@/game/arc/scene/widgets';
import type { TextButtonStyle, ButtonStyle, ImageButtonStyle } from '@/game/arc/scene/widgets';
import { TextureRegionDrawable } from '@/game/arc/scene/drawable';
import { Color } from '@/game/arc/graphics/color';
import { Draw, Fill, Lines, ScissorStack } from '@/game/arc/graphics/batch';
import type { SpriteBatch } from '@/game/arc/graphics/batch';
import { Texture } from '@/game/arc/graphics/texture';
import { TextureRegion } from '@/game/arc/graphics/region';
import { Pixmap } from '@/game/arc/graphics/pixmap';
import { KeyCode, KeyCodeNumbers } from '@/game/arc/input/input';
import { requestText } from '@/game/platform/textinput';
import { Mathf, Scl } from '@/game/arc/util/math';
import { Vec2 } from '@/game/arc/util/math';
import { Align } from '@/game/arc/graphics/font';
import { state, GameRules, SpawnGroup, parseArcJson, Gamemode, GamemodeAll, valid as gamemodeValid, hidden as gamemodeHidden } from '@/game/mindustry/core/state';
import type { JsonValue, GameMapInfo } from '@/game/mindustry/core/state';
import { ContentType, content } from '@/game/mindustry/core/content';
import { Team } from '@/game/mindustry/core/teams';
import { world } from '@/game/mindustry/world/world';
import { Tile, airBlock } from '@/game/mindustry/world/tile';
import type { Block } from '@/game/mindustry/world/block';
import { BuildVisibility } from '@/game/mindustry/world/block';
import { MapIO, colorFor, packedMapColor } from '@/game/mindustry/io/mapio';
import { maps, GameMap } from '@/game/mindustry/maps/maps';
import { Fi } from '@/game/arc/files/fi';
import { generateWorld } from '@/game/mindustry/gen/generators';
import { logic } from '@/game/mindustry/game/logic';
import { defaultSpawns, generateSpawns } from '@/game/mindustry/game/waves';
import { Rand } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { Vars, platform } from '@/game/mindustry/core/vars';
import { Events, MapMakeEvent } from '@/game/mindustry/core/events';
import type { UnlockableContent } from '@/game/mindustry/core/content';
import { LogicBuild } from '@/game/mindustry/world/blocks/logicblocks';
import { FloorBlock, OverlayFloorBlock } from '@/game/mindustry/content/blocks-def';
import { mapPlayDialog, pixmapRegion, showConfirmDialog } from './dialogs';
import { campaignPlanets } from './dialogs-campaign';
import { Styles, Pal } from './styles';
import { Icon } from './icons';

// ---------------------------------------------------------------------------
// local helpers (this module must not import ui.ts — see dialogs-mods.ts)
// ---------------------------------------------------------------------------

function bundleGet(key: string, def?: string): string {
  const b = Core.bundle;
  if (b == null) return def ?? key;
  return b.has(key) ? b.get(key) : (def ?? key);
}

function dialogStyle(): DialogStyle | undefined {
  return (Core.scene?.getStyle<DialogStyle>('dialog') ?? defaultDialogStyle()) as DialogStyle;
}

/** Java Vars.mobile — runtime read (MapEditorDialog.java L538/L566-572/L721/L874
 *  branch on the live static; `?device=mobile` must size the editor for touch). */
function isMobile(): boolean { return Vars.mobile; }

/** Local UI.showInfo (UI.java) — centered text + OK. */
function showInfo(info: string): void {
  const dialog = new Dialog('');
  const cell = dialog.cont.margin(15).add(info).width(400).wrap();
  (cell.get() as Label).setAlignment(Align.center, Align.center);
  dialog.cont.button(bundleGet('ok', 'OK'), () => dialog.hide()).size(110, 50).pad(4);
  dialog.closeOnBack();
  dialog.show();
}

/** Local UI.showErrorMessage — same chrome as showInfo. */
function showErrorMessage(message: string): void {
  showInfo(message);
}

/** Local UI.showConfirm (UI.java L578-606) — delegates to the shared 1:1
 *  port in dialogs.ts (BaseDialog chrome, mobile?400:500-wide centered wrap
 *  text, 200x54 Cancel/OK buttons with icons, enter=confirm). The previous
 *  local copy (plain Dialog, 420 text, 130x54 icon-less buttons) was the
 *  broken exit-confirm UI (round-8 item 17). */
function showConfirm(title: string, text: string, onConfirmed: () => void): void {
  showConfirmDialog(title, text, onConfirmed);
}

/** Local UI.showInfoFade (UI.java) — top fading label. */
function showInfoFade(info: string): void {
  const table = new Table();
  table.touchable = 'disabled';
  table.setFillParent(true);
  let life = 7;
  table.update(() => {
    life -= 1 / 60;
    table.color.a = Math.max(0, Math.min(1, life / (7 * 0.15)));
    if (life <= 0) table.remove();
  });
  table.top().add(info);
  Core.scene?.add(table);
}

/** arc Table.button(text, image, style, clicked) — typed-overload helper. */
function textIconButton(
  table: Table, text: string, image: import('@/game/arc/scene/drawable').Drawable | null,
  style: TextButtonStyle, clicked: () => void,
): Cell<TextButton> {
  return (table as unknown as {
    button(t: string, i: import('@/game/arc/scene/drawable').Drawable | null, s: TextButtonStyle, c: () => void): Cell<TextButton>;
  }).button(text, image, style, clicked);
}

/** Lazy content lookups — content is registered during game boot, not import. */
function blockByName(name: string): Block | null {
  return content.getByName<Block>(ContentType.block, name);
}

/** UnlockableContent.localizedName — '<type>.<name>.name' bundle key. */
function contentLocalizedName(c: UnlockableContent, type: 'unit' | 'status' | 'block'): string {
  const key = `${type}.${c.name}.name`;
  const b = Core.bundle;
  if (b != null && b.has(key)) return b.get(key);
  return c.name;
}

/** UnlockableContent.uiIcon as a Drawable. */
function contentIcon(c: UnlockableContent): import('@/game/arc/scene/drawable').Drawable | null {
  const region = Core.atlas?.opt(c.icon());
  return region != null ? new TextureRegionDrawable(region) : null;
}

/** navigator.clipboard.writeText with a manual-copy dialog fallback (W8-I1a pattern). */
async function webCopyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    showInfoFade(bundleGet('copied', 'Copied.'));
  } catch {
    // blocked (HTTP/headless): dialog with the text prefilled
    const dialog = new Dialog(bundleGet('copy.clipboard', 'Copy to Clipboard'), dialogStyle());
    dialog.cont.margin(15);
    const field = new TextField(text);
    dialog.cont.add(field).size(440, 55);
    dialog.cont.row();
    dialog.cont.button(bundleGet('ok', 'OK'), () => dialog.hide()).size(110, 50).pad(4);
    dialog.closeOnBack();
    dialog.show();
  }
}

/** navigator.clipboard.readText with a paste-dialog fallback (W8-I1a pattern). */
function webPasteText(onText: (text: string) => void): void {
  const fallback = (): void => {
    const dialog = new Dialog(bundleGet('load.clipboard', 'Load from Clipboard'), dialogStyle());
    dialog.cont.margin(15);
    const field = new TextField('');
    dialog.cont.add(field).size(440, 55);
    dialog.cont.row();
    dialog.cont.button(bundleGet('cancel', 'Cancel'), () => dialog.hide()).size(110, 50).pad(4);
    dialog.cont.button(bundleGet('ok', 'OK'), () => {
      dialog.hide();
      onText(field.getText());
    }).size(110, 50).pad(4);
    dialog.closeOnBack();
    dialog.show();
  };
  if (typeof navigator !== 'undefined' && navigator.clipboard != null && navigator.clipboard.readText != null) {
    navigator.clipboard.readText().then((t) => {
      if (t.length > 0) onText(t);
      else fallback();
    }).catch(fallback);
  } else {
    fallback();
  }
}

/** Pixmap → PNG bytes via a canvas (arc Fi.writePng equivalent for exports). */
async function pixmapToPngBytes(pixmap: Pixmap): Promise<Uint8Array> {
  const w = pixmap.width, h = pixmap.height;
  const data = new Uint8ClampedArray(w * h * 4);
  const px = pixmap.pixels;
  for (let i = 0; i < px.length; i++) {
    const v = px[i]!;
    data[i * 4] = (v >>> 24) & 0xff;
    data[i * 4 + 1] = (v >>> 16) & 0xff;
    data[i * 4 + 2] = (v >>> 8) & 0xff;
    data[i * 4 + 3] = v & 0xff;
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.putImageData(new ImageData(data, w, h), 0, 0);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
  if (blob == null) throw new Error('PNG encode failed');
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Java MapEditorDialog.createDialog (L457-489) — sub-menu of stacked
 * icon + name + gray-description rows; each row also hides `alsoHide`.
 */
function createMenuDialog(
  title: string,
  rows: Array<{ name: string; description: string; icon: import('@/game/arc/scene/drawable').Drawable | null; run: () => void }>,
  alsoHide?: () => void,
): BaseDialog {
  const dialog = new BaseDialog(title, dialogStyle());
  dialog.cont.defaults().size(360, 90).padBottom(5).padRight(5).padLeft(5);
  for (const row of rows) {
    dialog.cont.button((b) => {
      b.left();
      b.margin(0);
      if (row.icon != null) b.image(row.icon).padLeft(10);
      b.table((t) => {
        t.add(row.name).growX().wrap();
        t.row();
        t.add(row.description).color(Color.gray).growX().wrap();
      }).growX().pad(10).padLeft(5);
    }, Styles.defaultt as unknown as ButtonStyle, () => {
      dialog.hide();
      alsoHide?.();
      row.run();
    }).left();
    dialog.cont.row();
  }
  dialog.addCloseButton();
  return dialog;
}

function blockById(id: number): Block {
  return content.get<Block>(ContentType.block, id);
}

/** UnlockableContent.localizedName — 'block.<name>.name' (bundle fallback). */
function localizedName(block: Block): string {
  const key = `block.${block.name}.name`;
  const b = Core.bundle;
  if (b != null && b.has(key)) return b.get(key);
  return block.name;
}

/** UnlockableContent.uiIcon as a Drawable (atlas 'block-<name>-ui' region). */
function blockIcon(block: Block): import('@/game/arc/scene/drawable').Drawable | null {
  const region = Core.atlas?.opt(block.uiIcon) ?? null;
  return region != null ? new TextureRegionDrawable(region) : null;
}

// ---------------------------------------------------------------------------
// floor/overlay classification — this port's Block.isFloor()/isOverlay() are
// TODO stubs (environment wave), so use the content classes directly
// (Java: isFloor() = instanceof Floor [OverlayFloor extends Floor],
//  isOverlay() = instanceof OverlayFloor)
// ---------------------------------------------------------------------------

function isFloorBlock(block: Block): boolean {
  return block instanceof FloorBlock;
}

function isOverlayBlock(block: Block): boolean {
  return block instanceof OverlayFloorBlock;
}

/** Java Floor.hasSurface(): status == null && !isLiquid. */
function floorHasSurface(floor: Block): boolean {
  const f = floor as Partial<FloorBlock>;
  return f.isLiquid !== true && (f.status === null || f.status === undefined);
}

/** Java Floor.needsSurface (default true — absent on non-Floor blocks). */
function floorNeedsSurface(block: Block): boolean {
  return (block as Partial<FloorBlock>).needsSurface !== false;
}

function floorIsLiquid(block: Block): boolean {
  return (block as Partial<FloorBlock>).isLiquid === true;
}

function floorSupportsOverlay(block: Block): boolean {
  return (block as Partial<FloorBlock>).supportsOverlay === true;
}

function floorIsWallOre(block: Block): boolean {
  return (block as Partial<FloorBlock>).wallOre === true;
}

/** Bresenham2.line (arc.math.geom). */
function bresenham(x1: number, y1: number, x2: number, y2: number, cons: (x: number, y: number) => void): void {
  let x = x1, y = y1;
  const dx = Math.abs(x2 - x1), dy = Math.abs(y2 - y1);
  const sx = x1 < x2 ? 1 : -1, sy = y1 < y2 ? 1 : -1;
  let err = dx - dy;
  cons(x, y);
  for (let i = 0; i < 100000; i++) {
    if (x === x2 && y === y2) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
    cons(x, y);
  }
}

/** Geometry.d8 (arc) — 8-way offsets. */
const D8 = [
  { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }, { x: -1, y: 1 },
  { x: -1, y: 0 }, { x: -1, y: -1 }, { x: 0, y: -1 }, { x: 1, y: -1 },
];

// ---------------------------------------------------------------------------
// undo/redo — snapshot-based port of OperationStack + DrawOperation
// ---------------------------------------------------------------------------

interface TileSnapshot {
  x: number;
  y: number;
  floor: number;
  overlay: number;
  block: number;
  team: number;
  rotation: number;
}

function snapshotOf(tile: Tile): TileSnapshot {
  return {
    x: tile.x, y: tile.y,
    floor: tile.floorID, overlay: tile.overlayID, block: tile.blockID,
    team: tile.build !== null ? tile.build.team.id : -1,
    rotation: tile.build !== null ? tile.build.rotation : 0,
  };
}

class EditorOps {
  private undoStack: TileSnapshot[][] = [];
  private redoStack: TileSnapshot[][] = [];
  private current: Map<number, TileSnapshot> | null = null;

  beginOp(): void {
    this.current = new Map<number, TileSnapshot>();
  }

  /** Records the pre-change state of a tile (first record per op wins). */
  snapshot(tile: Tile): void {
    if (this.current === null || this.current.has(tile.pos())) return;
    this.current.set(tile.pos(), snapshotOf(tile));
  }

  endOp(): void {
    if (this.current !== null && this.current.size > 0) {
      this.undoStack.push([...this.current.values()]);
      if (this.undoStack.length > 100) this.undoStack.shift();
      this.redoStack.length = 0;
    }
    this.current = null;
  }

  clear(): void {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.current = null;
  }

  canUndo(): boolean { return this.undoStack.length > 0; }
  canRedo(): boolean { return this.redoStack.length > 0; }

  undo(apply: (snaps: TileSnapshot[]) => void): void {
    const op = this.undoStack.pop();
    if (op === undefined) return;
    this.redoStack.push(op.map((s) => snapshotOf(editorTile(s.x, s.y))));
    apply(op);
  }

  redo(apply: (snaps: TileSnapshot[]) => void): void {
    const op = this.redoStack.pop();
    if (op === undefined) return;
    this.undoStack.push(op.map((s) => snapshotOf(editorTile(s.x, s.y))));
    apply(op);
  }
}

function editorTile(x: number, y: number): Tile {
  return world.rawTile(x, y);
}

// ---------------------------------------------------------------------------
// MapEditor — port of mindustry.editor.MapEditor
// ---------------------------------------------------------------------------

/** The editor view hook (Java: MapEditor.renderer). */
interface EditorView {
  tileChanged(x: number, y: number): void;
  rebuildAll(): void;
}

class MapEditor {
  static readonly brushSizes = [1, 1.5, 2, 3, 4, 5, 9, 15, 20];

  readonly tags = new Map<string, string>();
  readonly ops = new EditorOps();
  view: EditorView | null = null;

  brushSize = 1;
  rotation = 0;
  drawTeam: Team = Team.sharded;
  showTerrain = true;
  showFloor = true;
  showBuildings = true;

  private drawBlockRef: Block | null = null;

  /** MapEditor.drawBlock (defaults to Blocks.stone). */
  get drawBlock(): Block {
    return this.drawBlockRef ?? blockByName('stone') ?? airBlock();
  }

  set drawBlock(block: Block) {
    this.drawBlockRef = block;
  }

  width(): number { return world.tiles.width; }
  height(): number { return world.tiles.height; }
  tile(x: number, y: number): Tile { return world.rawTile(x, y); }

  /** Wraps every editor tile mutation: undo snapshot + view update. */
  mutate(tile: Tile, fn: (t: Tile) => void): void {
    this.ops.snapshot(tile);
    fn(tile);
    this.view?.tileChanged(tile.x, tile.y);
    // W18-A9 (item 21): Java MapView.resetSaved() fires on every tool edit
    // (MapView.java L94-97 touched / L113-115 dragged / L134-137 line); the
    // port's WIP session snapshot refreshes on the same trigger (debounced,
    // so one brush stroke = one write).
    scheduleWipSnapshot();
  }

  private reset(): void {
    this.ops.clear();
    this.brushSize = 1;
    this.drawBlockRef = blockByName('stone') ?? airBlock();
    this.tags.clear();
  }

  /** MapEditor.beginEdit(width, height) — creates a stone-floored map. */
  beginEdit(width: number, height: number): void {
    this.reset();
    // W18-A9 (item 21): a fresh blank session has no work to lose — drop any
    // WIP snapshot left by an interrupted session (Java: brand-new in-memory
    // map replaces whatever the editor held).
    void clearWipSnapshot();

    const stone = blockByName('stone') ?? airBlock();
    const air = airBlock();

    world.beginMapLoad();
    const tiles = world.resize(width, height);
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) {
        tiles.set(x, y, new Tile(x, y, stone, air, air));
      }
    }
    world.endMapLoad();

    this.view?.rebuildAll();
  }

  /** MapEditor.beginEdit(Map) — loads a map file into the editor. */
  async beginEditMap(map: GameMap): Promise<void> {
    this.reset();
    // W18-A9 (item 21): the session is REPLACED (Open In Editor / Import /
    // sector generate / playtest resume) — the source map is already
    // persisted, so the previous session's snapshot goes; further edits
    // re-snapshot the new session.
    void clearWipSnapshot();
    this.tags.clear();
    for (const [k, v] of map.tags) this.tags.set(k, v);
    if (map.fi !== null) {
      // Java MapEditor.beginEdit (MapEditor.java L58) loads through the
      // editor's OWN plain WorldContext (MapEditor.Context, L26/L412-437) —
      // generation filters NEVER run on editor loads; they only apply to
      // play loads via World.filterContext (World.java L336-338). The port's
      // MapIO.loadMap upgrades world.context to a FilterContext only while
      // !state.isEditor (mapio.ts loadMap gate) — so flag the editor session
      // BEFORE the load to keep the plain context (without this, the first
      // "Open In Editor" after a menu load re-ran the default ore/decoration
      // filters over the saved tiles). The load itself replaces state.rules
      // with the map's saved rules, and the flag is re-set right below.
      state.rules.editor = true;
      await MapIO.loadMap(map.fi, world.context);
    }
    // web-port: keep buildings inert (Java uses EditorTiles that never create
    // buildings; the shown() rules reset only covers fresh maps)
    state.rules.editor = true;
    this.view?.rebuildAll();
  }

  /**
   * MapEditor.beginEdit(Pixmap) — Java L63-69: createTiles(w,h) then
   * MapIO.readImage(pixmap, tiles) (MapIO.java L226-251) with the
   * ColorMapper color→block reverse map (ColorMapper.java: block.mapColor
   * → block, black → air; buildings ignored — images are environment only).
   */
  beginEditPixmap(pixmap: Pixmap): void {
    this.reset();

    const colorMap = new Map<number, Block>();
    for (const block of content.byType(ContentType.block) as Block[]) {
      colorMap.set(packedMapColor(block), block);
    }
    const air = airBlock();
    colorMap.set(0x000000ff, air);

    const width = pixmap.width;
    const height = pixmap.height;
    const stone = blockByName('stone') ?? air;

    world.beginMapLoad();
    const tiles = world.resize(width, height);
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) {
        tiles.set(x, y, new Tile(x, y, stone, air, air));
      }
    }
    for (const tile of tiles) {
      const color = pixmap.get(tile.x, height - 1 - tile.y);
      const block = colorMap.get(color) ?? air;
      // ignore buildings; reading images is only intended for environment tiles
      if (block.hasBuilding()) continue;
      if (isOverlayBlock(block)) {
        tile.setOverlay(block);
      } else if (isFloorBlock(block)) {
        tile.setFloor(block);
      } else if (block.isMultiblock()) {
        tile.setBlock(block, Team.derelict, 0);
      } else {
        tile.setBlock(block);
      }
    }
    world.endMapLoad();

    this.view?.rebuildAll();
    // W18-A9 (item 21): an imported image is unsaved work — snapshot it.
    scheduleWipSnapshot();
  }

  /** Replaces the editor world with a generated noise world (Generate menu). */
  async generate(width: number, height: number): Promise<void> {
    this.reset();
    await generateWorld({ width, height });
    this.view?.rebuildAll();
    // W18-A9 (item 21): generated terrain is unsaved work — snapshot it.
    scheduleWipSnapshot();
  }

  /** Java MapEditor.load wrapper state reset (used by sector generate). */
  resetTagsOnly(): void {
    this.reset();
  }

  /** MapEditor.resize — crops/extends the map around its center. */
  resize(width: number, height: number, shiftX: number, shiftY: number): void {
    this.ops.clear();

    const previous = world.tiles;
    const offsetX = Math.trunc((previous.width - width) / 2) - shiftX;
    const offsetY = Math.trunc((previous.height - height) / 2) - shiftY;

    world.beginMapLoad();
    const tiles = world.resize(width, height);
    const stone = blockByName('stone') ?? airBlock();
    const air = airBlock();

    // Java MapEditor.resize L304-360 REUSES the previous Tile objects, so
    // buildings/teams survive the resize (only x/y + relative configs are
    // re-anchored). The port's fresh-Tile loop dropped them → placed cores
    // became teamless → unplayable maps after resize. W15-P1 (R2 MED#3):
    // two passes — pass 1 bare tiles, pass 2 re-creates CENTER buildings
    // with team+rotation via the same setBlock path drawBlocks uses (a
    // single pass would let later iterations clobber multiblock parts that
    // setBlock had just linked; Java has no such hazard). Direct setBlock,
    // NOT mutate(): Java resize does no undo bookkeeping (clearOp only).
    const reanchor: { x: number; y: number; old: Tile }[] = [];
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) {
        const px = offsetX + x, py = offsetY + y;
        if (previous.in(px, py)) {
          const old = previous.getn(px, py);
          tiles.set(x, y, new Tile(x, y, old.floorID, old.overlayID, old.blockID));
          const build = old.build;
          if (build !== null && build.tile === old && old.block.hasBuilding()) {
            reanchor.push({ x, y, old });
          }
        } else {
          tiles.set(x, y, new Tile(x, y, stone, air, air));
        }
      }
    }
    for (const r of reanchor) {
      const build = r.old.build!;
      tiles.getn(r.x, r.y).setBlock(r.old.block, build.team, build.rotation);
    }
    world.endMapLoad();

    this.view?.rebuildAll();
    // W18-A9 (item 21): a resize crops/extends the map — work — snapshot it.
    scheduleWipSnapshot();
  }

  /** MapEditor.drawBlocksReplace. */
  drawBlocksReplace(x: number, y: number): void {
    this.drawBlocks(x, y, (tile) => tile.blockID !== 0 || isFloorBlock(this.drawBlock));
  }

  /** MapEditor.drawBlocks(x, y). */
  drawBlocks(x: number, y: number): void;
  /** MapEditor.drawBlocks(x, y, tester). */
  drawBlocks(x: number, y: number, tester: (tile: Tile) => boolean): void;
  drawBlocks(x: number, y: number, tester?: (tile: Tile) => boolean): void {
    this.drawBlocksImpl(x, y, false, false, tester ?? (() => true));
  }

  /** MapEditor.drawBlocks(x, y, square, forceOverlay, tester). */
  drawBlocksImpl(x: number, y: number, square: boolean, forceOverlay: boolean, tester: (tile: Tile) => boolean): void {
    const drawBlock = this.drawBlock;

    if (drawBlock.isMultiblock()) {
      x = Mathf.clamp(x, Math.trunc((drawBlock.size - 1) / 2), this.width() - Math.trunc(drawBlock.size / 2) - 1);
      y = Mathf.clamp(y, Math.trunc((drawBlock.size - 1) / 2), this.height() - Math.trunc(drawBlock.size / 2) - 1);
      if (!this.hasOverlap(x, y)) {
        this.mutate(this.tile(x, y), (t) => t.setBlock(drawBlock, this.drawTeam, this.rotation));
      }
      return;
    }

    const isFloor = isFloorBlock(drawBlock) && !drawBlock.isAir();
    const draw = (tile: Tile): void => {
      if (!tester(tile)) return;

      if (isFloor) {
        if (forceOverlay) {
          this.mutate(tile, (t) => t.setOverlay(drawBlock));
        } else if (!(floorIsWallOre(drawBlock) && !tile.block.solid)) {
          this.mutate(tile, (t) => {
            if (isOverlayBlock(drawBlock)) {
              // Java EditorTile.setFloor redirects OverlayFloor to the overlay
              // slot (with the "don't place on liquids" surface check)
              if (floorHasSurface(t.floor) || !floorNeedsSurface(drawBlock)) {
                t.setOverlay(drawBlock);
              }
            } else {
              t.setFloor(drawBlock);
              // Java: clear overlay when the new floor doesn't support it
              if (!isOverlayBlock(t.overlay) && !floorSupportsOverlay(drawBlock)) {
                t.setOverlay(airBlock());
              }
            }
          });
        }
      } else if (!(tile.block.isMultiblock() && !drawBlock.isMultiblock())) {
        this.mutate(tile, (t) => t.setBlock(drawBlock, this.drawTeam, this.rotation));
      }
    };

    if (square) this.drawSquare(x, y, draw);
    else this.drawCircle(x, y, draw);
  }

  /** MapEditor.hasOverlap — multiblock placement overlap check. */
  hasOverlap(x: number, y: number): boolean {
    const drawBlock = this.drawBlock;
    const tile = world.tile(x, y);
    if (tile !== null && tile.isCenter() && tile.block !== drawBlock && tile.block.size === drawBlock.size
      && tile.x === x && tile.y === y) {
      return false;
    }

    const offset = -Math.trunc((drawBlock.size - 1) / 2);
    for (let dx = 0; dx < drawBlock.size; dx++) {
      for (let dy = 0; dy < drawBlock.size; dy++) {
        const other = world.tile(dx + offset + x, dy + offset + y);
        if (other !== null && other.block.isMultiblock()) return true;
      }
    }
    return false;
  }

  /** MapEditor.drawCircle — brush circle (Mathf.within distance check). */
  drawCircle(x: number, y: number, drawer: (tile: Tile) => void): void {
    const clamped = Math.trunc(this.brushSize);
    const radius = this.brushSize - 0.5 + 0.0001;
    for (let rx = -clamped; rx <= clamped; rx++) {
      for (let ry = -clamped; ry <= clamped; ry++) {
        if (rx * rx + ry * ry <= radius * radius) {
          const wx = x + rx, wy = y + ry;
          if (wx < 0 || wy < 0 || wx >= this.width() || wy >= this.height()) continue;
          drawer(this.tile(wx, wy));
        }
      }
    }
  }

  /** MapEditor.drawSquare. */
  drawSquare(x: number, y: number, drawer: (tile: Tile) => void): void {
    const clamped = Math.trunc(this.brushSize);
    for (let rx = -clamped; rx <= clamped; rx++) {
      for (let ry = -clamped; ry <= clamped; ry++) {
        const wx = x + rx, wy = y + ry;
        if (wx < 0 || wy < 0 || wx >= this.width() || wy >= this.height()) continue;
        drawer(this.tile(wx, wy));
      }
    }
  }

  /** MapEditor.addCliffs — static walls → cliffs with rotation data. */
  addCliffs(): void {
    const cliff = blockByName('cliff');
    if (cliff === null) return;

    for (const tile of world.tiles) {
      if (!tile.block.isStatic() || tile.block === cliff) continue;

      let rotation = 0;
      for (let i = 0; i < 8; i++) {
        const other = world.tile(tile.x + D8[i].x, tile.y + D8[i].y);
        if (other !== null && !other.block.isStatic()) rotation |= (1 << i);
      }

      this.mutate(tile, (t) => {
        if (rotation !== 0) t.setBlock(cliff);
        t.data = rotation;
      });
    }

    for (const tile of world.tiles) {
      if (tile.block !== cliff && tile.block.isStatic()) {
        this.mutate(tile, (t) => t.setBlock(airBlock()));
      }
    }
  }
}

/** The global editor singleton (Vars.editor). */
const editor = new MapEditor();

// ---------------------------------------------------------------------------
// W18-A9 (item 21): editor WIP session persistence — web-port adaptation.
//
// Java ground truth (v159.7, read this wave): the editor keeps the map being
// edited IN MEMORY ONLY for as long as the editor Dialog is up. There is no
// autosave and no temp file anywhere (searched backup|autosave|lastmap across
// mindustry/**). Explicit Save (MapEditorDialog.save L395-442 →
// Maps.saveMap → MapIO.writeMap) is the ONLY persistence; Quit goes through
// tryExit (L789-795) which ALWAYS shows the "@editor.unsaved" confirm
// ("Any unsaved changes will be lost") and discards the map on OK; a fresh
// editor open always begins a BLANK 200x200 map (shown() L296-302 — the last
// edited map is NOT restored; re-entry is via the map list's "Open In
// Editor").
//
// Web-port reality: a page reload is the browser equivalent of killing the
// desktop process mid-session — the in-memory editor map dies with it, and
// users (round-11 item 21) reasonably expect a half-finished map to survive.
// Adaptation, mirroring Java's *in-memory session* semantics across reloads:
// · While an editor session is live, its world + tags are snapshotted
//   (debounced after edits) as a regular .msav — the very same format Save
//   uses — into dataDirectory('editor-wip.msav') (NOT maps/, so the map list
//   stays exactly Java's). This is the localStorage-key equivalent the task
//   contract describes, implemented over the port's IndexedDB-backed Fi.
// · Quit-with-confirm deletes the snapshot → "unsaved changes will be lost"
//   stays 1:1 true.
// · Reload-mid-edit keeps the snapshot → the main-menu Editor entry (Java:
//   ui.maps::show, MenuFragment L147/L222) resumes the interrupted session
//   instead of opening the map list — i.e. the editor behaves as if its
//   Dialog had never been closed, which is exactly the Java session model.
//   After a clean Quit the Editor entry opens the map list like Java.
// · "New Map" / "Open In Editor" replace the session (their beginEdit*
//   refreshes the snapshot), like Java's single in-memory session.
// ---------------------------------------------------------------------------

/** Reserved WIP snapshot name (dataDirectory root — outside maps/ and saves/). */
const WIP_FILE_NAME = 'editor-wip.msav';

/** Debounce window for snapshot writes after an edit (ms). */
const WIP_DEBOUNCE_MS = 1000;

let wipTimer: ReturnType<typeof setTimeout> | null = null;
/** Monotonic session token — a beginEdit* bump invalidates queued stale writes. */
let wipEpoch = 0;
/** Serialized write chain (IndexedDB transactions must not interleave). */
let wipWriteChain: Promise<void> = Promise.resolve();

function wipFile(): Fi {
  return Vars.dataDirectory.child(WIP_FILE_NAME);
}

/** Schedules a debounced WIP snapshot write (any editor-session mutation). */
function scheduleWipSnapshot(): void {
  if (wipTimer !== null) clearTimeout(wipTimer);
  wipTimer = setTimeout(() => {
    wipTimer = null;
    void writeWipSnapshot();
  }, WIP_DEBOUNCE_MS);
}

/** WIP snapshot tags — exactly save()'s tag surgery (MapEditorDialog.save
 *  L399-405): current rules JSON (editor/allowEditRules flags stripped) and
 *  no stale width/height (SaveIO.write re-adds live ones, saveio.ts meta). */
function wipTags(): Map<string, string> {
  const tags = new Map(editor.tags);
  const isEditor = state.rules.editor;
  state.rules.editor = false;
  state.rules.allowEditRules = false;
  tags.set('rules', state.rules.toJson());
  state.rules.editor = isEditor;
  tags.delete('width');
  tags.delete('height');
  return tags;
}

/** Writes the WIP snapshot. No-op unless an editor session owns the world
 *  (state.isEditor — false during playtests/menu, so a debounced timer that
 *  fires after Play Test/Quit can never snapshot the wrong world). */
async function writeWipSnapshot(): Promise<void> {
  if (!state.isEditor) return;
  const epoch = wipEpoch;
  const tags = wipTags();
  wipWriteChain = wipWriteChain.then(async () => {
    if (epoch !== wipEpoch || !state.isEditor) return; // stale / session ended
    try {
      await MapIO.writeMap(wipFile(), tags, false);
    } catch (e) {
      console.warn('[editor] WIP snapshot write failed', e);
    }
  });
  await wipWriteChain;
}

/** Deletes the WIP snapshot (Java tryExit semantics: quit discards). Also
 *  cancels any pending debounced write so a late timer can't resurrect it. */
async function clearWipSnapshot(): Promise<void> {
  wipEpoch++;
  if (wipTimer !== null) {
    clearTimeout(wipTimer);
    wipTimer = null;
  }
  try {
    await wipFile().delete();
  } catch {
    // absent file / storage hiccup — nothing to do
  }
}

/** Whether an interrupted editor session is resumable. */
async function hasWipSnapshot(): Promise<boolean> {
  try {
    return await wipFile().exists();
  } catch {
    return false;
  }
}

/** Single-flight guard for tryResumeEditorSession (Editor button double-tap). */
let wipResumeFlight: Promise<boolean> | null = null;

/**
 * Resumes an interrupted editor session (page reload mid-edit) — the web
 * equivalent of Java's still-open editor Dialog. Loads the WIP .msav through
 * the SAME beginEditMap path "Open In Editor" uses (tags + tiles + rules),
 * then shows the editor. Returns false (and removes a corrupt snapshot) when
 * there is nothing to resume, so the caller falls back to the map list.
 */
function tryResumeEditorSession(): Promise<boolean> {
  if (wipResumeFlight === null) {
    wipResumeFlight = (async () => {
      try {
        if (!state.isMenu) return false; // only the main-menu Editor entry
        if (editorInstance !== null && editorInstance.isShown()) return false;
        if (!(await hasWipSnapshot())) return false;
        const info = await MapIO.createMap(wipFile(), true);
        const map = GameMap.fromInfo(info);
        if (map.width <= 0 || map.height <= 0) return false; // not map-shaped
        // beginEditMap quietly (no "@editor.errorload" dialog for a WIP that
        // is simply gone stale): load, mark shownWithMap, show.
        await editorDialog().beginEditMap(map, true);
        // session live again — keep tracking it
        wipEpoch++;
        scheduleWipSnapshot();
        return true;
      } catch (e) {
        console.warn('[editor] WIP resume failed', e);
        await clearWipSnapshot();
        return false;
      } finally {
        wipResumeFlight = null;
      }
    })();
  }
  return wipResumeFlight;
}

// W18-A9: a reload within the debounce window would otherwise drop the last
// edit stroke. pagehide / visibilitychange(hidden) fire while the page is
// still alive — flush the pending write best-effort (an interrupted IndexedDB
// transaction simply leaves the previous snapshot, never a corrupt one).
if (typeof window !== 'undefined') {
  const flushWipSnapshot = (): void => {
    if (wipTimer === null) return;
    clearTimeout(wipTimer);
    wipTimer = null;
    void writeWipSnapshot();
  };
  window.addEventListener('pagehide', flushWipSnapshot);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) flushWipSnapshot();
    });
  }
}

// ---------------------------------------------------------------------------
// EditorTool — port of mindustry.editor.EditorTool
// ---------------------------------------------------------------------------

type EditorToolName = 'zoom' | 'pick' | 'line' | 'pencil' | 'eraser' | 'fill' | 'spray';

interface EditorToolDef {
  readonly name: EditorToolName;
  key: KeyCode;
  readonly altModes: readonly string[];
  mode: number;
  readonly edit: boolean;
  readonly draggable: boolean;
  touched(x: number, y: number): void;
  touchedLine(x1: number, y1: number, x2: number, y2: number): void;
  fill?(x: number, y: number, replace: boolean, tester: (t: Tile) => boolean, filler: (t: Tile) => void): void;
}

const SPRAY_CHANCE = 0.012;

/** EditorTool.fill — span-based flood fill (arc IntSeq stack port). */
function floodFill(x: number, y: number, replace: boolean, tester: (t: Tile) => boolean, filler: (t: Tile) => void): void {
  const width = editor.width(), height = editor.height();

  if (replace) {
    for (let cx = 0; cx < width; cx++) {
      for (let cy = 0; cy < height; cy++) {
        const tile = editor.tile(cx, cy);
        if (tester(tile)) filler(tile);
      }
    }
    return;
  }

  const stack: number[] = [];
  const pack = (px: number, py: number): number => py * width + px;
  stack.push(pack(x, y));

  while (stack.length > 0 && stack.length < width * height) {
    const popped = stack.pop()!;
    let x1 = popped % width;
    const py = Math.trunc(popped / width);

    while (x1 >= 0 && tester(editor.tile(x1, py))) x1--;
    x1++;
    let spanAbove = false, spanBelow = false;
    while (x1 < width && tester(editor.tile(x1, py))) {
      filler(editor.tile(x1, py));

      if (!spanAbove && py > 0 && tester(editor.tile(x1, py - 1))) {
        stack.push(pack(x1, py - 1));
        spanAbove = true;
      } else if (spanAbove && !tester(editor.tile(x1, py - 1))) {
        spanAbove = false;
      }

      if (!spanBelow && py < height - 1 && tester(editor.tile(x1, py + 1))) {
        stack.push(pack(x1, py + 1));
        spanBelow = true;
      } else if (spanBelow && py < height - 1 && !tester(editor.tile(x1, py + 1))) {
        spanBelow = false;
      }
      x1++;
    }
  }
}

const toolDefs: Record<EditorToolName, EditorToolDef> = {
  zoom: {
    name: 'zoom', key: KeyCode.v, altModes: [], mode: -1, edit: false, draggable: false,
    touched() { /* no canvas changes */ },
    touchedLine() { /* no canvas changes */ },
  },
  pick: {
    name: 'pick', key: KeyCode.i, altModes: [], mode: -1, edit: false, draggable: false,
    touched(x, y) {
      if (!world.tiles.in(x, y)) return;
      const tile = editor.tile(x, y);
      editor.drawBlock = tile.block.isAir() || !tile.block.inEditor
        ? (tile.overlay.isAir() ? tile.floor : tile.overlay)
        : tile.block;
      // Block.editorPicked(tile) — block config, not ported
    },
    touchedLine() { /* noop */ },
  },
  line: {
    name: 'line', key: KeyCode.l, altModes: ['replace', 'orthogonal'], mode: -1, edit: false, draggable: false,
    touched() { /* lines are applied via touchedLine */ },
    touchedLine(x1, y1, x2, y2) {
      // straight mode
      if (this.mode === 1) {
        if (Math.abs(x2 - x1) > Math.abs(y2 - y1)) y2 = y1;
        else x2 = x1;
      }
      bresenham(x1, y1, x2, y2, (x, y) => {
        if (this.mode === 0) editor.drawBlocksReplace(x, y);
        else editor.drawBlocks(x, y);
      });
    },
  },
  pencil: {
    name: 'pencil', key: KeyCode.b, altModes: ['replace', 'square', 'drawteams', 'underliquid'], mode: -1, edit: true, draggable: true,
    touched(x, y) {
      if (this.mode === -1) {
        editor.drawBlocks(x, y);
      } else if (this.mode === 0) {
        editor.drawBlocksReplace(x, y);
      } else if (this.mode === 1) {
        editor.drawBlocksImpl(x, y, true, false, () => true);
      } else if (this.mode === 2) {
        editor.drawCircle(x, y, (tile) => editor.mutate(tile, (t) => t.setTeam(editor.drawTeam)));
      } else if (this.mode === 3 && !(isFloorBlock(editor.drawBlock) && floorIsLiquid(editor.drawBlock))) {
        editor.drawBlocksImpl(x, y, false, true, (tile) => floorIsLiquid(tile.floor));
      }
    },
    touchedLine() { /* noop */ },
  },
  eraser: {
    name: 'eraser', key: KeyCode.e, altModes: ['eraseores'], mode: -1, edit: true, draggable: true,
    touched(x, y) {
      editor.drawCircle(x, y, (tile) => {
        if (this.mode === -1) {
          editor.mutate(tile, (t) => t.remove());
        } else if (this.mode === 0) {
          editor.mutate(tile, (t) => t.clearOverlay());
        }
      });
    },
    touchedLine() { /* noop */ },
  },
  fill: {
    name: 'fill', key: KeyCode.g, altModes: ['replaceall', 'fillteams', 'fillerase', 'fillcliffs', 'fillunderliquid'], mode: -1, edit: true, draggable: false,
    touched(x, y) {
      if (!world.tiles.in(x, y)) return;
      const tile = editor.tile(x, y);

      const drawBlock = editor.drawBlock;
      if (drawBlock.isMultiblock() && (this.mode === 0 || this.mode === -1)) {
        toolDefs.pencil.touched(x, y);
        return;
      }

      if (this.mode === 0 || this.mode === -1) {
        if (tile.block.isMultiblock()) return;

        let tester: (t: Tile) => boolean;
        let setter: (t: Tile) => void;

        if (isOverlayBlock(drawBlock)) {
          const dest = tile.overlay;
          if (dest === drawBlock) return;
          tester = (t) => t.overlay === dest && (floorHasSurface(t.floor) || !floorNeedsSurface(t.floor));
          setter = (t) => editor.mutate(t, (tt) => tt.setOverlay(drawBlock));
        } else if (isFloorBlock(drawBlock)) {
          const dest = tile.floor;
          if (dest === drawBlock) return;
          tester = (t) => t.floor === dest;
          setter = (t) => editor.mutate(t, (tt) => {
            tt.setFloor(drawBlock);
            if (!isOverlayBlock(tt.overlay) && !floorSupportsOverlay(drawBlock)) {
              tt.setOverlay(airBlock());
            }
          });
        } else {
          const dest = tile.block;
          if (dest === drawBlock) return;
          tester = (t) => t.block === dest;
          // Java: EditorTool.java L146 — `t.setBlock(editor.drawBlock,
          // editor.drawTeam)` → rotation 0 (fill never inherits the editor
          // rotation; rotated blocks come out unrotated).
          setter = (t) => editor.mutate(t, (tt) => tt.setBlock(drawBlock, editor.drawTeam));
        }

        floodFill(x, y, this.mode === 0, tester, setter);
      } else if (this.mode === 1) { // team fill
        if (tile.synthetic()) {
          const dest = tile.getTeamID();
          if (dest === editor.drawTeam.id) return;
          floodFill(x, y, true,
            (t) => t.getTeamID() === dest && t.synthetic(),
            (t) => editor.mutate(t, (tt) => tt.setTeam(editor.drawTeam)));
        }
      } else if (this.mode === 2) { // erase fill
        let tester: ((t: Tile) => boolean) | null = null;
        let setter: ((t: Tile) => void) | null = null;

        if (!tile.block.isAir()) {
          const dest = tile.block;
          tester = (t) => t.block === dest;
          setter = (t) => editor.mutate(t, (tt) => tt.setBlock(airBlock()));
        } else if (!tile.overlay.isAir()) {
          const dest = tile.overlay;
          tester = (t) => t.overlay === dest;
          setter = (t) => editor.mutate(t, (tt) => tt.setOverlay(airBlock()));
        }

        if (tester !== null && setter !== null) floodFill(x, y, false, tester, setter);
      } else if (this.mode === 3) { // cliff fill
        const cliff = blockByName('cliff');
        if (cliff === null || !tile.block.isStatic() || tile.block === cliff) return;
        const wasStatic = new Set<number>();
        floodFill(x, y, false,
          (t) => t.block.isStatic() && t.block !== cliff,
          (t) => {
            let rotation = 0;
            for (let i = 0; i < 8; i++) {
              const other = world.tile(t.x + D8[i].x, t.y + D8[i].y);
              if (other !== null && !other.block.isStatic() && !wasStatic.has(other.array())) {
                rotation |= (1 << i);
              }
            }
            editor.mutate(t, (tt) => {
              if (rotation !== 0) tt.setBlock(cliff);
              else {
                tt.setBlock(airBlock());
                wasStatic.add(tt.array());
              }
              tt.data = rotation;
            });
          });
      } else if (this.mode === 4) { // fill under liquid
        if (isFloorBlock(drawBlock) && !floorIsLiquid(drawBlock)) {
          if (!floorIsLiquid(tile.floor)) return;

          const dest = tile.floor;
          const destOverlay = tile.overlay;
          floodFill(x, y, false,
            (t) => t.floor === dest && t.overlay === destOverlay,
            (t) => {
              if (t.overlay !== drawBlock) editor.mutate(t, (tt) => tt.setOverlay(drawBlock));
            });
        }
      }
    },
    fill(x: number, y: number, replace: boolean, tester: (t: Tile) => boolean, filler: (t: Tile) => void): void {
      floodFill(x, y, replace, tester, filler);
    },
    touchedLine() { /* noop */ },
  },
  spray: {
    name: 'spray', key: KeyCode.r, altModes: ['replace'], mode: -1, edit: true, draggable: true,
    touched(x, y) {
      const drawBlock = editor.drawBlock;
      // floor spray (EditorTile.setFloor redirects overlays to the overlay slot)
      if (isFloorBlock(drawBlock)) {
        editor.drawCircle(x, y, (tile) => {
          if (Math.random() < SPRAY_CHANCE) {
            editor.mutate(tile, (t) => {
              if (isOverlayBlock(drawBlock)) {
                if (floorHasSurface(t.floor) || !floorNeedsSurface(drawBlock)) t.setOverlay(drawBlock);
              } else {
                t.setFloor(drawBlock);
              }
            });
          }
        });
      } else if (this.mode === 0) {
        editor.drawBlocks(x, y, (tile) => Math.random() < SPRAY_CHANCE && !tile.block.isAir());
      } else {
        editor.drawBlocks(x, y, () => Math.random() < SPRAY_CHANCE);
      }
    },
    touchedLine() { /* noop */ },
  },
};

/** EditorTool.all — enum order (zoom, pick, line, pencil, eraser, fill, spray). */
const EditorToolAll: EditorToolDef[] = [
  toolDefs.zoom, toolDefs.pick, toolDefs.line, toolDefs.pencil,
  toolDefs.eraser, toolDefs.fill, toolDefs.spray,
];

// ---------------------------------------------------------------------------
// MapView — basic port of mindustry.editor.MapView (rendering + input)
// ---------------------------------------------------------------------------

// Java: mindustry/graphics/Pal.java L32/L86 — bulletYellowBack = "f9c27a",
// remove = "e55454". (Same inline-constant approach as the mode indicator
// label below; the shared Pal object in styles.ts is kept untouched.)
const PAL_BULLET_YELLOW_BACK = new Color().setHex('#f9c27a');
const PAL_REMOVE = new Color().setHex('#e55454');

/**
 * arc Geometry.pixelCircle (arc/math/geom/Geometry.java L160-207): outlines
 * the "solid" cells of a pixelated circle as an ordered edge path. Cells are
 * encoded as `x + y * (size + 1)` (never negative for the brush checkers —
 * the solid region is centered at ~(index,index), far from the -1 border
 * rows, so the Java int-% decode quirk for negatives never triggers).
 * Returns flat [x,y,...] pairs in tile units, offset by -size/2.
 */
function pixelCircle(index: number, checker: (index: number, x: number, y: number) => boolean): number[] {
  const size = Math.trunc(index * 2);
  const ints: number[] = [];

  // add edges (bottom left corner) — Geometry.java L165-172
  for (let x = -1; x < size + 1; x++) {
    for (let y = -1; y < size + 1; y++) {
      if ((checker(index, x, y) || checker(index, x - 1, y) || checker(index, x, y - 1) || checker(index, x - 1, y - 1)) &&
        !(checker(index, x, y) && checker(index, x - 1, y) && checker(index, x, y - 1) && checker(index, x - 1, y - 1))) {
        ints.push(x + y * (size + 1));
      }
    }
  }

  const path: number[] = [];

  // size = 3 needs special sorting due to conflicts — Geometry.java L177-184:
  // sort by `Angles.angle(px, py, index, index)` (Angles.java L56-60) — the
  // angle of the point→center vector in degrees; arc atan2(x, y) is JS
  // atan2(y, x), and arc radDeg (180/π) == the port's Mathf.degRad.
  if (size === 3) {
    const angleOf = (i: number): number => {
      let ang = Math.atan2(index - Math.trunc(i / (size + 1)), index - (i % (size + 1))) * Mathf.degRad;
      if (ang < 0) ang += 360;
      return ang;
    };
    const boxed = ints.slice().sort((a, b) => angleOf(a) - angleOf(b));
    ints.length = 0;
    ints.push(...boxed);
  }

  let cindex = 0;
  while (ints.length > 0) {
    const x = ints[cindex] % (size + 1);
    const y = Math.trunc(ints[cindex] / (size + 1));
    path.push(x - Math.trunc(size / 2), y - Math.trunc(size / 2));
    ints.splice(cindex, 1);

    // find nearby edge — Geometry.java L194-203 (non-diagonal neighbor)
    for (let i = 0; i < ints.length; i++) {
      const x2 = ints[i] % (size + 1);
      const y2 = Math.trunc(ints[i] / (size + 1));
      if (Math.abs(x2 - x) <= 1 && Math.abs(y2 - y) <= 1 &&
        !(Math.abs(x2 - x) === 1 && Math.abs(y2 - y) === 1)) {
        cindex = i;
        break;
      }
    }
  }

  return path;
}

// Java: MapView.java L28/L38-42 — one precomputed brush outline per brush
// size, built once in the constructor with the editor's distance checker
// `dst(x, y, index - mod, index - mod) <= size - 0.5f`.
const brushPolygons: number[][] = MapEditor.brushSizes.map((size) => {
  const mod = size % 1;
  return pixelCircle(size, (index, x, y) => Mathf.dst(x, y, index - mod, index - mod) <= size - 0.5);
});

/**
 * arc Lines.poly(Vec2[] vertices, float offsetx, float offsety, float scl)
 * (arc/graphics/g2d/Lines.java L383-389): stroke a precomputed vertex path.
 * The brush polygons are stored in Java's y-up tile space, so vy is negated
 * for this scene's y-down axis (game tile row y=0 renders at the bottom).
 */
function brushPoly(verts: number[], ox: number, oy: number, scl: number): void {
  const n = verts.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    Lines.line(
      ox + verts[i * 2] * scl, oy - verts[i * 2 + 1] * scl,
      ox + verts[j * 2] * scl, oy - verts[j * 2 + 1] * scl,
    );
  }
}

class MapView extends Element {
  // Java MapView.java L21/L24: `EditorTool tool = EditorTool.zoom` and
  // `private boolean grid = false` — the editor opens in pan/zoom mode with
  // no grid; the pencil must be selected (or a palette block clicked after
  // switching) before the first click draws anything.
  private tool: EditorToolDef = toolDefs.zoom;
  private gridOn = false;

  /** Java MapView.lastTool — restored when shift/alt is released (L186/L193). */
  private lastTool: EditorToolDef | null = null;

  /** Java MapView.zoom (L25) — view zoom multiplier, clamped to [0.2, 20]
   *  by clampZoom (MapView.java L200-203). The pixel-per-tile scale is
   *  DERIVED, never stored: `zoom * min(width, height) / editor.width()`
   *  (MapView.java L285), so it tracks element resizes like Java's inline
   *  computation. */
  private zoom = 1;

  /** Java MapView.java L285: pixels per tile (zoom × min element dimension
   *  ÷ map width). */
  private get scale(): number {
    const w = editor.width();
    return w === 0 ? 1 : (this.zoom * Math.min(this.getWidth(), this.getHeight())) / w;
  }

  /** tile coordinates at the view center. */
  private offx = 100;
  private offy = 100;

  private hoverX = -1;
  private hoverY = -1;
  private lastX = -1;
  private lastY = -1;

  private stroking = false;
  private erasing = false;
  private panning = false;
  private panLastX = 0;
  private panLastY = 0;

  /** line tool anchor (Java startx/starty). These CAN be negative — a
   *  stroke may start outside the map (trunc projection) — so a separate
   *  flag tracks whether a line stroke is in progress (Java has no sentinel;
   *  touchUp simply checks `tool == line`). */
  private lineX = 0;
  private lineY = 0;
  private lineStroking = false;

  // rendering state
  private pixmap: Pixmap | null = null;
  private canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  private ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
  private texture: Texture | null = null;
  private region: TextureRegion | null = null;
  private dirtyFull = true;
  private dirtyTiles: number[] = [];

  constructor() {
    super();
    this.touchable = 'enabled';
    this.addListener(new MapViewInput(this));
    this.update(() => {
      this.flushDirty();

      // Java MapView.act L179-186: WASD pans the view when no TextField is
      // focused (or L-Ctrl is not held) — offset speed 15px/s scaled by the
      // current zoom. moveX = Axis(a, d), moveY = Axis(s, w) (Binding.java
      // L10-11): a=-1/d=+1, s=-1/w=+1; in this y-down port the content
      // follows the same screen direction as Java's y-up offsets.
      const scene = Core.scene;
      const input = Core.input;
      if (scene !== null && input !== null &&
        (scene.getKeyboardFocus() === null || (!scene.hasField() && !input.keyDown(KeyCode.controlLeft)))) {
        const ax = (input.keyDown(KeyCode.d) ? 1 : 0) - (input.keyDown(KeyCode.a) ? 1 : 0);
        const ay = (input.keyDown(KeyCode.w) ? 1 : 0) - (input.keyDown(KeyCode.s) ? 1 : 0);
        // Java: offsetx -= ax*15*delta/zoom (element-px units); the port's
        // offsets are tile units, so divide by px-per-tile instead.
        this.offx += (ax * 15 * Time.delta) / this.scale;
        this.offy += (ay * 15 * Time.delta) / this.scale;
      }

      // Java MapView.act L187-195: hold shift/alt → temporary pick tool,
      // release → restore (W15-P2, R2 MED#5).
      if (input !== null && (input.keyTap(KeyCode.shiftLeft) || input.keyTap(KeyCode.altLeft))) {
        this.lastTool = this.tool;
        this.tool = toolDefs.pick;
      }
      if (input !== null && (input.keyRelease(KeyCode.shiftLeft) || input.keyRelease(KeyCode.altLeft)) && this.lastTool !== null) {
        this.tool = this.lastTool;
        this.lastTool = null;
      }
    });
    editor.view = this;
  }

  setTool(tool: EditorToolDef): void { this.tool = tool; }
  getTool(): EditorToolDef { return this.tool; }
  isGrid(): boolean { return this.gridOn; }
  setGrid(grid: boolean): void { this.gridOn = grid; }

  /** MapView.center (L165-168) — zeroes the pan offsets only; Java never
   *  resets zoom here (the field persists for the singleton view). The
   *  equivalent tile-space offset for "centered" is the map's middle tile. */
  center(): void {
    this.offx = editor.width() / 2;
    this.offy = editor.height() / 2;
  }

  // -- coordinate helpers (screen px, local to this element; the UI scene is
  //    y-down: (0,0) top-left, y grows downward) --------------------------

  private sx(tx: number): number { return (tx - this.offx) * this.scale + this.getWidth() / 2; }
  private sy(ty: number): number { return this.getHeight() / 2 - (ty - this.offy) * this.scale; }

  // Java MapView.project (L204-216): mouse → tile. Even-sized multiblock
  // draw blocks shift the pick by half a tile (so the N×N square centers on
  // the cursor) unless the effective tool is the eraser — note Java's
  // `(int)` TRUNCATES toward zero (x∈(-1,0) → tile 0), unlike Math.floor.
  private project(px: number, py: number): [number, number] {
    const x = (px - this.getWidth() / 2) / this.scale + this.offx;
    const y = (this.getHeight() / 2 - py) / this.scale + this.offy;
    // right/middle click temporarily swaps the tool (eraser/zoom) — the
    // Java project() reads the swapped `tool` field (MapView.java L75-83).
    const tool = this.erasing ? toolDefs.eraser : (this.panning ? toolDefs.zoom : this.tool);
    if (editor.drawBlock.size % 2 === 0 && tool !== toolDefs.eraser) {
      return [Math.trunc(x - 0.5), Math.trunc(y - 0.5)];
    }
    return [Math.trunc(x), Math.trunc(y)];
  }

  // -- EditorView hooks ------------------------------------------------------

  tileChanged(x: number, y: number): void {
    const pix = this.pixmap;
    if (pix === null) return;
    const tile = world.tiles.in(x, y) ? world.rawTile(x, y) : null;
    if (tile === null) return;
    const color = colorFor(tile.block, tile.floor, tile.overlay, tile.getTeam());
    pix.set(x, pix.height - 1 - y, color);
    this.dirtyTiles.push(y * pix.width + x);
  }

  rebuildAll(): void {
    const tiles = world.tiles;
    if (tiles.width === 0 || tiles.height === 0) {
      this.pixmap = null;
      this.texture = null;
      this.region = null;
      this.dirtyFull = true;
      return;
    }
    // REUSE MapIO.generatePreview — renders tile colors into a pixmap
    this.pixmap = MapIO.generatePreviewFromTiles(tiles);

    if (typeof OffscreenCanvas !== 'undefined') {
      this.canvas = new OffscreenCanvas(this.pixmap.width, this.pixmap.height);
    } else {
      const c = document.createElement('canvas');
      c.width = this.pixmap.width;
      c.height = this.pixmap.height;
      this.canvas = c;
    }
    this.ctx = this.canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    this.ctx?.putImageData(this.pixmap.toImageData(), 0, 0);

    this.dirtyFull = true;
    this.dirtyTiles.length = 0;
    this.center();
  }

  // -- texture management -----------------------------------------------------

  private flushDirty(): void {
    const gl = (Draw.batch as { gl?: { raw: WebGL2RenderingContext | null } } | null)?.gl?.raw ?? null;
    if (gl == null || this.canvas == null) return;

    if (this.dirtyFull) {
      this.texture?.dispose();
      this.texture = Texture.fromImage(gl, this.canvas as unknown as TexImageSource, {
        minFilter: 'nearest',
        magFilter: 'nearest',
      });
      const region = new TextureRegion();
      region.texture = this.texture;
      region.u = 0; region.v = 0; region.u2 = 1; region.v2 = 1;
      region.width = this.texture.width;
      region.height = this.texture.height;
      this.region = region;
      this.dirtyFull = false;
      this.dirtyTiles.length = 0;
      return;
    }

    if (this.texture === null || this.region === null || this.dirtyTiles.length === 0) return;

    // per-tile subimage upload; the pixmap is stored y-flipped so the double
    // flip (FLIP_Y upload) cancels out: tile (x,y) lives at texel (x,y)
    const pix = this.pixmap!;
    gl.bindTexture(gl.TEXTURE_2D, this.texture.glTexture);
    for (const pos of this.dirtyTiles) {
      const x = pos % pix.width;
      const y = Math.trunc(pos / pix.width);
      const color = pix.get(x, y);
      const data = new Uint8Array([(color >>> 24) & 0xff, (color >>> 16) & 0xff, (color >>> 8) & 0xff, color & 0xff]);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, data);
    }
    this.dirtyTiles.length = 0;
  }

  // -- drawing ------------------------------------------------------------------

  draw(batch: SpriteBatch): void {
    this.validate();

    const tiles = world.tiles;
    if (tiles.width === 0 || tiles.height === 0) return;
    if (this.region === null) return;

    const prev = Draw.getColor();

    // Java: MapView.java L247-249 + L328 — the entire map view render is
    // clipped to the element bounds (ScissorStack.push(rect.set(x, y, width,
    // height))), so a zoomed-in map quad never overflows into the tool/block
    // columns; a failed push (zero clip area) skips drawing entirely.
    const stageOrigin = this.localToStageCoordinates(new Vec2(0, 0));
    if (!ScissorStack.push(stageOrigin.x, stageOrigin.y, this.getWidth(), this.getHeight())) {
      Draw.color(prev);
      return;
    }

    // map quad — the FLIP_Y-uploaded texture puts tile y=0 at the quad's
    // bottom edge, so draw from the map's top edge (y-down scene coords)
    const left = this.x + this.sx(0);
    const top = this.y + this.sy(tiles.height);
    const mw = tiles.width * this.scale;
    const mh = tiles.height * this.scale;
    const centerX = left + mw / 2;
    const centerY = top + mh / 2;

    // Java MapView.java L251-253: Pal.remove 2px outline 1px outside the map,
    // drawn BEFORE the map quad so the texture covers the inner half of the
    // stroke (leaves a ~1px red rim around the map).
    Draw.color(PAL_REMOVE);
    Lines.stroke(2);
    Lines.rect(left - 1, top - 1, mw + 2, mh + 2);

    // Java MapView.java L254-255 (editor.renderer.draw + Draw.reset())
    Draw.color(1, 1, 1, 1);
    batch.draw(this.region, left, top, mw, mh);

    // Java MapView.java L257-275 + mindustry/ui/GridImage.java L15-32: the
    // tile grid — Color.gray 2px bars on tile boundaries; when a tile is
    // narrower than 10px the lines skip tiles so consecutive lines stay
    // >=10px apart (jumpx = max(10, xspace) / xspace, truncated).
    if (this.gridOn) {
      Draw.color(Color.gray);
      const xspace = mw / tiles.width;
      const yspace = mh / tiles.height;
      const jumpx = Math.trunc(Math.max(10, xspace) / xspace);
      const jumpy = Math.trunc(Math.max(10, yspace) / yspace);
      for (let gx = 0; gx <= tiles.width; gx += jumpx) {
        // GridImage.java L26: vertical 2px bar, bottom-anchored in Java's
        // y-up space — from 1px BELOW the map's bottom edge to 1px inside
        // the top edge (the last bar gains +1 height so it ends flush with
        // the top). Converted to this y-down scene: y = top+1 (last: top),
        // height mh (last: mh+1) → the bar pokes 1px out the BOTTOM edge.
        const lastV = gx === tiles.width;
        Fill.crect(Math.trunc(left + xspace * gx - 1), top + (lastV ? 0 : 1), 2, mh + (lastV ? 1 : 0));
      }
      for (let gy = 0; gy <= tiles.height; gy += jumpy) {
        // GridImage.java L30: horizontal 2px bar on the tile row boundary
        // (sy counts rows bottom-up: row gy=0 is the map's bottom edge)
        Fill.crect(left - 1, Math.trunc(this.y + this.sy(gy) - 1), mw, 2);
      }

      // Java MapView.java L262-267: quarter-point guides (bulletYellowBack).
      Lines.stroke(2);
      Draw.color(PAL_BULLET_YELLOW_BACK);
      Lines.line(left, centerY - mh / 4, left + mw, centerY - mh / 4);
      Lines.line(left + mw / 4, top, left + mw / 4, top + mh);
      Lines.line(left, centerY + mh / 4, left + mw, centerY + mh / 4);
      Lines.line(left + (3 * mw) / 4, top, left + (3 * mw) / 4, top + mh);

      // Java MapView.java L269-272: center cross (accent, thicker).
      Lines.stroke(3);
      Draw.color(Pal.accent);
      Lines.line(left, centerY, left + mw, centerY);
      Lines.line(centerX, top, centerX, top + mh);

      // Java MapView.java L274 Draw.reset()
      Draw.color(1, 1, 1, 1);
    }

    // Java MapView.java L277-283: brush index into the precomputed polygons.
    let index = 0;
    for (let i = 0; i < MapEditor.brushSizes.length; i++) {
      if (editor.brushSize === MapEditor.brushSizes[i]) {
        index = i;
        break;
      }
    }

    // Java MapView.java L285: scaling = zoom * min(width, height) /
    // editor.width() — pixels per tile (== this.scale here).
    const scaling = this.scale;

    // Java MapView.java L75-83: right/middle click temporarily swaps the tool
    // to eraser/zoom until release — mirrored with the erasing/panning flags
    // so the preview shows the right shape.
    const tool = this.erasing ? toolDefs.eraser : (this.panning ? toolDefs.zoom : this.tool);
    const drawing = this.stroking;

    // Java MapView.java L287-321: brush/block previews (accent outline).
    Draw.color(Pal.accent);
    Lines.stroke(Scl.sclx(2));

    const drawBlock = editor.drawBlock;
    if ((!drawBlock.isMultiblock() || tool === toolDefs.eraser) && tool !== toolDefs.fill) {
      if (tool === toolDefs.line && drawing) {
        // Java MapView.java L291-298: line tool — brush outline at the stroke
        // anchor and at the (orthogonally snapped) cursor.
        brushPoly(brushPolygons[index], this.x + this.sx(this.lineX), this.y + this.sy(this.lineY), scaling);
        brushPoly(brushPolygons[index], this.x + this.sx(this.hoverX), this.y + this.sy(this.hoverY), scaling);
      }

      if ((tool.edit || (tool === toolDefs.line && !drawing)) && (!isMobile() || drawing)) {
        // Java MapView.java L301-309: brush outline at the cursor tile —
        // pencil "square" mode draws a square sized to the brush instead.
        if (tool === toolDefs.pencil && tool.mode === 1) {
          Lines.square(
            this.x + this.sx(this.hoverX) + scaling / 2,
            this.y + this.sy(this.hoverY) - scaling / 2,
            scaling * ((editor.brushSize === 1.5 ? 1 : editor.brushSize) + 0.5),
          );
        } else {
          brushPoly(brushPolygons[index], this.x + this.sx(this.hoverX), this.y + this.sy(this.hoverY), scaling);
        }
      }
    } else {
      if ((tool.edit || tool === toolDefs.line) && (!isMobile() || drawing)) {
        // Java MapView.java L312-320: multiblock — square outline centered on
        // the tile (shifted half a tile for even sizes).
        const offset = drawBlock.size % 2 === 0 ? scaling / 2 : 0;
        Lines.square(
          this.x + this.sx(this.hoverX) + scaling / 2 + offset,
          this.y + this.sy(this.hoverY) - scaling / 2 - offset,
          (scaling * drawBlock.size) / 2,
        );
      }
    }

    // Java MapView.java L323-325: frame around the whole view element.
    Draw.color(Pal.accent);
    Lines.stroke(Scl.sclx(3));
    Lines.rect(this.x, this.y, this.getWidth(), this.getHeight());

    Draw.color(prev);
    ScissorStack.pop();
  }

  // -- input handling (MapView.touched / touchUp / scrolled) -------------------

  private applyTool(x: number, y: number): void {
    this.tool.touched(x, y);
    this.lastX = x;
    this.lastY = y;
  }

  onDown(x: number, y: number, button: KeyCode | null): boolean {
    const [tx, ty] = this.project(x, y);
    this.hoverX = tx;
    this.hoverY = ty;

    if (button === KeyCode.mouseRight) {
      // right-click erase (air)
      editor.ops.beginOp();
      this.erasing = true;
      this.stroking = true;
      this.eraseAt(tx, ty);
      return true;
    }

    if (button === KeyCode.mouseMiddle || this.tool === toolDefs.zoom) {
      this.panning = true;
      this.panLastX = x;
      this.panLastY = y;
      return true;
    }

    // NOTE: no bounds gate — Java touchDown always runs tool.touched and the
    // editor's draw calls bounds-check/clamp per tile (MapEditor.drawBlocks
    // L147-155 clamps multiblocks; drawCircle skips out-of-range tiles), so
    // strokes may start outside the map and paint into it.

    if (this.tool === toolDefs.line) {
      this.lineX = tx;
      this.lineY = ty;
      this.lineStroking = true;
      this.stroking = true;
      return true;
    }

    if (this.tool.edit) {
      editor.ops.beginOp();
      this.stroking = true;
      this.applyTool(tx, ty);
      return true;
    }

    if (this.tool === toolDefs.pick) {
      this.tool.touched(tx, ty);
      return true;
    }

    return false;
  }

  private eraseAt(x: number, y: number): void {
    // Java MapView.java L75-77: right-click temporarily swaps the tool to the
    // ERASER (mode included) — so the eraser's current alt mode applies:
    // eraseores mode right-click clears overlay, default removes the block
    // (EditorTool.java L87-95). W15-P2, W15-R2 LOW #8.
    toolDefs.eraser.touched(x, y);
    this.lastX = x;
    this.lastY = y;
  }

  onDrag(x: number, y: number): void {
    const [tx, ty] = this.project(x, y);

    // Java MapView.java L140-151: orthogonal line mode snaps the drag point
    // to the dominant axis around the stroke anchor (the applied line is
    // re-snapped by touchedLine on release).
    if (this.tool === toolDefs.line && this.tool.mode === 1 && this.lineStroking) {
      if (Math.abs(tx - this.lineX) > Math.abs(ty - this.lineY)) {
        this.hoverX = tx;
        this.hoverY = this.lineY;
      } else {
        this.hoverX = this.lineX;
        this.hoverY = ty;
      }
    } else {
      this.hoverX = tx;
      this.hoverY = ty;
    }

    if (this.panning) {
      // Java pan (GestureListener.pan, L338-343): offsetx += deltaX / zoom —
      // the content follows the pointer; no offset clamping anywhere in
      // Java (only zoom is clamped), so the map can be panned freely.
      this.offx -= (x - this.panLastX) / this.scale;
      this.offy += (y - this.panLastY) / this.scale; // y-down scene
      this.panLastX = x;
      this.panLastY = y;
      return;
    }

    // Java touchDragged L129-151: no bounds gate on the drag point — the
    // per-tile editor calls bounds-check (MapEditor.drawCircle), so strokes
    // continue across positions outside the map; the same-tile gate skips
    // redundant repaints (Java `!(p.x == lastx && p.y == lasty)`).
    if (this.erasing) {
      if (tx !== this.lastX || ty !== this.lastY) {
        bresenham(this.lastX, this.lastY, tx, ty, (bx, by) => {
          if (tilesIn(bx, by)) this.eraseAt(bx, by);
        });
      }
      return;
    }

    if (this.tool === toolDefs.line) {
      // preview only; applied on release
      return;
    }

    if (this.stroking && this.tool.draggable && (tx !== this.lastX || ty !== this.lastY)) {
      bresenham(this.lastX, this.lastY, tx, ty, (bx, by) => {
        if (tilesIn(bx, by)) this.applyTool(bx, by);
      });
    }
  }

  onUp(x: number, y: number): void {
    if (this.stroking && this.tool === toolDefs.line && this.lineStroking) {
      // Java touchUp L120-124: line release applies touchedLine(start, end)
      // with the RAW release point (mode-1 snapping happens inside
      // touchedLine, EditorTool.java L62-73).
      const [tx, ty] = this.project(x, y);
      editor.ops.beginOp();
      this.tool.touchedLine(this.lineX, this.lineY, tx, ty);
      editor.ops.endOp();
      this.lineStroking = false;
    }

    if (this.stroking) editor.ops.endOp();
    this.stroking = false;
    this.erasing = false;
    this.panning = false;
  }

  onMove(x: number, y: number): void {
    const [tx, ty] = this.project(x, y);
    this.hoverX = tx;
    this.hoverY = ty;
  }

  onScroll(_x: number, _y: number, amountY: number): boolean {
    // Java MapView.act L196-203: the wheel is the Binding.zoom scroll axis
    // (arc KeyboardDevice.scrolled stores -amountY, so scroll-UP zooms IN),
    // applied as `zoom += axis/10 * zoom` — i.e. ×(1 ∓ 1/10) per notch,
    // anchored at the view CENTER (offsets are zoom-relative in Java),
    // clamped to [0.2, 20] by clampZoom. No cursor anchoring in vanilla.
    this.zoom = Mathf.clamp(this.zoom * (1 - amountY / 10), 0.2, 20);
    return true;
  }
}

function tilesIn(x: number, y: number): boolean {
  return world.tiles.in(x, y);
}

/** MapView input listener — forwards local touch/mouse events to the view. */
class MapViewInput extends InputListener {
  constructor(private readonly view: MapView) {
    super();
  }

  touchDown(_event: InputEvent, x: number, y: number, pointer: number, button: KeyCode | null): boolean {
    // Java MapView.java L67-69: only the PRIMARY pointer drives the editor —
    // a second finger (pinch/multi-touch) is ignored entirely (return false
    // so the scene may forward it, e.g. to the dialog's GestureListener).
    if (pointer !== 0) return false;
    // Java MapView.java L71-73: desktop — exotic non-mouse buttons (back/
    // forward, &c.) are consumed without starting a tool stroke.
    if (button !== null && !isMobile() && button !== KeyCode.mouseLeft &&
      button !== KeyCode.mouseMiddle && button !== KeyCode.mouseRight) {
      return true;
    }
    return this.view.onDown(x, y, button);
  }

  touchDragged(_event: InputEvent, x: number, y: number, _pointer: number): void {
    this.view.onDrag(x, y);
  }

  touchUp(_event: InputEvent, x: number, y: number, _pointer: number, button: KeyCode | null): void {
    // Java MapView.java L106-108: the same non-mouse-button gate as
    // touchDown — an exotic button release must not end a stroke or flush.
    if (button !== null && !isMobile() && button !== KeyCode.mouseLeft &&
      button !== KeyCode.mouseMiddle && button !== KeyCode.mouseRight) {
      return;
    }
    this.view.onUp(x, y);
  }

  mouseMoved(_event: InputEvent, x: number, y: number): boolean {
    // Java MapView.java L52-57: mouseMoved/enter request scroll focus so the
    // wheel zoom (act) only applies while hovering the view.
    this.view.requestScroll();
    this.view.onMove(x, y);
    return false;
  }

  enter(_event: InputEvent, _x: number, _y: number, _pointer: number, _fromActor: Element | null): void {
    this.view.requestScroll();
  }

  scrolled(_event: InputEvent, x: number, y: number, _amountX: number, amountY: number): boolean {
    return this.view.onScroll(x, y, amountY);
  }
}

// ---------------------------------------------------------------------------
// EditorRulesDialog — functional subset of
// mindustry/ui/dialogs/CustomRulesDialog.java (Java L152-209 rows)
// ---------------------------------------------------------------------------

/**
 * Edits the live state.rules (Java: `ruleInfo.show(Vars.state.rules, ...)` —
 * the reset runnable replaces the rules object). Java categories/teams tabs
 * are collapsed into one list; the saved map carries the rules via the
 * "rules" tag (see MapEditorDialogImpl.save — Java MapEditorDialog.save).
 */
class EditorRulesDialogImpl extends BaseDialog {
  constructor(private readonly onReset: () => void) {
    super(bundleGet('mode.custom', 'Custom Rules'), dialogStyle());
    this.addCloseButton();

    this.buttons.button(bundleGet('settings.reset', 'Reset to Defaults'), Icon.refresh, () => {
      this.onReset();
      this.rebuild();
    }).size(250, 64);

    this.shown(() => this.rebuild());
  }

  private rebuild(): void {
    const rules = state.rules;

    this.cont.clearChildren();
    this.cont.pane((main) => {
      main.margin(10);
      main.defaults().left().padTop(6);

      /** Java check(name, cons, prov, condition). */
      const check = (key: string, prov: () => boolean, cons: (b: boolean) => void, cond?: () => boolean): void => {
        const cell = main.check(bundleGet(key), prov(), (b) => cons(b));
        const box = cell.get();
        if (box != null && cond !== undefined) box.setDisabled(() => !cond());
        main.row();
      };

      /** Java number(name, cons, prov, condition, min, max) — text field row. */
      const number = (
        key: string, prov: () => number, cons: (v: number) => void,
        min: number, max: number, cond?: () => boolean, integer = false, suffix = '',
      ): void => {
        main.add(bundleGet(key)).left().growX().wrap();
        const cellF = main.field(formatNumber(prov()), (text) => {
          let v = integer ? parseIntSafe(text) : parseFloatSafe(text);
          if (Number.isNaN(v)) return;
          v = Mathf.clamp(v, min, max);
          cons(v);
        }).width(110);
        const field = cellF.get();
        if (field != null) {
          field.setMaxLength(12);
          if (suffix.length > 0) field.setMessageText(suffix);
          if (cond !== undefined) field.update(() => field.setDisabled(!cond()));
        }
        if (suffix.length > 0) main.add(suffix).color(Color.gray).padLeft(4).left();
        main.row();
      };

      // ---- waves (Java L152-162) ----
      check('rules.waves', () => rules.waves, (b) => { rules.waves = b; });
      check('rules.wavesending', () => rules.waveSending, (b) => { rules.waveSending = b; }, () => rules.waves);
      check('rules.wavetimer', () => rules.waveTimer, (b) => { rules.waveTimer = b; }, () => rules.waves);
      check('rules.waitForWaveToEnd', () => rules.waitEnemies, (b) => { rules.waitEnemies = b; }, () => rules.waves && rules.waveTimer);
      check('rules.randomwaveai', () => rules.randomWaveAI, (b) => { rules.randomWaveAI = b; }, () => rules.waves);
      check('rules.wavespawnatcores', () => rules.wavesSpawnAtCores, (b) => { rules.wavesSpawnAtCores = b; }, () => rules.waves);
      check('rules.airUseSpawns', () => rules.airUseSpawns, (b) => { rules.airUseSpawns = b; }, () => rules.waves);
      number('rules.wavelimit', () => rules.winWave, (v) => { rules.winWave = Math.round(v); }, 0, 2147483647, () => rules.waves, true);
      number('rules.wavespacing', () => rules.waveSpacing / 60, (v) => { rules.waveSpacing = v * 60; }, 1, 1e9, () => rules.waves && rules.waveTimer, false, 's');
      number('rules.initialwavespacing', () => rules.initialWaveSpacing / 60, (v) => { rules.initialWaveSpacing = v * 60; }, 0, 1e9, () => rules.waves && rules.waveTimer, false, 's');
      number('rules.dropzoneradius', () => rules.dropZoneRadius / Vars.tilesize, (v) => { rules.dropZoneRadius = v * Vars.tilesize; }, 0, 1e6, () => rules.waves, false);

      main.image(Styles.whiteui, Pal.gray).fillX().height(3).pad(6).row();

      // ---- environment/misc (Java L165-174) ----
      check('rules.alloweditworldprocessors', () => rules.allowEditWorldProcessors, (b) => { rules.allowEditWorldProcessors = b; });
      check('rules.infiniteresources', () => rules.infiniteResources, (b) => { rules.infiniteResources = b; });
      check('rules.derelictrepair', () => rules.derelictRepair, (b) => { rules.derelictRepair = b; });
      check('rules.reactorexplosions', () => rules.reactorExplosions, (b) => { rules.reactorExplosions = b; });
      check('rules.schematic', () => rules.schematicsAllowed, (b) => { rules.schematicsAllowed = b; });
      check('rules.disableworldprocessors', () => rules.disableWorldProcessors, (b) => { rules.disableWorldProcessors = b; });

      // ---- multipliers (Java L175-209 subset) ----
      number('rules.buildcostmultiplier', () => rules.buildCostMultiplier, (v) => { rules.buildCostMultiplier = v; }, 0.001, 1e6, () => !rules.infiniteResources);
      number('rules.buildspeedmultiplier', () => rules.buildSpeedMultiplier, (v) => { rules.buildSpeedMultiplier = v; }, 0.001, 50);
      number('rules.deconstructrefundmultiplier', () => rules.deconstructRefundMultiplier, (v) => { rules.deconstructRefundMultiplier = v; }, 0, 1, () => !rules.infiniteResources);
      number('rules.blockhealthmultiplier', () => rules.blockHealthMultiplier, (v) => { rules.blockHealthMultiplier = v; }, 0.001, 1e6);
      number('rules.blockdamagemultiplier', () => rules.blockDamageMultiplier, (v) => { rules.blockDamageMultiplier = v; }, 0.001, 1e6);

      main.image(Styles.whiteui, Pal.gray).fillX().height(3).pad(6).row();

      // ---- units (Java L197-209 subset) ----
      check('rules.unitcapvariable', () => rules.unitCapVariable, (b) => { rules.unitCapVariable = b; });
      number('rules.unitcap', () => rules.unitCap, (v) => { rules.unitCap = Math.round(v); }, -999, 999, undefined, true);
      number('rules.unitdamagemultiplier', () => rules.unitDamageMultiplier, (v) => { rules.unitDamageMultiplier = v; }, 0.001, 1e6);
      number('rules.unithealthmultiplier', () => rules.unitHealthMultiplier, (v) => { rules.unitHealthMultiplier = v; }, 0.001, 1e6);
      number('rules.unitminespeedmultiplier', () => rules.unitMineSpeedMultiplier, (v) => { rules.unitMineSpeedMultiplier = v; }, 0.001, 1e6);
      number('rules.unitbuildspeedmultiplier', () => rules.unitBuildSpeedMultiplier, (v) => { rules.unitBuildSpeedMultiplier = v; }, 0, 50);
      number('rules.unitcostmultiplier', () => rules.unitCostMultiplier, (v) => { rules.unitCostMultiplier = v; }, 0.001, 1e6);
    }).grow();
  }
}

function formatNumber(v: number): string {
  return String(Math.round(v * 100) / 100);
}

function parseFloatSafe(value: string): number {
  const v = parseFloat(value);
  return Number.isNaN(v) ? Number.NaN : v;
}

// ---------------------------------------------------------------------------
// WaveInfoDialog — functional subset of mindustry/editor/WaveInfoDialog.java
// (group rows + expanded editors + add/copy/remove + clipboard + random;
// the WaveGraph canvas, search/sort and payload/effect pickers are gaps)
// ---------------------------------------------------------------------------

class WaveInfoDialogImpl extends BaseDialog {
  private groups: SpawnGroup[] = [];
  private expanded: SpawnGroup | null = null;

  constructor() {
    super(bundleGet('waves.title', 'Waves'), dialogStyle());
    this.addCloseButton();

    // Java buttons: edit menu + random (WaveInfoDialog L88-120)
    this.buttons.button(bundleGet('edit.menu', 'Edit...'), Icon.edit, () => this.showEditMenu()).size(250, 64);
    this.buttons.button(bundleGet('waves.random', 'Random'), Icon.refresh, () => {
      // Java: Waves.generate(1f / 10f)
      this.groups = generateSpawns(1 / 10, new Rand(BigInt(Math.floor(Math.random() * 1e9))));
      this.rebuildGroups();
    }).width(200);

    this.shown(() => {
      this.expanded = null;
      this.groups = (state.rules.spawns.length === 0 ? defaultSpawns() : state.rules.spawns).map((g) => g.copy());
      this.rebuildGroups();
    });
    // Java: WaveInfoDialog.java L48 — hidden(() -> state.rules.spawns = groups) — UNCONDITIONAL.
    // Assigning only when non-empty would silently discard a cleared wave list.
    this.hidden(() => {
      state.rules.spawns = this.groups;
    });
  }

  /** Java buildGroups() (L163-…) — group rows with expand-on-click. */
  private rebuildGroups(): void {
    this.cont.clearChildren();

    const paneCell = this.cont.pane((list) => {
      list.top().margin(10);

      if (this.groups.length === 0) {
        list.add(bundleGet('waves.none', 'No enemies defined.')).wrap().width(340);
        return;
      }

      for (const group of this.groups) {
        const unit = content.getByName<UnlockableContent>(ContentType.unit, group.type);
        list.table(Styles.button, (t) => {
          t.margin(0).defaults().pad(3).padLeft(5).growX().left();

          // header row: icon + name + begin + copy + unit + remove
          t.button((b) => {
            b.left();
            const icon = unit != null ? contentIcon(unit) : null;
            if (icon != null) b.image(icon).size(32).padRight(3);
            b.add(unit != null ? contentLocalizedName(unit, 'unit') : group.type).ellipsis(true).width(110).left().color(Pal.accent.cpy());
            b.add().growX();
            b.label(() => `${group.begin + 1}`).color(Color.lightGray).minWidth(45).left();
            b.button(Icon.copySmall, Styles.emptyi as ImageButtonStyle, () => {
              this.groups.splice(this.groups.indexOf(group) + 1, 0, this.expanded = group.copy());
              this.rebuildGroups();
            }).pad(-6).size(46).tooltip(bundleGet('editor.copy', 'Copy'));
            b.button(Icon.unitsSmall, Styles.emptyi as ImageButtonStyle, () => {
              this.showUnits((type) => { group.type = type; }, false);
            }).pad(-6).size(46).tooltip(bundleGet('stat.unittype', 'Unit Type'));
            b.button(Icon.cancel, Styles.emptyi as ImageButtonStyle, () => {
              this.groups.splice(this.groups.indexOf(group), 1);
              if (this.expanded === group) this.expanded = null;
              this.rebuildGroups();
            }).pad(-6).size(46).padRight(-12).tooltip(bundleGet('waves.remove', 'Remove'));
          }, Styles.flatt as unknown as ButtonStyle, () => {
            this.expanded = this.expanded === group ? null : group;
            this.rebuildGroups();
          }).height(46).pad(-6).row();

          // expanded editor (Java L203-262 subset)
          if (this.expanded === group) {
            t.table((spawns) => {
              spawns.field(`${group.begin + 1}`, (text) => {
                const v = parseIntSafe(text);
                if (v > 0) group.begin = v - 1;
              }).width(100);
              spawns.add(bundleGet('waves.to', 'to')).padLeft(4).padRight(4);
              spawns.field(group.end === SpawnGroup.never ? '' : `${group.end + 1}`, (text) => {
                if (text.length === 0) { group.end = SpawnGroup.never; return; }
                const v = parseIntSafe(text);
                if (v > 0) group.end = v - 1;
              }).width(100).get()?.setMessageText('∞');
            }).row();

            t.table((p) => {
              p.add(bundleGet('waves.every', 'every')).padRight(4);
              p.field(`${group.spacing}`, (text) => {
                const v = parseIntSafe(text);
                if (v > 0) group.spacing = v;
              }).width(100);
              p.add(bundleGet('waves.waves', 'wave(s)')).padLeft(4);
            }).row();

            t.table((a) => {
              a.field(`${group.unitAmount}`, (text) => {
                const v = parseIntSafe(text);
                if (v > 0) group.unitAmount = v;
              }).width(80);
              a.add(' + ');
              a.field(formatNumber(group.unitScaling === SpawnGroup.never || group.unitScaling === 0 ? 0 : 1 / group.unitScaling), (text) => {
                const v = parseFloatSafe(text);
                if (v > 0) group.unitScaling = 1 / v;
              }).width(80);
              a.add(bundleGet('waves.perspawn', 'per spawn')).padLeft(4);
            }).row();

            t.table((a) => {
              a.field(`${group.max}`, (text) => {
                const v = parseIntSafe(text);
                if (v > 0) group.max = v;
              }).width(80);
              a.add(bundleGet('waves.max', 'max units')).padLeft(5);
            }).row();

            t.table((a) => {
              a.field(`${Math.round(group.shields)}`, (text) => {
                const v = parseIntSafe(text);
                if (v > 0) group.shields = v;
              }).width(80);
              a.add(' + ');
              a.field(`${Math.round(group.shieldScaling)}`, (text) => {
                const v = parseIntSafe(text);
                if (v > 0) group.shieldScaling = v;
              }).width(80);
              a.add(bundleGet('waves.shields', 'shields/wave')).padLeft(4);
            }).row();

            t.check(bundleGet('waves.guardian', 'Guardian'), (b) => {
              group.effect = b ? 'boss' : null;
              this.rebuildGroups();
            }).padTop(4).padBottom(8).update((c) => c.setChecked(group.effect === 'boss')).row();
          }
        }).width(340).pad(8);
        list.row();
      }
    }).grow();
    paneCell.top();
  }

  /** Java showUnits (L351-377) — unit picker dialog (3 per row). */
  private showUnits(cons: (type: string) => void, reset: boolean): void {
    const dialog = new BaseDialog(reset ? bundleGet('waves.filter', 'Unit Filter') : '', dialogStyle());
    dialog.cont.pane((p) => {
      p.defaults().pad(2).fillX();
      let i = 0;
      if (reset) {
        p.button((t) => {
          t.left();
          t.image(Icon.none).size(32).padRight(2);
          t.add(bundleGet('settings.resetKey', 'Reset'));
        }, Styles.flatt as unknown as ButtonStyle, () => {
          cons('');
          dialog.hide();
          this.rebuildGroups();
        }).margin(12);
        p.row();
        i = 1;
      }
      for (const unit of content.byType(ContentType.unit)) {
        const u = unit as UnlockableContent & { hidden?: boolean };
        if (u.hidden === true) continue; // Java type.isHidden()
        p.button((t) => {
          t.left();
          const icon = contentIcon(u);
          if (icon != null) t.image(icon).size(32).padRight(2);
          t.add(contentLocalizedName(u, 'unit'));
        }, Styles.flatt as unknown as ButtonStyle, () => {
          cons(u.name);
          dialog.hide();
          this.rebuildGroups();
        }).margin(12);
        if (++i % 3 === 0) p.row();
      }
    }).growX();
    dialog.addCloseButton();
    dialog.show();
  }

  /** Java edit menu (L88-113): clipboard copy/load, clear, reset. */
  private showEditMenu(): void {
    const dialog = new BaseDialog(bundleGet('edit.menu', 'Edit...'), dialogStyle());
    dialog.addCloseButton();
    dialog.cont.pane((p) => {
      p.margin(10);
      p.table(Styles.button, (t) => {
        const style = Styles.cleart as TextButtonStyle;
        t.defaults().size(280, 64).left();

        textIconButton(t, bundleGet('copy.clipboard', 'Copy to Clipboard'), Icon.copy, style, () => {
          void webCopyText(`[${this.groups.map((g) => g.toJson()).join(',')}]`);
          dialog.hide();
        }).marginLeft(12).row();

        textIconButton(t, bundleGet('load.clipboard', 'Load from Clipboard'), Icon.download, style, () => {
          dialog.hide();
          webPasteText((text) => this.readWaves(text));
        }).marginLeft(12).row();

        textIconButton(t, bundleGet('clear', 'Clear'), Icon.none, style, () => {
          dialog.hide();
          showConfirm(bundleGet('confirm', 'Confirm'), bundleGet('settings.clear.confirm', 'Are you sure you want to clear this data?'), () => {
            this.groups = [];
            this.rebuildGroups();
          });
        }).marginLeft(12).row();

        textIconButton(t, bundleGet('settings.reset', 'Reset to Defaults'), Icon.refresh, style, () => {
          dialog.hide();
          this.groups = defaultSpawns().map((g) => g.copy());
          this.rebuildGroups();
        }).marginLeft(12).row();
      });
    });
    dialog.show();
  }

  /** Java maps.readWaves → groups (invalid → "@waves.invalid"). */
  private readWaves(text: string): void {
    try {
      const parsed = parseArcJson(text) as JsonValue | null;
      if (parsed === null || !Array.isArray(parsed)) throw new Error('not a list');
      this.groups = (parsed as JsonValue[]).map((v) => SpawnGroup.fromJson(v));
      if (this.groups.length === 0) throw new Error('empty');
      this.rebuildGroups();
    } catch {
      showErrorMessage(bundleGet('waves.invalid', 'Invalid waves in clipboard.'));
    }
  }
}

// ---------------------------------------------------------------------------
// MapLocalesDialog — functional subset of mindustry/editor/MapLocalesDialog.java
// (locale list + property table + clipboard bundles I/O + apply; the search /
// collapse / content-icon property cards are gaps)
// ---------------------------------------------------------------------------

/** mindustry.type.MapLocales — { "<locale>": { "<key>": "<value>" } }. */
type MapLocalesData = Map<string, Map<string, string>>;

function readLocalesTag(str: string | undefined): MapLocalesData {
  const out: MapLocalesData = new Map();
  if (str == null || str.length === 0) return out;
  try {
    const raw = parseArcJson(str) as JsonValue | null;
    if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [locale, entries] of Object.entries(raw as Record<string, unknown>)) {
        if (entries !== null && typeof entries === 'object' && !Array.isArray(entries)) {
          const map = new Map<string, string>();
          for (const [k, v] of Object.entries(entries as Record<string, unknown>)) map.set(k, String(v));
          out.set(locale, map);
        }
      }
    }
  } catch {
    // Java: JsonIO.read failure → locales.show(new MapLocales())
  }
  return out;
}

function writeLocalesTag(locales: MapLocalesData): string {
  const parts: string[] = [];
  for (const [locale, entries] of locales) {
    const inner = [...entries.entries()].map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',');
    parts.push(`${JSON.stringify(locale)}:{${inner}}`);
  }
  return `{${parts.join(',')}}`;
}

/** Java MapLocales.currentLocale (L107-112): settings "locale" (default → en). */
function currentLocale(): string {
  const locale = Core.settings?.getString('locale', 'default') ?? 'default';
  return locale === 'default' ? 'en' : locale;
}

class MapLocalesDialogImpl extends BaseDialog {
  private locales: MapLocalesData = new Map();
  private lastSaved: MapLocalesData = new Map();
  private selectedLocale = currentLocale();
  private saved = true;

  constructor(private readonly onChanged: () => void) {
    super(bundleGet('editor.locales', 'Locale Bundles'), dialogStyle());

    // Java: Back → confirm unsaved; Apply → write tag; "?" → info
    this.buttons.button(bundleGet('back', 'Back'), Icon.left, () => this.back()).size(210, 64);
    this.buttons.button(bundleGet('editor.apply', 'Apply'), Icon.ok, () => {
      this.apply();
    }).size(210, 64).update((b) => b.setDisabled(this.saved));
    this.buttons.button(bundleGet('edit', 'Edit'), Icon.edit, () => this.showEditMenu()).size(210, 64);
    this.buttons.button('?', () => showInfo(bundleGet('locales.info', 'Map-specific translation bundles.'))).size(60, 64);

    this.shown(() => this.setup());
    this.closeOnBack(() => this.back());
  }

  /** Java show(MapLocales). */
  showLocales(locales: MapLocalesData): void {
    this.locales = new Map([...locales].map(([k, v]) => [k, new Map(v)] as const));
    this.lastSaved = new Map([...locales].map(([k, v]) => [k, new Map(v)] as const));
    this.saved = true;
    this.selectedLocale = currentLocale();
    this.show();
  }

  private apply(): void {
    this.lastSaved = new Map([...this.locales].map(([k, v]) => [k, new Map(v)] as const));
    this.saved = true;
    this.onChanged();
    this.rebuild();
  }

  private back(): void {
    if (!this.saved) {
      // Java: ui.showConfirm("@editor.locales", "@editor.savechanges", …)
      showConfirm(bundleGet('editor.locales', 'Locale Bundles'), bundleGet('editor.savechanges', 'Save changes?'), () => {
        this.apply();
        this.hide();
      });
    } else {
      this.hide();
    }
  }

  private setup(): void {
    this.cont.clearChildren();
    this.rebuild();
  }

  private rebuild(): void {
    this.cont.clearChildren();
    this.cont.top().left();

    // locale list (Java langs table, left)
    this.cont.table(Styles.button, (langs) => {
      langs.defaults().size(110, 45).pad(3);
      const style = Styles.flatTogglet as TextButtonStyle;
      let i = 0;
      for (const locale of this.locales.keys()) {
        langs.button(locale, style, () => {
          this.selectedLocale = locale;
          this.rebuild();
        }).update((b) => b.setChecked(this.selectedLocale === locale));
        if (++i % 2 === 0) langs.row();
      }
      langs.button('+', style, () => this.addLocaleDialog()).update(() => undefined);
    }).left().top().padRight(10);

    // property table (Java propView, right)
    this.cont.pane((props) => {
      props.top().left();
      const entries = this.locales.get(this.selectedLocale) ?? new Map<string, string>();
      this.locales.set(this.selectedLocale, entries);

      if (entries.size === 0) {
        props.add(bundleGet('empty', 'Empty')).color(Color.lightGray).pad(4).row();
      }
      for (const [key, value] of entries) {
        props.table((row) => {
          row.add(key).width(150).left().color(Color.lightGray).ellipsis(true);
          const field = row.field(value, (text) => {
            if (text !== value) {
              entries.set(key, text);
              this.saved = false;
            }
          }).width(220).get();
          if (field != null) field.setMaxLength(200);
          row.button(Icon.trash, Styles.emptyi as ImageButtonStyle, () => {
            entries.delete(key);
            this.saved = false;
            this.rebuild();
          }).size(40);
        }).pad(3).row();
      }

      props.button(bundleGet('add', 'Add...'), Icon.add, () => {
        this.addKeyDialog(entries);
      }).size(190, 50).padTop(8);
    }).grow().top().left();
  }

  private addLocaleDialog(): void {
    showTextInputLocal(bundleGet('editor.locales', 'Locale Bundles'), bundleGet('editor.name', 'Name:'), 16, this.selectedLocale, (locale) => {
      if (locale.trim().length === 0) return;
      if (!this.locales.has(locale)) {
        this.locales.set(locale, new Map());
        this.saved = false;
      }
      this.selectedLocale = locale.trim();
      this.rebuild();
    });
  }

  private addKeyDialog(entries: Map<string, string>): void {
    showTextInputLocal(bundleGet('edit', 'Edit'), bundleGet('editor.name', 'Name:'), 64, '', (key) => {
      if (key.trim().length === 0) return;
      if (!entries.has(key)) {
        entries.set(key, '');
        this.saved = false;
      }
      this.rebuild();
    });
  }

  /** Java editDialog (L451-481): clipboard bundles copy/load + rollback. */
  private showEditMenu(): void {
    const dialog = new BaseDialog(bundleGet('edit', 'Edit'), dialogStyle());
    dialog.addCloseButton();
    dialog.cont.pane((p) => {
      p.margin(10);
      p.table(Styles.button, (t) => {
        const style = Styles.flatt as TextButtonStyle;
        t.defaults().size(350, 60).left();
        textIconButton(t, bundleGet('copy.clipboard', 'Copy to Clipboard'), Icon.copy, style, () => {
          void webCopyText(writeLocalesTag(this.locales));
          dialog.hide();
        }).marginLeft(12).row();
        textIconButton(t, bundleGet('load.clipboard', 'Load from Clipboard'), Icon.download, style, () => {
          dialog.hide();
          webPasteText((text) => {
            this.locales = readLocalesTag(text);
            if (!this.locales.has(this.selectedLocale)) {
              this.selectedLocale = [...this.locales.keys()][0] ?? currentLocale();
            }
            this.saved = false;
            this.rebuild();
          });
        }).marginLeft(12).row();
        textIconButton(t, bundleGet('locales.rollback', 'Rollback'), Icon.undo, style, () => {
          this.locales = new Map([...this.lastSaved].map(([k, v]) => [k, new Map(v)] as const));
          this.saved = true;
          dialog.hide();
          this.rebuild();
        }).update((b) => b.setDisabled(this.saved)).marginLeft(12).row();
      });
    });
    dialog.show();
  }

  /** Current data for the editor "locales" tag. */
  data(): MapLocalesData { return this.locales; }
}

/** Local UI.showTextInput (UI.java L328-357, desktop branch) — margin(30)
 *  dialog with the message + 330x50 field, 120x54 Cancel/OK buttons (OK
 *  disabled while empty unless allowEmpty), enter confirms, keyboard focus
 *  on the field. Used by EditorMapsDialog's "New Map" (EditorMapsDialog.java
 *  L28) and the locales rename.
 *  W22-M1 (Issue 3): touch devices go through the browser-native prompt FIRST
 *  (Java mobile branch, UI.java L310-322 — Core.input.getTextInput; the
 *  prompt branch keeps this function's allowEmpty refusal and the closed
 *  hook on cancel); the modal below stays the desktop branch (L323-355). */
function showTextInputLocal(
  titleText: string, text: string, textLength: number, def: string,
  confirmed: (text: string) => void, allowEmpty = false, closed: () => void = () => {},
): void {
  if (requestText({
    title: titleText,
    message: text,
    text: def,
    maxLength: textLength,
    allowEmpty,
    canceled: closed,
  }, confirmed)) {
    return;
  }
  const dialog = new Dialog(titleText, dialogStyle());
  dialog.cont.margin(30).add(text).padRight(6);
  const field = new TextField(def);
  field.setMaxLength(textLength);
  dialog.cont.add(field).size(330, 50);
  dialog.buttons.defaults().size(120, 54).pad(4);
  dialog.buttons.button(bundleGet('cancel', 'Cancel'), () => {
    closed();
    dialog.hide();
  });
  dialog.buttons.button(bundleGet('ok', 'OK'), () => {
    confirmed(field.getText());
    dialog.hide();
  }).disabled(() => !allowEmpty && field.getText().length === 0);

  dialog.keyDown(KeyCode.enter, () => {
    const t = field.getText();
    if (allowEmpty || t.length > 0) {
      confirmed(t);
      dialog.hide();
    }
  });

  dialog.closeOnBack(() => closed());
  dialog.show();

  Core.scene?.setKeyboardFocus(field);
  field.setCursorPosition(def.length);
}

// ---------------------------------------------------------------------------
// MapProcessorsDialog — functional subset of
// mindustry/editor/MapProcessorsDialog.java (list + Add + rename + code edit;
// icon tags and the eye/jump buttons are gaps)
// ---------------------------------------------------------------------------

class MapProcessorsDialogImpl extends BaseDialog {
  private processors: LogicBuild[] = [];
  private list: Table | null = null;
  private searchText = '';

  constructor() {
    super(bundleGet('editor.worldprocessors', 'World Processors'), dialogStyle());
    this.addCloseButton();

    // Java Add (L48-66): place a world processor on the first free tile
    this.buttons.button(bundleGet('add', 'Add...'), Icon.add, () => {
      const block = blockByName('world-processor');
      if (block == null) {
        showErrorMessage(bundleGet('editor.worldprocessors.none', 'No world processor blocks found!'));
        return;
      }
      let found = false;
      outer:
      for (let y = 0; y < world.height(); y++) {
        for (let x = 0; x < world.width(); x++) {
          const tile = world.rawTile(x, y);
          if (!tile.synthetic()) {
            found = true;
            editor.mutate(tile, (t) => t.setBlock(block, Team.sharded, 0));
            break outer;
          }
        }
      }
      if (!found) {
        showErrorMessage(bundleGet('editor.worldprocessors.nospace', 'No free space to place a world processor!'));
      } else {
        this.setup();
      }
    }).size(210, 64);

    this.cont.top();

    // search row (Java L64-70)
    this.cont.table((s) => {
      s.image(Icon.zoom).padRight(8);
      s.field('', (text) => {
        this.searchText = text.toLowerCase();
        this.rebuildList();
      }).growX().get()?.setMessageText(bundleGet('players.search', 'Search...'));
    }).width(440).fillX().padBottom(4).row();

    this.cont.pane((t) => {
      this.list = t;
    }).grow();

    this.shown(() => this.setup());
  }

  private setup(): void {
    this.processors = [];
    for (const tile of world.tiles) {
      if (tile.build instanceof LogicBuild && tile.build.block.name === 'world-processor') {
        this.processors.push(tile.build);
      }
    }
    this.rebuildList();
  }

  private rebuildList(): void {
    const list = this.list;
    if (list == null) return;
    list.clearChildren();
    list.top().left();

    if (this.processors.length === 0) {
      list.add(bundleGet('editor.worldprocessors.none', 'No world processor blocks found!')).wrap().width(400);
      return;
    }

    list.defaults().pad(4);
    const h = 50;
    for (const build of this.processors) {
      if (this.searchText.length > 0 && !(build.tag ?? '').toLowerCase().includes(this.searchText)) continue;

      list.button((build.tag == null ? '[lightgray]<no name>[]\n' : `[accent]${build.tag}[]\n`) + `[lightgray][[${build.tileX}, ${build.tileY}][]`,
        Styles.grayt as TextButtonStyle, () => {
          this.showEditProcessor(build);
        }).size(450, h).margin(10).get()?.getLabel().setAlignment(Align.left, Align.left);

      list.button(Icon.pencil, Styles.graySquarei as ImageButtonStyle, () => {
        // Java: ui.showTextInput("", "@editor.name", maxNameLength, tag, …)
        showTextInputLocal('', bundleGet('editor.name', 'Name:'), 40, build.tag ?? '', (tag) => {
          build.tag = tag.length === 0 ? null : tag;
          this.setup();
        });
      }).size(h);

      list.row();
    }
  }

  /**
   * Java LogicBuild.showEditDialog — name + icon + code. The port has no
   * TextArea, so the code is a single-line field (newlines via paste); the
   * config serializes in the exact Java LogicBlock format either way.
   */
  private showEditProcessor(build: LogicBuild): void {
    const dialog = new BaseDialog(bundleGet('logic', 'Logic'), dialogStyle());
    dialog.addCloseButton();

    dialog.cont.add(bundleGet('editor.name', 'Name:')).padRight(8);
    const nameField = new TextField(build.tag ?? '');
    nameField.setMaxLength(40);
    dialog.cont.add(nameField).size(300, 50);
    dialog.cont.row();

    dialog.cont.add(bundleGet('editor.worldprocessors.code', 'Code:')).padRight(8).top().padTop(14);
    const codeField = new TextField(build.code);
    dialog.cont.add(codeField).size(420, 50).padTop(8);
    dialog.cont.row();

    dialog.buttons.defaults().size(130, 54).pad(4);
    dialog.buttons.button(bundleGet('cancel', 'Cancel'), () => dialog.hide());
    dialog.buttons.button(bundleGet('ok', 'OK'), () => {
      build.tag = nameField.getText().length === 0 ? null : nameField.getText();
      build.updateCode(codeField.getText(), true);
      dialog.hide();
      this.setup();
    });
    dialog.show();
  }
}

// ---------------------------------------------------------------------------
// MapAssetsDialog shell — mindustry/editor/data/MapAssetsDialog.java
// ---------------------------------------------------------------------------

class MapAssetsDialogImpl extends BaseDialog {
  constructor() {
    super(bundleGet('asset.title', 'Data Patches & Assets'), dialogStyle());
    this.addCloseButton();

    this.cont.pane((p) => {
      p.margin(10);
      p.table(Styles.button, (t) => {
        const style = Styles.flatt as TextButtonStyle;
        t.defaults().size(280, 60).left();

        // Java @asset.guide → Core.app.openURI(patchesGuideURL)
        // (MapAssetsDialog.java L90; Vars.patchesGuideURL)
        textIconButton(t, bundleGet('asset.guide', 'Usage Guide'), Icon.link, style, () => {
          window.open('https://mindustrygame.github.io/wiki/datapatches/', '_blank', 'noopener');
        }).marginLeft(12).row();

        // Import/export zip need the data-asset system (state.data), which the
        // web port does not have — Java-style disabled buttons, not toasts.
        const imp = textIconButton(t, bundleGet('asset.importzip', 'Import Asset Zip'), Icon.download, style, () => {
          console.warn('[editor] asset zips are not supported on the web port');
        }).marginLeft(12);
        imp.get()?.setDisabled(true);
        imp.row();

        const exp = textIconButton(t, bundleGet('asset.exportzip', 'Export Asset Zip'), Icon.upload, style, () => {
          console.warn('[editor] asset zips are not supported on the web port');
        }).marginLeft(12);
        exp.get()?.setDisabled(true);
        exp.row();
      });
    }).grow();
  }
}

// ---------------------------------------------------------------------------
// SectorGenerateDialog — functional subset of
// mindustry/editor/SectorGenerateDialog.java
// ---------------------------------------------------------------------------

class SectorGenerateDialogImpl extends BaseDialog {
  private planetIndex = 0;
  private sectorId = 0;
  private seed = 0;

  constructor() {
    super(bundleGet('editor.sectorgenerate', 'Sector Generate'), dialogStyle());
    this.addCloseButton();
    this.shown(() => this.setup());
  }

  private setup(): void {
    this.cont.clearChildren();
    this.buttons.clearChildren();
    this.cont.defaults().left();

    // planet picker (Java: content.planets() with generator + sectors)
    this.cont.add(bundleGet('editor.planet', 'Planet:')).padRight(10);
    this.cont.button(this.planet().localizedName, Styles.flatt as TextButtonStyle, () => this.showPlanetPicker()).size(200, 40);
    this.cont.row();

    this.cont.add(bundleGet('editor.sector', 'Sector:')).padRight(10);
    this.cont.field(`${this.sectorId}`, (text) => {
      this.sectorId = parseIntSafe(text);
    }).width(200);
    this.cont.row();

    this.cont.add(bundleGet('editor.seed', 'Seed:')).padRight(10);
    this.cont.field(`${this.seed}`, (text) => {
      this.seed = parseIntSafe(text);
    }).width(200);
    this.cont.row();

    this.cont.label(() => `[ ${this.sectorSizeLabel()} ]`).color(Pal.accent.cpy()).center().labelAlign(Align.center).padTop(5).colspan(2);

    this.buttons.button(bundleGet('editor.apply', 'Apply'), Icon.ok, () => {
      this.hide();
      void this.apply();
    });
  }

  private planet(): (typeof campaignPlanets)[number] {
    return campaignPlanets[this.planetIndex] ?? campaignPlanets[0]!;
  }

  private sectorSizeLabel(): string {
    const planet = this.planet();
    const sector = planet.sectors[this.sectorId];
    if (sector == null) return '??';
    if (sector.preset != null) {
      const map = maps.all.find((m) => m.fi !== null && m.fi.path() === `maps/${planet.name}/${sector.preset!.name}.msav`);
      if (map != null) return `${map.width}x${map.height}`;
    }
    return '200x200';
  }

  private showPlanetPicker(): void {
    const dialog = new BaseDialog('', dialogStyle());
    dialog.cont.pane((p) => {
      p.background(Styles.button).margin(10);
      let i = 0;
      for (const planet of campaignPlanets) {
        const idx = this.planetIndex;
        p.button(planet.localizedName, Styles.flatTogglet as TextButtonStyle, () => {
          this.planetIndex = campaignPlanets.indexOf(planet);
          this.sectorId = Math.min(this.sectorId, planet.sectors.length - 1);
          this.seed = 0;
          dialog.hide();
          this.setup();
        }).size(110, 45).update((b) => b.setChecked(campaignPlanets[idx] === planet));
        if (++i % 4 === 0) p.row();
      }
    });
    dialog.setFillParent(false);
    dialog.addCloseButton();
    dialog.show();
  }

  /**
   * Java apply() (L104-130): world.loadSector(sector) into the editor. For
   * preset sectors the port loads the same bundled map file Java's
   * FileMapGenerator reads; numbered sectors have no planet generator here
   * and fall back to the port's noise world generator (seeded).
   */
  private async apply(): Promise<void> {
    const planet = this.planet();
    const sector = planet.sectors[this.sectorId];

    if (sector == null) {
      showErrorMessage(bundleGet('editor.errorload', 'Error loading file.'));
      return;
    }

    editor.ops.clear();
    try {
      if (sector.preset != null) {
        // world.loadSector(sector) — preset branch (SectorPreset generator)
        const path = `maps/${planet.name}/${sector.preset.name}.msav`;
        let map = maps.all.find((m) => m.fi !== null && m.fi.path() === path) ?? null;
        if (map == null) {
          const { Fi: FiClass } = await import('@/game/arc/files/fi');
          const { GameMap: GameMapClass } = await import('@/game/mindustry/maps/maps');
          const root = Core.files !== null ? Core.files.internal('maps') : new FiClass('maps', 'internal');
          map = GameMapClass.fromInfo(await MapIO.createMap(root.child(`${planet.name}/${sector.preset!.name}.msav`), false));
        }
        await editor.beginEditMap(map);
      } else {
        // non-preset: Java uses the planet generator; the port approximates
        // with its seeded noise world generator (W9-R3c: pass the selected
        // planet so erekir sectors get the erekir generator)
        await generateWorld({
          width: 200,
          height: 200,
          seed: this.seed === 0 ? undefined : this.seed,
          planet: planet.name === 'erekir' ? 'erekir' : 'serpulo',
        });
        editor.resetTagsOnly();
        editor.view?.rebuildAll();
      }
      state.rules.sector = null;
      // Java: clear extra filters
      editor.tags.set('genfilters', '{}');
      showInfoFade(bundleGet('editor.generated', 'Map generated.'));
      // W18-A9 (item 21): generated sector content is unsaved work — snapshot
      // it (the preset branch already snapshotted via beginEditMap's clear,
      // this covers the generated branch and re-syncs genfilters).
      scheduleWipSnapshot();
    } catch (e) {
      console.error('[editor] sector generate failed', e);
      showErrorMessage(bundleGet('editor.errorload', 'Error loading file.'));
    }
  }
}

// ---------------------------------------------------------------------------
// MapInfoDialog — port of mindustry.editor.MapInfoDialog (basic)
// ---------------------------------------------------------------------------

class MapInfoDialogImpl extends BaseDialog {
  private readonly rulesDialog: EditorRulesDialogImpl;
  private readonly waveInfoDialog: WaveInfoDialogImpl;
  private readonly localesDialog: MapLocalesDialogImpl;
  private readonly processorsDialog: MapProcessorsDialogImpl;
  private readonly assetsDialog: MapAssetsDialogImpl;

  constructor(private readonly onGenerate: () => void) {
    super(bundleGet('editor.mapinfo', 'Map Info'), dialogStyle());
    this.addCloseButton();

    // Java MapInfoDialog members (ruleInfo / waveInfo / locales / processors /
    // patches); the rules reset runnable is Java's () -> state.rules = new Rules()
    this.rulesDialog = new EditorRulesDialogImpl(() => {
      state.rules = new GameRules();
      state.rules.editor = true; // web-port: keep editor buildings inert
    });
    this.waveInfoDialog = new WaveInfoDialogImpl();
    this.localesDialog = new MapLocalesDialogImpl(() => {
      // Java Apply: editor.tags.put("locales", JsonIO.write(locales))
      editor.tags.set('locales', writeLocalesTag(this.localesDialog.data()));
    });
    this.processorsDialog = new MapProcessorsDialogImpl();
    this.assetsDialog = new MapAssetsDialogImpl();

    // W18-A9 (item 21): the sub-dialogs edit state.rules / editor.tags live
    // (wipTags() captures the current state at write time) — refresh the WIP
    // session snapshot when each closes, so rules/waves/processors edits are
    // not lost on a reload either.
    for (const dlg of [this.rulesDialog, this.waveInfoDialog, this.processorsDialog, this.localesDialog]) {
      dlg.hidden(() => scheduleWipSnapshot());
    }

    this.shown(() => this.setup());
  }

  private setup(): void {
    this.cont.clearChildren();

    const tags = editor.tags;

    this.cont.pane((t) => {
      t.add(bundleGet('editor.mapname', 'Map Name:')).padRight(8).left();
      t.defaults().padTop(15);

      const name = t.field(tags.get('name') ?? '', (text) => {
        tags.set('name', text);
        scheduleWipSnapshot(); // W18-A9: tag edits are WIP work
      }).size(400, 55).maxTextLength(50).get();
      name.setMessageText(bundleGet('unknown', 'unknown'));

      t.row();
      t.add(bundleGet('editor.description', 'Description:')).padRight(8).left();

      // Java uses a TextArea; the port has TextField only (single line)
      t.field(tags.get('description') ?? '', (text) => {
        tags.set('description', text);
        scheduleWipSnapshot(); // W18-A9: tag edits are WIP work
      }).size(400, 55).maxTextLength(1000);

      t.row();
      t.add(bundleGet('editor.author', 'Author:')).padRight(8).left();

      const author = t.field(tags.get('author') ?? '', (text) => {
        tags.set('author', text);
        scheduleWipSnapshot(); // W18-A9: tag edits are WIP work
      }).size(400, 55).maxTextLength(50).get();
      author.setMessageText(bundleGet('unknown', 'unknown'));

      t.row();

      // Tex.button grid of flatt buttons — Java MapInfoDialog L114-152
      // (rules/waves/generation/locales/worldprocessors/assets)
      t.table(Styles.button, (r) => {
        r.defaults().width(230).height(60);
        const style = Styles.flatt as TextButtonStyle;

        textIconButton(r, bundleGet('editor.rules', 'Rules'), Icon.list, style, () => {
          this.rulesDialog.show();
          this.hide();
        }).marginLeft(10);

        textIconButton(r, bundleGet('editor.waves', 'Waves'), Icon.units, style, () => {
          this.waveInfoDialog.show();
          this.hide();
        }).marginLeft(10);

        r.row();

        // Java: objectives.show(...) — the MapObjectives system is not ported
        // (state.rules.objectives is raw JSON for serialization only), so the
        // button carries the honest Java-disabled visual instead of a toast.
        const objectives = textIconButton(r, bundleGet('editor.objectives', 'Objectives'), Icon.info, style, () => {
          console.warn('[editor] MapObjectivesDialog is not ported');
        }).marginLeft(10);
        objectives.get()?.setDisabled(true);

        textIconButton(r, bundleGet('editor.generation', 'Generation'), Icon.terrain, style, () => {
          this.hide();
          this.onGenerate();
        }).marginLeft(10);

        r.row();

        textIconButton(r, bundleGet('editor.locales', 'Locales'), Icon.fileText, style, () => {
          // Java: MapLocales res = JsonIO.read(MapLocales.class, tags "locales")
          this.localesDialog.showLocales(readLocalesTag(tags.get('locales')));
          this.hide();
        }).marginLeft(10);

        textIconButton(r, bundleGet('editor.worldprocessors', 'World Processors'), Icon.hammer, style, () => {
          this.hide();
          this.processorsDialog.show();
        }).marginLeft(10);

        r.row();

        textIconButton(r, bundleGet('asset.title', 'Assets'), Icon.fileImage, style, () => {
          this.hide();
          this.assetsDialog.show();
        }).marginLeft(10).colspan(2).width(460);
      }).colspan(2).center();

      t.margin(16);
    }).growX();
  }
}

// ---------------------------------------------------------------------------
// MapResizeDialog — port of mindustry.editor.MapResizeDialog
// ---------------------------------------------------------------------------

class MapResizeDialogImpl extends BaseDialog {
  static readonly minSize = 50;
  static readonly maxSize = 800;
  static readonly increment = 50;

  private newWidth = 200;
  private newHeight = 200;
  private shiftXV = 0;
  private shiftYV = 0;

  constructor(private readonly onResize: (width: number, height: number, shiftX: number, shiftY: number) => void) {
    super(bundleGet('editor.resizemap', 'Resize Map'), dialogStyle());
    this.closeOnBack();

    this.shown(() => this.setup());
  }

  private setup(): void {
    this.cont.clearChildren();
    this.buttons.clearChildren();
    this.newWidth = editor.width();
    this.newHeight = editor.height();
    this.shiftXV = 0;
    this.shiftYV = 0;

    const table = new Table();

    // width/height fields
    for (const w of [true, false]) {
      table.add(bundleGet(w ? 'width' : 'height', w ? 'Width: ' : 'Height: ')).padRight(8);
      table.defaults().height(60).padTop(8);
      table.field(String(w ? this.newWidth : this.newHeight), (value) => {
        const val = parseIntSafe(value);
        if (w) this.newWidth = val;
        else this.newHeight = val;
      }).maxTextLength(3);
      table.row();
    }

    // shift fields
    for (const xx of [true, false]) {
      table.add(bundleGet(xx ? 'editor.shiftx' : 'editor.shifty', xx ? 'Shift X: ' : 'Shift Y: ')).padRight(8);
      table.defaults().height(60).padTop(8);
      table.field(String(xx ? this.shiftXV : this.shiftYV), (value) => {
        const val = parseIntSafe(value);
        if (xx) this.shiftXV = val;
        else this.shiftYV = val;
      }).maxTextLength(4);
      table.row();
    }

    this.cont.row();
    this.cont.add(table);

    this.buttons.defaults().size(200, 50);
    this.buttons.button(bundleGet('cancel', 'Cancel'), () => this.hide());
    this.buttons.button(bundleGet('ok', 'OK'), () => {
      this.newWidth = Mathf.clamp(this.newWidth, MapResizeDialogImpl.minSize, MapResizeDialogImpl.maxSize);
      this.newHeight = Mathf.clamp(this.newHeight, MapResizeDialogImpl.minSize, MapResizeDialogImpl.maxSize);
      this.onResize(this.newWidth, this.newHeight, this.shiftXV, this.shiftYV);
      this.hide();
    });
  }
}

function parseIntSafe(value: string): number {
  const v = parseInt(value, 10);
  return Number.isNaN(v) ? 0 : v;
}

// ---------------------------------------------------------------------------
// MapGenerateDialog — basic generate (noise world via gen/generators.ts)
// ---------------------------------------------------------------------------

class MapGenerateDialogImpl extends BaseDialog {
  private genWidth = 200;
  private genHeight = 200;

  constructor() {
    super(bundleGet('editor.generate', 'Generate'), dialogStyle());
    this.addCloseButton();
    this.shown(() => this.setup());
  }

  private setup(): void {
    this.cont.clearChildren();
    this.buttons.clearChildren();
    this.genWidth = editor.width();
    this.genHeight = editor.height();

    const table = new Table();
    table.defaults().height(60).padTop(8);

    table.add(bundleGet('width', 'Width: ')).padRight(8);
    table.field(String(this.genWidth), (value) => {
      this.genWidth = Mathf.clamp(parseIntSafe(value), 50, 800);
    }).maxTextLength(3);
    table.row();

    table.add(bundleGet('height', 'Height: ')).padRight(8);
    table.field(String(this.genHeight), (value) => {
      this.genHeight = Mathf.clamp(parseIntSafe(value), 50, 800);
    }).maxTextLength(3);
    table.row();

    this.cont.add(table);
    this.cont.row();

    this.buttons.defaults().size(200, 50);
    this.buttons.button(bundleGet('cancel', 'Cancel'), () => this.hide());
    this.buttons.button(bundleGet('editor.generate', 'Generate'), () => {
      this.hide();
      void editor.generate(this.genWidth, this.genHeight).then(() => {
        showInfoFade(bundleGet('editor.generated', 'Map generated.'));
      }).catch((e) => {
        console.error('[editor] generate failed', e);
        showErrorMessage(bundleGet('editor.errorload', 'Failed to load map.'));
      });
    });
  }
}

// ---------------------------------------------------------------------------
// MapLoadDialog — port of mindustry.editor.MapLoadDialog (basic)
// ---------------------------------------------------------------------------

class MapLoadDialogImpl extends BaseDialog {
  private selected: GameMap | null = null;

  constructor(private readonly loader: (map: GameMap) => void) {
    super(bundleGet('editor.loadmap', 'Load Map'), dialogStyle());

    this.shown(() => this.rebuild());
    this.hidden(() => { this.selected = null; });
    this.resized(() => this.rebuild());

    this.buttons.defaults().size(210, 64);
    this.buttons.button(bundleGet('cancel', 'Cancel'), () => this.hide());
    this.buttons.button(bundleGet('load', 'Load'), () => {
      if (this.selected !== null) {
        this.loader(this.selected);
        this.hide();
      }
    }).disabled(() => this.selected === null);
    this.addCloseListener();
    this.makeButtonOverlay();
  }

  private rebuild(): void {
    this.cont.clearChildren();
    const group = new ButtonGroup<Button>();

    let i = 0;
    const cols = Math.max(Math.trunc((Core.graphics?.width ?? 800) / 300), 1);

    const table = new Table();
    table.defaults().size(250, 90).pad(4);
    table.margin(10);

    const pane = new ScrollPane(table);
    pane.setFadeScrollBars(false);
    pane.setScrollingDisabledX(true);

    for (const map of maps.all) {
      const cell = table.button((b) => {
        b.margin(8);
        const preview = new Image(null, 'fit');
        b.add(preview).padLeft(5).size(64);
        void maps.getPreview(map).then((pixmap) => {
          try {
            preview.setDrawable(new TextureRegionDrawable(pixmapRegion(pixmap)));
          } catch { /* GL not ready */ }
        }).catch(() => undefined);
        b.add(map.name()).wrap().grow().left().padLeft(5);
      }, Styles.grayt as unknown as ButtonStyle, () => {
        this.selected = map;
      });
      cell.margin(8).checked(() => this.selected === map);
      group.add(cell.get());

      if (++i % cols === 0) table.row();
    }

    group.clear(); // uncheckAll — the port's ButtonGroup lacks it; clear instead

    if (maps.all.length === 0) {
      table.add(bundleGet('maps.none', 'No maps found.')).center();
    } else {
      this.cont.add(bundleGet('editor.selectmap', 'Select a map to load:'));
    }

    this.cont.row();
    this.cont.add(pane);
  }
}

// ---------------------------------------------------------------------------
// MapEditorDialog — port of mindustry.editor.MapEditorDialog
// ---------------------------------------------------------------------------

class MapEditorDialogImpl extends BaseDialog {
  private readonly view = new MapView();
  private readonly menu: BaseDialog;
  private readonly infoDialog: MapInfoDialogImpl;
  private readonly resizeDialog: MapResizeDialogImpl;
  private readonly generateDialog: MapGenerateDialogImpl;
  private readonly loadDialog: MapLoadDialogImpl;
  private readonly sectorGenDialog: SectorGenerateDialogImpl;
  private blockSelection: Table | null = null;
  private lastModeTable: Table | null = null;
  /** Java MapEditorDialog.shownWithMap (L51) — true when show() follows a
   *  beginEditMap, so the shown() listener keeps the loaded map instead of
   *  resetting to a fresh 200x200 (MapEditorDialog.java L296-302). */
  private shownWithMap = false;

  constructor() {
    super(''); // Java: super("")
    this.setFillParent(true);

    // Java MapEditorDialog ctor L57: background(Styles.black) — OPAQUE black
    // (Styles.black = whiteui tinted rgba(0,0,0,1)). black6 (60% alpha) let
    // the main menu render through the editor body; vanilla fully hides it.
    this.setBackground(Styles.black);
    this.margin(0);

    this.infoDialog = new MapInfoDialogImpl(() => {
      this.generateDialog.show();
    });

    this.resizeDialog = new MapResizeDialogImpl((width, height, shiftX, shiftY) => {
      if (!(editor.width() === width && editor.height() === height && shiftX === 0 && shiftY === 0)) {
        editor.resize(width, height, shiftX, shiftY);
      }
    });

    this.generateDialog = new MapGenerateDialogImpl();

    this.loadDialog = new MapLoadDialogImpl((map) => {
      void editor.beginEditMap(map).catch((e) => {
        console.error('[editor] load failed', e);
        showErrorMessage(bundleGet('editor.errorload', 'Failed to load map.'));
      });
    });

    this.sectorGenDialog = new SectorGenerateDialogImpl();

    this.menu = this.buildMenu();

    this.update(() => {
      const scene = this.getScene();
      if (scene !== null && scene.getKeyboardFocus() === this) this.doInput();
    });

    this.shown(() => {
      // Java MapEditorDialog.java L290-305: clear the undo stack + focus the
      // view for scrolling; a show WITHOUT a preloaded map (a fresh open —
      // vanilla only reaches here via EditorMapsDialog's New Map) resets
      // logic/rules and begins a blank 200x200 map. beginEditMap sets
      // shownWithMap so the loaded map survives.
      editor.ops.clear();
      Core.scene?.setScrollFocus(this.view);
      if (!this.shownWithMap) {
        // clear units, rules and other unnecessary stuff
        logic.reset();
        state.rules = new GameRules();
        // web-port addition: keeps editor-placed buildings inert (Java uses
        // EditorTiles that never create buildings)
        state.rules.editor = true;
        editor.beginEdit(200, 200);
      }
      this.shownWithMap = false;

      this.build(); // Java: shown(this::build) (L313)
    });

    this.hidden(() => {
      this.lastModeTable?.remove();
      this.lastModeTable = null;
    });
  }

  // -- the "@menu" BaseDialog -------------------------------------------------

  private buildMenu(): BaseDialog {
    const menu = new BaseDialog(bundleGet('menu', 'Menu'), dialogStyle());
    menu.addCloseButton();

    const swidth = 180;

    menu.cont.table((t) => {
      t.defaults().size(swidth, 60).padBottom(5).padRight(5).padLeft(5);

      // icons 1:1 with Java MapEditorDialog.java L73-139
      t.button(bundleGet('editor.savemap', 'Save Map'), Icon.save, () => { void this.save(); });

      t.button(bundleGet('editor.mapinfo', 'Map Info'), Icon.pencil, () => {
        this.infoDialog.show();
        menu.hide();
      });

      t.row();

      t.button(bundleGet('editor.generate', 'Generate'), Icon.terrain, () => {
        this.generateDialog.show();
        menu.hide();
      });

      t.button(bundleGet('editor.resize', 'Resize'), Icon.resize, () => {
        this.resizeDialog.show();
        menu.hide();
      });

      t.row();

      // Java: import menu (createDialog) — Import Map / Import File / Import
      // Image File (MapEditorDialog.java L94-121; outer button Icon.download)
      t.button(bundleGet('editor.import', 'Import'), Icon.download, () => {
        createMenuDialog(bundleGet('editor.import', 'Import'), [
          {
            name: bundleGet('editor.importmap', 'Import Map'),
            description: bundleGet('editor.importmap.description', 'Import an already existing map'),
            icon: Icon.download,
            run: () => this.loadDialog.show(),
          },
          {
            name: bundleGet('editor.importfile', 'Import File'),
            description: bundleGet('editor.importfile.description', 'Import an external map file'),
            icon: Icon.file,
            run: () => this.importMapFile(),
          },
          {
            name: bundleGet('editor.importimage', 'Import Image File'),
            description: bundleGet('editor.importimage.description', 'Import an external map image file'),
            icon: Icon.fileImage,
            run: () => this.importImageFile(),
          },
        ], () => menu.hide()).show();
      });

      // Java: export menu (createDialog) — Export File (.msav) / Export
      // Terrain Image (.png) (MapEditorDialog.java L122-132; Icon.upload)
      t.button(bundleGet('editor.export', 'Export'), Icon.upload, () => {
        createMenuDialog(bundleGet('editor.export', 'Export'), [
          {
            name: bundleGet('editor.exportfile', 'Export File'),
            description: bundleGet('editor.exportfile.description', 'Export a map file'),
            icon: Icon.file,
            run: () => {
              void this.save().then((map) => {
                if (map !== null) void maps.exportMap(map, `${map.name()}.msav`);
              });
            },
          },
          {
            name: bundleGet('editor.exportimage', 'Export Terrain Image'),
            description: bundleGet('editor.exportimage.description', 'Export an image file containing only basic terrain'),
            icon: Icon.fileImage,
            run: () => {
              void this.exportTerrainImage();
            },
          },
        ], () => menu.hide()).show();
      });

      t.row();

      // Java: editInGame (L326-365) — plays the map in editor mode with a
      // player unit; the in-game editor renderer/input is not ported, so the
      // button keeps the honest Java-disabled visual (no toast).
      const ingame = t.button(bundleGet('editor.ingame', 'Edit In-Game'), Icon.right, () => {
        console.warn('[editor] in-game editing is not ported');
      });
      ingame.get()?.setDisabled(true);

      t.button(bundleGet('editor.playtest', 'Play Test'), Icon.play, () => {
        void this.playtest();
      });
    });

    menu.cont.row();

    menu.cont.button(bundleGet('editor.sectorgenerate', 'Sector Generate'), Icon.terrain, () => {
      menu.hide();
      this.sectorGenDialog.show();
    }).padTop(-3).size(swidth * 2 + 10, 60);

    menu.cont.row();

    menu.cont.button(bundleGet('quit', 'Quit'), Icon.exit, () => {
      this.tryExit();
      menu.hide();
    }).padTop(1).size(swidth * 2 + 10, 60);

    return menu;
  }

  // -- main layout (MapEditorDialog.build) -------------------------------------

  private build(): void {
    const size = isMobile() ? 50 : 58;

    this.clearChildren();

    this.table((cont) => {
      cont.left();

      // ---- left column: tools, teams, brush, checkboxes ----
      cont.table((mid) => {
        mid.top();

        const tools = new Table();
        tools.top();

        const group = new ButtonGroup<ImageButton>();
        const lastTable: { table: Table | null } = { table: null };

        const addTool = (tool: EditorToolDef): void => {
          const button = new ImageButton(Icon[tool.name] ?? Icon.editor, Styles.squareTogglei as ImageButtonStyle);
          button.clicked(() => {
            this.view.setTool(tool);
            if (lastTable.table !== null) {
              lastTable.table.remove();
              lastTable.table = null;
            }
          });
          button.update(() => button.setChecked(this.view.getTool() === tool));
          group.add(button);

          if (tool.altModes.length > 0 && !isMobile()) {
            // desktop: right-click opens the alt mode popup
            button.clicked(KeyCode.mouseRight, () => {
              if (lastTable.table !== null) lastTable.table.remove();

              const table = new Table(Styles.black6);
              table.defaults().size(300, 70);

              for (let i = 0; i < tool.altModes.length; i++) {
                const mode = i;
                const name = tool.altModes[i];

                table.button((b) => {
                  b.left();
                  b.marginLeft(6);
                  b.setStyle(Styles.flatTogglet as TextButtonStyle);
                  b.add(bundleGet(`toolmode.${name}`, name)).left();
                  b.row();
                  b.add(bundleGet(`toolmode.${name}.description`, '')).color(Color.gray).left();
                }, Styles.flatTogglet as unknown as ButtonStyle, () => {
                  tool.mode = (tool.mode === mode ? -1 : mode);
                  table.remove();
                  lastTable.table = null;
                }).update((b) => b.setChecked(tool.mode === mode));
                table.row();
              }

              table.update(() => {
                const v = button.localToStageCoordinates(new Vec2(0, 0));
                table.setPosition(v.x, v.y, Align.topLeft);
                if (!this.isShown()) {
                  table.remove();
                  lastTable.table = null;
                }
              });

              table.pack();
              table.act(1 / 60);

              this.addChild(table);
              lastTable.table = table;
              this.lastModeTable = table;
            });
          }

          // mode indicator label (M1/M2/…)
          const mode = new Label('');
          mode.setColor(new Color().setHex('#e55454')); // Pal.remove
          mode.update(() => mode.setText(tool.mode === -1 ? '' : `M${tool.mode + 1} `));
          mode.setAlignment(Align.bottomRight, Align.bottomRight);
          mode.touchable = 'disabled';

          tools.stack(button, mode);
        };

        tools.defaults().size(size, size);

        tools.button(Icon.menu, Styles.flati as ImageButtonStyle, () => this.menu.show());

        const grid = tools.button(Icon.grid, Styles.squareTogglei as ImageButtonStyle, () => {
          this.view.setGrid(!this.view.isGrid());
        }).get();
        grid.update(() => grid.setChecked(this.view.isGrid()));

        addTool(toolDefs.zoom);

        tools.row();

        const undo = tools.button(Icon.undo, Styles.flati as ImageButtonStyle, () => this.undo()).get();
        const redo = tools.button(Icon.redo, Styles.flati as ImageButtonStyle, () => this.redo()).get();

        addTool(toolDefs.pick);

        tools.row();

        undo.setDisabled(() => !editor.ops.canUndo());
        redo.setDisabled(() => !editor.ops.canRedo());
        grid.update(() => grid.setChecked(this.view.isGrid()));

        addTool(toolDefs.line);
        addTool(toolDefs.pencil);
        addTool(toolDefs.eraser);

        tools.row();

        addTool(toolDefs.fill);
        addTool(toolDefs.spray);

        // rotation button (icon rotates with editor.rotation)
        const rotate = tools.button(Icon.right, Styles.flati as ImageButtonStyle, () => {
          editor.rotation = (editor.rotation + 1) % 4;
        }).get();
        rotate.update(() => {
          rotate.rotation = editor.rotation * 90;
          rotate.setOrigin(Align.center);
        });

        tools.row();

        tools.image(Styles.whiteui, Pal.gray).colspan(3).height(4).width(size * 3 + 3);
        tools.row();

        // team grid
        const teamgroup = new ButtonGroup<Button>();

        let i = 0;
        for (const team of Team.baseTeams) {
          if (team == null) continue;
          const cell = tools.button((b) => {
            b.margin(4);
            const img = new Image(Styles.whiteui);
            img.setColor(team.color);
            b.add(img).grow();
          }, Styles.clearNoneTogglei as unknown as ButtonStyle, () => {
            editor.drawTeam = team;
          });
          cell.update((b) => b.setChecked(editor.drawTeam === team));
          teamgroup.add(cell.get());

          if (i++ % 3 === 2) tools.row();
        }

        mid.add(tools).top().padBottom(-6);

        mid.row();

        // brush slider with the "@editor.brush" label on top
        mid.table(Styles.underline, (t) => {
          const sliderCell = t.slider(0, MapEditor.brushSizes.length - 1, 1, 0, (f) => {
            editor.brushSize = MapEditor.brushSizes[Math.trunc(f)];
          });
          const slider = sliderCell.get();
          for (let j = 0; j < MapEditor.brushSizes.length; j++) {
            if (MapEditor.brushSizes[j] === editor.brushSize) slider.setValue(j);
          }

          const label = new Label(bundleGet('editor.brush', 'Brush'));
          label.setAlignment(Align.center, Align.center);
          label.touchable = 'disabled';

          t.top().stack(slider, label).width(size * 3 - 20).padTop(4);
          t.row();
        }).padTop(5).growX().top();

        mid.row();

        mid.check(bundleGet('editor.showblocks', 'Show Blocks'), editor.showBuildings, (b) => {
          editor.showBuildings = b;
          this.view.rebuildAll();
        }).pad(2).growX().left();
        mid.row();
        mid.check(bundleGet('editor.showterrain', 'Show Terrain'), editor.showTerrain, (b) => {
          editor.showTerrain = b;
          this.view.rebuildAll();
        }).pad(2).growX().left();
        mid.row();
        mid.check(bundleGet('editor.showfloor', 'Show Floor'), editor.showFloor, (b) => {
          editor.showFloor = b;
          this.view.rebuildAll();
        }).pad(2).growX().left();
        mid.row();

        if (!isMobile()) {
          textIconButton(mid, bundleGet('editor.center', 'Center'), Icon.move, Styles.flatt as TextButtonStyle, () => {
            this.view.center();
          }).growX().margin(9).height(50);
        }
      }).margin(0).left().growY();

      // ---- middle: the map view ----
      cont.table((t) => t.add(this.view).grow()).grow();

      // ---- right: block selection ----
      cont.table((t) => this.addBlockSelection(t)).right().growY();
    }).grow();
  }

  /** MapEditorDialog.addBlockSelection. */
  private addBlockSelection(cont: Table): void {
    this.blockSelection = new Table();
    const pane = new ScrollPane(this.blockSelection);
    pane.setFadeScrollBars(false);
    // W17-A13 (R9-8): Java HudFragment.java L69-75 — the editor block
    // selection pane RELEASES the scene scroll focus once the cursor is no
    // longer over it (same pattern as the build menu,
    // PlacementFragment.java L679-686), so a stray scroll focus can never
    // wedge the wheel-zoom gate (`!scene.hasScroll()`).
    pane.update(() => {
      if (pane.hasScroll()) {
        const scene = Core.scene;
        if (scene == null) return;
        const result = scene.getHoverElement();
        if (result == null || !result.isDescendantOf(pane)) {
          scene.setScrollFocus(null);
        }
      }
    });

    cont.table((search) => {
      search.image(Icon.zoom).padRight(8);
      search.field('', (text) => this.rebuildBlockSelection(text)).growX()
        .maxTextLength(50).get().setMessageText(bundleGet('players.search', 'Search...'));
    }).growX().pad(-2).padLeft(6);
    cont.row();
    cont.table(Styles.underline, (extra) => {
      const label = new Label('');
      label.setAlignment(Align.center, Align.center);
      label.update(() => label.setText(localizedName(editor.drawBlock)));
      extra.add(label).width(200).center().wrap();
    }).growX();
    cont.row();
    cont.add(pane).expandY().growX().top().left();

    this.rebuildBlockSelection('');
  }

  /** MapEditorDialog.rebuildBlockSelection. */
  private rebuildBlockSelection(searchText: string): void {
    const blockSelection = this.blockSelection;
    if (blockSelection === null) return;
    blockSelection.clearChildren();

    // Java sort: cores first, then non-synthetic, then non-ore-overlay, by id
    const blocksOut = content.byType(ContentType.block) as Block[];
    blocksOut.sort((b1, b2) => {
      const core = -Number(b1.name.startsWith('core-')) - -Number(b2.name.startsWith('core-'));
      if (core !== 0) return core;
      const synth = Number(b1.synthetic()) - Number(b2.synthetic());
      if (synth !== 0) return synth;
      const ore = Number(b1.isOverlay()) - Number(b2.isOverlay());
      if (ore !== 0) return ore;
      return b1.id - b2.id;
    });

    let i = 0;
    const search = searchText.trim().replace(/ +/g, ' ').toLowerCase();

    for (const block of blocksOut) {
      const region = Core.atlas?.opt(block.uiIcon) ?? null;

      if (region == null || !block.inEditor
        || block.buildVisibility === BuildVisibility.debugOnly
        || (searchText.length > 0 && !localizedName(block).toLowerCase().includes(search))
      ) continue;

      const icon = new TextureRegionDrawable(region);
      const cell = blockSelection.button(icon, Styles.clearNoneTogglei as ImageButtonStyle, () => {
        editor.drawBlock = block;
      });
      cell.size(50).tooltip(localizedName(block));
      cell.update((b) => b.setChecked(editor.drawBlock === block));
      cell.get().resizeImage(8 * 4);

      const cols = isMobile() ? 4 : 6;
      if (++i % cols === 0) blockSelection.row();
    }

    if (i === 0) {
      blockSelection.add(bundleGet('none.found', 'No results.')).padLeft(54).padTop(10);
    }
  }

  // -- save / playtest (MapEditorDialog.save / playtest) ------------------------

  /**
   * Java MapEditorDialog.save (L326-367): rules JSON goes into the map tags
   * ("rules"), stale width/height tags are dropped, and the transient editor
   * / allowEditRules flags never leak into the saved rules.
   */
  private async save(): Promise<GameMap | null> {
    try {
      const name = (editor.tags.get('name') ?? '').trim();

      if (name.length === 0) {
        this.infoDialog.show();
        showErrorMessage(bundleGet('editor.save.noname', 'Please name the map before saving.'));
        return null;
      }

      // don't overwrite built-in maps (Maps.saveMap would reuse their file)
      const existing = maps.all.find((m) => m.name().toLowerCase() === name.toLowerCase()) ?? null;
      if (existing !== null && !existing.custom) {
        showErrorMessage(bundleGet('editor.save.overwrite', 'A built-in map with this name already exists.'));
        return null;
      }

      // Java: isEditor trick — editor/allowEditRules are stripped for the JSON
      // write, then the editor flag is restored.
      const isEditor = state.rules.editor;
      state.rules.editor = false;
      state.rules.allowEditRules = false;
      editor.tags.set('rules', state.rules.toJson());
      editor.tags.delete('width');
      editor.tags.delete('height');
      state.rules.editor = isEditor;

      try {
        const map = await maps.saveMap(editor.tags);
        showInfoFade(bundleGet('editor.saved', 'Map saved.'));
        // W18-A9 (item 21): Java save() hides only the sub-menu (L439) — the
        // editor STAYS OPEN, so the session (and its WIP snapshot) continues;
        // the refresh syncs the snapshot with the just-saved tags (name…).
        scheduleWipSnapshot();
        return map;
      } catch (e) {
        console.error('[editor] save failed', e);
        showErrorMessage(bundleGet('editor.errorload', 'Failed to save map.'));
        return null;
      }
    } finally {
      // Java: menu.hide() runs on every save() path (MapEditorDialog.java
      // L439, after the name/builtin checks and the write).
      this.menu.hide();
    }
  }

  /**
   * Import File — Java FileChooser.open(mapExtension) → editor.beginEdit(
   * MapIO.createMap(file, true)) (MapEditorDialog.java L96-105). Web: a
   * hidden file input (platform.showFileChooser) → maps.importMap (saves
   * into the custom-map directory + validates) → editor.beginEditMap.
   */
  private importMapFile(): void {
    platform.showFileChooser({
      filters: [`.${Vars.mapExtension}`],
      onSelect: (file) => {
        void (async () => {
          try {
            const map = await maps.importMap(file);
            await editor.beginEditMap(map);
          } catch (e) {
            // Java maps.tryCatchMapError → ui.showException("@editor.errorload")
            console.error('[editor] import failed', e);
            showErrorMessage(bundleGet('editor.errorload', 'Failed to load map.'));
          }
        })();
      },
    });
  }

  /**
   * Import Image File — Java FileChooser.open("png") → Pixmap →
   * editor.beginEdit(pixmap) with the MapResizeDialog.maxSize limit
   * (MapEditorDialog.java L107-121). Web: file input → createImageBitmap →
   * Pixmap.fromImage → beginEditPixmap.
   */
  private importImageFile(): void {
    platform.showFileChooser({
      filters: ['image/png', '.png'],
      onSelect: (file) => {
        void (async () => {
          try {
            const bitmap = await createImageBitmap(file);
            if (bitmap.width > MapResizeDialogImpl.maxSize || bitmap.height > MapResizeDialogImpl.maxSize) {
              throw new Error(`Image is too large (maximum size is ${MapResizeDialogImpl.maxSize}x${MapResizeDialogImpl.maxSize})`);
            }
            const pixmap = Pixmap.fromImage(bitmap);
            bitmap.close();
            editor.beginEditPixmap(pixmap);
          } catch (e) {
            console.error('[editor] image import failed', e);
            showErrorMessage(`${bundleGet('editor.errorload', 'Error loading file.')}\n[gray]${e instanceof Error ? e.message : String(e)}`);
          }
        })();
      },
    });
  }

  /**
   * Export Terrain Image — Java FileChooser.export(name, "png") →
   * MapIO.writeImage(editor.tiles()) + file.writePng (MapEditorDialog.java
   * L124-132). Web: MapIO.writeImage → PNG bytes → platform.shareFile.
   */
  private async exportTerrainImage(): Promise<void> {
    try {
      const name = (editor.tags.get('name') ?? 'unknown').trim() || 'unknown';
      const pixmap = MapIO.writeImage(world.tiles);
      const bytes = await pixmapToPngBytes(pixmap);
      platform.shareFile({ name: `${name}.png`, bytes });
    } catch (e) {
      console.error('[editor] image export failed', e);
      showErrorMessage(bundleGet('editor.errorload', 'Error loading file.'));
    }
  }

  private async playtest(): Promise<void> {
    this.menu.hide();
    const map = await this.save();

    if (map !== null) {
      // same path Custom Game uses: MapPlayDialog → startGame (startGame
      // hides every open dialog, this editor included)
      this.hide();
      // W17-A12 (R9-21): Java playtestDialog.show(map, TRUE)
      // (MapEditorDialog.java L383-387) — the playtesting flag travels to
      // control.playMap → state.playtestingMap = map (Control.java L419), so
      // quitting / losing the playtest RESUMES THE EDITOR (PausedDialog
      // .checkPlaytest → ui.editor.resumeAfterPlaytest) instead of dumping
      // the player at the menu with the half-finished map gone.
      mapPlayDialog().showMap(map, undefined, true);
    }
  }

  /** Java MapEditorDialog.beginEditMap (L508-519): shownWithMap = true →
   *  editor.beginEdit(map) → show(). The shown() listener then keeps the
   *  loaded map (no fresh-200x200 reset). Java wraps this in ui.loadAnd; the
   *  port loads inline like the in-editor Import Map path. On failure the
   *  error dialog is shown here (Java ui.showException "@editor.errorload")
   *  and the rejection propagates so callers can skip their hide() — matching
   *  Java, where a failed load never reaches show(). */
  async beginEditMap(map: GameMap, quiet = false): Promise<void> {
    let failed = false;
    try {
      this.shownWithMap = true;
      await editor.beginEditMap(map);
    } catch (e) {
      failed = true;
      // Java: Log.err(e); ui.showException("@editor.errorload", e)
      console.error('[editor] beginEditMap failed', e);
      // quiet = the WIP-resume path (W18-A9): a stale snapshot is not an
      // error worth a dialog — it is dropped silently and the caller falls
      // back to the map list.
      if (!quiet) showErrorMessage(bundleGet('editor.errorload', 'Failed to load map.'));
    }
    if (!failed) this.show();
    else throw new Error('beginEditMap failed');
  }

  /** Java MapView access — MapEditorDialog.getView() (L521-523). */
  getView(): MapView { return this.view; }

  private tryExit(): void {
    // Java MapEditorDialog.tryExit (L789-795)
    showConfirm(bundleGet('confirm', 'Confirm'), bundleGet('editor.unsaved', 'Are you sure you want to exit? Unsaved changes will be lost.'), () => {
      // W18-A9 (item 21): Java discards the in-memory editor map here — the
      // web session snapshot goes with it, keeping "unsaved changes will be
      // lost" literally true.
      void clearWipSnapshot();
      // clears data patches
      logic.reset();
      this.hide();
    });
  }

  private undo(): void {
    editor.ops.undo((snaps) => {
      this.applySnapshots(snaps);
    });
  }

  private redo(): void {
    editor.ops.redo((snaps) => {
      this.applySnapshots(snaps);
    });
  }

  private applySnapshots(snaps: TileSnapshot[]): void {
    for (const s of snaps) {
      if (!world.tiles.in(s.x, s.y)) continue;
      const tile = world.rawTile(s.x, s.y);
      editor.mutate(tile, (t) => {
        t.setFloor(blockById(s.floor));
        if (s.overlay !== 0) t.setOverlay(blockById(s.overlay));
        else t.clearOverlay();
        const block = blockById(s.block);
        if (s.team >= 0 && block.hasBuilding()) {
          t.setBlock(block, Team.get(s.team), s.rotation);
        } else {
          t.setBlock(block);
        }
      });
    }
  }

  // -- keyboard input (MapEditorDialog.doInput) ----------------------------------

  private doInput(): void {
    const input = Core.input;
    if (input == null) return;

    // Java MapEditorDialog.doInput L737-749 (W15-P1, R2 MED#4): ctrl+1..9
    // selects the current tool's ALT MODE; tool hotkeys only fire when ctrl
    // is NOT held (else ctrl+G switches to fill while toggling the grid,
    // ctrl+R to spray).
    if (input.ctrl()) {
      // alt mode select
      for (let i = 0; i < this.view.getTool().altModes.length; i++) {
        if (i + 1 < KeyCodeNumbers.length && input.keyTap(KeyCodeNumbers[i + 1]!)) {
          this.view.getTool().mode = i;
        }
      }
    } else {
      for (const tool of EditorToolAll) {
        if (input.keyTap(tool.key)) {
          this.view.setTool(tool);
          break;
        }
      }
    }

    if (input.keyTap(KeyCode.escape)) {
      if (!this.menu.isShown()) this.menu.show();
    }

    if (input.keyTap(KeyCode.r)) {
      editor.rotation = Mathf.mod(editor.rotation + 1, 4);
    }

    if (input.keyTap(KeyCode.e)) {
      editor.rotation = Mathf.mod(editor.rotation - 1, 4);
    }

    // ctrl keys (undo, redo, save)
    if (input.ctrl()) {
      if (input.keyTap(KeyCode.z)) {
        if (input.shift()) this.redo();
        else this.undo();
      }

      if (input.keyTap(KeyCode.y)) {
        this.redo();
      }

      if (input.keyTap(KeyCode.s)) {
        void this.save();
      }

      if (input.keyTap(KeyCode.g)) {
        this.view.setGrid(!this.view.isGrid());
      }
    }
  }
}

let editorInstance: MapEditorDialogImpl | null = null;

/** The MapEditorDialog factory (ui.editor — MapEditorDialog.java). Typed as
 *  the impl so in-module callers can use beginEditMap (Java callers use the
 *  concrete MapEditorDialog type the same way). */
export function editorDialog(): MapEditorDialogImpl {
  if (editorInstance == null) editorInstance = new MapEditorDialogImpl();
  return editorInstance;
}

/**
 * W17-A12 (R9-21): Java MapEditorDialog.resumeAfterPlaytest (L370-372) —
 * `beginEditMap(map.file)`. Called when a playtested game is quit or lost
 * (PausedDialog.checkPlaytest L167-175 / GameOverDialog L133-140): the
 * playtest SAVED the map first, so the saved file re-opens in the editor and
 * NO unsaved edits are lost. state.playtestingMap carries the GameMapInfo
 * snapshot (Control.java L419 stores the Map); the GameMap is re-resolved
 * from the registry by name — identical file, same round-trip Java makes
 * through map.file.
 */
export async function resumeAfterPlaytest(mapInfo: GameMapInfo): Promise<boolean> {
  const map = maps.byName(mapInfo.name);
  if (map == null) {
    // no registry entry (map deleted / storage cleared): fall back to the
    // plain menu exit instead of a broken editor session
    console.warn('[editor] resumeAfterPlaytest: map not found:', mapInfo.name);
    return false;
  }
  try {
    // The playtest ran with the HUD up; Java's logic.reset() → menu state
    // leaves no HUD behind (the loading screen replaces the scene). Hide the
    // port's HUD + any lingering dialogs (e.g. the pause menu) so the editor
    // shows on a clean scene, like ui.loadAnd(beginEditMap) does in Java.
    // (Lazy import: ui.ts statically imports this module — UI.hideHUD is a
    // runtime call, so a dynamic import avoids extending that cycle.)
    const { UI } = await import('./ui');
    UI.hideHUD();
    const scene = Core.scene;
    if (scene != null) {
      for (const child of [...scene.getElements().getChildren()]) {
        if (child instanceof Dialog && child !== editorDialog()) child.hide();
      }
    }
    await editorDialog().beginEditMap(map);
    return true;
  } catch {
    // beginEditMap already showed the "@editor.errorload" dialog
    return false;
  }
}

// ---------------------------------------------------------------------------
// EditorMapsDialog — port of mindustry/ui/dialogs/EditorMapsDialog.java.
// This is ui.maps: the MAIN-MENU "Editor" entry point. Java never opens
// MapEditorDialog directly from the menu — MenuFragment.java L147 (mobile) and
// L222 (desktop) both run `checkPlay(ui.maps::show)`, and UI.java L58 declares
// `public EditorMapsDialog maps`. The dialog is a MapListDialog with
// displayType=true ("@maps" title, per-card custom/builtin type label) whose
// buildButtons() adds "New Map" + "Import Map" and whose showMap() opens the
// map info dialog with "Open In Editor" / "Delete".
// ---------------------------------------------------------------------------

/** Java Maps.defaultMapNames (Maps.java) — the only built-in maps Java lists
 *  in maps.all() (campaign sector maps load via loadInternalMap instead).
 *  Same list as dialogs.ts DEFAULT_MAP_NAMES (not exported there). */
const EDITOR_DEFAULT_MAP_NAMES = new Set([
  'maze', 'fortress', 'labyrinth', 'islands', 'tendrils', 'caldera', 'wasteland', 'shattered',
  'fork', 'triad', 'mudFlats', 'moltenLake', 'archipelago', 'debrisField', 'domain', 'veins',
  'glacier', 'passage',
]);

/** Java Maps.defaultMaps() over the port's map list. */
function editorDefaultMaps(): GameMap[] {
  return maps.all.filter((m) => !m.custom && m.fi !== null
    && EDITOR_DEFAULT_MAP_NAMES.has(m.fi.nameWithoutExtension()));
}

/** Strings.capitalize (arc) — same helper dialogs.ts keeps private. */
function capitalizeFirst(s: string): string {
  return s.length === 0 ? s : s[0].toUpperCase() + s.substring(1);
}

/** Java Core.graphics.isPortrait() — height > width. Local copy of
 *  mobileui.ts's isPortrait (importing it here would cycle
 *  dialogs-editor → mobileui → ui → dialogs-editor). */
function editorIsPortrait(): boolean {
  const g = Core.graphics;
  return g != null && g.height > g.width;
}

/** Core.bundle.format — same helper shape as dialogs.ts bundleFormat. */
function editorBundleFormat(key: string, args: (string | number)[], def: string): string {
  const b = Core.bundle;
  if (b == null || !b.has(key)) return def;
  return b.get(key, args);
}

/** mindustry.ui.BorderImage 1:1 (same port as dialogs.ts keeps private) —
 *  an Image that strokes a border around the drawn image. */
class EditorBorderImage extends Image {
  thickness = 4;
  pad = 0;
  borderColor: Color = Pal.gray.cpy();

  constructor(drawable?: import('@/game/arc/scene/drawable').Drawable | TextureRegion | string | null, thickness = 4) {
    super(drawable ?? null);
    this.thickness = thickness;
  }

  draw(batch: SpriteBatch): void {
    super.draw(batch);
    const t = this.thickness;
    if (t <= 0 || this.getDrawable() == null) return;
    const x = this.x + this.imageX - this.pad;
    const y = this.y + this.imageY - this.pad;
    const w = this.imageW * this.scaleX + this.pad * 2;
    const h = this.imageH * this.scaleY + this.pad * 2;
    const prev = Draw.getColor();
    Draw.color(this.borderColor.r, this.borderColor.g, this.borderColor.b, this.parentAlpha);
    Fill.crect(x - t / 2, y - t / 2, w + t, t); // top edge
    Fill.crect(x - t / 2, y + h - t / 2, w + t, t); // bottom edge
    Fill.crect(x - t / 2, y + t / 2, t, h - t); // left edge
    Fill.crect(x + w - t / 2, y + t / 2, t, h - t); // right edge
    Draw.color(prev);
    void batch;
  }
}

/** EditorMapsDialog (extends the MapListDialog web subset, displayType=true). */
class EditorMapsDialogImpl extends BaseDialog {
  private searchString: string | null = null;
  private readonly mapTable = new Table();
  private searchField: TextField | null = null;
  /** Java MapListDialog.activeDialog (the open info/filter dialog, hidden on resize). */
  private activeDialog: BaseDialog | null = null;

  /** Java MapListDialog filter state (persisted settings keys). */
  private readonly modes = new Set<Gamemode>();
  private showBuiltIn = true;
  private showCustom = true;
  private searchAuthor = false;
  private searchDescription = false;
  private prioritizeCustom = false;

  constructor() {
    super(bundleGet('maps', 'Maps'), dialogStyle()); // Java: super("@maps", true)

    // Java MapListDialog ctor (L47-64)
    this.buttons.remove();
    this.addCloseListener();
    this.shown(() => this.setup());
    this.resized(() => {
      if (this.activeDialog != null) this.activeDialog.hide();
      this.setup();
    });
  }

  /** Java MapListDialog.show() (L373-382): focus the search field on desktop. */
  show(stage?: Scene): Dialog {
    // W18-A9 (item 21): an interrupted editor session (page reload mid-edit)
    // resumes in place of the map list — the web equivalent of Java's editor
    // Dialog still being open when the process resumes. No snapshot (clean
    // Quit / never edited) → the normal map list, exactly Java.
    void tryResumeEditorSession().then((resumed) => {
      if (resumed) this.hide();
    });
    super.show(stage);
    if (!Vars.mobile && this.searchField != null) Core.scene?.setKeyboardFocus(this.searchField);
    return this;
  }

  /** EditorMapsDialog.buildButtons (Java L26-53): New Map + Import Map. */
  private buildButtons(): void {
    this.buttons.button(bundleGet('editor.newmap', 'New Map'), Icon.add, () => {
      // Java L28: ui.showTextInput("@editor.newmap", "@editor.mapname", "", text -> ...)
      showTextInputLocal(bundleGet('editor.newmap', 'New Map'), bundleGet('editor.mapname', 'Map Name:'), 32, '', (text) => {
        const show = (): void => {
          this.hide();
          editorDialog().show();
          editor.tags.set('name', text);
          Events.fire(new MapMakeEvent());
        };

        if (maps.byName(text) != null) {
          showErrorMessage(bundleGet('editor.exists', 'A map with this name already exists.'));
        } else {
          show();
        }
      });
    }).size(210, 64);

    // Java L44-52: FileChooser.open(mapExtension) → tryImportMap (web subset:
    // one file per pick; the name-conflict overwrite confirm is a gap)
    this.buttons.button(bundleGet('editor.importmap', 'Import Map'), Icon.upload, () => {
      platform.showFileChooser({
        filters: [`.${Vars.mapExtension}`],
        onSelect: (file) => {
          void maps.importMap(file).then(() => {
            this.setup();
          }).catch((e) => {
            console.error('[editor-maps] import failed', e);
            showErrorMessage(bundleGet('editor.errorload', 'Failed to load map.'));
          });
        },
      });
    }).size(210, 64);
  }

  /** MapListDialog.setup() (Java L70-109) with the EditorMapsDialog buttons. */
  private setup(): void {
    this.makeButtonOverlay();
    this.buttons.clearChildren();

    this.searchString = null;

    // Java L80-85: portrait + displayType → double-width back button
    if (editorIsPortrait()) {
      this.buttons.button(bundleGet('back', 'Back'), Icon.left, () => this.hide()).size(210 * 2, 64).colspan(2);
      this.buttons.row();
    } else {
      this.buttons.button(bundleGet('back', 'Back'), Icon.left, () => this.hide()).size(210, 64);
    }

    this.buildButtons();

    this.cont.clearChildren();

    this.rebuildMaps();

    const pane = new ScrollPane(this.mapTable);
    pane.setFadeScrollBars(false);
    pane.setScrollingDisabledX(true);

    const search = new Table();
    search.add(new Image(Icon.zoom ?? null));
    this.searchField = search.field('', (t) => {
      this.searchString = t.length > 0 ? t.toLowerCase() : null;
      this.rebuildMaps();
    }).maxTextLength(50).growX().get();
    this.searchField.setMessageText(bundleGet('editor.search', 'Search maps...'));

    search.button(Icon.filter ?? null, Styles.emptyi, () => this.showMapFilters())
      .tooltip(bundleGet('editor.filters', 'Filter Maps'));

    this.cont.add(search).growX();
    this.cont.row();
    this.cont.add(pane).padLeft(28).uniformX().grow().padBottom(64);
  }

  /** MapListDialog.rebuildMaps() (Java L111-209) — displayType=true cards. */
  private rebuildMaps(): void {
    this.mapTable.clearChildren();
    this.mapTable.marginRight(12);

    const graphics = Core.graphics;
    const maxwidth = graphics != null ? Math.max(Math.floor(graphics.width / 230), 1) : 4;
    const mapsize = 200;
    let noMapsShown = true;

    // Java L122-143: custom maps first toggle, then plainName sort
    let mapList: GameMap[] = [];
    if (this.showCustom) mapList = mapList.concat(maps.customMaps());
    if (this.showBuiltIn) mapList = mapList.concat(editorDefaultMaps());
    mapList = [...new Set(mapList)];
    if (this.prioritizeCustom) {
      mapList = [
        ...mapList.filter((m) => m.custom).sort((a, b) => a.plainName().localeCompare(b.plainName())),
        ...mapList.filter((m) => !m.custom).sort((a, b) => a.plainName().localeCompare(b.plainName())),
      ];
    } else {
      mapList.sort((a, b) => a.plainName().localeCompare(b.plainName()));
    }

    let i = 0;
    for (const map of mapList) {
      let invalid = false;
      for (const mode of this.modes) {
        invalid = invalid || !gamemodeValid(mode, { spawns: map.spawns, teams: map.teams.size });
      }
      if (invalid || (this.searchString != null
        && !map.plainName().toLowerCase().includes(this.searchString)
        && (!this.searchAuthor || !map.plainAuthor().toLowerCase().includes(this.searchString))
        && (!this.searchDescription || !map.plainDescription().toLowerCase().includes(this.searchString)))) {
        continue;
      }

      noMapsShown = false;

      if (i % maxwidth === 0) this.mapTable.row();

      const button = this.mapTable.button('', Styles.grayt as TextButtonStyle, () => this.showMap(map))
        .width(mapsize).bottom().pad(8).get();
      button.clearChildren();
      button.margin(9);
      button.bottom();

      // gamemode icons row (Java L179-190: mode<Name>Small icons, 16px, pad 4)
      button.table((t) => {
        t.left();
        for (const mode of GamemodeAll) {
          if (gamemodeHidden(mode)) continue;
          const icon = Icon.icons.get(`mode${capitalizeFirst(Gamemode[mode])}Small`);
          if (icon != null && gamemodeValid(mode, { spawns: map.spawns, teams: map.teams.size })) {
            t.add(new Image(icon)).size(16).pad(4);
          }
        }
        if (t.getChildren().length === 0) t.add().size(16).pad(4);
      }).left().row();

      const nameCell = button.add(map.name()).width(mapsize - 18).center();
      (nameCell.get() as Label).setEllipsis(true);
      button.row();
      button.add(new Image(Styles.whiteui)).growX().pad(4).color(Pal.gray);
      button.row();
      // preview + 4px gray border (Java L196: stack(Image, BorderImage), fit)
      const preview = new Image(Core.atlas?.opt('nomap') ?? null, 'fit');
      const border = new EditorBorderImage(null, 4);
      border.setScaling('fit');
      button.stack(preview, border).size(mapsize - 20);
      void maps.getPreview(map).then((pixmap) => {
        try {
          const drawable = new TextureRegionDrawable(pixmapRegion(pixmap));
          preview.setDrawable(drawable);
          border.setDrawable(drawable);
        } catch { /* GL not ready */ }
      }).catch(() => undefined); // virtual/broken map — keep the placeholder

      // Java L198-201 (displayType=true): the custom/builtin type label row
      button.row();
      button.add(map.custom ? bundleGet('custom', 'Custom')
        : map.workshop ? bundleGet('workshop', 'Workshop')
          : bundleGet('builtin', 'Built-In')).color(Color.gray).padTop(3);

      i++;
    }

    if (noMapsShown) {
      this.mapTable.add(bundleGet('maps.none', 'No maps found.'));
    }
  }

  /** MapListDialog.showMapFilters() (Java L211-371) — web subset (no mods /
   *  planet filters), same shape as the CustomGameDialog filters. */
  private showMapFilters(): void {
    const settings = (Core.settings as Settings | null) ?? sharedSettings;
    this.showBuiltIn = settings.getBool('editorshowbuiltinmaps', true);
    this.showCustom = settings.getBool('editorshowcustommaps', true);
    this.searchAuthor = settings.getBool('editorsearchauthor', false);
    this.searchDescription = settings.getBool('editorsearchdescription', false);
    this.prioritizeCustom = settings.getBool('editorprioritizecustom', false);

    const dialog = this.activeDialog = new BaseDialog(bundleGet('editor.filters', 'Filter Maps'), dialogStyle());
    dialog.addCloseButton();

    dialog.cont.table((menu) => {
      menu.table((tab) => {
        // Gamemodes (Java L216-234)
        tab.table((t) => {
          t.add(bundleGet('editor.filters.mode')).padBottom(6).row();
          t.table(Styles.button, (left) => {
            for (const mode of GamemodeAll) {
              if (gamemodeHidden(mode)) continue;
              const icon = Icon.icons.get(`mode${capitalizeFirst(Gamemode[mode])}`);
              if (icon == null) continue;
              left.button(icon, Styles.emptyTogglei, () => {
                if (this.modes.has(mode)) this.modes.delete(mode);
                else this.modes.add(mode);
                this.rebuildMaps();
              }).left().size(60).checked(this.modes.has(mode))
                .tooltip(bundleGet(`mode.${Gamemode[mode]}.name`));
            }
          });
        }).expandX().pad(5);
        // Priorities (Java L235-258, web subset: custom only — no modded maps)
        tab.table((t) => {
          t.add(bundleGet('editor.filters.priorities')).padBottom(6).row();
          t.table(Styles.button, (right) => {
            right.button(Icon.players ?? null, Styles.emptyTogglei, () => {
              this.prioritizeCustom = !this.prioritizeCustom;
              settings.putBool('editorprioritizecustom', this.prioritizeCustom);
              this.rebuildMaps();
            }).size(60).checked(this.showCustom && this.prioritizeCustom)
              .tooltip(bundleGet('editor.filters.prioritizecustom'))
              .disabled(!this.showCustom);
          });
        }).expandX().pad(5);
      }).padBottom(10);
      menu.row();

      menu.add(bundleGet('editor.filters.type')).width(120).left().row();
      menu.table(Styles.button, (t) => {
        t.button(bundleGet('custom', 'Custom'), Styles.flatTogglet as TextButtonStyle, () => {
          this.showCustom = !this.showCustom;
          settings.putBool('editorshowcustommaps', this.showCustom);
          if (!this.showCustom) {
            this.prioritizeCustom = false;
            settings.putBool('editorprioritizecustom', false);
          }
          this.rebuildMaps();
        }).size(150, 60).checked(this.showCustom);
        t.button(bundleGet('builtin', 'Built-In'), Styles.flatTogglet as TextButtonStyle, () => {
          this.showBuiltIn = !this.showBuiltIn;
          settings.putBool('editorshowbuiltinmaps', this.showBuiltIn);
          this.rebuildMaps();
        }).size(150, 60).checked(this.showBuiltIn);
      }).padBottom(10);
      menu.row();

      menu.add(bundleGet('editor.filters.search')).width(120).left().row();
      menu.table(Styles.button, (t) => {
        t.button(bundleGet('editor.filters.author'), Styles.flatTogglet as TextButtonStyle, () => {
          this.searchAuthor = !this.searchAuthor;
          settings.putBool('editorsearchauthor', this.searchAuthor);
          this.rebuildMaps();
        }).size(150, 60).checked(this.searchAuthor);
        t.button(bundleGet('editor.filters.description'), Styles.flatTogglet as TextButtonStyle, () => {
          this.searchDescription = !this.searchDescription;
          settings.putBool('editorsearchdescription', this.searchDescription);
          this.rebuildMaps();
        }).size(150, 60).checked(this.searchDescription);
      });
    });

    dialog.hidden(() => {
      if (this.activeDialog === dialog) this.activeDialog = null;
    });
    dialog.show();
  }

  /** EditorMapsDialog.showMap (Java L100-163): the map info dialog with
   *  "Open In Editor" + "Delete". */
  private showMap(map: GameMap): void {
    const dialog = this.activeDialog = new BaseDialog(bundleGet('editor.mapinfo', 'Map Info'), dialogStyle());
    dialog.addCloseButton();

    // Java L105: float mapsize = Core.graphics.isPortrait() ? 160f : 300f;
    const mapsize = editorIsPortrait() ? 160 : 300;
    const table = dialog.cont;

    // Java L108: stack(Image(safeTexture, fit), BorderImage(safeTexture, fit))
    const preview = new Image(Core.atlas?.opt('nomap') ?? null, 'fit');
    const border = new EditorBorderImage(null, 4);
    border.setScaling('fit');
    table.stack(preview, border).size(mapsize);
    void maps.getPreview(map).then((pixmap) => {
      try {
        const drawable = new TextureRegionDrawable(pixmapRegion(pixmap));
        preview.setDrawable(drawable);
        border.setDrawable(drawable);
      } catch { /* GL not ready */ }
    }).catch(() => undefined);

    // Java L110-135: the black description pane (mapname/author/description)
    table.table(Styles.black, (desc) => {
      desc.top();
      const t = new Table();
      t.margin(6);

      const pane = new ScrollPane(t);
      desc.add(pane).grow();

      t.top();
      t.defaults().padTop(10).left();

      t.add(bundleGet('editor.mapname', 'Map Name:')).padRight(10).color(Color.gray).padTop(0);
      t.row();
      t.add(map.name()).growX().wrap().padTop(2);
      t.row();
      t.add(bundleGet('editor.author', 'Author:')).padRight(10).color(Color.gray);
      t.row();
      t.add(!map.custom && (map.tags.get('author') ?? '').length === 0 ? 'Anuke' : map.author())
        .growX().wrap().padTop(2);
      t.row();

      if ((map.tags.get('description') ?? '').length > 0) {
        t.add(bundleGet('editor.description', 'Description:')).padRight(10).color(Color.gray).top();
        t.row();
        t.add(map.description()).growX().wrap().padTop(2);
      }
    }).height(mapsize).width(mapsize);

    table.row();

    // Java L139-148: "@editor.openin" → ui.editor.beginEditMap(map.file)
    table.button(bundleGet('editor.openin', 'Open In Editor'), Icon.export, () => {
      void editorDialog().beginEditMap(map).then(() => {
        dialog.hide();
        this.hide();
      }).catch((e) => {
        // Java: Log.err + showErrorMessage("@error.mapnotfound") — the load
        // error dialog was already shown inside beginEditMap
        console.error('[editor-maps] open failed', e);
      });
    }).fillX().height(54).marginLeft(10);

    // Java L150-160: "@delete" (workshop never applies on web) with confirm
    table.button(bundleGet('delete', 'Delete'), Icon.trash, () => {
      showConfirm(bundleGet('confirm', 'Confirm'), editorBundleFormat('map.delete', [map.name()],
        `Are you sure you want to delete the map "${map.name()}"?`), () => {
        void maps.removeMap(map).then(() => {
          dialog.hide();
          this.setup();
        });
      });
    }).fillX().height(54).marginLeft(10).disabled(!map.custom);

    dialog.show();
  }
}

let editorMapsInstance: EditorMapsDialogImpl | null = null;

/** The EditorMapsDialog factory (ui.maps — EditorMapsDialog.java). The
 *  main-menu Editor button must call this (Java MenuFragment.java
 *  L147/L222 `checkPlay(ui.maps::show)`), NOT editorDialog().show(). */
export function editorMapsDialog(): BaseDialog {
  if (editorMapsInstance == null) editorMapsInstance = new EditorMapsDialogImpl();
  return editorMapsInstance;
}
