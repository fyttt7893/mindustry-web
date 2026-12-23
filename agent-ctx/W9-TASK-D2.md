# W9-D2 — Un-ported 1:1 master audit (Task ID: W9-D2)

Read W9-SHARED-BRIEF.md first. You are agent 16 of 17 (investigation track — NO code edits, report only).

MISSION: Refresh the master "not yet 1:1 ported" table (user suspects many files incomplete). Prior: agent-ctx/W8-I3.md has the W8 master table (64 block-behavior gaps etc.). Update and extend it: scan the TS tree for stubs/TODO/not-implemented markers, then diff the module inventory against the Java tree.

OWNED FILES: none (report only)

STEPS:
1. Inventory: list every .ts under src/game/{arc,mindustry} with line counts (rg --files + wc). 
2. Marker scan: rg -n "TODO|FIXME|not ported|not implemented|stub|unsupported|placeholder|W8|W7" src/game --glob '*.ts' — classify each hit (real gap vs comment noise).
3. Java diff: for each mindustry package in /home/z/mindustry-ref/mindustry/core/src/mindustry/ (input, world, entities, logic, ai, type, ui, graphics, maps, net, core, content, game, io, editor, async, audio, ctype, service, mod), check our port's coverage: files present? key classes present? sizes plausible vs Java?
4. Priority table: for each gap — user-visible impact (crash > gameplay-blocking > visual > polish), effort (S/M/L), suggested task split for the next wave (SMALL tasks per user's instruction).
5. Cross-check with the user's current complaints (fonts, planet, tech tree, build, minimap, borders, map render, load anim) — make sure each maps to a known gap or is already covered by W9 fix tasks.
6. Write agent-ctx/W9-D2.md with the full table.

DELIVERABLES: agent-ctx/W9-D2.md + W9-D2-PROGRESS.md (append EVERY milestone — MANDATORY).
