# W21-A4 PROGRESS — Issue 4: 无法指挥单位 / 无法附身单位 / 单位 AI 移植不完全

任务：CommandMode 全链 + 附身（unitControl）+ AI 状态机偏差修复。
启动：2025-12-12（沙箱重置后第 3 波）。基准 v159.7 = /home/z/mindustry-ref/mindustry @ v159.7 (c9686eb)。

## Java 查证结论（全部带行号，详见最终报告）

### A. 指挥链（v159.7 实况 —— 注意：没有独立的 CommandMode.java！）
- commandMode 输入在 **DesktopInput.java**：
  - L300-310 进入/退出（shiftLeft=Binding.commandMode L39；commandmodehold 设置默认 true → HOLD 模式；canBoost 单位 + 与 boost 同键 → 禁用）
  - L312-313 selectedUnits 校验；L315-421 selectAllUnits(G)/selectAllUnitFactories(H)/ctrl+num 控制组
  - L499-501 keyRelease(select)+commandRect → selectUnitsRect；L571-574/L718-721 commandRect 起点双向（dead/alive）
  - L867-884 目标光标 + commandQueue(中键)；L901-917 tap→tapCommandUnit/selectTypedUnits；L919-932 touchDown→右键 commandTap
- 下发在 **InputHandler.java**：L309-407 commandUnits(@Remote)（switchToMove、canTarget 过滤、commandQueue、UnitGroup formation L369-397、Fx.moveCommand/attackCommand）；L410-442 setUnitCommand；L444-466 setUnitStance；L469-493 commandBuilding
- 选择辅助：L2174-2180 selectedCommandUnit；L2182-2194 selectedEnemyUnit；L2196-2207 selectedCommandBuildings；L2209-2219 selectedCommandUnits
- 绘制：L1200-1206 drawCommand；L1208-1234 drawCommanded(Targets)；L1236-1348 drawCommanded(flying)；L1350-1375 drawUnitSelection（OverlayRenderer.java L160 调用）
- 执行：**ai/types/CommandAI.java**（595 行，全文已读）+ ai/UnitCommand.java L74-117 loadAll + ai/UnitGroup.java formation
- 命令条 UI：**ui/fragments/PlacementFragment.java L443-673**（无独立 CommandFragment.java）

### B. 附身链（原版 v159.7 存在！DesktopInput Ctrl+左键）
- DesktopInput.java L423-436：`keyDown(Binding.control=controlLeft L17) && keyTap(select)` → Call.unitControl / buildingControlSelect
- InputHandler.java L2148-2164 selectedUnit()（最近 40f 内己方 AI playerControllable 单位，hitbox+6f 含鼠标）
- InputHandler.java L770-817 unitControl(@Remote)：isAI+同队+!dead+playerControllable 门；PlayerComp.unit(next)；dockedType 传递（before.spawnedByCore → unit.dockedType=before.type）；Call.unitDespawn（Units.java L97-101 效果+remove）；Fx.unitControl 延迟 + Fx.unitSpirit
- InputHandler.java L819-873 unitClear(@Remote) + DesktopInput L441-446 Binding.respawn=V：非 core 单位 → docked/core 单位在原地重生（coreUnitDock）；core 单位 → 标准重生（旧单位变 AI）
- InputHandler.java L1000-1016 update()：死后自动重新附身同型单位（~1s 一次，recentRespawnTimer/controlledType）
- InputHandler.java L1019-1034 checkUnit（Control.java L108-110 SaveLoadEvent 调用）
- PlayerComp.java L281-319 unit(next)：lastCommand 保存/恢复、旧单位 resetController、UnitChangeEvent、block=null
- Erekir 开局单位：非 SectorInfo.spawnUnit（未找到该函数）——玩家单位来自 CoreBlock.unitType（playerSpawn L94-120 / bestCore→CoreBlock.unitType），Erekir core 单位 evoke/incite/emanate coreUnitDock=true（content/units.ts L6243 等）

### C. AI 状态机（已全文对照）
- AIController.java L44-56 updateUnit 模板、L121-135 faceTarget/faceMovement、L141-161 pathfind、L172-256 updateWeapons、L285-295 retarget/findTarget、L318-351 circleAttack、L353-369 circle、L371-432 moveTo(arrive)
- FlyingAI.java L16-31（circleTarget→circleAttack else moveTo(range*0.8)+lookAt；无目标→回 dropZone）；L34-73 findTarget/findMainTarget
- GroundAI.java L21-85（core 距离内锁定 core 目标；pathfind(fieldCore)；elevation 下降；faceTarget；stuck 反堵 L63-84）
- MinerAI.java / RepairAI.java / BuilderAI.java / LogicAI.java / FlyingFollowAI.java 全文已读（行号见报告）
- v159.7 无 PayloadAI.java（payload 命令在 CommandAI.defaultBehavior L200-239 内联）

## JS 现状排查结论
- input/commandmode.ts（640 行）= PlacementFragment L443-673 命令条（W17-A7），已挂接 hud.ts L1964-1982 mainStack 交换 ✓
- inputhandler.ts（5926 行）：commandMode 链 W17-A7/W18-A6 已基本齐全（toggle/校验/G/H/控制组/框选/tap/右键/commandUnits/formation/drawCommanded/drawUnitSelection/cursor 全在，见 L885-1040、L1337-1627、L3923-4162、L5399-5470）
- ai/ 完整：aicontroller.ts + 16 个 types/*（CommandAI 1136 行 1:1）
- **缺口 1（核心）：附身链完全缺失** —— inputhandler.ts 无 selectedUnit/unitControl/unitClear/V 键/死后自动重控/checkUnit（L3651 注释自证 "The port has no Ctrl+click possession"）
- **缺口 2：RepairAI.hasStance('holdPosition') 传字符串**（repair-ai.ts L49）—— UnitStanceDef.name 是 'holdposition'，字符串 'holdPosition'.name===undefined → 永远 false，holdPosition 姿态对 repair 命令无效（真 BUG）
- MindustryX：/home/z/mdtx-ref 无 unit possession 功能（features/ 无 control 相关，patches 未含）——A7 域无此项可移交

## 进行中
- [x] inputhandler.ts：附身链（selectedUnit/unitControl/switchPlayerUnit/unitClear/V/自动重控/checkUnit + suppressShootTap + SaveLoadEvent→checkUnit）
- [x] repair-ai.ts：hasStance('holdPosition') → hasStance(UnitStances.holdPosition)（真 BUG 修复）
- [x] lint（exit 0）+ tsc（exit 0）+ dev :3000 = 200（dev.log 无错误）
- [x] 最终报告 agent-ctx/W21-A4.md

## 完成记录
- inputhandler.ts 修改点（全部带 W21-A4 标记，均为新增段，无既有段重写）：
  1. import：events 增 UnitControlEvent/UnitChangeEvent/SaveLoadEvent + type UnitRef；ai 增 type UnitCommandDef；world/building 增 Interval
  2. 字段块：controlledType / recentRespawnTimer / controlInterval / playerLastCommand / suppressShootTap（Java InputHandler L94-95/L86 + PlayerComp.lastCommand）
  3. constructor：Events.on(SaveLoadEvent → checkUnit)（Java Control.java L108-110）
  4. update()：suppressShootTap 帧清零；Ctrl+左键附身块（DesktopInput L423-436）；V 重生键（DesktopInput L441-446，gate 1:1 含 !locked/!paused/!hasField）
  5. shouldShoot()：+ !suppressShootTap（DesktopInput L429）
  6. updatePlayer()：controlledType 追踪 + 死后自动重控最近同型单位（InputHandler L1000-1016）
  7. 新增方法段：unitPlayerControllable（UnitComp L553-554）/ selectedUnit（L2148-2164）/ switchPlayerUnit（PlayerComp.unit L281-319）/ unitControl（L770-817）/ unitClear（L819-873）/ checkUnit（L1019-1034）
- 并发备注：验证期间 content/blocks.ts 出现过另一代理的瞬时 tsc 错误（4431/4434 AmmoData 缺字段），数分钟后该代理自行修复，最终 tsc 全绿非本人改动。

## 移交
- entities/unit.ts（B2/A5）：默认 'attack' 状态机是 GroundAI/FlyingAI 的近似（unit.ts L1706-1864 带 Java 行号注释，主要偏差：无 Building targetFlag 优先级链、无 getClosestSpawner 回港分支——后者其实有 pathfindTowardCore）。不动。
- mobileinput.ts：Java MobileInput L713-731 双击附身（unitTapped → Call.unitControl + recentRespawnTimer=1）未移植——桌面 Ctrl+点击已由本任务落地；移动端双击附身建议移动端波次接手（可直接调 impl.unitControl(unitTapped)）。
- ControlPathfinder 未移植（CommandAI 直线移动 + 无 unreachable 记录，command-ai.ts 头部已记录为偏差）。
- 命令链其余环节（W17-A7/W18-A6/W19-R2 已交付）本波复核为 1:1，无需改动：详见报告查证表。
