# W11-D5 Progress — Browser Evidence Sweep (round-5 complaints)

## Task
Evidence capture of the CURRENT (BEFORE-fix) state of all 7 round-5 complaint screens.
Browser allowed, short sessions, session id `w11d5`. NO source edits.

## Ownership
- READ-ONLY: everything. WRITE: only this file, `agent-ctx/W11-D5-*.png`, `agent-ctx/W11-D5.md`.

## Deliverables
- Screenshots: main menu, planet select (Serpulo/Erekir/hover/rotate/zoom), tech tree (3 shots),
  The Onset (10s, 60s, world proc tap), ducts, plasma bore, construction timing.
- Console error log capture.
- `agent-ctx/W11-D5.md`: prioritized defect list mapped to 7 complaints + coords + vanilla expectations.

## Milestones
- [T0] Brief read. Prior sweep W10-D1-PROGRESS.md read — reuse: scene-walk probe (tmp/w10d1-probe.js),
  world probe (tmp/w10d1-world.js), VLM verification (skills/VLM, glm-4.6v, base64), HMR-crash caveat.
  Menu buttons (1024x576 vp): Play(211,95) Database(211,165) Editor(211,235) Mods(211,305) Settings(211,375) Quit(211,445).
  World processors on Onset at tiles x=299..301 y=127. Player core ~(276,107). dev.log OK (GET / 200).

- [SESSION 1, vp 1280x800] DONE (menu + planet select + tech tree 3a):
  * 1-menu.png: main menu, buttons Play(243,225)…Quit(243,575), discord banner (1238,778).
  * 2a0-firstrun-dialog.png: "Select Starting Campaign" modal (vanilla first-run): Serpulo card (477,356,320²),
    Erekir card (803,356,320²), desc label (640,542), OK(640,760,300x64) DISABLED until a card picked.
  * 2a1-solar-system.png: sun view after OK (planet=sun, mode=look). 2a2 = card picked state.
  * 2a-planet-serpulo.png: Serpulo sector view (planet=serpulo, selected id170 Ground Zero, zoom 1).
  * 2b-planet-erekir.png: Erekir view (planet=erekir, selected=null — matches Java viewPlanet clearing selection).
  * 2c-planet-hover-sector.png: hover at (807,283) → hoverSector=10 "The Onset", canSelect=true,
    hoverLabel text "[accent][[ [white]The Onset[accent] ]" IS set (act() L2127-2152) — works.
  * ROTATION (2d before/during/after): camPos (0.029,0.565,0.825)→(-0.168,0.565,0.808) after 200px right drag
    = azimuth -13.7° — EXACTLY Java formula (cx/9*speed, speed=0.618). No snap-back after release.
    Visual pixel-diff: disk extent 434-890→443-862, centroid stable → planet visibly rotates.
    VERTICAL drag 150px DOWN: polar angle 55.6°→68.4° (+12.75°). Java predicts polar 55.6→40.6 (-15°).
    → VERTICAL DRAG IS SIGN-INVERTED vs Java (arc rotate R(-deg) vs port R(+deg) compensation missing on
    the horiz-axis rotation; port dragged() L849-863: amount=-cy/10 + rotate(horiz,-amount) ≡ Java's
    rotate(horiz,+cy/10) with OPPOSITE axis convention). Complaint #6 CONFIRMED for vertical axis only.
  * ZOOM (2e): wheel down ×8 → zoom 1→2.0 (clamped maxZoom=2, planet smaller on screen = zoom OUT);
    wheel up ×12 → zoom 0.5 (minZoom, planet bigger = zoom IN). Works, clamp 0.5..2 matches Java.
    NOTE: `agent-browser mouse wheel <dy>` — first attempt passed "0 120" (dy=0 dx=120) = no-op; dy only.
  * Tech tree 3a-techtree-full.png (planetRequest=erekir): 152 treeNodes, 15 visible.
    Visible layout data (tmp/w11d5-tt-visible.txt): root core-bastion(0,90); children ABOVE root y=170:
    duct(-856), plasma-bore(-464), turbine-condenser(41), breach(856); BELOW root y=10: core-citadel(-1045),
    tank-fabricator(-575), onset(665), beryllium(1045); onset→aegis(665,-70); beryllium→sand(875,-70),
    water(985,-70); sand→silicon(875,-150); water→ozone(985,-150). Root children split up/down matches
    Java treeLayout() left-half(top)/right-half(bottom) BranchTreeLayout split (ResearchDialog.java L332-358).
  * ResearchDialogImpl fields: transform=true, scaleX=1 — NO wheel zoom implemented (Java scrolled →
    setScale 0.25..1, ResearchDialog.java L157-170) — zoom gap, pan only.
  * Pan attempt → research dialog CLOSED itself (mid-drag; likely Fast Refresh from parallel agents —
    console shows constant "[Fast Refresh] rebuilding"). Campaign dialog then in broken state
    (isShown=true but buttons not visible).
  * RELOAD → BOOT FAILED: `ReferenceError: beamDrillCanPlaceOn is not defined` (W11-A4 mid-edit,
    apply.ts beam-drill). Black screen. Will retry after agents settle.
  * Console session 1: NO errors/warnings from game code except the transient boot failure above.
    (dump: tmp/w11d5-console-s1.txt — only [debug] known-gaps list, boot logs, HMR noise.)

