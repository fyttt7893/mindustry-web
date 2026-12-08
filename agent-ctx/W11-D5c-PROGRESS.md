# W11-D5c Progress — Evidence sweep 3 (batch 3, mid-flight)

## Task
Browser evidence capture of mid/post-fix state (3D planet, tutorial, ducts, bore FX,
construction sites, tech tree verify). Session id `w11d5c`. Bursts ≤20 actions,
browser CLOSED between bursts. NO source edits.

## Ownership
- READ-ONLY: everything. WRITE: only this file, `agent-ctx/W11-D5c-*.png`, `agent-ctx/W11-D5c.md`.

## Reused coords (from W11-D5-PROGRESS.md, vp 1280x800)
- Menu: Play(243,225) … Quit(243,575). First-run dialog: Serpulo card(477,356,320²),
  Erekir card(803,356,320²), OK(640,760,300x64).
- Onset: world procs x=299..301 y=127; player core ~(276,107).
- Vertical-drag baseline BEFORE fix (D5 session 1): drag 150px DOWN → polar 55.6°→68.4° (+12.75°);
  Java predicts 55.6→40.6 (−15°) → sign-inverted. NOW RE-MEASURE post-A6b.
- Wheel zoom baseline: wheel dy only (dx ignored); zoom clamp 0.5..2 (planet select), tech tree 0.25..1.

## Milestones
- [16:25 UTC] Brief + D5/D5b progress read. dev.log GET / 200 — server healthy.
- [16:26 UTC] BURST 1 start. Boot OK (~25s, __game true, 0 console errors, 0 page errors).
  1-menu.png + 2a-afterplay.png captured. Play button verified abs center (243,225) via scene walk.
  First Play click: submenu had 0 children (Fast Refresh reset — console shows constant rebuilding).
  Second Play click OK: submenu 4 buttons (campaign/join/custom/load).
- [16:29 UTC] TAB WEDGE #1 (CDP Internal error) → replaced by blank tab; reopened.
- [16:32 UTC] Synthetic canvas PointerEvent dispatch → PAGE WEDGE #2. ABANDONED synthetic events;
  CDP mouse commands only.
- [16:33 UTC] DEV SERVER DOWN (curl 000, OOM-killed again — mem freed to 2.5GB).
  Browser CLOSED. Retrying after 60s per protocol.
