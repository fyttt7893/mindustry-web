# W22-R3r 进度 — Issue 6：三个渲染 bug 的 Java 查证与 JS 修复（R3 聚焦重试版）

- 代理：W22-R3r（前次 W22-R3 任务过大超时，本次聚焦重试）
- 状态：**三个 bug 全部完成验证 —— 修复代码已由前次 R3（超时前已落地并随 auto-backup 提交）+ 更早波次（W21-A1/A2/A3、W12-R8、W14-A8）交付；本次重试逐项对照 Java 源码复核，未发现新的 z/UV 不一致，无需新增 patch。**
- 验收：`bun run lint` exit 0 ✓（2026 本轮）；dev :3000 HTTP 200 ✓；前次遗留冒烟 `agent-ctx/tmp-w22r3-smoke.ts` 18/18 通过 ✓（本轮复跑）。
- 参考源码版本勘误：mindustry-ref 实为 **v160.8**（`git describe` = v160.8；W22-CONTEXT.md 写 v146 不准确，但 Layer/Conveyor/Duct/FloorRenderer 关键行为与 W21-A1 比对过的 v159.7 逐点一致）。

---

## 0. 前次 R3（超时前）已落地的修复清单（本轮全部复核确认在位）

| # | 修复 | 位置 | Java 依据 |
|---|------|------|-----------|
| 1 | ConveyorBuild/StackConveyorBuild 裂纹 z 路由：`drawCracks()` 空覆盖 + `drawUnderDynamic()` 内 `queueZDraw(Layer.block-0.15=29.85)` | distribution.ts L490-524 / transport2.ts L610-708 | Conveyor.java L186-188、StackConveyor.java L206-209 |
| 2 | StackConveyor 接入 under-pass 钩子（drawCached@29.5 + drawUnderDynamic：glow@31 / crater@29.9 或 31.01） | transport2.ts L553-685 | StackConveyor.java L57/L124-148/L151-191 |
| 3 | processBlocks tileview 边界：Java `camera.bounds().grow(tilesize*2)` + 每格 clipSize 碰撞盒（严格不等式），替换旧 ±2-tile 盒（边 缘 物 品 裁 剪 根因） | blockrenderer.ts L2318-2413 | BlockRenderer.java L522-599（L554 grow）、L909-911 hitbox、Block.java L224/L1418 clipSize |
| 4 | 普通建筑裂纹恢复（旧 `typeof override === 'function'` 恒真 → else 分支死代码） | blockrenderer.ts L2663-2681 | BuildingComp.java L1236-1244 |
| 5 | renderer.ts 边界 flush：`flushZUpTo(Layer.blockProp=32)` / `flushZUpTo(Layer.groundUnit=60)`（blockAdditive 31 系 修 之前到 flyingUnit(115) 才 flush → 画 到 单 位 / 黑 暗 层 之 上） | renderer.ts L768-793 | Layer.java L36-39/54；Renderer.java 排序批 |

---

## 1. Bug 1（最高优先）：管道贴图与建筑重叠 —— ✅ 已修复，逐项复核通过

**Java 机制**（查证完成）：`Renderer.draw()` L326 `Draw.sort(true)` 使 arc SpriteBatch（SpriteBatch.java L169-249，每精灵捕获 z+16 raw int bits；flush→sortRequests 连续同 z counting sort 稳定排序）按 z 升序回放。`Draw.z(z)`（Draw.java L150-157）只是设当前 z，无"入栈/出栈"——`Draw.draw(z, run)` = `z(z)` + `batch.draw(run)`（Draw.java L311-316）。

**复核矩阵**（Java 文件:行 → JS 位置 → z → 结论）：

| 对象 | Java | z | JS | 结论 |
|---|---|---|---|---|
| Layer 常量表 | Layer.java L6-113 | — | layer.ts L47-152 | 逐值 1:1 ✓ |
| BuildingCacheLayer | BuildingCacheLayer.java L4-5 | under=29.5 / normal=30 | layer.ts L169-172 | ✓ |
| conduit 缓存底板/blend 底/caps | Conduit.java L56-57(ctor drawCached+layer=under)、L161-163、L176、L190-193 | 29.5 | ConduitBuild.drawCached/drawConduit(true) → queueZDraw(29.5)（distribution.ts L3663-3711） | ✓ |
| conduit blend 顶 | Conduit.java L176-182（伸入邻格 0.75 tile 的切片） | 29.5 | drawUnderDynamic → queueZDraw(Layer.blockUnder)（L3674-3680） | ✓ |
| conduit 液体+顶框 | Conduit.java L184-188 | 30 | ConduitBuild.draw() inline 块 pass（L3648-3661） | ✓ |
| LiquidRouter | LiquidRouter.java L30-38（bottom→液体→top） | 30 | LiquidRouterBuild.draw（L3785-3799） | ✓ |
| LiquidJunction | LiquidJunction.java ctor drawCached=true+drawDynamic=false（normal 缓存，未设 buildingCacheLayer） | 30 | LiquidJunctionBuild.draw（L3820-3824，块 pass 默认 z） | ✓ |
| LiquidBridge/ItemBridge 基座+桥体 | ItemBridge.java L384-385（super=30）/L387（power=70） | 30/70 | ItemBridgeBuild.draw（L2960-2974）+ queueZDraw(Layer.power) | ✓ |
| DirectionBridge/-LiquidBridge | DirectionBridge.java L219-225（power-1=69） | 69 | draw() queueZDraw(Layer.power-1)（L2274/L2455） | ✓ |
| Duct 全家 | Duct.java L53-54/144-177（底 29.5、物品 29.6、blend+顶 29.7） | 29.5/29.6/29.7 | DuctBuild.drawCached/drawUnderDynamic（L2066-2145） | ✓ |
| Junction | Junction.java L25-26（drawCached+drawDynamic=false → normal=30） | 30 | 默认 draw（块 pass） | ✓ |
| DuctRouter | DuctRouter.java L40-41（normal=30） | 30 | 默认 draw | ✓ |
| StackConveyor | StackConveyor.java L57/124-148/151-191（29.5/29.9/31/31.01） | 上述 | transport2.ts L553-685 | ✓ |
| 传送带 blend/体/物品 | Conveyor.java L148/158/162（29.5/29.8/29.9） | 上述 | drawUnderDynamic（L490-499） | ✓ |
| DuctJunction | DuctJunction.java L69-96（全 <30） | 29.5/29.6/29.7 | **死代码**（apply.ts L330：v159.7/160.8 Blocks.java 均未注册 duct-junction，Duct.java L70 junctionReplacement 注释掉）— 无行为差异 | ✓ |

**块渲染管线**（blockrenderer.draw() L2870-2925）：under 预通道 `queueBuildingUnderPass()` 两波（cached 波仅 drawCached 覆盖者 @29.5；动态波 drawUnderDynamic 自带精确 z）→ `flushStaticZ(Layer.block-0.09=29.91)` → walls 层 29.91 → 块 pass 30。最终顺序 29 阴影 → 29.5 缓存底 → 29.5 blend 顶 → 29.6 duct 物品 → 29.7 duct 顶 → 29.8 传送带体 → 29.85 裂纹 → 29.9 传送带物品 → 29.91 墙 → 30 块 = Java 排序结果。桥体 69/70 由 renderer 在 darkness(80) 边界 flushStaticZ 释放（renderer.ts L807）——地面单位(60)之上、黑暗层之下 = Java 位。**结论：bug1 无残留差异。**

## 2. Bug 3（次高）：传送带物品贴图裁剪 —— ✅ 已修复，复核通过

Java `ConveyorBuild.draw` 物品段（Conveyor.java L162-177）：
- `Tmp.v1.trns(rot*90, tilesize, 0)`、`Tmp.v2.trns(rot*90, -tilesize/2, xs[i]*tilesize/2)`（Vec2.trns=旋转矩阵）→ `ix = x + v1.x*ys[i] + v2.x` …
- 逐物品 ε-z：`Draw.z(layer + (ix/wwidth + iy/wheight)*0.01)`；`Draw.rect(item.fullIcon, ix, iy, itemSize=5, itemSize)`（Vars.java L115）。

JS 对照（distribution.ts L586-628）：旋转矩阵展开（`ca*tilesize`、`(-tilesize/2)*ca - (xs*tilesize/2)*sa`）与 Vec2.trns 逐系数一致 ✓；插值/尺寸 `itemSize=5` ✓；ε-z 保留（注释说明：整循环是单一 queueZDraw 条目，ε 不驱动队列 z——防止 +0.02 越过 29.91 flush 边界，横向顺序由 (z,seq) 保持——已记录的等价偏差）✓。

**边缘裁剪根因修复在位**：processBlocks（blockrenderer.ts L2318-2413）= Java `grow(tilesize*2)` + 每格 clipSize 碰撞盒严格重叠判定（BlockRenderer.java L554/L909-911，Block.java L1418 clipSize=max(clipSize, size*tilesize)）。冒烟断言：对齐相机 85×65=5525 格精确匹配；非对齐相机（799.9）右缘列 142 在、左越界列 57 不在 —— 前次旧 ±2 盒正是丢右缘列（"belt/item clipped at screen edge"）。复跑 `agent-ctx/tmp-w22r3-smoke.ts`：18/18 通过。

## 3. Bug 2（最低优先）：地板贴图撕裂 —— ✅ 已修复（W19-A1 + W21-A2 + W12-R8 D7），本轮边界/UV 复核 1:1

FloorRenderer.java（graphics/ 目录，非任务书所写 core/）逐项对照 JS（blockrenderer.ts FloorRendererImpl）：

| Java | JS | 结论 |
|---|---|---|
| drawFloor L118-180：chunk 视界（pad=tilesize/2 的 bounds 数学）、脏块处理、drawnLayers 按 id 升序、跳过 walls | viewRange() L1771-1782 + drawFloor L1795-1836（LAYER_DRAW_ORDER=CacheLayer.init 注册序 water/mud/tar/slag/arkycite/cryofluid/space/normal，CacheLayer.java L61-72） | ✓ |
| drawLayer L207-262：layer.begin/end；mesh.bounds.overlaps（arc Rect 严格不等式）逐 chunk 剔除 | drawLayerRange L1901-1918 + chunkInView（严格不等式） | ✓ |
| ChunkMesh bounds ±tilesize/2（L336-337） | L1758-1767 | ✓ |
| cacheChunkLayer L300-332：`if(layer==walls) growSprites=true`（finally false）；三分支（block.drawBase / floor.drawBase / drawNonLayer） | L1730-1756（rec.grow=0.04 仅 walls 层） | ✓ |
| FloorRenderBatch.draw L412-431：`grow=0.04` → x-=g, width+=2g（仅 walls 层期间） | MeshRecorder.rect L426-440 | ✓ |
| Floor.drawEdges/doEdge/drawBlended/realBlendId（Floor.java L249-428，含 blenders 排序 `a.id + (tile.floor()!=this && a==tile.floor() ? 99999:0)`） | floorDrawEdges L1228-1275（含同款排序 key） | ✓ |
| Floor.drawNonLayer（跨层边缘渗色） | floorDrawNonLayer L1278-1312（含 W12-R8 D7 的 id 排序修正） | ✓ |
| packUv 位置打包（packPad=tilesize*8, L42/L506-508）+ shader 解包（L195） | 未移植——JS 顶点直接世界坐标 f32 | **记录偏差**：大地图精度保险；port 地图尺度（≤数千世界单位）f32 精度足够，非撕裂来源；如后续超大地图出现接缝再评估 |
| shader `v_color.a * 255/254`（L83） | 未移植 | 记录偏差：JS packColor u8 255→1.0 无需补偿；不可见 |
| **underwaterDraw + underwaterBlend**（L63-68/L182-184/L244-259；Drawf.java L64-66；调用方 BulletComp.java L326、UnderwaterMoveComp.java L19 —— 水下子弹/navvy 单位在液体层后的 dstAlpha 混合） | **无对应实现** | **TODO（新发现，非三 bug 范围）**：液体上的子弹/潜航单位绘制混合模式与 Java 不同（正常混合 vs dstAlpha 组合）；视觉影响限于水中物体混合，不是地板撕裂。待后续波次移植 FloorRenderer.drawUnderwater 队列 |

## 4. 验收证据

- `bun run lint`：exit 0（eslint 无输出）✓
- dev server（未自行重启）：`curl http://localhost:3000/` → HTTP 200 ✓（首次 20s 超时为按需编译，重试 200）
- 冒烟（headless bun，无 GL）：`bun run agent-ctx/tmp-w22r3-smoke.ts` → `W22-R3 smoke: 18 passed, 0 failed`（含 tileview 精确 margin 断言、z 队列边界语义、29.5→29.85→29.9 排序断言）✓
- 静态 Java 1:1 对照：见 §1/§3 矩阵，全部带文件/行号。

## 5. 待办移交

1. **FloorRenderer.drawUnderwater / underwaterBlend 未移植**（§3 最后一行）——影响水下子弹/潜航单位混合，建议列入后续渲染波次（改动面：floorrenderer 侧加队列 + bullet/units 侧挂钩，需浏览器像素验证）。
2. Java 顶点 packUv 位置打包未移植（超大地图保险）——暂不动，记录在案。
3. 浏览器像素级三场景截图验证（conduit→router 相邻、传送带正对 router、跨屏缘物品带）仍由主控的 V1/xvfb 基线流程执行（W21-A1 §5 场景单可复用）。
4. 前次 R3 遗留 tmp 文件（tmp-w22r3-dbg.ts / tmp-w22r3-smoke.ts）保留在 agent-ctx 供回归。
