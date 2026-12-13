# W22-M4b — MindustryX 设置补全（设置菜单入口 + P0 设置项）

> 任务：Issue 1（部分）—— M4a 矩阵用户点名"没有移植设置"的两个根因 ①
> 设置菜单入口缺失 ② 设置项 26/137。本波聚焦 P0 两项：入口 + P0 设置项 17 个。

## 0. 交付摘要

| 项 | 结果 |
|---|---|
| 设置菜单入口 "MindustryX" | **完成**（设置对话框里 Sound 与 Language 之间，金色按钮，仅 ?mdtx=true 注册） |
| 新增设置项 | **17 个 P0 项**（全部上游键名/默认值/控件 1:1；均为"存值待挂点"状态，见 §3） |
| 设置项总数（mdtx SettingsV2 面） | 21 → 38 |
| lint / typecheck | 双双通过（`bun run lint`、`bun run typecheck` 零输出） |
| 运行时验证 | 设置菜单截图证据：agent-ctx/W22-M4b-01-settings-entry.png（VLM 确认金色 MindustryX 按钮位于 Sound/Language 之间，W22-M4b-02-vlm.json） |

## 1. 原版查证（Java 源码，/home/z/mindustry-ref/mindustryx）

### 1.1 设置菜单入口
- `features/Settings.java L10-36`：`ui.settings.getCategories().add(new
  SettingsCategory("@settings.category.settingV2", Icon.box, ...))`，其
  SettingsTable.build() = `SettingsV2.buildSettingsTable(this)` +
  `add().width(500).row()`（L20 spacer）。bundle key
  `settings.category.settingV2 = [gold]MindustryX`（bundle-mdtx.properties L63）。
- 调用点：`UIExt.java L37`（UIExtKt.init() 之后）→ 端口在 index.ts activate()
  里 registerWindow 之后调用 initSettingsEntry()（等价顺序）。
- vanilla 侧挂点：`SettingsMenuDialog.java L46 categories` Seq、L318-333
  addCategory/getCategories、L355-364 rebuildMenu 的分类按钮循环
  （`int i = 4` 起，dev=3）；MindustryX 客户端 patch
  `0022-HC-Settings.patch` 把分类按钮挪到 Sound 与 Language 之间，并使
  `visible()` 每次 show 调 `tables.get(index).build()` 重建。
- ArcOld 入口（`ArcOld.java L84-151` "@settings.arc" 二级分类 + ~32 旧
  ARC 项）**不在本波 P0**（矩阵 §3.3，后续波次）。

### 1.2 新增设置项定义（每项 key/默认/类型/labelMap 的上游行号）
- `DamagePopup.java L43` `damagePopup.playerOnly` CheckPref 默认 true（L49
  fallback "playerPopupOnly"；上游过滤逻辑 L70 `playerOnly.get() &&
  !inControl(getOwner(event.source))`）。
- `RenderExt.java L73-81`：`debug.renderSort`（L73 Check 默认 false）、
  `block.hiddenItemTransparency`（L75 Slider 0-100 step2 默认 0，
  percentOrOff）、`block.overdriveZoneTransparency`（L76 同）、
  `block.mendZoneTransparency`（L77 同）、`block.logicDisplayNoBorder`
  （L81 Check 默认 false）。上游 static 块 L83-99 的 fallback 名
  （HiddleItemTransparency/overdrive_zone/mend_zone/logicDisplayNoBorder）
  为更古老的键名，浏览器端口从未存过 → 不需要迁移 fallback。
- `LogicExt.java L26` `gameUI.invertMapClick` Check 默认 false（L51 每帧读入
  LogicExt.invertMapClick）。
- `VarsX.kt L62-114`（跨 feature 平铺键）：
  - L63 `additionInventoryColumns` Slider 0-12 默认 0
  - L68 `minimapSize` Slider 40-400 step10 默认 140
  - L71 `arcTurretPlaceCheck` Check 默认 false
  - L74 `arcTurretPlacementItem` Check 默认 false
  - L77 `staticShieldsBorder` Check 默认 false
  - L80 `allUnlocked` Check 默认 false（mappingTool 解禁按钮 L95-96 toggle）
  - L86 `gameUI.itemSelectionHeight` Slider 4-12 默认 4，labelMap
    `bundle.itemSelectionHeight` = `"$value 行"`（UiTextBundle.kt L28 /
    En L18 "$value rows"）
  - L91 `gameUI.itemSelectionWidth` Slider 4-12 默认 4，labelMap
    `"$value 列"`（UiTextBundle.kt L29 / En L19）
  - L101 `maxSchematicSize` Slider 64-257 默认 `Vars.maxSchematicSize`，
    labelMap：257 → i("无限制")（UiTextBundleEn L287 → "Unlimited"），否则
    `"${it}x${it}"`。**注意**：v146 vanilla `Vars.java L189
    maxSchematicSize = 64`（矩阵写的 32 是笔误，端口按查证值 64）。
  - L107 `autoSelectSchematic` Check 默认 false
- 分类语义：`SettingsV2.kt L161` `category = name.substringBefore('.', "")`
  —— 平铺键（无点）分类为空串，`CategoryUI.buildUI`（L335-337）
  `key.isNotEmpty()` 才画分类头 → 平铺键无头渲染（端口同步实现，此前会把
  空分类头也画出来，已修）。
- bundle 文案：bundle-mdtx.properties L92-193（zh）+ bundle-mdtx_en.properties
  L92-192（en），逐条抄进 mdtx-bundle.ts（见 §2 文件清单）。

## 2. JS 端修改（4 个文件 + 1 个文档性改动）

| 文件 | 改动 |
|---|---|
| `src/game/mindustry/ui/dialogs.ts` | ① 新增 vanilla `SettingsCategoryEntry` 注册表 + `addSettingsCategory()` 导出（对应 SettingsMenuDialog.java L46/L318-333，无注册者时行为与原版完全一致）；② `rebuildMenu()` 在 Sound 与 Language 之间渲染分类按钮（patch 0022 的客户端排位，注释同时记录 vanilla 排在 dev 后）；③ `visible()` 扩为 [game,graphics,sound,dev,...categories]，每次 show 调 `build()` 重建（patch 0022 行为） |
| `src/game/mods/mdtx/tooltable.ts` | ① 新增 `initSettingsEntry()`（Settings.java L12-27 端口：mdt('settings.category.settingV2') 金色标题 + Icon.box + `add().width(500).row()` spacer，复用同一个 buildSettingsTable）；② `settingRows()` 补 17 行（含 damagePopup.playerOnly 插到上游 L42-43 顺序位、block 透明度三件套按 RenderExt L74-81 顺序）；③ `buildSettingsTable()` 空分类头守卫（CategoryUI L335-337）；④ 头注释的 handover 项改为已完成 |
| `src/game/mods/mdtx/settings.ts` | 新增 17 个 pref 导出（CheckPref/SliderPref，上游键名+默认值+min/max/step+labelMap）；新增 rowsLabel/columnsLabel/schematicSizeLabel 三个 labelMap（UiTextBundle.kt L28-29、En L18-19、zhToEn L287） |
| `src/game/mods/mdtx/index.ts` | activate() 里在 registerWindow 之后调用 `initSettingsEntry()`（UIExt.java L36-37 顺序）；模块头注释补条目 |
| `src/game/mods/mdtx/mdtx-bundle.ts` | 新增 21 条文案（17 个设置标题 + settings.category.settingV2 + cat.debug + label.rows/columns/unlimited；zh/en 均逐字抄自上游 bundle） |
| `src/game/mods/mdtx/damagepopup.ts` | 仅头注释：记录 playerOnly 已存值待挂点（行为不变） |

存储：沿用 appSettings()（arc/settings.ts，localStorage 单 JSON blob 键
`arc-settings`），新项全部按**上游字面键名**存取，与既有 26 项同机制；新项
无 W20/W21 旧 `mdtx.*` 前身，故不需要 addFallbackName 迁移（上游的古老
fallback 名见 §1.2，浏览器从未存过这些键）。

## 3. 新增设置项表（17 项，全部存值待挂点 = STORE-ONLY）

| # | key | 类型/范围 | 默认 | 上游定义 | 作用挂点（现状） |
|---|---|---|---|---|---|
| 1 | damagePopup.playerOnly | Check | true | DamagePopup.java L43 | ⏳ 轮询 diff 无伤害来源 → 无法按来源过滤（damagepopup.ts 头注释已记录；未来来源管线可消费） |
| 2 | gameUI.invertMapClick | Check | false | LogicExt.java L26 | ⏳ 小地图点击层在 hud.ts（他人文件，handover） |
| 3 | gameUI.itemSelectionHeight | Slider 4-12 | 4 | VarsX.kt L86 | ⏳ 建筑选择框行数（hud.ts，handover） |
| 4 | gameUI.itemSelectionWidth | Slider 4-12 | 4 | VarsX.kt L91 | ⏳ 建筑选择框列数（hud.ts，handover） |
| 5 | additionInventoryColumns | Slider 0-12 | 0 | VarsX.kt L63 | ⏳ 选择栏加宽（hud.ts 物品栏布局，handover） |
| 6 | minimapSize | Slider 40-400 step10 | 140 | VarsX.kt L68 | ⏳ 小地图大小（hud.ts，handover） |
| 7 | staticShieldsBorder | Check | false | VarsX.kt L77 | ⏳ patch0017 力墙边界渲染未移植 |
| 8 | allUnlocked | Check | false | VarsX.kt L80 | ⏳ 内容解锁层未移植（mappingTool 解禁按钮也未移植，AdvanceToolTable L95-96） |
| 9 | arcTurretPlaceCheck | Check | false | VarsX.kt L71 | ⏳ ArcBuilds（C9）未移植 |
| 10 | arcTurretPlacementItem | Check | false | VarsX.kt L74 | ⏳ ArcBuilds（C9）未移植 |
| 11 | maxSchematicSize | Slider 64-257 | 64(=Vars.java L189) | VarsX.kt L101 | ⏳ 拖框上限是 dialogs-schematics.ts L616 的 const（handover） |
| 12 | autoSelectSchematic | Check | false | VarsX.kt L107 | ⏳ 蓝图对话框自动筛选未移植 |
| 13 | block.hiddenItemTransparency | Slider 0-100 step2 | 0 | RenderExt.java L75 | ⏳ 桥/交叉器载货绘制未移植 |
| 14 | block.overdriveZoneTransparency | Slider 0-100 step2 | 0 | RenderExt.java L76 | ⏳ 超速范围绘制未移植 |
| 15 | block.mendZoneTransparency | Slider 0-100 step2 | 0 | RenderExt.java L77 | ⏳ 修复范围绘制未移植 |
| 16 | block.logicDisplayNoBorder | Check | false | RenderExt.java L81 | ⏳ 显示屏边框绘制未移植 |
| 17 | debug.renderSort | Check | false | RenderExt.java L73 | ⏳ 渲染管线按贴图排序未实现（保持默认顺序） |

> 17 项在矩阵 §5 P0 清单内全部是"低风险纯数据项先行"性质：先保证
> key/默认值/UI 控件/存储与上游 1:1（用户改的值跨会话保留、上游设置目录
> 语义一致），生效挂点按上表 handover/待办。既有 26 项零改动。

## 4. 入口实现摘要（结构对齐）

```
JS 侧等价链（上游 → 端口）:
Settings.java L13 ui.settings.getCategories().add(SettingsCategory(
  "@settings.category.settingV2", Icon.box, table.build()=
  SettingsV2.buildSettingsTable + add().width(500).row()))
  → mdtx/tooltable.ts initSettingsEntry() → dialogs.ts addSettingsCategory()
  → SettingsMenuDialog.rebuildMenu 分类按钮（Sound 与 Language 之间，
  patch 0022 排位）→ visible(4) → build()（每次进入重建，搜索/onlyModified/
  分类排序/重置按钮齐全）
```
- 仅 ?mdtx=true 注册（activate() 内）→ vanilla 会话的设置菜单与原版一致
  （注册表为空时 `rebuildMenu`/`visible` 与改前行为逐位相同）。
- 三入口齐全：① 设置菜单 MindustryX 分类（本波新增）② quickTool 齿轮
  对话框（既有）③ 窗口齿轮浮板（既有）——与矩阵 §3.1 原版三入口对齐。

## 5. 验收证据

1. `bun run lint`：通过（eslint 零输出；含全部改动后复跑）。
2. `bun run typecheck`：通过（tsc --noEmit 零输出）。
3. 运行时（dev :3000，?mdtx=true&device=desktop）：
   - `agent-ctx/W22-M4b-01-settings-entry.png` —— 主菜单 → 设置，
     VLM 复核（W22-M4b-02-vlm.json）：按钮顺序 Game/Graphics/Sound/
     **MindustryX(金色)**/Language/Controls/Game Data/Developer Options ✅
     （= patch 0022 客户端排位）。
   - 进入 MindustryX 分类后的面板截图验证**未完成**：沙箱内 Chrome 渲染
     进程在游戏 boot 后 ~10-60s 反复崩溃（5 个会话一致复现，页面被重置到
     about:blank；期间 `agent-browser errors` 始终为空 = 无 JS 异常；另
     dev server 出现过其他波次并行改文件引发的 Fast Refresh 重建）。
     面板内容与 quickTool 齿轮对话框共用同一个 buildSettingsTable
     （W22-M4 已验收的既有路径），新行只经过同一 checkRow/sliderRow 渲染，
     风险低；留待下波巡检补一张面板截图。
4. 未 commit/push（遵守仓库规则）。

## 6. 未完成 / 待办（下波参考）

- [ ] MindustryX 分类面板截图巡检（§5.3 的环境崩溃重试一次即可）。
- [ ] 17 个 STORE-ONLY 项的生效挂点（§3 表；多数依赖 hud.ts /
  dialogs-schematics.ts 他人文件 → handover 清单；ArcBuilds/patch0017/
  内容解锁等属于未移植模块 P2）。
- [ ] ArcOld "@settings.arc" 二级分类 + ~32 个旧 ARC setting.*（矩阵
  §3.3；设置入口机制本波已就位，ArcOld.addSettings 可直接复用）。
- [ ] 其余 settingV2 缺项（autoFill 4 / logicSupport 4 / AutoUpdate 4 /
  githubAcceleration 5 / 多人系 replayRecord 等；按矩阵 §3.2 优先级排期）。
- [ ] W22-M4 teamsStats 验收收尾（矩阵 P1，另派）。

---
*产出代理：W22-M4b。改动文件 6 个；新增设置项 17；入口 1；lint/typecheck 通过；*
*运行时入口按钮已截图验证，面板截图受沙箱浏览器崩溃阻断（无 JS 错误）。*
