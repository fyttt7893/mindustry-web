# W19-B4 Progress — W18 修复完整度审计（只读）

- ID: W19-B4（Task ID: W19-B4）
- 任务: 只读审计 W18 全部 progress 记录的修复 vs 当前基线（merge 37a6d51 + W19 增量），产出四分类清单 + 重建工作清单
- 所有权: 只读（绝不修改任何代码文件）
- 开始: 2025-12-09 ~16:40
- 交付: W19-B4-PROGRESS.md（本文件）+ W19-B4.md（最终中文报告）

## Log

- [t0] 读 W19-SHARED-BRIEF（含 §0.5 基线更新）。确认审计对象 = merge 后基线（37a6d51，来源 c401a18 = 镜像 12-09 09:08 终点）+ W19 各代理增量。
- [t1] git 考古（`git log --date=format` 全 84 commits）：
  - c401a18 (12-09 09:08) "W18 R5-R7" = 镜像最后一笔 —— **09:08 之后到 proj-run 删除（~12:00）的所有编辑全部丢失**（丢失窗口比简报说的"11:0x"更宽：09:08→12:00）。
  - 37a6d51 (12-09 14:46) = W19-restore merge；之后全是 W19 代理 auto-backup。
- [t2] 读完 W18 全部 20 个 PROGRESS（A1-A14、B1-B3、C1-C2、D1），提取全部 FIX/FIXED/landed/EDIT 标记（约 90 项）。
- [t3] 逐项 grep 基线验证（分组记录，全部带文件+行号）：
  - A1 animScale 家族 4 项：全部在位（inputhandler.ts L224-229/4610-4644；mobileinput.ts L201-210/404-412/1404-1412）✅
  - A1/A8 widgets inputmode：在位（widgets.ts L1694/L1706-1713）✅；W17-A9 TEMP PROBE console.info 已被 W19-A8 移除 ✅
  - A2 R6 5 项：conveyor per-item z（distribution.ts L464）、ItemSource rate+produced（L3126-3138）、drawPlanConfigCenter+2 source ghost（L3281-3307）、apply.ts 接线（L725-735）、LiquidSource clear+set（L3213+）全部在位 ✅
  - A2 R8 计划项（DirectionalUnloader/ItemBridge UI family/unitOn/RouterBuild controlled）：**全部缺失** ❌（见最终报告）
  - A3：portrait logo offset 在位（mainmenu.ts L227-232）✅；**T19 safe insets + T20 marginTop 缺失** ❌（grep getSafeInsets/updateSceneMargins 全仓 0 命中；scene.ts L38-46 margin 字段恒 0）
  - A4 hud 7 项 bars 修复 + 构造中图标：全部在位（hud.ts L1714-1720/2626-2636/2789-2800/3008/3028/3037/3066）✅
  - A5：bridgeWsUrlCandidates 在位（net-client.ts L146/183/952）✅；proxy .env LOCAL_DEV=1 在位（W19-A7 恢复，.env 注释注明）✅；buildblock TDZ = W19-A0 重建 ✅（跳过项）
  - A6：commandmodehold/controlGroups/H 键/blockSelect/storage isCommandable/ai isUnitCommandable/mobileinput exit-clears 全部在位 ✅；**ai/index.ts prebuild-ai + assembler-ai 接线缺失** ❌（10:53-54 落地，A5 R8 记录）—— 5 个 D1 文件全部存在但 prebuild-ai/assembler-ai/astar/bullets-extra/generators-extra 均为孤儿（无 import）
  - A7 光束族：全部在位（drawf.ts L418、unitrenderer.ts L576-628、inputhandler.ts L3754/L4724）✅
  - A8：page.tsx --s ladder 在位（L73-80）✅；#19 静态路径本就完整，W19-A8 本波已做增量修复
  - A9：WIP snapshot 全套在位（dialogs-editor.ts L498-670/L860-903）✅；canBreak 位点（W18-A9 R4 审计确认）在位
  - A10：dialogs-campaign +549 全套在位（allowNumberedLaunch L362-370、expandTable L1180-1287 等）✅；**R7 saveSectorAtCapture 曾丢失 → W19-A9 Round4 已重建**（research.ts L855-879 + logic.ts L308-315）✅
  - A11/A12：W18 无落地代码（纯分析），无可丢失项
  - A13：fogrenderer scratch（L387-390）、PlanConfigFragment（blockconfig.ts L678+）、BuildPlan.isDone（L257）、finalizeSplan/tileTapped 接线（L1714/L3627）、MapView 重写全套（pixelCircle L1273/brushPolygons L1329/GridImage L1601-1628/line edit:false L1069）、MapViewInput pointer guard（L1882）全部在位 ✅
  - A14：共享 packer uiPackerFor（font.ts L657-720）、ensurePageTexture（L1211）、flushDirtyPages（L1229）、warnNullTexture（L1792）、markupEnabled 默认 false + ui.ts def/outline（L176-179）全部在位 ✅；launchanim TDZ = W19-A0 等效重建 ✅（跳过项）；behavior-bridge registry 方案未还原（A0 论证非必需）
  - B1 全部 9 项引擎修复：shaders highp（L282-292）、batch 255/254+0xfe（L617-620）、emit 0xfeffffff（L473-476）、simple miter（L1635-1640）、arcFloats（L1192）、ScissorStack 池（L1693）、zTransform（L759）、region quarter-texel（L40-74）、additive 4-arg（power2 L191/defense L781/transport2 L589+L741）全部在位 ✅
  - B2：element.ts dragged 移动端 pointer gate 在位（L501-517）✅；F1/F8/F32/F33/F39 为未落地的审计建议（仍开放）
  - B3：Lines.endLine building 检查+复位在位（batch.ts L1333-1339）✅；mix 0xfe 掩码在位（L617-620）✅
  - C1/C2：纯 comparator 无编辑；C1 工单大部分经 A2 R6 落地，剩余项缺失（见报告）
  - D1：5 个新文件全部随 merge 还原（astar/assembler-ai/prebuild-ai/filters-extra/bullets-extra + generators-extra）但除 prebuild-ai 计划接线外均无消费者
- [t4] W19-A0.md 移交节核查：filters-extra.ts 孤儿状态**未变**（仍无 import；FILTER_REGISTRY 只含 generators.ts 内 8 个类）——归 C1（W19-C1 未派发 → 可派发）。astar 仅被 filters-extra 引用（连带孤儿）；bullets-extra/generators-extra 完全孤儿。
- [t5] W19 在派代理进度扫描（冲突风险评估）：A1(graphics #22/23 活跃)、A6(ai/** 静态分析阶段)、A7(net #18 收尾)、A8(widgets/element/font 活跃)、A9(io/maps/research/logic 活跃)、A10(launcher/loadrenderer/mainmenu 活跃)、B1/B2(只读)。A2/A3/A4/A5/A11+/B3/C1 **未派发**。
- [t6] Java 参考复核（/tmp/mindustry-ref，tag v159.7）：Router.java L100-117 controlled 分支、DirectionalUnloader.java L87-141（updateTile/draw）、UnitTypes.java L4595-4596（assemblyDrone → AssemblerAI）、BuilderAI.java L241-246（prebuildAi → PrebuildAI）——重建信息已核实。
- [t7] 写最终报告 agent-ctx/W19-B4.md（四分类清单 + 重建工作清单）。

## 结论摘要
- ✅ merge 覆盖率极高（W18 09:08 前落地的 ~85 项修复全部在位）
- ❌ 确认丢失未还原 3 项（A3 T19/T20 safe-insets+marginTop；A6 ai 接线）+ W18-A2 R8/C1 工单约 12 项仍缺失（R8 计划在丢失窗口内未执行/丢失，无法区分）
- ✅ W19 已重建 4 项（A0×2、A9 saveSectorAtCapture、A7 proxy .env、A8 TEMP PROBE）
- 孤儿文件 5 个（filters-extra/astar/bullets-extra/generators-extra/prebuild-ai+assembler-ai 的接线）
