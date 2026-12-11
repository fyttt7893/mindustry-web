# W20-A1 PROGRESS — New Issue 1: 挖矿/建造互斥（纠正 W19-H1 误判）

- ID: W20-A1
- 任务: 用户原话："我指的是**不应该可以一边挖矿一边建造**。请查阅原版 Java 中玩家输入处理（Player / InputHandler）或单位状态机，找到挖掘与建造互斥的确切逻辑，并在 JS 端实现 1:1 还原。"
- 所有权文件: src/game/mindustry/input/**、entities/unit.ts、ai/types/miner-ai.ts、ai/types/builder-ai.ts
- 开始时间: 2026-12-10 (W20 波次)
- 背景误判: W19-H1 曾审计后结论"port 没有任何'采矿时禁止建造'的限制——与 Java 一致"→ 本轮证伪并纠正

## 日志

- [启动] 已读 W20-SHARED-BRIEF.md、W19-H1-PROGRESS.md。开始 Java 查证（v159.7: /home/z/mindustry-ref/mindustry/core/src）。

### Java 查证结论（v159.7，全部 rg 确证）
1. **MinerComp.java L35-37** `mining()` = `mineTile != null && !self().activelyBuilding()` —
   状态级互斥：建造优先（BUILDING HAS PRIORITY）。
2. **MinerComp.java L72-125 update()**：L88 `!validMine→mineTile=null`；**L91 `else if(mining() && item!=null)`**
   — 挖矿进度/粒子/音效/产矿全部只在 `mining()`（=!activelyBuilding）时推进；activelyBuilding 期间挖矿挂起
   （mineTile 不清除，队列空/离开 buildRange 后自动恢复）。
3. **BuilderComp.java L301-310 activelyBuilding()**：`isBuilding()(=plans非空) && updateBuilding`，且头计划
   在 buildRange 内（editor/无限资源跳过距离检查）。L262-264 isBuilding()=plans.size!=0（计划存在）。
4. **DesktopInput.java L695-730 点击链**（左键 tap 分支顺序）：L704 `isPlacing()` → 进入放置分支
   （手持方块时点击永远不进挖矿链）；L722-725 完整 cursor-event 链中
   **L724 `!player.unit().activelyBuilding()` 位于 tryBeginMine 之前（&& 短路）** —
   activelyBuilding 期间点击矿Tile **不会** tryBeginMine（也不能射击）。
5. **DesktopInput.java L608-610**：右键清 mineTile 仅当 `!isPlacing() && plans.isEmpty() && !commandMode`。
6. **UnitComp.java L194-203 prefRotation**：activelyBuilding&&rotateToBuilding → 面向建造计划；否则 mineTile。
7. **UnitType.java L1477/L1608**：drawMining/drawMiningBeam 均以 `unit.mining()` 为门（视觉互斥）。
8. InputHandler.java L2044-2068 tryBegin/tryStopMine、L2083-2090 canMine、L2267-2270 canShoot
   （`!mining() && !activelyBuilding()`）。
9. InputHandler.java L93/L987：input.isBuilding(默认true) 每帧同步到 `player.unit().updateBuilding(isBuilding)`。
   DesktopInput L667-674 E 键切换。BuilderComp L90 `!updateBuilding→return`（暂停建造）。

→ Java 语义：**挖矿与"实际建造"（activelyBuilding）互斥**；计划存在但人不在 buildRange 内时挖矿可继续
   （此时不算"在建造"）；一旦进入范围开始建造，挖矿进度/光束/音效全部挂起；建完（队列空）自动恢复挖矿。

### JS 端静态审计（与 W19-H1 结论相同的部分——逐函数 1:1，均已复核）
- unit.ts L1441-1443 mining()、L1451-1506 updateMining（L1473 门在 mining()）— 1:1。
- inputhandler.ts：L1412-1414 右键停挖、L1450-1528 点击链（L1465 isPlacing 先于 L1509 挖矿链，
  L1506 `!playerActivelyBuilding()` 短路在 tryBeginMine 前）、L1741 canShoot、L1761-1781 prefRotation、
  L3761-3814 tryBegin/tryStopMine/canMine — 全部 1:1。
- 帧序：launcher.ts L559-561 input.update→control.update(→pollInput+updateBuildPlans)→logic.update(→unit.update→updateMining)。
- playerActivelyBuilding() L3834-3846 = isBuilding && (activeSite!=null || plans[0] within buildRange) ≈ Java。
- 视觉：L4740 mine beam 门 u.mining()；probe L5807 注册于 begin/update（W19-A5 TDZ 修复）。

**矛盾：静态全 1:1，但用户实测可同时挖矿+建造。W19-H1 的误判=得出"Java 也没有互斥"的结论
（实际 Java 有：MinerComp.mining 的 !activelyBuilding 门 + DesktopInput L724 短路），且其 live repro
从未完成（r5/r6 点击漂移、r7/r8 OOM）。→ 必须完成 live repro 找出真实分歧点。**

- [进行中] 准备浏览器 live repro：W20-browser.lock；Custom Game；探针读
  mineTile/mining()/activelyBuilding()/activeSite/plans/site progress。
