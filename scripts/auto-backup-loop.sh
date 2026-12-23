#!/bin/bash
# W23: 无 crontab 环境下的备份循环（每 60s 调 auto-backup.sh）
while true; do
  /bin/bash /home/z/my-project/scripts/auto-backup.sh >/dev/null 2>&1
  sleep 60
done
