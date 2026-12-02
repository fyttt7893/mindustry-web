# W9-D1 — Gameplay interactive sweep (Task ID: W9-D1)

Read W9-SHARED-BRIEF.md first. You are agent 15 of 17 (investigation track — NO code edits, evidence only).

MISSION: Systematic interactive E2E evidence pass over the CURRENT build, producing precise repro evidence for the fix agents. The user listed: cannot build, no build-hover hint, player auto-shooting, minimap not clickable, "?" wrong UI, exit-confirm buttons borderless, build menu "0_xxx" names. Document each with exact steps, screenshots, console state dumps (__game eval), and (where possible) the responsible code location (read-only analysis).

OWNED FILES: none (agent-ctx evidence files only)

STEPS (agent-browser session W9-D1, 1280x800):
1. Boot → main menu: screenshot; dump all visible labels (probe per brief); note version text look (zoom crop + VLM: crisp or deformed?).
2. Play → Campaign: full evidence of the double-dialog state (root children dump with vis flags), planet card texts (raw names?), OK/Back behavior (hit-test chains per brief lesson), planet dialog sector grid presence.
3. Play → Custom Game → map card → Play: in-game baseline screenshot; wave text; resource bar.
4. Build attempt: click each of the 8-9 category buttons (bottom-right grid starting 1056,624, 46px pitch); for each: does a block list appear? click first block; move to map center; ghost visible? click; placed? Screenshot each state. Dump input state (find the global: __game.Core?.input?.block etc.). Record what control.selectedBlock() returns (eval the PlacementFragment's hasInfoBox inputs).
5. Shooting watch: 60s idle in-game with periodic screenshots (0/20/40/60s) — bullets near player unit? Which unit fires (dump units + their weapons state)?
6. Minimap: click at 3 positions, dump camera position before/after (find camera global).
7. "?": click it, screenshot the opened UI, dump what dialog opened.
8. Pause menu (ESC?) → exit confirm: screenshot button borders; also Settings dialog borders.
9. FPS/mem labels: find them in scene (probe "FPS"), position, live?
10. Write W9-D1.md: per-issue repro + evidence + suspected file/line (read the code read-only to confirm suspects) + cross-task requests. VLM verdicts for key screenshots.

DELIVERABLES: agent-ctx/W9-D1.md + W9-D1-PROGRESS.md (append EVERY milestone — MANDATORY). Evidence W9-D1-*.png.
