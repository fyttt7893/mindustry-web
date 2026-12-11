#!/bin/bash
# W20R-R3 S2b: #20 mobile (?device=mobile) tap TextField -> OS soft-keyboard bar
source /home/z/my-project/agent-ctx/tmp-w20a9/lib.sh W20R-R3

BARSTATE='(() => { const bars=[...document.querySelectorAll("body > div")].filter(d=>d.style&&d.style.position==="fixed"&&d.style.bottom==="0"&&d.style.zIndex==="2147483647");
  if(!bars.length) return JSON.stringify({bar:false});
  const b=bars[bars.length-1]; const inp=b.querySelector("input,textarea");
  return JSON.stringify({bar:true, tag: inp?inp.tagName:null, text: inp?inp.value:null,
    focused: document.activeElement===inp,
    buttons: [...b.querySelectorAll("button")].map(x=>x.textContent)}); })()'

FIELD='(() => { const g=window.__game; const dlg=g.UI.loadGame;
  function find(el, out) { if(!el) return out; if(el.constructor && el.constructor.name==="TextField") out.push(el);
    for(const c of (el.children||[])) find(c, out); return out; }
  const f=find(dlg, [])[0]; if(!f) return JSON.stringify({err:"no-field"});
  const v=f.localToStageCoordinates({x:0,y:0});
  return JSON.stringify({x:Math.round(v.x+f.getWidth()/2), y:Math.round(v.y+f.getHeight()/2), text:f.getText()}); })()'

echo "=== open with ?device=mobile ==="
$A open "http://localhost:3000/?device=mobile" >/dev/null 2>&1
S=$(waitmenu 90); echo "state=$S"
if [ "$S" != "MENU" ] && [ "$S" != "PLAY" ]; then echo "ABORT: no menu"; exit 1; fi
sleep 2
shot 20m-mobile-menu

echo "=== open loadGame dialog ==="
pval '(() => { const g=window.__game; g.UI.loadGame.show(); return "shown"; })()' >/dev/null
sleep 1.5
echo "field=$(pval "$FIELD")"
echo "bar-before=$(pval "$BARSTATE")"

read FX FY <<EOF
$(pval "$FIELD" | python3 -c "import json,sys; s=sys.stdin.read().strip();
d=None
for _ in range(3):
    try:
        d=json.loads(s)
        if isinstance(d,str): s=d; continue
        break
    except Exception: break
print(d.get('x',400), d.get('y',60))")
EOF
echo "tap at ($FX,$FY)"

echo "=== tap TextField with touch-type pointer events ==="
$A eval "(() => { const c=document.querySelector('canvas');
  c.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,clientX:$FX,clientY:$FY,button:0,buttons:1,pointerId:3,pointerType:'touch',isPrimary:true,width:20,height:20,pressure:0.5}));
  return 1; })()" >/dev/null 2>&1
sleep 0.4
$A eval "(() => { const c=document.querySelector('canvas');
  c.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,cancelable:true,clientX:$FX,clientY:$FY,button:0,buttons:0,pointerId:3,pointerType:'touch',isPrimary:true,width:20,height:20,pressure:0}));
  return 1; })()" >/dev/null 2>&1
sleep 1.2
echo "bar-after-tap=$(pval "$BARSTATE")"
shot 20m-osbar-open

echo "=== type into the OS bar field (DOM input events) ==="
$A eval "(() => { const bars=[...document.querySelectorAll('body > div')].filter(d=>d.style&&d.style.position==='fixed'&&d.style.bottom==='0'&&d.style.zIndex==='2147483647');
  if(!bars.length) return 'no-bar';
  const b=bars[bars.length-1]; const inp=b.querySelector('input,textarea'); if(!inp) return 'no-input';
  inp.value='mobile test'; inp.dispatchEvent(new Event('input',{bubbles:true}));
  return 'typed'; })()" 2>/dev/null | rg '.' | tail -1
sleep 0.5
echo "bar-typed=$(pval "$BARSTATE")"

echo "=== click OK button on the bar -> text should flow back into the arc TextField ==="
$A eval "(() => { const bars=[...document.querySelectorAll('body > div')].filter(d=>d.style&&d.style.position==='fixed'&&d.style.bottom==='0'&&d.style.zIndex==='2147483647');
  if(!bars.length) return 'no-bar';
  const b=bars[bars.length-1];
  const ok=[...b.querySelectorAll('button')].find(x=>/ok|确定|好的/i.test(x.textContent||''));
  if(ok){ ok.click(); return 'clicked:'+(ok.textContent||'').trim(); }
  return 'no-ok-btn: '+[...b.querySelectorAll('button')].map(x=>x.textContent).join(','); })()" 2>/dev/null | rg '.' | tail -1
sleep 1.2
echo "field-after-ok=$(pval "$FIELD")"
echo "bar-after-ok=$(pval "$BARSTATE")"
shot 20m-after-ok

echo "=== re-tap field: bar should reopen with current text prefilled (dedup/focus path) ==="
$A eval "(() => { const c=document.querySelector('canvas');
  c.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,clientX:$FX,clientY:$FY,button:0,buttons:1,pointerId:5,pointerType:'touch',isPrimary:true}));
  return 1; })()" >/dev/null 2>&1
sleep 0.3
$A eval "(() => { const c=document.querySelector('canvas');
  c.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,cancelable:true,clientX:$FX,clientY:$FY,button:0,buttons:0,pointerId:5,pointerType:'touch',isPrimary:true}));
  return 1; })()" >/dev/null 2>&1
sleep 1.2
echo "bar-retap=$(pval "$BARSTATE")"
shot 20m-retap
ERR=$($A errors 2>/dev/null | head -6)
echo "errors=[${ERR:-none}]"
echo DONE-S2B
