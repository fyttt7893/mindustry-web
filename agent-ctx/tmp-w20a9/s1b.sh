#!/bin/bash
# W20-A9 S1-B: #19 TextField Ctrl+A highlight + shift+arrows (desktop)
source /home/z/my-project/agent-ctx/tmp-w20a9/lib.sh W20-A9

FSTATE='(() => { const g=window.__game; let f=null;
  const walk=(e)=>{ if(f) return; if(e.constructor&&e.constructor.name==="TextField"){ f=e; return; } (e.children||[]).forEach(walk); };
  walk(g.scene.root); if(!f) return JSON.stringify({err:"no-field"});
  const ae=document.activeElement;
  return JSON.stringify({text:f.getText(), cursor:f.cursor, selStart:f.selectionStart, hasSel:f.hasSelection,
    sel: f.hasSelection? f.textStr.slice(Math.min(f.cursor,f.selectionStart),Math.max(f.cursor,f.selectionStart)) : "",
    domFocus: ae? ae.tagName+(ae.id?("#"+ae.id):"") : null,
    domSel: ae&&ae.tagName==="INPUT"? [ae.selectionStart,ae.selectionEnd] : null}); })()'

echo "=== [B] #19 Ctrl+A / shift+arrows ==="
pval '(() => { const g=window.__game; g.UI.loadGame.show(); return "shown"; })()' >/dev/null
sleep 1.2
FLD=$(pval '(() => { const g=window.__game; let out=null;
  const walk=(e)=>{ if(out) return; if(e.constructor&&e.constructor.name==="TextField"){ const p={x:e.width/2,y:e.height/2}; e.localToStageCoordinates(p); out=[Math.round(p.x),Math.round(p.y)]; return; } (e.children||[]).forEach(walk); };
  walk(g.scene.root); return JSON.stringify(out); })()')
echo "field@$FLD"
FX=$(jget "$FLD" "d[0]"); FY=$(jget "$FLD" "d[1]")
if [ -z "$FX" ]; then echo FIELD-MISS; else
  rclick $FX $FY
  pval '(() => { const g=window.__game; let f=null;
    const walk=(e)=>{ if(f) return; if(e.constructor&&e.constructor.name==="TextField"){ f=e; return; } (e.children||[]).forEach(walk); };
    walk(g.scene.root); if(!f) return "no-field"; f.setText("hello world mindustry"); return "text-set"; })()' >/dev/null
  sleep 0.3
  echo "after-focus=$(pval "$FSTATE")"
  shot 19-field-focused

  echo "--- Ctrl+A (trusted CDP key) ---"
  $A press Control+a >/dev/null 2>&1
  sleep 0.6
  echo "after-ctrla=$(pval "$FSTATE")"
  shot 19-ctrla-selected

  echo "--- Shift+ArrowRight x2 ---"
  $A press Shift+ArrowRight >/dev/null 2>&1; sleep 0.3
  $A press Shift+ArrowRight >/dev/null 2>&1; sleep 0.6
  echo "after-shiftarrows=$(pval "$FSTATE")"
  shot 19-shiftarrow-selected

  echo "--- Shift+Home ---"
  $A press Shift+Home >/dev/null 2>&1; sleep 0.6
  echo "after-shifthome=$(pval "$FSTATE")"
  shot 19-shifthome-selected

  echo "--- ArrowRight alone (collapse to caret) ---"
  $A press ArrowRight >/dev/null 2>&1; sleep 0.6
  echo "after-arrow=$(pval "$FSTATE")"
  shot 19-caret-only
fi
ERR=$($A errors 2>/dev/null | head -6)
echo "errors=[${ERR:-none}]"
echo DONE-S1B
