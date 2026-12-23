# W20R-R2 PROGRESS — 战役退出保存 浏览器端到端验证 + 缺口修复

- ID: W20R-R2
- 任务: New Issue 2（A2 已实现）的端到端验证与缺口修复
- 所有权: game/sector-save.ts、io/**、ui/dialogs.ts（仅退出段）
- 开始时间: 2025-12-xx W20-R 第二波
- 日志:

## Round 0 — 启动
- 已读 W20R-SHARED-BRIEF.md（地面规则/浏览器锁/所有权表）。
- 已读 W20-A2-PROGRESS.md（A2 完整实现记录：sector-save.ts 349 行 + mapio 拦截 + dialogs quit 钩子）。
- 已读 sector-save.ts 全文（349 行确认）。
- 下一步: 静态复查 A2 三个改动点（mapio.ts / dialogs.ts 退出段），确认现状与 lint/tsc 基线，然后排队浏览器锁做端到端验证。

## Round 1 — 静态复查（地图/规则/事件接线）
- mapio.ts L61 import + L384 `if (await tryResumeSectorSave(fi)) return;` 拦截存在 ✓。
- dialogs.ts: L2214 listSaves 过滤 sector 存档（parseSectorKey(meta.rules.sector)!==null → skip）✓；L2714 quit 标签 `state.isCampaign ? 'save.quit' : 'quit'` ✓；L2807-2809 quit 钩子 `campaign && !gameOver → await saveCurrentSector('quit')` 在 logic.reset 前 ✓。
- 路径匹配核验: preset 地图 Fi = `Core.files.internal('maps').child('serpulo/groundZero.msav')` → path() = `maps/serpulo/groundZero.msav`（fi.ts internal() 会 normalizeInternalPath 去掉 assets/ 前缀）→ 与 tryResumeSectorSave L185 的 `maps/${planet}/${preset.name}.msav` 一致 ✓。Ground Zero = sector 15（planets.ts L237），存档名 `sector-serpulo-15.msav`。
- 存档目录核验: Vars.saveDirectory = dataDirectory('saves/').child('saves/') → IndexedDB key 为 `saves/saves/sector-serpulo-15.msav`（不是任务描述里的 saves/sector-*，但 listSaves/deleteSectorSaveSlots/getSectorSaveFile 全部一致使用 Vars.saveDirectory，功能无影响；报告注明）。
- 事件链核验（全部走查源码确认）:
  - state.reset() 先 fire ResetEvent 再清 rules/st（state.ts L1917-1919）→ 退出时 logic.reset 先 world.clear（logic.ts L497）→ ResetEvent 处理器 world.width()===0 跳过，无双重保存 ✓。
  - A→B 切换: startGame system 阶段 state.reset() 时旧世界还在（startGame 不清 world）→ ResetEvent 时 isGame=true、rules.sector=A → 'switch' 保存 = Control.playSector L437-440 ✓。
  - 恢复路径: tryResume→SaveIO.load→loadBytes 先 state.reset（此时 st=menu → 'switch' 处理器 isGame=false 跳过）→ prevSector 回填（saveio L1497-1510）→ pendingResume stash ✓。
  - beginRun: state.rules=launch rules、wave=1、grace wavetime、tick=0（logic.ts L326-336, L424-438）→ 首帧 beforeGameUpdate（logic.ts L109，先于 state.update L132 波次计时）applyPendingResume 回填 ✓。
  - PlayEvent 监听器 pendingResume!==null 跳过 entry-save（Control.playSector L452-551 语义）✓。
  - 玩家位置: readMeta→lastViewPos（saveio L499-508）→ beginRun→control.begin→inputhandler.begin L588-601 用 lastViewPos 定位相机+respawnAt(core,cx,cy) ✓。
  - bank 一致性: saveCurrentSector 同步写 msav + saveSectorAtCapture bank → 恢复时 logic.play bankExists 分支 clear+re-seed（logic.ts L392-409）与 msav 核心物品同源，无复制 ✓。
  - newGame gate: hasSectorItems=true → 不放降落动画（logic.ts L462-466）= Java re-entry 不放 cutscene ✓。
  - gameOver: ResetEvent 处理器 gameOver 检查在 world.width 检查之前（sector-save.ts L320-324）→ 无论 quitToMenu（纯 state.reset）还是 logic.reset 路径都能删档 ✓。
- 静态结论: A2 实现接线完整，未发现逻辑缺口。待浏览器实测确认。
- Java 行号抽查（Saves.java/PausedDialog.java/Control.java 原文比对）全部属实 ✓（getSectorFile/saveSector/update autosave/SaveSlot.save/isHidden/runExitSave/playSector L437-458/L553-559/L583-584/dispose L596-606）。
- 补充核验: bundle.properties L124 `save.quit = Save & Quit` ✓；暂停菜单 save/load 行仅非战役显示（dialogs.ts L2667，Java L85-89 同）→ 不可能产生带 rules.sector 的手动存档 → listSaves 过滤只影响 sector-*.msav ✓；maps.all 的 fi 路径与 internal('maps') 一致无碰撞 ✓；Settings.getInt(name,def) 存在（arc/settings.ts L102）✓；winWave 触发条件（logic.ts L232-239）可用于 capture 场景（eval 设 winWave=1+enemies=0）；GameOverDialog @menu → logic.reset+quitToMenu（dialogs-gameover.ts L261-267）→ gameOver 删档路径可达 ✓。
- lint: 3 个所有权文件 eslint EXIT 0 ✓（tsc 待收尾，当前 available 内存 898MB 不足 1GB，且 R3 正在用浏览器，避免挤爆）。
- 下一步: 写 E2E 会话脚本（基于 tmp-w20a9/lib.sh 模式），轮询抢浏览器锁。

## Round 2 — E2E 脚本准备完成（等锁中）
- tmp-w20r2/: lib.sh（A9 会话助手改名）、probes.sh（GSTATE/COREPOS/COREITEMS/placeblk/readblk/givecore/tpunit/IDBSTART+IDBREAD 两步 IndexedDB 探测/idbput/idbdel/esc/pmprobe）、enter.sh（enter_gz: Play→Campaign→首起 Serpulo 选择→Launch/Go/Resume→程序化 selectSector(GZ)+playSelected 兜底，来自 W19-F2 s1-a9.sh 验证过的模式）、s1-s6 六个场景脚本。
- 场景设计要点:
  - s1: 清 IDB 存档+bank → fresh 进 GZ → placeblk conveyor×2+mechanical-drill（真实 pickBlock/placeAt 不行——A9 用 tile.setBlock；用 A9 的 setBlock 模式）→ givecore copper123/lead45 → tpunit 玩家传送 → wavetime=0.05 强制推进波次 → Esc → 验证 quit 标签 "Save & Quit" → 点退出+确认 → IDB 出现 sector-serpulo-15。
  - s2: 重进 → 与 s1 基线（s1-state3.json/s1-blocks.txt/s1-items.txt/s1-tp.txt）对比 sector/wave 相等、tick≥基线、unit 位置距离≤40、方块三连、物品。
  - s3: idbput 破坏主档+idbdel backup → 重进 → 应 fresh（无 conveyor、物品=loadout 非 123）→ 损档被删+launch 存档重建（gzBytes≥1000）。
  - s4: 菜单 Play→Load Game → 对话框 labels 无 sector-serpulo-15。
  - s5: saveinterval=5s（Core.settings.put，加速测试同代码路径）→ 放 block(6,0)+tp B → 等 12s → saveinterval=3600 关自动 → 放 block(7,0)+tp C → 手动 dispatch pagehide → 等 4s → 真实 reload → 重进 → block6 恢复=autosave PASS、block7 恢复=dispose 完成（否则 best-effort 已文档化）。恢复 saveinterval=60。
  - s6: 强制 winWave=wave → sectorCapture → sector-captured=1 + 存档存在（capture 保存）→ 杀全部核心 → GameOverDialog(战役)= "Continue"（dialogs-gameover.ts L227-233，不 reset）→ planet 对话框 Back → Esc → Save & Quit（gameOver 守卫不存）→ 确认 → menu → IDB 无 sector-serpulo-15 + bank 键 null。
- 关键路径核验: campaign GameOverDialog 是 Continue 非 Menu（L227-233）；Tiles.get(x,y) 公有 ✓；state.st 运行时可读 ✓；Settings 存 localStorage 'arc-settings' JSON、Core.settings.put 可改 saveinterval ✓；captureSector 键 `sector-captured-serpulo-15` ✓；logic.sectorCapture→captureSector→SectorCaptureEvent ✓。
- 浏览器锁: W20-R3 自 epoch 1797001789 持有（R3 是浏览器主力，属正常）。静态复查已完成，排队等锁。
