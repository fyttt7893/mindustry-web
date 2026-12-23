#!/bin/bash
LOG=/home/z/my-project/agent-ctx/W18-A3-r7-launch.log
echo "=== r7b retry loop $(date) ===" >> $LOG
for i in $(seq 1 60); do
  if [ $((i % 2)) -eq 0 ]; then ARGS="--no-zygote,--renderer-process-limit=1"; else ARGS=""; fi
  out=$(agent-browser --session W18-A3 ${ARGS:+--args "$ARGS"} open "http://localhost:3005/?device=mobile" 2>&1)
  if echo "$out" | rg -q "Auto-launch failed|Failed to start|Failed to read"; then
    echo "[$i] FAIL args='${ARGS:-plain}' $(echo "$out" | head -1 | cut -c1-80) threads=$(ps -eLf 2>/dev/null | wc -l) load=$(cut -d' ' -f1 /proc/loadavg)" >> $LOG
    sleep 50
  else
    echo "[$i] OPEN OK $(date)" >> $LOG
    exit 0
  fi
done
echo "GAVE UP $(date)" >> $LOG
