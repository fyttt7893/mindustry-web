# W27-C3 FINAL — 交互类 4 项设置真实接线（invertMapClick / extendedCommandTable / maxSchematicSize / autoSelectSchematic）

Task ID: W27-C3（P1，W27 Issue 4 MindustryX 设置"空转"实质化——交互类 4 项）。
上游参考 /home/z/mindustryx-ref/（MindustryX v154+ 源码 + patches）；JS 端 /home/z/my-project。
**状态：4/4 项接线完成；tsc 0 错（本任务文件）、eslint 0 错（全仓 `npx eslint .` exit 0）。**

## 接线总览（每项：上游定义 → 上游消费点 → JS 接线点）

### 1. gameUI.invertMapClick — 反转小地图左右键（✅ 已接线）
- **上游定义**：SettingsV2 VarsX.kt 经 LogicExt.java L26 `CheckPref("gameUI.invertMapClick")` + L51 每帧同步 `invertMapClick`；bundle L113-114「反转后：左键拖动，右键打开」。
- **上游消费**：patches/client/0031-FC-minimap.patch —
  - Minimap.java act L96-97：`listener.setButton(invert? mouseLeft : mouseRight)`（相机跳转监听）+ `listener2.setButton(invert? mouseRight : mouseLeft)`（开全屏图 tap 监听）；
  - MinimapFragment.java L87 pan 分支与 L98 touchDown panTo：判等按钮 `invert? mouseLeft : mouseRight`。
- **JS 接线**（src/game/mindustry/ui/hud.ts，L69-73 导入 pref+mdtxEnabled）：
  - `MinimapRegionElement`（L466-544）：`pan` 升为字段 + 新 `tapToggle` 字段/bindToggleListener；`act()` L534-543 每 act 重绑两监听按钮（1:1 上游 act 对）。
  - `Minimap` ctor（L578-583、L601-644）：tap 监听提出为局部变量并 `region.bindToggleListener(tapToggle)`。
  - `MinimapFragmentImpl`（L751-780、L807-814）：`camPanButton()`（invert→mouseLeft）替换 touchDown/touchDragged 的两处 `=== KeyCode.mouseRight`。
  - 门控 `mdtxEnabled && invertMapClickPref.get()`——无 ?mdtx=true 时字节级原样行为（防 localStorage 残留值泄漏进 vanilla 会话）。

### 2. gameUI.extendedCommandTable — RTS 扩展按钮（✅ 已接线，默认 true 与上游一致）
- **上游定义**：VarsX.kt L112 `CheckPref("gameUI.extendedCommandTable", true)`。
- **上游消费**：patches/client/0058-ARC-merged.patch L2023 `arcExtra = VarsX.extendedCommandTable.get()` + L2045-2075（选中单位 >0 时第四块 sub-select 按钮行：高/低血量、进攻/辅助、飞行/陆军/海军，arcSelectUnits L2175-2194 左键保留匹配/右键移除 + `Events.fire(unitCommandChange)` + UIExt.announce mdtx.rts.selected/removed）+ L2079-2094（mobile 全选行 \uE86D=units + additiveReconstructor 选中全部可指挥建筑）。
- **JS 接线**（src/game/mindustry/input/commandmode.ts）：
  - 新模块级 `arcSelectUnits()`（L381-440）：40px cleart/cleari 按钮 + 左/右键筛选（原地 splice LIVE selectedUnits 数组）+ Trigger.unitCommandChange + `UI.announce(mdt('mdtx.rts.selected'/'removed'), 3)` + HandCursorListener；
  - `rebuild()` 内 stances 段后插 arcExtra 块（L611-653）：三组条件行 1:1（血量阈值 `mdtx.rtsWoundUnit`（上游 ARC 滑杆 rtsWoundUnit，0..100%，默认 0=行不显示——port 无该滑杆行，行为与"未配置的上游桌面端"一致）；assist 判定用 `typeCommands(type).includes(UnitCommands.assist.name)`；飞行/陆军/海军 ≥2 才显示）；
  - if/else 之后插 mobile 行（L659-690）：Iconc.units 全选可指挥单位 + reconstructor 图标全选可指挥建筑（`isUnitCommandable` / `Building.isCommandable()` = 上游 `block.commandable`）。
  - 图标保真：上游字形码点 `\uE813/\uE80F/\uE86E/\uE86B/\uE86D` 在 port 图标字体=同一码位（add/wrench/commandAttack/modeSurvival/units）→ Iconc 字符串 1:1；飞行/陆军/海军上游用 UnitTypes emoji（v160.8 无 unit emoji）→ 用 flare/crawler/retusa 的 ui 图标（记录偏差）。`ui→hud→commandmode→ui` 环只运行时解引用（同 control 导入注释先例），`bun import('./ui/ui.ts')` 全图求值通过（含本文件）。

### 3. maxSchematicSize — 蓝图最大尺寸（✅ 已接线）
- **上游定义**：VarsX.kt L101-104 `SliderPref("maxSchematicSize", Vars.maxSchematicSize=64, 64, 257)`（257=无限制→Integer.MAX_VALUE）。
- **上游消费**：Hooks.java L85 每帧 `Vars.maxSchematicSize = pref>256 ? MAX_VALUE : pref`；Schematics.create L391 `Placement.normalizeArea(..., maxSchematicSize)`；patch 0027 L221 导入宽高门 128→1024、L230 `total > max(max²,128²)`；shadowBuffer 钳制（port 无 FBO 影子缓冲，N/A）。
- **JS 接线**（src/game/mindustry/ui/dialogs-schematics.ts + input/inputhandler.ts）：
  - dialogs-schematics 新导出 `effectiveMaxSchematicSize()`（L617-638）：`!mdtxEnabled→64`；读 `maxSchematicSizePref` 并按 SliderPref 语义钳入 [64,257]（顺带把 W26-E 的陈旧默认 32 映射到上游默认 64），>256→Infinity（=MAX_VALUE）。
  - `createSchematicFromWorld`（L653-660）：两轴 clamp 改用该值（Infinity=不钳制）。
  - `readSchematicBytes`（L735-744、L770-782）：宽高门 `mdtxEnabled?1024:128`；total 门 `maxSize==Infinity ? 不限 : max(maxSize²,128²)`（64→16384=vanilla 语义不变）。
  - inputhandler 三处硬编码 64 → `effectiveMaxSchematicSize()`：F 持住时 break 框释放 removeSelection（L1791-1797）、break 预览 clamp（L5187-5194）、drawSchematicSelection per-axis clamp（L5740-5744）。mobileinput 走 createSchematicFromWorld 自动生效。
  - tooltable.ts maxSchematicLabel（L233-238）改为镜像同一钳制（默认显示 64x64=实际生效值；257→无限制）。

### 4. autoSelectSchematic — 蓝图自动选择（✅ 已接线）
- **上游定义**：VarsX.kt L107 `CheckPref("autoSelectSchematic")`；bundle L139「蓝图自动选择 [gray]打开蓝图时自动筛选」。
- **上游消费**：patch 0058 L1455-1459（对话框标签行快捷开关，label=当前选中 block 的 emoji / 无选中红✗，tooltip mdtx.schematic.mustContain，checked=pref&&block!=null）+ L1471（列表循环 `if(pref.get() && control.input.block != null && !s.containsBlock(control.input.block)) continue`——firstSchematic 落在首个匹配项，Enter 聊天键确认即自动选中）。
- **JS 接线**（src/game/mindustry/ui/dialogs-schematics.ts）：
  - `Schematic.containsBlock()` 新方法（L610-614）= 上游 `tiles.contains(t.block==block)`；
  - rebuildPane 循环（L1353-1360）插过滤行（tags/search 过滤之后、firstSchematic 之前）；
  - setup() 标签行尾加快捷开关（L1302-1317）：ImageButton（当前 block 的 contentIcon，无选中→Icon.cancel），grayTogglei+checked supplier，tooltip `mdtx.schematic.mustContain`，点击 toggle pref+rebuildPane（v160.8 Block 无 emoji → 用 ui 图标，记录偏差）。
  - mdtx-bundle.ts 补上游 bundle 键 mdtx.schematic.mustContain（zh/en 1:1）。

## 共同实现纪律
- 全部读取经 mdtx settings getter（`mdtx.gameUI.invertMapClick`/`mdtx.gameUI.extendedCommandTable`/`mdtx.maxSchematicSize`/`mdtx.autoSelectSchematic`，settings.ts L169/L203/L201/L202 已有 pref，只读未改），且统一 `mdtxEnabled` 门——vanilla（无 ?mdtx=true）行为与接线前逐字节一致（残留 localStorage 值不泄漏）。title-manager.ts 已有 vanilla→mods 静态导入先例（纯数据/纯读模块）。
- 未动：mdtx/settings.ts（只读）、java-shim/、net/、inputhandler.ts 非 schematic 行（A3 红线 L1170 trueField 未动）；hud.ts 避开 A3 ESC gate（L1136-1175 未动）；C4 并发改动的 commandmode.ts/hud.ts 区域（itemSelectionWidth/minimapSize）未冲突。
- mdtx-bundle.ts 补 10 个上游键（mdtx.rts.* ×9 + mdtx.schematic.mustContain，zh/en 与 bundle-mdtx(_en).properties L401-409/L302 一致）。

## 验证（主控浏览器步骤；dev :3000 当前已宕——最后日志 15:55 早于我首笔编辑 16:05，非本任务所致，需主控重启后执行；tsc/eslint 双 0 已达标）
0. 通用：`?mdtx=true` 进入游戏（如 Wasteland）；设置入口 Z 或工具窗齿轮 → MindustryX 设置。
1. **invertMapClick**：默认右键点小地图=镜头跳转、左键=开全屏图；设置开「反转小地图的左右键点击」→ 左键=跳转/拖动跟镜头、右键=开全屏图；全屏图内左键按住拖=镜头连续跟随、右键拖=平移视图；关掉设置恢复；再开一次设置后用不带 ?mdtx=true 的 URL 复开同图 → 仍是默认行为（mdtxEnabled 门）。
2. **extendedCommandTable**：按住 Shift 框选≥2 类异构单位（如 flare+crawler，或带伤/满血混编）→ 命令表出现第四块小按钮行（飞行/陆军图标对、或血量/攻辅对）；左键某按钮=仅留匹配单位+顶部公告「RTS控制器：选择 X！」；右键=移除匹配+「移除 X！」；命令表随选择即时重建。设置关「RTS扩展按钮」→ 行消失。设置里无 rtsWoundUnit 滑杆时血量行默认隐藏（上游默认 0 一致）。
3. **maxSchematicSize**：设置滑杆拉到 100 → 按住 F 从建筑群一角拖 150+ 格 → 选中框/截取被钳到 100 格；右键拖删除+F 复制的框同样 100；滑杆 257（无限制）→ 框不钳制（可整图截取）；导入超限校验：把方块数 > 上限的 .msch 粘贴导入 → 报「Too many blocks.」；默认（未动滑杆）→ 行为与 vanilla 64 一致。
4. **autoSelectSchematic**：先在建造栏选中某建筑（如 conveyor）；开着 pref 打开蓝图对话框 → 列表只显示包含该建筑的蓝图，标签行出现该建筑图标的开关钮（悬停提示「蓝图需包含此建筑」），Enter=选中首个匹配进入放置；点开关钮=关闭过滤（列表复原）；无选中建筑时过滤不生效。vanilla 会话行为不变。

## 已知偏差（均为上游对象在 v160.8 不存在，已在代码注释记录）
- 上游 emoji/自定义字形：block.emoji()/unit emoji 在 v160.8 移除 → 快捷开关与飞行/陆军/海军按钮用 ui 图标替代（码点一致的 \uE813 等字形仍 1:1 保留）。
- rtsWoundUnit 无设置行（上游为 ARC 滑杆；默认 0 时血量行同样不显示，行为等价"未配置"）。
- W26-E 的 pref 默认 32（上游默认 64）：读侧按 SliderPref 范围钳制（消费点与滑杆标签一致显示 64=实际生效值）。
- shadowBuffer 尺寸钳制：port 无 FBO 影子缓冲（SchematicImage 直接绘制），N/A。
- dev 服务器宕机为沙箱内存压力所致（MASTER 日志同源问题），与本次编辑无关。
