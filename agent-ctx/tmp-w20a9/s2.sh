#!/bin/bash
# W20-A9 S2: #19 TextField Ctrl+A highlight + shift+arrows (desktop, robust)
# Fixes vs previous failed attempt: real CDP mouse click on located field coords,
# FSTATE check after each step with early diagnostics.
source /home/z/my-project/agent-ctx/tmp-w20a9/lib.sh W20-A9

FSTATE='(() => { const g=window.__game; const s=g.scene; const f=s.getKeyboardFocus&&s.getKeyboardFocus();
  if(!f||f.constructor.name!=="TextField") return JSON.stringify({err:"no-kbfocus", focus: f?f.constructor.name:String(f)});
  const ae=document.activeElement;
  return JSON.stringify({text:f.getText(), cursor:f.cursor, selStart:f.selectionStart, hasSel:f.hasSelection,
    sel: f.hasSelection? f.textStr.slice(Math.min(f.cursor,f.selectionStart),Math.max(f.cursor,f.selectionStart)) : "",
    domFocus: ae? ae.tagName+(ae.type?("/"+ae.type):"") : null,
    domSel: ae&&ae.tagName==="INPUT"? [ae.selectionStart,ae.selectionEnd] : null}); })()'

echo "=== open + wait menu ==="
$A open "http://localhost:3000/" >/dev/null 2>&1
S=$(waitmenu 60); echo "state=$S"
if [ "$S" != "MENU" ] && [ "$S" != "PLAY" ]; then echo "ABORT: no menu"; exit 1; fi
shot 20-menu-version
# menu version check (W20-A4 spot check)
pval '(() => { const el=document.querySelector("body"); const g=window.__game; return JSON.stringify({ver: g&&g.version? g.version.number : "n/a"}); })()'

echo "=== open loadGame dialog ==="
pval '(() => { const g=window.__game; g.UI.loadGame.show(); return "shown"; })()' >/dev/null
sleep 1
# locate TextField in scene: search dialog children
pval '(() => { const g=window.__game; const dlg=g.UI.loadGame;
  function find(el, out) { if(!el) return out; if(el.constructor && el.constructor.name==="TextField") out.push(el);
    for(const c of (el.children||[])) find(c, out); return out; }
  const fields=find(dlg, []);
  if(!fields.length) return JSON.stringify({err:"no-field"});
  const f=fields[0];
  const v=f.localToStageCoordinates({x:0,y:0});
  return JSON.stringify({n:fields.length, x:v.x, y:v.y, w:f.getWidth(), h:f.getHeight(), text:f.getText()}); })()'

echo "=== click field (real CDP mouse at field center) ==="
read FX FY FW FH <<EOF
$(pval '(() => { const g=window.__game; const dlg=g.UI.loadGame;
  function find(el, out) { if(!el) return out; if(el.constructor && el.constructor.name==="TextField") out.push(el);
    for(const c of (el.children||[])) find(c, out); return out; }
  const f=find(dlg, [])[0]; const v=f.localToStageCoordinates({x:0,y:0});
  return JSON.stringify({x:Math.round(v.x+f.getWidth()/2), y:Math.round(v.y+f.getHeight()/2)}); })()' | python3 -c "import json,sys; s=sys.stdin.read().strip();
d=None
for _ in range(3):
    try:
        d=json.loads(s)
        if isinstance(d,str): s=d; continue
        break
    except Exception: break
print(d.get('x',0), d.get('y',0), d.get('w',0), d.get('h',0))")
EOF
echo "field center=($FX,$FY)"
rclick $FX $FY
echo "after-click=$(pval "$FSTATE")"

echo "=== set text ==="
pval '(() => { const g=window.__game; const f=g.scene.getKeyboardFocus(); if(f&&f.constructor.name==="TextField"){ f.setText("hello world mindustry"); } return "set"; })()' >/dev/null
sleep 0.3
echo "after-settext=$(pval "$FSTATE")"
shot 19c-field-focused

echo "=== Ctrl+A (trusted CDP key) ==="
$A press ControlLeft+a >/dev/null 2>&1 || $A press Control+a >/dev/null 2>&1
sleep 0.8
echo "after-ctrla=$(pval "$FSTATE")"
shot 19c-ctrla-selected

echo "=== collapse with End, then Shift+ArrowLeft x3 ==="
$A press End >/dev/null 2>&1; sleep 0.3
echo "after-end=$(pval "$FSTATE")"
$A press Shift+ArrowLeft >/dev/null 2>&1; sleep 0.35
$A press Shift+ArrowLeft >/dev/null 2>&1; sleep 0.35
$A press Shift+ArrowLeft >/dev/null 2>&1; sleep 0.8
echo "after-shiftarrows=$(pval "$FSTATE")"
shot 19c-shiftarrow-selected

echo "=== Shift+Home (select all to start) ==="
$A press Shift+Home >/dev/null 2>&1; sleep 0.8
echo "after-shifthome=$(pval "$FSTATE")"
shot 19c-shifthome-selected

echo "=== ArrowRight alone (collapse to caret) ==="
$A press ArrowRight >/dev/null 2>&1; sleep 0.8
echo "after-arrow=$(pval "$FSTATE")"
shot 19c-caret-only

echo "=== pixel check: highlight #989AA4 delta vs caret-only ==="
cd /home/z/my-project && bun -e '
const sharp = require("sharp");
const files = ["agent-ctx/W20-A9-19c-field-focused.png","agent-ctx/W20-A9-19c-ctrla-selected.png","agent-ctx/W20-A9-19c-shiftarrow-selected.png","agent-ctx/W20-A9-19c-shifthome-selected.png","agent-ctx/W20-A9-19c-caret-only.png"];
(async () => {
  for (const f of files) {
    try {
      const { data } = await sharp(f).raw().toBuffer({ resolveWithObject: true });
      let n = 0;
      for (let p = 0; p < data.length; p += 4) {
        const r=data[p], g=data[p+1], b=data[p+2];
        if (Math.abs(r-152)<=14 && Math.abs(g-154)<=14 && Math.abs(b-164)<=18) n++;
      }
      console.log(f.split("/").pop()+": sel-color px="+n);
    } catch(e) { console.log(f, "ERR", e.message); }
  }
})();'
ERR=$($A errors 2>/dev/null | head -6)
echo "errors=[${ERR:-none}]"
echo DONE-S2
