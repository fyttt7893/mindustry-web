/**
 * HUD fragments — ports of mindustry.ui.fragments.*:
 *
 *   HudFragment         — paused banner, wave status table (wavepane + skip
 *                         button + wave/enemy/timer text), core items display,
 *                         minimap + menu/pause button (top right), toasts.
 *   PlacementFragment   — bottom-right block inventory: hover info box
 *                         (buttonEdge2), category grid (2 cols of icon
 *                         buttons) + scrollable block grid with tooltips;
 *                         click → control.pickBlock, right click → cancel.
 *   ChatFragment        — minimal chat (Enter/T opens, log with fading
 *                         messages, local echo in singleplayer).
 *
 * The minimap is this wave's OWN fallback (W4-R owns graphics/minimap.ts;
 * when it lands it can replace MinimapElement).
 */
import { Core } from '@/game/core';
import { Group } from '@/game/arc/scene/element';
import { Table } from '@/game/arc/scene/table';
import {
  Label, Image, ImageButton, ScrollPane, ButtonGroup, TextField, ImageButtonStyle,
} from '@/game/arc/scene/widgets';

import type { Drawable } from '@/game/arc/scene/drawable';
import { TextureRegionDrawable } from '@/game/arc/scene/drawable';
import { Color } from '@/game/arc/graphics/color';
import { Pixmap } from '@/game/arc/graphics/pixmap';
import { Texture } from '@/game/arc/graphics/texture';
import { TextureRegion } from '@/game/arc/graphics/region';
import { Draw, Fill } from '@/game/arc/graphics/batch';
import type { SpriteBatch } from '@/game/arc/graphics/batch';
import { Align } from '@/game/arc/graphics/font';
import { KeyCode } from '@/game/arc/input/input';
import { Time } from '@/game/arc/util/time';
import { settings as sharedSettings } from '@/game/arc/settings';
import type { Settings } from '@/game/arc/settings';
import { getSound } from '@/game/arc/audio/audio';
import { state } from '@/game/mindustry/core/state';
import { Events, WaveEvent, ResetEvent, StateChangeEvent } from '@/game/mindustry/core/events';
import { Vars } from '@/game/mindustry/core/vars';
import { content, ContentType } from '@/game/mindustry/core/content';
import { Category, CategoryAll, BuildVisibility } from '@/game/mindustry/world/block';
import type { Block } from '@/game/mindustry/world/block';
import type { Item } from '@/game/mindustry/type/types';
import { world } from '@/game/mindustry/world/world';
import { Team } from '@/game/mindustry/core/teams';
import { colorFor } from '@/game/mindustry/io/mapio';
import { control } from '@/game/mindustry/core/game';
import { UI, labelStyle } from './ui';
import { Styles, Pal } from './styles';
import { Icon, formatIcons } from './icons';
import { showGameOver } from './dialogs';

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

/** Dynamic wrapping label (arc Table.labelWrap(Prov)). */
function labelWrapProv(table: Table, prov: () => string): ReturnType<Table['label']> {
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

/** iconMed (Vars.iconMed = 30). */
const iconMed = 30;
/** dsize (HudFragment.dsize = 65). */
const dsize = 65;
const pauseHeight = 36;

// ---------------------------------------------------------------------------
// Minimap (fallback for W4-R graphics/minimap.ts)
// ---------------------------------------------------------------------------

/**
 * Minimap element: renders the world to a Pixmap with MapIO.colorFor (same
 * color mapping as map previews), uploads it as a texture and draws it.
 * Clicking toggles a zoomed overlay view.
 */
export class MinimapElement extends Table {
  private region: TextureRegion | null = null;
  private lastRebuild = -10000;
  enlarged = false;

  constructor(private readonly baseSize = 148) {
    super();
    this.touchable = 'enabled';
    this.clicked(() => {
      this.enlarged = !this.enlarged;
      this.invalidateHierarchy();
    });
    this.setSize(baseSize, baseSize);
  }

  getPrefWidth(): number {
    return this.enlarged ? this.zoomedSize() : this.baseSize;
  }

  getPrefHeight(): number {
    return this.getPrefWidth();
  }

  private zoomedSize(): number {
    return Math.max(240, Math.min(Core.graphics?.width ?? 600, Core.graphics?.height ?? 600) * 0.55);
  }

  private rebuild(): void {
    if (world.width() === 0 || world.height() === 0) return;
    const w = world.width();
    const h = world.height();
    const scale = Math.min(1, 256 / Math.max(w, h));
    const pw = Math.max(1, Math.floor(w * scale));
    const ph = Math.max(1, Math.floor(h * scale));
    const pixmap = new Pixmap(pw, ph);
    const stepX = w / pw;
    const stepY = h / ph;
    for (let y = 0; y < ph; y++) {
      for (let x = 0; x < pw; x++) {
        const tile = world.rawTile(
          Math.min(w - 1, Math.floor(x * stepX)),
          Math.min(h - 1, Math.floor(y * stepY)));
        pixmap.set(x, y, colorFor(tile.block, tile.floor, tile.overlay, Team.get(tile.getTeamID())));
      }
    }

    const gl = Draw.batch?.gl;
    if (gl == null) return;
    const data = pixmap.toImageData();
    const canvas = typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(data.width, data.height)
      : document.createElement('canvas');
    (canvas as unknown as HTMLCanvasElement).width = data.width;
    (canvas as unknown as HTMLCanvasElement).height = data.height;
    const ctx = (canvas as unknown as HTMLCanvasElement).getContext('2d');
    if (ctx == null) return;
    ctx.putImageData(data, 0, 0);
    const texture = Texture.fromImage(gl.raw, canvas as unknown as TexImageSource);
    this.region?.texture?.dispose?.();
    const region = new TextureRegion();
    region.texture = texture;
    region.u = 0; region.v = 0; region.u2 = 1; region.v2 = 1;
    region.width = texture.width;
    region.height = texture.height;
    this.region = region;
  }

  draw(batch: SpriteBatch): void {
    if (Time.globalTime - this.lastRebuild > 60) {
      this.lastRebuild = Time.globalTime;
      try {
        this.rebuild();
      } catch { /* world not ready */ }
    }

    const sizeNow = this.enlarged ? this.zoomedSize() : this.baseSize;

    // frame background
    Draw.color(0, 0, 0, 0.6);
    Fill.crect(this.x, this.y, sizeNow, sizeNow);

    if (this.region != null) {
      Draw.color(1, 1, 1, 1);
      Draw.rect(this.region, this.x + sizeNow / 2, this.y + sizeNow / 2, sizeNow - 4, sizeNow - 4);
    }

    // border (Pal.accent frame)
    Draw.color(Pal.accent.r, Pal.accent.g, Pal.accent.b, 0.8);
    Fill.crect(this.x, this.y, sizeNow, 2);
    Fill.crect(this.x, this.y + sizeNow - 2, sizeNow, 2);
    Fill.crect(this.x, this.y, 2, sizeNow);
    Fill.crect(this.x + sizeNow - 2, this.y, 2, sizeNow);
    Draw.color(1, 1, 1, 1);
    void batch;
  }
}

// ---------------------------------------------------------------------------
// CoreItemsDisplay (top bar of the player's core items)
// ---------------------------------------------------------------------------

interface CoreItemsLike {
  items?: { items?: number[] } | null;
}

class CoreItemsDisplay extends Table {
  private readonly itemTable = new Table();
  lastSignature = '';

  constructor() {
    super();
    this.top();
    this.add(this.itemTable);
  }

  private playerCore(): CoreItemsLike | null {
    const teamData = state.rules.defaultTeam != null ? state.teams.get(state.rules.defaultTeam) : null;
    if (teamData == null || teamData.cores.length === 0) return null;
    return teamData.cores[0] as unknown as CoreItemsLike;
  }

  rebuild(): void {
    this.itemTable.clearChildren();
    const core = this.playerCore();
    const counts = core?.items?.items;
    if (counts == null) {
      this.lastSignature = '';
      return;
    }

    const items = content.byType(ContentType.item) as Item[];
    let i = 0;
    const sigParts: string[] = [];
    for (const item of items) {
      const amount = counts[item.id] ?? 0;
      if (amount <= 0) continue;
      sigParts.push(`${item.id}:${amount}`);
      this.itemTable.add(new Image(item.icon())).size(iconMed / 1.6);
      labelStyle(this.itemTable.label(() => UI.formatAmount(this.currentAmount(item))).padLeft(2).padRight(8), Styles.outlineLabel);
      if (++i % 8 === 0) this.itemTable.row();
    }
    this.lastSignature = sigParts.join('|');
  }

  private currentAmount(item: Item): number {
    return this.playerCore()?.items?.items?.[item.id] ?? 0;
  }

  updateDisplay(): void {
    const counts = this.playerCore()?.items?.items;
    if (counts == null) {
      if (this.lastSignature !== '') this.rebuild();
      return;
    }
    const items = content.byType(ContentType.item) as Item[];
    const sig = items.filter((it) => (counts[it.id] ?? 0) > 0).map((it) => `${it.id}:${counts[it.id]}`).join('|');
    if (sig !== this.lastSignature) this.rebuild();
  }
}

// ---------------------------------------------------------------------------
// HudFragment
// ---------------------------------------------------------------------------

class HudFragment {
  shown = true;
  private readonly coreItems = new CoreItemsDisplay();
  private readonly blockfrag = new PlacementFragment();

  build(parent: Group): void {
    // game over detection → GameOverDialog (Logic.gameOver subset)
    const checkGameOver = (): void => {
      if (state.gameOver && !state.afterGameOver) {
        showGameOver(null);
      }
    };
    Events.on(StateChangeEvent, checkGameOver);
    Events.on(WaveEvent, checkGameOver);
    Events.on(ResetEvent, () => {
      this.coreItems.lastSignature = '';
      this.blockfrag.rebuild();
    });

    // paused banner (top, below the wave table offset)
    fillTable(parent, (t) => {
      const sidePad = dsize * 5 + 4;
      t.name = 'paused';
      t.top().setVisible(() => state.isPaused && this.shown);
      t.touchable = 'disabled';
      t.table(Styles.black6, (top) => {
        labelStyle(top.label(() => bundleGet('paused')).pad(8), Styles.outlineLabel);
        top.spacerX(sidePad);
      }).height(pauseHeight).growX().padLeft(sidePad);
    });

    // top-left: wave status + skip wave button
    fillTable(parent, (cont) => {
      cont.name = 'overlaymarker';
      cont.top().left();

      const wavesMain = new Table();
      const stackCell = cont.stack(wavesMain);
      stackCell.name('waves/editor');

      wavesMain.setVisible(() => this.shown && !state.isEditor);
      wavesMain.top().left().name = 'waves';

      wavesMain.table((s) => {
        // wave info pane
        s.add(this.makeStatusTable()).grow().name('status');

        const rightStyle = new ImageButtonStyle();
        rightStyle.over = Styles.buttonRightOver;
        rightStyle.down = Styles.buttonRightDown;
        rightStyle.up = Styles.buttonRight;
        rightStyle.disabled = Styles.buttonRightDisabled;

        // skip wave button (Java: Icon.play + buttonRight*)
        const skip = new ImageButton(Icon.play ?? null, rightStyle);
        skip.clicked(() => {
          state.skipWave();
          getSound('waveSpawn').play(0.9);
        });
        skip.update(() => skip.setDisabled(!this.canSkipWave()));
        skip.resizeImage(30);
        skip.name = 'skip';
        s.add(skip).growY().fillX().right().width(40);
      }).width(dsize * 5 + 4).name('statustable');
    });

    // core items (top center)
    fillTable(parent, (t) => {
      t.top();
      t.name = 'coreinfo';
      t.setVisible(() => this.shown && appSettings().getBool('coreitems', true) && !Vars.mobile);
      t.update(() => this.coreItems.updateDisplay());
      t.add(this.coreItems).fillX();
    });

    // minimap + menu/pause buttons (top right)
    fillTable(parent, (t) => {
      t.name = 'minimap/position';
      t.setVisible(() => appSettings().getBool('minimap', true) && this.shown);
      t.top().right();

      const minimap = new MinimapElement(148);
      t.add(minimap).size(148).pad(6);
      t.row();

      // menu/pause button (task spec; desktop Mindustry pauses with Esc)
      const pauseBtn = new ImageButton(Icon.pause ?? null, Styles.clearNonei);
      pauseBtn.clicked(() => {
        UI.paused.show();
      });
      pauseBtn.update(() => {
        const st = pauseBtn.getStyle();
        if (st != null) st.imageUp = state.isPaused ? Icon.play : Icon.pause;
      });
      pauseBtn.resizeImage(30);
      pauseBtn.name = 'menu';
      t.add(pauseBtn).size(56).padTop(2);
      t.row();

      // ESC opens the pause menu (desktop Mindustry binding); dialogs consume
      // escape first via closeOnBack, so this only fires in raw gameplay.
      t.update(() => {
        const input = Core.input;
        if (input == null) return;
        if (input.keyTap(KeyCode.escape) && !this.shown) return;
        if (input.keyTap(KeyCode.escape)
          && !(Core.scene?.hasDialog() ?? false)
          && !(Core.scene?.hasField() ?? false)
          && state.isPlaying) {
          UI.paused.show();
        }
      });
    });

    // saving indicator (shown by the saves wave)
    fillTable(parent, (t) => {
      t.name = 'saving';
      t.bottom().setVisible(() => false);
      labelStyle(t.add(bundleGet('saving')), Styles.outlineLabel);
    });

    // bottom-right block inventory
    this.blockfrag.build(parent);
  }

  private canSkipWave(): boolean {
    return state.rules.waves && state.rules.waveSending && state.enemies === 0;
  }

  /** HudFragment.makeStatusTable — the wave pane (Tex.wavepane). */
  private makeStatusTable(): Table {
    const table = new Table(Styles.wavepane);
    table.touchable = 'enabled';
    table.name = 'waves';
    table.marginTop(0).marginBottom(4).marginLeft(4);

    const wavef = (v: number): string => bundleFormat('wave', [v]);
    const wavefc = (v: number, cap: number): string => bundleFormat('wave.cap', [v, cap]);
    const enemyf = (v: number): string => bundleFormat('wave.enemy', [v]);
    const enemiesf = (v: number): string => bundleFormat('wave.enemies', [v]);
    const waitingf = (ticks: number): string => {
      const total = Math.max(0, Math.floor(ticks / 60));
      const m = Math.floor(total / 60);
      const s = total % 60;
      return bundleFormat('wave.waiting', [m > 0 ? `${m}:${String(s).padStart(2, '0')}` : String(s)]);
    };

    labelStyle(labelWrapProv(table, () => {
      const parts: string[] = [];

      if (!state.rules.waves && state.rules.attackMode) {
        const cores = state.rules.waveTeam.cores().length;
        return cores > 1 ? bundleFormat('wave.enemycores', [cores]) : bundleFormat('wave.enemycore', [Math.max(1, cores)]);
      }
      if (!state.rules.waves) {
        return '';
      }

      if (state.rules.winWave > 1 && state.rules.winWave >= state.wave) {
        parts.push(wavefc(state.wave, state.rules.winWave));
      } else {
        parts.push(wavef(state.wave));
      }
      parts.push('\n');

      if (state.enemies > 0) {
        parts.push(state.enemies === 1 ? enemyf(state.enemies) : enemiesf(state.enemies));
        parts.push('\n');
      }

      if (state.rules.waveTimer) {
        parts.push(state.isWaitingWave() ? bundleGet('wave.waveInProgress') : waitingf(state.wavetime));
      } else if (state.enemies === 0) {
        parts.push(bundleGet('waiting'));
      }

      return parts.join('');
    }).growX().pad(8), Styles.outlineLabel);

    return table;
  }

  /** HudFragment.showToast — slide-in toast at the top. */
  showToast(text: string): void {
    this.showToastIcon(Icon.ok ?? null, text);
  }

  showToastIcon(icon: Drawable | null, text: string): void {
    if (state.isMenu) return;
    getSound('uiNotify').play(0.6);

    const table = new Table(Styles.button);
    table.margin(12);
    if (icon != null) table.add(new Image(icon)).pad(3).size(40);
    const cell = table.add(text).wrap().width(280);
    (cell.get() as Label).setAlignment(Align.center, Align.center);
    table.pack();

    const container = new Table();
    container.setFillParent(true);
    container.top();
    container.touchable = 'disabled';
    let life = 4;
    container.update(() => {
      life -= Time.delta / 60;
      if (life <= 0 || state.isMenu || !this.shown) container.remove();
      else if (life < 1) container.color.a = life;
    });
    container.add(table).padTop(10);
    Core.scene?.add(container);
  }
}

// ---------------------------------------------------------------------------
// PlacementFragment (bottom block inventory)
// ---------------------------------------------------------------------------

class PlacementFragment {
  currentCategory: Category = Category.distribution;

  private readonly selectedBlocks = new Map<Category, Block | null>();
  private blockTable = new Table();
  private toggler: Table | null = null;
  private topTable = new Table();
  private readonly categoryEmpty: boolean[] = new Array(CategoryAll.length).fill(false);
  private menuHoverBlock: Block | null = null;
  private lastTopState: Block | null | undefined = undefined;

  build(parent: Group): void {
    fillTable(parent, (full) => {
      this.toggler = full;
      full.bottom().right().setVisible(() => hudfrag.shown);

      full.table((frame) => {
        // hover/selected info box
        const topCell = frame.table(Styles.buttonEdge2, (top) => {
          this.topTable = top;
          top.add(new Table()).growX().update(() => this.rebuildTopTable());
        }).colspan(3).fillX();
        topCell.get().touchable = 'enabled';
        frame.row();

        frame.add(new Image(Styles.whiteui)).color(Pal.gray).colspan(3).height(4).growX();
        frame.row();

        const blockCatTable = new Table();

        // blocks pane (left)
        const blocksCell = blockCatTable.table(Styles.pane2, (blocksSelect) => {
          blocksSelect.margin(4).marginTop(0);
          const pane = new ScrollPane((() => {
            this.blockTable = new Table();
            return this.blockTable;
          })(), Styles.smallPane);
          pane.setFadeScrollBars(false);
          blocksSelect.add(pane).height(194).grow();
        }).fillY().bottom();
        blocksCell.get().touchable = 'enabled';

        // categories (right, 2-column grid)
        const catsCell = blockCatTable.table((categories) => {
          categories.bottom();
          categories.add(new Image(Styles.black6)).colspan(2).growX().growY().padTop(-3);
          categories.row();
          categories.defaults().size(50);

          const group = new ButtonGroup<ImageButton>();

          for (const cat of CategoryAll) {
            this.categoryEmpty[cat] = this.getUnlockedByCategory(cat).length === 0;
          }

          let needsAssign = this.categoryEmpty[this.currentCategory];
          let f = 0;
          for (const cat of CategoryAll) {
            if (f++ % 2 === 0) categories.row();

            if (this.categoryEmpty[cat]) {
              categories.add(new Image(Styles.black6));
              continue;
            }

            if (needsAssign) {
              this.currentCategory = cat;
              needsAssign = false;
            }

            const icon = Icon.icons.get(Category[cat]);
            const btn = new ImageButton(icon ?? null, Styles.clearTogglei);
            btn.clicked(() => {
              this.currentCategory = cat;
              this.rebuildCategory();
            });
            btn.update(() => btn.setChecked(this.currentCategory === cat));
            btn.name = `category-${Category[cat]}`;
            categories.add(btn);
            group.add(btn);
          }
        }).fillY().bottom();
        catsCell.get().touchable = 'enabled';

        frame.add(blockCatTable).colspan(3).fill();
        frame.row();

        this.rebuildCategory();
      });
    });
  }

  /** Java getByCategory: category + isVisible. */
  private getByCategory(cat: Category): Block[] {
    const all = content.byType(ContentType.block) as Block[];
    return all.filter((block) => block.category === cat && block.isVisible());
  }

  /** Java getUnlockedByCategory — no research system yet: sandbox-like (all buildable). */
  private getUnlockedByCategory(cat: Category): Block[] {
    return this.getByCategory(cat).filter((block) => {
      const vis = block.buildVisibility;
      if (vis === BuildVisibility.debugOnly || vis === BuildVisibility.hidden) return false;
      if (vis === BuildVisibility.sandboxOnly && !state.rules.infiniteResources) return false;
      return true;
    });
  }

  private rebuildCategory(): void {
    this.blockTable.clearChildren();
    this.blockTable.top().margin(5);

    let index = 0;
    const rowWidth = 4;

    const blocks = this.getUnlockedByCategory(this.currentCategory);
    for (const block of blocks) {
      if (index++ % rowWidth === 0) this.blockTable.row();

      const region = Core.atlas?.opt(block.uiIcon) ?? null;
      const button = new ImageButton(region != null ? new TextureRegionDrawable(region) : null, Styles.selecti);
      button.clicked(() => {
        const current = control.selectedBlock();
        control.pickBlock(current === block ? null : block);
        this.selectedBlocks.set(this.currentCategory, current === block ? null : block);
      });
      button.clicked(KeyCode.mouseRight, () => {
        control.cancelPlace();
        this.selectedBlocks.set(this.currentCategory, null);
      });
      button.resizeImage(iconMed);
      button.tooltipText = block.localizedName;
      button.hovered(() => { this.menuHoverBlock = block; });
      button.exited(() => {
        if (this.menuHoverBlock === block) this.menuHoverBlock = null;
      });
      button.update(() => button.setChecked(control.selectedBlock() === block));
      button.name = `block-${block.name}`;
      this.blockTable.add(button).size(46);
    }

    // pad out to an even table (Java)
    if (index < rowWidth) {
      for (let i = 0; i < rowWidth - index; i++) {
        this.blockTable.add().size(46);
      }
    }
    this.blockTable.act(0);
  }

  private rebuildTopTable(): void {
    const displayBlock = this.menuHoverBlock ?? control.selectedBlock();
    if (displayBlock === this.lastTopState) return;
    this.lastTopState = displayBlock;

    this.topTable.clearChildren();
    this.topTable.top().left().margin(5);

    if (displayBlock == null) return;

    const header = this.topTable.table().growX().left().get();
    header.left();
    header.add(new Image(displayBlock.uiIcon, 'fit')).size(8 * 4);
    labelStyle(labelWrapProv(header, () => displayBlock.localizedName).left().width(190).padLeft(5), Styles.defaultLabel);
    header.add().growX();

    this.topTable.row();

    // requirements list
    const req = this.topTable.table().growX().left().margin(3).get();
    req.top().left();

    for (const stack of displayBlock.requirements) {
      const item = stack.item;
      const line = req.table().left().get();
      line.left();
      line.add(new Image(item.icon())).size(8 * 2);
      const nameCell = line.add(item.localizedName).maxWidth(140).fillX().color(Color.lightGray.cpy()).padLeft(2).left();
      (nameCell.get() as Label).setEllipsis(true);
      labelWrapProv(line, () => {
        const stackAmount = Math.round(stack.amount * state.rules.buildCostMultiplier);
        if (state.rules.infiniteResources) return `[lightgray]*/${stackAmount}[]`;
        const amount = this.coreItemCount(item);
        const color = amount < stackAmount / 2 ? '[scarlet]' : amount < stackAmount ? '[accent]' : '[white]';
        return `${color}${UI.formatAmount(amount)}[white]/${stackAmount}`;
      }).padLeft(5);
      req.row();
    }
  }

  private coreItemCount(item: Item): number {
    const teamData = state.rules.defaultTeam != null ? state.teams.get(state.rules.defaultTeam) : null;
    if (teamData == null || teamData.cores.length === 0) return 0;
    const core = teamData.cores[0] as unknown as CoreItemsLike;
    return core.items?.items?.[item.id] ?? 0;
  }

  /** PlacementFragment.rebuild — called on world load/reset. */
  rebuild(): void {
    this.rebuildCategory();
    this.lastTopState = undefined;
  }
}

// ---------------------------------------------------------------------------
// ChatFragment
// ---------------------------------------------------------------------------

const messagesShown = 10;

class ChatFragmentImpl extends Table {
  private readonly messages: string[] = [];
  private fadetime = 0;
  private shownFlag = false;
  private chatfield: TextField | null = null;
  private readonly fieldlabel = new Label('>');
  private readonly logTable = new Table();
  private readonly history: string[] = [''];
  private historyPos = 0;

  constructor() {
    super();
    this.setFillParent(true);

    this.setVisible(() => state.isGame && hudfrag.shown);
  }

  /**
   * Widget construction happens on the first build() (after UI.load() — the
   * module-scope singleton must not capture pre-load styles/fonts).
   */
  private buildWidgets(): void {
    if (this.chatfield != null) return;

    this.chatfield = new TextField('', Styles.defaultField);
    this.chatfield.getStyle().background = null;
    this.chatfield.setMaxLength(Vars.maxTextLength);

    this.bottom().left().marginBottom(4).marginLeft(8);
    this.add(this.fieldlabel).padBottom(6).get().setVisible(() => this.shownFlag);
    this.add(this.chatfield).padBottom(4).padLeft(4).growX().padRight(8).height(28)
      .get().setVisible(() => this.shownFlag);

    // message log above the input
    const logWrap = new Table();
    logWrap.setFillParent(true);
    logWrap.touchable = 'disabled';
    logWrap.bottom().left().marginBottom(40).marginLeft(8);
    logWrap.add(this.logTable).left();
    this.addChild(logWrap);

    // single update loop (Element.update replaces the previous one)
    this.update(() => {
      // chat fade timer
      if (this.fadetime > 0 && !this.shownFlag) {
        this.fadetime -= Time.delta / 180;
      }

      // Enter/T toggles chat (Binding.chat = enter; T is the classic key)
      const input = Core.input;
      if (input == null) return;
      if (!this.shownFlag
        && (input.keyTap(KeyCode.t) || input.keyTap(KeyCode.enter))
        && !(Core.scene?.hasField() ?? false) && !(Core.scene?.hasDialog() ?? false)) {
        this.toggle();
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
      Core.scene?.setKeyboardFocus(this.chatfield);
      this.shownFlag = true;
    } else {
      Core.scene?.setKeyboardFocus(null);
      this.shownFlag = false;
      this.sendMessage();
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
    this.messages.length = 0;
    this.history.length = 0;
    this.history.push('');
    this.historyPos = 0;
    this.fadetime = 0;
    this.rebuildLog();
  }

  addMessage(message: string): void {
    if (message == null) return;
    this.messages.unshift(formatIcons(message));
    this.fadetime = Math.min(this.fadetime + 1, messagesShown) + 1;
    this.rebuildLog();
  }

  private sendMessage(): void {
    if (this.chatfield == null) return;
    const message = this.chatfield.getText().trim();
    this.clearChatInput();

    if (message.length === 0) return;
    this.history.splice(1, 0, message);
    if (this.history.length > 20) this.history.pop();

    // singleplayer echo (the net wave fires ClientChatEvent + remote sync)
    this.addMessage(`[accent]${Vars.player.name}:[white] ${message}`);
  }

  private clearChatInput(): void {
    this.historyPos = 0;
    this.history[0] = '';
    this.chatfield?.setText('');
  }

  private rebuildLog(): void {
    this.logTable.clearChildren();
    const opacity = appSettings().getInt('chatopacity', 100) / 100;

    let shown = 0;
    for (let i = 0; i < this.messages.length && shown < messagesShown; i++, shown++) {
      const index = i;
      const message = this.messages[index];
      const row = this.logTable.table(Styles.black3, (t) => {
        t.margin(2);
        labelStyle(t.add(message).left().maxWidth(700).wrap(), Styles.outlineLabel);
      }).left().padTop(2).get();
      row.touchable = 'disabled';
      row.color.a = 0.8 * opacity;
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
