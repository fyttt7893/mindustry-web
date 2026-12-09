# W15-B1 PROGRESS — mobile touch-mode E2E (items 18+19 evidence)

## Plan
1. Open localhost:3000/?device=mobile @ 412x915, screenshot menu (W15-B1-01-menu.png), VLM check scaling.
2. Enter game via taps (Play → Custom Game → map → Play), screenshot HUD (W15-B1-02-ingame.png).
3. Buildability test: probe build bar coords via eval, tap, screenshots 03 (category open), 04 (ghost).
4. Diagnose tap registration: __game Vars.mobile? input state? hit(x,y,true)? synthetic TouchEvent probe.
5. Extra: camera zoom, paused menu, tech tree mobile layout.
6. Write W15-B1.md (max 60 lines), close session.

## Log
- [00] Created progress file. Next: open browser session W15-B1, viewport 412x915.
- [01] Dev server was DEAD (OOM-killed pid 8352 ~05:39, dmesg trace; dev.log mtime 05:39). RECOVERED:
  started `bun run dev` in background at 06:16, HTTP 200 confirmed. NOTED: transient module-not-found
  for '@/game/arc/graphics/cursor' in old log; file exists on disk (Dec 4), compile OK now.
- Next: open mobile page @412x915, screenshot menu.
- [02] Menu @412x915 BOOT OK (18.9s load). __mindustryMobile__=true, Scl=1 (dpr=1 headless).
  Menu buttons = MobileButton 120x120 in 2-col grid (Campaign 81,204 / Load 211,204 / Custom 81,333 /
  Join 211,333 / Editor 81,462 / Settings 211,462 / Mods 81,591 / Quit 211,591). VLM: GOOD scaling,
  no clipping, matches mobile menu (release build 159.7 label). ITEM 18 menu-scaling: PASS so far.
  NOTE: first screenshot was pre-boot loading screen (boot takes ~19s after server restart; wait longer!).
- Next: tap Custom Game (141,393) via agent-browser tap.
- [03] agent-browser tooling findings: `tap` = DOM-selector tap (no coords). Coordinate input =
  `mouse move x y` + `mouse down/up`. `set device "iPhone 14"` enables REAL touch events but only
  after next navigation. Input layer = POINTER EVENTS (arc/input/input.ts L602-613: pointerdown/
  move/up on canvas → TouchDown/TouchDragged/TouchUp queue; mouse produces pointer events too, so
  mouse taps SHOULD drive mobileinput like Java SDL mouse).
- [04] BLOCKER 06:21: boot now fails — concurrent F8 edit `world/blocks/apply.ts` references
  undefined `overlayFloorCanPlaceOn` (HMR reload loop, 892→1338 blocks then crash). Polling for fix.
- [05] apply.ts overlayFloorCanPlaceOn: FALSE ALARM — stale HMR chunk during F8 mid-edit; tsc clean,
  definition+usage both top-level. Dev server OOM-killed 3x total (next-server 1.5-1.6GB + 2 chromes
  with game renderers 300-580MB on 4GB box). Each restart costs ~20s boot. Proceeding with ONE-burst E2E.
- [06] E2E FLOW VERIFIED (pre-HMR): mouse tap Custom Game(141,393) → CustomGameDialog opens (map
  cards = TextButton 200x254 @101,105 first) → tap card center (201,232) → MapPlayDialog opens
  (gamemode buttons, Play @209,694 210x64, center 314,726; Back @-7,694 — NOTE dialog 446 wide on
  412 screen = M2 layout issue: Back starts -7px offscreen, Play ends 7px offscreen) → tap Play →
  state playing=true. THEN a concurrent agent's Fast Refresh (HMR) reset state back to menu mid-game
  ("rebuilding" + deleted-module warnings in console). Item 15 flow WORKS on mobile. Mouse events DO
  register in mobile mode (SDL-like bridge OK — item 19 not a global input failure at menu level).
