# W27-D2 FINAL — 单位互推物理 1:1 对齐 Java v160.8

Task ID: W27-D2 · P1 · W27 Issue 5（原版深层硬核机制：单位互推物理）
完成时间 2026-12-23 16:35 · 轮次 ~45/120 · 全部目标达成，未触顶

---

## 0. 结论摘要

任务书要求的 `HitboxComp.push()/overlaps()` 在 **v160.8 已不存在**——单位互推的权威实现是
`mindustry/async/PhysicsProcess.java`（独立的 PhysicsBody 圆-圆碰撞，半径 = hitSize·0.6，而非
HitboxComp.hitbox() 的全尺寸 AABB——后者只用于子弹碰撞）。JS 端 physics.ts（W10-C3 自 v159.7 移植）
的**排斥力公式本身已 1:1**；本任务实际修正了两处语义级差距：

1. **帧积分顺序**（任务书点名的差异类型）：旧端口"帧末快照+当帧立即施加"；Java v160.8 是
   "帧首快照（begin 内捕获 startX/startY）→ 后台解析 → **次帧 begin 才施加**"（v159.7→v160.8
   结构变化：end() 被删除，apply 挪进 begin() L80-86）。已重构为逐字节对齐的帧序。
2. **宽相位 stamp 饥饿 bug**（差分测试挖出的真 port bug，会造成人群单位互相穿透不推挤）：
   查询去重戳是"每帧一铸"，被更早查询盖戳过的单位对当帧后续所有查询不可见——Java 的候选 `seq`
   是**每次外层查询前重置**（`seq.size = 0`，PhysicsProcess.java L206-207）。已修复为每查询一铸。

外加验证：64/64 headless 断言（质量比/软化/层分离/随机解叠/帧序/手算值逐位比对）+ 16 单位人群
240 帧完全分离。tsc src 0 错、eslint 双 0。

## 1. Java v160.8 权威源码 → 行号对照表

| 语义 | Java v160.8 行号 | JS 端（src/game/mindustry/entities/physics.ts） |
|---|---|---|
| 层常量 layers=4 / ground0/legs1/flying2/underwater3 | PhysicsProcess.java L18-23 | `layers/layer*` L110-116 |
| body 半径 = hitSize · unitCollisionRadiusScale(0.6) | add() L43 + Vars.java L121 | body 创建 L399-405（`unit.hitSize * unitCollisionRadiusScale`） |
| body 质量 = unit.mass() = hitSize²·π（捕获一次） | add() L42 + PhysicsComp.java L18-20 | L399（`unit.mass()`；unit.ts L591 `hitSize*hitSize*Math.PI`） |
| 软化系数 scl = 1.25 | PhysicsWorld L166 | `pushScl` L122 |
| PhysicRef startX/startY"仿真前位置" | L147-161（ctor L154-160） | interface `PhysicRef` L171-180 |
| 帧首：施加上帧推力 `entity.move(body.x-startX)` | begin() L80-86 | `physicsBegin()` 步骤1 L360-370 |
| 帧首：陈旧引用移除 `!isAdded()` | begin() L90-98 | 步骤2 L366-376 |
| 帧首：pendingAdds 落地+层变更+重捕获 `startX=body.x=entity.x` | begin() L73-78/L100-111 | 步骤3 L377-418（Group 扫描=落地等价） |
| updateLastPosition（施加后、AI 前） | Logic.java L470-472 → EntityCollisions.java L122-127 → HitboxComp.java L41-46 | `physicsBegin()` 步骤4 L419-430 |
| 树重建 tree.fill + collided 复位 | update() L195/L197-199 | `stepBodies()` 首循环 L242-248 |
| 外层只跑 local body | update() L204 | L261 |
| AABB 查询 [x-r,x+r]² | update() L206-207（body.hitbox L258-260） | 空间哈希查询 L263-280 |
| 候选序列每查询重置 | L206 `seq.size = 0` | **每查询新铸 stamp**（W27-D2 修复，L269） |
| 跳过自身/已外层处理过的 other | L214 | L276 |
| `dst2 < rs*rs` 先比后开方 | L216-221 | JS 直接 sqrt 后比 `<rs`（结果等价） |
| vec.setLength(rs-dst) | L223, L227-228 | L285-301（`s=(rs-dst)/dst; vx=dx*s`） |
| 完全重叠随机方向 trns(rand(360), rs-dst) | L225-226 | L288-294 |
| 质量比 m1=other.mass/ms, m2=body.mass/ms | L231-232 | L305-307 |
| body += vec·m1/scl; other −= vec·m2/scl（other 需 local） | L235-242 | L311-314 |
| 一遍外层处理标记 body.collided | L246 | L318 |
| 帧序 begin→super.update→end | ClientLauncher.java L256-262 | launcher.ts L576-578（physicsBegin 于 logic.update 前） |
| isPlaying 门（暂停/菜单不模拟） | AsyncCore.java L41/L69 | L363/L739 |
| 碰撞层：naval→underwater；legs；grounded→ground；else flying | UnitComp.java L486-489 + UnderwaterMoveComp.java L24-27 | `collisionLayer()` L140-152 |
| impulse = vel += (v/mass)（供爆炸/武器击退用） | PhysicsComp.java L22-29 | unit.ts L593-598 |

### 每帧物理遍历（任务书第 2 点：哪些单位对互推、间距阈值）

- **谁参与**：`UnitComp.add()` L610 把单位注册进 unitPhysics（guard：`type.physics`——导弹类
  physics=false 不参与）；每帧 `PhysicsProcess.begin()` 同步引用列表（陈旧移除+新引用+层变更）。
  **哪些对互推**：同层（layers 0-3 互不跨界）且 AABB 相交的 body 对；外层 body 每对只解析一次
  （collided 单遍跳过）。
- **间距阈值**：圆心距 `dst < rs`，rs = (hitSize_A + hitSize_B)·0.6（Vars.java L121）；即
  "两单位碰撞圆重叠"才推，且单位圆半径只有显示尺寸的 60%（原版深层手感的一部分：贴身才互推）。

## 2. 公式推导（手算记录）

两单位 A(hitSize a)、B(hitSize b)，圆心距 dst₀：

```
radiusA = 0.6a      radiusB = 0.6b              (Vars L121)
massA   = a²π       massB   = b²π               (PhysicsComp L18-20)
rs = 0.6(a+b)       gap = rs − dst₀             (重叠量)

vec = (dx,dy)·gap/dst   dx = xA−xB              (setLength, L223-228)
mA = massB/(massA+massB)  mB = massA/(massA+massB)   (L231-232, 轻者分得大份额)
ΔA = +vec·mA/1.25        ΔB = −vec·mB/1.25      (L235-242, scl=1.25 软化)
```

- **动量守恒形式**：ΔA/ΔB = massB/massA（轻的被重推更远）；|ΔA|+|ΔB| = gap/1.25（每帧只闭合
  80% 的重叠 → 收敛比 0.2/帧 的几何级数 → 软挤不弹飞，即原版"软推"手感）。
- 手算例（dagger 8 vs mace 10，dst₀=8）：gap=2.8，ΔA=2.8·(100/164)/1.25=**1.3658536585365854**，
  ΔB=2.8·(64/164)/1.25=**0.8741463414634146**；比值 100/64=1.5625；总和 2.24=2.8/1.25 ✓。

## 3. 代码改动（最小增量）

### 3.1 src/game/mindustry/entities/physics.ts

- `physicsBegin()`（新导出，帧首半段 = Java begin() L53-120 + Logic L470-472 的
  updateLastPosition）：施加上帧推力（保留并发代理 W27-C4 的 MDTX patch 0043 noPlayerHitBox
  玩家跳过）→ 陈旧移除 → 引用同步/层刷新/快照捕获（`startX = body.x = unit.x`，Java L108-109）
  → 全员 updateLastPosition（Java：push 施加后、AI 移动前——delta 窗口 = push_{N-1}+AI_{N-1}，
  与 vanilla 逐帧同值）。
- `stepBodies()`：不再捕获位置（快照来自 physicsBegin）；只做树重建/复位/解析。
- `updatePhysics()`（帧末半段）：Tank/Crawl 组件更新 + stepBodies（Java：异步解析发生在帧内，
  单线程端口在帧末同步执行——推力次帧首到达单位，**与 Java 一帧延迟逐帧等值**）。
- 删除 `endPhysics()`（apply 职责并入 physicsBegin）。
- **stamp 修复**：`queryStamp++` 从"每 stepBodies 一次"改为"每次外层查询一次"（Java `seq.size=0`
  语义）。修复注释见 insertBody 上方 W27-D2 块。
- 头部 SOURCES/DEVIATIONS 全部更新为 v160.8 行号（含"push()/overlaps() 不存在"的考古结论）。

### 3.2 src/game/boot/launcher.ts（一行接线 + 注释）

```ts
physicsBegin();            // Java ClientLauncher L257: asyncCore.begin()
logicMod.logic.update();   // Java super.update()
updatePhysics();           // Java ClientLauncher L261: asyncCore.end() 位置
```

## 4. 代码级验证记录

**/tmp/w27-ops/scripts/w27d2-push-physics.ts（64 断言 / 0 失败）**——真实 boot（内容加载+48×48
石头世界+state playing+`disableUnitCap` 绕开无核心的 unitCapDeath），帧链与 launcher 同序：

- **T1 质量比推挤**：dagger(8)@ (192,192) vs mace(10)@(200,192)。帧 1 位移与 Java 手算值逐位相等
  （A=190.6341463414634 = 192−1.3658536585365854；B=200.87414634146342 = 200+0.8741463414634146）；
  连续 12 帧与独立 Java-shadow 仿真逐帧逐位全等（几何收敛 0.2/帧，终距 10.8=rs）；观测反推
  |ΔA|/|ΔB|=1.5625=100/64、|ΔA|+|ΔB|=gap/1.25、rs 反推 10.8（证明 radius=hitSize·0.6）。
- **T2 无重叠不推**：dst=16 > rs=10.8 → 4 帧零位移。
- **T3 层分离**：risso(naval→layerUnderwater) 与 dagger(layerGround) 重叠 → 双向零推力。
- **T4 完全重叠随机解叠**：对径分离 |ΔA|+|ΔB| = rs/1.25 = 8.64、方向精确相反（叉积≈0）、
  质量比 100/64。
- **T5 二维斜向**：dx=−6,dy=−4 → 10 帧与 shadow 逐位全等。
- **T6 v160.8 帧序**：帧 1 末单位未动（推力在 body 上）、帧 2 首施加（一帧延迟）且质量比/软化吻合。

**w27d2-debug-probe3.ts（饥饿 bug 最小复现）**：两对相距 40px 的重叠对——修复前 pair2 永远
0 位移（被 pair1 查询经共享 AABB 角格盖戳而"隐身"）；修复后两对均推（2.100818/1.344524，
比值 1.5625）。

**w27d2-crowd.ts（人群回归）**：12 单位 6px 紧密簇 + 2 对旁观单位，240 帧 → 最坏残差重叠
0.000000，全部对达到 rs 边界（人群完全散开，无饥饿）。

复现命令：`cd /home/z/my-project && bun /tmp/w27-ops/scripts/w27d2-push-physics.ts`

## 5. 主控浏览器验收步骤（dev :3000 需在线）

1. （终检时 :3000 未监听——按铁律未自行重启，需主控先拉起 dev；:3030 mdnet-bridge 正常。）
2. 进游戏（任意图，如 Wasteland/自定义空地），暂停/清敌。
3. **控制台生成两个不同质量单位使其重叠**（示例）：
   ```js
   // mace(10) 与 dagger(8) 同点附近，命中 layerGround
   Vars.content // 若未暴露可走 wave/逻辑spawn；或直接：
   const T = content.getByName(2 /*unit*/, 'mace');
   const u1 = T.spawn(Team.sharded, player.x + 4, player.y, 0);
   const D = content.getByName(2, 'dagger');
   const u2 = D.spawn(Team.sharded, player.x + 12, player.y, 0);
   ```
4. **观察**：两单位沿连线**软性缓缓分离**（每帧只闭合 80% 重叠 → 约 10 帧内分开到 10.8 距离），
   轻的 dagger（8）移动距离 ≈ 重的 mace（10）的 1.5625 倍——轻者被推得更远（动量守恒观感）。
   两者**不会弹跳**（无速度交换，位置直接软移）。
5. **完全重叠解叠**：两个同点单位 → 朝随机方向分离，同样软速。
6. **层验证**：往水上放 risso 与岸边 dagger 重叠 → 互不推挤（naval 只在 underwater 层）。
7. **人群**：一次生成 10+ 单位紧挨（可用 wave 调试或逻辑 spawn）→ 人群几秒内摊开、无互相穿透
   卡死的对（修复前会有永不分离的"幽灵重叠对"）。
8. **暂停对照**：暂停时重叠单位不再分离（Java isPlaying 门）。
9. 验收预期与 Java v160.8 直觉一致：贴身(60% 显示尺寸)才推、软推不弹、轻让重。

## 6. 已知偏差（诚实清单，均在 physics.ts 头部 DEVIATIONS 记录）

- 单线程合并：Java 四层世界在后台线程并行解析；JS 帧末同步串行。**快照年龄与施加时机已
  逐帧等值**（这是本次对齐的主项），差异只剩"解析瞬时在帧内 vs 帧末"（对结果无影响——
  body 快照不变）。
- 宽相位：QuadTree → 32px 均匀哈希（候选集等价，文档论证；`collided` 单遍语义一致）。
- 单位 `move()` 的墙体钳制为简化版（hitSize/2 探边）而非 Java EntityCollisions.move 的 1 格
  分段+hitboxTile——影响推力被墙挡住的细节，不影响推力公式本身（本任务域外，未动）。
- Java float32 vs JS float64（边界 ~1e-6 级差异；验证容差已覆盖）。
- dead-but-added 单位的 Tank/Crawl 组件更新跳过（Java 会跑）——死单位数帧内移除，影响微。
- AvoidanceProcess（流场避让）非本任务域（无消费者，W10-C3 已记录未移植）。

## 7. 交付物清单

| 产出 | 路径 |
|---|---|
| 物理代码（帧序重构+stamp 修复+行号注释） | src/game/mindustry/entities/physics.ts |
| 帧链接线 | src/game/boot/launcher.ts（+physicsBegin 一行） |
| 验证 harness（64 断言） | /tmp/w27-ops/scripts/w27d2-push-physics.ts |
| 饥饿 bug 复现/人群回归 | /tmp/w27-ops/scripts/w27d2-debug-probe{,2,3,4}.ts, w27d2-crowd.ts |
| 心跳 | agent-ctx/W27-D2-PROGRESS.md |
| 本报告 | agent-ctx/W27-D2-FINAL.md |

**tsc**：src 全域 0 错（并发代理 lexecutor/mdtx 中间态波动与其归属代理有关；physics.ts/
launcher.ts 自身 0 错）。**eslint**：两文件 0 问题。未 commit/push（auto-backup 守护自动快照过）。
未启动任何浏览器/Xvfb。
