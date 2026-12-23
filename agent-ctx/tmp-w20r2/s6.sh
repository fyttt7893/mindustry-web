#!/bin/bash
# W20R-R2c scenario f: SectorCaptureEvent -> capture save exists; gameOver -> save deleted.
cd /home/z/my-project/agent-ctx/tmp-w20r2
source ./lib.sh W20R-R2c
source ./probes.sh
source ./enter.sh
echo "===== S6: capture save + gameOver delete ====="
S=$(state); echo "start=$S"
if [ "$S" = "PLAY" ]; then
  esc; sleep 1
  btn 'Save & Quit' >/dev/null 2>&1 || btn 'Quit' >/dev/null 2>&1; sleep 1
  btn 'OK' >/dev/null 2>&1 || btn 'Confirm' >/dev/null 2>&1; sleep 2
  for i in $(seq 1 8); do sleep 1.5; S=$(state); [ "$S" = "MENU" ] && break; done
fi
enter_gz s6 || { echo "S6-ENTER-FAIL"; exit 3; }
sleep 2
# --- capture: force the win condition (logic.ts L232-239: waves && enemies==0 &&
# winWave>0 && wave>=winWave && !isSpawning -> sectorCapture)
CAP=$(pval '(() => { const g=window.__game; g.state.rules.winWave = g.state.wave; return "winWave="+g.state.rules.winWave; })()')
echo "forced $CAP"
for i in $(seq 1 10); do sleep 1.5; CAPD=$(pval '(() => { const g=window.__game; return JSON.stringify({captured: (window.__game.Core.settings.getBool? window.__game.Core.settings.getBool("sector-captured-serpulo-170",null):null), waves:g.state.rules.waves, gameOver:g.state.gameOver, st: g.state.isPlaying?"PLAY":(g.state.isMenu?"MENU":"other")}); })()'); echo "$CAPD" | rg -q '"captured":"1"' && break; done
echo "capture-state=$CAPD"
sleep 1
pval "$IDBSTART" >/dev/null; sleep 1
IDB=$(pval "$IDBREAD"); echo "IDB-after-capture=$IDB"
echo "$IDB" | rg -q 'sector-serpulo-15' && echo "S6-CAPTURE-SAVE-EXISTS-PASS" || echo "S6-CAPTURE-SAVE-MISSING-FAIL"
shot s6-01-captured
# dismiss any capture dialog if visible
btn 'OK' >/dev/null 2>&1 || true; sleep 0.8
# --- gameOver: kill all player cores -> GameOverEvent -> dialog -> all the way
# back to the MAIN MENU (no new game started) so the delete is observable.
# Campaign GameOverDialog shows "@continue" (dialogs-gameover.ts L227-233:
# hide + UI.campaign.show() — NO reset yet); the delete fires at the eventual
# state.reset (Esc-quit path) where gameOver is still true.
echo "killing cores..."
pval '(() => { const g=window.__game; const T=g.state.rules.defaultTeam; const cs=[...T.cores()];
  cs.forEach(c=>c.kill()); return "killed-"+cs.length; })()'
sleep 3
GO=$(pval '(() => { const g=window.__game; return JSON.stringify({gameOver:g.state.gameOver, st:g.state.isPlaying?"PLAY":(g.state.isMenu?"MENU":"other")}); })()')
echo "after-kill=$GO"
shot s6-02-gameover
# GameOverDialog (campaign): "Continue" -> planet dialog
btn 'Continue' >/dev/null 2>&1 || btn 'OK' >/dev/null 2>&1
sleep 1.5
shot s6-03-planet-after-loss
# planet dialog: Back -> back to the game-over world
btn 'Back' >/dev/null 2>&1
sleep 1.2
# Esc -> pause menu -> Save & Quit (gameOver guard: no save) -> confirm -> menu
esc; sleep 1.2
shot s6-04-pause-after-loss
pmprobe
btn 'Save & Quit' >/dev/null 2>&1 || btn 'Quit' >/dev/null 2>&1; sleep 1
btn 'OK' >/dev/null 2>&1 || btn 'Confirm' >/dev/null 2>&1; sleep 2
for i in $(seq 1 10); do sleep 1.5; S=$(state); [ "$S" = "MENU" ] && break; done
echo "after-menu=$S"
shot s6-05-backatmenu
sleep 1.5
pval "$IDBSTART" >/dev/null; sleep 1.2
IDB2=$(pval "$IDBREAD"); echo "IDB-after-gameover=$IDB2"
echo "$IDB2" | rg -q 'sector-serpulo-15\.msav' && echo "S6-GAMEOVER-DELETE-FAIL (save still present)" || echo "S6-GAMEOVER-DELETE-PASS"
BANK=$(pval "$BANK")
echo "bank-after-gameover=$BANK (expect nulls — bankOnRunEnd gameOver branch)"
echo "===== S6 DONE ====="
