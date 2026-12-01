# W9 Wave — Orchestrator Summary (2026-12-01)

17-task wave (10 fix + 4 review + 3 investigation; several tasks needed split re-dispatches
per user's instruction — 30+ subagent sessions total). All user-reported complaints from
this wave are fixed and E2E-verified unless listed under Remaining.

## User complaints → status (all E2E-verified in browser)
| Complaint | Status | Report |
|---|---|---|
| Font rendering (menu release text, campaign, planet hover, minimap coords, FPS/mem) | FIXED — systemic root cause: 1026/2318 glyphs drawn at fractional positions (Java FontCache.addGlyph integer rounding was missing); + VLM false-alarm on Java-faithful 73%-alpha outline text over starfield | W9-D3.md |
| "0_xxx, 1_xxx" block names/costs | FIXED — content.ts localizedName built keys as `${numericEnum}_${name}`; now Java `item.copper.name` format (UnlockableContent.java L90) | W9-A5.md |
| Minimap not clickable | FIXED — click pan / drag / scroll zoom / fullscreen map / WASD re-attach, exact Java formulas verified | W9-A3.md |
| Tech tree missing | BUILT — 375-node graph (research.ts), costs verified 1:1 vs Java, persistence, objectives; TechTreeDialog UI with locked/researched states wired to campaign + in-game buttons | W9-T1.md, W9-T2.md |
| Cannot build in game | FIXED — pointer-ID recycling unpinned the mouse (arc pins mouse to pointer 0); ghost + line placement + right-click cancel + ESC | W9-A1.md |
| No build-hover hint | FIXED — info box 1:1 (keyCombo, costs with live amounts, capacity bar, world-hover displayables) | W9-A2.md |
| Player auto-shooting | FIXED — shooting polled inside HUD-guarded block could never release; now DesktopInput playerShooting state model; 60s idle = zero bullets verified | W9-A1.md, W9-R4.md |
| "?" opens wrong UI | FIXED — BlockInfoEvent → ContentInfoDialog for the selected block | W9-A2.md |
| Buttons without borders (exit confirm etc.) | FIXED — Styles 1:1 vs Styles.java; + TextField underline bug (shared-style mutation); transparent dialog shell confirmed Java-faithful | W9-A6.md |
| Map rendering (Erekir vents etc.) | FIXED — vents 1:1 (SteamVent.java, steam fx), Erekir terrain/z-layering/tall trees/props; generators rewritten 1:1 (Serpulo+Erekir) | W9-A8.md, W9-R3.md |
| Load animation wrong | FIXED — LoadRenderer re-audited line-by-line (invisible layout rows, map-load overlay 1:1, WarningBar claims disproven) | W9-A7.md |
| Campaign dialog (choose planet, "erekir", planet render/rotation) | FIXED — flow 1:1 (sun behind select modal per PlanetDialog L189), sector grid + gold ring + hover labels + info panel, drag rotation, scroll zoom, sector launch works on both planets | W9-A4a.md, W9-A4b.md |

## Review-track findings (W9-R1/R2/R4)
- R1: Button.fire() event-pool bug fixed (+ proper no-arg overload), Stack touchable
  childrenOnly (was swallowing clicks — settings slider now draggable), modal layering audited.
- R2: world/building.ts + block.ts audited; power auto-link, refunds, rotation, config
  tags fixed; drill→conveyor→core production E2E verified.
- R4: player flyer half-speed bug (strafe penalty), AI stand-off/retreat behavior 1:1,
  dead-unit continuous bullets expire, bullet tile-hit snapping. Remaining: target leading
  (Predict.intercept), BlockFlag targeting priorities.

## Investigation results (W9-D1/D2)
- D1: full current-state sweep — 10/12 complaints verified fixed; pause menu borders OK.
- D2: master gap table — ~240/713 Java classes (34%) still unported (payloads, heat,
  shields, DrawParts, fog, weather, physics, net/mod, editor secondaries); W10 plan:
  verify-first batch → "erekir playable" → combat/world → visuals.

## Notes for next wave
- logic.play() applies loadout on ALL campaign sectors (Java skips when preset lacks
  addStartingItems) — only matters once multi-sector campaign progression lands.
- Fast Refresh (dev) can black-screen mid-game (renderer not re-attached to new canvas) —
  dev-env only; W8 singleton guard hardening candidate.
- Dev server was OOM-killed twice by parallel agent browsers (4GB box) — keep ≤2 agents
  with browsers, or short sessions.
- Java reference re-cloned: /home/z/mindustry-ref/mindustry (v159.7) + /home/z/mindustry-ref/arc.

## Verified-by
`bun run lint` clean; dev.log clean; golden-path E2E: menu → campaign planet view
(rotation/zoom verified) → The Onset launch (vents + Erekir terrain + pre-placed blocks)
→ build ghost → placement → completed building; core loadout confirmed (200 copper per
rules.loadout); zero console errors across the final sessions.
