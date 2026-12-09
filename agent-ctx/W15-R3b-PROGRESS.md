# W15-R3b PROGRESS — fresh-eyes mobile review (REPORT ONLY, replacing dead W15-R3)

## Plan
1. Read brief + W14-R4 + M1/M2/B1 landed reports. (done)
2. Review gesturedetector.ts vs arc GestureDetector.java (line-by-line).
3. Review mobileinput.ts vs MobileInput.java — updateMovement L1008-1118, placement
   state machine, long-press line mode, command rect, droppedBlocks, autoPan.
4. Touch chain input part: input.ts drain, pointer-0 gating, fingers, gesture order.
5. Scl/font raster desktop identity + remaining unscaled UI sizes (HudFragment 65f,
   MenuFragment 120f, dialog heights).
6. Vars.mobile frozen-copy scan.
7. MapPlayDialog 412px overflow root cause + exact patch.
8. tsc check, write W15-R3b.md catalog.

## Log
- [00] Created. Read W15-SHARED-BRIEF, W14-R4, W15-M1, W15-M2, W15-B1-PROGRESS.
  Next: gesturedetector.ts vs arc GestureDetector.java.
- [01] gesturedetector.ts vs arc GestureDetector.java reviewed: state machine + VelocityTracker
  1:1 (ns→ms timebase documented). Web plumbing has own pointer indices (lowest-free) +
  hasMouseAt drop = broader than Java's Scene-handled consumption (INFO). No CRITICAL bugs.
- [02] mobileinput.ts vs MobileInput.java reviewed (full read both sides). FINDINGS:
  F1 CRITICAL: Scl formula missing /dpr — port UI space is CSS px, Java is physical px
  (AndroidGraphics onSurfaceChanged = raw px). dpr 2-3 phones → Scl 1.5-2 in CSS px =
  UI 2-3x too large → offscreen buttons (user complaints 18/19). vars.ts:462 + mobileui.ts:98.
  F2 HIGH: pan() camMove(-deltaX, +deltaY) — camMove does NOT flip y (renderer.ts:377);
  Java position.y -= deltaY → vertical pan INVERTED vs vanilla.
  F3 MED: update() !commandMode clears commandRect only; Java also clears selectedUnits (L802-805).
  F4 MED: camera clamp in pan: Java allows 1/4-viewport overshoot (L983), port clamps hard.
  F5 LOW: touchUp/tap use impl.cursorTile()/mouseWorld() instead of event x/y (finger-2 taps
  mis-place); Java passes event coords.
  F6 LOW: MapPlayDialog missing mobile branches 140x44 / 150f landscape preview (dialogs.ts:2082,2102).
- [03] Touch chain INPUT part: drain pointer-0 gate correct (touch idx>=1, mouse pinned 0);
  detector DOM listeners attach AFTER WebInput's (same canvas) → gestures run synchronously
  at DOM time, Scene next drain — ordering immaterial (game-area touches hit nothing).
  KeyCode.mouseLeft passed for all pointers = libGDX convention ✓.
- [04] Scl/font: Cell.size applies Scl.sclx BOTH sides ✓ (arc Cell.java L156-158). Font ctor
  trunc(size*scl) + outline*scl + iconLarge unscaled ✓ Fonts.java L31/L248-256. Desktop
  Scl=1 identity ✓. BOOT ORDER ok (vars.ts Scl.set at module init; fonts built at loadFonts()).
- [05] Vars.mobile frozen-copy scan: all runtime getters now ✓ (env-binding/mobileobjectives/
  editor/mods). Boot global __mindustryMobile__ set once — fine.
- Next: PlacementFragment mobile branches, PlacementFragment/build bar reachability, tsc, report.
- [06] CORRECTION to [02] F2: arc input coords are Y-UP (SdlInput.java L51/L69
  `getHeight() - y`) while port WebInput mouseY is Y-DOWN. Java pan `position.y -= deltaY`
  ≡ port `camMove(-dx, +dyDown)` → pan() is CORRECT. The REAL inversion is autoPan
  (mobileinput.ts:837-840): panY edge formulas ported without the y-flip → vertical
  edge-pan runs the wrong way (finger at bottom edge scrolls view up). F2 → autoPan HIGH.
- [07] World zoom: Java Renderer targetscale=Scl.scl(4) (Renderer.java L59), port matches
  (renderer.ts:134) → the Scl /dpr bug ALSO zooms the world camera 2-2.5x too far in on
  real phones (412/(4x2)=6 tiles visible). One fix corrects UI + world proportion.
- [08] Placement state machine verified: tap/flushSelectPlans/confirmPressed ≡ Java
  L676-740/L1796-1808/L227-267 (getPlanRect = InputHandler.getPlan L1639-1669 verbatim;
  onNewPlan is empty in v159.7 — omission safe). selectedUnits clear on !commandMode
  MISSING (Java L802-805) → MED.
- [09] Command rect + selectUnitsRect + drawCommand fully ported (inputhandler.ts:3602+,
  4201+). long-press line mode/command rect/payload branches as documented.
- [10] widgets.ts openOsTextInput OK; game gestures NOT locked while the OS bar is open
  (Java OS dialog is modal) → MED (module flag patch suggested). TextField hidden-IME
  bridge present (widgets.ts:1429-1620) → mobileui.ts:470-473 comment stale (INFO).
- [11] tsc: 0 errors in src/ (the widgets.ts:3158 error from the brief is GONE — P1
  landed). agent-ctx/skills noise only.
- [12] Writing W15-R3b.md catalog. DONE — report-only, zero src/ edits.
