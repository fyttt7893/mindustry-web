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
