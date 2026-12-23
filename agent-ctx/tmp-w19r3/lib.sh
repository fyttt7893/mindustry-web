# W19-R3 shared helpers
A="agent-browser --session W19-R3"
P=/home/z/my-project/agent-ctx/tmp-w19r3
UIDUMP=/home/z/my-project/agent-ctx/tmp-w19a3/uidump.js
shot() { $A screenshot "/home/z/my-project/agent-ctx/W19-R3-$1.png" >/dev/null 2>&1; }
dump() { $A eval "$(cat $UIDUMP)" 2>/dev/null | tail -1 > $P/$1.json; python3 -c "
import json,sys
raw=open('$P/$1.json').read().strip()
try:
  d=json.loads(json.loads(raw))
  for e in d[:26]: print(f\"{e['t'][:34]!r} ({e['x']},{e['y']}) {e['w']}x{e['h']}\")
except Exception as ex: print('DUMP-PARSE-FAIL', ex)
"; }
btn() { python3 - $P/${2%.json}.json "$1" <<'EOF'
import json,sys,re
raw=open(sys.argv[1]).read().strip()
d=json.loads(json.loads(raw))
for e in d:
    if re.search(sys.argv[2], e['t'], re.I): print(e['x'], e['y']); break
EOF
}
has() { python3 - $P/${2%.json}.json "$1" <<'EOF'
import json,sys,re
raw=open(sys.argv[1]).read().strip()
d=json.loads(json.loads(raw))
print("YES" if any(re.search(sys.argv[2], e['t'], re.I) for e in d) else "NO")
EOF
}
clickxy() { $A mouse move $1 $2 >/dev/null 2>&1; sleep 0.05; $A mouse down left >/dev/null 2>&1; sleep 0.04; $A mouse up left >/dev/null 2>&1; sleep 0.3; }
state() { $A eval "window.__game ? (window.__game.state.isPlaying?'PLAY':window.__game.state.isMenu?'MENU':'other') : 'none'" 2>/dev/null | tail -1; }
probe() { $A eval "$1" 2>/dev/null | tail -1; }
