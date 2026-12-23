# W20-R8 进度 — 深度审计③ logic/游戏状态域（只读）

- ID: W20-R8
- 任务: 只读审计 logic/游戏状态域（game/logic.ts, game/waves.ts, core/state.ts, core/game.ts, core/teams.ts, logic/** 对照 Java Logic.java/GameState.java/LogicHandler.java/GameControl/WaveSpawner/SpawnGroup/Teams）
- 所有权: 只读（不改任何游戏代码）
- 开始时间: 2025-06-xx (session start)
- 基线: git 8d5bd61

## 审计计划（覆盖矩阵）
1. core/GameState.java ↔ core/state.ts — State enum/状态机/wave/wavetime/tick/stats
2. core/Logic.java ↔ game/logic.ts — update/sector capture/gameOver/waves 推进
3. game/WaveSpawner.java + SpawnGroup.java ↔ game/waves.ts — 波次生成/缩放/boss/攻击模式
4. core/GameControl/ClientControl ↔ core/game.ts — startGame/beginRun/loadSave
5. core/Team.java + game/Teams.java ↔ core/teams.ts — core 数量/economy/circular
6. logic/LogicHandler/Logician ↔ logic/logic.ts + lparser + lexecutor —（若时间允许）
7. world/Tile 序列化（若在 state.ts）

## 进度日志
- [ ] 启动：读取共享简报 + 目录结构

## 进度日志
- [x] 启动：读取共享简报 + 目录结构
- [x] 读 Java: GameState.java / Logic.java / WaveSpawner.java / SpawnGroup.java / Teams.java / Difficulty.java / GameStats.java / Rules.java / Waves.java / Control.java(L60-300,390-670)
- [x] 读 JS: game/logic.ts(全) / game/waves.ts(全) / core/state.ts(结构+GameState 类+GameStats+SpawnGroup+Rules) / core/game.ts(全) / core/teams.ts(全)
- [x] 核对: runWave/wavetime 推进/isWaitingWave/hasSpawns/checkGameState/sectorCapture/play loadout/Difficulty 表/Gamemode.apply/Teams 核心 — 大体 1:1
- [x] 发现 P0: typeCounts/unitCount 每帧被 updateTeamStats 清零但 updateTeamUnitStats(teams.ts L522 / waves.ts L654)不重算 count/unitsByType → countType 恒 0 → units.ts L1062/1180/1722、payloads.ts L610、production.ts L971 canCreate 恒 true(单位上限失效) + mapobjectives.ts L896 UnitCountObjective 永不满足 + hud.ts L3121 显示 0 (Java Teams.java L181-250 count() 每帧全量重算+payload 递归)
- [x] 发现 P1/P2 若干（enemies 计数用 !dead 而非 type.isEnemy; bosses 不筛 waveTeam; buildingsDestroyed/unitsCreated 无递增; defaultSpawns 缺 2 组 items; generateSpawns 4 处数值偏差）
- 下一步: fillItems/attackAfterWaves/envAttrs/prebuildAi 链、logic/ 目录 LogicHandler 抽查、world Tile 序列化、planet applyRules

## 二轮补充核对（完成）
- [x] intersect attackAfterWaves: JS planets.ts L392 有定义但 logic.ts L232-239 未实现分支（注释错误）→ P1
- [x] fillItems 每帧填充（Logic.java L544-553）JS 无 → P3（infiniteResources 同时开，影响小）
- [x] weather/envAttrs 已移植（type/weather.ts L616-669），时机在 afterGameUpdate（Java 在 updateEntities 前）→ P3
- [x] SetRuleI wave 相关 9 条逐条对照 LExecutor.java L1772-1780 → 全一致
- [x] playerNear（hud.ts L1334-1338）≈ Java playerNear（dead≈unit==null）→ 一致
- [x] SpawnGroup.getSpawned/getShield/toJson/fromJson → 一致（%spacing gate 保证整除，浮点/int 除法等价）
- [x] Team.isAI/isOnlyAI/needsFlowField/activateUnitFactories → 一致
- [x] Time.tick 暂停继续跑（webapp.ts L97 无 gate；Java Logic L536 在 !isPaused 内）→ P2 移交
- [x] Time.run payload pickup 补偿（PayloadComp L100-101）JS 增量式依赖 unit.add/remove，与每帧清零冲突（并入 P0-1）
- [x] Difficulty 表/UnitType.isEnemy=false 清单/Waves.java 全量对照 defaultSpawns+generateSpawns → 收敛为 4 项数值偏差
- [x] universe: Java 仅 campaign 推进（Logic L533-535），JS planet3d.ts 恒推进 → P3
- [x] sector-save.ts（wave/wavetime 恢复）属 R2 独占 → 跳过不重复审计
- [x] world/Tile 序列化在 io/mapio+saveio（A2/R2 域）→ 跳过
- [x] logic/ 目录（LExecutor/LParser/lparser）属 W10 移植域，本审计只抽样 waves 桥接（skipWave/wavetime setter/SetRuleI）→ 一致
- [x] Control.update 的 cutscene/afterGameOver 恢复段（L726-741）JS logic.ts L90-99 等价
审计完成，写最终报告 W20R-R8.md

## 完成（2025 session）
- 最终报告已写入 /home/z/my-project/agent-ctx/W20R-R8.md
- 结论：1:1 ≈ 88%；P0×1（D1 单位计数链）+ P1×2（D2 intersect attackAfterWaves、D3 enemies 口径）+ P2×7 + P3×8
- 未修改任何游戏代码；未执行任何 git 写操作
