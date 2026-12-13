/**
 * dialogs-net — server-driven dialogs/messages, the client half of
 * mindustry/ui/Menus.java + the chat half of mindustry/core/NetClient.java
 * (W22-N3, Issue 4).
 *
 * In vanilla v160.8 there is NO "rules agreement" packet and no
 * VoteDialog/VoteMessagePacket — server "popups / choice boxes / votes" ride
 * exactly these mechanisms (all @Remote methods, evidence below):
 *   - Call.infoMessage(msg)        → ui.showText("", msg)         (Menus L297-302)
 *   - Call.infoToast(msg, dur)     → ui.showInfoToast             (Menus L354-359)
 *   - Call.announce(msg)           → ui.announce                  (Menus L290-295)
 *   - Call.infoPopup(…)            → ui.showInfoPopup             (Menus L304-322)
 *   - Call.menu(id, title, msg, String[][] options) → newMenuDialog; the
 *     chosen option goes back via Call.menuChoose(player, menuId, option)
 *     (Menus L141-148 + L165-208) — this is the "rules confirmation /
 *     selection box" servers actually use.
 *   - Call.followUpMenu / hideFollowUpMenu (L150-163 + L210-232).
 *   - Call.textInput(…) → ui.showTextInput → Call.textInputResult
 *     (L244-260 + UI.java L309-357).
 *   - Call.sendMessage (chat; NetClient L306-329 — both overloads are
 *     reliable-TCP server→client broadcast; no unreliable flag on either):
 *     votekick votes are plain chat lines: NetServer.VoteSession
 *     (NetServer.java L1435-1476) formats them with Call.sendMessage, and
 *     voting is typed as /vote <y/n> (NetServer clientCommands L463-506).
 *     No dedicated vote UI exists in vanilla — recorded as-is, marked in the
 *     progress file.
 *   - Call.setHudText / hideHudText (L272-288), Call.openURI (L368-373),
 *     Call.copyToClipboard (L375-380).
 *
 * Wire formats follow the generated CallPacket read/write bodies
 * (annotations/remote/CallGenerator.java makeWriter/makeReader L108-221 —
 * every method argument is written in declaration order with its TypeIO
 * writer; the first Player argument of a `targets = Loc.both` method is only
 * written by the SERVER, so client→server menuChoose / textInputResult /
 * sendChatMessage omit the player bytes) — see packet-io.ts for the ids.
 *
 * NOT ported here (recorded as TODO in the progress file):
 *   - MenuBuilder* packets 76-78 (since v160; Menus.java L48-139) — the
 *     streamed NodeBuilder UI-tree subsystem (UiTreeBuilder) is a large
 *     unported system of its own.
 *   - label* / removeWorldLabel packets (L324-352) + warningToast (L361-366) —
 *     world-positioned text needs the entity/world-label layer.
 */

import { Core } from '@/game/core';
import { Align } from '@/game/arc/scene/element';
import { Table } from '@/game/arc/scene/table';
import { Dialog } from '@/game/arc/scene/dialog';
import { Label, TextField, TextFieldFilter, TextButtonStyle } from '@/game/arc/scene/widgets';
import { Time } from '@/game/arc/util/time';
import { getSound } from '@/game/arc/audio/audio';
import { state } from '@/game/mindustry/core/state';
import { Events, ResetEvent } from '@/game/mindustry/core/events';
import {
  netMenuChoose,
  netTextInputResult,
  registerInWorldPacketHandler,
} from '@/game/mindustry/net/net-client';
import {
  PACKET_ANNOUNCE,
  PACKET_COPY_TO_CLIPBOARD,
  PACKET_FOLLOW_UP_MENU,
  PACKET_HIDE_FOLLOW_UP_MENU,
  PACKET_HIDE_HUD_TEXT,
  PACKET_INFO_MESSAGE,
  PACKET_INFO_POPUP,
  PACKET_INFO_POPUP_2,
  PACKET_INFO_POPUP_RELIABLE,
  PACKET_INFO_POPUP_RELIABLE_2,
  PACKET_INFO_TOAST,
  PACKET_MENU,
  PACKET_MENU_CHOOSE,
  PACKET_OPEN_URI,
  PACKET_SEND_MESSAGE,
  PACKET_SEND_MESSAGE_2,
  PACKET_SET_HUD_TEXT,
  PACKET_SET_HUD_TEXT_RELIABLE,
  PACKET_TEXT_INPUT,
  PACKET_TEXT_INPUT_2,
  PacketReader,
  readStringArray,
} from '@/game/mindustry/net/packet-io';
import { UI, labelStyle } from './ui';
import { bundleGet, bundleFormat, showConfirmDialog } from './dialogs';
import { announce } from './dialogs-messages';
import { chatfrag, hudfrag } from './hud';
import { Styles, Pal } from './styles';
import { KeyCode } from '@/game/arc/input/input';

// ===========================================================================
// Menus.java static state (L22-27)
// ===========================================================================

/** Menus.followUpMenus — live follow-up dialogs keyed by menuId. */
const followUpMenus = new Map<number, Dialog>();

/** UI.popups (UI.java L422-445) — id-keyed info popups for replace/remove. */
const netPopups = new Map<string, Table>();

// ===========================================================================
// Dialog builders (Menus.java L165-232)
// ===========================================================================

/**
 * Menus.newMenuDialog (L165-198): fill-parent Dialog, title table moved into
 * the content, accent divider, wrapped centered message and one button row
 * per options row (buttons sized to split 400px across the row).
 */
function newMenuDialog(
  title: string,
  message: string,
  options: (string | null)[][],
  buttonListener: (option: number, dialog: Dialog) => void,
): Dialog {
  const dialog = new Dialog(title);
  dialog.setFillParent(true);
  // Java L168: removeChild(titleTable) — arc Table.removeChild L600-611 also
  // nulls the stale cell; the port's Table has no such hook, so the cell is
  // nulled here before the table is re-added into cont.
  dialog.removeChild(dialog.titleTable);
  for (const cell of dialog.getCells()) {
    if (cell.element === dialog.titleTable) cell.element = null;
  }
  dialog.cont.add(dialog.titleTable).width(400);

  dialog.cont.row();
  // Java L172: cont.image().width(400f).pad(2).colspan(2).height(4f).color(Pal.accent).bottom()
  dialog.cont.image(Styles.whiteui).width(400).pad(2).colspan(2).height(4).color(Pal.accent).bottom();

  dialog.cont.row();
  dialog.cont.pane((table) => {
    // Java L175: table.add(message).width(400f).wrap().get().setAlignment(Align.center)
    const cell = table.add(message).width(400).wrap();
    (cell.get() as Label).setAlignment(Align.center, Align.center);
    table.row();

    let option = 0;
    for (const optionsRow of options) {
      if (optionsRow.length === 0) continue;
      // Java L181: Table buttonRow = table.row().table().get().row();
      table.row();
      const buttonRow = table.table().get();
      buttonRow.row();
      // Java L182-184: split 400px across the row, minus 8px per gap.
      const fullWidth = 400 - (optionsRow.length - 1) * 8;
      const width = Math.floor(fullWidth / optionsRow.length);
      const lastWidth = fullWidth - width * (optionsRow.length - 1);

      for (let i = 0; i < optionsRow.length; i++) {
        if (optionsRow[i] == null) continue;
        const optionName = optionsRow[i] ?? '';
        const finalOption = option;
        const isLast = i === optionsRow.length - 1;
        buttonRow.button(optionName, Styles.defaultt as TextButtonStyle, () => {
          buttonListener(finalOption, dialog);
        }).size(isLast ? lastWidth : width, 50).pad(4);
        option++;
      }
    }
  }).growX();
  return dialog;
}

/** Menus.showMenu (L200-208): one-shot menu; every exit reports the option. */
function showMenu(
  title: string, message: string, options: (string | null)[][], callback: (option: number) => void,
): void {
  const dialog = newMenuDialog(title, message, options, (option, myself) => {
    callback(option);
    myself.hide();
  });
  dialog.closeOnBack(() => callback(-1));
  dialog.show();
}

/**
 * Menus.showFollowUpMenu (L210-232): keyed by menuId; choosing an option keeps
 * the dialog open while in game (the next follow-up replaces it); back/escape
 * removes it and reports -1.
 */
function showFollowUpMenu(
  menuId: number, title: string, message: string, options: (string | null)[][], callback: (option: number) => void,
): void {
  const dialog = newMenuDialog(title, message, options, (option, myself) => {
    callback(option);
    // Java L215-217: only hide when not in a game (follow-ups replace it).
    if (!state.isGame) myself.hide();
  });
  dialog.closeOnBack(() => {
    followUpMenus.delete(menuId);
    callback(-1);
  });

  const oldDialog = followUpMenus.get(menuId) ?? null;
  followUpMenus.delete(menuId);
  if (oldDialog != null) {
    // Java L224-228: show the new one first, then hide the old (no action).
    dialog.show();
    oldDialog.hide();
  } else {
    dialog.show();
  }
  followUpMenus.set(menuId, dialog);
}

// ===========================================================================
// UI.showTextInput (UI.java L309-357, desktop branch)
// ===========================================================================

/**
 * Java ui.showTextInput(title, message, textLength, def, numeric, allowEmpty,
 * confirmed, closed) — desktop dialog with an accent divider, a filtered
 * field and Cancel/OK (OK disabled while empty unless allowEmpty).
 */
function showTextInput(
  titleText: string, text: string, textLength: number, def: string, numbers: boolean, allowEmpty: boolean,
  confirmed: (text: string) => void, closed: () => void,
): void {
  const dialog = new Dialog(titleText);
  // Java L325: cont.image().width(400f).pad(2).height(4f).color(Pal.accent)
  dialog.cont.image(Styles.whiteui).width(400).pad(2).height(4).color(Pal.accent);
  dialog.cont.row();
  dialog.cont.add(text).row();
  // Java L328-331: field with maxLength + digits filter.
  const field = dialog.cont.field(def, () => { /* t -> {} */ }).size(400, 50).get() as TextField;
  field.setMaxLength(textLength);
  // Java: numbers ? TextFieldFilter.digitsOnly : (f, c) -> true
  field.setFilter(numbers ? TextFieldFilter.digitsOnly : null);

  dialog.buttons.defaults().size(120, 54).pad(4);
  dialog.buttons.button(bundleGet('cancel'), Styles.defaultt as TextButtonStyle, () => {
    closed();
    dialog.hide();
  });
  dialog.buttons.button(bundleGet('ok'), Styles.defaultt as TextButtonStyle, () => {
    confirmed(field.getText());
    dialog.hide();
  }).disabled(() => !allowEmpty && field.getText().length === 0);

  dialog.keyDown(KeyCode.enter, () => {
    // Java L342-348: Enter submits when non-empty (or allowEmpty).
    const current = field.getText();
    if (allowEmpty || current.length > 0) {
      confirmed(current);
      dialog.hide();
    }
  });

  dialog.closeOnBack(closed);
  dialog.show();

  Core.scene?.setKeyboardFocus(field);
  field.setCursorPosition(def.length);
}

// ===========================================================================
// UI.showInfoPopup (UI.java L422-445) + Menus.infoPopup wrappers
// ===========================================================================

/**
 * Java ui.showInfoPopup(info, id, duration, align, top, left, bottom, right):
 * a corner-aligned black3 label that lives for `duration` seconds; a null
 * message removes the popup with that id; an id replaces the old popup.
 */
function showInfoPopup(
  info: string | null, id: string | null, duration: number,
  align: number, top: number, left: number, bottom: number, right: number,
): void {
  if (info == null) {
    // Java L423-427: null info deletes the id-keyed popup.
    const old = id != null ? netPopups.get(id) : undefined;
    if (old != null) {
      old.remove();
      if (id != null) netPopups.delete(id);
    }
    return;
  }
  const table = new Table();
  if (id != null) {
    // Java L429-432: same id → replace the old table.
    const old = netPopups.get(id);
    netPopups.set(id, table);
    if (old != null) old.remove();
  }
  table.setFillParent(true);
  table.touchable = 'disabled';
  table.setVisible(() => {
    // Java L435-441: remove in the menu; only draw while the HUD is shown.
    if (state.isMenu) {
      table.remove();
      if (id != null && netPopups.get(id) === table) netPopups.delete(id);
    }
    return hudfrag.shown;
  });
  // Java L442: actions(delay(duration), remove(), run(-> popups.remove(id)))
  let life = 0;
  table.update(() => {
    life += Time.delta / 60;
    if (life >= duration) {
      table.remove();
      if (id != null && netPopups.get(id) === table) netPopups.delete(id);
    }
  });
  // Java L443: table.align(align).table(Styles.black3, t -> …).pad(top, left, bottom, right)
  table.align(align).table(Styles.black3, (t) => {
    t.margin(4);
    // Java: t.margin(4).add(info).style(Styles.outlineLabel)
    labelStyle(t.add(info), Styles.outlineLabel);
  }).pad(top, left, bottom, right);
  Core.scene?.add(table);
}

// ===========================================================================
// The packet handlers (generated handleClient bodies → Menus/NetClient)
// ===========================================================================

/** Menus.announce (L290-295) → ui.announce (UI.java L631-633: duration 3). */
function callAnnounce(message: string | null): void {
  if (message == null) return;
  announce(message, 3);
}

/** Menus.infoMessage (L297-302) → ui.showText("", message). */
function callInfoMessage(message: string | null): void {
  if (message == null) return;
  UI.showText('', message);
}

/** Menus.infoToast (L354-359) → ui.showInfoToast(message, duration). */
function callInfoToast(message: string | null, duration: number): void {
  if (message == null) return;
  UI.showInfoToast(message, duration);
}

/** Menus.setHudText (L272-277). */
function callSetHudText(message: string | null): void {
  if (message == null) return;
  hudfrag.setHudText(message);
}

/** Menus.hideHudText (L279-282). */
function callHideHudText(): void {
  hudfrag.toggleHudText(false);
}

/** Menus.menu (L141-148) — the server "selection box". */
function callMenu(
  menuId: number, title: string | null, message: string | null, options: (string | null)[][] | null,
): void {
  // Java L143-145: null-normalize like the server-side handler.
  const safeTitle = title ?? '';
  const safeMessage = message ?? '';
  const safeOptions = options ?? [];
  showMenu(safeTitle, safeMessage, safeOptions, (option) => netMenuChoose(menuId, option));
}

/** Menus.followUpMenu (L150-157). */
function callFollowUpMenu(
  menuId: number, title: string | null, message: string | null, options: (string | null)[][] | null,
): void {
  showFollowUpMenu(menuId, title ?? '', message ?? '', options ?? [], (option) => netMenuChoose(menuId, option));
}

/** Menus.hideFollowUpMenu (L159-163). */
function callHideFollowUpMenu(menuId: number): void {
  const dialog = followUpMenus.get(menuId);
  if (dialog === undefined) return;
  followUpMenus.delete(menuId);
  dialog.hide();
}

/** Menus.textInput (L249-260) — the server "input box". */
function callTextInput(
  textInputId: number, title: string | null, message: string | null,
  textLength: number, def: string | null, numeric: boolean, allowEmpty: boolean,
): void {
  // Java L251-253 null-normalize.
  const safeTitle = title ?? '';
  const safeMessage = message ?? '';
  const safeDef = def ?? '';
  showTextInput(
    safeTitle, safeMessage, textLength, safeDef, numeric, allowEmpty,
    (text) => netTextInputResult(textInputId, text),
    () => netTextInputResult(textInputId, null),
  );
}

/**
 * NetClient.sendMessage(message, unformatted, playersender) (L306-320): chat
 * line + uiChat sound. The floating text above the sender's head
 * (playersender.lastText) needs live player entities — in-world sync is
 * unported, TODO.
 */
function callSendMessage3(message: string | null, _unformatted: string | null, _playersender: number): void {
  if (message == null) return;
  chatfrag.addMessage(message);
  getSound('uiChat').play();
}

/** NetClient.sendMessage(message) (L322-329): chat line + uiChat sound. */
function callSendMessage1(message: string | null): void {
  if (message == null) return;
  chatfrag.addMessage(message);
  getSound('uiChat').play();
}

/** Menus.openURI (L368-373) — confirm, then Core.app.openURI. */
function callOpenURI(uri: string | null): void {
  if (uri == null) return;
  showConfirmDialog(bundleGet('confirm'), bundleFormat('linkopen', [uri]), () => openURIWeb(uri));
}

/** Menus.copyToClipboard (L375-380) — confirm, then app.setClipboardText. */
function callCopyToClipboard(text: string | null): void {
  if (text == null) return;
  showConfirmDialog(bundleGet('confirm'), bundleFormat('clipboardcopy', [text]), () => {
    void navigator.clipboard?.writeText?.(text);
  });
}

/** Core.app.openURI on the web (window.open + "@linkfail" fallback). */
function openURIWeb(url: string): void {
  let opened = false;
  try {
    opened = typeof window !== 'undefined' && window.open(url, '_blank', 'noopener') != null;
  } catch {
    opened = false;
  }
  if (!opened) UI.showInfoFade(bundleGet('linkfail'));
}

// ===========================================================================
// The dispatcher (Net.handleClientReceived → packet.handleClient)
// ===========================================================================

/**
 * Handles one server→client in-world packet. Returns whether the id belongs
 * to the message family (unknown ids keep the unhandled-discard path).
 * Parse errors are logged and swallowed — Java would drop the connection on
 * a read error (Net.handleException), but this partial in-world layer keeps
 * the session alive (documented deviation).
 */
export function handleNetMessagePacket(id: number, data: Uint8Array): boolean {
  const read = new PacketReader(data);
  try {
    switch (id) {
      case PACKET_ANNOUNCE:
        callAnnounce(read.str());
        return true;
      case PACKET_INFO_MESSAGE:
        callInfoMessage(read.str());
        return true;
      case PACKET_INFO_TOAST:
        callInfoToast(read.str(), read.f());
        return true;
      case PACKET_INFO_POPUP:
      case PACKET_INFO_POPUP_RELIABLE: {
        // 7-arg overload (no id): [msg][dur][align][top][left][bottom][right]
        const message = read.str();
        const duration = read.f();
        const align = read.i();
        showInfoPopup(message, null, duration, align, read.i(), read.i(), read.i(), read.i());
        return true;
      }
      case PACKET_INFO_POPUP_2:
      case PACKET_INFO_POPUP_RELIABLE_2: {
        // 8-arg overload (with id): [msg][id][dur][align][top][left][bottom][right]
        const message = read.str();
        const idStr = read.str();
        const duration = read.f();
        const align = read.i();
        showInfoPopup(message, idStr, duration, align, read.i(), read.i(), read.i(), read.i());
        return true;
      }
      case PACKET_SET_HUD_TEXT:
      case PACKET_SET_HUD_TEXT_RELIABLE:
        callSetHudText(read.str());
        return true;
      case PACKET_HIDE_HUD_TEXT:
        callHideHudText();
        return true;
      case PACKET_MENU:
        callMenu(read.i(), read.str(), read.str(), readStringArray(read));
        return true;
      case PACKET_FOLLOW_UP_MENU:
        callFollowUpMenu(read.i(), read.str(), read.str(), readStringArray(read));
        return true;
      case PACKET_HIDE_FOLLOW_UP_MENU:
        callHideFollowUpMenu(read.i());
        return true;
      case PACKET_TEXT_INPUT:
        // 6-arg overload → allowEmpty = false (Menus.java L244-247).
        callTextInput(read.i(), read.str(), read.str(), read.i(), read.str(), read.bool(), false);
        return true;
      case PACKET_TEXT_INPUT_2:
        // 7-arg overload with allowEmpty (Menus.java L249-260).
        callTextInput(read.i(), read.str(), read.str(), read.i(), read.str(), read.bool(), read.bool());
        return true;
      case PACKET_SEND_MESSAGE:
        // SendMessageCallPacket (id 106) — 1-arg (L322-329): [message].
        callSendMessage1(read.str());
        return true;
      case PACKET_SEND_MESSAGE_2: {
        // SendMessageCallPacket2 (id 107) — 3-arg (L306-320):
        // [message][unformatted][playersender: i32 id, -1 = null].
        const message = read.str();
        const unformatted = read.str();
        const playersender = read.i();
        callSendMessage3(message, unformatted, playersender);
        return true;
      }
      case PACKET_OPEN_URI:
        callOpenURI(read.str());
        return true;
      case PACKET_COPY_TO_CLIPBOARD:
        callCopyToClipboard(read.str());
        return true;
      case PACKET_MENU_CHOOSE:
        // Server→client broadcast of someone's choice: the client-side
        // listener list is empty in vanilla (Menus.java L234-242) — parse
        // ([playerId][menuId][option]) and ignore.
        read.i(); read.i(); read.i();
        return true;
      default:
        return false;
    }
  } catch (e) {
    console.warn(`[net-rx] message packet id=${id} parse failed (${e instanceof Error ? e.message : String(e)})`);
    return true;
  }
}

/** Whether the id is one of the handled message packets (queue gating). */
export function isNetMessagePacket(id: number): boolean {
  switch (id) {
    case PACKET_ANNOUNCE:
    case PACKET_INFO_MESSAGE:
    case PACKET_INFO_TOAST:
    case PACKET_INFO_POPUP:
    case PACKET_INFO_POPUP_2:
    case PACKET_INFO_POPUP_RELIABLE:
    case PACKET_INFO_POPUP_RELIABLE_2:
    case PACKET_SET_HUD_TEXT:
    case PACKET_SET_HUD_TEXT_RELIABLE:
    case PACKET_HIDE_HUD_TEXT:
    case PACKET_MENU:
    case PACKET_FOLLOW_UP_MENU:
    case PACKET_HIDE_FOLLOW_UP_MENU:
    case PACKET_TEXT_INPUT:
    case PACKET_TEXT_INPUT_2:
    case PACKET_SEND_MESSAGE:
    case PACKET_SEND_MESSAGE_2:
    case PACKET_OPEN_URI:
    case PACKET_COPY_TO_CLIPBOARD:
    case PACKET_MENU_CHOOSE:
      return true;
    default:
      return false;
  }
}

// ===========================================================================
// Registration (Java needs none — ui.* and Call are global; the port wires
// the dispatcher once when the HUD is built, next to initMessagesUI)
// ===========================================================================

let registered = false;

/** Called from hud.ts's HUD build — registers the packet dispatcher. */
export function initNetMessagesUI(): void {
  if (registered) return;
  registered = true;

  registerInWorldPacketHandler({
    handle: handleNetMessagePacket,
    knows: isNetMessagePacket,
  });

  // Java clears dialogs/popups with the scene on world reset (Menus' dialogs
  // die with the scene graph); this port's scene persists across maps.
  Events.on(ResetEvent, () => {
    followUpMenus.clear();
    netPopups.clear();
  });
}
