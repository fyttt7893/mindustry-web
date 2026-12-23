# W20-R10 进度 — MindustryX 第二批功能移植 (?mdtx=true)

- ID: W20-R10
- 任务: MindustryX 第二批客户端 QoL 功能移植（RenderExt 渲染过滤器/雷达/小地图增强/WaveInfoDialog/NewCoreItemsDisplay/BlockInventoryFragment/placeShiftReplacement）
- 所有权文件: src/game/mods/mdtx/**（独占）；集成只经 launcher.ts L596-607 既有挂载点
- 参考库: /home/z/mdtx-ref
- 开始时间: 2025-07-15

## 步骤日志

### 1. 读取简报 + A3 进度 + 第一批 10 文件
- 已读 W20R-SHARED-BRIEF.md（地面规则/锁协议/所有权表确认：R10 独占 mods/mdtx/**）
- 已读 W20-A3-PROGRESS.md：A3 框架 = index.ts activate() / settings.ts CheckPref / mdtx-bundle.ts mdt() / drawtext.ts 世界文字 / tooltable.ts 工具栏入口 / renderer.drawOverlays 绘制钩子 / Events(ResetEvent/WaveEvent/WorldLoadEvent/Trigger.afterGameUpdate)
- 第一批 6 功能: timecontrol/damagepopup/waveinfo/spawnshow/mouseinfo/tooltable — 不得破坏

### 2. 候选源码研究（完成）
- RenderExt.java 全文 + patches 0024(unitHide)/0025(blockRenderLevel)/0026(deadOverlay) 已读
- ArcRadar.java 全文已读（自包含绘制，可移植）
- patch 0031(minimap)：小地图显示出生点/相机框 + minimapSize/invertMapClick（后两者改 hud.ts 交互 → 移交）
- patch 0060(WaveInfoDialog)：编辑器波次对话框扩展（dialogs-editor.ts 非我域 → 移交）
- NewCoreItemsDisplay.java 全文已读（物品增量/单位计数/电力/建造计划面板）
- patch 0059(BlockInventoryFragment)：blockinv.ts canPick+takeItem 2 处小改（非我域 → 移交，附精确补丁）
- patch 0062(placeShiftReplacement)：InputHandler.updateLine 传送带 shift 替换（BindingExt.placeRouterReplacement 默认键 = shiftLeft）→ 可经 control.input.updateLinePlans 运行时包装实现

### 3. 移植决策
可实现（本批）：renderext.ts（unitHide/noBulletShow/blockRenderLevel/drawBars+drawBarsMend/unitHealthBar）、radar.ts（ArcRadar，工具栏开关替代 arcDetail 键）、minimapext.ts（小地图出生点+相机框，包装 minimap.drawEntities）、coreitems.ts（NewCoreItemsDisplay 物品/单位/电力/计划，隐藏 vanilla coreitems 面板）、shiftreplace.ts（updateLinePlans 运行时包装）
部分/移交：deadOverlay（死后 WASD/中键平移镜头 JS 已支持；死后继续操作输入需改 inputhandler.ts=R1 现役域 → 移交）、WaveInfoDialog 扩展（编辑器）、BlockInventoryFragment 类型切换（blockinv.ts）
跳过（文档化）：unitHide/healthBar 滑条设置 UI（上游 SettingsV2 滑条未移植，固定默认值 0）、雷达 mode/size 滑条（mode=1/size=0 默认）、arc 标记/advanceBuildTool 搜索方块（多人/工具未移植）

### 4. JS 挂载点确认（全部运行时包装，activate() 内安装，关闭无副作用）
- 单位过滤：renderer.draw 整帧包装（期间替换 Groups.unit.all，逻辑更新在帧外不受影响）
- 弹丸隐藏：renderer.units.drawBullets 包装
- 方块渲染层级：blocks.drawShadows（级别 0 跳过）/drawBlocks（0、1 跳过）/blocks.floor.drawWallsLayer（<2 跳过）
- 方块血条：drawBlocks 包装尾部 queueZDraw(Layer.turret+4=54)（在 flushStaticZ(groundUnit) 边界冲洗 = Java z 排序位置）
- 单位血条：drawOverlays 回调内 drawZ(Layer.shields+6=131)（flushZUpTo(fogOfWar=155) 冲洗）
- 雷达：drawOverlays 回调；小地图：minimap.drawEntities 包装
- 资源面板：UI.hudGroup 新 Table（top-left，pauseHeight 占位），开时 putBool('coreitems', false) 关时恢复
- Shift 替换：control.input.updateLinePlans 实例包装（shiftLeft 按住 + 传送带族 → 路由/桥）

### 5. 实现完成（第二批 5 新文件 + 3 文件扩展）
新文件（src/game/mods/mdtx/）：
- renderext.ts（467 行）— unitHide（renderer.draw 整帧数组交换，覆盖 drawUnder/legs/drawGround/buildBeams/drawFlying）、noBulletShow（drawBullets 包装）、blockRenderLevel 0/1/2（drawShadows/drawBlocks/floor.drawWallsLayer 包装，patch 0025）、drawBars+drawBarsMend（drawBlocks 尾部 queueZDraw(Layer.turret+4=54)，instanceof Mend/Force/Reconstructor/UnitFactory/UnitAssembler 分支 + 进度文字）、unitHealthBar（ArcUnits.drawHealthBar L153-213，drawZ(Layer.shields+6=131)）；导出 withUnfilteredUnits 供雷达用
- radar.ts（338 行）— ArcRadar.java 全量：扫描展开动画（approachDelta，mode=1 默认）、比例环+距离标签（30/150/270°）、扫描线、出生点图标+脉动圈、全队核心图标、单位圆点（withUnfilteredUnits）、玩家三角、">> 雷达扫描中 <<"横幅
- minimapext.ts（95 行）— minimap.drawEntities 运行时包装：HUD 小地图补画 drawSpawns（私有方法结构化调用）+ 相机视野框（patch 0031 渲染部分）
- coreitems.ts（~440 行）— NewCoreItemsDisplay：物品行（图标+数量+每秒绿/红增量+计划需求染色）、单位行（计数，达上限 [stat] 色）、电力行（balance/stored/capacity/satisfaction 标签，Bar→标签偏差）、建造计划行（每 10 tick 重建，块计数+物品需求）；开时 putBool('coreitems', false) 隐藏 vanilla 面板，关时恢复
- shiftreplace.ts（77 行）— control.input.updateLinePlans 运行时包装：shiftLeft 按住 + 传送带/导管/导液族 → 单格路由器/成线桥（patch 0062 全表）
扩展文件：
- settings.ts：IntPref 类 + 12 个新 CheckPref/IntPref（上游键名注释）
- mdtx-bundle.ts：15 个新中/英字符串（blockLevel.0/1/2、toolbar 8 个、radar.scanning、power.balance/stored）
- tooltable.ts：新增 row2（隐单/隐弹/建:全循环/建血/单血/雷达/小图/资源 8 按钮；blockLevel 按钮动态标签 getLabel().setText(provider) + 循环 announce）
- index.ts：activate() 接入 initRenderExt/initRadar/initMinimapExt/initCoreItems/initShiftReplace

### 6. lint + tsc
- bun run lint → exit 0 全绿
- bunx tsc --noEmit -p tsconfig.check.json → mods/mdtx 0 错误（全局 7 错误全在 R7 的 distribution.ts/production.ts WIP，非我所致）

### 7. 待办
- [进行中] 浏览器验证：?mdtx=true 第二批功能截图 + vanilla 无参数回归截图

### 8. R10c 接续（2025-07-15，前任 R10 死亡后）
- 静态复查完成：tooltable row2 8 按钮 ↔ settings 键逐一对应正确；全部 API 签名核实
  （Label.setText(string|provider) widgets.ts L177、Button.getLabel L843、minimap.drawSpawns L653、
  waves.countSpawns/getSpawns L394-397、world.builds()、queueZDraw blockrenderer.ts L194、
  drawZ layer.ts L173、renderer.drawOverlays 数组 L168、control.player L5902、
  control.input.pickBlock L1838、Unit.damage L1175、Building.damage building.ts L1043、
  ContentType.unit=6/block=1、Settings localStorage 'arc-settings'）— 全部存在且匹配
- **发现并修复 bug**：tooltable row2 的 `.slice(0,2)` 标签使「隐藏单位」「隐藏弹丸」两个按钮
  都渲染成「隐藏」（无法区分）。改为显式短标签 bundle 键 mdtx.toolbar.short.*
  （隐单/隐弹/建血/单血/雷达/小图/资源，en: UnH/NoB/BHp/UHp/Rdr/Map/Res）
  — tooltable.ts row2 + mdtx-bundle.ts；eslint 绿
- 浏览器锁：等待 W20-F2 释放（开始等待时 age≈509s）；等待期间完成上述静态复查与修复
