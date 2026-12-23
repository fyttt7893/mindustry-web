# W27-B3 心跳 — @Remote 网络包动态注册与透传

Task ID: W27-B3 · P1 · 轮次预算 ≤100 · 状态：**已完成（实现+PoC 全绿，双检基线核查完毕）**

## 时间线（2026-12-23 15:00-15:45，轮次消耗 ~35/100）

| 阶段 | 动作 | 证据 |
|---|---|---|
| 15:00-15:10 | Java 对照研读：Annotations.java @Remote L232-253、RemoteProcess L24-73、CallGenerator 全文（write/read/call/handleMethod）、Net.java L46-81（id 分配+byte 寻址）、ArcNetProvider PacketSerializer L492-581、Packet.java 优先级常量、TypeIO 18 种序列化器行号级核对；NetClient.java 真实 @Remote 用例（sendMessage/sendChatMessage/effect/pingLocation 方向矩阵） | 本文档 §1 |
| 15:10-15:20 | JS 现状盘点：packet-io.ts（TcpFrameDecoder/buildGamePacketFrame/LZ4）、net-client.ts 全文（handleFrame 分发尾部=插入点、ActiveJoin、sendTcp）、arc/util/io.ts Writes/Reads（W26 b() 有符号）、mods loader + java-shim 边界（B2 领地）、mdnet-bridge README/index | — |
| 15:20-15:32 | 实现 `src/game/mindustry/net/remote-registry.ts`（RemotePacketRegistry：register/unregister/invoke/sendRaw/route/encode/decode + 优先级队列 + 方向门 + context 注入）+ net-client.ts 三处接线 + boot/launcher.ts `__game.net.remote` 调试面 | 文件落盘；B1 报告 15:10 后到达，核对与其 §5 建议插入点一致（收包分发尾部+发包工厂） |
| 15:32-15:36 | PoC：主 PoC 37/37 PASS（含 W26 有符号 byte -1→0xFF→-1、TCP 框架 roundtrip 字节一致、路由命中打印） | /tmp/w27-ops/scripts/w27b3-remote-poc.ts |
| 15:36 | B1 报告到达后补 **RAW 模式**（onRawReceive/sendRemoteRaw：B4 解释器执行真实 mod 包类 read/write 字节码的透传通道）+ RAW PoC 8/8 PASS | w27b3-raw-mode-poc.ts |
| 15:37-15:41 | 双检：tsc 0 错（项目级一度出现 B2/B4 在途文件错误，均非本任务文件；终验 0）+ eslint src/ 0 错 | /tmp/w27-ops/tsc-final.txt 空 |
| 15:39-15:42 | 运维发现+处置：mdnet-bridge :3030 掉线 → setsid 重启+healthz 验证；发现 dev :3000 宕机（按铁律未动，上报）；**实弹差分证据**：未知 id 173 → 官方 v160.8 服务器 ~10ms 关连接；对照已知 id 34 同条件存活 5s+ | w27b3-unknown-id-live.ts / w27b3-control-id-live.ts 输出 |
| 15:43 | 设计文档 `agent-ctx/pipeline/W27-B3-REMOTE.md` + 本心跳 + FINAL | — |

## 关键决策
1. 动态段 173..255（v160.8 核心 173 项反射实证；NewHorizon "~184" 系对更新版本测量，不对齐 v160.8）。
2. 未知 id 收包：优雅丢弃（Java 是连接错误，实弹已证 Java 行为；端口沿用 W18-A5 丢弃策略，已记录偏差）。发送侧天然安全：只有注册过的 mod 才发动态 id。
3. 签名模式（B5 虚拟 mod）+ RAW 模式（B4 解释器真包类）双轨共存。
