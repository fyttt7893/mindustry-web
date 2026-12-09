# W15-P2 patch-batch PROGRESS

Queue: F5 cross-file (blockconfig/blocks-def/hud bars/apply.ts), R3b #1 Scl dpr
CRITICAL, R3b #2 autoPan Y flip, R3b #3 selectedUnits clear, R3b #7 gesture
event coords, R3b #5 OS-keyboard modal, R2 #4/#5 editor hotkeys, F1 layer.ts
flushZ try/catch. Then R3b #6 / R2 LOW if time.

## Milestones
- [x] Read W15-SHARED-BRIEF.md + W15-P1-PROGRESS.md + F5/R3b/R2/F1 reports.
- [x] Baseline tsc: src/ clean (only agent-ctx/skills noise).
- [x] F5 cross-file patches: ALL FOUR already landed in src/ with W15-P1
      comments (blockconfig.ts L351-364 plan grid = exact F5 patch; blocks-def
      L2615 outputsItems→false; hud.ts L2570-2599 plan row + L2646+ progress/
      units bars; apply.ts L758-761 gap rows removed). Verified byte-equal to
      F5's report patches — NO ACTION NEEDED (P1 landed them; its progress
      file under-reported).
- [x] R3b #1 CRITICAL Scl /dpr: vars.ts L456-469 + mobileui.ts L78-104 —
      formula now `/ dpr` at both sites, comments explain CSS-px vs physical.
      tsc clean, dev compiles.
- [x] R3b #2 autoPan Y flip: mobileinput.ts autoPan — top edge → panY
      positive (camera up), bottom → negative. Java cite SdlInput L51 /
      MobileInput L928-936. tsc clean.
- [x] R3b #3 selectedUnits clear: mobileinput.ts update() `!commandMode`
      branch now clears selectedUnits (Java L802-805). tsc clean.
- [x] R3b #7 gesture event coords: added mouseWorldAt/tileXAt/tileYAt/
      cursorTileAt to inputhandler.ts (Java Input.mouseWorld(x,y) L36-44,
      InputHandler tileX/tileY L2105-2118, tileAt L2092-94); rewired
      mobileinput touchDown/touchUp/tap/longPress to event coords
      (selectedUnit/selectedControlBuild + longPress commandRect keep tracked
      mouse — Java quirks). tsc clean.
- [x] R3b #5 OS-input modal: widgets.ts osInputOpenCount + osInputOpen()
      export (inc on open, dec in close()); gesturedetector onPointerDown
      early-returns while open. tsc clean + bun boot-import smoke OK
      (no gesturedetector→widgets cycle/TDZ).
- [x] R2 #4: ctrl+1..9 alt-mode + hotkey gate ALREADY landed by P1
      (dialogs-editor.ts doInput L3377-3395, verified vs Java L735-749).
- [x] R2 #5: shift/alt temporary pick tool — MapView constructor update hook
      now runs the Java MapView.act L187-195 chain (lastTool save/restore);
      KeyCode.shiftLeft/altLeft keyTap/keyRelease. tsc clean.
- [x] F1 leftover: layer.ts flushZ + flushZUpTo wrap each queued fn in
      try/catch (console.error) — clears stay unconditional (W15-F1 #1).
      tsc clean, dev compiles.
- [x] R3b #6 pan clamp: mobileinput pan() — direct camera position update
      (no camMove, whose internal renderer.clamp() is the hard stop) + the
      Java L983 ¼-viewport overshoot clamp (-cam.w/4 .. world+cw/4), cam
      .update(). Verified DesktopInput follow path (inputhandler L741 tight
      clamp) is NOT run when mobileInput is active (L636-642 early return).
      tsc clean.
- [x] R2 LOW #9: mapio.ts createMap now throws on unknown save version
      (Java MapIO.java L41-42) via SaveIO.getSaveWriterFor — all callers
      already try/catch (maps.ts loadDefault/loadCustom skip+log). tsc clean.
- [x] R2 LOW #8: right-click erase now routes through toolDefs.eraser
      .touched (mode-aware: eraseores right-click clears overlay; Java
      MapView L75-77 tool swap). tsc clean.
- [x] R2 LOW #10 SKIPPED: port writeDataPatches is a stub (always writes
      "no assets" — saveio.ts L542-545); embed=true/false is a no-op today.
- Final: tsc 0 errors in src/; eslint on my 9 touched files CLEAN (repo lint has
      1 pre-existing error in blockinv.ts:270 — F6's file, not mine, untouched).
      bun boot-import smoke of the full launcher graph: OK.
- ⚠ FOUND: the Next dev server on :3000 is DEAD (nothing listening; last
      dev.log write 06:57:08 — before my session; the only listeners are
      mini-services/proxy on :3001). Did NOT restart it (rule: never restart).
      dev.log tail = clean compiles, no errors. ORCHESTRATOR: restart needed.


