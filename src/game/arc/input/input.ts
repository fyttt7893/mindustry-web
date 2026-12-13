/**
 * Input — port of arc.Input + arc.input.{KeyCode, InputEventQueue} for the web.
 *
 * Sources:
 *   /home/z/mindustry-ref/arc/arc-core/src/arc/Input.java           (API surface)
 *   /home/z/mindustry-ref/arc/arc-core/src/arc/input/KeyCode.java   (exact names)
 *   /home/z/mindustry-ref/arc/arc-core/src/arc/input/InputEventQueue.java (frame queue)
 *   /home/z/mindustry-ref/arc/arc-core/src/arc/input/KeyboardDevice.java
 *       (keyDown = held, keyTap = pressed since last frame boundary,
 *        keyRelease = released since last frame boundary)
 *
 * Semantics (KeyboardDevice port):
 *   - update() is called ONCE PER FRAME by the app loop (start of frame).
 *     It clears the just-pressed/just-released sets, then drains the event
 *     queue collected since the previous frame into the processor (the Scene),
 *     updating key state along the way. keyTap() is therefore true for the
 *     whole frame in which a key press was delivered — matching arc, where
 *     postUpdate clears at the end of the frame.
 *   - Mouse buttons participate in the same key state (mouseLeft etc.).
 *
 * Coordinates: mouseX/mouseY are canvas CSS pixels (offsetX/Y space) — the same
 * logical space the Scene/UI projection uses; devicePixelRatio scaling is the
 * renderer's business. Pointer events unify mouse + touch; the primary pointer
 * drives mouseX/mouseY, non-primary pointers only while pressed.
 *
 * Wheel: browser deltas (pixels/lines/pages) are normalized to pixels, then
 * emitted as SCROLLED events of ±1 per ~50px accumulated — notch-like behavior
 * for both real wheels and trackpads (the Scene only uses the sign).
 */

/** arc KeyCode — names ported EXACTLY from arc/input/KeyCode.java
 *  (values are the arc member names as strings; bundle/rebind code uses
 *  `key.<name>.toLowerCase()` style keys). */
export enum KeyCode {
  // controller general
  controllerA = 'controllerA',
  controllerB = 'controllerB',
  controllerX = 'controllerX',
  controllerY = 'controllerY',
  controllerGuide = 'controllerGuide',
  controllerLBumper = 'controllerLBumper',
  controllerRBumper = 'controllerRBumper',
  controllerBack = 'controllerBack',
  controllerStart = 'controllerStart',
  controllerLStick = 'controllerLStick',
  controllerRStick = 'controllerRStick',
  // pov
  controllerdPadUp = 'controllerdPadUp',
  controllerdPadDown = 'controllerdPadDown',
  controllerdPadLeft = 'controllerdPadLeft',
  controllerdPadRight = 'controllerdPadRight',
  // controller axes
  controllerLTrigger = 'controllerLTrigger',
  controllerRTrigger = 'controllerRTrigger',
  controllerLStickYAxis = 'controllerLStickYAxis',
  controllerLStickXAxis = 'controllerLStickXAxis',
  controllerRStickYAxis = 'controllerRStickYAxis',
  controllerRStickXAxis = 'controllerRStickXAxis',
  // mouse
  mouseLeft = 'mouseLeft',
  mouseRight = 'mouseRight',
  mouseMiddle = 'mouseMiddle',
  mouseBack = 'mouseBack',
  mouseForward = 'mouseForward',
  // scroll
  scroll = 'scroll',
  // keyboard
  anyKey = 'anyKey',
  num0 = 'num0',
  num1 = 'num1',
  num2 = 'num2',
  num3 = 'num3',
  num4 = 'num4',
  num5 = 'num5',
  num6 = 'num6',
  num7 = 'num7',
  num8 = 'num8',
  num9 = 'num9',
  a = 'a',
  altLeft = 'altLeft',
  altRight = 'altRight',
  apostrophe = 'apostrophe',
  at = 'at',
  b = 'b',
  back = 'back',
  backslash = 'backslash',
  c = 'c',
  call = 'call',
  camera = 'camera',
  clear = 'clear',
  comma = 'comma',
  d = 'd',
  del = 'del',
  backspace = 'backspace',
  forwardDel = 'forwardDel',
  dpadCenter = 'dpadCenter',
  dpadDown = 'dpadDown',
  dpadLeft = 'dpadLeft',
  dpadRight = 'dpadRight',
  dpadUp = 'dpadUp',
  center = 'center',
  down = 'down',
  left = 'left',
  right = 'right',
  up = 'up',
  e = 'e',
  endcall = 'endcall',
  enter = 'enter',
  envelope = 'envelope',
  equals = 'equals',
  explorer = 'explorer',
  f = 'f',
  focus = 'focus',
  g = 'g',
  backtick = 'backtick',
  h = 'h',
  headsetHook = 'headsetHook',
  home = 'home',
  i = 'i',
  j = 'j',
  k = 'k',
  l = 'l',
  leftBracket = 'leftBracket',
  m = 'm',
  mediaFastForward = 'mediaFastForward',
  mediaNext = 'mediaNext',
  mediaPlayPause = 'mediaPlayPause',
  mediaPrevious = 'mediaPrevious',
  mediaRewind = 'mediaRewind',
  mediaStop = 'mediaStop',
  menu = 'menu',
  minus = 'minus',
  mute = 'mute',
  n = 'n',
  notification = 'notification',
  num = 'num',
  o = 'o',
  p = 'p',
  period = 'period',
  plus = 'plus',
  pound = 'pound',
  power = 'power',
  q = 'q',
  r = 'r',
  rightBracket = 'rightBracket',
  s = 's',
  search = 'search',
  semicolon = 'semicolon',
  shiftLeft = 'shiftLeft',
  shiftRight = 'shiftRight',
  slash = 'slash',
  softLeft = 'softLeft',
  softRight = 'softRight',
  space = 'space',
  star = 'star',
  sym = 'sym',
  t = 't',
  tab = 'tab',
  u = 'u',
  unknown = 'unknown',
  v = 'v',
  volumeDown = 'volumeDown',
  volumeUp = 'volumeUp',
  w = 'w',
  x = 'x',
  y = 'y',
  z = 'z',
  metaAltLeftOn = 'metaAltLeftOn',
  metaAltOn = 'metaAltOn',
  metaAltRightOn = 'metaAltRightOn',
  metaShiftLeftOn = 'metaShiftLeftOn',
  metaShiftOn = 'metaShiftOn',
  metaShiftRightOn = 'metaShiftRightOn',
  metaSymOn = 'metaSymOn',
  controlLeft = 'controlLeft',
  controlRight = 'controlRight',
  escape = 'escape',
  end = 'end',
  insert = 'insert',
  pageUp = 'pageUp',
  pageDown = 'pageDown',
  pictSymbols = 'pictSymbols',
  switchCharset = 'switchCharset',
  buttonCircle = 'buttonCircle',
  buttonA = 'buttonA',
  buttonB = 'buttonB',
  buttonC = 'buttonC',
  buttonX = 'buttonX',
  buttonY = 'buttonY',
  buttonZ = 'buttonZ',
  buttonL1 = 'buttonL1',
  buttonR1 = 'buttonR1',
  buttonL2 = 'buttonL2',
  buttonR2 = 'buttonR2',
  buttonThumbL = 'buttonThumbL',
  buttonThumbR = 'buttonThumbR',
  buttonStart = 'buttonStart',
  buttonSelect = 'buttonSelect',
  buttonMode = 'buttonMode',
  numpad0 = 'numpad0',
  numpad1 = 'numpad1',
  numpad2 = 'numpad2',
  numpad3 = 'numpad3',
  numpad4 = 'numpad4',
  numpad5 = 'numpad5',
  numpad6 = 'numpad6',
  numpad7 = 'numpad7',
  numpad8 = 'numpad8',
  numpad9 = 'numpad9',
  colon = 'colon',
  f1 = 'f1',
  f2 = 'f2',
  f3 = 'f3',
  f4 = 'f4',
  f5 = 'f5',
  f6 = 'f6',
  f7 = 'f7',
  f8 = 'f8',
  f9 = 'f9',
  f10 = 'f10',
  f11 = 'f11',
  f12 = 'f12',
  unset = 'unset',
  application = 'application',
  asterisk = 'asterisk',
  capsLock = 'capsLock',
  pause = 'pause',
  printScreen = 'printScreen',
  scrollLock = 'scrollLock',
}

/** arc KeyCode.all (declaration order preserved) */
export const KeyCodeAll: readonly KeyCode[] = (Object.keys(KeyCode) as (keyof typeof KeyCode)[])
  .map((k) => KeyCode[k as keyof typeof KeyCode]);

/** arc KeyCode.numbers */
export const KeyCodeNumbers: readonly KeyCode[] = [
  KeyCode.num0, KeyCode.num1, KeyCode.num2, KeyCode.num3, KeyCode.num4,
  KeyCode.num5, KeyCode.num6, KeyCode.num7, KeyCode.num8, KeyCode.num9,
];

/** arc KeyCode.KeyType */
export type KeyCodeType = 'key' | 'mouse' | 'controller' | 'scroll';

/** arc KeyCode.value display names (settings dialog / keybind UI). */
export const keyCodeNames: Record<KeyCode, string> = {
  controllerA: 'A', controllerB: 'B', controllerX: 'X', controllerY: 'Y',
  controllerGuide: 'Guide', controllerLBumper: 'L Bumper', controllerRBumper: 'R Bumper',
  controllerBack: 'Back', controllerStart: 'Start', controllerLStick: 'L Stick', controllerRStick: 'R Stick',
  controllerdPadUp: 'D-Pad Up', controllerdPadDown: 'D-Pad Down', controllerdPadLeft: 'D-Pad Left', controllerdPadRight: 'D-Pad Right',
  controllerLTrigger: 'L Trigger', controllerRTrigger: 'R Trigger',
  controllerLStickYAxis: 'L Stick Y Axis', controllerLStickXAxis: 'L Stick X Axis',
  controllerRStickYAxis: 'R Stick Y Axis', controllerRStickXAxis: 'R Stick X Axis',
  mouseLeft: 'Mouse Left', mouseRight: 'Mouse Right', mouseMiddle: 'Mouse Middle',
  mouseBack: 'Mouse Back', mouseForward: 'Mouse Forward',
  scroll: 'Scrollwheel',
  anyKey: 'Any Key',
  num0: '0', num1: '1', num2: '2', num3: '3', num4: '4',
  num5: '5', num6: '6', num7: '7', num8: '8', num9: '9',
  a: 'A', altLeft: 'L-Alt', altRight: 'R-Alt', apostrophe: "'", at: '@',
  b: 'B', back: 'Back', backslash: '\\', c: 'C', call: 'Call', camera: 'Camera',
  clear: 'Clear', comma: ',', d: 'D', del: 'Delete', backspace: 'Delete',
  forwardDel: 'Forward Delete', dpadCenter: 'Center', dpadDown: 'Down', dpadLeft: 'Left',
  dpadRight: 'Right', dpadUp: 'Up', center: 'Center', down: 'Down', left: 'Left',
  right: 'Right', up: 'Up', e: 'E', endcall: 'End Call', enter: 'Enter',
  envelope: 'Envelope', equals: '=', explorer: 'Explorer', f: 'F', focus: 'Focus',
  g: 'G', backtick: '`', h: 'H', headsetHook: 'Headset Hook', home: 'Home',
  i: 'I', j: 'J', k: 'K', l: 'L', leftBracket: '[', m: 'M',
  mediaFastForward: 'Fast Forward', mediaNext: 'Next Media', mediaPlayPause: 'Play/Pause',
  mediaPrevious: 'Prev Media', mediaRewind: 'Rewind', mediaStop: 'Stop Media',
  menu: 'Menu', minus: '-', mute: 'Mute', n: 'N', notification: 'Notification',
  num: 'Num', o: 'O', p: 'P', period: '.', plus: 'Plus', pound: '#', power: 'Power',
  q: 'Q', r: 'R', rightBracket: ']', s: 'S', search: 'Search', semicolon: ';',
  shiftLeft: 'L-Shift', shiftRight: 'R-Shift', slash: '/', softLeft: 'Soft Left',
  softRight: 'Soft Right', space: 'Space', star: '*', sym: 'SYM', t: 'T', tab: 'Tab',
  u: 'U', unknown: 'Unknown', v: 'V', volumeDown: 'Volume Down', volumeUp: 'Volume Up',
  w: 'W', x: 'X', y: 'Y', z: 'Z',
  metaAltLeftOn: '9', metaAltOn: 'Soft Right', metaAltRightOn: 'D',
  metaShiftLeftOn: 'Explorer', metaShiftOn: 'Soft Left', metaShiftRightOn: 'null', metaSymOn: 'Back',
  controlLeft: 'L-Ctrl', controlRight: 'R-Ctrl', escape: 'Escape', end: 'End',
  insert: 'Insert', pageUp: 'Page Up', pageDown: 'Page Down', pictSymbols: 'PICTSYMBOLS',
  switchCharset: 'switchCharset', buttonCircle: 'F12', buttonA: 'A Button', buttonB: 'B Button',
  buttonC: 'C Button', buttonX: 'X Button', buttonY: 'Y Button', buttonZ: 'Z Button',
  buttonL1: 'L1 Button', buttonR1: 'R1 Button', buttonL2: 'L2 Button', buttonR2: 'R2 Button',
  buttonThumbL: 'Left Thumb', buttonThumbR: 'Right Thumb', buttonStart: 'Start',
  buttonSelect: 'Select', buttonMode: 'Button Mode',
  numpad0: 'Numpad 0', numpad1: 'Numpad 1', numpad2: 'Numpad 2', numpad3: 'Numpad 3',
  numpad4: 'Numpad 4', numpad5: 'Numpad 5', numpad6: 'Numpad 6', numpad7: 'Numpad 7',
  numpad8: 'Numpad 8', numpad9: 'Numpad 9',
  colon: ':', f1: 'F1', f2: 'F2', f3: 'F3', f4: 'F4', f5: 'F5', f6: 'F6',
  f7: 'F7', f8: 'F8', f9: 'F9', f10: 'F10', f11: 'F11', f12: 'F12',
  unset: 'Unset', application: 'Application', asterisk: '*', capsLock: 'Caps Lock',
  pause: 'Pause', printScreen: 'Print Screen', scrollLock: 'Scroll Lock',
};

/** arc.input.InputProcessor — the event sink (the Scene implements this). */
export interface InputProcessor {
  keyDown(keyCode: KeyCode): boolean;
  keyUp(keyCode: KeyCode): boolean;
  keyTyped(character: string): boolean;
  touchDown(screenX: number, screenY: number, pointer: number, button: KeyCode): boolean;
  touchUp(screenX: number, screenY: number, pointer: number, button: KeyCode): boolean;
  touchDragged(screenX: number, screenY: number, pointer: number): boolean;
  mouseMoved(screenX: number, screenY: number): boolean;
  scrolled(amountX: number, amountY: number): boolean;
}

/** arc.Input API surface required by Core.input. */
export interface InputApi {
  mouseX: number;
  mouseY: number;
  /** key held (arc keyDown) */
  keyDown(key: KeyCode): boolean;
  /** key just pressed this frame (arc keyTap) */
  keyTap(key: KeyCode): boolean;
  /** alias of keyTap (arc InputDevice naming) */
  keyPress(key: KeyCode): boolean;
  /** key just released this frame (arc keyRelease) */
  keyRelease(key: KeyCode): boolean;
  shift(): boolean;
  ctrl(): boolean;
  alt(): boolean;
  isTouched(): boolean;
  isTouched(pointer: number): boolean;
  justTouched(): boolean;
  getTouchesCount(): number;
  getKeyName(code: KeyCode): string;
  /** frame boundary: clears just-sets then drains the event queue */
  update(): void;
  /**
   * W19-B3 R10: the InputMultiplexer's SECOND/THIRD legs. Java multiplexes
   * every input event over [Scene, GestureDetector, InputHandler]
   * (InputHandler.add, InputHandler.java L2240-2245; InputMultiplexer.java
   * L61-155 — stop at the first processor that returns true). The port's
   * WebInput has a single processor (the Scene); the fallthrough receives
   * every touch event the Scene did NOT handle — exactly the events Java
   * would forward to the GestureDetector + raw InputHandler legs. Mobile
   * input installs the GestureDetector here (gesturedetector.ts attach());
   * desktop leaves it null (no detector in desktop mode).
   */
  setFallthroughProcessor(processor: InputProcessor | null): void;
}

// ─────────────────────────────────────────────────────────────────────────────
// DOM event.code → KeyCode translation (exact arc naming)
// ─────────────────────────────────────────────────────────────────────────────

const CODE_TO_KEY: Record<string, KeyCode> = {
  KeyA: KeyCode.a, KeyB: KeyCode.b, KeyC: KeyCode.c, KeyD: KeyCode.d, KeyE: KeyCode.e,
  KeyF: KeyCode.f, KeyG: KeyCode.g, KeyH: KeyCode.h, KeyI: KeyCode.i, KeyJ: KeyCode.j,
  KeyK: KeyCode.k, KeyL: KeyCode.l, KeyM: KeyCode.m, KeyN: KeyCode.n, KeyO: KeyCode.o,
  KeyP: KeyCode.p, KeyQ: KeyCode.q, KeyR: KeyCode.r, KeyS: KeyCode.s, KeyT: KeyCode.t,
  KeyU: KeyCode.u, KeyV: KeyCode.v, KeyW: KeyCode.w, KeyX: KeyCode.x, KeyY: KeyCode.y,
  KeyZ: KeyCode.z,
  Digit0: KeyCode.num0, Digit1: KeyCode.num1, Digit2: KeyCode.num2, Digit3: KeyCode.num3,
  Digit4: KeyCode.num4, Digit5: KeyCode.num5, Digit6: KeyCode.num6, Digit7: KeyCode.num7,
  Digit8: KeyCode.num8, Digit9: KeyCode.num9,
  Numpad0: KeyCode.numpad0, Numpad1: KeyCode.numpad1, Numpad2: KeyCode.numpad2,
  Numpad3: KeyCode.numpad3, Numpad4: KeyCode.numpad4, Numpad5: KeyCode.numpad5,
  Numpad6: KeyCode.numpad6, Numpad7: KeyCode.numpad7, Numpad8: KeyCode.numpad8,
  Numpad9: KeyCode.numpad9,
  NumpadAdd: KeyCode.plus, NumpadSubtract: KeyCode.minus, NumpadMultiply: KeyCode.asterisk,
  NumpadDivide: KeyCode.slash, NumpadDecimal: KeyCode.period, NumpadEnter: KeyCode.enter,
  ArrowLeft: KeyCode.left, ArrowRight: KeyCode.right, ArrowUp: KeyCode.up, ArrowDown: KeyCode.down,
  Escape: KeyCode.escape, Enter: KeyCode.enter, Tab: KeyCode.tab, Backspace: KeyCode.backspace,
  Delete: KeyCode.forwardDel, Insert: KeyCode.insert, Home: KeyCode.home, End: KeyCode.end,
  PageUp: KeyCode.pageUp, PageDown: KeyCode.pageDown, Space: KeyCode.space,
  ShiftLeft: KeyCode.shiftLeft, ShiftRight: KeyCode.shiftRight,
  ControlLeft: KeyCode.controlLeft, ControlRight: KeyCode.controlRight,
  AltLeft: KeyCode.altLeft, AltRight: KeyCode.altRight,
  MetaLeft: KeyCode.sym, MetaRight: KeyCode.sym,
  CapsLock: KeyCode.capsLock, NumLock: KeyCode.num, ScrollLock: KeyCode.scrollLock,
  Pause: KeyCode.pause, PrintScreen: KeyCode.printScreen, ContextMenu: KeyCode.menu,
  Backquote: KeyCode.backtick, Minus: KeyCode.minus, Equal: KeyCode.equals,
  BracketLeft: KeyCode.leftBracket, BracketRight: KeyCode.rightBracket,
  Backslash: KeyCode.backslash, Semicolon: KeyCode.semicolon, Quote: KeyCode.apostrophe,
  Comma: KeyCode.comma, Period: KeyCode.period, Slash: KeyCode.slash,
  IntlBackslash: KeyCode.backslash, IntlRo: KeyCode.backslash,
  F1: KeyCode.f1, F2: KeyCode.f2, F3: KeyCode.f3, F4: KeyCode.f4, F5: KeyCode.f5,
  F6: KeyCode.f6, F7: KeyCode.f7, F8: KeyCode.f8, F9: KeyCode.f9, F10: KeyCode.f10,
  F11: KeyCode.f11, F12: KeyCode.f12,
};

/** Translates a DOM KeyboardEvent.code into an arc KeyCode (null = unmapped). */
export function keyCodeFromEvent(e: { code: string; key: string }): KeyCode | null {
  const mapped = CODE_TO_KEY[e.code];
  if (mapped != null) return mapped;
  // fallbacks for exotic layouts where e.code is unusable
  if (e.key === 'Escape') return KeyCode.escape;
  if (e.key === 'Tab') return KeyCode.tab;
  if (e.key === 'Backspace') return KeyCode.backspace;
  return null;
}

function mouseButtonToKeyCode(button: number): KeyCode {
  switch (button) {
    case 1: return KeyCode.mouseMiddle;
    case 2: return KeyCode.mouseRight;
    case 3: return KeyCode.mouseBack;
    case 4: return KeyCode.mouseForward;
    default: return KeyCode.mouseLeft;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Event queue (arc InputEventQueue semantics)
// ─────────────────────────────────────────────────────────────────────────────

const enum Ev {
  KeyDown = 0, KeyUp = 1, KeyTyped = 2,
  TouchDown = 3, TouchUp = 4, TouchDragged = 5, MouseMoved = 6, Scrolled = 7,
}

interface QueueEvent {
  type: Ev;
  // keys
  key: KeyCode | null;
  character: string;
  // touch/mouse
  x: number;
  y: number;
  pointer: number;
  button: KeyCode | null;
  // scroll
  amountX: number;
  amountY: number;
}

function evKey(type: Ev, key: KeyCode | null, character = ''): QueueEvent {
  return { type, key, character, x: 0, y: 0, pointer: 0, button: null, amountX: 0, amountY: 0 };
}

function evTouch(type: Ev, x: number, y: number, pointer: number, button: KeyCode | null): QueueEvent {
  return { type, key: null, character: '', x, y, pointer, button, amountX: 0, amountY: 0 };
}

function evScroll(amountX: number, amountY: number): QueueEvent {
  return { type: Ev.Scrolled, key: null, character: '', x: 0, y: 0, pointer: 0, button: null, amountX, amountY };
}

/** Java Core.app.isMobile() for the input layer — the same boot global the
 * scene reads (arc/scene/scene.ts sceneIsMobile, set from Vars.mobile in
 * mindustry/core/vars.ts L501); the arc layer must not import mindustry/vars.
 * Used by acquirePointerIndex: on mobile the first touch finger takes pointer
 * index 0 (AndroidInput.getFreePointerIndex, AndroidInput.java L720-724). */
function inputIsMobile(): boolean {
  return (globalThis as unknown as { __mindustryMobile__?: boolean }).__mindustryMobile__ === true;
}

// ─────────────────────────────────────────────────────────────────────────────
// WebInput
// ─────────────────────────────────────────────────────────────────────────────

/** browser implementation of the arc Input backend */
export class WebInput implements InputApi {
  mouseX = 0;
  mouseY = 0;

  private canvas: HTMLCanvasElement | null = null;
  private processor: InputProcessor | null = null;

  // key state (KeyboardDevice port)
  private readonly pressed = new Set<KeyCode>();
  private readonly justPressed = new Set<KeyCode>();
  private readonly justReleased = new Set<KeyCode>();

  // touch state
  private readonly touched = new Map<number, { x: number; y: number; button: KeyCode }>();
  private justTouchedFlag = false;
  private readonly pointerIds = new Map<number, number>(); // DOM pointerId → index
  // touch-type pointerIds (fingers) — W22-M3: they may hold pointer 0 in
  // mobile mode and need distinct eviction handling from mouse pointers
  private readonly touchPointerIds = new Set<number>();
  // mouse-type pointerIds that lost pointer 0 to a newer mouse/pen while a
  // button was held — their later pointerups still release button key state
  private readonly evictedMousePids = new Set<number>();
  // W19-B3 R10 — the multiplexer fallthrough leg (see InputApi.setFallthroughProcessor)
  private fallthrough: InputProcessor | null = null;

  // wheel accumulation (px)
  private wheelAccX = 0;
  private wheelAccY = 0;

  // IME
  private composing = false;

  private queue: QueueEvent[] = [];
  private drainQueue: QueueEvent[] = [];
  private attached = false;

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (this.composing) {
      // IME composition swallows most keys; do not double-report
      if (e.key === 'Escape' || e.key === 'Enter') this.composing = false;
      else return;
    }
    const key = keyCodeFromEvent(e);
    if (key != null) {
      if (!e.repeat) this.queue.push(evKey(Ev.KeyDown, key));
      // printable text (skip shortcuts)
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        this.queue.push(evKey(Ev.KeyTyped, key, e.key));
      }
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      this.queue.push(evKey(Ev.KeyTyped, KeyCode.unknown, e.key));
    }
    this.preventDefaultIfGameKey(e);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    const key = keyCodeFromEvent(e);
    if (key != null) this.queue.push(evKey(Ev.KeyUp, key));
  };

  private readonly onCompositionStart = (): void => { this.composing = true; };

  private readonly onCompositionEnd = (e: CompositionEvent): void => {
    this.composing = false;
    // committed IME text arrives as typed characters
    for (const ch of e.data ?? '') this.queue.push(evKey(Ev.KeyTyped, KeyCode.unknown, ch));
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (!this.canvas) return;
    const [x, y] = this.localCoords(e);
    const idx = this.acquirePointerIndex(e.pointerId, e.pointerType === 'mouse' || e.pointerType === 'pen');
    const button = mouseButtonToKeyCode(e.button);
    this.touched.set(idx, { x, y, button });
    if (e.isPrimary) { this.mouseX = x; this.mouseY = y; }
    this.justTouchedFlag = true;
    this.queue.push(evTouch(Ev.TouchDown, x, y, idx, button));
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    e.preventDefault();
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (!this.canvas) return;
    const [x, y] = this.localCoords(e);
    const idx = this.pointerIds.get(e.pointerId);
    if (e.isPrimary || idx !== undefined) { this.mouseX = x; this.mouseY = y; }
    if (idx !== undefined && this.touched.has(idx)) {
      this.touched.set(idx, { ...this.touched.get(idx)!, x, y });
      this.queue.push(evTouch(Ev.TouchDragged, x, y, idx, null));
    } else if (e.isPrimary) {
      this.queue.push(evTouch(Ev.MouseMoved, x, y, -1, null));
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => { this.emitPointerUp(e, false); };

  private readonly onPointerCancel = (e: PointerEvent): void => { this.emitPointerUp(e, true); };

  /**
   * Java/arc: the SDL backend queues ONE touchUp per released mouse button, always with
   * pointer 0 and that button's KeyCode (SdlInput.java L48-66; KeyboardDevice.java L52-61
   * keeps per-button key state). Browsers instead share a single pointerId for the whole
   * mouse and fire pointerup once per button, so:
   *  - the released button must come from e.button (the changed one), never from the
   *    single `touched` entry (which holds the LAST pressed button);
   *  - the pid→0 mapping must NOT be deleted on the first release — the release of a
   *    still-held earlier button would find no index and be dropped entirely
   *    (stuck mouseLeft → stuck shooting; W10-R1 H1).
   * `e.buttons` on pointerup already excludes the released button, so 0 = last button.
   */
  private emitPointerUp(e: PointerEvent, cancel: boolean): void {
    if (!this.canvas) return;
    const [x, y] = this.localCoords(e);
    const mouse = e.pointerType === 'mouse' || e.pointerType === 'pen';
    let idx = this.pointerIds.get(e.pointerId);
    if (idx === undefined && mouse && this.evictedMousePids.has(e.pointerId)) {
      // this pointer lost pointer 0 to another mouse-type pointer (pen/mouse
      // swap) while one of its buttons was held — still release the button
      // key state; SDL merges all mouse devices into pointer 0 anyway
      idx = 0;
    }
    if (idx === undefined) return;
    const state = this.touched.get(idx);
    const button = mouse
      ? mouseButtonToKeyCode(e.button)
      : (state ? state.button : mouseButtonToKeyCode(e.button));
    if (!mouse) {
      this.touched.delete(idx);
      this.releasePointerIndex(e.pointerId);
    } else if (cancel || e.buttons === 0) {
      // last mouse button released (or the pointer was cancelled): pointer 0
      // is no longer touched. The pid→0 mapping is kept — the next pointerdown
      // reuses it, and acquirePointerIndex evicts it if a new mouse pid wins 0.
      this.touched.delete(idx);
    }
    this.queue.push(evTouch(Ev.TouchUp, x, y, idx, button));
  }

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    let dy = e.deltaY;
    let dx = e.deltaX;
    if (e.deltaMode === 1) { dy *= 40; dx *= 40; } // lines
    else if (e.deltaMode === 2) { dy *= 800; dx *= 800; } // pages
    this.wheelAccY += dy;
    this.wheelAccX += dx;
    // emit notch-like units. Arc convention (SDL backend negates the OS sign,
    // SdlInput.java: scrolled(-sign(x), -sign(y))): scrolling DOWN emits
    // amountY = +1, scrolling UP emits -1; scrolling RIGHT emits amountX = -1
    // (MinimapFragment relies on this: zoom -= amountY/10). Browser deltas are
    // +down/+right, so y keeps its sign and x is negated.
    const unit = 50;
    while (this.wheelAccY >= unit) { this.queue.push(evScroll(0, 1)); this.wheelAccY -= unit; }
    while (this.wheelAccY <= -unit) { this.queue.push(evScroll(0, -1)); this.wheelAccY += unit; }
    while (this.wheelAccX >= unit) { this.queue.push(evScroll(-1, 0)); this.wheelAccX -= unit; }
    while (this.wheelAccX <= -unit) { this.queue.push(evScroll(1, 0)); this.wheelAccX += unit; }
    // small leftovers decay (trackpad inertia) — keep the last direction
    if (Math.abs(this.wheelAccY) > 1e6) this.wheelAccY = 0;
    if (Math.abs(this.wheelAccX) > 1e6) this.wheelAccX = 0;
  };

  private readonly onContextMenu = (e: Event): void => { e.preventDefault(); };

  private readonly onBlur = (): void => { this.resetState(); };

  // -- lifecycle ------------------------------------------------------------

  /** Installs DOM listeners on the canvas (keyboard on window). */
  attach(canvas: HTMLCanvasElement): void {
    if (this.attached) this.detach();
    this.attached = true;
    this.canvas = canvas;
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerCancel);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('compositionstart', this.onCompositionStart);
    window.addEventListener('compositionupdate', this.onCompositionStart);
    window.addEventListener('compositionend', this.onCompositionEnd);
    window.addEventListener('blur', this.onBlur);
  }

  /** Removes all listeners. */
  detach(): void {
    if (!this.attached) return;
    this.attached = false;
    const canvas = this.canvas;
    if (canvas) {
      canvas.removeEventListener('pointerdown', this.onPointerDown);
      canvas.removeEventListener('pointermove', this.onPointerMove);
      canvas.removeEventListener('pointerup', this.onPointerUp);
      canvas.removeEventListener('pointercancel', this.onPointerCancel);
      canvas.removeEventListener('wheel', this.onWheel);
      canvas.removeEventListener('contextmenu', this.onContextMenu);
    }
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('compositionstart', this.onCompositionStart);
    window.removeEventListener('compositionupdate', this.onCompositionStart);
    window.removeEventListener('compositionend', this.onCompositionEnd);
    window.removeEventListener('blur', this.onBlur);
    this.resetState();
  }

  /** The event sink (the Scene implements InputProcessor). */
  setProcessor(processor: InputProcessor | null): void {
    this.processor = processor;
  }

  getProcessor(): InputProcessor | null { return this.processor; }

  /** W19-B3 R10 — the [GestureDetector, InputHandler] multiplexer legs. */
  setFallthroughProcessor(processor: InputProcessor | null): void {
    this.fallthrough = processor;
  }

  // -- InputApi ---------------------------------------------------------------

  keyDown(key: KeyCode): boolean {
    if (key === KeyCode.anyKey) return this.pressed.size > 0;
    return this.pressed.has(key);
  }

  keyTap(key: KeyCode): boolean { return this.justPressed.has(key); }

  keyPress(key: KeyCode): boolean { return this.justPressed.has(key); }

  keyRelease(key: KeyCode): boolean { return this.justReleased.has(key); }

  shift(): boolean { return this.keyDown(KeyCode.shiftLeft) || this.keyDown(KeyCode.shiftRight); }

  ctrl(): boolean {
    // arc: mac ⌘, others ctrl
    return this.keyDown(KeyCode.controlLeft) || this.keyDown(KeyCode.controlRight) || this.keyDown(KeyCode.sym);
  }

  alt(): boolean { return this.keyDown(KeyCode.altLeft) || this.keyDown(KeyCode.altRight); }

  isTouched(pointer?: number): boolean {
    if (pointer === undefined) return this.touched.size > 0;
    return this.touched.has(pointer);
  }

  justTouched(): boolean { return this.justTouchedFlag; }

  getTouchesCount(): number {
    return this.touched.size;
  }

  getKeyName(code: KeyCode): string { return keyCodeNames[code] ?? code; }

  /** Frame boundary: rotate just-sets, then drain queued DOM events. */
  update(): void {
    this.justPressed.clear();
    this.justReleased.clear();
    this.justTouchedFlag = false;
    this.drain();
  }

  /** Clears all key/touch state without emitting events (window blur). */
  resetState(): void {
    this.pressed.clear();
    this.justPressed.clear();
    this.justReleased.clear();
    this.touched.clear();
    this.pointerIds.clear();
    this.touchPointerIds.clear();
    this.evictedMousePids.clear();
    this.justTouchedFlag = false;
    this.wheelAccX = 0;
    this.wheelAccY = 0;
    this.composing = false;
    this.queue.length = 0;
  }

  /** True when an IME composition is in progress. */
  isComposing(): boolean { return this.composing; }

  // -- internals ----------------------------------------------------------------

  private drain(): void {
    if (this.queue.length === 0) return;
    const q = this.drainQueue;
    for (const e of this.queue) q.push(e);
    this.queue.length = 0;
    const p = this.processor;
    for (const e of q) {
      // update key state first (KeyboardDevice), then forward
      switch (e.type) {
        case Ev.KeyDown:
          this.pressed.add(e.key!);
          this.justPressed.add(e.key!);
          p?.keyDown(e.key!);
          break;
        case Ev.KeyUp:
          this.pressed.delete(e.key!);
          this.justReleased.add(e.key!);
          p?.keyUp(e.key!);
          break;
        case Ev.KeyTyped:
          p?.keyTyped(e.character);
          break;
        case Ev.TouchDown: {
          // mouse buttons count as keys too (arc KeyboardDevice.touchDown,
          // KeyboardDevice.java L52-54 injects for ANY pointer; touchUp L58-61
          // releases only pointer 0). Gating both sides on pointer 0:
          //  - desktop: the only pointer-0 events are the mouse's
          //    (SdlInput.java L61-64 queues every button with pointer 0; the
          //    port's desktop touch fingers are index ≥ 1) — exactly Java SDL;
          //  - mobile (W22-M3): the FIRST finger is pointer 0
          //    (AndroidInput.getFreePointerIndex L720-724), so a finger tap
          //    injects mouseLeft and its TouchUp below releases it — the
          //    same symmetric inject/release Java's Android backend performs
          //    (a non-zero second finger is not injected, like Java's
          //    pointer-0-only release path).
          //  This is safe from the W14-R4 R4-R1 wedge (permanent shooting on
          //  touch): every pointer-0 press gets its pointer-0 release
          //  (pointerup/pointercancel both emit TouchUp; blur resets state).
          if (e.button != null && e.pointer === 0) {
            this.pressed.add(e.button);
            this.justPressed.add(e.button);
          }
          // W19-B3 R10 — InputMultiplexer order [Scene, GestureDetector,
          // InputHandler]: when the Scene did not handle the touch (its
          // touchDown returns event.handled — Scene.java L282-308), the event
          // falls through to the detector leg exactly like Java. Previously
          // the detector attached its own DOM listeners and gated on
          // scene.hasMouseAt (hit≠null), which DROPPED touches that merely
          // landed on a listener-less touchable element (Label/Image) — Java
          // forwards those to the detector (W18-B2 F8).
          let downHandled = false;
          if (p != null) downHandled = !!p.touchDown(e.x, e.y, e.pointer, e.button ?? KeyCode.mouseLeft);
          if (!downHandled) this.fallthrough?.touchDown(e.x, e.y, e.pointer, e.button ?? KeyCode.mouseLeft);
          break;
        }
        case Ev.TouchUp: {
          if (e.button != null && e.pointer === 0) {
            this.pressed.delete(e.button);
            this.justReleased.add(e.button);
          }
          let upHandled = false;
          if (p != null) upHandled = !!p.touchUp(e.x, e.y, e.pointer, e.button ?? KeyCode.mouseLeft);
          if (!upHandled) this.fallthrough?.touchUp(e.x, e.y, e.pointer, e.button ?? KeyCode.mouseLeft);
          break;
        }
        case Ev.TouchDragged: {
          let dragHandled = false;
          if (p != null) dragHandled = !!p.touchDragged(e.x, e.y, e.pointer);
          if (!dragHandled) this.fallthrough?.touchDragged(e.x, e.y, e.pointer);
          break;
        }
        case Ev.MouseMoved:
          p?.mouseMoved(e.x, e.y);
          break;
        case Ev.Scrolled:
          p?.scrolled(e.amountX, e.amountY);
          break;
      }
    }
    q.length = 0;
  }

  private localCoords(e: { clientX: number; clientY: number }): [number, number] {
    const canvas = this.canvas;
    if (!canvas) return [0, 0];
    const rect = canvas.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }

  private acquirePointerIndex(pointerId: number, mouse: boolean): number {
    // Java/arc: the mouse is ALWAYS pointer 0 — SdlInput.java:61 queues
    // `touchDown(x, y, 0, key)` for every mouse button, and ClickListener.java:42
    // keys its button filter on `pointer == 0`. Browsers hand out fresh
    // pointerIds instead, so the mouse must be PINNED to 0 here (and stay 0
    // across click cycles, or right-button click handlers fire on left clicks).
    if (mouse) {
      for (const [pid, idx] of this.pointerIds) {
        if (idx === 0 && pid !== pointerId) {
          this.pointerIds.delete(pid);
          // W22-M3: in mobile mode a touch finger can hold pointer 0 (see the
          // non-mouse branch below). When the mouse pins itself to 0, end that
          // finger's press NOW — the queued TouchUp releases its scene
          // touchFocus and button key state; its real pointerup later finds no
          // index and is dropped, so nothing double-fires.
          if (this.touchPointerIds.delete(pid)) {
            const st = this.touched.get(0);
            this.touched.delete(0);
            if (st != null) this.queue.push(evTouch(Ev.TouchUp, st.x, st.y, 0, st.button));
          } else {
            // mouse/pen pointer — remember it: a still-held button on that
            // pointer must still be released (its pointerup now maps to no
            // index → stuck key state)
            this.evictedMousePids.add(pid);
          }
        }
      }
      this.evictedMousePids.delete(pointerId);
      this.pointerIds.set(pointerId, 0);
      return 0;
    }
    let idx = this.pointerIds.get(pointerId);
    if (idx === undefined) {
      // W19-B3 R10 (W18-B2 F1): touch fingers take the LOWEST FREE index
      // (SDL touch semantics — freed indices are reused), instead of a
      // monotonically growing counter. The growing counter made every
      // consecutive tap a NEW pointer index, so GestureDetector-style
      // tap-count logic (lastTapPointer !== pointer → reset) could never
      // accumulate — and it wedged scene.pointerTouched[20] growth. Indices
      // stay unique among currently-held pointers, which is all any consumer
      // (scene touchFocus, isTouched) keys on.
      //
      // W22-M3: in MOBILE mode fingers number FROM 0 — Java Android:
      // AndroidInput.getFreePointerIndex() (backend-android/…/AndroidInput.java
      // L720-724) returns the lowest free realId slot and realId[0] is where
      // the FIRST finger lands, so on a phone the first finger IS pointer 0.
      // That is exactly what the mobile `pointer != 0` guards key on
      // (MindustryX OverlayUI.kt L131-152 DragListener; arc Element.java
      // L213/L222 dragged): the first finger drags, a second finger does not.
      // Desktop keeps the old ≥ 1 — the mouse is pinned to 0 there.
      const start = inputIsMobile() ? 0 : 1;
      const used = new Set(this.pointerIds.values());
      idx = start;
      while (used.has(idx)) idx++;
      this.pointerIds.set(pointerId, idx);
      this.touchPointerIds.add(pointerId);
    }
    return idx;
  }

  private releasePointerIndex(pointerId: number): void {
    this.pointerIds.delete(pointerId);
    this.touchPointerIds.delete(pointerId);
  }

  private preventDefaultIfGameKey(e: KeyboardEvent): void {
    // stop the page from scrolling/typing while the game canvas is focused
    const target = e.target as HTMLElement | null;
    const inTextField = target != null && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
    if (inTextField) return;
    switch (e.code) {
      case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown':
      case 'Space': case 'Tab': case 'Backspace':
        e.preventDefault();
        break;
      default:
        break;
    }
  }
}
