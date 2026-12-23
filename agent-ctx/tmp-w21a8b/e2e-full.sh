#!/bin/bash
# W21-A8b full local E2E: join -> in-game -> move -> place block. Memory-gated.
A="agent-browser --session W21-A8b"
R=/home/z/my-project/agent-ctx
gate() { for i in $(seq 1 20); do AV=$(free -m | awk '/Mem:/{print $7}'); [ "$AV" -ge 550 ] && break; echo "  [gate] available=${AV}MB <550, wait 10s"; sleep 10; done; echo "  [gate] available=${AV}MB -> go"; }
st() { $A eval "window.__game ? (window.__game.state.isPlaying?'PLAY':window.__game.state.isMenu?'MENU':'other') : (document.getElementById('prejs-splash')?'SPLASH':'none')" 2>/dev/null | rg '.' | tail -1; }

echo "[0] mem gate"; gate
$A set viewport 960 640 >/dev/null 2>&1
echo "[1] open + wait MENU"
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 20); do sleep 2; S=$(st); [ "$S" = '"MENU"' ] && break; done
echo "  state=$S"
[ "$S" != '"MENU"' ] && { $A screenshot "$R/W21-A8b-bootfail2.png"; echo BOOT-FAIL; exit 2; }
$A console --clear >/dev/null 2>&1
AV=$(free -m | awk '/Mem:/{print $7}'); echo "  [mem] ${AV}MB"
[ "$AV" -lt 500 ] && { echo "  [mem] too low, abort before join"; exit 3; }

echo "[2] connect"
$A eval "(() => { const g=window.__game; g.UI.join.show(); let jd=null; const walk=(el)=>{ if(jd) return; if(el && typeof el.connect==='function' && typeof el.refreshRemote==='function'){ jd=el; return;} (el.children||[]).forEach(walk); }; walk(g.scene.root); if(!jd) return 'NO-JOINDLG'; jd.connect('127.0.0.1', 6567); return 'CONNECTING'; })()" 2>/dev/null | rg '.' | tail -1
PLAYED=0
for i in $(seq 1 24); do
  sleep 2
  S=$(st)
  echo "  t=$((i*2))s state=$S mem=$(free -m | awk '/Mem:/{print $7}')MB"
  if [ "$S" = '"PLAY"' ]; then PLAYED=1; break; fi
  if [ "$S" = '"none"' ]; then echo "  PAGE-DEAD at t=$((i*2))s"; break; fi
done
if [ $PLAYED = 1 ]; then
  $A screenshot "$R/W21-A8b-05-ingame.png" >/dev/null 2>&1
  echo "  IN-GAME (world visible) screenshot saved"
  echo "[3] state detail"
  $A eval "JSON.stringify({isNetClient: window.__game.state.isNetClient, map: window.__game.state.map ? window.__game.state.map.name : null, wave: window.__game.state.wave, cam: [Math.round(window.__game.renderer.camera.position.x), Math.round(window.__game.renderer.camera.position.y)]})" 2>/dev/null | rg '.' | tail -1
  echo "[4] movement: click right of core"
  $A eval "(() => { const g=window.__game, r=g.renderer; const c=r.camera.position; const px=(c.x+120), py=c.y; const s=g.scene; s.touchDown(px,py,0,0,0); s.touchUp(px,py,0,0,0); return 'clicked '+Math.round(px)+','+Math.round(py); })()" 2>/dev/null | rg '.' | tail -1
  sleep 2.5
  $A eval "JSON.stringify({cam: [Math.round(window.__game.renderer.camera.position.x), Math.round(window.__game.renderer.camera.position.y)]})" 2>/dev/null | rg '.' | tail -1
  $A screenshot "$R/W21-A8b-06-moved.png" >/dev/null 2>&1
else
  echo "  NOT-IN-GAME; console tail:"
  $A console 2>/dev/null | tail -15
fi
echo DONE
