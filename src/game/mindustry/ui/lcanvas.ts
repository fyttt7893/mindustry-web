/**
 * lcanvas.ts — LCanvas visual statement editor (SHELL) + statement metadata.
 *
 * Java sources (Mindustry v159.7):
 *  - mindustry/logic/LCanvas.java L22-735 — the visual editor: DragLayout
 *    (drag-reorder, L193-411), StatementElem (category-tinted statement cards,
 *    L413-503), JumpButton/JumpCurve (drag-to-connect jump arrows,
 *    L544-734).
 *  - mindustry/logic/LCategory.java L11-55 — the 7 statement categories
 *    (name, Pal color, icon) + `lcategory.*` bundle keys.
 *  - mindustry/logic/LStatement.java L295-301 — `name()` = insertSpaces(
 *    simpleName minus "Statement"), `typeName()` = same without spaces.
 *  - mindustry/logic/LStatements.java — every statement's `category()`
 *    override (io / block / operation / control / unit / world).
 *  - mindustry/logic/LogicDialog.java L256-347 — showAddDialog palette
 *    layout (category headers, 3 buttons per row, per-category button colors).
 *
 * Shell status (batch 3): this renders READ-ONLY statement cards (category
 * tint + address index + jump destination, mirroring StatementElem's header)
 * plus a not-yet-implemented note. Drag-reorder, per-statement field UIs
 * (`LStatement.build`) and jump curves are NOT ported yet — code editing stays
 * in the Code view (dialogs-logic.ts). See agent-ctx/W10-A4b.md ## Remaining.
 *
 * This module also owns the statement metadata shared with the code editor:
 * display names, categories, palette tooltips and the LogicIO.allStatements
 * pairing used by the Add-instruction palette.
 */
import { Table } from '@/game/arc/scene/table';
import { Label } from '@/game/arc/scene/widgets';
import { Color } from '@/game/arc/graphics/color';
import type { Drawable, TextureRegionDrawable } from '@/game/arc/scene/drawable';
import { LAssembler } from '@/game/mindustry/logic/lparser';
import { JumpStatement, LStatement, allStatements, LogicIO } from '@/game/mindustry/logic/lexecutor';
import { Styles, Pal, atlasDrawable } from './styles';
import { Icon } from './icons';

// ---------------------------------------------------------------------------
// LCategory (LCategory.java L14-22)
// ---------------------------------------------------------------------------

export type LCategoryName = 'unknown' | 'io' | 'block' | 'operation' | 'control' | 'unit' | 'world';

export interface LCategoryDef {
  name: LCategoryName;
  /** Java Pal color (hex from Pal.java L124-129). */
  color: Color;
  /** Markup color name for [color] rich text (registerMindustryColors keys). */
  markup: string;
  icon: Drawable | null;
}

const categoryDefs: Record<LCategoryName, () => LCategoryDef> = {
  // unknown = new LCategory("unknown", Pal.darkishGray) — no icon
  unknown: () => ({ name: 'unknown', color: new Color().setHex('#4d4d4d'), markup: 'darkishGray', icon: null }),
  io: () => ({ name: 'io', color: new Color().setHex('#a08a8a'), markup: 'logicIo', icon: Icon.logicSmall }),
  block: () => ({ name: 'block', color: new Color().setHex('#d4816b'), markup: 'logicBlocks', icon: Icon.effectSmall }),
  operation: () => ({ name: 'operation', color: new Color().setHex('#877bad'), markup: 'logicOperations', icon: Icon.settingsSmall }),
  control: () => ({ name: 'control', color: new Color().setHex('#6bb2b2'), markup: 'logicControl', icon: Icon.rotateSmall }),
  unit: () => ({ name: 'unit', color: new Color().setHex('#c7b59d'), markup: 'logicUnits', icon: Icon.unitsSmall }),
  world: () => ({ name: 'world', color: new Color().setHex('#6b84d4'), markup: 'logicWorld', icon: Icon.terrainSmall }),
};

const categoryCache = new Map<LCategoryName, LCategoryDef>();

/** LCategory lookup (icons/colors resolved lazily — Icon loads with the atlas). */
export function categoryDef(name: LCategoryName): LCategoryDef {
  let def = categoryCache.get(name);
  if (def == null) {
    def = categoryDefs[name]();
    categoryCache.set(name, def);
  }
  return def;
}

// ---------------------------------------------------------------------------
// Statement metadata (LStatements.java categories + LStatement.name()/typeName())
// ---------------------------------------------------------------------------

export interface StatementDisplay {
  keyword: string;
  /** Java typeName() — class simple name minus "Statement" (LStatement.java L295-297). */
  typeName: string;
  /** Java name() — insertSpaces(typeName) (LStatement.java L299-301). */
  name: string;
  category: LCategoryName;
  /** Palette tooltip bundle key — Java LCanvas.tooltip("lst." + name()) (LogicDialog.java L336). */
  tooltipKey: string;
}

/** arc Strings.insertSpaces (arc/util/Strings.java L464-476). */
export function insertSpaces(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i);
    if (i > 0 && c >= 'A' && c <= 'Z') out += ' ';
    out += c;
  }
  return out;
}

/** keyword → {typeName, category} — categories from each statement's category() override in LStatements.java. */
const STATEMENT_META: Record<string, { typeName: string; category: LCategoryName }> = {
  noop: { typeName: 'Invalid', category: 'unknown' }, // filtered from the palette (LogicDialog.java L302)
  read: { typeName: 'Read', category: 'io' },
  write: { typeName: 'Write', category: 'io' },
  draw: { typeName: 'Draw', category: 'io' },
  print: { typeName: 'Print', category: 'io' },
  printchar: { typeName: 'PrintChar', category: 'io' },
  format: { typeName: 'Format', category: 'io' },
  drawflush: { typeName: 'DrawFlush', category: 'block' },
  printflush: { typeName: 'PrintFlush', category: 'block' },
  getlink: { typeName: 'GetLink', category: 'block' },
  control: { typeName: 'Control', category: 'block' },
  radar: { typeName: 'Radar', category: 'block' },
  sensor: { typeName: 'Sensor', category: 'block' },
  set: { typeName: 'Set', category: 'operation' },
  op: { typeName: 'Operation', category: 'operation' },
  select: { typeName: 'Select', category: 'operation' },
  lookup: { typeName: 'Lookup', category: 'operation' },
  packcolor: { typeName: 'PackColor', category: 'operation' },
  unpackcolor: { typeName: 'UnpackColor', category: 'operation' },
  wait: { typeName: 'Wait', category: 'control' },
  stop: { typeName: 'Stop', category: 'control' },
  end: { typeName: 'End', category: 'control' },
  jump: { typeName: 'Jump', category: 'control' },
  ubind: { typeName: 'UnitBind', category: 'unit' },
  ucontrol: { typeName: 'UnitControl', category: 'unit' },
  uradar: { typeName: 'UnitRadar', category: 'unit' },
  ulocate: { typeName: 'UnitLocate', category: 'unit' },
  query: { typeName: 'Query', category: 'world' },
  getblock: { typeName: 'GetBlock', category: 'world' },
  setblock: { typeName: 'SetBlock', category: 'world' },
  spawn: { typeName: 'SpawnUnit', category: 'world' },
  bullet: { typeName: 'SpawnBullet', category: 'world' },
  status: { typeName: 'ApplyStatus', category: 'world' },
  weathersense: { typeName: 'WeatherSense', category: 'world' },
  weatherset: { typeName: 'WeatherSet', category: 'world' },
  spawnwave: { typeName: 'SpawnWave', category: 'world' },
  setrule: { typeName: 'SetRule', category: 'world' },
  message: { typeName: 'FlushMessage', category: 'world' },
  cutscene: { typeName: 'Cutscene', category: 'world' },
  effect: { typeName: 'Effect', category: 'world' },
  explosion: { typeName: 'Explosion', category: 'world' },
  setrate: { typeName: 'SetRate', category: 'world' },
  fetch: { typeName: 'Fetch', category: 'world' },
  sync: { typeName: 'Sync', category: 'world' },
  clientdata: { typeName: 'ClientData', category: 'world' }, // hidden() (LStatements.java)
  getflag: { typeName: 'GetFlag', category: 'world' },
  setflag: { typeName: 'SetFlag', category: 'world' },
  setprop: { typeName: 'SetProp', category: 'world' },
  playsound: { typeName: 'PlaySound', category: 'world' },
  playmusic: { typeName: 'PlayMusic', category: 'world' },
  setmarker: { typeName: 'SetMarker', category: 'world' },
  makemarker: { typeName: 'MakeMarker', category: 'world' },
  localeprint: { typeName: 'LocalePrint', category: 'world' },
};

/** Metadata for an mlog keyword, or null for unknown keywords. */
export function statementDisplay(keyword: string): StatementDisplay | null {
  const meta = STATEMENT_META[keyword];
  if (meta == null) return null;
  return {
    keyword,
    typeName: meta.typeName,
    name: insertSpaces(meta.typeName),
    category: meta.category,
    tooltipKey: 'lst.' + meta.typeName.toLowerCase(),
  };
}

// ---------------------------------------------------------------------------
// Palette data (LogicDialog.showAddDialog — LogicIO.allStatements pairing)
// ---------------------------------------------------------------------------

export interface PaletteEntry {
  keyword: string;
  display: StatementDisplay;
  /** Fresh statement instance with default fields (Java `prov.get()`). */
  instance: LStatement;
}

/**
 * All palette-eligible statements in Java registration order
 * (LogicIO.allStatements — LogicDialog.java L300). The port's `allStatements()`
 * and `LogicIO.allKeywords()` both iterate the same insertion-ordered
 * registry, so zipping them pairs each instance with its keyword.
 */
export function paletteEntries(): PaletteEntry[] {
  const keywords = LogicIO.allKeywords();
  const statements = allStatements();
  const out: PaletteEntry[] = [];
  for (let i = 0; i < keywords.length && i < statements.length; i++) {
    const display = statementDisplay(keywords[i]);
    if (display == null) continue;
    out.push({ keyword: keywords[i], display, instance: statements[i] });
  }
  return out;
}

/** The written mlog form of a statement (default fields) — one line. */
export function writeStatementText(st: LStatement): string {
  return LAssembler.write([st]).split('\n')[0] ?? '';
}

// ---------------------------------------------------------------------------
// LCanvasShell — read-only statement card list (StatementElem shell)
// ---------------------------------------------------------------------------

/**
 * The visual canvas view of the logic dialog. Java LCanvas is a full
 * drag-and-drop statement editor; this shell renders the statement cards
 * (category-tinted, indexed, jump destinations) read-only while field
 * editing remains in the Code view.
 */
export class LCanvasShell extends Table {
  /** Java LCanvas.privileged — gates which statements parse (LCanvas.java L38, L147). */
  privileged = false;
  private cards: Table | null = null;

  constructor() {
    super();
    this.top().left();

    // shell note (no Java counterpart — placeholder until LCanvas is finished)
    this.table((t) => {
      t.background(Styles.black6);
      t.add('Visual canvas editing is not available yet. Switch to the Code view to edit instructions.')
        .color(Color.lightGray).width(520).wrap().pad(8).left();
    }).growX().pad(6).padBottom(4).row();

    this.pane((p) => {
      this.cards = p;
      p.top().left();
    }).grow();
  }

  /** Java LCanvas.load (LCanvas.java L144-159): parse + rebuild the cards. */
  load(code: string): void {
    const cards = this.cards;
    if (cards == null) return;
    cards.clearChildren();
    cards.top().left();

    let statements: LStatement[] = [];
    try {
      // the parser truncates at LExecutor.maxInstructions (LParser.parse)
      statements = LAssembler.read(code, this.privileged);
    } catch (e) {
      // Java LogicDialog.show L357-362: log + fall back to empty
      console.error('LCanvas shell: failed to parse processor code', e);
      statements = [];
    }

    if (statements.length === 0) {
      cards.add('No instructions.').color(Color.lightGray).pad(10).left().row();
      return;
    }

    const whitePane = atlasDrawable('whiteui') as TextureRegionDrawable | null;

    statements.forEach((st, i) => {
      const text = writeStatementText(st);
      const keyword = text.split(' ')[0] ?? '';
      const display = statementDisplay(keyword);
      const def = categoryDef(display?.category ?? 'unknown');

      // Java StatementElem L422-423: background(Tex.whitePane) + category
      // color (the card body is dimmed like StatementElem's 0.3-black overlay,
      // LCanvas.java L536-538)
      cards.table((c) => {
        c.top().left();
        if (whitePane != null) c.background(whitePane.tint(def.color.cpy().mulFloat(0.35)));
        c.margin(4);

        // header strip (StatementElem L427-450): name + jump dest + address
        c.table((h) => {
          if (whitePane != null) h.background(whitePane.tint(def.color));
          h.margin(6);
          h.add(new Label(display?.name ?? keyword, Styles.outlineLabel)).color(def.color).padRight(8).left();
          h.add().growX();
          if (st instanceof JumpStatement) {
            // JumpButton shell — the destination statement index
            h.add(`→ ${st.destIndex}`).color(Pal.accent).padRight(8);
          }
          h.add(new Label(String(i), Styles.outlineLabel)).color(def.color);
        }).growX().height(38).padBottom(4);

        c.row();

        // body (StatementElem L495-500 st.build(t)) — shell: the mlog text
        c.add(new Label(text)).color(Color.lightGray).padLeft(6).left().growX();
      }).growX().padBottom(10).row();
    });
  }
}
