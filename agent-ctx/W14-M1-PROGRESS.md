# W14-M1 Mobile Input Port — PROGRESS

Task: round-7 item 13a — mobile detection (URL param + UA/pointer) + MobileInput scheme port.
Ownership: NEW src/game/mindustry/input/mobileinput.ts, core/vars.ts detectMobile, input/inputhandler.ts mode-branch + event-routing sections ONLY.
No browser this batch.

## Milestones

- [t0] Created progress file. Reading vars.ts / inputhandler.ts / Java MobileInput.java.
- [t1] NOTE: /home/z/mindustry-ref is ABSENT from this sandbox — fetched ground
  truth from GitHub raw instead: MobileInput.java + InputHandler.java + DesktopInput.java
  + Control.java (Mindustry v159.7 tag) + GestureDetector.java (Arc @208a754044, short-sha
  resolves). Saved under /tmp/*.java. Verified tag = v159.7.
- [t1b] Mapped the port: inputhandler.ts = InputHandler+DesktopInput merged (poll-based);
  arc input.ts already normalizes pointer events incl. multi-touch (touch ptrs ≥1, mouse=0),
  Scene is the single WebInput processor → mobile needs its own DOM pointer tap for
  gestures (scene.hasMouseAt gates UI-consumed pointers). Renderer: scaleCamera/getScale/
  setScale/camMove/clamp exist. Widget APIs (ImageButton/Styles/Icon/buttonOf) confirmed.
- [t2] vars.ts: 3-way detection landed (forcedDevice + autoDetectMobile + Vars.forcedDevice).
- [t3] mobileinput.ts (NEW, 1608 lines): GestureDetector port (arc @208a754044,
  Mindustry-custom params 20/0.5/0.3/0.15) + MobileInput port (update L772-912,
  updateMovement L1008-1118, tap/touchDown/touchUp/longPress/pan/panStop/zoom,
  checkTargets/getPlan(checkOverlapPlacement/removePlan, flushSelectPlans,
  confirm/cancel/break/rotate/command button actions, minimal placement UI,
  drawMobileOverlays: removals fade + crosshair via ported Drawf.target).
  DOM pointer wiring inside the detector (canvas listeners; scene.hasMouseAt gate
  = Java multiplexer Scene-first order; lowest-free pointer index, SDL-style).
- [t4] inputhandler.ts wire-in: PlaceMode +schematicSelect/rebuildSelect; impl.mobileInput
  field + begin() creation + update() mobile branch (before isGame gate); wheel handler
  desktop-only; visibility openings (updateLinePlans, checkConfigTap, tileTapped,
  tryRepairDerelict, tryDropItems, playerShooting, lastSchematic, getPlanRect,
  prefRotation); +isDroppingItem() (Java L2258 equivalent); canTapPlayer mobile range 17
  (InputHandler.java L55); reset() also resets mobile state; cursor-ghost draw branch
  gated desktop-only (MobileInput has no cursor ghost); control.mobileInput getter (M2
  contract).
- [t5] tsc clean (only parallel-agent launchanim.ts + pre-existing agent-ctx/skills errors
  remain); bunx eslint on my 3 files clean. Fixed detector pointer-index reuse bug
  (finger swap must re-enter at 0/1).

## Known deviations / notes for successors
- /home/z/mindustry-ref absent in sandbox: Java ground truth fetched to /tmp/*.java from
  GitHub (v159.7 + Arc@208a754044) — /tmp may be wiped; re-fetch if needed.
- Removals fade uses Draw.alpha (mixcol inside drawPlan may override → fade may not show).
- Mobile selectPlans ghosts render WITHOUT accent brackets (Java drawOverSelect L414-448
  brackets every selectPlan) — shared drawOverlays draws ghosts only.
- Break-preview useSelectPlans=true (Java mobile) not wired (desktop draw branch passes
  false).
