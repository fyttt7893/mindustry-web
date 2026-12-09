#!/bin/bash
# W19 自动云端备份 — 每分钟 commit+push 所有源码到 GitHub
# 目的：防止子代理工作丢失（W18 灾难教训：4 万行修复曾丢失）
# 双远端：backup(主) = mindustry-web-backup / origin = mindustry-web
LOG=/home/z/my-project/agent-ctx/backup.log
cd /home/z/my-project || exit 1

# 心跳：每轮运行即 touch，供 watchdog 检测备份循环存活（W19-OPS2）
touch /home/z/my-project/agent-ctx/backup.heartbeat

ts() { date '+%m-%d %H:%M:%S'; }

# 1. 若有其它 git 操作持锁则跳过本轮（下分钟再试）
if [ -f .git/index.lock ]; then echo "$(ts) SKIP index.lock" >> "$LOG"; exit 0; fi

# 2. 暂存全部变化（.gitignore 已排除 node_modules/.next/db 等）
git add -A >/dev/null 2>&1

# 3. 无变化则跳过
if git diff --cached --quiet 2>/dev/null; then exit 0; fi

# 4. 提交（携带简要统计）
STAT=$(git diff --cached --shortstat 2>/dev/null | head -c 120)
git commit -m "auto-backup: ${STAT:-changes}" --quiet >/dev/null 2>&1 || { echo "$(ts) COMMIT-FAIL" >> "$LOG"; exit 1; }

# 5. 推送到备份仓库（主）；失败仅记日志不阻塞
git push backup main --quiet >/dev/null 2>&1 && echo "$(ts) PUSH-BACKUP ok ${STAT}" >> "$LOG" || echo "$(ts) PUSH-BACKUP FAIL ${STAT}" >> "$LOG"

# 6. 同步主仓库（尽力而为）
git push origin main --quiet >/dev/null 2>&1 && echo "$(ts) PUSH-ORIGIN ok" >> "$LOG" || echo "$(ts) PUSH-ORIGIN fail(可接受)" >> "$LOG"
