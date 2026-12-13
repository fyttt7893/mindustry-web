# W22-M4a — MindustryX 差异矩阵（原版 vs 现有移植）

> 纯调研产出（不写代码），为 M4b 移植准备。基于：
> 原版 `/home/z/mindustry-ref/mindustryx`（git 4b7e510，`src/mindustryX/` 12057 行 Kotlin/Java）
> 移植 `/home/z/my-project/src/game/mods/mdtx/`（17 个模块文件，4674 行 TS）。
>
> **架构事实**（承 W22-M3 结论）：MindustryX 是 **Kotlin/Arc scene2d 客户端 mod**，
> 不是 JS/CSS 注入式 —— `assets/` 里没有任何 JS/CSS 注入文件（只有
> bundles/sprites-override/mod.hjson/packets.jsonl/recommendMods.json）；全部 UI 走 Arc
> scene2d Table/Dialog，触摸/鼠标同一条 touch 管线。

## 0. 结论摘要

| 指标 | 数量 |
|---|---|
| 矩阵行（模块，含 1 项桌面 N/A loader） | 59 |
| 移植完整 | 8 |
| 移植部分 | 14 |
| 缺失 | 36 |
| OverlayUI 窗口（原 12 → 移植 5） | 缺 7 |
| 设置项（settingV2.* 89 键 → 移植 21；全量 ~137 → 26） | 缺 ~111 |
| 优先级 P0 / P1 / P2（完整项不标级） | 5 / 1 / 46 |

**用户点名问题的定位**：
- "没有移植设置" = ① 原版设置菜单的 **MindustryX 分类入口缺失**（Settings.java 注册到
  `ui.settings`，移植只有 quickTool 窗口内的齿轮对话框一个入口）；② 设置项本身只移植
  21/89（详见 §3 设置项专项表）。
- "快速设置/映射工具箱" = quickTool / mappingTool 两窗口已存在但按钮覆盖约 60%/55%
  （§2 矩阵 B3/B4 行有逐按钮缺失明细）。
- "统计面板" = teamsStats 窗口 **W22-M4 已移植完成**（teamsstats.ts，含
  showStat/showItem/showUnit、加队伍对话框、Format 数字格式），M4b 只需验收收尾。

---

## 1. 原版清单（mindustryX 全部 UI 模块）

原版窗口注册唯一入口：`UIExtKt.init()`（`features/UIExtKt.kt` L20-70），逐个
`OverlayUI.registerWindow(name, table)`；`BroadOverlay.init()`（`ui/BroadOverlay.kt` L30）
额外注册 broadOverlay。**所有窗口共享同一个 DragListener（header 拖动，mobile 只认
pointer 0，OverlayUI.kt L129-152）→ 全部触摸可拖**；独立对话框（BaseDialog 系列）
是模态弹窗，不可拖。

## 2. 模块差异矩阵（A 框架 → B 窗口 → C 世界 feature → D 对话框 → E 网络/桌面 → F 资源）

### A. UI 框架层（12 项）

| # | 原版模块 | 原版文件:行号 | 功能一句话 | 触摸可拖 | 移植状态 | 缺失功能明细 | 优先级 |
|---|---|---|---|---|---|---|---|
| A1 | OverlayUI | features/ui/OverlayUI.kt L42-598 | 悬浮窗口管理器（编辑/预览模式、注册、拖动、锁定、缩放、吸附） | 是 | **部分**（overlayui.ts 622 行） | ResizeListener 窗口改尺寸 L154-228；FixedResizeListener L205-228；窗口 scale 缩放 applyScale/unapplyScale L424-443；吸附约束约束线绘制 L277-293/L517-541；WindowSetting.UI 位置/大小列 L69-124；窗口 size 持久化 | P2 |
| A2 | UIExtKt | features/UIExtKt.kt L20-107 | 窗口注册 + showFloatSettingsPanel 浮动设置面板 | — | **部分** | 12 窗口只注册 5；join 界面"回放管理器"按钮 L67-69 缺失 | P0 |
| A3 | UIExt | features/UIExt.java L20-130 | UI 入口（teamSelect 等静态实例 + announce/hitter） | — | **部分** | i18n 改走 mdtx-bundle（等价）；hitter/shareMessage/sendChatMessage（多人）缺 | P2 |
| A4 | Settings.java | features/Settings.java L10-36 | **原版设置菜单注册 "MindustryX" 分类**（ui.settings 分类 + ArcOld 分类） | — | **缺失** | 整个设置菜单入口（dialogs.ts 是他人文件 → handover，或 mdtx 层注入式实现） | **P0** |
| A5 | SettingsV2 | features/SettingsV2.kt L33-417 | 新设置框架（Data/CheckPref/SliderPref/ChoosePref/TextPref/ListData + 搜索/分类/onlyModified 对话框 + bindQuickSettings） | — | **部分**（settings.ts 319 行） | TextPref/UBJsonMapped/ListData；21/89 设置项（§3）；bindQuickSettings 已移植（tooltable.ts L294-323） | **P0** |
| A6 | BindingExt | features/BindingExt.kt L27-52 | 自定义键位（overlayUI=Z、arcDetail、arcScanMode、oreAdsorption、showRTSAi、superUnitEffect + 修饰键组合 patch0073） | — | **部分** | 仅硬编码 Z 键（overlayui.ts L570-580，带 selectPlans/ctrl 守卫）；其余 6 键位 + 可配置性缺 | P2 |
| A7 | VarsX | mindustryX/VarsX.kt L18-115 | 全局常量 + 跨 feature 设置项 16 个 | — | **部分** | bundle 已走 mdtx-bundle；minimapSize/additionInventoryColumns/allUnlocked 等 13 个 VarsX 预置缺（§3 表） | P2 |
| A8 | AdsorptionSystem | features/ui/AdsorptionSystem.kt L1-157 | 窗口/HUD 元素边缘吸附（含 minimap/statusFrag 动态吸附源 L544-565） | — | **缺失** | 整个吸附系统 | P2 |
| A9 | GridTable | features/ui/comp/GridTable.kt L13-76 | 自动换行按钮网格 | — | **完整**（overlayui.ts L87-158） | — | — |
| A10 | Card | features/ui/comp/Card.java L15-98 | 卡片容器组件 | — | **缺失** | 供 CommitsTable/ModsRecommendDialog 用 | P2 |
| A11 | VirtualTable | features/ui/comp/VirtualTable.kt L15-92 | 虚拟滚动表格 | — | **缺失** | 供 ReplayManagerDialog 用 | P2 |
| A12 | DragSortListener | features/ui/comp/DragSortListener.kt L14-66 | 拖拽排序监听器 | 是 | **缺失** | 供 mods 推荐列表排序用 | P2 |

### B. OverlayUI 窗口（原版 12 个，注册于 UIExtKt.init L29-65 + BroadOverlay L30）

| # | 窗口 (name) | 原版文件:行号 | 功能一句话 | 触摸可拖 | 移植状态 | 缺失功能明细 | 优先级 |
|---|---|---|---|---|---|---|---|
| B1 | debug | DebugUtil.kt L1-193（metricTable） | 运行指标窗口（FPS/draw requests/vertices/逻辑耗时） | 是 | **缺失** | 整窗 | P2 |
| B2 | auxiliaryTools | toolTable/AuxiliaryTools.java L17-127 | 辅助按钮窗口（给玩家单位挂 AI：ArcMinerAI/BuilderAI 等） | 是 | **缺失** | 整窗 | P2 |
| B3 | quickTool（快速设置） | toolTable/NewToolTable.kt L31-313 | 快捷按钮网格 + 自定义指令 + 设置齿轮 | 是 | **部分**（tooltable.ts L345-393，9/20 按钮） | 缺按钮：信/S/观/版/雾/法/扫（L39-49，多人聊天+transportScan+fog）、小地图开关 L56、移除逻辑锁定 L61-67、信息板全显示 L68、矿物统计 L69+L203-243、特效大全 L71、UI 图标大全 L72+L246-312、自定义指令按钮 L75-101（多人） | **P0** |
| B4 | mappingTool（作图工具箱） | toolTable/AdvanceToolTable.kt L34-142 | 单机作图工具（单位/队伍/建筑/规则/沙漏五行） | 是 | **部分**（tooltable.ts L426-506，9/16 按钮） | 缺按钮：克隆 L58-70（Payload IO）、单位工厂-X L72、+更多队伍 L84-86、创世神/解禁/地形蓝图/瞬间完成 L92-110（LogicExt）、地图信息 L116-119、规则编辑器 L126-128 | **P0** |
| B5 | advanceBuildTool | toolTable/AdvanceBuildTool.java L28-316 | 批量建筑工具（建造范围/批量拆除/填充/查找建筑） | 是 | **缺失** | 整窗（单机可用，877 行 UnitFactoryDialog 同族） | P2 |
| B6 | teamsStats（统计面板） | ui/TeamsStatDisplay.kt L27-203 + ui/Format.kt L13-61 | 多队伍资源/单位/规则乘数统计 | 是 | **完整**（teamsstats.ts 369 行，W22-M4） | 仅剩：验收 + 进度文件补写 | **P1** |
| B7 | coreItems | ui/NewCoreItemsDisplay.java L37-315 | 队伍资源显示（物品/单位/电力/建造计划） | 是 | **部分**（coreitems.ts 479 行） | power Bar→紧凑 label 简化；4 个 section CheckPref 已移植 | P2 |
| B8 | waveInfo | ui/WaveInfoDisplay.java L20-133 + ArcWaveSpawner.java L19-180 + patch0060 | 波次预览窗口 + 波次对话框扩展 | 是 | **部分**（waveinfo.ts 400 行） | 4 个分享按钮 L55-58（多人）；主体（< / > / R / J / 波次设定 / 波次对话框）已移植 | P2 |
| B9 | controlGroup | ui/ControlGroupTable.java L21-373 | RTS 编组面板（ctrl+数字 编组/召回，血量筛选） | 是 | **缺失** | 整窗（单机 RTS 可用，需 comp/Card） | P2 |
| B10 | markAndShare | features/ShareFeature.kt L21-385 + MarkerType.java L1-320 | 标记与分享（地图标记 → 聊天分享） | 是 | **缺失** | 整窗（多人为主） | P2 |
| B11 | replay | ui/ReplayWindow.kt L1-238 + ReplayController.java L1-228 + ReplayData.kt L1-236 + ReplayManagerDialog.java L1-184 | 回放控制窗口 + 回放管理器 | 是 | **缺失** | 整套（多人回放） | P2 |
| B12 | broadOverlay | ui/BroadOverlay.kt L11-69 | 服务器积分榜窗口（infoPopup 接管） | 是 | **缺失** | 整窗（多人） | P2 |

### C. 世界渲染/逻辑 feature（非窗口，19 项）

| # | 原版模块 | 原版文件:行号 | 功能一句话 | 移植状态 | 缺失功能明细 | 优先级 |
|---|---|---|---|---|---|---|
| C1 | TimeControl | features/TimeControl.java L16-88 | 游戏速度 ×½/×2/暂停/正常 | **完整**（timecontrol.ts 98 行） | fpsLock/targetFps 主动丢弃（rAF 无意义，已文档化） | — |
| C2 | DamagePopup | features/DamagePopup.java L28-270 | 血量跳字 | **完整**（damagepopup.ts 269 行） | playerOnly 预置缺（上游默认 true；HealthChangedEvent→轮询 diff 已文档化） | P2 |
| C3 | ArcSpawnerShow | features/ArcSpawnerShow.java L29-84 | 出生点投放区检测 | **完整**（spawnshow.ts 159 行） | HUD 表→世界文字标签（已文档化） | — |
| C4 | ArcRadar | features/ArcRadar.java L26-237 | 世界雷达 | **完整**（radar.ts 359 行） | 搜索方块标记/arc 聊天标记（多人） | — |
| C5 | RenderExt + ArcUnits | features/RenderExt.java L55-385 + draw/ArcUnits.java L153-213 | 渲染过滤集合 | **部分**（renderext.ts 471 行） | transportScan、payloadPreview、deadOverlay（patch0026）、hoveredTileInfo、炮台瞄准线、质驱引导线、玩家射程等 ~30 个旧 ARC 渲染项 | P2 |
| C6 | minimap 增强 | patches/client/0031-FC-minimap.patch | 小地图出生点/视野/相机框 | **部分**（minimapext.ts 94 行） | minimapSize 滑条、invertMapClick、拖拽平移（Minimap.java 属他人文件 handover） | P2 |
| C7 | 传送带替换 | patches/client/0062 + BindingExt.kt L27 | shift 拖线传送带→路由器/桥 | **完整**（shiftreplace.ts 86 行） | 自定义键位缺（固定左 Shift，即上游默认） | — |
| C8 | NewTransferScanMode | features/NewTransferScanMode.kt L1-416 | 物流扫描模式（扫描详情键位） | **缺失** | 整个（quickTool"扫"按钮依赖） | P2 |
| C9 | ArcBuilds | features/ArcBuilds.java L1-190 | 炮台瞄准线/子弹类型显示 | **缺失** | 整个 | P2 |
| C10 | ConstructSelect | features/draw/ConstructSelect.java L1-83 | 建造选择辅助 | **缺失** | 整个 | P2 |
| C11 | PayloadDropHint | features/draw/PayloadDropHint.java L1-84 | 载荷拾起预览 | **缺失** | 整个（entityRender.payloadPreview 预置依赖） | P2 |
| C12 | AutoFill | features/AutoFill.kt L1-74 | 快速装填 | **缺失** | 整个（4 个 autoFill.* 预置） | P2 |
| C13 | LogicExt | features/LogicExt.java L1-59 | 创世神/地形蓝图/限速更新开关 | **缺失** | 整个（mappingTool 建筑行依赖） | P2 |
| C14 | LogicSupport | features/ui/LogicSupport.java L1-355 | 逻辑编辑器辅助（变量闪烁/内存列数/跳行号） | **缺失** | 整个（4 个 logicSupport.* 预置 + patch0046/0064） | P2 |
| C15 | StatExt | features/StatExt.java L1-113 | 内容统计扩展（更多 stat 条目） | **缺失** | 整个 | P2 |
| C16 | PicToMindustry | features/PicToMindustry.java L1-324 | 图片→蓝图转换器 | **缺失** | 整个（蓝图对话框入口） | P2 |
| C17 | drawText | features/func/drawText.kt L1-40 | 世界空间描边文字 | **完整**（drawtext.ts 78 行） | — | — |
| C18 | focusLogicController | features/func/focusLogicController.kt | 锁定当前控制的处理器 | **缺失** | 整个（键位 keybind.focusLogicController） | P2 |
| C19 | exportBlockData | features/func/exportBlockData.kt | 导出方块数据 | **缺失** | 整个 | P2 |

### D. 独立对话框（7 项，非 OverlayUI 窗口，模态不可拖）

| # | 原版模块 | 原版文件:行号 | 功能一句话 | 移植状态 | 优先级 |
|---|---|---|---|---|---|
| D1 | UnitFactoryDialog | features/ui/UnitFactoryDialog.java L1-877 | 单位工厂-X（任意刷单位） | **缺失** | P2 |
| D2 | TeamSelectDialog | features/ui/TeamSelectDialog.java L1-54 | 更多队伍选择器 | **缺失** | P2 |
| D3 | ContentSelectDialog | features/ui/ContentSelectDialog.java L1-97 | 内容选择器 | **缺失** | P2 |
| D4 | ArcMessageDialog | features/ui/ArcMessageDialog.java L1-197 | 中央监控室（服务器聊天） | **缺失**（多人） | P2 |
| D5 | ModsRecommendDialog + CommitsTable | features/ui/ModsRecommendDialog.java L1-240 + CommitsTable.java L1-273 | 模组推荐 + 近期更新 | **缺失** | P2 |
| D6 | ReplayManagerDialog | features/ui/ReplayManagerDialog.java L1-184 | 回放管理器 | **缺失**（多人） | P2 |
| D7 | MenuFloatLabel | features/ui/MenuFloatLabel.java L1-45 | 主页浮动标语 | **缺失** | P2 |

### E. 网络/桌面 feature（6 项，Web 移植价值低或 N/A）

| # | 原版模块 | 原版文件:行号 | 功能一句话 | 移植状态 | 优先级 |
|---|---|---|---|---|---|
| E1 | AutoUpdate | features/AutoUpdate.kt L1-288 | 客户端自动更新 | **缺失**（桌面） | P2 |
| E2 | GithubAcceleration | features/GithubAcceleration.kt L1-249 | GH 镜像加速 | **缺失**（桌面网络） | P2 |
| E3 | PingService | features/PingService.kt L1-85 | 服务器 ping | **缺失**（多人） | P2 |
| E4 | ProtocolMap | features/ProtocolMap.kt L1-95 | v146 协议兼容映射 | **缺失**（多人） | P2 |
| E5 | InternalMods | features/InternalMods.java L1-55 | 内置模组 | **缺失** | P2 |
| E6 | MetricCollector | features/MetricCollector.kt L1-160 | 匿名指标采集 | **缺失** | P2 |

### F. 资源/杂项

| # | 项 | 原版位置 | 移植状态 | 缺失明细 | 优先级 |
|---|---|---|---|---|---|
| F1 | 文案 bundle | assets/bundles/bundle-mdtx*.properties（463 行 zh）+ bundles/UiTextBundle*.kt | **部分**（mdtx-bundle.ts 188 行子集） | 移植模块用到的键已带；stat/marker/rules/editor 等未涉及模块的键暂缓 | P2 |
| F2 | UI 相关 patch | 0022-Settings、0031-minimap、0035-HudFragment、0046/0064-logic、0060-WaveInfoDialog、0070-CommitsTable、0078-scoreboard | 部分（0031/0060 已并入对应模块） | 0022 设置分类 = §3 P0；其余随模块 | P2 |
| F3 | loader/*（4 文件）+ tools/PacketSync.kt | src/mindustryX/loader/ | **N/A**（桌面加载器/开发工具） | — | — |

---

## 3. 设置项专项（用户点名"没有移植设置"的基础）

### 3.1 存储机制对比

| | 原版 MindustryX | 本移植 |
|---|---|---|
| 存储后端 | **Arc `Core.settings`**（arc-core Settings 类；桌面写 `settings.bin`） | localStorage 单 JSON blob（arc/settings.ts，键 `arc-settings`） |
| 读写路径 | `SettingsV2.ArcSetting`（SettingsV2.kt L88-112）惰性 `Core.settings.get(key, default)` / `put(key, value)` / null→remove | settings.ts Pref 基类 → appSettings().getBool/getInt/putBool/putInt（同键名） |
| 键名 | **字面键名**（如 `damagePopup.enable`、`entityRender.unitHide`、`gameUI.overlayButton`、`arcExtra.radarMode`、`overlayUI.<窗口名>`） | **与上游同键名**（W22-M4 对齐过）；W20/W21 旧 `mdtx.*` 键经 addFallbackName 迁移（settings.ts L79-99，复刻 kt L182-209） |
| 设置 UI 入口 | ① 原版设置菜单 "MindustryX" 分类（Settings.java L10-36 → SettingsV2.buildSettingsTable）② quickTool 齿轮 Dialog（NewToolTable.kt L82-99）③ 窗口齿轮浮板（OverlayUI.kt L340-347） | **只有 ②③**（tooltable.ts showMindustryXSettings + overlayui.ts showWindowSettings）；**① 缺失**（dialogs.ts 属他人文件 → handover 清单） |
| 键位 | BindingExt.kt 自定义键位（bundle keybind.*，7+ 个，Z=overlayUI） | 硬编码 Z（不可配置） |

### 3.2 全部设置项与默认值（settingV2.*，键名=存储键；✅=已移植，❌=缺失）

**damagePopup 血量跳字**（DamagePopup.java L41-45）
| 键 | 类型 | 上游默认 | 移植 | 备注 |
|---|---|---|---|---|
| damagePopup.enable | Check | false | ✅(端口默认 true) | |
| damagePopup.playerOnly | Check | **true** | ❌ | |
| damagePopup.showHeal | Check | false | ✅(端口 true) | |
| damagePopup.minHealth | Slider 0-4000 step50 | 600 | ✅(端口 0) | label `v+"[red]HP"` |

**entityRender 实体渲染**（RenderExt.java L60-65）
| 键 | 类型 | 上游默认 | 移植 |
|---|---|---|---|
| entityRender.unitHide | Check | false | ✅ |
| entityRender.unitHideExcludePlayers | Check | true | ✅ |
| entityRender.unitHideMinHealth | Slider 0-4000 step50 | 0 | ✅ |
| entityRender.noBulletShow | Check | false | ✅ |
| entityRender.payloadPreview | Check | false | ❌（PayloadDropHint 未移植） |

**gameUI 游戏界面**（RenderExt.java L67-70 + OverlayUI.kt L451 + VarsX + 各 patch）
| 键 | 类型 | 上游默认 | 移植 |
|---|---|---|---|
| gameUI.spawnerWaveDisplay | Check | true | ✅ |
| gameUI.transportScan | Check | false | ❌（NewTransferScanMode 未移植） |
| gameUI.mouseInfo | Check | false | ✅(端口 true) |
| gameUI.menuFloatText | Check | true | ❌（MenuFloatLabel） |
| gameUI.announceRtsTake | Check | true | ❌（多人 RTS） |
| gameUI.deadOverlay | Check | false | ❌（patch0026，观战界面） |
| gameUI.invertMapClick | Check | false | ❌（Minimap.java，handover） |
| gameUI.itemSelectionHeight | Slider 4-12 | 4 | ❌（建筑选择框行数） |
| gameUI.itemSelectionWidth | Slider 4-12 | 4 | ❌ |
| gameUI.researchViewer | Check | false | ❌（patch0013） |
| gameUI.extendedCommandTable | Check | true | ❌（RTS 扩展按钮） |
| gameUI.overlayButton | Check | true | ✅ |

**无前缀平铺键**（VarsX.kt L62-114 + 各文件）
| 键 | 类型 | 上游默认 | 移植 |
|---|---|---|---|
| additionInventoryColumns | Slider 0-12 | 0 | ❌ |
| minimapSize | Slider 40-400 step10 | 140 | ❌ |
| staticShieldsBorder | Check | false | ❌（patch0017） |
| allUnlocked | Check | false | ❌（解禁） |
| noPlayerHitBox | Check | false | ❌（patch0043） |
| arcTurretPlaceCheck | Check | false | ❌（炮台禁建范围） |
| arcTurretPlacementItem | Check | false | ❌（炮台弹药射程） |
| maxSchematicSize | Slider 64-257 | 32(=Vars 值) | ❌ |
| autoSelectSchematic | Check | false | ❌ |
| replayRecord | Check | false | ❌（多人回放） |
| collectMetrics | Check | true | ❌ |
| worldCreator | Check | false | ❌（创世神，LogicExt） |
| terrainSchematic | Check | false | ❌（地形蓝图） |

**block 建筑相关**（RenderExt.java L73-81 + ArcOld）
| 键 | 类型 | 上游默认 | 移植 |
|---|---|---|---|
| block.healthBarMinHealth | Slider 0-4000 step50 | 0 | ✅ |
| block.renderLevel | Choose 3 值 | 2 | ✅ |
| block.arcChoiceUiIcon | Check | false | ❌ |
| block.hiddenItemTransparency | Slider 0-100 step2 | 0 | ❌ |
| block.overdriveZoneTransparency | Slider 0-100 step2 | 0 | ❌ |
| block.mendZoneTransparency | Slider 0-100 step2 | 0 | ❌ |
| block.showOtherTeamState | Check | false | ❌ |
| block.editOtherBlock | Check | false | ❌（限单机作弊） |
| block.logicDisplayNoBorder | Check | false | ❌ |
| block.rotateCanvas | Check | false | ❌（patch，画板旋转） |
| block.arcPlacementEffect | Check | false | ❌（ArcOld L29） |

**arcExtra ARC 扩展**（ArcRadar.java L51-54 + ArcOld）
| 键 | 类型 | 上游默认 | 移植 |
|---|---|---|---|
| arcExtra.radarMode | Slider 1-30 | 1 | ✅（W22-M4） |
| arcExtra.radarSize | Slider 0-50 | 0 | ✅（W22-M4） |
| arcExtra.colorizedContent | Check | false | ❌ |
| arcExtra.backgroundPath | Text | "" | ❌ |
| arcExtra.schematicShare | Check | true | ❌（多人） |

**coreItems 队伍资源显示**（NewCoreItemsDisplay.java L53-56，窗口设置）
| 键 | 类型 | 上游默认 | 移植 |
|---|---|---|---|
| coreItems.showItem | Check | true | ✅ |
| coreItems.showUnit | Check | true | ✅ |
| coreItems.showPlan | Check | true | ✅ |
| coreItems.showPower | Check | true | ✅ |

**autoFill 快速装填**（AutoFill.kt L22-25）—— 4 键全部 ❌（cooldown Slider 0-3000 step100 默认 300；minFill Slider 1-20 默认 5；fillStorageBlock/fillDistribution Check false）

**quickButtons 快捷按钮**（NewToolTable.kt L156）—— quickButtons.customButtons（ListData，❌ 多人指令宏）；quickButtons.columns（bundle 有键、**代码无引用**，陈旧键）

**AutoUpdate**（AutoUpdate.kt L62-63 等）—— 4 键全 ❌（showUpdateDialog Check true；useSdl3 Check=isSdl3；ignoreOnce/ignoreUntil）

**githubAcceleration**（GithubAcceleration.kt L92-93 等）—— 5 键全 ❌（enabled Check true；cache Check true；cacheExpire/maxRetries/proxies）

**logicSupport 逻辑辅助器**（ui/LogicSupport.java L31-34）—— 4 键全 ❌（visible Check true；changeSplash Check true；memoryColumns Slider 2-15 默认 10；memoryDecimal Slider 0-8 默认 0）

**debug 特殊设置**（RenderExt.java L71 + patch0038/0054）—— 3 键全 ❌（renderSort、reliableSync、limitUpdate）

**overlayUI.* 窗口数据**（OverlayUI.kt L55 `WindowSetting("overlayUI.<name>")`，12 个窗口自动生成；WindowData：enabled=false/pinned=false/center/size/scale=1）
→ 移植 5 个窗口的 enabled/pinned/center ✅（overlayui.ts L487-508）；**size/scale/吸附约束 ❌**（7 个缺失窗口的开关随之缺）

### 3.3 旧 ARC 设置（ArcOld.java + bundle `setting.*`，ArcOld.addSettings 二级分类 ~35 项）

已移植 **3**：`blockBars`(false)、`blockBars_mend`(false)、`unitHealthBar`(false)（settings.ts L260-268）。
其余 ~32 项 ❌（炮台射程/瞄准线/子弹类型/警告范围、质驱引导线×3、玩家射程×3、单位 RTS 命令/移动路径/时间条/携带物品、残血阈值、hoveredTileInfo、arcdrillmode、arcBuildInfo、save_more_map、maxMsgRecorded、arcAlwaysTeamColor、blockdisabled、overrideSkipWave、playerNeedShooting 等；bundle-mdtx.properties `# ARC设置` 段 L330-360）。

### 3.4 键位（BindingExt.kt + patch 键）

mdtx 6 键（arcDetail 雷达、arcScanMode 扫描详情、oreAdsorption 矿物吸附、showRTSAi、superUnitEffect、overlayUI=Z）+ patch 7 键（point 标记、lockonLastMark、toggle_block_render、toggle_unit、focusLogicController、placeRouterReplacement=shiftLeft）→ 移植仅 1（Z 硬编码）+ shiftLeft 行为（shiftreplace.ts）。

### 3.5 计数

| 类别 | 上游键数 | 已移植 | 覆盖率 |
|---|---|---|---|
| settingV2.*（含窗口数据） | 89 | 21 | 24% |
| 旧 ARC setting.* | ~35 | 3 | 9% |
| 键位 | 13 | 2（Z/shift 行为，均硬编码） | 15% |
| **合计** | **~137** | **26** | **~19%** |

---

## 4. 原版文件行号索引（M4b 直接引用）

- 窗口注册：`UIExtKt.kt L20-70`；窗口管理：`OverlayUI.kt` L43-53 WindowData / L55-126 WindowSetting.UI / L128-246 Window+监听 / L248-320 act/updateData / L322-392 rebuild / L394-443 dragResize+scale / L446-466 PreferAnyWidth+根 group / L466-541 bg/tips/toggle/约束线层 / L544-565 吸附动态源 / L568-598 rectForElements/register/init/toggle
- 设置框架：`SettingsV2.kt` L44-59 MemoryStore / L61-86 Computed / L88-112 ArcSetting / L114-128 UBJsonMapped / L130-132 UIBuilder / L135-145 PersistentProvider / L147-155 帮助/重置按钮 / L157-215 Data / L217-219 ListData / L221-247 CheckPref / L249-282 SliderPref / L285-289 ChoosePref / L291-320 TextPref / L322-329 ALL/lateInit / L331-344 CategoryUI / L346-386 buildSettingsTable / L388-416 bindQuickSettings
- 设置菜单入口：`Settings.java L10-36`；`SettingsV2` 数据源各 feature 文件（§3.2 各表标注）
- quickTool：`NewToolTable.kt` L31-104 网格+按钮 / L106-113 button/toggle 辅助 / L114-130 CustomButton / L132-153 旧数据迁移 / L155-200 customButtons UI / L203-243 矿物统计 / L246-312 UI 图标大全
- mappingTool：`AdvanceToolTable.kt` L34-142（L45 警告行 / L47-73 单位 / L75-87 队伍 / L89-111 建筑 / L113-129 规则 / L131-132 沙漏）
- teamsStats：`TeamsStatDisplay.kt` L27-203 + `Format.kt` L13-61
- coreItems：`NewCoreItemsDisplay.java` L37-315（L53-56 预置 / L99-126 setup / L130-160 power / L170-239 items / L241-256 units / L258-310 plans）
- waveInfo：`WaveInfoDisplay.java L20-133` + `ArcWaveSpawner.java L19-181` + patch0060
- 其余见 §2 各行"原版文件:行号"列。

## 5. M4b 建议工作清单（按优先级，仅供主控排期）

**P0（用户点名）**
1. 设置入口：原版设置菜单 MindustryX 分类（Settings.java → 优先做 mdtx 层可注入版；dialogs.ts handover 并列记录）
2. 设置项补全（低风险纯数据项先行）：damagePopup.playerOnly、gameUI.invertMapClick、gameUI.itemSelectionHeight/Width、arcTurretPlaceCheck/PlacementItem、staticShieldsBorder、allUnlocked、minimapSize、additionInventoryColumns、maxSchematicSize、autoSelectSchematic、block.* 透明度三件套、logicDisplayNoBorder、debug.renderSort（渲染排序）
3. quickTool 按钮补全（单机可做子集）：扫（transportScan 需 C8）、小地图开关（需 hud.ts）、移除逻辑锁定、信息板全显示、矿物统计（L203-243 独立可移植）、特效大全、UI 图标大全
4. mappingTool 按钮补全：创世神/解禁/地形蓝图/瞬间完成（需 C13 LogicExt）、+更多队伍（D2 54 行小件）、克隆（Payload IO）、地图信息/规则编辑器（需 editor.build()）、单位工厂-X（D1 877 行，最大件，建议独立任务）

**P1（用户点名）**：teamsStats 收尾 —— 补写 W22-M4-PROGRESS.md、验收（拖动/加队伍/乘数行/开关持久化）。

**P2（建议代表性抽样）**：OverlayUI resize/scale/吸附（A1+A8，影响所有窗口手感）、controlGroup（B9 单机 RTS）、payloadPreview（C11）、NewTransferScanMode（C8）、AutoFill（C12）、LogicSupport（C14）。网络/桌面系（E 组）与多人窗口（B10-B12、D4/D6）在单人 Web 版中建议永久豁免并文档化。

---

*产出代理：W22-M4a（纯调研）。本文档无代码改动；`bun run lint` 未运行（未触碰代码，无必要）。*
