# W27-A1 FINAL — 带电钻头 15 秒静默消失 根因审计（Java v160.8 对照）

P0 审计 · W27-A1 · 纯代码审计（未改 src/）· 交付 W27-A2 执行修复

---

## 0. 执行摘要（3-5 句）

带电钻头静默消失**不是钻头自身代码路径造成的**：Java 与 JS 的 Drill/BurstDrill updateTile 均无任何自删逻辑。在 JS 移植中，能让 tile 无声变 air 的路径只有 3 条：**（A）ConstructBuild 工地 plan 失效后的 auto-remove（buildblock.ts L202-211，JS 比 Java 多了 `tile.remove()`）**、**（B）多方块放置 pass-0 重叠清除（tile.ts L505-507）**、**（C）killed()（可见爆炸，非静默，排除）**；电力图/消费链/PowerGraph 全程无移除逻辑。headless 复现（空世界、真实地图、完整 placeAt→工地→完工链，共 5 组 harness、40 秒模拟）**未能复现消失**，但同链路确定性复现了 W26-B 报告的 `origin.msav` regen-projector 读档失败（Erekir 战役首图**根本无法干净加载**）。最终判定：最可能根因是 **「工地期钻头（build3/4/5 ConstructBuild）在 plan 失效/断档后被 JS 移植的 auto-remove 静默清掉」**（与主控直放 setBlock 不消失、正常游玩经工地路径消失的两侧证据全部吻合），次可能为**半载世界/断档存档里的陈旧代理方块被后续放置的 pass-0 清除连带波及**。

---

## 1. 事实基础（全部源码行号验证）

### 1.1 Java 对照（/home/z/mindustry-ref/Mindustry-160.8/）

| 事实 | Java 位置 | 说明 |
|---|---|---|
| Drill.updateTile 无自删 | Drill.java L287-325 | 只有 dump/offload/progress/effect；无 kill/remove |
| BurstDrill.updateTile 无自删 | BurstDrill.java L76-120 | 同上 |
| 块类型 | Blocks.java L2884/2896/2905/2918/3089/3112 | mechanical(2,无电)/pneumatic(2,无电)/laser(3,电)/blast(4,电)=Drill；impact(4,电)/eruption(5,电)=BurstDrill；**plasmaBore(2,电)=BeamDrill** |
| 受影响集判别 | 上行 | 受影响 = size≥3 的 Drill 系（且带电）；不受影响 = size 2（plasmaBore 带电也不消失 → "带电"不是充分条件，"size≥3"才覆盖全部案例） |
| 工地 plan 失效行为 | ConstructBlock.java L240-246 | `if(current == Blocks.air){ remove(); }` —— **仅 remove()（移出实体组），不动 tile** |
| PowerNode autolink | PowerNode.java L395-410 | links>0 早退 → getPotentialLinks → configureAny；JS 一致 |
| 休眠周期 | BuildingComp.java `timeToSleep = 60f*60f` | 60 秒 |

### 1.2 JS 移植侧关键路径（/home/z/my-project/src/game/mindustry/）

| 路径 | JS 位置 | 性质 |
|---|---|---|
| **工地 auto-remove（唯一全静默 tile→air）** | world/blocks/buildblock.ts L202-211 | `plan==null → this.remove(); if(tile.build===this) tile.remove()` —— 无 FX、无事件、无 console。**L209 的 `tile.remove()` 是 JS 相对 Java 的移植偏差（Java 只 remove() 实体组）** |
| **多方块放置 pass-0 清场** | world/tile.ts L489-517（L507 `other.setBlock(airBlock())`） | 任何 size≥2 方块放置会把它足迹内已有方块静默清为 air（Java Tile.java L275-278 同款，但 Java 由 validPlace 阻止重叠放置） |
| killed() | world/building.ts L1161-1175 | 有 BlockDestroyEvent + onDestroyed 爆炸（可见，排除"静默"） |
| damage→killed | building.ts L1109-1112 | health≤0 才触发；**NaN health 时 `NaN<=0`为 false 不触发**（反直觉但无害） |
| setProp health→killed | building.ts L2139-2148 | 仅 logic 处理器 |
| deconstructFinish | buildblock.ts L891-906 / entities/physics.ts L445-457 / ai/plans.ts L591-602 | 有 break FX + BlockBuildEndEvent（可见，排除） |
| guarded 吞异常 | game/logic.ts L65-77 | try-catch 但**首错必 console.error**（按 id 去重只影响后续）→ "无 console 错误"基本排除异常路径 |
| PowerGraph | world/power.ts 全文 | 无移除建筑逻辑，1:1 Java |
| updateConsumption | building.ts L1761-1822 | 1:1 Java；efficiency=0/NaN 只是停转，不删方块 |
| autolink | building.ts L926-939 placed() / blocks/powerblocks.ts L630-640 / apply.ts L916-967 | 全部只加 link/并图，无破坏 |
| 休眠 | building.ts L229 `timeToSleep = 60*1` | **真实移植偏差：1 秒 vs Java 60 秒**（conveyor/conduit 1 秒就停止更新；非本 bug 但应修） |
| 地图区禁用 | building.ts L797-818 allowUpdate | limitMapArea 区外 enabled=false（静默禁用，不移除） |

### 1.3 经验证据（bun headless harness，无浏览器）

- 空世界 + constructFinish（含 placed()/autolink）+ 供电：运转 1800 tick 不消失。
- groundZero/onset 真实地图 + constructFinish：不消失。
- **完整施工链**（placeAt→BuildPlan→placeBlockSite→build3 工地→builder 驱动→constructFinish→autolink→供电→采矿→满仓停转）：2400 tick 不消失（t=92 完工）。
- 主控"laser-drill 计划卡住未施工" = 核心缺资源（workPlan hasAll false → plan.stuck，Java 同语义）——**不是 bug**。
- **origin.msav（Erekir 战役首图）确定性加载失败**：`Error reading region "map": Failed to read tile entity of block: regen-projector: Out of bounds access`（io/saveio.ts L783-790 抛出）——即 W26-B 看到的报错图。加载**中止**（非跳过）→ 世界半载，**垃圾值不会泄入其他建筑**（削弱"垃圾值流入钻头"假说：钻头是载入后新放、字段全新）。

---

## 2. 根因矩阵（嫌疑 × 代码路径 × Java 对照 × 置信度）

| # | 嫌疑 | 代码路径 | Java 对照 | 置信度 |
|---|---|---|---|---|
| S1 | **钻头尚在工地期（ConstructBuild）时 plan 失效 → auto-remove 静默清 tile**。JS：buildblock.ts L202-211（L209 `tile.remove()` 为 JS 附加）。触发 plan 失效的子路径：a) 存档/战役恢复 read 把 current 读成 air（buildblock.ts L536 注释：current==air→plan null→下帧自删）；b) plan.block 被 external 清空（未找到 writer，弱）；c) 工地 read 失败（readChunkReads 抛出被上层吞掉后残留半初始化工地）。**与两侧复现证据吻合**：直放 setBlock（无工地阶段）永不消失；正常游玩（经工地）消失；且只有 size≥3 的大钻头工地长/被关注 | Java ConstructBlock.java L240-246 仅 `remove()`（实体组）**不 tile.remove()** → JS 是行为偏差；Java 侧即使 current==air 也留 ghost，不静默清场 | **高**（机制吻合度最高；但 headless 未能直接复现触发事件） |
| S2 | **半载世界/断档战役流的多方块代理残片被 pass-0 连环清除**。origin 加载抛出后世界半载（tiles/buildings 已入、context.end() 已跑）：存在 blockID≠air 但 build 缺失/失联的残片；玩家随后放置 power-node/source（1×1 不触发 pass-0；但若附近有**战役重试后的 build3 工地或 2×2+ 残片**，任何 size≥2 放置的 pass-0 会把足迹内方块静默清 air，把"钻头"（或其工地）无声扫掉）。tile.ts L489-517 | Java Tile.java L275-278 同款 pass-0；Java 由 validPlace/敌方建筑阻断覆盖放置；JS 空世界 validPlace 依赖同样检查，但**半载世界的代理残片可绕过**（blockID=实体块但 build 已 remove → `tile.build==null` 时 isCenter/占位判断错位） | 中 |
| S3 | 断档 entities 区喂出的垃圾**单位/建筑**（W26-B 见到 regen-projector 与 payload-router 两种报错 → 其流程曾"继续读过"，流错位后单位字段成垃圾）→ 垃圾单位/炮塔打掉钻头 | Java 有同类 readRegion 防护；JS killed() 必发爆炸（非静默）→ 与"静默"矛盾 | 低-中 |
| S4 | 电力图 autolink 破坏消费方 | power.ts/powerblocks.ts/apply.ts 全链已审计：只加链/并图 | **排除**（低） |
| S5 | 钻头自身 updateTile/效率链异常导致自删 | production.ts L291-342/442-492 1:1 Java；guarded 首错必打印 console | **排除**（低） |
| S6 | 渲染层不可见（tile 还在、只是不画） | drawBlocks（blockrenderer.ts L2578-2676）对 drill 走 hasDrawOverride→build.draw()；抛错会传播成 console 错误 | 低 |
| S7 | 15 秒周期定时器 | 全库无 15s 周期（pathfinder 900 ticks=15s 但只重算流场；timeToSleep=1s 偏差但只影响 conveyor 更新） | **排除**（15s 更可能是工地工期/观察窗） |

---

## 3. 最终根因判定（按可能性排序）

1. **【主判定】S1：工地期静默 auto-remove（JS 移植偏差）** —— `buildblock.ts L202-211` 在 plan 失效时执行 `this.remove(); this.tile.remove();`（Java 只 remove() 实体组不动 tile）。钻头消失的"15 秒"窗口与 build3/4/5 工地工期吻合；直放 setBlock（跳过工地）不消失、正常游玩（经工地）消失的两侧证据全部吻合；"带电/大钻头"相关性与"工地工期更长、玩家更关注"相关。触发器最可能是 **战役 sector-save 恢复流里工地 read 半初始化/失败**（readChunkReads 失败被吞或 current 读 air → plan=null → 下帧静默清场）——与 W26-B 断档读档错误同源。
2. **【次判定】S2：半载世界残片 + pass-0 连清** —— origin 断载留下的失联代理方块，在后续任意多方块放置中被 `tile.setBlock` pass-0（L507）静默扫除，误伤钻头/其工地。
3. **【贡献因子·确定复现】origin.msav 读档失败本身**（saveio readMap → regen-projector readAll "Out of bounds access"）：使 Erekir 战役首图无法干净载入、世界半载——上述两个判定的共同上游。

## 4. 给 W27-A2 的修复建议（可直接执行）

### F1（P0，主判定对应）：工地 auto-remove 对齐 Java + 保底守卫
`src/game/mindustry/world/blocks/buildblock.ts` L202-211：

```ts
updateTile(): void {
  // Java ConstructBlock.java L240-246: current==air → remove() ONLY (entity-group);
  // the tile keeps the site block (drawn as ghost) — the JS `tile.remove()`
  // (silent tile→air) is a port deviation and the top suspect of the
  // "powered drill silently disappears" bug (W27-A1 S1).
  if (this.plan !== null && !this.plan.breaking && (this.plan.block === null || this.plan.block.isAir())) {
    this.plan = null;
  }
  if (this.plan === null) {
    this.remove();
    // DO NOT tile.remove() here — Java never does.
    // (if a no-build tile cleanup is truly needed, gate it on
    //  state.isEditor || world.isGenerating() && log a warn with stack.)
    return;
  }
  ...
```
同时给 `read()`（buildblock.ts L505-540 附近，current==air → plan=null 分支）加**读失败守卫**：readChunkReads/readAll 抛出时不要让工地带 null plan 存活到下一帧（就地 remove 或重建 plan）。

### F2（P0，确定复现的加载失败）：修 regen-projector readAll 长度失配
`io/saveio.ts L783-790` 抛 `Failed to read tile entity of block: regen-projector: Out of bounds access`——定位 RegenProjector/MendProjectorBuild 的 read/write 字节数与 Java 不一致（defense.ts 的 MendProjectorBuild 行为被 apply.ts 用作 regen-projector 近似——见 apply.ts known gaps 清单里 "regen-projector: RegenProjector continuous heal approximated by MendProjectorBuild"）。**对照 Java RegenProjector.RegenProjectorBuild.write/read（RegenProjector.java）逐字段核对字节数**；同理核对 payload-router（PayloadRouterBuild）。

### F3（P1）：活体捕捉 canary（下一局必中）
在 dev 模式给 tile→air 加一次性栈记录（已在本轮 harness 验证有效——3 行 monkey-patch 就抓到全部施工期清场调用点）：

```ts
// world/tile.ts（或 dev-only 模块）
const __origSetBlock = Tile.prototype.setBlock;
Tile.prototype.setBlock = function (type, ...rest) {
  if (type.name === 'air' && this.block.name !== 'air' && this.block.name !== 'build3' ... ) {
    console.warn('[canary] tile', this.x, this.y, this.block.name, '-> air',
      new Error().stack?.split('\n').slice(1, 6).join('\n'));
  }
  return __origSetBlock.call(this, type, ...rest);
};
```
配合对 `laser-drill` 足迹 9 格的专用哨兵，下一局 15 秒窗口内直接打印"谁删的钻头"完整栈。

### F4（P2，顺带发现的移植偏差）：`timeToSleep` 60× 偏差
`world/building.ts L229`：`const timeToSleep = 60 * 1;` → 应为 `60 * 60`（Java BuildingComp `60f*60f`）。影响：conveyor/conduit 闲置 1 秒即停更（Java 60 秒）。

### F5（P2）：half-load 状态防护
`startGame`/`MapIO.loadMap` 失败后 `world.setInvalidMap(true)` 时，顺带 `world.clear()` 或标记 `world.brokenLoad`，防止半载世界带着失联代理残片进入下一次 startGame（S2 的上游）。

## 5. 诚实降级声明

- headless 复现尝试（5 组 harness、最长 2400 tick）**未能直接复现"消失"**；未覆盖浏览器渲染层、真实玩家单位、敌波与 origin 断载后的战役重试/sector-save 恢复流。S1 为主判定是基于"唯一静默路径 + 两侧复现证据吻合 + JS-Java 偏差"的机制推断，置信度评级"高（机制）/中（现场未复现）"。
- F2（origin.msav 加载失败）是本轮**确定性复现**的 P0 缺陷，无论钻头根因归属如何都必须修（Erekir 战役首图无法启动）。

## 6. 本轮产物

- `/home/z/my-project/agent-ctx/W27-A1-FINAL.md`（本文件）
- `/home/z/my-project/agent-ctx/W27-A1-PROGRESS.md`（全程心跳）
- harness（可复用）：`agent-ctx/W27-A1-harness.ts`（空世界）、`W27-A1-harness2.ts`（真实地图，参数化 msav 路径）、`W27-A1-harness3.ts`（完整施工链）、`W27-A1-mapscan.ts`（地图块统计/读错扫描）、`W27-A1-debug-autolink.ts`、`W27-A1-dbgrun.ts`
- 运行方式：`cd /home/z/my-project && bun agent-ctx/W27-A1-harness2.ts maps/serpulo/groundZero.msav`
