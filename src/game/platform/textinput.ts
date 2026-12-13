/**
 * platform/textinput.ts — W22-M1 (Issue 3): browser-native text input for
 * touch devices (`window.prompt`), the web equivalent of Java's
 * `Core.input.getTextInput` platform dialog.
 *
 * Java evidence (v146, 1:1 chain):
 *   - mindustry/core/UI.java L309-357 `showTextInput(...)`: THE unified text
 *     input entry. `if(mobile)` (L310) → `Core.input.getTextInput(new
 *     TextInput{{ title, text=def, numeric, maxLength, accepted=confirmed,
 *     canceled=closed, allowEmpty, message }})` (L313-322) — the native OS
 *     input dialog; `else` (L323-355) → scene `Dialog` + `TextField` modal
 *     (Cancel/OK 120x54, OK disabled while empty unless allowEmpty, Enter
 *     confirms, keyboard focus — L324-354). Desktop/mobile both exist in the
 *     original; only the INPUT SURFACE differs.
 *   - arc/arc-core/src/arc/Input.java L231-241: `getTextInput(TextInput)` —
 *     "System dependent method to input a string of text. A dialog box will
 *     be created with the given title..."; `isShowingTextInput()` — mobile
 *     only. `TextInput` params (L379-390): multiline/allowEmpty/title/text/
 *     message/numeric/accepted/canceled/maxLength.
 *   - arc/backends/backend-android/.../AndroidInput.java L136-195: the mobile
 *     "modal" IS the native OS AlertDialog (EditText, OK →
 *     `info.accepted.get(input.getText().toString())`, Cancel/dismiss →
 *     `info.canceled.run()`, soft keyboard via SOFT_INPUT_STATE_ALWAYS_VISIBLE
 *     L190-193). Browsers have exactly one such synchronous native dialog:
 *     `window.prompt(title, current)` — OK → string, Cancel → null.
 *   - arc/arc-core/src/arc/scene/ui/TextField.java L167-194 `addInputDialog`
 *     (`//mobile only`): tapping a scene TextField on mobile redirects to
 *     `Core.input.getTextInput` instead of in-canvas typing — the same
 *     redirect this module provides for the port's TextField tap bridge
 *     (arc/scene/widgets.ts openOsInputDialog).
 *
 * Design (mirrors the existing openOsTextInput boolean-gate idiom):
 *   `requestText(opts, cb)` returns TRUE when the input was collected via the
 *   native prompt (touch devices) — callers then stop. FALSE = not a touch
 *   device (or prompt unavailable): the caller runs its EXISTING desktop
 *   branch (canvas modal Dialog / the W15-P2 DOM keyboard bar for
 *   `?device=mobile` desktop testing). Desktop behavior is unchanged.
 *
 * Known limitation (TODO, documented): `window.prompt` is single-line —
 * multiline inputs (message-block editing, TextInput.multiline) lose typed
 * newlines on touch devices; the initial multiline text is preserved and
 * editable as one line. "可输入、可用" (the W22 alignment bar) is met; a
 * dedicated multiline sheet would be a future wave.
 */

// -- touch device detection ---------------------------------------------------

/**
 * True when this browser runs on a phone/tablet — the platform-level analog of
 * Java `Core.app.isMobile()` (Vars.java L378 `mobile = Core.app.isMobile() ||
 * testMobile`; UI.showTextInput branches on that flag). Detection (in order):
 *   1. `matchMedia('(pointer: coarse)')` — primary pointer is touch.
 *   2. Mobile UA strings (Android/iPhone/iPad/…/Mobile).
 *   3. iPadOS 13+ desktop-mode Safari: Macintosh UA + >1 touch points.
 *   4. Legacy `'ontouchstart' in window` — only with NO fine primary pointer
 *      (a touchscreen laptop keeps its fine pointer → stays desktop, exactly
 *      like a Java desktop build with a touchscreen never opens the OS input
 *      dialog).
 * Mirrors mindustry/core/vars.ts autoDetectMobile() (kept separate for
 * layering: platform must not import mindustry; that one also feeds the
 * `?device=`/keyboard-pref boot mode, this one is raw platform truth).
 * Frozen for the page load, like every other boot-time signal here.
 */
export function isTouchDevice(): boolean {
  if (touchDeviceCache !== null) return touchDeviceCache;
  touchDeviceCache = detectTouchDevice();
  return touchDeviceCache;
}

let touchDeviceCache: boolean | null = null;

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) {
      return true;
    }
  } catch { /* matchMedia unavailable — fall through */ }
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const ua = nav?.userAgent ?? '';
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua)) {
    return true;
  }
  // iPadOS desktop-mode Safari: Macintosh UA with >1 touch points.
  const touchPoints = nav?.maxTouchPoints ?? 0;
  if (/Macintosh/.test(ua) && touchPoints > 1) return true;
  // Legacy touch signal ('ontouchstart' in window || maxTouchPoints > 0),
  // only without a fine primary pointer.
  if ('ontouchstart' in window || touchPoints > 0) {
    try {
      if (typeof window.matchMedia !== 'function' || !window.matchMedia('(pointer: fine)').matches) {
        return true;
      }
    } catch { return true; }
  }
  return false;
}

// -- unified native text input ------------------------------------------------

/** Options for {@link requestText} — arc Input.TextInput (Input.java L379-390). */
export interface RequestTextOpts {
  /** TextInput.title — the prompt heading line (dialog title on Android). */
  title?: string;
  /** TextInput.message — extra description line under the title. */
  message?: string;
  /** TextInput.text — the current/default value (prompt's prefilled input). */
  text?: string;
  /** TextInput.maxLength — the result is sliced to this length. */
  maxLength?: number;
  /** TextInput.multiline — noted limitation: prompt() is single-line. */
  multiline?: boolean;
  /** TextInput.numeric — non-digit characters are stripped from the result. */
  numeric?: boolean;
  /**
   * TextInput.allowEmpty (default true). false → an empty/whitespace result
   * is dropped without calling the callback (the Java native dialog disables
   * its OK button while empty — AndroidInput.java L180-188, L186-188).
   */
  allowEmpty?: boolean;
  /** TextInput.canceled — the prompt was dismissed (Cancel / null result). */
  canceled?: () => void;
}

/**
 * The unified text-input entry (W22-M1): on touch devices it opens the
 * browser-native `window.prompt(title, current)` — the exact analog of the
 * Java mobile branch (UI.java L310-322 → Core.input.getTextInput). On
 * non-touch devices it does nothing and returns FALSE so the caller keeps its
 * existing desktop modal.
 *
 * Semantics (matching AndroidInput.java L159-161):
 *   - OK + text   → `accepted(text)` (after maxLength/numeric/allowEmpty
 *                   normalization), returns true.
 *   - Cancel/null → `opts.canceled?.()`, returns true.
 *   - not touch / no window.prompt → returns false (caller's desktop branch).
 *
 * prompt() is synchronous and natively modal: the game loop is paused while
 * it is open (stronger than Java's AlertDialog, which only blocks input) and
 * no canvas gestures can leak through — the gesturedetector osInputOpen()
 * guard is not needed for this path.
 */
export function requestText(opts: RequestTextOpts, accepted: (text: string) => void): boolean {
  if (!isTouchDevice()) return false;
  if (typeof window === 'undefined' || typeof window.prompt !== 'function') return false;

  const heading = [opts.title ?? '', opts.message ?? '']
    .filter((part) => part.length > 0)
    .join('\n');
  const result = window.prompt(heading.length > 0 ? heading : '', opts.text ?? '');
  if (result === null) {
    // Cancel / dismiss — AndroidInput L160-161: canceled.run().
    opts.canceled?.();
    return true;
  }

  let text: string = result;
  if (opts.numeric === true) {
    // AndroidInput L144-146: TYPE_CLASS_NUMBER keyboard — the web prompt
    // cannot switch its input type, so digits are filtered from the result.
    text = text.replace(/[^0-9]/g, '');
  }
  if (opts.maxLength != null && opts.maxLength > 0 && text.length > opts.maxLength) {
    // AndroidInput L147-149: LengthFilter(maxLength).
    text = text.slice(0, opts.maxLength);
  }
  if (opts.allowEmpty === false && text.trim().length === 0) {
    // Java native dialog refuses empty on OK (button disabled while empty);
    // the prompt cannot disable its OK — drop the empty accept silently
    // (same treatment as ui/mobileui.ts promptText's DOM-bar branch).
    return true;
  }
  accepted(text);
  return true;
}
