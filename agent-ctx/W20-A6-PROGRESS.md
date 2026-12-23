# W20-A6 PROGRESS — Erekir 载荷经济移植 + 三孤儿接线

- ID: W20-A6 | 任务: W19-C2 P1#1（UnitAssembler/Constructor/PayloadLoader/PayloadUnloader/UnitCargoLoader/UnitCargoUnloadPoint）+ P1#2（assembler-ai/prebuild-ai/bullets-extra 接线）
- 所有权: world/blocks/payloads.ts、world/blocks/units.ts、ai/index.ts、ai/types/assembler-ai.ts、ai/types/prebuild-ai.ts、entities/bullets-extra.ts
- 开始时间: 2025-XX-XX（沙箱时钟）
- Java 参考: /home/z/mindustry-ref/mindustry/core/src/mindustry/（v159.7）

## 步骤日志
- [t0] 读 W20-SHARED-BRIEF.md + W19-C2.md §6 P1 清单 + W19-C2-PROGRESS.md ✓
- [t1] 现状验证（grep 完成）：
  - payloads.ts（2143 行）已有：Payload 接口/UnitPayload/BuildPayload/PayloadBlockBuild/PayloadConveyorBuild/PayloadRouterBuild/PayloadSourceBuild/PayloadVoidBuild/PayloadDeconstructorBuild + 配置 handlers。缺：Constructor/BlockProducer/PayloadLoader/PayloadUnloader/PayloadSeq/ConsumePowerDynamic
  - units.ts（755 行）已有：UnitBuild/UnitFactoryBuild/ReconstructorBuild/ConsumeItemPlans。缺：UnitAssembler/UnitAssemblerModule/UnitCargoLoader/UnitCargoUnloadPoint
  - 孤儿验证：**assembler-ai.ts / prebuild-ai.ts 已在 W19-R2 接线**（ai/index.ts L63 import + L91 unitAiFactories['assembly-drone'] + L258 re-export；builder-ai.ts L283-288 fallbackController 用 PrebuildAI）→ 本轮只需验证+补强。**bullets-extra.ts 仍是孤儿**（全库无 import）。
  - blocks-def.ts 数据齐：UnitAssemblerBlock(plans/areaSize)/UnitAssemblerModuleBlock/UnitCargoLoaderBlock(unitType='manifold')/UnitCargoUnloadPointBlock/BlockProducerBlock/ConstructorBlockDef(filter)/PayloadLoaderBlock/PayloadUnloaderBlock；blocks.ts stats 齐（3 装配器 plans 与 Java Blocks.java L6522-6567 一致）
  - apply.ts gap 行：tank/ship/mech-assembler、basic-assembler-module、payload-loader/unloader、constructor/large、unit-cargo-loader/unload-point 均记 gap（B1 域 gap 清理，本轮不改 apply.ts）
  - production.ts 已有 unitAssemblerCanPlaceOn/unitAssemblerModuleCanPlaceOn/unitCargoLoaderCanPlaceOn 放置门 + moduleFits/getRect 私有数学
  - ai/index.ts 已有 'assembly-drone'→AssemblerAI（L91）与 manifold→CargoAI（L87）；cargo-ai.ts duck-type `unit.tetherBuilding?.()`——tether 尚无人提供（本轮由 loader/assembler spawn 时动态挂实例属性）
  - 研究点：research.ts unitPlanRequirements 三分支完整（含装配器，L409-435）；payloads.ts unitRequirements 缺装配器分支（L328 注释 "assemblers not ported"）——本轮补齐我方副本，收敛方案写报告移交 A7
- [t2] Java 逐类精读完成：UnitAssembler.java(787L)/UnitAssemblerModule.java(145L)/Constructor.java(101L)/BlockProducer.java(184L)/PayloadLoader.java(263L)/PayloadUnloader.java(124L)/UnitCargoLoader.java(187L)/UnitCargoUnloadPoint.java(105L)/AssemblerAI.java(25L)/PayloadSeq.java/PayloadStack.java/ConsumePayloadDynamic.java/ConsumePowerDynamic.java + Blocks.java L6522-6567/L2269-2295/L4771-4776（titan oxide EmptyBulletType 嵌套）
- [t3] 接线方案定稿：apply.ts（B1）/blocks.ts（只读）不可碰 → 在 units.ts 模块尾 Events.on(WorldLoadBeginEvent) 调 applyPayloadEconomy()（幂等；该事件在每次地图加载 beginMapLoad 最先触发，早于任何建筑创建；ai/index.ts 已有同款模块级 Events.on 先例）。blockconfig.ts（ui/，无人认领）加 ConstructorBuild/UnitCargoUnloadPointBuild 两个 buildConfiguration 分发条目（tap 配置 UI，端到端可玩必需；报告注明）
- [t4] 开始实现 payloads.ts 增量……
- [t5·续作] **接手时树上 25 个 WIP 类型错误已全部清零**（units.ts 21 + payloads.ts 3 + blockconfig.ts 1）：
  - units.ts：warmup/totalProgress 字段撞 Building 方法名 → v 后缀改名（warmupv/totalProgressv，UnitBuild progressv 先例）；checkSolid→checkSolidAt（Building 无参方法不可同名重载）；Color.set(color)→setc、.a()→aof；Unit.set(x,y)→x/y 字段赋值（entities/unit.ts 无 set 成员）；angleTo 从 behavior-bridge import；PayloadUnloaderBuild import 补上；ConsumePayloadDynamic seq cast 到 PayloadSeq（PayloadSeqLike 只有 total/get）；UnitTransportSourceBuild 改为 override totalProgress()/progress()（Java L164-170 @Override）
  - payloads.ts：read.ub()→read.b()&0xff（arc Reads.ub=readUnsignedByte，JS Reads 只有 b）；payload.block() cast BuildPayload；hasBattery 局部 cons 变量（TS2531）
  - blockconfig.ts：ConstructorBuild 改从 payloads import（与 constructorCanProduce 同源）
  - **tsc 全量 58 错中我的 25 个已清零；余 33 个全部是 A7 的 WIP（launch.ts 31 + blocks.ts 2）——移交 A7，未触碰**
  - dev server 500 的当前根因 = launch.ts L43 `import {Vars, tilesize} from core/vars`（vars.ts 无 tilesize 导出）——A7 独占域，未修，报告移交
- [t6·续作] 逐类行为审查 + 链路静态验证完成：
  - unitRequirements 装配器分支**已在前人 WIP 中写完**（payloads.ts L337-357，UnitType.java L1368-1387：PayloadStack 展开 block→requirements×amount、unit→totalRequirements×amount）——无需再补；research.ts 双实现收敛移交 A7
  - blockconfig.ts 两个分发条目**已在前人 WIP 中写完**（ConstructorBuild L374-387 = Constructor.java L67-69；UnitCargoUnloadPointBuild L388-392 = L82-84 item grid）
  - Java 行号抽核：UnitAssembler createSound='unitCreateBig' ✓（L54）、tier 重置 `lastTier==-2?-1:currentTier` ✓（L437-448）、spawned() 全序列 ✓（L543-571）、titan oxide fragBullet=嵌套 EmptyBulletType ✓（Blocks.java L4771-4776）；canCreateUnit=Units.java L115-117 ✓；PayloadUnloader power unload ✓（L95-109）
  - 内容名匹配：'assembly-drone'（content/units.ts L6505 ↔ ai/index.ts L91）、'manifold'（L6477 ↔ L87）✓；10 个载荷经济块名全部存在（blocks.ts L2746-5058）；tank-assembler plans ✓（vanquish=4×stell+10×tungsten-wall-large，t5 链闭合）
- [t7·续作] **lint 0 错误**（域内 7 文件）；**收尾 tsc：我的文件 0 错误，全量 58→3**（余 3 全是 A7 launch.ts 的 dialogs-campaign 引用，A7 修复中）；**dev server 已恢复 HTTP 200**
- [t8·续作] bullets-extra.ts 接线评估：EmptyBulletType 的 vanilla 唯一用例=titan oxide fragBullet 嵌套（Blocks.java L4765-4786），真实接线=content/blocks.ts 数据（type:'EmptyBulletType' + fragBullet/intervalBullet/bulletInterval 字段）+ turrets.ts bulletFromAmmoData switch 加 'EmptyBulletType' 分支——两文件均在 B1 域，A6 域内无自然挂点（resolver 桥无消费者，强行 import=假接线）→ **移交 B1**（含 patch 建议）
- [t9·终] 浏览器锁两轮争夺失败（A8 持 985s→释放即被 A1 抢占，A1 窗口未过），Live 验证改为静态链路验证（报告第四节）；最终报告已写 agent-ctx/W20-A6.md；tsc 域内 0 错 / lint 域内 0 错 / dev HTTP 200。**任务完结**
