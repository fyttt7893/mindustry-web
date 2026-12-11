#!/bin/bash
# W20 自动云端备份 — 每分钟 commit+push 所有源码到 GitHub 备份仓库
# 目的：防止子代理工作丢失（W18/W20 两次灾难教训）
#
# 【W20 仓库隔离铁律】
#   本脚本【只允许】推送到备份仓库 fyttt7893/mindustry-web-backup。
#   绝对禁止推送到主仓库 fyttt7893/mindustry-web —— 主仓库只接受人工审查后的手动提交。
#   下方 push 前有 URL 护栏：远端 URL 必须包含 "mindustry-web-backup" 才允许 push。
#   （W19 版本的第 6 步 `git push origin main` 污染了主仓库 387 个垃圾提交，W20 已清理并切断。）
LOG=/home/z/my-project/agent-ctx/backup.log
cd /home/z/my-project || exit 1

# 心跳：每轮运行即 touch，供 watchdog 检测备份循环存活
touch /home/z/my-project/agent-ctx/backup.heartbeat

ts() { date '+%m-%d %H:%M:%S'; }

# 0. 远端护栏：backup 远端必须指向备份仓库，否则拒绝推送（防未来误配）
BACKUP_URL=$(git remote get-url backup 2>/dev/null || echo "")
case "$BACKUP_URL" in
  *mindustry-web-backup*) : ;;
  *) echo "$(ts) GUARD: remote 'backup' missing or misconfigured (url='$BACKUP_URL') -> refuse to push" >> "$LOG"; exit 1 ;;
esac

# 1. 若有其它 git 操作持锁则跳过本轮（下分钟再试）
if [ -f .git/index.lock ]; then echo "$(ts) SKIP index.lock" >> "$LOG"; exit 0; fi

# 2. 暂存全部变化（.gitignore 已排除 node_modules/.next/db 等）
git add -A >/dev/null 2>&1

# 3. 无变化则跳过
if git diff --cached --quiet 2>/dev/null; then exit 0; fi

# 4. 提交（携带简要统计）
STAT=$(git diff --cached --shortstat 2>/dev/null | head -c 120)
git commit -m "auto-backup: ${STAT:-changes}" --quiet >/dev/null 2>&1 || { echo "$(ts) COMMIT-FAIL" >> "$LOG"; exit 1; }

# 5. 推送到备份仓库（唯一推送目标；失败仅记日志不阻塞）
#    铁律：绝无第 6 步。主仓库 push 只由主控人工执行。
git push backup main --quiet >/dev/null 2>&1 && echo "$(ts) PUSH-BACKUP ok ${STAT}" >> "$LOG" || echo "$(ts) PUSH-BACKUP FAIL ${STAT}" >> "$LOG"
