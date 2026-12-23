# W18-A3 PROGRESS — mobile UI layout (Items 4, 32, 33-layout, 5-layout-half)

## Task list
- [ ] Read W18-SHARED-BRIEF (done first)
- [ ] Verify W17 claims live: git show w17-final mobileui.ts/ui.ts, hud Scl.scl(3)
- [ ] Mobile emulation sweep (iPhone 16 + Pixel 9): main menu, play menu, custom game list,
      map detail, in-game HUD, build menu categories, settings → screenshots + overflow list
- [ ] Item 32: pause button probe (absolute rect vs click point) → input-routing (A1) vs
      z-order/overlap/size (mine)
- [ ] Item 33: item-bar category strip "tearing" → layout (mine) vs font-metrics (A14)
- [ ] Item 5 layout-half: selected-building status bar text disappears but icons remain →
      classify root cause
- [ ] Item 4: fix all overflow (incl. W16-A1 "Campai/gn" wrap deviation)
- [ ] Fixes with Java citations; re-verify live
- [ ] bun run lint (own files)
- [ ] Final report → agent-ctx/W18-A3.md

## Findings log
(appended as discovered)

## Findings log

### 15:07 — BLOCKER FIXED (cross-file, documented)
- research.ts (A10's) had its round-2 bestCoreSize/sectorWave block pasted TWICE
  → `sectorWave defined multiple times` → Next dev 500 on EVERY page (whole wave
  blocked). Removed the second verbatim copy only (no functional change);
  notice appended to W18-A10-PROGRESS.md. Dev server 200 again at 15:07.

### W17 claims verification (git show w17-final, read live code)
- mobileui.ts: showCancel/hasSchematic live-read rework — present in tree
  (mobileui.ts L156-180 closures resolve mobileInput() per call) ✓ code exists.
- ui.ts font Scl comment + font.ts physical-px raster — present (A14's area).
- hud.ts Scl.scl(3) category spacer — present (hud.ts L1888-1893, A4's area).
- ALL need LIVE verification (below).

### Static 1:1 checks so far
- arc Cell.java L156-166/431-460: size/width/height/pad ALL apply Scl.scl() —
  port table.ts Cell does the same (Scl.sclx) ✓.
- MenuFragment.java buildMobile L134-193: 120f buttons, portrait 2-col grid
  (play,maps/custom,join/editor,tools/mods,exit), landscape 4-col w/ marginTop(60).
  Port mainmenu.ts buildMobile matches grid shape ✓.
- DEVIATION FOUND (mainmenu.ts, mine): Java MenuFragment.java L120 portrait
  logo offset `fy -= (isPortrait ? Scl.scl(30f) : 0f)` is NOT in the port's
  logo draw (L223-225) — on portrait phones the logo+version sit Scl.scl(30)
  too high vs vanilla. TODO fix.

### RE-DISPATCH resume point (session 2)
- Java refs read: MenuFragment.java (full), HudFragment.java L330-459 (mobile pause row),
  mobileui.ts (full), mainmenu.ts L180-309 (logo + buildMobile), scene.ts mobile branches
  (L616-639 only — tooltip offsetY + __mindustryMobile__), app/layout.tsx (viewport ok).
- Pause button candidates (item 32): (a) HUD mobile-buttons row pause (mobileui.ts L239-246,
  top-left), (b) bottom-left pause-building pair (mobileui.ts L429-438). Probe live next.
- NEXT: fix mainmenu.ts portrait logo offset (fy += Scl.sclx(30) in y-down space, plus the
  version-text y which derives from the same fy), then live sweep iPhone16+Pixel9.

### FIX 1 landed — mainmenu.ts L212-248 portrait logo offset
- Java MenuFragment.java L121 `fy -= (isPortrait() ? Scl.scl(30f) : 0f)` now ported:
  fy = height - ((int)(height-6-logoh) + logoh/2 - (isPortrait ? Scl.sclx(30) : 0))
  (exact Java math incl. the (int) truncation, y-down flip at the end).
- Version text now derives from the same fy: fy + logoh/2 + Scl.sclx(2)
  (Java L130 fy - logoh/2 - Scl.scl(2) flipped) — both logo AND version shift
  Scl.scl(30) down on portrait phones like vanilla.
- INFRA: agent-browser auto-launch failing system-wide (kernel threads-max=925,
  ~700 in use by 7 concurrent agent chromes; pthread_create EAGAIN). Background
  retry loop running (W18-A3-launch-retry.sh → W18-A3-launch.log) with lean
  flags --no-zygote,--renderer-process-limit=1.

### R7 re-dispatch resume point (session 3, 7th dispatch)
- Prior state confirmed: mainmenu.ts portrait logo offset + mobileui fixes landed in
  commit c401a18 (git diff HEAD~3: mainmenu.ts +11/-3; mobileui.ts fixes in bce5da4/
  b15f4d7). ORCH verified :3005 mobile menu + maplist (W18-ORCH-3005-*.png, vlm jsons).
- ORCH leftover notes to investigate: (a) one map thumbnail blank/black (render scope?),
  (b) version text partially covered by map list panel (MenuFragment z-order?).
- :3000 socket held (pid 31051) but HTTP 000 — still effectively dead. Noted for report.
- Plan: agent-browser session W18-A3 on :3005/?device=mobile → sweep items 4/32/33/5c.

### R7 session 3 — fixes landed (09:26-09:30)
- T19 (C2 row, item 4): UI.updateMargins ported —
  core.ts GraphicsApi.getSafeInsets() added; platform/graphics.ts getSafeInsets()
  (CSS env(safe-area-inset-*) probe, L-R-T-B order per arc/Graphics.java L103);
  mobileui.ts updateSceneMargins() (Java UI.java L257-273 verbatim, uiEdgePadding
  setting + portrait/landscape branch); ui.ts load()+resize() call sites (Java
  loadSync L127 / UI.resize L277-283); cross-file note: core.ts/ui.ts/
  platform/graphics.ts additions are minimal + documented (unowned files).
- T20 (C2 row): mainmenu.ts logo/version height now subtracts scene.marginTop
  (Java MenuFragment.java L115), live read per draw.
- Both verified compiling via :3005 GET 200 (dev-3005.log, post-edit).
- Launch loop W18-A3-r7-launch.log still FAILING (fork/CDP under load 30) —
  continues in background (60 tries × 50s).

### R7 session 3 — thumbnail + z-order ORCH notes resolved statically
- Blank "Domain" map thumbnail (ORCH maplist note): headless probe
  (agent-ctx/W18-A3-thumb-probe.ts, bun, full content chain launcher L271-277)
  generates domain v7 preview 494x494 SUCCESSFULLY — 29 distinct colors,
  0 black pixels; top colors 0x6a5a69/0x444c51/0x22262b = Domain is a
  genuinely DARK map (dark-slate terrain bands). Classification: FALSE
  POSITIVE — not a rendering failure; VLM read the dark terrain as "blank".
  (debrisField is even darker: 0x050012 × 91%.) No fix needed; live
  side-by-side check pending browser availability.
- Version text partially covered by map list panel (ORCH maplist note):
  1:1 Java behavior — arc Dialog.java has NO dim/backdrop (isModal only
  blocks input; checked arc mirror L229 + dialog.ts L112-121 same) —
  floating panel over the logo overlay covers the version text only where
  they overlap, exactly like Java. No fix.
