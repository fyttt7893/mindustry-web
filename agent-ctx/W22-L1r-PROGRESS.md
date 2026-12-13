# W22-L1r 进度 — Issue 8：W21 遗留 P0/P1 三项推进（L1 重试版）

- 代理：W22-L1r（前次 L1 空响应；本次按时间预算完成前 3 项 + 待办记录）
- 状态：**三项全部处置完毕** — ①removedBullet ②StackConveyor z 层：查证确认已由本波先前任务/auto-backup 落地（逐行复核 Java 1:1，无新 patch 需要）；③in-world 多人同步：本轮新落地最小可落地切片（stateSnapshot 接收 + ping 往返），其余记为待办。
- 验收：`bunx tsc -p tsconfig.check.json` 0 错误 ✓；`bun run lint` exit 0 ✓；dev :3000 HTTP 200 ✓；新增冒烟 12/12（wire 解析）+ 11/11（e2e stateSnapshot）✓；回归 `tmp-w22r3-smoke.ts` 18/18 ✓。

## 三项矩阵

| # | 项目 | 完成度 | Java 证据 | JS 现状（本轮处置） | 待办 |
|---|------|--------|-----------|---------------------|------|
| 1 | removedBullet patch | **已完成（先前已落地，本轮验证）** | `BulletType.java L664-672 removed()`（L665-667 trail-fade / L669-671 frag-on-despawn `b.frags==0 && fragOnDespawn && fragBullet!=null` → createFrags）；`BulletComp.java L83-92 remove()`（`!hit→despawned; removed` 顺序，isClearing 门）；`BulletType.java L191 fragOnDespawn=true` 默认 | `entities/bullets.ts L1023-1033`：W21-A6 §6 移交 patch 已在位（frag-on-despawn 1:1；trail-fade 显式 no-op TODO——port Bullet 无 Trail 实例字段）；调用点 `bullets.ts L2458-2472 Bullet.remove()` 与 BulletComp L83-92 语义一致（`!hit→despawnedBullet`，isClearing 门）；`b.frags` 字段 L2398、`createFrags` L895-904（fragOnAbsorb/pierceFragCap 门 1:1）。turrets 侧 LaserTurretBuild L2293 filter = LaserTurret.java L70 removeAll 1:1 | trail-fade（需 Bullet.trail Trail 实例，effects 波）；ContinuousTurretBuild（lustre 近似）整体无 BulletEntry 连续光束记账（文件头已记录的偏差） |
| 2 | StackConveyor z 层 | **已完成（W22-R3 已落地，本轮逐项复核）** | `StackConveyor.java` ctor L56-57 `drawCached + buildingCacheLayer=under`（29.5）；draw L152 `Layer.block-0.1`（29.9 火山口基 z）/L157 `blockAdditive`（31 辉光）/L163 回 29.9/L181-183 `blockAdditive+0.01`（31.01，有辉光时 stack）/L186 `Interp.smooth.apply(1f-clamp(cooldown*2))`；drawCracks L206-208 `Layer.block-0.15`（29.85） | `world/blocks/transport2.ts L552-688`（W22-R3 落地）：draw() 空 + drawCached()→under 预通道 29.5；drawUnderDynamic() cracks 29.85（L617）/glow 31（L626）/crater `stackZ = glow?31.01:29.9`（L640）/旋转 lerp 已带 `1-`（L663，Java L186）；glow 门 L622 = Java L156（`glowRegion.found() && power!=null && status>0`）逐条件 1:1。**结论：无残留差异，无需 patch** | —（W22-R3r 亦已复核为 1:1；唯一记录偏差 packUv 打包，超大地图保险，不动） |
| 3 | in-world 多人同步 | **最小切片本轮落地（约 60% 的“可在服务端挂机看世界”路径）** | `NetClient.java L613-655 stateSnapshot`（wave↑→WaveEvent、wavetime/wave/enemies/gameOver、paused→State、serverTps、rand0/1 种子、coreData=每队 ItemModule 写入首个核心）；`NetServer.java L1319-1322 + L1130-1150`（每 snapshotInterval 广播 writeStateSnapshot）；`NetClient.java L402-405 ping`（TCP [i64 millis]）+ `L407-410 pingResponse`（netClient.ping=timeSinceMillis）；`NetClient.java L43-45/L761-786 sync()`（66ms/1s/0.5s 三 Timekeeper）；`Net.java L322-334 handleClientReceived`（high 即跑/normal 排队/low 预载丢弃）；`TypeIO.java L1280-1287 writeBytes`（[s16 len][bytes]） | **新落地**（`net/net-client.ts` + `net/packet-io.ts`）：①UDP 数据报分支接 StateSnapshotCallPacket（v160.8 id 141，经 protocol-map 计算并与现有常量交叉验证）→ `netStateSnapshot()` 1:1 解析并应用（先全量解析后应用 = Java 单 try 块语义；coreData 写入 `state.teams.get(Team.get(id)).cores[0].items`，bigint 种子 → `logicRand.setState`）；pre-load 丢弃 = Java priorityLow 语义。②ping 循环（1s，世界加载后启动、断线清理）+ PingResponseCallPacket（id 86）TCP 接收 → `netPing()`（Java getPing）。③PacketReader 补 `s()/l()/bytes()`、PacketWriter 补 `l()`。④WorldStream/消息族（W22-N3）原样不动 | ①clientSnapshot（66ms，NetServer.java L754-768 的 24 参）/clientPlanSnapshot（0.5s）发送——port 加入的客户端尚无 live unit/BuildPlan 可序列化（玩家单位控制层未移植）；②entitySnapshot/blockSnapshot/hiddenSnapshot 接收（live 单位/建筑更新，NetClient.java L559-611）+ 20s entitySnapshotTimeout（L666-672）——**未启用**（无实体层时会把活连接 20s 踢掉）；③universe.updateNetSeconds（L635）；④netPing 显示位（Java 由玩家列表/Join UI 读，port 暂无消费者）；⑤SetPosition/SetRules/Label 族仍走 unhandled 丢弃（Java 排队到 setClientLoaded） |

## JS 端修改清单

| 文件 | 要点 |
|------|------|
| `src/game/mindustry/net/packet-io.ts` | 新常量 `PACKET_PING=84`/`PACKET_PING_RESPONSE=86`/`PACKET_STATE_SNAPSHOT=141`（v160.8 注册序，protocol-map getId 交叉验证）；PacketReader +`s()`/`l(): bigint`/`bytes(n)`；PacketWriter +`l(number\|bigint)` |
| `src/game/mindustry/net/net-client.ts` | 头注更新（in-world 现状）；imports（Time/Reads/wrapBytes/Team/Events/ItemModule/logicRand/PacketReader）；ActiveJoin +`pingTimer`；`netPing()`/`netPingValue`；handleFrame +PingResponse 分支（TCP，kick 后、dispatcher 前）；UDP 分支重构（stateSnapshot 先于 dispatcher、pre-load 丢弃）；`netStateSnapshot()`（导出，Java public 方法对齐）；`startPingLoop()`（onWorldStreamComplete 启动、closeActiveJoin 清理） |

## 验证记录

| 项 | 结果 |
|---|---|
| bunx tsc -p tsconfig.check.json | 0 错误 |
| bun run lint | exit 0 |
| `agent-ctx/tmp-w22l1r/state-snap-parse.ts` | 12/12（NetServer.java L1148 写序 ↔ NetClient.java L613-655 读序全字段 round-trip，i64 bigint 精确） |
| `agent-ctx/tmp-w22l1r/state-snap-e2e.ts` | 11/11（boot 顺序导入后驱动真实 payload：wave 3→9 + WaveEvent 恰一次、enemies/wavetime/gameOver/serverTps、队伍核心 items copper=5/lead=7/total=12） |
| 回归 `agent-ctx/tmp-w22r3-smoke.ts` | 18/18（本波渲染修复无回归） |
| curl :3000 | HTTP 200 |
| 冒烟保留 | `agent-ctx/tmp-w22l1r/{state-snap-parse,state-snap-e2e}.ts` 供后续波次回归 |

## 已知问题 / 备注

1. **headless bun 导入顺序怪癖（预先存在，非本轮引入）**：`entities/bullets.ts` ↔ `bullets-extra.ts` ↔ `turrets.ts`/`content/blocks.ts` 深循环链 — 单独 import `network-io`/`saveio`/`net-client` 即触发 `bullets-extra.ts:63` TDZ（`Cannot access 'BulletType' before initialization`）；浏览器 webpack 打包顺序不受影响（dev 200 + 前波在浏览器真实联机通过）。冒烟脚本必须按 tmp-w22r3-smoke 的 boot 序（launcher+ui+content 前置）导入。**建议后续波次清理该循环**（bullets-extra 对 bullets.ts 的值依赖改为惰性/注册式）。
2. `PACKET_*` 静态常量为 v160.8（Version.build=160）id；forceJoin 旧版本 mock 时 id 会漂移 —— 既有 W22-N3 设计（记录偏差，静态常量不随 mockProtocol 重算）。
3. removedBullet 落地归属：本波先前 auto-backup（commit 92f12c9，bullets.ts 11+/3-），无对应 PROGRESS 文件记录 —— 本轮补验证矩阵。

## 铁律遵守

- 未做任何 git 写操作（auto-backup 自动上云）；未重启 dev server；未启动 Java/Xvfb（无渲染任务，纯静态对照+headless 冒烟）；全部 Java 论断带文件+行号；修改限定 net 两文件，未触碰 B1 draw 段/transport2/turrets。
