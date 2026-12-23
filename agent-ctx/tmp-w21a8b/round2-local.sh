#!/bin/bash
A="agent-browser --session W21-A8b"
R=/home/z/my-project/agent-ctx
st() { $A eval "window.__game ? (window.__game.state.isPlaying?'PLAY':window.__game.state.isMenu?'MENU':'other') : (document.getElementById('prejs-splash')?'SPLASH':'none')" 2>/dev/null | rg '.' | tail -1; }
AV=$(free -m | awk '/Mem:/{print $7}'); echo "[0] mem=${AV}MB"; [ "$AV" -lt 500 ] && sleep 20
echo "[1] fresh session + boot"
$A set viewport 960 640 >/dev/null 2>&1
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 30); do sleep 2; S=$(st); [ "$S" = '"MENU"' ] && break; [ "$S" = '"none"' ] && $A errors 2>/dev/null | head -3; done
echo "  state=$S"
[ "$S" != '"MENU"' ] && { $A screenshot "$R/W21-A8b-r2-bootfail.png"; echo BOOT-FAIL; exit 2; }
$A screenshot "$R/W21-A8b-r2-01-menu.png" >/dev/null 2>&1
$A console --clear >/dev/null 2>&1
echo "[2] join local 127.0.0.1:6567"
$A eval "(() => { const g=window.__game; g.UI.join.show(); let jd=null; const walk=(el)=>{ if(jd) return; if(el && typeof el.connect==='function' && typeof el.refreshRemote==='function'){ jd=el; return;} (el.children||[]).forEach(walk); }; walk(g.scene.root); if(!jd) return 'NO-JOINDLG'; jd.connect('127.0.0.1', 6567); return 'CONNECTING'; })()" 2>/dev/null | rg '.' | tail -1
PLAYED=0; DEAD=0
for i in $(seq 1 30); do
  sleep 2; S=$(st)
  echo "  t=$((i*2))s state=$S mem=$(free -m | awk '/Mem:/{print $7}')MB"
  [ "$S" = '"PLAY"' ] && { PLAYED=1; break; }
  [ "$S" = '"none"' ] && { DEAD=1; echo "  PAGE-DEAD t=$((i*2))s"; break; }
done
if [ $PLAYED = 1 ]; then
  $A screenshot "$R/W21-A8b-05-ingame.png" >/dev/null 2>&1
  echo "  IN-GAME screenshot saved"
  $A eval "JSON.stringify({isNetClient: window.__game.state.isNetClient, map: window.__game.state.map ? window.__game.state.map.name : null, wave: window.__game.state.wave, tiles: window.__game.world.tiles ? window.__game.world.tiles.width+'x'+window.__game.world.tiles.height : null, cam: [Math.round(window.__game.renderer.camera.position.x), Math.round(window.__game.renderer.camera.position.y)]})" 2>/dev/null | rg '.' | tail -1
  echo "[3] movement probe"
  $A eval "(() => { const g=window.__game; const c=g.renderer.camera.position; const s=g.scene; s.touchDown(c.x+140,c.y,0,0,0); s.touchUp(c.x+140,c.y,0,0,0); return 'tap '+Math.round(c.x+140)+','+Math.round(c.y); })()" 2>/dev/null | rg '.' | tail -1
  sleep 3
  $A eval "JSON.stringify({cam: [Math.round(window.__game.renderer.camera.position.x), Math.round(window.__game.renderer.camera.position.y)]})" 2>/dev/null | rg '.' | tail -1
  $A screenshot "$R/W21-A8b-06-moved.png" >/dev/null 2>&1
  echo "[4] console net/join lines"
  $A console 2>/dev/null | rg "net-rx frame id=[^0-3]|join|World|world" | head -12
else
  echo "  NOT-IN-GAME; console:"; $A console 2>/dev/null | rg "net-rx|join|error" | tail -20
  $A screenshot "$R/W21-A8b-r2-fail.png" >/dev/null 2>&1
fi
echo DONE-R2-LOCAL
