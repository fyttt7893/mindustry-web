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

### [完成] 修复 2 + 6: 三处世界文本 Scl 除数 + try/finally（B2 F2+F3，#13 根因）
- 推导链（防误修，记录）: port 字体布局度量 = Java 物理/dpr（font.ts measureMetrics L812 `s = 1/rasterScale`），且 port 世界相机也是 CSS 空间（renderer.ts targetscale = Scl.sclx(4)，camera.width = cssW/camerascale；Java 物理 = CSS×dpr）→ 两侧同时 ÷dpr → **port 世界文本 scale 数值必须 === Java scale**，即除数 = Java 物理 Scl = port Scl.scl × dpr（= font.ts ctor sclJava L746）。桌面 Scl.scl=1 且 arc Scl.java L29 忽略 density → javaScl()=1，桌面行为逐字节不变 ✓
- javaScl 助手（font.ts 是 A8 所有权不可碰）→ 按主控指示放无主文件本地（3 份相同实现，注释互相注明同步关系；不新建跨文件 import 避免环）:
  - production.ts L649-668 `javaScl()`（Scl 从现有 @/game/arc/util/math import 追加）
  - buildblock.ts L84-102 `javaScl()`
  - mapobjectives.ts L102-124 `dprFactor()` + `javaScl()`（autoscale 的 camerascale 也要 ×dprFactor）
- 修改站点:
  - production.ts drawPlaceTextColored: `setScale(1/4/1)` → `setScale(1/4/javaScl())`（Java Block.java L542）+ try/finally（finally: setUseIntegerPositions(ints)+color 白+setScale(1)+Draw.reset()）
  - buildblock.ts ConstructBuild.drawSelect: 同上（finally: setUseIntegerPositions+setScale(1)）
  - mapobjectives.ts worldLabelDrawAt: `setScale(0.25*fontSize/Scl.scl/(autoscale?0.2*camerascale()+0.05:1))` → `setScale(0.25*fontSize/javaScl()/(autoscale?0.2*camerascale()*dprFactor()+0.05:1))`（Java WorldLabelComp.java L77/L103-107；autoscale 分支 camerascale 同转 Java 空间）+ try/finally（finally: Draw.reset+setScale(1)+setUseIntegerPositions+Draw.z(z)）
- F3 依据: FontData.setScale 是相对累乘（font.ts L168-182），port 渲染循环按回调吞异常（blockrenderer.ts L210）→ 异常时字体永久滞留 1/8 缩放 = "文字消失图标还在"
- 桌面回归: 三处 javaScl()≡1（Scl.scl=1、__mindustryMobile__≠true），桌面渲染零变化

### [完成] 修复 4: turrets.ts scathe predictTarget（C2 D-T4）
- Java 佐证: Turret.java L464 `if(predictTarget && bullet.speed >= 0.01f)`（L105 字段默认 true）；Blocks.java L5215 scathe `predictTarget = false`（导弹追踪弹，预判会双重提前）
- Port 修改 world/blocks/turrets.ts:
  - TurretStats 接口 + `predictTarget?: boolean`（L205-208）
  - targetPosition L1087: `if (bullet.speed >= 0.01)` → `if (st<TurretStats>(this.block).predictTarget !== false && bullet.speed >= 0.01)`
  - 数据链确认: blocks-def.ts TurretBlock L2332 `predictTarget = true` 默认 + blocks.ts L4463 scathe `b.predictTarget = false` 已在（st() 直读 Block 实例字段）✓
  - L2379 第二个 targetPosition（TractorBeamTurret）有意不预测（peekAmmo 恒 null）——不受影响 ✓
- 两处调用点（updateTile L894 / Java L398+L578 同构）均经此方法，flag 内聚 ✓

### [重要修正] 修复 2 公式与 B2 移交建议的偏差（实现前发现，已按 1:1 原则修正）
- **B2 F2 建议的除数 `Scl.scl × dpr`（=font.ts sclJava）经三重推导证伪**，已改用正确公式 `÷Scl.scl`（CSS 空间）+ camerascale 项 ×dprFactor()：
  1. **代数推导**: 世界四边形高度 = 字形度量 × scale（两系统同构，相机空间约掉相消）。Java: metrics_phys × (1/4/Scl_java)。Port: metrics_css × sx = (metrics_phys/dpr) × sx。相等 ⇒ sx = (dpr/4)/Scl_java = (1/4)/Scl.scl_css（font.ts measureMetrics L812 `s=1/rasterScale`、glyph w/h L994 `srcW*s` 证实 metrics 已 ÷dpr；loadFonts 在 boot 后调用，__mindustryMobile__ 已置位）
  2. **不变量交叉验证**: Java 1/4/Scl_java = 1/camerascale_java（camerascale=4×Scl）——即 drawPlaceText 世界文本屏上尺寸 ≡ UI 字体屏上尺寸（Scl 补偿设计）。Port 同不变量 ⇒ sx = 1/camerascale_css = 1/(4×Scl.scl) = 1/4/Scl.scl ✓
  3. **反证 B2**: B2 公式 sx=0.125(dpr3) ⇒ 世界高度 = 8.33×0.125 = 1.04 世界单位 vs Java 3.125 —— 3× 过小。B2 F2 表按 "port 度量=Java 物理值" 推算"2× 过大"，但其自身管线表 §1 行 2/6 明载 port 度量 = 物理/dpr，前提与结论自相矛盾
- **实际 bug 方向修正**: production/buildblock 修复前 ÷1 在移动端是 **1.5× 过小**（非 B2 说的 2× 过大）；用户 #13 "还是字体很大" 的真正解释 = W17-A11 修复曾随 §0 灾难丢失（用户测试的是 W16 旧部署，4× 过大），镜像 merge 后桌面已正确，本次修复的是移动端残差
- **mapobjectives**: Scl 项原代码 `÷Scl.scl` 本来就对（B2 的"非 autoscale 3× 过大"判断有误）；真正缺的是 **autoscale 分支 camerascale 未 ×dpr**（0.583 vs Java 1.65，~2.8× 过大）——已修
- tsc: 我的 5 个文件 0 错误（src/ 唯一报错在 inputhandler.ts L937 = A5 现役文件，与本组无关）；eslint 全仓库 0 错误
- **请主控复核此偏差**（如维持 B2 原案需回退 `1/4/Scl.scl` → `1/4/(Scl.scl*dpr)`，但那会使移动端文本 3× 过小于原版）

### [移交] 修复 3: LiquidRouterBuild.acceptLiquid（B1 P1-2）→ A2
- grep 确认: LiquidRouterBuild **在 distribution.ts L3021（A2 独占，只读）**，不在 storage.ts——按主控预案移交
- 佐证: Java LiquidRouter.java L40-43 `acceptLiquid → (liquids.current()==liquid || liquids.currentAmount()<0.2f)`；port 基类 building.ts L1386-1388 `hasLiquids && consumesLiquid(liquid)` → 6 块（apply.ts L383-384: liquid-router/container/tank + reinforced×3）恒拒收
- **给 A2 的精确修法**（distribution.ts LiquidRouterBuild 内，紧跟 updateTile 后插入）:
  ```ts
  // Java LiquidRouterBuild.acceptLiquid (LiquidRouter.java L40-43) — no
  // consumer involved: accept same liquid or nearly empty.
  acceptLiquid(_source: Building, liquid: Liquid): boolean {
    return this.liquids!.current() === liquid || this.liquids!.currentAmount() < 0.2;
  }
  ```
- 不走 apply.ts 变通（A2 正在编辑 distribution.ts，从共享文件 hack 子类注入会有竞态风险——正是 W18 TDZ 事故模式）
