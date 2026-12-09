# W14-R4 PROGRESS — Mobile-readiness audit (REPORT ONLY, NO EDITS)

Task ID: W14-R4. Review agent. Ownership: desktop-bias audit of existing
`src/game/mindustry` + `src/game/arc`, Java mobile-branching truth catalog,
gap analysis vs W14-M1/M2 plans, risk register. Deliverable: W14-R4.md.

## Plan
1. Desktop-bias census (mousemove/hover, right-click, wheel, keyboard-only, hit targets, cursor, pointer-events) in src/game/**.
2. rg "mobile" in /home/z/mindustry-ref/mindustry/core/src/mindustry → authoritative Java mobile-branch list.
3. Gap analysis M1 brief (MobileInput port) + M2 brief (UI gating) vs Java truth.
4. Risk register (event double-handling, passive listeners, vars.mobile init timing).
5. Write W14-R4.md with 4 tables + prioritized follow-up tasks.

## Milestones
- [t0] Progress file created. Starting Task 1 (desktop-bias census).

- [t1] Task 1 partial: arc input layer read (WebInput: pointer-events unified, mouse pinned to pointer 0, touch pointers start at 1; `touch-action:none` present on canvas in src/app/page.tsx L56; wheel listener passive:false; contextmenu prevented; setPointerCapture per pointer). mouseMoved only emitted for primary non-touching pointer = no hover on touch (matches Java). No viewport meta in layout.tsx (mobile browser page zoom/scroll possible — but touch-action none + fixed inset-0 canvas mitigates). Vars.mobile set at module-init (vars.ts L259, matchMedia pointer:coarse, no URL override yet).
- [t1] Census greps done: mouseRight handlers (inputhandler L614/1137/1170/1299/1321, hud.ts minimap pan L387-602, dialogs-editor, dialogs-schematics searchField right-click), keyTap keyboard shortcuts (M/N/J/F6/F5/E/Q/Z/X/F/Enter/Space/Esc/C/Comma/Period/F1/T), wheel zoom (inputhandler scroll listener + minimap + techtree + campaign + editor MapView), cursor state machine (inputhandler L833-970 + widgets hand/ibeam), tooltips + hovered-only paths (hud menuHoverBlock L2250, PlacementFragment.hovered() L2144, techtree hoverNode, schematics card isOver, dialogs isOver toggles).

- [t2] Task 2 done: Java mobile-branch catalog from 149 `mobile` matches across 61 files (all read/categorized into T2 of report). Key sources: MobileInput.java (full read), InputHandler.java add()/iterateLine/playerSelectRange, HudFragment mobile sections, SettingsMenuDialog, ResearchDialog, MenuFragment.buildMobile, arc Scl.java + Scene.java + GestureDetector.java + InputMultiplexer.java (from agent-ctx/tmp/d4-ref arc copy — /home/z/mindustry-ref/arc does NOT exist, only mindustry/; brief path wrong).
- [t3] Task 3 done: 22 missed items vs M1/M2 plan (3 blockers: GestureDetector port missing, Scl density scaling missing, on-screen keyboard bridge missing; + 6 H items: placement confirm UI, long-press shooting/payload/command-rect, double-tap possession, mobile buttons row, buildMobile menu, ResearchDialog tap-select; + 13 M/L).
- [t4] Task 4 done: 10-entry risk register. TOP: R1 stuck-mouseLeft on touch (exists TODAY in arc/input/input.ts drain L731-744 — touch down adds mouseLeft key state, release only for pointer 0) — blocker, must land before M1 merges.
- [t5] Deliverable written: agent-ctx/W14-R4.md (4 tables + 10 dispatch-ready follow-up tasks W15-M0..M5). NO SOURCE EDITS. COMPLETE.
