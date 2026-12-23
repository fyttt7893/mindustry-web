#!/bin/bash
# Bounded lock wait: max 600s. Steal-allowed at owner age >1200s.
LOCK=/home/z/my-project/agent-ctx/W20-browser.lock
START=$(date +%s)
while true; do
  if [ -d "$LOCK" ]; then
    O=$(cat "$LOCK/owner" 2>/dev/null); T=$(echo "$O" | awk '{print $NF}')
    AGE=$(( $(date +%s) - ${T:-0} ))
    if [ "$AGE" -gt 1200 ]; then
      echo "STALE lock ($O age ${AGE}s) - stealing" >> /home/z/my-project/agent-ctx/tmp-w20r5c-lock.log
      rm -rf "$LOCK"
    fi
  fi
  if mkdir "$LOCK" 2>/dev/null; then
    echo "W20-R5c $(date +%s)" > "$LOCK/owner"
    echo "ACQUIRED at $(date +%s)" >> /home/z/my-project/agent-ctx/tmp-w20r5c-lock.log
    exit 0
  fi
  NOW=$(date +%s)
  if [ $((NOW - START)) -gt 600 ]; then
    echo "TIMEOUT 600s at $(date +%s)" >> /home/z/my-project/agent-ctx/tmp-w20r5c-lock.log
    exit 1
  fi
  sleep 20
done
