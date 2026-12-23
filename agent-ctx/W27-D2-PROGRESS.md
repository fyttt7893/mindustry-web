# W27-D2 心跳 — 单位互推物理 1:1 对齐 Java v160.8

Task ID: W27-D2 · P1 · W27 Issue 5（原版深层机制：单位互推物理）
轮次预算 ≤120 · 实耗 ~45 轮 · 工作区 /home/z/my-project · Java 参考 /home/z/mindustry-ref/Mindustry-160.8

## 状态：已完成（实现 + 64/64 headless 验证全绿 + tsc/eslint 双 0）

## 状态时间线

- **R1-R8 开工调研**：读 Java 侧权威源码并定公式：
  - `async/PhysicsProcess.java`（v160.8 真正的单位互推实现；任务书提到的 `push()/overlaps()` 在 v160.8 已不存在——单位互推不走 HitboxComp，而是独立 PhysicsBody 圆碰撞）
  - `PhysicsComp.java` L18-20 mass = hitSize²·π；L22-29 impulse = vel += v/mass
  - `HitboxComp.java`（hitSize 字段；hitbox()=全尺寸 AABB 仅供子弹碰撞；hitboxTile() L69-76 = min(hitSize·0.66, 7.8)；updateLastPosition L41-46）
  - `ClientLauncher.java` L256-261（asyncCore.begin → super.update → asyncCore.end 帧序）、`AsyncCore.java` L40-77（isPlaying 门）、`Logic.java` L470-472（updateEntities 内 Groups.unit.updatePhysics()=tree fill+updateLastPosition，位于 push 施加之后、单位自身移动之前）
  - `Vars.java` L121 unitCollisionRadiusScale=0.6
- **R9-R14 JS 现状评估**：physics.ts（W10-C3 自 v159.7 移植）公式本身已 1:1；唯一语义差距 = 帧积分顺序（帧末快照+立即施加 vs Java 帧首快照+次帧首施加）；v159.7→v160.8 结构变化：v160.8 删除 end()、把 apply 挪进 begin() L80-86、startX/startY 成为 PhysicRef 字段（L147-161）。
- **R15-R30 实现重构**：physics.ts 两段式（physicsBegin=Java begin L53-120 帧首半段：施加上帧推力+陈旧移除+引用同步+快照捕获+updateLastPosition；updatePhysics=帧末半段：Tank/Crawl 组件更新+stepBodies 解析），launcher.ts 一行接线（physicsBegin 于 logic.update 之前，Java ClientLauncher L257 位）。保留了并发代理 W27-C4 的 noPlayerHitBox 玩家跳过补丁（移入 apply 步骤）。
- **R31-R40 验证攻坚 + 发现真 bug**：headless 差分测试暴露**宽相位 stamp 饥饿 bug**——`queryStamp` 每帧只 ++ 一次，某单位一旦被更早外层 body 的查询盖戳（哪怕仅共享 AABB 角格、距离测试已拒绝），当帧内后续所有外层 body 的查询都看不见它 ⇒ 重叠对永远互不推挤（人群互相穿透）。Java 的 `seq` 是每个外层 body 查询前 `seq.size=0` 重置（PhysicsProcess.java L206-207）——每查询独立。**修复：每次外层查询新铸 stamp**（查询内去重保留、跨查询可见性恢复）。两对独立重叠对最小复现：修复前 pair2 永不推、修复后全推（值与 Java 手算一致）。
- **R41-R44 收尾**：全套 64 断言 0 fail；16 单位人群 240 帧完全分离（残差 0.000000）；tsc src 0 错、eslint 双文件 0 错。

## 关键产出

| 产出 | 路径 |
|---|---|
| 主代码 | src/game/mindustry/entities/physics.ts（帧序重构+stamp 修复+行号注释） |
| 接线 | src/game/boot/launcher.ts（physicsBegin 一行，Java ClientLauncher L257） |
| 验证 | /tmp/w27-ops/scripts/w27d2-push-physics.ts（64 断言）+ w27d2-debug-probe*.ts + w27d2-crowd.ts |
| 最终报告 | agent-ctx/W27-D2-FINAL.md |

## 注意事项（给主控）

- **dev :3000 终检时不监听**（curl 000、无 next 进程；未违反铁律去重启——浏览器验收前需主控决定是否拉起）。:3030 mdnet-bridge 正常。
- git 工作树 clean——auto-backup 守护脚本已自动提交我的改动（本人未执行 commit/push）。
- 并发代理（W27-C4 mdtx / D1 unit-assembler / D3 lexecutor）同场编辑，验证时以各自文件域为准；我的文件域（physics.ts/launcher.ts 相关行）双检 0 错。
