# W21-A3 PROGRESS — 传送带/管道物品贴图裁剪修复

## 启动
- 2026-12-12 10:41 UTC 启动。已读 SHARED-BRIEF。
- 并发检查: pgrep W21-A1 → 无进程 (exit 1)。
- 浏览器禁用（本任务），静态验证。

## 计划
1. Java 查证: Conveyor/Duct/DuctRouter/DuctBridge/StackConveyor draw() + clipSize 语义 + Draw.rect scissor。
2. JS 现状排查: distribution.ts 物品绘制 + 全局 clipSize 使用。
3. 修复 distribution.ts（仅物品绘制段）。
4. lint + tsc + dev 200。
5. 报告 agent-ctx/W21-A3.md。

## Java 查证结论（全部带行号，详见 W21-A3.md 查证表）
- Conveyor.java L144-178 draw()：物品循环 L165-177；v1=trns(rot*90, tilesize,0) L167、v2=trns(rot*90,-tilesize/2,xs*tilesize/2) L168、ix/iy L170-172、z=block-0.1+ε L162/L175、Draw.rect(item.fullIcon, ix, iy, itemSize, itemSize) L176（itemSize=5，Vars.java L115）。v159.7 无 0/1/2/3 方向分支表（旧版代码）；trns 泛化处理所有方向。
- Duct.java L148-177：物品 L164-171，z=blockUnder+0.1（在 duct top blockUnder+0.2 之下，靠 top 透明窗口可见）；bottom 是 drawCached → BuildingCacheLayer.under = Layer.block-0.5（BuildingCacheLayer.java L4-5）。
- DuctRouter.java L83-92 / Router.java（无 draw override）/ Junction / ItemBridge L371+ / DirectionBridge L219-225 / DuctBridge：均不绘制在途物品。
- StackConveyor.java L151-190：stack+item 绘制（transport2.ts，非本任务文件，审计=1:1）。
- arc Draw.rect 无 scissor（Draw.java L373-423 无任何裁剪）；显式 w/h 不乘 scl（L377-379）。
- clipSize：Block.java L221 字段、L1405 init=max(clipSize,size*tilesize)、BlockRenderer.java L654/L911 仅作 quadtree 剔除 hitbox（非裁剪）。
- **根因**：Renderer.java L326 `Draw.sort(true)` → arc SpriteBatch.java L169-215（requestZ 记录）+ L302-304/L499-583（flush 时按 z 排序重放）。世界 pass 全部四边形按 z 排序绘制。JS 移植版 batch.ts L139-140「no sort mode; z() tracked no-op」→ blockrenderer.drawBlocks 按行优先 tile 顺序立即绘制 → 跨 tile 的 z 关系（物品 29.9 > 皮带体 29.8/blend 29.5；物品 < 普通块 30）退化为提交顺序 → 向右/向上传送带的物品在 tile 边界被后画的皮带体盖住 = 「显示不全/被裁剪」。distribution.ts 的物品绘制代码本身逐行 1:1（无偏差）。
- 次要发现：processBlocks 边界 ±2 tile（16 单位）vs Java grow(tilesize*2)+clipSize/2（20 单位）→ 屏幕边缘少 1 tile 余量（A1 域）。

## 修复决策
- 物品绘制段（我的独占范围）已 1:1，无需行为改动；任何局部重排（如 item 走 z 队列）都会引入新的非 1:1 偏差（如物品浮到 router 边缘之上），拒绝。
- 根因修复在 batch.ts（arc sort mode）+ renderer.ts（Draw.sort enable）→ A1/主控域 → 写移交段（两个方案：A=真 sort mode；B=分带子 pass，含偏差清单）。
- 本文件改动：3 处注释精确化（conveyor item 段、duct item 段、DuctRouter 错误注释修正），零行为变化。

## 状态: 已完成代码段 → 报告撰写 + 终验

## 并发协同记录（W21-A1 实时交互）
- 10:50-10:54 发现 W21-A1（同文件授权组合）正在实施渲染层 z 修复：ConveyorBuild.draw() 清空 → drawUnderDynamic() 以 queueZDraw 按 Java 精确 z 入队（blends 29.5 / body 29.8 / items 29.9）；DuctBuild 同样拆分（drawCached bottoms 29.5 / item 29.6 / top 29.7）；blockrenderer 新增 queueBuildingUnderPass() 两波收集 + flushStaticZ(Layer.block-0.09) 统一执行 = Java 排序结果 29.5→29.6→29.7→29.8→29.9→墙 29.91→块 30。**这正是 W21-A3 根因的修复**（A1 Issue 1 与 A3 Issue 3 同根：arc sort mode 缺失）。
- A1 明确把 item 段划给 A3（"W21-A3 owns the item-sprite specifics"，distribution.ts 注释 + 其 PROGRESS 方案 3）。
- A3 复核 A1 搬移后的 drawConveyorItems() / drawDuctItem()：与 Java Conveyor.java L162-177 / Duct.java L163-171 逐行 1:1（坐标/lerp/尺寸/region/z 全对）✓。
- A3 编辑（10:55-10:56，小步 MultiEdit，编辑前 mtime 1797072839 稳定 20s+，pgrep 无并发）：
  1. drawConveyorItems 注释重写：z 语义（29.9>29.8>29.5、<30 router 下沉）、fullIcon 解析链（UnlockableContent.java L108-118 → item-<name>）、epsilon 不能驱动队列 z 的原因（29.91 flush 边界泄漏）、(z,seq) 确定性。
  2. drawDuctItem 注释扩充：z=29.6 < top 29.7（透明窗口可见）、cached bottom 29.5（BuildingCacheLayer.java L4-5）、lerp 公式、region 链。
  3. DuctRouterBuild.draw 错误注释修正（原文"unlike Router.Building.draw"是错的 — Java Router 无 draw override，Router.java L29-130）。
  （零行为变化，纯注释；修复本体在 A1 侧。）

## 验证（终态，11:06 UTC）
- `bun run lint`（全项目）：**exit 0** ✓
- `bunx tsc --noEmit -p tsconfig.check.json`（全项目）：**exit 0** ✓（其他代理的中间态错误已由其自行修复）
- dev :3000：**HTTP 200** ✓（A3 改动后多次确认）
- 新文件 90 秒复核：W21-A3.md（13.9KB）+ W21-A3-PROGRESS.md 均存在且内容完整 ✓；distribution.ts mtime 10:56:19 未被并发覆盖，A3 标记注释在位（L544/L2091 + DuctRouter 修正）✓
- auto-backup 已将改动自动上云（本地 auto-backup commits 213802f 等；A3 零 git 操作）。

## 状态: ✅ 完成（W21-A3）
- 最终报告：agent-ctx/W21-A3.md（查证表/根因/修复/残余偏差/V1 建议/移交清单）。
- 断点续接提示：若验证波发现物品仍有裁剪，先确认 A1 的 queueBuildingUnderPass 路径生效（blockrenderer.ts L2852-2853 + distribution.ts drawUnderDynamic），再查 §5 残余偏差清单（drawCracks/StackConveyor/边缘余量）。

