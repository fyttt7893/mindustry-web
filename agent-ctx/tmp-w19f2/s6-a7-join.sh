#!/bin/bash
# W19-F2 session6: A7-#18 multiplayer join (proxy :3001 -> java server :6567)
source /home/z/my-project/agent-ctx/tmp-w19f2/lib.sh
echo "[1] boot"
$A set viewport 1280 720 >/dev/null 2>&1
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 25); do sleep 2; S=$(state); [ "$S" = '"MENU"' ] && break; done
echo "  state=$S"
[ "$S" != '"MENU"' ] && { shot 32-boot-fail; echo "BOOT-FAIL"; exit 2; }

echo "[2] Join dialog"
probe "(() => { window.__game.UI.join.show(); return 'shown'; })()"
sleep 1.2
dumpq j1; shot 32-joindialog
HASADD=$(has 'Add|添加' j1); echo "  add-server=$HASADD"

echo "[3] direct connect 127.0.0.1:6567 via dialog.connect"
probe "(() => { const g=window.__game;
  let jd=null;
  const walk=(el)=>{ if(jd) return; if(el && typeof el.connect==='function' && typeof el.refreshRemote==='function'){ jd=el; return;} (el.children||[]).forEach(walk); };
  walk(g.scene.root);
  if(!jd) return 'NO-JOINDLG';
  jd.connect('127.0.0.1', 6567);
  return 'CONNECTING'; })()"
echo "[4] observe 40s: freeze? world? fps?"
for i in $(seq 1 8); do
  sleep 5
  OBS=$(probe '(() => { const g=window.__game; if(!g) return "dead";
    const st=g.state;
    let fps="-"; try { const h=g.UI; if(h && h.hudfrag && h.hudfrag.fpsLabel) {} } catch(e){}
    return JSON.stringify({isGame:st.isGame, playing:st.isPlaying, paused:st.isPaused, isNetClient:st.isNetClient, enemies:st.enemies ? st.enemies.length : "?"}); })()')
  echo "  t=$((i*5))s $OBS"
  if [ $i = 2 ]; then shot 33-join-world-10s; fi
  if [ $i = 6 ]; then shot 33-join-world-30s; fi
done
shot 34-join-final
probe '(() => { const g=window.__game; const r=g.renderer;
  return JSON.stringify({camX:r.camera.position.x, camY:r.camera.position.y}); })()'
echo DONE-S6
