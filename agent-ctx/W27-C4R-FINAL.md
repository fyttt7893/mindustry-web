# W27-C4R FINAL — HUD 类 4 项 MindustryX 设置接线（真实生效）

Task W27-C4R（P1，W27-C4 收尾重派）。**状态：完成。4/4 项接线生效，1:1 对照
上游，tsc/lint 双 0，逻辑探针 16/16。**

## 0. 重派背景勘误（重要）

git 考古发现：W27-C4 **已落盘**接线（auto-backup commits `c39961c` + `9971b63`，
后经 `6824ae8`/`e27766d` 补上 mdtxEnabled 门控；W27-D2 `3373dc5` 重构 physics
时保留了 noPlayerHitBox skip）。它缺的是收尾：没写 FINAL、PROGRESS 未勾选、
上游 patch 0058 的 `maxRow>5` zoom 按钮子项漏掉。本轮（C4R）做的是：逐项 1:1
复核 + 补齐 + 清理 stale 注释 + 双 0 验证 + 本报告。

另：任务描述把 itemSelection 猜到 `ui/blockinv.ts` —— 上游考证否定：bundle 文案
"建筑选择框(右下角)"，patch 0058 改的是 **PlacementFragment**（port 在
ui/hud.ts L2002 `full.bottom().right()`）；blockinv.ts 是 BlockInventoryFragment
（方块内容浮窗），上游无此 wiring。按上游落位。

## 1. 四项接线（键名 → 文件 → 生效机制）

| # | 键 | 上游 | 接线文件 | 生效机制 |
|---|---|---|---|---|
| 1 | `minimapSize`（SliderPref 140,40,400,10；VarsX.kt L68） | patch 0031 → Minimap.java act() L91-95 | `src/game/mindustry/ui/hud.ts` L532-534（MinimapRegionElement.act） | 每帧 `prefSize = mdtxEnabled ? minimapSizePref.get() : 140` → `mapCell.size(prefSize)`（Cell 内部过 Scl）+ `setSize(Scl.sclx(prefSize))`；`sizeChanged()` → `invalidateHierarchy()`（上游 invalidate() 的 port 适配，port 布局引擎需全链失效才重排 Tex.pane 框）。ctor `bindMapCell`（L582-584）持住 cell，对应上游 `mapCell` 字段 |
| 2 | `gameUI.itemSelectionHeight`（SliderPref 4,4,12；VarsX.kt L86） | patch 0058 → PlacementFragment.build() L283 + L773 | `hud.ts` L2001 → L2094 | `maxRow = itemSelHeight`（mdtx 门控 getter L1936）→ `blocksSelect.add(blockPane).height(maxRow*46+10)`（vanilla 194=4*46+10）；>5 时 L2148 起的 zoom 按钮（见 §2） |
| 3 | `gameUI.itemSelectionWidth`（SliderPref 4,4,12；VarsX.kt L91） | patch 0058 L1927/1958（删 `final rowWidth=4` 字段）+ L2032/2041 | `hud.ts` L2630（rebuildCategory `index++ % rowWidth`）+ `input/commandmode.ts` L600/L623（指令/姿态按钮行 `% (rowWidth+2)`，vanilla %6） | 同一个 mdtx 门控 getter `itemSelWidth`（L1933） |
| 4 | `noPlayerHitBox`（CheckPref；VarsX.kt L83） | patch 0043 → PhysicsProcess.java L82-86（**begin() 的 move 循环**——v160.8 vanilla 源已核对，`begin()` L53-120 含 move 循环 L80-86；早期调研笔记写 end() 是笔误） | `entities/physics.ts` L375-379 | `skipPlayer = mdtxEnabled && noPlayerHitBoxPref.get()`；move 循环 `ref.unit === Vars.player.unit` → `continue`（= Unitc.isLocal()）。只跳过位移 apply；第二循环的快照重捕不动 → 玩家仍参与解算、把别人推开，只自己永不被挤（"轻微作弊"语义 1:1） |

**rebuild 触发**（对应上游 update lambda `itemSelectionWidth/Height.changed() →
rebuild()`）：hud.ts L2032-2037 stamp 检测（`stampItemSelW/H` vs 每帧 getter 值）
→ `Core.app.post(rebuild())` → build() 重读 maxRow/rowWidth；滑条拖动即时生效、
无需重载。

## 2. 本轮改动（3 文件，+55/-3 行；auto-backup 已代存盘）

1. **`src/game/mods/mdtx/unitfactory.ts`**：`contentSelectOnce`（ContentSelectDialog.java
   L21-97 的 port）加 `export` + 注释 —— 供 hud.ts 复用。
2. **`src/game/mindustry/ui/hud.ts`**：
   - +`Log` import（arc/util/struct 叶子模块）。
   - **补齐 patch 0058 L811-818**：`if (maxRow > 5)` 时类别网格顶部加
     `Icon.zoom` 搜索按钮（ImageButton + Styles.clearTogglei + `group.add`，1:1
     `.group(group)`；cell 布局 = zoom + black6 image + row()）→ 点击打开
     ContentSelectDialog（`contentSelectOnce(全部 replaceable 方块, 当前选中, 选中回调
     pickBlock+切类别+rebuildCategory)`）。**动态 import**
     `void import('@/game/mods/mdtx/unitfactory')`：unitfactory 已静态 import hud
     的 contentUiIconRegion，静态反向边会闭合 hud↔unitfactory 环（launcher.ts 的
     mdtx activate() 同款动态 import 先例；模块必热——zoom 按钮仅 mdtx 模式存在，
     index.ts 已加载）。vanilla maxRow=4 → 无按钮。
   - 未触碰 A3 ESC gate（L1147 `!UI.paused.isShown()`）与 C3 invertMapClick（act()
     L543-545）。
3. **`src/game/mods/mdtx/tooltable.ts`**：3 处 stale "inert/他域" 注释改为已接线
   标注（L292-293、L422-426）。

## 3. 验证（本轮实测）

- **逻辑探针** `bun agent-ctx/w27c4-probe.ts`（arc 真类 + 真 prefs，mdtx 页/
  vanilla 页双模式）：**16 passed / 0 failed** —— minimap 默认 140→改 240/40
  element+cell+invalidate 链、稳态零 churn；pane 高度 194/562；rowWidth 4/8；
  指令行 (rowWidth+2)=6=vanilla %6；noPlayerHitBox 4 态（开→玩家 skip/他人动、
  关→都动、vanilla 门控隔离、null 安全）。
- **tsc** `npx tsc --noEmit -p tsconfig.check.json` → **exit 0**。
- **lint** `npm run lint`（全项目）→ **exit 0**。
- dev :3000 未动、存活（curl 200）。git 红线遵守（无 commit/push；auto-backup
  守护进程自动存盘属环境行为）。

## 4. 主控浏览器验证步骤（http://localhost:3000/?mdtx=true）

前置：进入任意地图（开局或加载存档），HUD 完整显示。设置面板入口：屏幕**左缘
齿轮**（OverlayUI toggle，OverlayUI.kt L511 同款；或 Z 键）→ quickTool 窗 → 窗底
**齿轮按钮**（mdtx.tool.customButtons）→ "MindustryX 设置" dialog。

1. **minimapSize**：`gameUI/minimapSize`（小地图大小）滑条 40..400。
   - 拖到 40：左下 HUD 小地图立刻缩到 40px（Tex.pane 边框同步收缩，无需重载）；
     拖到 400 同理放大；拖回 140 = vanilla 尺寸。
   - 刷新页面：值保持（localStorage `mdtx.minimapSize`）。
   - 对照：**开 vanilla 页**（去掉 `?mdtx=true`）：无论存了什么值，恒 140。
2. **itemSelectionHeight**：`gameUI/建筑选择框行数` 滑条 4..12。
   - 4（默认）：右下建筑面板高度 = vanilla（194px，4 行）。
   - 拖到 12：面板变高（562px），可见行数变多，**拖动过程即时重建**（无重载、无
     闪烁残留）。
   - **>5（如 6）**：建筑类别按钮网格顶部多出 🔍 搜索按钮（占位 + black6 格 +
     独占一行）；点它 → 弹出“选择内容”对话框（搜索框 + 方块列表带图标）；
     搜索 "router" 选中 → 回到游戏：router 成为当前选中方块、类别切到
     distribution、网格重建。滑回 4 → 搜索按钮消失（全量 rebuild 重排）。
3. **itemSelectionWidth**：`gameUI/建筑选择框列数` 滑条 4..12。
   - 4（默认）：建筑网格每行 4 个（vanilla）。
   - 拖到 8：每行 8 个方块按钮。
   - 副作用点：框选己方多个单位（拖框）→ 底部指令按钮行换行点从每 6 个变每
     (8+2)=10 个（commandmode.ts `% (rowWidth+2)`）。
4. **noPlayerHitBox**：`gameUI/noPlayerHitBox`（取消玩家自身的碰撞）勾选框。
   - 关（默认）：召一群友军单位（单位工厂-X / 存档）挤玩家 → 玩家单位会被顶开。
   - 勾上：同样人群 → **玩家单位原地不动**（其他单位仍被玩家挤开）。
   - vanilla 页不受存值影响（门控隔离）。

预期失败=0：四项均应真实变化；vanilla 页四项均恒 vanilla 值。

## 5. 已知偏差 / 移交项

- **mdtx 门控**：四项核心文件读取全部走 `mdtxEnabled ? pref.get() : vanilla 常量`
  （W27-C3 conventions；上游 MindustryX 恒开 mod 无此门）——vanilla 会话不受
  上次 mdtx 会话残留 localStorage 值影响。
- **未移植（非本任务 4 项）**：patch 0031 的 `touchDragged` 连续拖拽小地图平移
  相机（"MDTX: continuously drag"）——Minimap.java 内、与 C3 的 listener 区域
  相邻，未在本轮触碰；建议单独小任务（hud.ts MinimapRegionElement 的 pan
  ClickListener 加 touchDragged override 即可）。
- 主控原指 blockinv.ts 的猜测已被上游证据纠正（见 §0）。
