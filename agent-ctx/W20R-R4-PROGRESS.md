# W20R-R4 PROGRESS — Erekir 载荷经济端到端验证 + 缺口补齐

- ID: W20R-R4 | 任务: Erekir 载荷经济端到端浏览器验证（装配器/Constructor/PayloadLoader/PayloadUnloader/UnitCargoLoader/卸货点）+ 三孤儿接线复查 + 缺口补齐
- 所有权: world/blocks/payloads.ts、world/blocks/units.ts、ai/index.ts、ai/types/assembler-ai.ts、ai/types/prebuild-ai.ts、entities/bullets-extra.ts、ui/blockconfig.ts
- 开始时间: 启动即记
- 前任: W20-A6（静态验证完结，Live 验证两轮锁争夺失败 → 本任务接手浏览器收尾）

## 步骤日志

- [t0] 读 W20R-SHARED-BRIEF.md + W20-A6-PROGRESS.md ✓；开始读源码
- [t1] 静态复查（对照 A6 报告）：
  - units.ts（2051 行）：UnitAssemblerBuild L932-1507 / UnitAssemblerModuleBuild L1568-1666 / UnitTransportSourceBuild（UnitCargoLoader）L1685-1818 / UnitCargoUnloadPointBuild L1828-1895 / applyPayloadEconomy L1956-2036 + Events.on(WorldLoadBeginEvent) L2046 ✓
  - payloads.ts（2877 行）：BlockProducerBuild L2307 / ConstructorBuild L2456 / PayloadLoaderBuild L2542 / PayloadUnloaderBuild L2774 / PayloadDeconstructorBuild L1851 / PayloadBlockBuild 基类 L912（moveIn/moveOut/acceptPayload）✓
  - unitRequirements 装配器分支 payloads.ts L337-357（UnitType.java L1368-1387 PayloadStack 展开）✓；research.ts unitPlanRequirements L386-439 三分支一致（L410-436 装配器分支语义相同：block→requirements×amount、unit→totalRequirements×amount）✓
  - blockconfig.ts：ConstructorBuild 分发 L374-387（Constructor.java L67-69）+ UnitCargoUnloadPointBuild L388-392（L82-84 item grid）✓
  - ai/index.ts：'assembly-drone'→AssemblerAI L91、manifold→CargoAI L87、PrebuildAI re-export L258 ✓；assembler-ai.ts inPosition/inMovement ✓
  - **bullets-extra.ts 仍是孤儿**（全库 grep 无 import；A6 报告 t8 结论一致——真实接线需 content/blocks.ts 数据 + turrets.ts bulletFromAmmoData 分支，均非 R4 所有权 → 移交，报告附 patch 建议）
  - 接线顺序验证：applyBlockBehaviors() 在 boot contentcreate 阶段（launcher.ts L310）跑；applyPayloadEconomy 挂 WorldLoadBeginEvent（world.ts L368 beginMapLoad 必触发）→ buildType 覆盖后生效 ✓；gap() 仅记录无行为影响（apply.ts L253-257）✓
  - 放置门：unitAssemblerCanPlaceOn（production.ts L894 = Java UnitAssembler.java L101-107）、moduleCanPlaceOn（L943 = UnitAssemblerModule.java L49-51）、cargoLoaderCanPlaceOn（L959 = Units.canCreate）由 apply.ts L775-800 挂接 ✓
  - 内容对照：tank-assembler plans（stell×4+tungsten-wall-large×10 / locus×6+carbide-wall-large×20）、areaSize=13、consumePower(2.5)+consumeLiquid(cyanogen 9/60) 与 Java Blocks.java L6522-6539 一致 ✓；basic-assembler-module consumePower(3.5) size=5 ✓；unit-cargo-loader 8/60 power + nitrogen 10/60 ✓
- [t2] 深度静态审查（等浏览器锁期间）：
  - draw 依赖全检：canonical Drawf.construct 8 参 overload（drawf.ts L533）/constructXY L567/buildBeam L418/selected L377（**tile 坐标语义**）；legacy effects Drawf.shadow(x,y,rad,alpha)（payloads.ts L2382 用的是 legacy ✓ 不崩）；Lines.dashLine/poly/lineAngleCenter、Draw.mixcol、Fill.square、Color.setc/lerp/aof 全存在 ✓；Fx.spawn/shootPayloadDriver/payloadDeposit/unitAssemble/unitDespawn 全注册（effects.ts L1400/1598/1677/1683/3526）✓；playSound 无名安全 ✓；UnitType.buildBeamOffset ✓；state.rules.unitBuildSpeed/unitCost（state.ts L1175/L1179）✓；Tile.relativeToFloat（tile.ts L781）✓；UnitCreateEvent(unit, spawner, spawnerUnit) ✓
  - **发现缺口 #1（已修）**：units.ts L1070/L1639 Drawf.selected 传世界坐标，但端口 canonical selected 是 tile 坐标形式（drawf.ts L377-387 `x*tilesize`；Java Drawf.java L330-336 Building unwrap → tile.x/tile.y）。全库其他 6 个调用点（inputhandler/production/defense）均传 tileX/tileY。→ 改为 mod.tileX/tileY + link.tileX/tileY，附 Java 行号注释
  - techtree.ts：tank-assembler→vanquish→conquer、ship/mech-assembler、basic-assembler-module（L1440-1479）、unit-cargo-loader→unload-point（L1064）、payload-loader→unloader（L1104）、constructor→small-deconstructor→deconstructor（L1113-1121）链路齐全 ✓

## R4c 续作（2026-12-11 16:11-16:36，接续断点）

- [t3] 继承现场取证：前任浏览器会话产物在 tmp-w20r4/（lib.sh/s1.sh/s1b.sh/s2.sh + u1-u11.json + rig.json）。时间线还原：15:33-15:34 Custom Game→Onset→Sandbox 导航成功（W20R-R4-03-onset-sandbox-selected.png 真实截图）+ rig 放置成功（rig.json {CX:262,CY:250,asm:1,...}）；15:35-15:37 连续 7 张截图全部为同一 md5 的 1280x720 纯白帧 = watchdog 杀 chrome 后 about:blank（非渲染崩溃）；15:38 b1-assembler-only.png（297KB 真实帧）证明重进后游戏渲染正常 → 前任死于浏览器会话丢失而非代码缺陷。
- [t4] 等锁 19 分钟（16:12-16:31）：F2(>1200s 持有) → R10c → R2c(持有中)。按协议 >12 分钟降级静态收尾。未做任何 git 写操作、未碰 dev server。
- [t5] 静态补强（等锁期间，全部有 Java 行号对照）：
  - **探针字段名全量核对**（防 live 白跑）：progressv/warmupv/wasOccupied/droneProgress/currentTier/modules（units.ts L945-961）、recipev/readyness/buildProgress/unitv（L1694-1732）、stale/item（L1836-1840）、sourceItem/sourceLiquid（distribution.ts L3639/3728）、configBlock（payloads.ts L1713）全部存在且与 s1/s2 探针一致 ✓；ContentType 编号 item=0/block=1/liquid=4/unit=6/team=15 ✓
  - **rig 几何验证**（关键）：tank-assembler **size=5**（content/blocks.ts L4908）+ areaSize=13 → moduleFits 数学复算（Java UnitAssembler.java L338-351）：module 在 (CX+18,CY) rot2 时 dst=|8*(CX+18)-24-8*(CX+9)|=48=tilesize*areaSize/2-tilesize/2 ✓ 方向 west=rot2 ✓ → 前任 S1 rig 几何正确（我一度误设 size=13，查 blocks.ts 后纠正）
  - **发现前任 S2 rig 两处邻接缺陷**（3x3 块 front=中心+2：deconstructor 源在 DX-4 → front DX-2 是空档，载荷会 dump 到地上；L 链 src LX-8/cnv LX-4 → 两个空档 LX-6/LX-2）→ s3.sh 已修正为 DX-3 / LX-6+LX-3
  - **程序化放置供能缺口（非游戏 bug）**：tile.setBlock → changeBuild 只调 init/updateProximity，**不调 placed()**（world/tile.ts L905-927）→ PowerNodeBuild 自动连链（powerblocks.ts L628-638 placed→getPotentialLinks→configureAny）不触发，power.status 恒 0。玩家路径走 placed() 所以游戏本体无此问题；探针必须在放置后手动调 ps.placed()。已写入 s3.sh（3 处）
  - C6 门探针修正：modNoFit 原 (A.x+18,A.y+3) 仍是合法 fit（moduleFits 的 dy 只进 max）→ 改为距离反例 (A.x+20,A.y) rot2（dst=8≠48 → false）
- [t6] 产出 s3.sh（tmp-w20r4/，360 行）：nav→S1→S2 合并、stguard 每步状态守卫（state!=PLAY 即 ABORT 标记）、trimmed sleeps（B3 12s/B4 18s/B7 18s/C5 30s）、resume 模式复用 rig 锚点、修正版几何+placed()。下波代理持锁后 `bash tmp-w20r4/s3.sh` 一条命令即可全链路验证。
- [t7] lint：eslint src/game/mindustry/world/blocks/units.ts 通过（R4 仅该文件有改动，Drawf.selected 修复已在树上）；tsc 未重跑（本会话无 src 改动，基线 0 错误）。
- [t8] 最终报告：agent-ctx/W20R-R4.md（含链路矩阵、移交、live 验证执行手册）。
