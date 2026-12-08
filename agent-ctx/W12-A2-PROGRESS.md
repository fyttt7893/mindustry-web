# W12-A2 Progress — UI text placement/alignment (fix track, NO browser)

Task: round-6 complaint #3 (positions/layout side): FPS label, tutorial/objective
label, main-menu version string, settings dialog rows — some rows have inline
vertical offset. Fix vs Java 1:1. (Boldness/outline is W12-A1's.)

Ownership:
- src/game/mindustry/ui/dialogs.ts (settings dialog ONLY)
- src/game/mindustry/ui/hud.ts (fps/wave/label sections ONLY — NOT build bar = A8)
- src/game/mindustry/ui/mainmenu.ts (version label ONLY)
- src/game/mindustry/ui/dialogs-messages.ts (tutorial label position ONLY)

## Milestones

- [2026-06-14] Brief read. Progress file created. Starting Java audit of
  HudFragment (fps), SettingsDialog (rows), MainMenu (version), objectives.
