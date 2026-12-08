# W10 Wave Shared Brief (round-4 user feedback)

## Project state
- Mindustry v159.7 1:1 browser port. Next.js 16 + React 19, ALL game code is client-side TS under `src/game/**` (arc/ = engine, mindustry/ = game). Only user-visible route: `/` (src/app/page.tsx mounts the game).
- W9 completed: fonts, bundle keys, minimap, tech tree, building, auto-shoot, styles, map generators, campaign dialog — see `agent-ctx/W9-SUMMARY.md`. Master gap table: `agent-ctx/W9-D2.md` (READ IT for the big picture).

## Round-4 user complaints (this wave's priority)
1. Cannot click ore to mine with player unit.
2. Tech-tree connection lines look wrong.
3. Locked (un-researched) blocks still shown in build menu and placeable — must be hidden/unbuildable in campaign (custom games stay all-unlocked).
4. World processor (logic block) not done.
5. Large amounts of Java still unported (gap table G4-G17, V1-V9).

## Java reference (re-cloned, verified)
- Mindustry v159.7: `/home/z/mindustry-ref/mindustry/core/src/mindustry/**`
- Arc engine: `/home/z/mindustry-ref/arc/arc-core/src/arc/**`
- Vanilla msav maps: `/home/z/mindustry-ref/mindustry/core/assets/maps/{default,erekir,serpulo}/*.msav`
- Project extracted assets: `/home/z/my-project/public/assets/**`

## Ground rules (MANDATORY)
- Dev server is ALREADY RUNNING on :3000. NEVER restart it, never run `next build`, never `bun run dev`. Do not touch `dev.log` handling; you may READ `tail -50 /home/z/my-project/dev.log`.
- Game code is 100% client-side; never import server-only modules into src/game.
- TypeScript strict, ESLint must pass: run `bun run lint` AT MOST twice (once mid, once final) — it is slow; 11 parallel agents share this box.
- NO test files. NO new npm packages without checking package.json first.
- Keep edits inside your ownership matrix (below). If you need a change in a file you don't own, note it in your report — do NOT edit it.
- 1:1 standard: every ported behavior cites Java source as `// Java: <File>.java L<line>` comments; visual output must match the Java original at the same game state (reference screenshots: `agent-ctx/evidence-orig-*.png`, `orig-ref-*.jpg`).

## Progress-record protocol (user-mandated; prevents lost work on session limits)
1. FIRST ACTION: create `/home/z/my-project/agent-ctx/W10-<ID>-PROGRESS.md` with your task summary + file ownership. Append a dated milestone entry after EVERY coherent unit of work (files read, findings, edits made, verification done).
2. Keep each milestone short (3-8 lines). Include exact file paths + line ranges you changed.
3. If the task is too large to finish: finish the current coherent sub-slice, lint it, then write a `## Remaining work` section in the progress file detailed enough for a follow-up agent to resume WITHOUT re-reading everything (exact Java refs, exact files/lines, gotchas). Then write your report. Follow-up agents WILL be dispatched to finish remaining work.
4. Final deliverable: `/home/z/my-project/agent-ctx/W10-<ID>.md` report with sections: `## What changed` (files + approx LOC), `## Java citations`, `## Self-check` (lint result, static reasoning why behavior is now 1:1), `## Remaining`.

## Browser policy (memory is tight: 4GB box)
- ONLY agents explicitly told "BROWSER ALLOWED" may use agent-browser. Everyone else: static verification only (code reading + reasoning). A dedicated verification pass runs after fixes land.
- BROWSER agents: use your own agent-browser session id (e.g. `w10d1`), keep sessions SHORT, quit browser as soon as screenshots are captured. Never leave browsers open.

## File ownership matrix (batch 1)
| Agent | Owns (edit rights) |
|---|---|
| W10-A1 mining | `mindustry/input/inputhandler.ts`, `mindustry/input/*.ts` |
| W10-A2 tech lines | `mindustry/ui/dialogs-techtree.ts` |
| W10-A3 tech lock | `mindustry/game/research.ts`, `mindustry/ui/hud.ts`, `mindustry/world/block.ts` |
| W10-A4a world processor | `mindustry/logic/**`, logic defs in `content/blocks.ts`, map-gen worldProcessor placement |
| W10-B1 heat | new `mindustry/world/blocks/heat.ts` + heat defs in `content/blocks.ts` (heat rows only) |
| W10-C1 shields | new `mindustry/world/blocks/defense.ts` + defense defs in `content/blocks.ts` (defense rows only) |
| W10-R1/R2/R5/R6, W10-D1 | REPORT ONLY (no source edits) |

Conflicts in `content/blocks.ts` (A4a logic rows / B1 heat rows / C1 defense rows): each agent edits ONLY its own rows — never reformat or reorder unrelated rows. If a shared helper is needed, put it in a NEW file you own instead of editing a shared one.

## Useful commands
- Lint: `cd /home/z/my-project && bun run lint` (max twice)
- Find Java: `rg -n "pattern" /home/z/mindustry-ref/mindustry/core/src/mindustry`
- Game entry chain: src/app/page.tsx → src/game/boot/launcher.ts → src/game/mindustry/** ; global handle `__game` on window.
- Dev log (read-only): `tail -50 /home/z/my-project/dev.log`

## Known pitfalls from previous waves
- Fast Refresh mid-game can black-screen (dev-only artifact; reload page to recover).
- Font glyph rendering was fixed in W9 (integer rounding) — do not regress `arc/graphics/font.ts`.
- Pointer IDs: mouse is pinned to pointer 0 by arc port; do not re-introduce the pointer-recycling bug (W9-A1).
- `content.blocks` iteration order matters for build menu categories — do not reorder.

---

## BATCH 2 addendum (status + ownership)

### Batch-1 outcome (context for batch 2)
- LANDED: A1 mining input (+beam via overlay), A2 tech lines, A3 tech-lock gating (build bar + planet filter). B1 heat.ts (34KB, UNWIRED), C1 defense.ts (60KB, wired into blocks.ts L188), A4a env-binding.ts (27KB, wired via logicblocks) — all three hit session limits mid-work; batch-2 agents finish them.
- BOOT FIX (orchestrator): env-binding.ts `tilesize: world.tilesize` was a top-level read inside an import cycle → TDZ boot crash. Fixed with a getter. DO NOT reintroduce eager top-level reads of cyclically-imported bindings (world, content, UI, Groups, control). `dialogs-logic.ts` was never created (A4a ran out of session).
- D1 evidence: The Onset has 5 pre-placed world-processors at tiles (299,127),(300,127),(301,127),(280,208),(281,208). Post-A3 build bar in The Onset shows only core-bastion (effect category) — believed 1:1 (vanilla Onset starts with only the core; hand-mining beryllium is the intended start). Mining/lines/lock complaints all confirmed pre-fix.

### Batch-2 ownership matrix
| Agent | Owns (edit rights) |
|---|---|
| W10-A4a-R2 world processor | `mindustry/logic/**`, `world/blocks/logicblocks.ts`, NEW `ui/dialogs-logic.ts`, `ui/blockconfig.ts` (pencil hook only) |
| W10-B1-R2 heat wiring | `world/blocks/heat.ts`, heat rows in `content/blocks.ts` |
| W10-C1-R2 defense wiring | `world/blocks/defense.ts`, defense rows in `content/blocks.ts` |
| W10-F1 input HIGH fixes | `arc/input/input.ts`, `mindustry/input/inputhandler.ts`, `ui/hud.ts` (space handler + keybind section only) |
| W10-F2 research data fixes | graph data file (see brief), `game/research.ts`, `ui/dialogs-techtree.ts` |
| W10-F3 editor/schematic fixes | `ui/dialogs-editor.ts`, `ui/dialogs-schematics.ts` |
| W10-F4 unit entity fixes | `entities/unit.ts`, `entities/damage.ts`, `world/blocks/turrets.ts`, `content/statuses.ts`, NEW `logic/predict.ts` (or util) |
| W10-B2 payloads | NEW `world/blocks/payloads.ts`, payload rows in `content/blocks.ts` |
| W10-B3 erekir power/transport | NEW `world/blocks/` power/transport additions, respective rows in `content/blocks.ts` |
| W10-C2 weather+fires | NEW `type/weather.ts` runtime / `entities/fires.ts` / `entities/puddles.ts`, `entities/bullets.ts` (fire hooks + Erekir 0.75× rebalance only) |
| W10-C3 physics | NEW `async/physics.ts` or `entities/physics.ts`, hooks noted in report (world loop files unowned → report exact insertions) |
| W10-C4 AI batch 1 | NEW `ai/*.ts` files only; exact unit.ts insertion points go in the report |
| W10-D2 DrawParts | NEW `graphics/drawparts.ts`, `content/units.ts` (parts data), `graphics/unitrenderer.ts` |
| W10-D3 drawers | NEW/`world/blocks/drawers.ts`, drawer wiring in `content/blocks.ts` rows it owns |
| W10-R3, W10-R4 | REPORT ONLY |
Cross-file one-liners outside your ownership: DO NOT EDIT — write the exact patch in your report; the orchestrator applies them.
`content/blocks.ts` shared-row discipline: A4a-R2 (logic rows) / B1-R2 (heat rows) / C1-R2 (defense rows) / B2 (payload rows) / B3 (power/transport rows) / D3 (drawer rows) — edit only your rows, no reformatting of others.

---

## BATCH 3 addendum

### Batch-2 outcome
LANDED: A4a-R2 (world processor + dialogs-logic.ts 443L), B1-R2 (heat wired, 18 rows), C1-R2 (defense verified+fixed), F1 (input HIGHs H1/H2/H3+M2/M6/M7+keybinds), F2 (8 parent edges+toasts), F3 (editor/schematics 7/7), B2 (payloads 2106L), B3 (impact reactor/diode/stack conveyor/mass driver), C3 (physics.ts), C4 (AI batch 1, 11 files), D2 (DrawParts 778L + 10 sites). FAILED-but-mostly-landed: F4 (predict.ts written, unit.ts work pending), C2 (weather/fires/puddles written, bullets.ts hooks pending, 4 type errors), D3 (drawers.ts 1580L + 43 rows wired, verification pending).
Orchestrator applied: C3 launcher.ts physics call; C4 unit.ts+waves.ts AI wiring; R3 back-icon (BaseDialog.backIcon hook + ui.ts assignment + widened Table.button overloads); A4a-R2's tileTapped patch was already covered by F1's M2 rewrite.

### Current known type errors (bunx tsc --noEmit, src/ only) — batch-3 agents MUST clear their own files' errors
- bullets.ts 822/1447/2224/2773, weather.ts 466, puddles.ts 264/310 → W10-C2-R2
- defense.ts ×8 (TextureRegionLike casts, override modifier, setZero, arg count) → W10-F6
- generators.ts 931/991 (liquidDrop on Block) → W10-F5
- inputhandler.ts 1874/1875 (Block|null) → W10-G17
- dialogs-techtree.ts 66 (Item import)/576/1061, dialogs.ts 988, hud.ts 2292, widgets.ts 2608, suicide-ai.ts 102 (Vec2.setLength) → W10-F6 (suicide-ai → C4b if F6 busy)

### Batch-3 ownership matrix
| Agent | Owns |
|---|---|
| W10-F4-R2 unit entity | `entities/unit.ts`, `entities/damage.ts`, `world/blocks/turrets.ts`, `content/statuses.ts`, `entities/predict.ts` |
| W10-C2-R2 weather/fires | `type/weather.ts`, `entities/fires.ts`, `entities/puddles.ts`, `entities/bullets.ts` |
| W10-D3-R2 drawers | `world/blocks/drawers.ts` + its `content/blocks.ts` rows |
| W10-F5 generator bugs | `gen/generators.ts`, `world/tile.ts` |
| W10-F6 UI stabilizer | `world/blocks/defense.ts` (type fixes), `arc/scene/widgets.ts` L2608, `ui/hud.ts` L2292 + minimap indicators, `ui/dialogs-techtree.ts` type fixes, `ui/dialogs.ts` L988, `ui/blockconfig.ts` (source/router dispatch), hover display names |
| W10-G17 schematic placement | `input/inputhandler.ts` (+ its 2 type errors + B2's unit pickup hooks), `ui/dialogs-schematics.ts` |
| W10-C4b AI batch 2 | `ai/**` NEW files; unit.ts diffs in report only |
| W10-A4b logic editor polish | `ui/dialogs-logic.ts` |
C4's ai/index.ts registry is LIVE (waves spawn through it now). Do not break it.
