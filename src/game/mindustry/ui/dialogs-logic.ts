/**
 * dialogs-logic.ts — the processor code editor.
 *
 * Java source: mindustry/logic/LogicDialog.java (v159.7, 371 lines) opened by
 * LogicBuild.showEditDialog (world/blocks/logic/LogicBlock.java L745-762):
 * `ui.logic.show(code, executor, privileged, code -> { compress → configure })`.
 *
 * Batch-3 polish on top of A4a's functional plain-code variant:
 *   - syntax highlighting: each code line renders as a rich-text Label with
 *     per-token `[color]` markup (arc Font markup — the port's Label/Font
 *     parse markup tags); token classes come from a lightweight mlog lexer
 *     (LParser token/comment/string classification), colors from the Java
 *     dialog's own palette (LogicDialog.typeColor L75-87: number=Pal.place,
 *     string=Pal.ammo, content=Pal.logicOperations) with the keyword colored
 *     by the statement's LCategory (LCanvas StatementElem L434). Clicking a
 *     line swaps in a plain TextField (edit), losing focus swaps back.
 *   - Add-instruction palette (Java L245-247 button + showAddDialog L256-347):
 *     all statements from the port's registry (LogicIO.allStatements
 *     equivalent), filtered by privilege/hidden/search, grouped by LCategory
 *     with icons, inserting the default statement at the cursor line.
 *     shift+enter opens it too (Java L61-66).
 *   - the Vars button relabels to @logic.globals when there is nothing to
 *     inspect (Java L237-243).
 *   - Code/Canvas view toggle: the Canvas view is the LCanvas SHELL
 *     (ui/lcanvas.ts — read-only statement cards); the full visual editor is
 *     future work (see agent-ctx/W10-A4b.md).
 *
 * Kept from A4a:
 *   - bottom button bar 1:1 with Java setup() (LogicDialog.java L102-250):
 *     Back, Edit (Export menu: rename-tag / clear / copy / import / restart),
 *     Variables (live variable inspector, Java L165-241), Add.
 *   - closing the dialog applies edited code through the exact Java consumer
 *     path: compress(code, relativeConnections()) → length check against
 *     maxCompressedLen → configure(bytes) (LogicBlock.java L750-760), with the
 *     `forceEditor` state.rules.editor hack (used by MapProcessorsDialog).
 *   - accessible() gating is NOT re-checked here: Java opens this dialog even
 *     for locked processors and lets the byte[] config handler reject the
 *     result (LogicBlock.java L65-69) — mirrored by logicblocks.ts logicConfig.
 *   - shouldPause = true (LogicDialog.java L42) → BaseDialog pause semantics
 *     (mindustry/ui/dialogs/BaseDialog.java L24-37: pause on shown, resume on
 *     hidden unless it was already paused).
 */
import Core from '@/game/core';
import { Time } from '@/game/arc/util/time';
import { Table } from '@/game/arc/scene/table';
import { BaseDialog } from '@/game/arc/scene/dialog';
import { TextField, Label, TextButtonStyle } from '@/game/arc/scene/widgets';
import type { Button, ImageButtonStyle } from '@/game/arc/scene/widgets';
import { KeyCode } from '@/game/arc/input/input';
import { requestText } from '@/game/platform/textinput';
import { Color } from '@/game/arc/graphics/color';
import { state, State } from '@/game/mindustry/core/state';
import { Team } from '@/game/mindustry/core/teams';
import { UI, addTextIconButton } from '@/game/mindustry/ui/ui';
import { Styles, Pal, outlineFont, atlasDrawable } from './styles';
import { Icon } from './icons';
import {
  LogicBuild,
  compressProcessorConfig,
  maxCompressedLen,
  maxLogicNameLength,
  setLogicEditorOpener,
} from '@/game/mindustry/world/blocks/logicblocks';
import { LExecutor, InvalidStatement } from '@/game/mindustry/logic/lexecutor';
import type { LVar } from '@/game/mindustry/logic/logic';
import {
  LCanvasShell,
  categoryDef,
  paletteEntries,
  statementDisplay,
  writeStatementText,
} from './lcanvas';
import type { PaletteEntry, LCategoryName } from './lcanvas';

function bundleGet(key: string, def?: string): string {
  const b = Core.bundle;
  if (b == null) return def ?? key;
  if (b.has(key)) return b.get(key);
  return def ?? key;
}

/** Java Pal entries used by typeColor (LogicDialog.java L58-67 / Pal.java). */
const palPlace = new Color().setHex('#6335f8');
const palAmmo = new Color().setHex('#ff8947');
const palLogicOperations = new Color().setHex('#877bad');
const palLogicBlocks = new Color().setHex('#d4816b');
const palLogicUnits = new Color().setHex('#c7b59d');
const palLogicIo = new Color().setHex('#a08a8a');

/**
 * Java PrintI.toString (LExecutor.java L1074-1085): null → "null", String →
 * itself, MappableContent → name, Content → "[content]", Building →
 * block.name, Unit → type.name, Team/Enum → name, else "[object]".
 */
function printToString(obj: unknown): string {
  if (obj == null) return 'null';
  if (typeof obj === 'string') return obj;
  const c = obj as { contentType?: number; name?: unknown };
  if (typeof c.contentType === 'number') {
    return typeof c.name === 'string' ? c.name : '[content]';
  }
  const b = obj as { block?: { name?: unknown } };
  if (b.block != null && typeof b.block.name === 'string') return b.block.name;
  const u = obj as { type?: { name?: unknown } };
  if (u.type != null && typeof u.type.name === 'string') return u.type.name;
  if (obj instanceof Team) return obj.name;
  const e = obj as { name?: unknown };
  if (typeof e.name === 'string') return e.name; // Enum (LAccess …)
  return '[object]';
}

/** Java LogicDialog.typeName (L69-86). */
function typeName(s: LVar): string {
  if (!s.isobj) return 'number';
  if (s.objval == null) return 'null';
  if (typeof s.objval === 'string') return 'string';
  if (typeof (s.objval as { contentType?: number }).contentType === 'number') return 'content';
  if ((s.objval as { block?: unknown }).block != null) return 'building';
  if ((s.objval as { type?: unknown }).type != null) return 'unit';
  if (s.objval instanceof Team) return 'team';
  return 'enum';
}

/** Java LogicDialog.typeColor (L58-67) — writes into `color` and returns it. */
function typeColor(s: LVar, color: Color): Color {
  if (!s.isobj) return color.setc(palPlace);
  if (s.objval == null) return color.setc(Color.darkGray);
  if (typeof s.objval === 'string') return color.setc(palAmmo);
  if (typeof (s.objval as { contentType?: number }).contentType === 'number') return color.setc(palLogicOperations);
  if ((s.objval as { block?: unknown }).block != null) return color.setc(palLogicBlocks);
  if ((s.objval as { type?: unknown }).type != null) return color.setc(palLogicUnits);
  if (s.objval instanceof Team) return color.setc(palLogicUnits);
  return color.setc(palLogicIo);
}

/** ui.showErrorMessage — modal with the message + OK (dialogs.ts shape). */
function showErrorMessage(message: string): void {
  const dialog = new BaseDialog(bundleGet('error', 'Error'));
  dialog.setFillParent(false);
  dialog.cont.add(message).width(420).wrap().pad(10);
  dialog.buttons.button(bundleGet('ok', 'OK'), () => dialog.hide()).size(130, 60);
  dialog.closeOnBack();
  dialog.show();
}

/** ui.showTextInput (title, text, maxLen, def, cons) — dialogs.ts shape.
 *  W22-M1 (Issue 3): touch devices go through the browser-native prompt
 *  FIRST (Java mobile branch, UI.java L310-322 — Core.input.getTextInput); the
 *  modal below stays the desktop branch (L323-355). */
function showTextInput(titleText: string, text: string, textLength: number, def: string, confirmed: (t: string) => void): void {
  if (requestText({
    title: titleText,
    message: text,
    text: def,
    maxLength: textLength,
  }, confirmed)) {
    return;
  }
  const dialog = new BaseDialog(titleText);
  dialog.setFillParent(false);
  dialog.cont.add(text).pad(6);
  dialog.cont.row();
  const field = dialog.cont.field(def, () => {}).size(340, 54).get();
  field.setMaxLength(textLength);
  dialog.cont.row();
  dialog.buttons.button(bundleGet('ok', 'OK'), () => {
    dialog.hide();
    confirmed(field.getText());
  }).size(130, 60);
  dialog.closeOnBack();
  dialog.show();
}

// ---------------------------------------------------------------------------
// Syntax highlighting — lightweight mlog lexer
// (token/comment/string split mirrors LParser.java L61-148; token colors use
// the Java dialog's own palette — LogicDialog.typeColor L75-87 for values and
// LCanvas StatementElem L434 category colors for statement keywords)
// ---------------------------------------------------------------------------

type TokClass = 'keyword' | 'label' | 'comment' | 'string' | 'number' | 'access' | 'plain' | 'unknown';

interface MlogTok { text: string; cls: TokClass; }

/** number literals incl. hex/binary prefixes and %colors (LAssembler.parseDouble, lparser.ts parseDouble). */
function isNumberTok(text: string): boolean {
  return /^[+-]?[0-9]/.test(text) || text.startsWith('%');
}

/** Splits one code line into tokens (LParser.token / string / comment). */
function lexMlogLine(line: string): MlogTok[] {
  const toks: MlogTok[] = [];
  let i = 0;
  let first = true;
  while (i < line.length) {
    const c = line.charAt(i);
    if (c === '#') {
      // comment runs to end of line (LParser.comment L61-64)
      toks.push({ text: line.substring(i), cls: 'comment' });
      break;
    }
    if (c === ' ' || c === '\t') {
      let j = i;
      while (j < line.length && (line.charAt(j) === ' ' || line.charAt(j) === '\t')) j++;
      toks.push({ text: line.substring(i, j), cls: 'plain' });
      i = j;
      continue;
    }
    if (c === '"') {
      // quoted string, quotes included (LParser.string L70-94)
      let j = i + 1;
      while (j < line.length && line.charAt(j) !== '"') j++;
      if (j < line.length) j++;
      toks.push({ text: line.substring(i, j), cls: 'string' });
      i = j;
      first = false;
      continue;
    }
    let j = i;
    while (j < line.length) {
      const cj = line.charAt(j);
      if (cj === ' ' || cj === '\t' || cj === '#') break;
      j++;
    }
    const text = line.substring(i, j);
    let cls: TokClass;
    if (first) {
      // statement keyword (colored by LCategory, like the Java statement name
      // label), jump label, or unknown/invalid statement
      if (text.length > 1 && text.endsWith(':')) cls = 'label'; // LParser L165-173
      else if (statementDisplay(text) != null) cls = 'keyword';
      else cls = 'unknown';
      first = false;
    } else if (text.startsWith('@')) {
      cls = 'access'; // @copper / @counter accessor (content constant)
    } else if (isNumberTok(text)) {
      cls = 'number';
    } else {
      cls = 'plain';
    }
    toks.push({ text, cls });
    i = j;
  }
  return toks;
}

/** Markup color names are registered by registerMindustryColors (font.ts). */
function classMarkup(cls: TokClass, keyword: string | null): string {
  switch (cls) {
    case 'keyword': {
      const disp = keyword != null ? statementDisplay(keyword) : null;
      return disp != null ? categoryDef(disp.category).markup : 'white';
    }
    case 'label': return 'accent';
    case 'comment': return 'gray';
    case 'string': return 'ammo'; // Java typeColor: String → Pal.ammo
    case 'number': return 'place'; // Java typeColor: number → Pal.place
    case 'access': return 'logicOperations'; // Java typeColor: Content → Pal.logicOperations
    case 'unknown': return 'darkishGray';
    default: return 'white';
  }
}

/** '[' is escaped as '[[' (arc font markup escape). */
function escapeMarkup(text: string): string {
  return text.replace(/\[/g, '[[');
}

/** Renders one code line as [color]-marked-up rich text; ' ' when empty. */
function highlightLine(line: string): string {
  const toks = lexMlogLine(line);
  if (toks.length === 0) return ' ';
  let out = '';
  for (const t of toks) {
    out += `[${classMarkup(t.cls, t.cls === 'keyword' ? t.text : null)}]${escapeMarkup(t.text)}`;
  }
  return out + '[]';
}

/** Line-number color = the statement's LCategory color (Java StatementElem addressLabel, LCanvas.java L437). */
function lineCategoryColor(line: string): Color {
  const first = line.trim().split(/[\s#]/)[0] ?? '';
  if (first.length === 0 || (first.length > 1 && first.endsWith(':'))) return Color.lightGray;
  const disp = statementDisplay(first);
  return disp != null ? categoryDef(disp.category).color : Pal.darkishGray;
}

/**
 * TextField with palette hotkeys. Java LogicDialog listens for shift+enter on
 * the dialog itself (L61-66); in this port browser keys go to the hidden DOM
 * input while a field is focused (widgets.ts hiddenKeyDown), so the hook
 * lives on the field. onEnter is the search-field "add first match" key
 * (Java L283-288).
 */
class LogicTextField extends TextField {
  onShiftEnter: (() => void) | null = null;
  onEnter: (() => void) | null = null;

  protected hiddenKeyDown(ev: KeyboardEvent): void {
    if (ev.key === 'Enter') {
      if (ev.shiftKey && this.onShiftEnter != null) {
        ev.preventDefault();
        this.onShiftEnter();
        return;
      }
      if (!ev.shiftKey && this.onEnter != null) {
        ev.preventDefault();
        this.onEnter();
        return;
      }
    }
    super.hiddenKeyDown(ev);
  }
}

// ---------------------------------------------------------------------------
// LogicDialog
// ---------------------------------------------------------------------------

type LogicView = 'code' | 'canvas';

class LogicDialogImpl extends BaseDialog {
  private build: LogicBuild | null = null;
  private originalCode = '';
  private forceEditor = false;
  /** Java forceRestart — apply the (possibly unchanged) code on close (L299). */
  private forceRestart = false;
  /** Java `privileged` (LogicDialog.java L31, set by show L351). */
  private privilegedFlag = false;
  private lines: string[] = [''];
  /** the per-line editor table inside the scroll pane (NOT Table.rows). */
  private codeRows: Table | null = null;
  /** content sub-table of each code row (label/field swap target). */
  private rowContents: Table[] = [];
  /** the row currently being edited (-1 = none). */
  private editedIndex = -1;
  /** BaseDialog.wasPaused — don't resume a game the user paused (BaseDialog.java L26-32). */
  private wasPaused = false;
  /** Code/Canvas view state (port affordance for the LCanvas shell). */
  private view: LogicView = 'code';
  private viewTable: Table | null = null;
  private readonly canvasShell = new LCanvasShell();
  private codeToggleBtn: Button | null = null;
  private canvasToggleBtn: Button | null = null;

  constructor() {
    super(bundleGet('logic', 'Logic'));

    // Java shouldPause = true (LogicDialog.java L42) → BaseDialog.java L24-37:
    // pause on shown (remembering whether it was already paused), resume on
    // hidden only if the dialog itself paused the game.
    this.shown(() => {
      if (state.isGame) {
        this.wasPaused = state.isPaused;
        state.set(State.paused);
      }
    });
    this.hidden(() => {
      if (state.isGame && !this.wasPaused) state.set(State.playing);
      this.applyIfChanged();
    });

    this.addCloseListener();

    // show the add-instruction palette on shift+enter (Java L61-66; also
    // available from any code row via LogicTextField.onShiftEnter)
    this.keyDown(KeyCode.enter, () => {
      if (Core.input?.shift()) this.showAddDialog(-1);
    });

    // layout: view toggle + canvas area + button bar (Java L52-56, L68-72)
    this.cont.top().left();
    this.cont.table((t) => {
      t.left();
      this.codeToggleBtn = t.button('Code', Styles.flatTogglet as TextButtonStyle, () => this.setView('code'))
        .size(90, 40).get();
      this.canvasToggleBtn = t.button('Canvas', Styles.flatTogglet as TextButtonStyle, () => this.setView('canvas'))
        .size(110, 40).padLeft(6).get();
    }).growX().padTop(6).padLeft(8).row();

    this.cont.table((t) => {
      this.viewTable = t;
    }).grow();

    this.setupButtons();
  }

  /** Java setup() button bar (LogicDialog.java L102-250). */
  private setupButtons(): void {
    this.buttons.defaults().size(160, 64);
    this.buttons.button(bundleGet('back', 'Back'), Icon.left, () => this.hide());

    this.buttons.button(bundleGet('edit', 'Edit'), Icon.edit, () => this.showEditMenu());

    const varsCell = this.buttons.button(bundleGet('variables', 'Vars'), Icon.menu, () => this.showVariables());
    // Java L237-243: the label switches to @logic.globals when there are no
    // executor variables to inspect (e.g. in the menu).
    varsCell.update((b) => {
      b.setText(this.shouldShowVariables()
        ? bundleGet('variables', 'Vars')
        : bundleGet('logic.globals', 'Built-in Variables'));
    });

    // Java L245-247: @add — the statement palette; disabled when the
    // processor is at LExecutor.maxInstructions statements.
    this.buttons.button(bundleGet('add', 'Add...'), Icon.add, () => {
      this.showAddDialog(this.editedIndex >= 0 ? this.editedIndex + 1 : -1);
    }).disabled(() => this.statementCount() >= LExecutor.maxInstructions);
  }

  /** Java show(...) (LogicDialog.java L349-369). */
  showFor(build: LogicBuild, forceEditor: boolean): void {
    this.build = build;
    this.forceEditor = forceEditor;
    this.forceRestart = false;
    this.privilegedFlag = build.privilegedBlock;
    this.canvasShell.privileged = this.privilegedFlag;
    this.originalCode = build.code;
    this.setLines(build.code);
    this.setView('code');
    this.show();
  }

  /** Java shouldShowVariables() (LogicDialog.java L252-254). */
  private shouldShowVariables(): boolean {
    return this.build != null && this.build.executor.vars.length > 0 && !state.isMenu;
  }

  /** Java: canvas.statements.getChildren().size — approximated by non-empty lines. */
  private statementCount(): number {
    let n = 0;
    for (const l of this.lines) {
      if (l.trim().length > 0) n++;
    }
    return n;
  }

  // ---------------------------------------------------------------------------
  // view switching (Code ⇄ Canvas shell)
  // ---------------------------------------------------------------------------

  private setView(view: LogicView): void {
    this.view = view;
    const t = this.viewTable;
    if (t == null) return;
    t.clearChildren();
    if (view === 'code') {
      t.top().left();
      t.pane((p) => {
        this.codeRows = p;
      }).grow();
      this.rebuildRows();
    } else {
      t.top().left();
      this.canvasShell.load(this.currentCode());
      t.add(this.canvasShell).grow();
    }
    this.codeToggleBtn?.setChecked(view === 'code');
    this.canvasToggleBtn?.setChecked(view === 'canvas');
  }

  // ---------------------------------------------------------------------------
  // code rows (syntax-highlighted labels, click-to-edit)
  // ---------------------------------------------------------------------------

  /** canvas.load(code) equivalent for the plain-text editor. */
  private setLines(code: string): void {
    this.lines = code.length === 0 ? [''] : code.split('\n');
  }

  /** canvas.save() equivalent — also splits newlines pasted into single rows. */
  private currentCode(): string {
    const out: string[] = [];
    for (const l of this.lines) {
      for (const part of l.split(/\r?\n/)) out.push(part);
    }
    return out.join('\n');
  }

  /** Rebuilds the per-line editor rows. */
  private rebuildRows(): void {
    const rows = this.codeRows;
    if (rows == null) return;
    this.editedIndex = -1;
    this.rowContents = [];
    // drop a possibly-focused stale row field — its hidden DOM input would
    // otherwise keep receiving keystrokes after the field is detached
    const scene = Core.scene;
    if (scene != null && scene.getKeyboardFocus() instanceof TextField) {
      scene.setKeyboardFocus(null);
    }
    rows.clearChildren();
    rows.top().left();

    rows.table((head) => {
      head.add('').width(30); // line-number column
      head.add(bundleGet('editor.worldprocessors.code', 'Code:')).color(Color.lightGray).growX().left().padBottom(6);
      head.add().width(64); // + / × columns
    }).growX().padTop(6).row();

    for (let i = 0; i < this.lines.length; i++) {
      const index = i;
      rows.table((row) => {
        // line number, colored by statement category (Java addressLabel,
        // LCanvas.java L437) — clicking it edits the line
        const numCell = row.add(new Label(String(index + 1))).width(30).top().padTop(14)
          .color(lineCategoryColor(this.lines[index]));
        numCell.get()?.clicked(() => this.startRowEdit(index));

        const content = new Table();
        this.rowContents[index] = content;
        row.add(content).growX().height(44).padRight(6);
        content.clicked(() => this.startRowEdit(index));
        this.renderRowContent(content, index);

        // × — remove this line (min 1 row, Java clear keeps an empty canvas)
        row.button(Icon.cancel, Styles.cleari as ImageButtonStyle, 24, () => {
          if (this.lines.length > 1) this.lines.splice(index, 1);
          else this.lines[index] = '';
          this.rebuildRows();
        }).size(30).padRight(2);

        // + — insert an empty line below and edit it
        row.button(Icon.add, Styles.cleari as ImageButtonStyle, 24, () => {
          this.lines.splice(index + 1, 0, '');
          this.rebuildRows();
          this.focusRow(index + 1);
        }).size(30);
      }).growX().padBottom(2).row();
    }
  }

  /**
   * Renders one row's content: the syntax-highlighted rich-text Label, or the
   * plain editing TextField while this row is active.
   */
  private renderRowContent(content: Table, index: number): void {
    content.clearChildren();
    if (index === this.editedIndex) {
      const field = new LogicTextField(this.lines[index]);
      field.setMessageText(' ');
      field.changed(() => {
        this.lines[index] = field.getText();
      });
      // Java LogicDialog L61-66: shift+enter opens the add-instruction palette
      // (here: insert below the edited line — the per-statement + equivalent,
      // LCanvas.java L440-441)
      field.onShiftEnter = () => this.showAddDialog(index + 1);
      field.update(() => {
        // focus lost (Enter commits via blur, Escape, clicking elsewhere) →
        // swap back to the highlighted view
        if (Core.scene != null && Core.scene.getKeyboardFocus() !== field && this.editedIndex === index) {
          this.editedIndex = -1;
          this.renderRowContent(content, index);
        }
      });
      content.add(field).growX().height(44);
      field.setCursorPosition(field.getText().length);
      Core.scene?.setKeyboardFocus(field);
    } else {
      const label = new Label(highlightLine(this.lines[index]));
      label.clicked(() => this.startRowEdit(index));
      content.add(label).growX().height(44);
    }
  }

  /** Puts a row into edit mode (swapping out its highlighted label). */
  private startRowEdit(index: number): void {
    if (this.editedIndex === index) return;
    const prev = this.editedIndex;
    this.editedIndex = index;
    if (prev >= 0 && this.rowContents[prev] != null) {
      this.renderRowContent(this.rowContents[prev], prev);
    }
    const content = this.rowContents[index];
    if (content != null) this.renderRowContent(content, index);
  }

  private focusRow(index: number): void {
    this.startRowEdit(index);
  }

  // ---------------------------------------------------------------------------
  // add-instruction palette (Java showAddDialog, LogicDialog.java L256-347)
  // ---------------------------------------------------------------------------

  /** Inserts a fresh default-field statement as a code line. */
  private insertStatementEntry(entry: PaletteEntry, insertAt: number): void {
    const at = Math.min(Math.max(insertAt, 0), this.lines.length);
    this.lines.splice(at, 0, writeStatementText(entry.instance));
    this.rebuildRows();
    this.focusRow(at);
  }

  private showAddDialog(position = -1): void {
    // Java L285/L334: position -1 appends after the last statement
    const insertAt = position === -1 ? this.lines.length : position;
    const dialog = new BaseDialog(bundleGet('add', 'Add...'));
    dialog.setFillParent(false);

    const searchText = { value: '' };
    let matched: PaletteEntry | null = null;
    let rebuild: () => void = () => {};

    dialog.cont.table((table) => {
      table.background(Styles.black6); // Java Tex.button (same as the export menu)
      table.top().left();

      // search row (Java L269-290): zoom icon + field; enter adds the first match
      table.table((s) => {
        s.image(Icon.zoom).padRight(8);
        const search = new LogicTextField('');
        search.setMessageText(bundleGet('players.search', 'search'));
        search.changed(() => {
          searchText.value = search.getText();
          rebuild();
        });
        search.onEnter = () => {
          if (searchText.value.length > 0 && matched != null) {
            this.insertStatementEntry(matched, insertAt);
            dialog.hide();
          }
        };
        s.add(search).growX().height(44);
        // Java L281: focus the search field (desktop)
        Core.app?.post(() => search.requestKeyboard());
      }).growX().padBottom(4).row();

      table.pane((t) => {
        t.top().left();
        rebuild = () => {
          t.clearChildren();
          const text = searchText.value.toLowerCase();
          matched = null;
          const catTables = new Map<LCategoryName, Table>();
          const whiteui = atlasDrawable('whiteui');

          for (const entry of paletteEntries()) {
            const st = entry.instance;
            // Java L300-304: skip invalid/hidden statements, privilege
            // mismatches, non-matching search text and (without
            // rules.logicUnitControl) unit statements.
            if (st instanceof InvalidStatement || st.hidden() ||
              (st.privileged() && !this.privilegedFlag) ||
              (st.nonPrivileged() && this.privilegedFlag)) continue;
            if (text.length > 0 && !entry.display.name.toLowerCase().includes(text) &&
              !entry.display.typeName.toLowerCase().includes(text)) continue;
            if (!this.privilegedFlag && !state.rules.logicUnitControl &&
              entry.display.category === 'unit') continue;

            if (matched == null) matched = entry;

            let cat = catTables.get(entry.display.category);
            if (cat == null) {
              const def = categoryDef(entry.display.category);
              // category header (Java L313-319): icon + localized name + rule
              t.table((s) => {
                if (def.icon != null) s.image(def.icon, Pal.darkishGray).left().size(15).padRight(10);
                s.add(bundleGet(`lcategory.${def.name}`, def.name)).color(Pal.darkishGray).left()
                  .tooltip(bundleGet(`lcategory.${def.name}.description`));
                if (whiteui != null) s.image(whiteui, Pal.darkishGray).left().height(5).growX().padLeft(10);
              }).growX().pad(5).padTop(10);
              t.row();

              cat = t.table((c) => {
                c.top().left();
              }).name(def.name).top().left().growX().fillY().get();
              catTables.set(entry.display.category, cat);
              t.row();
            }

            // Java L329-336: flatt button, category font color, outline font,
            // lst.<name> tooltip, 130x50, three per row
            const def = categoryDef(entry.display.category);
            const style = TextButtonStyle.from(Styles.flatt as TextButtonStyle);
            style.fontColor = def.color;
            style.font = outlineFont();
            const btn = cat.button(entry.display.name, style, () => {
              this.insertStatementEntry(entry, insertAt);
              dialog.hide();
            }).size(130, 50).top().left().get();
            if (btn != null && Core.bundle != null && Core.bundle.has(entry.display.tooltipKey)) {
              btn.tooltipText = Core.bundle.get(entry.display.tooltipKey);
            }
            if (cat.getChildren().length % 3 === 0) cat.row();
          }
        };
        rebuild();
      }).grow();
    }).fill().maxHeight((Core.graphics?.height ?? 600) * 0.8);

    dialog.addCloseButton();
    dialog.show();
  }

  // ---------------------------------------------------------------------------
  // edit / variables menus
  // ---------------------------------------------------------------------------

  /** Java @edit export menu (LogicDialog.java L107-158). */
  private showEditMenu(): void {
    const build = this.build;
    const dialog = new BaseDialog(bundleGet('editor.export', 'Export...'));
    dialog.setFillParent(false);
    dialog.cont.pane((p) => {
      p.margin(10);
      p.table((t) => {
        t.background(Styles.black6);
        const style = Styles.flatt as TextButtonStyle;
        t.defaults().size(280, 60).left();

        // world-processor display name (Java L115-126: privileged && build &&
        // !ui.editor.isShown()).
        if (build != null && build.privilegedBlock) {
          addTextIconButton(t, bundleGet('editor.worldprocessors.editname', 'Edit Name'), Icon.edit, style, 32, () => {
            showTextInput('', bundleGet('editor.name', 'Name:'), maxLogicNameLength, build.tag ?? '', (tag) => {
              // Java L118-122: executor.build.configure(tag) + tag= for
              // privilege shenanigans
              build.configure(tag);
              build.tag = tag;
            });
            dialog.hide();
          }).marginLeft(12).row();
        }

        addTextIconButton(t, bundleGet('clear', 'Clear'), Icon.cancel, style, 32, () => {
          dialog.hide();
          UI.showConfirm('', bundleGet('logic.clear.confirm', 'Are you sure you want to clear all code from this processor?'), () => {
            this.setLines('');
            this.rebuildRows();
          });
        }).marginLeft(12).row();

        addTextIconButton(t, bundleGet('copy.clipboard', 'Copy to Clipboard'), Icon.copy, style, 32, () => {
          dialog.hide();
          Core.app?.setClipboard(this.currentCode());
        }).marginLeft(12).row();

        addTextIconButton(t, bundleGet('load.clipboard', 'Load from Clipboard'), Icon.download, style, 32, () => {
          dialog.hide();
          const app = Core.app;
          if (app != null) {
            void app.getClipboard().then((clip) => {
              this.setLines(clip.replace(/\r\n/g, '\n'));
              this.rebuildRows();
            }).catch(() => { /* clipboard unavailable */ });
          }
        }).marginLeft(12).row();

        addTextIconButton(t, bundleGet('logic.restart', 'Restart'), Icon.refresh, style, 32, () => {
          this.forceRestart = true;
          dialog.hide();
          this.hide();
        }).marginLeft(12);
      });
    });
    dialog.addCloseButton();
    dialog.show();
  }

  /** Java @variables inspector (LogicDialog.java L162-243). */
  private showVariables(): void {
    const build = this.build;
    // Java shouldShowVariables() (L252-254): executor != null && vars > 0 &&
    // !state.isMenu(); otherwise Java shows the GlobalVarsDialog (not ported).
    if (build == null || !this.shouldShowVariables()) {
      UI.showInfoToast(bundleGet('logic.novars', 'No variables.'), 3);
      return;
    }

    const dialog = new BaseDialog(bundleGet('variables', 'Vars'));
    // Java unpauses while this dialog is shown so values animate (L169-180).
    dialog.shown(() => {
      if (!state.isMenu) state.set(State.playing);
    });
    dialog.hidden(() => {
      if (!state.isMenu) state.set(State.paused);
    });

    dialog.cont.pane((p) => {
      p.margin(10).marginRight(16);
      p.table((t) => {
        t.defaults().fillX().height(45);
        for (const s of build.executor.vars) {
          if (s.constant) continue;

          t.add(` ${s.name} `).color(Pal.accent).left().padRight(4).growX();

          // live value — Java refreshes every 15 ticks with a color flash
          const label = new Label('', Styles.outlineLabel);
          const counter = { t: -1 };
          const flash = { t: 0 };
          label.update(() => {
            if (counter.t < 0 || (counter.t += Time.delta) >= 15) {
              const text = s.isobj
                ? printToString(s.objval)
                : Math.abs(s.numval - Math.round(s.numval)) < 0.00001
                  ? String(Math.round(s.numval))
                  : String(s.numval);
              if (label.getText() !== text) {
                label.setText(text);
                if (counter.t >= 0) flash.t = 12; // Actions.color(accent) flash
              }
              counter.t = 0;
            }
            if (flash.t > 0) {
              flash.t -= Time.delta;
              label.setColor(flash.t > 0 ? Pal.accent : Color.white);
            }
          });
          t.add(label).padLeft(4).padRight(4).width(200).left();

          const typeLabel = new Label(() => ` ${typeName(s)} `, Styles.outlineLabel);
          typeLabel.setColor(typeColor(s, new Color()));
          t.add(typeLabel).minWidth(90).left();
          t.row();
          t.add().growX().colspan(3).height(4).row();
        }
      });
    }).grow();

    dialog.addCloseButton();
    dialog.show();
  }

  /**
   * The Java consumer chain: LogicDialog.hidden → consumer (L46, L351-357) →
   * LogicBlock.showEditDialog consumer (LogicBlock.java L750-760):
   * forceEditor hack → compress → maxCompressedLen check → configure(bytes).
   */
  private applyIfChanged(): void {
    const build = this.build;
    if (build == null) return;
    this.build = null;
    const result = this.currentCode();
    if (this.forceRestart || result !== this.originalCode) {
      const prev = state.rules.editor;
      // hack to allow configuration to work in the editor for privileged
      // processors (Java L752-753)
      if (this.forceEditor) state.rules.editor = true;
      const bytes = compressProcessorConfig(result, build.relativeConnections());
      if (bytes.length > maxCompressedLen) {
        // Java quirk kept 1:1 (L755-756): the editor flag is NOT restored on
        // this path.
        showErrorMessage(Core.bundle?.get('logic.error.toolong', [maxCompressedLen, bytes.length]) ??
          `Processor code too long (Limit: ${maxCompressedLen} compressed bytes, actual length: ${bytes.length} bytes)`);
      } else {
        build.configure(bytes);
        state.rules.editor = prev;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// public API
// ---------------------------------------------------------------------------

let instance: LogicDialogImpl | null = null;

/**
 * Opens the logic code editor for a processor building (the `ui.logic.show`
 * equivalent — Java LogicBlock.showEditDialog L745-762).
 *
 * opts.forceEditor — Java MapProcessorsDialog passes true (L95) so privileged
 * processors can be configured through the editor rules hack.
 */
export function showLogicDialog(build: LogicBuild, opts?: { forceEditor?: boolean }): void {
  if (instance == null) instance = new LogicDialogImpl();
  instance.showFor(build, opts?.forceEditor === true);
}

// Install the opener used by LogicBuild.showEditDialog (logicblocks.ts) so
// every caller (config pencil, editor dialogs) goes through this dialog.
setLogicEditorOpener((build, forceEditor) => showLogicDialog(build, { forceEditor }));
