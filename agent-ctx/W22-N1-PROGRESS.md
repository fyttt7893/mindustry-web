# W22-N1 进度 — Issue 5：Proxy 重构为纯 ws↔tcp/udp 字节流透传

任务：按用户建议"将 proxy 改成纯 ws<->tcp/udp 透传，具体协议由游戏客户端实现。
移除所有游戏协议解析逻辑，仅做字节流的双向转发。游戏客户端（src/game/mindustry/net/）
需要实现完整的协议序列化/反序列化。"

状态：**已完成**（proxy 瘦身 + 客户端 arc UDP 注册循环补全；tsc/lint/端到端冒烟全部通过；
真实服务器联机留主控验证）。

---

## 1. 现状调查结论（重构前代码分类）

| 代码 | 分类 | 处置 |
|---|---|---|
| `index.ts`（265 行） | 纯转发：WS 生命周期/心跳/维护 tick | 保留（去掉 middleware 装载） |
| `src/control.ts`（369 行） | 传输层控制协议（connect/close/ping JSON）+ middleware/arcnet 接线 | 保留骨架，删 middleware/arcnet 接线，新增 `options.udp` |
| `src/packet-framer.ts`（52 行） | WS 自身的 1 字节 channel tag（0x01 TCP/0x02 UDP）——**传输层帧，非游戏协议** | 保留（注释更新；删未用的 tagName） |
| `src/session.ts`（406 行） | TCP 双向转发 + 背压；**middleware 转换链/串行队列是协议拦截基建** | 重写：直通写路径，删队列/middleware，加 UDP relay 挂载 |
| `src/arcnet.ts`（211 行） | **游戏协议解析**：观察 server→client TCP 流、解析 arc u16 帧前缀、识别 RegisterTCP/RegisterUDP、代理注册循环、UDP keepalive | **删除**（逻辑移入客户端 net-client.ts） |
| `src/middleware/loader.ts`（320 行） | 协议级拦截基建：沙箱装载/transform 链/inspect/onConnect 否决 | **删除**（连同 middleware/ 目录） |
| `middleware/*.js`（267 行） | 协议级拦截示例（见 §5 去向表） | **删除** |
| `src/metrics/stats.ts`、`src/security/*`（544 行） | 纯转发配套：统计/鉴权/限流/反 SSRF | 保留（stats 去掉 middlewareErrors 字段） |

关键判断：`packet-framer.ts` 只有 WS channel tag（Mindustry TCP 流原样透传，proxy 从不重组），
不算"Mindustry 协议帧解析"；真正的游戏协议解析在 arcnet.ts（TCP 流帧解析+框架消息识别）与
middleware 体系。UDP 侧浏览器无法开 socket → 代理必须保留**纯 datagram 透传**（新 `udp-relay.ts`），
但注册协议逻辑全部客户端化。

## 2. Java / arc 源码查证（全部来自 /home/z/mindustry-ref/arc 与 /mindustry，v146）

| # | 文件 | 行号 | 内容 |
|---|---|---|---|
| 1 | arc Client.java | L115-187 | `connect(timeout,host,tcpPort,udpPort)`：TCP connect → 等 RegisterTCP；udpPort≠-1 时 `udp.connect` 后进入注册循环 |
| 2 | arc Client.java | **L166-181** | 注册循环：`while(!udpRegistered && now<endTime){ RegisterUDP r; r.connectionID=id; udp.send(r, udpAddress); udpRegistrationLock.wait(100); }` —— **100ms 节奏、携带 RegisterTCP 得到的 id、直到 TCP 侧确认**；超时消息 `"Connected, but timed out during UDP registration: " + host + ":" + udpPort` |
| 3 | arc Client.java | L261-271 | update 循环读到 RegisterTCP：`id = ((RegisterTCP)object).connectionID; tcpRegistered=true` |
| 4 | arc Client.java | L274-284 | 读到 RegisterUDP：`udpRegistered=true; setConnected(true); notifyConnected()` → Mindustry Connect 事件 |
| 5 | arc Client.java | L317-322 | keepAlive：`tcp.needsKeepAlive→sendTCP(keepAlive)`；`udp!=null && udpRegistered && udp.needsKeepAlive→sendUDP(keepAlive)` |
| 6 | arc Server.java | **L227-230** | `if(udp!=null && fromConnection.udpRemoteAddress==null){ fromConnection.close(DcReason.error); }` —— vanilla v7 服务器收到 TCP 数据时 UDP 未注册即断开（W15/W16 卡死的根因） |
| 7 | arc Server.java | L293-308 | 收到 RegisterUDP **数据报**：`pendingConnections.remove(fromConnectionID)` → `udpRemoteAddress=fromAddress` → `addConnection` → **`connection.sendTCP(new RegisterUDP())`（TCP 侧确认）** → `notifyConnected()` |
| 8 | arc FrameworkMessage.java | L14-23 | RegisterTCP/RegisterUDP 均带 `int connectionID` |
| 9 | mindustry ArcNetProvider.java | L543-581 | PacketSerializer.write：FrameworkMessage → `put((byte)-2)`（0xfe）+ writeFramework |
| 10 | mindustry ArcNetProvider.java | **L594-610** | writeFramework：Ping=0、DiscoverHost=1、KeepAlive=2、**RegisterUDP=3+putInt(id)**、RegisterTCP=4+putInt(id) |
| 11 | arc UdpConnection.java | L16 / L99-121 / L67-77 | keepAliveMillis=19000；`send()` 把序列化结果整包发为**一个数据报（无长度前缀）**；readFromAddress 更新 lastCommunicationTime |
| 12 | arc TcpConnection.java | L16 / L18 / L87-110 | keepAliveMillis=8000、timeoutMillis=12000、u16 BE 长度前缀帧 |
| 13 | arc NetSerializer.java | L29-35 | writeLength=putShort / readLength=&0xffff（u16 前缀来源） |

## 3. Proxy 重构（mini-services/proxy，TS 2434→1734 行，-700/-29%）

| 文件 | 重构前→后 | 内容 |
|---|---|---|
| `index.ts` | 265→269 | 去 middleware 装载/日志；头部改为"pure relay"说明 |
| `src/control.ts` | 369→440* | 删 middleware 解析/onConnect 否决/arcnet 选项与挂载；新增 `options.udp:boolean`（解析+校验+开 relay）；tag 0x02 帧转发到 session UDP relay（无 relay 时一次性日志丢弃）；错误消息不再引用 middleware 名单 |
| `src/session.ts` | 406→365 | 删 middleware 全链（transforms/inspect/onConnect/onClose/串行异步队列）；S2C 直通 `ws.sendBinary`、C2S 直通 `tcp.write`；保留 pending 缓冲/背压(1MiB pause/512KiB resume)/close 通知；新增 `openUdpRelay()`/`handleClientUdp()`；UDP 错误→session.close（生命周期职责） |
| `src/udp-relay.ts` | 新增 80 行 | **纯 datagram socket 管道**：一 session 一 socket、send(datagram→host:port)、message(→tag 0x02)、close。零解析零游戏语义（原 arcnet.ts 的传输层残部） |
| `src/packet-framer.ts` | 52→43 | 注释更新（0x02 为活通道）；删未使用的 tagName() |
| `src/metrics/stats.ts` | 133→126 | 删 middlewareErrors 字段/noteMiddlewareError |
| `src/arcnet.ts` | 211 行 | **删除** |
| `src/middleware/loader.ts` | 320 行 | **删除** |
| `middleware/`（5 文件） | 267 行 | **删除**（去向见 §5） |
| `README.md` | 全文重写 | 纯透传协议文档（含 W22-N1 变更史） |
| `package.json` | description 更新 | — |

*control.ts 行数包含更详细的协议注释（Java 行号引用）。

`protocol:"udp"`-only connect 仍按原样拒绝（数据报无 connect 生命周期；UDP 以
`options.udp` 附着于 TCP session —— 与 arc 客户端"同目标一 TCP + 一 UDP"的形态一致）。
UDP relay 为 udp4（与原实现一致）；datagram 不做源地址过滤（与原行为一致，README 记录）。

## 4. 客户端补全（src/game/mindustry/net/）

客户端**已有**完整序列化/反序列化路径（W17-A8 起逐步移植）：TcpFrameDecoder（arc u16
帧 + PacketSerializer.read + LZ4 块解压）、buildConnectPacket、buildGamePacketFrame、
StreamBegin/Chunk、NetworkIO.loadWorld、KickReason/String、TypeIO 字符串……本次补的是
**arc UDP 注册**（原先由 proxy arcnet.ts 代打）：

| 文件 | 变更 | Java 依据 |
|---|---|---|
| `packet-io.ts`（336→417 本任务口径*） | 新增 `buildRegisterUdpDatagram(connectionId)` → `fe 03 <i32 BE>`（6 字节，无长度前缀——UDP 数据报即整条消息）；新增 `UDP_REGISTER_INTERVAL_MS=100` / `UDP_REGISTER_TIMEOUT_MS=20000` | ArcNetProvider.writeFramework L603-605 + Client.java L169-174（wait(100)） |
| `net-client.ts`（1150→1246） | ① connect 控制帧 `options.arcnet:true` → **`options.udp:true`**；② `ActiveJoin.udpRegisterTimer` + closeActiveJoin 清理；③ handleFrame RegisterTCP 分支取 `frame.id`（decodeFrameBody 已解析 cid）→ `startUdpRegisterLoop`（100ms 周期发 RegisterUDP 数据报经 tag 0x02，直到 RegisterUDP 在 TCP 上确认/失败/5s ARC_CONNECT_TIMEOUT_MS 失败——超时文案与 Java 一字不差）；④ RegisterUDP 确认分支 `stopUdpRegisterLoop`；⑤ 头部/注释更新（proxy 纯管道、注册客户端化） | Client.java L156-181/L261-271/L274-284；Server.java L293-308（TCP 确认） |

*packet-io.ts 现为 544 行，其中 ~127 行为并行任务 W22-N3 的 PacketReader/PacketWriter
（auto-backup 已混入提交）；本任务净增 ~31 行。

保持不变：TCP keepAlive 8s（`TCP_KEEPALIVE_FRAME`）、UDP keepAlive 19s
（`UDP_KEEPALIVE_DATAGRAM`，`udpRegistered` 门控）、12s 读超时、WS URL `/?XTransformPort=3001`、
bridgeWsUrlCandidates 双候选、错误分类 Net.showError 级联。`testProxyConnection`（TCP-only
可达性测试）与代理新代码天然兼容（不传 udp 即无 relay）。

## 5. 被删协议级逻辑去向表（middleware/）

| 文件 | 行数 | 去向 |
|---|---|---|
| `block-commands.js` | 48 | **删除**。按首字节丢帧的 demo（头部自认不可靠——WS 帧边界≠Mindustry 包边界）；可靠过滤现在应在客户端 packet 层（TcpFrameDecoder 之后的 id 判定），无需保留 |
| `chat-logger.js` | 53 | **删除**。可打印串启发式；客户端已按真实包结构解析，NET_RX_DEBUG 有 `[net-rx]` 诊断日志 |
| `log-packets.js` | 24 | **删除**。客户端已有 `[net-rx] tcp chunk head=…` hex 诊断（W18-A5） |
| `modify-player-name.js` | 71 | **删除**。玩家名改写 = 客户端在 `buildConnectPacket` 前改 `Vars.player.name` 即可（客户端自己序列化 ConnectPacket），字节替换 hack 无存在价值 |
| `traffic-stats.js` | 71 | **删除**。字节统计已由 proxy `/stats`（bytesIn/bytesOut per-session）与客户端 keepalive 计时器覆盖 |

沙箱装载器 `src/middleware/loader.ts`（new Function 软沙箱、priority 排序、100ms 超时护栏、
transform 链）为上述拦截而存在 → 一并删除。README "History (W22-N1 refactor)" 记录了这一变更。

## 6. 兼容性

- 前端连接流程不变：同一 WS 路径 `/?XTransformPort=3001`（Caddy 网关规则未动），mini-services
  各自独立端口照旧（proxy :3001）。
- 控制协议唯一 breaking 点：`options.arcnet` → **`options.udp`**（代理与客户端同仓同改，
  仓库内无其他调用方；旧字段若被外部客户端发送会被静默忽略——parseConnect 只认 `udp`）。
- `/stats` 去掉 `middlewareErrors` 字段（无消费方）。
- 心跳/idle/背压/pending 缓冲/安全链（auth/allowlist/限流/反 SSRF）全部保留原语义。

## 7. 验收证据

1. `cd mini-services/proxy && bun run typecheck` → exit 0（含并行任务的 serverping.ts 一并过检）。
2. `cd /home/z/my-project && bun run lint` → exit 0（两轮：改动后 + 最终态复跑）。
3. **端到端冒烟**（自起 fake Mindustry 服务器 [TCP+UDP 同端口 3978，发 RegisterTCP、
   收 RegisterUDP 数据报→TCP 回 RegisterUDP 确认、TCP/UDP 回显] + 自起重构后代理 :3989 +
   WS 客户端驱动**真实的客户端函数** TcpFrameDecoder/buildRegisterUdpDatagram 走完整注册
   握手）：`bun agent-ctx/tmp-w22n1/proxy-smoke.ts` → **10/10 PASS**
   （healthz/connected/构造字节/分片 RegisterTCP cid=0x11223344/注册确认/TCP 字节级回显/
   UDP 数据报字节级回显/close 通知/stats 无 middlewareErrors）。
4. **活体验证**：沙箱 :3001 常驻代理（bun --hot）已热加载新代码（`/stats` 已无
   middlewareErrors 字段），`bun agent-ctx/tmp-w22n1/proxy-live3001.ts` → **5/5 PASS**
   （options.udp connect / RegisterTCP cid / TCP 确认 / UDP 回显 / close）。

## 8. 主控需要验证的命令（真实联机，本代理无法替代）

```bash
# (a) 代理已跑新代码（活体验证已过）；如需重启：
cd /home/z/my-project/mini-services/proxy && bun run start      # 或 bun run dev (--hot)

# (b) 本地真实服务器（agent-ctx/mserver 已有 server-release.jar + 配置）
cd /home/z/my-project/agent-ctx/mserver && java -jar server-release.jar   # 6567

# (c) 浏览器走完整 join（页面 :3000 → Join → 本地服务器 127.0.0.1:6567）：
#     期望日志序列：proxy "relaying 127.0.0.1 <-> 127.0.0.1:6567 (+udp datagram relay)"
#     客户端 [net-rx] fw4(RegisterTCP) → 注册数据报 → fw3(RegisterUDP 确认)
#     → ConnectPacket → WorldStream → connectConfirm → in-game。
#     （W21-A8d 的 e2e 脚本 agent-ctx/tmp-w21a8b/*.sh 仍可复用，但其 connect 控制帧
#      若写死 arcnet:true 需改为 udp:true —— 历史脚本，未改。）

# (d) 复跑冒烟（无需真实服务器）：
cd /home/z/my-project && bun agent-ctx/tmp-w22n1/proxy-smoke.ts      # 10/10
bun agent-ctx/tmp-w22n1/proxy-live3001.ts                            # 5/5（打 :3001）
```

## 9. 并行任务注意（W22 波次同仓并发）

- `mini-services/proxy/src/serverping.ts`（149 行，未跟踪）是 **W22-N4** 的文件（服务器
  ping 探针，其头注明确"配合 W22-N1 纯 relay"），只 import `./metrics/stats`，当前
  **未被任何入口 import**（等待该任务接线）——本任务未动它，tsc 一并过检。
- `packet-io.ts` 内另有 W22-N3 的 PacketReader/PacketWriter/readStringArray（auto-backup
  已混入提交）；与本任务的导出无冲突，lint/tsc 全绿。

## 10. 待办 / 风险

- [ ] 真实服务器联机由主控执行（§8 命令）；沙箱内无法完成。
- [ ] in-world UDP 实体同步（ClientSnapshot/StateSnapshot）仍未消费（原状，非本任务范围）。
- [ ] `agent-ctx/tmp-w21a8b` 历史 e2e 脚本若写死 `arcnet:true` 需随主控复验时改 `udp:true`。
- [ ] UDP relay 为 udp4 + 不做源过滤（与原 arcnet 行为一致；如需收紧可在 UdpRelay 加
      rinfo 比对，属可选加固）。
