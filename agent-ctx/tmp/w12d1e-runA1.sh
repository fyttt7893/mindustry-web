#!/bin/bash
# W12-D1e run A part 1: boot + fresh storage + menu + settings + cursor evals
# SEPARATE session 'd1e' (D6 shares the box; default session may be in use)
cd /home/z/my-project
A="timeout 100 agent-browser --session d1e"
$A set viewport 1280 720 >/dev/null 2>&1
code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 8 "http://[::1]:3000")
echo "SERVER http=$code"
[ "$code" = "200" ] || exit 1
$A open http://localhost:3000 >/dev/null 2>&1
for i in $(seq 1 18); do sleep 3; r=$(timeout 30 agent-browser --session d1e eval "typeof window.__game" 2>/dev/null | tr -d '"'); [ "$r" = "object" ] && break; done
echo "BOOT=$r"
[ "$r" = "object" ] || exit 1
timeout 40 agent-browser --session d1e storage local > agent-ctx/tmp/w12d1e-storage-backup.txt 2>&1
timeout 40 agent-browser --session d1e storage local clear >/dev/null 2>&1
$A reload >/dev/null 2>&1
for i in $(seq 1 18); do sleep 3; r=$(timeout 30 agent-browser --session d1e eval "typeof window.__game" 2>/dev/null | tr -d '"'); [ "$r" = "object" ] && break; done
echo "REBOOT=$r"
[ "$r" = "object" ] || exit 1
sleep 9
$A screenshot agent-ctx/W12-D1e-01-menu.png >/dev/null
echo "01-menu ok"
$A mouse move 900 400 >/dev/null; sleep 0.6
timeout 40 agent-browser --session d1e eval "getComputedStyle(document.querySelector('canvas')).cursor" > agent-ctx/tmp/w12d1e-cur-menubg.txt 2>&1
$A mouse move 243 185 >/dev/null; sleep 0.6
timeout 40 agent-browser --session d1e eval "getComputedStyle(document.querySelector('canvas')).cursor" > agent-ctx/tmp/w12d1e-cur-menuplay.txt 2>&1
$A mouse move 243 465 >/dev/null; sleep 0.6
timeout 40 agent-browser --session d1e eval "getComputedStyle(document.querySelector('canvas')).cursor" > agent-ctx/tmp/w12d1e-cur-menusettings.txt 2>&1
echo "cursor evals done"
$A mouse down left >/dev/null; $A mouse up left >/dev/null; sleep 1.8
$A screenshot agent-ctx/W12-D1e-02-settings.png >/dev/null
echo "02-settings ok"
timeout 60 agent-browser --session d1e eval "$(cat agent-ctx/W12-D1b-uidump.js)" > agent-ctx/tmp/w12d1e-dump-settings.json 2>&1
python3 - <<'EOF'
import json
raw=open('agent-ctx/tmp/w12d1e-dump-settings.json').read().strip()
try:
    d=json.loads(json.loads(raw))
    for e in d: print(e['cls'],'|',repr(e['t'])[:48],'|',e['x'],e['y'],'|',e['w'],e['h'])
except Exception as ex:
    print('DUMP-PARSE-FAIL', ex, raw[:300])
EOF
echo "RUN-A1 DONE"
