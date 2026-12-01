(globalThis.TURBOPACK || (globalThis.TURBOPACK = [])).push([typeof document === "object" ? document.currentScript : undefined,
"[project]/src/game/arc/util/struct.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

/** Shared primitives: logging, collections helpers, bits. */ __turbopack_context__.s([
    "Bits",
    ()=>Bits,
    "Log",
    ()=>Log,
    "arr",
    ()=>arr,
    "formatTime",
    ()=>formatTime,
    "javaHash",
    ()=>javaHash,
    "newId",
    ()=>newId,
    "packWorld",
    ()=>packWorld,
    "runTaskDelay",
    ()=>runTaskDelay,
    "structID",
    ()=>structID,
    "updateTasks",
    ()=>updateTasks
]);
function arr(...items) {
    return items;
}
class Log {
    static ts() {
        return new Date().toISOString().slice(11, 23);
    }
    static info(tag, msg) {
        console.log(`[${Log.ts()}] [${tag}] ${msg}`);
    }
    static warn(tag, msg) {
        console.warn(`[${Log.ts()}] [${tag}] ${msg}`);
    }
    static err(tag, msg) {
        console.error(`[${Log.ts()}] [${tag}] ${msg}`);
    }
    static debug(tag, msg) {
        console.debug(`[${Log.ts()}] [${tag}] ${msg}`);
    }
}
function javaHash(s) {
    let h = 0;
    for(let i = 0; i < s.length; i++)h = Math.imul(31, h) + s.charCodeAt(i) | 0;
    return h;
}
function structID() {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let out = '';
    for(let i = 0; i < 8; i++)out += chars.charAt(Math.floor(Math.random() * chars.length));
    return out;
}
function formatTime(millis) {
    const s = Math.floor(millis / 1000);
    const m = Math.floor(s / 60);
    const h = Math.floor(m / 60);
    if (h > 0) return `${h}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    return `${m}:${String(s % 60).padStart(2, '0')}`;
}
function packWorld(x, y) {
    return x & 0xffffff | (y & 0xffffff) << 24;
}
const taskQueue = [];
function runTaskDelay(millis, run) {
    taskQueue.push({
        time: performance.now() + millis,
        run
    });
}
function updateTasks() {
    const now = performance.now();
    for(let i = taskQueue.length - 1; i >= 0; i--){
        if (taskQueue[i].time <= now) {
            const t = taskQueue[i];
            taskQueue.splice(i, 1);
            try {
                t.run();
            } catch (e) {
                console.error('task error', e);
            }
        }
    }
}
class Bits {
    words;
    constructor(length = 64){
        this.words = new Array(Math.ceil(length / 32)).fill(0);
    }
    get(index) {
        const word = index >> 5;
        if (word >= this.words.length) return false;
        return (this.words[word] & 1 << (index & 31)) !== 0;
    }
    set(index, v) {
        const word = index >> 5;
        while(word >= this.words.length)this.words.push(0);
        if (v) this.words[word] |= 1 << (index & 31);
        else this.words[word] &= ~(1 << (index & 31));
    }
}
/** Lightweight sequential id generator. */ let nextId = 0;
function newId() {
    return ++nextId;
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/util/time.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Time",
    ()=>Time,
    "default",
    ()=>__TURBOPACK__default__export__
]);
/**
 * Port of arc.util.Time.
 *
 * Java splits the frame update in two calls:
 *  - `updateGlobal()` (called by the graphics backend): refreshes `delta` from the
 *    delta provider and advances `globalTime` (unscaled wall animation clock).
 *  - `update()` (called once per frame): advances `time` by `delta` and fires
 *    delayed `run()` tasks.
 * The web port merges them into `Time.update(deltaSeconds)` for the rAF loop;
 * calling `Time.update()` without an argument performs only the tick half.
 *
 * Mindustry (ClientLauncher) overrides the delta provider with
 * `clamp(deltaSeconds * 60, 0.0001, maxDeltaClient=4)`; the default here is the
 * arc default (`min(deltaSeconds * 60 * scale, 3)`), and `setDeltaProvider`
 * allows the launcher to install Mindustry's exact behavior.
 */ var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$struct$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/util/struct.ts [app-client] (ecmascript)");
;
const MAX_DELTA = 3;
const Time = {
    /** Conversion factors for ticks to other unit values. */ toSeconds: 60,
    toMinutes: 60 * 60,
    toHours: 60 * 60 * 60,
    nanosPerMilli: 1000000,
    /** Global delta value (in ticks). Do not change directly. */ delta: 1,
    /** Global time values, in ticks. `time` is scaled gameplay time; `globalTime` is unscaled wall-clock animation time. */ time: 0,
    globalTime: 0,
    /** Raw (double-precision) counters, exposed like Java's getInternalTime(). */ timeRaw: 0,
    globalTimeRaw: 0,
    /** Web-port extension: time scale applied to `delta`/`time` (game speed). Does not affect globalTime. */ scale: 1,
    /** Scheduled tick-delayed tasks (arc Time.run). */ runs: [],
    /** Performance marks for mark()/elapsed(). */ marks: [],
    /** Default delta provider: min(deltaSeconds * 60 * scale, 3), NaN/inf → 1. */ deltaImpl: (deltaSeconds)=>{
        const result = Math.min(deltaSeconds * 60 * Time.scale, MAX_DELTA);
        return Number.isFinite(result) ? result : 1;
    },
    getRuns () {
        return Time.runs;
    },
    setRuns (runs) {
        Time.runs = runs;
    },
    /** Runs a task with a delay of several ticks. If Time.clear() is called, this task is cancelled. */ run (delay, run) {
        Time.runs.push({
            delay,
            finish: run
        });
    },
    /** Runs a task with a delay of several ticks. Unless the application is closed, this task always completes. */ runTask (delay, run) {
        (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$struct$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["runTaskDelay"])(delay / 60 * 1000, run);
    },
    /**
   * Frame update. With an argument: refreshes delta from the provider and ticks
   * (merged updateGlobal + update). Without: tick only (Java update()).
   */ update (deltaSeconds) {
        if (deltaSeconds !== undefined) Time.updateGlobal(deltaSeconds);
        Time.tick();
    },
    /** Java updateGlobal(): refreshes delta, advances the unscaled global clock. */ updateGlobal (deltaSeconds) {
        Time.globalTimeRaw += deltaSeconds * 60;
        Time.delta = Time.deltaImpl(deltaSeconds);
        if (!Number.isFinite(Time.timeRaw)) Time.timeRaw = 0;
        Time.time = Time.timeRaw;
        Time.globalTime = Time.globalTimeRaw;
    },
    /** Java update(): advances scaled time by delta and fires delayed runs. */ tick () {
        Time.timeRaw += Time.delta;
        if (!Number.isFinite(Time.timeRaw)) Time.timeRaw = 0;
        Time.time = Time.timeRaw;
        Time.globalTime = Time.globalTimeRaw;
        // iterate backwards so fired tasks can schedule new ones safely
        for(let i = Time.runs.length - 1; i >= 0; i--){
            const run = Time.runs[i];
            run.delay -= Time.delta;
            if (run.delay <= 0) {
                Time.runs.splice(i, 1);
                try {
                    run.finish();
                } catch (e) {
                    console.error('Time.run task error', e);
                }
            }
        }
    },
    getInternalTime () {
        return Time.timeRaw;
    },
    setInternalTime (timeInternal) {
        Time.timeRaw = timeInternal;
        Time.time = timeInternal;
    },
    /** Clears all pending run() tasks. */ clear () {
        Time.runs.length = 0;
    },
    setDeltaProvider (impl) {
        Time.deltaImpl = impl;
        Time.delta = impl(0);
    },
    /**
   * Stopwatch mark. Returns the timestamp (ms) to hand to `elapsed`, and also
   * pushes it on an internal stack for the Java-style mark()/elapsed() pair.
   */ mark () {
        const now = Time.millis();
        Time.marks.push(now);
        return now;
    },
    /** Java elapsed(): pops the last mark() and returns milliseconds since it (-1 if never marked). */ elapsedMillis () {
        if (Time.marks.length === 0) return -1;
        return Time.millis() - Time.marks.pop();
    },
    /** Whether at least `thresholdMs` (default 1000) elapsed since a `mark()` timestamp. */ elapsed (since, thresholdMs = 1000) {
        return Time.millis() - since >= thresholdMs;
    },
    /** Current value of the system timer, in nanoseconds (ms precision on the web). */ nanos () {
        return Math.round(performance.now() * 1000000);
    },
    /** Milliseconds since midnight, January 1, 1970 UTC. */ millis () {
        return Date.now();
    },
    nanosToMillis (nanos) {
        return Math.floor(nanos / Time.nanosPerMilli);
    },
    millisToNanos (millis) {
        return millis * Time.nanosPerMilli;
    },
    /** Nanoseconds passed since a previous nanos timestamp. */ timeSinceNanos (prevTime) {
        return Time.nanos() - prevTime;
    },
    /** Milliseconds passed since a previous millis timestamp. */ timeSinceMillis (prevTime) {
        return Time.millis() - prevTime;
    }
};
const __TURBOPACK__default__export__ = Time;
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/input/input.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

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
 */ /** arc KeyCode — names ported EXACTLY from arc/input/KeyCode.java
 *  (values are the arc member names as strings; bundle/rebind code uses
 *  `key.<name>.toLowerCase()` style keys). */ __turbopack_context__.s([
    "KeyCode",
    ()=>KeyCode,
    "KeyCodeAll",
    ()=>KeyCodeAll,
    "KeyCodeNumbers",
    ()=>KeyCodeNumbers,
    "WebInput",
    ()=>WebInput,
    "keyCodeFromEvent",
    ()=>keyCodeFromEvent,
    "keyCodeNames",
    ()=>keyCodeNames
]);
var KeyCode = /*#__PURE__*/ function(KeyCode) {
    // controller general
    KeyCode["controllerA"] = "controllerA";
    KeyCode["controllerB"] = "controllerB";
    KeyCode["controllerX"] = "controllerX";
    KeyCode["controllerY"] = "controllerY";
    KeyCode["controllerGuide"] = "controllerGuide";
    KeyCode["controllerLBumper"] = "controllerLBumper";
    KeyCode["controllerRBumper"] = "controllerRBumper";
    KeyCode["controllerBack"] = "controllerBack";
    KeyCode["controllerStart"] = "controllerStart";
    KeyCode["controllerLStick"] = "controllerLStick";
    KeyCode["controllerRStick"] = "controllerRStick";
    // pov
    KeyCode["controllerdPadUp"] = "controllerdPadUp";
    KeyCode["controllerdPadDown"] = "controllerdPadDown";
    KeyCode["controllerdPadLeft"] = "controllerdPadLeft";
    KeyCode["controllerdPadRight"] = "controllerdPadRight";
    // controller axes
    KeyCode["controllerLTrigger"] = "controllerLTrigger";
    KeyCode["controllerRTrigger"] = "controllerRTrigger";
    KeyCode["controllerLStickYAxis"] = "controllerLStickYAxis";
    KeyCode["controllerLStickXAxis"] = "controllerLStickXAxis";
    KeyCode["controllerRStickYAxis"] = "controllerRStickYAxis";
    KeyCode["controllerRStickXAxis"] = "controllerRStickXAxis";
    // mouse
    KeyCode["mouseLeft"] = "mouseLeft";
    KeyCode["mouseRight"] = "mouseRight";
    KeyCode["mouseMiddle"] = "mouseMiddle";
    KeyCode["mouseBack"] = "mouseBack";
    KeyCode["mouseForward"] = "mouseForward";
    // scroll
    KeyCode["scroll"] = "scroll";
    // keyboard
    KeyCode["anyKey"] = "anyKey";
    KeyCode["num0"] = "num0";
    KeyCode["num1"] = "num1";
    KeyCode["num2"] = "num2";
    KeyCode["num3"] = "num3";
    KeyCode["num4"] = "num4";
    KeyCode["num5"] = "num5";
    KeyCode["num6"] = "num6";
    KeyCode["num7"] = "num7";
    KeyCode["num8"] = "num8";
    KeyCode["num9"] = "num9";
    KeyCode["a"] = "a";
    KeyCode["altLeft"] = "altLeft";
    KeyCode["altRight"] = "altRight";
    KeyCode["apostrophe"] = "apostrophe";
    KeyCode["at"] = "at";
    KeyCode["b"] = "b";
    KeyCode["back"] = "back";
    KeyCode["backslash"] = "backslash";
    KeyCode["c"] = "c";
    KeyCode["call"] = "call";
    KeyCode["camera"] = "camera";
    KeyCode["clear"] = "clear";
    KeyCode["comma"] = "comma";
    KeyCode["d"] = "d";
    KeyCode["del"] = "del";
    KeyCode["backspace"] = "backspace";
    KeyCode["forwardDel"] = "forwardDel";
    KeyCode["dpadCenter"] = "dpadCenter";
    KeyCode["dpadDown"] = "dpadDown";
    KeyCode["dpadLeft"] = "dpadLeft";
    KeyCode["dpadRight"] = "dpadRight";
    KeyCode["dpadUp"] = "dpadUp";
    KeyCode["center"] = "center";
    KeyCode["down"] = "down";
    KeyCode["left"] = "left";
    KeyCode["right"] = "right";
    KeyCode["up"] = "up";
    KeyCode["e"] = "e";
    KeyCode["endcall"] = "endcall";
    KeyCode["enter"] = "enter";
    KeyCode["envelope"] = "envelope";
    KeyCode["equals"] = "equals";
    KeyCode["explorer"] = "explorer";
    KeyCode["f"] = "f";
    KeyCode["focus"] = "focus";
    KeyCode["g"] = "g";
    KeyCode["backtick"] = "backtick";
    KeyCode["h"] = "h";
    KeyCode["headsetHook"] = "headsetHook";
    KeyCode["home"] = "home";
    KeyCode["i"] = "i";
    KeyCode["j"] = "j";
    KeyCode["k"] = "k";
    KeyCode["l"] = "l";
    KeyCode["leftBracket"] = "leftBracket";
    KeyCode["m"] = "m";
    KeyCode["mediaFastForward"] = "mediaFastForward";
    KeyCode["mediaNext"] = "mediaNext";
    KeyCode["mediaPlayPause"] = "mediaPlayPause";
    KeyCode["mediaPrevious"] = "mediaPrevious";
    KeyCode["mediaRewind"] = "mediaRewind";
    KeyCode["mediaStop"] = "mediaStop";
    KeyCode["menu"] = "menu";
    KeyCode["minus"] = "minus";
    KeyCode["mute"] = "mute";
    KeyCode["n"] = "n";
    KeyCode["notification"] = "notification";
    KeyCode["num"] = "num";
    KeyCode["o"] = "o";
    KeyCode["p"] = "p";
    KeyCode["period"] = "period";
    KeyCode["plus"] = "plus";
    KeyCode["pound"] = "pound";
    KeyCode["power"] = "power";
    KeyCode["q"] = "q";
    KeyCode["r"] = "r";
    KeyCode["rightBracket"] = "rightBracket";
    KeyCode["s"] = "s";
    KeyCode["search"] = "search";
    KeyCode["semicolon"] = "semicolon";
    KeyCode["shiftLeft"] = "shiftLeft";
    KeyCode["shiftRight"] = "shiftRight";
    KeyCode["slash"] = "slash";
    KeyCode["softLeft"] = "softLeft";
    KeyCode["softRight"] = "softRight";
    KeyCode["space"] = "space";
    KeyCode["star"] = "star";
    KeyCode["sym"] = "sym";
    KeyCode["t"] = "t";
    KeyCode["tab"] = "tab";
    KeyCode["u"] = "u";
    KeyCode["unknown"] = "unknown";
    KeyCode["v"] = "v";
    KeyCode["volumeDown"] = "volumeDown";
    KeyCode["volumeUp"] = "volumeUp";
    KeyCode["w"] = "w";
    KeyCode["x"] = "x";
    KeyCode["y"] = "y";
    KeyCode["z"] = "z";
    KeyCode["metaAltLeftOn"] = "metaAltLeftOn";
    KeyCode["metaAltOn"] = "metaAltOn";
    KeyCode["metaAltRightOn"] = "metaAltRightOn";
    KeyCode["metaShiftLeftOn"] = "metaShiftLeftOn";
    KeyCode["metaShiftOn"] = "metaShiftOn";
    KeyCode["metaShiftRightOn"] = "metaShiftRightOn";
    KeyCode["metaSymOn"] = "metaSymOn";
    KeyCode["controlLeft"] = "controlLeft";
    KeyCode["controlRight"] = "controlRight";
    KeyCode["escape"] = "escape";
    KeyCode["end"] = "end";
    KeyCode["insert"] = "insert";
    KeyCode["pageUp"] = "pageUp";
    KeyCode["pageDown"] = "pageDown";
    KeyCode["pictSymbols"] = "pictSymbols";
    KeyCode["switchCharset"] = "switchCharset";
    KeyCode["buttonCircle"] = "buttonCircle";
    KeyCode["buttonA"] = "buttonA";
    KeyCode["buttonB"] = "buttonB";
    KeyCode["buttonC"] = "buttonC";
    KeyCode["buttonX"] = "buttonX";
    KeyCode["buttonY"] = "buttonY";
    KeyCode["buttonZ"] = "buttonZ";
    KeyCode["buttonL1"] = "buttonL1";
    KeyCode["buttonR1"] = "buttonR1";
    KeyCode["buttonL2"] = "buttonL2";
    KeyCode["buttonR2"] = "buttonR2";
    KeyCode["buttonThumbL"] = "buttonThumbL";
    KeyCode["buttonThumbR"] = "buttonThumbR";
    KeyCode["buttonStart"] = "buttonStart";
    KeyCode["buttonSelect"] = "buttonSelect";
    KeyCode["buttonMode"] = "buttonMode";
    KeyCode["numpad0"] = "numpad0";
    KeyCode["numpad1"] = "numpad1";
    KeyCode["numpad2"] = "numpad2";
    KeyCode["numpad3"] = "numpad3";
    KeyCode["numpad4"] = "numpad4";
    KeyCode["numpad5"] = "numpad5";
    KeyCode["numpad6"] = "numpad6";
    KeyCode["numpad7"] = "numpad7";
    KeyCode["numpad8"] = "numpad8";
    KeyCode["numpad9"] = "numpad9";
    KeyCode["colon"] = "colon";
    KeyCode["f1"] = "f1";
    KeyCode["f2"] = "f2";
    KeyCode["f3"] = "f3";
    KeyCode["f4"] = "f4";
    KeyCode["f5"] = "f5";
    KeyCode["f6"] = "f6";
    KeyCode["f7"] = "f7";
    KeyCode["f8"] = "f8";
    KeyCode["f9"] = "f9";
    KeyCode["f10"] = "f10";
    KeyCode["f11"] = "f11";
    KeyCode["f12"] = "f12";
    KeyCode["unset"] = "unset";
    KeyCode["application"] = "application";
    KeyCode["asterisk"] = "asterisk";
    KeyCode["capsLock"] = "capsLock";
    KeyCode["pause"] = "pause";
    KeyCode["printScreen"] = "printScreen";
    KeyCode["scrollLock"] = "scrollLock";
    return KeyCode;
}({});
const KeyCodeAll = Object.keys(KeyCode).map(_c = (k)=>KeyCode[k]);
_c1 = KeyCodeAll;
const KeyCodeNumbers = [
    "num0",
    "num1",
    "num2",
    "num3",
    "num4",
    "num5",
    "num6",
    "num7",
    "num8",
    "num9"
];
const keyCodeNames = {
    controllerA: 'A',
    controllerB: 'B',
    controllerX: 'X',
    controllerY: 'Y',
    controllerGuide: 'Guide',
    controllerLBumper: 'L Bumper',
    controllerRBumper: 'R Bumper',
    controllerBack: 'Back',
    controllerStart: 'Start',
    controllerLStick: 'L Stick',
    controllerRStick: 'R Stick',
    controllerdPadUp: 'D-Pad Up',
    controllerdPadDown: 'D-Pad Down',
    controllerdPadLeft: 'D-Pad Left',
    controllerdPadRight: 'D-Pad Right',
    controllerLTrigger: 'L Trigger',
    controllerRTrigger: 'R Trigger',
    controllerLStickYAxis: 'L Stick Y Axis',
    controllerLStickXAxis: 'L Stick X Axis',
    controllerRStickYAxis: 'R Stick Y Axis',
    controllerRStickXAxis: 'R Stick X Axis',
    mouseLeft: 'Mouse Left',
    mouseRight: 'Mouse Right',
    mouseMiddle: 'Mouse Middle',
    mouseBack: 'Mouse Back',
    mouseForward: 'Mouse Forward',
    scroll: 'Scrollwheel',
    anyKey: 'Any Key',
    num0: '0',
    num1: '1',
    num2: '2',
    num3: '3',
    num4: '4',
    num5: '5',
    num6: '6',
    num7: '7',
    num8: '8',
    num9: '9',
    a: 'A',
    altLeft: 'L-Alt',
    altRight: 'R-Alt',
    apostrophe: "'",
    at: '@',
    b: 'B',
    back: 'Back',
    backslash: '\\',
    c: 'C',
    call: 'Call',
    camera: 'Camera',
    clear: 'Clear',
    comma: ',',
    d: 'D',
    del: 'Delete',
    backspace: 'Delete',
    forwardDel: 'Forward Delete',
    dpadCenter: 'Center',
    dpadDown: 'Down',
    dpadLeft: 'Left',
    dpadRight: 'Right',
    dpadUp: 'Up',
    center: 'Center',
    down: 'Down',
    left: 'Left',
    right: 'Right',
    up: 'Up',
    e: 'E',
    endcall: 'End Call',
    enter: 'Enter',
    envelope: 'Envelope',
    equals: '=',
    explorer: 'Explorer',
    f: 'F',
    focus: 'Focus',
    g: 'G',
    backtick: '`',
    h: 'H',
    headsetHook: 'Headset Hook',
    home: 'Home',
    i: 'I',
    j: 'J',
    k: 'K',
    l: 'L',
    leftBracket: '[',
    m: 'M',
    mediaFastForward: 'Fast Forward',
    mediaNext: 'Next Media',
    mediaPlayPause: 'Play/Pause',
    mediaPrevious: 'Prev Media',
    mediaRewind: 'Rewind',
    mediaStop: 'Stop Media',
    menu: 'Menu',
    minus: '-',
    mute: 'Mute',
    n: 'N',
    notification: 'Notification',
    num: 'Num',
    o: 'O',
    p: 'P',
    period: '.',
    plus: 'Plus',
    pound: '#',
    power: 'Power',
    q: 'Q',
    r: 'R',
    rightBracket: ']',
    s: 'S',
    search: 'Search',
    semicolon: ';',
    shiftLeft: 'L-Shift',
    shiftRight: 'R-Shift',
    slash: '/',
    softLeft: 'Soft Left',
    softRight: 'Soft Right',
    space: 'Space',
    star: '*',
    sym: 'SYM',
    t: 'T',
    tab: 'Tab',
    u: 'U',
    unknown: 'Unknown',
    v: 'V',
    volumeDown: 'Volume Down',
    volumeUp: 'Volume Up',
    w: 'W',
    x: 'X',
    y: 'Y',
    z: 'Z',
    metaAltLeftOn: '9',
    metaAltOn: 'Soft Right',
    metaAltRightOn: 'D',
    metaShiftLeftOn: 'Explorer',
    metaShiftOn: 'Soft Left',
    metaShiftRightOn: 'null',
    metaSymOn: 'Back',
    controlLeft: 'L-Ctrl',
    controlRight: 'R-Ctrl',
    escape: 'Escape',
    end: 'End',
    insert: 'Insert',
    pageUp: 'Page Up',
    pageDown: 'Page Down',
    pictSymbols: 'PICTSYMBOLS',
    switchCharset: 'switchCharset',
    buttonCircle: 'F12',
    buttonA: 'A Button',
    buttonB: 'B Button',
    buttonC: 'C Button',
    buttonX: 'X Button',
    buttonY: 'Y Button',
    buttonZ: 'Z Button',
    buttonL1: 'L1 Button',
    buttonR1: 'R1 Button',
    buttonL2: 'L2 Button',
    buttonR2: 'R2 Button',
    buttonThumbL: 'Left Thumb',
    buttonThumbR: 'Right Thumb',
    buttonStart: 'Start',
    buttonSelect: 'Select',
    buttonMode: 'Button Mode',
    numpad0: 'Numpad 0',
    numpad1: 'Numpad 1',
    numpad2: 'Numpad 2',
    numpad3: 'Numpad 3',
    numpad4: 'Numpad 4',
    numpad5: 'Numpad 5',
    numpad6: 'Numpad 6',
    numpad7: 'Numpad 7',
    numpad8: 'Numpad 8',
    numpad9: 'Numpad 9',
    colon: ':',
    f1: 'F1',
    f2: 'F2',
    f3: 'F3',
    f4: 'F4',
    f5: 'F5',
    f6: 'F6',
    f7: 'F7',
    f8: 'F8',
    f9: 'F9',
    f10: 'F10',
    f11: 'F11',
    f12: 'F12',
    unset: 'Unset',
    application: 'Application',
    asterisk: '*',
    capsLock: 'Caps Lock',
    pause: 'Pause',
    printScreen: 'Print Screen',
    scrollLock: 'Scroll Lock'
};
// ─────────────────────────────────────────────────────────────────────────────
// DOM event.code → KeyCode translation (exact arc naming)
// ─────────────────────────────────────────────────────────────────────────────
const CODE_TO_KEY = {
    KeyA: "a",
    KeyB: "b",
    KeyC: "c",
    KeyD: "d",
    KeyE: "e",
    KeyF: "f",
    KeyG: "g",
    KeyH: "h",
    KeyI: "i",
    KeyJ: "j",
    KeyK: "k",
    KeyL: "l",
    KeyM: "m",
    KeyN: "n",
    KeyO: "o",
    KeyP: "p",
    KeyQ: "q",
    KeyR: "r",
    KeyS: "s",
    KeyT: "t",
    KeyU: "u",
    KeyV: "v",
    KeyW: "w",
    KeyX: "x",
    KeyY: "y",
    KeyZ: "z",
    Digit0: "num0",
    Digit1: "num1",
    Digit2: "num2",
    Digit3: "num3",
    Digit4: "num4",
    Digit5: "num5",
    Digit6: "num6",
    Digit7: "num7",
    Digit8: "num8",
    Digit9: "num9",
    Numpad0: "numpad0",
    Numpad1: "numpad1",
    Numpad2: "numpad2",
    Numpad3: "numpad3",
    Numpad4: "numpad4",
    Numpad5: "numpad5",
    Numpad6: "numpad6",
    Numpad7: "numpad7",
    Numpad8: "numpad8",
    Numpad9: "numpad9",
    NumpadAdd: "plus",
    NumpadSubtract: "minus",
    NumpadMultiply: "asterisk",
    NumpadDivide: "slash",
    NumpadDecimal: "period",
    NumpadEnter: "enter",
    ArrowLeft: "left",
    ArrowRight: "right",
    ArrowUp: "up",
    ArrowDown: "down",
    Escape: "escape",
    Enter: "enter",
    Tab: "tab",
    Backspace: "backspace",
    Delete: "forwardDel",
    Insert: "insert",
    Home: "home",
    End: "end",
    PageUp: "pageUp",
    PageDown: "pageDown",
    Space: "space",
    ShiftLeft: "shiftLeft",
    ShiftRight: "shiftRight",
    ControlLeft: "controlLeft",
    ControlRight: "controlRight",
    AltLeft: "altLeft",
    AltRight: "altRight",
    MetaLeft: "sym",
    MetaRight: "sym",
    CapsLock: "capsLock",
    NumLock: "num",
    ScrollLock: "scrollLock",
    Pause: "pause",
    PrintScreen: "printScreen",
    ContextMenu: "menu",
    Backquote: "backtick",
    Minus: "minus",
    Equal: "equals",
    BracketLeft: "leftBracket",
    BracketRight: "rightBracket",
    Backslash: "backslash",
    Semicolon: "semicolon",
    Quote: "apostrophe",
    Comma: "comma",
    Period: "period",
    Slash: "slash",
    IntlBackslash: "backslash",
    IntlRo: "backslash",
    F1: "f1",
    F2: "f2",
    F3: "f3",
    F4: "f4",
    F5: "f5",
    F6: "f6",
    F7: "f7",
    F8: "f8",
    F9: "f9",
    F10: "f10",
    F11: "f11",
    F12: "f12"
};
function keyCodeFromEvent(e) {
    const mapped = CODE_TO_KEY[e.code];
    if (mapped != null) return mapped;
    // fallbacks for exotic layouts where e.code is unusable
    if (e.key === 'Escape') return "escape";
    if (e.key === 'Tab') return "tab";
    if (e.key === 'Backspace') return "backspace";
    return null;
}
function mouseButtonToKeyCode(button) {
    switch(button){
        case 1:
            return "mouseMiddle";
        case 2:
            return "mouseRight";
        case 3:
            return "mouseBack";
        case 4:
            return "mouseForward";
        default:
            return "mouseLeft";
    }
}
function evKey(type, key, character = '') {
    return {
        type,
        key,
        character,
        x: 0,
        y: 0,
        pointer: 0,
        button: null,
        amountX: 0,
        amountY: 0
    };
}
function evTouch(type, x, y, pointer, button) {
    return {
        type,
        key: null,
        character: '',
        x,
        y,
        pointer,
        button,
        amountX: 0,
        amountY: 0
    };
}
function evScroll(amountX, amountY) {
    return {
        type: 7,
        key: null,
        character: '',
        x: 0,
        y: 0,
        pointer: 0,
        button: null,
        amountX,
        amountY
    };
}
class WebInput {
    mouseX = 0;
    mouseY = 0;
    canvas = null;
    processor = null;
    // key state (KeyboardDevice port)
    pressed = new Set();
    justPressed = new Set();
    justReleased = new Set();
    // touch state
    touched = new Map();
    justTouchedFlag = false;
    pointerIndex = 0;
    pointerIds = new Map();
    // wheel accumulation (px)
    wheelAccX = 0;
    wheelAccY = 0;
    // IME
    composing = false;
    queue = [];
    drainQueue = [];
    attached = false;
    onKeyDown = (e)=>{
        if (this.composing) {
            // IME composition swallows most keys; do not double-report
            if (e.key === 'Escape' || e.key === 'Enter') this.composing = false;
            else return;
        }
        const key = keyCodeFromEvent(e);
        if (key != null) {
            if (!e.repeat) this.queue.push(evKey(0, key));
            // printable text (skip shortcuts)
            if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
                this.queue.push(evKey(2, key, e.key));
            }
        } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
            this.queue.push(evKey(2, "unknown", e.key));
        }
        this.preventDefaultIfGameKey(e);
    };
    onKeyUp = (e)=>{
        const key = keyCodeFromEvent(e);
        if (key != null) this.queue.push(evKey(1, key));
    };
    onCompositionStart = ()=>{
        this.composing = true;
    };
    onCompositionEnd = (e)=>{
        this.composing = false;
        // committed IME text arrives as typed characters
        for (const ch of e.data ?? '')this.queue.push(evKey(2, "unknown", ch));
    };
    onPointerDown = (e)=>{
        if (!this.canvas) return;
        const [x, y] = this.localCoords(e);
        const idx = this.acquirePointerIndex(e.pointerId);
        const button = mouseButtonToKeyCode(e.button);
        this.touched.set(idx, {
            x,
            y,
            button
        });
        if (e.isPrimary) {
            this.mouseX = x;
            this.mouseY = y;
        }
        this.justTouchedFlag = true;
        this.queue.push(evTouch(3, x, y, idx, button));
        try {
            this.canvas.setPointerCapture(e.pointerId);
        } catch  {}
        e.preventDefault();
    };
    onPointerMove = (e)=>{
        if (!this.canvas) return;
        const [x, y] = this.localCoords(e);
        const idx = this.pointerIds.get(e.pointerId);
        if (e.isPrimary || idx !== undefined) {
            this.mouseX = x;
            this.mouseY = y;
        }
        if (idx !== undefined && this.touched.has(idx)) {
            this.touched.set(idx, {
                ...this.touched.get(idx),
                x,
                y
            });
            this.queue.push(evTouch(5, x, y, idx, null));
        } else if (e.isPrimary) {
            this.queue.push(evTouch(6, x, y, -1, null));
        }
    };
    onPointerUp = (e)=>{
        if (!this.canvas) return;
        const [x, y] = this.localCoords(e);
        const idx = this.pointerIds.get(e.pointerId);
        if (idx !== undefined) {
            const state = this.touched.get(idx);
            const button = state ? state.button : mouseButtonToKeyCode(e.button);
            this.touched.delete(idx);
            this.releasePointerIndex(e.pointerId);
            this.queue.push(evTouch(4, x, y, idx, button));
        }
    };
    onPointerCancel = (e)=>{
        this.onPointerUp(e);
    };
    onWheel = (e)=>{
        e.preventDefault();
        let dy = e.deltaY;
        let dx = e.deltaX;
        if (e.deltaMode === 1) {
            dy *= 40;
            dx *= 40;
        } else if (e.deltaMode === 2) {
            dy *= 800;
            dx *= 800;
        } // pages
        this.wheelAccY += dy;
        this.wheelAccX += dx;
        // emit notch-like units. Arc convention (SDL backend negates the OS sign,
        // SdlInput.java: scrolled(-sign(x), -sign(y))): scrolling DOWN emits
        // amountY = +1, scrolling UP emits -1; scrolling RIGHT emits amountX = -1
        // (MinimapFragment relies on this: zoom -= amountY/10). Browser deltas are
        // +down/+right, so y keeps its sign and x is negated.
        const unit = 50;
        while(this.wheelAccY >= unit){
            this.queue.push(evScroll(0, 1));
            this.wheelAccY -= unit;
        }
        while(this.wheelAccY <= -unit){
            this.queue.push(evScroll(0, -1));
            this.wheelAccY += unit;
        }
        while(this.wheelAccX >= unit){
            this.queue.push(evScroll(-1, 0));
            this.wheelAccX -= unit;
        }
        while(this.wheelAccX <= -unit){
            this.queue.push(evScroll(1, 0));
            this.wheelAccX += unit;
        }
        // small leftovers decay (trackpad inertia) — keep the last direction
        if (Math.abs(this.wheelAccY) > 1e6) this.wheelAccY = 0;
        if (Math.abs(this.wheelAccX) > 1e6) this.wheelAccX = 0;
    };
    onContextMenu = (e)=>{
        e.preventDefault();
    };
    onBlur = ()=>{
        this.resetState();
    };
    // -- lifecycle ------------------------------------------------------------
    /** Installs DOM listeners on the canvas (keyboard on window). */ attach(canvas) {
        if (this.attached) this.detach();
        this.attached = true;
        this.canvas = canvas;
        canvas.addEventListener('pointerdown', this.onPointerDown);
        canvas.addEventListener('pointermove', this.onPointerMove);
        canvas.addEventListener('pointerup', this.onPointerUp);
        canvas.addEventListener('pointercancel', this.onPointerCancel);
        canvas.addEventListener('wheel', this.onWheel, {
            passive: false
        });
        canvas.addEventListener('contextmenu', this.onContextMenu);
        window.addEventListener('keydown', this.onKeyDown);
        window.addEventListener('keyup', this.onKeyUp);
        window.addEventListener('compositionstart', this.onCompositionStart);
        window.addEventListener('compositionupdate', this.onCompositionStart);
        window.addEventListener('compositionend', this.onCompositionEnd);
        window.addEventListener('blur', this.onBlur);
    }
    /** Removes all listeners. */ detach() {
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
    /** The event sink (the Scene implements InputProcessor). */ setProcessor(processor) {
        this.processor = processor;
    }
    getProcessor() {
        return this.processor;
    }
    // -- InputApi ---------------------------------------------------------------
    keyDown(key) {
        if (key === "anyKey") return this.pressed.size > 0;
        return this.pressed.has(key);
    }
    keyTap(key) {
        return this.justPressed.has(key);
    }
    keyPress(key) {
        return this.justPressed.has(key);
    }
    keyRelease(key) {
        return this.justReleased.has(key);
    }
    shift() {
        return this.keyDown("shiftLeft") || this.keyDown("shiftRight");
    }
    ctrl() {
        // arc: mac ⌘, others ctrl
        return this.keyDown("controlLeft") || this.keyDown("controlRight") || this.keyDown("sym");
    }
    alt() {
        return this.keyDown("altLeft") || this.keyDown("altRight");
    }
    isTouched(pointer) {
        if (pointer === undefined) return this.touched.size > 0;
        return this.touched.has(pointer);
    }
    justTouched() {
        return this.justTouchedFlag;
    }
    getTouchesCount() {
        return this.touched.size;
    }
    getKeyName(code) {
        return keyCodeNames[code] ?? code;
    }
    /** Frame boundary: rotate just-sets, then drain queued DOM events. */ update() {
        this.justPressed.clear();
        this.justReleased.clear();
        this.justTouchedFlag = false;
        this.drain();
    }
    /** Clears all key/touch state without emitting events (window blur). */ resetState() {
        this.pressed.clear();
        this.justPressed.clear();
        this.justReleased.clear();
        this.touched.clear();
        this.pointerIds.clear();
        this.pointerIndex = 0;
        this.justTouchedFlag = false;
        this.wheelAccX = 0;
        this.wheelAccY = 0;
        this.composing = false;
        this.queue.length = 0;
    }
    /** True when an IME composition is in progress. */ isComposing() {
        return this.composing;
    }
    // -- internals ----------------------------------------------------------------
    drain() {
        if (this.queue.length === 0) return;
        const q = this.drainQueue;
        for (const e of this.queue)q.push(e);
        this.queue.length = 0;
        const p = this.processor;
        for (const e of q){
            // update key state first (KeyboardDevice), then forward
            switch(e.type){
                case 0:
                    this.pressed.add(e.key);
                    this.justPressed.add(e.key);
                    p?.keyDown(e.key);
                    break;
                case 1:
                    this.pressed.delete(e.key);
                    this.justReleased.add(e.key);
                    p?.keyUp(e.key);
                    break;
                case 2:
                    p?.keyTyped(e.character);
                    break;
                case 3:
                    // mouse buttons count as keys too (arc KeyboardDevice.touchDown)
                    if (e.button != null) {
                        this.pressed.add(e.button);
                        this.justPressed.add(e.button);
                    }
                    p?.touchDown(e.x, e.y, e.pointer, e.button ?? "mouseLeft");
                    break;
                case 4:
                    if (e.button != null && e.pointer === 0) {
                        this.pressed.delete(e.button);
                        this.justReleased.add(e.button);
                    }
                    p?.touchUp(e.x, e.y, e.pointer, e.button ?? "mouseLeft");
                    break;
                case 5:
                    p?.touchDragged(e.x, e.y, e.pointer);
                    break;
                case 6:
                    p?.mouseMoved(e.x, e.y);
                    break;
                case 7:
                    p?.scrolled(e.amountX, e.amountY);
                    break;
            }
        }
        q.length = 0;
    }
    localCoords(e) {
        const canvas = this.canvas;
        if (!canvas) return [
            0,
            0
        ];
        const rect = canvas.getBoundingClientRect();
        return [
            e.clientX - rect.left,
            e.clientY - rect.top
        ];
    }
    acquirePointerIndex(pointerId) {
        let idx = this.pointerIds.get(pointerId);
        if (idx === undefined) {
            idx = this.pointerIndex++;
            this.pointerIds.set(pointerId, idx);
        }
        return idx;
    }
    releasePointerIndex(pointerId) {
        this.pointerIds.delete(pointerId);
    }
    preventDefaultIfGameKey(e) {
        // stop the page from scrolling/typing while the game canvas is focused
        const target = e.target;
        const inTextField = target != null && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
        if (inTextField) return;
        switch(e.code){
            case 'ArrowLeft':
            case 'ArrowRight':
            case 'ArrowUp':
            case 'ArrowDown':
            case 'Space':
            case 'Tab':
            case 'Backspace':
                e.preventDefault();
                break;
            default:
                break;
        }
    }
}
var _c, _c1;
__turbopack_context__.k.register(_c, "KeyCodeAll$(Object.keys(KeyCode) as (keyof typeof KeyCode)[])\n  .map");
__turbopack_context__.k.register(_c1, "KeyCodeAll");
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/util/io.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

/**
 * Reads/Writes — port of arc.util.io.Reads/Writes over DataView with Java DataInput
 * semantics (big-endian, modified-UTF8 strings). These wrap growable byte buffers.
 * Sources: arc/util/io/{Reads,Writes}.java, java.io.DataInput.
 */ __turbopack_context__.s([
    "ByteBuf",
    ()=>ByteBuf,
    "CRC32",
    ()=>CRC32,
    "Reads",
    ()=>Reads,
    "Writes",
    ()=>Writes,
    "base64Decode",
    ()=>base64Decode,
    "base64Encode",
    ()=>base64Encode,
    "readUTFBytes",
    ()=>readUTFBytes,
    "sha256",
    ()=>sha256,
    "writeUTFBytes",
    ()=>writeUTFBytes
]);
class ByteBuf {
    buf;
    view;
    length = 0;
    constructor(initial = 256){
        this.buf = new Uint8Array(initial);
        this.view = new DataView(this.buf.buffer);
    }
    ensure(extra) {
        if (this.length + extra <= this.buf.length) return;
        let cap = this.buf.length * 2;
        while(cap < this.length + extra)cap *= 2;
        const old = this.buf;
        this.buf = new Uint8Array(cap);
        this.buf.set(old);
        this.view = new DataView(this.buf.buffer);
    }
    writeByte(v) {
        this.ensure(1);
        this.view.setUint8(this.length++, v & 0xff);
    }
    writeBytes(bytes, off = 0, len = bytes.length - off) {
        this.ensure(len);
        this.buf.set(bytes.subarray(off, off + len), this.length);
        this.length += len;
    }
    writeShort(v) {
        this.ensure(2);
        this.view.setInt16(this.length, v);
        this.length += 2;
    }
    writeInt(v) {
        this.ensure(4);
        this.view.setInt32(this.length, v);
        this.length += 4;
    }
    writeLong(v) {
        this.ensure(8);
        this.view.setBigInt64(this.length, v);
        this.length += 8;
    }
    writeFloat(v) {
        this.ensure(4);
        this.view.setFloat32(this.length, v);
        this.length += 4;
    }
    writeDouble(v) {
        this.ensure(8);
        this.view.setFloat64(this.length, v);
        this.length += 8;
    }
    writeBool(v) {
        this.writeByte(v ? 1 : 0);
    }
    readByte() {
        return this.view.getUint8(this._pos++);
    }
    readBytes(len) {
        const out = this.buf.slice(this._pos, this._pos + len);
        this._pos += len;
        return out;
    }
    readShort() {
        const v = this.view.getInt16(this._pos);
        this._pos += 2;
        return v;
    }
    readUShort() {
        const v = this.view.getUint16(this._pos);
        this._pos += 2;
        return v;
    }
    readInt() {
        const v = this.view.getInt32(this._pos);
        this._pos += 4;
        return v;
    }
    readLong() {
        const v = this.view.getBigInt64(this._pos);
        this._pos += 8;
        return v;
    }
    readFloat() {
        const v = this.view.getFloat32(this._pos);
        this._pos += 4;
        return v;
    }
    readDouble() {
        const v = this.view.getFloat64(this._pos);
        this._pos += 8;
        return v;
    }
    readBool() {
        return this.readByte() !== 0;
    }
    _pos = 0;
    get pos() {
        return this._pos;
    }
    set pos(p) {
        this._pos = p;
    }
    get bytes() {
        return this.buf.subarray(0, this.length);
    }
    get buffer() {
        return this.buf;
    }
    get remaining() {
        return this.length - this._pos;
    }
    reset() {
        this.length = 0;
        this._pos = 0;
    }
}
function writeUTFBytes(out, s) {
    // compute utf length (Java DataOutput.writeUTF: +1 for U+0001..U+007F, +2 for U+0000 & U+0080..U+07FF, +3 for >=U+0800)
    let utflen = 0;
    for(let i = 0; i < s.length; i++){
        const c = s.charCodeAt(i);
        if (c >= 0x1 && c <= 0x7f) utflen += 1;
        else if (c >= 0x800) utflen += 3;
        else utflen += 2; // U+0000 and U+0080..U+07FF
    }
    out.writeShort(utflen);
    out.ensure(utflen);
    for(let i = 0; i < s.length; i++){
        const c = s.charCodeAt(i);
        if (c >= 0x80 || c === 0) {
            if (c >= 0x800) {
                out.writeByte(0xe0 | c >> 12 & 0x0f);
                out.writeByte(0x80 | c >> 6 & 0x3f);
                out.writeByte(0x80 | c & 0x3f);
            } else {
                out.writeByte(0xc0 | c >> 6 & 0x1f);
                out.writeByte(0x80 | c & 0x3f);
            }
        } else {
            out.writeByte(c);
        }
    }
}
function readUTFBytes(input) {
    const utflen = input.readUShort();
    const bytes = input.readBytes(utflen);
    let out = '';
    let i = 0;
    while(i < utflen){
        const b = bytes[i++];
        if (b < 0x80) {
            out += String.fromCharCode(b);
        } else if (b >> 5 === 6 && i < utflen) {
            out += String.fromCharCode((b & 0x1f) << 6 | bytes[i++] & 0x3f);
        } else if (b >> 4 === 14 && i + 1 < utflen) {
            out += String.fromCharCode((b & 0x0f) << 12 | (bytes[i++] & 0x3f) << 6 | bytes[i++] & 0x3f);
        } else {
            out += '\ufffd';
        }
    }
    return out;
}
class Reads {
    input;
    constructor(input){
        this.input = input;
    }
    b() {
        return this.input.readByte();
    }
    s() {
        return this.input.readShort();
    }
    i() {
        return this.input.readInt();
    }
    l() {
        return this.input.readLong();
    }
    f() {
        return this.input.readFloat();
    }
    d() {
        return this.input.readDouble();
    }
    bool() {
        return this.input.readBool();
    }
    str() {
        return readUTFBytes(this.input);
    }
    bytes(len) {
        return this.input.readBytes(len);
    }
    get pos() {
        return this.input.pos;
    }
    get remaining() {
        return this.input.remaining;
    }
    /** -1 if EOF */ checkEOF() {
        return this.input.remaining > 0 ? this.input.buffer[this.input.pos] : -1;
    }
}
class Writes {
    output;
    constructor(output){
        this.output = output;
    }
    b(v) {
        this.output.writeByte(v);
    }
    s(v) {
        this.output.writeShort(v);
    }
    i(v) {
        this.output.writeInt(v);
    }
    l(v) {
        this.output.writeLong(v);
    }
    f(v) {
        this.output.writeFloat(v);
    }
    d(v) {
        this.output.writeDouble(v);
    }
    bool(v) {
        this.output.writeBool(v);
    }
    str(v) {
        writeUTFBytes(this.output, v);
    }
    bytes(v) {
        this.output.writeBytes(v);
    }
}
class CRC32 {
    static table = null;
    crc = 0xffffffff;
    static makeTable() {
        const t = new Uint32Array(256);
        for(let n = 0; n < 256; n++){
            let c = n;
            for(let k = 0; k < 8; k++)c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1;
            t[n] = c >>> 0;
        }
        return t;
    }
    update(data, off = 0, len = data.length - off) {
        if (!CRC32.table) CRC32.table = CRC32.makeTable();
        let c = this.crc;
        for(let i = 0; i < len; i++)c = CRC32.table[(c ^ data[off + i]) & 0xff] ^ c >>> 8;
        this.crc = c;
    }
    getValue() {
        return (this.crc ^ 0xffffffff) >>> 0;
    }
    reset() {
        this.crc = 0xffffffff;
    }
}
async function sha256(data) {
    const digest = await crypto.subtle.digest('SHA-256', data.buffer);
    return Array.from(new Uint8Array(digest)).map((b)=>b.toString(16).padStart(2, '0')).join('');
}
function base64Encode(bytes) {
    let out = '';
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    for(let i = 0; i < bytes.length; i += 3){
        const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2];
        out += chars[b0 >> 2];
        out += chars[(b0 & 3) << 4 | (b1 ?? 0) >> 4];
        out += b1 === undefined ? '=' : chars[(b1 & 15) << 2 | (b2 ?? 0) >> 6];
        out += b2 === undefined ? '=' : chars[b2 & 63];
    }
    return out;
}
function base64Decode(s) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
    const out = new Uint8Array(Math.floor(clean.length * 3 / 4));
    let p = 0;
    for(let i = 0; i < clean.length; i += 4){
        const c0 = chars.indexOf(clean[i]), c1 = chars.indexOf(clean[i + 1]);
        const c2 = chars.indexOf(clean[i + 2]), c3 = chars.indexOf(clean[i + 3]);
        out[p++] = c0 << 2 | c1 >> 4;
        if (c2 >= 0) {
            out[p++] = (c1 & 15) << 4 | c2 >> 2;
            if (c3 >= 0) out[p++] = (c2 & 3) << 6 | c3;
        }
    }
    return out.subarray(0, p);
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/files/fi.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Fi",
    ()=>Fi,
    "WebFiles",
    ()=>WebFiles
]);
/**
 * Web file system — port of arc.files.Fi / arc.Files.
 *
 * - `internal` assets are fetched from the deployed asset root (`/assets/...`),
 *   with byte results cached in a module-level Map (hits and misses both cached).
 * - `local` / `absolute` / `external` files are backed by IndexedDB
 *   (database `mindustry-web`, object store `files`, key = full path string,
 *   value = Uint8Array). Directories are emulated by key prefixes.
 * - Internal directory listings come from the asset manifest (`/assets/manifest.json`).
 */ var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$io$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/util/io.ts [app-client] (ecmascript)");
;
const ASSET_ROOT = '/assets';
const DB_NAME = 'mindustry-web';
const DB_STORE = 'files';
const DB_VERSION = 1;
/** Lazy single-connection IndexedDB wrapper for the 'files' object store. */ class IDBFiles {
    dbPromise = null;
    open() {
        if (!this.dbPromise) {
            this.dbPromise = new Promise((resolve, reject)=>{
                if (typeof indexedDB === 'undefined') {
                    reject(new Error('IndexedDB unavailable'));
                    return;
                }
                const request = indexedDB.open(DB_NAME, DB_VERSION);
                request.onupgradeneeded = ()=>{
                    const db = request.result;
                    if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
                };
                request.onsuccess = ()=>resolve(request.result);
                request.onerror = ()=>reject(request.error ?? new Error('Failed to open IndexedDB'));
            });
        }
        return this.dbPromise;
    }
    async store(mode) {
        const db = await this.open();
        return db.transaction(DB_STORE, mode).objectStore(DB_STORE);
    }
    /** Wraps an IDB request into a Promise. */ run(mode, op) {
        return this.store(mode).then((store)=>new Promise((resolve, reject)=>{
                const req = op(store);
                req.onsuccess = ()=>resolve(req.result);
                req.onerror = ()=>reject(req.error ?? new Error('IndexedDB request failed'));
            }));
    }
    get(key) {
        return this.run('readonly', (store)=>store.get(key));
    }
    put(key, data) {
        return this.run('readwrite', (store)=>store.put(data, key)).then(()=>undefined);
    }
    delete(key) {
        return this.run('readwrite', (store)=>store.delete(key)).then(()=>undefined);
    }
    getAllKeys() {
        return this.run('readonly', (store)=>store.getAllKeys()).then((keys)=>keys.map((k)=>String(k)));
    }
}
const idb = new IDBFiles();
// ---------------------------------------------------------------------
// internal asset helpers (fetch + caches)
// ---------------------------------------------------------------------
/** Normalizes an internal path to the manifest/fetch space: no leading '/', no leading 'assets/'. */ function normalizeInternalPath(path) {
    let p = path.replace(/\\/g, '/');
    if (p.startsWith('/')) p = p.slice(1);
    if (p.startsWith('assets/')) p = p.slice('assets/'.length);
    return p;
}
function internalUrl(path) {
    const normalized = normalizeInternalPath(path);
    return normalized.length === 0 ? `${ASSET_ROOT}/` : `${ASSET_ROOT}/${normalized}`;
}
/** Module-level cache of fetched internal assets (manifest-relative path → promise of bytes). */ const internalBytes = new Map();
function fetchInternalBytes(path) {
    const key = normalizeInternalPath(path);
    let cached = internalBytes.get(key);
    if (!cached) {
        cached = fetch(internalUrl(key)).then((res)=>{
            if (!res.ok) throw new Error(`Failed to fetch internal file '${key}': ${res.status} ${res.statusText}`);
            return res.arrayBuffer();
        }).then((buf)=>new Uint8Array(buf));
        internalBytes.set(key, cached);
    }
    return cached;
}
/** Internal exists() results, cached for hits and misses (manifest-relative path → promise). */ const internalExists = new Map();
let manifestPromise = null;
function loadManifest() {
    if (!manifestPromise) {
        manifestPromise = fetch(`${ASSET_ROOT}/manifest.json`).then((res)=>res.ok ? res.json() : null).catch(()=>null);
    }
    return manifestPromise;
}
/** Lists the direct children (files and implied directories) of a prefix among a set of keys. */ function childrenOfPrefix(keys, prefix, type) {
    const fullPrefix = prefix.length === 0 ? '' : prefix.endsWith('/') ? prefix : `${prefix}/`;
    const names = new Set();
    for (const key of keys){
        if (key === fullPrefix || !key.startsWith(fullPrefix)) continue;
        const rest = key.slice(fullPrefix.length);
        const slash = rest.indexOf('/');
        names.add(slash === -1 ? rest : rest.slice(0, slash));
    }
    return Array.from(names).sort().map((name)=>new Fi(fullPrefix + name, type));
}
function textDecode(bytes) {
    return new TextDecoder('utf-8').decode(bytes);
}
function textEncode(s) {
    return new TextEncoder().encode(s);
}
class Fi {
    type;
    /** Stored (already slash-normalized) path. Use path() to read it, like the Java API. */ filePath;
    constructor(path, type){
        this.type = type;
        this.filePath = path.replace(/\\/g, '/');
    }
    /** The path of the file as specified on construction, with backward slashes replaced by forward slashes. */ path() {
        return this.filePath;
    }
    /** The name of the file, without any parent paths. */ name() {
        const idx = this.filePath.lastIndexOf('/');
        const name = idx === -1 ? this.filePath : this.filePath.slice(idx + 1);
        return name.length === 0 ? this.filePath : name;
    }
    /** The name without parent paths or extension. */ nameWithoutExtension() {
        const name = this.name();
        const dotIndex = name.lastIndexOf('.');
        if (dotIndex === -1) return name;
        return name.substring(0, dotIndex);
    }
    /** The extension (without the dot), or empty if the name has no dot. */ extension() {
        const name = this.name();
        const dotIndex = name.lastIndexOf('.');
        if (dotIndex === -1) return '';
        return name.substring(dotIndex + 1);
    }
    /** Whether the extension equals the given string (case-insensitive). */ extEquals(ext) {
        return this.extension().toLowerCase() === ext.toLowerCase();
    }
    /** The path and filename without the extension. */ pathWithoutExtension() {
        const p = this.filePath;
        const dotIndex = p.lastIndexOf('.');
        if (dotIndex === -1) return p;
        return p.substring(0, dotIndex);
    }
    /** A handle to the child with the specified name. */ child(name) {
        if (this.filePath.length === 0) return new Fi(name, this.type);
        const trimmed = this.filePath.endsWith('/') ? this.filePath.slice(0, -1) : this.filePath;
        return new Fi(`${trimmed}/${name}`, this.type);
    }
    /** A handle to a file in the parent directory with the given name. */ sibling(name) {
        if (this.filePath.length === 0) throw new Error('Cannot get the sibling of the root.');
        return this.parent().child(name);
    }
    /** The parent directory handle ('' for the root of relative paths). */ parent() {
        const idx = this.filePath.lastIndexOf('/');
        if (idx === -1) return new Fi('', this.type);
        if (idx === 0) return new Fi('/', this.type);
        return new Fi(this.filePath.substring(0, idx), this.type);
    }
    toString() {
        return this.filePath;
    }
    // ------------------------------------------------------------------
    // reads
    // ------------------------------------------------------------------
    /** Reads this file's bytes. Internal files are cached module-level. */ readBytes() {
        if (this.type === 'internal') return fetchInternalBytes(this.filePath);
        return idb.get(this.filePath).then((bytes)=>{
            if (bytes === undefined) throw new Error(`File not found: ${this.filePath}`);
            return bytes;
        });
    }
    /** Reads this file as a UTF-8 string. */ readString() {
        return this.readBytes().then(textDecode);
    }
    /** Reads and JSON.parses this file. */ readJson() {
        return this.readString().then((text)=>JSON.parse(text));
    }
    // ------------------------------------------------------------------
    // writes (local-backed only)
    // ------------------------------------------------------------------
    requireWritable() {
        if (this.type === 'internal') {
            throw new Error(`Cannot write an internal file: ${this.filePath}`);
        }
    }
    writeBytes(data) {
        this.requireWritable();
        return idb.put(this.filePath, data);
    }
    writeString(s) {
        return this.writeBytes(textEncode(s));
    }
    appendBytes(data) {
        this.requireWritable();
        return idb.get(this.filePath).then((existing)=>{
            if (existing === undefined) return data;
            const merged = new Uint8Array(existing.length + data.length);
            merged.set(existing, 0);
            merged.set(data, existing.length);
            return merged;
        }).then((merged)=>idb.put(this.filePath, merged));
    }
    writeJson(value) {
        return this.writeString(JSON.stringify(value, null, 2));
    }
    // ------------------------------------------------------------------
    // metadata
    // ------------------------------------------------------------------
    /** Whether the file (or implied directory) exists. */ exists() {
        if (this.type === 'internal') {
            const key = normalizeInternalPath(this.filePath);
            let cached = internalExists.get(key);
            if (!cached) {
                cached = (async ()=>{
                    // exact file already fetched?
                    if (internalBytes.has(key)) return true;
                    // file or implied directory listed in the manifest?
                    const manifest = await loadManifest();
                    if (manifest) {
                        const fullPrefix = key.length === 0 ? '' : key.endsWith('/') ? key : `${key}/`;
                        for (const assetKey of Object.keys(manifest.files)){
                            if (assetKey === key || assetKey.startsWith(fullPrefix)) return true;
                        }
                    // not in the manifest — still try the network (e.g. dev-added assets)
                    }
                    try {
                        const res = await fetch(internalUrl(key), {
                            method: 'HEAD'
                        });
                        return res.ok;
                    } catch  {
                        return false;
                    }
                })();
                internalExists.set(key, cached);
            }
            return cached;
        }
        return idb.getAllKeys().then((keys)=>{
            if (keys.includes(this.filePath)) return true;
            const fullPrefix = this.dirPrefix();
            return keys.some((k)=>k.startsWith(fullPrefix));
        }).catch(()=>false);
    }
    /** The prefix all children of this directory share ('saves/' for 'saves', '' for the root). */ dirPrefix() {
        const p = this.filePath;
        if (p.length === 0) return '';
        return p.endsWith('/') ? p : `${p}/`;
    }
    /** Whether this handle refers to an emulated directory. */ isDirectory() {
        if (this.type === 'internal') {
            const key = normalizeInternalPath(this.filePath);
            return loadManifest().then((manifest)=>{
                if (!manifest) return false;
                const fullPrefix = key.length === 0 ? '' : key.endsWith('/') ? key : `${key}/`;
                return Object.keys(manifest.files).some((assetKey)=>assetKey !== key && assetKey.startsWith(fullPrefix));
            });
        }
        return idb.getAllKeys().then((keys)=>{
            if (keys.includes(this.filePath)) return false; // an exact key is a file
            return keys.some((k)=>k.startsWith(this.dirPrefix()));
        }).catch(()=>false);
    }
    /** Length in bytes (0 when missing or for directories). */ length() {
        if (this.type === 'internal') {
            const key = normalizeInternalPath(this.filePath);
            return fetch(internalUrl(key), {
                method: 'HEAD'
            }).then((res)=>{
                const len = res.headers.get('content-length');
                if (len) return parseInt(len, 10);
                // fallback: manifest size (kilobytes), then full read
                return loadManifest().then((manifest)=>{
                    const listed = manifest?.files[key];
                    if (listed !== undefined) return Math.round(listed * 1024);
                    return this.readBytes().then((b)=>b.length);
                });
            }).catch(()=>0);
        }
        return idb.get(this.filePath).then((bytes)=>bytes === undefined ? 0 : bytes.length);
    }
    /** Lists direct children. Local directories are emulated by key prefixes; internal from the manifest. */ list() {
        if (this.type === 'internal') {
            const key = normalizeInternalPath(this.filePath);
            return loadManifest().then((manifest)=>{
                const keys = manifest ? Object.keys(manifest.files) : [];
                return childrenOfPrefix(keys, key, 'internal');
            });
        }
        return idb.getAllKeys().then((keys)=>childrenOfPrefix(keys, this.filePath, this.type));
    }
    // ------------------------------------------------------------------
    // mutations
    // ------------------------------------------------------------------
    /** Deletes this file. Does not delete directories that have children (like Java File.delete). */ async delete() {
        if (this.type === 'internal') throw new Error(`Cannot delete an internal file: ${this.filePath}`);
        if (await this.isDirectory()) return; // non-empty (or emulated) directories are not deleted
        await idb.delete(this.filePath);
    }
    /** Deletes this directory and all children, recursively (also works on plain files). */ async deleteDirectory() {
        if (this.type === 'internal') throw new Error(`Cannot delete an internal file: ${this.filePath}`);
        const p = this.filePath;
        const fullPrefix = this.dirPrefix();
        const keys = await idb.getAllKeys();
        await Promise.all(keys.filter((k)=>k === p || k.startsWith(fullPrefix)).map((k)=>idb.delete(k)));
    }
    /** Copies this file or directory to dest (into dest when dest is a directory). */ async copyTo(dest) {
        if (dest.type === 'internal') throw new Error(`Cannot copy to an internal file: ${dest.filePath}`);
        if (!await this.isDirectory()) {
            let target = dest;
            if (await dest.isDirectory()) target = dest.child(this.name());
            const bytes = await this.readBytes();
            await target.writeBytes(bytes);
            return;
        }
        // directory copy: copy all children under dest (or dest/name() when dest is itself a directory)
        const targetDir = await dest.isDirectory() ? dest.child(this.name()) : dest;
        const children = await this.list();
        for (const child of children){
            await child.copyTo(targetDir.child(child.name()));
        }
    }
    /** Moves this file to dest, overwriting the destination if it exists. */ async moveTo(dest) {
        if (this.type === 'internal') throw new Error(`Cannot move an internal file: ${this.filePath}`);
        if (dest.type === 'internal') throw new Error(`Cannot move to an internal file: ${dest.filePath}`);
        await this.copyTo(dest);
        await this.deleteDirectory();
    }
    /** SHA-256 hex digest of this file's contents. */ sha256() {
        return this.readBytes().then(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$io$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["sha256"]);
    }
}
class WebFiles {
    /** Root of user data (saves, settings, etc.), IndexedDB-backed. */ dataDirectory;
    /** Cache directory (screenshots, previews, downloads). */ cacheDirectory;
    constructor(){
        this.dataDirectory = new Fi('saves/', 'local');
        this.cacheDirectory = new Fi('cache/', 'local');
    }
    /** An asset bundled with the game (served under /assets/). */ internal(path) {
        return new Fi(normalizeInternalPath(path), 'internal');
    }
    /** A persistent browser-local file (IndexedDB). */ local(path) {
        return new Fi(path, 'local');
    }
    /** Web equivalent of an absolute path: local storage. */ absolute(path) {
        return new Fi(path, 'absolute');
    }
    /** Web equivalent of an external path: local storage. */ external(path) {
        return new Fi(path, 'external');
    }
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/settings.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Settings",
    ()=>Settings,
    "settings",
    ()=>settings
]);
/**
 * Port of arc.util.Settings, adapted to localStorage.
 *
 * All values live in a single JSON object under the storage key 'arc-settings'
 * (sync API). Every put() flushes to storage immediately (autosave, like arc's
 * browser backend). When localStorage is unavailable (SSR/tests), the store is
 * kept in memory only.
 */ var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$struct$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/util/struct.ts [app-client] (ecmascript)");
;
const STORAGE_KEY = 'arc-settings';
class Settings {
    values = {};
    defaultValues = {};
    modified = false;
    storageKey;
    constructor(storageKey = STORAGE_KEY){
        this.storageKey = storageKey;
        this.load();
    }
    /** Loads the stored JSON object (called from the constructor). */ load() {
        try {
            if (typeof localStorage !== 'undefined') {
                const raw = localStorage.getItem(this.storageKey);
                if (raw) this.values = JSON.parse(raw);
            }
        } catch (e) {
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$struct$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Log"].err('settings', `Error loading settings: ${e}`);
            this.values = {};
        }
    }
    /** Flushes all values to localStorage. Called automatically on every put. */ save() {
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(this.storageKey, JSON.stringify(this.values));
            }
            this.modified = false;
        } catch (e) {
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$struct$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Log"].err('settings', `Error writing settings: ${e}`);
        }
    }
    /** Whether any value changed since the last save. */ isModified() {
        return this.modified;
    }
    /** Registers defaults: name1, default1, name2, default2, ... (arc Settings.defaults). */ defaults(...pairs) {
        for(let i = 0; i < pairs.length; i += 2){
            this.defaultValues[pairs[i]] = pairs[i + 1];
        }
    }
    /** Hook for subclasses to install defaults; no-op by default. */ loadDefaults() {
    // no-op
    }
    getDefault(name) {
        return this.defaultValues[name];
    }
    /** Whether a value (not just a default) is stored for the name. */ has(name) {
        return Object.prototype.hasOwnProperty.call(this.values, name);
    }
    /** Generic get with default. */ get(name, def) {
        return this.has(name) ? this.values[name] : def;
    }
    /** Generic put; any JSON-compatible value is allowed on this backend. */ put(name, value) {
        this.values[name] = value;
        this.modified = true;
        this.save();
    }
    getBool(name, def = false) {
        const val = this.has(name) ? this.values[name] : def;
        return typeof val === 'boolean' ? val : def;
    }
    putBool(name, value) {
        this.put(name, value);
    }
    getInt(name, def = 0) {
        const val = this.has(name) ? this.values[name] : def;
        if (typeof val === 'number') return Math.trunc(val);
        if (typeof val === 'string' && val.trim() !== '' && Number.isFinite(Number(val))) return Math.trunc(Number(val));
        return def;
    }
    putInt(name, value) {
        this.put(name, Math.trunc(value));
    }
    getFloat(name, def = 0) {
        const val = this.has(name) ? this.values[name] : def;
        if (typeof val === 'number') return val;
        if (typeof val === 'string' && val.trim() !== '' && Number.isFinite(Number(val))) return Number(val);
        return def;
    }
    putFloat(name, value) {
        this.put(name, value);
    }
    getString(name, def = '') {
        const val = this.has(name) ? this.values[name] : def;
        return typeof val === 'string' ? val : def;
    }
    putString(name, value) {
        this.put(name, value);
    }
    /** Stored object (JSON-encoded in storage, decoded transparently). */ getObject(name, def) {
        const val = this.has(name) ? this.values[name] : def;
        return val ?? def;
    }
    putObject(name, value) {
        this.put(name, JSON.parse(JSON.stringify(value)));
    }
    /** JSON blob accessor (arc putJson/getJson equivalent). */ getJson(name, def) {
        try {
            if (!this.has(name)) return def;
            return JSON.parse(this.getString(name, JSON.stringify(def)));
        } catch (e) {
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$struct$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Log"].err('settings', `Error reading JSON with key '${name}': ${e}`);
            return def;
        }
    }
    putJson(name, value) {
        this.putString(name, JSON.stringify(value));
    }
    /** Runs the code once, and never again. */ getBoolOnce(name, run) {
        const val = this.getBool(name, false);
        if (!val) {
            run?.();
            this.put(name, true);
        }
        return !val;
    }
    /** Removes a value. */ remove(name) {
        delete this.values[name];
        this.modified = true;
        this.save();
    }
    /** Clears all preference values (not the registered defaults). */ clearAll() {
        this.values = {};
        this.modified = true;
        this.save();
    }
    /** Toggles a boolean value. */ toggle(name) {
        this.put(name, !this.getBool(name));
    }
    keys() {
        return Object.keys(this.values);
    }
    keySize() {
        return Object.keys(this.values).length;
    }
    /** Creates a typed key and optionally registers its default. */ name(settingName, def) {
        if (def !== undefined) this.defaultValues[settingName] = def;
        return {
            settingName,
            settingDefault: def
        };
    }
}
const settings = new Settings();
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/graphics/region.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

/**
 * TextureRegion / AtlasRegion / TextureAtlas — port of arc.graphics.g2d.TextureAtlas.
 * `.aatls` binary format verified against the official v159.7 release atlas.
 */ __turbopack_context__.s([
    "AtlasRegion",
    ()=>AtlasRegion,
    "TextureAtlas",
    ()=>TextureAtlas,
    "TextureRegion",
    ()=>TextureRegion,
    "parseAatls",
    ()=>parseAatls
]);
class TextureRegion {
    texture = null;
    u = 0;
    v = 0;
    u2 = 1;
    v2 = 1;
    width = 0;
    height = 0;
    constructor(texture, x, y, w, h){
        if (texture && x !== undefined && y !== undefined && w !== undefined && h !== undefined) {
            this.texture = texture;
            this.setRegion(x, y, w, h);
        }
    }
    /**
   * Sets the region from pixel coords (arc TextureRegion.set(int,int,int,int) L103-111).
   *
   * V-flip note: this port uploads textures with rows flipped (pre-flipped
   * ImageBitmaps / UNPACK_FLIP_Y_WEBGL — see Texture.fromImage and the batch
   * ctor), so GL v grows from the image BOTTOM: v = image bottom edge,
   * v2 = image top edge (v < v2). arc computes v = y/h unflipped because arc
   * uploads pixmaps unflipped (v = image top, v2 = image bottom); this flip
   * is the bridge between the two upload conventions and matches
   * TextureAtlas.load below — the ONLY self-consistent choice for this port's
   * batch/drawable UV math. Full-texture (0,0,w,h) regions are unaffected
   * ([0,1] both ways).
   */ setRegion(x, y, w, h) {
        const tex = this.texture;
        const inv = 1 / tex.width, invH = 1 / tex.height;
        this.u = x * inv;
        this.v = 1 - (y + h) * invH;
        this.u2 = (x + w) * inv;
        this.v2 = 1 - y * invH;
        this.width = Math.abs(w);
        this.height = Math.abs(h);
    }
    set(reg) {
        this.texture = reg.texture;
        this.u = reg.u;
        this.v = reg.v;
        this.u2 = reg.u2;
        this.v2 = reg.v2;
        this.width = reg.width;
        this.height = reg.height;
    }
    flip(x, y) {
        if (x) {
            const t = this.u;
            this.u = this.u2;
            this.u2 = t;
        }
        if (y) {
            const t = this.v;
            this.v = this.v2;
            this.v2 = t;
        }
    }
    /**
   * Sets UVs directly (arc TextureRegion.set(float,float,float,float) L113-132),
   * including arc's 1x1-region quarter-texel inset (avoids edge-texel sampling
   * artifacts on stretched 1x1 regions on some GPUs).
   * Callers pass GL v-space UVs in THIS port's flipped convention
   * (v = image bottom edge, v2 = image top edge).
   */ setUV(u, v, u2, v2) {
        this.width = Math.round(Math.abs(u2 - u) * (this.texture?.width ?? 0));
        this.height = Math.round(Math.abs(v2 - v) * (this.texture?.height ?? 0));
        if (this.width === 1 && this.height === 1 && this.texture) {
            const adjustX = 0.25 / this.texture.width;
            u += adjustX;
            u2 -= adjustX;
            const adjustY = 0.25 / this.texture.height;
            v += adjustY;
            v2 -= adjustY;
        }
        this.u = u;
        this.v = v;
        this.u2 = u2;
        this.v2 = v2;
    }
}
class AtlasRegion extends TextureRegion {
    name = '';
    offsetX = 0;
    offsetY = 0;
    originalWidth = 0;
    originalHeight = 0;
    packedWidth = 0;
    packedHeight = 0;
    splits = null;
    pads = null;
}
const FILTER_NAMES = [
    'nearest',
    'linear',
    'mipmap',
    'mipmapNearestNearest',
    'mipmapLinearNearest',
    'mipmapNearestLinear',
    'mipmapLinearLinear'
];
const WRAP_NAMES = [
    'mirroredRepeat',
    'clampToEdge',
    'repeat'
];
function parseAatls(data) {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let pos = 0;
    const rdStr = ()=>{
        const len = view.getUint16(pos);
        pos += 2;
        const s = utf8Decode(data, pos, len);
        pos += len;
        return s;
    };
    const rdByte = ()=>view.getUint8(pos++);
    const rdShort = ()=>{
        const v = view.getInt16(pos);
        pos += 2;
        return v;
    };
    const rdInt = ()=>{
        const v = view.getInt32(pos);
        pos += 4;
        return v;
    };
    if (data.length < 6 || String.fromCharCode(data[0], data[1], data[2], data[3], data[4]) !== 'AATLS') {
        throw new Error('Invalid .aatls header');
    }
    pos = 6; // skip magic + version
    const pages = [];
    const regions = [];
    while(pos < data.length){
        const marker = rdByte();
        if (marker !== 1) throw new Error(`Invalid page marker at ${pos}`);
        const image = rdStr();
        const width = rdShort(), height = rdShort();
        const min = FILTER_NAMES[rdByte()], mag = FILTER_NAMES[rdByte()];
        const wrapX = WRAP_NAMES[rdByte()], wrapY = WRAP_NAMES[rdByte()];
        const count = rdInt();
        const pageIdx = pages.length;
        pages.push({
            image,
            width,
            height,
            minFilter: min,
            magFilter: mag,
            wrapX,
            wrapY
        });
        for(let j = 0; j < count; j++){
            const region = new AtlasRegion();
            region.name = rdStr();
            const left = rdShort(), top = rdShort(), w = rdShort(), h = rdShort();
            region.packedWidth = w;
            region.packedHeight = h;
            region.width = w;
            region.height = h;
            region.originalWidth = w;
            region.originalHeight = h;
            // Stash pixel coords: page index in texture lookup happens at load.
            region._page = pageIdx;
            region._left = left;
            region._top = top;
            if (rdByte()) {
                region.offsetX = rdShort();
                region.offsetY = rdShort();
                region.originalWidth = rdShort();
                region.originalHeight = rdShort();
            }
            if (rdByte()) region.splits = [
                rdShort(),
                rdShort(),
                rdShort(),
                rdShort()
            ];
            if (rdByte()) region.pads = [
                rdShort(),
                rdShort(),
                rdShort(),
                rdShort()
            ];
            regions.push(region);
        }
    }
    return {
        pages,
        regions
    };
}
function utf8Decode(bytes, off, len) {
    // Java modified UTF-8: 0 byte encodes as 2-byte; otherwise standard.
    let out = '';
    let end = off + len;
    for(let i = off; i < end;){
        const b = bytes[i++];
        if (b < 0x80) out += String.fromCharCode(b);
        else if (b >> 5 === 6) out += String.fromCharCode((b & 0x1f) << 6 | bytes[i++] & 0x3f);
        else if (b >> 4 === 14) out += String.fromCharCode((b & 0x0f) << 12 | (bytes[i++] & 0x3f) << 6 | bytes[i++] & 0x3f);
        else out += '\ufffd';
    }
    return out;
}
class TextureAtlas {
    textures = [];
    regions = [];
    regionmap = new Map();
    error = null;
    /** Construct from parsed aatls: loads page textures and binds UVs (regions top-left origin → GL bottom-left v flip). */ static async load(data, opts) {
        const atlas = new TextureAtlas();
        const parsed = parseAatls(data);
        const pageTextures = [];
        for (const page of parsed.pages){
            const tex = await opts.loadTexture(page, opts.baseUrl + page.image);
            pageTextures.push(tex);
            atlas.textures.push(tex);
        }
        for (const region of parsed.regions){
            const tagged = region;
            region.texture = pageTextures[tagged._page];
            // setRegion implements the GL v-flip (image y-down → texture v-up), so
            // atlas regions are ready to draw as-is: u = left, u2 = right,
            // v = image BOTTOM edge, v2 = image TOP edge (both in 0..1, v < v2).
            region.setRegion(tagged._left, tagged._top, region.packedWidth, region.packedHeight);
            atlas.regions.push(region);
            atlas.regionmap.set(region.name, region);
            if (region.name === 'error') atlas.error = region;
        }
        if (!atlas.error) {
            atlas.error = atlas.regionmap.get('error') ?? null;
        }
        return atlas;
    }
    find(name) {
        const r = this.regionmap.get(name);
        if (r) return r;
        if (this.error) return this.error;
        throw new Error(`Region "${name}" does not exist`);
    }
    findOr(name, fallback) {
        const r = this.regionmap.get(name);
        if (r) return r;
        const f = this.regionmap.get(fallback);
        return f ?? this.error;
    }
    opt(name) {
        return this.regionmap.get(name) ?? null;
    }
    has(name) {
        return this.regionmap.has(name);
    }
    texture() {
        return this.textures[0];
    }
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/graphics/texture.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

/** Texture — port of arc.graphics.Texture (WebGL2). */ __turbopack_context__.s([
    "Texture",
    ()=>Texture
]);
const GL_FILTERS = {
    nearest: 0x2600,
    linear: 0x2601,
    mipmap: 0x2703,
    mipmapNearestNearest: 0x2700,
    mipmapLinearNearest: 0x2701,
    mipmapNearestLinear: 0x2702,
    mipmapLinearLinear: 0x2703
};
const GL_WRAPS = {
    mirroredRepeat: 0x8370,
    clampToEdge: 0x812F,
    repeat: 0x2901
};
class Texture {
    glTexture = null;
    width = 0;
    height = 0;
    useMipMaps = false;
    minFilter = 'linear';
    magFilter = 'linear';
    wrapX = 'clampToEdge';
    wrapY = 'clampToEdge';
    gl = null;
    /** The context this texture was created on (detects Fast Refresh canvas swaps). */ get glContext() {
        return this.gl;
    }
    static fromImage(gl, source, opts) {
        const tex = new Texture();
        tex.gl = gl;
        tex.glTexture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex.glTexture);
        // all TextureRegion UVs assume bottom-up texel layout (arc semantics):
        // upload images flipped (ImageBitmaps must be created pre-flipped — they
        // ignore this flag in most browsers).
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        tex.width = source.width;
        tex.height = source.height;
        tex.minFilter = opts?.minFilter ?? 'linear';
        tex.magFilter = opts?.magFilter ?? 'linear';
        tex.wrapX = opts?.wrapX ?? 'clampToEdge';
        tex.wrapY = opts?.wrapY ?? 'clampToEdge';
        tex.useMipMaps = tex.minFilter.startsWith('mipmap');
        tex.applyFilters();
        return tex;
    }
    /** create empty texture sized w*h (for glyph pages / render targets) */ static empty(gl, width, height) {
        const tex = new Texture();
        tex.gl = gl;
        tex.width = width;
        tex.height = height;
        tex.glTexture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex.glTexture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        tex.applyFilters();
        return tex;
    }
    setFilter(min, mag) {
        this.minFilter = min;
        this.magFilter = mag;
        this.useMipMaps = min.startsWith('mipmap');
        this.applyFilters();
    }
    setWrap(x, y) {
        this.wrapX = x;
        this.wrapY = y;
        if (!this.gl || !this.glTexture) return;
        const gl = this.gl;
        gl.bindTexture(gl.TEXTURE_2D, this.glTexture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, GL_WRAPS[x]);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, GL_WRAPS[y]);
    }
    applyFilters() {
        if (!this.gl || !this.glTexture) return;
        const gl = this.gl;
        gl.bindTexture(gl.TEXTURE_2D, this.glTexture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, GL_FILTERS[this.minFilter]);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, GL_FILTERS[this.magFilter]);
        if (this.useMipMaps) gl.generateMipmap(gl.TEXTURE_2D);
    }
    bind(unit = 0) {
        if (!this.gl || !this.glTexture) return;
        this.gl.activeTexture(this.gl.TEXTURE0 + unit);
        this.gl.bindTexture(this.gl.TEXTURE_2D, this.glTexture);
    }
    /** upload subimage pixels (rgba8) — used by glyph cache updates */ uploadSub(x, y, w, h, pixels) {
        if (!this.gl || !this.glTexture) return;
        const gl = this.gl;
        gl.bindTexture(gl.TEXTURE_2D, this.glTexture);
        if (pixels instanceof ImageData) {
            gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(pixels.data.buffer));
        } else {
            gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        }
    }
    dispose() {
        if (this.gl && this.glTexture) this.gl.deleteTexture(this.glTexture);
        this.glTexture = null;
    }
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/graphics/gl.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

/**
 * GL — thin typed WebGL2 wrapper.
 * Port of the subset of arc.graphics.gl (GL20/GL30 + arc.graphics.gl.Shader's
 * compile/link path) that this engine needs.
 *
 * Design: the raw WebGL2 context is exposed as `gl.raw`; GL constants are NOT
 * re-wrapped — call sites use `gl.raw.TEXTURE_2D` etc. (numbers).
 * Only helpers with added value (program compile/link with detailed error logs,
 * per-program uniform location caching, framebuffer status check, human readable
 * error names) are implemented here.
 */ __turbopack_context__.s([
    "GL",
    ()=>GL
]);
class GL {
    raw;
    /** per-program uniform location cache (null = cached "not found") */ uniformLocations = new WeakMap();
    constructor(raw){
        this.raw = raw;
    }
    //////////////////////////////////////////////////////////////////////////////////////
    // region program / shader
    /**
   * Compiles a vertex + fragment shader pair and links them into a program.
   * Throws a detailed error (compile log + numbered source lines / link log) on failure,
   * mirroring arc.graphics.gl.Shader's "Failed to compile shader: log" behavior.
   */ createProgram(vertexSrc, fragmentSrc) {
        const gl = this.raw;
        const vertex = this.compileShader(gl.VERTEX_SHADER, vertexSrc);
        let fragment;
        try {
            fragment = this.compileShader(gl.FRAGMENT_SHADER, fragmentSrc);
        } catch (e) {
            gl.deleteShader(vertex);
            throw e;
        }
        const program = gl.createProgram();
        if (!program) throw new Error('GL.createProgram: gl.createProgram() returned null');
        gl.attachShader(program, vertex);
        gl.attachShader(program, fragment);
        gl.linkProgram(program);
        // shaders are only needed for linking; mark them for deletion
        gl.deleteShader(vertex);
        gl.deleteShader(fragment);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            const log = gl.getProgramInfoLog(program) ?? '(no log)';
            gl.deleteProgram(program);
            throw new Error(`GL.createProgram: program link failed:\n${log}`);
        }
        return program;
    }
    compileShader(type, src) {
        const gl = this.raw;
        const shader = gl.createShader(type);
        if (!shader) throw new Error('GL.compileShader: gl.createShader() returned null');
        gl.shaderSource(shader, src);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            const kind = type === gl.VERTEX_SHADER ? 'vertex' : 'fragment';
            const log = gl.getShaderInfoLog(shader) ?? '(no log)';
            const numbered = src.split('\n').map((line, i)=>`${String(i + 1).padStart(4, ' ')}| ${line}`).join('\n');
            gl.deleteShader(shader);
            throw new Error(`GL.createProgram: ${kind} shader compile failed:\n${log}\n` + `---- ${kind} source ----\n${numbered}`);
        }
        return shader;
    }
    /** Cached gl.getUniformLocation. Caches "not found" (null) results too. */ getUniformLocationCached(program, name) {
        let cache = this.uniformLocations.get(program);
        if (!cache) {
            cache = new Map();
            this.uniformLocations.set(program, cache);
        }
        if (!cache.has(name)) {
            cache.set(name, this.raw.getUniformLocation(program, name));
        }
        return cache.get(name) ?? null;
    }
    useProgram(program) {
        this.raw.useProgram(program);
    }
    deleteProgram(program) {
        this.raw.deleteProgram(program);
    }
    // endregion
    //////////////////////////////////////////////////////////////////////////////////////
    // region buffers / VAO
    createBuffer() {
        const b = this.raw.createBuffer();
        if (!b) throw new Error('GL.createBuffer: gl.createBuffer() returned null');
        return b;
    }
    createVertexArray() {
        const v = this.raw.createVertexArray();
        if (!v) throw new Error('GL.createVertexArray: gl.createVertexArray() returned null');
        return v;
    }
    bindBuffer(target, buffer) {
        this.raw.bindBuffer(target, buffer);
    }
    bindVertexArray(vao) {
        this.raw.bindVertexArray(vao);
    }
    bufferData(target, dataOrSize, usage) {
        this.raw.bufferData(target, dataOrSize, usage);
    }
    /** updates part of a buffer's datastore; offset in bytes */ bufferSubData(target, offset, data) {
        this.raw.bufferSubData(target, offset, data);
    }
    deleteBuffer(buffer) {
        this.raw.deleteBuffer(buffer);
    }
    enableVertexAttribArray(index) {
        this.raw.enableVertexAttribArray(index);
    }
    disableVertexAttribArray(index) {
        this.raw.disableVertexAttribArray(index);
    }
    /** offset in bytes */ vertexAttribPointer(index, size, type, normalized, stride, offset) {
        this.raw.vertexAttribPointer(index, size, type, normalized, stride, offset);
    }
    // endregion
    //////////////////////////////////////////////////////////////////////////////////////
    // region state
    enable(cap) {
        this.raw.enable(cap);
    }
    disable(cap) {
        this.raw.disable(cap);
    }
    blendFunc(srcFactor, dstFactor) {
        this.raw.blendFunc(srcFactor, dstFactor);
    }
    clearColor(r, g, b, a) {
        this.raw.clearColor(r, g, b, a);
    }
    clear(mask) {
        this.raw.clear(mask);
    }
    viewport(x, y, w, h) {
        this.raw.viewport(x, y, w, h);
    }
    /** GL scissor coordinates: origin bottom-left, y up. */ scissor(x, y, w, h) {
        this.raw.scissor(x, y, w, h);
    }
    /** texture unit index (0..n), NOT the GL enum */ activeTexture(unit) {
        this.raw.activeTexture(this.raw.TEXTURE0 + unit);
    }
    bindTexture(target, texture) {
        this.raw.bindTexture(target, texture);
    }
    deleteTexture(texture) {
        this.raw.deleteTexture(texture);
    }
    // endregion
    //////////////////////////////////////////////////////////////////////////////////////
    // region drawing
    drawArrays(mode, first, count) {
        this.raw.drawArrays(mode, first, count);
    }
    /** offset in bytes into the bound ELEMENT_ARRAY_BUFFER */ drawElements(mode, count, type, offset) {
        this.raw.drawElements(mode, count, type, offset);
    }
    // endregion
    //////////////////////////////////////////////////////////////////////////////////////
    // region framebuffers
    createFramebuffer() {
        const fb = this.raw.createFramebuffer();
        if (!fb) throw new Error('GL.createFramebuffer: gl.createFramebuffer() returned null');
        return fb;
    }
    bindFramebuffer(target, framebuffer) {
        this.raw.bindFramebuffer(target, framebuffer);
    }
    framebufferTexture2D(target, attachment, textarget, texture, level) {
        this.raw.framebufferTexture2D(target, attachment, textarget, texture, level);
    }
    /**
   * @return whether the framebuffer bound to `target` (default GL_FRAMEBUFFER) is complete
   */ checkFramebufferStatus(target) {
        return this.raw.checkFramebufferStatus(target ?? this.raw.FRAMEBUFFER) === this.raw.FRAMEBUFFER_COMPLETE;
    }
    deleteFramebuffer(framebuffer) {
        this.raw.deleteFramebuffer(framebuffer);
    }
    // endregion
    //////////////////////////////////////////////////////////////////////////////////////
    // region errors
    static ERROR_NAMES = {
        0x0000: 'NO_ERROR',
        0x0500: 'INVALID_ENUM',
        0x0501: 'INVALID_VALUE',
        0x0502: 'INVALID_OPERATION',
        0x0503: 'STACK_OVERFLOW',
        0x0504: 'STACK_UNDERFLOW',
        0x0505: 'OUT_OF_MEMORY',
        0x0506: 'INVALID_FRAMEBUFFER_OPERATION',
        0x300e: 'CONTEXT_LOST_WEBGL'
    };
    /** drains the GL error flag and returns a human readable name ('NO_ERROR' when clean). */ getError() {
        const err = this.raw.getError();
        if (err === 0) return 'NO_ERROR';
        // drain any pending errors so the flag is clean for the next caller
        let next = err;
        while(next !== 0)next = this.raw.getError();
        return GL.ERROR_NAMES[err] ?? `UNKNOWN_ERROR_0x${err.toString(16)}`;
    }
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/util/math.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Angles",
    ()=>Angles,
    "Circle",
    ()=>Circle,
    "Mathf",
    ()=>Mathf,
    "Rand",
    ()=>Rand,
    "Rect",
    ()=>Rect,
    "Scl",
    ()=>Scl,
    "Vec2",
    ()=>Vec2
]);
/** arc math / geometry port. Sources: arc/math/geom/*, arc/util/Mathf.java, arc/util/Scl.java */ var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$time$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/util/time.ts [app-client] (ecmascript)");
;
const Mathf = {
    PI: Math.PI,
    radiansDeg: Math.PI / 180,
    degRad: 180 / Math.PI,
    epsilon: 0.0001,
    rand: Math.random,
    clamp (v, min, max) {
        return v > max ? max : v < min ? min : v;
    },
    clampAngle (a) {
        a %= 360;
        if (a < 0) a += 360;
        return a;
    },
    lerp (from, to, alpha) {
        return from + (to - from) * alpha;
    },
    /** arc Mathf.lerpDelta — lerp with progress multiplied by Time.delta(). */ lerpDelta (from, to, progress) {
        return Mathf.lerp(from, to, Mathf.clamp(progress * __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$time$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Time"].delta, 0, 1));
    },
    approach (from, to, amount) {
        return from < to ? Math.min(from + amount, to) : Math.max(from - amount, to);
    },
    approachDelta (from, to, amount, alpha) {
        return Mathf.approach(from, to, amount * alpha);
    },
    angleDeg (x, y) {
        if (x === 0 && y === 0) return 0;
        return Mathf.clampAngle(Math.atan2(y, x) * Mathf.degRad);
    },
    angleDist (a, b) {
        a = Mathf.clampAngle(a);
        b = Mathf.clampAngle(b);
        let d = Math.abs(a - b);
        if (d > 180) d = 360 - d;
        return d;
    },
    angleDiff (a, b) {
        a = Mathf.clampAngle(a);
        b = Mathf.clampAngle(b);
        let d = b - a;
        if (d > 180) d -= 360;
        if (d < -180) d += 360;
        return d;
    },
    rotateToward (from, to, amount) {
        let diff = Mathf.angleDiff(from, to);
        let abs = Math.abs(diff);
        if (abs < amount) return to;
        return Mathf.clampAngle(from + Math.sign(diff) * amount);
    },
    sinDeg (d) {
        return Math.sin(d * Mathf.radiansDeg);
    },
    cosDeg (d) {
        return Math.cos(d * Mathf.radiansDeg);
    },
    /** Java-style floor div/mod */ floorDiv (x, y) {
        return Math.floor(x / y);
    },
    mod (x, y) {
        return (x % y + y) % y;
    },
    floor (v) {
        return Math.floor(v);
    },
    ceil (v) {
        return Math.ceil(v);
    },
    signum (v) {
        return v > 0 ? 1 : v < 0 ? -1 : 0;
    },
    snap (v, step) {
        const m = v % step;
        return m < step / 2 ? v - m : v - m + step;
    },
    pow2 (v) {
        return v <= 0 ? 0 : 1 << Math.ceil(Math.log2(v));
    },
    nextPow2 (v) {
        return Mathf.pow2(v);
    },
    random (minOrMax, max) {
        if (max === undefined) return Math.random() * minOrMax;
        return minOrMax + Math.random() * (max - minOrMax);
    },
    randomInt (min, max) {
        return Math.floor(Math.random() * (max - min + 1)) + min;
    },
    randomBoolean () {
        return Math.random() < 0.5;
    },
    /** arc Mathf.range(amount) — random value in [-amount, amount]. */ range (amount) {
        return -amount + Math.random() * (2 * amount);
    },
    randomRange (v, range) {
        return v + Mathf.random(-range, range);
    },
    equal (a, b, eps = Mathf.epsilon) {
        return Math.abs(a - b) <= eps;
    },
    zero (v, eps = Mathf.epsilon) {
        return Math.abs(v) <= eps;
    },
    map (v, inMin, inMax, outMin, outMax) {
        return outMin + (v - inMin) / (inMax - inMin) * (outMax - outMin);
    },
    dst (x1, y1, x2, y2) {
        const dx = x2 - x1, dy = y2 - y1;
        return Math.sqrt(dx * dx + dy * dy);
    },
    dst2 (x1, y1, x2, y2) {
        const dx = x2 - x1, dy = y2 - y1;
        return dx * dx + dy * dy;
    },
    len (x, y) {
        return Math.sqrt(x * x + y * y);
    },
    len2 (x, y) {
        return x * x + y * y;
    },
    /** arc Mathf.curve */ curve (v, min, max) {
        if (v <= min) return 0;
        if (v >= max) return 1;
        return 1 - Math.cos((v - min) / (max - min) * Math.PI) / 2 - 0.5;
    },
    sqrt (v) {
        return Math.sqrt(v);
    },
    absin (v, scl, mag) {
        return Math.abs(Math.sin(v / scl * Math.PI * 2)) * mag;
    },
    sin (scl, mag, time) {
        return Math.sin(time / scl * Math.PI * 2) * mag;
    },
    cos (scl, mag, time) {
        return Math.cos(time / scl * Math.PI * 2) * mag;
    }
};
class Vec2 {
    x;
    y;
    constructor(x = 0, y = 0){
        this.x = x;
        this.y = y;
    }
    set(x, y) {
        this.x = x;
        this.y = y;
        return this;
    }
    setv(o) {
        return this.set(o.x, o.y);
    }
    cpy() {
        return new Vec2(this.x, this.y);
    }
    add(x, y) {
        this.x += x;
        this.y += y;
        return this;
    }
    addv(o) {
        return this.add(o.x, o.y);
    }
    sub(x, y) {
        this.x -= x;
        this.y -= y;
        return this;
    }
    subv(o) {
        return this.sub(o.x, o.y);
    }
    scl(s) {
        this.x *= s;
        this.y *= s;
        return this;
    }
    len() {
        return Mathf.len(this.x, this.y);
    }
    len2() {
        return Mathf.len2(this.x, this.y);
    }
    nor() {
        const l = this.len();
        if (l !== 0) {
            this.x /= l;
            this.y /= l;
        }
        return this;
    }
    dst(o) {
        return Mathf.dst(this.x, this.y, o.x, o.y);
    }
    dst2(o) {
        return Mathf.dst2(this.x, this.y, o.x, o.y);
    }
    angle() {
        return Mathf.angleDeg(this.x, this.y);
    }
    rotate(deg) {
        const cos = Math.cos(deg * Mathf.radiansDeg), sin = Math.sin(deg * Mathf.radiansDeg);
        const nx = this.x * cos - this.y * sin, ny = this.x * sin + this.y * cos;
        this.x = nx;
        this.y = ny;
        return this;
    }
    zero() {
        this.x = 0;
        this.y = 0;
        return this;
    }
    isZero() {
        return this.x === 0 && this.y === 0;
    }
}
class Rect {
    x;
    y;
    width;
    height;
    constructor(x = 0, y = 0, width = 0, height = 0){
        this.x = x;
        this.y = y;
        this.width = width;
        this.height = height;
    }
    set(x, y, w, h) {
        this.x = x;
        this.y = y;
        this.width = w;
        this.height = h;
        return this;
    }
    setSize(w, h) {
        this.width = w;
        this.height = h;
        return this;
    }
    setPosition(x, y) {
        this.x = x;
        this.y = y;
        return this;
    }
    contains(x, y) {
        return this.x <= x && this.x + this.width >= x && this.y <= y && this.y + this.height >= y;
    }
    overlaps(o) {
        return this.x < o.x + o.width && this.x + this.width > o.x && this.y < o.y + o.height && this.y + this.height > o.y;
    }
    merge(o) {
        const minX = Math.min(this.x, o.x), minY = Math.min(this.y, o.y);
        const maxX = Math.max(this.x + this.width, o.x + o.width), maxY = Math.max(this.y + this.height, o.y + o.height);
        return this.set(minX, minY, maxX - minX, maxY - minY);
    }
    cpy() {
        return new Rect(this.x, this.y, this.width, this.height);
    }
}
class Circle {
    x;
    y;
    radius;
    constructor(x = 0, y = 0, radius = 0){
        this.x = x;
        this.y = y;
        this.radius = radius;
    }
    contains(px, py) {
        return Mathf.dst2(this.x, this.y, px, py) <= this.radius * this.radius;
    }
}
const Angles = {
    forwardDistance (a, b) {
        return Mathf.angleDist(a, b);
    },
    backwardDifference (a, b) {
        return 360 - Angles.forwardDistance(a, b);
    },
    rotateToward (from, to, speed) {
        return Mathf.rotateToward(from, to, speed);
    }
};
const Scl = {
    scl: 1,
    maxScl: 1,
    apply () {
    // desktop-style fixed scale of 1; can be adjusted by UI scale setting
    },
    sclx (v) {
        return v * Scl.scl;
    },
    scly (v) {
        return v * Scl.scl;
    },
    inv (v) {
        return v / Scl.scl;
    },
    set (v) {
        Scl.scl = v;
    }
};
class Rand {
    seed;
    constructor(seed = 0n){
        this.seed = (seed ^ 0x5deece66dn) & (1n << 48n) - 1n;
    }
    setSeed(seed) {
        this.seed = (seed ^ 0x5deece66dn) & (1n << 48n) - 1n;
    }
    next(bits) {
        this.seed = this.seed * 0x5deece66dn + 0xbn & (1n << 48n) - 1n;
        return Number(BigInt.asIntN(32, this.seed >> BigInt(48 - bits)));
    }
    nextInt() {
        return this.next(32);
    }
    nextIntBound(bound) {
        if (bound <= 0) throw new Error('bound must be positive');
        // power of two fast path
        if ((bound & -bound) === bound) return Number(BigInt(bound) * BigInt(this.next(31)) >> 31n);
        let bits = 0, val = 0;
        do {
            bits = this.next(31);
            val = bits % bound;
        }while (bits - val + (bound - 1) < 0)
        return val;
    }
    nextLong() {
        return (BigInt(this.next(32)) << 32n) + BigInt(this.next(32));
    }
    nextBoolean() {
        return this.next(1) !== 0;
    }
    nextFloat() {
        return this.next(24) / (1 << 24);
    }
    nextDouble() {
        return (this.next(26) * 134217728 + this.next(27)) / 9007199254740992;
    }
    range(min, max) {
        return min + this.nextFloat() * (max - min);
    }
    random(minOrMax, max) {
        return max === undefined ? this.nextFloat() * minOrMax : minOrMax + this.nextFloat() * (max - minOrMax);
    }
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/graphics/math.ts [app-client] (ecmascript) <locals>", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([]);
/**
 * [W1-D COMPAT SHIM] `graphics/color.ts` imports './math' but the math port
 * lives in `arc/util/math.ts`. This re-export fixes resolution for every
 * consumer of Color. If the lead moves/fixes math, this file can be deleted.
 */ var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/util/math.ts [app-client] (ecmascript)");
;
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/graphics/color.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Color",
    ()=>Color,
    "Colors",
    ()=>Colors,
    "putColor",
    ()=>putColor
]);
/**
 * Color — port of arc.graphics.Color + Colors registry.
 * Internal float rgb 0..1, packed as 0xAARRGGBB ints for rendering.
 */ var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/math.ts [app-client] (ecmascript) <locals>");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/util/math.ts [app-client] (ecmascript)");
;
class Color {
    r = 0;
    g = 0;
    b = 0;
    a = 1;
    constructor(r = 0, g = 0, b = 0, a = 1){
        this.r = r;
        this.g = g;
        this.b = b;
        this.a = a;
    }
    static white = new Color(1, 1, 1, 1);
    static black = new Color(0, 0, 0, 1);
    static clear = new Color(0, 0, 0, 0);
    static gray = new Color(0.5, 0.5, 0.5, 1);
    static lightGray = new Color(0.75, 0.75, 0.75, 1);
    static darkGray = new Color(0.25, 0.25, 0.25, 1);
    static red = new Color(1, 0, 0, 1);
    static green = new Color(0, 1, 0, 1);
    static blue = new Color(0, 0, 1, 1);
    static orange = new Color(1, 0.5, 0, 1);
    static yellow = new Color(1, 1, 0, 1);
    static magenta = new Color(1, 0, 1, 1);
    static cyan = new Color(0, 1, 1, 1);
    static forest = new Color(0.11, 0.47, 0.09, 1);
    static olive = new Color(0.42, 0.5, 0.06, 1);
    static purple = new Color(0.5, 0, 0.5, 1);
    static scarlet = new Color(1, 0.14, 0.14, 1);
    static pink = new Color(1, 0.68, 0.81, 1);
    static coral = new Color(1, 0.5, 0.31, 1);
    static brown = new Color(0.45, 0.29, 0.07, 1);
    static tan = new Color(0.82, 0.71, 0.55, 1);
    static slate = new Color(0.26, 0.30, 0.39, 1);
    static gold = new Color(1, 0.8, 0.25, 1);
    set(r, g, b, a = 1) {
        this.r = r;
        this.g = g;
        this.b = b;
        this.a = a;
        return this;
    }
    setc(o) {
        return this.set(o.r, o.g, o.b, o.a);
    }
    cpy() {
        return new Color(this.r, this.g, this.b, this.a);
    }
    /** sets from hex string like "#ff0000" or "#ff0000ff" */ setHex(hex) {
        let h = hex.startsWith('#') ? hex.slice(1) : hex;
        if (h.length === 6) h += 'ff';
        const v = parseInt(h, 16);
        return this.rgba8888(v);
    }
    /** set from packed 0xRRGGBBAA (arc rgba8888 layout) */ rgba8888(v) {
        this.r = (v >>> 24 & 0xff) / 255;
        this.g = (v >>> 16 & 0xff) / 255;
        this.b = (v >>> 8 & 0xff) / 255;
        this.a = (v & 0xff) / 255;
        return this;
    }
    /** Mindustry/arc style: hex int 0xAARRGGBB ("rgba" in java code via Color.valueOf(int)) */ setInt(v) {
        // arc Color(int rgba) treats as r<<24|g<<16|b<<8|a — but Mindustry hex literals like 0xff0000ff
        // In arc, valueOf("#rrggbbaa") => rgba8888 layout. Treat same as rgba8888.
        return this.rgba8888(v >>> 0);
    }
    packRgba() {
        return (this.r * 255 << 24 | this.g * 255 << 16 | this.b * 255 << 8 | this.a * 255) >>> 0;
    }
    /** packed ABGR float used by SpriteBatch color attribute (little endian rgba byte layout) */ abgrPacked() {
        return (this.a * 255 << 24 | this.b * 255 << 16 | this.g * 255 << 8 | this.r * 255) >>> 0;
    }
    mul(o) {
        this.r *= o.r;
        this.g *= o.g;
        this.b *= o.b;
        this.a *= o.a;
        return this;
    }
    mulFloat(v) {
        this.r *= v;
        this.g *= v;
        this.b *= v;
        this.a *= v;
        return this;
    }
    lerp(o, t) {
        this.r = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].lerp(this.r, o.r, t);
        this.g = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].lerp(this.g, o.g, t);
        this.b = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].lerp(this.b, o.b, t);
        this.a = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].lerp(this.a, o.a, t);
        return this;
    }
    write(string) {
        return this.setHex(string);
    }
    valueOf(v) {
        return this.setHex(v);
    }
    aof(v) {
        this.a = v;
        return this;
    }
    lightness() {
        return (this.r + this.g + this.b) / 3;
    }
    isZero() {
        return this.r === 0 && this.g === 0 && this.b === 0 && this.a === 0;
    }
    toString() {
        const to2 = (v)=>Math.round(v * 255).toString(16).padStart(2, '0');
        return `#${to2(this.r)}${to2(this.g)}${to2(this.b)}${to2(this.a)}`;
    }
    /** Mindustry's gray() helper */ gray(v) {
        return this.set(v, v, v, 1);
    }
    hue() {
        const max = Math.max(this.r, this.g, this.b), min = Math.min(this.r, this.g, this.b);
        if (max === min) return 0;
        const d = max - min;
        let h = 0;
        if (max === this.r) h = (this.g - this.b) / d % 6;
        else if (max === this.g) h = (this.b - this.r) / d + 2;
        else h = (this.r - this.g) / d + 4;
        return (h * 60 % 360 + 360) % 360;
    }
    saturation() {
        const max = Math.max(this.r, this.g, this.b), min = Math.min(this.r, this.g, this.b);
        return max === 0 ? 0 : (max - min) / max;
    }
    value() {
        return Math.max(this.r, this.g, this.b);
    }
    fromHSV(h, s, v) {
        const c = v * s, hh = h % 360 / 60, x = c * (1 - Math.abs(hh % 2 - 1));
        let r = 0, g = 0, b = 0;
        if (hh >= 0 && hh < 1) {
            r = c;
            g = x;
        } else if (hh < 2) {
            r = x;
            g = c;
        } else if (hh < 3) {
            g = c;
            b = x;
        } else if (hh < 4) {
            g = x;
            b = c;
        } else if (hh < 5) {
            r = x;
            b = c;
        } else {
            r = c;
            b = x;
        }
        const m = v - c;
        return this.set(r + m, g + m, b + m, 1);
    }
    shiftHue(deg) {
        return this.fromHSV(this.hue() + deg, this.saturation(), this.value());
    }
}
const Colors = new Map();
function putColor(name, hex) {
    const c = new Color().setHex(hex);
    Colors.set(name, c);
    return c;
}
putColor('white', '#ffffff');
putColor('black', '#000000');
putColor('gray', '#808080');
putColor('lightgray', '#c0c0c0');
putColor('darkgray', '#404040');
putColor('red', '#ff0000');
putColor('green', '#00ff00');
putColor('blue', '#0000ff');
putColor('orange', '#ff8000');
putColor('yellow', '#ffff00');
putColor('accent', '#ffd37f'); // Mindustry Pal.accent
putColor('stat', '#ffd37f');
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/graphics/batch.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Draw",
    ()=>Draw,
    "Fill",
    ()=>Fill,
    "Lines",
    ()=>Lines,
    "ScissorStack",
    ()=>ScissorStack,
    "SpriteBatch",
    ()=>SpriteBatch,
    "colorPackedOf",
    ()=>colorPackedOf,
    "makeOrtho",
    ()=>makeOrtho,
    "packColor",
    ()=>packColor,
    "packedA",
    ()=>packedA,
    "packedB",
    ()=>packedB,
    "packedG",
    ()=>packedG,
    "packedR",
    ()=>packedR,
    "rgba8888ToPacked",
    ()=>rgba8888ToPacked,
    "whiteRegion",
    ()=>whiteRegion
]);
/**
 * batch.ts — port of arc.graphics.g2d {Batch, SpriteBatch, Draw, Fill, Lines, ScissorStack}
 * (arc v159.7 @ c9686eb5, sources: arc/arc-core/src/arc/graphics/g2d/*.java)
 *
 * ─── Vertex format ────────────────────────────────────────────────────────────
 * Single interleaved buffer, stride 24 bytes / 6 float slots per vertex:
 *   [0..8)   position.xy  float32 x2          → a_position  (vec2 float)
 *   [8..16)  uv.xy        float32 x2          → a_texcoord0 (vec2 float)
 *   [16..20) color        uint32 (r,g,b,a LE) → a_color     (vec4, UNSIGNED_BYTE normalized)
 *   [20..24) pad          uint32 (unused)
 * Quad vertex order (exact arc SpriteBatch.constructVertices port):
 *   v1=(x,y)      uv=(u, v2r)      v2=(x,y+h)   uv=(u, vr)
 *   v3=(x+w,y+h)  uv=(u2r, vr)     v4=(x+w,y)   uv=(u2r, v2r)
 * Indices per quad: (0,1,2),(2,3,0); fixed capacity of `maxSprites` (4096) quads.
 *
 * ─── Packed colors ────────────────────────────────────────────────────────────
 * arc stores colors as float-with-int-bits (Color.toFloatBits). Our port stores
 * the SAME ABGR uint32 layout as a plain JS number: (a<<24)|(b<<16)|(g<<8)|r.
 * getPackedColor()/setPackedColor()/Fill.quadC/Draw.quad colors use this format.
 * (No 0xfeffffff bit-hack / 254 alpha correction — uint32 needs none.)
 *
 * ─── Mix color ────────────────────────────────────────────────────────────────
 * arc sends a per-vertex mix color. Per the sibling shader contract
 * (src/game/arc/graphics/shaders.ts) our SpriteShader carries the mix color as a
 * *uniform* named `u_color` (vec4 rgba 0..1; Mindustry default.frag semantics:
 * final = v_color * mix(tex, vec4(u_color.rgb, tex.a), u_color.a)). Because it
 * is a uniform, the batch flushes whenever the mix color changes between
 * submissions so buffered quads keep the mix they were drawn with.
 *
 * ─── Coordinate system ────────────────────────────────────────────────────────
 * The vertex math is an exact port and is axis-agnostic; orientation is decided
 * by the projection matrix. This port's cameras use y-down ortho (see camera.ts
 * setToOrtho(yDown=true) and Draw.proj below), matching region.ts UVs (which
 * assume UNPACK_FLIP_Y_WEBGL uploads; the batch constructor enables that global
 * flag) and browser-native top-left coordinates.
 *
 * ─── Sibling contracts (structural types) ─────────────────────────────────────
 * `GLWrapper` mirrors src/game/arc/graphics/gl.ts (`class GL`), `SpriteShaderLike`
 * mirrors src/game/arc/graphics/shaders.ts (`class SpriteShader`). The real
 * classes satisfy these interfaces structurally.
 */ var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/color.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$region$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/region.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$texture$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/texture.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/util/math.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/core.ts [app-client] (ecmascript)");
;
;
;
;
;
function packColor(r, g, b, a) {
    return (255 * a << 24 | 255 * b << 16 | 255 * g << 8 | 255 * r) >>> 0;
}
function colorPackedOf(c) {
    return packColor(c.r, c.g, c.b, c.a);
}
function packedR(p) {
    return p & 0xff;
}
function packedG(p) {
    return p >>> 8 & 0xff;
}
function packedB(p) {
    return p >>> 16 & 0xff;
}
function packedA(p) {
    return p >>> 24 & 0xff;
}
function rgba8888ToPacked(v) {
    const r = v >>> 24 & 0xff, g = v >>> 16 & 0xff, b = v >>> 8 & 0xff, a = v & 0xff;
    return (a << 24 | b << 16 | g << 8 | r) >>> 0;
}
const WHITE_PACKED = 0xffffffff;
const PI2 = Math.PI * 2;
function makeOrtho(out, x, y, w, h, yDown) {
    const right = x + w, top = y + h;
    const xr = 2 / (right - x);
    const yr = 2 / (top - y);
    const tx = -(right + x) / (right - x);
    const ty = -(top + y) / (top - y);
    out.fill(0);
    out[0] = xr;
    out[5] = yDown ? -yr : yr;
    out[10] = 1;
    out[12] = tx;
    out[13] = yDown ? -ty : ty;
    out[15] = 1;
    return out;
}
/** arc Angles.trnsx / trnsy (degrees). */ function trnsx(angle, len) {
    return len * __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].cosDeg(angle);
}
function trnsy(angle, len) {
    return len * __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].sinDeg(angle);
}
/** arc Vec2.setLength. */ function setLength(v, len) {
    const l = v.len();
    if (l > 0) v.scl(len / l);
}
// ─────────────────────────────────────────────────────────────────────────────
// SpriteBatch — port of arc.graphics.g2d.Batch + SpriteBatch (no sort mode;
// z() is a tracked no-op like arc's base Batch)
// ─────────────────────────────────────────────────────────────────────────────
const VERT_STRIDE = 24; // bytes per vertex
const FLOATS_PER_VERTEX = 6;
class SpriteBatch {
    /** Max quads buffered before an automatic flush (fixed, like arc's ctor size). */ maxSprites = 4096;
    /** Counts up for every draw call. Only ever reset by the user. */ static totalDrawCalls = 0;
    gl;
    shader;
    /** Current projection (4x4 column-major). Mutate via setProjection() (flushes). */ projection = new Float32Array(16);
    vertexData;
    vertsF;
    vertsU;
    vertsU8;
    vao = null;
    vbo = null;
    ibo = null;
    quadCount = 0;
    lastTexture = null;
    drawing = false;
    colorPacked = WHITE_PACKED;
    mixColorPacked = 0;
    /** mix color the currently buffered quads were submitted with (uniform state). */ bufferMix = 0;
    blending = true;
    blendSrc = 0x0302;
    blendDst = 0x0303;
    blendSrcAlpha = 0x0001;
    blendDstAlpha = 0x0303;
    lastZ = 0;
    /** current affine [m00, m01, m02, m10, m11, m12]; world = M * local */ transform = new Float32Array([
        1,
        0,
        0,
        0,
        1,
        0
    ]);
    transformStack = [];
    transformDepth = 0;
    transformIsIdentity = true;
    retColor = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"]();
    aPos = -1;
    aUV = -1;
    aColor = -1;
    uProj = null;
    uTexture = null;
    uMix = null;
    constructor(gl, shader){
        this.gl = gl;
        this.shader = shader;
        // Global flag so Texture.fromImage uploads flip rows: region.ts UVs are
        // computed for flipped (GL-style, v=0 at image bottom) uploads.
        gl.raw.pixelStorei(gl.raw.UNPACK_FLIP_Y_WEBGL, true);
        // Neutral 1x1 y-down ortho until a camera sets the real projection.
        makeOrtho(this.projection, 0, 0, 1, 1, true);
        this.cacheLocations();
        this.setupMesh();
    }
    cacheLocations() {
        const raw = this.gl.raw;
        const prog = this.shader.program;
        if (!prog) return;
        const attr = (names)=>{
            for (const n of names){
                const l = raw.getAttribLocation(prog, n);
                if (l >= 0) return l;
            }
            return -1;
        };
        this.aPos = attr([
            'a_position',
            'a_Position'
        ]);
        this.aUV = attr([
            'a_texcoord0',
            'a_texCoord0',
            'a_texCoord'
        ]);
        this.aColor = attr([
            'a_color',
            'a_Color'
        ]);
        const uni = (names)=>{
            for (const n of names){
                const l = raw.getUniformLocation(prog, n);
                if (l) return l;
            }
            return null;
        };
        this.uProj = uni([
            'u_projTrans',
            'u_proj'
        ]);
        this.uTexture = uni([
            'u_texture',
            'u_sampler'
        ]);
        // SpriteShader (shaders.ts) carries the mix color as `u_color`; probe the
        // alternate names for custom shaders built against the older contract.
        this.uMix = uni([
            'u_color',
            'u_mix_color',
            'u_mixColor',
            'u_mixcol'
        ]);
        if (this.aPos < 0) throw new Error('SpriteBatch: shader has no a_position attribute');
    }
    setupMesh() {
        const raw = this.gl.raw;
        const bytes = this.maxSprites * 4 * VERT_STRIDE;
        this.vertexData = new ArrayBuffer(bytes);
        this.vertsF = new Float32Array(this.vertexData);
        this.vertsU = new Uint32Array(this.vertexData);
        this.vertsU8 = new Uint8Array(this.vertexData);
        const indices = new Uint16Array(this.maxSprites * 6);
        for(let i = 0, j = 0; i < indices.length; i += 6, j += 4){
            indices[i] = j;
            indices[i + 1] = j + 1;
            indices[i + 2] = j + 2;
            indices[i + 3] = j + 2;
            indices[i + 4] = j + 3;
            indices[i + 5] = j;
        }
        this.vao = raw.createVertexArray();
        raw.bindVertexArray(this.vao);
        this.vbo = raw.createBuffer();
        raw.bindBuffer(raw.ARRAY_BUFFER, this.vbo);
        raw.bufferData(raw.ARRAY_BUFFER, bytes, raw.DYNAMIC_DRAW);
        if (this.aPos >= 0) {
            raw.enableVertexAttribArray(this.aPos);
            raw.vertexAttribPointer(this.aPos, 2, raw.FLOAT, false, VERT_STRIDE, 0);
        }
        if (this.aUV >= 0) {
            raw.enableVertexAttribArray(this.aUV);
            raw.vertexAttribPointer(this.aUV, 2, raw.FLOAT, false, VERT_STRIDE, 8);
        }
        if (this.aColor >= 0) {
            raw.enableVertexAttribArray(this.aColor);
            raw.vertexAttribPointer(this.aColor, 4, raw.UNSIGNED_BYTE, true, VERT_STRIDE, 16);
        }
        this.ibo = raw.createBuffer();
        raw.bindBuffer(raw.ELEMENT_ARRAY_BUFFER, this.ibo);
        raw.bufferData(raw.ELEMENT_ARRAY_BUFFER, indices, raw.STATIC_DRAW);
        raw.bindVertexArray(null);
    }
    dispose() {
        const raw = this.gl.raw;
        if (this.vao) raw.deleteVertexArray(this.vao);
        if (this.vbo) raw.deleteBuffer(this.vbo);
        if (this.ibo) raw.deleteBuffer(this.ibo);
        this.vao = this.vbo = this.ibo = null;
        this.quadCount = 0;
    }
    // ── projection ─────────────────────────────────────────────────────────────
    /** Sets the projection matrix. Flushes first (arc Batch.setProjection). */ setProjection(mat) {
        this.flush();
        this.projection.set(mat);
    }
    // ── color state ────────────────────────────────────────────────────────────
    getPackedColor() {
        return this.colorPacked;
    }
    setPackedColor(packed) {
        this.colorPacked = packed >>> 0;
    }
    getPackedMixColor() {
        return this.mixColorPacked;
    }
    setPackedMixColor(packed) {
        this.mixColorPacked = packed >>> 0;
    }
    setColor(color) {
        this.colorPacked = packColor(color.r, color.g, color.b, color.a);
    }
    setColorf(r, g, b, a = 1) {
        this.colorPacked = packColor(r, g, b, a);
    }
    /** Returns a REUSED Color instance (arc semantics — copy it if you keep it). */ getColor() {
        const p = this.colorPacked;
        this.retColor.r = (p & 0xff) / 255;
        this.retColor.g = (p >>> 8 & 0xff) / 255;
        this.retColor.b = (p >>> 16 & 0xff) / 255;
        this.retColor.a = (p >>> 24 & 0xff) / 255;
        return this.retColor;
    }
    /** Sets the shader mix color (arc setPackedMixColor, via uniform). null → clear. */ setMixCol(color, alpha) {
        this.mixColorPacked = color === null ? 0 : packColor(color.r, color.g, color.b, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(alpha, 0, 1));
    }
    setAlpha(a) {
        const alpha = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(a, 0, 1) * 255 | 0;
        this.colorPacked = (this.colorPacked & 0x00ffffff | alpha << 24) >>> 0;
    }
    getAlpha() {
        return (this.colorPacked >>> 24 & 0xff) / 255;
    }
    // ── transform stack (applied at vertex construction time) ──────────────────
    pushTransform() {
        let s = this.transformStack[this.transformDepth];
        if (!s) {
            s = new Float32Array(6);
            this.transformStack[this.transformDepth] = s;
        }
        s.set(this.transform);
        this.transformDepth++;
    }
    popTransform() {
        if (this.transformDepth === 0) return;
        this.transformDepth--;
        this.transform.set(this.transformStack[this.transformDepth]);
        this.checkTransformIdentity();
    }
    /** Post-multiplies a translation (arc Mat.translate semantics). */ translate(x, y) {
        const t = this.transform;
        t[2] += t[0] * x + t[1] * y;
        t[5] += t[3] * x + t[4] * y;
        this.checkTransformIdentity();
    }
    /** Post-multiplies a CCW rotation in degrees (arc Mat.setToRotation; appears
   *  clockwise on screen in a y-down projection). */ rotate(deg) {
        const t = this.transform;
        const cos = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].cosDeg(deg), sin = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].sinDeg(deg);
        const m00 = t[0], m01 = t[1], m10 = t[3], m11 = t[4];
        t[0] = m00 * cos + m01 * sin;
        t[3] = m10 * cos + m11 * sin;
        t[1] = m01 * cos - m00 * sin;
        t[4] = m11 * cos - m10 * sin;
        this.checkTransformIdentity();
    }
    /** Post-multiplies a scale (arc Mat.scale semantics). */ scale(x, y) {
        const t = this.transform;
        t[0] *= x;
        t[3] *= x;
        t[1] *= y;
        t[4] *= y;
        this.checkTransformIdentity();
    }
    /** Current affine [m00, m01, m02, m10, m11, m12] (do not mutate while drawing). */ getTransform() {
        return this.transform;
    }
    /** Rough TRS decomposition of the current transform (lossy if sheared). */ decomposeTransform(out) {
        const t = this.transform;
        out.sx = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].len(t[0], t[3]);
        out.sy = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].len(t[1], t[4]);
        out.rot = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clampAngle(Math.atan2(t[3], t[0]) * __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].degRad);
        out.cx = t[2];
        out.cy = t[5];
        return out;
    }
    checkTransformIdentity() {
        const t = this.transform;
        this.transformIsIdentity = t[0] === 1 && t[1] === 0 && t[2] === 0 && t[3] === 0 && t[4] === 1 && t[5] === 0;
    }
    // ── flush control ──────────────────────────────────────────────────────────
    isDrawing() {
        return this.drawing;
    }
    begin() {
        if (this.drawing) throw new Error('SpriteBatch.begin: already drawing');
        this.drawing = true;
    }
    end() {
        if (!this.drawing) throw new Error('SpriteBatch.end: not drawing');
        this.drawing = false;
        this.flush();
    }
    /** Discards any pending sprites (arc Batch.discard). */ discard() {
        this.quadCount = 0;
    }
    /** Number of vertices currently buffered (test hook). */ vertexCount() {
        return this.quadCount * 4;
    }
    /** Tracked no-op layer hint (arc Batch.z) — sorting is the caller's job. */ z(z) {
        this.lastZ = z;
    }
    getZ() {
        return this.lastZ;
    }
    // ── blending ───────────────────────────────────────────────────────────────
    /** Enables normal alpha blending (arc Blending.normal); flushes on change. */ blend() {
        if (!this.blending || this.blendSrc !== 0x0302 || this.blendDst !== 0x0303 || this.blendSrcAlpha !== 0x0001 || this.blendDstAlpha !== 0x0303) this.flush();
        this.blending = true;
        this.blendSrc = 0x0302;
        this.blendDst = 0x0303; // SRC_ALPHA, ONE_MINUS_SRC_ALPHA
        this.blendSrcAlpha = 0x0001;
        this.blendDstAlpha = 0x0303; // ONE, ONE_MINUS_SRC_ALPHA
    }
    /** Disables blending; flushes on change (arc Blending.disabled). */ disableBlend() {
        if (this.blending) this.flush();
        this.blending = false;
    }
    /** Raw blend mode control with GL enums; flushes on change (arc setBlending). */ setBlendFunc(src, dst, srcAlpha = src, dstAlpha = dst) {
        if (this.blendSrc !== src || this.blendDst !== dst || this.blendSrcAlpha !== srcAlpha || this.blendDstAlpha !== dstAlpha) {
            this.flush();
            this.blendSrc = src;
            this.blendDst = dst;
            this.blendSrcAlpha = srcAlpha;
            this.blendDstAlpha = dstAlpha;
        }
        this.blending = true;
    }
    // ── submission internals ───────────────────────────────────────────────────
    /** State guard before appending a quad: texture / mix / capacity (arc drawSuper). */ prep(tex) {
        if (this.quadCount > 0) {
            if (tex !== this.lastTexture || this.mixColorPacked !== this.bufferMix) this.flush();
            else if (this.quadCount >= this.maxSprites) this.flush();
        }
        this.lastTexture = tex;
        this.bufferMix = this.mixColorPacked;
    }
    /**
   * Raw 4-vertex emit: applies the current transform to positions and writes
   * per-vertex uv + packed color. The port of arc's raw float-vertex path.
   */ emit(x1, y1, x2, y2, x3, y3, x4, y4, u1, v1, u2, v2, u3, v3, u4, v4, c1, c2, c3, c4) {
        if (this.quadCount >= this.maxSprites) this.flush();
        const f = this.vertsF, u = this.vertsU;
        let o = this.quadCount * 4 * FLOATS_PER_VERTEX;
        if (this.transformIsIdentity) {
            f[o] = x1;
            f[o + 1] = y1;
            f[o + 2] = u1;
            f[o + 3] = v1;
            u[o + 4] = c1;
            o += FLOATS_PER_VERTEX;
            f[o] = x2;
            f[o + 1] = y2;
            f[o + 2] = u2;
            f[o + 3] = v2;
            u[o + 4] = c2;
            o += FLOATS_PER_VERTEX;
            f[o] = x3;
            f[o + 1] = y3;
            f[o + 2] = u3;
            f[o + 3] = v3;
            u[o + 4] = c3;
            o += FLOATS_PER_VERTEX;
            f[o] = x4;
            f[o + 1] = y4;
            f[o + 2] = u4;
            f[o + 3] = v4;
            u[o + 4] = c4;
        } else {
            const t = this.transform;
            const m00 = t[0], m01 = t[1], m02 = t[2], m10 = t[3], m11 = t[4], m12 = t[5];
            let tx = m00 * x1 + m01 * y1 + m02, ty = m10 * x1 + m11 * y1 + m12;
            f[o] = tx;
            f[o + 1] = ty;
            f[o + 2] = u1;
            f[o + 3] = v1;
            u[o + 4] = c1;
            o += FLOATS_PER_VERTEX;
            tx = m00 * x2 + m01 * y2 + m02;
            ty = m10 * x2 + m11 * y2 + m12;
            f[o] = tx;
            f[o + 1] = ty;
            f[o + 2] = u2;
            f[o + 3] = v2;
            u[o + 4] = c2;
            o += FLOATS_PER_VERTEX;
            tx = m00 * x3 + m01 * y3 + m02;
            ty = m10 * x3 + m11 * y3 + m12;
            f[o] = tx;
            f[o + 1] = ty;
            f[o + 2] = u3;
            f[o + 3] = v3;
            u[o + 4] = c3;
            o += FLOATS_PER_VERTEX;
            tx = m00 * x4 + m01 * y4 + m02;
            ty = m10 * x4 + m11 * y4 + m12;
            f[o] = tx;
            f[o + 1] = ty;
            f[o + 2] = u4;
            f[o + 3] = v4;
            u[o + 4] = c4;
        }
        this.quadCount++;
    }
    /**
   * Exact port of SpriteBatch.draw(region, x, y, originX, originY, w, h, rot):
   * (x, y) is the quad's first corner (top-left in a y-down projection), w/h
   * extend toward +x/+y, rotation is about (originX, originY) relative to (x, y)
   * in the CCW-math direction (clockwise on screen when y points down).
   */ draw(region, x, y, w, h, originX = 0, originY = 0, rotation = 0) {
        const tex = region.texture;
        if (!tex || !tex.glTexture) return;
        const width = w ?? region.width;
        const height = h ?? region.height;
        this.prep(tex);
        const ru = region.u, rv = region.v, ru2 = region.u2, rv2 = region.v2;
        let x1, y1, x2, y2, x3, y3, x4, y4;
        if (!__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].zero(rotation)) {
            // bottom left and top right corner points relative to origin (arc)
            const worldOriginX = x + originX, worldOriginY = y + originY;
            const fx = -originX, fy = -originY, fx2 = width - originX, fy2 = height - originY;
            const cos = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].cosDeg(rotation), sin = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].sinDeg(rotation);
            x1 = cos * fx - sin * fy + worldOriginX;
            y1 = sin * fx + cos * fy + worldOriginY;
            x2 = cos * fx - sin * fy2 + worldOriginX;
            y2 = sin * fx + cos * fy2 + worldOriginY;
            x3 = cos * fx2 - sin * fy2 + worldOriginX;
            y3 = sin * fx2 + cos * fy2 + worldOriginY;
            x4 = x1 + (x3 - x2);
            y4 = y3 - (y2 - y1);
        } else {
            const fx2 = x + width, fy2 = y + height;
            x1 = x;
            y1 = y;
            x2 = x;
            y2 = fy2;
            x3 = fx2;
            y3 = fy2;
            x4 = fx2;
            y4 = y;
        }
        const c = this.colorPacked;
        this.emit(x1, y1, x2, y2, x3, y3, x4, y4, ru, rv2, ru, rv, ru2, rv, ru2, rv2, c, c, c, c);
    }
    /** Full-texture quad with explicit UVs and current color (Draw.fbo-style path). */ drawUV(texture, x, y, w, h, u, v, u2, v2) {
        if (!texture.glTexture) return;
        this.prep(texture);
        const c = this.colorPacked;
        this.emit(x, y, x, y + h, x + w, y + h, x + w, y, u, v2, u, v, u2, v, u2, v2, c, c, c, c);
    }
    /** Fast path: full-texture rect with an explicit packed color, without
   *  disturbing the batch color state (static block caches use this). */ drawRect(texture, x, y, w, h, colorPacked) {
        if (!texture.glTexture) return;
        this.prep(texture);
        const c = colorPacked >>> 0;
        this.emit(x, y, x, y + h, x + w, y + h, x + w, y, 0, 1, 0, 0, 1, 0, 1, 1, c, c, c, c);
    }
    /**
   * Raw textured quad with per-vertex UVs and packed colors — the port of arc's
   * Draw.vert float-array path. Corners in arc quad order 1..4.
   */ quadTex(texture, x1, y1, x2, y2, x3, y3, x4, y4, u1, v1, u2, v2, u3, v3, u4, v4, c1, c2, c3, c4) {
        if (!texture.glTexture) return;
        this.prep(texture);
        const c = this.colorPacked;
        this.emit(x1, y1, x2, y2, x3, y3, x4, y4, u1, v1, u2, v2, u3, v3, u4, v4, c1 ?? c, c2 ?? c, c3 ?? c, c4 ?? c);
    }
    /**
   * Convenience quad on the white texture with the Fill.quad(region, ...) UV
   * mapping: corner1→(u,v), corner2→(u,v2), corner3→(u2,v2), corner4→(u2,v).
   */ quad(x1, y1, x2, y2, x3, y3, x4, y4, u, v, u2, v2, c1, c2, c3, c4) {
        const region = whiteRegion(this.gl);
        this.quadTex(region.texture, x1, y1, x2, y2, x3, y3, x4, y4, u, v, u, v2, u2, v2, u2, v, c1, c2, c3, c4);
    }
    /** Region quad with Fill.quad(region, x1..y4) UV mapping and per-vertex colors. */ quadRegion(region, x1, y1, x2, y2, x3, y3, x4, y4, c1, c2, c3, c4) {
        this.quadTex(region.texture, x1, y1, x2, y2, x3, y3, x4, y4, region.u, region.v, region.u, region.v2, region.u2, region.v2, region.u2, region.v, c1, c2, c3, c4);
    }
    // ── flush ──────────────────────────────────────────────────────────────────
    flush() {
        if (this.quadCount === 0) return;
        const gl = this.gl, raw = gl.raw;
        const prog = this.shader.program;
        if (!prog) {
            this.quadCount = 0;
            return;
        }
        raw.useProgram(prog);
        // sibling hook (binds program / misc uniforms); batch uniforms are set
        // afterwards so batch state always wins.
        const shaderMix = this.shader.mixColor;
        if (shaderMix) {
            const bm = this.bufferMix;
            shaderMix.set((bm & 0xff) / 255, (bm >>> 8 & 0xff) / 255, (bm >>> 16 & 0xff) / 255, (bm >>> 24 & 0xff) / 255);
        }
        this.shader.apply();
        if (this.uProj) raw.uniformMatrix4fv(this.uProj, false, this.projection);
        if (this.uTexture) raw.uniform1i(this.uTexture, 0);
        if (this.uMix) {
            const m = this.bufferMix;
            raw.uniform4f(this.uMix, (m & 0xff) / 255, (m >>> 8 & 0xff) / 255, (m >>> 16 & 0xff) / 255, (m >>> 24 & 0xff) / 255);
        }
        raw.depthMask(false);
        if (this.blending) {
            gl.enable(raw.BLEND);
            raw.blendFuncSeparate(this.blendSrc, this.blendDst, this.blendSrcAlpha, this.blendDstAlpha);
        } else {
            gl.disable(raw.BLEND);
        }
        if (this.lastTexture) this.lastTexture.bind(0);
        raw.bindVertexArray(this.vao);
        // explicit bind: bufferSubData targets the global ARRAY_BUFFER binding
        raw.bindBuffer(raw.ARRAY_BUFFER, this.vbo);
        // (srcOffset/length are in elements of the view — bytes for Uint8Array)
        raw.bufferSubData(raw.ARRAY_BUFFER, 0, this.vertsU8, 0, this.quadCount * 4 * VERT_STRIDE);
        raw.drawElements(raw.TRIANGLES, this.quadCount * 6, raw.UNSIGNED_SHORT, 0);
        raw.bindVertexArray(null);
        SpriteBatch.totalDrawCalls++;
        this.quadCount = 0;
    }
}
// ─────────────────────────────────────────────────────────────────────────────
// White texture resolution (arc Core.atlas.white())
// ─────────────────────────────────────────────────────────────────────────────
let fallbackWhite = null;
function whiteRegion(gl) {
    const atlas = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].atlas;
    if (atlas) {
        const r = atlas.opt('white');
        if (r && r.texture) return r;
    }
    if (fallbackWhite) return fallbackWhite;
    if (!gl) throw new Error('whiteRegion: no atlas and no GL to create the white texture');
    const raw = gl.raw;
    const tex = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$texture$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Texture"].empty(raw, 1, 1);
    tex.uploadSub(0, 0, 1, 1, new Uint8Array([
        255,
        255,
        255,
        255
    ]));
    fallbackWhite = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$region$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TextureRegion"](tex, 0, 0, 1, 1);
    return fallbackWhite;
}
// ─────────────────────────────────────────────────────────────────────────────
// Draw — port of arc.graphics.g2d.Draw
// ─────────────────────────────────────────────────────────────────────────────
const drawRetColor = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"]();
const drawRetMixColor = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"]();
const tmpColor = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"]();
const wrapRegion = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$region$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TextureRegion"]();
function activeBatch() {
    const b = Draw.batch;
    if (!b) throw new Error('Draw: no batch set (call Draw.setBatch first)');
    return b;
}
/** Packs r,g,b,a floats with alpha clamped (arc callers clamp alpha). */ function packedRGBA(r, g, b, a) {
    return packColor(r, g, b, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(a, 0, 1));
}
const Draw = {
    /** The active batch (arc Core.batch). Set via Draw.setBatch(). */ batch: null,
    setBatch (batch) {
        if (Draw.batch) Draw.batch.flush();
        Draw.batch = batch;
    },
    /** arc Draw.scl — region draw scale (arc TextureRegion.scl() == scale * Draw.scl). */ scl: 1,
    /** arc Draw.xscl / yscl. */ xscl: 1,
    yscl: 1,
    privateActualZ: 0,
    /** Applies a runnable as one unit at a specific z (arc Draw.draw; no sort → runs inline). */ draw (z, run) {
        Draw.z(z);
        run();
    },
    /**
   * Applies begin/end runnables around a z value (arc Draw.drawRange):
   *  drawRange(z, begin, end)          range = 0.001
   *  drawRange(z, range, begin, end)   explicit range
   */ drawRange (z, a, b, c) {
        if (typeof a === 'number') {
            Draw.draw(z - a, b ?? (()=>{}));
            Draw.draw(z + a, c ?? (()=>{}));
        } else {
            Draw.draw(z - 0.001, a);
            Draw.draw(z + 0.001, b ?? (()=>{}));
        }
    },
    /** Layer hint (arc Draw.z): z(v) sets it, z() reads it. No-op on this batch;
   *  callers sort by it themselves. */ z: (z)=>{
        if (z !== undefined) {
            Draw.privateActualZ = z;
            activeBatch().z(z);
        }
        return Draw.privateActualZ;
    },
    getColorAlpha () {
        return activeBatch().getAlpha();
    },
    getColorPacked () {
        return activeBatch().getPackedColor();
    },
    getMixColorPacked () {
        return activeBatch().getPackedMixColor();
    },
    /** Reused instance (arc semantics). */ getColor () {
        const p = activeBatch().getPackedColor();
        drawRetColor.r = (p & 0xff) / 255;
        drawRetColor.g = (p >>> 8 & 0xff) / 255;
        drawRetColor.b = (p >>> 16 & 0xff) / 255;
        drawRetColor.a = (p >>> 24 & 0xff) / 255;
        return drawRetColor;
    },
    /** Reused instance (arc semantics). */ getMixColor () {
        const p = activeBatch().getPackedMixColor();
        drawRetMixColor.r = (p & 0xff) / 255;
        drawRetMixColor.g = (p >>> 8 & 0xff) / 255;
        drawRetMixColor.b = (p >>> 16 & 0xff) / 255;
        drawRetMixColor.a = (p >>> 24 & 0xff) / 255;
        return drawRetMixColor;
    },
    /** Shader mix color: mixcol(color, a) or mixcol(null) to clear (arc mixcol). */ mixcol (color, alpha) {
        activeBatch().setMixCol(color, alpha ?? 0);
    },
    /** Mix color from a packed rgba8888 int, alpha included (arc mixcol(float)). */ mixcolPacked (color) {
        activeBatch().setPackedMixColor(rgba8888ToPacked(color));
    },
    /** Mix color lerp between two colors (arc mixcol(a, b, prog)). */ mixcolLerp (a, b, prog) {
        activeBatch().setPackedMixColor(colorPackedOf(tmpColor.setc(a).lerp(b, prog)));
    },
    /** Tints toward `color`, keeping current alpha (arc tint). */ tint (color) {
        const b = activeBatch();
        b.setPackedColor(packedRGBA(color.r, color.g, color.b, b.getAlpha()));
    },
    /** Tint between two colors (arc tint(a, b, s)). */ tintLerp (a, b, s) {
        activeBatch().setPackedColor(colorPackedOf(tmpColor.setc(a).lerp(b, s)));
    },
    /** Multiplied color (arc colorMul). */ colorMul (color, mul) {
        Draw.color(color.r * mul, color.g * mul, color.b * mul, 1);
    },
    /**
   * Color state, arc overloads:
   *  color()               → white
   *  color(Color)          → full color (incl. alpha)
   *  color(Color, alpha)   → color with overridden alpha
   *  color(r, g, b[, a])   → floats 0..1
   *  color(int)            → 0xRRGGBBAA (arc Draw.color(int))
   *  color('#rrggbb[aa]')  → hex string convenience
   */ color (a, b, c, d) {
        const batch = activeBatch();
        if (a === undefined) {
            batch.setPackedColor(WHITE_PACKED);
            return;
        }
        if (a instanceof __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"]) {
            if (b !== undefined) batch.setPackedColor(packedRGBA(a.r, a.g, a.b, b));
            else batch.setPackedColor(colorPackedOf(a));
            return;
        }
        if (typeof a === 'string') {
            batch.setPackedColor(colorPackedOf(tmpColor.setHex(a)));
            return;
        }
        if (b !== undefined && c !== undefined) {
            batch.setPackedColor(packedRGBA(a, b, c, d === undefined ? 1 : d));
        } else {
            batch.setPackedColor(rgba8888ToPacked(a));
        }
    },
    /** Color lerp between two colors (arc color(a, b, s)). */ colorLerp (a, b, s) {
        activeBatch().setPackedColor(colorPackedOf(tmpColor.setc(a).lerp(b, s)));
    },
    /** Color lerp between two colors keeping alpha (arc Draw.color(a,b,c,progress) approximated). */ colorLerp3 (a, b, c, progress) {
        if (progress < 0.5) Draw.colorLerp(a, b, progress * 2);
        else Draw.colorLerp(b, c, (progress - 0.5) * 2);
    },
    /** Lightness color (arc colorl). */ colorl (l) {
        Draw.color(l, l, l, 1);
    },
    /** Lightness color with alpha (arc colorl). */ colorla (l, a) {
        Draw.color(l, l, l, a);
    },
    /** Sets the alpha byte of the current color (arc Draw.alpha). */ alpha (alpha) {
        activeBatch().setAlpha(alpha);
    },
    /** Resets all draw state (arc Draw.reset). */ reset () {
        Draw.color();
        Draw.mixcol(null);
        Draw.xscl = 1;
        Draw.yscl = 1;
        Lines.stroke(1);
    },
    /**
   * Draws a region, arc overloads (all CENTERED at x, y):
   *  rect(r, x, y)                     region size
   *  rect(r, x, y, rotation)           region size, rotated about its center
   *  rect(r, x, y, w, h)               explicit size
   *  rect(r, x, y, w, h, rotation)     explicit size, rotated about center
   *  rect(r, x, y, w, h, ox, oy, rot)  origin relative to the quad's first corner
   * `r` may be a region name string (atlas lookup).
   */ rect (region, x, y, w, h, rotOrOriginX, originY, rotation) {
        let r;
        if (typeof region === 'string') {
            if (!__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].atlas) return;
            r = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].atlas.find(region);
        } else {
            r = region;
        }
        const batch = activeBatch();
        if (h === undefined) {
            if (w === undefined) {
                // rect(r, x, y)
                const w0 = r.width * Draw.scl * Draw.xscl, h0 = r.height * Draw.scl * Draw.yscl;
                batch.draw(r, x - w0 / 2, y - h0 / 2, w0, h0, 0, 0, 0);
            } else {
                // rect(r, x, y, rotation)
                const w0 = r.width * Draw.scl * Draw.xscl, h0 = r.height * Draw.scl * Draw.yscl;
                Draw.rect(r, x, y, w0, h0, w);
            }
            return;
        }
        if (rotOrOriginX === undefined) {
            // rect(r, x, y, w, h)
            batch.draw(r, x - w / 2, y - h / 2, w, h, 0, 0, 0);
            return;
        }
        if (originY === undefined) {
            // rect(r, x, y, w, h, rotation) → origin = center
            Draw.rect(r, x, y, w, h, w / 2, h / 2, rotOrOriginX);
            return;
        }
        // rect(r, x, y, w, h, originX, originY, rotation)
        batch.draw(r, x - w / 2, y - h / 2, w, h, rotOrOriginX, originY, rotation ?? 0);
    },
    /** Region quad with per-vertex packed colors (arc Draw.quad; inverted-V mapping). */ quad (region, x1, y1, c1, x2, y2, c2, x3, y3, c3, x4, y4, c4) {
        activeBatch().quadTex(region.texture, x1, y1, x2, y2, x3, y3, x4, y4, region.u, region.v2, region.u, region.v, region.u2, region.v, region.u2, region.v2, c1, c2, c3, c4);
    },
    flush () {
        Draw.batch?.flush();
    },
    /** Discards any pending batched sprites (arc Draw.discard). */ discard () {
        Draw.batch?.discard();
    },
    /**
   * Sets a screen-space ortho projection. This port's convention is y-down with
   * (x, y) at the top-left (see module header). Use projMat() to install an
   * arbitrary camera matrix (e.g. y-up world cameras).
   */ proj (x, y, w, h) {
        const batch = activeBatch();
        batch.flush();
        makeOrtho(batch.projection, x, y, w, h, true);
    },
    /** Sets the projection from a 4x4 column-major matrix (arc Draw.proj(Mat)). */ projMat (mat) {
        activeBatch().setProjection(mat);
    },
    /** Current projection (do not mutate without flushing). */ projNow () {
        return activeBatch().projection;
    },
    /** Wraps a whole texture in a temp region (arc Draw.wrap) — reused instance. */ wrap (texture) {
        wrapRegion.texture = texture;
        wrapRegion.u = 0;
        wrapRegion.v = 0;
        wrapRegion.u2 = 1;
        wrapRegion.v2 = 1;
        wrapRegion.width = texture.width;
        wrapRegion.height = texture.height;
        return wrapRegion;
    }
};
// ─────────────────────────────────────────────────────────────────────────────
// Fill — port of arc.graphics.g2d.Fill
// ─────────────────────────────────────────────────────────────────────────────
let circleRegion = null;
let polyFloats = [];
const Fill = {
    /** Quad with the current color (arc Fill.quad 8-arg). */ quad (x1, y1, x2, y2, x3, y3, x4, y4) {
        const color = activeBatch().getPackedColor();
        Fill.quadC(x1, y1, color, x2, y2, color, x3, y3, color, x4, y4, color);
    },
    /** Quad with per-vertex packed colors (arc Fill.quad 12-arg). */ quadC (x1, y1, c1, x2, y2, c2, x3, y3, c3, x4, y4, c4) {
        const batch = activeBatch();
        const region = whiteRegion(batch.gl);
        batch.quadRegion(region, x1, y1, x2, y2, x3, y3, x4, y4, c1, c2, c3, c4);
    },
    /** Textured quad with the current color (arc Fill.quad region overload). */ quadRegion (region, x1, y1, x2, y2, x3, y3, x4, y4) {
        const color = activeBatch().getPackedColor();
        activeBatch().quadRegion(region, x1, y1, x2, y2, x3, y3, x4, y4, color, color, color, color);
    },
    /** Filled triangle (arc Fill.tri). */ tri (x1, y1, x2, y2, x3, y3) {
        Fill.quad(x1, y1, x2, y2, x3, y3, x3, y3);
    },
    /** Uncentered drop shadow (arc Fill.dropShadowRect). */ dropShadowRect (x, y, width, height, blur, opacity) {
        Fill.dropShadow(x + width / 2, y + height / 2, width, height, blur, opacity);
    },
    /** Centered drop shadow (arc Fill.dropShadow). */ dropShadow (x, y, width, height, blur, opacity) {
        const edge = 0; // Color.clearFloatBits equivalent (a = 0)
        const center = packColor(0, 0, 0, opacity);
        const inside = blur / 2, outside = blur;
        const x1 = x - Math.max(width / 2 - inside, 0), y1 = y - Math.max(height / 2 - inside, 0);
        const x2 = x + Math.max(width / 2 - inside, 0), y2 = y + Math.max(height / 2 - inside, 0);
        const bx1 = x1 - outside, by1 = y1 - outside, bx2 = x2 + outside, by2 = y2 + outside;
        // center
        Fill.quadC(x1, y1, center, x2, y1, center, x2, y2, center, x1, y2, center);
        // bottom
        Fill.quadC(x1, y1, center, bx1, by1, edge, bx2, by1, edge, x2, y1, center);
        // right
        Fill.quadC(x2, y1, center, bx2, by1, edge, bx2, by2, edge, x2, y2, center);
        // top
        Fill.quadC(x1, y2, center, bx1, by2, edge, bx2, by2, edge, x2, y2, center);
        // left
        Fill.quadC(x1, y1, center, bx1, by1, edge, bx1, by2, edge, x1, y2, center);
    },
    /** Radial light gradient (arc Fill.light 6-arg). */ light (x, y, sides, radius, center, edge) {
        Fill.lightRot(x, y, sides, radius, 0, center, edge);
    },
    /** Radial light gradient with rotation (arc Fill.light 7-arg). */ lightRot (x, y, sides, radius, rotation, center, edge) {
        const centerf = colorPackedOf(center), edgef = colorPackedOf(edge);
        sides = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].ceil(sides / 2) * 2;
        const space = 360 / sides;
        for(let i = 0; i < sides; i += 2){
            const px = trnsx(space * i + rotation, radius), py = trnsy(space * i + rotation, radius);
            const px2 = trnsx(space * (i + 1) + rotation, radius), py2 = trnsy(space * (i + 1) + rotation, radius);
            const px3 = trnsx(space * (i + 2) + rotation, radius), py3 = trnsy(space * (i + 2) + rotation, radius);
            Fill.quadC(x, y, centerf, x + px, y + py, edgef, x + px2, y + py2, edgef, x + px3, y + py3, edgef);
        }
    },
    /** Light ring with inner radius (arc Fill.lightInner). */ lightInner (x, y, sides, innerRadius, radius, rotation, center, edge) {
        const centerf = colorPackedOf(center), edgef = colorPackedOf(edge);
        const space = 360 / sides;
        for(let i = 0; i < sides; i++){
            const px = trnsx(space * i + rotation, radius), py = trnsy(space * i + rotation, radius);
            const px2 = trnsx(space * (i + 1) + rotation, radius), py2 = trnsy(space * (i + 1) + rotation, radius);
            Fill.quadC(x + trnsx(space * i + rotation, innerRadius), y + trnsy(space * i + rotation, innerRadius), centerf, x + px, y + py, edgef, x + px2, y + py2, edgef, x + trnsx(space * (i + 1) + rotation, innerRadius), y + trnsy(space * (i + 1) + rotation, innerRadius), centerf);
        }
    },
    polyBegin () {
        polyFloats.length = 0;
    },
    polyPoint (x, y) {
        polyFloats.push(x, y);
    },
    polyEnd () {
        Fill.polyArr(polyFloats, polyFloats.length);
    },
    /** Polygon fan from a flat [x,y,...] array (arc Fill.poly float[] overload). */ polyArr (vertices, length = vertices.length) {
        if (length < 2 * 3) return;
        for(let i = 2; i < length - 4; i += 4){
            Fill.quad(vertices[0], vertices[1], vertices[i], vertices[i + 1], vertices[i + 2], vertices[i + 3], vertices[i + 4], vertices[i + 5]);
        }
    },
    /** Regular polygon (arc Fill.poly(x, y, sides, radius[, rotation])). */ poly (x, y, sides, radius, rotation = 0) {
        if (sides === 3) {
            Fill.tri(x + trnsx(rotation, radius), y + trnsy(rotation, radius), x + trnsx(120 + rotation, radius), y + trnsy(120 + rotation, radius), x + trnsx(240 + rotation, radius), y + trnsy(240 + rotation, radius));
        } else if (sides === 4) {
            Fill.quad(x + trnsx(rotation, radius), y + trnsy(rotation, radius), x + trnsx(90 + rotation, radius), y + trnsy(90 + rotation, radius), x + trnsx(180 + rotation, radius), y + trnsy(180 + rotation, radius), x + trnsx(270 + rotation, radius), y + trnsy(270 + rotation, radius));
        } else {
            const space = 360 / sides;
            for(let i = 0; i < sides - 1; i += 2){
                const px = trnsx(space * i + rotation, radius), py = trnsy(space * i + rotation, radius);
                const px2 = trnsx(space * (i + 1) + rotation, radius), py2 = trnsy(space * (i + 1) + rotation, radius);
                const px3 = trnsx(space * (i + 2) + rotation, radius), py3 = trnsy(space * (i + 2) + rotation, radius);
                Fill.quad(x, y, x + px, y + py, x + px2, y + py2, x + px3, y + py3);
            }
            if (sides % 2 === 0) return;
            const i = sides - 1;
            const px = trnsx(space * i + rotation, radius), py = trnsy(space * i + rotation, radius);
            const px2 = trnsx(space * (i + 1) + rotation, radius), py2 = trnsy(space * (i + 1) + rotation, radius);
            Fill.tri(x, y, x + px, y + py, x + px2, y + py2);
        }
    },
    /** Pie/arc fill (arc Fill.arc). */ arc (x, y, radius, fraction, rotation = 0, sides = 50) {
        const max = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].ceil(sides * fraction);
        Fill.polyBegin();
        Fill.polyPoint(x, y);
        for(let i = 0; i <= max; i++){
            const a = i / max * fraction * 360 + rotation;
            Fill.polyPoint(x + trnsx(a, radius), y + trnsy(a, radius));
        }
        Fill.polyPoint(x, y);
        Fill.polyEnd();
    },
    /** Filled circle via the atlas 'circle' region (arc Fill.circle). */ circle (x, y, radius) {
        if (!circleRegion || !circleRegion.texture) {
            const atlas = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].atlas;
            circleRegion = atlas && atlas.opt('circle') || null;
        }
        if (circleRegion) {
            Draw.rect(circleRegion, x, y, radius * 2, radius * 2);
        } else {
            // no atlas circle region yet — approximate with a polygon fan
            Fill.poly(x, y, 25, radius);
        }
    },
    /** Centered rect: (x, y) is the CENTER (arc Fill.rect — use crect for corner-based). */ rect (x, y, w, h) {
        Draw.rect(whiteRegion(activeBatch().gl), x, y, w, h);
    },
    /** Centered rect with rotation (arc Fill.rect 5-arg). */ rectRot (x, y, w, h, rot) {
        Draw.rect(whiteRegion(activeBatch().gl), x, y, w, h, rot);
    },
    /** Corner rect: (x, y) is the first corner, extends to (x+w, y+h) (arc Fill.crect). */ crect (x, y, w, h) {
        Draw.rect(whiteRegion(activeBatch().gl), x + w / 2, y + h / 2, w, h);
    },
    /** Skewed quad (arc Fill.rects). */ rects (x, y, w, h, skew) {
        Fill.quad(x, y, x + w, y, x + w + skew, y + h, x + skew, y + h);
    },
    /** Centered square of half-size `radius` (arc Fill.square). */ square (x, y, radius) {
        Fill.rect(x, y, radius * 2, radius * 2);
    },
    /** Centered rotated square (arc Fill.square 4-arg). */ squareRot (x, y, radius, rotation) {
        Draw.rect(whiteRegion(activeBatch().gl), x, y, radius * 2, radius * 2, rotation);
    }
};
// ─────────────────────────────────────────────────────────────────────────────
// Lines — port of arc.graphics.g2d.Lines
// ─────────────────────────────────────────────────────────────────────────────
let lineStroke = 1;
let circlePrecision = 0.4;
let building = false;
let floatBuilder = [];
// polyline scratch vectors (arc statics)
const AB = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](), BC = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"]();
const A = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](), B = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](), C = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"]();
const D = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](), E = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](), vec1 = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"]();
const D0 = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](), E0 = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"]();
const q1 = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](), q2 = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](), q3 = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](), q4 = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"]();
const D2 = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](), E2 = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](), D02 = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](), E02 = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"]();
const ellV = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"]();
const MITER_LIMIT = 4;
const Lines = {
    /** arc Lines.useLegacyLine — kept for API parity, default false. */ useLegacyLine: false,
    /** Sets line thickness in pixels; optionally also sets the draw color
   *  (arc Lines.stroke(thick) / stroke(thick, color)). */ stroke (thick, color) {
        lineStroke = thick;
        if (color) Draw.color(color);
    },
    getStroke () {
        return lineStroke;
    },
    /** current line width in pixels (alias of getStroke — W1 contract). */ get lineWidth () {
        return lineStroke;
    },
    setCirclePrecision (amount) {
        circlePrecision = amount;
    },
    /** Vertex count used for line circles (arc Lines.circleVertices). */ circleVertices (rad) {
        return 11 + Math.trunc(rad * circlePrecision);
    },
    /** Line from (x,y) toward `angle` degrees with `length` (arc Lines.lineAngle). */ lineAngle (x, y, angle, length) {
        Lines.line(x, y, x + trnsx(angle, length), y + trnsy(angle, length));
    },
    /** Capped variant (arc Lines.lineAngle 5-arg). */ lineAngleCap (x, y, angle, length, cap) {
        Lines.lineCap(x, y, x + trnsx(angle, length), y + trnsy(angle, length), cap);
    },
    /** Line with an offset from the start (arc Lines.lineAngle offset overload). */ lineAngleOffset (x, y, angle, length, offset) {
        const vx = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].cosDeg(angle), vy = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].sinDeg(angle);
        Lines.line(x + vx * offset, y + vy * offset, x + vx * (length + offset), y + vy * (length + offset));
    },
    /** Centered line toward `angle` (arc Lines.lineAngleCenter). */ lineAngleCenter (x, y, angle, length) {
        Lines.line(x - trnsx(angle, length) / 2, y - trnsy(angle, length) / 2, x + trnsx(angle, length) / 2, y + trnsy(angle, length) / 2);
    },
    lineAngleCenterCap (x, y, angle, length, cap) {
        Lines.lineCap(x - trnsx(angle, length) / 2, y - trnsy(angle, length) / 2, x + trnsx(angle, length) / 2, y + trnsy(angle, length) / 2, cap);
    },
    /** Line with current color, capped (arc Lines.line 4-arg). */ line (x1, y1, x2, y2) {
        Lines.lineCap(x1, y1, x2, y2, true);
    },
    /** Line with per-end colors (arc Lines.line color overload). */ lineColors (x1, y1, c1, x2, y2, c2) {
        Lines.lineRegionColors(whiteRegion(activeBatch().gl), x1, y1, colorPackedOf(c1), x2, y2, colorPackedOf(c2), true);
    },
    /** Line with cap control (arc Lines.line 5-arg). */ lineCap (x1, y1, x2, y2, cap) {
        const color = activeBatch().getPackedColor();
        Lines.lineRegionColors(whiteRegion(activeBatch().gl), x1, y1, color, x2, y2, color, cap);
    },
    /** Line using a region's texture (arc Lines.line region overloads). */ lineRegion (region, x1, y1, x2, y2, cap = true) {
        const color = activeBatch().getPackedColor();
        Lines.lineRegionColors(region, x1, y1, color, x2, y2, color, cap);
    },
    /** The actual line implementation (arc Lines.line region+colors+cap). */ lineRegionColors (region, x1, y1, c1, x2, y2, c2, cap) {
        if (Lines.useLegacyLine) {
            const length = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].dst(x1, y1, x2, y2) + (cap ? lineStroke : 0);
            // arc Mathf.atan2(x, y) == Math.atan2(y, x)
            const angle = Math.atan2(y2 - y1, x2 - x1) * __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].degRad;
            if (cap) {
                Draw.rect(region, x1 - lineStroke / 2 + length / 2, y1, length, lineStroke, lineStroke / 2, lineStroke / 2, angle);
            } else {
                Draw.rect(region, x1 + length / 2, y1, length, lineStroke, 0, lineStroke / 2, angle);
            }
        } else {
            const hstroke = lineStroke / 2;
            const len = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].len(x2 - x1, y2 - y1);
            const diffx = (x2 - x1) / len * hstroke, diffy = (y2 - y1) / len * hstroke;
            if (cap) {
                activeBatch().quadRegion(region, x1 - diffx - diffy, y1 - diffy + diffx, c1, x1 - diffx + diffy, y1 - diffy - diffx, c1, x2 + diffx + diffy, y2 + diffy - diffx, c2, x2 + diffx - diffy, y2 + diffy + diffx, c2);
            } else {
                activeBatch().quadRegion(region, x1 - diffy, y1 + diffx, x1 + diffy, y1 - diffx, x2 + diffy, y2 - diffx, x2 - diffy, y2 + diffx);
            }
        }
    },
    linePoint (x, y) {
        if (!building) throw new Error('Lines.linePoint: not building');
        floatBuilder.push(x, y);
    },
    beginLine () {
        if (building) throw new Error('Lines.beginLine: already building');
        floatBuilder.length = 0;
        building = true;
    },
    endLine () {
        Lines.endLineWrap(false);
    },
    endLineWrap (wrap) {
        Lines.endLineFlat(wrap, false);
    },
    endLineFlat (wrap, flatEnd) {
        if (!building) throw new Error('Lines.endLine: not building');
        Lines.polyline(floatBuilder, floatBuilder.length, wrap, flatEnd);
        building = false;
    },
    /** Polyline with miter joins (arc Lines.polyline — shapedrawer port). */ polyline (points, length = points.length, wrap = false, flatEnd = false) {
        if (length < 4) return;
        const halfWidth = 0.5 * lineStroke;
        for(let i = 2; i < length - 2; i += 2){
            A.set(points[i - 2], points[i - 1]);
            B.set(points[i], points[i + 1]);
            C.set(points[i + 2], points[i + 3]);
            preparePointyJoin(A, B, C, D, E, D2, E2, halfWidth, flatEnd);
            // D2/E2 are reused as the start of the NEXT quad (may differ if beveled)
            const x3 = D2.x, y3 = D2.y;
            const x4 = E2.x, y4 = E2.y;
            q3.setv(D);
            q4.setv(E);
            if (i === 2) {
                if (!wrap) {
                    prepareFlatEndpointXY(points[2], points[3], points[0], points[1], D, E, halfWidth);
                    q1.setv(E);
                    q2.setv(D);
                } else {
                    vec1.set(points[length - 2], points[length - 1]);
                    preparePointyJoin(vec1, A, B, D0, E0, D02, E02, halfWidth, flatEnd);
                    q1.setv(E02);
                    q2.setv(D02);
                }
            }
            pushLineQuad();
            q1.set(x4, y4);
            q2.set(x3, y3);
        }
        if (!wrap) {
            // draw last link on path
            prepareFlatEndpoint(B, C, D, E, halfWidth);
            q3.setv(E);
            q4.setv(D);
            pushLineQuad();
        } else {
            // draw last link on path
            A.set(points[0], points[1]);
            preparePointyJoin(B, C, A, D, E, D2, E2, halfWidth, flatEnd);
            q3.setv(D);
            q4.setv(E);
            pushLineQuad();
            // draw connection back to first vertex
            q1.setv(D2);
            q2.setv(E2);
            q3.setv(E0);
            q4.setv(D0);
            pushLineQuad();
        }
    },
    /** Dashed line (arc Lines.dashLine). */ dashLine (x1, y1, x2, y2, divisions) {
        const dx = x2 - x1, dy = y2 - y1;
        for(let i = 0; i < divisions; i += 2){
            Lines.line(x1 + i / divisions * dx, y1 + i / divisions * dy, x1 + (i + 1) / divisions * dx, y1 + (i + 1) / divisions * dy);
        }
    },
    /** Stroked circle (arc Lines.circle). */ circle (x, y, rad) {
        Lines.poly(x, y, Lines.circleVertices(rad), rad);
    },
    /** Stroked ellipse (arc Lines.ellipse — faithful, including its double-draw). */ ellipse (x, y, rad, width, height, rot) {
        Lines.ellipseSides(Lines.circleVertices(rad), x, y, width * rad, height * rad, rot);
        Lines.beginLine();
        const sides = Lines.circleVertices(rad);
        const space = 360 / sides;
        for(let i = 0; i < sides; i++){
            const a = space * i;
            ellV.set(rad * width * __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].cosDeg(a), rad * height * __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].sinDeg(a)).rotate(rot);
            Lines.linePoint(x + ellV.x, y + ellV.y);
        }
        Lines.endLineWrap(true);
    },
    /** Stroked ellipse with explicit side count (arc Lines.ellipse int overload). */ ellipseSides (sides, x, y, width, height, rot) {
        Lines.beginLine();
        const space = 360 / sides;
        for(let i = 0; i < sides; i++){
            const a = space * i;
            ellV.set(width * __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].cosDeg(a), height * __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].sinDeg(a)).rotate(rot);
            Lines.linePoint(x + ellV.x, y + ellV.y);
        }
        Lines.endLineWrap(true);
    },
    /** Dashed circle (arc Lines.dashCircle). */ dashCircle (x, y, radius) {
        const scaleFactor = 0.6;
        let sides = 10 + Math.trunc(radius * scaleFactor);
        if (sides % 2 === 1) sides++;
        for(let i = 0; i < sides; i += 2){
            const x1 = trnsx(360 / sides * i + 90, radius), y1 = trnsy(360 / sides * i + 90, radius);
            const x2 = trnsx(360 / sides * (i + 1) + 90, radius), y2 = trnsy(360 / sides * (i + 1) + 90, radius);
            Lines.line(x1 + x, y1 + y, x2 + x, y2 + y);
        }
    },
    /** Radiating spikes (arc Lines.spikes). */ spikes (x, y, radius, length, spikes, rot = 0) {
        const step = 360 / spikes;
        for(let i = 0; i < spikes; i++){
            const x1 = trnsx(i * step + rot, radius), y1 = trnsy(i * step + rot, radius);
            const x2 = trnsx(i * step + rot, radius + length), y2 = trnsy(i * step + rot, radius + length);
            Lines.line(x + x1, y + y1, x + x2, y + y2);
        }
    },
    /** Stroked quad outline (arc Lines.quad). */ quad (x1, y1, x2, y2, x3, y3, x4, y4) {
        floatBuilder.length = 0;
        floatBuilder.push(x1, y1, x2, y2, x3, y3, x4, y4);
        Lines.polyline(floatBuilder, floatBuilder.length, true);
    },
    /** Stroked polygon outline (arc Lines.poly; 5-arg = start angle only). */ poly (x, y, sides, radius, angle = 0, endAngle) {
        const end = endAngle === undefined ? angle + 360 : endAngle;
        const space = (end - angle) / sides;
        const hstep = lineStroke / 2 / __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].cosDeg(space / 2);
        const r1 = radius - hstep, r2 = radius + hstep;
        for(let i = 0; i < sides; i++){
            const a = space * i + angle;
            const cos = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].cosDeg(a), sin = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].sinDeg(a);
            const cos2 = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].cosDeg(a + space), sin2 = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].sinDeg(a + space);
            Fill.quad(x + r1 * cos, y + r1 * sin, x + r1 * cos2, y + r1 * sin2, x + r2 * cos2, y + r2 * sin2, x + r2 * cos, y + r2 * sin);
        }
    },
    /** Stroked arc (arc Lines.arc). */ arc (x, y, radius, fraction, rotation = 0, sides = 50) {
        const max = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].ceil(sides * fraction);
        const floats = [];
        for(let i = 0; i <= max; i++){
            floats.push(x + trnsx(i / max * fraction * 360 + rotation, radius), y + trnsy(i / max * fraction * 360 + rotation, radius));
        }
        Lines.polyline(floats, floats.length, false);
    },
    /** Cubic bezier curve (arc Lines.curve). */ curve (x1, y1, cx1, cy1, cx2, cy2, x2, y2, segments) {
        const subdivStep = 1 / segments;
        const subdivStep2 = subdivStep * subdivStep;
        const subdivStep3 = subdivStep2 * subdivStep;
        const pre1 = 3 * subdivStep;
        const pre2 = 3 * subdivStep2;
        const pre4 = 6 * subdivStep2;
        const pre5 = 6 * subdivStep3;
        const tmp1x = x1 - cx1 * 2 + cx2;
        const tmp1y = y1 - cy1 * 2 + cy2;
        const tmp2x = (cx1 - cx2) * 3 - x1 + x2;
        const tmp2y = (cy1 - cy2) * 3 - y1 + y2;
        let fx = x1, fy = y1;
        let dfx = (cx1 - x1) * pre1 + tmp1x * pre2 + tmp2x * subdivStep3;
        let dfy = (cy1 - y1) * pre1 + tmp1y * pre2 + tmp2y * subdivStep3;
        let ddfx = tmp1x * pre4 + tmp2x * pre5;
        let ddfy = tmp1y * pre4 + tmp2y * pre5;
        const dddfx = tmp2x * pre5;
        const dddfy = tmp2y * pre5;
        Lines.beginLine();
        let seg = segments;
        while(seg-- > 0){
            Lines.linePoint(fx, fy);
            fx += dfx;
            fy += dfy;
            dfx += ddfx;
            dfy += ddfy;
            ddfx += dddfx;
            ddfy += dddfy;
        }
        Lines.linePoint(x2, y2);
        Lines.endLine();
    },
    /** Centered square outline (arc Lines.square). */ square (x, y, rad) {
        Lines.rect(x - rad, y - rad, rad * 2, rad * 2);
    },
    /** Centered rotated square outline (arc Lines.square 4-arg). */ squareRot (x, y, rad, rot) {
        Lines.poly(x, y, 4, rad, rot - 45);
    },
    /** Rect outline with optional outward expansion (arc Lines.rect). */ rect (x, y, width, height, xspace = 0, yspace = xspace) {
        const rx = x - xspace;
        const ry = y - yspace;
        const w = width + xspace * 2;
        const h = height + yspace * 2;
        Fill.crect(rx, ry, w, lineStroke);
        Fill.crect(rx, ry + h, w, -lineStroke);
        Fill.crect(rx + w, ry, -lineStroke, h);
        Fill.crect(rx, ry, lineStroke, h);
    },
    /** Corner-rect outline: (x, y) is the top-left corner, no spacing (W1 contract). */ crect (x, y, width, height) {
        Lines.rect(x, y, width, height);
    },
    /** Rect outline expanded outward by `space` on all sides (W1 contract). */ borderRect (x, y, width, height, space) {
        Lines.rect(x, y, width, height, space);
    },
    /** Catmull-Rom spline through a flat [x,y,...] control list (W1 contract). */ spline (points, segmentsPerPair = 10) {
        const n = points.length / 2;
        if (n < 2) return;
        Lines.beginLine();
        const at = (i)=>{
            const c = Math.max(0, Math.min(n - 1, i));
            return [
                points[c * 2],
                points[c * 2 + 1]
            ];
        };
        for(let i = 0; i < n - 1; i++){
            const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
            for(let s = 0; s < segmentsPerPair; s++){
                const t = s / segmentsPerPair, t2 = t * t, t3 = t2 * t;
                const x = 0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
                const y = 0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
                Lines.linePoint(x, y);
            }
        }
        Lines.linePoint(points[(n - 1) * 2], points[(n - 1) * 2 + 1]);
        Lines.endLine();
    }
};
function pushLineQuad() {
    Fill.quad(q1.x, q1.y, q2.x, q2.y, q3.x, q3.y, q4.x, q4.y);
}
function pushBevelFill(p1, p2, apex) {
    Fill.quad(p1.x, p1.y, apex.x, apex.y, apex.x, apex.y, p2.x, p2.y);
}
function prepareFlatEndpointXY(pathPointX, pathPointY, endPointX, endPointY, D, E, halfLineWidth) {
    // v = end - path, setLength(halfWidth); D = (v.y, -v.x)+end; E = (-v.y, v.x)+end
    let vx = endPointX - pathPointX, vy = endPointY - pathPointY;
    const len = Math.sqrt(vx * vx + vy * vy);
    if (len > 0) {
        vx = vx / len * halfLineWidth;
        vy = vy / len * halfLineWidth;
    }
    D.set(vy, -vx).add(endPointX, endPointY);
    E.set(-vy, vx).add(endPointX, endPointY);
}
function prepareFlatEndpoint(pathPoint, endPoint, D, E, halfLineWidth) {
    prepareFlatEndpointXY(pathPoint.x, pathPoint.y, endPoint.x, endPoint.y, D, E, halfLineWidth);
}
function angleRadBetween(v, reference) {
    return Math.atan2(reference.x * v.y - reference.y * v.x, v.x * reference.x + v.y * reference.y);
}
function prepareStraightJoin(B, D, E, halfLineWidth) {
    setLength(AB, halfLineWidth);
    D.set(-AB.y, AB.x).add(B.x, B.y);
    E.set(AB.y, -AB.x).add(B.x, B.y);
}
function preparePointyJoin(A, B, C, D, E, D2, E2, halfLineWidth, flatEnd) {
    AB.setv(B).subv(A);
    BC.setv(C).subv(B);
    const angle = angleRadBetween(AB, BC);
    if (__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].equal(angle, 0) || __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].equal(angle, PI2)) {
        prepareStraightJoin(B, D, E, halfLineWidth);
        D2.setv(D);
        E2.setv(E);
        return;
    }
    const bendsLeft = angle < 0;
    const sin = Math.sin(angle);
    if (!flatEnd && 1 / Math.abs(sin) <= MITER_LIMIT) {
        const len = halfLineWidth / sin;
        setLength(AB, len);
        setLength(BC, len);
        const insidePoint = bendsLeft ? D : E;
        const outsidePoint = bendsLeft ? E : D;
        insidePoint.setv(B).subv(AB).addv(BC);
        outsidePoint.setv(B).addv(AB).subv(BC);
        D2.setv(D);
        E2.setv(E);
    } else {
        setLength(AB, halfLineWidth);
        D.set(-AB.y, AB.x).add(B.x, B.y);
        E.set(AB.y, -AB.x).add(B.x, B.y);
        setLength(BC, halfLineWidth);
        D2.set(-BC.y, BC.x).add(B.x, B.y);
        E2.set(BC.y, -BC.x).add(B.x, B.y);
        const outsideAB = bendsLeft ? E : D;
        const outsideBC = bendsLeft ? E2 : D2;
        pushBevelFill(outsideAB, outsideBC, B);
    }
}
class ScissorStack {
    static scissors = [];
    static windowSpace = [];
    /** Current clip bounds (in the space of the top rect; all 0 when none). */ static clipX = 0;
    static clipY = 0;
    static clipWidth = 0;
    static clipHeight = 0;
    static get width() {
        return ScissorStack.clipWidth;
    }
    static get height() {
        return ScissorStack.clipHeight;
    }
    static viewportRect = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Rect"]();
    static tmpv = {
        x: 0,
        y: 0
    };
    /**
   * Pushes a scissor rectangle in current draw/projection space (see class
   * docs), merging with the current top of stack (arc ScissorStack.push).
   * Flushes pending drawing first.
   * @returns true if pushed; false if the clipped area was zero (nothing pushed).
   */ static push(x, y, w, h) {
        return ScissorStack.pushImpl(x, y, w, h, false);
    }
    /** arc-faithful push in raw GL window coordinates (bottom-left, y up). */ static pushWindow(x, y, w, h) {
        return ScissorStack.pushImpl(x, y, w, h, true);
    }
    static pushImpl(x, y, w, h, window) {
        // fix(): round + normalize negative extents
        x = Math.round(x);
        y = Math.round(y);
        w = Math.round(w);
        h = Math.round(h);
        if (w < 0) {
            w = -w;
            x -= w;
        }
        if (h < 0) {
            h = -h;
            y -= h;
        }
        const stack = ScissorStack.scissors;
        const gl = Draw.batch?.gl;
        if (stack.length === 0) {
            if (w < 1 || h < 1) return false;
            Draw.flush();
            if (gl) gl.enable(gl.raw.SCISSOR_TEST);
        } else {
            const parent = stack[stack.length - 1];
            const minX = Math.max(parent.x, x);
            const maxX = Math.min(parent.x + parent.width, x + w);
            if (maxX - minX < 1) return false;
            const minY = Math.max(parent.y, y);
            const maxY = Math.min(parent.y + parent.height, y + h);
            if (maxY - minY < 1) return false;
            Draw.flush();
            x = minX;
            y = minY;
            w = maxX - minX;
            h = Math.max(1, maxY - minY);
        }
        const rect = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Rect"](x, y, w, h);
        stack.push(rect);
        ScissorStack.windowSpace.push(window);
        ScissorStack.clipX = x;
        ScissorStack.clipY = y;
        ScissorStack.clipWidth = w;
        ScissorStack.clipHeight = h;
        if (gl) ScissorStack.applyScissor(rect, window);
        return true;
    }
    /** Pops the current scissor and restores the previous one (arc ScissorStack.pop). */ static pop() {
        const stack = ScissorStack.scissors;
        if (stack.length === 0) return null;
        Draw.flush();
        const old = stack.pop();
        const window = ScissorStack.windowSpace.pop() ?? false;
        const gl = Draw.batch?.gl;
        if (stack.length === 0) {
            if (gl) gl.disable(gl.raw.SCISSOR_TEST);
            ScissorStack.clipX = 0;
            ScissorStack.clipY = 0;
            ScissorStack.clipWidth = 0;
            ScissorStack.clipHeight = 0;
        } else {
            const scissor = stack[stack.length - 1];
            if (gl) ScissorStack.applyScissor(scissor, ScissorStack.windowSpace[stack.length - 1] ?? window);
            ScissorStack.clipX = scissor.x;
            ScissorStack.clipY = scissor.y;
            ScissorStack.clipWidth = scissor.width;
            ScissorStack.clipHeight = scissor.height;
        }
        return old;
    }
    static peek() {
        const stack = ScissorStack.scissors;
        return stack.length === 0 ? null : stack[stack.length - 1];
    }
    /** Clears the whole stack and disables the scissor test. */ static reset() {
        const stack = ScissorStack.scissors;
        if (stack.length > 0) {
            Draw.flush();
            stack.length = 0;
            ScissorStack.windowSpace.length = 0;
            const gl = Draw.batch?.gl;
            if (gl) gl.disable(gl.raw.SCISSOR_TEST);
        }
        ScissorStack.clipX = 0;
        ScissorStack.clipY = 0;
        ScissorStack.clipWidth = 0;
        ScissorStack.clipHeight = 0;
    }
    /**
   * Applies a stack rect to the GL scissor. For window-space rects this is a
   * passthrough; for projection-space rects the two corners are transformed by
   * the batch's current projection matrix and mapped into the GL viewport
   * (exactly the transform the GPU applies to vertices, so a y-down UI
   * projection produces a correctly flipped scissor).
   */ static applyScissor(rect, window) {
        const batch = Draw.batch;
        const gl = batch?.gl;
        if (!gl) return;
        const raw = gl.raw;
        if (window || !batch) {
            gl.scissor(rect.x | 0, rect.y | 0, rect.width | 0, rect.height | 0);
            return;
        }
        const proj = batch.projection;
        const x2 = rect.x + rect.width, y2 = rect.y + rect.height;
        const ndcX1 = proj[0] * rect.x + proj[4] * rect.y + proj[12];
        const ndcY1 = proj[1] * rect.x + proj[5] * rect.y + proj[13];
        const ndcX2 = proj[0] * x2 + proj[4] * y2 + proj[12];
        const ndcY2 = proj[1] * x2 + proj[5] * y2 + proj[13];
        const vp = raw.getParameter(raw.VIEWPORT);
        const vx = vp[0], vy = vp[1], vw = vp[2], vh = vp[3];
        if (!vw || !vh) return;
        const wx1 = vx + (ndcX1 + 1) / 2 * vw;
        const wx2 = vx + (ndcX2 + 1) / 2 * vw;
        const wy1 = vy + (ndcY1 + 1) / 2 * vh;
        const wy2 = vy + (ndcY2 + 1) / 2 * vh;
        const sx = Math.min(wx1, wx2), sy = Math.min(wy1, wy2);
        const sw = Math.abs(wx2 - wx1), sh = Math.abs(wy2 - wy1);
        gl.scissor(Math.round(sx), Math.round(sy), Math.max(0, Math.round(sw)), Math.max(0, Math.round(sh)));
    }
    /**
   * Calculates a scissor rectangle in GL window coordinates from a camera and a
   * world-space rect (arc ScissorStack.calculateScissors). `camera` only needs
   * a project({x,y}) mapping world → GL window coords (bottom-left origin).
   * Push the result with {@link #pushWindow}.
   */ static calculateScissors(camera, area, out = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Rect"]()) {
        const viewportW = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].graphics?.width ?? 0;
        const viewportH = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].graphics?.height ?? 0;
        return ScissorStack.calculateScissorsViewport(camera, 0, 0, viewportW, viewportH, area, out);
    }
    static calculateScissorsViewport(camera, viewportX, viewportY, viewportWidth, viewportHeight, area, out = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Rect"]()) {
        void viewportHeight;
        const tmp = ScissorStack.tmpv;
        tmp.x = area.x;
        tmp.y = area.y;
        camera.project(tmp);
        // arc camera.project(v, vx, vy, vw, vh) offsets by the viewport origin
        tmp.x += viewportX;
        tmp.y += viewportY;
        out.x = tmp.x;
        out.y = tmp.y;
        tmp.x = area.x + area.width;
        tmp.y = area.y + area.height;
        camera.project(tmp);
        tmp.x += viewportX;
        tmp.y += viewportY;
        out.width = tmp.x - out.x;
        out.height = tmp.y - out.y;
        return out;
    }
    /** Current viewport: the scissor rect if active, else the screen size. */ static getViewport(out = ScissorStack.viewportRect) {
        const stack = ScissorStack.scissors;
        if (stack.length === 0) {
            out.set(0, 0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].graphics?.width ?? 0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].graphics?.height ?? 0);
        } else {
            const scissor = stack[stack.length - 1];
            out.set(scissor.x, scissor.y, scissor.width, scissor.height);
        }
        return out;
    }
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/graphics/shaders.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

/**
 * Shader — port of arc.graphics.gl.Shader (compile/link/uniform plumbing) for
 * WebGL2, plus:
 *
 * - preprocessShader / preprocessShaderEx: the arc Shader.preprocess GLSL 100 ->
 *   GLSL ES 300 conversion (attribute/varying/gl_FragColor/texture2D/textureCube,
 *   GL_ES precision header, optional defines). This lets the original Mindustry
 *   shader sources under /assets/shaders/ be used verbatim.
 *
 * - SpriteShader: the sprite batch default shader — port of arc
 *   SpriteBatch.createShader() + Mindustry default.frag mixing, adapted to our
 *   batch vertex layout:
 *     a_position  vec2            (x, y)
 *     a_texCoord0 vec2            (u, v)
 *     a_color     vec4, 4xUNSIGNED_BYTE normalized (packed RGBA)
 *   The per-vertex mix color attribute (arc a_mix_color / v_mix_color) is replaced
 *   by a uniform `u_color` vec4, because our batch stores only one packed color per
 *   vertex; Draw.mixcol() is per-batch state (see SpriteShader.mixColor). The
 *   fragment math is byte-identical to the original default.frag:
 *     color = v_color * mix(c, vec4(mix.rgb, c.a), mix.a)
 */ __turbopack_context__.s([
    "Shader",
    ()=>Shader,
    "SpriteShader",
    ()=>SpriteShader,
    "preprocessShader",
    ()=>preprocessShader,
    "preprocessShaderEx",
    ()=>preprocessShaderEx
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/color.ts [app-client] (ecmascript)");
;
/** detects the stage of an arc-style (GLSL 100) source by its contents */ function isFragmentSource(src) {
    if (/\bgl_FragColor\b|\bgl_FragData\b/.test(src)) return true;
    if (/\battribute\b/.test(src)) return false;
    return /\bsampler(2D|Cube|3D|2DArray)\b/.test(src);
}
function preprocessShader(src, defines) {
    return preprocessShaderEx(src, isFragmentSource(src), defines);
}
function preprocessShaderEx(src, fragment, defines) {
    if (src.includes('#ifdef GL_ES')) {
        throw new Error('Shader contains GL_ES specific code; this should be handled by the preprocessor.');
    }
    if (/#\s*version/.test(src)) {
        throw new Error('Shader contains explicit version requirement; this should be handled by the preprocessor.');
    }
    const highp = src.includes('#define HIGHP') && !src.includes('//#define HIGHP');
    if (fragment && /\battribute\b/.test(src)) {
        throw new Error('Fragment shader contains `attribute`; that is a vertex-stage qualifier.');
    }
    const converted = src.replace(/\battribute\b/g, fragment ? 'attribute' : 'in').replace(/\bvarying\b/g, fragment ? 'in' : 'out').replace(/\btexture2D\b(?=\s*\()/g, 'texture').replace(/\btextureCube\b(?=\s*\()/g, 'texture').replace(/\bgl_FragColor\b/g, 'fragColor');
    const lines = [
        '#version 300 es'
    ];
    if (defines) {
        for (const key of Object.keys(defines)){
            const value = defines[key];
            lines.push(value === undefined || value === '' ? `#define ${key}` : `#define ${key} ${value}`);
        }
    }
    if (fragment) {
        lines.push('#ifdef GL_ES', `precision ${highp ? 'highp' : 'mediump'} float;`, 'precision mediump int;', '#else', '#define lowp', '#define mediump', '#define highp', '#endif', 'out vec4 fragColor;');
    } else {
        lines.push('#ifndef GL_ES', '#define lowp', '#define mediump', '#define highp', '#endif');
    }
    lines.push(converted);
    return lines.join('\n');
}
class Shader {
    /** default name for position attributes (arc Shader.positionAttribute) */ static positionAttribute = 'a_position';
    /** default name for normal attributes */ static normalAttribute = 'a_normal';
    /** default name for color attributes */ static colorAttribute = 'a_color';
    /** default name for mix color attributes */ static mixColorAttribute = 'a_mix_color';
    /** default name for texcoords attributes, append texture unit number */ static texcoordAttribute = 'a_texCoord';
    program = null;
    gl;
    attributeLocations = new Map();
    disposed = false;
    constructor(gl, vertexSrc, fragmentSrc){
        this.gl = gl;
        // arc preprocesses every source; sources that already declare a version are
        // used verbatim (e.g. hand-written GLSL ES 300).
        const vs = /#\s*version/.test(vertexSrc) ? vertexSrc : preprocessShaderEx(vertexSrc, false);
        const fs = /#\s*version/.test(fragmentSrc) ? fragmentSrc : preprocessShaderEx(fragmentSrc, true);
        this.program = gl.createProgram(vs, fs);
    }
    /** Binds this shader program (arc Shader.bind). */ bind() {
        if (this.program) this.gl.raw.useProgram(this.program);
    }
    isDisposed() {
        return this.disposed;
    }
    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        if (this.program) {
            this.gl.deleteProgram(this.program);
            this.program = null;
        }
    }
    /** Cached uniform location lookup (null if absent — arc caches "not found" too). */ getUniformLocation(name) {
        if (!this.program) return null;
        return this.gl.getUniformLocationCached(this.program, name);
    }
    /** @return whether an active uniform with this name exists (arc fetchUniforms + hasUniform). */ hasUniform(name) {
        return this.getUniformLocation(name) !== null;
    }
    /** Cached attribute location lookup (-1 if absent). */ getAttributeLocation(name) {
        let loc = this.attributeLocations.get(name);
        if (loc === undefined) {
            loc = this.program ? this.gl.raw.getAttribLocation(this.program, name) : -1;
            this.attributeLocations.set(name, loc);
        }
        return loc;
    }
    /** @return whether an active attribute with this name exists. */ hasAttribute(name) {
        return this.getAttributeLocation(name) !== -1;
    }
    setUniformi(name, ...values) {
        const gl = this.gl.raw;
        const loc = this.getUniformLocation(name);
        if (!loc) return;
        switch(values.length){
            case 1:
                gl.uniform1i(loc, values[0]);
                break;
            case 2:
                gl.uniform2i(loc, values[0], values[1]);
                break;
            case 3:
                gl.uniform3i(loc, values[0], values[1], values[2]);
                break;
            default:
                gl.uniform4i(loc, values[0], values[1], values[2], values[3]);
                break;
        }
    }
    setUniformf(name, ...args) {
        const gl = this.gl.raw;
        const loc = this.getUniformLocation(name);
        if (!loc) return;
        const first = args[0];
        if (typeof first === 'number') {
            switch(args.length){
                case 1:
                    gl.uniform1f(loc, first);
                    break;
                case 2:
                    gl.uniform2f(loc, first, args[1]);
                    break;
                case 3:
                    gl.uniform3f(loc, first, args[1], args[2]);
                    break;
                default:
                    gl.uniform4f(loc, first, args[1], args[2], args[3]);
                    break;
            }
            return;
        }
        const v = first;
        if (typeof v.r === 'number') {
            gl.uniform4f(loc, v.r, v.g, v.b, v.a);
        } else if (typeof v.z === 'number') {
            gl.uniform3f(loc, v.x, v.y, v.z);
        } else {
            gl.uniform2f(loc, v.x, v.y);
        }
    }
    /** sets a vec4 array uniform (e.g. Mindustry ShockwaveShader u_shockwaves) */ setUniform4fv(name, values) {
        const loc = this.getUniformLocation(name);
        if (!loc) return;
        this.gl.raw.uniform4fv(loc, Array.from(values));
    }
    /** uploads a mat4 uniform (column-major Float32Array, no transpose — OpenGL layout) */ setUniformMatrix4(name, matrix, transpose = false) {
        const loc = this.getUniformLocation(name);
        if (!loc) return;
        this.gl.raw.uniformMatrix4fv(loc, transpose, matrix);
    }
    /** uploads a mat3 uniform (column-major) */ setUniformMatrix3(name, matrix, transpose = false) {
        const loc = this.getUniformLocation(name);
        if (!loc) return;
        this.gl.raw.uniformMatrix3fv(loc, transpose, matrix);
    }
}
class SpriteShader extends Shader {
    /** arc GLSL-100 style source; converted to GLSL ES 300 by the Shader base class */ static vertexShaderSource = 'attribute vec2 a_position;\n' + 'attribute vec4 a_color;\n' + 'attribute vec2 a_texCoord0;\n' + 'uniform mat4 u_projTrans;\n' + 'varying vec4 v_color;\n' + 'varying vec2 v_texCoords;\n' + '\n' + 'void main(){\n' + '    v_color = a_color;\n' + '    v_color.a = v_color.a * (255.0/254.0);\n' + '    v_texCoords = a_texCoord0;\n' + '    gl_Position = u_projTrans * vec4(a_position, 0.0, 1.0);\n' + '}\n';
    static fragmentShaderSource = 'varying lowp vec4 v_color;\n' + 'varying vec2 v_texCoords;\n' + 'uniform lowp sampler2D u_texture;\n' + 'uniform lowp vec4 u_color;\n' + '\n' + 'void main(){\n' + '    vec4 c = texture2D(u_texture, v_texCoords);\n' + '    gl_FragColor = v_color * mix(c, vec4(u_color.rgb, c.a), u_color.a);\n' + '}\n';
    /** current mix color (arc Draw.mixcol); defaults to clear = no mixing */ mixColor = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"](0, 0, 0, 0);
    projectionMatrix = null;
    constructor(gl){
        super(gl, SpriteShader.vertexShaderSource, SpriteShader.fragmentShaderSource);
    }
    /** sets the combined projection*view matrix uploaded on the next apply() */ setProjectionMatrix(matrix) {
        this.projectionMatrix = matrix;
    }
    setMixColor(r, g, b, a) {
        if (typeof r === 'number') {
            this.mixColor.set(r, g ?? 0, b ?? 0, a ?? 0);
        } else {
            this.mixColor.setc(r);
        }
    }
    apply() {
        if (this.projectionMatrix) {
            this.setUniformMatrix4('u_projTrans', this.projectionMatrix);
        }
        this.setUniformi('u_texture', 0);
        this.setUniformf('u_color', this.mixColor.r, this.mixColor.g, this.mixColor.b, this.mixColor.a);
    }
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/audio/audio.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Music",
    ()=>Music,
    "Musics",
    ()=>Musics,
    "Sound",
    ()=>Sound,
    "Sounds",
    ()=>Sounds,
    "audio",
    ()=>audio,
    "calcFalloff",
    ()=>calcFalloff,
    "calcPan",
    ()=>calcPan,
    "getMusic",
    ()=>getMusic,
    "getSound",
    ()=>getSound,
    "initAudioManifest",
    ()=>initAudioManifest,
    "preloadCoreSounds",
    ()=>preloadCoreSounds
]);
/**
 * arc audio port — WebAudio replaces SoLoud.
 * Sources: arc/arc-core/src/arc/audio/{Audio.java, Sound.java, Music.java, AudioBus.java}
 * and (voice caps / min-interval behavior) mindustry/core/src/mindustry/audio/SoundControl.java.
 *
 * Graph:
 *   voice: AudioBufferSourceNode -> GainNode(per-voice volume) -> [StereoPannerNode] -> soundBus
 *   music: AudioBufferSourceNode -> GainNode(per-track volume/fades) -> musicBus
 *   soundBus / musicBus -> masterGain -> destination
 *
 * Mindustry-side control (SoundControl: ambient loops, music shuffle, uiBus) is a later wave;
 * this module provides the arc-level primitives only.
 */ var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$struct$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/util/struct.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/util/math.ts [app-client] (ecmascript)");
;
;
/**
 * Max concurrent voices of the SAME sound before the oldest is stopped.
 * Task spec picks 8; the original arc SoLoud default is 6 (Audio.defaultSoundMaxConcurrent)
 * and desktop Mindustry raises it — 8 is a reasonable middle ground for the web port.
 */ const MAX_CONCURRENT_VOICES = 8;
/** arc Sound.minInterval default (ms): replays within this window intensify the last voice instead of spawning a new one. */ const MIN_PLAY_INTERVAL_MS = 16;
/** Volume smoothing time constant for bus gain changes (settings sliders). */ const BUS_SMOOTHING = 0.05;
/** Smooth ramp time for Music.setVolume. */ const MUSIC_SET_VOLUME_RAMP = 0.4;
// ---------------------------------------------------------------- singleton state
let unlocked = false;
let soundVol = 1;
let musicVol = 1;
let mutedFlag = false;
let loggedUnlockDrop = false;
let loggedNoAudioCtx = false;
function nowMs() {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
function logDropOnce() {
    if (!loggedUnlockDrop) {
        loggedUnlockDrop = true;
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$struct$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Log"].info('Audio', 'Audio locked — playback calls dropped until first user gesture');
    }
}
const audio = {
    ctx: null,
    /** Master gain — kept at 1 (settings 'sfxvol'/'musvol' are applied on the buses / per-voice). */ masterGain: null,
    /** sfx bus (settings 'sfxvol' -> audio.soundVolume). */ soundBus: null,
    /** music bus (settings 'musvol' -> audio.musicVolume). */ musicBus: null,
    /** Global mute (ramps masterGain to 0). */ muted: false,
    get soundVolume () {
        return soundVol;
    },
    set soundVolume (v){
        soundVol = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(isFinite(v) ? v : 0, 0, 1);
        const bus = audio.soundBus;
        if (bus !== null && audio.ctx !== null) bus.gain.setTargetAtTime(soundVol, audio.ctx.currentTime, BUS_SMOOTHING);
    },
    get musicVolume () {
        return musicVol;
    },
    set musicVolume (v){
        musicVol = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(isFinite(v) ? v : 0, 0, 1);
        const bus = audio.musicBus;
        if (bus !== null && audio.ctx !== null) bus.gain.setTargetAtTime(musicVol, audio.ctx.currentTime, BUS_SMOOTHING);
    },
    /** Called on first user gesture (also safe to call manually); creates + resumes the context. Idempotent. */ unlock () {
        if (unlocked) {
            if (audio.ctx !== null && audio.ctx.state === 'suspended') void audio.ctx.resume().catch(()=>{});
            return;
        }
        if (typeof AudioContext === 'undefined') {
            if (!loggedNoAudioCtx) {
                loggedNoAudioCtx = true;
                __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$struct$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Log"].warn('Audio', 'AudioContext unavailable — audio disabled');
            }
            return;
        }
        try {
            const ctx = new AudioContext();
            const master = ctx.createGain();
            master.gain.value = ("TURBOPACK compile-time falsy", 0) ? "TURBOPACK unreachable" : 1;
            const sBus = ctx.createGain();
            sBus.gain.value = soundVol;
            const mBus = ctx.createGain();
            mBus.gain.value = musicVol;
            sBus.connect(master);
            mBus.connect(master);
            master.connect(ctx.destination);
            audio.ctx = ctx;
            audio.masterGain = master;
            audio.soundBus = sBus;
            audio.musicBus = mBus;
            unlocked = true;
            void ctx.resume().catch(()=>{});
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$struct$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Log"].info('Audio', `Initialized WebAudio @ ${ctx.sampleRate}Hz (state: ${ctx.state})`);
        } catch (err) {
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$struct$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Log"].err('Audio', `Failed to initialize audio, disabling sound: ${String(err)}`);
        }
    },
    isUnlocked () {
        return unlocked;
    },
    /** Alias so this object can be mounted directly as Core.audio (AudioApi shape). */ get master () {
        return {
            get soundVolume () {
                return audio.soundVolume;
            },
            set soundVolume (v){
                audio.soundVolume = v;
            },
            get musicVolume () {
                return audio.musicVolume;
            },
            set musicVolume (v){
                audio.musicVolume = v;
            }
        };
    }
};
// compile-time guarantee that the platform layer can do Core.audio = audio
const _audioApiShapeCheck = audio;
void _audioApiShapeCheck;
// Autoplay unlock: first pointerdown/keydown creates+resumes the context (listeners removed after first).
if ("TURBOPACK compile-time truthy", 1) {
    const onGesture = ()=>{
        window.removeEventListener('pointerdown', onGesture, true);
        window.removeEventListener('keydown', onGesture, true);
        audio.unlock();
    };
    window.addEventListener('pointerdown', onGesture, true);
    window.addEventListener('keydown', onGesture, true);
}
// Tab visibility: hidden -> suspend context, visible -> resume (only when unlocked).
if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', ()=>{
        if (audio.ctx === null || !unlocked) return;
        if (document.hidden) {
            void audio.ctx.suspend().catch(()=>{});
        } else if (audio.ctx.state === 'suspended') {
            void audio.ctx.resume().catch(()=>{});
        }
    });
}
// ---------------------------------------------------------------- decode
/**
 * Reused OfflineAudioContext for decoding before the (gesture-gated) AudioContext exists.
 * Buffers decoded at 44.1kHz play fine on a 48kHz context (WebAudio resamples on playback).
 */ let offlineDecodeCtx = null;
function getOfflineDecodeContext() {
    if (offlineDecodeCtx !== null) return offlineDecodeCtx;
    if (typeof OfflineAudioContext === 'undefined') return null;
    try {
        offlineDecodeCtx = new OfflineAudioContext(1, 1, 44100);
    } catch  {
        return null;
    }
    return offlineDecodeCtx;
}
function decodeAudio(bytes) {
    const ctx = audio.ctx !== null ? audio.ctx : getOfflineDecodeContext();
    if (ctx === null) return Promise.reject(new Error('no AudioContext/OfflineAudioContext available for decoding'));
    return ctx.decodeAudioData(bytes);
}
let nextVoiceId = 1;
class Sound {
    url;
    /** arc Sound.bus — output bus override (defaults to audio.soundBus). Set by SoundControl for the ui bus. */ bus = null;
    buffer = null;
    loadPromise = null;
    failed = false;
    minInterval = MIN_PLAY_INTERVAL_MS;
    voices = [];
    lastVoice = 0;
    lastVolume = 0;
    lastTimePlayed = -Infinity;
    /** url of an .ogg under /assets/ (e.g. '/assets/sounds/block/click.ogg'). */ constructor(url){
        this.url = url;
    }
    /** Lazy fetch + decodeAudioData. Never rejects: failures are logged once and the sound is marked failed. */ load() {
        if (this.buffer !== null || this.failed) return Promise.resolve();
        if (this.loadPromise === null) this.loadPromise = this.doLoad();
        return this.loadPromise;
    }
    async doLoad() {
        if (this.url === '') {
            this.failed = true;
            return;
        } // placeholder sound
        try {
            const res = await fetch(this.url);
            if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
            this.buffer = await decodeAudio(await res.arrayBuffer());
        } catch (err) {
            this.failed = true;
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$struct$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Log"].err('Audio', `Failed to decode sound ${this.url}: ${err instanceof Error ? err.message : String(err)}`);
        }
    }
    isLoaded() {
        return this.buffer !== null;
    }
    /** @return length in seconds (0 when not loaded). */ getLength() {
        return this.buffer !== null ? this.buffer.duration : 0;
    }
    /** Sets the minimum interval between distinct voices, in ms (arc setMinInterval). */ setMinInterval(intervalMs) {
        this.minInterval = intervalMs;
    }
    /** arc Sound.setBus — routes future voices to a different bus (e.g. the ui bus). */ setBus(bus) {
        this.bus = bus;
    }
    /**
   * Plays the sound, concurrently with any other instances.
   * @param volume volume, typically [0,1] (NaN/Inf are treated as 0, like arc)
   * @param pan stereo pan, -1 (full left) .. 1 (full right)
   * @param pitch playback rate multiplier (arc clamps to 0.0001..10; Mindustry uses 0.1..4)
   * @param checkFrame when true (default, like Mindustry's overloads), replays within
   *                   {@link MIN_PLAY_INTERVAL_MS} intensify the last voice instead of
   *                   spawning a new one
   * @return voice handle, or 0 when dropped (not loaded / audio locked / failed)
   */ play(volume = 1, pan = 0, pitch = 1, checkFrame = true) {
        return this.playInternal(volume, pan, pitch, false, checkFrame);
    }
    /** Plays the sound, looping (same parameter semantics as {@link play}). */ loop(volume = 1, pan = 0, pitch = 1, checkFrame = true) {
        return this.playInternal(volume, pan, pitch, true, checkFrame);
    }
    playInternal(volume, pan, pitch, loop, checkFrame) {
        const ctx = audio.ctx;
        if (!unlocked || ctx === null) {
            logDropOnce();
            return 0;
        }
        if (this.buffer === null) {
            // arc lazy-load semantics: kick off the load, replay once ready (non-looping), this call is dropped.
            if (!this.failed && this.loadPromise === null && this.url !== '') {
                const fvolume = volume, fpan = pan, fpitch = pitch;
                void this.load().then(()=>{
                    if (this.buffer !== null && !loop) this.playInternal(fvolume, fpan, fpitch, loop, false);
                });
            }
            return 0;
        }
        const bus = this.bus !== null ? this.bus : audio.soundBus;
        if (bus === null) return 0;
        if (!isFinite(volume)) volume = 0;
        if (!isFinite(pan)) pan = 0;
        if (!isFinite(pitch)) pitch = 1;
        // arc checkFrame: replay within minInterval -> intensify the last voice instead of a new one
        if (checkFrame && nowMs() - this.lastTimePlayed <= this.minInterval) {
            if (volume > this.lastVolume) {
                const last = this.findVoice(this.lastVoice);
                if (last !== null) {
                    this.lastVolume = Math.max(this.lastVolume, Math.min(this.lastVolume + volume, volume * 1.25));
                    last.gain.gain.setTargetAtTime(this.lastVolume, ctx.currentTime, 0.03);
                    if (last.panner !== null) last.panner.pan.setTargetAtTime(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(pan, -1, 1), ctx.currentTime, 0.03);
                }
            }
            return 0;
        }
        this.lastTimePlayed = nowMs();
        this.lastVolume = volume;
        // Voice cap for the same sound: stop the oldest beyond MAX_CONCURRENT_VOICES.
        while(this.voices.length >= MAX_CONCURRENT_VOICES){
            const oldest = this.voices.shift();
            if (oldest !== undefined) this.killVoice(oldest);
        }
        const source = ctx.createBufferSource();
        source.buffer = this.buffer;
        source.loop = loop;
        source.playbackRate.value = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(pitch, 0.0001, 10);
        const gain = ctx.createGain();
        gain.gain.value = Math.max(0, volume);
        let panner = null;
        if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
            panner = ctx.createStereoPanner();
            panner.pan.value = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(pan, -1, 1);
            source.connect(gain);
            gain.connect(panner);
            panner.connect(bus);
        } else {
            source.connect(gain);
            gain.connect(bus);
        }
        const voice = {
            id: nextVoiceId++,
            source,
            gain,
            panner
        };
        source.onended = ()=>{
            this.removeVoice(voice.id);
        };
        this.voices.push(voice);
        try {
            source.start(0);
        } catch (err) {
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$struct$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Log"].debug('Audio', `Failed to start voice: ${String(err)}`);
            this.removeVoice(voice.id);
            this.killVoice(voice);
            return 0;
        }
        this.lastVoice = voice.id;
        return voice.id;
    }
    /** Stops all voices of this sound (arc AudioSource.stop). */ stop() {
        const vs = this.voices;
        this.voices = [];
        for (const v1 of vs)this.killVoice(v1);
        this.lastVoice = 0;
    }
    /** Stops a single voice by handle (no-op for unknown handles). */ stopVoice(id) {
        const idx = this.voices.findIndex((v1)=>v1.id === id);
        if (idx < 0) return;
        const [v1] = this.voices.splice(idx, 1);
        this.killVoice(v1);
    }
    /** Number of currently active voices (arc Core.audio.countPlaying(sound) equivalent). */ voiceCount() {
        return this.voices.length;
    }
    findVoice(id) {
        for (const v1 of this.voices)if (v1.id === id) return v1;
        return null;
    }
    removeVoice(id) {
        const idx = this.voices.findIndex((v1)=>v1.id === id);
        if (idx >= 0) this.voices.splice(idx, 1);
    }
    killVoice(v1) {
        v1.source.onended = null;
        try {
            v1.source.stop();
        } catch  {}
        try {
            v1.source.disconnect();
        } catch  {}
        try {
            v1.gain.disconnect();
        } catch  {}
        if (v1.panner !== null) {
            try {
                v1.panner.disconnect();
            } catch  {}
        }
    }
}
class Music {
    url;
    buffer = null;
    loadPromise = null;
    failed = false;
    source = null;
    trackGain = null;
    state = 'idle';
    offset = 0;
    startedAt = 0;
    volume = 1;
    fadeTimer = null;
    fadeResolve = null;
    constructor(url){
        this.url = url;
    }
    /** Lazy fetch + decodeAudioData. Never rejects: failures are logged once and the music is marked failed. */ load() {
        if (this.buffer !== null || this.failed) return Promise.resolve();
        if (this.loadPromise === null) this.loadPromise = this.doLoad();
        return this.loadPromise;
    }
    async doLoad() {
        if (this.url === '') {
            this.failed = true;
            return;
        } // placeholder music
        try {
            const res = await fetch(this.url);
            if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
            this.buffer = await decodeAudio(await res.arrayBuffer());
        } catch (err) {
            this.failed = true;
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$struct$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Log"].err('Audio', `Failed to decode music ${this.url}: ${err instanceof Error ? err.message : String(err)}`);
        }
    }
    isLoaded() {
        return this.buffer !== null;
    }
    /** @return length in seconds (0 when not loaded). */ getLength() {
        return this.buffer !== null ? this.buffer.duration : 0;
    }
    /** Starts playback from 0 (disposing any previous source). No-op when locked or not loaded. */ play() {
        const ctx = audio.ctx;
        if (!unlocked || ctx === null) {
            logDropOnce();
            return;
        }
        if (this.buffer === null) return; // arc Music: not loaded -> silent no-op (load() is the caller's job)
        this.disposeSource();
        this.offset = 0;
        this.cancelFade();
        const gain = this.ensureGain(ctx);
        const t = ctx.currentTime;
        gain.gain.cancelScheduledValues(t);
        gain.gain.setValueAtTime(this.volume, t);
        this.startSource(ctx, 0);
    }
    pause() {
        const ctx = audio.ctx;
        if (this.state !== 'playing' || ctx === null || this.source === null) return;
        this.offset += ctx.currentTime - this.startedAt;
        this.disposeSource();
        this.state = 'paused';
    }
    resume() {
        const ctx = audio.ctx;
        if (this.state !== 'paused' || ctx === null || this.buffer === null) return;
        this.startSource(ctx, this.offset);
    }
    /** Stops playback and disposes the source node; play() will restart from 0. */ stop() {
        this.cancelFade();
        this.disposeSource();
        this.offset = 0;
        this.state = 'idle';
    }
    isPlaying() {
        return this.state === 'playing' && this.source !== null;
    }
    /** Sets the per-track volume with a 0.4s smooth ramp. */ setVolume(v1) {
        if (!isFinite(v1)) v1 = 0;
        this.volume = v1;
        const g = this.trackGain;
        const ctx = audio.ctx;
        if (g === null || ctx === null) return;
        this.cancelFade();
        const t = ctx.currentTime;
        g.gain.cancelScheduledValues(t);
        g.gain.setValueAtTime(g.gain.value, t);
        g.gain.linearRampToValueAtTime(v1, t + MUSIC_SET_VOLUME_RAMP);
    }
    /** Ramps 0 -> per-track volume over durationSec (effective: 0 -> musicVolume*master). Resolves when done. */ fadeIn(durationSec = 1.3) {
        return this.fadeTo(this.volume, durationSec, true);
    }
    /** Ramps current -> 0 over durationSec (does not stop the source; call stop() afterwards like SoundControl does). */ fadeOut(durationSec = 1) {
        return this.fadeTo(0, durationSec, false);
    }
    fadeTo(target, durationSec, fromZero) {
        return new Promise((resolve)=>{
            const ctx = audio.ctx;
            const g = this.trackGain;
            if (ctx === null || g === null) {
                resolve();
                return;
            } // not started/unlocked: nothing audible
            this.cancelFade();
            const dur = Math.max(0.01, durationSec);
            const t = ctx.currentTime;
            g.gain.cancelScheduledValues(t);
            g.gain.setValueAtTime(fromZero ? 0 : g.gain.value, t);
            g.gain.linearRampToValueAtTime(target, t + dur);
            this.fadeResolve = resolve;
            this.fadeTimer = setTimeout(()=>{
                this.fadeTimer = null;
                this.fadeResolve = null;
                resolve();
            }, dur * 1000);
        });
    }
    /** Supersede any running fade: clear its timer and resolve its promise immediately. */ cancelFade() {
        if (this.fadeTimer !== null) {
            clearTimeout(this.fadeTimer);
            this.fadeTimer = null;
        }
        if (this.fadeResolve !== null) {
            const r = this.fadeResolve;
            this.fadeResolve = null;
            r();
        }
    }
    ensureGain(ctx) {
        if (this.trackGain === null) {
            const g = ctx.createGain();
            g.gain.value = this.volume;
            if (audio.musicBus !== null) g.connect(audio.musicBus);
            this.trackGain = g;
        }
        return this.trackGain;
    }
    startSource(ctx, offset) {
        if (this.buffer === null) return;
        const gain = this.ensureGain(ctx);
        const source = ctx.createBufferSource();
        source.buffer = this.buffer;
        source.loop = true; // Mindustry music always loops
        source.connect(gain);
        let off = Math.max(0, offset);
        if (this.buffer.duration > 0) off = off % this.buffer.duration; // wrap looped pause positions
        source.start(0, off);
        this.source = source;
        this.startedAt = ctx.currentTime;
        this.state = 'playing';
    }
    disposeSource() {
        if (this.source === null) return;
        this.source.onended = null;
        try {
            this.source.stop();
        } catch  {}
        try {
            this.source.disconnect();
        } catch  {}
        this.source = null;
    }
}
function calcPan(x, camX, camWidth) {
    return __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp((x - camX) / (camWidth / 2), -0.9, 0.9);
}
function calcFalloff(x, y, camX, camY, falloff = 16000, falloffOffset = 0) {
    const dx = x - camX, dy = y - camY;
    const dst2 = Math.max(dx * dx + dy * dy - falloffOffset * falloffOffset, 0);
    return __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(1 / (dst2 / falloff), 0, 1);
}
let manifest = null;
let manifestPromise = null;
let loggedManifestFail = false;
function initAudioManifest() {
    if (manifest !== null) return Promise.resolve(manifest);
    if (manifestPromise === null) {
        manifestPromise = fetch('/assets/manifest.json').then((res)=>{
            if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
            return res.json();
        }).then((data)=>{
            if (typeof data !== 'object' || data === null) throw new Error('bad manifest');
            const m = data;
            if (typeof m.sounds !== 'object' || m.sounds === null || typeof m.music !== 'object' || m.music === null) {
                throw new Error('bad manifest: missing sounds/music sections');
            }
            manifest = {
                sounds: m.sounds,
                music: m.music
            };
            return manifest;
        }).catch((err)=>{
            manifestPromise = null; // allow a later retry
            if (!loggedManifestFail) {
                loggedManifestFail = true;
                __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$struct$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Log"].err('Audio', `Failed to load sound manifest: ${err instanceof Error ? err.message : String(err)}`);
            }
            throw err;
        });
    }
    return manifestPromise;
}
const Sounds = {};
const Musics = {};
function makeFromManifest(name, section, registry, ctor) {
    if (manifest === null) return null;
    const path = manifest[section][name];
    if (path === undefined) return null;
    const instance = new ctor(`/assets/${path}`);
    registry[name] = instance;
    return instance;
}
function getSound(name) {
    const cached = Sounds[name];
    if (cached !== undefined) return cached;
    if (manifest === null) {
        void initAudioManifest().then(()=>{
            if (Sounds[name] === undefined) {
                const real = makeFromManifest(name, 'sounds', Sounds, Sound);
                if (real !== null) void real.load();
            }
        }).catch(()=>{});
        return new Sound(''); // silent placeholder for this call
    }
    const sound = makeFromManifest(name, 'sounds', Sounds, Sound);
    if (sound === null) {
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$struct$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Log"].warn('Audio', `Unknown sound: ${name}`);
        const dummy = new Sound('');
        Sounds[name] = dummy;
        return dummy;
    }
    return sound;
}
function getMusic(name) {
    const cached = Musics[name];
    if (cached !== undefined) return cached;
    if (manifest === null) {
        void initAudioManifest().then(()=>{
            if (Musics[name] === undefined) {
                const real = makeFromManifest(name, 'music', Musics, Music);
                if (real !== null) void real.load();
            }
        }).catch(()=>{});
        return new Music(''); // silent placeholder for this call
    }
    const music = makeFromManifest(name, 'music', Musics, Music);
    if (music === null) {
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$struct$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Log"].warn('Audio', `Unknown music: ${name}`);
        const dummy = new Music('');
        Musics[name] = dummy;
        return dummy;
    }
    return music;
}
/**
 * Light preload of the core UI sounds used before/during early boot UI.
 * Manifest names 'tap'/'message' from the original spec don't exist in this manifest;
 * the actual small UI set is: click, uiButton, uiBack, uiNotify, uiUnlock.
 */ const CORE_SOUND_NAMES = [
    'click',
    'uiButton',
    'uiBack',
    'uiNotify',
    'uiUnlock'
];
async function preloadCoreSounds() {
    try {
        await initAudioManifest();
    } catch  {
        return; // already logged; sounds stay lazy
    }
    for (const name of CORE_SOUND_NAMES){
        const s = getSound(name);
        if (s.url !== '') await s.load();
    }
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/util/inflate.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "adler32",
    ()=>adler32,
    "deflateStoredSync",
    ()=>deflateStoredSync,
    "inflateRaw",
    ()=>inflateRaw,
    "inflateSync",
    ()=>inflateSync
]);
/**
 * Synchronous zlib inflate + stored-deflate (pure TS, no deps).
 * Used by save/map reading (LogicBlock code configs are zlib-compressed in
 * the original format) where the async CompressionStream API cannot run.
 * - inflateSync: full RFC1950 (zlib) + RFC1951 (DEFLATE) decoder
 * - deflateStoredSync: emits valid zlib streams with STORED blocks (correct
 *   format, readable by any inflater; larger than compressed output)
 */ class BitReader {
    data;
    base;
    bitPos;
    constructor(data, base){
        this.data = data;
        this.base = base;
        this.bitPos = 0;
    }
    bit() {
        const byte = this.data[this.base + (this.bitPos >>> 3)];
        const v = byte >>> (this.bitPos & 7) & 1;
        this.bitPos++;
        return v;
    }
    bits(count) {
        let v = 0;
        for(let i = 0; i < count; i++)v |= this.bit() << i;
        return v;
    }
    alignByte() {
        this.bitPos = this.bitPos + 7 & ~7;
    }
    get position() {
        return this.base + (this.bitPos >>> 3);
    }
    get bytesRemaining() {
        return this.data.length - this.position;
    }
}
function buildHuffman(lengths, maxSymbols) {
    const counts = new Uint16Array(16);
    for(let i = 0; i < lengths.length; i++)counts[lengths[i]]++;
    counts[0] = 0;
    const offs = new Uint16Array(16);
    for(let i = 1; i < 16; i++)offs[i] = offs[i - 1] + counts[i - 1];
    const symbols = new Uint16Array(maxSymbols);
    for(let i = 0; i < lengths.length; i++){
        if (lengths[i] !== 0) symbols[offs[lengths[i]]++] = i;
    }
    return {
        counts,
        symbols
    };
}
function decodeSymbol(r, table) {
    let code = 0, first = 0, index = 0;
    for(let len = 1; len < 16; len++){
        code |= r.bit();
        const count = table.counts[len];
        if (code - count < first) return table.symbols[index + (code - first)];
        index += count;
        first += count;
        first <<= 1;
        code <<= 1;
    }
    throw new Error('inflate: invalid huffman code');
}
const LEN_BASE = [
    3,
    4,
    5,
    6,
    7,
    8,
    9,
    10,
    11,
    13,
    15,
    17,
    19,
    23,
    27,
    31,
    35,
    43,
    51,
    59,
    67,
    83,
    99,
    115,
    131,
    163,
    195,
    227,
    258
];
const LEN_EXTRA = [
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    1,
    1,
    1,
    1,
    2,
    2,
    2,
    2,
    3,
    3,
    3,
    3,
    4,
    4,
    4,
    4,
    5,
    5,
    5,
    5,
    0
];
const DIST_BASE = [
    1,
    2,
    3,
    4,
    5,
    7,
    9,
    13,
    17,
    25,
    33,
    49,
    65,
    97,
    129,
    193,
    257,
    385,
    513,
    769,
    1025,
    1537,
    2049,
    3073,
    4097,
    6145,
    8193,
    12289,
    16385,
    24577
];
const DIST_EXTRA = [
    0,
    0,
    0,
    0,
    1,
    1,
    2,
    2,
    3,
    3,
    4,
    4,
    5,
    5,
    6,
    6,
    7,
    7,
    8,
    8,
    9,
    9,
    10,
    10,
    11,
    11,
    12,
    12,
    13,
    13
];
const CLEN_ORDER = [
    16,
    17,
    18,
    0,
    8,
    7,
    9,
    6,
    10,
    5,
    11,
    4,
    12,
    3,
    13,
    2,
    14,
    1,
    15
];
function inflateRaw(data, base, expected) {
    const r = new BitReader(data, base);
    const out = expected !== undefined ? [] : [];
    const chunks = [];
    let outLen = 0;
    const emit = (byte)=>{
        out.push(byte);
        if (out.length >= 65536) {
            chunks.push(new Uint8Array(out));
            outLen += out.length;
            out.length = 0;
        }
    };
    for(;;){
        const final = r.bit();
        const type = r.bits(2);
        if (type === 0) {
            // stored block
            r.alignByte();
            const pos = r.position;
            const len = data[pos] | data[pos + 1] << 8;
            const nlen = data[pos + 2] | data[pos + 3] << 8;
            if ((len ^ 0xffff) !== nlen) throw new Error('inflate: stored block length mismatch');
            for(let i = 0; i < len; i++)emit(data[pos + 4 + i]);
            r.bitPos = (pos + 4 + len - base) * 8;
        } else if (type === 1 || type === 2) {
            let lit, dist;
            if (type === 1) {
                // fixed tables
                const lengths = new Uint8Array(288);
                for(let i = 0; i < 144; i++)lengths[i] = 8;
                for(let i = 144; i < 256; i++)lengths[i] = 9;
                for(let i = 256; i < 280; i++)lengths[i] = 7;
                for(let i = 280; i < 288; i++)lengths[i] = 8;
                lit = buildHuffman(lengths, 288);
                dist = buildHuffman(new Uint8Array(30).fill(5), 30);
            } else {
                const hlit = r.bits(5) + 257;
                const hdist = r.bits(5) + 1;
                const hclen = r.bits(4) + 4;
                const clens = new Uint8Array(19);
                for(let i = 0; i < hclen; i++)clens[CLEN_ORDER[i]] = r.bits(3);
                const clTable = buildHuffman(clens, 19);
                const lengths = new Uint8Array(hlit + hdist);
                let i = 0;
                while(i < hlit + hdist){
                    const sym = decodeSymbol(r, clTable);
                    if (sym < 16) {
                        lengths[i++] = sym;
                    } else if (sym === 16) {
                        const prev = lengths[i - 1];
                        const rep = 3 + r.bits(2);
                        for(let j = 0; j < rep; j++)lengths[i++] = prev;
                    } else if (sym === 17) {
                        const rep = 3 + r.bits(3);
                        i += rep;
                    } else {
                        const rep = 11 + r.bits(7);
                        i += rep;
                    }
                }
                lit = buildHuffman(lengths.subarray(0, hlit), hlit);
                dist = buildHuffman(lengths.subarray(hlit), hdist);
            }
            // decode block
            for(;;){
                const sym = decodeSymbol(r, lit);
                if (sym === 256) break;
                if (sym < 256) {
                    emit(sym);
                } else {
                    const li = sym - 257;
                    const length = LEN_BASE[li] + r.bits(LEN_EXTRA[li]);
                    const dsym = decodeSymbol(r, dist);
                    const distance = DIST_BASE[dsym] + r.bits(DIST_EXTRA[dsym]);
                    const start = outLen + out.length - distance;
                    const allLen = outLen + out.length;
                    for(let i = 0; i < length; i++){
                        // LZ77 can reference bytes within the same output (overlapping)
                        const srcPos = allLen - distance + i;
                        // resolve byte (may be in an earlier chunk)
                        let byte;
                        if (srcPos >= outLen) {
                            byte = out[srcPos - outLen];
                        } else {
                            let acc = 0;
                            byte = 0;
                            for (const ch of chunks){
                                if (srcPos < acc + ch.length) {
                                    byte = ch[srcPos - acc];
                                    break;
                                }
                                acc += ch.length;
                            }
                        }
                        emit(byte);
                    }
                    void start;
                }
            }
        } else {
            throw new Error('inflate: invalid block type');
        }
        if (final) break;
    }
    chunks.push(new Uint8Array(out));
    outLen += out.length;
    const result = new Uint8Array(outLen);
    let off = 0;
    for (const ch of chunks){
        result.set(ch, off);
        off += ch.length;
    }
    return [
        result,
        r.position - base
    ];
}
function inflateSync(data) {
    if (data.length < 6) throw new Error('inflateSync: stream too short');
    const cmf = data[0], flg = data[1];
    if ((cmf & 0x0f) !== 8) throw new Error('inflateSync: not deflate');
    if ((cmf << 8 | flg) % 31 !== 0) throw new Error('inflateSync: bad zlib header');
    const hasDict = (flg & 0x20) !== 0;
    let start = 2;
    if (hasDict) start += 4;
    const [out] = inflateRaw(data, start);
    // verify adler32 (big-endian, last 4 bytes of the stream)
    const adlerPos = data.length - 4;
    const expect = (data[adlerPos] << 24 | data[adlerPos + 1] << 16 | data[adlerPos + 2] << 8 | data[adlerPos + 3]) >>> 0;
    const adler = adler32(out);
    if (adler !== expect) throw new Error(`inflateSync: adler32 mismatch (${adler} != ${expect})`);
    return out;
}
function adler32(data) {
    let a = 1, b = 0;
    for(let i = 0; i < data.length; i++){
        a = (a + data[i]) % 65521;
        b = (b + a) % 65521;
    }
    return (b << 16 | a) >>> 0;
}
function deflateStoredSync(data) {
    const maxBlock = 65535;
    const blocks = Math.max(1, Math.ceil(data.length / maxBlock) || 1);
    const out = new Uint8Array(2 + data.length + blocks * 5 + 4);
    let p = 0;
    out[p++] = 0x78; // CMF: deflate, 32K window
    out[p++] = 0x01; // FLG: check bits, no dict, fastest
    let off = 0;
    for(let i = 0; i < blocks; i++){
        const len = Math.min(maxBlock, data.length - off);
        const final = off + len >= data.length;
        out[p++] = final ? 1 : 0;
        out[p++] = len & 0xff;
        out[p++] = len >> 8 & 0xff;
        out[p++] = ~len & 0xff;
        out[p++] = ~len >> 8 & 0xff;
        out.set(data.subarray(off, off + len), p);
        p += len;
        off += len;
        if (len === 0) break;
    }
    const adler = adler32(data);
    out[p++] = adler >>> 24 & 0xff;
    out[p++] = adler >>> 16 & 0xff;
    out[p++] = adler >>> 8 & 0xff;
    out[p++] = adler & 0xff;
    return out.subarray(0, p);
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/util/properties.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "parseProperties",
    ()=>parseProperties
]);
/**
 * Java .properties parser — faithful port of arc.util.io.PropertiesUtils.load
 * (itself the libgdx port of java.util.Properties line-oriented syntax).
 *
 * Supports: '#'/'!' comments, '=' ':' or whitespace separators, backslash escapes
 * (\n \t \r \f \b \\ \uXXXX), and line continuations with a trailing backslash.
 */ const NONE = 0, SLASH = 1, UNICODE = 2, CONTINUE = 3, KEY_DONE = 4, IGNORE = 5;
/** Character.digit(c, 16) — returns -1 when not a hex digit. */ function hexDigit(c) {
    if (c >= 48 && c <= 57) return c - 48; // '0'..'9'
    if (c >= 97 && c <= 102) return c - 97 + 10; // 'a'..'f'
    if (c >= 65 && c <= 70) return c - 65 + 10; // 'A'..'F'
    return -1;
}
/** Character.isWhitespace — ASCII whitespace plus Unicode space separators (excluding non-breaking spaces). */ function isWhitespace(c) {
    if (c === 0x20 || c >= 0x09 && c <= 0x0d || c >= 0x1c && c <= 0x1f) return true;
    if (c === 0xa0 || c === 0x2007 || c === 0x202f) return false; // non-breaking spaces are NOT whitespace in Java
    return c === 0x1680 || c >= 0x2000 && c <= 0x200a || c === 0x2028 || c === 0x2029 || c === 0x205f || c === 0x3000;
}
function parseProperties(text) {
    const properties = new Map();
    let mode = NONE, unicode = 0, count = 0;
    let nextChar = 0;
    const buf = [];
    let offset = 0, keyLength = -1;
    let firstChar = true;
    const len = text.length;
    let pos = 0;
    // local read() — mirrors br.read() on a BufferedReader
    const read = ()=>pos < len ? text.charCodeAt(pos++) : -1;
    while(true){
        const intVal = read();
        if (intVal === -1) break;
        nextChar = intVal;
        if (mode === UNICODE) {
            const digit = hexDigit(nextChar);
            if (digit >= 0) {
                unicode = (unicode << 4) + digit;
                if (++count < 4) {
                    continue;
                }
            } else if (count <= 4) {
                throw new Error('Invalid Unicode sequence: illegal character');
            }
            mode = NONE;
            buf[offset++] = String.fromCharCode(unicode);
            if (nextChar !== 10 /* \n */ ) {
                continue;
            }
        }
        if (mode === SLASH) {
            mode = NONE;
            switch(nextChar){
                case 13:
                    mode = CONTINUE; // look for a following \n
                    continue;
                case 10:
                    mode = IGNORE; // ignore whitespace on the next line
                    continue;
                case 98:
                    nextChar = 8;
                    break; // \b
                case 102:
                    nextChar = 12;
                    break; // \f
                case 110:
                    nextChar = 10;
                    break; // \n
                case 114:
                    nextChar = 13;
                    break; // \r
                case 116:
                    nextChar = 9;
                    break; // \t
                case 117:
                    mode = UNICODE;
                    unicode = count = 0;
                    continue;
            }
        } else {
            if (nextChar === 35 /* # */  || nextChar === 33 /* ! */ ) {
                if (firstChar) {
                    // consume the whole comment line
                    while(true){
                        const intVal2 = read();
                        if (intVal2 === -1) break;
                        if (intVal2 === 13 || intVal2 === 10) break;
                    }
                    continue;
                }
            } else if (nextChar === 10 /* \n */  || nextChar === 13 /* \r */ ) {
                if (nextChar === 10 && mode === CONTINUE) {
                    // part of a \r\n sequence after a continuation backslash
                    mode = IGNORE;
                    continue;
                }
                mode = NONE;
                firstChar = true;
                if (offset > 0 || offset === 0 && keyLength === 0) {
                    if (keyLength === -1) keyLength = offset;
                    const temp = buf.slice(0, offset).join('');
                    properties.set(temp.substring(0, keyLength), temp.substring(keyLength));
                }
                keyLength = -1;
                offset = 0;
                continue;
            } else if (nextChar === 92 /* \\ */ ) {
                if (mode === KEY_DONE) {
                    keyLength = offset;
                }
                mode = SLASH;
                continue;
            } else if (nextChar === 58 /* : */  || nextChar === 61 /* = */ ) {
                if (keyLength === -1) {
                    mode = NONE;
                    keyLength = offset;
                    continue;
                }
            }
            if (isWhitespace(nextChar)) {
                if (mode === CONTINUE) {
                    mode = IGNORE;
                }
                // if key length == 0 or value length == 0
                if (offset === 0 || offset === keyLength || mode === IGNORE) {
                    continue;
                }
                if (keyLength === -1) {
                    mode = KEY_DONE;
                    continue;
                }
            }
            if (mode === IGNORE || mode === CONTINUE) {
                mode = NONE;
            }
        }
        firstChar = false;
        if (mode === KEY_DONE) {
            keyLength = offset;
            mode = NONE;
        }
        buf[offset++] = String.fromCharCode(nextChar);
    }
    if (mode === UNICODE && count <= 4) {
        throw new Error('Invalid Unicode sequence: expected format \\uxxxx');
    }
    if (keyLength === -1 && offset > 0) {
        keyLength = offset;
    }
    if (keyLength >= 0) {
        const temp = buf.slice(0, offset).join('');
        const key = temp.substring(0, keyLength);
        let value = temp.substring(keyLength);
        if (mode === SLASH) {
            value += '\u0000';
        }
        properties.set(key, value);
    }
    return properties;
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/graphics/pixmap.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

/**
 * Pixmap — port of the arc.graphics.Pixmap subset used by this engine
 * (minimap, map previews, screenshots, pixel ops).
 *
 * Storage: `pixels` is a Uint32Array with one 0xRRGGBBAA packed color per pixel,
 * row-major, index y * width + x — the same integer layout arc uses for its
 * RGBA8888 pixmap colors (arc Pixmap.get/set docs: "the color in RGBA8888 format",
 * and Color.rgba() packs (r << 24) | (g << 16) | (b << 8) | a).
 *
 * PixmapPacker — shelf packer with 1px padding and multiple pages, replacing the
 * (much larger) arc.graphics.g2d.PixmapPacker for glyph-cache use. Pages rasterize
 * lazily into OffscreenCanvases (`pageImages`) so `pack()` itself is pure data and
 * works headless (e.g. in tests); `pageDirty[i]` marks pages needing texture re-upload.
 */ /** 2D drawing context union (both share drawImage/getImageData used here) */ __turbopack_context__.s([
    "Pixmap",
    ()=>Pixmap,
    "PixmapPacker",
    ()=>PixmapPacker
]);
let oobWarned = false;
function warnOutOfBounds(x, y) {
    if (oobWarned) return;
    oobWarned = true;
    console.warn(`[pixmap] out-of-bounds pixel access ignored (x=${x}, y=${y}); further accesses are silent`);
}
class Pixmap {
    width;
    height;
    pixels;
    constructor(width, height, clearColorRGBA = 0){
        if (width <= 0 || height <= 0) throw new Error(`Pixmap: invalid size ${width}x${height}`);
        this.width = width;
        this.height = height;
        this.pixels = new Uint32Array(width * height);
        if (clearColorRGBA !== 0) this.fill(clearColorRGBA);
    }
    /** Decodes an image through a canvas 2D context into a Pixmap. */ static fromImage(img) {
        const w = img.width;
        const h = img.height;
        if (!w || !h) throw new Error(`Pixmap.fromImage: invalid image size ${w}x${h}`);
        let ctx;
        if (typeof OffscreenCanvas !== 'undefined') {
            ctx = new OffscreenCanvas(w, h).getContext('2d', {
                willReadFrequently: true
            });
        } else {
            // very old browser fallback
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            ctx = canvas.getContext('2d', {
                willReadFrequently: true
            });
        }
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, w, h).data;
        const out = new Pixmap(w, h);
        const px = out.pixels;
        for(let i = 0, j = 0; i < px.length; i++, j += 4){
            px[i] = (data[j] << 24 | data[j + 1] << 16 | data[j + 2] << 8 | data[j + 3]) >>> 0;
        }
        return out;
    }
    /** @return whether this point is in the pixmap (arc Pixmap.in) */ in(x, y) {
        return x >= 0 && y >= 0 && x < this.width && y < this.height;
    }
    /** flat index of a pixel (y * width + x) */ indexAt(x, y) {
        return y * this.width + x;
    }
    /** Iterates every position in this Pixmap (arc Pixmap.each), rows top to bottom. */ each(cons) {
        for(let y = 0; y < this.height; y++){
            for(let x = 0; x < this.width; x++){
                cons(x, y);
            }
        }
    }
    /** The pixel color in RGBA8888 format, or 0 if out of bounds (arc semantics). */ get(x, y) {
        if (!this.in(x, y)) {
            warnOutOfBounds(x, y);
            return 0;
        }
        return this.pixels[y * this.width + x];
    }
    /** The pixel color in RGBA8888 format, clamped to image bounds. No bounds checks on the clamped coords. */ getClamp(x, y) {
        return this.getRaw(Math.max(Math.min(x, this.width - 1), 0), Math.max(Math.min(y, this.height - 1), 0));
    }
    /** The pixel color in RGBA8888 format. No bounds checks are done! */ getRaw(x, y) {
        return this.pixels[y * this.width + x];
    }
    /** Sets a pixel with an RGBA8888 color. Out-of-bounds writes are ignored (arc semantics; warns once in dev). */ set(x, y, rgba) {
        if (this.in(x, y)) {
            this.pixels[y * this.width + x] = rgba >>> 0;
        } else {
            warnOutOfBounds(x, y);
        }
    }
    /** Sets a pixel with an RGBA8888 color. No bounds checks are done! */ setRaw(x, y, rgba) {
        this.pixels[y * this.width + x] = rgba >>> 0;
    }
    /** Fills the complete bitmap with the specified color. */ fill(rgba) {
        this.pixels.fill(rgba >>> 0);
    }
    /** Fills a rectangle (x, y, w, h) with clipping, y-axis pointing downwards (arc fillRect). */ fillRect(x, y, w, h, rgba) {
        let x2 = x + w - 1;
        let y2 = y + h - 1;
        if (x >= this.width || y >= this.height || x2 < 0 || y2 < 0) return;
        if (x < 0) x = 0;
        if (y < 0) y = 0;
        if (x2 >= this.width) x2 = this.width - 1;
        if (y2 >= this.height) y2 = this.height - 1;
        const px = this.pixels;
        const c = rgba >>> 0;
        for(let yy = y; yy <= y2; yy++){
            const row = yy * this.width;
            px.fill(c, row + x, row + x2 + 1);
        }
    }
    /** Draws a rectangle OUTLINE (x, y, w, h), y-axis pointing downwards (arc drawRect). */ drawRect(x, y, w, h, rgba) {
        this.hline(x, x + w - 1, y, rgba);
        this.hline(x, x + w - 1, y + h - 1, rgba);
        this.vline(y, y + h - 1, x, rgba);
        this.vline(y, y + h - 1, x + w - 1, rgba);
    }
    /** Draws a circle outline (midpoint algorithm — arc drawCircle). */ drawCircle(x, y, radius, rgba) {
        let px = 0;
        let py = radius;
        // Java int division truncates toward zero — Math.trunc matches
        let p = Math.trunc((5 - radius * 4) / 4);
        this.circlePoints(x, y, px, py, rgba);
        while(px < py){
            px++;
            if (p < 0) {
                p += 2 * px + 1;
            } else {
                py--;
                p += 2 * (px - py) + 1;
            }
            this.circlePoints(x, y, px, py, rgba);
        }
    }
    circlePoints(cx, cy, x, y, rgba) {
        if (x === 0) {
            this.set(cx, cy + y, rgba);
            this.set(cx, cy - y, rgba);
            this.set(cx + y, cy, rgba);
            this.set(cx - y, cy, rgba);
        } else if (x === y) {
            this.set(cx + x, cy + y, rgba);
            this.set(cx - x, cy + y, rgba);
            this.set(cx + x, cy - y, rgba);
            this.set(cx - x, cy - y, rgba);
        } else if (x < y) {
            this.set(cx + x, cy + y, rgba);
            this.set(cx - x, cy + y, rgba);
            this.set(cx + x, cy - y, rgba);
            this.set(cx - x, cy - y, rgba);
            this.set(cx + y, cy + x, rgba);
            this.set(cx - y, cy + x, rgba);
            this.set(cx + y, cy - x, rgba);
            this.set(cx - y, cy - x, rgba);
        }
    }
    /** Fills a circle with the center at x, y (arc fillCircle). */ fillCircle(x, y, radius, rgba) {
        let f = 1 - radius;
        let ddF_x = 1;
        let ddF_y = -2 * radius;
        let px = 0;
        let py = radius;
        this.hline(x, x, y + radius, rgba);
        this.hline(x, x, y - radius, rgba);
        this.hline(x - radius, x + radius, y, rgba);
        while(px < py){
            if (f >= 0) {
                py--;
                ddF_y += 2;
                f += ddF_y;
            }
            px++;
            ddF_x += 2;
            f += ddF_x;
            this.hline(x - px, x + px, y + py, rgba);
            this.hline(x - px, x + px, y - py, rgba);
            this.hline(x - py, x + py, y + px, rgba);
            this.hline(x - py, x + py, y - px, rgba);
        }
    }
    /** Draws a line between the given coordinates (Bresenham — arc drawLine). */ drawLine(x1, y1, x2, y2, rgba) {
        let x = x1;
        const dx = Math.abs(x2 - x);
        const sx = x < x2 ? 1 : -1;
        let y = y1;
        const dy = Math.abs(y2 - y);
        const sy = y < y2 ? 1 : -1;
        let err = dx - dy;
        for(;;){
            this.set(x, y, rgba);
            if (x === x2 && y === y2) return;
            const e2 = 2 * err;
            if (e2 > -dy) {
                err -= dy;
                x += sx;
            }
            if (e2 < dx) {
                err += dx;
                y += sy;
            }
        }
    }
    /** Draws the whole pixmap at x, y (top left), 1:1, no blending. */ drawPixmap(pixmap, x, y) {
        this.drawPixmapRegion(pixmap, 0, 0, pixmap.width, pixmap.height, x, y);
    }
    /**
   * Draws a sub-region of `src` at (dx, dy), 1:1, no blending or filtering
   * (arc Pixmap.draw same-size blit path). Clips against both pixmaps;
   * overlapping self-draws are handled safely.
   */ drawPixmapRegion(src, sx, sy, sw, sh, dx, dy) {
        if (sw <= 0 || sh <= 0) return;
        // clip source
        let sx0 = sx, sy0 = sy;
        let dx0 = dx, dy0 = dy;
        if (sx0 < 0) {
            dx0 -= sx0;
            sx0 = 0;
        }
        if (sy0 < 0) {
            dy0 -= sy0;
            sy0 = 0;
        }
        const sx1 = Math.min(sx + sw, src.width);
        const sy1 = Math.min(sy + sh, src.height);
        if (sx1 <= sx0 || sy1 <= sy0) return;
        // clip destination
        if (dx0 >= this.width || dy0 >= this.height) return;
        const skipLeft = dx0 < 0 ? -dx0 : 0;
        const skipTop = dy0 < 0 ? -dy0 : 0;
        const copyW = Math.min(sx1 - (sx0 + skipLeft), this.width - dx0 - skipLeft);
        const copyH = Math.min(sy1 - (sy0 + skipTop), this.height - dy0 - skipTop);
        if (copyW <= 0 || copyH <= 0) return;
        const startX = dx0 + skipLeft;
        const startY = dy0 + skipTop;
        for(let row = 0; row < copyH; row++){
            const srcIdx = (sy0 + skipTop + row) * src.width + (sx0 + skipLeft);
            const dstIdx = (startY + row) * this.width + startX;
            // TypedArray.set handles same-buffer overlap as if via a temporary copy
            this.pixels.set(src.pixels.subarray(srcIdx, srcIdx + copyW), dstIdx);
        }
    }
    /** @return a newly allocated copy with the same pixels. */ copy() {
        const out = new Pixmap(this.width, this.height);
        out.pixels.set(this.pixels);
        return out;
    }
    /** @return a newly allocated pixmap, flipped vertically. */ flipY() {
        const out = new Pixmap(this.width, this.height);
        for(let y = 0; y < this.height; y++){
            const srcRow = y * this.width;
            const dstRow = (this.height - 1 - y) * this.width;
            out.pixels.set(this.pixels.subarray(srcRow, srcRow + this.width), dstRow);
        }
        return out;
    }
    /** @return a newly allocated pixmap, flipped horizontally. */ flipX() {
        const out = new Pixmap(this.width, this.height);
        for(let y = 0; y < this.height; y++){
            const row = y * this.width;
            for(let x = 0; x < this.width; x++){
                out.pixels[row + this.width - 1 - x] = this.pixels[row + x];
            }
        }
        return out;
    }
    /** Converts to ImageData (RGBA byte order). */ toImageData() {
        const out = new ImageData(this.width, this.height);
        const d = out.data;
        const px = this.pixels;
        for(let i = 0, j = 0; i < px.length; i++, j += 4){
            const v = px[i];
            d[j] = v >>> 24 & 0xff;
            d[j + 1] = v >>> 16 & 0xff;
            d[j + 2] = v >>> 8 & 0xff;
            d[j + 3] = v & 0xff;
        }
        return out;
    }
    hline(x1, x2, y, rgba) {
        if (y < 0 || y >= this.height) return;
        if (x1 > x2) {
            const t = x1;
            x1 = x2;
            x2 = t;
        }
        if (x1 < 0) x1 = 0;
        if (x2 >= this.width) x2 = this.width - 1;
        if (x1 > x2) return;
        const row = y * this.width;
        this.pixels.fill(rgba >>> 0, row + x1, row + x2 + 1);
    }
    vline(y1, y2, x, rgba) {
        if (x < 0 || x >= this.width) return;
        if (y1 > y2) {
            const t = y1;
            y1 = y2;
            y2 = t;
        }
        if (y1 < 0) y1 = 0;
        if (y2 >= this.height) y2 = this.height - 1;
        const col = x;
        const c = rgba >>> 0;
        const px = this.pixels;
        for(let y = y1; y <= y2; y++)px[y * this.width + col] = c;
    }
    /** @return the blended result of the input colors (arc Pixmap.blend, RGBA8888). */ static blend(src, dst) {
        const src_a = src & 0xff;
        if (src_a === 0) return dst;
        const dst_a0 = dst & 0xff;
        if (dst_a0 === 0) return src;
        let dst_b = dst >>> 8 & 0xff;
        let dst_g = dst >>> 16 & 0xff;
        let dst_r = dst >>> 24 & 0xff;
        const dst_a = dst_a0 - (dst_a0 * src_a / 255 | 0);
        const a = dst_a + src_a;
        dst_r = (dst_r * dst_a + (src >>> 24 & 0xff) * src_a) / a | 0;
        dst_g = (dst_g * dst_a + (src >>> 16 & 0xff) * src_a) / a | 0;
        dst_b = (dst_b * dst_a + (src >>> 8 & 0xff) * src_a) / a | 0;
        return (dst_r << 24 | dst_g << 16 | dst_b << 8 | a) >>> 0;
    }
    /** @return whether the alpha of this RGBA8888 color is 0 (arc Pixmap.empty). */ static empty(i) {
        return (i & 0x000000ff) === 0;
    }
}
class PixmapPacker {
    pageWidth;
    pageHeight;
    pages = [];
    /**
   * Raster surfaces per page, created lazily on first drawTo (keeps pack() usable
   * in non-DOM environments). Entry is null until the page is first drawn to.
   */ pageImages = [];
    /** true when a page's pixels changed since the owning texture was last uploaded */ pageDirty = [];
    constructor(pageWidth = 512, pageHeight = 512){
        if (pageWidth <= 0 || pageHeight <= 0) throw new Error(`PixmapPacker: invalid page size ${pageWidth}x${pageHeight}`);
        this.pageWidth = pageWidth;
        this.pageHeight = pageHeight;
    }
    get pageCount() {
        return this.pages.length;
    }
    /** Packs a w x h rect and returns its region (with 1px padding around it). */ pack(w, h) {
        if (w <= 0 || h <= 0) throw new Error(`PixmapPacker.pack: invalid size ${w}x${h}`);
        const pad = 1;
        const pw = w + pad * 2;
        const ph = h + pad * 2;
        let page = this.pages[this.pages.length - 1];
        if (!page || !PixmapPacker.fits(page, pw, ph)) {
            // dedicated page when the rect cannot fit a standard page
            page = this.newPage(Math.max(this.pageWidth, pw), Math.max(this.pageHeight, ph));
        }
        // wrap to a new row if needed (guaranteed to fit)
        if (page.cursorX + pw > page.width) {
            page.rowY += page.rowH;
            page.rowH = 0;
            page.cursorX = 0;
        }
        const x = page.cursorX;
        const y = page.rowY;
        page.cursorX += pw;
        page.rowH = Math.max(page.rowH, ph);
        const index = this.pages.indexOf(page);
        return {
            page: index,
            x: x + pad,
            y: y + pad,
            w,
            h
        };
    }
    static fits(page, pw, ph) {
        if (pw > page.width || ph > page.height) return false;
        let rowY = page.rowY;
        if (page.cursorX + pw > page.width) rowY += page.rowH;
        return rowY + ph <= page.height;
    }
    newPage(width, height) {
        const page = {
            width,
            height,
            cursorX: 0,
            rowY: 0,
            rowH: 0
        };
        this.pages.push(page);
        this.pageImages.push(null);
        this.pageDirty.push(false);
        return page;
    }
    /** Gets (creating if needed) the raster surface of a page. */ getPageImage(page) {
        const existing = this.pageImages[page];
        if (existing) return existing;
        const info = this.pages[page];
        if (!info) throw new Error(`PixmapPacker: no such page ${page}`);
        if (typeof OffscreenCanvas === 'undefined') {
            throw new Error('PixmapPacker: OffscreenCanvas is not available in this environment');
        }
        const canvas = new OffscreenCanvas(info.width, info.height);
        this.pageImages[page] = canvas;
        return canvas;
    }
    /**
   * Rasterizes content into a packed region: `drawer(ctx, x, y)` must draw its
   * content with its top-left at (x, y) on the page context. Marks the page dirty.
   */ drawTo(region, drawer) {
        const canvas = this.getPageImage(region.page);
        const ctx = canvas.getContext('2d');
        drawer(ctx, region.x, region.y);
        this.pageDirty[region.page] = true;
    }
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/graphics/font.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Align",
    ()=>Align,
    "AlignBits",
    ()=>AlignBits,
    "Font",
    ()=>Font,
    "FontData",
    ()=>FontData,
    "GlyphLayout",
    ()=>GlyphLayout,
    "registerFontFace",
    ()=>registerFontFace,
    "registerMindustryColors",
    ()=>registerMindustryColors
]);
/**
 * Font — port of arc.graphics.g2d.{Font, FontData, Glyph, GlyphLayout} +
 * GlyphLayout's markup parser, backed by a lazily-rasterized glyph cache
 * (PixmapPacker pages from pixmap.ts) instead of FreeType.
 *
 * Sources:
 *   /home/z/mindustry-ref/arc/arc-core/src/arc/graphics/g2d/Font.java
 *   /home/z/mindustry-ref/arc/arc-core/src/arc/graphics/g2d/GlyphLayout.java
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/ui/Fonts.java  (sizes/
 *     outline widths / shadow parameters used when constructing fonts)
 *   /home/z/mindustry-ref/mindustry/core/src/mindustry/graphics/Pal.java
 *     (markup color names via registerMindustryColors)
 *
 * ─── Coordinate conventions (y-down, like the rest of this port) ─────────────
 * Font.draw(str, x, y) places y at the CAP-LINE of the first line: the tops of
 * capital letters sit at y, the baseline is at y + capHeight, and line i's
 * cap-line is y + i * lineHeight (lines stack downward). Glyph quads are drawn
 * at (penX + glyph.xoffset * scaleX, capLineY + glyph.yoffset * scaleY) where
 * yoffset is negative when a glyph rises above the cap line (accents,
 * ascenders) — the y-down equivalent of arc's negative yoffset in y-up space.
 * Arc Label positions text the same way ("y += textHeight" then draw).
 *
 * ─── Rasterization (matches FreeTypeFontGenerator pixel math) ────────────────
 * Each codepoint is rasterized on first use (CJK included, cached forever) into
 * a shared PixmapPacker page (1024x1024) through a canvas 2D scratch surface:
 *   ctx.font = `${size}px face, fallback1, ...`, textBaseline 'alphabetic'
 * and then post-processed per-pixel exactly like the Java original:
 *   - glyph alpha = coverage^gamma (gamma 1.8, FreeType Bitmap.getPixmap —
 *     FreeTypeFontParameter.gamma default),
 *   - main glyph composited over itself/border/shadow TWICE
 *     (FreeTypeFontParameter.renderCount default 2) → a' = a + a*(1-a),
 *   - border (outline font) = stroked silhouette in borderColor, gamma'd
 *     (borderGamma 1.8), drawn under the main glyph (Pixmap.blend = OVER),
 *   - shadow (def font) = main silhouette in shadowColor, offset
 *     shadowOffsetY px down (darkGray/2px, Fonts.java fontParameter),
 *   - exact per-glyph advances/metrics from FONT_METRICS (FreeType 2.14.3,
 *     autoMedium hinting = FT_LOAD_FORCE_AUTOHINT|TARGET_NORMAL — see below).
 * Glyph quads are emitted at Math.round'ed positions/sizes (arc FontCache
 * integer=true — FreeType fonts are constructed with integer positions in
 * FreeTypeFontGenerator.generateFont) so texels land on whole pixels with the
 * linear/linear filtering Mindustry uses (magFilter/minFilter = linear).
 * Pages upload to GL textures via initGL(gl) and re-upload when dirty
 * (whole-page texImage2D with UNPACK_FLIP_Y_WEBGL, matching region.ts UVs).
 *
 * ─── Markup ──────────────────────────────────────────────────────────────────
 * `[name]` (named color from the Colors map), `[#rrggbb(aa)]`, `[]` pop,
 * `[[` escaped '['. Unknown tags pass through literally. Markup colors REPLACE
 * the base color for their run (arc semantics); the drawn alpha of a markup run
 * is the markup alpha multiplied by the base color's alpha (arc: run color
 * replaces, then the cache tint multiplies — what Mindustry Label renders).
 * Tags consume no layout width.
 */ var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/color.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$texture$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/texture.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$region$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/region.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$pixmap$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/pixmap.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/batch.ts [app-client] (ecmascript)");
;
;
;
;
;
const Align = {
    center: 1,
    top: 1 << 1,
    bottom: 1 << 2,
    left: 1 << 3,
    right: 1 << 4,
    topLeft: 1 << 1 | 1 << 3,
    topRight: 1 << 1 | 1 << 4,
    bottomLeft: 1 << 2 | 1 << 3,
    bottomRight: 1 << 2 | 1 << 4
};
const AlignBits = {
    isLeft (align) {
        return (align & Align.left) !== 0;
    },
    isRight (align) {
        return (align & Align.right) !== 0;
    },
    isTop (align) {
        return (align & Align.top) !== 0;
    },
    isBottom (align) {
        return (align & Align.bottom) !== 0;
    },
    isCenterVertical (align) {
        return (align & Align.top) === 0 && (align & Align.bottom) === 0;
    },
    isCenterHorizontal (align) {
        return (align & Align.left) === 0 && (align & Align.right) === 0;
    }
};
function blankGlyph(id, xadvance) {
    return {
        id,
        page: -1,
        srcX: 0,
        srcY: 0,
        srcW: 0,
        srcH: 0,
        xoffset: 0,
        yoffset: 0,
        xadvance,
        width: 0,
        height: 0,
        u: 0,
        v: 0,
        u2: 0,
        v2: 0,
        texture: null,
        fixedWidth: false
    };
}
class FontData {
    glyphs = new Map();
    /** fallback datas consulted on glyph miss (arc FontData.addFallback) */ fallbacks = [];
    markupEnabled = true;
    scaleX = 1;
    scaleY = 1;
    lineHeight = 20;
    capHeight = 16;
    ascent = 16;
    descent = 4;
    /** y-down: distance to the next line's cap-line (arc: -lineHeight in y-up) */ down = 20;
    spaceXadvance = 8;
    xHeight = 8;
    cursorX = 0;
    blankLineScale = 1;
    missingGlyph = null;
    setScale(scaleX, scaleY = scaleX) {
        if (scaleX === 0 || scaleY === 0) throw new Error('scaleX/scaleY cannot be 0.');
        const x = scaleX / this.scaleX;
        const y = scaleY / this.scaleY;
        this.lineHeight *= y;
        this.spaceXadvance *= x;
        this.xHeight *= y;
        this.capHeight *= y;
        this.ascent *= y;
        this.descent *= y;
        this.down *= y;
        this.cursorX *= x;
        this.scaleX = scaleX;
        this.scaleY = scaleY;
    }
    getGlyph(cp) {
        const g = this.glyphs.get(cp);
        if (g != null) return g;
        for (const f of this.fallbacks){
            const fg = f.glyphs.get(cp);
            if (fg != null) return fg;
        }
        return null;
    }
    hasGlyph(cp) {
        return this.missingGlyph != null || this.getGlyph(cp) != null;
    }
    setGlyph(cp, glyph) {
        this.glyphs.set(cp, glyph);
    }
    addFallback(data) {
        this.fallbacks.push(data);
    }
    isWhitespace(c) {
        return c === '\n' || c === '\r' || c === '\t' || c === ' ';
    }
}
// ─────────────────────────────────────────────────────────────────────────────
// Font face registry
// ─────────────────────────────────────────────────────────────────────────────
const fontFaces = new Map();
function registerFontFace(name, face) {
    fontFaces.set(name, face);
    if (typeof document !== 'undefined' && document.fonts && typeof document.fonts.add === 'function') {
        try {
            document.fonts.add(face);
        } catch  {}
    }
}
/** Shared measurement context (created lazily; works headless via OffscreenCanvas). */ let measureCtx = null;
function getMeasureContext() {
    if (measureCtx) return measureCtx;
    if (typeof OffscreenCanvas !== 'undefined') {
        measureCtx = new OffscreenCanvas(8, 8).getContext('2d');
    } else if (typeof document !== 'undefined') {
        measureCtx = document.createElement('canvas').getContext('2d');
    } else {
        throw new Error('Font: no canvas 2D context available (need OffscreenCanvas or document)');
    }
    return measureCtx;
}
const EXACT_METRICS_RAW = {
    'mindustry-font': {
        18: {
            ascent: 16,
            descent: -3,
            lineHeight: 20,
            capInk: 13,
            xHeight: 10,
            spaceXadvance: 6,
            adv: '32a6 33a5 34a7 35a13 36a10 37a16 38a12 39a4 40a8 41a8 42a10 43a10 44a4 45a10 46a4 47a12 48a17 49a7 50a13 51a13 52a14 53a13 54a13 55a12 56a13 57a13 58a4 59a5 60a9 61a10 62a9 63a12 64a12 65a15 66a14 67a13 68a14 69a13 70a13 71a14 72a15 73a5 74a14 75a14 76a13 77a17 78a15 79a15 80a14 81a15 82a14 83a14 84a14 85a15 86a14 87a18 88a14 89a14 90a13 91a7 92a12 93a6 94a9 95a12 96a10 97a12 98a12 99a11 100a12 101a12 102a10 103a12 104a12 105a4 106a4 107a12 108a6 109a15 110a12 111a12 112a12 113a12 114a10 115a11 116a11 117a12 118a12 119a16 120a13 121a12 122a11 123a8 124a4 125a8 126a11'
        }
    },
    'mindustry-mono': {
        16: {
            ascent: 15,
            descent: -5,
            lineHeight: 20,
            capInk: 11,
            xHeight: 9,
            spaceXadvance: 10,
            adv: '32a10 33a10 34a10 35a10 36a10 37a10 38a10 39a10 40a10 41a10 42a10 43a10 44a10 45a10 46a10 47a10 48a10 49a10 50a10 51a10 52a10 53a10 54a10 55a10 56a10 57a10 58a10 59a10 60a10 61a10 62a10 63a10 64a10 65a10 66a10 67a10 68a10 69a10 70a10 71a10 72a10 73a10 74a10 75a10 76a10 77a10 78a10 79a10 80a10 81a10 82a10 83a10 84a10 85a10 86a10 87a10 88a10 89a10 90a10 91a10 92a10 93a10 94a10 95a10 96a10 97a10 98a10 99a10 100a10 101a10 102a10 103a10 104a10 105a10 106a10 107a10 108a10 109a10 110a10 111a10 112a10 113a10 114a10 115a10 116a10 117a10 118a10 119a10 120a10 121a10 122a10 123a10 124a10 125a10 126a10'
        }
    },
    'mindustry-icon': {
        30: {
            ascent: 26,
            descent: -5,
            lineHeight: 33,
            capInk: 0,
            xHeight: 31,
            spaceXadvance: 30,
            adv: '9888a27 59392a30 59393a27 59394a26 59395a26 59396a28 59397a28 59398a17 59399a31 59400a31 59401a26 59402a26 59403a25 59404a13 59405a26 59406a30 59407a25 59408a22 59409a29 59410a30 59411a25 59412a30 59413a24 59414a30 59415a30 59416a29 59417a25 59418a31 59419a27 59420a30 59421a28 59422a27 59423a19 59424a28 59425a26 59426a39 59427a19 59428a30 59429a21 59430a30 59431a25 59432a32 59433a16 59434a42 59435a30 59436a30 59437a24 59438a32 59439a26 59440a33 59441a32 59442a31 59443a30 59444a36 59445a25 59446a25 59447a26 59448a34 59449a19 59450a15 59451a22 59452a31 59453a26 59454a28 59455a28 59456a31 59457a31 59458a15 59459a28 59460a26 59461a28 59468a30 59469a30 59474a26 59475a30 59483a27 59484a30 59485a33 59486a27 59487a30 59489a37 59492a30 59493a30 59495a30 59496a30 59497a30 59498a30 59499a28 59500a30 59501a38 59502a30 59503a25 59504a30 59505a27 59506a30 59507a30 59508a28 59509a30 59510a25 59511a30 59512a33 59513a30 59515a30 59516a30 59517a24 59530a30 59531a40 59532a30 59533a27 59534a48 59535a40 61481a27 61616a24 61672a30 61677a32 61678a32 61686a26 61716a28 61717a32 61728a28 61737a11 61741a32 61787a26 61788a26 61825a26 61893a26 61894a26 61895a26 61896a26 61897a26 62016a39 62017a39 62018a39 62019a39 62020a39 62081a30 62208a26 62216a37'
        },
        48: {
            ascent: 41,
            descent: -8,
            lineHeight: 52,
            capInk: 0,
            xHeight: 49,
            spaceXadvance: 48,
            adv: '9888a44 59392a48 59393a43 59394a41 59395a41 59396a45 59397a45 59398a28 59399a50 59400a50 59401a42 59402a41 59403a40 59404a21 59405a42 59406a48 59407a40 59408a35 59409a46 59410a48 59411a40 59412a48 59413a38 59414a48 59415a48 59416a47 59417a40 59418a50 59419a44 59420a48 59421a45 59422a43 59423a31 59424a45 59425a41 59426a63 59427a30 59428a48 59429a34 59430a48 59431a40 59432a51 59433a25 59434a67 59435a48 59436a48 59437a38 59438a51 59439a41 59440a53 59441a51 59442a50 59443a48 59444a58 59445a40 59446a40 59447a41 59448a55 59449a31 59450a25 59451a35 59452a50 59453a42 59454a45 59455a45 59456a50 59457a50 59458a24 59459a45 59460a41 59461a44 59468a48 59469a48 59474a41 59475a48 59483a44 59484a48 59485a52 59486a43 59487a48 59489a59 59492a48 59493a48 59495a48 59496a48 59497a48 59498a48 59499a44 59500a48 59501a60 59502a48 59503a40 59504a48 59505a43 59506a48 59507a48 59508a45 59509a48 59510a40 59511a48 59512a53 59513a48 59515a48 59516a48 59517a38 59530a48 59531a64 59532a48 59533a44 59534a77 59535a64 61481a44 61616a38 61672a48 61677a51 61678a51 61686a41 61716a45 61717a51 61728a45 61737a17 61741a51 61787a41 61788a41 61825a41 61893a41 61894a41 61895a41 61896a41 61897a41 62016a62 62017a62 62018a62 62019a62 62020a62 62081a48 62208a41 62216a59'
        }
    },
    'mindustry-tech': {
        18: {
            ascent: 14,
            descent: 0,
            lineHeight: 14,
            capInk: 14,
            xHeight: 14,
            spaceXadvance: 9,
            adv: '32a9 33a5 34a10 35a24 36a21 37a21 38a24 39a5 40a10 41a10 42a15 43a23 44a5 45a24 46a5 47a20 48a23 49a13 50a23 51a23 52a23 53a23 54a23 55a23 56a24 57a24 58a5 59a5 60a14 61a24 62a14 63a23 64a44 65a23 66a23 67a24 68a23 69a23 70a23 71a24 72a23 73a5 74a23 75a24 76a23 77a24 78a23 79a23 80a23 81a23 82a23 83a20 84a23 85a23 86a20 87a23 88a24 89a23 90a20 91a10 92a20 93a10 94a20 95a24 96a14 97a23 98a23 99a24 100a23 101a23 102a23 103a24 104a23 105a5 106a23 107a24 108a23 109a23 110a23 111a23 112a23 113a23 114a23 115a20 116a24 117a23 118a20 119a24 120a24 121a23 122a20 123a11 124a5 125a11 126a15'
        }
    },
    'mindustry-logic': {
        16: {
            ascent: 10,
            descent: -4,
            lineHeight: 13,
            capInk: 8,
            xHeight: 6,
            spaceXadvance: 7,
            adv: '32a7 33a7 34a7 35a7 36a7 37a7 38a7 39a7 40a7 41a7 42a7 43a7 44a7 45a7 46a7 47a7 48a7 49a7 50a7 51a7 52a7 53a7 54a7 55a7 56a7 57a7 58a7 59a7 60a7 61a7 62a7 63a7 64a7 65a7 66a7 67a7 68a7 69a7 70a7 71a7 72a7 73a7 74a7 75a7 76a7 77a7 78a7 79a7 80a7 81a7 82a7 83a7 84a7 85a7 86a7 87a7 88a7 89a7 90a7 91a7 92a7 93a7 94a7 95a7 96a7 97a7 98a7 99a7 100a7 101a7 102a7 103a7 104a7 105a7 106a7 107a7 108a7 109a7 110a7 111a7 112a7 113a7 114a7 115a7 116a7 117a7 118a7 119a7 120a7 121a7 122a7 123a7 124a7 125a7 126a7'
        }
    }
};
const exactMetricsCache = new Map();
/** Looks up (and lazily parses) the exact metrics for family+size. */ function getExactMetrics(family, size) {
    const key = `${family}@${size}`;
    const cached = exactMetricsCache.get(key);
    if (cached !== undefined) return cached;
    const raw = EXACT_METRICS_RAW[family]?.[size] ?? null;
    if (raw == null) {
        exactMetricsCache.set(key, null);
        return null;
    }
    const advances = new Map();
    for (const token of raw.adv.split(' ')){
        const a = token.indexOf('a');
        if (a <= 0) continue;
        advances.set(parseInt(token.slice(0, a), 10), parseInt(token.slice(a + 1), 10));
    }
    const parsed = {
        ascent: raw.ascent,
        descent: raw.descent,
        lineHeight: raw.lineHeight,
        capInk: raw.capInk,
        xHeight: raw.xHeight,
        spaceXadvance: raw.spaceXadvance,
        advances
    };
    exactMetricsCache.set(key, parsed);
    return parsed;
}
// ─────────────────────────────────────────────────────────────────────────────
// FreeType pixel-math helpers (getPixmap gamma, renderCount=2, Pixmap.blend)
// ─────────────────────────────────────────────────────────────────────────────
/** FreeTypeFontParameter.gamma / borderGamma default. */ const FONT_GAMMA = 1.8;
/** alpha LUT: (int)(255 * (c/255)^gamma) — FreeType.Bitmap.getPixmap. */ const GAMMA_LUT = new Uint8Array(256);
for(let c = 0; c < 256; c++){
    GAMMA_LUT[c] = Math.floor(255 * Math.pow(c / 255, FONT_GAMMA));
}
/** arc Pixmap.blend alpha: srcA + dstA*(1 - srcA/255), integer math. */ function blendAlpha(srcA, dstA) {
    return srcA + Math.floor(dstA * (255 - srcA) / 255);
}
/** '#rrggbb' / '#rrggbbaa' → [r,g,b,a∈0..1] (fallback darkGray). */ function parseCssColor(css) {
    const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(css.trim());
    if (!m) return [
        63,
        63,
        63,
        1
    ];
    const r = parseInt(m[1].slice(0, 2), 16);
    const g = parseInt(m[1].slice(2, 4), 16);
    const b = parseInt(m[1].slice(4, 6), 16);
    const a = m[2] ? parseInt(m[2], 16) / 255 : 1;
    return [
        r,
        g,
        b,
        a
    ];
}
/** Reusable scratch surface for coverage rasterization (alpha-only reads). */ let scratchCanvas = null;
let scratchCtx = null;
let scratchW = 0;
let scratchH = 0;
function getScratch(w, h) {
    if (scratchCtx && scratchW >= w && scratchH >= h) return scratchCtx;
    const sw = Math.max(w, scratchW, 64);
    const sh = Math.max(h, scratchH, 64);
    if (typeof OffscreenCanvas !== 'undefined') {
        scratchCanvas = new OffscreenCanvas(sw, sh);
        scratchCtx = scratchCanvas.getContext('2d', {
            willReadFrequently: true
        });
    } else if (typeof document !== 'undefined') {
        const c = document.createElement('canvas');
        c.width = sw;
        c.height = sh;
        scratchCanvas = c;
        scratchCtx = c.getContext('2d', {
            willReadFrequently: true
        });
    } else {
        throw new Error('Font: no canvas 2D context available for glyph rasterization');
    }
    scratchW = sw;
    scratchH = sh;
    return scratchCtx;
}
class GlyphLayout {
    width = 0;
    height = 0;
    lines = [];
    runs = [];
    setText(font, text, wrapWidth = 0, align = Align.left, color = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"].white) {
        font.layoutInto(this, text, wrapWidth, align, color);
        return this;
    }
}
class Font {
    data;
    /** color applied when draw() gets no color argument */ color = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"](1, 1, 1, 1);
    /** true when this font bakes an outline/shadow into its glyphs */ hasOutline;
    /**
   * arc Font integer positions (default true — FreeType fonts are built with
   * integer=true in FreeTypeFontGenerator.generateFont): glyph quad x/y/w/h
   * are Math.round'ed at emit so linear filtering never resamples texels.
   */ integer;
    faceName;
    size;
    outline;
    outlineColor;
    shadowOffset;
    shadowColor;
    fallbackFaces;
    /** exact FreeType metrics for (faceName, size), when known */ exact;
    packer = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$pixmap$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["PixmapPacker"](1024, 1024);
    pageTextures = [];
    glRef = null;
    cssFont = '';
    layoutScratch = new GlyphLayout();
    wrapRegion = null;
    constructor(faceName, size, opts){
        this.faceName = faceName;
        this.size = size;
        this.outline = opts?.outline ?? 0;
        this.outlineColor = opts?.outlineColor ?? '#3f3f3f';
        this.shadowOffset = opts?.shadowOffset ?? 0;
        this.shadowColor = opts?.shadowColor ?? '#3f3f3f';
        this.fallbackFaces = opts?.fallbackFaces ?? [];
        this.integer = opts?.integer ?? true;
        this.hasOutline = this.outline > 0;
        this.exact = getExactMetrics(faceName, size);
        this.data = new FontData();
        this.buildCssFont();
        this.measureMetrics();
        this.precacheCommon();
    }
    /** Registers a face so fonts can reference it by name (see registerFontFace). */ static registerFace(name, face) {
        registerFontFace(name, face);
    }
    /** Faces registered so far (mostly for diagnostics). */ static registeredFaces() {
        return fontFaces;
    }
    // -- metrics -------------------------------------------------------------
    buildCssFont() {
        const families = [
            this.faceName,
            ...this.fallbackFaces
        ];
        const list = families.map((f)=>/^[A-Za-z0-9_-]+$/.test(f) ? f : `"${f}"`).join(', ');
        this.cssFont = `${this.size}px ${list}`;
    }
    /** (Re)measures font metrics (call after the face loads); re-rasterizes glyphs. */ refreshMetrics() {
        this.measureMetrics();
        this.data.glyphs.clear();
        this.precacheCommon();
    }
    /**
   * Measures font metrics for the current css font.
   *
   * When the (family, size) pair is one of Mindustry's fonts, the numbers come
   * from FONT_METRICS — the exact FreeType values the Java client computes
   * (see EXACT_METRICS_RAW docs). Otherwise canvas metrics approximate them
   * with FreeType-style rounding (ceil, arc FreeType.toInt semantics).
   *
   * capHeight follows FreeTypeFontGenerator:
   *   capHeight = hinted 'M' height + abs(shadowOffsetY)
   * (the shadow case pushes the ink 2px below the cap line — verified against
   * FontCache.addText + createGlyph yoffset math).
   */ measureMetrics() {
        const shadow = this.shadowOffset > 0 ? Math.round(Math.abs(this.shadowOffset)) : 0;
        const ex = this.exact;
        if (ex != null) {
            this.data.capHeight = ex.capInk + shadow;
            this.data.ascent = ex.ascent - this.data.capHeight; // arc: ascent -= capHeight
            this.data.descent = Math.abs(ex.descent); // y-down: below baseline
            this.data.lineHeight = ex.lineHeight;
            this.data.down = ex.lineHeight; // y-down: -lineHeight in arc
            this.data.spaceXadvance = ex.spaceXadvance;
            this.data.xHeight = ex.xHeight;
            return;
        }
        const ctx = getMeasureContext();
        const prev = ctx.font;
        ctx.font = this.cssFont;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        try {
            const mM = ctx.measureText('M'); // arc capChars[0]
            const mG = ctx.measureText('Mg');
            const capH = Math.ceil(mM.actualBoundingBoxAscent || mG.actualBoundingBoxAscent || this.size * 0.7);
            const fba = mG.fontBoundingBoxAscent ?? capH * 1.35;
            const fbd = mG.fontBoundingBoxDescent ?? Math.ceil(mG.actualBoundingBoxDescent || this.size * 0.22);
            this.data.capHeight = capH + shadow;
            this.data.ascent = Math.ceil(fba) - this.data.capHeight;
            this.data.descent = Math.max(1, Math.ceil(fbd));
            this.data.lineHeight = Math.ceil(fba + fbd);
            this.data.down = this.data.lineHeight;
            this.data.spaceXadvance = Math.max(1, Math.ceil(ctx.measureText(' ').width || this.size * 0.28));
            this.data.xHeight = Math.ceil(ctx.measureText('x').actualBoundingBoxAscent || this.size * 0.45);
        } finally{
            ctx.font = prev;
        }
    }
    /** Exact hinted advance for a codepoint, or null when not in the table. */ exactAdvance(cp) {
        return this.exact?.advances.get(cp) ?? null;
    }
    /** Rasterizes the common ASCII set so early frames don't rasterize mid-draw. */ precacheCommon() {
        this.ensureGlyphs('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,:;!@#%()[]{}-+/\'"');
    }
    get capHeight() {
        return this.data.capHeight;
    }
    get lineHeight() {
        return this.data.lineHeight;
    }
    get spaceXadvance() {
        return this.data.spaceXadvance;
    }
    get xHeight() {
        return this.data.xHeight;
    }
    /** arc Font.getAscent — distance from the cap line to the top of the ascent. */ get ascent() {
        return this.data.ascent;
    }
    /** distance from the baseline to the lowest glyph extent (|arc descent|). */ get descent() {
        return this.data.descent;
    }
    getScaleX() {
        return this.data.scaleX;
    }
    getScaleY() {
        return this.data.scaleY;
    }
    /** arc Font.setUseIntegerPositions. */ setUseIntegerPositions(use) {
        this.integer = use;
    }
    /** arc Font.usesIntegerPositions. */ usesIntegerPositions() {
        return this.integer;
    }
    /** arc Font.setScale — affects metrics and drawing. */ setScale(scale) {
        this.data.setScale(scale, scale);
        return this;
    }
    // -- glyph cache -----------------------------------------------------------
    /** Rasterizes every codepoint of `text` not yet cached (CJK lazy path). */ ensureGlyphs(text) {
        for (const ch of text){
            const cp = ch.codePointAt(0);
            if (cp === 10 || cp === 13) continue;
            if (!this.data.glyphs.has(cp)) this.rasterize(cp);
        }
    }
    /** Rasterizes one codepoint into the packer and caches it. */ rasterize(cp) {
        const ch = String.fromCodePoint(cp);
        const ctx = getMeasureContext();
        const prevFont = ctx.font;
        ctx.font = this.cssFont;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        let glyph;
        try {
            const m = ctx.measureText(ch);
            if (ch === ' ' || ch === '\t' || ch === '\u00a0') {
                const advance = ch === '\t' ? Math.ceil(this.data.spaceXadvance * 4) : this.exactAdvance(cp) ?? Math.ceil(m.width || this.data.spaceXadvance);
                glyph = blankGlyph(cp, advance);
                glyph.fixedWidth = ch === '\t';
                this.data.glyphs.set(cp, glyph);
                return glyph;
            }
            const bbLeft = m.actualBoundingBoxLeft ?? 0;
            const bbRight = m.actualBoundingBoxRight ?? m.width;
            const bbAscent = m.actualBoundingBoxAscent ?? this.data.capHeight;
            const bbDescent = m.actualBoundingBoxDescent ?? 2;
            const outline = this.outline;
            const shadowExtra = this.shadowOffset > 0 ? Math.ceil(this.shadowOffset) : 0;
            const boxLeft = Math.floor(-bbLeft) - outline;
            const boxRight = Math.ceil(bbRight) + outline;
            const boxTop = Math.floor(-bbAscent) - outline;
            const boxBottom = Math.ceil(bbDescent) + outline + shadowExtra;
            let srcW = boxRight - boxLeft;
            let srcH = boxBottom - boxTop;
            if (srcW <= 0 || srcH <= 0) {
                glyph = blankGlyph(cp, this.exactAdvance(cp) ?? Math.ceil(m.width || 1));
                this.data.glyphs.set(cp, glyph);
                return glyph;
            }
            if (srcW > 1024 || srcH > 1024) {
                srcW = Math.min(srcW, 1024);
                srcH = Math.min(srcH, 1024);
            }
            const region = this.packer.pack(srcW, srcH);
            this.rasterizePixels(region, ch, boxLeft, boxTop, srcW, srcH);
            const pageImage = this.packer.pageImages[region.page];
            const pageW = pageImage ? pageImage.width : this.packer.pageWidth;
            const pageH = pageImage ? pageImage.height : this.packer.pageHeight;
            glyph = {
                id: cp,
                page: region.page,
                srcX: region.x,
                srcY: region.y,
                srcW,
                srcH,
                xoffset: boxLeft,
                yoffset: this.data.capHeight + boxTop,
                // arc: xadvance = FreeType.toInt(hinted advance) (+ borderWidth + spaceX,
                // which cancel out for Mindustry's outline font and are 0 elsewhere)
                xadvance: this.exactAdvance(cp) ?? Math.ceil(m.width || 1),
                width: srcW,
                height: srcH,
                u: region.x / pageW,
                u2: (region.x + srcW) / pageW,
                v: 1 - (region.y + srcH) / pageH,
                v2: 1 - region.y / pageH,
                texture: this.pageTextures[region.page] ?? null,
                fixedWidth: false
            };
            if (this.glRef && this.packer.pageDirty[region.page]) this.uploadPage(region.page);
        } finally{
            ctx.font = prevFont;
        }
        this.data.glyphs.set(cp, glyph);
        return glyph;
    }
    /**
   * Renders the glyph pixels into `region` of the packer page, replicating
   * FreeTypeFontGenerator.createGlyph's pixmap pipeline exactly:
   *
   *   main   = Bitmap.getPixmap(color, gamma=1.8)   alpha = 255*(cov/255)^1.8
   *   border = stroked silhouette, gamma'd, UNDER main
   *   shadow = composite silhouette in shadowColor, offset +shadowOffsetY
   *   main is composited over the layer below renderCount (2) times:
   *     (M over M) over L  — Porter-Duff OVER is associative, so the doubled
   *     main D = (color, a + a*(1-a)) over the lower layer L is exact.
   *
   * Compositing uses arc Pixmap.blend's integer straight-alpha OVER math.
   * Output is written un-premultiplied via putImageData (raw replacement).
   */ rasterizePixels(region, ch, boxLeft, boxTop, srcW, srcH) {
        const sctx = getScratch(srcW, srcH);
        sctx.clearRect(0, 0, srcW, srcH);
        sctx.save();
        sctx.translate(-boxLeft, -boxTop);
        sctx.font = this.cssFont;
        sctx.textAlign = 'left';
        sctx.textBaseline = 'alphabetic';
        // border coverage (outline fonts): white stroke on transparent, alpha only
        let borderCov = null;
        if (this.outline > 0) {
            sctx.strokeStyle = '#ffffff';
            sctx.lineWidth = this.outline * 2; // canvas strokes center on the path
            sctx.lineJoin = 'round';
            sctx.miterLimit = 2;
            sctx.strokeText(ch, 0, 0);
            borderCov = sctx.getImageData(0, 0, srcW, srcH).data;
            sctx.clearRect(0, 0, srcW, srcH);
        }
        // main glyph coverage: white fill on transparent (alpha = AA coverage)
        sctx.fillStyle = '#ffffff';
        sctx.fillText(ch, 0, 0);
        const mainCov = sctx.getImageData(0, 0, srcW, srcH).data;
        sctx.restore();
        const hasBorder = borderCov != null;
        const [br, bgc, bbc, ba] = parseCssColor(this.outlineColor);
        const [src, sgc, sbc, sa] = parseCssColor(this.shadowColor);
        const shadowOff = this.shadowOffset > 0 ? Math.round(this.shadowOffset) : 0;
        const n = srcW * srcH;
        // per-pixel alphas: gA = gamma'd main, bA = gamma'd border,
        // aC1 = single main-over-border composite (the shadow's source),
        // dMain = double-rendered main (M over M)
        const gA = new Uint16Array(n);
        const bA = hasBorder ? new Uint16Array(n) : null;
        const aC1 = new Uint16Array(n);
        for(let i = 0; i < n; i++){
            const g = GAMMA_LUT[mainCov[i * 4 + 3]];
            gA[i] = g;
            const b = hasBorder ? Math.floor(GAMMA_LUT[borderCov[i * 4 + 3]] * ba) : 0;
            if (bA) bA[i] = b;
            aC1[i] = hasBorder ? blendAlpha(g, b) : g;
        }
        // layer = D over (border): D = (white, dMain) — M over M
        // rgbL/aL follow Pixmap.blend with src = D, dst = border
        const out = new ImageData(srcW, srcH);
        const dst = out.data;
        for(let y = 0; y < srcH; y++){
            for(let x = 0; x < srcW; x++){
                const i = y * srcW + x;
                const dMain = blendAlpha(gA[i], gA[i]); // renderCount = 2
                let aL, rL, gL, bL;
                if (hasBorder) {
                    const b = bA[i];
                    const dstW = Math.floor(b * (255 - dMain) / 255);
                    aL = dMain + dstW;
                    if (aL <= 0) continue;
                    rL = Math.floor((255 * dMain + br * dstW) / aL);
                    gL = Math.floor((255 * dMain + bgc * dstW) / aL);
                    bL = Math.floor((255 * dMain + bbc * dstW) / aL);
                } else {
                    aL = dMain;
                    rL = 255;
                    gL = 255;
                    bL = 255;
                    if (aL <= 0) {
                        // no glyph here — the shadow may still cover this pixel
                        if (shadowOff <= 0 || y < shadowOff) continue;
                    }
                }
                let aF = aL, rF = rL, gF = gL, bF = bL;
                if (shadowOff > 0 && hasBorder) {
                    // Java: the bordered composite itself is drawn over the shadow
                    // pixmap renderCount (2) times → C1 over C1 (RGB unchanged)
                    aF = blendAlpha(aL, aL);
                }
                if (shadowOff > 0 && y >= shadowOff) {
                    // shadow source alpha = the (pre-shadow) composite alpha of the
                    // pixel shadowOffsetY above, times shadowColor.a
                    const sSrc = aC1[i - shadowOff * srcW];
                    if (sSrc > 0) {
                        const sAA = Math.floor(sSrc * sa);
                        const dstW = Math.floor(sAA * (255 - aF) / 255);
                        const a2 = aF + dstW;
                        if (a2 > 0) {
                            rF = Math.floor((rL * aF + src * dstW) / a2);
                            gF = Math.floor((gL * aF + sgc * dstW) / a2);
                            bF = Math.floor((bL * aF + sbc * dstW) / a2);
                            aF = a2;
                        }
                    }
                }
                const o = i * 4;
                dst[o] = rF;
                dst[o + 1] = gF;
                dst[o + 2] = bF;
                dst[o + 3] = aF;
            }
        }
        const pageCtx = this.packer.getPageImage(region.page).getContext('2d');
        pageCtx.putImageData(out, region.x, region.y);
        this.packer.pageDirty[region.page] = true;
    }
    glyphFor(cp) {
        return this.data.getGlyph(cp);
    }
    // -- GL ----------------------------------------------------------------------
    /** Creates GL textures for the packer pages and uploads dirty pages. */ initGL(gl) {
        // GL context change (Fast Refresh swapped the canvas): glyph pages bound
        // to the dead context are unusable on the new one — rebuild them.
        if (this.pageTextures.length > 0 && this.pageTextures[0]?.glContext !== gl.raw) {
            for (const t of this.pageTextures){
                try {
                    t?.dispose();
                } catch  {}
            }
            this.pageTextures = [];
            for(let i = 0; i < this.packer.pageCount; i++)this.packer.pageDirty[i] = true;
        }
        this.glRef = gl;
        for(let i = 0; i < this.packer.pageCount; i++){
            if (!this.pageTextures[i]) {
                this.pageTextures[i] = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$texture$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Texture"].empty(gl.raw, this.packer.pageWidth, this.packer.pageHeight);
                this.pageTextures[i].setFilter('linear', 'linear');
                this.packer.pageDirty[i] = true;
            }
            if (this.packer.pageDirty[i]) this.uploadPage(i);
        }
        // patch glyph texture references (glyphs rasterized before initGL)
        for (const g of this.data.glyphs.values()){
            if (g.page >= 0) g.texture = this.pageTextures[g.page] ?? null;
        }
    }
    /** Re-uploads page i (whole-page upload keeps the flip-Y convention). */ uploadPage(page) {
        const gl = this.glRef;
        const image = this.packer.pageImages[page];
        const tex = this.pageTextures[page];
        if (!gl || !image || !tex || !tex.glTexture) return;
        const raw = gl.raw;
        raw.bindTexture(raw.TEXTURE_2D, tex.glTexture);
        raw.pixelStorei(raw.UNPACK_FLIP_Y_WEBGL, true);
        raw.texImage2D(raw.TEXTURE_2D, 0, raw.RGBA, raw.RGBA, raw.UNSIGNED_BYTE, image);
        tex.width = image.width;
        tex.height = image.height;
        this.packer.pageDirty[page] = false;
    }
    /** First page as a region (Mindustry Fonts.getGlyph-style access). */ getRegion() {
        const tex = this.pageTextures[0];
        if (!tex) return null;
        if (!this.wrapRegion) this.wrapRegion = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$region$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TextureRegion"]();
        this.wrapRegion.texture = tex;
        this.wrapRegion.u = 0;
        this.wrapRegion.v = 0;
        this.wrapRegion.u2 = 1;
        this.wrapRegion.v2 = 1;
        this.wrapRegion.width = tex.width;
        this.wrapRegion.height = tex.height;
        return this.wrapRegion;
    }
    dispose() {
        for (const t of this.pageTextures)t?.dispose();
        this.pageTextures = [];
    }
    // -- measurement ---------------------------------------------------------------
    /**
   * Ink width / trailing pen of a text fragment (arc getGlyphs + adjustLastGlyph
   * math with padLeft/Right = 0; the first glyph gets the -xoffset adjustment).
   */ runInk(text) {
        let pen = 0;
        let prev = null;
        const sx = this.data.scaleX;
        for (const ch of text){
            const cp = ch.codePointAt(0);
            const g = this.data.getGlyph(cp);
            if (g == null) continue;
            if (prev == null) {
                pen = g.fixedWidth ? 0 : -g.xoffset * sx;
            } else {
                pen += prev.xadvance * sx;
            }
            prev = g;
        }
        if (prev == null) return {
            ink: 0,
            pen: 0
        };
        const lastWidth = prev.fixedWidth ? prev.xadvance * sx : (prev.width + prev.xoffset) * sx;
        return {
            ink: pen + lastWidth,
            pen: pen + prev.xadvance * sx
        };
    }
    /** Plain-text width (markup stripped), max over lines, in current scale. */ getWidth(text) {
        return this.getLayout(text).width;
    }
    /** Layout height: capHeight + (lineCount-1) * lineHeight (arc formula, y-down). */ getHeight(text) {
        return this.getLayout(text).height;
    }
    /** Measures and returns a fresh layout. */ getLayout(text, wrapWidth = 0, align = Align.left) {
        const layout = new GlyphLayout();
        this.layoutInto(layout, text, wrapWidth, align, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"].white);
        return layout;
    }
    // -- layout (markup parse + word wrap) --------------------------------------
    /** Internal: fills `out` with the laid-out runs/lines of `text`. */ layoutInto(out, text, wrapWidth, align, baseColor) {
        out.lines.length = 0;
        out.runs.length = 0;
        if (text.length === 0) {
            out.width = 0;
            out.height = this.data.capHeight;
            return;
        }
        this.ensureGlyphs(text);
        const sx = this.data.scaleX;
        const markup = this.data.markupEnabled;
        const wrap = wrapWidth > this.data.spaceXadvance * sx * 3;
        // 1. tokenize into per-paragraph colored words
        const paragraphs = [];
        let words = [];
        const colorStack = [
            baseColor
        ];
        let cur = '';
        let i = 0;
        const flushWord = ()=>{
            if (cur.length === 0) return;
            const color = colorStack[colorStack.length - 1];
            const { ink, pen } = this.runInk(cur);
            words.push({
                text: cur,
                color: color.cpy(),
                markup: colorStack.length > 1,
                ink,
                pen,
                lineOffset: 0
            });
            cur = '';
        };
        const parseAt = (idx)=>{
            const start = idx + 1;
            if (start >= text.length) return null;
            const first = text[start];
            if (first === '[') return null; // escape handled by caller
            if (first === ']') return {
                push: false,
                color: null,
                next: start + 1
            };
            if (first === '#') {
                let colorInt = 0;
                for(let j = start + 1; j < text.length; j++){
                    const ch = text[j];
                    if (ch === ']') {
                        const digits = j - start - 1;
                        if (digits < 1 || digits > 8 || digits === 7) return null;
                        if (digits <= 6) colorInt = colorInt << 4 | 0xff;
                        return {
                            push: true,
                            color: new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"]().rgba8888(colorInt >>> 0),
                            next: j + 1
                        };
                    }
                    let v;
                    if (ch >= '0' && ch <= '9') v = ch.charCodeAt(0) - 48;
                    else if (ch >= 'a' && ch <= 'f') v = ch.charCodeAt(0) - 87;
                    else if (ch >= 'A' && ch <= 'F') v = ch.charCodeAt(0) - 55;
                    else return null;
                    colorInt = colorInt * 16 + v;
                }
                return null;
            }
            const close = text.indexOf(']', start);
            if (close === -1) return null;
            const name = text.substring(start, close);
            const named = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Colors"].get(name) ?? __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Colors"].get(name.toLowerCase());
            if (named == null) return null;
            return {
                push: true,
                color: named.cpy(),
                next: close + 1
            };
        };
        while(i < text.length){
            const c = text[i];
            if (c === '\n') {
                flushWord();
                paragraphs.push(words);
                words = [];
                i++;
                continue;
            }
            if (markup && c === '[') {
                const parsed = parseAt(i);
                if (parsed != null) {
                    flushWord();
                    if (parsed.push) colorStack.push(parsed.color);
                    else if (colorStack.length > 1) colorStack.pop();
                    i = parsed.next;
                    continue;
                }
                if (i + 1 < text.length && text[i + 1] === '[') {
                    cur += '[';
                    i += 2;
                    continue;
                }
                cur += '[';
                i++;
                continue;
            }
            if (c === ' ' || c === '\t') {
                flushWord();
                let sp = '';
                while(i < text.length && (text[i] === ' ' || text[i] === '\t')){
                    sp += text[i];
                    i++;
                }
                const { ink, pen } = this.runInk(sp);
                words.push({
                    text: sp,
                    color: colorStack[colorStack.length - 1].cpy(),
                    markup: colorStack.length > 1,
                    ink,
                    pen,
                    lineOffset: 0
                });
                continue;
            }
            cur += c;
            i++;
        }
        flushWord();
        paragraphs.push(words);
        // 2. wrap words into lines (word wrap at whitespace; hard-break long words)
        const lineWords = [];
        for (const para of paragraphs){
            let line = [];
            let lineWidth = 0;
            let started = false;
            let paraStarted = false;
            const pushLine = ()=>{
                // trim trailing space words
                while(line.length > 0 && line[line.length - 1].text.trim().length === 0)line.pop();
                lineWords.push(line);
                line = [];
                lineWidth = 0;
                started = false;
            };
            const appendWord = (w)=>{
                if (!started) {
                    w.lineOffset = 0;
                    lineWidth = w.ink;
                    started = true;
                } else {
                    w.lineOffset = lineWidth;
                    lineWidth += w.ink;
                }
                line.push(w);
            };
            for (const w of para){
                const isSpace = w.text.trim().length === 0;
                if (wrap && started && !isSpace && lineWidth + w.ink > wrapWidth) {
                    pushLine();
                    // drop leading whitespace on the new line
                    if (isSpace) continue;
                }
                if (wrap && !started && isSpace && paraStarted) continue;
                if (wrap && !started && !isSpace && w.ink > wrapWidth) {
                    // hard-break a single overlong word by glyphs
                    let chunk = '';
                    let chunkInk = 0;
                    for (const ch of w.text){
                        const cp = ch.codePointAt(0);
                        const g = this.data.getGlyph(cp);
                        const adv = g ? g.xadvance * sx : 0;
                        if (chunk.length > 0 && chunkInk + adv > wrapWidth) {
                            const { ink, pen } = this.runInk(chunk);
                            appendWord({
                                text: chunk,
                                color: w.color,
                                markup: w.markup,
                                ink,
                                pen,
                                lineOffset: 0
                            });
                            pushLine();
                            chunk = '';
                            chunkInk = 0;
                        }
                        chunk += ch;
                        chunkInk += adv;
                    }
                    if (chunk.length > 0) {
                        const { ink, pen } = this.runInk(chunk);
                        appendWord({
                            text: chunk,
                            color: w.color,
                            markup: w.markup,
                            ink,
                            pen,
                            lineOffset: 0
                        });
                    }
                    paraStarted = true;
                    continue;
                }
                appendWord(w);
                paraStarted = true;
            }
            pushLine();
        }
        // 3. emit lines + runs (exact pen walk per line, arc advance math)
        let maxWidth = 0;
        for(let li = 0; li < lineWords.length; li++){
            const ws = lineWords[li];
            let lineText = '';
            let pen = 0;
            let prev = null;
            let acc = null;
            const accs = [];
            const sameColor = (a, b)=>a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;
            for (const w of ws){
                lineText += w.text;
                if (acc && acc.markup === w.markup && sameColor(acc.color, w.color)) {
                    acc.text += w.text;
                } else {
                    acc = {
                        text: w.text,
                        color: w.color,
                        markup: w.markup,
                        start: w.lineOffset,
                        endPen: pen,
                        last: prev
                    };
                    accs.push(acc);
                }
                for (const ch of w.text){
                    const cp = ch.codePointAt(0);
                    const g = this.data.getGlyph(cp);
                    if (g == null) continue;
                    if (prev == null) pen += g.fixedWidth ? 0 : -g.xoffset * sx;
                    else pen += prev.xadvance * sx;
                    prev = g;
                }
                if (acc) {
                    acc.endPen = pen;
                    acc.last = prev;
                }
            }
            const lastVisual = prev == null ? 0 : prev.fixedWidth ? prev.xadvance * sx : (prev.width + prev.xoffset) * sx;
            const lineWidth = pen + lastVisual;
            // arc GlyphLayout: alignment applies whenever halign != left — with
            // targetWidth 0 (no wrap), center shifts each line by -lineWidth/2 and
            // right by -lineWidth, so the text is centered/right-aligned around x.
            let shift = 0;
            if ((align & Align.left) === 0) {
                shift = wrapWidth - lineWidth;
                if ((align & Align.right) === 0) shift /= 2; // center
            }
            for (const a of accs){
                const aLast = a.last;
                const aEnd = a.endPen;
                const aWidth = aLast == null ? 0 : aLast.fixedWidth ? aEnd - a.start + aLast.xadvance * sx : aEnd - a.start + (aLast.width + aLast.xoffset) * sx;
                out.runs.push({
                    text: a.text,
                    x: shift + a.start,
                    y: li * this.data.down,
                    width: aWidth,
                    color: a.color,
                    markup: a.markup,
                    lineIndex: li
                });
            }
            out.lines.push({
                text: lineText,
                width: lineWidth
            });
            maxWidth = Math.max(maxWidth, lineWidth);
        }
        out.width = maxWidth;
        out.height = this.data.capHeight + Math.max(0, lineWords.length - 1) * this.data.down;
    }
    /** Removes markup tags; `[[` becomes `[` (plain measurement / search text). */ stripMarkup(text) {
        if (text.indexOf('[') === -1) return text;
        const saved = this.data.markupEnabled;
        this.data.markupEnabled = true;
        let out = '';
        let i = 0;
        const parseAt = (idx)=>{
            // returns chars consumed by the tag, or -1 when not a valid tag
            const start = idx + 1;
            if (start >= text.length) return -1;
            const first = text[start];
            if (first === '[') return -1;
            if (first === ']') return 2; // "[]" pop tag consumes both chars
            if (first === '#') {
                let digits = 0;
                for(let j = start + 1; j < text.length; j++){
                    const ch = text[j];
                    if (ch === ']') {
                        if (digits < 1 || digits > 8 || digits === 7) return -1;
                        return j - idx + 1;
                    }
                    digits++;
                }
                return -1;
            }
            const close = text.indexOf(']', start);
            if (close === -1) return -1;
            const name = text.substring(start, close);
            if ((__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Colors"].get(name) ?? __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Colors"].get(name.toLowerCase())) == null) return -1;
            return close - idx + 1;
        };
        try {
            while(i < text.length){
                const c = text[i];
                if (c === '[') {
                    const len = parseAt(i);
                    if (len > 0) {
                        i += len;
                        continue;
                    }
                    if (i + 1 < text.length && text[i + 1] === '[') {
                        out += '[';
                        i += 2;
                        continue;
                    }
                    out += '[';
                    i++;
                    continue;
                }
                out += c;
                i++;
            }
        } finally{
            this.data.markupEnabled = saved;
        }
        return out;
    }
    // -- draw --------------------------------------------------------------------
    /**
   * Draws text. y = cap-line of the first line (see file docs). Markup colors
   * replace the base color per run (alpha multiplied by the base alpha).
   */ draw(text, x, y, color, align, wrapWidth) {
        const base = color == null ? this.color : color instanceof __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"] ? color : new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"]().rgba8888(color >>> 0);
        const halign = align ?? Align.left;
        const layout = this.layoutScratch;
        this.layoutInto(layout, text, wrapWidth ?? 0, halign, base);
        this.drawLayout(layout, x, y, base);
        return layout;
    }
    /** Wrapping draw (arc Font.draw(targetWidth, halign, wrap)). */ drawWrapped(text, x, y, wrapWidth, align = Align.left, color) {
        return this.draw(text, x, y, color, align, wrapWidth);
    }
    /** Draws a pre-built layout (arc Font.draw(GlyphLayout, x, y)). */ drawLayout(layout, x, y, base) {
        const batch = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].batch;
        if (!batch) return;
        const d = this.data;
        const sx = d.scaleX, sy = d.scaleY;
        let prev = null;
        let curLine = -1;
        for (const run of layout.runs){
            if (run.lineIndex !== curLine) {
                prev = null;
                curLine = run.lineIndex;
            }
            const runColor = tmpColor1;
            if (run.markup) {
                runColor.setc(run.color);
                runColor.a = run.color.a * base.a;
            } else {
                runColor.setc(base);
            }
            const packed = (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["packColor"])(runColor.r, runColor.g, runColor.b, runColor.a);
            const lineCapY = y + run.y;
            let pen = x + run.x;
            for (const ch of run.text){
                const cp = ch.codePointAt(0);
                const g = this.data.getGlyph(cp);
                if (g == null) continue;
                if (prev == null) {
                    pen += g.fixedWidth ? 0 : -g.xoffset * sx;
                } else {
                    pen += prev.xadvance * sx;
                }
                if (g.texture != null && g.width > 0 && g.height > 0) {
                    const gx = pen + g.xoffset * sx;
                    const gy = lineCapY + g.yoffset * sy;
                    const gw = g.width * sx;
                    const gh = g.height * sy;
                    batch.quadTex(g.texture, gx, gy, gx, gy + gh, gx + gw, gy + gh, gx + gw, gy, g.u, g.v2, g.u, g.v, g.u2, g.v, g.u2, g.v2, packed, packed, packed, packed);
                }
                prev = g;
            }
        }
    }
}
const tmpColor1 = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"]();
// ─────────────────────────────────────────────────────────────────────────────
// Mindustry color registry (arc Colors.reset + UI.java + Pal.java)
// ─────────────────────────────────────────────────────────────────────────────
function put(name, hex, alpha = 1) {
    const c = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"]().setHex(hex);
    c.a = alpha;
    __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Colors"].set(name, c);
}
function registerMindustryColors() {
    // arc base colors (Color.java statics; GREEN/RED overridden for visuals)
    const base = {
        clear: '#00000000',
        black: '#000000',
        white: '#ffffff',
        lightgray: '#bfbfbf',
        gray: '#7f7f7f',
        darkgray: '#3f3f3f',
        blue: '#4169e1',
        navy: '#000080',
        royal: '#4169e1',
        slate: '#708090',
        sky: '#87ceeb',
        cyan: '#00ffff',
        teal: '#008080',
        green: '#38d667',
        acid: '#7fff00',
        lime: '#32cd32',
        forest: '#228b22',
        olive: '#6b8e23',
        yellow: '#ffff00',
        gold: '#ffd700',
        goldenrod: '#daa520',
        orange: '#ffa500',
        brown: '#8b4513',
        tan: '#d2b48c',
        brick: '#b22222',
        red: '#e55454',
        scarlet: '#ff341c',
        crimson: '#dc143c',
        coral: '#ff7f50',
        salmon: '#fa8072',
        pink: '#ff69b4',
        magenta: '#ff00ff',
        purple: '#a020f0',
        violet: '#ee82ee',
        maroon: '#b03060'
    };
    for (const [name, hex] of Object.entries(base)){
        put(name, hex);
        put(name.toUpperCase(), hex);
    }
    // alternate spellings arc registers
    __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Colors"].set('lightgrey', __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Colors"].get('lightgray'));
    __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Colors"].set('grey', __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Colors"].get('gray'));
    __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Colors"].set('darkgrey', __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Colors"].get('darkgray'));
    // Mindustry UI.java
    put('accent', '#ffd37f');
    put('unlaunched', '#8982ed');
    putC('highlight', new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"]().setHex('#ffd37f').lerp(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"].white, 0.3));
    put('stat', '#ffd37f');
    put('negstat', '#e55454');
    put('negativeStat', '#e55454');
    // Pal.java — every color field under its Pal name
    const pal = {
        water: '#596ab8',
        darkOutline: '#2d2f39',
        thoriumPink: '#f9a3c7',
        coalBlack: '#272727',
        items: '#2ea756',
        command: '#eab678',
        sap: '#665c9f',
        sapBullet: '#bf92f9',
        sapBulletBack: '#6d56bf',
        regen: '#d1efff',
        reactorPurple: '#bf92f9',
        reactorPurple2: '#8a73c6',
        spore: '#7457ce',
        bulletYellow: '#fff8e8',
        bulletYellowBack: '#f9c27a',
        darkMetal: '#6e7080',
        darkerMetal: '#565666',
        darkestMetal: '#38393f',
        missileYellow: '#ffd2ae',
        missileYellowBack: '#e58956',
        meltdownHit: '#ffb98b',
        plastaniumBack: '#d8d97f',
        plastaniumFront: '#fffac6',
        lightFlame: '#ffdd55',
        darkFlame: '#db401c',
        lightPyraFlame: '#ffb855',
        darkPyraFlame: '#db661c',
        turretHeat: '#ab3400',
        lightOrange: '#f68021',
        lightishOrange: '#f8ad42',
        lighterOrange: '#f6e096',
        lightishGray: '#a2a2a2',
        darkishGray: '#4d4d4d',
        darkerGray: '#333333',
        darkestGray: '#1a1a1a',
        darkestestGray: '#0d0d0d',
        ammo: '#ff8947',
        rubble: '#1c1817',
        boostTo: '#ffad4d',
        boostFrom: '#ff7f57',
        lancerLaser: '#a9d8ff',
        stoneGray: '#8f8f8f',
        engine: '#ffbb64',
        yellowBoltFront: '#ffd27e',
        health: '#ff341c',
        heal: '#98ffa9',
        bar: '#708090',
        accentBack: '#d4816b',
        place: '#6335f8',
        remove: '#e55454',
        noplace: '#ffa697',
        removeBack: '#a73e3e',
        placeRotate: '#ffd37f',
        breakInvalid: '#d44b3d',
        range: '#f4ba6e',
        power: '#fbad67',
        powerBar: '#ec7b4c',
        powerLight: '#fbd367',
        placing: '#ffd37f',
        unitFront: '#ffa665',
        unitBack: '#d06b53',
        lightTrail: '#ffe2a9',
        surge: '#f3e979',
        plastanium: '#a1b46e',
        redSpark: '#fbb97f',
        orangeSpark: '#d2b29c',
        redDust: '#ffa480',
        redderDust: '#ff7b69',
        plasticSmoke: '#f1e479',
        adminChat: '#ff4000',
        neoplasmOutline: '#2e191d',
        neoplasm1: '#f98f4a',
        neoplasmMid: '#e05438',
        neoplasm2: '#9e172c',
        neoplasmAcid: '#8ead44',
        neoplasmAcidGlow: '#68e43e',
        logicBlocks: '#d4816b',
        logicControl: '#6bb2b2',
        logicOperations: '#877bad',
        logicIo: '#a08a8a',
        logicUnits: '#c7b59d',
        logicWorld: '#6b84d4',
        berylShot: '#b1dd7e',
        tungstenShot: '#768a9a',
        plasticBurn: '#e9ead3',
        muddy: '#432722',
        redLight: '#feb380',
        slagOrange: '#ffa166',
        techBlue: '#8ca9e8',
        vent: '#6b4e4e',
        vent2: '#3b2a2a',
        copperAmmoFront: '#eac1a8',
        copperAmmoBack: '#d39169',
        graphiteAmmoBack: '#7d89d8',
        graphiteAmmoFront: '#dae1ee',
        siliconAmmoBack: '#707594',
        siliconAmmoFront: '#999ba0',
        glassAmmoBack: '#b9c9df',
        glassAmmoFront: '#ffffff',
        scrapAmmoFront: '#f5e0cc',
        scrapAmmoBack: '#d8887e',
        surgeAmmoFront: '#ffffff',
        surgeAmmoBack: '#f3e979',
        blastAmmoBack: '#e9665b',
        blastAmmoFront: '#eeab89',
        thoriumAmmoBack: '#f595be',
        thoriumAmmoFront: '#ffffff'
    };
    for (const [name, hex] of Object.entries(pal)){
        put(name, hex);
    }
    // Pal colors that are derived Color objects in Java
    __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Colors"].set('suppress', new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"]().setHex('#665c9f').mulFloat(1.6));
    put('shadow', '#000000', 0.22);
    put('shield', '#ffd37f', 0.7);
    put('gray', '#454545'); // Pal.gray overrides arc gray for Mindustry markup
}
function putC(name, c) {
    __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Colors"].set(name, c);
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/scene/element.ts [app-client] (ecmascript) <locals>", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "ChangeEvent",
    ()=>ChangeEvent,
    "ChangeListener",
    ()=>ChangeListener,
    "ClickListener",
    ()=>ClickListener,
    "Element",
    ()=>Element,
    "FocusEvent",
    ()=>FocusEvent,
    "FocusListener",
    ()=>FocusListener,
    "Group",
    ()=>Group,
    "InputEvent",
    ()=>InputEvent,
    "InputListener",
    ()=>InputListener,
    "ResizeListener",
    ()=>ResizeListener,
    "SceneEvent",
    ()=>SceneEvent,
    "SceneResizeEvent",
    ()=>SceneResizeEvent,
    "Touchable",
    ()=>Touchable,
    "VisibilityEvent",
    ()=>VisibilityEvent,
    "VisibilityListener",
    ()=>VisibilityListener,
    "elementHooks",
    ()=>elementHooks,
    "isDisabledElem",
    ()=>isDisabledElem
]);
/**
 * Scene2D core — port of arc.scene.Element, arc.scene.Group and the
 * scene event system (arc/scene/event/*).
 *
 * Source: /home/z/mindustry-ref/arc/arc-core/src/arc/scene/{Element,Group}.java
 *
 * Coordinate system: Y-DOWN, origin at the TOP-LEFT (native web canvas),
 * unlike upstream arc which is y-up. All layout math is identical except the
 * vertical axis direction: "top" alignment = small y, "bottom" = y + height.
 *
 * Actions (arc.scene.actions) are intentionally NOT ported; fade tweens used
 * by Dialog are implemented inline in dialog.ts.
 */ var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/color.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/util/math.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/core.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/batch.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/font.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/input/input.ts [app-client] (ecmascript)");
;
;
;
;
;
;
;
const Touchable = {
    enabled: 'enabled',
    disabled: 'disabled',
    childrenOnly: 'childrenOnly'
};
class SceneEvent {
    type = '';
    targetActor = null;
    listenerActor = null;
    capture = false;
    bubbles = true;
    handled = false;
    stopped = false;
    cancelled = false;
    handle() {
        this.handled = true;
    }
    cancel() {
        this.cancelled = true;
        this.stopped = true;
        this.handled = true;
    }
    stop() {
        this.stopped = true;
    }
}
class InputEvent extends SceneEvent {
    stageX = 0;
    stageY = 0;
    /** coords relative to the element currently handling the event */ x = 0;
    y = 0;
    pointer = -1;
    scrollAmountX = 0;
    scrollAmountY = 0;
    keyCode = null;
    /** alias of keyCode for mouse events (arc reuses keyCode for the button) */ button = null;
    character = '';
    relatedActor = null;
    /** true when produced by Scene.cancelTouchFocus (stageX/Y at MIN_VALUE) */ touchFocusCancel = false;
    isTouchFocusCancel() {
        return this.touchFocusCancel;
    }
    toCoordinates(actor, out) {
        out.set(this.stageX, this.stageY);
        actor.stageToLocalCoordinates(out);
        this.x = out.x;
        this.y = out.y;
        return out;
    }
}
class ChangeEvent extends SceneEvent {
    constructor(){
        super();
        this.type = 'change';
    }
}
class FocusEvent extends SceneEvent {
    focused = false;
    focusType = 'keyboard';
    relatedActor = null;
}
class VisibilityEvent extends SceneEvent {
    hide;
    constructor(hide){
        super();
        this.type = 'visibility';
        this.hide = hide;
    }
}
class SceneResizeEvent extends SceneEvent {
    constructor(){
        super();
        this.type = 'sceneResize';
    }
}
class InputListener {
    static tmp = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"]();
    handle(e) {
        if (!(e instanceof InputEvent)) return false;
        const event = e;
        switch(event.type){
            case 'keyDown':
                return this.keyDown(event, event.keyCode);
            case 'keyUp':
                return this.keyUp(event, event.keyCode);
            case 'keyTyped':
                return this.keyTyped(event, event.character);
        }
        if (event.listenerActor) event.toCoordinates(event.listenerActor, InputListener.tmp);
        else {
            event.x = event.stageX;
            event.y = event.stageY;
        }
        switch(event.type){
            case 'touchDown':
                return this.touchDown(event, event.x, event.y, event.pointer, event.keyCode);
            case 'touchUp':
                this.touchUp(event, event.x, event.y, event.pointer, event.keyCode);
                return true;
            case 'touchDragged':
                this.touchDragged(event, event.x, event.y, event.pointer);
                return true;
            case 'mouseMoved':
                return this.mouseMoved(event, event.x, event.y);
            case 'scrolled':
                return this.scrolled(event, event.x, event.y, event.scrollAmountX, event.scrollAmountY);
            case 'enter':
                this.enter(event, event.x, event.y, event.pointer, event.relatedActor);
                return false;
            case 'exit':
                this.exit(event, event.x, event.y, event.pointer, event.relatedActor);
                return false;
        }
        return false;
    }
    touchDown(_event, _x, _y, _pointer, _button) {
        return false;
    }
    touchUp(_event, _x, _y, _pointer, _button) {}
    touchDragged(_event, _x, _y, _pointer) {}
    mouseMoved(_event, _x, _y) {
        return false;
    }
    enter(_event, _x, _y, _pointer, _fromActor) {}
    exit(_event, _x, _y, _pointer, _toActor) {}
    scrolled(_event, _x, _y, _amountX, _amountY) {
        return false;
    }
    keyDown(_event, _keycode) {
        return false;
    }
    keyUp(_event, _keycode) {
        return false;
    }
    keyTyped(_event, _character) {
        return false;
    }
}
class ClickListener extends InputListener {
    static visualPressedDuration = 0.1;
    /** Global hook run on every click before the listener callback (arc:
   *  Mindustry binds the UI button click sound here — UI.java:149). */ static clicked = ()=>{};
    tapSquareSize = 14;
    touchDownX = -1;
    touchDownY = -1;
    pressedPointer = -1;
    pressedButton = null;
    button = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].mouseLeft;
    pressed = false;
    over = false;
    overAny = false;
    cancelled = false;
    visualPressedTime = 0;
    tapCountInterval = 0.4;
    tapCount = 0;
    lastTapTime = 0;
    touchDown(event, x, y, pointer, button) {
        if (this.pressed) return false;
        if (pointer === 0 && this.button != null && button !== this.button) return false;
        this.pressed = true;
        this.pressedPointer = pointer;
        this.pressedButton = button;
        this.touchDownX = x;
        this.touchDownY = y;
        this.visualPressedTime = Date.now() + ClickListener.visualPressedDuration * 1000;
        return true;
    }
    touchDragged(event, x, y, pointer) {
        if (pointer !== this.pressedPointer || this.cancelled) return;
        this.pressed = this.isOver(event.listenerActor, x, y);
        if (this.pressed && pointer === 0 && this.button != null && __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].input && !__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].input.keyDown(this.button)) this.pressed = false;
        if (!this.pressed) this.invalidateTapSquare();
    }
    touchUp(event, x, y, pointer, button) {
        if (pointer === this.pressedPointer) {
            if (!this.cancelled) {
                let touchUpOver = this.isOver(event.listenerActor, x, y);
                if (touchUpOver && pointer === 0 && this.button != null && button !== this.button) touchUpOver = false;
                if (touchUpOver) {
                    const time = Date.now() / 1000;
                    if (time - this.lastTapTime > this.tapCountInterval) this.tapCount = 0;
                    this.tapCount++;
                    this.lastTapTime = time;
                    ClickListener.clicked();
                    this.clicked(event, x, y);
                }
            }
            this.pressed = false;
            this.pressedPointer = -1;
            this.pressedButton = null;
            this.cancelled = false;
        }
    }
    enter(_event, _x, _y, pointer, _fromActor) {
        if (pointer === -1 && !this.cancelled) this.over = true;
        if (!this.cancelled) this.overAny = true;
    }
    exit(_event, _x, _y, pointer, _toActor) {
        if (pointer === -1 && !this.cancelled) this.over = false;
        if (!this.cancelled) this.overAny = false;
    }
    cancel() {
        if (this.pressedPointer === -1) return;
        this.cancelled = true;
        this.pressed = false;
    }
    clicked(_event, _x, _y) {}
    isOver(element, x, y) {
        if (element == null) return this.over || this.pressed;
        const v = element.localToStageCoordinates(new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](x, y));
        const scene = element.getScene();
        if (!scene) return false;
        const hit = scene.hit(v.x, v.y, true);
        return hit != null && hit.isDescendantOf(element);
    }
    inTapSquare(x, y) {
        if (x === undefined || y === undefined) return this.touchDownX !== -1;
        return (this.touchDownX !== -1 || this.touchDownY !== -1) && Math.abs(x - this.touchDownX) < this.tapSquareSize && Math.abs(y - this.touchDownY) < this.tapSquareSize;
    }
    invalidateTapSquare() {
        this.touchDownX = -1;
        this.touchDownY = -1;
    }
    isPressed() {
        return this.pressed;
    }
    isVisualPressed() {
        if (this.pressed) return true;
        if (this.visualPressedTime <= 0) return false;
        if (this.visualPressedTime > Date.now()) return true;
        this.visualPressedTime = 0;
        return false;
    }
    getTapSquareSize() {
        return this.tapSquareSize;
    }
    setTapSquareSize(halfTapSquareSize) {
        this.tapSquareSize = halfTapSquareSize;
    }
    setTapCountInterval(tapCountInterval) {
        this.tapCountInterval = tapCountInterval;
    }
    getTapCount() {
        return this.tapCount;
    }
    setTapCount(tapCount) {
        this.tapCount = tapCount;
    }
    getPressedButton() {
        return this.pressedButton;
    }
    getPressedPointer() {
        return this.pressedPointer;
    }
    getButton() {
        return this.button;
    }
    setButton(button) {
        this.button = button;
    }
}
class ChangeListener {
    handle(event) {
        if (!(event instanceof ChangeEvent)) return false;
        this.changed(event, event.targetActor);
        return false;
    }
}
class FocusListener {
    handle(event) {
        if (!(event instanceof FocusEvent)) return false;
        const focusEvent = event;
        if (focusEvent.focusType === 'keyboard') this.keyboardFocusChanged(focusEvent, event.targetActor, focusEvent.focused);
        else this.scrollFocusChanged(focusEvent, event.targetActor, focusEvent.focused);
        return false;
    }
    keyboardFocusChanged(_event, _element, _focused) {}
    scrollFocusChanged(_event, _element, _focused) {}
}
class VisibilityListener {
    handle(event) {
        if (event instanceof VisibilityEvent) {
            return event.hide ? this.hidden() : this.shown();
        }
        return false;
    }
    shown() {
        return false;
    }
    hidden() {
        return false;
    }
}
class ResizeListener {
    handle(event) {
        if (event.type === 'sceneResize' || event.type === 'resize') {
            this.resized();
            return false;
        }
        return false;
    }
    resized() {}
}
const elementHooks = {
    createTable: null
};
class Element {
    x = 0;
    y = 0;
    width = 0;
    height = 0;
    color = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"].white.cpy();
    originX = 0;
    originY = 0;
    scaleX = 1;
    scaleY = 1;
    rotation = 0;
    name = null;
    fillParent = false;
    visible = true;
    userObject = null;
    touchable = 'enabled';
    parent = null;
    cullable = true;
    /** simple visibility provider (arc Boolp visibility) */ visibility = null;
    /** dynamic touchability provider (arc Prov<Touchable> touchablility,
   *  evaluated every act() — field name kept 1:1 with arc, sic) */ touchablility = null;
    translation = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"]();
    /** convenience disabled flag (arc uses Disableable; Mindustry reads this) */ disabled = false;
    /** simple tooltip support — Scene renders a label near the cursor */ tooltipText = null;
    /** alpha multiplied into children draws (arc: protected parentAlpha) */ parentAlpha = 1;
    needsLayoutFlag = true;
    layoutEnabledFlag = true;
    updateFn = null;
    /** current stage (arc: protected setScene) */ stageRef = null;
    listeners = [];
    captureListeners = [];
    constructor(){}
    /** Draws the element. Does nothing by default. */ draw(batch) {
        void batch;
        this.validate();
    }
    act(delta) {
        void delta;
        // arc Element.act: touchability provider is re-evaluated every frame,
        // then the update runnable runs.
        if (this.touchablility != null) this.touchable = this.touchablility();
        if (this.updateFn != null) this.updateFn();
    }
    updateVisibility() {
        if (this.visibility != null) this.visible = this.visibility();
    }
    hasMouse() {
        const input = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].input, scene = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].scene;
        if (!input || !scene) return false;
        const e = scene.hit(input.mouseX, input.mouseY, true);
        return e === this || e != null && e.isDescendantOf(this);
    }
    hasKeyboard() {
        const scene = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].scene;
        return scene != null && scene.getKeyboardFocus() === this;
    }
    hasScroll() {
        const scene = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].scene;
        return scene != null && scene.getScrollFocus() === this;
    }
    requestKeyboard() {
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].scene?.setKeyboardFocus(this);
    }
    /** arc: sets scroll focus unconditionally (no null check). */ requestScroll() {
        const scene = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].scene ?? this.getScene();
        scene?.setScrollFocus(this);
    }
    /** Fire an event: capture from root, then target, then bubble to ancestors. Returns cancelled. */ fire(event) {
        event.targetActor = this;
        const ancestors = [];
        let parent = this.parent;
        while(parent != null){
            ancestors.push(parent);
            parent = parent.parent;
        }
        for(let i = ancestors.length - 1; i >= 0; i--){
            ancestors[i].notify(event, true);
            if (event.stopped) return event.cancelled;
        }
        this.notify(event, true);
        if (event.stopped) return event.cancelled;
        this.notify(event, false);
        if (!event.bubbles) return event.cancelled;
        if (event.stopped) return event.cancelled;
        for(let i = 0; i < ancestors.length; i++){
            ancestors[i].notify(event, false);
            if (event.stopped) return event.cancelled;
        }
        return event.cancelled;
    }
    notify(event, capture) {
        if (event.targetActor == null) throw new Error('The event target cannot be null.');
        const list = capture ? this.captureListeners : this.listeners;
        if (list.length === 0) return event.cancelled;
        event.listenerActor = this;
        event.capture = capture;
        // SnapshotSeq semantics: iterate a snapshot so listeners can be removed
        // (or added) during dispatch; removed listeners are skipped.
        for (const listener of list.slice()){
            if (!list.includes(listener)) continue;
            if (listener.handle(event)) {
                event.handle();
                if (event instanceof InputEvent) {
                    const inputEvent = event;
                    if (inputEvent.type === 'touchDown') {
                        this.getScene()?.addTouchFocus(listener, this, inputEvent.targetActor, inputEvent.pointer, inputEvent.keyCode);
                    }
                }
            }
        }
        return event.cancelled;
    }
    /** Deepest visible+touchable element at local coords, or null. */ hit(x, y, touchable) {
        if (touchable && this.touchable !== 'enabled') return null;
        return x >= this.translation.x && x < this.width + this.translation.x && y >= this.translation.y && y < this.height + this.translation.y ? this : null;
    }
    remove() {
        return this.parent != null && this.parent.removeChild(this, true);
    }
    /** Adds a drag listener receiving positive deltas. */ dragged(cons) {
        let lastX = 0, lastY = 0;
        this.addListener(new class extends InputListener {
            touchDown(_event, x, y, _pointer, _button) {
                lastX = x;
                lastY = y;
                return true;
            }
            touchDragged(_event, x, y, _pointer) {
                cons(x - lastX, y - lastY);
                lastX = x;
                lastY = y;
            }
        }());
    }
    scrolled(cons) {
        this.addListener(new class extends InputListener {
            scrolled(_event, _x, _y, _amountX, amountY) {
                cons(amountY);
                return true;
            }
        }());
    }
    addListener(listener) {
        if (!this.listeners.includes(listener)) {
            this.listeners.push(listener);
            return true;
        }
        return false;
    }
    removeListener(listener) {
        const idx = this.listeners.indexOf(listener);
        if (idx === -1) return false;
        this.listeners.splice(idx, 1);
        return true;
    }
    getListeners() {
        return this.listeners;
    }
    addCaptureListener(listener) {
        if (!this.captureListeners.includes(listener)) this.captureListeners.push(listener);
        return true;
    }
    removeCaptureListener(listener) {
        const idx = this.captureListeners.indexOf(listener);
        if (idx === -1) return false;
        this.captureListeners.splice(idx, 1);
        return true;
    }
    getCaptureListeners() {
        return this.captureListeners;
    }
    clearListeners() {
        this.listeners.length = 0;
        this.captureListeners.length = 0;
    }
    clear() {
        this.clearListeners();
    }
    getScene() {
        return this.stageRef;
    }
    /** Called by the framework when this element or any parent is added to a
   * stage. Public for framework use (arc: protected). */ setScene(stage) {
        this.stageRef = stage;
    }
    isDescendantOf(actor) {
        if (actor == null) throw new Error('actor cannot be null.');
        // eslint-disable-next-line @typescript-eslint/no-this-alias -- walker variable
        let parent = this;
        for(;;){
            if (parent == null) return false;
            if (parent === actor) return true;
            parent = parent.parent;
        }
    }
    isAscendantOf(actor) {
        if (actor == null) throw new Error('actor cannot be null.');
        for(;;){
            if (actor == null) return false;
            if (actor === this) return true;
            actor = actor.parent;
        }
    }
    hasParent() {
        return this.parent != null;
    }
    isTouchable() {
        return this.touchable === 'enabled';
    }
    /** X position of the specified alignment (left/center/right edge). */ getX(alignment) {
        let x = this.x;
        if ((alignment & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].right) !== 0) x += this.width;
        else if ((alignment & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left) === 0) x += this.width / 2;
        return x;
    }
    /** Y position of the specified alignment. y-down: top edge is y. */ getY(alignment) {
        let y = this.y;
        if ((alignment & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].bottom) !== 0) y += this.height;
        else if ((alignment & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].top) === 0) y += this.height / 2;
        return y;
    }
    setPosition(x, y, alignment) {
        if (alignment !== undefined) {
            if ((alignment & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].right) !== 0) x -= this.width;
            else if ((alignment & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left) === 0) x -= this.width / 2;
            // y-down: 'top' anchored at y, 'bottom' at y+height
            if ((alignment & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].bottom) !== 0) y -= this.height;
            else if ((alignment & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].top) === 0) y -= this.height / 2;
        }
        this.x = x;
        this.y = y;
    }
    moveBy(x, y) {
        if (x !== 0 || y !== 0) {
            this.x += x;
            this.y += y;
        }
    }
    getWidth() {
        return this.width;
    }
    setWidth(width) {
        if (this.width !== width) {
            this.width = width;
            this.sizeChanged();
        }
    }
    getHeight() {
        return this.height;
    }
    setHeight(height) {
        if (this.height !== height) {
            this.height = height;
            this.sizeChanged();
        }
    }
    /** visual top edge (y-down). */ getTop() {
        return this.y;
    }
    /** visual bottom edge (y-down). */ getBottom() {
        return this.y + this.height;
    }
    getRight() {
        return this.x + this.width;
    }
    sizeChanged() {
        this.invalidate();
    }
    rotationChanged() {}
    setSize(width, height) {
        const h = height === undefined ? width : height;
        if (this.width !== width || this.height !== h) {
            this.width = width;
            this.height = h;
            this.sizeChanged();
        }
    }
    sizeBy(width, height) {
        const h = height ?? width;
        if (width !== 0 || h !== 0) {
            this.width += width;
            this.height += h;
            this.sizeChanged();
        }
    }
    setBounds(x, y, width, height) {
        if (this.x !== x || this.y !== y) {
            this.x = x;
            this.y = y;
        }
        if (this.width !== width || this.height !== height) {
            this.width = width;
            this.height = height;
            this.sizeChanged();
        }
    }
    setOrigin(originXOrAlign, originY) {
        if (originY === undefined) {
            const alignment = originXOrAlign;
            if ((alignment & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left) !== 0) this.originX = 0;
            else if ((alignment & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].right) !== 0) this.originX = this.width;
            else this.originX = this.width / 2;
            // y-down
            if ((alignment & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].top) !== 0) this.originY = 0;
            else if ((alignment & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].bottom) !== 0) this.originY = this.height;
            else this.originY = this.height / 2;
        } else {
            this.originX = originXOrAlign;
            this.originY = originY;
        }
    }
    setScale(scaleX, scaleY) {
        const sy = scaleY ?? scaleX;
        this.scaleX = scaleX;
        this.scaleY = sy;
    }
    scaleBy(scaleX, scaleY) {
        const sy = scaleY ?? scaleX;
        this.scaleX += scaleX;
        this.scaleY += sy;
    }
    getRotation() {
        return this.rotation;
    }
    setRotation(degrees) {
        if (this.rotation !== degrees) {
            this.rotation = degrees;
            this.rotationChanged();
        }
    }
    rotateBy(amountInDegrees) {
        if (amountInDegrees !== 0) {
            this.rotation += amountInDegrees;
            this.rotationChanged();
        }
    }
    setColor(colorOrR, g, b, a) {
        if (typeof colorOrR === 'number') this.color.set(colorOrR, g, b, a);
        else this.color.setc(colorOrR);
    }
    toFront() {
        this.setZIndex(Number.MAX_SAFE_INTEGER);
    }
    toBack() {
        this.setZIndex(0);
    }
    getZIndex() {
        const parent = this.parent;
        if (parent == null) return -1;
        return parent.children.indexOf(this);
    }
    setZIndex(index) {
        if (index < 0) throw new Error('ZIndex cannot be < 0.');
        const parent = this.parent;
        if (parent == null) return;
        const children = parent.children;
        if (children.length === 1) return;
        index = Math.min(index, children.length - 1);
        if (children[index] === this) return;
        const idx = children.indexOf(this);
        if (idx === -1) return;
        children.splice(idx, 1);
        children.splice(index, 0, this);
    }
    clipBegin(x, y, width, height) {
        if (x === undefined || y === undefined || width === undefined || height === undefined) {
            if (this.width <= 0 || this.height <= 0) return false;
            return this.clipRectStage(0, 0, this.width, this.height);
        }
        if (width <= 0 || height <= 0) return false;
        return this.clipRectStage(x, y, width, height);
    }
    /**
   * Pushes a scissor for a local-space rect: both corners are transformed to
   * stage coordinates (so rotation/scale/translation of the element and its
   * ancestors shape the rect — the arc stage.calculateScissors equivalent;
   * the result is an axis-aligned box, valid for unrotated chains).
   */ clipRectStage(x, y, width, height) {
        const p1 = this.localToStageCoordinates(new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](x, y));
        const p2 = this.localToStageCoordinates(new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](x + width, y + height));
        const minX = Math.min(p1.x, p2.x), minY = Math.min(p1.y, p2.y);
        return __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["ScissorStack"].push(minX, minY, Math.abs(p2.x - p1.x), Math.abs(p2.y - p1.y));
    }
    clipEnd() {
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["ScissorStack"].pop();
    }
    screenToLocalCoordinates(screenCoords) {
        const stage = this.getScene();
        if (stage == null) return screenCoords;
        return this.stageToLocalCoordinates(stage.screenToStageCoordinates(screenCoords));
    }
    stageToLocalCoordinates(stageCoords) {
        if (this.parent != null) this.parent.stageToLocalCoordinates(stageCoords);
        this.parentToLocalCoordinates(stageCoords);
        return stageCoords;
    }
    localToStageCoordinates(localCoords) {
        return this.localToAscendantCoordinates(null, localCoords);
    }
    localToParentCoordinates(localCoords) {
        const rotation = -this.rotation;
        const scaleX = this.scaleX, scaleY = this.scaleY;
        const x = this.x + this.translation.x;
        const y = this.y + this.translation.y;
        if (rotation === 0) {
            if (scaleX === 1 && scaleY === 1) {
                localCoords.x += x;
                localCoords.y += y;
            } else {
                const originX = this.originX, originY = this.originY;
                localCoords.x = (localCoords.x - originX) * scaleX + originX + x;
                localCoords.y = (localCoords.y - originY) * scaleY + originY + y;
            }
        } else {
            const radians = rotation * Math.PI / 180;
            const cos = Math.cos(radians), sin = Math.sin(radians);
            const originX = this.originX, originY = this.originY;
            const tox = (localCoords.x - originX) * scaleX;
            const toy = (localCoords.y - originY) * scaleY;
            localCoords.x = tox * cos + toy * sin + originX + x;
            localCoords.y = tox * -sin + toy * cos + originY + y;
        }
        return localCoords;
    }
    localToAscendantCoordinates(ascendant, localCoords) {
        // eslint-disable-next-line @typescript-eslint/no-this-alias -- walker variable
        let actor = this;
        while(actor != null){
            actor.localToParentCoordinates(localCoords);
            actor = actor.parent;
            if (actor === ascendant) break;
        }
        return localCoords;
    }
    parentToLocalCoordinates(parentCoords) {
        const rotation = this.rotation;
        const scaleX = this.scaleX, scaleY = this.scaleY;
        const childX = this.x + this.translation.x;
        const childY = this.y + this.translation.y;
        if (rotation === 0) {
            if (scaleX === 1 && scaleY === 1) {
                parentCoords.x -= childX;
                parentCoords.y -= childY;
            } else {
                const originX = this.originX, originY = this.originY;
                parentCoords.x = (parentCoords.x - childX - originX) / scaleX + originX;
                parentCoords.y = (parentCoords.y - childY - originY) / scaleY + originY;
            }
        } else {
            const radians = rotation * Math.PI / 180;
            const cos = Math.cos(radians), sin = Math.sin(radians);
            const originX = this.originX, originY = this.originY;
            const tox = parentCoords.x - childX - originX;
            const toy = parentCoords.y - childY - originY;
            parentCoords.x = (tox * cos + toy * sin) / scaleX + originX;
            parentCoords.y = (tox * -sin + toy * cos) / scaleY + originY;
        }
        return parentCoords;
    }
    getMinWidth() {
        return this.getPrefWidth();
    }
    getMinHeight() {
        return this.getPrefHeight();
    }
    getPrefWidth() {
        return 0;
    }
    getPrefHeight() {
        return 0;
    }
    getMaxWidth() {
        return 0;
    }
    getMaxHeight() {
        return 0;
    }
    setLayoutEnabled(enabled) {
        this.layoutEnabledFlag = enabled;
        if (enabled) this.invalidateHierarchy();
    }
    /** Lays the element out if invalidated. Called in draw() and by parents. */ validate() {
        if (!this.layoutEnabledFlag) return;
        const parent = this.parent;
        if (this.fillParent && parent != null) {
            this.setSize(parent.getWidth(), parent.getHeight());
        }
        if (!this.needsLayoutFlag) return;
        this.needsLayoutFlag = false;
        this.layout();
    }
    needsLayout() {
        return this.needsLayoutFlag;
    }
    invalidate() {
        this.needsLayoutFlag = true;
    }
    invalidateHierarchy() {
        if (!this.layoutEnabledFlag) return;
        this.invalidate();
        const parent = this.parent;
        if (parent != null) parent.invalidateHierarchy();
    }
    pack() {
        this.setSize(this.getPrefWidth(), this.getPrefHeight());
        this.validate();
    }
    setFillParent(fillParent) {
        this.fillParent = fillParent;
    }
    layout() {}
    keepInStage() {
        const stage = this.getScene();
        if (stage == null) return;
        const parentWidth = stage.getWidth();
        const parentHeight = stage.getHeight();
        // y-down variants of the upstream bounds checks
        if (this.getX(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].right) > parentWidth) this.setPosition(parentWidth, this.getY(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].right), __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].right);
        if (this.getX(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left) < 0) this.setPosition(0, this.getY(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left), __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left);
        if (this.getY(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].bottom) > parentHeight) this.setPosition(this.getX(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].bottom), parentHeight, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].bottom);
        if (this.getY(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].top) < 0) this.setPosition(this.getX(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].top), 0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].top);
    }
    setTranslation(x, y) {
        this.translation.x = x;
        this.translation.y = y;
    }
    keyDown(keyOrCons, l) {
        if (typeof keyOrCons === 'function') {
            const cons = keyOrCons;
            this.addListener(new class extends InputListener {
                keyDown(_event, keycode) {
                    cons(keycode);
                    return true;
                }
            }());
        } else {
            const key = keyOrCons;
            this.keyDown((k)=>{
                if (k === key) l();
            });
        }
    }
    /** Fakes a click event on all ClickListeners. */ fireClick() {
        for (const listener of this.getListeners()){
            if (listener instanceof ClickListener) {
                listener.clicked(new InputEvent(), -1, -1);
            }
        }
    }
    clicked(buttonOrR, r) {
        const button = typeof buttonOrR === 'function' ? null : buttonOrR;
        const run = typeof buttonOrR === 'function' ? buttonOrR : r;
        // eslint-disable-next-line @typescript-eslint/no-this-alias -- captured by the listener below
        const elem = this;
        const click = new class extends ClickListener {
            clicked(_event, _x, _y) {
                if (!isDisabledElem(elem)) run();
            }
        }();
        if (button != null) click.setButton(button);
        this.addListener(click);
        return click;
    }
    /** Adds a touch-down listener. */ tapped(r) {
        const result = new class extends InputListener {
            touchDown(_event, _x, _y, _pointer, _button) {
                r();
                _event.stop();
                return true;
            }
        }();
        this.addListener(result);
        return result;
    }
    hovered(r) {
        this.addListener(new class extends InputListener {
            enter(_event, _x, _y, _pointer, _fromActor) {
                r();
            }
        }());
    }
    exited(r) {
        this.addListener(new class extends InputListener {
            exit(_event, _x, _y, _pointer, _toActor) {
                r();
            }
        }());
    }
    released(r) {
        this.addListener(new class extends InputListener {
            touchDown(_event, _x, _y, _pointer, _button) {
                return true;
            }
            touchUp(_event, _x, _y, _pointer, _button) {
                r();
            }
        }());
    }
    /** Fires a change event on all listeners. */ change() {
        this.fire(new ChangeEvent());
    }
    /** Adds a change listener; skipped when the element is disabled. */ changed(r) {
        // eslint-disable-next-line @typescript-eslint/no-this-alias -- captured by the listener below
        const elem = this;
        this.addListener(new class extends ChangeListener {
            changed(_event, _actor) {
                if (!isDisabledElem(elem)) r();
            }
        }());
    }
    update(r) {
        this.updateFn = r;
        return this;
    }
    /** Sets visibility, optionally via a provider evaluated each frame. */ setVisible(b) {
        if (typeof b === 'boolean') this.visible = b;
        else this.visibility = b;
        return this;
    }
    /** arc-visibleBool alias. */ visibleBool(b) {
        return this.setVisible(b);
    }
    /** Sets a dynamic touchability provider (arc: touchable(Prov<Touchable>)). */ touchability(p) {
        this.touchablility = p;
    }
    tooltip(text) {
        this.tooltipText = text;
        return this;
    }
    toString() {
        return this.name != null ? this.name : this.constructor.name;
    }
}
function isDisabledElem(elem) {
    const d = elem;
    return typeof d.isDisabled === 'function' && d.isDisabled();
}
/** An element that draws a callback rect and fills its parent (Group.fill(rect)). */ class FillElement extends Element {
    rect;
    constructor(rect){
        super(), this.rect = rect;
        this.fillParent = true;
        this.touchable = 'disabled';
    }
    draw(batch) {
        this.rect.draw(batch, 0, 0, this.width, this.height);
    }
}
class Group extends Element {
    children = [];
    transform = false;
    cullingArea = null;
    act(delta) {
        super.act(delta);
        for (const child of this.children.slice()){
            child.updateVisibility();
            if (child.visible) child.act(delta);
        }
    }
    draw(batch) {
        if (this.transform) {
            this.applyTransform(batch);
            this.drawChildren(batch);
            this.resetTransform(batch);
        } else {
            this.drawChildren(batch);
        }
    }
    drawChildren(batch) {
        this.parentAlpha *= this.color.a;
        const cullingArea = this.cullingArea;
        if (this.transform) {
            for (const child of this.children){
                child.parentAlpha = this.parentAlpha;
                if (!child.visible) continue;
                const cx = child.x, cy = child.y;
                child.x += child.translation.x;
                child.y += child.translation.y;
                if (!cullingArea || !child.cullable || this.overlapsCull(cullingArea, child)) child.draw(batch);
                child.x = cx;
                child.y = cy;
            }
        } else {
            // No transform: temporarily move children into this group's parent
            // coordinate space and pretend this group is at the origin (arc trick —
            // keeps localToStage coordinates correct during child.draw()).
            const offsetX = this.x, offsetY = this.y;
            this.x = 0;
            this.y = 0;
            try {
                for (const child of this.children){
                    child.parentAlpha = this.parentAlpha;
                    if (!child.visible) continue;
                    const cx = child.x, cy = child.y;
                    if (!cullingArea || !child.cullable || this.overlapsCull(cullingArea, child)) {
                        child.x = cx + offsetX + child.translation.x;
                        child.y = cy + offsetY + child.translation.y;
                        child.draw(batch);
                        child.x = cx;
                        child.y = cy;
                    }
                }
            } finally{
                this.x = offsetX;
                this.y = offsetY;
            }
        }
    }
    overlapsCull(area, child, offX = 0, offY = 0) {
        return child.x + offX <= area.x + area.width && child.y + offY <= area.y + area.height && child.x + offX + child.width >= area.x && child.y + offY + child.height >= area.y;
    }
    applyTransform(batch) {
        batch.pushTransform();
        batch.translate(this.x + this.originX, this.y + this.originY);
        if (this.rotation !== 0) batch.rotate(this.rotation);
        if (this.scaleX !== 1 || this.scaleY !== 1) batch.scale(this.scaleX, this.scaleY);
        if (this.originX !== 0 || this.originY !== 0) batch.translate(-this.originX, -this.originY);
    }
    resetTransform(batch) {
        batch.popTransform();
    }
    getCullingArea() {
        return this.cullingArea;
    }
    setCullingArea(area) {
        this.cullingArea = area;
    }
    hit(x, y, touchable) {
        if (touchable && this.touchable === 'disabled') return null;
        const point = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"]();
        const cullingArea = this.cullingArea;
        for(let i = this.children.length - 1; i >= 0; i--){
            const child = this.children[i];
            // arc skips culled children during hit testing too (culling rect is
            // tested against the child's translated position — Group.java:198)
            if (!child.visible || child.cullable && cullingArea != null && !this.overlapsCull(cullingArea, child, child.translation.x, child.translation.y)) continue;
            point.set(x, y);
            child.parentToLocalCoordinates(point);
            const hit = child.hit(point.x, point.y, touchable);
            if (hit != null) return hit;
        }
        return super.hit(x, y, touchable);
    }
    /** Called when actors are added to or removed from the group. */ childrenChanged() {}
    /** Recursively iterates through every descendant. */ forEach(cons) {
        for (const e of this.children){
            cons(e);
            if (e instanceof Group) e.forEach(cons);
        }
    }
    /** Adds an element that draws a rect over the whole group. */ fill(rect) {
        const e = new FillElement(rect);
        this.addChild(e);
        return e;
    }
    /** Adds a fill-parent table built by cons. */ fillTable(cons) {
        if (!elementHooks.createTable) throw new Error('Table not loaded yet');
        const table = elementHooks.createTable();
        table.fillParent = true;
        this.addChild(table);
        cons(table);
    }
    /** Adds an actor as a child, removing it from its previous parent. */ addChild(actor) {
        if (actor.parent != null) {
            if (actor.parent === this) return;
            actor.parent.removeChild(actor, false);
        }
        this.children.push(actor);
        actor.parent = this;
        actor.setScene(this.getScene());
        this.childrenChanged();
    }
    addChildAt(index, actor) {
        if (actor.parent != null) {
            if (actor.parent === this) return;
            actor.parent.removeChild(actor, false);
        }
        if (index >= this.children.length) this.children.push(actor);
        else this.children.splice(index, 0, actor);
        actor.parent = this;
        actor.setScene(this.getScene());
        this.childrenChanged();
    }
    addChildBefore(actorBefore, actor) {
        const index = this.children.indexOf(actorBefore);
        if (index === -1) {
            this.addChild(actor);
            return;
        }
        if (actor.parent != null) {
            if (actor.parent === this) return;
            actor.parent.removeChild(actor, false);
        }
        this.children.splice(index, 0, actor);
        actor.parent = this;
        actor.setScene(this.getScene());
        this.childrenChanged();
    }
    addChildAfter(actorAfter, actor) {
        const index = this.children.indexOf(actorAfter);
        if (index === -1 || index === this.children.length - 1) this.addChild(actor);
        else {
            if (actor.parent != null) {
                if (actor.parent === this) return;
                actor.parent.removeChild(actor, false);
            }
            this.children.splice(index + 1, 0, actor);
            actor.parent = this;
            actor.setScene(this.getScene());
        }
        this.childrenChanged();
    }
    removeChild(actor, unfocus) {
        const idx = this.children.indexOf(actor);
        if (idx === -1) return false;
        this.children.splice(idx, 1);
        if (unfocus !== false) {
            const stage = this.getScene();
            if (stage != null) stage.unfocus(actor);
        }
        actor.parent = null;
        actor.setScene(null);
        this.childrenChanged();
        return true;
    }
    clearChildren() {
        const stage = this.getScene();
        for (const child of this.children){
            if (stage != null) stage.unfocus(child);
            child.setScene(null);
            child.parent = null;
        }
        this.children.length = 0;
        this.childrenChanged();
    }
    clear() {
        super.clear();
        this.clearChildren();
    }
    /** First (recursive) descendant with the given name. */ find(name) {
        for (const child of this.children){
            if (name === child.name) return child;
        }
        for (const child of this.children){
            if (child instanceof Group) {
                const actor = child.find(name);
                if (actor != null) return actor;
            }
        }
        return null;
    }
    findVisible(name) {
        for (const child of this.children){
            if (name === child.name && child.visible) return child;
        }
        for (const child of this.children){
            if (child instanceof Group && child.visible) {
                const actor = child.findVisible(name);
                if (actor != null) return actor;
            }
        }
        return null;
    }
    findBy(pred) {
        for (const child of this.children){
            if (pred(child)) return child;
        }
        for (const child of this.children){
            if (child instanceof Group) {
                const actor = child.findBy(pred);
                if (actor != null) return actor;
            }
        }
        return null;
    }
    setScene(stage) {
        super.setScene(stage);
        for (const child of this.children)child.setScene(stage);
    }
    swapActor(first, second) {
        if (typeof first === 'number' && typeof second === 'number') {
            const maxIndex = this.children.length;
            if (first < 0 || first >= maxIndex || second < 0 || second >= maxIndex) return false;
            const t = this.children[first];
            this.children[first] = this.children[second];
            this.children[second] = t;
            return true;
        }
        if (typeof first !== 'number' && typeof second !== 'number') {
            const fi = this.children.indexOf(first), si = this.children.indexOf(second);
            if (fi === -1 || si === -1) return false;
            return this.swapActor(fi, si);
        }
        return false;
    }
    getChildren() {
        return this.children;
    }
    hasChildren() {
        return this.children.length > 0;
    }
    isTransform() {
        return this.transform;
    }
    setTransform(transform) {
        this.transform = transform;
    }
    localToDescendantCoordinates(descendant, localCoords) {
        const parent = descendant.parent;
        if (parent == null) throw new Error('Child is not a descendant.');
        if (parent !== this) this.localToDescendantCoordinates(parent, localCoords);
        descendant.parentToLocalCoordinates(localCoords);
        return localCoords;
    }
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/scene/table.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Cell",
    ()=>Cell,
    "Spacer",
    ()=>Spacer,
    "Stack",
    ()=>Stack,
    "Table",
    ()=>Table,
    "WidgetGroup",
    ()=>WidgetGroup,
    "widgetRegistry",
    ()=>widgetRegistry
]);
/**
 * Table + Cell — the heart of Mindustry UI.
 * Source: arc/arc-core/src/arc/scene/ui/layout/{Table,Cell,WidgetGroup,Stack}.java
 *
 * The two-pass layout algorithm is ported verbatim:
 *  1. computeSize(): per-column/row min+pref sizes from cell constraints
 *     (pref clamped to [min,max], colspan distribution, uniform sizing).
 *  2. layoutImpl(): columns/rows are sized between min and pref weighted by
 *     (pref-min) "grow"; extra space goes to expand-ed columns; cells are
 *     positioned with pad/space and aligned inside their box; fill() expands
 *     the element to the cell box.
 *
 * Coordinate system: y-down. Upstream arc computes elementY from the table
 * top and then flips (height - y - h) into its y-up space; here elementY is
 * used directly as the y-down position.
 */ var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__ = __turbopack_context__.i("[project]/src/game/arc/scene/element.ts [app-client] (ecmascript) <locals>");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/font.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/core.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/batch.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/util/math.ts [app-client] (ecmascript)");
;
;
;
;
const unset = Number.NEGATIVE_INFINITY;
const widgetRegistry = {
    label: null,
    image: null
};
class Cell {
    static defaultsInstance = null;
    static creating = false;
    static unset = unset;
    // constraint fields (@internal — Table reads/writes during layout)
    minWidthV = unset;
    minHeightV = unset;
    maxWidthV = unset;
    maxHeightV = unset;
    padTopV = 0;
    padLeftV = 0;
    padBottomV = 0;
    padRightV = 0;
    /** extra outer spacing (libgdx TableLayout compat; arc has none) */ spaceTopV = 0;
    spaceLeftV = 0;
    spaceBottomV = 0;
    spaceRightV = 0;
    fillXV = 0;
    fillYV = 0;
    alignV = 0;
    expandXV = 0;
    expandYV = 0;
    colspanV = 1;
    uniformXV = false;
    uniformYV = false;
    element = null;
    elementX = 0;
    elementY = 0;
    elementWidth = 0;
    elementHeight = 0;
    endRow = false;
    column = 0;
    /** row index of this cell (arc Cell has a package-private `row` field;
   *  renamed because `row()` is the public method) */ rowIndex = 0;
    cellAboveIndex = -1;
    computedPadTop = 0;
    computedPadLeft = 0;
    computedPadBottom = 0;
    computedPadRight = 0;
    table = null;
    constructor(table = null){
        this.table = table;
        const defaults = Cell.defaults();
        if (defaults != null && defaults !== this) this.set(defaults);
    }
    /** Global defaults applied to every new cell (Cell.defaults() in arc). */ static defaults() {
        if (Cell.defaultsInstance == null && !Cell.creating) {
            Cell.creating = true;
            const d = new Cell(null);
            Cell.creating = false;
            d.minWidthV = unset;
            d.minHeightV = unset;
            d.maxWidthV = unset;
            d.maxHeightV = unset;
            d.padTopV = 0;
            d.padLeftV = 0;
            d.padBottomV = 0;
            d.padRightV = 0;
            d.spaceTopV = 0;
            d.spaceLeftV = 0;
            d.spaceBottomV = 0;
            d.spaceRightV = 0;
            d.fillXV = 0;
            d.fillYV = 0;
            d.alignV = 0;
            d.expandXV = 0;
            d.expandYV = 0;
            d.colspanV = 1;
            d.uniformXV = false;
            d.uniformYV = false;
            Cell.defaultsInstance = d;
        }
        return Cell.defaultsInstance;
    }
    setLayout(table) {
        this.table = table;
    }
    /** Sets the element in this cell, adding it to the table. */ setElement(newElement) {
        if (this.element !== newElement) {
            if (this.element != null) this.element.remove();
            this.element = newElement;
            if (newElement != null) this.table?.addChild(newElement);
        }
        return this;
    }
    clearElement() {
        return this.setElement(null);
    }
    with(c) {
        c(this.element);
        return this;
    }
    self(c) {
        c(this);
        return this;
    }
    get() {
        return this.element;
    }
    hasElement() {
        return this.element != null;
    }
    prefWidth() {
        return this.element == null ? 0 : this.element.getPrefWidth();
    }
    prefHeight() {
        return this.element == null ? 0 : this.element.getPrefHeight();
    }
    tooltip(text) {
        this.element?.tooltip(text);
        return this;
    }
    size(width, height) {
        if (height === undefined) {
            this.minWidthV = this.minHeightV = this.maxWidthV = this.maxHeightV = this.scl(width);
        } else {
            this.minWidthV = this.maxWidthV = this.scl(width);
            this.minHeightV = this.maxHeightV = this.scl(height);
        }
        return this;
    }
    name(name) {
        this.get().name = name;
        return this;
    }
    update(updater) {
        const t = this.get();
        if (t) t.update(()=>updater(t));
        return this;
    }
    /** dynamic or static disabled state (buttons / disableables). */ disabled(disabled) {
        const el = this.get();
        if (el != null && typeof el.setDisabled === 'function') {
            if (typeof disabled === 'boolean') el.setDisabled(disabled);
            else {
                const t = this.get();
                this.get().update(()=>el.setDisabled(disabled(t)));
            }
        }
        return this;
    }
    scrollX(allowScrollX) {
        const el = this.element;
        el?.setScrollingDisabledX?.(!allowScrollX);
        return this;
    }
    scrollY(allowScrollY) {
        const el = this.element;
        el?.setScrollingDisabledY?.(!allowScrollY);
        return this;
    }
    touchable(touchable) {
        this.get().touchable = touchable;
        return this;
    }
    visible(visible) {
        this.get().setVisible(visible);
        return this;
    }
    scaling(scaling) {
        const el = this.element;
        el?.setScaling?.(scaling);
        return this;
    }
    valid(validator) {
        const el = this.element;
        el?.setValidator?.(validator);
        return this;
    }
    maxTextLength(length) {
        const el = this.element;
        el?.setMaxLength?.(length);
        return this;
    }
    wrap(wrapFit = false) {
        const el = this.element;
        el?.setWrap?.(true, wrapFit);
        return this;
    }
    ellipsis(ellipsis) {
        const el = this.element;
        el?.setEllipsis?.(ellipsis);
        return this;
    }
    labelAlign(label, line) {
        const el = this.element;
        el?.setAlignment?.(label, line ?? label);
        return this;
    }
    group(group) {
        const el = this.element;
        if (el != null && typeof el.setChecked === 'function') group.add(el);
        return this;
    }
    wrapLabel(toggle) {
        const el = this.element;
        el?.getLabel?.().setWrap(toggle);
        return this;
    }
    checked(toggle) {
        const el = this.get();
        if (el != null && typeof el.setChecked === 'function') {
            if (typeof toggle === 'boolean') el.setChecked(toggle);
            else {
                const t = this.get();
                this.get().update(()=>el.setChecked(toggle(t)));
            }
        }
        return this;
    }
    fontScale(scale) {
        const el = this.element;
        el?.setFontScale?.(scale);
        return this;
    }
    color(color) {
        this.get().setColor(color);
        return this;
    }
    margin(margin) {
        const el = this.get();
        if (el instanceof Table) el.margin(margin);
        return this;
    }
    marginTop(margin) {
        const el = this.get();
        if (el instanceof Table) el.marginTop(margin);
        return this;
    }
    marginBottom(margin) {
        const el = this.get();
        if (el instanceof Table) el.marginBottom(margin);
        return this;
    }
    marginLeft(margin) {
        const el = this.get();
        if (el instanceof Table) el.marginLeft(margin);
        return this;
    }
    marginRight(margin) {
        const el = this.get();
        if (el instanceof Table) el.marginRight(margin);
        return this;
    }
    width(width) {
        this.minWidthV = this.maxWidthV = this.scl(width);
        return this;
    }
    height(height) {
        this.minHeightV = this.maxHeightV = this.scl(height);
        return this;
    }
    minSize(width, height) {
        if (height === undefined) {
            this.minWidthV = this.minHeightV = this.scl(width);
        } else {
            this.minWidthV = this.scl(width);
            this.minHeightV = this.scl(height);
        }
        return this;
    }
    minWidth(minWidth) {
        if (minWidth === undefined) return this.minWidthV === unset ? this.element == null ? 0 : this.element.getMinWidth() : this.minWidthV;
        this.minWidthV = this.scl(minWidth);
        return this;
    }
    minHeight(minHeight) {
        if (minHeight === undefined) return this.minHeightV === unset ? this.element == null ? 0 : this.element.getMinHeight() : this.minHeightV;
        this.minHeightV = this.scl(minHeight);
        return this;
    }
    maxWidth(maxWidth) {
        if (maxWidth === undefined) return this.maxWidthV === unset ? this.element == null ? 0 : this.element.getMaxWidth() : this.maxWidthV;
        this.maxWidthV = this.scl(maxWidth);
        return this;
    }
    maxHeight(maxHeight) {
        if (maxHeight === undefined) return this.maxHeightV === unset ? this.element == null ? 0 : this.element.getMaxHeight() : this.maxHeightV;
        this.maxHeightV = this.scl(maxHeight);
        return this;
    }
    maxSize(width, height) {
        if (height === undefined) {
            this.maxWidthV = this.maxHeightV = this.scl(width);
        } else {
            this.maxWidthV = this.scl(width);
            this.maxHeightV = this.scl(height);
        }
        return this;
    }
    pad(top, left, bottom, right) {
        if (left === undefined || bottom === undefined || right === undefined) {
            this.padTopV = this.padLeftV = this.padBottomV = this.padRightV = this.scl(top);
        } else {
            this.padTopV = this.scl(top);
            this.padLeftV = this.scl(left);
            this.padBottomV = this.scl(bottom);
            this.padRightV = this.scl(right);
        }
        return this;
    }
    padTop(padTop) {
        this.padTopV = this.scl(padTop);
        return this;
    }
    padLeft(padLeft) {
        this.padLeftV = this.scl(padLeft);
        return this;
    }
    padBottom(padBottom) {
        this.padBottomV = this.scl(padBottom);
        return this;
    }
    padRight(padRight) {
        this.padRightV = this.scl(padRight);
        return this;
    }
    space(top, left, bottom, right) {
        if (left === undefined || bottom === undefined || right === undefined) {
            this.spaceTopV = this.spaceLeftV = this.spaceBottomV = this.spaceRightV = this.scl(top);
        } else {
            this.spaceTopV = this.scl(top);
            this.spaceLeftV = this.scl(left);
            this.spaceBottomV = this.scl(bottom);
            this.spaceRightV = this.scl(right);
        }
        return this;
    }
    spaceTop(v) {
        this.spaceTopV = this.scl(v);
        return this;
    }
    spaceLeft(v) {
        this.spaceLeftV = this.scl(v);
        return this;
    }
    spaceBottom(v) {
        this.spaceBottomV = this.scl(v);
        return this;
    }
    spaceRight(v) {
        this.spaceRightV = this.scl(v);
        return this;
    }
    fill(x, y) {
        if (x === undefined) {
            this.fillXV = 1;
            this.fillYV = 1;
        } else if (typeof x === 'boolean' && y === undefined) {
            this.fillXV = x ? 1 : 0;
            this.fillYV = x ? 1 : 0;
        } else {
            this.fillXV = typeof x === 'boolean' ? x ? 1 : 0 : x;
            this.fillYV = typeof y === 'boolean' ? y ? 1 : 0 : y ?? 0;
        }
        return this;
    }
    fillX() {
        this.fillXV = 1;
        return this;
    }
    fillY() {
        this.fillYV = 1;
        return this;
    }
    align(align) {
        this.alignV = align;
        return this;
    }
    center() {
        this.alignV = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].center;
        return this;
    }
    top() {
        this.alignV = (this.alignV | __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].top) & ~__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].bottom;
        return this;
    }
    left() {
        this.alignV = (this.alignV | __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left) & ~__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].right;
        return this;
    }
    bottom() {
        this.alignV = (this.alignV | __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].bottom) & ~__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].top;
        return this;
    }
    right() {
        this.alignV = (this.alignV | __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].right) & ~__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left;
        return this;
    }
    grow() {
        this.expandXV = 1;
        this.expandYV = 1;
        this.fillXV = 1;
        this.fillYV = 1;
        return this;
    }
    growX() {
        this.expandXV = 1;
        this.fillXV = 1;
        return this;
    }
    growY() {
        this.expandYV = 1;
        this.fillYV = 1;
        return this;
    }
    expand(x, y) {
        if (x === undefined && y === undefined) {
            this.expandXV = 1;
            this.expandYV = 1;
        } else {
            this.expandXV = typeof x === 'boolean' ? x ? 1 : 0 : x ?? 0;
            this.expandYV = typeof y === 'boolean' ? y ? 1 : 0 : y ?? 0;
        }
        return this;
    }
    expandX() {
        this.expandXV = 1;
        return this;
    }
    expandY() {
        this.expandYV = 1;
        return this;
    }
    colspan(colspan) {
        this.colspanV = colspan;
        return this;
    }
    uniform(x, y) {
        if (x === undefined && y === undefined) {
            this.uniformXV = true;
            this.uniformYV = true;
        } else {
            this.uniformXV = x ?? false;
            this.uniformYV = y ?? false;
        }
        return this;
    }
    uniformX() {
        this.uniformXV = true;
        return this;
    }
    uniformY() {
        this.uniformYV = true;
        return this;
    }
    setBounds(x, y, width, height) {
        this.elementX = x;
        this.elementY = y;
        this.elementWidth = width;
        this.elementHeight = height;
    }
    getActorX() {
        return this.elementX;
    }
    getActorY() {
        return this.elementY;
    }
    getActorWidth() {
        return this.elementWidth;
    }
    getActorHeight() {
        return this.elementHeight;
    }
    isEndRow() {
        return this.endRow;
    }
    row() {
        this.table?.row();
    }
    getTable() {
        return this.table;
    }
    /** Sets all constraint fields to their defaults. */ clear() {
        this.minWidthV = unset;
        this.minHeightV = unset;
        this.maxWidthV = unset;
        this.maxHeightV = unset;
        this.padTopV = 0;
        this.padLeftV = 0;
        this.padBottomV = 0;
        this.padRightV = 0;
        this.spaceTopV = 0;
        this.spaceLeftV = 0;
        this.spaceBottomV = 0;
        this.spaceRightV = 0;
        this.fillXV = 0;
        this.fillYV = 0;
        this.alignV = 0;
        this.expandXV = 0;
        this.expandYV = 0;
        this.colspanV = 1;
        this.uniformXV = false;
        this.uniformYV = false;
    }
    scl(value) {
        return __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Scl"].sclx(value);
    }
    set(cell) {
        this.minWidthV = cell.minWidthV;
        this.minHeightV = cell.minHeightV;
        this.maxWidthV = cell.maxWidthV;
        this.maxHeightV = cell.maxHeightV;
        this.padTopV = cell.padTopV;
        this.padLeftV = cell.padLeftV;
        this.padBottomV = cell.padBottomV;
        this.padRightV = cell.padRightV;
        this.spaceTopV = cell.spaceTopV;
        this.spaceLeftV = cell.spaceLeftV;
        this.spaceBottomV = cell.spaceBottomV;
        this.spaceRightV = cell.spaceRightV;
        this.fillXV = cell.fillXV;
        this.fillYV = cell.fillYV;
        this.alignV = cell.alignV;
        this.expandXV = cell.expandXV;
        this.expandYV = cell.expandYV;
        this.colspanV = cell.colspanV;
        this.uniformXV = cell.uniformXV;
        this.uniformYV = cell.uniformYV;
        return this;
    }
    toString() {
        return this.element != null ? this.element.toString() : 'Cell';
    }
}
class WidgetGroup extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["Group"] {
    getMinWidth() {
        return this.getPrefWidth();
    }
    getMinHeight() {
        return this.getPrefHeight();
    }
    /**
   * arc: guard, set the flag, then recurse over children (children invalidate
   * themselves when re-enabled — plain Element.setLayoutEnabled does that).
   * Uses the Element-level flag so validate() honors it (1:1 with the single
   * `layoutEnabled` field in Java).
   */ setLayoutEnabled(enabled) {
        if (this.layoutEnabledFlag === enabled) return;
        this.layoutEnabledFlag = enabled;
        if (enabled) this.invalidateHierarchy(); // arc Element.setLayoutEnabled
        for (const child of this.children)child.setLayoutEnabled(enabled);
    }
    isLayoutEnabled() {
        return this.layoutEnabledFlag;
    }
    childrenChanged() {
        this.invalidateHierarchy();
    }
    sizeChanged() {
        this.invalidate();
    }
    pack() {
        this.setSize(this.getPrefWidth(), this.getPrefHeight());
        this.validate();
        if (this.needsLayout()) {
            this.setSize(this.getPrefWidth(), this.getPrefHeight());
            this.validate();
        }
    }
    draw(batch) {
        this.validate();
        super.draw(batch);
    }
}
class Stack extends WidgetGroup {
    constructor(...actors){
        super();
        for (const a of actors)this.addChild(a);
    }
    /** arc Stack.add(actor) — adds and invalidates. */ add(actor) {
        this.addChild(actor);
        this.invalidate();
    }
    addChild(actor) {
        super.addChild(actor);
        this.invalidate();
    }
    layout() {
        for (const child of this.children){
            child.setBounds(0, 0, this.getWidth(), this.getHeight());
            if (child instanceof WidgetGroup) child.validate();
        }
    }
    getMinWidth() {
        let w = 0;
        for (const child of this.children)w = Math.max(w, child.getMinWidth());
        return w;
    }
    getMinHeight() {
        let h = 0;
        for (const child of this.children)h = Math.max(h, child.getMinHeight());
        return h;
    }
    getPrefWidth() {
        let w = 0;
        for (const child of this.children)w = Math.max(w, child.getPrefWidth());
        return w;
    }
    getPrefHeight() {
        let h = 0;
        for (const child of this.children)h = Math.max(h, child.getPrefHeight());
        return h;
    }
}
class Spacer extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["Element"] {
    widthProv;
    heightProv;
    constructor(widthProv, heightProv){
        super(), this.widthProv = widthProv, this.heightProv = heightProv;
    }
    getPrefWidth() {
        return this.widthProv();
    }
    getPrefHeight() {
        return this.heightProv();
    }
}
class Table extends WidgetGroup {
    /** Default background applied to every new Table. */ static defaultBackground = null;
    cells = [];
    cellDefaults;
    marginTopV = unset;
    marginLeftV = unset;
    marginBotV = unset;
    marginRightV = unset;
    /** alignment of the logical table within the actor (field; use align()) */ alignV = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].center;
    backgroundD = null;
    round = true;
    columns = 0;
    rows = 0;
    implicitEndRow = false;
    rowDefaults = null;
    sizeInvalid = true;
    columnMinWidth = [];
    rowMinHeight = [];
    columnPrefWidth = [];
    rowPrefHeight = [];
    tableMinWidth = 0;
    tableMinHeight = 0;
    tablePrefWidth = 0;
    tablePrefHeight = 0;
    columnWidth = [];
    rowHeight = [];
    expandWidth = [];
    expandHeight = [];
    clip = false;
    constructor(background){
        super();
        this.touchable = 'childrenOnly';
        this.cellDefaults = new Cell(this);
        if (typeof background === 'function') {
            background(this);
        } else if (background) {
            this.background(background);
        } else if (Table.defaultBackground != null) {
            this.background(Table.defaultBackground);
        }
    }
    /** Adds and fills a new table within this one (arc Table.fill()). */ fillNew() {
        const table = new Table();
        table.setFillParent(true);
        this.add(table);
        return table;
    }
    draw(batch) {
        this.validate();
        if (this.isTransform()) {
            // arc Table.draw transform branch: children are drawn in this table's
            // local space under a pushed batch transform; the background is drawn
            // at the local origin.
            this.applyTransform(batch);
            this.drawBackground(batch, 0, 0);
            if (this.clip) {
                const padLeft = this.getMarginLeft();
                const padTop = this.getMarginTop();
                const w = this.getWidth() - padLeft - this.getMarginRight();
                const h = this.getHeight() - padTop - this.getMarginBottom();
                if (this.clipBegin(padLeft, padTop, w, h)) {
                    this.drawChildren(batch);
                    this.clipEnd();
                }
            } else {
                this.drawChildren(batch);
            }
            this.resetTransform(batch);
        } else {
            this.drawBackground(batch, this.x, this.y);
            this.drawChildren(batch);
        }
    }
    drawBackground(batch, x, y) {
        if (this.backgroundD == null) return;
        const prev = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].getColor();
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(this.color.r, this.color.g, this.color.b, this.color.a * this.parentAlpha);
        this.backgroundD.draw(batch, x, y, this.width, this.height);
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(prev);
    }
    background(d) {
        this.setBackground(d);
        return this;
    }
    getBackground() {
        return this.backgroundD;
    }
    setBackground(background) {
        if (this.backgroundD === background) return;
        const padTopOld = this.getMarginTop(), padLeftOld = this.getMarginLeft(), padBottomOld = this.getMarginBottom(), padRightOld = this.getMarginRight();
        this.backgroundD = background;
        const padTopNew = this.getMarginTop(), padLeftNew = this.getMarginLeft(), padBottomNew = this.getMarginBottom(), padRightNew = this.getMarginRight();
        if (padTopOld + padBottomOld !== padTopNew + padBottomNew || padLeftOld + padRightOld !== padLeftNew + padRightNew) {
            this.invalidateHierarchy();
        } else if (padTopOld !== padTopNew || padLeftOld !== padLeftNew || padBottomOld !== padBottomNew || padRightOld !== padRightNew) {
            this.invalidate();
        }
    }
    hit(x, y, touchable) {
        if (this.clip) {
            if (touchable && this.touchable === 'disabled') return null;
            if (x < 0 || x >= this.getWidth() || y < 0 || y >= this.getHeight()) return null;
        }
        return super.hit(x, y, touchable);
    }
    getClip() {
        return this.clip;
    }
    /**
   * Causes the contents to be clipped if they exceed the table element's
   * bounds. Enabling clipping sets transform to true (arc: setClip also
   * calls setTransform(enabled)).
   */ setClip(enabled) {
        this.clip = enabled;
        this.setTransform(enabled);
        this.invalidate();
    }
    invalidate() {
        this.sizeInvalid = true;
        super.invalidate();
    }
    add(...args) {
        let last = null;
        if (args.length === 0) args = [
            null
        ];
        for (const arg of args){
            let element = null;
            if (arg == null) {
                element = null;
            } else if (typeof arg === 'string') {
                element = widgetRegistry.label ? widgetRegistry.label(arg) : null;
            } else if (typeof arg === 'function') {
                const t = new Table();
                arg(t);
                element = t;
            } else if (arg instanceof __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["Element"]) {
                element = arg;
            } else {
                element = widgetRegistry.image ? widgetRegistry.image(arg) : null;
            }
            last = this.addCellInternal(element);
        }
        return last;
    }
    addCellInternal(element) {
        const cell = new Cell(this);
        cell.element = element;
        // The row was ended for layout, not by the user, so revert it.
        if (this.implicitEndRow) {
            this.implicitEndRow = false;
            this.rows--;
            this.cells[this.cells.length - 1].endRow = false;
        }
        const cellCount = this.cells.length;
        if (cellCount > 0) {
            const lastCell = this.cells[cellCount - 1];
            if (!lastCell.endRow) {
                cell.column = lastCell.column + lastCell.colspanV;
                cell.rowIndex = lastCell.rowIndex;
            } else {
                cell.column = 0;
                cell.rowIndex = lastCell.rowIndex + 1;
            }
            // Set the index of the cell above.
            if (cell.rowIndex > 0) {
                outer: for(let i = cellCount - 1; i >= 0; i--){
                    const other = this.cells[i];
                    for(let column = other.column, nn = column + other.colspanV; column < nn; column++){
                        if (column === cell.column) {
                            cell.cellAboveIndex = i;
                            break outer;
                        }
                    }
                }
            }
        } else {
            cell.column = 0;
            cell.rowIndex = 0;
        }
        this.cells.push(cell);
        // NOTE (1:1 with arc): row() creates rowDefaults but arc's add() never
        // applies them — applying them here would clobber table defaults() for
        // every cell after a row() (verified against Table.java: rowDefaults is
        // only freed/reassigned in row()/clearChildren()).
        cell.set(this.cellDefaults);
        if (element != null) this.addChild(element);
        return cell;
    }
    table(backgroundOrCons, cons) {
        let bg = null;
        let c;
        if (typeof backgroundOrCons === 'function') c = backgroundOrCons;
        else if (backgroundOrCons != null) bg = backgroundOrCons;
        if (cons != null) c = cons;
        const t = new Table(bg);
        if (c != null) c(t);
        return this.add(t);
    }
    /** Adds a cell with a label built by the provider, refreshed every frame. */ label(textProv) {
        const cell = this.add('');
        const setText = (l, t)=>l.setText(t);
        setText(cell.get(), textProv());
        cell.get().update(()=>setText(cell.get(), textProv()));
        return cell;
    }
    labelWrap(text) {
        const cell = this.add(text);
        cell.get().setWrap(true);
        return cell;
    }
    /** Adds a cell without an element (arc add()). */ addEmpty() {
        return this.add(null);
    }
    /** Adds cells wrapping elements in a Stack. */ stack(...elements) {
        const stack = new Stack();
        for (const e of elements){
            if (e != null) stack.addChild(e);
        }
        return this.add(stack);
    }
    spacer(width, height) {
        return this.add(new Spacer(()=>width, ()=>height));
    }
    spacerX(width) {
        return this.add(new Spacer(()=>width, ()=>0));
    }
    spacerY(height) {
        return this.add(new Spacer(()=>0, ()=>height));
    }
    /** Adds a cell that draws a custom rect (arc Table.rect). */ rect(draw) {
        class RectElement extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["Element"] {
            draw(batch) {
                draw(batch, this.x, this.y, this.getWidth(), this.getHeight());
            }
        }
        return this.add(new RectElement());
    }
    removeChild(actor, unfocus) {
        if (!super.removeChild(actor, unfocus !== false)) return false;
        const cell = this.getCell(actor);
        if (cell != null) cell.element = null;
        return true;
    }
    /** Removes all actors and cells from the table. */ clearChildren() {
        for(let i = this.cells.length - 1; i >= 0; i--){
            const cell = this.cells[i];
            if (cell.element != null) cell.element.remove();
        }
        this.cells.length = 0;
        this.rows = 0;
        this.columns = 0;
        this.rowDefaults = null;
        this.implicitEndRow = false;
        super.clearChildren();
    }
    /** Removes everything and resets all table/cell defaults. */ reset() {
        this.clearChildren();
        this.marginTopV = unset;
        this.marginLeftV = unset;
        this.marginBotV = unset;
        this.marginRightV = unset;
        this.alignV = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].center;
        this.cellDefaults.clear();
    }
    /** Indicates subsequent cells go on a new row. */ row() {
        if (this.cells.length > 0) {
            if (!this.implicitEndRow) this.endRow();
            this.invalidate();
        }
        this.implicitEndRow = false;
        this.rowDefaults = new Cell(null);
        this.rowDefaults.clear();
        return this;
    }
    endRow() {
        let rowColumns = 0;
        for(let i = this.cells.length - 1; i >= 0; i--){
            const cell = this.cells[i];
            if (cell.endRow) break;
            rowColumns += cell.colspanV;
        }
        this.columns = Math.max(this.columns, rowColumns);
        this.rows++;
        this.cells[this.cells.length - 1].endRow = true;
    }
    /** Cell for the specified element, or null. */ getCell(actor) {
        for (const c of this.cells){
            if (c.element === actor) return c;
        }
        return null;
    }
    getCells() {
        return this.cells;
    }
    getPrefWidth() {
        if (this.sizeInvalid) this.computeSize();
        const width = this.tablePrefWidth;
        if (this.backgroundD != null) return Math.max(width, this.backgroundD.getMinWidth());
        return width;
    }
    getPrefHeight() {
        if (this.sizeInvalid) this.computeSize();
        const height = this.tablePrefHeight;
        if (this.backgroundD != null) return Math.max(height, this.backgroundD.getMinHeight());
        return height;
    }
    getMinWidth() {
        if (this.sizeInvalid) this.computeSize();
        return this.tableMinWidth;
    }
    getMinHeight() {
        if (this.sizeInvalid) this.computeSize();
        return this.tableMinHeight;
    }
    /** The cell values used as defaults for all cells. */ defaults() {
        return this.cellDefaults;
    }
    margin(top, left, bottom, right) {
        if (left === undefined || bottom === undefined || right === undefined) {
            this.marginTopV = this.marginLeftV = this.marginBotV = this.marginRightV = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Scl"].sclx(top);
        } else {
            this.marginTopV = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Scl"].sclx(top);
            this.marginLeftV = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Scl"].sclx(left);
            this.marginBotV = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Scl"].sclx(bottom);
            this.marginRightV = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Scl"].sclx(right);
        }
        this.sizeInvalid = true;
        return this;
    }
    marginTop(padTop) {
        this.marginTopV = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Scl"].sclx(padTop);
        this.sizeInvalid = true;
        return this;
    }
    marginLeft(padLeft) {
        this.marginLeftV = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Scl"].sclx(padLeft);
        this.sizeInvalid = true;
        return this;
    }
    marginBottom(padBottom) {
        this.marginBotV = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Scl"].sclx(padBottom);
        this.sizeInvalid = true;
        return this;
    }
    marginRight(padRight) {
        this.marginRightV = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Scl"].sclx(padRight);
        this.sizeInvalid = true;
        return this;
    }
    /** table-level padding aliases (arc margin; Mindustry also calls pad) */ pad(pad) {
        return this.margin(pad);
    }
    padTop(v) {
        return this.marginTop(v);
    }
    padBottom(v) {
        return this.marginBottom(v);
    }
    padLeft(v) {
        return this.marginLeft(v);
    }
    padRight(v) {
        return this.marginRight(v);
    }
    /** Alignment of the logical table within the actor. */ align(align) {
        this.alignV = align;
        return this;
    }
    center() {
        this.alignV = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].center;
        return this;
    }
    top() {
        this.alignV |= __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].top;
        this.alignV &= ~__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].bottom;
        return this;
    }
    left() {
        this.alignV |= __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left;
        this.alignV &= ~__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].right;
        return this;
    }
    bottom() {
        this.alignV |= __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].bottom;
        this.alignV &= ~__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].top;
        return this;
    }
    right() {
        this.alignV |= __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].right;
        this.alignV &= ~__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left;
        return this;
    }
    getMarginTop() {
        return this.marginTopV !== unset ? this.marginTopV : this.backgroundD == null ? 0 : this.backgroundD.getTopHeight();
    }
    getMarginLeft() {
        return this.marginLeftV !== unset ? this.marginLeftV : this.backgroundD == null ? 0 : this.backgroundD.getLeftWidth();
    }
    getMarginBottom() {
        return this.marginBotV !== unset ? this.marginBotV : this.backgroundD == null ? 0 : this.backgroundD.getBottomHeight();
    }
    getMarginRight() {
        return this.marginRightV !== unset ? this.marginRightV : this.backgroundD == null ? 0 : this.backgroundD.getRightWidth();
    }
    getAlign() {
        return this.alignV;
    }
    /** Row index for the y coordinate (0 = top of table), or -1 if no cells. */ getRow(y) {
        const cells = this.cells;
        if (cells.length === 0) return -1;
        if (cells.length === 1) return 0;
        let row = 0;
        y += this.getMarginTop();
        let i = 0;
        const n = cells.length;
        while(i < n){
            const c = cells[i++];
            if (c.elementY + c.computedPadTop < y) break;
            if (c.endRow) row++;
        }
        return row;
    }
    setRound(round) {
        this.round = round;
    }
    getRows() {
        return this.rows;
    }
    getColumns() {
        return this.columns;
    }
    getRowHeight(rowIndex) {
        return this.rowHeight[rowIndex];
    }
    getColumnWidth(columnIndex) {
        return this.columnWidth[columnIndex];
    }
    ensureSize(array, size) {
        if (array.length < size) return new Array(size).fill(0);
        array.fill(0);
        return array;
    }
    layout() {
        const width = this.getWidth();
        const height = this.getHeight();
        this.layoutImpl(0, 0, width, height);
        const cells = this.cells;
        if (this.round) {
            for (const c of cells){
                const actorWidth = Math.round(c.elementWidth);
                const actorHeight = Math.round(c.elementHeight);
                const actorX = Math.round(c.elementX);
                const actorY = Math.round(c.elementY);
                c.setBounds(actorX, actorY, actorWidth, actorHeight);
                const actor = c.element;
                if (actor != null) actor.setBounds(actorX, actorY, actorWidth, actorHeight);
            }
        } else {
            for (const c of cells){
                const actor = c.element;
                if (actor != null) actor.setBounds(c.elementX, c.elementY, c.elementWidth, c.elementHeight);
            }
        }
        // Validate children separately from sizing so actors without a cell are
        // also validated.
        for (const child of this.children)child.validate();
    }
    computeSize() {
        this.sizeInvalid = false;
        const cells = this.cells;
        const cellCount = cells.length;
        // Implicitly end the row for layout purposes.
        if (cellCount > 0 && !cells[cellCount - 1].endRow) {
            this.endRow();
            this.implicitEndRow = true;
        }
        const columns = this.columns, rows = this.rows;
        this.columnMinWidth = this.ensureSize(this.columnMinWidth, columns);
        this.rowMinHeight = this.ensureSize(this.rowMinHeight, rows);
        this.columnPrefWidth = this.ensureSize(this.columnPrefWidth, columns);
        this.rowPrefHeight = this.ensureSize(this.rowPrefHeight, rows);
        this.columnWidth = this.ensureSize(this.columnWidth, columns);
        this.rowHeight = this.ensureSize(this.rowHeight, rows);
        this.expandWidth = this.ensureSize(this.expandWidth, columns);
        this.expandHeight = this.ensureSize(this.expandHeight, rows);
        for(let i = 0; i < cellCount; i++){
            const c = cells[i];
            const column = c.column, row = c.rowIndex, colspan = c.colspanV;
            // Collect rows that expand and colspan=1 columns that expand.
            if (c.expandYV !== 0 && this.expandHeight[row] === 0) this.expandHeight[row] = c.expandYV;
            if (colspan === 1 && c.expandXV !== 0 && this.expandWidth[column] === 0) this.expandWidth[column] = c.expandXV;
            // Compute padding for cells.
            c.computedPadLeft = c.padLeftV + c.spaceLeftV;
            c.computedPadTop = c.padTopV + c.spaceTopV;
            c.computedPadRight = c.padRightV + c.spaceRightV;
            c.computedPadBottom = c.padBottomV + c.spaceBottomV;
            // Determine minimum and preferred cell sizes.
            let prefWidth = c.prefWidth();
            let prefHeight = c.prefHeight();
            const minWidth = c.minWidth();
            const minHeight = c.minHeight();
            const maxWidth = c.maxWidth();
            const maxHeight = c.maxHeight();
            if (prefWidth < minWidth) prefWidth = minWidth;
            if (prefHeight < minHeight) prefHeight = minHeight;
            if (maxWidth > 0 && prefWidth > maxWidth) prefWidth = maxWidth;
            if (maxHeight > 0 && prefHeight > maxHeight) prefHeight = maxHeight;
            if (colspan === 1) {
                const hpadding = c.computedPadLeft + c.computedPadRight;
                this.columnPrefWidth[column] = Math.max(this.columnPrefWidth[column], prefWidth + hpadding);
                this.columnMinWidth[column] = Math.max(this.columnMinWidth[column], minWidth + hpadding);
            }
            const vpadding = c.computedPadTop + c.computedPadBottom;
            this.rowPrefHeight[row] = Math.max(this.rowPrefHeight[row], prefHeight + vpadding);
            this.rowMinHeight[row] = Math.max(this.rowMinHeight[row], minHeight + vpadding);
        }
        let uniformMinWidth = 0, uniformMinHeight = 0;
        let uniformPrefWidth = 0, uniformPrefHeight = 0;
        for(let i = 0; i < cellCount; i++){
            const c = cells[i];
            const column = c.column;
            // Colspan with expand expands all spanned columns if none of them have
            // expand themselves.
            const expandX = c.expandXV;
            if (expandX !== 0) {
                const nn = column + c.colspanV;
                let has = false;
                for(let ii = column; ii < nn; ii++){
                    if (this.expandWidth[ii] !== 0) {
                        has = true;
                        break;
                    }
                }
                if (!has) {
                    for(let ii = column; ii < nn; ii++)this.expandWidth[ii] = expandX;
                }
            }
            // Collect uniform sizes.
            if (c.uniformXV && c.colspanV === 1) {
                const hpadding = c.computedPadLeft + c.computedPadRight;
                uniformMinWidth = Math.max(uniformMinWidth, this.columnMinWidth[column] - hpadding);
                uniformPrefWidth = Math.max(uniformPrefWidth, this.columnPrefWidth[column] - hpadding);
            }
            if (c.uniformYV) {
                const vpadding = c.computedPadTop + c.computedPadBottom;
                uniformMinHeight = Math.max(uniformMinHeight, this.rowMinHeight[c.rowIndex] - vpadding);
                uniformPrefHeight = Math.max(uniformPrefHeight, this.rowPrefHeight[c.rowIndex] - vpadding);
            }
        }
        // Size uniform cells to the same width/height.
        if (uniformPrefWidth > 0 || uniformPrefHeight > 0) {
            for(let i = 0; i < cellCount; i++){
                const c = cells[i];
                if (uniformPrefWidth > 0 && c.uniformXV && c.colspanV === 1) {
                    const hpadding = c.computedPadLeft + c.computedPadRight;
                    this.columnMinWidth[c.column] = uniformMinWidth + hpadding;
                    this.columnPrefWidth[c.column] = uniformPrefWidth + hpadding;
                }
                if (uniformPrefHeight > 0 && c.uniformYV) {
                    const vpadding = c.computedPadTop + c.computedPadBottom;
                    this.rowMinHeight[c.rowIndex] = uniformMinHeight + vpadding;
                    this.rowPrefHeight[c.rowIndex] = uniformPrefHeight + vpadding;
                }
            }
        }
        // Distribute additional min/pref width added by colspan cells.
        for(let i = 0; i < cellCount; i++){
            const c = cells[i];
            const colspan = c.colspanV;
            if (colspan === 1) continue;
            const column = c.column;
            const minWidth = c.minWidth();
            let prefWidth = c.prefWidth();
            const maxWidth = c.maxWidth();
            if (prefWidth < minWidth) prefWidth = minWidth;
            if (maxWidth > 0 && prefWidth > maxWidth) prefWidth = maxWidth;
            let spannedMinWidth = -(c.computedPadLeft + c.computedPadRight);
            let spannedPrefWidth = spannedMinWidth;
            let totalExpandWidth = 0;
            for(let ii = column, nn = ii + colspan; ii < nn; ii++){
                spannedMinWidth += this.columnMinWidth[ii];
                spannedPrefWidth += this.columnPrefWidth[ii];
                totalExpandWidth += this.expandWidth[ii];
            }
            const extraMinWidth = Math.max(0, minWidth - spannedMinWidth);
            const extraPrefWidth = Math.max(0, prefWidth - spannedPrefWidth);
            for(let ii = column, nn = ii + colspan; ii < nn; ii++){
                const ratio = totalExpandWidth === 0 ? 1 / colspan : this.expandWidth[ii] / totalExpandWidth;
                this.columnMinWidth[ii] += extraMinWidth * ratio;
                this.columnPrefWidth[ii] += extraPrefWidth * ratio;
            }
        }
        // Determine table min and pref size.
        this.tableMinWidth = 0;
        this.tableMinHeight = 0;
        this.tablePrefWidth = 0;
        this.tablePrefHeight = 0;
        for(let i = 0; i < columns; i++){
            this.tableMinWidth += this.columnMinWidth[i];
            this.tablePrefWidth += this.columnPrefWidth[i];
        }
        for(let i = 0; i < rows; i++){
            this.tableMinHeight += this.rowMinHeight[i];
            this.tablePrefHeight += Math.max(this.rowMinHeight[i], this.rowPrefHeight[i]);
        }
        const hpadding = this.getMarginLeft() + this.getMarginRight();
        const vpadding = this.getMarginTop() + this.getMarginBottom();
        this.tableMinWidth = this.tableMinWidth + hpadding;
        this.tableMinHeight = this.tableMinHeight + vpadding;
        this.tablePrefWidth = Math.max(this.tablePrefWidth + hpadding, this.tableMinWidth);
        this.tablePrefHeight = Math.max(this.tablePrefHeight + vpadding, this.tableMinHeight);
    }
    /** Positions and sizes children between (x, y, width, height). */ layoutImpl(layoutX, layoutY, layoutWidth, layoutHeight) {
        const cells = this.cells;
        const cellCount = cells.length;
        if (this.sizeInvalid) this.computeSize();
        const padLeft = this.getMarginLeft();
        const hpadding = padLeft + this.getMarginRight();
        const padTop = this.getMarginTop();
        const vpadding = padTop + this.getMarginBottom();
        const columns = this.columns, rows = this.rows;
        const expandWidth = this.expandWidth, expandHeight = this.expandHeight;
        const columnWidth = this.columnWidth, rowHeight = this.rowHeight;
        let totalExpandWidth = 0, totalExpandHeight = 0;
        for(let i = 0; i < columns; i++)totalExpandWidth += expandWidth[i];
        for(let i = 0; i < rows; i++)totalExpandHeight += expandHeight[i];
        // Size columns and rows between min and pref using (pref - min) weighting.
        let columnWeightedWidth;
        const totalGrowWidth = this.tablePrefWidth - this.tableMinWidth;
        if (totalGrowWidth === 0) {
            columnWeightedWidth = this.columnMinWidth;
        } else {
            const extraWidth = Math.min(totalGrowWidth, Math.max(0, layoutWidth - this.tableMinWidth));
            columnWeightedWidth = this.ensureSize([], columns);
            for(let i = 0; i < columns; i++){
                const growWidth = this.columnPrefWidth[i] - this.columnMinWidth[i];
                const growRatio = growWidth / totalGrowWidth;
                columnWeightedWidth[i] = this.columnMinWidth[i] + extraWidth * growRatio;
            }
        }
        let rowWeightedHeight;
        const totalGrowHeight = this.tablePrefHeight - this.tableMinHeight;
        if (totalGrowHeight === 0) {
            rowWeightedHeight = this.rowMinHeight;
        } else {
            const extraHeight = Math.min(totalGrowHeight, Math.max(0, layoutHeight - this.tableMinHeight));
            rowWeightedHeight = this.ensureSize([], rows);
            for(let i = 0; i < rows; i++){
                const growHeight = this.rowPrefHeight[i] - this.rowMinHeight[i];
                const growRatio = growHeight / totalGrowHeight;
                rowWeightedHeight[i] = this.rowMinHeight[i] + extraHeight * growRatio;
            }
        }
        // Determine actor and cell sizes (before expand or fill).
        for(let i = 0; i < cellCount; i++){
            const c = cells[i];
            const column = c.column, row = c.rowIndex;
            let spannedWeightedWidth = 0;
            const colspan = c.colspanV;
            for(let ii = column, nn = ii + colspan; ii < nn; ii++)spannedWeightedWidth += columnWeightedWidth[ii];
            const weightedHeight = rowWeightedHeight[row];
            let prefWidth = c.prefWidth();
            let prefHeight = c.prefHeight();
            const minWidth = c.minWidth();
            const minHeight = c.minHeight();
            const maxWidth = c.maxWidth();
            const maxHeight = c.maxHeight();
            if (prefWidth < minWidth) prefWidth = minWidth;
            if (prefHeight < minHeight) prefHeight = minHeight;
            if (maxWidth > 0 && prefWidth > maxWidth) prefWidth = maxWidth;
            if (maxHeight > 0 && prefHeight > maxHeight) prefHeight = maxHeight;
            c.elementWidth = Math.min(spannedWeightedWidth - c.computedPadLeft - c.computedPadRight, prefWidth);
            c.elementHeight = Math.min(weightedHeight - c.computedPadTop - c.computedPadBottom, prefHeight);
            if (colspan === 1) columnWidth[column] = Math.max(columnWidth[column], spannedWeightedWidth);
            rowHeight[row] = Math.max(rowHeight[row], weightedHeight);
        }
        // Distribute remaining space to expanding columns/rows.
        if (totalExpandWidth > 0) {
            let extra = layoutWidth - hpadding;
            for(let i = 0; i < columns; i++)extra -= columnWidth[i];
            let used = 0;
            let lastIndex = 0;
            for(let i = 0; i < columns; i++){
                if (expandWidth[i] === 0) continue;
                const amount = extra * expandWidth[i] / totalExpandWidth;
                columnWidth[i] += amount;
                used += amount;
                lastIndex = i;
            }
            columnWidth[lastIndex] += extra - used;
        }
        if (totalExpandHeight > 0) {
            let extra = layoutHeight - vpadding;
            for(let i = 0; i < rows; i++)extra -= rowHeight[i];
            let used = 0;
            let lastIndex = 0;
            for(let i = 0; i < rows; i++){
                if (expandHeight[i] === 0) continue;
                const amount = extra * expandHeight[i] / totalExpandHeight;
                rowHeight[i] += amount;
                used += amount;
                lastIndex = i;
            }
            rowHeight[lastIndex] += extra - used;
        }
        // Distribute additional width added by colspan cells to spanned columns.
        for(let i = 0; i < cellCount; i++){
            const c = cells[i];
            const colspan = c.colspanV;
            if (colspan === 1) continue;
            let extraWidth = 0;
            for(let column = c.column, nn = column + colspan; column < nn; column++){
                extraWidth += columnWeightedWidth[column] - columnWidth[column];
            }
            extraWidth -= Math.max(0, c.computedPadLeft + c.computedPadRight);
            extraWidth /= colspan;
            if (extraWidth > 0) {
                for(let column = c.column, nn = column + colspan; column < nn; column++){
                    columnWidth[column] += extraWidth;
                }
            }
        }
        // Determine table size.
        let tableWidth = hpadding, tableHeight = vpadding;
        for(let i = 0; i < columns; i++)tableWidth += columnWidth[i];
        for(let i = 0; i < rows; i++)tableHeight += rowHeight[i];
        // Position table within the container.
        let align = this.alignV;
        let x = layoutX + padLeft;
        if ((align & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].right) !== 0) x += layoutWidth - tableWidth;
        else if ((align & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left) === 0) x += (layoutWidth - tableWidth) / 2;
        let y = layoutY + padTop;
        if ((align & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].bottom) !== 0) y += layoutHeight - tableHeight;
        else if ((align & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].top) === 0) y += (layoutHeight - tableHeight) / 2;
        // Position actors within cells. y-down: elementY measured from row top.
        let currentX = x, currentY = y;
        for(let i = 0; i < cellCount; i++){
            const c = cells[i];
            let spannedCellWidth = 0;
            for(let column = c.column, nn = column + c.colspanV; column < nn; column++){
                spannedCellWidth += columnWidth[column];
            }
            spannedCellWidth -= c.computedPadLeft + c.computedPadRight;
            currentX += c.computedPadLeft;
            const fillX = c.fillXV, fillY = c.fillYV;
            if (fillX > 0) {
                c.elementWidth = Math.max(spannedCellWidth * fillX, c.minWidth());
                const maxWidth = c.maxWidthV;
                if (maxWidth > 0) c.elementWidth = Math.min(c.elementWidth, maxWidth);
            }
            if (fillY > 0) {
                c.elementHeight = Math.max(rowHeight[c.rowIndex] * fillY - c.computedPadTop - c.computedPadBottom, c.minHeight());
                const maxHeight = c.maxHeightV;
                if (maxHeight > 0) c.elementHeight = Math.min(c.elementHeight, maxHeight);
            }
            align = c.alignV;
            if ((align & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left) !== 0) c.elementX = currentX;
            else if ((align & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].right) !== 0) c.elementX = currentX + spannedCellWidth - c.elementWidth;
            else c.elementX = currentX + (spannedCellWidth - c.elementWidth) / 2;
            // y-down: top-aligned sits at the row's top padding.
            if ((align & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].top) !== 0) c.elementY = currentY + c.computedPadTop;
            else if ((align & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].bottom) !== 0) c.elementY = currentY + rowHeight[c.rowIndex] - c.elementHeight - c.computedPadBottom;
            else c.elementY = currentY + (rowHeight[c.rowIndex] - c.elementHeight + c.computedPadTop - c.computedPadBottom) / 2;
            if (c.endRow) {
                currentX = x;
                currentY += rowHeight[c.rowIndex];
            } else {
                currentX += spannedCellWidth + c.computedPadRight;
            }
        }
    }
}
;
__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["elementHooks"].createTable = ()=>new Table();
// keep Vec2 referenced for coordinate helpers used by subclasses
void __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"];
void __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"];
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/scene/drawable.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "BaseDrawable",
    ()=>BaseDrawable,
    "ColorDrawable",
    ()=>ColorDrawable,
    "NinePatch",
    ()=>NinePatch,
    "NinePatchDrawable",
    ()=>NinePatchDrawable,
    "ScaledDrawable",
    ()=>ScaledDrawable,
    "ScaledNinePatchDrawable",
    ()=>ScaledNinePatchDrawable,
    "TextureRegionDrawable",
    ()=>TextureRegionDrawable,
    "TiledDrawable",
    ()=>TiledDrawable,
    "TintedDrawable",
    ()=>TintedDrawable
]);
/**
 * Scene2D style drawables — port of arc.scene.style.*
 * (Drawable, BaseDrawable, TextureRegionDrawable, NinePatchDrawable,
 * TiledDrawable) plus Mindustry's ColorDrawable / TintedDrawable /
 * ScaledDrawable used by Tex/Styles.
 *
 * All drawables draw with y-down coordinates. Tint semantics follow arc:
 * the current Draw color is multiplied into the drawable's own tint.
 */ var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/color.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$region$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/region.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/batch.ts [app-client] (ecmascript)");
;
;
;
const tmpColor = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"]();
class BaseDrawable {
    name = null;
    leftWidth = 0;
    rightWidth = 0;
    topHeight = 0;
    bottomHeight = 0;
    minWidth = 0;
    minHeight = 0;
    constructor(drawable){
        if (drawable) {
            if (drawable instanceof BaseDrawable) this.name = drawable.getName();
            this.leftWidth = drawable.getLeftWidth();
            this.rightWidth = drawable.getRightWidth();
            this.topHeight = drawable.getTopHeight();
            this.bottomHeight = drawable.getBottomHeight();
            this.minWidth = drawable.getMinWidth();
            this.minHeight = drawable.getMinHeight();
        }
    }
    draw(_batch, _x, _y, _width, _height) {}
    getLeftWidth() {
        return this.leftWidth;
    }
    setLeftWidth(leftWidth) {
        this.leftWidth = leftWidth;
    }
    getRightWidth() {
        return this.rightWidth;
    }
    setRightWidth(rightWidth) {
        this.rightWidth = rightWidth;
    }
    getTopHeight() {
        return this.topHeight;
    }
    setTopHeight(topHeight) {
        this.topHeight = topHeight;
    }
    getBottomHeight() {
        return this.bottomHeight;
    }
    setBottomHeight(bottomHeight) {
        this.bottomHeight = bottomHeight;
    }
    getMinWidth() {
        return this.minWidth;
    }
    setMinWidth(minWidth) {
        this.minWidth = minWidth;
    }
    getMinHeight() {
        return this.minHeight;
    }
    setMinHeight(minHeight) {
        this.minHeight = minHeight;
    }
    getName() {
        return this.name;
    }
    setName(name) {
        this.name = name;
    }
    toString() {
        return this.name != null ? this.name : this.constructor.name;
    }
}
class TextureRegionDrawable extends BaseDrawable {
    regionRef = null;
    tintColor = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"](1, 1, 1, 1);
    scaleFactor = 1;
    constructor(region, scale = 1){
        super();
        this.scaleFactor = scale;
        if (region) this.setRegion(region);
    }
    static from(drawable) {
        const d = new TextureRegionDrawable();
        if (drawable.regionRef) d.setRegion(drawable.regionRef);
        d.tintColor.setc(drawable.tintColor);
        d.scaleFactor = drawable.scaleFactor;
        d.setLeftWidth(drawable.getLeftWidth());
        d.setRightWidth(drawable.getRightWidth());
        d.setTopHeight(drawable.getTopHeight());
        d.setBottomHeight(drawable.getBottomHeight());
        d.setMinWidth(drawable.getMinWidth());
        d.setMinHeight(drawable.getMinHeight());
        return d;
    }
    imageSize() {
        return this.regionRef ? this.regionRef.width : 0;
    }
    draw(batch, x, y, width, height) {
        if (!this.regionRef) return;
        // tint multiplied with the current color (arc semantics)
        const cur = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].getColor();
        tmpColor.set(this.tintColor.r * cur.r, this.tintColor.g * cur.g, this.tintColor.b * cur.b, this.tintColor.a * cur.a);
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(tmpColor);
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].rect(this.regionRef, x + width / 2, y + height / 2, width, height);
    }
    drawTransformed(batch, x, y, originX, originY, width, height, scaleX, scaleY, rotation) {
        if (!this.regionRef) return;
        // Java: TextureRegionDrawable.draw(x,y,ox,oy,w,h,sx,sy,rot) L49-53 passes the
        // origin through to Draw.rect — rotation is about (originX, originY), not
        // the quad center.
        const cur = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].getColor();
        tmpColor.set(this.tintColor.r * cur.r, this.tintColor.g * cur.g, this.tintColor.b * cur.b, this.tintColor.a * cur.a);
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(tmpColor);
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].rect(this.regionRef, x + width / 2, y + height / 2, width * scaleX, height * scaleY, originX, originY, rotation);
        void batch;
    }
    set(region) {
        this.setRegion(region);
        return this;
    }
    getRegion() {
        return this.regionRef;
    }
    setRegion(region) {
        this.regionRef = region;
        this.setMinWidth(this.scaleFactor * region.width);
        this.setMinHeight(this.scaleFactor * region.height);
    }
    getTint() {
        return this.tintColor;
    }
    setTint(tint) {
        this.tintColor.setc(tint);
    }
    tint(tintOrR, g, b, a) {
        const drawable = TextureRegionDrawable.from(this);
        if (typeof tintOrR === 'number') drawable.tintColor.set(tintOrR, g, b, a);
        else drawable.tintColor.setc(tintOrR);
        return drawable;
    }
}
class ScaledDrawable extends BaseDrawable {
    drawable;
    scale;
    constructor(drawable = null, scale = 1){
        super(), this.drawable = drawable, this.scale = scale;
        if (drawable) {
            this.setMinWidth(drawable.getMinWidth() * scale);
            this.setMinHeight(drawable.getMinHeight() * scale);
            this.setLeftWidth(drawable.getLeftWidth() * scale);
            this.setRightWidth(drawable.getRightWidth() * scale);
            this.setTopHeight(drawable.getTopHeight() * scale);
            this.setBottomHeight(drawable.getBottomHeight() * scale);
        }
    }
    draw(batch, x, y, width, height) {
        if (!this.drawable) return;
        this.drawable.draw(batch, x, y, width * this.scale, height * this.scale);
    }
}
/** scratch region for NinePatch sub-quads (Java reuses its vertices array; we
 *  reuse one TextureRegion per call chain — synchronous use only). */ const patchRegion = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$region$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TextureRegion"]();
/** scratch color for NinePatch color*current (Java static tmpDrawColor). */ const patchTmpColor = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"]();
class NinePatch {
    region;
    left;
    right;
    top;
    bottom;
    /** arc uses -1 as the "unset" sentinel; getPadLeft() then returns left. */ padLeft = -1;
    padRight = -1;
    padTop = -1;
    padBottom = -1;
    color = null;
    constructor(region, left, right, top, bottom){
        this.region = region;
        if (left !== undefined && right !== undefined && top !== undefined && bottom !== undefined) {
            this.left = left;
            this.right = right;
            this.top = top;
            this.bottom = bottom;
        } else if (region instanceof __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$region$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["AtlasRegion"] && region.splits) {
            const s = region.splits;
            this.left = s[0];
            this.right = s[1];
            this.top = s[2];
            this.bottom = s[3];
        // arc NinePatch(region, splits...) does NOT read region pads; the atlas
        // loader applies them afterwards via setPadding (TextureAtlas.createPatch).
        } else {
            this.left = 0;
            this.right = 0;
            this.top = 0;
            this.bottom = 0;
        }
    }
    getTotalWidth() {
        return this.region.width;
    }
    getTotalHeight() {
        return this.region.height;
    }
    getMiddleWidth() {
        return Math.max(0, this.region.width - this.left - this.right);
    }
    getMiddleHeight() {
        return Math.max(0, this.region.height - this.top - this.bottom);
    }
    /** arc setPadding. */ setPadding(left, right, top, bottom) {
        this.padLeft = left;
        this.padRight = right;
        this.padTop = top;
        this.padBottom = bottom;
    }
    /** Returns the left padding if set, else getLeftWidth() (arc). */ getPadLeft() {
        return this.padLeft === -1 ? this.left : this.padLeft;
    }
    /** See {@link #setPadding}. */ getPadRight() {
        return this.padRight === -1 ? this.right : this.padRight;
    }
    /** Returns the top padding if set, else getTopHeight() (arc). */ getPadTop() {
        return this.padTop === -1 ? this.top : this.padTop;
    }
    /** Returns the bottom padding if set, else getBottomHeight() (arc). */ getPadBottom() {
        return this.padBottom === -1 ? this.bottom : this.padBottom;
    }
    /**
   * draws the patch stretched to (width, height) with y-down top-left at (x, y).
   * `scale` replicates arc's ScaledNinePatchDrawable draw path
   * (patch.draw(x, y, 0, 0, width/scale, height/scale, scale, scale, 0)):
   * the destination split sizes are multiplied by scale while the source
   * fractions stay unscaled (1 = plain ninepatch).
   */ draw(batch, x, y, width, height, scale = 1) {
        const region = this.region;
        const drawRegion = patchRegion;
        drawRegion.texture = region.texture;
        // NOTE: this port's atlas regions store GL v flipped: region.v is the
        // image BOTTOM edge, region.v2 the image TOP edge. V fractions are
        // therefore measured FROM THE IMAGE BOTTOM; the TOP patch must sample
        // the image's top strip ([1 - vTop, 1] in v-space), the BOTTOM patch the
        // bottom strip ([0, vBottom]) — swapping them renders the source
        // vertically mirrored (the old bug: rounded corners became inward
        // notches / "open frames", underlines drew at the top).
        const uvWidth = region.u2 - region.u;
        const uvHeight = region.v2 - region.v;
        const left = this.left * scale, right = this.right * scale, top = this.top * scale, bottom = this.bottom * scale;
        const srcMiddleWidth = this.getMiddleWidth();
        const srcMiddleHeight = this.getMiddleHeight();
        const middleWidth = srcMiddleWidth > 0 ? Math.max(0, width - left - right) : 0;
        const middleHeight = srcMiddleHeight > 0 ? Math.max(0, height - top - bottom) : 0;
        // source fractions use the UNSCALED splits (they describe the texture)
        const uLeft = this.left / region.width;
        const uRight = this.right / region.width;
        const vTop = this.top / region.height;
        const vBottom = this.bottom / region.height;
        // rows: [destY, destHeight, srcVStart(fraction from image bottom), srcVHeight(fraction)]
        const rows = [];
        if (top > 0) rows.push([
            y,
            top,
            1 - vTop,
            vTop
        ]);
        if (middleHeight > 0) rows.push([
            y + top,
            middleHeight,
            vBottom,
            1 - vTop - vBottom
        ]);
        if (bottom > 0) rows.push([
            y + top + middleHeight,
            bottom,
            0,
            vBottom
        ]);
        // cols: [destX, destWidth, srcUStart(fraction from image left), srcUWidth(fraction)]
        const cols = [];
        if (left > 0) cols.push([
            x,
            left,
            0,
            uLeft
        ]);
        if (middleWidth > 0) cols.push([
            x + left,
            middleWidth,
            uLeft,
            1 - uLeft - uRight
        ]);
        if (right > 0) cols.push([
            x + left + middleWidth,
            right,
            1 - uRight,
            uRight
        ]);
        const prevColor = this.color ? patchTmpColor.setc(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].getColor()) : null;
        if (this.color) {
            const cur = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].getColor();
            tmpColor.set(this.color.r * cur.r, this.color.g * cur.g, this.color.b * cur.b, this.color.a * cur.a);
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(tmpColor);
        }
        for (const [dy, dh, sv, sh] of rows){
            for (const [dx, dw, su, sw] of cols){
                if (dw <= 0 || dh <= 0 || sw <= 0 || sh <= 0) continue;
                drawRegion.u = region.u + su * uvWidth;
                drawRegion.v = region.v + sv * uvHeight;
                drawRegion.u2 = region.u + (su + sw) * uvWidth;
                drawRegion.v2 = region.v + (sv + sh) * uvHeight;
                __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].rect(drawRegion, dx + dw / 2, dy + dh / 2, dw, dh);
            }
        }
        if (prevColor) __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(prevColor);
        void batch;
    }
}
class NinePatchDrawable extends BaseDrawable {
    patch = null;
    constructor(patch){
        super();
        if (patch) this.setPatch(patch);
    }
    static from(d) {
        const out = new NinePatchDrawable();
        out.patch = d.patch;
        out.setMinWidth(d.getMinWidth());
        out.setMinHeight(d.getMinHeight());
        out.setLeftWidth(d.getLeftWidth());
        out.setRightWidth(d.getRightWidth());
        out.setTopHeight(d.getTopHeight());
        out.setBottomHeight(d.getBottomHeight());
        return out;
    }
    draw(batch, x, y, width, height) {
        this.patch?.draw(batch, x, y, width, height);
    }
    getPatch() {
        return this.patch;
    }
    setPatch(patch) {
        this.patch = patch;
        this.setMinWidth(patch.getTotalWidth());
        this.setMinHeight(patch.getTotalHeight());
        // arc: the drawable's content padding is the patch's PAD, which falls
        // back to the split sizes when unset — NOT zero. This insets children of
        // ninepatch-backed Tables (buttons, panes, fields) by the border width.
        this.setTopHeight(patch.getPadTop());
        this.setRightWidth(patch.getPadRight());
        this.setBottomHeight(patch.getPadBottom());
        this.setLeftWidth(patch.getPadLeft());
    }
    tint(tint) {
        const drawable = NinePatchDrawable.from(this);
        const old = drawable.patch;
        const p = new NinePatch(old.region, old.left, old.right, old.top, old.bottom);
        p.padLeft = old.padLeft;
        p.padRight = old.padRight;
        p.padTop = old.padTop;
        p.padBottom = old.padBottom;
        p.color = tint.cpy();
        drawable.patch = p;
        return drawable;
    }
}
class ScaledNinePatchDrawable extends NinePatchDrawable {
    scale;
    constructor(patch, scale = 1){
        super(patch), this.scale = scale;
        this.setMinWidth(patch.getTotalWidth() * scale);
        this.setMinHeight(patch.getTotalHeight() * scale);
    }
    /** arc ScaledNinePatchDrawable.draw — patch scaled by `scale` into the box. */ draw(batch, x, y, width, height) {
        this.patch?.draw(batch, x, y, width, height, this.scale);
    }
    getLeftWidth() {
        return this.patch ? this.patch.getPadLeft() * this.scale : super.getLeftWidth();
    }
    getRightWidth() {
        return this.patch ? this.patch.getPadRight() * this.scale : super.getRightWidth();
    }
    getTopHeight() {
        return this.patch ? this.patch.getPadTop() * this.scale : super.getTopHeight();
    }
    getBottomHeight() {
        return this.patch ? this.patch.getPadBottom() * this.scale : super.getBottomHeight();
    }
}
class ColorDrawable extends BaseDrawable {
    color;
    constructor(color){
        super();
        this.color = typeof color === 'number' ? new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"]().setInt(color >>> 0) : color.cpy();
    }
    draw(batch, x, y, width, height) {
        const cur = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].getColor();
        tmpColor.set(this.color.r * cur.r, this.color.g * cur.g, this.color.b * cur.b, this.color.a * cur.a);
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(tmpColor);
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Fill"].crect(x, y, width, height);
        void batch;
    }
    tint(tint) {
        return new ColorDrawable(tmpColor.setc(this.color).mul(tint));
    }
}
class TintedDrawable extends TextureRegionDrawable {
    constructor(drawable, color){
        super();
        if (drawable instanceof TextureRegionDrawable && drawable.getRegion()) {
            this.setRegion(drawable.getRegion());
            this.tintColor.setc(drawable.getTint()).mul(color);
            this.setLeftWidth(drawable.getLeftWidth());
            this.setRightWidth(drawable.getRightWidth());
            this.setTopHeight(drawable.getTopHeight());
            this.setBottomHeight(drawable.getBottomHeight());
        } else {
            this.tintColor.setc(color);
        }
    }
}
/** scratch region for TiledDrawable partial tiles (Java Tmp.tr1). */ const tiledTmpRegion = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$region$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TextureRegion"]();
class TiledDrawable extends TextureRegionDrawable {
    tileWidth = 0;
    tileHeight = 0;
    color = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"](1, 1, 1, 1);
    constructor(region){
        super(region);
        if (region) {
            this.tileWidth = region.width;
            this.tileHeight = region.height;
        }
    }
    setTileSize(w, h) {
        this.tileWidth = w;
        this.tileHeight = h;
    }
    draw(batch, x, y, width, height) {
        const region = this.getRegion();
        if (!region || this.tileWidth <= 0 || this.tileHeight <= 0) return;
        const texture = region.texture;
        if (!texture) return;
        const regionWidth = this.tileWidth, regionHeight = this.tileHeight;
        const fullX = Math.trunc(width / regionWidth), fullY = Math.trunc(height / regionHeight);
        const remainingX = width - regionWidth * fullX, remainingY = height - regionHeight * fullY;
        const startX = x, startY = y;
        const tile = tiledTmpRegion;
        tile.texture = texture;
        // Java: Draw.color(color) — replaces the color outright (the tint does
        // NOT multiply the current batch color here, unlike TextureRegionDrawable).
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(this.color);
        for(let i = 0; i < fullX; i++){
            y = startY;
            for(let ii = 0; ii < fullY; ii++){
                __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].rect(region, x, y, regionWidth, regionHeight);
                y += regionHeight;
            }
            x += regionWidth;
        }
        if (remainingX > 0) {
            // Right edge: partial width, full region height.
            tile.setUV(region.u, region.v, region.u + remainingX / texture.width, region.v2);
            y = startY;
            for(let ii = 0; ii < fullY; ii++){
                __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].rect(tile, x + remainingX / 2, y + remainingY / 2, remainingX, remainingY);
                y += regionHeight;
            }
            // Upper right corner: partial width, bottom remainingY strip.
            if (remainingY > 0) {
                tile.setUV(region.u, region.v, region.u + remainingX / texture.width, region.v + remainingY / texture.height);
                __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].rect(tile, x + remainingX / 2, y + remainingY / 2, remainingX, remainingY);
            }
        }
        if (remainingY > 0) {
            // Top edge: full width, bottom remainingY strip.
            tile.setUV(region.u, region.v, region.u2, region.v + remainingY / texture.height);
            x = startX;
            y = startY + fullY * regionHeight;
            for(let i = 0; i < fullX; i++){
                __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].rect(tile, x + remainingX / 2, y + remainingY / 2, remainingX, remainingY);
                x += regionWidth;
            }
        }
        void batch;
    }
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/scene/widgets.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Button",
    ()=>Button,
    "ButtonGroup",
    ()=>ButtonGroup,
    "ButtonStyle",
    ()=>ButtonStyle,
    "CheckBox",
    ()=>CheckBox,
    "CheckBoxStyle",
    ()=>CheckBoxStyle,
    "Image",
    ()=>Image,
    "ImageButton",
    ()=>ImageButton,
    "ImageButtonStyle",
    ()=>ImageButtonStyle,
    "Label",
    ()=>Label,
    "LabelStyle",
    ()=>LabelStyle,
    "ProgressBar",
    ()=>ProgressBar,
    "ProgressBarStyle",
    ()=>ProgressBarStyle,
    "Scaling",
    ()=>Scaling,
    "ScrollPane",
    ()=>ScrollPane,
    "ScrollPaneStyle",
    ()=>ScrollPaneStyle,
    "Slider",
    ()=>Slider,
    "SliderStyle",
    ()=>SliderStyle,
    "Style",
    ()=>Style,
    "TextButton",
    ()=>TextButton,
    "TextButtonStyle",
    ()=>TextButtonStyle,
    "TextField",
    ()=>TextField,
    "TextFieldClickListener",
    ()=>TextFieldClickListener,
    "TextFieldFilter",
    ()=>TextFieldFilter,
    "TextFieldStyle",
    ()=>TextFieldStyle,
    "applyScaling",
    ()=>applyScaling,
    "defaultFont",
    ()=>defaultFont,
    "installWidgetFactories",
    ()=>installWidgetFactories,
    "sceneStyle",
    ()=>sceneStyle,
    "wrapText",
    ()=>wrapText
]);
/**
 * Scene2D widgets — port of arc.scene.ui.*
 * (Label, Image, Button, TextButton, ImageButton, CheckBox, Slider,
 * ProgressBar, TextField, ScrollPane, ButtonGroup) plus
 * installWidgetFactories() which augments Table.prototype with the
 * Mindustry widget factories (button/field/slider/check/pane/...).
 *
 * Styles are plain objects matching the arc style classes; defaults come
 * from the Scene style registry ("label", "button", "textButton", ...) and
 * fall back to built-ins so widgets work before UI.load().
 */ var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__ = __turbopack_context__.i("[project]/src/game/arc/scene/element.ts [app-client] (ecmascript) <locals>");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/font.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$table$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/scene/table.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$drawable$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/scene/drawable.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/color.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$region$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/region.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/batch.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/core.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/util/math.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/input/input.ts [app-client] (ecmascript)");
;
;
;
;
;
;
;
;
;
const tmpColor = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"]();
function sceneStyle(name) {
    return __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].scene?.getStyle(name) ?? null;
}
function defaultFont() {
    const ls = sceneStyle('label');
    if (ls?.font) return ls.font;
    return __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].fonts?.get('default') ?? null;
}
class Style {
}
function wrapText(font, text, wrapWidth) {
    const lines = [];
    for (const paragraph of text.split('\n')){
        if (wrapWidth <= 0) {
            lines.push(paragraph);
            continue;
        }
        const words = paragraph.split(/(\s+)/).filter((w)=>w.length > 0);
        let current = '';
        for (const word of words){
            const candidate = current + word;
            if (current.length > 0 && font.getWidth(candidate.replace(/\s+$/, '')) > wrapWidth) {
                lines.push(current.replace(/\s+$/, ''));
                current = word.replace(/^\s+/, '');
            } else {
                current = candidate;
            }
        }
        lines.push(current.replace(/\s+$/, ''));
    }
    return lines;
}
function applyEllipsis(font, line, width, ellipsis) {
    if (ellipsis == null || font.getWidth(line) <= width) return line;
    let s = line;
    while(s.length > 0 && font.getWidth(s + ellipsis) > width)s = s.slice(0, -1);
    return s + ellipsis;
}
const Scaling = {
    fit: 'fit',
    fill: 'fill',
    stretch: 'stretch',
    x: 'x',
    y: 'y'
};
function applyScaling(scaling, sourceWidth, sourceHeight, targetWidth, targetHeight) {
    switch(scaling){
        case 'fit':
            {
                const scale = Math.min(targetWidth / sourceWidth, targetHeight / sourceHeight);
                return new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](sourceWidth * scale, sourceHeight * scale);
            }
        case 'fill':
            {
                const scale = Math.max(targetWidth / sourceWidth, targetHeight / sourceHeight);
                return new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](sourceWidth * scale, sourceHeight * scale);
            }
        case 'x':
            return new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](targetWidth, sourceHeight * targetWidth / sourceWidth);
        case 'y':
            return new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](sourceWidth * targetHeight / sourceHeight, targetHeight);
        default:
            return new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](targetWidth, targetHeight);
    }
}
class LabelStyle extends Style {
    font = null;
    fontColor = null;
    background = null;
    constructor(font, fontColor){
        super();
        this.font = font ?? null;
        this.fontColor = fontColor ?? null;
    }
}
class Label extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["Element"] {
    textStr = '';
    style = null;
    labelAlign = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left;
    lineAlign = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left;
    wrap = false;
    wrapFit = false;
    lastPrefHeight = -1;
    prefSizeInvalid = true;
    prefW = 0;
    prefH = 0;
    fontScaleX = 1;
    fontScaleY = 1;
    fontScaleChanged = false;
    ellipsisStr = null;
    layoutLines = [];
    constructor(text, style){
        super();
        this.style = style ?? sceneStyle('label') ?? new LabelStyle(defaultFont(), __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"].white);
        if (typeof text === 'function') {
            const prov = text;
            this.setText(prov());
            this.update(()=>this.setText(prov()));
        } else {
            this.setText(text);
        }
        if (this.textStr.length > 0) this.setSize(this.getPrefWidth(), this.getPrefHeight());
    }
    getStyle() {
        return this.style;
    }
    setStyle(style) {
        if (style == null) throw new Error('style cannot be null.');
        this.style = style;
        this.invalidateHierarchy();
    }
    setText(newText) {
        if (typeof newText === 'function') {
            const prov = newText;
            this.update(()=>this.setTextInternal(prov()));
            this.setTextInternal(prov());
            return;
        }
        this.setTextInternal(newText);
    }
    setTextInternal(newText) {
        if (newText == null) newText = '';
        // bundle resolution ($key / @key) like arc Label
        if (newText.length > 0 && (newText[0] === '$' || newText[0] === '@') && __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].bundle != null) {
            const key = newText.substring(1);
            newText = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].bundle.has(key) ? __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].bundle.get(key) : newText;
        }
        if (this.textStr === newText) return;
        this.textStr = newText;
        this.invalidateHierarchy();
    }
    textEquals(other) {
        return this.textStr === other;
    }
    getText() {
        return this.textStr;
    }
    invalidate() {
        super.invalidate();
        this.prefSizeInvalid = true;
    }
    withScale(fn) {
        const font = this.style?.font;
        if (!font) return fn();
        const ox = font.data.scaleX, oy = font.data.scaleY;
        if (this.fontScaleChanged) font.data.setScale(this.fontScaleX, this.fontScaleY);
        try {
            return fn();
        } finally{
            if (this.fontScaleChanged) font.data.setScale(ox, oy);
        }
    }
    computePrefSize() {
        this.prefSizeInvalid = false;
        const font = this.style?.font;
        if (!font) {
            this.prefW = 0;
            this.prefH = 0;
            return;
        }
        this.withScale(()=>{
            let lines;
            if (this.wrap && this.ellipsisStr == null) {
                let width = this.getWidth();
                if (this.style?.background != null) {
                    width -= this.style.background.getLeftWidth() + this.style.background.getRightWidth();
                }
                lines = wrapText(font, this.textStr, width);
            } else {
                lines = this.textStr.split('\n');
            }
            let w = 0;
            for (const l of lines)w = Math.max(w, font.getWidth(l));
            this.prefW = w;
            // arc: prefSize.y = GlyphLayout.height = capHeight + (lines-1)*lineHeight
            // (data metrics are already font-scaled inside withScale); prefHeight
            // then subtracts descent*2 — arc's descent is negative, so it ADDS
            // 2*descent in this y-down port (Label.java L247-255 + GlyphLayout L302).
            this.prefH = font.capHeight + Math.max(0, lines.length - 1) * font.lineHeight + 2 * font.data.descent;
        });
    }
    layout() {
        const font = this.style?.font;
        if (!font) {
            this.layoutLines = [];
            return;
        }
        const wrap = this.wrap && this.ellipsisStr == null;
        if (wrap) {
            const prefHeight = this.getPrefHeight();
            if (prefHeight !== this.lastPrefHeight) {
                this.lastPrefHeight = prefHeight;
                this.invalidateHierarchy();
            }
        }
        let width = this.getWidth(), height = this.getHeight();
        let x = 0, y = 0;
        const background = this.style.background;
        if (background != null) {
            x = background.getLeftWidth();
            y = background.getTopHeight();
            width -= background.getLeftWidth() + background.getRightWidth();
            height -= background.getTopHeight() + background.getBottomHeight();
        }
        this.withScale(()=>{
            if (wrap) {
                this.layoutLines = wrapText(font, this.textStr, width);
            } else {
                // arc: ellipsis == null lays the full text out (may overflow); only
                // an explicit ellipsis truncates to the label width.
                this.layoutLines = this.ellipsisStr != null ? this.textStr.split('\n').map((l)=>applyEllipsis(font, l, width, this.ellipsisStr)) : this.textStr.split('\n');
            }
        });
    }
    draw(batch) {
        this.validate();
        const font = this.style?.font;
        if (this.style?.background != null) {
            const c = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].getColor();
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(this.color.r, this.color.g, this.color.b, this.color.a * this.parentAlpha);
            this.style.background.draw(batch, this.x, this.y, this.width, this.height);
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(c);
            void tmpColor;
        }
        if (!font || this.layoutLines.length === 0) return;
        tmpColor.setc(this.color);
        tmpColor.a *= this.parentAlpha;
        if (this.style?.fontColor != null) tmpColor.mul(this.style.fontColor);
        let x = 0, y = 0;
        let width = this.getWidth(), height = this.getHeight();
        const background = this.style.background;
        if (background != null) {
            x = background.getLeftWidth();
            y = background.getTopHeight();
            width -= background.getLeftWidth() + background.getRightWidth();
            height -= background.getTopHeight() + background.getBottomHeight();
        }
        // arc Label.layout() with the font scale applied (withScale scales the
        // data metrics, so font.capHeight/lineHeight/descent below are scaled).
        // Font.draw's y is the CAP-LINE (top of capitals) — the same convention
        // as arc's FontCache (cache y = cap-line: +ascent in addText is cancelled
        // by the negated glyph yoffsets).
        this.withScale(()=>{
            const lineH = font.lineHeight;
            const multi = this.wrap || this.textStr.includes('\n');
            // arc GlyphLayout.height = capHeight + (lines-1)*lineHeight
            const textHeight = multi ? font.capHeight + Math.max(0, this.layoutLines.length - 1) * lineH : font.capHeight;
            // vertical block alignment (y-down: top = small y; arc flips descent).
            // Center aligns the CAP box (arc Label.java L198-207 — no descent term).
            if ((this.labelAlign & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].top) !== 0) y += font.data.descent;
            else if ((this.labelAlign & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].bottom) !== 0) y += height - textHeight - font.data.descent;
            else y += (height - textHeight) / 2;
            // horizontal: align the text block per labelAlign (multi-line only)
            let blockWidth = width;
            if (multi) {
                let textWidth = 0;
                for (const line of this.layoutLines)textWidth = Math.max(textWidth, font.getWidth(line));
                blockWidth = Math.max(1, textWidth);
                if ((this.labelAlign & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left) === 0) {
                    if ((this.labelAlign & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].right) !== 0) x += width - textWidth;
                    else x += (width - textWidth) / 2;
                }
            }
            const ox = this.x + x;
            for (const line of this.layoutLines){
                // horizontal line alignment within the text block
                let lx = ox;
                if ((this.lineAlign & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].right) !== 0) lx += blockWidth - font.getWidth(line);
                else if ((this.lineAlign & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left) === 0) lx += (blockWidth - font.getWidth(line)) / 2;
                font.draw(line, lx, this.y + y, tmpColor);
                y += lineH;
            }
        });
    }
    getMinWidth() {
        return this.wrap ? 0 : super.getMinWidth();
    }
    getPrefWidth() {
        if (this.style == null || this.wrap && this.wrapFit) return 0;
        if (this.prefSizeInvalid) this.computePrefSize();
        let width = this.prefW;
        if (this.style.background != null) width += this.style.background.getLeftWidth() + this.style.background.getRightWidth();
        return width;
    }
    getPrefHeight() {
        if (this.style == null) return 0;
        if (this.prefSizeInvalid) this.computePrefSize();
        let height = this.prefH;
        if (this.style.background != null) height += this.style.background.getTopHeight() + this.style.background.getBottomHeight();
        return height;
    }
    setWrap(wrap, wrapFit = false) {
        this.wrap = wrap;
        this.wrapFit = wrapFit;
        this.invalidateHierarchy();
    }
    getLabelAlign() {
        return this.labelAlign;
    }
    getLineAlign() {
        return this.lineAlign;
    }
    setAlignment(labelAlign, lineAlign) {
        this.labelAlign = labelAlign;
        const la = lineAlign ?? labelAlign;
        if ((la & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left) !== 0) this.lineAlign = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left;
        else if ((la & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].right) !== 0) this.lineAlign = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].right;
        else this.lineAlign = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].center;
        this.invalidate();
    }
    setFontScale(fontScaleX, fontScaleY) {
        const sy = fontScaleY ?? fontScaleX;
        this.fontScaleChanged = true;
        this.fontScaleX = fontScaleX;
        this.fontScaleY = sy;
        this.invalidateHierarchy();
    }
    getFontScaleX() {
        return this.fontScaleX;
    }
    getFontScaleY() {
        return this.fontScaleY;
    }
    setFontScaleX(v) {
        this.setFontScale(v, this.fontScaleY);
    }
    setFontScaleY(v) {
        this.setFontScale(this.fontScaleX, v);
    }
    setEllipsis(ellipsis) {
        if (typeof ellipsis === 'string') this.ellipsisStr = ellipsis;
        else if (ellipsis === true) this.ellipsisStr = '...';
        else this.ellipsisStr = null;
    }
    toString() {
        return `${super.toString()}: ${this.textStr}`;
    }
}
class Image extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["Element"] {
    imageX = 0;
    imageY = 0;
    imageW = 0;
    imageH = 0;
    scaling = 'stretch';
    align = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].center;
    drawable = null;
    constructor(drawable, scaling = 'stretch', align = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].center){
        super();
        if (typeof drawable === 'string') {
            const region = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].atlas?.find(drawable) ?? null;
            this.setDrawable(region ? new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$drawable$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TextureRegionDrawable"](region) : null);
        } else if (drawable instanceof __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$region$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TextureRegion"]) {
            this.setDrawable(new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$drawable$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TextureRegionDrawable"](drawable));
        } else {
            this.setDrawable(drawable ?? null);
        }
        this.scaling = scaling;
        this.align = align;
        this.setSize(this.getPrefWidth(), this.getPrefHeight());
    }
    layout() {
        if (this.drawable == null) return;
        const regionWidth = this.drawable.getMinWidth();
        const regionHeight = this.drawable.getMinHeight();
        const width = this.getWidth();
        const height = this.getHeight();
        const size = applyScaling(this.scaling, regionWidth, regionHeight, width, height);
        this.imageW = size.x;
        this.imageH = size.y;
        if ((this.align & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left) !== 0) this.imageX = 0;
        else if ((this.align & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].right) !== 0) this.imageX = Math.trunc(width - this.imageW);
        else this.imageX = Math.trunc(width / 2 - this.imageW / 2);
        // y-down: top = 0
        if ((this.align & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].top) !== 0) this.imageY = 0;
        else if ((this.align & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].bottom) !== 0) this.imageY = Math.trunc(height - this.imageH);
        else this.imageY = Math.trunc(height / 2 - this.imageH / 2);
    }
    draw(batch) {
        this.validate();
        const c = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].getColor();
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(this.color.r, this.color.g, this.color.b, this.color.a * this.parentAlpha);
        if (this.drawable != null) {
            if (this.drawable.drawTransformed) {
                this.drawable.drawTransformed(batch, this.x + this.imageX, this.y + this.imageY, this.originX - this.imageX, this.originY - this.imageY, this.imageW, this.imageH, this.scaleX, this.scaleY, this.rotation);
            } else {
                this.drawable.draw(batch, this.x + this.imageX, this.y + this.imageY, this.imageW * this.scaleX, this.imageH * this.scaleY);
            }
        }
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(c);
    }
    getRegion() {
        return this.drawable instanceof __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$drawable$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TextureRegionDrawable"] ? this.drawable.getRegion() : null;
    }
    getDrawable() {
        return this.drawable;
    }
    setDrawable(drawable) {
        let d;
        if (typeof drawable === 'string') {
            const region = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].atlas?.find(drawable) ?? null;
            d = region ? new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$drawable$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TextureRegionDrawable"](region) : null;
        } else if (drawable instanceof __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$region$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TextureRegion"]) {
            d = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$drawable$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TextureRegionDrawable"](drawable);
        } else {
            d = drawable;
        }
        if (this.drawable === d) return;
        if (d != null) {
            if (this.getPrefWidth() !== d.getMinWidth() || this.getPrefHeight() !== d.getMinHeight()) this.invalidateHierarchy();
        } else {
            this.invalidateHierarchy();
        }
        this.drawable = d;
    }
    setScaling(scaling) {
        this.scaling = scaling;
        this.invalidate();
        return this;
    }
    setAlign(align) {
        this.align = align;
        this.invalidate();
    }
    getMinWidth() {
        return 0;
    }
    getMinHeight() {
        return 0;
    }
    getPrefWidth() {
        return this.drawable != null ? this.drawable.getMinWidth() : 0;
    }
    getPrefHeight() {
        return this.drawable != null ? this.drawable.getMinHeight() : 0;
    }
    getImageX() {
        return this.imageX;
    }
    getImageY() {
        return this.imageY;
    }
    getImageWidth() {
        return this.imageW;
    }
    getImageHeight() {
        return this.imageH;
    }
}
class ButtonStyle extends Style {
    up = null;
    down = null;
    over = null;
    checked = null;
    checkedOver = null;
    disabled = null;
    pressedOffsetX = 0;
    pressedOffsetY = 0;
    unpressedOffsetX = 0;
    unpressedOffsetY = 0;
    checkedOffsetX = 0;
    checkedOffsetY = 0;
    constructor(up, down, checked){
        super();
        this.up = up ?? null;
        this.down = down ?? null;
        this.checked = checked ?? null;
    }
    static from(style) {
        const s = new ButtonStyle();
        Object.assign(s, style);
        return s;
    }
}
class Button extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$table$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Table"] {
    /** press sound hook — the UI wave wires Sounds.click here */ static clickSound = null;
    isChecked = false;
    isDisabledFlag = false;
    buttonGroup = null;
    disabledProvider = null;
    style = null;
    clickListener;
    programmaticChangeEvents = false;
    lastPressedState = false;
    constructor(style){
        super();
        this.touchable = 'enabled';
        const resolved = style == null ? sceneStyle('button') ?? new ButtonStyle() : style instanceof ButtonStyle ? style : new ButtonStyle(style);
        this.clickListener = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["ClickListener"]();
        this.addListener(this.clickListener);
        this.addListener(new class extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputListener"] {
            enter(_e, _x, _y, pointer, _from) {
                if (pointer === -1) __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].graphics?.requestCursor('pointer');
            }
            exit(_e, _x, _y, pointer, _to) {
                if (pointer === -1) __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].graphics?.requestCursor('default');
            }
        }());
        // internal toggle on click
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        const self = this;
        this.addListener(new class extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["ClickListener"] {
            clicked(_e, _x, _y) {
                if (self.isDisabled()) return;
                self.setCheckedInternal(!self.isChecked, true);
            }
        }());
        this.setStyle(resolved);
        this.setSize(this.getPrefWidth(), this.getPrefHeight());
    }
    act(delta) {
        super.act(delta);
        if (this.disabledProvider != null) {
            this.setDisabled(this.disabledProvider());
        }
    }
    setCheckedInternal(isChecked, fireEvent) {
        if (this.isChecked === isChecked) return;
        if (this.buttonGroup != null && !this.buttonGroup.canCheck(this, isChecked)) return;
        this.isChecked = isChecked;
        this.disabled = this.isDisabledFlag;
        if (fireEvent) {
            const changeEvent = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["ChangeEvent"]();
            if (this.fire(changeEvent)) this.isChecked = !isChecked;
        }
    }
    toggle() {
        this.setChecked(!this.isChecked);
    }
    isCheckedFn() {
        return this.isChecked;
    }
    setChecked(isChecked) {
        this.setCheckedInternal(isChecked, this.programmaticChangeEvents);
    }
    isPressed() {
        return this.clickListener.isVisualPressed();
    }
    isOver() {
        return this.clickListener.isOver();
    }
    getClickListener() {
        return this.clickListener;
    }
    isDisabled() {
        return this.isDisabledFlag;
    }
    setDisabled(disabled) {
        if (typeof disabled === 'function') {
            this.disabledProvider = disabled;
            this.isDisabledFlag = disabled();
        } else {
            this.isDisabledFlag = disabled;
            this.disabled = disabled;
        }
    }
    setProgrammaticChangeEvents(v) {
        this.programmaticChangeEvents = v;
    }
    getStyle() {
        return this.style;
    }
    setStyle(style) {
        if (style == null) throw new Error('style cannot be null.');
        this.style = style;
        let background;
        if (this.isPressed() && !this.isDisabled()) {
            background = style.down == null ? style.up : style.down;
        } else {
            if (this.isDisabled() && style.disabled != null) background = style.disabled;
            else if (this.isChecked && style.checked != null) {
                background = this.isOver() && style.checkedOver != null ? style.checkedOver : style.checked;
            } else if (this.isOver() && style.over != null) background = style.over;
            else background = style.up;
        }
        this.setBackground(background);
    }
    getButtonGroup() {
        return this.buttonGroup;
    }
    draw(batch) {
        this.validate();
        const isDisabled = this.isDisabled();
        const isPressed = this.isPressed();
        const isChecked = this.isChecked;
        const isOver = this.isOver();
        const style = this.style;
        const pressed = this.clickListener.isPressed();
        if (pressed !== this.lastPressedState) {
            this.lastPressedState = pressed;
            if (pressed && !isDisabled) Button.clickSound?.();
        }
        let background = null;
        if (isDisabled && style.disabled != null) background = style.disabled;
        else if (isPressed && style.down != null) background = style.down;
        else if (isChecked && style.checked != null) {
            background = style.checkedOver != null && isOver ? style.checkedOver : style.checked;
        } else if (isOver && style.over != null) background = style.over;
        else if (style.up != null) background = style.up;
        this.setBackground(background);
        let offsetX, offsetY;
        if (isPressed && !isDisabled) {
            offsetX = style.pressedOffsetX;
            offsetY = style.pressedOffsetY;
        } else if (isChecked && !isDisabled) {
            offsetX = style.checkedOffsetX;
            offsetY = style.checkedOffsetY;
        } else {
            offsetX = style.unpressedOffsetX;
            offsetY = style.unpressedOffsetY;
        }
        const children = this.getChildren();
        for (const child of children)child.moveBy(offsetX, offsetY);
        super.draw(batch);
        for (const child of children)child.moveBy(-offsetX, -offsetY);
    }
    getPrefWidth() {
        let width = super.getPrefWidth();
        const style = this.style;
        if (style.up != null) width = Math.max(width, style.up.getMinWidth());
        if (style.down != null) width = Math.max(width, style.down.getMinWidth());
        if (style.checked != null) width = Math.max(width, style.checked.getMinWidth());
        return width;
    }
    getPrefHeight() {
        let height = super.getPrefHeight();
        const style = this.style;
        if (style.up != null) height = Math.max(height, style.up.getMinHeight());
        if (style.down != null) height = Math.max(height, style.down.getMinHeight());
        if (style.checked != null) height = Math.max(height, style.checked.getMinHeight());
        return height;
    }
    getMinWidth() {
        return this.getPrefWidth();
    }
    getMinHeight() {
        return this.getPrefHeight();
    }
}
class TextButtonStyle extends ButtonStyle {
    font = null;
    fontColor = null;
    downFontColor = null;
    overFontColor = null;
    checkedFontColor = null;
    checkedOverFontColor = null;
    disabledFontColor = null;
    constructor(up, down, checked, font){
        super(up, down, checked);
        this.font = font ?? null;
    }
    static from(style) {
        const s = new TextButtonStyle();
        Object.assign(s, style);
        return s;
    }
}
class TextButton extends Button {
    /** the wrapped Label (renamed from arc's `label` — Table.label() is a method) */ labelEl = null;
    constructor(text, style){
        const resolved = style ?? sceneStyle('textButton') ?? new TextButtonStyle(null, null, null, defaultFont());
        super(resolved);
        this.style = resolved;
        this.labelEl = new Label(text, new LabelStyle(resolved.font, resolved.fontColor));
        this.labelEl.setAlignment(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].center);
        this.add(this.labelEl).grow().wrap();
        this.setSize(this.getPrefWidth(), this.getPrefHeight());
    }
    getStyle() {
        return this.style;
    }
    setStyle(style) {
        if (style == null) throw new Error('style cannot be null.');
        super.setStyle(style);
        this.style = style;
        if (this.labelEl != null) {
            const textButtonStyle = style;
            const labelStyle = this.labelEl.getStyle() ?? new LabelStyle();
            labelStyle.font = textButtonStyle.font;
            labelStyle.fontColor = textButtonStyle.fontColor;
            this.labelEl.setStyle(labelStyle);
        }
    }
    draw(batch) {
        const style = this.style;
        let fontColor;
        if (this.isDisabled() && style.disabledFontColor != null) fontColor = style.disabledFontColor;
        else if (this.isPressed() && style.downFontColor != null) fontColor = style.downFontColor;
        else if (this.isChecked && style.checkedFontColor != null) {
            fontColor = this.isOver() && style.checkedOverFontColor != null ? style.checkedOverFontColor : style.checkedFontColor;
        } else if (this.isOver() && style.overFontColor != null) fontColor = style.overFontColor;
        else fontColor = style.fontColor;
        if (fontColor != null && this.labelEl?.getStyle()) {
            this.labelEl.getStyle().fontColor = fontColor;
        }
        super.draw(batch);
    }
    getLabel() {
        return this.labelEl;
    }
    getLabelCell() {
        return this.labelEl ? this.getCell(this.labelEl) : null;
    }
    getText() {
        return this.labelEl ? this.labelEl.getText() : '';
    }
    setText(text) {
        this.labelEl?.setText(text);
    }
}
class ImageButtonStyle extends ButtonStyle {
    imageUp = null;
    imageDown = null;
    imageOver = null;
    imageChecked = null;
    imageCheckedOver = null;
    imageDisabled = null;
    imageUpColor = null;
    imageDownColor = null;
    imageOverColor = null;
    imageCheckedColor = null;
    imageDisabledColor = null;
    constructor(up, down, checked, imageUp, imageDown, imageChecked){
        super(up, down, checked);
        this.imageUp = imageUp ?? null;
        this.imageDown = imageDown ?? null;
        this.imageChecked = imageChecked ?? null;
    }
    static from(style) {
        const s = new ImageButtonStyle();
        Object.assign(s, style);
        return s;
    }
}
class ImageButton extends Button {
    /** the icon Image (renamed from arc's `image` — Table.image() is a factory) */ imageWidget = null;
    constructor(icon, style){
        // Java ImageButton(Drawable, ImageButtonStyle): super(new ImageButtonStyle(stylen))
        // then style.imageUp = icon — the passed style is COPIED, never mutated.
        // Shared styles (Styles.selecti/clearTogglei/...) must stay pristine or every
        // button built with one draws the LAST icon (build-bar placeholder bug).
        const base = style ?? sceneStyle('imageButton') ?? new ImageButtonStyle();
        const resolved = ImageButtonStyle.from(base);
        if (icon != null) {
            if (typeof icon === 'string') {
                const region = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].atlas?.find(icon) ?? null;
                if (region != null) resolved.imageUp = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$drawable$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TextureRegionDrawable"](region);
            } else if (icon instanceof __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$region$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TextureRegion"]) {
                resolved.imageUp = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$drawable$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TextureRegionDrawable"](icon);
            } else {
                resolved.imageUp = icon;
            }
        }
        super(resolved);
        this.style = resolved;
        let upRegion = null;
        if (resolved.imageUp instanceof __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$drawable$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TextureRegionDrawable"]) upRegion = resolved.imageUp.getRegion();
        const white = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].atlas?.find(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].atlas?.has('whiteui') ? 'whiteui' : 'white') ?? null;
        this.imageWidget = new Image(upRegion ?? white, 'fit');
        this.add(this.imageWidget);
        this.setStyle(resolved);
        this.setSize(this.getPrefWidth(), this.getPrefHeight());
    }
    getStyle() {
        return this.style;
    }
    setStyle(style) {
        super.setStyle(style);
        this.style = style;
        if (this.imageWidget != null) this.updateImage();
    }
    replaceImage(element) {
        this.getImageCell()?.setElement(element);
        this.addChild(element);
        this.imageWidget?.remove();
    }
    /** Updates the image drawable from the style by state. */ updateImage() {
        const style = this.style;
        let drawable = null;
        if (this.isDisabled() && style.imageDisabled != null) drawable = style.imageDisabled;
        else if (this.isPressed() && style.imageDown != null) drawable = style.imageDown;
        else if (this.isChecked && style.imageChecked != null) {
            drawable = style.imageCheckedOver != null && this.isOver() ? style.imageCheckedOver : style.imageChecked;
        } else if (this.isOver() && style.imageOver != null) drawable = style.imageOver;
        else if (style.imageUp != null) drawable = style.imageUp;
        let color = null;
        if (this.isDisabled() && style.imageDisabledColor != null) color = style.imageDisabledColor;
        else if (this.isPressed() && style.imageDownColor != null) color = style.imageDownColor;
        else if (this.isChecked && style.imageCheckedColor != null) color = style.imageCheckedColor;
        else if (this.isOver() && style.imageOverColor != null) color = style.imageOverColor;
        else if (style.imageUpColor != null) color = style.imageUpColor;
        this.imageWidget.setDrawable(drawable);
        if (color != null) this.imageWidget.setColor(color);
    }
    draw(batch) {
        this.updateImage();
        super.draw(batch);
    }
    getImage() {
        return this.imageWidget;
    }
    getImageCell() {
        const c = this.imageWidget ? this.getCell(this.imageWidget) : null;
        return c ?? (this.cells.length > 0 ? this.cells[0] : null);
    }
    resizeImage(size) {
        this.getImageCell()?.size(size);
    }
}
class CheckBoxStyle extends TextButtonStyle {
    checkboxOn = null;
    checkboxOff = null;
    checkboxOver = null;
    checkboxOnDisabled = null;
    checkboxOffDisabled = null;
    checkboxOnOver = null;
}
class CheckBox extends TextButton {
    checkboxImage = null;
    imageCell = null;
    constructor(text, style){
        const resolved = style ?? sceneStyle('checkBox') ?? (()=>{
            const s = new CheckBoxStyle();
            s.font = defaultFont();
            s.fontColor = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"].white;
            const off = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].atlas?.find('checkOff') ?? null;
            const on = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].atlas?.find('checkOn') ?? null;
            s.checkboxOff = off ? new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$drawable$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TextureRegionDrawable"](off) : new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$drawable$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["ColorDrawable"](__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"].white);
            s.checkboxOn = on ? new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$drawable$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TextureRegionDrawable"](on) : new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$drawable$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["ColorDrawable"](__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"].green);
            return s;
        })();
        super(text, resolved);
        this.style = resolved;
        this.clearChildren();
        const label = this.getLabel();
        this.imageCell = this.add(this.checkboxImage = new Image(resolved.checkboxOff, 'stretch'));
        this.add(label).padLeft(4);
        label.setAlignment(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left);
        label.setWrap(false);
        this.setSize(this.getPrefWidth(), this.getPrefHeight());
    }
    getStyle() {
        return this.style;
    }
    draw(batch) {
        const style = this.style;
        let checkbox = null;
        if (this.isDisabled()) {
            if (this.isChecked && style.checkboxOnDisabled != null) checkbox = style.checkboxOnDisabled;
            else checkbox = style.checkboxOffDisabled;
        }
        if (checkbox == null) {
            if (this.isChecked && this.isOver() && style.checkboxOnOver != null) checkbox = style.checkboxOnOver;
            else if (this.isChecked && style.checkboxOn != null) checkbox = style.checkboxOn;
            else if (this.isOver() && style.checkboxOver != null && !this.isDisabled()) checkbox = style.checkboxOver;
            else checkbox = style.checkboxOff;
        }
        this.checkboxImage?.setDrawable(checkbox);
        super.draw(batch);
    }
    getImage() {
        return this.checkboxImage;
    }
    getImageCell() {
        return this.imageCell;
    }
}
class ProgressBarStyle extends Style {
    background = null;
    disabledBackground = null;
    knob = null;
    disabledKnob = null;
    knobBefore = null;
    knobAfter = null;
    disabledKnobBefore = null;
    disabledKnobAfter = null;
    constructor(background, knob){
        super();
        this.background = background ?? null;
        this.knob = knob ?? null;
    }
}
class ProgressBar extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["Element"] {
    vertical;
    position = 0;
    disabledFlag = false;
    style;
    minV;
    maxV;
    stepSizeV;
    value = 0;
    animateFromValue = 0;
    animateDuration = 0;
    animateTime = 0;
    round = true;
    constructor(min, max, stepSize, vertical, style){
        super();
        if (min > max) throw new Error(`max must be > min. min,max: ${min}, ${max}`);
        if (stepSize <= 0) throw new Error(`stepSize must be > 0: ${stepSize}`);
        this.style = style ?? sceneStyle('progressBar') ?? new ProgressBarStyle();
        this.minV = min;
        this.maxV = max;
        this.stepSizeV = stepSize;
        this.vertical = vertical;
        this.value = min;
        this.setSize(this.getPrefWidth(), this.getPrefHeight());
    }
    getStyle() {
        return this.style;
    }
    setStyle(style) {
        if (style == null) throw new Error('style cannot be null.');
        this.style = style;
        this.invalidateHierarchy();
    }
    act(delta) {
        super.act(delta);
        if (this.animateTime > 0) this.animateTime -= delta;
    }
    draw(batch) {
        const style = this.style;
        const disabled = this.disabledFlag;
        const knob = this.getKnobDrawable();
        const bg = disabled && style.disabledBackground != null ? style.disabledBackground : style.background;
        const knobBefore = disabled && style.disabledKnobBefore != null ? style.disabledKnobBefore : style.knobBefore;
        const knobAfter = disabled && style.disabledKnobAfter != null ? style.disabledKnobAfter : style.knobAfter;
        const x = this.x;
        const y = this.y;
        const width = this.getWidth();
        const height = this.getHeight();
        const knobHeight = knob == null ? 0 : knob.getMinHeight();
        const knobWidth = knob == null ? 0 : knob.getMinWidth();
        const percent = this.getVisualPercent();
        const prev = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].getColor();
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(this.color.r, this.color.g, this.color.b, this.color.a * this.parentAlpha);
        if (this.vertical) {
            let positionHeight = height;
            let bgTopHeight = 0, bgBottomHeight = 0;
            if (bg != null) {
                bg.draw(batch, Math.round(x + (width - bg.getMinWidth()) * 0.5), y, Math.round(bg.getMinWidth()), height);
                bgTopHeight = bg.getTopHeight();
                bgBottomHeight = bg.getBottomHeight();
                positionHeight -= bgTopHeight + bgBottomHeight;
            }
            let knobHeightHalf = 0;
            if (this.minV !== this.maxV) {
                if (knob == null) {
                    knobHeightHalf = knobBefore == null ? 0 : knobBefore.getMinHeight() * 0.5;
                    // y-down: fill grows from the bottom
                    this.position = Math.min(positionHeight - knobHeightHalf, (positionHeight - knobHeightHalf) * percent);
                    this.position = positionHeight - this.position;
                } else {
                    knobHeightHalf = knobHeight * 0.5;
                    this.position = Math.min(positionHeight - knobHeight, (positionHeight - knobHeight) * percent);
                    this.position = positionHeight - this.position - knobHeight + bgBottomHeight;
                }
                this.position = Math.max(0, this.position);
            }
            if (knobBefore != null) {
                const beforeH = Math.max(0, positionHeight - this.position);
                knobBefore.draw(batch, Math.round(x + (width - knobBefore.getMinWidth()) * 0.5), Math.round(y + height - beforeH), Math.round(knobBefore.getMinWidth()), Math.round(beforeH));
            }
            if (knobAfter != null) {
                knobAfter.draw(batch, Math.round(x + (width - knobAfter.getMinWidth()) * 0.5), Math.round(y), Math.round(knobAfter.getMinWidth()), Math.round(this.position));
            }
            if (knob != null) {
                knob.draw(batch, Math.round(x + (width - knobWidth) * 0.5), Math.round(y + this.position), Math.round(knobWidth), Math.round(knobHeight));
            }
        } else {
            let positionWidth = width;
            let bgLeftWidth = 0;
            if (bg != null) {
                bg.draw(batch, x, y, width, height);
                bgLeftWidth = bg.getLeftWidth();
                positionWidth -= bgLeftWidth + bg.getRightWidth();
            }
            let knobWidthHalf = 0;
            if (this.minV !== this.maxV) {
                if (knob == null) {
                    knobWidthHalf = knobBefore == null ? 0 : knobBefore.getMinWidth() * 0.5;
                    this.position = (positionWidth - knobWidthHalf) * percent;
                    this.position = Math.min(positionWidth - knobWidthHalf, this.position) + bgLeftWidth;
                } else {
                    knobWidthHalf = knobWidth * 0.5;
                    this.position = (positionWidth - knobWidth) * percent;
                    this.position = Math.min(positionWidth - knobWidth, this.position) + bgLeftWidth;
                }
                this.position = Math.max(0, this.position);
            }
            if (knobBefore != null) {
                knobBefore.draw(batch, Math.round(x + bgLeftWidth), Math.round(y + (height - knobBefore.getMinHeight()) * 0.5), Math.round(this.position + knobWidthHalf - bgLeftWidth), Math.round(knobBefore.getMinHeight()));
            }
            if (knobAfter != null) {
                knobAfter.draw(batch, Math.round(x + this.position + knobWidthHalf), Math.round(y + (height - knobAfter.getMinHeight()) * 0.5), Math.round(width - this.position - knobWidthHalf), Math.round(knobAfter.getMinHeight()));
            }
            if (knob != null) {
                knob.draw(batch, Math.round(x + this.position), Math.round(y + (height - knobHeight) * 0.5), Math.round(knobWidth), Math.round(knobHeight));
            }
        }
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(prev);
    }
    getValue() {
        return this.value;
    }
    getVisualValue() {
        if (this.animateTime > 0 && this.animateDuration > 0) {
            const t = 1 - this.animateTime / this.animateDuration;
            const smooth = t * t * (3 - 2 * t);
            return this.animateFromValue + (this.value - this.animateFromValue) * smooth;
        }
        return this.value;
    }
    getPercent() {
        return (this.value - this.minV) / (this.maxV - this.minV);
    }
    getVisualPercent() {
        return __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp((this.getVisualValue() - this.minV) / (this.maxV - this.minV), 0, 1);
    }
    getKnobDrawable() {
        return this.disabledFlag && this.style.disabledKnob != null ? this.style.disabledKnob : this.style.knob;
    }
    getKnobPosition() {
        return this.position;
    }
    setValue(value, fireChanged = true) {
        value = this.clamp(Math.round(value / this.stepSizeV) * this.stepSizeV);
        const oldValue = this.value;
        if (value === oldValue) return false;
        const oldVisualValue = this.getVisualValue();
        this.value = value;
        const changeEvent = fireChanged ? new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["ChangeEvent"]() : null;
        const cancelled = changeEvent != null && this.fire(changeEvent);
        if (cancelled) this.value = oldValue;
        else if (this.animateDuration > 0) {
            this.animateFromValue = oldVisualValue;
            this.animateTime = this.animateDuration;
        }
        return !cancelled;
    }
    clamp(value) {
        return __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(value, this.minV, this.maxV);
    }
    setRange(min, max) {
        if (min > max) throw new Error('min must be <= max');
        this.minV = min;
        this.maxV = max;
        if (this.value < min) this.setValue(min);
        else if (this.value > max) this.setValue(max);
    }
    getPrefWidth() {
        if (this.vertical) {
            const knob = this.getKnobDrawable();
            const bg = this.style.background;
            return Math.max(knob == null ? 0 : knob.getMinWidth(), bg == null ? 0 : bg.getMinWidth());
        }
        return 140;
    }
    getPrefHeight() {
        if (this.vertical) return 140;
        const knob = this.getKnobDrawable();
        const bg = this.disabledFlag && this.style.disabledBackground != null ? this.style.disabledBackground : this.style.background;
        return Math.max(knob == null ? 0 : knob.getMinHeight(), bg == null ? 0 : bg.getMinHeight());
    }
    getMinValue() {
        return this.minV;
    }
    getMaxValue() {
        return this.maxV;
    }
    getStepSize() {
        return this.stepSizeV;
    }
    setStepSize(stepSize) {
        if (stepSize <= 0) throw new Error(`steps must be > 0: ${stepSize}`);
        this.stepSizeV = stepSize;
    }
    setAnimateDuration(duration) {
        this.animateDuration = duration;
    }
    setRound(round) {
        this.round = round;
    }
    isDisabled() {
        return this.disabledFlag;
    }
    setDisabled(disabled) {
        this.disabledFlag = disabled;
        this.disabled = disabled;
    }
    isVertical() {
        return this.vertical;
    }
}
class SliderStyle extends ProgressBarStyle {
    knobOver = null;
    knobDown = null;
}
class Slider extends ProgressBar {
    draggingPointer = null;
    mouseOver = false;
    snapValues = null;
    snapThreshold = 0;
    constructor(min, max, stepSize, vertical = false, style){
        super(min, max, stepSize, vertical, style ?? sceneStyle('slider') ?? new SliderStyle());
        this.addListener(new class extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputListener"] {
            enter(_e, _x, _y, pointer, _from) {
                if (pointer === -1) __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].graphics?.requestCursor('pointer');
            }
            exit(_e, _x, _y, pointer, _to) {
                if (pointer === -1) __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].graphics?.requestCursor('default');
            }
        }());
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        const self = this;
        this.addListener(new class extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputListener"] {
            touchDown(_e, x, y, pointer, _button) {
                if (self.isDisabled()) return false;
                if (self.draggingPointer != null) return false;
                self.draggingPointer = pointer;
                self.calculatePositionAndValue(x, y);
                return true;
            }
            touchUp(_e, x, y, pointer, _button) {
                if (pointer !== self.draggingPointer) return;
                self.draggingPointer = null;
                if (!self.calculatePositionAndValue(x, y)) {
                    self.fire(new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["ChangeEvent"]());
                }
            }
            touchDragged(_e, x, y, pointer) {
                if (pointer !== self.draggingPointer) return;
                self.calculatePositionAndValue(x, y);
            }
            enter(_e, _x, _y, pointer, _from) {
                if (pointer === -1) self.mouseOver = true;
            }
            exit(_e, _x, _y, pointer, _to) {
                if (pointer === -1) self.mouseOver = false;
            }
        }());
    }
    getStyle() {
        return this.style;
    }
    getKnobDrawable() {
        const style = this.getStyle();
        return this.isDisabled() && style.disabledKnob != null ? style.disabledKnob : this.isDragging() && style.knobDown != null ? style.knobDown : this.mouseOver && style.knobOver != null ? style.knobOver : style.knob;
    }
    calculatePositionAndValue(x, y) {
        const style = this.getStyle();
        const knob = this.getKnobDrawable();
        const bg = this.isDisabled() && style.disabledBackground != null ? style.disabledBackground : style.background;
        let value;
        const oldPosition = this.position;
        const min = this.getMinValue();
        const max = this.getMaxValue();
        if (this.vertical) {
            const height = this.getHeight() - (bg ? bg.getTopHeight() + bg.getBottomHeight() : 0);
            const knobHeight = knob == null ? 0 : knob.getMinHeight();
            const range = height - knobHeight;
            // y-down: y=0 is the top; the max value is at the top (like upstream)
            this.position = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(y - (bg ? bg.getBottomHeight() : 0) - knobHeight * 0.5, 0, Math.max(0, range));
            value = max - (max - min) * (range > 0 ? this.position / range : 0);
        } else {
            const width = this.getWidth() - (bg ? bg.getLeftWidth() + bg.getRightWidth() : 0);
            const knobWidth = knob == null ? 0 : knob.getMinWidth();
            this.position = x - (bg ? bg.getLeftWidth() : 0) - knobWidth * 0.5;
            value = min + (max - min) * (width - knobWidth > 0 ? this.position / (width - knobWidth) : 0);
            this.position = Math.max(0, this.position);
            this.position = Math.min(width - knobWidth, this.position);
        }
        const oldValue = value;
        const input = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].input;
        const shift = input != null && (input.keyDown(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].shiftLeft) || input.keyDown(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].shiftRight)) || false;
        if (!shift) value = this.snap(value);
        const valueSet = this.setValue(value);
        if (value === oldValue) this.position = oldPosition;
        return valueSet;
    }
    moved(listener) {
        this.changed(()=>listener(this.getValue()));
    }
    snap(value) {
        if (this.snapValues == null) return value;
        for (const v of this.snapValues){
            if (Math.abs(value - v) <= this.snapThreshold) return v;
        }
        return value;
    }
    setSnapToValues(values, threshold) {
        this.snapValues = values;
        this.snapThreshold = threshold;
    }
    isDragging() {
        return this.draggingPointer != null;
    }
}
class TextFieldStyle extends Style {
    font = null;
    fontColor = null;
    focusedFontColor = null;
    disabledFontColor = null;
    background = null;
    focusedBackground = null;
    disabledBackground = null;
    invalidBackground = null;
    cursor = null;
    selection = null;
    messageFont = null;
    messageFontColor = null;
}
const TextFieldFilter = {
    digitsOnly: {
        acceptChar (_f, c) {
            return c >= '0' && c <= '9';
        }
    },
    floatsOnly: {
        acceptChar (f, c) {
            return c >= '0' && c <= '9' || !f.getText().includes('.') && c === '.';
        }
    }
};
let hiddenInput = null;
let hiddenInputOwner = null;
class TextField extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["Element"] {
    static keyRepeatInitialTime = 0.4;
    static keyRepeatTime = 0.1;
    textStr = '';
    cursor = 0;
    selectionStart = 0;
    hasSelection = false;
    displayText = '';
    fontOffset = 0;
    textHeight = 16;
    textOffset = 0;
    style;
    validator = null;
    filter = null;
    disabledFlag = false;
    focusTraversal = true;
    passwordMode = false;
    renderOffset = 0;
    cursorOn = true;
    lastBlink = 0;
    programmaticChangeEvents = false;
    messageText = null;
    textHAlign = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left;
    selectionX = 0;
    selectionWidth = 0;
    visibleTextStart = 0;
    visibleTextEnd = 0;
    maxLength = 0;
    blinkTime = 0.32;
    glyphPositions = [
        0
    ];
    usingHiddenInput = false;
    lastChangeTime = 0;
    constructor(text = '', style){
        super();
        this.style = style ?? sceneStyle('textField') ?? (()=>{
            const s = new TextFieldStyle();
            s.font = defaultFont();
            s.fontColor = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"].white;
            return s;
        })();
        this.textHeight = TextField.textHeightOf(this.style.font);
        this.initialize();
        this.setText(text);
        this.setSize(this.getPrefWidth(), this.getPrefHeight());
    }
    initialize() {
        this.addListener(this.createInputListener());
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        const self = this;
        this.addListener(new class extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputListener"] {
            enter(_e, _x, _y, pointer, _from) {
                if (pointer === -1) __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].graphics?.requestCursor('text');
            }
            exit(_e, _x, _y, pointer, _to) {
                if (pointer === -1) __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].graphics?.requestCursor('default');
            }
        }());
        this.addListener(new class extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["FocusListener"] {
            keyboardFocusChanged(_event, _element, focused) {
                if (focused) self.focusHiddenInput();
                else self.removeHiddenInput();
            }
        }());
    }
    createInputListener() {
        return new TextFieldClickListener(this);
    }
    getStyle() {
        return this.style;
    }
    setStyle(style) {
        if (style == null) throw new Error('style cannot be null.');
        this.style = style;
        this.textHeight = TextField.textHeightOf(style.font);
        this.invalidateHierarchy();
    }
    /**
   * arc TextField L228: textHeight = capHeight - descent*2 (arc descent is
   * negative; this port's font.data.descent is the positive distance below
   * the baseline, so the arc formula becomes capHeight + 2*descent).
   */ static textHeightOf(font) {
        return font ? font.capHeight + 2 * font.data.descent : 16;
    }
    // -- hidden DOM input for IME / native text editing ----------------------
    focusHiddenInput() {
        if (typeof document === 'undefined' || this.usingHiddenInput) return;
        this.usingHiddenInput = true;
        // eslint-disable-next-line @typescript-eslint/no-this-alias -- module-scoped owner tracking
        hiddenInputOwner = this;
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        const self = this;
        if (!hiddenInput) {
            hiddenInput = document.createElement('input');
            hiddenInput.type = 'text';
            hiddenInput.autocomplete = 'off';
            hiddenInput.spellcheck = false;
            hiddenInput.tabIndex = -1;
            Object.assign(hiddenInput.style, {
                position: 'fixed',
                top: '0px',
                left: '0px',
                width: '1px',
                height: '1px',
                opacity: '0.01',
                border: 'none',
                zIndex: '-1',
                pointerEvents: 'none'
            });
            document.body.appendChild(hiddenInput);
        }
        const input = hiddenInput;
        input.value = self.textStr;
        input.maxLength = self.maxLength > 0 ? self.maxLength : 524288;
        input.oninput = ()=>{
            self.syncFromHiddenInput();
        };
        input.onkeydown = (ev)=>{
            self.hiddenKeyDown(ev);
        };
        input.onblur = ()=>{
            if (hiddenInputOwner === self) {
                const scene = self.getScene();
                if (scene && scene.getKeyboardFocus() === self) scene.setKeyboardFocus(null);
            }
        };
        // focus async so the current click event finishes
        setTimeout(()=>{
            if (hiddenInputOwner === self) {
                input.focus({
                    preventScroll: true
                });
                input.setSelectionRange(self.cursor, self.hasSelection ? self.selectionStart : self.cursor);
            }
        }, 0);
    }
    removeHiddenInput() {
        if (!this.usingHiddenInput) return;
        this.usingHiddenInput = false;
        if (hiddenInputOwner === this) {
            hiddenInputOwner = null;
            if (hiddenInput) {
                hiddenInput.oninput = null;
                hiddenInput.onkeydown = null;
                hiddenInput.onblur = null;
                hiddenInput.blur();
            }
        }
    }
    syncFromHiddenInput() {
        const input = hiddenInput;
        if (!input || hiddenInputOwner !== this) return;
        const value = input.value;
        this.cursor = input.selectionStart ?? value.length;
        const selEnd = input.selectionEnd ?? this.cursor;
        if (selEnd !== this.cursor) {
            this.selectionStart = selEnd;
            this.hasSelection = true;
        } else {
            this.hasSelection = false;
        }
        if (value !== this.textStr) {
            this.changeText(this.textStr, value);
            this.updateDisplayText();
        }
    }
    hiddenKeyDown(ev) {
        const input = hiddenInput;
        if (!input || hiddenInputOwner !== this) return;
        let handled = true;
        switch(ev.key){
            case 'Escape':
                {
                    const scene = this.getScene();
                    scene?.setKeyboardFocus(null);
                    break;
                }
            case 'Enter':
                this.fire(new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["ChangeEvent"]());
                if (this.focusTraversal) {
                    this.getScene()?.setKeyboardFocus(null);
                }
                break;
            case 'ArrowLeft':
            case 'ArrowRight':
            case 'Home':
            case 'End':
                handled = false; // native caret movement, then re-sync
                setTimeout(()=>this.syncFromHiddenInput(), 0);
                break;
            default:
                handled = false;
        }
        if (handled) ev.preventDefault();
    }
    // -- measurement ---------------------------------------------------------
    updateDisplayText() {
        const font = this.style.font;
        if (!font) {
            this.displayText = this.textStr;
            this.glyphPositions = [
                0
            ];
            return;
        }
        let text = this.textStr;
        if (this.passwordMode) text = '\u2022'.repeat(text.length);
        this.displayText = text;
        this.glyphPositions = [
            0
        ];
        let x = 0;
        for(let i = 0; i < text.length; i++){
            this.glyphPositions.push(x);
            x += font.getWidth(text[i]);
        }
        this.glyphPositions.push(x);
        this.fontOffset = 0;
        if (this.selectionStart > text.length) this.selectionStart = text.length;
    }
    calculateOffsets() {
        let visibleWidth = this.getWidth();
        const background = this.getBackgroundDrawable();
        if (background != null) visibleWidth -= background.getLeftWidth() + background.getRightWidth();
        const glyphPositions = this.glyphPositions;
        const glyphCount = glyphPositions.length;
        this.cursor = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(this.cursor, 0, glyphCount - 1);
        const distance = glyphPositions[Math.max(0, this.cursor - 1)] + this.renderOffset;
        if (distance <= 0) this.renderOffset -= distance;
        else {
            const index = Math.min(glyphCount - 1, this.cursor + 1);
            const minX = glyphPositions[index] - visibleWidth;
            if (-this.renderOffset < minX) this.renderOffset = -minX;
        }
        let maxOffset = 0;
        const width = glyphPositions[__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(glyphCount - 1, 0, glyphCount - 1)];
        for(let i = glyphCount - 2; i >= 0; i--){
            const x = glyphPositions[i];
            if (width - x > visibleWidth) break;
            maxOffset = x;
        }
        if (-this.renderOffset > maxOffset) this.renderOffset = -maxOffset;
        this.visibleTextStart = 0;
        let startX = 0;
        for(let i = 0; i < glyphCount; i++){
            if (glyphPositions[i] >= -this.renderOffset) {
                this.visibleTextStart = Math.max(0, i);
                startX = glyphPositions[i];
                break;
            }
        }
        const length = Math.min(this.displayText.length, glyphCount - 1);
        this.visibleTextEnd = Math.min(length, this.cursor + 1);
        for(; this.visibleTextEnd <= length; this.visibleTextEnd++){
            if (glyphPositions[this.visibleTextEnd] > startX + visibleWidth) break;
        }
        this.visibleTextEnd = Math.max(0, this.visibleTextEnd - 1);
        if ((this.textHAlign & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].left) === 0) {
            this.textOffset = visibleWidth - (glyphPositions[this.visibleTextEnd] - startX);
            if ((this.textHAlign & __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].center) !== 0) this.textOffset = Math.round(this.textOffset * 0.5);
        } else {
            this.textOffset = startX + this.renderOffset;
        }
        if (this.hasSelection) {
            const minIndex = Math.min(this.cursor, this.selectionStart);
            const maxIndex = Math.max(this.cursor, this.selectionStart);
            const minX = Math.max(glyphPositions[minIndex] - glyphPositions[this.visibleTextStart], -this.textOffset);
            const maxX = Math.min(glyphPositions[maxIndex] - glyphPositions[this.visibleTextStart], visibleWidth - this.textOffset);
            this.selectionX = minX;
            this.selectionWidth = maxX - minX;
        }
    }
    getBackgroundDrawable() {
        const stage = this.getScene();
        const focused = stage != null && stage.getKeyboardFocus() === this;
        return this.disabledFlag && this.style.disabledBackground != null ? this.style.disabledBackground : this.style.invalidBackground != null && !this.isValid() ? this.style.invalidBackground : focused && this.style.focusedBackground != null ? this.style.focusedBackground : this.style.background;
    }
    // -- drawing --------------------------------------------------------------
    draw(batch) {
        super.draw(batch);
        const stage = this.getScene();
        const focused = stage != null && stage.getKeyboardFocus() === this;
        const font = this.style.font;
        const fontColor = this.disabledFlag && this.style.disabledFontColor != null ? this.style.disabledFontColor : focused && this.style.focusedFontColor != null ? this.style.focusedFontColor : this.style.fontColor;
        const selection = this.style.selection;
        const cursorPatch = this.style.cursor;
        const background = this.getBackgroundDrawable();
        const prev = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].getColor();
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(this.color.r, this.color.g, this.color.b, this.color.a * this.parentAlpha);
        let bgLeftWidth = 0;
        if (background != null) {
            background.draw(batch, this.x, this.y, this.getWidth(), this.getHeight());
            bgLeftWidth = background.getLeftWidth();
        }
        if (!font) {
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(prev);
            return;
        }
        const textTop = this.getTextTop();
        this.calculateOffsets();
        if (focused && this.hasSelection && selection != null) {
            selection.draw(batch, this.x + bgLeftWidth + this.textOffset + this.selectionX + this.fontOffset, this.y + textTop, this.selectionWidth, this.textHeight);
        }
        if (this.displayText.length === 0) {
            if (!focused && this.messageText != null) {
                const messageColor = this.style.messageFontColor ?? __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"].gray;
                // font.draw y = cap-line (arc: y + textY where textY is the cap-line)
                font.draw(this.messageText, this.x + bgLeftWidth + this.textOffset, textTop + font.data.descent, messageColor);
            }
        } else {
            font.draw(this.displayText, this.x + bgLeftWidth + this.textOffset, textTop + font.data.descent, fontColor ?? __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"].white);
        }
        if (focused && !this.disabledFlag) {
            this.blink();
            if (this.cursorOn && cursorPatch != null) {
                cursorPatch.draw(batch, this.x + bgLeftWidth + this.textOffset + this.glyphPositions[this.cursor] - this.glyphPositions[this.visibleTextStart] + this.fontOffset, this.y + textTop, cursorPatch.getMinWidth(), this.textHeight);
            }
        }
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(prev);
    }
    /**
   * y-down: top of the text selection/cursor box = cap-line - descent.
   * The cap-line (font.draw y) is at getTextTop() + descent; the box spans
   * [cap-line - descent, cap-line + capHeight + descent] exactly like arc's
   * drawSelection/drawCursor (TextField.java L374-402, y-up).
   */ getTextTop() {
        const background = this.getBackgroundDrawable();
        let top = (this.getHeight() - this.textHeight) / 2;
        if (background != null) {
            const bgTop = background.getTopHeight();
            const bgBottom = background.getBottomHeight();
            top = bgTop + (this.getHeight() - bgTop - bgBottom - this.textHeight) / 2;
        }
        return top;
    }
    blink() {
        const time = Date.now();
        if ((time - this.lastBlink) / 1000 > this.blinkTime) {
            this.cursorOn = !this.cursorOn;
            this.lastBlink = time;
        }
    }
    isValid() {
        return this.validator == null || this.validator(this.textStr);
    }
    // -- text editing ----------------------------------------------------------
    copy() {
        if (this.hasSelection && !this.passwordMode) {
            const text = this.textStr.substring(Math.min(this.cursor, this.selectionStart), Math.max(this.cursor, this.selectionStart));
            void navigator?.clipboard?.writeText?.(text);
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].app?.setClipboard(text);
        }
    }
    cut(fireChangeEvent = this.programmaticChangeEvents) {
        if (this.hasSelection && !this.passwordMode) {
            this.copy();
            this.cursor = this.deleteText(fireChangeEvent);
            this.updateDisplayText();
            this.syncHiddenInput();
        }
    }
    paste(content, fireChangeEvent = true) {
        if (content == null) return;
        let buffer = '';
        let textLength = this.textStr.length;
        if (this.hasSelection) textLength -= Math.abs(this.cursor - this.selectionStart);
        for(let i = 0; i < content.length; i++){
            if (!this.withinMaxLength(textLength + buffer.length)) break;
            const c = content[i];
            if (c === '\r' || c === '\n') continue;
            if (this.filter != null && !this.filter.acceptChar(this, c)) continue;
            buffer += c;
        }
        if (this.hasSelection) this.cursor = this.deleteText(false);
        const newText = this.insert(this.cursor, buffer, this.textStr);
        if (fireChangeEvent) this.changeText(this.textStr, newText);
        else this.textStr = newText;
        this.updateDisplayText();
        this.cursor += buffer.length;
        this.syncHiddenInput();
    }
    insert(position, text, to) {
        if (to.length === 0) return text;
        return to.substring(0, position) + text + to.substring(position);
    }
    deleteText(fireChangeEvent) {
        const from = this.selectionStart;
        const to = this.cursor;
        const minIndex = Math.min(from, to);
        const maxIndex = Math.max(from, to);
        const newText = (minIndex > 0 ? this.textStr.substring(0, minIndex) : '') + (maxIndex < this.textStr.length ? this.textStr.substring(maxIndex) : '');
        if (fireChangeEvent) this.changeText(this.textStr, newText);
        else this.textStr = newText;
        this.clearSelection();
        return minIndex;
    }
    withinMaxLength(size) {
        return this.maxLength <= 0 || size < this.maxLength;
    }
    changeText(oldText, newText) {
        if (newText === oldText) return false;
        this.textStr = newText;
        const changeEvent = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["ChangeEvent"]();
        const cancelled = this.fire(changeEvent);
        if (cancelled) this.textStr = oldText;
        return !cancelled;
    }
    getMaxLength() {
        return this.maxLength;
    }
    setMaxLength(maxLength) {
        this.maxLength = maxLength;
        if (hiddenInput && hiddenInputOwner === this) hiddenInput.maxLength = maxLength > 0 ? maxLength : 524288;
    }
    clearText() {
        this.setText('');
    }
    getProgrammaticChangeEvents() {
        return this.programmaticChangeEvents;
    }
    setProgrammaticChangeEvents(v) {
        this.programmaticChangeEvents = v;
    }
    appendText(str) {
        if (str == null) str = '';
        this.clearSelection();
        this.cursor = this.textStr.length;
        this.paste(str, this.programmaticChangeEvents);
    }
    getText() {
        return this.textStr;
    }
    setText(str) {
        if (str == null) str = '';
        if (str === this.textStr) {
            this.syncHiddenInput();
            return;
        }
        this.clearSelection();
        const oldText = this.textStr;
        this.textStr = '';
        this.paste(str, false);
        if (this.programmaticChangeEvents) this.changeText(oldText, this.textStr);
        this.cursor = 0;
        this.syncHiddenInput();
    }
    syncHiddenInput() {
        if (hiddenInput && hiddenInputOwner === this) {
            if (hiddenInput.value !== this.textStr) hiddenInput.value = this.textStr;
            hiddenInput.setSelectionRange(this.cursor, this.cursor);
        }
    }
    getSelectionStart() {
        return this.selectionStart;
    }
    getSelection() {
        return this.hasSelection ? this.textStr.substring(Math.min(this.selectionStart, this.cursor), Math.max(this.selectionStart, this.cursor)) : '';
    }
    setSelection(selectionStart, selectionEnd) {
        if (selectionStart < 0 || selectionEnd < 0) throw new Error('selectionStart/End must be >= 0');
        selectionStart = Math.min(this.textStr.length, selectionStart);
        selectionEnd = Math.min(this.textStr.length, selectionEnd);
        if (selectionEnd === selectionStart) {
            this.clearSelection();
            return;
        }
        if (selectionEnd < selectionStart) {
            const temp = selectionEnd;
            selectionEnd = selectionStart;
            selectionStart = temp;
        }
        this.hasSelection = true;
        this.selectionStart = selectionStart;
        this.cursor = selectionEnd;
        this.syncHiddenInput();
    }
    selectAll() {
        this.setSelection(0, this.textStr.length);
    }
    clearSelection() {
        this.hasSelection = false;
    }
    getCursorPosition() {
        return this.cursor;
    }
    setCursorPosition(cursorPosition) {
        if (cursorPosition < 0) throw new Error('cursorPosition must be >= 0');
        this.clearSelection();
        this.cursor = Math.min(cursorPosition, this.textStr.length);
        this.syncHiddenInput();
    }
    getFilter() {
        return this.filter;
    }
    setFilter(filter) {
        this.filter = filter;
    }
    getValidator() {
        return this.validator;
    }
    setValidator(validator) {
        this.validator = validator;
    }
    setFocusTraversal(v) {
        this.focusTraversal = v;
    }
    getMessageText() {
        return this.messageText;
    }
    setMessageText(messageText) {
        if (messageText != null && (messageText.startsWith('$') || messageText.startsWith('@')) && __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].bundle != null && __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].bundle.has(messageText.substring(1))) {
            this.messageText = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].bundle.get(messageText.substring(1));
        } else {
            this.messageText = messageText;
        }
    }
    setAlignment(alignment) {
        this.textHAlign = alignment;
    }
    isPasswordMode() {
        return this.passwordMode;
    }
    setPasswordMode(passwordMode) {
        this.passwordMode = passwordMode;
        this.updateDisplayText();
    }
    setBlinkTime(blinkTime) {
        this.blinkTime = blinkTime;
    }
    isDisabled() {
        return this.disabledFlag;
    }
    setDisabled(disabled) {
        this.disabledFlag = disabled;
        this.disabled = disabled;
    }
    getPrefWidth() {
        return 150;
    }
    getPrefHeight() {
        let topAndBottom = 0, minHeight = 0;
        if (this.style.background != null) {
            topAndBottom = Math.max(topAndBottom, this.style.background.getBottomHeight() + this.style.background.getTopHeight());
            minHeight = Math.max(minHeight, this.style.background.getMinHeight());
        }
        if (this.style.focusedBackground != null) {
            topAndBottom = Math.max(topAndBottom, this.style.focusedBackground.getBottomHeight() + this.style.focusedBackground.getTopHeight());
            minHeight = Math.max(minHeight, this.style.focusedBackground.getMinHeight());
        }
        if (this.style.disabledBackground != null) {
            topAndBottom = Math.max(topAndBottom, this.style.disabledBackground.getBottomHeight() + this.style.disabledBackground.getTopHeight());
            minHeight = Math.max(minHeight, this.style.disabledBackground.getMinHeight());
        }
        return Math.max(topAndBottom + this.textHeight, minHeight);
    }
}
class TextFieldClickListener extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["ClickListener"] {
    field;
    constructor(field){
        super(), this.field = field;
    }
    clicked(_event, x, _y) {
        const field = this.field;
        const count = this.getTapCount() % 4;
        if (count === 0) field.clearSelection();
        if (count === 2) {
            const range = wordUnderCursorIndex(field, letterUnderCursor(field, x));
            field.setSelection(range[0], range[1]);
        }
        if (count === 3) field.selectAll();
    }
    touchDown(event, x, y, pointer, button) {
        if (!super.touchDown(event, x, y, pointer, button)) return false;
        const field = this.field;
        if (pointer === 0 && button !== __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].mouseLeft) return false;
        if (field.isDisabled()) return true;
        field.setCursorPosition(letterUnderCursor(field, x));
        field.selectionStart = field.cursor;
        const stage = field.getScene();
        if (stage != null) stage.setKeyboardFocus(field);
        field.hasSelection = true;
        return true;
    }
    touchDragged(event, x, y, pointer) {
        super.touchDragged(event, x, y, pointer);
        this.field.setCursorPosition(letterUnderCursor(this.field, x));
    }
    touchUp(event, x, y, pointer, button) {
        const field = this.field;
        const f = field;
        if (f.selectionStart === f.cursor) f.hasSelection = false;
        super.touchUp(event, x, y, pointer, button);
    }
    keyDown(event, keycode) {
        const field = this.field;
        const f = field;
        if (field.isDisabled()) return false;
        if (f.usingHiddenInput) return true; // the hidden DOM input handles keys
        field.setCursorPosition(f.cursor);
        const stage = field.getScene();
        if (stage == null || stage.getKeyboardFocus() !== field) return false;
        const input = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].input;
        const ctrl = input != null && input.ctrl() && !input.alt();
        const jump = ctrl && !f.passwordMode;
        if (ctrl && keycode != null) {
            if (keycode === __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].v) {
                void (async ()=>{
                    const clip = await (navigator?.clipboard?.readText?.() ?? Promise.resolve(null));
                    field.paste(clip, true);
                })();
                return true;
            }
            if (keycode === __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].c || keycode === __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].insert) {
                field.copy();
                return true;
            }
            if (keycode === __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].x) {
                field.cut(true);
                return true;
            }
            if (keycode === __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].a) {
                field.selectAll();
                return true;
            }
        }
        const shift = input != null && input.shift();
        if (shift) {
            const temp = f.cursor;
            if (keycode === __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].left) f.moveCursor(false, jump);
            else if (keycode === __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].right) f.moveCursor(true, jump);
            else if (keycode === __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].home) f.cursor = 0;
            else if (keycode === __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].end) f.cursor = field.getText().length;
            else return false;
            if (!f.hasSelection) {
                f.selectionStart = temp;
                f.hasSelection = true;
            }
        } else {
            if (keycode === __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].left) {
                f.moveCursor(false, jump);
                field.clearSelection();
            } else if (keycode === __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].right) {
                f.moveCursor(true, jump);
                field.clearSelection();
            } else if (keycode === __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].home) {
                f.cursor = 0;
                field.clearSelection();
            } else if (keycode === __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].end) {
                f.cursor = field.getText().length;
                field.clearSelection();
            } else if (keycode === __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].escape || keycode === __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].back) {
                stage.setKeyboardFocus(null);
            } else {
                return false;
            }
        }
        f.cursor = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(f.cursor, 0, field.getText().length);
        return true;
    }
    keyTyped(event, character) {
        const field = this.field;
        const f = field;
        if (field.isDisabled()) return false;
        if (f.usingHiddenInput) return true;
        const stage = field.getScene();
        if (stage == null || stage.getKeyboardFocus() !== field) return false;
        const ch = character;
        if (ch === '\u007f' || ch === '\b' || ch === '\t' || ch === '\r' || ch === '\n') {
            if (ch === '\b' || ch === '\u007f') {
                const deleteChar = ch === '\u007f';
                const oldText = f.textStr;
                const oldCursor = f.cursor;
                if (f.hasSelection) {
                    f.cursor = f.deleteText(true);
                } else if (!deleteChar && f.cursor > 0) {
                    f.textStr = f.textStr.substring(0, f.cursor - 1) + f.textStr.substring(f.cursor);
                    f.cursor--;
                    f.renderOffset = 0;
                    f.changeText(oldText, f.textStr);
                } else if (deleteChar && f.cursor < f.textStr.length) {
                    f.textStr = f.textStr.substring(0, f.cursor) + f.textStr.substring(f.cursor + 1);
                    f.changeText(oldText, f.textStr);
                }
                f.updateDisplayText();
                field.setCursorPosition(f.cursor);
                return true;
            }
            // tab/enter: release focus (traversal)
            stage.setKeyboardFocus(null);
            return true;
        }
        if (ch < ' ') return false;
        if (f.filter != null && !f.filter.acceptChar(field, ch)) return true;
        if (!f.withinMaxLength(f.textStr.length)) return true;
        const oldText = f.textStr;
        if (f.hasSelection) f.cursor = f.deleteText(false);
        f.textStr = f.insert(f.cursor, ch, f.textStr);
        f.cursor++;
        f.changeText(oldText, f.textStr);
        f.updateDisplayText();
        field.setCursorPosition(f.cursor);
        return true;
    }
}
/** letter index under local x (uses protected glyph positions). */ function letterUnderCursor(field, x) {
    const f = field;
    let px = x - f.textOffset - f.fontOffset + f.glyphPositions[f.visibleTextStart];
    const background = f.getBackgroundDrawable();
    if (background != null) px -= background.getLeftWidth();
    const positions = f.glyphPositions;
    const n = positions.length;
    for(let i = 1; i < n; i++){
        if (positions[i] > px) {
            if (positions[i] - px <= px - positions[i - 1]) return i;
            return i - 1;
        }
    }
    return n - 1;
}
function wordUnderCursorIndex(field, at) {
    const text = field.getText();
    let right = text.length, left = 0;
    const isWord = (c)=>/[a-zA-Z0-9]/.test(c);
    if (at >= text.length) {
        left = text.length;
        right = 0;
    } else {
        for(let index = at; index < right; index++){
            if (!isWord(text[index])) {
                right = index;
                break;
            }
        }
        for(let index = at - 1; index > -1; index--){
            if (!isWord(text[index])) {
                left = index + 1;
                break;
            }
        }
    }
    return [
        left,
        right
    ];
}
/** word-jump cursor movement (arc TextField.moveCursor). */ TextField.prototype.moveCursor = function(forward, jump) {
    const f = this;
    const text = this.getText();
    const limit = forward ? text.length : 0;
    const isWord = (c)=>/[a-zA-Z0-9]/.test(c);
    const continueCursor = (index, offset)=>isWord(text[index + offset]);
    if (forward) {
        while(++f.cursor < limit && jump){
            if (!continueCursor(f.cursor, 0)) break;
        }
    } else {
        while(--f.cursor > limit && jump){
            if (!continueCursor(f.cursor, -1)) break;
        }
    }
    f.cursor = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(f.cursor, 0, text.length);
};
class ScrollPaneStyle extends Style {
    background = null;
    corner = null;
    hScroll = null;
    hScrollKnob = null;
    vScroll = null;
    vScrollKnob = null;
}
class ScrollPane extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$table$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Table"] {
    hScrollBounds = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Rect"]();
    vScrollBounds = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Rect"]();
    hKnobBounds = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Rect"]();
    vKnobBounds = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Rect"]();
    widgetAreaBounds = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Rect"]();
    disableX = false;
    disableY = false;
    scrollX = false;
    scrollY = false;
    vScrollOnRight = true;
    hScrollOnBottom = true;
    amountX = 0;
    amountY = 0;
    visualAmountX = 0;
    visualAmountY = 0;
    maxX = 0;
    maxY = 0;
    touchScrollH = false;
    touchScrollV = false;
    areaWidth = 0;
    areaHeight = 0;
    fadeAlpha = 1;
    fadeAlphaSeconds = 1;
    fadeDelay = 0;
    fadeDelaySeconds = 1;
    flickScroll = true;
    velocityX = 0;
    velocityY = 0;
    flingTimer = 0;
    flingTime = 1;
    draggingPointer = null;
    style;
    widget = null;
    fadeScrollBars = false;
    smoothScrolling = true;
    overscrollX = true;
    overscrollY = true;
    overscrollDistance = 50;
    overscrollSpeedMin = 30;
    overscrollSpeedMax = 200;
    forceScrollX = false;
    forceScrollY = false;
    clampEnabled = true;
    scrollbarsOnTop = false;
    variableSizeKnobs = true;
    clipEnabled = true;
    lastDragX = 0;
    lastDragY = 0;
    lastDragTime = 0;
    constructor(widget, style){
        super();
        this.style = style ?? sceneStyle('scrollPane') ?? new ScrollPaneStyle();
        this.touchable = 'childrenOnly';
        this.setWidget(widget ?? null);
        this.setSize(150, 150);
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        const self = this;
        // wheel scroll
        this.addListener(new class extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputListener"] {
            scrolled(_e, _x, _y, _sx, amountY) {
                self.resetFade();
                if (self.scrollY) self.setScrollY(self.amountY + self.getMouseWheelY() * amountY);
                return self.scrollX || self.scrollY;
            }
        }());
        // flick scroll (drag + fling) — y-down: dragging down shows earlier content
        this.addListener(new class extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputListener"] {
            touchDown(_e, x, y, pointer, _button) {
                if (self.draggingPointer != null) return false;
                self.draggingPointer = pointer;
                self.lastDragX = x;
                self.lastDragY = y;
                self.lastDragTime = Date.now();
                self.velocityX = 0;
                self.velocityY = 0;
                self.flingTimer = 0;
                self.resetFade();
                return true;
            }
            touchDragged(_e, x, y, pointer) {
                if (pointer !== self.draggingPointer) return;
                const now = Date.now();
                const dt = Math.max(1, now - self.lastDragTime) / 1000;
                const dx = x - self.lastDragX;
                const dy = y - self.lastDragY;
                self.amountX -= dx;
                self.amountY -= dy;
                self.clampScroll();
                self.velocityX = -dx / dt;
                self.velocityY = dy / dt;
                self.lastDragX = x;
                self.lastDragY = y;
                self.lastDragTime = now;
                self.resetFade();
            }
            touchUp(_e, _x, _y, pointer, _button) {
                if (pointer !== self.draggingPointer) return;
                self.draggingPointer = null;
                const speed = Math.sqrt(self.velocityX * self.velocityX + self.velocityY * self.velocityY);
                if (speed > 150 && self.flickScroll) {
                    self.flingTimer = self.flingTime;
                    self.resetFade();
                } else {
                    self.velocityX = 0;
                    self.velocityY = 0;
                }
            }
            enter(_e, _x, _y, pointer, _from) {
                if (pointer === -1) self.requestScroll();
            }
        }());
    }
    requestScroll() {
        // arc Element.requestScroll — unconditional
        const scene = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].scene ?? this.getScene();
        scene?.setScrollFocus(this);
    }
    resetFade() {
        this.fadeAlpha = this.fadeAlphaSeconds;
        this.fadeDelay = this.fadeDelaySeconds;
    }
    cancel() {
        this.draggingPointer = null;
        this.touchScrollH = false;
        this.touchScrollV = false;
        this.flingTimer = 0;
        this.velocityX = 0;
        this.velocityY = 0;
    }
    clampScroll() {
        if (!this.clampEnabled) return;
        this.scrollXFn(this.overscrollX ? __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(this.amountX, -this.overscrollDistance, this.maxX + this.overscrollDistance) : __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(this.amountX, 0, this.maxX));
        this.scrollYFn(this.overscrollY ? __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(this.amountY, -this.overscrollDistance, this.maxY + this.overscrollDistance) : __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(this.amountY, 0, this.maxY));
    }
    getStyle() {
        return this.style;
    }
    setStyle(style) {
        if (style == null) throw new Error('style cannot be null.');
        this.style = style;
        this.invalidateHierarchy();
    }
    act(delta) {
        super.act(delta);
        if (this.fadeAlpha > 0 && this.fadeScrollBars && this.draggingPointer == null && !this.touchScrollH && !this.touchScrollV) {
            this.fadeDelay -= delta;
            if (this.fadeDelay <= 0) this.fadeAlpha = Math.max(0, this.fadeAlpha - delta);
        }
        if (this.flingTimer > 0) {
            this.resetFade();
            const alpha = this.flingTimer / this.flingTime;
            this.amountX -= this.velocityX * alpha * delta;
            this.amountY -= this.velocityY * alpha * delta;
            this.clampScroll();
            if (this.amountX === -this.overscrollDistance) this.velocityX = 0;
            if (this.amountX >= this.maxX + this.overscrollDistance) this.velocityX = 0;
            if (this.amountY === -this.overscrollDistance) this.velocityY = 0;
            if (this.amountY >= this.maxY + this.overscrollDistance) this.velocityY = 0;
            this.flingTimer -= delta;
            if (this.flingTimer <= 0) {
                this.velocityX = 0;
                this.velocityY = 0;
            }
        }
        if (this.smoothScrolling && this.flingTimer <= 0 && this.draggingPointer == null) {
            if (this.visualAmountX !== this.amountX) {
                if (this.visualAmountX < this.amountX) {
                    this.visualScrollX(Math.min(this.amountX, this.visualAmountX + Math.max(200 * delta, (this.amountX - this.visualAmountX) * 7 * delta)));
                } else {
                    this.visualScrollX(Math.max(this.amountX, this.visualAmountX - Math.max(200 * delta, (this.visualAmountX - this.amountX) * 7 * delta)));
                }
            }
            if (this.visualAmountY !== this.amountY) {
                if (this.visualAmountY < this.amountY) {
                    this.visualScrollY(Math.min(this.amountY, this.visualAmountY + Math.max(200 * delta, (this.amountY - this.visualAmountY) * 7 * delta)));
                } else {
                    this.visualScrollY(Math.max(this.amountY, this.visualAmountY - Math.max(200 * delta, (this.visualAmountY - this.amountY) * 7 * delta)));
                }
            }
        } else {
            if (this.visualAmountX !== this.amountX) this.visualScrollX(this.amountX);
            if (this.visualAmountY !== this.amountY) this.visualScrollY(this.amountY);
        }
        if (this.draggingPointer == null) {
            if (this.overscrollX && this.scrollX) {
                if (this.amountX < 0) {
                    this.resetFade();
                    this.amountX += (this.overscrollSpeedMin + (this.overscrollSpeedMax - this.overscrollSpeedMin) * -this.amountX / this.overscrollDistance) * delta;
                    if (this.amountX > 0) this.scrollXFn(0);
                } else if (this.amountX > this.maxX) {
                    this.resetFade();
                    this.amountX -= (this.overscrollSpeedMin + (this.overscrollSpeedMax - this.overscrollSpeedMin) * -(this.maxX - this.amountX) / this.overscrollDistance) * delta;
                    if (this.amountX < this.maxX) this.scrollXFn(this.maxX);
                }
            }
            if (this.overscrollY && this.scrollY) {
                if (this.amountY < 0) {
                    this.resetFade();
                    this.amountY += (this.overscrollSpeedMin + (this.overscrollSpeedMax - this.overscrollSpeedMin) * -this.amountY / this.overscrollDistance) * delta;
                    if (this.amountY > 0) this.scrollYFn(0);
                } else if (this.amountY > this.maxY) {
                    this.resetFade();
                    this.amountY -= (this.overscrollSpeedMin + (this.overscrollSpeedMax - this.overscrollSpeedMin) * -(this.maxY - this.amountY) / this.overscrollDistance) * delta;
                    if (this.amountY < this.maxY) this.scrollYFn(this.maxY);
                }
            }
        }
    }
    setClipEnabled(clip) {
        this.clipEnabled = clip;
    }
    layout() {
        const bg = this.style.background;
        const hScrollKnob = this.style.hScrollKnob;
        const vScrollKnob = this.style.vScrollKnob;
        let bgLeftWidth = 0, bgRightWidth = 0, bgTopHeight = 0, bgBottomHeight = 0;
        if (bg != null) {
            bgLeftWidth = bg.getLeftWidth();
            bgRightWidth = bg.getRightWidth();
            bgTopHeight = bg.getTopHeight();
            bgBottomHeight = bg.getBottomHeight();
        }
        const width = this.getWidth();
        const height = this.getHeight();
        let scrollbarHeight = 0;
        if (hScrollKnob != null) scrollbarHeight = hScrollKnob.getMinHeight();
        if (this.style.hScroll != null) scrollbarHeight = Math.max(scrollbarHeight, this.style.hScroll.getMinHeight());
        let scrollbarWidth = 0;
        if (vScrollKnob != null) scrollbarWidth = vScrollKnob.getMinWidth();
        if (this.style.vScroll != null) scrollbarWidth = Math.max(scrollbarWidth, this.style.vScroll.getMinWidth());
        this.areaWidth = width - bgLeftWidth - bgRightWidth;
        this.areaHeight = height - bgTopHeight - bgBottomHeight;
        if (this.widget == null) return;
        let widgetWidth = this.widget.getPrefWidth();
        let widgetHeight = this.widget.getPrefHeight();
        this.scrollX = this.forceScrollX || widgetWidth > this.areaWidth && !this.disableX;
        this.scrollY = this.forceScrollY || widgetHeight > this.areaHeight && !this.disableY;
        const fade = this.fadeScrollBars;
        if (!fade) {
            if (this.scrollY) {
                this.areaWidth -= scrollbarWidth;
                if (!this.scrollX && widgetWidth > this.areaWidth && !this.disableX) this.scrollX = true;
            }
            if (this.scrollX) {
                this.areaHeight -= scrollbarHeight;
                if (!this.scrollY && widgetHeight > this.areaHeight && !this.disableY) {
                    this.scrollY = true;
                    this.areaWidth -= scrollbarWidth;
                }
            }
        }
        // bounds of the scrollable area (y-down: y from top)
        this.widgetAreaBounds.set(bgLeftWidth, bgTopHeight, this.areaWidth, this.areaHeight);
        if (!fade && !this.scrollbarsOnTop) {
            if (this.scrollX && this.hScrollOnBottom) this.widgetAreaBounds.height -= scrollbarHeight;
            if (this.scrollY && !this.vScrollOnRight) this.widgetAreaBounds.x += scrollbarWidth;
        }
        widgetWidth = this.disableX ? this.areaWidth : Math.max(this.areaWidth, widgetWidth);
        widgetHeight = this.disableY ? this.areaHeight : Math.max(this.areaHeight, widgetHeight);
        this.maxX = widgetWidth - this.areaWidth;
        this.maxY = widgetHeight - this.areaHeight;
        if (fade && this.scrollX && this.scrollY) {
            this.maxY -= scrollbarHeight;
            this.maxX -= scrollbarWidth;
        }
        // arc ScrollPane.layout L481-482: only X is clamped here; the Y clamp is
        // commented out upstream (amountY is left alone until act()'s overscroll
        // spring-back / clampScroll handles it).
        this.scrollXFn(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(this.amountX, 0, this.maxX));
        // this.scrollYFn(Mathf.clamp(this.amountY, 0, this.maxY));
        if (this.scrollX && hScrollKnob != null) {
            const hScrollHeight = hScrollKnob.getMinHeight();
            const boundsX = this.vScrollOnRight ? bgLeftWidth : bgLeftWidth + scrollbarWidth;
            const boundsY = this.hScrollOnBottom ? height - bgBottomHeight - hScrollHeight : bgTopHeight;
            this.hScrollBounds.set(boundsX, boundsY, this.areaWidth, hScrollHeight);
            this.hKnobBounds.width = this.variableSizeKnobs ? Math.max(hScrollKnob.getMinWidth(), Math.trunc(this.hScrollBounds.width * this.areaWidth / Math.max(1, widgetWidth))) : hScrollKnob.getMinWidth();
            this.hKnobBounds.height = hScrollKnob.getMinHeight();
            this.hKnobBounds.x = this.hScrollBounds.x + Math.trunc((this.hScrollBounds.width - this.hKnobBounds.width) * this.getScrollPercentX());
            this.hKnobBounds.y = this.hScrollBounds.y;
        } else {
            this.hScrollBounds.setSize(0, 0);
            this.hKnobBounds.setSize(0, 0);
        }
        if (this.scrollY && vScrollKnob != null) {
            const vScrollWidth = vScrollKnob.getMinWidth();
            const boundsY = bgTopHeight;
            const boundsX = this.vScrollOnRight ? width - bgRightWidth - vScrollWidth : bgLeftWidth;
            this.vScrollBounds.set(boundsX, boundsY, vScrollWidth, this.areaHeight);
            this.vKnobBounds.width = vScrollKnob.getMinWidth();
            this.vKnobBounds.height = this.variableSizeKnobs ? Math.max(vScrollKnob.getMinHeight(), Math.trunc(this.vScrollBounds.height * this.areaHeight / Math.max(1, widgetHeight))) : vScrollKnob.getMinHeight();
            this.vKnobBounds.x = boundsX;
            this.vKnobBounds.y = this.vScrollBounds.y + Math.trunc((this.vScrollBounds.height - this.vKnobBounds.height) * this.getScrollPercentY());
        } else {
            this.vScrollBounds.setSize(0, 0);
            this.vKnobBounds.setSize(0, 0);
        }
        this.widget.setSize(widgetWidth, widgetHeight);
        this.widget.validate();
    }
    draw(batch) {
        if (this.widget == null) return;
        this.validate();
        if (this.scrollX) {
            this.hKnobBounds.x = this.hScrollBounds.x + Math.trunc((this.hScrollBounds.width - this.hKnobBounds.width) * this.getVisualScrollPercentX());
        }
        if (this.scrollY) {
            this.vKnobBounds.y = this.vScrollBounds.y + Math.trunc((this.vScrollBounds.height - this.vKnobBounds.height) * this.getVisualScrollPercentY());
        }
        // widget position (y-down). Java (y-up) is
        //   y -= scrollY ? (maxY - visualAmountY) : maxY
        // with the widget bottom anchored at the area bottom; flipping the axis
        // for y-down anchors the widget TOP at the area TOP, so:
        //   amountY = 0  ->  widget.y = areaY   (first row fully visible)
        //   amountY = maxY -> widget.y = areaY - maxY (last row at the bottom)
        // (maxY is 0 whenever !scrollY, mirroring the Java no-op branch.)
        let y = this.widgetAreaBounds.y;
        if (!this.scrollY) y -= this.maxY;
        else y -= this.visualAmountY;
        let x = this.widgetAreaBounds.x;
        if (this.scrollX) x -= this.visualAmountX;
        // arc ScrollPane.draw L563-577: with non-fading bars drawn ON TOP of the
        // content, the widget is shifted so the end-of-scroll row is not hidden
        // under the bar (y-up "+= bar" = y-down "-= bar"; never set by Mindustry).
        if (!this.fadeScrollBars && this.scrollbarsOnTop) {
            if (this.scrollX && this.hScrollOnBottom) {
                let scrollbarHeight = 0;
                if (this.style.hScrollKnob != null) scrollbarHeight = this.style.hScrollKnob.getMinHeight();
                if (this.style.hScroll != null) scrollbarHeight = Math.max(scrollbarHeight, this.style.hScroll.getMinHeight());
                y -= scrollbarHeight;
            }
            if (this.scrollY && !this.vScrollOnRight) {
                let scrollbarWidth = 0;
                if (this.style.vScrollKnob != null) scrollbarWidth = this.style.vScrollKnob.getMinWidth();
                if (this.style.vScroll != null) scrollbarWidth = Math.max(scrollbarWidth, this.style.vScroll.getMinWidth());
                x += scrollbarWidth;
            }
        }
        this.widget.setPosition(x, y);
        if (this.widget instanceof __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["Group"]) {
            const bounds = this.widgetAreaBounds;
            this.widget.setCullingArea(new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Rect"](-this.widget.x + bounds.x, -this.widget.y + bounds.y, bounds.width, bounds.height));
        }
        const prev = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].getColor();
        if (this.style.background != null) {
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(this.color.r, this.color.g, this.color.b, this.color.a * this.parentAlpha);
            this.style.background.draw(batch, 0, 0, this.getWidth(), this.getHeight());
        }
        // clip to the widget area (scissor in stage space)
        const origin = this.localToStageCoordinates(new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](this.widgetAreaBounds.x, this.widgetAreaBounds.y));
        let clipped = false;
        if (this.clipEnabled) {
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].flush();
            clipped = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["ScissorStack"].push(origin.x, origin.y, this.widgetAreaBounds.width, this.widgetAreaBounds.height);
        }
        if (!this.clipEnabled || clipped) {
            this.drawChildren(batch);
        }
        if (clipped) {
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].flush();
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["ScissorStack"].pop();
        }
        // scrollbars — drawn on top, with the fade alpha applied to the color
        // (arc ScrollPane.draw: color.a * parentAlpha * Interp.fade.apply(fadeAlpha / fadeAlphaSeconds))
        const fadeT = this.fadeAlpha / this.fadeAlphaSeconds;
        const fadeMul = fadeT * fadeT * fadeT * (fadeT * (fadeT * 6 - 15) + 10); // Interp.fade (smootherstep)
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(this.color.r, this.color.g, this.color.b, this.color.a * this.parentAlpha * fadeMul);
        const style = this.style;
        if (this.scrollX && this.scrollY && style.corner != null) {
            style.corner.draw(batch, this.hScrollBounds.x + this.hScrollBounds.width, this.hScrollBounds.y, this.vScrollBounds.width, this.vScrollBounds.y);
        }
        // arc draws NOTHING when the knob style is null (no invented fallback
        // bar — the old port-only gray overlay was the "plain gray rectangle
        // overlapping content" defect; ScrollPane.java L601-613).
        if (this.scrollX) {
            if (style.hScroll != null) style.hScroll.draw(batch, this.hScrollBounds.x, this.hScrollBounds.y, this.hScrollBounds.width, this.hScrollBounds.height);
            if (style.hScrollKnob != null) style.hScrollKnob.draw(batch, this.hKnobBounds.x, this.hKnobBounds.y, this.hKnobBounds.width, this.hKnobBounds.height);
        }
        if (this.scrollY) {
            if (style.vScroll != null) style.vScroll.draw(batch, this.vScrollBounds.x, this.vScrollBounds.y, this.vScrollBounds.width, this.vScrollBounds.height);
            if (style.vScrollKnob != null) style.vScrollKnob.draw(batch, this.vKnobBounds.x, this.vKnobBounds.y, this.vKnobBounds.width, this.vKnobBounds.height);
        }
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(prev);
    }
    getPrefWidth() {
        let width = 0;
        if (this.widget != null) {
            this.validate();
            width = this.widget.getPrefWidth();
        }
        if (this.style.background != null) width += this.style.background.getLeftWidth() + this.style.background.getRightWidth();
        return width;
    }
    getPrefHeight() {
        let height = 0;
        if (this.widget != null) {
            this.validate();
            height = this.widget.getPrefHeight();
        }
        if (this.style.background != null) height += this.style.background.getTopHeight() + this.style.background.getBottomHeight();
        return height;
    }
    getMinWidth() {
        return 0;
    }
    getMinHeight() {
        return 0;
    }
    getWidget() {
        return this.widget;
    }
    setWidget(widget) {
        if (widget === this) throw new Error('widget cannot be the ScrollPane.');
        if (this.widget != null) super.removeChild(this.widget, false);
        this.widget = widget;
        if (widget != null) super.addChild(widget);
        this.invalidate();
    }
    removeChild(actor, unfocus) {
        if (actor !== this.widget) return false;
        this.widget = null;
        return super.removeChild(actor, unfocus !== false);
    }
    hit(x, y, touchable) {
        if (x < 0 || x >= this.getWidth() || y < 0 || y >= this.getHeight()) return null;
        if (this.scrollX && this.hScrollBounds.contains(x, y)) return this;
        if (this.scrollY && this.vScrollBounds.contains(x, y)) return this;
        return super.hit(x, y, touchable);
    }
    scrollXFn(pixelsX) {
        this.amountX = pixelsX;
    }
    scrollYFn(pixelsY) {
        this.amountY = pixelsY;
    }
    visualScrollX(pixelsX) {
        this.visualAmountX = pixelsX;
    }
    visualScrollY(pixelsY) {
        this.visualAmountY = pixelsY;
    }
    getMouseWheelY() {
        return Math.min(this.areaHeight, this.areaHeight * 0.9 / 4);
    }
    setScrollXForce(pixels) {
        this.visualAmountX = pixels;
        this.amountX = pixels;
    }
    getScrollX() {
        return this.amountX;
    }
    setScrollYForce(pixels) {
        this.visualAmountY = pixels;
        this.amountY = pixels;
    }
    getScrollY() {
        return this.amountY;
    }
    updateVisualScroll() {
        this.visualAmountX = this.amountX;
        this.visualAmountY = this.amountY;
    }
    getVisualScrollX() {
        return !this.scrollX ? 0 : this.visualAmountX;
    }
    getVisualScrollY() {
        return !this.scrollY ? 0 : this.visualAmountY;
    }
    getVisualScrollPercentX() {
        return __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(this.visualAmountX / this.maxX, 0, 1);
    }
    getVisualScrollPercentY() {
        return __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(this.visualAmountY / this.maxY, 0, 1);
    }
    getScrollPercentX() {
        if (Number.isNaN(this.amountX / this.maxX)) return 1;
        return __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(this.amountX / this.maxX, 0, 1);
    }
    getScrollPercentY() {
        if (Number.isNaN(this.amountY / this.maxY)) return 1;
        return __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(this.amountY / this.maxY, 0, 1);
    }
    setScrollPercentX(percentX) {
        this.scrollXFn(this.maxX * __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(percentX, 0, 1));
    }
    setScrollPercentY(percentY) {
        this.scrollYFn(this.maxY * __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(percentY, 0, 1));
    }
    setFlickScroll(flickScroll) {
        if (this.flickScroll === flickScroll) return;
        this.flickScroll = flickScroll;
        this.invalidate();
    }
    /** Scrolls so the rect (widget coords, y-down from widget top) is in view. */ scrollTo(x, y, width, height, centerHorizontal = false, centerVertical = false) {
        let amountX = this.amountX;
        if (centerHorizontal) amountX = x - this.areaWidth / 2 + width / 2;
        else {
            if (x + width > amountX + this.areaWidth) amountX = x + width - this.areaWidth;
            if (x < amountX) amountX = x;
        }
        this.scrollXFn(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(amountX, 0, this.maxX));
        // y-down: amountY measures how far the widget top is above the view top
        let amountY = this.amountY;
        if (centerVertical) amountY = y + height / 2 - this.areaHeight / 2;
        else {
            if (y < amountY) amountY = y;
            if (y + height > amountY + this.areaHeight) amountY = y + height - this.areaHeight;
        }
        this.scrollYFn(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(amountY, 0, this.maxY));
    }
    getMaxX() {
        return this.maxX;
    }
    getMaxY() {
        return this.maxY;
    }
    getScrollBarHeight() {
        if (!this.scrollX) return 0;
        let height = 0;
        if (this.style.hScrollKnob != null) height = this.style.hScrollKnob.getMinHeight();
        if (this.style.hScroll != null) height = Math.max(height, this.style.hScroll.getMinHeight());
        return height;
    }
    getScrollBarWidth() {
        if (!this.scrollY) return 0;
        let width = 0;
        if (this.style.vScrollKnob != null) width = this.style.vScrollKnob.getMinWidth();
        if (this.style.vScroll != null) width = Math.max(width, this.style.vScroll.getMinWidth());
        return width;
    }
    getScrollWidth() {
        return this.areaWidth;
    }
    getScrollHeight() {
        return this.areaHeight;
    }
    isScrollX() {
        return this.scrollX;
    }
    isScrollY() {
        return this.scrollY;
    }
    setScrollX(pixels) {
        this.scrollXFn(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(pixels, 0, this.maxX));
    }
    setScrollY(pixels) {
        this.scrollYFn(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Mathf"].clamp(pixels, 0, this.maxY));
    }
    setScrollingDisabled(x, y) {
        this.disableX = x;
        this.disableY = y;
    }
    setScrollingDisabledX(x) {
        this.disableX = x;
    }
    setScrollingDisabledY(y) {
        this.disableY = y;
    }
    isScrollingDisabledX() {
        return this.disableX;
    }
    isScrollingDisabledY() {
        return this.disableY;
    }
    isLeftEdge() {
        return !this.scrollX || this.amountX <= 0;
    }
    isRightEdge() {
        return !this.scrollX || this.amountX >= this.maxX;
    }
    isTopEdge() {
        return !this.scrollY || this.amountY <= 0;
    }
    isBottomEdge() {
        return !this.scrollY || this.amountY >= this.maxY;
    }
    isDragging() {
        return this.draggingPointer != null;
    }
    isPanning() {
        return this.draggingPointer != null;
    }
    isFlinging() {
        return this.flingTimer > 0;
    }
    getVelocityX() {
        return this.velocityX;
    }
    setVelocityX(v) {
        this.velocityX = v;
    }
    getVelocityY() {
        return this.velocityY;
    }
    setVelocityY(v) {
        this.velocityY = v;
    }
    setOverscroll(overscrollX, overscrollY) {
        this.overscrollX = overscrollX;
        this.overscrollY = overscrollY;
    }
    setupOverscroll(distance, speedMin, speedMax) {
        this.overscrollDistance = distance;
        this.overscrollSpeedMin = speedMin;
        this.overscrollSpeedMax = speedMax;
    }
    setForceScroll(x, y) {
        this.forceScrollX = x;
        this.forceScrollY = y;
    }
    setFlingTime(flingTime) {
        this.flingTime = flingTime;
    }
    setClampEnabled(clamp) {
        this.clampEnabled = clamp;
    }
    setScrollBarPositions(bottom, right) {
        this.hScrollOnBottom = bottom;
        this.vScrollOnRight = right;
    }
    setFadeScrollBars(fadeScrollBars) {
        if (this.fadeScrollBars === fadeScrollBars) return;
        this.fadeScrollBars = fadeScrollBars;
        if (!fadeScrollBars) this.fadeAlpha = this.fadeAlphaSeconds;
        this.invalidate();
    }
    setupFadeScrollBars(fadeAlphaSeconds, fadeDelaySeconds) {
        this.fadeAlphaSeconds = fadeAlphaSeconds;
        this.fadeDelaySeconds = fadeDelaySeconds;
    }
    setSmoothScrolling(smoothScrolling) {
        this.smoothScrolling = smoothScrolling;
    }
    setScrollbarsOnTop(scrollbarsOnTop) {
        this.scrollbarsOnTop = scrollbarsOnTop;
        this.invalidate();
    }
    getVariableSizeKnobs() {
        return this.variableSizeKnobs;
    }
    setVariableSizeKnobs(variableSizeKnobs) {
        this.variableSizeKnobs = variableSizeKnobs;
    }
}
class ButtonGroup {
    buttons = [];
    checkedButtons = [];
    minCheckCount;
    maxCheckCount = 1;
    uncheckLastFlag = true;
    lastChecked = null;
    constructor(...buttons){
        this.minCheckCount = buttons.length > 0 ? 0 : 1;
        this.add(...buttons);
        this.minCheckCount = 1;
    }
    add(...buttons) {
        for (const button of buttons){
            if (button == null) throw new Error('button cannot be null.');
            button.buttonGroup = null;
            const shouldCheck = button.isChecked || this.buttons.length < this.minCheckCount;
            button.setChecked(false);
            button.buttonGroup = this;
            this.buttons.push(button);
            button.setChecked(shouldCheck);
        }
    }
    remove(...buttons) {
        for (const button of buttons){
            if (button == null) throw new Error('button cannot be null.');
            button.buttonGroup = null;
            const idx = this.buttons.indexOf(button);
            if (idx !== -1) this.buttons.splice(idx, 1);
            const cidx = this.checkedButtons.indexOf(button);
            if (cidx !== -1) this.checkedButtons.splice(cidx, 1);
        }
    }
    clear() {
        this.buttons.length = 0;
        this.checkedButtons.length = 0;
    }
    canCheck(button, newState) {
        if (button.isChecked === newState) return false;
        if (!newState) {
            if (this.checkedButtons.length <= this.minCheckCount) return false;
            const idx = this.checkedButtons.indexOf(button);
            if (idx !== -1) this.checkedButtons.splice(idx, 1);
        } else {
            if (this.maxCheckCount !== -1 && this.checkedButtons.length >= this.maxCheckCount) {
                if (this.uncheckLastFlag) {
                    const old = this.minCheckCount;
                    this.minCheckCount = 0;
                    this.lastChecked?.setChecked(false);
                    this.minCheckCount = old;
                } else {
                    return false;
                }
            }
            this.checkedButtons.push(button);
            this.lastChecked = button;
        }
        return true;
    }
    uncheckAll() {
        const old = this.minCheckCount;
        this.minCheckCount = 0;
        for (const button of this.buttons)button.setChecked(false);
        this.minCheckCount = old;
        this.checkedButtons.length = 0;
    }
    getChecked() {
        return this.checkedButtons.length > 0 ? this.checkedButtons[0] : null;
    }
    setCheckedText(text) {
        for (const button of this.buttons){
            if (button instanceof TextButton && text === button.getText()) {
                button.setChecked(true);
                return;
            }
        }
    }
    getCheckedIndex() {
        if (this.checkedButtons.length > 0) return this.buttons.indexOf(this.checkedButtons[0]);
        return -1;
    }
    getAllChecked() {
        return this.checkedButtons;
    }
    getButtons() {
        return this.buttons;
    }
    setMinCheckCount(minCheckCount) {
        this.minCheckCount = minCheckCount;
    }
    setMaxCheckCount(maxCheckCount) {
        this.maxCheckCount = maxCheckCount === 0 ? -1 : maxCheckCount;
    }
    setUncheckLast(uncheckLast) {
        this.uncheckLastFlag = uncheckLast;
    }
}
// ---------------------------------------------------------------------------
// Table widget factories (prototype augmentation — installed once)
// ---------------------------------------------------------------------------
// The TYPE declarations for these factory methods live in table.ts
// (export interface Table, class/interface merging); this section installs the
// runtime implementations on Table.prototype.
let factoriesInstalled = false;
function installWidgetFactories() {
    if (factoriesInstalled) return;
    factoriesInstalled = true;
    __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$table$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["widgetRegistry"].label = (text)=>new Label(text);
    __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$table$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["widgetRegistry"].image = (drawable)=>new Image(drawable);
    const proto = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$table$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Table"].prototype;
    proto.button = function(a, b, c, d) {
        // text + listener
        if (typeof a === 'string' && typeof b === 'function') {
            const button = new TextButton(a);
            button.clicked(b);
            return this.add(button);
        }
        // text + style + listener
        if (typeof a === 'string' && b instanceof TextButtonStyle && typeof c === 'function') {
            const button = new TextButton(a, b);
            button.clicked(c);
            return this.add(button);
        }
        // cons + [style] + listener
        if (typeof a === 'function' && b instanceof ButtonStyle && typeof c === 'function') {
            const button = new Button(b);
            button.clearChildren();
            button.clicked(c);
            a(button);
            return this.add(button);
        }
        if (typeof a === 'function' && typeof b === 'function') {
            const button = new Button();
            button.clearChildren();
            button.clicked(b);
            a(button);
            return this.add(button);
        }
        // icon variants
        if (a != null && typeof a === 'object' && 'draw' in a) {
            const icon = a;
            if (b instanceof ImageButtonStyle) {
                // arc Table.button(icon, style, [isize,] listener): resizeImage(isize)
                // or icon.imageSize() when no explicit size (Table.java L474-486).
                const button = new ImageButton(icon, b);
                const listener = typeof c === 'function' ? c : d;
                if (listener != null) button.clicked(listener);
                button.resizeImage(typeof c === 'number' ? c : icon.imageSize?.() ?? 40);
                return this.add(button);
            }
            const button = new ImageButton(icon);
            if (typeof b === 'function') button.clicked(b);
            else if (typeof b === 'number' && typeof c === 'function') {
                button.clicked(c);
                button.resizeImage(b);
            }
            return this.add(button);
        }
        // text + image [+ style] + clicked — arc Table.java L536-554. (The 5-arg
        // (text, image, style, imagesize, clicked) variant needs a wider factory
        // signature — see the button() declaration in table.ts.)
        if (typeof a === 'string' && b != null && typeof b === 'object' && 'draw' in b) {
            const image = b;
            // (text, image, style, clicked) — imagesize = image.imageSize()
            if (c instanceof TextButtonStyle && typeof d === 'function') {
                const button = new TextButton(a, c);
                button.add(new Image(image)).size(image.imageSize?.() ?? 40);
                button.getCells().reverse();
                button.clicked(d);
                return this.add(button);
            }
            if (typeof c === 'number' && typeof d === 'function') {
                const button = new TextButton(a);
                button.add(new Image(image)).size(c);
                button.getCells().reverse();
                button.clicked(d);
                return this.add(button);
            }
            if (typeof c === 'function') {
                const button = new TextButton(a);
                button.add(new Image(image)).size(image.imageSize?.() ?? 40);
                button.getCells().reverse();
                button.clicked(c);
                return this.add(button);
            }
        }
        throw new Error('Table.button: unsupported arguments');
    };
    proto.image = function(a, b) {
        if (b instanceof __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"]) {
            const image = new Image(a ?? null);
            image.setColor(b);
            return this.add(image);
        }
        return this.add(new Image(a ?? null));
    };
    proto.field = function(text, listener) {
        const field = new TextField(text);
        field.changed(()=>listener(field.getText()));
        return this.add(field);
    };
    proto.area = function(text, listener) {
        const field = new TextField(text);
        field.changed(()=>listener(field.getText()));
        return this.add(field);
    };
    proto.slider = function(min, max, step, a, b) {
        const defvalue = typeof a === 'number' ? a : 0;
        const listener = typeof a === 'function' ? a : b;
        const slider = new Slider(min, max, step, false);
        slider.setValue(defvalue, false);
        if (listener != null) slider.moved(listener);
        return this.add(slider);
    };
    proto.check = function(text, a, b, c) {
        let checked = false;
        let listener;
        let imagesize = 0;
        if (typeof a === 'number') {
            imagesize = a;
            checked = b;
            listener = c;
        } else if (typeof a === 'boolean') {
            checked = a;
            listener = b;
        } else {
            listener = a;
        }
        const button = new CheckBox(text);
        button.changed(()=>listener(button.isChecked));
        if (imagesize > 0) button.getImageCell()?.size(imagesize);
        button.setChecked(checked);
        return this.add(button);
    };
    proto.pane = function(a, b) {
        if (a instanceof ScrollPaneStyle) {
            if (typeof b === 'function') {
                const table = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$table$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Table"]();
                b(table);
                return this.add(new ScrollPane(table, a));
            }
            return this.add(new ScrollPane(b, a));
        }
        if (typeof a === 'function') {
            const table = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$table$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Table"]();
            a(table);
            return this.add(new ScrollPane(table));
        }
        return this.add(new ScrollPane(a ?? null));
    };
}
// Install immediately on module load (idempotent) — Scene also calls this.
installWidgetFactories();
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/scene/dialog.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "BaseDialog",
    ()=>BaseDialog,
    "Dialog",
    ()=>Dialog,
    "DialogStyle",
    ()=>DialogStyle,
    "defaultDialogStyle",
    ()=>defaultDialogStyle
]);
/**
 * Dialog — port of arc.scene.ui.Dialog + Mindustry BaseDialog.
 *
 * Upstream uses the actions framework for show/hide fades; here a small
 * act()-based alpha tween is used instead (no actions system ported).
 * Mindustry's BaseDialog fills the screen and adds the accent title
 * underline.
 */ var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__ = __turbopack_context__.i("[project]/src/game/arc/scene/element.ts [app-client] (ecmascript) <locals>");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/font.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$table$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/scene/table.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$widgets$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/scene/widgets.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$drawable$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/scene/drawable.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/color.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/core.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/batch.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/input/input.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/util/math.ts [app-client] (ecmascript)");
;
;
;
;
;
;
;
;
;
class DialogStyle {
    background = null;
    titleFont = null;
    titleFontColor = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"].white.cpy();
    stageBackground = null;
}
function defaultDialogStyle() {
    const s = new DialogStyle();
    s.titleFont = (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$widgets$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["defaultFont"])();
    s.titleFontColor = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"]().setHex('#ffd37f'); // Pal.accent
    s.stageBackground = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$drawable$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["ColorDrawable"](0x000000e6); // black9
    return s;
}
class Dialog extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$table$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Table"] {
    styleD;
    isMovable = false;
    isModal = true;
    resizableV = false;
    centered = true;
    resizeBorder = 8;
    keepWithinStageFlag = true;
    /** when true, clicking the stage background hides the dialog */ closeable = false;
    previousKeyboardFocus = null;
    previousScrollFocus = null;
    /** arc Dialog.ignoreTouchDown — attached while the hide fade runs, it
   *  cancels every touchDown that reaches the dialog. */ ignoreTouchDown = new class extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputListener"] {
        touchDown(event) {
            event.cancel();
            return false;
        }
    }();
    /** arc Dialog.focusListener — while modal and topmost, cancels focus
   *  changes to elements outside this dialog. Attached whenever the dialog
   *  is removed from the scene (arc setScene(null) quirk, sic). */ focusListener = Dialog.createFocusListener(this);
    cont;
    buttons;
    title;
    titleTable;
    // fade tween state (replaces arc Actions.fadeIn/fadeOut; Mindustry uses 0.1s)
    fadeDuration = 0.1;
    fadeTarget = 1;
    fadingOut = false;
    // root size last seen (fires SceneResizeEvent on change — arc Dialog.act)
    lastRootWidth = -1;
    lastRootHeight = -1;
    constructor(title, style){
        super();
        this.touchable = 'enabled';
        this.setClip(true);
        const resolved = style ?? __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].scene?.getStyle('dialog') ?? defaultDialogStyle();
        this.styleD = resolved;
        this.title = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$widgets$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Label"](title, new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$widgets$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["LabelStyle"](resolved.titleFont, resolved.titleFontColor));
        this.title.setEllipsis(true);
        this.titleTable = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$table$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Table"]();
        this.titleTable.add(this.title).expandX().fillX().minWidth(0);
        this.add(this.titleTable).growX().row();
        this.setBackground(resolved.background);
        this.setWidth(150);
        this.setHeight(150);
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        const self = this;
        // bring to front on any touch (capture)
        this.addCaptureListener(new class extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputListener"] {
            touchDown(_e, _x, _y, _pointer, _button) {
                self.toFront();
                return false;
            }
        }());
        // modal input blocking: swallow events that reach the dialog itself
        this.addListener(new class extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputListener"] {
            mouseMoved(_e, _x, _y) {
                return self.isModal;
            }
            scrolled(_e, _x, _y, _ax, _ay) {
                return self.isModal;
            }
            keyDown(_e, _keycode) {
                return self.isModal;
            }
            keyUp(_e, _keycode) {
                return self.isModal;
            }
            keyTyped(_e, _character) {
                return self.isModal;
            }
            touchDown(_e, _x, _y, _pointer, _button) {
                // backdrop click closes (only when the click hit the dialog itself,
                // i.e. its padding/empty area — children are hit first)
                if (self.closeable && !self.fadingOut) self.hide();
                return self.isModal;
            }
        }());
        this.setOrigin(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].center);
        this.defaults().pad(3);
        this.add(this.cont = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$table$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Table"]()).expand().fill();
        this.row();
        this.add(this.buttons = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$table$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Table"]()).fillX();
        this.cont.defaults().pad(3);
        this.buttons.defaults().pad(3);
        // arc Dialog ctor tail: shown(this::updateScrollFocus) — gives inner
        // ScrollPanes the scene scroll focus (deferred, see updateScrollFocus).
        this.shown(()=>this.updateScrollFocus());
    }
    getStyle() {
        return this.styleD;
    }
    /** arc Dialog.setScene — the modal focus guard is attached while the
   *  dialog is NOT in a scene (and thus while it is shown after a hide). */ setScene(stage) {
        if (stage == null) this.addListener(this.focusListener);
        else this.removeListener(this.focusListener);
        super.setScene(stage);
    }
    static createFocusListener(dialog) {
        const changed = (event)=>{
            const stage = dialog.getScene();
            if (!dialog.isModal || stage == null) return;
            const children = stage.getElements().getChildren();
            if (children.length === 0 || children[children.length - 1] !== dialog) return; // not topmost
            const newFocusedActor = event.relatedActor;
            if (newFocusedActor != null && !newFocusedActor.isDescendantOf(dialog) && newFocusedActor !== dialog.previousKeyboardFocus && newFocusedActor !== dialog.previousScrollFocus) {
                event.cancel();
            }
        };
        return new class extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["FocusListener"] {
            keyboardFocusChanged(event, _element, _focused) {
                if (!_focused) changed(event);
            }
            scrollFocusChanged(event, _element, _focused) {
                if (!_focused) changed(event);
            }
        }();
    }
    setStyle(style) {
        if (style == null) throw new Error('style cannot be null.');
        this.styleD = style;
        this.setBackground(style.background);
        this.invalidateHierarchy();
    }
    act(delta) {
        super.act(delta);
        const scene = this.getScene();
        if (scene != null) {
            this.keepWithinStageBounds();
            if (this.centered && !this.isMovable) this.centerWindow();
            // arc Dialog.act: fire a SceneResizeEvent when the scene root resizes
            // (drives ResizeListeners — dialogs rebuild on window resize).
            const rootW = scene.root.getWidth();
            const rootH = scene.root.getHeight();
            if (this.lastRootWidth >= 0 && this.lastRootHeight >= 0 && (this.lastRootWidth !== rootW || this.lastRootHeight !== rootH)) {
                this.fire(new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["SceneResizeEvent"]());
            }
            this.lastRootWidth = rootW;
            this.lastRootHeight = rootH;
            // fade tween
            if (this.color.a !== this.fadeTarget) {
                const step = this.fadeDuration > 0 ? delta / this.fadeDuration : 1;
                if (this.color.a < this.fadeTarget) this.color.a = Math.min(this.fadeTarget, this.color.a + step);
                else this.color.a = Math.max(this.fadeTarget, this.color.a - step);
                if (this.fadingOut && this.color.a <= 0) {
                    this.fadingOut = false;
                    this.remove();
                    return;
                }
            }
        }
    }
    draw(batch) {
        const stage = this.getScene();
        if (stage != null && stage.getKeyboardFocus() == null) {
            // focus the topmost dialog
            const children = stage.getElements().getChildren();
            let highestDialog = null;
            for(let i = children.length - 1; i >= 0; i--){
                if (children[i] instanceof Dialog) {
                    highestDialog = children[i];
                    break;
                }
            }
            stage.setKeyboardFocus(highestDialog == null ? this : highestDialog);
        }
        if (this.styleD.stageBackground != null && stage != null) {
            const p1 = this.stageToLocalCoordinates(new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](0, 0));
            const p2 = this.stageToLocalCoordinates(new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"](stage.getWidth(), stage.getHeight()));
            const c = this.color;
            const prev = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].getColor();
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(c.r, c.g, c.b, c.a * this.parentAlpha);
            this.styleD.stageBackground.draw(batch, this.x + p1.x, this.y + p1.y, this.x + p2.x - (this.x + p1.x), this.y + p2.y - (this.y + p1.y));
            __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$batch$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Draw"].color(prev);
        }
        super.draw(batch);
    }
    hit(x, y, touchable) {
        const hit = super.hit(x, y, touchable);
        if (hit == null && this.isModal && (!touchable || this.touchable === 'enabled')) return this;
        return hit;
    }
    /** Centers the dialog in the scene. */ centerWindow() {
        const scene = this.getScene() ?? __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].scene;
        if (!scene) return;
        this.setPosition(Math.round((scene.getWidth() - scene.marginLeft - scene.marginRight - this.getWidth()) / 2), Math.round((scene.getHeight() - scene.marginTop - scene.marginBottom - this.getHeight()) / 2));
    }
    isMovableFn() {
        return this.isMovable;
    }
    setMovable(isMovable) {
        this.isMovable = isMovable;
    }
    isModalFn() {
        return this.isModal;
    }
    setModal(isModal) {
        this.isModal = isModal;
    }
    setKeepWithinStage(keep) {
        this.keepWithinStageFlag = keep;
    }
    isCentered() {
        return this.centered;
    }
    setCentered(center) {
        this.centered = center;
    }
    isResizable() {
        return this.resizableV;
    }
    setResizable(isResizable) {
        this.resizableV = isResizable;
    }
    setCloseable(closeable) {
        this.closeable = closeable;
    }
    isCloseable() {
        return this.closeable;
    }
    setResizeBorder(resizeBorder) {
        this.resizeBorder = resizeBorder;
    }
    keepWithinStageBounds() {
        if (!this.keepWithinStageFlag) return;
        this.keepInStage();
    }
    /** Focuses the first ScrollPane child (posted — arc defers via app.post so
   * it runs after show() sets the initial scroll focus to the dialog). */ updateScrollFocus() {
        const scene = this.getScene() ?? __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].scene;
        if (!scene) return;
        __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].app?.post(()=>{
            let done = false;
            this.forEach((child)=>{
                if (done) return;
                if (child instanceof __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$widgets$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["ScrollPane"]) {
                    scene.setScrollFocus(child);
                    done = true;
                }
            });
        });
    }
    /** Adds a show() listener. */ shown(run) {
        this.addListener(new class extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["VisibilityListener"] {
            shown() {
                run();
                return false;
            }
        }());
    }
    /** Adds a hide() listener. */ hidden(run) {
        this.addListener(new class extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["VisibilityListener"] {
            hidden() {
                run();
                return false;
            }
        }());
    }
    /** Runs the callback when this dialog is resized or shown. */ resizedShown(run) {
        this.resized(run);
        this.shown(run);
    }
    /** Adds a scene resize listener. */ resized(run) {
        this.resizedInvoke(false, run);
    }
    resizedInvoke(invoke, run) {
        if (invoke) run();
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        const self = this;
        this.addListener(new class extends __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["ResizeListener"] {
            resized() {
                run();
                // arc: refocus scrollpanes automatically after a rebuild
                self.updateScrollFocus();
            }
        }());
    }
    /** Adds a listener for back/escape keys to hide this dialog. */ closeOnBack(callback) {
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        const self = this;
        this.keyDown((key)=>{
            if (key === __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].escape || key === __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].back) {
                // arc defers the hide to the next frame (Core.app.post)
                if (__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].app) __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].app.post(()=>self.hide());
                else self.hide();
                callback?.();
            }
        });
    }
    isShown() {
        return this.getScene() != null;
    }
    /** Packs the dialog and adds it to the stage with a fade-in. */ show(stage) {
        const st = stage ?? __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].scene;
        if (!st) return this;
        // arc Dialog.show(stage, action): the clip from the constructor is
        // disabled and the transform enabled for the duration of the animation.
        this.setOrigin(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].center);
        this.setClip(false);
        this.setTransform(true);
        this.fire(new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["VisibilityEvent"](false));
        this.removeCaptureListener(this.ignoreTouchDown);
        this.previousKeyboardFocus = null;
        const actor = st.getKeyboardFocus();
        if (actor != null && !actor.isDescendantOf(this)) this.previousKeyboardFocus = actor;
        this.previousScrollFocus = null;
        const sActor = st.getScrollFocus();
        if (sActor != null && !sActor.isDescendantOf(this)) this.previousScrollFocus = sActor;
        this.pack();
        st.add(this);
        st.setKeyboardFocus(this);
        st.setScrollFocus(this);
        this.pack();
        this.color.a = 0;
        this.fadeTarget = 1;
        this.fadingOut = false;
        this.centerWindow();
        return this;
    }
    toggle() {
        if (this.isShown()) this.hide();
        else this.show();
    }
    /** Hides the dialog with a fade-out, then removes it. */ hide() {
        if (!this.isShown()) return;
        // arc Dialog.hide(): clip off, transform on for the fade-out.
        this.setOrigin(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].center);
        this.setClip(false);
        this.setTransform(true);
        this.fire(new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["VisibilityEvent"](true));
        const stage = this.getScene();
        if (stage != null) {
            if (this.previousKeyboardFocus != null && (this.previousKeyboardFocus.getScene() == null || !this.previousKeyboardFocus.visible)) {
                this.previousKeyboardFocus = null;
            }
            const actor = stage.getKeyboardFocus();
            if (actor == null || actor.isDescendantOf(this)) stage.setKeyboardFocus(this.previousKeyboardFocus);
            if (this.previousScrollFocus != null && (this.previousScrollFocus.getScene() == null || !this.previousScrollFocus.visible)) {
                this.previousScrollFocus = null;
            }
            const sActor = stage.getScrollFocus();
            if (sActor == null || sActor.isDescendantOf(this)) stage.setScrollFocus(this.previousScrollFocus);
        }
        if (this.fadeDuration > 0 && this.color.a > 0) {
            // arc: addCaptureListener(ignoreTouchDown) — input is dead during the
            // fade-out; removed again on the next show().
            this.addCaptureListener(this.ignoreTouchDown);
            this.fadeTarget = 0;
            this.fadingOut = true;
        } else {
            this.remove();
        }
    }
    /** Fires the scene resize event to listeners. */ fireResize() {
        this.fire(new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["SceneResizeEvent"]());
    }
}
class BaseDialog extends Dialog {
    titleImage = null;
    constructor(title, style){
        super(title, style ?? __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].scene?.getStyle('dialog') ?? defaultDialogStyle());
        this.setFillParent(true);
        this.title.setAlignment(__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"].center);
        this.titleTable.row();
        // accent underline — 1:1 with Mindustry BaseDialog:
        // titleTable.image(Tex.whiteui, Pal.accent).growX().height(3f).pad(4f).get()
        this.titleImage = this.titleTable.image(new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$drawable$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["ColorDrawable"](__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"].white), new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$color$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Color"]().setHex('#ffd37f')).growX().height(3).pad(4).get();
    }
    setTitleColor(color) {
        this.title.setColor(color);
        this.titleImage?.setColor(color);
    }
    /** Places the buttons as an overlay on top of the content. */ makeButtonOverlay() {
        this.clearChildren();
        this.add(this.titleTable).growX().row();
        this.stack(this.cont, this.buttons).grow();
        this.buttons.bottom();
    }
    addCloseListener() {
        this.closeOnBack();
    }
    addCloseButton(width = 210) {
        this.buttons.defaults().size(width, 64);
        const text = __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].bundle != null && __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].bundle.has('back') ? __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"].bundle.get('back') : 'Back';
        this.buttons.button(text, ()=>this.hide()).size(width, 64);
        this.addCloseListener();
    }
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/util/deflate.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "deflate",
    ()=>deflate,
    "inflate",
    ()=>inflate
]);
/**
 * zlib deflate/inflate via the Web Compression Streams API.
 * Port of the java.util.zip semantics used by SaveIO (zlib-wrapped streams).
 *
 * - `deflate` → `CompressionStream('deflate')` (zlib format: 0x78 header + deflate + adler32)
 * - `inflate` → `DecompressionStream('deflate')` with up-front zlib header validation
 */ /** Wraps bytes in a Blob for stream piping (typed for Uint8Array<ArrayBufferLike>). */ function bytesBlob(data) {
    return new Blob([
        data
    ]);
}
async function deflate(data) {
    const stream = bytesBlob(data).stream().pipeThrough(new CompressionStream('deflate'));
    const buffer = await new Response(stream).arrayBuffer();
    return new Uint8Array(buffer);
}
/** Checks the 2-byte zlib header (CMF/FLG): CM must be 8, CINFO <= 7, and the pair must be a multiple of 31. */ function isValidZlibHeader(data) {
    if (data.length < 2) return false;
    const cmf = data[0], flg = data[1];
    if (cmf !== 0x78) return false; // only the standard 32K-window deflate CMF used by Java/browsers
    if ((cmf << 8 | flg) % 31 !== 0) return false; // header check bits
    if (flg & 0x20) return false; // FDICT (preset dictionary) — never used by Mindustry saves
    return true;
}
async function inflate(data) {
    if (data.length === 0) return new Uint8Array(0);
    if (!isValidZlibHeader(data)) throw new Error('Invalid zlib stream');
    const stream = bytesBlob(data).stream().pipeThrough(new DecompressionStream('deflate'));
    const buffer = await new Response(stream).arrayBuffer();
    return new Uint8Array(buffer);
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/graphics/camera.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Camera",
    ()=>Camera,
    "mat4Identity",
    ()=>mat4Identity,
    "mat4Invert",
    ()=>mat4Invert,
    "mat4Mul",
    ()=>mat4Mul,
    "mat4Ortho",
    ()=>mat4Ortho
]);
/**
 * Camera — port of arc.graphics.Camera (2D orthographic camera) using 4x4 matrices.
 *
 * arc reference (arc/arc-core/src/arc/graphics/Camera.java):
 * - `position` is the CENTER of the view rectangle.
 * - update(): mat = ortho(position.x - width/2, position.y - height/2, width, height)
 *   (arc uses a 3x3 Mat; here the same matrix is composed as mat4 projection * view).
 * - project/unproject: screen coordinates in PIXELS with origin at the BOTTOM-LEFT
 *   corner, y pointing up — exactly like arc (arc's input backends flip mouse y so
 *   Core.input.mouseY() is already in this convention).
 * - `width`/`height` are the visible size in WORLD units (Mindustry:
 *   `camera.width = graphics.getWidth() / camerascale`); the pixel viewport used by
 *   project/unproject comes from Core.graphics (like arc), with local fallbacks.
 *
 * `setToOrtho(yDown, w, h)` follows libGDX OrthographicCamera semantics (arc has no
 * such method; Mindustry never calls it on the game camera): sets the pixel viewport,
 * centers the camera at (w/2, h/2) and calls update(). With yDown = true the world
 * y axis points DOWN on screen (origin world (0,0) at the top-left), which is what
 * UI/pixel-space cameras want.
 *
 * Matrix layout: column-major, OpenGL convention (same as arc Mat / Mat3D and
 * gl-matrix). All mat4 helpers are exported for reuse (batch, shaders, g3d later).
 */ var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/util/math.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/core.ts [app-client] (ecmascript)");
;
;
function mat4Identity(out) {
    out[0] = 1;
    out[1] = 0;
    out[2] = 0;
    out[3] = 0;
    out[4] = 0;
    out[5] = 1;
    out[6] = 0;
    out[7] = 0;
    out[8] = 0;
    out[9] = 0;
    out[10] = 1;
    out[11] = 0;
    out[12] = 0;
    out[13] = 0;
    out[14] = 0;
    out[15] = 1;
    return out;
}
function mat4Ortho(out, left, right, bottom, top, near, far) {
    const lr = 1 / (left - right);
    const bt = 1 / (bottom - top);
    const nf = 1 / (near - far);
    out[0] = -2 * lr;
    out[1] = 0;
    out[2] = 0;
    out[3] = 0;
    out[4] = 0;
    out[5] = -2 * bt;
    out[6] = 0;
    out[7] = 0;
    out[8] = 0;
    out[9] = 0;
    out[10] = 2 * nf;
    out[11] = 0;
    out[12] = (left + right) * lr;
    out[13] = (top + bottom) * bt;
    out[14] = (far + near) * nf;
    out[15] = 1;
    return out;
}
function mat4Mul(out, a, b) {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
    let b0 = b[0], b1 = b[1], b2 = b[2], b3 = b[3];
    out[0] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
    b0 = b[4];
    b1 = b[5];
    b2 = b[6];
    b3 = b[7];
    out[4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[5] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[6] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[7] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
    b0 = b[8];
    b1 = b[9];
    b2 = b[10];
    b3 = b[11];
    out[8] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[9] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[10] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[11] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
    b0 = b[12];
    b1 = b[13];
    b2 = b[14];
    b3 = b[15];
    out[12] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[13] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[14] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[15] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
    return out;
}
function mat4Invert(out, m) {
    const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
    const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
    const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
    const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
    const b00 = a00 * a11 - a01 * a10;
    const b01 = a00 * a12 - a02 * a10;
    const b02 = a00 * a13 - a03 * a10;
    const b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11;
    const b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30;
    const b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30;
    const b09 = a21 * a32 - a22 * a31;
    const b10 = a21 * a33 - a23 * a31;
    const b11 = a22 * a33 - a23 * a32;
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) throw new Error("Can't invert a singular matrix");
    det = 1.0 / det;
    out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return out;
}
class Camera {
    /** the position (center) of the camera in world units */ position = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"]();
    /** visible size in WORLD units (arc names); aliased as viewportWidth/Height below */ width = 0;
    height = 0;
    /** pixel viewport fallback for project/unproject when Core.graphics is absent */ screenWidth = 0;
    screenHeight = 0;
    /** whether world y increases downward on screen (see file docs) */ yDown = false;
    near = 0;
    far = 1;
    projection = new Float32Array(16);
    view = new Float32Array(16);
    combined = new Float32Array(16);
    invProjectionView = new Float32Array(16);
    constructor(){
        mat4Identity(this.projection);
        mat4Identity(this.view);
        mat4Identity(this.combined);
        mat4Identity(this.invProjectionView);
    }
    /** libGDX-style alias for width */ get viewportWidth() {
        return this.width;
    }
    set viewportWidth(v) {
        this.width = v;
    }
    /** libGDX-style alias for height */ get viewportHeight() {
        return this.height;
    }
    set viewportHeight(v) {
        this.height = v;
    }
    /**
   * Recomputes projection, view, combined and invProjectionView.
   * Mirrors arc Camera.update(): the projection is an ortho box of `width x height`
   * centered on the origin; the view translates by -position. With yDown = true the
   * projection flips the y axis so world y grows downward.
   */ update() {
        // headless/no-viewport guard: skip singular matrix computation
        if (this.width === 0 || this.height === 0) {
            mat4Identity(this.combined);
            mat4Identity(this.invProjectionView);
            mat4Identity(this.projection);
            mat4Identity(this.view);
            return;
        }
        const hw = this.width / 2, hh = this.height / 2;
        if (this.yDown) {
            mat4Ortho(this.projection, -hw, hw, hh, -hh, this.near, this.far);
        } else {
            mat4Ortho(this.projection, -hw, hw, -hh, hh, this.near, this.far);
        }
        mat4Identity(this.view);
        this.view[12] = -this.position.x;
        this.view[13] = -this.position.y;
        mat4Mul(this.combined, this.projection, this.view);
        mat4Invert(this.invProjectionView, this.combined);
    }
    /** moves the camera center; call update() afterwards (arc semantics) */ translate(x, y) {
        this.position.x += x;
        this.position.y += y;
    }
    setPosition(x, y) {
        this.position.set(x, y);
    }
    /** arc Camera.resize: sets the world-visible size and updates */ resize(width, height) {
        this.width = width;
        this.height = height;
        this.update();
    }
    /**
   * Sets up a pixel-perfect ortho camera covering [0, w] x [0, h] with the camera
   * centered at (w/2, h/2). yDown = true makes world (0,0) the top-left corner.
   * Also records w/h as the pixel viewport fallback.
   */ setToOrtho(yDown, w, h) {
        this.yDown = yDown;
        this.width = w;
        this.height = h;
        this.screenWidth = w;
        this.screenHeight = h;
        this.position.set(w / 2, h / 2);
        this.update();
    }
    /** pixel viewport resolution: explicit args > Core.graphics > screenWidth > world size */ pixelViewport(w, h) {
        if (w !== undefined && h !== undefined && w > 0 && h > 0) return {
            w,
            h
        };
        if (__TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["default"].graphics) return {
            w: __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["default"].graphics.width,
            h: __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["default"].graphics.height
        };
        if (this.screenWidth > 0 && this.screenHeight > 0) return {
            w: this.screenWidth,
            h: this.screenHeight
        };
        return {
            w: this.width,
            h: this.height
        };
    }
    /**
   * World -> screen pixels. Screen origin is the BOTTOM-LEFT corner, y up (arc
   * convention — matches GL viewport/scissor coordinates).
   */ project(vec, viewportX = 0, viewportY = 0, viewportWidth, viewportHeight) {
        const vp = this.pixelViewport(viewportWidth, viewportHeight);
        const m = this.combined;
        const x = m[0] * vec.x + m[4] * vec.y + m[12];
        const y = m[1] * vec.x + m[5] * vec.y + m[13];
        vec.x = vp.w * (x + 1) / 2 + viewportX;
        vec.y = vp.h * (y + 1) / 2 + viewportY;
        return vec;
    }
    /** Screen pixels (bottom-left origin) -> world. Inverse of project. */ unproject(vec, viewportX = 0, viewportY = 0, viewportWidth, viewportHeight) {
        const vp = this.pixelViewport(viewportWidth, viewportHeight);
        const x = 2 * (vec.x - viewportX) / vp.w - 1;
        const y = 2 * (vec.y - viewportY) / vp.h - 1;
        const m = this.invProjectionView;
        // affine ortho 2D: w row is 1, no perspective divide needed
        vec.x = m[0] * x + m[4] * y + m[12];
        vec.y = m[1] * x + m[5] * y + m[13];
        return vec;
    }
    /** Sets the specified rectangle to this camera's bounds (arc Camera.bounds). */ bounds(out) {
        return out.set(this.position.x - this.width / 2, this.position.y - this.height / 2, this.width, this.height);
    }
}
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/util/noise.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Noise",
    ()=>Noise,
    "Ridged",
    ()=>Ridged,
    "Simplex",
    ()=>Simplex
]);
/**
 * Port of arc.util.noise: Simplex, Ridged (+ VectorTable) and Noise (Perlin).
 *
 * Faithful notes:
 * - arc's Simplex is *stateless*: it hashes (seed, coordinate) with the integer
 *   hash `perm()` below, so there is no permutation table on the Java side.
 *   The static methods here (raw2d/noise2d/...) are exact ports used by the
 *   planet generators (e.g. SerpuloPlanetGenerator calls Simplex.noise3d).
 * - The `Simplex` class below is the web-port convenience wrapper: it fixes a
 *   seed (number | bigint | string) so callers get instance methods noise2D()
 *   etc. with deterministic per-seed behavior.
 * - The permutation-table-from-seed design lives in arc's Perlin `Noise` class
 *   (arc/util/noise/Noise.java), which shuffles its `p` table with
 *   java.util.Random — ported here using our Java-compatible `Rand` LCG.
 * - Integer hash arithmetic uses Math.imul/|0 for Java int overflow semantics.
 * - Java float arithmetic is reproduced where the sources use it: multi-octave
 *   results are (float) casts (Math.fround), arc Mathf.PI/PI2 are float
 *   constants, and Perlin Noise divides its float params before use. Verified
 *   BIT-EXACT against the arc Java sources run on a JVM (29 reference values).
 *   Call sites porting Java code that used float literals (e.g. 0.03f, 1f/55f)
 *   must pass Math.fround(...) to reproduce them exactly.
 */ var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/util/math.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$struct$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/util/struct.ts [app-client] (ecmascript)");
;
;
const PI = Math.fround(3.1415927); // arc Mathf.PI (float)
const PI2 = PI * 2; // arc Mathf.PI2 (float; exact ×2)
/** Normalizes any seed form to a Java int (32-bit). */ function toIntSeed(seed) {
    if (typeof seed === 'string') return (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$struct$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["javaHash"])(seed);
    if (typeof seed === 'bigint') {
        // fold the 64 bits into 32: low XOR high (BigInt() calls keep ES2017 target happy)
        const low = BigInt.asIntN(32, seed & BigInt(0xffffffff));
        const high = BigInt.asIntN(32, seed >> BigInt(32));
        return Number(BigInt.asIntN(32, low ^ high));
    }
    return Math.trunc(seed) | 0;
}
class Simplex {
    static grad3 = [
        [
            1,
            1,
            0
        ],
        [
            -1,
            1,
            0
        ],
        [
            1,
            -1,
            0
        ],
        [
            -1,
            -1,
            0
        ],
        [
            1,
            0,
            1
        ],
        [
            -1,
            0,
            1
        ],
        [
            1,
            0,
            -1
        ],
        [
            -1,
            0,
            -1
        ],
        [
            0,
            1,
            1
        ],
        [
            0,
            -1,
            1
        ],
        [
            0,
            1,
            -1
        ],
        [
            0,
            -1,
            -1
        ]
    ];
    static grad4 = [
        [
            0,
            1,
            1,
            1
        ],
        [
            0,
            1,
            1,
            -1
        ],
        [
            0,
            1,
            -1,
            1
        ],
        [
            0,
            1,
            -1,
            -1
        ],
        [
            0,
            -1,
            1,
            1
        ],
        [
            0,
            -1,
            1,
            -1
        ],
        [
            0,
            -1,
            -1,
            1
        ],
        [
            0,
            -1,
            -1,
            -1
        ],
        [
            1,
            0,
            1,
            1
        ],
        [
            1,
            0,
            1,
            -1
        ],
        [
            1,
            0,
            -1,
            1
        ],
        [
            1,
            0,
            -1,
            -1
        ],
        [
            -1,
            0,
            1,
            1
        ],
        [
            -1,
            0,
            1,
            -1
        ],
        [
            -1,
            0,
            -1,
            1
        ],
        [
            -1,
            0,
            -1,
            -1
        ],
        [
            1,
            1,
            0,
            1
        ],
        [
            1,
            1,
            0,
            -1
        ],
        [
            1,
            -1,
            0,
            1
        ],
        [
            1,
            -1,
            0,
            -1
        ],
        [
            -1,
            1,
            0,
            1
        ],
        [
            -1,
            1,
            0,
            -1
        ],
        [
            -1,
            -1,
            0,
            1
        ],
        [
            -1,
            -1,
            0,
            -1
        ],
        [
            1,
            1,
            1,
            0
        ],
        [
            1,
            1,
            -1,
            0
        ],
        [
            1,
            -1,
            1,
            0
        ],
        [
            1,
            -1,
            -1,
            0
        ],
        [
            -1,
            1,
            1,
            0
        ],
        [
            -1,
            1,
            -1,
            0
        ],
        [
            -1,
            -1,
            1,
            0
        ],
        [
            -1,
            -1,
            -1,
            0
        ]
    ];
    static simplex = [
        [
            0,
            1,
            2,
            3
        ],
        [
            0,
            1,
            3,
            2
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            2,
            3,
            1
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            1,
            2,
            3,
            0
        ],
        [
            0,
            2,
            1,
            3
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            3,
            1,
            2
        ],
        [
            0,
            3,
            2,
            1
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            1,
            3,
            2,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            1,
            2,
            0,
            3
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            1,
            3,
            0,
            2
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            2,
            3,
            0,
            1
        ],
        [
            2,
            3,
            1,
            0
        ],
        [
            1,
            0,
            2,
            3
        ],
        [
            1,
            0,
            3,
            2
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            2,
            0,
            3,
            1
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            2,
            1,
            3,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            2,
            0,
            1,
            3
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            3,
            0,
            1,
            2
        ],
        [
            3,
            0,
            2,
            1
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            3,
            1,
            2,
            0
        ],
        [
            2,
            1,
            0,
            3
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            3,
            1,
            0,
            2
        ],
        [
            0,
            0,
            0,
            0
        ],
        [
            3,
            2,
            0,
            1
        ],
        [
            3,
            2,
            1,
            0
        ]
    ];
    /** Seed fixed for this instance (Java int). */ seed;
    constructor(seed){
        this.seed = toIntSeed(seed);
    }
    // ------------------------------------------------------------------
    // Instance API (seeded convenience wrapper)
    // ------------------------------------------------------------------
    /** Raw 2D simplex noise in [-1, 1]. */ noise2D(x, y) {
        return Simplex.raw2d(this.seed, x, y);
    }
    /** Raw 3D simplex noise in [-1, 1]. */ noise3D(x, y, z) {
        return Simplex.raw3d(this.seed, x, y, z);
    }
    /** Raw 4D simplex noise in [-1, 1] (4D raw noise is unseeded in arc, like Java). */ noise4D(x, y, z, w) {
        return Simplex.raw4d(x, y, z, w);
    }
    /** Multi-octave 2D noise, result in [0, 1]. */ octave2D(octaves, persistence, scale, x, y) {
        return Simplex.noise2d(this.seed, octaves, persistence, scale, x, y);
    }
    /** Multi-octave 3D noise, result in [0, 1]. */ octave3D(octaves, persistence, scale, x, y, z) {
        return Simplex.noise3d(this.seed, octaves, persistence, scale, x, y, z);
    }
    /** Ridged 2D noise (arc.util.noise.Ridged), result roughly in [-1, 1]. */ ridged2D(x, y, octaves = 1, persistence = 0.5, frequency = 1) {
        return Ridged.noise2d(this.seed, x, y, octaves, persistence, frequency);
    }
    /** Ridged 3D noise (arc.util.noise.Ridged), result roughly in [-1, 1]. */ ridged3D(x, y, z, octaves = 1, persistence = 0.5, frequency = 1) {
        return Ridged.noise3d(this.seed, x, y, z, octaves, frequency);
    }
    /** Tiled 4D-based 2D noise over a w×h region (unscaled by `scl`). */ tiled(x, y, x1, y1, w, h, scl) {
        return Simplex.rawTiled(x, y, x1, y1, w, h, scl);
    }
    // ------------------------------------------------------------------
    // Static port of arc.util.noise.Simplex (exact Java semantics)
    // ------------------------------------------------------------------
    /** 2D Multi-octave Simplex noise. Higher persistence adds more of each octave. Result in [0, 1]. */ static noise2d(seed, octaves, persistence, scale, x, y) {
        let total = 0;
        let frequency = scale;
        let amplitude = 1;
        let maxAmplitude = 0;
        for(let i = 0; i < octaves; i++){
            total += (Simplex.raw2d(seed, x * frequency, y * frequency) + 1) / 2 * amplitude;
            frequency *= 2;
            maxAmplitude += amplitude;
            amplitude *= persistence;
        }
        return Math.fround(total / maxAmplitude); // Java: (float) cast
    }
    /** 3D Multi-octave Simplex noise. Result in [0, 1]. */ static noise3d(seed, octaves, persistence, scale, x, y, z) {
        let total = 0;
        let frequency = scale;
        let amplitude = 1;
        let maxAmplitude = 0;
        for(let i = 0; i < octaves; i++){
            total += (Simplex.raw3d(seed, x * frequency, y * frequency, z * frequency) + 1) / 2 * amplitude;
            frequency *= 2;
            maxAmplitude += amplitude;
            amplitude *= persistence;
        }
        return Math.fround(total / maxAmplitude); // Java: (float) cast
    }
    /** 4D Multi-octave Simplex noise (unseeded in arc). Result in [-1, 1]. */ static noise4d(octaves, persistence, scale, x, y, z, w) {
        let total = 0;
        let frequency = scale;
        let amplitude = 1;
        let maxAmplitude = 0;
        for(let i = 0; i < octaves; i++){
            total += Simplex.raw4d(x * frequency, y * frequency, z * frequency, w * frequency) * amplitude;
            frequency *= 2;
            maxAmplitude += amplitude;
            amplitude *= persistence;
        }
        return Math.fround(total / maxAmplitude); // Java: (float) cast
    }
    /** 2D raw Simplex noise, in [-1, 1]. */ static raw2d(seed, x, y) {
        // Noise contributions from the three corners
        let n0, n1, n2;
        // Skew the input space to determine which simplex cell we're in
        const F2 = 0.5 * (Math.sqrt(3.0) - 1.0);
        // Hairy factor for 2D
        const s = (x + y) * F2;
        const i = Simplex.fastfloor(x + s);
        const j = Simplex.fastfloor(y + s);
        const G2 = (3.0 - Math.sqrt(3.0)) / 6.0;
        const t = (i + j) * G2;
        // Unskew the cell origin back to (x,y) space
        const X0 = i - t;
        const Y0 = j - t;
        // The x,y distances from the cell origin
        const x0 = x - X0;
        const y0 = y - Y0;
        // For the 2D case, the simplex shape is an equilateral triangle.
        // Determine which simplex we are in.
        let i1, j1; // Offsets for second (middle) corner of simplex in (i,j) coords
        if (x0 > y0) {
            i1 = 1;
            j1 = 0;
        } else {
            i1 = 0;
            j1 = 1;
        }
        const x1 = x0 - i1 + G2; // Offsets for middle corner in (x,y) unskewed coords
        const y1 = y0 - j1 + G2;
        const x2 = x0 - 1.0 + 2.0 * G2; // Offsets for last corner in (x,y) unskewed coords
        const y2 = y0 - 1.0 + 2.0 * G2;
        // Work out the hashed gradient indices of the three simplex corners
        const ii = i & 255;
        const jj = j & 255;
        const gi0 = Simplex.perm(seed, ii + Simplex.perm(seed, jj)) % 12;
        const gi1 = Simplex.perm(seed, ii + i1 + Simplex.perm(seed, jj + j1)) % 12;
        const gi2 = Simplex.perm(seed, ii + 1 + Simplex.perm(seed, jj + 1)) % 12;
        // Calculate the contribution from the three corners
        let t0 = 0.5 - x0 * x0 - y0 * y0;
        if (t0 < 0) n0 = 0.0;
        else {
            t0 *= t0;
            n0 = t0 * t0 * Simplex.dot2(Simplex.grad3[gi0], x0, y0);
        }
        let t1 = 0.5 - x1 * x1 - y1 * y1;
        if (t1 < 0) n1 = 0.0;
        else {
            t1 *= t1;
            n1 = t1 * t1 * Simplex.dot2(Simplex.grad3[gi1], x1, y1);
        }
        let t2 = 0.5 - x2 * x2 - y2 * y2;
        if (t2 < 0) n2 = 0.0;
        else {
            t2 *= t2;
            n2 = t2 * t2 * Simplex.dot2(Simplex.grad3[gi2], x2, y2);
        }
        // Add contributions from each corner to get the final noise value, scaled to [-1,1].
        return 70.0 * (n0 + n1 + n2);
    }
    /** 3D raw Simplex noise, in [-1, 1]. */ static raw3d(seed, x, y, z) {
        let n0, n1, n2, n3; // Noise contributions from the four corners
        // Skew the input space to determine which simplex cell we're in
        const F3 = 1.0 / 3.0;
        const s = (x + y + z) * F3;
        const i = Simplex.fastfloor(x + s);
        const j = Simplex.fastfloor(y + s);
        const k = Simplex.fastfloor(z + s);
        const G3 = 1.0 / 6.0;
        const t = (i + j + k) * G3;
        const X0 = i - t; // Unskew the cell origin back to (x,y,z) space
        const Y0 = j - t;
        const Z0 = k - t;
        const x0 = x - X0; // The x,y,z distances from the cell origin
        const y0 = y - Y0;
        const z0 = z - Z0;
        // Determine which simplex we are in (six orderings).
        let i1, j1, k1; // Offsets for second corner
        let i2, j2, k2; // Offsets for third corner
        if (x0 >= y0) {
            if (y0 >= z0) {
                i1 = 1;
                j1 = 0;
                k1 = 0;
                i2 = 1;
                j2 = 1;
                k2 = 0;
            } else if (x0 >= z0) {
                i1 = 1;
                j1 = 0;
                k1 = 0;
                i2 = 1;
                j2 = 0;
                k2 = 1;
            } else {
                i1 = 0;
                j1 = 0;
                k1 = 1;
                i2 = 1;
                j2 = 0;
                k2 = 1;
            }
        } else {
            if (y0 < z0) {
                i1 = 0;
                j1 = 0;
                k1 = 1;
                i2 = 0;
                j2 = 1;
                k2 = 1;
            } else if (x0 < z0) {
                i1 = 0;
                j1 = 1;
                k1 = 0;
                i2 = 0;
                j2 = 1;
                k2 = 1;
            } else {
                i1 = 0;
                j1 = 1;
                k1 = 0;
                i2 = 1;
                j2 = 1;
                k2 = 0;
            }
        }
        const x1 = x0 - i1 + G3; // Offsets for second corner in (x,y,z) coords
        const y1 = y0 - j1 + G3;
        const z1 = z0 - k1 + G3;
        const x2 = x0 - i2 + 2.0 * G3; // Offsets for third corner in (x,y,z) coords
        const y2 = y0 - j2 + 2.0 * G3;
        const z2 = z0 - k2 + 2.0 * G3;
        const x3 = x0 - 1.0 + 3.0 * G3; // Offsets for last corner in (x,y,z) coords
        const y3 = y0 - 1.0 + 3.0 * G3;
        const z3 = z0 - 1.0 + 3.0 * G3;
        // Work out the hashed gradient indices of the four simplex corners
        const ii = i & 255;
        const jj = j & 255;
        const kk = k & 255;
        const gi0 = Simplex.perm(seed, ii + Simplex.perm(seed, jj + Simplex.perm(seed, kk))) % 12;
        const gi1 = Simplex.perm(seed, ii + i1 + Simplex.perm(seed, jj + j1 + Simplex.perm(seed, kk + k1))) % 12;
        const gi2 = Simplex.perm(seed, ii + i2 + Simplex.perm(seed, jj + j2 + Simplex.perm(seed, kk + k2))) % 12;
        const gi3 = Simplex.perm(seed, ii + 1 + Simplex.perm(seed, jj + 1 + Simplex.perm(seed, kk + 1))) % 12;
        // Calculate the contribution from the four corners
        let t0 = 0.6 - x0 * x0 - y0 * y0 - z0 * z0;
        if (t0 < 0) n0 = 0.0;
        else {
            t0 *= t0;
            n0 = t0 * t0 * Simplex.dot3(Simplex.grad3[gi0], x0, y0, z0);
        }
        let t1 = 0.6 - x1 * x1 - y1 * y1 - z1 * z1;
        if (t1 < 0) n1 = 0.0;
        else {
            t1 *= t1;
            n1 = t1 * t1 * Simplex.dot3(Simplex.grad3[gi1], x1, y1, z1);
        }
        let t2 = 0.6 - x2 * x2 - y2 * y2 - z2 * z2;
        if (t2 < 0) n2 = 0.0;
        else {
            t2 *= t2;
            n2 = t2 * t2 * Simplex.dot3(Simplex.grad3[gi2], x2, y2, z2);
        }
        let t3 = 0.6 - x3 * x3 - y3 * y3 - z3 * z3;
        if (t3 < 0) n3 = 0.0;
        else {
            t3 *= t3;
            n3 = t3 * t3 * Simplex.dot3(Simplex.grad3[gi3], x3, y3, z3);
        }
        return 32.0 * (n0 + n1 + n2 + n3);
    }
    /** 4D raw Simplex noise, in [-1, 1]. */ static raw4d(x, y, z, w) {
        const F4 = (Math.sqrt(5.0) - 1.0) / 4.0;
        const G4 = (5.0 - Math.sqrt(5.0)) / 20.0;
        let n0, n1, n2, n3, n4;
        // Skew the (x,y,z,w) space to determine which cell of 24 simplices we're in
        const s = (x + y + z + w) * F4;
        const i = Simplex.fastfloor(x + s);
        const j = Simplex.fastfloor(y + s);
        const k = Simplex.fastfloor(z + s);
        const l = Simplex.fastfloor(w + s);
        const t = (i + j + k + l) * G4;
        const X0 = i - t;
        const Y0 = j - t;
        const Z0 = k - t;
        const W0 = l - t;
        const x0 = x - X0;
        const y0 = y - Y0;
        const z0 = z - Z0;
        const w0 = w - W0;
        // Six pair-wise comparisons between the coordinates pick the simplex.
        const c1 = x0 > y0 ? 32 : 0;
        const c2 = x0 > z0 ? 16 : 0;
        const c3 = y0 > z0 ? 8 : 0;
        const c4 = x0 > w0 ? 4 : 0;
        const c5 = y0 > w0 ? 2 : 0;
        const c6 = z0 > w0 ? 1 : 0;
        const c = c1 + c2 + c3 + c4 + c5 + c6;
        const sc = Simplex.simplex[c];
        // The number 3 is at the largest coordinate, 2 the second largest, 1 the second smallest.
        const i1 = sc[0] >= 3 ? 1 : 0, j1 = sc[1] >= 3 ? 1 : 0, k1 = sc[2] >= 3 ? 1 : 0, l1 = sc[3] >= 3 ? 1 : 0;
        const i2 = sc[0] >= 2 ? 1 : 0, j2 = sc[1] >= 2 ? 1 : 0, k2 = sc[2] >= 2 ? 1 : 0, l2 = sc[3] >= 2 ? 1 : 0;
        const i3 = sc[0] >= 1 ? 1 : 0, j3 = sc[1] >= 1 ? 1 : 0, k3 = sc[2] >= 1 ? 1 : 0, l3 = sc[3] >= 1 ? 1 : 0;
        const x1 = x0 - i1 + G4, y1 = y0 - j1 + G4, z1 = z0 - k1 + G4, w1 = w0 - l1 + G4;
        const x2 = x0 - i2 + 2.0 * G4, y2 = y0 - j2 + 2.0 * G4, z2 = z0 - k2 + 2.0 * G4, w2 = w0 - l2 + 2.0 * G4;
        const x3 = x0 - i3 + 3.0 * G4, y3 = y0 - j3 + 3.0 * G4, z3 = z0 - k3 + 3.0 * G4, w3 = w0 - l3 + 3.0 * G4;
        const x4 = x0 - 1.0 + 4.0 * G4, y4 = y0 - 1.0 + 4.0 * G4, z4 = z0 - 1.0 + 4.0 * G4, w4 = w0 - 1.0 + 4.0 * G4;
        // Work out the hashed gradient indices of the five simplex corners
        const ii = i & 255;
        const jj = j & 255;
        const kk = k & 255;
        const ll = l & 255;
        const gi0 = (ii + (jj + (kk + ll))) % 32;
        const gi1 = (ii + i1 + (jj + j1 + (kk + k1 + (ll + l1)))) % 32;
        const gi2 = (ii + i2 + (jj + j2 + (kk + k2 + (ll + l2)))) % 32;
        const gi3 = (ii + i3 + (jj + j3 + (kk + k3 + (ll + l3)))) % 32;
        const gi4 = (ii + 1 + (jj + 1 + (kk + 1 + (ll + 1)))) % 32;
        let t0 = 0.6 - x0 * x0 - y0 * y0 - z0 * z0 - w0 * w0;
        if (t0 < 0) n0 = 0.0;
        else {
            t0 *= t0;
            n0 = t0 * t0 * Simplex.dot4(Simplex.grad4[gi0], x0, y0, z0, w0);
        }
        let t1 = 0.6 - x1 * x1 - y1 * y1 - z1 * z1 - w1 * w1;
        if (t1 < 0) n1 = 0.0;
        else {
            t1 *= t1;
            n1 = t1 * t1 * Simplex.dot4(Simplex.grad4[gi1], x1, y1, z1, w1);
        }
        let t2 = 0.6 - x2 * x2 - y2 * y2 - z2 * z2 - w2 * w2;
        if (t2 < 0) n2 = 0.0;
        else {
            t2 *= t2;
            n2 = t2 * t2 * Simplex.dot4(Simplex.grad4[gi2], x2, y2, z2, w2);
        }
        let t3 = 0.6 - x3 * x3 - y3 * y3 - z3 * z3 - w3 * w3;
        if (t3 < 0) n3 = 0.0;
        else {
            t3 *= t3;
            n3 = t3 * t3 * Simplex.dot4(Simplex.grad4[gi3], x3, y3, z3, w3);
        }
        let t4 = 0.6 - x4 * x4 - y4 * y4 - z4 * z4 - w4 * w4;
        if (t4 < 0) n4 = 0.0;
        else {
            t4 *= t4;
            n4 = t4 * t4 * Simplex.dot4(Simplex.grad4[gi4], x4, y4, z4, w4);
        }
        return 27.0 * (n0 + n1 + n2 + n3 + n4);
    }
    /** Tiled 2D noise over the rectangle (x1,y1)-(x1+w,y1+h), sampled at (x,y), scaled by scl. Uses raw 4D. */ static rawTiled(x, y, x1, y1, w, h, scl) {
        x /= scl;
        y /= scl;
        w /= scl;
        h /= scl;
        const x2 = x1 + w, y2 = y1 + h;
        const s = x / w, t = y / h;
        const dx = x2 - x1, dy = y2 - y1;
        const nx = x1 + Math.cos(s * 2 * PI) * dx / PI2;
        const ny = y1 + Math.cos(t * 2 * PI) * dy / PI2;
        const nz = x1 + Math.sin(s * 2 * PI) * dx / PI2;
        const nw = y1 + Math.sin(t * 2 * PI) * dy / PI2;
        return Simplex.raw4d(nx, ny, nz, nw);
    }
    /** Hash: seed (any) + x (masked to 0-255) → 0-255. Java int arithmetic. */ static perm(seed, x) {
        let h = Math.imul(x & 255, 0x45d9f3b) | 0;
        h = Math.imul(h >>> 16 ^ h, 0x45d9f3b + seed | 0) | 0;
        h = h >>> 16 ^ h | 0;
        return h & 0xff;
    }
    /** Java fastfloor: (int)x when positive, (int)x - 1 otherwise. */ static fastfloor(x) {
        return x > 0 ? Math.trunc(x) : Math.trunc(x) - 1;
    }
    static dot2(g, x, y) {
        return g[0] * x + g[1] * y;
    }
    static dot3(g, x, y, z) {
        return g[0] * x + g[1] * y + g[2] * z;
    }
    static dot4(g, x, y, z, w) {
        return g[0] * x + g[1] * y + g[2] * z + g[3] * w;
    }
}
/** arc.util.noise.VectorTable — 256 random unit-ish gradient vectors (x,y,z triples). */ const randomVectors = [
    -0.763874,
    -0.596439,
    -0.246489,
    0.396055,
    0.904518,
    -0.158073,
    -0.499004,
    -0.8665,
    -0.0131631,
    0.468724,
    -0.824756,
    0.316346,
    0.829598,
    0.43195,
    0.353816,
    -0.454473,
    0.629497,
    -0.630228,
    -0.162349,
    -0.869962,
    -0.465628,
    0.932805,
    0.253451,
    0.256198,
    -0.345419,
    0.927299,
    -0.144227,
    -0.715026,
    -0.293698,
    -0.634413,
    -0.245997,
    0.717467,
    -0.651711,
    -0.967409,
    -0.250435,
    -0.037451,
    0.901729,
    0.397108,
    -0.170852,
    0.892657,
    -0.0720622,
    -0.444938,
    0.0260084,
    -0.0361701,
    0.999007,
    0.949107,
    -0.19486,
    0.247439,
    0.471803,
    -0.807064,
    -0.355036,
    0.879737,
    0.141845,
    0.453809,
    0.570747,
    0.696415,
    0.435033,
    -0.141751,
    -0.988233,
    -0.0574584,
    -0.58219,
    -0.0303005,
    0.812488,
    -0.60922,
    0.239482,
    -0.755975,
    0.299394,
    -0.197066,
    -0.933557,
    -0.851615,
    -0.220702,
    -0.47544,
    0.848886,
    0.341829,
    -0.403169,
    -0.156129,
    -0.687241,
    0.709453,
    -0.665651,
    0.626724,
    0.405124,
    0.595914,
    -0.674582,
    0.43569,
    0.171025,
    -0.509292,
    0.843428,
    0.78605,
    0.536414,
    -0.307222,
    0.18905,
    -0.791613,
    0.581042,
    -0.294916,
    0.844994,
    0.446105,
    0.342031,
    -0.58736,
    -0.7335,
    0.57155,
    0.7869,
    0.232635,
    0.885026,
    -0.408223,
    0.223791,
    -0.789518,
    0.571645,
    0.223347,
    0.774571,
    0.31566,
    0.548087,
    -0.79695,
    -0.0433603,
    -0.602487,
    -0.142425,
    -0.473249,
    -0.869339,
    -0.0698838,
    0.170442,
    0.982886,
    0.687815,
    -0.484748,
    0.540306,
    0.543703,
    -0.534446,
    -0.647112,
    0.97186,
    0.184391,
    -0.146588,
    0.707084,
    0.485713,
    -0.513921,
    0.942302,
    0.331945,
    0.043348,
    0.499084,
    0.599922,
    0.625307,
    -0.289203,
    0.211107,
    0.9337,
    0.412433,
    -0.71667,
    -0.56239,
    0.87721,
    -0.082816,
    0.47291,
    -0.420685,
    -0.214278,
    0.881538,
    0.752558,
    -0.0391579,
    0.657361,
    0.0765725,
    -0.996789,
    0.0234082,
    -0.544312,
    -0.309435,
    -0.779727,
    -0.455358,
    -0.415572,
    0.787368,
    -0.874586,
    0.483746,
    0.0330131,
    0.245172,
    -0.0838623,
    0.965846,
    0.382293,
    -0.432813,
    0.81641,
    -0.287735,
    -0.905514,
    0.311853,
    -0.667704,
    0.704955,
    -0.239186,
    0.717885,
    -0.464002,
    -0.518983,
    0.976342,
    -0.214895,
    0.0240053,
    -0.0733096,
    -0.921136,
    0.382276,
    -0.986284,
    0.151224,
    -0.0661379,
    -0.899319,
    -0.429671,
    0.0812908,
    0.652102,
    -0.724625,
    0.222893,
    0.203761,
    0.458023,
    -0.865272,
    -0.030396,
    0.698724,
    -0.714745,
    -0.460232,
    0.839138,
    0.289887,
    -0.0898602,
    0.837894,
    0.538386,
    -0.731595,
    0.0793784,
    0.677102,
    -0.447236,
    -0.788397,
    0.422386,
    0.186481,
    0.645855,
    -0.740335,
    -0.259006,
    0.935463,
    0.240467,
    0.445839,
    0.819655,
    -0.359712,
    0.349962,
    0.755022,
    -0.554499,
    -0.997078,
    -0.0359577,
    0.0673977,
    -0.431163,
    -0.147516,
    -0.890133,
    0.299648,
    -0.63914,
    0.708316,
    0.397043,
    0.566526,
    -0.722084,
    -0.502489,
    0.438308,
    -0.745246,
    0.0687235,
    0.354097,
    0.93268,
    -0.0476651,
    -0.462597,
    0.885286,
    -0.221934,
    0.900739,
    -0.373383,
    -0.956107,
    -0.225676,
    0.186893,
    -0.187627,
    0.391487,
    -0.900852,
    -0.224209,
    -0.315405,
    0.92209,
    -0.730807,
    -0.537068,
    0.421283,
    -0.0353135,
    -0.816748,
    0.575913,
    -0.941391,
    0.176991,
    -0.287153,
    -0.154174,
    0.390458,
    0.90762,
    -0.283847,
    0.533842,
    0.796519,
    -0.482737,
    -0.850448,
    0.209052,
    -0.649175,
    0.477748,
    0.591886,
    0.885373,
    -0.405387,
    -0.227543,
    -0.147261,
    0.181623,
    -0.972279,
    0.0959236,
    -0.115847,
    -0.988624,
    -0.89724,
    -0.191348,
    0.397928,
    0.903553,
    -0.428461,
    -0.00350461,
    0.849072,
    -0.295807,
    -0.437693,
    0.65551,
    0.741754,
    -0.141804,
    0.61598,
    -0.178669,
    0.767232,
    0.0112967,
    0.932256,
    -0.361623,
    -0.793031,
    0.258012,
    0.551845,
    0.421933,
    0.454311,
    0.784585,
    -0.319993,
    0.0401618,
    -0.946568,
    -0.81571,
    0.551307,
    -0.175151,
    -0.377644,
    0.00322313,
    0.925945,
    0.129759,
    -0.666581,
    -0.734052,
    0.601901,
    -0.654237,
    -0.457919,
    -0.927463,
    -0.0343576,
    -0.372334,
    -0.438663,
    -0.868301,
    -0.231578,
    -0.648845,
    -0.749138,
    -0.133387,
    0.507393,
    -0.588294,
    0.629653,
    0.726958,
    0.623665,
    0.287358,
    0.411159,
    0.367614,
    -0.834151,
    0.806333,
    0.585117,
    -0.0864016,
    0.263935,
    -0.880876,
    0.392932,
    0.421546,
    -0.201336,
    0.884174,
    -0.683198,
    -0.569557,
    -0.456996,
    -0.117116,
    -0.0406654,
    -0.992285,
    -0.643679,
    -0.109196,
    -0.757465,
    -0.561559,
    -0.62989,
    0.536554,
    0.0628422,
    0.104677,
    -0.992519,
    0.480759,
    -0.2867,
    -0.828658,
    -0.228559,
    -0.228965,
    -0.946222,
    -0.10194,
    -0.65706,
    -0.746914,
    0.0689193,
    -0.678236,
    0.731605,
    0.401019,
    -0.754026,
    0.52022,
    -0.742141,
    0.547083,
    -0.387203,
    -0.00210603,
    -0.796417,
    -0.604745,
    0.296725,
    -0.409909,
    -0.862513,
    -0.260932,
    -0.798201,
    0.542945,
    -0.641628,
    0.742379,
    0.192838,
    -0.186009,
    -0.101514,
    0.97729,
    0.106711,
    -0.962067,
    0.251079,
    -0.743499,
    0.30988,
    -0.592607,
    -0.795853,
    -0.605066,
    -0.0226607,
    -0.828661,
    -0.419471,
    -0.370628,
    0.0847218,
    -0.489815,
    -0.8677,
    -0.381405,
    0.788019,
    -0.483276,
    0.282042,
    -0.953394,
    0.107205,
    0.530774,
    0.847413,
    0.0130696,
    0.0515397,
    0.922524,
    0.382484,
    -0.631467,
    -0.709046,
    0.313852,
    0.688248,
    0.517273,
    0.508668,
    0.646689,
    -0.333782,
    -0.685845,
    -0.932528,
    -0.247532,
    -0.262906,
    0.630609,
    0.68757,
    -0.359973,
    0.577805,
    -0.394189,
    0.714673,
    -0.887833,
    -0.437301,
    -0.14325,
    0.690982,
    0.174003,
    0.701617,
    -0.866701,
    0.0118182,
    0.498689,
    -0.482876,
    0.727143,
    0.487949,
    -0.577567,
    0.682593,
    -0.447752,
    0.373768,
    0.0982991,
    0.922299,
    0.170744,
    0.964243,
    -0.202687,
    0.993654,
    -0.035791,
    -0.106632,
    0.587065,
    0.4143,
    -0.695493,
    -0.396509,
    0.26509,
    -0.878924,
    -0.0866853,
    0.83553,
    -0.542563,
    0.923193,
    0.133398,
    -0.360443,
    0.00379108,
    -0.258618,
    0.965972,
    0.239144,
    0.245154,
    -0.939526,
    0.758731,
    -0.555871,
    0.33961,
    0.295355,
    0.309513,
    0.903862,
    0.0531222,
    -0.91003,
    -0.411124,
    0.270452,
    0.0229439,
    -0.96246,
    0.563634,
    0.0324352,
    0.825387,
    0.156326,
    0.147392,
    0.976646,
    -0.0410141,
    0.981824,
    0.185309,
    -0.385562,
    -0.576343,
    -0.720535,
    0.388281,
    0.904441,
    0.176702,
    0.945561,
    -0.192859,
    -0.262146,
    0.844504,
    0.520193,
    0.127325,
    0.0330893,
    0.999121,
    -0.0257505,
    -0.592616,
    -0.482475,
    -0.644999,
    0.539471,
    0.631024,
    -0.557476,
    0.655851,
    -0.027319,
    -0.754396,
    0.274465,
    0.887659,
    0.369772,
    -0.123419,
    0.975177,
    -0.183842,
    -0.223429,
    0.708045,
    0.66989,
    -0.908654,
    0.196302,
    0.368528,
    -0.95759,
    -0.00863708,
    0.288005,
    0.960535,
    0.030592,
    0.276472,
    -0.413146,
    0.907537,
    0.0754161,
    -0.847992,
    0.350849,
    -0.397259,
    0.614736,
    0.395841,
    0.68221,
    -0.503504,
    -0.666128,
    -0.550234,
    -0.268833,
    -0.738524,
    -0.618314,
    0.792737,
    -0.60001,
    -0.107502,
    -0.637582,
    0.508144,
    -0.579032,
    0.750105,
    0.282165,
    -0.598101,
    -0.351199,
    -0.392294,
    -0.850155,
    0.250126,
    -0.960993,
    -0.118025,
    -0.732341,
    0.680909,
    -0.0063274,
    -0.760674,
    -0.141009,
    0.633634,
    0.222823,
    -0.304012,
    0.926243,
    0.209178,
    0.505671,
    0.836984,
    0.757914,
    -0.56629,
    -0.323857,
    -0.782926,
    -0.339196,
    0.52151,
    -0.462952,
    0.585565,
    0.665424,
    0.61879,
    0.194119,
    -0.761194,
    0.741388,
    -0.276743,
    0.611357,
    0.707571,
    0.702621,
    0.0752872,
    0.156562,
    0.819977,
    0.550569,
    -0.793606,
    0.440216,
    0.42,
    0.234547,
    0.885309,
    -0.401517,
    0.132598,
    0.80115,
    -0.58359,
    -0.377899,
    -0.639179,
    0.669808,
    -0.865993,
    -0.396465,
    0.304748,
    -0.624815,
    -0.44283,
    0.643046,
    -0.485705,
    0.825614,
    -0.287146,
    -0.971788,
    0.175535,
    0.157529,
    -0.456027,
    0.392629,
    0.798675,
    -0.0104443,
    0.521623,
    -0.853112,
    -0.660575,
    -0.74519,
    0.091282,
    -0.0157698,
    -0.307475,
    -0.951425,
    -0.603467,
    -0.250192,
    0.757121,
    0.506876,
    0.25006,
    0.824952,
    0.255404,
    0.966794,
    0.00884498,
    0.466764,
    -0.874228,
    -0.133625,
    0.475077,
    -0.0682351,
    -0.877295,
    -0.224967,
    -0.938972,
    -0.260233,
    -0.377929,
    -0.814757,
    -0.439705,
    -0.305847,
    0.542333,
    -0.782517,
    0.26658,
    -0.902905,
    -0.337191,
    0.0275773,
    0.322158,
    -0.946284,
    0.0185422,
    0.716349,
    0.697496,
    -0.20483,
    0.978416,
    0.0273371,
    -0.898276,
    0.373969,
    0.230752,
    -0.00909378,
    0.546594,
    0.837349,
    0.6602,
    -0.751089,
    0.000959236,
    0.855301,
    -0.303056,
    0.420259,
    0.797138,
    0.0623013,
    -0.600574,
    0.48947,
    -0.866813,
    0.0951509,
    0.251142,
    0.674531,
    0.694216,
    -0.578422,
    -0.737373,
    -0.348867,
    -0.254689,
    -0.514807,
    0.818601,
    0.374972,
    0.761612,
    0.528529,
    0.640303,
    -0.734271,
    -0.225517,
    -0.638076,
    0.285527,
    0.715075,
    0.772956,
    -0.15984,
    -0.613995,
    0.798217,
    -0.590628,
    0.118356,
    -0.986276,
    -0.0578337,
    -0.154644,
    -0.312988,
    -0.94549,
    0.0899272,
    -0.497338,
    0.178325,
    0.849032,
    -0.101136,
    -0.981014,
    0.165477,
    -0.521688,
    0.0553434,
    -0.851339,
    -0.786182,
    -0.583814,
    0.202678,
    -0.565191,
    0.821858,
    -0.0714658,
    0.437895,
    0.152598,
    -0.885981,
    -0.92394,
    0.353436,
    -0.14635,
    0.212189,
    -0.815162,
    -0.538969,
    -0.859262,
    0.143405,
    -0.491024,
    0.991353,
    0.112814,
    0.0670273,
    0.0337884,
    -0.979891,
    -0.196654,
    0.0
];
const Ridged = {
    noise2d (seed, x, y, a, b, c) {
        if (c !== undefined) return ridged2dImpl(seed, x, y, a, b ?? 0.5, c);
        if (b !== undefined) return ridged2dImpl(seed, x, y, a, 0.5, b);
        return ridged2dImpl(seed, x, y, 1, 0.5, a);
    },
    noise3d (seed, x, y, z, a, b) {
        if (b !== undefined) return ridged3dImpl(seed, x, y, z, a, b);
        return ridged3dImpl(seed, x, y, z, 1, a);
    }
};
function ridged2dImpl(seed, x, y, octaves, persistence, frequency) {
    let x1 = x * frequency;
    let y1 = y * frequency;
    let signal;
    let value = 0.0;
    let weight = 1.0;
    const offset = 1.0;
    const gain = 2.0;
    let sweight = 1.0;
    for(let curOctave = 0; curOctave < octaves; curOctave++){
        const nx = ridgedRange(x1);
        const ny = ridgedRange(y1);
        // Create a unit-length cube aligned along an integer boundary around the input point.
        const x0 = nx > 0.0 ? Math.trunc(nx) : Math.trunc(nx) - 1;
        const x11 = x0 + 1;
        const y0 = ny > 0.0 ? Math.trunc(ny) : Math.trunc(ny) - 1;
        const y11 = y0 + 1;
        // Map the difference between the input and cube-lower coordinates onto an S-curve (quality 2 = best).
        const xs = ridgedScurve5(nx - x0);
        const ys = ridgedScurve5(ny - y0);
        // Trilinear interpolation of gradient noise at the four vertices.
        const octSeed = seed + curOctave & 0x7fffffff;
        let n0 = ridgedGradientNoise(nx, ny, x0, y0, octSeed);
        let n1 = ridgedGradientNoise(nx, ny, x11, y0, octSeed);
        const ix0 = ridgedLerp(n0, n1, xs);
        n0 = ridgedGradientNoise(nx, ny, x0, y11, octSeed);
        n1 = ridgedGradientNoise(nx, ny, x11, y11, octSeed);
        const ix1 = ridgedLerp(n0, n1, xs);
        const iy0 = ridgedLerp(ix0, ix1, ys);
        signal = iy0;
        // Make the ridges: |signal|, offset, then square for sharpness.
        signal = Math.abs(signal);
        signal = offset - signal;
        signal *= signal;
        // Weight successive contributions by the previous signal.
        signal *= weight;
        weight = signal * gain;
        if (weight > 1.0) weight = 1.0;
        if (weight < 0.0) weight = 0.0;
        value += signal * sweight;
        sweight *= persistence;
        // Go to the next octave.
        x1 *= 2;
        y1 *= 2;
    }
    return Math.fround(value * 1.25 - 1.0); // Java: (float) cast
}
function ridged3dImpl(seed, x, y, z, octaves, frequency) {
    let x1 = x * frequency;
    let y1 = y * frequency;
    let z1 = z * frequency;
    let signal;
    let value = 0.0;
    let weight = 1.0;
    const offset = 1.0;
    const gain = 2.0;
    const scaling = 0.5;
    let sweight = 1.0;
    for(let curOctave = 0; curOctave < octaves; curOctave++){
        const nx = ridgedRange(x1);
        const ny = ridgedRange(y1);
        const nz = ridgedRange(z1);
        const x0 = nx > 0.0 ? Math.trunc(nx) : Math.trunc(nx) - 1;
        const x11 = x0 + 1;
        const y0 = ny > 0.0 ? Math.trunc(ny) : Math.trunc(ny) - 1;
        const y11 = y0 + 1;
        const z0 = nz > 0.0 ? Math.trunc(nz) : Math.trunc(nz) - 1;
        const z11 = z0 + 1;
        const xs = ridgedScurve5(nx - x0);
        const ys = ridgedScurve5(ny - y0);
        const zs = ridgedScurve5(nz - z0);
        const octSeed = seed + curOctave & 0x7fffffff;
        let n0 = ridgedGradientNoise3D(nx, ny, nz, x0, y0, z0, octSeed);
        let n1 = ridgedGradientNoise3D(nx, ny, nz, x11, y0, z0, octSeed);
        const ix0 = ridgedLerp(n0, n1, xs);
        n0 = ridgedGradientNoise3D(nx, ny, nz, x0, y11, z0, octSeed);
        n1 = ridgedGradientNoise3D(nx, ny, nz, x11, y11, z0, octSeed);
        const ix1 = ridgedLerp(n0, n1, xs);
        const iy0 = ridgedLerp(ix0, ix1, ys);
        n0 = ridgedGradientNoise3D(nx, ny, nz, x0, y0, z11, octSeed);
        n1 = ridgedGradientNoise3D(nx, ny, nz, x11, y0, z11, octSeed);
        const ix0b = ridgedLerp(n0, n1, xs);
        n0 = ridgedGradientNoise3D(nx, ny, nz, x0, y11, z11, octSeed);
        n1 = ridgedGradientNoise3D(nx, ny, nz, x11, y11, z11, octSeed);
        const ix1b = ridgedLerp(n0, n1, xs);
        const iy1 = ridgedLerp(ix0b, ix1b, ys);
        signal = ridgedLerp(iy0, iy1, zs);
        signal = Math.abs(signal);
        signal = offset - signal;
        signal *= signal;
        signal *= weight;
        weight = signal * gain;
        if (weight > 1.0) weight = 1.0;
        if (weight < 0.0) weight = 0.0;
        value += signal * sweight;
        sweight *= scaling;
        x1 *= 2;
        y1 *= 2;
        z1 *= 2;
    }
    return Math.fround(value * 1.25 - 1.0); // Java: (float) cast
}
function ridgedRange(n) {
    if (n >= 1073741824.0) return 2.0 * (n % 1073741824.0) - 1073741824.0;
    if (n <= -1073741824.0) return 2.0 * (n % 1073741824.0) + 1073741824.0;
    return n;
}
function ridgedGradientNoise3D(fx, fy, fz, ix, iy, iz, seed) {
    const X_NOISE_GEN = 1619, Y_NOISE_GEN = 31337, Z_NOISE_GEN = 6971, SEED_NOISE_GEN = 1013, SHIFT_NOISE_GEN = 8;
    let vectorIndex = Math.imul(X_NOISE_GEN, ix) + Math.imul(Y_NOISE_GEN, iy) + Math.imul(Z_NOISE_GEN, iz) + Math.imul(SEED_NOISE_GEN, seed) | 0;
    vectorIndex ^= vectorIndex >> SHIFT_NOISE_GEN;
    vectorIndex &= 0xff;
    vectorIndex *= 3;
    const xvGradient = randomVectors[vectorIndex];
    const yvGradient = randomVectors[vectorIndex + 1];
    const zvGradient = randomVectors[vectorIndex + 2];
    const xvPoint = fx - ix;
    const yvPoint = fy - iy;
    const zvPoint = fz - iz;
    return (xvGradient * xvPoint + yvGradient * yvPoint + zvGradient * zvPoint) * 2.12;
}
function ridgedGradientNoise(fx, fy, ix, iy, seed) {
    const X_NOISE_GEN = 1619, Y_NOISE_GEN = 31337, SEED_NOISE_GEN = 1013, SHIFT_NOISE_GEN = 8;
    let vectorIndex = Math.imul(X_NOISE_GEN, ix) + Math.imul(Y_NOISE_GEN, iy) + Math.imul(SEED_NOISE_GEN, seed) | 0;
    vectorIndex ^= vectorIndex >> SHIFT_NOISE_GEN;
    vectorIndex &= 0xff;
    vectorIndex *= 3;
    const xvGradient = randomVectors[vectorIndex];
    const yvGradient = randomVectors[vectorIndex + 1];
    const xvPoint = fx - ix;
    const yvPoint = fy - iy;
    return (xvGradient * xvPoint + yvGradient * yvPoint) * 2.12;
}
function ridgedLerp(n0, n1, a) {
    return (1.0 - a) * n0 + a * n1;
}
function ridgedScurve5(a) {
    const a3 = a * a * a;
    const a4 = a3 * a;
    const a5 = a4 * a;
    return 6.0 * a5 - 15.0 * a4 + 10.0 * a3;
}
/**
 * arc.util.noise.Noise — Perlin noise with a permutation table initialized from
 * a seed with java.util.Random (ported with our Java-compatible `Rand` LCG).
 */ const NP = 8;
const P_BITS = 8;
const B = 1 << P_BITS;
const M = B - 1;
const N = 1 << NP;
const perlinState = {
    seed: 100,
    p: new Int32Array(B + B + 2),
    g2: Array.from({
        length: B + B + 2
    }, ()=>[
            0,
            0
        ]),
    g1: new Float64Array(B + B + 2),
    points: Array.from({
        length: 32
    }, ()=>[
            0,
            0,
            0
        ])
};
function perlinInit() {
    const r = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Rand"](BigInt(perlinState.seed));
    const { p, g1, g2, points } = perlinState;
    let i, j, k;
    let u, v, w, U, V, W, Hi, Lo;
    for(i = 0; i < B; i++){
        p[i] = i;
        g1[i] = 2 * r.nextDouble() - 1;
        do {
            u = 2 * r.nextDouble() - 1;
            v = 2 * r.nextDouble() - 1;
        }while (u * u + v * v > 1 || Math.abs(u) > 2.5 * Math.abs(v) || Math.abs(v) > 2.5 * Math.abs(u) || Math.abs(Math.abs(u) - Math.abs(v)) < 0.4)
        g2[i][0] = u;
        g2[i][1] = v;
        perlinNormalize2(g2[i]);
        do {
            u = 2 * r.nextDouble() - 1;
            v = 2 * r.nextDouble() - 1;
            w = 2 * r.nextDouble() - 1;
            U = Math.abs(u);
            V = Math.abs(v);
            W = Math.abs(w);
            Lo = Math.min(U, Math.min(V, W));
            Hi = Math.max(U, Math.max(V, W));
        }while (u * u + v * v + w * w > 1 || Hi > 4 * Lo || Math.min(Math.abs(U - V), Math.min(Math.abs(U - W), Math.abs(V - W))) < 0.2)
    }
    while(--i > 0){
        k = p[i];
        j = Number(r.nextLong() & BigInt(M));
        p[i] = p[j];
        p[j] = k;
    }
    for(i = 0; i < B + 2; i++){
        p[B + i] = p[i];
        g1[B + i] = g1[i];
        for(j = 0; j < 2; j++){
            g2[B + i][j] = g2[i][j];
        }
    }
    points[3][0] = points[3][1] = points[3][2] = Math.sqrt(1 / 3);
    const r2 = Math.sqrt(1 / 2);
    const s = Math.sqrt(2 + r2 + r2);
    for(i = 0; i < 3; i++){
        for(j = 0; j < 3; j++){
            points[i][j] = (i === j ? 1 + r2 + r2 : r2) / s;
        }
    }
    for(i = 0; i <= 1; i++){
        for(j = 0; j <= 1; j++){
            for(k = 0; k <= 1; k++){
                const n = i + j * 2 + k * 4;
                if (n > 0) {
                    for(let m = 0; m < 4; m++){
                        points[4 * n + m][0] = (i === 0 ? 1 : -1) * points[m][0];
                        points[4 * n + m][1] = (j === 0 ? 1 : -1) * points[m][1];
                        points[4 * n + m][2] = (k === 0 ? 1 : -1) * points[m][2];
                    }
                }
            }
        }
    }
}
function perlinNormalize2(v) {
    const s = Math.sqrt(v[0] * v[0] + v[1] * v[1]);
    v[0] = v[0] / s;
    v[1] = v[1] / s;
}
function perlinG(i) {
    return perlinState.points[i % 32];
}
const Noise = {
    setSeed (seed) {
        perlinState.seed = seed;
        perlinInit();
    },
    /** 1D raw perlin noise. */ rawNoise1 (x) {
        const { p, g1 } = perlinState;
        const t = x + N;
        const bx0 = Math.trunc(t) & M;
        const bx1 = bx0 + 1 & M;
        const rx0 = t - Math.trunc(t);
        const rx1 = rx0 - 1;
        const sx = perlinSCurve(rx0);
        const u = rx0 * g1[p[bx0]];
        const v = rx1 * g1[p[bx1]];
        return perlinLerp(sx, u, v);
    },
    /** 2D raw perlin noise. */ rawNoise2 (x, y) {
        const { p, g2 } = perlinState;
        const t = x + N;
        const bx0 = Math.trunc(t) & M;
        const bx1 = bx0 + 1 & M;
        const rx0 = t - Math.trunc(t);
        const rx1 = rx0 - 1;
        const t2 = y + N;
        const by0 = Math.trunc(t2) & M;
        const by1 = by0 + 1 & M;
        const ry0 = t2 - Math.trunc(t2);
        const ry1 = ry0 - 1;
        const i = p[bx0];
        const j = p[bx1];
        const b00 = p[i + by0];
        const b10 = p[j + by0];
        const b01 = p[i + by1];
        const b11 = p[j + by1];
        const sx = perlinSCurve(rx0);
        const sy = perlinSCurve(ry0);
        let q = g2[b00];
        let u = rx0 * q[0] + ry0 * q[1];
        q = g2[b10];
        let v = rx1 * q[0] + ry0 * q[1];
        const a = perlinLerp(sx, u, v);
        q = g2[b01];
        u = rx0 * q[0] + ry1 * q[1];
        q = g2[b11];
        v = rx1 * q[0] + ry1 * q[1];
        const b = perlinLerp(sx, u, v);
        return perlinLerp(sy, a, b);
    },
    /** 3D raw perlin noise. */ rawNoise3 (x, y, z) {
        const { p, points } = perlinState;
        let bx = Math.trunc(Math.floor(x) % B);
        if (bx < 0) bx += B;
        const rx0 = x - Math.floor(x);
        const rx1 = rx0 - 1;
        let by = Math.trunc(Math.floor(y) % B);
        if (by < 0) by += B;
        const ry0 = y - Math.floor(y);
        const ry1 = ry0 - 1;
        let bz = Math.trunc(Math.floor(z) % B);
        if (bz < 0) bz += B;
        const rz = z - Math.floor(z);
        const b0 = p[bx];
        bx++;
        const b1 = p[bx];
        const b00 = p[b0 + by];
        const b10 = p[b1 + by];
        by++;
        const b01 = p[b0 + by];
        const b11 = p[b1 + by];
        const sx = perlinSCurve(rx0);
        const sy = perlinSCurve(ry0);
        const sz = perlinSCurve(rz);
        // first z layer (4 vertices, trilinear — note q is reassigned between u and v in the Java source)
        let q = perlinG(b00 + bz);
        let u = rx0 * q[0] + ry0 * q[1] + rz * q[2];
        q = perlinG(b10 + bz);
        let v = rx1 * q[0] + ry0 * q[1] + rz * q[2];
        let a = perlinLerp(sx, u, v);
        q = perlinG(b01 + bz);
        u = rx0 * q[0] + ry1 * q[1] + rz * q[2];
        q = perlinG(b11 + bz);
        v = rx1 * q[0] + ry1 * q[1] + rz * q[2];
        const b = perlinLerp(sx, u, v);
        const c = perlinLerp(sy, a, b);
        bz++;
        const rz1 = rz - 1;
        // second z layer (bz + 1, rz - 1)
        q = perlinG(b00 + bz);
        u = rx0 * q[0] + ry0 * q[1] + rz1 * q[2];
        q = perlinG(b10 + bz);
        v = rx1 * q[0] + ry0 * q[1] + rz1 * q[2];
        a = perlinLerp(sx, u, v);
        q = perlinG(b01 + bz);
        u = rx0 * q[0] + ry1 * q[1] + rz1 * q[2];
        q = perlinG(b11 + bz);
        v = rx1 * q[0] + ry1 * q[1] + rz1 * q[2];
        const b2 = perlinLerp(sx, u, v);
        const d = perlinLerp(sy, a, b2);
        return perlinLerp(sz, c, d);
    },
    /** Java overload dispatch: rawNoise(x[, y][, z]). */ rawNoise (x, y, z) {
        if (z !== undefined) return Noise.rawNoise3(x, y, z);
        if (y !== undefined) return Noise.rawNoise2(x, y);
        return Noise.rawNoise1(x);
    },
    snoise (x, y, scale, mag, exp) {
        // Java float params: x/scale and y/scale round to f32 before entering rawNoise
        if (exp !== undefined) return Math.pow(Noise.rawNoise2(Math.fround(x / scale), Math.fround(y / scale)) * mag, exp);
        return Math.fround(Noise.rawNoise2(Math.fround(x / scale), Math.fround(y / scale)) * mag);
    },
    snoise3 (x, y, z, scale, mag) {
        return Math.fround(Noise.rawNoise3(Math.fround(x / scale), Math.fround(y / scale), Math.fround(z / scale)) * mag);
    },
    /** Normalized (0..mag) 2D noise. */ nnoise (x, y, scale, mag) {
        // Java: (float)((snoise(...) + mag) / 2.0) — float + float is an f32 add
        return Math.fround(Math.fround(Noise.snoise(x, y, scale, mag) + mag) / 2.0);
    },
    noise (x, y, scale, mag, exp) {
        if (exp !== undefined) return Math.fround(Noise.snoise(x, y, scale, mag, exp) / 2.0);
        return Math.fround(Noise.snoise(x, y, scale, mag) / 2.0);
    },
    fnoise (x, y, scale, mag) {
        return Math.fround(Noise.rawNoise2(Math.fround(x / scale), Math.fround(y / scale)) * mag);
    }
};
function perlinLerp(t, a, b) {
    return a + t * (b - a);
}
function perlinSCurve(t) {
    return t * t * (3 - t - t);
}
// initialize with the default seed (100), like the Java static initializer
perlinInit();
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/src/game/arc/scene/scene.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Scene",
    ()=>Scene
]);
/**
 * Scene — port of arc.scene.Scene: root group, input routing (touch/mouse/
 * wheel/keys with capture + drag focus), hover enter/exit tracking, keyboard
 * and scroll focus with FocusEvents, a named style registry, and simple
 * tooltips.
 *
 * Coordinate system: y-down; stage coordinates equal screen/canvas pixels
 * (the UI camera is a fullscreen ortho projection managed by the batch).
 */ var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__ = __turbopack_context__.i("[project]/src/game/arc/scene/element.ts [app-client] (ecmascript) <locals>");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/font.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$table$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/scene/table.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$widgets$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/scene/widgets.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$dialog$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/scene/dialog.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$drawable$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/scene/drawable.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/util/math.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/core.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/input/input.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$camera$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/src/game/arc/graphics/camera.ts [app-client] (ecmascript)");
;
;
;
;
;
;
;
;
;
// make sure Table gains its widget factories before any UI is built
(0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$widgets$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["installWidgetFactories"])();
class Scene {
    root;
    batch;
    /** margins for fill layouts */ marginLeft = 0;
    marginRight = 0;
    marginTop = 0;
    marginBottom = 0;
    widthV = 0;
    heightV = 0;
    styleDefaults = new Map();
    tempCoords = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$util$2f$math$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Vec2"]();
    pointerOverActors = new Array(20).fill(null);
    pointerTouched = new Array(20).fill(false);
    pointerScreenX = new Array(20).fill(0);
    pointerScreenY = new Array(20).fill(0);
    touchFocuses = [];
    mouseScreenX = 0;
    mouseScreenY = 0;
    mouseOverElement = null;
    keyboardFocusEl = null;
    scrollFocusEl = null;
    actionsRequestRendering = true;
    // tooltip state
    tooltipTimer = 0;
    tooltipTable = null;
    tooltipText = '';
    constructor(batch, width = 0, height = 0){
        this.batch = batch;
        this.widthV = width;
        this.heightV = height;
        this.root = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["Group"]();
        this.root.touchable = 'childrenOnly';
        this.root.setScene(this);
        this.root.setSize(width, height);
    }
    // -- styles ---------------------------------------------------------------
    getStyle(name) {
        return this.styleDefaults.get(name) ?? null;
    }
    hasStyle(name) {
        return this.styleDefaults.has(name);
    }
    addStyle(name, style) {
        this.styleDefaults.set(name, style);
    }
    // -- queries ----------------------------------------------------------------
    getHoverElement() {
        return this.mouseOverElement;
    }
    hasField() {
        return this.getKeyboardFocus() instanceof __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$widgets$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["TextField"];
    }
    hasMouse() {
        return this.getHoverElement() != null;
    }
    hasMouseAt(mousex, mousey) {
        return this.hit(mousex, mousey, true) != null;
    }
    hasDialog() {
        // arc: scrollFocus instanceof Dialog || keyboardFocus is (descendant of)
        // any Dialog — isDescendantOf(pred) includes the element itself.
        if (this.getScrollFocus() instanceof __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$dialog$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Dialog"]) return true;
        let e = this.getKeyboardFocus();
        while(e != null){
            if (e instanceof __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$dialog$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Dialog"]) return true;
            e = e.parent;
        }
        return false;
    }
    hasKeyboard() {
        return this.getKeyboardFocus() != null;
    }
    hasScroll() {
        return this.getScrollFocus() != null;
    }
    getDialog() {
        const kb = this.getKeyboardFocus();
        if (kb instanceof __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$dialog$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Dialog"]) return kb;
        const sf = this.getScrollFocus();
        if (sf instanceof __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$dialog$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Dialog"]) return sf;
        return null;
    }
    // -- main loop ---------------------------------------------------------------
    draw() {
        if (!this.root.visible) return;
        // fullscreen y-down ortho projection (0..w, 0..h — top-left origin)
        if (this.projW !== this.widthV || this.projH !== this.heightV || this.projectionDirty) {
            this.projW = this.widthV;
            this.projH = this.heightV;
            (0, __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$camera$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["mat4Ortho"])(this.projection, 0, Math.max(1, this.widthV), Math.max(1, this.heightV), 0, -100, 100);
            this.projectionDirty = false;
        }
        this.batch.setProjection(this.projection);
        this.batch.begin();
        this.root.draw(this.batch);
        this.drawTooltip(this.batch);
        this.batch.end();
    }
    projection = new Float32Array(16);
    projW = -1;
    projH = -1;
    projectionDirty = true;
    act(delta) {
        this.root.x = this.marginLeft;
        this.root.y = this.marginTop;
        this.root.setSize(this.getWidth() - this.marginLeft - this.marginRight, this.getHeight() - this.marginTop - this.marginBottom);
        // update over-actors for active pointers (enter/exit without new events)
        for(let pointer = 0; pointer < this.pointerOverActors.length; pointer++){
            const overLast = this.pointerOverActors[pointer];
            if (!this.pointerTouched[pointer]) {
                if (overLast != null) {
                    this.pointerOverActors[pointer] = null;
                    this.screenToStageCoordinates(this.tempCoords.set(this.pointerScreenX[pointer], this.pointerScreenY[pointer]));
                    const event = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputEvent"]();
                    event.type = 'exit';
                    event.stageX = this.tempCoords.x;
                    event.stageY = this.tempCoords.y;
                    event.relatedActor = overLast;
                    event.pointer = pointer;
                    overLast.fire(event);
                }
                continue;
            }
            this.pointerOverActors[pointer] = this.fireEnterAndExit(overLast, this.pointerScreenX[pointer], this.pointerScreenY[pointer], pointer);
        }
        // mouse hover (pointer -1)
        this.mouseOverElement = this.fireEnterAndExit(this.mouseOverElement, this.mouseScreenX, this.mouseScreenY, -1);
        if (this.scrollFocusEl != null && (!this.scrollFocusEl.visible || this.scrollFocusEl.getScene() == null)) this.scrollFocusEl = null;
        if (this.keyboardFocusEl != null && (!this.keyboardFocusEl.visible || this.keyboardFocusEl.getScene() == null)) this.keyboardFocusEl = null;
        if (this.scrollFocusEl != null) {
            let curr = this.scrollFocusEl;
            while(curr != null && curr.parent != null){
                if (!curr.visible) {
                    this.scrollFocusEl = null;
                    break;
                }
                curr = curr.parent;
            }
        }
        this.root.act(delta);
        // tooltip timing
        const over = this.mouseOverElement;
        if (over != null && over.tooltipText != null && over.tooltipText.length > 0) {
            this.tooltipTimer += delta;
        } else {
            this.tooltipTimer = 0;
        }
    }
    find(name) {
        return this.root.find(name);
    }
    findVisible(name) {
        return this.root.findVisible(name);
    }
    findBy(pred) {
        return this.root.findBy(pred);
    }
    /** Adds and returns a table that fills the whole scene. */ table(cons) {
        const table = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$table$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Table"]();
        table.setFillParent(true);
        this.add(table);
        cons?.(table);
        return table;
    }
    fireEnterAndExit(overLast, screenX, screenY, pointer) {
        this.screenToStageCoordinates(this.tempCoords.set(screenX, screenY));
        const over = this.hit(this.tempCoords.x, this.tempCoords.y, true);
        if (over === overLast) return overLast;
        if (overLast != null) {
            const event = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputEvent"]();
            event.stageX = this.tempCoords.x;
            event.stageY = this.tempCoords.y;
            event.pointer = pointer;
            event.type = 'exit';
            event.relatedActor = over;
            overLast.fire(event);
        }
        if (over != null) {
            const event = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputEvent"]();
            event.stageX = this.tempCoords.x;
            event.stageY = this.tempCoords.y;
            event.pointer = pointer;
            event.type = 'enter';
            event.relatedActor = overLast;
            over.fire(event);
        }
        return over;
    }
    // -- input routing -----------------------------------------------------------
    /** Mouse press in canvas coords. button: 0 left, 1 middle, 2 right. */ pointerDown(screenX, screenY, button = 0, pointer = 0) {
        return this.touchDown(screenX, screenY, pointer, mouseButtonToCode(button));
    }
    pointerUp(screenX, screenY, button = 0, pointer = 0) {
        return this.touchUp(screenX, screenY, pointer, mouseButtonToCode(button));
    }
    pointerMove(screenX, screenY) {
        return this.mouseMoved(screenX, screenY);
    }
    pointerDrag(screenX, screenY, pointer = 0) {
        return this.touchDragged(screenX, screenY, pointer);
    }
    wheel(amountY, amountX = 0) {
        return this.scrolled(amountX, amountY);
    }
    touchDown(screenX, screenY, pointer, button) {
        this.pointerTouched[pointer] = true;
        this.pointerScreenX[pointer] = screenX;
        this.pointerScreenY[pointer] = screenY;
        this.mouseScreenX = screenX;
        this.mouseScreenY = screenY;
        this.screenToStageCoordinates(this.tempCoords.set(screenX, screenY));
        const event = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputEvent"]();
        event.type = 'touchDown';
        event.stageX = this.tempCoords.x;
        event.stageY = this.tempCoords.y;
        event.pointer = pointer;
        event.keyCode = button;
        event.button = button;
        const target = this.hit(this.tempCoords.x, this.tempCoords.y, true);
        if (target == null) {
            if (this.root.touchable === 'enabled') this.root.fire(event);
        } else {
            target.fire(event);
        }
        return event.handled;
    }
    touchDragged(screenX, screenY, pointer) {
        this.pointerScreenX[pointer] = screenX;
        this.pointerScreenY[pointer] = screenY;
        this.mouseScreenX = screenX;
        this.mouseScreenY = screenY;
        if (this.touchFocuses.length === 0) return false;
        this.screenToStageCoordinates(this.tempCoords.set(screenX, screenY));
        const event = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputEvent"]();
        event.type = 'touchDragged';
        event.stageX = this.tempCoords.x;
        event.stageY = this.tempCoords.y;
        event.pointer = pointer;
        for (const focus of this.touchFocuses.slice()){
            if (focus.pointer !== pointer) continue;
            if (!this.touchFocuses.includes(focus)) continue; // focus already gone
            event.targetActor = focus.target;
            event.listenerActor = focus.listenerActor;
            if (focus.listener.handle(event)) event.handle();
        }
        return event.handled;
    }
    touchUp(screenX, screenY, pointer, button) {
        this.pointerTouched[pointer] = false;
        this.pointerScreenX[pointer] = screenX;
        this.pointerScreenY[pointer] = screenY;
        if (this.touchFocuses.length === 0) return false;
        this.screenToStageCoordinates(this.tempCoords.set(screenX, screenY));
        const event = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputEvent"]();
        event.type = 'touchUp';
        event.stageX = this.tempCoords.x;
        event.stageY = this.tempCoords.y;
        event.pointer = pointer;
        event.keyCode = button;
        event.button = button;
        for (const focus of this.touchFocuses.slice()){
            if (focus.pointer !== pointer || focus.button !== button) continue;
            const idx = this.touchFocuses.indexOf(focus);
            if (idx === -1) continue; // focus already gone
            this.touchFocuses.splice(idx, 1);
            event.targetActor = focus.target;
            event.listenerActor = focus.listenerActor;
            if (focus.listener.handle(event)) event.handle();
        }
        return event.handled;
    }
    mouseMoved(screenX, screenY) {
        this.mouseScreenX = screenX;
        this.mouseScreenY = screenY;
        this.screenToStageCoordinates(this.tempCoords.set(screenX, screenY));
        const event = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputEvent"]();
        event.type = 'mouseMoved';
        event.stageX = this.tempCoords.x;
        event.stageY = this.tempCoords.y;
        let target = this.hit(this.tempCoords.x, this.tempCoords.y, true);
        if (target == null) target = this.root;
        target.fire(event);
        return event.handled;
    }
    scrolled(amountX, amountY) {
        const target = this.scrollFocusEl == null ? this.root : this.scrollFocusEl;
        this.screenToStageCoordinates(this.tempCoords.set(this.mouseScreenX, this.mouseScreenY));
        const event = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputEvent"]();
        event.type = 'scrolled';
        event.scrollAmountX = amountX;
        event.scrollAmountY = amountY;
        event.stageX = this.tempCoords.x;
        event.stageY = this.tempCoords.y;
        target.fire(event);
        return event.handled;
    }
    keyDown(keyCode) {
        const target = this.keyboardFocusEl == null ? this.root : this.keyboardFocusEl;
        const event = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputEvent"]();
        event.type = 'keyDown';
        event.keyCode = keyCode;
        target.fire(event);
        return event.handled;
    }
    keyUp(keyCode) {
        const target = this.keyboardFocusEl == null ? this.root : this.keyboardFocusEl;
        const event = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputEvent"]();
        event.type = 'keyUp';
        event.keyCode = keyCode;
        target.fire(event);
        return event.handled;
    }
    keyTyped(character) {
        const target = this.keyboardFocusEl == null ? this.root : this.keyboardFocusEl;
        const event = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputEvent"]();
        event.type = 'keyTyped';
        event.character = character;
        target.fire(event);
        return event.handled;
    }
    /** Releases every focus (e.g. canvas blur). */ blur() {
        this.unfocusAll();
    }
    // -- touch focus (drag capture) -----------------------------------------------
    addTouchFocus(listener, listenerActor, target, pointer, button) {
        this.touchFocuses.push({
            listener,
            listenerActor,
            target,
            pointer,
            button
        });
    }
    removeTouchFocus(listener, listenerActor, target, pointer, button) {
        for(let i = this.touchFocuses.length - 1; i >= 0; i--){
            const focus = this.touchFocuses[i];
            if (focus.listener === listener && focus.listenerActor === listenerActor && focus.target === target && focus.pointer === pointer && focus.button === button) {
                this.touchFocuses.splice(i, 1);
            }
        }
    }
    cancelTouchFocus(actor) {
        if (actor === undefined) {
            this.cancelTouchFocusExcept(null, null);
            return;
        }
        const event = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputEvent"]();
        event.type = 'touchUp';
        event.stageX = Number.MIN_SAFE_INTEGER;
        event.stageY = Number.MIN_SAFE_INTEGER;
        event.touchFocusCancel = true;
        for (const focus of this.touchFocuses.slice()){
            if (focus.listenerActor !== actor) continue;
            const idx = this.touchFocuses.indexOf(focus);
            if (idx === -1) continue;
            this.touchFocuses.splice(idx, 1);
            event.targetActor = focus.target;
            event.listenerActor = focus.listenerActor;
            event.pointer = focus.pointer;
            event.keyCode = focus.button;
            focus.listener.handle(event);
        }
    }
    cancelTouchFocusExcept(exceptListener, exceptActor) {
        const event = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputEvent"]();
        event.type = 'touchUp';
        event.stageX = Number.MIN_SAFE_INTEGER;
        event.stageY = Number.MIN_SAFE_INTEGER;
        event.touchFocusCancel = true;
        for (const focus of this.touchFocuses.slice()){
            if (focus.listener === exceptListener && focus.listenerActor === exceptActor) continue;
            const idx = this.touchFocuses.indexOf(focus);
            if (idx === -1) continue;
            this.touchFocuses.splice(idx, 1);
            event.targetActor = focus.target;
            event.listenerActor = focus.listenerActor;
            event.pointer = focus.pointer;
            event.keyCode = focus.button;
            focus.listener.handle(event);
        }
    }
    // -- hierarchy -----------------------------------------------------------------
    add(actor) {
        this.root.addChild(actor);
    }
    getElements() {
        return this.root;
    }
    addListener(listener) {
        return this.root.addListener(listener);
    }
    removeListener(listener) {
        return this.root.removeListener(listener);
    }
    addCaptureListener(listener) {
        return this.root.addCaptureListener(listener);
    }
    removeCaptureListener(listener) {
        return this.root.removeCaptureListener(listener);
    }
    clear() {
        this.unfocusAll();
        this.root.clear();
    }
    unfocusAll() {
        this.setScrollFocus(null);
        this.setKeyboardFocus(null);
        this.cancelTouchFocus();
    }
    unfocus(actor) {
        this.cancelTouchFocus(actor);
        if (this.scrollFocusEl != null && this.scrollFocusEl.isDescendantOf(actor)) this.setScrollFocus(null);
        if (this.keyboardFocusEl != null && this.keyboardFocusEl.isDescendantOf(actor)) this.setKeyboardFocus(null);
    }
    // -- focus ----------------------------------------------------------------------
    setKeyboardFocus(actor) {
        if (this.keyboardFocusEl === actor) return true;
        const event = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["FocusEvent"]();
        event.type = 'focus';
        event.focusType = 'keyboard';
        const oldKeyboardFocus = this.keyboardFocusEl;
        if (oldKeyboardFocus != null) {
            event.focused = false;
            event.relatedActor = actor;
            event.targetActor = oldKeyboardFocus;
            oldKeyboardFocus.fire(event);
        }
        let success = !event.cancelled;
        if (success) {
            this.keyboardFocusEl = actor;
            if (actor != null) {
                event.focused = true;
                event.relatedActor = oldKeyboardFocus;
                event.targetActor = actor;
                actor.fire(event);
                success = !event.cancelled;
                if (!success) this.setKeyboardFocus(oldKeyboardFocus);
            }
        }
        return success;
    }
    getKeyboardFocus() {
        return this.keyboardFocusEl;
    }
    setScrollFocus(actor) {
        if (this.scrollFocusEl === actor) return true;
        const event = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["FocusEvent"]();
        event.type = 'focus';
        event.focusType = 'scroll';
        const oldScrollFocus = this.scrollFocusEl;
        if (oldScrollFocus != null) {
            event.focused = false;
            event.relatedActor = actor;
            event.targetActor = oldScrollFocus;
            oldScrollFocus.fire(event);
        }
        let success = !event.cancelled;
        if (success) {
            this.scrollFocusEl = actor;
            if (actor != null) {
                event.focused = true;
                event.relatedActor = oldScrollFocus;
                event.targetActor = actor;
                actor.fire(event);
                success = !event.cancelled;
                if (!success) this.setScrollFocus(oldScrollFocus);
            }
        }
        return success;
    }
    getScrollFocus() {
        return this.scrollFocusEl;
    }
    // -- coordinates ---------------------------------------------------------------
    getWidth() {
        return this.widthV;
    }
    getHeight() {
        return this.heightV;
    }
    resize(width, height) {
        this.widthV = width;
        this.heightV = height;
        this.root.setSize(width, height);
        this.projectionDirty = true;
    }
    hit(stageX, stageY, touchable) {
        this.root.parentToLocalCoordinates(this.tempCoords.set(stageX, stageY));
        return this.root.hit(this.tempCoords.x, this.tempCoords.y, touchable);
    }
    /** fullscreen y-down canvas: stage == screen */ screenToStageCoordinates(screenCoords) {
        return screenCoords;
    }
    stageToScreenCoordinates(stageCoords) {
        return stageCoords;
    }
    getActionsRequestRendering() {
        return this.actionsRequestRendering;
    }
    setActionsRequestRendering(v) {
        this.actionsRequestRendering = v;
    }
    // -- tooltips --------------------------------------------------------------------
    ensureTooltip(text) {
        if (this.tooltipTable != null && this.tooltipText === text) return this.tooltipTable;
        const table = new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$table$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Table"]();
        table.background(new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$drawable$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["ColorDrawable"](0x000000c8));
        table.add(new __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$widgets$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Label"](text)).pad(5);
        table.pack();
        this.tooltipTable = table;
        this.tooltipText = text;
        return table;
    }
    drawTooltip(batch) {
        const over = this.mouseOverElement;
        if (over == null || over.tooltipText == null || over.tooltipText.length === 0) return;
        if (this.tooltipTimer < 0.6) return;
        const tip = this.ensureTooltip(over.tooltipText);
        let x = this.mouseScreenX + 14;
        let y = this.mouseScreenY + 18;
        if (x + tip.getWidth() > this.getWidth()) x = this.mouseScreenX - tip.getWidth() - 8;
        if (y + tip.getHeight() > this.getHeight()) y = this.mouseScreenY - tip.getHeight() - 8;
        tip.setPosition(Math.max(0, x), Math.max(0, y));
        tip.draw(batch);
    }
}
function mouseButtonToCode(button) {
    switch(button){
        case 1:
            return __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].mouseMiddle;
        case 2:
            return __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].mouseRight;
        default:
            return __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$input$2f$input$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["KeyCode"].mouseLeft;
    }
}
// unused import guards (kept for API completeness)
void __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$graphics$2f$font$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Align"];
void __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["SceneEvent"];
void __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$arc$2f$scene$2f$element$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["InputListener"];
void __TURBOPACK__imported__module__$5b$project$5d2f$src$2f$game$2f$core$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Core"];
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
]);

//# sourceMappingURL=src_game_arc_83b1cb93._.js.map