/**
 * file-picker.ts — user-activation-safe file chooser for scene buttons.
 *
 * Java reference (v146) — the mod import chain this serves:
 * - mindustry/ui/dialogs/ModsDialog.java L154-169: the "@mod.import.file"
 *   button hides its sub-dialog, then `FileChooser.open("zip", "jar")` →
 *   `.submitMulti(files -> … mods.importMod(file) …)`.
 * - mindustry/ui/FileChooser.java L43-45 (open(extensions)) and L88-93
 *   (submitMulti → allowMultiple = true → Vars.platform.showFileChooser(params)).
 * - mindustry/core/Platform.java L118-120: `showFileChooser(FileChooserParams)`
 *   is a PLATFORM hook — every backend opens the OS-native chooser straight
 *   from the button tap:
 *     · desktop  — DesktopLauncher.java L346-372: native
 *       FileDialogs.openFileDialog(title, lastDir, {"*.zip","*.jar"}, …, allowMultiple);
 *     · android  — AndroidLauncher.java L130-188: ACTION_OPEN_DOCUMENT intent
 *       (+CATEGORY_OPENABLE, EXTRA_ALLOW_MULTIPLE) → startActivityForResult;
 *     · ios      — IOSLauncher.java L43-110: UIDocumentBrowserViewController.
 *
 * Web port: the "OS chooser" equivalent is a hidden `<input type=file>`'s
 * `.click()` — but browsers only honor that call inside the DOM
 * user-activation window (mobile Safari requires it outright). The arc scene
 * processes taps from a queue drained in the app loop (rAF —
 * boot/launcher.ts L562 `input.update()` → WebInput.drain() → Scene.touchUp →
 * Button.clicked), so a click callback runs OUTSIDE any DOM gesture and its
 * `input.click()` is silently ignored on mobile — the tap appeared to do
 * nothing (W22-M2 issue: no file picker on the mod import button).
 *
 * This is the same class of bug as the mobile soft keyboard (W17-A9 R9-20,
 * widgets.ts `installTextFieldGestureFocusHook`) and gets the same fix shape:
 * a capture-phase DOM listener performs the activation-requiring call
 * synchronously inside the real gesture, and the game-side clicked() callback
 * consumes the result afterwards:
 *
 *  1. markFilePickerTarget(element, request) — tags a scene element as "a
 *     tap here opens a file picker with this accept/multiple" (WeakMap) and
 *     installs the hook (once).
 *  2. The DOM `pointerup` hook hit-tests the tap through Core.scene (same
 *     hit path as the TextField gesture hook), walks the parent chain to a
 *     tagged element and calls `input.click()` INSIDE the gesture — the
 *     iOS/Android/desktop system pickers open here, like the Java platforms.
 *  3. The button's clicked() callback (rAF) calls openFilePickerFor(request,
 *     onPicked): it binds to the gesture-opened session and receives the
 *     chosen files when the input's `change` lands — both orders are covered
 *     (file picked before OR after the callback runs; the rAF loop can be
 *     suspended by the native sheet on iOS). A cancelled picker imports
 *     nothing, exactly like a cancelled Java chooser. If no session exists
 *     (hook miss) it opens the input directly — the desktop fallback, where
 *     the tap's transient activation is still live.
 */

import { Core } from '../../core';
import { isDisabledElem, type Element } from './element';

// ─────────────────────────────────────────────────────────────────────────────
// request / session
// ─────────────────────────────────────────────────────────────────────────────

/** What to open (Java FileChooserParams: extensions → accept, allowMultiple). */
export interface FilePickerRequest {
  /** input[accept] — extension filter list, e.g. ".zip,.jar". */
  accept?: string;
  /** Java FileChooserParams.allowMultiple (set by submitMulti). */
  multiple?: boolean;
}

/**
 * One picker lifecycle. `state`:
 * - 'open'   — sheet up, waiting for files (consumer may attach meanwhile);
 * - 'picked' — files chosen (change fired) but not yet delivered;
 * - 'closed' — cancelled (or delivered); a matching openFilePickerFor() call
 *   sees it and does nothing — a cancelled chooser never re-opens, matching
 *   Java (submitMulti simply never runs).
 */
interface PickerSession {
  state: 'open' | 'picked' | 'closed';
  files: File[] | null;
  onPicked: ((files: File[]) => void) | null;
}

/** The picker opened by the most recent DOM gesture (or legacy open). */
let currentSession: PickerSession | null = null;

// ─────────────────────────────────────────────────────────────────────────────
// input open / delivery
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Creates the hidden input and (synchronously) clicks it. MUST run inside a
 * DOM user gesture for mobile pickers — that is why the hook below calls it
 * from the pointerup handler, and why the legacy path only works on desktop.
 * Styled rendered-but-invisible (fixed/1px/opacity .01 — the same styling as
 * the TextField hidden input, widgets.ts acquireHiddenInput): `display:none`
 * has WebKit quirks with programmatic activation on some iOS versions.
 */
function openInput(request: FilePickerRequest, onPicked: ((files: File[]) => void) | null): void {
  if (typeof document === 'undefined') return;
  const input = document.createElement('input');
  input.type = 'file';
  if (request.accept != null && request.accept.length > 0) input.accept = request.accept;
  input.multiple = request.multiple === true;
  Object.assign(input.style, {
    position: 'fixed', top: '0px', left: '0px', width: '1px', height: '1px',
    opacity: '0.01', border: 'none', zIndex: '-1', pointerEvents: 'none',
  });
  const session: PickerSession = { state: 'open', files: null, onPicked };
  input.addEventListener('change', () => {
    const files = Array.from(input.files ?? []);
    input.remove();
    if (files.length === 0) {
      session.state = 'closed';
      return;
    }
    session.files = files;
    session.state = 'picked';
    deliver(session);
  });
  input.addEventListener('cancel', () => {
    input.remove();
    session.files = null;
    session.state = 'closed';
  });
  document.body.appendChild(input);
  input.click();
  currentSession = session;
}

/** Delivers a picked session to its consumer (one-shot; resets afterwards). */
function deliver(session: PickerSession): void {
  const cb = session.onPicked;
  const files = session.files;
  if (cb == null || files == null) return;
  session.onPicked = null;
  session.files = null;
  session.state = 'closed';
  if (currentSession === session) currentSession = null;
  cb(files);
}

// ─────────────────────────────────────────────────────────────────────────────
// public API
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The game-side entry (the button's clicked() callback): attaches the import
 * continuation to the gesture-opened picker, or — when the gesture hook
 * missed the tap — opens the picker directly (desktop browsers honor
 * input.click() while the tap's transient activation is still live).
 */
export function openFilePickerFor(request: FilePickerRequest, onPicked: (files: File[]) => void): void {
  const s = currentSession;
  if (s != null) {
    if (s.state === 'closed') {
      // The gesture-opened picker already ran its course (cancelled before
      // this callback was processed). A cancelled chooser imports nothing
      // and never re-opens — clear the stale session and return.
      currentSession = null;
      return;
    }
    s.onPicked = onPicked;
    if (s.state === 'picked') deliver(s); // files already chosen (iOS order)
    return;
  }
  openInput(request, onPicked); // legacy/desktop fallback
}

/**
 * Tags a scene element: a DOM-gesture tap that hit-tests to this element (or
 * a child of it) opens the file picker synchronously inside the gesture —
 * the only moment mobile browsers open a system file chooser at all.
 */
export function markFilePickerTarget(el: Element, request: FilePickerRequest): void {
  pickerTargets.set(el, request);
  installGestureHook();
}

// ─────────────────────────────────────────────────────────────────────────────
// DOM gesture hook (cf. widgets.ts installTextFieldGestureFocusHook)
// ─────────────────────────────────────────────────────────────────────────────

/** Tagged elements → the picker request they should open. */
const pickerTargets = new WeakMap<Element, FilePickerRequest>();
let hookInstalled = false;

function installGestureHook(): void {
  if (hookInstalled || typeof window === 'undefined') return;
  hookInstalled = true;
  window.addEventListener('pointerup', (e: PointerEvent) => {
    // primary activation only — a mouse right/middle-button release opens nothing
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // only taps on the game canvas (dialog DOM overlays must not re-trigger)
    if (!(e.target instanceof HTMLCanvasElement)) return;
    const scene = Core.scene;
    if (scene == null) return;
    const rect = e.target.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    // same hit path as Scene.touchUp (deepest touchable element, then up the
    // parent chain to a tagged target)
    let el: Element | null = scene.hit(x, y, true);
    while (el != null && !pickerTargets.has(el)) el = el.parent;
    if (el == null) return;
    if (isDisabledElem(el)) return;
    // A fresh session REPLACES any older one: while a picker sheet is up the
    // page receives no pointer input (OS modality), so a pointerup here means
    // the previous session is a zombie (e.g. an old iOS that never fires the
    // input's `cancel` on dismissal) — it must never block the next import.
    openInput(pickerTargets.get(el)!, null);
  }, true);
}
