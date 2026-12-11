# W20-A4 进度 — v159.7 → v160.8 版本升级 diff 分析与增量移植

- ID: W20-A4
- 任务: New Req 2（版本升级）——拉取官方最新 release v160.8 源码，对比当前 JS 版本差异，增量移植或覆盖升级
- 独占文件: content/units.ts, content/blocks-def.ts, core/vars.ts（仅版本字段段；URL 参数段归 A3）
- 开始时间: 2026-11-18（W20 波次）

## 步骤记录

### 步骤 0：初始化
- [x] 读 W20-SHARED-BRIEF.md
- [x] 建本进度文件
- [ ] 全量 diff v159.7 vs v160.8

### 步骤 1：全量 diff 完成
- core/src: 220 个修改文件 + 16 个新增文件（7 个顶层新 Java + ui/builder/ 9 个）+ 0 删除；server/src: 2 个修改（ServerControl/ServerLauncher）
- 修改文件按子系统: world 57 / entities 29 / ui 26 / io 15 / logic 14 / mod 11 / editor 10 / core 9 / type 6 / net 6 / maps 6 / ai 6 / game 5 / input 4 / service 3 / graphics 3 / content 3 / async 3 / ctype 1 / audio 1 / root 2
- diff 明细存 agent-ctx/W20-A4-diff-core.txt 与 W20-A4-modified-files.txt
- 新增文件: ai/types/NoAI.java, entities/comp/TargetDummyComp.java, entities/effect/TriangleEffect.java, logic/LDrawable.java, logic/LPrintable.java, ui/Elems.java, ui/builder/(9 files: MenuBuilder/MenuResult/UiBuilder/UiDslParser/UiDslWriter/UiHotReload/UiKey/UiStyleLookup/UiTreeBuilder), world/blocks/defense/TargetDummy.java

### 步骤 2：关键 diff 分析（内容数值层 — 我的独占域）
- content/UnitTypes.java (153 行 diff):
  - 新单位 dummy（NoAI 控制器、hidden、internal）
  - 装甲大改: scepter 10→20, reign 18→30, vela 9→16, corvus 9→14, spiroct 5→9, arkyid 6→14, toxopid 13→22, antumbra 9→17, eclipse 13→22, quad 8→10, oct 16→20, navanax 16→20
  - nova: boostMultiplier 1.5→2, health 120→200, 修复场重做(20/120/100+smartHeal), heal-weapon reload 24→30, 弹丸 pierce/pierceCap 2
  - spiroct 武器 sapStrength 0.5→0.4 / 0.8→0.7; poly buildSpeed 0.5→0.4
  - navanax EMP: damage 60→110, splashDamage 70→110
  - alpha/beta/gamma 弹丸 buildingDamageMultiplier 0.01→0
- content/Blocks.java (143 行 diff): 新方块 target-dummy; conveyor speed 0.046→0.035; thoriumReactor health 700→1400 heating 0.02→0.005 +coolantPower 0.125; arc damage 20→12 +coolantMultiplier 30; cyclone rotateSpeed 10→7; spectre rotateSpeed 2→1.5; meltdown/segment/swarmer +rotateSpeed; erekir 载荷方块成本/属性多改; smallDeconstructor/deconstructor itemBuffer+separateItemCapacity; largeConstructor buildSpeed 0.75→5; space floor supportsBeingOverlaid=false; bridgeConduit/phaseConduit noAcceptDisabled=true; 四个重构器 showAllCommands=false
- 家族类新字段（blocks-def.ts 落地）: Floor.supportsBeingOverlaid, ItemBridge.linkSameType/noAcceptDisabled, PowerGenerator.explosionBreaksProps/explosionScorchSize/explosionIgnitionChance/explosionScaleIgnitionChance/explosionSpeed/explosionFireballs, NuclearReactor.heatOutput 15→8/heatConsumeRate, AttributeCrafter.outputScale/displayScaledOutput, Reconstructor.showAllCommands, PayloadDeconstructor.itemBuffer, Turret.extraVelocity/lifeRnd/extraLife, Weapon.lifeRnd/extraLife/maxShootVelocity, UnitType.knockbackMultiplier, BulletType.laserBullet/unitSort/statusChance, RepairFieldAbility 7 个 smartHeal 字段, ShieldArcAbility.pushDiffLayer
- 版本: build.gradle versionNumber='8'/release/official 两版一致; v160.8 = build 160 revision 8（任务给定; assets/version.properties 未检出）

### 步骤 3：实施（进行中）

### 步骤 4：core/vars.ts 版本字段升级 ✅
- number '159.7'→'160.8', build 159→160, revision 7→8, commitHash 'c9686eb5'→'19a0f40d'（v160.8 git tag 提交，"Fixed #12776"）
- 注释更新为 v160.8；UI（mainmenu Version.combined / loadrenderer Version.buildString）自动跟随
- 未动 URL 参数段（归 A3）

### 步骤 5：content/units.ts 增量移植 ✅（lint 通过）
类级字段新增（带 Java 行号注释）:
- RepairFieldAbility: maxTargets/-1, smartHeal/false, smartHealPercent/0, smartHealStrength/1, smartDowntime/480, smartInterval/20, randDesync/-1
- Weapon: lifeRnd/0, extraLife/0, maxShootVelocity/-1
- UnitType: knockbackMultiplier/1
- aiControllerName 联合类型 + 'no'（NoAI）
单位数值同步（全部带 v160.8 Java 行号注释）:
- 装甲 12 处: scepter 10→20(L195), reign 18→30(L296), vela 9→16(L517), corvus 9→14(L588), spiroct 5→9(L756), arkyid 6→14(L815), toxopid 13→22(L919), antumbra 9→17(L1195), eclipse 13→22(L1274), quad 8→10(L1474), oct 16→20(L1550), navanax 16→20(L2330)
- nova: boostMultiplier 1.5→2(L358), health 120→200(L361), 修复场 10/240/60 → 20/120/100+smartHeal+maxTargets6+sameTypeHealMult0.15+smartDowntime240(L364-371), heal-weapon reload 24→30(L381), 弹丸 pierce/pierceBuilding/pierceCap2(L387-389)
- spiroct 双武器 sapStrength 0.5→0.4(L777) / 0.8→0.7(L797)
- poly buildSpeed 0.5→0.4(L1374)
- navanax EMP damage 60→110(L2372), splashDamage 70→110(L2389)
- alpha/beta/gamma 弹丸 buildingDamageMultiplier 0.01→0(L2539/L2590/L2645)
新单位: dummy（TargetDummyc，UnitTypes.java L4635-4672）— 声明加在 latum 后（load 顺序最后→content id 与 Java 一致），定义加在 load() 尾部 assemblyDrone 后；hidden=true 不进数据库；drawBody 旋转绘制视觉细节未移植（注释说明）

### 步骤 6：content/blocks-def.ts 家族类字段增量 ✅（lint 通过）
- FloorBlock: + supportsBeingOverlaid=true（Floor.java L58；实例侧 space=false 进 backlog）
- ItemBridgeBlock: + linkSameType=true（L35）, + noAcceptDisabled=false（L42）
- PowerGeneratorBlock: + explosionBreaksProps/explosionScorchSize/explosionIgnitionChance/explosionScaleIgnitionChance/explosionSpeed/explosionFireballs（PowerGenerator.java L45-55，onExplosion 重做的数据面）
- NuclearReactorBlock: heatOutput 15→8（L33，per-side 语义）, + heatConsumeRate=10（L37）
- AttributeCrafter: + displayScaledOutput=true（L21）, + outputScale=0（L25）; displayEfficiencyScale 标 @deprecated（v160.8 从 AttributeCrafter 移除、ThermalGenerator 保留；JS 因 blocks.ts:3152 等读取暂保留字段）
- TurretBlock: + extraVelocity/lifeRnd/extraLife（Turret.java L61-65）
- ReconstructorBlock: + showAllCommands=true（L42）
- PayloadDeconstructorBlock: + itemBuffer=0（L24）
- PayloadBlockDef: payloadRotateSpeed 5→3（PayloadBlock.java L18）
- TractorBeamTurretBlock: + statusChance=1（L33）
- ForceProjectorBlock: + forceShrinkEffect='forceShrink'（L51）

### 步骤 7：验证与收尾 ✅
- lint: units.ts / blocks-def.ts / vars.ts 全部 0 错误（exit 0）
- tsc 全量一次: 我的 3 个文件 0 错误；全局 4 错误均在他人文件（hud.ts:2907=B2、payloads.ts:2280/2352/2725=A6 在写），非我引入，已在最终报告移交
- 未执行任何 git 写操作；改动已由自动备份循环上云
- 最终报告已写: agent-ctx/W20-A4.md（diff 统计/增量明细/版本升级/分级 backlog/验证状态/移交说明）
- 结论: A4 任务完成。P0 方块实例值（blocks.ts 只读）+ 行为层（各所有者文件）全部结构化移交
