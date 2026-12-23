# W27-D3 FINAL — Logic 处理器高级指令 getlink/radar 1:1 对照补齐

**Task ID**: W27-D3 ｜ **P1** ｜ Java 参考: /home/z/mindustry-ref/Mindustry-160.8/ ｜ 完成: 2026-12-23

## 0. 结论摘要

JS 端 `src/game/mindustry/logic/`（W10-A4a 一代移植，基线 v159.7）**已存在** getlink/radar/uradar/ubind/ulocate/ucontrol/lookup/control 的指令类+语句类+LogicIO 注册表。本次按 **v160.8** 逐行复核后：

- **5 处真实偏差已修复**（§2，共 3 个文件、约 +60/-12 行，最小增量）
- **其余核心实现逐行对照确认 1:1 无需改动**（§1 对照表 "状态=已1:1"）
- 验证：`/tmp/w27-ops/scripts/w27d3-lexec-getlink-radar.ts` **50/50 通过**；`w27d3-op-coverage.ts` **123/123 通过**（指令表 54/54 覆盖）；`tsc --noEmit -p tsconfig.check.json` **0 错**；`eslint .` **0 错**。

## 1. 指令 Java 行号对照表（v160.8 → JS）

| 指令 | Java (LExecutor.java) | Java (LStatements.java) | JS 文件:行 | 状态 |
|---|---|---|---|---|
| `getlink` | **L596-613**（run: `address=index.numi(); setobj(0<=a<len ? links[a] : null)`） | L386-410 | lexecutor.ts L735-742（GetLinkI）；L2621-2630（GetLinkStatement） | 已 1:1（含 numi 截断、越界 null；`exec.links` 由 logicblocks.ts updateCode L317 灌入） |
| `radar` | **L727-831**：run L754-811（门 L761-762 团队/特权/privileged 建筑或 LogicAI；30tick 定时器 L769；敌/友分支 L771-791；execCache L793-795；find L813-830：`!u.within(b,range)`/`!u.targetable(team)`/`b==u` 三重过滤 + `val=sort.func*sortDir` 取最大） | L459-521 | lexecutor.ts L823-926（RadarI）；L2656-2675（RadarStatement） | 已 1:1（sortDir=sortOrder.bool()?1:-1；best/bestValue 实例字段≡Java 静态字段，每次重扫前清零，语义等价） |
| `uradar` | RadarI 同上；**checkLogicAI(exec, base, true)** L762 | L1103-1125（继承 RadarStatement，`radar="0"` 隐藏字段；build→`builder.var("@unit")` L1118） | lexecutor.ts L2860-2875（UnitRadarStatement，7 字段含隐藏 radar） | 已 1:1；**注意 mlog 序列化为 7 token**（生成 LogicIO 含父类字段，LogicStatementProcessor.java L56-57）——`uradar enemy any any distance 0 1 result` |
| `ubind` | **L168-209**（rules 门 L181；`binds[type.id] %= seq.size` 轮转 L192-197；绑定具体 Unit L202-204；无单位→null L198-201） | L1019-1060 | lexecutor.ts L223-256（UnitBindI）；L2814-2822（UnitBindStatement） | 已 1:1（binds 用 Map≡int[]，`?? 0` 初始） |
| `ulocate` | **L212-303**（ore/building/spawn/damaged 四路 L248-267；缓存 Cache L242/288-292；outBuild 半径校验 L280-286） | L1127-1199 | lexecutor.ts L259-354（UnitLocateI）；L2860-2879（UnitLocateStatement） | 已 1:1（LocateCache + findClosest ≡ Geometry.findClosest） |
| `ucontrol` | **L305-555**；**checkLogicAI L322-341（三参 control 版）**；control 标志 L348；门 `ai!=null \|\| !control` L352；unbind L374-378；within L379-381；build/deconstruct/getBlock/itemDrop/itemTake L447-550 | L1062-1101 | lexecutor.ts L379-690（UnitControlI） | **修复 C**（§2）：control 参数 + unbind/within 无控制器路径 + unbind instanceof 门 |
| `control` | **L557-594**（enabled 特判 L579-585；isObj 分发 L587-591） | L412-457 | lexecutor.ts L698-733（ControlI） | 已 1:1（lastDisabler 经 @this 解析真实 processor） |
| `lookup` | **L1272-1290**（`logicVars.lookupContent(type, from.numi())`） | L822-… | lexecutor.ts L1257-1263（LookupI） | 已 1:1 |
| RadarTarget 枚举 | RadarTarget.java **L6-27**：any/enemy/ally/player/attacker/flying/boss/ground；enemy 谓词 L8（排除 derelict） | — | logic.ts L1321-1346 | **修复 D**（§2）：derelict 双单例判定 |
| RadarSort 枚举 | RadarSort.java **L6-24**：distance=-dst2/health/shield/armor/maxHealth | — | logic.ts L1349-1364 | 已 1:1（numFieldOrCall 兼容字段/方法） |
| 定时器语义 | RadarI L769 `timer.get(30f)`；arc Interval=Time.time（ClientLauncher.java L84-87 ×60f ⇒ **tick**）；LogicAI.java L50-56 radars 集合 40t 清空 + L125-127 | — | lexecutor.ts L89-127（Interval, LogicAI.checkTargetTimer）；unit.ts L2135-2140（radars.clear） | 已 1:1（30t 重扫 + 40t ai 缓存清空，tick 单位） |
| 团队遍历 | RadarI L778 `state.teams.present`；Teams.java L246-248（presentFlag‖active()）；Units.java **L445-451**（nearby 圆 = range+hitSize/2） | — | env-binding.ts unitsHook | **修复 A/B**（§2） |

## 2. 本次修复的 5 处偏差（最小增量 diff）

| # | 文件:行 | 偏差 | Java 依据 | 修复 |
|---|---|---|---|---|
| A | env-binding.ts L579 | `units.present()` 用 `getActive()`（=有核心/建筑的队）——**只有单位无建筑的敌队会被雷达漏扫** | RadarI L778 遍历 `state.teams.present`；Teams.java L246-248 `presentFlag(任意单位/建筑) ‖ active()` | `present: () => state.teams.present.map(teamDataView)` |
| B | env-binding.ts L483-495 | `nearby()` 候选圈缺 `+ unit.hitSize/2` 边距 | Units.java L445-451 `unit.within(x, y, radius + unit.hitSize/2f)` | `u.within(x, y, range + u.hitSize / 2)`（RadarI 内有严格复检 `u.within(b, range)`，故雷达结果不变，查询候选集 1:1） |
| C | lexecutor.ts L394-417, L426-454, L462-471 | `checkLogicAI` 无 v160.8 三参 `control`（v159.7 二参）：`ucontrol unbind/within` 会强制接管/失败；`unbind` 缺 `instanceof LogicAI` 门 | LExecutor.java L322-341（control=false 不装控制器）、L348、L352 `ai != null ‖ !control`、L374-378 | `checkLogicAI(exec, unitObj, control=true)`；run 内 `control = type!==unbind && type!==within` → 无控制器路径 + `if (ai != null) ai.controlTimer`（L353 连 unbind/within 也刷新） + unbind 仅在 controller 为 LogicAI 时 reset |
| D | logic.ts L1323-1331, L1517-1519 | `RadarTarget.enemy` 的 derelict 排除用**对象恒等**：logic.ts 存根 `derelictTeam` ≠ 真实 core/teams `Team.derelict`（同 id 0）→ **线上 derelict 单位会被当敌人选中** | RadarTarget.java L8 `other.team != Team.derelict`（枚举恒等）；Team.java L26-27（derelict=id 0，id 唯一） | `isDerelictTeam(t) = t === derelictTeam ‖ t.id === 0` |
| E | （验证脚本层）测试程序 token 序 | uradar 写 7 token（隐藏 radar 字段） | LogicStatementProcessor.java L56-57（父类字段全部序列化） | 验证脚本采用 `uradar … distance 0 1 result`；round-trip 断言通过 |

## 3. 代码级验证记录（headless bun）

**`/tmp/w27-ops/scripts/w27d3-lexec-getlink-radar.ts`（50/50 通过）** — 真实 mlog 文本 → LAssembler 解析 → LExecutor 执行：
- getlink×6：0/1/越界/负值/1.9 截断/链接重建索引偏移（Java L596-613）
- radar×17：closest/farthest（sortDir=±1）、enemy 排除 derelict@80、boss/flying/ground/attacker/player/ally/any 组合过滤、health/shield/maxHealth 字段排序、untargetable/out-of-range 排除、30-tick 缓存窗口（缓存内新单位不刷新 → +31t 重扫换目标）（Java L727-830）
- 雷达门控×3：敌队基地非特权 null / privileged 放行 / null base（Java L761-762）
- uradar×4：@unit 绑定路径、目标=enemy@100、自身排除（`b == u`）、LogicAI.execCache 写入（Java L793-795）
- ubind×7：三轮轮转 u0→u1→u0（`binds %= size`）、无单位→null、绑定具体 Unit 对象、logicUnitControl=false 门
- ucontrol×5：**within 无 LogicAI 仍写 p4**（修复 C 回归验证）、unbind 对非 LogicAI 控制器 no-op、move 安装 LogicAI、move+unbind 复位
- 谓词镜像×7：isRanged/isBuilding/RadarTarget.enemy（存根恒等 + 真实 id 0 双例）/ally/RadarSort.distance=-dst2

**`/tmp/w27-ops/scripts/w27d3-op-coverage.ts`（123/123 通过）** — 静态断言：
- 54 条 @RegisterStatement 关键字全注册、无多余（Java LStatements.java 全文件）
- RadarTarget/RadarSort 枚举名与顺序逐一相等
- radar/uradar/getlink/ubind/ulocate/ucontrol 的 mlog 写→读 round-trip（uradar 保留隐藏 7 token）
- 语句→指令类接线（RadarI/GetLinkI/UnitBindI/UnitLocateI/LookupI）
- LExecutor 常量 maxInstructions=1000、256/1024/400（Java L40-45）

**tsc / lint**：`bun run typecheck`（tsconfig.check.json，src 域）**0 错**；`bun run lint` **0 错**。

## 4. 主控浏览器验收步骤（不启动浏览器，主控自验）

> dev :3000 照常运行；以下为进游戏后的手动/半自动验收（无需改动任何代码）。

1. 进 Sandbox（如 Wasteland），暂停；放 **Logic Processor**（或 micro-processor）+ 任意炮塔 + **Message 块**，都在处理器 10 格范围内。
2. 点处理器 → 逻辑编辑器；用 link 图标先链 **炮塔**（link 0）再链 **message**（link 1）。
3. getlink 验收 —— 写入并 Apply：
   ```mlog
   getlink b 0
   sensor y b @y
   print "turret tileY="
   print y
   printflush message1
   end
   ```
   预期：message 显示炮塔 tileY（getlink 取到 link 0 的建筑并可 sense）。
4. radar 验收 —— 替换代码：
   ```mlog
   getlink t 0
   radar any any any distance t 1 res
   sensor x res @x
   print "unit tileX="
   print x
   printflush message1
   end
   ```
   预期：message 显示最近单位（玩家自己的单位）tileX；站到不同位置数值变化；若把 `any` 改 `enemy` 且无敌人则 print 出空。
5. uradar 验收（可选，micro-processor + 自家 poly）：
   ```mlog
   ubind @poly
   uradar ally any any distance 0 1 res
   sensor x res @x
   print "bind self x="
   print x
   printflush message1
   end
   ```
   预期：绑定轮转 + uradar 返回 ally（含其他己方单位，不含自身）。
6. 回归：ES/UI 无新报错（dev 控制台无新红字）。

## 5. 文件清单

| 文件 | 改动 |
|---|---|
| `src/game/mindustry/logic/lexecutor.ts` | checkLogicAI 三参化 + ucontrol unbind/within 无控制器路径（Java L322-341/L348/L352/L374-378） |
| `src/game/mindustry/logic/logic.ts` | RadarTarget.enemy derelict 双单例判定 + `isDerelictTeam` 导出 |
| `src/game/mindustry/logic/env-binding.ts` | units.present→teams.present；nearby 加 hitSize/2 边距 |
| `/tmp/w27-ops/scripts/w27d3-lexec-getlink-radar.ts`（+ agent-ctx 副本） | headless 行为验证 50/50 |
| `/tmp/w27-ops/scripts/w27d3-op-coverage.ts`（+ agent-ctx 副本） | 指令表覆盖 123/123 |

**文件域纪律**：仅改 src/game/mindustry/logic/；未触碰 mdtx/、java-shim/、net/、hud.ts/inputhandler.ts、world/blocks/production.ts。中途观测到的 tsc 短暂红字（commandmode.ts/mdtx）来自并行代理的在途编辑，与本任务无关且后续已归零。git 未做人为 commit/push（auto-backup 循环自动含快照）。
