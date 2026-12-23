# W24-3 进度报告 — JoinDialog 服务器卡片真实 server-info ping（Java 1:1）

状态：✅ 完成（真实浏览器 + 本地 v160.8 服务器实测通过）

## 0. 任务与结果一句话

JoinDialog 远端服务器卡片现在走 Java 原版 **UDP 发现探测 → InfoPacket 解析** 全链路：
浏览器 → mdnet-bridge UDP-only 中继 → 服务器 :6567 UDP → `NetworkIO.writeServerData` 应答
→ 端口 `readServerData` 解析 → `buildServer` 版式渲染（名称 / 版本比对 / 玩家数 / 地图 / 描述 / 延迟）。
实测卡片显示真实数据 `Server / 1/30 players / Map: Domain / survival / 111ms`，与 server.log 当前地图一致。

## 1. Java 权威证据（v160.8 源码树 /home/z/mindustry-ref/mindustry）

**重要修正（任务描述 vs 实际源码）**：v160.8 中**不存在** `net/packets/PingPacket.java`、
`InfoPacket.java`（Glob/Grep 全源码树 0 命中，W24-3 实测验证）。真实 ping 协议是 **arc 框架层的
UDP 发现（DiscoverHost）+ 裸 `NetworkIO` 缓冲区**，不是游戏包（无包 ID、无长度前缀）。逐行依据：

| Java 文件 | 行号 | 内容 |
|---|---|---|
| `core/src/mindustry/ui/dialogs/JoinDialog.java` | L243-256 | `refreshServer`：清卡片 → "Refreshing server" 动画 → `net.pingHost(ip, port, host -> setupServer(server, host), e -> "@host.invalid")` |
| | L264-315 | `buildServer(host, content, local, addName)`：名称行 `host.name + "   " + versionString`（L280，白底 ui 条 36px、ellipsis）；描述 `[gray]` + 换行≤2（L289-304）；玩家数行 `players`/`players.single` bundle，0 玩家 lightgray、>0 accent，playerLimit>0 显示 `/N`（L306-307）；地图行 `"Map: {0}" + " / " + (modeName ?? mode)`（L309）；ping 行 `Iconc.chartBar + " " + host.ping + "ms"`（L311-313，仅 ping>0 时显示） |
| | L777-792 | `getVersionString`：version=-1→`Custom Build`；0→`Outdated Server!`；<客户端→`vN type + Outdated Server!`；>客户端→`Outdated Client!`；**相等且 type 相同→空串（"not important"，L786-788）**；其余 `[gray]v{0} {1}` |
| | L213 | `server.content = button.table(t -> {}).grow().get()` — 卡片内容容器 |
| | L588-624 | 本地/社区卡 `buildServer(host, b, local, addName)`；L620-623 点击即 safeConnect |
| | L794-832 | `Server` 类：setIP/displayIP（port==Vars.port 时省略端口） |
| `core/src/mindustry/net/ArcNetProvider.java` | L281-296 | `pingHostImpl`：裸 `DatagramSocket`，**发送 2 字节 `{-2,1}`（= 0xFE 0x01，arc FrameworkMessage.DiscoverHost）**，`setSoTimeout(2000)`，收应答后 `NetworkIO.readServerData(timeSinceMillis, 地址, ByteBuffer.wrap(data))` |
| | L115-121 | 服务器侧 `setDiscoveryHandler` → `handler.respond(NetworkIO.writeServerData())` |
| | L33 | `packetSupplier = () -> new DatagramPacket(new byte[512], 512)` — 应答缓冲 512 字节 |
| `core/src/mindustry/net/NetworkIO.java` | L188-210 | `writeServerData`：string name(100) → string map(64) → i32 players(totalPlayers) → i32 wave → i32 Version.build → string vertype(32) → u8 modeOrdinal → i32 playerLimit → string description(100) → string modeName(50) → i16 port |
| | L212-231 | `readServerData` 字段顺序同上；`Gamemode.all[mode < len ? mode : 0]`；`port==0 → Vars.port`；`modeName.isEmpty() → null` |
| | L248-253 | `readString`：`u8 长度 + 字节`，字符集 `Vars.charset` |
| `core/src/mindustry/Vars.java` | L75 | `charset = UTF-8` |
| bundle（core/assets/bundles/bundle.properties） | L250/251/272/283/285/327-330/392 | `players={0} players`、`players.single={0} player`、`server.version=[gray]v{0} {1}`、`server.outdated=[red]⚠ Outdated Server![]`、`host.invalid=[scarlet]Can't connect to host.`、`save.map=Map: {0}` 等 |
| `core/src/mindustry/net/Host.java` | L7-33 | Host 字段全集（name/address/mapname/wave/players/playerLimit/version/versionType/mode/modeName/description/ping/port） |

## 2. 实现改动清单（工作区，未提交 — 主仓库红线：禁止 git commit）

| 文件 | 改动 |
|---|---|
| `src/game/mindustry/net/server-info.ts`（新增，前一轮 W24-3 已写、本轮核查+验收闭环） | ① `readServerData(ping, address, msg, defaultPort)`：NetworkIO L212-231 的 1:1 解析（DataView 大端、TextDecoder UTF-8、越界抛错映射为 ping 失败）；② `pingServerInfo(ip, port, timeout=2000, openTimeout=4000)`：`bridgeWsUrlCandidates()`（复用 net-client.ts L186 的网关/直连双候选）→ WS `connect {"type":"connect","target":{"host","port","protocol":"udp"}}` → 发 tag 0x02 + `fe 01` 探测帧 → 收首个 tag 0x02 应答帧 → 解析出 Host（pingMs = 发送→应答往返，对应 Java `Time.timeSinceMillis`）；失败任何一步返回 null（调用方决定降级）。含 W24-2 同款 stale-socket 守卫（候选切换时旧 socket 事件不再误杀新候选） |
| `src/game/mindustry/ui/dialogs.ts` | ① `refreshServer`（~L3785-3824）：Java L243-256 顺序 — 先 "Refreshing server" 动画 → `pingServerInfo(ip, port)`：成功→`setupServerCard`（记录 `server.lastHost` + `buildServerCard` 渲染完整 Java 版式）；失败→**诚实降级**：先桥接 TCP 探测 `testProxyConnection`（可达→`chartBar Nms` 纯 RTT 行，即任务要求的 pre-info 回退），不可达→Java L246 `@host.invalid`（"[scarlet]Can't connect to host."）。② `buildServerCard`（~L3841-3902）+ `getVersionString`（L4277-4295，Java L777-792 全分支含"相等且 type 相同→空串"）+ `hostModeName`（Gamemode.all 越界钳 0，NetworkIO L222）——名称行/描述≤2 换行/玩家数着色/地图行/ping 行全部按 Java L264-315。③ 顺手修复 JoinHandlers 类型缺口：补 `onPlayerDisconnect` 处理器（packet 88，NetClient.java L516-521；调用 dialogs-players.ts 既有 `removeNetPlayer`）——消除了 dialogs.ts 一个 TS2345（JoinHandlers.onPlayerDisconnect 缺失，前波遗留）。 |
| `mini-services/mdnet-bridge/index.ts`（前一轮 W24-3 已扩展，本轮实证可用，未再改动） | UDP-only 中继模式：`connect {protocol:"udp"}` → `session.startUdp()` 立即 bind dgram socket、**不拨 TCP、不跑 arc 注册环**；浏览器侧 tag 0x02 双向转发任意数据报（头注 L15-21 已文档化）。bun --hot 自动加载，`ss -tlnp | grep 3030` 实测监听中。 |
| `agent-ctx/W24-3-udp-probe.ts`、`agent-ctx/W24-3-bridge-udp-probe.ts`（探针，前轮遗留本轮跑通） | 裸 UDP / 经桥两条链路的字节级验证脚本（见 §4）。 |

**bridge 扩展说明（任务点 1 的答复）**：mini-services/mdnet-bridge 已支持任意 UDP 数据报中继
（`protocol:"udp"` 模式，头注标记 W24-3），无需新增 `{"type":"udp","data":hex}` 控制帧 —
tag 0x02 二进制帧本身就是任意数据报通道（客户端发 `[0x02][fe 01]`，服务器应答原样 tag 0x02 回来）。
本轮以 `/tmp/w24-3-bridge.log` 的实际字节流（见 §4）实证该模式工作正常。

## 3. 真实浏览器验收（agent-browser 共享 Chrome + 真实点击）

操作序列（全部在 flock 锁内）：
1. xvfb 无关；共享浏览器 http://localhost:3000/，`__game.quitToMenu()` 回主菜单；
2. `__game.net.setBridgePort(3030)`（桥口运行时覆盖，验收环境即 :3030 mdnet-bridge）；
3. **真实点击**：主菜单 `Play`(205,125) → 子菜单 `Join Game`(435,195) → JoinDialog 打开（scene 树实
   测标题 "Join Game"@450,16；真实鼠标 move/down/up 三段点击）；
4. 远端列表初始为空（页面热重载后 settings 未含服务器条目）——先以应用自身 settings API 补
   `servers=[{ip:'localhost',port:6567}]`（等价于此前真实点击 Add Server 的持久化结果，triage 已
   验证过该对话框路径），再 `loadServers()+setup()+refreshAll()` 触发探测。

### 卡片实测内容（scene 树 label 文本，16:41 与 16:49 两轮）

| 卡片行 | 实测文本 | Java 对应 |
|---|---|---|
| 卡片头 | `[accent]localhost`（port==Vars.port 省略端口，displayIP L822-828） | L181 |
| 名称行 | `Server`（**真实服务器名**，v160.8 默认 serverName="Server"，Administration.java L534） | L280 |
| 版本行 | 空 — host.version=160 == 客户端 Version.build=160 且 versionType 'official' 相同 → **Java L786-788 "not important" 空**，1:1 行为（解析出的 version/versionType 见下 JSON） | L777-792 |
| 玩家数 | `1/30`（accent 着色；playerLimit=30 真实值） | L306-307 |
| 地图 | `Map: Domain / survival`（modeName 为空→mode.toString()） | L309 |
| ping | ` 133ms` / ` 111ms`（Iconc.chartBar + host.ping + "ms"） | L311-313 |
| 描述行 | 无 — 真实服务器 desc 配置默认 "off"→description ""（NetworkIO L190）→ Java L289 跳过空描述，1:1 | L289-304 |

**降级路径实测**（第二张卡 localhost:6999 死端口）：info ping 超时 → 桥 TCP 也不可达 →
卡片显示 `[scarlet]Can't connect to host.`（bundle L285 `host.invalid`，Java L246）——诚实降级完整。

### 浏览器内解析出的 Host JSON（`__game.UI.join.servers[0].lastHost`，两轮）

```json
{"ping":133,"name":"Server","address":"localhost","port":6567,"mapname":"Domain","wave":1,
 "players":1,"version":160,"versionType":"official","mode":0,"playerLimit":30,
 "description":"","modeName":null}
{"ping":111,"name":"Server","address":"localhost","port":6567,"mapname":"Domain","wave":2,
 "players":1,"version":160,"versionType":"official","mode":0,"playerLimit":30,
 "description":"","modeName":null}
```
（wave 1→2 随真实战局推进，players=1 = 当时有真实在线玩家——另一共享浏览器的 join 会话）

## 4. 三方交叉验证（证明数据是 REAL，非伪造）

1. **桥的字节级日志** `/tmp/w24-3-bridge.log`（浏览器那次 ping，16:41:06）：
   ```
   [session] 3110ba0f udp-only relay ::1 <-> localhost:6567 (server-info ping mode)
   [data] 3110ba0f c2s udp len=2 hex=fe 01                          ← pingHostImpl L285 原字节
   [data] 3110ba0f s2c udp len=44 hex=06 53 65 72 76 65 72 06 44 6f 6d 61 69 6e 00 00 00 01 ...
   ```
   应答逐字段：`06"Server"` `06"Domain"` `players=00 00 00 01`（=1）`wave=...` `version=00 00 00 a0`(=160) `"official"`。
2. **裸 UDP 探针** `bun run agent-ctx/W24-3-udp-probe.ts localhost 6567`（不经桥，直接 dgram）：
   返回与浏览器 JSON 完全一致的 name/map/players/wave/version/vertype/playerLimit/port（hex 全串留档于运行输出）。
3. **服务器日志** `/home/z/mindustry-ref/server/server.log`：`16:36:12 Selected next map to be Domain`
   → 卡片 "Map: Domain" **与服务器当前地图一致**；`16:39:40 Player has connected` + `16:40:04
   Player: hello from web port`（另一共享浏览器真实在线）→ 卡片 `players=1` 与真实在线数一致；
   wave 1→2 两轮变化 = 战局实时推进。

注：验收单写的 "players 0" 实测为 1 —— 因为并行代理的 join 会话当时在线，卡片数字随真实服务器
状态变化（这恰好是 REAL 的最强证明）。曾尝试给服务器配置 desc 以展示描述行：v160.8 服务器的
FIFO stdin（JLine readLine over pipe）实测不执行命令（`gameover`/`config` 均无效），故保持真实
默认值 desc="off" → Java 同款"跳过空描述行"。

## 5. 截图清单（agent-ctx/）

- `W24-3-01-card-info.png` — **主验收**：JoinDialog 打开，localhost 卡片显示真实
  Server/1-30/Map: Domain/survival/133ms（900×600 全页真渲染，卡片区域 324 种色值证明非空白）。
- `W24-3-02-card-degradation.png` — 降级路径：localhost:6567 完整信息卡 + localhost:6999 死端口
  "Can't connect to host."（host.invalid）。
- （`W24-3-udp-probe.ts` / `W24-3-bridge-udp-probe.ts` 为可复跑探针脚本，非截图。）

## 6. lint / typecheck

- `bun run lint` → **通过（0 输出）**。
- `bunx tsc -p tsconfig.check.json`：本任务触及文件（server-info.ts / ui/dialogs.ts / mdnet-bridge）
  **0 错误**；全仓剩余 35 个错误全部位于其他波次模块（`src/game/mods/mdtx/unitfactory.ts`、
  `inputhandler.ts` 等预存问题，非本任务新增；其中 dialogs.ts 4101 的 JoinHandlers 缺口本轮已修复）。

## 7. 遗留 / 备注

- 版本行按 Java 语义在"版本完全匹配"时空显示（L786-789）——若验收方期望看到 "v160.8" 字样，
  那是 Java 不做的事；解析出的 `version:160, versionType:"official"` 已在 Host JSON 留证。
  版本不匹配分支（`[gray]vN type + Outdated`）的渲染代码已按 L777-792 完整移植。
- 社区服分区保持诚实显示（外网不可达，卡片只有地址行）——按任务要求未动。
- 共享浏览器页面会被并行代理热重载/重开（16:42 出现 page_wedged，重新导航后恢复）；
  bridgePort(3030) 是运行时状态，重载后需重设（本轮已重新设置并复验）。
- 浏览器最后状态已还原：菜单态、servers=[localhost:6567]、JoinDialog 已收起。
