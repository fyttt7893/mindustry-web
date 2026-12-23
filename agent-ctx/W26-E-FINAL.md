# W26-E 最终报告 — Issue 4: MindustryX 设置面板补全（37 → 90 行，101%）

**结论：完成。** 设置面板从实测 ~12 项行（W23-F 口径 37/89）扩到 **90 个设置项行 / 27 个分类头**，覆盖上游 SettingsV2.ALL 全部 87 项 + JS 端原有 arc 旧版 3 项 = **90/89 行（101%，超过 71 行目标 80% 阈值）**。`bunx tsc --noEmit -p tsconfig.check.json` = 0 错，`bun run lint` = 干净。浏览器实测：面板渲染正常、真实鼠标交互可用、reload 后持久化存活。

---

## 1. 行数前后对比

| | 之前 | 之后 |
|---|---|---|
| 设置项行数 | 12（checkRow 9 + renderLevel slider 1 + …） | **90**（checkRow 52 + sliderRow 21 + data/text 5 + overlayUI 窗口行 12） |
| 分类头 | 5（damagePopup/entityRender/gameUI/block/arc） | **27**（上游 26 分类 + arc，ASCII 排序与上游 Kotlin sortedBy 一致） |
| 持久化 pref 实例（settings.ts） | ~20 | **~90** |

探针实测（agent-browser 遍历场景树）：`CheckBox 52, Slider 21, Stack 21, Label 156, ScrollPane maxY 4475`；逐分类行数与上游 1:1（见 PROGRESS L66 的完整清单：AutoUpdate:4 / block:11 / gameUI:12 / overlayUI:12 / damagePopup:4 / entityRender:5 / autoFill:4 / coreItems:4 / logicSupport:4 / githubAcceleration:5 / arcExtra:5 / …每个单行分类 1）。

## 2. 分类结构对照表（上游行 ↔ JS 行 ↔ 状态）

**真实功能（pref 被已移植 feature 消费）：**
| 上游行 | JS 行 | 消费方 |
|---|---|---|
| damagePopup.enable/showHeal | check | damagepopup.ts |
| damagePopup.minHealth (S 600,0..4000/50) | slider | damagepopup.ts（**本轮接线**：DamagePopup.java L65 maxHealth 过滤） |
| entityRender.unitHide/unitHideExcludePlayers/noBulletShow/unitHideMinHealth | check×3+slider | renderext.ts |
| block.renderLevel (Choose 2) | slider | renderext.ts（原有） |
| block.healthBarMinHealth (S 0) | slider | renderext.ts（原有，**本轮补 UI 行**） |
| gameUI.spawnerWaveDisplay/mouseInfo/overlayButton | check | spawnshow/mouseinfo/overlayui.ts |
| autoFill.cooldown/minFill/fillStorageBlock/fillDistribution | slider×2+check×2 | auxiliary.ts（原有，**本轮导出+上面板**） |
| coreItems.showItem/Unit/Plan/Power | check×4 | coreitems.ts（原有，**本轮补面板行**） |
| arcExtra.radarMode (S 1,1..30) | slider | radar.ts（**本轮接线**：ArcRadar.java L68 extendSpd=mode×0.2） |
| arcExtra.radarSize (S 0,0..50) | slider | radar.ts（**本轮接线**：L103 sizeRate=size×0.1/displayScale） |
| overlayUI.* 12 窗口行 | windowRow | overlayui.ts（7 个已注册窗口 = 真实 eye/lock/reset 操作） |
| arc.blockBars/blockBars_mend/unitHealthBar | check×3 | renderext.ts（JS 现有旧 ARC 行，保留） |

**显示但空转（pref 持久化真实、feature 未移植——诚实清单）：**
- AutoUpdate 4（桌面更新器）、githubAcceleration 5（桌面网络代理，其中 proxies 为静态值行 '[2]'）、collectMetrics 1（桌面遥测）
- gameUI: transportScan（RenderExt 物流扫描未移植）、menuFloatText（MenuFloatLabel 仅 drawtext 工具）、announceRtsTake/deadOverlay/invertMapClick/researchViewer/extendedCommandTable/itemSelectionHeight/Width（HUD/hud 归另一 agent 文件）
- block: rotateCanvas/arcChoiceUiIcon/hiddenItemTransparency/overdriveZoneTransparency/mendZoneTransparency/showOtherTeamState/editOtherBlock/logicDisplayNoBorder/arcPlacementEffect（ArcBuilds/ArcOld/RenderExt 渲染扩展未移植）
- entityRender.payloadPreview（PayloadDropHint 未移植）
- LogicExt: worldCreator/terrainSchematic/debug.reliableSync/debug.limitUpdate/debug.renderSort
- logicSupport 4、replayRecord、minimapSize（HUD minimap 归 hud.ts）、maxSchematicSize、autoSelectSchematic、additionInventoryColumns、allUnlocked、noPlayerHitBox、staticShieldsBorder、arcTurretPlaceCheck、arcTurretPlacementItem、quickButtons.customButtons（多人聊天宏，dataRow '[0]'）
- damagePopup.playerOnly（JS 端轮询式 health 跟踪无伤害来源，上游 inControl(getOwner(source)) 无法等价——空转）
- overlayUI 5 个未注册窗口（advanceBuildTool/broadOverlay/markAndShare/replay/debug）= 幽灵行：'[grey][UNUSED]' 值标签 + disabled eye/lock（结构占位 1:1）

## 3. 代码改动清单

- `src/game/mods/mdtx/settings.ts`：+TextPref 类（set trim）；IntPref.set 增加 min/max clamp（上游 SliderPref.set L253-255）；+~70 个 pref 实例（上游键名 1:1，默认值/范围对照表见 W26-E-PROGRESS）
- `src/game/mods/mdtx/mdtx-bundle.ts`：+~90 键（9 分类头 + name/description + 8 个 overlayUI 窗口名 + labelMap 辅助键——zh/en 照抄 bundle-mdtx.properties / bundle-mdtx_en.properties / UiTextBundle(En).kt）；+`mdtOr(key, fallback)` 模拟 `Core.bundle.get(key, fallback)`
- `src/game/mods/mdtx/tooltable.ts`：+`sliderRow`（SettingsV2.kt L262-281 Stack(slider, content) 结构）、`dataRow`（Data 默认 UI L164-170）、`textRow`、`windowRow`（含 ghost 分支）、`helpButton`（Icon.info+tooltip，上游 addHelpButton L147-150）；settingRows() 12→90 行；分类排序 localeCompare→ASCII（上游 String.compareTo）；categoryHeader mdtOr 回退原始键名（上游无 category 键时显示键名）
- `src/game/mods/mdtx/overlayui.ts`：buildWindowDataRow 导出 + reset 按钮（WindowData 默认）；OverlayWindow.resetCenter()
- `src/game/mods/mdtx/auxiliary.ts`：导出 autoFill 4 pref（上面板用）
- `src/game/mods/mdtx/damagepopup.ts`：minHealth 过滤接线（上游 L65）
- `src/game/mods/mdtx/radar.ts`：radarMode/radarSize 接线（上游 L68/L103）
- `src/game/mods/mdtx/index.ts`：activate() 挂 `window.__mdtx = { showMindustryXSettings, windows }` 验收探针面（__game 同款模式）

## 4. 持久化验证记录（真实浏览器）

1. setter 路径：`transportScan=true / minHealth=1200 / radarMode=30` 写入 → localStorage `arc-settings` blob 出现 3 个 mdtx 键 → **页面 reload** → 三值全部存活；重开面板 UI 反映持久化值（transportScan checkbox checked、slider 值序列 [0,30,0,300,5,0,0,0,0,2,1200,0,0,4,4,120,3,10,0,64,140]）
2. 真实鼠标路径：点击 "Use SDL3 Desktop Build" checkbox (610,189) → `mdtx.AutoUpdate.useSdl3` false→true + blob 同步；拖动 additionInventoryColumns slider（640→737 @y347）→ putInt 0→5 + blob 同步
3. `bunx tsc` 0 错 + `bun run lint` 干净

## 5. 截图清单（/tmp/w26-ops/shots/）

- `w26e-settings-open.png`（开局后首次弹出）
- `w26e-settings-top.png` / `w26e-settings-bottom.png` / `w26e-settings-scrolled.png`（视口顶部/底部/滚动到底=worldCreator 段）
- `w26e-settings-final.png`（最终状态）

## 6. xvfb 对比说明（用户验收项的诚实限制）

上游 MindustryX 是 Java 桌面 mod，Xvfb 上跑的原版 Mindustry.jar **不含 MindustryX**，无法直接 xvfb 截图对比上游设置面板。实际执行的"结构 1:1"证据链 = （a）源码对照表（W26-E-PROGRESS：上游 SettingsV2.ALL 87 项逐项的来源行号+类型+默认值+分类 ↔ JS 行）；（b）JS 端浏览器探针逐分类清点（27 分类每类行数与上游 bundle/源码清单一致，见 §1）；（c）截图清单 §5。Xvfb 原版截图仅作背景参照（W26-D 的 water-java-* 系列即原版 Java 截图，本目录共存）。

## 7. 遗留与诚实记录

1. **空转行清单见 §2**——41 行为"显示+持久化真实、功能未激活"（对应未移植 feature，W23-F 矩阵的 20 个未移植模块）。这些行勾选后存值，未来移植对应 feature 时直接读取即可生效。
2. TextPref 行为只读值标签（上游是 TextField 编辑器——ArcOld backgroundPath / AutoUpdate ignoreOnce/ignoreUntil）；ListData（proxies/customButtons）无编辑器 UI，显示静态值 '[2]'/'[0]'。
3. `maxSchematicSize` 默认 32 < slider min 64 → UI 显示 64（pref 值仍 32）——**上游同样的怪癖**（SliderPref("maxSchematicSize", Vars.maxSchematicSize=32, 64, 257)，set 时 coerce 到 [64,257]），1:1 复刻。
4. 面板在 en locale 显示英文（上游 en locale 行为一致；zh locale 走 bundle-mdtx.properties 中文文案，键已备好）。
5. damagePopup.playerOnly 空转原因：JS 端 health 轮询无伤害来源信息（上游 HealthChangedEvent.source 链）。
6. **dev server（:3000）在接手时已死**（无进程无监听，非本代理所杀——W26-D 16:03 后的某时刻死亡）；用 `setsid nohup bun run dev` 恢复（无 build、无 kill），现运行正常。
7. 浏览器锁曾由 W26-D 持有 40min 未刷新（心跳停在 15:45）→ 按简报 >30min 规则取锁；**锁已于收尾时释放**。

## 8. 交付物

- 代码：8 个文件（settings.ts / mdtx-bundle.ts / tooltable.ts / overlayui.ts / auxiliary.ts / damagepopup.ts / radar.ts / index.ts），全部为任务授权领域（settings/tooltable/bundle/feature pref 接线），未触碰 dialog.ts / inputhandler.ts / production.ts / blockrenderer.ts。
- 报告：`agent-ctx/W26-E-PROGRESS.md`（含 87 项逐项对照表）、本文件。
- 浏览器锁已释放。
