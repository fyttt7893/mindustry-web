#!/bin/bash
# W13-D1b REDO: 03-settings-game (Game tab), 04-techtree, 05-techtree-node.
# Resumes the live in-game session (game running since 20:25).
cd /home/z/my-project
A="timeout 90 agent-browser --session w13d1b"
P=agent-ctx
LOG=$P/W13-D1b-browser-log.txt
DUMPJS=$P/W13-D1b-uidump2.js
ts() { date +%H:%M:%S; }
log() { echo "[$(ts)] $*" | tee -a $LOG; }
click() { $A mouse move $1 $2 >/dev/null 2>&1; sleep 0.15; $A mouse down left >/dev/null 2>&1; $A mouse up left >/dev/null 2>&1; }
uidump() { timeout 90 agent-browser --session w13d1b eval "$(cat $DUMPJS)" > $P/W13-D1b-uidump-tmp.json 2>/dev/null; }
# find button by text among entries with x>threshold (dialog column; avoids the
# always-"visible" main-menu column at x=243 and the phantom top-left Back)
btn2() { python3 - "$1" "${2:-400}" <<'PYEOF'
import json,re,sys
pat=re.compile('^'+re.escape(sys.argv[1])+'$')
thr=int(sys.argv[2])
try:
    raw=open('agent-ctx/W13-D1b-uidump-tmp.json').read().strip()
    d=json.loads(json.loads(raw)) if raw.startswith('"') else json.loads(raw)
except Exception:
    print('None None'); sys.exit()
cands=[e for e in d if e.get('t') and pat.search(e['t']) and e['x']>thr and e['y']>0]
if cands: print(cands[0]['x'], cands[0]['y'])
else: print('None None')
PYEOF
}
nodebtn() { python3 <<'PYEOF'
import json
try:
    raw=open('agent-ctx/W13-D1b-uidump-tmp.json').read().strip()
    d=json.loads(json.loads(raw)) if raw.startswith('"') else json.loads(raw)
except Exception: d=[]
c=[e for e in d if not e.get('t') and e.get('cls','')=='ImageButton' and 30<=e.get('w',0)<=95 and 100<e['x']<1150 and 50<e['y']<470]
if c: print(c[len(c)//2]['x'], c[len(c)//2]['y'])
else: print('None None')
PYEOF
}

ST=$($A eval "(()=>{try{return 'isGame='+String(__game.state.isGame)+' research='+String(__game.UI.research.isShown())}catch(e){return 'ERR '+e.message}})()" 2>/dev/null)
log "REDO state: $ST"
case "$ST" in *research=true*) ;; *) $A press Escape >/dev/null 2>&1; sleep 1.2;; esac

# ---------- tech tree via pause menu Research ----------
RES=$($A eval "(()=>{try{return String(__game.UI.research.isShown())}catch(e){return 'ERR '+e.message}})()" 2>/dev/null)
log "research shown: $RES"
if [ "$RES" != "true" ]; then
  uidump
  RXY=$(btn2 'Research'); log "Research at $RXY"; set -- $RXY
  if [ "$1" = "None" ]; then
    # maybe pause menu not open; try escape again
    $A press Escape >/dev/null 2>&1; sleep 1.2; uidump
    RXY=$(btn2 'Research'); log "Research(2) at $RXY"; set -- $RXY
  fi
  [ "$1" != "None" ] && click $1 $2 && sleep 2.0
  RES=$($A eval "(()=>{try{return String(__game.UI.research.isShown())}catch(e){return 'ERR '+e.message}})()" 2>/dev/null)
  log "research shown after click: $RES"
fi
$A screenshot $P/W13-D1b-04-techtree.png >/dev/null 2>&1
log "04-techtree captured"
uidump; cp $P/W13-D1b-uidump-tmp.json $P/W13-D1b-uidump-techtree.json
NXY=$(nodebtn); log "node at $NXY"; set -- $NXY
if [ "$1" != "None" ]; then
  $A mouse move $1 $2 >/dev/null 2>&1; sleep 1.8
  $A screenshot $P/W13-D1b-05-techtree-node.png >/dev/null 2>&1
  log "05-techtree-node captured (hover at $1 $2)"
fi
$A press Escape >/dev/null 2>&1; sleep 1.0
$A press Escape >/dev/null 2>&1; sleep 1.0

# ---------- settings Game tab via pause menu ----------
uidump
SXY=$(btn2 'Settings'); log "Settings(pause) at $SXY"; set -- $SXY
if [ "$1" = "None" ]; then $A press Escape >/dev/null 2>&1; sleep 1.2; uidump; SXY=$(btn2 'Settings'); log "Settings(pause2) at $SXY"; set -- $SXY; fi
[ "$1" != "None" ] && click $1 $2 && sleep 1.6
uidump
GXY=$(btn2 'Game'); log "Game(tab) at $GXY"; set -- $GXY
[ "$1" != "None" ] && click $1 $2 && sleep 1.6
$A screenshot $P/W13-D1b-03-settings-game.png >/dev/null 2>&1
log "03-settings-game captured"
$A press Escape >/dev/null 2>&1; sleep 0.8
$A press Escape >/dev/null 2>&1; sleep 0.8

timeout 90 agent-browser --session w13d1b console > $P/W13-D1b-console.txt 2>&1
log "REDO COMPLETE"
