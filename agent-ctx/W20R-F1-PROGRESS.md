# W20R-F1 进度 — R8 审计 P0/P1 修复（单位计数链/intersect/enemies 口径）

- ID: W20-R-F1（W20-F1）
- 任务: 修复 R8 审计 P0/P1（D1 单位计数链断裂 → D2 intersect attackAfterWaves → D3 enemies 口径），时间允许做 P2（D5/D6/D7），D9 确认移交
- 所有权（独占）: src/game/mindustry/core/teams.ts、src/game/mindustry/game/waves.ts、src/game/mindustry/game/logic.ts、src/game/mindustry/content/planets.ts（仅 D2 preset 相关行）
- 开始时间: 2025-06 (session start)
- 铁律: 绝不 git 写操作；绝不 kill dev server；每处修改以 v159.7 Java 源码为准

## 计划
1. [x] D1（P0）单位计数链：移植 Teams.java L181-250 count 重算循环（含 payload 递归）
2. [x] D2（P1）intersect attackAfterWaves：logic.ts checkGameState campaign win 分支
3. [x] D3（P1）state.enemies 口径：type.isEnemy 替代 !unit.dead
4. [x] P2: D4 bosses 筛 waveTeam（D1 同点）/ D5 波表 items / D6a+b+c generate 数值 / D7 stats 计数点
5. [pending] D9 确认移交（webapp.ts 他人域）→ 已确认根因在 webapp.ts L97（他人域），写入移交，不修
6. [in_progress] lint + tsc 验证（均通过）；浏览器 live 验证（D1）
7. [pending] 最终报告 W20R-F1.md

## 实施记录（文件+行号）
### D1 — core/teams.ts updateTeamStats 全量重算（+D4 bosses 筛 waveTeam）
- teams.ts L15-24：新增运行时 import { content, ContentType } from './content'（零依赖）+ import { Groups } from entities/groups（groups.ts 零运行时依赖，无环，附注释证明）
- teams.ts L522-601 updateTeamStats：1:1 移植 Java Teams.java L181-250 —— clear 段（L185-211 对应）→ Groups.unit.all 重算循环（L214-236 对应：type null 跳过/units.push/presentFlag=true/bosses 仅 waveTeam+isBoss（D4）/unitsByType 重size=content.byType(unit).length/懒建列表/countUnit）→ present 列表计算（L243-249 对应，**移到重算之后**修复时序）
- teams.ts L603-621 countUnit：Java count() L168-179 递归（updateCount(type,1) + duck-type payloads 递归——port 单位暂无 payload，前向兼容）
- game/waves.ts L659-665：updateTeamUnitStats 更名重写为 updateTeamPlayerStats（仅 Java L238-240 Groups.player pass：Vars.player push 进 team data.players——teams.ts 不能引 vars.ts（环））
- game/logic.ts L51 import 更名、L128-129 调用更名、L123-127 注释更新
- 消费端兼容（只读确认）：units.ts canCreate（R4 域）、payloads.ts L610、production.ts L978、hud.ts L3121/3128、mapobjectives.ts L896/900、env-binding.ts L524、lexecutor unitCache/playerCount——字段签名全部不变（countType/unitCache/players 原有 API，只是值从恒 0 变为真实值）
- 验证：agent-ctx/tmp-f1-smoke.ts（bun，真实模块）17 项断言全 PASS：unitCount/countType/unitsByType/units 长度/bosses 筛 waveTeam/present 含纯单位队伍/getUnits/payload 递归（null 与非 unit payload 跳过）/移除后重算

### D2 — game/logic.ts checkGameState attackAfterWaves
- logic.ts L79-89：新增 findSectorPreset() helper（sector key 反查 content preset 表；play() L378 原内联查找改为复用）
- logic.ts L246-263：campaign win 分支按 Java Logic.java L346-353 —— preset.attackAfterWaves && !attackMode → attackMode=true + waves=false（Call.setRules 单机等价于直接赋值，注释 NetClient.java L429-431）；else sectorCapture()。原错误注释"no preset with attackAfterWaves exists"删除
- planets.ts：无需改动（intersect preset L389-392 已与 SectorPresets.java L179-182 一致，核对确认）
- 验证：tmp-f1-logic-smoke.ts D2 7 项断言全 PASS（erekir-36 波9→attackMode 不捕获→核心死→捕获；erekir-10 onset 对照组直接捕获）

### D3 — game/logic.ts L101-113 enemies 口径
- 计数条件 `unit.team === waveTeam && unit.type.isEnemy`（对齐 Logic.java L513 + UnitComp.java L427-429；去掉 !unit.dead——Java 残骸坠落期 dead-not-removed 仍计入）
- 验证：tmp-f1-logic-smoke.ts D3 —— 4 假单位（导弹 isEnemy=false / 活敌 / dead 残骸 / 玩家单位）经真实 logic.update() → enemies=2 ✓

### D5 — game/waves.ts L89-90 defaultSpawns items
- nova 组 + ItemStack('blast-compound', 60)（Waves.java L137）、dagger 组 + ItemStack('pyratite', 100)（L146）；spawnUnit L466-469 已有消费点 → 直接生效
- 验证：tmp-f1-waves-smoke.ts 5 项断言 PASS（含 toJson 序列化）

### D6 — game/waves.ts generateSpawns
- D6a L203-206：extra progression unitAmount = Math.trunc(3/scaling[ctier])（去掉 Math.max(1,…)——Java L331 整除 tier≥4 时为 0）
- D6b L233-235：step = 5 + rand.nextIntBound(6)（arc Rand.random(5)=nextInt(6)，Rand.java L199-201）
- D6c L116-139：pow(difficulty,1.12) 从 5 参路径移除（Java L263+ 无 pow；SerpuloPlanetGenerator.java L741 走此路径）+ 新增 1 参重载 generateSpawns(difficulty)（Java L258-260 语义：pow + fresh Rand）
- **移交 R3**：ui/dialogs-editor.ts L2056 `generateSpawns(1/10, new Rand(...))` 现走 5 参路径不再 pow（Java 该处是 1 参重载语义）——建议改为 `generateSpawns(1 / 10)`（一行）
- 验证：tmp-f1-waves-smoke.ts 8 项断言 PASS（step 上界 10 / 5 参无曲线 shieldScaling=35 / 1 参有曲线 33.8 / unitAmount=0 出现 / 布局完好）

### D7 — game/logic.ts L584-619 stats 监听器
- BlockDestroyEvent 监听（Java Logic.java L202-216）：defaultTeam→buildingsDestroyed++；else destroyedBlockCount[block.name]++（derelict 也计，Java 注释原样保留）
- UnitCreateEvent 监听（Java L228-234）：defaultTeam→unitsCreated++
- 事件 fire 点核对：building.ts L1132 killed()（唯一 fire 点，与 Java BuildingComp.kill @Replace 一致）；units.ts L339/L645/L1231（工厂/重构/装配，R4 域只读）；world.clear 走 remove() 非 kill() → 重置无风暴
- 验证：tmp-f1-logic-smoke.ts D7 4 项断言 PASS（友方/敌方/derelict 分类正确）

### D9 — 确认移交（不修）
- 根因 src/game/platform/webapp.ts L97 每帧无条件 Time.update(deltaSeconds)（合并 updateGlobal+tick），无 paused gate；Java tick 半在 Logic.java L536 !isPaused 块内。他人/框架域（platform/），按指令不修，写入最终报告移交节。

## 验证汇总
- bun run lint：exit 0（全量）
- bunx tsc --noEmit -p tsconfig.check.json：0 错误（所有源码修改之后运行）
- bun 冒烟测试 ×3：tmp-f1-smoke.ts（D1）17 PASS / tmp-f1-waves-smoke.ts（D5/D6）12 PASS / tmp-f1-logic-smoke.ts（D2/D3/D7）12 PASS
- dev server :3000 HTTP 200，turbopack 重编译无错误
- 附带发现（移交）：bun 直跑 src 模块存在预置运行时环 entities/unit.ts → world/world → gen/generators → content/blocks → world/blocks/payloads → content/units.ts(extends Unit)——turbopack 下正常（app 可跑），bun 需从 content/units 进入；属 R1/R4/R6 域，仅记录

## 浏览器 live 验证（D1/D3，2025 session；截图 W20R-F1-d1-live-wave2.png）
- 锁协议：R4 持锁 1674s 超时（>1200s）→ 按简报 §3 回收重抢；用后即释放（agent-browser close + rm lock）
- 路径：菜单 → Play → Custom Game → Fortress → Survival → Play 进入游戏
- 进图后（玩家单位 spawn 完成即测）：
  - defaultTeam unitCount=1 / units.length=1 / typeCounts=[1]（修复前恒 0）
  - `__game.state.wavetime=30` 加速触发波 2：crux unitCount=2 / units=2 / typeCounts["0:2"]（dagger×2）/ state.enemies=2（D3 口径 live 确认：dagger isEnemy=true 计入）/ bosses=0
  - getUnits(dagger).length=2（unitsByType 缓存，修复前恒 null）
  - playerCap=8（Fortress shard 核心 unitCapModifier）/ playerCount=1 / presentTeams=2（纯单位队伍进 present）
  - **cap 阻断证明**（用户问题 #16 端到端）：临时把核心 block.unitCapModifier 置 0 → unitCap=0、count=1 → 工厂谓词 countType<cap = false（阻止生产）；恢复 8 后 true。修复前该谓词恒真。
- 结论：D1 计数链 + D3 enemies 口径 live 全部确认；D2/D5/D6/D7 由 bun 冒烟测试覆盖（浏览器战役路径到 intersect 需战役进度，成本高，静态+冒烟双证已足）

## 日志
- [x] 读取共享简报 + R8 报告 + R8 进度
- [x] 读取 Java Teams.java 全文（L168-179 count 递归 / L181-250 updateTeamStats）
- [x] 读取 JS teams.ts L1-587（TeamData.updateCount L358-369 / countType L371-373 / updateTeamStats L522-556 清零无重算）
- [x] 读取 JS waves.ts L600-667（updateTeamUnitStats L654-666 只重建 units/bosses）
- [x] 读取 JS logic.ts 全文（update L84-155 调用序 L117-118 / checkGameState L215-263 / sectorCapture L284-316）

### 查证记录（Java v159.7）
- Teams.java L168-179 count(unit)：updateCount(type,1) + Payloadc.payloads 递归（UnitPayload→count(payload.unit)）
- Teams.java L181-250 updateTeamStats：clear（L185-211，每 team）→ Groups.unit 重算循环（L214-236：tree insert/unitTree【port 无 quadtree，Groups 有 per-team bucket——注释说明】/units.add/presentFlag=true/bosses 筛 waveTeam+isBoss/unitsByType 重size=content.units().size/count(unit)）→ Groups.player pass（L238-240）→ present 列表（L243-249）
- UnitComp.java L592-605 add/remove ±updateCount（JS unit.ts L1381/1396 已 1:1，无需改）
- PayloadComp.java L100-101 pickup 补偿（port 单位无 payload 能力，递归留 duck-type 前向兼容）
- Logic.java L346-353 attackAfterWaves 分支（preset.attackAfterWaves && !attackMode → attackMode=true + waves=false + Call.setRules；else sectorCapture）；NetClient.java L429-431 setRules=state.rules 赋值（单机 no-op）
- SectorPresets.java L179-182 intersect：difficulty=5/captureWave=9/attackAfterWaves=true（JS planets.ts L389-392 已 1:1 ✓ 无需改）
- Logic.java L513 enemies=Groups.unit.count(team==waveTeam && isEnemy)；UnitComp.java L427-429 isEnemy()=type.isEnemy（与 dead 无关；dead 未 remove 残骸仍计）
- Logic.java L202-216 BlockDestroyEvent（defaultTeam→buildingsDestroyed++；else destroyedBlockCount.increment(block)）；L228-234 UnitCreateEvent（defaultTeam→unitsCreated++）
- Waves.java L137 nova items=blastCompound×60、L146 dagger items=pyratite×100
- Waves.java L258-260 1参重载 pow(difficulty,1.12)；L319 6/(int)scaling（D6d 无偏差）；L331 3/(int)scaling 整除可为 0；L358 5+rand.random(5)=nextInt(6)
- arc Rand.java L199-201 random(int max)=nextInt(max+1) → JS nextIntBound(6)
- JS 侧关键结论：
  - groups.ts 零运行时 import（teams.ts 运行时引入 Groups 无环）；content.ts 零 import；vars.ts 运行时引入 teams.ts（teams.ts 不能引 vars → players pass 留 waves.ts）
  - UnitRef=EntityLike [key:string]:any → Unit/Player 可直接赋值（TS 测试通过）
  - SpawnGroup.items: ItemStack|null（state.ts L476）已由 spawnUnit L466-469 消费 → D5 补两行即生效
  - world.clear→clearBuildings→build.remove()（非 kill）→ 重置不会触发 BlockDestroyEvent 风暴
  - env-binding L570/lexecutor 走 teamDataView 包装（players 包装为 unit() 方法）→ 往 core players push 原始 Player 安全
  - dialogs-campaign.ts L1862-1867 已写 winWave=9（R5 域只读确认）
  - isEnemy=false 单位 JS 已配齐（alpha/beta/gamma L4433、MissileUnitType L1835、mono/poly 等 L3296/L3380）
  - state.ts L1745-1747 GameState 构造器即 setTeamsInstance → launcher 菜单态调用 updateTeamStats 时 stateRef 已绑定

### 设计决策（D1）
- 完整重算循环放 teams.ts updateTeamStats（直接 import Groups/content，无环，精确复刻 Java L181-250 单函数顺序：clear→重算→present）；present 列表计算移到重算之后（修复 R8 方案的时序缺陷：presentFlag 由单位设置需先于 present 计算）
- Groups.player pass（Java L238-240）放 waves.ts updateTeamPlayerStats（原 updateTeamUnitStats 重写更名，logic.ts L118 调用点同步改）——因 teams.ts 不能引 vars.ts（环）
- payload 递归 countUnit 用 duck-type（port 单位暂无 payloads 字段，前向兼容）
- D4（bosses 筛 waveTeam）在同点修复
