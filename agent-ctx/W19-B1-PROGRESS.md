# W19-B1 进度日志
- ID: W19-B1
- 任务: #25a 传送带/管道只读审查（distribution.ts + transport2.ts vs Java distribution/ + storage/）
- 所有权: 只读。绝不修改任何代码文件。
- 开始时间: W19 波次

## 环境
- 简报写的 `/home/z/mindustry-ref` **不存在**；实际 Java 参考在 **`/tmp/mindustry-ref`**（v159，含 world/blocks/distribution/ 20 个 Java 文件 + storage/ 3 + sandbox/ 6）。
- port 侧：distribution.ts 3336 行、transport2.ts 1213 行、storage.ts 539 行。

## 步骤
1. [完成] 盘点：Java distribution/ = ArmoredConveyor, BufferedItemBridge, ChainedBuilding, Conveyor, DirectionBridge, DirectionLiquidBridge, DirectionalUnloader, Duct, DuctBridge, DuctJunction, DuctRouter, ItemBridge, Junction, MassDriver, OverflowDuct, OverflowGate, Router, Sorter, StackConveyor, StackRouter（20 个，无 Splitter/InvertedSorter/ConveyorPlacement 独立文件）。
2. [完成] 通读 port 侧 distribution.ts（3336 行）: ConveyorBuild/RouterBuild/JunctionBuild/SorterBuild/OverflowGateBuild/DuctBuild/DirectionBridgeBuild/DirectionLiquidBridgeBuild/OverflowDuctBuild/ItemBridgeBuild/BufferedItemBridgeBuild/LiquidBridgeBuild/DuctRouterBuild/DuctJunctionBuild/DirectionalUnloaderBuild(空壳)/LiquidBlock+Conduit+LiquidRouter+LiquidJunction/ItemSource+LiquidSource+ItemVoid + Autotiler 全套(blends/buildBlending/getTiling/sliced/topHalf/botHalf) + drawPlanRegion 全家。
3. [完成] 通读 transport2.ts（1213 行）: StackConveyorBuild(完整状态机)/StackRouterBuild/MassDriverBoltType+MassDriverBuild(全流程含 fire/handlePayload/config/write/read)。
4. [完成] 逐 Java 类对照（20 distribution + 3 storage + 4 sandbox + 6 liquid + Autotiler + Blocks.java 数值区 + Edges.java）。核心结论已形成：
   - P1×4：DuctRouter/OverflowDuct 缺 rotatedOutput=false；LiquidRouterBuild 缺 acceptLiquid override（路由器拒收液体）；DirectionalUnloaderBuild 纯 stub；ItemBridge 家族缺 onConfigureBuildTapped/drawSelect/drawInput/drawConfigure。
   - P2×10：sorter/gate instantTransfer 语义偏差；bridge-conveyor poll(40)/buffer(50) 硬编码（应 74/14）；StackConveyor 旋转 lerp 反转；ConveyorBuild.overwrote/unitOn 缺；ItemBridge.checkDump 半缺；drawSelect 家族缺失；StackConveyor.drawPlanRegion 缺；Unloader draw 偏差；DirectionBridge drawSelect/planRegion/planConfigTop 缺；liquid-void enabled 偏差并入 P3。
   - W18 镜像 merge 回质量：itemsPerSecond ?? 100 ✓（L3134）、ItemSource draw/drawSelect ✓、duct blend（isDuct 门控+fallback）✓、ConduitBuild.acceptLiquid ✓、ItemBridgeBuild.acceptLiquid ✓、DuctBridgeBuild acceptItem null 防护 ✓、findLink lastBuild 启发式 ✓；W18-A2 记录的 ItemBridge 交互四件套（drawSelect/drawInput/drawConfigure/onConfigureBuildTapped）确认仍未移植。
   - 环境注意：/home/z/mindustry-ref 不存在，实际参考在 /tmp/mindustry-ref（无 arc/ 子树）。
5. [完成] lint：未修改任何文件，无需 lint。
6. [完成] 产出最终报告 agent-ctx/W19-B1.md。
