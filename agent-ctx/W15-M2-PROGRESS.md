# W15-M2 PROGRESS (mobile UI: M2c, M2d, M2e, M3, M4, M5 from W14-R4)

Units:
- [x] Tap-path static trace (see log — scene dispatch 1:1; blockers are M1's)
- [x] M2c: W14-M2 already landed mobile buttons row/inputTable/cancel-command tables/minimap
      drag-zoom/portrait paused label; remaining double-tap ping N/A (no ping system — report)
- [x] M2d: verified W14-M2b landing (tap-select, auto-pan tween, tap-empty clear, locked-node
      @research button, hover !mobile gates — dialogs-techtree.ts L722-751/L785-800/L1016-1038)
- [x] M2e: buildMobile grid verified landed; APPLIED W15-F9's 2 mainmenu.ts call-site patches
      (UI.maps.show, desktop L365 + mobile L268) + F9's ui.ts 3-line patch (maps! field +
      editorMapsDialog()) + optional group.visible(!UI.editor.isShown()) L35
- [x] M3: openOsTextInput (widgets.ts, arc getTextInput web analog) + MessageBlock mobile
      branch (blockconfig.ts) + ChatFragment.toggle mobile OS-input branch (hud.ts, Java order
      setText→sendMessage→hide). TextField hidden-DOM bridge already landed (W14, focus/
      sync/keydown) — untouched.
- [x] M4: scene.ts act() mobile branch (hit-only, arc Scene.java L181-189) + tooltips
      suppressed on mobile (arc Tooltip.java L135-136 enter return) + StatValues withTooltip
      !mobile gates (dialogs-info.ts contentImageCell/itemStack/payloadStack — arc
      StatValues.java L206-216). LCanvas long-press: N/A — port LCanvas is a read-only shell
      with no palette buttons (nothing to tooltip).
- [x] M5: settings mobile rows verified landed W14-M2b (controls row gate L1360, autotarget/
      keyboard prefs L1427-28, desktop-only hidden L1437-39/1491/1498/1503, minimap default
      L1494, linear L1517, swapdiagonal L1521-24); env-binding/mapobjectives/editor/mods
      runtime isMobile() getters + lexecutor `.mobile` key gate all present. setInput runtime
      swap = report patch (inputhandler.ts is M1's).

Log:
- [boot] Read W15-SHARED-BRIEF.md + W14-R4.md fully. M1 (input side) has only booted — no
  GestureDetector yet; I must keep my units independent of M1's in-flight files (report patches).
  F9 landed dialogs-editor.ts + EditorMapsDialog; mainmenu.ts/ui.ts call-site patches UNAPPLIED
  (ui.ts patch is F9's for orchestrator; mainmenu.ts 2 sites are mine to apply).
- [final] All units done. tsc: MY files clean (2 residual errors are W15-D1's in-flight
  net-client.ts connectProxy/dialogs.ts:71 import — concurrent agent, not mine; verify at
  merge). eslint clean on all 7 touched files. Dev server recompiled OK (dev.log ✓ Compiled).
  Files touched: arc/scene/scene.ts (act mobile branch + tooltip suppression + sceneIsMobile
  helper), arc/scene/widgets.ts (openOsTextInput OS-keyboard bar ~110 LOC), mindustry/ui/
  dialogs-info.ts (3 StatValues !mobile gates), mainmenu.ts (F9 patches + group.visible),
  ui.ts (F9's maps field), hud.ts (chat mobile OS-input branch + import), blockconfig.ts
  (MessageBlock mobile branch + import). NOT touched: inputhandler.ts, mobileinput.ts,
  layout.tsx, font raster (M1) — exact patches written in W15-M2.md Remaining.
  Next: none for M2 — successor reads W15-M2.md.
- [tap-trace] Static tap path VERIFIED 1:1 vs arc (nothing broken in the UI dispatch itself):
  input.ts drain L741-751 already gates mouse-button key injection on pointer===0 (M0a landed);
  touch fingers = pointer ≥1 (acquirePointerIndex L775-801, mouse pinned 0) → Scene.touchDown
  (scene.ts L257-282 = arc Scene.java touchDown incl. root.fire fallback) → Group.hit reverse
  children + disabled-only gate (element.ts L1172-1189 = arc Group.hit) → Table default
  touchable=childrenOnly (table.ts L609/708 = arc Table.java L59) so fill-parent overlay tables
  do NOT steal taps → fire() capture/bubble with handle()≠stop (element.ts L424-454 = arc
  Element.java L108-139, bubble lets ScrollPane flick listener see child-button touches) →
  ClickListener (element.ts L172-220 = arc ClickListener.java: button filter `pointer==0`
  L41/77, NO tap-square gate on click — arc fires on touchUp-isOver) → Button.clicked.
  REMAINING MOBILE BLOCKERS (outside my ownership, report patches):
  (a) app/layout.tsx has NO viewport meta (W14-R4 T1: phones render at ~980px → 1/3-scale UI =
  "buttons unclickable") — M1 owns.
  (b) MobileInput confirm-flow gaps (M1c) — inputhandler.ts.
  Everything in mobileui.ts/hud.ts mobile wiring from W14-M2 is present (hud buttons row,
  inputTable buildMobilePlacementUI, bottom-left overlays, minimap drag-zoom, portrait paused
  label, minimap default, coreitems/boss portrait gates). M2c leftover: minimap double-tap ping.
