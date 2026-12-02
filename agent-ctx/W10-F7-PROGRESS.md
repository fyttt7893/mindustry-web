# W10-F7 PROGRESS — GameOver dialog + zombie-state fixes (batch 5, fix track)

Task: W10-V1b found that core destruction sets `gameOver=true` but shows NO
defeat UI — game sits in zombie state (wave timer counting, build menu usable,
ESC pause gated on `!gameOver` in hud.ts ~L1005, stale plans survive).

## Ownership (batch 5)
- NEW `src/game/mindustry/ui/dialogs-gameover.ts` (GameOverDialog port)
- Event fire site: `core/state.ts` / `logic/logic.ts` / teams core-death site (surgical one-liners)
- `ui/hud.ts` ESC-gate line if needed
- DO NOT touch: inputhandler.ts placement logic, blocks.ts, unit.ts

## Milestones
- [T0] Read W10-SHARED-BRIEF.md (all addendums, 119L, batches 1-3) + W10-V1b-PROGRESS.md (finding: no defeat dialog after core loss, wave timer counts on, ESC gated on !gameOver, plans:1 stale; restart via UI.paused worked). This file created. Next: read Java GameOverDialog.java + GameState/Logic game-over chain.

## Java chain (verified, v159.7)
- Logic.checkGameState (Logic.java L327-374): playerCores==0 && !gameOver → `state.gameOver = true; Events.fire(new GameOverEvent(waveTeam))` (campaign L331-334; non-campaign non-attack L356-358).
- Control.java L132-137 GameOverEvent handler: `state.stats.wavesLasted = state.wave; Effect.shake(5, 6, cam); Call.gameOver(winner)`.
- Logic.gameOver (Logic.java L433-439): wavesLasted=wave, won=..., **`Time.run(60f * 3f, () -> ui.restart.show(winner))`** — 3-SECOND delayed show (arc Time.run delay is ticks).
- GameOverDialog.java: show(winner) → `state.afterGameOver = true` + Win/LoseEvent; shown → hudfrag.shown=false + rebuild; layout: title (@gameover / sector.lost / gameover.pvp) + @highscore row (control.isHighScore) + stats pane (black3): waves(if rules.waves)/unitsCreated/enemiesDestroyed/built/destroyed/deconstructed + playtime row (needs saves.getCurrent — port gap); buttons: campaign → "@continue" 170x60 (hide + ui.planet.show), else "@menu" 140x60 (hide + logic.reset). NO restart button in Java. StatLabel animates count-up.
- Control.java L731 pause key gated `!(campaign && afterGameOver)` + `!ui.restart.isShown()`; L739 `if(campaign && afterGameOver) state.set(State.paused)` (forced pause); L743 menu key gated `!ui.restart.isShown()`.
- Logic.update L585: wave timer decrements only when `!state.gameOver` (port state.ts L1802 already 1:1).
- Control L123-130 WaveEvent: map highscore tracking (hiscore flag + Map.setHighScore); L119 ResetEvent → hiscore=false.

## Port findings
- Root bug: hud.ts L907-914 listens for game over on **WaveEvent/StateChangeEvent** only — logic.gameOver fires GameOverEvent/Win/Lose, none of which trigger it → showGameOver never called. Dialog impl itself exists (dialogs.ts L1861-1994 GameOverDialogImpl) but is dead code (plus non-Java Restart button, no campaign branch, no highscore, no 3s delay).
- Wave-timer freeze already 1:1 (state.ts gameOver gate). Input blocked once dialog shows (inputhandler hasDialog gates). Modality OK (arc dialog.ts).

## Milestones (cont.)
- [T1] Java chain + port findings mapped (above). Plan: move GameOverDialog to NEW ui/dialogs-gameover.ts (1:1 + Control-chain wiring: GameOverEvent → shake + Time.run(180) → show), dialogs.ts re-exports gameOverDialog/showGameOver; hud.ts: remove dead checkGameOver listener + fix ESC gate to !UI.restart.isShown(); logic.ts: campaign afterGameOver forced-pause line.
- [T2] NEW `src/game/mindustry/ui/dialogs-gameover.ts` (334L): full GameOverDialog port — ctor (@gameover, fillParent, titleTable.remove, shown→hudfrag hide+rebuild, hidden→restore, ResetEvent→hide), showGameOver (afterGameOver=true), rebuild (pvp/campaign/plain title, @highscore row, stats pane w/ 6 StatLabel rows, campaign→Continue 170x60→UI.campaign.show(), else→Menu 140x60→logic.reset+quitToMenu), StatLabel (accent→darkestGray flash + count-up, slowFast interp), sectorDisplayName (rules.sector "planet-id" → SectorPreset.localizedName), + Control-side chain: WaveEvent highscore tracking (Map tags "highscore", Control L123-130), ResetEvent hiscore=false (L119), **GameOverEvent → Effect.shake(5,6) + Time.run(60*3) → showGameOver(winner)** (Control L132-137 + Logic L433-439 incl. the 3s delay).
- [T3] dialogs.ts: removed old dead GameOverDialogImpl block (was L1861-1994, incl. non-Java Restart button) → re-export `export { gameOverDialog, showGameOver } from './dialogs-gameover';` (ui.ts UI.restart import unchanged); dropped now-unused Events/Time imports; header comment updated.
- [T4] hud.ts: removed dead checkGameOver listener (L906-914, listened on WaveEvent/StateChangeEvent which never fire on game over — ROOT CAUSE) + its showGameOver import + WaveEvent/StateChangeEvent imports; ESC gate L1005 `!state.gameOver` → `!UI.restart.isShown()` (Java Control L743 gate; ESC works during the 3s window + after dialog close, blocked while shown).
- [T5] game/logic.ts: added Control.java L739-741 forced pause — `if (state.isCampaign && state.afterGameOver) state.set(State.paused)` at top of update() (campaign world freezes behind the dialog; custom games keep simulating — Java 1:1).
- [T6] VERIFIED: `bunx tsc --noEmit` → 0 errors in src/ (first run caught missing sectorDisplayName fn — added; agent-ctx/tmp/* errors are pre-existing non-src). `bun run lint` ×2 → clean (exit 0). Dev log shows clean compiles after edits. Cycle-safety audited: dialogs-gameover has no eager top-level reads of cyclic bindings (bundleGet is a hoisted fn declaration; UI/quitToMenu/logic used only in deferred closures; logic imported dynamically like PausedDialog).

## Remaining work / notes for follow-ups
- WinEvent/LoseEvent still fire from logic.gameOver (not GameOverDialog.show like Java) — earlier task contract; timing-only deviation (3s earlier), documented in dialogs-gameover.ts header. research.ts sector-capture depends on WinEvent — do NOT double-fire.
- Playtime stat row (Java L87-92) needs control.saves.getCurrent() — port has no current-save-slot tracking (gap, noted in dialog header).
- "gameover.waiting"/"gameover.disconnect" (net client) + difficulty-guide popup (2+ attempts) omitted — no net.client / no Sector.info.attempts in port.
- Map highscore tags are in-memory only (Java persists via map save for custom maps) — write goes to maps.byName GameMap.tags + state.map.tags mirror.
- Verifier should check: custom game core loss → 3s shake delay → dialog (title "Game Over", 6 stat rows count up, Menu button), HUD hidden, wave timer frozen (already was), build menu/input blocked, ESC blocked while shown; campaign (The Onset) core loss → "Sector The Onset lost!" title, Continue → planet dialog, world paused behind.
