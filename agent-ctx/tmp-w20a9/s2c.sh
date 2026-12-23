#!/bin/bash
# W20-A9 S2c: #19 TextField Ctrl+A highlight + shift+arrows — v3 using RAW CDP keys
# (agent-browser press omits windowsVirtualKeyCode -> native caret/select-all
#  default actions never ran in v1/v2 attempts; cdp-keys.ts fixes that).
source /home/z/my-project/agent-ctx/tmp-w20a9/lib.sh W20-A9
CDPTS=/home/z/my-project/agent-ctx/W19-R1-cdp.ts
KEYS=/home/z/my-project/agent-ctx/tmp-w20a9/cdp-keys.ts

FSTATE='(() => { const g=window.__game; const s=g.scene; const f=s.getKeyboardFocus&&s.getKeyboardFocus();
  if(!f||f.constructor.name!=="TextField") return JSON.stringify({err:"no-kbfocus", focus: f?f.constructor.name:String(f)});
  const ae=document.activeElement;
  return JSON.stringify({text:f.getText(), cursor:f.cursor, selStart:f.selectionStart, hasSel:f.hasSelection,
    sel: f.hasSelection? f.textStr.slice(Math.min(f.cursor,f.selectionStart),Math.max(f.cursor,f.selectionStart)) : "",
    domFocus: ae? ae.tagName+(ae.type?("/"+ae.type):"") : null,
    domSel: ae&&ae.tagName==="INPUT"? [ae.selectionStart,ae.selectionEnd] : null}); })()'

FIELD='(() => { const g=window.__game; const dlg=g.UI.loadGame;
  function find(el, out) { if(!el) return out; if(el.constructor && el.constructor.name==="TextField") out.push(el);
    for(const c of (el.children||[])) find(c, out); return out; }
  const f=find(dlg, [])[0]; if(!f) return JSON.stringify({err:"no-field"});
  const v=f.localToStageCoordinates({x:0,y:0});
  return JSON.stringify({x:Math.round(v.x+f.getWidth()/2), y:Math.round(v.y+f.getHeight()/2)}); })()'

echo "=== open + wait menu ==="
$A set viewport 800 450 >/dev/null 2>&1
$A open "http://localhost:3000/" >/dev/null 2>&1
S=$(waitmenu 60); echo "state=$S"
if [ "$S" != "MENU" ] && [ "$S" != "PLAY" ]; then echo "ABORT: no menu"; exit 1; fi
sleep 2
shot 20-menu-version

echo "=== open loadGame dialog + focus field ==="
pval '(() => { const g=window.__game; g.UI.loadGame.show(); return "shown"; })()' >/dev/null
sleep 1.2
echo "field=$(pval "$FIELD")"
read FX FY <<EOF
$(pval "$FIELD" | python3 -c "import json,sys; s=sys.stdin.read().strip();
d=None
for _ in range(3):
    try:
        d=json.loads(s)
        if isinstance(d,str): s=d; continue
        break
    except Exception: break
print(d.get('x',0), d.get('y',0))")
EOF
echo "field center=($FX,$FY)"
rclick $FX $FY
echo "after-click=$(pval "$FSTATE")"
pval '(() => { const g=window.__game; const f=g.scene.getKeyboardFocus(); if(f&&f.constructor.name==="TextField"){ f.setText("hello world mindustry"); } return "set"; })()' >/dev/null
sleep 0.4
echo "after-settext=$(pval "$FSTATE")"
shot 19c-field-focused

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
shot 19c-ctrla-selected

echo "=== End (collapse) then Shift+ArrowLeft x3 ==="
bun "$KEYS" "$PAGEWS" end
sleep 0.4
echo "after-end=$(pval "$FSTATE")"
bun "$KEYS" "$PAGEWS" shift+left shift+left shift+left
sleep 0.8
echo "after-shiftarrows=$(pval "$FSTATE")"
shot 19c-shiftarrow-selected

echo "=== Shift+Home (select to start) ==="
bun "$KEYS" "$PAGEWS" shift+home
sleep 0.8
echo "after-shifthome=$(pval "$FSTATE")"
shot 19c-shifthome-selected

echo "=== ArrowRight alone (collapse) ==="
bun "$KEYS" "$PAGEWS" right
sleep 0.8
echo "after-arrowright=$(pval "$FSTATE")"
shot 19c-caret-only

echo "=== pixel check: highlight #989AA4 ==="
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
echo DONE-S2C
