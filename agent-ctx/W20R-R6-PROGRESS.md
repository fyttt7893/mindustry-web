# W20R-R6 进度 — v160.8 内容层收尾

- ID: W20-R6
- 任务: v160.8 内容层（content 数值/新方块/新字段）移植收尾（A4 Step-2 目录逐项盘点+补缺）
- 独占文件: src/game/mindustry/content/units.ts, content/blocks-def.ts, core/vars.ts(版本字段段), content/statuses.ts；content/blocks.ts 非 launch 段（与 R5 错开编辑时机）
- 开始时间: 2026-11-19 (W20-R 波次)

## 计划
1. [x] 读 W20R-SHARED-BRIEF.md / W20-A4-PROGRESS.md / W20-A4.md / diff 明细
2. [ ] 盘点: units.ts / blocks-def.ts / vars.ts / statuses.ts / blocks.ts 现状 vs A4 目录
3. [ ] Java 权威源码核对（v160.8 Blocks.java / UnitTypes.java / StatusEffects.java / type/StatusEffect.java）
4. [ ] 补缺: blocks.ts 非 launch 段实例值 + target-dummy + statuses.ts 增量
5. [ ] 验证: grep 逐项 + lint + tsc
6. [ ] 最终报告 agent-ctx/W20R-R6.md

## 步骤记录

### 步骤 1：盘点完成（2026-12-11 15:15）
- units.ts：A4 已落地 32 处 v160.8 注释（装甲 12、nova 重做、spiroct/poly/navanax/alpha-beta-gamma、dummy 单位）✅；**缺 ShieldArcAbility.pushDiffLayer**（任务目录有、A4 漏了）→ 我补
- blocks-def.ts：A4 已落地全部家族字段（Floor/ItemBridge/PowerGenerator 6 爆炸字段/NuclearReactor heatOutput 8+heatConsumeRate/AttributeCrafter/Turret 3/Reconstructor/PayloadDeconstructor/payloadRotateSpeed 3/TractorBeam statusChance/ForceProjector）✅；**缺 PowerGeneratorBlock.explosionShake/explosionShakeDuration 基类字段（Java L40，combustion/steam generator 实例值需要）** + **AmmoData.unitSort（BulletType.java L125，ripple/titan 弹药需要）** → 我补
- vars.ts：Version 160.8/8/19a0f40d ✅（A4 Step-4 复核通过）
- statuses.ts：v159.7 vs v160.8 content/StatusEffects.java **零 diff**（diff exit 0）；type/StatusEffect.java 仅注释改动（effectChance doc）→ 数值层无需改动，仅加头注说明
- blocks.ts：**P0 实例值全部未落地**（conveyor 0.046/thoriumReactor 700+0.02/arc 20/无 rotateSpeed 新增/无 unitSort/重构器无 showAllCommands/载荷方块旧值/无 target-dummy）→ 本轮主体工作；R5 launch 段在 L5175-5260，我的编辑全部避开
- Java 权威行号已全部从 v160.8 源码 grep 确证（Blocks.java：space L343/siliconCrucible L1096/conveyor L2073-2074/bridge L2384/phase L2398/combustion L2532-2534/steam L2566-2568/thoriumReactor L2635-2644/arc L3623-3659/swarmer L3746/ripple L4019+L4106-4107/cyclone L4217/foreshadow L4252/spectre L4335/meltdown L4356/titan L4702/4741/4820/重构器 L6487/6505/6524/6544/payloadMassDriver L6658-6659/largePayloadMassDriver L6678/smallDecconstructor L6678-6690/deconstructor L6694-6699/largeConstructor L6718-6722/targetDummy L6806-6810）
- 注：任务描述"meltdown/segment/swarmer +rotateSpeed"中 segment 应为 spectre（Blocks.java diff 无 segment 改动）；"spectre 2→1.5"实为 foreshadow 2→1.5（spectre 是 +4）
- blocks.ts mtime 15:01:08（沙箱恢复时间），当前无并发编辑迹象

### 步骤 2：实施完成（2026-12-11 15:25）
1. units.ts：+ShieldArcAbility.pushDiffLayer=true（ShieldArcAbility.java L160-162）— 唯一 A4 漏项
2. blocks-def.ts：
   - PowerGeneratorBlock +explosionShake=0/explosionShakeDuration=6（PowerGenerator.java L40）
   - NuclearReactorBlock 爆炸字段重构为 ctor 赋值 6/16/19/5000/reactorExplosion/explosionReactor（Java ctor L63-71，原 JS 只到 6/16/19/0）
   - AmmoData +unitSort?: 'closest'|'strongest'|'grouped'（BulletType.java L125）
   - +TargetDummyBlock 类（TargetDummy.java 数据面：unitTypeName='dummy'/pullScale 0.33/emptyStr/maxDummySize 30 + ctor 8 个 flag；allowedInPayloads 因 Block 基类无该 v160.8 新字段而类内声明）
3. statuses.ts：仅头注加"v160.8 零 diff"说明（content/StatusEffects.java 两版完全一致）
4. blocks.ts（23 处非 launch 段实例值，全部带 v160.8 Java 行号注释）：
   space L905 / siliconCrucible L1635 / conveyor L2546-2547 / bridge L2864 / phase L2879 / combustion L3017-3019 / steam L3053-3054 / thoriumReactor L3114-3128 / arc L3872-3890 / swarmer L3938 / ripple silicon L4067 + block L4110-4111 / cyclone L4152 / foreshadow L4173 / spectre L4223 / meltdown L4244 / titan L4387+L4395+L4404 / 4×重构器 L4846/4860/4874/4892 / payloadMassDriver L5056-5057 / largePayloadMassDriver L5067 / smallDeconstructor L5081-5090 / deconstructor L5102-5107 / largeConstructor L5139+5143 / target-dummy L5247-5251（声明 L529、import L157）
   - 与 R5 错峰：编辑前 pgrep 确认无并发、mtime 15:01 未变；编辑分 3 个 MultiEdit 小步；未触碰 launch 段（L5175-5260，现已顺延至 ~L5280+）
   - 注：primeRefabricator 上游删除的 "//yes very silly name" 注释一并移除（1:1）

### 步骤 3：验证 ✅（2026-12-11 15:27）
- grep 逐项确认：全部新值+注释在文件中可见（见步骤 2 行号）
- bunx eslint 我的 5 个文件：0 错误；bun run lint（全项目 eslint）：exit 0
- bunx tsc --noEmit -p tsconfig.check.json：**0 错误**（全项目，A4 时期遗留的 hud.ts/payloads.ts 4 错误已被 B2/A6 修复）
- dev server :3000 HTTP 200，Turbopack 编译成功（未重启）
- 无 git 写操作；改动已由自动备份提交（a3cfe95 等）

### 步骤 4：最终报告
- 已写 agent-ctx/W20R-R6.md（逐项状态表 + 移交项）
