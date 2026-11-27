/**
 * MenuFragment — 1:1 port of mindustry.ui.fragments.MenuFragment (the v159.7
 * main menu; there is no MainMenuDialog class in v7 — the menu is a fragment).
 *
 * Layout (desktop, verified against Java):
 *   - full-screen MenuRenderer background (this port: MenuBackground);
 *   - a noBarPane ScrollPane filling the screen, left-aligned:
 *       spacer(width/10) + [buttons table (Styles.black6, w=230, rows 70px,
 *       flatToggleMenut buttons, marginLeft 11)] + [submenu table, fades in];
 *   - logo atlas region centered at the top with the version text under it
 *     (`[color]Version.combined()` drawn with the outline font, centered);
 *   - discord banner button bottom-right (discord-banner + Icon.discord).
 *
 * Menu buttons (desktopButtons from Java):
 *   @play      → submenu: @campaign (planet), @joingame, @customgame, @loadgame
 *   @database.button → submenu: @schematics, @database, @about.button
 *   @editor    → editor maps dialog
 *   @mods      → mods dialog
 *   @settings  → settings
 *   @quit      → Core.app.exit (web: window close attempt / info)
 */
import { Core } from '@/game/core';
import { Group } from '@/game/arc/scene/element';
import { Table, WidgetGroup } from '@/game/arc/scene/table';
import { ScrollPane, Button, ImageButton, ImageButtonStyle } from '@/game/arc/scene/widgets';
import type { TextButtonStyle } from '@/game/arc/scene/widgets';
import type { Drawable } from '@/game/arc/scene/drawable';
import { TextureRegionDrawable } from '@/game/arc/scene/drawable';
import { Draw } from '@/game/arc/graphics/batch';
import { Align } from '@/game/arc/graphics/font';
import { Scl } from '@/game/arc/util/math';
import { state } from '@/game/mindustry/core/state';
import { Events, ResizeEvent } from '@/game/mindustry/core/events';
import { Version } from '@/game/mindustry/core/vars';
import { UI, buttonOf, menuBackground } from './ui';
import { Styles } from './styles';
import { Icon } from './icons';
import { getSound } from '@/game/arc/audio/audio';

/** arc Table.fill(cons) — a fill-parent table configured by the consumer. */
function fillTable(parent: Group, cons?: (t: Table) => void): Table {
  const table = new Table();
  table.setFillParent(true);
  parent.addChild(table);
  cons?.(table);
  return table;
}

/** MenuFragment.MenuButton. */
class MenuButton {
  icon: Drawable | null;
  text: string;
  runnable: () => void;
  submenu: MenuButton[] | null;

  constructor(text: string, icon: Drawable | null, runnable: () => void, submenu?: MenuButton[]) {
    this.icon = icon;
    this.text = text;
    this.runnable = runnable;
    this.submenu = submenu ?? null;
  }
}

/** Port of the MenuFragment state machine. */
class MenuFragment {
  private container!: Table;
  private submenu!: Table;
  private currentMenu: Button | null = null;
  private desktopButtons: MenuButton[] | null = null;
  private customButtons: MenuButton[] = [];

  build(parent: Group): void {
    const group = new WidgetGroup();
    group.setFillParent(true);
    parent.addChild(group);

    parent = group;

    // background renderer
    parent.fill({ draw: () => menuBackground().render() });

    // menu column (scroll pane so small windows can scroll)
    fillTable(parent, (c) => {
      const pane = new ScrollPane((() => {
        this.container = new Table();
        this.container.name = 'menu container';
        return this.container;
      })(), Styles.noBarPane);
      pane.setOverscroll(false, false);
      c.left();
      this.buildDesktop();
      Events.on(ResizeEvent, () => this.buildDesktop());
      c.add(pane).grow();
    });

    // discord banner (bottom right)
    fillTable(parent, (c) => {
      c.bottom().right();
      const banner = Core.atlas?.opt('discord-banner');
      if (banner != null) {
        // ImageButton with the banner as its background (ImageButtonStyle.up)
        const style = ImageButtonStyle.from(Styles.defaulti);
        style.up = new TextureRegionDrawable(banner);
        const button = new ImageButton(Icon.discord ?? null, style);
        button.getImage().color.a = 0; // Java draws only the banner
        button.clicked(() => UI.showInfo(UI.get('discord')));
        button.name = 'discord';
        button.tooltipText = UI.get('discord');
        c.add(button).margin(0).pad(0).marginTop(9).marginLeft(10).size(84, 45);
      }
    });

    // logo + version text overlay
    const versionText = (Version.build === -1 ? '[#fc8140aa]' : '[#ffffffba]') + Version.combined();
    const logoFill = parent.fill({
      draw: () => {
        const logo = Core.atlas?.find('logo');
        if (logo == null) return;
        const width = Core.graphics?.width ?? 0;
        const height = (Core.graphics?.height ?? 0) - Core.scene!.marginTop;
        const logoscl = Scl.sclx(1);
        const logow = Math.min(logo.width * logoscl, width - Scl.sclx(20));
        const logoh = logow * (logo.height / logo.width);

        const fx = (width / 2) | 0;

        Draw.color(1, 1, 1, 1);
        // Draw.rect is center-anchored (arc semantics); top margin 6px
        Draw.rect(logo, fx, 6 + logoh / 2, logow, logoh);

        const outline = Core.fonts?.get('outline');
        if (outline != null) {
          outline.draw(versionText, fx, 12 + logoh, undefined, Align.center);
        }
      },
    });
    logoFill.touchable = 'disabled';
  }

  /** Placeholder action for dialogs not in this wave (planet/research/etc). */
  private notImplemented(name: string): () => void {
    return () => {
      getSound('uiNotify').play(0.5);
      UI.showInfoFade(`[lightgray]${name}[] ${UI.get('loading')}...`);
    };
  }

  private buildDesktop(): void {
    if (this.container == null) return;
    this.container.clearChildren();
    const graphics = Core.graphics;
    if (graphics == null || Core.scene == null) return;
    this.container.setSize(graphics.width, graphics.height);

    const width = 230;
    const background: Drawable = Styles.black6;

    this.container.left();
    this.container.add().width(graphics.width / 10);

    const buttonsTable = new Table(background);
    this.container.add(buttonsTable).width(width).growY();
    buttonsTable.defaults().width(width).height(70);
    buttonsTable.name = 'buttons';

    if (this.desktopButtons == null) {
      this.desktopButtons = [
        new MenuButton(UI.get('play'), Icon.play,
          () => { /* opens submenu on desktop */ },
          [
            new MenuButton(UI.get('campaign'), Icon.play, () => this.checkPlay(this.notImplemented(UI.get('campaign')))),
            new MenuButton(UI.get('joingame'), Icon.add, () => this.checkPlay(() => UI.join.show())),
            new MenuButton(UI.get('customgame'), Icon.terrain, () => this.checkPlay(() => UI.custom.show())),
            new MenuButton(UI.get('loadgame'), Icon.download, () => this.checkPlay(() => UI.loadGame.show())),
          ]),
        new MenuButton(UI.get('database.button'), Icon.menu,
          () => { /* opens submenu on desktop */ },
          [
            new MenuButton(UI.get('schematics'), Icon.paste, this.notImplemented(UI.get('schematics'))),
            new MenuButton(UI.get('database'), Icon.book, this.notImplemented(UI.get('database'))),
            new MenuButton(UI.get('about.button'), Icon.info, this.notImplemented(UI.get('about.button'))),
          ]),
        new MenuButton(UI.get('editor'), Icon.terrain, () => this.checkPlay(this.notImplemented(UI.get('editor')))),
        new MenuButton(UI.get('mods'), Icon.book, this.notImplemented(UI.get('mods'))),
        new MenuButton(UI.get('settings'), Icon.settings, () => UI.settings.show()),
      ];
    }

    this.buttons(buttonsTable, this.desktopButtons);
    this.buttons(buttonsTable, this.customButtons);
    this.buttons(buttonsTable, [new MenuButton(UI.get('quit'), Icon.exit, () => this.quit())]);

    const submenu = new Table(background);
    this.submenu = submenu;
    submenu.name = 'submenu';
    submenu.color.a = 0;
    submenu.top();
    submenu.defaults().width(width).height(70);
    submenu.setVisible(() => submenu.getChildren().length > 0);
    submenu.update(() => {
      // alpha tween (Java: Actions.alpha(1, 0.15) / alpha(0, 0.2) + clear on end)
      const speed = this.submenuAlphaTarget > submenu.color.a ? 60 / 0.15 : 60 / 0.2;
      const delta = Math.min(1, (Core.graphics?.delta ?? 0.016) * speed);
      if (submenu.color.a < this.submenuAlphaTarget) {
        submenu.color.a = Math.min(this.submenuAlphaTarget, submenu.color.a + delta);
      } else if (submenu.color.a > this.submenuAlphaTarget) {
        submenu.color.a = Math.max(this.submenuAlphaTarget, submenu.color.a - delta);
        if (submenu.color.a <= 0.001) submenu.clearChildren();
      }
    });
    this.container.add(submenu).width(width).growY();
  }

  /** Exit: web replacement for Core.app.exit(). */
  private quit(): void {
    if (state.isGame) {
      void import('@/game/mindustry/core/game').then((m) => m.quitToMenu());
      return;
    }
    // attempt to close the tab; browsers usually block this
    window.close();
    if (!window.closed) {
      UI.showInfoFade('[lightgray]You can close this tab now.[]');
    }
  }

  private checkPlay(run: () => void): void {
    run();
  }

  private fadeInMenu(): void {
    this.submenuAlphaTarget = 1;
    this.submenu.color.a = Math.max(this.submenu.color.a, 0.01);
  }

  private fadeOutMenu(): void {
    if (this.submenu.getChildren().length === 0) return;
    this.submenuAlphaTarget = 0;
  }

  private submenuAlphaTarget = 1;

  private buttons(t: Table, list: MenuButton[]): void {
    for (const b of list) {
      const out: Button[] = [];
      const button = buttonOf(b.text, b.icon, Styles.flatToggleMenut as TextButtonStyle, () => {
        if (this.currentMenu === out[0]) {
          this.currentMenu = null;
          this.fadeOutMenu();
        } else if (b.submenu != null && b.submenu.length > 0) {
          this.currentMenu = out[0];
          this.submenu.clearChildren();
          this.fadeInMenu();
          // offset spacer matching the clicked button's row
          const graphics = Core.graphics;
          if (graphics != null) {
            const offset = (graphics.height - Core.scene!.marginTop - Core.scene!.marginBottom - (out[0] != null ? out[0].y + out[0].height : 0)) / Scl.sclx(1);
            this.submenu.add().height(offset);
            this.submenu.row();
          }
          this.buttons(this.submenu, b.submenu);
        } else {
          this.currentMenu = null;
          this.fadeOutMenu();
          b.runnable();
        }
      });
      out[0] = button;
      button.update(() => button.setChecked(this.currentMenu === out[0]));
      t.add(button).marginLeft(11);
      t.row();
    }
  }
}

/** The global MenuFragment singleton (ui.menufrag). */
export const menufrag = new MenuFragment();
