#!/bin/bash
# W19-F2 session7: A8-#19 LoadGame search Ctrl+A + A6-#17 command mode box select
source /home/z/my-project/agent-ctx/tmp-w19f2/lib.sh
echo "[1] boot"
$A set viewport 1280 720 >/dev/null 2>&1
$A open http://localhost:3000/ >/dev/null 2>&1
S=none
for i in $(seq 1 25); do sleep 2; S=$(state); [ "$S" = '"MENU"' ] && break; done
echo "  state=$S"
[ "$S" != '"MENU"' ] && { shot 35-boot-fail; echo "BOOT-FAIL"; exit 2; }

echo "[2] A8-#19: LoadGame dialog search field + Ctrl+A"
probe "(() => { window.__game.UI.loadGame.show(); return 'shown'; })()"
sleep 1.2
dumpq l1; shot 35-loadgame
# find search TextField coords
TF=$(probe '(() => { const g=window.__game; let out=[];
  const walk=(el)=>{ let vis=true,p=el; while(p){ if(p.visible===false){vis=false;break;} p=p.parent; }
    if(vis && el.constructor && el.constructor.name==="TextField"){
      const c=el.localToStageCoordinates({x:el.width/2,y:el.height/2});
      out.push(Math.round(c.x)+","+Math.round(c.y)); }
    (el.children||[]).forEach(walk); };
  walk(g.scene.root); return out.slice(0,5).join(" "); })()')
echo "  textfields=$TF"
FIRST=$(echo "$TF" | awk '{print $1}')
if [ -n "$FIRST" ] && [ "$FIRST" != "" ]; then
  TX=$(echo "$FIRST" | cut -d, -f1); TY=$(echo "$FIRST" | cut -d, -f2)
  clickxy $TX $TY >/dev/null; sleep 0.6
  # set text via arc TextField API (typing each key via CDP is slow/unreliable on canvas)
  probe '(() => { const f=window.__game.scene.keyboardFocus;
    if(f && typeof f.setText==="function"){ f.setText("hello world"); f.setCursorPosition(3); return "set"; } return "noset"; })()'
  sleep 0.5
  shot 36-search-typed
  SEL0=$(probe '(() => { const g=window.__game; const f=g.scene.keyboardFocus;
    return JSON.stringify({focus:f?f.constructor.name:"none", text:f&&f.text?f.text:""}); })()')
  echo "  field=$SEL0"
  # Ctrl+A via CDP
  $A press Control+a >/dev/null 2>&1
  sleep 0.6
  SEL1=$(probe '(() => { const f=window.__game.scene.keyboardFocus;
    if(!f) return "nofocus";
    return JSON.stringify({text:f.text, selStart:f.selectionStart, selEnd:f.selectionEnd, sel:f.selection||"?", cursor:f.cursor}); })()')
  echo "  after-ctrl-a=$SEL1"
  shot 37-search-ctrla
  # shift+arrow extension (A8's other verified case)
  $A press Shift+End >/dev/null 2>&1
  sleep 0.5
  shot 37b-search-shiftend
fi

echo "[3] probe launch GZ for #17"
probe "(() => { window.__game.UI.loadGame.hide(); const g=window.__game; const d=g.UI.campaign;
  const gz=d.planet.sectors.find(s=>s.preset && s.preset.name==='groundZero');
  d.selectSector(gz); d.playSelected(); return 'LAUNCHING'; })()" >/dev/null
for i in $(seq 1 16); do sleep 1.5; S=$(state); [ "$S" = '"PLAY"' ] && break; done
echo "  state=$S"
[ "$S" != '"PLAY"' ] && { echo "LAUNCH-FAIL"; exit 3; }
sleep 3
# units on field?
probe '(() => { const g=window.__game; const d=g.state.rules.defaultTeam.data();
  return JSON.stringify({units:d.units.length, player:!!g.control.playerUnit()}); })()'
shot 38-gz-for-select

echo "[4] A6-#17: box select (drag) around player unit"
# player unit screen pos
PU=$(probe '(() => { const g=window.__game; const u=g.control.playerUnit(); if(!u) return "NO-UNIT";
  const r=g.renderer, cam=r.camera, c=document.querySelector("canvas");
  const v={x:u.x, y:u.y}; cam.project(v);
  const rect=c.getBoundingClientRect();
  return Math.round(rect.left+v.x)+" "+Math.round(rect.top+(rect.height-v.y)); })()')
echo "  player-unit@$PU"
if [ -n "$PU" ] && [ "$PU" != "NO-UNIT" ]; then
  PX=$(echo "$PU" | awk '{print $1}'); PY=$(echo "$PU" | awk '{print $2}')
  X0=$((PX-120)); Y0=$((PY-100)); X1=$((PX+120)); Y1=$((PY+100))
  $A mouse move $X0 $Y0 >/dev/null 2>&1; sleep 0.4
  $A mouse down left >/dev/null 2>&1; sleep 0.2
  $A mouse move $((X0+40)) $((Y0+30)) >/dev/null 2>&1; sleep 0.2
  $A mouse move $((X0+80)) $((Y0+60)) >/dev/null 2>&1; sleep 0.3
  shot 39-selectbox-mid
  $A mouse move $X1 $Y1 >/dev/null 2>&1; sleep 0.3
  shot 39-selectbox-mid2
  $A mouse up left >/dev/null 2>&1; sleep 1.2
  SEL=$(probe '(() => { const g=window.__game; const d=g.state.rules.defaultTeam.data();
    let sel=0; try { sel = g.control.input && g.control.input.selectedUnits ? g.control.input.selectedUnits.length : "?"; } catch(e){ sel="err"; }
    return JSON.stringify({units:d.units.length, selected:sel}); })()')
  echo "  selected=$SEL"
  shot 40-selected-units
fi
echo DONE-S7
