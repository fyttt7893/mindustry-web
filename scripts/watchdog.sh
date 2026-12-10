#!/bin/bash
# W19-OPS3 自愈 watchdog v3（常驻循环，每 30s 巡检）
# OPS2 -> OPS3 策略调整（依据 S1 调查结论：游戏 boot 峰值 ~600MB + dev server 缓存膨胀至
#   1.6-1.9GB，旧 800MB 阈值导致 boot 完成瞬间必触发，18:31-20:17 已误杀 32 次进行中的浏览器验证）：
#   1) 内存保护：available <400MB（真临界）才 pkill chrome（原阈值 800MB）
#   2) 新增 dev server 预防性重启：:3000 存活但 dev.log >40min(2400s) 无更新
#      （= 40 分钟无人访问，next-server 缓存早已膨胀）-> 重启 dev server 释放 1.6-1.9GB；
#      40 分钟内有人访问则跳过本轮，不打扰活跃验证。
#   3) 保留原逻辑：:3000 DOWN -> 重启 dev server；备份心跳 >180s -> 自愈备份循环
# 注意：mini-services/proxy 也叫 `bun run dev`（监听 :3001），与本项目 dev server 无关，勿动。
# 说明：package.json 的 dev script 自带 `| tee dev.log`，故本脚本重启 dev server 后 dev.log
#   会被 tee 重建并随访问/编译输出持续更新 —— dev.log 的 mtime 即「最近一次访问」时间戳（空闲判据），
#   重启后 boot 横幅会立刻刷新 mtime，因此不会出现重复重启循环。
LOG=/home/z/my-project/agent-ctx/watchdog.log
HB=/home/z/my-project/agent-ctx/backup.heartbeat
CTX=/home/z/my-project/agent-ctx
DEVLOG=/home/z/my-project/dev.log
MEM_LIMIT=400    # 真临界：available <400MB 才杀浏览器
IDLE_LIMIT=2400  # dev.log 40 分钟(2400s)无更新 = 无人访问
ts() { date '+%m-%d %H:%M:%S'; }

# 统一重启过程（:3000 DOWN 分支沿用 OPS2 原有清理逻辑；额外加孤儿 next-server 兜底，
# 确保持有 1.6-1.9GB 缓存、占住 :3000 的 next-server 真正退出，否则重启无意义）
restart_dev() { # $1 = 触发原因（写日志用）
  # 只清本项目残留（next dev / tee dev.log），不影响 mini-services 的 bun run dev
  pkill -f "next dev -p 3000" 2>/dev/null
  pkill -f "tee dev.log" 2>/dev/null
  sleep 2
  # 兜底：父进程被杀后若孤儿 next-server 仍占 :3000 -> 按端口精确击杀
  ORPHAN=$(ss -tlnp 2>/dev/null | grep ":3000 " | grep -oE "pid=[0-9]+" | head -1 | cut -d= -f2)
  if [ -n "$ORPHAN" ]; then
    echo "$(ts) dev-restart($1): orphan pid=$ORPHAN still holds :3000 -> kill" >> "$LOG"
    kill "$ORPHAN" 2>/dev/null
    sleep 2
    kill -9 "$ORPHAN" 2>/dev/null
  fi
  cd /home/z/my-project && rm -f dev.log
  (nohup bun run dev > /dev/null 2>&1 &)
  echo "$(ts) dev-restart($1): relaunched (bun run dev)" >> "$LOG"
  sleep 20
}

echo "$(ts) watchdog v3 (W19-OPS3) started pid=$$ (chrome-kill<${MEM_LIMIT}MB, dev-idle>${IDLE_LIMIT}s preventive-restart)" >> "$LOG"
LAST_SKIP_LOG=0
while true; do
  # ---- 1. 内存保护：真临界（<400MB）才清 chrome ----
  MEM=$(free -m | awk '/^Mem:/{print $7}')
  if [ "$MEM" -lt "$MEM_LIMIT" ] 2>/dev/null; then
    echo "$(ts) LOW-MEM ${MEM}MB <${MEM_LIMIT} -> pkill chrome" >> "$LOG"
    pkill -f chrome 2>/dev/null
    sleep 5
  fi

  # ---- 2. dev server：:3000 必须监听；活着但 >40min 无人访问 -> 预防性重启 ----
  if ! ss -tln 2>/dev/null | grep -q ":3000 "; then
    echo "$(ts) :3000 DOWN -> restart dev server" >> "$LOG"
    restart_dev ":3000-down"
  elif [ -f "$DEVLOG" ]; then
    DEV_AGE=$(( $(date +%s) - $(stat -c %Y "$DEVLOG" 2>/dev/null || date +%s) ))
    if [ "$DEV_AGE" -gt "$IDLE_LIMIT" ]; then
      echo "$(ts) :3000 up but IDLE ${DEV_AGE}s (>2400s = 40min 无访问, dev 缓存已膨胀) -> preventive restart dev server" >> "$LOG"
      restart_dev "idle-${DEV_AGE}s"
    else
      # 40 分钟内有人访问 -> 跳过本轮，不打扰活跃验证
      # （跳过属"无动作"决策，每 10 分钟记录一次到日志以防刷屏；动作类决策每轮必记）
      NOW=$(date +%s)
      if [ $(( NOW - LAST_SKIP_LOG )) -ge 600 ]; then
        echo "$(ts) :3000 up, dev active (last visit ${DEV_AGE}s ago <=2400s) -> skip preventive restart" >> "$LOG"
        LAST_SKIP_LOG=$NOW
      fi
    fi
  else
    # :3000 活着但 dev.log 不存在（异常启动方式，无从判空闲）-> 跳过并留痕（同样 10 分钟节流）
    NOW=$(date +%s)
    if [ $(( NOW - LAST_SKIP_LOG )) -ge 600 ]; then
      echo "$(ts) :3000 up but dev.log missing -> idle-check skipped" >> "$LOG"
      LAST_SKIP_LOG=$NOW
    fi
  fi

  # ---- 3. 备份循环心跳：>180s 未跳 = 死亡 ----（OPS2 原逻辑保留）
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
