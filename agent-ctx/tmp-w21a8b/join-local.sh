#!/bin/bash
# W21-A8b local E2E: browser -> proxy :3001 -> java :6567, via JoinDialog.connect
A="agent-browser --session W21-A8b"
R=/home/z/my-project/agent-ctx
st() { $A eval "window.__game ? (window.__game.state.isPlaying?'PLAY':window.__game.state.isMenu?'MENU':'other') : (document.getElementById('prejs-splash')?'SPLASH':'none')" 2>/dev/null | rg '.' | tail -1; }
echo "[1] open + wait MENU"
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 20); do sleep 2; S=$(st); [ "$S" = '"MENU"' ] && break; done
echo "  state=$S"
[ "$S" != '"MENU"' ] && { $A screenshot "$R/W21-A8b-bootfail.png"; echo BOOT-FAIL; exit 2; }
$A console --clear >/dev/null 2>&1

echo "[2] JoinDialog.connect(127.0.0.1:6567)"
C=$($A eval "(() => { const g=window.__game; g.UI.join.show(); let jd=null; const walk=(el)=>{ if(jd) return; if(el && typeof el.connect==='function' && typeof el.refreshRemote==='function'){ jd=el; return;} (el.children||[]).forEach(walk); }; walk(g.scene.root); if(!jd) return 'NO-JOINDLG'; jd.connect('127.0.0.1', 6567); return 'CONNECTING'; })()" 2>/dev/null | rg '.' | tail -1)
echo "  connect=$C"
sleep 3
$A screenshot "$R/W21-A8b-04-connecting.png" >/dev/null 2>&1

echo "[3] watch up to 60s for PLAY"
PLAYED=0
for i in $(seq 1 30); do
  sleep 2
  S=$(st)
  echo "  t=$((i*2))s state=$S"
  if [ "$S" = '"PLAY"' ]; then PLAYED=1; break; fi
  if [ $i = 5 ]; then $A screenshot "$R/W21-A8b-04b-mid.png" >/dev/null 2>&1; fi
done
[ $PLAYED = 1 ] && $A screenshot "$R/W21-A8b-05-ingame.png" >/dev/null 2>&1 && echo "  IN-GAME screenshot saved"
echo "[4] net console lines"
$A console 2>/dev/null | rg "net-rx|join" | head -30
echo "[5] state detail"
$A eval "JSON.stringify({isNetClient: window.__game.state.isNetClient, map: window.__game.state.map ? window.__game.state.map.name : null, wave: window.__game.state.wave})" 2>/dev/null | rg '.' | tail -1
echo DONE-LOCAL
