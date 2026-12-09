#!/bin/bash
# W13-D1b capture session @1280x577 (SHORT). All clicks uidump-driven.
cd /home/z/my-project
A="timeout 90 agent-browser --session w13d1b"
P=agent-ctx
LOG=$P/W13-D1b-browser-log.txt
DUMPJS=$P/W13-D1b-uidump2.js
ts() { date +%H:%M:%S; }
log() { echo "[$(ts)] $*" | tee -a $LOG; }
have() { [ -f "$1" ] && [ $(stat -c%s "$1") -gt 60000 ]; }
click() { $A mouse move $1 $2 >/dev/null 2>&1; sleep 0.15; $A mouse down left >/dev/null 2>&1; $A mouse up left >/dev/null 2>&1; }
uidump() { timeout 90 agent-browser --session w13d1b eval "$(cat $DUMPJS)" > $P/W13-D1b-uidump-tmp.json 2>/dev/null; }
# find a button by exact/regex text; prints "x y"
btn() { python3 - "$1" "${2:-exact}" <<'PYEOF'
import json,re,sys
pat=re.compile('^'+re.escape(sys.argv[1])+'$' if sys.argv[2]=='exact' else sys.argv[1])
try:
    raw=open('agent-ctx/W13-D1b-uidump-tmp.json').read().strip()
    d=json.loads(json.loads(raw)) if raw.startswith('"') else json.loads(raw)
except Exception as e:
    print('None None'); sys.exit()
for e in d:
    if e.get('t') and pat.search(e['t']) and e['x']>0 and e['y']>0:
        print(e['x'], e['y']); break
else: print('None None')
PYEOF
}
# find a node-ish button (no text, ~40-90px) for tech tree hover
nodebtn() { python3 <<'PYEOF'
import json
try:
    raw=open('agent-ctx/W13-D1b-uidump-tmp.json').read().strip()
    d=json.loads(json.loads(raw)) if raw.startswith('"') else json.loads(raw)
except Exception: d=[]
cands=[e for e in d if not e.get('t') and e.get('cls','').endswith('Button') and 30<=e.get('w',0)<=95 and e['x']>150 and e['y']>60]
if cands: print(cands[len(cands)//2]['x'], cands[len(cands)//2]['y'])
else: print('None None')
PYEOF
}

if have $P/W13-D1b-08-gz-ingame.png && have $P/W13-D1b-04-techtree.png && have $P/W13-D1b-02-settings-graphics.png && have $P/W13-D1b-00-menu.png; then log "ALL CAPTURES EXIST — dump console + exit"; timeout 90 agent-browser --session w13d1b console > $P/W13-D1b-console.txt 2>&1; exit 0; fi

# ---------- 0. boot @1280x577 ----------
$A open about:blank >/dev/null 2>&1; sleep 0.5
$A set viewport 1280 577 >/dev/null 2>&1; sleep 0.5
$A open http://localhost:3000 >/dev/null 2>&1
r=""
for i in $(seq 1 30); do sleep 3; r=$($A eval "typeof window.__game" 2>/dev/null | tr -d '"'); [ "$r" = "object" ] && break; done
log "boot=$r"
[ "$r" = "object" ] || { log "BOOT FAILED"; exit 1; }
sleep 8
if have $P/W13-D1b-00-menu.png; then log "00-menu already captured"; else
$A screenshot $P/W13-D1b-00-menu.png >/dev/null 2>&1
fi
DIM=$(python3 -c "from PIL import Image; print('%dx%d'%Image.open('agent-ctx/W13-D1b-00-menu.png').size)")
log "00-menu captured ($DIM)"
case "$DIM" in 1280x577) ;; *) log "VIEWPORT WRONG ($DIM) — trying to continue";; esac

# ---------- 1. settings: main rows → graphics → game ----------
uidump
SXY=$(btn 'Settings'); log "Settings at $SXY"; set -- $SXY
if [ "$1" = "None" ]; then log "SETTINGS NOT FOUND — dump menu state"; cp $P/W13-D1b-uidump-tmp.json $P/W13-D1b-uidump-menu.json; exit 2; fi
cp $P/W13-D1b-uidump-tmp.json $P/W13-D1b-uidump-menu.json
click $1 $2; sleep 1.6
if have $P/W13-D1b-01-settings.png; then log "01 skip"; else $A screenshot $P/W13-D1b-01-settings.png >/dev/null 2>&1; log "01-settings captured"; fi
uidump; cp $P/W13-D1b-uidump-tmp.json $P/W13-D1b-uidump-settings.json
GXY=$(btn 'Graphics'); log "Graphics at $GXY"; set -- $GXY
[ "$1" != "None" ] && click $1 $2 && sleep 1.6
if have $P/W13-D1b-02-settings-graphics.png; then log "02 skip"; else $A screenshot $P/W13-D1b-02-settings-graphics.png >/dev/null 2>&1; log "02-settings-graphics captured"; fi
uidump; cp $P/W13-D1b-uidump-tmp.json $P/W13-D1b-uidump-graphics.json
BXY=$(btn 'Back'); log "Back at $BXY"; set -- $BXY
[ "$1" != "None" ] && click $1 $2 && sleep 1.3
uidump
GXY=$(btn 'Game'); log "Game at $GXY"; set -- $GXY
[ "$1" != "None" ] && click $1 $2 && sleep 1.6
if have $P/W13-D1b-03-settings-game.png; then log "03 skip"; else $A screenshot $P/W13-D1b-03-settings-game.png >/dev/null 2>&1; log "03-settings-game captured"; fi
uidump; cp $P/W13-D1b-uidump-tmp.json $P/W13-D1b-uidump-game.json
$A press Escape >/dev/null 2>&1; sleep 0.8
$A press Escape >/dev/null 2>&1; sleep 1.2

# ---------- 2. tech tree from menu (Database) ----------
uidump
DXY=$(btn 'Database'); log "Database at $DXY"; set -- $DXY
[ "$1" != "None" ] && click $1 $2 && sleep 2.2
RES=$($A eval "(()=>{try{return 'shown='+String(__game.UI.research.isShown())}catch(e){return 'ERR '+e.message}})()" 2>/dev/null)
log "research: $RES"
if have $P/W13-D1b-04-techtree.png; then log "04 skip"; else $A screenshot $P/W13-D1b-04-techtree.png >/dev/null 2>&1; log "04-techtree captured"; fi
uidump; cp $P/W13-D1b-uidump-tmp.json $P/W13-D1b-uidump-techtree.json
NXY=$(nodebtn); log "node at $NXY"; set -- $NXY
if [ "$1" != "None" ]; then
  $A mouse move $1 $2 >/dev/null 2>&1; sleep 1.6
  if have $P/W13-D1b-05-techtree-node.png; then log "05 skip"; else $A mouse move $1 $2 >/dev/null 2>&1; sleep 1.6; $A screenshot $P/W13-D1b-05-techtree-node.png >/dev/null 2>&1; log "05-techtree-node captured (hover)"; fi
fi
$A press Escape >/dev/null 2>&1; sleep 1.0
$A press Escape >/dev/null 2>&1; sleep 1.0

# ---------- 3. GZ in-game: fps on + launch ----------
FPS=$($A eval "(()=>{try{__game.Core.settings.put('fps',true);return 'ok'}catch(e){return 'ERR '+e.message}})()" 2>/dev/null)
log "fps=$FPS"
uidump
PXY=$(btn 'Play'); log "Play at $PXY"; set -- $PXY
[ "$1" != "None" ] && click $1 $2 && sleep 2.0
uidump
SXY=$(btn 'Serpulo'); log "Serpulo card at $SXY"; set -- $SXY
[ "$1" != "None" ] && click $1 $2 && sleep 1.2
uidump
OKXY=$(btn 'OK'); log "OK at $OKXY"; set -- $OKXY
[ "$1" != "None" ] && click $1 $2 && sleep 2.2
SEL=$($A eval "(()=>{try{const c=__game.UI.campaign;return 'planet='+c.planet.name}catch(e){return 'ERR '+e.message}})()" 2>/dev/null)
log "after OK: $SEL"
SEL2=$($A eval "(()=>{try{const c=__game.UI.campaign;const s=c.planet.getStartSector();if(!s)return 'NO-SECTOR';c.selectSector(s);return 'sel preset='+String(s.preset&&s.preset.name)}catch(e){return 'ERR '+e.message}})()" 2>/dev/null)
log "sector: $SEL2"
if have $P/W13-D1b-06-planet-gz.png; then log "06 skip"; else $A screenshot $P/W13-D1b-06-planet-gz.png >/dev/null 2>&1; fi
LP=$($A eval "(()=>{try{__game.UI.campaign.playSelected();return 'launched'}catch(e){return 'ERR '+e.message}})()" 2>/dev/null)
log "playSelected: $LP"
ING=0
for i in $(seq 1 40); do sleep 3; r=$($A eval "window.__game&&window.__game.state.isGame" 2>/dev/null); [ "$r" = "true" ] && ING=1 && break; done
log "IN_GAME=$ING after ~$((i*3))s"
[ "$ING" = "1" ] || { log "LAUNCH FAILED"; timeout 90 agent-browser --session w13d1b console > $P/W13-D1b-console.txt 2>&1; exit 3; }
sleep 9
if have $P/W13-D1b-07-gz-ingame-early.png; then log "07 skip"; else $A screenshot $P/W13-D1b-07-gz-ingame-early.png >/dev/null 2>&1; fi
sleep 6
if have $P/W13-D1b-08-gz-ingame.png; then log "08 skip"; else $A screenshot $P/W13-D1b-08-gz-ingame.png >/dev/null 2>&1; fi
log "07/08 GZ in-game captured"
uidump; cp $P/W13-D1b-uidump-tmp.json $P/W13-D1b-uidump-gz.json
python3 - "$P/W13-D1b-uidump-gz.json" <<'PYEOF' | tee -a $LOG
import json,sys
try:
    raw=open(sys.argv[1]).read().strip()
    d=json.loads(json.loads(raw)) if raw.startswith('"') else json.loads(raw)
except Exception: d=[]
hits=[e for e in d if e.get('t') and any(k in e['t'] for k in ['Obtain','Build','Wave','Waiting','FPS','Mem','Mine','opper','Move'])]
print('GZ-LABELS:', ' | '.join(repr(e['t'])[:50]+'@'+str(e['x'])+','+str(e['y']) for e in hits[:12]) or 'NONE')
PYEOF

# ---------- 4. wrap up ----------
timeout 90 agent-browser --session w13d1b console > $P/W13-D1b-console.txt 2>&1
log "console dumped"
log "CAPTURE COMPLETE"
