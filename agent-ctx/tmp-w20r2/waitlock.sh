#!/bin/bash
# W20R-R2 lock waiter: try to acquire the W20 browser lock every 20s (max $1 minutes).
# Protocol per W20R-SHARED-BRIEF §3. R1 has priority — if another agent holds it, keep waiting.
LOCK=/home/z/my-project/agent-ctx/W20-browser.lock
MAXMIN=${1:-25}
DEADLINE=$(( $(date +%s) + MAXMIN*60 ))
while [ "$(date +%s)" -lt "$DEADLINE" ]; do
  if mkdir "$LOCK" 2>/dev/null; then
    echo "W20-R2 $(date +%s)" > "$LOCK/owner"
    echo "ACQUIRED at $(date +%s)"
    exit 0
  fi
  OWNER=$(cat "$LOCK/owner" 2>/dev/null || echo "unknown")
  AGE=$(( $(date +%s) - $(echo "$OWNER" | rg -o '[0-9]+' | tail -1 || echo 0) ))
  # stale takeover per protocol: owner epoch >1200s old
  if [ "$AGE" -gt 1200 ]; then
    echo "STALE owner=$OWNER age=${AGE}s — taking over"
    rm -rf "$LOCK"
    continue
  fi
  sleep 20
done
echo "TIMEOUT after ${MAXMIN}min (owner: $(cat "$LOCK/owner" 2>/dev/null))"
exit 1
