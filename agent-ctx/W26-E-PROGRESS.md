# W26-E 进度 — Issue 4: MindustryX 设置面板补全（37 → ≥71 行）

## 轮次预算: P1 ≤ 80 轮

## 上游 SettingsV2.ALL 对照表（SettingsV2.kt + 各 feature 源码逐项核对）

来源（行号）: SettingsV2.kt L221-289 (CheckPref/SliderPref/ChoosePref/TextPref),
RenderExt.java L60-81, DamagePopup.java L41-45, LogicExt.java L26-35, ArcOld.java L32-35,
AutoFill.kt L22-25, VarsX.kt L63-114, ArcRadar.java L51-54, LogicSupport.java L31-34,
ReplayController.java L32, MetricCollector.kt L20, MenuFloatLabel.java L12,
OverlayUI.kt L55+L234 (WindowSetting × 12), AutoUpdate.kt L62-65, GithubAcceleration.kt L92-97,
NewCoreItemsDisplay.java L53-56, NewToolTable.kt L156 (quickButtons.customButtons),
bundle-mdtx.properties L63-196 (name/category 文案), bundle-mdtx_en.properties L63-196。

上游 87 项 / 26 分类（category 排序后顺序）：

| category | 行数 | 项 (类型/默认) | JS 状态 |
|---|---|---|---|
| AutoUpdate | 4 | showUpdateDialog(C,1) useSdl3(C,0) ignoreOnce(S,"") ignoreUntil(S,"") | 新增·空转(桌面更新器) |
| additionInventoryColumns | 1 | Slider(0,0..12) | 新增·空转(物品栏宽度=vanilla UI) |
| allUnlocked | 1 | C(0) | 新增·空转 |
| arcExtra | 5 | colorizedContent(C,0) backgroundPath(S,"") radarMode(S,1,1..30) radarSize(S,0,0..50) schematicShare(C,1) | 新增·radarMode/radarSize 真实接线 radar.ts；其余空转 |
| arcTurretPlaceCheck | 1 | C(0) | 新增·空转(ArcBuilds 未移植) |
| arcTurretPlacementItem | 1 | C(0) | 新增·空转 |
| autoFill | 4 | cooldown(S,300,0..3000/100) minFill(S,5,1..20/1) fillStorageBlock(C,0) fillDistribution(C,0) | auxiliary.ts 已有 4 pref → 导出+面板行(真实) |
| autoSelectSchematic | 1 | C(0) | 新增·空转 |
| block | 11 | rotateCanvas arcChoiceUiIcon hiddenItemTransparency(S,0,0..100/2) overdriveZoneTransparency(S) mendZoneTransparency(S) healthBarMinHealth(S,0,0..4000/50) renderLevel(Choose,2) showOtherTeamState editOtherBlock logicDisplayNoBorder arcPlacementEffect | renderLevel/healthBarMinHealth 已有真实；其余 9 新增空转 |
| collectMetrics | 1 | C(1) | 新增·空转(桌面遥测) |
| coreItems | 4 | showItem/showUnit/showPlan/showPower(C,1) | 已有 pref+coreitems.ts 真实 → 补 4 面板行 |
| damagePopup | 4 | enable(C,0) playerOnly(C,1) showHeal(C,0) minHealth(S,600,0..4000/50) | enable/showHeal 已有；playerOnly 空转(轮询无伤害来源)；minHealth 真实接线 damagepopup.ts |
| debug | 3 | reliableSync(C,0) limitUpdate(S,0,0..100) renderSort(C,0) | 新增·空转 |
| entityRender | 5 | noBulletShow payloadPreview unitHide unitHideExcludePlayers(1) unitHideMinHealth(S,0,0..4000/50) | 前 4 已有+新增 payloadPreview 空转 + unitHideMinHealth 补面板行(真实) |
| gameUI | 12 | spawnerWaveDisplay(1) transportScan mouseInfo menuFloatText(1) announceRtsTake(1) deadOverlay invertMapClick itemSelectionHeight(S,4,4..12) itemSelectionWidth(S,4,4..12) researchViewer extendedCommandTable(1) overlayButton(1) | spawnerWaveDisplay/mouseInfo/overlayButton 已有真实; menuFloatText 空转; 其余 8 新增空转 |
| githubAcceleration | 5 | enabled(C,1) cache(C,1) cacheExpire(S,120,10..1440/10) maxRetries(S,3,1..8) proxies(List) | 新增·空转(网络代理桌面) |
| logicSupport | 4 | visible(C,1) changeSplash(C,1) memoryColumns(S,10,2..15) memoryDecimal(S,0,0..8) | 新增·空转 |
| maxSchematicSize | 1 | S(32,64..257, label 257=无限制) | 新增·空转 |
| minimapSize | 1 | S(140,40..400/10) | 新增·空转(HUD minimap 是另一 agent 文件) |
| noPlayerHitBox | 1 | C(0) | 新增·空转 |
| overlayUI | 12 | WindowSetting × 12 (debug auxiliaryTools quickTool mappingTool advanceBuildTool teamsStats coreItems waveInfo controlGroup broadOverlay markAndShare replay) | 已注册 7 窗口=真实行; 5 未移植(advanceBuildTool/broadOverlay/markAndShare/replay/debug)=幽灵行([UNUSED] 值+disabled eye/lock) |
| quickButtons | 1 | customButtons(List) | 新增·空转 dataRow(值显示) |
| replayRecord | 1 | C(0) | 新增·空转 |
| staticShieldsBorder | 1 | C(0) | 新增·空转 |
| terrainSchematic | 1 | C(0) | 新增·空转 |
| worldCreator | 1 | C(0) | 新增·空转 |
| arc (JS 现有, 旧 ARC 设置) | 3 | blockBars blockBars_mend unitHealthBar | 已有·真实(renderext.ts) |

合计 = 87 上游项 + 3 arc = **90 行**（目标 ≥71 = 80%+；含 26 上游分类头 + arc 头）。

## 时间线

- [15:52] 读取 W26-BRIEF/W23-F-COVERAGE/SettingsV2.kt/settings.ts/tooltable.ts/mdtx-bundle.ts/上游全部 pref 定义 + zh/en bundle 文案 → 完成上表
- [15:55] 浏览器锁 = W26-D (mtime 33min > 30min 阈值) → 先静态编码
- [16:05] 静态编码完成：
  - `settings.ts`：新增 TextPref 类（TextPref.set trim）+ IntPref.set 增加 min/max clamp（上游 SliderPref.set L253-255）+ ~70 个新 pref 实例（上游键名 1:1，`mdtx.` 前缀沿用端口惯例，默认值/范围全对照表）
  - `mdtx-bundle.ts`：新增 ~75 键（9 个分类头 + 60 个 name/description 行 + 8 个 overlayUI 窗口名 + 12 个 labelMap 辅助键 + description 12 个），全部 zh/en 照抄 bundle-mdtx.properties/_en.properties；新增 `mdtOr(key, fallback)` 模拟上游 `Core.bundle.get(key, fallback)` 回退
  - `tooltable.ts`：新增 `sliderRow`（SettingsV2.kt L262-281 Stack(slider,content) 结构 1:1）、`dataRow`（Data 默认 UI L164-170）、`textRow`、`windowRow`（OverlayUI WindowSetting L69-125 + 未移植窗口的 ghost 行）、`helpButton`（Icon.info + tooltip）；`settingRows()` 从 12 行扩到 **90 行**；分类排序改为 ASCII（上游 Kotlin String.compareTo）；categoryHeader 回退键名
  - `overlayui.ts`：`buildWindowDataRow` 导出 + reset 按钮（WindowData 默认）；`OverlayWindow.resetCenter()`
  - `auxiliary.ts`：导出 autoFill 4 个 pref
  - `damagepopup.ts`：damagePopup.minHealth slider 真实接线（DamagePopup.java L65 maxHealth 过滤）
  - `radar.ts`：arcExtra.radarMode（L68 extendSpd = mode*0.2）+ arcExtra.radarSize（L103 sizeRate）真实接线
- [16:12] `bunx tsc --noEmit -p tsconfig.check.json` = **0 错**；`bun run lint` = 干净
- [16:16] W26-D 锁 mtime 仍 15:36（40min），心跳停在 15:45 — 继续静态收尾，稍后取锁
- [16:17] 发现 dev server（:3000）已死（无进程/无监听——非本代理所杀，接手时即死）→ `setsid nohup bun run dev` 恢复（未做 build，未 kill 任何进程）；HTTP 200 恢复
- [16:22] 加 `window.__mdtx` 验收探针面（mdtx/index.ts activate() 挂 showMindustryXSettings + windows——__game 同款模式）；tsc 0 错
- [16:22] 取锁（W26-D 锁 40min 未刷新 > 30min 规则阈值）；开 ?mdtx=true tab → 开局 → `__mdtx.showMindustryXSettings()` 面板正常弹出
- [16:24] **行数清点（探针遍历场景树）**：CheckBox 52 行 + Slider 21 行（含 block.renderLevel ChoosePref）+ dataRow/textRow 5 行 + overlayUI 窗口行 12 行 = **90 设置项行**；分类头 27 个（26 上游 + arc）；ScrollPane maxY 4475（内容高度）；分类行数逐一与上游 1:1：
  `Update Checker:4, additionInventoryColumns:1, allUnlocked:1, ARC Features:3(arc), ARC-Extended:5, arcTurretPlaceCheck:1, arcTurretPlacementItem:1, Quick Fill:4, autoSelectSchematic:1, Block Settings:11, collectMetrics:1, Team Resource Display:4, Health Popups:4, Special Settings:3, Entity Rendering:5, Game UI:12, GH Acceleration:5, Logic Support:4, maxSchematicSize:1, minimapSize:1, noPlayerHitBox:1, Overlay UI:12, Quick Buttons:1, replayRecord:1, staticShieldsBorder:1, terrainSchematic:1, worldCreator:1`（英文 locale → 英案 en bundle——上游 en locale 同行为）
- [16:25] **持久化验证**：
  - 直接 setter：putBool transportScan=true / putInt minHealth=1200 / putInt radarMode=30 → localStorage `arc-settings` blob 3 个 mdtx 键写入 → **reload 页面 → 三值全部存活** → 重开面板：transportScan checkbox checked=true，slider 值序列 [0,**30**,0,300,5,0,0,0,0,2,**1200**,0,0,4,4,120,3,10,0,64,140]（radarMode 30 + minHealth 1200 位置正确反映持久化值）
  - **真实鼠标交互**：点击 "Use SDL3 Desktop Build" checkbox (610,189) → pref false→true + blob 同步；拖动 additionInventoryColumns slider (640→737, y=347) → putInt 0→5 + blob 同步
- [16:27] 截图：/tmp/w26-ops/shots/w26e-{settings-open,settings-top,settings-bottom,settings-scrolled,settings-final}.png
- [16:28] 收尾：PROGRESS + FINAL + 释放锁
