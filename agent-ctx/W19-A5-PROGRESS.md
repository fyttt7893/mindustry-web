# W19-A5 PROGRESS — 输入处理（#6建造 #8滚轮 #12拖动桥接 #14路由器预览 #31管道预览连接）

- ID: W19-A5（第 2 次派发；首次因系统故障未启动，本文件为新起点）
- 任务号: #6(建造部分) #8 #12 #14 #31
- 所有权: src/game/mindustry/input/inputhandler.ts（独占）
- 开始时间: 2025-01-10（本轮会话）
- 交接: A7 移交 setPlayerBuilderProbe 惰性化；B1 移交 drawPlanConfigTop 拖拽链路预演。

## 日志

- [启动] 读 W19-SHARED-BRIEF / W19-A7-PROGRESS / W19-B1 / W18-A12-PROGRESS。
  inputhandler.ts 现状 5707 行（新基线 merge 回后）。setPlayerBuilderProbe 注册在 L5587（模块作用域）。
  calculateBridges/changePlacementPath/handlePlacementLine 在 L2493-2890（已在位）。

- [A7 移交完成] setPlayerBuilderProbe 注册惰性化：
  - L5587 的模块作用域调用 → `registerPlayerBuilderProbe()`（guard flag），
    在 impl.begin() L542 与 impl.update() L683 首次调用时注册。
  - begin/update 只从 launcher 帧循环调用（所有模块体求值完成后）→ 彻底消除
    unit↔inputhandler 循环 TDZ 窗口依赖。unit.ts 的 bare var（A7 应急）保留兼容。
  - tsc：无新错误（L944 EntityLike 错误是 W18-A6 既有，非本次引入）。

- [#12 B1 移交完成] drawPlanConfigTop 拖拽链路预演：
  - 新增 drawOverPlan(plan, list, valid)（Java InputHandler.java L1838-1844 1:1，
    含 Draw.alpha(1) 修复）+ drawPlanConfigTop 虚分发（duck-typed hook 优先，
    为 A2 的 block 侧实现预留）。
  - ItemBridge 变体：drawItemBridgePlanConfigTop（ItemBridge.java L82-93）+
    drawItemBridgePlanBridge（L95-114，桥跨度拉伸四边形 + 中点箭头）。
  - DirectionBridge 变体：drawDirectionBridgePlanConfigTop（DirectionBridge.java
    L73-82，rotation 方向最近同块 ghost）+ drawDirectionBridgePlanBridge
    （L166-196，span + bottom 色调 + 方向箭头）。
  - 三个调用点改造：queue 2nd pass（白 mixcol 1:1 Java L1468）、linePlans pass
    （allSelectLines = select+line 修正）、selectPlans pass。
  - 修复 Math.signum → Mathf.signum。tsc 无新错误。
