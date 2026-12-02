# W10-G17 Progress — schematic placement (gap G17) + input fixes

Task: close G17 — selecting a schematic must PLACE it in-world (port Java
`InputHandler.useSchematic` / `Schematics.toPlans` / DesktopInput placement loop +
`selectSchematics` drag-select), wire the in-game schematics dialog path, apply B2's
player-unit pickup hooks, fix 2 inputhandler.ts type errors.

Ownership: `mindustry/input/inputhandler.ts`, `ui/dialogs-schematics.ts`.
Read-only: payloads.ts, game/logic.ts, world/building.ts.

## Milestones

- [ ] Read shared brief + R5 §C + B2 follow-up #2 + F3 report.
- [ ] Survey inputhandler.ts structure (BuildPlan, pickBlockAt type errors, tileTapped).
- [] Survey dialogs-schematics.ts in-game card-click branch.
- [] Read Java: InputHandler.java useSchematic/isUsingSchematic/showSchematicSave,
      DesktopInput.java L529-537/L596-702/selectSchematics L768-788/flipPlans,
      Schematics.java toPlans L294-302 + create, SchematicsDialog.java L123-130/L189-198.
- [] Implement useSchematic/toPlans/selectPlans + hover/rotate/flip/place/deselect in inputhandler.ts.
- [] Implement drag-select schematic creation + clipboard copy (selectSchematics).
- [] Wire dialogs-schematics.ts card click in-game → useSchematic + hide; chat-key confirm.
- [] Apply B2 payload pickup hooks in tileTapped.
- [] Fix inputhandler.ts L1874/1875 type errors.
- [] Lint (max 2 runs). Write W10-G17.md report.
