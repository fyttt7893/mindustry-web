/**
 * dialogs-schematics.ts — SchematicsDialog port (v159.7).
 *
 * Java reference: mindustry/core/src/mindustry/ui/dialogs/SchematicsDialog.java
 *   - "@schematics" dialog, setup() layout: search field row (zoom icon +
 *     TextField with "@schematic.search" message), tags row ("@schematic.tags"
 *     + noBarPane of toggle buttons + pencilSmall edit button, 42f tall), and
 *     the schematic grid pane — empty → "@none" ("@none.found" with an active
 *     filter). Cards (L149-206): 50f icon-button row (info/upload/pencil/trash)
 *     above a 200f stack of SchematicImage + name overlay (black3,
 *     outlineLabel, ellipsis), flati style with up=Tex.pane.
 *   - buttons: "@back" + "@schematic.import" (download icon).
 *   - showImport(): "@editor.import" — Tex.button table with "@load.clipboard"
 *     / "@import.file" flatt buttons (280x60, 12f left margin).
 *   - showExport(): "@editor.export" — "@copy.clipboard" / "@export.file".
 *   - showEdit(): fill-parent dialog, tags + name + description fields.
 *   - SchematicInfoDialog: "[schematic] name" title, info line, tags,
 *     requirements, power balance, description; back/export/edit buttons.
 *   - show(): desktop focuses the search field.
 *
 * Web-port equivalents for the desktop-only features (W8-I1a):
 * - Schematics.read/readBase64 → full .msch parser here (zlib inflate via
 *   arc/util/inflate, Java-UTF tags, block-name dictionary with
 *   SaveFileReader.mapFallback, TypeIO-style tagged tile configs honoring the
 *   "contentMap" mapper). Schematics.write → zlib deflate (CompressionStream,
 *   stored-block fallback from arc/util/inflate).
 * - Clipboard import reads navigator.clipboard (async on web); when the read
 *   is blocked/empty a paste dialog with a text field is shown instead
 *   (Java reads Core.app.getClipboardText() synchronously).
 * - File import uses a hidden <input type=file accept=".msch" multiple>
 *   (Java FileChooser.open("msch").submitMulti).
 * - Export to file downloads a Blob URL .msch; export to clipboard writes
 *   base64 via navigator.clipboard (manual-copy fallback dialog).
 * - The schematic store persists to Core.settings ("schematics" base64 list +
 *   "schematic-tags"), the localStorage equivalent of schematicDirectory.
 * - Previews are drawn live by SchematicImage (block-*-full atlas regions +
 *   mirrored black shadow + tiled schematic-background.png), not baked into
 *   frame buffers (Java Schematics.getBuffer L200-291).
 * - The chat-key confirm (Binding.chat → Enter while the search field is
 *   focused) confirms the first search result via control.input.useSchematic
 *   (SchematicsDialog.java L123-130, ported with G17). In-game card clicks
 *   place the schematic in-world (useSchematic, ported in inputhandler.ts).
 */
import { Core } from '@/game/core';
import { Table } from '@/game/arc/scene/table';
import type { Cell } from '@/game/arc/scene/table';
import { Element } from '@/game/arc/scene/element';
import { BaseDialog, Dialog } from '@/game/arc/scene/dialog';
import { Button, ImageButtonStyle, Label, TextField, TextButton } from '@/game/arc/scene/widgets';
import type { TextButtonStyle } from '@/game/arc/scene/widgets';
import { TextureRegionDrawable } from '@/game/arc/scene/drawable';
import type { Drawable } from '@/game/arc/scene/drawable';
import { Color } from '@/game/arc/graphics/color';
import { Align } from '@/game/arc/graphics/font';
import { Draw, Fill } from '@/game/arc/graphics/batch';
import type { SpriteBatch } from '@/game/arc/graphics/batch';
import { Texture } from '@/game/arc/graphics/texture';
import { TextureRegion } from '@/game/arc/graphics/region';
import { Mathf, Scl, Vec2 } from '@/game/arc/util/math';
import { Time } from '@/game/arc/util/time';
import { ByteBuf, base64Decode, base64Encode, readUTFBytes, writeUTFBytes } from '@/game/arc/util/io';
import { inflateSync, deflateStoredSync } from '@/game/arc/util/inflate';
import { deflate } from '@/game/arc/util/deflate';
import { KeyCode } from '@/game/arc/input/input';
import { content, ContentType, Content, MappableContent } from '@/game/mindustry/core/content';
import { Team } from '@/game/mindustry/core/teams';
import { world } from '@/game/mindustry/world/world';
import { State, state } from '@/game/mindustry/core/state';
import { mapFallback, wrapBytes } from '@/game/mindustry/io/saveio';
import type { Item } from '@/game/mindustry/type/types';
import type { Block } from '@/game/mindustry/world/block';
import { Point2 } from '@/game/mindustry/world/tile';
import {
  CoreBlockDef,
  ItemBridgeBlock, ItemSourceBlock, LightBlockDef, LiquidSourceBlock, MassDriverBlock,
  PowerGeneratorBlock, SorterBlock, UnloaderBlock,
} from '@/game/mindustry/content/blocks-def';
import { Styles, Pal } from './styles';
import { Icon, Iconc } from './icons';
// W27-C3: contentIcon — the autoSelectSchematic toggle's block icon (no
// cycle: dialogs-info imports no dialogs-schematics).
import { contentIcon } from './dialogs-info';
// W27-C3 (mdtx settings wiring): maxSchematicSize / autoSelectSchematic.
// mdtx-bundle is side-effect-free string data (same vanilla→mods import
// precedent as ui/title-manager.ts); mdtx/settings.ts only reads
// mindustry/core/vars appSettings — no cycle into this module's graph.
import { mdtxEnabled } from '@/game/mindustry/core/vars';
import { autoSelectSchematicPref, maxSchematicSizePref } from '@/game/mods/mdtx/settings';
import { mdt } from '@/game/mods/mdtx/mdtx-bundle';
// G17: in-game card click → control.input.useSchematic (SchematicsDialog.java
// L189-198). Runtime-only usage (click/update callbacks) — the import cycle
// inputhandler → ui/ui → dialogs-schematics → inputhandler is resolved
// lazily by the bundler, same pattern as defense.ts ↔ inputhandler.ts.
import { control } from '@/game/mindustry/input/inputhandler';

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

/** Local UI.showInfo — centered text + OK. */
function showInfo(info: string): void {
  const dialog = new Dialog('');
  const cell = dialog.cont.margin(15).add(info).width(400).wrap();
  (cell.get() as Label).setAlignment(Align.center, Align.center);
  dialog.cont.button(bundleGet('ok'), () => dialog.hide()).size(110, 50).pad(4);
  dialog.closeOnBack();
  dialog.show();
}

/** Local UI.showException — error text + OK (Java ShowExceptionDialog, trimmed). */
function showException(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  showInfo(`[scarlet]${message}[]`);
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

/**
 * Local UI.showTextInput (desktop branch, UI.java L328-350): title dialog,
 * description text, 330x50 field, Cancel/OK (120x54).
 */
function showTextInput(titleText: string, text: string, def: string, confirmed: (text: string) => void): void {
  const dialog = new Dialog(titleText);
  dialog.cont.margin(30).add(text).padRight(6);
  const field = new TextField(def);
  dialog.cont.add(field).size(330, 50).padTop(8);
  dialog.cont.row();
  dialog.cont.button(bundleGet('cancel'), () => dialog.hide()).size(120, 54).pad(4);
  dialog.cont.button(bundleGet('ok'), () => {
    dialog.hide();
    confirmed(field.getText());
  }).size(120, 54).pad(4);
  dialog.closeOnBack();
  dialog.show();
  Core.scene?.setKeyboardFocus(field);
}

/** Local UI.showInfoFade — fading label at the top of the screen. */
function showInfoFade(info: string, duration = 7): void {
  const table = new Table();
  table.touchable = 'disabled';
  table.setFillParent(true);
  let life = duration;
  table.update(() => {
    life -= Time.delta / 60;
    table.color.a = Math.max(0, Math.min(1, life / (duration * 0.15)));
    if (life <= 0) table.remove();
  });
  const label = new Label(info, Styles.outlineLabel ?? undefined);
  table.top().add(label).padTop(10);
  Core.scene?.add(table);
}

/** arc Table.button(text, image, style, clicked) — typed-overload helper. */
function textIconButton(
  table: Table, text: string, image: Drawable, style: TextButtonStyle, clicked: () => void,
): Cell<TextButton> {
  return (table as unknown as {
    button(t: string, i: Drawable, s: TextButtonStyle, c: () => void): Cell<TextButton>;
  }).button(text, image, style, clicked);
}

// ---------------------------------------------------------------------------
// web platform helpers (W8-I1a)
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

/** Downloads bytes as a file (FileChooser.export / Fi.write equivalent). */
function downloadBytes(filename: string, bytes: Uint8Array, mime: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Java Strings.sanitizeFilename — [^a-zA-Z0-9._-] → '_'. */
function sanitizeFilename(name: string): string {
  return name.replaceAll(/[^a-zA-Z0-9._-]/g, '_');
}

/** Java Strings.autoFixed(v, 2). */
function autoFixed(v: number): string {
  return (Math.round(v * 100) / 100).toString();
}

// ---------------------------------------------------------------------------
// schematic format I/O (Schematics.java read/write, L570-696)
// ---------------------------------------------------------------------------

/** Java Schematics.header / version / limitSchematicSize / padding. */
const SCHEMATIC_HEADER = 'msch';
const SCHEMATIC_VERSION = 1;
const SCHEMATIC_LIMIT = 128;
const SCHEMATIC_PADDING = 2;

/** Java Vars.schematicBaseStart (base64 of the "msch" header + version). */
const SCHEMATIC_BASE_START = 'bXNjaA';

/** Java Vars.schematicExtension. */
const SCHEMATIC_EXTENSION = 'msch';

/** ContentType.all (mindustry.ctype.ContentType order). */
const ContentTypeAll: ContentType[] = [
  ContentType.item, ContentType.block, ContentType.mech_UNUSED, ContentType.bullet,
  ContentType.liquid, ContentType.status, ContentType.unit, ContentType.weather,
  ContentType.effect_UNUSED, ContentType.sector, ContentType.loadout_UNUSED,
  ContentType.typeid_UNUSED, ContentType.error, ContentType.planet,
  ContentType.ammo_UNUSED, ContentType.team, ContentType.unitCommand, ContentType.unitStance,
];

/**
 * TypeIO.writeObject/readObject tile configs as tagged objects — exact
 * round-trip of the Java type codes (mindustry.io.TypeIO L42-160). Content
 * entries keep the source ids and resolve through the schematic's
 * "contentMap" tag when present (Schematics.read L592-606).
 */
export type SchemConfig =
  | { k: 0 }
  | { k: 1; v: number }
  | { k: 2; v: bigint }
  | { k: 3; v: number }
  | { k: 4; v: string | null }
  | { k: 5; ct: number; id: number; ref: Content | null }
  | { k: 6; v: number[] }
  | { k: 7; x: number; y: number }
  | { k: 8; v: number[] }
  | { k: 9; ct: number; id: number; ref: Content | null }
  | { k: 10; v: boolean }
  | { k: 11; v: number }
  | { k: 12; pos: number }
  | { k: 13; ord: number }
  | { k: 14; v: Uint8Array }
  | { k: 15 }
  | { k: 16; v: boolean[] }
  | { k: 17; id: number }
  | { k: 18; v: number[] }
  | { k: 19; x: number; y: number }
  | { k: 20; id: number }
  | { k: 21; v: number[] }
  | { k: 22; v: SchemConfig[] }
  | { k: 23; id: number };

/** contentMap mapper: contentType ordinal → (saved id → live content). */
type ContentMapper = Map<number, Map<number, Content | null>>;

function buildContentMapper(json: string | undefined): ContentMapper {
  const out: ContentMapper = new Map();
  if (json == null) return out;
  try {
    const parsed = JSON.parse(json) as Record<string, Record<string, number>>;
    for (const ctKey of Object.keys(parsed)) {
      const ct = Number(ctKey);
      const inner = new Map<number, Content | null>();
      for (const name of Object.keys(parsed[ctKey])) {
        const c = content.getByName(ContentTypeAll[ct] ?? ContentType.error, name);
        inner.set(parsed[ctKey][name], c);
      }
      out.set(ct, inner);
    }
  } catch {
    // Java: "this should not fail" — tolerate a bad contentMap
  }
  return out;
}

/** TypeIO.readObject(read, false, mapper) — tagged variant. */
function readSchemConfig(buf: ByteBuf, mapper: ContentMapper): SchemConfig {
  const type = buf.readByte();
  switch (type) {
    case 0: return { k: 0 };
    case 1: return { k: 1, v: buf.readInt() };
    case 2: return { k: 2, v: buf.readLong() };
    case 3: return { k: 3, v: buf.readFloat() };
    case 4: return { k: 4, v: buf.readByte() !== 0 ? readUTFBytes(buf) : null };
    case 5: {
      const ct = buf.readByte();
      const id = buf.readShort();
      const ref = mapper.get(ct)?.get(id)
        ?? content.get(ContentTypeAll[ct] ?? ContentType.error, id) ?? null;
      return { k: 5, ct, id, ref };
    }
    case 6: {
      const len = buf.readShort();
      const v: number[] = [];
      for (let i = 0; i < len; i++) v.push(buf.readInt());
      return { k: 6, v };
    }
    case 7: return { k: 7, x: buf.readInt(), y: buf.readInt() };
    case 8: {
      const len = buf.readByte() & 0xff;
      const v: number[] = [];
      for (let i = 0; i < len; i++) v.push(buf.readInt());
      return { k: 8, v };
    }
    case 9: {
      const ct = buf.readByte();
      const id = buf.readShort();
      return { k: 9, ct, id, ref: content.get(ContentTypeAll[ct] ?? ContentType.error, id) ?? null };
    }
    case 10: return { k: 10, v: buf.readBool() };
    case 11: return { k: 11, v: buf.readDouble() };
    case 12: return { k: 12, pos: buf.readInt() };
    case 13: return { k: 13, ord: buf.readShort() };
    case 14: {
      const len = buf.readInt();
      if (len > 40_000) throw new Error(`Invalid array size: ${len}`);
      return { k: 14, v: buf.readBytes(len) };
    }
    case 15: {
      buf.readByte();
      return { k: 15 };
    }
    case 16: {
      const len = buf.readInt();
      const v: boolean[] = [];
      for (let i = 0; i < len; i++) v.push(buf.readBool());
      return { k: 16, v };
    }
    case 17: return { k: 17, id: buf.readInt() };
    case 18: {
      const len = buf.readShort();
      const v: number[] = [];
      for (let i = 0; i < len * 2; i++) v.push(buf.readFloat());
      return { k: 18, v };
    }
    case 19: return { k: 19, x: buf.readFloat(), y: buf.readFloat() };
    case 20: return { k: 20, id: buf.readByte() & 0xff };
    case 21: {
      const len = buf.readShort();
      const v: number[] = [];
      for (let i = 0; i < len; i++) v.push(buf.readInt());
      return { k: 21, v };
    }
    case 22: {
      const len = buf.readInt();
      const v: SchemConfig[] = [];
      for (let i = 0; i < len; i++) v.push(readSchemConfig(buf, mapper));
      return { k: 22, v };
    }
    case 23: return { k: 23, id: buf.readShort() & 0xffff };
    default: throw new Error(`Unknown object type: ${type}`);
  }
}

/** TypeIO.writeObject — tagged variant. */
function writeSchemConfig(buf: ByteBuf, c: SchemConfig): void {
  switch (c.k) {
    case 0: buf.writeByte(0); break;
    case 1: buf.writeByte(1); buf.writeInt(c.v); break;
    case 2: buf.writeByte(2); buf.writeLong(c.v); break;
    case 3: buf.writeByte(3); buf.writeFloat(c.v); break;
    case 4:
      buf.writeByte(4);
      if (c.v != null) {
        buf.writeByte(1);
        writeUTFBytes(buf, c.v);
      } else {
        buf.writeByte(0);
      }
      break;
    case 5:
    case 9: {
      buf.writeByte(c.k);
      if (c.ref != null) {
        buf.writeByte(c.ref.contentType);
        buf.writeShort(c.ref.id);
      } else {
        buf.writeByte(c.ct);
        buf.writeShort(c.id);
      }
      break;
    }
    case 6: {
      buf.writeByte(6);
      buf.writeShort(c.v.length);
      for (const n of c.v) buf.writeInt(n);
      break;
    }
    case 7: buf.writeByte(7); buf.writeInt(c.x); buf.writeInt(c.y); break;
    case 8: {
      buf.writeByte(8);
      buf.writeByte(c.v.length);
      for (const n of c.v) buf.writeInt(n);
      break;
    }
    case 10: buf.writeByte(10); buf.writeBool(c.v); break;
    case 11: buf.writeByte(11); buf.writeDouble(c.v); break;
    case 12: buf.writeByte(12); buf.writeInt(c.pos); break;
    case 13: buf.writeByte(13); buf.writeShort(c.ord); break;
    case 14: buf.writeByte(14); buf.writeInt(c.v.length); buf.writeBytes(c.v); break;
    case 15: buf.writeByte(15); buf.writeByte(0); break;
    case 16: {
      buf.writeByte(16);
      buf.writeInt(c.v.length);
      for (const b of c.v) buf.writeBool(b);
      break;
    }
    case 17: buf.writeByte(17); buf.writeInt(c.id); break;
    case 18: {
      buf.writeByte(18);
      buf.writeShort(c.v.length / 2);
      for (const n of c.v) buf.writeFloat(n);
      break;
    }
    case 19: buf.writeByte(19); buf.writeFloat(c.x); buf.writeFloat(c.y); break;
    case 20: buf.writeByte(20); buf.writeByte(c.id); break;
    case 21: {
      buf.writeByte(21);
      buf.writeShort(c.v.length);
      for (const n of c.v) buf.writeInt(n);
      break;
    }
    case 22: {
      buf.writeByte(22);
      buf.writeInt(c.v.length);
      for (const o of c.v) writeSchemConfig(buf, o);
      break;
    }
    case 23: buf.writeByte(23); buf.writeShort(c.id); break;
  }
}

/** Java Schematics.mapConfig — legacy v0 integer configs (L699-706). */
function mapConfigVer0(block: Block, value: number, position: number): SchemConfig {
  if (block instanceof SorterBlock || block instanceof UnloaderBlock || block instanceof ItemSourceBlock) {
    const item = content.byType(ContentType.item)[value] as Item | undefined;
    return item != null ? { k: 5, ct: ContentType.item, id: item.id, ref: item } : { k: 0 };
  }
  if (block instanceof LiquidSourceBlock) {
    const liquid = content.byType(ContentType.liquid)[value] ?? null;
    return liquid != null ? { k: 5, ct: ContentType.liquid, id: liquid.id, ref: liquid } : { k: 0 };
  }
  if (block instanceof MassDriverBlock || block instanceof ItemBridgeBlock) {
    const link = Point2.unpack(value);
    return { k: 7, x: link.x - Point2.x(position), y: link.y - Point2.y(position) };
  }
  if (block instanceof LightBlockDef) return { k: 1, v: value };
  return { k: 0 };
}

/**
 * SchemConfig → the runtime config value a Building.configure()/configured()
 * accepts (the placement half of G17). Mirrors io/typeio.ts readObject case
 * for case: content refs resolve to live Content objects, Point2 tags become
 * Point2 instances (bridge/mass-driver link configs are RELATIVE — ItemBridge
 * .config() returns `unpack(link).sub(tile.x, tile.y)`), arrays unpack to
 * Point2[], Building pos-tags resolve through world.build. Used by
 * InputHandler.toPlans (Schematics.java L294-302).
 */
export function schemConfigValue(c: SchemConfig | null | undefined): unknown {
  if (c == null || c.k === 0) return null;
  switch (c.k) {
    case 1:
    case 3:
    case 11: return c.v;
    case 2: return c.v;
    case 4: return c.v;
    case 5:
    case 9: return c.ref ?? null;
    case 6: return c.v;
    case 7: return new Point2(c.x, c.y);
    case 8: return c.v.map((p) => Point2.unpack(p));
    case 10: return c.v;
    case 12: return world.build(c.pos);
    case 13: return { laccess: c.ord };
    case 14: return c.v;
    case 16: return c.v;
    case 15:
    case 17: return null; // legacy unit command / unit refs — never schematic configs
    case 18: {
      const out: Vec2[] = [];
      for (let i = 0; i < c.v.length; i += 2) out.push(new Vec2(c.v[i], c.v[i + 1]));
      return out;
    }
    case 19: return new Vec2(c.x, c.y);
    case 20: return Team.get(c.id);
    case 21: return c.v;
    case 22: return c.v.map((o) => schemConfigValue(o));
    case 23: return content.get(ContentType.unitCommand, c.id & 0xffff);
    default: return null;
  }
}

/**
 * Runtime config value (Building.config()) → the tagged SchemConfig stored in
 * .msch files (the copy half of G17 — Schematics.create L433). Mirrors
 * io/typeio.ts writeObject's instanceof chain: plain {x,y}-pair arrays pack as
 * Point2[] (PowerNode link lists), Buildings store their pos, Content keeps
 * its contentType + id.
 */
export function schemConfigFromValue(v: unknown): SchemConfig {
  if (v === null || v === undefined) return { k: 0 };
  if (typeof v === 'number') return Number.isInteger(v) ? { k: 1, v } : { k: 3, v };
  if (typeof v === 'bigint') return { k: 2, v };
  if (typeof v === 'boolean') return { k: 10, v };
  if (typeof v === 'string') return { k: 4, v };
  if (v instanceof Content) return { k: 5, ct: v.contentType, id: v.id, ref: v };
  if (v instanceof Team) return { k: 20, id: v.id };
  if (v instanceof Point2) return { k: 7, x: v.x, y: v.y };
  if (v instanceof Vec2) return { k: 19, x: v.x, y: v.y };
  if (v instanceof Uint8Array) return { k: 14, v };
  if (Array.isArray(v)) {
    const first = v.find((e) => e !== null && e !== undefined) ?? null;
    if (first instanceof Point2 || (first !== null && typeof first === 'object' && 'x' in first && 'y' in first)) {
      return { k: 8, v: v.map((p) => (p instanceof Point2 ? p.pack() : Point2.pack((p as { x: number }).x, (p as { y: number }).y))) };
    }
    if (typeof first === 'number') return { k: 21, v: v as number[] };
    if (typeof first === 'boolean') return { k: 16, v: v as boolean[] };
    return { k: 22, v: v.map((e) => schemConfigFromValue(e)) };
  }
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if ('laccess' in o) return { k: 13, ord: o.laccess as number };
    if (typeof o.pos === 'function' && 'tile' in o) return { k: 12, pos: (o as unknown as { pos(): number }).pos() };
    if (o.__unitRef === true && typeof o.id === 'number') return { k: 17, id: o.id };
  }
  return { k: 0 };
}

/** mindustry.game.Schematic (subset). */
export class Schematic {
  tiles: { block: Block; x: number; y: number; config: SchemConfig; rotation: number }[] = [];
  tags = new Map<string, string>();
  labels: string[] = [];
  width = 0;
  height = 0;
  /** Import source file name (Java Schematic.file). */
  file: string | null = null;

  name(): string {
    return this.tags.get('name') ?? 'unknown';
  }

  description(): string {
    return this.tags.get('description') ?? '';
  }

  /** Schematic.requirements() — summed block requirements. */
  requirements(): { item: Item; amount: number }[] {
    const map = new Map<Item, number>();
    for (const t of this.tiles) {
      for (const stack of t.block.requirements) {
        map.set(stack.item, (map.get(stack.item) ?? 0) + stack.amount);
      }
    }
    return [...map.entries()].map(([item, amount]) => ({ item, amount }));
  }

  /** Schematic.powerConsumption(). */
  powerConsumption(): number {
    let sum = 0;
    for (const t of this.tiles) sum += t.block.consPower != null ? t.block.consPower.usage : 0;
    return sum;
  }

  /** Schematic.powerProduction(). */
  powerProduction(): number {
    let sum = 0;
    for (const t of this.tiles) {
      if (t.block instanceof PowerGeneratorBlock) sum += t.block.powerProduction;
    }
    return sum;
  }

  /** Java Schematic.containsBlock — any tile uses the block. (W27-C3: the
   * autoSelectSchematic list filter, MDTX patch 0058 L1471.) */
  containsBlock(block: Block): boolean {
    return this.tiles.some((t) => t.block === block);
  }
}

/**
 * Java Vars.maxSchematicSize (Vars.java L189 — vanilla 64), as the runtime
 * value MDTX re-assigns every update (Hooks.java L85):
 * `Vars.maxSchematicSize = VarsX.maxSchematicSize.get() > 256
 * ? Integer.MAX_VALUE : VarsX.maxSchematicSize.get()`.
 *
 * W27-C3 wiring details:
 *  - The upstream pref is a SliderPref with range [64, 257] (VarsX.kt
 *    L101-104; 257 = "无限制" → MAX_VALUE → Infinity here). Stored values are
 *    clamped into that range exactly like SliderPref.set (SettingsV2.kt
 *    L253-255) — which also maps the port's stale W26-E default (32, the
 *    pre-v160 vanilla number; upstream default is Vars.maxSchematicSize=64)
 *    onto the vanilla 64, so an untouched pref is behavior-identical.
 *  - Vanilla sessions (!mdtxEnabled) always get the vanilla 64 — mod
 *    settings are never even read outside mdtx mode (localStorage values
 *    from a previous mdtx session cannot leak into vanilla).
 */
export function effectiveMaxSchematicSize(): number {
  if (!mdtxEnabled) return 64;
  const v = Math.max(64, Math.min(257, maxSchematicSizePref.get()));
  return v > 256 ? Infinity : v;
}

/**
 * Java Schematics.create (Schematics.java L389-443): build a Schematic from a
 * world rectangle — every visible (or core) building becomes a tile carrying
 * its runtime config (re-tagged via schemConfigFromValue, the inverse of the
 * toPlans conversion), the bounds expand to whole multiblocks, and the tiles
 * are offset so the bounding box's min corner is (0,0). Deviation: the fog
 * visibility gate (`!isDiscovered(team) || !wasVisible`) is skipped — the port
 * has no fog system (Java marks every building wasVisible when the fog rule
 * is off); ConstructBuild configs are N/A (construction is plan-based here,
 * never a placed world building).
 */
export function createSchematicFromWorld(x1: number, y1: number, x2: number, y2: number): Schematic {
  // Java: Placement.normalizeArea(x, y, x2, y2, 0, false, maxSchematicSize) —
  // per-axis clamp (same math as InputHandler.removeSelection's clamp);
  // W27-C3: maxSchematicSize is the runtime Vars value (Hooks.java L85) —
  // mdtx slider value, Infinity = 257 "无限制" (clamp never fires).
  const maxSchematicSize = effectiveMaxSchematicSize();
  if (Math.abs(x2 - x1) > maxSchematicSize) x2 = Mathf.signum(x2 - x1) * maxSchematicSize + x1;
  if (Math.abs(y2 - y1) > maxSchematicSize) y2 = Mathf.signum(y2 - y1) * maxSchematicSize + y1;

  const ox = x1, oy = y1, ox2 = x2, oy2 = y2;
  const tiles: Schematic['tiles'] = [];

  // pass 1: the true bounds of the selection (whole multiblock footprints)
  let minx = x2, miny = y2, maxx = x1, maxy = y1;
  let found = false;
  for (let cx = x1; cx <= x2; cx++) {
    for (let cy = y1; cy <= y2; cy++) {
      const linked = world.build(cx, cy);
      if (linked === null || linked.block === null) continue;
      const realBlock = linked.block;
      if (!(realBlock.isVisible() || realBlock instanceof CoreBlockDef)) continue;
      const top = Math.trunc(realBlock.size / 2);
      const bot = realBlock.size % 2 === 1 ? -Math.trunc(realBlock.size / 2) : -Math.trunc((realBlock.size - 1) / 2);
      minx = Math.min(linked.tile!.x + bot, minx);
      miny = Math.min(linked.tile!.y + bot, miny);
      maxx = Math.max(linked.tile!.x + top, maxx);
      maxy = Math.max(linked.tile!.y + top, maxy);
      found = true;
    }
  }

  const schem = new Schematic();
  if (!found) {
    // Java: new Schematic(new Seq<>(), new StringMap(), 1, 1)
    schem.width = 1;
    schem.height = 1;
    return schem;
  }

  // pass 2: collect each building once (multiblock tiles share a build)
  const width = maxx - minx + 1;
  const height = maxy - miny + 1;
  const offsetX = -minx;
  const offsetY = -miny;
  const counted = new Set<number>();
  for (let cx = ox; cx <= ox2; cx++) {
    for (let cy = oy; cy <= oy2; cy++) {
      const build = world.build(cx, cy);
      if (build === null || build.block === null) continue;
      const realBlock = build.block;
      if (!counted.has(build.pos()) && (realBlock.isVisible() || realBlock instanceof CoreBlockDef)) {
        tiles.push({
          block: realBlock,
          x: build.tile!.x + offsetX,
          y: build.tile!.y + offsetY,
          config: schemConfigFromValue(build.config()),
          rotation: build.rotation,
        });
        counted.add(build.pos());
      }
    }
  }

  schem.tiles = tiles;
  schem.width = width;
  schem.height = height;
  return schem;
}

/** Schematics.read(byte[]) (L570-644). Throws on invalid input. */
export function readSchematicBytes(bytes: Uint8Array): Schematic {
  if (bytes.length < 6) throw new Error('Not a schematic file (missing header).');
  for (let i = 0; i < SCHEMATIC_HEADER.length; i++) {
    if (bytes[i] !== SCHEMATIC_HEADER.charCodeAt(i)) {
      throw new Error('Not a schematic file (missing header).');
    }
  }
  const ver = bytes[4];
  if (ver > SCHEMATIC_VERSION) {
    throw new Error(`Unknown version: ${ver} (are you trying to load a schematic from a newer version of the game?)`);
  }
  const data = inflateSync(bytes.subarray(5));
  const buf = wrapBytes(data);

  const width = buf.readShort();
  const height = buf.readShort();
  // W27-C3 (maxSchematicSize, MDTX patch 0027 L221): the vanilla 128-dim
  // gate becomes 1024 in mdtx mode so oversized captured schematics (the
  // slider up to 257 "无限制") can round-trip; the error text keeps the
  // upstream's untouched "128x128" string (patch 0027 never edited it).
  const dimLimit = mdtxEnabled ? 1024 : SCHEMATIC_LIMIT;
  if (width > dimLimit || height > dimLimit) {
    throw new Error(`Invalid schematic: Too large (max possible size is ${SCHEMATIC_LIMIT}x${SCHEMATIC_LIMIT})`);
  }

  const schem = new Schematic();
  schem.width = width;
  schem.height = height;

  const tagCount = buf.readByte() & 0xff;
  for (let i = 0; i < tagCount; i++) {
    schem.tags.set(readUTFBytes(buf), readUTFBytes(buf));
  }

  const mapper = buildContentMapper(schem.tags.get('contentMap'));

  try {
    schem.labels = JSON.parse(schem.tags.get('labels') ?? '[]') as string[];
  } catch {
    schem.labels = [];
  }

  const blockCount = buf.readByte() & 0xff;
  const blocks: (Block | null)[] = [];
  for (let i = 0; i < blockCount; i++) {
    const name = readUTFBytes(buf);
    blocks.push(content.getByName(ContentType.block, mapFallback(name)));
  }

  const total = buf.readInt();
  // W27-C3 (maxSchematicSize, MDTX patch 0027 L230): the vanilla
  // `total > 128*128` gate becomes `maxSchematicSize != MAX_VALUE &&
  // total > max(maxSchematicSize², 128²)` — the block-count cap follows the
  // runtime Vars value (Hooks.java L85): 64 (default) keeps the vanilla
  // 16384 cap, >128 tightens it, 257/“无限制” removes the gate entirely.
  {
    const maxSize = effectiveMaxSchematicSize();
    const totalLimit = maxSize === Infinity
      ? Infinity
      : Math.max(maxSize * maxSize, SCHEMATIC_LIMIT * SCHEMATIC_LIMIT);
    if (total > totalLimit) throw new Error('Invalid schematic: Too many blocks.');
  }

  for (let i = 0; i < total; i++) {
    const block = blocks[buf.readByte() & 0xff] ?? null;
    const position = buf.readInt();
    const config = ver === 0
      ? mapConfigVer0(block ?? ({ size: 1 } as unknown as Block), buf.readInt(), position)
      : readSchemConfig(buf, mapper);
    const rotation = buf.readByte() & 0xff;
    // Java: null / LegacyBlock entries become air and are dropped
    if (block != null && block.name !== 'air' && !block.name.startsWith('legacy-')) {
      schem.tiles.push({ block, x: Point2.x(position), y: Point2.y(position), config, rotation });
    }
  }
  return schem;
}

/** Schematics.readBase64 (L553). */
export function readSchematicBase64(text: string): Schematic {
  return readSchematicBytes(base64Decode(text.trim()));
}

/**
 * Schematics.write (L650-696) — zlib deflate is async in browsers
 * (CompressionStream); falls back to stored-block zlib (arc deflateStoredSync).
 */
export async function writeSchematicBytes(schem: Schematic): Promise<Uint8Array> {
  const buf = new ByteBuf(256);
  buf.writeShort(schem.width);
  buf.writeShort(schem.height);

  // Java regenerates the labels + contentMap tags on every write
  schem.tags.set('labels', JSON.stringify(schem.labels));
  const contentMap: Record<string, Record<string, number>> = {};
  for (const t of schem.tiles) {
    if (t.config != null && (t.config.k === 5 || t.config.k === 9) && t.config.ref != null) {
      const ref = t.config.ref as MappableContent;
      const ct = String(t.config.ref.contentType);
      (contentMap[ct] ??= {})[ref.name] = t.config.ref.id;
    }
  }
  schem.tags.set('contentMap', JSON.stringify(contentMap));

  buf.writeByte(schem.tags.size);
  for (const [key, value] of schem.tags) {
    writeUTFBytes(buf, key);
    writeUTFBytes(buf, value);
  }

  // ordered unique block dictionary (Java OrderedSet)
  const blocks: Block[] = [];
  for (const t of schem.tiles) {
    if (!blocks.includes(t.block)) blocks.push(t.block);
  }
  buf.writeByte(blocks.length);
  for (const b of blocks) writeUTFBytes(buf, b.name);

  buf.writeInt(schem.tiles.length);
  for (const t of schem.tiles) {
    buf.writeByte(blocks.indexOf(t.block));
    buf.writeInt(Point2.pack(t.x, t.y));
    writeSchemConfig(buf, t.config ?? { k: 0 });
    buf.writeByte(t.rotation);
  }

  let compressed: Uint8Array;
  try {
    compressed = await deflate(buf.bytes);
  } catch {
    compressed = deflateStoredSync(buf.bytes);
  }
  const out = new Uint8Array(5 + compressed.length);
  for (let i = 0; i < 4; i++) out[i] = SCHEMATIC_HEADER.charCodeAt(i);
  out[4] = SCHEMATIC_VERSION;
  out.set(compressed, 5);
  return out;
}

/** Schematics.writeBase64 (L451-458). */
export async function writeSchematicBase64(schem: Schematic): Promise<string> {
  return base64Encode(await writeSchematicBytes(schem));
}

// ---------------------------------------------------------------------------
// schematic store (Java schematics.all()/add()/remove() + schematicDirectory)
// ---------------------------------------------------------------------------

interface PersistedSchematic {
  name: string;
  base64: string;
}

let persistToken = 0;

const schematicsStore = {
  all: [] as Schematic[],
  tags: [] as string[],
  loaded: false,

  /** Java Schematics.load() — reads the persisted schematics once. */
  ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    const settings = Core.settings;
    if (settings == null) return;
    this.tags = settings.getJson<string[]>('schematic-tags', []);
    const persisted = settings.getJson<PersistedSchematic[]>('schematics', []);
    for (const entry of persisted) {
      try {
        const s = readSchematicBase64(entry.base64);
        s.file = `${sanitizeFilename(s.name())}.${SCHEMATIC_EXTENSION}`;
        this.all.push(s);
      } catch {
        // skip corrupted entries
      }
    }
    this.sortAll();
  },

  /** Java all.sort() — by name. */
  sortAll(): void {
    this.all.sort((a, b) => a.name().localeCompare(b.name()));
  },

  /** Java `schematics.all().find(s -> s.name().equals(name))` (InputHandler L1540). */
  findByName(name: string): Schematic | null {
    this.ensureLoaded();
    return this.all.find((s) => s.name() === name) ?? null;
  },

  /** Java Schematics.overwrite (L112-137) — replace the target's content with
   * newSchem's tiles/size, keeping the target's identity (name, tags, labels,
   * file). Java mutates the new schematic's tags for the file write; the net
   * persisted result is identical. */
  overwrite(target: Schematic, newSchem: Schematic): void {
    this.ensureLoaded();
    target.tiles = newSchem.tiles.map((t) => ({ ...t }));
    target.width = newSchem.width;
    target.height = newSchem.height;
    this.persist();
  },

  /** Java Schematics.add (L359) minus loadout handling. */
  add(s: Schematic): void {
    this.ensureLoaded();
    this.all.push(s);
    this.sortAll();
    this.persist();
  },

  /** Java Schematics.remove (L374). */
  remove(s: Schematic): void {
    this.ensureLoaded();
    const idx = this.all.indexOf(s);
    if (idx >= 0) this.all.splice(idx, 1);
    this.persist();
  },

  /** Persists to Core.settings (the localStorage schematicDirectory). */
  persist(): void {
    const token = ++persistToken;
    void Promise.all(this.all.map(async (s) => ({ name: s.name(), base64: await writeSchematicBase64(s) })))
      .then((entries) => {
        if (token !== persistToken) return;
        Core.settings?.putJson('schematics', entries);
        Core.settings?.putJson('schematic-tags', this.tags);
      })
      .catch(() => { /* persistence is best-effort */ });
  },
};

// ---------------------------------------------------------------------------
// SchematicImage (Java SchematicsDialog.SchematicImage) — live-drawn preview
// ---------------------------------------------------------------------------

/** Loaded schematic-background.png (Java Core.assets "sprites/schematic-background"). */
let schematicBgRegion: TextureRegion | null = null;
let schematicBgRequested = false;

function requestSchematicBackground(): void {
  if (schematicBgRequested || schematicBgRegion != null) return;
  const gl = Draw.batch?.gl;
  if (gl == null) return;
  schematicBgRequested = true;
  void fetch('/assets/sprites/schematic-background.png')
    .then((res) => (res.ok ? res.blob() : null))
    .then(async (blob) => {
      if (blob == null) return;
      const bmp = await createImageBitmap(blob, { imageOrientation: 'flipY' });
      const tex = Texture.fromImage(gl.raw, bmp, { minFilter: 'nearest', magFilter: 'nearest' });
      bmp.close();
      const region = new TextureRegion();
      region.texture = tex;
      region.u = 0; region.v = 0; region.u2 = 1; region.v2 = 1;
      region.width = tex.width; region.height = tex.height;
      schematicBgRegion = region;
    })
    .catch(() => { /* checkerboard fallback stays */ });
}

/**
 * SchematicImage — draws the tiled background, the black shadow
 * layer and each block's fullIcon scaled to fit (Java draw() +
 * Schematics.getBuffer). Web-port deviation: drawn live instead of into a
 * frame buffer; block configs are not drawn on top (drawPlanConfigTop).
 * Net orientation matches Java (y-down render buffer + FBO display flip
 * cancel out): the preview shows the schematic as it appears in-world —
 * row 0 at the bottom, sprites upright, rotations CCW.
 */
class SchematicImage extends Element {
  /** Java SchematicImage.scaling — background cell size in px. */
  scaling = 16;

  constructor(private readonly schem: Schematic) {
    super();
  }

  draw(batch: SpriteBatch): void {
    this.validate();
    const w = this.width;
    const h = this.height;
    if (w <= 0 || h <= 0) return;
    requestSchematicBackground();
    const prev = Draw.getColor();

    // background (Java L744-752): schematic-background tiled at `scaling`
    Draw.color(1, 1, 1, this.parentAlpha);
    const bg = schematicBgRegion;
    if (bg != null) {
      for (let y = 0; y < h; y += this.scaling) {
        const cellH = Math.min(this.scaling, h - y);
        for (let x = 0; x < w; x += this.scaling) {
          batch.draw(bg, this.x + x, this.y + y, Math.min(this.scaling, w - x), cellH);
        }
      }
    } else {
      // light-gray checkerboard fallback
      for (let y = 0; y < h; y += this.scaling) {
        for (let x = 0; x < w; x += this.scaling) {
          const light = (Math.trunc(x / this.scaling) + Math.trunc(y / this.scaling)) % 2 === 0;
          Draw.color(light ? 0.82 : 0.72, light ? 0.82 : 0.72, light ? 0.82 : 0.72, this.parentAlpha);
          Fill.rect(this.x + x + this.scaling / 2, this.y + y + this.scaling / 2, this.scaling, this.scaling);
        }
      }
    }

    const pad = SCHEMATIC_PADDING;
    const cell = Math.min(w / (this.schem.width + pad), h / (this.schem.height + pad));
    const pw = (this.schem.width + pad) * cell;
    const ph = (this.schem.height + pad) * cell;
    const px = this.x + (w - pw) / 2;
    const py = this.y + (h - ph) / 2;

    // shadow layer (Java getBuffer L220-247, blitted flipped at L241-248):
    // black silhouette under every block; schematic row 0 at the BOTTOM,
    // matching the net Java preview (= the in-world view).
    Draw.color(0, 0, 0, this.parentAlpha);
    for (const t of this.schem.tiles) {
      const size = t.block.size;
      const bx = t.x - Math.trunc((size - 1) / 2) + pad / 2;
      const by = t.y - Math.trunc((size - 1) / 2) + pad / 2;
      const sy = this.schem.height + pad - by - size;
      Fill.rect(px + (bx + size / 2) * cell, py + (sy + size / 2) * cell, size * cell, size * cell);
    }

    // blocks (Java Schematics.getBuffer L250-273: drawPlanRegion per tile).
    // Java renders plans into a y-down ortho buffer, then SchematicImage's
    // Image draw flips the FBO texture (FBO v=0 = clip bottom) — the two
    // flips cancel, so the net preview equals the IN-WORLD view: schematic
    // row 0 at the bottom, sprites upright, rotation CCW (0=right, 1=up).
    // Blocks must sit exactly on their shadow cells → reuse the shadow's
    // bx/sy cell math as the quad's top-left corner.
    Draw.color(1, 1, 1, this.parentAlpha);
    for (const t of this.schem.tiles) {
      const region = Core.atlas?.opt(`block-${t.block.name}-full`);
      if (region == null) continue;
      const size = t.block.size;
      const bx = t.x - Math.trunc((size - 1) / 2) + pad / 2;
      const by = t.y - Math.trunc((size - 1) / 2) + pad / 2;
      const sy = this.schem.height + pad - by - size;
      const sw = size * cell;
      // this port's batch rotates CW in the y-down UI scene; in-world block
      // rotations are CCW (d4: 0=+x, 1=+y) → negate to match the Java preview.
      batch.draw(region, px + bx * cell, py + sy * cell, sw, sw, sw / 2, sw / 2, -t.rotation * 90);
    }

    // border (Java L760-764) — accent while the card is hovered
    // (Java: Lines.stroke(Scl.scl(4f)) — port: Scl.sclx, Scl.scl is a number)
    const card = this.parent?.parent;
    const hovered = card instanceof Button && card.isOver();
    const border = hovered ? Pal.accent : Pal.gray;
    Draw.color(border.r, border.g, border.b, this.parentAlpha);
    const b = Scl.sclx(4);
    Fill.rect(this.x + w / 2, this.y - b / 2, w + b * 2, b);
    Fill.rect(this.x + w / 2, this.y + h + b / 2, w + b * 2, b);
    Fill.rect(this.x - b / 2, this.y + h / 2, b, h + b * 2);
    Fill.rect(this.x + w + b / 2, this.y + h / 2, b, h + b * 2);

    Draw.color(prev);
  }
}

// ---------------------------------------------------------------------------
// SchematicsDialog
// ---------------------------------------------------------------------------

/** Java SchematicsDialog.tagh. */
const TAGH = 42;

/** Java Vars iconMed (8*4). */
const ICON_MED = 32;

/** Java Pal.remove / Pal.powerLight (local — Pal subset in styles.ts). */
const PAL_REMOVE = new Color().setHex('#e55454');
const PAL_POWER_LIGHT = new Color().setHex('#fbd367');

/** Guards the card click when a child button was just pressed (Java childrenPressed()). */
let cardChildClickedAt = 0;

/** Item uiIcon region (blockconfig.ts chain, trimmed to items). */
function itemIconRegion(item: Item): TextureRegion | null {
  const atlas = Core.atlas;
  if (atlas == null) return null;
  return atlas.opt(`item-${item.name}-ui`) ?? atlas.opt(`item-${item.name}-full`) ?? atlas.opt(item.name);
}

/**
 * SchematicsDialog.buildTags (L617-698) — schematic tag chips (remove on
 * cancelSmall) + addSmall button that opens the add-tag picker. Shared by
 * showEdit and SchematicInfoDialog.
 */
function buildSchematicTags(
  s: Schematic, table: Table, withName: boolean, onChanged: () => void,
): void {
  table.clearChildren();

  // sort by order in the global tag array (Java L625)
  s.labels.sort((a, b) => {
    const ia = schematicsStore.tags.indexOf(a);
    const ib = schematicsStore.tags.indexOf(b);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
  });

  if (withName) table.add(bundleGet('schematic.tags')).padRight(4);

  table.pane((p) => {
    p.left();
    p.defaults().pad(3).height(TAGH);
    for (const tag of [...s.labels]) {
      p.table(Styles.button, (i) => {
        i.add(tag).padRight(4).height(TAGH).labelAlign(Align.center);
        i.button(Icon.cancelSmall, Styles.emptyi, 32, () => {
          s.labels.splice(s.labels.indexOf(tag), 1);
          schematicsStore.persist();
          buildSchematicTags(s, table, withName, onChanged);
          onChanged();
        }).size(TAGH).padRight(-9).padLeft(-9);
      });
    }
  }).fillX().left().height(TAGH).scrollY(false);

  table.button(Icon.addSmall, Styles.emptyi, 32, () => {
    const addDialog = new BaseDialog(bundleGet('schematic.addtag'), Styles.defaultDialog ?? undefined);
    addDialog.addCloseButton();
    addDialog.cont.pane((p) => {
      p.defaults().fillX().left();
      for (const tag of [...schematicsStore.tags]) {
        if (s.labels.includes(tag)) continue;
        const b = p.button(tag, Styles.flatt as TextButtonStyle, () => {
          s.labels.push(tag);
          schematicsStore.persist();
          buildSchematicTags(s, table, withName, onChanged);
          onChanged();
          addDialog.hide();
        }).height(TAGH).pad(2).get() as TextButton;
        b.getLabel().setWrap(false);
      }
      p.row();
      p.table((v) => {
        v.left().defaults().fillX().height(TAGH).pad(2);
        v.button(bundleGet('schematic.texttag'), Icon.add, () => {
          showTextInput(bundleGet('schematic.addtag'), '', '', (out) => {
            if (schematicsStore.tags.includes(out)) {
              showInfo(bundleGet('schematic.tagexists'));
            } else {
              schematicsStore.tags.push(out);
              schematicsStore.persist();
              s.labels.push(out);
              buildSchematicTags(s, table, withName, onChanged);
              onChanged();
            }
          });
        });
      });
    }).scrollX(false);
    addDialog.show();
  }).size(TAGH).tooltip(bundleGet('schematic.addtag'));
}

class SchematicsDialogImpl extends BaseDialog {
  private search = '';
  private searchField: TextField;
  /** Java SchematicsDialog.firstSchematic — first search result (chat-key confirm target, L123-130). */
  private firstSchematic: Schematic | null = null;
  /** [icon chars ignored] — Java regex of symbols dropped from the search. */
  private ignoreSymbols = /[`~!@#$%^&*()\-_=+{}|;:'",<.>/?]/g;
  private selectedTags: string[] = [];
  private checkedTags = false;
  private rebuildPane: () => void = () => { /* set in setup() */ };
  private rebuildTags: () => void = () => { /* set in setup() */ };
  private info: SchematicInfoDialog | null = null;
  /** Java BaseDialog.wasPaused — pause state before this dialog opened. */
  private wasPaused = false;

  constructor() {
    super(bundleGet('schematics', 'Schematics'), Styles.defaultDialog ?? undefined);

    this.searchField = new TextField('');
    this.searchField.setMessageText(bundleGet('schematic.search'));
    this.searchField.changed(() => {
      this.search = this.searchField.getText();
      this.rebuildPane();
    });
    // Java: right-click on the search field clears it
    this.searchField.clicked(KeyCode.mouseRight, () => {
      if (this.search.length > 0) {
        this.search = '';
        this.searchField.setText('');
        this.rebuildPane();
      }
    });

    // Java: SchematicsDialog sets shouldPause = true (SchematicsDialog.java
    // L61) and the arc BaseDialog ctor pauses the game while it is open
    // in-game (BaseDialog.java L27-39: shown → wasPaused = isPaused /
    // set(paused); hidden → if !wasPaused set(playing)). Reachable in-game
    // from the HUD paste button (DesktopInput.buildPlacementUI →
    // ui.schematics.show(); port hud.ts). No `net` in the port, so the
    // !net.active() condition is always true. shouldPause lives here rather
    // than in the shared BaseDialog (arc/scene/dialog.ts — not owned by this
    // task) — hoisting it there is a follow-up for Database/Research/Planet.
    this.shown(() => {
      if (state.isGame) {
        this.wasPaused = state.isPaused;
        state.set(State.paused);
      }
    });
    this.hidden(() => {
      if (state.isGame && !this.wasPaused) state.set(State.playing);
    });

    this.addCloseButton();
    this.buttons.button(bundleGet('schematic.import'), Icon.download, () => this.showImport());
    this.makeButtonOverlay();

    this.shown(() => {
      this.search = '';
      this.searchField.setText('');
      this.setup();
    });
    this.resized(() => this.setup());
  }

  /** SchematicsDialog.show() — desktop focuses the search field. */
  show(): Dialog {
    super.show();
    const scene = Core.scene;
    if (scene != null && this.searchField != null) {
      scene.setKeyboardFocus(this.searchField);
    }
    return this;
  }

  /** SchematicsDialog.setup(). */
  setup(): void {
    schematicsStore.ensureLoaded();
    if (!this.checkedTags) {
      this.checkTags();
      this.checkedTags = true;
    }

    this.cont.top();
    this.cont.clearChildren();

    // search row
    this.cont.table((s) => {
      s.left();
      s.image(Icon.zoom);
      s.add(this.searchField).growX();
    }).fillX().padBottom(4);

    this.cont.row();

    // tags row: label + tag toggle pane + edit button
    this.cont.table((inTable) => {
      inTable.left();
      inTable.add(bundleGet('schematic.tags')).padRight(4);

      // tags (no scroll bar)
      inTable.pane(Styles.noBarPane, (t) => {
        this.rebuildTags = () => {
          t.clearChildren();
          t.left();
          t.defaults().pad(2).height(TAGH);
          for (const tag of schematicsStore.tags) {
            const cell = t.button(tag, Styles.togglet as TextButtonStyle, () => {
              const idx = this.selectedTags.indexOf(tag);
              if (idx >= 0) this.selectedTags.splice(idx, 1);
              else this.selectedTags.push(tag);
              this.rebuildPane();
            }).checked(this.selectedTags.includes(tag));
            (cell.get() as TextButton).getLabel().setWrap(false);
          }
        };
        this.rebuildTags();
      }).fillX().height(TAGH).scrollY(false);

      inTable.button(Icon.pencilSmall, () => this.showAllTags()).size(TAGH).pad(2)
        .tooltip(bundleGet('schematic.edittags'));

      // W27-C3 (autoSelectSchematic, MDTX patch 0058 L1455-1459): the
      // in-dialog quick toggle — label is the block currently selected in
      // the placement UI (red ✗ when none is selected), tooltip
      // "mdtx.schematic.mustContain"（蓝图需包含此建筑）. Upstream's label is
      // control.input.block.emoji() — v160.8 blocks carry no emoji, so the
      // port shows the block's ui icon (contentIcon); toggling re-filters the
      // list (rebuildPane reads the pref). Inert outside mdtx mode.
      if (mdtxEnabled) {
        const curBlock = control.input.block;
        const toggleIcon = curBlock == null ? Icon.cancel : (contentIcon(curBlock) ?? Icon.cancel);
        inTable.button(toggleIcon, Styles.grayTogglei as ImageButtonStyle, () => {
          autoSelectSchematicPref.toggle();
          this.rebuildPane();
        }).size(TAGH).pad(2).tooltip(mdt('mdtx.schematic.mustContain'))
          .checked(() => control.input.block != null && autoSelectSchematicPref.get());
      }
    }).height(TAGH).fillX();

    this.cont.row();

    // schematic grid
    this.cont.pane((t) => {
      t.top();

      // Java SchematicsDialog.java L123-130 — pressing Binding.chat (Enter)
      // while the search field is focused confirms the first result: the
      // same dispatch as a card click (useSchematic in-game, info in menu).
      t.update(() => {
        const input = Core.input;
        if (input != null && input.keyTap(KeyCode.enter)
          && Core.scene != null && Core.scene.getKeyboardFocus() === this.searchField
          && this.firstSchematic != null) {
          this.dispatchSelect(this.firstSchematic);
        }
      });

      this.rebuildPane = () => {
        const cols = Math.max(Math.trunc((Core.graphics?.width ?? 800) / Scl.sclx(230)), 1);
        t.clearChildren();

        let i = 0;
        const searchString = this.search.toLowerCase().replaceAll(this.ignoreSymbols, '');
        let noneFound = true;
        this.firstSchematic = null;

        for (const s of schematicsStore.all) {
          // make sure *tags* fit
          if (this.selectedTags.length > 0 && !this.selectedTags.every((tag) => s.labels.includes(tag))) continue;
          // make sure search fits
          if (searchString.length > 0
            && !s.name().toLowerCase().replaceAll(this.ignoreSymbols, '').includes(searchString)) continue;
          // W27-C3 (autoSelectSchematic, MDTX patch 0058 L1471): with a block
          // selected in the placement UI, list only schematics containing it
          // (Schematic.containsBlock) — “蓝图自动选择：打开蓝图时自动筛选”.
          // firstSchematic below then lands on the first match, so the Enter
          // chat-key confirm selects it (upstream identical flow).
          if (mdtxEnabled && autoSelectSchematicPref.get()
            && control.input.block != null && !s.containsBlock(control.input.block)) continue;
          noneFound = false;
          // Java L147: first passing schematic is the chat-key confirm target
          if (this.firstSchematic == null) this.firstSchematic = s;

          // Java L201: sel.getStyle().up = Tex.pane (per-card style copy)
          const cardStyle = ImageButtonStyle.from(Styles.flati as ImageButtonStyle);
          cardStyle.up = Styles.pane;

          t.button((b: Button) => {
            b.top();
            b.margin(0);
            b.table((buttons) => {
              buttons.left();
              buttons.defaults().size(50);

              const style = Styles.emptyi;
              buttons.button(Icon.info, style, 32, () => {
                cardChildClickedAt = performance.now();
                this.showInfo(s);
              }).tooltip(bundleGet('info.title'));
              buttons.button(Icon.upload, style, 32, () => {
                cardChildClickedAt = performance.now();
                this.showExport(s);
              }).tooltip(bundleGet('editor.export'));
              buttons.button(Icon.pencil, style, 32, () => {
                cardChildClickedAt = performance.now();
                this.showEdit(s);
              }).tooltip(bundleGet('schematic.edit'));
              buttons.button(Icon.trash, style, 32, () => {
                cardChildClickedAt = performance.now();
                showConfirm(bundleGet('confirm'), bundleGet('schematic.delete.confirm'), () => {
                  schematicsStore.remove(s);
                  this.rebuildPane();
                });
              }).tooltip(bundleGet('save.delete'));
            }).growX().height(50);
            b.row();

            // preview + name overlay (Java stack, L179-186)
            const nameTable = new Table();
            nameTable.top();
            nameTable.table(Styles.black3, (c) => {
              const label = new Label(s.name(), Styles.outlineLabel ?? undefined);
              label.setEllipsis(true);
              label.setAlignment(Align.center);
              c.add(label).top().growX().maxWidth(Scl.sclx(200 - 8));
            }).growX().margin(1).pad(4).maxWidth(Scl.sclx(200 - 8)).padBottom(0);

            b.stack(new SchematicImage(s), nameTable).size(200);
          }, cardStyle, () => {
            // Java L187-199: childrenPressed() guard + click → info/use
            if (performance.now() - cardChildClickedAt < 100) return;
            this.dispatchSelect(s);
          }).pad(4);

          if (++i % cols === 0) t.row();
        }

        if (noneFound) {
          if (searchString.length > 0 || this.selectedTags.length > 0) {
            t.add(bundleGet('none.found'));
          } else {
            t.add(bundleGet('none')).color(Color.lightGray);
          }
        }
      };
      this.rebuildPane();
    }).grow().scrollX(false);
  }

  /** Java SchematicsDialog card click (L189-198): in-game → useSchematic +
   * hide (G17); menu → info dialog; schematicsAllowed rule gates in-game use. */
  private dispatchSelect(s: Schematic): void {
    if (state.isMenu) {
      this.showInfo(s);
    } else if (!state.rules.schematicsAllowed) {
      showInfo(bundleGet('schematic.disabled'));
    } else {
      control.input.useSchematic(s);
      this.hide();
    }
  }

  /** SchematicsDialog.checkTags() — merges schematic labels into the tag list. */
  private checkTags(): void {
    for (const s of schematicsStore.all) {
      for (const tag of s.labels) {
        if (!schematicsStore.tags.includes(tag)) schematicsStore.tags.push(tag);
      }
    }
    schematicsStore.persist();
  }

  /** checkTags(s) — adds one schematic's new labels (Java L383). */
  private checkSchematicTags(s: Schematic): void {
    let any = false;
    for (const tag of s.labels) {
      if (!schematicsStore.tags.includes(tag)) {
        schematicsStore.tags.push(tag);
        any = true;
      }
    }
    if (any) this.rebuildTags();
  }

  /** SchematicsDialog.showImport() — clipboard/file import, 1:1 chrome. */
  showImport(): void {
    const dialog = new BaseDialog(bundleGet('editor.import'), Styles.defaultDialog ?? undefined);
    dialog.cont.pane((p) => {
      p.margin(10);
      p.table(Styles.button, (t) => {
        const style = Styles.flatt as TextButtonStyle;
        t.defaults().size(280, 60).left();
        t.row();

        // Java: Schematics.readBase64(Core.app.getClipboardText()) — web port:
        // async clipboard read with a paste-dialog fallback
        textIconButton(t, bundleGet('load.clipboard'), Icon.copy, style, () => {
          dialog.hide();
          this.importFromClipboard();
        }).marginLeft(12);

        t.row();

        // Java: FileChooser.open(schematicExtension) → Schematics.read(file)
        textIconButton(t, bundleGet('import.file'), Icon.download, style, () => {
          dialog.hide();
          pickFiles(`.${SCHEMATIC_EXTENSION}`, true, (files) => this.importFiles(files));
        }).marginLeft(12);
      });
    });

    dialog.addCloseButton();
    dialog.show();
  }

  /** Clipboard import (Java readBase64(getClipboardText())). */
  private importFromClipboard(): void {
    const read = typeof navigator !== 'undefined' ? navigator.clipboard?.readText?.() : undefined;
    if (read == null) {
      this.showPasteDialog('');
      return;
    }
    void read
      .then((text) => {
        if (typeof text === 'string' && text.trim().startsWith(SCHEMATIC_BASE_START)) {
          this.importBase64(text);
        } else {
          this.showPasteDialog(typeof text === 'string' ? text.trim() : '');
        }
      })
      .catch(() => this.showPasteDialog(''));
  }

  /** Paste dialog — web replacement for the synchronous clipboard read. */
  private showPasteDialog(prefill: string): void {
    const dialog = new BaseDialog(bundleGet('load.clipboard'), Styles.defaultDialog ?? undefined);
    const field = new TextField(prefill);
    field.setMessageText(`${SCHEMATIC_BASE_START}...`);
    dialog.cont.add(field).width(500).height(56).pad(10);
    dialog.cont.row();
    dialog.buttons.defaults().size(150, 54).pad(4);
    dialog.buttons.button(bundleGet('ok'), Icon.ok, () => {
      const text = field.getText().trim();
      dialog.hide();
      if (text.length > 0) this.importBase64(text);
    }).disabled(() => !field.getText().trim().startsWith(SCHEMATIC_BASE_START));
    dialog.buttons.button(bundleGet('cancel'), Icon.cancel, () => dialog.hide());
    dialog.closeOnBack();
    dialog.show();
    Core.scene?.setKeyboardFocus(field);
  }

  /** Imports a base64 schematic (Java importAndShow flow). */
  private importBase64(text: string): void {
    try {
      const s = readSchematicBase64(text);
      // Java: s.removeSteamID() — the web port never has steam ids
      schematicsStore.add(s);
      this.checkSchematicTags(s);
      this.setup();
      showInfoFade(bundleGet('schematic.saved'));
      this.showInfo(s);
    } catch (e) {
      showException(e);
    }
  }

  /** Imports .msch files (Java FileChooser submitMulti flow). */
  private importFiles(files: File[]): void {
    let last: Schematic | null = null;
    const next = (idx: number): void => {
      if (idx >= files.length) {
        this.setup();
        if (last != null) this.showInfo(last);
        return;
      }
      const file = files[idx];
      void file.arrayBuffer()
        .then((buffer) => {
          const s = readSchematicBytes(new Uint8Array(buffer));
          s.file = file.name;
          // Java read(Fi): missing name tag → file name
          if (s.name() === 'unknown') s.tags.set('name', file.name.replace(/\.[^.]*$/, ''));
          schematicsStore.add(s);
          this.checkSchematicTags(s);
          last = s;
        })
        .catch((e: unknown) => showException(e))
        .then(() => next(idx + 1));
    };
    next(0);
  }

  /** SchematicsDialog.showInfo → SchematicInfoDialog.show (L774-843). */
  showInfo(s: Schematic): void {
    if (this.info == null) this.info = new SchematicInfoDialog();
    this.info.showSchematic(s, this, () => this.rebuildPane());
  }

  /** SchematicsDialog.showExport() (L299-327). */
  showExport(s: Schematic): void {
    const dialog = new BaseDialog(bundleGet('editor.export'), Styles.defaultDialog ?? undefined);
    dialog.cont.pane((p) => {
      p.margin(10);
      p.table(Styles.button, (t) => {
        const style = Styles.flatt as TextButtonStyle;
        t.defaults().size(280, 60).left();

        // Java: Core.app.setClipboardText(schematics.writeBase64(s))
        textIconButton(t, bundleGet('copy.clipboard'), Icon.copy, style, () => {
          dialog.hide();
          void writeSchematicBase64(s)
            .then((base64) => {
              const write = navigator.clipboard?.writeText?.(base64);
              if (write != null) {
                void write
                  .then(() => showInfoFade(bundleGet('copied')))
                  .catch(() => this.showManualCopyDialog(base64));
              } else {
                this.showManualCopyDialog(base64);
              }
            })
            .catch((e: unknown) => showException(e));
        }).marginLeft(12);

        t.row();

        // Java: FileChooser.export(name, "msch", file -> Schematics.write(s, file))
        textIconButton(t, bundleGet('export.file'), Icon.export, style, () => {
          dialog.hide();
          void writeSchematicBytes(s)
            .then((bytes) => {
              downloadBytes(`${sanitizeFilename(s.name())}.${SCHEMATIC_EXTENSION}`, bytes, 'application/octet-stream');
              showInfoFade(bundleGet('schematic.saved'));
            })
            .catch((e: unknown) => showException(e));
        }).marginLeft(12);
      });
    });

    dialog.addCloseButton();
    dialog.show();
  }

  /** Fallback when the async clipboard write is blocked — manual copy dialog. */
  private showManualCopyDialog(base64: string): void {
    const dialog = new BaseDialog(bundleGet('copy.clipboard'), Styles.defaultDialog ?? undefined);
    const field = new TextField(base64);
    dialog.cont.add(field).width(560).height(56).pad(10);
    dialog.cont.row();
    dialog.cont.button(bundleGet('ok'), () => dialog.hide()).size(150, 54).pad(4);
    dialog.closeOnBack();
    dialog.show();
    Core.scene?.setKeyboardFocus(field);
  }

  /** SchematicsDialog.showEdit() (L329-365). */
  showEdit(s: Schematic): void {
    const dialog = new BaseDialog(bundleGet('schematic.edit'), Styles.defaultDialog ?? undefined);
    dialog.setFillParent(true);
    dialog.addCloseListener();

    dialog.cont.margin(30);

    dialog.cont.add(bundleGet('schematic.tags')).padRight(6);
    const tagsTable = new Table();
    dialog.cont.add(tagsTable).maxWidth(400).fillX().left().row();
    buildSchematicTags(s, tagsTable, false, () => this.rebuildPane());

    dialog.cont.add(bundleGet('name')).padRight(6);
    const nameField = new TextField(s.name());
    dialog.cont.add(nameField).size(400, 55).left();

    dialog.cont.row();

    dialog.cont.add(bundleGet('editor.description')).padRight(6);
    const descField = new TextField(s.description());
    dialog.cont.add(descField).size(400, 55).left().padTop(8);

    dialog.cont.row();

    dialog.buttons.defaults().size(210, 64).pad(4);
    dialog.buttons.button(bundleGet('ok'), Icon.ok, () => {
      s.tags.set('name', nameField.getText());
      s.tags.set('description', descField.getText());
      schematicsStore.persist();
      dialog.hide();
      this.rebuildPane();
    }).disabled(() => nameField.getText().length === 0);
    dialog.buttons.button(bundleGet('cancel'), Icon.cancel, () => dialog.hide());

    dialog.show();
  }

  /** SchematicsDialog.showAllTags() — tag manager (persisted tags). */
  showAllTags(): void {
    const dialog = new BaseDialog(bundleGet('schematic.edittags'), Styles.defaultDialog ?? undefined);
    dialog.addCloseButton();

    let rebuild: () => void = () => { /* set below */ };

    dialog.cont.pane((p) => {
      rebuild = () => {
        p.clearChildren();
        p.margin(12).defaults().fillX().left();

        // tag cards (Java builds these from `tags`)
        for (const tag of [...schematicsStore.tags]) {
          const next = new Table(Styles.whiteui);
          next.setColor(Pal.gray);
          next.margin(5);

          // move up / move down
          next.table((move) => {
            move.button(Icon.upOpen, Styles.emptyi, 32, () => {
              const idx = schematicsStore.tags.indexOf(tag);
              if (idx > 0) {
                const tmp = schematicsStore.tags[idx - 1];
                schematicsStore.tags[idx - 1] = schematicsStore.tags[idx];
                schematicsStore.tags[idx] = tmp;
                schematicsStore.persist();
                rebuild();
              }
            }).size(40).tooltip(bundleGet('editor.moveup')).row();
            move.button(Icon.downOpen, Styles.emptyi, 32, () => {
              const idx = schematicsStore.tags.indexOf(tag);
              if (idx < schematicsStore.tags.length - 1) {
                const tmp = schematicsStore.tags[idx + 1];
                schematicsStore.tags[idx + 1] = schematicsStore.tags[idx];
                schematicsStore.tags[idx] = tmp;
                schematicsStore.persist();
                rebuild();
              }
            }).size(40).tooltip(bundleGet('editor.movedown'));
          }).fillY();

          // name + tagged count
          next.table((t) => {
            t.add(tag).left().row();
            const tagged = schematicsStore.all.filter((s) => s.labels.includes(tag)).length;
            t.add(bundleFormat('schematic.tagged', [tagged])).left().color(Color.lightGray);
          }).growX().fillY();

          // rename / delete
          next.table((b) => {
            b.margin(2);
            b.button(Icon.pencil, Styles.emptyi, 32, () => {
              showTextInput(bundleGet('schematic.renametag'), bundleGet('name'), tag, (result) => {
                if (result === tag) return;
                if (schematicsStore.tags.includes(result)) {
                  showInfo(bundleGet('schematic.tagexists'));
                } else {
                  const selIdx = this.selectedTags.indexOf(tag);
                  if (selIdx >= 0) this.selectedTags[selIdx] = result;
                  for (const s of schematicsStore.all) {
                    const li = s.labels.indexOf(tag);
                    if (li >= 0) s.labels[li] = result;
                  }
                  schematicsStore.tags[schematicsStore.tags.indexOf(tag)] = result;
                  schematicsStore.persist();
                  this.rebuildTags();
                  this.rebuildPane();
                  rebuild();
                }
              });
            }).size(40).tooltip(bundleGet('schematic.renametag')).row();
            b.button(Icon.trash, Styles.emptyi, 32, () => {
              showConfirm(bundleGet('confirm'), bundleGet('schematic.tagdelconfirm'), () => {
                const selIdx = this.selectedTags.indexOf(tag);
                if (selIdx >= 0) this.selectedTags.splice(selIdx, 1);
                for (const s of schematicsStore.all) {
                  const li = s.labels.indexOf(tag);
                  if (li >= 0) s.labels.splice(li, 1);
                }
                schematicsStore.tags.splice(schematicsStore.tags.indexOf(tag), 1);
                schematicsStore.persist();
                this.rebuildTags();
                this.rebuildPane();
                rebuild();
              });
            }).size(40).tooltip(bundleGet('save.delete'));
          }).fillY();

          p.add(next).minWidth(210).pad(4).row();
        }

        // new tag buttons
        p.table((t) => {
          t.left();
          t.defaults().fillX().height(TAGH).pad(2);
          const textCell = t.button(bundleGet('schematic.texttag'), Icon.add, () => this.showNewTag(() => {
            this.rebuildTags();
            rebuild();
          }));
          (textCell.get() as TextButton).getLabel().setWrap(false);
          (textCell.get() as TextButton).getLabelCell()?.padLeft(5);

          const iconCell = t.button(bundleGet('schematic.icontag'), Icon.add, () => this.showNewIconTag(() => {
            this.rebuildTags();
            rebuild();
          }));
          (iconCell.get() as TextButton).getLabel().setWrap(false);
          (iconCell.get() as TextButton).getLabelCell()?.padLeft(5);
        });
      };
      rebuild();
    }).scrollX(false);

    dialog.show();
  }

  /** SchematicsDialog.showNewTag(). */
  private showNewTag(result: (tag: string) => void): void {
    showTextInput(bundleGet('schematic.addtag'), '', '', (out) => {
      if (schematicsStore.tags.includes(out)) {
        showInfo(bundleGet('schematic.tagexists'));
      } else {
        schematicsStore.tags.push(out);
        schematicsStore.persist();
        this.rebuildTags();
        this.rebuildPane();
        result(out);
      }
    });
  }

  /** SchematicsDialog.showNewIconTag() — full-screen icon picker. */
  private showNewIconTag(cons: (tag: string) => void): void {
    const dialog = new Dialog('');
    dialog.closeOnBack();
    dialog.setFillParent(true);

    dialog.cont.pane((t) => {
      t.clearChildren();
      t.marginRight(19).marginLeft(12);
      t.defaults().size(48);

      const cols = Math.min(20, Math.trunc((Core.graphics?.width ?? 800) / Scl.sclx(52)));

      let i = 0;
      // Java iterates `accessibleIcons` (a curated subset) — the port iterates
      // every registered icon glyph (visually identical grid, uncured set)
      for (const [name, code] of Iconc.codes) {
        const out = String.fromCharCode(code);
        if (schematicsStore.tags.includes(out)) continue;
        void name;

        t.button(Icon.icons.get(name) ?? Icon.none, Styles.flati, ICON_MED, () => {
          this.tagsChanged();
          cons(out);
          dialog.hide();
        });

        if (++i % cols === 0) t.row();
      }
    }).scrollX(false);

    dialog.buttons.button(bundleGet('back'), Icon.left, () => dialog.hide()).size(210, 64);
    dialog.show();
  }

  /** tagsChanged() (Java L396-403) — rebuild + persist. */
  private tagsChanged(): void {
    this.rebuildTags();
    if (this.selectedTags.length > 0) this.rebuildPane();
  }
}

// ---------------------------------------------------------------------------
// SchematicInfoDialog (Java SchematicsDialog.SchematicInfoDialog)
// ---------------------------------------------------------------------------

class SchematicInfoDialog extends BaseDialog {
  constructor() {
    super('');
    this.setFillParent(true);
    this.addCloseListener();
  }

  /** SchematicInfoDialog.show(Schematic) (L782-842). */
  showSchematic(schem: Schematic, owner: SchematicsDialogImpl, rebuildPane: () => void): void {
    this.cont.clearChildren();
    this.title.setText(`[${bundleGet('schematic')}] ${schem.name()}`);

    const inner = new Table();

    const infoCell = inner.add(bundleFormat('schematic.info', [schem.width, schem.height, schem.tiles.length]));
    (infoCell.get() as Label).setColor(Color.lightGray);
    inner.row();

    // tags
    const tagsTable = new Table();
    inner.add(tagsTable).fillX().pad(6);
    inner.row();

    // preview
    inner.add(new SchematicImage(schem)).maxWidth(800).maxHeight(800).row();

    // requirements (Java: menu → plain lightgray amounts)
    const reqs = schem.requirements();
    if (reqs.length > 0) {
      inner.table((r) => {
        let i = 0;
        for (const stack of reqs) {
          const region = itemIconRegion(stack.item);
          r.image(region != null ? new TextureRegionDrawable(region) : Icon.none).left().size(ICON_MED);
          r.add(`[lightgray]${stack.amount}[]`).padLeft(2).left().padRight(4);

          if (++i % 4 === 0) r.row();
        }
      }).pad(6).row();
    }

    // power balance (Java L808-825)
    const cons = schem.powerConsumption() * 60;
    const prod = schem.powerProduction() * 60;
    if (cons !== 0 || prod !== 0) {
      inner.table((t) => {
        if (prod !== 0) {
          t.image(Icon.powerSmall).color(PAL_POWER_LIGHT).padRight(3);
          t.add(`+${autoFixed(prod)}`).color(PAL_POWER_LIGHT).left();
          if (cons !== 0) t.add().width(15);
        }
        if (cons !== 0) {
          t.image(Icon.powerSmall).color(PAL_REMOVE).padRight(3);
          t.add(`-${autoFixed(cons)}`).color(PAL_REMOVE).left();
        }
      }).row();
    }

    if (schem.description().length > 0) {
      inner.add(`[lightgray]${schem.description()}`)
        .wrap().padTop(20).growX().maxWidth(500).padLeft(8).padRight(8).row();
    }

    // tags row (needs the store + rebuild callback)
    buildSchematicTags(schem, tagsTable, true, rebuildPane);

    this.cont.pane((p) => {
      p.add(inner).growX();
    }).grow().scrollX(false).scrollY(true);

    this.buttons.clearChildren();
    this.buttons.defaults().size(210, 64);
    this.buttons.button(bundleGet('back'), Icon.left, () => this.hide());
    this.buttons.button(bundleGet('editor.export'), Icon.upload, () => owner.showExport(schem));
    this.buttons.button(bundleGet('edit'), Icon.edit, () => owner.showEdit(schem));

    this.show();
  }
}

let schematicsInstance: SchematicsDialogImpl | null = null;

/** The SchematicsDialog factory (ui.schematics — SchematicsDialog.java). */
export function schematicsDialog(): BaseDialog {
  if (schematicsInstance == null) schematicsInstance = new SchematicsDialogImpl();
  return schematicsInstance;
}

// ---------------------------------------------------------------------------
// G17 bridge for the input handler (InputHandler.showSchematicSave L1534-1561)
// ---------------------------------------------------------------------------
// inputhandler.ts needs the schematic store + info dialog for the "@schematic
// .add" save flow. These module functions are read at RUNTIME only (click
// callbacks), never at module init, so the inputhandler ⇄ dialogs-schematics
// import cycle is safe (same pattern as defense.ts ↔ inputhandler.ts).

/** Java schematics.add (Schematics.java L359). */
export function schematicsAdd(s: Schematic): void {
  schematicsStore.add(s);
}

/** Java schematics.all().find(name) — used by showSchematicSave's replace flow. */
export function schematicsFindByName(name: string): Schematic | null {
  return schematicsStore.findByName(name);
}

/** Java schematics.overwrite (Schematics.java L112-137). */
export function schematicsOverwrite(target: Schematic, last: Schematic): void {
  schematicsStore.overwrite(target, last);
}

/** Java ui.schematics.showInfo(s) (SchematicsDialog.java L216-218). */
export function schematicsShowInfo(s: Schematic): void {
  if (schematicsInstance == null) schematicsDialog();
  schematicsInstance!.showInfo(s);
}
