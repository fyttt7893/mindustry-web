/**
 * dialogs-about.ts — AboutDialog port (v159.7).
 *
 * Java reference: mindustry/core/src/mindustry/ui/dialogs/AboutDialog.java
 *   - "@about.button" dialog with a ScrollPane of link cards (Links.getLinks()):
 *     every card is a 600x80 (desktop) grayPanel row: 40px color strip (link
 *     color + darker bottom edge), 75x80 icon panel, accent title + wrapped
 *     lightgray description, and a 75x80 link icon button.
 *   - buttons: "@back" (addCloseButton) + "@credits" (200x64).
 *   - showCredits(): "@credits" dialog — centered "@credits.text", accent
 *     divider, "@contributors" + a 3-per-row pane of contributor names.
 *   - Links.java: the 12 link entries (name → url, icon, color); entries in
 *     bannedItems are skipped on ios/steam builds (neither applies here, so
 *     all 12 render — same as the desktop release build).
 *
 * Web-port notes / deviations:
 * - Link buttons attempt window.open() first (Core.app has no openURI on web);
 *   when the popup is blocked, the Java failure path runs: "@linkfail" error
 *   dialog + the URL is copied to the clipboard.
 * - The "contributors" file (Java: Core.files.internal("contributors")) is not
 *   part of the web assets; it is fetched from /assets/contributors and, when
 *   missing, the credits dialog shows only "@credits.text" (gap: contributor
 *   list not bundled).
 * - Core.graphics.isPortrait() does not exist on the port's GraphicsApi; the
 *   height>width check is the same computation.
 */
import { Core } from '@/game/core';
import { Table } from '@/game/arc/scene/table';
import { BaseDialog, Dialog } from '@/game/arc/scene/dialog';
import { ScrollPane, Label } from '@/game/arc/scene/widgets';
import { Color } from '@/game/arc/graphics/color';
import { Align } from '@/game/arc/graphics/font';
import { Styles, Pal } from './styles';
import { Icon } from './icons';

// ---------------------------------------------------------------------------
// localized text helpers (local copies — this module must not import ui.ts)
// ---------------------------------------------------------------------------

function bundleGet(key: string, def?: string): string {
  const b = Core.bundle;
  if (b == null) return def ?? key;
  return b.has(key) ? b.get(key) : (def ?? key);
}

/** arc Strings.capitalize. */
function capitalize(s: string): string {
  return s.length === 0 ? s : s[0].toUpperCase() + s.substring(1);
}

/** Java AboutDialog.bannedItems — skipped when (ios || steam); neither here. */
const BANNED_ITEMS = new Set(['google-play', 'itch.io', 'dev-builds', 'f-droid']);
const IOS = false;
const STEAM = false;

/** mindustry.ui.Links.LinkEntry. */
interface LinkEntry {
  name: string;
  title: string;
  description: string;
  link: string;
  color: Color;
  icon: (typeof Icon)['link'];
}

/** mindustry.ui.Links.createLinks() — the 12 release links, Java order. */
function createLinks(): LinkEntry[] {
  const hex = (h: string): Color => new Color().setHex(h);
  const entries: Array<[string, string, LinkEntry['icon'], Color]> = [
    ['discord', 'https://discord.gg/mindustry', Icon.discord, hex('7289da')],
    ['changelog', 'https://github.com/Anuken/Mindustry/releases', Icon.list, Pal.accent.cpy()],
    ['trello', 'https://trello.com/b/aE2tcUwF', Icon.trello, hex('026aa7')],
    ['wiki', 'https://mindustrygame.github.io/wiki/', Icon.book, hex('0f142f')],
    ['suggestions', 'https://github.com/Anuken/Mindustry-Suggestions/issues/new/choose/', Icon.add, hex('ebebeb')],
    ['reddit', 'https://www.reddit.com/r/Mindustry/', Icon.redditAlien, hex('ee593b')],
    ['itch.io', 'https://anuke.itch.io/mindustry', Icon.itchio, hex('fa5c5c')],
    ['google-play', 'https://play.google.com/store/apps/details?id=io.anuke.mindustry', Icon.googleplay, hex('689f38')],
    ['f-droid', 'https://f-droid.org/packages/io.anuke.mindustry/', Icon.android, hex('026aa7')],
    ['github', 'https://github.com/Anuken/Mindustry/', Icon.github, hex('24292e')],
    ['dev-builds', 'https://github.com/Anuken/MindustryBuilds', Icon.githubSquare, hex('fafbfc')],
    ['bug', 'https://github.com/Anuken/Mindustry/issues/new?assignees=&labels=bug&projects=&template=bug_report.yml', Icon.wrench, hex('cbd97f')],
  ];

  return entries.map(([name, link, icon, color]) => ({
    name,
    link,
    icon,
    color,
    // Java LinkEntry ctor: description then title (bundle fallbacks included)
    description: Core.bundle?.has(`link.${name}.description`) ? Core.bundle.get(`link.${name}.description`) : '',
    title: Core.bundle?.has(`link.${name}.title`)
      ? Core.bundle.get(`link.${name}.title`)
      : capitalize(name.replace(/-/g, ' ')),
  }));
}

/** Local UI.showErrorMessage (UI.java L495-508) — no ui.ts import allowed. */
function showErrorMessage(text: string): void {
  const dialog = new Dialog('');
  dialog.setFillParent(true);
  dialog.cont.margin(15);
  dialog.cont.add(bundleGet('error.title'));
  dialog.cont.row();
  dialog.cont.image(Styles.whiteui, Color.scarlet).width(300).pad(2).height(4);
  dialog.cont.row();
  const cell = dialog.cont.add(text).pad(2).growX().wrap();
  (cell.get() as Label).setAlignment(Align.center);
  dialog.cont.row();
  dialog.cont.button(bundleGet('ok'), () => dialog.hide()).size(120, 50).pad(4);
  dialog.closeOnBack();
  dialog.show();
}

// ---------------------------------------------------------------------------
// AboutDialog
// ---------------------------------------------------------------------------

class AboutDialogImpl extends BaseDialog {
  /** Java Seq<String> contributors — one name per line of the internal file. */
  private contributors: string[] = [];
  private contributorsFetched = false;

  constructor() {
    super(bundleGet('about.button', 'About'), Styles.defaultDialog ?? undefined);

    // Java: shown(() -> { contributors = read("contributors"); app.post(setup) })
    //      + shown(this::setup) + onResize(this::setup)
    this.shown(() => {
      this.fetchContributors();
      this.setup();
    });
    this.resized(() => this.setup());
  }

  /** Core.files.internal("contributors").readString("UTF-8").split("\n"). */
  private fetchContributors(): void {
    if (this.contributorsFetched) return;
    this.contributorsFetched = true;
    void fetch('/assets/contributors')
      .then((res) => (res.ok ? res.text() : null))
      .then((text) => {
        if (text != null && text.length > 0) {
          this.contributors = text.split('\n').filter((l) => l.trim().length > 0);
        }
      })
      .catch(() => { /* missing asset — credits shows only "@credits.text" */ });
  }

  /** AboutDialog.setup() — link cards in a scroll pane. */
  setup(): void {
    this.cont.clearChildren();
    this.buttons.clearChildren();

    const h = (Core.graphics != null && Core.graphics.height > Core.graphics.width) ? 90 : 80;
    const w = (Core.graphics != null && Core.graphics.height > Core.graphics.width) ? 400 : 600;

    const inTable = new Table();
    const pane = new ScrollPane(inTable);

    for (const link of createLinks()) {
      if ((IOS || STEAM) && BANNED_ITEMS.has(link.name)) continue;

      const table = new Table(Styles.grayPanel);
      table.margin(0);

      // left color strip: main color + darker (0.6,0.6,0.8) bottom edge
      table.table((img) => {
        img.image(Styles.whiteui, link.color).height(h - 5).width(40);
        img.row();
        img.image(Styles.whiteui, link.color.cpy().mul(new Color(0.6, 0.6, 0.8, 1))).height(5).width(40);
      }).expandY();

      // icon panel
      table.table((i) => {
        i.background(Styles.grayPanel);
        i.image(link.icon);
      }).size(h - 5, h);

      // title + description
      table.table((inset) => {
        inset.add(`[accent]${link.title}`).growX().left();
        inset.row();
        inset.labelWrap(link.description).width(w - 100 - h).color(Color.lightGray).growX();
      }).padLeft(8);

      // open-link button
      table.button(Icon.link, Styles.clearNonei, () => this.openLink(link)).size(h - 5, h);

      inTable.add(table).size(w, h).padTop(5).row();
    }

    // (Java adds a second shown() that scroll-focuses the pane after 1 frame —
    // the port's Dialog.show() already focuses the first ScrollPane child.)

    this.cont.add(pane).growX();

    this.addCloseButton();
    this.buttons.button(bundleGet('credits'), () => this.showCredits()).size(200, 64);
  }

  /** Java: Core.app.openURI(link.link) → on failure "@linkfail" + clipboard. */
  private openLink(link: LinkEntry): void {
    let opened = false;
    try {
      opened = typeof window !== 'undefined' && window.open(link.link, '_blank', 'noopener') != null;
    } catch {
      opened = false;
    }
    if (!opened) {
      Core.app?.setClipboard(link.link);
      showErrorMessage(bundleGet('linkfail'));
    }
  }

  /** AboutDialog.showCredits(). */
  showCredits(): void {
    const dialog = new BaseDialog(bundleGet('credits'), Styles.defaultDialog ?? undefined);
    dialog.addCloseButton();
    const cell = dialog.cont.add(bundleGet('credits.text')).fillX().wrap();
    (cell.get() as Label).setAlignment(Align.center);
    dialog.cont.row();

    if (this.contributors.length > 0) {
      dialog.cont.image(Styles.whiteui, Pal.accent).fillX().height(3).pad(3);
      dialog.cont.row();
      dialog.cont.add(bundleGet('contributors'));
      dialog.cont.row();
      dialog.cont.pane((t) => {
        let i = 0;
        t.left();
        for (const c of this.contributors) {
          t.add(`[lightgray]${c}`).left().pad(3).padLeft(6).padRight(6);
          if (++i % 3 === 0) t.row();
        }
      });
    }

    dialog.show();
  }
}

let aboutInstance: AboutDialogImpl | null = null;

/** The AboutDialog factory (ui.about — AboutDialog.java). */
export function aboutDialog(): BaseDialog {
  if (aboutInstance == null) aboutInstance = new AboutDialogImpl();
  return aboutInstance;
}
