# W9-A2 — HUD text fixes (Task ID: W9-A2)

Read W9-SHARED-BRIEF.md first. You are agent 2 of 17.

MISSION: Fix HUD text/widgets:
(a) build-menu hover info box never shows text,
(b) FPS/memory labels broken ("FPS: 0" parked at 0,0 not updating — should be live top-left when enabled),
(c) minimap coordinates text missing below minimap (Java shows hovered tile X,Y),
(d) in-game "?" button opens wrong UI (currently generic database; Java: blockinfo → shows info of currently selected block via BlockInfoEvent → ContentInfoDialog for that block).

OWNED FILES: src/game/mindustry/ui/hud.ts, src/game/mindustry/ui/dialogs-info.ts, src/game/mindustry/ui/icons.ts (only broken icon lookups)

REFERENCE: /home/z/mindustry-ref/mindustry/core/src/mindustry/ui/fragments/{HudFragment,BlockInventoryFragment,PlacementFragment,ChatFragment}.java (hover info box: hasInfoBox + name/cost/keyCombo ~L360-390; '?' → UI.showBlockInfo)

STEPS:
1. Read hud.ts fully (1985 lines; PlacementFragment L1427+, rebuildTopTable L1726+, '?' L1745+).
2. Reproduce with agent-browser (session W9-A2): custom game (Play 243,225 → Custom Game 473,365 → map card 215,217 → Play 748,668). Click build category (1056,624) + block (~1010,578), hover world tiles. hasInfoBox() needs control.selectedBlock() non-null — check what it returns; build-menu selection may not reach it (inputhandler.ts is W9-A1's — cross-task request if wiring needed; make info box work for menuHoverBlock at least).
3. Fix info box: selected block OR menu hover → name + cost list (consume block.localizedName/item.localizedName as-is; localization keys fixed by W9-A5).
4. FPS/mem label: live values (frame counter; performance.memory if available), Java layout position, only when fps/debug setting on (wire settings toggle if present; default off but verify when on).
5. Minimap coords text below minimap (find exact Java format — MinimapRenderer/fragment).
6. "?" button: Events.fire(BlockInfoEvent) → UI shows ContentInfoDialog for input.block (dialogs-info.ts).
7. Screenshot + z-ai vision evidence before/after each. 8. bun run lint (your files only), check dev.log.

DELIVERABLES: agent-ctx/W9-A2.md report + W9-A2-PROGRESS.md (append EVERY milestone — MANDATORY). Evidence W9-A2-*.png.
