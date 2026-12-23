# W26-C 最终报告 — tsc 阻断项修复（35 → 0）

**任务**: 修复 `bunx tsc --noEmit -p tsconfig.check.json` 全部 35 个错误（CI/推送阻断项）
**结果**: ✅ **tsc = 0 errors，`bun run lint` = exit 0**（两项验收线全部达标）
**方案选择**: **方案 A 完成** — 类型修复 + 单位工厂完整接线进 mdtx bundle + hitter 生命周期 bug 修复
**约束遵守**: 全程未使用浏览器/agent-browser；除 inputhandler.ts:3443 一行 cast 外未动任何 mdtx/ 之外的文件；未 bun run build、未重启 dev server。

---

## 一、逐错误修复清单（35 = 34 unitfactory + 1 inputhandler）

### inputhandler.ts:3443（TS2345 BuildPlan → BuildPlanLike）
| # | 错误 | 修复 |
|---|------|------|
| 35 | L3443 `Argument of type 'BuildPlan' is not assignable to 'BuildPlanLike'`（缺 `set()`） | 单行双 cast：`new BuildPlan(...) as unknown as import('../logic/logic').BuildPlanLike`。运行时安全依据：`Unit.addBuild`（unit.ts L924-933）只读取 `place.x/place.y` 后 push。**刻意不用 import 块** —— 该文件另一区域由 W26-A 并行修改，内联 import 类型避免 import 行冲突。⚠️ 踩坑记录：cast 写成两行（new 表达式后换行接 `as`）会触发 TS1005（解析成新参数），必须与 new 表达式同行 —— 已在代码注释中留档。 |

### unitfactory.ts（34 个，全部清零）
| # | 错误（行号为修复前） | 根因 | 修复 |
|---|------|------|------|
| 1 | L128 TS2345 `T` → `{constructor?: unknown}` | `contentTypePrefix` 参数形状与泛型 T 无公共属性 | 签名改为 `{ name: string }`（内部 `type?.name` 探测保持原样） |
| 2 | L134 TS2339 `Pal.lightishGray` | 端口 Pal 子集无此色 | 文件内局部常量 `lightishGray = #a2a2a2`（Pal.java L58 实测值） |
| 3-6 | L249/368/394/741 TS2339 `Unit.set` | 端口 Unit 是纯 x/y 字段（无 Posc.set） | 局部 helper `setPos(unit,x,y)`（Java Unit.set(x,y) 语义 1:1） |
| 7 | L259 TS2554 Log.err 1 参 | 端口签名 `Log.err(tag, msg)` | 补 tag `'UnitFactoryDialog'` |
| 8 | L342 TS2769 button(TextureRegion\|null) | ImageButton 重载要求 Drawable | 用文件内已有 `drawableIcon()`（Java L245 就是 `new TextureRegionDrawable(unit.uiIcon)` 的封装，null→Icon.none 兜底） |
| 9 | L368 同上（gamma 按钮） | 同上 | `drawableIcon('unit','gamma')` |
| 10 | L392 同上 | 同上 | 同上 |
| 11 | L431 TS2339 `Element.getText` | `Cell.get()` 返回 Element | `as Label`（Label.getText 存在，widgets.ts L199） |
| 12 | L496 TS2345 image(provider) | 端口 Table.image 无 Provider 重载 | 静态图 + `img.update()` 换 drawable，`shown` 缓存跳过重复 invalidateHierarchy（1:1 Java L384 supplier 语义） |
| 13 | L508 TS2552 `Mathf` | 未导入 | `import { Mathf } from '@/game/arc/util/math'` |
| 14 | L545 TS2552 `Mathf` | 同上 | 同上 |
| 15 | L585 TS2339 `Pal.heal` | 端口 Pal 无 heal | 局部常量 `heal = #98ffa9`（Pal.java L77） |
| 16 | L598 TS2339 `Color.teal` | 端口 Color 无 teal | 局部常量 `teal = #008080`（arc Colors.java TEAL —— 对应 Java 源码 `[teal]` 标记色，UnitFactoryDialog.java L480） |
| 17 | L625 TS2769 同 8 | 同上 | `drawableIcon('status', effect.name)` |
| 18-29 | L694-721 12 个 TS2339 `Cell.style` + TS2304 `LabelStyle` | 端口 Cell 无 `.style()` 方法且无 LabelStyle 导入 | 局部 helper `outlineLabel(t, text)` = `t.add(text)` + `(cell.get() as Label).setStyle(Styles.outlineLabel)`（Java `t.add(i("...")).style(Styles.outlineLabel)` 语义 1:1） |
| 30 | L741 TS2339 `Unit.set` | 同 3 | `setPos(cloned, ...)` |
| 31 | L754 TS2552 `Mathf` | 端口 Mathf 无 `num()` | 三元式 `unit.type.flying ? 1 : 0`（注释标注 Java: Mathf.num） |
| 32 | L798 TS2551 `world.tileAt` | 端口 World API 是 `tile(x,y)` | 直接改名（World.ts L187） |
| 33-34 | L874 4×TS2304 `Label/TextField/CheckBox/Button` | 尾行 `void Label; ...` 引用了从未导入的类（Image 侥幸命中 DOM 全局） | 删除整行占位（`content` 本来就真在用） |

> 修复中曾出现 outlineLabel 双写（`t.add` 残行 + 新 helper 重复标签），已逐一清理并 grep 复验无残留。

## 二、hitter 生命周期 bug 修复（指令指定项）

原代码 `el.update(() => el.toFront())` 每帧置顶 + 仅点击才 remove —— 对话框若经其他路径 hide/show，残留 catcher 会永久吞掉全部输入。对照 UIExt.java L97-129（上游同样仅在 click 回调里 remove——端口需要更保守）：

1. 模块级 `hitterEl` 单例追踪 + 幂等 `removeHitter()`；
2. `hitter()` 安装新 catcher 前先清旧的（防叠加）；
3. `showUnitFactoryDialog()` 创建 dialog 时挂 `d.hidden(removeHitter)` + `d.shown(removeHitter)` —— **任何路径**的 hide/show 同步清掉残留；
4. 兼容性论证（已验证 dialog.ts L392-399：`hide()` 在开头**同步** fire VisibilityEvent，而 pick/eye 流程都是先 `dialog.hide()` 再装 hitter → hidden 先于安装触发，intended 流程零影响；pick 点击后 `Time.run(30, show)` 时 hitter 已自清，shown 清理为幂等 no-op）。

## 三、接线（方案 A）：入口与理由

**接线点选择 AdvanceToolTable.kt L67-72（1:1 上游）而非新建 Add Panel 独立窗口**，理由：
1. 上游唯一入口就是 AdvanceToolTable（mappingTool 窗口）"单位："行的 `Icon.waves` 按钮（`button(Icon.waves, Styles.clearNonei) { factoryDialog.show() }.tooltip(i("单位工厂-X"))`）—— unitfactory.ts 文件头注释也明确 "dialog wiring — AdvanceToolTable.kt L72"；
2. mappingTool 窗口本身已注册进 OverlayUI registerWindow（Add Panel 列表可见）→ "单位工厂"入口经 Add Panel → 启用 mappingTool → waves 按钮即达，同时满足简报"Add Panel 列表加入口"的可达性目标；
3. 把 BaseDialog 伪装成 OverlayWindow（registerWindow）反而偏离 Java 结构（对话框 ≠ 可停靠窗口）。
 
**接线内容**：
- `tooltable.ts`：buildAdvanceToolTable() 在警告行与沙漏行之间插入 "单位：" 行 + Icon.waves 按钮 → `showUnitFactoryDialog()`（顺序 = AdvanceToolTable.kt L45→L67→L131）；
- `index.ts`：activate() 调 `initUnitFactory()`（renderer.drawOverlays 安装 lookingLocation 世界绘制 hook，setup() L91-112 的 Trigger.draw 等价物）；
- `mdtx-bundle.ts`：新增 36 键（`mdtx.factory.*` 33 + `mdtx.contentSelect` + `mdtx.mapping.unit` + `mdtx.factory.entry`/`randDstTip` 等），zh/en 全部取自 UiTextBundle.kt / UiTextBundleEn.kt / bundle-mdtx(_en).properties 并逐条留行号注释；脚本交叉验证 unitfactory.ts 用到的 32 个 `mdt()` 键全部有定义（MISSING=0）—— 消除了"运行时全显 raw key"的隐性烂 UI；
- 顺手补齐两处 1:1 缺件：randDst 输入框 tooltip（Java L152）、复制成功提示带文本参数（Java L334 `announce(copiedSuccessfully(text), 3)` → `showInfoFade(mdt('mdtx.factory.copied', text), 3)`）。

## 四、终态验证输出

```
$ bunx tsc --noEmit -p tsconfig.check.json
（无输出）
$ bun run lint
$ eslint .
（exit=0，无任何告警/错误）
```

## 五、遗留（诚实声明）

1. **运行时浏览器验证未做**：本任务为纯静态（禁浏览器，浏览器锁由 W26-A 持有攻坚 Issue 1）。类型/lint 达标 ≠ 运行时零 bug；建议后续波次用 BRIEF 的探针（`?mdtx=true` → Z → Add Panel → mappingTool → waves → 采集坐标流程 + WASD 输入探针）实测一遍单位工厂 + hitter 生命周期，重点验 hitter 不残留（这是 Issue 1 的邻接代码）。
2. **payload 表未移植**（W23-F 既有决定，端口 Unit 无 payload 列表）—— header Deviations 已记录，非本轮范围。
3. **StatusEntry.damageMultiplier 字段缺失**（伤害字段跳过）—— 端口既有缺口，header 已记录。
4. tsc 的 `as unknown as` cast 是类型层面的权宜（端口 BuildPlan 缺 `set()` 方法）；根治办法是给 inputhandler.ts 的 BuildPlan 类补 Java BuildPlan.set()（需 W26-A 收尾后另开波次，避免同文件冲突）。

## 六、改动文件清单（5 个）

| 文件 | 性质 |
|------|------|
| `src/game/mods/mdtx/unitfactory.ts` | 34 错修复 + hitter 生命周期 + tooltip/copied 补齐 |
| `src/game/mods/mdtx/mdtx-bundle.ts` | +36 键 |
| `src/game/mods/mdtx/tooltable.ts` | 单位工厂入口按钮（AdvanceToolTable.kt L67-72） |
| `src/game/mods/mdtx/index.ts` | activate() + initUnitFactory() |
| `src/game/mindustry/input/inputhandler.ts` | 仅 L3443 一处 cast + 注释（W26-A 并行区域未触碰） |
