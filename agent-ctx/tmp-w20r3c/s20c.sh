#!/bin/bash
# W20R-R3c S20: #20 mobile OSK (one-shot fast; HMR-storm resilient)
source /home/z/my-project/agent-ctx/tmp-w20r3c/lib.sh W20R-R3c

BARSTATE='(() => { const bars=[...document.querySelectorAll("body > div")].filter(d=>d.style&&d.style.position==="fixed"&&d.style.bottom==="0");
  const z=bars.filter(d=>d.style.zIndex==="2147483647");
  if(!z.length) return JSON.stringify({bar:false, fixedDivs: bars.length});
  const b=z[z.length-1]; const inp=b.querySelector("input,textarea");
  return JSON.stringify({bar:true, tag: inp?inp.tagName:null, text: inp?inp.value:null,
    focused: document.activeElement===inp,
    buttons: [...b.querySelectorAll("button")].map(x=>x.textContent)}); })()'

FIELD='(() => { const g=window.__game; const dlg=g.UI.loadGame;
  function find(el, out) { if(!el) return out; if(el.constructor && el.constructor.name==="TextField") out.push(el);
    for(const c of (el.children||[])) find(c, out); return out; }
  const f=find(dlg, [])[0]; if(!f) return JSON.stringify({err:"no-field"});
  const v=f.localToStageCoordinates({x:0,y:0});
  return JSON.stringify({x:Math.round(v.x+f.getWidth()/2), y:Math.round(v.y+f.getHeight()/2), text:f.getText(), focused: g.scene.getKeyboardFocus()===f}); })()'

tap() { $A eval "(() => { const c=document.querySelector('canvas');
  c.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:1,pointerId:3,pointerType:'touch',isPrimary:true,width:20,height:20,pressure:0.5}));
  return 1; })()" >/dev/null 2>&1; }
tapup() { $A eval "(() => { const c=document.querySelector('canvas');
  c.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,cancelable:true,clientX:$1,clientY:$2,button:0,buttons:0,pointerId:3,pointerType:'touch',isPrimary:true,width:20,height:20,pressure:0}));
  return 1; })()" >/dev/null 2>&1; }

$A set viewport 800 450 >/dev/null 2>&1
$A open "http://localhost:3000/?device=mobile" >/dev/null 2>&1
S=$(waitmenu 75); echo "state=$S"
[ "$S" != "MENU" ] && { echo "ABORT-no-menu state=$S"; exit 1; }
sleep 2
shot 20-00-mobile-menu

echo "=== mobile flag ==="
pval '(() => JSON.stringify({mobile: window.__game!=null && window.__game.core!=null ? (window.__game.core.settings!=null?"?":"?") : null, mobileFlag: globalThis.__mindustryMobile__===true})()'

echo "=== show loadGame + locate field ==="
$A eval "(() => { window.__game.UI.loadGame.show(); return 1; })()" >/dev/null 2>&1
sleep 1.2
F=$(pval "$FIELD"); echo "field=$F"
shot 20-01-dialog

FX=$(echo "$F" | python3 -c "import json,sys; s=sys.stdin.read().strip(); d=None
for _ in range(3):
    try:
        d=json.loads(s)
        if isinstance(d,str): s=d; continue
        break
    except Exception: break
print(d.get('x',400) if isinstance(d,dict) else 400)")
FY=$(echo "$F" | python3 -c "import json,sys; s=sys.stdin.read().strip(); d=None
for _ in range(3):
    try:
        d=json.loads(s)
        if isinstance(d,str): s=d; continue
        break
    except Exception: break
print(d.get('y',60) if isinstance(d,dict) else 60)")
echo "tap at ($FX,$FY)"
echo "bar-before=$(pval "$BARSTATE")"

echo "=== TAP field (touch pointer) ==="
tap $FX $FY; sleep 0.35; tapup $FX $FY; sleep 1.4
echo "bar-after-tap=$(pval "$BARSTATE")"
echo "field-after-tap=$(pval "$FIELD")"
shot 20-02-osk-open

echo "=== type into OSK bar input (DOM input event) ==="
$A eval "(() => { const bars=[...document.querySelectorAll('body > div')].filter(d=>d.style&&d.style.position==='fixed'&&d.style.bottom==='0'&&d.style.zIndex==='2147483647');
  if(!bars.length) return 'no-bar';
  const b=bars[bars.length-1]; const inp=b.querySelector('input,textarea'); if(!inp) return 'no-input';
  inp.value='mobile osk test'; inp.dispatchEvent(new Event('input',{bubbles:true}));
  return 'typed'; })()" 2>/dev/null | rg '.' | tail -1
sleep 0.5
echo "bar-typed=$(pval "$BARSTATE")"

echo "=== click bar OK button -> text flows back to arc TextField ==="
$A eval "(() => { const bars=[...document.querySelectorAll('body > div')].filter(d=>d.style&&d.style.position==='fixed'&&d.style.bottom==='0'&&d.style.zIndex==='2147483647');
  if(!bars.length) return 'no-bar';
  const b=bars[bars.length-1];
  const ok=[...b.querySelectorAll('button')].find(x=>/ok|confirm|确定|好的/i.test(x.textContent||''));
  if(ok){ ok.click(); return 'clicked:'+(ok.textContent||'').trim(); }
  return 'no-ok-btn: '+[...b.querySelectorAll('button')].map(x=>x.textContent).join(','); })()" 2>/dev/null | rg '.' | tail -1
sleep 1.2
echo "field-after-ok=$(pval "$FIELD")"
echo "bar-after-ok=$(pval "$BARSTATE")"
shot 20-03-after-ok

echo "=== re-tap field: bar reopens prefilled (focus/dedup path) ==="
tap $FX $FY; sleep 0.3; tapup $FX $FY; sleep 1.4
echo "bar-retap=$(pval "$BARSTATE")"
shot 20-04-retap
ERR=$($A errors 2>/dev/null | head -5)
echo "errors=[${ERR:-none}]"
echo DONE-S20C
