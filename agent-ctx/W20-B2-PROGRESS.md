# W20-B2 进度 — 深度审查②：电力/热/状态效果

- **ID**: W20-B2
- **任务**: 审查域② powerblocks.ts + power2.ts + heat.ts 对照 Java v159.7 power/heat 包；必修 drawDestroyed（blockrenderer.ts）；复验 statuses.ts 3 处修复并补齐缺口
- **所有权文件**: world/blocks/powerblocks.ts, world/blocks/power2.ts, world/blocks/heat.ts, graphics/blockrenderer.ts(仅drawDestroyed), content/statuses.ts
- **开始时间**: 2025-08-14

## 步骤日志

- [x] 读取简报 + W19-C2 报告
- [x] 盘点 Java power/heat 包 17+4 类 vs TS 3 文件；通读 powerblocks.ts(1553→1714 行)/power2.ts(289)/heat.ts(958)/statuses.ts(249)
- [x] 逐类对照：PowerNode/LongPowerNode/BeamNode/Battery/PowerGenerator/ConsumeGenerator/ThermalGenerator/SolarGenerator/NuclearReactor/PowerSource/ImpactReactor/PowerDiode/VariableReactor/HeaterGenerator + HeatBlock/HeatConsumer/HeatConductor/HeatProducer/HeatCrafter + BuildingComp.calculateHeat + DrawPower/DrawPlasma + StatusEffect/StatusEffects/StatusComp —— 除下述缺陷外 1:1
- [x] 修复1 drawDestroyed（blockrenderer.ts，Java BlockRenderer.java L454-476）：settings 门控 + brokenFade + 懒绑定 isPlacing（动态 import 防环，statuses.ts 先例）+ 相机扩边裁剪 + mixcol 脉冲 + rotate 方块按存档朝向；drawBlocks() 顶部调用（Java L670）
- [x] 修复2 ThermalGenerator（powerblocks.ts）：productionEfficiency = sum + attribute.env()（Java L79，env 项缺失）+ chanceDelta(0.05 默认，原 0.06 typo) + totalProgress() 覆盖（Java L99-101）
- [x] 修复3 NuclearReactor 冷却（powerblocks.ts）：Time.delta/30 → /ambientCooldownTime(1200)（Java L109+L38；原实现快 40 倍）
- [x] 修复4 NuclearReactor 烟雾 + HeatBlock（heatProgress/heat()/heatFrac()，Java L118-143）+ sense(LAccess.heat)（Java L146-149）+ Trigger.thoriumReactorOverheat（Java L130）
- [x] 修复5 NuclearReactor 爆炸（powerblocks.ts）：shouldExplode/createExplosion/onDestroyed（Java PowerGenerator L108-142 + ctor L64-71）——替换原错误内联 blastExplosion/bigExplosion（无伤害/无震动/错特效名），现在 1250×4 伤害半径 19 格 + reactorExplosion + explosionReactor + shake 6/16
- [x] 修复6 NuclearReactor draw（Java L164-182）：coolColor→hotColor 热度填充 + 液体 top + 过热红灯闪烁
- [x] 修复7 Battery draw（powerblocks.ts）：DrawPower 1:1（'-power' 区域 f8c266→fb9567 lerp，无 0.01 门控；原 '-lights'+#fefd7f 从未绘制过）+ '-top' 区域 + Fill.square 兜底（DrawPower.java L37-50, Battery.java L39-46）
- [x] 修复8 ConsumeGenerator：chanceDelta(effectChance ?? 0.01)（Java L120，默认 0.01）+ totalProgress()（Java L162-164）+ GeneratorPressureExplodeEvent（Java L143）
- [x] statuses.ts 复验：W19-R3 三处修复确认在位（burning.affinity(tarred) L209、freezing+blastFreeze L217、wet+shock L229）；24 状态全字段 vs StatusEffects.java 逐项核对（颜色 Pal.sap/spore/heal/lancerLaser/boostTo/gray/crux/royal 全部 hex 验证 ✓）；StatusEffect.java 反应表（trans/affinity/handleOpposite time-=time*0.5）types.ts 1:1 ✓；damage 计算 unit.ts damageContinuousPierce ✓
- [x] bars 复核（hud.ts 侧，W19-A4 成果）：PowerNode 3 bars / BeamNode 2 / PowerDiode back+front / GeneratorBuild 输出 / ConsumeGenerator outputLiquid / NuclearReactor heat / ImpactReactor 净输出 / HeaterGenerator heat / VariableReactor instability+heat / HeatCrafter/HeatProducer/HeatConductor heat bars —— 全部与 Java setBars 一致
- [x] lint 通过（eslint 0 错误，两次：修复中途 + 收尾）
- [x] tsc 收尾验证：**我的 5 个文件 0 错误**（rg 过滤 powerblocks/power2/heat/blockrenderer/statuses/hud 无任何报错）；当前树上残留 5 错误全部来自其他 W20 代理在途文件（research.ts×2=A7、payloads.ts×3=A6、先前一轮还见过 blocks-def×1=A4、mods/mdtx×3=A3，与本任务无关且时序上随他们编辑波动）
- [x] dev server :3000 健康（GET / 200，Turbopack 编译通过，未重启）
- [x] 附带强制 1 行兼容修复：ui/hud.ts L2907 `nr.heat` → `nr.heatv`（我的 NuclearReactorBuild 字段改名 heatv 后该 bar 读数会变 NaN —— hud.ts 无 W20 认领人，1 token 修复并加注释，报告中披露）
- [x] 最终报告 agent-ctx/W20-B2.md 完成
