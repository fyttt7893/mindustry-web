# W27-D1R — UnitAssembler 收尾最终报告

Task: W27-D1R（P1）· 轮次 ~28/80 · 工作区 /home/z/my-project
原任务：接手被中断的 W27-D1（UnitAssembler 移植半成品），完成矩阵校验/tier 升级 1:1、
drawPlace 接线、验证、tsc/lint 双 0。

## 一、原 W27-D1 状态说明（补写）

原代理在 units.ts 已 1:1 落盘并验证了 UnitAssembler/UnitAssemblerModule 的全部核心行为，
但**未写 PROGRESS/FINAL 即中断**（其 units.ts 注释引用了不存在的 W27-D1-FINAL.md §Wiring note）。
本代理重跑其全部脚本确认接手基线：

| 落盘 | 内容 | 验证 |
|---|---|---|
| units.ts L952-1557 | UnitAssemblerBuild 全量：getUnitSpawn/moduleFits/updateModules/removeModule/**checkTier**/plan()/updateTile（drone 生成+moveInPayload→yeetPayload+perimeter 编队+wasOccupied+progress 速率）/spawned/yeetPayload/acceptPayload/write-read | sim **40/40** |
| units.ts L1618-1725 | UnitAssemblerModuleBuild：findLink/acceptPayload 委托/updateTile yeet/draw/drawSelect | sim C3/D6 |
| units.ts L1559-1594 | Drawf.dashRect/dashRectBasic + initCapacities | static **19/19** |
| units.ts L1746-1776 | assemblerBlockGetRect + assemblerDrawPlace + assemblerModuleDrawPlace（**待接线**——中断点） | static S5 |
| blocks-def.ts L2823-2827 | UnitAssemblerModuleBlock `tier = 1`（Java L22） | static S4 |
| production.ts L900-973 | canPlaceOn 门（area 重叠 / moduleFits 链） | sim B1-B8 |
| agent-ctx/w27d1-scripts/ | assembler-sim.ts(40 checks) + static-asserts.ts(19 checks) + 2 个调试 scratch（debug-probe/probe-tiles，非交付面） | 重跑全绿 |

**矩阵校验 1:1 核对结论**（对照 /home/z/mindustry-ref/Mindustry-160.8/.../UnitAssembler.java）：
- checkTier（Java L367-381）= units.ts L1050-1062：tier 排序 + 连续走查（tier==max 或
  max+1 才前进，断档 break）——**已存在**，本代理补测失败矩阵（见下）
- area 覆盖 = moduleFits 相对方位 + Chebyshev 距离（L342-355，B5-B8/S6b）+ canPlaceOn
  面积重叠（L101-107，B4）——**已存在**
- tier 升级对产量影响：plan() clamp（L387-390 → C2/C6/C9）、tier 变化 progress 归零
  （L445-452 → C8）、progress 速率 = edelta·unitBuildSpeed·eff/plan.time（L531 → E2）——**已存在**
- updateTile 组装流程（读 payload→yeet→area seq、consume、按 unit 产出 + 产物落地
  targetBuild payload 交接）——**已存在**（D2-D13），无缺失分支

## 二、W27-D1R 完成内容

### 1. drawPlace 接线（本轮代码改动）
- `src/game/mindustry/world/blocks/production.ts`
  - L25 blocks-def import 追加 `UnitAssemblerModuleBlock`
  - L38 新增 `import { assemblerDrawPlace, assemblerModuleDrawPlace } from './units'`
  - drawBlockPlace dispatcher 追加 2 个 instanceof 分支（L1612-1626）：
    `UnitAssemblerBlock` → `assemblerDrawPlace(block,x,y,rotation,valid)`
    （Java UnitAssembler.drawPlace L86-98，dashed 构造区 rect，valid 绿/invalid 红）
    `UnitAssemblerModuleBlock` → `assemblerModuleDrawPlace(block,x,y,rotation)`
    （Java UnitAssemblerModule.drawPlace L39-46，画其所链接 assembler 的构造区）
  - super.drawPlace 链（Block.drawPotentialLinks）由 dispatcher 无条件调用的
    drawPowerBlockPlace 承担（W12-A3c 既有约定），分支只补 area 覆盖层
  - 尾注释"未接线清单"同步移除 UnitAssembler(+Module)
- `src/game/mindustry/world/blocks/units.ts` L1727-1742 头注释从"待接线"更新为"已接线（W27-D1R）"
- 无运行时 import 环：唯一回边链 units→drawf→renderer→launchanim→inputhandler→production 中
  renderer→launchanim 为 `import type`（擦除）；运行时值图 BFS 证实 units 不可达 production。
  两导入均为 `export function`（提升绑定），bun 实跑无异常。

### 2. 验证（代码级，全部通过）
- **新** `/tmp/w27-ops/scripts/w27d1r-drawplace-wiring.ts` — **16/16**
  - W1/W1b/W1c：assembler ghost 的 dashed area rect 精确几何（rot0 东推 72、rot2 西推；
    valid 只改色）——通过 Lines.dashLine spy（Drawf.dashRect 的叶子原语）+ stub batch 无头渲染
  - W2：module ghost 画出 linked assembler 的 area；W2b 未链接位置零绘制（getLink==null）
  - W3：dispatcher 隔离（router ghost 零 dashed rect）
  - T1-T9：**checkTier pass/fail 矩阵**（stub modules 直推）：
    [1]→1 ✓、[1,1]→1 ✓、[1,2]→2 ✓（连续）、**[2]→0（失败：缺 tier1）**、
    **[1,3]→1（失败：3 断档）**、[3,1]→1（先排序）、[]→0、[2,1]→2；失败矩阵下
    plan() clamp 回 tier0 → vanquish
- 回归：`agent-ctx/w27d1-scripts/w27d1-assembler-sim.ts` **40/40**；
  `agent-ctx/w27d1-scripts/w27d1-static-asserts.ts` **19/19**
- `npx tsc --noEmit -p tsconfig.check.json` → **0 错**；`npx eslint src/` → **0 错**

### 3. 约束遵守
- dev :3000 未动、无 build/重启；未启动 Chrome/Xvfb/agent-browser（浏览器锁遵守）
- 临时文件仅 /tmp/w27-ops/scripts/ 与 agent-ctx/；git 无 commit/push（仓库的环境自动快照
  进程自行落盘，非本代理操作）
- 文件域：units.ts（仅注释）、production.ts drawBlockPlace dispatcher（+imports）、
  blocks-def.ts（0 改动）；未触碰 mdtx/java-shim/net/hud/inputhandler/physics/legacy-saves

## 三、主控浏览器验收步骤（供主控执行，本代理未开浏览器）
1. `:3000` 载入 Erekir→Onset 存档，建造菜单选 **Reconstruction Tank Assembler（tank-assembler）**
2. 空地悬停放置：应见**虚线 13×13 构造区矩形**（可放=accent 青绿；与其他 assembler 区域
   重叠/越界=红色）
3. 放下 assembler 后选 **Basic Assembler Module**，在构造区北边缘（moduleFits 位置、朝区内）
   悬停：应显示**所链 assembler 的构造区虚线**；远离任何 assembler 悬停：无任何 area 绘制且不可放置（红）
4. （已有 sim 覆盖）tier-1 模块就位后产量计划从 vanquish 切 conquer；拔除模块 tier 回落、
   progress 归零

## 四、交付文件清单
- 改动：`src/game/mindustry/world/blocks/production.ts`（+imports、+2 dispatcher 分支、尾注释）
- 改动：`src/game/mindustry/world/blocks/units.ts`（drawPlace 头注释 L1727-1742）
- 复用未改：`src/game/mindustry/content/blocks-def.ts`（tier 字段，原代理已落盘）
- 新验证：`/tmp/w27-ops/scripts/w27d1r-drawplace-wiring.ts`（16 checks）
- 复跑原代理脚本：`agent-ctx/w27d1-scripts/w27d1-assembler-sim.ts`（40）、
  `w27d1-static-asserts.ts`（19）；同目录 debug-probe/probe-tiles 为调试 scratch
- 心跳：`agent-ctx/W27-D1R-PROGRESS.md`

W27-D1R 完成。UnitAssembler 族（assembler/module）矩阵校验、tier 升级、组装流程、
drawPlace 全链路 1:1 且全绿。
