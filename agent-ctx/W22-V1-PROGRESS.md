# W22-V1 — 本地联机端到端验证（真实 Java v146 服务器 ↔ proxy ↔ JS 协议栈）

**结论：全链路 PASS。** ws→proxy(:3001)→Java v146 服务器（127.0.0.1:6567）握手、世界流、
聊天往返全部打通；服务器日志出现 W22Probe 加入/聊天记录；proxy 会话日志齐全。

验证时间：2026-12-13 14:31–14:43（两轮运行均成功）。

---

## 1) 执行环境（步骤 0-2）

| 步骤 | 命令/事实 | 结果 |
|---|---|---|
| Java 服务器 | `pgrep -af server-release` → PID 29735 `java -jar server-release.jar host`；`ss -tln/uln \| grep 6567` → TCP+UDP 6567 监听 | 已运行，无需重启 |
| proxy 重启 | 旧进程 PID 1391 `bun --hot index.ts` 的 environ **无 LOCAL_DEV** → `pkill -f 'bun --hot index.ts'` 后 `LOCAL_DEV=1 nohup bun --hot index.ts > proxy-dev.log 2>&1 &` | `ss -tln \| grep 3001` → LISTEN |
| proxy 启动横幅 | `proxy-dev.log`: `mindustry-web-proxy v2 (pure relay) listening on port 3001` / `security: LOCAL_DEV=1 allowlistEntries=0 authToken=off` | LOCAL_DEV 生效（loopback 放行） |

## 2) 脚本修正（原 `agent-ctx/tmp-w22-net/real-server-join.ts` 的 4 个 bug）

1. **目标改本地**：`SERVER_HOST '213.165.76.25' → '127.0.0.1'`（原死服）。
2. **ConnectPacket 字符串字段缺 TypeIO 存在标志字节**：原 `writeStringBytes` 只写
   `[u16 len][utf]`，而 Java `TypeIO.writeString`（`io/TypeIO.java` L1241-1248）是
   `write.b(1)` + `write.str`（存在标志 + u16 + UTF）。每字段少 1 字节 → 服务器读串错位 →
   必被踢。已补 `out[0]=1`（对照权威实现 `net-client.ts buildConnectPacket` L576-627 /
   `writeTypeIOString` L525-532）。
3. **包 id 全部换成 v146 真值**：原脚本用 v160.8 常量（chat=105、kick=65/66、
   confirm=34）。对 v146 服务器必须用 v146 注册表。**用服务器 jar 字节码直接提取**
   （`mindustry/net/Net.class` `<clinit>` 基础注册 0-3 + `mindustry/gen/Call.class`
   `registerPackets` invokedynamic 顺序，解析脚本存为
   `agent-ctx/tmp-w22-net/extract-v146-ids.py`，完整表 `v146-packet-ids.txt`）：

   | packet | v146 id | 交叉验证 |
   |---|---|---|
   | StreamBegin / StreamChunk / WorldStream / ConnectPacket | 0/1/2/3 | Net.java L46-56 顺序 |
   | ConnectConfirmCallPacket | **22** | net-client.ts L1154 注 "22 at v146" 一致 |
   | KickCallPacket(String) / KickCallPacket2(KickReason) | **44 / 45** | 见下方"发现问题" |
   | SendChatMessageCallPacket | **71** | — |
   | SendMessageCallPacket / SendMessageCallPacket2 | **72 / 73** | Java NetClient.java L306-329 双重载 |
   | Ping / PingResponse | 56 / 57 | — |

   脚本经 `setMockProtocol(146)` + `protocolGetId(name)`（项目 protocol-map.ts 自身路径）
   取得同一组 id —— **jar 字节码与项目 protocol-map 完全一致**（双源互证）。
   服务器日志中玩家 uuid `AAAAAAAAAAAAAAAAZSLfaQ==`（16 字节 = 8 零 + CRC32 long）也
   反向证明 ConnectPacket 字节布局 1:1。
4. **握手补全 + 修正检测**：补齐 arc 注册流（RegisterTCP→RegisterUDP 100ms 循环→
   ConnectPacket，`fe 03 <i32 cid>` 经 proxy tag 0x02 UDP relay），world-stream 检测从
   `id===2`（WorldStream 包本体从不上线）改为 `StreamBegin(type==2)` + StreamChunk
   计数（`readStreamBegin`/`readStreamChunk`）；收满 `got>=total` 后回发
   ConnectConfirm（id 22 空载荷）；二进制帧兼容 Uint8Array/ArrayBuffer/Blob。

## 3) 运行输出（两轮一致，脚本 `bun agent-ctx/tmp-w22-net/real-server-join.ts`）

```
PASS ws-open-proxy-3001
[t0] connect control -> 127.0.0.1:6567 (tcp+udp relay)
[0.0s] [ctrl] {"type":"connected","sessionId":"77214d8a-..."}
[0.0s] [srv] RegisterTCP (fwid 4) connectionID=-839435870
[0.0s] [srv] RegisterUDP confirm (fwid 3) — arc handshake complete
[0.0s] [tx] ConnectPacket 80B (v146, official) -> server
[0.3s] [srv] StreamBegin world streamId=2 total=27103B
[0.3s] [srv] world stream complete: 27103/27103B
[0.3s] [tx] ConnectConfirmCallPacket (id 22)
[0.3s] [srv] SendMessage-family id=72: [accent]W22Probe[accent] has connected.
PASS proxy-session-established — proxy {connected} control msg
PASS arc-register-tcp — RegisterTCP received
PASS arc-udp-confirm — RegisterUDP confirmed
PASS connect-packet-accepted — world StreamBegin=true complete=true got=27103/27103B
[10.0s] [tx] SendChatMessageCallPacket (id 71) "hello from W22 probe"
[10.0s] [srv] SendMessage-family id=73: [coral][[[#FFFFFFFF]W22Probe[coral]]:[white] hello from W22 probe
PASS chat-round-trip — echo via id 73: [coral][[[#FFFFFFFF]W22Probe[coral]]:[white] hello from W22 probe

world-stream-bytes: 27103/27103B (chunks total 27103B)
packet id histogram: {"0":1,"1":53,"59":1,"72":1,"73":1}
result: ALL PASS
```

（另：服务器→客户端 UDP 状态同步 datagram 持续回流入 ws tag 0x02 —— proxy UDP relay 双向通。）

## 4) 服务器侧证据 — `tail /home/z/java-mindustry/server.log`

```
[12-13-2026 14:42:38] [I] W22Probe has connected. [AAAAAAAAAAAAAAAAZSLfaQ==]
[12-13-2026 14:42:48] [I] W22Probe: hello from W22 probe
[12-13-2026 14:42:48] [I] W22Probe has disconnected. [AAAAAAAAAAAAAAAAZSLfaQ==] (closed)
[12-13-2026 14:42:55] [I] W22Probe has connected. [AAAAAAAAAAAAAAAAZSLfaQ==]
[12-13-2026 14:43:05] [I] W22Probe: hello from W22 probe
[12-13-2026 14:43:05] [I] W22Probe has disconnected. [AAAAAAAAAAAAAAAAZSLfaQ==] (closed)
```

## 5) proxy 侧证据 — `mini-services/proxy/proxy-dev.log`

```
2026-12-13T14:31:16Z [proxy] mindustry-web-proxy v2 (pure relay) listening on port 3001 (bun 1.3.14)
2026-12-13T14:31:16Z [proxy] security: LOCAL_DEV=1 allowlistEntries=0 authToken=off
2026-12-13T14:42:55Z [stats] connection established session=77214d8a-... target=127.0.0.1:6567 ip=::ffff:127.0.0.1
2026-12-13T14:42:55Z [proxy] session 77214d8a-... relaying ::ffff:127.0.0.1 <-> 127.0.0.1:6567 (+udp datagram relay)
2026-12-13T14:43:05Z [stats] connection closed session=77214d8a-... reason="websocket closed" bytesIn=129 bytesOut=36796
```

（bytesOut≈36.8KB ≈ 世界流 27.1KB + UDP 同步 + 消息包 —— relay 纯透传字节数量级吻合。）

## 6) 通过标准结论表

| 标准 | 结果 | 证据 |
|---|---|---|
| ws→proxy→server 握手成功（connect-confirm 或 world-stream 有数据） | **PASS** | RegisterTCP/RegisterUDP 握手 + ConnectPacket 接受 + 世界流 27103/27103B（53 chunk） |
| 服务器日志出现 W22Probe 加入记录 | **PASS** | server.log `W22Probe has connected.` ×2 |
| 聊天往返 | **PASS** | 客户端收 id 73 回显 + server.log `W22Probe: hello from W22 probe` |
| proxy 日志会话建立记录 | **PASS** | proxy-dev.log `connection established ... (+udp datagram relay)`、bytesIn/Out |

## 7) 发现的问题（供主控/后续波次跟进）

1. **packet-io.ts 头注释的 v146 kick id 错误**：注释称 "v146 KickCallPacket@47 /
   KickCallPacket2@48"（L51-62），但 v146 服务器 jar 字节码 + 项目自身 protocol-map
   （`getId` under mock 146）均为 **44/45**（ConnectConfirm=22 与 net-client.ts L1154
   注一致，佐证提取方法可靠）。该注释应为笔误/计数滑差；常量本身是 v160.8 id（与本
   项目宣称 build 160 匹配，不需改代码），仅注释待修。
2. **packets.jsonl 两个幽灵条目**：`UnitSpawnPacket`/`SetBlockPacket` 标 `until:153`
   意为 v146 存在，但 v146 jar 中不存在（见 v146-packet-ids.txt 无此二包；MindustryX
   表数据瑕疵）。因位于表尾不与真实 id 冲突，protocol-map v146 结果不受影响。
3. **net-client.ts 在纯 bun 下不可导入**（循环初始化 `Cannot access 'BulletType'
   before initialization`，bullets-extra.ts L63）——Next.js 打包顺序下正常；测试脚本因此
   保留内联 ConnectPacket 构造。已留 smoke2.ts 复现；后续如需 e2e 脚本复用 net-client
   的 buildConnectPacket，需先解该循环（或继续用内联副本）。
4. 原脚本 `id===2` 的 world-stream 检测永远不触发（世界数据走 StreamBegin id 0 +
   StreamChunk id 1），已修。

## 8) 交付物/工具（`agent-ctx/tmp-w22-net/`）

- `real-server-join.ts` — 修正后的 e2e 验证脚本（可重复运行）
- `check-ids.ts` — protocol-map v146 id 快速核对
- `extract-v146-ids.py` + `v146-packet-ids.txt` — v146 jar 包 id 注册表字节码提取器/结果
- `smoke2.ts` — 可导入模块面复现（protocol-map + packet-io 干净；net-client 不可）

`bun run lint` 通过（本任务未改 `src/` 任何文件；仅 agent-ctx/ 下测试脚本）。

## 9) 下一步建议

- 修 packet-io.ts 头注释 v146 kick id（47/48 → 44/45），顺手记录 v146 chat=71/72/73。
- 后续真实服务器 e2e（多版本 v159/v160 公网服）可直接复用本脚本，只换 host/port 与
  `setMockProtocol(版本)`。
- net-client.ts bun 循环导入若要修：把 buildConnectPacket 的 UUID/CRC/lz4 依赖下沉到
  packet-io（已具备）或拆 `connect-packet.ts` 独立模块。
