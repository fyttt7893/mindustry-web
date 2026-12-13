# W22-M4a 进度 — MindustryX 差异矩阵盘点（纯调研重试版，不写代码）

状态: **已完成**（调研+矩阵产出；0 代码改动，lint 无需运行）
日期: 2025-W22
产出: `agent-ctx/W22-M4a-MATRIX.md`（模块矩阵 + 设置项专项表 + 行号索引 + M4b 建议清单）

## 1. 已完成的原版查证（类/文件/行号）

- 原版 `/home/z/mindustry-ref/mindustryx`（git 4b7e510，`src/mindustryX/` 共 12057 行
  Kotlin/Java，58 个文件）；**assets/ 无任何 JS/CSS 注入文件**（仅 bundles/
  sprites-override/mod.hjson/packets.jsonl/recommendMods.json）—— 承 W22-M3 结论：
  MindustryX 是 Kotlin/Arc scene2d 客户端 mod，UI 全走 Arc Table/Dialog。
- 窗口注册清单：`UIExtKt.kt` L20-70（debug/auxiliaryTools/quickTool/mappingTool/
  advanceBuildTool/teamsStats/coreItems/waveInfo/controlGroup/markAndShare/replay）
  + `BroadOverlay.kt` L30（broadOverlay）= **12 个 OverlayUI 窗口**；全部共用
  `OverlayUI.kt` L129-152 DragListener（header 拖动，mobile pointer 0）→ 全部触摸可拖。
- OverlayUI 窗口管理器：`OverlayUI.kt` L42-598（WindowData L43-53 / Window L128-444 /
  resize L154-228 / scale L424-443 / 吸附约束 L277-293、L517-541 / 根 group L458-566 /
  register/init/toggle L581-597）。
- 设置框架：`SettingsV2.kt` L33-417（ArcSetting→Core.settings L88-112；Data/CheckPref/
  SliderPref/ChoosePref/TextPref；buildSettingsTable L346-386；bindQuickSettings L389-416）；
  设置菜单入口 `Settings.java` L10-36（ui.settings 加 "MindustryX" 分类 + ArcOld 分类）；
  VarsX.kt L62-114（13 个跨 feature 预置）；ArcOld.java（旧 ARC 分类）；键位
  `BindingExt.kt` L27-52。
- 设置项全量与默认值：`bundle-mdtx.properties`（463 行，settingV2.* 89 键 + 旧
  setting.* ~35 键 + keybind 13 键）逐条与代码交叉核对（DamagePopup.java L41-45、
  RenderExt.java L60-81、ArcRadar.java L51-54、AutoFill.kt L22-25、LogicSupport.java
  L31-34、AutoUpdate.kt L62-63、GithubAcceleration.kt L92-93、ReplayController.java L32、
  LogicExt.java L27-28、MetricCollector.kt L20、OverlayUI.kt L451、
  NewCoreItemsDisplay.java L53-56、MenuFloatLabel.java L12）。
  注：`quickButtons.columns` 在 bundle 有键但代码无引用（陈旧键，矩阵已标注）。
- 各窗口主体：NewToolTable.kt L31-313（20 个按钮逐个核过）、AdvanceToolTable.kt
  L34-142（16 个按钮逐个核过）、TeamsStatDisplay.kt L27-203 + Format.kt L13-61、
  NewCoreItemsDisplay.java L37-315、WaveInfoDisplay.java L20-133 + ArcWaveSpawner.java
  L19-180、AuxiliaryTools.java L17-127、AdvanceBuildTool.java L28-316、
  ControlGroupTable.java L21-373、ShareFeature.kt L21-385、ReplayWindow.kt L1-238、
  BroadOverlay.kt L11-69、DebugUtil.kt L1-193、AdsorptionSystem.kt L1-157、
  comp/（GridTable L13-76 / Card L15-98 / VirtualTable L15-92 / DragSortListener L14-66）、
  UnitFactoryDialog.java L1-877 等对话框。

## 2. 移植清单查证（src/game/mods/mdtx/，17 文件 4674 行）

读全部 17 个文件头部与实现：index.ts（激活顺序=Hooks/UIExtKt 子集）、overlayui.ts
（622 行：拖动/pin/浮板/面板选择器/Z 键；resize/scale/吸附明确未移植）、tooltable.ts
（506 行：quickTool 9/20 按钮 + mappingTool 9/16 按钮 + SettingsV2 对话框 + bindQuickSettings）、
teamsstats.ts（369 行，W22-M4 完整）、settings.ts（319 行，21 个上游键 + fallback 迁移）、
coreitems.ts、waveinfo.ts、renderext.ts、radar.ts、damagepopup.ts、spawnshow.ts、
timecontrol.ts、mouseinfo.ts、minimapext.ts、shiftreplace.ts、drawtext.ts、mdtx-bundle.ts。

## 3. 核心结论（详见 MATRIX.md）

- 模块矩阵 58 行：**完整 8 / 部分 13 / 缺失 37**；窗口 12→5（缺 7：debug、
  auxiliaryTools、advanceBuildTool、controlGroup、markAndShare、replay、broadOverlay）。
- 设置：上游 ~137 项（settingV2 89 + 旧 ARC ~35 + 键位 13），移植 26 ≈ 19%；
  "没有移植设置"的根 = 原版设置菜单入口（Settings.java）缺失 + 键覆盖率低。
- 优先级：P0=3（quickTool/mappingTool/设置专项）、P1=1（teamsStats 收尾——W22-M4
  代码已完成但进度文件缺失）、P2=54。
- W22-M4 疑似中断残留：teamsstats.ts/tooltable.ts/settings.ts 已含 "W22-M4 completion"
  注释与 SliderPref/bindQuickSettings 实现，但 agent-ctx 无 W22-M4-PROGRESS.md（M4a
  按纯调研处理，未动代码）。

## 4. 未完成/待办（移交 M4b）

- M4b 按 MATRIX.md §5 排期（P0：设置入口+设置项补全+两工具箱按钮补全；P1：teamsStats
  验收+补进度文件；P2：建议抽样 resize/scale/吸附、controlGroup、payloadPreview）。
- 所有"多人/桌面系"模块建议永久豁免并在模块头文档化（矩阵 §5 已列）。

## 验收证据

- 纯调研任务，0 代码改动（遵守"本次只调研不写代码"约束）→ lint 不适用。
- 全部结论带原版文件:行号引用（见 MATRIX.md §2/§3/§4），无脑补项。
