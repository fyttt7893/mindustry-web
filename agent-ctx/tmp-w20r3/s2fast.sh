#!/bin/bash
# W20R-R3 S2b: #20 mobile OSK — FAST one-shot (page dies under HMR churn from
# other agents' edits, so the whole flow must complete in one quiet window)
source /home/z/my-project/agent-ctx/tmp-w20r3/lib.sh W20R-R3

BARSTATE='(() => { const bars=[...document.querySelectorAll("body > div")].filter(d=>d.style&&d.style.position==="fixed"&&d.style.bottom==="0");
  const z=bars.filter(d=>d.style.zIndex==="2147483647");
  if(!z.length) return JSON.stringify({bar:false, fixedDivs: bars.length});
  const b=z[z.length-1]; const inp=b.querySelector("input,textarea");
  return JSON.stringify({bar:true, tag: inp?inp.tagName:null, text: inp?inp.value:null,
    focused: document.activeElement===inp,
    buttons: [...b.querySelectorAll("button")].map(x=>x.textContent)}); })'

FIELDTXT='(() => { const g=window.__game; const dlg=g.UI.loadGame;
  function find(el, out) { if(!el) return out; if(el.constructor && el.constructor.name==="TextField") out.push(el);
    for(const c of (el.children||[])) find(c, out); return out; }
  const f=find(dlg, [])[0]; if(!f) return JSON.stringify({err:"no-field"});
  return JSON.stringify({text:f.getText(), focused: g.scene.getKeyboardFocus()===f}); })'

TAP='(() => { const c=document.querySelector("canvas");
  c.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:1,pointerId:3,pointerType:"touch",isPrimary:true,width:20,height:20,pressure:0.5}));
  return 1; })()'
TAPUP='(() => { const c=document.querySelector("canvas");
  c.dispatchEvent(new PointerEvent("pointerup",{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:0,pointerId:3,pointerType:"touch",isPrimary:true,width:20,height:20,pressure:0}));
  return 1; })()'

$A set viewport 800 450 >/dev/null 2>&1
$A open "http://localhost:3000/?device=mobile" >/dev/null 2>&1
S=$(waitmenu 60); echo "state=$S"
[ "$S" != "MENU" ] && { echo "ABORT-no-menu"; exit 1; }
shot 20-00-mobile-menu

echo "=== mobile flag ==="
$A eval "JSON.stringify({mobileFlag: globalThis.__mindustryMobile__===true})" 2>&1 | rg '.' | tail -1

echo "=== show loadGame + locate field ==="
$A eval "(() => { window.__game.UI.loadGame.show(); return 1; })()" >/dev/null 2>&1
sleep 1.0
FC=$($A eval "(() => { const g=window.__game; const dlg=g.UI.loadGame;
  function find(el, out) { if(!el) return out; if(el.constructor && el.constructor.name==='TextField') out.push(el);
    for(const c of (el.children||[])) find(c, out); return out; }
  const f=find(dlg, [])[0]; if(!f) return '0,0'; const v=f.localToStageCoordinates({x:0,y:0});
  return Math.round(v.x+f.getWidth()/2)+','+Math.round(v.y+f.getHeight()/2); })()" 2>/dev/null | rg '.' | tail -1 | tr -d '"')
echo "field-center=$FC"
FX=${FC%,*}; FY=${FC#*,}
echo "bar-before=$($A eval "$BARSTATE" 2>/dev/null | rg '.' | tail -1)"

echo "=== tap field (touch pointer) ==="
$A eval "${TAP//\$1/$FX}" >/dev/null 2>&1; sleep 0.25
$A eval "${TAPUP//\$1/$FX}" >/dev/null 2>&1
# TAPUP uses $2 too
sleep 1.2
echo "bar-after-tap=$($A eval "$BARSTATE" 2>/dev/null | rg '.' | tail -1)"
shot 20-01-osbar-open

echo "=== type into OS bar input ==="
$A eval "(() => { const z=[...document.querySelectorAll('body > div')].filter(d=>d.style&&d.style.position==='fixed'&&d.style.bottom==='0'&&d.style.zIndex==='2147483647');
  if(!z.length) return 'no-bar'; const b=z[z.length-1]; const inp=b.querySelector('input,textarea'); if(!inp) return 'no-input';
  inp.value='mobile test'; inp.dispatchEvent(new Event('input',{bubbles:true}));
  return 'typed:'+inp.value; })()" 2>/dev/null | rg '.' | tail -1
sleep 0.5
echo "field-typed=$($A eval "$FIELDTXT" 2>/dev/null | rg '.' | tail -1)"
shot 20-02-typed-in-bar

echo "=== click bar OK button ==="
$A eval "(() => { const z=[...document.querySelectorAll('body > div')].filter(d=>d.style&&d.style.position==='fixed'&&d.style.bottom==='0'&&d.style.zIndex==='2147483647');
  if(!z.length) return 'no-bar'; const b=z[z.length-1];
  const ok=[...b.querySelectorAll('button')].find(x=>/ok|确定|好的/i.test(x.textContent||''));
  if(ok){ ok.click(); return 'clicked:'+(ok.textContent||'').trim(); }
  return 'no-ok-btn:'+ [...b.querySelectorAll('button')].map(x=>x.textContent).join(','); })()" 2>/dev/null | rg '.' | tail -1
sleep 1.0
echo "field-after-ok=$($A eval "$FIELDTXT" 2>/dev/null | rg '.' | tail -1)"
echo "bar-after-ok=$($A eval "$BARSTATE" 2>/dev/null | rg '.' | tail -1)"
shot 20-03-after-ok

echo "=== re-tap: bar reopen + prefill ==="
$A eval "${TAP/\$1/$FX}" >/dev/null 2>&1; sleep 0.25
$A eval "${TAPUP/\$1/$FX}" >/dev/null 2>&1
sleep 1.2
echo "bar-retap=$($A eval "$BARSTATE" 2>/dev/null | rg '.' | tail -1)"
shot 20-04-retap
echo DONE-S2B-FAST
