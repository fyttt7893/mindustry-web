#!/bin/bash
# W18-A3: keep retrying lean chrome launch under thread pressure; log status.
LOG=/home/z/my-project/agent-ctx/W18-A3-launch.log
echo "=== retry loop start $(date) ===" >> $LOG
for i in $(seq 1 40); do
  out=$(agent-browser --session W18-A3 --args "--no-zygote,--renderer-process-limit=1" open "http://localhost:3000/?device=mobile" 2>&1)
  if echo "$out" | rg -q "Auto-launch failed|Failed to start"; then
    echo "[$i] FAIL: $(echo "$out" | head -1) threads=$(ps -eLf 2>/dev/null | wc -l)" >> $LOG
    sleep 40
  else
    echo "[$i] OPEN OK: $out" >> $LOG
    exit 0
  fi
done
echo "GAVE UP $(date)" >> $LOG
exit 1
