# W20R-R5 PROGRESS — 战役发射方块浏览器端到端验证

- ID: W20-R5
- 任务: LaunchPad/LandingPad/Accelerator/@stats 浏览器 e2e 验证 + 缺口修复
- 所有权: world/blocks/launch.ts, content/blocks.ts(launch 段), world/blocks/storage.ts, ui/dialogs-campaign.ts, game/research.ts
- 开始时间: (见下)
- 日志:

- 开始时间: 2026-12-11 15:08 UTC
## Round 1 — 静态复核 + 准备（2026-12-11 15:09-15:25 UTC）
- 读 W20R-SHARED-BRIEF / W20-A7-PROGRESS / W20-A7.md / tmp-w20a7-nav.sh。
- launch.ts 1667L 全读：LaunchPadBuild（launchCounter/acceptItem/灯光/发射/payload120tick）、LaunchPayload（remove→handleItemExport+LaunchItemEvent）、LandingPadBuild（updateTimers→importCooldownTimers/waiting/handleLanding/150tick 落地 items.set(cap)+handleItemImport）、AcceleratorBuild（canLaunch 电池>=1e6/coreProgress/configTapped→showPlanetLaunchDialog→consume+useBatteries+updateLaunchResources+updateLoadout+playSectorFromAccelerator/Time.run(launchDuration-6)）、AcceleratorLaunchAnimator、ConsumeLiquidPad。
- research.ts SectorInfo 层全读：destination/export/import 设置键、WindowedMean(60)/refreshPeriod 60、handleItemExport/Import L1046/L1054、updateStats、updateSectorInfo（import≤rate 封顶）、eachImportSource、refreshImportRates/getImportRates（cache）、persistSectorStats（pads>0&&activePads>0 门）、launch-resources-seq/updateLoadout/clearLoadoutInfo、PlayEvent→markSectorBase+loadSectorInfoRuntime、afterGameUpdate→updateSectorInfo、ResetEvent→bankOnRunEnd。
- blocks.ts launch 段 L5175-5233 核对：launch-pad size3/cap100/launchTime=60*20=1200tick/power4/acceptMultipleItems ✓；accelerator powerBufferRequirement=1e6/size7/power10 ✓；landing-pad liquidCap3000/consumeLiquidAmount1500/water ✓。
- dialogs-campaign.ts 关键段核对：@stats 按钮 L1572-1576 → showStats L1637 → displayItems L1608（trunc(mean*60)、total<=1 skip、3/行）✓；canSelect L1429-1479 ✓；showSelectMode/showPlanetLaunchMode/playFromAccelerator/applyAcceleratorLoadout L1928/L1952/L1974/L1996 ✓；三导出 L2472/L2489/L2507 ✓。
- 跨 sector 数据流确认：launchSector→startGame→state.reset()→ResetEvent→bankOnRunEnd→persistSectorStats（game.ts L239/391 + research.ts L1755）→ export means 落 settings bank → 目标区 getImportRates 读 bank ✓。
- Java 对照补充核对：Accelerator.java L275-285（launching=false/ unlockedOnLand/clearLoadoutInfo→updateLaunchResources→updateLoadout 顺序）、L289 Events.fire(Trigger.acceleratorUse)、L50-52（launchDuration=120/chargeDuration=220/buildDuration=120 默认 = port fallback ✓）。
- **发现缺口 G1**：launch.ts configTapped 缺 Java L289 `Events.fire(Trigger.acceleratorUse)`（port events.ts L470 已有该 Trigger 定义但无 fire 点）。待浏览器验证后一并修复。
- **发现注释误差 N1**：launch.ts L1114 注释称 clearLoadoutInfo "is NOT called here"，实际 Java L280 在 update 之前调用（clear→update 链，行为无差异，注释更正）。
- 探针面确认：__game.research（researchApi 全量）、__game.world/content/state/scene/Core.settings（appSettings()=Core.settings，L238-240 vars.ts）。power autolink：tile.setBlock 不调 placed()（buildblock.ts constructFinish 才调）→ 探针放置后手动 build.placed() 触发 PowerNodeBuild autolink（powerblocks.ts L647）。battery-large cap 50000（×20=1e6）；power-source maxNodes=100/laserRange=6（blocks-def.ts L1975-1986）。
- 浏览器锁被 W20-R3 占用（15:09 起持锁），排队等待中；已建 tmp-w20r5-nav.sh（A7 nav 脚本改造版）。
## Round 2 — Java 深挖对照（等锁期间，15:30-15:45 UTC）
- LandingPad.java L296-345 vs port launch.ts L629-719 逐行核对：cooling chance/landEffect+shake/items.set/produced(=port unlockContent 替代,documented)/handleItemImport/dumpAccumulate/cooldown decay/efficiency(=liquidOk 同式)/!legacyLaunchPads(恒真)/Call.landingPadLanded → 全对齐 ✓
- LaunchPad.java L137-203 vs port L366-472：acceptItem/updateTile 发射链一致 ✓；buildConfiguration L191-202（upOpen→showSelect→listener 设 destination+refresh prev）port 等效（port 额外 refresh other——良性超集，Java other 靠 SectorInfo 反序列化重算 cache）✓
- **发现缺口 G2**：Java LaunchPad.buildConfiguration L201 尾部 `deselect()`——port LaunchPadBuild.configTapped 缺（AcceleratorBuild 有 L1078）。修：configTapped 开头加 this.deselect()。
- **发现缺口 G1**（Round 1 已记）：Java Accelerator L289 `Events.fire(Trigger.acceleratorUse)`——port configTapped 缺 fire 点（events.ts L470 已有 Trigger 定义）。修：canLaunch 检查后同步 fire。
- **发现注释误差 N1**：launch.ts L1114 注释称 clearLoadoutInfo "is NOT called here"，实际 Java L280 在 update 前调用（clear→update 链，净态一致）。修注释。
- **移交 M1**：Java LaunchPad.display L163-177（方块信息面板 "launch.destination" 行）——port 的 hover 信息面板是 hud.ts displayBuilding 硬编码分发，无 per-build display override 机制；hud.ts 非我文件 → 移交（附 Java 行号）。
- 良性偏差记录：port showSelect listener 同时 refreshImportRates(prev+other)（Java 仅 prev，other 靠重载重算）——更主动刷新，无行为差异。
- 浏览器锁：R3 于 15:36 续期（age 重置 49s），继续排队。

## Round 3 — R5c 静态修复 G1/G2/N1（接续，R5 死亡后）
- 接手：W20-R5c。三处修复全部落地 world/blocks/launch.ts（唯一改动文件）：
  - **G1 已修**：AcceleratorBuild.configTapped 在 `canLaunch()` 检查通过后加 `Events.fireTrigger(Trigger.acceleratorUse)`（Java Accelerator.java L289；Trigger 定义 events.ts L470；fireTrigger API events.ts L564；import 行 launch.ts L44 补 Trigger）。
  - **G2 已修**：LaunchPadBuild.configTapped 开头加 `this.deselect()`（Java LaunchPad.java buildConfiguration L201 按钮监听器内 deselect——port configTapped 即按钮 tap 等价点，开头位置同时覆盖 Java 非 campaign 早退分支的 deselect）。
  - **N1 已修**：launch.ts L1122-1125 注释更正为 clearLoadoutInfo 实际在 update 前调用（Java Accelerator.java L280 → Universe.java L99-127 clear→update 链；port updateLaunchResources/updateLoadout 为纯 setter 覆盖同键，净态等价）。
- 验证：`bun run lint` 全绿（无输出）。Universe.java setter 覆盖语义已二次确认（L113-116 putJson 直接覆盖、L124-127 put 直接覆盖）。
- 浏览器锁：W20-F2 持锁（epoch 1797005004），排队中；e2e 计划照 Round 1/2 记录执行。

## Round 4 — R5c 锁等待结果 + 移交（2026-12-11 UTC）
- 等锁 ~12 分钟（R5c 启动起）：W20-F2 持锁至 20 分钟上限（epoch 1797005004，age 1200s），到点后被 W20-R10c 于 1797006206 抢得（新锁 age≈0，最长再持 20 分钟）。R5c 排队时长已超 10 分钟阈值且优先级低于 R1c/R2c/R4c → 按指令放弃浏览器 e2e，交静态修复 + 移交。
- 验证收尾：`bun run lint` 全绿；`bunx tsc --noEmit -p tsconfig.check.json` exit 0（全绿）。
- **新发现 M2（移交）**：port `Building.deselect()`（world/building.ts L994-996）是无操作 stub（"UI wave"注释）——Java BuildingComp.deselect（BuildingComp.java L400-404）应为 `control.input.config.getSelected()==self → hideConfig()`。building.ts 不在 R5 所有权内；blockconfig.ts（R4 文件）L446-448/L479-481 已在两处用 `blockConfig.hideConfig()` 直调绕过。G2 的 call site 已按 Java 落位，deselect 全局接线归 M2。
- e2e 移交材料（已备好，可直接用）：
  - `agent-ctx/tmp-w20r5c-nav.sh`（probe/click/tap/shot，session W20-R5c）+ `agent-ctx/tmp-w20r5c-run.sh`（p0 boot / p1 进战役 / clickbtn / clickworld 校准点击骨架）。
  - 探针面要点：`__game.UI.campaign` = PlanetDialog 实例（`.planet/.selected/.mode/.playSelected()`）；`__game.research` = researchApi 全量（sectorDestination/setSectorDestination/getImportRates/setImportCooldownTimer/updateLoadout/getLaunchResources…）；`__game.Core.settings` 直接读写 settings 键；`__game.control` = inputhandler 单例（`mouseWorldAt(px,py)` 往返校准 worldToScreen）；`tile.setBlock(block, team, 0)` 后手动 `build.placed()` 触发 PowerNode autolink（power-source 产 1e6/60，20×battery-large=1e6 容量，~60tick 充满）。
  - 关键 settings 键：`sector-destination-<p>-<id>` / `sector-export-<p>-<id>` / `sector-import-<p>-<id>` / `launch-resources-seq` / `launch-loadout-core`。
  - e2e 流程（详单见 W20R-R5.md §浏览器移交）：A) erekir-0 放 pad+power-source→灌100铜→tap pad（clickworld 校准）→select 对话框→probe 设 selected+playSelected 设 destination→等 1200tick 发射→payload 120tick→handleItemExport→`state.reset()` bank→查 settings；B) 进目标区放 landing-pad+水3000+configItem=copper+`setImportCooldownTimer(copper,1)`（探针加速，跳过 ~60s 到达节奏）→落地 items.set(100)+handleItemImport；C) 加速器 7×7+ps+20电池→canLaunch→tap→planetLaunch 对话框→playSelected→Time.run(114)→applyAcceleratorLoadout（core-nucleus+资源+destination 回指 origin）；D) 星球面板选有基地 sector→Stats 按钮→displayItems（trunc(mean*60)，>1 才显示）。
