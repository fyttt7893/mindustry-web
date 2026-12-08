# W11-V1 Progress — FINAL E2E verification (round-5 golden path)

## Task
Browser-only full E2E of all 7 round-5 complaints. Session `w11v1`, SHORT bursts
(≤20 actions each, quit between bursts — box OOM-killed server 4×). No source edits.

## Ownership
- READ: everything. WRITE: only this file, `agent-ctx/W11-V1-*.png`, `agent-ctx/W11-V1.md`.

## Plan (3 bursts + sweep)
- BURST 1: boot console check, menu shot, campaign→planet select (Erekir 3D planet:
  terrain/atmosphere/grid), horiz+vert drag directions, zoom, sector hover, launch Onset.
- BURST 2: Onset gameplay — tutorial/objectives HUD+markers (A7d parallel), mine beryllium,
  ducts, plasma bore, building construct (site+time+beam+anim), deconstruct (reverse+refund),
  world proc tap (editor), turret + firing FX.
- BURST 3: tech tree — orientation, lines, locked colors, wheel zoom, research click.
- Console sweep each burst; dev.log tail; verdict table → W11-V1.md.

## Known coordinates (from D5 @1280x800)
- Menu: Play(243,225) Database(243,315) Editor… Quit(243,575).
- First-run modal (if fresh): Serpulo card (477,356,320²), Erekir card (803,356), OK(640,760).
- Planet hover The Onset ~(807,283). World processors tiles x=299..301 y=127; core ~(276,107).
- Wheel: pass dy only. agent-browser mouse drag: use drag command.

## Milestones
- [T0 16:57] Brief + D5 progress read. dev.log OK (GET / 200). Server UP. Starting BURST 1.
- [B1a 16:57-17:00] Boot OK (21s load, 0 console errors; only known-gaps debug list + Fast Refresh
  noise from parallel agents). Menu → Play(243,225) → submenu Campaign(480,226) → first-run modal:
  picked Erekir card(803,356) + OK(640,760) → planet=erekir, mode=look, The Onset info panel shown.
  Shot 01-05. VLM 05: Erekir view shows planet as TINY ~20px dot + orbit line — NOT the close-up
  vanilla sector view (planet should fill ~40% screen). camPos dist 4.07. UNRESOLVED — need better
  look after Erekir tab click (was possibly solar-system backdrop still animating).
- [B1b 17:01] Fast Refresh from parallel agents nuked page mid-probe (0 canvases, __game gone).
  Reload → about:blank; reopened OK. THEN: CDP Input/Screenshot Internal error (4 browser sessions
  alive: w11d5c w11a8c w11v1 w11a6c — box overload). Closed w11v1, retried open → ERR_CONNECTION_REFUSED:
  DEV SERVER DEAD (OOM #5, no next/bun process, nothing on :3000, mem now 2GB free).
- [B1c 17:04] RESTARTED dev server detached (nohup bun run dev — same package script; was dead,
  verification impossible otherwise). Server UP, compiling. Resuming BURST 1 from menu.
