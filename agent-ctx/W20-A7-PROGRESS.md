# W20-A7 PROGRESS — 战役发射方块（LaunchPad/LandingPad/Accelerator）

- ID: W20-A7
- 任务: P1#3 战役星际物流——launch-pad/advanced-launch-pad/landing-pad/interplanetary-accelerator 行为移植（W19-C2 §1 campaign 包 0% 行为）
- 所有权: content/blocks.ts（仅 launch 段）、world/blocks/storage.ts、可新建 world/blocks/launch.ts、ui/dialogs-campaign.ts、game/research.ts
- 开始时间: 2026-12-10 15:29 UTC
- 日志:

## Round 1 — Java 查证
- 类位置确认（v159.7 /home/z/mindustry-ref/mindustry/core/src）：
  - `world/blocks/campaign/LaunchPad.java`（313 行）：launchTime/launchSoundPitchRand/lightRegion/podRegion/lightColor/acceptMultipleItems/lightStep/lightSteps/liquidPad/drawLiquid/bottomColor；Build: launchCounter 累加（updateTile L143-161）、acceptItem L138-140、draw L104-135（灯光步进）、配置选 destination L185-203、LaunchPayloadComp（L227-312：draw/update/remove——remove 时 handleItemExport + legacyLaunchPads 时 destsec.addItems）
  - `world/blocks/campaign/LandingPad.java`（483 行）：静态 waiting 表 + updateTimers（importRates 驱动落地排队 L165-202）、handleLanding L146-158、updateTile L273-345（arrivingTimer/液体消耗/items.set(itemCapacity)/handleItemImport/dumpAccumulate/冷却）、draw L204-265、配置选 item + 重定向 exports L378-405
  - `world/blocks/campaign/Accelerator.java`（645 行）：AcceleratorBuild updateTile L129-146（heat/statusLerp/time/progress=buildDuration 充能）、canLaunch L239-241（电池存量 ≥ powerBufferRequirement + progress≥1 + !launching）、buildConfiguration L258-290（showPlanetLaunch → consume/useBatteries/unlockOnLand/universe.updateLaunchResources/control.playSector）、getMaximumAccepted L293-295、beginLaunch/updateLaunch/drawLaunch 特效链
  - `game/SectorInfo.java`：production/rawProduction/export/imports/items/destination/importCooldownTimers/importRateCache；handleItemExport L118-125、handleItemImport L128-130、refreshImportRates L141-150、getImportRates L152-157、eachImport L345-352、update() 均值窗口 L260-295、prepare L199-256（pads 为 0 或效率 0 → export.clear）
  - `content/Blocks.java` L6791-6851：launch-pad(size3,cap100,launchTime 20min,power4,acceptMultipleItems)、advanced-launch-pad(size4,cap100,30min,oil 9/60,power8,liquidCap40)、landing-pad(size4,cap100,liquidCap3000,consumeLiquidAmount1500,arrival150,cooldown150)、interplanetary-accelerator(size7,powerBufferRequirement 1e6,power10,launchBlock=core-nucleus,buildCostMultiplier .5,scaledHealth80)
## Round 2 — JS 侧现状 + 关键 Java 语义定案
- blocks.ts L5164-5209 campaign 段：4 方块数据齐全（缺 buildType 行为 = W19-C2 审计的 0%）；blocks-def.ts L3192-3254 三数据类在（A4 文件，只读）。
- 行为接线模式确认：blocks.ts 段内 `b.buildType = () => new XxxBuild()`（W10 模式，防御/热/载荷同款）；apply.ts L818-821 的 4 条 gap() 行属 B1（gap 注册表清理）——落地后过期，报告移交，不碰 apply.ts。
- 配置 UI：`Building.buildConfiguration` 派发在 ui/blockconfig.ts（无人认领、非我文件）→ 改用 `configTapped()` 返回 false + 自建 UI（SwitchBuild 同款先例）。
- **legacyLaunchPads 关键查证（v159.7 全源 grep）**：`campaignRules.legacyLaunchPads` 无任何写入点（Planets.java 只设 planet.allowLegacyLaunchPads；CampaignRulesDialog v159.7 无该开关；campaignRuleDefaults 不含它）→ **新装 v159.7 两星球均 legacyLaunchPads=false**：发射资源只写 export 统计，物资落地靠目标 sector 的 LandingPad 按 import rate 实体化；Universe.runTurn 的 legacy 转运 pass 不跑。port 照此实现（非 legacy 路径）。
- Accelerator planetLaunch：vanilla launchCandidates 恒空 → showPlanetLaunch 的可选星球 = `planet == launchSector.planet && allowSelfSectorLaunch`（仅 serpulo）；canSelect(planetLaunch) = 无基地且非 addStartingItems 预设 && allowAcceleratorLanding(=allowLaunchToNumbered)。
- 播放链：Acceleration L275-285 → unlockOnLand + universe.updateLaunchResources(设置键 "launch-resources-seq" 精确名) + updateLoadout(core-nucleus) + control.playSector → playNewSector L566-584（destination=origin、placeLaunchLoadout=core-nucleus+资源进核心）。port 的落点核心硬编码 coreShard（gen/generators.ts L1264，非我文件）→ 用"落地后变换"方案：dialogs-campaign launchSector 落地回调中按 loadout 覆盖换核心+注入资源（全程在我的文件内）。
- port 已有资产确认：atlas（launch-pad(-light)/launchpod/advanced-launch-pad(-pod/-light/-preview)/landing-pad/interplanetary-accelerator/launch-arrow 全在）、音效（padLaunch/padLand/accelerator* 5 个全在 manifest）、Fx（launchPod/rocketSmoke/podLandShockwave/podLandDust/coreLaunchConstruct/launchAccelerator/coreLandDust/steamCoolSmoke 全在）、events.ts 已有 LaunchItemEvent 类。
- 下一步：research.ts 加 SectorInfo 持久层（destination/export/import/importCooldownTimers + WindowedMean + launch-resources）→ 新建 world/blocks/launch.ts → blocks.ts 接线 → dialogs-campaign.ts 的 showSelect/showPlanetLaunch/@stats。


## Round 2b — 设计定稿（文件内职责）
- research.ts：`sector-destination-<p>-<id>` / `sector-export-<p>-<id>` / `sector-import-<p>-<id>` 设置键；运行时 export/import 统计（当前 sector，WindowedMean(60)，60 tick 刷新 = Java SectorInfo.update L260-295）；handleItemExport/Import；getImportRates+缓存；eachImport；anyExports/hasExport；Universe launch-resources（"launch-resources-seq"）+ clearLoadoutInfo；bank 时持久化 + prepare L244-249 的"无有效 pad → export.clear"。
- launch.ts：LaunchPadBuild / LandingPadBuild / AcceleratorBuild / LaunchPayload 视觉 / AcceleratorLaunchAnimator（LaunchAnimator 实现，Accelerator.java L322-643 特效链）/ 模块级 waiting 队列（ResetEvent 清）。
- blocks.ts launch 段：buildType 4 连 + landing-pad 的 ConsumeLiquidPad（update=false+二值 efficiency，Java LandingPad.init L88-104）+ interplanetary-accelerator 的 init（itemCapacity=Σnucleus 需求 + consumeItems，Java Accelerator.init L84-93）。
- dialogs-campaign.ts：showSelect/showPlanetLaunch（Java L334-403）+ canSelect select/planetLaunch 分支（L416/L420/L434）+ @stats 按钮（L1325 → showStats：export/import/stored 行）+ playSectorFromAccelerator（loadout 覆盖落地变换）。

## Round 3 — 续作（W20-A7 second session）Step 0 类型清零
- 前人 launch.ts 初稿 25 个真实错误已修复（launch.ts，逐条）：
  - `tilesize` 不从 core/vars 导出 → `const tilesize = Vars.tilesize`（payloads.ts 同款）
  - `Drawf.tri` 不存在 → 本地 `drawfTri`（Java Drawf.java L543-554，Fill.tri + trnsx/trnsy）
  - `items.total()` → `items.total`（ItemModule.total 是字段）；`first()` 保持方法
  - LandingPadBuild 字段 `config` 与基类 `config()` 方法冲突 → 改名 `configItem`（`config()` override 返回它）
  - AcceleratorBuild 字段 `progress` 冲突 → `coreProgress` + `progress()` override（Java Accelerator L149-151）
  - `Lines.square(x,y,r,rot)` → `Lines.squareRot`；`Lines.endLine(false)` → `endLineWrap(false)`
  - `Scl.scl(x)`（函数）→ `x * Scl.scl`（字段，arc Scl.scl(amount)=amount*scl）
  - `launchBlock` getter private → public（animator 跨类访问）
  - `content.byType(...) as X[]` → `as unknown as X[]`
  - 由此 blocks.ts L5216/L5232 buildType 签名错、launch.ts `this === other` no-overlap 均为级联，已消失
- 剩余 3 错 = dialogs-campaign 缺 `showPlanetSectorSelect` / `showPlanetLaunchDialog` / `playSectorFromAccelerator` 三个导出（Round 3b 实现）。
- 查证补充：Java PlanetDialog showSelect L375-391 / showPlanetLaunch L334-372 / canSelect L414-435（select 分支 L416、planetLaunch 分支 L420-421 + L434 allowAcceleratorLanding=allowLaunchToNumbered）/ playSelected L1422-1423（select|planetLaunch → listener.get(sector)）/ @stats 按钮 L1325 / showStats L1055-1147（displayItems L1030-1053：mean×60/min，>1 才显示）/ Planets.java L155 serpulo allowSelfSectorLaunch=true（launchCandidates 从未赋值 → 恒空）/ Control.playNewSector L571-589（destination=origin）/ Schematics.placeLaunchLoadout（core 布置 + items.add(launchResources)）。

## Round 3b — 第三次续作（收尾确认会话）
- 接手状态：Round 3 尾声（16:14 记录后）前一会话已把"剩余 3 个导出"全部落地（文件 mtime 16:20-16:21 > PROGRESS 16:14，tsc 全绿即其成果），但未及记录/报告即中断。本会话逐项复核：
- 逐项 grep + Java 对照确认（全部在位，无需补码）：
  1. `playSectorFromAccelerator`（dialogs-campaign.ts L2507 → `playFromAccelerator` L1974 → `launchSector` → `applyAcceleratorLoadout` L1996）：destination=origin（Control.playNewSector L571-589 实测 Java L575-576：info.origin 与 info.destination 均=origin，info.origin 全库无消费者→可不移植）；核心替换+items.add= Schematics.placeLaunchLoadout（game/Schematics.java L465-469：placeLoadout(LastLoadout)+items.add(getLaunchResources)）；资源来自 settings "launch-resources-seq"（Universe.java L108-116 逐行核对）✓
  2. `@stats` 按钮（L1572-1576 → showStats L1637；displayItems L1608：`total=trunc(mean*60)`，`total<=1` 跳过 = Java displayItems L1030-1053 `(int)(stat.mean*60)`、`total>1` ✓；3/行、extras builder 于外层表 ✓）
  3. canSelect（L1429-1479）：select L416 分支 ✓；planetLaunch L420-421（hasBase/`groundZero` addStartingItems 站位，注释声明）✓；L434 planetLaunch→allowAcceleratorLanding —— Java PlanetGenerator.java L98-100 原文 `return sector.planet.allowLaunchToNumbered`，port L1463 同式 ✓；serpulo allowLanding 覆写（SerpuloPlanetGenerator L96-98 邻接项）单独分支 L1472 ✓
  4. 三导出：showPlanetSectorSelect L2472 / showPlanetLaunchDialog L2489 / playSectorFromAccelerator L2507（launch.ts L461/L1085/L1121 三个消费点逐一对上）✓
- 附带复核：research.ts SectorInfo 层全链（destination L977 / handleItemExport L1046=Java L118-125 / updateStats L1059=Java L297-309 含 loaded 填充 / updateSectorInfo L1077=Java L260-295 含 import≤rate 封顶 L1092 / eachImportSource L1151=Java L345-352 / persistSectorStats 的 pads>0&&activePads>0 门=Java prepare L244-249）；调用点：PlayEvent→loadSectorInfoRuntime+markSectorBase（L1695-1715）、afterGameUpdate→updateSectorInfo（L1733）、ResetEvent→persistSectorStats（L823/L887）✓；universe 层 updateLoadout 键 `launch-loadout-core`（Java `lastloadout-<name>`，documented deviation）✓
- 工具验证：`bun run lint` 0 输出；`bunx tsc --noEmit -p tsconfig.check.json` EXIT=0；dev :3000 HTTP 200 ✓
- 浏览器：锁被 W20-A1 占 984-1191s（<1200 不可夺），刚过期即被 W20-A3 抢占（1796920809）→ 排队中；静态链路已全部证实，Live 验证视锁窗口执行（见下）

## Round 3b — 结论（会话终）
- 浏览器锁：总计等待 ~30 分钟（W20-A1 984-1191s 不足期 → 过期即被 W20-A3 抢占并于 16:52 续期，两轮 bounded 重试均未获窗口）→ Live 验证按"可选"降级，静态全链路核验替代 + 预案（tmp-w20a7-nav.sh + 期望路径）移交 W20-A9。
- 更正一条前人转录误差：launch-pad launchTime = 60f*20 = **1200 tick = 20 秒**（Blocks.java L6794 原文），Round 1 备忘"launchTime 20min"系误读，报告已更正。
- 最终状态：src/ 树零改动（收尾 4 项全部在前人 WIP 已完成）；lint 0 输出；tsc EXIT=0；dev :3000 200。
- 产出：agent-ctx/W20-A7.md（最终报告）+ tmp-w20a7-nav.sh（Live 预案脚本）。**任务完结**
