# W27-A1 PROGRESS — 带电钻头 15 秒静默消失 根因审计 (P0)

任务：纯代码审计 + Java v160.8 对照，定位带电钻头（laser/blast/impact/eruption-drill）静默消失根因。
铁律遵守：未修改 src/ 任何文件（只读审计）；未启动浏览器/Xvfb；临时文件只写 agent-ctx/ 与 /tmp/；未 commit/push。

## 心跳（轮次日志）

- R1-R4：目录侦察。Java 参考树 `/home/z/mindustry-ref/Mindustry-160.8/`；JS 工作区 `src/game/mindustry/world/blocks/production.ts`(2397 行) 等。列 Java production 目录（Drill/BurstDrill/BeamDrill 等 15 文件）。
- R5-R6：**Java Drill.java 全文精读**（L287-325 updateTile；L237-399 DrillBuild）。结论：Java updateTile 无任何 kill/remove/setBlock(air) 路径。
- R7：**Java BurstDrill.java 全文精读**（L76-120 updateTile）。同样无自删路径。
- R8：Java Blocks.java 确认块类型：laserDrill(L2905)=Drill size3、blastDrill(L2918)=Drill size4、impactDrill(L3089)=BurstDrill size4、eruptionDrill(L3112)=BurstDrill size5；mechanical/pneumatic=Drill size2；plasmaBore(L3057)=BeamDrill size2 且 **consumePower(0.15)（带电！）但不受影响** → 判别式倾向 size≥3 而非"带电"。
- R9-R14：JS 端全局搜索 tile→air / removeBlock / kill 调用点（powerblocks.ts 1441/1633 为 ConsumeGenerator explodeOnFull 与 NuclearReactor 过热，均与钻头无关）。读 building.ts kill/killed/damageOne/sleep/remove、tile.ts setBlock/setAir/remove/preChanged/changeBuild/changed。
- R15-R17：读 JS power.ts（PowerModule+PowerGraph 全文）——无任何移除建筑的逻辑，1:1 Java。读 building.ts placed()/getNodeLinks/configureAny/configured/configTagOf 链。读 apply.ts powerNodeLinkConfig(L916-945)/powerNodeLinksConfig。
- R18：读 logic.ts 主循环 updateEntities（L183-231）+ guarded()（L68-77，try-catch 但 **console.error 打印且按 id 去重**——首次异常必打印，与"无 console 错误"矛盾 → 异常路径降权）。
- R19-R21：读 building.ts updateConsumption（L1761-1822，1:1 Java）、Building.update、world.builds()/removeBuild、updateProximity/powerGraphRemoved/changeTeam。全部无移除路径。
- R22-R24：15 秒定时器搜索：无 15s 周期（pathfinder PositionTarget refreshRate=900 ticks 不相关；attack-indicators duration=15*60 不相关）。**发现真偏差：building.ts L229 `timeToSleep = 60 * 1`（1 秒）vs Java BuildingComp `60f*60f`（60 秒）——60× 提前休眠**（影响 conveyor/conduit 更新，非本 bug，但为真实移植偏差）。
- R25-R33：**headless 复现（bun，无浏览器）**。搭 harness1（真实模块 + 空白 48×48 世界 + 真实施放 constructFinish → placed() → autolink → 电力 → 运转 1800 tick）：**钻头不消失**（status=1.00, eff=1.00, progress 正常）。排查中确认 harness 需 applyBlockBehaviors()（行为类挂接）否则 PowerNodeBuild 缺失。
- R34-R38：**真实地图加载 harness2**（MapIO.loadMap + fetch shim 从 public/assets 读 .msav）。groundZero(256×256, 61 建筑)：钻头带电运转 1200 tick 不消失。onset(512×512, 743 建筑)：同样不消失。发现 groundZero rules.limitMapArea(90,20,70,60)——allowUpdate 禁用区外建筑（enabled=false，静默但非移除）。
- R39-R42：**地图扫描**：找出 W26-B readRegion 报错的地图 = **maps/erekir/origin.msav**（Erekir 战役首关）：`Error reading region "map": Failed to read tile entity of block: regen-projector: Out of bounds access`，**3 次加载 3 次同样抛出（确定性失败）**——origin.msav 在本移植上根本无法干净加载，载入在 regen-projector 处中止（readChunkReads 抛出，非跳过→**不会把垃圾值泄给后续建筑**，世界半载）。
- R43-R50：**完整施工链 harness3**（placeAt → BuildPlan → placeBlockSite → build3 ConstructBuild 工地 → 假 builder 单位驱动 → constructFinish → autolink）：工地 t=92 完工变 laser-drill，带电运转 2400 tick（40 秒）**不消失**。同时复现主控"laser-drill 计划卡住"= 核心无资源（hasAll false → plan.stuck，Java 同语义，非 bug）。power-source 无需求所以秒建成（与主控现象一致）。
- R51-R54：核查 Java ConstructBlock.updateTile（L240-246）与 PowerNodeBuild.placed（L395-410）原文，比对 JS buildblock.ts L202-211：**JS 在 plan==null 时多了 `this.tile.remove()`（tile→air），Java 仅 `remove()`（仅移出实体组）——移植偏差**（JS 是唯一"完全静默"tile→air 路径之一）。
- R55-R58：Java PowerNodeBuild.placed 早期返回（links>0）在 JS 有一致移植 ✓。确认 origin 加载失败发生在 SaveVersion.readMap 的 regen-projector readChunkReads（saveio.ts L783-790 throw → readRegion L238-248 再 throw → load 中止）。
- R59-R62：写 PROGRESS + FINAL 交付物。诚实结论：headless 5 个 harness（空世界/真实地图/完整施工链各 1200-2400 tick）均未复现消失；根因以矩阵+分级置信度交付，附给 W27-A2 的"活体捕捉 canary"方案。

## 复现尝试汇总

| Harness | 路径 | 时长 | 结果 |
|---|---|---|---|
| W27-A1-harness.ts | 空世界 + constructFinish + 供电力 | 1800 tick | 不消失（带电运转） |
| W27-A1-harness2.ts @ groundZero | 真实地图 + constructFinish | 1200 tick | 不消失 |
| W27-A1-harness2.ts @ onset | 真实 Erekir 地图 | 1200 tick | 不消失 |
| W27-A1-harness3.ts @ groundZero | **完整 placeAt→工地→builder→完工** | 2400 tick | 不消失（t=92 完工） |
| W27-A1-mapscan.ts @ origin | 地图加载 | — | **确定性抛出 regen-projector 读失败**（W26-B 同款报错） |

未复现差异因子（浏览器层）：渲染器帧循环、HUD/UI、真实玩家单位、敌波、origin 断载后的战役重试/sector-save 恢复流。
