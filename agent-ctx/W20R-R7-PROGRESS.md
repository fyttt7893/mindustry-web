# W20R-R7 进度 — v160.8 行为层增量移植（distribution/crafters/production/liquids/bullets/damage/effects）

- ID: W20-R7
- 任务: v160.8 行为层增量移植（独占域：world/blocks/distribution.ts, crafters.ts, production.ts, liquids.ts, entities/bullets.ts, entities/damage.ts, entities/effects.ts）
- 开始时间: 2026-11-19（W20-R 第二波）
- 参考库: v159.7=/home/z/mindustry-ref/mindustry, v160.8=/home/z/mindustry-ref-latest/mindustry

## 域内 Java 文件清单（来自 W20-A4-modified-files.txt）
- world/blocks/distribution/: Conveyor, DirectionalUnloader, Duct, ItemBridge, MassDriver, Router（其余 Junction/Sorter/OverflowGate 等未在修改清单，需抽查确认）
- world/blocks/production/: AttributeCrafter, GenericCrafter, HeatCrafter（Drill/WallDrill 等需抽查确认）
- world/blocks/liquids/: 未出现在修改清单（需抽查确认）
- entities/bullet/: BulletType, EmpBulletType, LaserBoltBulletType, LiquidBulletType, RailBulletType
- entities/: Damage.java, Effect.java
- entities/effect/: ParticleEffect.java
- entities/comp/BulletComp.java（若落点在 bullets.ts 则属我域）

## 步骤记录

### 步骤 0：初始化
- [x] 读 W20R-SHARED-BRIEF.md / W20-A4-PROGRESS.md / diff 清单
- [x] 建本进度文件

### 步骤 1：域内 diff 精读（全部实际 diff，v159.7 vs v160.8）
- distribution 包（6 文件有 diff；liquid/heat 包无 diff；Junction/Sorter/OverflowGate 等未改）：
  - Conveyor: draw 帧 `!state.rules.editor` 冻结（视觉）
  - DirectionalUnloader: content.items().get→content.item（纯 Java API 重构，无行为变化）
  - Duct: 新 capRegion + capped/backCapped 端盖绘制 + prev 跟踪（视觉；v159.7 图集无 duct-cap 贴图→优雅降级）
  - ItemBridge: 新字段 linkSameType/noAcceptDisabled + linkValid/positionsValid 重构 + acceptItem/acceptLiquid 禁用时拒收 + ctor 配置字段变化
  - MassDriver: load() 双载 bullet（资源加载基建）+ stats 格式
  - Router: **每物品 cycles 轮转计数**（修复 #12471）+ 受控分支不再写 rotation
- production 包（3 文件）：
  - AttributeCrafter: 新字段 outputScale/displayScaledOutput + outputMultiplier()/scaleOutput() + drawPlace/setBars/setStats 重构
  - GenericCrafter: **outputAccumulator 小数产出累加器** + scaleOutput 钩子（shouldConsume/craft/dumpOutputs/getProgressIncrease 液体满进度限制全部走 scaleOutput）
  - HeatCrafter: 新 status() → noInput
- entities/bullet（5 文件）：
  - BulletType: 新字段 laserBullet/unitSort/statusChance；hitEntity 击退× knockbackMultiplier + 状态按 statusChance 概率；splash 状态带 chance；**updateHoming 重排（aimTile 优先于 heals——JS 已天然如此，无需改）**；createBullet 触发 bulletCreateEvent（事件基建）
  - LaserBoltBulletType: laserBullet=true
  - LiquidBulletType: 灭火强度 ×(heatCapacity/0.4)
  - RailBulletType: handlePierce 命中点投影到弹道线
  - EmpBulletType: EMP 状态按 statusChance
- entities/Damage: **collideLine 用 raycastEachNoDiagonalWorld（激光不再穿对角墙缝）** + status() 新 chance 参数
- entities/Effect: `initialized` 加 transient（序列化基建，跳过）
- entities/effect/ParticleEffect: 8 个新字段（width/height/colorInterp 系列）——**v160.8 vanilla 无任何使用者（Fx 全部是闭包）**，跳过
- entities/Lightning: 闪电子弹携带 hitter.owner + data=null；hitter.pierceCap 截断链；furthest 需 within(hitRange*2)
- entities/Fires: +Events.fire(Trigger.fireCreate)（仅 HintsFragment 消费，JS 未移植 hints，跳过）
- entities/comp/BulletComp: tileRaycast 中 laserBullet+absorbLasers 吸收
- content/Fx.java（落点 effects.ts 我域）: 新 unitMine 特效 + shieldBreak 支持 ForceProjector(sides/shieldRotation) + pulverize* color 提升（纯重构无视觉变化）
- 他人域/未认领文件 diff 摘要已采集（BuildingComp/StatusComp/MinerComp/WeaponsComp/UnitSorts/EntityCollisions/Block/Build/Tile/ItemModule/LiquidModule/Floor/ItemSource/LiquidSource/consumers/power 系）→ 移交清单

### 步骤 2：实施（全部带 Java 行号注释）

**entities/bullets.ts**：
- BulletType + laserBullet/statusChance/unitSort 字段（BulletType.java L68/L123-127）
- hitEntity: 击退 ×unit.type.knockbackMultiplier（<=0 跳过）+ statusChance 概率门（L513-523）
- createSplashDamage → Damage.status(..., statusChance)（L611）
- Damage.status（bullets.ts 本地版）+ chance 参数（Damage.java L471-483）
- 本地实现 raycastEachNoDiagonalWorld（World.java L563-581；world.ts 非我域故本地实现）+ collideLine 换用（Damage.java L266）
- Bullet.tileRaycast + laserBullet 吸收检查（BulletComp.java L295-299）
- LaserBoltBulletType ctor laserBullet=true（LaserBoltBulletType.java L19）
- LiquidBulletType.hitBullet 灭火强度 ×(heatCapacity/0.4)（LiquidBulletType.java L99）
- RailBulletType.handlePierce 命中点投影（RailBulletType.java L40-44；arc 3 参 trnsx 旋转矢量语义手写展开）
- EmpBulletType.hitBullet statusChance 门（EmpBulletType.java L61-63）
- createLightningBolt: owner=hitter.owner/data=null（Lightning.java L50-51）+ pierceCap 截断（L83-85）+ furthest.within(hitRange*2)（L89）；LightningHitter 接口 + owner/pierceCap
- updateHoming：v160.8 重排在 JS 已天然成立（aimTile 本就优先、heals 分支从未移植）——仅注释说明，不改

**entities/damage.ts**：
- Damage.status + chance 参数（Damage.java L471-483）

**entities/effects.ts**：
- 新 Fx.unitMine（Fx.java v160.8 L2521-2526；供 R1 的 MinerComp 移植消费）
- shieldBreak 重写：data 支持 ForceProjector(sides+shieldRotation) / ForceFieldAbility(sides+rotation)，fallback 6 边/6 旋转（Java 原样，含其 6 的笔误值）（Fx.java L2815-2822）

**world/blocks/distribution.ts**：
- ConveyorBuild.draw: frame 加 !state.rules.editor（Conveyor.java v160.8 L145）+ state import
- RouterBuild: cycles 每物品计数（Router.java L31/L121-127，修复 #12471）+ 受控分支不再写 rotation（L112）
- ItemBridgeBuild: linkValid/positionsValid 按 linkSameType 重构（ItemBridge.java L150-180，vanilla 默认下行为不变）+ acceptItem/acceptLiquid noAcceptDisabled（L438/L444-450）+ ItemBridgeStats 接口补 linkSameType/noAcceptDisabled
- DuctBuild: prev/capped/backCapped（Duct.java L264-266）+ drawDuct 端盖绘制（L179-183，cachedRegion null 检查=capRegion.found()；v159.7 图集无 duct-cap→不可见，升级图集后自动生效）

**world/blocks/production.ts**：
- GenericCrafterBuild: outputAccumulator（GenericCrafter.java L191）+ scaleOutput 钩子（L304-306）+ outputMultiplier（AttributeCrafter.java L95-97）+ shouldConsume scaleOutput（L208）+ craft 累加器产出入库（L310-325）+ dumpOutputs 按缩放量循环（L338-341）+ **getProgressIncrease 补齐液体满进度限制块**（L272-286，v159.7 就有但 JS 未移植的缺口，v160.8 版含 scaleOutput）
- GenericCrafterStats 接口 + displayScaledOutput/outputScale
- attributeCrafterDrawPlace: v160.8 双行（efficiency + yield）+ boostScale<=0/outputScale<=0 隐藏条件（AttributeCrafter.java L37-50）；bar.yield 键在 v159.7 图集缺失→显示原键名（图集升级后自愈）

**world/blocks/heat.ts**（仅 HeatCrafter 段——任务书明示 HeatCrafter 属我域）：
- HeatCrafterBuild.status() 覆写 → noInput（HeatCrafter.java v160.8 L56-59）+ BlockStatus import

### 步骤 3：验证
- eslint（bun run lint）：全绿（0 错误）
- tsc（bunx tsc --noEmit -p tsconfig.check.json）：**全局 0 错误**（首轮 6 个错误全为我引入——DuctBuild 空值窄化/ItemBridgeBlock 未导入改用 build instanceof 等价式/outputMultiplier null 守卫——修复后全绿）
- dev :3000 HTTP 200，dev.log 无编译错误，未重启
- 浏览器抽查：锁被 R1（持满 20 分钟）→R4 连续占用，按简报§3 降级静态验证（所有改动带 Java 行号 1:1、无模块求值期副作用）
- 新建文件 90 秒存活检查：PROGRESS.md/报告均在 ✅

### 步骤 4：最终报告
- 已写 /home/z/my-project/agent-ctx/W20R-R7.md（域内移植表/移交清单/不移植清单/资产依赖提示/验证状态）
- R7 任务完成

