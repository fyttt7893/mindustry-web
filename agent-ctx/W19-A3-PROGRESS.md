# W19-A3 PROGRESS — 坦克制造厂 (#15 制造中坦克贴图太大 / #30 坦克堵在出口)

- ID: W19-A3（第 2 次派发；首次系统故障未启动）
- 任务号: #15 #30
- 所有权: src/game/mindustry/world/blocks/units.ts, payloads.ts
- 开始: 2026-12-19（基线 ccddb7c + W16-18 merge）

## 步骤日志

### S1: 读简报 + W18-A11 + C2 报告（完成）
- W18-A11 静态结论: #15 = Drawf.construct 应为原生贴图尺寸（无 block-fit 缩放）；
  #30 = moveOutPayload/pushOutput/UnitPayload.dump/physics 零件"全在"。
- C2 P1④"单位互推物理未实现"**已过期**: entities/physics.ts (735 行, W10-C3) 完整实现
  PhysicsProcess 推挤（mass-ratio/scl 1.25/随机解叠方向），boot/launcher.ts L562
  `updatePhysics()` 在 logic.update() 后逐帧调用（L532-538 import）。C1 未动该文件
  （C1 progress 只做了 filters-extra 接线/logic 审计/天气/状态）。

### S2: Java 参考提取（完成，/tmp/w19a3/）
- `/tmp/mindustry-ref` 无 async 包 → `git show HEAD:core/src/mindustry/async/PhysicsProcess.java`
  提取（c9686eb = master 2026-07）。同法提取 UnitFactory/UnitBlock/PayloadBlock/UnitPayload/Drawf。
- Java 事实链：
  - #15: UnitFactory.draw L372-389 → Drawf.construct(t, plan.unit, rotdeg()-90, progress/plan.time,
    speedScl, time) → Drawf.java L556-558 content.fullIcon → L578-580 → L582-584 (size =
    block.size*tilesize-4 仅用于扫描线) → L594 `Draw.rect(region, t.x, t.y, rotation)` →
    arc Draw.java L417-418 quad = region.width*region.scl()（scl=scale*Draw.scl=0.25）= 原生尺寸。
  - #30: updateTile L409 moveOutPayload → PayloadBlock L199-228: dest=trns(rotdeg,size*ts/2)
    前缘, canDump = front==null || !front.tile.solid(), canMove = front.outputsPayload||acceptsPayload;
    到位后 dumpPayload → UnitBlock L34-39 (override! 无平移舞步) → payload.dump() →
    UnitPayload.dump L104-141: canCreate(单位上限) → solid-ahead 检查 → Units.count 重叠守卫 →
    vel.add(range 0.5) + unit.add()。之后由 PhysicsProcess 推挤 + pushOutput 清场。

### S3: 静态验证 port 零件（完成）
- units.ts draw() L359-398: findRegion(unit.icon())（='unit-stell-full', atlas 实测 60×60
  packed/64 orig, scale_marker 4×4 → Draw.scl=0.25 → 15 世界单位，与 Java 原生一致）→
  Drawf.construct(t, region, rotdeg-90, progress, speedScl, time)。constructImpl (drawf.ts L607+)
  w=region.width*regionScl — 静态正确。**#15 静态无异常 → 必须 live repro**。
- #30 链: payloads.ts moveOutPayload L1003-1039 / pushOutput L845-871 / UnitPayload.dump
  L457-495 / UnitBuild.dumpPayload (units.ts L193-197, 无平移舞步 ✓) — 逐行对齐 Java。
- 单位上限链 (dump 的第一道闸): canCreateUnit (payloads.ts L572-581) = state.rules.unitCap +
  team.data().unitCap（teams.ts L298-304 由 cores 的 unitCapModifier 求和）。countType 由
  unit.add/remove → updateCount 维护（unit.ts L1377/L1392）。#16"单位上限总是 0"是 A9 域——
  若 cap 真为 0，dump 永远 false → **正是 #30 堵出口的直接候选根因**。需 live 确认。
- 物理: physics.ts begin/step/end + TankComp/CrawlComp + GroundAI stuck 全在；
  stell TankUnitType physics=true (content/units.ts L1369 默认)。

### S4: live repro（待做）
- 计划: 抢浏览器锁 → :3000 Erekir 自定义图 → 造 tank-fabricator → 观察预览尺寸 + 出口行为，
  eval 探测 state.rules.unitCap / team.data().unitCap / countType / Groups.unit.all /
  payload 位置 & dump 返回值。
