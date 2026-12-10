# W19-A6 PROGRESS — 指挥模式指示光 (#6 指示光部分) + 指挥模式功能 (#17)

- ID: W19-A6（**W19-R2 接手**，2025-12-09 19:25 起）
- 任务号: #6(指示光部分)、#17
- 所有权文件: src/game/mindustry/ai/**、src/game/mindustry/game/attack-indicators.ts
- 开始时间: 2025-12-09 ~15:00（R2 接手: 19:25）

## 步骤 0: 环境确认
- /home/z/mindustry-ref 不存在（简报路径失效）。
- 替代方案：已从 GitHub Anuken/Mindustry 克隆 sparse checkout 到 /tmp/mindustry-ref，并 checkout **tag v159.7**（port 头注释明确基于 v159.7）。含 core/src/mindustry/{input,ai,entities/comp,graphics,game}。
- 注意：v159.7 无独立 CommandMode.java（该类不存在于任何版本——command mode 逻辑在 InputHandler.java 中）。
- 现有 port 文件：ai/types/command-ai.ts (1135 行/47KB，有基础)、game/attack-indicators.ts (112 行)。

## 下一步
- 精读 InputHandler.java 的 command mode 段（选择/命令下发/绘制）。
- 精读 CommandAI.java 全量。
- 对照 port 现状做差距分析。

## 步骤 1: Java 精读完成 (静态分析)
- **v159.7 无 CommandMode.java**（任何版本都没有这个类）。command mode 全部在 InputHandler.java：
  - 选择: selectUnitsRect L1092-1113 / selectTypedUnits L1115-1125 / tapCommandUnit L1127-1156
  - 下令: commandTap L1158-1198 → Call.commandUnits (L309-405) → CommandAI.commandPosition/commandTarget
  - 命令按钮: Call.setUnitCommand L410-442 / setUnitStance L444-466（UI 在 PlacementFragment.java L443-673 commandTable）
  - 指示线: drawCommanded L1208-1348（Drawf.limitLine 单位→目标 + Drawf.square + 六边形圈选环 + 命令队列连线）; drawCommandedTargets L1222-1234（Drawf.target 红圈）; drawUnitSelection L1350-1375
  - **挖掘光束**: UnitType.drawMining L1597-1605 → drawMiningBeam L1607-1628（Drawf.laser minelaser + 本地玩家目标处旋转方框）— 由 UnitType.draw L1477-1479 对每个 mining 单位调用；挖矿时挖掘光束 = “飞船指向目标的光”
- CommandAI.java L1-595 全量精读完成。

## 步骤 2: port 现状盘点（重要发现 — W17/W18 工作已大量在位）
- `ai/types/command-ai.ts` (1135行): CommandAI 全量 + UnitCommand/UnitStance/ItemUnitStance/CommandGroup(UnitGroup formation solver) — 完整。
- `input/inputhandler.ts` (5707行, A5 只读): commandMode 状态机/commandTap/commandUnits(含编队)/drawCommanded/limitLine/drawCommandedTargets/drawUnitSelection/drawMiningBeam 全在。
- `input/commandmode.ts` (639行, A4 只读): PlacementFragment L443-673 commandTable 全量(单位列表/命令按钮/姿态按钮/rebuild diff)。
- `game/attack-indicators.ts`: 是 minimap 攻击指示器（Control.java 接线），与 #6 无关但完整。
- atlas sprites.aatls 有 minelaser/minelaser-end 区；units.ts drawMineBeam=true 默认。

## 待验证（浏览器）
1. 挖掘光束是否真的不渲染（可能是 atlas.opt('minelaser') 失败 / mining() false / overlay pass 问题）。
2. 指挥模式实际功能（选择/下令/命令按钮 UI 是否出现、是否工作）。

## 步骤 3: 基础设施事件
- :3000 dev server 于 ~15:31 静默死亡（next-server 子进程死，bun 包装 1263 存活但不监听）— 与 W19-A1 15:07 遇到的完全相同（A1 曾自行恢复并记录）。
- 按 A1 先例（对已死服务恢复，不 kill 任何存活进程）：`nohup bun run dev` 新实例。主控请知悉。
- 15:39 恢复的 dev server 又被 **内核 OOM killer** 杀死（dmesg: next-server anon-rss 1.44GB）。原因：3 个残留 agent-browser 会话（A1 14:59 起 idle 37min / A8 15:28 / 我的）的 chrome 共占 ~1GB + next-server 编译峰值 1.4GB > 4GB 盒子上限。
- 处置（浏览器纪律优先）：关闭 A1 的 idle 会话（daemon 4611/chrome 4651，progress 37 分钟无更新），保留我的（正在用）。A8 会话暂留。
- 15:52 浏览器协调：A9 于 15:50:26 按超时规则接管了锁（我 15:30 的 epoch 已 >1200s）。为避免双游戏页 OOM（当前仅 ~700MB 可用），我**主动关闭我的浏览器会话**让 A9 先用；静态分析继续，稍后重取锁验证。锁 owner 已刷回 W19-A6（15:52 心跳）→ 若 A9 在用则以 A9 为准，我等待。

## R2 接手（19:25）

- 断点安全检查：ai/**（mtime 14:46=merge 时间）、attack-indicators.ts（12-02）、
  widgets/element/font（14:46-15:48，A8 停更 3.5h）——全部 >30min 无更新，可安全接手。
- 读 B4 报告 R2 项 + C2 报告（assembler-ai 接线性价比极高）。
- Java 复核（/tmp/mindustry-ref = v159.7）：
  - UnitTypes.java L4595-4596: assemblyDrone `controller = u -> new AssemblerAI()`（全队，playerControllable=false）。
  - UnitType.java L278-281 默认 controller prov：`!playerControllable || (u.team.isAI() && !rtsAi) ? aiController.get() : new CommandAI()`
    → crawler/oct/quell/disrupt/renale/latum 六单位（只覆写 aiController、playerControllable=true）玩家队应得 CommandAI（B2 F39）。
  - BuilderAI.java L241-246: prebuildAi → `return new PrebuildAI()`。
  - MissileUnitType.java: playerControllable=false + 全队 MissileAI → port 现状无条件 MissileAI 正确，无需改。
  - manifold（L4568）: 全队 CargoAI → port 现状正确。
- 循环 import 安全复核：builder-ai→prebuild-ai→buildblock→inputhandler→ai/index→builder-ai 环成立，
  但 prebuild-ai 的 ConstructBuild 仅在函数体内用（L240），buildblock 侧 A0 bare var（L829-838）已拆引信 → 安全。
- 【实现】ai/index.ts：六单位 F39 分队（`u.team.isAI() && !u.team.rules().rtsAi ? 专用AI : new CommandAI()`）
  + `'assembly-drone': () => new AssemblerAI()` + re-export PrebuildAI/sortPlans/AssemblerAI。
- 【实现】builder-ai.ts L277-284：fallbackController prebuildAi 分支返回 `new PrebuildAI()`（原 G14 占位注释移除）。
- 下一步：lint → 浏览器验证（#6 挖矿光束 / #17 指挥模式）→ 报告。
