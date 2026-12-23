# W9-D1 Progress Log (investigation sweep — agent 15)

Task: regression sweep of current state after today's parallel fixes (A1-A7, R1, R4, T1, T2).
No code edits. Evidence only.

## Milestones
- [00:00] Read W9-SHARED-BRIEF.md + W8-SUMMARY.md. Starting browser session W9-D1.
- [07:20] Menu verified (01-02): load splash OK (A7 design), menu flat buttons crisp, logo+version present. Minor: version text slightly soft per VLM (known issue). One CDP GPU error after 1st session — recovered with fresh session.
- [07:30] Campaign flow verified (04-07): select dialog (planet cards w/ real textures, description updates on selection, OK disabled->enabled) MATCHES Java PlanetDialog L182-223 (nested BaseDialog on PlanetDialog, sun behind). Planet view: sector grid, Ground Zero selected w/ gold ring, info panel (Threat: Low, objective), Back/Launch/Tech Tree buttons. All GOOD.
- [07:35] Tech Tree verified (08): ResearchDialogImpl opens from planet view — node graph w/ locked(red,padlock)/unlocked(yellow) nodes, Planet Items btn (bundle globalitems), Serpulo title w/ icon, Back + Core Database (bundle database). Matches Java ResearchDialog L75-154. GOOD.
- NEXT: launch Ground Zero, in-game baseline (HUD/minimap/coords), build test, idle 60s, ? + pause menu, console errors.
- [07:50] In-game baseline (09): wave text "Wave 1/10" + "Wave in 3:54" single-line OK; NO false attack banner at start OK; minimap top-right OK; NO resource row at start = CORRECT (Java CoreItemsDisplay only shows items present in core >0); build menu categories vertical right-side = CORRECT (Java PlacementFragment L280 full.bottom().right(), 2-col category grid L717-737); "Copper" hover info box above build panel = A2 working.
- [07:55] Coords label absent = CORRECT (Java settings checkPref position=false default).
- [08:00] Minimap interactive (A3) VERIFIED: left-click opens fullscreen map (W9-D1-10: Minimap title, viewport rect, Back bottom-center = Java L140-154, N compass); right-click pans camera (1032,440 -> 1860,1012); Escape closes.
- [08:05] FINDING: repeated Fast Refresh (parallel agents editing) killed rendering mid-game — screen black (mean brightness 10.6) while game logic still ticks (tick advancing, wave 2). WebGL context NOT lost (isContextLost=false). Old instance renders to detached canvas after remount; new canvas shows partial splash remnant. Dev-env artifact, not gameplay bug, but W8 singleton guard doesn't re-attach renderer to new canvas. Reload page to continue build test.
- NEXT: reload, re-enter Ground Zero fast, build test (conveyor + drill), idle 60s, ? + pause, console errors.
