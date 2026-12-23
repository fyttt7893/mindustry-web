#!/bin/bash
LOCK=/home/z/my-project/agent-ctx/W20-browser.lock
MARK=/home/z/my-project/agent-ctx/tmp-w20r3c/lock-acquired
while true; do
  if mkdir "$LOCK" 2>/dev/null; then
    echo "W20-R3c $(date +%s)" > "$LOCK/owner"
    echo "ACQUIRED $(date +%s)" > "$MARK"
    exit 0
  fi
  owner_epoch=$(cat "$LOCK/owner" 2>/dev/null | awk '{print $2}')
  now=$(date +%s)
  if [[ -n "$owner_epoch" ]] && (( now - owner_epoch > 1200 )); then
    rm -rf "$LOCK"; continue
  fi
  sleep 15
done
