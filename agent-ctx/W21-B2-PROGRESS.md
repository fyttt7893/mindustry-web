# W21-B2 PROGRESS — 单位 update 链与 AI 行为深度审计（Issue 4 泛化）

- ID: W21-B2（单位实体 update 状态机与通用 AI 行为域；A4 管输入/指挥链，B2 管 update/AI）
- 开始: epoch 1797137000 附近（2026-12-12 11:10 UTC）
- 日志（增量追加）:

## Round 0 — 启动
- 已读 W21-SHARED-BRIEF.md（地面规则：无浏览器、tsc/lint 全绿、Java 引用带行号、独占文件清单）。
- 已读 W21-A4.md（指挥链/附身已完整交付；repair-ai holdPosition 字符串 BUG 已修；移交：unit.ts 默认 attack 状态机近似 → B2 域）。
- 已读 W21-A5-PROGRESS.md（begin/respawn 重复 spawn 已在 inputhandler.ts 修复；unit.ts begin/respawn 段勿动）。
- 独占文件：entities/unit.ts（update/weapon/kill 段）、entities/physics.ts、ai/**（command-ai.ts 除外）、game/waves.ts。
- 静态基线：开始前先跑 lint/tsc 确认绿。

## Round 1 — Java 基准阅读（完成）
- UnitComp.java update() 全链 L652-852 逐行读完；AIController.java 全文；FlyingAI/GroundAI 全文；
  Weapon.java 全文（type/Weapon.java）；WaveSpawner/SpawnGroup/Waves.java（布局抽查 13 组全对）；
  PhysicsProcess.java 全文；UnderwaterMoveComp L24-27；TankComp/CrawlComp/WaterCrawlComp；
  StatusComp/VelComp/WeaponsComp/ElevationMoveComp；Units.getCap/unitCapDeath/unitEnvDeath/unitDespawn；
  BulletType.create L907-948（spawnUnit shooter 传递）；Floor.java walkEffect/walkSound/drownUpdateEffect 默认值。
- **任务书查证更正**：v159.7 / v160.8 / MindustryX 均无 `updateUnitState`、`retreat()` 方法、`retreatMultiplier`
  （rg 三库 0 命中）——"retreat" 行为实际分散在 BuilderAI（retreatDst=110/retreatDelay=2s）与
  RepairAI（retreatDst=160/fleeRange=310/retreatDelay=3s），circle/circleAttack 在 AIController L318-369。
- UnitType.update(Unit) 基类为空（L687-689，core 无覆写）→ JS 缺失 = no-op 等价。
- `landed()` v159.7 无调用者（dead code）。`resupplyTime` 无消费者（grep 全库仅声明）。

## Round 2 — JS 审计结论（关键偏差清单）
unit.ts update 链缺失（将修）：spawnedByCore despawn(L848-851)、NaN-health kill(L697-700)、
着陆 Fx.unitLand(L707-715)、行走涟漪/涉水声(L717-726)、出生点排斥(L772-780)、env 死亡(L751-754)、
loopSound/moveSound(L741-748)、heal 闪光 wasHealed 语义(L730-734)、drownUpdateEffect(L636-638)、
add() 单位上限(L592-601)、wobble(L94-97)；数值级：moving()/walked 的 arc isZero(len2<margin) 语义
（unit.ts prefRotation/moveAt/approach + physics.ts CrawlComp 四处阈值错）；circleAttack layer 近似
（应为 physics.collisionLayer，naval=underwater）；aicontroller.updateVisuals 缺 wobble/prefRotation。
结构性：默认 'attack' 状态机是 GroundAI/FlyingAI 近似（A4 移交#1）→ 本波修：ai/index.assignSpawnAI
给 AI 队未列类型挂真 GroundAI/FlyingAI（Java UnitType.java L278-281 prov）。
weapon（content/units.ts，非本任务文件）审计：update/shoot/bullet 1:1（velLen 单机近似已注释）；
两处移交：spawnUnit 导弹 shooter 传递（bullets.ts L1054 缺 MissileAI.shooter 赋值，Java BulletType L930-937；
content/units.ts L1013 TODO 同 L503）。physics.ts：1:1（collisionLayer naval→underwater 正确，
launcher.ts L562 已接线）。waves.ts：1:1（布局/生成/冲击波/spawnEffect 对齐；spawnEffect 的
spawnedByCore=false 为 port 私有行，Java 是 no-op unloaded()）。

## Round 3 — 修复实施（完成，23 项，全部带 Java 行号注释）
- unit.ts：17 项（§6 清单 ①-⑰）；aicontroller.ts ⑱⑲；ai/index.ts ⑳（默认 prov：AI 队未列类型挂真
  GroundAI/FlyingAI，resetController 同步 prov 语义）；flying-follow-ai.ts ㉑；physics.ts ㉒；waves.ts ㉓。
- 修复中发现的次生问题均已处理：tile/floor 变量复用（Java L704-705 单次捕获语义）、wobble 的
  Mathf.sin(x,25,0.05) 3 参语义（首版漏 /25 已自纠）。
- 并发情况：world/blocks/units.ts（W21-B1 draw 域）与 mods/mdtx/*（W21-A6）并发编辑中；期间 tsc 曾出现
  B1 的 queueZDraw 12 错（B1 已自行修复，全项目 tsc 现 0 错误）；lint 剩 overlayui.ts L253 一处归 A6。

## Round 4 — 验证
- bunx tsc --noEmit -p tsconfig.check.json: **EXIT 0（全项目 0 错误）**（B1 并发错误已消）
- bun run lint: 本任务文件 0 错误；全项目唯一剩余 = mods/mdtx/overlayui.ts L253（A6 域并发中，非本任务）
- curl dev :3000: 200；dev.log 无编译错误（本波多次增量编译全 ✓）
- 禁浏览器遵守；模块环 unit.ts→waves.ts 为图内既有边的直连（ai/index 已运行时引入 waves），无新增环
- 最终报告：agent-ctx/W21-B2.md（审计矩阵/修复清单/移交/V2 建议）
- 待办：收尾复检 lint（若 A6 已修 overlayui 则全绿）+ 新建文件 90 秒复核

