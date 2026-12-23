# W21-A5 PROGRESS — Issue 5: 战役退出重进多一个核心单位（重复生成）

- ID: W21-A5
- 任务: 战役 sector Esc 退出保存 → 重进 → 多一个核心单位（原版单位数与退出前严格一致）
- 开始时间: epoch 1797072911 附近
- 日志（增量追加）:

## Round 0 — 启动
- 已读 W21-SHARED-BRIEF.md（地面规则/所有权/浏览器禁令）。
- 已读 W20R-R2-PROGRESS.md（A2 实现 + R2 静态复查; 玩家位置链 lastViewPos → inputhandler.begin L588-601 respawnAt）。
- 静态基线检查: 无并发代理进程（pgrep 仅 zcode-driver）；4 个相关文件 mtime 均 1797071600（恢复基线）。

## Round 1 — Java 查证（全部带行号，/home/z/mindustry-ref = v159.7）

### 存档里单位怎么存
- SaveVersion.java writeWorldEntities **L414-427**: 写 `Groups.all.count(Entityc::serialize) + Groups.unit.size()` 个实体 —
  Groups.all 中 serialize() 的（fire/puddle 等）+ **Groups.unit 全体**（无过滤）。
  玩家控制的 unit 是普通 Unit（在 Groups.unit 里）→ **会随存档一起序列化**（含位置/hp/stack/type）。
- Player 实体本身不存档: PlayerComp.java **L33** `@EntityDef(value={Playerc.class}, serialize=false)`；
  writeWorldEntities L418-419 对 Groups.all 跳过 `!entity.serialize()`。Player 不在 Groups.unit（v7 Player≠Unit，PlayerComp.java L35 只实现 UnitController）。
- 单位 controller 序列化: TypeIO.java writeController **L662-668** — player controller → `write.b(0); write.i(p.id)`（类型0+玩家id）。
- meta: SaveVersion.java writeMeta **L144** `viewpos` = player 实体 x/y（PlayerComp.update **L224** `set(unit)` 使其每帧跟随玩家单位位置）; **L145** controlledType。

### 重进时玩家单位怎么生成 → 答案 (a)：从存档恢复并重新绑定，不新建
1. SaveIO.load **L165** `logic.reset()` → Logic.java reset **L299-311** `Groups.clear()` + ResetEvent →
   Control.java **L113-121** `player.reset()` → PlayerComp.java reset **L162-165** `unit.resetController(); unit=null`（旧绑定清除，玩家变 dead）。
2. readMeta（SaveVersion.java **L168-183**）: L169-171 camera+player 位置=viewpos; L173 controlledType; L174-177 playerteam。
3. readMap → context.end() → WorldLoadEvent → Control.java **L139-146** `player.add()`（map region 在 entities region 之前 — SaveVersion.read **L63-76**）。
4. readWorldEntities **L484-520** 恢复全部单位；玩家单位的存档 controller（类型0+playerId）→
   TypeIO.readController **L724-732** `Groups.player.getByID(id)` → UnitComp.controller **L455-457** `controller.unit(self())` → **玩家重新绑定到恢复出来的原单位。不新建。**
5. SaveIO.load **L173** `Events.fire(SaveLoadEvent)` → Control.java **L109-111** `input.checkUnit()`（InputHandler.java **L1019-1034**: 找最近同型单位 `unit.controller(player)`）— 第二条重绑路径，同样**不 spawn**。
6. 仅当存档没有可绑定单位（如保存时玩家已死、单位不在存档里）: PlayerComp.update **L233-241** deathTimer ≥ deathDelay(60f) →
   `core.requestSpawn` → CoreBlock.requestSpawn **L585-590** → `Call.playerSpawn` → CoreBlock.playerSpawn **L94-121**:
   L105 `spawnType.create(team)` **在核心处**新建（L110 `unit.set(core)`），L113-115 `spawnedByCore(true); controller(player); add()`。这是唯一的新建路径，且只在进入约 1 秒后由死亡重生逻辑触发。

### 退出时
- Control.dispose **L596-606** / PausedDialog.runExitSave: 直接 `SaveIO.save(file)`，**不先移除玩家单位**（Groups.unit 原样写盘）。Saves.saveSector **L253-263**、getSectorFile **L249-251**。

### 核心生产单位 / “核心单位”定义
- UnitFactory.java **L423** `Unit unit = plan.unit.create(team)` — 工厂单位是普通 Groups.unit 成员 → 存/恢复正常。
- CoreBlock.java v159.7 **没有**任何内建产单位逻辑（unitType L56 只用于 playerSpawn 给玩家重生；allowSpawn L50-51 只 gate 玩家重生）。无 "unitSpawned"。
- 结论: 用户所说“核心单位” = CoreBlock.playerSpawn 为玩家在核心处生成的单位（GZ 小核心 = alpha, CoreBlock.unitType 默认 **L56** `UnitTypes.alpha`）。重复的那一个 = 重进时新建的玩家单位。

## Round 2 — JS 现状排查（重复路径定位）
- entityio.ts entities() **L120-142**: 写 Groups.unit 全体（含玩家单位）→ 与 Java 一致，保存侧无问题。
- unit.ts（B2 域，只读）: Unit.write **L2382-2388** controller 类型0+playerId（Java TypeIO 一致）；
  Unit.read **L2455-2460** 恢复时 `Vars.player.unit = this` 重绑 — **Java 等价机制已存在**！
- **重复生成路径（确凿）**: inputhandler.ts begin() **L588-601** —
  1. L569 `clearUnit()` 把 Unit.read 刚设好的 `Vars.player.unit` 绑定清掉；
  2. L599-600 `this.respawnAt(core, cx, cy)` 无条件**新建**一个单位（type.spawn）。
  → 存档恢复的原玩家单位（idle、无控制者渲染）+ 新 spawn 的玩家单位 = 多一个。respawnAt 在 Java 中**不存在**（rg 无匹配，v159.7/v160.8 均无）。
- saveio.ts writeMeta **L458-477**: viewpos 取 `Vars.player.unit.x/y`（Java 等价 player x/y）; readMeta **L503-508** lastViewPos。已正确。
- resume 流程: startGame(system: state.reset) → MapIO.loadMap → tryResumeSectorSave → SaveIO.load（恢复单位+重绑+lastViewPos）→
  logic.beginRun **L460-503** → control.begin() → inputhandler.begin() → **重复 spawn**。
- logic.ts beginRun L481 `control.begin()` / game.ts loadSave L410 `controlImpl.begin()` — 两条加载路径共用 begin()，修复对两者同时生效（Java SaveLoadEvent 亦覆盖所有 save 加载）。

## Round 3 — 修复实施
- inputhandler.ts（本 port 的 Control 模块等价物; 任务书 "control.ts（仅 player spawn/respawn 段，若存在）" — control.ts 不存在，player spawn/respawn 段即 inputhandler.ts begin()/respawnAt；已按最小手术式修改并记录）:
  1. begin() 清理段前捕获“load 恢复的绑定”判定: `Vars.player.unit !== this.playerUnitRef`（setPlayerUnit 保持两者同步，只有 Unit.read 会造成分歧 → 分歧=恢复绑定）。
  2. spawn 段: `restoredUnit` 有效（added && !dead）→ `setPlayerUnit(restored)` 重绑（Java TypeIO.readController+UnitComp.controller 语义），**不再 respawnAt**；
     否则（全新进入/存档无可绑单位，如保存时玩家已死 viewpos=(0,0)）→ 维持 respawnAt(core, core 位) = Java CoreBlock.playerSpawn L110 在核心处生成（时序偏差: 立即 vs deathDelay 后，已注释）。
- sector-save.ts / saveio.ts / logic.ts: 无需改动（保存侧已 1:1；beginRun 只经由 control.begin）。entities/unit.ts: 无需改动（重绑已由 B2 实现）→ 无移交。

## Round 4 — 验证
- bun run lint: EXIT 0
- bunx tsc --noEmit -p tsconfig.check.json: EXIT 0
- curl dev :3000: 200
- V2 验证脚本要点已写入 W21-A5.md（浏览器禁用，静态+行号对照完成）。
