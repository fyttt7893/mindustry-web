#!/bin/bash
# W20R-R3 S1: #19 REDO — TextField Ctrl+A highlight + shift+arrows/Home/End
# v3 strategy (from A9 post-mortem): raw CDP key events WITH windowsVirtualKeyCode
# + CROP pixel check around the field (absolute count was noise: 196px UI background)
source /home/z/my-project/agent-ctx/tmp-w20r3/lib.sh W20R-R3
CDPTS=/home/z/my-project/agent-ctx/W19-R1-cdp.ts
KEYS=/home/z/my-project/agent-ctx/tmp-w20a9/cdp-keys.ts

FSTATE='(() => { const g=window.__game; const s=g.scene; const f=s.getKeyboardFocus&&s.getKeyboardFocus();
  if(!f||f.constructor.name!=="TextField") return JSON.stringify({err:"no-kbfocus", focus: f?f.constructor.name:String(f)});
  const ae=document.activeElement;
  return JSON.stringify({text:f.getText(), cursor:f.cursor, selStart:f.selectionStart, hasSel:f.hasSelection,
    sel: f.hasSelection? f.textStr.slice(Math.min(f.cursor,f.selectionStart),Math.max(f.cursor,f.selectionStart)) : "",
    domFocus: ae? ae.tagName+(ae.type?("/"+ae.type):"") : null,
    domSel: ae&&ae.tagName==="INPUT"? [ae.selectionStart,ae.selectionEnd] : null}); })()'

# field center + bounds (for crop)
FIELDB='(() => { const g=window.__game; const dlg=g.UI.loadGame;
  function find(el, out) { if(!el) return out; if(el.constructor && el.constructor.name==="TextField") out.push(el);
    for(const c of (el.children||[])) find(c, out); return out; }
  const f=find(dlg, [])[0]; if(!f) return JSON.stringify({err:"no-field"});
  const v=f.localToStageCoordinates({x:0,y:0});
  return JSON.stringify({cx:Math.round(v.x+f.getWidth()/2), cy:Math.round(v.y+f.getHeight()/2),
    x:Math.round(v.x), y:Math.round(v.y), w:Math.round(f.getWidth()), h:Math.round(f.getHeight())}); })()'

$A set viewport 800 450 >/dev/null 2>&1
$A open "http://localhost:3000/" >/dev/null 2>&1
S=$(waitmenu 90); echo "state=$S"
if [ "$S" != "MENU" ] && [ "$S" != "PLAY" ]; then echo "ABORT: no menu"; exit 1; fi
sleep 2
shot 19-00-menu

echo "=== open loadGame dialog + focus field ==="
pval '(() => { const g=window.__game; g.UI.loadGame.show(); return "shown"; })()' >/dev/null
sleep 1.2
FB=$(pval "$FIELDB"); echo "field=$FB"
read FX FY <<EOF
$(echo "$FB" | python3 -c "import json,sys; s=sys.stdin.read().strip();
d=None
for _ in range(3):
    try:
        d=json.loads(s)
        if isinstance(d,str): s=d; continue
        break
    except Exception: break
print(d.get('cx',400), d.get('cy',60))")
EOF
echo "field center=($FX,$FY)"
rclick $FX $FY
echo "after-click=$(pval "$FSTATE")"
pval '(() => { const g=window.__game; const f=g.scene.getKeyboardFocus(); if(f&&f.constructor.name==="TextField"){ f.setText("hello world mindustry"); } return "set"; })()' >/dev/null
sleep 0.4
echo "after-settext=$(pval "$FSTATE")"
shot 19-01-field-focused

echo "=== resolve page CDP ws for raw keys ==="
CDPURL=$($A get cdp-url 2>/dev/null | tr -d '"')
ORIGIN=$(echo "$CDPURL" | sed 's|ws://|http://|; s|/devtools.*||')
PAGEWS=$(bun "$CDPTS" targets "$ORIGIN" 2>/dev/null | rg 'localhost:3000' | head -1 | awk -F'\t' '{print $3}')
echo "page-ws=$PAGEWS"
[ -z "$PAGEWS" ] && { echo NO-PAGE-WS; exit 1; }

echo "=== Ctrl+A via raw CDP key (vk 65) ==="
bun "$KEYS" "$PAGEWS" ctrl+a
sleep 0.8
echo "after-ctrla=$(pval "$FSTATE")"
shot 19-02-ctrla-selected

echo "=== End (collapse) then Shift+ArrowLeft x3 ==="
bun "$KEYS" "$PAGEWS" end
sleep 0.4
echo "after-end=$(pval "$FSTATE")"
bun "$KEYS" "$PAGEWS" shift+left shift+left shift+left
sleep 0.8
echo "after-shiftarrows=$(pval "$FSTATE")"
shot 19-03-shiftarrow-selected

echo "=== Shift+End (select to end) ==="
bun "$KEYS" "$PAGEWS" home >/dev/null 2>&1
sleep 0.4
bun "$KEYS" "$PAGEWS" shift+end
sleep 0.8
echo "after-shiftend=$(pval "$FSTATE")"
shot 19-04-shiftend-selected

echo "=== ArrowRight alone (collapse) ==="
bun "$KEYS" "$PAGEWS" right
sleep 0.8
echo "after-arrowright=$(pval "$FSTATE")"
shot 19-05-caret-only

echo "=== crop pixel check: highlight #989AA4 within field bounds ==="
cd /home/z/my-project && FB="$FB" bun -e '
const sharp = require("sharp");
let fb = {};
try { fb = JSON.parse(process.env.FB || "{}"); } catch(e) {}
const x0 = Math.max(0, (fb.x||100) - 8), y0 = Math.max(0, (fb.y||40) - 8);
const w = (fb.w||400) + 16, h = (fb.h||30) + 16;
const files = ["19-01-field-focused","19-02-ctrla-selected","19-03-shiftarrow-selected","19-04-shiftend-selected","19-05-caret-only"];
(async () => {
  for (const f of files) {
    try {
      const { data, info } = await sharp(`agent-ctx/W20R-R3-${f}.png`)
        .extract({ left: x0, top: y0, width: Math.min(w, 800-x0), height: Math.min(h, 450-y0) })
        .raw().toBuffer({ resolveWithObject: true });
      let n = 0;
      for (let p = 0; p < data.length; p += 4) {
        const r=data[p], g=data[p+1], b=data[p+2];
        if (Math.abs(r-152)<=16 && Math.abs(g-154)<=16 && Math.abs(b-164)<=20) n++;
      }
      console.log(`${f}: sel-color px in field crop = ${n} (crop ${Math.min(w,800-x0)}x${Math.min(h,450-y0)})`);
    } catch(e) { console.log(f, "ERR", e.message); }
  }
})();'
ERR=$($A errors 2>/dev/null | head -6)
echo "errors=[${ERR:-none}]"
echo DONE-S1
