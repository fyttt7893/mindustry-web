# W27-B3 设计文档 — @Remote 网络包动态注册与透传（Java mod 自定义包）

Task ID: W27-B3 · P1 · 2026-12-23 · 交付物：`src/game/mindustry/net/remote-registry.ts`（新）+ `net-client.ts`/`boot/launcher.ts` 接线 + `/tmp/w27-ops/scripts/` PoC×3

---

## 0. 摘要（5 句）

1. `RemotePacketRegistry`（`src/game/mindustry/net/remote-registry.ts`，724 行）把 Java `@Remote` 的注解语义（targets/called/forward/unreliable/priority/variants）逐字段复刻成声明式 API，运行时按 v160.8 核心包区间之后的**动态段 173..255** 分配 packet id（对照 `Net.registerPacket` 的顺序分配 + byte 寻址上限）。
2. 序列化桥按 Java `CallGenerator.makeWriter/makeReader` + `TypeIO` 的逐类型字节格式（writeString L1241-1248、writeEntity L554-560、writeBlock L578-585 等 18 种参数类型）经 `arc/util/io.ts` 的 Writes/Reads 编解码，含 **W26 修正后的 b() 有符号语义**（byte 参数 -1 → 0xFF → 解回 -1，不是 255）。
3. 透传双向打通：收包侧 `net-client.ts handleFrame` 未知 id 先查 registry（命中 → 方向 allow() 门 + 优先级队列语义 → mod handler；未命中 → 优雅丢弃，Java 是 IndexOutOfBounds→连接错误，实测见 §6）；发包侧 `invokeRemote/sendRemoteRaw` 经 net-client 的 transport context 走 `buildGamePacketFrame` 出桥。
4. **RAW 模式**给 W27-B4 解释器：真实 mod 包类（NewHorizon 的 `*CallPacket`，B1 调研 §2）的 read/write/handled 本身是 Java 字节码 —— `onRawReceive`/`sendRemoteRaw` 让 B4 解释执行包类字节码、registry 只管 id 与路由（两种模式共存：签名编码 / 原始字节透传）。
5. PoC 三份（纯 bun，无浏览器）：主 PoC 37/37（注册/ID/字节级 roundtrip/TCP 框架 roundtrip/路由命中/player 隐参跳过/方向门/优先级队列/W26 有符号/护栏×5/注销）；RAW PoC 8/8；**实弹差分证据**（经 mdnet-bridge :3030 打真 v160.8 官方服务器 :6567）：未知 id 173 → 服务器 ~10ms 内关闭连接，已知 id 34 同条件存活 5s+ —— Java 行为实证。

---

## 1. Java 对照（行号级，v160.8 源码树 /home/z/mindustry-ref/Mindustry-160.8/）

### 1.1 @Remote 注解语义（annotations/src/main/java/mindustry/annotations/Annotations.java L232-253）

| 注解字段 | Java 默认 | 语义（This→Remote 方向） | JS 对应（RemoteMethodDeclaration） |
|---|---|---|---|
| `targets()` Loc | `server` | **谁可以发起调用**：server=服务器发起（server→client 包）；client=客户端发起（client→server 包）；both=皆可 | `targets?: 'server'\|'client'\|'both'` |
| `variants()` Variant | `all` | server 发起的 one（定向单玩家）/all（广播）变体生成 | `variants?`（元数据；浏览器端口无 server 侧） |
| `called()` Loc | `none` | 方法**同时本地执行**的位置（server/client/both） | `called?` + `onLocal` 回调 |
| `forward()` boolean | `false` | 服务器把 client 调用转发给其他客户端（需 targets=both 才可达，见 §1.4 allow()） | `forward?`（元数据） |
| `unreliable()` boolean | `false` | UDP 而非 TCP（`net.send(packet, !unreliable)`，CallGenerator L341） | `unreliable?`（端口走 TCP，§7 偏差 2） |
| `priority()` PacketPriority | `normal` | low=0/normal=1/high=2（Packet.java L16-20），决定接收端排队行为（§1.5） | `priority?` |

校验规则（RemoteProcess.java L44-51 + CallGenerator L239-249）：targets≠none；**client-invoked 方法第一个参数必须是 Player**（registry 注册时强制）。

### 1.2 生成代码的 wire 语义（CallGenerator.java）

- **write**（L108-153）：逐参数写原语 `WRITE.b/s/i/l/f/d/bool`，复杂类型走 TypeIO 序列化器；**param 0 在 `!where.isServer` 时跳过**（L114-116：客户端发起的调用，caller player 隐式不在包上）；`where==both` 时 param 0 仅服务器写（L128-150 writePlayerSkipCheck）。
- **read**（L156-221）：`read(READ, LENGTH)` 先 `DATA = READ.b(LENGTH)` 整段缓存，`handled()` 再从 BAIS 解字段。JS 端等价物：TcpFrame 已解出完整 payload（u16 uncompressedLen + LZ4 由 PacketSerializer 层完成，packet-io.ts decodeFrameBody），registry 直接对 payload 解字段 —— 字节结果一致。
- **Call 门面**（L224-349）：本地调用（called 匹配或 net inactive）→ `if(checkString(where))` 门 → `net.send(packet, !unreliable)`；one 变体 `playerConnection.send(...)`，forward 变体 `net.sendExcept(...)`。
- **handleClient/handleServer**（L359-394）：接收端执行方法体；server 侧 `con.player` 填充隐式 param 0，forward 时再广播。

### 1.3 packet id 分配（net/Net.java L46-81）

- 静态块：StreamBegin=0, StreamChunk=1, WorldStream=2, ConnectPacket=3, AssetRequirementStream=4, AssetStream=5, TextureStream=6（L46-53）→ `Call.registerPackets()`（L56）注册 166 个生成 @Remote 包（v160.8 共 **173 项**，证据：W21-A8 反射 dump `/tmp/W21-A8-v160.8-packet-ids.txt`，packet-io.ts 头注同源）。
- `registerPacket(Prov)` L60-67：**id = packetProvs.size 顺序分配**；mod 的生成包类（jar 内 `mindustry.gen` 或 mod 自己包名下，B1 调研 §2 实测 NewHorizon NHRegister static 块 16 次 `Net.registerPacket`）在核心之后追加。
- id 是**单字节**：`getPacketId → byte`（L73-77）、`newPacket(id) → packetProvs.get(id & 0xff)`（L79-81）→ 全局上限 256；v160.8 动态段 = **173..255（83 槽）**。

### 1.4 方向门 allow()（CallGenerator L59-66 + ArcNetProvider L512-513）

生成 `allow(server)`：targets=server → `!server`（仅客户端可收）；targets=client → `server`（仅服务器可收）；targets=both → 默认 true。`PacketSerializer.read` 里 `if(!packet.allow(net.server())) throw "Invalid packet type for endpoint"`。**端口落点**：registry.route() 对 targets=client 的到达包 consumed+丢弃（JS 端永不出现该方向的合法到达）。

### 1.5 接收优先级队列（Net.handleClientReceived L284-334）

`if(clientLoaded || p == priorityHigh)` 立即分发；否则 normal 入 `packetQueue` 等 `setClientLoaded(true)`（L148-156 flush）；low 直接丢。**端口落点**：route() 三分支同构 + `remoteNotifyClientLoaded()`（net-client 在世界流完成时调）/ `remoteNotifyDisconnected()`（closeActiveJoin 时清队列）。

### 1.6 TypeIO wire 格式（core/src/mindustry/io/TypeIO.java）

| 类型 | 写 | 读 | 行号 |
|---|---|---|---|
| string | `b(1)+u16len+modifiedUTF8` / `b(0)` null | `b()!=0 → str()` | L1241-1257 |
| player/entity | `i(id)`，-1=null | `i` | L554-560 |
| posEntity/building | `i` | `i` | L546-548 / L562-564 |
| block/item/liquid/unitType/bulletType | `s(id)`，-1=null（无 null 版不写） | `s` | L578-585 / L1214-1221 / L1197-1203 / L1142-1148 / L1206-1211 |
| effect | `s(id)` 写，**`us()` 读**（上游不对称 quirk，端口镜像） | `s&0xffff` | L1150-1156 |
| team | `b(id)`，0=null | `b`（有符号） | L1126-1132 |
| color | `i(rgba8888)` | `i` | L1158-1160 |
| bytes | `s(len)+raw` | `s` len + raw | L1280-1286 |
| boolean/byte/short/int/long/float/double | `Writes.bool/b/s/i/l/f/d` | `Reads.*`（**b 有符号 = W26 修正**） | CallGenerator L134-135 |

## 2. ID 策略（决策与理由）

1. **动态段基点 173**：v160.8 核心 173 项（0..172）由反射 dump 实证（不随 mod 变化）；注册 API 拒绝 id<173（防污染核心区间——对照 Java：核心静态块先注册，mod 只能追加）。B1 调研提到 NewHorizon 文档"id ~184 之后"系其针对更新版本的测量；本端口对齐 **v160.8 = 173**（packet-io.ts 头注 + W21-A8 dump 同源）。
2. **顺序分配 + 越过空洞扫描**：默认首个空闲 id（Java 是严格 append-only `packetProvs.size`；端口允许注销→空洞复用，语义在"同 mod 集合同顺序注册"场景下与 Java 一致）。
3. **显式 pin**：`registerRemoteMethod(decl, { id })` —— B5 需要精确镜像某服务器的 mod 注册序（Java 的 id 一致前提 = 服务器/客户端装同集合同序 mod；跨端不同步时 Java 同样错位，非端口新增缺口）。
4. **上限 255**（byte 寻址，Net.newPacket `id & 0xff`）：超出/重复名/targets=none/client 无 Player 首参 → 抛错（PoC T10 五护栏）。

## 3. API（net/remote-registry.ts，全导出）

```ts
// 声明（对照 @Remote 注解 + 参数签名）
interface RemoteMethodDeclaration {
  name: string; params: RemoteParam[];              // {type, name}，18 种 wire 类型
  targets?: 'server'|'client'|'both';              // 默认 server（Annotations L234）
  variants?: 'one'|'all'|'both'; called?: RemoteLoc;
  forward?: boolean; unreliable?: boolean; priority?: 'low'|'normal'|'high';
  onReceive?: (args, meta{id,length}) => void;     // 签名模式收包 handler（B5）
  onLocal?: (args) => void;                         // called 语义本地执行体
  onRawReceive?: (data: Uint8Array, meta) => void; // RAW 模式：原始字节交 B4 解释器
}
registerRemoteMethod(decl, {id?}) → RemoteMethodHandle {id, name, packetName, signature, …}
unregisterRemoteMethod(name) · setHandlers(name, {onReceive?, onLocal?})
invokeRemote(name, args): boolean        // Call.<name>() 门面语义：called 本地调用 + 方向门内 send
sendRemoteRaw(name, payload): boolean   // RAW 发送（B4 解释器产出 write() 字节）
routeRemotePacket(id, data): boolean    // net-client handleFrame 收包钩子（§4）
setRemoteNetContext(ctx)                 // net-client 接线（§4）；bun 测试可注入假 ctx
remoteNotifyClientLoaded() / remoteNotifyDisconnected() / remoteRegistryStats()
```

**B4/B5 消费方式**：
- B5（虚拟 mod 验收）：`registerRemoteMethod({name:'modCustomFx', params:[float x, float y, string fxName], targets:'server', onReceive})` → `invokeRemote` 发送 / `routeRemotePacket` 路由 / `remoteRegistryStats()` 观测；浏览器侧 `__game.net.remote.*`（boot/launcher.ts 已接线）。
- B4（真 mod 字节码）：mod 的 `*CallPacket` 类由解释器执行其 write/read/handleClient 字节码；registry 用 `onRawReceive`（收包原始字节直通）+ `sendRemoteRaw`（预编码字节发送），id 与方向门/优先级由 registry 统一管理。

## 4. net-client.ts 接线（三处，最小侵入）

1. `handleFrame` 包分发尾部（原"unhandled bucket"前）插 `if (routeRemotePacket(id, data)) return;` —— 未知 id 先查动态注册表（核心 id 永远 miss，走原丢弃路径）。
2. `onWorldStreamComplete` 的 `join.clientLoaded = true` 后调 `remoteNotifyClientLoaded()`（= Net.setClientLoaded(true) flush）；`closeActiveJoin` 调 `remoteNotifyDisconnected()`（断线清队列）。
3. 模块尾 `setRemoteNetContext({netActive/isClient/clientLoaded/sendPacket})`：sendPacket → `sendTcp(join, buildGamePacketFrame(id, payload))`（Java net.send → ArcNetProvider.sendClient → PacketSerializer 框格式）。registry 自身零 transport 依赖（headless 可测，PoC 即此）。

## 5. PoC 验收（/tmp/w27-ops/scripts/，bun 直跑，tsconfig paths 指向项目 src）

| 脚本 | 覆盖 | 结果 |
|---|---|---|
| `w27b3-remote-poc.ts` | T1 注册/ID（173/174/200pin/175 空洞/176/177）·T2 字节级 roundtrip（16B 与手构期望逐字节相等：f32×2+TypeIO string）·T3 TCP 框架 roundtrip+**路由命中打印**（handler 收到 123.5,-45.75,"explo"）·T4 player 隐参跳过（10B payload 无 i32 player；server 侧解回 [null,10,20,'boom']）·T5 invoke 门面（modFxRequest 发 id174 reliable=false；modCustomFx called=client 仅本地+不发）·T6 未知 id 优雅丢（route→false）·T7 方向门（targets=client 到达 → consumed+dropped）·T8 优先级队列（normal 入队/low 丢/high 即时分发 + clientLoaded flush）·T9 **W26 有符号 byte**（-1 → 0xFF → 解回 -1）+ 全原语边界值（bigint 2^40、f32/f64、null string）·T10 护栏×5 ·T11 注销 | **37/37 PASS** |
| `w27b3-raw-mode-poc.ts` | RAW 模式：framed 原始字节 onRawReceive 逐字节一致；"解释器"手工解 wire（string+i32）还原 nh-launch/42；sendRemoteRaw 方向门/未知方法拒绝；raw 队列+flush | **8/8 PASS** |
| `w27b3-unknown-id-live.ts` + `w27b3-control-id-live.ts` | **实弹差分**（mdnet-bridge :3030 → 官方 v160.8 :6567）：未知 id 173（4B payload，pre-ConnectPacket）→ 服务器 **~10ms 关连接**（Java Net.newPacket IndexOutOfBounds 行为实证）；对照已知 id 34 同条件注入 → **存活 5s+** | 双双实证 |

## 6. 未知 id 的行为学（Java 实证 vs 端口决策）

- **Java 接收端**（服务器或客户端）：未知 id → `packetProvs.get(id&0xff)` IndexOutOfBounds → ArcNetException → 连接错误（实弹：10ms 关闭）。
- **端口决策（已记录偏差）**：JS 客户端对未注册 id **优雅丢弃**（net-client 原有行为不变，仅先过 registry）。理由：①端口对未移植的 in-world 包本来就是丢弃策略（W18-A5 起）；②vanilla 服务器推包给"少装 mod 的客户端"时 Java 也会死——浏览器端口选择不死更稳（B5 如需严模式可改 route() 抛错）。**发送侧**不受影响：只有注册过的 mod 方法才会发动态 id（vanilla 服务器收到必关连接——实弹已证——所以 mod 未加载时绝不该发，invokeRemote 天然满足）。

## 7. mdnet-bridge 对接说明（mini-services/mdnet-bridge :3030）

- **零改动透传**：bridge 是纯字节中继（0x01 TCP / 0x02 UDP tag，README L49-55）；动态 id 包与核心包在同一条 TCP 流上逐字节相同地过桥——**mod 包无需 bridge 任何配合**。本任务未改 bridge 一行。
- arc 握手（RegisterTCP/UDP 观察+代注册，README L56-72）对动态 id 包同样前置成立；`setBridgePort(3030)` 走 :3030 或默认 :3001 均可。
- **unreliable 包的 UDP 通道**：bridge 已双向中继 0x02 UDP datagram，但 arc 的 UDP 游戏包帧格式（无 u16 前缀差异）未在 JS 端实现——当前所有 mod 包走 TCP（net-client sendPacket 忽略 reliable 位，registry 仍传递该语义供后续启用）。后续工作：实现 arc UdpConnection 的对象序列化帧后，把 sendPacket 的 reliable=false 分流到 0x02 tag。
- 运维注意：本轮发现 :3030 曾掉线（沙箱内存紧张），已 `setsid nohup bun run start` 重启并验证 healthz；**dev :3000 本轮也处于宕机状态**（按铁律未动、未重启，仅上报）。Java 官方服务器 :6567 健在（实弹证据用）。

## 8. 偏差与已知限制（全部记录在案）

1. 未知 id 优雅丢弃 vs Java 连接错误（§6；实弹对照证据在案）。
2. unreliable 包走 TCP（reliable 语义保留传递；arc UDP 游戏包帧是后续工作）。
3. variants/forward 是元数据（浏览器端口无 server 侧；forward 只在 B4 解释器跑 server 端逻辑时才有意义，当前仅记录）。
4. 注册分配允许注销后空洞复用（Java append-only）；跨端 id 对齐用 `{id}` pin 显式声明。
5. effect 类型读侧 `us()` 上游 quirk 已镜像（写 s / 读 s&0xffff）。

## 9. 交付物清单

- `src/game/mindustry/net/remote-registry.ts`（新，~724 行：类型/常量/18 类型编解码/Registry 类/单例+模块函数）
- `src/game/mindustry/net/net-client.ts`（+3 处接线：import、handleFrame 路由钩、clientLoaded/disconnect 通知、模块尾 context 接线）
- `src/game/boot/launcher.ts`（`__game.net.remote.*` 调试面，B5 evaluate 驱动）
- PoC：`/tmp/w27-ops/scripts/{w27b3-remote-poc.ts, w27b3-raw-mode-poc.ts, w27b3-unknown-id-live.ts, w27b3-control-id-live.ts}`（+该目录 tsconfig.json paths）
- 本文档 + 心跳 `agent-ctx/W27-B3-PROGRESS.md` + `agent-ctx/W27-B3-FINAL.md`
