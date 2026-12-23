# W21-V1 PROGRESS — 渲染验证专员（浏览器 + VLM）

- 启动：2026-12-12 13:01 UTC（任务书：Issue 1/2/3 验收）
- 已读：SHARED-BRIEF（锁协议§4）、W21-A1.md、W21-A2.md、W21-A3.md（+PROGRESS）、W21-B1.md（§4）。
- 参考脚本：tmp-w20r2/lib.sh + probes.sh（pval/placeblk 模式）、tmp-w20r4/s1.sh（自定义游戏 UI 流 + 程序化 place）、tmp-w21a8/e2e.sh（锁+超时结构）。

## 方法与依据
- 验证标准 = 「VLM 确认无层级错误/撕裂/裁剪」+「渲染代码 1:1（A1/A2/A3/B1 行号级证据链）」。
  像素级"与原版截图完全相同"在本沙箱无法直接比对（Java 客户端无法在此运行）——如实记录于最终报告。
- 放置模式：`tile.setBlock(b, team, rot)` + `build.placed()` 补调用（任务书指定；对应 Java
  ConstructBlock.java L154 `tile.build.placed()` 路径，A3 报告引用）。
- 坐标系：d4 = [E, N, W, S]（launchanim.ts L890 等：d4x=[1,0,-1,0]），rot0=东。
- 相机：`renderer.camera.position.set(wx,wy)`；缩放：`renderer.targetscale/camerascale`（上限 6，
  minScale/maxScale clamp；1.37× = 5.48 px/wu）。
- 确定性：`state.set(0)`（State.paused，state.ts L1654 枚举）冻结模拟后截图。
- 满载皮带：`ConveyorBuild.handleStack(item,3,null)`（distribution.ts L347-359，等价 Java
  handleStack 灌入；capacity=3/itemSpace=0.4，port 常量 L237-238）；duct 物品：
  `current/progressv/recDir + items.add`（drawDuctItem L2096-2106 读这些字段）。
- 地图：Custom Game UI 流（UI.custom.show → 点地图行 → Sandbox → Play，W20R-R4 已验证）；
  换图回菜单用 `__game.logic.reset()`（logic.ts L519，fires ResetEvent+StateChangeEvent(menu)）。

## 计划
1. [x] 基线：curl :3000 = 200 ✓；3 个渲染域文件 eslint 0 ✓；tsc check 0 ✓（13:04 UTC）。
   修复标记在位：blockrenderer.ts L2886/L2970 queueBuildingUnderPass、distribution.ts L482/L2040
   drawUnderDynamic、floorrenderer.ts L70 TILE_BITMASK_VALUES、renderer.ts L326 applyAtlasFilterSetting。
2. [ ] v1.sh：锁（队列≤12min，持锁≤19min 自超时）→ boot → Onset 沙盒：
   10 组合（i1）→ i3 传送带场景（同图）→ 5 地形（i2，wasteland/fork/karst/GZ+metal-tiles 刷）→ 截图。
3. [ ] VLM（z-ai vision，每组截图单独判定）→ W21-V1-vlm-*.json。
4. [ ] W21-V1.md 验收矩阵（18+ 截图逐项 PASS/FAIL+VLM 结论）。

## 状态记录（随做随写）
- 13:01 锁状态：被 W21-V4 持有（owner epoch 1797080588，~2min 前）——脚本内置队列等待（上限 12min）。
- 13:04 基线绿（见上）。开始写 tmp-w21v1/v1.sh。

## 移交
- （暂无）
- 13:07 v1.sh + libv1.sh 写完（tmp-w21v1/）；bash -n OK；i1/i3/metal 三个 JS payload node --check OK。
  脚本结构：锁(队列≤12min/接管>20min/自超时19min) → boot → Onset 沙盒 10 组合(i1) →
  i3 皮带/管道物品（同图）→ Wasteland/Fork(含1.37x LINEAR)/Karst(或Crossroads)/
  GroundZero(ore+程序化刷 metal-tiles-7/11/12/metal-wall-1/2/colored-*）→ 截图+中心裁剪 -z。
  放置统一 setBlock+placed()；相机 pan+zoomto(6 特写/0.8 远景/5.48=1.37x)；state.set(0) 冻结。
- 13:07 nohup 后台启动（锁当前被 W21-V4 持有，脚本自动排队）。
