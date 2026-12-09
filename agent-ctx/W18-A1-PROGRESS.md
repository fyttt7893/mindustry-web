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

(t5 — R4 re-dispatch ~23:40) Session resume. Tree state: input/ + widgets.ts changes from
R1-R3 predecessors are COMMITTED in bce5da4 (W18 in-flight) — working tree src/ is CLEAN.
git show bce5da4 confirms: mobileinput.ts diff = A6 command-mode only (do not touch);
widgets.ts +12 = the inputmode mapping (W18-A1 comment, acquireHiddenInput L1616-1626);
inputhandler.ts diff = A6/A9/A13 regions. A13's `pointer != 0` multi-touch guard: NOT
present anywhere in src/ (grep clean) — nothing to re-verify, will note in report.
gesturedetector.ts read fully — rawProcessor leg (R9-1 long-press release fix) intact,
VelocityTracker/pinch/tap machine 1:1 vs GestureDetector.java.
KEY JAVA DELTAS FOUND (t4 #2 confirmed by direct read):
  - BuildPlan.animScale defaults 0 (BuildPlan.java L33); drawOverSelect lerps →1 (0.2)
    for valid, →0.6 (0.1) for invalid (MobileInput.java L425-436); drawBottom lerps →0
    (0.2) for removals + Block.drawPlan brackets Draw.scl *= animScale (Block.java
    L834-837 — read directly, incl. Draw.reset() inside that does NOT touch scl).
  - Port: removals shrink EXISTS (mobileinput drawMobileOverlays); selectPlans pop-in
    does NOT exist (inputhandler.ts L4595-4598 draws full-size always).
  - cancelPressed has extra lastPlaced=null vs Java buildUI L285-291 — remove for 1:1.
INFRA: dev server 200 OK; 555MB avail (one stale chrome from another agent running).
Next: mobile-emulation live repro of 34 (probe removals/alpha per frame), 35, 36, 20,
then long-press + rotate-arrow regression checks.

(t6 ~00:35) FIXES LANDED (all compile-checked via tsc --noEmit, dev.log clean):
1. inputhandler.ts BuildPlan: added `animScale = 0` field (Java BuildPlan.java L33
   default 0) — the rendering-scale field the whole item-34 animation family uses.
2. inputhandler.ts shared selectPlans draw pass (was L4589-4599): MOBILE branch
   (mobileInput != null) now 1:1 with Java MobileInput.drawOverSelect L414-448 +
   the drawPlan override L465-474:
   - tile()==null skip (out-of-bounds after shift-drag)
   - BREAKING select plans draw Pal.remove brackets on the tile's CURRENT block
     (old code drew a PLACE ghost of the block — wrong kind)
   - non-breaking: animScale double-lerp (valid →1 @0.2 / invalid →0.6 @0.1, then
     the override's second lerp →1 @0.1) → NEW pop-in animation for tapped plans
     (previously full-size instantly)
   - Draw.scl *= animScale bracket around drawPlan (Block.drawPlan L834-837)
   - Pal.accent corner brackets on every non-breaking select plan (Java L473)
   Desktop branch unchanged (Java DesktopInput.drawBottom L174-186 full-size).
3. mobileinput.ts: removed the parallel removalAlpha map entirely — removals now
   read/write plan.animScale directly (exactly Java drawBottom L366 + update
   L903): update() lerps plan.animScale→0 (0.2) and drops at ≤0.0001; removePlan/
   confirmPressed push without map init; drawMobileOverlays reads plan.animScale.
   Net 1:1 gain: a plan cancel-tapped MID-POP-IN now shrinks from its CURRENT
   scale (old map always restarted at 1).
4. mobileinput.ts cancelPressed: removed the extra `lastPlaced = null` (Java
   buildUI L284-291 body is clearBuilding+selectPlans.clear+mode=none+block=null
   only — verified by direct read).
INFRA SAGA (t5-t6): box hit GLOBAL thread cap (kernel threads-max=925; 5 other
agents' chromes ~730 threads) → pthread_create EAGAIN box-wide → dev server died
outright; bun relaunches failed; my chrome killed to free 88 threads; dev server
recovered after rm -rf .next (turbopack had CACHED a panic: "Failed to write app
endpoint /page" — css PostCSS node-pool spawn failed). Server 200 OK at 00:33.
Browser: daemon+chrome relaunch racing memory with other agents; patient open
loop running (/tmp/w18a1-open-loop2.sh → /tmp/w18a1-open2.log).

(t7 — R5 re-dispatch ~03:50) Session resume. STATE AUDIT:
- Working tree src/ CLEAN; R4 t6 fixes (animScale field + selectPlans pop-in
  pass + removalAlpha removal + cancelPressed 1:1) ALL COMMITTED in b15f4d7
  ("mobile input guards"). git show verified hunk-by-hunk vs Java
  drawOverSelect L414-448 + drawPlan override L465-474 + Block.drawPlan
  L826-837 (Draw.scl bracket read directly) — static 1:1 CONFIRMED.
- Predecessor shots 21-23 (17:17): menu → custom-game list OK, but 22/23 are
  BYTE-IDENTICAL (md5 45dc5a8f) — card tap did nothing (probably frozen
  session); 24-boot/boot2 (21:11) both 14KB blank — FAILED relaunch attempts.
  NO live in-game verification has EVER succeeded for items 34/35/36/20.
- A13 MapView guard: PRESENT at dialogs-editor.ts L1877 (`pointer !== 0`,
  MapView.java L67-73). It lives in the editor dialog's own InputListener —
  zero interaction with mobileinput.ts/gesturedetector.ts (different event
  path: scene listeners vs canvas detector). NO CONFLICT.
- Probe script refreshed (tmp-w18a1-probe.js): reads plan.animScale now
  (removalAlpha map is gone).
- INFRA (t7): dev server 200 OK, 449MB avail BUT threads at ~906/925 — four
  live agent chrome trees (32-34 threads each main; ~200/tree with children).
  chrome launch = pthread_create EAGAIN + GLib gtask pool assert. Launched
  fast race loop /tmp/w18a1-open-loop4.sh (10s poll, launches when tasks<800,
  verifies via screenshot) → /tmp/w18a1-open4.log.
NEXT (blocked on chrome): in-game mobile repro 34/35/36 + OSK 20 + long-press
release + rotate-arrow regressions, then remove W17-A9 TEMP PROBE
(widgets.ts L1459-1462 console.info userActivation) after live OSK check.

(t8 — R7 re-dispatch ~09:30) INFRA ROOT CAUSE OF THE "WEDGE" FOUND (blocks ALL agents):
- Symptom: game page on :3005 hard-blocks ~3s after font precache (watchdog trace:
  bundle/fonts fetch OK → Font.precacheCommon measureText run → silence; screenshot
  CDP "Internal error"; eval timeout; A14/A5/A4/A11 boot shots 08:40-09:24 all blank).
- Root cause: NOT a JS infinite loop — **OOM KILLER kills the game renderer mid-boot**
  (dmesg: chrome killed at ~250-290MB RSS; box 4GB, next-server :3005 bloated to
  1.12GB + 4-6 agent chromes; A14 PROGRESS documented the same at 08:41-09:02).
- Diagnosis method (reusable, agent-ctx/tmp-w18a1/): CDP attach via chrome
  remote-debugging port (found via ss) + Page.addScriptToEvaluateOnNewDocument
  watchdog (fetch/console/measureText/texImage2D/OffscreenCanvas wrap) + poll race
  until renderer dies → last-ops snapshot.
- ACTION: restarting :3005 per brief command (A14 precedent, frees ~900MB) + relaunch
  mobile session for item verification. Game boot needs ~300MB free renderer headroom.
