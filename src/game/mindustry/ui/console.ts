/**
 * ConsoleFragment — the F8 developer console, 1:1 port of
 * mindustry.ui.fragments.ConsoleFragment (ConsoleFragment.java L23-278) plus
 * the JS bridge mindustry.mod.Scripts.runConsole (Scripts.java L44-70).
 *
 * Java anatomy mirrored here (mindustry v160.8):
 *  - state: `open` (input line accepts text) vs `shown` (fragment visible)
 *    (L26); `messages` newest-first (L25, insert(0) L276); `history` with
 *    slot 0 = live input (L34/L83); `historyPos` (L35); `scrollPos` (L36).
 *  - layout: bottom-left `>` label (L28/L107) + chatfield (L137, height 28,
 *    background nulled L103, white font L104) with a black-0.7 backdrop
 *    (L32 shadowColor, L152-153); message log above it, per-message black
 *    0.7 rects, white font, wrap at `graphics.width - 8` (L148), window
 *    [scrollPos, scrollPos+30) with the newest at the bottom (L166-189).
 *  - behavior: the F8 keyTap state machine lives INSIDE the visible()
 *    supplier (L43-58), evaluated by the scene ROOT's Group.act
 *    visibility poll once per frame in EVERY app state (menu + in-game —
 *    see the constructor note; W24-1 moved it out of inputhandler.ts,
 *    whose update() early-returns on !state.isGame and starved the menu);
 *    Enter (Binding.chat, Binding.java L102) toggles the input
 *    line (L64-66); up/down history navigation (L69-77, chatHistoryPrev/
 *    Next = up/down, Binding.java L103-104); wheel scroll (L80, chatScroll
 *    axis, Binding.java L105).
 *  - attachment: build() IGNORES its parent and adds the fragment to the
 *    SCENE ROOT (Java L87-89 `scene.add(this)`), even though UI.java L247
 *    passes hudGroup — that is what keeps the fragment polled (and the
 *    console usable) at the main menu.
 *  - script bridge: sendMessage (L194-210) echoes `[lightgray]> ` + the
 *    command and appends runConsole(injectConsoleVariables() + command)
 *    (L209 + L212-223), both `[`-escaped (`[[`, L208-209).
 *
 * Port deltas (documented in agent-ctx/W23-A1R-PROGRESS.md):
 *  - vars.ts structure: `Vars.player.unit` is a FIELD (Java `player.unit()`
 *    is a method) — injected vars follow the port's actual shape; core/items/
 *    cursorUnit have no port equivalents → null. `world` comes from
 *    world/world.ts (not `Vars.world`).
 *  - window.eval replaces the Rhino script scope; the injected globals are
 *    reachable through the `__consoleScope` bridge (globals re-declared as
 *    `var` per run — the same fresh-per-send semantics as Java L209).
 *  - Errors print [scarlet] (task spec); Java prints them plain
 *    (Scripts.java L69). Result stringification extends Java's
 *    toString()-chain (Scripts.java L44-70) with a compact JSON-like form
 *    for plain objects — see stringifyResult ("[object Object]" otherwise).
 *  - `console` dev setting (SettingsMenuDialog.java L566-570) defaults TRUE
 *    in this web port (Java: false) so the F8 → input → execute flow works
 *    out of the box; the dev-settings checkbox (dialogs.ts) still overrides.
 *  - Rendering uses the chatfrag Table-row pattern (hud.ts L3377-3383 /
 *    L3485-3511) instead of Java's manual GlyphLayout cache draw.
 */
import { Core } from '@/game/core';
import type { Group } from '@/game/arc/scene/element';
import { Table } from '@/game/arc/scene/table';
import { Label, TextField, TextFieldStyle, openOsTextInput } from '@/game/arc/scene/widgets';
import { Color } from '@/game/arc/graphics/color';
import { KeyCode } from '@/game/arc/input/input';
import { Mathf } from '@/game/arc/util/math';
import { appSettings, Vars } from '@/game/mindustry/core/vars';
import { Events, Trigger } from '@/game/mindustry/core/events';
import { state } from '@/game/mindustry/core/state';
import { renderer } from '@/game/mindustry/graphics/renderer';
import { world } from '@/game/mindustry/world/world';
import { Styles } from './styles';
import { Icon } from './icons';
// W24-1 — Java ConsoleFragment.java L43 polls `!ui.chatfrag.shown()`
// inside its own visible() supplier. chatfrag lives in hud.ts, which
// already imports this module (hud.ts L77) — the cycle console ↔ hud exists
// either way (console → world → blocks → inputhandler → hud → console);
// chatfrag is read ONLY inside the supplier closure (runtime), never at
// module init, so both module-evaluation orders stay TDZ-safe (the same
// discipline as the world/state imports below).
import { chatfrag } from './hud';

// ---------------------------------------------------------------------------
// JS bridge (Scripts.java L44-70 + ConsoleFragment.java L212-223)
// ---------------------------------------------------------------------------

/** Core.input.mouseWorld (Java) — world coords of the cursor (hud.ts L3311 pattern). */
function mouseWorld(): { x: number; y: number } {
  const input = Core.input;
  if (input == null) return { x: 0, y: 0 };
  const cam = renderer.camera;
  const mx = input.mouseX ?? 0;
  const my = input.mouseY ?? 0;
  // screen (y-down) → world (y-up): flip around the camera viewport
  return {
    x: cam.position.x - cam.width / 2 + mx * (cam.width / (Core.graphics?.width ?? cam.width)),
    y: cam.position.y + cam.height / 2 - my * (cam.height / (Core.graphics?.height ?? cam.height)),
  };
}

/**
 * ConsoleFragment.java L212-223 — the `var` declarations prepended to every
 * submitted script so `player`, `unit`, … resolve alongside the user's code.
 * Port deltas: player.unit is a property (Java: method call), core/items/
 * cursorUnit are unported → null, world is the world.ts singleton, and
 * mouseWorld goes through renderer.camera (the port's Core.input has no
 * mouseWorldX/Y). Vars/Core/state/world are injected too — the web analog of
 * Java's script scope imports.
 */
export function injectConsoleVariables(): string {
  return (
    'var Vars = __consoleScope.Vars;' +
    'var Core = __consoleScope.Core;' +
    'var state = __consoleScope.state;' +
    'var world = __consoleScope.world;' +
    'var unit = Vars.player.unit;' +
    'var player = Vars.player;' +
    'var team = Vars.player.team;' +
    'var core = null;' + // gap: Java Vars.player.core()
    'var items = null;' + // gap: Java Vars.player.team().items()
    'var build = world.buildWorld(__consoleScope.mouseWorld().x, __consoleScope.mouseWorld().y);' +
    'var cursor = world.tileWorld(__consoleScope.mouseWorld().x, __consoleScope.mouseWorld().y);' +
    'var cursorUnit = null;' + // gap: Java Units.closestEnemy(...)
    '\n'
  );
}

/** Scripts.runConsole result: printed text + whether it was an error. */
export interface ConsoleResult {
  text: string;
  error: boolean;
}

/**
 * Scripts.runConsole (Scripts.java L44-70): evaluate, stringify, never throw.
 * L48 null → "null"; L49 undefined → "undefined"; L50-58 arrays →
 * "[a, b]" (Java Arrays.toString); L60 otherwise toString(); L62-64 catch →
 * L69 `SimpleName(: message)`. window.eval = indirect eval → the persistent
 * global scope, the web analog of the Rhino `scope`.
 */
export function runConsole(script: string): ConsoleResult {
  try {
    // window.eval = indirect eval → the persistent global scope, the web
    // analog of the Rhino script scope (the console IS a JS bridge).
    const value = window.eval(injectConsoleVariables() + script) as unknown;
    return { text: stringifyResult(value), error: false };
  } catch (err: unknown) {
    const name = err instanceof Error ? err.name : String(err);
    const message = err instanceof Error ? err.message : String(err);
    return { text: name + (message.length > 0 ? ': ' + message : ''), error: true };
  }
}

// -- result stringification --------------------------------------------------

/**
 * Port-side readability improvement over Java Scripts.runConsole
 * (Scripts.java L44-70), W24-1: Java stringifies L48 null / L49 undefined /
 * L50-58 primitive arrays (Arrays.toString) and otherwise `o.toString()`
 * (L60) — Java objects virtually all override toString() usefully, but plain
 * JS objects print "[object Object]" through the same chain. Rules, keeping
 * Java 1:1 wherever the web has a Java analog:
 *  - null/undefined/primitives → String() (Java L48-49/L60);
 *  - arrays → "[a, b]" (Java Arrays.toString L50-58), recursing into
 *    object elements instead of "[object Object]";
 *  - objects WITH a meaningful custom toString() (Element, Group, …) →
 *    String() (Java L60);
 *  - plain objects → a compact JSON-like "{k: v, …}" form with cycle,
 *    depth, item and length caps (never throws — getter failures fall back
 *    to the plain "[object X]" tag) so `Vars.player` & friends print
 *    something usable.
 */
const STRINGIFY_MAX_DEPTH = 3;
const STRINGIFY_MAX_ITEMS = 10;
const STRINGIFY_MAX_CHARS = 600;

/** Top-level entry (Java L48-49 null/undefined, then the chain). */
function stringifyResult(value: unknown): string {
  if (value === null) return 'null'; // Java L48
  if (value === undefined) return 'undefined'; // Java L49
  return stringifyValue(value, 0, new Set());
}

/**
 * Compact recursive renderer — see stringifyResult. `inObject` keeps array
 * elements raw (Java Arrays.toString prints them via toString) but quotes
 * strings inside object braces for readability.
 */
function stringifyValue(v: unknown, depth: number, seen: Set<object>, inObject = false): string {
  if (v === null) return 'null';
  if (v === undefined) return 'undefined';
  const t = typeof v;
  if (t === 'string') return inObject ? JSON.stringify(v as string) : (v as string);
  if (t === 'number' || t === 'boolean' || t === 'bigint' || t === 'function') return String(v);
  if (t !== 'object') return String(v); // symbol
  const obj = v as object;
  if (seen.has(obj)) return '<cycle>'; // JSON.stringify would throw — capped instead
  if (depth >= STRINGIFY_MAX_DEPTH) return Array.isArray(obj) ? '[…]' : '{…}';
  seen.add(obj);
  try {
    if (Array.isArray(obj)) {
      const arr = obj as unknown[];
      const items = arr.slice(0, STRINGIFY_MAX_ITEMS).map((x) => stringifyValue(x, depth + 1, seen));
      if (arr.length > STRINGIFY_MAX_ITEMS) items.push('…+' + (arr.length - STRINGIFY_MAX_ITEMS));
      return capString('[' + items.join(', ') + ']');
    }
    // Java L60 chain: honor a custom toString() unless it is the useless
    // default "[object Object]"/"[object Array]" tag.
    let str = '[object Object]';
    try { str = String(obj); } catch { /* throwing toString() — fall through */ }
    if (!/^\[object (Object|Array)\]$/.test(str)) return capString(str);
    // Plain object: compact {k: v, …} form. Object.entries invokes getters —
    // a throwing getter must not corrupt the whole render.
    let entries: [string, unknown][] = [];
    try { entries = Object.entries(obj as Record<string, unknown>); } catch { /* keep [] */ }
    const shown = entries.slice(0, STRINGIFY_MAX_ITEMS)
      .map(([k, x]) => {
        try { return k + ': ' + stringifyValue(x, depth + 1, seen, true); }
        catch { return k + ': <?>'; }
      });
    if (entries.length > STRINGIFY_MAX_ITEMS) shown.push('…+' + (entries.length - STRINGIFY_MAX_ITEMS));
    return capString('{' + shown.join(', ') + '}');
  } finally {
    seen.delete(obj); // allow siblings to repeat the same reference
  }
}

/** Length cap so a huge structure cannot flood the message log. */
function capString(text: string): string {
  return text.length > STRINGIFY_MAX_CHARS ? text.slice(0, STRINGIFY_MAX_CHARS) + '…' : text;
}

// ---------------------------------------------------------------------------
// ConsoleFragment (ConsoleFragment.java L23-278)
// ---------------------------------------------------------------------------

/** Java L24: private static final int messagesShown = 30. */
const messagesShown = 30;

class ConsoleFragmentImpl extends Table {
  /** Java L25: newest-first (L276 messages.insert(0, message)). */
  private readonly messages: string[] = [];
  /** Java L26: open (input line) + shown (fragment). */
  private openFlag = false;
  private shownFlag = false;
  /** Java L27: TextField chatfield. */
  private chatfield: TextField | null = null;
  /** Java L28: Label fieldlabel = new Label(">"). */
  private readonly fieldlabel = new Label('>');
  /** Message log rows (port rendering; Java L146-192 manual draw). */
  private readonly logTable = new Table();
  /** Java L34: history Seq; slot 0 = live input (L83 history.insert(0, "")). */
  private readonly history: string[] = [''];
  /** Java L35-36. */
  private historyPos = 0;
  private scrollPos = 0;
  /** Java L31: chatspace = mobile ? 60 : 50 — log sits this far above the bottom.
   * Resolved at buildWidgets() time (NOT construction — the singleton is built
   * at module scope and the Vars/world import chain may still be initializing
   * when console.ts evaluates: console → world → blocks → inputhandler →
   * hud → console is a cycle; lazy reads keep it TDZ-safe). */
  private chatspace = 50;

  constructor() {
    super();
    this.setFillParent(true); // Java L39
    // Java L42-61 — the ENTIRE F8 state machine lives inside the visible()
    // supplier (not in any input dispatcher). arc Group.act calls
    // child.updateVisibility() for EVERY child every frame regardless of the
    // child's CURRENT visibility (verified against the v160.8 Mindustry.jar
    // arc/scene/Group.act bytecode: `child.updateVisibility(); if (child
    // visible) child.act(delta)` — mirrored 1:1 by the port's Group.act,
    // element.ts L1104-1110), so this supplier evaluates once per frame in
    // EVERY app state. Combined with the scene-ROOT attachment in build()
    // below (Java L87-89), the fragment is polled at the MAIN MENU too — the
    // W24-1 root cause was the old split: inputhandler.ts dispatched F8
    // behind an early `if (!state.isGame) return`, starving the menu.
    // Exactly ONE F8 handler per frame lives here (the inputhandler
    // dispatch was removed with this change).
    this.setVisible(() => {
      // Java L43 — the full gate chain, in Java order:
      //   input.keyTap(Binding.console)
      //   && (settings.getBool("console") || shown)
      //   && (scene.getKeyboardFocus() == chatfield
      //       || !(scene.getKeyboardFocus() instanceof TextField))
      //   && !ui.chatfrag.shown()
      // (port hardening: null guards for pre-build Core.input/chatfield —
      // the supplier only starts running once build() attaches the
      // fragment, so chatfield is normally already built)
      if (this.chatfield != null) {
        const input = Core.input;
        if (input != null
          && input.keyTap(KeyCode.f8)
          && (consoleSetting() || this.shownFlag)
          && this.focusGate()
          && !chatfrag.shown()) {
          this.consoleTap();
        }
      }

      // Java L58: if(mobile) open = false (every frame — mobile never keeps
      // the input line open; the fragment toggle goes through shown only).
      if (Vars.mobile) this.openFlag = false;

      return this.shownFlag; // Java L60
    });
  }

  /**
   * Widget construction happens on the first build() (after UI.load() — the
   * module-scope singleton must not capture pre-load styles/fonts).
   */
  private buildWidgets(): void {
    if (this.chatfield != null) return;
    this.chatspace = Vars.mobile ? 60 : 50; // Java L31

    // Java L102-105: chatfield with a COPIED style — background = null,
    // fontColor = white. Copy first: mutating the shared Styles.defaultField
    // would strip every dialog TextField's underline.
    const chatStyle = Object.assign(new TextFieldStyle(), Styles.defaultField);
    this.chatfield = new TextField('', chatStyle);
    this.chatfield.getStyle().background = null;
    this.chatfield.getStyle().fontColor = Color.white.cpy();

    // Java L107: bottom().left().marginBottom(4).marginLeft(8).add(fieldlabel).padBottom(6)
    this.bottom().left().marginBottom(4).marginLeft(8);
    this.add(this.fieldlabel).padBottom(6).get().setVisible(() => this.openFlag); // Java L161

    if (Vars.mobile) {
      // Java L109-135 (mobile): icon buttons replace the chatfield row.
      const s = 58; // Java L111 float s = 58f
      // Java L112-119: chat → OS text input → setText + sendMessage + clear.
      this.button(Icon.chat, Styles.cleari, () => {
        openOsTextInput({
          accepted: (text: string) => {
            this.chatfield?.setText(text);
            this.sendMessage();
            this.clearChatInput();
          },
          canceled: () => { /* Java L118: no canceled branch */ },
        });
      }).left().padLeft(-13).size(s); // Java L120 padLeft(-offsetx*2 - 5)

      // Java L122: up — scrollPos + 1, disabled at the top of the history.
      this.button(Icon.upOpen, Styles.cleari, () => {
        this.scrollPos = Mathf.clamp(this.scrollPos + 1, 0, Math.max(0, this.messages.length));
        this.rebuildLog();
      }).size(s).padLeft(4).disabled(() => this.scrollPos >= this.messages.length);

      // Java L124: down — scrollPos - 1, disabled at 0.
      this.button(Icon.downOpen, Styles.cleari, () => {
        this.scrollPos = Mathf.clamp(this.scrollPos - 1, 0, Math.max(0, this.messages.length));
        this.rebuildLog();
      }).size(s).padLeft(4).disabled(() => this.scrollPos <= 0);

      // Java L126-132: fileText → FileChooser + mods.getScripts().runConsole —
      // mods/Scripts + FileChooser are unported (gap, see PROGRESS): omitted.

      // Java L134: cancel → shown = false.
      this.button(Icon.cancel, Styles.cleari, () => {
        this.shownFlag = false;
      }).size(s).padLeft(4);
    } else {
      // Java L137: add(chatfield).padBottom(4).padLeft(4).growX().padRight(4).height(28)
      // — plus the open-state backdrop rect (Java L152-153, shadowColor L32):
      // a black × 0.7 wrap table behind the input line.
      const inputWrap = new Table(Styles.black);
      inputWrap.color.a = 0.7;
      inputWrap.add(this.chatfield).growX().height(28);
      this.add(inputWrap).padBottom(4).padLeft(4).growX().padRight(4)
        .get().setVisible(() => this.openFlag); // Java L160 chatfield.visible = open
    }

    // message log above the input line (Java L146-192 draw(): bottom-left
    // stack, newest at the bottom = autoscroll; scrollPos moves the window
    // back through history, wheel = Binding.chatScroll L80).
    const logWrap = new Table();
    logWrap.setFillParent(true);
    logWrap.touchable = 'disabled';
    logWrap.bottom().left().marginBottom(this.chatspace + 10).marginLeft(8);
    logWrap.add(this.logTable).left();
    this.addChild(logWrap);

    // Java L80: scrollPos = clamp(scrollPos + axis(chatScroll), 0, messages.size).
    // Port wheel convention (arc input.ts L589-593): down = +1, up = -1.
    this.scrolled((amountY: number) => {
      if (!this.shownFlag) return;
      this.scrollPos = Mathf.clamp(
        this.scrollPos + Math.sign(amountY), 0, Math.max(0, this.messages.length),
      );
      this.rebuildLog();
    });

    // Java L63-81 update(). Runs every frame while the fragment is visible
    // (act() is gated on visibility — same in arc, verified in the jar
    // bytecode — so this block, like Java's, only polls while shown).
    this.update(() => {
      const input = Core.input;
      if (input == null) return;

      // Java L64-66: Enter (Binding.chat = enter, Binding.java L102) toggles
      // the input line. The explicit shownFlag gate is 1:1-compatible with
      // Java: arc Group.act only calls child.act() while the child is VISIBLE
      // (verified in the v160.8 jar bytecode), so Java's "ungated" poll only
      // runs while shown too — and the chat fragment blocks the same Enter
      // while the console is shown (ChatFragment.java L65, hud.ts gate).
      if (this.shownFlag && input.keyTap(KeyCode.enter) && consoleSetting() && this.focusGate()) {
        this.toggle();
      }

      // Java L69-77: history navigation (chatHistoryPrev = up, Binding.java L103;
      // chatHistoryNext = down, L104) — only while open.
      if (this.openFlag) {
        if (input.keyTap(KeyCode.up) && this.historyPos < this.history.length - 1) {
          if (this.historyPos === 0) this.history[0] = this.chatfield?.getText() ?? '';
          this.historyPos++;
          this.updateChat();
        }
        if (input.keyTap(KeyCode.down) && this.historyPos > 0) {
          this.historyPos--;
          this.updateChat();
        }
      }
    });
  }

  /**
   * Java L87-89 build(Group parent) — IGNORES the parent (unlike every
   * other fragment) and attaches directly to the SCENE ROOT:
   * `scene.add(this)`. Java UI.java L247 passes hudGroup, but the root
   * Group.act visibility poll (see the constructor note) then drives the
   * F8 gate in every app state instead of just under the isGame-gated
   * hudGroup — this is exactly why Java's console works at the main menu.
   */
  build(_parent: Group): void {
    this.buildWidgets();
    Core.scene?.add(this); // Java L88: scene.add(this)
  }

  /**
   * Java L44-55 — the F8 tap state machine. Entered ONLY from the visible()
   * supplier above, which has already passed the whole Java L43 gate chain
   * (keyTap + console-setting-or-shown + focus + !chatfrag.shown()) — so
   * unlike the old handleConsoleTap() there are no gate re-checks here.
   */
  private consoleTap(): void {
    this.shownFlag = !this.shownFlag; // Java L44
    if (this.shownFlag && !this.openFlag && consoleSetting()) {
      this.toggle(); // Java L45-46
    }
    if (this.shownFlag) {
      this.toFront(); // Java L49
      this.chatfield?.requestKeyboard(); // Java L50
    } else if (Core.scene?.getKeyboardFocus() === this.chatfield) {
      Core.scene?.setKeyboardFocus(null); // Java L52
      Core.scene?.setScrollFocus(null); // Java L53
    }
    this.clearChatInput(); // Java L55
  }

  /** Java L43 focus half: focus == chatfield || not any TextField. */
  private focusGate(): boolean {
    const focus = Core.scene?.getKeyboardFocus() ?? null;
    return focus === this.chatfield || !(focus instanceof TextField);
  }

  /** Java L235-248 toggle(): input-line open/close (close submits). */
  toggle(): void {
    if (this.chatfield == null) return;
    if (!this.openFlag) {
      Events.fireTrigger(Trigger.openConsole); // Java L238
      Core.scene?.setKeyboardFocus(this.chatfield); // Java L239
      this.openFlag = true;
      this.chatfield.fireClick(); // Java L241
    } else {
      Core.scene?.setKeyboardFocus(null); // Java L243
      this.openFlag = false;
      this.scrollPos = 0; // Java L245
      this.sendMessage(); // Java L246
    }
  }

  /** Java L250-254 hide(). */
  hide(): void {
    Core.scene?.setKeyboardFocus(null);
    this.openFlag = false;
    this.clearChatInput();
  }

  /** Java L230-233 close(): shown = false, open = false. */
  close(): void {
    this.shownFlag = false;
    this.openFlag = false;
  }

  /** Java L91-95 clearMessages(). */
  clearMessages(): void {
    this.messages.length = 0;
    this.history.length = 0;
    this.history.push(''); // Java L94: history.insert(0, "")
    this.historyPos = 0;
    this.scrollPos = 0;
    this.rebuildLog();
  }

  /** Java L275-277 addMessage(): messages.insert(0, message). */
  addMessage(message: string): void {
    this.messages.unshift(message);
    this.rebuildLog();
  }

  /** Java L194-210 sendMessage(). */
  private sendMessage(): void {
    if (this.chatfield == null) return;
    const message = this.chatfield.getText(); // Java L195
    this.clearChatInput(); // Java L196

    if (message.replace(/ /g, '').length === 0) return; // Java L198

    // Java L201-204: 'clear' wipes the log + history.
    if (message === 'clear') {
      this.clearMessages();
      return;
    }

    // Java L206: newest-first at slot 1, no duplicate, no cap (unlike chat's 20).
    if (this.history.length < 2 || this.history[1] !== message) {
      this.history.splice(1, 0, message);
    }

    // Java L208: echo `[lightgray]> ` + command, '[' escaped as '[['.
    this.addMessage('[lightgray]> ' + message.replace(/\[/g, '[['));
    // Java L209: runConsole(injectConsoleVariables() + command), escaped the
    // same way. Port: errors are [scarlet] (task spec; Java prints plain —
    // Scripts.java L69).
    const result = runConsole(message);
    this.addMessage((result.error ? '[scarlet]' : '') + result.text.replace(/\[/g, '[['));
  }

  /** Java L256-259 updateChat(). */
  private updateChat(): void {
    const text = this.history[this.historyPos] ?? '';
    this.chatfield?.setText(text);
    this.chatfield?.setCursorPosition(text.length);
  }

  /** Java L261-265 clearChatInput(). */
  private clearChatInput(): void {
    this.historyPos = 0;
    this.history[0] = '';
    this.chatfield?.setText('');
  }

  /** Java L267-273 accessors. */
  open(): boolean { return this.openFlag; }
  shown(): boolean { return this.shownFlag; }

  /**
   * Java L146-192 draw() — the port renders the log as chatfrag-style table
   * rows (hud.ts L3485-3511): window [scrollPos, scrollPos+messagesShown),
   * per-message black × 0.7 backdrop (L32 shadowColor), white wrapped text
   * (textWidth = graphics.width - 8, L148). Rows are added oldest-first so
   * the newest lands at the bottom (Java L166-171 draws index scrollPos at
   * the lowest position first).
   */
  private rebuildLog(): void {
    this.logTable.clearChildren();
    const textWidth = Math.max(200, (Core.graphics?.width ?? 800) - 8); // Java L148
    const end = Math.min(this.messages.length, this.scrollPos + messagesShown);
    for (let i = end - 1; i >= this.scrollPos; i--) {
      const message = this.messages[i];
      const row = this.logTable.table(Styles.black, (t) => {
        t.margin(2);
        t.add(message).left().maxWidth(textWidth - 8).wrap();
      }).left().padTop(2).get();
      row.touchable = 'disabled';
      row.color.a = 0.7; // Java L32: shadowColor = rgba(0, 0, 0, 0.7)
    }
  }
}

// ---------------------------------------------------------------------------
// singletons + module contract
// ---------------------------------------------------------------------------

/**
 * Java ui.consolefrag (UI.java L45/L198). UI.init (ui.ts, Java UI.java L247)
 * calls build(hudGroup), but build() IGNORES the parent and attaches to the
 * SCENE ROOT (Java ConsoleFragment.java L87-89) — so the fragment (and its
 * F8 gate supplier) is polled by the root Group.act in EVERY app state,
 * menu included. W24-1: there is no toggleConsole() entry point anymore —
 * the F8 dispatch used to live in inputhandler.ts, which starved the menu
 * behind its !state.isGame early return; the full Java L43-56 chain now runs
 * inside the fragment's own visible() supplier (exactly one F8 handler per
 * frame — see the constructor note).
 */
export const consolefrag = new ConsoleFragmentImpl();

/**
 * Port-side utility (no Java analog in ConsoleFragment): print a line into
 * the dev console from any module. Escapes `[` like sendMessage (Java
 * L208-209) so printed markup renders literally; err prints [scarlet].
 */
export function consoleLog(message: string, err = false): void {
  consolefrag.addMessage((err ? '[scarlet]' : '') + message.replace(/\[/g, '[['));
}

/** The 'console' dev setting (Java SettingsMenuDialog.java L566; default deviation — see header). */
function consoleSetting(): boolean {
  return appSettings().getBool('console', true);
}

// The script-scope bridge: everything window.eval's injected vars can reach.
// Attached to globalThis (NOT window members) so the game page keeps a clean
// window surface; injectConsoleVariables() resolves `__consoleScope.*`.
// All reads are lazy getters — the console → world → blocks → inputhandler →
// hud → console import cycle leaves some bindings mid-initialization when
// this module evaluates, and module-scope reads would throw TDZ errors.
interface ConsoleScope {
  Vars: typeof Vars;
  Core: typeof Core;
  state: typeof state;
  world: typeof world;
  mouseWorld(): { x: number; y: number };
  consoleLog(message: string, err?: boolean): void;
}

const consoleScope: ConsoleScope = {
  get Vars() { return Vars; },
  get Core() { return Core; },
  get state() { return state; },
  get world() { return world; },
  mouseWorld: () => mouseWorld(),
  consoleLog: (message: string, err?: boolean) => consoleLog(message, err),
};

(globalThis as unknown as { __consoleScope?: ConsoleScope }).__consoleScope = consoleScope;
