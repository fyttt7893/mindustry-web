#!/bin/bash
# W20-A9 S3: #21 editor draw -> reload -> WIP resume (dialogs-editor W18-A9 fix)
source /home/z/my-project/agent-ctx/tmp-w20a9/lib.sh W20-A9

COUNT='(() => { const g=window.__game; const w=g.world; const t=w.tiles; if(!t) return JSON.stringify({err:"no-tiles"});
  let counts={}; for(let y=80;y<120;y++){ for(let x=80;x<120;x++){ const f=t.get(x,y); if(f&&f.floor){ counts[f.floor.name]=(counts[f.floor.name]||0)+1; } } }
  return JSON.stringify({w:t.width,h:t.height,counts}); })()'

EDSTATE='(() => { const g=window.__game; const s=g.scene;
  const dlg=s.find? s.find("editor-root") : null;
  let n=0; function walk(el){ if(!el||n>200) return; if(el.constructor&&/Editor|MapView|GridImage|ToolBin|TileLayer/.test(el.constructor.name)) n++; for(const c of (el.children||[])) walk(c); }
  walk(s.root);
  return JSON.stringify({editorEls:n, menu: g.state.isMenu, playing: g.state.isPlaying}); })()'

echo "=== open + wait menu ==="
$A open "http://localhost:3000/" >/dev/null 2>&1
S=$(waitmenu 60); echo "state=$S"
if [ "$S" != "MENU" ]; then echo "ABORT: no menu"; exit 1; fi

echo "=== open editor dialog directly (blank 200x200) ==="
pval '(() => { const g=window.__game; g.UI.editor.show(); return "shown"; })()' >/dev/null
sleep 2
echo "edstate1=$(pval "$EDSTATE")"
echo "counts-before=$(pval "$COUNT")"
shot 21-ed-blank

echo "=== draw a stroke with CDP mouse drag across canvas center ==="
# real mouse: move to (380,220), press, drag to (500,240), release
$A mouse move 380 220 >/dev/null 2>&1; sleep 0.4
$A mouse down left >/dev/null 2>&1; sleep 0.2
$A mouse move 420 225 >/dev/null 2>&1; sleep 0.25
$A mouse move 460 230 >/dev/null 2>&1; sleep 0.25
$A mouse move 500 235 >/dev/null 2>&1; sleep 0.25
$A mouse up left >/dev/null 2>&1; sleep 1
echo "counts-after=$(pval "$COUNT")"
shot 21-ed-drawn

echo "=== wait WIP debounce (1s) then verify wip file exists ==="
sleep 2
pval '(() => { const g=window.__game; const v=g.Core&&g.Core.settings; return "probe-n/a"; })()' >/dev/null
# editor-wip.msav lives in dataDirectory (IndexedDB Fi). probe via maps list later; here just reload.

echo "=== reload page ==="
$A reload >/dev/null 2>&1
S=$(waitmenu 90); echo "state-after-reload=$S"
if [ "$S" != "MENU" ]; then echo "ABORT: no menu after reload"; exit 1; fi
shot 21-after-reload-menu

echo "=== open Editor button path (maps dialog triggers tryResumeEditorSession) ==="
pval '(() => { const g=window.__game; g.UI.editorMaps.show(); return "maps-shown"; })()' >/dev/null
sleep 3
echo "edstate2=$(pval "$EDSTATE")"
echo "counts-resumed=$(pval "$COUNT")"
shot 21-ed-resumed

echo "=== compare: drawn stroke tiles should persist after reload+resume ==="
echo DONE-S3
