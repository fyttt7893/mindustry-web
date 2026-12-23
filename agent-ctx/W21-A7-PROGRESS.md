# W21-A7 PROGRESS（A7b 接手，增量记录）

> 前任 A7 死亡于 UI 重构中途，未留报告。A7b 于本文件重建进度记录。

## 启动
- A7b 启动时间：约 12:0x（git 时间线显示前任工作于 11:20-11:32）

## 状态总览
- [x] 第一步：git 考古（e28f278..HEAD 的 mdtx 改动 = 前任 9 文件 + 主控 lint 修复）
- [x] 第二步：逐文件审计 vs mdtx-ref（OverlayUI.kt / UIExtKt.kt / NewToolTable.kt / SettingsV2.kt / AdvanceToolTable.kt / WaveInfoDisplay.java / NewCoreItemsDisplay.java / TimeControl.java / bundle-mdtx*.properties 全部对照）
- [x] 第三步：补全半成品（7 处，见下）
- [x] 第四步：资产检查 —— **无需拷贝**：mdtx-ref/assets 仅有 sprites-override(status-invincible/logo，内容层归属 src/game/mindustry/**）与 bundles（已人工移植进 mdtx-bundle.ts）；端口 mdtx 代码不引用任何 public/assets/mdtx/ 文件
- [x] 第五步：验证 —— bun run lint exit 0；bunx tsc --noEmit -p tsconfig.check.json exit 0；curl :3000 = 200；mdt 键交叉检查 0 缺失
- [x] 第六步：最终报告 agent-ctx/W21-A7.md

## 记录

### A7b git 考古（e28f278..HEAD，确认前任改动范围）
- 前任 A7 改动 9 文件：overlayui.ts 新建 496 行（OverlayUI.kt 全量移植，index.ts 已注册 4 个窗口 quickTool/mappingTool/coreItems/waveInfo，无"未接线"半成品）。
- tooltable.ts 重写为 buildNewToolTable/buildAdvanceToolTable + SettingsV2 对话框；waveinfo.ts 重写为 buildWaveInfoPanel；coreitems.ts 重写为 buildCoreItemsPanel（原 initCoreItems 保留为 vanilla coreitems 显隐驱动）。

### A7b 逐文件审计结论（vs /home/z/mdtx-ref）
- overlayui.ts ↔ OverlayUI.kt：**偏差 3 处**——(1) 窗口 chrome 按钮（gear/pin/close/add/exit/toggle）加了 upstream 没有的 tooltip，且 mdt 键不存在（会显示原始键名）；(2) 每个窗口 gear 面板缺少 upstream 内置的 WindowSetting 行（OverlayUI.kt L341 `settings = mutableListOf(data)`，L69-125 UI：listSmall 图标+标题+[center]标签+eye/lock 按钮）；(3) Z 键 toggle 缺少 BindingExt.kt L29-33 的两个 guard（schematicFlipX 冲突 + ctrl 检查）。
- tooltable.ts ↔ NewToolTable.kt+SettingsV2.kt：结构 1:1；**缺 1 行**——gameUI.overlayButton 设置行（bundle 键已存在但 settingRows() 没引用；upstream OverlayUI.kt L451 CheckPref 会进 SettingsV2.ALL）。
- waveinfo.ts ↔ WaveInfoDisplay.java：**1 处顺序反了**——L115-119 upstream 是 effect emoji 在前、shield 数值在后，端口写反；另缺 L66-70 滚动自动失焦。
- coreitems.ts ↔ NewCoreItemsDisplay.java：**3 处布局偏差**——(1) items/units/plans 用固定 4 列 Table 而非 upstream GridTable 自动列（L104-106）；(2) item 图标 24px 而 upstream `iconMed-4`=28px（L189）；(3) plans 表按 planCounter 无序遍历而 upstream 按 content.blocks() 顺序（L298）。另 itemsTable margin(2) upstream 无。
- mdtx-bundle.ts：**缺 7 个被引用的键**：mdtx.overlay.close/exit/pin/settings/toggle（按 1:1 应删 tooltip 而非补键，upstream 这些按钮无 tooltip）、mdtx.settings.reset、mdtx.wave.loadMore。
- timecontrol.ts / damagepopup.ts / index.ts：与 TimeControl.java draw L66-87、DamagePopup.java L63-75、UIExtKt.kt L20-70 一致，无问题。
- 未动的 7 文件（drawtext/minimapext/mouseinfo/radar/renderext/shiftreplace/spawnshow）：W20 已验证的移植，头部 Java 行号引用齐全，mdt 键全部存在，无需改动。

### A7b 补全改动（全部完成，auto-backup 已上云 c042afe）
1. mdtx-bundle.ts：+4 键（mdtx.overlay.enable=开关/Toggle、mdtx.overlay.lock=锁定/Lock —— OverlayUI.kt L91-96 eye/lock tooltip，UiTextBundleEn L264/L389；mdtx.settings.reset=[red]恢复默认设置 —— bundle-mdtx.properties L64；mdtx.wave.loadMore=加载更多波次 —— L316）。
2. overlayui.ts：删除 6 处 upstream 不存在的 tooltip；新增 buildWindowDataRow（WindowSetting.UI L69-125：listSmall+title(148px,ellipsis)+[center]标签(未布局时 [grey][UNUSED])+eyeSmall/lockSmall(iconSmall=24, clearNonei 样式 white/accent/darkGray)）；OverlayWindow +setPinned/isPinned/getCenterX/getCenterY；Z 键 guard 补全（selectPlans 非空跳过 + ctrl 跳过，BindingExt.kt L29-33）。
3. tooltable.ts：settingRows() 补 gameUI.overlayButton 行（overlayButtonPref）。
4. waveinfo.ts：sub 标签顺序改为 effect emoji → shield（L115-119）；补滚动自动失焦 update（L66-70，hasScroll&&!hasMouse → setScrollFocus(null)）。
5. coreitems.ts：items/units/plans 三表改 GridTable + defaults().width(96)（NewCoreItemsDisplay.java L104-106/L183/L245/L298）；item 图标 28px（L189）；plans 按 content.blocks() 顺序渲染（L298-303）；去掉无依据的 margin(2)。

### 验证（补全后）
- bun run lint → exit 0（项目级，含并发代理改动后仍 0）
- bunx tsc --noEmit -p tsconfig.check.json：**本任务改动后两次全绿（空输出）**；约 12:0x 起出现 13 条错误，**全部位于 src/game/mods/loader/content-parser.ts（W21-A9 并发在建文件，见 agent-ctx/W21-A9-PROGRESS.md L49 + git 46c89ce/fa063fe/939f5ed）**，与 mdtx 域无关：`rg -c "mods/mdtx" tsc输出` = 0。A9 域需由 A9/主控恢复全绿。
- curl http://localhost:3000/ → 200（dev.log 无编译错误）
- mdt() 键交叉检查 → 0 缺失键
- 未用浏览器（按任务书约束；UI 外观验证移交 V1）
- 90 秒持久化复核：overlayui.ts / W21-A7.md / W21-A7-PROGRESS.md 均存在（11:49 stat 确认）

## 移交项
- V1（验证波）：按 agent-ctx/W21-A7.md 的截图验证清单逐项截图（?mdtx=true）。
- src/game/mindustry/ 域（非本任务文件）：
  - vanilla 设置菜单的 "MindustryX" 分类入口（patch 0022-HC-Settings）未移植 —— 由拥有 mindustry/ui/dialogs.ts 的代理决定是否补。
  - vanilla 小地图显隐开关（NewToolTable.kt L56 minimap 按钮）依赖 hud.ts 的 minimap 设置接线，未移植。
  - mdtx-ref/assets/sprites-override/status-invincible.png（无敌状态特效图标）：statuses.ts 将 invincible 设为 show=false；如需 1:1 显示需内容域代理介入 + 资产拷贝，当前不阻塞。
