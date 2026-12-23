# W23-A2R — F/B 键行为 1:1 修复（Issue 8 收尾）

> 任务前提核对：协调方称「前一代理只完成了 F8 接线，F/B 键没有任何处理」。
> 实测（git log + 源读）发现 F/B 分发代码已在工作区存在且已随 auto-backup 提交
> （`680df8f` 引入 `keyTap(KeyCode.f)` 分支；`44fbd8f`/`a9bd5e6` 引入 rebuildArea 一族），
> 即 W23-A2 的主体其实已由前一轮完成、但**从未有 PROGRESS 落盘、也未经浏览器验收**。
> 本任务 (R) = ①以 Java 权威源码重新查证键位含义 ②1:1 审计现有实现找缺口
> ③补缺口 ④浏览器验收（dispatch f/b + 截图）⑤补写本进度文件。

## 1. Java 权威查证（v160.8 镜像，原文+行号）

### 1.1 键位表的实际位置（重要更正）
任务给的路径 `mindustry/core/src/mindustry/KeyBinds.java` **在该镜像中不存在**
（`Glob **/KeyBinds*` 无结果）。v160.8 快照的默认绑定表是
`/home/z/mindustry-ref/mindustry/core/src/mindustry/input/Binding.java`
（`KeyBind.add(name, KeyCode…)` 静态初始化形式）。DesktopInput 的实际路径也是
`core/src/mindustry/input/DesktopInput.java`（不是 desktop/ 模块）。
以下引用均出自该两文件。

### 1.2 F 键 = Binding.schematicSelect（图样框选）
Binding.java **L34** 原文：
```java
schematicSelect = KeyBind.add("schematic_select", KeyCode.f),
```
全文件仅此一处绑 `KeyCode.f`（f1=blockInfo L96、f5 L99、f6 L100、f8=console L107、
f11=fullscreen L90、f12=screenshot L98 属功能键族，与裸 F 无关）。
**含义：按住 F 拖拽 → 框选世界区域生成 schematic（复制蓝图），松开进入蓝图放置模式。**
（不是「指挥单位」——任务书里的猜测不成立。）

### 1.3 B 键 = Binding.rebuildSelect（废墟重建框选）
Binding.java **L33** 原文：
```java
rebuildSelect = KeyBind.add("rebuild_select", KeyCode.b),
```
全文件仅此一处绑 `KeyCode.b`。**含义：按住 B 拖拽 → 框选区域，松开把该区域内
己方被毁方块的重建计划重新入队 + 尝试修复 derelict（废墟）建筑。**
（InputHandler.java L2150 `isRebuildSelecting()` 也直接 keyDown 该绑定。）

### 1.4 DesktopInput.java 中 F/B 的完整行为（行号）
| Java 行 | 行为 | 移植位置 |
|---|---|---|
| L616-619 | `(keyTap(schematicSelect) \|\| keyTap(rebuildSelect)) && !scene.hasKeyboard() && mode != breaking` → `schemX/schemY = rawCursorX/rawCursorY`（两键共用同一拖拽起点） | inputhandler.ts L1540-1543 |
| L626-645 | 松开处理：F release → `lastSchematic = schematics.create(schemX,schemY,rawCursor…)` + `useSchematic()`；空捕获清 null；B release → `rebuildArea(...)`。链式拖拽：松开一键时若另一键仍按住，schemX/Y 保持（L633-636/L640-643） | L1552-1571 |
| L621-624 | `keyTap(clearBuilding) \|\| isPlacing()` → `lastSchematic=null; selectPlans.clear()` | Q 分支 L952-956；isPlacing 半句收进 pickBlock L1969-1973 |
| L743-750 | 右键按下进入 breaking 时也把 schemX/Y 设到 rawCursor（为 L771 的 F-hold 复制拖拽做准备） | L1753-1759 |
| L771-775 | breakBlock release 且 F 仍按住 → 先 create schematic 再 removeSelection | L1775-1779 |
| L789-793 | `removeSelection(..., F按住 ? maxSchematicSize(64) : maxLength)`，随后若有 schematic → useSchematic（破坏+复制拖拽） | L1783-1790 |
| drawTop L134-144 | breaking 预览在 F 按住+schemX 武装时钳到 64；非 breaking 时 F 按住画 drawSelection，否则 B 按住画 drawRebuildSelection | L5169-5190 |
| InputHandler.java L2327-2351 | `rebuildArea(x1,y1,x2,y2)`：normalizeArea(…,999999999) → 与团队 BlockPlan 足印重叠者 `player.unit().addBuild(BuildPlan…)` → 逐 tile `tryRepairDerelict`（intSet 去重） | rebuildArea L3420-3455 |

## 2. 现有 TS 实现 1:1 审计结论
逐条比对（上表右列），全部齐备，无缺口：
- 分发键值风格与现有一致：`input.keyTap(KeyCode.f)`/`keyRelease(KeyCode.b)`（arc KeyCode.f='f'，input.ts L112/L84；DOM code `KeyF/KeyB` 映射 input.ts L349-350）。
- `drawSchematicSelection`(L5720)/`drawRebuildSelection`(L5743，含团队重建计划+derelict 高亮两个 pass) 已存在。
- `createSchematicFromWorld`（dialogs-schematics）、`useSchematic`(L1999)、`rebuildArea`(L3420)、`tryRepairDerelict`(L4019)、`rebuildIntSet`(L429) 全部接好。
- 验收注意事项（W10-V1 经验）：**agent-browser 的 keydown 命令到不了游戏的 window 监听**，必须 `window.dispatchEvent(new KeyboardEvent(...))`。

## 3. 本轮变更
无代码变更——审计结论：**F/B 实现已完整存在**（见 §2），无需补代码。
（键位含义修正：F=schematicSelect / B=rebuildSelect，与任务书的两个猜测均不同，
以 Binding.java L33/L34 原文为准。）

## 4. 验收记录
- lint（仅本任务文件）：`bunx eslint src/game/mindustry/input/inputhandler.ts` → **0 error**。
- 全仓 `bun run lint`：1 error，位于 `src/game/mods/loader/manifest.ts:23`
  （`interface ModManifest extends FullModMeta {}` 空 interface——mods 波次的既有问题，
  且 mods/loader 目录当前正被并行代理编辑（content-parser.ts mtime 15:35），**不属于本任务、不代改**）。
- 浏览器验收：**被并行代理 W23-A1R 的在途回归阻塞**——其 15:41:28 提交（7622df1：
  ui.ts +`import { consolefrag }`、console.ts 重写 499 行、hud.ts 补丁）导致页面 boot
  失败：`ReferenceError: Cannot access 'world' before initialization`
  （chunk src_game_mindustry_game_fef17146，硬 reload 复现，两次）。等其修复后重试。

## 5. 遗留 / 移植声明
- schematic 选择框的「WxH (area)」字体标签未移植（inputhandler.ts L5716 注释，world-space 字体 pass 缺）——非 F/B 功能本体，维持原状。
- MobileInput 的 rebuildSelect 长按路径（PlaceMode.rebuildSelect）未移植（PlaceMode 枚举 L197 注释）——桌面 F/B 是本任务范围。
