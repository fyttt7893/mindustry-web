/**
 * MenuFragment — 1:1 port of mindustry.ui.fragments.MenuFragment (v159.7;
 * there is no MainMenuDialog class in v7 — the menu is a fragment).
 *
 * Java reference: mindustry/core/src/mindustry/ui/fragments/MenuFragment.java
 *
 * Layout (desktop, Java build() L33-132 / buildDesktop() L196-242):
 *   - full-screen MenuRenderer background (ui/menubg.ts) drawn by the
 *     `parent.fill(...)` element exactly like Java (the old simplified
 *     ui.ts MenuBackground/planet stand-in + setMenuBackground hook was
 *     removed in W7-2 — Java has no such indirection);
 *   - a noBarPane ScrollPane filling the screen, left-aligned:
 *       spacer(width/10) + [buttons table (Styles.black6, w=230, 70px rows,
 *       flatToggleMenut buttons, cell marginLeft 11)] + [submenu table
 *       (black6, fades in 0.15s / out 0.2s + clear)];
 *   - discord banner button bottom-right (discord-banner up-drawable +
 *     Icon.discord image on top, cell marginTop 9 / marginLeft 10, 84×45);
 *   - logo atlas region at the top with the version text under it
 *     (`[color]Version.combined()` drawn with the outline font, centered,
 *     2px below the logo).
 *
 * Menu buttons (desktopButtons from Java L209-231):
 *   @play      → submenu: @campaign (ui.campaign — Java ui.planet),
 *                @joingame, @customgame, @loadgame
 *   @database.button → submenu: @schematics (ui.schematics), @database,
 *                @about.button (ui.about)
 *   @editor    → ui.maps (EditorMapsDialog — the map list; the editor body
 *                opens from there via "Open In Editor", MenuFragment.java
 *                L222/L147, W15-F9)
 *   @mods      → ui.mods
 *   @settings  → ui.settings
 *   @quit      → Core.app.exit (web: window close attempt / info)
 *
 * Button styling ground truth (Java Styles.flatToggleMenut, Styles.java
 * L210-219 — verified against the real atlas pixels):
 *   - up      = Tex.clear — a 4x4 FULLY TRANSPARENT region. The resting
 *               buttons are plain icon+text on the black6 column strip BY
 *               DESIGN (that is what the desktop menu looks like in v7);
 *   - over    = flatOver — whiteui tinted #454545 (opaque gray hover box);
 *   - down    = flatDown — flat-down-base ninepatch (36x27, splits
 *               [12,12,12,12]): black fill + 4px Pal.accent #ffd37f border,
 *               padding/minSize zeroed (Styles.createFlatDown);
 *   - checked = flatDown — the orange-bordered box while a submenu is open;
 *   - fonts: Fonts.def, white label, gray disabled — Java sets NO
 *     overFontColor/downFontColor for this style (TextButton.draw supports
 *     them; flatToggleMenut deliberately leaves them null).
 *   The submenu buttons reuse the SAME style (Java buttons() is recursive).
 *
 * Each button is built exactly like arc Table.button(text, icon, style,
 * listener) (arc Table.java L544-550): `new TextButton(text, style)` (label
 * cell grow+wrap) + `add(new Image(icon)).size(icon.imageSize())` + cells
 * reversed — icon left, label centered in the rest.
 *
 * W6-c uniform columns: Java sizes the icon cell with the per-glyph
 * `imageSize()` (= max(glyph.width, glyph.height), Fonts.getGlyph) — 30px for
 * every menu icon EXCEPT the narrow play triangle (~22px), which shifts
 * Play's label cell 8px left (visible as the 4px-off Play label in the
 * original screenshot). The W6-c pixel-compare spec locks the icon+label
 * columns uniform instead, so every icon cell is MENU_ICON_SIZE (30 = the
 * icon-font glyph box the other five icons report); the glyph itself still
 * draws centered at its natural size (GlyphDrawable.draw), exactly like a
 * 30px glyph would.
 */
import { Core } from '@/game/core';
import { Group } from '@/game/arc/scene/element';
import { Table, WidgetGroup } from '@/game/arc/scene/table';
import { ScrollPane, Button, TextButton, Label, Image, ImageButton, ImageButtonStyle } from '@/game/arc/scene/widgets';
import type { Drawable } from '@/game/arc/scene/drawable';
import { TextureRegionDrawable } from '@/game/arc/scene/drawable';
import { Draw } from '@/game/arc/graphics/batch';
import { Align } from '@/game/arc/graphics/font';
import { Color } from '@/game/arc/graphics/color';
import { Scl } from '@/game/arc/util/math';
import { state } from '@/game/mindustry/core/state';
import { Events, ResizeEvent } from '@/game/mindustry/core/events';
import { Version, Vars } from '@/game/mindustry/core/vars';
import { showDatabase } from './dialogs-info';
import { UI } from './ui';
import { Styles } from './styles';
import { Icon } from './icons';
import { MenuRenderer } from './menubg';
import { isPortrait } from './mobileui';

/**
 * Uniform menu icon-cell size (W6-c). 30px = the icon-font glyph box that
 * every desktop-menu icon reports via imageSize() except the narrow play
 * triangle; see the file-header note. Cell.size() applies Scl.scl like arc.
 */
const MENU_ICON_SIZE = 30;

/** arc Table.fill(cons) — a fill-parent table configured by the consumer. */
function fillTable(parent: Group, cons?: (t: Table) => void): Table {
  const table = new Table();
  table.setFillParent(true);
  parent.addChild(table);
  cons?.(table);
  return table;
}

/** MenuFragment.MenuButton (Java L316-347). */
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

/**
 * MenuFragment's MobileButton (mindustry/ui/MobileButton.java, verbatim):
 * an ImageButton with the icon on top and a centered wrapped label below.
 * Java: `super(icon); clicked(listener); row();
 * add(text).growX().wrap().center().get().setAlignment(center, center);`
 */
class MobileButton extends ImageButton {
  constructor(icon: Drawable | null, text: string, listener: () => void) {
    super(icon);
    this.clicked(listener);
    this.row();
    const cell = this.add(text).growX().wrap().center();
    const label = cell.get();
    if (label instanceof Label) label.setAlignment(Align.center, Align.center);
  }
}

/** Port of the MenuFragment state machine. */
class MenuFragment {
  private container!: Table;
  private submenu!: Table;
  private currentMenu: Button | null = null;
  private desktopButtons: MenuButton[] | null = null;
  private customButtons: MenuButton[] = [];
  /** Java `renderer` — constructed once (content + atlas are loaded by then). */
  private renderer: MenuRenderer | null = null;
  /**
   * Java submenu fade state (MenuFragment.java L252-265): fadeInMenu =
   * Actions.alpha(1, 0.15s, Interp.fade), fadeOutMenu = Actions.alpha(1)
   * [instant] then alpha(0, 0.2s, Interp.fade) + clearChildren on completion.
   * arc Interp.fade is smoothstep x²(3-2x); each action eases from the alpha
   * captured when it starts (clearActions on every click). Starts null =
   * alpha 0 with no action, so the FIRST submenu open visibly fades in.
   */
  private submenuFade: { from: number; to: number; t: number; duration: number } | null = null;

  build(parent: Group): void {
    // Java: renderer = new MenuRenderer() (L34) — the background is drawn by
    // the parent.fill(...) element below, exactly like Java L43.
    if (this.renderer == null) this.renderer = new MenuRenderer();

    const group = new WidgetGroup();
    group.setFillParent(true);
    // Java MenuFragment.java L35: group.visible(() -> !ui.editor.isShown()) —
    // the opaque MapEditorDialog covers the whole screen, so the menu (and its
    // renderer) must not draw under it (W15-F9 follow-up).
    group.setVisible(() => !UI.editor.isShown());
    parent.addChild(group);

    parent = group;

    // background renderer (Java L43)
    parent.fill({ draw: () => this.renderer!.render() });

    // menu column (scroll pane so small windows can scroll) (Java L45-61)
    fillTable(parent, (c) => {
      const pane = new ScrollPane((() => {
        this.container = new Table();
        this.container.name = 'menu container';
        return this.container;
      })(), Styles.noBarPane);
      pane.setOverscroll(false, false);
      // Java MenuFragment.java L48-58: `if(!mobile){ c.left(); buildDesktop();
      // Events.on(ResizeEvent, buildDesktop) } else { buildMobile();
      // Events.on(ResizeEvent, buildMobile) }` — the mobile menu is a centered
      // 120f MobileButton grid, not the left desktop column.
      if (!Vars.mobile) {
        c.left();
        this.buildDesktop();
        Events.on(ResizeEvent, () => this.buildDesktop());
      } else {
        this.buildMobile();
        Events.on(ResizeEvent, () => this.buildMobile());
      }
      c.add(pane).grow();
    });

    // discord banner (bottom right) (Java L63-65)
    fillTable(parent, (c) => {
      c.bottom().right();
      const banner = Core.atlas?.opt('discord-banner');
      if (banner != null) {
        // Java: button(Icon.discord, new ImageButtonStyle(){ up = discordBanner; }, ...)
        // — a FRESH style with only `up` set: the banner is the background,
        // the discord icon glyph is drawn on top by ImageButton's image cell
        // (imageUp). Copying defaulti here would be wrong — its over/down
        // button ninepatches would draw over the banner on hover/press.
        const style = new ImageButtonStyle();
        style.up = new TextureRegionDrawable(banner);
        const button = new ImageButton(Icon.discord ?? null, style);
        button.clicked(() => UI.showInfo(UI.get('discord')));
        button.name = 'discord';
        button.tooltipText = UI.get('discord');
        c.add(button).marginTop(9).marginLeft(10).size(84, 45);
      }
    });

    // logo + version text overlay (Java L112-131)
    const versionText = (Version.build === -1 ? '[#fc8140aa]' : '[#ffffffba]') + Version.combined();
    const logoFill = parent.fill({
      draw: () => {
        const logo = Core.atlas?.find('logo');
        if (logo == null) return;
        const width = Core.graphics?.width ?? 0;
        // Java MenuFragment.java L113: height = graphics.getHeight() - Core.scene.marginTop
        // (top safe-area margin). W18-A3 T20, lost in the 12-09 window, restored by
        // W19-R1 (B4 handoff). marginTop stays 0 until the insets writer (W18-A3 T19)
        // lands, so this is presently a no-op — kept for 1:1 with the desktop layout.
        const height = (Core.graphics?.height ?? 0) - (Core.scene?.marginTop ?? 0);
        const logoscl = Scl.sclx(1);
        const logow = Math.min(logo.width * logoscl, width - Scl.sclx(20));
        const logoh = logow * (logo.height / logo.width);

        const fx = (width / 2) | 0;
        // Java MenuFragment.java L121 (y-up):
        //   fy = (int)(height - 6 - logoh) + logoh/2
        //        - (isPortrait() ? Scl.scl(30f) : 0f)
        // (macnotch branch skipped — mac-only, port note). The portrait offset
        // drops the logo by Scl.scl(30) below the menu buttons' safe area on
        // phones. Port is y-down (scene.ts) → fy = height - fyJava.
        const fy = height - (((height - 6 - logoh) | 0) + logoh / 2
          - (isPortrait() ? Scl.sclx(30) : 0));

        Draw.color(1, 1, 1, 1);
        Draw.rect(logo, fx, fy, logow, logoh);

        // Java: Fonts.outline.setColor(Color.white); Fonts.outline.draw(versionText,
        // fx, fy - logoh/2 - Scl.scl(2), Align.center) (MenuFragment.java
        // L129-130) — the explicit white tint matters: the outline font keeps
        // the last color set on it, so without this the version text could
        // inherit a stale tint from whatever drew with that font before.
        // y-down flip: height - (fyJava - logoh/2 - Scl.scl(2)) = fy + logoh/2 + Scl.scl(2).
        const outline = Core.fonts?.get('outline');
        if (outline != null) {
          outline.draw(versionText, fx, fy + logoh / 2 + Scl.sclx(2), Color.white, Align.center);
        }
      },
    });
    logoFill.touchable = 'disabled';
  }

  /** Java buildMobile() (MenuFragment.java L134-193). */
  private buildMobile(): void {
    if (this.container == null) return;
    this.container.clearChildren();
    // Java L138: container.name = "buttons" (replaces "menu container")
    this.container.name = 'buttons';
    const graphics = Core.graphics;
    if (graphics == null || Core.scene == null) return;
    this.container.setSize(graphics.width, graphics.height);

    // Java L140-141: float size = 120f;
    // container.defaults().size(size).pad(5).padTop(4f)
    this.container.defaults().size(120).pad(5).padTop(4);

    // Java L143-153: the mobile button set — direct buttons, no submenus.
    // (Port notes: Java play → ui.planet = the campaign/planet dialog, which
    // is UI.campaign here — same as the desktop submenu's @campaign entry;
    // Java editor → ui.maps, the EditorMapsDialog map list — the editor body
    // opens from a map's "Open In Editor", MenuFragment.java L147.)
    const play = new MobileButton(Icon.play ?? null, UI.get('campaign'),
      () => this.checkPlay(() => UI.campaign.show()));
    const custom = new MobileButton(Icon.rightOpenOut ?? null, UI.get('customgame'),
      () => this.checkPlay(() => UI.custom.show()));
    const maps = new MobileButton(Icon.download ?? null, UI.get('loadgame'),
      () => this.checkPlay(() => UI.loadGame.show()));
    const join = new MobileButton(Icon.add ?? null, UI.get('joingame'),
      () => this.checkPlay(() => UI.join.show()));
    const editor = new MobileButton(Icon.terrain ?? null, UI.get('editor'),
      () => this.checkPlay(() => UI.maps.show()));
    const tools = new MobileButton(Icon.settings ?? null, UI.get('settings'),
      () => UI.settings.show());
    const mods = new MobileButton(Icon.book ?? null, UI.get('mods'),
      () => UI.mods.show());
    const exit = new MobileButton(Icon.exit ?? null, UI.get('quit'),
      () => this.quit());
    // Java builds `about` for the ios swap — web is never ios, so it stays
    // unused (built verbatim to keep the Java shape).
    const about = new MobileButton(Icon.info ?? null, UI.get('about.button'),
      () => UI.about.show());
    void about;

    // Java L155: custom menu buttons map 1:1 (none registered in this port).
    const customs = this.customButtons.map(
      (b) => new MobileButton(b.icon, b.text, b.runnable));

    if (!isPortrait()) {
      // landscape (Java L159-177): two rows of four
      this.container.marginTop(60);
      this.container.add(play);
      this.container.add(join);
      this.container.add(custom);
      this.container.add(maps);
      // add odd custom buttons
      for (let i = 1; i < customs.length; i += 2) {
        this.container.add(customs[i]);
      }
      this.container.row();

      this.container.add(editor);
      this.container.add(tools);
      this.container.add(mods);
      // add even custom buttons (before the exit button)
      for (let i = 0; i < customs.length; i += 2) {
        this.container.add(customs[i]);
      }
      this.container.add(exit); // Java: ios ? about : exit — web = non-ios
    } else {
      // portrait (Java L178-193): two columns
      this.container.marginTop(0);
      this.container.add(play);
      this.container.add(maps);
      this.container.row();
      this.container.add(custom);
      this.container.add(join);
      this.container.row();
      this.container.add(editor);
      this.container.add(tools);
      this.container.row();
      this.container.add(mods);
      // add custom buttons
      for (let i = 0; i < customs.length; i++) {
        this.container.add(customs[i]);
        if (i % 2 === 0) this.container.row();
      }
      this.container.add(exit); // Java: ios ? about : exit — web = non-ios
    }
  }

  /** Java buildDesktop() (L196-242). */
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
            new MenuButton(UI.get('campaign'), Icon.play, () => this.checkPlay(() => UI.campaign.show())),
            new MenuButton(UI.get('joingame'), Icon.add, () => this.checkPlay(() => UI.join.show())),
            new MenuButton(UI.get('customgame'), Icon.terrain, () => this.checkPlay(() => UI.custom.show())),
            new MenuButton(UI.get('loadgame'), Icon.download, () => this.checkPlay(() => UI.loadGame.show())),
          ]),
        new MenuButton(UI.get('database.button'), Icon.menu,
          () => { /* opens submenu on desktop */ },
          [
            new MenuButton(UI.get('schematics'), Icon.paste, () => UI.schematics.show()),
            new MenuButton(UI.get('database'), Icon.book, () => { showDatabase(); }),
            new MenuButton(UI.get('about.button'), Icon.info, () => UI.about.show()),
          ]),
        new MenuButton(UI.get('editor'), Icon.terrain, () => this.checkPlay(() => UI.maps.show())),
        new MenuButton(UI.get('mods'), Icon.book, () => UI.mods.show()),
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
      // Java fadeInMenu = Actions.alpha(1, 0.15s, Interp.fade) / fadeOutMenu
      // = alpha(1) then alpha(0, 0.2s, Interp.fade) + clearChildren at the
      // end (MenuFragment.java L252-265). Core.graphics.delta is in seconds;
      // Interp.fade = x·x·(3 - 2x) smoothstep easing.
      const fade = this.submenuFade;
      if (fade == null) return;
      fade.t = Math.min(1, fade.t + (Core.graphics?.delta ?? 0) / fade.duration);
      const eased = fade.t * fade.t * (3 - 2 * fade.t);
      submenu.color.a = fade.from + (fade.to - fade.from) * eased;
      if (fade.t >= 1) {
        this.submenuFade = null;
        if (fade.to === 0) submenu.clearChildren();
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
    // Java: blocked when mods have content errors — no mods on web yet
    run();
  }

  /** Java fadeInMenu() (L252-255): alpha(current → 1, 0.15s, Interp.fade). */
  private fadeInMenu(): void {
    this.submenuFade = { from: this.submenu.color.a, to: 1, t: 0, duration: 0.15 };
  }

  /** Java fadeOutMenu() (L257-265): jump to alpha 1, then alpha(→ 0, 0.2s,
   *  Interp.fade), clearing children when the action completes. */
  private fadeOutMenu(): void {
    // nothing to fade out
    if (this.submenu.getChildren().length === 0) return;
    this.submenu.color.a = 1;
    this.submenuFade = { from: 1, to: 0, t: 0, duration: 0.2 };
  }

  /** Java buttons() (L267-294). */
  private buttons(t: Table, list: MenuButton[]): void {
    for (const b of list) {
      const out: Button[] = [];
      const button = this.menuButton(b, () => {
        if (this.currentMenu === out[0]) {
          this.currentMenu = null;
          this.fadeOutMenu();
        } else if (b.submenu != null && b.submenu.length > 0) {
          this.currentMenu = out[0];
          this.submenu.clearChildren();
          this.fadeInMenu();
          // correctly offset the button (Java L281): the spacer aligns the
          // first submenu button's top with the clicked button's top. Java
          // computes (height - marginTop - marginBottom - getY(Align.topLeft))
          // in its y-up stage coords; this port's scene is y-down, where the
          // button's y IS its top edge, so the spacer is simply button.y
          // (both tables are full-height siblings at the same origin).
          this.submenu.add().height(out[0] != null ? out[0].y : 0);
          this.submenu.row();
          this.buttons(this.submenu, b.submenu);
        } else {
          this.currentMenu = null;
          this.fadeOutMenu();
          b.runnable();
        }
      });
      out[0] = button;
      button.update(() => button.setChecked(this.currentMenu === out[0]));
      // Java: t.button(...).marginLeft(11f) — Cell.marginLeft delegates to the
      // button Table's internal left margin (arc Cell.java L356-361).
      t.add(button).marginLeft(11);
      t.row();
    }
  }

  /**
   * arc Table.button(text, image, style, listener) (arc Table.java L544-550):
   * `new TextButton(text, style)` (label cell .grow().wrap()) +
   * `add(new Image(image)).size(image.imageSize())` + getCells().reverse() —
   * no extra padding; the icon cell is its glyph size and the label grows to
   * fill the rest (text centered within it).
   */
  private menuButton(b: MenuButton, onClick: () => void): Button {
    // Styles.flatToggleMenut — see the file-header notes for the exact
    // drawable/color contract (transparent up, #454545 over, flatDown
    // down/checked). Falls back to the scene default only pre-Styles.load().
    const style = Styles.flatToggleMenut ?? undefined;
    const button = new TextButton(b.text, style);
    if (b.icon != null) {
      // Java: add(new Image(icon)).size(icon.imageSize()) — per-glyph size
      // (max(w,h)). W6-c locks the column uniform (MENU_ICON_SIZE) so every
      // row's icon cell and label cell start at the same x; see header note.
      button.add(new Image(b.icon)).size(MENU_ICON_SIZE);
      button.getCells().reverse();
    }
    button.clicked(onClick);
    return button;
  }
}

/** The global MenuFragment singleton (ui.menufrag). */
export const menufrag = new MenuFragment();
