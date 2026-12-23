#!/bin/bash
# W21-A8d community server test (headless — join-probe through proxy :3001, no browser).
# 1. fetch vanilla MindustryServerList (net-client.ts L326-327 URLs)
# 2. pick 3 groups (A8b shortlist: Schematory / Mindustry Trio / gods field)
# 3. TCP reachability from sandbox (bash /dev/tcp, 4s)
# 4. full join probe (bun agent-ctx/W21-A8-join-probe.ts host port) for reachable addrs
set -u
cd /home/z/my-project
OUT=agent-ctx/tmp-w21a8/community.log
T0=$(date +%s)
log() { echo "[$(date +%H:%M:%S) +$(( $(date +%s) - T0 ))s] $*" | tee -a "$OUT"; }

log "=== W21-A8d community server test $(date) ==="

# 1. fresh server list (fallback chain identical to net-client.ts fetchCommunityServers)
LIST=/tmp/w21a8d-servers.json
if curl -sf --max-time 15 'https://raw.githubusercontent.com/Anuken/MindustryServerList/master/servers_v8.json' -o "$LIST"; then
  log "list fetched from raw.githubusercontent ($(wc -c < "$LIST") bytes)"
elif curl -sf --max-time 15 'https://cdn.jsdelivr.net/gh/anuken/mindustryserverlist/servers_v8.json' -o "$LIST"; then
  log "list fetched from jsdelivr ($(wc -c < "$LIST") bytes)"
else
  log "list fetch FAILED both URLs — falling back to A8b copy /tmp/w21a8b-servers.json"
  cp /tmp/w21a8b-servers.json "$LIST" 2>/dev/null || log "no fallback copy either"
fi

# 2. selection: the 3 groups (name match; first address per group is primary)
python3 - <<'EOF' | tee -a "$OUT"
import json
try:
    groups = json.load(open('/tmp/w21a8d-servers.json'))
except Exception as e:
    print(f"list load error: {e}"); raise SystemExit
want = ['Schematory', 'Mindustry Trio', 'gods field']
sel = []
for g in groups:
    if g['name'] in want:
        sel.append({'name': g['name'], 'addresses': g['address'][:2]})
        print(f"selected group: {g['name']} addresses={g['address'][:2]}")
json.dump(sel, open('/tmp/w21a8d-sel.json', 'w'))
print(f"selection written ({len(sel)} groups)")
EOF

# 3. TCP reachability (4s timeout each)
log "--- TCP reachability ---"
python3 - <<'EOF' | tee -a "$OUT"
import socket, json
sel = json.load(open('/tmp/w21a8d-sel.json'))
out = []
for g in sel:
    for addr in g['addresses']:
        host, _, port = addr.rpartition(':')
        try:
            s = socket.create_connection((host, int(port)), timeout=4)
            s.close(); r = 'OPEN'
        except Exception as e:
            r = f'{type(e).__name__}: {str(e)[:60]}'
        print(f"TCP {addr:32s} -> {r}")
        out.append({'name': g['name'], 'addr': addr, 'tcp': r})
json.dump(out, open('/tmp/w21a8d-tcp.json', 'w'))
EOF

# 4. join probe for each group's first OPEN address (65s each, sequential —
#    the proxy has per-IP connection rate limits)
log "--- join probes (register + ConnectPacket v160 + WorldStream watch, 65s each) ---"
python3 -c "
import json
seen=set(); out=[]
for e in json.load(open('/tmp/w21a8d-tcp.json')):
    if e['tcp']=='OPEN' and e['name'] not in seen:
        seen.add(e['name']); out.append(e['addr'])
print('\n'.join(out[:3]))" > /tmp/w21a8d-probelist.txt
while IFS= read -r ADDR; do
  [ -z "$ADDR" ] && continue
  H=${ADDR%:*}; P=${ADDR#*:}
  log "probe $ADDR ..."
  timeout 80 bun agent-ctx/W21-A8-join-probe.ts "$H" "$P" > /tmp/w21a8d-probe-one.log 2>&1
  RC=$?
  cat /tmp/w21a8d-probe-one.log >> "$OUT"
  rg "RegisterTCP|RegisterUDP|WorldStream|StreamBegin|KICK|FAIL|SUCCESS|proxy:" /tmp/w21a8d-probe-one.log | head -12 | sed 's/^/  /'
  log "probe $ADDR done (rc=$RC)"
done < /tmp/w21a8d-probelist.txt
log "=== community test done ==="
