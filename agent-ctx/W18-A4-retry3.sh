#!/bin/bash
# W18-A4: background browser-launch retry loop (infra failure workaround)
for i in $(seq 1 40); do
  if timeout 45 agent-browser --session W18-A4 open "http://localhost:3000/?device=desktop" >/tmp/w18a4-open.log 2>&1; then
    if ! rg -q "Auto-launch failed" /tmp/w18a4-open.log; then
      echo "SUCCESS attempt $i at $(date +%H:%M:%S)" >> /home/z/my-project/agent-ctx/W18-A4-retry.log
      exit 0
    fi
  fi
  echo "fail $i $(date +%H:%M:%S) $(head -1 /tmp/w18a4-open.log | cut -c1-80)" >> /home/z/my-project/agent-ctx/W18-A4-retry.log
  sleep 25
done
echo "GAVE UP at $(date +%H:%M:%S)" >> /home/z/my-project/agent-ctx/W18-A4-retry.log
