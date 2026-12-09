# W12-D1c Progress — POST-FIX evidence sweep (successor of W12-D1/D1b)

Task: capture POST-orchestrator-patch evidence of every round-6 complaint surface
(dev server http://localhost:3000; patches in: tech-tree elbow, Mat3D planet fix,
icons metrics, viewpos camera (103,46), campaign overrides, applyCampaignOverrides).

D1b coverage (PRE-fix, batch 2): 01-menu, 02/03-settings, 04-06 GZ launch+initial,
07-16 GZ terrain/corners, 17-20 GZ HUD/minimap/processors. Wedged 16:02 on a
for-in eval over the game object — D1c uses SIMPLE expressions only.

D1c plan (fresh POST-fix captures, all W12-D1c-NN-name.png):
1. menu + version text + settings rows close-up (boldness/outline)
2. tech tree serpulo wide + zoomed (elbow lines)
3. planets serpulo + erekir: initial/drag/zoom-extreme (3D spheres now)
4. GZ launch: loading, INITIAL cam (tile 103,46 snow), core area, spawn area,
   minimap, HUD (wave label hidden), pines + static walls
5. Erekir Onset initial; power lasers (enemy beam-nodes outside cam limit rect —
   try zoomout; else player-built node via simple eval; else note)
6. build flow: category → picker → select → ghost (plasma bore dashed lines over
   ore walls) → place → construction
7. cursor computed styles: menu hover / ground / building / ore / placing
8. FPS overlay + tutorial objective label

## Milestones
### 16:25-16:45 — session start + HMR storm
- 01-menu.png (16:27): full menu OK (Play/Database/Editor/Mods/Settings/Quit legible,
  logo + version "release build 159.7 (c9686eb5)" under logo — Java MenuFragment L112
  color logic matches: white [#ffffffba] for official build). 01b version 2x crop.
  01c: bottom-left dark circle with "N" = Next.js dev-tools overlay (NOT game).
  01-menu-reboot.png: after first wedge recovery (viewport glitched to 1280x664,
  reset to 720).
- CURSOR (menu): computed canvas cursor = `url(data:image/png...) 32 32, default`
  (arrow sprite, hotspot 32,32 center) — A5 system LIVE. BUT it does NOT change to
  hand over menu buttons (Play/Settings at (358,220)/(358,500)): stays 492-char arrow
  spec. HandCursorListener is wired in widgets.ts Button ctor but ineffective ->
  likely scene hover/hit-test gap or per-frame stomp. GAP for A5/R4.
- Settings click NO-OP + later Play click WEDGED page (CDP Internal error) — caused
  by concurrent Fast Refresh reboots (HMR storm): batch-3 agents editing live —
  blockrenderer 16:30, dialogs-campaign 16:32, mainmenu 16:35, hud 16:36, drawf 16:36,
  saveio 16:38, logic 16:39, dialogs-messages 16:39, dialogs 16:39, powerblocks 16:40.
  Console: `[warning] Unexpected import of module units.ts/turrets.ts ... deleted by
  an HMR update` (dev-only HMR churn, not game bugs). NO game JS errors at boot.
- 03-campaign-firstrun.png (16:34): "Select Starting Campaign" + Serpulo/Erekir cards
  BOTH render as 3D shaded spheres w/ atmosphere rim (Mat3D fix VERIFIED at card
  level). Back/OK(+check)/TechTree buttons present. Dialog then killed by 16:36 reboot.
- Browser daemon briefly unavailable (os error 11, box load). Waiting for calm window.
