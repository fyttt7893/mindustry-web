# W19-A9 PROGRESS — io/maps/research/logic/techtree/teams (Items #16 #21 #24)

- ID: W19-A9
- 任务号: #16 单位上限=0, #21 编辑器地图状态未保存, #24 赛普罗第一章无法解锁上方内容
- 所有权: src/game/mindustry/io/**, maps/**, game/research.ts, game/logic.ts, content/techtree.ts, core/teams.ts
- 开始时间: W19 波次
- 日志:

## Round 1 — 基线验证
- 已读 W19-SHARED-BRIEF.md（§0.5：镜像 c401a18 是 09:08 快照，W18-A10 的 saveSectorAtCapture 修复 11:0x 落地 → 大概率不在镜像，需重建）。
- 已读 W18-A10-PROGRESS.md 全文（round 1-7）。关键结论：
  - #24 修复链 = dialogs-campaign.ts +549（isCaptured/isAttacked/allowNumberedLaunch L366-370、canSelect serpulo L1422-1425、expandTable 等）+ research.ts saveSectorAtCapture (L820-838) + logic.ts sectorCapture 尾部 hook (L308-312)。
  - GAP 根因：Java Logic.java L394-425 sectorCapture 捕获时立即 saveSector（"save, just in case"）；port 只在 run 结束 bank → 硬重载丢 bestCoreType → 编号邻居保持锁定。
- 下一步：grep 当前基线验证哪些在、哪些丢。

## Round 2 — 基线 grep 结果
- `saveSectorAtCapture`：**基线 0 命中 → 确认丢失，需重建**（W18-A10 round 7 修复 11:0x 落地，晚于镜像 c401a18 09:08 快照）。
- `allowNumberedLaunch`：**已在基线**（dialogs-campaign.ts L362-370/L1416-1447/L2039-2047）→ W18-A10 round-5 的 dialogs-campaign.ts +549 修复已在（b15f4d7/bce5da4 早于镜像快照或被镜像合并）。
- `unitCap`：teams.ts L298 getter 在位（从 cores 求和 unitCapModifier）；world.ts L106 WorldLoadEvent 里 registerCore；hud.ts L1714-1723 unitsGetCap（A4 所有，只读）。content blocks.ts L3519-3588: unitCapModifier 8/16/24/15/15/15。
- Java 参考恢复：`/tmp/mindustry-ref`（git tag **v159.7**，工作树 sparse）。已把 Logic.java/Saves.java/MapEditorDialog.java/HudFragment.java/Units.java/Teams.java/Blocks.java/CoreBlock.java/SectorPreset.java/SerpuloTechTree.java/SerpuloPlanetGenerator.java/PlanetDialog.java/Objectives.java/Universe.java/SectorInfo.java/Control.java 提取到 agent-ctx/tmp/w19a9-ref/。
- 下一步：逐问题 Java 对照。

## Round 3 — #16 静态对照（Java）
- Java Units.java L119-125 `getCap`: `(team==waveTeam&&!pvp) || (isCampaign&&team==waveTeam) || disableUnitCap || ignoreUnitCap → MAX`；否则 `max(0, unitCapVariable ? rules.unitCap + team.data().unitCap : rules.unitCap)`。port hud.ts L1714-1723 / production.ts L937-939 / payloads.ts L577-579 / env-binding.ts L470-479 全部同公式（env-binding 是 L470 版）。
- Java BlockIndexer.java L216/L614：`data.unitCap ±= tile.block().unitCapModifier`（字段累加）；port 改为 getter 求和（teams.ts L298-304，cores.length 求和 unitCapModifier）——等价，已验证。
- Java Blocks.java L3138/3150/3163/3185/3202/3220 = 8/16/24/15/15/15；CoreBlock.java L78 ctor 默认 10。port blocks.ts L3519-3588 与 blocks-def.ts L3012(=10) 一致 ✔。
- Java HudFragment 无独立 unit cap 显示 → 用户看到的 0 就是 UnitFactory/Reconstructor 的 bar.unitcap（hud.ts L3044-3058，A4 文件只读）。
- 数据链疑点需浏览器 eval 验证：`sharded.data().cores.length`、`.unitCap`、`cores[0].block.unitCapModifier`、`state.rules.unitCap`、`unitCapVariable`。

## Round 4 — #24 修复落地（saveSectorAtCapture 重建）
- research.ts：新增 `saveSectorAtCapture()`（L855-879，插在 bankOnRunEnd 之后）——同 bankCurrentSectorItems 的 keys（sector-items/bestcore/wave），不 arm bankedRunKey；Java 依据 Logic.java L416-418（"save, just in case"）+ Saves.java L253-262 + SectorInfo.prepare L197-220。researchApi 导出已加（L1461）。
- logic.ts：L58 import 增加 saveSectorAtCapture；sectorCapture 尾部 L308-315 调用 hook。
- 其余 W18-A10 round-5 链已在基线确认：dialogs-campaign.ts isAttacked/isCaptured L348-367、updateBaseCoverage L459-465、expandTable/rebuildList L1180-1287、findLaunchCandidate L2036-2088、sectorRect L699-755；techtree.ts L695-704 frozenForest 节点 = SerpuloTechTree.java L450-455 ✔。
- 下一步：#21 编辑器 Java 对照（MapEditorDialog.java）。

## Round 5 — #21 验证（静态）
- W18-A9 的编辑器 WIP 持久化修复**已全部在基线**（dialogs-editor.ts L809-981：scheduleWipSnapshot/writeWipSnapshot/clearWipSnapshot/tryResumeEditorSession + pagehide flush；hooks 在 L498/514/538/607/616/670/2830/2872/2889-2907/3704/3839/4099）。Java 对照确认：编辑器无 autosave/临时文件（内存 only），唯一持久化是 save() → maps.saveMap（MapEditorDialog.java L395-448）；tryExit confirm 丢弃（L791-797）；新开编辑器 = 空白 200x200（shown L296-302）。W18-A9 的 web 适配（重载=进程被杀，快照续会话）与该语义一致。
- #21 待办：浏览器验证（画图→reload→恢复；Quit confirm→丢弃）。#16 待浏览器 eval 探针。#24 已改完待验证。

## Round 6 — #16 根因定案（git 考古 + 双 harness）
- **根因**：用户反馈基于旧基线 ccddb7c —— `git show ccddb7c:src/game/mindustry/core/teams.ts` L289 是 `public unitCap = 0;`（普通字段，无人更新）→ unitsGetCap 恒 0。**W16 的 unitCap getter 修复已随镜像 merge 回基线**（commit 6b38ce8 "W16 partial state: ... unitCap getter ..."，teams.ts L298 getter）。#16 无需改代码——补验证。
- Harness 1（agent-ctx/tmp/w19a9-unitcap.ts，headless bun）：12/12 PASS——content 8/16/24、size 3/4/5、register/unregister 增减、WorldLoadEvent 清零重建、默认 rules（unitCap=0,variable=true,defaultTeam=sharded）、effective cap=8、canCreate 0<8。
- Harness 2（agent-ctx/tmp/w19a9-gzload.ts）：真实 groundZero.msav 经 MapIO/SaveIO 端到端加载（fetch shim → :3000）——61 builds、1 sharded core=core-shard(mod=8,size=3)、dataUnitCap=8、**effectiveCap=8** ✔。Java 依据：Units.java L119-125、Blocks.java L3138、Rules.java L75/L157（unitCapVariable=true/unitCap=0 默认，GZ 地图 rules 无此二键——w19a9-maprules 探针证实 4 图均无）。
- #16 待浏览器确认 factory bar 显示（hud.ts 归 A4 只读；数据层已证正确）。

## Round 7 — R3 接手（19:21）
- 接手代理 W19-R3。A9 所有权文件 mtime 全部 ≤15:30:56（>3h 无更新），接管安全。
- 浏览器锁 owner=W19-A5 epoch 1839s 前（>1200s）→ 稍后按协议强制接管。
- 计划：#24/#21 静态完整性 grep → live 验证 #16 factory bar + #21 编辑器 → 巡检 7 断点 → lint → 最终报告。

## Round 8 — R3 live 验证环境战况（19:31）
- 巡检期间重大发现（写入 W19-R3-巡检.md 详述）：watchdog.sh（W19-OPS2，17:31 起）在可用内存 <800MB 时 pkill chrome——18:31-19:31 共 23 次，这就是 A3/A5 等"等浏览器锁"停滞的直接原因；dev server 被 OOM 杀 7 次由 watchdog 自动重启（18:46:57 / 19:29:21 / 19:30:13）。本轮 R3 的首个会话也被 19:26:41 pkill 击杀。
- A3 的 go6.sh + s1/s2.json（18:53-54）证明 A10 的 lazy-boot 后游戏 CAN boot 到菜单且 __game 可用（scene 树含 Play/Database/Editor/... 按钮），A10 回归论存疑，改为"环境性 OOM 主因 + 待复测"。
- 复测策略：无并发 chrome + 内存 >1.4GB 窗口内一次性连续流会话（server-side wait，无 bash sleep 空档）。
