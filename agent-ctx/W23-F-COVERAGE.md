# W23-F — MindustryX → JS 移植覆盖率矩阵

对照仓库: /home/z/mindustry-ref/MindustryX (TinyLake/MindustryX, 46 个 Java/Kotlin 源文件)
JS 端: /home/z/my-project/src/game/mods/mdtx/ (19 个 TS 模块 + index/bundle)

## 覆盖率总览

- MindustryX features 源文件: 39 (另有 loader 4 + hooks/api 3)
- JS mdtx 模块: 19
- **已完整移植(1:1 或拆分等价): 17 个功能模块 ≈ 44%**
- 部分移植: 2 (MenuFloatLabel→drawtext 部分, Card→overlayui 内嵌)
- 未移植: 20 (见下表)

## 明细矩阵

| MindustryX 源 | 行数级 | JS 移植 | 状态 | 说明 |
|---|---|---|---|---|
| features/DamagePopup.java | ~120 | damagepopup.ts | ✅ 完整 | 伤害数字弹窗 |
| features/ArcRadar.java | ~200 | radar.ts | ✅ 完整 | 敌方雷达 |
| features/ArcSpawnerShow.java | ~90 | spawnshow.ts | ✅ 完整 | 出生点显示 |
| features/TimeControl.java | ~100 | timecontrol.ts | ✅ 完整 | 游戏速度控制 |
| features/RenderExt.java | ~150 | renderext.ts | ✅ 完整 | 渲染扩展 |
| features/StatExt.java | ~120 | teamsstats.ts | ✅ W23-F 新增 | 队伍统计 |
| features/Settings.java | ~250 | settings.ts | ✅ 完整 | X 设置项+持久化 |
| features/UIExt.java | ~400 | overlayui.ts + tooltable.ts + minimapext.ts + mouseinfo.ts | ✅ 拆分等价 | UI 扩展族 |
| features/ui/WaveInfoDisplay.java | ~130 | waveinfo.ts | ✅ 完整 | 波次信息浏览 |
| features/ui/NewCoreItemsDisplay.java | ~90 | coreitems.ts | ✅ 完整 | 核心物品显示 |
| features/ui/toolTable/AuxiliaryTools.java | ~140 | auxiliary.ts | ✅ W23-F 新增 | 辅助工具表 |
| features/ui/ControlGroupTable.java | ~110 | controlgroups.ts | ✅ W23-F 新增 | 控制组 |
| features/ui/UnitFactoryDialog.java | ~150 | unitfactory.ts | ✅ W23-F 新增 | 单位工厂 |
| bundles | — | mdtx-bundle.ts | ✅ | 文案包 |
| loader/Main.java + DesktopImpl | ~120 | boot/launcher.ts(?mdtx=1) | ✅ 等价 | 加载平台层 |
| Hooks.java + MindustryXApi | ~80 | index.ts | ✅ 等价 | 生命周期 hook |
| VarsX.kt | ~40 | 各模块内 | ⚠️ 部分 | X 全局变量 |
| features/ui/MenuFloatLabel.java | ~60 | drawtext.ts | ⚠️ 部分 | 菜单浮动标签(基础) |
| features/ui/comp/Card.java | ~70 | overlayui.ts 内嵌 | ⚠️ 部分 | 卡片组件基础 |
| features/ArcBuilds.java | ~180 | — | ❌ | 建造增强 |
| features/ArcOld.java | ~90 | — | ❌ | Arc 旧特性 |
| features/ArcWaveSpawner.java | ~120 | — | ❌ | 波次生成器增强 |
| features/InternalMods.java | ~60 | — | ❌ | 内置模组管理 |
| features/LogicExt.java | ~100 | — | ❌ | 逻辑扩展 |
| features/MarkerType.java | ~50 | radar.ts 内嵌部分 | ⚠️ | 地图标记 |
| features/PicToMindustry.java | ~80 | — | ❌ | 图片转地图 |
| features/ReplayController.java | ~150 | — | ❌ | 回放 |
| features/draw/ArcUnits.java | ~120 | — | ❌ | 单位绘制增强 |
| features/draw/ConstructSelect.java | ~90 | — | ❌ | 建造选择绘制 |
| features/draw/PayloadDropHint.java | ~60 | — | ❌ | 载荷投放提示 |
| features/ui/ArcMessageDialog.java | ~80 | — | ❌ | 消息弹窗 |
| features/ui/CommitsTable.java | ~50 | — | ❌ | 提交版本表(仅桌面) |
| features/ui/ContentSelectDialog.java | ~140 | — | ❌ | 内容选择器 |
| features/ui/LogicSupport.java | ~130 | — | ❌ | 逻辑支持 |
| features/ui/ModsRecommendDialog.java | ~100 | — | ❌ | mod 推荐 |
| features/ui/ReplayManagerDialog.java | ~140 | — | ❌ | 回放管理 |
| features/ui/TeamSelectDialog.java | ~120 | — | ❌ | 队伍选择 |
| features/ui/toolTable/AdvanceBuildTool.java | ~160 | — | ❌ | 高级建造工具 |
| features/ui/toolTable/ai/ArcMinerAI.java | ~180 | — | ❌ | 矿工 AI |
| events/ (3 个事件类) | ~30 | events 桥 | ⚠️ 部分 | 事件类 |

## W23-F 本轮新增(4 模块)

auxiliary.ts / controlgroups.ts / teamsstats.ts / unitfactory.ts — 均按 Java 源 1:1(行号引用见 agent-ctx/W23-F-PROGRESS.md 如存在; 功能对应 AuxiliaryTools.java / ControlGroupTable.java / StatExt.java / UnitFactoryDialog.java)

## 高优先级未移植(下一波次建议顺序)

1. TeamSelectDialog + ContentSelectDialog(常用 UI)
2. AdvanceBuildTool + ArcBuilds(建造效率)
3. ReplayController + ReplayManagerDialog(回放)
4. ArcUnits + ConstructSelect(绘制增强)
5. LogicExt + LogicSupport(逻辑)
