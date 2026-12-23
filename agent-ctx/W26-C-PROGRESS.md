# W26-C 进度心跳（tsc 阻断项修复）

## 心跳记录

### [2026-01-01 00:00] ts=1797775209 启动 + 基线确认
- 读取 W26-BRIEF.md 完成。
- 基线实测 `bunx tsc --noEmit -p tsconfig.check.json` = **35 错误**：
  - 34 个在 `src/game/mods/mdtx/unitfactory.ts`
  - 1 个在 `src/game/mindustry/input/inputhandler.ts:3443`（BuildPlan → BuildPlanLike）
- 与主控报告完全一致。开始逐错误分析与修复。

### [心跳2] 分析完成，修复方案定型（方案 A：修复 + 完整接线）
**逐错误根因（unitfactory.ts 34 个 + inputhandler.ts 1 个）**：
1. L128 `contentTypePrefix(c: {constructor?: unknown})` 参数形状与泛型 T 不兼容 → 改签名 `{ name: string }`
2. L134 `Pal.lightishGray`（Pal.java L58 = "a2a2a2"）、L585 `Pal.heal`（Pal.java L77 = "98ffa9"）、L598 `Color.teal`（arc Colors TEAL = #008080）→ 端口 Pal/Color 子集没有 → 文件内局部常量（不动 styles.ts/color.ts 共享文件）
3. L249/368/394/741 `Unit.set(x,y)` → 端口 Unit 是纯 x/y 字段 → 局部 helper `setPos()`
4. L259 `Log.err` 端口签名是 `(tag, msg)` 两参 → 补 tag
5. L342/392/625 ImageButton 第一个参数要求 Drawable，`TextureRegion|null` 不过 → 用文件内现成 `drawableIcon()` helper
6. L431 `Cell.get()` 返回 Element → `as Label`（Label 从 widgets 导入）
7. L496 `Table.image()` 无 Provider 重载 → 静态图 + `img.update()` 按 item 变化换 drawable（缓存去抖）
8. L508/545 `Mathf` 未导入（@/game/arc/util/math）；L754 `Mathf.num` 端口无 → 三元式
9. L694-721 `Cell.style()` + `LabelStyle` 类型均不存在（arc Cell 有 style 但端口没实现）→ 局部 helper `(cell.get() as Label).setStyle(Styles.outlineLabel)`
10. L798 `world.tileAt` → `world.tile(x,y)`
11. L874 `void Image; void Label; ...` 引用了未导入的类（Image 是 DOM 全局侥幸通过）→ 整行删除
12. inputhandler.ts:3443 `BuildPlan` 缺 `set()` 不满足 `BuildPlanLike`（运行时 addBuild 只读 x/y）→ 单行 `as unknown as import('../logic/logic').BuildPlanLike`（不动 import 块，避免与 W26-A 冲突）

**已知 bug 修复（hitter 生命周期）**：模块级 `hitterEl` 追踪 + `removeHitter()`；hitter() 先清旧的；dialog 创建时挂 `hidden(removeHitter)` + `shown(removeHitter)` —— intended 流程（hide() 同步 fire hidden 后才装 hitter）不受影响，其他路径 hide/show 时同步清掉残留。

**接线（方案 A）**：
- `index.ts` activate() 调 `initUnitFactory()`（draw hook 安装）
- `tooltable.ts` buildAdvanceToolTable() 加 AdvanceToolTable.kt L67-72 的"单位："/Icon.waves 按钮（"单位工厂-X"）→ showUnitFactoryDialog()（1:1 Java 上游接线点，经 Add Panel 的 mappingTool 窗口可达）
- `mdtx-bundle.ts` 补全 mdtx.factory.*（26 键）+ mdtx.contentSelect + mdtx.mapping.unit，zh/en 全部取自 UiTextBundle.kt / UiTextBundleEn.kt / bundle-mdtx(.properties)

开始写代码。

### [心跳3] 35 → 0：全部类型错误修复完成
- unitfactory.ts 34 错全部修复（见心跳2 清单）；tsc 实测 0 errors。
- inputhandler.ts:3443 用 `as unknown as import('../logic/logic').BuildPlanLike` 单行 cast（踩坑记录：cast 断行写会被 TS 解析为"新参数"报 TS1005，必须与 new 表达式同行——已写注释）。
- 期间 MultiEdit 出现 outlineLabel 双写事故（t.add + outlineLabel 重复标签），已全部清理（grep 验证无残留 t.add(mdt('mdtx.factory.stat.*)）。
- 待办：mdtx-bundle.ts 补 mdtx.factory.* 键 → tooltable.ts 接 waves 按钮 → index.ts initUnitFactory() → lint → 终验。

### [心跳4] 接线完成 + 终验通过
- mdtx-bundle.ts：新增 36 键（mdtx.factory.* 33 + mdtx.contentSelect + mdtx.mapping.unit + mdtx.factory.entry 等），zh/en 逐条对照 UiTextBundleEn.kt 行号注释；脚本交叉验证 unitfactory.ts 用到的全部 32 个 mdt() 键均有定义（MISSING=0）。
- tooltable.ts buildAdvanceToolTable()：插入 AdvanceToolTable.kt L67-72 的"单位："行 + Icon.waves 按钮（tooltip 单位工厂-X）→ showUnitFactoryDialog()。
- index.ts activate()：调 initUnitFactory()（lookingLocation 世界绘制 hook → renderer.drawOverlays）。
- 顺手补 1:1 缺件：randDst field 的 tooltip（Java L152）、复制成功提示带文本参数（Java L334 announce）。
- 终验：`bunx tsc --noEmit -p tsconfig.check.json` = **0 errors**；`bun run lint` = **exit 0 无输出**。两项验收线全部达标。
- 改动文件（5）：mdtx/unitfactory.ts、mdtx/mdtx-bundle.ts、mdtx/tooltable.ts、mdtx/index.ts、mindustry/input/inputhandler.ts（仅 3443 行 cast）。
- 浏览器全程未使用（遵守禁令；W26-A 持锁攻坚 Issue 1）。运行时浏览器验证留给后续波次（静态任务收尾，见 FINAL 报告"遗留"节）。
