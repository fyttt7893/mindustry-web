# W27-B3 FINAL — @Remote 网络包动态注册与透传

Task ID: W27-B3 · P1 · 2026-12-23 15:45 · 轮次消耗 ~38/100 · **状态：完成**

## 交付物（全部落盘）

| 交付物 | 路径 | 说明 |
|---|---|---|
| 核心 registry | `src/game/mindustry/net/remote-registry.ts`（新，724 行） | RemotePacketRegistry：声明式 @Remote 注册（18 种 wire 参数类型、Java 行号级对照）、动态 id 段 173..255（pin/自动/护栏）、invoke/sendRaw 双模式、route 收包（方向门+优先级队列+clientLoaded flush）、context 注入（headless 可测） |
| 接线 | `src/game/mindustry/net/net-client.ts` | handleFrame 尾部路由钩 / clientLoaded·disconnect 通知 / 模块尾 transport context（sendTcp+buildGamePacketFrame） |
| 调试面 | `src/game/boot/launcher.ts` | `__game.net.remote.{register,unregister,invoke,sendRaw,route,stats}`（B5 evaluate 驱动） |
| 设计文档 | `agent-ctx/pipeline/W27-B3-REMOTE.md` | Java 行号级对照 + ID 策略 + API + 偏差清单 + mdnet-bridge 对接说明 |
| PoC | `/tmp/w27-ops/scripts/w27b3-remote-poc.ts` | **37/37**：字节级 roundtrip（含 W26 有符号 byte、TCP 框架、路由命中打印、player 隐参跳过、方向门、优先级队列、护栏×5） |
| PoC | `/tmp/w27-ops/scripts/w27b3-raw-mode-poc.ts` | **8/8**：RAW 透传（B4 解释器接口） |
| 实弹证据 | `/tmp/w27-ops/scripts/w27b3-unknown-id-live.ts` + `w27b3-control-id-live.ts` | 经 mdnet-bridge 打官方 v160.8 服务器：未知 id 173 → **~10ms 关连接**（Java IndexOutOfBounds 行为实证）；对照已知 id 34 同条件存活 5s+（差分排除"任意包即关"） |

## 验收结论
- PoC 验收全绿：注册 modCustomFx(x,y,fxName) → 序列化→反序列化字节一致（16B 逐字节 vs 手构期望）→ 透传路由命中打印 handler 参数。
- tsc 0 错 + eslint src/ 0 错（全项目终验）。
- 原则遵守：未 commit/push（auto-backup 循环自动快照非本人操作）；未动 dev :3000；无浏览器/Chrome；临时文件仅 /tmp 与 agent-ctx。

## 运维发现（上报主控）
1. **dev :3000 宕机**（本轮检测到，按铁律未重启未 build）。
2. mdnet-bridge :3030 曾掉线 → 已 `setsid nohup` 重启，healthz=ok，Java 官方服务器 :6567 健在。
3. B2/B4 在途文件（java-shim/class-reader.ts、jvm-interpreter.ts）曾短暂出现 tsc 错误并随后自行修复——并行代理冲突未发生（我未触碰 java-shim/ 目录）。

## 下一步建议（对 B4/B5）
- B4：真实 mod `*CallPacket` 字节码经 `onRawReceive`/`sendRemoteRaw` 透传（RAW PoC 即接口契约）；`setHandlers` 支持运行期绑定。
- B5：`__game.net.remote.*` 浏览器侧验收 + 可选严模式（未知 id 抛错对齐 Java）。
- 后续工作：arc UDP 游戏包帧格式（unreliable 分流到 0x02 tag）。
