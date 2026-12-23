#!/bin/bash
# W19-F2 session5: A10-#9 loading animation (rapid screenshots during boot)
source /home/z/my-project/agent-ctx/tmp-w19f2/lib.sh
echo "[1] fresh open + rapid shots"
$A set viewport 1280 720 >/dev/null 2>&1
$A open http://localhost:3000/ >/dev/null 2>&1
# fire screenshots as fast as possible
for i in $(seq 1 14); do
  shot "30-splash-$i"
  sleep 0.7
done
# also probe loader state midway if game object appears
S=$(state); echo "  end-state=$S"
for i in $(seq 1 12); do sleep 2; S=$(state); [ "$S" = '"MENU"' ] && break; done
echo "  final=$S"
shot 31-after-boot
echo DONE-S5
