#!/bin/bash
# W18-A4 browser retry loop — launches when resources free up
for i in $(seq 1 60); do
  if agent-browser --session W18-A4 open "http://localhost:3000/" >/dev/null 2>&1; then
    echo "$(date +%H:%M:%S) LAUNCH OK try $i" >> /home/z/my-project/agent-ctx/W18-A4-retry.log
    exit 0
  fi
  echo "$(date +%H:%M:%S) try $i failed" >> /home/z/my-project/agent-ctx/W18-A4-retry.log
  sleep 45
done
echo "$(date +%H:%M:%S) GAVE UP" >> /home/z/my-project/agent-ctx/W18-A4-retry.log
