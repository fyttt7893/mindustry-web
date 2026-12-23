# W23-A1R — Real ConsoleFragment port (overwrites W23-A2 stub)

Agent: W23-A1R. Scope: rewrite `src/game/mindustry/ui/console.ts` (stub → real),
wire into `ui.ts` + patch `hud.ts` chat gate. Import contract preserved:
`export function toggleConsole()` (inputhandler.ts L171/L846-848 calls it on F8).

## Java evidence (mindustry v160.8, /home/z/mindustry-ref/minecraft → actually
/home/z/mindustry-ref/mindustry/core/src/mindustry/)

Class: `mindustry.ui.fragments.ConsoleFragment` (core/src/mindustry/ui/fragments/ConsoleFragment.java, L23-278).
Script bridge: `mindustry.mod.Scripts.runConsole` (core/src/mindustry/mod/Scripts.java L44-70).
Built in UI.java: L45 field `consolefrag`, L198 `new ConsoleFragment()`, L247 `consolefrag.build(hudGroup)` (after chatfrag L244 + minimapfrag L245 → topmost).
"console" setting: SettingsMenuDialog.java L566-570 `dev.checkPref("console", false, val -> close)` — dev-section checkbox, Java default false.
Binding.java: L102 chat=enter, L103 chatHistoryPrev=up, L104 chatHistoryNext=down, L105 chatScroll=scroll axis, L107 console=f8.

### Layout / state (ConsoleFragment.java)
- L24 `messagesShown = 30` — max rendered messages.
- L25 `Seq<String> messages`, L275-277 `addMessage` → `insert(0)` = newest-first array.
- L26 `open` (input line visible/accepting) + `shown` (fragment visible) — two flags.
- L27 `TextField chatfield`; L28 `Label fieldlabel = new Label(">")`.
- L31 offsetx/offsety=4scl, fontoffsetx=2, chatspace = mobile?60:50; L32 `shadowColor = rgba(0,0,0,0.7)`; L33 textspacing=10.
- L34-36 `history` Seq (slot 0 = current input), `historyPos`, `scrollPos`.
- L83 `history.insert(0, "")` at construction.
- L107 desktop layout: `bottom().left().marginBottom(4scl).marginLeft(8scl).add(fieldlabel).padBottom(6f)`.
- L137: `add(chatfield).padBottom(4scl).padLeft(4scl).growX().padRight(4scl).height(28)` (desktop branch; mobile L109-135 uses 4 icon buttons instead of the field).
- L102-105 chatfield style copy: `background = null`, `fontColor = white`.
- L146-192 draw(): per-message black 0.7-alpha rect (L150/L163-165/L184-187), white font
  (L173-175), wrap width = `graphics.getWidth() - offsetx*2` (L148), window
  `[scrollPos, scrollPos+messagesShown)` (L167), bottom row = messages[scrollPos]
  (first drawn i is lowest, L166-171) → newest at bottom for scrollPos=0 (autoscroll),
  `chatfield.visible = open; fieldlabel.visible = open` (L160-161).

### Gate / behavior
- L43 F8 gate: `keyTap(console) && (settings console || shown) && (focus==chatfield || !(focus instanceof TextField)) && !ui.chatfrag.shown()`.
  Port split: the `keyTap+F8` and `!chatfrag.shown()` halves are already applied by
  inputhandler.ts L846-848 (W23-A2); toggleConsole() applies the remaining halves.
- L44-55: `shown=!shown`; if shown&&!open&&settings → toggle(); if shown → toFront() +
  chatfield.requestKeyboard(); else if focus==chatfield → unfocus both; clearChatInput().
- L58: `if(mobile) open = false` (each frame).
- L63-78 update(): L64-66 Enter(Binding.chat) + settings console + focus gate → toggle();
  L69-73 chatHistoryPrev(up): `if historyPos==0 history.set(0, text); historyPos++; updateChat()`;
  L74-77 chatHistoryNext(down): `historyPos--; updateChat()`.
- L80: `scrollPos = clamp(scrollPos + axis(chatScroll), 0, messages.size)` (wheel).
- L194-210 sendMessage: read+clear; L198 whitespace-only → return; L201-204 `clear` →
  clearMessages; L206 history insert at 1 if not dup (no cap — unlike chat's 20);
  L208 echo `[lightgray]> ` + message with `[`→`[[`; L209 result = runConsole(
  injectConsoleVariables() + message) escaped same way.
- L212-223 injectConsoleVariables: var unit=player.unit(), player, team, core,
  items, build=world.buildWorld(mouse), cursor=world.tileWorld(mouse),
  cursorUnit=Units.closestEnemy(...), then newline.
- L235-248 toggle(): !open → fire(Trigger.openConsole) + focus chatfield + open=true +
  chatfield.fireClick(); else → unfocus, open=false, scrollPos=0, sendMessage().
- L250-253 hide(): unfocus, open=false, clearChatInput.
- L256-259 updateChat(): text=history[historyPos], cursor at end.
- L261-265 clearChatInput(): historyPos=0, history[0]="", field text="".
- L91-95 clearMessages: messages.clear + history reset + insert("").

### runConsole (Scripts.java L44-70)
- L46 evaluate → L48 null→"null", L49 Undefined→"undefined", L50-58 arrays → Arrays.toString,
  L60 otherwise `o.toString()`; L62-64 catch → `getError(t,false)` = L69
  `SimpleName(+": "+message)`. Returns string, never throws.

### Chat gate dependency (ChatFragment.java L65)
`keyTap(chat) && ... && !ui.consolefrag.shown()` — the port's chatfrag toggle gate
(hud.ts L3395-3399) lacks the console check → Enter with console shown (input line
closed, no field focus) would open BOTH console input + chat. Patched: added
`&& !consolefrag.shown()` (Java ChatFragment.java L65).

## Port structure decisions (vars.ts actual structure — task directive)
- vars.ts L348-481: `Vars.player` is a `Player` **field** (L101-115: name, team,
  **unit** field — Java `player.unit()` is a METHOD, port is property → injected
  `var unit = Vars.player.unit;`), NO `core()`/`team().items()` in port Player/Team →
  injected as null (gap, logged below). Vars has NO `world` member → injected
  `var world` from `world/world.ts` L689 `export const world = new World()`.
- world.buildWorld(x,y) L216 / tileWorld(x,y) L212 exist → build/cursor injected via
  the port mouseWorld helper (hud.ts L3311-3323 pattern, renderer.camera; the port
  has no Core.input.mouseWorldX).
- cursorUnit=Units.closestEnemy — unported → null (gap).
- JS bridge: Java Rhino `evaluateString(scope,...)` ≈ web `window.eval(injected + script)`
  — injected `var` declarations land in the global script scope, refreshed every run
  (Java re-injects each sendMessage, L209). Reachable globals exposed via a single
  `window.__consoleScope` bridge object (Vars, Core, state, world, mouseWorld,
  consoleLog) — avoids permanent window globals.
- Error color: task requirement — errors print [scarlet] (font.ts L2073 SCARLET
  #ff341c, lowercase keys registered L2090-2092). Java prints errors plain white
  (Scripts.java L69 returns plain string) — deviation noted, task wins.
- "console" setting: Java default false (SettingsMenuDialog L566) would leave F8
  showing ONLY the log (no input line, ConsoleFragment L45). Port deviation: read
  `appSettings().getBool('console', true)` — web dev build ships the console ON so
  the F8→input→execute flow (this issue's acceptance) works out of the box; the
  settings-dialog checkbox (dialogs.ts L1536) still overrides it once touched.
  Difference from dialogs default(false) is documented here.
- Message log rendering: chatfrag's proven Table-row pattern (hud.ts L3377-3383
  logWrap + logTable, touchable disabled, bottom-left) instead of Java's manual
  GlyphLayout cache drawing (arc font-cache internals not ported). Rows oldest→newest
  so the newest sits at the bottom (Java L166-171 bottom-first order); per-row
  `Styles.black` × row.color.a=0.7 = Java L32 shadowColor.
- Markup escaping: Java L208-209 `[`→`[[` on echo/result — kept; color tags added
  AFTER escaping so they still render.

## Implementation log
- [x] Java evidence recorded (above) BEFORE code (task step 1).
- [x] console.ts full rewrite (ConsoleFragmentImpl extends Table, module singleton
      `consolefrag`, `toggleConsole()` F8 entry, `runConsole` bridge, `consoleLog`).
- [x] ui.ts: `consolefrag` field + `consolefrag.build(hudGroup)` after minimapfrag
      (Java UI.java L247 order).
- [x] hud.ts: chat gate `&& !consolefrag.shown()` (Java ChatFragment L65).
- [x] Mobile branch: chat/up/down/cancel buttons (Java L109-135 minus fileText —
      needs mods Scripts+FileChooser, unported). open always false on mobile (L58).

## Verification (below, filled at acceptance)
- pending
