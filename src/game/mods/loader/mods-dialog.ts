/**
 * mods-dialog.ts — the ModsDialog (real mod loading).
 *
 * Java reference: mindustry.ui.dialogs.ModsDialog (v159.7)
 * - ctor L52-66: addCloseButton, "@mods.guide" (210x64, link icon), desktop
 *   "@mods.openfolder"; shown/resized → setup().
 * - setup() L107-117: cont.defaults().width(min(screenW/1.05, 556)).pad(4);
 *   "@mod.reloadrequired" center (visible when mods.requiresReload()), then
 *   a flatBordert import row; then the installed-mods list (search + rows)
 *   or the black6 "@mods.none" table (L332).
 * - Rows L196-266: Styles.grayt button (click → showMod) → title1 table
 *   [BorderImage icon (h-8, Pal.accent border) | text table
 *   "[accent]displayName\n[lightgray]shortDesc\n(mod.disabled)"] + right
 *   table [downOpen/upOpen enable toggle 50f | trash delete 50f + confirm].
 * - Import L459-495: sub-dialog with "@mod.import.file" (FileChooser
 *   "zip","jar") / "@mod.import.github". Web port: file import reads the
 *   zip into IndexedDB and registers its content after a reload; the
 *   GitHub downloader is out of P0 scope (browser cannot fetch codeload
 *   zips — CORS; see the W8-I1a stub's notes).
 * - File picker (W22-M2): the import button opens the system chooser via
 *   arc/scene/file-picker.ts — a DOM pointerup gesture hook + session
 *   hand-off — because a plain input.click() from the clicked() callback
 *   (rAF-drained queue) is outside the browser user-activation window and
 *   mobile never shows the picker. Same fix shape as the W17-A9 R9-20
 *   soft-keyboard gesture hook.
 * - showMod L378-456: name/author/version/description table.
 * - hidden(): Java `mods.reload()` restarts content — the web equivalent is
 *   a page reload, offered as a confirm dialog when a reload is required
 *   (import/enable/disable/remove all take effect next boot).
 *
 * This replaces the W8-I1a stub dialog (ui/dialogs-mods.ts) as UI.mods —
 * the menu's existing Mods button opens it unchanged.
 */

import { Core } from '@/game/core';
import { Table } from '@/game/arc/scene/table';
import type { Cell } from '@/game/arc/scene/table';
import { BaseDialog, Dialog } from '@/game/arc/scene/dialog';
import { Label, TextButton, Image } from '@/game/arc/scene/widgets';
import type { TextButtonStyle } from '@/game/arc/scene/widgets';
import { ColorDrawable, TextureRegionDrawable } from '@/game/arc/scene/drawable';
import type { Drawable } from '@/game/arc/scene/drawable';
import { AtlasRegion } from '@/game/arc/graphics/region';
import { Color } from '@/game/arc/graphics/color';
import { Align } from '@/game/arc/graphics/font';
import { Draw } from '@/game/arc/graphics/batch';
import { Texture } from '@/game/arc/graphics/texture';
import { Vars } from '@/game/mindustry/core/vars';
import { Styles, Pal } from '@/game/mindustry/ui/styles';
import { Icon } from '@/game/mindustry/ui/icons';
import { readZip } from './zip-reader';
import { shortDescription, stripColors, type ModManifest } from './manifest';
import {
  importZipBytes, listMods, removeMod, setModEnabled, getLoadStates,
  manifestFromStored, type StoredMod,
} from './mod-store';
import {
  markFilePickerTarget, openFilePickerFor, type FilePickerRequest,
} from '@/game/arc/scene/file-picker';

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

/** Java Vars.mobile — runtime read (ModsDialog.java L287/L383-390). */
function isMobile(): boolean { return Vars.mobile; }

/** Java Vars.modGuideURL. */
const MOD_GUIDE_URL = 'https://mindustrygame.github.io/wiki/modding/1-modding/';

/**
 * Java FileChooser.open("zip", "jar") — ModsDialog.java L157: the ONLY
 * extensions the vanilla chooser filters for (v146 has no ".mindustry"
 * extension anywhere in mod code). allowMultiple comes from submitMulti
 * (FileChooser.java L92).
 */
const MOD_IMPORT_REQUEST: FilePickerRequest = { accept: '.zip,.jar', multiple: true };

/** Local UI.showInfo — centered text + OK. */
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

/** arc Table.button(text, image, style, clicked) — typed-overload helper. */
function textIconButton(
  table: Table, text: string, image: Drawable, style: TextButtonStyle, clicked: () => void,
): Cell<TextButton> {
  return (table as unknown as {
    button(t: string, i: Drawable, s: TextButtonStyle, c: () => void): Cell<TextButton>;
  }).button(text, image, style, clicked);
}

/** Core.app.openURI. */
function openURI(url: string): void {
  let opened = false;
  try {
    opened = typeof window !== 'undefined' && window.open(url, '_blank', 'noopener') != null;
  } catch {
    opened = false;
  }
  if (!opened) showInfo(bundleGet('linkfail'));
}

/** Java Strings.matches — case-insensitive substring (ModsDialog L188). */
function matches(query: string, text: string | null | undefined): boolean {
  if (query == null || query.length === 0) return true;
  return (text ?? '').toLowerCase().includes(query.toLowerCase());
}

// ---------------------------------------------------------------------------
// mod icons (Java Mods.loadIcon L365-379: icon.png / preview.png)
// ---------------------------------------------------------------------------

const iconCache = new Map<string, TextureRegionDrawable | null>();

async function modIcon(mod: StoredMod): Promise<TextureRegionDrawable | null> {
  if (iconCache.has(mod.internalName)) return iconCache.get(mod.internalName) ?? null;
  let drawable: TextureRegionDrawable | null = null;
  try {
    const archive = readZip(new Uint8Array(mod.zip));
    const entry = archive.getRooted('icon.png') ?? archive.getRooted('preview.png');
    const gl = Draw.batch?.gl ?? null;
    if (entry != null && gl != null && typeof createImageBitmap !== 'undefined') {
      const blob = new Blob([entry.data.slice().buffer as ArrayBuffer], { type: 'image/png' });
      const bitmap = await createImageBitmap(blob);
      const texture = Texture.fromImage(gl.raw, bitmap, { minFilter: 'linear', magFilter: 'linear' });
      bitmap.close();
      const region = new AtlasRegion();
      region.name = `mod-${mod.internalName}-icon`;
      region.texture = texture;
      region.packedWidth = texture.width;
      region.packedHeight = texture.height;
      region.originalWidth = texture.width;
      region.originalHeight = texture.height;
      region.width = texture.width;
      region.height = texture.height;
      drawable = new TextureRegionDrawable(region);
    }
  } catch {
    drawable = null; // Java: log + no icon
  }
  iconCache.set(mod.internalName, drawable);
  return drawable;
}

// ---------------------------------------------------------------------------
// ModsDialog
// ---------------------------------------------------------------------------

/** Row model: stored mod + its boot-time load state. */
interface ModRow {
  stored: StoredMod;
  manifest: ModManifest;
  loadError: string | null;
  contentCounts: string | null;
  /** non-fatal load notes (Java-mod shim downgrade message etc.). */
  notes: string[];
}

class ModsDialogImpl extends BaseDialog {
  /** Java mods.requiresReload() — any change needs the next boot. */
  private reloadRequired = false;
  /** the installed-mod row models (store + boot load states). */
  private modRows: ModRow[] = [];

  constructor() {
    super(bundleGet('mods', 'Mods'), Styles.defaultDialog ?? undefined);

    // Java ctor: addCloseButton; guide link; desktop openfolder.
    this.addCloseButton();
    this.buttons.button(bundleGet('mods.guide'), Icon.link, () => openURI(MOD_GUIDE_URL)).size(210, 64);

    // Java hidden(): mods.reload() — web equivalent: offer a page reload.
    this.hidden(() => {
      if (!this.reloadRequired) return;
      this.reloadRequired = false;
      // Java hidden(): mods.reload() restarts content in-place; the web port
      // needs a page reload to re-register content.
      showConfirm(bundleGet('mod.reloadrequired'), `${bundleGet('mod.reloadrequired')}\nReload now?`, () => {
        if (typeof window !== 'undefined') window.location.reload();
      });
    });

    this.shown(() => this.setup());
    this.resized(() => this.setup());
  }

  /** Loads rows (store + boot load states). */
  private async refreshRows(): Promise<void> {
    const stored = await listMods();
    const states = getLoadStates();
    this.modRows = stored.map((mod) => {
      const state = states.get(mod.internalName);
      const manifest = manifestFromStored(mod);
      let loadError: string | null = state?.error ?? null;
      if (loadError == null && state != null && !state.loaded && mod.enabled) {
        loadError = bundleGet('mod.disabled');
      }
      const notes = state?.notes ?? [];
      const counts = state?.content != null
        ? `${state.content.items}i ${state.content.liquids}l ${state.content.blocks}b ${state.content.bullets}bl`
          + (state.content.sounds.length > 0 ? ` ${state.content.sounds.length}snd` : '')
        : null;
      return { stored: mod, manifest, loadError, contentCounts: counts, notes };
    });
  }

  /** ModsDialog.setup() — 1:1 layout. */
  setup(): void {
    void this.refreshRows().then(() => this.rebuild());
    this.rebuild();
  }

  private rebuild(): void {
    const g = Core.graphics;
    const screenW = g != null ? g.width : 800;

    this.cont.clearChildren();

    // cont.defaults().width(min(screenW/1.05, 556)).pad(4) (Java L112)
    const contWidth = Math.min(screenW / 1.05, 556);
    this.cont.defaults().width(contWidth).pad(4);

    // "@mod.reloadrequired" — visible when a change awaits the next boot
    const reload = this.cont.add(bundleGet('mod.reloadrequired')).center();
    (reload.get() as Label).setAlignment(Align.center);
    reload.visible(() => this.reloadRequired);
    this.cont.row();

    // import button (flatBordert, 12f margin, growX/60f/uniformX)
    const w = Math.min(screenW / 1.05 - 28, 520);
    this.cont.table((buttons) => {
      buttons.left();
      buttons.defaults().growX().height(60).uniformX();
      const style = Styles.flatBordert as TextButtonStyle;
      const margin = 12;
      textIconButton(buttons, bundleGet('mod.import'), Icon.add, style, () => this.showImport()).margin(margin);
    }).width(w);
    this.cont.row();

    if (this.modRows.length > 0) {
      let paneTable: Table | null = null;

      const rebuildList = (query: string): void => {
        const pane = paneTable;
        if (pane == null) return;
        pane.clearChildren();
        for (const row of this.modRows) {
          if (!matches(query, row.stored.displayName) && !matches(query, row.stored.internalName)) continue;

          // Java ModsDialog L196-266: the installed-mod row.
          pane.button((t: Table) => {
            t.top().left();
            t.margin(12);
            t.defaults().left().top();

            t.table((title1) => {
              title1.left();

              // icon (async fill; gray placeholder until loaded)
              const iconImage = new Image(new ColorDrawable(Pal.darkerGray));
              title1.add(iconImage).size(102).padTop(-8).padLeft(-8).padRight(8);
              void modIcon(row.stored).then((drawable) => {
                if (drawable != null) iconImage.setDrawable(drawable);
              });

              title1.table((text) => {
                const desc = shortDescription(row.manifest);
                const shortDesc = desc.length > 0 ? desc : (row.contentCounts ?? '');
                const stateText = row.loadError != null && row.stored.enabled
                  ? `\n[scarlet]${row.loadError}[]`
                  : '';
                // W22-J2: shim-loaded Java mods carry non-fatal notes (shown
                // orange, not scarlet — resources loaded fine).
                const notesText = row.notes.length > 0 && row.stored.enabled
                  ? row.notes.map((n) => `\n[orange]${n}[]`).join('')
                  : '';
                const label = text.add(
                  `[accent]${stripColors(row.stored.displayName)}[]\n`
                  + (shortDesc.length > 0 ? `[lightgray]${shortDesc}[]\n` : '')
                  + `[gray]v${row.stored.version}[] `
                  // W22-J1: .jar mods badge (detected at import: mod.json
                  // java/main flags or .class/.dex payload — Java mods show
                  // the class icon in the vanilla browser).
                  + (row.stored.java ? '[orange](Java)[] ' : '')
                  + (row.stored.enabled ? '' : `${bundleGet('mod.disabled')}[]`)
                  + stateText
                  + notesText,
                );
                label.wrap().top().width(300).growX().left();
              }).top().growX();

              title1.add().growX();
            }).growX().growY().left();

            t.table((right) => {
              right.right();
              right.button(row.stored.enabled ? Icon.downOpen : Icon.upOpen, Styles.clearNonei, 32, () => {
                this.reloadRequired = true;
                void setModEnabled(row.stored.internalName, !row.stored.enabled).then(() => this.setup());
              }).size(50);

              right.button(Icon.trash, Styles.clearNonei, 32, () => {
                showConfirm(bundleGet('confirm'), bundleFormat('mod.remove.confirm', [row.stored.displayName]), () => {
                  this.reloadRequired = true;
                  void removeMod(row.stored.internalName).then(() => this.setup());
                });
              }).size(50);
            }).growX().right().padRight(-8).padTop(-8);
          }, Styles.grayt, () => this.showMod(row)).size(w, 110).growX().pad(4).padTop(8).row();
        }
      };

      if (!isMobile()) {
        this.cont.table((search) => {
          search.image(Icon.zoom).padRight(8);
          search.field('', rebuildList).growX();
        }).fillX().padBottom(4);
      }

      this.cont.row();
      this.cont.pane((table1) => {
        paneTable = table1.margin(10).top();
        rebuildList('');
      }).scrollX(false);

      this.cont.row();
    } else {
      // mods.list() empty → "@mods.none" (Java L332)
      this.cont.table(Styles.black6, (t) => {
        t.add(bundleGet('mods.none'));
      }).height(80);
    }

    this.cont.row();
  }

  /** ModsDialog.showMod (L378-456). */
  private showMod(row: ModRow): void {
    const mod = row.stored;
    const dialog = new BaseDialog(mod.displayName, Styles.defaultDialog ?? undefined);
    dialog.addCloseButton();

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
      desc.add(bundleGet('mod.version')).padRight(10).color(Color.gray).top();
      desc.row();
      desc.add(`${mod.version} (${bundleGet('mod.filename')}: ${mod.fileName})`).growX().wrap().padTop(2);
      desc.row();
      // W22-J1: Java-mod badge line (resources load, class code never runs).
      if (mod.java) {
        desc.add('[orange]Java mod (experimental) — resources loaded, class code not executed[]').growX().wrap().padTop(2);
        desc.row();
      }
      // W22-J1: minGameVersion, when the mod declares one (Java shows it in
      // the version line of the browser detail view).
      if (mod.minGameVersion != null && mod.minGameVersion !== '0') {
        desc.add(bundleGet('mod.mingameversion', 'min game version')).padRight(10).color(Color.gray).top();
        desc.row();
        desc.add(mod.minGameVersion).growX().wrap().padTop(2);
        desc.row();
      }
      if (mod.description != null) {
        desc.add(bundleGet('editor.description')).padRight(10).color(Color.gray).top();
        desc.row();
        desc.add(mod.description).growX().wrap().padTop(2);
        desc.row();
      }
      if (row.contentCounts != null) {
        desc.add(bundleGet('mods.loaded', 'Loaded content')).padRight(10).color(Color.gray).top();
        desc.row();
        desc.add(row.contentCounts).growX().wrap().padTop(2);
        desc.row();
      }
      // W22-J2: java-shim downgrade notes (orange, non-fatal).
      if (row.notes.length > 0) {
        for (const note of row.notes) {
          desc.add(`[orange]${note}[]`).growX().wrap().padTop(2);
          desc.row();
        }
      }
      if (row.loadError != null) {
        desc.add(`[scarlet]${row.loadError}[]`).growX().wrap().padTop(10);
        desc.row();
      }
    }).width(400);

    dialog.show();
  }

  /**
   * The "@mod.import.file" continuation — Java ModsDialog.java L158-168:
   * for each picked file → mods.importMod (web: importZipBytes, the single
   * zip-reader/mod-store import entry), errors shown per file, then setup().
   */
  private importFiles(files: File[]): void {
    let index = 0;
    const next = (): void => {
      if (index >= files.length) {
        this.reloadRequired = true;
        this.setup();
        return;
      }
      const file = files[index++]!;
      void file.arrayBuffer().then((buffer) => importZipBytes(new Uint8Array(buffer), file.name)).then(
        (outcome) => {
          console.log(`[mods] imported ${outcome.manifest.displayName} ${outcome.manifest.version}`
            + (outcome.replaced ? ' (replaced existing)' : ''));
          next();
        },
        (e: unknown) => {
          showInfo(bundleFormat('connectfail', [e instanceof Error ? e.message : String(e)]));
          next();
        },
      );
    };
    next();
  }

  /** The import sub-dialog ("@mod.import"): file import (P0). */
  showImport(): void {
    const dialog = new BaseDialog(bundleGet('mod.import'), Styles.defaultDialog ?? undefined);
    const bstyle = Styles.flatt as TextButtonStyle;

    dialog.cont.pane((p) => {
      p.margin(10);
      p.table(Styles.button, (t) => {
        t.defaults().size(300, 70);
        t.margin(12);

        // "@mod.import.file" — FileChooser.open("zip","jar") → mods.importMod
        // (ModsDialog.java L154-168). The picker itself is opened by the
        // file-picker gesture hook (markFilePickerTarget below) inside the DOM
        // user-activation window; this clicked() callback only consumes the
        // session — on mobile the input.click() from here would be ignored.
        const fileCell = textIconButton(t, bundleGet('mod.import.file'), Icon.file, bstyle, () => {
          dialog.hide();
          openFilePickerFor(MOD_IMPORT_REQUEST, (files) => this.importFiles(files));
        }).margin(12);
        markFilePickerTarget(fileCell.get(), MOD_IMPORT_REQUEST);
      });
    });

    dialog.addCloseButton();
    dialog.show();
  }
}

let modsInstance: ModsDialogImpl | null = null;

/** The ModsDialog factory (ui.mods — replaces the W8-I1a stub). */
export function modsDialog(): BaseDialog {
  if (modsInstance == null) modsInstance = new ModsDialogImpl();
  return modsInstance;
}
