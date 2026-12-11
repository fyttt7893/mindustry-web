#!/bin/bash
# W20-A9 S1-B2: #19 TextField Ctrl+A highlight + shift+arrows — correct field via keyboardFocus
source /home/z/my-project/agent-ctx/tmp-w20a9/lib.sh W20-A9

FSTATE='(() => { const g=window.__game; const s=g.scene; const f=s.getKeyboardFocus&&s.getKeyboardFocus();
  if(!f||f.constructor.name!=="TextField") return JSON.stringify({err:"no-kbfocus"});
  const ae=document.activeElement;
  return JSON.stringify({text:f.getText(), cursor:f.cursor, selStart:f.selectionStart, hasSel:f.hasSelection,
    sel: f.hasSelection? f.textStr.slice(Math.min(f.cursor,f.selectionStart),Math.max(f.cursor,f.selectionStart)) : "",
    domFocus: ae? ae.tagName+(ae.type?("/"+ae.type):"") : null,
    domSel: ae&&ae.tagName==="INPUT"? [ae.selectionStart,ae.selectionEnd] : null}); })()'

echo "--- focus search field in loadGame dialog ---"
pval '(() => { const g=window.__game; g.UI.loadGame.show(); return "shown"; })()' >/dev/null
sleep 1
moveto 320 71; press 320 71; sleep 0.25; release 320 71; sleep 0.6
echo "after-click=$(pval "$FSTATE")"
pval '(() => { const g=window.__game; const f=g.scene.getKeyboardFocus(); if(f&&f.constructor.name==="TextField"){ f.setText("hello world mindustry"); } return "set"; })()' >/dev/null
sleep 0.3
echo "after-settext=$(pval "$FSTATE")"
shot 19-field-focused

echo "--- Ctrl+A (trusted CDP key) ---"
$A press Control+a >/dev/null 2>&1
sleep 0.6
echo "after-ctrla=$(pval "$FSTATE")"
shot 19-ctrla-selected

echo "--- Shift+ArrowRight x2 ---"
$A press Shift+ArrowRight >/dev/null 2>&1; sleep 0.35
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

echo "--- pixel check: highlight #989AA4 in ctrla/shiftarrow shots ---"
cd /home/z/my-project && bun -e '
const sharp = require("sharp");
const files = ["agent-ctx/W20-A9-19-ctrla-selected.png","agent-ctx/W20-A9-19-shiftarrow-selected.png","agent-ctx/W20-A9-19-shifthome-selected.png","agent-ctx/W20-A9-19-caret-only.png","agent-ctx/W20-A9-19-field-focused.png"];
(async () => {
  for (const f of files) {
    try {
      const { data, info } = await sharp(f).raw().toBuffer({ resolveWithObject: true });
      let n = 0;
      for (let p = 0; p < data.length; p += 4) {
        const r=data[p], g=data[p+1], b=data[p+2];
        if (Math.abs(r-152)<=14 && Math.abs(g-154)<=14 && Math.abs(b-164)<=18) n++;
      }
      console.log(f.split("/").pop()+": selection-color pixels="+n);
    } catch(e) { console.log(f, "ERR", e.message); }
  }
})();'
ERR=$($A errors 2>/dev/null | head -6)
echo "errors=[${ERR:-none}]"
echo DONE-S1B2
