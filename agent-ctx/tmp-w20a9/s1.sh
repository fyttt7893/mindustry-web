#!/bin/bash
# W20-A9 S1: #9 splash/loading timing under network throttle + #19 TextField Ctrl+A/shift+arrows
source /home/z/my-project/agent-ctx/tmp-w20a9/lib.sh W20-A9
CDPTS=/home/z/my-project/agent-ctx/W19-R1-cdp.ts

echo "=== [A] #9 splash timing (throttled reload) ==="
$A set viewport 800 450 >/dev/null 2>&1
$A open http://localhost:3000/ >/dev/null 2>&1
S=$(waitmenu 40); echo "warmup state=$S"
[ "$S" != "MENU" ] && { shot 00-boot-fail; echo BOOT-FAIL; $A close; exit 2; }

CDPURL=$($A get cdp-url 2>/dev/null | tr -d '"')
ORIGIN=$(echo "$CDPURL" | sed 's|ws://|http://|; s|/devtools.*||')
echo "cdp-origin=$ORIGIN"
TARGETS=$(bun "$CDPTS" targets "$ORIGIN" 2>/dev/null)
echo "$TARGETS" | head -5
PAGEWS=$(echo "$TARGETS" | rg 'localhost:3000' | head -1 | awk -F'\t' '{print $3}')
echo "page-ws=$PAGEWS"
[ -z "$PAGEWS" ] && { echo NO-PAGE-WS; $A close; exit 2; }

bun "$CDPTS" inject "$PAGEWS" | tail -1
# 768 KB/s, 120ms rtt — heavy chunks stream ~30s while loader should animate
bun "$CDPTS" throttle "$PAGEWS" 786432 120 | tail -1

echo "--- reload (t=0) ---"
$A reload >/dev/null 2>&1
T0=$(date +%s)
LASTFRAMES=0; N=0
for i in $(seq 1 60); do
  sleep 1
  BS=$(probe "(() => { const s=document.getElementById('prejs-splash'); const c=document.querySelector('canvas');
  const tl=window.__tl? {hidden: tl_h(), frames: window.__tl.frames, res: window.__tl.resCount, mb: Math.round(window.__tl.resBytes/1048576), boot: window.__tl.bootDone==null?null:Math.round(window.__tl.bootDone)} : null;
  function tl_h(){ return window.__tl.splashHidden==null?null:Math.round(window.__tl.splashHidden); }
  return JSON.stringify({splash: s? (s.style.display||'show'):'none', canvas: c? 'y':'n', tl}); })()")
  EL=$(( $(date +%s) - T0 ))
  echo "t+${EL}s $BS"
  # screenshots at interesting points: first canvas frame (splash just hidden), mid-download x2, end
  MB=$(jget "$BS" "d['tl'] and d['tl']['mb'] or 0")
  FR=$(jget "$BS" "d['tl'] and d['tl']['frames'] or 0")
  HIDDEN=$(jget "$BS" "d['tl'] and d['tl']['hidden'] or ''")
  if [ -n "$HIDDEN" ] && [ "$HIDDEN" != "None" ] && [ $N -eq 0 ]; then shot 09-throttle-splash-hidden; N=1; fi
  if [ "$MB" -ge 2 ] 2>/dev/null && [ $N -eq 1 ]; then shot 09-throttle-mid-a; N=2; fi
  if [ "$MB" -ge 8 ] 2>/dev/null && [ $N -eq 2 ]; then shot 09-throttle-mid-b; N=3; fi
  ST=$(state)
  [ "$ST" = "MENU" ] && { shot 09-throttle-menu; echo "menu reached at t+${EL}s"; break; }
done
bun "$CDPTS" unthrottle "$PAGEWS" | tail -1
echo "--- final timeline ---"
probe "(() => JSON.stringify(window.__tl?{splashHidden:Math.round(window.__tl.splashHidden),bootDone:window.__tl.bootDone==null?null:Math.round(window.__tl.bootDone),frames:window.__tl.frames,resCount:window.__tl.resCount,mb:Math.round(window.__tl.resBytes/1048576),log:window.__tl.log}:{})())"

echo ""
echo "=== [B] #19 TextField Ctrl+A / shift+arrows ==="
probe '(() => { const g=window.__game; g.UI.loadGame.show(); return "shown"; })()' >/dev/null
sleep 1.2
FLD=$(probe '(() => { const g=window.__game; let out=null;
  const walk=(e)=>{ if(out) return; if(e.constructor&&e.constructor.name==="TextField"){ const p={x:e.width/2,y:e.height/2}; e.localToStageCoordinates(p); out=[Math.round(p.x),Math.round(p.y)]; return; } (e.children||[]).forEach(walk); };
  walk(g.scene.root); return JSON.stringify(out); })()')
echo "field@$FLD"
FX=$(jget "$FLD" "d[0]"); FY=$(jget "$FLD" "d[1]")
if [ -z "$FX" ]; then echo FIELD-MISS; else
  # focus via real mouse click (gesture hook focuses hidden input)
  rclick $FX $FY
  probe '(() => { const g=window.__game; let f=null;
    const walk=(e)=>{ if(f) return; if(e.constructor&&e.constructor.name==="TextField"){ f=e; return; } (e.children||[]).forEach(walk); };
    walk(g.scene.root); if(!f) return "no-field"; f.setText("hello world mindustry"); return "text-set"; })()' >/dev/null
  FST=$(probe '(() => { const g=window.__game; let f=null;
    const walk=(e)=>{ if(f) return; if(e.constructor&&e.constructor.name==="TextField"){ f=e; return; } (e.children||[]).forEach(walk); };
    walk(g.scene.root); const ae=document.activeElement;
    return JSON.stringify({text:f.getText(), cursor:f.cursor, selStart:f.selectionStart, hasSel:f.hasSelection,
      domFocus: ae? ae.tagName+(ae.id?("#"+ae.id):"")+"/"+(ae.getAttribute("data-arc")||"") : null}); })()')
  echo "after-focus=$FST"
  shot 19-field-focused

  echo "--- Ctrl+A (trusted CDP key) ---"
  $A press Control+a >/dev/null 2>&1
  sleep 0.5
  R1=$(probe '(() => { const g=window.__game; let f=null;
    const walk=(e)=>{ if(f) return; if(e.constructor&&e.constructor.name==="TextField"){ f=e; return; } (e.children||[]).forEach(walk); };
    walk(g.scene.root); const ae=document.activeElement;
    return JSON.stringify({cursor:f.cursor, selStart:f.selectionStart, hasSel:f.hasSelection, sel:f.hasSelection? f.textStr.slice(Math.min(f.cursor,f.selectionStart),Math.max(f.cursor,f.selectionStart)) : "",
      domSel: ae&&ae.tagName==="INPUT"? [ae.selectionStart,ae.selectionEnd] : null}); })()')
  echo "after-ctrla=$R1"
  shot 19-ctrla-selected

  echo "--- Shift+ArrowRight x2 ---"
  $A press Shift+ArrowRight >/dev/null 2>&1; sleep 0.3
  $A press Shift+ArrowRight >/dev/null 2>&1; sleep 0.5
  R2=$(probe '(() => { const g=window.__game; let f=null;
    const walk=(e)=>{ if(f) return; if(e.constructor&&e.constructor.name==="TextField"){ f=e; return; } (e.children||[]).forEach(walk); };
    walk(g.scene.root); const ae=document.activeElement;
    return JSON.stringify({cursor:f.cursor, selStart:f.selectionStart, hasSel:f.hasSelection, sel:f.hasSelection? f.textStr.slice(Math.min(f.cursor,f.selectionStart),Math.max(f.cursor,f.selectionStart)) : "",
      domSel: ae&&ae.tagName==="INPUT"? [ae.selectionStart,ae.selectionEnd] : null}); })()')
  echo "after-shiftarrows=$R2"
  shot 19-shiftarrow-selected

  echo "--- ArrowRight alone (collapse to caret) ---"
  $A press ArrowRight >/dev/null 2>&1; sleep 0.5
  R3=$(probe '(() => { const g=window.__game; let f=null;
    const walk=(e)=>{ if(f) return; if(e.constructor&&e.constructor.name==="TextField"){ f=e; return; } (e.children||[]).forEach(walk); };
    walk(g.scene.root); return JSON.stringify({cursor:f.cursor, hasSel:f.hasSelection}); })()')
  echo "after-arrow=$R3"
  shot 19-caret-only
fi

ERR=$($A errors 2>/dev/null | head -6)
echo "errors=[${ERR:-none}]"
$A close >/dev/null 2>&1
echo DONE-S1
