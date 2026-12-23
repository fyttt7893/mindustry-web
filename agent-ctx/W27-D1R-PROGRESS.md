# W27-D1R 收尾进度（心跳）

Task: W27-D1R — UnitAssembler 收尾（P1，轮次预算 ≤80）
原 W27-D1 中断后的重派代理。工作区 /home/z/my-project，dev :3000 未动（无 build/重启）。

## 完成状态：全部任务收尾 ✅（轮次 ~28，未触顶）

### 接手核查（r2-r8）
- 原代理落盘重跑：sim **40/40**、static-asserts **19/19** — checkTier 矩阵校验 /
  tier 升级 / payload 经济 / progress 速率已 1:1 且验证通过（无需补分支）
- production.ts drawBlockPlace dispatcher 尾注释确认 UnitAssembler(+Module) 未接线

### 本轮改动（r9-r12）
1. `src/game/mindustry/world/blocks/production.ts`
   - import `UnitAssemblerModuleBlock`（blocks-def）+ `assemblerDrawPlace` /
     `assemblerModuleDrawPlace`（units.ts）
   - drawBlockPlace 末尾 +2 个 instanceof 分支（UnitAssemblerBlock → dashed
     area rect；UnitAssemblerModuleBlock → linked assembler 的 area）
   - 尾注释未接线清单同步移除 UnitAssembler(+Module)
2. `src/game/mindustry/world/blocks/units.ts` — drawPlace 头注释从"待接线"改为"已接线"

### 接线安全性论证（r13-r20）
- 间接链 units→drawf→renderer→launchanim→inputhandler→production 中的
  renderer→launchanim 为 **import type（编译期擦除）** → 运行时图 BFS 证实
  units.ts 不可达 production.ts → production→units 新边 **不构成运行时环**
- 两导入均为 `export function`（提升绑定），无模块级求值依赖；bun 全脚本实跑无异常

### 验证（r21-r28）
- 新脚本 `/tmp/w27-ops/scripts/w27d1r-drawplace-wiring.ts`：**16/16**
  （W1/W1b/W1c assembler ghost 三旋转 dashed rect 精确几何；W2 module ghost →
  linked assembler area；W2b 未链接位置零绘制；W3 dispatcher 隔离；T1-T9
  checkTier pass/fail 矩阵含 [2]→0、[1,3]→1 断档用例 + plan() clamp）
- 回归：sim 40/40、static 19/19（无回归）
- tsc `tsconfig.check.json` **0 错**；eslint src/ **0 错**（含改动 3 文件单独 lint 0）
- git：未执行 commit/push（仓库有环境自动快照进程，非本代理操作）

### 遗留
- agent-ctx/w27d1-scripts/w27d1-debug-probe.ts、w27d1-probe-tiles.ts 为原代理
  调试 scratch（不属交付验证面），保留不动
- 浏览器验收步骤写入 FINAL（本代理遵守浏览器锁未启动浏览器）
