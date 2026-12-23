# W27-A2R PROGRESS — 带电钻头消失修复（重派）

P0 · W27-A2R（W27-A2 重派）· 按W27-A1 F1/F2/F4/F5 方案执行 · 轮次预算 ≤80

## 心跳日志

- [T0] 开工。已读 W27-A1-FINAL.md 根因矩阵。F1/F2/F4/F5 待执行；F3 canary 跳过。
- [T1] 定位 buildblock.ts L202-211（工地 plan 失效分支，含 `this.tile.remove()` 移植偏差）。Java v160.8 ConstructBlock.java L240-246 确认：仅 `remove()`，从不动 tile。
- [T2] **F1 已实施**：buildblock.ts updateTile 删 `this.tile.remove()`（+Java 行号注释）；read() current==air 分支加读失败守卫（就地 `this.remove()`，对齐 Java L242-243 首帧行为）。
- [T3] **F2-a 诊断确认**：Java RegenProjectorBuild（RegenProjector.java L108-215）无 write/read 覆写 → 实体 chunk 只含 base 数据；JS 给 regen-projector 挂 MendProjectorBuild（read 多吃 8 字节 heat/phaseHeat，Java MendProjector.java L167-177）→ 流错位。全 114 图 census：origin/caldera-erekir/siege 3/3 复现 + canyon（匿名 Out of bounds，待查）。payload-router 的 write/read 已逐字节对照 PayloadRouter.java L201-218 = 1:1（Reads.b() 已是 signed，-1 哨兵正确）；W26-B 的 payload-router 报错判定为 regen 失配的下游级联/旧 b() 无符号时代产物。
- [T4] **F2-a 已实施**：defense.ts 新增 `RegenProjectorBuild extends MendProjectorBuild`（write/read 空覆写=base-only）；apply.ts 把 regen-projector 换挂 RegenProjectorBuild。
- [T5] **F4 证伪不实施**：实际读 /home/z/mindustry-ref/Mindustry-160.8/core/src/mindustry/entities/comp/BuildingComp.java L56 = `timeToSleep = 60f * 1`（60 tick=1 秒）。W27-A1 审计记错（"60f*60f—60秒"）；端口现值 `60*1` 本来就 1:1。保留原值+注释说明。唯一 Java 参考（ref 目录仅 160.8 一个）。
- [T6] **F5 已实施**：game.ts startGame 两处 MapIO.loadMap 失败 catch（主图+shuffle fallback）加 `world.clear()` 防 S2 半载残片；campaign 调用点 `.then(resolve, resolve)` 吞拒路径受此保护。
- [T7] 待办：tsc/lint 双查 → census 复跑（期望 origin/caldera-erekir/siege 转绿）→ canyon 匿名错调查 → W27-A1 harness 复跑（工地失效分支不再动 tile）→ 主控验收步骤 → FINAL。

