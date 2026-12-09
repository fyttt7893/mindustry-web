#!/bin/bash
# W19-OPS2 自愈 watchdog（常驻循环，每 30s 巡检）
#   1) 内存可用 <800MB  -> pkill chrome（多代理并发浏览器是 OOM 根因，惩罚机制）
#   2) :3000 不监听     -> 重启 dev server（先清本项目残留 next dev / tee，避免端口占用）
#   3) 备份循环心跳检测  -> backup.heartbeat 超 180s 未更新 -> 重启备份循环（带防双循环 + git 锁保护）
# 注意：mini-services/proxy 也叫 `bun run dev`（监听 :3001），与本项目 dev server 无关，勿动。
LOG=/home/z/my-project/agent-ctx/watchdog.log
HB=/home/z/my-project/agent-ctx/backup.heartbeat
CTX=/home/z/my-project/agent-ctx
ts() { date '+%m-%d %H:%M:%S'; }

while true; do
  # ---- 1. 内存保护：可用 <800MB 清 chrome ----
  MEM=$(free -m | awk '/^Mem:/{print $7}')
  if [ "$MEM" -lt 800 ] 2>/dev/null; then
    echo "$(ts) LOW-MEM ${MEM}MB -> pkill chrome" >> "$LOG"
    pkill -f chrome 2>/dev/null
    sleep 5
  fi

  # ---- 2. dev server 存活：:3000 必须监听 ----
  if ! ss -tln 2>/dev/null | grep -q ":3000 "; then
    echo "$(ts) :3000 DOWN -> restart dev server" >> "$LOG"
    # 只清本项目残留（next dev / tee dev.log），不影响 mini-services 的 bun run dev
    pkill -f "next dev -p 3000" 2>/dev/null
    pkill -f "tee dev.log" 2>/dev/null
    sleep 2
    cd /home/z/my-project && rm -f dev.log
    (nohup bun run dev > /dev/null 2>&1 &)
    sleep 20
  fi

  # ---- 3. 备份循环心跳：>180s 未跳 = 死亡 ----
  # auto-backup.sh 每轮开头 touch 心跳（即使无变化静默跳过也会刷新）
  HB_AGE=999999
  [ -f "$HB" ] && HB_AGE=$(( $(date +%s) - $(stat -c %Y "$HB" 2>/dev/null || date +%s) ))
  if [ "$HB_AGE" -gt 180 ]; then
    if pgrep -f "auto-backup" >/dev/null 2>&1; then
      if [ -f /home/z/my-project/.git/index.lock ]; then
        echo "$(ts) backup-loop stale (hb ${HB_AGE}s) but git lock held -> wait" >> "$LOG"
      else
        echo "$(ts) backup-loop stale (hb ${HB_AGE}s) -> kill & restart" >> "$LOG"
        pkill -f "auto-backup" 2>/dev/null
        sleep 2
        (nohup bash -c 'while true; do /bin/bash /home/z/my-project/scripts/auto-backup.sh; sleep 60; done' > "$CTX/backup-loop.log" 2>&1 &)
      fi
    else
      echo "$(ts) backup-loop dead (hb ${HB_AGE}s) -> start" >> "$LOG"
      (nohup bash -c 'while true; do /bin/bash /home/z/my-project/scripts/auto-backup.sh; sleep 60; done' > "$CTX/backup-loop.log" 2>&1 &)
    fi
  fi

  sleep 30
done
