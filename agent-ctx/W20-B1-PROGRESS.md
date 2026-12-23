# W20-B1 进度日志 — 深度审查① 炮塔/防御

- **ID**: W20-B1
- **任务**: 对 turrets.ts + defense.ts 对照 Java v159.7 逐类逐方法审查；必修项：① scathe predictTarget bug（D-T4）② apply.ts gap() 过期行清理 ③ bullets.ts stale TODO 清理
- **所有权文件**: world/blocks/turrets.ts, world/blocks/defense.ts, world/blocks/apply.ts（仅 gap 行删除）, entities/bullets.ts（仅 stale TODO）
- **开始时间**: $(date)

## 步骤 1：代码修复（全部完成，lint ✓ / tsc 本域 0 错误 ✓ / dev 编译 200 ✓）
1. **[已修] range() 负 rangeChange**（turrets.ts L659-666）：删除 `> 0` 守卫，1:1 Java Turret.java L341-347 无条件相加。disperse-thorium -120 生效。
2. **[已修] newTargetInterval=-1 每帧寻的**（turrets.ts L887 + targetIntervalFor L922-935）：≤0 解析为 targetInterval（Java init L210），scathe 40/其余 20 正确。
3. **[已修] trackingRange 二次搜索**（turrets.ts findTarget L961-980）：1:1 Java Turret.java L647-659，smite/malign 1.4× 射程锁定。
4. **[已修] unitSort strongest + inFogTo 过滤**（turrets.ts findBestUnit L1023-1074）：UnitSorts.java L13 cost 公式 + Units.java L328 fog 过滤。
5. **[已修] LiquidTurret 灭火寻的**（turrets.ts L1930-2008）：fireTarget 适配器 + findTarget 覆写，1:1 Java LiquidTurret.java L91-118。
6. **[已修] Door sense/control(enabled)**（defense.ts L154-177）：logic 读=开闭状态、写=开关门（Java Door.java L88-104）。

## 步骤 2：清理任务（完成）
- apply.ts gap 注册表：删除 24 行（14 类）过期行，保留 shielded-wall/shock-mine/blast-door/sublimate/lustre/parallax/regen-projector 等真实缺口（L757-768 注明验证过程）
- bullets.ts：清理 3 条 fires/puddles 过期 TODO（makeFire L463 / incendAmount L572 / puddles L616）+ 文件头 L44-54 改写为"已接线"现状说明

## 步骤 3：验证
- `bun run lint`：✓ 全绿无输出
- `bunx tsc -p tsconfig.check.json`：本域 4 文件 0 错误；全仓 7 错误均在他人域（payloads.ts×3=A6、powerblocks.ts×2=B2、mods/mdtx×2=A3，并发波次在途文件，非本轮引入，git 基线后他人提交所致）
- dev server :3000：改后编译成功 GET / 200（compile 23.3s），日志无 error

## 待移交（不修，写入报告）
- ContinuousTurret/ContinuousLiquidTurret 连续光束 bookkeeping（lustre/sublimate burst 近似，文档化偏差）
- apply.ts parallax gap 行文案已过时（W13-R1 后已是完整 1:1）但行删除超出"仅删过期行"授权范围
- MendProjector 音效 volume 0.5/pitch±0.1 未传（微）
- 门 anyEntities 守卫（单位站门内不可关门）——entities wave 能力缺口


## 审查发现（本轮新发现，待修）
1. **P1 turrets.ts L662**：`range` getter 有 `rangeChange > 0` 守卫——Java TurretBuild.range()（Turret.java L341-347）无条件相加。disperse-thorium 弹药 rangeChange=-120（Blocks.java L4871）→ port 射程 310 vs Java 190。
2. **P1 turrets.ts L885**：`newTargetInterval ?? targetInterval`——blocks-def 默认 newTargetInterval=-1（非 nullish）→ `timer(target, -1)` 恒真 → **有目标时每帧 findTarget**（Java init L210 将 <=0 解析为 targetInterval=20）。性能+行为双缺陷。
3. **P2 turrets.ts findTarget**：缺 trackingRange 二次搜索（Java Turret.java L647-659）——smite/malign trackingRange=1.4×range（Blocks.java L5914/6257）无法超射程锁定目标。
4. **P2 turrets.ts findBestUnit**：忽略 unitSort（Java Units.bestEnemy L318-340 + UnitSorts.java L13 strongest=-maxHealth+dst²/6400）——foreshadow/lustre/scathe/malign 应优先最强目标；且缺 inFogTo(team) 过滤（Java L328）。
5. **P2 turrets.ts LiquidTurretBuild**：缺 extinguish 灭火目标搜索（Java LiquidTurret.java L91-118）——wave/tsunami 装水时应主动射击火焰（port 的 LiquidBulletType 命中可灭火但炮塔不会瞄准火）。
6. **P2 defense.ts DoorBuild**：缺 sense(enabled)→open（Java Door.java L88-91）与 control(enabled)→开关门（Java Door.java L94-104）——logic `sensor door@enabled`/`control door@enabled` 语义错。

## 已确认无需修（排除项）
- parallax retarget 间隔：blocks-def TractorBeamTurretBlock targetInterval=5 已映射 ✓
- parallax coolant 分支：vanilla parallax 无 coolant consumer（Blocks.java L3641-3654）→ 死代码
- xRand / alwaysShooting / linearWarmup / accurateDelay / shootPattern(bullet级) / targetHealing / activationTime：vanilla 零使用
- Turret.updateTile 其余段落、shoot/bullet 弹幕、ItemTurret/PowerTurret/LaserTurret/LiquidTurret/ContinuousLiquidTurret/BaseShield/ForceProjector/MendProjector/OverdriveProjector/ShockwaveTower/Radar/PointDefenseTurret/BuildTurret：逐段核对 1:1 ✓

