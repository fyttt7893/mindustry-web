#!/bin/bash
# W24-R (主控) — v160.8 服务器重启脚本（沙箱重置后恢复）
# 用法: bash /home/z/my-project/agent-ctx/mserver/start.sh
cd "$(dirname "$0")"
rm -f server.in server.log
mkfifo server.in
# 持久写端: sleep infinity 挂住 FIFO, 防止 server 读到 EOF 退出
setsid nohup bash -c 'cd '"$(dirname "$0")"' && exec sleep infinity > server.in' </dev/null >/dev/null 2>&1 &
# 服务器: stdin = FIFO, 输出 = server.log
setsid nohup bash -c 'cd '"$(dirname "$0")"' && exec java -jar server-release.jar < server.in > server.log 2>&1' </dev/null >/dev/null 2>&1 &
