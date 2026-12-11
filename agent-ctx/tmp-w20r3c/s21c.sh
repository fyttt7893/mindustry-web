#!/bin/bash
# W20R-R3c S21: #21 editor draw -> reload -> WIP resume -> Quit confirm discard
source /home/z/my-project/agent-ctx/tmp-w20r3c/lib.sh W20R-R3c

COUNT='(() => { const g=window.__game; const w=g.world; const t=w.tiles; if(!t) return JSON.stringify({err:"no-tiles"});
  let counts={}; for(let y=80;y<120;y++){ for(let x=80;x<120;x++){ const f=t.get(x,y); if(f&&f.floor){ counts[f.floor.name]=(counts[f.floor.name]||0)+1; } } }
  return JSON.stringify({w:t.width,h:t.height,counts}); })()'

EDSHOWN='(() => { const g=window.__game; const e=g.UI.editor; return JSON.stringify({edShown: !!(e&&e.isShown&&e.isShown()), menu: g.state.isMenu}); })()'

WIPKEY='(() => new Promise(res => { const r=indexedDB.open("mindustry-web/files");
  r.onsuccess = () => { const db=r.result; const stores=[...db.objectStoreNames]; const out={stores};
    const s0=stores[0]; if(!s0){res(JSON.stringify(out));return;}
    const tx=db.transaction(s0,"readonly"); const st=tx.objectStore(s0);
    const req=st.getAllKeys();
    req.onsuccess=()=>{ out.keys=(req.result||[]).map(String).filter(k=>/wip/i.test(k)); res(JSON.stringify(out)); };
    req.onsuccess=()=>{ out.keys=(req.result||[]).map(String).filter(k=>/wip/i.test(k)); res(JSON.stringify(out)); };
    req.onerror=()=>{ out.err="getkeys"; res(JSON.stringify(out)); }; };
  r.onerror=()=>res(JSON.stringify({err:"idb"})); }))()'

$A set viewport 800 450 >/dev/null 2>&1
$A open "http://localhost:3000/" >/dev/null 2>&1
S=$(waitmenu 60); echo "state=$S"
[ "$S" != "MENU" ] && { echo "ABORT-no-menu"; exit 1; }

echo "=== 1. open editor (blank) ==="
pval '(() => { const g=window.__game; g.UI.editor.show(); return "shown"; })()' >/dev/null
sleep 2
echo "edstate1=$(pval "$EDSHOWN")"
echo "counts-before=$(pval "$COUNT")"
shot 21-00-ed-blank

echo "=== 2. draw stroke via real CDP mouse drag ==="
$A mouse move 380 220 >/dev/null 2>&1; sleep 0.4
$A mouse down left >/dev/null 2>&1; sleep 0.2
$A mouse move 420 225 >/dev/null 2>&1; sleep 0.25
$A mouse move 460 230 >/dev/null 2>&1; sleep 0.25
$A mouse move 500 235 >/dev/null 2>&1; sleep 0.25
$A mouse up left >/dev/null 2>&1; sleep 1
echo "counts-after-draw=$(pval "$COUNT")"
shot 21-01-ed-drawn

echo "=== 3. WIP debounce (1s) + idb snapshot ==="
sleep 2.5
echo "wip-keys=$(pval "$WIPKEY")"

echo "=== 4. real reload ==="
$A reload >/dev/null 2>&1
S=$(waitmenu 90); echo "state-after-reload=$S"
[ "$S" != "MENU" ] && { echo "ABORT-no-menu-after-reload"; exit 1; }
shot 21-02-after-reload-menu

echo "=== 5. maps dialog show -> tryResumeEditorSession (W18-A9) ==="
pval '(() => { const g=window.__game; g.UI.maps.show(); return "maps-shown"; })()' >/dev/null
sleep 5
echo "edstate2=$(pval "$EDSHOWN")"
echo "counts-resumed=$(pval "$COUNT")"
shot 21-03-ed-resumed

echo "=== 6. Quit flow: editor pause menu -> Quit -> confirm ==="
# editor hamburger/pause: press Escape key via CDP-ish eval (KeyboardEvent w/ code)
$A eval "(() => { const c=document.querySelector('canvas')||document.body;
  const kd=new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Escape',code:'Escape',keyCode:27,which:27});
  const ku=new KeyboardEvent('keyup',{bubbles:true,cancelable:true,key:'Escape',code:'Escape',keyCode:27,which:27});
  c.dispatchEvent(kd); setTimeout(()=>c.dispatchEvent(ku),80); return 1; })()" >/dev/null 2>&1
sleep 1.5
probe | head -25
shot 21-04-editor-pause
# find + click Quit button
Q=$(btn "Quit")
echo "quit-btn=$Q"
sleep 1.2
shot 21-05-quit-confirm
# confirm dialog buttons
probe | head -12
OK=$(btn "OK")
echo "ok-btn=$OK"
sleep 1.5
echo "edstate3=$(pval "$EDSHOWN")"
echo "wip-after-quit=$(pval "$WIPKEY")"
shot 21-06-after-quit-discard

echo "=== 7. reopen editor entry: should be map list (no resume) ==="
pval '(() => { const g=window.__game; g.UI.maps.show(); return "maps2"; })()' >/dev/null
sleep 3
echo "edstate4=$(pval "$EDSHOWN")"
echo "maps-list-probe=$(pval '(() => { const g=window.__game; const m=g.UI.maps; return JSON.stringify({mapsShown: !!(m&&m.isShown&&m.isShown()), edShown: !!(g.UI.editor&&g.UI.editor.isShown&&g.UI.editor.isShown())}); })()')"
shot 21-07-maps-after-discard
echo DONE-S21C
