# W18-B2 PROGRESS — Input Stack + Net/UI-Framework Audit (review-only)

Task: carpet-bomb audit of INPUT STACK + NETWORK/UI-FRAMEWORK layers for latent
defects; quality-check recently-ported code (W17 packet-io/network-io).
User-reported symptoms to root-cause: random wheel-zoom failure (item 8),
mobile gesture direction bugs (item 36), MP connect errors (item 18).

## Plan
- [ ] 1. arc/input/input.ts vs arc Input.java + InputMultiplexer.java (event order,
      pointer index tracking, scroll consumed, key repeat, modifiers, focus/blur,
      gesture→raw fall-through rawProcessor, pointercancel/lostpointercapture)
- [ ] 2. inputhandler.ts desktop regions vs Java InputHandler.java
- [ ] 3. net/packet-io.ts + network-io.ts vs Java Packet.java + arc net serialization
      (varint, UTF8, float, packet ID registry order)
- [ ] 4. arc/scene/*.ts vs Scene.java + Element.java + Group.java (act/draw, hitTest,
      layout cycle, focus traversal, touchable/disabled, z-order, tooltip, dialog
      stack, scroll momentum)
- [ ] 5. mindustry/core/events.ts vs Events.java (leaks, fire order)
- [ ] 6. Live-verify top risks with agent-browser (screenshots W18-B2-*.png)
- [ ] 7. Fix ONLY unowned files; CROSS-TASK REQUESTS for the rest
- [ ] 8. Final report → agent-ctx/W18-B2.md

## Ownership constraints (from brief)
Owned by others (report only): input/mobileinput.ts+gesturedetector.ts (A1),
distribution/autotiler (A2), scene.ts mobile branches (A3), widgets.ts TextField (A8),
inputhandler.ts zoom/scroll + arc/input/input.ts wheel dispatch (A12), net/packet-io.ts +
network-io.ts (A5), inputhandler.ts command regions (A6) + canBreak (A9).
Unowned (I may fix): mindustry/core/events.ts, arc/scene/element.ts / group.ts
(non-widget parts), arc/input/* unowned parts? (input.ts wheel dispatch = A12 — report only).

## Findings log (append as discovered)

### INPUT (arc/input/input.ts vs arc Input.java/InputEventQueue/KeyboardDevice + InputMultiplexer.java)
- F1 [MED, input.ts:775-805 → CROSS-TASK A12] acquirePointerIndex NEVER reuses freed
  touch indices (pointerIndex only grows). Java arc reuses the lowest free index
  (Input.java L81-87 doc: "If another finger is placed on the touch screen the
  first free index will be used"). After >20 sequential touch gestures the index
  exceeds Scene's 20-slot pointerTouched/pointerOverActors arrays (auto-grow in
  JS, but act()'s enter/exit loop is bounded by pointerOverActors.length=20 →
  enter/exit never fire for high pointers; mild memory growth; any code keyed on
  small pointer indices (GestureDetector is fed its own indices, so unaffected).
  Fix = lowest-free-index allocation like gesturedetector.ts acquireIndex L607.
- F2 [LOW, input.ts:511-522] No coalescing of queued touchDragged/mouseMoved
  (Java InputEventQueue.java L183-211 SKIPs earlier queued events of same
  pointer). Web pointermove fires ≤1/frame normally; high-poll devices could
  deliver >1/frame → extra Scene touchFocus dispatches. Cosmetic.
- F3 [LOW, input.ts:568-589] Wheel normalization ±1 per 50px (arc = raw notch
  ±1 + float /256 quantization, KeyboardDevice axes.put(scroll,-amountY)).
  TS inputhandler attachWheel reads e.deltaY DIRECTLY (inputhandler.ts:4379) so
  zoom behavior is notch-equivalent; MinimapFragment-style consumers of
  scene.wheel see the WebInput-normalized values. No user-visible bug found.
- F4 [OK] pointer-up button tracking (W10-R1/W14-R4 fixes) verified correct vs
  KeyboardDevice.touchUp pointer==0 gating; evictedMousePids handling sound.
- F5 [OK] keyDown ordering (state-then-processor) matches multiplexer order
  [keyboard, scene] (Input.java L27, UI.java addProcessor(Core.scene)).
- F6 [LOW] e.repeat filtered (Java SDL backend also drops repeats — consistent).
- F7 [OK] blur→resetState clears everything incl. queue (web-only robustness).

### GESTURE DETECTOR (gesturedetector.ts vs GestureDetector.java) — A1 owns
- F8 [HIGH, gesturedetector.ts:548-552 → CROSS-TASK A1] The "scene consumed"
  gate uses scene.hasMouseAt(x,y) (hit!=null) instead of Java's multiplexer
  semantics (Scene.touchDown returns event.handled — i.e. some listener
  returned true). Arc default: Element.touchable=enabled and Labels/Images have
  NO listeners → Java: event unhandled → falls through to GestureDetector;
  TS: pointer dropped entirely (uiPointers). Effect: on MOBILE, taps/presses
  that start on any touchable-but-passive element (Label, Image, plain
  Element) over the game field are swallowed — no tap/pan/long-press →
  contributes to "mobile gesture bugs" (items 34/35/36 family). Desktop mouse
  unaffected (desktop inputhandler doesn't use the detector).
  Suggested fix: drive the detector from the WebInput queue AFTER the Scene leg
  (multiplexer port) instead of separate DOM listeners + hasMouseAt gate.
- F9 [MED, gesturedetector.ts:271 vs GestureDetector.java L99] detector
  touchDown checks own isTouched(1); Java checks Core.input.isTouched(1)
  (GLOBAL — includes UI-consumed pointers). A pinch where finger1 starts on a
  UI element never enters pinch mode in the port. Minor (superset of F8).
- F10 [LOW] GestureDetector.tapCount timing uses dispatch-time now() vs Java
  Time.nanos()/event time — equivalent (both real-time at drain).
- F11 [OK] VelocityTracker, long-press task, pinch-end→pan restart, rawProcessor
  fall-through (detector.touchUp false → rawProcessor.touchUp) match Java
  multiplexer [Scene, detector, InputHandler] order. W16-A1 R9-1 verified.

### SCENE (scene.ts vs Scene.java)
- F12 [LOW] scene.ts:269-270 touchDown also updates mouseScreenX/Y; Java only
  updates them in touchDragged/mouseMoved. scroll-to-cursor uses the last
  touchDown pos before any mouseMoved — harmless in practice.
- F13 [OK] act() enter/exit + mobile branch (isDesktop||isWeb → fireEnterAndExit,
  else raw hit) matches Scene.java L185-189 via __mindustryMobile__ boot global.
- F14 [OK] focus set/clear, cancelTouchFocus(Except), touchFocus dispatch,
  scrollFocus/keyboardFocus invalidation in act() all 1:1.
- F15 [LOW] getElements() returns the root Group instead of root.children —
  internal callers use .getChildren(); API-only deviation.

### DIALOG (dialog.ts vs Dialog.java) — unowned (I may fix; nothing found critical)
- F16 [LOW] hide() doesn't removeListener(focusListener) during the fade-out
  (Java Dialog.java L531) — modal focus-guard stays off during fade; opposite
  of Java (guard REMOVED at hide). Effect: focus changes allowed during the
  0.1s fade that Java would cancel. Negligible.
- F17 [OK] show/hide previousKeyboard/ScrollFocus save+restore, draw()
  keyboardFocus re-grab, hit() modal fallback, updateScrollFocus posted — 1:1.

### SCROLL WEDGE (item 8 root-cause analysis) — A12/A4/A8 own the files
- F18 [VERIFIED-OK] hud.ts L1862-1878 blockPane hasScroll release (the Java
  PlacementFragment.java L679-686 update callback) — W17 fix present.
- F19 [MED → CROSS-TASK A8] widgets.ts ScrollPane L2577-2579 requests scroll
  focus on mouse enter (pointer===-1) and NEVER releases (Java ScrollPane.java
  L81-83 enter→requestScroll, L155-158 mouseMoved→requestScroll, also no
  release — Java relies on per-UI release callbacks). TS enter gate is
  mouse-only (Java enter is unconditional incl. touch pointers; TS touch
  drags don't steal focus — acceptable). ANY other always-visible ScrollPane
  without a release callback = permanent hasScroll() → wheel zoom dead.
  Audited TS panes: blockPane (released), blockconfig.ts:299 (released),
  dialogs-campaign PlanetDialog (released), dialogs (closed→restored via
  Dialog.hide), chat/log (touchable disabled). No stuck pane found in code;
  live re-verification still to do (see F-VERIFY).
- F20 [INFO] inputhandler.ts:4458 wheel listener { passive: true } + direct
  e.deltaY — works per-event (finer than Java axisTap which is per-frame);
  gates match DesktopInput.java L478-481 (hasScroll/diagonal/chat/rotate/
  placing). state.isGame+hasDialog gate matches Java L469.

### NET (packet-io.ts + network-io.ts + net-client.ts vs Java) — A5 owns fixes
- F21 [OK] TCP framing u16 len prefix, framework tag 0xfe/-2, fw ids 0-4 with
  i32 cid, u16 uncompressed len + u8 compression flag, LZ4≥36 + StreamChunk
  exempt — byte-exact vs ArcNetProvider.PacketSerializer L488-631.
- F22 [OK] LZ4 block decompress (token/literals/offset/match, overlapping
  matches byte-by-byte) correct per LZ4 block format; literals-only compressor
  is valid LZ4 (server decompressor is length-driven).
- F23 [OK] ConnectPacket build (net-client.ts L536-582) byte-exact vs
  Packets.java L148-168 incl. 8B uuid + 8B BE CRC32 long, writeUTF modified-
  UTF-8 per UTF-16 unit (net-client.ts writeUTFBytes handles surrogates/NUL).
- F24 [RISK → A5] Packet ID registry (28 ClientSnapshot, 33 ConnectConfirm,
  60/61 Kick, 117 SetPosition, 133 StateSnapshot) extracted from release jar
  (W16-A5 F4) — NOT verifiable against this source tree (gen/Call.java is
  generated at build). Wrong ID = server kick/ignore → re-verify against a
  live v159.7 server before shipping item 18.
- F25 [LOW] network-io.ts readNetPlayer field order is ALPHABETICAL (admin,
  boosting, color, lastCommand, mouseX, mouseY, name, selectedBlock,
  selectedRotation, shooting, team, typing, unit, x, y) — claimed from
  annotations revisions/PlayerComp/2.json; needs live round-trip to confirm
  (A5). loadWorldFromBytes skips player.reset() (Java L91) — stale player
  fields survive rejoin.
- F26 [LOW] readTypeIOString decodes standard UTF-8 (2-3 byte); Java readUTF
  is modified UTF-8 — CESU-8 surrogate pairs for emoji still reassemble
  correctly in JS strings; NUL (0xC0 0x80) misdecodes but never appears in
  player names (writeUTFBytes encodes it symmetrically).

### ELEMENT/GROUP (element.ts vs Element.java/Group.java) — UNOWNED (I may fix)
- F27 [MED → FIX MINE] element.ts:493-505 dragged(): missing the Java mobile
  gate `if(Core.app.isMobile() && pointer != 0) return;` (Element.java
  L212-227). On mobile, a second finger dragging over a slider/drag-widget
  moves it (Java ignores non-primary pointers). FIX in element.ts.
- F28 [LOW] hit()/drawChildren() culling overlap compare uses <=/>= vs Java
  Rect.overlaps strict </> — 1px boundary difference. Ignorable.
- F29 [OK] fire/notify (DelayedRemovalSeq snapshot semantics), addTouchFocus on
  handled touchDown, z-index, setScene recursion, keepInStage (y-down flip),
  coordinate transforms (rotation/scale/origin math identical) — verified.
- F30 [OK] Table default touchable=childrenOnly (table.ts:708 = Table.java:59),
  Table.hit clip bounds gate present (table.ts:783).
- F27 RESOLVED: element.ts dragged() mobile gate landed (working tree, see
  `git diff src/game/arc/scene/element.ts`): both touchDown and touchDragged
  return early when `__mindustryMobile__ && pointer !== 0` — byte-exact vs
  Element.java L212-227 (verified side-by-side this session). isMobileApp()
  reads the boot global set in core/vars.ts L474 (Vars.mobile from
  ?device=mobile | keyboard pref | auto-detect, vars.ts L335) — chain OK.

### RESUME POINT 1 (session 3 start)
- Prior sessions: 158-line progress + 16 artifacts (10 png + 6 vlm json).
  Plan items 1-5 findings done (F1-F30); F27 fixed by prior session in
  element.ts (uncommitted working tree). Remaining: W18-diff audit of
  others' changes (done this session, see F34-F36), events.ts audit (F31),
  desktop-input box-select math (F32), ScrollPane flick audit (F33),
  live-verify + final report.

### W18 DIFF AUDIT (changes landed by others, this session)
- F34 [OK] inputhandler.ts A6 control groups (git diff +215): 1:1 vs
  DesktopInput.java L360-420 incl. Rect.overlaps(x,y,w,h) inline expansion
  (r.x < b.x+hs/2 && r.x+r.width > b.x-hs/2 …), 400ms double-tap centroid
  center, distinctcontrolgroups dedup, invalid-unit cleanup, reset() fill(null)
  (InputHandler.java L921/924). selectAllUnitTransport (Binding.java L43,
  KeyCode.unset default) intentionally skipped — unbound by default, OK.
  tapCommandUnit (inputhandler.ts:3999) verified vs InputHandler.java
  L1127-1156 incl. commandBuildings toggle. commandmodehold HOLD-vs-tap
  semantics (DesktopInput.java L303-307) + desktop exit keeps selection
  (L308-310) — match. BuildPlan.isDone (L150-161) matches.
- F35 [OK] mobileinput.ts (A1/A6): exit-clear now update()-driven (Java
  L802-805), commandBuildings cleared on exit, tap→(commandMode &&
  selectedUnits>0)||commandBuildings>0 gate matches L704-706 semantics,
  tapCommandUnit delegated to shared InputHandlerImpl method. No deviation.
- F36 [OK] net-client.ts (A5): bridgeWsUrlCandidates gateway-first +
  direct :3001 fallback (transport-failure advances candidates only when
  !opened && !gameConnected); testProxyConnection and joinNet share the
  candidate chain; WS_OPEN_TIMEOUT stays armed across attempts. Dev-only
  NET_RX_DEBUG logs (NODE_ENV literal — Next.js inlines correctly). No
  functional regression found; the candidate-advance on silent hang relies
  on onerror/onclose firing (browsers do); noted as design, not a bug.
- F37 [OK] widgets.ts (A1/A8): hiddenInput autocapitalize='off' + inputmode
  numeric/decimal/text mirror of TextFieldFilter — matches Java default OSK
  (always text) with numeric only where filter already restricts — safe.

### EVENTS (events.ts vs arc/Events.java) — was missing from coverage
- F31 [LOW, KEEP] events.ts:556 fire() iterates a SNAPSHOT COPY; Java
  (Events.java L29-41) iterates the LIVE items array with len captured at
  entry — a listener that removes a LATER listener mid-fire causes Java to
  SKIP it (and can NPE via Seq null tail if removing an EARLIER one); the
  TS copy calls it. Deliberate robustness deviation, documented here; no
  in-tree listener removes same-event listeners mid-fire (rg sweep: only
  cross-event add/remove in ui/dialogs). on/remove/run keys (constructor
  vs Trigger name string) and fireTrigger key derivation consistent;
  listener registration growth = same leak surface as Java (clear() only).
  UNOWNED file — keeping as-is (1:1 would replicate a latent NPE).

### DESKTOP INPUT MATH (box select / tap-vs-hold / build line)
- F38 [OK] tap-vs-hold: 20px/500ms tap square + double-tap type select +
  tappedOne gate (inputhandler.ts:1537-1568) matches DesktopInput.java
  L901-917 + GestureDetector.java L173-198 params (InputHandler.java
  L2242); selectUnitsRect (3960) matches InputHandler.java L1092-1112
  (clear-then-fill, buildings only when no units).
- F32 [MED → CROSS-TASK A6] selectedCommandUnits/selectedCommandBuildings/
  selectedCommandUnit (inputhandler.ts:3913/3944/3927) select by unit
  CENTER inside the rect; Java uses QuadTree.intersect on entity HITBOXES
  (QuadTree.insert→hitbox(obj), intersect(rect)=hitbox overlap — arc
  math/geom/QuadTree.java L77/L328) — a big unit whose center lies outside
  the box but whose body overlaps is selected in Java, missed in the port.
  Box-select near large units (tanks, bosses) under-selects. Fix: grow the
  test rect by u.hitSize/2 per unit (or two-sided overlap test).
  Rect growth math otherwise EXACT (x-2 … x+w+6 = rad4 rect (x-2,y-2,w+8,h+8)
  → maxX x+w+6 ✓ matches Java L2196-2215 rad=4).

### SCROLL PANE (arc/scene/widgets.ts vs ScrollPane.java) — momentum etc.
- F33 [MED → CROSS-TASK A8] ScrollPane flick listener (widgets.ts:2536-2580)
  is a plain InputListener drag tracker; Java ScrollPane.java L162-195 uses
  ElementGestureListener with pan → cancelTouchFocus() when deltaX/Y != 0
  (and fling → cancelTouchFocus). Missing in TS: a drag-scroll that starts
  ON a child button keeps the button's touchFocus → release over the SAME
  button (content moved with the finger) fires its clicked() — drag-scrolled
  build menu can select/place the block you started the drag on. Also the
  touchDown misses Java's `pointer == 0 && button != mouseLeft → return
  false` gate (ScrollPane.java L86) — right/middle drag inside a pane
  starts a scroll drag in TS. Fling/velocity math itself OK: act() fling
  (widgets.ts:2633-2644) matches ScrollPane.java L290-306 (alpha=flingTimer/
  flingTime, amount -= v*alpha*delta, overscrollDistance stop conditions);
  velocity sampled per-drag-event (Date.now dt) vs Java VelocityTracker
  window — equivalent behavior.
- F19 CONFIRMED again from source: ScrollPane.java L80-83 enter→requestScroll
  UNCONDITIONAL (any pointer); TS gates pointer===-1 (mouse only). Mobile
  scroll-focus steal suppressed in TS — acceptable (no wheel on mobile).

### RESUME POINT 2 (session 4 start — final session)
- F27 fix confirmed COMMITTED in bce5da4 (element.ts:506/511 mobile gate present).
- New JVMs cannot start in sandbox (pthread EAGAIN) → F24 packet IDs must be
  verified by LIVE join to mserver (running, PID 14544, recent connects OK)
  instead of javap disassembly.
- Proxy :3001 healthz EMPTY at session start — restarting per brief.
- TODO this session: re-audit CURRENT uncommitted input-stack diffs (inputhandler
  +99, mobileinput +46, commandmode +16 — other agents edited after F34-F38),
  packet-io byte-level checks (bun script), live: wheel/hasScroll sweep,
  ScrollPane F33 drag-click, MP join, mobile F8 probe test. Then report.

### W18 DIFF AUDIT round 2 (session 4 — current uncommitted working tree)
- F39 [MED → CROSS-TASK A6] ai/index.ts unitAiFactories installs dedicated AI
  for ALL teams for the six `aiController`-only overrides (crawler L653, oct
  L1534, quell L4031, disrupt L4136, renale L4306, latum L4325 — all
  playerControllable=true, default UnitType.java L185). Java UnitType.java
  L281: player-team units of those types spawn with **CommandAI** →
  COMMANDABLE; AI-team units get the aiController. Port: player-team
  crawler/oct/quell/disrupt/renale/latum get SuicideAI/DefenderAI/etc. →
  A6's new isUnitCommandable correctly reports the PORT state but the port
  state deviates from Java: (a) command mode cannot select player-team
  octs/quells/etc. (box-select + G select-all + setUnitCommand all gate on
  isUnitCommandable), (b) player-team crawlers will actively suicide-bomb
  and octs will DefenderAI-follow instead of idling like Java's CommandAI.
  Fix (A6): team-split those factories like alpha/beta/gamma
  (`oct: u => u.team.isAI() ? new DefenderAI() : new CommandAI()`).
  Files: src/game/mindustry/ai/index.ts L61-85 + inputhandler/mobileinput/
  commandmode gates (the gates themselves are correct once factories match).
- F40 [OK] inputhandler.ts mobile selectPlans draw (A1 item 34): mobile branch
  matches MobileInput.drawOverSelect L411-454 + drawPlan override L463-474
  (double lerp 0.2/0.1-0.6 + second lerp to 1; breaking→Pal.remove
  drawSelected; non-breaking→drawPlan + Pal.accent brackets; tile()==null
  skip). Deviations: (a) TS skips the breaking-plan animScale lerp — unused
  for breaking draws, no visual delta; (b) extra `!mtile.block.isAir()` guard
  before the breaking drawSelected — Java would draw a 1x1 remove bracket on
  air (edge case after the tile is destroyed mid-selection), negligible.
  lastPlaced arrow/drawPlace/drawOverlapCheck/crosshair not in this branch —
  pre-existing regions (W17 rotation arrow) — unchanged by the diff.
- F41 [OK] mobileinput.ts animScale migration (A1 item 34): removals loop now
  lerps plan.animScale 1→0 (MobileInput.java L900-907 exact), removalAlpha
  map deleted; cancel-tapped-mid-pop-in now shrinks from current scale (Java
  semantics). cancelPressed lastPlaced=null extra removed — Java buildUI
  L284-291 indeed never clears lastPlaced (verified). isUnitCommandable swap
  in validate loop matches MobileInput.java L800.
- F42 [OK] commandmode.ts setUnitCommand/setUnitStance isUnitCommandable swap
  matches InputHandler.java L422/L456 (controller instanceof CommandAI).
- F43 [OK] hud.ts (A4 item 13): construct-site hover icon → current.fullIcon
  = ConstructBuild.getDisplayIcon L188-190 via Block.getDisplayIcon L583-584.
- F44 [OK] styles.ts + drawable.ts (B1): ScaledNinePatchDrawable matches arc
  TextureAtlas.java L225-244 (split region → ScaledNinePatchDrawable(patch,
  drawableScale)) — verified against the arc mirror source directly.

### PACKET ID REGISTRY — F24 RESOLVED (byte-exact, from server jar bytecode)
- Wrote a JVM class-file parser (agent-ctx/tmp-b2/ids.py; javap unavailable —
  sandbox thread limits block new JVMs) and extracted Call.registerPackets()
  registration order from mserver/server-release.jar mindustry/gen/Call.class
  (v159.7 build=159.7 release, verified via version.properties). 159 indy
  sites, stride 9 bytes ([ba idx 0000][b8 invokestatic][57 pop]), IDs = 6+idx.
  Full table: agent-ctx/tmp-b2/packet-ids.txt. VERIFIED EXACT:
  28 ClientSnapshotCallPacket, 33 ConnectConfirmCallPacket, 60 KickCallPacket,
  61 KickCallPacket2, 117 SetPositionCallPacket, 133 StateSnapshotCallPacket
  — all match packet-io.ts L34-42. Framework ids 0-5 re-verified vs Net.java
  L46-56 (StreamBegin/StreamChunk/WorldStream/ConnectPacket/AssetRequirement
  Stream/AssetStream). F24 downgraded from RISK to OK. Evidence also: live
  joins in mserver log (23:49:06 connect, 40-50s sessions) + A5 progress
  "full chain WS→proxy→arcnet→ConnectPacket→world stream→loadWorldFromZlib
  →confirm(33)→onWorldLoaded" — loadWorld byte-parse success proves the
  framing/LZ4/zlib/player/rules/map readers byte-exact against the real
  v159.7 server.
- F45 [OK] network-io.ts readNetPlayer field order cross-checked vs
  NetworkIO.java loadWorld L71-106 chain (player.reset() missing = F25
  confirmed on Java side, L91); the live world-stream load succeeding is the
  round-trip proof F25 asked for (a field-order error would misparse the
  subsequent readContentHeader → mismatch). Remaining F25 item: only the
  player.reset() skip (LOW, A5).

### RESUME POINT 3 (session 5 — final report session) — INFRA INCIDENT + RECOVERY
- 06:00 INFRA: dev server :3000 (PID 31051) wedged D-state since ~05:50, unkillable
  (SIGKILL pending). ROOT CAUSE: /home/z/my-project/upload is an ossfs FUSE mount
  (Alibaba OSS); the ossfs daemon DIED (~05:47, OOM storm from 47 abandoned Chrome
  instances; dmesg oom-kill chrome pids). Every getdents64 on the dead mount blocks
  forever (syscall 217, fd→upload). Next dev (turbopack AND webpack watchers) scan
  project root incl. upload/ → 3 successive dev servers wedged (:3000 PID 31051,
  :3117 mine PID 454, :3118 another agent PID 1146 — all D-state, same fd).
  .next was deleted ~05:47 (.next.bak-w18b3 exists — B3 recovery attempt).
  NO ROOT in sandbox: umount -l denied, fusermount absent. :3000/:3117/:3118 are
  LOST until sandbox restart / root `umount -l /home/z/my-project/upload`.
- 06:20 RECOVERY: killed 47 abandoned agent-browser Chrome procs (freed 1.2G RAM;
  all other agents idle since 04:55, no progress writes since). Built staging copy
  /tmp/w18b2-stage (src+public+db+configs, 1.2G node_modules real copy — turbopack
  rejects symlinked node_modules "points out of the filesystem root"; webpack mode
  OOM-died during first compile). Turbopack dev on :3121 = HEALTHY (HTTP 200,
  compile 14.4s, PID 2740 S-state 1.0G RSS). Live verification runs on
  http://localhost:3121 (same working tree; WS proxy fallback uses
  location.hostname:3001 → port-independent, MP test unaffected).
- Proxy :3001 healthz ok. mserver (PID 14544) alive.
- Remaining: LIVE probes (wheel/hasScroll sweep, ScrollPane F33 drag-click, MP join,
  mobile F8 hit-surface probe) → final report.
