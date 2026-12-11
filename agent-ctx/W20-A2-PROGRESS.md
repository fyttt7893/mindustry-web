# W20-A2 PROGRESS — 战役退出保存（New Issue 2）

- ID: W20-A2
- 任务: 战役中 Esc→退出不保存地图数据/玩家位置；查证 Java 原版退出时保存逻辑并 1:1 实现
- 所有权: io/**、ui/dialogs.ts（仅暂停菜单退出钩子）、新建 game/sector-save.ts
- 开始时间: W20 波次
- 日志:

## Round 0 — 启动
- 已读 W20-SHARED-BRIEF.md（地面规则/文件所有权/浏览器锁/进度协议）。
- 已读 W19-A9-PROGRESS.md（saveSectorAtCapture 在 game/research.ts L855-879，只是 localStorage 元数据 banking：sector-items/bestcore/wave 三键，非完整存档；research.ts 本轮归 A7 只读）。
- 下一步：Java 查证 Control.java 退出流程 + Saves.java autosave + Sector/SectorInfo 保存内容。

## Round 1 — Java 查证完成（v159.7）
触发时机 4+2 处保存点：
1. **Launch 新 sector**：Control.java L584 `control.saves.saveSector(sector)`（playNewSector 内，logic.play() 之后）→ Saves.java L253-263 创建 `saves/sector-<planet>-<id>.msav` 槽 + setAutosave(true) + 立即 save()。
2. **周期 autosave**：Saves.java L217-231 `time > getInt("saveinterval")*60`（arc Time.delta=1/60s 单位）→ current.save()。默认 saveinterval=60 秒（SettingsMenuDialog.java L374 sliderPref("saveinterval", 60, 10, 5*120, 10)）。
3. **Esc→退出**：PausedDialog.java L112 quit 按钮 → L157-168 showQuitConfirm → L181-212 runExitSave：`getCurrent()!=null && isAutosave() && !wasClient && !gameOver && !disableSave` → L204 `getCurrent().save()`（完整 SaveIO.save）→ logic.reset()。sector 槽 autosave 恒 true → 战役退出必存完整 msav。
4. **App 退出**：Control.java L596-606 dispose() → `SaveIO.save(getCurrent().file)`（浏览器对应 pagehide）。
5. （切 sector 前：Control.playSector L437-440 先 save 当前槽；PlanetDialog.java L1385-1393 launchSector 前 save。）
保存内容：SaveVersion.write L79-87 = meta(含 viewpos=玩家坐标 L144, rules, wave, tick) + patches + content + map(全量 tiles+buildings L212-289) + entities(units+plans L446-450) + markers + custom。meta 写前 campaign → SectorInfo.prepare（SectorInfo.java L199-256：items/hasCore/bestCoreType/wave/attack/spawnPosition…）+ Sector.saveInfo（Sector.java L101-103 localStorage JSON `planet-s-<id>-info`）。
恢复：PlanetDialog L1449 playSector(sector)（已有基地）→ Control.java L452-551 slot.load(完整 msav) → setAutosave(true) → 有 core 则直接 State.playing 继续；损坏则删槽 playNewSector。
玩家位置：meta tag "viewpos"，readMeta L168-171 `Core.camera.position.set; player.set`。
- 下一步：JS 端现状（io/saveio.ts 能力、dialogs.ts Esc 菜单、现有槽存储方式、sector 进入路径）。

## Round 2 — JS 端现状查证完成
- SaveIO（io/saveio.ts）：完整 msav 读写已有（write L439-447 七区域，writeMeta L453-484 含 viewpos=玩家坐标 L477；readMeta→lastViewPos→inputhandler.begin L588-600 恢复玩家位置+相机）；SaveIO.save 含 backup 轮转 L1444-1453；SaveIO.loadBytes 在 load 前 state.reset 且暂存 prevSector L1497-1510，readRules L519-535 从 save 的 rules JSON 恢复 rules.sector（state.ts L1321/L1503 序列化）。
- 存储介质：Fi = IndexedDB（arc/files/fi.ts，库 mindustry-web/files，key=路径）；saveDirectory = dataDirectory.child('saves/')（vars.ts L411-413）。现有存档槽即此介质，直接复用。
- Esc 菜单：dialogs.ts PausedDialogImpl L2578-2795；quit 按钮 L2704 → showQuitConfirm L2766-2794：**当前只 logic.reset+quitToMenu，无任何保存**（=本 issue 缺口）。quit 按钮标签固定 "@quit"（L2697-2702 注释自认 gap）。
- 战役进入：dialogs-campaign.ts launchSector L1598-1718（A7 文件，只读）→ 永远 fresh：preset→startGame(map)+MapIO.loadMap；numbered→startGame(null,sectorGen)→generateWorldImpl（**该 impl 仅 Random Map 按钮绑定（dialogs.ts L1755）——numbered 首次不点随机地图会落到 fallback 内置图，潜在既有 bug，记移交**）。
- startGame（core/game.ts L221-379，非我文件）：system 阶段 state.reset()（**ResetEvent 先于 rules 清空/st=menu 赋值**，state.ts L1917-1939）→ map 阶段 MapIO.loadMap（io/mapio.ts L369-379，**我文件**）→ contentcreate → beginRun（logic.play：loadout gate + bank 恢复 + newGame gate 都按 hasSectorItems bank 分支——天然兼容 resume）→ Ready。beginRun 会以 launch rules 覆盖 state.rules、wave=1、grace wavetime、tick=0、新 stats → resume 需在首个 game tick 前回填（beforeGameUpdate 消费 stash）。
- loadSave（game.ts L382-415）= 无 beginRun 的完整恢复流（SaveIO.load + playing + control.begin + HUD + music）——numbered sector 的移交方案直接用 loadSave(sectorFi)。
- research.ts（A7 只读）：parseSectorKey L696、saveSectorAtCapture L873-879（SectorInfo.prepare 元数据版）、bankOnRunEnd（logic.reset 前调用 + ResetEvent 监听，gameOver 分支删 bank）、markSectorBase（PlayEvent 监听 L1287-1303，懒注册 registerCampaignListeners L1251 模式）。元数据 banking 与我的 msav 保存互补不冲突。
- dialogs.ts 已有 deleteSectorSaveSlots L629-647（按 meta.rules.sector 删 saveDirectory 里的 sector 存档——前人已预见 sector 存档放 saveDirectory）；listSaves L2192-2212 列出全部 msav → **需按 Java SaveSlot.isHidden（Saves.java L381-383）+ LoadDialog.java L100 过滤 sector 存档**，否则 Load 对话框被污染。
- Java LoadDialog.java L100 确认 skip isHidden ✓；bundle "save.quit = Save & Quit" 存在（bundle.properties L124）。
- 方案定稿（文件所有权内）：
  1. 新建 game/sector-save.ts：Saves.java sector 部分（getSectorFile L249-251 / saveSector autosave / update L217-231）+ Control.playSector L437-440/L452-458 决策；监听懒注册（仿 research.ts L1249）；PlayEvent=launch 存（Control L584，microtask 等 loadout）、SectorCaptureEvent=capture 存（Logic L416-418）、ResetEvent=switch 存/gameOver 删、beforeGameUpdate=60s autosave+resume 回填、pagehide=Control.dispose L596-606 best-effort。
  2. io/mapio.ts loadMap 顶部拦截：campaign preset 再入且 sector msav 存在 → SaveIO.load(sectorFi) 替代 fresh map（Control.playSector L452-458 1:1，判定点下移到 map 加载步，注释说明）。损坏/无 core → 删存档回退 fresh（L553-559 SaveException 路径）。
  3. dialogs.ts：quit 钩子（runExitSave L196-210：campaign&&!gameOver 先 saveCurrentSector 再 logic.reset）+ quit 标签 campaign 显示 @save.quit（L112）+ listSaves 过滤 sector 存档（isHidden 1:1）。
  4. 移交 A7：numbered sector resume（launchSector numbered 分支加 3 行：sectorSaveExists→loadSave(getSectorSaveFile)）+ generateWorldImpl 未绑定的既有 bug。
- 下一步：写代码。

## Round 3 — 代码落地完成
- 新建 `src/game/mindustry/game/sector-save.ts`（349 行）：getSectorSaveFile（Saves.java L249-251）/sectorSaveExists/deleteSectorSave（SaveSlot.delete L487-500）/saveCurrentSector（SaveSlot.save L330-341 + SaveIO.save backup 轮转 + saveSectorAtCapture 元数据同步=writeMeta L113-118）/tryResumeSectorSave（Control.playSector L452-558：preset 路径匹配+损坏删档回退+无 core 删档回退+pendingResume stash）/resumeSectorIntoWorld（numbered 移交 API，动态 import game.ts loadSave 防环）/ensureListeners 懒注册（research.ts L1249 模式）：PlayEvent=launch 存（queueMicrotask 等 loadout，Control L583-584）、SectorCaptureEvent=capture 存（Logic L416-418）、ResetEvent=switch 存/gameOver 删/清 pendingResume、Trigger.beforeGameUpdate=applyPendingResume 回填 rules/wave/wavetime/tick/stats + 60s autosave（Saves.update L217-231，saveinterval 默认 60s=SettingsMenuDialog L374，Time.delta ticks，clamp 600）、pagehide=Control.dispose L596-606 best-effort。
- `io/mapio.ts`：loadMap L372-384 顶部 tryResumeSectorSave 拦截（import L59-61，无环：sector-save 不 import mapio）。
- `ui/dialogs.ts`：quit 钩子 L2798-2809（campaign&&!gameOver → await saveCurrentSector('quit') 在 logic.reset 前，PausedDialog.runExitSave L196-210 1:1）；quit 标签 L2705-2716（campaign 显示 bundle save.quit="Save & Quit"，Java L112 update 语义）；listSaves L2209-2214 过滤 sector 存档（SaveSlot.isHidden L381-383 + LoadDialog.java L100）。
- lint：3 文件 eslint 直接跑 EXIT 0 ✓；bun run lint 全绿 ✓。
- tsc：我的 3 文件 0 错误 ✓；全项目仅 world/blocks/payloads.ts 3 错（A6 并行工作中文件，与本任务无关，不碰）。
- 下一步：浏览器验证（抢锁）：GZ 建筑→Esc 退出→重进→恢复。
