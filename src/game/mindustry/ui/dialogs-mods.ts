/**
 * dialogs-mods.ts — ModsDialog port (v159.7).
 *
 * Java reference: mindustry/core/src/mindustry/ui/dialogs/ModsDialog.java
 *   - "@mods" dialog. Buttons row: "@back" (addCloseButton, 210x64 default),
 *     "@mods.guide" (210x64, link icon) and — desktop only — "@mods.openfolder"
 *     (defaults-sized, link icon).
 *   - setup(): cont.defaults().width(min(screenW/1.05, 556)).pad(4);
 *     "@mod.reloadrequired" (invisible — no reload pending), then a
 *     flatBordert button row — "@mod.import" (add icon) and "@mods.browser"
 *     (menu icon), growX/60f/uniformX with 12f margin, width
 *     min(screenW/1.05 - 28, 520) — then either the installed-mods list
 *     (search field + rows: icon / name+description / enable+delete, clicking
 *     opens showMod) or, with mods.list() empty, a black6 80f table with
 *     "@mods.none".
 *   - Import button opens the "@mod.import" sub-dialog: Tex.button table,
 *     flatt buttons "@mod.import.file" / "@mod.import.github" (300x70).
 *   - githubImportMod: repo text input → GitHub API → zip/jar download.
 *   - showMod: name/author/version/description + repo buttons.
 *
 * Java reference: mindustry/core/src/mindustry/ui/dialogs/ModBrowserDialog.java
 *   - "@mods.browser" — search + sort toggle (date/stars), mod listing cards
 *     (icon, name, stars, installed marker) fetched from modJsonURLs;
 *     clicking a card opens the detail dialog (description + author) with
 *     Back / Add-Reinstall / Repo buttons.
 *
 * Web-port equivalents (W8-I1a — replaces the "@feature.unsupported" stubs):
 * - mod.import.file: hidden <input type=file accept=".zip,.jar" multiple>
 *   (Java FileChooser.open("zip","jar")). The zip's mod.hmeta/mod.json is
 *   parsed for real name/author/version/description; imported mods are kept
 *   as in-browser stubs (persisted to Core.settings "mods-list") and listed
 *   1:1 — actually loading mod content is not possible on the web port.
 * - mod.import.github: 1:1 text input, then the GitHub REST API (CORS-ok):
 *   repo info + mod.hmeta via the contents API; the zip/jar is delivered as
 *   a browser download (codeload URLs have no CORS headers, so the archive
 *   cannot be fetched into memory) and the mod is listed as a stub.
 * - mods.browser: fetches the real mod listing from modJsonURLs
 *   (raw.githubusercontent.com / jsdelivr — CORS-ok) with the jsdelivr
 *   fallback; cards show name/stars; detail dialog offers Add (github
 *   import) and Repo (openURI). Mod icons and the releases list are omitted.
 * - mods.openfolder: window.showDirectoryPicker() where available — picks a
 *   local folder, lists its .zip/.jar mods, clicking imports them. Fallback:
 *   a dialog listing the loaded (browser-storage) mods — the web "folder".
 */
import { Core } from '@/game/core';
import { Table } from '@/game/arc/scene/table';
import type { Cell } from '@/game/arc/scene/table';
import { BaseDialog, Dialog } from '@/game/arc/scene/dialog';
import { Label, TextField, TextButton } from '@/game/arc/scene/widgets';
import type { TextButtonStyle } from '@/game/arc/scene/widgets';
import { ColorDrawable } from '@/game/arc/scene/drawable';
import type { Drawable } from '@/game/arc/scene/drawable';
import { Color } from '@/game/arc/graphics/color';
import { Align } from '@/game/arc/graphics/font';
import { requestText } from '@/game/platform/textinput';
import { inflateRaw } from '@/game/arc/util/inflate';
import { Vars } from '@/game/mindustry/core/vars';
import { Styles, Pal } from './styles';
import { Icon, Iconc } from './icons';

// ---------------------------------------------------------------------------
// localized text helpers (local copies — this module must not import ui.ts)
// ---------------------------------------------------------------------------

function bundleGet(key: string, def?: string): string {
  const b = Core.bundle;
  if (b == null) return def ?? key;
  return b.has(key) ? b.get(key) : (def ?? key);
}

function bundleFormat(key: string, args: (string | number)[]): string {
  const b = Core.bundle;
  if (b == null) return key;
  if (!b.has(key)) return key;
  return b.get(key, args);
}

/** Java Vars.mobile — runtime read (ModsDialog.java L49/L287/L383-390 branch
 *  on the live static; `?device=mobile` must adapt the mods UI). */
function isMobile(): boolean { return Vars.mobile; }

/** Java Vars.modGuideURL. */
const MOD_GUIDE_URL = 'https://mindustrygame.github.io/wiki/modding/1-modding/';

/** Java Vars.ghApi. */
const GH_API = 'https://api.github.com';

/** Java Vars.modJsonURLs. */
const MOD_JSON_URLS = [
  'https://raw.githubusercontent.com/Anuken/MindustryMods/master/mods.json',
  'https://cdn.jsdelivr.net/gh/anuken/mindustrymods/mods.json',
];

/** The GitHub repo holding the mod listing (browse fallback link). */
const MOD_LISTING_URL = 'https://github.com/Anuken/MindustryMods';

/** Local UI.showInfo — centered text + OK, no ui.ts import. */
function showInfo(info: string): void {
  const dialog = new Dialog('');
  const cell = dialog.cont.margin(15).add(info).width(400).wrap();
  (cell.get() as Label).setAlignment(Align.center, Align.center);
  dialog.cont.button(bundleGet('ok'), () => dialog.hide()).size(110, 50).pad(4);
  dialog.closeOnBack();
  dialog.show();
}

/** Local UI.showConfirm — title/text + Cancel/OK. */
function showConfirm(title: string, text: string, onConfirmed: () => void): void {
  const dialog = new Dialog(title);
  const cell = dialog.cont.margin(15).add(text).width(420).wrap();
  (cell.get() as Label).setAlignment(Align.center, Align.center);
  dialog.cont.button(bundleGet('cancel'), () => dialog.hide()).size(130, 54).pad(4);
  dialog.cont.button(bundleGet('ok'), () => {
    dialog.hide();
    onConfirmed();
  }).size(130, 54).pad(4);
  dialog.closeOnBack();
  dialog.show();
}

/** Local UI.showTextInput (desktop branch, UI.java L328-350).
 *  W22-M1 (Issue 3): touch devices go through the browser-native prompt FIRST
 *  (Java mobile branch, UI.java L310-322 — Core.input.getTextInput); the modal
 *  below stays the desktop branch (L323-355). */
function showTextInput(titleText: string, text: string, def: string, confirmed: (text: string) => void): void {
  if (requestText({
    title: titleText,
    message: text,
    text: def,
  }, confirmed)) {
    return;
  }
  const dialog = new Dialog(titleText);
  dialog.cont.margin(30).add(text).padRight(6);
  const input = new TextField(def);
  dialog.cont.add(input).size(400, 55).padTop(8);
  dialog.cont.row();
  dialog.cont.button(bundleGet('cancel'), () => dialog.hide()).size(120, 54).pad(4);
  dialog.cont.button(bundleGet('ok'), () => {
    dialog.hide();
    confirmed(input.getText());
  }).size(120, 54).pad(4);
  dialog.closeOnBack();
  dialog.show();
  Core.scene?.setKeyboardFocus(input);
}

/** arc Table.button(text, image, style, clicked) — typed-overload helper. */
function textIconButton(
  table: Table, text: string, image: Drawable, style: TextButtonStyle, clicked: () => void,
): Cell<TextButton> {
  return (table as unknown as {
    button(t: string, i: Drawable, s: TextButtonStyle, c: () => void): Cell<TextButton>;
  }).button(text, image, style, clicked);
}

/** Core.app.openURI — opens a tab; shows "@linkfail" when blocked. */
function openURI(url: string): void {
  let opened = false;
  try {
    opened = typeof window !== 'undefined' && window.open(url, '_blank', 'noopener') != null;
  } catch {
    opened = false;
  }
  if (!opened) showInfo(bundleGet('linkfail'));
}

/** Java Strings.matches — case-insensitive substring. */
function matches(query: string, text: string | null | undefined): boolean {
  if (query == null || query.length === 0) return true;
  return (text ?? '').toLowerCase().includes(query.toLowerCase());
}

// ---------------------------------------------------------------------------
// web platform helpers
// ---------------------------------------------------------------------------

/** FileChooser.open(ext).submitMulti — hidden <input type=file> equivalent. */
function pickFiles(accept: string, multiple: boolean, onPicked: (files: File[]) => void): void {
  if (typeof document === 'undefined') return;
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.multiple = multiple;
  input.style.display = 'none';
  const cleanup = (): void => input.remove();
  input.addEventListener('change', () => {
    onPicked(Array.from(input.files ?? []));
    cleanup();
  });
  input.addEventListener('cancel', cleanup);
  document.body.appendChild(input);
  input.click();
}

/** Navigates to a download URL (zip/jar archives have no CORS headers). */
function anchorDownload(url: string, filename: string): void {
  if (typeof document === 'undefined') return;
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.target = '_blank';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// ---------------------------------------------------------------------------
// mod metadata (mindustry.mod.ModMeta subset) + zip reader
// ---------------------------------------------------------------------------

interface ModMeta {
  displayName?: string;
  name?: string;
  author?: string;
  version?: string;
  description?: string;
  minGameVersion?: string;
}

/** mindustry.core.Mods metaFiles — root metadata file names. */
const META_FILES = ['mod.hmeta', 'mod.json'];

/**
 * Minimal zip reader: locates a root-level metadata entry in the central
 * directory and inflates it (STORED or DEFLATE). Returns null when absent.
 */
function readZipMetaEntry(bytes: Uint8Array): { name: string; data: Uint8Array } | null {
  if (bytes.length < 22) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // End of Central Directory record (scan backwards over the comment)
  let eocd = -1;
  const scanStart = Math.max(0, bytes.length - 22 - 65_536);
  for (let i = bytes.length - 22; i >= scanStart; i--) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const entryCount = view.getUint16(eocd + 10, true);

  let ptr = view.getUint32(eocd + 16, true); // central directory offset
  for (let i = 0; i < entryCount; i++) {
    if (ptr + 46 > bytes.length
      || bytes[ptr] !== 0x50 || bytes[ptr + 1] !== 0x4b || bytes[ptr + 2] !== 0x01 || bytes[ptr + 3] !== 0x02) {
      return null;
    }
    const method = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOffset = view.getUint32(ptr + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));

    if (META_FILES.includes(name)) {
      // local file header: 30 bytes + name + extra → data
      if (localOffset + 30 > bytes.length
        || bytes[localOffset] !== 0x50 || bytes[localOffset + 1] !== 0x4b
        || bytes[localOffset + 2] !== 0x03 || bytes[localOffset + 3] !== 0x04) {
        return null;
      }
      const lNameLen = view.getUint16(localOffset + 26, true);
      const lExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const raw = bytes.subarray(dataStart, dataStart + compressedSize);
      if (method === 0) return { name, data: raw };
      if (method === 8) {
        const [inflated] = inflateRaw(bytes, dataStart, compressedSize);
        return { name, data: inflated };
      }
      return null;
    }
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

/** Mods.importMod meta step — reads mod.hmeta / mod.json from a zip/jar. */
function readModMeta(file: File): Promise<ModMeta | null> {
  return file.arrayBuffer()
    .then((buffer) => {
      const entry = readZipMetaEntry(new Uint8Array(buffer));
      if (entry == null) return null;
      try {
        return JSON.parse(new TextDecoder().decode(entry.data)) as ModMeta;
      } catch {
        return null;
      }
    })
    .catch(() => null);
}

// ---------------------------------------------------------------------------
// mod stub store (Java mods.list() — web mods cannot inject content)
// ---------------------------------------------------------------------------

interface ModStub {
  internalName: string;
  displayName: string;
  author: string | null;
  version: string | null;
  description: string | null;
  repo: string | null;
  java: boolean;
  enabled: boolean;
  fileName: string | null;
}

const modsStore = {
  list: [] as ModStub[],
  loaded: false,

  ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    const settings = Core.settings;
    if (settings == null) return;
    this.list = settings.getJson<ModStub[]>('mods-list', []);
  },

  add(mod: ModStub): void {
    this.ensureLoaded();
    // same repo/internal name → replace (Java githubImportMod reinstall)
    const idx = this.list.findIndex((m) => (mod.repo != null && m.repo === mod.repo) || m.internalName === mod.internalName);
    if (idx >= 0) this.list[idx] = mod;
    else this.list.push(mod);
    this.persist();
  },

  remove(mod: ModStub): void {
    const idx = this.list.indexOf(mod);
    if (idx >= 0) this.list.splice(idx, 1);
    this.persist();
  },

  setEnabled(mod: ModStub, enabled: boolean): void {
    mod.enabled = enabled;
    this.persist();
  },

  persist(): void {
    Core.settings?.putJson('mods-list', this.list);
  },
};

// ---------------------------------------------------------------------------
// ModBrowserDialog (Java ModBrowserDialog) — real mod listing
// ---------------------------------------------------------------------------

/** mindustry.mod.ModListing. */
interface ModListing {
  repo: string | null;
  name: string;
  internalName: string | null;
  author: string | null;
  lastUpdated: string | null;
  description: string | null;
  minGameVersion: string | null;
  version: string | null;
  hasScripts: boolean;
  hasJava: boolean;
  hasIcon: boolean;
  stars: number;
}

let modListCache: ModListing[] | null = null;
let modListFetching = false;
let modListFailed = false;

/** ModBrowserDialog.getModList — fetches modJsonURLs with fallback. */
function getModList(listener: (listings: ModListing[] | null) => void): void {
  if (modListCache != null) {
    listener(modListCache);
    return;
  }
  if (modListFetching) return;
  modListFetching = true;

  const tryFetch = (index: number): void => {
    if (index >= MOD_JSON_URLS.length) {
      modListFetching = false;
      modListFailed = true;
      listener(null);
      return;
    }
    void fetch(MOD_JSON_URLS[index])
      .then(async (res) => {
        if (!res.ok) throw new Error(`${res.status}`);
        return JSON.parse(await res.text()) as ModListing[];
      })
      .then((listings) => {
        // Java: sort by lastUpdated, newest first
        listings.sort((a, b) => (b.lastUpdated ?? '').localeCompare(a.lastUpdated ?? ''));
        modListCache = listings;
        modListFetching = false;
        listener(listings);
      })
      .catch(() => tryFetch(index + 1));
  };
  tryFetch(0);
}

class ModBrowserDialogImpl extends BaseDialog {
  private searchtxt = '';
  private orderDate = true;
  private browserTable = new Table();

  constructor() {
    super(bundleGet('mods.browser', 'Mod Browser'), Styles.defaultDialog ?? undefined);

    this.cont.table((table) => {
      table.left();
      table.image(Icon.zoom);
      table.field('', (res) => {
        this.searchtxt = res;
        this.rebuildBrowser();
      }).growX();
      const sortButton = table.button(Icon.list, Styles.emptyi, 32, () => {
        this.orderDate = !this.orderDate;
        this.updateSortTooltip(sortButton);
        this.rebuildBrowser();
      }).size(40).get();
      this.updateSortTooltip(sortButton);
    }).fillX().padBottom(4);

    this.cont.row();
    this.browserTable.margin(10).top();
    this.cont.pane(this.browserTable).scrollX(false);
    this.addCloseButton();
    this.makeButtonOverlay();

    this.resized(() => this.rebuildBrowser());
    this.shown(() => this.rebuildBrowser());
  }

  /** sort toggle tooltip (Java L53-54: list/star icons + tooltip). */
  private updateSortTooltip(button: { tooltipText: string | null }): void {
    button.tooltipText = this.orderDate
      ? bundleGet('mods.browser.sortdate')
      : bundleGet('mods.browser.sortstars');
  }

  /** ModBrowserDialog.rebuildBrowser (L204-416, icons/releases omitted). */
  rebuildBrowser(): void {
    const pane = this.browserTable;
    modsStore.ensureLoaded();
    const installed = new Set(modsStore.list.map((m) => m.repo).filter((r): r is string => r != null));

    pane.clearChildren();
    const loading = pane.add(bundleGet('loading'));
    void loading;

    getModList((listings) => {
      pane.clearChildren();
      if (listings == null) {
        // Java: showModError(error) → error dialog + hide
        const cell = pane.add(`[scarlet]${bundleFormat('connectfail', ['fetch failed'])}[]`).wrap().width(420).pad(6);
        (cell.get() as Label).setAlignment(Align.center, Align.center);
        pane.row();
        pane.button(bundleGet('mods.github.open'), Icon.link, () => openURI(MOD_LISTING_URL)).size(220, 56).pad(6);
        return;
      }

      const cols = Math.max(Math.trunc((Core.graphics?.width ?? 800) / 480), 1);
      let i = 0;
      const starChar = String.fromCharCode(Iconc.codes.get('star') ?? 0x2b50);

      const shown = this.orderDate ? listings : [...listings].sort((a, b) => b.stars - a.stars);
      for (const mod of shown) {
        if (!matches(this.searchtxt, mod.name) && !matches(this.searchtxt, mod.repo)) continue;

        const s = 64;
        pane.button((con: Table) => {
          con.margin(0);
          con.left();

          // icon placeholder (Java: BorderImage with the fetched mod icon)
          con.table(Styles.black6, (ic) => {
            ic.add('').width(0);
            ic.image(new ColorDrawable(Pal.darkerGray)).size(s - 16).pad(8);
          }).size(s).pad(8);

          const isInstalled = mod.repo != null && installed.has(mod.repo);
          const infoText =
            `[accent]${mod.name.replace(/\n/g, '')}` +
            (isInstalled ? `\n[lightgray]${bundleGet('mod.installed')}` : '') +
            `\n[lightgray]${starChar} ${mod.stars}`;
          con.add(infoText).width(358).wrap().grow().pad(4, 2, 4, 6).top().left().labelAlign(Align.topLeft);
        }, Styles.grayt, () => this.showListing(mod)).width(438).pad(4).growX().left().height(s + 16).fillY();

        if (++i % cols === 0) pane.row();
      }
    });
  }

  /** Mod listing detail dialog (Java L329-411, releases omitted). */
  private showListing(mod: ModListing): void {
    const sel = new BaseDialog(mod.name, Styles.defaultDialog ?? undefined);
    sel.cont.pane((p) => {
      const cell = p.add(`${mod.description ?? ''}\n\n[accent]${bundleGet('editor.author')}[lightgray] ${mod.author ?? ''}`);
      cell.width(500).wrap().pad(4);
      (cell.get() as Label).setAlignment(Align.center, Align.left);
    }).grow();
    sel.buttons.defaults().size(150, 54).pad(2);
    sel.buttons.button(bundleGet('back'), Icon.left, () => sel.hide());
    sel.buttons.button(bundleGet('mods.browser.add'), Icon.download, () => {
      sel.hide();
      if (mod.repo != null) githubImportMod(mod.repo, mod.hasJava);
    });
    sel.buttons.button(bundleGet('mods.github.open'), Icon.link, () => {
      if (mod.repo != null) openURI(`https://github.com/${mod.repo}`);
    });
    sel.show();
  }
}

let browserInstance: ModBrowserDialogImpl | null = null;

// ---------------------------------------------------------------------------
// GitHub import (Java ModsDialog.githubImportMod, L511-600)
// ---------------------------------------------------------------------------

async function fetchJson(url: string): Promise<{ ok: boolean; status: number; json: Record<string, unknown> | null }> {
  const res = await fetch(url, { headers: { Accept: 'application/vnd.github+json' } });
  if (!res.ok) return { ok: false, status: res.status, json: null };
  try {
    return { ok: true, status: res.status, json: JSON.parse(await res.text()) as Record<string, unknown> };
  } catch {
    return { ok: false, status: 0, json: null };
  }
}

/** Java ModsDialog.showModError (L497-509) — never '@feature.unsupported'. */
function showModError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  showInfo(bundleFormat('connectfail', [message]));
}

/** Reads mod.hmeta / mod.json via the GitHub contents API (CORS-ok). */
async function fetchModMetaFromApi(repo: string, branch: string): Promise<ModMeta | null> {
  for (const meta of META_FILES) {
    const res = await fetchJson(`${GH_API}/repos/${repo}/contents/${meta}?ref=${encodeURIComponent(branch)}`);
    if (!res.ok || res.json == null) continue;
    const content = res.json['content'];
    const encoding = res.json['encoding'];
    if (typeof content === 'string' && encoding === 'base64') {
      try {
        return JSON.parse(atob(content.replaceAll('\n', ''))) as ModMeta;
      } catch {
        // try the next meta file
      }
    }
  }
  return null;
}

/**
 * Java githubImportMod: repo metadata → (java? release jar : branch zipball).
 * Web: the archive itself is delivered as a browser download and the mod is
 * listed as a stub with its real metadata.
 */
function githubImportMod(repo: string, hasJavaHint: boolean): void {
  const dialog = new BaseDialog(bundleGet('mods.downloading', `Downloading Mod: ${repo}`), Styles.defaultDialog ?? undefined);
  let cancelled = false;
  dialog.cont.add(bundleFormat('mods.downloading', [repo])).wrap().width(420).pad(10);
  dialog.cont.row();
  dialog.cont.button(bundleGet('cancel'), Icon.cancel, () => {
    cancelled = true;
    dialog.hide();
  }).size(160, 56).pad(6);
  dialog.show();

  const finish = (): void => {
    if (!cancelled) dialog.hide();
  };

  void (async () => {
    try {
      const info = await fetchJson(`${GH_API}/repos/${repo}`);
      if (!info.ok || info.json == null) throw new Error(`repository "${repo}" not found`);
      const branch = typeof info.json['default_branch'] === 'string' ? (info.json['default_branch'] as string) : 'master';
      const language = typeof info.json['language'] === 'string' ? (info.json['language'] as string) : '';
      const repoName = typeof info.json['name'] === 'string' ? (info.json['name'] as string) : repo;

      // Java heuristic: class mod languages → release jar path (L536)
      const isJava = hasJavaHint || ['Java', 'Kotlin', 'Groovy', 'Scala'].includes(language);

      const meta = await fetchModMetaFromApi(repo, branch);

      let downloadUrl: string | null = null;
      let fileName = `${repo.replace('/', '')}.zip`;
      if (isJava) {
        const release = await fetchJson(`${GH_API}/repos/${repo}/releases/latest`);
        if (release.ok && Array.isArray(release.json?.['assets'])) {
          const assets = release.json['assets'] as { name?: string; browser_download_url?: string }[];
          const asset = assets.find((a) => a.name?.startsWith('dexed') && a.name.endsWith('.jar'))
            ?? assets.find((a) => a.name?.endsWith('.jar'));
          if (asset?.browser_download_url != null) {
            downloadUrl = asset.browser_download_url;
            fileName = asset.name ?? fileName;
          }
        }
      } else {
        downloadUrl = `${GH_API}/repos/${repo}/zipball/${encodeURIComponent(branch)}`;
      }

      if (downloadUrl != null) anchorDownload(downloadUrl, fileName);

      modsStore.add({
        internalName: meta?.name ?? repoName,
        displayName: meta?.displayName ?? meta?.name ?? repoName,
        author: meta?.author ?? null,
        version: meta?.version ?? null,
        description: meta?.description ?? null,
        repo,
        java: isJava,
        enabled: true,
        fileName,
      });
      modsDialogRefresh();
    } catch (e) {
      showModError(e);
    } finally {
      finish();
    }
  })();
}

// ---------------------------------------------------------------------------
// ModsDialog
// ---------------------------------------------------------------------------

/** Refresh hook — set by ModsDialogImpl.setup so imports rebuild the list. */
let modsDialogRefresh: () => void = () => { /* assigned in setup() */ };

class ModsDialogImpl extends BaseDialog {
  constructor() {
    super(bundleGet('mods', 'Mods'), Styles.defaultDialog ?? undefined);

    // Java ctor: addCloseButton(); guide; openfolder (desktop); shown(setup)
    this.addCloseButton();
    this.buttons.button(bundleGet('mods.guide'), Icon.link, () => openURI(MOD_GUIDE_URL)).size(210, 64);

    if (!isMobile()) {
      // no explicit size — inherits the addCloseButton defaults (210x64)
      this.buttons.button(bundleGet('mods.openfolder'), Icon.link, () => this.openFolder());
    }

    this.shown(() => this.setup());
    this.resized(() => this.setup());

    // Java: hidden(() -> mods.reload()) — web stubs never affect the game.
  }

  /** Java: Core.app.openFolder(modDirectory) — web directory picker or the
   *  browser-storage mod list (the web port's "mod folder"). */
  private openFolder(): void {
    const picker = (window as unknown as {
      showDirectoryPicker?: () => Promise<DirectoryHandleLike>;
    }).showDirectoryPicker;
    if (typeof picker !== 'function') {
      this.showStorageFolder();
      return;
    }
    void picker.call(window).then((dir) => {
      this.showDirectoryListing(dir);
    }).catch(() => {
      // user dismissed the picker — nothing to do
    });
  }

  /** Lists .zip/.jar mods inside a picked directory; clicking imports one. */
  private showDirectoryListing(dir: DirectoryHandleLike): void {
    const dialog = new BaseDialog(bundleGet('mods.openfolder', 'Open Folder'), Styles.defaultDialog ?? undefined);
    dialog.addCloseButton();

    const paneTable = new Table();
    paneTable.top().margin(10);
    dialog.cont.pane(paneTable).scrollX(false);

    const loadingCell = paneTable.add(bundleGet('loading'));
    void loadingCell;

    void (async () => {
      const files: { name: string; getFile(): Promise<File> }[] = [];
      try {
        for await (const [name, handle] of dir.entries()) {
          if (/\.(zip|jar)$/i.test(name)) files.push({ name, getFile: () => handle.getFile() });
        }
      } catch {
        // unreadable directory → empty list
      }
      files.sort((a, b) => a.name.localeCompare(b.name));

      paneTable.clearChildren();
      if (files.length === 0) {
        paneTable.table(Styles.black6, (t) => t.add(bundleGet('mods.none'))).height(80).growX();
        return;
      }
      for (const file of files) {
        textIconButton(paneTable, file.name, Icon.fileArchive, Styles.flatt as TextButtonStyle, () => {
          void file.getFile().then((f) => this.importModFile(f));
        }).height(56).fillX().pad(4).row();
      }
    })();
    dialog.show();
  }

  /** Fallback "folder" view: the loaded browser-storage mod stubs. */
  private showStorageFolder(): void {
    modsStore.ensureLoaded();
    const dialog = new BaseDialog(bundleGet('mods.openfolder', 'Open Folder'), Styles.defaultDialog ?? undefined);
    dialog.addCloseButton();
    dialog.cont.pane((p) => {
      p.top().margin(10);
      if (modsStore.list.length === 0) {
        p.table(Styles.black6, (t) => t.add(bundleGet('mods.none'))).height(80).growX();
        return;
      }
      for (const mod of [...modsStore.list]) {
        p.table(Styles.button, (t) => {
          t.left().margin(8);
          t.image(Icon.fileArchive).size(32).padRight(8);
          t.add(`[accent]${mod.displayName}[]`).left().growX().row();
          t.add(`[lightgray]${mod.fileName ?? mod.internalName}[]`).left().growX();
        }).fillX().height(70).pad(4).row();
      }
    }).scrollX(false);
    dialog.show();
  }

  /** Java: browser.show() — ModBrowserDialog with the real listing. */
  showBrowser(): void {
    if (browserInstance == null) browserInstance = new ModBrowserDialogImpl();
    browserInstance.show();
  }

  /** ModsDialog.setup() — empty-folder or installed-mods layout, 1:1. */
  setup(): void {
    modsStore.ensureLoaded();
    modsDialogRefresh = () => this.setup();

    const g = Core.graphics;
    const screenW = g != null ? g.width : 800;

    this.cont.clearChildren();

    // cont.defaults().width(min(gw/1.05, 556)).pad(4)
    const contWidth = Math.min(screenW / 1.05, 556);
    this.cont.defaults().width(contWidth).pad(4);

    // "@mod.reloadrequired" — visible only when a reload is required (never here)
    const reload = this.cont.add(bundleGet('mod.reloadrequired')).center();
    (reload.get() as Label).setAlignment(Align.center);
    reload.visible(false);
    this.cont.row();

    // import + browser buttons (flatBordert, 12f margin, growX/60f/uniformX)
    const w = Math.min(screenW / 1.05 - 28, 520);
    this.cont.table((buttons) => {
      buttons.left();
      buttons.defaults().growX().height(60).uniformX();

      const style = Styles.flatBordert as TextButtonStyle;
      const margin = 12;

      textIconButton(buttons, bundleGet('mod.import'), Icon.add, style, () => this.showImport()).margin(margin);
      textIconButton(buttons, bundleGet('mods.browser'), Icon.menu, style, () => this.showBrowser()).margin(margin);
    }).width(w);

    this.cont.row();

    if (modsStore.list.length > 0) {
      let paneTable: Table | null = null;

      const rebuild = (query: string): void => {
        const pane = paneTable;
        if (pane == null) return;
        pane.clearChildren();
        for (const mod of [...modsStore.list]) {
          if (!matches(query, mod.displayName) && !matches(query, mod.internalName)) continue;

          pane.button((t: Table) => {
            t.top().left();
            t.margin(12);
            t.defaults().left().top();

            t.table((title1) => {
              title1.left();

              // icon placeholder (Java: BorderImage of the mod icon)
              title1.image(new ColorDrawable(Pal.darkerGray)).size(102).padTop(-8).padLeft(-8).padRight(8);

              title1.table((text) => {
                const shortDesc = mod.description != null && mod.description.length > 0
                  ? mod.description.split('\n')[0].slice(0, 80)
                  : '';
                const label = text.add(
                  `[accent]${mod.displayName}[]\n`
                  + (shortDesc.length > 0 ? `[lightgray]${shortDesc}[]\n` : '')
                  + (mod.enabled ? '' : `${bundleGet('mod.disabled')}[]`),
                );
                label.wrap().top().width(300).growX().left();
              }).top().growX();

              title1.add().growX();
            }).growX().growY().left();

            t.table((right) => {
              right.right();
              right.button(mod.enabled ? Icon.downOpen : Icon.upOpen, Styles.clearNonei, 32, () => {
                modsStore.setEnabled(mod, !mod.enabled);
                this.setup();
              }).size(50);

              right.button(Icon.trash, Styles.clearNonei, 32, () => {
                showConfirm(bundleGet('confirm'), bundleGet('mod.remove.confirm'), () => {
                  modsStore.remove(mod);
                  this.setup();
                });
              }).size(50);
            }).growX().right().padRight(-8).padTop(-8);
          }, Styles.grayt, () => this.showMod(mod)).size(w, 110).growX().pad(4).padTop(8).row();
        }
      };

      if (!isMobile()) {
        this.cont.table((search) => {
          search.image(Icon.zoom).padRight(8);
          search.field('', rebuild).growX();
        }).fillX().padBottom(4);
      }

      this.cont.row();
      this.cont.pane((table1) => {
        paneTable = table1.margin(10).top();
        rebuild('');
      }).scrollX(false);

      this.cont.row();
    } else {
      // mods.list() is empty → the "@mods.none" black6 table
      this.cont.table(Styles.black6, (t) => {
        t.add(bundleGet('mods.none'));
      }).height(80);
    }

    this.cont.row();
  }

  /** ModsDialog.showMod (L378-456, view-content omitted for stubs). */
  private showMod(mod: ModStub): void {
    const dialog = new BaseDialog(mod.displayName, Styles.defaultDialog ?? undefined);

    dialog.addCloseButton();

    if (mod.repo != null) {
      dialog.buttons.button(bundleGet('mods.github.open'), Icon.link, () => openURI(`https://github.com/${mod.repo}`)).size(210, 64);
      dialog.buttons.button(bundleGet('mods.browser.reinstall'), Icon.download, () => {
        dialog.hide();
        githubImportMod(mod.repo!, false);
      }).size(210, 64);
    }

    dialog.cont.pane((desc) => {
      desc.center();
      desc.defaults().padTop(10).left();

      desc.add(bundleGet('editor.name')).padRight(10).color(Color.gray).padTop(0);
      desc.row();
      desc.add(mod.displayName).growX().wrap().padTop(2);
      desc.row();
      if (mod.author != null) {
        desc.add(bundleGet('editor.author')).padRight(10).color(Color.gray);
        desc.row();
        desc.add(mod.author).growX().wrap().padTop(2);
        desc.row();
      }
      if (mod.version != null) {
        desc.add(bundleGet('mod.version')).padRight(10).color(Color.gray).top();
        desc.row();
        desc.add(mod.version).growX().wrap().padTop(2);
        desc.row();
      }
      if (mod.description != null) {
        desc.add(bundleGet('editor.description')).padRight(10).color(Color.gray).top();
        desc.row();
        desc.add(mod.description).growX().wrap().padTop(2);
        desc.row();
      }
    }).width(400);

    dialog.show();
  }

  /** ModsDialog import sub-dialog ("@mod.import") — 1:1 chrome, real actions. */
  showImport(): void {
    const dialog = new BaseDialog(bundleGet('mod.import'), Styles.defaultDialog ?? undefined);

    const bstyle = Styles.flatt as TextButtonStyle;

    // Java wraps the Tex.button table in cont.pane(p -> { p.margin(10f); ... })
    dialog.cont.pane((p) => {
      p.margin(10);
      p.table(Styles.button, (t) => {
        t.defaults().size(300, 70);
        t.margin(12);

        // "@mod.import.file" — Java opens FileChooser → mods.importMod
        textIconButton(t, bundleGet('mod.import.file'), Icon.file, bstyle, () => {
          dialog.hide();
          pickFiles('.zip,.jar', true, (files) => {
            let idx = 0;
            const next = (): void => {
              if (idx >= files.length) {
                this.setup();
                return;
              }
              const file = files[idx++];
              void this.importModFile(file).then(next);
            };
            next();
          });
        }).margin(12);

        t.row();

        // "@mod.import.github" — Java shows a text input → githubImportMod
        textIconButton(t, bundleGet('mod.import.github'), Icon.github, bstyle, () => {
          dialog.hide();
          showTextInput(bundleGet('mod.import.github'), '', Core.settings?.getString('lastmod', '') ?? '', (text) => {
            // clean up the text in case somebody inputs a URL or adds spaces
            let repo = text.trim().replaceAll(' ', '');
            if (repo.startsWith('https://github.com/')) repo = repo.substring('https://github.com/'.length);
            if (repo.length === 0) return;
            Core.settings?.putString('lastmod', repo);
            githubImportMod(repo, false);
          });
        }).margin(12);
      });
    });

    dialog.addCloseButton();
    dialog.show();
  }

  /** mods.importMod(file) — reads the zip metadata and lists the mod. */
  private importModFile(file: File): Promise<void> {
    const ext = file.name.toLowerCase().endsWith('.jar') ? 'jar' : 'zip';
    return readModMeta(file).then((meta) => {
      const internalName = meta?.name ?? file.name.replace(/\.(zip|jar)$/i, '');
      modsStore.add({
        internalName,
        displayName: meta?.displayName ?? meta?.name ?? internalName,
        author: meta?.author ?? null,
        version: meta?.version ?? null,
        description: meta?.description ?? null,
        repo: null,
        java: ext === 'jar',
        enabled: true,
        fileName: file.name,
      });
      this.setup();
    });
  }
}

/** Minimal typing for window.showDirectoryPicker results (TS lib fallback). */
interface DirectoryHandleLike {
  entries(): AsyncIterableIterator<[string, { getFile(): Promise<File> }]>;
}

let modsInstance: ModsDialogImpl | null = null;

/** The ModsDialog factory (ui.mods — ModsDialog.java). */
export function modsDialog(): BaseDialog {
  if (modsInstance == null) modsInstance = new ModsDialogImpl();
  return modsInstance;
}
