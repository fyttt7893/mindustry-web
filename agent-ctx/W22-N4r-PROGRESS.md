# W22-N4r 进度 — MindustryX 跨版本服务器兼容（N4 重试版验证收口）

任务：Issue 1（部分）—— MindustryX 跨版本服务器兼容。前次 W22-N4 超时收尾；本文件为重试版（N4r）的**独立查证 + 现场验收**记录，并确认前次落盘代码完整可用。实现代码（W22-N4 已落盘）本次未再改动——所有检查一次通过，属"验证收口"而非重写。

**注意（路径勘误）**：任务简报里的 `src/game/minecraft/net/net-client.ts` 在本仓库**不存在**；实际文件是 `src/game/mindustry/net/net-client.ts`（N1-N4 各任务通用路径，见 W22-CONTEXT.md §项目内关键路径）。任务简报其余路径（`src/game/mods/mdtx/`）正确。

## 1. 查证结论表（N4r 本轮独立复核，行号均为当日亲验）

### 结论（与 N4 一致，复核成立）

**MindustryX（TinyLake/MindustryX）客户端没有自定义联机 packet / 握手扩展**：它是加载进**官方 vanilla 客户端**的 mod，联机层 100% vanilla 协议；其"跨版本兼容"= 版本伪装（forceJoin）+ packet-id 重映射（ProtocolMap/packets.jsonl）+ 探测（vanilla UDP info ping），已全部 1:1 移植。

### MindustryX 源码复核（/home/z/mindustry-ref/mindustryx）

| 文件 | 行号 | 本轮亲验内容 |
|---|---|---|
| `src/mindustryX/features/ProtocolMap.kt` | L14-95（全文读毕） | packet-id 重映射核心：`Entry(name,since,until)`+`active(version)=version in since..<until`（L15-16）；`parse/serialize`（L19-31）；加载 `assets/packets.jsonl`（L33-41，失败→全部 since=MIN/until=MAX）；`getId`（L52-57：`mockProtocol >= Version.build` 直通）；`mapId`（L59-65，已删 packet 抛错）；`version()` 构建并缓存 oldId↔curId 映射（L67-94） |
| `assets/packets.jsonl` | 176 行（head 亲验） | vanilla packet 注册表（非新增包表）：StreamBegin/StreamChunk/WorldStream/ConnectPacket 无边界（146-160 恒在，id 0-3）；`AssetRequirementStream/AssetStream since:159`；`TextureStream since:160`；`ObjectiveCompleted/UnitSpawnPacket/SetBlockPacket until:153` |
| `src/mindustryX/VarsX.kt` | L23-47 | 仅为 mod 元数据 version 字符串解析，与协议无关 |
| 其余命中文件（MetricCollector/ReplayData/AutoUpdate/UiTextBundle*） | — | version 均指**mod 自身版本/更新器**，非联机协议——MindustryX 确无协议扩展（如实记录） |

### vanilla Java 复核（/home/z/mindustry-ref/mindustry，v146 layout 实为 core/src/mindustry/{core,net}）

| 文件 | 行号 | 本轮亲验内容 |
|---|---|---|
| `core/src/mindustry/net/Packets.java` | L144-196 | `ConnectPacket`：字段 version/versionType/mods/name/locale/uuid/usid/mobile/color；`write` L152-172 = `buffer.i(Version.build)` + versionType/name/locale/usid 4×writeString + uuid 16 字节(8 uuid+8 CRC32 long) + mobile + color(int) + mods；`read` L175-190 对称 |
| `core/src/mindustry/core/NetClient.java` | L100-122 | Connect 事件构造 ConnectPacket：name/locale/mods/mobile/`versionType=Version.type`/color(usid,uuid)，`net.send(c,true)` |
| `core/src/mindustry/core/NetServer.java` | L239-241 | versionType 校验：null 或 (≠Version.type 且 build≠-1 且不允许 custom) → kick typeMismatch/customClient |
| 同上 | L282-289 | **版本校验**：`packet.version != Version.build && build≠-1 && version≠-1` → kick `version > build ? serverOutdated : clientOutdated`；`version==-1` → `con.modclient=true` |
| `core/src/mindustry/core/Version.java` | L10-54 | type("official")/build(int，custom=-1)/buildDate；"160.8"→build 160 |
| `core/src/mindustry/net/Net.java` | L116 | 反序列化失败 → `Core.bundle.get("error.mismatch")` |
| `core/assets/bundles/bundle.properties` | L902 | `error.mismatch = Packet error:\npossible client/server version mismatch.\nMake sure you and the host have the latest version of Mindustry!` —— JS 端 `public/assets/bundles/bundle.properties` **L891 逐字节同文案**（含 \n），kick 文案 serverOutdated/clientOutdated 于 L252-253、`server.versions` L265 亦对齐 |

## 2. JS 现状与实现（前次 N4 落盘，本轮验证完好；无新改动）

| 文件 | 要点 |
|---|---|
| `src/game/mindustry/net/protocol-map.ts` | LogicExt.mockProtocol 状态 + v146Mode/contentsCompatibleMode + resetMockProtocol；ProtocolMap 1:1（parse/serialize/version()/getId/mapId，`mock >= build` 直通）；内嵌 packets.jsonl 原文 176 条 |
| `src/game/mindustry/net/net-client.ts` | `buildConnectPacket`（L564-615）：version 写 `mockProtocol()`、versionType 写 `<1000?'official':type`（MindustryX 0047 Packets.java hunk）、帧 id `protocolGetId('ConnectPacket')`；`handleFrame`（~L1002-1011）读入 id 过 `protocolMapId`，映射失败 → failJoin mismatch → **`error.mismatch` bundle 文案**（L463-465 与 Net.java L116 对齐）；connectConfirm id 走 protocolGetId |
| `src/game/mindustry/ui/dialogs.ts` | `safeConnect`（L3976-4003）：入口 resetMockProtocol（0047 首行）；version=-1 且 hook 在 → probeServerVersion，**失败(null) → proceed(-1) = 纯 vanilla 直连降级**；不匹配 → hook 有则 forceJoin 对话框，无则 vanilla `UI.showInfo`（KickReason 文案 + server.versions，与 JoinDialog.java L675-682 对齐）；`JoinVersionCompatHook` + `setJoinVersionCompatHook`（L4016-4035，仅 mdtx 安装） |
| `src/game/mods/mdtx/protocol-compat.ts` | probeServerVersion（bridge WS `serverping` 探测，任何失败→null=降级触发器）；showForceJoinDialog（title=KickReason、`server.versions`+`forceJoin.tips`、强制加入→setMockProtocol(version)+connect、取消）；init/disableProtocolCompat |
| `src/game/mods/mdtx/mdtx-bundle.ts` | `forceJoin.tips` / `mdtx.join.forceJoin`（zh/en，上游 bundle-mdtx L16/L389） |
| `src/game/mods/mdtx/index.ts` | activate() 里 initProtocolCompat()（仅 `?mdtx=true` 加载——普通模式零影响） |
| `mini-services/proxy/src/serverping.ts` + `control.ts` | `serverping` 控制消息：UDP `fe 01` DiscoverHost + 2000ms 超时（pingHostImpl 语义）+ readServerData 解析；同 connect 校验链（auth/速率/allowlist/DNS）；纯增量 |

## 3. 验收证据（N4r 本轮全部现场复现）

| 检查 | 结果 |
|---|---|
| `bun agent-ctx/tmp-w22n4/protocol-map-smoke.ts` | **19/19 PASS**（jsonl 与上游逐条一致；v160/v159/v146 getId/mapId 全部命中反射 dump：ConnectConfirm 34/33/22、Kick 65-66/60-61/44-45） |
| 活代理探测链路（fake-v146-server + :3001 常驻代理） | **3/3 PASS**：`serverinfo` version=146/vertype=official；死端口→`serverping failed: ECONNREFUSED`（=降级触发条件）；非法 target→parse error |
| `cd /home/z/my-project && bun run lint` | **exit 0**（一次通过，无需 SIGKILL 重试；全量 eslint 无新告警） |
| `cd /home/z/my-project && bun run typecheck`（tsconfig.check.json） | **exit 0** |
| `cd mini-services/proxy && bun run typecheck` | **exit 0** |

## 4. 未完成 / 待办（如实记录，与前次一致）

1. **跨版本世界流解析未移植**（0063 NetworkIO.loadWorld 版本分支：`<152 ShortChunkSave / 153-159 readDataPatchesOld / >=160 readEntities / v146 无 mapLocales+markers` + temporaryMapper 内容映射）：forceJoin 一个 v<160 服务器时握手/包 id 均已正确重映射，但 WorldStream 仍按 v160 解析（预期 error.mismatch——已知边界），是下一 issue 的硬依赖。
2. contentsCompatibleMode 的游戏内包抑制（blockSnapshot 丢弃、EOF 容忍）随未移植的 in-world sync 层一并做；`protocol-map.ts` 已导出 `contentsCompatibleMode()` 备用。
3. 服务器比我们新（v161+）：上游同样放行伪装（ProtocolMap 直通），但对端新 packet id 会让 mapId 抛 mismatch——与上游 `check` 行为一致。

## 5. 主控联机验证命令清单

```bash
# (0) 前置：dev server :3000 与 proxy :3001 在跑（bun --hot 已自动加载 serverping；
#     确认代理是新代码：curl -s http://127.0.0.1:3001/healthz → ok）

# (1) 协议映射单元检查（应 19/19 PASS）
cd /home/z/my-project && bun agent-ctx/tmp-w22n4/protocol-map-smoke.ts

# (2) 探测链路（对活代理，先起假 v146 服务器；应 3/3 PASS）
bun /home/z/my-project/agent-ctx/tmp-w22n4/fake-v146-server.ts &
sleep 1 && bun /home/z/my-project/agent-ctx/tmp-w22n4/probe-smoke.ts
pkill -f fake-v146-server

# (3) 浏览器实测（主控/人工）：
#   a. 普通模式回归：http://<host>:3000/（无 ?mdtx）→ Join 直连 —— 与 W21 行为一致
#      （无探测延迟/无新对话框；ConnectPacket：version=160、type=official、id=3）。
#   b. mdtx 探测+降级：http://<host>:3000/?mdtx=true → Join → 点卡：代理日志出现
#      serverping 行；探测失败（死地址）→ 仍直接 connect（vanilla 路径），UI 无新弹窗。
#   c. forceJoin：需 version≠160 的可达服务器（假 v146 全栈或公网旧服）：应弹
#      "Outdated server!" + 双版本行 + MDTX tips + [强制加入/取消]；点强制加入 →
#      ConnectPacket 携带服务器版本（代理日志/抓包验证 version 字段），kick(44/45@v146)
#      被 mapId 正确映射并弹原因对话框。注意 §4.1：v<160 的 WorldStream 解析仍 v160 分支
#      （预期 error.mismatch——已知边界）。
#   d. Lint/类型门（增量验证）：cd /home/z/my-project && bun run lint && bun run typecheck
```

详细的原版逐行对照（含 0047/0063 补丁 hunk 级引证、ArcNetProvider/NetworkIO ping 语义、loader/Main.java "official" 强制）见前次 `W22-N4-PROGRESS.md`，本文件不重复展开；两文件互补，断点重派以本文件（N4r）为准的验收状态为准。
