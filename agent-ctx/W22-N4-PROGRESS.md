# W22-N4 进度 — MindustryX 跨版本服务器兼容（协议降级/兼容）

任务：Issue 1（部分）—— MindustryX 客户端连接非 MindustryX 服务器（或不同版本）时的协议降级/兼容逻辑。

**结论先行（兼容策略摘要）**：查证表明 MindustryX 客户端**没有自定义联机 packet / 握手扩展**——它加载进官方 vanilla 客户端（`loader/Main.java` L72-73 甚至强制要求 `Version.type == "official"`），联机层 100% vanilla 协议；其"跨版本兼容"= 三件事，本波次已 1:1 移植进 JS 端：
1. **版本伪装**（forceJoin）：`LogicExt.mockProtocol` 替换 ConnectPacket 的 version/versionType 字段（0047 补丁）；
2. **packet-id 重映射**（ProtocolMap + packets.jsonl）：写路径 `getId`、读路径 `mapId`（0063 补丁，mock >= 当前版本时纯直通）；
3. **探测→降级**：连接前探测服务器版本（vanilla 是 UDP info ping），探测失败 → 走纯 vanilla 连接路径（浏览器端由新增 proxy `serverping` 控制消息承载探测，失败时 JoinDialog 原样直连，不影响普通模式）。

---

## 1. 原版查证表（/home/z/mindustry-ref/mindustryx —— TinyLake/MindustryX）

### 1.1 联机协议扩展是否存在？

**不存在自定义 packet/握手扩展；纯 vanilla 协议 + 版本伪装。证据：**

| 文件 | 行号 | 结论 |
|---|---|---|
| `src/mindustryX/loader/Main.java` | L72-75 | `checkVersion()`：`!Version.type.equals("official") || !Version.combined().startsWith(Version.modifier)` → 拒载。MindustryX 是加载进**官方客户端**的 mod，联机身份就是官方 build |
| `patches/client/0007-H.API-add-SendPacketEvent.patch` | 全文 | 唯一的发包级 API：`SendPacketEvent`（发送侧 hook，供其他插件取消发包）——**不是**协议扩展 |
| `src/mindustryX/events/SendPacketEvent.java` | L9-33 | 同上：`con`/`except`/`packet`/`isCancelled`，纯事件 |
| `assets/packets.jsonl` | 176 行 | 不是"新增包"表，而是 **vanilla 各版本 packet 注册表**（since/until），供 ProtocolMap 重映射用（见 1.3） |
| `patches/client/0063-...patch` | Net.java hunk L193-200 | 新增 `Net.allPacketClasses()` API（暴露 vanilla 注册表，无新 packet） |

### 1.2 版本协商：怎么判断对端版本？

| 文件 | 行号 | 内容 |
|---|---|---|
| `src/mindustryX/features/LogicExt.java` | L21 | `public static volatile int mockProtocol = Version.build;`（注释原文：`protocol to mock, for compatible to force join servers. 版本事实来源，默认当前版本`） |
| 同上 | L22-24 | `contentsCompatibleMode`（"Use contentsMapping from server, for compatibility when build version is not same"）、`v146Mode` |
| 同上 | L52-53 | update 块：`v146Mode = mockProtocol == 146; contentsCompatibleMode = mockProtocol != Version.build` |
| `patches/client/0047-UI-forceJoin.patch` | JoinDialog hunk L55-73 | `safeConnect(ip, port, version)`（version 来自 UDP host ping 的 `host.version`）：<br>① L56 先 `LogicExt.mockProtocol = Version.build`（每次连接尝试先复位）；<br>② 版本不匹配 → 弹 forceJoin 对话框：title = `(version > Version.build ? clientOutdated : serverOutdated).toString()`，内容 = `server.versions` + `@forceJoin.tips`，按钮 = `mdtx.join.forceJoin`（强制加入 → `LogicExt.mockProtocol = version; connect(ip, port)`）和 `@cancel`；<br>③ 匹配/未知(-1) → 直接 connect |
| `patches/client/0047` | Packets.java hunk L33-36 | `ConnectPacket.write` 改为 `buffer.i(LogicExt.mockProtocol)` + `TypeIO.writeString(buffer, LogicExt.mockProtocol < 1000 ? "official" : versionType)` —— 伪装成目标版本的**官方**客户端（避免 typeMismatch/customClient kick） |
| `assets/bundles/bundle-mdtx.properties` | L16 | `forceJoin.tips = [gold]MDTX[]: 目标版本可能兼容…（向下兼容 v146-当前版本 是 MDTX 独有特性）` |
| 同上 | L389 | `mdtx.join.forceJoin = 强制加入`（`bundle-mdtx_en.properties` L389 "Force Join"、L16 英文 tips） |
| 版本来源 | vanilla `NetworkIO.writeServerData L188-210` / `readServerData L212-231` + `ArcNetProvider.pingHostImpl L281-296` | 服务器 UDP DiscoverHost 回包里 i32 `version` + 字符串 `vertype`（见 §2） |

### 1.3 降级路径：连 vanilla/旧版服务器时的行为

| 文件 | 行号 | 内容 |
|---|---|---|
| `src/mindustryX/features/ProtocolMap.kt` | L14-95 | 全部：`Entry(since, until)` + `parse/serialize`（L19-31）、缓存 `Version`（L43-50）、`getId`（L52-57，`mockProtocol >= Version.build` 时直接返回当前 id）、`mapId`（L59-65，`check(id>=0)` 对已删除 packet 抛错）、`version()`（L67-94，构建 oldId→curId 映射） |
| `patches/client/0063-HC-v146-protocol-contents-compatible-mode-v146.patch` | Net.java hunk L208-219 | `Net.getPacketId` → `ProtocolMap.getId(packet)`（**所有写出包**）；`Net.newPacket` → `ProtocolMap.mapId(id & 0xff)`（**所有读入包**） |
| 同上 | Net.java hunk L222-229 | `disconnect()` 时 `content.setTemporaryMapper(null)` |
| 同上 | Net.java hunk L230-241 | `object.handled()` 包 try/catch：`contentsCompatibleMode && cause instanceof EOFException` → 忽略 |
| 同上 | NetClient.java hunk L72-79 | `blockSnapshot`（`contentsCompatibleMode` 时直接 return——Block.id/Building.version 对不上，快照读不了） |
| 同上 | TypeIO.java hunks L124-158 | `writeContent`/`writeBlock`：兼容模式写 `content.getTemporaryMapperId(block)`（服务器发来的临时映射 id） |
| 同上 | NetworkIO.java hunks L269-331 | `loadWorld` 的版本分支：`>=159` 才 readDataPatches；`v146Mode` 不读 mapLocales + sun 特判；`<152` 用 `ShortChunkSave`；`153..159` 用旧 readDataPatchesOld；`>=160` readEntities 否则 readTeamBlocks；`!v146Mode` 才读 markers；兼容模式 finally **不清** temporaryMapper |
| `assets/packets.jsonl` | 176 行 | vanilla packet 注册表：`until:153`（ObjectiveCompleted/UnitSpawnPacket/SetBlockPacket 已删）、`since:159/160`（AssetRequirementStream/TextureStream 等）——**用 python 复算确认**：active@160 = 173 条，ConnectCallPacket=33 / ConnectConfirm=34 / Kick=65/66（与 W21-A8 反射 dump 完全一致）；active@159 → ConnectConfirm=33、Kick=60/61；active@146 → ConnectConfirm=22、Kick=44/45 |

**MindustryX 没有的东西（如实记录）**：无自定义握手探测包、无"探测失败自动降级"分支（探测=vanilla 的 UDP info ping，版本不匹配时降级动作=用户手动点"强制加入"）、无 mdtx↔mdtx 专属通道。

## 2. Java vanilla 协议查证（/home/z/mindustry-ref/mindustry）

| 文件 | 行号 | 内容 |
|---|---|---|
| `core/src/mindustry/net/Packets.java` | L144-196 | `ConnectPacket`：字段 version/versionType/mods/name/locale/uuid/usid/mobile/color；`write` L152-172（`buffer.i(Version.build)`、4×TypeIO.writeString、uuid 16 字节+CRC32、mobile、color、mods）；`read` L175-190 |
| `core/src/mindustry/core/NetClient.java` | L93-118 | Connect 事件里构造并发送 ConnectPacket（name/locale/mods/mobile/versionType=Version.type/color/usid/uuid） |
| `core/src/mindustry/core/NetServer.java` | L239-241 | 服务器端 versionType 校验：`versionType == null 或 (!equals(Version.type) && !allowsCustomClients)` → kick `typeMismatch`/`customClient` |
| 同上 | L282-285 | 版本校验：`packet.version != Version.build && Version.build != -1 && packet.version != -1` → kick `packet.version > Version.build ? serverOutdated : clientOutdated`；`version == -1` → `con.modclient = true` |
| `core/src/mindustry/ui/dialogs/JoinDialog.java` | L675-682 | `safeConnect(ip, port, version)`：不匹配 → `ui.showInfo("[scarlet]"+KickReason…+"\n[]"+bundle("server.versions", Version.build, version))`，否则 connect；调用点 L164/561/566/622（版本来自 host ping） |
| `core/src/mindustry/net/ArcNetProvider.java` | L281-296 | `pingHostImpl`：`DatagramSocket` 发 2 字节 `{-2,1}`（= framework 0xfe + DiscoverHost id 1，writeFramework L599-600），`setSoTimeout(2000)`，收包 → `NetworkIO.readServerData` |
| `core/src/mindustry/net/NetworkIO.java` | L188-210 / L212-253 | `writeServerData`（name,map,players,wave,version,vertype,mode,limit,description,modeName,port-u16）/ `readServerData` + `readString`（u8 len + utf8） |
| arc `extensions/arcnet/src/arc/net/Server.java` | L311-317 | 服务器收到 DiscoverHost → `discoveryHandler.onDiscoverReceived` → UDP 回 writeServerData |
| `core/src/mindustry/core/Version.java` | L10-56 | type/build/revision；`build=-1` 为 custom build |
| `core/assets/bundles/bundle.properties` | L259-272 | 报错文案：`server.kicked.clientOutdated = Outdated client! Update your game!`、`serverOutdated`、`typeMismatch`、`customClient`、`server.versions = Your version:[accent] {0}[]\nServer version:[accent] {1}[]`（JS 端 public/assets/bundles/bundle.properties 同文案，L252-265） |
| 客户端 kick UI | `NetClient.java` L401-437 | `kick(KickReason)` → disconnectQuietly + logic.reset + `server.kicked.*` 对话框（JS 端 dialogs.ts onKickReason 已 1:1，W17-A8） |

## 3. JS 端实现（代码修改清单）

| 文件 | 性质 | 要点 |
|---|---|---|
| `src/game/mindustry/net/protocol-map.ts` | **新增**（核心层， vanilla Net.java 补丁的移植） | ① `mockProtocol` 状态 + `v146Mode`/`contentsCompatibleMode` 派生（LogicExt.java L21-24/L52-53）+ `resetMockProtocol`（safeConnect 复位）；② `ProtocolMap` 1:1（`parsePacketEntries`/`serializePacketEntries`/`version()` 缓存/`getId`/`mapId`，含 `mockProtocol >= Version.build` 直通）；③ 内嵌 **packets.jsonl 原文 176 条**（脚本比对与上游逐字节一致）；④ 当前注册表 = active(Version.build=160)（173 条，验证过 = W21-A8 v160.8 dump）。放核心层的原因：上游补丁直接改 `Net.java`，且普通模式必须零影响（直通路径无副作用）；mdtx 层只装 UI |
| `src/game/mindustry/net/net-client.ts` | 修改 | ① `buildConnectPacket`：version 字段写 `mockProtocol()`、versionType 写 `mockProtocol < 1000 ? 'official' : p.versionType`（0047 Packets.java hunk；mock=160 时与 vanilla 字节完全一致）；帧 id 用 `protocolGetId('ConnectPacket')`（恒 3）；② `handleFrame`：读入 packet id 先过 `protocolMapId`（0063 Net.newPacket hunk；mock>=build 直通，映射失败 → failJoin mismatch）；③ connectConfirm 发送 id 用 `protocolGetId('ConnectConfirmCallPacket')`（160→34 / 159→33 / 146→22）；④ ConnectPacketParams.version 注明不再是上线值 |
| `src/game/mindustry/ui/dialogs.ts` | 修改 | ① `safeConnect`：入口 `resetMockProtocol()`（0047 第一行）；hook 存在且 version=-1 → 先 `probeServerVersion`（探测失败 null → proceed(-1) → 纯 vanilla connect = **降级路径**）；不匹配 → hook 存在时走 `showForceJoinDialog`，否则保持 vanilla `UI.showInfo` 文案（bundle key 不变）；② 新增导出 `JoinVersionCompatHook` 接口 + `setJoinVersionCompatHook`（仅 mdtx 层安装——普通模式行为逐字节不变） |
| `src/game/mods/mdtx/protocol-compat.ts` | **新增**（mdtx 层） | ① `probeServerVersion`：bridge 候选链 WS + `serverping` 控制消息（vanilla pingHostImpl 的 2000ms 语义），任何失败 → null（降级触发器）；② `showForceJoinDialog`：0047 对话框 1:1（title=KickReason 文案、`server.versions` + `forceJoin.tips`、`mdtx.join.forceJoin` 强制加入按钮 → `setMockProtocol(version)` + connect、`@cancel`）；③ `initProtocolCompat`/`disableProtocolCompat` 安装/卸载 hook |
| `src/game/mods/mdtx/mdtx-bundle.ts` | 修改 | 新增 `forceJoin.tips`（zh/en，上游 bundle-mdtx(.en) L16 原文）与 `mdtx.join.forceJoin`（强制加入/Force Join，L389） |
| `src/game/mods/mdtx/index.ts` | 修改 | `activate()` 里 `initProtocolCompat()`（仅 `?mdtx=true` 会走到——普通模式零加载零行为差异，与上游"mod 可选"边界一致）；头注释 feature 表补一行 |
| `mini-services/proxy/src/serverping.ts` | **新增**（proxy 服务） | `serverPing()`：UDP `fe 01`（DiscoverHost）+ 2000ms 读超时（pingHostImpl L281-296 语义）+ `parseServerData()`（readServerData L212-253 的 u8len-str/i32/u16 解析，port=0→6567）；`logServerPing` 指标 |
| `mini-services/proxy/src/control.ts` | 修改 | 新控制消息 `{type:"serverping", target:{host,port}}`：走与 connect 相同的校验链（auth→IP 速率限制→allowlist/私网拦截/DNS 解析），探测发往**解析后的地址**；回 `{type:"serverinfo", ...}` 或 `{type:"error"}`。**纯增量**，与 W22-N1 的纯字节中继架构正交（无 session、探测完即关 socket） |
| `agent-ctx/tmp-w22n4/*` | 新增 | 验证脚本：`fake-v146-server.ts`（假 v146 服务器：UDP 发现回包）、`probe-smoke.ts`（3 项探测检查）、`protocol-map-smoke.ts`（19 项协议映射检查） |

**架构决策记录**：上游把 LogicExt/ProtocolMap 放在 mindustryX mod 里、但补丁打在核心 `Net.java` 上；本移植按"普通模式不受影响"的要求把**状态机放核心 net 层**（`protocol-map.ts`，默认直通零行为差异）、**触发 UI 放 mdtx 层**（`protocol-compat.ts`，动态加载）。dialogs.ts 只暴露最小 hook 面（`setJoinVersionCompatHook`），核心不 import mod。

## 4. 验收证据

| 检查 | 结果 |
|---|---|
| `bun agent-ctx/tmp-w22n4/protocol-map-smoke.ts` | **19/19 PASS**（jsonl 与上游 176 条逐字节一致；v160/v159/v146 的 getId/mapId 全部命中 W21-A8 反射值：ConnectConfirm 34/33/22、Kick 65-66/60-61/44-45；flags/reset/roundtrip） |
| `bun agent-ctx/tmp-w22n4/probe-smoke.ts`（先起 fake-v146-server，打**常驻 :3001 活代理**，bun --hot 已自动加载 serverping） | **3/3 PASS**（`serverinfo` version=146 vertype=official；死端口→`serverping failed: ECONNREFUSED`（=客户端降级触发条件）；非法 target→parse error） |
| `cd mini-services/proxy && bun run typecheck` | exit 0 |
| `cd /home/z/my-project && bun run lint`（全量） | exit 0（注：首轮失败是并行任务 W22-N3 的 `dialogs-net.ts` L39 注释里 `label*/` 把块注释提前终止——已按最小 diff 修成 `label* /`，非本任务引入） |
| `cd /home/z/my-project && bun run typecheck` | exit 0 |

## 5. 未完成 / 待办（如实记录）

1. **跨版本世界流解析（0063 NetworkIO.loadWorld 分支）未移植**：JS 端 `network-io.ts` 只解析 v160 世界格式。forceJoin 一个 v<v160 服务器时：握手/ConnectPacket/ConnectConfirm/kick 的 packet-id 都已正确重映射，但 WorldStream 的 zlib 内容仍按 v160 解析——**需要后续波次移植 `<152 ShortChunkSave / 153-159 readDataPatchesOld / >=160 readEntities / v146 无 mapLocales+markers` 分支 + temporaryMapper 内容映射**（0063 的 ContentLoader/TypeIO/NetworkIO hunks）。当前状态：探测+forceJoin UI+协议层已 1:1，世界层是下一个 issue 的硬依赖。
2. **contentsCompatibleMode 的游戏内包抑制未移植**（blockSnapshot 丢弃、EOF 容忍）：属于未移植的 in-world sync 层（net-client.ts 头注已声明），到该层移植时一并做。`protocol-map.ts` 已导出 `contentsCompatibleMode()` 供其使用。
3. **version > Version.build（服务器比我们新）**：上游 forceJoin 对"伪装成更高版本"同样允许（ConnectPacket 照发 mock 值），ProtocolMap 直通（`mockProtocol >= Version.build` 不重映射）——行为一致；但 packets.jsonl 没有 >160 的表项，若未来对端是 v161+ 的新 packet id，`mapId` 会抛 mismatch（与上游 `check` 抛错行为一致）。
4. 假服务器 6599 只在验证脚本里使用（127.0.0.1，本地测试）；proxy 私网拦截默认放行了 loopback（LOCAL_DEV 行为见 allowlist.ts 头注）。

## 6. 主控联机实测需要的验证命令

```bash
# (0) 前置：dev server :3000 与 proxy :3001 已在跑（bun --hot 会自动加载 serverping；
#     若代理被重启过，确认它是新代码：curl -s http://127.0.0.1:3001/healthz）

# (1) 协议映射单元检查（19/19 PASS 应复现）
cd /home/z/my-project && bun agent-ctx/tmp-w22n4/protocol-map-smoke.ts

# (2) 探测链路（对活代理，先起假 v146 服务器；3/3 PASS 应复现）
bun /home/z/my-project/agent-ctx/tmp-w22n4/fake-v146-server.ts &
sleep 1 && bun /home/z/my-project/agent-ctx/tmp-w22n4/probe-smoke.ts
pkill -f fake-v146-server

# (3) 真实联机（浏览器，需要主控/人工执行）：
#   a. 普通模式回归（不回归）：打开 http://<host>:3000/（无 ?mdtx）→ Join →
#      服务器列表点卡 / 输入 IP 直连 —— 行为应与 W21 完全一致（无探测延迟、
#      无新对话框；ConnectPacket 字节不变：version=160、type=official、id=3）。
#   b. mdtx 探测+降级：打开 http://<host>:3000/?mdtx=true → Join → 点服务器卡：
#      代理日志应出现 serverping 行；可达服务器版本=160 → 直接进入连接流程
#      （与普通模式相同）；探测失败（死地址）→ 仍然直接 connect（vanilla 路径），
#      UI 无新增弹窗 —— 这就是"探测失败→降级"验收点。
#   c. forceJoin 对话框：需要一个 version != 160 的可达服务器（可用假服务器起
#      TCP+UDP 全假栈，或公网 v7/v146 服务器）。mdtx 模式点卡 → 探测到 version≠160
#      → 弹"Outdated server!" + 你的版本/服务器版本 + MDTX tips + [强制加入/取消]；
#      点强制加入 → ConnectPacket 应带服务器版本号（可用代理日志/抓包验证
#      version 字段），kick(44/45@v146) 应被 mapId 映射并正常弹出原因对话框。
#      注意 §5.1：v<160 服务器 forceJoin 后 WorldStream 解析仍是 v160 分支
#      （预期会 error.mismatch —— 已知边界，见 TODO）。
#   d. 主控真实 v146 服务器实测命令（如有）：
#      打开 mdtx 模式页面 → Join → 直连 <ip>:6567 → 观察 forceJoin 流程与
#      ConnectPacket version 字段（代理 /stats 或 tcpdump 'port 6567' 可见）。
```

## 7. 备注（并行任务协作）

- 本任务与 W22-N1（proxy 纯中继化）在同一波次并行：N4 的 `serverping` 是**增量**控制消息（无 session、不碰 N1 的 UDP 中继路径），`net-client.ts` 的三处修改均为小面积手术式编辑（N1 的 client-side UDP 注册代码未动）。
- 修了并行任务 `dialogs-net.ts` L39 的注释提前终止语法错（`label*/` → `label* /`，否则全量 lint 挂）——已在对方进度文件未覆盖处由本文件记录。
