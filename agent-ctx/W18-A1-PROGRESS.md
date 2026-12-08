# W18-A1 PROGRESS — mobile input correctness (items 20, 34, 35, 36 + regressions)

Task: mobile input fixes. Owned: input/mobileinput.ts, input/gesturedetector.ts,
focusHiddenInput/OSK-bridge region of arc/scene/widgets.ts (rest of widgets.ts = A8).

## Task list
- [ ] Read W17 diffs (w17-mid, w17-final) for input/ + mobileui.ts
- [ ] Item 20: OSK hidden-input bridge (verify element, sync focus, inputmode, typing dispatch)
- [ ] Item 34: tap-building-during-preview cancel animation (Java removal fade)
- [ ] Item 35: "abandon changes" button during preview does nothing
- [ ] Item 36: slide moves preview building OPPOSITE to slide direction
- [ ] Regression: long-press placement / box-select ends on finger release
- [ ] Regression: build-rotation arrow points same direction as placed rotation
- [ ] Live verify each with mobile emulation screenshots
- [ ] bun run lint (own files)
- [ ] Final report → agent-ctx/W18-A1.md

## Log
(t0) Brief read. Starting W17 diff review.

(t1 — RE-DISPATCH, new session ~17:15). Predecessor died ~16:30 mid item-34
verification (shots 17..20 = bottom-left crops + before/after-cancel2); progress
log was NOT updated by them, so reconstructed from screenshots + git:

- W17 diff review DONE (w17-mid/-final stat + current file read):
  - Item 36 (slide dir): current mobileinput.ts pan() selecting branch does
    `shiftDeltaY -= deltaY` (R9-36 comment) + camera branch `position.y += deltaY`
    — statically correct for the port's y-DOWN detector deltas (gesturedetector.ts
    localCoords = raw CSS clientY, no flip). User re-report may be stale OR there
    is a live bug — MUST verify by emulation.
  - Item 34 (removal fade): removals + removalAlpha map + Draw.scl bracket in
    drawMobileOverlays (w17-mid R9-34; was alpha fade, now shrink). Predecessor
    was mid-verification (shots 07-16).
  - Item 35: mobileui.ts builds the polished UI; cancel ✗ button → mi.cancelPressed()
    via LIVE mobileInput() (W17-A2 R9-35 fix, closures no longer capture null).
    cancelPressed body matches Java buildUI L284-291 (+lastPlaced=null extra).
  - Item 20: widgets.ts W17-A9 R9-20 — pointerdown capture hook focuses hidden
    input synchronously (user-activation window); TEMP PROBE console.info still
    present (to remove). hiddenInput has NO inputmode mapping (type always
    'text') — mission explicitly requires inputmode attrs. openOsTextInput DOM
    bar exists for promptText/chat.
  - Working-tree mobileinput.ts diff vs HEAD = A6's command-mode edits only
    (commandBuildings etc.) — DO NOT TOUCH/REVERT.

Next: boot mobile emulation, reproduce items 34/35/36 + OSK (20) + regressions,
fix what's broken.

(t2) INFRA NOTE: dev server died ~17:20 (machine memory exhaustion — 4GB box,
~8 agent-browser daemons from concurrent agents; pthread_create/posix_spawn
failing). Restarted `bun run dev` (same script, dev.log) — 200 OK again.
Chrome relaunch for my session kept failing OOM; killed predecessor's stale
daemon 9784 (14:33, 0:11 CPU — matched predecessor window 14:39-16:30) to free
memory. Browser verification pending on memory recovery; static work continues.

(t3) STATIC ROOT-CAUSE REVIEW (with Java side-by-side):
- drawPlan shrink path OK: Draw.rect base overloads multiply w/h by Draw.scl
  (batch.ts L877/881), conveyor plan region explicitly scales
  (distribution.ts L1391-1392) → removal shrink (item 34) should render 1:1
  (Java drawBottom L361-373 + Block.drawPlan L834-837). LIVE VERIFY pending.
- Item 36: current code statically correct (see t1); LIVE VERIFY pending.
- Item 35: mobileui.ts cancel button calls mi.cancelPressed() but has NO
  fallback when mobileInput() is null (unlike the command button's else
  branch) — potential dead-click path; will confirm live.
- Item 20: landed inputmode mapping on the hidden input (widgets.ts
  acquireHiddenInput, W18-A1 comment): digitsOnly→'numeric',
  floatsOnly→'decimal', else 'text' + autocapitalize='off'. Java always uses
  the default OSK (arc TextField L922, no keyboard-type field) — numeric
  mapping applies only where the port's own filter already restricts input.
  TEMP PROBE (console.info userActivation) still in place — verify live,
  then remove (next edit).

(t4 — R3 session ~21:00) Predecessor-artifact forensics (shots 07-23 +
vision JSONs + pixel diffs) — RECONSTRUCTED predecessor findings:
- Shots 12a/13a (with-ghost / one-ghost): tap→place WORKS (drill ghost +
  yellow arrow + ✓ button all render) — selectPlans ghost path OK.
- Shots 12b/13b (without/no-ghost, after tapping the ghost to cancel):
  ghost GONE COMPLETELY, no shrink visible; burst1..6 (rapid) show NO
  animating sprite (bright-px count constant) → item 34 = removal ghost
  NOT RENDERING (or dropping in ≤1 frame). Static chain re-verified OK
  (removePlan → removals+removalAlpha → update lerpDelta(0.2, Time.delta
  frame-scaled ✓ → drawMobileOverlays Draw.scl bracket → region overloads
  scale). Need live state probe (removals.length/alpha values per frame).
- Shots 15/16 (before/after "cancel"): predecessor actually opened the
  PAUSE MENU (missed the button); 19/20 (cancel2): tap did NOTHING (199px
  diff = wave timer tick only; VLM: only "Command" button bottom-left, NO
  ✗ pair visible → selectPlans was EMPTY at tap time — test invalid).
- Shots 17/18 crops: bottom-left = Command + pause-bars + "N" circle.
- INFRA: browser relaunch failing (5 other live agent Chrome sessions on a
  4GB box; fork EAGAIN / CDP handshake death). Memory-gated retry loop
  /tmp/w18a1-open-loop.sh running (needs >850MB avail). Firefox engine
  unavailable.
- Java-vs-port deltas found during review:
  1. cancelPressed has extra `this.lastPlaced = null` (Java buildUI cancel
     body L284-291 does NOT clear lastPlaced — behaviorally identical since
     the draw gate requires membership in selectPlans; will remove for 1:1).
  2. Java BuildPlan.animScale DEFAULTS TO 0 (BuildPlan.java L33) and
     drawOverSelect lerps it → 1 (L427-428) — placed plans GROW IN; the
     port's selectPlans ghosts draw at full size instantly (inputhandler.ts
     L4595-4598 no scale) — placement pop-in animation MISSING (part of the
     item-34 animation family).
  3. mobileui [3] schematic-cancel/save/flip/rotate + promptText mobile OSK
     bar: verified 1:1 vs Java L324-352 / UI.java L310-352. OK.
  4. Port Table defaults touchable='childrenOnly' (table.ts L708) — so the
     full-screen fill tables (mobileui/hud) do NOT block hasMouseAt (root
     cause hypothesis from t3 refuted — gate is fine; only buttons hit).
- NEXT (blocked on browser): live probes for items 34/35/36 + OSK 20 +
  W16 long-press / W17 rotate-arrow regressions. Probe script:
  agent-ctx/tmp-w18a1-probe.js.
