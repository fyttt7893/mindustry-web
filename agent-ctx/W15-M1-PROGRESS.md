# W15-M1 PROGRESS (mobile input + scaling: M0, M1b, M1c, M2b)

Units (from W14-R4.md follow-up list):
- [x] M0: arc/input/input.ts drain() pointer-0 button semantics + viewport meta in layout.tsx + overscroll-behavior:none
- [x] M1b: NEW src/game/mindustry/input/gesturedetector.ts (arc GestureDetector EXACT port, 20/0.5/0.3/0.15)
- [x] M1c: inputhandler.ts mobile branch points + MobileInput.updateMovement full port (Java L1008-1118)
- [x] M2b: Scl mobile formula + boot-time Scl.set + font raster ×Scl (desktop bit-identical)

Log:
- [boot] Read W15-SHARED-BRIEF.md + W14-R4.md fully. Read W15-F7.md (they landed swapdiagonal
  L2432 + ignoreLineRotation L2484 in inputhandler.ts — do NOT redo).
- [survey] Audit found ALREADY-LANDED (do not redo):
  - M0 input.ts drain() pointer-0 gate: input.ts L731-753 (comment cites W14-R4 R4-R1)
  - M1c playerSelectRange 17 mobile: inputhandler.ts L3417-3419; DesktopInput poll gated:
    inputhandler.ts L642-645; wheel desktop-only L540; swapdiagonal L2168; ignoreLineRotation
    L2242 (both F7); MobileInput.updateMovement landed W14-M1 (mobileinput.ts L940ff)
  - M2b Scl boot-time set: vars.ts L456-463 (W14-M2b wiring patch) + mobileui.ts applyMobileScl
- [M1b DONE] Created src/game/mindustry/input/gesturedetector.ts (554 LOC): EXACT port of
  GestureDetector.java — full VelocityTracker (10-sample mean window, getVelocityX/Y ms-based),
  fling (L220-226), pinch callback (L141-147), isLongPressed/isPanning/invalidateTapSquare/setters
  (L237-289), 5-arg ctor (20,0.5,0.3,0.15) per InputHandler.java L2242, longPress isScheduled
  guard (L113); DOM plumbing w/ InputMultiplexer scene-first gate (hasMouseAt). mobileinput.ts:
  deleted inline detector (357 LOC), imports from gesturedetector, + fling/pinch no-ops.
  tsc + eslint clean.
- [M0 DONE] layout.tsx: `export const viewport: Viewport = { width: 'device-width', initialScale: 1 }`
  (Next.js App Router meta). globals.css body: overscroll-behavior: none. touch-action:none on
  canvas pre-existing (page.tsx L56). Desktop mouse verified UNCHANGED (pointer-0 gate only
  affects touch fingers ≥1; mouse always pins to pointer 0; no desktop layout delta).
- [M2b DONE] font.ts: FontOptions.unscaled (Java Fonts.java L31 unscaled set {iconLarge, logic});
  constructor scales size = trunc(size×Scl.scl) + outline = outline×Scl.scl unless unscaled
  (Fonts.java L248-256: loader borderWidth=Scl.scl(2) for the outline font; size=(int)Scl.scl(size));
  exact-metrics lookup keyed on the scaled size (desktop Scl=1 → identical hits). ui.ts: iconLarge
  gets unscaled:true (one-liner, part of this unit). Desktop pixel-identity: Scl.scl===1 on
  desktop → size/outline mathematically identical (18*1=18, 2*1=2) — verified by inspection.
- [M1c DONE] mobileinput.ts updateMovement fidelity fixes vs Java L1008-1118: (a) `if (type ==
  null) return` (L1011-1012); (b) intercept predicate now scans ALL weapons (`weapons.contains
  (w -> w.predictTarget)`, bullet still weapons[0]) (L1107); (c) autotarget building half:
  closestEnemyBuilding helper (Units.closestTarget L272-281 building fallback; predicate
  targetGround && targetBuildingsMobile, L1092). Documented-not-ported: BlockUnitUnit/
  ControlBlock.shouldAutoTarget gate (no block-unit possession in port); player.mouseX/Y fields
  (PlayerComp @SyncLocal absent); boost overlapsTile clause (needs EntityCollisions).

REMAINING (M2's successor): M2c hud mobile buttons/buildPlacementUI, M2d techtree mobile tap,
M2e mainmenu buildMobile, M3 OS-keyboard bridge, M4 scene act mobile + tooltip policy, M5 prefs.
Cross-file patch for M2: mobileui.ts L88-92 comment ("glyph rasters stay 1x" — now stale, font
raster IS Scl-scaled since M2b).

[FINAL] All four units done. Final tsc: 0 errors outside agent-ctx/skills; eslint clean on all
5 touched files (gesturedetector.ts, mobileinput.ts, font.ts, ui.ts, layout.tsx); dev.log
compiles clean. Deliverable: agent-ctx/W15-M1.md (60 lines). No browser (B1 owns mobile E2E).

