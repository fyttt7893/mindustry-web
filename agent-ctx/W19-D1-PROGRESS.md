# W19-D1 PROGRESS — 无主缺口修复组（审计移交项执行）

- ID: W19-D1
- 任务: B1/B2/C2 审计报告中的 7 个无主文件缺口修复
- 所有权: blocks-def.ts / production.ts / buildblock.ts / mapobjectives.ts / storage.ts / turrets.ts / git 运维（均不在任何运行中代理所有权表内）
- 开始时间: 2025-01-30 (W19 波次)
- 状态: 进行中

## 修复清单（来自主控派发）
1. [P1] blocks-def.ts DuctRouter/OverflowDuct 缺 rotatedOutput=false（B1 P1-1）
2. [P1] 三处世界文本 Scl 除数错误（B2 F2）: production.ts L662 / buildblock.ts L721 / mapobjectives.ts L127
3. [P1] LiquidRouterBuild 缺 acceptLiquid（B1 P1-2，先 grep 定位实际文件）
4. [P2] turrets.ts scathe predictTarget（C2 D-T4）
5. [P2] git add -f mini-services/proxy/.env
6. [P3] 三处 setScale→restore 加 try/finally（B2 F3，与修复 2 同站点）

## 进度日志

### 2025-01-30 启动
- 读完 W19-SHARED-BRIEF.md + W19-B1.md + W19-B2.md + W19-C2.md
- 注意: B1 报告说 LiquidRouterBuild 在 distribution.ts L3021（A2 只读！）——需 grep 确认是否 storage.ts 有独立副本，否则移交
- Java 参考实际路径确认: /tmp/mindustry-ref/（无 mindustry/ 中间层，直接 core/src/...）

### [完成] 修复 1: blocks-def.ts rotatedOutput=false
- Java 佐证（全部亲读）:
  - DuctRouter.java L71-74: `rotatedOutput(x,y) → false`（rotate=true 但不旋转输出）
  - OverflowDuct.java L58-61: 同（underflow-duct 同类继承）
  - Blocks.java L2192/L2201/L2254: duct-router/overflow-duct/underflow-duct/surge-router(=StackRouter extends DuctRouter) 全部经这两个类
- Port 修改 content/blocks-def.ts:
  - DuctRouterBlock + `rotatedOutput(_x,_y){return false}`（L1506-1513）
  - OverflowDuctBlock + 同（L1548-1553）
  - StackRouterBlock extends DuctRouterBlock 自动继承 ✓（与 Java 一致）
- grep 确认 port blend 逻辑尊重该标志: distribution.ts `blockRotatedOutputAt` L1037-1042 调 `oblock.rotatedOutput(ox,oy)` 方法 → 方法 override 直接生效，**distribution.ts 无需改动**（lookingAtEither L1082 / blendsArmoredBase L1093 均走此路径）
- **顺手修复（同文件同模式，用户 #26）**: Java 4 个同类 `return false` override port 也缺:
  - WallCrafterBlock（Java WallCrafter.java L114-117）
  - BeamDrillBlock（Java BeamDrill.java L102-105）
  - HeaterGeneratorBlock（Java HeaterGenerator.java L33-36）
  - PayloadUnloaderBlock（Java PayloadUnloader.java L27-30）
  - （GenericCrafter.java L98-105 的 3-arg override 涉及 block.ts(A4)/distribution.ts(A2) 的 3-arg 机制——见最终报告"移交/相邻发现"，不越权）
- Java Duct.java 本身不 override（rotate=true→true 默认）——port DuctBlock 不需要 ✓
- 下一步: 修复 2+6（三处世界文本）
