# W14-M2b Mobile UI finish — PROGRESS (resume of W14-M2)

Task: finish mobile UI per W14-R4 plan items M2b–M2e (+ M5 settings dialog mobile layout).
ALL behind vars.mobile; desktop output must stay pixel-identical. NO browser (batch-3 verifies).

Ownership: mobileui.ts, hud.ts mobile sections, styles.ts, dialogs*.ts mobile hooks.
NOT mine (report patches only): input/mobileinput.ts, inputhandler.ts, arc/input/input.ts (M1/F2),
widgets.ts (A2b), mainmenu.ts (was M2's... CHECK: R4 plan W15-M2e assigns mainmenu.ts MenuFragment.buildMobile
to this track — batch-2 table says "mobileui.ts, hud/styles mobile sections" but my mission explicitly lists
"MenuFragment.buildMobile-equivalent for the main menu" → mainmenu.ts mobile branch IS mine this batch).

## Mission checklist (from task brief + R4 missed-items)
- [ ] 1. Mobile build-bar layout/sizes (R4 T3-7 mobile buttons row dsize 65; M2c)
      → wire mobileui.buildMobileHudButtons into hud.ts overlaymarker + portrait gates (paused banner
        HudFragment L290, boss bar L651) + minimap default !mobile (L512-515) + ChatFragment margins
        (ChatFragment.java L119-123) + buildMobileInputOverlays (InputHandler.add L2252-2256)
- [ ] 2. Block-select dialog mobile layout = PlacementFragment: inputTable mobile branch
        (InputHandler.add L2247-2251 → MobileInput.buildPlacementUI L192-268) + keyCombo !mobile (L373)
- [ ] 3. Block config touch targets = Scl scaling (Java BlockConfigFragment has NO mobile branch —
        verified by rg; sizes are Cell-based → auto-scaled). Nothing to edit; document.
- [ ] 4. Pause button reachability = the mobile buttons row pause/menu buttons (item 1). PausedDialog
        mobile branches are steam/net-gated only (L60/93-101/148) → N/A on web; document.
- [ ] 5. MenuFragment.buildMobile main-menu 120f grid (M2e, mainmenu.ts; MenuFragment.java L68/L134-193,
        MobileButton.java)
- [ ] 6. Scl density UI-scaling — Scl.set() mobile branch ONLY in mobileui.ts applyMobileScl()
        (arc Scl.java L20-34 mobile formula, density=devicePixelRatio, product=1); NO font raster changes.
        Report patches: vars.ts early Scl.set (renderer.ts evaluates before mobileui — targetscale=4 stale)
        + renderer.ts L128 targetscale = Scl.sclx(4).
- [ ] 7. ResearchDialog touch usability (M2d, dialogs-techtree.ts): clicked mobile branch L466-484
        (tap-select + info pan-to-fit 0.1s Interp.fade), hovered/exited !mobile L491-505, empty-tap clear
        L519-533, locked-node "@research" button L758-765, nodeSize = Scl.scl(60) lazy (L39)
- [ ] 8. Settings dialog mobile layout (dialogs.ts): UI.java L584 confirm width 400/500;
        SettingsMenuDialog L376-386 autotarget/keyboard, L410-413 !mobile prefs, L483-491 vsync/fullscreen
        !mobile (landscape skipped — no web orientation platform, documented), L510-523 coreitems/minimap/
        detach-camera/mouseposition, L545-547 linear default !mobile, L566-568 swapdiagonal force false

## Cross-file report patches (NOT mine to edit)
- input/mobileinput.ts buildUI(): gate behind globalThis.__W14M2_POLISHED_MOBILE_UI__ (set at
  mobileui.ts module init) — else M1's minimal buttons DUPLICATE the polished UI.
- core/vars.ts: apply Scl mobile formula at mobile detection (before renderer.ts module-eval reads).
- graphics/renderer.ts L128: targetscale = Scl.sclx(4) (Java Renderer targetscale = Scl.scl(4f)).
- runtime setInput swap for the "keyboard" pref (W15-M1c): detectMobile consults settings 'keyboard'.

## W14-M2 landed (do not undo)
- src/game/mindustry/ui/mobileui.ts (NEW)
- hud.ts mobile build-bar sections, styles.ts mobile styles
- M1: input/mobileinput.ts, vars.mobile 3-way detect (?device= wins)

## Milestones
- [t0] Progress file created. Reading landed code state.
- [t1] FINDING: M2's mobileui.ts landed but was NEVER WIRED (no callers; grep confirmed) — hud/styles
  "edits" were only the pre-existing `!Vars.mobile` coreitems gate. All wiring is fresh M2b work.
  Import-order analysis done for the hud→mobileui→ui cycle (module bodies runtime-only → TDZ-safe).
- [t2] Unit 1 mobileui.ts: globalThis.__W14M2_POLISHED_MOBILE_UI__ flag + applyMobileScl() (arc Scl.java
  L20-34 mobile branch, density=devicePixelRatio, product=1; desktop no-op) called at module init;
  showSchematicSave comment corrected (no OS keyboard until W15-M3). tsc clean.
- [t3] Unit 2 hud.ts: import mobileui; paused banner !(mobile&&portrait) (L290); minimap default
  !mobile (L515); overlaymarker mobile branch → buildMobileHudButtons (L360-449); boss bar portrait
  gate (L651); buildMobileInputOverlays at HudFragment.build end (InputHandler.add L2252-2256);
  buildPlacementUI mobile branch (L2243-2251→MobileInput L192-268); blockKeyCombo !mobile (L373);
  ChatFragment margins 105/240 (L119-123); Minimap mobile drag-zoom (Minimap.java L100-103).
  tsc clean (only pre-existing skills/ + agent-ctx errors).
- [t4] Unit 3 mainmenu.ts: buildMobile() 120f grid (MenuFragment.java L134-193) + MobileButton class
  (MobileButton.java) + !mobile/buildMobile branch with ResizeEvent re-register (L48-58). tsc clean.
- [t5] Unit 4 dialogs-techtree.ts: nodeSize() lazy Scl.sclx(60) (L39); clicked mobile branch tap-select
  + pan-to-fit tween (L466-484); hovered/exited !mobile (L491-505); empty-tap clear listener (L519-533);
  "@research" locked-node button (L758-768); checkMargin() + 4 Java call sites (L118/121-122/605/779-780).
  tsc clean (TextButtonStyle import-type fix; checkMargin non-private for View access).
- [t6] Unit 5 dialogs.ts: showConfirmDialog width mobile?400:500 (UI.java L584); settings mobile
  branches: autotarget/keyboard (L376-386), backgroundpause/buildautopause/distinctcontrolgroups
  !mobile (L410-413), vsync/fullscreen !mobile (L483-491; landscape skipped — no web orientation API),
  coreitems !mobile (L510), minimap default !mobile (L515), detach-camera/mouseposition !mobile
  (L517-523), linear default !mobile (L545-547), swapdiagonal forced false on desktop (L566-568).
  tsc clean. Lint (bun run lint): ZERO errors.
- [t7] Final review: all branches Vars.mobile-gated; desktop paths byte-identical (isPortrait()
  short-circuits behind Vars.mobile; checkMargin desktop no-op like Java). NOTE: concurrent agents
  (A6b dialogs-info +997 lines in-flight errors; F2 ui.ts/dialogs-fulltext; others editor/messages/mods)
  share the tree — their errors excluded from my gate. Final report → W14-M2b.md.

## Checklist status: ALL 8 mission items DONE (3=verified-no-Java-branch + Scl; 4=mobile buttons row).
## Remaining work → see W14-M2b.md ## Remaining (report patches + W15 follow-ups).
