#!/bin/bash
LOCK=/home/z/my-project/agent-ctx/W20-browser.lock
ST=/home/z/my-project/agent-ctx/tmp-w20r1/lock.status
echo "waiting $(date +%s)" > "$ST"
while true; do
  if mkdir "$LOCK" 2>/dev/null; then
    echo "W20-R1c $(date +%s)" > "$LOCK/owner"
    echo "LOCKED $(date +%s)" > "$ST"
    break
  fi
  EP=$(awk '{print $2}' "$LOCK/owner" 2>/dev/null)
  NOW=$(date +%s)
  if [ -n "$EP" ] && [ $((NOW-EP)) -gt 1200 ]; then
    rm -rf "$LOCK"; echo "STOLEN-STALE $(date +%s)" > "$ST"; continue
  fi
  sleep 15
done
