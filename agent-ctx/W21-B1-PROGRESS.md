# W21-B1 PROGRESS — 全方块域渲染层级审计（Issue 1 泛化）

- 启动: 2026-12-12 11:10 UTC
- 任务: 审计除 distribution（A1/A3 已修）外所有 draw 方块域的 z 层正确性；修复偏差大的。
- 独占文件: defense.ts / powerblocks.ts / production.ts / storage.ts / payloads.ts / logicblocks.ts / launch.ts / drawf.ts；turrets.ts 仅 draw 段（A6 动 ammo 段，A6 已完成）；units.ts 仅 draw 段（A4 已完成）。
- 只读: distribution.ts / blockrenderer.ts / transport2.ts / heat.ts / power2.ts / buildblock.ts / drawers.ts / apply.ts（不在清单）。
- 验证目标: lint 0 / tsc 0 / :3000 200（禁浏览器）。

## mtime 基线（11:10 UTC）
- defense/powerblocks/production/storage/payloads/logicblocks/launch/units/drawf/unitrenderer: 1797071600（恢复基线，无人动过）
- turrets.ts: 1797072585（A6 完成态）；blockrenderer.ts: 1797073351（A1）；distribution.ts: 1797072979（A1/A3）

## 步骤日志
- [t0] 读 SHARED-BRIEF + W21-A1.md ✓（复用其 Draw.sort 根因结论与 queueZDraw/queueBuildingUnderPass 公共基建）
- [t1] mtime 基线记录 ✓（见上）
- [t2] Java 侧逐域查证 ✓（defense/power/production/storage/units/payloads/logic/campaign/turrets/drawers/Drawf/UnitType 全 grep + 关键类逐行读；v160.8 抽查 RepairTower/Power/LaunchPad 无差异）
- [t3] JS 侧逐文件审计 ✓ — 审计矩阵（详见最终报告）核心结论：
  - **queue 基建边界**：queueZDraw(flushStaticZ) 边界 = block-0.09 / groundUnit(60) / darkness(80) / bullet+0.01 / ∞；drawZ(layer.ts) 边界 = flyingUnit(115) / fogOfWar(155) / ∞。⇒ **z<100 用 queueZDraw、100≤z<155 用 drawZ** 才能落在 Java 排序位。
  - **已知偏差（A1 报告 §6.4）确认**：drawZ(z<115) 条目要到 L835 flushZUpTo(115) 才画（在 bullets 之后）——drawers.ts 全部 blockAdditive(31) drawZ、units.ts/payloads.ts 旧 drawZ(35/40) 均受累。**本任务把清单内文件全部改挂 queueZDraw 修复；drawers.ts/drawparts.ts 非清单 → 移交**。
  - **高可见偏差（修复）**：payload 35 层全家桶 inline（PayloadConveyor 3x3 滑动载荷被后画邻块盖住=Issue 1 同类）；LandingPad 降落舱 110/129/116 inline（在所有单位之下）；Accelerator 充能环 99.9999 + 发射核心 100 + 施工 ghost 40 inline/错队列；UnitAssembler buildBeam(122) 段 inline（应在全部单位之上）；RepairTower 脉冲环 110 inline；RepairPoint 修复激光 116 inline + 桶身 50 inline；CargoLoader poly 99.99 inline；BuildTurret 桶身 50/50.1 inline；LaunchPayload 影子嵌套在 129 回调内（drawZ 追加条目排到同批末尾→影子画在舱体之上，Java 应在之下）。
  - **1:1 无需动**：PowerNode/BeamNode 激光(70 已 queue, W12-A3)、Battery/ConsumeGenerator/ThermalGenerator/NuclearReactor(全 30 层 inline=Java inline)、Drill/SolidPump/BurstDrill/WallCrafter（inline z 与 Java 逐值同、区域不出方块界）、logicblocks 全部(30)、storage(Unloader/Storage=30)、turrets.ts TurretBuild(49.5/50/50.1 已 queue, W13-A2)、TractorBeam(100 已 queue)、drawf.ts 全 helper z 语义 1:1。
  - **文档化不动**：DrawRegion/DrawFlame/DrawPower inline（内容均为块内区域）；PD 炮塔(segment) 桶身 port 50 vs Java 30（1x1 无跨界不可见）；CoreBuild 推进器分支由 renderer landedThrusterDraw 钩子实现（W14-A3 已文档）；WallBuild flashHit 相位墙闪白未实现（缺 Building.hit 字段 plumbing → 移交）；ShockMine/ShieldWall/AutoDoor/PayloadMassDriver 未移植（apply.ts 已 gap 记录）；BuildPayload zTransform 简化（注释在位）；Accelerator 发射环 drawRing(110) 在 cutscene(160) 块内（切镜专属，residual）。
- [t4] 修复实施 ✓（全部完成，17 组 → 实际 16 组修复点，见最终报告 §修复清单）：
  - payloads.ts：drawPayload 基类 queue(35)+scl 参数；Conveyor/Router item queue(35)；Deconstructor shadow/construct/top queue(35)+drawZ→queueZDraw；BlockProducer ghost 40/线 41/top 41.1 queue；Loader over 35.1 queue；UnitPayload 警告 61 queue；Source scl 进回调。
  - units.ts：UnitFactory construct 35 + top 35.1；Reconstructor construct 35 + top 35.1；Assembler top 35.1/drone 35.2/construct 40 → queueZDraw + **buildBeam(122) 整段 drawZ 包裹**；Module top 35.1；CargoLoader construct 35 + poly 99.99 → queue。
  - launch.ts：LaunchPayload 影子 116 出嵌套（兄弟节点）；LandingPad 降落舱 110.001/129/116 三段 drawZ + 软阴影（Java L247/L257 Drawf.shadow(x,y,rad,alpha) 形式）；Accelerator 发射核心 100 drawZ + 施工 ghost 40 queue + 充能环 99.9999 queue。
  - defense.ts：RepairTower 环 110 drawZ + 补 square(Pal.heal)+glow(additive 31) + 修色 8df8ff→98ffa9；RepairPoint 桶身 50 queue(+补 shadow)+修复激光 116 drawZ(+laserTop 116.1)+修色；BuildTurret 桶身 50 + glow 50.1 兄弟节点 queue。
- [t5] 验证：`bunx tsc --noEmit -p tsconfig.check.json` = 0 错误 ✓；`bunx eslint <本任务 10 文件>` = exit 0 ✓；全项目 `bun run lint` = 1 error，**位于 src/game/mods/mdtx/overlayui.ts L253（no-this-alias）——非本任务文件**（mtime 1797074952 ≈ 11:29-11:42 之间被并发代理修改引入，本任务从未触碰 mods/；等待 60s+ 复测仍在，已在移交段记录，同 A1 报告 §4 并发先例）；dev :3000 = HTTP 200 ✓（多次）。浏览器禁用（简报§4）→ 静态验证。
- [t6] 新文件 90 秒复核：W21-B1.md（17KB）+ W21-B1-PROGRESS.md 均存在且内容完整 ✓；本任务 4 个源文件 mtime（defense 1797075128 / units 1797075127 / payloads 1797074841 / launch 1797075015）未被并发覆盖 ✓。
- [t7] 终态验证（11:38 UTC）：tsc = 0 错误 ✓；本任务 10 文件 eslint = exit 0 ✓；全项目 lint = 仅 overlayui.ts 并发错误（非本任务，见 [t5]/移交）✓；dev :3000 = HTTP 200 ✓。

## 移交
1. **drawers.ts**：7 处 drawZ(31) → queueZDraw（精确 patch 见最终报告 §6.1——机械替换 + import）。
2. **renderer.ts**：可选 flushZUpTo(Layer.groundUnit) 补边界（报告 §6.2；优先级低）。
3. **mods/mdtx/overlayui.ts L253 no-this-alias**：并发代理引入的 lint error（本任务 11:10-11:38 窗口内 11:32 左右被改；本任务零接触 mods/），需其 owner 修复。
4. **WallBuild flashHit / Building.hit plumbing**：跨文件，建议单独小任务（报告 §6.4）。
5. 未移植块清单（PayloadMassDriver/ShockMine/ShieldWall/AutoDoor/LongPowerNode）+ transport2.ts StackConveyor（A1 移交项）——报告 §6.5/6.6。

## 状态: ✅ 完成（W21-B1）
- 最终报告：agent-ctx/W21-B1.md（审计矩阵 §2 / 修复清单 §3 / V1 抽查建议 §4 / 验证 §5 / 移交 §6）。
- 数字：审计覆盖 11 个域 76 个 Java 类；发现 z 偏差 22 处（高可见 20）；修复 20 个修复点（16 组）；1:1 判定 40+ 类；文档化不动 8 处；移交 6 项。
