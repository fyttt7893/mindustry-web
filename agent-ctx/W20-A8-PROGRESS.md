# W20-A8 进度 — 单位互推物理（P1#4）

- ID: W20-A8
- 任务: 移植 Java async/PhysicsProcess 的单位互推/碰撞解析到 JS（entities/physics.ts + entities/groups.ts）
- 所有权文件: src/game/mindustry/entities/physics.ts, src/game/mindustry/entities/groups.ts（unit.ts 只读，需求写移交）
- 开始时间: 2025-12-xx（沙箱时钟）

## 步骤日志

1. [开始] 已读 W20-SHARED-BRIEF.md + W19-C2.md §6 P1#4。任务确认：单位互推物理，Java PhysicsProcess 1:1 移植。
2. [查证] Java 侧全部读完：
   - `core/src/mindustry/async/PhysicsProcess.java`（全文 220 行）：4 层常量 L13-18、begin L26-67（stale ref 清理/body 创建一次定格 mass+radius=hitSize×0.6/每帧刷新 layer+local）、process L70-81（body 位置强制回写 captured 值后 physics.update()）、end L84-94（entity.move(Δ)）、PhysicsWorld.update L148-207（每层 QuadTree、bodies Seq 插入序遍历、local+layer≥0 guard、AABB 相交查询、`other==body||other.collided` 跳过、rs=radius 和、dst<rs 判定、exact-zero→随机 360° 方向（arc Vec2.isZero 精确 ==0，Vec2.java L674-676；Rand.random(360f)=nextFloat×360, Rand.java L194-196）、setLength(rs-dst)、质量比 m1=other.mass/ms m2=body.mass/ms、/scl=1.25 软化、body.collided=true 单遍标记）、reset L96-102、init L104-109（world.getQuadBounds）。
   - `async/AsyncCore.java` 全文：processes=[PhysicsProcess, AvoidanceProcess]，WorldLoadEvent→init、ResetEvent→reset、begin/end 包住整帧、`state.isPlaying()` 门控；ClientLauncher.java L254-260 调用点。
   - `entities/comp/UnitComp.java` L477-480 collisionLayer（legs/ground/flying）、L78-80 isGrounded（elevation<0.001）。
   - **`entities/comp/UnderwaterMoveComp.java` L24-27：collisionLayer() @Override → layerUnderwater（无条件）**；v159.7 有 10 个海军单位用它（UnitTypes.java L74 risso…navanax）。
   - `entities/comp/SegmentComp.java` L95-100：子段 layer=-1（v159.7 无 Segmentc 单位，无影响）。
   - `entities/comp/PhysicsComp.java` L20-22 mass()=hitSize²π；`Vars.java` L121 unitCollisionRadiusScale=0.6。
   - `ai/types/GroundAI.java` L14-85 卡死检测（GroundAI 域）。
3. [JS 现状核查] **physics.ts（W10-C3 产物）已存在且已接线**：launcher.ts L532-538 动态 import + L562 每帧调用（在 logic.update() 后，对应 ClientLauncher L254-260）。核心推挤数学逐行对照 = 1:1（见上）。W10-C3 的 unit.ts 钩子（markUnitWalked/unitSlowdown/drownFloor）也已落地（unit.ts L67/698/712/677）。
   → W19-C2 P1#4 的判断依据是 unit.ts L33-34 的**过期头注释**（"push-apart not implemented yet — TODO entities/wave wave"），实际行为已移植。该注释在 A1 的文件里，写入移交。
4. [发现真实偏差 BUG#1] physics.ts collisionLayer() 漏了 UnderwaterMoveComp 的 layerUnderwater 覆盖：海军单位（risso 等 10 个）被放到 layerGround，会错误推挤地面单位（Java 中海军只在 layer 3 内互推）。文件头"no vanilla v159.7 unit uses it"的断言是错的。
5. [发现死代码] physics.ts 的 GroundAI 卡死自驱代理（isGroundAI/isGroundStuck/updateGroundStuck + updatePhysics 内调用）已被 W10-C4b 的 ground-ai.ts 完整实现取代，全仓 grep 零消费者。每帧空跑 O(units) 记账 + 卡死时 O(team units) 邻域扫描。计划删除（我的文件内）。

## 收尾轮（W20-A8 续作）

6. [核查落盘状态] 上轮代码修改实际已全部写入工作区（沙箱中断在写报告之前）：
   - BUG#1 修复在位：physics.ts L107-128 collisionLayer() 首行 `if (unit.type.naval) return layerUnderwater;`（带 Java UnderwaterMoveComp.java L24-27 注释），其后 legs/ground/flying 分支与 UnitComp.java L477-480 逐字一致。
   - 死代码已删：全仓 grep `isGroundAI|isGroundStuck|updateGroundStuck` 仅剩 physics.ts L597-601 的删除说明注释，零代码残留；ground-ai.ts L33-105 完整 1:1 状态机（stuckTime/阈值/传播）为现役取代者。
7. [字段存在性确认] `unit.type.naval` 真实存在：content/units.ts L1415-1416 字段声明（init() 派生），L1667-1672 `comps.includes('WaterMovec') → naval=true`；v159.7 全部 10 个海军单位（risso/minke/bryde/sei/omura/retusa/oxynoe/cyerce/aegires/navanax，units.ts L3525/L3587/L3654/L3756/L3854/L3908/L4027/L4106/L4226/L4281）entityComponents 均含 'WaterMovec' → init() 后 naval=true → 修复对所有海军单位生效。unit.ts L1864、aicontroller.ts L389 早已在消费同一字段（一致性旁证）。
8. [接线确认] launcher.ts L532-537 动态 import physics + L562 `updatePhysics()`（logic.update() 之后，对应 ClientLauncher.java L254-260）均在位。
9. [验证] `bun run lint` 全绿（0 输出）；`bunx tsc --noEmit -p tsconfig.check.json` 116 行错误**全部**位于他人 WIP 文件（launch.ts 31 / units.ts 21 / payloads.ts 3 / blocks.ts 2 / blockconfig.ts 1 — A7/A6 域），physics.ts / groups.ts / 本任务相关 0 错误。
10. [运行时验证受阻-记录] 尝试 bun 直跑 collisionLayer 单测：import 链被 blockconfig.ts→units.ts 的 `ConstructorBuild` 缺失错误（A6 WIP，tsc 同源错误）阻断。浏览器验证不可行：:3000 返回 500，dev.log 显示根因 = A7 launch.ts `tilesize` 导入错误（`GET / 500 in 74ms`）。按简报"dev 若 500 等他人修复"跳过，逻辑验证以逐行静态对照 + 字段链路追踪为准。
11. [移交] unit.ts L33-34 过期头注释（"push-apart not implemented yet"）在 A1 独占文件内，未改动 — 建议改为指向 entities/physics.ts updatePhysics()（launcher.ts L562 每帧调用）。已写入最终报告移交节。
