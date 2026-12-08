#!/bin/bash
# W13-D1 run 2: remaining captures after HMR-storm wedge (menu/settings already
# have 01/02 but recapture all quickly; then GZ in-game + tech tree).
cd /home/z/my-project
A="timeout 60 agent-browser --session w13d1"
LOG=agent-ctx/W13-D1-browser-log.txt
P=agent-ctx
DUMPJS=agent-ctx/W12-D1b-uidump.js
ts() { date +%H:%M:%S; }
log() { echo "[$(ts)] $*" | tee -a $LOG; }
click() { $A mouse move $1 $2 >/dev/null 2>&1; sleep 0.12; $A mouse down left >/dev/null 2>&1; $A mouse up left >/dev/null 2>&1; }
uidump() { timeout 60 agent-browser --session w13d1 eval "$(cat $DUMPJS)" > $P/W13-D1-uidump-tmp.json 2>/dev/null; }
btn() { python3 - "$1" <<'PYEOF'
import json,re,sys
pat=re.compile(sys.argv[1])
try: d=json.loads(json.loads(open('agent-ctx/W13-D1-uidump-tmp.json').read()))
except Exception: print('None None'); sys.exit()
for e in d:
    if e['cls']=='TextButton' and pat.search(e['t']): print(e['x'], e['y']); break
else: print('None None')
PYEOF
}

# ---------- boot ----------
$A open http://localhost:3000 >/dev/null 2>&1
r=""
for i in $(seq 1 30); do sleep 3; r=$($A eval "typeof window.__game" 2>/dev/null | tr -d '"'); [ "$r" = "object" ] && break; done
log "RUN2 boot=$r"
[ "$r" = "object" ] || { log "RUN2 BOOT FAILED"; exit 1; }
sleep 7

# ---------- menu ----------
$A screenshot $P/W13-D1-01-menu.png >/dev/null 2>&1
log "RUN2 01-menu recaptured"
FPS=$($A eval "(()=>{try{__game.Core.settings.put('fps',true);return 'ok'}catch(e){return 'ERR '+e.message}})()" 2>/dev/null)
log "RUN2 fps=$FPS"

# ---------- settings: main → graphics → game ----------
click 243 394; sleep 1.6
$A screenshot $P/W13-D1-02-settings.png >/dev/null 2>&1
log "RUN2 02-settings captured"
uidump
GXY=$(btn '^Graphics$'); log "RUN2 Graphics at $GXY"; set -- $GXY
[ "$1" != "None" ] && click $1 $2 && sleep 1.5
$A screenshot $P/W13-D1-03-settings-graphics.png >/dev/null 2>&1
log "RUN2 03-settings-graphics captured"
uidump
BXY=$(btn '^Back$'); log "RUN2 Back at $BXY"; set -- $BXY
[ "$1" != "None" ] && click $1 $2 && sleep 1.3
uidump
GXY=$(btn '^Game$'); log "RUN2 Game at $GXY"; set -- $GXY
[ "$1" != "None" ] && click $1 $2 && sleep 1.5
$A screenshot $P/W13-D1-04-settings-game.png >/dev/null 2>&1
log "RUN2 04-settings-game captured"
uidump; cp $P/W13-D1-uidump-tmp.json $P/W13-D1-uidump-game.json
$A press Escape >/dev/null 2>&1; sleep 0.9
$A press Escape >/dev/null 2>&1; sleep 0.9

# ---------- campaign: first-run dialog (card select via 320px button) → GZ launch ----------
click 243 114; sleep 1.4
click 473 114; sleep 2
uidump; cp $P/W13-D1-uidump-tmp.json $P/W13-D1-uidump-firstrun.json
# the campaign card buttons are 320 wide; the planet-select toggles are 200 wide
SXY=$(python3 - <<'PYEOF'
import json
try: d=json.loads(json.loads(open('agent-ctx/W13-D1-uidump-tmp.json').read()))
except Exception: d=[]
for e in d:
    if e['t']=='Serpulo' and e['cls']=='TextButton' and e['w']>=300: print(e['x'], e['y']); break
else: print('None None')
PYEOF
)
log "RUN2 serpulo card at $SXY"
set -- $SXY
[ "$1" != "None" ] && click $1 $2 && sleep 1
uidump
OKXY=$(python3 - <<'PYEOF'
import json
try: d=json.loads(json.loads(open('agent-ctx/W13-D1-uidump-tmp.json').read()))
except Exception: d=[]
for e in d:
    if e['t']=='OK' and e['cls']=='TextButton': print(e['x'], e['y']); break
else: print('None None')
PYEOF
)
log "RUN2 OK at $OKXY"
set -- $OKXY
[ "$1" != "None" ] && click $1 $2 && sleep 2.2
SEL=$($A eval "(()=>{try{const c=__game.UI.campaign;return 'planet='+c.planet.name+' sectors='+c.planet.sectors.length}catch(e){return 'ERR '+e.message}})()" 2>/dev/null)
log "RUN2 after OK: $SEL"
# select GZ (getStartSector on the now-serpulo dialog) + launch
SEL2=$($A eval "(()=>{try{const c=__game.UI.campaign;const s=c.planet.getStartSector();if(!s)return 'NO-SECTOR';c.selectSector(s);return 'sel preset='+String(s.preset&&s.preset.name)}catch(e){return 'ERR '+e.message}})()" 2>/dev/null)
log "RUN2 sector: $SEL2"
$A screenshot $P/W13-D1-05-planet-gz-selected.png >/dev/null 2>&1
LP=$($A eval "(()=>{try{__game.UI.campaign.playSelected();return 'launched'}catch(e){return 'ERR '+e.message}})()" 2>/dev/null)
log "RUN2 playSelected: $LP"
ING=0
for i in $(seq 1 40); do sleep 3; r=$($A eval "window.__game&&window.__game.state.isGame" 2>/dev/null); [ "$r" = "true" ] && ING=1 && break; done
log "RUN2 IN_GAME=$ING after ~$((i*3))s"
if [ "$ING" != "1" ]; then
  log "RUN2 playSelected failed — trying Launch button click"
  uidump
  LXY=$(python3 - <<'PYEOF'
import json
try: d=json.loads(json.loads(open('agent-ctx/W13-D1-uidump-tmp.json').read()))
except Exception: d=[]
for e in d:
    if e['cls']=='TextButton' and ('launch' in e['t'].lower() or e['t'] in ('Go','Resume')): print(e['x'], e['y']); break
else: print('None None')
PYEOF
)
  log "RUN2 Launch at $LXY"; set -- $LXY
  [ "$1" != "None" ] && click $1 $2
  for i in $(seq 1 30); do sleep 3; r=$($A eval "window.__game&&window.__game.state.isGame" 2>/dev/null); [ "$r" = "true" ] && ING=1 && break; done
  log "RUN2 IN_GAME(2)=$ING"
fi
[ "$ING" = "1" ] || { log "RUN2 LAUNCH FAILED — console dump + exit"; timeout 60 agent-browser --session w13d1 console > $P/W13-D1-console-early2.txt 2>&1; exit 1; }
sleep 9
$A screenshot $P/W13-D1-06-gz-ingame-early.png >/dev/null 2>&1
sleep 7
$A screenshot $P/W13-D1-07-gz-ingame.png >/dev/null 2>&1
log "RUN2 06/07 GZ in-game captured"
uidump; cp $P/W13-D1-uidump-tmp.json $P/W13-D1-uidump-gz.json
python3 - "$P/W13-D1-uidump-gz.json" <<'PYEOF' | tee -a $LOG
import json,sys
d=json.loads(json.loads(open(sys.argv[1]).read()))
hits=[e for e in d if any(k in e['t'] for k in ['Obtain','Build','Wave','Waiting','FPS','Mem','Mine','opper'])]
print('GZ-LABELS:', ' | '.join(repr(e['t'])[:60]+'@'+str(e['x'])+','+str(e['y']) for e in hits[:12]) or 'NONE')
PYEOF

# ---------- tech tree ----------
$A press j >/dev/null 2>&1; sleep 2
RES=$($A eval "(()=>{try{return 'shown='+String(__game.UI.research.isShown())}catch(e){return 'ERR '+e.message}})()" 2>/dev/null)
log "RUN2 research: $RES"
$A screenshot $P/W13-D1-08-techtree.png >/dev/null 2>&1
log "RUN2 08-techtree captured"
uidump; cp $P/W13-D1-uidump-tmp.json $P/W13-D1-uidump-techtree.json
NXY=$(python3 - <<'PYEOF'
import json
try: d=json.loads(json.loads(open('agent-ctx/W13-D1-uidump-techtree.json').read()))
except Exception: d=[]
c=[e for e in d if e['cls']=='TextButton' and any(k in e['t'] for k in ['Mechanical','Conveyor','Duo','Drill','Copper'])]
print(f"{c[0]['x']} {c[0]['y']}" if c else 'None None')
PYEOF
)
log "RUN2 node at $NXY"; set -- $NXY
[ "$1" != "None" ] && click $1 $2 && sleep 1.5
$A screenshot $P/W13-D1-09-techtree-node.png >/dev/null 2>&1
log "RUN2 09-techtree-node captured"
uidump; cp $P/W13-D1-uidump-tmp.json $P/W13-D1-uidump-ttnode.json

# ---------- wrap up ----------
timeout 60 agent-browser --session w13d1 console > $P/W13-D1-console.txt 2>&1
log "RUN2 console dumped"
log "RUN2 COMPLETE (browser left open — crops offline next, then quit)"
