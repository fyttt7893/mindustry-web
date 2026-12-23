# W19-C2 PROGRESS — 只读移植覆盖率审计（问题 #28）

- ID: W19-C2 | 任务: #28 质量检查+覆盖率检查（只读，绝不改代码文件）
- 所有权: 只读审计；仅写本文件 + agent-ctx/W19-C2.md
- Java 参考: /tmp/mindustry-ref/（**部分镜像**：仅 9 个顶级包 ai/content/entities/game/graphics/input/type/ui/world，543 java 文件；gen/io/logic/maps/net/core/editor 包不在其中→用 W18-D1 基线 + agent-ctx/tmp/d4-ref/arc（307 文件完整 arc-core 镜像）交叉验证）
- 基线: **W18-D1-PROGRESS.md**（W18 的覆盖率审计，当时全量 Java 树还在 /home/z/mindustry-ref）。W18-C2.md 是字体栈对比器，非覆盖率报告，仅作质量抽查输入。

## 完成步骤日志
- [t0] 读 W19-SHARED-BRIEF.md（§0.5：W16-W18 修复已 merge 回 +39k 行/+29 文件）。
- [t1] 镜像结构确认：9 包 543 文件，分母与 W18-D1 完全吻合（distribution 20/defense 26/power 17/.../graphics 40/ai 29/type 34/game 21/content 15）→ 镜像对这 9 包是完整的。
- [t2] TS 侧清单：mindustry/ 135 文件 + arc/ 30 文件 + platform/boot。
- [t3] 覆盖率矩阵脚本（agent-ctx/tmp/w19c2-coverage{,2}.sh + w19c2-matrix2.tsv）：逐 Java 类名 → DEF/DEFBUILD/REF/ZERO 分类，加人工校准（*Build 别名、*Impl 别名、Def 后缀、comp 语义合并）。
- [t4] 关键发现①：apply.ts 的 gap() 注册表 **43 条中约 14 条已过期**（ForceProjector/ShockwaveTower/Radar/BaseShield/PointDefenseTurret/BuildTurret/MassDriver/StackConveyor/ImpactReactor/VariableReactor/HeaterGenerator/PowerDiode/HeatConductor/HeatProducer 均已有完整 Build 类实现，但 gap 行未清理）。
- [t5] 关键发现②：W18-D1 的 5 个新文件现状：astar.ts 已接线（经 filters-extra）；filters-extra.ts **已接线**（generators.ts L64-71，简报 §0.5 的"孤儿"信息已过时，W19-C1/R11 已修）；**prebuild-ai.ts / assembler-ai.ts / bullets-extra.ts 仍是孤儿**（无任何 import——assembler-ai 是 precept/装配无人机必需，bullets-extra 含 4 个子弹类型）。
- [t6] 质量抽查 5 类 × 3+ 方法完成：Turret（updateTile/targetPosition/shoot/updateShooting/updateCooling）、UnitType（getTotalRequirements/getBuildTime/researchRequirements）、MinimapRenderer（setZoom/update/colorFor）、Schematics（read/write/toPlans）、BlockRenderer（drawDarkness/processShadows/processBlocks/drawDestroyed）。偏差见报告（D-T4 scathe predictTarget 是真实行为 bug；D-B2 drawDestroyed 缺失）。
- [t7] arc 覆盖：d4-ref 镜像 307 文件 vs src/game/arc 30 文件；按模块评估（scene/actions 有意不移植、Keybinds 缺失、struct/func 用 JS 原生替代）。
- [t8] stub/TODO 精确计数：132 条（\bTODO\b/FIXME/stub/not implemented/未实现/placeholder，已排除 toDoubleBits 假阳性）；bullets.ts 的 fires/puddles TODO 已过期（fires.ts/puddles.ts 在用，Fires.create 在 bullets.ts L841/939 实际调用）。
- [t9] 数值校验 25+ 项全部一致（duo/scorch/lancer/cyclone/meltdown/thorium-reactor/impact-reactor/junction/titanium-conveyor/core-shard + dagger/flare/corvus/eclipse + copper/thorium/phase-fabric/surge-alloy）。
- [t10] 最终报告已写：agent-ctx/W19-C2.md。

## 交付
- agent-ctx/W19-C2.md（中文最终报告：覆盖率总表 + 质量抽查 + arc + stub + 数值 + P1 + 完成度）
- 本文件（增量过程）
- 辅助产物：tmp/w19c2-matrix.tsv、tmp/w19c2-matrix2.tsv、tmp/w19c2-stubs.txt、tmp/w19c2-coverage{,2}.sh
