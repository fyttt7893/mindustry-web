# W21-A1 PROGRESS — 管道渲染层级修复（Issue 1）

- 启动时间：2026-12-12 10:41:19 UTC (epoch 1797072079)
- 任务：conduit/管道贴图与建筑重叠（渲染层级错误）修复
- 状态：进行中 — Java 查证阶段

## Java 查证结论（v159.7 = /home/z/mindustry-ref，arc HEAD=2f367c8）

### Layer 常量（mindustry/graphics/Layer.java）
| 常量 | 值 | 行号 |
|---|---|---|
| floor | 0 | L15 |
| blockUnder | 29.5 | L24 |
| block | 30 | L27 |
| blockCracks | 30.1 | L30 |
| blockAfterCracks | 30.2 | L33 |
| blockOver | 35 | L42 |
| power | 70 | L57 |
| 其余完整表 | 见 Layer.java L6-113 | — |

### 排序机制（arc SpriteBatch + Draw）
- `Draw.z(z)` → `SpriteBatch.z()` 每次设置 z（Batch.java L28-30；SpriteBatch.java L169-173，z+16 转 raw int bits）。
- 每个精灵/Runnable 入队时记录当时 z：SpriteBatch.java draw() L183-219（requestZ[num]=intZ L211）、draw(Runnable) L235-249（L243）。
- `Draw.draw(z, run)` = z(z) + batch.draw(run)（arc Draw.java L313-316）。
- flush() → flushRequests() → sortRequests()：按 z 升序稳定排序（连续同 z 段 counting sort，段内保持提交顺序）（SpriteBatch.java L265-330, L500-601）。
- `Draw.sort(true)` 在 Renderer.draw() L326 启用；L426-427 flush + sort(false)。
- **结论：不是"先画 conduit 层再画 block 层"的固定顺序，而是一帧内所有 draw 请求按 z 升序统一排序；同 z 按提交顺序。**

### BlockRenderer.drawBlocks()（mindustry/graphics/BlockRenderer.java）
- L674-706：每个 BuildingCacheLayer（under=29.5, normal=30，见 BuildingCacheLayer.java L4-5）用 `Draw.draw(z, ...)` 回放 SpriteCache。
- L715-729：tileview 每格 `Draw.z(Layer.block)`（L721）→ `block.drawBase(tile)`（L727）→ `build.draw()`；draw() 内部可再改 z。
- processBlocks() L583-586：`drawDynamic=false` 的方块不进 tileview（Junction/DuctRouter 仅走缓存）。

### 各管道类 draw() 的 z 层（v159.7）
| 类 | z 行为 | 行号 |
|---|---|---|
| Conduit（液体） | 构造器 drawCached=true, buildingCacheLayer=under | Conduit.java L56-57 |
| ConduitBuild.draw(under) | blends 在 `Draw.z(Layer.blockUnder)`；主体 `Draw.z(Layer.block)`；under 时画 caps | L176, L184, L190-193 |
| ArmoredConduit | 仅覆盖 blends()，继承 Conduit 绘制 | ArmoredConduit.java L15-19 |
| LiquidBlock.draw | 无 Draw.z（默认 block 层） | LiquidBlock.java L77-87 |
| ItemBridge.draw | super.draw() 后 `Draw.z(Layer.power)` 画桥体 | ItemBridge.java L370-421（L374） |
| Junction | drawCached=true + drawDynamic=false，无 draw() 覆盖 → 缓存层 normal=30 | Junction.java L25-26 |
| Duct | drawCached=true, buildingCacheLayer=under；blends+主体全部 `Draw.z(Layer.blockUnder+0.2f)`；物品 `blockUnder+0.1f` | Duct.java L53-54, L152, L165, L174 |
| DuctRouter | drawCached=true + drawDynamic=false；draw() 无 Draw.z → normal=30 | DuctRouter.java L40-41, L83-92 |
| Block.java | **无 layer 字段**；有 cacheLayer/drawDynamic/drawCached/buildingCacheLayer（默认 normal） | Block.java L233-239 |

### clipSize
- Block.java L220-221：clipSize 默认 -1；用于 quadtree 裁剪范围（BlockRenderer L654）。Conduit/duct 类未覆盖（未找到）。

## JS 现状排查结论（2026-12-12 10:50 UTC）
- `layer.ts` L47-152：Layer 常量与 Java 1:1（逐值核对通过）。z-queue（drawZ/flushZ，L173-229）稳定排序正确，但**只有 renderer 的少数 pass 用它**。
- `batch.ts` L139-141、L413-414、L721-725：`Draw.z()` 是 tracked no-op；`Draw.draw(z,run)` **inline 执行**（不排队）。无 sort mode。
- `blockrenderer.ts` drawBlocks() L2532-2630：tile 顺序直接调用 `build.draw()`，精灵按提交顺序立即绘制 —— **无 per-sprite z 排序**。
- `blockrenderer.ts` 已有机制：`queueZDraw`(L194) + `flushStaticZ`(L216-236)，(z,seq) 全局排序；flush 边界：`Layer.block-0.09`(L2852，墙层前)、groundUnit(60)、darkness(80)、bullet+0.01。prop shadows(L2889, z=29) 已用"pre-pass + block-0.09 flush"模式 —— **本修复沿用同一模式**。
- `distribution.ts` 各类现状（全部 inline 绘制，z 无效）：
  - ConveyorBuild.draw L461-533：blends 29.5 / body 29.8 / items 29.9 —— Java Conveyor.java L148/L158/L162 同值，全部 <30。
  - ConduitBuild.draw L3490-3496：inline 画 drawConduit(true)+drawConduit(false)；Java 应为 cached 29.5 + 动态 29.5/30（Conduit.java L161-194）。
  - DuctBuild.draw L1958-1965：inline 画 drawDuct(true)+drawDuct(false)；Java 全部 <30（Duct.java L152/165/174：29.7/29.6/29.7）。
  - ItemBridgeBuild.draw L2817-2885：base(30)+桥体(70) 全 inline；Java ItemBridge.java L371-421 桥体 z=power=70。
  - DirectionBridgeBuild.draw L2127-2143 / DirectionLiquidBridgeBuild.draw L2294-2326：base(30)+桥(69) inline；Java DirectionBridge.java L219-225 z=power-1=69。
  - Junction/Router/Sorter/DuctRouter/DuctJunction/LiquidJunction/LiquidRouter：30 层 inline，与 Java normal cache 视觉等价，无需改。
- **分歧根因（即 bug）**：Java 一帧内所有精灵按 z 升序统一排序（arc SpriteBatch sort mode，Renderer.java L326 `Draw.sort(true)`），conduit/duct/conveyor 的 blends（29.5）永远画在相邻 30 层建筑之下；JS 无排序，blends 按 tile 顺序 inline 绘制 → 后画的管道 blend 盖在先画的相邻建筑上 → 用户报告的"管道贴图与建筑重叠"。
- 并发检查：`pgrep -f W21-A3` 无进程（10:49:38 UTC）；四文件 mtime 均为 1797071600。

## 修复方案（Java 依据）
1. `layer.ts`：+`BuildingCacheLayer`（under=block-0.5=29.5, normal=block=30；BuildingCacheLayer.java L4-5）。
2. `blockrenderer.ts`：draw() 中 queuePropShadows() 后新增 `queueBuildingUnderPass()`——两波收集（cached 波 → drawCached() @29.5；动态波 → drawUnderDynamic() 自带 z 入队），由既有 `flushStaticZ(Layer.block-0.09)`(L2852) 统一按 (z,seq) 执行：29→29.5(cached)→29.5(动态 blends)→29.6(duct item)→29.7(duct body)→29.8(conveyor body)→29.9(conveyor items)→墙(29.91)→block pass(30)。与 Java 排序结果一致。
3. `distribution.ts`：
   - ConduitBuild：draw()=仅主体(30)；drawCached()=drawConduit(true)(29.5)；drawUnderDynamic()=blend-tops@29.5（Conduit.java L161-194）。
   - DuctBuild：draw()=空（全 <30）；drawCached()=drawDuct(true)；drawUnderDynamic()=item@29.6 + body@29.7（Duct.java L148-177）。
   - ConveyorBuild：draw()=空；drawUnderDynamic()=blends@29.5+body@29.8+items@29.9（Conveyor.java L144-178；item 段内容不动，仅搬移——知会 W21-A3）。
   - ItemBridgeBuild：base(30) inline 不变；桥体段 queueZDraw(Layer.power=70)（ItemBridge.java L374）。
   - DirectionBridgeBuild/DirectionLiquidBridgeBuild：桥体 queueZDraw(power-1=69)（DirectionBridge.java L222）。
4. batch.ts：无需改动（z 排序由 queueZDraw/flushStaticZ 承担，Draw.z no-op 语义保持）。

## 待办
- [x] JS 现状排查
- [x] 实施修复（上述 1-3）
- [x] lint + tsc + dev 200
- [x] 最终报告 W21-A1.md

## 实施记录（2026-12-12 11:05 UTC 完成）
### 代码变更（全部带 Java 行号注释）
1. **layer.ts** L156-172：新增 `BuildingCacheLayer`（under=29.5/normal=30，BuildingCacheLayer.java L3-22）。
2. **blockrenderer.ts**：
   - L127 import BuildingCacheLayer。
   - L2886 draw() 中 queuePropShadows() 后调用 `queueBuildingUnderPass()`。
   - L2936-3003 `queueBuildingUnderPass()`：两波（cached 波 @29.5 仅 drawCached **覆盖者**——基类 Building.drawCached(building.ts L1934, =Java BuildingComp L1287-1289 仅委托 draw()) 被排除，防全建筑误入队；动态波 drawUnderDynamic 自带 z），由 L2887 既有 flushStaticZ(Layer.block-0.09) 统一按 (z,seq) 执行。fog 门 = drawBlocks L723-725（visible||wasVisible）。
   - **修复过程中发现并修正的坑**：初版 duck-type `typeof drawCached === 'function'` 会把所有建筑（基类方法）都排进 29.5 → 改为 `cached !== Building.prototype.drawCached`（hasDrawOverride 同型模式）。
3. **distribution.ts**：
   - L41-45 import queueZDraw（无环：blockrenderer 不 import distribution；blocks-def 不 import distribution）。
   - ConveyorBuild：draw()=空(L466-476)；drawUnderDynamic L478-486（blends 29.5/body 29.8/items 29.9 三波）；drawConveyorBlends L499 / drawConveyorBody L525 / drawConveyorItems L548（item 段内容逐字保留，W21-A3 已复核并补充注释）。
   - DuctBuild：draw()=空(L2016-2026)；drawCached L2029=drawDuct(true)；drawUnderDynamic L2040（item 29.6 + top 29.7）；drawDuct L2050；drawDuctItem L2096。
   - ConduitBuild：draw()=仅主体@30(L3610-3623)；drawCached L3626=drawConduit(true)；drawUnderDynamic L3636（blend-tops@29.5）；drawConduit L3649；drawConduitBlends L3676。
   - ItemBridgeBuild：draw L2922 = base@30 inline + queueZDraw(Layer.power=70)→drawBridgeSpan L2939（ItemBridge.java L374-420）。
   - DirectionBridgeBuild.draw L2220 / DirectionLiquidBridgeBuild.draw L2393：桥体 queueZDraw(power-1=69)（DirectionBridge.java L222 / DirectionLiquidBridge.java L54）。
4. **batch.ts**：零改动（z no-op 语义保持；排序由 queueZDraw/flushStaticZ 承担）。

### 并发协调实录
- W21-A3 同期编辑 distribution.ts（仅注释，行为零变化）+ blocks.ts（W21-A6 弹药域）；auto-backup c61b431(10:53)/229f11f(10:54) 混合提交多代理改动。
- W21-A3 已在注释中确认本修复机制（"Reached through W21-A1's drawUnderDynamic queue … renders in the Java sorted position"），两代理改动干净合并（conveyor items L537-591 / duct item L2084-2107 均含双方注记）。
- 期间 tsc 曾现 2 个外来错误（blocks.ts TS2739=W21-A6 进行中；inputhandler.ts TS1361/TS2345=W21-A4 进行中），非本任务文件；11:04 复测已全绿（对方修复完成）。

### 验证状态（2026-12-12 11:05 UTC）
- `bun run lint` exit 0 ✓
- `bunx tsc --noEmit -p tsconfig.check.json` 0 错误 ✓
- `curl localhost:3000` HTTP 200 ✓（dev server 无编译错误）
- 静态对照：Layer 常量表逐值 1:1；各类 z 值/调用点与 Java 行号对应（见上）。
- 浏览器验证：禁用（按简报§4），移交 V1。

## 移交 / 遗留
1. **V1 验证建议**（截图场景，见 W21-A1.md §5）。
2. **StackConveyor（transport2.ts，非本任务文件）**：Java StackConveyor.java L57 buildingCacheLayer=under（基座+blend 缓存于 29.5）、L152/163 物品 z=block-0.1(29.9)；port 将两半并入 draw() inline 绘制（30 层）→ 同类层级偏差残留。建议后续任务用相同 drawCached/drawUnderDynamic 钩子接入（transport2.ts L535-560 注释已写明 "this port's renderer only calls draw()"）。W21-A3 审计为 1:1（行为），层级差异归本任务域但文件不在清单 → 移交主控。
3. **transport2 drawZ(blockAdditive=31) 偏差**：renderer.ts W10-F8c 已记录（blockAdditive 层在 flyingUnit(115) 才 flush，Java 应在 60 之下）— 既有已知偏差，非本任务引入。
4. **W21-A3 注释小误**：distribution.ts L2088 "item … under the CACHED bottoms"（29.6 实为在 29.5 bottoms **之上**、29.7 tops 之下）— 文档层面小误，A3 域，仅提示。
5. **同 z 内缓存波次序**：port 缓存波按 tileview 序、Java 按 chunk 回放序（chunk 行优先）——同为"全部 cached 先于全部 dynamic"，跨方块 bottom/blend 同 z 重叠的理论次序差异不可见（同族深色底板），已在报告注明。
