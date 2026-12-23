# W10-V1b PROGRESS — Session 2 (custom game), continuation of W10-V1

Task: session-2 checklist in a custom game (~15 min budget):
1. build menu all-unlocked + Serpulo planet filter (no Erekir-only blocks)
2. build regression: drill + conveyor → core copper rises
3. micro-processor tap → logic editor dialog
4. schematic placement: in-game dialog → card → ghost mode → stamp/cancel
5. force projector dome
6. waves + AI behavior
7. (if time) Erekir heat chain
8. console errors at session end

Track: VERIFICATION, REPORT ONLY — no source edits. Browser allowed (session
`w10v1b`), short sessions, quit when idle. Outputs:
- `/home/z/my-project/agent-ctx/W10-V1b-NN-*.png` captures
- `/home/z/my-project/agent-ctx/W10-V1b.md` final report

Key API notes carried from W10-V1:
- camera: `__game.renderer.camera` (NOT `__game.camera`); pan via
  `__game.control.input.panning = true` + camera.position.set
- keys: agent-browser keydown does NOT reach game; use
  `window.dispatchEvent(new KeyboardEvent(...))`
- screen pos: project world→screen with renderer camera (W10-V1 scripts)

## Milestones

- [T0] This file created after reading W10-V1-PROGRESS.md. Dev server up (200).
- [B1] Browser trouble at start: first page load booted, then the tab showed
  about:blank twice (daemon "Resource temporarily unavailable" during the
  CPU-heavy 40s boot; a second browser instance appeared). Fixed by closing
  session, pkill chrome, fresh `open`, then LEAVING IT ALONE 150s during
  boot. After that all commands worked. (Note for agents: do not issue
  agent-browser commands during the boot phase; sleep in bash instead.)
- [S2] Menu → Play → Custom Game: dialog shows EXACTLY the 18 vanilla default
  maps (dialogs.ts DEFAULT_MAP_NAMES); "Frozen Forest" NOT offered (it is a
  campaign sector map — matches Java Maps.defaultMapNames 1:1). Picked Fork
  (Survival). 02 dialog, 03 map card → MapPlayDialog (466..776 mode buttons
  + Play). In-game OK; Serpulo planet; waves on; core-foundation at tiles
  (144-147,50-53) with 200 copper; 1818 copper-ore tiles; player camera at
  core. IMPORTANT projection note: cam.project/unproject are yDown while
  input.mouseWorld is y-up; screen→tile = round(mouseWorld/8), zoom 4,
  center (640,288.5). Verified by cursor probes.
- [S2 ITEM1 BUILD MENU] PASS. All 10 categories non-empty (turret18,
  production7, distribution15, liquid12, power15, defense18, crafting18,
  units11, effect11, logic10). ZERO Erekir-only blocks (beam-node,
  turbine-condenser, beam-tower, heat-source, slag-heater, carbide-crucible,
  phase-heater, oxidation-chamber, electric-heater ALL absent). Key Serpulo
  blocks present in correct categories (mechanical-drill/production,
  conveyor/distribution, micro-processor/logic, force-projector/effect, duo,
  power-node, graphite-press, mend-projector). Screenshots 06/07/08/09
  (distribution/production/logic/effect). VLM: icons render, "gray" = the
  unaffordability tint (code comment W8-K1), no missing textures.
- [S2 RUN1 LOST] While probing (drill placement misclicked once at (145,56)
  — that plan DID build a drill), waves 1-3 spawned, enemies attacked and
  DESTROYED the core → gameOver=true. KEY FINDINGS:
  (a) NO defeat dialog/UI at all after core loss (VLM 10: wave timer still
  counting "Wave in 1:44", build menu still usable; ESC pause is gated on
  !gameOver in hud.ts L1005 so the game is stuck in a zombie state).
  (b) playerUnit() became null + playerCores() 0 AFTER core destruction
  (unregisterCore on death). During the run I never confirmed the player
  unit visually — camera had centered on core at begin() (so bestCore()
  worked at begin; respawnAt ran). Enemies: red flying units + projectiles
  (VLM 10) — waves + AI attacking evidenced; "4 Enemies Remaining" HUD.
  (c) plans queue survives gameOver (plans:1 stale).
  Restart via pause dialog (UI.paused.show() → Restart button) worked;
  fresh Fork world wave 1.
